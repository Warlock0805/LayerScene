import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function fixture(t,options={}){
 const root=await mkdtemp(join(tmpdir(),'ls-management-recovery-')),service=new ProjectService(join(root,'projects')),project=await service.create({name:'恢复工程',width:512,height:512}),opened=[];
 let checks=0,reachable=true;
 const clientOptions={privateDirectory:root,discover:async()=>join(root,'Codex.exe'),inspectProgram:async executable=>{checks++;return {executable,version:'1.0.0',identity:'受控本机客户端',reachable,capabilities:{open:{status:'verified',detail:'受控系统注册'}}};}};
 const running=await startTestServer(()=>createEditorServer({root:service.root,service,clientOptions,bindingOptions:{privateDirectory:root,openClient:async url=>{opened.push(url);return {status:'unknown'};},...options}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));await rm(root,{recursive:true,force:true});});
 const html=await(await fetch(running.origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 return {...running,root,service,project,opened,call,checks:()=>checks,setReachable:value=>{reachable=value;},path:`/api/projects/${project.id}/manual-binding`};
}

test('未知预填有限等待后可返回画布，核对与冷重开沿用原连接单且不再打开',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='保留输入与原预算';await page.click('#conversation-button');await page.click('#conversation-bind-project');await page.click('#conversation-bind-project');
 const first=await f.call(f.path);assert.equal(first.operation.state,'open-unknown');assert.equal(f.opened.length,1);
 await page.advanceTimers(30000);assert.match(page.$('#conversation-status').textContent,/前台等待已到期.*待核对/);assert.match(page.$('#conversation-binding-status').textContent,/打开结果未知/);
 await page.click('#conversation-binding-check');assert.equal((await f.call(f.path)).operation.id,first.operation.id);assert.equal(f.opened.length,1);
 await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'保留输入与原预算');assert.equal(page.$('#conversation-workbench').hidden,true);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>reopened.dispose());await reopened.click('#conversation-button');await reopened.click('#conversation-binding-check');assert.equal((await f.call(f.path)).operation.id,first.operation.id);assert.equal(f.opened.length,1);
});

test('停止等待释放在途页面等待，迟到返回仍归原单且原输入保留',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');await page.click('#conversation-bind-project');page.$('#codex-instruction').value='等待期间的输入';
 const gate=page.delayNextResponse({path:f.path+'/begin'});let settled=false;
 const pending=page.click('#conversation-bind-project').then(()=>{settled=true;});await gate.arrived;
 await page.click('#conversation-stop-wait');await new Promise(r=>setTimeout(r,30));assert.equal(settled,true);assert.match(page.$('#conversation-status').textContent,/已停止当前页面等待.*原操作仍可核对/);
 const original=await f.call(f.path);assert.equal(original.operation.state,'open-unknown');
 gate.release();await pending;await page.idle();assert.equal(page.pendingTimers().some(timer=>timer.inMs===30000),false);await page.click('#conversation-binding-check');assert.equal((await f.call(f.path)).operation.id,original.operation.id);assert.equal(f.opened.length,1);
 await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'等待期间的输入');
});

test('连接单查询保留冻结摘要、代次和最后更新时间，停止等待不结束原单',async t=>{
 const f=await fixture(t);const initial=await f.call(f.path+'/begin',{confirmed:true}),record=initial.operation;
 assert.equal(typeof record.bindingGeneration,'string');assert.equal(record.inputDigest,record.digest);assert.equal(typeof record.updatedAt,'number');assert.equal(record.resultReceived,false);assert.equal(record.bindingSaved,false);
 const coldService=new ProjectService(f.service.root);await coldService.open(f.project.id);
 const inspected=await f.call(f.path);assert.equal(inspected.operation.bindingGeneration,record.bindingGeneration);assert.equal(inspected.operation.inputDigest,record.inputDigest);assert.equal(inspected.operation.id,record.id);
});

