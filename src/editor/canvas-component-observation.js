import {freezeColorPlan,applyAvailablePalette} from './production-palette.js';
import {productionMembers} from '../../public/editor/creative-scope.js';
import {correctionsFor} from './creative-corrections.js';
import {changePresentation,instanceState,controlIssue,reconcilePlacements} from './instance-presentation.js';
import {effectiveProjectStyle} from './project-creative.js';
import {visualAdoption} from './page-state.js';
import {workflowSource} from './workflow-source.js';
import {componentAnalysisBinding,componentAnalysisRules,validateAnalyzedList} from './component-analysis-rules.js';
import {applyAnalysisTarget,validateCanvasAnalysis,mergeObservedTexts,latestRecognition,recognizedList,pendingRecognition,recognitionScope} from './canvas-recognition.js';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,realpath,unlink,writeFile} from 'node:fs/promises';
import {basename,dirname,extname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageLimit,imageName,localPath,readSource,textLimit} from './canvas-sources.js';
import {canvasProgressFormat,fillReviewPosition} from './progress-fill.js';
import {observationDetails,placementDetails,rebaseObservations,validateAnnotations,validateObservations} from './component-observations.js';
import {confirmListReview,describeReviewRow,exclusiveRevision,prepareBoundaryRevision,replaceAuthorityList,validateAuthorityRevision,validLayerOrder,textStyleIssue} from './batch-workbench-list-review.js';
import {decodeImportImage} from './import-image-decode.js';
import {canvasPageInputPath,canvasVerifiedInputHistory,isImageVersionNodeDeleted,latestPageSourceReference,pageSourceImage,visualPageState} from './page-state.js';

import {readRows} from './component-list-file.js';
import {hasArchivedFile} from './portable-project.js';
export {readRows} from './component-list-file.js';

const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const shaPattern=/^[0-9a-f]{64}$/;
export const reviewedComponentFilePattern=/^reviewed-components\/(?:[a-f0-9-]{36}\/){3}(?:[a-f0-9-]{36}\.json|[a-f0-9]{64}\.png|list-[a-f0-9]{64}\.md)$/;
const archivedList=(project,record)=>project.portableRecovery?.canvasListIds?.includes(record.id)===true;
const archivedListFile=({pageId,sourceVersionId,id,listSha256})=>
 ['reviewed-components',pageId,sourceVersionId,id,'list-'+listSha256+'.md'].join('/');
