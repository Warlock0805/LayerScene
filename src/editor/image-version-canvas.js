import {currentImageAdoption} from './page-state.js';
import {sourceVersions} from './canvas-component-observation.js';
import {visualPageState} from './page-state.js';
import {stableId} from './batch-workbench-layout.js';

function candidateInput(candidate,context){
 const recorded=candidate.skill??candidate.screenReview;
 if(recorded?.sourceVersionId)return {id:recorded.sourceVersionId,sha256:recorded.sourceSha256};
 if(context?.dialogueBatchRepair?.useFamilyBase)return context.batchStyle?.base;
 return context?.parentCandidate??context?.creationSourceCandidate??context?.structureReference??
  (candidate.parentCandidateId?{id:candidate.parentCandidateId}:null);
}

export function imageVersionEditLocation(project,{requestId,source}){
 const archived=source.projectId!==project.id||project.portableRecovery?.requestIds?.includes(requestId)===true;
 return {source:{...source,projectId:project.id},archived,...(archived?{sourceProjectId:source.projectId}:{})};
}

export function imageVersionEditSummary(project,request){
 const {requestId,instructions,callLimit,mode,region,regions,status,reason,attempts,createdAt}=request;
 return {requestId,...imageVersionEditLocation(project,request),designSize:request.designSize,instructions,callLimit,mode,region,regions,status,reason,attemptCount:attempts.length,createdAt};
}

export function withImageVersionAdoption(stored,adoption){
 const {nodeId,versionId}=adoption;
 const earlier=(stored?.adoptions??[]).filter(item=>item.nodeId!==nodeId||item.versionId!==versionId);
 const key=adoption.kind==='layered'?'adoptedLayered':'adoptedWhole';
 const event={nodeId,versionId,kind:adoption.kind,selectedAt:new Date().toISOString()};
 return {...stored,adoptions:[...earlier,adoption],[key]:{nodeId,versionId},
  adoptionHistory:[...(stored?.adoptionHistory??[]),event],adoptedNodeId:nodeId,adoptedVersionId:versionId};
}

export function legacyImageVersionLayout(page,key){
 const choices=page.canvasLayoutVersions;
 const saved=choices?.current===key?page:choices?.parked?.[key];
 if(!saved||!Array.isArray(saved.instances))return null;
 const {width,height,instances,groups,canvasSizeOverride}=saved;
 return {width,height,instances,groups,canvasSizeOverride};
}