async function hostFixture(t,{projectFileIO}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-host-recovery-')),service=new ProjectService(root,{projectFileIO}),project=await service.create({name:'管理恢复',width:512,height:512}),envelopes=[];
 const control='00000000-0000-0000-0000-000000000081';
 await service.selectCodexProject(project.id,{actor:'user',host:'local',projectId:'native-project',name:'本机项目'});
 await service.bindConversation(project.id,{actor:'user',role:'planning',operationId:'seed',evidence:'受控宿主边界',binding:{host:'local',projectId:'native-project',threadId:control,title:'规划'}});
 const servers=[];let verifications=0,generation=0;
 const start=async(activeService=service)=>{
  const running=await startTestServer(()=>createEditorServer({root,service:activeService,bindingOptions:{privateDirectory:join(root,'.private')},codex:{routing:true,controlThreadId:control,connectionGeneration:()=>generation,knownConnectionGeneration:()=>generation,verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,connectionGeneration,checkedAt:new Date().toISOString(),status:'available'}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified',evidence:'受控外部宿主边界'}])),transport:{async submit(e){envelopes.push(e);return {receipt:'queued'};}},verifyIdentity:async({challenge,proof})=>{verifications++;if(proof!=='controlled-proof')throw new Error('签名无效');return {operationId:challenge.operationId,digest:challenge.digest,host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000082'};}}}));servers.push(running.server);
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body,headers={})=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};return {...running,call};
 };
 t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(root,{recursive:true,force:true});});
 const s=await start(),catalog=await s.call('/api/host/projects',{operationId:'catalog',workspaceId:project.id}),e=envelopes.at(-1),auth={Authorization:'Bearer '+e.management.token},c=await s.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},auth);
 await s.call(e.management.url+'/result',{claimId:c.claimId,inputDigest:e.management.inputDigest,status:'completed',result:{projects:[{projectId:'native-project',hostId:'local',projectKind:'local',label:'本机项目',path:'E:/controlled'}]}},auth);
 return {root,service,project,envelopes,start,s,verifications:()=>verifications,setGeneration:value=>{generation=value;},path:`/api/projects/${project.id}/conversations`};
}
async function creating(f){
 const initial=await f.s.call(f.path+'/ensure',{operationId:'original-create',role:'editing',pageId:f.project.pages[0].id,confirmed:true});assert.equal(initial.status,200);
 const e=f.envelopes.at(-1),auth={Authorization:'Bearer '+e.management.token},claim=await f.s.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},auth),body={claimId:claim.claimId,inputDigest:e.management.inputDigest};
 assert.equal((await f.s.call(e.management.url+'/begin-create',body,auth)).execute,true);
 const result={thread:{threadId:'00000000-0000-0000-0000-000000000082',hostId:'local',projectId:'native-project',title:'原创建界面聊天',role:'editing',workspaceId:f.project.id,interfaceId:claim.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:'00000000-0000-0000-0000-000000000082',hostId:'local'},proof:'controlled-proof'};
 return {e,auth,body,result};
}

