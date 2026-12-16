import {mkdir,open,writeFile,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {pageSourceImage,visualCanvasPlacement} from './page-state.js';
import {sourceVersions} from './canvas-component-observation.js';
import {pngSize} from './png.js';
import {assertVisualCandidateReviewed} from './visual-preservation.js';
import {assertEditable} from './layer-operations.js';

export function imageLayer(name,size,sha256,referenceId,existing){
 const componentId=randomUUID(),versionId=randomUUID();
 return {
  component:{id:componentId,name},
  version:{id:versionId,componentId,createdAt:new Date().toISOString(),mime:'image/png',sha256,...size,originalFile:`assets/${versionId}.png`},
  instance:{type:'image',x:0,y:0,rotation:0,...existing,id:existing?.id??randomUUID(),name,componentId,versionId,...size,
   ...(referenceId?{sourceImage:{referenceId,sha256}}:{})},
 };
}

export function fitImageSize(size,canvas){
 const ratio=Math.min(canvas.width/size.width,canvas.height/size.height);
 return {width:Math.max(1,Math.round(size.width*ratio)),height:Math.max(1,Math.round(size.height*ratio))};
}

function originalRecord(source,layer){
 const {id,name,sha256}=source;
 const placement=layer&&{versionId:layer.versionId,name:layer.name,width:layer.width,height:layer.height,
  x:layer.x,y:layer.y,...(layer.imageFit?{imageFit:layer.imageFit}:{})};
 return {id,name,sha256,...(placement?{placement}:{})};
}

export function originalSwitchOptions(project,page,currentId){
 const {sources,originalSourceId}=sourceVersions(project,page.id);
 const layer=page.instances.find(item=>item.type==='image'&&(item.sourceImage?.referenceId??item.versionId)===currentId);
 const current=sources.find(item=>item.id===currentId);
 const choices=layer&&current&&currentId===originalSourceId?sources.filter(source=>
  source.kind==='original'&&source.id!==currentId&&!page.deletedImageVersionNodes?.includes(source.id)):[];
 return {layer,current,choices};
}

export function switchPageOriginal(service,planning,id,pageId,{nodeId,originalId,revision}){
 return service.protectHistoryDuring(id,async()=>{
  await service.open(id,{onlyIfClosed:true});
  const project=service.current(id),page=service.pageFor(project,pageId);
  service.checkEditorRevision(id,revision);
  const {layer,current,choices}=originalSwitchOptions(project,page,nodeId);
  const target=choices.find(item=>item.id===originalId);
  if(!target||page.deletedImageVersionNodes?.includes(nodeId))
   throw service.editError('原图已变化，请重新打开节点详情。',409);
  assertEditable(page,[layer],service.errorClass);
  const previousOriginal=originalRecord(current,layer);
  const ref=project.referencePlanning?.references.find(item=>item.id===originalId&&!item.deletedAt);
  const batch=project.imageImport?.batches.find(item=>item.id===ref?.source?.batchId);
  const placement=page.imageVersionCanvas?.historicalOriginals?.find(item=>item.id===originalId)?.placement;
  const sha256=ref?.sha256??target.sha256;
  const versionId=placement?.versionId??ref?.source?.versionId??originalId;
  const matching=project.versions.filter(item=>item.sha256===sha256&&!project.libraryTrash?.includes(item.id));
  const imported=batch?matching.filter(item=>item.batchImageLayer):[];
  const version=matching.find(item=>item.id===versionId)??(imported.length===1?imported[0]:null);
  if(!version&&!ref)throw service.editError('原图素材不可用，请先恢复原文件。',409);
  const bytes=version?await service.asset(id,version.id):await planning.image(id,originalId);
  if(createHash('sha256').update(bytes).digest('hex')!==sha256)throw service.editError('原图摘要不符，请先恢复原文件。',409);
  const size=pngSize(bytes),mode=batch?.input?.placement;
  const {width,height}=placement??(mode?.mode==='fit'?fitImageSize(size,page):mode?.mode==='custom'?mode:size);
  const name=placement?.name??ref?.name??target.name;
  const change=version?{instance:{...layer,name,versionId:version.id,componentId:version.componentId}}:
   imageLayer(name,size,sha256,originalId,layer);
  const {instance}=change;
  delete instance.imageFit;
  Object.assign(instance,{width,height});
  if(placement){
   instance.x=placement.x??0;instance.y=placement.y??0;
   if(placement.imageFit)instance.imageFit=placement.imageFit;
  }else if(mode)Object.assign(instance,{x:0,y:0});
  else Object.assign(instance,visualCanvasPlacement(page,size));
  if(ref)instance.sourceImage={referenceId:originalId,sha256};
  else delete instance.sourceImage;
  const switched={...page,instances:page.instances.map(item=>item===layer?instance:item)};
  const pages=project.pages.map(item=>item===page?switched:item);
  if(sourceVersions({...project,pages},pageId).originalSourceId!==originalId)
   throw service.editError('当前图层与原图来源不一致，请先核对工程分层。',409);
  if(batch&&change.version)change.version.batchImageLayer=true;
  const replacement=batch||!ref?null:{referenceId:originalId,replacedAt:new Date().toISOString()};
  const edit={pageId,previousOriginal,changes:[change],replaceId:layer.id,replacement};
  const file=change.version&&join(service.directory(id),change.version.originalFile);
  if(file){
   await mkdir(dirname(file),{recursive:true});
   await writeFile(file,bytes,{flag:'wx'});
  }
  try{return await service.save(id,{pageSourceEdit:edit},revision);}
  catch(error){if(file)await rm(file,{force:true});throw error;}
 });
}

export function uploadPageSourceLayer(service,planning,id,{name,png,pageId,canvasAction,placement}){
 return service.candidateOperation(id,async()=>{
  if(!pageId||!['append','replace'].includes(canvasAction))throw service.editError('请选择原图操作和当前页面',400);
  if(typeof name!=='string'||!name.trim()||name.length>120||!/\.png$/i.test(name)||/[\\/\x00-\x1f]/.test(name))throw service.editError('图片须使用有效的 PNG 文件名',400);
  const bytes=Buffer.from(png??'','base64'),size=pngSize(bytes);
  const project=service.current(id),page=service.pageFor(project,pageId),revision=project.revision;
  let canvasSize,layerSize=size;
  if(placement!==undefined){
   if(canvasAction!=='append'||!['original','fit','custom'].includes(placement?.mode))
    throw service.editError('请选择导入图层的尺寸方式');
   if(placement.expectedRevision!==revision)throw service.editError('工程已更新，请重新打开导入设置。',409);
   if(placement.canvasSize!==undefined){
    service.validateCanvasSize(project,page,placement.canvasSize);
    const {width,height}=placement.canvasSize;canvasSize={width,height};
   }
   if(placement.mode==='fit')layerSize=fitImageSize(size,canvasSize??page);
   if(placement.mode==='custom'){
    const {width,height}=placement;
    if(![width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192))throw service.editError('图层宽高须为 1 至 8192 的整数');
    layerSize={width,height};
   }
  }
  const source=pageSourceImage(project,pageId),references=project.referencePlanning?.references??[];
  const sourceRef=source?.kind==='reference'?references.find(ref=>ref.id===source.id):null;
  const original=(sourceRef&&page.instances.find(layer=>layer.id===sourceRef.source?.layerId||layer.sourceImage?.referenceId===sourceRef.id))
   ??page.instances.find(layer=>layer.sourceImage)
   ??page.instances.find(layer=>layer.type==='image'&&layer.versionId===(sourceRef?.source?.versionId??(source?.kind==='asset'?source.id:undefined)));
  const replacing=canvasAction==='replace',existing=replacing?original:undefined;
  let previousOriginal;
  if(replacing){
   const {originalSourceId,sources}=sourceVersions(project,pageId);
   const previous=sources.find(item=>item.id===originalSourceId);
   if(previous)previousOriginal=originalRecord(previous,existing);
  }
  const pageName=!source&&(page.nameAutomatic??/^页面\s*\d+$/.test(page.name))?name.replace(/\.png$/i,'').trim():undefined;
  if(existing)assertEditable(page,[existing],service.errorClass);
  const legacyPreview=!replacing&&!page.instances.length&&sourceRef;
  const legacyAsset=!replacing&&source?.kind==='asset';
  const createdAt=new Date().toISOString();
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const additional=placement&&page.instances.length&&sourceRef;
  const referenceId=legacyPreview||additional?null:randomUUID();
  const incoming=imageLayer(name,size,sha256,legacyAsset?null:referenceId,existing);
  if(replacing&&project.imageImport?.batches.some(batch=>batch.items.some(item=>item.status==='imported'&&item.pageId===pageId)))
   incoming.version.batchImageLayer=true;
  Object.assign(incoming.instance,layerSize);
  if(replacing){
   delete incoming.instance.imageFit;
   Object.assign(incoming.instance,visualCanvasPlacement(page,size));
  }
  const replacement=replacing?{referenceId,replacedAt:createdAt}:null;
  const reference=referenceId?{id:referenceId,...(legacyAsset?{name:source.name,width:source.width,height:source.height,sha256:source.sha256}:{name,...size,sha256}),role:'structure',file:`references/${referenceId}.png`,
   path:join(service.directory(id),'references',`${referenceId}.png`),
   source:{kind:'page-source',pageId,createdAt,versionId:legacyAsset?source.id:incoming.version.id,
    layerId:legacyAsset?original.id:incoming.instance.id,canvasLayer:true}}:null;
  const validate=()=>{
   if(service.current(id)!==project||project.revision!==revision||!project.pages.includes(page))throw service.editError('导入期间页面已有变化，请重新选择图片',409);
   if(canvasSize)service.validateCanvasSize(project,page,canvasSize);
  };
  const changes=[],files=[];
  async function write(file,content){
   await mkdir(dirname(file),{recursive:true});
   const handle=await open(file,'wx');files.push(file);
   try{await handle.writeFile(content);}finally{await handle.close();}
  }
  try{
   if(legacyPreview){
    const candidate=project.visualDrafts?.candidates.find(c=>c.id===legacyPreview.source?.candidateId);
    if(candidate)assertVisualCandidateReviewed(service,id,candidate);
    const originalBytes=await planning.image(id,legacyPreview.id);
    const preserved=imageLayer(legacyPreview.name,pngSize(originalBytes),legacyPreview.sha256,legacyPreview.id);
    if(legacyPreview.source?.batchId)preserved.version.batchImageLayer=true;
    await write(join(service.directory(id),preserved.version.originalFile),originalBytes);changes.push(preserved);
   }
   if(reference){
    const sourceBytes=legacyAsset?await service.asset(id,source.id):bytes;
    if(legacyAsset&&createHash('sha256').update(sourceBytes).digest('hex')!==reference.sha256)throw service.editError('原图摘要不符，请先恢复原文件',409);
    await write(reference.path,sourceBytes);
   }
   await write(join(service.directory(id),incoming.version.originalFile),bytes);changes.push(incoming);
   validate();
   const next=await service.save(id,{pageSourceEdit:{pageId,reference,replacement,previousOriginal,changes,replaceId:existing?.id,asBackground:replacing&&!existing,pageName,canvasSize},validate});
   return {project:next,referenceId:reference?.id??sourceRef?.id,instanceId:incoming.instance.id};
  }catch(error){
   await Promise.all(files.map(file=>rm(file,{force:true}).catch(()=>{})));throw error;
  }
 });
}

export function placePageSource(service,planning,id,input){return service.candidateOperation(id,async()=>{
 const p=service.current(id),page=service.pageFor(p,input.pageId),source=pageSourceImage(p,page.id),revision=p.revision;
 const reference=p.referencePlanning?.references.find(r=>r.id===input.referenceId),candidate=p.visualDrafts?.candidates.find(c=>c.id===reference?.source?.candidateId);if(candidate)assertVisualCandidateReviewed(service,id,candidate);
 if(!input.pageId||!input.referenceId||!input.sourceSha256)throw service.editError('请选择当前界面的完整原图',400);
 const prior=page.instances.find(n=>n.sourceImage?.referenceId===input.referenceId&&n.sourceImage.sha256===input.sourceSha256);
 if(prior)return {project:structuredClone(p),instanceId:prior.id,reused:true};
 const current=()=>service.current(id)===p&&p.revision===revision&&!page.instances.length&&source?.kind==='reference'&&source.id===input.referenceId&&source.sha256===input.sourceSha256;
 if(!current())throw service.editError('当前界面或原图已变化，请重新选择；已有图层保留',409);
 const bytes=await planning.image(id,source.id),size=pngSize(bytes),sha256=createHash('sha256').update(bytes).digest('hex');
 if(sha256!==source.sha256||!current())throw service.editError('读取期间界面或原图已变化，请重新选择',409);
 const {component,version,instance}=imageLayer(source.name,size,sha256,source.id),directory=join(service.directory(id),'assets'),file=join(service.directory(id),version.originalFile);
 if(reference?.source?.batchId)version.batchImageLayer=true;
 await mkdir(directory,{recursive:true});await writeFile(file,bytes,{flag:'wx'});
 if(!current()){await rm(file);throw service.editError('准备图层期间界面已变化，请重新选择；已有编辑保留',409);}
 service.history.record(p);
 p.components.push(component);p.versions.push(version);page.instances.push(instance);
 p.revision++;
 return {project:structuredClone(p),instanceId:instance.id,reused:false};
});}
