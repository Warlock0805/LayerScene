import {readFile,readdir,lstat,realpath,link,mkdir,rename,rmdir,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const missing=error=>{if(error.code!=='ENOENT')throw error;return null;};
export const changedProjectBackup=(s,message='已核对的关联备份发生变化，保留工程和备份，请重新核对清理范围')=>
 Object.assign(s.editError(message,409),{backupChanged:true});
async function backupDirectory(s){
 const directory=resolve(s.root,'.backups');let info;
 try{info=await lstat(directory);}catch(e){if(e.code==='ENOENT')return null;throw e;}
 const expected=join(await realpath(s.root),'.backups');
 if(!info.isDirectory()||info.isSymbolicLink()||!same(await realpath(directory),expected))
  throw changedProjectBackup(s,'备份目录不是当前工程根目录内的普通文件夹，停止清理');
 return expected;
}
async function regularFile(s,directory,file){
 if(typeof file!=='string'||!file||file.includes('/')||file.includes('\\')||file==='.'||file==='..')throw s.editError('备份清理文件范围无效',409);
 const path=join(directory,file),info=await lstat(path,{bigint:true});
 if(!info.isFile()||info.isSymbolicLink()||!same(await realpath(path),path))
  throw changedProjectBackup(s,'备份文件路径已变化，停止清理');
 return {path,info};
}
export async function prepareBackupRemoval(s,id,reviewedFiles){
 const directory=await backupDirectory(s),plan={files:[],unidentified:0};
 const reviewed=reviewedFiles&&new Map(reviewedFiles.map(item=>[item.file,item.sha256]));
 const changed=()=>s.editError('已核对的关联备份发生变化，请重新核对清理范围',409);
 for(const entry of directory?await readdir(directory,{withFileTypes:true}):[]){
  if(!/\.json$/i.test(entry.name))continue;
  if(reviewed&&!reviewed.has(entry.name))continue;
  if(!entry.isFile()||entry.isSymbolicLink()){plan.unidentified++;continue;}
  const {path,info}=await regularFile(s,directory,entry.name);
  if(info.size>400*1024*1024){plan.unidentified++;continue;}
  const bytes=await readFile(path);let archive;
  try{archive=JSON.parse(bytes.toString('utf8'));}catch{plan.unidentified++;continue;}
  if(archive?.format!=='layerscene-editable-project'||archive.version!==1||typeof archive.source?.projectId!=='string'){plan.unidentified++;continue;}
  if(archive.source.projectId!==id)continue;
  const {digest,...body}=archive;
  if(digest!==hash(JSON.stringify(body)))throw s.editError('该工程有校验不符的备份，未执行永久删除。请核对备份或取消备份清理选项',409);
  const sha256=hash(bytes);
  if(reviewed&&reviewed.get(entry.name)!==sha256)throw changed();
  plan.files.push({file:entry.name,sha256});
 }
 if(reviewed&&plan.files.length!==reviewedFiles.length)throw changed();
 return plan;
}
async function stagingDirectory(s,id,create=false){
 const directory=resolve(s.root,'.purged-projects','.backups-staging-'+id);
 if(create)await mkdir(directory,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error;});
 const info=await lstat(directory).catch(missing);
 if(!info)return null;
 const expected=join(await realpath(s.root),'.purged-projects','.backups-staging-'+id);
 if(!info.isDirectory()||info.isSymbolicLink()||!same(await realpath(directory),expected))
  throw s.editError('备份隔离目录路径已变化，停止清理',409);
 return expected;
}

async function captureDirectory(s,source,id,create=false){
 const directory=join(source,'.layerscene-backup-capture-'+id);
 if(create){
  if(!same(await realpath(source),source))throw changedProjectBackup(s,'备份文件夹路径已变化，停止隔离');
  await mkdir(directory,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error;});
 }
 const info=await lstat(directory).catch(missing);
 if(!info)return null;
 if(!info.isDirectory()||info.isSymbolicLink()||!same(await realpath(directory),directory))
  throw changedProjectBackup(s,'备份捕获目录路径已变化，停止清理');
 return directory;
}

