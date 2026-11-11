import { isDeepStrictEqual } from 'node:util';

// 页面读模型不改变历史记录、批准摘要或原始素材。
export function analysisRecheckInstructions(instructions='') {
 return '实际查看原图，对照 context.previousDraft 中已保存的用户清单修订与待核验标注，核实组件边界及普通文字归属；保留用户已明确的拆分意图，仅在关键冲突时提出具体问题。'+(instructions.trim()?' 补充要求：'+instructions.trim():'');
}
export function orderedPages(project,mode='created') {
 return project.pages.map((page,index)=>{const time=Date.parse(page.createdAt);return {page,index,time:Number.isFinite(time)?time:-Infinity};})
  .sort((a,b)=>(mode==='name'?a.page.name.localeCompare(b.page.name,'zh-CN',{numeric:true}):a.time-b.time)||a.index-b.index)
  .map(entry=>entry.page);
}
export function visualPageState(project,pageId) {
 const s={approvals:[],attempts:[],requests:[],candidates:[],...project.visualDrafts};
 if(!pageId)return s;
 const candidatePage=c=>c.pageId??s.attempts.find(a=>a.id===c.attemptId)?.context?.pageId??s.approvals.find(a=>a.id===c.approvalId)?.input?.pageId;
 const input=s.pageInputs?.[pageId]??(s.input?.pageId===pageId?s.input:null);
 const selection=s.pageSelections?.[pageId]??(s.selection&&(s.selection.pageId===pageId||candidatePage(s.candidates.find(c=>c.id===s.selection.candidateId)??{})===pageId)?s.selection:null);
 return {...s,input,selection,restoredRevision:s.pageRestoredRevisions?.[pageId]??(s.restoredRevision?.pageId===pageId?s.restoredRevision:null),candidates:s.candidates.filter(c=>candidatePage(c)===pageId),attempts:s.attempts.filter(a=>a.context?.pageId===pageId),requests:s.requests.filter(r=>r.context?.pageId===pageId)};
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
 const batchSource=analysis?.batchSource,activeBatchSource=batchSource&&batchSource.visualSelectionId===(visual.selection?.candidateId??null)&&(batchSource.pageSourceReferenceId??null)===(uploaded?.id??null)?batchSource.referenceId:null;
 const draft=[...(plan.versions??[])].reverse().find(d=>d.basis?.pageId===pageId);
 const imported=(project.imageImport?.batches??[]).flatMap(b=>b.items).find(i=>i.status==='imported'&&i.pageId===pageId);
 const creation=(project.stylePages?.creations??[]).find(c=>c.pageId===pageId);
 const ids=[activeBatchSource,recentUpload?.id,selected?.id,analysis?.visualBasis?.referenceId,draft?.basis?.visualBasis?.referenceId,visual.input?.structureReferenceId,creation?.structure?.id,imported?.referenceId,uploaded?.id];

 const reference=ids.map(id=>refs.find(r=>r.id===id)).find(Boolean)??(project.pages.length===1&&refs.filter(r=>r.role==='structure').length===1?refs.find(r=>r.role==='structure'):null);
 if(reference)return {kind:'reference',id:reference.id,name:reference.name,width:reference.width,height:reference.height,sha256:reference.sha256};
 const images=page.instances.filter(i=>i.type==='image');if(page.instances.length===1&&images.length===1){const version=project.versions.find(v=>v.id===images[0].versionId);if(version)return {kind:'asset',id:version.id,name:images[0].name,width:version.width,height:version.height,sha256:version.sha256};}
 return null;
}
export function pageDraft(project,pageId) {
 const plan=project.referencePlanning;if(!plan)return null;
 const analyses=(project.continuousCreation?.analyses??[]).filter(a=>belongsToCurrentVersion(project,pageId,a)),a=analyses.find(a=>a.key===project.continuousCreation?.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),input=(plan.requests??[]).find(r=>r.requestId===a?.requestId)?.context?.inputDigest??a?.draftInputDigest;
 const versions=[...(plan.versions??[])].reverse().filter(d=>d.basis?.pageId===pageId&&belongsToCurrentVersion(project,pageId,d.basis));
 return versions.find(d=>input&&d.basis.inputDigest===input)??versions[0]??(!visualPageState(project,pageId).selection?[...(plan.versions??[])].reverse().find(d=>d.basis?.pageId===pageId):null)??(plan.draft?.basis?.pageId===pageId&&belongsToCurrentVersion(project,pageId,plan.draft.basis)?plan.draft:null);
}

