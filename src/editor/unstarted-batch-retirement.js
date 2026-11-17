import {lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {digest} from './reference-planning.js';
import {createComponentRequestStore} from './component-request-store.js';
import {earlierAnalysisWait,taskControlFor} from './workflow-task-control.js';

const copy=value=>structuredClone(value);
const rows=value=>Array.isArray(value)?value:[];
const present=value=>value!==undefined&&value!==null&&value!==false;
const validId=value=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value);
const fail=(service,message)=>{throw service.editError(`不能停止未开始批次：${message}`,409);};
const observedReservations=new WeakMap();
const unsettledRequests=new WeakMap();

export function retainUnsettledRequest(service,record) {
 const key=`${record.context.projectId}:${record.requestId}`;
 let requests=unsettledRequests.get(service);
 if(!record.pendingReturn&&!record.persistenceError){requests?.delete(key);return;}
 if(!requests)unsettledRequests.set(service,requests=new Map());
 requests.set(key,record);
}

function unclaimedExecution(execution){
 if(execution?.state!=='queued')return false;
 const {queueReason,claimWait}=execution,queued={state:'queued',...(typeof queueReason==='string'?{queueReason}:{})};
 if(!Object.hasOwn(execution,'claimWait'))return isDeepStrictEqual(execution,queued);
 // 同页分析等待原因已随原领取回执持久保存。
 if(queueReason!==earlierAnalysisWait||typeof claimWait?.queuedAt!=='string')return false;
 const time=Date.parse(claimWait.queuedAt);
 if(!Number.isFinite(time)||new Date(time).toISOString()!==claimWait.queuedAt)return false;
 return isDeepStrictEqual(execution,{...queued,claimWait:{reason:earlierAnalysisWait,queuedAt:claimWait.queuedAt}});
}

// 桥在领取回调返回后才保存回执；本机已经观察到的领取不能退回旧 queued 快照。
export function retainObservedExecution(service,record){
 if(record.execution&&!unclaimedExecution(record.execution)){
  let requests=observedReservations.get(service);if(!requests)observedReservations.set(service,requests=new Set());
  requests.add(`${record.context.projectId}:${record.requestId}`);
 }
}

export function executionStopped(project,kind,id){
 if(typeof id!=='string')return false;
 return rows(project.executionStops).some(stop=>stop.kind==='unstarted-batch'&&(kind==='batch'?stop.batchId===id:kind==='approval'?stop.approvals.some(a=>a.approvalId===id):stop.members.some(m=>m[kind==='task'?'taskId':'requestId']===id)));
}

export function unstartedBatchRetirementState(service,id,batchId){
 const p=service.current(id),batch=p.sceneAssembly?.batches.find(b=>b.id===batchId);
 if(!batch)fail(service,'原批次不存在');
 return {batchId:batch.id,expectedPageId:batch.pageId,expectedBatchDigest:digest(batch),expectedMemberRequestIds:batch.members.map(m=>m.requestId)};
}

