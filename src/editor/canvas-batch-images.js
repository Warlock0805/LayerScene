import {createHash,randomUUID} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {basename,join,relative,sep} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {checkedBusinessState,duplicateImport,processCanvasImageImportItem,startImageImport} from './batch-image-import.js';
import {availableSourceBytes,canvasSourceContext,checkContext,imageInput,imageName,localPath,saveAttachment,sourceDirectory,validId,validateCanvasImageName} from './canvas-sources.js';

const maxFiles=500;
const batchFor=(project,operationId)=>project?.imageImport?.batches.find(batch=>batch.operationId===operationId);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function batchTarget(service,{projectId,pageId,operationId}){
 checkContext(service,projectId,pageId);
 if(!validId(operationId))throw service.editError('请提供本次导入的批次标识');
 return projectId??operationId;
}

function requestedScope(service,{projectId,pageId,createProject,attachments,files,directory,recursive,materialsDirectory,directoryStates}){
 if(typeof createProject!=='boolean'&&createProject!==undefined||(projectId?createProject===true:createProject!==true))
  throw service.editError('请核对要导入的工程，或明确确认从空画布建立新工程');
 const target={projectId:projectId??null,pageId:pageId??null};
 if(directory!==undefined){
  if(attachments!==undefined||files!==undefined||materialsDirectory!==undefined||recursive!==undefined&&typeof recursive!=='boolean')
   throw service.editError('请明确本次导入的文件夹与子目录范围');
  const states=directoryStates??[];
  if(!Array.isArray(states)||states.length>maxFiles||states.some(entry=>typeof entry?.relativePath!=='string'||typeof entry.businessState!=='string')||
   new Set(states.map(entry=>entry.relativePath)).size!==states.length)throw service.editError('请为每个目录内文件提供一个已确认的业务状态');
  const labels=states.map(({relativePath,businessState})=>({relativePath,businessState:checkedBusinessState(service,businessState)}));
  return {...target,source:{kind:'folder',directory:localPath(service,directory),recursive:recursive===true},...(labels.length?{directoryStates:labels}:{})};
 }
 const localFiles=files??[],attachedFiles=attachments??[];
 if(!Array.isArray(localFiles)||!Array.isArray(attachedFiles)||!(localFiles.length+attachedFiles.length)||localFiles.length+attachedFiles.length>maxFiles||recursive!==undefined||directoryStates!==undefined)
  throw service.editError('请选择 1 至 500 个可读取的本机原图或聊天附件');
 if(attachedFiles.length&&!materialsDirectory)throw service.editError('请先核对并确认附件的素材目录');
 if(!attachedFiles.length&&materialsDirectory!==undefined)throw service.editError('素材保存目录用于本次确认的聊天附件。');
 const member=(file,attachment)=>{
  if(!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).some(key=>!['filePath','businessState'].includes(key)&&!(attachment&&key==='fileName')))
   throw service.editError('请提供真实可读取的本机原图或聊天附件原件');
  const filePath=localPath(service,file.filePath),name=file.fileName??basename(filePath);
  validateCanvasImageName(service,name);
  const businessState=checkedBusinessState(service,file.businessState);
  return {filePath,name,relativePath:name,...(businessState?{businessState}:{}),...(attachment&&localFiles.length?{attachment:true}:{})};
 };
 const source=attachedFiles.length?{kind:localFiles.length?'mixed':'attachments',materialsDirectory:localPath(service,materialsDirectory)}:{kind:'files'};
 return {...target,source,files:[...localFiles.map(file=>member(file,false)),...attachedFiles.map(file=>member(file,true))]};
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

