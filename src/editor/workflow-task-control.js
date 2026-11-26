import {isDeepStrictEqual} from 'node:util';
import {cancelledBatchVisualApproval,directionReplacementFor,stoppedProductionApprovalMessage,visualApprovalStopped} from './page-state.js';
import {executionStopped} from './unstarted-batch-retirement.js';

export const analysisStage='dialogue-analysis';
export const earlierAnalysisWait='等待同一界面的较早订阅分析结束。';
const idPattern=/^[\w-]{1,100}$/;
const records=project=>project.projectDialogue?.controls??[];
const projectAdmissions=new WeakMap();
const liveProduction=new WeakMap();
const liveAnalysis=new WeakMap();

export function registerAnalysisLiveness(service,isLive){
 liveAnalysis.set(service,isLive);
}

export function analysisSchedulingState(service,project,task){
 // 同页调度以本次服务持有的队列和执行为准，原持久状态用于恢复。
 if(task.context.projectId!==project.id||!liveAnalysis.get(service)?.(project.id,task))return null;
 if(task.status==='running')return 'running';
 const control=taskControlFor(project,analysisStage,task.id);
 return task.status==='queued'&&!['stopped','replaced'].includes(control?.state)?'queued':null;
}

const productionKey=(stage,record)=>`${stage}:${record.context.projectId}:${record.requestId}`;
export function rememberProductionExecution(service,stage,record){
 if(!record?.context?.projectId)return;
 let live=liveProduction.get(service);
 if(!live)liveProduction.set(service,live=new Map());
 const key=productionKey(stage,record);
 if(!live.has(key))live.set(key,false);
}

export function rememberProductionReservation(service,stage,record){
 const live=liveProduction.get(service),key=productionKey(stage,record);
 if(live?.has(key))live.set(key,true);
}

export function productionIsLive(service,stage,record){
 return !!record?.context?.projectId&&!!liveProduction.get(service)?.has(productionKey(stage,record));
}
export function productionRestartRequired(service,stage,record){
 return !!record?.context?.dialogueProductionIntentId&&!productionIsLive(service,stage,record);
}

export function productionNotClaimed(record){
 return record?.status==='queued'&&!record.pendingReturn&&!record.persistenceError&&
  !record.execution?.reservedAt&&!record.execution?.startedAt&&!record.execution?.executorId;
}

export async function withWorkflowAdmission(service,id,action){
 let locks=projectAdmissions.get(service);
 if(!locks)projectAdmissions.set(service,locks=new Map());
 const operation=Promise.resolve(locks.get(id)).catch(()=>{}).then(action);
 locks.set(id,operation);
 try{return await operation;}finally{if(locks.get(id)===operation)locks.delete(id);}
}

export function taskControlFor(project,stage,requestId){
 return records(project).findLast(control=>control.stage===stage&&control.requestId===requestId)??null;
}

export function taskControlInput(service,body){
 const {stage,requestId,action,operationId,requirements}=body??{};
 if(![analysisStage,'visual','component'].includes(stage)||typeof requestId!=='string'||!idPattern.test(requestId)||
    typeof operationId!=='string'||!idPattern.test(operationId)||!['pause','stop','resume','replace'].includes(action)||
    action==='replace'&&(typeof requirements!=='string'||!requirements.trim()||requirements.length>4000))
  throw service.editError('请选择原任务和明确的执行控制。');
 return {stage,requestId,action,operationId,...(action==='replace'?{requirements:requirements.trim()}:{})};
}

export async function saveTaskControl(service,id,input,allow,now=Date.now,taskContinuation){
 const project=service.current(id),history=records(project);
 const prior=history.find(control=>control.operationId===input.operationId);
 if(prior){
  if(!isDeepStrictEqual(prior.input,input))throw service.editError('此操作标识已用于其他任务控制。',409);
  return taskControlFor(project,input.stage,input.requestId);
 }
 await allow(project);
 const control={...input,input,state:{pause:'paused',stop:'stopped',replace:'replaced',resume:'active'}[input.action],
  createdAt:new Date(now()).toISOString()};
 await service.save(id,{projectDialogue:{...project.projectDialogue,controls:[...history,control]},taskContinuation});
 return control;
}

