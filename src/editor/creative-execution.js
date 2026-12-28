import {graded,idleClaim,resumableClaim} from './creative-schedule.js';
import {randomUUID} from 'node:crypto';

export const isCreativeManagement=action=>['popupAudit','layerReview','pause','resume','retry','review','amend','rework','handover','cancelRevision','recheck','reassess','resolve'].includes(action);
const now=()=>new Date().toISOString();
export function executionView(r){
 const e=r.execution;
 return e&&{...e,interrupted:!!e.pending||!r.paused&&Object.values(r.progress).some(x=>x.state==='running'&&!x.reclaim&&!x.waitingReview)&&Date.now()-Date.parse(e.lastActivity)>30*60000};
}
export function executionAccess(r,input,bad){
 const {executor,action,editor}=input,owner=r.execution?.owner;
 const identity=typeof executor==='string'&&/^[\w.-]{3,120}$/.test(executor)?executor:null;
 const same=!!identity&&identity===owner;
 if(action==='status')return {readOnly:!identity||!!r.execution&&!same};
 if(action==='handover'){
  if(!editor||input.confirmed!==true||!r.paused||input.expectedOwner!==(owner??null)||r.execution?.pending)
   bad('请先暂停并核对当前对话，再明确移交。');
  for(const step of Object.values(r.progress))if(step.ticket&&step.state==='running'){
   if(step.callId&&!step.returned)(step.receiptTickets??=[]).push({ticket:step.ticket,owner});
   step.ticket=randomUUID();
  }
  (r.executionHistory??=[]).push({from:owner,at:now(),source:'编辑器用户'});
  r.execution={previous:owner,pending:true,lastActivity:now()};
  return {save:true};
 }
 if(isCreativeManagement(action)){
  if(action!=='pause'&&editor!==true)bad('恢复、重试或人工审核只能由用户在编辑器确认。');
  if(!editor&&!same)bad('请在批量面板中操作，其他对话只读。');
  if(action==='pause'){
   if(!editor&&input.confirmed!==true)bad('仅在用户明确要求暂停时使用 pause --confirmed。');
   const reason=String(input.note||'已暂停后续制作').slice(0,300);
   r.stopReason=reason;
   r.pauseInfo={source:editor?'编辑器用户':identity,reason,at:now(),condition:'核对在途回执，确认后继续'};
   (r.pauseHistory??=[]).push(r.pauseInfo);
  }
  return {};
 }
 if(!identity)bad('执行需要真实对话标识，当前仅可查看任务。');
 if(action==='claim'){
  if(!r.execution?.pending||input.confirmed!==true||identity===r.execution.previous)bad('请由新对话在编辑器明确移交后接管。');
  Object.assign(r.executionHistory.at(-1),{to:identity,claimedAt:now()});
  r.execution={owner:identity,lastActivity:now()};
  return {save:true};
 }
 const step=r.progress[input.pageId];
 if(action==='receipt'&&step?.callId&&step.callId===input.callId&&step.receiptTickets?.some(x=>x.ticket===input.ticket&&x.owner===identity)){
  return {ticket:step.ticket,readOnly:true};
 }
 if(r.execution&&!same)bad('本批次已绑定其他对话或正在移交。可查看进度，接管前请先在编辑器暂停并移交。');
 if(!owner&&!['next','take'].includes(action))bad('旧任务需在编辑器暂停并移交给当前对话。');
 r.execution={owner:identity,lastActivity:now(),pageId:input.pageId,phase:step?.phase};
 return {};
}
export const canRetryFailed=step=>step.state==='failed'&&!(step.phase==='restyle'&&step.used);
export function retryFailed(record,pageIds){
 resumeBatch(record,true);
 record.retryOnly=pageIds;
 for(const id of pageIds){
  const step=record.progress[id];
  step.state='waiting';delete step.reason;delete step.ticket;delete step.defect;
 }
}
export function resumeBatch(record,retry=false){
 if(record.paused){
  if(!retry&&!graded(record)&&record.scope.workflows.design?.version==='project-restyle-v4')
   record.continuation??={at:now(),policy:'graded-v1'};
  if(!retry&&graded(record))for(const [id,s] of Object.entries(record.progress)){
   if(s.retained)continue;
   if(s.recoverFrame){
    s.frameRecovery={candidateId:s.candidateId,reason:s.reason,at:now()};
    Object.assign(s,{state:'running',ticket:randomUUID(),reason:'先同步原回执校正画幅，再审核校正版。'});
    delete s.defect;delete s.drift;
   }
   if(!resumableClaim(s)||record.transfers?.[id]||s.rework||s.deferred)continue;
   if(record.execution?.pending||!idleClaim(s))s.reclaim=true;
   else {s.state='waiting';delete s.ticket;}
  }
  if(record.qualityStopped){record.quality=[];delete record.qualityStopped;}
  record.infrastructure=0;
  delete record.stopReason;
 }
 record.paused=false;
 if(!retry)delete record.retryOnly;
}
export function recordPause(r){
 const source=r.pauseSource;delete r.pauseSource;
 if(!r.paused){delete r.pauseInfo;return;}
 const reason=r.stopReason||'批次已暂停';
 if(r.pauseInfo?.reason===reason)return;
 r.pauseInfo={source:r.qualityStopped?'质量检查':source??'执行保护',reason,at:now(),
  condition:Object.values(r.progress).some(s=>s.unknown)?'先核对原始回执':'核对候选和阻断原因后继续'};
 (r.pauseHistory??=[]).push(r.pauseInfo);
}