export async function prepareBackupCapture(s,receipt){
 const source=await backupDirectory(s);
 if(source){await captureDirectory(s,source,receipt.backupStageId,true);return true;}
 if(!receipt.legacyBackupProgress)throw changedProjectBackup(s);
 return false;
}

function stagingFiles(receipt){
 return receipt.backups.files.map((entry,index)=>({...entry,captured:index+'.json'}));
}

async function verifyCaptured(s,directory,item,allowMissing){
 const captured=directory&&await regularFile(s,directory,item.captured).catch(missing);
 if(!captured&&allowMissing)return;
 if(!captured||hash(await readFile(captured.path))!==item.sha256)throw changedProjectBackup(s);
}

export async function captureProjectBackups(s,receipt){
 const source=await backupDirectory(s),staging=await stagingDirectory(s,receipt.backupStageId,true);
 const capture=source&&await captureDirectory(s,source,receipt.backupStageId,true);
 for(const item of stagingFiles(receipt)){
  if(!await lstat(join(staging,item.captured)).catch(missing)&&capture){
   let captured=await regularFile(s,capture,item.captured).catch(missing);
   if(!captured){
    const original=await regularFile(s,source,item.file).catch(missing);
    // 两端共用原备份目录。父路径被替换后，外部目录没有本次创建的捕获子目录。
    if(original)await rename(original.path,join(capture,item.captured)).catch(missing);
    captured=await regularFile(s,capture,item.captured).catch(missing);
   }
   if(captured)await rename(captured.path,join(staging,item.captured));
  }
  await verifyCaptured(s,staging,item,receipt.legacyBackupProgress);
 }
 if(capture)await rmdir(capture).catch(missing);
}

export async function verifyCapturedProjectBackups(s,receipt){
 const staging=await stagingDirectory(s,receipt.backupStageId),files=stagingFiles(receipt);
 for(const item of files)await verifyCaptured(s,staging,item,receipt.legacyBackupProgress);
 const source=await backupDirectory(s);
 if(source&&(await Promise.all(files.map(item=>lstat(join(source,item.file)).catch(missing)))).some(Boolean))
  throw changedProjectBackup(s);
}

async function linkWithoutReplacing(from,to,info){
 try{await link(from,to);return true;}
 catch(error){
  if(error.code!=='EEXIST')throw error;
  const occupant=await lstat(to,{bigint:true});
  return occupant.isFile()&&occupant.ino!==0n&&occupant.dev===info.dev&&occupant.ino===info.ino;
 }
}

export async function restoreCapturedProjectBackups(s,receipt){
 const staging=await stagingDirectory(s,receipt.backupStageId);
 if(!receipt.backupCapturePrepared&&(!staging||!(await readdir(staging)).length)){
  if(staging)await rmdir(staging);
  return;
 }
 const source=await backupDirectory(s);
 if(!source)throw s.editError('请恢复原备份文件夹后重试，备份数据仍保留',409);
 const capture=await captureDirectory(s,source,receipt.backupStageId);
 for(const directory of [capture,staging].filter(Boolean)){
  for(const item of stagingFiles(receipt)){
   const captured=await regularFile(s,directory,item.captured).catch(missing);
   if(!captured)continue;
   if(!await linkWithoutReplacing(captured.path,join(source,item.file),captured.info)){
    const recovered=join(source,'LayerScene-preserved-'+receipt.backupStageId+'-'+item.captured);
    if(!await linkWithoutReplacing(captured.path,recovered,captured.info))throw s.editError('备份恢复位置已被占用，隔离文件仍保留',409);
   }
   await unlink(captured.path);
  }
  await rmdir(directory);
 }
}

export async function removeCapturedProjectBackups(s,receipt){
 const staging=await stagingDirectory(s,receipt.backupStageId);
 if(!staging)return;
 for(const item of stagingFiles(receipt)){
  const captured=await regularFile(s,staging,item.captured).catch(missing);
  if(!captured)continue;
  if(hash(await readFile(captured.path))!==item.sha256)throw changedProjectBackup(s);
  await unlink(captured.path).catch(missing);
 }
 await rmdir(staging);
}
