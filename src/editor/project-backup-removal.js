import {readFile,readdir,lstat,realpath,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
async function backupDirectory(s){
 const directory=resolve(s.root,'.backups');let info;
 try{info=await lstat(directory);}catch(e){if(e.code==='ENOENT')return null;throw e;}
 if(!info.isDirectory()||info.isSymbolicLink()||!same(await realpath(directory),join(await realpath(s.root),'.backups')))throw s.editError('备份目录不是当前工程根目录内的普通文件夹，停止清理',409);
 return directory;
}
async function regularFile(s,directory,file){
 if(typeof file!=='string'||!file||file.includes('/')||file.includes('\\')||file==='.'||file==='..')throw s.editError('备份清理文件范围无效',409);
 const path=join(directory,file),info=await lstat(path);
 if(!info.isFile()||info.isSymbolicLink()||!same(await realpath(path),join(await realpath(directory),file)))throw s.editError('备份文件路径已变化，停止清理',409);
 return {path,info};
}
export async function prepareBackupRemoval(s,id){
 const directory=await backupDirectory(s),plan={files:[],unidentified:0};if(!directory)return plan;
 for(const entry of await readdir(directory,{withFileTypes:true})){
  if(!/\.json$/i.test(entry.name))continue;
  if(!entry.isFile()||entry.isSymbolicLink()){plan.unidentified++;continue;}
  const {path,info}=await regularFile(s,directory,entry.name);
  if(info.size>400*1024*1024){plan.unidentified++;continue;}
  const bytes=await readFile(path);let archive;
  try{archive=JSON.parse(bytes.toString('utf8'));}catch{plan.unidentified++;continue;}
  if(archive?.format!=='layerscene-editable-project'||archive.version!==1||typeof archive.source?.projectId!=='string'){plan.unidentified++;continue;}
  if(archive.source.projectId!==id)continue;
  const {digest,...body}=archive;
  if(digest!==hash(JSON.stringify(body)))throw s.editError('该工程有校验不符的备份，未执行永久删除。请核对备份或取消备份清理选项',409);
  plan.files.push({file:entry.name,sha256:hash(bytes)});
 }
 return plan;
}
export async function removeFrozenBackups(s,plan){
 const directory=await backupDirectory(s);if(!directory)return;
 // 先核对整组文件，已被修改的档案不会按旧确认删除。
 for(const item of plan.files){
  try{const {path}=await regularFile(s,directory,item.file);if(hash(await readFile(path))!==item.sha256)throw s.editError('关联备份在确认后已变化，停止清理并保留原文件',409);}
  catch(e){if(e.code!=='ENOENT')throw e;}
 }
 for(const item of plan.files){
  try{const {path}=await regularFile(s,directory,item.file);if(hash(await readFile(path))!==item.sha256)throw s.editError('关联备份已变化，停止清理',409);await unlink(path);}
  catch(e){if(e.code!=='ENOENT')throw e;}
 }
}
