import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { openComponentPanel } from '../../test-support/component-page.js';

async function editor(t,componentOptions={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-bundled-workflow-'));
 const server=createEditorServer({root,componentOptions});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const response=await fetch(origin+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,value:await response.json()};};
 return {call,origin,token};
}

test('产品入口可以核对随附组件规则和受验证运行依赖，结果给出固定版本及指纹',async t=>{
 const f=await editor(t),result=await f.call('/api/component-workflow');
 assert.equal(result.status,200);
 assert.equal(result.value.ready,true);
 assert.equal(result.value.workflow.version,'black-white-pair-ui-assets-2026-10-27');
 assert.match(result.value.workflow.fingerprint,/^[a-f0-9]{64}$/);
 assert.match(result.value.workflow.skillFile,/resources[\\/]component-workflow/);
 assert.equal(result.value.dependencies.pillow.required,'>=10.3.0');
 assert.equal(result.value.imageCapability,'codex-builtin');
});

test('组件面板展示依赖问题和准备入口，检查失败可返回画布且保留制作要求',async t=>{
 const f=await editor(t,{runtimeOptions:{python:'layerscene-no-python-test',runtimeDirectory:join(tmpdir(),'layerscene-no-runtime-test')}});
 const {value:project}=await f.call('/api/projects',{name:'组件准备入口',width:512,height:512});
 const panel=await openComponentPanel({...f,project});
 assert.match(panel.elements.get('generation-dependencies').textContent,/Python|运行依赖/);
 assert.ok(panel.elements.get('generation-check-dependencies'));
 panel.elements.get('generation-instructions').value='保留本件底板的雕花边框';
 await panel.click('generation-prepare-dependencies');
 assert.match(panel.elements.get('generation-dependencies').textContent,/LAYERSCENE_PYTHON/);
 assert.equal(panel.elements.get('generation-instructions').value,'保留本件底板的雕花边框');
 await panel.click('generation-back');assert.equal(panel.back,true);
});

test('依赖不可用时产品入口给出具体处理路径，工具准备失败保留可读工程与成果',async t=>{
 const f=await editor(t,{runtimeOptions:{python:'layerscene-no-python-test',runtimeDirectory:join(tmpdir(),'layerscene-no-runtime-test')}});
 const created=await f.call('/api/projects',{name:'依赖待准备的工程',width:512,height:512});assert.equal(created.status,201);
 const status=await f.call('/api/component-workflow');assert.equal(status.value.ready,false);
 assert.equal(status.value.issues[0].dependency,'python');assert.match(status.value.issues[0].action,/LAYERSCENE_PYTHON/);
 const prepared=await f.call('/api/component-workflow/prepare',{});assert.equal(prepared.status,200);
 assert.equal(prepared.value.ready,false);assert.match(prepared.value.issues[0].message,/依赖检查失败/);
 const saved=await f.call(`/api/projects/${created.value.id}/save`,{});assert.equal(saved.status,200);
 const reopened=await f.call(`/api/projects/${created.value.id}/open`,{});assert.equal(reopened.value.name,'依赖待准备的工程');
});

test('工具准备固定 Pillow 到独立运行目录，受控外部安装完成后产品检查可继续',async t=>{
 const runtimeDirectory=await mkdtemp(join(tmpdir(),'ls-managed-runtime-'));t.after(()=>rm(runtimeDirectory,{recursive:true,force:true}));
 const executable=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
 let installed=false;
 const runProcess=async(command,args)=>{
  if(args.includes('venv')){await mkdir(join(runtimeDirectory,process.platform==='win32'?'Scripts':'bin'));await writeFile(executable,'controlled-process-boundary');return '';}
  if(args.includes('pip')){assert.equal(command,executable);assert.ok(args.includes('--require-virtualenv'));assert.ok(args.includes('Pillow==10.3.0'));installed=true;return '';}
  return JSON.stringify({python:[3,11,3],executable:command,pillow:command===executable&&installed?'10.3.0':null,capabilities:command===executable&&installed});
 };
 const f=await editor(t,{runtimeOptions:{python:'controlled-system-python',runtimeDirectory,runProcess}});
 const before=await f.call('/api/component-workflow');assert.equal(before.value.ready,false);assert.equal(before.value.issues[0].dependency,'pillow');
 const prepared=await f.call('/api/component-workflow/prepare',{});assert.equal(prepared.value.ready,true);
 assert.equal(prepared.value.dependencies.python.source,'managed');assert.equal(prepared.value.dependencies.python.executable,executable);
 assert.equal(prepared.value.dependencies.pillow.actual,'10.3.0');
 assert.equal(JSON.parse(await runProcess('controlled-system-python',['-c'])).pillow,null);
});

test('更新的 Pillow 通过所需能力自检即可复用，工具不替换用户的兼容环境',async t=>{
 let mutations=0;
 const f=await editor(t,{runtimeOptions:{python:'controlled-newer-python',runtimeDirectory:join(tmpdir(),'layerscene-no-newer-managed-test'),runProcess:async(command,args)=>{
  if(args.includes('venv')||args.includes('pip'))mutations++;
  return JSON.stringify({python:[3,13,0],executable:command,pillow:'12.0.0',capabilities:true});
 }}});
 const status=await f.call('/api/component-workflow');assert.equal(status.value.ready,true);
 const prepared=await f.call('/api/component-workflow/prepare',{});assert.equal(prepared.value.ready,true);
 assert.equal(prepared.value.dependencies.python.source,'system');assert.equal(prepared.value.dependencies.pillow.actual,'12.0.0');assert.equal(mutations,0);
});
