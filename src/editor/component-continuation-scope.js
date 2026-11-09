export const sameContinuationScope=(a,b)=>a.pageId===b.pageId&&a.interfaceVersionId===b.interfaceVersionId&&a.listDigest===b.listDigest&&a.componentId===b.componentId&&a.source.sha256===b.source.sha256;

export function continuationApprovalsInScope(generation,task){
 return [...(generation.successorApprovals??[]),...(generation.singleApprovals??[]),...(generation.solidSingleApprovals??[]),...(generation.intermediateApprovals??[])].filter(approval=>{
  const parent=generation.tasks.find(t=>t.id===approval.predecessorTaskId);
  return parent&&sameContinuationScope(parent,task);
 });
}