test('关联结果等待中同Codex项目更换规划绑定，旧代次结果只保留原操作',async t=>{
 const {createManualBinding}=await import('../../src/editor/manual-binding.js'),{readFile}=await import('node:fs/promises'),f=await hostFixture(t),threadId='00000000-0000-0000-0000-000000000082';
 const pending=await f.s.call(f.path+'/associate',{operationId:'old-generation-association',role:'editing',pageId:f.project.pages[0].id,threadId});assert.equal(pending.status,200);
 const e=f.envelopes.at(-1),auth={Authorization:'Bearer '+e.management.token},claim=await f.s.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},auth),body={claimId:claim.claimId,inputDigest:e.management.inputDigest},count=f.envelopes.length;
 assert.equal((await f.s.call(e.management.url+'/begin-initialize',body,auth)).execute,true);
 const manual=createManualBinding({service:f.service,privateDirectory:join(f.root,'.manual-generation'),openClient:async()=>({status:'opened'}),verifyIdentity:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,host:'local',projectId:'native-project',projectName:'本机项目',threadId:'00000000-0000-0000-0000-000000000083',threadTitle:'新规划聊天'})});
 const begun=await manual.begin(f.project.id,{kind:'project-change',confirmed:true}),order=JSON.parse(await readFile(join(f.root,'.manual-generation','.connection-orders',begun.operation.id+'.json'),'utf8'));
 await manual.receive(order.id,order.callbackToken,{projectId:f.project.id,operationId:order.id,digest:order.digest,proof:'controlled-manual'});const impact=await manual.preview(f.project.id);assert.equal((await manual.confirm(f.project.id,{confirmed:true,orderId:order.id,confirmationDigest:impact.change.confirmationDigest})).bound,true);
 const result={thread:{threadId,hostId:'local',projectId:'native-project',title:'旧代次候选',role:'editing',workspaceId:f.project.id,interfaceId:claim.request.interfaceId},evidence:{tool:'list_threads',environment:'local'},proof:'controlled-proof'};
 const late=await f.s.call(e.management.url+'/result',{...body,status:'completed',result},auth);assert.equal(late.status,409);assert.match(late.error,/工程绑定代次/);
 const state=await f.s.call(f.path+`?pageId=${f.project.pages[0].id}`);assert.equal(state.editing.current,null);assert.equal(state.planning.current.threadId,'00000000-0000-0000-0000-000000000083');
 const history=await f.s.call(f.path+'/operations'),original=history.operations.find(o=>o.operationId==='old-generation-association');assert.equal(original.resultReceived,true);assert.equal(original.bindingSaved,false);assert.equal((await f.s.call(e.management.url)).status,409);assert.equal(f.envelopes.length,count);
});

test('真实创建结果保存失败明确待保存，冷重开只保存原结果且许可与预算保持',async t=>{
 const f=await hostFixture(t),r=await creating(f),count=f.envelopes.length;
 const {rename,mkdir}=await import('node:fs/promises'),path=join(f.service.directory(f.project.id),'project.json'),held=path+'.held';await rename(path,held);await mkdir(path);
 const failed=await f.s.call(r.e.management.url+'/result',{...r.body,status:'completed',result:r.result},r.auth);
 assert.equal(failed.status,200);assert.equal(failed.operation.state,'pending-save');assert.equal(failed.operation.resultReceived,true);assert.equal(failed.operation.bindingSaved,false);assert.equal(f.service.conversationState(f.project.id,{pageId:f.project.pages[0].id}).editing.current,null);
 await rm(path,{recursive:true});await rename(held,path);
 const verified=f.verifications(),coldService=new ProjectService(f.root);await coldService.open(f.project.id);const cold=await f.start(coldService),saved=await cold.call(r.e.management.url);
 assert.equal(saved.state,'bound');assert.equal(saved.operation.bindingSaved,true);assert.equal(saved.operation.operationId,'original-create');assert.equal(saved.binding.threadId,r.result.thread.threadId);assert.equal(f.envelopes.length,count);assert.equal(f.verifications(),verified);
 assert.equal((await cold.call(r.e.management.url+'/begin-create',r.body,r.auth)).execute,false);assert.equal((await cold.call(r.e.management.url+'/result',{...r.body,status:'completed',result:r.result},r.auth)).state,'bound');
 assert.equal((await cold.call(r.e.management.url+'/result',{...r.body,status:'completed',result:{...r.result,thread:{...r.result.thread,title:'冲突结果'}}},r.auth)).status,409);assert.equal(f.envelopes.length,count);assert.equal(coldService.current(f.project.id).componentGeneration?.tasks?.length??0,0);assert.equal(coldService.current(f.project.id).referencePlanning?.approvals?.length??0,0);
});

