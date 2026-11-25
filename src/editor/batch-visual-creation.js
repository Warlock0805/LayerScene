import { randomUUID } from 'node:crypto';
import { digest } from './reference-planning.js';
import { COMPONENT_PAGE_SCOPE, visualPageItems, visualPageState, visualStoppedBeforeExecution } from './page-state.js';
import { assertVisualCandidateReviewed, visualArtifact } from './visual-preservation.js';
import { withWorkflowAdmission } from './workflow-task-control.js';

const copy=v=>structuredClone(v);
const now=()=>new Date().toISOString();
const terminal=new Set(['completed','failed','result-rejected','closed']);
const fields=new Set(['width','height','detailTarget','preservation','functions','visualRequirements','creationControls','referenceBindings','referenceResolutions','savedStyleId','scope','maxCalls','stopCondition']);
export function createBatchVisualCreation(service,visual,planning) {
 const operations=new Map();
 const fail=(message,status=400)=>{throw service.editError(message,status);};
 const all=id=>service.current(id).batchVisualCreation?.batches??[];
 const imported=(id,batchId)=>{
  const project=service.current(id);
  if(batchId===COMPONENT_PAGE_SCOPE)return {id:batchId,items:visualPageItems(project)};
  const b=project.imageImport?.batches.find(b=>b.id===batchId);
  if(!b)fail('未找到图片导入批次',404);
  return b;
 };
 const find=(id,batchId)=>{imported(id,batchId);const b=all(id).find(b=>b.batchId===batchId);if(!b)fail('请先保存批次创作设置',409);return b;};
 const superseded=(id,r)=>all(id).some(b=>b.reviews.some(v=>v.supersedesReviewId===r.id));
 const reviewFor=(id,input)=>{const b=find(id,input.batchId),r=b.reviews.find(r=>r.id===input.reviewId);if(!r)fail('未找到批量创作总览',404);return r;};
 const save=async id=>{service.current(id).revision++;await service.save(id);};
 const queued=async(id,fn)=>{const previous=operations.get(id)??Promise.resolve(),pending=previous.catch(()=>{}).then(fn);operations.set(id,pending);try{return await pending;}finally{if(operations.get(id)===pending)operations.delete(id);}};
 const locked=(id,fn)=>queued(id,()=>service.candidateOperation(id,fn));
 function checkedSettings(value,partial=false) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!fields.has(k)))fail('批量创作设置包含无效字段');
  if(value.creationControls&&(Object.keys(value.creationControls).some(k=>!['style','layout','layoutRequirements','text','instructions'].includes(k))||['style','layout','text'].some(k=>value.creationControls[k]!==undefined&&!['preserve','change'].includes(value.creationControls[k]))))fail('请选择风格与布局各自的保留或修改方式');
  for(const key of ['width','height'])if(value[key]!==undefined&&(!Number.isInteger(value[key])||value[key]<1||value[key]>8192))fail('目标尺寸须为1至8192的整数');
  for(const key of ['functions','visualRequirements','scope','stopCondition'])if(value[key]!==undefined&&(typeof value[key]!=='string'||value[key].length>10000))fail('创作要求须为10000字以内的文字');
  if(!partial&&(!value.scope?.trim()||!value.stopCondition?.trim()))fail('请填写逐图探索范围与停止条件');
  if((!partial||value.maxCalls!==undefined)&&(!Number.isInteger(value.maxCalls)||value.maxCalls<1||value.maxCalls>20))fail('每图调用上限须为1至20的整数');
  return copy(value);
 }
 function sourceFor(b,item) {return {batchId:b.id,itemId:item.id,pageId:item.pageId,referenceId:item.referenceId,sha256:item.source.sha256};}
 function checkSource(id,source) {
  const batch=imported(id,source.batchId),item=batch.items.find(i=>i.id===source.itemId);
  if(!item||item.status!=='imported'||digest(sourceFor(batch,item))!==digest(source)||!service.current(id).pages.some(p=>p.id===source.pageId))fail('批次来源界面或原图已变化，请重新审阅本项',409);
 }
 function memberState(id,m,{autoRepair=false,cancelledAt}={}) {
  if(m.priorRequestId)return {...copy(m),status:'blocked',error:'此图已有任务，先查看原请求。',candidates:[]};
  const p=service.current(id),s=p.visualDrafts??{};
  const attempt=autoRepair&&m.approvalId?s.attempts?.findLast(a=>a.approvalId===m.approvalId):s.attempts?.find(a=>a.requestId===m.requestId);
  const requestId=attempt?.requestId??m.requestId,request=s.requests?.find(r=>r.requestId===requestId);
  const candidates=(s.candidates??[]).filter(c=>c.approvalId===m.approvalId&&c.pageId===m.source.pageId);
  const selection=visualPageState(p,m.source.pageId).selection;
  const closed=visualStoppedBeforeExecution(p,requestId)||cancelledAt&&!attempt&&!m.submittedAt;
  const waitingReview=candidates.some(c=>c.requestId===requestId&&c.awaitingCanvasReview);
  const status=closed?'closed':waitingReview&&request?.status!=='running'?'completed':
   request?.status??attempt?.status??(m.submittedAt?'unknown':m.dispatchError?'failed':m.approvalId?'approved':'review');
  const error=closed?null:waitingReview&&status==='running'?'原图与完整返回已保存，正在等待独立审核':
   request?(request.error??(request.application?.status==='auto-repair-scope-changed'?request.application.message:null)):(attempt?.error??m.dispatchError??null);
  const repairPending=autoRepair&&request?.application?.status==='review-failed'&&visual.automaticRepairInput(id,m.source.pageId)?.context.autoRepairOf===requestId;
  return {...copy(m),selection:candidates.some(c=>c.id===selection?.candidateId)?copy(selection):undefined,status,...(repairPending?{repairPending}:{}),...(request?.execution?{execution:copy(request.execution)}:{}),...(request?.targetThreadId?{targetThreadId:request.targetThreadId}:{}),error,candidates:copy(candidates),callsUsed:(s.attempts??[]).filter(a=>a.approvalId===m.approvalId&&a.dispatchedAt).length};
 }
 const viewReview=(id,r)=>({...copy(r),members:r.members.map(m=>memberState(id,m,r))});
 const state=id=>({batches:all(id).map(b=>({...copy(b),reviews:b.reviews.map(r=>viewReview(id,r))}))});
 const matchesDraft=(draft,batchId,reviewId)=>draft.operation.path.endsWith('/batch-visual/advance')&&
  draft.operation.input.batchId===batchId&&draft.operation.input.reviewId===reviewId;
 const isActive=member=>member.repairPending||['submitting','queued','running','dispatched','unknown'].includes(member.status);
 const canCancel=(r,members)=>!r.cancelledAt&&(members.some(m=>isActive(m)||['review','approved'].includes(m.status)||m.status==='failed'&&!m.submittedAt)||
  r.phase==='representative'&&!r.adoption&&members.some(m=>m.candidates.length));
 function management(id,drafts){
  return {reviews:all(id).flatMap(b=>b.reviews.map(r=>{
   const members=r.members.map(m=>memberState(id,m,r)),draft=drafts.find(d=>matchesDraft(d,b.batchId,r.id));
   const active=members.filter(isActive).length,placed=members.filter(m=>m.candidates.some(c=>c.canvasPlacement)).length,
    waiting=members.filter(m=>['approved','review'].includes(m.status)).length,
    results=members.filter(m=>m.candidates.length).length,failed=members.filter(m=>['failed','blocked','unknown'].includes(m.status)||
     m.status==='completed'&&!m.repairPending&&m.candidates.at(-1)?.canvasReview?.status==='failed').length;
   const reason=draft?.preparation?.message??draft?.message;
   const checking=draft?.stage==='preparing'&&!['blocked','unknown','failed'].includes(draft.preparation?.status);
   const status=r.cancelledAt?'cancelled':superseded(id,r)||r.adoption?'continued':checking?'checking':
    active?'running':waiting&&reason?'needs-attention':
    !r.confirmedAt?'unconfirmed':waiting?'ready':failed||r.canvasOperationId&&placed<members.length?'needs-attention':'completed';
   return {id:r.id,batchId:b.batchId,createdAt:r.createdAt,phase:r.phase,quick:!!r.canvasOperationId,status,canCancel:canCancel(r,members),
    counts:{total:members.length,active,placed,waiting,results,failed},plannedCount:r.plannedItemIds.length,totalMaxCalls:r.totalMaxCalls,
    callsUsed:members.reduce((total,m)=>total+(m.callsUsed??0),0),...(reason&&waiting&&!r.cancelledAt?{reason}:{})};
  })).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
 }
 const result=(id,batchId,r)=>({project:copy(service.current(id)),batch:state(id).batches.find(b=>b.batchId===batchId),...(r?{review:viewReview(id,r)}:{})});
 const effectiveSettings=(settings,override={})=>({...settings,...override,creationControls:{...settings.creationControls,...override.creationControls}});
 function memberInput(id,item,effective){
  const page=service.pageFor(service.current(id),item.pageId);
  const {width,height}=page.canvasSizeOverride??item.source;
  return {pageId:page.id,width,height,functions:'实际查看原图并保留其中全部页面功能、普通文字与数值。',...effective,structureReferenceId:item.referenceId};
 }
 async function settings(id,input) {return locked(id,async()=>{
  const importedBatch=imported(id,input.batchId),settings=checkedSettings(input.settings),overrides=input.overrides??{};
  if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))fail('单图覆盖设置无效');
  for(const [itemId,value] of Object.entries(overrides)){if(!importedBatch.items.some(i=>i.id===itemId&&i.status==='imported'))fail('单图覆盖必须属于成功导入的图片');checkedSettings(value,true);}
  for(const item of importedBatch.items.filter(i=>i.status==='imported'&&
   (input.batchId!==COMPONENT_PAGE_SCOPE||i.referenceId&&input.itemIds?.includes(i.id))))
   await visual.validateInput(id,memberInput(id,item,effectiveSettings(settings,overrides[item.id])));
  const p=service.current(id);p.batchVisualCreation??={batches:[]};let b=all(id).find(b=>b.batchId===input.batchId);
  const before=b?copy(b):null;
  if(!b){b={batchId:input.batchId,reviews:[]};p.batchVisualCreation.batches.push(b);}
  Object.assign(b,{settings,overrides:copy(overrides),updatedAt:now()});
  try{await save(id);}catch(e){if(before)Object.assign(b,before);else p.batchVisualCreation.batches=p.batchVisualCreation.batches.filter(v=>v!==b);throw e;}
  return result(id,input.batchId);
 });}
 async function buildReview(id,b,ids,{phase,plannedItemIds=ids,representative,settings=b.settings,overrides=b.overrides,styleReferenceId,plannedSources,supersedesReviewId,canvasOperationId}={}) {
  const sourceBatch=imported(id,b.batchId),members=[];
  for(const itemId of ids){
   const item=sourceBatch.items.find(i=>i.id===itemId&&i.status==='imported');if(!item)fail('仅成功导入的图片可进行批量创作');
   const p=service.current(id),pending=p.visualDrafts?.attempts?.find(a=>a.context?.pageId===item.pageId&&!terminal.has(a.status)&&!visualStoppedBeforeExecution(p,a.requestId));
   if(pending){
    if(!canvasOperationId||!pending.requestId)fail(`${item.name} 原请求仍在途或结果未知，请先核对原调用`,409);
    members.push({itemId,name:item.name,source:sourceFor(sourceBatch,item),priorRequestId:pending.requestId});
    continue;
   }
   const effective=effectiveSettings(settings,overrides[itemId]);
   if(styleReferenceId){
    effective.referenceBindings=[...(effective.referenceBindings??[]).filter(b=>!(b.referenceId===styleReferenceId&&b.purpose==='style'&&b.scope==='整个界面')),{referenceId:styleReferenceId,purpose:'style',scope:'整个界面',notes:'沿用已采用代表界面的配色、造型、材质与效果；本图功能、文字和布局遵循本图原始输入及冻结要求'}];
    effective.referenceResolutions=[...(effective.referenceResolutions??[]).filter(r=>!(r.purpose==='style'&&r.scope==='整个界面')),{referenceId:styleReferenceId,purpose:'style',scope:'整个界面'}];
   }
   checkedSettings(effective);const value=memberInput(id,item,effective);
   await visual.saveInput(id,value);
   members.push({itemId,name:item.name,source:sourceFor(sourceBatch,item),effective:copy(effective),input:copy(visualPageState(service.current(id),item.pageId).input),requestId:randomUUID()});
  }
  const r={id:randomUUID(),createdAt:now(),phase,...(canvasOperationId?{canvasOperationId,autoRepair:true}:{}),...(supersedesReviewId?{supersedesReviewId}:{}),plannedItemIds:copy(plannedItemIds),...(plannedSources?{plannedSources:copy(plannedSources)}:{}),settings:copy(settings),overrides:copy(overrides),...(representative?{representative:copy(representative)}:{}),totalMaxCalls:members.reduce((n,m)=>n+(m.effective?.maxCalls??0),0),members};r.digest=digest(r);
  b.reviews.push(r);try{await save(id);}catch(e){b.reviews=b.reviews.filter(v=>v!==r);throw e;}return r;
 }
 async function review(id,input) {return locked(id,async()=>{
  const b=find(id,input.batchId),ids=input.itemIds;
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)fail('请明确选择本次创作图项');
  const canvasOperationId=input.canvasOperationId;
  let canvasSettings;
  if(canvasOperationId!==undefined){
   if(typeof canvasOperationId!=='string'||!/^[-a-f0-9]{36}$/.test(canvasOperationId)||!['direct','saved-style'].includes(input.mode)||input.continuationReviewId)
    fail('直接生图须选择所选图片或已保存风格');
   canvasSettings=checkedSettings(input.canvasSettings);
   const previous=b.reviews.find(review=>review.canvasOperationId===canvasOperationId);
   if(previous){
    if(previous.phase!==input.mode||digest(previous.plannedItemIds)!==digest(ids)||digest(previous.settings)!==digest(canvasSettings))
     fail('原生图范围已变化，请核对已保存批次',409);
    return result(id,input.batchId,previous);
   }
  }
  if(input.continuationReviewId){
   const previous=reviewFor(id,{batchId:input.batchId,reviewId:input.continuationReviewId});
   if(previous.phase!=='remaining'||previous.confirmedAt||superseded(id,previous))fail('剩余范围已有更新或批准，请返回当前总览核对',409);
   if(ids.some(itemId=>!previous.members.some(m=>m.itemId===itemId)))fail('剩余范围不包含代表界面或其他批次成员',409);
   for(const m of previous.members)checkSource(id,m.source);
   const r=await buildReview(id,b,ids,{phase:'remaining',representative:previous.representative,styleReferenceId:previous.representative.referenceId,supersedesReviewId:previous.id});
   return result(id,input.batchId,r);
  }
  const settings=canvasSettings??b.settings,overrides=canvasSettings?{}:b.overrides;
  const hasSavedStyle=ids.every(itemId=>effectiveSettings(settings,overrides[itemId]).savedStyleId);
  const mode=input.mode??(hasSavedStyle?'saved-style':'representative');
  if(!['representative','direct','saved-style'].includes(mode))fail('请选择先确认代表界面、直接批量或已有满意风格');
  if(mode==='saved-style'&&!hasSavedStyle)fail('请先为本批次选择已保存风格');
  const items=imported(id,input.batchId).items;
  const selected=ids.map(itemId=>items.find(i=>i.id===itemId&&i.status==='imported'));
  if(selected.some(item=>!item))fail('所选界面已删除或缺少原图，请重新选择');
  for(const item of selected){
   if(item.source.kind==='asset')await planning.upload(id,{pageId:item.pageId,name:item.source.name,role:'structure',versionId:item.source.id});
  }
  const representativeItemId=input.representativeItemId??ids[0];
  if(mode==='representative'&&!ids.includes(representativeItemId))fail('代表界面必须属于所选范围');
  const plannedSources=mode==='representative'?ids.map(itemId=>sourceFor(imported(id,input.batchId),imported(id,input.batchId).items.find(i=>i.id===itemId))):undefined;
  const r=await buildReview(id,b,mode==='representative'?[representativeItemId]:ids,
   {phase:mode,plannedItemIds:ids,plannedSources,canvasOperationId,settings,overrides});
  return result(id,input.batchId,r);
 });}
 async function adopt(id,input) {return locked(id,async()=>{
  const b=find(id,input.batchId),r=reviewFor(id,input),m=r.members[0];
  if(r.cancelledAt)fail('批量任务已取消。',409);
  if(r.phase!=='representative'||input.confirmed!==true||input.reviewDigest!==r.digest||typeof input.confirmationEvidence!=='string'||!input.confirmationEvidence.trim()||input.confirmationEvidence.length>2000)fail('请明确采用代表界面的具体视觉版本，并审阅剩余范围及预算',409);
  const reviewedCandidate=memberState(id,m).candidates.find(c=>c.id===input.candidateId);if(reviewedCandidate)assertVisualCandidateReviewed(service,id,reviewedCandidate);
  if(r.adoption){if(r.adoption.candidateId!==input.candidateId)fail('本次代表方向已采用另一视觉版本，请核对原批次',409);return result(id,input.batchId,b.reviews.find(v=>v.id===r.adoption.remainingReviewId)??r);}
  const prior=b.reviews.find(v=>v.phase==='remaining'&&v.representative?.reviewId===r.id);
  if(prior){if(prior.representative.candidateId!==input.candidateId)fail('本次代表方向已采用另一视觉版本，请核对原批次',409);r.adoption={...copy(prior.representative),remainingReviewId:prior.id};await save(id);return result(id,input.batchId,prior);}
  const candidate=memberState(id,m).candidates.find(c=>c.id===input.candidateId);
  if(!candidate||visualPageState(service.current(id),m.source.pageId).selection?.candidateId!==candidate.id)fail('请先预览并明确选用代表界面的具体视觉版本',409);
  assertVisualCandidateReviewed(service,id,candidate);
  for(const source of r.plannedSources)checkSource(id,source);
  const image=await visual.image(id,candidate.id);
  await planning.upload(id,{name:'代表界面风格.png',role:'style',png:image.toString('base64')});
  const ref=planning.state(id).references.at(-1),representative={reviewId:r.id,itemId:m.itemId,name:m.name,version:memberState(id,m).candidates.findIndex(c=>c.id===candidate.id)+1,pageId:m.source.pageId,candidateId:candidate.id,sha256:visualArtifact(candidate).sha256,referenceId:ref.id,confirmationEvidence:input.confirmationEvidence,adoptedAt:now()},remaining=r.plannedItemIds.filter(itemId=>itemId!==m.itemId);
  const next=remaining.length?await buildReview(id,b,remaining,{phase:'remaining',representative,settings:r.settings,overrides:r.overrides,styleReferenceId:ref.id}):null;
  r.adoption={...representative,remainingReviewId:next?.id??null};await save(id);
  return result(id,input.batchId,next??r);
 });}
 async function approve(id,input) {return locked(id,async()=>{
  const r=reviewFor(id,input);if(r.cancelledAt)fail('批量任务已取消。',409);if(superseded(id,r))fail('本总览已更新，请核对新的剩余范围与预算',409);if(input.confirmed!==true||input.reviewDigest!==r.digest||typeof input.authorizationEvidence!=='string'||!input.authorizationEvidence.trim()||input.authorizationEvidence.length>2000)fail('请在总览明确确认逐图范围、总调用上限与停止条件',409);
  if(r.confirmedAt)return result(id,input.batchId,r);
  const ready=r.members.filter(m=>!m.priorRequestId);
  for(const m of ready){checkSource(id,m.source);if(visualPageState(service.current(id),m.source.pageId).input?.digest!==m.input.digest)fail('单图输入已变化，请重新生成总览',409);}
  // 总览只将各图额度分配到各自既有批准，不把批次合计重复授予每项。
  const s=service.current(id).visualDrafts,before=s.approvals.length;
  try{
   for(const m of ready){await visual.approve(id,{pageId:m.source.pageId,inputDigest:m.input.digest,...m.effective,canvasLayer:!!r.canvasOperationId,autoRepair:r.autoRepair===true,actor:'user',purpose:'production',authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:input.authorizationEvidence});m.approvalId=s.approvals.at(-1).id;}
   r.confirmedAt=now();r.authorizationEvidence=input.authorizationEvidence;await save(id);
  }catch(e){s.approvals.splice(before);for(const m of r.members)delete m.approvalId;delete r.confirmedAt;delete r.authorizationEvidence;await service.save(id).catch(()=>{});throw e;}
  return result(id,input.batchId,r);
 });}
 async function advance(id,input,submit) {return locked(id,async()=>{
  const r=reviewFor(id,input);if(r.cancelledAt)fail('批量任务已取消。',409);if(!r.confirmedAt)fail('请先在总览一次确认本批次范围与预算',409);
  for(const m of r.members.filter(m=>!m.priorRequestId&&(!input.readyPageIds||input.readyPageIds.includes(m.source.pageId)))){
   if(r.cancelledAt)break;
   const s=service.current(id).visualDrafts;
   // 已有原请求（含失败或未知）只核对；恢复不另起调用。
   if(m.submittedAt||s.requests.some(q=>q.requestId===m.requestId)||s.attempts.some(a=>a.requestId===m.requestId))continue;
   try{checkSource(id,m.source);await submit({requestId:m.requestId,text:`批量创作：${m.name}；${m.effective.scope}`,context:{projectId:id,pageId:m.source.pageId,inputDigest:m.input.digest,approvalId:m.approvalId}});delete m.dispatchError;m.submittedAt??=now();}
   catch(e){if(e.conversationWait&&!r.canvasOperationId)throw e;m.dispatchError=e.message;}
   await save(id);
  }
  return result(id,input.batchId,r);
 });}
 async function cancel(id,input){
  if(input.confirmed!==true)fail('请确认要取消的批量任务。',409);
  return withWorkflowAdmission(service,id,async()=>{
   const r=reviewFor(id,input);
   if(!r.cancelledAt){
    if(!canCancel(r,r.members.map(m=>memberState(id,m,r))))fail('本批任务已结束，可查看原结果。',409);
    r.cancelledAt=now();
    try{await save(id);}catch(error){delete r.cancelledAt;throw error;}
   }
   return {approvalIds:r.members.map(m=>m.approvalId).filter(Boolean)};
  });
 }
 async function select(id,input) {return queued(id,async()=>{
  const r=reviewFor(id,input),choices=input.selections;
  if(input.confirmed!==true||!Array.isArray(choices)||!choices.length||new Set(choices.map(c=>c.itemId)).size!==choices.length||typeof input.confirmationEvidence!=='string'||!input.confirmationEvidence.trim())fail('请明确选择各图候选并一次确认选用');
  const pairs=choices.map(c=>{const m=r.members.find(m=>m.itemId===c.itemId),candidate=m&&memberState(id,m).candidates.find(v=>v.id===c.candidateId);if(!candidate)fail('候选必须属于总览中的对应图项',409);checkSource(id,m.source);return {m,candidate};});
  for(const {m,candidate} of pairs){
   assertVisualCandidateReviewed(service,id,candidate);
   if(service.current(id).visualDrafts.attempts.some(a=>a.context?.pageId===m.source.pageId&&a.inputDigest!==m.input.digest&&!terminal.has(a.status)))fail('该图另有在途或未知请求，请先核对原调用再选用历史候选',409);
   await visual.image(id,candidate.id);
  }
  for(const {m,candidate} of pairs){
   if(visualPageState(service.current(id),m.source.pageId).input?.digest!==m.input.digest)await visual.restoreInput(id,{pageId:m.source.pageId,candidateId:candidate.id});
   await visual.select(id,{pageId:m.source.pageId,candidateId:candidate.id,inputDigest:m.input.digest,actor:'user',confirmationEvidence:input.confirmationEvidence});
   m.selection=copy(visualPageState(service.current(id),m.source.pageId).selection);await save(id);
  }
  return result(id,input.batchId,r);
 });}
 return {state,management,cancel,matchesDraft,settings,review,adopt,approve,advance,select};
}
