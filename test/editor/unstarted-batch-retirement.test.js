import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning,digest} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {componentExecutionHooks} from '../../src/editor/component-execution.js';
import {portableHooks} from '../../src/editor/portable-project.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {retireUnstartedBatch} from '../../src/editor/unstarted-batch-retirement.js';
import {createContinuousCreation} from '../../src/editor/continuous-creation.js';
import {createComponentRequestStore} from '../../src/editor/component-request-store.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
const coordinator='00000000-0000-0000-0000-000000000001';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-unstarted-stop-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'独立停止验收',width:512,height:512}),id=p.id,pageId=p.pages[0].id,planning=createReferencePlanning(service);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(id,{name:'原图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控源图分析',context:{projectId:id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'图标',description:'完整图标',outputType:'透明PNG',englishName:'icon'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],observations:['C01','C02'].map(componentId=>({componentId,sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,80,48],includes:'完整主体',excludes:'其他内容',evidence:'受控实际看图',observationMethod:'actual-image-review',status:'observed'}))}});
 const d=planning.state(id).draft;
 await planning.approve(id,{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}],stopCondition:'逐件合格即停，合计最多四次',actor:'user',purpose:'production'});
 const a=planning.state(id).approvals[0];
 const batch=await service.createAssemblyBatch(id,{operationId:'old-batch',pageId,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d)},members:['C01','C02'].map(componentId=>({componentId,approvalId:a.id,maxCalls:2}))});
 const hooks=portableHooks(service,componentExecutionHooks(service,createComponentGeneration(service,{adapter:async()=>{throw new Error('零图片验收不得调用工作流');}}).hooks));
 const input={requestId:batch.members[0].requestId,text:'制作底板',context:{projectId:id,pageId,batchId:batch.id,approvalId:a.id,componentId:'C01',maxCalls:2}};
 const record={...input,targetThreadId:coordinator,...await hooks.prepareRequest(input),status:'queued'};
 await hooks.onRecordChange(record);await hooks.saveRequest(record,'controlled-secret');
 const current=service.current(id),liveBatch=current.sceneAssembly.batches[0];liveBatch.enabled=false;await service.save(id);
 const stopInput=()=>({batchId:batch.id,operationId:'stop-original',evidence:'已核对原执行权从未领取，停止原批次供当前范围重新审阅',expectedPageId:pageId,expectedBatchDigest:digest(liveBatch),expectedMemberRequestIds:liveBatch.members.map(m=>m.requestId)});
 return {root,service,id,pageId,planning,a,batch:liveBatch,record,hooks,input,stopInput};
}

test('暂停且未开始的双成员批次追加停止记录，原批准请求素材保持，重开仍不可执行',async t=>{
 const f=await fixture(t),before=structuredClone(f.service.current(f.id)),result=await retireUnstartedBatch(f.service,f.id,f.stopInput());
 assert.equal(result.stop.batchId,f.batch.id);assert.equal(result.stop.approvals[0].maxCalls,4);
 assert.deepEqual(result.stop.members.map(m=>[m.componentId,m.maxCalls,!!m.taskId]),[['C01',2,true],['C02',2,false]]);
 const after=structuredClone(f.service.current(f.id));delete after.executionStops;after.revision=before.revision;assert.deepEqual(after,before);
 const reopened=new ProjectService(f.root);await reopened.open(f.id);assert.deepEqual(reopened.current(f.id).executionStops,[result.stop]);
 assert.equal(reopened.current(f.id).componentGeneration.tasks.length,1);assert.equal(reopened.current(f.id).referencePlanning.approvals.length,1);
});