test('未知创建重复核对只复用原核对操作，迟到成功归原创建且不再取得创建许可',async t=>{
 const f=await hostFixture(t),r=await creating(f),before=f.envelopes.length;
 await f.s.call(r.e.management.url+'/result',{...r.body,status:'unknown',error:'创建回执丢失'},r.auth);
 const body={role:'editing',pageId:f.project.pages[0].id,creationOperationId:'original-create'};
 const first=await f.s.call(f.path+'/reconcile',{...body,operationId:'first-check'}),second=await f.s.call(f.path+'/reconcile',{...body,operationId:'second-check'});
 assert.equal(first.status,200);assert.equal(second.operation.operationId,first.operation.operationId);assert.equal(f.envelopes.length,before+1);
 const query=f.envelopes.at(-1),auth={Authorization:'Bearer '+query.management.token},claim=await f.s.call(query.management.url+'/claim',{inputDigest:query.management.inputDigest},auth);
 assert.equal((await f.s.call(query.management.url+'/begin-create',{claimId:claim.claimId,inputDigest:query.management.inputDigest},auth)).status,409);
 const late=await f.s.call(r.e.management.url+'/result',{...r.body,status:'completed',result:r.result},r.auth);assert.equal(late.state,'bound');
 const again=await f.s.call(f.path+'/reconcile',{...body,operationId:'third-check'});assert.equal(again.operation.operationId,'original-create');assert.equal(again.binding.threadId,r.result.thread.threadId);assert.equal(f.envelopes.length,before+1);assert.equal((await f.s.call(r.e.management.url+'/begin-create',r.body,r.auth)).execute,false);
});

test('尚未取得单次许可的未知创建也只能核对，不能补领外部创建许可',async t=>{
 const f=await hostFixture(t);await f.s.call(f.path+'/ensure',{operationId:'unreceipted',role:'editing',pageId:f.project.pages[0].id,confirmed:true});
 const e=f.envelopes.at(-1),auth={Authorization:'Bearer '+e.management.token},claim=await f.s.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},auth),body={claimId:claim.claimId,inputDigest:e.management.inputDigest};
 await f.s.call(e.management.url+'/result',{...body,status:'unknown',error:'外部效果未知'},auth);
 assert.equal((await f.s.call(e.management.url+'/begin-create',body,auth)).execute,false);
});

test('停止页面等待后可信迟到回写保存原结果，返回画布仍需单独开始业务',async t=>{
 let verified=0;const f=await fixture(t,{verifyIdentity:async({proof,challenge})=>{verified++;assert.equal(proof,'controlled-native-proof');return {...challenge,host:'controlled-host',projectId:'controlled-project',projectName:'受控项目',threadId:'00000000-0000-0000-0000-000000000083',threadTitle:'原规划聊天'};}});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());page.$('#codex-instruction').value='明确开始前保留';await page.click('#conversation-button');await page.click('#conversation-bind-project');await page.click('#conversation-bind-project');
 const original=(await f.call(f.path)).operation;await page.click('#conversation-stop-wait');
 const {readFile}=await import('node:fs/promises'),order=JSON.parse(await readFile(join(f.root,'.connection-orders',original.id+'.json'),'utf8'));
 const payload={projectId:f.project.id,operationId:order.id,digest:order.digest,proof:'controlled-native-proof'},response=await fetch(f.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify(payload)});assert.equal(response.status,200);
 const saved=await f.call(f.path);assert.equal(saved.bound,true);assert.equal(saved.operation.id,original.id);assert.equal(saved.operation.bindingSaved,true);assert.equal(f.opened.length,1);assert.equal(verified,1);
 await page.click('#conversation-binding-check');assert.match(page.$('#conversation-binding-status').textContent,/绑定已保存.*单独点击开始/);await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'明确开始前保留');assert.equal(f.service.current(f.project.id).componentGeneration?.tasks?.length??0,0);
});

test('重新连接只检查02客户端能力，保留原连接单和预算并显示实际失败原因',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');await page.click('#conversation-bind-project');await page.click('#conversation-bind-project');const original=(await f.call(f.path)).operation;
 const count=f.checks();await page.click('#conversation-reconnect');assert.equal(f.checks(),count+1);assert.match(page.$('#conversation-status').textContent,/客户端接入已重新检查/);assert.equal((await f.call(f.path)).operation.id,original.id);assert.equal(f.opened.length,1);
 f.setReachable(false);await page.click('#conversation-reconnect');assert.match(page.$('#conversation-status').textContent,/客户端程序不可达/);assert.equal((await f.call(f.path)).operation.id,original.id);assert.equal(f.opened.length,1);assert.equal(f.service.current(f.project.id).componentGeneration?.tasks?.length??0,0);
});

