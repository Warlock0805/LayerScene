import {createHash,randomUUID} from 'node:crypto';
import {renameSync} from 'node:fs';
import {mkdir,readFile,readdir,writeFile,unlink} from 'node:fs/promises';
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

// 只比较可持久化的执行证据。运行时令牌、计时器与保存中的 Promise 不属于执行身份。
function executionIdentity(r){
 const {context:c,execution:e}=r;
 return {id:r.requestId,projectId:c.projectId,pageId:c.pageId,attemptId:c.attemptId,approvalId:c.approvalId,
  targetThreadId:r.targetThreadId,executorId:e?.executorId,reservedAt:e?.reservedAt,startedAt:e?.startedAt,
  evidenceDigest:createHash('sha256').update(JSON.stringify([e?.startEvidence,r.responseWait?.handoffReceived?.receivedAt])).digest('hex')};
}

function sameEvidence(record,r){
 if(!record||record.pendingReturn||record.persistenceError||record.response||record.result||record.processing||!record.context)return false;
 const evidence=v=>[executionIdentity(v),v.revision,v.status,v.reasonCode,v.lastConfirmedStatus,v.context.kind,v.context.requestDigest,
  v.execution?.state,v.execution?.endedAt,v.execution?.startEvidence,v.execution?.coordinatorThreadId,v.responseWait,v.conversation?.hostId,
  v.conversation?.workspaceId,v.conversation?.targetThreadId,v.application?.status,v.application?.dispatchGranted,v.application?.attemptId];
 return isDeepStrictEqual(evidence(record),evidence(r));
}

function executionKey(r,attempt){
 return createHash('sha256').update(JSON.stringify([executionIdentity(r),attempt.dispatchedAt])).digest('hex');
}

function inspectVisual(project,r,routed){
 const {execution:e,context:c,responseWait:w}=r;
 if(r.status!=='unknown'||r.reasonCode!=='response-timeout')return {reason:'原执行尚未结束，等待原请求回执。'};
 if(!r.application?.dispatchGranted)return {reason:'原请求超时，尚未核实图片调用许可。'};
 const attempt=project?.visualDrafts?.attempts.find(a=>a.id===c.attemptId);
 const times=[w?.handoffReceived?.receivedAt,e?.reservedAt,e?.startedAt,attempt?.dispatchedAt,w?.expiresAt].map(value=>{
  const time=Date.parse(value);
  return Number.isFinite(time)&&new Date(time).toISOString()===value?time:NaN;
 });
 if(!timedOutVisual(r,project)||r.application.status!=='dispatch-authorized'||e.state!=='running'||
    ![r.requestId,r.targetThreadId,c.pageId,c.approvalId,e.startEvidence].every(present)||!/^\/root\/[\w-]{1,150}$/.test(e.executorId)||
    !times.every((time,i)=>Number.isFinite(time)&&(!i||time>=times[i-1]))||
    r.pendingReturn||r.persistenceError||r.response||r.result||r.processing||attempt?.status!=='unknown'||attempt.requestId!==r.requestId||
    attempt.context?.pageId!==c.pageId||attempt.approvalId!==c.approvalId||attempt.completedAt||attempt.candidateId||
    !sameEvidence(routed,r)||!sameEvidence(project.visualDrafts.requests.find(v=>v.requestId===r.requestId),r))
  return {reason:'原执行、签收或图片调用记录不完整或已变化，需核对原请求。'};
 if(Date.now()-times.at(-1)<=day)return {reason:'原执行回执超时，超过 24 小时后可核对异常占用。'};
 const key=executionKey(r,attempt);
 return {key,releaseKey:createHash('sha256').update(JSON.stringify([key,r.revision,w.expiresAt])).digest('hex')};
}

// 只共享查看期间正在执行的历史查询。解除确认始终单独核验。
const inspections=new WeakMap();
async function describeVisual(service,project,r,routed,viewLimit){
 const check=inspectVisual(project,r,routed);
 if(!check.releaseKey)return check;
 const inspect=()=>service.checkMissingVisualExecutor?.(r.targetThreadId,{receivedAt:Date.parse(r.responseWait.handoffReceived.receivedAt),
  startedAt:Date.parse(r.execution.startedAt),marker:'LAYERSCENE_VISUAL_EXECUTOR '+r.requestId+' '+r.context.attemptId});
 let reason;
 try{
  if(!viewLimit)reason=await inspect();
  else{
   const active=inspections.get(service)??new Map();
   inspections.set(service,active);
   if(!active.has(check.releaseKey)){
    if(active.size>=viewLimit)return {reason:'正在核对其他执行的历史，请稍后刷新名额。'};
    active.set(check.releaseKey,Promise.resolve().then(inspect).finally(()=>active.delete(check.releaseKey)));
   }
   reason=await active.get(check.releaseKey);
  }
 }catch{return {reason:'无法核验本机原生记录，保留占用。'};}
 if(reason!==true)return {reason:reason||'暂时无法核验原生聊天和执行记录。'};
 return {releaseKey:check.releaseKey,reason:'回执超时已超过 24 小时，原主聊天、执行者及聊天历史均缺失，无法确认执行已结束。'};
}

