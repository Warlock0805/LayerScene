import {mkdir,readFile,writeFile,rename,rm,realpath,lstat,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {projectPresence,pendingResourceWork} from './resource-presence.js';
import {prepareBackupRemoval,removeFrozenBackups} from './project-backup-removal.js';

const registry=s=>join(s.root,'.purged-projects');
export async function purgeReceipt(s,id){
 s.directory(id);
 try{return JSON.parse(await readFile(join(registry(s),id+'.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;return null;}
}
export async function pendingPurges(s){
 let entries;try{entries=await readdir(registry(s));}catch(e){if(e.code!=='ENOENT')throw e;return [];}
 const rows=[];for(const name of entries.filter(n=>/^[0-9a-f-]{36}\.json$/.test(n))){const r=await purgeReceipt(s,name.slice(0,-5));if(r.state!=='removing')continue;
  let projectFile=null;for(const file of [r.id+'/project.json','.purged-projects/'+r.id+'/project.json']){const info=await lstat(join(s.root,file)).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});if(info?.isFile()){projectFile=file;break;}}
  rows.push({id:r.id,name:r.name,revision:r.revision,projectFile,projectFileMissing:!projectFile,deleted:true,purgePending:true,deleteBackups:r.input.deleteBackups===true});
 }return rows;
}
async function saveReceipt(s,r){const dir=registry(s);await mkdir(dir,{recursive:true});await checkedDirectory(s,dir,['.purged-projects']);const temp=join(dir,randomUUID()+'.tmp');await writeFile(temp,JSON.stringify(r),{flag:'wx'});await rename(temp,join(dir,r.id+'.json'));}
async function checkedDirectory(s,path,expected){
 const actual=await realpath(path),root=await realpath(s.root),desired=resolve(root,...expected);
 const info=await lstat(path);
 if(!info.isDirectory()||info.isSymbolicLink()||(process.platform==='win32'?actual.toLowerCase()!==desired.toLowerCase():actual!==desired))throw s.editError('工程路径不符合永久删除范围，请检查工程目录',409);
}
export async function purgeProject(s,id,input){
 const source=s.directory(id);
 if(input.deleteBackups!==undefined&&typeof input.deleteBackups!=='boolean')throw s.editError('请选择是否同时删除该工程的备份');
 if(input.confirmed!==true)throw s.editError('请在弹窗中明确确认永久删除');
 if(typeof input.operationId!=='string'||!/^[\w-]{1,100}$/.test(input.operationId))throw s.editError('永久删除操作标识无效');
 let receipt=await purgeReceipt(s,id);
 if(receipt?.state==='purged'){
  if(isDeepStrictEqual(receipt.input,input))return purgeResult(id,receipt);
  throw s.editError('工程已永久删除，不能恢复',404);
 }
 if(receipt){if(input.revision!==receipt.revision||Boolean(input.deleteBackups)!==Boolean(receipt.input.deleteBackups))throw s.editError('永久删除范围已冻结，请使用原备份清理选项重试',409);}
 else{
  const presence=await projectPresence(s,id);if(!presence.deleted)throw s.editError('请先将工程移入已删除工程',409);
  const p=s.projects.get(id)??JSON.parse(await readFile(join(source,'project.json'),'utf8'));
  if(input.revision!==p.revision)throw s.editError('工程已更新，请重新核对后永久删除',409);
  if(pendingResourceWork(p).length)throw s.editError('工程仍有未结束或结果未确认的任务，请先恢复工程核对',409);
  await checkedDirectory(s,source,[id]);
  const occupied=await lstat(join(registry(s),id)).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false;});
  if(occupied)throw s.editError('待清除目录已被其他文件占用，请核对后重试',409);
  const backups=input.deleteBackups===true?await prepareBackupRemoval(s,id):undefined;
  receipt={id,name:p.name,revision:p.revision,input:structuredClone(input),...(backups?{backups}:{}),state:'removing'};await saveReceipt(s,receipt);
 }
 const target=join(registry(s),id);
 try{
  // 两个操作目标均在当前工程根目录内；原工程只在明确确认后移入待清除目录。
  const sourceExists=await lstat(source).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false;});
  if(sourceExists){
   await checkedDirectory(s,source,[id]);
   const occupied=await lstat(target).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false;});
   if(occupied)throw s.editError('待清除目录被占用',409);
   await rename(source,target);
  }
  s.projects.delete(id);s.deletedProjects.add(id);
  try{await lstat(target);await checkedDirectory(s,target,['.purged-projects',id]);await rm(target,{recursive:true,force:true,maxRetries:1});}catch(e){if(e.code!=='ENOENT')throw e;}
  if(receipt.input.deleteBackups===true)await removeFrozenBackups(s,receipt.backups);
  receipt={...receipt,input:structuredClone(input),state:'purged',at:new Date().toISOString()};await saveReceipt(s,receipt);
 }catch(error){const reason=error.status?error.message:'文件被占用或目录权限不足';throw s.editError('工程清理尚未完成：'+reason+'。请在已删除工程中按原范围重试删除；其他工程及未选备份保留。',500);}
 return purgeResult(id,receipt);
}

function purgeResult(id,receipt){return {id,purged:true,...(receipt.input.deleteBackups?{backupsDeleted:receipt.backups.files.length,unidentifiedBackups:receipt.backups.unidentified}:{})};}
