import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {saveAlphaReturn} from '../../src/editor/component-alpha-isolation.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createSkillAdapter} from '../../src/editor/component-generation.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function endedRoot(t,options={}){
 const f=await fixture(t,{single:true,maxCalls:2,...options}),a=await f.submit('C01'),prepared=await f.prepare(a),opaque=solidPng();
 assert.equal((await f.save(a,prepared.work)).status,200);
 assert.equal((await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控实心主体出现透明孔洞',review:{content_status:'fail',details:'独立预期要求完整不透明内面'}})).status,200);
 const advanced=await a.op('advance',{ready:{executor:a.owner,storage_verified:true}});assert.equal(advanced.status,200,JSON.stringify(advanced.value));
 const solid={...prepared,work:advanced.value.application.work};assert.equal(solid.work.phase,'solid');
 assert.equal((await f.save(a,solid.work,opaque)).status,200);assert.equal((await f.review(a,solid,opaque)).value.application.status,'stage_done');
 assert.equal((await a.op('advance')).value.application.status,'budget_exhausted');
 assert.equal((await a.callback(undefined,'failed',{error:'原两次额度耗尽，合格solid仍待透明化'})).status,200);
 return {...f,a,prepared,solid,opaque,base:`/api/projects/${f.p.id}`,get origin(){return f.origin;},get token(){return f.token;},get service(){return f.service;}};
}
test('原direct1加solid1结束后公开方案只新增一次alpha并冻结原两次历史',async t=>{
 const f=await endedRoot(t),before=(await f.call(f.base)).value;
 const result=await f.call(f.base+'/alpha-solid-single/proposal',{predecessorTaskId:f.a.e.context.id});
 assert.equal(result.status,200,JSON.stringify(result.value));const p=result.value;
 assert.deepEqual(p.originalBudget,{used:2,maxCalls:2});assert.deepEqual(p.phaseCallLimits,{direct:0,solid:0,alpha:1});assert.equal(p.lineageCallLimit,3);
 assert.deepEqual(p.historicalBudgets,[{used:2,maxCalls:2,taskId:f.a.e.context.id}]);assert.equal(p.solid.candidateSha256,sha(f.opaque));
 assert.deepEqual((await f.call(f.base)).value.componentGeneration.tasks,before.componentGeneration.tasks);
});

async function approved(f){
 const p=await f.call(f.base+'/alpha-solid-single/proposal',{predecessorTaskId:f.a.e.context.id});assert.equal(p.status,200,JSON.stringify(p.value));
 const body={proposalId:p.value.id,digest:p.value.digest,actor:'user',evidence:'明确批准原两次制作之后独立新增一次alpha'};
 const a=await f.call(f.base+'/alpha-solid-single/approve',body);assert.equal(a.status,200,JSON.stringify(a.value));
 return {proposal:p.value,approval:a.value,body};
}
async function additionalDirectRoot(f,componentId='C01'){
 const project=(await f.call(f.base)).value,draft=project.referencePlanning.draft;
 const approval=await f.call(f.base+'/approve-plan',{pageId:f.p.pages[0].id,digest:draft.digest,componentIds:[componentId],memberBudgets:[{componentId,maxCalls:1}],route:'transparent-first-v3',maxCalls:1,stopCondition:'受控独立原制作，direct一次失败即结束',actor:'user',purpose:'production'});
 assert.equal(approval.status,200,JSON.stringify(approval.value));
 const a=await f.submit(componentId,{approvalId:approval.value.referencePlanning.approvals.at(-1).id,memberMaxCalls:1,suffix:'-additional-direct',owner:'additional-direct-owner-'+componentId}),prepared=await f.prepare(a);
 assert.equal((await f.save(a,prepared.work)).status,200);
 assert.equal((await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控原direct主体孔洞',review:{content_status:'fail',details:'完整内面独立预期未通过'}})).status,200);
 assert.equal((await a.op('advance',{ready:{executor:a.owner,storage_verified:true}})).value.application.status,'budget_exhausted');
 assert.equal((await a.callback(undefined,'failed',{error:'受控独立原direct一次额度结束'})).status,200);
 return a;
}
test('同范围透明续作批准阻止另一原direct根申请及批准回退，其他组件仍可审阅',async t=>{
 const f=await endedRoot(t,{single:false,approvedComponentIds:['C01']}),direct=await additionalDirectRoot(f),other=await additionalDirectRoot(f,'C02');
 const pending=await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:direct.e.context.id});assert.equal(pending.status,200,JSON.stringify(pending.value));
 await approved(f);
 const before=(await f.call(f.base)).value,count=f.envelopes.length;
 const result=await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:direct.e.context.id});assert.equal(result.status,409,result.value.error??'已有独立透明批准时仍返回可新增3次的回退方案');
 const stale=await f.call(f.base+'/fallback-successor/approve',{proposalId:pending.value.id,digest:pending.value.digest,actor:'user',evidence:'受控旧方案试图新增回退范围'});assert.equal(stale.status,409,JSON.stringify(stale.value));
 assert.equal((await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:other.e.context.id})).status,200);
 const after=(await f.call(f.base)).value;assert.deepEqual(after.componentGeneration.tasks,before.componentGeneration.tasks);assert.equal(after.componentGeneration.successorApprovals?.length??0,0);assert.equal(f.envelopes.length,count);
});
test('回退批准反向阻止透明续作，历史双批准冷重开后开始仍拒绝冲突',async t=>{
 const f=await endedRoot(t),direct=await additionalDirectRoot(f);
 const pending=await f.call(f.base+'/alpha-solid-single/proposal',{predecessorTaskId:f.a.e.context.id});assert.equal(pending.status,200);
 const proposal=await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:direct.e.context.id});assert.equal(proposal.status,200);
 const fallback=await f.call(f.base+'/fallback-successor/approve',{proposalId:proposal.value.id,digest:proposal.value.digest,actor:'user',evidence:'受控独立批准回退新增三次'});assert.equal(fallback.status,200,JSON.stringify(fallback.value));
 assert.equal((await f.call(f.base+'/alpha-solid-single/proposal',{predecessorTaskId:f.a.e.context.id})).status,409);
 assert.equal((await f.call(f.base+'/alpha-solid-single/approve',{proposalId:pending.value.id,digest:pending.value.digest,actor:'user',evidence:'受控旧透明方案尝试批准'})).status,409);
 // 冷重开旧发布可能保存的冲突批准；两份批准均先由公开入口合法生成。
 const saved=(await f.call(f.base)).value,storedFallback=saved.componentGeneration.successorApprovals;
 saved.componentGeneration.successorApprovals=[];await writeFile(join(f.service.directory(f.p.id),'project.json'),JSON.stringify(saved));assert.equal((await f.call(f.base+'/open',{})).status,200);
 await approved(f);
 const legacy=(await f.call(f.base)).value;legacy.componentGeneration.successorApprovals=storedFallback;
 await writeFile(join(f.service.directory(f.p.id),'project.json'),JSON.stringify(legacy));assert.equal((await f.call(f.base+'/open',{})).status,200);
 await f.restart();const before=(await f.call(f.base)).value,count=f.envelopes.length;
 const start=await f.call(f.base+'/fallback-successor/start',{approvalId:fallback.value.id});assert.equal(start.status,409,start.value.error??'冲突批准意外开始');assert.match(start.value.error,/同根缺件/);
 const after=(await f.call(f.base)).value;assert.deepEqual(after.componentGeneration.tasks,before.componentGeneration.tasks);assert.deepEqual(after.componentGeneration.successorApprovals,storedFallback);assert.deepEqual(after.componentGeneration.solidSingleApprovals,before.componentGeneration.solidSingleApprovals);assert.equal(f.envelopes.length,count);
});
test('独立批准只消费一次，公开请求并发提交保持同一身份',async t=>{
 const f=await endedRoot(t),a=await approved(f);
 assert.equal(a.approval.schema,'component-alpha-solid-single-approval-v1');assert.equal(a.approval.continuationKind,'alpha-solid-single');
 assert.deepEqual((await f.call(f.base+'/alpha-solid-single/approve',a.body)).value,a.approval);
 const starts=await Promise.all([f.call(f.base+'/alpha-solid-single/start',{approvalId:a.approval.id}),f.call(f.base+'/alpha-solid-single/start',{approvalId:a.approval.id})]);
 for(const r of starts)assert.equal(r.status,200,JSON.stringify(r.value));
 assert.equal(f.envelopes.filter(e=>e.requestId===a.approval.requestId).length,1);
 const task=(await f.call(f.base)).value.componentGeneration.tasks.at(-1);assert.equal(task.continuationKind,'alpha-solid-single');assert.equal(task.predecessor.lineageCallLimit,3);
 assert.deepEqual(task.predecessor.lineageTaskIds,[f.a.e.context.id]);assert.equal(task.workflow.version,'black-white-pair-ui-assets-2026-11-09-solid-alpha-single');
});

