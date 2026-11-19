import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {createBridge} from '../../src/bridge/server.js';

async function fixture(t,{timeoutMs=40}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-analysis-closeout-')),envelopes=[],service=new ProjectService(root);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs,transport:{async submit(e){envelopes.push(e);return {receipt:'queued-original',acceptedAt:new Date().toISOString()};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 let p=(await call('/api/projects',{name:'超时分析',width:512,height:512})).value;const base='/api/projects/'+p.id;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));p=(await call(base+'/references',{name:'参考.png',role:'structure',png:png.toString('base64')})).value;
 const input={pageId:p.pages[0].id,referenceIds:[p.referencePlanning.references[0].id],visualBasis:{mode:'uploaded',referenceId:p.referencePlanning.references[0].id}};
 await call(base+'/continuous-analysis',input);
 const requestId=service.current(p.id).referencePlanning.requests[0].requestId,session=(await call('/api/planning-codex/binding')).value.sessionToken,expected=timeoutMs<1000?'unknown':'queued',deadline=Date.now()+5000;
 let persisted,mirrored;
 do{persisted=await call('/api/planning-codex/requests/'+requestId,undefined,{'X-LayerScene-Session':session});mirrored=await call(base);if(persisted.value.status===expected&&mirrored.value.referencePlanning.requests.find(r=>r.requestId===requestId)?.status===expected)break;await delay(10);}while(Date.now()<deadline);
 assert.equal(persisted.value.status,expected,'原请求达到待测试状态');assert.equal(mirrored.value.referencePlanning.requests.find(r=>r.requestId===requestId)?.status,expected,'公开工程镜像完成状态更新');
 assert.equal((await call(base+'/save',{})).status,200,'状态镜像保存完成后再注入保存故障');
 const request=service.current(p.id).referencePlanning.requests[0];
 const close={requestId:request.requestId,operationId:'close-original',confirmed:true};
 return {root,server,origin,service,call,p,base,input,envelopes,request,close};
}

test('未知分析明确结束等待，保留证据、重复幂等、冷重开可删除且迟到结果不应用',async t=>{
 const f=await fixture(t);assert.equal(f.request.status,'unknown');
 const closed=await f.call(f.base+'/close-analysis',f.close);assert.equal(closed.status,200,'应提供结束未知分析等待的接口');
 const r=closed.value.referencePlanning.requests[0];assert.equal(r.status,'closed');assert.equal(r.closure.previousStatus,'unknown');assert.equal(r.closure.lastConfirmedStatus,'queued');assert.match(r.error,/超时/);assert.equal(r.receipt.receipt,'queued-original');
 assert.equal((await f.call(f.base+'/close-analysis',f.close)).value.revision,closed.value.revision);
 const repeated=await f.call(f.base+'/close-analysis',{...f.close,operationId:'different'});assert.equal(repeated.status,200);assert.equal(repeated.value.referencePlanning.requests[0].closure.operationId,f.close.operationId);
 const e=f.envelopes[0],late=await f.call('/api/planning-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'迟到结果',source:{host:'test',interface:'test',responseId:'late'},result:{}},{Authorization:'Bearer '+e.callback.token});
 assert.equal(late.status,409);assert.equal(f.service.current(f.p.id).referencePlanning.versions.length,0);assert.equal(f.envelopes.length,1);
 const cold=new ProjectService(f.root);await cold.open(f.p.id);assert.equal(cold.current(f.p.id).referencePlanning.requests[0].status,'closed');
 await cold.changeProjectPresence(f.p.id,{revision:cold.current(f.p.id).revision,operationId:'after'},true);
 assert.equal((await cold.list()).length,0);
});

test('结束等待拒绝未确认、其他工程、仍排队或仍执行的请求',async t=>{
 const f=await fixture(t,{timeoutMs:60_000});assert.equal(f.request.status,'queued');
 assert.equal((await f.call(f.base+'/close-analysis',{...f.close,confirmed:false})).status,400);
 assert.equal((await f.call(f.base+'/close-analysis',f.close)).status,409);
 const other=(await f.call('/api/projects',{name:'另一工程',width:512,height:512})).value;
 assert.equal((await f.call('/api/projects/'+other.id+'/close-analysis',f.close)).status,409);
 const e=f.envelopes[0];await f.call('/api/planning-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running'},{Authorization:'Bearer '+e.callback.token});
 assert.equal((await f.call(f.base+'/close-analysis',f.close)).status,409);assert.equal(f.envelopes.length,1);
});

