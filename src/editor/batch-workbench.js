import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,readFile,readdir,rename,rm,stat,writeFile} from 'node:fs/promises';
import {basename,dirname,extname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageInput,imageLimit,localPath,readSource,saveAttachment,sourceDirectory,validId,validateCanvasImageName} from './canvas-sources.js';
import {decodeImportImage} from './import-image-decode.js';
import {folderImages} from './canvas-batch-images.js';

const recordDirectory='.layerscene-batches';
const maxFiles=500;
const summary=({id,name,workingDirectory,updatedAt})=>({id,name,workingDirectory,updatedAt});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const validDigest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const pathKey=path=>process.platform==='win32'?path.toLowerCase():path;

async function readJson(path){
 try{
  if(!(await lstat(path)).isFile())throw new Error('记录须为普通文件');
  return JSON.parse(await readFile(path,'utf8'));
 }
 catch(error){if(error.code!=='ENOENT')throw error;return null;}
}

async function atomicJson(path,value){
 const temporary=`${path}.${randomUUID()}.tmp`;
 try{
  await writeFile(temporary,JSON.stringify(value,null,2),{flag:'wx',mode:0o600});
  await rename(temporary,path);
 }finally{await rm(temporary,{force:true}).catch(()=>{});}
}

function normalizeLegacyImageMetadata(record){
 const dropDecodedPng=image=>{
  if(image?.png?.type==='Buffer'&&Array.isArray(image.png.data))delete image.png;
 };
 const resume=record.resume;
 for(const entry of [...resume?.entries??[],resume?.pendingListRevision?.entry]){
  dropDecodedPng(entry?.artifact);
  dropDecodedPng(entry?.basis);
 }
 for(const page of record.pageRestorations??[]){
  dropDecodedPng(page.nextSource);
  for(const version of page.versions??[])dropDecodedPng(version.source);
  for(const confirmation of page.adaptationConfirmations??[])dropDecodedPng(confirmation.source);
 }
}

