import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,mkdir,rmdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

// 只使用受控外部委派回执，不启动模型、图片工具或产品服务。
async function fixture(t,{verifyTaskRecovery=async()=>null}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-task-continuation-')),envelopes=[];let service=new ProjectService(root),server,origin,token;
 async function start(){({server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,componentExecution:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,verifyTaskRecovery,transport:{async submit(e){envelopes.push(e);return {};}}}})));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 const close=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true,maxRetries:5});});
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'恢复原执行记录',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),uploaded=await planning.upload(p.id,{name:'原图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控清单',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整独立底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 await planning.approve(p.id,{digest:planning.state(p.id).draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value,requestId='original-continuation';
 assert.equal((await call('/api/component-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控原任务，零图片调用',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:planning.state(p.id).approvals[0].id,componentId:'C01',maxCalls:1}},{'x-layerscene-session':binding.sessionToken})).status,202);
 const e=envelopes[0],base='/api/projects/'+p.id;
 const callback=(result,status='running',extra={})=>call('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=async()=>{assert.equal((await callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'/root/controlled-original-owner'},evidence:'受控外部委派夹具，非真实模型执行'}})).status,200);assert.equal((await callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:e.context.imageCoordinationId,evidence:'受控原执行开始夹具'})).status,200);};
 return {p,e,base,call,envelopes,callback,claim,get service(){return service;},get origin(){return origin;},async restart(){await close();service=new ProjectService(root);await service.open(p.id);await start();}};
}

test('一次继续先向原聊天提交零图片核对，重复点击和冷重开保持同一核对与原owner',async t=>{
 const f=await fixture(t);await f.claim();
 const input={stage:'component',requestId:f.e.requestId},first=await f.call(f.base+'/continue-task',input);
 assert.equal(first.status,200,JSON.stringify(first.value));
 assert.equal(first.value.continuation.status,'awaiting_owner_check');
 assert.equal(first.value.dispatchGranted,false);
 const probe=f.envelopes[1];assert.ok(probe.context.recoveryProbe);assert.equal(probe.targetThreadId,f.e.targetThreadId);assert.equal(probe.context.kind,'component-generation-resume');
 assert.equal(probe.context.recoveryProbe.original.executorId,'/root/controlled-original-owner');
 const image=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value,approvalId=f.e.context.approval.id;
 await Promise.all([f.call(f.base+'/continue-task',input),f.call(f.base+'/continue-task',input)]);assert.equal(f.envelopes.length,2);
 await f.restart();const next=await f.call(f.base+'/continue-task',input);assert.equal(next.value.continuation.operationId,first.value.continuation.operationId);assert.equal(f.envelopes.length,2);
 const reopened=(await f.call(f.base+'/image-coordination/'+image.id)).value;assert.deepEqual(reopened.owner,image.owner);assert.equal(reopened.confirmation.approval.id,approvalId);
 const tasks=(await f.call(f.base+'/task-recovery')).value.tasks;assert.equal(tasks[0].continuation.status,'awaiting_owner_check');assert.equal(tasks[0].budget.maxCalls,1);assert.equal(tasks[0].budget.usedCalls,0);
});

test('原callback只接受原生核验的精确owner核对，running保持等待且不产生图片许可',async t=>{
 let native=false;
 const f=await fixture(t,{verifyTaskRecovery:async({proof,challenge})=>native&&proof.callId==='actual-list-call'?{operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'running',nativeEvidence:{source:'controlled-native-boundary',callId:proof.callId}}:null});await f.claim();
 const checked=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId}),c=checked.value.continuation;
 const proof={operationId:c.operationId,digest:c.challenge.digest,tool:'collaboration.list_agents',callId:'actual-list-call',toolResult:{agents:[{agent_name:'/root/controlled-original-owner',agent_status:'running'}]}};
 const result={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:f.e.context.imageCoordinationId,runId:c.original.runId,proof};
 assert.equal((await f.callback(result)).status,409,'客户端复制工具返回不能证明原owner状态');
 native=true;const verified=await f.callback(result);assert.equal(verified.status,200,JSON.stringify(verified.value));
 assert.equal(verified.value.application.dispatchGranted,false);assert.equal(verified.value.application.continuation.status,'waiting_original');
 assert.equal(f.envelopes.length,2);const tasks=(await f.call(f.base+'/task-recovery')).value.tasks;assert.equal(tasks[0].continuation.nativeEvidence.callId,'actual-list-call');assert.equal(tasks[0].budget.usedCalls,0);
 await f.restart();assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].continuation.status,'waiting_original');
});