function queuedExecution(service,record,task){
 const execution=record?.execution;
 if(record?.requestId!==task.requestId||record.context?.id!==task.id||record.context?.projectId!==task.projectId||record.context?.approval?.id!==task.approval.id||record.context?.pageId!==task.pageId||record.context?.componentId!==task.componentId||record.context?.assemblyScope?.batchId!==task.assemblyScope?.batchId)fail(service,'原请求与任务冻结身份不符');
 if(!['component-execution-v1','component-image-coordination-v1'].includes(record.executionContract?.protocol)||!unclaimedExecution(execution))fail(service,'缺少明确的未领取执行权记录，或已有执行者');
 // 消息响应超时可以是 unknown；其执行权必须仍由双份原持久记录证明从未领取。
 if(!['queued','unknown'].includes(record.status)||present(record.result)||present(record.response)||present(record.pendingReturn)||present(record.persistenceError)||present(record.progress)&&!isDeepStrictEqual(record.progress,[]))fail(service,'原请求已有结果或执行状态待核对');
 if(!execution.claimWait)return;
 if(record.lastConfirmedStatus!=='queued'||!isDeepStrictEqual(record.application,{requestStatus:'queued',status:'execution-queued',executionGranted:false,message:earlierAnalysisWait}))fail(service,'原请求的领取等待回执待核对');
 if(!validId(task.imageCoordinationId)||record.executionContract.protocol!=='component-image-coordination-v1'||record.executionContract.imageCoordinationId!==task.imageCoordinationId||record.context.imageCoordinationId!==task.imageCoordinationId)fail(service,'原请求的图片级执行范围不符');
}
function unstartedTask(service,project,task){
 if(task.status!=='queued'||!['queued','unknown'].includes(task.requestStatus)||!['events','operations','executors'].every(k=>Array.isArray(task[k])&&task[k].length===0))fail(service,'任务已有操作或状态无法证明从未开始');
 for(const key of ['initialized','initialization','identity','identitySha256','contractSha256','attempt','inFlight','binding','candidate','candidateId','deliveredVersionId','deferredApplication','supplementalDeliveries','lateReturns','recovery'])if(present(task[key]))fail(service,`任务含执行或结果证据：${key}`);
 queuedExecution(service,task.request,task);
 const wait=task.request.execution.claimWait;
 if(wait){
  const control=taskControlFor(project,'component',task.requestId);
  if(control?.state!=='stopped'||control.action!=='stop')fail(service,'须先停止原组件任务，再永久停止暂停批次');
  const images=rows(project.componentImageCoordination?.images).filter(image=>image?.id===task.imageCoordinationId),image=images[0];
  if(images.length!==1||image.projectId!==task.projectId||image.pageId!==task.pageId||image.confirmation?.batchId!==task.assemblyScope?.batchId)fail(service,'原图片级协调记录与批次不符');
  if(image.owner!=null||image.receipt!=null)fail(service,'图片级协调记录已有执行者或结果');
  const members=rows(image.members).filter(member=>member?.requestId===task.requestId),member=members[0];
  if(members.length!==1||member.taskId!==task.id||member.componentId!==task.componentId||member.approvalId!==task.approval.id)fail(service,'原图片级协调成员与任务不符');
 }
 if(present(task.scheduling)&&!isDeepStrictEqual(task.scheduling,{})){
  const waiting={state:'waiting',queuedAt:wait?.queuedAt,queueReason:earlierAnalysisWait};
  // 旧请求超时后，调度会沿用原排队时间并保存这条提示。
  const unknownWaiting={...waiting,queueReason:'原请求结果未知，先核对原执行者与调用；保留原任务和额度'};
  if(!wait||!isDeepStrictEqual(task.scheduling,waiting)&&!(task.requestStatus==='unknown'&&isDeepStrictEqual(task.scheduling,unknownWaiting)))fail(service,'任务已有图片调度记录');
 }
}
async function absent(service,path){
 try{await lstat(path);}catch(error){if(error.code==='ENOENT')return;throw error;}
 fail(service,'原任务或批准已有工作流目录，须核对原账本');
}