const freshReady=executor=>({executor,storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:executor},evidence:'受控全新无历史alpha执行者'}});
async function start(f,a){
 const result=await f.call(f.base+'/alpha-solid-single/start',{approvalId:a.approval.id});assert.equal(result.status,200,JSON.stringify(result.value));
 const e=f.envelopes.find(e=>e.requestId===a.approval.requestId),owner='solid-alpha-owner';let seq=0;
 const callback=(result,status='running',extra={})=>f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const op=(operation,args={})=>callback({taskId:e.context.id,operationId:'root-alpha-'+(++seq),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId});
 return {e,owner,callback,op,claim:()=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:owner},evidence:'受控独立图片级执行期'}}),start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控新执行期开始'})};
}
async function alphaSave(f,a,work,{started=false}={}){
 if(!started)assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控唯一alpha开始',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 const receipt=await saveAlphaReturn({packetPath:work.alphaIsolation.path,packageSha256:work.alphaIsolation.sha256,executorId:work.executor,toolArguments:work.toolArguments,rawResult:{image_url:'data:image/png;base64,'+f.png.toString('base64'),output_hint:work.attempt_id},observedReferenceSha256:sha(f.opaque),forwarded:true});
 const r=await a.op('accept-return',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:work.alphaIsolation.save.receiptPath});assert.equal(r.status,200,JSON.stringify(r.value));return receipt;
}
test('唯一全新alpha复用原solid，质量失败终结后不再生成direct或solid',async t=>{
 const f=await endedRoot(t),before=(await f.call(f.base)).value,a=await start(f,await approved(f)),prepared=await f.prepare(a,{dispatch:false});
 assert.equal((await a.op('advance',{ready:{executor:a.owner,storage_verified:true}})).status,409);
 const r=await a.op('advance',{ready:freshReady('root-only-alpha')});assert.equal(r.status,200,JSON.stringify(r.value));const work=r.value.application.work;
 assert.equal(work.phase,'alpha');assert.equal(work.toolArguments.transparent_background,true);assert.equal(work.toolArguments.referenced_image_paths.length,1);assert.equal(Object.hasOwn(work.toolArguments,'num_last_images_to_include'),false);
 await alphaSave(f,a,work);
 assert.equal((await a.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控实心主体中央透底',review:{content_status:'fail',details:'原独立质量门槛要求完整不透明内面'}})).status,200);
 const ended=await a.op('advance');assert.equal(ended.status,200,JSON.stringify(ended.value));assert.equal(ended.value.application.dispatchGranted,false);
 const inspected=await a.op('inspect');assert.equal(inspected.status,200,JSON.stringify(inspected.value));assert.equal(inspected.value.application.authority.status.reserved_calls,1);
 assert.equal((await a.callback(undefined,'failed',{error:'唯一alpha质量失败且额度耗尽'})).status,200);
 const project=(await f.call(f.base)).value,task=project.componentGeneration.tasks.at(-1);
 assert.equal(task.status,'budget_exhausted');assert.equal(task.requestStatus,'failed');assert.equal(project.versions.length,0);assert.deepEqual(project.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);
 assert.notEqual((await a.op('advance',{ready:freshReady('forbidden-extra-alpha')})).value.application?.dispatchGranted,true);
});

test('同次保存恢复后合格子版本补齐原根，暂停延后应用且文字与布局仍独立',async t=>{
 const f=await endedRoot(t,{withAssembly:true,withText:true}),before=(await f.call(f.base)).value,approval=await approved(f);
 f.service.requestFileIO={rename:async()=>{throw Object.assign(new Error('受控初始请求保存失败'),{code:'EIO'});}};
 assert.equal((await f.call(f.base+'/alpha-solid-single/start',{approvalId:approval.approval.id})).status,503);
 const stranded=(await f.call(f.base)).value.componentGeneration.tasks.at(-1);assert.equal(stranded.preparation.state,'preparing');
 await f.restart();const a=await start(f,approval);assert.equal(a.e.context.id,stranded.id);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
 assert.equal((await f.call(f.base+'/alpha-solid-single/proposal',{predecessorTaskId:f.a.e.context.id})).status,409);
 const prepared=await f.prepare(a,{dispatch:false}),r=await a.op('advance',{ready:freshReady('success-only-alpha')});assert.equal(r.status,200,JSON.stringify(r.value));const work=r.value.application.work;
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控工具返回保存中断',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 assert.equal((await a.op('return-blocked',{attempt_id:work.attempt_id,phase:'alpha',code:'blocked_save_failed',evidence:'同次原返回尚待保存'})).status,200);
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-save-retry')})).status,409);
 assert.equal((await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false})).status,200);
 const receipt=await alphaSave(f,a,work,{started:true});assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 const paused=(await f.call(f.base)).value,task=paused.componentGeneration.tasks.at(-1),supplement=paused.componentGeneration.supplementations[0];
 assert.equal(task.deferredApplication,true);assert.deepEqual(paused.pages,before.pages);assert.deepEqual(paused.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);
 assert.equal(supplement.predecessorTaskId,f.a.e.context.id);assert.deepEqual(supplement.lineageTaskIds,[f.a.e.context.id]);assert.equal(supplement.sha256,sha(f.png));
 const state=(await f.call(f.base+'/assembly-state/'+f.batch.id)).value;assert.equal(state.qualified,1,'原根应读取合格子版本');assert.deepEqual(state.missing,[]);assert.equal(state.members[0].status,'pending_placement');assert.equal(state.closeout.gaps.some(g=>g.kind==='placement'),true);assert.equal(state.closeout.gaps.some(g=>g.kind==='text'),true);
 const production=(await f.call(f.base+'/continuous-state/'+f.p.pages[0].id)).value;assert.equal(production.cards[0].status,'qualified');assert.equal(production.cards[0].error,null);
 assert.deepEqual(await f.service.asset(f.p.id,supplement.versionId),f.png);assert.equal(sha(await readFile(receipt.pngPath)),sha(f.png));
 for(const [path,digest]of Object.entries(approval.proposal.snapshot.files))assert.equal(sha(await readFile(path)),digest);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});await f.call(f.base+'/save',{});await f.restart();
 const reopened=(await f.call(f.base)).value;assert.equal(reopened.componentGeneration.tasks.at(-1).deferredApplication,false);assert.equal(reopened.versions.length,1);assert.deepEqual(reopened.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
 const plan=await f.call(f.base+'/assembly-plan',{batchId:f.batch.id,sourceReferenceId:f.batch.source.id,sourceSha256:f.batch.source.sha256,evidence:'受控源图与合格补缺显示框',images:[{componentId:'C01',instanceId:reopened.componentGeneration.tasks.at(-1).binding.instanceId,versionId:supplement.versionId,referenceBBox:prepared.identity.bbox,placement:{x:12,y:18,width:120,height:45,rotation:0},z:0,placeExisting:true,evidence:'明确采用当前合格子版本'}],texts:[{textRef:f.batch.texts[0].textRef,createNew:true,style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},placement:{x:30,y:25,width:80,height:20,rotation:0},z:1,evidence:'独立可编辑普通文字'}]});assert.equal(plan.status,200,JSON.stringify(plan.value));
 const applied=await f.call(f.base+'/apply-assembly',{batchId:f.batch.id,planDigest:plan.value.digest,operationId:'apply-solid-alpha-supplement'});assert.equal(applied.status,200,JSON.stringify(applied.value));assert.equal(applied.value.state.members[0].status,'placed');assert.equal(applied.value.state.texts[0].status,'placed');assert.equal(applied.value.state.status,'awaiting_layout_review');
 const current=(await f.call(f.base)).value,ex=await f.call(f.base+'/prepare-export',{pageId:f.p.pages[0].id,revision:current.revision});assert.equal(ex.status,200,JSON.stringify(ex.value));assert.deepEqual(Buffer.from(ex.value.assets[0].png,'base64'),f.png);
 const exported=await f.call(f.base+'/finish-export',{exportId:ex.value.id,png:f.png.toString('base64'),fonts:ex.value.layout.layers.filter(l=>l.type==='text').map(l=>({instanceId:l.id,fontFamily:l.style.fontFamily,available:true})),includeProjectBackup:true});assert.equal(exported.status,200,JSON.stringify(exported.value));assert.ok(exported.value.files.includes('project.layerscene.json'));
 await f.restart();assert.equal((await f.call(f.base+'/assembly-state/'+f.batch.id)).value.members[0].status,'placed');assert.deepEqual(await f.service.asset(f.p.id,supplement.versionId),f.png);

});

