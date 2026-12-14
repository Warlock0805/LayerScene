import {readdir,readFile} from 'node:fs/promises';
import {describeOccupancy,confirmRelease,readReleases,releasedVisual,timedOutVisual} from './image-occupancy.js';
import {join} from 'node:path';
import {createComponentRequestStore} from './component-request-store.js';
import {ProjectError} from './project-service.js';
import {taskControlFor} from './workflow-task-control.js';
import {visualReservationExpiredBeforeStart,visualStoppedBeforeExecution} from './page-state.js';

const locks=new WeakMap();
const planningRecords=new WeakMap();
export function rememberHostPlanning(service,record){let records=planningRecords.get(service);if(!records)planningRecords.set(service,records=new Map());records.set(record.requestId,record);}
export async function withHostImageAdmission(service,fn){const previous=locks.get(service)??Promise.resolve(),operation=previous.catch(()=>{}).then(fn);locks.set(service,operation);try{return await operation;}finally{if(locks.get(service)===operation)locks.delete(service);}}

const nonempty=value=>typeof value==='string'&&!!value.trim();
const preparation=['reference','initialize'];
function validExecutionTimes(owner,execution,control){
 // 旧请求先保存图级领取和开始，随后分别写入请求，两份时间可相差数毫秒。
 const times=[owner.claimedAt,execution.reservedAt,owner.startedAt,execution.startedAt,control.createdAt];
 return times.every((value,index)=>{
  if(typeof value!=='string')return false;
  const time=Date.parse(value);
  return Number.isFinite(time)&&new Date(time).toISOString()===value&&
   (index===0||time>=Date.parse(times[index-1]));
 });
}

function matchesStartedOwner(record,task,image){
 const {owner}=image,context=record?.context,execution=record?.execution;
 return record?.requestId===task.requestId&&record.targetThreadId===owner.coordinatorThreadId&&
  record.executionContract?.protocol==='component-image-coordination-v1'&&record.executionContract.imageCoordinationId===image.id&&
  context?.id===task.id&&context.requestId===task.requestId&&context.projectId===image.projectId&&context.pageId===image.pageId&&
  context.componentId===task.componentId&&context.approval?.id===task.approval?.id&&context.imageCoordinationId===image.id&&
  execution?.state==='running'&&execution.requestId===task.requestId&&execution.taskId===task.id&&execution.imageCoordinationId===image.id&&
  execution.executorId===owner.executorId&&execution.runId===owner.runId&&execution.coordinatorThreadId===owner.coordinatorThreadId&&
  execution.startEvidence===owner.startEvidence&&
  !record.pendingReturn&&!record.persistenceError&&!record.response&&!record.result&&!record.application?.work&&!record.application?.dispatchGranted;
}

function noImageDispatch(event){
 const {application,input}=event??{};
 if(application?.dispatchGranted!==false||application.work||event.rawResultSha256)return false;
 if(preparation.includes(input?.operation))return true;
 const authority=application.authority;
 return input?.operation==='inspect'&&authority?.dispatchGranted===false&&!authority.error&&
  authority.result?.summary?.reserved_calls===0&&Array.isArray(authority.stages)&&authority.stages.length===0;
}

async function stoppedBeforeImageDispatch(project,image,tasks,requests){
 if(image.projectId!==project.id||image.members?.length!==1||image.confirmation?.fullBatch||image.receipt||
  image.owner?.state!=='held'||!image.owner.startedAt||tasks.length!==1)return false;
 const [task]=tasks,[member]=image.members,control=taskControlFor(project,'component',task.requestId);
 const {owner}=image;
 if(![task.requestId,task.id,task.componentId,task.approval?.id,image.id,image.pageId,
  owner.executorId,owner.coordinatorThreadId,owner.runId,owner.startEvidence,control?.operationId].every(nonempty)||
  task.projectId!==project.id||task.pageId!==image.pageId||
  member?.requestId!==task.requestId||member.taskId!==task.id||member.componentId!==task.componentId||
  member.approvalId!==task.approval.id||control.state!=='stopped'||control.action!=='stop'||
  !matchesStartedOwner(task.request,task,image)||!validExecutionTimes(owner,task.request.execution,control))return false;
 // 图片许可先写 advance 日志，再交给原工作流。只读核对必须明确账本尚无预留。
 if(!['queued','prepared'].includes(task.status)||task.inFlight||task.attempt||task.scheduling||task.returnBlock||task.binding||
  task.candidate||task.candidateId||task.deliveredVersionId||task.deferredApplication||task.lateReturns?.length||task.supplementalDeliveries?.length||
  !Array.isArray(task.executors)||task.executors.length||!Array.isArray(task.operations)||!Array.isArray(task.events)||
  !task.operations.every(operation=>preparation.includes(operation?.operation))||!task.events.every(noImageDispatch))return false;
 try{
  const original=await requests.read(task.requestId);
  return /^[a-f0-9]{64}$/.test(original?.tokenDigest??'')&&matchesStartedOwner(original.record,task,image)&&
   original.record.execution.reservedAt===task.request.execution.reservedAt&&
   original.record.execution.startedAt===task.request.execution.startedAt;
 }catch{return false;}
}