test('任务中心一次继续展示待真实核对，离开视图和返回画布保留原owner与编辑',async t=>{
 const f=await fixture(t);await f.claim();
 const text=await f.call(f.base+'/text',{operationId:'manual-text',pageId:f.p.pages[0].id,name:'人工文字',content:'保留编辑',x:10,y:20,width:100,height:40});assert.equal(text.status,200,JSON.stringify(text.value));
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 const before=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value.owner;
 await page.click('#task-recovery-button');assert.ok(page.$('#task-recovery-resume-'+f.e.requestId));await page.click('#task-recovery-resume-'+f.e.requestId);
 assert.match(page.$('#task-recovery-status').textContent,/排队核对原执行者.*不表示模型/);assert.equal(f.envelopes.length,2);
 await page.click('#task-recovery-back');assert.equal(page.$('#workflow-panel').hidden,true);await page.click('#task-recovery-button');assert.match(page.$('#task-recovery-list').children.map(n=>JSON.stringify(n.textContent)).join(' '),/./);
 const p=(await f.call(f.base)).value;assert.ok(p.pages[0].instances.some(i=>i.content==='保留编辑'));assert.deepEqual((await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value.owner,before);assert.equal(f.envelopes.length,2);
});

test('原owner回合结束后仅一次允许接续同一owner，重复继续与回写不能重复唤起',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'original-completed-call'}})});await f.claim();
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest,tool:'collaboration.list_agents',toolResult:{agents:[{agent_name:c.original.executorId,agent_status:{completed:'原owner回合结束'}}]}}};
 const first=await f.callback(r);assert.equal(first.status,200,JSON.stringify(first.value));assert.equal(first.value.application.ownerContinuation.target,c.original.executorId);assert.equal(first.value.application.ownerContinuation.imageCallsAuthorized,false);
 const again=await f.callback(r);assert.equal(again.status,200);assert.equal(again.value.application.ownerContinuation,undefined);assert.equal(again.value.application.resumeGranted,false);
 await f.restart();assert.equal((await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation.operationId,c.operationId);assert.equal(f.envelopes.length,2);
});

test('旧恢复回执在冻结范围变化后拒绝，原暂停在冷重开后继续保持',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'old-scope-call'}})});await f.claim();
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}};
 // 受控磁盘状态变化，模拟冻结清单已变化；验证仍经原callback公开入口。
 const task=f.service.current(f.p.id).componentGeneration.tasks[0],digest=task.listDigest;task.listDigest='changed-frozen-scope';await f.service.save(f.p.id);
 const refused=await f.callback(r);assert.equal(refused.status,409,JSON.stringify(refused.value));
 task.listDigest=digest;task.paused=true;task.status='paused';await f.service.save(f.p.id);await f.restart();
 const paused=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(paused.value.continuation.status,'paused');assert.equal(f.envelopes.length,2);assert.equal(f.service.current(f.p.id).componentGeneration.tasks[0].paused,true);
});

test('一次继续优先保全待保存原返回并保留明确暂停，不重新派发分析或制作',async t=>{
 const f=await fixture(t),ref=f.e.context.references[0],binding=(await f.call('/api/planning-codex/binding')).value,requestId='analysis-pending-return';
 const submitted=await f.call('/api/planning-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'沿原图核对清单',context:{projectId:f.p.id,pageId:f.p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'x-layerscene-session':binding.sessionToken});assert.equal(submitted.status,202);
 const e=f.envelopes.at(-1),path=join(ref.path,'..','plan-0002(组件列表).md');await mkdir(path);
 const result={projectId:f.p.id,pageId:f.p.pages[0].id,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整独立底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]};
 const failed=await f.call('/api/planning-codex/callback/'+requestId,{requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控原清单返回',source:{host:'controlled',interface:'test',responseId:requestId},result},{authorization:'Bearer '+e.callback.token});assert.equal(failed.status,500);
 const p=f.service.current(f.p.id),task=p.referencePlanning.requests.find(r=>r.requestId===requestId);task.paused=true;await f.service.save(f.p.id);await f.restart();await rmdir(path);
 const resumed=await f.call(f.base+'/continue-task',{stage:'analysis',requestId});assert.equal(resumed.status,200);assert.equal(resumed.value.continuation.status,'return_preserved');
 const final=(await f.call(f.base)).value;assert.equal(final.referencePlanning.versions.length,2);assert.equal(final.referencePlanning.requests.find(r=>r.requestId===requestId).paused,true);assert.equal(f.envelopes.length,2);
 assert.equal((await f.call(f.base+'/continue-task',{stage:'analysis',requestId})).value.continuation.status,'paused');assert.equal(f.envelopes.length,2);
});

test('宿主不支持原owner恢复时明确阻塞，仅保留原写入者、素材与编辑',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:null});await f.claim();const before=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value;
 const r=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(r.status,200);assert.equal(r.value.continuation.status,'blocked');assert.match(r.value.continuation.message,/宿主.*不支持.*恢复/);assert.equal(f.envelopes.length,1);
 assert.deepEqual((await f.call(f.base+'/image-coordination/'+before.id)).value.owner,before.owner);assert.equal((await f.call(f.base+'/text',{content:'仍可编辑'})).status,200);
});