async function describeSlot(service,slot,snapshot,viewLimit){
 const {projectById,planning,routedVisuals}=snapshot;
 const project=projectById.get(slot.projectId);
 const record=slot.kind==='planning'?planning.get(slot.id):null;
 const task=slot.kind==='component-call'?project?.componentGeneration?.tasks.find(v=>v.id===slot.id):null;
 const image=slot.kind==='component-image'?project?.componentImageCoordination?.images.find(v=>v.id===slot.id):null;
 const attempt=slot.kind==='visual'?project?.visualDrafts?.attempts.find(v=>v.id===slot.id):null;
 const pageId=record?.context.pageId??task?.pageId??image?.pageId??attempt?.context?.pageId;
 const startedAt=record?.execution.startedAt??task?.request?.execution?.startedAt??image?.owner?.startedAt??attempt?.startedAt??attempt?.dispatchedAt??null;
 const info=record?.context.kind==='visual-draft'?await describeVisual(service,project,record,routedVisuals.get(slot.id),viewLimit):
  {reason:slot.state==='running'?'原执行已开始，等待回执。':'已预留执行名额，原请求仍待核对。'};
 const requestId=record?.requestId??task?.requestId??attempt?.requestId??image?.owner?.handoff?.requestId??
  (image?.members?.length===1?image.members[0].requestId:null);
 return {...slot,requestId,projectName:project?.name??'工程待核对',pageName:project?.pages.find(v=>v.id===pageId)?.name??'界面待核对',
  expiresAt:record?.responseWait?.expiresAt??null,
  startedAt,state:record?.status==='unknown'?'unknown':slot.state,...info};
}

export async function describeOccupancy(service,viewerId,snapshot){
 if(!snapshot.projectById.has(viewerId))throw new ProjectError('请先选择查看名额的工程。',404);
 const {limit,available,occupied}=snapshot;
 const details=[];
 for(let i=0;i<occupied.length;i+=limit)
  details.push(...await Promise.all(occupied.slice(i,i+limit).map(slot=>describeSlot(service,slot,snapshot,limit))));
 return {limit,available,occupied:details,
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
 return Object.entries(executionIdentity(r)).every(([key,value])=>release[key]===value);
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

export async function confirmRelease(service,viewerId,body,load,liveRequest){
 const {id,projectId,releaseKey,reason,confirmed}=body??{};
 if(confirmed!==true||!present(reason)||reason.trim().length>200||!present(id)||!present(projectId)||!present(releaseKey))conflict();
 const before=await load();
 const slot=before.occupied.find(v=>v.kind==='planning'&&v.id===id&&v.projectId===projectId);
 if(!slot||!before.projectById.has(viewerId))conflict();
 const detail=await describeSlot(service,slot,before);
 if(!detail.releaseKey||detail.releaseKey!==releaseKey)conflict();
 const r=before.planning.get(id);
 const verified=inspectVisual(before.projectById.get(projectId),r,before.routedVisuals.get(id));
 if(verified.releaseKey!==releaseKey)conflict();
 const releasedAt=new Date().toISOString();
 const item={key:verified.key,revision:r.revision,...executionIdentity(r),projectName:detail.projectName,pageName:detail.pageName,
  expiresAt:r.responseWait.expiresAt,releasedAt,durationMs:Date.parse(releasedAt)-Date.parse(detail.startedAt),
  overdueMs:Date.parse(releasedAt)-Date.parse(r.responseWait.expiresAt),
  evidence:detail.reason,reason:reason.trim(),result:'已解除并发占用'};
 const directory=auditDirectory(service);
 await mkdir(directory,{recursive:true});
 const temp=join(directory,randomUUID()+'.tmp');
 await writeFile(temp,JSON.stringify(item),{flag:'wx',mode:0o600});
 try{
  // 原生核验和暂存期间可能已经收到回执。发布前复查持久化记录与桥接中的实时请求，
  // 末次检查到同目录重命名之间不再让出事件循环，避免迟到回执与名额锁互等。
  const fresh=await load(),latest=fresh.planning.get(id),live=liveRequest();
  if(!latest||fresh.releases.has(item.key)||!fresh.occupied.some(v=>v.kind==='planning'&&v.id===id&&v.projectId===projectId)||
     inspectVisual(fresh.projectById.get(projectId),latest,fresh.routedVisuals.get(id)).releaseKey!==releaseKey||
     (live&&!sameEvidence(live,latest)))conflict();
  renameSync(temp,join(directory,item.key+'.json'));
  return {released:true,release:auditView(item,fresh.planning)};
 }catch(error){
  await unlink(temp).catch(()=>{});
  throw error;
 }
}
