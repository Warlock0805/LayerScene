import {installPlugin} from '../../test-support/installed-canvas-plugin.js';
import {inspectCanvasPlugin} from '../../src/editor/plugin-compatibility.js';
import {openCanvas} from '../../plugins/layerscene/canvas-open.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,cp,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const style='change-ui-style',component='black-white-pair-ui-assets',plugin='open-canvas';
const development='/api/image-runtime/workflows';
const probe=async()=>JSON.stringify({python:[3,12,0],executable:'python',pillow:'10.3.0',capabilities:true,jpeg:true,webp:true});
async function setup(t,{existing,official=false,overlap=false,runtime=createWorkflowRuntime({runProcess:probe})}={}){
 const home=existing??await realpath(await mkdtemp(join(tmpdir(),'ls-development-')));
 if(!existing)t.after(()=>rm(home,{recursive:true,force:true}));
 const skillsDirectory=join(home,'skills'),directory=overlap?join(skillsDirectory,style,'managed'):join(home,'managed'),root=join(home,'projects');
 const server=createEditorServer({root,subscriptionOptions:{privateDirectory:join(home,'private')},componentOptions:{runtime},workflowDevelopment:official?undefined:{skillsDirectory,directory}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const close=async()=>{if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
 t.after(close);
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
 return {home,origin,call,install,directory,report,close};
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
 assert.equal(changed.version,'change-ui-style-2026-12-21-p1');
 assert.deepEqual(changed.changes,['references/prompt-templates.md']);
 assert.equal(sources.find(item=>item.name===component).status,'missing');
 await assert.rejects(readdir(directory),{code:'ENOENT'});
});

async function confirmPanel({home,call}){
 const filePath=join(home,'面板.png'),listPath=join(home,'面板(组件列表).md');
 const markdown='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 底板 | 包含连续边框，排除数字 | 透明PNG | panel |\n';
 await writeFile(filePath,solidPng(80,60));
 await writeFile(listPath,markdown);
 const {projectId,pageId}=await call('/api/canvas/single-image',{operationId:randomUUID(),filePath,createProject:true});
 const api='/api/canvas/component-observation/';
 const {target}=await call(api+'prepare',{projectId,pageId});
 await call(api+'publish',{target,listPath,listSha256:createHash('sha256').update(markdown).digest('hex'),
  observations:[{componentId:'C01',referenceBBox:[4,3,34,25],includes:'连续边框',excludes:'数字',
   evidence:'受控原图区域',status:'observed',observationMethod:'actual-image-review'}]});
 const {list,source:image}=await call(api+'prepare',{projectId,pageId});
 await call(api+'confirm',{projectId,pageId,sourceVersionId:target.sourceVersionId,
  sourceSha256:image.sha256,componentRevision:list.id,listSha256:list.listSha256,observationVersion:list.observationVersion,
  componentIds:['C01'],intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'});
 const prepared=await call(api+'prepare',{projectId,pageId});
 return {projectId,workflow:prepared.list.approvals[0].workflow};
}

test('同步只复制当前选中的登记文件，保留个人目录、工程和原版本，拒绝变化后未核对的来源',async t=>{
 const {call,install,directory,report,home}=await setup(t);
 const {projectId}=await confirmPanel({home,call});
 const saved=await call('/api/projects/'+projectId);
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
 assert.deepEqual(await call('/api/projects/'+projectId),saved);
 await appendFile(join(source,'SKILL.md'),'新变化');
 await call(development,request,409);
 await call(development,{...request,name:'../skills'},400);
 assert.deepEqual(await readdir(directory),[result.id]);
});

test('从更多查看差异、同步并取消候选，返回同一工程',async t=>{
 const {origin,call,install}=await setup(t);
 const source=await install(style,'references/workflow-state.md');
 const project=await call('/api/projects',{name:'工作流维护',width:128,height:128},201);
 const page=await openEditorPage({origin,projectId:project.id});
 t.after(()=>page.dispose());
 if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 page.$('#project-more').open=true;
 await page.click('#runtime-settings-button');
 const label=()=>page.$('#workflow-source-'+style)?.textContent;
 assert.ok(label()?.includes(source));
 assert.match(label(),/workflow-state.md/);
 assert.equal(page.$('#workflow-sync-'+style).textContent,'从本机同步');
 await page.click('#workflow-sync-'+style);
 const candidate=()=>page.$('#workflow-candidate-'+style)?.textContent;
 assert.match(candidate(),/待验证.*[0-9a-f]{64}/);
 await page.click('#workflow-validate-'+style);
 assert.match(candidate(),/验证通过.*Python.*Pillow.*插件.*识别请求.*历史恢复/);
 await page.click('#workflow-cancel-'+style);
 assert.match(candidate(),/已取消/);
 await page.click('#runtime-settings-back');
 assert.equal(page.$('#project-title').textContent,'工作流维护');
});

async function sync(fixture,name){
 const {sourceFingerprint}= (await fixture.report()).development.find(item=>item.name===name);
 return fixture.call(development,{action:'sync',name,sourceFingerprint});
}

test('缺件、越界引用、凭据及脚本变动分别定位，候选中未登记材料阻止验证',async t=>{
 const fixture=await setup(t),{call,install,directory}=fixture;
 const source=await install(style),skill=join(source,'SKILL.md');
 const script=join(source,'scripts/ui_style_job.py');
 await rename(script,script+'.bak');
 const missing=await call(development,{action:'sync',name:style},409);
 assert.match(missing.error,/ui_style_job.py/);
 await rename(script+'.bak',script);
 const text=await readFile(skill,'utf8');
 await appendFile(skill,'\napi_key = "example-only"\n');
 await assert.rejects(sync(fixture,style),/凭据/);
 await assert.rejects(readdir(directory),{code:'ENOENT'});
 await writeFile(skill,text+'\n[新规则](references/missing.md)');
 const validate=({name,id})=>call(development,{action:'validate',name,id});
 const failed=await validate(await sync(fixture,style));
 assert.equal(failed.status,'failed');
 assert.match(failed.message,/SKILL.md.*missing.md/);
 await writeFile(skill,text);
 const corrected=await sync(fixture,style);
 await writeFile(join(directory,corrected.id,'secret.json'),'个人数据');
 assert.match((await validate(corrected)).message,/secret.json/);
 await appendFile(script,'\nimport unknown_dependency_for_test\n');
 const changed=await validate(await sync(fixture,style));
 assert.equal(changed.status,'failed');
 assert.match(changed.message,/ui_style_job.py.*脚本/);
});

test('验证时读取随附插件的实际工具和字段，检查依赖，拒绝未登记工具和环境回归',async t=>{
 let available=true,webp=true;
 const runtime=createWorkflowRuntime({runProcess:async()=>{
  if(!available)throw new Error('Python 测试环境中断');
  return JSON.stringify({...JSON.parse(await probe()),webp});
 }});
 const fixture=await setup(t,{runtime}),{call,install}=fixture;
 await install(style);
 const candidate=await sync(fixture,style);
 const verify=({name,id})=>call(development,{action:'validate',name,id});
 available=false;
 const failed=await verify(candidate);
 assert.equal(failed.status,'failed');
 assert.match(failed.message,/Python/);
 available=true;
 webp=false;
 assert.match((await verify(candidate)).message,/WebP/);
 webp=true;
 const pluginSource=await install(plugin);
 const valid=await sync(fixture,plugin);
 assert.equal((await verify(valid)).status,'passed');
 available=false;
 const recheck=await verify(valid);
 assert.equal(recheck.status,'failed');
 assert.equal(recheck.evidence,undefined);
 available=true;
 assert.equal((await verify(valid)).status,'passed');
 await appendFile(join(pluginSource,'SKILL.md'),' 使用 layerscene_nonexistent_action');
 const invalid=await verify(await sync(fixture,plugin));
 assert.equal(invalid.status,'failed');
 assert.match(invalid.message,/layerscene_nonexistent_action/);
 await writeFile(join(pluginSource,'SKILL.md'),'---\nname: open-canvas\n---\n只打开编辑器');
 const incomplete=await verify(await sync(fixture,plugin));
 assert.equal(incomplete.status,'failed');
 assert.match(incomplete.message,/layerscene_open_canvas/);
});

test('验证途中取消或候选被改写，旧验证结果不得覆盖取消或通过检查',async t=>{
 let gate;
 const runtime=createWorkflowRuntime({runProcess:async()=>{
  if(gate){gate.start();await gate.wait;}
  return probe();
 }});
 const fixture=await setup(t,{runtime}),{call,install,directory}=fixture;
 await install(style);
 for(const action of ['cancel','change']){
  const {name,id}=await sync(fixture,style);
  const started=Promise.withResolvers(),released=Promise.withResolvers();
  gate={start:started.resolve,wait:released.promise};
  const checking=call(development,{action:'validate',name,id});
  await Promise.race([started.promise,checking.then(()=>assert.fail('未检查运行依赖'))]);
  try{
   if(action==='cancel')await call(development,{action:'cancel',name,id});
   else await appendFile(join(directory,id,'SKILL.md'),'后续改动');
  }finally{released.resolve();gate=null;}
  const result=await checking;
  if(action==='cancel'){
   assert.equal(result.status,'cancelled');
   await call(development,{action:'validate',name,id},409);
  }else{
   assert.equal(result.status,'failed');
   assert.match(result.message,/SKILL.md/);
  }
 }
});

test('同一受控图片核对新识别规则与原请求，验证结论绑定候选且篡改后立即失效',async t=>{
 const fixture=await setup(t),{call,install,directory,report}=fixture;
 await install(component,'references/component-identification.md');
 const candidate=await sync(fixture,component);
 const {name,id,fingerprint}=candidate;
 const result=await call(development,{action:'validate',name,id});
 assert.equal(result.status,'passed',result.message);
 assert.equal(result.evidence.analysis.fingerprint,fingerprint);
 assert.equal(result.evidence.history.fingerprint,'ef6dd213ca31f13687349929476005f2d60ac8e1de22f88c43b4c42e88ac1eaf');
 assert.equal(result.evidence.production.original,result.evidence.history.version);
 assert.equal(result.evidence.production.current,result.version);
 assert.match(result.evidence.analysis.request,/^[a-f0-9]{64}$/);
 assert.notEqual(result.evidence.analysis.request,result.evidence.history.request);
 assert.ok(result.evidence.plugin);
 assert.equal(result.evidence.pillow,'10.3.0');
 const file=join(directory,id,'references/component-identification.md');
 await appendFile(file,'验证后改动');
 assert.match((await call(development,{action:'activate',name,id,fingerprint},409)).error,/重新同步/);
 const current=await report();
 assert.equal(current.workflows.find(item=>item.name===name).fingerprint,result.evidence.history.fingerprint);
 const invalid=current.development.find(item=>item.name===name).candidate;
 assert.equal(invalid.status,'failed');
 assert.match(invalid.message,/component-identification/);
 assert.equal(invalid.evidence,undefined);
});

test('更多与换风格候选按安装工具逐项核对单页返修及批量指纹，旧试做仍可查看',async t=>{
 const runtime=createWorkflowRuntime({runProcess:probe,inspectCanvasPlugin});
 const fixture=await setup(t,{runtime}),{home,origin,call,report}=fixture;
 const prior=process.env.CODEX_HOME;
 process.env.CODEX_HOME=home;
 t.after(()=>{if(prior===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=prior;});
 const dir=await installPlugin({root:home,origin});
 const sourcePath=join(home,'试做.png'),promptPath=join(home,'试做.md');
 await writeFile(sourcePath,solidPng(33,21));await writeFile(promptPath,'积木风格');
 const {requestId}=await call('/api/canvas/restyle/start',{stem:'试做',sourcePath,promptPath,instructions:'积木风格',operationId:randomUUID()});
 await fixture.install(style);
 const {name,id}=await sync(fixture,style);
 const verify=()=>call(development,{action:'validate',name,id});
 const before=await report();
 for(const key of ['singleRestyle','batchRestyle'])assert.equal(before.capabilities.find(item=>item.id===key)?.status,'ready');
 const single=join(dir,'canvas-restyle.mjs'),batch=join(dir,'canvas-batch-restyle.mjs');
 const original=await readFile(single,'utf8');
 await writeFile(single,original.replace("'begin',",'').replace('retryOf:{','obsoleteRetry:{').replace('operationId:{','obsoleteOperation:{'));
 await writeFile(batch,(await readFile(batch,'utf8')).replace('workflowFingerprint:{','obsoleteFingerprint:{'));
 const after=await report();
 const check=key=>after.capabilities.find(item=>item.id===key);
 assert.equal(check('singleRestyle').status,'blocked');
 assert.match(check('singleRestyle').message,/begin.*retryOf.*operationId/);
 assert.match(check('batchRestyle').message,/workflowFingerprint/);
 const failed=await verify();
 assert.equal(failed.status,'failed');
 assert.match(failed.message,/retryOf/);
 await writeFile(single,original);
 assert.match((await verify()).message,/workflowFingerprint/);
 assert.equal((await call('/api/canvas/restyle/sync',{requestId})).status,'prompt_ready');
});

test('换风格候选用自身规则组装试做，并按原指纹重开切换前的请求',async t=>{
 const fixture=await setup(t);
 await fixture.install(style,'references/prompt-templates.md');
 const candidate=await sync(fixture,style);
 const {status,message,evidence}=await fixture.call(development,{action:'validate',name:style,id:candidate.id});
 assert.equal(status,'passed',message);
 assert.equal(evidence.restyle?.current.fingerprint,candidate.fingerprint);
 assert.equal(evidence.restyle.history.version,'change-ui-style-2026-12-21-p1');
 assert.notEqual(evidence.restyle.history.request,evidence.restyle.current.request);
});

test('开发版使用已验证的独立副本，随附文档缺失不阻止恢复，副本缺失须暂停',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-release-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const release=await createWorkflowRuntime({runProcess:probe}).requireBundledWorkflow(component);
 await cp(release.root,root,{recursive:true});
 const runtime=createWorkflowRuntime({runProcess:probe,currentVersion:release.version,releases:[{...release,root}]});
 const fixture=await setup(t,{runtime});
 await fixture.install(component);
 const {fingerprint,id}=await sync(fixture,component);
 const input={name:component,fingerprint,id};
 assert.equal((await fixture.call(development,{...input,action:'validate'})).status,'passed');
 await fixture.call(development,{...input,action:'activate'});
 const active=async()=>(await fixture.report()).workflows.find(item=>item.name===component);
 await rename(join(root,'SKILL.md'),join(root,'SKILL.offline'));
 assert.equal((await active()).fingerprint,fingerprint);
 const folder=join(fixture.directory,'releases');
 const index=JSON.parse(await readFile(join(folder,component+'.json'),'utf8'));
 const independent=join(folder,index.history.find(r=>r.fingerprint===fingerprint).id,'SKILL.md');
 await rename(independent,independent+'.offline');
 assert.equal((await active()).ready,false);
});

test('候选目录与只读来源重叠时拒绝写入',async t=>{
 const fixture=await setup(t,{overlap:true});
 await fixture.install(style);
 await assert.rejects(sync(fixture,style),/目录.*重叠/);
 await assert.rejects(readdir(fixture.directory),{code:'ENOENT'});
});

test('切换只接受同一份通过的候选，独立保存后再改候选也不影响现行版本',async t=>{
 const fixture=await setup(t),{install,call,report,directory}=fixture;
 await install(component,'references/component-identification.md');
 const current=async()=>(await report()).workflows.find(item=>item.name===component);
 const initial=await current();
 const original=await confirmPanel(fixture);
 const saved=await call('/api/projects/'+original.projectId);
 const candidate=await sync(fixture,component);
 const action={action:'activate',name:component,id:candidate.id,fingerprint:candidate.fingerprint};
 assert.match((await call(development,action,409)).error,/验证/);
 const passed=await call(development,{...action,action:'validate'});
 assert.equal(passed.status,'passed',passed.message);
 await call(development,{...action,fingerprint:'0'.repeat(64)},409);
 assert.deepEqual(await current(),initial);
 await call(development,action);
 await appendFile(join(directory,candidate.id,'references/component-identification.md'),'后续改动');
 const active=await current();
 assert.equal(active.ready,true);
 assert.equal(active.version,candidate.version);
 assert.equal(active.fingerprint,candidate.fingerprint);
 assert.equal(original.workflow.fingerprint,initial.fingerprint);
 const fresh=await confirmPanel(fixture);
 assert.equal(fresh.workflow.fingerprint,active.fingerprint);
 const queued=await call('/api/projects/'+fresh.projectId);
 await call(development,{action:'rollback',name:component,version:initial.version,fingerprint:initial.fingerprint});
 assert.deepEqual(await call('/api/projects/'+original.projectId),saved);
 assert.deepEqual(await call('/api/projects/'+fresh.projectId),queued);
});

test('从更多启用、重开后切回上一版并返回原工程',async t=>{
 const fixture=await setup(t),{origin,call,install,home}=fixture;
 await install(style);
 const project=await call('/api/projects',{name:'切回验证',width:128,height:128},201);
 async function open(origin){
  const page=await openEditorPage({origin,projectId:project.id});
  if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
  page.$('#project-more').open=true;
  await page.click('#runtime-settings-button');
  return page;
 }
 const page=await open(origin);
 await page.click('#workflow-sync-'+style);
 await page.click('#workflow-validate-'+style);
 assert.equal(page.$('#workflow-activate-'+style)?.textContent,'启用');
 await page.click('#workflow-activate-'+style);
 assert.match(page.$('#workflow-source-'+style).textContent,/change-ui-style-dev-/);
 await page.dispose();
 await fixture.close();
 const next=await setup(t,{existing:home});
 const reopened=await open(next.origin);
 assert.match(reopened.$('#workflow-rollback-'+style)?.textContent,/切回.*change-ui-style-2026-12-21-p1/);
 await reopened.click('#workflow-rollback-'+style);
 assert.match(reopened.$('#workflow-source-'+style).textContent,/change-ui-style-2026-12-21-p1/);
 await reopened.click('#runtime-settings-back');
 assert.equal(reopened.$('#project-title').textContent,'切回验证');
 await reopened.dispose();
 await next.close();
 const after=await setup(t,{existing:home});
 assert.equal((await after.report()).workflows.find(item=>item.name===style).version,'change-ui-style-2026-12-21-p1');
});

test('切换打开画布规则后，插件新开与复用地址均指向已验证的独立入口',async t=>{
 const fixture=await setup(t),{install,call,origin}=fixture;
 const source=await install(plugin);
 const candidate=await sync(fixture,plugin);
 const input={name:plugin,id:candidate.id,fingerprint:candidate.fingerprint};
 const before=await openCanvas(origin,{},call);
 assert.equal(before.workflow?.name,plugin);
 assert.notEqual(before.workflow.fingerprint,input.fingerprint);
 assert.equal((await call(development,{...input,action:'validate'})).status,'passed');
 await call(development,{...input,action:'activate'});
 await rename(source,source+'.old');
 for(const args of [{},{currentCanvasUrl:before.url}]){
  const {url,workflow}=await openCanvas(origin,args,call);
  assert.ok(url);
  assert.equal(workflow.fingerprint,input.fingerprint);
  assert.match(await readFile(workflow.skillFile,'utf8'),/测试规则：使用深色外框/);
 }
});

test('切换失败保留现行版本，退回后原试做仍能核对原规则、输入和待回执额度',async t=>{
 const fixture=await setup(t),{call,report,home,install}=fixture;
 const source=await install(style);
 const sourcePath=join(home,'主页.png'),promptPath=join(home,'主页.md');
 await writeFile(sourcePath,solidPng(33,21));
 await writeFile(promptPath,'# 主页\n改为积木风格');
 const start=()=>call('/api/canvas/restyle/start',{stem:'主页',instructions:'改为积木风格',sourcePath,promptPath,operationId:randomUUID()});
 const activate=async()=>{
  const candidate=await sync(fixture,style);
  const input={name:style,id:candidate.id,fingerprint:candidate.fingerprint};
  const passed=await call(development,{...input,action:'validate'});
  assert.equal(passed.status,'passed',passed.message);
  return call(development,{...input,action:'activate'});
 };
 const first=await activate();
 const {requestId}=await start();
 const syncTask=()=>call('/api/canvas/restyle/sync',{requestId});
 await call('/api/canvas/restyle/begin',{requestId,confirmed:true});
 const pending=await syncTask();
 assert.equal(pending.workflow.version,first.version);
 assert.equal(pending.budget.remaining,0);
 await appendFile(join(source,'SKILL.md'),'第二版');
 const second=await activate();
 const rollback={action:'rollback',name:style,...first};
 const path=pending.resources['SKILL.md'];
 await rename(path,path+'.old');
 assert.match((await call(development,rollback,409)).error,/恢复|重试/);
 assert.match((await syncTask()).workflowIssue,/恢复/);
 assert.equal((await start()).workflow.fingerprint,second.fingerprint);
 await rename(path+'.old',path);
 assert.deepEqual(await syncTask(),pending);
 const latest=await call('/api/canvas/restyle/workflow',{});
 await rename(latest.resources['SKILL.md'],latest.resources['SKILL.md']+'.offline');
 const blocked=(await report()).workflows.find(item=>item.name===style);
 assert.equal(blocked.ready,false);
 assert.equal(blocked.version,second.version);
 await call(development,rollback);
 await call(development,rollback,409);
 assert.equal((await start()).workflow.fingerprint,first.fingerprint);
 assert.deepEqual(await syncTask(),pending);
 await fixture.close();
 const official=await setup(t,{existing:home,official:true});
 const release=await official.call('/api/canvas/restyle/workflow',{});
 assert.equal(release.workflow.version,'change-ui-style-2026-12-21-p1');
 assert.equal((await official.report()).development,undefined);
 await official.call(development,rollback,404);
});