test('同一停止操作按原范围幂等，其他范围拒绝，保存失败保持当前工程与原文件',async t=>{
 const f=await fixture(t),input=f.stopInput(),before=structuredClone(f.service.current(f.id)),bytes=await readFile(join(f.service.directory(f.id),'project.json'));
 const fileIO=f.service.projectFileIO;f.service.projectFileIO={async writeFile(){throw Object.assign(new Error('受控文件系统故障'),{code:'EIO'});}};
 await assert.rejects(retireUnstartedBatch(f.service,f.id,input),/保存失败/);assert.deepEqual(f.service.current(f.id),before);assert.deepEqual(await readFile(join(f.service.directory(f.id),'project.json')),bytes);
 f.service.projectFileIO=fileIO;
 const first=await retireUnstartedBatch(f.service,f.id,input),replay=await retireUnstartedBatch(f.service,f.id,input);
 assert.equal(replay.replayed,true);assert.deepEqual(replay.stop,first.stop);assert.equal(f.service.current(f.id).executionStops.length,1);
 await assert.rejects(retireUnstartedBatch(f.service,f.id,{...input,expectedPageId:'other-page'}),/其他范围/);
});

test('消息响应超时但双持久记录明确未领取执行权时可以永久停止',async t=>{
 const f=await fixture(t),record={...f.record,status:'unknown',error:'等待聊天响应超时'};
 await f.hooks.onRecordChange(record);await f.hooks.saveRequest(record);
 const result=await retireUnstartedBatch(f.service,f.id,f.stopInput());
 assert.equal(result.stop.members[0].taskId,f.record.context.id);assert.equal(f.service.current(f.id).componentGeneration.tasks[0].requestStatus,'unknown');
});

test('停止保存尚未提交时当前工程与撤销看不到停止记录，并发编辑在发布前拒绝',async t=>{
 const f=await fixture(t);await f.service.addText(f.id,{content:'保存前用户编辑'});await f.service.save(f.id);
 let entered,release;const arrived=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;}),fileIO=f.service.projectFileIO;
 f.service.projectFileIO={async writeFile(...args){await fileIO.writeFile(...args);entered();await gate;}};
 const stopping=retireUnstartedBatch(f.service,f.id,f.stopInput());await arrived;
 assert.equal(f.service.current(f.id).executionStops,undefined);await f.service.undo(f.id);assert.equal(f.service.current(f.id).executionStops,undefined);
 release();await assert.rejects(stopping,/工程已变化|保存停止记录期间已变化/);
 assert.equal(f.service.current(f.id).executionStops,undefined);assert.equal(JSON.parse(await readFile(join(f.service.directory(f.id),'project.json'),'utf8')).executionStops,undefined);
});

test('停止快照写盘后一次发布，等待中的迟到领取看到已提交停止并拒绝',async t=>{
 const f=await fixture(t);let entered,release;const arrived=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;}),fileIO=f.service.projectFileIO;
 f.service.projectFileIO={async writeFile(...args){await fileIO.writeFile(...args);entered();await gate;}};
 const stopping=retireUnstartedBatch(f.service,f.id,f.stopInput());await arrived;
 assert.equal(f.service.current(f.id).executionStops,undefined);
 const claiming=f.hooks.progressRequest(f.record,{result:{operation:'execution-claim',taskId:f.record.context.id,coordinatorThreadId:coordinator,executorId:'late-worker',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{id:'late-worker'},evidence:'受控迟到委派'}}});
 release();const result=await stopping;await assert.rejects(claiming,/永久停止/);
 assert.equal(f.service.current(f.id).executionStops.length,1);assert.deepEqual(f.service.current(f.id).executionStops[0],result.stop);assert.equal(f.record.execution.state,'queued');
});

test('执行权刚领取而桥尚未保存回执时，也不能将旧公开queued记录永久停止',async t=>{
 const f=await fixture(t);
 const claim=await f.hooks.progressRequest(f.record,{result:{operation:'execution-claim',taskId:f.record.context.id,coordinatorThreadId:coordinator,executorId:'claimed-worker',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{id:'claimed-worker'},evidence:'受控实际委派'}}});
 assert.equal(claim.executionGranted,true);
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/执行权|执行者/);
 assert.equal(f.service.current(f.id).executionStops,undefined);
});

