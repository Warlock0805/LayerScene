const clone=v=>structuredClone(v);
export async function taskRecovery(project,bridges){
 const tasks=[];
 for(const [stage,records] of [['visual',project.visualDrafts?.requests],['analysis',project.referencePlanning?.requests],['component',project.componentGeneration?.tasks]])for(const item of records??[]){
  const historical=project.portableRecovery?.requestIds?.includes(item.requestId)===true;
  let record;if(historical)record=item.request??item;else try{record=await bridges[stage].inspectRequest(item.requestId);}catch(error){record={error:error.message};}
  record??=item.request??item;
  if(!historical&&record.context?.projectId&&record.context.projectId!==project.id)record={error:'原请求工程归属不符，请核对原记录'};
  const attempt=stage==='visual'?project.visualDrafts.attempts.find(a=>a.requestId===item.requestId):null;
  const savedReturn=!!record.pendingReturn||!!record.persistenceError;
  const status=record.status??item.requestStatus??item.status;
  const revisionRequired=record.application?.status==='rejected'||stage==='analysis'&&record.application?.status==='conflict';
  const context=record.context??{},candidate=stage==='component'?(project.instanceEditing?.candidates??[]).find(c=>c.id===item.candidateId&&c.requestId===item.requestId&&c.kind==='component-generation'):stage==='visual'?(project.visualDrafts?.candidates??[]).find(c=>c.requestId===item.requestId||context.attemptId&&c.attemptId===context.attemptId):null;
  const version=stage==='component'?(project.versions??[]).find(v=>v.id===(item.binding?.versionId??candidate?.versionId)):null,g=version?.generation;
  const qualified=!!(version?.sha256&&g&&g.taskId===item.id&&g.requestId===item.requestId&&g.approvalId===item.approval?.id&&g.componentId===item.componentId&&item.contractSha256&&g.contractSha256===item.contractSha256&&(project.components??[]).some(c=>c.id===version.componentId));
  const bound=qualified&&item.binding?.componentId===version.componentId&&item.binding?.versionId===version.id;
  const analysisSaved=stage==='analysis'&&((project.referencePlanning?.versions??[]).some(d=>d.basis?.requestId===item.requestId||context.inputDigest&&d.basis?.inputDigest===context.inputDigest&&d.basis?.pageId===context.pageId)||(project.stylePages?.creations??[]).some(c=>c.plan?.requestId===item.requestId));
  const visualSelected=stage==='visual'&&candidate&&(project.visualDrafts?.selection?.candidateId===candidate.id||Object.values(project.visualDrafts?.pageSelections??{}).some(s=>s.candidateId===candidate.id));
  const candidateReady=stage==='visual'?!!candidate&&!visualSelected:stage==='component'&&qualified&&!!candidate&&!bound;
  const rejected=stage==='component'&&['rejected_content','needs_targeted_review'].includes(item.status);
  const awaitingReview=stage==='component'&&!qualified&&!rejected&&(!!candidate||!!item.candidate||['saved_pending_review','reviewed'].includes(item.status));
  const completed=!revisionRequired&&(stage==='component'?bound:status==='completed'&&(stage==='analysis'?analysisSaved:visualSelected));
  const unverified=status==='completed'&&!completed&&!candidateReady&&!awaitingReview&&!revisionRequired&&!rejected;
  const stopped=['failed','closed'].includes(status)||stage==='component'&&['paused','budget_exhausted','ended_with_missing','blocked_undispatched'].includes(item.status);
  const state=savedReturn?'save_failed':revisionRequired?'revision_required':completed?'completed':candidateReady?'candidate_ready':awaitingReview?'awaiting_review':unverified?'result_unverified':rejected?'quality_failed':stopped?'stopped':status==='unknown'||record.restored&&(attempt?.dispatchedAt||record.execution?.startedAt||item.inFlight)?'unknown':status==='running'?'running':item.inFlight?'unknown':'queued';
  const approval=stage==='visual'?project.visualDrafts.approvals.find(a=>a.id===attempt?.approvalId):item.approval;
  const componentCalls=stage==='component'?Math.max(new Set((item.events??[]).map(e=>e.application?.work?.attempt_id).filter(Boolean)).size,...(item.events??[]).flatMap(e=>[e.application?.authority?.result?.reserved_calls,e.application?.authority?.result?.summary?.reserved_calls]).filter(Number.isInteger),0):null;
  const usedCalls=stage==='visual'?project.visualDrafts.attempts.filter(a=>a.approvalId===approval?.id&&a.dispatchedAt).length:stage==='analysis'?0:componentCalls;
  const componentRemaining=componentCalls>0||!item.initialized?Math.max(0,item.maxCalls-componentCalls):null;
  const confirmedRemaining=item.recovery?.remainingCalls;
  const remainingCalls=stage==='visual'?Math.max(0,(approval?.maxCalls??0)-usedCalls):stage==='analysis'?0:Number.isInteger(confirmedRemaining)?(componentRemaining===null?confirmedRemaining:Math.min(confirmedRemaining,componentRemaining)):componentRemaining;
  tasks.push({stage,requestId:item.requestId,taskId:item.id??attempt?.id??null,pageId:item.pageId??record.context?.pageId,interfaceVersionId:item.interfaceVersionId??record.context?.interfaceVersionId??null,targetThreadId:record.targetThreadId??item.request?.targetThreadId??null,state,status,usedCalls,remainingCalls,maxCalls:item.maxCalls??approval?.maxCalls??0,approvalId:item.approval?.id??approval?.id??null,workflow:clone(item.workflow??record.context?.workflow??null),inputDigest:record.context?.inputDigest??item.listDigest??null,execution:clone(record.execution??item.scheduling??null),result:revisionRequired?(stage==='analysis'?'原分析返回已保留，清单待修订':'原返回已保留，待核对与修订'):completed?'已保存原成果':savedReturn?'已收到原返回，等待保存':candidateReady?'原候选已保存，待比较采用':awaitingReview?'原候选待实际审核':unverified?'原返回已保留，成果归属待核对':null,reason:record.pendingReturn?.error??record.error??(!completed?record.application?.message:null)??item.error??(rejected?(item.events??[]).findLast(e=>e.input?.operation==='reject-reviewed'&&!e.application?.authority?.error)?.input.arguments?.reason:null)??(unverified?'原请求已收到完成回复，尚无可核对的业务成果归属':null),nextAction:savedReturn?'restore_return':revisionRequired?(stage==='analysis'?'revise_analysis':'review_original_result'):state==='unknown'?'verify_original_call':state==='completed'?'view_result':state==='awaiting_review'?'review_candidate':candidateReady?'view_candidate':unverified?'review_original_result':stage==='component'?'continue_original_task':'check_original_request'});
 }
 return {tasks,dispatchGranted:false};
}