test('停止候选等待后启动另一管理动作，不会恢复已停止的旧页面等待',async t=>{
 const f=await hostFixture(t),page=await openEditorPage({origin:f.s.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 const loading=page.click('#conversation-editing-candidates');await page.idle();const original=f.envelopes.at(-1);
 await page.click('#conversation-stop-wait');await loading;await page.click('#conversation-editing-create');
 const auth={Authorization:'Bearer '+original.management.token},claim=await f.s.call(original.management.url+'/claim',{inputDigest:original.management.inputDigest},auth);await f.s.call(original.management.url+'/result',{claimId:claim.claimId,inputDigest:original.management.inputDigest,status:'completed',result:{threads:[]}},auth);
 await page.advanceTimers(700);assert.equal(!!page.$('#conversation-editing-choices'),false);assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);
});

test('候选查询前台等待到期后原操作完成会更新可选聊天，且不再次派发查询',async t=>{
 const f=await hostFixture(t),page=await openEditorPage({origin:f.s.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 const loading=page.click('#conversation-planning-candidates');await page.idle();const original=f.envelopes.at(-1),count=f.envelopes.length;
 await page.advanceTimers(30000);await loading;assert.match(page.$('#conversation-status').textContent,/前台等待已到期/);
 const auth={Authorization:'Bearer '+original.management.token},claim=await f.s.call(original.management.url+'/claim',{inputDigest:original.management.inputDigest},auth);
 const returned=await f.s.call(original.management.url+'/result',{claimId:claim.claimId,inputDigest:original.management.inputDigest,status:'completed',result:{threads:[{threadId:'00000000-0000-0000-0000-000000000082',hostId:'local',projectId:'native-project',title:'可关联的界面设计聊天'}]}},auth);assert.equal(returned.status,200,JSON.stringify(returned));
 await page.advanceTimers(1200);
 assert.ok(page.$('#conversation-planning-choices'));assert.equal(page.$('#conversation-chats').disabled,false);assert.equal(page.$('#conversation-chats').children.some(n=>n.value==='00000000-0000-0000-0000-000000000082'),true);
 assert.doesNotMatch(page.$('#conversation-status').textContent,/前台等待已到期/);assert.equal(f.envelopes.length,count);
 await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

async function controlledProjectWrite(){
 const {writeFile}=await import('node:fs/promises');let active=false,arrive,release;
 const arrived=new Promise(r=>arrive=r),hold=new Promise(r=>release=r);
 return {arrived,arm(){active=true;},release,io:{async writeFile(...args){if(active){active=false;arrive();await hold;}return writeFile(...args);}}};
}

async function mainChatFixture(t,{createMainThread,projectFileIO,currentSessionOptions={}}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-main-management-')),service=new ProjectService(root,{projectFileIO}),project=await service.create({name:'主聊天恢复',width:256,height:256}),notices=[],servers=[];
 const threadId='00000000-0000-0000-0000-000000000084';let creates=0;
 const start=async(activeService=service)=>{
  const running=await startTestServer(()=>createEditorServer({root,service:activeService,bindingOptions:{privateDirectory:join(root,'.private')},currentSessionOptions,codex:{routing:true,
   readProjectCatalog:async()=>({projects:[{projectId:'native-project',hostId:'local',projectKind:'local',label:'受控项目',path:root}]}),readProjectThreads:async()=>({threads:[]}),
   createMainThread:async input=>{creates++;return createMainThread?createMainThread(input):{threadId,hostId:'local',rawResult:{content:[{type:'text',text:'受控同次创建返回'}]}};},
   inspectThread:async()=>({threadId,host:'local',projectId:'native-project',archived:false}),verifyAvailability:async()=>({status:'available'}),
   verifyCurrentSession:async({proof,challenge})=>({operationId:challenge.operationId,digest:challenge.digest,host:'local',projectId:proof.projectId,threadId:proof.threadId,threadTitle:'原主聊天'}),
   transport:{async submit(envelope){notices.push(envelope);return {accepted:true};}}
  }}));servers.push(running.server);
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body,headers={})=>{const response=await fetch(new URL(path,running.origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {...await response.json(),httpStatus:response.status};};
  return {...running,call};
 };
 t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:30});});
 const s=await start(),base=`/api/projects/${project.id}/conversations`;assert.equal((await s.call(base+'/project',{host:'local',projectId:'native-project'})).httpStatus,200);
 const waitFor=async predicate=>{for(let n=0;n<200;n++){const value=await predicate();if(value)return value;await new Promise(r=>setTimeout(r,10));}assert.fail('原主聊天操作未到达预期状态');};
 return {root,service,project,threadId,notices,start,s,base,waitFor,creates:()=>creates};
}

test('当前主聊天管理历史保留同次创建的冻结身份、结果及保存进度',async t=>{
 let nativeIdentity=null;
 const f=await mainChatFixture(t,{currentSessionOptions:{verifyCurrentSession:async()=>nativeIdentity}});
 const begun=await f.s.call(f.base+'/ensure',{confirmed:true,role:'planning',operationId:'first-page-action'}),operationId=begun.operation.operationId;
 const notice=await f.waitFor(()=>f.notices[0]),original=await f.s.call('/api/host/operations/'+operationId);
 assert.equal(original.operation.inputDigest.length,64);assert.equal(original.operation.bindingGeneration.length,64);assert.equal(original.operation.connectionGeneration,0);
 assert.equal(typeof original.operation.updatedAt,'number');assert.equal(original.operation.resultReceived,true);assert.equal(original.operation.bindingSaved,false);assert.equal(original.operation.creationPermissionGranted,true);
 const {challenge,completion}=notice.currentSessionPreparation,headers={Authorization:'Bearer '+completion.token};
 assert.equal(challenge.digest,original.operation.inputDigest);assert.equal(notice.context.imageCalls,0);
 assert.equal((await f.s.call(completion.url,completion.body,headers)).httpStatus,403,'仅有创建回执和回写凭据时仍需原生身份核验');
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 nativeIdentity={operationId,digest:challenge.digest,host:'local',projectId:'native-project',threadId:f.threadId,threadTitle:'原主聊天'};
 const saved=await f.s.call(completion.url,completion.body,headers);assert.equal(saved.operation.state,'ready');
 assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,f.threadId);
 const history=await f.s.call(f.base+'/operations'),record=history.operations.find(o=>o.operationId===operationId);assert.equal(record.inputDigest,original.operation.inputDigest);assert.equal(record.bindingGeneration,original.operation.bindingGeneration);assert.equal(record.resultReceived,true);assert.equal(record.bindingSaved,true);assert.equal(record.creationPermissionGranted,true);assert.ok(record.updatedAt>=original.operation.updatedAt);
 assert.equal(JSON.stringify(history).includes(completion.token),false);assert.equal(f.creates(),1);assert.equal(f.notices.length,1);assert.equal(f.service.current(f.project.id).componentGeneration?.tasks?.length??0,0);
});

test('当前主聊天创建超时可停止返回，原结果待保存经冷重开核对完成且不重复创建或投递',async t=>{
 const {writeFile}=await import('node:fs/promises');let release,failSave=false;
 const held=new Promise(resolve=>release=resolve),f=await mainChatFixture(t,{createMainThread:()=>held,projectFileIO:{writeFile:async(...args)=>{if(failSave)throw Object.assign(new Error('受控工程保存中断'),{code:'EIO'});return writeFile(...args);}}});
 t.after(()=>release({threadId:f.threadId,hostId:'local'}));
 const page=await openEditorPage({origin:f.s.origin,projectId:f.project.id});t.after(()=>page.dispose());page.$('#codex-instruction').value='保留原输入、批准与预算';
 await page.click('#conversation-button');await page.click('#conversation-editing-create');await f.waitFor(()=>f.creates()===1);
 const before=await f.s.call(f.base+'/operations'),original=before.operations.find(o=>o.kind==='threads.create');assert.ok(original);
 await page.advanceTimers(30000);assert.match(page.$('#conversation-status').textContent,/前台等待已到期.*待核对/);assert.equal(f.notices.length,0);
 await page.click('#conversation-stop-wait');assert.match(page.$('#conversation-status').textContent,/已停止当前页面等待.*原操作仍可核对/);
 await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(page.$('#codex-instruction').value,'保留原输入、批准与预算');
 release({threadId:f.threadId,hostId:'local',rawResult:{content:[{type:'text',text:'同次迟到创建结果'}]}});const notice=await f.waitFor(()=>f.notices[0]),completion=notice.currentSessionPreparation.completion;
 failSave=true;const pending=await f.s.call(completion.url,completion.body,{Authorization:'Bearer '+completion.token});assert.equal(pending.operation.state,'pending-save');assert.equal(f.service.conversationState(f.project.id).editing.current,null);
 failSave=false;f.s.server.closeAllConnections();await new Promise(r=>f.s.server.close(r));const coldService=new ProjectService(f.root);await coldService.open(f.project.id);const cold=await f.start(coldService),reopened=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>reopened.dispose());
 await reopened.click('#conversation-button');await reopened.click('#conversation-editing-recover');
 const restored=await cold.call('/api/host/operations/'+original.operationId);assert.equal(restored.state,'bound');assert.equal(restored.operation.operationId,original.operationId);assert.equal(restored.operation.bindingSaved,true);assert.equal(coldService.conversationState(f.project.id).editing.current.threadId,f.threadId);
 await reopened.click('#conversation-editing-recover');const duplicate=await cold.call(new URL(completion.url).pathname,completion.body,{Authorization:'Bearer '+completion.token});assert.equal(duplicate.operation.state,'ready',JSON.stringify(duplicate));assert.equal(f.creates(),1);assert.equal(f.notices.length,1);
 const conflict=await cold.call(new URL(completion.url).pathname,{...completion.body,threadId:'00000000-0000-0000-0000-000000000085'},{Authorization:'Bearer '+completion.token});assert.equal(conflict.httpStatus,403);assert.equal(coldService.conversationState(f.project.id).editing.current.threadId,f.threadId);
 assert.equal(coldService.current(f.project.id).componentGeneration?.tasks?.length??0,0);assert.equal(coldService.current(f.project.id).referencePlanning?.approvals?.length??0,0);
 await reopened.click('#conversation-back');assert.equal(reopened.$('#conversation-workbench').hidden,true);
});