export function analysisControlActions(task,control,{canResume=false,interrupted=false,historical=false}={}){
 if(historical||['stopped','replaced'].includes(control?.state)||!['queued','running'].includes(task.status))return [];
 if(control?.state==='paused')return [...(canResume?['resume']:[]),'stop','replace'];
 return [...(canResume&&interrupted?['resume']:[]),'pause','stop','replace'];
}

export function overlapsTarget(project,left,right){
 const ids=value=>new Set([value.pageId,...(value.pageIds??[])].filter(Boolean));
 const l=ids(left),r=ids(right);
 if([...l].some(id=>r.has(id)))return true;
 const sharedTarget=(pages,binding)=>project.pages.some(page=>!page.visualDetailBranch&&pages.has(page.id)&&binding.pageIds.includes(page.id));
 return (project.conversationBindings?.interfaces??[]).some(binding=>sharedTarget(l,binding)&&sharedTarget(r,binding));
}

export function analysisTarget(task){
 const scope=task.suite?.scope;
 return scope?{scopeDigest:scope.digest,pageIds:scope.pages.map(page=>page.id)}:task.context;
}

const terminalStatus=['completed','failed','closed'];
const componentDispatchStates=['queued','prepared','stage_done','rejected_content'];

export function productionRecords(project){
 const visual=(project.visualDrafts?.attempts??[]).map(attempt=>{
  const record=project.visualDrafts.requests?.find(item=>item.requestId===attempt.requestId);
  return {stage:'visual',requestId:attempt.requestId,pageId:attempt.context?.pageId,approvalId:attempt.approvalId,
   record,attempt,createdAt:record?.context?.dialogueProductionQueuedAt??record?.createdAt??attempt.createdAt,
   startedAt:attempt.startedAt??null,endedAt:attempt.completedAt??(attempt.status==='failed'?record?.updatedAt??null:null),
   inFlight:!!attempt.dispatchedAt&&!attempt.completedAt&&attempt.status!=='failed',terminal:!!attempt.completedAt||['failed','result-rejected'].includes(attempt.status)};
 });
 const components=(project.componentGeneration?.tasks??[]).map(task=>{
  const record=task.request;
  return {stage:'component',requestId:task.requestId,pageId:task.pageId,componentId:task.componentId,approvalId:task.approval?.id,record,task,
   createdAt:record?.context?.dialogueProductionQueuedAt??record?.createdAt??task.createdAt,startedAt:task.scheduling?.startedAt??null,
   endedAt:terminalStatus.includes(record?.status)?record.updatedAt??null:null,
   inFlight:!!task.inFlight,terminal:terminalStatus.includes(record?.status)||['delivered','ended_with_missing','budget_exhausted','blocked_undispatched'].includes(task.status)};
 });
 return [...visual,...components].filter(item=>item.requestId&&!project.portableRecovery?.requestIds?.includes(item.requestId));
}

export function productionControl(project,entry){
 const replaced=directionReplacementFor(project,entry);
 return replaced?{state:'replaced',action:'replace',operationId:replaced.operationId,requirements:replaced.requirements,createdAt:replaced.createdAt}:
  taskControlFor(project,entry.stage,entry.requestId);
}

export function productionControlStopsDispatch(project,stage,requestId){
 return ['paused','stopped','replaced'].includes(taskControlFor(project,stage,requestId)?.state);
}

export function assertNewProductionApproval(service,project,stage,requestId,approvalId,{componentId,autoRepairOf}={}){
 const stopped=stage==='visual'?visualApprovalStopped(project,approvalId,requestId,autoRepairOf):productionRecords(project).some(entry=>
  entry.stage===stage&&entry.requestId!==requestId&&entry.approvalId===approvalId&&entry.componentId===componentId&&
  taskControlFor(project,stage,entry.requestId)?.state==='stopped');
 if(stopped)throw service.editError(stoppedProductionApprovalMessage,409);
}

export function linkedProduction(entry,drafts){
 return !!entry.record?.context?.dialogueProductionIntentId||drafts.some(draft=>draft.productionHandoff&&
  draft.requestRefs?.some(ref=>ref.namespace===entry.stage&&ref.requestId===entry.requestId));
}

