import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ProjectError} from './project-service.js';

const locks=new WeakMap();
const planningRecords=new WeakMap();
export function rememberHostPlanning(service,record){let records=planningRecords.get(service);if(!records)planningRecords.set(service,records=new Map());records.set(record.requestId,record);}
export async function withHostImageAdmission(service,fn){const previous=locks.get(service)??Promise.resolve(),operation=previous.catch(()=>{}).then(fn);locks.set(service,operation);try{return await operation;}finally{if(locks.get(service)===operation)locks.delete(service);}}
// 许可和未知在途占用安全容量，只有真实开始/结束记录用于并发结论。
export async function hostImageCapacity(service,{excludeImageId,excludeTaskId,excludeVisualId,excludePlanningRequestId}={}){
 const projects=[...service.projects.values()];
 for(const entry of await readdir(service.root,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^[-0-9a-f]{36}$/.test(entry.name)||service.projects.has(entry.name))continue;
  try{projects.push(JSON.parse(await readFile(join(service.root,entry.name,'project.json'),'utf8')));}catch{throw new ProjectError('宿主工程的图片占用记录待核对，停止新派发',409);}
 }
 const occupied=[],intervals=[],planning=new Map(),remember=r=>{const prior=planning.get(r.requestId);if(!prior||(r.revision??0)>=(prior.revision??0))planning.set(r.requestId,r);};
 for(const directory of ['.planning-requests','.routed-requests/planning','.routed-requests/visual']){
  let entries;try{entries=await readdir(join(service.root,directory));}catch(error){if(error.code==='ENOENT')continue;throw error;}
  for(const file of entries.filter(f=>/^[a-f0-9]{64}\.json$/.test(f))){const r=JSON.parse(await readFile(join(service.root,directory,file),'utf8')).record;if(r?.executionContract?.protocol==='planning-execution-v1')remember(r);}
 }
 for(const p of projects)for(const r of [...p.referencePlanning?.requests??[],...p.visualDrafts?.requests??[]])if(!p.portableRecovery?.requestIds?.includes(r.requestId)&&r.executionContract?.protocol==='planning-execution-v1')remember(r);
 for(const [,r]of planningRecords.get(service)??[])remember(r);
 for(const r of planning.values()){
  if(r.execution?.startedAt)intervals.push({kind:'planning',projectId:r.context.projectId,id:r.requestId,startedAt:r.execution.startedAt,endedAt:r.execution.endedAt??null,evidence:r.execution.startEvidence});
  if(r.requestId!==excludePlanningRequestId&&r.execution?.reservedAt&&!r.execution.endedAt)occupied.push({kind:'planning',projectId:r.context.projectId,id:r.requestId,state:r.execution.startedAt?'running':'reserved_or_unknown'});
 }
 for(const p of projects){
  const historicalRequest=id=>p.portableRecovery?.requestIds?.includes(id)===true;
  const tasks=(p.componentGeneration?.tasks??[]).filter(t=>!p.portableRecovery?.taskIds?.includes(t.id)&&!historicalRequest(t.requestId));
  const images=(p.componentImageCoordination?.images??[]).filter(i=>!i.members?.some(m=>historicalRequest(m.requestId))||tasks.some(t=>t.imageCoordinationId===i.id));
  for(const image of images){
   const startedAt=image.owner?.startedAt??tasks.find(t=>t.imageCoordinationId===image.id&&t.request?.execution?.startedAt)?.request.execution.startedAt;
   if(startedAt)intervals.push({kind:'component-image',projectId:p.id,id:image.id,startedAt,endedAt:image.receipt?.createdAt??null,evidence:image.owner?.startEvidence??null});
   if(image.id!==excludeImageId&&startedAt&&!image.receipt?.workflowEnded)occupied.push({kind:'component-image',projectId:p.id,id:image.id,state:'running'});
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
   if(attempt.id!==excludeVisualId&&attempt.dispatchedAt&&!['completed','result-rejected'].includes(attempt.status)&&!occupied.some(v=>v.kind==='planning'&&v.id===attempt.requestId))occupied.push({kind:'visual',projectId:p.id,id:attempt.id,state:attempt.startedAt?'running':'reserved_or_unknown'});
  }
 }
 return {limit:2,occupied,available:Math.max(0,2-occupied.length),intervals,dispatchGranted:false};
}