test('创建结果异步写入期间HTTP查询仍显示原绑定，完成保存才发布同一结果',async t=>{
 const gate=await controlledProjectWrite(),f=await hostFixture(t,{projectFileIO:gate.io}),r=await creating(f),before=f.envelopes.length;
 gate.arm();const saving=f.s.call(r.e.management.url+'/result',{...r.body,status:'completed',result:r.result},r.auth);
 let deadline;try{await Promise.race([gate.arrived,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(new Error('未到达受控工程写入边界')),5000);})]);}finally{clearTimeout(deadline);}
 try{const snapshot=await f.s.call(f.path+`?pageId=${f.project.pages[0].id}`);assert.equal(snapshot.editing.current,null);assert.equal(snapshot.editing.creations[0].status,'creating');assert.equal(f.envelopes.length,before);}finally{gate.release();}
 const saved=await saving;assert.equal(saved.state,'bound');assert.equal((await f.s.call(f.path+`?pageId=${f.project.pages[0].id}`)).editing.current.threadId,r.result.thread.threadId);assert.equal(f.envelopes.length,before);
});

test('原结果待保存期间客户端代次改变，冷重开保留原结果且拒绝发布旧绑定',async t=>{
 const f=await hostFixture(t),r=await creating(f),before=f.envelopes.length;
 const {rename,mkdir}=await import('node:fs/promises'),path=join(f.service.directory(f.project.id),'project.json'),held=path+'.held';await rename(path,held);await mkdir(path);
 const pending=await f.s.call(r.e.management.url+'/result',{...r.body,status:'completed',result:r.result},r.auth);assert.equal(pending.operation.state,'pending-save');assert.equal(pending.operation.connectionGeneration,0);
 await rm(path,{recursive:true});await rename(held,path);const verified=f.verifications();f.setGeneration(1);
 const coldService=new ProjectService(f.root);await coldService.open(f.project.id);const cold=await f.start(coldService),restored=await cold.call(r.e.management.url);assert.equal(restored.status,409);assert.match(restored.error,/连接.*代次/);assert.equal(coldService.conversationState(f.project.id,{pageId:f.project.pages[0].id}).editing.current,null);assert.equal(f.envelopes.length,before);assert.equal(f.verifications(),verified);
});