function batchView(operationId,plan,project,batch,{pending=[],differences=new Map(),scopeError}={}){
 const pages=new Map(project?.pages.map(page=>[page.id,page]));
 const planned=new Map();
 const items=plan.entries.map((entry,index)=>{
  const item=batch?.items[index];
  const status=item?.status==='skipped-duplicate'?'reused':item?.status??'pending';
  const pageId=item?.pageId??item?.duplicateOf?.pageId,page=pages.get(pageId);
  let proposed;
  if(!batch&&entry.sha256){
   const identity=JSON.stringify([entry.sha256,entry.businessState??null]);
   const existing=project&&duplicateImport(project,null,entry.sha256,entry.businessState);
   if(existing)proposed={kind:'reuse',pageId:existing.pageId,pageName:existing.pageName};
   else if(planned.has(identity))proposed={kind:'reuse-in-batch',name:planned.get(identity)};
   else{planned.set(identity,entry.relativePath);proposed={kind:'create'};}
  }
  return {...entry,status,...(proposed?{proposed}:{}),...differences.get(entry.relativePath), ...(item?.error?{error:item.error}:{}),
   ...(pageId?{pageId,pageName:page?.name??item.duplicateOf?.pageName??entry.name,pageAvailable:!!page}:{}),
   ...(item?.filePath||item?.source?.localPath?{filePath:item.filePath??item.source.localPath}:{}),
   ...(item?.source?.sha256||item?.sha256?{sha256:item.source?.sha256??item.sha256}:{})};
 });
 const pageId=pages.get(plan.request.pageId)?.id??items.find(item=>item.pageAvailable)?.pageId??project?.pages[0]?.id??null;
 return {operationId,projectId:project?.id??plan.request.projectId,pageId,
  projectName:project?.name??null,source:plan.source,
  status:batch?(items.some(item=>item.status==='pending')?'pending':'completed'):'preview',
  batchId:batch?.id??null,items,pending,...(scopeError?{scopeError}:{})};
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
 async function checkedFile(filePath,sourceRoot){
  const {bytes,availability}=await availableSourceBytes(service,filePath,sourceRoot);
  return bytes?{sha256:digest(bytes)}:{availability};
 }
 async function directoryUpdates(plan){
  if(plan.source.kind!=='folder')return {};
  try{
   const {directory,files}=await folderImages(service,plan.source.directory,plan.source.recursive,{allowEmpty:true});
   if(relative(plan.source.directory,directory))throw service.editError('素材目录位置已变化，请恢复原目录后核对范围。',409);
   const registered=new Map(plan.entries.map(entry=>[entry.relativePath,entry]));
   const pending=[],differences=new Map();
   for(const file of files){
    const entry=registered.get(file.relativePath),current=await checkedFile(file.filePath,directory);
    registered.delete(file.relativePath);
    if(!entry)pending.push({...file,...current});
    else if(current.availability)differences.set(file.relativePath,current);
    else if(entry.sha256&&current.sha256!==entry.sha256)differences.set(file.relativePath,{availability:'changed',currentSha256:current.sha256});
    else differences.set(file.relativePath,{availability:'available'});
   }
   for(const path of registered.keys())differences.set(path,{availability:'missing'});
   return {pending,differences};
  }catch(error){return {scopeError:error.message};}
 }
 async function view(operationId,plan,project,batch){
  return batchView(operationId,plan,project,batch,await directoryUpdates(plan));
 }
 async function readEntry(plan,entry,materialsDirectory){
  if(plan.source.kind==='folder'){
   const {path,bytes}=await imageInput(service,{filePath:entry.sourcePath},plan.source.directory);
   return {path,bytes,materialsDirectory:plan.source.directory};
  }
  if(plan.source.kind!=='attachments'&&!entry.attachment)return imageInput(service,{filePath:entry.sourcePath});
  const {path,bytes,directory,name}=await imageInput(service,{filePath:entry.sourcePath,fileName:entry.name,
   sourceKind:'attachment',materialsDirectory:materialsDirectory??plan.source.materialsDirectory});
  return {path,bytes,materialsDirectory:directory,materialize:()=>saveAttachment(service,directory,name,bytes)};
 }
 async function loadEntry(plan,entry,materialsDirectory){
  const input=await readEntry(plan,entry,materialsDirectory);
  if(entry.sha256&&digest(input.bytes)!==entry.sha256)throw service.editError('原文件与确认时的摘要不同，请恢复该图版或重新核对导入范围。',409);
  return input;
 }
 return {
  async prepare(input){
   const {projectId,pageId,operationId}=input,id=batchTarget(service,input),request=requestedScope(service,input);
   const project=await readProject(id),batch=batchFor(project,operationId);
   if(projectId)await canvasSourceContext(service,{projectId,pageId});
   const idKey=key(id,operationId),prior=batch?.input.canvasIntake??previews.get(idKey);
   if(prior&&(batch||prior.expiresAt>Date.now())){
    if(!isDeepStrictEqual(prior.request,request))throw service.editError('该导入标识已有其他内容',409);
    return view(operationId,prior,project,batch);
   }
   if(batch||project&&!projectId)throw service.editError('原操作标识已对应其他导入，请重新核对',409);
   const {source}=request;
   const {directory,files}=source.kind==='folder'?await folderImages(service,source.directory,source.recursive):{files:request.files};
   const labels=new Map(request.directoryStates?.map(({relativePath,businessState})=>[relativePath,businessState]));
   if([...labels.keys()].some(path=>!files.some(file=>file.relativePath===path)))throw service.editError('请核对业务状态对应的目录内文件和已选子目录范围');
   const entries=[];
   for(const {filePath,...file} of files){
    const businessState=labels.get(file.relativePath)??file.businessState;
    entries.push({id:randomUUID(),sourcePath:filePath,filePath,...file,...(businessState?{businessState}:{}),...await checkedFile(filePath,directory)});
   }
   const latestProject=await readProject(id),latestBatch=batchFor(latestProject,operationId);
   const latest=latestBatch?.input.canvasIntake??previews.get(idKey);
   if(latest&&(latestBatch||latest.expiresAt>Date.now())){
    if(!isDeepStrictEqual(latest.request,request))throw service.editError('该导入标识已有其他内容',409);
    return view(operationId,latest,latestProject,latestBatch);
   }
   if(latestBatch||latestProject&&!projectId)throw service.editError('原操作标识已对应其他导入，请重新核对',409);
   const plan={request,source:directory?{...source,directory}:source,entries,
    expiresAt:Date.now()+30*60*1000};
   if(previews.size>=24)previews.delete(previews.keys().next().value);
   previews.set(idKey,plan);
   return batchView(operationId,plan,project);
  },
  async state(input){
   const {operationId}=input,id=batchTarget(service,input),project=await readProject(id),batch=batchFor(project,operationId);
   if(batch?.input.canvasIntake)return view(operationId,batch.input.canvasIntake,project,batch);
   return view(operationId,previewFor(id,operationId),project);
  },
  async start(input){
   const {projectId,operationId}=input,id=batchTarget(service,input),savedProject=await readProject(id);
   const preview=batchFor(savedProject,operationId)?null:previewFor(id,operationId);
   const projectName=!projectId&&preview&&(basename(preview.source.directory??preview.entries[0].name).replace(imageName,'').trim().slice(0,120)||'图片工程');
   const result=await service.operateCanvasImageBatch(id,projectName,async(project,creating)=>{
    let batch=batchFor(project,operationId);
    if(!batch){
     if(!projectId&&!creating)throw service.editError('原操作标识已对应其他工程，请重新核对',409);
     if(preview.request.pageId)service.pageFor(project,preview.request.pageId);
     const {expiresAt,...plan}=preview;
     const sourceKind=plan.source.kind==='folder'?'folder':'files';
     const entries=plan.entries.map(({id,name,relativePath,businessState})=>({id,name,relativePath,size:0,...(businessState?{businessState}:{})}));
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
    return {plan,project,batch};
   });
   return view(operationId,result.plan,result.project,result.batch);
  },
  async retry(input){
   const {operationId,itemId,materialsDirectory}=input,id=batchTarget(service,input);
   if(!validId(itemId))throw service.editError('请选择需要重试的原批次成员');
   const result=await service.operateCanvasImageBatch(id,null,async project=>{
    const batch=batchFor(project,operationId),plan=batch?.input.canvasIntake,entry=plan?.entries.find(entry=>entry.id===itemId);
    if(!entry)throw service.editError('未找到原批次成员',404);
    if(materialsDirectory!==undefined&&plan.source.kind!=='attachments'&&!entry.attachment)throw service.editError('本机原图按原文件位置重试');
    await processCanvasImageImportItem(service,id,batch,entry,()=>loadEntry(plan,entry,materialsDirectory));
    return {plan,project,batch};
   });
   return view(operationId,result.plan,result.project,result.batch);
  }
 };
}
