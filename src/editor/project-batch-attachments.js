import {createHash,randomUUID} from 'node:crypto';
import {link,lstat,mkdir,rm,writeFile} from 'node:fs/promises';
import {basename,extname,join} from 'node:path';
import {imageLimit,readSource,validId} from './canvas-sources.js';
import {sourceVersions} from './canvas-component-observation.js';
import {visualPageState} from './page-state.js';
import {layersOnCanvas} from './canvas-assembly.js';
import {pngSize} from './png.js';
import {stableId} from './batch-workbench-layout.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const pageName=value=>basename(value,extname(value)).normalize('NFKC').trim().toLowerCase();
const batchPath=id=>`/api/batch-workbench/${id}`;
const workbenchHref=(id,itemId)=>`/batch-workbench?batchId=${id}&restoreItem=${itemId}`;
const validDigest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const layoutOf=({width,height,instances,groups,canvasSizeOverride})=>({width,height,instances,groups,canvasSizeOverride});

export async function storeVerifiedProjectFile(service,directory,filename,bytes){
 const target=join(directory,filename),temporary=join(directory,randomUUID()+'.tmp');
 const verify=async()=>{
  if(!(await readSource(service,target,imageLimit,directory)).equals(bytes))
   throw service.editError('工程内同一文件的字节已变化，请核对工程素材。',409);
 };
 const existing=await lstat(target).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
 if(existing)return verify();
 await mkdir(directory,{recursive:true});
 try{
  await writeFile(temporary,bytes,{flag:'wx'});
  await link(temporary,target).catch(cause=>{if(cause.code!=='EEXIST')throw cause;return verify();});
 }finally{await rm(temporary,{force:true});}
}

export function selectedProjectLayout(page,key,layout,choices,components=[],versions=[]){
 choices.parked[choices.current]=layoutOf(page);
 delete choices.parked[key];
 choices.current=key;
 const changedInstances=[...new Set([...page.instances,...layout.instances].map(instance=>instance.id))];
 return {pageLayoutSelection:{pageId:page.id,layout,choices,components,versions,changedInstances}};
}

function originalSources(project,pageId){
 const visual=visualPageState(project,pageId);
 const structureIds=new Set([visual.input?.structureReferenceId,...visual.attempts.map(entry=>entry.context?.input?.structureReferenceId),
  ...visual.candidates.map(candidate=>candidate.skill?.sourceVersionId)]);
 const references=(project.referencePlanning?.references??[]).filter(ref=>structureIds.has(ref.id)&&
  !ref.deletedAt&&ref.source?.kind!=='visual-draft'&&/^references\/[0-9a-f-]+\.(?:png|jpe?g|webp)$/i.test(ref.file));
 return [...sourceVersions(project,pageId).sources.filter(source=>source.kind==='original'),...references];
}

function savedResults(batch,inspected,item){
 const stage=inspected.items.find(entry=>entry.id===item.id).stage;
 const page=batch.pageRestorations?.find(entry=>entry.itemId===item.id);
 const selected=page?.versions.find(version=>version.id===page.currentVersionId);
 const entries=inspected.entries.filter(entry=>entry.itemId===item.id),base=batchPath(batch.id);
 const visualEntry=entries.find(entry=>entry.id===stage.basisId&&entry.kind==='visual');
 const listEntry=entries.find(entry=>entry.id===stage.listId&&entry.kind==='list');
 const versionPath=versionId=>`${base}/layout/${item.id}/versions/${versionId}`;
 const visual=selected&&selected.source.versionId!==item.sources[0]?.id?
  {id:selected.source.versionId,sha256:selected.source.sha256,width:selected.source.width,height:selected.source.height,
   url:versionPath(selected.id)+'/source',status:'saved'}:
  visualEntry?{id:visualEntry.id,sha256:visualEntry.artifact.sha256,width:visualEntry.artifact.width,height:visualEntry.artifact.height,
   url:`${base}/resume/${visualEntry.id}/image`,status:visualEntry.status}:null;
 const list=listEntry?{id:listEntry.id,sha256:listEntry.artifact.sha256,sourceSha256:listEntry.basis.sha256,
  version:listEntry.review.listVersion,status:listEntry.status,url:`${base}/resume/${listEntry.id}/list`,
  componentCount:listEntry.rows.length}:null;
 const restorations=(page?.versions??[]).map(version=>({
  id:version.id,fingerprint:version.fingerprint,width:version.layout.width,height:version.layout.height,
  layerCount:version.layout.layers.length,current:version.id===page.currentVersionId,
  status:version.id===page.confirmedVersionId?'confirmed':version.missing?.length?'partial':'saved',
  sourceVersionId:version.source.versionId,sourceSha256:version.source.sha256,listEntryId:version.listEntryId??null,listSha256:version.list?.sha256??null,
  listVersion:version.listVersion??null,assetCount:version.assets.length,url:versionPath(version.id)
 }));
 return {visual,list,restorations};
}