test('单次透明合格交付正式释放父锁后冷读仍可按原根装配',async t=>{
 const f=await endedRoot(t,{withAssembly:true,serviceOptions:{reuseAdapter:createSkillAdapter()}}),original=(await f.call(f.base)).value.componentGeneration.tasks[0],a=await start(f,await approved(f)),prepared=await f.prepare(a,{dispatch:false});
 const reserved=await a.op('advance',{ready:freshReady('released-qualified-alpha')});assert.equal(reserved.status,200,reserved.value.error);const work=reserved.value.application.work;
 await alphaSave(f,a,work);assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 const completed=(await f.call(f.base)).value,child=completed.componentGeneration.tasks.at(-1),version=completed.versions.find(v=>v.id===child.binding.versionId),output=join(child.taskDirectory,'workflow');
 assert.equal(completed.componentImageCoordination.images.find(image=>image.id===child.imageCoordinationId).owner.state,'released');assert.equal(version.sha256,sha(f.png));
 const release=String.raw`import json,sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from scripts import workflow_guard as g
path=Path(sys.argv[2])/'.workflow.lock'
lock=json.loads(path.read_text(encoding='utf-8'))
g.release_lock(path,sys.argv[3],sys.argv[4],lock['fencing_token'])
print(json.dumps({'released':not path.exists()}))`;
 const released=await promisify(execFile)('python',['-B','-c',release,child.workflow.root,output,'layerscene-'+child.id,child.id],{env:{...process.env,PYTHONIOENCODING:'utf-8'}});assert.equal(JSON.parse(released.stdout).released,true);
 const historicalPlan=await f.call(f.base+'/assembly-plan',{batchId:f.batch.id,sourceReferenceId:f.batch.source.id,sourceSha256:f.batch.source.sha256,evidence:'历史活动适配器在正式释放后尝试装配',images:[{componentId:'C01',instanceId:child.binding.instanceId,versionId:version.id,referenceBBox:prepared.identity.bbox,placement:{x:12,y:18,width:120,height:45,rotation:0},z:2,placeExisting:true,evidence:'已审原PNG精确显示框'}],texts:[]});assert.equal(historicalPlan.status,200,historicalPlan.value.error);
 const blocked=await f.call(f.base+'/apply-assembly',{batchId:f.batch.id,planDigest:historicalPlan.value.digest,operationId:'historical-live-reader'});assert.equal(blocked.status,200,blocked.value.error);assert.equal(blocked.value.state.members[0].status,'missing');assert.match(blocked.value.state.members[0].error,/锁文件不存在/);
 await f.restart();const coldState=await f.call(f.base+'/assembly-state/'+f.batch.id);assert.equal(coldState.value.members[0].status,'missing');assert.equal(coldState.value.members[0].error,blocked.value.state.members[0].error);
 const replay=await f.call(f.base+'/apply-assembly',{batchId:f.batch.id,planDigest:historicalPlan.value.digest,operationId:'historical-live-reader'});assert.equal(replay.value.replayed,true);assert.equal(replay.value.state.members[0].error,blocked.value.state.members[0].error);
 const archive=await f.service.readQualifiedDelivery(f.p.id,version);assert.equal(archive.sha256,version.sha256);assert.equal(archive.summary.qualification.all_qualified,true);assert.equal(archive.dispatchGranted,false);await assert.rejects(readFile(join(output,'.workflow.lock')),{code:'ENOENT'});
 const placement={operationId:'released-source-integrity',pageId:f.p.pages[0].id,componentId:version.componentId,versionId:version.id},qualifiedPng=await readFile(archive.path),assetPath=join(f.service.directory(f.p.id),'assets',version.id+'.png');
 await writeFile(archive.path,Buffer.concat([qualifiedPng,Buffer.from('controlled-drift')]));await assert.rejects(f.service.placeVersion(f.p.id,placement),/合格来源不可用/);await writeFile(archive.path,qualifiedPng);
 await writeFile(assetPath,Buffer.concat([f.png,Buffer.from('controlled-drift')]));await assert.rejects(f.service.placeVersion(f.p.id,placement),/合格原图摘要不符/);await writeFile(assetPath,f.png);
 const applied=await f.call(f.base+'/apply-assembly',{batchId:f.batch.id,planDigest:historicalPlan.value.digest,operationId:'apply-released-solid-alpha'});assert.equal(applied.status,200,applied.value.error);assert.equal(applied.value.state.members[0].status,'placed',applied.value.state.members[0].error);assert.equal(applied.value.state.members[0].error,null);
 const current=(await f.call(f.base)).value,node=current.pages[0].instances.find(n=>n.id===child.binding.instanceId);assert.deepEqual({x:node.x,y:node.y,width:node.width,height:node.height},{x:12,y:18,width:120,height:45});assert.equal(node.versionId,version.id);assert.deepEqual(await f.service.asset(f.p.id,version.id),f.png);assert.deepEqual(current.componentGeneration.tasks[0],original);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);await assert.rejects(readFile(join(output,'.workflow.lock')),{code:'ENOENT'});
});