const projectImage=/^(?:references\/[0-9a-f-]+\.(?:png|jpe?g|webp)|assets\/[0-9a-f-]+\.png|visual-drafts\/[0-9a-f-]+\/(?:original|composed)\.png)$/i;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const text=(value,max=1000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const mediaType=extension=>extension==='png'?'image/png':extension==='webp'?'image/webp':'image/jpeg';
const validTextBox=(box,{width,height})=>Array.isArray(box)&&box.length===4&&box.every(Number.isInteger)&&
 box[0]>=0&&box[1]>=0&&box[2]>box[0]&&box[3]>box[1]&&box[2]<=width&&box[3]<=height;

export function sourceVersions(project,pageId){
 const references=(project.referencePlanning?.references??[]).filter(ref=>!ref.deletedAt);
 const imported=(project.imageImport?.batches??[]).flatMap(batch=>batch.items).find(item=>item.status==='imported'&&item.pageId===pageId);
 const original=latestPageSourceReference(project,pageId);
 const visual=visualPageState(project,pageId),candidates=visual.candidates.filter(candidate=>!project.visualSourceTrash?.includes(candidate.id));
 const selectedReference=references.find(ref=>ref.id===visual.selection?.referenceId);
 const sources=[];
 function add(source,kind,name,external,referenceAlias,originalExternal){
  if(!source||!idPattern.test(source.id)||!shaPattern.test(source.sha256)||!projectImage.test(source.file)||sources.some(item=>item.id===source.id)||
   ![source.width,source.height].every(value=>Number.isInteger(value)&&value>0))return;
  const {id,width,height,sha256,file}=source;
  sources.push({id,kind,name,width,height,sha256,file,external,referenceAlias,originalExternal});
 }
 if(imported)add({...imported.source,id:imported.referenceId},'original',imported.source.name,
  canvasPageInputPath(project,pageId),undefined,imported.source.localPath);
 if(original)add(original,'original',original.name,original.source?.localPath);
 if(!sources.length){
  const fallback=pageSourceImage(project,pageId);
  if(fallback?.kind==='asset')add({...fallback,file:`assets/${fallback.id}.png`},'original',fallback.name);
  else{
   const reference=references.find(ref=>ref.id===fallback?.id&&!ref.source?.candidateId);
   add(reference,'original',reference?.name,reference?.source?.localPath);
  }
 }
 const originalSourceId=sources.find(item=>item.id===original?.id)?.id??sources.find(item=>item.kind==='original')?.id??null;
 for(const reference of references.filter(ref=>ref.source?.kind==='page-source'&&ref.source.pageId===pageId))
  add(reference,'original',reference.name,reference.source.localPath);
 for(const [index,candidate] of candidates.entries()){
  const adopted=candidate.id===visual.selection?.candidateId;
  const reference=adopted?selectedReference:references.find(ref=>ref.source?.kind==='visual-draft'&&ref.source.candidateId===candidate.id);
  const priorSource=candidate.skill?.sourceVersionId;
  const derivesFromDraft=priorSource&&(candidates.some(item=>item.id===priorSource)||
   references.some(item=>item.id===priorSource&&item.source?.kind==='visual-draft'));
  const kind=candidate.parentCandidateId||derivesFromDraft?'revision':'candidate';
  const sourcePath=candidate.sourceFilePath??reference?.source?.sourceFilePath;
  const name=sourcePath?basename(sourcePath):candidate.revisionMessage||`视觉稿 ${index+1}`;
  const distinct=reference&&reference.sha256!==candidate.sha256;
  if(distinct)add(reference,adopted?'selected-visual':kind,`${name}（审核稿）`,reference.source?.sourceFilePath);
  add(candidate,adopted&&!distinct?'selected-visual':kind,name,sourcePath,distinct?undefined:reference?.id);
 }
 const recorded=project.pages.find(page=>page.id===pageId)?.imageVersionCanvas?.historicalOriginals??[];
 for(const {id,name,sha256} of recorded){
  const reference=references.find(item=>item.id===id&&item.sha256===sha256);
  if(reference){add(reference,'original',name,reference.source?.localPath);continue;}
  const asset=project.versions.find(item=>item.id===id&&item.sha256===sha256);
  if(asset)add({...asset,file:'assets/'+id+'.png'},'original',name);
 }
 const adoptions=project.pages.find(page=>page.id===pageId)?.imageVersionCanvas?.adoptions??[];
 for(const adoption of adoptions){
  const {componentSource:source}=adoption;
  if(source?.file&&/^image-version-canvas\/evidence\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(source.file)&&
   !sources.some(item=>item.id===source.versionId)){
   const {versionId:id,name,sha256,width,height,file}=source;
   sources.push({id,name,sha256,width,height,file,kind:adoption.kind});
  }
 }
 const page=project.pages.find(item=>item.id===pageId);
 const defaultSourceId=visualAdoption(page)?.componentSource?.versionId??
  sources.find(item=>item.kind==='selected-visual')?.id??originalSourceId;
 return {sources,defaultSourceId,originalSourceId};
}

function listState(project,pageId,source){
 return (project.canvasComponentLists??[]).filter(record=>record.pageId===pageId&&record.sourceVersionId===source.id&&record.sourceSha256===source.sha256);
}

function authorityListNames(stem,extension,sha256){
 return [`${stem}(组件列表).md`,`${stem}-${extension}(组件列表).md`,
  ...(sha256?[`${stem}-${extension}-${sha256.slice(0,12)}(组件列表).md`]:[])];
}

export function frozenListAuthority(image,path,sha256){
 if(!imageName.test(image))return null;
 const extension=extname(image),stem=basename(image,extension);
 return authorityListNames(stem,extension.slice(1).toLowerCase(),sha256)
  .map(name=>join(dirname(image),name)).find(authority=>isComponentProductionList(authority,path))??null;
}

export function isNamedAuthorityList(image,path,sha256){
 if(!imageName.test(image)||!samePath(dirname(image),dirname(path)))return false;
 const extension=extname(image);
 return authorityListNames(basename(image,extension),extension.slice(1).toLowerCase(),sha256)
  .some(name=>samePath(name,basename(path)));
}

export function isAuthorityListPath(filePath,listPath){
 const extension=extname(filePath).slice(1).toLowerCase(),stem=basename(filePath,extname(filePath));
 const name=basename(listPath),legalNames=authorityListNames(stem,extension);
 return imageName.test(filePath)&&samePath(dirname(filePath),dirname(listPath))&&
  (legalNames.some(value=>samePath(value,name))||new RegExp(`^${escapePattern(stem)}-${extension}-[a-f0-9]{12}\\(组件列表\\)\\.md$`,'i').test(name));
}

export function componentProductionListPath(authorityPath,revisionId){
 const name=basename(authorityPath),key=digest(process.platform==='win32'?name.toLowerCase():name).slice(0,16);
 return join(dirname(authorityPath),'.layerscene-component-lists',`${key}.${revisionId}.md`);
}
export function isComponentProductionList(authorityPath,path){
 const revisionId=basename(path,'.md').split('.').at(-1);
 return idPattern.test(revisionId)&&samePath(componentProductionListPath(authorityPath,revisionId),path);
}

function manualChange(list,key){
 if(!list.inheritance)return {};
 const items=list.inheritance.items.map(item=>item.key===key?{...item,manual:true}:item);
 return {inheritance:{...list.inheritance,items}};
}

export function activeComponentPlan(record){
 const plan=record?.componentPlan;
 return plan&&plan.listSha256===record.listSha256&&plan.version===(record.observationVersion??0)?plan:undefined;
}

function visibleList(record,filePath=record?.backupPath??record?.listPath,archived=false,projectId){
 if(!record)return null;
 const {id,version,listSha256,rows,observations,ordinaryTexts,artworkTexts}=record;
 const boundaries=rows.map(row=>{
  const {includes,excludes}=observations.find(item=>item.componentId===row.id)??describeReviewRow(row);
  return {componentId:row.id,includes,excludes};
 });
 return {id,version,listSha256,filePath,rows,observations,ordinaryTexts,artworkTexts,
  ...(activeComponentPlan(record)?{componentPlan:record.componentPlan}:{}),...(record.sharedAssets?{sharedAssets:record.sharedAssets}:{}),...(record.analysisTarget?{analysisTarget:record.analysisTarget}:{}),...(record.excluded?{excluded:record.excluded}:{}),
  ...(record.localPalette?{localPalette:record.localPalette}:{}),...(record.seriesReview?{seriesReview:record.seriesReview}:{}),
  ...(record.chatRequestId?{chatRequestId:record.chatRequestId,workflow:record.workflow}:{}),
  ...(record.analysisTaskId?{analysisTaskId:record.analysisTaskId,workflow:record.workflow}:{}),
  ...(record.inheritance?{inheritance:{...record.inheritance,projectId:projectId??record.inheritance.projectId}}:{}),...(archived?{archived}:{}),
  boundaries,annotations:record.annotations??[],observationVersion:record.observationVersion??0,approvals:record.approvals??[]};
}

const attachedImage=(project,pageId,id)=>project.canvasBatchAttachments?.find(item=>item.pageId===pageId&&item.visual?.id===id);
const recordedSource=(project,pageId,source)=>source.archiveMime?attachedImage(project,pageId,source.id)?.visual:
 sourceVersions(project,pageId).sources.find(item=>item.id===source.id);

export function createCanvasComponentObservation(service,previews,{readArchive}={}){
 const invalid=(message,status)=>service.editError(message,status);
 const removedSource=(page,source,requestedId)=>[source?.id,requestedId].some(id=>isImageVersionNodeDeleted(page,id));
 function assertAvailableSource(page,source,requestedId){
  if(removedSource(page,source,requestedId))throw invalid('来源图版已删除，请先恢复节点。',409);
 }
 async function scope({projectId,pageId,sourceVersionId,projectRevision},onlyIfChanged=false){
  if(!idPattern.test(projectId??'')||!idPattern.test(pageId??'')||sourceVersionId!=null&&!idPattern.test(sourceVersionId))
   throw invalid('请核对组件分析所用的工程、界面及具体图片版本');
  const project=await service.readCanvasProject(projectId);
  const page=service.pageFor(project,pageId);
  if(onlyIfChanged&&projectRevision===String(project.revision))return {project,unchanged:true};
  const {sources,defaultSourceId:preferredSourceId,originalSourceId}=sourceVersions(project,pageId);
  const defaultSourceId=isImageVersionNodeDeleted(page,preferredSourceId)?
   (!isImageVersionNodeDeleted(page,originalSourceId)?originalSourceId:null):preferredSourceId;
  const selected=sourceVersionId??defaultSourceId;
  let source=sources.find(item=>item.id===selected||(selected&&item.referenceAlias===selected));
  if(sourceVersionId&&!source&&readArchive){
   const attachment=attachedImage(project,pageId,sourceVersionId);
   if(attachment){
    const {visual}=attachment,archive=await readArchive(project.id,visual);
    if(!archive?.filePath||digest(archive.bytes)!==visual.sha256)
     throw invalid('回接整图的原文件暂不可用，请核对原批次。',409);
    source={id:visual.id,kind:'candidate',name:attachment.name+' · 回接整图',sha256:visual.sha256,
     width:archive.width,height:archive.height,external:archive.filePath,archiveMime:archive.mime};
    sources.push(source);
   }
  }
  if(sourceVersionId&&!source)throw invalid('该界面没有指定的图片版本，请重新核对',404);
  return {project,page,sources,defaultSourceId,source};
 }
 const imageUrl=(projectId,pageId,source)=>`/api/canvas/component-observation/image?${new URLSearchParams({projectId,pageId,sourceVersionId:source.id})}`;
 function describe(projectId,pageId,source){
  const {id,kind,name,width,height,sha256}=source;
  return {id,kind,name,width,height,sha256,imageUrl:imageUrl(projectId,pageId,source)};
 }
 async function sourceBytes(filePath,sourceSha256){
  const bytes=await readSource(service,filePath,imageLimit);
  if(digest(bytes)!==sourceSha256)throw invalid('源图内容已经变化，请核对原图片版本后重试',409);
  return bytes;
 }
 async function sourceInput(project,pageId,source,requested){
  const previousPaths=requested&&source.originalExternal?
   [source.originalExternal,...canvasVerifiedInputHistory(project,pageId,source.sha256)]:[];
  const paths=new Set([source.external,source.file&&join(service.directory(project.id),source.file),...previousPaths].filter(Boolean));
  let failure;
  for(const path of paths){
   try{
    const filePath=localPath(service,await realpath(path));
    if(requested&&!samePath(filePath,requested))continue;
    await sourceBytes(filePath,source.sha256);
    return filePath;
   }catch(error){failure=error;}
  }
  if(requested)throw invalid('原请求绑定的图片文件已变化或暂不可读，请恢复相同原图后重试',409);
  throw invalid(`图片版本暂不可读，请检查原图或工程中的副本${failure?.message?`（${failure.message}）`:''}`,409);
 }
 function listPaths(project,pageId,source,filePath,record){
  const {listPath,backupPath}=record;
  // 只有同一已登记素材核对过的地址可以解释清单目录变化。
  const locations=source.originalExternal?[source.originalExternal,...(project.imageImport?.materialRelocations??[])
   .flatMap(relocation=>relocation.items).filter(item=>item.pageId===pageId&&item.sha256===source.sha256&&
    item.originalPath&&samePath(item.originalPath,source.originalExternal)&&item.verifiedPath).map(item=>item.verifiedPath)]:[];
  const authority=join(dirname(filePath),basename(listPath));
  if(!locations.some(path=>samePath(path,filePath))||!isAuthorityListPath(filePath,authority)||
   !locations.some(path=>isAuthorityListPath(path,listPath)))return {listPath,backupPath};
  return {listPath:authority,backupPath:backupPath&&samePath(dirname(backupPath),dirname(listPath))?
   join(dirname(authority),basename(backupPath)):backupPath};
 }
 async function listStatus(path,sha256){
  return !path?'unavailable':await realpath(path).then(async actual=>samePath(actual,path)?
   digest(await readSource(service,path,textLimit))===sha256?'verified':'changed':'unavailable').catch(()=>'unavailable');
 }
 function savedListPath(project,record){
  const path=archivedListFile(record);
  if(!reviewedComponentFilePattern.test(path))throw invalid('清单修订与图版登记不一致。',409);
  return join(service.directory(project.id),path);
 }
 async function historicalListSource(project,record,path){
  for(const registration of project.canvasSkillResults??[]){
   for(const entry of registration.snapshot?.entries??[]){
    const {source,originalList}=entry;
    if(entry.skill!=='black-white-pair-ui-assets'||!entry.canLink||!entry.contractSha256||
     source?.sha256!==record.sourceSha256||entry.listVersion!==record.version||
     originalList?.sha256!==record.listSha256||typeof originalList.path!=='string'||!samePath(originalList.path,path))continue;
    const image=localPath(service,source.path);
    if(!isNamedAuthorityList(image,path,source.sha256)&&!frozenListAuthority(image,path,source.sha256))continue;
    try{
     if(samePath(await realpath(image),image)&&digest(await readSource(service,image,imageLimit,registration.directory))===record.sourceSha256)
      return registration.directory;
    }catch(cause){if(!cause.status&&cause.code!=='ENOENT'||cause.status>=500)throw cause;}
   }
  }
  return null;
 }

 async function readList(project,source,record){
  let path,root,archived=false;
  if(archivedList(project,record)){
   const copy=savedListPath(project,record);
   const local=await lstat(copy).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
   if(local){
    if(!local.isFile()||!samePath(await realpath(copy),copy))throw invalid('副本清单路径已变化，请恢复原备份。',409);
    path=copy;root=service.directory(project.id);archived=true;
   }else if(await hasArchivedFile(service,project,archivedListFile(record))){
    throw invalid('副本中已归档的清单缺失，请恢复原备份。',409);
   }
  }
  if(!path){
   const filePath=source&&await sourceInput(project,record.pageId,source).catch(()=>null);
   const paths=filePath?listPaths(project,record.pageId,source,filePath,record):record;
   path=localPath(service,paths.backupPath??paths.listPath);
   if(archivedList(project,record)){
    const origin=project.portableRecovery.sourceDirectory;
    const originals=[source?.originalExternal,source?.external,filePath,origin&&source?.file&&join(origin,source.file)].filter(Boolean);
    const authority=localPath(service,paths.listPath);
    const name=basename(authority,'.md');
    const revision=paths.backupPath&&samePath(dirname(path),dirname(authority))&&
     new RegExp(`^${escapePattern(name)}\\.rev-[1-9]\\d*\\.md$`,'i').test(basename(path));
    const frozen=filePath&&!paths.backupPath&&originals.map(image=>frozenListAuthority(image,path,source.sha256)).find(Boolean);
    const sameLevel=originals.some(image=>isAuthorityListPath(image,authority))&&(!paths.backupPath||revision);
    root=sameLevel||frozen?dirname(frozen||authority):await historicalListSource(project,record,path);
    if(!filePath||!root||!(await realpath(path).then(actual=>samePath(actual,path)).catch(()=>false)))
     throw invalid('原登记清单暂不可核对：'+path,409);
   }
  }
  const bytes=await readSource(service,path,textLimit,root);
  if(digest(bytes)!==record.listSha256)throw invalid('权威清单字节已变化，请重新核对。',409);
  return {bytes,name:basename(record.backupPath??record.listPath),filePath:path,archived};
 }
 async function snapshot(input,source,materialsRoot){
  const {listSha256}=input,filePath=localPath(service,input.filePath),listPath=localPath(service,input.listPath);
  if(!materialsRoot&&!isAuthorityListPath(filePath,listPath))
   throw invalid('请提供所选源图同级由原 skill 保存的权威组件清单');
  const resolved=await realpath(listPath).catch(()=>null);
  if(!resolved||!samePath(resolved,listPath))throw invalid('权威组件清单须为源图同级实际文件');
  const bytes=await readSource(service,listPath,textLimit,materialsRoot);
  if(!shaPattern.test(listSha256??'')||digest(bytes)!==listSha256)throw invalid('权威清单字节已变化，请核对已校验的清单及摘要',409);
  const rows=readRows(service,bytes);
  const {ordinaryTexts=[],artworkTexts=[],observations=[]}=input;
  const validText=item=>item&&(item.content===null||text(item.content))&&(item.purpose===undefined||text(item.purpose,250))&&
   (item.evidence===undefined||text(item.evidence))&&(item.referenceBBox===undefined||validTextBox(item.referenceBBox,source));
  if(!Array.isArray(ordinaryTexts)||ordinaryTexts.length>200)throw invalid('普通文字观察须为至多 200 项的列表');
  for(const [index,item] of ordinaryTexts.entries()){
   const label='普通文字第 '+(index+1)+' 项，';
   const issue=textStyleIssue(item?.style);
   if(issue)throw invalid(label+issue);
   if(!validText(item)||!['fixed','variable','uncertain'].includes(item.classification)||item.z!==undefined&&!validLayerOrder(item.z))
    throw invalid(label+'请核对原图位置、内容、分类、层序及依据。');
  }
  if(!Array.isArray(artworkTexts)||artworkTexts.length>200||artworkTexts.some(item=>!validText(item)||!rows.some(row=>row.id===item.componentId))||
   !Array.isArray(observations)||observations.length>rows.length||observations.some(item=>item?.z!==undefined&&!validLayerOrder(item.z)))
   throw invalid('请核对普通文字、艺术字及实际组件观察和清单成员');
  const issue=controlIssue([...ordinaryTexts,...observations.flatMap(o=>Array.isArray(o?.instanceDetails)?o.instanceDetails.filter(Boolean):[])]);
  if(issue)throw invalid(issue);
  const fields=({content,purpose,referenceBBox,evidence})=>Object.fromEntries(Object.entries({content,purpose,referenceBBox,evidence})
   .filter(([,value])=>value!==undefined));
  return {
   listPath,listSha256,bytes,rows,
   ordinaryTexts:ordinaryTexts.map(({classification,style,z,...item})=>({...fields(item),...instanceState(item),classification,
    ...(style!==undefined?{style}:{}),...(z!==undefined?{z}:{})})),
   artworkTexts:artworkTexts.map(item=>({...fields(item),componentId:item.componentId})),
   observations:observations.map(value=>({...value,sourceReferenceId:value?.sourceReferenceId??source.id,sourceSha256:value?.sourceSha256??source.sha256}))
  };
 }
 function bindObservations(result,source,{id,version,pageId,previous,replay}){
  const values=result.observations;
  const retained=previous?rebaseObservations(previous,result.rows).filter(item=>!values.some(value=>value.componentId===item.componentId))
   .map(({componentId,referenceBBox,includes,excludes,evidence,observationMethod,status,z,...extra})=>({componentId,referenceBBox,...placementDetails(extra),...observationDetails(extra,result.rows,componentId),includes,excludes,
    evidence,observationMethod,status,z,sourceReferenceId:source.id,sourceSha256:source.sha256})):[];
  // 回执重放只复用首次分配的实例标识，缺失的成员仍按发起时的原修订核对。
  const aligned=reconcilePlacements([...retained,...values],result.rows,previous,(item,index)=>
   replay?.observations.find(o=>o.componentId===item.componentId)?.instanceDetails?.[index]?.placementId??randomUUID());
  return positionedObservations(aligned,{rows:[...result.rows,...(result.references??[])],references:result.references,version,basis:{pageId,inputDigest:id}},source);
 }
 function positionedObservations(values,draft,source){
  const orders=new Map(values.map(({componentId,z})=>[componentId,z]));
  return validateObservations({observations:values},draft,source)
   .map(value=>{
    const z=orders.get(value.componentId);
    return z===undefined?value:{...value,z};
   });
 }
 async function editReview(input,edit,boundaryRequest){
  const {projectId,componentRevision,listSha256,sourceSha256,observationVersion}=input;
  if(!idPattern.test(projectId??''))throw invalid('请核对组件观察所在的原工程。');
  return service.protectHistoryDuring(projectId,async()=>{
   await service.open(projectId,{onlyIfClosed:true});
   const {project,page,source}=await scope(input);
   let current=source&&listState(project,page.id,source).at(-1);
   if(boundaryRequest&&current?.boundaryRequest===boundaryRequest)return {revisionId:current.id};
   assertAvailableSource(page,source,input.sourceVersionId);
   if(!current||source.sha256!==sourceSha256||current.id!==componentRevision||current.listSha256!==listSha256||
    (current.observationVersion??0)!==observationVersion)
    throw invalid('图片版本、清单或观察记录已变化，请重新打开当前修订核对。',409);
   if(archivedList(project,current))throw invalid('归档清单可查看，请在当前工程登记可编辑的清单修订。',409);
   const filePath=await sourceInput(project,page.id,source);
   if(current.pendingBoundary&&current.pendingBoundary.request!==boundaryRequest)
    throw invalid('这份清单已有待恢复的拆分修订，请先重试原修订。',409);
   const paths=listPaths(project,page.id,source,filePath,current);
   if(!current.pendingBoundary&&await listStatus(paths.listPath,listSha256)!=='verified')
    throw invalid('权威清单字节已变化，请核对当前文件。',409);
   if(current.pendingBoundary&&!samePath(current.listPath,paths.listPath)){
    const {request,revision}=current.pendingBoundary;
    current={...current,pendingBoundary:{request,revision:{...revision,
     entry:{...revision.entry,artifact:{...revision.entry.artifact,path:paths.listPath}},
     backupPath:join(dirname(paths.listPath),basename(revision.backupPath))}}};
   }
   current={...current,...paths};
   const saveRecords=(previous,next)=>{
    const original=project.canvasComponentLists;
    return service.save(projectId,{canvasComponentLists:original.flatMap(item=>item.id===current.id?
     [previous,...(next?[next]:[])]:[item]),validate:()=>{
      const active=recordedSource(service.current(projectId),page.id,source);
      if(active?.sha256!==source.sha256||project.canvasComponentLists!==original)
       throw invalid('保存期间原图片或清单已变化，请重新核对发起的目标。',409);
     }});
   };
   const change=await edit({project,page,source,current,filePath,saveRecords});
   if(!change)return {revisionId:current.id};
   const {previous=change,next}=change;
   await saveRecords(previous,next);
   return {revisionId:next?.id??current.id};
  });
 }
 // 五列文件按行连续编号。重排时先按原编号关联观察、标注和艺术字，再冻结新行。
 async function memberRevision({project,page,source,current},input,validateList,inherited){
  const {operation,componentId,restoreRevisionId}=input;
  const {listPath:path}=current,version=current.version+1,id=randomUUID();
  if(operation==='recognize')inherited=recognizedList(service,project,page.id,source,current.id?current:null,input.taskId);
  let base=inherited??current,markdown;
  if(inherited&&inherited.projectRevision!==project.revision)throw invalid('继承期间工程已更新，请重新核对。',409);
  if(operation==='restore'){
   base=listState(project,page.id,source).find(item=>item.id===restoreRevisionId);
   if(!base||base.version>=current.version||archivedList(project,base))throw invalid('请选择同一图版的历史清单。',409);
   markdown=(await readList(project,source,base)).bytes.toString('utf8');
  }
  const members=base.rows.slice();
  let added;
  if(operation==='add'){
   if(members.length>=200)throw invalid('清单已达到 200 个组件上限。');
   let number=version;
   while(members.some(row=>row.englishName==='custom-'+number))number++;
   let index=members.length+1;
   while(members.some(row=>row.name==='新组件 '+index))index++;
   const name='新组件 '+index;
   members.push({name,description:'待核对组件范围',outputType:'透明PNG',englishName:'custom-'+number});
   const {width,height}=source,w=Math.max(1,Math.round(width/5)),h=Math.max(1,Math.round(height/5));
   const x=Math.floor((width-w)/2),y=Math.floor((height-h)/2);
   added={referenceBBox:[x,y,x+w,y+h],includes:'',excludes:''};
  }else if(operation==='remove'){
   const index=members.findIndex(row=>row.id===componentId);
   if(index<0)throw invalid('请选择要删除的当前清单组件。',409);
   const [{englishName,name}]=members.splice(index,1);
   base={...base,excluded:[...(base.excluded??[]),{englishName,name}]};
  }else if(operation==='resolve'){
   const key=members.find(row=>row.id===componentId)?.englishName;
   const link=current.inheritance?.items.find(item=>item.key===key);
   if(!link||!['review','missing'].includes(link.action)||!(input.action==='generate'||input.action==='reuse'&&link.asset))
    throw invalid('请核对待确认组件的素材与处理方式。',409);
   base={...current,inheritance:{...current.inheritance,items:current.inheritance.items.map(item=>
    item===link?{...item,action:input.action,manual:true}:item)}};
  }else if(operation==='undo-first'&&(current.inheritance?.initial||current.analysisTaskId&&!current.baseRevisionId)){
   members.length=0;base={rows:[],ordinaryTexts:[]};
  }else if(operation!=='restore'&&!inherited)throw invalid('请选择有效的组件编辑操作。');
  const ids=new Map(),rows=members.map((row,index)=>{
   const id='C'+String(index+1).padStart(2,'0');
   if(row.id)ids.set(row.id,id);
   return {...row,id};
  });
  const move=items=>(items??[]).filter(item=>ids.has(item.componentId)).map(item=>({...item,componentId:ids.get(item.componentId)}));
  const draft={rows,version,basis:{pageId:page.id,inputDigest:id}};
  const positions=move(base.observations).map(({row,rowDigest,pageId,inputDigest,...item})=>{
   if(item.overlays)item.overlays=item.overlays.filter(key=>rows.some(r=>r.englishName===key));
   return item;
  });
  if(operation==='recognize')reconcilePlacements(positions,rows,current.id?current:null);
  const observations=positionedObservations(positions,draft,source);
  const stateConflict=controlIssue([...observations.flatMap(item=>item.instanceDetails??[]),...(base.ordinaryTexts??[])]);
  if(stateConflict)throw invalid(stateConflict);
  const annotations=move(base.annotations);
  if(added){
   annotations.push(...validateAnnotations({annotations:[{componentId:rows.at(-1).id,...added}]},draft,source));
   if(base.inheritance)base={...base,inheritance:{...base.inheritance,items:[...base.inheritance.items,
    {uid:randomUUID(),key:rows.at(-1).englishName,manual:true,kind:'added',action:'generate',referenceBBox:added.referenceBBox}]}};
  }
  if(markdown===undefined){
   const lines=['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |'];
   for(const row of rows)lines.push('| '+[row.id,row.name,row.description,row.outputType,row.englishName]
    .map(value=>value.replaceAll('|','\\|')).join(' | ')+' |');
   markdown=lines.join('\n')+'\n';
  }
  const bytes=Buffer.from(markdown);
  if(!isDeepStrictEqual(readRows(service,bytes),rows))throw invalid('组件内容与五列清单不一致，请重新核对。',409);
  const revision={entry:{id,listRevision:version,artifact:{path,sha256:digest(bytes)}},markdown,
   backupPath:path.slice(0,-3)+'.rev-'+current.version+'.md',
   members:{...(base.excluded?{excluded:base.excluded}:{}),...(base.analysisTarget?{analysisTarget:base.analysisTarget}:{}),
    ...(base.analysisTaskId?{analysisTaskId:base.analysisTaskId,workflow:base.workflow}:{}),rows,observations,annotations,artworkTexts:move(base.artworkTexts),ordinaryTexts:base.ordinaryTexts,
    ...(base.inheritance?{inheritance:{...base.inheritance,items:base.inheritance.items.filter(item=>rows.some(row=>row.englishName===item.key))}}:{})}};
  await validateAuthorityRevision(service,revision,temp=>operation==='recognize'&&base.workflow?
   validateAnalyzedList(service,temp,base.workflow):validateList(temp,!rows.length));
  return revision;
 }
 function memberRecord(current,revision,request){
  const {id,listRevision:version,artifact}=revision.entry;
  const {pageId,sourceVersionId,sourceSha256,listPath}=current;
  return {id,version,pageId,sourceVersionId,sourceSha256,listPath,listSha256:artifact.sha256,
   baseRevisionId:current.id??null,boundaryRequest:request,...revision.members};
 }
 async function firstMember(input,validateList,request,inherited){
  const {projectId,pageId,sourceVersionId,sourceSha256}=input;
  if(!idPattern.test(projectId??'')||!inherited&&!['add','recognize'].includes(input.operation))throw invalid('请选择要新增组件的图版。');
  return service.protectHistoryDuring(projectId,async()=>{
   await service.open(projectId,{onlyIfClosed:true});
   const {project,page,source}=await scope(input);
   if(!source||source.id!==sourceVersionId||source.sha256!==sourceSha256)throw invalid('图片版本已变化。',409);
   assertAvailableSource(page,source,sourceVersionId);
   const latest=listState(project,pageId,source).at(-1);
   if(latest?.boundaryRequest===request)return {revisionId:latest.id};
   if(latest)throw invalid('该图版已有组件清单，请刷新后重试。',409);
   const file=await sourceInput(project,pageId,source);
   const listPath=join(dirname(file),basename(file,extname(file))+'(组件列表).md');
   return exclusiveRevision(listPath,async()=>{
    const current={pageId,sourceVersionId,sourceSha256,listPath,version:0,rows:[],ordinaryTexts:[]};
    const revision=await memberRevision({project,page,source,current},input,validateList,inherited);
    const record=memberRecord(current,revision,request);
    const records=project.canvasComponentLists;
    await writeFile(listPath,revision.markdown,{flag:'wx'}).catch(error=>{
     if(error.code==='EEXIST')throw invalid('原图旁已有组件清单，请先核对并登记该文件。',409);
     throw invalid('无法在原图目录创建组件清单，请核对目录权限。',409);
    });
    await service.save(projectId,{canvasComponentLists:[...(records??[]),record],validate:()=>{
     if(project.canvasComponentLists!==records||recordedSource(service.current(projectId),pageId,source)?.sha256!==sourceSha256)
      throw invalid('原图或清单已变化，请重新核对。',409);
    }}).catch(async cause=>{
     // 只回收本次独占创建、内容仍一致且未登记的文件。
     if(!project.canvasComponentLists?.some(item=>item.id===record.id)&&await listStatus(listPath,record.listSha256)==='verified')
      await unlink(listPath).catch(()=>{});
     throw cause;
    });
    return {revisionId:record.id};
   });
  });
 }
 // 将回执格式绑定到原目标摘要，保持已安装插件的目标结构和历史请求编号可读。
 function chatTargetId(target,format=canvasProgressFormat){
  const {projectId,pageId,sourceVersionId,sourceSha256,filePath,baseRevisionId,baseListSha256,baseObservationVersion,
   componentId,workflowVersion,workflowFingerprint}=target;
  return digest(JSON.stringify([projectId,pageId,sourceVersionId,sourceSha256,filePath,baseRevisionId,baseListSha256,
   baseObservationVersion,componentId,workflowVersion,workflowFingerprint,target.analysisTarget?.layer,target.analysisTarget?.exclude,...(target.batchId?[target.batchId]:[]),
   ...(format==='linear-v1'?[]:[{format}])]));
 }
 function validateChatObservations(result,scope,previous,target,input,format){
  const {rows,ordinaryTexts,artworkTexts,observations}=result;
  const partial=previous&&(scope.target||target.componentId);
  const selected=new Set(observations.map(item=>item?.componentId));
  if(partial){
   for(const row of previous.rows){
    if(selected.has(row.id))continue;
    if(!isDeepStrictEqual(rows.find(item=>item.id===row.id),row))throw invalid(row.id+' 超出选定范围，请保留原清单行');
   }
   if(target.componentId&&(selected.size!==1||!selected.has(target.componentId)))throw invalid('请只修改选中的 '+target.componentId);
   if(artworkTexts.some(t=>!selected.has(t.componentId)))throw invalid('艺术字须归属本次核对的组件');
   scope.selectedRows=rows.filter(row=>selected.has(row.id)||!previous.rows.some(old=>old.id===row.id));
  }
  const members=scope.selectedRows??rows;
  const components=members.map(row=>{
   const item=observations.find(value=>value?.componentId===row.id);
   if(!item)throw invalid(row.id+' 缺少实际观察记录');
   if(item.observationMethod!=='actual-image-review'||item.status!=='observed')
    throw invalid(row.id+' 请核对实际观察的 observationMethod 与 status');
   return {...item,...row,artworkTexts:artworkTexts.filter(t=>t.componentId===row.id)};
  });
  const texts=ordinaryTexts.map((item,i)=>({...item,layer:input.ordinaryTexts[i].layer}));
  validateCanvasAnalysis({components,ordinaryTexts:texts},{...scope,submittedList:true,
   retainedTexts:partial||input.ordinaryTexts===undefined?previous?.ordinaryTexts:[]},message=>{throw invalid(message);},result.references,format);
  if(partial){
   result.ordinaryTexts=mergeObservedTexts(service,previous.ordinaryTexts,ordinaryTexts);
   result.artworkTexts=[...previous.artworkTexts.filter(t=>!selected.has(t.componentId)),...artworkTexts];
   result.annotations=(previous.annotations??[]).filter(t=>!selected.has(t.componentId));
  }
 }
 async function prepareObservation(input,requested,history=false,batch){
  const {project,page,source}=await scope(input);
  if(!source)throw invalid('当前界面暂无可观察图片，请设置原图或明确选择视觉稿',404);
  if(!history)assertAvailableSource(page,source,input.sourceVersionId);
  const records=listState(project,page.id,source),latest=records.at(-1)??null;
  const adopted=visualAdoption(page)?.componentSource;
  const revision=input.componentRevision??(!input.sourceVersionId&&source.id===adopted?.versionId?adopted.listId:null);
  const selected=revision?records.find(record=>record.id===revision):latest;
  if(revision&&!selected)throw invalid('这份清单修订不属于所选图片版本',409);
  const component=selected?.rows.find(row=>row.id===input.componentId)??null;
  if(input.componentId&&!component)throw invalid('选中组件已变化，请核对画布中的具体清单和成员',409);
  const filePath=await sourceInput(project,page.id,source,requested);
  const paths=selected&&listPaths(project,page.id,source,filePath,selected);
  const archived=selected&&archivedList(project,selected);
  const list=visibleList(selected,archived?savedListPath(project,selected):paths?.backupPath??paths?.listPath,archived,project.id);
  const listFileStatus=list?await listStatus(list.filePath,list.listSha256):null;
  const prepared={filePath,source:{...describe(project.id,page.id,source),...(history&&removedSource(page,source,input.sourceVersionId)?{removed:true}:{})},
   list,listStatus:selected?(selected===latest?'current':'historical'):'not-registered',
   listFileStatus,authorityListPath:archived?null:paths?.listPath??null,
   component:component?{...component,observation:selected.observations.find(value=>value.componentId===component.id)??null}:null,
   target:{projectId:project.id,pageId:page.id,sourceVersionId:source.id,sourceSha256:source.sha256,filePath,
    baseRevisionId:selected?.id??null,baseListSha256:selected?.listSha256??null,componentId:component?.id??null,
    ...(selected?{baseObservationVersion:selected.observationVersion??0}:{})}};
  const corrections=await correctionsFor(service,project,page.id,source.id);
  if(corrections.length)prepared.corrections=corrections.map(c=>({...c,binding:list?.componentPlan?.fixes.find(x=>x.id===c.id)}));
  if(!input.chatAnalysis)return prepared;
  const {workflow,root}=batch??await componentAnalysisRules(service.workflowRuntime);
  const canvas=recognitionScope(source,list,project);
  applyAnalysisTarget(service,canvas,input.analysisTarget);
  const target={...prepared.target,...(batch?{batchId:batch.batchId}:{}),...(canvas.target?{analysisTarget:canvas.target}:{}),workflowVersion:workflow.version,workflowFingerprint:workflow.fingerprint};
  return {...prepared,workflow,workflowRoot:root,workflowSource:workflowSource({workflow,root}),canvas,target:{...target,requestId:chatTargetId(target)}};
 }
 return {
  confirm(input,reserveReuse,readProduction,batch){
   return editReview(input,async({project,current,page,source,filePath})=>{
    const {intent,componentIds,callLimit,attemptPolicy,reuse}=input;
    if(intent==='production'&&Array.isArray(componentIds)){
     const blocked=productionMembers(current).find(item=>item.reason&&componentIds.includes(item.id));
     if(blocked)throw invalid(blocked.reason,409);
    }
    if(intent==='production'&&current.inheritance?.items.some(item=>pendingRecognition(item)&&
     current.rows.some(row=>row.englishName===item.key&&componentIds?.includes(row.id))))
     throw invalid('请先重新识别变化组件，核对并应用结果后再制作。',409);
    if(intent==='production'&&current.inheritance?.items.some(item=>item.action==='review'&&
     current.rows.some(row=>row.englishName===item.key&&componentIds?.includes(row.id))))
     throw invalid('待确认组件请先在继承核对中明确处理方式。',409);
    const rows=current.rows.map(row=>{
     const {includes,excludes}=current.observations.find(value=>value.componentId===row.id)??describeReviewRow(row);
     return {...row,includes,excludes};
    });
    const entry={id:current.id,itemId:page.id,basisId:source.id,basis:{...source,path:filePath},listRevision:current.version,
     rows,artifact:{path:current.listPath,sha256:current.listSha256},
     review:{version:current.observationVersion??0,positions:current.observations.map(fillReviewPosition)}};
    const assets=Array.isArray(reuse?.assets)?reuse.assets:null;
    if(intent==='reuse'&&(!idPattern.test(reuse?.batchId??'')||!idPattern.test(reuse?.listEntryId??'')||!assets||
     assets.some(asset=>!shaPattern.test(asset?.artifactId??'')||!shaPattern.test(asset.sha256??''))))
     throw invalid('请选择已经审核、可复用的同一批次组件。');
    await confirmListReview(service,entry,{intent,componentIds,callLimit,attemptPolicy},async ids=>{
     return ids.map(id=>{
      const asset=assets.find(asset=>asset.componentId===id);
      if(!asset)throw invalid('所选制作范围中有组件需要重新核对审核 PNG。',409);
      const {componentId,artifactId,sha256}=asset;
      return {componentId,artifactId,sha256};
     });
    },undefined,batch?.workflow?{workflow:batch.workflow}:undefined);
    const {id,confirmedAt,...authorization}=entry.review.approval;
    const style=batch?batch.style:effectiveProjectStyle(project,page.id);
    if(style&&intent==='production'&&!batch)await service.globalStyles.checkNewUse(project.id,{savedStyleId:style.id,savedStyle:style});
    let frozen={...authorization,...(batch?.assemblyGrant?{assemblyGrant:batch.assemblyGrant}:{}),...(intent==='production'&&style?{projectStyle:style}:{}),componentNames:entry.rows.filter(row=>authorization.componentIds.includes(row.id)).map(row=>row.name)};
    if(intent==='production'){
     const colorPlan=freezeColorPlan(current,source,authorization,style?.digest??style?.id??null);
     if(colorPlan)frozen.colorPlan=colorPlan;
    }
    if(intent==='reuse'){
     const {reuseId}=await reserveReuse({projectId:input.projectId,pageId:page.id,sourceVersionId:source.id,sourceSha256:source.sha256,
      revisionId:current.id,listSha256:current.listSha256,listVersion:current.version,observationVersion:current.observationVersion??0,
      componentIds:authorization.componentIds,batchId:reuse.batchId,listEntryId:reuse.listEntryId,assets:authorization.assets});
     frozen={...frozen,reuseId,batchId:reuse.batchId};
    }
    const approvals=current.approvals??[];
    // 同一失败请求的重复确认保持幂等，新的失败轮次须单独冻结额度。
    if(current.inheritance&&intent==='production'&&approvals.some(item=>item.intent==='production')){
     const {runs}=await readProduction(input);
     const retryOf=new Set();
     for(const componentId of frozen.componentIds){
      const run=runs.findLast(run=>run.members.some(member=>member.componentId===componentId));
      const member=run?.members.find(item=>item.componentId===componentId);
      if(member&&!run.authorityError&&member.status!=='qualified'&&
       (run.summary?.failed?.includes(member.stageComponentId)||['failed','rejected_content'].includes(member.stages?.at(-1)?.status)))
       retryOf.add(run.requestId);
     }
     if(retryOf.size)frozen.retryOf=[...retryOf];
    }
    const {workflow,...scope}=frozen;
    if(approvals.some(({id,confirmedAt,workflow,...prior})=>isDeepStrictEqual(prior,scope)&&(!batch?.workflow||isDeepStrictEqual(workflow,batch.workflow))))return null;
    return {...current,approvals:[...approvals,{...frozen,id,confirmedAt}]};
   });
  },
  async download(input){
   const {project,page,source}=await scope(input);
   const record=source&&listState(project,page.id,source).find(value=>value.id===input.componentRevision);
   if(!record)throw invalid('这份组件清单修订暂不可用。',404);
   return readList(project,source,record);
  },
  async archiveLists(project,add){
   const omitted=[];
   for(const record of project.canvasComponentLists??[]){
    const path=archivedListFile(record);
    if(!reviewedComponentFilePattern.test(path))continue;
    let file;
    try{
     const source=sourceVersions(project,record.pageId).sources.find(value=>value.id===record.sourceVersionId&&value.sha256===record.sourceSha256);
     file=await readList(project,source,record);
    }catch(cause){
     if(!cause.status||cause.status>=500)throw cause;
     omitted.push({kind:'image-version-attachment',path,versionId:record.sourceVersionId,reason:cause.message});
     continue;
    }
    add(path,file.bytes);
   }
   return omitted;
  },
  changeOrder(input){
   return editReview(input,({current})=>{
    const {changes}=input;
    const observations=structuredClone(current.observations??[]),ordinaryTexts=structuredClone(current.ordinaryTexts??[]);
    const seen=new Set();
    if(!Array.isArray(changes)||!changes.length||changes.length>observations.length+ordinaryTexts.length)
     throw invalid('请重新分析当前清单的层序。');
    for(const change of changes){
     const {componentId,textIndex,from,to}=change??{};
     const item=componentId!==undefined&&textIndex===undefined?observations.find(o=>o.componentId===componentId):
      componentId===undefined&&Number.isInteger(textIndex)?ordinaryTexts[textIndex]:null;
     if(!item?.referenceBBox||seen.has(item)||(item.z??null)!==from||
        !(from===null&&validLayerOrder(to)||validLayerOrder(from)&&to===null))
      throw invalid('层序已变化，请重新核对当前组件和文字。',409);
     seen.add(item);
     if(to===null)delete item.z;
     else item.z=to;
    }
    return {...current,observations,ordinaryTexts,observationVersion:(current.observationVersion??0)+1};
   });
  },
  savePosition(input){
   return editReview(input,({source,current,page})=>{
    if(input.presentationChanges!==undefined)return changePresentation(current,input.presentationChanges,invalid);
    const {componentId,referenceBBox,evidence,textIndex,z}=input;
    if(input.designSize&&(input.designSize.width!==page.width||input.designSize.height!==page.height))
     throw invalid('界面设计尺寸已变化，请重新核对观察框。',409);
    if(z!=null&&!validLayerOrder(z))throw invalid('请填写从底层到顶层的观察层序。');
    if(textIndex!==undefined){
     const text=current.ordinaryTexts?.[textIndex];
     if(!Number.isInteger(textIndex)||componentId||!text?.content||!text.referenceBBox||!validLayerOrder(z))
      throw invalid('请选择已核对内容与位置的文字。');
     if(text.z===z)return null;
     const ordinaryTexts=current.ordinaryTexts.map((item,index)=>index===textIndex?{...item,z}:item);
     return {...current,ordinaryTexts,observationVersion:(current.observationVersion??0)+1};
    }
    const row=current.rows.find(row=>row.id===componentId);
    if(!row||evidence!=null&&!text(evidence))throw invalid('请选择当前清单成员并核对位置观察依据。');
    const existing=current.observations.find(value=>value.componentId===componentId);
    if(input.clearPosition===true){
     const observations=current.observations.filter(item=>item.componentId!==componentId);
     const annotations=(current.annotations??[]).filter(item=>item.componentId!==componentId);
     if(!existing&&annotations.length===(current.annotations??[]).length)return null;
     return {...current,...manualChange(current,row.englishName),observations,annotations,observationVersion:(current.observationVersion??0)+1};
    }
    const {includes,excludes}=existing??describeReviewRow(row);
    const prior=existing??current.annotations?.find(item=>item.componentId===componentId);
    const extra={...placementDetails(prior),...observationDetails(prior,current.rows,componentId)};
    if(extra.fillBounds&&!isDeepStrictEqual(referenceBBox,prior.referenceBBox)){
     extra.fillBounds=extra.fillBounds.map((v,i)=>i<2?Math.min(v,referenceBBox[i]):Math.max(v,referenceBBox[i]));
    }
    const value={componentId,referenceBBox,...extra,includes:includes??'',excludes:excludes??'',evidence,z:z===null?undefined:z??prior?.z,
     observationMethod:'actual-image-review',status:'observed',sourceReferenceId:source.id,sourceSha256:source.sha256};
    const draft={rows:current.rows,version:current.version,basis:{pageId:page.id,inputDigest:current.id}};
    const observations=current.observations.filter(item=>item.componentId!==componentId);
    const annotations=(current.annotations??[]).filter(item=>item.componentId!==componentId);
    if(includes&&excludes&&evidence){
     const [next]=positionedObservations([value,...observations],draft,source);
     if(isDeepStrictEqual(existing,next))return null;
     observations.push(next);
    }else{
     const next={...validateAnnotations({annotations:[value]},draft,source)[0],evidence,...(value.z==null?{}:{z:value.z})};
     if(isDeepStrictEqual(current.annotations?.find(value=>value.componentId===componentId),next))return null;
     annotations.push(next);
    }
    return {...current,...manualChange(current,row.englishName),observations,annotations,observationVersion:(current.observationVersion??0)+1};
   });
  },
  async changeMembers(input,validateList,inherited){
   const request=digest(JSON.stringify(['members',input.componentRevision,input.sourceSha256,input.listSha256,input.observationVersion,
    input.operation,input.componentId,input.restoreRevisionId,inherited?.inheritance.key,...(input.operation==='recognize'?[input.taskId]:[]),...(input.operation==='resolve'?[input.action]:[])]));
   const receipt=await (!input.componentRevision?firstMember(input,validateList,request,inherited):editReview(input,context=>exclusiveRevision(context.current.listPath,async()=>{
    const {current,saveRecords}=context;
    let revision=current.pendingBoundary?.revision;
    if(!revision){
     revision=await memberRevision(context,input,validateList,inherited);
     if(input.operation==='recognize'&&current.inheritance){
      // 忽略重新绑定清单时产生的版本字段，按组件核对观察与艺术字，避免仅因排序变化保存空修订。
      const {members}=revision;
      const content=list=>list.rows.map(row=>({
       row,
       observations:list.observations.filter(item=>item.componentId===row.id).map(({version,inputDigest,...item})=>item),
       artworkTexts:list.artworkTexts.filter(item=>item.componentId===row.id)
      }));
      if(isDeepStrictEqual(content(current),content(members)))return {...current,inheritance:members.inheritance,
       analysisTaskId:members.analysisTaskId,workflow:members.workflow};
     }
     await saveRecords({...current,pendingBoundary:{request,revision}});
    }
    await replaceAuthorityList(service,{artifact:{path:current.listPath,sha256:current.listSha256}},revision);
    const {pendingBoundary,...previous}=current;
    return {previous:{...previous,backupPath:revision.backupPath},next:memberRecord(current,revision,request)};
   }),request));
   if(input.operation==='recognize')await applyAvailablePalette(service,input.projectId,receipt.revisionId);
   return receipt;
  },
  reviseBoundaries(input,validateList){
   const request=digest(JSON.stringify([input.componentRevision,input.sourceSha256,input.listSha256,input.observationVersion,
    input.componentId,input.includes,input.excludes,...(input.name===undefined&&input.outputType===undefined?[]:[input.name,input.outputType])]));
   return editReview(input,({current,source,page,saveRecords})=>exclusiveRevision(current.listPath,async()=>{
    const authority={id:current.id,itemId:page.id,basisId:source.id,basis:source,listRevision:current.version,rows:current.rows.map(describeReviewRow),
     artifact:{path:current.listPath,sha256:current.listSha256}};
    let revision=current.pendingBoundary?.revision;
    if(!revision){
     const observed=current.observations.find(value=>value.componentId===input.componentId);
     revision=await prepareBoundaryRevision(service,authority,input,{name:input.name,outputType:input.outputType,observed});
     if(!revision)return null;
     await validateAuthorityRevision(service,revision,validateList);
     await saveRecords({...current,pendingBoundary:{request,revision}});
    }
    await replaceAuthorityList(service,authority,revision);
    const rows=readRows(service,Buffer.from(revision.markdown)),{id,listRevision:version,artifact}=revision.entry;
    const selected=current.observations.find(value=>value.componentId===input.componentId)??
     current.annotations?.find(value=>value.componentId===input.componentId);
    const candidates=selected?.evidence&&input.includes.trim()&&input.excludes.trim()?[{componentId:selected.componentId,referenceBBox:selected.referenceBBox,...placementDetails(selected),...observationDetails(selected,rows,selected.componentId),evidence:selected.evidence,z:selected.z,
     includes:input.includes.trim(),excludes:input.excludes.trim(),sourceReferenceId:source.id,sourceSha256:source.sha256,
     status:'observed',observationMethod:'actual-image-review'}]:[];
    const {pendingBoundary,approvals,observationVersion,...previous}=current;
    const observations=bindObservations({rows,observations:candidates},source,{id,version,pageId:page.id,previous:current});
    const annotations=(current.annotations??[]).filter(item=>!observations.some(value=>value.componentId===item.componentId));
    return {previous:{...previous,...(approvals?{approvals}:{}),...(observationVersion?{observationVersion}:{}),backupPath:revision.backupPath},
     next:{...previous,...manualChange(current,rows.find(r=>r.id===input.componentId)?.englishName),id,version,rows,observations,annotations,baseRevisionId:current.id,listSha256:artifact.sha256,boundaryRequest:request}};
   }),request);
  },
  async state(input){
   const {project,page,sources,defaultSourceId,source:selected,unchanged}=await scope(input,true);
   const projectRevision=project.revision;
   if(unchanged)return {unchanged,projectRevision};
   const adopted=visualAdoption(page)?.componentSource;
   const defaultComponentRevision=adopted?.versionId===defaultSourceId?adopted?.listId:null;
   const describeWithLists=async source=>{
    const records=listState(project,page.id,source);
    const moved=source.originalExternal&&source.external&&records.some(record=>!samePath(dirname(record.listPath),dirname(source.external)));
    const filePath=moved&&await sourceInput(project,page.id,source).catch(()=>null);
    const lists=records.map(record=>{
     const {listPath,backupPath}=filePath?listPaths(project,page.id,source,filePath,record):record;
     const archived=archivedList(project,record);
     return visibleList(record,archived?savedListPath(project,record):backupPath??listPath,archived,project.id);
    });
    const current=lists.at(-1);
    if(current&&!current.archived&&source.id===selected?.id&&input.verifyCurrent==='true'){
     const status=await listStatus(current.filePath,current.listSha256);
     if(status!=='verified')current.fileIssue=status==='changed'?'原清单内容已变化':'原清单文件暂不可用';
    }
    return {...describe(project.id,page.id,source),lists,recognition:latestRecognition(project,page.id,source,current),
     recognitionScope:recognitionScope(source,current,project)};
   };
   const [active,historical]=await Promise.all([
    Promise.all(sources.filter(source=>!removedSource(page,source)).map(describeWithLists)),
    input.sourceVersionId&&removedSource(page,selected,input.sourceVersionId)?describeWithLists(selected):null,
   ]);
   return {projectRevision,designSize:{width:page.width,height:page.height},defaultSourceId,...(defaultComponentRevision?{defaultComponentRevision}:{}),sources:active,
    ...(historical?{historicalSource:{...historical,removed:true}}:{})};
  },
  async image(input){
   const {project,source}=await scope(input);
   if(!source)throw invalid('当前界面暂无可观察图片',404);
   const path=source.file?join(service.directory(project.id),source.file):source.external;
   return {bytes:await sourceBytes(path,source.sha256),mime:source.archiveMime??mediaType(extname(path).slice(1).toLowerCase())};
  },
  prepare:prepareObservation,
  prepareBatch:(input,batch)=>prepareObservation({...input,chatAnalysis:true},undefined,false,batch),
  inspect:input=>prepareObservation(input,undefined,true),
  async verifiedPreviousList(target){
   const {projectId,pageId,sourceVersionId,sourceSha256,revisionId,listPath,listVersion,listSha256}=target;
   const {project,source}=await scope({projectId,pageId,sourceVersionId});
   if(source.sha256!==sourceSha256)return null;
   const filePath=await sourceInput(project,pageId,source,target.filePath);
   const record=listState(project,pageId,source).find(record=>
    record.id===revisionId&&record.version===listVersion&&record.listSha256===listSha256);
   if(!record?.backupPath||!samePath(listPaths(project,pageId,source,filePath,record).listPath,listPath)||
    await listStatus(listPath,listSha256)==='verified')return null;
   const active=await sourceInput(project,pageId,source);
   for(const path of [listPaths(project,pageId,source,filePath,record).backupPath,
    listPaths(project,pageId,source,active,record).backupPath]){
    if(await listStatus(path,listSha256)==='verified')return path;
   }
   return null;
  },
  async registerHistorical({projectId,pageId,sourceVersionId,sourcePath,sourceSha256,listPath,listSha256,listVersion,materialsRoot}){
   return service.protectHistoryDuring(projectId,async()=>{
    await service.open(projectId,{onlyIfClosed:true});
    const {project,source}=await scope({projectId,pageId,sourceVersionId});
    if(!source||source.sha256!==sourceSha256||digest(await readSource(service,sourcePath,imageLimit,materialsRoot))!==sourceSha256)
     throw invalid('原图与要打开的界面图片版本不符。',409);
    const result=await snapshot({filePath:sourcePath,listPath,listSha256},source,materialsRoot);
    const original=listState(project,pageId,source);
    const previous=original.find(record=>record.listSha256===listSha256&&samePath(record.backupPath??record.listPath,listPath));
    if(previous)return visibleList(previous);
    const record={id:randomUUID(),version:listVersion,pageId,sourceVersionId,sourceSha256,baseRevisionId:null,
     listPath:result.listPath,listSha256,rows:result.rows,ordinaryTexts:[],artworkTexts:[],observations:[]};
    // 已有当前清单时，把旧清单登记为可选历史修订。
    await service.save(projectId,{canvasComponentLists:[record,...(project.canvasComponentLists??[])]},project.revision);
    return visibleList(record);
   });
  },
  async publish(input,series,bindPlan){
   const target=input.target??{},{projectId,pageId,sourceVersionId,sourceSha256,baseRevisionId,baseListSha256}=target;
   const chat=input.chatAnalysis||target.requestId!==undefined||target.workflowFingerprint!==undefined||target.workflowVersion!==undefined;
   const format=chat&&[canvasProgressFormat,'linear-v1'].find(value=>target.requestId===chatTargetId(target,value));
   if(chat&&!format)throw invalid('原请求冻结的目标或工作流摘要不符，请核对原图版。',409);
   if(!idPattern.test(projectId??'')||!idPattern.test(sourceVersionId??'')||!shaPattern.test(sourceSha256??'')||
    (baseRevisionId===null?baseListSha256!==null:!idPattern.test(baseRevisionId??'')||!shaPattern.test(baseListSha256??'')))
    throw invalid('请使用分析或修订发起时返回的原目标');
   const published=await service.protectHistoryDuring(projectId,async()=>{
    await service.open(projectId,{onlyIfClosed:true});
    const {project,page,source}=await scope(target);
    assertAvailableSource(page,source,sourceVersionId);
    if(source.id!==sourceVersionId||source.sha256!==sourceSha256)throw invalid('源图已变化，请核对原图片版本',409);
    const filePath=await sourceInput(project,pageId,source,localPath(service,target.filePath));
    const records=listState(project,pageId,source),latest=records.at(-1)??null;
    const previous=baseRevisionId?records.find(record=>record.id===baseRevisionId&&record.listSha256===baseListSha256):null;
    if(baseRevisionId&&!previous||target.componentId&&!previous?.rows.some(row=>row.id===target.componentId))throw invalid('修订发起时的清单或组件不属于该图片版本',409);
    if(previous?.inheritance?.items.some(pendingRecognition))
     throw invalid('请在组件观察中重新识别变化组件，保留其他组件及素材。',409);
    const result=await snapshot({...input,filePath},source);
    let binding=typeof bindPlan==='function'?{componentPlan:{...bindPlan(result),listSha256:result.listSha256,version:previous?.listSha256===result.listSha256?(previous.observationVersion??0)+1:0}}:{};
    if(chat){
     if(previous&&previous.listSha256!==result.listSha256&&target.baseObservationVersion!==(previous.observationVersion??0))
      throw invalid('发起分析后已有新观察，请重新核对当前图版。',409);
     const scope=recognitionScope(source,previous,project);
     scope.emptyDifference=!!series?.item.seriesIndex&&!result.rows.length;
     applyAnalysisTarget(service,scope,target.analysisTarget);
     if(series){
      if(!result.rows.length&&!scope.emptyDifference)throw invalid('组件清单缺项。');
      binding.seriesReview=series.review(result,scope);
      result.references=binding.seriesReview.filter(v=>v.definition).map(v=>({...v,id:v.componentId}));
     }
     else if(input.seriesObservations!==undefined)throw invalid('请使用原批次的冻结目标核对系列。');
     validateChatObservations(result,scope,previous,target,input,format);
     const {workflow}=await componentAnalysisBinding(service.workflowRuntime,{version:target.workflowVersion,fingerprint:target.workflowFingerprint});
     await validateAnalyzedList(service,result.listPath,workflow,scope.emptyDifference);
     if(await listStatus(result.listPath,result.listSha256)!=='verified')throw invalid('五列清单在校验期间发生变化，请核对原文件。',409);
     binding={...binding,chatRequestId:target.requestId,workflow,...(target.analysisTarget?{analysisTarget:target.analysisTarget}:{}),
      ...(result.annotations?{annotations:result.annotations}:{})};
    }
    const request=chat?{requestId:target.requestId}:{};
    const authorityPath=previous&&listPaths(project,pageId,source,filePath,previous).listPath;
    if(previous&&!samePath(authorityPath,result.listPath))throw invalid('请修订原 skill 的同一份权威组件清单',409);
    if(previous===latest&&previous?.listSha256===result.listSha256){
     if(previous.pendingBoundary)throw invalid('这份清单已有待恢复的拆分修订，请先重试原修订。',409);
     for(const value of result.observations){
      const prior=previous.observations.find(item=>item.componentId===value.componentId);
      if(prior&&(value.includes!==prior.includes||value.excludes!==prior.excludes))
       throw invalid('拆分包含或排除内容已改变，请保存对应的五列清单修订。',409);
     }
     const observations=bindObservations(result,source,{id:previous.id,version:previous.version,pageId,previous});
     const ordinaryTexts=input.ordinaryTexts===undefined?previous.ordinaryTexts:result.ordinaryTexts;
     const artworkTexts=input.artworkTexts===undefined?previous.artworkTexts:result.artworkTexts;
     const receipt={...request,projectId,pageId,sourceVersionId,revisionId:previous.id,listSha256:previous.listSha256,filePath:result.listPath};
     const samePlan=!binding.componentPlan||isDeepStrictEqual(previous.componentPlan,{...binding.componentPlan,version:previous.observationVersion??0});
     if(samePlan&&(!chat||previous.chatRequestId===target.requestId&&isDeepStrictEqual(previous.seriesReview,binding.seriesReview))&&isDeepStrictEqual(previous.observations,observations)&&isDeepStrictEqual(previous.ordinaryTexts,ordinaryTexts)&&
      isDeepStrictEqual(previous.artworkTexts,artworkTexts))return receipt;
     if(target.baseObservationVersion!==undefined&&target.baseObservationVersion!==(previous.observationVersion??0))
      throw invalid('发起分析后已有新观察，请重新核对当前图版。',409);
     const annotations=(previous.annotations??[]).filter(item=>!observations.some(value=>value.componentId===item.componentId));
     const next={...previous,...binding,observations,ordinaryTexts,artworkTexts,annotations,observationVersion:(previous.observationVersion??0)+1};
     delete next.localPalette;
     await service.save(projectId,{canvasComponentLists:project.canvasComponentLists.map(item=>item.id===previous.id?next:item)});
     return receipt;
    }
    const priorCommit=records.find(record=>record.baseRevisionId===baseRevisionId&&record.listSha256===result.listSha256&&
     samePath(listPaths(project,pageId,source,filePath,record).listPath,result.listPath));
    const id=priorCommit?.id??randomUUID(),version=priorCommit?.version??((latest?.version??0)+1);
    const record={...binding,id,version,pageId,sourceVersionId,sourceSha256,baseRevisionId,listPath:result.listPath,listSha256:result.listSha256,
     rows:result.rows,ordinaryTexts:result.ordinaryTexts,artworkTexts:result.artworkTexts,observations:bindObservations(result,source,{id,version,pageId,previous,replay:priorCommit})};
    if(priorCommit){
     const {backupPath,listPath}=listPaths(project,pageId,source,filePath,priorCommit);
     const {backupPath:ignored,...existing}=priorCommit;
     if(isDeepStrictEqual({...existing,listPath},record))
      return {...request,projectId,pageId,sourceVersionId,revisionId:id,listSha256:record.listSha256,filePath:backupPath??listPath};
    }
    if((latest?.id??null)!==baseRevisionId)throw invalid('该图片版本已有新清单修订，请从画布重新核对最新清单后继续',409);
    if(previous?.pendingBoundary)throw invalid('这份清单已有待恢复的拆分修订，请先重试原修订。',409);
    let backupPath;
    if(previous&&previous.listSha256!==record.listSha256){
     backupPath=input.backupPath?localPath(service,input.backupPath):null;
     const prefix=basename(authorityPath,'.md');
     if(!backupPath||!samePath(dirname(backupPath),dirname(authorityPath))||
      !new RegExp(`^${escapePattern(prefix)}\\.rev-[1-9]\\d*\\.md$`,'i').test(basename(backupPath))||
      !(await realpath(backupPath).then(path=>samePath(path,backupPath)).catch(()=>false))||
      digest(await readSource(service,backupPath,textLimit))!==previous.listSha256)
      throw invalid('请先由原 skill 保存上一修订的原字节备份，再登记新的权威清单',409);
    }
    const existing=project.canvasComponentLists??[],next=existing.map(item=>backupPath&&!item.backupPath&&item.pageId===pageId&&
     item.sourceVersionId===sourceVersionId&&item.sourceSha256===sourceSha256&&item.listSha256===previous.listSha256&&samePath(item.listPath,previous.listPath)?
     {...item,listPath:authorityPath,backupPath}:item);
    await service.save(projectId,{canvasComponentLists:[...next,record],validate:()=>{
     const current=service.current(projectId),active=recordedSource(current,pageId,source);
     if(!current.pages.some(page=>page.id===pageId)||active?.sha256!==sourceSha256||(current.canvasComponentLists??existing)!==existing)
      throw invalid('保存期间原界面、图片或清单已变化，请核对发起时的目标',409);
    }});
    return {...request,projectId,pageId,sourceVersionId,revisionId:id,listSha256:record.listSha256,filePath:record.listPath};
   });
   if(input.observations?.some(o=>o.palette))await applyAvailablePalette(service,projectId,published.revisionId);
   return published;
  },
  async preview(input){
   const filePath=localPath(service,await realpath(localPath(service,input.filePath)).catch(()=>input.filePath));
   const extension=extname(filePath).slice(1).toLowerCase();
   if(!imageName.test(filePath))throw invalid('请提供 PNG、JPG/JPEG 或 WebP 源图');
   const bytes=await readSource(service,filePath,imageLimit),sha256=digest(bytes);
   if(!shaPattern.test(input.sourceSha256??'')||input.sourceSha256!==sha256)throw invalid('预览的源图内容已变化，请核对原分析图片',409);
   const {mime,width,height}=await decodeImportImage(service,bytes,extension);
   const source={id:randomUUID(),name:basename(filePath),width,height,sha256};
   const result=await snapshot({...input,filePath},source);
   const observations=bindObservations(result,source,{id:randomUUID(),version:1,pageId:null});
   return previews.createObservation({filePath,bytes,mime,source,listPath:result.listPath,listBytes:result.bytes,
    rows:result.rows,ordinaryTexts:result.ordinaryTexts,artworkTexts:result.artworkTexts,observations});
  }
 };
}

function escapePattern(text){
 return text.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
}