async function archivedVisualExit(service,record,project){
 if(!timedOutVisual(record,project))return null;
 const {execution,responseWait}=record;
 return service.verifyArchivedVisualExecutorExit?.({targetThreadId:record.targetThreadId,executorId:execution.executorId,
  receivedAt:Date.parse(responseWait.handoffReceived?.receivedAt),startedAt:Date.parse(execution.startedAt)});
}

// 未知回执保留原用量。已独立核验原生执行者终态时，可释放宿主并发容量。
async function snapshot(service,{excludeImageId,excludeTaskId,excludeVisualId,excludePlanningRequestId}={}){
 const projects=[...service.projects.values()];
 for(const entry of await readdir(service.root,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^[-0-9a-f]{36}$/.test(entry.name)||service.projects.has(entry.name))continue;
  try{projects.push(JSON.parse(await readFile(join(service.root,entry.name,'project.json'),'utf8')));}catch{throw new ProjectError('宿主工程的图片占用记录待核对，停止新派发',409);}
 }
 const routedVisuals=new Map();
 const requests=createComponentRequestStore(service),occupied=[],intervals=[],planning=new Map(),remember=r=>{const prior=planning.get(r.requestId);if(!prior||(r.revision??0)>=(prior.revision??0))planning.set(r.requestId,r);};
 for(const directory of ['.planning-requests','.routed-requests/planning','.routed-requests/visual']){
  let entries;try{entries=await readdir(join(service.root,directory));}catch(error){if(error.code==='ENOENT')continue;throw error;}
  for(const file of entries.filter(f=>/^[a-f0-9]{64}\.json$/.test(f))){
   const r=JSON.parse(await readFile(join(service.root,directory,file),'utf8')).record;
   if(r?.executionContract?.protocol!=='planning-execution-v1')continue;
   if(directory==='.routed-requests/visual')routedVisuals.set(r.requestId,r);
   remember(r);
  }
 }
 for(const p of projects)for(const r of [...p.referencePlanning?.requests??[],...p.visualDrafts?.requests??[]])if(!p.portableRecovery?.requestIds?.includes(r.requestId)&&r.executionContract?.protocol==='planning-execution-v1')remember(r);
 for(const [,r]of planningRecords.get(service)??[])remember(r);
 const projectById=new Map(projects.map(project=>[project.id,project])),endedVisualExecutors=[];
 const releases=await readReleases(service),releasedVisuals=[];
 for(const r of planning.values()){
  const project=projectById.get(r.context.projectId);
  if(r.context.kind==='visual-draft'&&project&&visualStoppedBeforeExecution(project,r.requestId))continue;
  if(visualReservationExpiredBeforeStart(r,project))continue;
  const exited=await archivedVisualExit(service,r,project);
  if(r.execution?.startedAt)intervals.push({kind:'planning',projectId:r.context.projectId,id:r.requestId,startedAt:r.execution.startedAt,endedAt:r.execution.endedAt??exited?.endedAt??null,evidence:r.execution.startEvidence});
  if(exited){endedVisualExecutors.push({projectId:project.id,id:r.requestId,...exited});continue;}
  const released=releasedVisual(releases,project,r);
  if(released){releasedVisuals.push(released);continue;}
  if(r.requestId!==excludePlanningRequestId&&r.execution?.reservedAt&&!r.execution.endedAt)occupied.push({kind:'planning',projectId:r.context.projectId,id:r.requestId,state:r.execution.startedAt?'running':'reserved_or_unknown'});
 }
 for(const p of projects){
  const historicalRequest=id=>p.portableRecovery?.requestIds?.includes(id)===true;
  const tasks=(p.componentGeneration?.tasks??[]).filter(t=>!p.portableRecovery?.taskIds?.includes(t.id)&&!historicalRequest(t.requestId));
  const images=(p.componentImageCoordination?.images??[]).filter(i=>!i.members?.some(m=>historicalRequest(m.requestId))||tasks.some(t=>t.imageCoordinationId===i.id));
  for(const image of images){
   const imageTasks=tasks.filter(t=>t.imageCoordinationId===image.id);
   const startedAt=image.owner?.startedAt??imageTasks.find(t=>t.request?.execution?.startedAt)?.request.execution.startedAt;
   if(startedAt)intervals.push({kind:'component-image',projectId:p.id,id:image.id,startedAt,endedAt:image.receipt?.createdAt??null,evidence:image.owner?.startEvidence??null});
   if(image.id!==excludeImageId&&startedAt&&!image.receipt?.workflowEnded&&!await stoppedBeforeImageDispatch(p,image,imageTasks,requests))
    occupied.push({kind:'component-image',projectId:p.id,id:image.id,state:'running'});
  }
  for(const task of tasks){
   if(task.id===excludeTaskId||excludeImageId&&task.imageCoordinationId===excludeImageId)continue;
   if(task.inFlight&&!occupied.some(v=>v.id===task.imageCoordinationId))occupied.push({kind:'component-call',projectId:p.id,id:task.id,state:task.scheduling?.state==='running'?'running':'reserved_or_unknown'});
   for(const event of task.events??[])if(event.input?.operation==='image-started'){
    const attemptId=event.input.arguments.attempt_id,ended=task.events.find(e=>e.input?.operation==='accept-return'&&e.input.arguments?.attempt_id===attemptId&&!e.application?.authority?.error);
    intervals.push({kind:'component-call',projectId:p.id,id:attemptId,startedAt:event.at,endedAt:ended?.at??null,evidence:event.input.arguments.evidence});
   }
  }
  for(const attempt of p.visualDrafts?.attempts??[]){
   if(historicalRequest(attempt.requestId))continue;
   if(attempt.startedAt)intervals.push({kind:'visual',projectId:p.id,id:attempt.id,startedAt:attempt.startedAt,endedAt:attempt.completedAt??null,evidence:attempt.startEvidence});
   if(attempt.id!==excludeVisualId&&attempt.dispatchedAt&&!['completed','failed','result-rejected'].includes(attempt.status)&&
    !occupied.some(v=>v.kind==='planning'&&v.id===attempt.requestId)&&!endedVisualExecutors.some(v=>v.projectId===p.id&&v.id===attempt.requestId)&&
    !releasedVisuals.some(v=>v.projectId===p.id&&v.id===attempt.requestId&&v.attemptId===attempt.id))
    occupied.push({kind:'visual',projectId:p.id,id:attempt.id,state:attempt.startedAt?'running':'reserved_or_unknown'});
  }
 }
 return {releasedVisuals,releases,projectById,planning,routedVisuals,limit:2,occupied,available:Math.max(0,2-occupied.length),intervals,endedVisualExecutors,dispatchGranted:false};
}

export async function hostImageCapacity(service,options){
 const {limit,occupied,available,intervals,endedVisualExecutors,dispatchGranted,releasedVisuals}=await snapshot(service,options);
 return {...(options?.includeReleases?{releasedVisuals}:{}),limit,occupied,available,intervals,endedVisualExecutors,dispatchGranted};
}

export async function imageOccupancy(service,viewerId){
 return describeOccupancy(service,viewerId,await snapshot(service));
}

export async function releaseImageOccupancy(service,viewerId,body,liveRequest){
 return withHostImageAdmission(service,()=>confirmRelease(service,viewerId,body,()=>snapshot(service),liveRequest));
}
