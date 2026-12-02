import {randomUUID} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {basename,join,relative,sep} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {processCanvasImageImportItem,startImageImport} from './batch-image-import.js';
import {canvasSourceContext,checkContext,imageInput,imageName,localPath,saveAttachment,sourceDirectory,validId,validateCanvasImageName} from './canvas-sources.js';

const maxFiles=500;
const batchFor=(project,operationId)=>project?.imageImport?.batches.find(batch=>batch.operationId===operationId);

function batchTarget(service,{projectId,pageId,operationId}){
 checkContext(service,projectId,pageId);
 if(!validId(operationId))throw service.editError('请提供本次导入的批次标识');
 return projectId??operationId;
}

function requestedScope(service,{projectId,pageId,createProject,attachments,directory,recursive,materialsDirectory}){
 if(typeof createProject!=='boolean'&&createProject!==undefined||(projectId?createProject===true:createProject!==true))
  throw service.editError('请核对要导入的工程，或明确确认从空画布建立新工程');
 const target={projectId:projectId??null,pageId:pageId??null};
 if(directory!==undefined){
  if(attachments!==undefined||materialsDirectory!==undefined||recursive!==undefined&&typeof recursive!=='boolean')
   throw service.editError('请明确本次导入的文件夹与子目录范围');
  return {...target,source:{kind:'folder',directory:localPath(service,directory),recursive:recursive===true}};
 }
 if(!Array.isArray(attachments)||!attachments.length||attachments.length>maxFiles||recursive!==undefined)
  throw service.editError('请选择 1 至 500 个可读取的聊天附件');
 if(!materialsDirectory)throw service.editError('请先核对并确认附件的素材目录');
 const files=attachments.map(attachment=>{
  if(!attachment||Object.keys(attachment).some(key=>!['filePath','fileName'].includes(key)))throw service.editError('请提供真实可读取的聊天附件原件');
  const filePath=localPath(service,attachment.filePath),name=attachment.fileName??basename(filePath);
  validateCanvasImageName(service,name);
  return {filePath,name,relativePath:name};
 });
 return {...target,source:{kind:'attachments',materialsDirectory:localPath(service,materialsDirectory)},files};
}

export async function folderImages(service,path,recursive,{allowEmpty=false}={}){
 const directory=await sourceDirectory(service,path),locations=[directory],files=[];
 for(const location of locations){
  let entries;
  try{entries=await readdir(location,{withFileTypes:true});}
  catch(error){throw service.editError(`无法读取素材目录「${location}」：${error.code??error.message}`);}
  entries.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  for(const entry of entries){
   const filePath=join(location,entry.name);
   if(recursive&&entry.isDirectory())locations.push(filePath);
   if(!entry.isFile()||!imageName.test(entry.name))continue;
   files.push({filePath,name:entry.name,relativePath:relative(directory,filePath).split(sep).join('/')});
   if(files.length>maxFiles)throw service.editError('本次范围内有超过 500 张图片，请缩小范围后重试');
  }
 }
 if(!allowEmpty&&!files.length)throw service.editError('本次范围内没有 PNG、JPG/JPEG 或 WebP 图片');
 return {directory,files};
}

function batchView(operationId,plan,project,batch){
 const pages=new Map(project?.pages.map(page=>[page.id,page]));
 const items=plan.entries.map((entry,index)=>{
  const item=batch?.items[index];
  const status=item?.status==='skipped-duplicate'?'reused':item?.status??'pending';
  const pageId=item?.pageId??item?.duplicateOf?.pageId,page=pages.get(pageId);
  return {...entry,status, ...(item?.error?{error:item.error}:{}),
   ...(pageId?{pageId,pageName:page?.name??item.duplicateOf?.pageName??entry.name,pageAvailable:!!page}:{}),
   ...(item?.filePath||item?.source?.localPath?{filePath:item.filePath??item.source.localPath}:{}),
   ...(item?.source?.sha256||item?.sha256?{sha256:item.source?.sha256??item.sha256}:{})};
 });
 const pageId=pages.get(plan.request.pageId)?.id??items.find(item=>item.pageAvailable)?.pageId??project?.pages[0]?.id??null;
 return {operationId,projectId:project?.id??plan.request.projectId,pageId,
  projectName:project?.name??null,source:plan.source,
  status:batch?(items.some(item=>item.status==='pending')?'pending':'completed'):'preview',
  batchId:batch?.id??null,items};
}

