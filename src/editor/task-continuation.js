import {createHash,randomUUID} from 'node:crypto';
import {ProjectError} from './project-service.js';
import {assertRequestExecution} from './portable-project.js';
import {productionControlStopsDispatch,productionNotClaimed,productionRecords,productionRestartRequired,productionWaitReason,rememberProductionExecution,saveTaskControl,taskControlFor,withWorkflowAdmission} from './workflow-task-control.js';

const copy=value=>structuredClone(value),sha=value=>createHash('sha256').update(JSON.stringify(value)??'null').digest('hex');
const fail=message=>{throw new ProjectError(message,409);};

// 继续只核对原契约；不转移 owner、不解锁、不恢复暂停、不产生图片许可。
export function createTaskContinuation({service,generation,visual,verifyProductionConnection,bridges,verifyTaskRecovery,getConnectionGeneration,now=()=>Date.now()}){
 const transactions=new Map();
 const records=id=>(service.current(id).taskContinuation??={requests:{}}).requests;
 const locate=(id,stage,requestId)=>{
  const p=service.current(id),items={component:p.componentGeneration?.tasks,visual:p.visualDrafts?.requests,analysis:p.referencePlanning?.requests};
  const task=items[stage]?.find(t=>t.requestId===requestId);if(!task||!bridges[stage])fail('原请求不属于当前工程与阶段');
  assertRequestExecution(service,id,requestId);return task;
 };
 function original(id,task,record){
  const image=service.current(id).componentImageCoordination?.images.find(i=>i.id===task.imageCoordinationId),e=record.execution;
  return {projectId:id,requestId:task.requestId,taskId:task.id??record.context?.id??null,targetThreadId:record.targetThreadId,executorId:image?.owner?.executorId??e?.executorId??null,runId:image?.owner?.runId??e?.runId??null,imageCoordinationId:image?.id??null,ownerState:image?.owner?.state??null,attemptId:task.attempt?.attempt_id??null,approvalId:task.approval?.id??record.context?.approvalId??null,approvalSha256:sha(task.approval??null),interfaceVersionId:task.interfaceVersionId??null,listDigest:task.listDigest??null,listingSha256:task.listingSha256??null,sourceSha256:task.source?.sha256??null,maxCalls:task.maxCalls??null,stopCondition:task.stopCondition??null,contractSha256:task.contractSha256??null,bindingGeneration:record.conversation?.bindingGeneration??null,workflow:copy(task.workflow??record.context?.workflow??null),expectedHost:record.conversation?.hostId??null,expectedProject:record.conversation?.codexProjectId??null};
 }
 const locallyPaused=(id,task)=>task.paused===true||
  service.current(id).sceneAssembly?.batches.some(b=>b.id===task.assemblyScope?.batchId&&b.enabled===false);
 const paused=(id,task,stage='component')=>locallyPaused(id,task)||taskControlFor(service.current(id),stage,task.requestId)?.state==='paused';
 const matchingPause=(id,task,resume)=>{
  const control=taskControlFor(service.current(id),'component',task.requestId);
  return !locallyPaused(id,task)&&control?.state==='paused'&&control.operationId===resume?.pauseOperationId;
 };
 const controlChanged=(id,task,value)=>value.resume? !matchingPause(id,task,value.resume):paused(id,task);
 const frozenMatches=(task,record)=>['id','projectId','requestId','pageId','interfaceVersionId','listDigest','listingSha256','source','references','approval','maxCalls','stopCondition','workflow','row','approvedRows','ordinaryTexts','assemblyScope','instance','targetEpoch','targetVersion'].every(key=>!Object.hasOwn(record.context??{},key)||sha(record.context[key])===sha(task[key]));
 const componentUnclaimed=(task,record)=>productionNotClaimed(record)&&task.status==='queued'&&!task.inFlight&&!task.initialized&&!task.attempt&&
  !task.events?.length&&!task.operations?.length&&frozenMatches(task,record);
 async function checkPausedComponentQueue(id,record){
  const requestId=record.requestId,task=locate(id,'component',requestId);
  if(!componentUnclaimed(task,record))fail('原组件制作的领取或执行状态待核对，原暂停决定已保留。');
  const recovery=await generation.recover(id,{requestId});
  if(recovery.authentication!=='original_callback'||recovery.issues.length||!(recovery.remainingCalls>0)||!componentUnclaimed(locate(id,'component',requestId),record))
   fail('原组件、批准或剩余额度待核对，原暂停决定已保留。');
  await verifyProductionConnection(record,'component');
 }
 async function save(id,key,value){records(id)[key]=value;await service.save(id);return {continuation:copy(value),dispatchGranted:false};}
 async function renewVerification(id,key,value,connectionGeneration){
  const createdAt=now(),challenge={operationId:value.operationId,createdAt,expiresAt:createdAt+30*60*1000,connectionGeneration,original:copy(value.original),...(value.resume?{pauseOperationId:value.resume.pauseOperationId}:{})};challenge.digest=sha(challenge);
  const previous=value.challenge;
  return {...await save(id,key,{...value,challenge,verificationRound:(value.verificationRound??1)+1,verificationHistory:[...(value.verificationHistory??[]),{digest:previous.digest,createdAt:previous.createdAt,expiresAt:previous.expiresAt,connectionGeneration:previous.connectionGeneration}],status:'awaiting_owner_check',message:'原核验窗口已更新，等待原主聊天重新核对同一执行者与原调用。',checkedAt:new Date(createdAt).toISOString()}),reverificationRequired:true,resumeGranted:false};
 }
 async function begin(id,{stage='component',requestId},origin,resume){
  const key=stage+':'+requestId,lock=id+':'+key;if(transactions.has(lock))return transactions.get(lock);
  const operation=(async()=>{
   let task=locate(id,stage,requestId),record=await bridges[stage].inspectRequest(requestId)??task.request??task;
   if(record.context?.projectId&&record.context.projectId!==id)fail('原请求不属于当前工程与阶段');
   const prior=records(id)[key];let snapshot=original(id,task,record);const base={...prior,stage,requestId,original:snapshot,checkedAt:new Date(now()).toISOString()};
   if(resume)base.resume=resume;else delete base.resume;
   if(record.pendingReturn||record.persistenceError){
    await bridges[stage].retryReturn(requestId);
    return save(id,key,{...base,status:'return_preserved',message:'同一原返回已恢复保存；已有素材和原审核继续沿原版本处理。'});
   }
   if(resume&&!matchingPause(id,task,resume))fail('原暂停决定已变化，请刷新后核对。');
   if(!resume&&paused(id,task,stage))return save(id,key,{...base,status:'paused',message:'原范围已明确暂停，原批准与素材已保留。'});
   if(['completed','failed','closed'].includes(record.status))return save(id,key,{...base,status:'ended',message:'原请求已有确定结果，保留原素材、预算与执行记录。'});
   const restart=productionRestartRequired(service,stage,record);
   if(stage==='visual'&&restart&&productionNotClaimed(record)){
    return withWorkflowAdmission(service,id,async()=>{
     const project=service.current(id),entry=productionRecords(project).find(item=>item.stage===stage&&item.requestId===requestId);
     if(!entry||productionControlStopsDispatch(project,stage,requestId))fail('原制作已暂停或结束，原批准与素材已保留。');
     const reason=productionWaitReason(service,project,entry);if(reason)fail(reason);
     await verifyProductionConnection(record,stage);
     await visual.checkOriginalQueue(record);
     const result=await save(id,key,{...base,status:'waiting_original',message:'已核对原批准、输入和未领取许可，等待原制作聊天领取同一次许可。'});
     rememberProductionExecution(service,stage,record);
     return result;
    });
   }
   if(stage!=='component')return save(id,key,{...base,status:record.status==='unknown'||record.restored?'blocked':'waiting_original',message:record.status==='unknown'||record.restored?'原请求或调用结果未知，请在原主聊天核对；不会重新派发。':'原请求仍等待原主聊天处理；关闭或切换视图不改变执行状态。'});
   if(!frozenMatches(task,record))return save(id,key,{...base,status:'blocked',message:'原请求与任务的冻结输入、工作流或批准索引不一致，保留原 owner 和原契约。'});
   // 原 owner 尚未结束时，原请求、图锁与 runId 必须一致；不可凭当前主聊天在线接管。
   if(snapshot.executorId){
    if(resume)await verifyProductionConnection(record,stage);
    const e=record.execution;
    if(!e||e.executorId!==snapshot.executorId||e.runId!==snapshot.runId||e.imageCoordinationId!==snapshot.imageCoordinationId||e.coordinatorThreadId!==snapshot.targetThreadId)return save(id,key,{...base,status:'blocked',message:'原请求执行者与图片级 owner/runId 不一致，保留原锁并核对。'});
    if(snapshot.ownerState!=='held')return save(id,key,{...base,status:'blocked',message:'原图片级 owner 已释放或状态不支持恢复，保留原素材与账本。'});
    if(typeof verifyTaskRecovery!=='function')return save(id,key,{...base,status:'blocked',message:'当前宿主不支持原生执行者恢复核验，保留原 owner、素材与独立编辑。'});
   }
   const recovery=await generation.recover(id,{requestId});task=locate(id,stage,requestId);
   snapshot=original(id,task,record);base.original=snapshot;
   if(productionControlStopsDispatch(service.current(id),stage,requestId)&&!recovery.candidateRecovery&&!matchingPause(id,task,resume))
    return save(id,key,{...base,status:'stopped',message:'原制作的执行安排已结束，原账本和素材已保留。'});
   if(!snapshot.executorId){
    if(restart&&componentUnclaimed(task,record)&&
      recovery.authentication==='original_callback'&&recovery.canContinue&&recovery.issues.length===0){
     await verifyProductionConnection(record,stage);
     if(productionControlStopsDispatch(service.current(id),stage,requestId))fail('原制作已暂停或结束，原批准与素材已保留。');
     const result=await save(id,key,{...base,status:'waiting_original',message:'已核对原任务、批准与未领取许可，等待原制作聊天处理。'});
     rememberProductionExecution(service,stage,record);
     return result;
    }
    return save(id,key,{...base,status:'waiting_original',message:record.status==='unknown'||record.restored?'原请求已中断，尚无可核对的原执行者；原领取与调用保持待核对，不创建替代执行者。':'原请求已保存，等待原主聊天唯一领取；关闭或切换视图不会撤回请求。',issues:recovery.issues});
   }
   if(recovery.authentication!=='original_callback')return save(id,key,{...base,status:'blocked',message:'原请求的私有认证记录缺失或待核对；保留原 owner 与账本，不自动创建新的回写凭据。',issues:recovery.issues});
   if(prior?.ownerContinuationGrantedAt&&!restart)return {continuation:copy(prior),dispatchGranted:false};
   if(prior?.operationId&&!prior.ownerContinuationGrantedAt&&sha(prior.original)===sha(snapshot)&&prior.resume?.pauseOperationId===resume?.pauseOperationId){
    const connectionGeneration=await getConnectionGeneration();
    if(now()>prior.challenge.expiresAt||connectionGeneration!==prior.challenge.connectionGeneration)return renewVerification(id,key,prior,connectionGeneration);
    return {continuation:copy(prior),dispatchGranted:false};
   }
   if(resume&&!matchingPause(id,task,resume))fail('原暂停决定已变化，请刷新后核对。');
   const createdAt=now(),operationId=randomUUID(),connectionGeneration=await getConnectionGeneration(),challenge={operationId,createdAt,expiresAt:createdAt+30*60*1000,connectionGeneration,original:snapshot,...(resume?{pauseOperationId:resume.pauseOperationId}:{})};
   challenge.digest=sha(challenge);
   const value={...base,operationId,challenge,verificationRound:1,status:'submitting',message:'正在向原主聊天提交零图片核对；尚未证明原执行者可恢复。',issues:recovery.issues};
   delete value.ownerContinuationGrantedAt;
   delete value.ownerTransport;
   await save(id,key,value);
   const evidence='一次继续：先实际核对原执行者、原attempt、返回与图锁；未知不重发，原暂停和原预算保持。';
   try{
    const prepared=await generation.coordinationRecord(id,{requestId,targetThreadId:record.targetThreadId,evidence});
    prepared.coordinationContext={...prepared.coordinationContext,checkpoint:challenge.digest,recoveryProbe:copy(challenge)};
    bridges.component.setOrigin(origin);
    const delivery=await bridges.component.continueCoordination(requestId,{record:prepared,evidence});value.delivery=copy(delivery.coordination);value.status=delivery.coordination?.status==='queued'?'awaiting_owner_check':'blocked';value.message=value.status==='awaiting_owner_check'?'已向原主聊天排队核对原执行者与调用；这不表示模型已经开始或恢复。':'原核对投递结果待确认，保留原请求，重复继续不会重新派发。';
   }
   catch(error){value.status='blocked';value.message='原核对提交受阻：'+error.message;}
   return save(id,key,value);
  })();transactions.set(lock,operation);try{return await operation;}finally{if(transactions.get(lock)===operation)transactions.delete(lock);}
 }
 async function reconcileUnlocked(record,event){
  const id=record.context.projectId,key='component:'+record.requestId,r=event.result,value=records(id)[key];let task=locate(id,'component',record.requestId);
  if(!value?.challenge||r.taskId!==value.original.taskId||r.coordinatorThreadId!==value.original.targetThreadId||r.executorId!==value.original.executorId||r.imageCoordinationId!==value.original.imageCoordinationId||r.runId!==value.original.runId||r.proof?.operationId!==value.operationId||r.proof?.digest!==value.challenge.digest)fail('恢复核对须绑定原请求、attempt、owner、runId 和本次挑战');
  if(sha(original(id,task,record))!==sha(value.original))fail('原执行范围或 owner 已变化；旧恢复回执保持冻结');
  if(value.ownerContinuationGrantedAt)return {continuation:copy(value),status:'execution-reconciled',requestStatus:record.status,dispatchGranted:false,resumeGranted:false};
  if(controlChanged(id,task,value)){await save(id,key,{...value,status:'paused',message:'原范围已明确暂停，核对不会自动恢复执行。'});fail('原范围已暂停，请保留原返回并按原范围处理');}
  const connectionGeneration=await getConnectionGeneration();
  if(now()>value.challenge.expiresAt||connectionGeneration!==value.challenge.connectionGeneration){
   const e=record.execution;
   if(!frozenMatches(task,record)||value.original.ownerState!=='held'||e?.executorId!==value.original.executorId||e.runId!==value.original.runId||e.imageCoordinationId!==value.original.imageCoordinationId||e.coordinatorThreadId!==value.original.targetThreadId)fail('原冻结范围或执行者已变化，保留原核验与原锁');
   const recovery=await generation.recover(id,{requestId:record.requestId});task=locate(id,'component',record.requestId);
   if(recovery.authentication!=='original_callback'||sha(original(id,task,record))!==sha(value.original)||controlChanged(id,task,value)||await getConnectionGeneration()!==connectionGeneration)fail('原认证、范围或连接代次待核对，保留原核验与原锁');
   return {...await renewVerification(id,key,value,connectionGeneration),status:'execution-reverification-required',requestStatus:record.status};
  }
  if(!verifyTaskRecovery)fail('当前宿主尚不支持原生执行者恢复核验，保留原请求与素材');
  const verified=await verifyTaskRecovery({proof:r.proof,challenge:copy(value.challenge)});
  if(verified?.operationId!==value.operationId||verified.digest!==value.challenge.digest||verified.executorId!==value.original.executorId||!['running','completed'].includes(verified.status)||!verified.nativeEvidence){
   const message='原生工具记录未能证明原执行者状态，请保留原锁并核对原聊天';await save(id,key,{...value,status:'blocked',message,checkedAt:new Date(now()).toISOString()});fail(message);
  }
  task=locate(id,'component',record.requestId);
  if(sha(original(id,task,record))!==sha(value.original)||controlChanged(id,task,value)||await getConnectionGeneration()!==value.challenge.connectionGeneration||now()>value.challenge.expiresAt)fail('核对期间原执行范围、暂停、连接代次或有效期变化，旧回执不生效');
  if(value.resume)await verifyProductionConnection(record,'component');
  const recovery=await generation.recover(id,{requestId:record.requestId},value.resume?.pauseOperationId);
  task=locate(id,'component',record.requestId);
  if(sha(original(id,task,record))!==sha(value.original)||controlChanged(id,task,value)||await getConnectionGeneration()!==value.challenge.connectionGeneration||now()>value.challenge.expiresAt)fail('原账本核对期间执行范围或有效期变化，旧恢复回执不生效');
  const candidateRecovery=recovery.candidateRecovery;
  const candidateSafe=!!candidateRecovery;
  const safe=verified.status==='completed'&&!task.inFlight&&(!task.returnBlock||!!task.returnBlock.resolvedAt)&&recovery.authentication==='original_callback'&&(candidateSafe||record.status!=='unknown'&&recovery.issues.length===0&&(recovery.canContinue||task.status==='delivered'));
  if(safe&&candidateSafe&&record.status==='unknown'){
   task.reviewOnlyRecovery={operationId:value.operationId,...copy(candidateRecovery)};
   record.recoveryRestriction={scope:'candidate-review',...copy(task.reviewOnlyRecovery)};
  }
  if(safe&&candidateRecovery?.requiresResume)task.candidateLeaseRecovery={operationId:value.operationId,checkpoint:recovery.checkpoint,...copy(candidateRecovery)};
  const ownerTransport={tool:'collaboration.followup_task'};
  const status=verified.status==='running'?'waiting_original':safe?'owner_checked':'blocked';
  const message=status==='waiting_original'?'原生记录确认原执行者仍在运行，等待同一执行者；关闭视图不暂停工作。':safe?candidateRecovery?.requiresResume?'原候选与完整返回已核对；原锁已过期，等待同一 owner 使用官方恢复后审核。':candidateSafe?'原执行者回合已结束，原候选与完整返回已核对；先由同一 owner 审核，后续仍遵守原批准和唯一许可。':'原执行者本回合已结束，原锁与账本已核对；由主聊天沿同一 owner 接续合法剩余工作。':'原执行者回合已结束，原调用或账本仍待核对；未知调用不重新派发。';
  const result={...value,status,message,checkedAt:new Date(now()).toISOString(),nativeEvidence:copy(verified.nativeEvidence),issues:recovery.issues,remainingCalls:recovery.remainingCalls,nextAction:safe?'followup_original_owner':verified.status==='running'?'wait_original_owner':'verify_original_call',...(safe?{ownerContinuationGrantedAt:new Date(now()).toISOString(),ownerTransport:copy(ownerTransport)}: {})};
  const response=safe&&value.resume&&!candidateSafe?await service.candidateOperation(id,()=>withWorkflowAdmission(service,id,async()=>{
   await saveTaskControl(service,id,value.resume.input,async()=>{
    const current=locate(id,'component',record.requestId);
    if(!matchingPause(id,current,value.resume)||sha(original(id,current,record))!==sha(value.original)||
       current.inFlight||current.returnBlock&&!current.returnBlock.resolvedAt||
       current.recovery?.checkpoint!==recovery.checkpoint||await getConnectionGeneration()!==value.challenge.connectionGeneration||
       now()>value.challenge.expiresAt)fail('原暂停、执行者或范围已变化，请重新核对。');
   },now,{requests:{...records(id),[key]:result}});
   rememberProductionExecution(service,'component',record);
   return {continuation:copy(result),dispatchGranted:false};
  })):await save(id,key,result);
  if(safe&&!value.resume)rememberProductionExecution(service,'component',record);
  return {...response,status:'execution-reconciled',requestStatus:record.status,resumeGranted:safe,...(safe?{ownerContinuation:{...copy(ownerTransport),target:value.original.executorId,original:copy(value.original),imageCallsAuthorized:false,...(candidateSafe?{scope:'candidate-review',...copy(candidateRecovery)}:{}),...(candidateRecovery?.requiresResume?{resumeArguments:{executor_ended:true,evidence:'原生 completed 与当前原候选已核对',recovery_operation_id:value.operationId}}:{}),instructions:(candidateRecovery?.requiresResume?'先由同一原owner沿原callback提交resumeArguments给官方resume，仅恢复本次已核对原候选的锁并完成原审核；保留明确暂停，替换范围的新生成与重试继续停止。':'')+(task.reviewOnlyRecovery?'先审核本次已核对的原候选，inspect不解除未知；仅该候选有效审核可核对对应未知。后续图片仍须原advance唯一直接许可。':'沿同一原请求、原owner/runId和冻结工作流接续；先保全原返回或审核已有候选。未知attempt禁止重发；任何新图片调用仍须原advance唯一直接许可。')}}:{})};
 }
 async function reconcile(record,event){
  const key=record.context.projectId+':component:'+record.requestId,prior=transactions.get(key),operation=Promise.resolve(prior).catch(()=>{}).then(()=>reconcileUnlocked(record,event));transactions.set(key,operation);
  try{return await operation;}finally{if(transactions.get(key)===operation)transactions.delete(key);}
 }
 return {begin,reconcile,checkPausedComponentQueue};
}
