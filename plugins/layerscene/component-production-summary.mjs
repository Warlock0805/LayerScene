// 仅在工具返回边界精简展示。冻结输入、授权、视觉审核和写入事务仍由原服务与账本校验。
export const compactOption={type:'boolean',description:'日常制作建议传 true，省略重复清单和历史。需要完整证据时省略或传 false。'};

export function checkCompact(value){
 if(value!==undefined&&typeof value!=='boolean')throw new Error('compact 只能是布尔值。');
}

function counts(members){
 const result={};
 for(const {status} of members)result[status]=(result[status]??0)+1;
 return result;
}

function remaining(reserved,limit){
 return Number.isInteger(reserved)&&Number.isInteger(limit)?limit-reserved:null;
}

function status(summary){
 const {call_evidence,solid_backups,final_phases,done,missing_components,...rest}=summary;
 const {recorded_return_receipts,verified_saved_candidates,unknown_dispatch_calls,conflicting_attempts}=call_evidence??{};
 return {...rest,remaining_calls:remaining(summary.reserved_calls,summary.call_limit),
  ...(done?{done_count:done.length}:{}),...(missing_components?{missing_components_count:missing_components.length}:{}),
  ...(call_evidence?{call_evidence:{recorded_return_receipts,verified_saved_candidates,unknown_dispatch_calls,conflicting_attempts}}:{})};
}

function latest(member){
 if(!member)return null;
 const {componentId,stageComponentId,stages,status,reason}=member;
 return {componentId,stageComponentId,status,reason,stage:stages?.at(-1)};
}

export function compactRun(run){
 const {requestId,contractPath,contractSha256,outputDirectory,summary,target,route,paused,authorityError,members,confirmation}=run;
 const {projectId,pageId,sourceVersionId,sourceSha256,revisionId,listVersion,listPath,listSha256,approvalId}=target;
 const next=summary.next?.component_id;
 return {requestId,contractPath,contractSha256,outputDirectory,route,paused,authorityError,
  target:{projectId,pageId,sourceVersionId,sourceSha256,revisionId,listVersion,listPath,listSha256,approvalId},
  receiptSha256:confirmation?.receipt_sha256,summary:status(summary),total:members.length,counts:counts(members),
  current:next?latest(members.find(m=>m.stageComponentId===next)):null,
  attention:members.filter(m=>m.status==='needs-attention'&&m.stages.length).map(latest)};
}

export function compactCanvasBatch(result){
 const {batchId,projectId,approval,items,workflow,workflowRoot,analysisIssue,seriesValidated}=result;
 return {batchId,projectId,approval,workflow,workflowRoot,analysisIssue,seriesValidated,
  workflowSource:result.workflowSource,productionSource:result.productionSource,
  productionWorkflow:result.productionWorkflow,productionRoot:result.productionRoot,productionIssue:result.productionIssue,items:items.map(item=>{
  const {id,workItemId,pageId,pageName,status,reason,analysisIssue,analysisTarget,productionTarget,approvedTarget,runs}=item;
  const {seriesIndex,seriesId,name,canvas,componentCount,list}=item;
  return {id,workItemId,pageId,pageName,status,reason,analysisIssue,analysisTarget,seriesIndex,seriesId,name,canvas,
   componentCount,rowCount:list?.rows.length,seriesReview:list?.seriesReview,
   productionTarget,approvedTarget,productionPlan:item.productionPlan,runs:runs.map(compactRun)};
 })};
}

function requestRef(request){
 if(!request)return null;
 const {listEntryId,approvalId,itemId,inputDirectory,outputDirectory,contractSha256,endAt,claimedAt}=request;
 return {listEntryId,approvalId,itemId,inputDirectory,outputDirectory,contractSha256,endAt,claimedAt};
}

export function compactWorkbench(result){
 if(result.pages){
  return {batchId:result.batchId,pages:result.pages.map(page=>{
   const {itemId,name,listEntryId,listVersion,sourceVersionId,request,issues,members,componentDeliveryComplete,originalCalls}=page;
   return {itemId,name,listEntryId,listVersion,sourceVersionId,request:requestRef(request),issues,
    componentDeliveryComplete,total:members.length,counts:counts(members),
    attention:members.filter(m=>['in-flight','failed','unverified','pending-review'].includes(m.status))
     .map(m=>latest({...m,componentId:m.id})),
    originalCalls:originalCalls&&{...originalCalls,remaining:remaining(originalCalls.reserved,originalCalls.limit)}};
  })};
 }
 const {request,scope,mayStart,reused,reusable,restorationIssue,step}=result;
 // claim 的原确认只保留一份。advance 的冻结输入和审核所需的局部预览必须完整透传。
 return {request:requestRef(request),scope,mayStart,reused,restorationIssue,
  reusable:reusable?.map(({componentId,id,path,sha256})=>({componentId,id,path,sha256})),
  step:step?.summary?{...step,summary:status(step.summary)}:step};
}