const text=node=>[node.textContent,...node.children.map(text)].join(' ');
test('正式编辑器可审阅两次历史、独立批准、单独开始并返回画布',async t=>{
 const f=await endedRoot(t),page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#generation-button');
 const id=f.a.e.context.id;assert.ok(page.$('#solid-single-propose-'+id),'根solid失败记录提供正式可达入口');await page.click('#solid-single-propose-'+id);
 const review=page.$('#solid-single-review-'+id);assert.match(text(review),/历史direct已用1次、solid已用1次/);assert.match(text(review),/历史合计 2\/2 次.*direct0.*solid0.*透明化1.*谱系总上限 3 次/);assert.match(text(review),new RegExp(sha(f.opaque)));
 page.$('#solid-single-evidence-'+id).value='已审阅原两次历史与独立新增一次alpha，明确批准';await page.click('#solid-single-approve-'+id);
 assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,1,'批准后仍待明确开始');assert.match(page.$('#generation-status').textContent,/单次透明续作已批准/);
 await page.click('#solid-single-start-'+id);assert.match(page.$('#generation-status').textContent,/单次透明续作已提交工程主聊天/);assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,2);
 await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('公开方案拒绝非终态、归属漂移、跨kind批准与历史原返回不一致',async t=>{
 const f=await endedRoot(t,{withAssembly:true}),safe=(await f.call(f.base)).value;
 const restore=async p=>{await writeFile(join(f.service.directory(f.p.id),'project.json'),JSON.stringify(p));assert.equal((await f.call(f.base+'/open',{})).status,200);};
 const propose=()=>f.call(f.base+'/alpha-solid-single/proposal',{predecessorTaskId:f.a.e.context.id});
 const mutations=[
  ['在途',p=>{p.componentGeneration.tasks[0].inFlight=true;}],
  ['未知',p=>{p.componentGeneration.tasks[0].requestStatus='unknown';}],
  ['原请求活跃',p=>{p.componentGeneration.tasks[0].request.status='running';}],
  ['保存待核对',p=>{p.componentGeneration.tasks[0].request.pendingReturn={status:'pending'};}],
  ['原暂停',p=>{p.componentGeneration.tasks[0].paused=true;}],
  ['迟到待核对',p=>{p.componentGeneration.tasks[0].lateReturns=[{status:'pending_reconcile'}];}],
  ['owner未结束',p=>{p.componentImageCoordination.images[0].owner.state='held';}],
  ['图级未结束',p=>{p.componentImageCoordination.images[0].receipt.workflowEnded=false;}],
  ['原run漂移',p=>{p.componentGeneration.tasks[0].request.execution.runId='other-run';}],
  ['旧批准变更',p=>{p.referencePlanning.approvals[0].maxCalls=3;}],
  ['原批次暂停',p=>{p.sceneAssembly.batches[0].enabled=false;}],
  ['另类已有批准',p=>{p.componentGeneration.intermediateApprovals=[{id:'another-alpha',predecessorTaskId:f.a.e.context.id}];}],
  ['direct接收摘要漂移',p=>{p.componentGeneration.tasks[0].events.find(e=>e.input.operation==='accept-return'&&e.input.arguments.phase==='direct').input.arguments.expected_image_sha256='0'.repeat(64);}]
 ];
 for(const [name,mutate]of mutations){const changed=structuredClone(safe);mutate(changed);await restore(changed);const r=await propose();assert.equal(r.status,409,name+(r.value.error??'意外允许'));}
 await restore(safe);
 const task=safe.componentGeneration.tasks[0],files=[task.listing,task.references[0].path,...task.events.filter(e=>e.rawResultSha256).map(e=>e.input.arguments.result_json_path)];
 for(const path of files){const original=await readFile(path);await writeFile(path,Buffer.concat([original,Buffer.from('controlled-drift')]));assert.equal((await propose()).status,409,path);await writeFile(path,original);}
 const result=await propose();assert.equal(result.status,200,JSON.stringify(result.value));
});

