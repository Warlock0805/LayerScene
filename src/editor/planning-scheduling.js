import { ProjectError } from './project-service.js';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {hostImageCapacity,rememberHostPlanning,withHostImageAdmission} from './host-image-capacity.js';
import {matchesRelease} from './image-occupancy.js';
import {assertProductionDispatch,rememberProductionReservation,withWorkflowAdmission} from './workflow-task-control.js';
import {cancelledBatchVisualApproval,visualReservationExpiredBeforeStart,visualStoppedBeforeExecution} from './page-state.js';

const supported=c=>['reference-analysis','visual-draft','style-page-analysis'].includes(c?.kind);
const role=c=>['reference-analysis','style-page-analysis'].includes(c?.kind)?'组件制作聊天':'界面设计聊天';
const fail=message=>{throw new ProjectError(message,409);};
function executionTime(record){
 const wait=record.responseWait,now=Date.now();
 const newVisualExecutor=record.context.kind==='visual-draft'&&!record.execution?.reservedAt;
 if(wait&&(wait.directHandoff||newVisualExecutor)&&!record.execution?.startedAt&&
    (wait.status!=='waiting'||!(now<Date.parse(wait.expiresAt))||wait.directHandoff&&record.status==='unknown'))
  fail('原整体视觉稿已超出实际开始时限，请核对原请求。');
 return new Date(now).toISOString();
}

