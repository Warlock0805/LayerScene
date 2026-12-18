import {createHash,randomUUID} from 'node:crypto';
import {lstat,open,readdir,realpath,rm,stat} from 'node:fs/promises';
import {basename,extname,isAbsolute,join,normalize,relative,resolve,sep} from 'node:path';
import {currentImageAdoption,imageUploadLimit,imageUploadIssue,canvasPageInputPath,canvasPageSources,canvasRelocatedSource,pageSourceImage} from './page-state.js';
import {decodeImportImage} from './import-image-decode.js';
import {checkedBusinessState} from './batch-image-import.js';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const imageName=/\.(png|jpe?g|webp)$/i;
export const imageLimit=imageUploadLimit;
export const textLimit=1024*1024;
export const validId=value=>typeof value==='string'&&uuid.test(value);

export function localPath(service,value){
 if(typeof value!=='string'||value.length>4096||!isAbsolute(value)||/^[\\/]{2}|[\x00-\x1f]/.test(value)||
  process.platform==='win32'&&!/^[a-z]:[\\/][^:]*$/i.test(value))
  throw service.editError('请提供可读取的本机文件或目录的完整绝对路径');
 return normalize(value);
}

export async function readSource(service,path,limit,sourceRoot){
 let file;
 try{
  const actual=localPath(service,await realpath(path));
  if(sourceRoot){
   const inside=relative(sourceRoot,actual);
   if(!inside||inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside))
    throw service.editError('原文件已移出本次确认的素材目录，请恢复原文件后重试');
  }
  if(!(await stat(actual)).isFile())throw service.editError('请选择可读取的原始文件');
  file=await open(actual,'r');
  const attributes=await file.stat();
  if(!attributes.isFile())throw service.editError('请选择可读取的原始文件');
  if(limit===imageLimit&&attributes.size>limit)throw service.editError(imageUploadIssue);
  if(!attributes.size||attributes.size>limit)throw service.editError('文件为空或超出大小限制');
  const bytes=Buffer.alloc(attributes.size+1);
  let length=0;
  while(length<bytes.length){
   const {bytesRead}=await file.read(bytes,length,bytes.length-length,length);
   if(!bytesRead)break;
   length+=bytesRead;
  }
  if(length!==attributes.size||(await file.stat()).mtimeMs!==attributes.mtimeMs)throw service.editError('读取时文件发生变化，请核对原文件后重试',409);
  return bytes.subarray(0,length);
 }catch(error){
  if(error.status)throw error;
  throw service.editError(`无法读取原文件「${path}」：${error.code??error.message}。核对后可按原请求重试。`,400);
 }finally{await file?.close();}
}

export async function availableSourceBytes(service,path,sourceRoot){
 try{
  const info=await stat(path);
  if(!info.isFile())return {availability:'unreadable'};
  if(info.size>imageLimit)return {availability:'unreadable',error:imageUploadIssue};
  return {bytes:await readSource(service,path,imageLimit,sourceRoot)};
 }catch(error){
  return {availability:['ENOENT','ENOTDIR'].includes(error.code)?'missing':'unreadable'};
 }
}

export async function sourceDirectory(service,value){
 if(!value)throw service.editError('请先核对并确认附件的素材目录');
 const path=localPath(service,value);
 try{
  const actual=localPath(service,await realpath(path));
  if(!(await stat(actual)).isDirectory())throw service.editError('素材目录须是本机已有目录');
  return actual;
 }catch(error){
  if(error.status)throw error;
  throw service.editError(`无法访问素材目录「${path}」：${error.code??error.message}。换目录或修复后按原请求重试。`);
 }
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
   if(files.length>500)throw service.editError('本次范围内有超过 500 张图片，请缩小范围后重试');
  }
 }
 if(!allowEmpty&&!files.length)throw service.editError('本次范围内没有 PNG、JPG/JPEG 或 WebP 图片');
 return {directory,files};
}

export async function saveAttachment(service,directory,name,bytes){
 const extension=extname(name),stem=name.slice(0,-extension.length);
 for(let index=1;index<=1000;index++){
  const path=join(directory,index===1?name:`${stem.slice(0,220)}-${index}${extension}`);
  let file;
  try{file=await open(path,'wx');}
  catch(error){
   if(error.code==='EEXIST'){
    const occupied=await lstat(path).catch(()=>null);
    if(occupied?.isFile()&&occupied.size===bytes.length){
     const existing=await readSource(service,path,imageLimit).catch(()=>null);
     if(existing?.equals(bytes))return path;
    }
    continue;
   }
   throw service.editError(`附件保存失败「${path}」：${error.code??error.message}。换目录或修复后按原请求重试。`);
  }
  try{await file.writeFile(bytes);await file.close();return path;}
  catch(error){
   await file.close().catch(()=>{});await rm(path,{force:true}).catch(()=>{});
   throw service.editError(`附件保存失败「${path}」：${error.code??error.message}。换目录或修复后按原请求重试。`);
  }
 }
 throw service.editError('素材目录中存在过多同名文件，请更换目录后重试',409);
}

