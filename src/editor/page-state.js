// 页面读模型不改变历史记录、批准摘要或原始素材。
export function analysisRecheckInstructions(instructions='') {
 return '实际查看原图，对照 context.previousDraft 中已保存的用户清单修订与待核验标注，核实组件边界及普通文字归属；保留用户已明确的拆分意图，仅在关键冲突时提出具体问题。'+(instructions.trim()?' 补充要求：'+instructions.trim():'');
}
export function orderedPages(project,mode='created') {
 return project.pages.map((page,index)=>{const time=Date.parse(page.createdAt);return {page,index,time:Number.isFinite(time)?time:-Infinity};})
  .sort((a,b)=>(mode==='name'?a.page.name.localeCompare(b.page.name,'zh-CN',{numeric:true}):a.time-b.time)||a.index-b.index)
  .map(entry=>entry.page);
}
export const visualScreenshotFunctions='沿用当前原图的页面功能和元素';
export const legacyVisualScreenshotFunctions='保留当前原图的全部功能内容、普通文案与数值';
export const requiresCanvasRestyleReview=input=>input?.creationControls?.layout==='preserve'&&input.creationControls.style==='change';
export function visualFunctionsForSource(value,structureReferenceId,textControl){
 return structureReferenceId&&textControl==='change'&&value?.trim()===legacyVisualScreenshotFunctions?visualScreenshotFunctions:value;
}
export function visualPageState(project,pageId) {
 const s={approvals:[],attempts:[],requests:[],candidates:[],...project.visualDrafts};
 if(!pageId)return s;
 const candidatePage=c=>c.pageId??s.attempts.find(a=>a.id===c.attemptId)?.context?.pageId??s.approvals.find(a=>a.id===c.approvalId)?.input?.pageId;
 const input=s.pageInputs?.[pageId]??(s.input?.pageId===pageId?s.input:null);
 const selection=s.pageSelections?.[pageId]??(s.selection&&(s.selection.pageId===pageId||candidatePage(s.candidates.find(c=>c.id===s.selection.candidateId)??{})===pageId)?s.selection:null);
 return {...s,input,selection,restoredRevision:s.pageRestoredRevisions?.[pageId]??(s.restoredRevision?.pageId===pageId?s.restoredRevision:null),candidates:s.candidates.filter(c=>candidatePage(c)===pageId),attempts:s.attempts.filter(a=>a.context?.pageId===pageId),requests:s.requests.filter(r=>r.context?.pageId===pageId)};
}

export function latestCanvasVisual(project,pageId){
 const page=project.pages.find(p=>p.id===pageId);
 return visualPageState(project,pageId).candidates.findLast(candidate=>{
  const placement=candidate.canvasPlacement;
  return placement&&!project.visualSourceTrash?.includes(candidate.id)&&page?.instances.some(layer=>layer.id===placement.instanceId&&layer.versionId===placement.versionId&&layer.visible!==false&&!page.groups?.some(group=>group.id===layer.groupId&&group.visible===false));
 });
}

export function visualSourceName(project,candidate){
 const state=visualPageState(project);
 const pageId=candidate.pageId??state.attempts.find(a=>a.id===candidate.attemptId)?.context?.pageId??state.approvals.find(a=>a.id===candidate.approvalId)?.input?.pageId;
 const page=project.pages.find(p=>p.id===pageId)??project.deletedPages?.find(r=>r.page.id===pageId)?.page;
 const number=visualPageState(project,pageId).candidates.findIndex(c=>c.id===candidate.id)+1;
 return (page?page.name+' · ':'')+'生成版本 '+number;
}