export function createBatchWorkbench(service,registry){
 const active=new Map();
 const error=(message,status)=>service.editError(message,status);
 const indexPath=id=>join(registry,`${id}.json`);

 function checkedState(value){
  if(value===undefined||value===null)return null;
  if(typeof value!=='string'||!value.trim()||value.length>120||/[\x00-\x1f]/.test(value))throw error('业务状态须为 1 至 120 字的单行文字。');
  return value.trim();
 }

 function fileInput(file,sourceKind='file'){
  if(!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).some(key=>
   !['filePath','businessState'].includes(key)&&(sourceKind!=='attachment'||key!=='fileName')))
   throw error('请选择明确的本机原图或可读取的聊天附件，以及对应的业务状态。');
  if(file.fileName!==undefined)validateCanvasImageName(service,file.fileName);
  return {filePath:localPath(service,file.filePath),sourceKind,businessState:checkedState(file.businessState),
   ...(file.fileName!==undefined?{fileName:file.fileName}:{})};
 }

 function requestFrom(input){
  const {files=[],attachments=[],workingDirectory,materialsDirectory,directory,recursive,directoryStates=[]}=input;
  const directoryInput=directory!==undefined;
  if(!Array.isArray(files)||!Array.isArray(attachments)||!Array.isArray(directoryStates)||
   directoryInput&&(input.files!==undefined||input.attachments!==undefined||materialsDirectory!==undefined||recursive!==undefined&&typeof recursive!=='boolean')||
   !directoryInput&&(input.directoryStates!==undefined||recursive!==undefined||!(files.length+attachments.length))||
   files.length+attachments.length>maxFiles||directoryStates.length>maxFiles)
   throw error('请选择本机图片、可读取的聊天附件或一个明确的素材目录。');
  if(attachments.length&&!materialsDirectory)throw error('请先核对并确认聊天附件的素材目录。');
  if(!attachments.length&&materialsDirectory!==undefined)throw error('素材保存目录用于本次确认的聊天附件。');
  return {files:[...files.map(file=>fileInput(file)),...attachments.map(file=>fileInput(file,'attachment'))],
   directory:directoryInput?localPath(service,directory):null,recursive:recursive===true,
   directoryStates:directoryStates.map(entry=>{
    if(typeof entry?.relativePath!=='string'||typeof entry.businessState!=='string')throw error('请提供目录内素材的相对路径及已确认业务状态。');
    return {relativePath:entry.relativePath,businessState:checkedState(entry.businessState)};
   }),materialsDirectory:attachments.length?localPath(service,materialsDirectory):null,
   workingDirectory:workingDirectory===undefined?null:localPath(service,workingDirectory)};
 }

 async function materialize(items,files,{materialsDirectory,sourceRoot}={}){
  const work=new Map(items.map(item=>[JSON.stringify([item.version.sha256,item.businessState]),item]));
  for(const file of files){
   const {path:originalPath,name,bytes,directory}=await imageInput(service,
    file.sourceKind==='attachment'?{...file,materialsDirectory}:file,sourceRoot);
   const sha256=digest(bytes),businessState=file.businessState;
   if(file.sha256&&file.sha256!==sha256)throw error(`「${name}」的文件版本已变化，请刷新后重新选择。`,409);
   const key=JSON.stringify([sha256,businessState]);
   let item=work.get(key);
   if(!item){
    const {mime,width,height}=await decodeImportImage(service,bytes,extname(name).slice(1).toLowerCase());
    item={id:randomUUID(),name,businessState,version:{sha256,byteLength:bytes.length,mime,width,height},sources:[]};
    work.set(key,item);
    items.push(item);
   }
   const path=directory?await saveAttachment(service,directory,name,bytes):originalPath;
   const identity={kind:file.sourceKind,name,path,...(directory?{originalPath}:{}),...(file.relativePath?{relativePath:file.relativePath}:{})};
   if(!item.sources.some(({id,...source})=>isDeepStrictEqual(identity,source)))item.sources.push({id:randomUUID(),...identity});
  }
  return items;
 }

 async function scan(directory,recursive,{allowEmpty=false}={}){
  const scanned=await folderImages(service,directory,recursive,{allowEmpty});
  return {sourceRoot:scanned.directory,files:scanned.files.map(file=>({...file,
   filePath:join(directory,...file.relativePath.split('/')),sourceKind:'file',businessState:null}))};
 }

 async function availableBytes(path,sourceRoot){
  try{
   if(!(await stat(path)).isFile())return {availability:'unreadable'};
   return {bytes:await readSource(service,path,imageLimit,sourceRoot)};
  }catch(cause){
   return {availability:['ENOENT','ENOTDIR'].includes(cause.code)?'missing':'unreadable'};
  }
 }

 function serial(id,action){
  const current=(active.get(id)??Promise.resolve()).catch(()=>{}).then(action);
  active.set(id,current);
  return current.finally(()=>{if(active.get(id)===current)active.delete(id);});
 }

 async function readRecord(recordPath){
  const directory=await lstat(dirname(recordPath)).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(!directory)return null;
  if(!directory.isDirectory())throw new Error('批次记录目录须为本机实际目录');
  return readJson(recordPath);
 }

 async function load(id,index){
  if(!validId(id))throw error('请提供已保存批次的有效标识。');
  index??=await readJson(indexPath(id));
  if(!index)throw error('未找到已保存的批次，请核对原批次标识。',404);
  const record=await readRecord(index.recordPath).catch(()=>null);
  if(record?.id!==id||record.schemaVersion!==1||record.recordPath!==index.recordPath)
   throw error(`无法在原记录位置「${index.recordPath}」读取批次。`,409);
  normalizeLegacyImageMetadata(record);
  return record;
 }

 const saveError=(directory,cause)=>error(`无法在「${directory}」保存批次（${cause.code??cause.message}）。请选择可写工作目录重试。`,409);

 async function saveNew(record){
  const directory=dirname(record.recordPath);
  try{
   await mkdir(directory,{recursive:true});
   if(!(await lstat(directory)).isDirectory())throw error('批次记录目录须为本机实际目录。');
   await atomicJson(record.recordPath,record);
  }catch(cause){
   if(cause.status)throw cause;
   throw saveError(record.workingDirectory,cause);
  }
  try{
   await mkdir(registry,{recursive:true});
   await atomicJson(indexPath(record.id),{...summary(record),recordPath:record.recordPath});
  }catch(cause){throw error(`批次记录已保存于「${record.recordPath}」，登记到工作台失败（${cause.code??cause.message}）。请按原操作重试。`,409);}
 }

 async function saveUpdate(record){
  record.updatedAt=new Date().toISOString();
  await atomicJson(record.recordPath,record).catch(cause=>{
   throw error(`无法更新原批次记录「${record.recordPath}」（${cause.code??cause.message}）。请恢复该位置的写入权限后重试。`,409);
  });
 }

 async function view({request,schemaVersion,...record}){
  const {scope}=record,checked=new Map();
  const lookup=async(path,sourceRoot)=>{
   const key=pathKey(path);
   if(!checked.has(key)){
    const {availability,bytes}=await availableBytes(path,sourceRoot);
    checked.set(key,bytes?{sha256:digest(bytes)}:{availability});
   }
   return checked.get(key);
  };
  const items=[];
  for(const item of record.items){
   const sources=[];
   for(const source of item.sources){
    const {availability,sha256}=await lookup(source.path,scope.sourceRoot);
    sources.push({...source,availability:availability??(sha256===item.version.sha256?'available':'changed'),
     ...(sha256&&sha256!==item.version.sha256?{currentSha256:sha256}:{})});
   }
   items.push({...item,sources});
  }
  const pending=[];
  let scopeError;
  if(scope.kind==='directory'){
   try{
    const {sourceRoot,files}=await scan(scope.directory,scope.recursive,{allowEmpty:true});
    if(pathKey(sourceRoot)!==pathKey(scope.sourceRoot))throw error('素材目录位置已变化，请恢复原目录后核对范围。',409);
    for(const {filePath:path,name,relativePath} of files){
     if(checked.has(pathKey(path)))continue;
     const {availability,sha256}=await lookup(path,scope.sourceRoot);
     pending.push({path,name,relativePath,...(sha256?{sha256}:{availability})});
    }
   }catch(cause){scopeError=cause.message;}
  }
  return {...record,items,pending,...(scopeError?{scopeError}:{}),status:'saved'};
 }

 async function* registeredBatches(){
  const entries=await readdir(registry,{withFileTypes:true}).catch(cause=>{if(cause.code==='ENOENT')return [];throw cause;});
  for(const entry of entries){
   if(!entry.isFile()||!entry.name.endsWith('.json')||!validId(entry.name.slice(0,-5)))continue;
   const id=entry.name.slice(0,-5),index=await readJson(indexPath(id)).catch(()=>null);
   if(index?.id!==id||typeof index.updatedAt!=='string')continue;
   yield {index,record:await load(id,index).catch(()=>null)};
  }
 }

 return {
  registeredBatches,
  async list(){
   const batches=[];
   for await(const {index,record} of registeredBatches()){
    batches.push({...summary(record??index),recordPath:index.recordPath,status:record?'saved':'unavailable'});
   }
   return {batches:batches.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))};
  },
  async read(id){return view(await load(id));},
  async updateWorkflow(id,update){
   return serial(id,async()=>{
    const record=await load(id);
    if(await update(record))await saveUpdate(record);
    return view(record);
   });
  },
  async image(id,sourceId){
   const record=await load(id);
   for(const item of record.items){
    const source=item.sources.find(by=>by.id===sourceId);
    if(!source)continue;
    const {bytes}=await availableBytes(source.path,record.scope.sourceRoot);
    if(!bytes||digest(bytes)!==item.version.sha256)throw error('原图已变化或无法读取，请核对已登记版本。',409);
    return {bytes,mime:item.version.mime};
   }
   throw error('该来源不在此批次的登记范围。',404);
  },
  async create(input){
   const id=input?.operationId;
   if(!validId(id)||Object.keys(input).some(key=>!['operationId','files','attachments','workingDirectory','materialsDirectory','directory','recursive','directoryStates'].includes(key)))
    throw error('请提供有效的本次操作标识及素材范围。');
   const request=requestFrom(input);
   return serial(id,async()=>{
    const index=await readJson(indexPath(id));
    if(index){
     const prior=await load(id,index);
     if(!isDeepStrictEqual(prior.request,request))throw error('原操作标识对应另一素材范围，请重开原批次或发起新批次。',409);
     return view(prior);
    }
    const location=await sourceDirectory(service,request.workingDirectory??request.directory??request.materialsDirectory??dirname(request.files[0].filePath));
    const recordPath=join(location,recordDirectory,`${id}.json`);
    let record=await readRecord(recordPath).catch(cause=>{throw saveError(location,cause);});
    if(!record){
     const {directory,recursive,materialsDirectory}=request;
     const {sourceRoot,files}=directory?await scan(directory,recursive):{files:request.files};
     const labels=new Map(request.directoryStates.map(({relativePath,businessState})=>[relativePath,businessState]));
     if(labels.size!==request.directoryStates.length||[...labels.keys()].some(relativePath=>!files.some(file=>file.relativePath===relativePath)))
      throw error('请核对业务状态对应的目录内文件，每个相对路径可登记一次。');
     const scope=directory?{kind:'directory',directory,sourceRoot,recursive}:{kind:'files',materialsDirectory};
     const items=await materialize([],files.map(file=>({...file,businessState:labels.get(file.relativePath)??file.businessState})),{materialsDirectory,sourceRoot});
     record={schemaVersion:1,id,name:directory?basename(directory)||directory:items[0].name,request,scope,
      workingDirectory:location,recordPath,updatedAt:new Date().toISOString(),items};
    }
    if(record.id!==id||record.schemaVersion!==1||record.recordPath!==recordPath||!isDeepStrictEqual(record.request,request))
     throw error(`批次记录位置已被占用「${recordPath}」。`,409);
    await saveNew(record);
    return view(record);
   });
  },
  async include(id,input){
   const selections=input?.files;
  if(!Array.isArray(selections)||!selections.length||selections.length>maxFiles||selections.some(entry=>
    typeof entry?.relativePath!=='string'||!validDigest(entry.sha256))||new Set(selections.map(entry=>entry.relativePath)).size!==selections.length)
   throw error('请为每张待纳入素材选择一份已核对的文件版本。');
   return serial(id,async()=>{
    const record=await load(id),{scope,items}=record;
    if(scope.kind!=='directory')throw error('此批次由所选文件建立，没有待纳入目录。',409);
    const {sourceRoot,files}=await scan(scope.directory,scope.recursive,{allowEmpty:true});
    if(pathKey(sourceRoot)!==pathKey(scope.sourceRoot))throw error('素材目录位置已变化，请恢复原目录后核对范围。',409);
    const scanned=new Map(files.map(file=>[file.relativePath,file]));
    const registered=new Map(items.flatMap(item=>item.sources.map(source=>[source.relativePath,{source,item}])));
    const pending=[];
    for(const {relativePath,sha256,businessState} of selections){
     const state=checkedState(businessState),existing=registered.get(relativePath);
     if(existing){
      if(existing.item.version.sha256!==sha256||existing.item.businessState!==state)throw error(`「${relativePath}」已登记其他版本或业务状态。`,409);
      continue;
     }
     const file=scanned.get(relativePath);
     if(!file)throw error(`本次目录范围中已找不到「${relativePath}」，请刷新后重新选择。`,409);
     pending.push({...file,sha256,businessState:state});
    }
    if(pending.length){
     await materialize(items,pending,{sourceRoot});
     await saveUpdate(record);
    }
    return view(record);
   });
  }
 };
}