export function checkContext(service,projectId,pageId){
 if(projectId!=null&&!validId(projectId)||pageId!=null&&(!validId(pageId)||!projectId))
  throw service.editError('请核对画布上的工程及界面目标');
}

export function canvasRestyleSource(service,project,pageId){
 const selected=currentImageAdoption(project.pages.find(p=>p.id===pageId),false)?.componentSource;
 if(selected?.file&&/^image-version-canvas\/evidence\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(selected.file))
  return {id:selected.versionId,sha256:selected.sha256,width:selected.width,height:selected.height,path:join(service.directory(project.id),selected.file)};
 const image=pageSourceImage(project,pageId);
 if(!image)return null;
 if(image.kind==='asset')return {...image,path:join(service.directory(project.id),'assets',`${image.id}.png`)};
 const reference=project.referencePlanning.references.find(item=>item.id===image.id);
 const batch=project.imageImport?.batches.find(batch=>batch.items.some(item=>item.referenceId===image.id));
 const imported=batch?.items.find(item=>item.referenceId===image.id);
 const relocated=imported&&canvasRelocatedSource(project,batch.id,imported.id);
 return {...image,path:resolve(service.directory(project.id),reference.file),candidateId:reference.source?.candidateId??null,
  originalPath:relocated?relocated.verifiedPath??null:reference.source?.sourceFilePath??imported?.source?.localPath??null,
  originalSha256:imported?.source?.sha256??image.sha256};
}

export async function canvasSourceContext(service,{projectId,pageId,pageName}){
 checkContext(service,projectId,pageId);
 if(pageName!==undefined&&pageName!==null&&(!projectId||pageId||typeof pageName!=='string'||!pageName.trim()||pageName.length>120))
  throw service.editError('请指定工程和完整界面名称。');
 if(!projectId)return {projectId:null,page:null,materialsDirectory:null};
 const project=await service.readCanvasProject(projectId);
 let page=pageId?project.pages.find(item=>item.id===pageId):null;
 if(pageId&&!page)throw service.editError('界面不属于指定工程，或该界面已不存在。',404);
 if(pageName){
  const matches=project.pages.filter(item=>item.name===pageName.trim());
  if(matches.length!==1)throw service.editError(matches.length?'指定工程有多个同名界面，请指定界面标识。':'指定工程中未找到该界面，请核对完整界面名称。',matches.length?409:404);
  page=matches[0];
 }
 const style=project.projectStyles?.overrides?.[pageId]??project.projectStyles?.default;
 const pointer=a=>a&&({nodeId:a.nodeId,versionId:a.versionId,kind:a.kind,sourceVersionId:a.componentSource?.versionId,listId:a.componentSource?.listId});
 const whole=pointer(currentImageAdoption(page,false)),layered=pointer(currentImageAdoption(page,true));
 return {projectId,projectName:project.name,...(style?{projectStyle:{name:style.name,id:style.id,number:style.number,digest:style.digest}}:{}),materialsDirectory:project.canvasMaterialsDirectory??null,
  page:page?{...(whole||layered?{adoptedWhole:whole,adoptedLayered:layered}:{}),id:page.id,name:page.name,width:page.width,height:page.height,businessState:page.businessState??null,
   sourcePath:canvasPageInputPath(project,page.id),sources:canvasPageSources(project,page.id),restyleSource:canvasRestyleSource(service,project,page.id)}:null};
}

export async function rememberCanvasMaterialsDirectory(service,{projectId,pageId,directory}){
 checkContext(service,projectId,pageId);
 if(!projectId)throw service.editError('请先打开要记忆素材目录的工程');
 directory=await sourceDirectory(service,directory);
 return (await service.saveCanvasMaterialsDirectory(projectId,{pageId,directory})).project;
}

export function validateCanvasImageName(service,name){
 if(typeof name!=='string'||!imageName.test(name)||name.length>240||/[<>:"/\\|?*\x00-\x1f]/.test(name)||!name.replace(imageName,'').trim()||
  /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name))throw service.editError('请选择文件名有效的 PNG、JPG/JPEG 或 WebP 图片');
}

export async function imageInput(service,input,sourceRoot){
 const {filePath,sourceKind='file',materialsDirectory}=input;
 if(!['file','attachment'].includes(sourceKind)||sourceKind==='file'&&(materialsDirectory!==undefined||input.fileName!==undefined))throw service.editError('请选择明确的本机原图或已确认保存目录的附件');
 const path=localPath(service,filePath),name=input.fileName??basename(path);
 validateCanvasImageName(service,name);
 const directory=sourceKind==='attachment'?await sourceDirectory(service,materialsDirectory):null;
 const bytes=await readSource(service,path,imageLimit,sourceRoot);
 return {path,name,bytes,directory};
}

