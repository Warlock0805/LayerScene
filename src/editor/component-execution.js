import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {createComponentRequestStore} from './component-request-store.js';
import {createComponentImageCoordination} from './component-image-coordination.js';
import {withHostImageAdmission} from './host-image-capacity.js';
import {assertProductionDispatch,productionRecords,productionWaitReason,rememberProductionReservation,withWorkflowAdmission} from './workflow-task-control.js';

const fail=message=>{throw new ProjectError(message,409);};
const nonempty=value=>typeof value==='string'&&value.trim()&&value.length<=2000;

// 职责聊天协调、临时执行者处理单件；图片容量与许可仍由原组件账本管理。
export function componentExecutionHooks(service,original,{images=createComponentImageCoordination(service)}={}){
 const store=createComponentRequestStore(service),claimedExecutors=new Set();let transaction=Promise.resolve();
 function coordinatorSubmission(record,event){
  if(record.executionContract?.protocol==='component-image-coordination-v1'){
   images.assertOwner(record,event.result,{orderedWrite:event.result?.operation!=='accept-return'});return;
  }
  if(record.executionContract?.submissionOwner!=='component-coordinator')return;
  const r=event.result,e=record.execution;
  if(r?.coordinatorThreadId!==record.targetThreadId||r?.executorId!==e?.executorId||!e?.startedAt)fail('成果操作须由原组件制作协调聊天提交，并关联原实际执行者');
 }
 async function execution(record,event){
  const r=event.result,e=record.execution??={state:'queued'};
  if(!['execution-claim','execution-start','execution-wait'].includes(r?.operation)){
   if(!e.startedAt)fail('请先由组件制作聊天派发无历史执行者并登记实际开始');
   coordinatorSubmission(record,event);
   if(record.context.imageCoordinationId&&r.operation!=='accept-return'&&r.operation!=='return-blocked')await images.validate(record);
   if(record.context.imageCoordinationId&&r.operation==='advance'&&r.arguments?.ready){
    const task=service.current(record.context.projectId).componentGeneration.tasks.find(t=>t.id===record.context.id),alpha=['alpha-intermediate','alpha-single','alpha-solid-single'].includes(task.continuationKind)&&task.status==='prepared'&&!task.attempt||task.attempt?.phase==='alpha'||task.status==='stage_done'&&task.attempt?.phase==='solid';
    if(!alpha&&r.arguments.ready.executor!==e.executorId)fail('direct与solid须由本图唯一协调者执行，alpha使用独立隔离边界');
   }
   return original.progressRequest?.(record,event);
  }
  if(r.taskId!==record.context.id||r.coordinatorThreadId!==record.targetThreadId)fail('组件执行回执须属于原任务及原组件制作聊天');
  if(r.operation==='execution-wait'){
   if(e.reservedAt||!nonempty(r.evidence))fail('请保留原执行者，并记录真实的委派受限原因');
   Object.assign(e,{state:'queued',queueReason:r.evidence});
   return {requestStatus:'queued',status:'execution-queued',executionGranted:false,message:r.evidence};
  }
  if(typeof r.executorId!=='string'||!/^[-\w/]{1,180}$/.test(r.executorId)||r.executorId===record.targetThreadId)fail('请登记实际临时执行者标识');
  if(r.operation==='execution-start'){
   if(record.context.imageCoordinationId)images.assertOwner(record,r);
   if(e.executorId!==r.executorId||!e.reservedAt||!nonempty(r.evidence))fail('实际开始须属于原已领取任务的执行者并记录依据');
   if(!e.startedAt){
    assertProductionDispatch(service,'component',record);
    if(record.context.imageCoordinationId)await images.started(record,r);
    Object.assign(e,{state:'running',startedAt:new Date().toISOString(),startEvidence:r.evidence});
   }
   return {requestStatus:'running',status:'execution-started',executionGranted:false,message:'组件执行者已开始处理本件冻结输入'};
  }
  const d=r.delegation;
  if(r.forkTurns!=='none'||d?.tool!=='collaboration.spawn_agent'||!d.toolResult||typeof d.toolResult!=='object'||Array.isArray(d.toolResult)||!Object.keys(d.toolResult).length||JSON.stringify(d.toolResult).length>12000||!nonempty(d.evidence))fail('组件制作须保留 forkTurns:none 的实际委派返回及依据');
  if(e.reservedAt){
   if(e.executorId!==r.executorId||!isDeepStrictEqual(e.delegation,d))fail('原任务已有执行者，先核对原委派；不能替换执行者重做');
   return {requestStatus:e.startedAt?'running':'queued',status:'already-claimed',executionGranted:false,message:'原执行者已领取；重复回执不授予再次执行'};
  }
  assertProductionDispatch(service,'component',record,{wait:false});
  const project=service.current(record.context.projectId);
  const entry=productionRecords(project).find(item=>item.stage==='component'&&item.requestId===record.requestId);
  const reason=entry&&productionWaitReason(service,project,entry);
  if(reason){
   e.claimWait={reason,queuedAt:e.claimWait?.queuedAt??new Date().toISOString()};
   e.queueReason=reason;
   return {requestStatus:'queued',status:'execution-queued',executionGranted:false,message:reason};
  }
  const tasks=await store.tasks();
  if(record.context.imageCoordinationId&&tasks.some(t=>t.request?.execution?.executorId===r.executorId&&t.imageCoordinationId!==record.context.imageCoordinationId))fail('该执行者已属于另一张源图，不能复用图片级协调者');
  let image;
  if(record.context.imageCoordinationId)({image}=await images.claim(record,r));
  if(!image&&(claimedExecutors.has(r.executorId)||(await store.tasks()).some(t=>t.request?.execution?.executorId===r.executorId)))fail('该执行者已用于其他组件，请派发新的无历史执行者');
  claimedExecutors.add(r.executorId);
  Object.assign(e,{state:'reserved',executorId:r.executorId,coordinatorThreadId:r.coordinatorThreadId,requestId:record.requestId,taskId:record.context.id,forkTurns:'none',delegation:structuredClone(d),evidenceKind:'reported-tool-result',reservedAt:new Date().toISOString(),...(image?{imageCoordinationId:image.id,runId:image.owner.runId}:{})});delete e.queueReason;delete e.claimWait;
  rememberProductionReservation(service,'component',record);
  return {requestStatus:'queued',status:'execution-reserved',executionGranted:true,message:'本件执行权已领取；图片调用仍须原账本直接授予许可'};
 }
 return {...original,
  async prepareRequest(input){const prepared=await original.prepareRequest(input),image=await images.prepare(prepared.context);return {...prepared,executionContract:{protocol:'component-image-coordination-v1',owner:'image-coordinator',submissionOwner:'image-coordinator',workerScope:['image-queue','original-workflow-operations','generation','actual-observation','preserve-original-return','component-delivery'],forkTurns:'none',imageCoordinationId:image.id,taskPackage:image.taskPackage},execution:{state:'queued',queueReason:image.owner?'等待原图片级协调者顺序接续':'等待工程主聊天派发本图唯一协调者'}};},
  async progressRequest(record,event){
   if(!record.executionContract)return original.progressRequest?.(record,event);
   const isAdmission=['execution-claim','execution-start','execution-wait'].includes(event.result?.operation),operation=transaction.catch(()=>{}).then(()=>isAdmission?withHostImageAdmission(service,()=>withWorkflowAdmission(service,record.context.projectId,()=>execution(record,event))):execution(record,event));transaction=operation;return operation;
  },
  async terminalProgressRequest(record,event){coordinatorSubmission(record,event);return original.terminalProgressRequest?.(record,event);},
  async completeRequest(record,event){
   if(record.executionContract&&!record.execution?.startedAt)fail('尚无组件执行者实际开始证据，不能登记完成');
   coordinatorSubmission(record,event);
   const submission=['component-coordinator','image-coordinator'].includes(record.executionContract?.submissionOwner)?{submissionOwner:record.executionContract.submissionOwner,coordinatorThreadId:record.targetThreadId,executorId:record.execution.executorId,...(record.context.imageCoordinationId?{imageCoordinationId:record.context.imageCoordinationId}:{})}:null;
   return original.completeRequest?.(record,submission?{...event,source:{...event.source,...submission}}:event);
  }
 };
}
