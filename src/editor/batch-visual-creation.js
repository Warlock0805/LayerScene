import {restyleWorkflow,boundRestyleWorkflow} from './batch-restyle-skill.js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { digest } from './reference-planning.js';
import { batchVisualRepairIssues, batchVisualRepairPolicy, batchVisualRetryControls, batchVisualStopCondition, cancelledBatchVisualApproval, canvasReviewHasUnconfirmedRequirements, COMPONENT_PAGE_SCOPE, visualCanvasReviewPending, visualPageItems, visualPageState, visualStoppedBeforeExecution } from './page-state.js';
import { isVisualCandidateRemoved } from './page-state.js';
import { assertVisualCandidateReviewed, visualArtifact } from './visual-preservation.js';
import { saveTaskControl, taskControlFor, withWorkflowAdmission } from './workflow-task-control.js';
import { requestArtifact } from './portable-project.js';
import { frozenVisualStyleReferences } from './visual-drafts.js';
import { approvedStyleBase, batchStylePage, batchStylePlanInstructions, validateBatchStylePlan } from './batch-visual-style.js';

const copy=v=>structuredClone(v);
const now=()=>new Date().toISOString();
const terminal=new Set(['completed','failed','result-rejected','closed']);
const interruptedMessage='Codex 主聊天的最近回合已中断。请在 Codex 核对队列，恢复后继续派发本批。';
const capacityWaitMessage='共享执行名额已满。剩余图项在叠境等待，名额空出后自动继续派发。';
const hostWaitMessage='主聊天正在处理当前回合。剩余图项在叠境排队，回合结束后自动派发。';
const missingHostReadEvidence=/^(?:当前宿主的资料读取权限尚待核验|当前资料尚未由本职责聊天实际读取)/;
const batchWorkflowVersion=2;
const styleBasisFor=input=>digest({savedStyle:input.savedStyle?.digest??null,style:input.creationControls?.style,
 references:(input.referenceBindings??[]).filter(binding=>binding.purpose==='style').map(binding=>[binding.reference.sha256,binding.scope,binding.notes]),
 primary:(input.referenceResolutions??[]).filter(binding=>binding.purpose==='style')});