test('停止记录不随画布撤销、恢复及重开消失',async t=>{
 const f=await fixture(t);await f.service.addText(f.id,{content:'用户编辑'});const result=await retireUnstartedBatch(f.service,f.id,f.stopInput());
 await f.service.undo(f.id);assert.deepEqual(f.service.current(f.id).executionStops,[result.stop]);assert.equal(f.service.current(f.id).pages[0].instances.length,0);
 await f.service.redo(f.id);assert.deepEqual(f.service.current(f.id).executionStops,[result.stop]);assert.equal(f.service.current(f.id).pages[0].instances[0].content,'用户编辑');
 await f.service.save(f.id);await f.service.open(f.id);await assert.rejects(f.hooks.prepareRequest({...f.input,requestId:'another'}),/永久停止/);
});

const refused=[
 ['非暂停批次',f=>{f.batch.enabled=true;}],
 ['已经领取执行权',f=>{f.service.current(f.id).componentGeneration.tasks[0].request.execution={state:'reserved',reservedAt:'2026-11-07T00:00:00Z',executorId:'worker'};}],
 ['已有工作流advance',f=>{f.service.current(f.id).componentGeneration.tasks[0].operations.push({operation:'advance',operationId:'old-call'});} ],
 ['工具状态未知',f=>{f.service.current(f.id).componentGeneration.tasks[0].status='unknown';}],
 ['缺少明确执行协议',f=>{delete f.service.current(f.id).componentGeneration.tasks[0].request.executionContract;}],
 ['其他批次共享批准',f=>{f.service.current(f.id).sceneAssembly.batches.push({...structuredClone(f.batch),id:'other-batch'});}],
 ['其他任务共享批准',f=>{f.service.current(f.id).componentGeneration.tasks.push({...structuredClone(f.service.current(f.id).componentGeneration.tasks[0]),id:'other-task',requestId:'other-request'});}],
 ['原批准被移除',f=>{f.service.current(f.id).referencePlanning.approvals=[];}],
 ['原任务被移除',f=>{f.service.current(f.id).componentGeneration.tasks=[];}],
 ['原页面被移除',f=>{f.service.current(f.id).pages=[];}],
 ['已有素材绑定',f=>{f.batch.imageBindings={C01:'bound-instance'};}],
 ['已有工具许可',f=>{f.service.current(f.id).componentGeneration.tasks[0].attempt={attempt_id:'reserved-image'};}],
 ['已有初始化',f=>{f.service.current(f.id).componentGeneration.tasks[0].initialized=true;}],
 ['已有在途调用',f=>{f.service.current(f.id).componentGeneration.tasks[0].inFlight=true;}],
];
for(const [name,mutate]of refused)test(`${name}拒绝停止且保留原状态`,async t=>{
 const f=await fixture(t);mutate(f);const before=structuredClone(f.service.current(f.id));
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/不能停止/);assert.deepEqual(f.service.current(f.id),before);
});

test('错页面、过期批次摘要与改动后的原成员请求全部拒绝',async t=>{
 const f=await fixture(t),input=f.stopInput();
 for(const change of [{expectedPageId:'other-page'},{expectedBatchDigest:'0'.repeat(64)},{expectedMemberRequestIds:['new-request','other-request']}])await assert.rejects(retireUnstartedBatch(f.service,f.id,{...input,...change}),/原页面与成员范围/);
 assert.equal(f.service.current(f.id).executionStops,undefined);
});

test('服务端仍有领取证据或工作流目录时拒绝仅凭公开queued状态停止',async t=>{
 const f=await fixture(t),store=createComponentRequestStore(f.service);
 await store.save({...f.record,execution:{state:'reserved',reservedAt:'2026-11-07T00:00:00Z',executorId:'worker'}});
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/执行者/);
 await store.save(f.record);const directory=join(f.service.directory(f.id),'generation',f.record.context.id,'workflow');await mkdir(directory,{recursive:true});await writeFile(join(directory,'two-stage-contract.json'),'{}');
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/原账本/);
 assert.equal(f.service.current(f.id).executionStops,undefined);
});

