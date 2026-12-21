import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {batchVisualRetryControls} from './page-state.js';
import {analysisStage,analysisTarget,taskControlFor} from './workflow-task-control.js';

const pending=new Set(['reserved','queued','running','unknown','submitting','dispatched','permission_consumed','sending','creating']);
const mentions=(value,id)=>!!value&&typeof value==='object'&&(value.id===id||value.referenceId===id||value.structureReferenceId===id||(Array.isArray(value.referenceIds)&&value.referenceIds.includes(id))||Object.values(value).some(v=>v&&typeof v==='object'&&mentions(v,id)));
function queuedVisualWork(project){
 const reviews=(project.batchVisualCreation?.batches??[]).flatMap(batch=>batch.reviews);
 if(!reviews.length)return [];
 const superseded=new Set(reviews.map(review=>review.supersedesReviewId).filter(Boolean));
 const submitted=new Set([...(project.visualDrafts?.requests??[]),...(project.visualDrafts?.attempts??[])].map(item=>item.requestId));
 const queued=[];
 for(const review of reviews){
  const queue=review.dispatchQueue;
  if(!queue||review.cancelledAt||superseded.has(review.id))continue;
  for(const member of review.members){
   const pageId=member.source.pageId;
   if(!queue.pageIds.includes(pageId)||member.dispatchError)continue;
   const requestId=batchVisualRetryControls(project,member.approvalId).at(-1)?.batchRetry.requestId??member.requestId;
   if(submitted.has(requestId))continue;
   const unconfirmed=requestId===member.requestId&&member.submittedAt||queue.sendingId===requestId;
   queued.push({source:member.source,input:member.input,pageId,requestId,status:unconfirmed?'unknown':'queued',createdAt:queue.authorizedAt});
  }
 }
 return queued;
}

export function pendingResourceWork(p,referenceId,{matches,includePendingReturns=false,allowQueued=false}={}){
 const archivedRequests=new Set(p.portableRecovery?.requestIds??[]),archivedTasks=new Set(p.portableRecovery?.taskIds??[]),result=[];
 const knownRequests=[...(p.referencePlanning?.requests??[]),...(p.instanceEditing?.requests??[]),...(p.visualDrafts?.requests??[])];
 const mirrors=(p.continuousCreation?.analyses??[]).filter(a=>!knownRequests.some(r=>r.requestId&&r.requestId===a.requestId));
 const finishedComponents=new Set(['delivered','applied','adopted','candidate','conflict','completed','blocked_undispatched']);
 const pages=[...(p.pages??[]),...(p.deletedPages??[]).map(r=>r.page)];
 for(const [kind,records] of [['组件分析',p.referencePlanning?.requests],['对象修改',p.instanceEditing?.requests],['整体视觉稿',p.visualDrafts?.requests],['整体视觉稿',p.visualDrafts?.attempts],['批量界面设计',includePendingReturns?queuedVisualWork(p):[]],['整套UI规划',p.suitePlanning?.requests],['组件制作',p.componentGeneration?.tasks],['组件分析',mirrors],['订阅分析',p.projectDialogue?.tasks]])for(const r of records??[]){
  if(!r||archivedRequests.has(r.requestId)||archivedTasks.has(r.id)||referenceId&&!mentions(r,referenceId)||matches&&!matches(r))continue;
  const unresolved=includePendingReturns&&(r.pendingReturn||r.persistenceError||r.request?.pendingReturn||r.request?.persistenceError||
   r.returnBlock&&!r.returnBlock.resolvedAt||r.lateReturns?.some(value=>value.status==='pending_reconcile')||
   kind==='组件制作'&&['saved_pending_review','reviewed'].includes(r.status));
  if(kind==='组件制作'&&!r.inFlight&&!unresolved&&finishedComponents.has(r.status))continue;
  const state=unresolved?'unknown':r.requestStatus??r.status;if(!r.inFlight&&!pending.has(state))continue;
  if(allowQueued&&state==='queued'&&!r.inFlight&&!r.submittedAt&&!r.dispatchedAt&&!r.request?.inFlight&&
   !['running','unknown','submitting','dispatched'].includes(r.status))continue;
  const dialogue=kind==='订阅分析',requestId=r.requestId??(dialogue?r.id:null);
  if(dialogue&&r.context?.projectId!==p.id)continue;
  if(dialogue&&state==='queued'&&['stopped','replaced'].includes(taskControlFor(p,analysisStage,r.id)?.state))continue;
  if(result.some(item=>requestId&&item.requestId===requestId&&item.kind===kind))continue;
  const pageId=r.context?.pageId??r.inputContext?.pageId??r.pageId,page=pages.find(page=>page.id===pageId);
  const pageIds=dialogue?analysisTarget(r)?.pageIds:undefined;
  const reason=state==='unknown'?'提交或处理结果尚未确认':kind==='批量界面设计'?'已在本地排队，等待派发':r.inFlight||['running','dispatched','permission_consumed'].includes(state)?'正在执行或等待返回':'等待提交或处理';
  result.push({kind,pageId,...(pageIds?{pageIds}:{}),pageName:page?.name??null,name:r.row?.name??null,requestId,reason,status:state,createdAt:r.createdAt,updatedAt:r.updatedAt,canCloseAnalysis:kind==='组件分析'&&state==='unknown'&&r.context?.kind==='reference-analysis'});
 }
 if(!referenceId&&!matches){const bindings=p.conversationBindings;
  for(const [kind,slot] of [['界面设计聊天连接',bindings?.planning],['组件制作聊天连接',bindings?.editing]])for(const c of slot?.creations??[])if(pending.has(c.status))result.push({kind,reason:c.status==='unknown'?'聊天创建结果尚未确认':'正在创建或关联聊天'});
 }
 return result;
}