export function createProjectBatchAttachments(service,workbench,resume,layouts){
 const error=(message,status=409)=>service.editError(message,status);

 async function list(id){
  const project=await service.readCanvasProject(id);
  return {...await workbench.list(),attachments:project.canvasBatchAttachments??[]};
 }

 async function previewFor(project,batchId){
  const batch=await workbench.read(batchId),inspected=await resume.inspect(batch);
  const batchShas=new Set(batch.items.map(item=>item.version.sha256)),directory=service.directory(project.id);
  const pages=await Promise.all(project.pages.map(async page=>{
   const sources=originalSources(project,page.id).filter(source=>batchShas.has(source.sha256));
   const verified=new Set();
   for(const source of sources){
    try{
     if(sha(await readSource(service,join(directory,source.file),imageLimit,directory))===source.sha256)
      verified.add(source.sha256);
    }catch(cause){if(cause.status>=500)throw cause;}
   }
   return {pageId:page.id,name:page.name,businessState:page.businessState??null,verified};
  }));
  const prior=project.canvasBatchAttachments?.filter(record=>record.batchId===batchId)??[];
  const rows=batch.items.map(item=>{
   const sourceSha256=item.version.sha256,businessState=item.businessState??null;
   const candidates=pages.map(({verified,...page})=>({...page,sourceMatch:verified.has(sourceSha256),
    nameMatch:pageName(page.name)===pageName(item.name)}));
   const exact=candidates.filter(page=>page.sourceMatch&&page.businessState===businessState);
   const matches=exact.length?exact:candidates.filter(page=>page.sourceMatch&&!page.businessState);
   const sameNameConflict=candidates.some(page=>page.nameMatch&&!page.sourceMatch&&(!page.businessState||page.businessState===businessState));
   const stateConflict=!exact.length&&candidates.some(page=>page.sourceMatch&&page.businessState&&page.businessState!==businessState);
   const conflict=sameNameConflict?'存在同名但原图摘要不同的界面，请选择对应界面。':
    stateConflict?'原图摘要相同的界面存在业务状态差异，请核对对应状态。':
    matches.length>1?'多页拥有相同原图摘要，请选择对应界面。':
    !matches.length?'工程中未找到可核对的原图摘要，请确认目标界面。':null;
   return {itemId:item.id,name:item.name,businessState,sourceSha256,candidates,
    suggestedPageId:conflict?null:matches[0]?.pageId??null,conflict,
    workbenchHref:workbenchHref(batchId,item.id),...savedResults(batch,inspected,item)};
  });
  const counts=new Map();
  for(const row of rows)if(row.suggestedPageId)counts.set(row.suggestedPageId,(counts.get(row.suggestedPageId)??0)+1);
  for(const row of rows)if(counts.get(row.suggestedPageId)>1){
   row.suggestedPageId=null;
   row.conflict='同一界面对应多个批次条目，请分别选择对应的业务状态。';
  }
  const previewDigest=digest({projectId:project.id,batchId,rows});
  for(const row of rows)row.mappedPageId=prior.find(record=>record.itemId===row.itemId)?.pageId??null;
  return {batchId,batchName:batch.name,rows,previewDigest};
 }

 async function preview(id,{batchId}={}){
  return previewFor(await service.readCanvasProject(id),batchId);
 }

 async function apply(id,{batchId,previewDigest,selections}={}){
  if(!validId(batchId)||!validDigest(previewDigest)||!Array.isArray(selections)||!selections.length||selections.length>500||
   selections.some(selection=>!validId(selection?.itemId)||selection.pageId!==null&&!validId(selection.pageId))||
   new Set(selections.map(selection=>selection.itemId)).size!==selections.length)
   throw error('请先预览并核对每个旧批次条目的对应界面。',400);
  const chosen=selections.filter(selection=>selection.pageId!==null);
  if(!chosen.length||new Set(chosen.map(selection=>selection.pageId)).size!==chosen.length)
   throw error('请为需要接回的条目选择各自对应的工程界面。');
  return service.candidateOperation(id,async()=>{
   await service.open(id,{onlyIfClosed:true});
   const project=service.current(id),revision=project.revision,review=await previewFor(project,batchId);
   if(review.previewDigest!==previewDigest)throw error('原批次成果或工程界面已变化，请重新预览。');
   if(review.rows.length!==selections.length||review.rows.some(row=>!selections.some(selection=>selection.itemId===row.itemId)))
    throw error('请确认每个条目的对应界面或略过此条目。');
   const prior=project.canvasBatchAttachments??[],attachments=prior.slice();
   for(const {itemId,pageId} of chosen){
    service.pageFor(project,pageId);
    if(prior.some(record=>record.batchId===batchId&&
     (record.itemId===itemId&&record.pageId!==pageId||record.itemId!==itemId&&record.pageId===pageId)))
     throw error('此旧批次条目或目标界面已经接回另一对应关系，请核对原映射。');
    const {name,businessState,sourceSha256,visual,list,restorations}=review.rows.find(row=>row.itemId===itemId);
    const record={batchId,batchName:review.batchName,itemId,pageId,name,businessState,sourceSha256,visual,list,restorations,
     workbenchHref:workbenchHref(batchId,itemId)};
    const existing=attachments.findIndex(entry=>entry.batchId===batchId&&entry.itemId===itemId);
    if(existing<0)attachments.push(record);
    else attachments[existing]={...record,restorations:[
     ...attachments[existing].restorations.filter(version=>!restorations.some(saved=>saved.id===version.id)),...restorations
    ]};
   }
   if(digest(attachments)!==digest(prior))await service.save(id,{canvasBatchAttachments:attachments},revision);
   return {attachments};
  });
 }

 async function copyLayout(project,{pageId,batchId,itemId,versionId,fingerprint,versionKey=versionId,detached=false}){
  const {version:frozen,assetBytes}=await layouts.readEditableVersion(batchId,itemId,versionId);
  const {width,height,layers,groups}=frozen.layout;
  if(frozen.fingerprint!==fingerprint||![width,height].every(value=>Number.isInteger(value)&&value>=1&&value<=8192))
   throw error('旧批次的还原版次或画幅已变化，请重新预览。');
  const directory=join(service.directory(project.id),'assets'),components=[],versions=[],assets=new Map(),files=new Map();
  const sourceProjectId=frozen.sourceProject?.projectId??frozen.layout.projectId;
  for(const asset of frozen.assets){
   const {sha256,width,height}=asset;
   if(asset.mime!=='image/png'||!validDigest(sha256))throw error('还原稿中有需要核对的 PNG 素材。');
   const bytes=await assetBytes(asset),size=pngSize(bytes);
   if(sha(bytes)!==sha256||size.width!==width||size.height!==height)throw error('还原稿的 PNG 摘要或尺寸已变化。');
   assets.set(asset.versionId,{asset,bytes});
  }
  const layerId=id=>stableId(project.id,pageId,batchId,itemId,versionKey,id);
  const instances=layers.map(({z,effectiveVisible,effectiveLocked,version,outputType,sourceImage,...layer})=>{
   const placed={...layer,id:layerId(layer.id),...(layer.groupId?{groupId:layerId(layer.groupId)}:{})};
   if(layer.type!=='image')return placed;
   const source=assets.get(layer.versionId);
   if(!source)throw error('还原图层缺少原审核 PNG。');
   const {asset:{sha256,width,height},bytes}=source;
   const legacyShared=layer.componentId===stableId(stableId(sourceProjectId,'batch-png',sha256),'component');
   const distinct=legacyShared?[layer.restorationMember?.key??null]:[];
   const componentId=stableId(project.id,'restored-component',sourceProjectId,layer.componentId,...distinct);
   const versionId=stableId(componentId,layer.versionId,sha256);
   const existing=project.versions.find(value=>value.id===versionId);
   if(existing&&(existing.sha256!==sha256||existing.componentId!==componentId||project.libraryTrash?.includes(versionId)))
    throw error('工程已有另一项占用此 PNG 版本，请核对工程素材。');
   if(!files.has(versionId)){
    files.set(versionId,{bytes,sha256,versionId,componentId});
    if(!existing){
     if(!project.components.some(component=>component.id===componentId)&&!components.some(component=>component.id===componentId))
      components.push({id:componentId,name:layer.name});
     versions.push({id:versionId,componentId,mime:'image/png',sha256,width,height,createdAt:frozen.createdAt,
      originalFile:`assets/${versionId}.png`});
    }
   }
   return {...placed,componentId,versionId};
  });
  if(!detached)for(const {versionId,bytes} of files.values())await storeVerifiedProjectFile(service,directory,versionId+'.png',bytes);
  const page=service.pageFor(project,pageId),design=page.canvasLayoutVersions?.parked.manual??page;
  const canvasSizeOverride={width:design.width,height:design.height};
  return {layout:{...canvasSizeOverride,instances:layersOnCanvas(design,frozen.layout,instances),
    groups:groups.map(group=>({...group,id:layerId(group.id)})),canvasSizeOverride},
   components,versions,...(detached?{assets:[...files.values()]}:{})};
 }

 async function selectLayout(id,{pageId,batchId,itemId,versionId,revision}={}){
  const manual=versionId==='manual';
  if(!validId(pageId)||!Number.isSafeInteger(revision)||
   (!manual&&![batchId,itemId,versionId].every(validId)))throw error('请选择要采用的页面分层版本。',400);
  return service.candidateOperation(id,async()=>{
   await service.open(id,{onlyIfClosed:true});
   const project=service.current(id),page=service.pageFor(project,pageId);
   const choices=structuredClone(page.canvasLayoutVersions??{current:'manual',parked:{}});
   const key=manual?'manual':`${batchId}:${itemId}:${versionId}`;
   if(choices.current===key)return structuredClone(project);
   if(project.revision!==revision)throw error('工程已有新编辑，请刷新后核对当前分层版本。');
   const attached=project.canvasBatchAttachments?.find(record=>record.pageId===pageId&&record.batchId===batchId&&record.itemId===itemId);
   const old=attached?.restorations.find(version=>version.id===versionId);
   if(!manual&&(!old||old.status==='partial'))throw error('此装配尚未齐备或没有接回当前界面。');
   const saved=choices.parked[key];
   const {layout,components,versions}=saved?{layout:saved,components:[],versions:[]}:
    await copyLayout(project,{pageId,batchId,itemId,versionId,fingerprint:old.fingerprint});
   return service.save(id,selectedProjectLayout(page,key,layout,choices,components,versions),revision);
  });
 }

 return {list,preview,apply,selectLayout,copyLayout};
}
