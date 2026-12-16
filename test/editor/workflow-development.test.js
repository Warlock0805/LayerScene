import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,cp,mkdir,mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const style='change-ui-style',component='black-white-pair-ui-assets',plugin='open-canvas';
const development='/api/image-runtime/workflows';
const probe=async()=>JSON.stringify({python:[3,12,0],executable:'python',pillow:'10.3.0',capabilities:true,jpeg:true,webp:true});
async function setup(t,{official=false,runtime=createWorkflowRuntime({runProcess:probe})}={}){
 const home=await mkdtemp(join(tmpdir(),'ls-development-'));
 t.after(()=>rm(home,{recursive:true,force:true}));
 const skillsDirectory=join(home,'skills'),directory=join(home,'managed'),root=join(home,'projects');
 const server=createEditorServer({root,componentOptions:{runtime},workflowDevelopment:official?undefined:{skillsDirectory,directory}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const origin='http://127.0.0.1:'+server.address().port;
 const token=/name="editor-token" content="([^"]+)"/.exec(await (await fetch(origin)).text())[1];
 const call=async(path,body,status=200)=>{
  const response=await fetch(origin+path,{method:body?'POST':'GET',body:JSON.stringify(body),
   headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'}});
  const data=await response.json();
  assert.equal(response.status,status,JSON.stringify(data).slice(0,400));
  return data;
 };
 async function install(name,change='SKILL.md'){
  const {root}=await runtime.requireBundledWorkflow(name);
  const target=join(skillsDirectory,name);
  await cp(root,target,{recursive:true});
  await appendFile(join(target,change),'\n测试规则：使用深色外框。\n');
  return target;
 }
 const report=()=>call('/api/image-runtime');
 return {origin,call,install,skillsDirectory,directory,report};
}

test('正式版不开放同步。开发版只读检测三种来源，缺少个人规则时仍使用随附版',async t=>{
 const release=await setup(t,{official:true});
 assert.equal((await release.report()).development,undefined);
 await release.call(development,{action:'sync',name:style},404);
 const {install,report,directory}=await setup(t);
 const source=await install(style,'references/prompt-templates.md');
 const {workflows,development:sources}=await report();
 assert.ok(workflows.every(item=>item.ready));
 assert.deepEqual(sources.map(item=>item.name).sort(),[component,style,plugin]);
 const changed=sources.find(item=>item.name===style);
 assert.equal(changed.source,source);
 assert.equal(changed.version,'change-ui-style-2026-12-16');
 assert.deepEqual(changed.changes,['references/prompt-templates.md']);
 assert.equal(sources.find(item=>item.name===component).status,'missing');
 await assert.rejects(readdir(directory),{code:'ENOENT'});
});

test('同步只复制当前选中的登记文件，保留个人目录、工程和原版本，拒绝变化后未核对的来源',async t=>{
 const {call,install,directory,report}=await setup(t);
 const project=await call('/api/projects',{name:'测试工程',width:128,height:128},201);
 const saved=await call('/api/projects/'+project.id);
 const source=await install(style);
 await install(component);
 await writeFile(join(source,'credentials.json'),'个人配置');
 await writeFile(join(source,'scripts','record.py'),'聊天记录');
 const before=await readdir(source,{recursive:true}),original=await readFile(join(source,'SKILL.md'));
 const current=await report();
 const request={action:'sync',name:style,sourceFingerprint:current.development.find(item=>item.name===style).sourceFingerprint};
 const result=await call(development,request);
 assert.equal(result.status,'pending');
 assert.equal(result.name,style);
 assert.match(result.fingerprint,/^[0-9a-f]{64}$/);
 assert.notEqual(result.fingerprint,current.workflows.find(item=>item.name===style).fingerprint);
 const candidate=join(directory,result.id);
 assert.deepEqual(await readdir(directory),[result.id]);
 assert.deepEqual((await readdir(candidate)).sort(),['SKILL.md','references','scripts']);
 assert.ok(!(await readdir(join(candidate,'scripts'))).includes('record.py'));
 assert.deepEqual(await readFile(join(candidate,'SKILL.md')),original);
 assert.deepEqual(await readFile(join(source,'SKILL.md')),original);
 assert.deepEqual(await readdir(source,{recursive:true}),before);
 assert.deepEqual((await report()).workflows,current.workflows);
 assert.deepEqual(await call('/api/projects/'+project.id),saved);
 await appendFile(join(source,'SKILL.md'),'新变化');
 await call(development,request,409);
 await call(development,{...request,name:'../skills'},400);
 assert.deepEqual(await readdir(directory),[result.id]);
});