test('结束旧分析后只有再次明确点击才新建分析，不复活原请求',async t=>{
 const f=await fixture(t);assert.equal((await f.call(f.base+'/close-analysis',f.close)).status,200);
 await delay(50);assert.equal(f.envelopes.length,1);
 const next=await f.call(f.base+'/continuous-analysis',f.input);assert.equal(next.status,200);assert.notEqual(next.value.requestId,f.request.requestId);
 assert.notEqual(next.value.status,'closed');
 await delay(15);assert.equal(f.envelopes.length,2);assert.equal(f.service.current(f.p.id).referencePlanning.requests[0].status,'closed');
});

test('任务中心明确结束未知分析等待，取消与刷新不派发，重开保留结束事实',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 await page.click('#reference-button');assert.equal(!!page.$('#planning-recover'),false);assert.equal(!!page.$('#current-analysis-close'),false);assert.equal(!!page.$('#close-analysis-'+f.request.requestId),false);
 await page.click('#task-recovery-button');
 const closeId='#task-recovery-close-'+f.request.requestId;
 assert.ok(page.$(closeId),'结束等待应在任务中心可达');
 await page.click(closeId);await page.click('#analysis-close-cancel');assert.equal(f.service.current(f.p.id).referencePlanning.requests[0].status,'unknown');
 await page.click('#task-recovery-refresh');assert.equal(f.envelopes.length,1);
 await page.click(closeId);await page.click('#analysis-close-apply');
 assert.match(page.$('#task-recovery-status').textContent,/结束/);assert.equal(page.$(closeId),null);
 const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(page.$('#task-recovery-list')),/结束.*等待/);
 await page.click('#task-recovery-back');assert.equal(page.$('#workflow-panel').hidden,true);
 await page.click('#task-recovery-button');assert.match(text(page.$('#task-recovery-list')),/结束.*等待/);assert.equal(f.envelopes.length,1);
});

test('结束等待保存阻塞如实失败，同一操作可续存且不重派',async t=>{
 const f=await fixture(t),original=f.service.save.bind(f.service);let blocked=true;
 f.service.save=async id=>{if(blocked)throw new Error('controlled save failure');return original(id);};
 const failed=await f.call(f.base+'/close-analysis',f.close);assert.equal(failed.status,503);
 assert.match(failed.value.error,/保存/);
 blocked=false;const retried=await f.call(f.base+'/close-analysis',f.close);assert.equal(retried.status,200);
 assert.equal(retried.value.referencePlanning.requests[0].status,'closed');assert.equal(f.envelopes.length,1);
 const cold=new ProjectService(f.root);await cold.open(f.p.id);assert.equal(cold.current(f.p.id).referencePlanning.requests[0].status,'closed');
});

test('认证终态已保存但工程镜像保存失败，服务重开后仍可补存并解除占用',async t=>{
 const f=await fixture(t),original=f.service.save.bind(f.service);
 f.service.save=async()=>{throw new Error('controlled save failure');};
 assert.equal((await f.call(f.base+'/close-analysis',f.close)).status,503);f.service.save=original;
 const cold=new ProjectService(f.root);await cold.open(f.p.id);assert.equal(cold.current(f.p.id).referencePlanning.requests[0].status,'unknown');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:cold}));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const response=await fetch(origin+f.base+'/close-analysis',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({...f.close,operationId:'after-restart'})});
 assert.equal(response.status,200);const project=await response.json();assert.equal(project.referencePlanning.requests[0].status,'closed');assert.equal(project.referencePlanning.requests[0].closure.operationId,f.close.operationId);assert.equal(f.envelopes.length,1);
 await cold.changeProjectPresence(f.p.id,{revision:project.revision,operationId:'delete-after-repair'},true);
});

