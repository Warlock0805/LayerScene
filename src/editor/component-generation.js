import {componentStyleId} from './project-creative.js';
import {assertDirectionDispatch,directionReplacementFor} from './direction-replacement.js';
import {assertNewProductionApproval,assertProductionDispatch,productionControlStopsDispatch,productionIsLive,productionRecords,productionRestartRequired,productionWaitReason,taskControlFor,withWorkflowAdmission} from './workflow-task-control.js';
import {assertBatchAuthorization,assertBatchResultAuthorization} from './batch-authorization.js';
import { layerDetailTarget } from './detail-target.js';
import { pageDraft, visualPageState, basisVersionId, belongsToCurrentVersion } from './page-state.js';
import { mkdir, readFile, writeFile, realpath, lstat } from 'node:fs/promises';
import { join, resolve, isAbsolute, relative } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorkflowRuntime } from './component-runtime.js';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError, checkedId } from './project-service.js';
import { pngSize } from './png.js';
import { assertEditable } from './layer-operations.js';
import { createCandidateReuse } from './candidate-reuse.js';
import { createComponentRequestStore } from './component-request-store.js';
import {componentBatchReason,validateComponentBatchDependencies} from './component-batch-scheduling.js';
import {hostImageCapacity,withHostImageAdmission} from './host-image-capacity.js';
import { correctionFor } from './component-review.js';
import {captureProductionCorrection,freezeProductionExperience} from './production-experience.js';
import { guardRedesignProduction } from './scene-redesign.js';
import { archivedTask, assertTaskExecution, assertApprovalExecution, assertRequestExecution, requestExecutionStopped, recoveryStatus, archivedBytes, readRequestImage, requestArtifact } from './portable-project.js';
import {approvedPhaseLimits} from './component-phase-limits.js';
import {assertAlphaReady,freezeAlphaAttempt,verifyAlphaStart,verifyAlphaReturn} from './component-alpha-isolation.js';
import {createFallbackSuccessor} from './component-fallback-successor.js';
import {createAlphaSingle} from './component-alpha-single.js';
import {createAlphaIntermediate} from './component-alpha-intermediate.js';