// 仅永久关闭有双持久证据且从未取得执行权的暂停批次；不转移或重新授予任何额度。
export async function retireUnstartedBatch(service,id,input){
 return service.candidateOperation(id,async()=>{
  if(!input||!validId(input.batchId)||!validId(input.operationId)||typeof input.evidence!=='string'||!input.evidence.trim()||input.evidence.length>2000||typeof input.expectedPageId!=='string'||!input.expectedPageId||!/^[a-f0-9]{64}$/.test(input.expectedBatchDigest)||!Array.isArray(input.expectedMemberRequestIds)||!input.expectedMemberRequestIds.length||input.expectedMemberRequestIds.some(v=>!validId(v))||new Set(input.expectedMemberRequestIds).size!==input.expectedMemberRequestIds.length)fail(service,'需要精确批次摘要、页面、原成员请求和停止依据');
  const p=service.current(id),prior=rows(p.executionStops).find(stop=>stop.operationId===input.operationId);
  if(prior){if(!isDeepStrictEqual(prior.input,input))fail(service,'同一停止操作标识已有其他范围或依据');return {stop:copy(prior),project:copy(p),replayed:true};}
  if(executionStopped(p,'batch',input.batchId))fail(service,'该批次已有永久停止记录，请核对原操作');
  const batch=p.sceneAssembly?.batches.find(b=>b.id===input.batchId);
  if(p.portableRecovery?.requestIds?.some(requestId=>batch?.members.some(m=>m.requestId===requestId)))fail(service,'历史批次执行权属于原工程，请回原工程核对；副本素材仍可编辑与导出');
  if(!batch||batch.enabled!==false||batch.pageId!==input.expectedPageId||!p.pages.some(page=>page.id===batch.pageId)||digest(batch)!==input.expectedBatchDigest||!isDeepStrictEqual(batch.members.map(m=>m.requestId),input.expectedMemberRequestIds))fail(service,'批次须仍存在、精确暂停且保持原页面与成员范围');
  if(rows(p.componentImageCoordination?.images).some(image=>image.confirmation?.batchId===batch.id&&present(image.owner)))fail(service,'图片级执行权已有领取记录，须保留原 owner 并核对原账本');
  if(!batch.members.length||batch.members.some(m=>m.kind&&m.kind!=='production'||!validId(m.approvalId)||!validId(m.requestId)||!Number.isInteger(m.maxCalls)||m.maxCalls<1))fail(service,'停止范围须全为原生产成员');
  if(rows(batch.plans).length||rows(batch.deliveryObservations).length||rows(p.sceneAssembly.operations).some(o=>o.batchId===batch.id||o.input?.batchId===batch.id)||batch.appliedPlanDigest||Object.keys(batch.imageBindings??{}).length||Object.keys(batch.imageVersions??{}).length||Object.keys(batch.textBindings??{}).length)fail(service,'批次已有布局、操作、交付或素材绑定');
  const approvalIds=[...new Set(batch.members.map(m=>m.approvalId))],tasks=rows(p.componentGeneration?.tasks),affected=tasks.filter(t=>approvalIds.includes(t.approval?.id));
  if(rows(p.sceneAssembly?.batches).some(b=>b.id!==batch.id&&b.members.some(m=>approvalIds.includes(m.approvalId))))fail(service,'原批准仍被其他批次共享');
  const approvals=approvalIds.map(approvalId=>{
   const a=p.referencePlanning?.approvals.find(a=>a.id===approvalId),members=batch.members.filter(m=>m.approvalId===approvalId);
   if(!a||!a.productionAuthorized||a.actor!=='user'||a.purpose!=='production'||a.pageId!==batch.pageId||!isDeepStrictEqual([...a.componentIds].sort(),members.map(m=>m.componentId).sort())||members.reduce((n,m)=>n+m.maxCalls,0)>a.maxCalls||executionStopped(p,'approval',approvalId))fail(service,'原批准已移除、范围不符或已停止');
   return {approvalId,maxCalls:a.maxCalls,allocations:members.map(m=>({componentId:m.componentId,requestId:m.requestId,maxCalls:m.maxCalls})),original:copy(a)};
  });
  const members=batch.members.map(m=>{
   const unsettled=unsettledRequests.get(service)?.get(`${id}:${m.requestId}`);
   if(unsettled?.pendingReturn)fail(service,'本服务已收到原返回且待补存，须先保全原回写');
   if(unsettled?.persistenceError)fail(service,'本服务的原请求状态尚未保存，请先保全原回写');
   if(observedReservations.get(service)?.has(`${id}:${m.requestId}`))fail(service,'本服务已观察到原执行权领取，须保留原执行者');
   const matches=affected.filter(t=>t.requestId===m.requestId);
   if(matches.length>1||m.taskId&&!matches.some(t=>t.id===m.taskId))fail(service,'原任务已移除或归属不唯一');
   const task=matches[0];
   if(task&&(task.projectId!==id||task.pageId!==batch.pageId||task.componentId!==m.componentId||task.approval.id!==m.approvalId||task.maxCalls!==m.maxCalls||task.assemblyScope?.batchId!==batch.id))fail(service,'原任务与批次成员不符');
   if(task)unstartedTask(service,p,task);
   return {componentId:m.componentId,approvalId:m.approvalId,requestId:m.requestId,taskId:task?.id??null,maxCalls:m.maxCalls};
  });
  if(affected.some(t=>!members.some(m=>m.taskId===t.id)))fail(service,'原批准仍被其他任务共享');
  if(p.versions.some(v=>approvalIds.includes(v.generation?.approvalId)||members.some(m=>m.taskId&&v.generation?.taskId===m.taskId||v.generation?.requestId===m.requestId))||p.pages.some(page=>page.instances.some(n=>n.assembly?.batchId===batch.id)))fail(service,'已有交付素材或画布绑定');
  const frozen=digest(p),store=createComponentRequestStore(service),stored=[];
  for(const member of members){
   const entry=await store.read(member.requestId),task=affected.find(t=>t.id===member.taskId);
   if(task){if(!entry)fail(service,'缺少原服务端执行权记录');queuedExecution(service,entry.record,task);if(!isDeepStrictEqual(entry.record.execution,task.request.execution))fail(service,'原执行权记录尚未一致');}
   else if(entry)fail(service,'原请求已有登记，但对应任务已移除');
   stored.push(entry);
   if(task){if(!validId(task.id))fail(service,'原任务路径身份无效');await absent(service,join(service.directory(id),'generation',task.id));}
  }
  for(const approvalId of approvalIds)await absent(service,join(service.directory(id),'generation','approvals',approvalId));
  for(const [i,member]of members.entries())if(!isDeepStrictEqual(await store.read(member.requestId),stored[i]))fail(service,'检查期间原执行权已变化');
  if(service.current(id)!==p||digest(p)!==frozen)fail(service,'检查期间工程已变化，请重新核对');
  const stop={id:randomUUID(),kind:'unstarted-batch',operationId:input.operationId,batchId:batch.id,pageId:batch.pageId,listDigest:batch.listDigest,batchDigest:input.expectedBatchDigest,members,approvals,reason:input.evidence.trim(),input:copy(input),createdAt:new Date().toISOString()};
  await service.save(id,{executionStops:[...rows(p.executionStops),stop],validate(){if(service.current(id)!==p||digest(p)!==frozen)fail(service,'保存前工程已变化，请重新核对原批次');}});
  return {stop:copy(stop),project:copy(p),replayed:false};
 });
}
