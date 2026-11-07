const clone=v=>structuredClone(v);
export async function taskRecovery(project,bridges,{drafts=[],assemblies=[]}={}){
 const tasks=[];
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
  const visualReview=stage==='visual'?candidate?.preservationReview:null,visualReviewRequired=stage==='visual'&&!!candidate&&(candidate.reviewRequired===true||!!visualReview),visualReviewCurrent=!!visualReview&&visualReview.inputDigest===candidate.inputDigest&&visualReview.candidateSha256===(candidate.effective?.sha256??candidate.sha256),visualReviewFailed=visualReviewRequired&&visualReviewCurrent&&visualReview.status==='failed',visualReviewPending=visualReviewRequired&&(!visualReviewCurrent||!['pass','failed'].includes(visualReview.status));
  revisionRequired||=visualReviewFailed;
  const visualReviewIssue=visualReviewFailed?'原视觉稿保留要求未通过，待修订':visualReviewPending?'原视觉稿保留要求待实际审核':null;
  const version=stage==='component'?(project.versions??[]).find(v=>v.id===(item.binding?.versionId??candidate?.versionId??(item.deferredApplication?item.deliveredVersionId:null))):null,g=version?.generation;
  const qualified=!!(version?.sha256&&g&&g.taskId===item.id&&g.requestId===item.requestId&&g.approvalId===item.approval?.id&&g.componentId===item.componentId&&item.contractSha256&&g.contractSha256===item.contractSha256&&(project.components??[]).some(c=>c.id===version.componentId));
  const deferredSaved=stage==='component'&&item.deferredApplication===true&&qualified&&version.id===item.deliveredVersionId;
  const bound=qualified&&item.binding?.componentId===version.componentId&&item.binding?.versionId===version.id;
  const analysisSaved=stage==='analysis'&&((project.referencePlanning?.versions??[]).some(d=>d.basis?.requestId===item.requestId||context.inputDigest&&d.basis?.inputDigest===context.inputDigest&&d.basis?.pageId===context.pageId)||(project.stylePages?.creations??[]).some(c=>c.plan?.requestId===item.requestId));
  const visualSelected=stage==='visual'&&candidate&&(project.visualDrafts?.selection?.candidateId===candidate.id||Object.values(project.visualDrafts?.pageSelections??{}).some(s=>s.candidateId===candidate.id));
  const candidateReady=stage==='visual'?!!candidate&&!visualSelected&&!visualReviewIssue:stage==='component'&&qualified&&!!candidate&&!bound;
  const rejected=stage==='component'&&['rejected_content','needs_targeted_review'].includes(item.status);
  const awaitingReview=visualReviewPending||stage==='component'&&!qualified&&!rejected&&(!!candidate||!!item.candidate||['saved_pending_review','reviewed'].includes(item.status));
  const completed=!revisionRequired&&!visualReviewPending&&(stage==='component'?bound:status==='completed'&&(stage==='analysis'?analysisSaved:visualSelected));
  const unverified=!deferredSaved&&status==='completed'&&!completed&&!candidateReady&&!awaitingReview&&!revisionRequired&&!rejected;
  const stopped=['failed','closed'].includes(status)||stage==='component'&&['paused','budget_exhausted','ended_with_missing','blocked_undispatched'].includes(item.status);
  const state=savedReturn?'save_failed':status==='closed'?'closed':revisionRequired?'revision_required':completed?'completed':deferredSaved?'saved_pending_placement':candidateReady?'candidate_ready':awaitingReview?'awaiting_review':unverified?'result_unverified':rejected?'quality_failed':status==='failed'?'failed':stopped?'stopped':status==='unknown'||record.restored&&(attempt?.dispatchedAt||record.execution?.startedAt||item.inFlight)?'unknown':status==='running'?'running':item.inFlight?'unknown':'queued';
  const approval=stage==='visual'?(project.visualDrafts.approvals??[]).find(a=>a.id===attempt?.approvalId):item.approval;
  const componentCalls=stage==='component'?Math.max(new Set((item.events??[]).map(e=>e.application?.work?.attempt_id).filter(Boolean)).size,...(item.events??[]).flatMap(e=>[e.application?.authority?.result?.reserved_calls,e.application?.authority?.result?.summary?.reserved_calls]).filter(Number.isInteger),0):null;
  const usedCalls=stage==='visual'?(project.visualDrafts.attempts??[]).filter(a=>a.approvalId===approval?.id&&a.dispatchedAt).length:stage==='analysis'?0:componentCalls;
  const componentRemaining=componentCalls>0||!item.initialized?Math.max(0,item.maxCalls-componentCalls):null;
  const confirmedRemaining=item.recovery?.remainingCalls;
  const remainingCalls=stage==='visual'?Math.max(0,(approval?.maxCalls??0)-usedCalls):stage==='analysis'?0:unreconciledReservation?null:Number.isInteger(confirmedRemaining)?(componentRemaining===null?confirmedRemaining:Math.min(confirmedRemaining,componentRemaining)):componentRemaining;
  const recovery=stage==='component'&&item.recovery?{checkedAt:item.recovery.checkedAt,remainingCalls,nextAction:historical?'reconcile_original_project':unreconciledReservation?'reconcile_evidence':item.recovery.nextAction,issues:clone(item.recovery.issues??[]),canContinue:!historical&&!unreconciledReservation&&item.recovery.canContinue===true,authentication:item.recovery.authentication}:null;
  const reservedAttempts=new Set((item.events??[]).map(e=>e.application?.work?.attempt_id).filter(Boolean)),startedAttempts=new Set((item.events??[]).filter(e=>!e.application?.authority?.error&&(e.application?.authority?.image_started||e.input?.operation==='accept-return'&&!e.lateReturn)).map(e=>e.application?.authority?.attempt_id??e.input?.arguments?.attempt_id).filter(Boolean));
  const uncertain=status==='unknown'||record.restored===true||item.status==='timeout';
  const reservedCount=stage==='component'?Math.max(componentCalls,startedAttempts.size):0;
  const budget={maxCalls:item.maxCalls??approval?.maxCalls??0,usedCalls:stage==='component'?startedAttempts.size:usedCalls,reservedCalls:stage==='component'&&!uncertain?[...reservedAttempts].filter(a=>!startedAttempts.has(a)).length:0,unknownCalls:stage==='component'?Math.max(0,reservedCount-startedAttempts.size-(uncertain?0:[...reservedAttempts].filter(a=>!startedAttempts.has(a)).length)):0,remainingCalls};
  if(stage==='component'&&item.initialized&&!componentCalls&&!Number.isInteger(confirmedRemaining))Object.assign(budget,{usedCalls:null,reservedCalls:null,unknownCalls:null,remainingCalls:null});
  if(unreconciledReservation)budget.unknownCalls=null;
  const canCoordinate=stage==='component'&&!!recovery&&!historical&&!qualified&&!item.binding&&!item.candidateId&&!item.supplementalDeliveries?.length;
  const delivery=value=>value?{status:value.status,error:value.error??null}:null;
  tasks.push({stage,projectId:project.id,requestId:item.requestId,taskId:item.id??attempt?.id??null,pageId:item.pageId??record.context?.pageId,interfaceVersionId:item.interfaceVersionId??record.context?.interfaceVersionId??null,targetThreadId:record.targetThreadId??item.request?.targetThreadId??null,state,status,historical,budgetTransferable:!historical,budget,usedCalls,remainingCalls,maxCalls:item.maxCalls??approval?.maxCalls??0,approvalId:item.approval?.id??approval?.id??null,workflow:clone(item.workflow??record.context?.workflow??null),inputDigest:record.context?.inputDigest??item.listDigest??null,continuation:clone(project.taskContinuation?.requests?.[stage+':'+item.requestId]??null),execution:clone(record.execution??null),imageExecution:clone(stage==='component'?item.scheduling??null:null),createdAt:record.createdAt??item.createdAt??null,updatedAt:record.updatedAt??item.updatedAt??null,recovery,coordination:delivery(record.coordinationDelivery??item.request?.coordinationDelivery),production:delivery(record.productionDelivery??item.request?.productionDelivery),closurePending,actions:{check:!historical,restoreReturn:!historical&&savedReturn&&!closurePending,closeAnalysis:!historical&&stage==='analysis'&&context.kind==='reference-analysis'&&(closurePending||status==='unknown'&&!savedReturn),coordinate:canCoordinate,continueOriginal:canCoordinate&&recovery.canContinue&&remainingCalls>0&&!item.inFlight&&!['failed','completed','closed','unknown'].includes(status)},result:closurePending?'结束等待记录待补存':visualReviewIssue??(revisionRequired?(stage==='analysis'?'原分析返回已保留，清单待修订':'原返回已保留，待核对与修订'):completed?'已保存原成果':deferredSaved?'合格素材已保存，恢复本批后装配':savedReturn?'已收到原返回，等待保存':candidateReady?'原候选已保存，待比较采用':awaitingReview?'原候选待实际审核':unverified?'原返回已保留，成果归属待核对':null),reason:record.pendingReturn?.error??record.persistenceError??visualReviewIssue??record.error??(!completed?record.application?.message:null)??item.error??(rejected?(item.events??[]).findLast(e=>e.input?.operation==='reject-reviewed'&&!e.application?.authority?.error)?.input.arguments?.reason:null)??(unverified?'原请求已收到完成回复，尚无可核对的业务成果归属':null),nextAction:closurePending?'save_closed_record':savedReturn?'restore_return':state==='closed'?'view_original_record':state==='failed'?'review_failure':visualReviewIssue?'view_candidate':revisionRequired?(stage==='analysis'?'revise_analysis':'review_original_result'):state==='unknown'?'verify_original_call':state==='completed'?'view_result':deferredSaved?'resume_original_batch':state==='awaiting_review'?'review_candidate':candidateReady?'view_candidate':unverified?'review_original_result':'check_original_request'});
 }
 for(const task of tasks){
  const stop=(project.executionStops??[]).find(s=>s.kind==='unstarted-batch'&&(s.members.some(m=>m.requestId===task.requestId)||s.approvals.some(a=>a.approvalId===task.approvalId)));
  if(stop){task.state='stopped';task.executionRetired=true;task.budgetTransferable=false;task.nextAction='view_original_record';task.reason=stop.reason;task.result='原未开始批次已永久停止，原批准与预算记录保留';for(const action of Object.keys(task.actions))task.actions[action]=false;if(task.recovery){task.recovery.canContinue=false;task.recovery.nextAction='view_original_record';}}
  else if(task.historical)task.nextAction='view_historical_record';else if(task.recovery&&!['save_failed','closed','failed','revision_required','unknown','completed','awaiting_review','candidate_ready','result_unverified','saved_pending_placement'].includes(task.state))task.nextAction=task.recovery.nextAction;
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
  const input=draft.operation?.input??{},requestId=draft.requestId??input.requestId,namespace=/\/api\/(visual|planning|component)-codex\/requests$/.exec(draft.operation?.path??'')?.[1],references=[...(draft.requestRefs??[]),...(namespace?[{namespace,requestId}]:[])],stages={planning:'analysis',visual:'visual',component:'component'},linked=summaries.filter(s=>s.tasks.some(t=>references.some(r=>r.requestId===t.requestId&&stages[r.namespace]===t.stage)));
  for(const s of linked.length?linked:(draft.scope?.selectedPageIds?.length?draft.scope.selectedPageIds:[undefined]).map(pageId=>group(pageId,input.batchId??draft.id))){
   s.drafts.push({id:draft.id,projectId:project.id,stage:draft.stage,role:draft.role,requestId,requestRefsError:draft.requestRefsError??null,preparation:draft.preparation?{status:draft.preparation.status,message:draft.preparation.message,diagnostic:draft.preparation.operation?.operation?{kind:draft.preparation.operation.operation.kind,state:draft.preparation.operation.operation.state,operationId:draft.preparation.operation.operation.operationId}:null}:null,message:draft.message??null});
  }
 }
 for(const s of summaries){
  s.historical=s.tasks.some(t=>t.historical)||(s.assembly?.members??[]).some(m=>project.portableRecovery?.requestIds?.includes(m.requestId));s.budgetTransferable=!s.historical;
  const task=s.tasks.find(t=>['save_failed','unknown','revision_required','awaiting_review'].includes(t.state))??s.tasks.find(t=>t.state!=='completed')??s.tasks[0];
  const budgets=[...new Map(s.tasks.map(t=>[t.stage==='visual'?t.approvalId??t.requestId:t.requestId,t.budget])).values()];
  for(const member of s.assembly?.members??[])if(member.kind!=='qualified-version'&&!s.requestIds.includes(member.requestId))budgets.push({maxCalls:member.maxCalls??null,usedCalls:null,reservedCalls:null,unknownCalls:null,remainingCalls:null});
  s.budget=Object.fromEntries(['maxCalls','usedCalls','reservedCalls','unknownCalls','remainingCalls'].map(key=>[key,budgets.some(b=>b[key]===null)?null:budgets.reduce((n,b)=>n+b[key],0)]));
  if(!budgets.length&&s.drafts.length)s.budget={maxCalls:null,usedCalls:null,reservedCalls:null,unknownCalls:null,remainingCalls:null};
  s.nextAction=task?{kind:task.nextAction,requestId:task.requestId,stage:task.stage}:s.assembly?{kind:s.assembly.closeout?.nextAction??'review_page',batchId:s.batchId}:s.drafts[0]?{kind:'review_draft',draftId:s.drafts[0].id}:null;
  const assembly=s.assembly;
  s.progress=assembly?{images:{qualified:assembly.qualified,placed:assembly.members.filter(m=>m.status==='placed').length,total:assembly.total},texts:{placed:assembly.texts.filter(t=>t.status==='placed').length,total:assembly.texts.length},layout:assembly.layout.status}:null;
  s.gaps=assembly?clone(assembly.closeout?.gaps??[...assembly.members.filter(m=>m.status!=='placed').map(m=>({kind:'image',componentId:m.componentId,message:`${m.name??m.componentId}：${m.production==='qualified'?'合格素材待装配':'图片制作或审核未完成'}`})),...assembly.texts.filter(t=>t.status!=='placed').map(t=>({kind:'text',textRef:t.textRef,message:`普通文字“${t.content}”${t.status==='conflict'?'关联冲突':'待独立关联'}`})),...(assembly.layout.status==='pass'?[]:[{kind:'layout',message:assembly.layout.status==='revise'?'布局需调整':'整屏布局待审核'}])]):[];
  if(assembly&&(!task||!['save_failed','unknown','revision_required','awaiting_review'].includes(task.state))){const kind=assembly.closeout?.nextAction??(assembly.layout.status==='revise'?'review_page':assembly.status==='complete'?'return_to_canvas':'resolve_gaps');s.nextAction={kind,batchId:s.batchId,requestId:kind==='verify_original_request'?assembly.closeout.requestId:task?.requestId,stage:'component'};}
  if(s.historical)s.nextAction={kind:'view_historical_record',requestId:task?.requestId,stage:task?.stage,...(assembly?{batchId:s.batchId}:{})};
  if((project.executionStops??[]).some(stop=>stop.batchId===s.batchId)){s.executionRetired=true;s.budgetTransferable=false;s.nextAction={kind:'view_original_record',requestId:task?.requestId,stage:task?.stage,...(assembly?{batchId:s.batchId}:{})};}
 }
 return {tasks,summaries,dispatchGranted:false};
}
