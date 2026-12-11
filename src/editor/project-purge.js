import {mkdir,readFile,open,rename,rm,realpath,lstat,readdir,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {projectPresence,projectArchiveId,pendingResourceWork} from './resource-presence.js';
import {prepareBackupRemoval,prepareBackupCapture,captureProjectBackups,verifyCapturedProjectBackups,restoreCapturedProjectBackups,removeCapturedProjectBackups,changedProjectBackup} from './project-backup-removal.js';

const registry=s=>join(s.root,'.purged-projects');
const receiptFile=(s,id)=>join(registry(s),id+'.json');
const pathExists=path=>lstat(path).then(()=>true,error=>{if(error.code!=='ENOENT')throw error;return false;});
export function isProjectRemovalReceipt(receipt,id){
 return !!receipt&&receipt.id===id&&['removing','purged'].includes(receipt.state)&&
  typeof receipt.name==='string'&&Number.isSafeInteger(receipt.revision)&&receipt.revision>=0&&receipt.input?.revision===receipt.revision&&
  receipt.input.confirmed===true&&typeof receipt.input.operationId==='string'&&/^[\w-]{1,100}$/.test(receipt.input.operationId)&&
  (receipt.input.deleteBackups===undefined||typeof receipt.input.deleteBackups==='boolean')&&
  (!receipt.input.deleteBackups||validBackupRemovalPlan(receipt.backups))&&
  (receipt.backupStageId===undefined||receipt.input.deleteBackups===true&&/^[a-f0-9-]{36}$/.test(receipt.backupStageId));
}
function validBackupRemovalPlan(plan){
 return Number.isSafeInteger(plan?.unidentified)&&plan.unidentified>=0&&Array.isArray(plan.files)&&plan.files.every(item=>
  typeof item?.file==='string'&&/^[^/\\]+\.json$/i.test(item.file)&&typeof item.sha256==='string'&&/^[a-f0-9]{64}$/.test(item.sha256));
}
export async function purgeReceipt(s,id){
 s.directory(id);
 try{
  const receipt=JSON.parse(await readFile(receiptFile(s,id),'utf8'));
  if(!isProjectRemovalReceipt(receipt,id))throw s.editError('工程永久删除记录不匹配，请核对原记录',409);
  return receipt;
 }catch(e){if(e.code!=='ENOENT')throw e;return null;}
}
export async function pendingPurges(s){
 let entries;try{entries=await readdir(registry(s));}catch(e){if(e.code!=='ENOENT')throw e;return [];}
 const rows=[];for(const name of entries.filter(n=>/^[0-9a-f-]{36}\.json$/.test(n))){
  const r=await purgeReceipt(s,name.slice(0,-5)).catch(()=>null);
  if(r?.state!=='removing')continue;
  let projectFile=null;for(const file of [r.id+'/project.json','.purged-projects/'+r.id+'/project.json']){const info=await lstat(join(s.root,file)).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});if(info?.isFile()){projectFile=file;break;}}
  rows.push({id:r.id,name:r.name,revision:r.revision,projectFile,projectFileMissing:!projectFile,deleted:true,purgePending:true,
   archiveId:r.input.archiveId,deleteBackups:r.input.deleteBackups===true,purgeInput:{...r.input}});
 }return rows;
}
async function saveReceipt(s,r,checkBeforePublish){
 const dir=registry(s);await mkdir(dir,{recursive:true});await checkedDirectory(s,dir,['.purged-projects']);
 const temp=join(dir,randomUUID()+'.tmp'),file=await open(temp,'wx');
 try{
  try{await file.writeFile(JSON.stringify(r));}finally{await file.close();}
  if(checkBeforePublish)await checkBeforePublish();
  await rename(temp,receiptFile(s,r.id));
 }finally{await unlink(temp).catch(()=>{});}
}
async function checkedDirectory(s,path,expected){
 const actual=await realpath(path),root=await realpath(s.root),desired=resolve(root,...expected);
 const info=await lstat(path,{bigint:true});
 if(!info.isDirectory()||info.isSymbolicLink()||(process.platform==='win32'?actual.toLowerCase()!==desired.toLowerCase():actual!==desired))throw s.editError('工程路径不符合永久删除范围，请检查工程目录',409);
 return {device:info.dev.toString(),inode:info.ino.toString(),createdAt:info.birthtimeNs.toString()};
}
async function originalManifestMatches(source,receipt){
 const file=join(source,'project.json');
 const info=await lstat(file).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
 if(!info?.isFile())return false;
 const saved=JSON.parse(await readFile(file,'utf8'));
 return saved?.id===receipt.id&&saved.schemaVersion===1&&saved.name===receipt.name&&saved.revision===receipt.revision&&
  Array.isArray(saved.pages)&&saved.pages.length>0&&Array.isArray(saved.components)&&Array.isArray(saved.versions);
}
async function verifyRemovalDirectory(s,path,parts,receipt){
 const directoryIdentity=await checkedDirectory(s,path,parts);
 if(receipt.directoryIdentity){
  if(!isDeepStrictEqual(directoryIdentity,receipt.directoryIdentity))
   throw s.editError('原工程目录已被替换，请核对后重试',409);
  return receipt;
 }
 if(!await originalManifestMatches(path,receipt))throw s.editError('当前目录无法核对为原工程，请核对后重试',409);
 const updated={...receipt,directoryIdentity};
 await saveReceipt(s,updated);
 return updated;
}
export async function previewProjectRetirement(s,id){
 const source=s.directory(id);
 await checkedDirectory(s,source,[id]);
 const file=join(source,'project.json'),info=await lstat(file);
 if(!info.isFile()||info.isSymbolicLink())throw s.editError('工程文件不是普通文件，停止退役',409);
 const bytes=await readFile(file),p=JSON.parse(bytes);
 if(p.id!==id||p.schemaVersion!==1||!Array.isArray(p.pages)||!Array.isArray(p.components)||!Array.isArray(p.versions))throw s.editError('工程身份或结构不符，停止退役',409);
 if(p.editorDirty)throw s.editError('工程有未保存内容，请先保存后重新核对',409);
 return {id,name:p.name,directory:source,revision:p.revision,projectSha256:createHash('sha256').update(bytes).digest('hex'),backups:await prepareBackupRemoval(s,id),pendingWorkCount:pendingResourceWork(p).length};
}
export async function retireProject(s,id,input){
 s.directory(id);
 if(s.projects.size||s.saving.size||s.candidateLocks.size)throw s.editError('退役仅允许在停止产品服务后的独立维护实例执行',409);
 if(input.confirmed!==true||input.deleteBackups!==true||typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId)||! /^[0-9a-f]{64}$/.test(input.projectSha256??'')||!input.backups)throw s.editError('请明确确认已核对的工程及备份退役范围');
 const previous=await purgeReceipt(s,id);
 if(previous){
  if(previous.retired!==true||!isDeepStrictEqual(previous.input,input))throw s.editError('工程已有其他永久删除范围，请核对原操作',409);
  return purgeProject(s,id,input);
 }
 const plan=await previewProjectRetirement(s,id);
 if(plan.revision!==input.revision||plan.projectSha256!==input.projectSha256)throw s.editError('工程保存状态或内容已变化，请重新核对退役范围',409);
 if(!isDeepStrictEqual(plan.backups,input.backups))throw s.editError('工程备份范围或内容已变化，请重新核对退役范围',409);
 // 失效记录在删除前落盘；保留工程身份即可拒绝所有旧连接和请求，不伪造任务终态。
 const directoryIdentity=await checkedDirectory(s,s.directory(id),[id]);
 await s.preserveProjectStyles(id);
 await saveReceipt(s,{id,name:plan.name,revision:plan.revision,input:structuredClone(input),backups:plan.backups,
  ...(plan.backups.files.length?{backupStageId:randomUUID()}:{}),retired:true,pendingWorkCount:plan.pendingWorkCount,state:'removing',directoryIdentity});
 return purgeProject(s,id,input);
}
async function deletedProjectForPurge(s,id,{revision,archiveId}){
 const source=s.directory(id),presence=await projectPresence(s,id);
 if(!presence.deleted)throw s.editError('请先将工程移入已删除工程',409);
 const currentArchive=projectArchiveId(presence);
 if(archiveId!==undefined&&archiveId!==currentArchive)throw s.editError('工程已恢复或重新移入已删除工程，请重新选择',409);
 const project=s.projects.get(id)??JSON.parse(await readFile(join(source,'project.json'),'utf8'));
 if(revision!==project.revision)throw s.editError('工程已更新，请重新核对后永久删除',409);
 return {project,archiveId:currentArchive,restoredBefore:presence.operations?.some(entry=>entry.kind==='restore')};
}
export async function previewProjectPurge(s,id,input){
 if(await purgeReceipt(s,id))throw s.editError('工程清理状态已变化，请刷新已删除工程列表',409);
 const {archiveId}=await deletedProjectForPurge(s,id,input);
 return {...await prepareBackupRemoval(s,id),archiveId};
}
function hasPurgeInput(receipt,input){
 return [receipt.input,...(receipt.resumeInputs??[])].some(known=>isDeepStrictEqual(known,input));
}
async function rollbackProjectPurge(s,receipt,source,target){
 try{
  if(await pathExists(target)){
   if(await pathExists(source))throw s.editError('工程原路径已被其他文件占用，隔离中的原工程仍保留',409);
   await verifyRemovalDirectory(s,target,['.purged-projects',receipt.id],receipt);
   await rename(target,source);
  }
  await restoreCapturedProjectBackups(s,receipt);
  if(!receipt.legacyBackupProgress)await unlink(receiptFile(s,receipt.id));
 }catch(error){
  throw s.editError('备份回退尚未完成：'+error.message+'。请重试，原工程和隔离备份仍保留。',500);
 }
}
export async function purgeProject(s,id,input){
 const source=s.directory(id);
 if(input.deleteBackups!==undefined&&typeof input.deleteBackups!=='boolean')throw s.editError('请选择是否同时删除该工程的备份');
 if(input.confirmed!==true)throw s.editError('请在弹窗中明确确认永久删除');
 if(typeof input.operationId!=='string'||!/^[\w-]{1,100}$/.test(input.operationId))throw s.editError('永久删除操作标识无效');
 if(input.backupFiles!==undefined&&(!input.deleteBackups||!validBackupRemovalPlan({files:input.backupFiles,unidentified:0})))throw s.editError('已核对的关联备份范围无效');
 if(input.backupUnidentified!==undefined&&(!input.backupFiles||!Number.isSafeInteger(input.backupUnidentified)||input.backupUnidentified<0))throw s.editError('已核对的关联备份统计无效');
 let receipt=await purgeReceipt(s,id);
 if(receipt?.state==='purged'){
  if(hasPurgeInput(receipt,input))return purgeResult(id,receipt);
  throw s.editError('工程已永久删除，不能恢复',404);
 }
 if(receipt){
  if(input.revision!==receipt.revision||Boolean(input.deleteBackups)!==Boolean(receipt.input.deleteBackups)||
   input.archiveId!==undefined&&input.archiveId!==receipt.input.archiveId||
   input.backupFiles!==undefined&&!isDeepStrictEqual(input.backupFiles,receipt.input.backupFiles)||
   input.backupUnidentified!==undefined&&input.backupUnidentified!==receipt.input.backupUnidentified)
   throw s.editError('永久删除范围已冻结，请使用原备份清理选项重试',409);
  if(!hasPurgeInput(receipt,input)){
   const previous=[receipt.input,...(receipt.resumeInputs??[])];
   if(previous.some(item=>item.operationId===input.operationId))throw s.editError('此永久删除操作标识已有其他内容',409);
   receipt={...receipt,resumeInputs:[...(receipt.resumeInputs??[]),structuredClone(input)]};
   await saveReceipt(s,receipt);
  }
  if(receipt.backups?.files.length&&!receipt.backupStageId){
   receipt={...receipt,backupStageId:randomUUID(),legacyBackupProgress:true};
   await saveReceipt(s,receipt);
  }
 }
 else{
  const {project:p,restoredBefore}=await deletedProjectForPurge(s,id,input);
  if(input.archiveId===undefined&&restoredBefore)throw s.editError('工程有恢复记录，请刷新列表并确认本次归档',409);
  const directoryIdentity=await checkedDirectory(s,source,[id]);
  const occupied=await pathExists(join(registry(s),id));
  if(occupied)throw s.editError('待清除目录已被其他文件占用，请核对后重试',409);
  const backups=input.deleteBackups===true?await prepareBackupRemoval(s,id,input.backupFiles):undefined;
  if(backups&&input.backupUnidentified!==undefined)backups.unidentified=input.backupUnidentified;
  await s.preserveProjectStyles(id);
  receipt={id,name:p.name,revision:p.revision,input:structuredClone(input),...(backups?{backups}:{}),
   ...(backups?.files.length?{backupStageId:randomUUID()}:{}),state:'removing',directoryIdentity};await saveReceipt(s,receipt);
 }
 const target=join(registry(s),id);
 try{
  if(receipt.rollbackBackups){
   await rollbackProjectPurge(s,receipt,source,target);
   throw changedProjectBackup(s);
  }
  const capturing=receipt.backupStageId&&!receipt.backupCommitted;
  if(capturing){
   if(!receipt.backupCapturePrepared&&await prepareBackupCapture(s,receipt)){
    const prepared={...receipt,backupCapturePrepared:true};
    await saveReceipt(s,prepared);receipt=prepared;
   }
   await captureProjectBackups(s,receipt);
  }
  // 两个操作目标均在当前工程根目录内；原工程只在明确确认后移入待清除目录。
  const sourceExists=await pathExists(source);
  if(sourceExists){
   const occupied=await pathExists(target);
   if(occupied)throw s.editError('原工程路径与待清除目录同时存在，请核对后重试',409);
   receipt=await verifyRemovalDirectory(s,source,[id],receipt);
   await rename(source,target);
  }
  if(capturing){
   const committed={...receipt,backupCommitted:true};
   await saveReceipt(s,committed,()=>verifyCapturedProjectBackups(s,receipt));receipt=committed;
  }
  s.projects.delete(id);s.deletedProjects.add(id);
  const targetExists=await pathExists(target);
  if(targetExists){
   receipt=await verifyRemovalDirectory(s,target,['.purged-projects',id],receipt);
   await rm(target,{recursive:true,force:true,maxRetries:1});
  }
  if(receipt.backupStageId)await removeCapturedProjectBackups(s,receipt);
  receipt={...receipt,state:'purged',at:new Date().toISOString()};await saveReceipt(s,receipt);
 }catch(error){
  if(error.backupChanged&&receipt.backupStageId&&!receipt.backupCommitted){
   if(receipt.rollbackBackups)throw error;
   if(!receipt.legacyBackupProgress){receipt={...receipt,rollbackBackups:true};await saveReceipt(s,receipt);}
   await rollbackProjectPurge(s,receipt,source,target);
   if(!receipt.legacyBackupProgress)throw error;
  }
  const reason=error.status?error.message:'文件被占用或目录权限不足';
  throw s.editError('工程清理尚未完成：'+reason+'。请在已删除工程中按原范围重试删除；其他工程及未选备份保留。',500);
 }
 return purgeResult(id,receipt);
}

function purgeResult(id,receipt){return {id,purged:true,...(receipt.input.deleteBackups?{backupsDeleted:receipt.backups.files.length,unidentifiedBackups:receipt.backups.unidentified}:{})};}