export async function projectPresence(s,id){
 let value;
 try{value=JSON.parse(await readFile(join(s.directory(id),'.presence.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;value={deleted:false,operations:[]};}
 if(value.deleted)s.deletedProjects.add(id);else s.deletedProjects.delete(id);
 return value;
}
export function projectArchiveId(presence){
 return presence.deleted?(presence.operations?.findLast(entry=>entry.kind==='delete')?.operationId??presence.deletedAt??null):null;
}
function operation(s,records,input,kind){
 if(typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))throw s.editError('需要稳定的删除或恢复操作标识');
 const old=records.find(r=>r.operationId===input.operationId);
 if(old&&(old.kind!==kind||!isDeepStrictEqual(old.input,input)))throw s.editError('此操作标识已有其他内容',409);
 return old;
}
export async function changeProjectPresence(s,id,input,deleted){
 const {purgeReceipt}=await import('./project-purge.js');if(await purgeReceipt(s,id))throw s.editError('工程已永久删除或正在清除文件，不能恢复',404);
 const presence=await projectPresence(s,id),kind=deleted?'delete':'restore';
 const old=operation(s,presence.operations,input,kind);
 if(old)return {id,deleted:presence.deleted};
 const p=s.projects.get(id)??JSON.parse(await readFile(join(s.directory(id),'project.json'),'utf8'));
 if(deleted){
  if(presence.deleted)throw s.editError('工程已在已删除工程中',409);
  if(input.revision!==p.revision)throw s.editError('工程已更新，请重新核对后删除',409);
  if(s.projects.has(id))await s.save(id);
 }else if(!presence.deleted)throw s.editError('工程已经恢复',409);
 if(deleted&&p.revision!==input.revision)throw s.editError('工程已更新，请重新核对后删除',409);
 const next={deleted,...(deleted?{deletedAt:new Date().toISOString()}:{}),operations:[...presence.operations,{operationId:input.operationId,kind,input:structuredClone(input)}]};
 const temporary=join(s.directory(id),`${randomUUID()}.tmp`);
 if(deleted)s.deletedProjects.add(id);
 try{await writeFile(temporary,JSON.stringify(next));await rename(temporary,join(s.directory(id),'.presence.json'));}catch(error){if(!presence.deleted)s.deletedProjects.delete(id);throw error;}
 if(!deleted)s.deletedProjects.delete(id);
 return {id,deleted};
}
export async function changeReferencePresence(s,id,input){
 const p=s.current(id),records=p.referenceOperations??[],kind=input.deleted?'delete':'restore';
 if(p.resourceBatchOperations?.some(r=>r.state==='removing'&&r.input.kind==='reference'&&r.input.resourceIds.includes(input.referenceId)))throw s.editError('此参考图有尚未完成的批量清理，请先按原范围重试',409);
 if(operation(s,records,input,kind)){await s.save(id);return structuredClone(p);}
 if(typeof input.deleted!=='boolean')throw s.editError('请选择删除或恢复参考图');
 if(input.revision!==p.revision)throw s.editError('工程已更新，请重新核对参考图后操作',409);
 const ref=p.referencePlanning?.references.find(r=>r.id===input.referenceId);
 if(!ref)throw s.editError('未找到参考图',404);
 // 可恢复移除只改变新输入的选择范围；冻结任务继续使用保留的原图。
 if(input.deleted)ref.deletedAt=new Date().toISOString();else delete ref.deletedAt;
 (p.referenceOperations??=[]).push({operationId:input.operationId,kind,input:structuredClone(input)});
 p.revision++;await s.save(id);return structuredClone(p);
}
