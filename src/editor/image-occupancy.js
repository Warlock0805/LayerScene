import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';

const day=24*60*60*1000;
const present=value=>typeof value==='string'&&!!value.trim();

export function timedOutVisual(r,p){
 const {execution:e,context:c,conversation,responseWait:w,application:a}=r;
 return !!p&&c.kind==='visual-draft'&&conversation?.hostId==='local'&&conversation.targetThreadId===r.targetThreadId&&
  conversation.workspaceId===p.id&&r.status==='unknown'&&r.reasonCode==='response-timeout'&&r.lastConfirmedStatus==='running'&&
  w?.directHandoff&&w.status==='expired'&&w.phase==='visual-return'&&
  e?.reservedAt&&e.startedAt&&!e.endedAt&&e.coordinatorThreadId===r.targetThreadId&&
  a?.dispatchGranted===true&&a.attemptId===c.attemptId&&!!c.attemptId;
}

function executionKey(r,attempt){
 const {execution:e,context:c,responseWait:w}=r;
 return createHash('sha256').update(JSON.stringify([c.projectId,c.pageId,c.attemptId,c.approvalId,r.requestId,r.targetThreadId,
  e.executorId,e.reservedAt,e.startedAt,e.startEvidence,w?.handoffReceived?.receivedAt,attempt.dispatchedAt])).digest('hex');
}

function inspectVisual(project,r,routed){
 const {execution:e,context:c,responseWait:w}=r;
 if(r.status!=='unknown'||r.reasonCode!=='response-timeout')return {reason:'原执行尚未结束，等待原请求回执。'};
 if(!r.application?.dispatchGranted)return {reason:'原请求超时，尚未核实图片调用许可。'};
 const attempt=project?.visualDrafts?.attempts.find(a=>a.id===c.attemptId);
 const times=[w?.handoffReceived?.receivedAt,e?.reservedAt,e?.startedAt,attempt?.dispatchedAt,w?.expiresAt].map(Date.parse);
 if(!timedOutVisual(r,project)||r.application.status!=='dispatch-authorized'||e.state!=='running'||
    ![r.requestId,r.targetThreadId,c.pageId,c.approvalId,e.startEvidence].every(present)||!/^\/root\/[\w-]{1,150}$/.test(e.executorId)||
    !times.every((time,i)=>Number.isFinite(time)&&(!i||time>=times[i-1]))||
    r.pendingReturn||r.persistenceError||r.response||r.result||attempt?.status!=='unknown'||attempt.requestId!==r.requestId||
    attempt.context?.pageId!==c.pageId||attempt.approvalId!==c.approvalId||attempt.completedAt||attempt.candidateId||
    !isDeepStrictEqual(r,routed)||!isDeepStrictEqual(r,project.visualDrafts.requests.find(v=>v.requestId===r.requestId)))
  return {reason:'原执行、签收或图片调用记录不完整或已变化，需核对原请求。'};
 if(Date.now()-times.at(-1)<=day)return {reason:'原执行回执超时，超过 24 小时后可核对异常占用。'};
 const key=executionKey(r,attempt);
 return {key,releaseKey:createHash('sha256').update(JSON.stringify([key,r.revision,w.expiresAt])).digest('hex')};
}

async function describeVisual(service,project,r,routed){
 const check=inspectVisual(project,r,routed);
 if(!check.releaseKey)return check;
 let reason;
 try{reason=await service.checkMissingVisualExecutor?.(r.targetThreadId);}catch{return {reason:'无法核验本机原生记录，保留占用。'};}
 if(reason!==true)return {reason:reason||'暂时无法核验原生聊天和执行记录。'};
 return {releaseKey:check.releaseKey,reason:'回执超时已超过 24 小时，原主聊天、执行者及聊天历史均缺失，无法确认执行已结束。'};
}

async function describeSlot(service,slot,snapshot){
 const {projectById,planning,routedVisuals}=snapshot;
 const project=projectById.get(slot.projectId);
 const record=slot.kind==='planning'?planning.get(slot.id):null;
 const task=slot.kind==='component-call'?project?.componentGeneration?.tasks.find(v=>v.id===slot.id):null;
 const image=slot.kind==='component-image'?project?.componentImageCoordination?.images.find(v=>v.id===slot.id):null;
 const attempt=slot.kind==='visual'?project?.visualDrafts?.attempts.find(v=>v.id===slot.id):null;
 const pageId=record?.context.pageId??task?.pageId??image?.pageId??attempt?.context?.pageId;
 const startedAt=record?.execution.startedAt??task?.request?.execution?.startedAt??image?.owner?.startedAt??attempt?.startedAt??attempt?.dispatchedAt??null;
 const info=record?.context.kind==='visual-draft'?await describeVisual(service,project,record,routedVisuals.get(slot.id)):
  {reason:slot.state==='running'?'原执行已开始，等待回执。':'已预留执行名额，原请求仍待核对。'};
 return {...slot,projectName:project?.name??'工程待核对',pageName:project?.pages.find(v=>v.id===pageId)?.name??'界面待核对',
  expiresAt:record?.responseWait?.expiresAt??null,
  startedAt,state:record?.status==='unknown'?'unknown':slot.state,...info};
}