const copy=value=>structuredClone(value), hash=value=>createHash('sha256').update(value).digest('hex');
const reject=message=>{throw new ProjectError(message,409);};
const safeId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
const table=rows=>['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...rows.map(r=>`| ${r.id} | ${r.name} | ${r.description} | ${r.outputType} | ${r.englishName} |`)].join('\n')+'\n';
const revisionReferenceScope='selected-and-explicit-v1';

function revisionVersion(service,project,instance){
 // 提案引用 ID 标识这次参考，素材位置取自实例绑定的具体版本。
 const file=`assets/${checkedId(instance.versionId)}.png`;
 const version=project.versions.find(v=>v.id===instance.versionId&&v.componentId===instance.componentId);
 if(version?.originalFile!==file||!version.sha256)reject('选中版本的原素材归属或摘要不符，请恢复原图并重新核对范围');
 return {version,file,path:join(service.directory(project.id),file)};
}

function revisionMaterials(service,project,instance,references,sourceIndex){
 const {version,file}=revisionVersion(service,project,instance),source=references[sourceIndex];
 if(source?.sha256!==version.sha256||typeof source.path!=='string'||!isAbsolute(source.path))reject('选中版本的原素材路径或摘要不符，请恢复原图并重新核对范围');
 return {sourceIndex,materials:references.map((reference,index)=>index===sourceIndex?{reference,file}:{reference})};
}

export async function resolveRevisionMaterial(service,id,{reference,file}){
 const root=service.directory(id);
 let local=reference;
 if(!file)local=await requestArtifact(service,id,reference);
 else if(reference.path!==join(root,file)){
  // 只有本机核验过的同工程迁移可使用旧绝对路径。备份副本索引不授予此权利。
  local=await service.resolveDataArtifact?.(id,reference,file);
  if(local?.path!==join(root,file))reject('选中版本的原素材路径与当前工程不符，请恢复原图并重新核对范围');
 }
 if(typeof local.path!=='string'||!isAbsolute(local.path))reject('局部修订的参考图路径待核对');
 const {path}=await readRequestImage(service,id,file??relative(root,local.path).replaceAll('\\','/'),reference.sha256);
 return {...local,path};
}

export function proposedComponentRevision(service,project,context){
 const proposal=project.componentGeneration?.revisionProposals?.find(p=>p.id===context.proposalId);
 if(!proposal||proposal.digest!==context.proposalDigest||proposal.projectId!==project.id||
    (context.projectId&&context.projectId!==project.id)||proposal.pageId!==context.pageId||
    (context.instanceId!==undefined&&context.instanceId!==proposal.instanceId)||
    (context.componentId!==undefined&&context.componentId!==proposal.row.id)||
    (context.maxCalls!==undefined&&context.maxCalls!==proposal.maxCalls))reject('局部修订范围已变化，请在本工程重新准备并审阅');
 const page=project.pages.find(p=>p.id===proposal.pageId),instance=page?.instances.find(i=>i.id===proposal.instanceId);
 if(instance?.type!=='image'||service.targetVersion(project.id,instance)!==proposal.targetVersion)reject('目标已变化，请重新审阅局部修订');
 assertEditable(page,[instance],ProjectError);
 const {source,references}=proposal;
 if(proposal.referenceScope!==revisionReferenceScope&&!isDeepStrictEqual(references,[source]))reject('旧提案包含额外参考，请用原修订要求重新准备并审阅本次范围');
 if(proposal.assetVersion?.id!==instance.versionId||!isDeepStrictEqual(references?.[0],source))reject('提案的原素材与选中版本不符，请重新准备并审阅');
 return revisionMaterials(service,project,instance,references,0);
}

export function approvedComponentRevision(service,project,context){
 const approval=project.componentGeneration?.revisionApprovals?.find(a=>a.id===context.approvalId);
 if(!approval){
  if(context.instanceId)reject('局部重生成需要独立审阅并确认本次新增批准');
  return null;
 }
 assertApprovalExecution(service,project.id,approval.id);
 const page=project.pages.find(p=>p.id===context.pageId),instance=page?.instances.find(i=>i.id===context.instanceId);
 if((context.projectId&&context.projectId!==project.id)||approval.projectId!==project.id||approval.pageId!==page?.id||
    approval.instanceId!==instance?.id||instance?.type!=='image'||service.targetVersion(project.id,instance)!==approval.targetVersion)reject('局部批准的对象已变化，请重新审阅新增范围');
 if(context.maxCalls!==undefined&&context.maxCalls!==approval.maxCalls)reject('本次单实例修订额度与明确批准不符，请重新审阅新增范围');
 if(!approval.productionAuthorized||approval.actor!=='user'||approval.purpose!=='production'||approval.route!=='transparent-first-v3'||!Number.isInteger(approval.maxCalls)||approval.maxCalls<1||
    approval.digest!==approval.draft?.digest||approval.version!==approval.draft?.version||
    (context.listDigest!==undefined&&context.listDigest!==approval.digest))reject('局部批准或冻结清单已变化，请重新审阅新增范围');
 if(context.componentId!==undefined&&!approval.componentIds.includes(context.componentId))reject('组件不在实际用户批准范围');
 const sourceIndex=approval.references.findIndex(ref=>ref.id===approval.draft.basis.visualBasis.referenceId);
 if(sourceIndex<0)reject('缺少已确认的整体视觉依据');
 return {approval,...revisionMaterials(service,project,instance,approval.references,sourceIndex)};
}

// 普通 Python 进程协调随附工作流，沿用当前 Codex 内置图片能力。
export function createSkillAdapter(options={}) {
 const runtime=options.runtime??createWorkflowRuntime(options);
 const operate=async function(request){
  const ready=await runtime.requireReady(request.workflow,{requireBinding:true});
  const dir=join(request.evidence,'transport');await mkdir(dir,{recursive:true});
  const input=join(dir,`${randomUUID()}.json`);
  await writeFile(input,JSON.stringify({...request,skill_root:ready.workflow.root}),{flag:'wx'});
  return new Promise((resolvePromise,rejectPromise)=>{
   const child=spawn(ready.dependencies.python.executable,['-B',fileURLToPath(new URL('./component-skill.py',import.meta.url)),input],{windowsHide:true,shell:false,env:{...process.env,PYTHONIOENCODING:'utf-8'},stdio:['ignore','pipe','pipe']});
   let out='',error='';child.stdout.on('data',b=>{out+=b;if(out.length>2*1024*1024)child.kill();});child.stderr.on('data',b=>{error=(error+b).slice(-2000);});
   child.once('error',e=>rejectPromise(new ProjectError(`组件skill不可用：${e.message}`,503)));
   child.once('close',code=>{try{const value=JSON.parse(out);if(code)rejectPromise(new ProjectError(`组件协调待核对：${value.error??error}`,409));else resolvePromise(value);}catch{rejectPromise(new ProjectError(`组件协调结果未知，请核对原证据：${error||code}`,409));}});
  });
 };operate.runtime=runtime;return operate;
}

export function createComponentGeneration(service,{adapter,runtime=adapter?.runtime??createWorkflowRuntime()}={}) {
 adapter??=createSkillAdapter({runtime});
 const locks=new Map(),preparedRequests=new Map(),store=createComponentRequestStore(service);let protection=[];
 const state=id=>{const p=service.current(id);return p.componentGeneration??={tasks:[]};};
 const taskOf=(id,requestId)=>{const t=state(id).tasks.find(t=>t?.requestId===requestId);if(!t)reject('组件请求不存在');return t;};
 const rootOf=t=>resolve(service.directory(t.projectId),'generation',t.id);
 const isolatedAlpha=(t,record=t.request)=>record?.executionContract?.protocol==='component-image-coordination-v1';
 const alphaOwner=t=>service.current(t.projectId).componentImageCoordination?.images.find(image=>image.id===t.imageCoordinationId)?.owner;
 const usedAlphaExecutors=()=>allTasks().flatMap(task=>[...(task.executors??[]),task.request?.execution?.executorId,...(task.events??[]).map(event=>event.application?.work?.executor)]).filter(Boolean);
 function assemblyScopeOf(t,visited=new Set()){
  if(visited.has(t.id))reject('组件制作谱系包含循环，先核对原记录');visited.add(t.id);
  if(!t.predecessor)return t.assemblyScope;
  const p=service.current(t.projectId),old=state(t.projectId).tasks.find(task=>task.id===t.predecessor.taskId);
  if(!old||old.requestId!==t.predecessor.requestId||old.imageCoordinationId!==t.predecessor.imageCoordinationId||old.approval.id!==t.predecessor.approvalId||old.projectId!==t.projectId||old.pageId!==t.pageId||old.interfaceVersionId!==t.interfaceVersionId||old.listDigest!==t.listDigest||old.componentId!==t.componentId||old.source.sha256!==t.source.sha256)reject('后继补缺与前驱原范围不符，请核对原交付');
  const scope=assemblyScopeOf(old,visited);
  if(t.predecessor.rootTaskId&&t.predecessor.rootTaskId!==[...visited].at(-1))reject('透明续作的原缺件谱系已变化');
  if(!scope||old.predecessor)return scope;
  const batch=p.sceneAssembly?.batches.find(b=>b.id===scope.batchId);
  if(!batch||batch.pageId!==old.pageId||batch.listDigest!==old.listDigest||!batch.members.some(m=>m.requestId===old.requestId&&m.componentId===old.componentId&&m.approvalId===old.approval.id))reject('后继补缺的前驱原批次或成员已变化，请核对原范围');
  return scope;
 }
 function assertOriginalExecutionScope(t){
  const p=service.current(t.projectId),scope=assemblyScopeOf(t),batch=p.sceneAssembly?.batches.find(b=>b.id===scope?.batchId);
  if(!assertBatchResultAuthorization(service,p,batch,scope?.authorization)){
   const r=t.request,e=r?.execution;
   if(!['component-execution-v1','component-image-coordination-v1'].includes(r?.executionContract?.protocol)||!e?.reservedAt||!e.startedAt||e.requestId!==t.requestId||e.taskId!==t.id||e.coordinatorThreadId!==r.targetThreadId)reject('主聊天已接续，原执行权尚未核实；请核对原聊天与已领取执行者');
   if(r.executionContract.protocol==='component-image-coordination-v1'){
    const image=p.componentImageCoordination?.images.find(image=>image.id===t.imageCoordinationId);
    if(!image?.owner||image.owner.executorId!==e.executorId||image.owner.coordinatorThreadId!==r.targetThreadId||image.owner.runId!==e.runId||e.imageCoordinationId!==image.id)reject('主聊天已接续，原图片级 owner 与执行锁归属尚未核实');
   }
  }
  return batch;
 }
 async function invoke(t,operation,operationId,args={},input){
  assertTaskExecution(service,t.projectId,t.id);
  await runtime.requireReady(t.workflow,{requireBinding:true});
  const journal=['reference','initialize','initialize-successor','initialize-alpha-intermediate','initialize-alpha-single','initialize-alpha-solid-single','advance','accept-return','commit-reviewed','reject-reviewed','timeout','pause','resume','block-undispatched','requeue-timeout','finalize-timeout'].includes(operation);
  if(journal){
   const prior=(t.operations??=[]).find(o=>o.operationId===operationId);
   if(prior)reject('原操作执行结果待核对，请恢复原证据，禁止重复执行');
   t.operations.push({operationId,operation,arguments:copy(args),...(input?{input:copy(input)}:{}),...(operation==='advance'?{sequence:1+Math.max(0,...allTasks().flatMap(task=>(task.events??[]).map(e=>e.application?.work?.sequence??0)),...allTasks().flatMap(task=>(task.operations??[]).map(o=>o.sequence??0)))}:{}),at:new Date().toISOString()});await service.save(t.projectId);
  }
  return adapter({operation,operation_id:operationId,arguments:args,output:join(rootOf(t),'workflow'),evidence:join(rootOf(t),'evidence'),task:t.id,owner:`layerscene-${t.id}`,workflow:t.workflow});
 }
 const allTasks=()=>[...protection.filter(t=>!service.projects.has(t?.projectId)),...[...service.projects.values()].flatMap(p=>p.componentGeneration?.tasks??[])];
 const sameComponent=(a,b)=>a.projectId===b.projectId&&(a.instance?.componentId&&a.instance.componentId===b.instance?.componentId||a.pageId===b.pageId&&a.componentId===b.componentId);
 async function queueReason(t,tasks=allTasks()){
  const dependency=componentBatchReason(service,t);if(dependency)return dependency;
  const active=tasks.filter(other=>other.id!==t.id&&other.inFlight);
  if(active.some(other=>sameComponent(t,other)))return '同组件原任务已占用执行位置，等待其领取或返回';
  if(active.some(other=>other.series===t.series))return '同系列原任务已占用执行位置，等待其领取或返回';
  const project=service.current(t.projectId),entry=productionRecords(project).find(item=>item.stage==='component'&&item.requestId===t.requestId);
  const dialogueWait=entry&&productionWaitReason(service,project,entry);if(dialogueWait)return dialogueWait;
  return !(await hostImageCapacity(service,{excludeImageId:t.imageCoordinationId,excludeTaskId:t.id})).available?'设计与组件制作共享的两个执行位置已占用，等待原任务结束或核对未知记录':null;
 }
 async function queueAdvance(t,r,reason){
  const now=new Date().toISOString();
  t.scheduling={state:'waiting',queuedAt:t.scheduling?.queuedAt??now,operationId:r.operationId,queueReason:reason};
  const application={status:'execution_queued',taskId:t.id,requestStatus:'queued',dispatchGranted:false,queueReason:reason};
  t.events.push({operationId:r.operationId,input:copy(r),application:copy(application),at:now});
  await service.save(t.projectId);return application;
 }
 // 唤醒只传达重新领取的机会，不预留图片调用；许可仍由原 callback 直接返回。
 async function wakeQueue(notify,{match=()=>true,verifyClaim}={}){
  const notifications=await exclusive('all-generation',async()=>{
   protection=await store.tasks();const waiting=allTasks().filter(t=>t?.scheduling&&['waiting','ready'].includes(t.scheduling.state)&&match(t)).sort((a,b)=>a.scheduling.queuedAt.localeCompare(b.scheduling.queuedAt));
   const ready=[];
   for(const saved of waiting){
    if(!service.projects.has(saved.projectId))await service.open(saved.projectId);
    let t=taskOf(saved.projectId,saved.requestId);
    if(productionControlStopsDispatch(service.current(t.projectId),'component',t.requestId)||productionRestartRequired(service,'component',t.request))continue;
    if(t.requestStatus==='unknown'){
     t.scheduling={...t.scheduling,state:'waiting',queueReason:'原请求结果未知，先核对原执行者与调用；保留原任务和额度'};await service.save(t.projectId);continue;
    }
    if(t.paused||t.inFlight||t.binding||t.candidateId||['failed','completed'].includes(t.requestStatus)){
     t.scheduling={...t.scheduling,state:'stopped',queueReason:'原任务已停止、完成或已有在途调用，保留原记录'};await service.save(t.projectId);continue;
    }
    const claimPending=!!t.request?.execution?.claimWait;
    if(claimPending&&(!verifyClaim||!productionIsLive(service,'component',t.request)))continue;
    const reason=await queueReason(t);if(reason){t.scheduling={...t.scheduling,state:'waiting',queueReason:reason};await service.save(t.projectId);continue;}
    const alreadyNotified=t.scheduling.state==='ready'&&t.scheduling.notifiedAt;
    const recovery=await recoverUnlocked(t.projectId,{requestId:t.requestId});t=taskOf(t.projectId,t.requestId);
    if(!recovery.canContinue){t.scheduling={...t.scheduling,state:'blocked',queueReason:recovery.issues.join('；')||'原批准、依赖或剩余额度不具备继续条件'};await service.save(t.projectId);continue;}
    if(alreadyNotified)continue;
    if(claimPending){
     try{await verifyClaim(t.request);}
     catch(error){
      t.scheduling={...t.scheduling,state:'waiting',queueReason:error.message};
      await service.save(t.projectId);
      continue;
     }
    }
    t.scheduling={...t.scheduling,state:'ready',readyAt:new Date().toISOString(),queueReason:'容量已释放，等待原组件制作聊天领取实际图片许可'};
    const evidence='已核对原批准、冻结输入、原工作流及剩余额度；服务图片容量已释放，接续同一原任务';
    const record=await coordinationRecord(t.projectId,{requestId:t.requestId,evidence});
    if(claimPending)record.coordinationContext.claimPending=true;
    t.scheduling.notifiedAt=new Date().toISOString();await service.save(t.projectId);ready.push({record,evidence});
   }
   return ready;
  });
  for(const item of notifications){try{await notify(item.record,item.evidence);}catch(error){await exclusive('all-generation',async()=>{const t=taskOf(item.record.context.projectId,item.record.requestId);t.scheduling.notificationError=error.message;await service.save(t.projectId);});}}
 }
 function consecutiveTimeouts(){
  const calls=allTasks().flatMap(t=>(t.events??[]).filter(e=>e.application?.work).map(e=>{
   const work=e.application.work,returns=t.events.filter(x=>!x.lateReturn&&x.input.arguments?.attempt_id===work.attempt_id&&!x.application.authority?.error);
   return {sequence:work.sequence,outcome:returns.some(x=>x.input.operation==='accept-return')?'return':returns.some(x=>x.input.operation==='timeout')?'timeout':'unknown'};
  })).sort((a,b)=>a.sequence-b.sequence);
  let count=0;for(const c of calls){if(c.outcome==='timeout')count++;else if(c.outcome==='return')count=0;}return count;
 }
 async function exclusive(id,fn){const prior=locks.get(id)??Promise.resolve();const operation=prior.catch(()=>{}).then(fn);locks.set(id,operation);try{return await operation;}finally{if(locks.get(id)===operation)locks.delete(id);}}
 async function checkedFile(path,expected){const bytes=await readFile(path);if(hash(bytes)!==expected)reject('冻结参考或清单摘要不符，停止受影响任务');return bytes;}
 async function checkRevisionReferences(id,{materials}){
  const references=[];
  for(const material of materials)references.push(await resolveRevisionMaterial(service,id,material));
  return references;
 }
 async function installText(path,text){try{await writeFile(path,text,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;if(await readFile(path,'utf8')!==text)reject('既有冻结材料与当前内容不同，禁止覆盖');}}
 async function exactPath(t,path,allowed){
  if(typeof path!=='string'||!isAbsolute(path)||resolve(path)!==resolve(allowed))reject('结果保存路径不属于当前attempt，禁止猜测或替换归属');
  let cursor=resolve(path);for(;;){try{if((await lstat(cursor)).isSymbolicLink())reject('结果路径包含重解析链接');}catch(e){if(e.code!=='ENOENT')throw e;}const parent=resolve(cursor,'..');if(parent===cursor)break;cursor=parent;}
  let actual;try{actual=await realpath(path);}catch(e){if(e.code==='ENOENT')reject('原工具返回尚未保存，保全同一对象后恢复，禁止再次生图');throw e;}
  const base=await realpath(rootOf(t));
  if(relative(base,actual).startsWith('..'))reject('结果真实路径超出当前任务');
 }
 async function recoveredWork(t,prepared,operation){
  const returns=join(rootOf(t),'returns');await mkdir(returns,{recursive:true});
  const work={...prepared,...correctionFor(t,prepared.phase),sequence:operation.sequence??null,toolArguments:{prompt:prepared.frozen_input.prompt,referenced_image_paths:[prepared.frozen_input.reference_path],...prepared.frozen_input.tool_options},frozenInputSha256:hash(await readFile(prepared.input_record_path)),rawResultPath:join(returns,`${prepared.attempt_id}.json`),executor:operation.arguments?.ready?.executor??null};
  if(prepared.phase==='alpha'&&(operation.arguments?.ready?.alpha_protocol==='component-alpha-task-v1'||t.attempt?.attempt_id===prepared.attempt_id&&t.attempt?.alphaProtocol==='component-alpha-task-v1')){
   const prior=t.attempt?.attempt_id===prepared.attempt_id?t.attempt.alphaIsolation:null;
   work.alphaProtocol='component-alpha-task-v1';work.alphaIsolation=prior??await freezeAlphaAttempt({task:{...t,executors:t.executors.filter(executor=>executor!==work.executor)},work,ready:operation.arguments?.ready,owner:alphaOwner(t),directory:rootOf(t),usedExecutors:usedAlphaExecutors().filter(executor=>executor!==work.executor)});
  }
  return work;
 }
 async function recoverUnlocked(id,{requestId},pausedControlId){
  if(archivedTask(service,id,taskOf(id,requestId).id))return (await recoveryStatus(service,id)).tasks.find(r=>r.task?.requestId===requestId);
  const predecessor=taskOf(id,requestId);
  const retired=task=>({task:copy(task),request:copy(task.request??null),issues:['该原请求已永久停止，原批准与预算记录保留供核对。'],remainingCalls:0,canContinue:false,nextAction:'view_original_record',dispatchGranted:false});
  if(requestExecutionStopped(service.current(id),requestId))return retired(predecessor);
  if([...(state(id).successorProposals??[]),...(state(id).intermediateProposals??[]),...(state(id).singleProposals??[]),...(state(id).solidSingleProposals??[])].some(p=>p.predecessorTaskId===predecessor.id)){
   const uncertain=predecessor.inFlight||predecessor.requestStatus==='unknown';
   return {task:copy(predecessor),issues:uncertain?['前驱原调用仍待核对，独立后继停止新增调用']:[],remainingCalls:0,canContinue:false,checkpoint:hash(JSON.stringify(predecessor)),reference:copy(predecessor.identity??null),nextAction:uncertain?'verify_original_call':'stop_at_approved_limit',dispatchGranted:false,authority:null,request:copy(predecessor.request??null)};
  }
  let t=taskOf(id,requestId);const issues=[];let inspected,remainingCalls=null,verifiedReference=null,lockIssues=[];
  try{
   await runtime.requireReady(t.workflow,{requireBinding:true});
   const originalApproval=[...(service.current(id).referencePlanning?.approvals??[]),...(state(id).revisionApprovals??[]),...(state(id).successorApprovals??[]),...(state(id).intermediateApprovals??[]),...(state(id).singleApprovals??[]),...(state(id).solidSingleApprovals??[])].find(a=>a.id===t.approval?.id);
   if(!t.approval?.productionAuthorized||t.approval.actor!=='user'||t.approval.purpose!=='production'||t.approval.route!=='transparent-first-v3'||!isDeepStrictEqual(originalApproval,t.approval)||!t.approval.componentIds.includes(t.componentId)||t.maxCalls>t.approval.maxCalls)throw new Error('原用户批准或组件额度绑定待核对');
   for(const ref of t.references)await checkedFile(ref.path,ref.sha256);await checkedFile(t.listing,t.listingSha256);
   const referenceEvent=t.events.findLast(e=>e.input?.operation==='reference'&&!e.application.authority?.error);
   if(referenceEvent){
    const reference=referenceEvent.application.authority;
    if(reference.source_sha256!==t.source.sha256||!isDeepStrictEqual(reference.bbox,referenceEvent.input.arguments.box))throw new Error('原局部参考与冻结输入不符');
    await exactPath(t,reference.reference_path,reference.reference_path);if(await realpath(reference.reference_path)!==await realpath(join(rootOf(t),'reference.png')))throw new Error('原局部参考路径归属不符');await checkedFile(reference.reference_path,reference.reference_sha256);verifiedReference=copy(reference);
   }
   // initialize 的外层回执丢失时，先核验原契约，不重建账本。
   try{await readFile(join(rootOf(t),'workflow','two-stage-contract.json'));}
   catch(e){if(e.code!=='ENOENT')throw e;if(t.initialized)throw new Error('原契约缺失，受影响项待核对');}
   const contractExists=await readFile(join(rootOf(t),'workflow','two-stage-contract.json')).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;});
   if(contractExists){
    inspected=await invoke(t,'inspect',`inspect-${randomUUID()}`);
    if(inspected.error)throw new Error(inspected.error);
    const contract=JSON.parse(await readFile(join(rootOf(t),'workflow','two-stage-contract.json'),'utf8'));
    if(contract.call_limit!==t.maxCalls||contract.source_sha256!==t.source.sha256||contract.rows?.[0]?.['组件英文名']!==t.row.englishName)throw new Error('原契约与本件批准、源图或组件归属不符');
    const phaseCaps=approvedPhaseLimits(t.approval,t.componentId,t.row.outputType);if(phaseCaps&&!isDeepStrictEqual(contract.phase_call_limits,phaseCaps))throw new Error('原契约阶段上限与原批准不同，保留原账本并核对');
    const frozenIdentity=contract.component_identities?.C01;
    if(!frozenIdentity||!isDeepStrictEqual(frozenIdentity,inspected.initialization?.identity)||frozenIdentity.reference_sha256!==verifiedReference?.reference_sha256||frozenIdentity.source_sha256!==t.source.sha256||!isDeepStrictEqual(frozenIdentity.bbox,verifiedReference?.bbox))throw new Error('原冻结组件身份与已核对局部参考不符');
    verifiedReference=copy(frozenIdentity);
    const scope=JSON.parse(await readFile(join(rootOf(t),'approval.json'),'utf8'));
    if(scope.approvalId!==t.approval.id||scope.parentComponentId!==t.componentId||scope.internalComponentId!=='C01'||scope.maxCalls!==t.maxCalls)throw new Error('原批准成员映射与当前任务不符');
    const approvalEvidence=JSON.parse(await readFile(join(service.directory(id),'generation','approvals',checkedId(t.approval.id),'approval.json'),'utf8'));
    if(!isDeepStrictEqual(approvalEvidence.approval,t.approval)||approvalEvidence.parentListSha256!==t.listingSha256)throw new Error('原批准凭据与冻结清单不符');
    t=taskOf(id,requestId);t.paused=inspected.paused===true;
    if(inspected.initialization){t.initialized=true;Object.assign(t,{identity:inspected.initialization.identity,identitySha256:inspected.initialization.identity_sha256,contractSha256:inspected.initialization.contract_sha256});}
    for(const operation of t.operations??[]){
     if(t.events.some(e=>e.operationId===operation.operationId))continue;
     if(['initialize','initialize-successor','initialize-alpha-intermediate','initialize-alpha-single','initialize-alpha-solid-single'].includes(operation.operation)){
      if(!operation.input)throw new Error('原初始化输入索引缺失');
      if(operation.arguments.identity&&!Object.entries(operation.arguments.identity).filter(([key])=>key!=='reference_path').every(([key,value])=>isDeepStrictEqual(value,t.identity?.[key])))throw new Error('原初始化身份与契约不符');
      t.events.push({operationId:operation.operationId,input:copy(operation.input),application:{status:t.status,taskId:t.id,dispatchGranted:false,authority:copy(inspected.initialization),recovered:true},at:operation.at,recovered:true});continue;
     }
     if(!['advance','accept-return','commit-reviewed','reject-reviewed','block-undispatched'].includes(operation.operation)){issues.push(`原 ${operation.operation} 操作回执待核对`);continue;}
     const receipt=await invoke(t,'reconcile-operation',`reconcile-${randomUUID()}`,{operation_id:operation.operationId,expected_operation:operation.operation,expected_arguments:operation.arguments});
     if(!receipt.receipt_verified)throw new Error('原操作没有完整可验证回执');
     const native=receipt.result??{};
     if(native.prepared){t.attempt=await recoveredWork(t,native.prepared,operation);t.inFlight=true;t.status='permission_consumed';if(t.attempt.executor&&!t.executors.includes(t.attempt.executor))t.executors.push(t.attempt.executor);}
     else if(operation.operation==='accept-return'&&!receipt.error){t.inFlight=false;t.status='saved_pending_review';t.candidate=copy(native);}
     else if(operation.operation==='commit-reviewed'&&!receipt.error)t.status=native.delivered?'delivered':'stage_done';
     else if(operation.operation==='reject-reviewed'&&!receipt.error)t.status='rejected_content';
     else if(operation.operation==='block-undispatched'&&!receipt.error){t.inFlight=false;t.status='blocked_undispatched';}
     const originalInput=operation.input??{taskId:t.id,operationId:operation.operationId,operation:operation.operation,arguments:operation.arguments};
     const application={status:t.status,taskId:t.id,dispatchGranted:false,authority:receipt,recovered:true,...(native.prepared?{work:copy(t.attempt)}:{})};
     const rawResultSha256=operation.operation==='accept-return'&&!receipt.error?hash(await readFile(operation.arguments.result_json_path)):null;
     t.events.push({operationId:operation.operationId,input:copy(originalInput),application,...(rawResultSha256?{rawResultSha256}:{}),at:operation.at,recovered:true});
    }
    const summary=inspected.result?.summary??inspected.status??{};
    remainingCalls=Number.isInteger(summary.reserved_calls)?Math.max(0,t.maxCalls-summary.reserved_calls):null;
    for(const stage of inspected.stages??[]){
     const component=stage.progress?.components?.find(c=>c.component_id==='C01')??stage.progress?.components?.[0];
     if(!component?.attempt_id)continue;
     const binding=component.generation_input_bindings?.find(b=>b.attempt_id===component.attempt_id);
     if(!t.attempt&&binding&&component.reserved_attempt_ids?.includes(component.attempt_id)){
      t.attempt=await recoveredWork(t,{component_id:'C01',phase:stage.phase,attempt_id:component.attempt_id,input_record_path:binding.path,frozen_input:binding.record},{});
      t.events.push({operationId:`recovered-work-${component.attempt_id}`,input:{taskId:t.id,operationId:`recovered-work-${component.attempt_id}`,operation:'inspect',arguments:{}},application:{status:'permission_consumed',taskId:t.id,dispatchGranted:false,authority:{recovered_from_stage:true},work:copy(t.attempt)},recovered:true,at:new Date().toISOString()});
     }
     if(t.attempt?.attempt_id!==component.attempt_id||t.attempt.phase!==stage.phase)continue;
     if(['call_reserved','dispatched'].includes(component.status)){t.inFlight=true;if(!t.binding&&!t.candidateId)t.status='permission_consumed';}
     if(['saved','reviewed','committed','done'].includes(component.status)&&component.candidate_path&&component.dispatch_receipt){
      await exactPath(t,component.candidate_path,component.candidate_path);await checkedFile(component.candidate_path,component.candidate_sha256);
      const args={component_id:'C01',phase:stage.phase,attempt_id:component.attempt_id,result_json_path:t.attempt.rawResultPath,expected_result_fingerprint:component.dispatch_receipt.result_fingerprint,expected_image_sha256:component.dispatch_receipt.image_sha256,forwarded:true};
      const receipt=await invoke(t,'preserve-return',randomUUID(),args),rawResultSha256=hash(await readFile(t.attempt.rawResultPath));
      if(!t.events.some(e=>e.input.operation==='accept-return'&&!e.lateReturn&&e.input.arguments?.attempt_id===component.attempt_id&&!e.application.authority?.error)){
       const operationId=`recovered-return-${component.attempt_id}`;t.events.push({operationId,input:{taskId:t.id,operationId,operation:'accept-return',arguments:args},application:{status:'saved_pending_review',taskId:t.id,dispatchGranted:false,authority:{...receipt,recovered_from_stage:true,result:{candidate_path:component.candidate_path,candidate_sha256:component.candidate_sha256}}},rawResultSha256,recovered:true,at:new Date().toISOString()});
      }
      t.inFlight=false;t.candidate??={candidate_path:component.candidate_path,candidate_sha256:component.candidate_sha256};
      if(!t.binding&&!t.candidateId&&!t.supplementalDeliveries?.length)t.status=component.status==='saved'?'saved_pending_review':component.status==='done'?(summary.all_components_delivered?'delivered':'stage_done'):'reviewed';
     }
    }
    if(!t.binding&&!t.candidateId&&!t.supplementalDeliveries?.length){
     if(summary.all_components_delivered)t.status='delivered';
     else if(!t.attempt&&t.initialized)t.status='prepared';
    }
    if(t.attempt){
     await checkedFile(t.attempt.input_record_path,t.attempt.frozenInputSha256);
     for(const e of t.events.filter(e=>e.rawResultSha256))await checkedFile(e.input.arguments.result_json_path,e.rawResultSha256);
     if(!Number.isInteger(t.attempt.sequence))issues.push('原调用的跨工程顺序缺失，新增派发须先核对；已有候选与原返回保留');
    }
    lockIssues=[inspected.locks?.parent,...(inspected.locks?.stages??[])].filter(Boolean).filter(lock=>lock.error||['missing','expired','corrupt'].includes(lock.state));
    if(inspected.runtime?.matches===false)issues.push(inspected.runtime.diagnostic);
   }else if(t.operations?.some(o=>['initialize','initialize-successor','initialize-alpha-intermediate','initialize-alpha-single','initialize-alpha-solid-single'].includes(o.operation)))issues.push('初始化原事务待核对，禁止重新初始化');
   else if(Array.isArray(t.operations)&&!t.attempt&&!t.events.some(e=>e.application?.work)){
    remainingCalls=t.maxCalls;
    if(t.operations.some(o=>!t.events.some(e=>e.operationId===o.operationId)))issues.push('原输入操作尚无完整回执，禁止重新冻结或制作');
   }
   if(t.binding){const version=service.current(id).versions.find(v=>v.id===t.binding.versionId);if(!version||version.generation?.taskId!==t.id)throw new Error('原绑定与素材归属不符');await checkedFile(join(service.directory(id),version.originalFile),version.sha256);}
   if(t.candidateId){const candidate=service.current(id).instanceEditing?.candidates.find(c=>c.id===t.candidateId),version=service.current(id).versions.find(v=>v.id===candidate?.versionId);if(!version||version.generation?.taskId!==t.id)throw new Error('原候选与素材归属不符');await checkedFile(join(service.directory(id),version.originalFile),version.sha256);}
  }catch(error){issues.push(error.message);}
  const originalSummary=inspected?.result?.summary??inspected?.status;
  const verifiedHistory=issues.length===0&&t.requestStatus==='completed'&&t.status==='applied'&&t.binding&&!t.inFlight&&originalSummary?.all_components_delivered===true&&originalSummary?.qualification?.all_qualified===true;
  for(const lock of lockIssues)if(!(verifiedHistory&&lock.state==='expired'&&!lock.error))issues.push(lock.error??lock.diagnostic??`原锁${lock.state}，需核对旧执行者后恢复`);
  const stored=await store.read(requestId).catch(e=>{issues.push(e.message);return null;});
  const nativeAction=inspected?.status?.next_action;
  try{const batch=assertOriginalExecutionScope(t);if(batch?.enabled===false)issues.push('本批已暂停，恢复本批后沿原任务继续；原返回仍可保全和审核');}catch(error){issues.push(error.message);}
  const candidateStage=inspected?.stages?.find(stage=>stage.phase===t.attempt?.phase)?.progress?.components?.find(c=>c.attempt_id===t.attempt?.attempt_id);
  const candidateReceipt=t.events?.findLast(e=>e.input?.operation==='accept-return'&&!e.lateReturn&&!e.application?.authority?.error&&e.rawResultSha256&&e.input.arguments?.attempt_id===t.attempt?.attempt_id);
  const candidateLocks=[inspected?.locks?.parent,inspected?.locks?.stages?.find(lock=>lock.phase===t.attempt?.phase)];
  const candidateRecovery=issues.length===lockIssues.length&&!t.paused&&!t.inFlight&&['saved_pending_review','reviewed'].includes(t.status)&&candidateReceipt&&candidateStage&&['saved','reviewed'].includes(candidateStage.status)&&candidateStage.candidate_sha256===(t.candidate?.candidate_sha256??t.candidate?.image_sha256)&&candidateStage.candidate_path===t.candidate?.candidate_path&&candidateLocks.every(lock=>lock?.owner_match===true&&!lock.error&&['active','expired'].includes(lock.state))&&lockIssues.every(lock=>lock.state==='expired'&&lock.owner_match===true&&!lock.error)
   ?{attemptId:t.attempt.attempt_id,phase:t.attempt.phase,candidateSha256:candidateStage.candidate_sha256,requiresResume:lockIssues.length>0}:null;
  const control=taskControlFor(service.current(id),'component',t.requestId);
  const checkingPause=!!pausedControlId&&control?.state==='paused'&&control.operationId===pausedControlId;
  let canContinue=!directionReplacementFor(service.current(id),t)&&(checkingPause||!productionControlStopsDispatch(service.current(id),'component',t.requestId))&&issues.length===0&&remainingCalls>0&&!t.paused&&!t.inFlight&&!t.binding&&!t.candidateId&&!t.supplementalDeliveries?.length&&!['failed','completed','unknown'].includes(t.requestStatus)&&['queued','prepared','stage_done','rejected_content'].includes(t.status)&&!inspected?.status?.circuit_open&&(inspected?['prepare_stage','reserve_new_call','reserve_existing_attempt','resolve_rejection_without_resend','mark_failed_without_resend'].includes(nativeAction):Array.isArray(t.operations)&&!t.initialized&&!t.attempt&&!t.operations.some(o=>!t.events.some(e=>e.operationId===o.operationId)));
  if(canContinue){
   try{
    protection=await store.tasks();const global=allTasks();
    if(global.some(task=>!task||!Array.isArray(task.events)||(task.operations??[]).some(o=>o.operation==='advance'&&!task.events.some(e=>e.operationId===o.operationId))||(task.events??[]).some(e=>e.application?.work&&!Number.isInteger(e.application.work.sequence))))throw new Error('原调用顺序或操作结果待核对，暂不接续制作');
    if(consecutiveTimeouts()>=2)throw new Error('连续两次基础设施超时，暂不接续制作');
    if(await queueReason(t,global))canContinue=false;
   }catch(error){canContinue=false;issues.push(error.message);}
  }
  const nextAction=issues.length?'reconcile_evidence':t.inFlight||t.requestStatus==='unknown'?'verify_original_call':['applied','candidate','conflict','adopted'].includes(t.status)?'return_to_canvas':t.status==='delivered'?'complete_delivery':t.status==='saved_pending_review'?'review_candidate':remainingCalls===0?'stop_at_approved_limit':t.status==='needs_targeted_review'?'review_repeated_failures':'continue_original_task';
  const checkpoint=hash(JSON.stringify({approvalId:t.approval?.id,listDigest:t.listDigest,listingSha256:t.listingSha256,sourceSha256:t.source?.sha256,contractSha256:inspected?.initialization?.contract_sha256??null,reference:verifiedReference?{sha256:verifiedReference.reference_sha256,box:verifiedReference.bbox}:null,paused:inspected?.paused===true,reservedCalls:inspected?.status?.reserved_calls??0,circuitOpen:inspected?.status?.circuit_open??false,allDelivered:inspected?.status?.all_components_delivered??false,nextAction:nativeAction??null,next:inspected?.status?.next?{phase:inspected.status.next.phase,state:inspected.status.next.state}:null,stages:(inspected?.stages??[]).map(stage=>({componentId:stage.component_id,phase:stage.phase,components:stage.progress.components.map(c=>({attemptId:c.attempt_id??null,state:c.status,generationRevision:c.generation_revision??null,candidateSha256:c.candidate_sha256??null,outputSha256:c.output_sha256??null,reviewSha256:c.review_note?hash(JSON.stringify(c.review_note)):null,lifetimeCalls:c.lifetime_imagegen_calls??0,contentAttempts:c.content_attempts??0,reservedAttemptIds:c.reserved_attempt_ids??[]}))})).sort((a,b)=>`${a.componentId}:${a.phase}`.localeCompare(`${b.componentId}:${b.phase}`))}));
  const recovery={issues,remainingCalls,canContinue,candidateRecovery,checkpoint,reference:verifiedReference,nextAction,authentication:stored?.tokenDigest?'original_callback':'coordination_required',checkedAt:new Date().toISOString()};
  if(requestExecutionStopped(service.current(id),requestId))return retired(taskOf(id,requestId));
  t.recovery=checkingPause?{...recovery,canContinue:false}:recovery;await service.save(id);
  return {task:copy(t),...recovery,authority:inspected??null,dispatchGranted:false,request:copy(t.request??null)};
 }
 const recover=(id,input,pausedControlId)=>exclusive('all-generation',()=>recoverUnlocked(id,input,pausedControlId));
 async function recoverAll(id){
  const tasks=[];for(const [index,task] of state(id).tasks.entries()){
   if(!task||typeof task.requestId!=='string'||typeof task.id!=='string'){tasks.push({taskIndex:index,issues:[`第 ${index+1} 条任务记录损坏，请核对原 project.json；其他任务保留`],remainingCalls:null,nextAction:'reconcile_evidence',dispatchGranted:false});continue;}
   tasks.push(await recover(id,{requestId:task.requestId}));
  }return {tasks,dispatchGranted:false};
 }
 async function coordinationRecord(id,input){
  const t=taskOf(id,input.requestId);
  assertTaskExecution(service,id,t.id);
  if(typeof input.evidence!=='string'||!input.evidence.trim())reject('请填写原聊天及原任务核对依据');
  if(input.taskId&&input.taskId!==t.id)reject('原任务归属不符');
  const original=t.request;
  if(original&&input.targetThreadId&&original.targetThreadId!==input.targetThreadId)reject('原聊天绑定不匹配');
  if(!original&&(!/^[0-9a-f-]{36}$/i.test(input.targetThreadId??'')))reject('请核对并填写原绑定聊天');
  let rules;try{({workflow:rules}=await runtime.requireReady(t.workflow,{requireBinding:true}));}catch(error){throw new ProjectError(error.message,error.status??503);}
  const workflow={version:rules.version,fingerprint:rules.fingerprint,root:rules.root,skillFile:rules.skillFile};
  const coordinationContext={workflow,...(t.imageCoordinationId?{imageCoordinationId:t.imageCoordinationId,imageTaskPackage:copy(service.current(id).componentImageCoordination?.images.find(image=>image.id===t.imageCoordinationId)?.taskPackage)}:{}),projectId:id,pageId:t.pageId,interfaceId:t.interfaceId,interfaceVersionId:t.interfaceVersionId,listDigest:t.listDigest,...(t.assemblyScope?{assemblyScope:copy(t.assemblyScope)}:{}),taskId:t.id,requestId:t.requestId,attemptId:t.attempt?.attempt_id??null,taskDirectory:rootOf(t),projectFile:join(service.directory(id),'project.json'),authorityDirectory:join(rootOf(t),'workflow'),source:copy(t.source),references:copy(t.references),listing:t.listing,listingSha256:t.listingSha256,row:copy(t.row),ordinaryTexts:copy(t.ordinaryTexts),approvalId:t.approval.id,componentId:t.componentId,maxCalls:t.maxCalls,stopCondition:t.stopCondition,initialized:t.initialized===true,remainingCalls:t.recovery?.remainingCalls??null,canContinue:t.recovery?.canContinue===true,checkpoint:t.recovery?.checkpoint,reference:copy(t.recovery?.reference??null),nextAction:t.recovery?.nextAction,issues:copy(t.recovery?.issues??[])};
  if(original)return {...copy(original),coordinationContext};
  return copy(original??{requestId:t.requestId,targetThreadId:input.targetThreadId,text:t.instructions,inputContext:{projectId:id,pageId:t.pageId,componentId:t.componentId,approvalId:t.approval.id,maxCalls:t.maxCalls},context:copy(t),status:t.requestStatus??'unknown',lastConfirmedStatus:t.requestStatus??'unknown',revision:1,response:t.response??null,error:t.error??null,createdAt:t.approval.createdAt,updatedAt:new Date().toISOString(),coordinationContext});
 }
 async function candidateImage(id,taskId,background=null){
  if(background!==null&&!['light','dark'].includes(background))reject('请选择浅底或深底审核预览');
  const t=state(id).tasks.find(t=>t?.id===taskId);if(!t)reject('组件任务不存在');
  const event=t.events.findLast(e=>!e.lateReturn&&e.input.operation==='accept-return'&&e.rawResultSha256&&!e.application.authority?.error);
  if(background!==null){
   const candidate=await candidateImage(id,taskId),size=pngSize(candidate),result=event.application.authority.result,args=event.input.arguments;
   if(!result.qa_record||!result.previews?.[background])reject('原候选尚无审核预览，请核对原接收记录');
   const archived=archivedTask(service,id,t.id),directory=resolve(archived?rootOf(t):await realpath(rootOf(t)),'workflow','stages','C01',args.phase,'temp',`${args.attempt_id}.audit-preview`);
   if(!archived)await exactPath(t,result.qa_record,join(directory,'qa.json'));
   const qa=JSON.parse((archived?await archivedBytes(service,id,result.qa_record):await readFile(result.qa_record)).toString('utf8'));
   if(qa.candidate_sha256!==hash(candidate)||!isDeepStrictEqual(qa.size,[size.width,size.height]))reject('审核预览与原候选摘要或尺寸不符');
   const path=result.previews[background],expected=qa.preview_sha256?.[background];
   if(!/^[a-f0-9]{64}$/.test(expected??'')||qa.previews?.[background]!==path||resolve(path)!==resolve(result.qa_record,'..',`${background}.png`))reject('审核预览记录或归属不符');
   if(archived)return archivedBytes(service,id,path,expected);
   await exactPath(t,path,join(directory,`${background}.png`));
   return checkedFile(path,expected);
  }
  if(archivedTask(service,id,t.id)){
   if(!event)reject('原候选尚未保存');
   await archivedBytes(service,id,event.input.arguments.result_json_path,event.rawResultSha256);
   const candidate=event.application.authority.result;
   return archivedBytes(service,id,candidate.candidate_path,candidate.candidate_sha256??event.input.arguments.expected_image_sha256);
  }
  if(!event)reject('原候选尚未保存');
  await exactPath(t,event.input.arguments.result_json_path,event.input.arguments.result_json_path);
  await checkedFile(event.input.arguments.result_json_path,event.rawResultSha256);
  const candidate=event.application.authority.result,expected=event.input.arguments.expected_image_sha256;
  if(!candidate||(candidate.image_sha256??candidate.candidate_sha256)!==expected||!/^[a-f0-9]{64}$/.test(expected??''))reject('原候选摘要与原接收记录不符');
  await exactPath(t,candidate.candidate_path,candidate.candidate_path);
  return checkedFile(candidate.candidate_path,expected);
 }
 async function proposeRevision(id,input,{supplementalReferences=[]}={}){return exclusive('all-generation',async()=>{
  const p=service.current(id),page=p.pages.find(page=>page.id===input.pageId),instance=page?.instances.find(i=>i.id===input.instanceId);
  if(!instance||instance.type!=='image')reject('请选择图片实例');assertEditable(page,[instance],ProjectError);
  if(typeof input.requirements!=='string'||!input.requirements.trim()||input.requirements.length>12000)reject('请填写本次局部修订要求');
  if(!Number.isInteger(input.maxCalls)||input.maxCalls<1||input.maxCalls>6||typeof input.stopCondition!=='string'||!input.stopCondition.trim())reject('请明确新增调用上限与停止条件');
  const frozenTargetVersion=service.targetVersion(id,instance);
  const {version,file,path}=revisionVersion(service,p,instance);
  const oldTask=state(id).tasks.find(t=>t.id===version.generation?.taskId),component=p.components.find(c=>c.id===instance.componentId),proposalId=randomUUID();
  const source={id:randomUUID(),name:instance.name+' · 当前原图',role:'structure',path,sha256:version.sha256};
  const {bytes}=await readRequestImage(service,id,file,source.sha256);
  Object.assign(source,pngSize(bytes));
  if(service.targetVersion(id,instance)!==frozenTargetVersion)reject('目标已变化，请重新准备局部修订');
  const row=copy(oldTask?.row??{id:'C01',name:instance.name,description:component?.textTreatment?.kind==='artwork'?`艺术字：${component.textTreatment.content}`:'完整选中图片组件',outputType:'透明PNG',englishName:'selected-component'});
  row.description+=`；本次修订：${input.requirements.trim()}；保留对象布局；普通文案使用独立文字层`;
  row.description=row.description.replace(/\|/g,'｜').replace(/[\r\n]+/g,' ');
  if(input.maxCalls>(row.outputType==='单图'?4:6))reject('调用上限超出本件路线限制');
  const ordinaryTexts=[...(oldTask?.ordinaryTexts??pageDraft(p,page.id)?.ordinaryTexts??[])];for(const text of page.instances.filter(i=>i.type==='text'))if(!ordinaryTexts.some(t=>t.content===text.content))ordinaryTexts.push({content:text.content,classification:'fixed',owner:'独立文字层'});
  const references=[source,...copy(supplementalReferences)],historyFile=`generation/revisions/${proposalId}/components.md`;
  const proposal={id:proposalId,projectId:id,pageId:page.id,pageName:page.name,instanceId:instance.id,targetSnapshot:copy(instance),targetVersion:service.targetVersion(id,instance),detailTarget:layerDetailTarget(p,page,instance,frozenTargetVersion,input.requirements.trim()),assetVersion:copy(version),versionNumber:p.versions.filter(v=>v.componentId===instance.componentId).findIndex(v=>v.id===version.id)+1,requirements:input.requirements.trim(),maxCalls:input.maxCalls,stopCondition:input.stopCondition.trim(),route:'transparent-first-v3',row,ordinaryTexts,source,references,referenceScope:revisionReferenceScope,historyFile,createdAt:new Date().toISOString()};
  proposal.digest=hash(JSON.stringify(proposal));await mkdir(join(service.directory(id),'generation','revisions',proposalId),{recursive:true});await installText(join(service.directory(id),historyFile),table([row]));
  (state(id).revisionProposals??=[]).push(proposal);p.revision++;await service.save(id);return copy(proposal);
 });}
 async function approveRevision(id,input){return exclusive('all-generation',async()=>{
  const p=service.current(id),s=state(id),proposal=s.revisionProposals?.find(v=>v.id===input.proposalId);
  if(!proposal||proposal.digest!==input.digest||proposal.projectId!==id)reject('局部修订范围已变化，请在本工程重新准备并审阅');
  if(input.actor!=='user'||typeof input.evidence!=='string'||!input.evidence.trim())reject('需要实际用户对本次新增范围的明确确认及依据');
  const target=p.pages.find(page=>page.id===proposal.pageId)?.instances.find(i=>i.id===proposal.instanceId);
  if(!target||service.targetVersion(id,target)!==proposal.targetVersion)reject('目标已变化，请重新审阅局部修订');
  const approvals=s.revisionApprovals??=[],prior=approvals.find(a=>a.proposalId===proposal.id);if(prior)return copy(prior);
  const revision=proposedComponentRevision(service,p,{pageId:proposal.pageId,proposalId:proposal.id,proposalDigest:proposal.digest});
  await checkRevisionReferences(id,revision);
  if(service.targetVersion(id,target)!==proposal.targetVersion)reject('目标已变化，请重新审阅局部修订');
  const a={id:randomUUID(),proposalId:proposal.id,projectId:id,pageId:proposal.pageId,instanceId:proposal.instanceId,targetVersion:proposal.targetVersion,detailTarget:copy(proposal.detailTarget),requirements:proposal.requirements,digest:proposal.digest,version:1,componentIds:[proposal.row.id],route:proposal.route,maxCalls:proposal.maxCalls,stopCondition:proposal.stopCondition,actor:'user',purpose:'production',productionAuthorized:true,evidence:input.evidence.trim(),references:copy(proposal.references),createdAt:new Date().toISOString(),draft:{digest:proposal.digest,version:1,rows:[copy(proposal.row)],ordinaryTexts:copy(proposal.ordinaryTexts),ambiguities:[],basis:{visualBasis:{referenceId:proposal.source.id}},historyFile:proposal.historyFile}};
  approvals.push(a);s.revisionApprovals=approvals;p.revision++;await service.save(id);return copy(a);
 });}
 async function prepare(input){
  if(input.context?.predecessorTaskId){
   const key=`${input.context.projectId}:${input.requestId}`,cached=preparedRequests.get(key);
   if(cached){if(!isDeepStrictEqual(cached.input,input))reject('同一后继请求已有不同输入');return copy(cached.prepared);}
   const prepared=await continuations(input.context.continuationKind).prepare(input);preparedRequests.set(key,{input:copy(input),prepared:copy(prepared)});return prepared;
  }
  const c=input.context,p=service.current(c?.projectId),plan=p.referencePlanning,revision=approvedComponentRevision(service,p,c),local=revision?.approval;
  const a=local??plan?.approvals.find(a=>a.id===c?.approvalId),d=local?.draft??plan?.versions?.find(d=>d.digest===a?.digest)??plan?.draft;
  if(!local)assertApprovalExecution(service,p.id,c?.approvalId);
  const preparedKey=`${p.id}:${input.requestId}`,cached=preparedRequests.get(preparedKey);
  if(cached){if(!isDeepStrictEqual(cached.input,input))reject('同一请求标识已用于其他组件或输入');return copy(cached.prepared);}
  if(p.componentGeneration?.tasks.some(t=>t.requestId===input.requestId))reject('原请求已持久化，请核对既有聊天及原账本，不重新提交');
  if(local&&input.text!==local.requirements)reject('局部批准的对象或修订要求已变化，请重新审阅新增范围');
  if(!local){
   if(!a?.productionAuthorized||a.actor!=='user'||a.purpose!=='production'||a.route!=='transparent-first-v3'||a.maxCalls<1)throw new ProjectError('需要实际用户确认的生产范围、路线与组件预算');
   if(!d||a.digest!==d.digest||a.version!==d.version||c.pageId!==a.pageId||!p.pages.some(page=>page.id===c.pageId))reject('批准清单或目标页面已变化，请审阅当前清单');
   guardRedesignProduction(service,p.id,c.pageId,d.digest);
   if(!belongsToCurrentVersion(p,c.pageId,d.basis)||pageDraft(p,c.pageId)?.digest!==d.digest)reject('目标界面版本或清单已变化，请切换到原版本并核对清单后继续');
  }
  const row=d.rows.find(row=>row.id===c.componentId);
  if(!row||(!local&&!a.componentIds.includes(row.id)))reject('组件不在实际用户批准范围');
  if(d.ambiguities.some(item=>item.componentIds.includes(row.id)))reject('所选组件仍有待澄清事项');
  if(!Number.isInteger(c.maxCalls)||c.maxCalls<1||c.maxCalls>(row.outputType==='单图'?4:6)||(!local&&c.maxCalls>a.maxCalls))reject('本件调用上限超出已批准预算或契约上限');
  if(a.memberBudgets&&a.memberBudgets.find(v=>v.componentId===row.id)?.maxCalls!==c.maxCalls)reject('本件调用上限与用户确认的逐件额度不符');
  const tasks=state(p.id).tasks;
  if(tasks.some(t=>t.approval.id===a.id&&t.componentId===row.id&&t.requestId!==input.requestId))reject('此批准下的组件已有任务，请恢复原请求');
  if(tasks.filter(t=>t.approval.id===a.id&&t.requestId!==input.requestId).reduce((n,t)=>n+t.maxCalls,0)+c.maxCalls>a.maxCalls)reject('组件预算已分配，剩余批准额度不足');
  const references=revision?await checkRevisionReferences(p.id,revision):a.references;
  const source=revision?references[revision.sourceIndex]:references.find(ref=>ref.id===d.basis.visualBasis.referenceId);
  if(!source)reject('缺少已确认的整体视觉依据');
  if(!revision)for(const ref of references)await checkedFile(ref.path,ref.sha256);
  const listing=resolve(service.directory(p.id),d.historyFile),listingBytes=await readFile(listing);
  if(listingBytes.toString('utf8')!==table(d.rows))reject('权威五列清单与批准版本不符');
  const instance=c.instanceId?p.pages.find(page=>page.id===c.pageId).instances.find(i=>i.id===c.instanceId):null;
  if(local&&(!instance||service.targetVersion(p.id,instance)!==local.targetVersion))reject('局部批准的目标已变化，请重新审阅');
  if(c.instanceId&&(!instance||instance.type!=='image'||instance.locked))reject('目标实例无效或已锁定');
  if(instance)assertEditable(p.pages.find(page=>page.id===c.pageId),[instance],ProjectError);
  const {workflow:rules}=await runtime.requireReady(),workflow={version:rules.version,fingerprint:rules.fingerprint,root:rules.root,skillFile:rules.skillFile};
  if(service.current(p.id)!==p||!p.pages.some(page=>page.id===c.pageId)||local&&service.targetVersion(p.id,instance)!==local.targetVersion||!local&&(!belongsToCurrentVersion(p,c.pageId,d.basis)||pageDraft(p,c.pageId)?.digest!==d.digest))reject('准备期间工程、界面版本、清单或目标已变化，请重新核对原批准');
  assertNewProductionApproval(service,p,'component',input.requestId,a.id,{componentId:row.id});
  const t={kind:'component-generation',...(local?.detailTarget?{detailTarget:copy(local.detailTarget)}:{}),id:randomUUID(),requestId:input.requestId,instructions:input.text,projectId:p.id,pageId:c.pageId,interfaceId:p.conversationBindings.interfaces.find(i=>i.pageIds.includes(c.pageId))?.id,interfaceVersionId:local?(visualPageState(p,c.pageId).selection?.candidateId??p.referencePlanning?.pageVersionSelections?.[c.pageId]??c.pageId):basisVersionId(p,d.basis),analysisRequestId:d.basis.requestId??null,componentId:row.id,row:copy(row),approvedRows:copy(d.rows.filter(row=>a.componentIds.includes(row.id))),approval:copy(a),maxCalls:c.maxCalls,stopCondition:a.stopCondition,ordinaryTexts:copy(d.ordinaryTexts),source:copy(source),references:copy(references),listing,listingSha256:hash(listingBytes),listVersion:d.version,listDigest:d.digest,series:source.sha256,instance:instance?copy(instance):null,targetEpoch:instance?service.targetEpoch(p.id,instance.id):null,targetVersion:instance?service.targetVersion(p.id,instance):null,status:'queued',events:[],operations:[],executors:[]};
  const batch=c.batchId?p.sceneAssembly?.batches.find(b=>b.id===c.batchId&&b.pageId===c.pageId&&b.members.some(m=>m.componentId===row.id&&m.requestId===input.requestId&&m.approvalId===a.id)):null;
  t.productionExperience=freezeProductionExperience(p,{...t,route:a.route});
  if(c.batchId&&!batch)reject('组件装配归属与原批次成员不符');
  assertBatchAuthorization(service,p,batch);
  const assemblyScope=batch?{batchId:batch.id,listDigest:batch.listDigest,authorization:copy(batch.confirmation?.authorization??null),productionReview:copy(batch.confirmation?.productionReview??null),source:copy(batch.source),page:{id:batch.pageId,width:batch.pageWidth,height:batch.pageHeight},texts:copy(batch.texts),textTargets:p.pages.find(page=>page.id===c.pageId).instances.filter(n=>n.type==='text').map(n=>({instance:copy(n),targetVersion:service.targetVersion(p.id,n)}))}:null;
  const context={...t,workflow,...(assemblyScope?{assemblyScope}:{}),taskDirectory:rootOf(t),protocol:'docs/component-generation.md',skill:'black-white-pair-ui-assets',tool:'image_gen.imagegen',toolSchema:['prompt','referenced_image_paths','num_last_images_to_include','transparent_background']};
  assertRequestExecution(service,p.id,input.requestId);
  if(!local)assertApprovalExecution(service,p.id,a.id);
  tasks.push(copy(context));await service.save(p.id);
  const prepared={context};preparedRequests.set(preparedKey,{input:copy(input),prepared:copy(prepared)});return prepared;
 }
 async function progress(record,event,{preserveOnly=false}={}){return withHostImageAdmission(service,()=>withWorkflowAdmission(service,record.context.projectId,()=>exclusive('all-generation',async()=>{
  let t=taskOf(record.context.projectId,record.requestId);const r=event.result,refresh=()=>taskOf(record.context.projectId,record.requestId);
  assertTaskExecution(service,record.context.projectId,t.id);
  if(!r||r.taskId!==t.id||!safeId(r.operationId))reject('组件回写需要当前taskId和唯一operationId');
  const prior=t.events.find(e=>e.operationId===r.operationId);
  if(prior){if(!isDeepStrictEqual(prior.input,r))reject('同一操作标识已有不同内容');if(prior.rawResultSha256)await checkedFile(prior.input.arguments.result_json_path,prior.rawResultSha256);return {...copy(prior.application),...(prior.application.requestStatus==='queued'&&!['waiting','ready'].includes(t.scheduling?.state)?{requestStatus:record.status}:{}),dispatchGranted:false,replayed:true};}
  if(['advance','requeue-timeout'].includes(r.operation)||r.operation==='resume'&&r.arguments?.recovery_operation_id===undefined){
   assertDirectionDispatch(service.current(t.projectId),t);
   assertProductionDispatch(service,'component',record,{wait:r.operation!=='advance'});
  }
  if(t.reviewOnlyRecovery&&['advance','image-started','requeue-timeout'].includes(r.operation))reject('原请求执行结果未知，本次继续仅审核已核对的原候选，禁止新增图片派发');
  const args=copy(r.arguments??{});let result,unknownReconciled;
  for(const ref of t.references)await checkedFile(ref.path,ref.sha256);
  await checkedFile(t.listing,t.listingSha256);
  if(r.operation==='reference'){
   const destination=join(rootOf(t),'reference.png');await mkdir(rootOf(t),{recursive:true});
   result=await invoke(t,'reference',r.operationId,{source:t.source.path,destination,box:args.box});
  }else if(r.operation==='initialize'){
   assertOriginalExecutionScope(t);
   if(t.initialized)reject('原skill账本已存在，请恢复，禁止重置');
   if(t.predecessor){
    const {snapshot}=await continuations(t.continuationKind).validate(t.projectId,t.approval.id);
    const {reference_path:oldPath,...oldIdentity}=snapshot.authority.identity;
    const {reference_path:newPath,...newIdentity}=args.identity??{};
    if(!isDeepStrictEqual(oldIdentity,newIdentity)||!isDeepStrictEqual(args.fallback,snapshot.authority.fallback))reject('后继须保持原组件身份、单件质量规格与回退底色');
   }
   if(!args.identity?.reference_path||(await realpath(args.identity.reference_path))!==(await realpath(join(rootOf(t),'reference.png'))))reject('局部参考不属于当前任务');
   if(typeof args.identity.visual_spec?.exclusions!=='string')reject('单件规格须完整填写排除内容');
   for(const text of t.ordinaryTexts)if(!args.identity.visual_spec.exclusions.includes(text.content))reject('规格必须排除每条普通文字及数值');
   if(t.productionExperience){
    const frozen=copy(t.productionExperience);
    frozen.state='frozen';frozen.target.specification.effectsKind=args.identity.effects_kind;
    frozen.applications=(frozen.candidates??frozen.applications).filter(item=>item.scope.specification.effectsKind===args.identity.effects_kind);
    if(frozen.applications.length){
     if(typeof args.identity.visual_spec.completion!=='string'||!args.identity.visual_spec.completion.trim())reject('请先观察并填写单件补全规格，再采用匹配经验');
     const notes=frozen.applications.map(item=>`已验证制作经验 ${item.experienceId} v${item.version}：${item.improvement}。适用边界：${item.boundary}`).join('\n');
     args.identity.visual_spec.completion+=`\n${notes}`;
    }
    await installText(join(rootOf(t),'production-experience.json'),JSON.stringify(frozen));
    t.productionExperience=frozen;await service.save(t.projectId);
   }
   const batch=resolve(service.directory(t.projectId),'generation','approvals',checkedId(t.approval.id));await mkdir(batch,{recursive:true});
   const entries=[];
   for(const row of t.approvedRows){const path=join(batch,`${row.id}(组件列表).md`);await installText(path,table([{...row,id:'C01'}]));entries.push({path,revision:t.listVersion,parentComponentId:row.id});}
   const evidence=join(batch,'approval.json');await installText(evidence,JSON.stringify({approval:t.approval,parentList:t.listing,parentListSha256:t.listingSha256,approvedMembers:entries}));
   await installText(join(rootOf(t),'approval.json'),JSON.stringify({approvalId:t.approval.id,parentComponentId:t.componentId,internalComponentId:'C01',maxCalls:t.maxCalls,stopCondition:t.stopCondition}));
   const listing=entries.find(entry=>entry.parentComponentId===t.componentId).path;
   const phaseCallLimits=approvedPhaseLimits(t.approval,t.componentId,t.row.outputType);
   result=await invoke(t,t.continuationKind==='alpha-solid-single'?'initialize-alpha-solid-single':t.continuationKind==='alpha-single'?'initialize-alpha-single':t.continuationKind==='alpha-intermediate'?'initialize-alpha-intermediate':t.predecessor?'initialize-successor':'initialize',r.operationId,{source:t.source.path,listing,entries,evidence_ref:evidence,receipt_path:join(batch,'confirmation.json'),confirmed_at:Math.floor(Date.parse(t.approval.createdAt)/1000),confirmation_id:t.approval.id,identity:args.identity,fallback:args.fallback,call_limit:t.maxCalls,...(phaseCallLimits?{phase_call_limits:phaseCallLimits}:{}),...(t.predecessor?{[['alpha-intermediate','alpha-single','alpha-solid-single'].includes(t.continuationKind)?'intermediate':'predecessor']:t.predecessor.authority}:{})},r);
   t=refresh();t.initialized=true;t.identity=result.identity;t.identitySha256=result.identity_sha256;t.contractSha256=result.contract_sha256;t.status='prepared';
  }else if(r.operation==='return-blocked'){
   if(!t.inFlight||args.attempt_id!==t.attempt?.attempt_id||args.phase!==t.attempt.phase||!['blocked_save_path_unavailable','blocked_ownership_uncertain','blocked_save_failed'].includes(args.code)||typeof args.evidence!=='string'||!args.evidence.trim()||args.evidence.length>2000)reject('保存阻塞须绑定原在途attempt、阶段及真实原因；不能作为质量失败或重发依据');
   t.returnBlock={attemptId:args.attempt_id,phase:args.phase,code:args.code,evidence:args.evidence,at:new Date().toISOString()};t.status=args.code;
   result={return_preserved:false,attempt_id:args.attempt_id,code:args.code,next_action:'preserve_same_return_no_resend'};
  }else if(r.operation==='image-started'){
   if(!t.inFlight||args.attempt_id!==t.attempt?.attempt_id||args.executor!==t.attempt?.executor||typeof args.evidence!=='string'||!args.evidence.trim()||args.evidence.length>2000)reject('图片开始证据须属于原在途attempt与执行者，并包含实际工具开始依据');
   if(!record.context.dialogueProductionIntentId)assertDirectionDispatch(service.current(t.projectId),t);
   if(t.predecessor)await continuations(t.continuationKind).validate(t.projectId,t.approval.id);
   if(t.attempt.phase==='alpha'&&t.attempt.alphaProtocol==='component-alpha-task-v1'){
    assertProductionDispatch(service,'component',record,{wait:false});
    if(t.events.some(event=>event.input.operation==='image-started'&&event.input.arguments?.attempt_id===args.attempt_id))reject('alpha原attempt已登记开始或调用未知，禁止再次派发');
    if(t.paused||assertOriginalExecutionScope(t)?.enabled===false||record.status==='unknown'||t.requestStatus==='unknown'||t.returnBlock&&!t.returnBlock.resolvedAt)reject('alpha已停止或调用未知，保留原attempt并核对，禁止派发');
    const inspected=await invoke(t,'inspect',`alpha-lock-${randomUUID()}`);
    if(inspected.paused||inspected.locks?.parent.state!=='active'||!inspected.locks.parent.owner_match||!inspected.locks.stages.some(lock=>lock.phase==='alpha'&&lock.state==='active'&&lock.owner_match))reject('alpha原阶段锁或暂停状态待核对，禁止派发');
    await verifyAlphaStart({task:t,work:t.attempt,owner:alphaOwner(t),binding:t.attempt.alphaIsolation,attemptId:args.attempt_id,executor:args.executor,packageSha256:args.package_sha256,observedReferenceSha256:args.observed_reference_sha256});
   }
   t.scheduling={...t.scheduling,state:'running',startedAt:t.scheduling?.startedAt??new Date().toISOString(),startEvidence:args.evidence};
   result={image_started:true,attempt_id:t.attempt.attempt_id};
  }else{
   if(!t.initialized)reject('请先观察局部并冻结原skill契约');
   if(r.operation==='advance'){
    const batch=assertOriginalExecutionScope(t);
    if(batch?.enabled===false)reject('本批已暂停，停止新增图片调用；原返回仍可保全和审核');
    if(record.status==='unknown'||t.requestStatus==='unknown')reject('原请求结果未知，请先核对原执行者与原调用，禁止新增图片派发');
    protection=await store.tasks();
    if(allTasks().some(task=>!task||!Array.isArray(task.events)))reject('原任务记录损坏，跨工程调用状态待核对；已有素材及审核可继续');
    if(t.recovery?.issues?.length)reject('受影响任务的原证据待核对，禁止新增派发');
    if(allTasks().some(task=>(task.operations??[]).some(o=>o.operation==='advance'&&!task.events.some(e=>e.operationId===o.operationId))))reject('原预留操作结果待核对，禁止新增派发');
    if(allTasks().some(task=>(task.events??[]).some(e=>e.application?.work&&!Number.isInteger(e.application.work.sequence))))reject('原调用顺序缺失，先核对全局超时与并发记录');
    if(!t.instance)guardRedesignProduction(service,t.projectId,t.pageId,t.listDigest);
    if(args.review)reject('审核和派发分别操作，避免审核提交时隐式派发下一调用');
    if(consecutiveTimeouts()>=2)reject('连续两次基础设施超时，停止新增派发；先核对原调用及原skill恢复');
    if(t.inFlight)reject('当前许可已消费或结果未知，请恢复同一attempt，禁止重发');
    if(t.predecessor)await continuations(t.continuationKind).validate(t.projectId,t.approval.id);
    const originalApproval=[...(service.current(t.projectId).referencePlanning?.approvals??[]),...(state(t.projectId).revisionApprovals??[]),...(state(t.projectId).successorApprovals??[]),...(state(t.projectId).intermediateApprovals??[]),...(state(t.projectId).singleApprovals??[]),...(state(t.projectId).solidSingleApprovals??[])].find(a=>a.id===t.approval?.id);
    if(!isDeepStrictEqual(originalApproval,t.approval))reject('原用户批准已变化，请核对原范围后继续');
    if(['failed','completed'].includes(t.requestStatus)&&!t.binding&&!t.candidateId)reject('原请求已结束，请核对原任务，不新增调用');
    const reason=await queueReason(t);
    if(reason&&['prepared','stage_done','rejected_content'].includes(t.status)&&!t.paused)return queueAdvance(t,r,reason);
    if(!reason)await validateComponentBatchDependencies(service,t);
    if((['alpha-intermediate','alpha-single','alpha-solid-single'].includes(t.continuationKind)&&t.status==='prepared'&&!t.attempt)||(t.status==='stage_done'&&t.attempt?.phase==='solid')||(t.attempt?.phase==='alpha'&&['rejected_content','infrastructure_timeout','blocked_undispatched'].includes(t.status))){
     const inspected=await invoke(t,'inspect',`alpha-next-${randomUUID()}`);
     const alphaMayDispatch=['prepare_stage','reserve_new_call','reserve_existing_attempt','resolve_rejection_without_resend'].includes(inspected.status?.next_action);
     if(alphaMayDispatch){
      if(args.ready?.fork_turns!=='none'||args.ready?.fresh!==true||t.executors.includes(args.ready?.executor))reject('alpha需要全新fork_turns=none隔离执行者');
      if(isolatedAlpha(t,record)){assertAlphaReady({task:t,ready:args.ready,owner:alphaOwner(t),usedExecutors:usedAlphaExecutors()});args.ready.alpha_protocol='component-alpha-task-v1';}
     }
    }
    if(args.ready)args.ready.used_executors=copy(t.executors);
   }
   if(r.operation==='accept-return'){
    const alphaWork=t.attempt?.attempt_id===args.attempt_id?t.attempt:t.events.find(e=>e.application?.work?.attempt_id===args.attempt_id)?.application.work;
    if(alphaWork?.phase==='alpha'&&alphaWork.alphaIsolation){
     if(!t.events.some(event=>event.input.operation==='image-started'&&event.input.arguments?.attempt_id===args.attempt_id))reject('alpha缺少原attempt实际开始证据，保全同次返回并核对');
     const verified=await verifyAlphaReturn({task:t,work:alphaWork,owner:alphaOwner(t),binding:alphaWork.alphaIsolation,receiptPath:args.alpha_receipt_path,preserveOnly:preserveOnly||t.attempt?.attempt_id!==args.attempt_id});
     for(const [key,value]of Object.entries(verified))if(!isDeepStrictEqual(args[key],value))reject('alpha原owner提交参数与隔离短回执不符');
     delete args.alpha_receipt_path;
    }else if(alphaWork?.alphaProtocol==='component-alpha-task-v1')reject('alpha隔离交接证据缺失，保全原返回并核对，禁止重发');
    if(preserveOnly||(t.attempt&&args.attempt_id!==t.attempt.attempt_id)){
     const original=t.attempt?.attempt_id===args.attempt_id?t.attempt:t.events.find(e=>e.application?.work?.attempt_id===args.attempt_id)?.application.work;
     if(!original||args.phase!==original.phase||args.component_id!=='C01')reject('返回attempt或阶段归属不符');
     await exactPath(t,args.result_json_path,original.rawResultPath);
     const accepted=t.events.find(e=>e.rawResultSha256&&e.input.arguments?.attempt_id===args.attempt_id);
     if(accepted)await checkedFile(args.result_json_path,accepted.rawResultSha256);
     const receipt=await invoke(t,'preserve-return',r.operationId,args),rawResultSha256=hash(await readFile(args.result_json_path));
     const existing=(t.lateReturns??=[]).find(value=>value.attemptId===args.attempt_id);
     if(existing&&existing.rawResultSha256!==rawResultSha256)reject('旧调用已有不同返回，禁止覆盖');
     if(!existing)t.lateReturns.push({attemptId:args.attempt_id,phase:args.phase,path:args.result_json_path,rawResultSha256,receipt:copy(receipt),status:'pending_reconcile'});
     const application={status:'late_return_pending_reconcile',taskId:t.id,dispatchGranted:false,authority:receipt,message:'旧调用返回已保全，需核对原历史阶段；当前调用与候选保持原归属'};
     t.events.push({operationId:r.operationId,input:copy(r),application:copy(application),rawResultSha256,lateReturn:true,at:new Date().toISOString()});await service.save(t.projectId);return application;
    }
    if(!t.attempt||args.attempt_id!==t.attempt.attempt_id||args.phase!==t.attempt.phase||args.component_id!=='C01')reject('返回attempt或阶段归属不符');
    await exactPath(t,args.result_json_path,t.attempt.rawResultPath);
   }
   const allowed=['advance','accept-return','commit-reviewed','reject-reviewed','inspect','timeout','pause','resume','block-undispatched','requeue-timeout','finalize-timeout'];
   if(!allowed.includes(r.operation))reject('不支持的组件操作');
   if(r.operation==='resume'&&args.recovery_operation_id!==undefined&&t.paused)reject('原范围已明确暂停，旧候选恢复授权不会解除暂停');
   if(r.operation==='resume'&&(args.recovery_operation_id!==undefined||!t.paused&&t.candidate&&!t.inFlight&&['saved_pending_review','reviewed'].includes(t.status))){
    const authorization=t.candidateLeaseRecovery;
    if(!authorization||args.recovery_operation_id!==authorization.operationId||args.circuit_reset_reason!==undefined)reject('原候选锁恢复需要本次真实completed核对的直接授权');
    const recovery=await recoverUnlocked(t.projectId,{requestId:t.requestId});t=refresh();
    if(t.paused||assertOriginalExecutionScope(t)?.enabled===false||recovery.checkpoint!==authorization.checkpoint||!recovery.candidateRecovery?.requiresResume||recovery.candidateRecovery.attemptId!==authorization.attemptId||recovery.candidateRecovery.candidateSha256!==authorization.candidateSha256)reject('原暂停、候选或锁状态变化，保留原锁并重新核对');
   }
   if(r.operation==='advance'){const batch=assertOriginalExecutionScope(t);if(batch?.enabled===false)reject('本批已暂停，停止新增图片调用；原返回仍可保全和审核');}
   result=await invoke(t,r.operation,r.operationId,args,r);
   t=refresh();const native=result.result??result;
   if(native.prepared){
    const prepared=native.prepared;
    if(prepared.phase==='alpha'&&(args.ready?.fork_turns!=='none'||args.ready?.fresh!==true||t.executors.includes(args.ready.executor)))reject('alpha隔离执行者尚未就绪；许可已消费，先核对原账本，禁止重发');
    const returns=join(rootOf(t),'returns');await mkdir(returns,{recursive:true});
    if(!prepared.frozen_input?.reference_path||Object.keys(prepared.frozen_input.tool_options??{}).some(key=>key!=='transparent_background'))reject('原skill冻结参数与当前image_gen schema不符；保留已消费许可，禁止派发');
    const toolArguments={prompt:prepared.frozen_input.prompt,referenced_image_paths:[prepared.frozen_input.reference_path],...prepared.frozen_input.tool_options};
    const sequence=t.operations.find(o=>o.operationId===r.operationId).sequence;
    const frozenInputSha256=hash(await readFile(prepared.input_record_path));t=refresh();
    t.attempt={...prepared,...correctionFor(t,prepared.phase),sequence,toolArguments,frozenInputSha256,rawResultPath:join(returns,`${prepared.attempt_id}.json`),executor:args.ready.executor};
    if(prepared.phase==='alpha'&&isolatedAlpha(t,record)){
     t.attempt.alphaProtocol='component-alpha-task-v1';t.inFlight=true;t.status='permission_consumed';await service.save(t.projectId);
     const binding=await freezeAlphaAttempt({task:t,work:t.attempt,ready:args.ready,owner:alphaOwner(t),directory:rootOf(t),usedExecutors:usedAlphaExecutors()});
     t.attempt.alphaIsolation=binding;t.attempt.rawResultPath=binding.save.resultJsonPath;
    }
    t.executors.push(args.ready.executor);t.inFlight=true;t.status='permission_consumed';
    t.scheduling={...(t.scheduling?.queuedAt?{queuedAt:t.scheduling.queuedAt}:{}),state:'reserved',attemptId:t.attempt.attempt_id,reservedAt:new Date().toISOString()};
   }else if(r.operation==='accept-return'&&!result.error){t.inFlight=false;t.status='saved_pending_review';t.candidate=copy(native);if(t.returnBlock)t.returnBlock={...t.returnBlock,resolvedAt:new Date().toISOString()};t.scheduling={...t.scheduling,state:'result_saved',endedAt:new Date().toISOString()};}
   else if(r.operation==='reject-reviewed'&&!result.error)t.status='rejected_content';
   else if(r.operation==='timeout'){t.inFlight=false;t.status='infrastructure_timeout';}
   else if(r.operation==='pause'&&!result.error){t.paused=true;t.pauseStatus=t.status;t.status='paused';}
   else if(r.operation==='resume'&&!result.error){t.paused=false;if(t.candidateLeaseRecovery)t.candidateLeaseRecovery.resumedAt=new Date().toISOString();if(t.status==='paused')t.status=t.pauseStatus??(t.inFlight?'permission_consumed':t.candidate?'saved_pending_review':'prepared');}
   else if(r.operation==='commit-reviewed'&&!result.error)t.status=native.delivered?'delivered':'stage_done';
   else if(r.operation==='block-undispatched'&&!result.error){t.inFlight=false;t.status='blocked_undispatched';}
   else if(r.operation==='advance'&&native.boundary==='finished'&&native.summary?.all_components_delivered){if(!t.binding&&!t.candidateId)t.status='delivered';}
   else if(r.operation==='advance'&&native.summary?.budget_exhausted)t.status='budget_exhausted';
   else if(r.operation==='advance'&&native.boundary==='retry_review')t.status='needs_targeted_review';
   else if(r.operation==='advance'&&native.boundary==='paused')t.status='paused';
   else if(r.operation==='advance'&&native.boundary==='finished'&&!t.binding)t.status=native.summary?.all_components_delivered?'delivered':'ended_with_missing';
   if(result.error)t.status='reconcile';
   const reviewRecovery=t.reviewOnlyRecovery;
   if(reviewRecovery&&!result.error&&['commit-reviewed','reject-reviewed'].includes(r.operation)&&args.attempt_id===reviewRecovery.attemptId&&args.phase===reviewRecovery.phase&&(args.candidate_sha256??args.review_note?.identity_review?.candidate_sha256)===reviewRecovery.candidateSha256){
    const at=new Date().toISOString();
    record.reconciledUnknown={...copy(reviewRecovery),reasonCode:record.reasonCode,error:record.error,reviewOperationId:r.operationId,reconciledAt:at};
    record.recoveryRestriction={...record.recoveryRestriction,releasedAt:at,reviewOperationId:r.operationId};
    unknownReconciled={attemptId:reviewRecovery.attemptId,reviewOperationId:r.operationId};
    delete t.reviewOnlyRecovery;
   }
  }
  const rawResultSha256=r.operation==='accept-return'&&!result.error?hash(await readFile(args.result_json_path)):null;
  t=refresh();const application={status:t.status,taskId:t.id,dispatchGranted:!!(result.result?.prepared),authority:result,...(result.result?.prepared?{work:copy(t.attempt)}:{}),...(unknownReconciled?{unknownReconciled}:{})};
  t.events.push({operationId:r.operationId,input:copy(r),application:copy(application),...(rawResultSha256?{rawResultSha256}:{}),at:new Date().toISOString()});
  service.current(t.projectId).revision++;await service.save(t.projectId);
  if(r.operation==='resume'&&!result.error&&args.recovery_operation_id!==undefined)await recoverUnlocked(t.projectId,{requestId:t.requestId});
  return application;
 })));}
 async function completeUnlocked(record,event){
  let t=taskOf(record.context.projectId,record.requestId);
  assertTaskExecution(service,record.context.projectId,t.id);
  const scope=assemblyScopeOf(t);
  assertBatchResultAuthorization(service,service.current(t.projectId),service.current(t.projectId).sceneAssembly?.batches.find(b=>b.id===scope?.batchId),scope?.authorization);
  const projectId=t.projectId,requestId=t.requestId,taskId=t.id;
  const refresh=()=>{const current=taskOf(projectId,requestId);if(current.id!==taskId)reject('完成回写的任务已变化，请核对原记录');return current;};
  if(event.result?.taskId!==taskId)reject('完成回写不属于当前组件任务');
  const existingVersions=service.current(projectId).versions.filter(v=>v.generation?.taskId===taskId&&v.generation.requestId===requestId&&v.generation.supplementalRevisionId===event.supplementalRevisionId);
  if(existingVersions.length>1)reject('原任务存在多个交付版本，需逐件核对');
  const existingVersion=existingVersions[0];
  if(existingVersion)await checkedFile(join(service.directory(projectId),existingVersion.originalFile),existingVersion.sha256);
  const savedCandidate=service.current(projectId).instanceEditing?.candidates.find(c=>c.requestId===requestId&&c.kind==='component-generation');if(savedCandidate)t.candidateId=savedCandidate.id;
  if(t.candidateId){await service.save(projectId);t=refresh();const candidate=service.instanceCandidates(projectId,{pageId:t.pageId,instanceId:t.instance.id}).candidates.find(c=>c.id===t.candidateId);return {status:candidate.conflict?'conflict':'candidate',candidateId:t.candidateId,candidate,project:copy(service.current(projectId))};}
  if(t.binding)return {status:'applied',binding:copy(t.binding),project:copy(service.current(projectId))};
  if(existingVersion&&!t.instance){
   const instance=service.current(projectId).pages.find(p=>p.id===t.pageId)?.instances.find(i=>i.versionId===existingVersion.id&&i.componentId===existingVersion.componentId);
   const paused=service.current(projectId).sceneAssembly?.batches.find(b=>b.id===assemblyScopeOf(t)?.batchId)?.enabled===false;
   if(!instance&&(!t.deferredApplication||paused))return {status:'delivered',message:'原合格版本已保存，当前画布绑定保留用户编辑结果',project:copy(service.current(projectId))};
   if(instance){t.binding={componentId:existingVersion.componentId,versionId:existingVersion.id,instanceId:instance.id};if(!event.supplementalRevisionId)t.status='applied';await service.save(projectId);
    return {status:'applied',binding:copy(t.binding),project:copy(service.current(projectId))};}
  }
  const delivery=await invoke(t,'delivery',randomUUID());
  if(existingVersion&&(existingVersion.sha256!==delivery.sha256||existingVersion.generation.contractSha256!==t.contractSha256||existingVersion.generation.attemptId!==t.attempt?.attempt_id))reject('原交付版本与当前权威不符');
  const bytes=await checkedFile(delivery.path,delivery.sha256),size=pngSize(bytes),versionId=existingVersion?.id??randomUUID();
  if(!existingVersion){await mkdir(join(service.directory(projectId),'assets'),{recursive:true});await writeFile(join(service.directory(projectId),'assets',`${versionId}.png`),bytes,{flag:'wx'});}
  // 文件I/O期间可发生撤销或重开；只向当前工程及当前任务登记交付。
  t=refresh();const p=service.current(projectId),page=p.pages.find(page=>page.id===t.pageId);
  const lineageTaskIds=new Set(),currentScope=assemblyScopeOf(t,lineageTaskIds),currentBatch=p.sceneAssembly?.batches.find(b=>b.id===currentScope?.batchId);
  const currentBinding=assertBatchResultAuthorization(service,p,currentBatch,currentScope?.authorization);
  if(!page&&!t.instance)reject('目标页面已变化，合格原交付保留');
  const componentId=t.instance?.componentId??existingVersion?.componentId??randomUUID(),instanceId=t.instance?.id??randomUUID();
  if(!p.components.some(c=>c.id===componentId))p.components.push({id:componentId,name:t.row.name});
  if(!existingVersion)p.versions.push({id:versionId,componentId,styleVersionId:componentStyleId(p,t.pageId),createdAt:new Date().toISOString(),mime:'image/png',...size,imageInfo:copy(delivery.info),originalFile:`assets/${versionId}.png`,sha256:delivery.sha256,generation:{taskId:t.id,requestId:t.requestId,interfaceId:t.interfaceId,interfaceVersionId:t.interfaceVersionId,analysisRequestId:t.analysisRequestId,componentId:t.componentId,listVersion:t.listVersion,listDigest:t.listDigest,approvalId:t.approval.id,contractSha256:t.contractSha256,authorityDirectory:join(rootOf(t),'workflow'),attemptId:t.attempt?.attempt_id,originalResult:t.attempt?.rawResultPath,...(event.supplementalRevisionId?{supplementalRevisionId:event.supplementalRevisionId,productionMethod:'raw_reuse'}:{}),completionSource:copy(event.source)}});
  if(state(projectId).tasks.some(task=>lineageTaskIds.has(task.id)&&directionReplacementFor(p,task))){t.deliveredVersionId=versionId;t.deferredApplication=false;t.status='delivered';p.revision++;await service.save(projectId);return {status:'delivered',versionId,message:'原方向合格素材已保存到原请求与版本；当前画布与新方向继续保留。',project:copy(p)};}
  if(!currentBinding){t.deliveredVersionId=versionId;t.status='delivered';p.revision++;await service.save(projectId);return {status:'delivered',versionId,message:'工程主聊天已接续；原合格素材、批准和执行归属已保存，可查看与编辑，当前画布保持。',project:copy(p)};}
  if(!t.instance&&currentBatch?.enabled===false){t.deferredApplication=true;t.deliveredVersionId=versionId;t.status='delivered';p.revision++;await service.save(projectId);return {status:'delivered',versionId,message:'本批已暂停，原合格素材与观察保留；恢复本批后再应用原结果',project:copy(p)};}
  if(!t.instance&&(!belongsToCurrentVersion(p,t.pageId,{interfaceVersionId:t.interfaceVersionId??basisVersionId(p,{visualBasis:{referenceId:t.source.id}})})||pageDraft(p,t.pageId)?.digest!==t.listDigest)){t.deliveredVersionId=versionId;if(!event.supplementalRevisionId)t.status='delivered';p.revision++;await service.save(projectId);return {status:'delivered',versionId,message:'合格素材已保存到原界面版本与清单；当前版本画布保留用户编辑。',project:copy(p)};}
  if(t.instance){
   const candidate=await service.stageCandidate(projectId,{requestId:t.requestId,pageId:t.pageId,instanceId:t.instance.id,targetVersion:t.targetVersion,targetSnapshot:t.instance,...(t.detailTarget?{detailTarget:copy(t.detailTarget)}:{}),versionId,requirements:t.instructions,kind:'component-generation',source:{taskId:t.id,review:'原skill合格交付',completionSource:copy(event.source??null)}});
   t=refresh();t.candidateId=candidate.id;if(!event.supplementalRevisionId)t.status=candidate.status;await service.save(projectId);return {status:candidate.status,message:candidate.message,candidateId:candidate.id,candidate,project:copy(service.current(projectId))};
  }
  service.history.record(p);page.instances.push({id:instanceId,type:'image',name:t.row.name,componentId,versionId,x:0,y:0,...size,rotation:0});
  t.assemblyInitialTarget={instance:copy(page.instances.at(-1)),targetVersion:service.targetVersion(projectId,page.instances.at(-1))};
  t.binding={componentId,versionId,instanceId};if(t.deferredApplication)t.deferredApplication=false;if(!event.supplementalRevisionId)t.status='applied';p.revision++;await service.save(projectId);
  return {status:'applied',binding:copy(t.binding),project:copy(service.current(projectId))};
 }
 const complete=(record,event)=>exclusive('all-generation',async()=>{
  const result=await completeUnlocked(record,event),id=record.context.projectId,t=taskOf(id,record.requestId),p=service.current(id);
  if(t.predecessor){
   const version=p.versions.find(v=>v.generation?.taskId===t.id&&v.generation.requestId===t.requestId);
   if(!version)reject('后继合格版本尚未保存，先核对同一交付');
   version.generation.predecessor=copy(t.predecessor);
   const supplements=state(id).supplementations??=[];
   const prior=supplements.find(s=>s.successorTaskId===t.id);
   if(prior&&prior.versionId!==version.id)reject('后继补缺关联已有不同版本，保留原交付并核对');
   if(!prior)supplements.push({id:randomUUID(),predecessorTaskId:t.predecessor.rootTaskId??t.predecessor.taskId,...(t.predecessor.rootTaskId?{intermediateTaskId:t.predecessor.taskId}:{}),...(t.predecessor.lineageTaskIds?{lineageTaskIds:copy(t.predecessor.lineageTaskIds)}:{}),successorTaskId:t.id,successorRequestId:t.requestId,pageId:t.pageId,interfaceVersionId:t.interfaceVersionId,listDigest:t.listDigest,componentId:t.componentId,versionId:version.id,sourceComponentId:version.componentId,sha256:version.sha256,createdAt:new Date().toISOString()});
   state(id).supplementations=supplements;await service.save(id);
  }
  await captureProductionCorrection(service,id,record.context.id);return {...result,project:copy(service.current(id))};
 });
 const resumePreservedDelivery=(id,batchId)=>exclusive('all-generation',async()=>{
  const p=service.current(id),batch=p.sceneAssembly?.batches.find(b=>b.id===batchId),resumed=[];if(!batch?.enabled)return resumed;
  assertBatchAuthorization(service,p,batch);
  for(const task of (p.componentGeneration?.tasks??[]).filter(t=>t.deferredApplication&&assemblyScopeOf(t)?.batchId===batch.id)){
   if(task.requestStatus!=='completed'||task.request?.status!=='completed'||task.request.result?.taskId!==task.id)reject('原合格交付的完成记录仍待保存，请核对同一返回后恢复');
   const result=await completeUnlocked(task.request,{result:copy(task.request.result),source:copy(task.request.source)});
   if(result.status==='applied')resumed.push({taskId:task.id,observation:copy(task.request.result.assemblyObservation??null)});
  }
  return resumed;
 });
 const hooks={prepareRequest:input=>exclusive('all-generation',()=>prepare(input)),resumePreparedRequest:(record,input)=>continuations(input.context?.continuationKind).resumePrepared(record,input),progressRequest:progress,terminalProgressRequest:(record,event)=>progress(record,event,{preserveOnly:true}),completeRequest:complete,async onRecordChange(record){
  const {context}=record,p=service.current(context.projectId),tasks=state(p.id).tasks;let t=tasks.find(t=>t?.requestId===record.requestId);
  assertTaskExecution(service,p.id,t?.id??context.id);
  if(!t){t=copy(context);tasks.push(t);}t.requestStatus=record.status;t.error=record.error;t.response=record.response;t.request=copy(record);
  if(record.execution?.claimWait&&!t.scheduling){
   const {queuedAt,reason}=record.execution.claimWait;
   t.scheduling={state:'waiting',queuedAt,queueReason:reason};
  }
  // 桥认证已保存后、实际投递前关闭准备接续窗口；缺失桥镜像不能证明尚未派发。
  if(t.preparation)t.preparation.state='registered';
  await service.save(p.id);
 },saveRequest:store.save,restoreRequest:store.restore,async lookupRequest(id){return (await store.restore(id))?.record??[...service.projects.values()].flatMap(p=>p.componentGeneration?.tasks??[]).find(t=>t?.requestId===id)?.request;}};
 const successors=createFallbackSuccessor(service,{state,rootOf,runtime,adapter,exclusive,consecutiveTimeouts});
 const solidSingles=createAlphaSingle(service,{state,rootOf,runtime,adapter,exclusive,consecutiveTimeouts},{rootSolid:true});
 const singles=createAlphaSingle(service,{state,rootOf,runtime,adapter,exclusive,consecutiveTimeouts});
 const continuations=kind=>kind==='alpha-solid-single'?solidSingles:kind==='alpha-single'?singles:kind==='alpha-intermediate'?intermediates:successors;
 const intermediates=createAlphaIntermediate(service,{state,rootOf,runtime,adapter,exclusive,consecutiveTimeouts});
 return {hooks,state,successors,intermediates,singles,solidSingles,proposeRevision,approveRevision,recover,recoverAll,coordinationRecord,candidateImage,wakeQueue,resumePreservedDelivery,...createCandidateReuse(service,{state,taskOf,rootOf,invoke,exclusive,complete:completeUnlocked})};
}