const fields=new Set(['width','height','detailTarget','preservation','functions','visualRequirements','creationControls','referenceBindings','referenceResolutions','savedStyleId','expectedSavedStyleDigest','scope','maxCalls','stopCondition']);
export function createBatchVisualCreation(service,visual,planning,canEndWaiting,batchStylePlanning) {
 const operations=new Map(),sessionDispatchQueues=new Set(),sessionRetries=new Set();
 // 仅本次服务内登记或明确恢复的队列可自动续派。独立重试只放行所选请求。
 const queueKey=(id,r)=>id+':'+r.id;
 const retryKey=(id,r,requestId)=>queueKey(id,r)+':'+requestId;
 const needsResume=(id,r)=>{
  const q=r.dispatchQueue;
  return !!(q&&!q.error&&!q.interruption&&!q.pausedAt&&!r.cancelledAt&&!sessionDispatchQueues.has(queueKey(id,r))&&
   (q.recoveryChecks?.length||r.members.some(m=>isPendingDispatch(id,r,m)&&
    !sessionRetries.has(retryKey(id,r,currentRequestId(service.current(id),m))))));
 };
 const restartMessage='服务已重开，本批等待继续。请核对原请求后选择「恢复批量任务」。';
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
  if(!partial&&!value.scope?.trim())fail('请填写逐图探索范围');
  if((!partial||value.maxCalls!==undefined)&&(!Number.isInteger(value.maxCalls)||value.maxCalls<1||value.maxCalls>20))fail('每页最多生图次数须为 1 至 20 的整数（含首稿）');
  return {...copy(value),...(!partial||value.stopCondition!==undefined?{stopCondition:batchVisualStopCondition}:{})};
 }
 function sourceFor(b,item,includeState=true) {
  return {batchId:b.id,itemId:item.id,pageId:item.pageId,referenceId:item.referenceId,sha256:item.source.sha256,
   ...(includeState&&item.businessState?{businessState:item.businessState}:{})};
 }
 function checkSource(id,source) {
  const batch=imported(id,source.batchId),item=batch.items.find(i=>i.id===source.itemId);
  if(!item||item.status!=='imported'||digest(sourceFor(batch,item,Object.hasOwn(source,'businessState')))!==digest(source)||!service.current(id).pages.some(p=>p.id===source.pageId))fail('批次来源界面或原图已变化，请重新审阅本项',409);
 }
 const currentRequestId=(p,m)=>batchVisualRetryControls(p,m.approvalId).at(-1)?.batchRetry.requestId??m.requestId;
 const blocksNewBatch=(project,attempt)=>!terminal.has(attempt.status)&&!cancelledBatchVisualApproval(project,attempt.approvalId)&&
  !visualStoppedBeforeExecution(project,attempt.requestId);
 function styleDependency(project,review,member){
  const spec=batchStylePage(review,member.source.pageId);
  if(spec?.blockedReason)return {status:'blocked',message:`缺少同状态底图。本图尚未生图。${spec.blockedReason}`};
  if(!spec?.basePageId||approvedStyleBase(project,review,spec))return null;
  const base=review.members.find(item=>item.source.pageId===spec.basePageId),name=base?.name??project.pages.find(page=>page.id===spec.basePageId)?.name??spec.basePageId;
  const lastBase=base&&project.visualDrafts?.candidates.findLast(item=>item.approvalId===base.approvalId&&item.pageId===spec.basePageId);
  return {status:'awaiting-base',message:lastBase?.canvasReview?.status==='failed'?
   `同族底图「${name}」未通过独立审核。请核对底图的审核结果，本图尚未生图。`:`等待同族底图「${name}」通过独立审核。本图尚未生图。`};
 }
 function memberState(id,m,review={}) {
  const {id:reviewId,autoRepair=false,cancelledAt,dispatchQueue}=review;
  if(m.priorRequestId)return {...copy(m),status:'blocked',error:'此图已有任务，先查看原请求。',candidates:[]};
  const p=service.current(id),s=p.visualDrafts??{};
  const primaryId=currentRequestId(p,m),retired=new Set(batchVisualRetryControls(p,m.approvalId).map(control=>control.requestId));
  const revision=m.approvalId?s.attempts?.findLast(a=>a.approvalId===m.approvalId&&!retired.has(a.requestId)&&(autoRepair||a.context?.dialogueBatchRepair)):null;
  const attempt=autoRepair&&m.approvalId?revision:revision??s.attempts?.find(a=>a.requestId===primaryId);
  const requestId=attempt?.requestId??primaryId,request=s.requests?.find(r=>r.requestId===requestId);
  const submittedAt=requestId===m.requestId?m.submittedAt:request?.createdAt;
  const canvas=p.pages.find(page=>page.id===m.source.pageId);
  const candidates=(s.candidates??[]).filter(c=>c.approvalId===m.approvalId&&c.pageId===m.source.pageId).map((candidate,index)=>{
   const placement=candidate.canvasPlacement;
   const original=visualCanvasReviewPending(candidate)&&s.requests?.find(record=>record.requestId===candidate.requestId);
   const awaitingReview=!!original&&candidate.awaitingCanvasReview&&original.status==='running'&&Date.now()<Date.parse(original.responseWait?.expiresAt);
   return {...candidate,versionNumber:index+1,onCanvas:!!placement&&canvas?.instances.some(layer=>layer.id===placement.instanceId&&layer.versionId===placement.versionId)===true,
    ...(original?{archivedReview:awaitingReview?'running':'missing'}:{})};
  });
  const selection=visualPageState(p,m.source.pageId).selection;
  const closed=visualStoppedBeforeExecution(p,requestId)||cancelledAt&&!attempt&&!submittedAt;
  const timeoutSkipped=closed&&taskControlFor(p,'visual',requestId)?.batchTimeout===true;
  const waitingReview=candidates.some(c=>c.requestId===requestId&&c.awaitingCanvasReview);
  const scheduled=dispatchQueue?.pageIds.includes(m.source.pageId);
  const styleWait=scheduled&&!closed&&!request&&!attempt&&review.styleWorkflow?
   review.stylePlan?.status==='blocked'?{status:'blocked',message:review.stylePlan.error}:
   review.stylePlan?.status==='planning'&&m.input.structureReference&&!m.input.detailTarget?{status:'planning',message:'正在准备 change-ui-style 逐页规格，尚未生图。'}:
   styleDependency(p,review,m):null;
  const supplemented=candidates.some(c=>c.requestId===requestId&&c.supplementalCanvasReview);
  const status=closed?'closed':supplemented||waitingReview&&request?.status!=='running'?'completed':styleWait?styleWait.status:
   request?.status??attempt?.status??(submittedAt?'unknown':dispatchQueue?.sendingId===primaryId&&dispatchQueue?.error?'unknown':
    m.dispatchError?'failed':scheduled?(dispatchQueue.sendingId===primaryId?'submitting':'scheduled'):m.approvalId?'approved':'review');
  const error=closed?(timeoutSkipped?'已确认本次超时且未取得生图许可，批次继续处理后续图项。':null):supplemented?null:waitingReview&&status==='running'?'原图与完整返回已保存，正在等待独立审核':
   request?(request.error??(request.application?.status==='auto-repair-scope-changed'?request.application.message:null)):(styleWait?.message??attempt?.error??m.dispatchError??null);
  const waitingForReceipt=status==='queued'&&request?.responseWait?.directHandoff&&request?.directHandoffTiming&&!request.responseWait.handoffReceived;
  const repairPending=autoRepair&&request?.application?.status==='review-failed'&&visual.automaticRepairInput(id,m.source.pageId)?.context.autoRepairOf===requestId;
  const canRetry=scheduled&&!cancelledAt&&!dispatchQueue.pausedAt&&!dispatchQueue.error&&!dispatchQueue.sendingId&&requestId===primaryId&&(status==='unknown'||timeoutSkipped)&&
   !superseded(id,{id:reviewId})&&!styleDependency(p,review,m)&&canEndWaiting?.(p,m.source.pageId,request);
  const callsUsed=(s.attempts??[]).filter(a=>a.approvalId===m.approvalId&&a.dispatchedAt).length;
  const candidate=candidates.find(item=>item.requestId===requestId),check=candidate?.canvasReview;
  let repairMessage;
  if(review.repairPolicy===batchVisualRepairPolicy&&status==='completed'&&check?.status==='failed'&&!repairPending){
   if(candidate.autoRepairFailure)repairMessage=candidate.autoRepairFailure;
   else if(callsUsed>=m.effective.maxCalls)repairMessage='已用完本次生图次数，最后一张已保留。';
   else if(canvasReviewHasUnconfirmedRequirements(check,attempt?.context))repairMessage='有关键审核项待核实，自动修订已停止。';
   else if(!batchVisualRepairIssues(check).length)repairMessage='没有明确可修复项，自动修订已停止。';
  }
  return {...copy(m),requestId,submittedAt,selection:candidates.some(c=>c.id===selection?.candidateId)?copy(selection):undefined,status,...(attempt?.context?.batchStyle?.independentSource?{independentSource:true}:{}),...(canRetry?{canRetry:true}:{}),...(timeoutSkipped?{timeoutSkipped:true}:{}),...(repairPending?{repairPending}:{}),...(repairMessage?{repairMessage}:{}),...(waitingForReceipt?{waitingForReceipt:true}:{}),...(request?.execution?{execution:copy(request.execution)}:{}),...(request?.targetThreadId?{targetThreadId:request.targetThreadId}:{}),error,candidates:copy(candidates),callsUsed};
 }
 function selectableMemberState(id,m,r){
  const member=memberState(id,m,r),project=service.current(id),page=project.pages.find(item=>item.id===m.source.pageId);
  const candidates=member.candidates.filter(candidate=>!isVisualCandidateRemoved(project,page,candidate.id));
  const hasRemovedCandidates=candidates.length!==member.candidates.length;
  return {...member,candidates,hasRemovedCandidates,
   selection:candidates.some(candidate=>candidate.id===member.selection?.candidateId)?member.selection:undefined};
 }
 const viewReview=(id,r)=>({...copy(r),...(needsResume(id,r)?{restartMessage}:{}),members:r.members.map(m=>selectableMemberState(id,m,r))});
 const state=id=>({batches:all(id).map(b=>({...copy(b),reviews:b.reviews.map(r=>viewReview(id,r))}))});
 const matchesDraft=(draft,batchId,reviewId)=>draft.operation.path.endsWith('/batch-visual/advance')&&
  draft.operation.input.batchId===batchId&&draft.operation.input.reviewId===reviewId;
 const isActive=member=>member.repairPending||['submitting','queued','running','dispatched'].includes(member.status);
 const canCancel=(r,members)=>!r.cancelledAt&&(members.some(m=>isActive(m)||['review','approved','scheduled','planning','awaiting-base','blocked','unknown'].includes(m.status)||m.status==='failed'&&!m.submittedAt)||
  r.phase==='representative'&&!r.adoption&&members.some(m=>m.candidates.length));
 function recoveryPlan(id,r,drafts,members=r.members.map(m=>memberState(id,m,r))){
  const q=r.dispatchQueue,retries=[],checks=[],issues=[];
  if(!q||r.cancelledAt||superseded(id,r))return {retries,checks,issues,continueQueue:false};
  const scheduled=members.some(m=>m.status==='scheduled'),recoveringReads=scheduled&&canRecoverPageReads(q);
  const repairs=new Map(drafts.filter(d=>d.operation.path==='/api/visual-codex/requests'&&d.operation.input.context?.autoRepairOf)
   .map(d=>[d.operation.input.context.autoRepairOf,d]));
  if(q.error&&!recoveringReads)issues.push({name:'批次派发',message:q.error});
  for(const member of members){
   const draft=repairs.get(member.requestId),diagnostic=draft?.preparation?.operation?.operation;
   const queuedCheck=q.recoveryChecks?.some(check=>check.requestId===member.requestId);
   if(member.canRetry)retries.push({itemId:member.itemId,requestId:member.requestId,name:member.name});
   if(queuedCheck)continue;
   const checkExpired=draft?.stage==='ready'&&draft.preparation?.automatic&&!draft.requestId&&draft.requestRefs?.length===0&&
    !draft.requestRefsError&&draft.operation.input.context.approvalId===member.approvalId&&diagnostic?.kind==='host-diagnostic'&&diagnostic.state==='expired';
   const repair=checkExpired&&visual.automaticRepairInput(id,member.source.pageId,{allowPreflightFailure:true});
   if(repair&&repair.requestId===draft.operation.input.requestId&&repair.context.autoRepairOf===member.requestId){
    checks.push({itemId:member.itemId,requestId:member.requestId,name:member.name,draftId:draft.id,diagnosticId:diagnostic.operationId});
    if(q.recoveryIssues?.[member.itemId]==='原草稿需要重新审阅：原图或参考图已变化')continue;
   }
   const issue=q.recoveryIssues?.[member.itemId]??(member.repairPending&&draft?.stage==='ready'&&!checkExpired?
    draft.preparation?.message:['blocked','awaiting-base','unknown','failed'].includes(member.status)&&!member.canRetry?
     member.error??'请核对原请求和本图设置。':member.repairMessage);
   if(issue)issues.push({itemId:member.itemId,name:member.name,message:issue});
  }
  const continueQueue=!!q.interruption||recoveringReads||needsResume(id,r)||scheduled&&(
   !q.checkPendingPages&&!q.error&&!q.sendingId&&!members.some(m=>isActive(m)||m.status==='unknown'&&!m.canRetry));
  return {retries,checks,issues,continueQueue};
 }
 function management(id,drafts,{includeMembers=false}={}){
  return {reviews:all(id).flatMap(b=>b.reviews.map(r=>{
   const members=r.members.map(m=>memberState(id,m,r)),draft=drafts.find(d=>matchesDraft(d,b.batchId,r.id));
   const paused=!!r.dispatchQueue?.pausedAt,plan=recoveryPlan(id,r,drafts,members),recovery={retry:plan.retries.length,checks:plan.checks.length,paused,
    queued:r.dispatchQueue?.recoveryChecks?.length??0,continueQueue:plan.continueQueue,issues:plan.issues,
    expiredRepairItemIds:plan.checks.map(check=>check.itemId)};
   const pausedRepairs=new Set([...plan.checks,...plan.issues].map(item=>item.itemId));
   const active=members.filter(m=>isActive(m)&&!(m.repairPending&&pausedRepairs.has(m.itemId))).length,placed=members.filter(m=>m.candidates.some(c=>c.onCanvas)).length,
    waiting=members.filter(m=>['approved','review','scheduled','awaiting-base','planning'].includes(m.status)).length,
    results=members.filter(m=>m.candidates.length).length,failed=members.filter(m=>m.timeoutSkipped||['failed','blocked','unknown'].includes(m.status)||
     m.status==='completed'&&!m.repairPending&&['failed','uncertain'].includes(m.candidates.at(-1)?.canvasReview?.status)).length;
   const unknown=members.some(m=>m.status==='unknown'),scheduled=members.some(m=>m.status==='scheduled');
   const styleStatus=r.stylePlan?.status;
   const restart=needsResume(id,r);
   const queueError=restart?restartMessage:plan.continueQueue&&r.dispatchQueue&&canRecoverPageReads(r.dispatchQueue)?'本批待派发图项需要检查资料。恢复后会自动逐页核对。':r.dispatchQueue?.error;
   const reason=r.stylePlan?.error??(styleStatus==='planning'?'正在调用 change-ui-style 逐页看图、分类并核对底图依赖。尚未生图。':null)??queueError??(r.dispatchQueue?.interruption?interruptedMessage:
    r.dispatchQueue?.retryReadCheck?.message??r.dispatchQueue?.hostWait??r.dispatchQueue?.capacityWait??
    (unknown&&scheduled?'有已发出的图项需要核对。其余图项保留在队列。':members.find(m=>m.status==='awaiting-base')?.error??draft?.preparation?.message??draft?.message));
   const checking=draft?.stage==='preparing'&&!['blocked','unknown','failed'].includes(draft.preparation?.status);
   const status=r.cancelledAt?'cancelled':superseded(id,r)||r.adoption?'continued':paused?'paused':styleStatus==='planning'?'planning':styleStatus==='blocked'?'needs-attention':checking?'checking':
    unknown||r.dispatchQueue?.error||r.dispatchQueue?.interruption||restart?'needs-attention':active?'running':
    plan.checks.length||plan.retries.length||!scheduled&&(plan.issues.length||waiting&&reason)?'needs-attention':
    !r.confirmedAt?'unconfirmed':scheduled?'scheduled':members.some(m=>m.status==='awaiting-base')?'needs-attention':waiting?'ready':failed||r.canvasOperationId&&placed<members.length?'needs-attention':'completed';
   return {...(includeMembers?{members}:{}),id:r.id,batchId:b.batchId,createdAt:r.createdAt,phase:r.phase,quick:!!r.canvasOperationId,status,canCancel:canCancel(r,members),
    canPause:!!r.dispatchQueue&&!paused&&canCancel(r,members)&&!superseded(id,r)&&!r.adoption,recovery,
    counts:{total:members.length,active,placed,waiting,results,failed},plannedCount:r.plannedItemIds.length,totalMaxCalls:r.totalMaxCalls,
    callsUsed:members.reduce((total,m)=>total+(m.callsUsed??0),0),...(reason&&(waiting||r.dispatchQueue?.error||styleStatus==='blocked')&&!r.cancelledAt?{reason}:{})};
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
  const importedBatch=imported(id,input.batchId),settings=checkedSettings(input.settings),provided=input.overrides??{},overrides={};
  if(!provided||typeof provided!=='object'||Array.isArray(provided))fail('单图覆盖设置无效');
  for(const [itemId,value] of Object.entries(provided)){if(!importedBatch.items.some(i=>i.id===itemId&&i.status==='imported'))fail('单图覆盖必须属于成功导入的图片');overrides[itemId]=checkedSettings(value,true);}
  const selectedIds=Array.isArray(input.itemIds)?new Set(input.itemIds):null;
  for(const item of importedBatch.items.filter(i=>i.status==='imported'&&
   (input.batchId!==COMPONENT_PAGE_SCOPE||i.referenceId&&selectedIds)&&(!selectedIds||selectedIds.has(i.id))))
   await visual.validateInput(id,memberInput(id,item,effectiveSettings(settings,overrides[item.id])));
  const p=service.current(id);p.batchVisualCreation??={batches:[]};let b=all(id).find(b=>b.batchId===input.batchId);
  const before=b?copy(b):null;
  if(!b){b={batchId:input.batchId,reviews:[]};p.batchVisualCreation.batches.push(b);}
  Object.assign(b,{settings,overrides:copy(overrides),updatedAt:now()});
  try{await save(id);}catch(e){if(before)Object.assign(b,before);else p.batchVisualCreation.batches=p.batchVisualCreation.batches.filter(v=>v!==b);throw e;}
  return result(id,input.batchId);
 });}
 async function buildReview(id,b,ids,{phase,representativeItemId,representative,settings=b.settings,overrides=b.overrides,styleReferenceId,supersedesReviewId,canvasOperationId,prepareSources=false}={}) {
  const project=service.current(id),selected=imported(id,b.batchId),members=[],skippedMembers=[];
  const pendingFor=pageId=>project.visualDrafts?.attempts?.find(a=>a.context?.pageId===pageId&&blocksNewBatch(project,a));
  const ready=[];
  settings=checkedSettings(settings);
  for(const itemId of ids){
   const item=selected.items.find(i=>i.id===itemId&&i.status==='imported');if(!item)fail('所选界面已删除或缺少原图，请重新选择');
   const pending=pendingFor(item.pageId),original=pending&&project.visualDrafts?.requests?.find(r=>r.requestId===pending.requestId);
   if(!canvasOperationId&&pending?.requestId&&(original?.status??pending.status)==='unknown'){
    skippedMembers.push({itemId,name:item.name,source:sourceFor(selected,item),priorRequestId:pending.requestId,
     error:original?.error??pending.error??'原生图请求的结果仍待核对。'});
   }else ready.push(item);
  }
  if(phase==='saved-style'&&ready.some(item=>!effectiveSettings(settings,overrides[item.id]).savedStyleId))fail('请先为本批次选择已保存风格');
  if(prepareSources)for(const item of ready){
   if(item.source.kind==='asset')await planning.upload(id,{pageId:item.pageId,name:item.source.name,role:'structure',versionId:item.source.id});
  }
  const sourceBatch=imported(id,b.batchId);
  const sourceItems=ready.map(item=>sourceBatch.items.find(i=>i.id===item.id&&i.status==='imported'));
  if(sourceItems.some(item=>!item))fail('所选界面已删除或缺少原图，请重新选择');
  const plannedSources=phase==='representative'?sourceItems.map(item=>sourceFor(sourceBatch,item)):undefined;
  const target=sourceItems.find(item=>item.id===representativeItemId)??sourceItems[0];
  const targets=phase==='representative'&&target?[target]:sourceItems;
  for(const item of targets){
   const {id:itemId}=item,pending=pendingFor(item.pageId);
   if(pending){
    if(!canvasOperationId||!pending.requestId)fail(`${item.name} 原请求仍在途或结果未知，请先核对原调用`,409);
    members.push({itemId,name:item.name,source:sourceFor(sourceBatch,item),priorRequestId:pending.requestId});
    continue;
   }
   const effective=checkedSettings(effectiveSettings(settings,overrides[itemId]));
   if(styleReferenceId){
    effective.referenceBindings=[...(effective.referenceBindings??[]).filter(b=>!(b.referenceId===styleReferenceId&&b.purpose==='style'&&b.scope==='整个界面')),{referenceId:styleReferenceId,purpose:'style',scope:'整个界面',notes:'沿用已采用代表界面的配色、造型、材质与效果；本图功能、文字和布局遵循本图原始输入及冻结要求'}];
    effective.referenceResolutions=[...(effective.referenceResolutions??[]).filter(r=>!(r.purpose==='style'&&r.scope==='整个界面')),{referenceId:styleReferenceId,purpose:'style',scope:'整个界面'}];
   }
   const value=memberInput(id,item,effective);
   await visual.saveInput(id,value);
   members.push({itemId,name:item.name,source:sourceFor(sourceBatch,item),effective:copy(effective),input:copy(visualPageState(service.current(id),item.pageId).input),requestId:randomUUID()});
  }
  const r={id:randomUUID(),createdAt:now(),phase,workflowVersion:batchWorkflowVersion,autoRepair:true,repairPolicy:batchVisualRepairPolicy,...(canvasOperationId?{canvasOperationId}:{}),...(supersedesReviewId?{supersedesReviewId}:{}),plannedItemIds:copy(ids),...(plannedSources?{plannedSources}:{}),...(skippedMembers.length?{skippedMembers}:{}),settings:copy(settings),overrides:copy(overrides),...(representative?{representative:copy(representative)}:{}),totalMaxCalls:members.reduce((n,m)=>n+(m.effective?.maxCalls??0),0),members};
  if(batchStylePlanning&&members.some(member=>member.input?.structureReference&&!member.input.detailTarget)){
   r.styleWorkflow=true;
   r.workflow=(await restyleWorkflow(service)).workflow;
  }
  r.digest=digest(r);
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
    if(previous.phase!==input.mode||digest(previous.plannedItemIds)!==digest(ids)||digest(checkedSettings(previous.settings))!==digest(canvasSettings))
     fail('原生图范围已变化，请核对已保存批次',409);
    return result(id,input.batchId,previous);
   }
  }
  if(input.continuationReviewId){
   const previous=reviewFor(id,{batchId:input.batchId,reviewId:input.continuationReviewId});
   if(previous.phase!=='remaining'||previous.confirmedAt||superseded(id,previous))fail('剩余范围已有更新或批准，请返回当前总览核对',409);
   if(ids.some(itemId=>!previous.plannedItemIds.includes(itemId)))fail('剩余范围不包含代表界面或其他批次成员',409);
   for(const m of previous.members)checkSource(id,m.source);
   const r=await buildReview(id,b,ids,{phase:'remaining',representative:previous.representative,styleReferenceId:previous.representative.referenceId,supersedesReviewId:previous.id,prepareSources:true});
   return result(id,input.batchId,r);
  }
  if(input.replaceReviewId){
   const previous=reviewFor(id,{batchId:input.batchId,reviewId:input.replaceReviewId});
   if(canvasOperationId||previous.canvasOperationId||previous.phase==='remaining'||previous.confirmedAt||superseded(id,previous))
    fail('原总览已有变化，请返回当前总览核对',409);
  }
  const settings=canvasSettings??b.settings,overrides=canvasSettings?{}:b.overrides;
  const hasSavedStyle=ids.every(itemId=>effectiveSettings(settings,overrides[itemId]).savedStyleId);
  const mode=input.mode??(hasSavedStyle?'saved-style':'representative');
  if(!['representative','direct','saved-style'].includes(mode))fail('请选择先确认代表界面、直接批量或已有满意风格');
  const representativeItemId=input.representativeItemId??ids[0];
  if(mode==='representative'&&!ids.includes(representativeItemId))fail('代表界面必须属于所选范围');
  const r=await buildReview(id,b,ids,{phase:mode,representativeItemId,canvasOperationId,settings,overrides,supersedesReviewId:input.replaceReviewId,prepareSources:true});
  return result(id,input.batchId,r);
 });}
 async function adopt(id,input) {return locked(id,async()=>{
  const b=find(id,input.batchId),r=reviewFor(id,input),m=r.members[0];
  if(r.cancelledAt)fail('批量任务已取消。',409);
  if(r.phase!=='representative'||!m||input.confirmed!==true||input.reviewDigest!==r.digest||typeof input.confirmationEvidence!=='string'||!input.confirmationEvidence.trim()||input.confirmationEvidence.length>2000)fail('请明确采用代表界面的具体视觉版本，并审阅剩余范围及预算',409);
  const candidate=selectableMemberState(id,m,r).candidates.find(c=>c.id===input.candidateId);
  if(candidate)assertVisualCandidateReviewed(service,id,candidate);
  if(r.adoption){if(r.adoption.candidateId!==input.candidateId)fail('本次代表方向已采用另一视觉版本，请核对原批次',409);return result(id,input.batchId,b.reviews.find(v=>v.id===r.adoption.remainingReviewId)??r);}
  const prior=b.reviews.find(v=>v.phase==='remaining'&&v.representative?.reviewId===r.id);
  if(prior){if(prior.representative.candidateId!==input.candidateId)fail('本次代表方向已采用另一视觉版本，请核对原批次',409);r.adoption={...copy(prior.representative),remainingReviewId:prior.id};await save(id);return result(id,input.batchId,prior);}
  if(!candidate||visualPageState(service.current(id),m.source.pageId).selection?.candidateId!==candidate.id)fail('请先预览并明确选用代表界面的具体视觉版本',409);
  assertVisualCandidateReviewed(service,id,candidate);
  for(const source of r.plannedSources)checkSource(id,source);
  const image=await visual.image(id,candidate.id);
  await planning.upload(id,{name:'代表界面风格.png',role:'style',png:image.toString('base64')});
  const ref=planning.state(id).references.at(-1),representative={reviewId:r.id,itemId:m.itemId,name:m.name,version:candidate.versionNumber,pageId:m.source.pageId,candidateId:candidate.id,sha256:visualArtifact(candidate).sha256,referenceId:ref.id,confirmationEvidence:input.confirmationEvidence,adoptedAt:now()},remaining=r.plannedItemIds.filter(itemId=>itemId!==m.itemId);
  const next=remaining.length?await buildReview(id,b,remaining,{phase:'remaining',representative,settings:r.settings,overrides:r.overrides,styleReferenceId:ref.id,prepareSources:true}):null;
  r.adoption={...representative,remainingReviewId:next?.id??null};await save(id);
  return result(id,input.batchId,next??r);
 });}
 async function approve(id,input) {return locked(id,async()=>{
  const r=reviewFor(id,input);if(r.cancelledAt)fail('批量任务已取消。',409);if(superseded(id,r))fail('本总览已更新，请核对新的范围与预算',409);if(input.confirmed!==true||input.reviewDigest!==r.digest||typeof input.authorizationEvidence!=='string'||!input.authorizationEvidence.trim()||input.authorizationEvidence.length>2000)fail('请在总览明确确认逐图范围、总调用上限与停止条件',409);
  if(r.confirmedAt)return result(id,input.batchId,r);
  if(r.repairPolicy!==batchVisualRepairPolicy)fail('请返回设置重新生成逐图总览，再确认每页生图次数和自动修订规则。',409);
  const ready=r.members.filter(m=>!m.priorRequestId);
  if(!ready.length&&!r.canvasOperationId)fail('所选界面均待核对原请求，目前没有可确认的图项。',409);
  for(const m of ready){checkSource(id,m.source);if(visualPageState(service.current(id),m.source.pageId).input?.digest!==m.input.digest)fail('单图输入已变化，请重新生成总览',409);}
  // 总览只将各图额度分配到各自既有批准，不把批次合计重复授予每项。
  const s=service.current(id).visualDrafts,before=s.approvals.length;
  try{
   for(const m of ready){await visual.approve(id,{pageId:m.source.pageId,inputDigest:m.input.digest,...m.effective,canvasLayer:!!r.canvasOperationId,autoRepair:r.autoRepair===true,actor:'user',purpose:'production',authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:input.authorizationEvidence},{batch:r.workflowVersion===batchWorkflowVersion,repairPolicy:r.repairPolicy});m.approvalId=s.approvals.at(-1).id;}
   r.confirmedAt=now();r.authorizationEvidence=input.authorizationEvidence;await save(id);
  }catch(e){s.approvals.splice(before);for(const m of r.members)delete m.approvalId;delete r.confirmedAt;delete r.authorizationEvidence;await service.save(id).catch(()=>{});throw e;}
  return result(id,input.batchId,r);
 });}
 const memberRequest=(id,m,requestId=m.requestId)=>({requestId,text:`批量创作：${m.name}；${m.effective.scope}`,context:{projectId:id,pageId:m.source.pageId,inputDigest:m.input.digest,approvalId:m.approvalId}});
 const hasRequest=(id,m)=>{
  const p=service.current(id),s=p.visualDrafts,requestId=currentRequestId(p,m);
  return requestId===m.requestId&&m.submittedAt||s.requests.some(r=>r.requestId===requestId)||s.attempts.some(a=>a.requestId===requestId);
 };
 const dispatchReviews=id=>all(id).flatMap(b=>b.reviews).filter(r=>r.dispatchQueue&&!r.cancelledAt&&!superseded(id,r));
 const styleMembers=review=>review.members.filter(member=>review.dispatchQueue.pageIds.includes(member.source.pageId)&&member.input.structureReference&&!member.input.detailTarget);
 const stylePlanPending=review=>review.styleWorkflow&&!['ready','blocked'].includes(review.stylePlan?.status)&&styleMembers(review).length>0;
 const styleRequestId=review=>'batch-style-'+review.id;
 async function prepareStylePlan(id,input,{recover=false}={}){
  const review=reviewFor(id,input),project=service.current(id);
  if(review.cancelledAt||superseded(id,review)||!review.dispatchQueue||!review.styleWorkflow||!recover&&!stylePlanPending(review))fail('原批次已取消、已更改或计划已保存。',409);
  const {workflow,resources}=await boundRestyleWorkflow(service,review.workflow);
  const skillFiles=Object.entries(workflow.files).filter(([name])=>name.endsWith('.md'))
   .map(([name,sha256])=>({name,path:resources[name],sha256}));
  const members=styleMembers(review),pages=[],checkedPaths=new Map();
  async function checked(image){
   const {path,sha256,name}=image;
   let observed=checkedPaths.get(path);
   if(!observed){try{observed=digest(await readFile(path));}catch{fail('逐页规划的原图或参考文件不可读，请恢复原素材。',409);}checkedPaths.set(path,observed);}
   if(observed!==sha256)fail('逐页规划的原图或参考摘要已变化，请重新审阅批次。',409);
   return {path,sha256,...(name?{name}:{})};
  }
  for(const member of members){
   checkSource(id,member.source);
   if(visualPageState(project,member.source.pageId).input?.digest!==member.input.digest)fail(`「${member.name}」的需求已更新，请重新审阅批次。`,409);
   const source=await checked(await requestArtifact(service,id,member.input.structureReference));
   if(source.sha256!==member.source.sha256)fail('逐页原图与批准范围不符。',409);
   const styles=member.input.savedStyleId?await frozenVisualStyleReferences(service,id,member.input):[];
   const references=[];
   for(const image of styles)references.push({...await checked(image),purpose:'style',scope:'整个界面'});
   for(const {reference,purpose,scope,notes} of member.input.referenceBindings??[]){
    references.push({...await checked(await requestArtifact(service,id,reference)),purpose,scope,notes});
   }
   const styleBasis=styleBasisFor(member.input);
   pages.push({pageId:member.source.pageId,name:member.name,source:{path:source.path,sha256:source.sha256},
    requested:{visual:member.input.visualRequirements,controls:member.input.creationControls,width:member.input.width,height:member.input.height},
    references,styleBasis,width:member.input.width,height:member.input.height});
  }
  const reusableBases=[];
  for(const page of project.pages){
   if(pages.some(item=>item.pageId===page.id))continue;
   const selected=visualPageState(project,page.id).selection?.candidateId;
   const candidate=project.visualDrafts?.candidates.find(item=>item.id===selected&&item.canvasReview?.status==='pass');
   if(!candidate?.file||candidate.detailTarget||project.visualSourceTrash?.includes(candidate.id))continue;
   const previous=project.visualDrafts.attempts.find(item=>item.id===candidate.attemptId)?.context,baseStyle=previous?.input?.savedStyle;
   const baseSource=previous?.input?.structureReference;
   if(!baseStyle?.digest||!baseSource||!members.some(member=>styleBasisFor(member.input)===styleBasisFor(previous.input)))continue;
   let artifact,source;
   try{artifact=await checked(await requestArtifact(service,id,candidate));source=await checked(await requestArtifact(service,id,baseSource));}
   catch(error){if(error.status!==409)throw error;continue;}
   reusableBases.push({pageId:page.id,name:page.name,candidateId:candidate.id,path:artifact.path,sha256:candidate.sha256,
    ...(previous.batchStyle?.kind?{kind:previous.batchStyle.kind}:{}),width:previous.input.width,height:previous.input.height,styleBasis:styleBasisFor(previous.input),source});
  }
  const scope={pages,reusableBases,workflow,skillFiles};
  return {...input,...scope,planDigest:digest(scope),maxCalls:0};
 }
 async function acceptStylePlan(record,event){return locked(record.context.projectId,async()=>{
  const c=record.context,id=c.projectId,r=reviewFor(id,c);
  if(record.requestId!==styleRequestId(r)||r.cancelledAt||superseded(id,r)||!r.dispatchQueue)fail('原批次计划已停止或已更改。',409);
  if(r.stylePlan?.status==='ready'){
   if(r.stylePlan.digest===c.planDigest&&digest(r.stylePlan.pages)===digest(validateBatchStylePlan(c,event.result)))return {status:'style-plan-ready'};
   fail('原批次已有不同的逐页计划。',409);
  }
  const actual=await prepareStylePlan(id,{kind:c.kind,projectId:id,batchId:c.batchId,reviewId:c.reviewId,pageId:c.pageId,inputDigest:c.inputDigest,imageRead:true},{recover:true});
  const rules=files=>files.map(({name,sha256})=>[name,sha256]);
  const sameInputs=digest(actual.pages)===digest(c.pages)&&digest(actual.workflow)===digest(c.workflow)&&
   digest(rules(actual.skillFiles))===digest(rules(c.skillFiles));
  const reusedPages=new Set(event.result?.pages?.map?.(page=>page?.basePageId)??[]);
  if(r.cancelledAt||superseded(id,r)||!sameInputs||c.reusableBases.some(base=>reusedPages.has(base.pageId)&&!actual.reusableBases.some(other=>digest(other)===digest(base))))
   fail('原批次、原图、风格、底图或 Skill 已更改，请重新审阅批次。',409);
  const pages=validateBatchStylePlan(c,event.result),previous=r.stylePlan;
  r.stylePlan={status:'ready',requestId:record.requestId,digest:c.planDigest,pages,reusableBases:c.reusableBases,skillDigest:digest(rules(c.skillFiles))};
  try{await save(id);}catch(error){r.stylePlan=previous;throw error;}
  return {status:'style-plan-ready',pages:pages.length};
 });}
 const hasQueuedApproval=(id,approvalId)=>dispatchReviews(id).some(r=>r.members.some(m=>m.approvalId===approvalId&&r.dispatchQueue.pageIds.includes(m.source.pageId)));
 const canRecoverPageReads=q=>!q.sendingId&&!q.retryReadCheck&&missingHostReadEvidence.test(q.error??'');
 const recoverReadCheck=(id,r)=>{
  const q=r.dispatchQueue;
  if(!canRecoverPageReads(q))return null;
  const project=service.current(id);
  return r.members.find(member=>q.pageIds.includes(member.source.pageId)&&currentRequestId(project,member)!==member.requestId&&!hasRequest(id,member));
 };
 const isPendingDispatch=(id,r,m)=>r.dispatchQueue.pageIds.includes(m.source.pageId)&&!m.dispatchError&&!hasRequest(id,m);
 function orderedDispatchMembers(id,project,review){
  const pending=review.members.filter(m=>isPendingDispatch(id,review,m));
  const parents=new Map((review.stylePlan?.pages??[]).map(page=>[page.pageId,batchStylePage(review,page.pageId).basePageId]));
  const unlocks=new Map();
  for(const member of pending){
   const seen=new Set([member.source.pageId]);
   for(let base=parents.get(member.source.pageId);base&&!seen.has(base);base=parents.get(base)){
    seen.add(base);
    unlocks.set(base,(unlocks.get(base)??0)+1);
   }
  }
  return pending.sort((a,b)=>(unlocks.get(b.source.pageId)??0)-(unlocks.get(a.source.pageId)??0));
 }
 function waitsForHandoff(review,view,permitted){
  if(review.workflowVersion!==batchWorkflowVersion)return true;
  if(view.execution?.endedAt||view.repairPending&&view.status==='completed')return false;
  // Wait for a confirmed image permit before sending another page to this coordinator.
  // The shared admission ledger still accounts for every live permit, including unknown results.
  return !permitted.has(view.requestId);
 }
 const hasDispatchQueue=id=>dispatchReviews(id).some(r=>r.dispatchQueue.pausedAt?
  r.members.some(m=>isActive(memberState(id,m,r))):r.dispatchQueue.sendingId||r.dispatchQueue.recoveryChecks?.length||stylePlanPending(r)||
  (!r.dispatchQueue.error||recoverReadCheck(id,r))&&r.members.some(m=>{
   if(!r.dispatchQueue.pageIds.includes(m.source.pageId))return false;
   if(!hasRequest(id,m))return !m.dispatchError&&r.stylePlan?.status!=='blocked'&&!styleDependency(service.current(id),r,m);
   if(r.workflowVersion!==batchWorkflowVersion)return false;
   const view=memberState(id,m,r);
   return isActive(view)||view.status==='unknown';
  }));
 function dispatchRequests(id){
  return dispatchReviews(id).flatMap(r=>r.members.map(m=>memberState(id,m,r))
   .filter(m=>isActive(m)).map(m=>m.requestId));
 }
 function planRecovery(id,input,drafts){
  const r=reviewFor(id,input);
  if(input.confirmed!==true||!r.dispatchQueue||r.cancelledAt||superseded(id,r))fail('请在当前批次继续原任务。',409);
  if(r.dispatchQueue.pausedAt)fail('本批已暂停派发，请先继续派发。',409);
  return recoveryPlan(id,r,drafts);
 }
 async function queueRecovery(id,input,drafts){return locked(id,async()=>{
  const {checks,continueQueue}=planRecovery(id,input,drafts),r=reviewFor(id,input),q=r.dispatchQueue;
  if(r.styleWorkflow&&continueQueue)await boundRestyleWorkflow(service,r.workflow);
  const previousChecks=q.recoveryChecks;
  const previousError=q.error,previousPageChecks=q.checkPendingPages;
  const checkPages=continueQueue||checks.length>0;
  if(checks.length)q.recoveryChecks=[...previousChecks??[],...checks];
  if(checkPages){
   q.checkPendingPages=true;
   if(canRecoverPageReads(q))delete q.error;
  }
  try{if(checkPages)await save(id);}
  catch(error){q.recoveryChecks=previousChecks;q.error=previousError;q.checkPendingPages=previousPageChecks;throw error;}
  if(checkPages)sessionDispatchQueues.add(queueKey(id,r));
  return {checks:checks.length};
 });}
 function nextRecoveryCheck(id){
  for(const review of dispatchReviews(id)){
   if(review.dispatchQueue.pausedAt||!sessionDispatchQueues.has(queueKey(id,review)))continue;
   const check=review.dispatchQueue.recoveryChecks?.[0];
   if(check)return {...check,reviewId:review.id,binding:copy(review.dispatchQueue.binding)};
  }
 }
 async function finishRecoveryCheck(id,entry,issue){return locked(id,async()=>{
  const review=dispatchReviews(id).find(r=>r.id===entry.reviewId),q=review?.dispatchQueue;
  if(q?.pausedAt||q?.recoveryChecks?.[0]?.diagnosticId!==entry.diagnosticId)return;
  const previous=q.recoveryChecks,issues=q.recoveryIssues;
  q.recoveryChecks=previous.slice(1);
  q.recoveryIssues={...issues};
  if(issue)q.recoveryIssues[entry.itemId]=issue;
  else delete q.recoveryIssues[entry.itemId];
  try{await save(id);}catch(error){q.recoveryChecks=previous;q.recoveryIssues=issues;throw error;}
 });}
 async function queueDispatch(id,input,owner){return locked(id,async()=>{
  const r=reviewFor(id,input);
  if(r.cancelledAt||superseded(id,r))fail('原批量任务已取消或更换，请核对当前总览。',409);
  if(!r.confirmedAt)fail('请先在总览确认本批次范围与预算。',409);
  if(r.dispatchQueue)return result(id,input.batchId,r);
  if(r.styleWorkflow)await boundRestyleWorkflow(service,r.workflow);
  const pageIds=r.members.filter(m=>!m.priorRequestId&&(!input.readyPageIds||input.readyPageIds.includes(m.source.pageId))&&!hasRequest(id,m)).map(m=>m.source.pageId);
  if(pageIds.length){
   r.dispatchQueue={pageIds,...copy(owner),authorizedAt:now()};
   try{await save(id);}catch(error){delete r.dispatchQueue;throw error;}
   sessionDispatchQueues.add(queueKey(id,r));
  }
  return result(id,input.batchId,r);
 });}
 async function dispatchNext(id,submit,checkActivity,skipUnstarted,styleBridge,readCapacity,checkPage){return locked(id,async()=>{
  const project=service.current(id),reviews=dispatchReviews(id);
  for(const r of reviews){
   const q=r.dispatchQueue;
   if(!q.sendingId)continue;
   const original=r.members.find(m=>currentRequestId(project,m)===q.sendingId);
   if(original&&hasRequest(id,original)&&memberState(id,original,r).status!=='submitting')delete q.sendingId;
   else if(q.error)continue;
   else q.error='上一图项的派发结果待核对，剩余图项在叠境等待。';
   await save(id);
  }
  for(const r of reviews.filter(review=>review.workflowVersion===batchWorkflowVersion&&!review.dispatchQueue.pausedAt)){
   for(const m of r.members){
    const view=memberState(id,m,r);
    if(!r.cancelledAt&&view.status==='unknown'&&r.dispatchQueue.pageIds.includes(m.source.pageId))
     await skipUnstarted?.(m.source.pageId,view.requestId);
   }
  }
  const permitted=new Set(project.visualDrafts.attempts.filter(attempt=>attempt.dispatchedAt).map(attempt=>attempt.requestId));
  const active=[];
  for(const review of reviews){
   if(review.dispatchQueue.sendingId)return;
   for(const member of review.members){
    const view=memberState(id,member,review);
    if(!isActive(view)&&view.status!=='unknown')continue;
    if(waitsForHandoff(review,view,permitted))return;
    active.push(view);
   }
  }
  const activePages=new Set(active.map(m=>m.source.pageId));
  const ready=reviews.filter(r=>!r.dispatchQueue.pausedAt&&(!r.dispatchQueue.error||recoverReadCheck(id,r))&&r.stylePlan?.status!=='blocked').sort((a,b)=>a.dispatchQueue.authorizedAt.localeCompare(b.dispatchQueue.authorizedAt));
  for(const r of ready){
   const q=r.dispatchQueue,recovery=recoverReadCheck(id,r);
   const authorized=sessionDispatchQueues.has(queueKey(id,r));
   const pending=(recovery?[recovery]:orderedDispatchMembers(id,project,r))
    .filter(member=>authorized||sessionRetries.has(retryKey(id,r,currentRequestId(project,member))));
   if(q.retryReadCheck)pending.sort((a,b)=>Number(currentRequestId(project,b)===q.retryReadCheck.requestId)-Number(currentRequestId(project,a)===q.retryReadCheck.requestId));
   let m;
   for(const member of pending){
    if(activePages.has(member.source.pageId)||styleDependency(project,r,member))continue;
    try{checkSource(id,member.source);}catch(error){member.dispatchError=error.message;await save(id);continue;}
    m=member;break;
   }
   if(!m)continue;
   if(!stylePlanPending(r)&&readCapacity){
    const capacity=await readCapacity(),singleSlot=active.some(view=>view.execution?.capacity===1&&
     capacity.occupied.some(slot=>slot.projectId===id&&slot.id===view.requestId));
    if(!capacity.available||singleSlot){
     if(!q.capacityWait){q.capacityWait=capacityWaitMessage;delete q.hostWait;await save(id);}
     return {waitingForCapacity:true};
    }
   }
   const activity=await checkActivity?.(q.binding);
   if(r.cancelledAt)return;
   const interruption=q.interruption;
   if(activity?.state==='busy'){
    if(!q.hostWait){q.hostWait=hostWaitMessage;delete q.capacityWait;await save(id);}
    return {waitingForHost:true};
   }
   if(activity?.state==='interrupted'&&activity.turnId!==q.resumeTurnId){
    if(interruption?.turnId!==activity.turnId||interruption.threadId!==activity.threadId){
     q.interruption={threadId:activity.threadId,turnId:activity.turnId};delete q.resumeTurnId;
     await save(id);
    }
    return {waitingForHost:true};
   }
   if(interruption&&(!activity||activity.state==='unknown'))return {waitingForHost:true};
   const resumeTurnId=q.resumeTurnId;
   delete q.interruption;delete q.resumeTurnId;delete q.capacityWait;delete q.hostWait;
   if(stylePlanPending(r)){
    const first=styleMembers(r)[0];
    if(first){
     const requestId=styleRequestId(r),context={kind:'batch-style-plan',projectId:id,batchId:all(id).find(batch=>batch.reviews.includes(r)).batchId,
      reviewId:r.id,pageId:first.source.pageId,inputDigest:first.input.digest,imageRead:true};
     try{
      const record=await styleBridge.inspectRequest(requestId)??await styleBridge.submit({requestId,text:batchStylePlanInstructions,context},q);
      if(r.cancelledAt)return;
      r.stylePlan=['failed','unknown','closed'].includes(record.status)?{status:'blocked',requestId,error:record.error??'整批逐页计划结果待核对，生图尚未开始。'}:{status:'planning',requestId};
     }catch(error){r.stylePlan={status:'blocked',requestId,error:error.message};}
     await save(id);return;
    }
   }
   const requestId=currentRequestId(project,m);
   const input=memberRequest(id,m,requestId);
   if(checkPage&&(q.checkPendingPages||requestId!==m.requestId)){
    const previous=q.retryReadCheck?.requestId===requestId?q.retryReadCheck:null;
    let checked;
    try{checked=await checkPage(input,q,previous);}catch(error){checked={state:error.conversationWait?'batch-blocked':'blocked',message:error.message};}
    if(r.cancelledAt)return;
    if(checked.state==='batch-blocked'){
     q.error=checked.message;
     await save(id);
     return;
    }
    if(checked.state!=='ready'){
     const retry=batchVisualRetryControls(project,m.approvalId).at(-1)?.batchRetry;
     if(checked.state==='blocked'&&(q.checkPendingPages||retry?.requestId===requestId&&retry.fromBatchRecovery)&&!hasRequest(id,m)){
      m.dispatchError=checked.message;
      delete q.error;delete q.retryReadCheck;
      await save(id);
      return {continueDispatch:true};
     }
     const check={...checked,requestId};
     if(!previous||previous.state!==check.state||previous.message!==check.message||previous.operationId!==check.operationId){
      q.retryReadCheck=check;if(check.state==='blocked')q.error=check.message;else delete q.error;await save(id);
     }
     return {waitingForReadCheck:check.state==='waiting'};
    }
    delete q.error;delete q.retryReadCheck;
   }
   q.sendingId=requestId;
   try{await save(id);}catch(error){
    delete q.sendingId;if(interruption)q.interruption=interruption;if(resumeTurnId)q.resumeTurnId=resumeTurnId;
    q.error='派发记录暂不能保存，请核对工程目录。';throw error;
   }
   if(r.cancelledAt)return;
   try{
    await submit(input,q);
    delete m.dispatchError;if(requestId===m.requestId)m.submittedAt=now();delete q.sendingId;
   }catch(error){
    if(q.checkPendingPages&&error.notDispatched&&error.conversationWait?.reason==='capability-required'&&!hasRequest(id,m)){
     m.dispatchError=error.message;
     delete q.sendingId;
     await save(id);
     return {continueDispatch:true};
    }
    q.error=error.conversationWait?error.message:'本次派发结果待核对，剩余图项在叠境等待。';
    if(error.notDispatched)delete q.sendingId;
   }
   await save(id);
   return;
  }
 });}
 async function setDispatchPaused(id,input){return locked(id,async()=>{
  const r=reviewFor(id,input),q=r.dispatchQueue;
  if(typeof input.paused!=='boolean'||!q||r.cancelledAt||superseded(id,r)||r.adoption)
   fail('当前批次无法调整派发状态，请刷新详情。',409);
  if(!!q.pausedAt===input.paused)return;
  if(!input.paused&&r.styleWorkflow)await boundRestyleWorkflow(service,r.workflow);
  const {pausedAt,resumeTurnId}=q,revision=service.current(id).revision;
  if(input.paused)q.pausedAt=now();
  else{
   delete q.pausedAt;
   if(q.interruption&&!q.error)q.resumeTurnId=q.interruption.turnId;
  }
  try{await save(id);}catch(error){
   if(pausedAt)q.pausedAt=pausedAt;else delete q.pausedAt;
   if(resumeTurnId)q.resumeTurnId=resumeTurnId;else delete q.resumeTurnId;
   if(service.current(id).revision===revision+1)service.current(id).revision=revision;
   throw error;
  }
  if(!input.paused)sessionDispatchQueues.add(queueKey(id,r));
 });}
 async function resume(id,input){return locked(id,async()=>{
  const r=reviewFor(id,input),q=r.dispatchQueue;
  if(input.confirmed!==true||r.cancelledAt||superseded(id,r)||!q?.interruption||q.error||q.pausedAt)
   fail('当前批次没有等待恢复的主聊天队列，请刷新详情。',409);
  if(r.styleWorkflow)await boundRestyleWorkflow(service,r.workflow);
  if(q.resumeTurnId===q.interruption.turnId){sessionDispatchQueues.add(queueKey(id,r));return result(id,input.batchId,r);}
  q.resumeTurnId=q.interruption.turnId;
  try{await save(id);}catch(error){delete q.resumeTurnId;throw error;}
  sessionDispatchQueues.add(queueKey(id,r));
  return result(id,input.batchId,r);
 });}
 async function retry(id,input,validate,{fromBatchRecovery=false}={}){return locked(id,()=>withWorkflowAdmission(service,id,async()=>{
  const r=reviewFor(id,input),project=service.current(id),member=r.members.find(m=>m.itemId===input.itemId),q=r.dispatchQueue;
  if(input.confirmed!==true||typeof input.requestId!=='string'||!member?.approvalId||!q?.pageIds.includes(member.source.pageId)||q.pausedAt||r.cancelledAt||superseded(id,r))
   fail('请在原批次确认要重试的图项。',409);
  const retries=batchVisualRetryControls(project,member.approvalId);
  if(retries.some(control=>control.requestId===input.requestId))return result(id,input.batchId,r);
  if(q.error||q.sendingId||currentRequestId(project,member)!==input.requestId||!memberState(id,member,r).canRetry)
   fail('未能确认本图可以重试，请核对原请求。',409);
  if(r.styleWorkflow&&member.input.structureReference&&!member.input.detailTarget)await boundRestyleWorkflow(service,r.workflow);
  checkSource(id,member.source);
  await validate(project,member.source.pageId,input.requestId,q.binding);
  // 结束原等待与登记接续编号一起原子保存，队列只认接续编号。
  const requestId=randomUUID();
  await saveTaskControl(service,id,{stage:'visual',requestId:input.requestId,action:'stop',operationId:'batch-visual-retry-'+requestId,
   batchRetry:{approvalId:member.approvalId,requestId,...(fromBatchRecovery?{fromBatchRecovery:true}:{})}},()=>{});
  if(fromBatchRecovery)sessionDispatchQueues.add(queueKey(id,r));
  else sessionRetries.add(retryKey(id,r,requestId));
  return result(id,input.batchId,r);
 }));}
 async function advance(id,input,submit) {return locked(id,async()=>{
  const r=reviewFor(id,input);if(r.cancelledAt)fail('批量任务已取消。',409);if(!r.confirmedAt)fail('请先在总览一次确认本批次范围与预算',409);
  if(r.dispatchQueue)return result(id,input.batchId,r);
  if(r.styleWorkflow)await boundRestyleWorkflow(service,r.workflow);
  if(r.styleWorkflow)fail('本批次需要先在已绑定的工程主聊天执行整批只读规划。',409);
  for(const m of r.members.filter(m=>!m.priorRequestId&&(!input.readyPageIds||input.readyPageIds.includes(m.source.pageId)))){
   if(r.cancelledAt)break;
   // 已有原请求（含失败或未知）只核对；恢复不另起调用。
   if(hasRequest(id,m))continue;
   try{checkSource(id,m.source);await submit(memberRequest(id,m));delete m.dispatchError;m.submittedAt??=now();}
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
  const pairs=choices.map(c=>{
   const m=r.members.find(m=>m.itemId===c.itemId),view=m&&selectableMemberState(id,m,r),candidate=view?.candidates.find(v=>v.id===c.candidateId);
   if(!candidate)fail('候选必须属于总览中的对应图项',409);
   const alreadySelected=view.selection?.candidateId===candidate.id;
   if(!view.selection)checkSource(id,m.source);
   if(candidate.canvasPlacement&&!candidate.onCanvas)fail(`「${m.name}」已采用的图层已移出画布，请核对原图层记录。`,409);
   return {m,candidate,alreadyPlaced:alreadySelected&&candidate.onCanvas};
  });
  for(const {m,candidate,alreadyPlaced} of pairs){
   if(alreadyPlaced)continue;
   assertVisualCandidateReviewed(service,id,candidate);
   const project=service.current(id);
   if(project.visualDrafts.attempts.some(a=>a.context?.pageId===m.source.pageId&&a.inputDigest!==m.input.digest&&blocksNewBatch(project,a)))fail('该图另有在途或未知请求，请先核对原调用再选用历史候选',409);
   await visual.image(id,candidate.id);
  }
  for(const {m,candidate,alreadyPlaced} of pairs){
   if(alreadyPlaced)continue;
   if(visualPageState(service.current(id),m.source.pageId).input?.digest!==candidate.inputDigest)await visual.restoreInput(id,{pageId:m.source.pageId,candidateId:candidate.id});
   await visual.select(id,{pageId:m.source.pageId,candidateId:candidate.id,inputDigest:candidate.inputDigest,actor:'user',confirmationEvidence:input.confirmationEvidence});
   const bytes=await visual.image(id,candidate.id);
   const placement=await service.placeVisualPng(id,candidate.id,bytes,{width:m.input.width,height:m.input.height},{useEffective:true});
   if(!placement)fail(`「${m.name}」已选用，但画布或原需求已有变化，图层尚未放入。`,409);
   m.selection=copy(visualPageState(service.current(id),m.source.pageId).selection);await save(id);
  }
  return result(id,input.batchId,r);
 });}
 const hasStyleWorkflow=(id,input)=>reviewFor(id,input).styleWorkflow===true;
 function archivedCandidateScope(id,input){
  const review=reviewFor(id,input),member=review.members.find(item=>item.itemId===input.itemId);
  if(!member||!selectableMemberState(id,member,review).candidates.some(candidate=>candidate.id===input.candidateId))
   fail('候选必须属于总览中的对应图项',409);
  return {projectId:id,pageId:member.source.pageId,candidateId:input.candidateId};
 }
 const activeStyleRequest=(id,context,requestId)=>dispatchReviews(id).some(review=>review.id===context.reviewId&&styleRequestId(review)===requestId&&stylePlanPending(review));
 return {state,management,cancel,matchesDraft,settings,review,adopt,approve,advance,select,queueDispatch,dispatchNext,dispatchRequests,hasDispatchQueue,hasQueuedApproval,retry,resume,setDispatchPaused,
  planRecovery,queueRecovery,nextRecoveryCheck,finishRecoveryCheck,
  hasStyleWorkflow,archivedCandidateScope,activeStyleRequest,prepareStylePlan,acceptStylePlan};
}
