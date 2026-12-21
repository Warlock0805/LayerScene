import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {imageLimit,localPath,readSource,textLimit,validId} from './canvas-sources.js';
import {observedPlacement,sourceToCanvas} from './canvas-assembly.js';
import {describePageLayout} from './page-export.js';
import {componentPng,pngSize,samplePng} from './png.js';
import {decodeImportImage} from './import-image-decode.js';
import {appendInstances,componentPlacements,sourceTextStyle} from './restoration-details.js';
import {artworkMetrics,fitArtwork} from './restoration-fit.js';
import {adaptationBasis} from './adaptation-layout.js';
import {instanceState} from './instance-presentation.js';
import {createArtRevisions} from './batch-workbench-art-revisions.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
export function stableId(...parts){
 const hash=digest(parts);
 return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
const dimensions=({width,height})=>({width,height});
const versionSummary=({id,fingerprint,createdAt,layout,sourceProject})=>({id,fingerprint,createdAt,sourceProject,
 designSize:dimensions(layout),layerCount:layout.layers.length});
const sourceFrom=page=>({versionId:page.sourceVersionId,...page.source});
const rootFor=record=>join(dirname(record.recordPath),'layout-assets');
const baseFor=id=>`/api/batch-workbench/${id}/layout`;
const extension={ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp','text/markdown':'md' };
const rowFields=['id','name','description','outputType','englishName'];
const memberEvidence=member=>({id:member.id,name:member.name,key:member.englishName,
 rowDigest:digest(rowFields.filter(key=>key!=='id').map(key=>member[key])),box:member.observation?.referenceBBox??null,
 ...(member.observation?.repeatBoxes||member.observation?.instanceDetails||member.observation?.progress||member.observation?.z!==undefined?
  {instances:[member.observation.repeatBoxes,member.observation.instanceDetails,member.observation.z,member.observation.progress]}:{}),
 assetSha256:member.adopted?.sha256??null});
const layoutContext=(page,visual)=>{
 const source=sourceFrom(page),designSize=visual?.designSize??dimensions(source);
 return {source,designSize,conversion:sourceToCanvas(designSize,source),list:page.list,listEntryId:page.listEntryId,
  listVersion:page.listVersion,members:page.members.map(memberEvidence),texts:page.ordinaryTexts};
};
const same=(first,second)=>digest(first??null)===digest(second??null);

export function restorationTextLayer(projectId,text,index,conversion){
 const {style={},classification,content,purpose,evidence,referenceBBox}=text;
 const observed=style??{};
 const placement=observedPlacement(referenceBBox,conversion);
 const fontSize=Math.max(1,Math.min(1000,observed.fontSize===undefined?Math.round(placement.height*.8):
  Math.round(observed.fontSize*conversion.scale*100)/100));
 const missingStyle=['fontFamily','fontSize','color','textAlign','fontWeight','stroke','shadow'].filter(key=>
  observed[key]===undefined||text.estimatedStyle?.includes(key));
 const {scale}=conversion;
 const clipped={
  fontSize:observed.fontSize*scale<1||observed.fontSize*scale>1000,
  stroke:observed.stroke?.width*scale>20,
  shadow:['offsetX','offsetY','blur'].some(key=>Math.abs(observed.shadow?.[key])*scale>100)};
 const limited=Object.keys(clipped).filter(key=>clipped[key]);
 for(const key of limited)if(!missingStyle.includes(key))missingStyle.push(key);
 const labels={fontSize:'字号',stroke:'描边',shadow:'阴影'};
 const scaleWarning=limited.length?'换算至设计画幅后，'+limited.map(key=>labels[key]).join('、')+'超出可编辑范围，已限制在允许范围内，请复核。':null;
 return {id:stableId(projectId,'text',index),name:content.replace(/\s+/g,' ').slice(0,120),type:'text',content,
  role:classification==='variable'?'value':'ordinary',purpose,...instanceState(text),...placement,
  style:{fontFamily:observed.fontFamily??'sans-serif',fontSize,color:observed.color??'#ffffff',
   ...(observed.gradient?{gradient:{...observed.gradient}}:{}),
   ...(observed.stroke?{stroke:{color:observed.stroke.color,width:Math.min(20,observed.stroke.width*conversion.scale)}}:{}),
   ...(observed.shadow?{shadow:{color:observed.shadow.color,...Object.fromEntries(['offsetX','offsetY','blur'].map(k=>
    [k,Math.max(-100,Math.min(100,observed.shadow[k]*conversion.scale))]))}}:{}),
   textAlign:observed.textAlign??'left',fontWeight:observed.fontWeight??400,lineHeight:observed.lineHeight??1.2},
  restorationText:{referenceBBox,evidence,classification,appearance:observed.appearance??null,missingStyle,...(scaleWarning?{scaleWarning}:{})}};
}

export function createBatchWorkbenchLayout(service,workbench,resume,production){
 const error=(message,status=409)=>service.editError(message,status);

 async function storedBytes(record,{sha256,mime},provided,{cache=true}={}){
  const ext=extension[mime];
  if(!ext||!(/^[a-f0-9]{64}$/).test(sha256))throw error('原图的格式或摘要待核对。');
  const directory=rootFor(record),target=join(directory,`${sha256}.${ext}`);
  if(Buffer.isBuffer(provided)&&sha(provided)!==sha256)throw error('素材摘要不符，无法保存还原版本。');
  const exists=await lstat(target).catch(cause=>{
   if(cause.code!=='ENOENT')throw cause;
   return null;
  });
  const limit=mime==='text/markdown'?textLimit:imageLimit;
  let current=exists?await readSource(service,target,limit,directory):null;
  if(!current&&provided){
   const bytes=typeof provided==='function'?await provided():provided;
   if(typeof provided==='function'&&sha(bytes)!==sha256)throw error('素材摘要不符，无法保存还原版本。');
   if(!cache)return bytes;
   await mkdir(directory,{recursive:true});
   const temporary=join(directory,randomUUID()+'.tmp');
   try{
    await writeFile(temporary,bytes,{flag:'wx'});
    await rename(temporary,target);
    current=bytes;
   }finally{await rm(temporary,{force:true});}
  }
  if(!current||sha(current)!==sha256)throw error('保存版本的原素材缺失或摘要不符。');
  return current;
 }

 async function listBytes(record,list,options){
  return storedBytes(record,{...list,mime:'text/markdown'},()=>readSource(service,list.path,textLimit),options);
 }

 async function plan(id,page,context){
  const {source,conversion}=context;
  const projectId=stableId(id,page.itemId,source.versionId,page.listEntryId);
  const pageId=stableId(projectId,'page'),components=[],versions=[],assets=new Map(),ordered=[];
  const missing=[];
  const selected=page.members.map(row=>({...row.observation,row,qualified:row.adopted?.kind==='qualified'}));
  let rgba;
  if(page.ordinaryTexts.length||selected.some(({row,repeatBoxes})=>repeatBoxes===undefined&&/加号|红点|角标|badge|plus/i.test(row.name+' '+row.englishName))){
   const bytes=await readSource(service,source.path,imageLimit);
   if(sha(bytes)!==source.sha256)throw error('原图摘要已变化，请核对共用实例及文字。');
   const png=source.mime==='image/png'?bytes:(await decodeImportImage(service,bytes,source.mime.split('/').at(-1))).png;
   rgba=samplePng(png,source.width,source.height);
  }
  const placements=componentPlacements(selected,source,rgba);
  const artwork=new Map();
  const place=box=>observedPlacement(box,conversion,{integerSize:true,source,canvas:context.designSize});
  for(const [index,member] of page.members.entries()){
   const {adopted,observation}=member;
   const issue={componentId:member.id,name:member.name};
   if(!adopted||!observation?.referenceBBox){
    missing.push({...issue,reason:adopted?'摆放位置待核对。':member.reason??'等待采用此成员的正式 PNG。'});
    continue;
   }
   let delivery;
   try{
    delivery=await production.delivery(id,{listEntryId:page.listEntryId,componentId:member.id,artifactId:adopted.id},{verifiedPage:page});
   }catch(cause){
    if(!(cause.status>=400&&cause.status<500))throw cause;
    missing.push({...issue,reason:cause.message});
    continue;
   }
   const {asset}=delivery,{bytes,sha256,width,height}=componentPng(delivery.bytes,asset.sha256,member);
   const componentId=stableId(projectId,member.englishName);
   const versionId=stableId(componentId,asset.id,...(sha256===asset.sha256?[]:[sha256]));
   const row=Object.fromEntries(rowFields.map(key=>[key,member[key]]));
   const {artifactId=asset.id,recordPath,requestId,attemptId,sourceVersionId,sourceSha256,listSha256}=asset;
   components.push({id:componentId,name:member.name});
   versions.push({id:versionId,componentId,createdAt:adopted.review.reviewedAt,mime:'image/png',sha256,
    width,height,originalFile:`assets/${versionId}.png`,canvasDelivery:{pageId,revisionId:page.listEntryId,
     row,artifactId,recordPath,requestId,attemptId,sourceVersionId,sourceSha256,listSha256,sha256:asset.sha256}});
   assets.set(versionId,bytes);
   artwork.set(versionId,artworkMetrics(member,{width,height,bytes}));
   const referenceBBox=observation.referenceBBox;
   const layer={id:stableId(projectId,'image',member.englishName),name:member.name,type:'image',componentId,versionId,
    ...place(referenceBBox),canvasPlacement:{referenceBBox,sourceVersionId},
    restorationMember:{id:member.id,key:member.englishName},restorationRank:index};
   appendInstances(ordered,layer,observation,placements.get(member.id),place,
    i=>stableId(projectId,'instance',member.englishName,i));
  }
  if(ordered.length+page.ordinaryTexts.length>2000)throw error('共用实例超出分层上限，请核对重复位置。');
  fitArtwork(ordered,selected,source,context.designSize,artwork);
  for(const [index,text] of page.ordinaryTexts.entries())
   ordered.push({z:text.z,layer:restorationTextLayer(projectId,sourceTextStyle(text,source,rgba),index,conversion)});
  for(const [i,item] of ordered.entries())item.layer.restorationRank=item.z??10001+i;
  const instances=ordered.sort((a,b)=>(a.z??Infinity)-(b.z??Infinity)).map(({layer})=>layer);
  return {projectId,pageId,components,versions,assets,instances,context:{...context,upstreamMissing:missing}};
 }

 async function materialize(id,record,page,summary){
  const {projectId,pageId,components,versions,assets,instances,context}=await plan(id,page,summary);
  const {source,designSize}=context;
  const origin={batchId:id,itemId:page.itemId,kind:'component-list',sourceVersionId:source.versionId,listEntryId:page.listEntryId};
  const sourceBytes=await readSource(service,source.path,imageLimit);
  await storedBytes(record,source,sourceBytes);
  const project=await service.createRestorationProject({id:projectId,name:`${page.name} · 还原`.slice(0,120),
   page:{id:pageId,name:page.name,...designSize,instances,groups:[]},components,versions,assets,origin});
  return {context,project,pageId};
 }

 async function freeze(record,project,pageId,context){
  const page=service.pageFor(project,pageId),layout=describePageLayout(project,page);
  const assets=[];
  for(const layer of layout.layers.filter(layer=>layer.type==='image')){
   const version=project.versions.find(version=>version.id===layer.versionId&&version.componentId===layer.componentId);
   if(!version||!validId(version.id))throw error(`原图层「${layer.name}」的素材版本待恢复。`);
   const bytes=await readSource(service,join(service.directory(project.id),'assets',version.id+'.png'),imageLimit,service.directory(project.id));
   const size=pngSize(bytes),sha256=sha(bytes);
   if(version.sha256&&version.sha256!==sha256||version.width!==size.width||version.height!==size.height)
    throw error(`原图层「${layer.name}」的 PNG 尺寸或摘要已变化。`);
   const {mime='image/png',canvasDelivery,artRevision}=version;
   const row=artRevision?.componentDefinition??canvasDelivery?.row;
   layer.version={...version,sha256};
   layer.outputType=row?.outputType??null;
   if(assets.some(asset=>asset.versionId===version.id))continue;
   const asset={versionId:version.id,componentId:version.componentId,mime,sha256,...size,
    englishName:row?.englishName??null};
   await storedBytes(record,asset,bytes);
   assets.push(asset);
  }
  const {source,listEntryId,listVersion,list,members,texts,sourceProject,upstreamMissing}=context;
  if(list)await listBytes(record,list).catch(cause=>{if(!cause.status||cause.status>=500)throw cause;});
  const designSize=dimensions(layout),effectiveConversion=sourceToCanvas(designSize,source);
  const missing=[...upstreamMissing];
  for(const member of members.filter(member=>member.assetSha256&&member.box)){
   if(!missing.some(issue=>issue.componentId===member.id)&&!layout.layers.some(layer=>layer.restorationMember?.key===member.key))
    missing.push({componentId:member.id,name:member.name,reason:'当前保存版本待补上此必要组件。'});
  }
  const fingerprint=digest({pageDigest:layout.pageDigest,sourceVersionId:source.versionId,designSize,conversion:effectiveConversion,members,texts,missing,
   assets:assets.map(asset=>asset.sha256)});
  return {id:stableId(project.id,fingerprint),fingerprint,createdAt:new Date().toISOString(),layout,assets,source,designSize,
   conversion:effectiveConversion,listEntryId,listVersion,list,members,texts,missing,upstreamMissing,sourceProject};
 }

 function active(projects,itemId){
  const entry=projects.find(value=>value.itemId===itemId);
  if(!entry)throw error('此页还没有可编辑还原稿。',404);
  return entry;
 }

 function upstreamImpacts(current,next,activeSourceId){
  const sourceChanged=current.source.versionId!==activeSourceId;
  if(current.sourceProject&&!sourceChanged)return [];
  if(!next)return sourceChanged?[{name:current.layout.pageName,reason:'已采用新版定稿，等待新版组件观察与清单。'},
   ...current.layout.layers.filter(layer=>layer.restorationMember||layer.restorationText).map(layer=>({
    instanceId:layer.id,name:layer.name,reason:'此层的定位来自原定稿，待对照新版。'}))]:[];
  const result=[];
  if(sourceChanged)result.push({name:current.layout.pageName,reason:'此还原版本使用原定稿，请核对新版定稿及摆放依据。'});
  if(!same(current.designSize,next.designSize)&&sourceChanged)
   result.push({name:'设计画幅',reason:'新版定稿的设计尺寸已调整。'});
  for(const member of current.members){
   const replacement=next.members.find(value=>value.key===member.key),layer=current.layout.layers.find(layer=>layer.restorationMember?.key===member.key);
   const reason=!replacement?'新版清单中没有此原组件。':
    replacement.rowDigest!==member.rowDigest?'组件拆分范围或描述已变化。':
    !same(member.instances,replacement.instances)?'此组件的实例位置、层序或归属已变化。':
    !same(member.box,replacement.box)?'此组件的观察框已变化。':
    member.assetSha256&&member.assetSha256!==replacement.assetSha256?'此组件所用 PNG 已变化或待采用。':null;
   if(reason)result.push({componentId:member.id,instanceId:layer?.id,name:member.name,reason});
  }
  for(const member of next.members.filter(member=>!current.members.some(previous=>previous.key===member.key)))
   result.push({componentId:member.id,name:member.name,reason:'新版清单增加了必要组件。'});
  for(const [index,text] of current.texts.entries()){
   const replacement=next.texts[index];
   const comparable=value=>value&&[value.content,value.classification,value.purpose,value.referenceBBox,value.style,value.z];
   if(!same(comparable(text),comparable(replacement)))result.push({name:text.content,
    reason:'独立文字的内容、位置或样式待复核。'});
  }
  if(next.texts.length>current.texts.length)
   result.push(...next.texts.slice(current.texts.length).map(text=>({name:text.content,reason:'新版观察增加了独立文字。'})));
  return result;
 }

 async function completeSamePage(id,record,entry,stage,summary){
  const current=entry.versions.find(version=>version.id===entry.currentVersionId);
  const repaired=summary.members.some(member=>current.upstreamMissing.some(issue=>issue.componentId===member.id)&&member.assetSha256&&member.box);
  if(!repaired)return false;
  const planned=await plan(id,stage,summary);
  const {project}=await savedProject({projectId:entry.projectId});
  const old=service.pageFor(project,entry.pageId),instances=[...old.instances];
  const recorded=new Set(entry.versions.flatMap(version=>version.layout.layers.map(layer=>layer.id)));
  const additions=planned.instances.filter(layer=>layer.type==='image'&&!recorded.has(layer.id)&&!instances.some(value=>value.id===layer.id));
  for(const layer of additions){
   let index=instances.findIndex(value=>value.restorationRank>layer.restorationRank);
   if(index===-1)index=instances.length;
   const groupId=instances[index]?.groupId;
   if(groupId)index=instances.findIndex(value=>value.groupId===groupId);
   instances.splice(index,0,layer);
  }
  const newVersions=new Set(additions.map(layer=>layer.versionId));
  const updated=additions.length?await service.extendRestorationProject({id:entry.projectId,pageId:entry.pageId,
   expectedRevision:project.revision,instances,
   components:planned.components.filter(component=>!project.components.some(previous=>previous.id===component.id)&&
    additions.some(layer=>layer.componentId===component.id)),
   versions:planned.versions.filter(version=>newVersions.has(version.id)&&!project.versions.some(previous=>previous.id===version.id)),
   assets:new Map([...planned.assets].filter(([id])=>newVersions.has(id)&&!project.versions.some(previous=>previous.id===id)))}):project;
  return selectVersion(entry,await freeze(record,updated,entry.pageId,planned.context));
 }

 async function syncRecord(id,record,issues=[]){
   const [productionState,resumed]=await Promise.all([production.read(id),resume.read(id)]);
   const pages=record.pageRestorations??[];
   let changed=false;
   for(const item of resumed.items){
    const page=productionState.pages.find(page=>page.itemId===item.id);
    const entry=pages.find(entry=>entry.itemId===item.id);
    if(!entry&&page?.endAt!=='layout')continue;
    const visual=resumed.entries.find(entry=>entry.id===item.stage.basisId&&entry.status==='adopted');
    const context=page&&layoutContext(page,visual);
    try{
     if(!entry){
      const {project,pageId,context:initial}=await materialize(id,record,page,context);
      const version=await freeze(record,project,pageId,initial);
      pages.push({itemId:item.id,projectId:project.id,pageId,versions:[version],currentVersionId:version.id});
      changed=true;
      continue;
     }
     const current=entry.versions.find(version=>version.id===entry.currentVersionId);
     const activeSourceId=item.stage.basisId??current.source.versionId;
     const impacts=upstreamImpacts(current,context,activeSourceId);
     if(!impacts.length&&page?.endAt==='layout'&&!current.sourceProject&&current.listEntryId===page.listEntryId)
      changed=await completeSamePage(id,record,entry,page,context)||changed;
     if(!same(entry.impacts??[],impacts)){entry.impacts=impacts;changed=true;}
     const nextSource=visual&&visual.id!==current.source.versionId?
      {versionId:visual.id,...visual.artifact,url:`/api/batch-workbench/${id}/resume/${visual.id}/image`}:null;
     if(!same(entry.nextSource,nextSource)){
      if(nextSource)entry.nextSource=nextSource;
      else delete entry.nextSource;
      changed=true;
     }
    }catch(cause){
     if(!entry){issues.push({itemId:item.id,name:item.name,reason:cause.message});continue;}
     const impacts=[{name:item.name,reason:cause.message}];
     if(!same(entry.impacts??[],impacts)){entry.impacts=impacts;changed=true;}
    }
   }
   if(changed)record.pageRestorations=pages;
   return changed;
 }

 async function read(id){
  const issues=[];
  return workbench.updateWorkflow(id,record=>syncRecord(id,record,issues)).then(record=>({...view(record),issues}));
 }

 function view(record){
  return {batchId:record.id,pages:(record.pageRestorations??[]).map(entry=>{
   const {versions,...data}=entry;
   const current=versions.find(version=>version.id===entry.currentVersionId);
   const {missing,source,designSize,conversion,layout}=current;
   const {reviewDigest}=adaptationBasis(record,entry,current),latestAdaptation=entry.adaptationConfirmations?.at(-1);
   const confirmedAdaptation=entry.confirmedVersionId===current.id&&latestAdaptation?.reviewDigest===reviewDigest;
   const adaptation={reviewDigest,confirmationId:confirmedAdaptation?latestAdaptation.id:null,
    status:confirmedAdaptation?'confirmed':latestAdaptation?'needs-review':'pending'};
   delete data.adaptationConfirmations;
   delete data.adaptationRules;
   delete data.adaptationDraftPreviews;
   return {...data,name:layout.pageName,status:missing.length?'partial':entry.impacts?.length?'needs-review':
    entry.confirmedVersionId===current.id?'confirmed':'ready',source,designSize,conversion,missing,adaptation,
    textIssues:layout.layers.filter(layer=>layer.restorationText&&
     (layer.restorationText.classification==='uncertain'||layer.restorationText.missingStyle.length))
     .map(layer=>({instanceId:layer.id,name:layer.name,...layer.restorationText})),
    versions:versions.map(versionSummary)};
  })};
 }

 function selectVersion(entry,version){
  if(entry.currentVersionId===version.id)return false;
  if(!entry.versions.some(item=>item.id===version.id))entry.versions.push(version);
  entry.currentVersionId=version.id;
  return true;
 }

 async function save(id,input){
  return workbench.updateWorkflow(id,async record=>{
   const {itemId,projectId,pageId,revision}=input;
   if(!validId(itemId)||!Number.isInteger(revision))throw error('请保存当前还原工程和编辑版本。',400);
   const entry=active(record.pageRestorations??[],itemId);
   if(entry.projectId!==projectId||entry.pageId!==pageId)throw error('此页已切换还原工程，请回工作台核对。');
   const current=entry.versions.find(version=>version.id===entry.currentVersionId);
   const project=await service.save(projectId,undefined,revision);
   return selectVersion(entry,await freeze(record,project,pageId,current));
  }).then(view);
 }

 async function confirm(id,{selected},beforeConfirm){
  if(!Array.isArray(selected)||!selected.length||selected.length>200||
   selected.some(item=>!validId(item?.itemId)||!validId(item?.versionId))||
   new Set(selected.map(item=>item.itemId)).size!==selected.length)
   throw error('请逐页勾选已核对的保存版本。',400);
  return workbench.updateWorkflow(id,async record=>{
   const synchronized=await syncRecord(id,record);
   const entries=selected.map(({itemId,versionId})=>{
    const entry=active(record.pageRestorations??[],itemId);
    const current=entry.versions.find(version=>version.id===entry.currentVersionId);
    if(current.id!==versionId||current.missing.length||entry.impacts?.length)
     throw error(`「${current.layout.pageName}」有新版、缺件或待复核项，请核对后再确认。`);
    return entry;
   });
   const confirmation={id:randomUUID(),confirmedAt:new Date().toISOString(),actor:'user'};
   const adapted=beforeConfirm?await beforeConfirm(record,entries,confirmation):new Set();
   const changed=entries.filter(entry=>entry.currentVersionId!==entry.confirmedVersionId||adapted.has(entry.itemId));
   if(!changed.length)return synchronized;
   for(const entry of changed){
    entry.confirmedVersionId=entry.currentVersionId;
    (entry.confirmations??=[]).push({...confirmation,versionId:entry.confirmedVersionId});
   }
   return true;
  }).then(view);
 }

 async function savedProject({projectId,filePath}){
  if(!filePath&&!validId(projectId)||filePath&&projectId)throw error('请选择一个已保存的本机工程版本。',400);
  const path=filePath?localPath(service,filePath):join(service.directory(projectId),'project.json');
  const bytes=await readSource(service,path,32*1024*1024);
  let project;
  try{project=JSON.parse(bytes);}
  catch{throw error('所选工程版本不是有效的工程 JSON。',400);}
  if(!validId(project.id)||projectId&&project.id!==projectId||!Number.isInteger(project.revision)||!Array.isArray(project.pages)||
   !Array.isArray(project.versions)||!Array.isArray(project.components))throw error('所选文件缺少可核对的工程标识、版本或图层。',400);
  return {project,recordPath:path,sha256:sha(bytes)};
 }

 async function projectPages(id,input){
  await workbench.read(id);
  const {project,recordPath,sha256}=await savedProject(input);
  return {projectId:project.id,name:project.name,revision:project.revision,recordPath,sha256,
   pages:project.pages.map(page=>({id:page.id,name:page.name,...dimensions(page),layerCount:page.instances.length}))};
 }

 async function attach(id,input){
  const {itemId,sourcePageId,sourceProjectId,filePath,sha256}=input;
  if(!validId(itemId)||!validId(sourcePageId)||!(/^[a-f0-9]{64}$/).test(sha256))
   throw error('请选择已核对的工程保存版本与页面。',400);
  return workbench.updateWorkflow(id,async record=>{
   const item=record.items.find(value=>value.id===itemId);
   if(!item)throw error('此页不属于当前批次。',404);
   const {project:original,recordPath,sha256:actual}=await savedProject({projectId:sourceProjectId,filePath});
   if(actual!==sha256)throw error('工程保存版本已有变化，请重新选择。');
   const page=service.pageFor(original,sourcePageId);
   const sourceProject={projectId:original.id,pageId:sourcePageId,revision:original.revision,recordPath,sha256};
   const projectId=stableId(id,itemId,sourceProject);
   const existing=record.pageRestorations?.find(entry=>entry.itemId===itemId);
   if(existing?.projectId===projectId)return false;
   const versionIds=new Set(page.instances.filter(layer=>layer.type==='image').map(layer=>layer.versionId));
   const versions=original.versions.filter(version=>versionIds.has(version.id)),components=original.components.filter(component=>
    versions.some(version=>version.componentId===component.id));
   if(versionIds.size!==versions.length||versions.some(version=>!validId(version.id)))throw error('原分层稿的素材版本待恢复。');
   const assets=new Map();
   for(const version of versions){
    const bytes=await readSource(service,join(dirname(recordPath),'assets',version.id+'.png'),imageLimit,dirname(recordPath));
    if(version.sha256&&version.sha256!==sha(bytes))throw error('原工程素材的摘要已变化。');
    assets.set(version.id,bytes);
   }
   const resumed=await resume.read(id),adopted=resumed.entries.find(entry=>entry.itemId===itemId&&entry.kind==='visual'&&entry.status==='adopted'&&
    resumed.items.find(value=>value.id===itemId)?.stage.basisId===entry.id);
   const originalSource=item.sources[0];
   const source=adopted?{versionId:adopted.id,...adopted.artifact}:{versionId:originalSource.id,path:originalSource.path,...item.version};
   await storedBytes(record,source,await readSource(service,source.path,imageLimit));
   const designSize=dimensions(page),project=await service.createRestorationProject({id:projectId,
    name:`${page.name} · 还原副本`.slice(0,120),page,components,versions,assets,
    origin:{batchId:id,itemId,kind:'saved-project',sourceProject}});
   const version=await freeze(record,project,page.id,{source,designSize,conversion:sourceToCanvas(designSize,source),
    members:[],texts:[],upstreamMissing:[],sourceProject});
   const entry=existing??{itemId,versions:[]};
   entry.projectId=projectId;entry.pageId=page.id;
   delete entry.impacts;delete entry.nextSource;
   selectVersion(entry,version);
   if(!existing)(record.pageRestorations??=[]).push(entry);
   return true;
  }).then(view);
 }

 async function lookup(id,itemId,versionId){
  if(!validId(itemId)||!validId(versionId))throw error('请选择已保存还原版本。',400);
  const record=await workbench.read(id),entry=active(record.pageRestorations??[],itemId);
  const version=entry.versions.find(version=>version.id===versionId);
  if(!version)throw error('未找到此页的保存版本。',404);
  return {record,version};
 }

 async function snapshot(id,itemId,versionId){
  const {version}=await lookup(id,itemId,versionId);
  const {layout,assets,source,...metadata}=version,url=`${baseFor(id)}/${itemId}/versions/${versionId}`;
  return {version:metadata,layout,source:{...source,url:`${url}/source`},assets:assets.map(asset=>({...asset,url:`${url}/assets/${asset.versionId}`}))};
 }

 async function readEditableVersion(id,itemId,versionId){
  const {record,version}=await lookup(id,itemId,versionId);
  return {version,assetBytes:(asset,options)=>storedBytes(record,asset,undefined,options)};
 }

 async function image(id,itemId,versionId,assetId,options){
  const {record,version}=await lookup(id,itemId,versionId);
  const asset=assetId?version.assets.find(asset=>asset.versionId===assetId):version.source;
  if(!asset)throw error('该素材不属于所选还原版本。',404);
  const {mime,width,height,sha256}=asset;
  return {bytes:await storedBytes(record,asset,undefined,options),mime,width,height,filePath:join(rootFor(record),sha256+'.'+extension[mime])};
 }

 async function list(id,itemId,versionId,options){
  const {record,version}=await lookup(id,itemId,versionId);
  if(!version.list)throw error('所选还原版本缺少对应的五列组件清单。',404);
  return listBytes(record,version.list,options);
 }

 const artRevisions=createArtRevisions({service,workbench,storedBytes,savedProject,freeze,selectVersion,stableId,view,baseFor});
 return {read,snapshot,image,list,save,confirm,projectPages,attach,storedBytes,artRevisions,readEditableVersion};
}
