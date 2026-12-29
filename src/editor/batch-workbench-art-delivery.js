import {pageDirectory} from './delivery-resources.js';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {sourceDirectory,validId} from './canvas-sources.js';
import {checkedPagePreview,writePageExportFiles} from './page-export.js';
import {packageArtDeliveryProject} from './portable-project.js';
import {deliveryLayout} from './program-guide.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const inventory=files=>[...files].map(([path,bytes])=>({path,sha256:sha(bytes),bytes:bytes.length}));
const sourceExtension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const lifetime=30*60*1000;

function assetProvenance(version){
 const {canvasDelivery,artRevision}=version;
 if(artRevision){
  const {candidateId,importedAt,replacesVersionId,replacesSha256,componentDefinition,comparison}=artRevision;
  return {kind:'art-revision',candidateId,importedAt,replacesVersionId,replacesSha256,componentDefinition,comparison};
 }
 if(canvasDelivery){
  const {row,artifactId,requestId,attemptId,sourceVersionId,sourceSha256,listSha256}=canvasDelivery;
  return {kind:'component-production',row,artifactId,requestId,attemptId,sourceVersionId,sourceSha256,listSha256};
 }
 return {kind:'saved-project'};
}

export async function writeArtDeliveryPage(service,staging,selected,index,input,{batchId,mode,names,artPaths,interfaceFolder,groupedOriginals,before,draft=mode==='draft',
 snapshot:{version,layout,source,assets},assetBytes,sourceBytes,listBytes}){
  const {itemId,versionId}=selected;
  const preview=checkedPagePreview(service,layout,input);
  const files=new Map([['preview.png',preview]]);
  if(before)files.set(before.path,before.bytes);
  const fonts=layout.layers.filter(layer=>layer.type==='text').map(layer=>({
   instanceId:layer.id,name:layer.name,fontFamily:layer.style.fontFamily,fontSize:layer.style.fontSize,
   fontWeight:layer.style.fontWeight,available:input.fonts.find(font=>font?.instanceId===layer.id).available,
  }));
  const originalSource=await sourceBytes();
  const referencePath=originalSource?`定稿.${sourceExtension[source.mime]}`:null;
  const portableReference=originalSource?`references/${referencePath}`:null;
  if(originalSource)files.set(referencePath,originalSource);
  const listPath='定稿(组件列表).md';
  let list=null;
  if(version.list){
   try{
    files.set(listPath,await listBytes());
    list={path:listPath,entryId:version.listEntryId,version:version.listVersion,sha256:version.list.sha256};
   }catch(cause){
    if(!draft||!cause.status||cause.status>=500)throw cause;
   }
  }
  const versions=[],components=new Map(),packaged=[],paths=new Map(),used=new Set(),archiveFiles=new Map();
  if(originalSource)archiveFiles.set(portableReference,originalSource);
  for(const asset of assets){
   const {versionId:assetId,componentId,mime,sha256,width,height,englishName}=asset;
   const layer=layout.layers.find(layer=>layer.versionId===assetId);
   const internal=`assets/${assetId}.png`,provenance=assetProvenance(layer.version);
   const bytes=await assetBytes(asset);
   const path=interfaceFolder?await groupedOriginals.store(interfaceFolder,asset,bytes):names?names.path(asset,used):internal;
   if(!interfaceFolder)files.set(path,bytes);
   archiveFiles.set(internal,bytes);paths.set(assetId,path);artPaths?.set(assetId,path);
   versions.push({id:assetId,componentId,mime,sha256,width,height,createdAt:layer.version.createdAt,originalFile:internal,
    artDeliveryProvenance:provenance});
   if(!components.has(componentId))components.set(componentId,{id:componentId,name:layer.name});
   packaged.push({versionId:assetId,componentId,englishName:names?.name(asset)??englishName,path,mime,sha256,width,height,provenance});
  }
  const instances=layout.layers.filter(layer=>layer.type==='text'||paths.has(layer.versionId)).map(({z,effectiveVisible,effectiveLocked,version,outputType,sourceImage,...layer})=>layer);
  const comparison=originalSource?{path:referencePath,mime:source.mime,versionId:source.versionId,sha256:source.sha256,width:source.width,height:source.height}:null;
  const revision={batchId,itemId,versionId,fingerprint:version.fingerprint,createdAt:version.createdAt,confirmation:selected.confirmation,
   sourceVersionId:source.versionId,listVersion:version.listVersion??null,originProject:version.sourceProject?
    {projectId:version.sourceProject.projectId,pageId:version.sourceProject.pageId,revision:version.sourceProject.revision,
     sha256:version.sourceProject.sha256}:null,mode};
  const reference=originalSource?{id:source.versionId,file:portableReference,name:referencePath,role:'structure',mime:source.mime,
   width:source.width,height:source.height,sha256:source.sha256}:null;
  const delivered=deliveryLayout(layout);
  const project={schemaVersion:1,id:layout.projectId,name:layout.pageName,revision:layout.revision,
   ...(delivered.requiredFeatures?{requiredFeatures:delivered.requiredFeatures}:{}),
   pages:[{id:layout.pageId,name:layout.pageName,createdAt:version.createdAt,width:layout.width,height:layout.height,instances,groups:layout.groups}],
   components:[...components.values()],versions,
   referencePlanning:{references:reference?[reference]:[],requests:[],versions:[],approvals:[],draft:null},
   artDelivery:{...revision,pageId:layout.pageId,referenceId:reference?.id??null,fonts}};
  const archive=packageArtDeliveryProject(service,project,archiveFiles),projectPath='project.layerscene.json';
  files.set(projectPath,Buffer.from(JSON.stringify(archive)));
  files.set('layout.json',json({...delivered,layers:layout.layers.map(({version,sourceImage,...layer})=>({...layer,
   effectiveVisible:layer.effectiveVisible,effectiveLocked:layer.effectiveLocked,...(layer.type==='image'?
    {asset:paths.get(layer.versionId),outputType:layer.outputType}:{})})),
   revisionEvidence:revision,comparison,conversion:version.conversion}));
  const issues=[...selected.issues];
  if(!list&&!issues.some(issue=>issue.includes('五列组件清单')))issues.push('该还原版本的五列组件清单待补齐。');
  for(const font of fonts.filter(font=>!font.available))issues.push(`「${font.name}」需要字体 ${font.fontFamily}。导出预览使用浏览器替代字体。`);
  const manifest={schemaVersion:1,kind:'layerscene-art-page',name:selected.name,version:revision,issues,
   project:{path:projectPath,archiveId:archive.id,digest:archive.digest},preview:{path:'preview.png',kind:'browser-composite'},
   comparison,list,assets:packaged,fonts,files:inventory(files)};
  files.set('manifest.json',json(manifest));
  const directory=(interfaceFolder?interfaceFolder+'/':'')+pageDirectory(selected.name,index);
  await writePageExportFiles(join(staging,directory),files);
  return {itemId,versionId,confirmation:selected.confirmation,name:selected.name,directory,issues,
   ...(selected.status?{status:selected.status}:{}),
   manifest:{path:`${directory}/manifest.json`,sha256:sha(files.get('manifest.json'))},projectPath:`${directory}/${projectPath}`};
}