// 队列接收不占执行名额；未知执行继续占用原名额。
export function createPlanningScheduling(service,{verifyVisualExecutorExit}={}) {
 const live=new Map();
 let transaction=Promise.resolve();
 const key=r=>`${r.context.projectId}:${r.requestId}`;
 async function records(){
  const all=new Map();
  const remember=r=>{const prior=all.get(key(r));if(!prior||(r.revision??0)>(prior.revision??0))all.set(key(r),r);};
  for(const directory of ['.planning-requests','.routed-requests/planning','.routed-requests/visual']){
   let entries;try{entries=await readdir(join(service.root,directory));}catch(error){if(error.code==='ENOENT')continue;throw error;}
   for(const file of entries.filter(f=>/^[a-f0-9]{64}\.json$/.test(f))){
    const saved=JSON.parse(await readFile(join(service.root,directory,file),'utf8')),r=saved.record;
    if(r?.executionContract)remember(r);
   }
  }
  for(const p of service.projects.values())for(const r of [...(p.referencePlanning?.requests??[]),...(p.visualDrafts?.requests??[])])if(r.executionContract)remember(r);
  for(const [id,r] of live)all.set(id,r);
  return [...all.values()];
 }
 const host=r=>r.conversation?.hostId??'local';
 async function progress(record,event){
  live.set(key(record),record);
  rememberHostPlanning(service,record);
  const r=event.result,e=record.execution??={state:'queued',queueReason:`等待${role(record.context)}安排实际执行者`};
  if(r?.operation==='execution-handoff-failed'){
   const c=record.context,project=service.current(c.projectId),wait=record.responseWait;
   const attempt=project.visualDrafts?.attempts.find(item=>item.id===c.attemptId&&item.requestId===record.requestId);
   if(c.kind!=='visual-draft'||!wait?.directHandoff||!wait.handoffReceived||wait.status!=='waiting'||Date.now()>=Date.parse(wait.expiresAt)||
      !attempt||attempt.dispatchedAt||attempt.startedAt||attempt.completedAt||record.pendingReturn||record.application?.dispatchGranted||
      r.attemptId!==c.attemptId||r.requestDigest!==c.requestDigest||r.coordinatorThreadId!==record.targetThreadId||r.reason!=='executor-exited'||
      typeof r.executorId!=='string'||!/^[-\w/]{1,180}$/.test(r.executorId)||e.executorId&&e.executorId!==r.executorId)
    fail('无法确认原生图交接已退出且尚无图片许可，请核对原请求。');
   if(r.executorId.startsWith('/')&&!await verifyVisualExecutorExit?.({targetThreadId:record.targetThreadId,executorId:r.executorId,
     marker:`LAYERSCENE_VISUAL_EXECUTOR ${record.requestId} ${c.attemptId}`,receivedAt:Date.parse(wait.handoffReceived.receivedAt),expiresAt:Date.parse(wait.expiresAt)}))
    fail('暂未核实原生执行者实际业务回合已退出，继续核对同一次交接。');
   assertProductionDispatch(service,'visual',record);
   return {status:'executor-handoff-failed',requestStatus:'failed',dispatchGranted:false,executorId:r.executorId,
    message:'临时执行者在完成生图交接前退出，生图尚未开始。需求已保存，可以返回修改或重新提交。'};
  }
  if(r?.operation==='execution-wait'){
   if(record.responseWait?.directHandoff)executionTime(record);
   if(e.reservedAt||r.capacity!==0||r.coordinatorThreadId!==record.targetThreadId||typeof r.evidence!=='string'||!r.evidence.trim()||r.evidence.length>2000)fail('零容量说明须属于原职责聊天，且当前任务尚未领取执行名额');
   Object.assign(e,{state:'queued',capacity:0,capacityReportedAt:new Date().toISOString(),capacityEvidence:r.evidence,queueReason:'执行容量受限：'+r.evidence});
   return {requestStatus:'queued',executionGranted:false,status:'execution-queued',message:e.queueReason};
  }
  if(!['execution-claim','execution-start'].includes(r?.operation)){
   if(!e.startedAt)fail('请先由原职责聊天安排执行者，领取名额并回写实际开始');
   return null;
  }
  executionTime(record);
  if(r.coordinatorThreadId!==record.targetThreadId||typeof r.executorId!=='string'||!/^[-\w/]{1,180}$/.test(r.executorId)||typeof r.evidence!=='string'||!r.evidence.trim()||r.evidence.length>2000)fail('执行证据须包含原职责聊天、真实执行者及实际依据');
  if(r.operation==='execution-start'){
   if(e.executorId!==r.executorId||!e.reservedAt)fail('执行开始须属于原已领取名额的执行者');
   if(!e.startedAt){
    if(record.context.kind==='visual-draft')assertProductionDispatch(service,'visual',record);
    e.startedAt=executionTime(record);e.startEvidence=r.evidence;e.state='running';delete e.queueReason;
   }
   return {requestStatus:'running',executionGranted:false,status:'execution-started',message:'实际执行者已开始处理冻结任务'};
  }
  if(e.reservedAt)return {requestStatus:e.startedAt?'running':'queued',executionGranted:false,status:'already-claimed',message:'原名额已领取；重复回执不授予再次执行'};
  if(record.context.kind==='visual-draft')assertProductionDispatch(service,'visual',record);
  if(!Number.isInteger(r.capacity)||r.capacity<1||r.capacity>2)fail('请报告当前宿主实际可用的并发容量，范围为1至2');
  const capacity=await hostImageCapacity(service,{includeReleases:true,excludePlanningRequestId:record.requestId});
  const active=(await records()).filter(other=>{
   const project=service.projects.get(other.context.projectId);
   return other.execution?.reservedAt&&!other.execution.endedAt&&host(other)===host(record)&&
    !capacity.endedVisualExecutors.some(exit=>exit.projectId===other.context.projectId&&exit.id===other.requestId)&&
    !visualReservationExpiredBeforeStart(other,project)&&
    !(other.context.kind==='visual-draft'&&project&&visualStoppedBeforeExecution(project,other.requestId));
  });
  const project=service.current(record.context.projectId);
  const dependent=active.some(other=>other.context.projectId===record.context.projectId&&other.context.pageId===record.context.pageId&&
   !(record.context.approval?.batch&&other.context.kind==='visual-draft'&&cancelledBatchVisualApproval(project,other.context.approvalId)));
  // 子代理路径属于其协调聊天。宿主总占用另由共享容量账本核对。
  const coordinated=active.filter(other=>other.targetThreadId===record.targetThreadId);
  if(coordinated.some(other=>other.execution.executorId===r.executorId))fail('同一执行者已有在途任务，请核对原任务');
  e.capacity=r.capacity;e.capacityEvidence=r.evidence;e.capacityReportedAt=new Date().toISOString();
  const reservedAt=executionTime(record);
  const queueReason=dependent?'同一界面的原任务尚未结束':
   coordinated.filter(other=>!capacity.releasedVisuals.some(release=>matchesRelease(release,other))).length>=r.capacity?'当前主聊天的临时执行容量已满':
   !capacity.available?'当前宿主设计与组件制作共享执行容量已满':null;
  if(queueReason){e.state='queued';e.queueReason=queueReason;return {requestStatus:'queued',executionGranted:false,status:'execution-queued',message:queueReason};}
  Object.assign(e,{state:'reserved',executorId:r.executorId,coordinatorThreadId:r.coordinatorThreadId,reservedAt});delete e.queueReason;
  if(record.context.kind==='visual-draft')rememberProductionReservation(service,'visual',record);
  return {requestStatus:'queued',executionGranted:true,status:'execution-reserved',message:'仅本次直接回执授予一个执行名额；开始后另行回写实际开始。视觉调用仍须原claim-dispatch许可'};
 }
 function hooks(original){return {
  ...original,
  async prepareRequest(input){const prepared=await original.prepareRequest(input);if(!supported(prepared.context))return prepared;return {...prepared,executionContract:{protocol:'planning-execution-v1',maxConcurrency:2,owner:'project-planning-conversation'},execution:{state:'queued',queueReason:`等待${role(prepared.context)}安排实际执行者`}};},
  async progressRequest(record,event){
   if(!record.executionContract)return original.progressRequest?.(record,event);
   const operation=transaction.catch(()=>{}).then(()=>withHostImageAdmission(service,()=>withWorkflowAdmission(service,record.context.projectId,()=>progress(record,event))));transaction=operation;
   const application=await operation;return application??original.progressRequest?.(record,event);
  },
  async completeRequest(record,event){if(record.executionContract&&!record.execution?.startedAt)fail('尚无执行者实际开始证据，不能登记完成');return original.completeRequest?.(record,event);},
  async onRecordChange(record,...args){if(record.executionContract&&(!live.has(key(record))||record.revision>live.get(key(record)).revision))live.set(key(record),record);return original.onRecordChange?.(record,...args);}
 };}
 return {hooks};
}