export function matchesExistingAssetsLayout(page,batch,assembly){
 const {retained,images,texts}=batch.confirmation.existingAssets.layout;
 const same=(layer,item)=>!!layer&&['x','y','width','height','rotation'].every(k=>(layer[k]??(k==='rotation'?0:undefined))===item.placement[k]);
 return page.instances.length===retained.length+images.length+texts.length&&
  images.every(item=>{
   const layer=page.instances[item.z],member=assembly.members.find(m=>m.componentId===item.componentId);
   return layer?.type==='image'&&member&&layer.id===member.instanceId&&layer.versionId===member.versionId&&same(layer,item);
  })&&texts.every(item=>{
   const layer=page.instances[item.z],text=assembly.texts[item.textIndex];
   return layer?.type==='text'&&text&&layer.id===text.instanceId&&layer.content===text.content&&layer.role===item.role&&same(layer,item)&&isDeepStrictEqual(layer.style,item.style);
  });
}

export function assertExistingAssetsScope(service,project,page,frozen,{start=false}={}){
 const fail=()=>{throw service.editError('已有素材的当前清单、参考、原素材或冻结画布已变化，请核对原范围',409);};
 const {operationId,listDigest,reference,members,layout,texts}=frozen??{};
 const draft=pageDraft(project,page.id),source=project.referencePlanning?.references?.find(r=>r.id===reference?.id&&!r.deletedAt);
 if(typeof operationId!=='string'||!/^[-\w]{1,100}$/.test(operationId)||!source||source.sha256!==reference.sha256||draft?.digest!==listDigest||
  !draft||draft.basis.visualBasis?.referenceId!==source.id||!belongsToCurrentVersion(project,page.id,draft.basis)||
  !Array.isArray(members)||members.length!==2||new Set(members.map(m=>m?.componentId)).size!==2||draft.rows.length!==2||
  !members.every(m=>m&&draft.rows.some(r=>r.id===m.componentId)&&project.versions.some(v=>v.id===m.versionId&&v.componentId===m.sourceComponentId&&v.sha256===m.sha256))||
  !Array.isArray(texts)||texts.length!==3||draft.ordinaryTexts?.length!==3||
  !texts.every((t,i)=>t?.content===draft.ordinaryTexts[i].content&&t.classification===draft.ordinaryTexts[i].classification&&['fixed','variable'].includes(t.classification)))fail();
 if(!layout||page.width!==layout.width||page.height!==layout.height||!Array.isArray(layout.retained)||layout.retained.length!==2||
  !Array.isArray(layout.images)||layout.images.length!==2||!members.every(m=>layout.images.some(i=>i?.componentId===m.componentId))||
  !Array.isArray(layout.texts)||layout.texts.length!==3||!layout.texts.every((t,i)=>t?.textIndex===i&&t.role===(texts[i].classification==='variable'?'value':'ordinary'))||
  ![...layout.retained,...layout.images,...layout.texts].every(i=>Number.isInteger(i?.z)&&i.z>=0&&i.z<7&&['x','y','width','height','rotation'].every(k=>Number.isFinite(i.placement?.[k])))||
  new Set([...layout.retained,...layout.images,...layout.texts].map(i=>i.z)).size!==7||
  page.groups?.length||page.instances.some(l=>l.groupId||l.clip||l.visible===false)||
  !layout.retained.every((m,i)=>{
   const l=page.instances[i];
   return m?.z===i&&l?.id===m.instanceId&&l.type==='image'&&l.versionId===m.versionId&&project.versions.some(v=>v.id===m.versionId&&v.sha256===m.sha256)&&
    ['x','y','width','height','rotation'].every(k=>Number.isFinite(m.placement?.[k])&&(l[k]??(k==='rotation'?0:undefined))===m.placement[k]);
  })||start&&page.instances.length!==2)fail();
 return draft;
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
export function belongsToCurrentVersion(project,pageId,basis) {
 const visualSelection=visualPageState(project,pageId).selection?.candidateId??null;
 const analysis=project.continuousCreation?.analyses?.find(a=>a.pageId===pageId&&a.key===project.continuousCreation?.selectedAnalyses?.[pageId]);
 // 批量显式分析原图或选用结果时，清单归属跟随该来源；视觉选用变化后原分析仅保留历史。
 const batchSource=analysis?.batchSource;
 const selected=batchSource&&batchSource.visualSelectionId===visualSelection?batchSource.interfaceVersionId:visualSelection??project.referencePlanning?.pageVersionSelections?.[pageId];
 return !selected||basisVersionId(project,basis)===selected;
}

export function currentPageAssemblies(project,pageId) {
 const draft=pageDraft(project,pageId);if(!draft)return [];
 return (project.sceneAssembly?.batches??[]).filter(batch=>batch.pageId===pageId&&batch.listDigest===draft.digest&&belongsToCurrentVersion(project,pageId,{...draft.basis,interfaceVersionId:batch.interfaceVersionId??basisVersionId(project,draft.basis)})&&batch.appliedPlanDigest&&batch.plans?.some(plan=>plan.digest===batch.appliedPlanDigest));
}