export async function writeArtDeliveryManifest(staging,{deliveryId,batchId,batchName,mode,pages,excluded,groupFiles=[],...metadata}){
  const guide=Buffer.from('# 打开美术交付\n\n在叠境的「备份与恢复」中选择对应页面目录的 `project.layerscene.json`。叠境将打开独立的可编辑工程，可调整图层与文字并保存。\n\n在编辑器选择「查看交付定稿」对照原图版。页面目录还可直接查看 `preview.png`、定稿与五列组件清单。同一界面的状态共用上一级 assets 目录，按 layout.json 的 asset 相对路径读取高清图片。页内 `manifest.json` 记录还原版本、素材、字体及待核对事项。\n');
  const manifest={schemaVersion:1,kind:'layerscene-art-delivery',deliveryId,batchId,batchName,mode,createdAt:new Date().toISOString(),
   pages,excluded,...metadata,files:[...inventory(new Map([['打开说明.md',guide]])),...groupFiles]};
  await writeFile(join(staging,'打开说明.md'),guide,{flag:'wx'});
  await writeFile(join(staging,'manifest.json'),json(manifest),{flag:'wx'});
  return manifest;
}

export function createBatchWorkbenchArtDelivery(service,workbench,restorations){
 const error=(message,status=409)=>service.editError(message,status);
 const deliveries=new Map();

 async function review(id){
  const restoration=await restorations.read(id),batch=await workbench.read(id);
  const pages=await Promise.all(batch.items.map(async item=>{
   const page=restoration.pages.find(page=>page.itemId===item.id),name=page?.name??item.name;
   if(!page)return {itemId:item.id,name,issues:[restoration.issues.find(issue=>issue.itemId===item.id)?.reason??'尚未生成可编辑还原稿。']};
   const {currentVersionId:versionId,confirmedVersionId}=page,issues=[
    ...page.missing.map(issue=>`${issue.name} · ${issue.reason}`),
    ...(page.impacts??[]).map(issue=>`${issue.name} · ${issue.reason}`),
   ];
   const confirmation=page.confirmations?.findLast(record=>record.versionId===versionId)??null;
   if(confirmedVersionId!==versionId&&!issues.length)issues.push('当前保存的还原版本待确认。');
   try{await restorations.list(id,item.id,versionId);}
   catch(cause){
    if(!cause.status||cause.status>=500)throw cause;
    issues.push('该还原版本的五列组件清单待补齐。');
   }
   return {itemId:item.id,name,versionId,confirmation,issues,ready:!issues.length&&confirmedVersionId===versionId};
  }));
  return {batchId:id,batchName:batch.name,pages,pending:batch.pending.map(({name,relativePath})=>({name,relativePath}))};
 }

 async function prepare(id,input){
  const {mode='all',selected}=input;
  if(!['all','partial','draft'].includes(mode))throw error('请选择整批、部分交付或待补稿。',400);
  const plan=await review(id);
  const blocked=plan.pages.filter(page=>!page.ready);
  if(mode==='all'&&blocked.length){
   const reasons=blocked.map(page=>`「${page.name}」${page.issues.join('；')}`).join('；');
   throw error(`整批交付等待以下页面齐备：${reasons}`);
  }
  if(!Array.isArray(selected)||!selected.length||selected.length>plan.pages.length||
   selected.some(page=>!validId(page?.itemId)||!validId(page?.versionId))||
   new Set(selected.map(page=>page.itemId)).size!==selected.length)
   throw error('请核对本次实际交付的页面与版本。',400);
  const versions=new Map(selected.map(({itemId,versionId})=>[itemId,versionId]));
  const pages=plan.pages.filter(page=>versions.has(page.itemId));
  if(pages.length!==versions.size||mode==='all'&&pages.length!==plan.pages.length||
   pages.some(page=>page.versionId!==versions.get(page.itemId)||(mode==='draft'?page.ready:!page.ready)))
   throw error('页面范围或保存版本已有变化，请重新核对交付页。');
  const excluded=plan.pages.filter(page=>!versions.has(page.itemId)).map(({itemId,name,versionId,issues})=>
   ({itemId,name,versionId,issues:issues.length?issues:['本次未选入。']}));
  for(const {name,relativePath} of plan.pending)excluded.push({name,relativePath,issues:['尚未纳入素材批次。']});
  const directory=await sourceDirectory(service,input.directory);
  for(const delivery of deliveries.values()){
   if(!delivery.busy&&delivery.expiresAt<=Date.now())await discard(delivery);
  }
  const active=[...deliveries.values()].filter(value=>!value.result);
  if(active.length>=16)throw error('已有多份美术交付正在处理，请稍后再试。',429);
  if(deliveries.size>=32){
   const earliest=[...deliveries.values()].find(value=>value.result&&!value.busy);
   if(earliest)deliveries.delete(earliest.deliveryId);
  }
  const deliveryId=randomUUID();
  const delivery={deliveryId,batchId:id,batchName:plan.batchName,mode,pages,excluded,
   directory:join(directory,`叠境美术交付-${deliveryId}`),expiresAt:Date.now()+lifetime,completedPages:new Map()};
  deliveries.set(deliveryId,delivery);
  return {deliveryId,mode,pages,excluded};
 }

 async function discard(delivery){
  deliveries.delete(delivery.deliveryId);
  if(delivery.staging)await rm(delivery.staging,{recursive:true,force:true});
 }

 async function writePage(delivery,input){
  const {itemId,versionId}=input,{batchId,mode}=delivery;
  const selected=delivery.pages.find(page=>page.itemId===itemId&&page.versionId===versionId);
  if(!selected)throw error('该版本不属于本次交付范围。');
  if(delivery.completedPages.has(itemId))return delivery.completedPages.get(itemId);
  const snapshot=await restorations.snapshot(batchId,itemId,versionId);
  checkedPagePreview(service,snapshot.layout,input);
  delivery.staging??=await mkdtemp(join(dirname(delivery.directory),'.pending-art-'+delivery.deliveryId+'-'));
  const result=await writeArtDeliveryPage(service,delivery.staging,selected,delivery.pages.indexOf(selected),input,{
   batchId,mode,snapshot,assetBytes:async asset=>(await restorations.image(batchId,itemId,versionId,asset.versionId)).bytes,
   sourceBytes:async ()=>(await restorations.image(batchId,itemId,versionId)).bytes,
   listBytes:()=>restorations.list(batchId,itemId,versionId),
  });
  delivery.completedPages.set(itemId,result);
  return result;
 }

 async function finish(delivery){
  if(delivery.result)return delivery.result;
  if(delivery.completedPages.size!==delivery.pages.length)throw error('仍有页面等待合成预览，请完成后再交付。');
  const {deliveryId,batchId,batchName,mode,directory,excluded}=delivery;
  const pages=delivery.pages.map(page=>delivery.completedPages.get(page.itemId));
  const occupied=await lstat(directory).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(occupied)throw error('交付目录已被占用，请重新生成一份交付。');
  const manifest=await writeArtDeliveryManifest(delivery.staging,{deliveryId,batchId,batchName,mode,pages,excluded});
  await rename(delivery.staging,directory);
  delete delivery.staging;
  return delivery.result={...manifest,directory};
 }

 async function advance(id,deliveryId,action,input){
  const delivery=deliveries.get(deliveryId);
  if(delivery?.batchId!==id)throw error('交付操作已失效，请重新核对范围。',404);
  if(delivery.busy)throw error('交付正在写入，请稍候。',409);
  delivery.busy=true;
  try{
   if(action==='cancel'){await discard(delivery);return {cancelled:true};}
   if(delivery.expiresAt<=Date.now()){
    await discard(delivery);
    throw error('交付操作已超时，请重新生成。',404);
   }
   delivery.expiresAt=Date.now()+lifetime;
   if(action==='finish')return await finish(delivery);
   if(delivery.result)throw error('该交付已生成，可重新导出新的交付版本。');
   return await writePage(delivery,input);
  }catch(cause){
   if(cause.status)throw cause;
   await discard(delivery).catch(()=>{});
   throw error(`写入美术交付失败（${cause.code??'文件操作异常'}），请核对交付目录与磁盘空间。`,500);
  }finally{delivery.busy=false;}
 }

 return {review,prepare,advance};
}