test('批准后冻结历史预算与方案摘要漂移阻止开始',async t=>{
 const f=await endedRoot(t),a=await approved(f),safe=(await f.call(f.base)).value,changed=structuredClone(safe);
 changed.componentGeneration.solidSingleProposals[0].historicalBudgets[0].used=1;
 await writeFile(join(f.service.directory(f.p.id),'project.json'),JSON.stringify(changed));assert.equal((await f.call(f.base+'/open',{})).status,200);
 const result=await f.call(f.base+'/alpha-solid-single/start',{approvalId:a.approval.id});assert.equal(result.status,409,result.value.error??'预算漂移意外获准');assert.equal(f.envelopes.length,1,'仅保留原根制作投递');
});

test('原根方向替换后迟到alpha仍保全同次原版本，恢复与冷重开不应用旧方向',async t=>{
 const f=await endedRoot(t,{withAssembly:true}),before=(await f.call(f.base)).value,approval=await approved(f),a=await start(f,approval),prepared=await f.prepare(a,{dispatch:false});
 const advanced=await a.op('advance',{ready:freshReady('late-original-alpha')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控原方向唯一alpha已开始',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 const replaced=await f.call(f.base+'/direction-replacements',{intent:'replace',confirmed:true,operationId:'replace-solid-root',requirements:'明确替换根方向；保全原在途返回',targets:[{requestId:f.a.e.requestId}]});assert.equal(replaced.status,200,JSON.stringify(replaced.value));
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-late-new-call')})).status,409);
 await alphaSave(f,a,work,{started:true});assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 const project=(await f.call(f.base)).value,child=project.componentGeneration.tasks.at(-1);assert.equal(child.binding,undefined);assert.ok(child.deliveredVersionId);assert.deepEqual(project.pages,before.pages);assert.deepEqual(project.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);assert.deepEqual(await f.service.asset(f.p.id,child.deliveredVersionId),f.png);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false});await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});await f.call(f.base+'/save',{});await f.restart();assert.deepEqual((await f.call(f.base)).value.pages,before.pages);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
 for(const [path,digest]of Object.entries(approval.proposal.snapshot.files))assert.equal(sha(await readFile(path)),digest);
});
