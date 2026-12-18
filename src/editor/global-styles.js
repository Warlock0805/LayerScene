import {mkdir, readFile, writeFile, rename, rm, lstat} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest} from './reference-planning.js';
import {pngSize} from './png.js';
import {checkedStyleRules, readStyleImage, verifyStyleRecord} from './saved-styles.js';

const clone=structuredClone;
const now=()=>new Date().toISOString();
const contentId=/^[0-9a-f]{64}$/;
const originKey=(projectId,styleId)=>projectId+':'+styleId;

async function atomicWrite(path,bytes){
 await mkdir(dirname(path),{recursive:true});
 const temp=path+'.'+randomUUID()+'.tmp';
 try{await writeFile(temp,bytes,{flag:'wx'});await rename(temp,path);}
 finally{await rm(temp,{force:true}).catch(()=>{});}
}

export function createGlobalStyles(service,directory){
 const file=join(directory,'library.json');
 const fail=(message,status=409)=>{throw service.editError(message,status);};
 let queue=Promise.resolve();
 const scanCache=new Map();
 function serialized(action){
  const result=queue.catch(()=>{}).then(action);queue=result;return result;
 }
 async function load(){
  try{
   const value=JSON.parse(await readFile(file,'utf8'));
   if(value.schemaVersion!==1||!Array.isArray(value.entries))fail('全局风格库记录无法读取，请恢复库文件。');
   return value;
  }catch(error){if(error.code==='ENOENT')return {schemaVersion:1,entries:[]};throw error;}
 }
 const save=value=>atomicWrite(file,JSON.stringify(value,null,2));
 const imageFile=sha=>join(directory,'images',sha+'.png');
 async function imageBytes(ref){
  if(!contentId.test(ref.sha256))fail('风格参考图摘要无效。');
  const path=imageFile(ref.sha256);
  if((await lstat(path)).isSymbolicLink())fail('风格图片路径包含链接。');
  const bytes=await readFile(path);
  if(digest(bytes)!==ref.sha256)fail('风格参考图与保存的版本不符。');
  return bytes;
 }
 async function storeImage(bytes,{name,source,importedFrom,id=randomUUID()}){
  const size=pngSize(bytes),sha256=digest(bytes),path=imageFile(sha256);
  try{await imageBytes({sha256});}catch(error){if(error.code!=='ENOENT')throw error;await atomicWrite(path,bytes);}
  return {id,name,...size,sha256,role:'style',...(source?{source:clone(source)}:{}),...(importedFrom?{importedFrom:clone(importedFrom)}:{})};
 }
 function recorded({id,number,name,rules,references,previewReferenceId,source,legacy,importedFrom,createdAt,updatedAt}){
  const body={id,status:'saved',number,name,rules,references,previewReferenceId,source,createdAt,updatedAt,
   ...(legacy?{legacy}:{}),...(importedFrom?{importedFrom}:{})};
  return {...body,digest:digest(body)};
 }
 function latest(catalog,id,projectId){
  const entry=catalog.entries.find(entry=>entry.style.id===id)??catalog.entries.find(entry=>entry.style.legacy&&
   originKey(entry.style.legacy.projectId,entry.style.legacy.styleId)===originKey(projectId,id));
  if(!entry||entry.deletedAt)fail('所选风格已删除或不可用，请重新选择。',404);
  verifyStyleRecord(service,entry.style);return entry;
 }
 async function migrateProjectInto(catalog,projectId){
  const root=service.directory(projectId),projectFile=join(root,'project.json');
  let timestamp;
  try{timestamp=await lstat(projectFile);}catch(error){if(error.code==='ENOENT')return [];throw error;}
  if(timestamp.isSymbolicLink()||!timestamp.isFile())fail('来源工程的风格记录路径无效。');
  const fingerprint=timestamp.mtimeMs+':'+timestamp.size;
  if(scanCache.get(projectId)===fingerprint)return [];
  const project=JSON.parse(await readFile(projectFile,'utf8'));
  if(project.id!==projectId)fail('来源工程身份与风格记录不符。');
  const added=[],warnings=[];
  for(const style of project.savedStyles?.styles??[]){
   if(catalog.entries.some(entry=>entry.style.legacy?.projectId===projectId&&entry.style.legacy.styleId===style.id))continue;
   try{
    verifyStyleRecord(service,style);
    const references=[];
    for(const ref of style.references){
     const bytes=await readStyleImage(service,projectId,ref);
     references.push(await storeImage(bytes,ref));
    }
    if(!references.length||!references.some(ref=>ref.id===style.previewReferenceId))fail('旧风格缺少预览参考图。');
    const legacy={projectId,styleId:style.id,styleNumber:style.number,styleDigest:style.digest};
    const saved=recorded({...style,id:randomUUID(),number:1,references,legacy,
     source:{...style.source,projectId:style.source?.projectId??projectId,projectName:style.source?.projectName??style.importedFrom?.projectName??project.name,
      archivedIn:{projectId,projectName:project.name},pageName:style.source?.pageName??project.pages.find(page=>page.id===style.source?.pageId)?.name},
     updatedAt:style.createdAt});
    added.push({style:saved});
   }catch(error){warnings.push(`「${project.name}」的「${style.name}」暂未迁移：${error.code==='ENOENT'?'缺少旧版参考图':error.message}`);}
  }
  if(added.length){
   await save({...catalog,entries:[...catalog.entries,...added]});
   catalog.entries.push(...added);
  }
  if(!warnings.length)scanCache.set(projectId,fingerprint);
  return warnings;
 }
 async function catalogWithMigration(){
  const catalog=await load(),warnings=[];
  for(const project of await service.list({includeDeleted:true})){
   try{warnings.push(...await migrateProjectInto(catalog,project.id));}
   catch(error){warnings.push(`「${project.name}」的旧风格暂未迁移：${error.message}`);}
  }
  return {catalog,warnings};
 }

 async function create(project,input,readSources){
  return serialized(async()=>{
   const catalog=await load(),creation={projectId:project.id,operationId:input.operationId,inputDigest:digest(input)};
   const prior=catalog.entries.find(entry=>entry.creation?.projectId===project.id&&entry.creation.operationId===input.operationId);
   if(prior){
    if(prior.creation.inputDigest!==creation.inputDigest)fail('风格保存标识已有其他内容。');
    if(prior.deletedAt)fail('本次保存的风格已删除，请修改名称后另行保存。');
    return {style:clone(prior.style),replayed:true};
   }
   const {source,sources,validate}=await readSources(),references=[];
   for(const {bytes,...ref} of sources)references.push(await storeImage(bytes,ref));
   validate();
   const date=now(),style=recorded({id:randomUUID(),number:1,name:input.name.trim(),rules:checkedStyleRules(service,input),
    references,previewReferenceId:references[0].id,source,createdAt:date,updatedAt:date});
   catalog.entries.push({style,creation});await save(catalog);
   return {style:clone(style)};
  });
 }
 function checkVersion(style,input){
  if(input.expectedDigest!==style.digest)throw Object.assign(service.editError('风格已经更新，请重新核对后再操作。',409),
   {errorCode:'GLOBAL_STYLE_VERSION_CHANGED'});
 }
 const uploads=new Map();
 function uploadedPng(ref){
  if(typeof ref?.name!=='string'||!ref.name.trim()||ref.name.length>120||typeof ref.png!=='string'||!ref.png)
   fail('请上传带名称的 PNG 风格参考图。',400);
  const bytes=Buffer.from(ref.png,'base64');
  if(bytes.length>25*1024*1024)fail('单张风格参考图超过 25 MB，请缩小后重试。',413);
  return bytes;
 }
 async function clearUpload(id){
  const upload=uploads.get(id);
  if(!upload)return;
  uploads.delete(id);clearTimeout(upload.timer);
  await rm(upload.file,{force:true}).catch(()=>{});
 }
 function uploadReference(input){
  return serialized(async()=>{
   const style=latest(await load(),input.styleId).style;
   checkVersion(style,input);
   const bytes=uploadedPng(input);
   pngSize(bytes);
   const uploadId=randomUUID(),file=join(directory,uploadId+'.upload');
   await atomicWrite(file,bytes);
   const timer=setTimeout(()=>serialized(()=>clearUpload(uploadId)),15*60*1000);
   timer.unref();
   uploads.set(uploadId,{file,timer,name:input.name.trim(),sha256:digest(bytes),styleId:style.id,expectedDigest:style.digest});
   return {uploadId};
  });
 }
 async function update(input){
  return serialized(async()=>{
   const catalog=await load(),entry=latest(catalog,input.styleId),style=entry.style;
   checkVersion(style,input);
   const rules=checkedStyleRules(service,input);
   if(!Array.isArray(input.references)||!input.references.length)fail('请保留至少一张风格参考图。',400);
   const references=[],usedUploads=new Set();
   for(const ref of input.references){
    if(ref?.uploadId){
     if(Object.keys(ref).length!==1||usedUploads.has(ref.uploadId))fail('请为每张新参考图使用独立的临时上传编号。',400);
     usedUploads.add(ref.uploadId);
     const upload=uploads.get(ref.uploadId);
     if(!upload||upload.styleId!==style.id||upload.expectedDigest!==style.digest)
      throw Object.assign(service.editError('风格参考图的临时上传已失效，请再次保存。',409),{errorCode:'GLOBAL_STYLE_UPLOAD_EXPIRED'});
     const bytes=await readFile(upload.file);
     if(digest(bytes)!==upload.sha256)fail('风格参考图已变化，请重新选择。');
     references.push(await storeImage(bytes,{name:upload.name,source:{kind:'library-upload'}}));
    }else if(ref&&typeof ref.id==='string'&&(typeof ref.png!=='string' || !ref.png)){
     const existing=style.references.find(image=>image.id===ref.id);
     if(!existing||references.some(image=>image.id===ref.id))fail('请选择当前风格已有参考图或上传新图。',400);
     await imageBytes(existing);references.push(existing);
    }else{
     references.push(await storeImage(uploadedPng(ref),{name:ref.name.trim(),source:{kind:'library-upload'}}));
    }
   }
   const index=input.previewIndex??0;
   if(!Number.isInteger(index)||!references[index])fail('请选择有效的风格预览图。',400);
   entry.style=recorded({...style,number:style.number+1,name:input.name.trim(),rules,references,previewReferenceId:references[index].id,updatedAt:now()});
   await save(catalog);
   for(const id of usedUploads)await clearUpload(id);
   return {style:clone(entry.style)};
  });
 }
 async function remove(input){
  return serialized(async()=>{
   if(input.confirmed!==true)fail('请确认删除风格及其影响。');
   const catalog=await load(),prior=catalog.entries.find(entry=>entry.style.id===input.styleId);
   if(prior?.deletedAt&&prior.style.digest===input.expectedDigest)return {id:input.styleId,deleted:true};
   const entry=latest(catalog,input.styleId);
   checkVersion(entry.style,input);
   entry.deletedAt=now();await save(catalog);return {id:input.styleId,deleted:true};
  });
 }
 return {
  create,update,remove,uploadReference,
  appendLayered(input,reference,validate){
   return serialized(async()=>{
    const catalog=await load(),entry=latest(catalog,input.styleId),style=entry.style;
    checkVersion(style,input);
    const added=await storeImage(reference.bytes,reference);
    if(style.references.some(ref=>ref.sha256===added.sha256))fail('此合成图已在该风格中。');
    validate();
    entry.style=recorded({...style,references:[...style.references,added],number:style.number+1,updatedAt:now()});
    await save(catalog);return {style:clone(entry.style)};
   });
  },
  clearUploads:()=>serialized(()=>Promise.all([...uploads.keys()].map(clearUpload))),
  async list(){return serialized(async()=>{
   const {catalog,warnings}=await catalogWithMigration();
   const styles=[];
   for(const {style,deletedAt} of catalog.entries)if(!deletedAt){
    try{
     verifyStyleRecord(service,style);
     await Promise.all(style.references.map(ref=>lstat(imageFile(ref.sha256)).then(stat=>{if(!stat.isFile()||stat.isSymbolicLink())fail('风格参考图不可读取。');})));
     styles.push({...clone(style),available:true});
    }catch(error){styles.push({...clone(style),available:false,warnings:[error.code==='ENOENT'?'风格参考图缺失':error.message]});}
   }
   return {styles,warnings};
  });},
  async migrateProject(projectId){return serialized(async()=>migrateProjectInto(await load(),projectId));},
  async image(id,referenceId){
   const {style}=latest(await load(),id),ref=style.references.find(item=>item.id===referenceId);
   if(!ref)fail('这张参考图不属于当前风格版本。',404);
   return imageBytes(ref);
  },
  async selectedImage(projectId,{styleId,styleDigest,referenceId}){
   const style=await this.current(styleId,projectId);
   if(style.digest!==styleDigest)fail('所选风格已更新，请刷新并重新预览参考图。');
   const reference=style.references.find(item=>item.id===referenceId);
   if(!reference)fail('这张参考图不属于所选风格。',404);
   return {name:reference.name,sha256:reference.sha256,bytes:await imageBytes(reference)};
  },
  async current(id,projectId){
   const catalog=await load();
   if(catalog.entries.some(entry=>entry.style.id===id||entry.style.legacy?.projectId===projectId&&entry.style.legacy.styleId===id))
    return clone(latest(catalog,id,projectId).style);
   await this.migrateProject(projectId);
   return clone(latest(await load(),id,projectId).style);
  },
  async checkNewUse(projectId,input){
   if(!input?.savedStyleId||!input.savedStyle?.libraryDigest)return;
   const current=await this.current(input.savedStyleId,projectId);
   if(!input.savedStyle.projectDefault&&current.digest!==input.savedStyle.libraryDigest)fail('所选风格已更新，请重新保存创作要求后提交。');
  },
  async freeze(id,projectId){
   const style=await this.current(id,projectId),references=[];
   for(const ref of style.references){
    const bytes=await imageBytes(ref),file=`references/saved-style-snapshots/${ref.sha256}.png`;
    const target=join(service.directory(projectId),file);
    try{await readStyleImage(service,projectId,{...ref,file});}
    catch(error){if(error.code!=='ENOENT')throw error;await atomicWrite(target,bytes);}
    references.push({...clone(ref),file});
   }
   const {digest:libraryDigest,...metadata}=style;
   const snapshot={...metadata,id,references,libraryDigest};
   return {...snapshot,digest:digest(snapshot)};
  }
 };
}
