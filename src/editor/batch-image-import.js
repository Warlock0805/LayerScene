import { mkdir, open, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { decodeImportImage } from './import-image-decode.js';
import { latestPageSourceReference, pageSourceImage } from './page-state.js';
import { fitImageSize, imageLayer } from './page-source-layer.js';

const clone=v=>structuredClone(v);
const digest=b=>createHash('sha256').update(b).digest('hex');
const validBase64=value=>typeof value==='string'&&value.length>0&&value.length<=Math.ceil(25*1024*1024/3)*4&&value.length%4===0&&/^[A-Za-z0-9+/]*={0,2}$/.test(value);
const fail=(s,message,status=400)=>{throw s.editError(message,status);};
const batches=s=>s.imageImport?.batches??[];
export function checkedBusinessState(s,value) {
 if(value==null)return null;
 if(typeof value!=='string'||!value.trim()||value.length>120||/[\x00-\x1f]/.test(value))fail(s,'业务状态须为 1 至 120 字的单行文字。');
 return value.trim();
}
function find(s,id,batchId,itemId) {
 const batch=batches(s.current(id)).find(b=>b.id===batchId);if(!batch)fail(s,'未找到图片导入批次',404);
 const item=itemId===undefined?undefined:batch.items.find(i=>i.id===itemId);if(itemId!==undefined&&!item)fail(s,'未找到导入图片',404);
 return {batch,item};
}
function safeSource(value) {
 return typeof value==='string'&&value.length>0&&value.length<=600&&!/[\\:\x00-\x1f]/.test(value)&&!value.split('/').some(p=>!p||p==='.'||p==='..');
}
export function imageImportState(s,id) {return {batches:clone(batches(s.current(id)))};}
export async function startImageImport(s,id,input,{canvas=false}={}) {
 if(input.canvasIntake!==undefined&&!canvas)fail(s,'聊天来源请通过画布批次总览导入',409);
 const p=s.current(id);if(!/^[\w-]{1,100}$/.test(input.operationId??''))fail(s,'需要稳定的批量导入标识');
 const prior=batches(p).find(b=>b.operationId===input.operationId);
 if(prior){if(!isDeepStrictEqual(prior.input,input))fail(s,'该导入标识已有其他内容',409);await s.save(id);return {project:clone(p),batch:clone(prior)};}
 const batch=buildImageImport(s,input);
 (p.imageImport??={batches:[]}).batches.push(batch);p.revision++;
 try{await s.save(id);}catch(error){p.imageImport.batches=p.imageImport.batches.filter(b=>b!==batch);p.revision--;throw error;}
 return {project:clone(p),batch:clone(batch)};
}
export function checkedImportPurpose(s,purpose){
 if(purpose!==undefined&&!['import','restyle'].includes(purpose))fail(s,'请选择导入用途');
 return purpose;
}
function buildImageImport(s,input) {
 checkedImportPurpose(s,input.purpose);
 if(!['files','folder'].includes(input.sourceKind)||!Array.isArray(input.entries)||!input.entries.length||input.entries.length>500)fail(s,'请选择 1 至 500 个文件');
 const placement=input.placement,validSize=size=>[size?.width,size?.height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192);
 if(placement!==undefined){
  if(!['original','fit','custom'].includes(placement?.mode))fail(s,'请选择导入图层的尺寸方式');
  if(placement.canvasSize!==undefined&&!validSize(placement.canvasSize))fail(s,'画布宽高须为 1 至 8192 的整数');
  if(placement.mode==='custom'&&!validSize(placement))fail(s,'图层宽高须为 1 至 8192 的整数');
 }
 const ids=new Set();
 const items=input.entries.map(e=>{
  if(!/^[\w-]{1,100}$/.test(e.id??'')||ids.has(e.id)||typeof e.name!=='string'||!e.name.trim()||e.name.length>240||/[\/\\:\x00-\x1f]/.test(e.name)||!safeSource(e.relativePath)||e.relativePath.split('/').at(-1)!==e.name||!Number.isSafeInteger(e.size)||e.size<0)fail(s,'图片名称、来源或身份无效');
  const businessState=checkedBusinessState(s,e.businessState);
  ids.add(e.id);return {id:e.id,name:e.name,relativePath:e.relativePath,size:e.size,status:'pending',sourceId:randomUUID(),referenceId:randomUUID(),...(businessState?{businessState}:{})};
 });
 return {id:randomUUID(),operationId:input.operationId,input:clone(input),sourceKind:input.sourceKind,createdAt:new Date().toISOString(),items};
}
async function exclusiveFile(file,bytes) {
 let handle;
 try{handle=await open(file,'wx');}
 catch(error){if(error.code!=='EEXIST')throw error;if(!(await readFile(file)).equals(bytes))throw new Error('原文件已存在但内容不符，请保留工程并核对');return false;}
 try{await handle.writeFile(bytes);await handle.close();}
 catch(error){await handle.close().catch(()=>{});await rm(file,{force:true}).catch(()=>{});throw error;}
 return true;
}
export function duplicateImport(project,batch,sha256,businessState=null) {
 const pages=new Map(project.pages.map(page=>[page.id,page]));
 const matches=item=>item.status==='imported'&&item.source?.sha256===sha256&&(item.businessState??null)===businessState;
 const batchResult=(origin,item)=>({batchId:origin.id,itemId:item.id,relativePath:item.relativePath,pageId:item.pageId,
  pageName:pages.get(item.pageId)?.name??item.name.replace(/\.[^.]+$/,'').slice(0,120).trim()});
 const first=batch?.items.find(item=>matches(item)&&pages.has(item.pageId));
 if(first)return batchResult(batch,first);
 for(const page of project.pages){
  if((page.businessState??null)!==businessState)continue;
  const reference=latestPageSourceReference(project,page.id);
  if(reference&&(reference.source?.sha256??reference.sha256)===sha256)return {pageId:page.id,pageName:page.name,referenceId:reference.id,relativePath:reference.name};
  const source=!reference&&pageSourceImage(project,page.id);
  if(source?.kind==='asset'&&source.sha256===sha256)return {pageId:page.id,pageName:page.name,relativePath:source.name};
 }
 for(const origin of batches(project)){
  if(origin===batch)continue;
  const item=origin.items.find(item=>matches(item)&&pages.has(item.pageId));
  if(item)return batchResult(origin,item);
 }
 return null;
}
async function prepareImport(s,p,batch,item,input) {
 if(input.readError!==undefined){
  if(typeof input.readError!=='string'||!input.readError.trim()||input.readError.length>1000)fail(s,'文件读取反馈无效');
  fail(s,input.readError);
 }
 if(!validBase64(input.base64))fail(s,'请选择 25 MB 以内的完整图片');
 return prepareImportBytes(s,p,batch,item,Buffer.from(input.base64,'base64'));
}
async function prepareImportBytes(s,p,batch,{name,businessState},bytes) {
 const sha256=digest(bytes);
 if(bytes.length>25*1024*1024)fail(s,'请选择 25 MB 以内的图片');
 const duplicateOf=duplicateImport(p,batch,sha256,businessState);
 if(duplicateOf)return {sha256,duplicateOf};
 const extension=/\.(png|jpe?g|webp)$/i.exec(name)?.[1]?.toLowerCase();
 if(!extension)fail(s,'支持 PNG、JPG/JPEG、WebP 图片');
 const {png:working,mime,width,height}=await decodeImportImage(s,bytes,extension);
 return {bytes,sha256,extension,working,mime,size:{width,height}};
}
async function appendImportedImage(s,p,batch,item,prepared,changes,localPath) {
 const {bytes,sha256,extension,working,mime,size}=prepared;
 const projectDirectory=s.directory(p.id);
 const sourceFile=`references/${item.sourceId}.${extension}`,workingFile=`references/${item.referenceId}.png`;
 await mkdir(join(projectDirectory,'references'),{recursive:true});
 changes.files=[];
 for(const [file,data] of [[sourceFile,bytes],[workingFile,working]]){
  const path=join(projectDirectory,file);
  if(await exclusiveFile(path,data))changes.files.push(path);
 }
 const source={name:item.name,relativePath:item.relativePath,file:sourceFile,sha256,size:bytes.length,mime,...size,...(localPath?{localPath}:{})};
 const work={file:workingFile,sha256:digest(working),mime:'image/png',sourceSha256:sha256,...size};
 const reference={id:item.referenceId,name:item.name.replace(/\.[^.]+$/,'').slice(0,120),role:'structure',...size,sha256:work.sha256,file:workingFile,path:resolve(projectDirectory,workingFile),source:{batchId:batch.id,itemId:item.id,...clone(source)}};
 const placement=batch.input?.placement,canvas=placement?.canvasSize??size;
 let layer;
 if(placement){
  const layerSize=placement.mode==='custom'?placement:placement.mode==='fit'?fitImageSize(size,canvas):size;
  layer=imageLayer(reference.name,size,reference.sha256,reference.id);
  layer.version.batchImageLayer=true;
  Object.assign(layer.instance,{width:layerSize.width,height:layerSize.height});
  await mkdir(join(projectDirectory,'assets'),{recursive:true});
  const assetFile=join(projectDirectory,layer.version.originalFile);
  if(await exclusiveFile(assetFile,working))changes.files.push(assetFile);
 }
 const page=s.appendPage(p,{name:reference.name,width:canvas.width,height:canvas.height});
 if(item.businessState)page.businessState=item.businessState;
 changes.page=page;
 if(placement?.canvasSize)page.canvasSizeOverride={width:canvas.width,height:canvas.height};
 (p.referencePlanning??={references:[],requests:[],versions:[],approvals:[],draft:null}).references.push(reference);
 changes.reference=reference;
 if(layer){p.components.push(layer.component);p.versions.push(layer.version);page.instances.push(layer.instance);changes.layer=layer;}
 Object.assign(item,{status:'imported',pageId:page.id,source,working:work,importedAt:new Date().toISOString()});
}
async function rollbackImportedImage(p,{page,reference,layer,files=[]}) {
 if(page)p.pages=p.pages.filter(v=>v.id!==page.id);
 if(page&&p.conversationBindings)p.conversationBindings.interfaces=p.conversationBindings.interfaces.filter(v=>!v.pageIds.includes(page.id));
 if(reference&&p.referencePlanning)p.referencePlanning.references=p.referencePlanning.references.filter(v=>v.id!==reference.id);
 if(layer){p.components=p.components.filter(v=>v.id!==layer.component.id);p.versions=p.versions.filter(v=>v.id!==layer.version.id);}
 for(const path of files)await rm(path,{force:true}).catch(()=>{});
}
export async function importCanvasImage(s,p,{operationId,name,sourcePath,bytes,materialsDirectory=null,businessState=null,materialize},save) {
 const sha256=digest(bytes),prior=batches(p).find(b=>b.operationId===operationId),itemId=operationId;
 const canvasSource={name,sourcePath,materialsDirectory,...(businessState?{businessState}:{})};
 const receipt=(batch,item)=>({status:'reused',pageId:item.pageId??item.duplicateOf.pageId,batchId:batch.id,itemId:item.id,
  ...(item.duplicateOf?{duplicateOf:clone(item.duplicateOf)}:{source:clone(item.source)}),filePath:item.filePath??item.source.localPath});
 if(prior){
  const previous=prior.items.find(item=>item.id===itemId);
  if((previous?.source?.sha256??previous?.sha256)!==sha256||!isDeepStrictEqual(prior.input.canvasSource,canvasSource))fail(s,'该导入标识已有其他内容',409);
  const result=receipt(prior,previous);
  if(!p.pages.some(page=>page.id===result.pageId))fail(s,'原界面已移除，请核对工程后重新导入',409);
  return result;
 }
 const prepared=await prepareImportBytes(s,p,null,{name,businessState},bytes),changes={};
 const localPath=materialize?await materialize():sourcePath,previousDirectory=p.canvasMaterialsDirectory;
 const duplicate=prepared.duplicateOf;
 const batch=buildImageImport(s,{operationId,sourceKind:'files',entries:[{id:itemId,name,relativePath:name,size:bytes.length,...(businessState?{businessState}:{})}],placement:{mode:'original'},canvasSource});
 const item=batch.items[0];
 let revisionPublished=false;
 try{
  if(duplicate)Object.assign(item,{status:'skipped-duplicate',sha256,duplicateOf:duplicate,filePath:localPath});
  else await appendImportedImage(s,p,batch,item,prepared,changes,localPath);
  (p.imageImport??={batches:[]}).batches.push(batch);
  if(materialsDirectory)p.canvasMaterialsDirectory=materialsDirectory;
  p.revision++;revisionPublished=true;await save();
 }catch(error){
  await rollbackImportedImage(p,changes);
  if(p.imageImport)p.imageImport.batches=p.imageImport.batches.filter(b=>b!==batch);
  if(previousDirectory)p.canvasMaterialsDirectory=previousDirectory;else delete p.canvasMaterialsDirectory;
  if(revisionPublished)p.revision--;throw error;
 }
 if(duplicate)return receipt(batch,item);
 return {status:'imported',pageId:item.pageId,batchId:batch.id,itemId:item.id,source:clone(item.source),filePath:localPath};
}
export async function uploadImageImportItem(s,id,input) {
 let p=s.current(id),{batch,item}=find(s,id,input.batchId,input.itemId);
 if(batch.input.canvasIntake)fail(s,'请在聊天导入批次总览中重试原项',409);
 if(item.status==='imported'||item.status==='skipped-duplicate'){
  const previousSha=item.status==='imported'?item.source.sha256:item.sha256;
  if(!validBase64(input.base64)||previousSha!==digest(Buffer.from(input.base64,'base64')))fail(s,'该项已处理，请按原文件重传或建立新批次',409);
  return {project:clone(p),batch:clone(batch),item:clone(item)};
 }
 let prepared,preparationError;
 try{prepared=await prepareImport(s,p,batch,item,input);}catch(error){preparationError=error;}
 // 解码时仍可撤销。开始写入前在最新工程重新判断，保存或回滚期间保护页面归属。
 return s.withHistoryBarrier(id,async()=>{
  p=s.current(id);({batch,item}=find(s,id,input.batchId,input.itemId));
  await persistImportItem(s,p,batch,item,()=>{
   if(preparationError)throw preparationError;
   return {prepared};
  });
  return {project:clone(p),batch:clone(batch),item:clone(item)};
 });
}

export async function processCanvasImageImportItem(s,id,batch,entry,load,onWrite){
 const p=s.current(id),item=batch.items.find(item=>item.id===entry.id);
 if(item.status==='imported'||item.status==='skipped-duplicate')return;
 await persistImportItem(s,p,batch,item,async()=>{
  const {bytes,path,materialsDirectory,materialize}=await load();
  const prepared=await prepareImportBytes(s,p,batch,item,bytes);
  onWrite?.();
  return {prepared,materialsDirectory,localPath:materialize?await materialize():path};
 });
}

async function persistImportItem(s,p,batch,item,resolveInput){
 const before=clone(item),changes={},previousDirectory=p.canvasMaterialsDirectory;
 const restoreItem=()=>{for(const key of Object.keys(item))delete item[key];Object.assign(item,before);};
 let revisionPublished=false;
 try{
  const {prepared,localPath,materialsDirectory}=await resolveInput(),{sha256}=prepared;
  const duplicateOf=prepared.duplicateOf??duplicateImport(p,batch,sha256,item.businessState);
  if(duplicateOf)Object.assign(item,{status:'skipped-duplicate',sha256,duplicateOf,...(localPath?{filePath:localPath}:{})});
  else await appendImportedImage(s,p,batch,item,prepared,changes,localPath);
  if(materialsDirectory)p.canvasMaterialsDirectory=materialsDirectory;
  delete item.error;
  p.revision++;revisionPublished=true;await s.save(p.id);
 }catch(error){
  await rollbackImportedImage(p,changes);
  if(revisionPublished)p.revision--;
  if(previousDirectory===undefined)delete p.canvasMaterialsDirectory;else p.canvasMaterialsDirectory=previousDirectory;
  restoreItem();
  Object.assign(item,{status:'failed',error:error.message});
  if(batch.input.canvasIntake)p.revision++;
  try{await s.save(p.id);}catch(saveError){
   throw s.editError(`导入失败，失败记录尚未保存：${saveError.message}；原错误：${error.message}`,500);
  }
 }
}
export async function imageImportSource(s,id,batchId,itemId) {
 const {item}=find(s,id,batchId,itemId);if(item.status!=='imported')fail(s,'图片尚未成功导入',409);
 const source=item.source;if(!/^references\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/.test(source.file))fail(s,'原图路径无效');
 const bytes=await readFile(join(s.directory(id),source.file));if(digest(bytes)!==source.sha256)fail(s,'原图摘要不符，请恢复工程文件',409);
 const extension=source.file.split('.').at(-1),mime=extension==='png'?'image/png':extension==='webp'?'image/webp':'image/jpeg';
 return {bytes,mime};
}
