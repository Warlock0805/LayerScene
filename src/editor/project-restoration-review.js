import {observationEvidence,observationConflict} from './component-list-evidence.js';
import {createHash} from 'node:crypto';
import {readFile,readdir,stat} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {stableId} from './batch-workbench-layout.js';
import {sourceVersions} from './canvas-component-observation.js';
import {restyleId} from './canvas-restyle.js';
import {sourceToCanvas} from './canvas-assembly.js';
import {imageLimit,readSource,textLimit,validId} from './canvas-sources.js';
import {describePageLayout} from './page-export.js';
import {selectedProjectLayout,storeVerifiedProjectFile} from './project-batch-attachments.js';
import {createProjectRestorationArt} from './project-restoration-art.js';
import {assignmentBasis,createProjectRestorationAdaptation} from './project-restoration-adaptation.js';
import {visualPageState} from './page-state.js';
import {imageVersionAdoption,readLayeredImageVersionEvidence} from './image-version-layered.js';
import {legacyImageVersionLayout} from './image-version-canvas.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const routeFor=(id,pageId)=>"/api/projects/"+id+"/pages/"+pageId+"/restoration";
async function json(file){
 return JSON.parse(await readFile(file,'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;return 'null';}));
}
const layoutKey=page=>page.canvasLayoutVersions?.current??'manual';
const surface=({width,height,instances,groups,canvasSizeOverride})=>({width,height,instances,groups,canvasSizeOverride});
const summary=({id,layoutKey,createdAt,designSize,imageVersion})=>({id,layoutKey,createdAt,designSize,...(imageVersion?{imageVersion}:{})});
const suffixes={'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp','text/markdown':'.md'};
const mediaType=file=>({'.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}[extname(file).toLowerCase()]??'image/png');
const visualLayer=({id,name,versionId,version,componentId,componentDefinition,outputType,sourceImage,...layer},groupId,sha256)=>
 ({...layer,groupId:groupId??undefined,sha256});
export const restorationReviewRoot='restoration-review';
export const restorationReviewFilePattern=/^restoration-review\/(?:files\/[a-f0-9]{64}\.(?:png|jpg|webp|md)|[a-f0-9-]{36}\/(?:adaptation|[a-f0-9-]{36})\.json)$/;
const reviewRoot=(service,id)=>join(service.directory(id),restorationReviewRoot);
const reviewDirectory=(service,id,pageId)=>join(reviewRoot(service,id),pageId);

async function readHistory(directory){
 const entries=await readdir(directory,{withFileTypes:true}).catch(error=>{if(error.code!=='ENOENT')throw error;return [];});
 return (await Promise.all(entries.filter(entry=>entry.isFile()&&entry.name.endsWith('.json')&&validId(entry.name.slice(0,-5)))
  .map(entry=>json(join(directory,entry.name))))).filter(Boolean);
}

export async function restorationResourceReferences(service,project){
 const references=new Map();
 const pages=[...project.pages,...(project.deletedPages??[]).map(record=>record.page)];
 for(const page of pages){
  if(!validId(page.id))continue;
  for(const {assets,source} of await readHistory(reviewDirectory(service,project.id,page.id))){
   for(const key of [...(assets??[]).map(asset=>asset.versionId),source?.file].filter(Boolean)){
    if(!references.has(key))references.set(key,new Set());
    references.get(key).add(page.name);
   }
  }
 }
 return references;
}

export function createProjectRestorationReview(service,{workbenchLayout,workbenchAdaptation,observations,layeredImageVersions}){
 const error=(message,status=409)=>service.editError(message,status);
 const root=id=>reviewRoot(service,id);
 const directory=(id,pageId)=>reviewDirectory(service,id,pageId);
 const versionFile=(id,pageId,versionId)=>join(directory(id,pageId),versionId+'.json');
 const originalFile=id=>join(service.directory(id),'project.json');
 function dependencyIssues(project,pageId,version){
  if(version.imageVersion)return [];
  const {source,list,originalLayout}=version;
  const {sources,defaultSourceId}=sourceVersions(project,pageId);
  const active=sources.find(item=>item.id===defaultSourceId);
  const visual=visualPageState(project,pageId);
  const selected=visual.candidates.find(item=>item.id===visual.selection?.candidateId);
  const origin=selected?.screenReview;
  const attached=originalLayout&&project.canvasBatchAttachments?.find(record=>record.pageId===pageId&&
   record.batchId===originalLayout.batchId&&record.itemId===originalLayout.itemId&&
   record.restorations.some(restoration=>restoration.id===originalLayout.versionId&&restoration.sourceSha256===source.sha256));
  const adoptedId=origin?.entryId??(origin?.runId&&origin?.callId?
   restyleId([origin.batchId,origin.runId,origin.itemId,origin.callId,active?.sha256]):null);
  const held=origin&&(project.visualDrafts?.screenReviews??[]).some(receipt=>receipt.action==='repair-schedule'&&
   receipt.request.batchId===origin.batchId&&receipt.dependents?.length&&
   (receipt.request.candidateId===active?.id||adoptedId&&receipt.dependents.some(dependent=>dependent.adoptionId===adoptedId)));
  if(held)return ['正式整图需要沿已确认的底图返修范围重新采用，然后复核还原与适配。'];
  const legacyEquivalent=attached&&(active?.kind==='original'&&attached.sourceSha256===source.sha256||
   active?.kind==='selected-visual'&&origin?.batchId===attached.batchId&&origin.itemId===attached.itemId&&adoptedId===source.versionId);
  if(source.sha256&&(active?active.sha256!==source.sha256||active.id!==source.versionId&&!legacyEquivalent:!attached||visual.selection))
   return ['当前采用的定稿图版已变化，请按新图版复核组件并生成还原稿。'];
  const currentList=active&&(project.canvasComponentLists??[]).findLast(item=>item.pageId===pageId&&
   item.sourceVersionId===active.id&&item.sourceSha256===active.sha256);
  return currentList&&currentList.listSha256!==list?.sha256?['当前图版的组件清单已变化，请按新清单复核组件并生成还原稿。']:[];
 }
 const context=(project,page)=>{
  const key=layoutKey(page),generated=page.canvasLayoutVersions?.restorations?.[key];
  const [batchId,itemId,versionId]=key.split(':');
  const legacy=[batchId,itemId,versionId].every(validId)?{batchId,itemId,versionId}:null;
  const {sources,defaultSourceId}=sourceVersions(project,page.id);
  const source=sources.find(value=>value.id===(generated?.sourceVersionId??defaultSourceId)&&
   (!generated?.sourceSha256||value.sha256===generated.sourceSha256));
  return {key,generated,legacy,source};
 };
 function identify(project,page){
  const {key,generated,legacy,source}=context(project,page);
  const ids=[...new Set(page.instances.filter(layer=>layer.type==='image').map(layer=>layer.versionId))];
  const versions=ids.map(id=>project.versions.find(version=>version.id===id)).filter(Boolean);
  const fingerprint=digest([key,page.name,surface(page),legacy??[source?.id,source?.sha256,generated?.revisionId],
   versions.map(({id,sha256,width,height})=>[id,sha256,width,height])]);
  return {fingerprint,id:stableId(project.id,page.id,fingerprint),versions,key,legacy,generated,source};
 }
 async function storedBytes(id,asset,provided){
  const suffix=suffixes[asset.mime];
  if(!suffix||!/^[a-f0-9]{64}$/.test(asset.sha256))throw error('保存版次缺少可核对的素材摘要。');
  if(provided&&sha(provided)!==asset.sha256)throw error('保存版次的文件内容与摘要不一致。');
  const path=join(root(id),'files'),file=asset.sha256+suffix;
  if(provided)await storeVerifiedProjectFile(service,path,file,provided);
  const bytes=provided??await readSource(service,join(path,file),suffix==='.md'?textLimit:imageLimit,path);
  if(sha(bytes)!==asset.sha256)throw error('保存版次的文件摘要已变化，请核对工程文件。');
  return bytes;
 }
 async function assetBytes(id,asset){
  if(await stat(join(root(id),'files',asset.sha256+'.png')).catch(cause=>{if(cause.code!=='ENOENT')throw cause;}))
   return storedBytes(id,asset);
  const bytes=await readSource(service,join(service.directory(id),'assets',asset.versionId+'.png'),imageLimit,service.directory(id));
  if(sha(bytes)!==asset.sha256)throw error('工程组件的 PNG 摘要已变化，请核对保存版次。');
  return bytes;
 }
 async function frozen(project,page,createdAt){
  const details=identify(project,page),{id,fingerprint,key,versions,legacy,generated}=details;
  const existing=await json(versionFile(project.id,page.id,id));
  if(existing)return existing;
  const layout=describePageLayout(project,page),designSize={width:page.width,height:page.height};
  layout.pageDigest=fingerprint;
  const old=legacy?await workbenchLayout.readEditableVersion(legacy.batchId,legacy.itemId,legacy.versionId)
   .then(({version})=>version).catch(cause=>{if(!cause.status||cause.status>=500)throw cause;return null;}):null;
  const originalLayout=legacy??(generated?.originalLayout&&{...generated.originalLayout,versionId:generated.originalLayout.id});
  const original=details.source;
  const source=old?.source??{...designSize,versionId:original?.id??generated?.sourceVersionId??null,
   sha256:original?.sha256??generated?.sourceSha256??null,...(original?{width:original.width,height:original.height,
    file:original.file,mime:mediaType(original.file)}:{})};
  const observed=generated&&project.canvasComponentLists?.find(record=>record.id===generated.revisionId&&!observationConflict(generated,record));
  const list=old?.list??(observed&&{...observed,sha256:observed.listSha256,path:observed.filePath??observed.listPath});
  const attached=legacy&&project.canvasBatchAttachments?.find(record=>record.pageId===page.id&&
   record.batchId===legacy.batchId&&record.itemId===legacy.itemId);
  const rows=new Map((observed?.rows??[]).map(row=>[row.englishName,row]));
  const oldLayer=layer=>old?.layout.layers.find(item=>stableId(project.id,page.id,legacy.batchId,legacy.itemId,legacy.versionId,item.id)===layer.id);
  const definition=layer=>layer?.version?.artRevision?.componentDefinition??layer?.version?.canvasDelivery?.row;
  for(const layer of layout.layers.filter(layer=>layer.type==='image')){
   layer.version=versions.find(version=>version.id===layer.versionId);
   const previous=oldLayer(layer),memberKey=layer.restorationMember?.key;
   const row=[definition(layer),rows.get(memberKey),definition(previous)].find(value=>value&&(!memberKey||value.englishName===memberKey));
   layer.componentDefinition=row??null;
   layer.outputType=row?.outputType??previous?.outputType??null;
  }
  const assets=versions.map(version=>{
   const {id:versionId,componentId,mime='image/png',sha256,width,height,artRevision,canvasDelivery}=version;
   const row=artRevision?.componentDefinition??canvasDelivery?.row;
   const layer=layout.layers.find(layer=>layer.versionId===versionId);
   return {versionId,componentId,mime,sha256,width,height,englishName:layer?.restorationMember?.key??row?.englishName??null};
  });
  const missing=layout.layers.filter(layer=>layer.type==='image'&&!assets.some(asset=>asset.versionId===layer.versionId&&asset.sha256))
   .map(layer=>({instanceId:layer.id,name:layer.name,reason:'图片图层缺少已保存的 PNG。'}));
  if(legacy&&!old)missing.push({name:'原批次还原版次',reason:'请恢复原批次定稿和装配记录后核对。'});
  for(const member of old?.members??generated?.assets??[]){
   if(!layout.layers.some(layer=>member.key?layer.restorationMember?.key===member.key:
    layer.restorationMember?.id===(member.id??member.componentId)))
    missing.push({componentId:member.id??member.componentId,name:member.name??member.componentId,reason:'保存版待补上此必要组件。'});
  }
  const snapshot={id,fingerprint,createdAt,layoutKey:key,layout,surface:surface(page),designSize,source,
   conversion:sourceToCanvas(designSize,source),legacy,originalLayout,generated,assets,missing,businessState:page.businessState??attached?.businessState??null,
   list,listEntryId:old?.listEntryId??observed?.id,listVersion:old?.listVersion??observed?.version,
   members:old?.members??[],texts:old?.texts??observed?.ordinaryTexts??[]};
  try{
   await storeVerifiedProjectFile(service,directory(project.id,page.id),id+'.json',Buffer.from(JSON.stringify(snapshot)));
   return snapshot;
  }catch(cause){
   const published=await json(versionFile(project.id,page.id,id));
   if(published?.fingerprint===fingerprint)return published;
   throw cause;
  }
 }
 async function readSaved(id){
  const file=originalFile(id),project=await json(file);
  if(!project)throw error('未找到保存的工程，请先保存工程。',404);
  return {project,createdAt:(await stat(file)).mtime.toISOString()};
 }
 async function preserveBeforeSave(next){
  const pages=next.pages.filter(page=>page.canvasLayoutVersions);
  if(!pages.length)return;
  const project=await json(originalFile(next.id));
  if(!project)return;
  const createdAt=(await stat(originalFile(next.id))).mtime.toISOString();
  const currentById=new Map(pages.map(page=>[page.id,page]));
  for(const page of project.pages){
   if(layoutKey(page)==='manual')continue;
   const current=currentById.get(page.id);
   if(!current||identify(project,page).id!==identify(next,current).id)await frozen(project,page,createdAt);
  }
 }
 async function adoptedVersion(id,page,adoption){
  const {nodeId,versionId,name,adoptedAt:createdAt}=adoption;
  const snapshot=await layeredImageVersions.layers({projectId:id,pageId:page.id,nodeId,versionId});
  const {layout}=snapshot,designSize={width:layout.width,height:layout.height};
  const restoration=snapshot.restoration;
  const {source={...designSize,versionId:null,sha256:null},list,generated,members=[],originalLayout}=restoration??{};
  const assets=snapshot.assets.map(({url,...asset})=>{
   const layer=layout.layers.find(layer=>layer.versionId===asset.versionId);
   return {...asset,englishName:layer?.restorationMember?.key??layer?.componentDefinition?.englishName??null};
  });
  const missing=[];
  for(const layer of layout.layers.filter(layer=>layer.type==='image')){
   const asset=assets.find(asset=>asset.versionId===layer.versionId&&asset.componentId===layer.componentId);
   if(!asset){missing.push({instanceId:layer.id,name:layer.name,reason:'图片图层缺少已保存的 PNG。'});continue;}
   layer.version??={...asset,id:asset.versionId,createdAt};
  }
  for(const member of generated?.assets??members){
   const componentId=member.id??member.componentId;
   if(!layout.layers.some(layer=>layer.restorationMember?.id===componentId||
    member.key&&layer.restorationMember?.key===member.key))
    missing.push({componentId,name:member.name??list?.rows?.find(row=>row.id===componentId)?.name??componentId,
     reason:'保存版待补上此必要组件。'});
  }
  if(!layout.layers.length)missing.push({name:page.name,reason:'保存版至少需要一个图层。'});
  const imageVersion={nodeId,versionId,name};
  const fingerprint=digest([page.id,nodeId,versionId,layout.pageDigest,assets,source.sha256,list?.sha256]);
  return {id:versionId,createdAt,fingerprint,layoutKey:'图版节点:'+nodeId,layout,designSize,imageVersion,
   source,list,generated,originalLayout,assets,missing,conversion:sourceToCanvas(designSize,source),
   businessState:page.businessState??null,listEntryId:list?.id,listVersion:list?.version};
 }
 async function saved(id,pageId){
  if(![id,pageId].every(validId))throw error('请选择已保存的工程界面。',400);
  const live=await service.readCanvasProject(id),{project,createdAt}=await readSaved(id);
  const page=service.pageFor(project,pageId),active=service.pageFor(live,pageId);
  const adoption=imageVersionAdoption(page);
  if(adoption?.kind==='layered'){
   const version=await adoptedVersion(id,page,adoption);
   return {project,live,page,version,createdAt:version.createdAt,needsSave:false};
  }
  const version=await frozen(project,page,createdAt);
  const needsSave=!!adoption&&version.layoutKey==='manual'||identify(live,active).id!==version.id;
  return {project,live,page,version,createdAt,needsSave};
 }
 async function history(id,pageId){
  const entries=await readHistory(directory(id,pageId));
  return entries.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
 }
 async function state(id,pageId){
  const {version,needsSave,live,page}=await saved(id,pageId),dependencies=dependencyIssues(live,pageId,version);
  const layeredVersions=(page.imageVersionCanvas?.adoptions??[]).filter(item=>item.kind==='layered');
  const status=await adaptation.status(id,pageId,version,needsSave||dependencies.length>0);
  if(dependencies.length)status.status='needs-review';
  const priorId=status.previousVersionId,impacts=[];
  if(status.status==='needs-review'){
   const adopted=layeredVersions.find(item=>item.versionId===priorId);
   const prior=adopted?await adoptedVersion(id,page,adopted):priorId&&await json(versionFile(id,pageId,priorId));
   const current=needsSave?describePageLayout(live,service.pageFor(live,pageId)):version.layout;
   const affectedLayers=prior?changedLayers(prior.layout,current):[];
   if(dependencies.length||needsSave||prior&&prior.id!==version.id)impacts.push({stage:'restoration',affectedLayers});
   impacts.push({stage:'adaptation',affectedLayers},{stage:'delivery',affectedLayers});
  }
  const savedVersions=(await history(id,pageId)).map(summary);
  for(const {nodeId,versionId,name,adoptedAt,designSize} of layeredVersions)
   savedVersions.push({id:versionId,layoutKey:'图版节点:'+nodeId,createdAt:adoptedAt,designSize,
    imageVersion:{nodeId,versionId,name}});
  return {currentVersionId:version.id,needsSave,versions:savedVersions,impacts,dependencies,adaptation:status};
 }
 function changedLayers(before,after){
  const difference=(first,second)=>first.layers.filter(layer=>{
   const counterpart=second.layers.find(item=>item.id===layer.id);
   if(!counterpart)return true;
   const {version,outputType,...surface}=layer;
   const {version:other,outputType:otherType,...otherSurface}=counterpart;
   return !isDeepStrictEqual(surface,otherSurface);
  });
  return [...new Map([...difference(before,after),...difference(after,before)]
   .map(({id,name})=>[id,{instanceId:id,name}])).values()];
 }
 async function lookup(id,pageId,versionId){
  const current=await saved(id,pageId);
  if(!validId(versionId))throw error('请选择此界面的保存版次。',400);
  const adopted=current.page.imageVersionCanvas?.adoptions?.find(item=>item.kind==='layered'&&item.versionId===versionId);
  const version=versionId===current.version.id?current.version:adopted?await adoptedVersion(id,current.page,adopted):
   await json(versionFile(id,pageId,versionId));
  if(!version)throw error('此界面没有指定的还原保存版次。',404);
  return {...current,current:current.version,version};
 }
 async function snapshot(id,pageId,versionId){
  const {version}=await lookup(id,pageId,versionId),base=routeFor(id,pageId)+'/versions/'+versionId;
  const {layout,assets,surface,...metadata}=version;
  return {version:metadata,layout,assets:assets.map(asset=>({...asset,url:base+'/assets/'+asset.versionId}))};
 }
 async function image(id,pageId,versionId,assetId){
  const {version}=await lookup(id,pageId,versionId),asset=version.assets.find(value=>value.versionId===assetId);
  if(!asset)throw error('该组件不属于此还原保存版次。',404);
  return versionAssetBytes(id,version,asset);
 }
 const versionAssetBytes=(id,version,asset)=>version.imageVersion?layeredImageVersions.asset(id,asset.sha256):assetBytes(id,asset);
 async function select(id,pageId,{versionId,revision}){
  return service.candidateOperation(id,async()=>{
   await service.open(id,{onlyIfClosed:true});
   const {version,current,live,project,needsSave}=await lookup(id,pageId,versionId);
   if(needsSave||!Number.isSafeInteger(revision)||live.revision!==revision||project.revision!==revision)
    throw error('工程已有新编辑，请保存后重新打开还原版次。');
   if(current.id===version.id)return {project:structuredClone(live)};
   if(current.imageVersion||version.imageVersion)throw error('请在图版画布中选择要编辑的分层节点。');
   for(const asset of version.assets)await assetBytes(id,asset);
   const page=service.pageFor(live,pageId),choices=structuredClone(page.canvasLayoutVersions??{current:'manual',parked:{}});
   return {project:await service.save(id,selectedProjectLayout(page,version.layoutKey,version.surface,choices),revision)};
  });
 }
 async function legacyReview(id,pageId,version){
  const legacy=version.legacy??version.originalLayout;
  if(!legacy)return null;
  const {batchId,itemId,versionId}=legacy;
  if(![batchId,itemId,versionId].every(validId))return null;
  try{
   const draft=await workbenchAdaptation.read(batchId,itemId,versionId);
   const history=draft.confirmations.at(-1);
   if(!history)return null;
   const approved=await workbenchAdaptation.read(batchId,itemId,versionId,history.id);
   const {version:original}=await workbenchLayout.readEditableVersion(batchId,itemId,versionId);
   if(original.source?.sha256!==version.source?.sha256)return null;
   // 直接采用原工作台稿保留原标识。经画布回接时，所有图层和组都使用同一映射。
   const direct=!version.legacy&&original.layout.layers.every((layer,i)=>layer.id===version.layout.layers[i]?.id);
   const remap=layerId=>layerId&&!direct?stableId(id,pageId,batchId,itemId,versionId,layerId):layerId??undefined;
   const page=structuredClone(approved.configuration.page);
   if(page.assignments)page.assignments=Object.fromEntries(Object.entries(page.assignments).map(([id,value])=>[remap(id),value]));
   const sameGroup=original.layout.groups.every((group,index)=>
    isDeepStrictEqual({...group,id:remap(group.id)},version.layout.groups[index]));
   const sameLayer=original.layout.layers.every((layer,index)=>{
    const adopted=version.layout.layers[index];
    return adopted?.id===remap(layer.id)&&isDeepStrictEqual(
     visualLayer(layer,remap(layer.groupId),original.assets.find(asset=>asset.versionId===layer.versionId)?.sha256),
     visualLayer(adopted,adopted.groupId,version.assets.find(asset=>asset.versionId===adopted.versionId)?.sha256));
   });
   const eligible=original.layout.layers.length===version.layout.layers.length&&sameLayer&&
    original.layout.groups.length===version.layout.groups.length&&sameGroup&&isDeepStrictEqual(approved.designSize,version.designSize);
   const matches=review=>isDeepStrictEqual(review.rules,approved.rules)&&
    isDeepStrictEqual(assignmentBasis(review),assignmentBasis(approved,remap))&&isDeepStrictEqual(review.viewports,
    approved.viewports.map(view=>({...view,layers:view.layers.map(layer=>({...layer,instanceId:remap(layer.instanceId)}))})));
   const url='/batch-workbench?batchId='+batchId+'&restoreItem='+itemId+'&layoutView=adaptation#batch-layout';
   return {configuration:{batch:approved.configuration.batch,page},eligible,matches,previews:approved.previews,
    receipt:{...history,batchId,itemId,versionId,url,previews:approved.previews},
    readPreview:async viewportId=>(await workbenchAdaptation.preview(batchId,itemId,versionId,history.id,viewportId)).bytes};
  }catch(cause){if(!cause.status||cause.status>=500)throw cause;return null;}
 }
 async function sourceBytes(id,version){
  const {source,originalLayout}=version;
  if(!source.sha256||!source.mime)throw error('此保存版没有可核对的定稿图。',404);
  let bytes;
  if(await available(id,source))return storedBytes(id,source);
  if(version.imageVersion)return readLayeredImageVersionEvidence(service,id,source);
  if(source.file)bytes=await readSource(service,join(service.directory(id),source.file),imageLimit,service.directory(id));
  else if(originalLayout){
   const {batchId,itemId,versionId}=originalLayout;
   bytes=(await workbenchLayout.image(batchId,itemId,versionId)).bytes;
  }
  if(!bytes||sha(bytes)!==source.sha256)throw error('原定稿图的字节与保存版摘要不符。');
  return bytes;
 }
 async function listBytes(id,version){
  const {list,originalLayout}=version,asset={mime:'text/markdown',sha256:list?.sha256};
  if(!list)throw error('此保存版没有对应的五列组件清单。',404);
  if(version.imageVersion){
   const bytes=await layeredImageVersions.componentList({projectId:id,pageId:version.layout.pageId,
    nodeId:version.imageVersion.nodeId,versionId:version.id});
   if(sha(bytes)!==list.sha256)throw error('原组件清单的字节与保存版摘要不符。');
   return bytes;
  }
  if(await available(id,asset))return storedBytes(id,asset);
  const verified=version.generated&&await observations.inspect({projectId:id,pageId:version.layout.pageId,
   sourceVersionId:version.generated.sourceVersionId,componentRevision:version.generated.revisionId})
   .catch(cause=>{if(!cause.status||cause.status>=500)throw cause;return null;});
  const bytes=originalLayout&&!version.generated?
   await workbenchLayout.list(originalLayout.batchId,originalLayout.itemId,originalLayout.versionId):
   await readSource(service,verified?.listFileStatus==='verified'&&verified.list.listSha256===asset.sha256?verified.list.filePath:list.path,textLimit);
  if(sha(bytes)!==asset.sha256)throw error('原组件清单的字节与保存版摘要不符。');
  return bytes;
 }
 async function available(id,asset){
  return stat(join(root(id),'files',asset.sha256+suffixes[asset.mime])).then(()=>true,cause=>{if(cause.code!=='ENOENT')throw cause;return false;});
 }
 async function legacyImageVersion(project,page,key){
  const layout=legacyImageVersionLayout(page,key),choices=page.canvasLayoutVersions;
  if(!layout)throw error('此旧分层还原稿暂不可读。',404);
  const version=await frozen(project,{...page,...layout,canvasLayoutVersions:{...choices,current:key}},
   choices.restorations[key].createdAt??page.createdAt??new Date(0).toISOString());
  const assets=await Promise.all(version.assets.map(async asset=>({...asset,bytes:await assetBytes(project.id,asset)})));
  const evidence=[];
  async function keep(item,read){
   if(!item?.sha256||!item.mime)return;
   try{evidence.push({...item,bytes:await read(project.id,version)});}
   catch(cause){if(!cause.status||cause.status>=500)throw cause;}
  }
  await keep(version.source,sourceBytes);
  await keep(version.list&&{...version.list,mime:'text/markdown'},listBytes);
  const {source,list,generated,members,originalLayout,listEntryId,listVersion}=version;
  return {layout:version.layout,assets,evidence,restoration:{source,generated,members,originalLayout,
   list:list?{id:listEntryId,sha256:list.sha256,version:listVersion,
    ...(Array.isArray(list.observations)?observationEvidence(list):{})}:null}};
 }

 async function freezeAssets(id,version){
  for(const asset of version.assets)await storedBytes(id,asset,await versionAssetBytes(id,version,asset));
  if(version.source.sha256&&version.source.mime)await storedBytes(id,version.source,await sourceBytes(id,version));
  if(version.list)await storedBytes(id,{mime:'text/markdown',sha256:version.list.sha256},await listBytes(id,version));
 }
 const adaptation=createProjectRestorationAdaptation(service,{directory,routeFor,json,lookup,saved,storedBytes,freezeAssets,legacyReview,dependencyIssues});
 async function reviewForDelivery(id,pageId,{versionId,confirmationId,previews}){
  const {version}=await lookup(id,pageId,versionId);
  const review=await adaptation.delivery(id,pageId,{versionId,confirmationId,previews});
  return {version,review,assetBytes:asset=>versionAssetBytes(id,version,asset),sourceBytes:()=>sourceBytes(id,version),
   listBytes:()=>listBytes(id,version),previewBytes:({sha256})=>storedBytes(id,{mime:'image/png',sha256})};
 }
 const art=createProjectRestorationArt(service,{saved,frozen,lookup,directory,routeFor,json,storedBytes,assetBytes});
 return {preserveBeforeSave,state,snapshot,image,select,art,adaptation,reviewForDelivery,legacyImageVersion};
}