export async function importSingleCanvasImage(service,input){
 const {projectId,pageId,createProject,operationId}=input;
 checkContext(service,projectId,pageId);
 if(!validId(operationId)||
  (projectId?createProject===true:createProject!==true))throw service.editError('请核对要导入的工程，或明确确认从空画布建立新工程');
 const businessState=checkedBusinessState(service,input.businessState);
 const {path,name,bytes,directory}=await imageInput(service,input);
 // 首次建工程沿用操作标识，重试可在重启后定位同一份工程。
 const id=projectId??operationId;
 const materialize=directory?()=>saveAttachment(service,directory,name,bytes):undefined;
 return {projectId:id,...await service.importCanvasImage(id,{operationId,name,sourcePath:path,bytes,pageId,businessState,materialsDirectory:directory,materialize},{createProject})};
}

export async function saveCanvasAttachment(service,input){
 const {projectId,pageId}=input;
 checkContext(service,projectId,pageId);
 if(input.sourceKind!=='attachment')throw service.editError('请提供可读取的聊天附件原文件路径及已确认的素材目录');
 const {name,bytes,directory}=await imageInput(service,input);
 await decodeImportImage(service,bytes,extname(name).slice(1).toLowerCase());
 const materialize=()=>saveAttachment(service,directory,name,bytes);
 const filePath=projectId?(await service.saveCanvasMaterialsDirectory(projectId,{pageId,directory,materialize})).filePath:await materialize();
 return {status:'saved',projectId:projectId??null,filePath,materialsDirectory:directory,sha256:createHash('sha256').update(bytes).digest('hex')};
}

export function createCanvasFilePreviews(service){
 const entries=new Map(),byteBudget=64*1024*1024,lifetime=30*60*1000;
 let totalBytes=0;
 const size=entry=>entry.bytes.length+(entry.listBytes?.length??0);
 const deleteEntry=id=>{totalBytes-=size(entries.get(id));entries.delete(id);};
 function store(entry){
  const now=Date.now(),id=randomUUID(),byteSize=size(entry);
  for(const [old,value] of entries)if(value.expiresAt<=now||totalBytes+byteSize>byteBudget||entries.size>=24)deleteEntry(old);
  entries.set(id,{...entry,expiresAt:now+lifetime});
  totalBytes+=byteSize;
  return {status:'preview',previewId:id,filePath:entry.filePath};
 }
 function lookup(id) {
  if(!validId(id))throw service.editError('临时预览标识无效');
  const entry=entries.get(id);
  if(entry&&entry.expiresAt<=Date.now())deleteEntry(id);
  if(!entries.has(id))throw service.editError('临时预览已失效，请在聊天中重新打开原文件',404);
  return entry;
 }
 return {
  async create({filePath},expectedSha256){
   const path=localPath(service,filePath),name=basename(path),isImage=imageName.test(name);
   if(!isImage&&!/\.(txt|md|csv|json)$/i.test(name))throw service.editError('临时预览支持 PNG、JPG/JPEG、WebP 及 UTF-8 的 TXT、Markdown、CSV、JSON 文件');
   const bytes=await readSource(service,path,isImage?imageLimit:textLimit);
   if(expectedSha256&&createHash('sha256').update(bytes).digest('hex')!==expectedSha256)throw service.editError('预览时文件摘要已变化，请重新核对正式文件',409);
   let imageType,text;
   if(isImage)imageType=(await decodeImportImage(service,bytes,extname(name).slice(1).toLowerCase())).mime;
   else try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw service.editError('清单须为 UTF-8 文本，请转换编码后重新预览');}
   return store({name,filePath:path,bytes,imageType,text});
  },
  createObservation({filePath,bytes,mime,source,listPath,listBytes,...list}){
   return {...store({name:source.name,filePath,bytes,imageType:mime,listBytes,source,listPath,list}),listPath};
  },
  state(id){
   const {name,filePath,imageType,text,source,list,listPath}=lookup(id);
   const base=`/api/canvas/preview/${id}`,imageUrl=imageType?`${base}/image`:null;
   if(source)return {name,filePath,componentObservation:{source:{...source,imageUrl},list:{...list,filePath:listPath,downloadUrl:`${base}/list`}}};
   return {name,filePath,imageUrl,text:text??null};
  },
  image(id){
   const {bytes,imageType}=lookup(id);
   if(!imageType)throw service.editError('临时结果是文本清单',404);
   return {bytes,mime:imageType};
  },
  list(id){
   const {listBytes,listPath}=lookup(id);
   if(!listBytes)throw service.editError('这个预览没有组件清单',404);
   return {bytes:listBytes,name:basename(listPath)};
  },
 };
}