export function directionReplacementFor(project,target){
 const approvalId=target.approval?.id??target.approvalId;
 return (project.directionReplacements?.records??[]).find(record=>record.affected.some(a=>
  a.requestId&&a.requestId===target.requestId||
  a.stage==='component'&&a.approvalId===approvalId&&a.pageId===target.pageId&&a.componentId===target.componentId||
  a.stage==='visual'&&a.approvalId===approvalId&&a.pageId===target.pageId));
}
function visualExecutionStopped(project,requestId){
 return project.projectDialogue?.controls?.findLast(control=>control.stage==='visual'&&control.requestId===requestId)?.state==='stopped';
}
export const stoppedProductionApprovalMessage='原批准对应的执行安排已结束，请为新任务明确确认制作范围与预算。';
export const visualRequestAlreadyUsedMessage='此请求标识已用于其他视觉稿，请核对原请求。';
export function visualApprovalStopped(project,approvalId,requestId){
 return (project.visualDrafts?.attempts??[]).some(attempt=>attempt.approvalId===approvalId&&attempt.requestId&&
  attempt.requestId!==requestId&&!project.portableRecovery?.requestIds?.includes(attempt.requestId)&&visualExecutionStopped(project,attempt.requestId));
}
export function visualStoppedBeforeExecution(project,requestId){
 if(!visualExecutionStopped(project,requestId))return false;
 const attempt=project.visualDrafts?.attempts?.find(item=>item.requestId===requestId);
 const execution=project.visualDrafts?.requests?.find(item=>item.requestId===requestId)?.execution;
 return !!attempt&&!attempt.dispatchedAt&&!attempt.startedAt&&!execution?.reservedAt&&!execution?.executorId&&!execution?.startedAt;
}
export function visualUnresolvedAttempt(project,pageId){
 return visualPageState(project,pageId).attempts.some(a=>
  !['completed','failed','result-rejected'].includes(a.status)&&!directionReplacementFor(project,{...a.context,requestId:a.requestId})&&
  !visualStoppedBeforeExecution(project,a.requestId));
}
export function visualDetailForkFor(project,pageId,inputDigest){
 return (project.pageOperations??[]).find(record=>record.kind==='fork-visual-detail'&&record.input.pageId===pageId&&record.input.inputDigest===inputDigest);
}
export function visualDetailSourceFor(candidate){
 if(!candidate)return null;
 const artifact=candidate.effective?{...candidate,...candidate.effective}:candidate;
 return {kind:'candidate',id:candidate.id,interfaceVersionId:candidate.interfaceVersionId??candidate.id,file:artifact.file,sha256:artifact.sha256,width:artifact.width,height:artifact.height};
}
export function matchesVisualDetailSource(candidate,source){
 const expected=visualDetailSourceFor(candidate);
 return !!expected&&!!source&&Object.keys(expected).every(key=>expected[key]===source[key]);
}
export function visualDetailCandidate(project,page,candidateId){
 if(!page)return null;
 const local=visualPageState(project,page.id).candidates.find(c=>c.id===candidateId);
 if(local)return local;
 const branch=page.visualDetailBranch;
 if(branch?.source.id!==candidateId)return null;
 const original=visualPageState(project,branch.sourcePageId).candidates.find(c=>c.id===candidateId);
 return matchesVisualDetailSource(original,branch.source)?original:null;
}

export const COMPONENT_PAGE_SCOPE='current-pages';
export function componentPageItems(project){return project.pages.map(page=>({id:page.id,pageId:page.id,name:page.name,relativePath:page.name,status:'imported',pageScope:true}));}
// 当前界面的源图只用于预览和新任务输入，不作为已拆分组件或已审核图层。
export function pageSourceImage(project,pageId) {
 const page=project.pages.find(p=>p.id===pageId);if(!page)return null;
 const plan=project.referencePlanning??{},refs=(plan.references??[]).filter(r=>!r.deletedAt),visual=visualPageState(project,pageId);
 const selected=refs.find(r=>r.id===visual.selection?.referenceId),uploaded=[...refs].reverse().find(r=>r.source?.kind==='page-source'&&r.source.pageId===pageId);
 const recentUpload=uploaded&&(!selected||uploaded.source.createdAt>visual.selection.confirmedAt)?uploaded:null;
 const analysis=(project.continuousCreation?.analyses??[]).find(a=>a.key===project.continuousCreation?.selectedAnalyses?.[pageId]);
 const sourceSelection=analysis?.batchSource??analysis?.dialogueSource,activeSource=sourceSelection&&sourceSelection.visualSelectionId===(visual.selection?.candidateId??null)&&(sourceSelection.pageSourceReferenceId??null)===(uploaded?.id??null)?sourceSelection.referenceId:null;
 const draft=[...(plan.versions??[])].reverse().find(d=>d.basis?.pageId===pageId);
 const imported=(project.imageImport?.batches??[]).flatMap(b=>b.items).find(i=>i.status==='imported'&&i.pageId===pageId);
 const creation=(project.stylePages?.creations??[]).find(c=>c.pageId===pageId);
 const ids=[activeSource,recentUpload?.id,selected?.id,analysis?.visualBasis?.referenceId,draft?.basis?.visualBasis?.referenceId,visual.input?.structureReferenceId,creation?.structure?.id,imported?.referenceId,uploaded?.id];

 const reference=ids.map(id=>refs.find(r=>r.id===id)).find(Boolean)??(project.pages.length===1&&refs.filter(r=>r.role==='structure').length===1?refs.find(r=>r.role==='structure'):null);
 if(reference)return {kind:'reference',id:reference.id,name:reference.name,width:reference.width,height:reference.height,sha256:reference.sha256};
 const layer=page.instances[0];
 if(page.instances.length===1&&layer.type==='image'&&!visual.candidates.some(c=>project.visualSourceTrash?.includes(c.id)&&c.canvasPlacement?.instanceId===layer.id&&c.canvasPlacement.versionId===layer.versionId)){
  const version=project.versions.find(v=>v.id===layer.versionId);
  if(version)return {kind:'asset',id:version.id,name:layer.name,width:version.width,height:version.height,sha256:version.sha256};
 }
 return null;
}
export function pageDraft(project,pageId) {
 const plan=project.referencePlanning;if(!plan)return null;
 const analyses=(project.continuousCreation?.analyses??[]).filter(a=>belongsToCurrentVersion(project,pageId,a)),a=analyses.find(a=>a.key===project.continuousCreation?.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),input=(plan.requests??[]).find(r=>r.requestId===a?.requestId)?.context?.inputDigest??a?.draftInputDigest;
 const versions=[...(plan.versions??[])].reverse().filter(d=>d.basis?.pageId===pageId&&belongsToCurrentVersion(project,pageId,d.basis));
 return versions.find(d=>input&&d.basis.inputDigest===input)??versions[0]??(!visualPageState(project,pageId).selection?[...(plan.versions??[])].reverse().find(d=>d.basis?.pageId===pageId):null)??(plan.draft?.basis?.pageId===pageId&&belongsToCurrentVersion(project,pageId,plan.draft.basis)?plan.draft:null);
}