test('创建结果工程写入期间连接代次改变，提交前拒绝发布并保留原绑定',async t=>{
 const gate=await controlledProjectWrite(),f=await hostFixture(t,{projectFileIO:gate.io}),r=await creating(f),before=f.envelopes.length;
 gate.arm();const saving=f.s.call(r.e.management.url+'/result',{...r.body,status:'completed',result:r.result},r.auth);
 let deadline;try{await Promise.race([gate.arrived,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(new Error('未到达受控工程写入边界')),5000);})]);}finally{clearTimeout(deadline);}
 f.setGeneration(1);gate.release();const result=await saving;
 assert.equal(result.status,409);assert.match(result.error,/连接.*代次/);assert.equal(f.service.conversationState(f.project.id,{pageId:f.project.pages[0].id}).editing.current,null);assert.equal(f.envelopes.length,before);
 const cold=new ProjectService(f.root);await cold.open(f.project.id);assert.equal(cold.conversationState(f.project.id,{pageId:f.project.pages[0].id}).editing.current,null);
});

test('关联与目录核对冷重开后恢复原标识并隔离其他工程，迟到结果归原单',async t=>{
 const f=await hostFixture(t),input={operationId:'original-association',role:'editing',pageId:f.project.pages[0].id,threadId:'00000000-0000-0000-0000-000000000082'};
 const pending=await f.s.call(f.path+'/associate',input);assert.equal(pending.status,200);const original=f.envelopes.at(-1);assert.equal((await f.s.call(f.path+'/candidates',{operationId:'original-directory',role:'editing',pageId:f.project.pages[0].id})).status,202);const before=f.envelopes.length,other=await f.service.create({name:'隔离工程',width:128,height:128});
 const coldService=new ProjectService(f.root);await coldService.open(f.project.id);const cold=await f.start(coldService),history=await cold.call(f.path+'/operations');assert.equal(history.status,200);assert.ok(history.operations.some(o=>o.operationId===input.operationId));assert.ok(history.operations.some(o=>o.operationId==='original-directory'));assert.equal(JSON.stringify(history).includes(original.management.token),false);await coldService.open(other.id);const isolated=await cold.call(`/api/projects/${other.id}/conversations/operations`);assert.equal(isolated.status,200);assert.equal(isolated.operations.length,0);const isolatedPage=await openEditorPage({origin:cold.origin,projectId:other.id});t.after(()=>isolatedPage.dispose());await isolatedPage.click('#conversation-button');assert.doesNotMatch(isolatedPage.$('#conversation-management-history').textContent,/original-association|original-directory/);
 const page=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#conversation-button');assert.match(page.$('#conversation-management-history').textContent,/original-association/);await page.click('#conversation-editing-recover');assert.equal(f.envelopes.length,before);
 const auth={Authorization:'Bearer '+original.management.token},claim=await cold.call(original.management.url+'/claim',{inputDigest:original.management.inputDigest},auth),result={thread:{threadId:input.threadId,hostId:'local',projectId:'native-project',title:'原关联聊天',role:'editing',workspaceId:f.project.id,interfaceId:claim.request.interfaceId},evidence:{tool:'list_threads',environment:'local'},proof:'controlled-proof'};
 assert.equal((await cold.call(original.management.url+'/begin-initialize',{claimId:claim.claimId,inputDigest:original.management.inputDigest},auth)).execute,true);
 const saved=await cold.call(original.management.url+'/result',{claimId:claim.claimId,inputDigest:original.management.inputDigest,status:'completed',result},auth);assert.equal(saved.state,'bound');assert.equal(saved.operation.operationId,input.operationId);await page.click('#conversation-editing-recover');assert.equal(coldService.conversationState(f.project.id,{pageId:f.project.pages[0].id}).editing.current.threadId,input.threadId);assert.equal(f.envelopes.length,before);
});