test('永久停止后拒绝迟到执行权领取、初始化、完成、恢复和旧批准再次提交，当前范围显示需重新审阅',async t=>{
 const f=await fixture(t);await retireUnstartedBatch(f.service,f.id,f.stopInput());
 const before=structuredClone(f.service.current(f.id)),execution=structuredClone(f.record.execution);
 for(const operation of ['execution-claim','execution-start','reference','initialize'])await assert.rejects(f.hooks.progressRequest(f.record,{result:{operation,taskId:f.record.context.id,operationId:'late',coordinatorThreadId:coordinator,executorId:'fresh-executor',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{id:'fresh-executor'},evidence:'受控委派'}}}),/永久停止/);
 await assert.rejects(f.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),/永久停止/);
 await assert.rejects(f.hooks.prepareRequest({...f.input,requestId:'new-old-approval'}),/永久停止/);
 await assert.rejects(createComponentGeneration(f.service).coordinationRecord(f.id,{requestId:f.record.requestId,evidence:'恢复原任务'}),/永久停止/);
 assert.deepEqual(f.record.execution,execution);assert.deepEqual(f.service.current(f.id),before);
 const state=createContinuousCreation(f.service,f.planning).inspect(f.id,f.pageId);
 assert.deepEqual(state.scope.newComponentIds,['C01','C02']);assert.deepEqual(state.scope.existingComponentIds,[]);assert.equal(state.batch,null);
 assert.equal(f.service.current(f.id).referencePlanning.approvals.length,1);
});

test('公开停止接口认证后撤回原许可，迟到claim先被组件最外层门禁拒绝，旧批准与任务均不能再次派发',async t=>{
 const f=await fixture(t),running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,componentExecution:true,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){throw new Error('停止验收不得派发外部任务');}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],path=`/api/projects/${f.id}/retire-unstarted-batch`;
 const post=async(path,input,headers={})=>{const response=await fetch(running.origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:JSON.stringify(input)});return {status:response.status,body:await response.json()};};
 assert.equal((await post(path,f.stopInput(),{'X-LayerScene-Token':''})).status,403);
 assert.equal((await post(path,f.stopInput(),{Origin:'https://untrusted.example'})).status,403);
 const stopped=await post(path,f.stopInput());assert.equal(stopped.status,200,JSON.stringify(stopped.body));
 const callbackPath=`/api/component-codex/callback/${f.record.requestId}`,callback={requestId:f.record.requestId,targetThreadId:f.record.targetThreadId,status:'running',result:{operation:'execution-claim',taskId:f.record.context.id,coordinatorThreadId:f.record.targetThreadId,executorId:'late-http-worker',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'late-http-worker'},evidence:'受控外部委派'}}};
 for(const operation of ['execution-claim','reference','initialize']){const late=await post(callbackPath,{...callback,result:{...callback.result,operation}},{Authorization:'Bearer controlled-secret'});assert.equal(late.status,409,JSON.stringify(late.body));assert.match(late.body.error,/永久停止/);}
 const complete=await post(callbackPath,{...callback,status:'completed',response:'迟到完成',source:{host:'controlled',interface:'test',responseId:'late'},result:{taskId:f.record.context.id}},{Authorization:'Bearer controlled-secret'});assert.equal(complete.status,409);assert.match(complete.body.error,/永久停止/);
 const binding=await(await fetch(running.origin+'/api/component-codex/binding')).json();
 const resubmit=await post('/api/component-codex/requests',{...f.input,targetThreadId:coordinator,requestId:'resubmit-old-approval'},{'X-LayerScene-Session':binding.sessionToken});assert.equal(resubmit.status,409);assert.match(resubmit.body.error,/永久停止/);
 const restored=await post(`/api/projects/${f.id}/check-generation`,{requestId:f.record.requestId});assert.equal(restored.status,409);assert.match(restored.body.error,/永久停止/);
 assert.equal(f.service.current(f.id).componentGeneration.tasks[0].request.execution.state,'queued');assert.equal(f.service.current(f.id).referencePlanning.approvals.length,1);assert.equal(f.service.current(f.id).executionStops.length,1);
});