export function createCanvasBatchImages(service){
 const previews=new Map();
 const key=(id,operationId)=>id+'/'+operationId;
 const previewFor=(id,operationId)=>{
  const idKey=key(id,operationId),plan=previews.get(idKey);
  if(plan?.expiresAt>Date.now())return plan;
  previews.delete(idKey);
  throw service.editError('本次图片范围已失效，请从聊天重新核对',404);
 };
 const readProject=async id=>{
  try{return await service.readCanvasProject(id);}
  catch(error){if(error.status!==404)throw error;return null;}
 };
 async function loadEntry(plan,entry,materialsDirectory){
  if(plan.source.kind==='folder'){
   const {path,bytes}=await imageInput(service,{filePath:entry.sourcePath},plan.source.directory);
   return {path,bytes,materialsDirectory:plan.source.directory};
  }
  const {path,bytes,directory,name}=await imageInput(service,{filePath:entry.sourcePath,fileName:entry.name,
   sourceKind:'attachment',materialsDirectory:materialsDirectory??plan.source.materialsDirectory});
  return {path,bytes,materialsDirectory:directory,materialize:()=>saveAttachment(service,directory,name,bytes)};
 }
 return {
  async prepare(input){
   const {projectId,pageId,operationId}=input,id=batchTarget(service,input),request=requestedScope(service,input);
   const project=await readProject(id),batch=batchFor(project,operationId);
   if(projectId)await canvasSourceContext(service,{projectId,pageId});
   const idKey=key(id,operationId),prior=batch?.input.canvasIntake??previews.get(idKey);
   if(prior&&(batch||prior.expiresAt>Date.now())){
    if(!isDeepStrictEqual(prior.request,request))throw service.editError('该导入标识已有其他内容',409);
    return batchView(operationId,prior,project,batch);
   }
   if(batch||project&&!projectId)throw service.editError('原操作标识已对应其他导入，请重新核对',409);
   const {source}=request;
   const {directory,files}=source.kind==='folder'?await folderImages(service,source.directory,source.recursive):{files:request.files};
   const latestProject=await readProject(id),latestBatch=batchFor(latestProject,operationId);
   const latest=latestBatch?.input.canvasIntake??previews.get(idKey);
   if(latest&&(latestBatch||latest.expiresAt>Date.now())){
    if(!isDeepStrictEqual(latest.request,request))throw service.editError('该导入标识已有其他内容',409);
    return batchView(operationId,latest,latestProject,latestBatch);
   }
   if(latestBatch||latestProject&&!projectId)throw service.editError('原操作标识已对应其他导入，请重新核对',409);
   const plan={request,source:directory?{...source,directory}:source,
    entries:files.map(({filePath,...item})=>({id:randomUUID(),sourcePath:filePath,filePath,...item})),
    expiresAt:Date.now()+30*60*1000};
   if(previews.size>=24)previews.delete(previews.keys().next().value);
   previews.set(idKey,plan);
   return batchView(operationId,plan,project);
  },
  async state(input){
   const {operationId}=input,id=batchTarget(service,input),project=await readProject(id),batch=batchFor(project,operationId);
   if(batch?.input.canvasIntake)return batchView(operationId,batch.input.canvasIntake,project,batch);
   return batchView(operationId,previewFor(id,operationId),project);
  },
  async start(input){
   const {projectId,operationId}=input,id=batchTarget(service,input),savedProject=await readProject(id);
   const preview=batchFor(savedProject,operationId)?null:previewFor(id,operationId);
   const projectName=!projectId&&preview&&(basename(preview.source.directory??preview.entries[0].name).replace(imageName,'').trim().slice(0,120)||'图片工程');
   return service.operateCanvasImageBatch(id,projectName,async(project,creating)=>{
    let batch=batchFor(project,operationId);
    if(!batch){
     if(!projectId&&!creating)throw service.editError('原操作标识已对应其他工程，请重新核对',409);
     if(preview.request.pageId)service.pageFor(project,preview.request.pageId);
     const {expiresAt,...plan}=preview;
     const sourceKind=plan.source.kind==='folder'?'folder':'files';
     const entries=plan.entries.map(({id,name,relativePath})=>({id,name,relativePath,size:0}));
     await startImageImport(service,id,{operationId,sourceKind,entries,placement:{mode:'original'},canvasIntake:plan},{canvas:true});
     batch=batchFor(project,operationId);
     previews.delete(key(id,operationId));
    }
    const plan=batch.input.canvasIntake;
    if(!plan)throw service.editError('原操作标识已对应其他导入，请重新核对',409);
    let saveError;
    for(const [index,entry] of plan.entries.entries()){
     if(batch.items[index].status!=='pending')continue;
     try{await processCanvasImageImportItem(service,id,batch,entry,()=>loadEntry(plan,entry));saveError=null;}
     catch(error){saveError=error;}
    }
    if(saveError)throw saveError;
    return batchView(operationId,plan,project,batch);
   });
  },
  async retry(input){
   const {operationId,itemId,materialsDirectory}=input,id=batchTarget(service,input);
   if(!validId(itemId))throw service.editError('请选择需要重试的原批次成员');
   return service.operateCanvasImageBatch(id,null,async project=>{
    const batch=batchFor(project,operationId),plan=batch?.input.canvasIntake,entry=plan?.entries.find(entry=>entry.id===itemId);
    if(!entry)throw service.editError('未找到原批次成员',404);
    if(materialsDirectory!==undefined&&plan.source.kind!=='attachments')throw service.editError('文件夹来源按原文件位置重试');
    await processCanvasImageImportItem(service,id,batch,entry,()=>loadEntry(plan,entry,materialsDirectory));
    return batchView(operationId,plan,project,batch);
   });
  }
 };
}