export async function describeOccupancy(service,viewerId,snapshot){
 if(!snapshot.projectById.has(viewerId))throw new ProjectError('请先选择查看名额的工程。',404);
 const {limit,available,occupied}=snapshot;
 return {limit,available,occupied:await Promise.all(occupied.map(slot=>describeSlot(service,slot,snapshot))),
  releases:[...snapshot.releases.values()].map(item=>auditView(item,snapshot.planning)).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt))};
}

const auditDirectory=service=>join(service.root,'.image-occupancy');
const conflict=()=>{throw new ProjectError('占用已变化或证据不足，请刷新后重新核对原请求。',409);};

export async function readReleases(service){
 const directory=auditDirectory(service);
 let files;
 try{files=await readdir(directory);}catch(error){if(error.code==='ENOENT')return new Map();throw error;}
 const releases=new Map();
 for(const file of files.filter(name=>/^[a-f0-9]{64}\.json$/.test(name))){
  const item=JSON.parse(await readFile(join(directory,file),'utf8'));
  if(file!==item.key+'.json'||item.result!=='已解除并发占用'||!present(item.reason)||!Number.isFinite(Date.parse(item.releasedAt)))
   throw new ProjectError('名额解除记录待核对，暂停派发。',409);
  releases.set(item.key,item);
 }
 return releases;
}

export function matchesRelease(release,r){
 return release.id===r.requestId&&release.projectId===r.context.projectId&&release.pageId===r.context.pageId&&
  release.attemptId===r.context.attemptId&&release.approvalId===r.context.approvalId&&
  release.targetThreadId===r.targetThreadId&&release.executorId===r.execution?.executorId&&release.reservedAt===r.execution?.reservedAt&&release.startedAt===r.execution?.startedAt;
}

// 手动解除只影响该次执行的共享名额。没有退出证据，不能补写原执行的结束时间。
export function releasedVisual(releases,p,r){
 if(!releases.size||!p||r.context.kind!=='visual-draft'||!r.execution?.startedAt)return;
 const attempt=p.visualDrafts?.attempts.find(a=>a.id===r.context.attemptId);
 if(!attempt||attempt.requestId!==r.requestId||attempt.approvalId!==r.context.approvalId)return;
 const release=releases.get(executionKey(r,attempt));
 if(release&&matchesRelease(release,r))return release;
}

function auditView(item,planning){
 const {id,projectId,projectName,pageName,executorId,startedAt,expiresAt,overdueMs,releasedAt,durationMs,evidence,reason,result}=item;
 const r=planning.get(id);
 let lateReturn='尚无迟到回执';
 if(r&&matchesRelease(item,r)){
  if(r.execution.endedAt||['completed','failed','closed'].includes(r.status))lateReturn='已收到原请求终态回执';
  else if(r.pendingReturn)lateReturn='已收到原返回，等待保存';
 }
 return {id,projectId,projectName,pageName,executorId,startedAt,expiresAt,overdueMs,releasedAt,durationMs,evidence,reason,result,lateReturn};
}

export async function confirmRelease(service,viewerId,body,load){
 const {id,projectId,releaseKey,reason,confirmed}=body??{};
 if(confirmed!==true||!present(reason)||reason.trim().length>200||!present(id)||!present(projectId)||!present(releaseKey))conflict();
 const before=await load();
 const slot=before.occupied.find(v=>v.kind==='planning'&&v.id===id&&v.projectId===projectId);
 if(!slot||!before.projectById.has(viewerId))conflict();
 const detail=await describeSlot(service,slot,before);
 if(!detail.releaseKey||detail.releaseKey!==releaseKey)conflict();
 // 原生索引核对期间，迟到回执可能已落盘；核对同一执行快照后才提交。
 const fresh=await load(),r=fresh.planning.get(id);
 if(!r||!fresh.occupied.some(v=>v.kind==='planning'&&v.id===id&&v.projectId===projectId))conflict();
 const verified=inspectVisual(fresh.projectById.get(projectId),r,fresh.routedVisuals.get(id));
 if(verified.releaseKey!==releaseKey||fresh.releases.has(verified.key))conflict();
 const releasedAt=new Date().toISOString();
 const item={key:verified.key,revision:r.revision,reservedAt:r.execution.reservedAt,id,projectId,pageId:r.context.pageId,projectName:detail.projectName,pageName:detail.pageName,
  attemptId:r.context.attemptId,approvalId:r.context.approvalId,executorId:r.execution.executorId,targetThreadId:r.targetThreadId,
  startedAt:detail.startedAt,expiresAt:r.responseWait.expiresAt,releasedAt,durationMs:Date.parse(releasedAt)-Date.parse(detail.startedAt),
  overdueMs:Date.parse(releasedAt)-Date.parse(r.responseWait.expiresAt),
  evidence:detail.reason,reason:reason.trim(),result:'已解除并发占用'};
 const directory=auditDirectory(service);
 await mkdir(directory,{recursive:true});
 const temp=join(directory,randomUUID()+'.tmp');
 await writeFile(temp,JSON.stringify(item),{flag:'wx',mode:0o600});
 await rename(temp,join(directory,item.key+'.json'));
 return {released:true,release:auditView(item,fresh.planning)};
}