export function productionControlActions(project,entry){
 const control=productionControl(project,entry);
 if(entry.terminal||executionStopped(project,'request',entry.requestId)||['stopped','replaced'].includes(control?.state))return [];
 if(control?.state==='paused')return [...(!entry.inFlight?['resume']:[]),'stop','replace'];
 return ['pause','stop','replace'];
}

function validProductionQueue(service,project,entry) {
 return !entry.terminal&&!executionStopped(project,'request',entry.requestId)&&
  !(entry.stage==='visual'&&cancelledBatchVisualApproval(project,entry.approvalId))&&
  (!entry.task||!entry.task.paused&&componentDispatchStates.includes(entry.task.status))&&
  !project.sceneAssembly?.batches.some(batch=>batch.id===entry.task?.assemblyScope?.batchId&&batch.enabled===false)&&
  !['paused','stopped','replaced'].includes(productionControl(project,entry)?.state)&&
  ['submitting','queued','running'].includes(entry.record?.status)&&!entry.record?.pendingReturn&&!entry.record?.persistenceError&&
  productionIsLive(service,entry.stage,entry.record);
}

function productionHasExecution(service,entry){
 // 领取在工程镜像写回前已获得执行权，同一调度锁的后继任务也要看到它。
 const reserved=liveProduction.get(service)?.get(productionKey(entry.stage,entry.record));
 const execution=entry.record.execution;
 return reserved===true||!!(execution?.reservedAt||execution?.startedAt||entry.startedAt);
}

export function productionBlocksAnalysis(service,project,task){
 return productionRecords(project).some(entry=>{
  const dependent=task.productionReview?.tasks?.some(item=>item.requestId===entry.requestId);
  if(!dependent&&!overlapsTarget(project,analysisTarget(task),entry))return false;
  if(entry.inFlight)return true;
  if(!validProductionQueue(service,project,entry))return false;
  return dependent||productionHasExecution(service,entry)||entry.createdAt<=task.createdAt;
 });
}

const earlierProductionWait='等待同一界面的较早制作结束。';

export function productionWaitReason(service,project,entry){
 const tasks=project.projectDialogue?.tasks??[];
 // 原执行权恢复后，排队分析等原制作收尾，已派发的分析先收尾。
 const ownsExecution=validProductionQueue(service,project,entry)&&productionHasExecution(service,entry);
 if(tasks.some(task=>{
  const state=analysisSchedulingState(service,project,task);
  return (state==='running'||!ownsExecution&&state==='queued'&&task.createdAt<entry.createdAt)&&overlapsTarget(project,analysisTarget(task),entry);
 }))return earlierAnalysisWait;
 const intentId=entry.record?.context?.dialogueProductionIntentId;
 if(!intentId)return null;
 const earlier=productionRecords(project).some(other=>{
  const originalIntentId=other.record?.context?.dialogueProductionIntentId;
  if(other.requestId===entry.requestId||originalIntentId===intentId||!overlapsTarget(project,entry,other))return false;
  if(other.inFlight)return true;
  return !!originalIntentId&&validProductionQueue(service,project,other)&&
   (other.createdAt<entry.createdAt||other.createdAt===entry.createdAt&&other.requestId<entry.requestId);
 });
 return earlier?earlierProductionWait:null;
}

export function assertProductionDispatch(service,stage,record,{wait=true}={}){
 const project=service.current(record.context.projectId),entry=productionRecords(project).find(item=>item.stage===stage&&item.requestId===record.requestId);
 if(stage==='visual'&&cancelledBatchVisualApproval(project,record.context.approvalId||entry?.approvalId))
  throw service.editError('批量任务已取消，原调用与账本继续保留。',409);
 if(!entry)return;
 const control=productionControl(project,entry);
 if(['paused','stopped','replaced'].includes(control?.state))
  throw service.editError(control.state==='paused'?'原任务已暂停，保留原调用并等待明确继续。':'原执行安排已结束，原调用与账本继续保留。',409);
 if(productionRestartRequired(service,stage,record))
  throw service.editError('服务已重开，请先在工程对话或任务中心继续并核对原制作。',409);
 const reason=wait&&productionWaitReason(service,project,{...entry,record});
 if(reason)throw service.editError(reason,409);
}
