// 页面读模型不改变历史记录、批准摘要或原始素材。
export function visualPageState(project,pageId) {
 const s={approvals:[],attempts:[],requests:[],candidates:[],...project.visualDrafts};
 if(!pageId)return s;
 const candidatePage=c=>c.pageId??s.attempts.find(a=>a.id===c.attemptId)?.context?.pageId??s.approvals.find(a=>a.id===c.approvalId)?.input?.pageId;
 const input=s.pageInputs?.[pageId]??(s.input?.pageId===pageId?s.input:null);
 const selection=s.pageSelections?.[pageId]??(s.selection&&(s.selection.pageId===pageId||candidatePage(s.candidates.find(c=>c.id===s.selection.candidateId)??{})===pageId)?s.selection:null);
 return {...s,input,selection,candidates:s.candidates.filter(c=>candidatePage(c)===pageId),attempts:s.attempts.filter(a=>a.context?.pageId===pageId),requests:s.requests.filter(r=>r.context?.pageId===pageId)};
}
export function pageDraft(project,pageId) {
 const plan=project.referencePlanning;if(!plan)return null;
 const analyses=project.continuousCreation?.analyses??[],a=analyses.find(a=>a.key===project.continuousCreation?.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),input=(plan.requests??[]).find(r=>r.requestId===a?.requestId)?.context?.inputDigest??a?.draftInputDigest;
 const versions=[...(plan.versions??[])].reverse().filter(d=>d.basis?.pageId===pageId);
 return versions.find(d=>input&&d.basis.inputDigest===input)??versions[0]??(plan.draft?.basis?.pageId===pageId?plan.draft:null);
}