// 正式页面的规划仍是同一份实际清单；完整编辑器读取其当前审阅状态。
export function stylePageDraft(project,pageId,{review=true}={}) {
 const c=project.stylePages?.creations?.find(c=>c.pageId===pageId),plan=c?.plan;if(!plan)return null;
 const referenceId=c.preview?.referenceId??c.visualSource?.referenceId??c.structure?.id??null,reference=project.referencePlanning?.references.find(r=>r.id===referenceId);
 const reviewed=review&&c.planReview?.planDigest===plan.digest?project.referencePlanning.versions.find(d=>d.digest===c.planReview.listDigest):null,sameSource=v=>(!v.sourceReferenceId||v.sourceReferenceId===referenceId)&&(!v.sourceSha256||v.sourceSha256===reference?.sha256);
 const annotations=reviewed?[]:plan.annotations?.filter(sameSource)??(reference?plan.layout.images.filter(m=>m.sourceBBox[2]<=reference.width&&m.sourceBBox[3]<=reference.height).map(m=>({componentId:m.componentId,referenceBBox:m.sourceBBox,includes:plan.rows.find(r=>r.id===m.componentId).description,excludes:'独立普通文字及其他组件'})):[]);
 return {...structuredClone(plan),reviewDigest:reviewed?.digest??null,version:plan.listVersion??1,observations:structuredClone((reviewed?.observations??plan.observations??[]).filter(sameSource)),annotations:structuredClone(annotations),basis:{kind:'style-page-plan',projectId:project.id,pageId,creationId:c.id,styleVersionId:c.styleVersionId,styleDigest:c.style.digest,inputDigest:plan.analysisInputDigest,references:structuredClone([...(reference?[reference]:[]),...c.style.references.filter(r=>r.id!==referenceId)]),visualBasis:{mode:'uploaded',referenceId}}};
}

export function basisVersionId(project,basis) {
 return basis?.interfaceVersionId??project.referencePlanning?.references?.find(r=>r.id===basis?.visualBasis?.referenceId)?.source?.candidateId??basis?.visualBasis?.referenceId??null;
}
export function currentInterfaceVersionId(project,pageId) {
 const visualSelection=visualPageState(project,pageId).selection?.candidateId??null;
 const analysis=project.continuousCreation?.analyses?.find(a=>a.pageId===pageId&&a.key===project.continuousCreation?.selectedAnalyses?.[pageId]);
 // 批量显式分析原图或选用结果时，清单归属跟随该来源；视觉选用变化后原分析仅保留历史。
 const batchSource=analysis?.batchSource;
 const dialogueSource=analysis?.dialogueSource;
 if(dialogueSource&&dialogueSource.visualSelectionId===visualSelection){
  const refs=project.referencePlanning?.references??[];
  const uploaded=[...refs].reverse().find(item=>!item.deletedAt&&item.source?.kind==='page-source'&&item.source.pageId===pageId);
  if((uploaded?.id??null)===dialogueSource.pageSourceReferenceId&&refs.some(item=>item.id===dialogueSource.referenceId&&!item.deletedAt))
   return dialogueSource.interfaceVersionId;
  if(uploaded)return uploaded.id;
 }
 return (batchSource&&batchSource.visualSelectionId===visualSelection?batchSource.interfaceVersionId:visualSelection??project.referencePlanning?.pageVersionSelections?.[pageId])??null;
}
export function belongsToCurrentVersion(project,pageId,basis) {
 const selected=currentInterfaceVersionId(project,pageId);
 return !selected||basisVersionId(project,basis)===selected;
}

export function currentPageAssemblies(project,pageId) {
 const draft=pageDraft(project,pageId);if(!draft)return [];
 return (project.sceneAssembly?.batches??[]).filter(batch=>batch.pageId===pageId&&batch.listDigest===draft.digest&&belongsToCurrentVersion(project,pageId,{...draft.basis,interfaceVersionId:batch.interfaceVersionId??basisVersionId(project,draft.basis)})&&batch.appliedPlanDigest&&batch.plans?.some(plan=>plan.digest===batch.appliedPlanDigest));
}
