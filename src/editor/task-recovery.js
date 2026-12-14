import {layerReviewState} from './layer-layout-state.js';
import {directionReplacementFor} from './direction-replacement.js';
import {createHash} from 'node:crypto';
import {deliveredComponentVersion} from './version-reuse.js';
import {cancelledBatchVisualApproval,visualCanvasReviewPending,visualStoppedBeforeExecution} from './page-state.js';
import {linkedProduction,productionControl,productionControlActions,productionRecords,productionRestartRequired,productionWaitReason} from './workflow-task-control.js';
const clone=v=>structuredClone(v);
function taskProgress({state,execution}){
 if(['save_failed','candidate_ready','revision_required','awaiting_review','saved_pending_placement'].includes(state))return 'received';
 if(state==='result_unverified')return 'unknown';
 if(state==='quality_failed')return 'failed';
 if(['queued','reserved','running'].includes(state)){
  if(execution?.startedAt||execution?.state==='running'||state==='running'&&!execution)return 'running';
  return ['waiting','ready'].includes(execution?.state)?'scheduled':'dispatched';
 }
 return state;
}
export async function taskRecovery(project,bridges,{service,drafts=[],assemblies=[],reviews=[]}={}){
 const tasks=[];
 const originals=productionRecords(project);
 for(const [stage,records] of [['visual',project.visualDrafts?.requests],['analysis',project.referencePlanning?.requests],['component',project.componentGeneration?.tasks]])for(const item of records??[]){
  const historical=project.portableRecovery?.requestIds?.includes(item.requestId)===true;
  let record;if(historical)record=item.request??item;else try{record=await bridges[stage].inspectRequest(item.requestId);}catch(error){record={error:error.message};}
  record??=item.request??item;
  if(!historical&&record.context?.projectId&&record.context.projectId!==project.id)record={error:'原请求工程归属不符，请核对原记录'};
  const attempt=stage==='visual'?(project.visualDrafts.attempts??[]).find(a=>a.requestId===item.requestId):null;
  const savedReturn=!!record.pendingReturn||!!record.persistenceError;
  const unreconciledReservation=stage==='component'&&(item.operations??[]).some(o=>o.operation==='advance'&&!(item.events??[]).some(e=>e.operationId===o.operationId));
  const status=record.status??item.requestStatus??item.status;
  const closurePending=stage==='analysis'&&status==='closed'&&!!record.persistenceError;
  let revisionRequired=record.application?.status==='rejected'||stage==='analysis'&&record.application?.status==='conflict';
  const context=record.context??{},candidate=stage==='component'?(project.instanceEditing?.candidates??[]).find(c=>c.id===item.candidateId&&c.requestId===item.requestId&&c.kind==='component-generation'):stage==='visual'?(project.visualDrafts?.candidates??[]).find(c=>c.requestId===item.requestId||context.attemptId&&c.attemptId===context.attemptId):null;
  const layerLayoutReview=stage==='visual'&&candidate&&layerReviewState(project,project.pages.find(p=>p.id===candidate.pageId),candidate);
  const visualPlaced=stage==='visual'&&!!candidate?.canvasPlacement;
  const visualReview=stage==='visual'?candidate?.preservationReview:null,visualReviewRequired=stage==='visual'&&!!candidate&&!visualPlaced&&(candidate.reviewRequired===true||!!visualReview),visualReviewCurrent=!!visualReview&&visualReview.inputDigest===candidate.inputDigest&&visualReview.candidateSha256===(candidate.effective?.sha256??candidate.sha256),visualReviewFailed=visualReviewRequired&&visualReviewCurrent&&visualReview.status==='failed',visualReviewPending=visualReviewRequired&&(!visualReviewCurrent||!['pass','failed'].includes(visualReview.status));
  const canvasReview=stage==='visual'&&!visualPlaced?candidate?.canvasReview:null;
  revisionRequired||=visualReviewFailed||canvasReview?.status==='failed';
  const visualReviewIssue=canvasReview?.status==='failed'?'原视觉稿逐项核对未通过，待修订':stage==='visual'&&visualCanvasReviewPending(candidate)?'原图已保存，等待独立审核回传':canvasReview?.status==='uncertain'?'独立审核已回传，部分检查仍需核实':visualReviewFailed?'原视觉稿保留要求未通过，待修订':visualReviewPending?'原视觉稿保留要求待实际审核':null;
  const originalVersion=stage==='component'?deliveredComponentVersion(project,item):null;
  const version=stage==='component'?(project.versions??[]).find(v=>v.id===(item.binding?.versionId??candidate?.versionId??(item.deferredApplication?item.deliveredVersionId:originalVersion?.id))):null,g=version?.generation;
  const qualified=!!(version?.sha256&&g&&g.taskId===item.id&&g.requestId===item.requestId&&g.approvalId===item.approval?.id&&g.componentId===item.componentId&&item.contractSha256&&g.contractSha256===item.contractSha256&&(project.components??[]).some(c=>c.id===version.componentId));
  const deferredSaved=stage==='component'&&item.deferredApplication===true&&qualified&&version.id===item.deliveredVersionId;
  const bound=qualified&&item.binding?.componentId===version.componentId&&item.binding?.versionId===version.id;
  const originalSaved=qualified&&version===originalVersion&&!!directionReplacementFor(project,item)&&status==='completed'&&item.status==='delivered'&&!item.inFlight&&!item.paused;
  const analysisSaved=stage==='analysis'&&((project.referencePlanning?.versions??[]).some(d=>d.basis?.requestId===item.requestId||context.inputDigest&&d.basis?.inputDigest===context.inputDigest&&d.basis?.pageId===context.pageId)||(project.stylePages?.creations??[]).some(c=>c.plan?.requestId===item.requestId));
  const visualSelected=stage==='visual'&&candidate&&(project.visualDrafts?.selection?.candidateId===candidate.id||Object.values(project.visualDrafts?.pageSelections??{}).some(s=>s.candidateId===candidate.id));
  const candidateReady=stage==='visual'?!!candidate&&!visualSelected&&!visualReviewIssue:stage==='component'&&qualified&&!!candidate&&!bound;
  const currentReview=stage==='component'&&item.attempt?.attempt_id?(item.events??[]).findLast(e=>!e.lateReturn&&!e.application?.authority?.error&&e.input?.arguments?.attempt_id===item.attempt.attempt_id&&['accept-return','commit-reviewed','reject-reviewed'].includes(e.input?.operation)):null;
  const rejected=stage==='component'&&(['rejected_content','needs_targeted_review'].includes(item.status)||['budget_exhausted','ended_with_missing'].includes(item.status)&&currentReview?.input.operation==='reject-reviewed');
  const rejectionReason=rejected?(currentReview?.input.operation==='reject-reviewed'?currentReview:(item.events??[]).findLast(e=>e.input?.operation==='reject-reviewed'&&!e.application?.authority?.error))?.input.arguments?.reason:null;
  const awaitingReview=visualReviewPending||stage==='component'&&!qualified&&!rejected&&(!!candidate||!!item.candidate||['saved_pending_review','reviewed'].includes(item.status));
  const completed=!revisionRequired&&!visualReviewPending&&(stage==='component'?bound||originalSaved:stage==='visual'&&visualPlaced||status==='completed'&&(stage==='analysis'?analysisSaved:visualSelected));
  const unverified=!deferredSaved&&status==='completed'&&!completed&&!candidateReady&&!awaitingReview&&!revisionRequired&&!rejected;
  const stopped=['failed','closed'].includes(status)||stage==='component'&&['paused','budget_exhausted','ended_with_missing','blocked_undispatched'].includes(item.status);
  const state=savedReturn?'save_failed':status==='closed'?'closed':revisionRequired?'revision_required':completed?'completed':deferredSaved?'saved_pending_placement':candidateReady?'candidate_ready':awaitingReview?'awaiting_review':unverified?'result_unverified':rejected?'quality_failed':status==='failed'?'failed':stopped?'stopped':status==='unknown'||record.restored&&(attempt?.dispatchedAt||record.execution?.startedAt||item.inFlight)?'unknown':status==='running'?'running':item.inFlight?'unknown':'queued';
  const approval=stage==='visual'?(project.visualDrafts.approvals??[]).find(a=>a.id===attempt?.approvalId):item.approval;
  const componentCalls=stage==='component'?Math.max(new Set((item.events??[]).map(e=>e.application?.work?.attempt_id).filter(Boolean)).size,...(item.events??[]).flatMap(e=>[e.application?.authority?.result?.reserved_calls,e.application?.authority?.result?.summary?.reserved_calls]).filter(Number.isInteger),0):null;
  const usedCalls=stage==='visual'?(project.visualDrafts.attempts??[]).filter(a=>a.approvalId===approval?.id&&a.dispatchedAt).length:stage==='analysis'?0:componentCalls;
  const componentRemaining=componentCalls>0||!item.initialized?Math.max(0,item.maxCalls-componentCalls):null;
  const confirmedRemaining=item.recovery?.remainingCalls;
  const remainingCalls=stage==='visual'?Math.max(0,(approval?.maxCalls??0)-usedCalls):stage==='analysis'?0:unreconciledReservation?null:Number.isInteger(confirmedRemaining)?(componentRemaining===null?confirmedRemaining:Math.min(confirmedRemaining,componentRemaining)):componentRemaining;
  const exhausted=stage==='component'&&(remainingCalls===0||item.status==='budget_exhausted');
  const recovery=stage==='component'&&item.recovery?{checkedAt:item.recovery.checkedAt,remainingCalls,nextAction:originalSaved?'view_result':historical?'reconcile_original_project':unreconciledReservation?'reconcile_evidence':item.recovery.nextAction,issues:clone(item.recovery.issues??[]),canContinue:!historical&&!unreconciledReservation&&item.recovery.canContinue===true,authentication:item.recovery.authentication}:null;
  const reservedAttempts=new Set((item.events??[]).map(e=>e.application?.work?.attempt_id).filter(Boolean)),startedAttempts=new Set((item.events??[]).filter(e=>!e.application?.authority?.error&&(e.application?.authority?.image_started||e.input?.operation==='accept-return'&&!e.lateReturn)).map(e=>e.application?.authority?.attempt_id??e.input?.arguments?.attempt_id).filter(Boolean));
  const uncertain=status==='unknown'||record.restored===true||item.status==='timeout';
  const reservedCount=stage==='component'?Math.max(componentCalls,startedAttempts.size):0;
  const budget={maxCalls:item.maxCalls??approval?.maxCalls??0,usedCalls:stage==='component'?startedAttempts.size:usedCalls,reservedCalls:stage==='component'&&!uncertain?[...reservedAttempts].filter(a=>!startedAttempts.has(a)).length:0,unknownCalls:stage==='component'?Math.max(0,reservedCount-startedAttempts.size-(uncertain?0:[...reservedAttempts].filter(a=>!startedAttempts.has(a)).length)):0,remainingCalls};
  if(stage==='component'&&item.initialized&&!componentCalls&&!Number.isInteger(confirmedRemaining))Object.assign(budget,{usedCalls:null,reservedCalls:null,unknownCalls:null,remainingCalls:null});
  if(unreconciledReservation)budget.unknownCalls=null;
  const canCoordinate=stage==='component'&&!!recovery&&!historical&&!qualified&&!item.binding&&!item.candidateId&&!item.supplementalDeliveries?.length;
  const delivery=value=>value?{status:value.status,error:value.error??null}:null;
  const handoffReason=state==='queued'&&record.responseWait?.handoffReceived&&!record.execution?.startedAt?'主聊天已接收，等待实际开始。':null;
  const submitted=stage==='visual'&&!!(record.receipt?.accepted||record.execution?.startedAt||attempt?.dispatchedAt);
  tasks.push({stage,...(layerLayoutReview?{layerLayoutReview}:{}),...(submitted?{submitted:true}:{}),projectId:project.id,requestId:item.requestId,taskId:item.id??attempt?.id??null,pageId:item.pageId??record.context?.pageId,interfaceVersionId:item.interfaceVersionId??record.context?.interfaceVersionId??null,targetThreadId:record.targetThreadId??item.request?.targetThreadId??null,state,status,historical,budgetTransferable:!historical,budget,usedCalls,remainingCalls,maxCalls:item.maxCalls??approval?.maxCalls??0,approvalId:item.approval?.id??approval?.id??null,workflow:clone(item.workflow??record.context?.workflow??null),inputDigest:record.context?.inputDigest??item.listDigest??null,continuation:clone(project.taskContinuation?.requests?.[stage+':'+item.requestId]??null),execution:clone(record.execution??null),imageExecution:clone(stage==='component'?item.scheduling??null:null),createdAt:record.createdAt??item.createdAt??null,updatedAt:record.updatedAt??item.updatedAt??null,recovery,coordination:delivery(record.coordinationDelivery??item.request?.coordinationDelivery),production:delivery(record.productionDelivery??item.request?.productionDelivery),closurePending,actions:{check:!historical,restoreReturn:!historical&&savedReturn&&!closurePending,closeAnalysis:!historical&&stage==='analysis'&&context.kind==='reference-analysis'&&(closurePending||status==='unknown'&&!savedReturn),coordinate:canCoordinate,continueOriginal:canCoordinate&&recovery.canContinue&&remainingCalls>0&&!item.inFlight&&!['failed','completed','closed','unknown'].includes(status)},result:closurePending?'结束等待记录待补存':visualReviewIssue??(revisionRequired?(stage==='analysis'?'原分析返回已保留，清单待修订':'原返回已保留，待核对与修订'):completed?(originalSaved?'原方向合格素材已保存到原版本':'已保存原成果'):deferredSaved?'合格素材已保存，恢复本批后装配':savedReturn?'已收到原返回，等待保存':candidateReady?'原候选已保存，待比较采用':rejected?(exhausted?'质量未通过，批准额度已用完；原候选与审核记录保留':'质量未通过，原候选与审核记录保留'):awaitingReview?'原候选待实际审核':unverified?'原返回已保留，成果归属待核对':null),reason:record.pendingReturn?.error??record.persistenceError??visualReviewIssue??rejectionReason??record.error??(!completed?record.application?.message:null)??item.error??handoffReason??(unverified?'原请求已收到完成回复，尚无可核对的业务成果归属':null),nextAction:closurePending?'save_closed_record':savedReturn?'restore_return':state==='closed'?'view_original_record':state==='failed'?'review_failure':state==='quality_failed'?(exhausted?'stop_at_approved_limit':'review_failed_candidate'):visualReviewIssue?'view_candidate':revisionRequired?(stage==='analysis'?'revise_analysis':'review_original_result'):state==='unknown'?'verify_original_call':state==='completed'?'view_result':deferredSaved?'resume_original_batch':state==='awaiting_review'?'review_candidate':candidateReady?'view_candidate':unverified?'review_original_result':'check_original_request'});
 }
 for(const task of tasks){
  const replaced=directionReplacementFor(project,task);
  if(replaced){task.directionReplacement={id:replaced.id,requirements:replaced.requirements,createdAt:replaced.createdAt};task.budgetTransferable=false;task.actions.continueOriginal=false;if(!['save_failed','unknown','awaiting_review','candidate_ready','completed','result_unverified','quality_failed'].includes(task.state)&&!project.componentGeneration?.tasks.find(t=>t.requestId===task.requestId)?.inFlight){task.state='stopped';task.reason='原方向已替换，新生成与重试已暂停；原返回继续归原版本保存和审核';}if(task.recovery)task.recovery.canContinue=false;}
  const stop=(project.executionStops??[]).find(s=>s.kind==='unstarted-batch'&&(s.members.some(m=>m.requestId===task.requestId)||s.approvals.some(a=>a.approvalId===task.approvalId)));
  if(stop){task.state='stopped';task.executionRetired=true;task.budgetTransferable=false;task.nextAction='view_original_record';task.reason=stop.reason;task.result='原未开始批次已永久停止，原批准与预算记录保留';for(const action of Object.keys(task.actions))task.actions[action]=false;if(task.recovery){task.recovery.canContinue=false;task.recovery.nextAction='view_original_record';}}
  else if(task.historical)task.nextAction='view_historical_record';else if(task.recovery&&!['save_failed','closed','failed','quality_failed','revision_required','unknown','completed','awaiting_review','candidate_ready','result_unverified','saved_pending_placement'].includes(task.state))task.nextAction=task.recovery.nextAction;
  const entry=originals.find(item=>item.stage===task.stage&&item.requestId===task.requestId);
  if(task.stage==='visual'&&cancelledBatchVisualApproval(project,task.approvalId)){
   task.budgetTransferable=false;
   if(visualStoppedBeforeExecution(project,task.requestId)){
    task.state='stopped';task.nextAction='view_original_record';task.reason='原批量任务已取消，本项未领取生图许可。';
   }else if(entry?.inFlight&&['queued','running'].includes(task.state)){
    task.state='stopping';task.reason='原批量任务已取消，正在等待已获许可的调用返回。';
   }
   continue;
  }
  if(!entry||!linkedProduction(entry,drafts)||task.historical||stop)continue;
  task.control=productionControl(project,entry);
  task.controlActions=productionControlActions(project,entry);
  // 展示整体稿执行者的实际区间，图片调用状态仍取原图片尝试。
  const visualExecution=task.stage==='visual'?task.execution:null;
  task.startedAt=visualExecution?.startedAt??entry.startedAt;
  task.endedAt=visualExecution?.endedAt??entry.endedAt;
  const wait=productionWaitReason(service,project,entry);
  if(wait&&task.state==='queued')task.reason=wait;
  if(entry.inFlight&&!entry.startedAt&&task.state==='running'){
   task.state='reserved';
   task.reason='原调用许可已领取，等待实际工具开始证据。';
  }
  if(service&&productionRestartRequired(service,entry.stage,entry.record)&&['queued','running','reserved'].includes(task.state)){
   const waiting=task.state==='queued'&&task.status==='queued'&&!entry.inFlight&&!task.execution?.reservedAt;
   task.state=waiting?'interrupted':'unknown';
   task.reason=waiting?'原制作许可尚未领取。继续后核对原范围、批准与制作聊天。':'服务重开前的原执行仍待核对，保留原许可和账本。';
   task.nextAction=waiting?'check_original_request':'verify_original_call';
   task.actions.continueOriginal=false;
  }
  if(!['paused','stopped','replaced'].includes(task.control?.state))continue;
  task.actions.continueOriginal=false;
  if(task.recovery)task.recovery.canContinue=false;
  if(task.control.state!=='paused')task.budgetTransferable=false;
  if(entry.inFlight&&task.state!=='unknown'&&task.state!=='save_failed'){
   if(task.control.state!=='paused')task.state='stopping';
   task.reason='保留已发出的原调用，等待真实返回或终态。';
  }else if(!entry.inFlight&&!entry.terminal&&['interrupted','queued','running','stopped'].includes(task.state)){
   task.state=task.control.state==='paused'?'paused':'stopped';
   task.reason=task.control.state==='paused'?'原任务已暂停，等待明确继续。':'原执行安排已结束，原账本与成果保持可查。';
   task.nextAction='view_original_record';
  }
 }
 // 批次在本地登记时就已冻结原请求，桥接记录要等到实际派发才会生成。
 const visualIds=new Set(tasks.filter(t=>t.stage==='visual').map(t=>t.requestId));
 for(const review of reviews)for(const member of review.members){
  const {requestId,approvalId,status,source}=member;
  if(!requestId||!approvalId||visualIds.has(requestId))continue;
  const held=['unknown','submitting','dispatched'].includes(status);
  const state=held?'unknown':status==='closed'||review.status==='continued'?'stopped':
   status==='failed'?'failed':review.status==='paused'?'paused':status==='approved'?'registered':'scheduled';
  const reason=member.error??(state==='paused'?'已暂停后续派发，等待明确继续。':review.reason)??
   (state==='scheduled'?'等待原批次派发。':state==='registered'?'等待提交原批次。':null);
  const maxCalls=member.effective.maxCalls,remainingCalls=held?null:maxCalls;
  tasks.push({stage:'visual',projectId:project.id,pageId:source.pageId,requestId,approvalId,
   batchId:review.batchId,reviewId:review.id,createdAt:review.createdAt,state,status,reason,
   budget:{maxCalls,usedCalls:0,reservedCalls:0,unknownCalls:held?null:0,remainingCalls},
   maxCalls,remainingCalls,usedCalls:0,nextAction:'view_original_record'});
 }
 for(const task of tasks){
  if(task.stage==='visual'&&!task.reviewId){
   const attempts=(project.visualDrafts?.attempts??[]).filter(item=>item.approvalId===task.approvalId&&item.dispatchedAt);
   const confirmed=attempt=>!!(attempt.startedAt||attempt.completedAt);
   task.budget.usedCalls=attempts.filter(confirmed).length;
   task.budget.unknownCalls=attempts.filter(attempt=>!confirmed(attempt)&&(attempt.status==='unknown'||attempt.requestId===task.requestId&&task.state==='unknown')).length;
   task.budget.reservedCalls=attempts.length-task.budget.usedCalls-task.budget.unknownCalls;
  }
  task.progress=taskProgress(task);
 }
 const summaries=[],groups=new Map();
 const group=(pageId,batchId)=>{const id=`${pageId??'project'}--${batchId}`,prior=groups.get(id);if(prior)return prior;const value={id,pageId,pageName:project.pages.find(p=>p.id===pageId)?.name??'原界面',batchId,requestIds:[],tasks:[],drafts:[],assembly:null};groups.set(id,value);summaries.push(value);return value;};
 for(const assembly of assemblies)group(assembly.pageId,assembly.batchId).assembly=clone(assembly);
 for(const task of tasks){
  const matching=task.stage==='component'?assemblies.filter(a=>a.members.some(m=>m.requestId===task.requestId)):[];
  const batch=[...(project.batchVisualCreation?.batches??[]),...(project.batchComponentProduction?.batches??[])].find(b=>(b.reviews??[]).some(r=>(r.members??[]).some(m=>m.requestId===task.requestId||m.approvalId&&m.approvalId===task.approvalId)));
  for(const batchId of matching.length?matching.map(a=>a.batchId):[batch?.batchId??task.approvalId??task.requestId]){const s=group(task.pageId,batchId);s.tasks.push(task);s.requestIds.push(task.requestId);}
 }
 for(const draft of drafts){
  const input=draft.operation?.input??{},requestId=draft.requestId??input.requestId,namespace=/\/api\/(visual|planning|component)-codex\/requests$/.exec(draft.operation?.path??'')?.[1],references=[...(draft.requestRefs??[]),...(namespace?[{namespace,requestId}]:[])],stages={planning:'analysis',visual:'visual',component:'component'},receipt=draft.submissionReceipt;
  const receipted=draft.stage==='submitted'&&receipt?.schema==='pending-component-result-v1'&&receipt.projectId===project.id&&receipt.draftId===draft.id&&receipt.intentRequestId===draft.requestId&&receipt.operationSha256===createHash('sha256').update(JSON.stringify(draft.operation)).digest('hex')&&Array.isArray(receipt.batchIds)&&receipt.batchIds.length>0&&new Set(receipt.batchIds).size===receipt.batchIds.length&&receipt.batchIds.every(id=>assemblies.some(a=>a.batchId===id&&draft.scope?.readyPageIds?.includes(a.pageId)));
  const linked=summaries.filter(s=>receipted&&receipt.batchIds.includes(s.batchId)&&draft.scope.readyPageIds.includes(s.pageId)||s.tasks.some(t=>references.some(r=>r.requestId===t.requestId&&stages[r.namespace]===t.stage)));
  for(const s of linked.length?linked:(draft.scope?.selectedPageIds?.length?draft.scope.selectedPageIds:[undefined]).map(pageId=>group(pageId,input.batchId??draft.id))){
   s.drafts.push({id:draft.id,projectId:project.id,stage:draft.stage,role:draft.role,requestId,requestRefsError:draft.requestRefsError??null,preparation:draft.preparation?{status:draft.preparation.status,message:draft.preparation.message,diagnostic:draft.preparation.operation?.operation?{kind:draft.preparation.operation.operation.kind,state:draft.preparation.operation.operation.state,operationId:draft.preparation.operation.operation.operationId}:null}:null,message:draft.message??null});
  }
 }
 for(const s of summaries){
  s.historical=s.tasks.some(t=>t.historical)||(s.assembly?.members??[]).some(m=>project.portableRecovery?.requestIds?.includes(m.requestId));s.budgetTransferable=!s.historical&&s.tasks.every(t=>t.budgetTransferable!==false);
  const task=s.tasks.find(t=>['save_failed','unknown','revision_required','awaiting_review'].includes(t.state))??s.tasks.find(t=>t.state!=='completed')??s.tasks[0];
  const budgets=[...new Map(s.tasks.map(t=>[t.stage==='visual'?t.approvalId??t.requestId:t.requestId,t.budget])).values()];
  for(const member of s.assembly?.members??[])if(member.kind!=='qualified-version'&&!s.requestIds.includes(member.requestId))budgets.push({maxCalls:member.maxCalls??null,usedCalls:null,reservedCalls:null,unknownCalls:null,remainingCalls:null});
  s.budget=Object.fromEntries(['maxCalls','usedCalls','reservedCalls','unknownCalls','remainingCalls'].map(key=>[key,budgets.some(b=>b[key]===null)?null:budgets.reduce((n,b)=>n+b[key],0)]));
  if(!budgets.length&&s.drafts.length)s.budget={maxCalls:null,usedCalls:null,reservedCalls:null,unknownCalls:null,remainingCalls:null};
  s.nextAction=task?{kind:task.nextAction,requestId:task.requestId,stage:task.stage}:s.assembly?{kind:s.assembly.closeout?.nextAction??'review_page',batchId:s.batchId}:s.drafts[0]?{kind:s.drafts[0].requestId?'check_draft_result':'review_draft',draftId:s.drafts[0].id}:null;
  const assembly=s.assembly;
  s.progress=assembly?{images:{qualified:assembly.qualified,placed:assembly.members.filter(m=>m.status==='placed').length,total:assembly.total},texts:{placed:assembly.texts.filter(t=>t.status==='placed').length,total:assembly.texts.length},layout:assembly.layout.status}:null;
  s.gaps=assembly?clone(assembly.closeout?.gaps??[...assembly.members.filter(m=>m.status!=='placed').map(m=>({kind:'image',componentId:m.componentId,message:`${m.name??m.componentId}：${m.production==='qualified'?'合格素材待装配':'图片制作或审核未完成'}`})),...assembly.texts.filter(t=>t.status!=='placed').map(t=>({kind:'text',textRef:t.textRef,message:`普通文字“${t.content}”${t.status==='conflict'?'关联冲突':'待独立关联'}`})),...(assembly.layout.status==='pass'?[]:[{kind:'layout',message:assembly.layout.status==='revise'?'布局需调整':'整屏布局待审核'}])]):[];
  if(assembly&&!(task?.directionReplacement&&task.state==='completed')&&(!task||!['save_failed','unknown','revision_required','awaiting_review'].includes(task.state))){const kind=assembly.closeout?.nextAction??(assembly.layout.status==='revise'?'review_page':assembly.status==='complete'?'return_to_canvas':'resolve_gaps');s.nextAction={kind,batchId:s.batchId,requestId:kind==='verify_original_request'?assembly.closeout.requestId:task?.requestId,stage:'component'};}
  if(s.historical)s.nextAction={kind:'view_historical_record',requestId:task?.requestId,stage:task?.stage,...(assembly?{batchId:s.batchId}:{})};
  if((project.executionStops??[]).some(stop=>stop.batchId===s.batchId)){s.executionRetired=true;s.budgetTransferable=false;s.nextAction={kind:'view_original_record',requestId:task?.requestId,stage:task?.stage,...(assembly?{batchId:s.batchId}:{})};}
 }
 return {tasks,summaries,dispatchGranted:false};
}
