import {createHash,randomUUID} from 'node:crypto';
import {basename,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {checkedBusinessState,checkedImportPurpose,duplicateImport,processCanvasImageImportItem,startImageImport} from './batch-image-import.js';
import {canvasSourceContext,checkContext,folderImages,imageInput,imageName,localPath,saveAttachment,sourceDirectory,validId,validateCanvasImageName} from './canvas-sources.js';
import {canvasBatchFolders,canvasFolderScope,checkedMaterialFile,materialPathKey} from './canvas-material-relocation.js';
import {canvasMaterialRelocation,canvasRelocatedSource} from './page-state.js';

const maxFiles=500;
const batchFor=(project,operationId)=>project?.imageImport?.batches.find(batch=>batch.operationId===operationId);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function batchTarget(service,{projectId,pageId,operationId}){
 checkContext(service,projectId,pageId);
 if(!validId(operationId))throw service.editError('请提供本次导入的批次标识');
 return projectId??operationId;
}

function requestedScope(service,{projectId,pageId,createProject,attachments,files,directory,recursive,materialsDirectory,directoryStates,selectedFiles,purpose}){
 if(typeof createProject!=='boolean'&&createProject!==undefined||(projectId?createProject===true:createProject!==true))
  throw service.editError('请核对要导入的工程，或明确确认从空画布建立新工程');
 const intent=checkedImportPurpose(service,purpose);
 const target={projectId:projectId??null,pageId:pageId??null,...(intent?{purpose:intent}:{})};
 if(directory!==undefined){
  if(attachments!==undefined||files!==undefined||materialsDirectory!==undefined||recursive!==undefined&&typeof recursive!=='boolean')
   throw service.editError('请明确本次导入的文件夹与子目录范围');
  const states=directoryStates??[];
  if(!Array.isArray(states)||states.length>maxFiles||states.some(entry=>typeof entry?.relativePath!=='string'||typeof entry.businessState!=='string')||
   new Set(states.map(entry=>entry.relativePath)).size!==states.length)throw service.editError('请为每个目录内文件提供一个已确认的业务状态');
  const labels=states.map(({relativePath,businessState})=>({relativePath,businessState:checkedBusinessState(service,businessState)}));
  let selection;
  if(selectedFiles!==undefined){
   if(!projectId||labels.length||!Array.isArray(selectedFiles)||!selectedFiles.length||selectedFiles.length>maxFiles||
    selectedFiles.some(file=>typeof file?.relativePath!=='string'||typeof file.sha256!=='string'||!/^[a-f0-9]{64}$/.test(file.sha256))||
    new Set(selectedFiles.map(file=>materialPathKey(file.relativePath))).size!==selectedFiles.length)
    throw service.editError('请选择要纳入原工程的目录图片及核对时的文件摘要');
   selection=selectedFiles.map(({relativePath,sha256,businessState})=>({relativePath,sha256,businessState:checkedBusinessState(service,businessState)}));
  }
  return {...target,source:{kind:'folder',directory:localPath(service,directory),recursive:recursive===true},
   ...(labels.length?{directoryStates:labels}:{}),...(selection?{selectedFiles:selection}:{})};
 }
 const localFiles=files??[],attachedFiles=attachments??[];
 if(!Array.isArray(localFiles)||!Array.isArray(attachedFiles)||!(localFiles.length+attachedFiles.length)||localFiles.length+attachedFiles.length>maxFiles||recursive!==undefined||directoryStates!==undefined||selectedFiles!==undefined)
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

function batchView(operationId,plan,project,batch,{pending=[],differences=new Map(),scopeError,relocation,scopeRecursive}={}){
 const pages=new Map(project?.pages.map(page=>[page.id,page]));
 const planned=new Map();
 const items=plan.entries.map((entry,index)=>{
  const item=batch?.items[index];
  const status=item?.status==='skipped-duplicate'?'reused':item?.status??'pending';
  const pageId=item?.pageId??item?.duplicateOf?.pageId,page=pages.get(pageId);
  let proposed;
  if(!batch&&entry.sha256&&!entry.decodeIssue){
   const identity=JSON.stringify([entry.sha256,entry.businessState??null]);
   const existing=project&&duplicateImport(project,null,entry.sha256,entry.businessState);
   if(existing)proposed={kind:'reuse',pageId:existing.pageId,pageName:existing.pageName};
   else if(planned.has(identity))proposed={kind:'reuse-in-batch',name:planned.get(identity)};
   else{planned.set(identity,entry.relativePath);proposed={kind:'create'};}
  }
  const moved=batch&&relocation&&canvasRelocatedSource(project,batch.id,entry.id);
  return {...entry,status,...(proposed?{proposed}:{}), ...(item?.error?{error:item.error}:!batch&&entry.decodeIssue?{error:entry.decodeIssue}:{}),
   ...(pageId?{pageId,pageName:page?.name??item.duplicateOf?.pageName??entry.name,pageAvailable:!!page}:{}),
   ...(item?.filePath||item?.source?.localPath?{filePath:item.filePath??item.source.localPath}:{}),
   ...(item?.source?.sha256||item?.sha256?{sha256:item.source?.sha256??item.sha256}:{}),
   ...(moved?{filePath:moved.verifiedPath??null,originalSourcePath:entry.sourcePath,
    candidatePath:moved.candidatePath,availability:moved.availability}:{}),...differences.get(entry.relativePath)};
 });
 const pageId=pages.get(plan.request.pageId)?.id??items.find(item=>item.pageAvailable)?.pageId??project?.pages[0]?.id??null;
 const purpose=plan.purpose??plan.request.purpose;
 return {operationId,projectId:project?.id??plan.request.projectId,pageId,
  projectName:project?.name??null,source:relocation?{...plan.source,directory:relocation.directory}:plan.source,
  status:batch?(items.some(item=>item.status==='pending')?'pending':'completed'):'preview',
  batchId:batch?.id??null,items,pending,...(purpose?{purpose}:{}),...(scopeError?{scopeError}:{}),
  ...(!batch&&plan.source.kind==='folder'&&!plan.request.selectedFiles?{canChangeRecursion:true}:{}),
  ...(batch?{folders:canvasBatchFolders(project)}:{}),...(relocation?{relocationId:relocation.id}:{}),
  ...(scopeRecursive!==undefined?{scopeRecursive}:{})};
}

export function createCanvasBatchImages(service){
 const previews=new Map(),progressByBatch=new Map();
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
 async function directoryUpdates(plan,project,batch){
  if(plan.source.kind!=='folder')return {};
  const relocation=batch&&canvasMaterialRelocation(project,batch.id),root=relocation?.directory??plan.source.directory;
  try{
   const group=batch?canvasFolderScope(project,root):[],recursive=plan.source.recursive||group.some(batch=>batch.input.canvasIntake.source.recursive);
   const {directory,files}=await folderImages(service,root,recursive,{allowEmpty:true});
   if(relative(root,directory))throw service.editError('素材目录位置已变化，请重新定位素材目录。',409);
   const registered=new Map(plan.entries.map(entry=>[materialPathKey(entry.relativePath),entry]));
   const groupPaths=new Set(group.flatMap(batch=>batch.input.canvasIntake.entries.map(entry=>materialPathKey(entry.relativePath))));
   const pending=[],differences=new Map();
   for(const file of files){
    const key=materialPathKey(file.relativePath),entry=registered.get(key);
    if(!entry&&groupPaths.has(key))continue;
    const current=await checkedMaterialFile(service,file.filePath,directory);
    registered.delete(key);
    if(!entry){pending.push({...file,...current});continue;}
    const moved=batch&&relocation&&canvasRelocatedSource(project,batch.id,entry.id);
    const sha256=moved?.sha256??entry.sha256;
    const availability=current.availability??(moved&&!sha256?'unverified':sha256&&current.sha256!==sha256?'changed':'available');
    differences.set(entry.relativePath,{availability,...(availability==='changed'?{currentSha256:current.sha256}:{}),
     ...(moved?{filePath:availability==='available'?file.filePath:null,candidatePath:file.filePath}:{})});
   }
   for(const entry of registered.values())differences.set(entry.relativePath,{availability:'missing',...(relocation?{filePath:null}:{})});
   return {pending,differences,relocation,scopeRecursive:recursive};
  }catch(error){
   const differences=new Map(relocation?plan.entries.map(entry=>[entry.relativePath,{availability:'unreadable',filePath:null}]):[]);
   return {scopeError:error.message,relocation,differences};
  }
 }
 async function view(operationId,plan,project,batch){
  return batchView(operationId,plan,project,batch,await directoryUpdates(plan,project,batch));
 }
 async function readEntry(plan,entry,materialsDirectory,moved,relocation){
  if(plan.source.kind==='folder'){
   const directory=relocation?.directory??plan.source.directory;
   if(moved&&!moved.sha256)throw service.editError('原文件缺少可核对摘要，请核对后作为新图片导入',409);
   if(relocation&&relative(directory,await sourceDirectory(service,directory)))throw service.editError('素材目录位置已变化，请重新定位',409);
   const {path,bytes}=await imageInput(service,{filePath:moved?.candidatePath??entry.sourcePath},directory);
   return {path,bytes,materialsDirectory:relocation||plan.request.selectedFiles?undefined:directory};
  }
  if(plan.source.kind!=='attachments'&&!entry.attachment)return imageInput(service,{filePath:entry.sourcePath});
  const {path,bytes,directory,name}=await imageInput(service,{filePath:entry.sourcePath,fileName:entry.name,
   sourceKind:'attachment',materialsDirectory:materialsDirectory??plan.source.materialsDirectory});
  return {path,bytes,materialsDirectory:directory,materialize:()=>saveAttachment(service,directory,name,bytes)};
 }
 async function loadEntry(plan,entry,project,batch,materialsDirectory){
  const relocation=canvasMaterialRelocation(project,batch.id),moved=canvasRelocatedSource(project,batch.id,entry.id);
  const input=await readEntry(plan,entry,materialsDirectory,moved,relocation);
  const sha256=moved?.sha256??entry.sha256;
  if(sha256&&digest(input.bytes)!==sha256)throw service.editError('原文件与确认时的摘要不同，请恢复该图版或重新核对导入范围。',409);
  return input;
 }
 function selectedEntries(entries,itemIds){
  if(itemIds===undefined)return entries;
  if(!Array.isArray(itemIds)||!itemIds.length||new Set(itemIds).size!==itemIds.length||
   itemIds.some(itemId=>!entries.some(entry=>entry.id===itemId)))throw service.editError('请选择已核对的导入文件',409);
  return entries.filter(entry=>itemIds.includes(entry.id));
 }
 async function processEntries(id,operationId,plan,project,batch,entries,materialsDirectory){
  const progress={phase:'reading',total:entries.length,done:0};
  const progressKey=key(id,operationId);
  progressByBatch.set(progressKey,progress);
  let saveError;
  try{
   for(const entry of entries){
    Object.assign(progress,{phase:'reading',file:entry.relativePath});
    try{
     await processCanvasImageImportItem(service,id,batch,entry,()=>loadEntry(plan,entry,project,batch,materialsDirectory),()=>{progress.phase='writing';});
     saveError=null;
    }catch(error){saveError=error;}
    progress.done++;
   }
   if(saveError)throw saveError;
  }finally{progressByBatch.delete(progressKey);}
 }
 return {
  progress(input){return {progress:progressByBatch.get(key(batchTarget(service,input),input.operationId))??null};},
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
   const selected=request.selectedFiles&&new Map(request.selectedFiles.map(file=>[materialPathKey(file.relativePath),file]));
   if(selected){
    const group=canvasFolderScope(project,directory);
    if(!group.length)throw service.editError('请从工程原素材目录的待纳入列表选择图片',409);
    if(group.some(batch=>batch.input.canvasIntake.entries.some(entry=>selected.has(materialPathKey(entry.relativePath)))))
     throw service.editError('所选图片已在原范围，请刷新后选择待纳入图片',409);
   }
   const entries=[];
   for(const {filePath,...file} of files){
    const chosen=selected?.get(materialPathKey(file.relativePath));
    if(selected&&!chosen)continue;
    const businessState=chosen?.businessState??labels.get(file.relativePath)??file.businessState;
    const observed=await checkedMaterialFile(service,filePath,directory,{preview:true});
    if(chosen&&chosen.sha256!==observed.sha256)throw service.editError('所选文件版本已变化，请刷新待纳入图片后重新核对',409);
    entries.push({id:randomUUID(),sourcePath:filePath,filePath,...file,...(businessState?{businessState}:{}),...observed});
   }
   if(selected&&entries.length!==selected.size)throw service.editError('所选文件已移出原范围，请刷新后重新核对',409);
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
   const {projectId,operationId,itemIds,retryFailed,materialsDirectory}=input,id=batchTarget(service,input),savedProject=await readProject(id);
   const purpose=checkedImportPurpose(service,input.purpose);
   if(retryFailed!==undefined&&typeof retryFailed!=='boolean')throw service.editError('请核对需要重试的失败项');
   const preview=batchFor(savedProject,operationId)?null:previewFor(id,operationId);
   const projectName=!projectId&&preview&&(basename(preview.source.directory??preview.entries[0].name).replace(imageName,'').trim().slice(0,120)||'图片工程');
   const result=await service.operateCanvasImageBatch(id,projectName,async(project,creating)=>{
    let batch=batchFor(project,operationId);
    if(!batch){
     if(!projectId&&!creating)throw service.editError('原操作标识已对应其他工程，请重新核对',409);
     if(preview.request.pageId)service.pageFor(project,preview.request.pageId);
     if(preview.request.selectedFiles){
      const group=canvasFolderScope(project,preview.source.directory),selected=new Set(preview.entries.map(entry=>materialPathKey(entry.relativePath)));
      if(!group.length||group.some(batch=>batch.input.canvasIntake.entries.some(entry=>selected.has(materialPathKey(entry.relativePath)))))
       throw service.editError('素材目录或已登记的范围已变化，请刷新后重新选择待纳入图片',409);
     }
     if(retryFailed)throw service.editError('请先导入已核对的素材范围',409);
     const {expiresAt,...plan}=preview;
     if(purpose&&plan.request.purpose&&purpose!==plan.request.purpose)throw service.editError('导入用途已确认',409);
     plan.entries=selectedEntries(plan.entries,itemIds);
     plan.purpose=plan.request.purpose??purpose??'import';
     const sourceKind=plan.source.kind==='folder'?'folder':'files';
     const entries=plan.entries.map(({id,name,relativePath,businessState})=>({id,name,relativePath,size:0,...(businessState?{businessState}:{})}));
     await startImageImport(service,id,{operationId,sourceKind,entries,placement:{mode:'original'},canvasIntake:plan,purpose:plan.purpose},{canvas:true});
     batch=batchFor(project,operationId);
     previews.delete(key(id,operationId));
    }
    const plan=batch.input.canvasIntake;
    if(!plan)throw service.editError('原操作标识已对应其他导入，请重新核对',409);
    if(purpose&&purpose!==(plan.purpose??plan.request.purpose??'import')||selectedEntries(plan.entries,itemIds).length!==plan.entries.length)
     throw service.editError('导入范围或用途已确认，请沿原批次接续',409);
    const entries=plan.entries.filter((entry,index)=>batch.items[index].status==='pending'||retryFailed&&batch.items[index].status==='failed');
    if(materialsDirectory!==undefined&&entries.some(entry=>plan.source.kind!=='attachments'&&!entry.attachment))
     throw service.editError('本机原图按原文件位置重试');
    await processEntries(id,operationId,plan,project,batch,entries,materialsDirectory);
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
    await processEntries(id,operationId,plan,project,batch,[entry],materialsDirectory);
    return {plan,project,batch};
   });
   return view(operationId,result.plan,result.project,result.batch);
  }
 };
}