test('任务中心把结束记录补存与原结果恢复分开，保存受阻后补存同一终态',async t=>{
 const f=await fixture(t),original=f.service.save.bind(f.service);f.service.save=async()=>{throw new Error('controlled closure persistence failure');};
 assert.equal((await f.call(f.base+'/close-analysis',f.close)).status,503);f.service.save=original;
 const task=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(task.actions.closeAnalysis,true);assert.equal(task.actions.restoreReturn,false);
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');
 assert.equal(page.$('#task-recovery-save-'+f.request.requestId),null);await page.click('#task-recovery-close-'+f.request.requestId);await page.click('#analysis-close-apply');
 assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'closed');assert.equal(f.envelopes.length,1);
});

test('图片制作未知记录不能通过分析结束等待入口放行',async()=>{
 const threadId='01a18b5e-80fa-7bb1-8a3f-2d5ebe268797';let sends=0;
 const bridge=createBridge({threadId,timeoutMs:20,transport:{async submit(){sends++;return {};}},prepareRequest:input=>({context:input.context})});
 await bridge.submit({requestId:'image-task',targetThreadId:threadId,text:'受控制作',context:{kind:'component-generation',projectId:'project'}});await delay(40);
 await assert.rejects(bridge.closeAnalysis('image-task',{projectId:'project',operationId:'close-image',confirmed:true}),/不属于.*组件分析/);assert.equal(sends,1);
});

test('未知分析在删除时仅提醒；取消保留工程，确认后可恢复原分析',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#delete-project-'+f.p.id);
 assert.match(page.$('#project-delete-warning')?.textContent??'',/已发出.*不会取消/);
 await page.click('#project-delete-cancel');assert.equal((await f.call('/api/projects')).value.length,1);
 await page.click('#delete-project-'+f.p.id);await page.click('#project-delete-apply');
 assert.equal((await f.call('/api/projects')).value.length,0);
 assert.equal((await f.call(f.base+'/open',{})).status,409);
 await page.click('#restore-project-'+f.p.id);
 assert.equal((await f.call(f.base+'/open',{})).value.referencePlanning.requests[0].status,'unknown');
 assert.equal(f.envelopes.length,1);
});

test('已删除工程不接受迟到分析回写，永久删除后原请求不能重建工程',async t=>{
 const f=await fixture(t),file=join(f.root,f.p.id,'project.json'),envelope=f.envelopes[0],context=envelope.context;
 const receive=()=>f.call('/api/planning-codex/callback/'+envelope.requestId,{requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'原结果',source:{host:'test',interface:'test',responseId:'late-after-delete'},result:{projectId:context.projectId,pageId:context.pageId,inputDigest:context.inputDigest}},{Authorization:'Bearer '+envelope.callback.token});
 const saved=await readFile(file,'utf8');
 assert.equal((await f.call(f.base+'/delete-project',{revision:f.p.revision,operationId:'archive-pending'})).status,200);
 const archived=await receive();assert.equal(archived.status,409);assert.match(archived.value.error,/工程已删除/);
 assert.equal(await readFile(file,'utf8'),saved);
 assert.equal((await f.call(f.base+'/purge-project',{revision:f.p.revision,operationId:'purge-pending',confirmed:true})).status,200);
 const purged=await receive();assert.equal(purged.status,409);assert.match(purged.value.error,/永久删除/);
 await assert.rejects(readFile(file),error=>error.code==='ENOENT');
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.length,0);
 assert.equal(f.envelopes.length,1);
});