export function imageVersionCanvas(project,pageId,{includeDeleted=false}={}){
 const page=project.pages.find(item=>item.id===pageId);
 const stored=page.imageVersionCanvas;
 const pageRequests=(project.visualDrafts?.imageVersionEdits??[]).filter(item=>item.source.pageId===pageId);
 const requestById=new Map(pageRequests.map(request=>[request.requestId,request]));
 const {sources,originalSourceId,defaultSourceId}=sourceVersions(project,pageId);
 const {candidates,attempts}=visualPageState(project,pageId);
 const candidateById=new Map(candidates.map(candidate=>[candidate.id,candidate]));
 const attemptById=new Map(attempts.map(attempt=>[attempt.id,attempt.context]));
 const refById=new Map((project.referencePlanning?.references??[]).map(ref=>[ref.id,ref]));
 const nodes=new Map(),aliases=new Map(),recordedInputs=new Map();
 const storedOriginalId=stored?.currentOriginalId??null;
 const storedOriginalSource=refById.get(storedOriginalId)?.source;
 // 已放置的原图以当前图层为准，另存的分支不会把撤销的原图重新设为当前。
 const followsLayers=storedOriginalSource?.kind==='page-source'&&storedOriginalSource.pageId===pageId&&storedOriginalSource.canvasLayer;
 const currentOriginalId=originalSourceId??(followsLayers?null:storedOriginalId);
 const adoptedWhole=currentImageAdoption(page,false),adoptedLayered=currentImageAdoption(page,true);
 const adoptedNodeId=stored?.adoptedNodeId??(defaultSourceId===originalSourceId?null:defaultSourceId);

 for(const source of sources){
  const {id,kind,name,width,height,sha256}=source;
  const query=new URLSearchParams({projectId:project.id,pageId,sourceVersionId:id});
  const status=kind==='original'?(id===currentOriginalId?'当前原图':'历史原图'):id===(adoptedWhole?.nodeId??adoptedNodeId)?'已采用整图':'整图候选';
  nodes.set(id,{id,versionId:id,kind:kind==='original'?'original':'candidate',name,status,
   preview:{url:'/api/canvas/component-observation/image?'+query,width,height,sha256},parent:null});
  if(source.referenceAlias)aliases.set(source.referenceAlias,id);
  const candidate=candidateById.get(id),reviewedCandidate=candidateById.get(refById.get(id)?.source?.candidateId);
  if((candidate??reviewedCandidate)?.skill?.kind==='change-ui-style')nodes.get(id).legacyRestyle=true;
  if(candidate?.imageVersionEdit){
   const edit=candidate.imageVersionEdit;
   nodes.get(id).parent=edit.parent;
   const request=requestById.get(candidate.requestId);
   if(request)nodes.get(id).imageVersionEdit={requestId:request.requestId,instructions:request.instructions,sourceName:request.sourceName,
    ...imageVersionEditLocation(project,request),reference:request.reference,region:request.region,regions:request.regions};
  }else if(candidate)recordedInputs.set(id,candidateInput(candidate,attemptById.get(candidate.attemptId)));
  else if(kind!=='original'){
   const review=refById.get(id)?.source;
   if(review?.candidateId&&review.originalSha256)recordedInputs.set(id,{id:review.candidateId,sha256:review.originalSha256});
  }
 }

 for(const attachment of project.canvasBatchAttachments??[]){
  if(attachment.pageId!==pageId)continue;
  const {visual}=attachment;
  if(visual?.url&&!nodes.has(visual.id)){
   const query=new URLSearchParams({projectId:project.id,pageId,sourceVersionId:visual.id});
   nodes.set(visual.id,{id:visual.id,versionId:visual.id,kind:'candidate',name:attachment.name+' · 回接整图',
    status:'已接回',preview:{url:'/api/canvas/component-observation/image?'+query,width:visual.width,height:visual.height,sha256:visual.sha256},parent:null});
  }
  for(const version of attachment.restorations??[]){
   if(version.status==='partial'||!version.url||nodes.has(version.id))continue;
   nodes.set(version.id,{id:version.id,versionId:version.id,kind:'layered',name:attachment.name+' · 分层还原稿',
    status:'已接回',preview:{layoutUrl:version.url,width:version.width,height:version.height},parent:null});
   if(version.sourceVersionId&&version.sourceSha256)recordedInputs.set(version.id,{id:version.sourceVersionId,sha256:version.sourceSha256});
  }
 }

 for(const [key,restoration] of Object.entries(page.canvasLayoutVersions?.restorations??{})){
  const layout=legacyImageVersionLayout(page,key);
  if(!layout)continue;
  const {width,height,instances}=layout,{sourceVersionId,sourceSha256,revisionId}=restoration;
  const id=stableId('工程分层还原稿',pageId,key);
  const versionIds=new Set(instances.filter(layer=>layer.type==='image').map(layer=>layer.versionId));
  const assetDigests=project.versions.filter(asset=>versionIds.has(asset.id)).map(asset=>asset.sha256);
  const versionId=stableId(id,layout,assetDigests,sourceVersionId,sourceSha256,revisionId);
  nodes.set(id,{id,versionId,kind:'layered',legacyLayoutKey:key,layeredSnapshot:true,name:page.name+' · 分层还原稿',
   status:'工程分层稿',preview:{width,height},parent:null});
  if(sourceVersionId&&sourceSha256)recordedInputs.set(id,{id:sourceVersionId,sha256:sourceSha256});
 }

 const recordedSources=new Map(nodes);
 for(const node of stored?.nodes??[])nodes.set(node.id,{...node});
 for(const [id,input] of recordedInputs){
  const node=nodes.get(id),parent=recordedSources.get(aliases.get(input?.id)??input?.id);
  if(parent&&parent.id!==id&&!node.parent&&(!input.sha256||input.sha256===parent.preview.sha256)){
   node.parent={nodeId:parent.id,versionId:parent.versionId,sha256:parent.preview.sha256};
  }
 }
 const requests=pageRequests.map(request=>imageVersionEditSummary(project,request));
 const deleted=new Set(includeDeleted?[]:page.deletedImageVersionNodes);
 const pointer=nodes.get(adoptedNodeId);
 const legacy=pointer?.kind==='layered'?nodes.get(sources.find(s=>s.kind==='selected-visual')?.id):pointer;
 const implicit=legacy&&legacy.kind!=='layered'&&!deleted.has(legacy.id)?{nodeId:legacy.id,versionId:legacy.versionId,kind:legacy.kind,implicit:true}:null;
 return {nodes:[...nodes.values()].filter(node=>!deleted.has(node.id)),currentOriginalId,adoptedNodeId,adoptedWhole:adoptedWhole??implicit,adoptedLayered,requests,
  layout:project.imageVersionLayouts?.[pageId]??{}};
}

export function saveImageVersionLayout(service,projectId,pageId,input){
 return service.protectHistoryDuring(projectId,async()=>{
  const project=await service.open(projectId,{onlyIfClosed:true});
  service.pageFor(project,pageId);
  const {nodeId,position,collapsed}=input??{};
  if(!imageVersionCanvas(project,pageId).nodes.some(node=>node.id===nodeId)){
   throw service.editError('图版已不可用，请刷新画布后重试',404);
  }
  const changes={};
  if(position!==undefined){
   if(!position||![position.x,position.y].every(value=>Number.isFinite(value)&&Math.abs(value)<=1000000)){
    throw service.editError('图版位置无效');
   }
   changes.position={x:position.x,y:position.y};
  }
  if(collapsed!==undefined){
   if(typeof collapsed!=='boolean')throw service.editError('图版折叠状态无效');
   changes.collapsed=collapsed;
  }
  if(!Object.keys(changes).length)throw service.editError('缺少图版排列修改');
  const saved=await service.save(projectId,{imageVersionLayout:{pageId,nodeId,changes}},project.revision);
  return {node:saved.imageVersionLayouts[pageId][nodeId]};
 });
}