test('原请求未知即使有余额也只核对，旧继续入口不能绕过原owner门禁',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'ended-unknown-request'}})});await f.claim();
 assert.equal((await f.callback(undefined,'unknown',{error:'原调用及执行结果尚待核对'})).status,200);
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r=await f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}});
 assert.equal(r.status,200);assert.equal(r.value.application.continuation.status,'blocked');assert.equal(r.value.application.ownerContinuation,undefined);
 for(const path of ['continue-generation','recover-generation'])assert.equal((await f.call(f.base+'/'+path,{requestId:f.e.requestId,evidence:'原unknown保持'})).value.continuation.operationId,c.operationId);
 await f.restart();const task=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(task.state,'unknown');assert.equal(task.remainingCalls,1);assert.equal(task.actions.continueOriginal,false);assert.equal(f.envelopes.length,2);
});

test('冻结工作流不可用时持久展示具体阻塞，保留原owner和额度',async t=>{
 const f=await fixture(t);await f.claim();const task=f.service.current(f.p.id).componentGeneration.tasks[0];task.workflow={...task.workflow,fingerprint:'0'.repeat(64)};await f.service.save(f.p.id);
 const result=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(result.status,200);assert.equal(result.value.continuation.status,'blocked');assert.match(result.value.continuation.message,/指纹|工作流|规则/);assert.equal(f.envelopes.length,1);
 await f.restart();const current=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(current.continuation.status,'blocked');assert.equal(current.budget.maxCalls,1);
});

test('撤销和重做画布编辑不能撤回已发放的原owner接续记录',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'undo-protected-owner'}})});await f.claim();
 await f.call(f.base+'/text',{content:'恢复前人工编辑'});
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}};
 assert.equal((await f.callback(r)).value.application.resumeGranted,true);
 await f.call(f.base+'/undo',{});const undone=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.ok(undone.continuation?.ownerContinuationGrantedAt);
 await f.call(f.base+'/redo',{});const repeated=await f.callback(r);assert.equal(repeated.value.application.resumeGranted,false);assert.equal(repeated.value.application.ownerContinuation,undefined);assert.equal(f.envelopes.length,2);
});

test('原任务冻结索引与原request不一致时不能以新继续建立替代恢复契约',async t=>{
 const f=await fixture(t);await f.claim();const task=f.service.current(f.p.id).componentGeneration.tasks[0];task.listDigest='changed-original-index';await f.service.save(f.p.id);
 const result=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(result.status,200);assert.equal(result.value.continuation.status,'blocked');assert.match(result.value.continuation.message,/原请求.*冻结/);assert.equal(f.envelopes.length,1);
 task.listDigest=f.e.context.listDigest;delete task.row;await f.service.save(f.p.id);const missing=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(missing.status,200);assert.equal(missing.value.continuation.status,'blocked');assert.equal(f.envelopes.length,1);
});

test('冷重开原认证缺失时继续仅阻塞，不新建callback凭据或重新投递',async t=>{
 const f=await fixture(t);await f.claim();const name=createHash('sha256').update(f.e.requestId).digest('hex')+'.json';
 for(const path of [join(f.service.root,'.component-requests',name),join(f.service.root,'.routed-requests','component',name)])await rename(path,path+'.controlled-backup');
 await f.restart();const result=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(result.status,200);assert.equal(result.value.continuation.status,'blocked');assert.match(result.value.continuation.message,/原.*认证/);assert.equal(f.envelopes.length,1);
});
