import {requirePreflight} from './data-location.js';
import {createPluginUpdates} from './plugin-updates.js';
import {supportsProject} from './project-features.js';
import {cp,mkdir,mkdtemp,readFile,readdir,writeFile,rename,lstat,statfs} from 'node:fs/promises';
import {join,resolve,relative,dirname,isAbsolute,sep,basename} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {marketRoot,pluginDirectory,selectMarket,compareFiles} from './plugin-marketplace.js';
import {installedPlugin,listTools,compatibility} from './plugin-compatibility.js';
import {newer,sha,UpdateError,requireUpdate as ensure} from './plugin-release.js';

export async function codex(args){
 const {stdout}=await promisify(execFile)(process.env.LAYERSCENE_CODEX_EXECUTABLE||'codex',
  ['plugin',...args,'--json'],{windowsHide:true,timeout:30000});
 return JSON.parse(stdout);
}
const same=(left,right)=>!!left&&!!right&&!relative(left,right);
const inside=(root,path)=>{
 const part=relative(root,path);
 return part!=='..'&&!part.startsWith('..'+sep)&&!isAbsolute(part);
};
const info=path=>lstat(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
const copy=(from,to)=>cp(from,to,{recursive:true,force:false,errorOnExist:true});
async function plain(path){
 for(let p=resolve(path);;p=dirname(p)){
  ensure(!(await info(p))?.isSymbolicLink(),'目录包含链接，请核对来源和数据位置。');
  if(p===dirname(p))return;
 }
}
async function digest(root,inventory){
 const files=[];
 async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
   const path=join(dir,entry.name);
   if(entry.isDirectory())await walk(path);
   else{
    ensure(entry.isFile(),'目录含链接或特殊文件，请核对后再试。');
    const bytes=await readFile(path);
    if(inventory)inventory.size+=bytes.length+4096;
    files.push([relative(root,path),sha(bytes)]);
   }
  }
 }
 await plain(root);
 await walk(root);
 return sha(JSON.stringify(files.sort(([a],[b])=>a<b?-1:1)));
}
export async function updateInventory(root,privateDirectory){
 const inventory={size:0};
 inventory.dataDigest=await digest(root,inventory);
 const extra=[];
 for(const name of ['data-location.json','editor-launch.json','.host-operations','.connection-orders','.host-diagnostics']){
  const path=join(privateDirectory,name);
  await plain(path);
  const file=await info(path);
  extra.push(!file?null:file.isDirectory()?await digest(path):sha(await readFile(path)));
 }
 inventory.configDigest=sha(JSON.stringify(extra));
 return inventory;
}
const prepared=new WeakMap();
export const planHash=plan=>sha(JSON.stringify(plan));
// Windows 上旧 MCP 仍可能占用 node.exe。只允许 CLI 处理可逐项追溯到备份的残留文件。
async function verifyRemainder(old,backup){
 await plain(old);
 for(const entry of await readdir(old,{recursive:true,withFileTypes:true})){
  const path=join(entry.parentPath,entry.name),original=join(backup,relative(old,path));
  const expected=await info(original);
  ensure(entry.isDirectory()?expected?.isDirectory():
   entry.isFile()&&expected?.isFile()&&sha(await readFile(path))===sha(await readFile(original)),
   '原缓存目录含有未备份的内容，请保留现场。');
 }
}
async function verifyTarget(plan){
 const {target,targetDigest}=plan;
 ensure(await digest(target)===targetDigest,'目标发布内容已改变，请重新核对。');
 return pluginDirectory(target);
}
async function verifyInstalled(plan,run,market,expected,version){
 const dir=await installedPlugin(plan.home);
 ensure(same(await marketRoot(run),market)&&same(dir,join(dirname(plan.old),version)),'无法核对唯一的市场来源和安装目录。');
 await plain(dir);
 const {installed}=await run(['list','--marketplace','layerscene-local']);
 const [item]=installed??[];
 ensure(installed?.length===1&&item.pluginId==='layerscene@layerscene-local'&&item.installed===true&&item.enabled===true&&
  item.version===version&&item.source?.source==='local'&&same(item.source.path,join(market,'layerscene')),
  '请核对 Codex CLI、CODEX_HOME、插件启用状态和本地来源。');
 await compareFiles(expected,dir);
 const actual=await listTools(dir,run===codex?join(dir,'runtime/node/node.exe'):process.execPath);
 ensure(actual.version===version&&!Object.values(compatibility(actual.version,actual.tools)).some(check=>check.status==='blocked'),'安装版本或工具字段不匹配。');
}
export async function verifyEnvironment({home,old,current,run=codex}){
 const previous=await marketRoot(run);
 ensure(same(old,await installedPlugin(home))&&basename(old)===current,'当前插件路径与 CODEX_HOME 中的安装不一致。');
 ensure(previous,'请先在 Codex 登记叠境本地市场。');
 const source=await pluginDirectory(previous);
 await verifyInstalled({home,old},run,previous,source,current);
 return previous;
}
export function requireBackupSpace(space,required){
 ensure(space.bavail*space.bsize>=required,'备份空间不足，请释放空间后使用已下载的候选重试。');
}
export async function prepareSwitch(options){
 const {home,old,current,run=codex,candidate,privateDirectory,root,preflight,operationId}=options;
 const {inventory}=requirePreflight(preflight,options);
 const {files,release:{productVersion:version},id}=candidate;
 ensure(/^[A-Za-z0-9_-]{1,96}$/.test(operationId),'预检操作编号无效。');
 if(run===codex)ensure(candidate.sha256&&candidate.signingKeyId,'切换前请通过正式入口验证签名和摘要。');
 ensure(newer(version,current)&&basename(old)===current,'请核对本机安装版本。');
 const previous=await verifyEnvironment(options);
 const updates=join(privateDirectory,'updates');
 const target=join(updates,'markets',version);
 ensure(!target.includes('#')&&!previous.includes('#'),'市场路径含 #，请先核对 Codex 本地来源。');
 for(const path of [updates,target,root,previous,old])await plain(path);
 for(const path of [updates,previous,dirname(old)])
  ensure(!inside(root,path)&&!inside(path,root),'请将工程目录和程序、更新目录分开存放。');
 ensure(!await info(join(updates,'active.json'))&&!await info(join(updates,'recovery.json')),'已有切换或恢复保护，请先查询原操作。');
 ensure(!await info(join(dirname(old),version)),'已存在同版本缓存，请先核对安装。');
 await mkdir(dirname(target),{recursive:true});
 const oldSize={size:0},oldDigest=await digest(old,oldSize);
 const {dataDigest,configDigest}=inventory;
 const state=await updateInventory(root,privateDirectory);
 ensure(state.dataDigest===dataDigest&&state.configDigest===configDigest,'预检后工程或配置变化，请重新核对。');
 const space=await statfs(updates);
 const required=oldSize.size+inventory.size+(await info(target)?0:[...files.values()].reduce((sum,b)=>sum+b.length+4096,0));
 requireBackupSpace(space,required);
 const folder=await mkdtemp(join(updates,'switch-'));
 const backup=join(folder,'layerscene');
 const stage=await info(target)?null:await mkdtemp(join(updates,'.market-'));
 const hashes=[];
 for(const [name,bytes] of files){
  const path=join(stage??target,name);
  ensure(inside(stage??target,path),'候选文件目录无效。');
  if(stage){
   await mkdir(dirname(path),{recursive:true});
   await writeFile(path,bytes,{flag:'wx'});
  }
  hashes.push([relative(stage??target,path),sha(bytes)]);
 }
 const targetDigest=sha(JSON.stringify(hashes.sort(([a],[b])=>a<b?-1:1)));
 ensure(await digest(stage??target)===targetDigest,'同版本目录内容冲突，保留现有目录。');
 if(stage)await rename(stage,target);
 await copy(old,backup);
 ensure(await digest(backup)===oldDigest,'插件备份不一致。');
 await copy(root,join(folder,'projects'));
 ensure(await digest(join(folder,'projects'))===dataDigest,'工程备份不一致，请核对外部写入。');
 for(const name of ['editor-launch.json','data-location.json']){
  const path=join(privateDirectory,name);
  if(await info(path)){
   await plain(path);
   await copy(path,join(folder,name));
   ensure(sha(await readFile(path))===sha(await readFile(join(folder,name))),'配置备份不一致。');
  }
 }
 const manifest=join(previous,'.agents/plugins/marketplace.json');
 await plain(manifest);
 await copy(manifest,join(folder,'marketplace.json'));
 const marketDigest=sha(await readFile(manifest));
 ensure(sha(await readFile(join(folder,'marketplace.json')))===marketDigest,'原市场备份不一致。');
 requirePreflight(preflight,options);
 const plan={id,operationId,marketDigest,configDigest,sha256:candidate.sha256,version,current,folder,backup,privateDirectory,home,root,old,previous,target,targetDigest,oldDigest,dataDigest};
 await writeFile(join(folder,'plan.json'),JSON.stringify(plan,null,2),{flag:'wx'});
 prepared.set(plan,{hash:planHash(plan),options});
 return plan;
}
export async function saveProgress(plan,result){
 const data={...result,operationId:plan.operationId,sha256:plan.sha256,id:plan.id,folder:plan.folder,target:plan.version,previous:plan.previous};
 for(const dir of [plan.folder,join(plan.privateDirectory,'updates')]){
  const file=join(dir,'switch.json'),tmp=file+'.'+randomUUID();
  await writeFile(tmp,JSON.stringify(data,null,2),{flag:'wx'});
  await rename(tmp,file);
 }
 return data;
}
export async function activateSwitch(plan,{run=codex,launch}){
 const {version,previous,target,old,current,backup,oldDigest,root,dataDigest}=plan;
 const directory=join(plan.privateDirectory,'updates');
 const hash=planHash(plan);
 const ticket=prepared.get(plan);
 if(ticket?.hash===hash)requirePreflight(ticket.options.preflight,ticket.options);
 else{
  const lock=JSON.parse(await readFile(join(directory,'active.json')).catch(()=>'null'));
  ensure(lock?.planHash===hash&&lock.worker===process.pid&&lock.operationId===plan.operationId&&lock.folder===plan.folder,
   '切换计划缺少有效的预检和交接身份。');
 }
 ensure(planHash(JSON.parse(await readFile(join(plan.folder,'plan.json'))))===hash,'预检计划已改变。');
 ensure(!await info(join(directory,'recovery.json')),'恢复保护已启用，请先核对兼容副本。');
 const source=await verifyTarget(plan);
 const active=await marketRoot(run);
 if(same(active,target)){
  await verifyInstalled(plan,run,target,source,version);
  return JSON.parse(await readFile(join(plan.folder,'switch.json')));
 }
 ensure(same(active,previous)&&await digest(backup)===oldDigest,'原来源或备份已变动，请核对。');
 await verifyInstalled(plan,run,previous,backup,current);
 ensure(sha(await readFile(join(previous,'.agents/plugins/marketplace.json')))===plan.marketDigest&&
  sha(await readFile(join(plan.folder,'marketplace.json')))===plan.marketDigest,'原市场登记或备份发生变化。');
 ensure(await digest(await pluginDirectory(previous))===oldDigest,'原市场内容变化，请重新核对。');
 ensure(await digest(join(plan.folder,'projects'))===dataDigest,'工程备份校验失败。');
 if(run===codex||plan.sha256){
  const staged=await createPluginUpdates({directory,currentVersion:current}).candidate(plan.id);
  const signedFiles=[...staged.files].map(([name,bytes])=>[relative(target,join(target,name)),sha(bytes)]);
  ensure(staged.sha256===plan.sha256&&staged.release.productVersion===version&&
   sha(JSON.stringify(signedFiles.sort(([a],[b])=>a<b?-1:1)))===plan.targetDigest,'已暂存的候选发生变化。');
 }
 const state=await updateInventory(root,plan.privateDirectory);
 ensure(state.dataDigest===dataDigest&&state.configDigest===plan.configDigest,'切换前工程内容变化或配置变化，已延后。');
 ensure(same(await marketRoot(run),previous),'原市场来源变化，请重新核对。');
 await writeFile(join(plan.folder,'executing.json'),JSON.stringify({operationId:plan.operationId}),{flag:'wx'});
 let phase='安装',installedVersion=null;
 try{
  await saveProgress(plan,{phase:'安装',installed:null,editor:null});
  await selectMarket(run,previous,target);
  const installed=await run(['add','layerscene@layerscene-local']);
  ensure(installed.version===version,'Codex 返回版本不符。');
  await verifyInstalled(plan,run,target,await verifyTarget(plan),version);
  phase='启动';installedVersion=version;
  await saveProgress(plan,{phase:'启动',installed:version,editor:null});
  await launch({dir:join(dirname(old),version),root,version});
  // 启动已成功，状态文件写入失败时保留正在使用的新版本。
  return saveProgress(plan,{phase:'已复验',installed:version,editor:version,message:'请重开聊天核对字段和面板，保留原任务。'});
 }catch(error){
  const failure=describeFailure(error,phase);
  const reason=phase+'失败（'+failure.reason+'）。';
  await saveProgress(plan,{phase:'恢复',failure,installed:installedVersion,editor:null});
  try{
   const recoveryRoot=await recoveryCopy(plan);
   const recovery={operationId:plan.operationId,root:recoveryRoot,version:current,original:root};
   await writeFile(join(plan.privateDirectory,'updates','recovery.json'),JSON.stringify(recovery),{flag:'wx'});
   const previousPlugin=await pluginDirectory(previous);
   ensure(await digest(previousPlugin)===oldDigest&&await digest(backup)===oldDigest,'原来源与备份不一致，请核对。');
   await selectMarket(run,target,previous);
   if(!same(await installedPlugin(plan.home),old)){
    const residue=await info(old);
    if(residue)await verifyRemainder(old,backup);
    try{
     ensure((await run(['add','layerscene@layerscene-local'])).version===current,'原版本未恢复。');
    }catch(error){
     if(residue)throw Object.assign(new UpdateError('旧版文件可能仍被占用。请保存工作、重启 Codex 后先查询原回执并核对备份。'),{code:'CACHE_IN_USE'});
     throw error;
    }
   }
   await verifyInstalled(plan,run,previous,backup,current);
   installedVersion=current;
   await launch({dir:old,root:recoveryRoot,version:current,recovery:true});
   return await saveProgress(plan,{phase:'已回退',failure,rollback:{ok:true},installed:current,editor:current,recoveryRoot,
    message:reason+'已恢复原来源和兼容副本。副本仅供本机编辑核对，原件和历史任务保存在 '+root+'。请按安装与恢复说明继续。'});
  }catch(rollbackError){
   const rollbackFailure=describeFailure(rollbackError,'恢复');
   return saveProgress(plan,{phase:'恢复失败',failure,rollback:{ok:false,failure:rollbackFailure},installed:installedVersion,editor:null,
    message:reason+'恢复失败（'+rollbackFailure.reason+'）。保留未知进程，按安装与恢复说明核对来源 '+previous+' 和备份 '+plan.folder+'，在 Codex 重新启用后再打开。'});
  }
 }
}

export function describeFailure(error,phase){
 const {code,stage,exitCode,signal}=error;
 const safeCode=typeof code==='string'&&/^[A-Z_]{2,40}$/.test(code)?code:'UPDATE_FAILED';
 const reason=stage||error instanceof UpdateError?error.message:
  ['EBUSY','EPERM','EACCES'].includes(code)?'请保存工程，重启 Codex 释放占用后先查原操作。':
  '请核对 Codex 来源、文件占用和备份，保留原任务。';
 return {stage:stage??phase,code:safeCode,reason,exitCode,signal};
}

// 备份保留完整记录。回退只提供离线编辑所需的布局和本地素材，避免旧任务、外部路径及授权随副本执行。
async function recoveryCopy(plan){
 const snapshot=join(plan.folder,'projects');
 ensure(await digest(snapshot)===plan.dataDigest,'工程备份校验失败。');
 const root=await mkdtemp(join(plan.folder,'recovery-'));
 await writeFile(join(root,'.layerscene-data.json'),'{"schemaVersion":1}',{flag:'wx'});
 for(const id of await readdir(snapshot)){
  if(!/^[a-f0-9-]{36}$/.test(id))continue;
  const path=join(snapshot,id,'project.json');
  if(!await info(path))continue;
  const value=JSON.parse(await readFile(path));
  const {name,schemaVersion,revision,pages,components,versions,requiredFeatures}=value;
  ensure(value.id===id&&supportsProject(value),'工程备份格式不兼容。');
  const project={id,name:name+' · 恢复副本',schemaVersion,revision,pages,components,versions,requiredFeatures};
  const dest=join(root,id);
  await mkdir(dest);
  for(const folder of ['assets','color-masks']){
   const dir=join(snapshot,id,folder);
   if(await info(dir))await copy(dir,join(dest,folder));
  }
  const canvas=join(snapshot,id,'image-version-canvas');
  if(await info(canvas)){
   // 保留本地可编辑分层稿，不携带批次执行记录。
   await cp(canvas,join(dest,'image-version-canvas'),{recursive:true,force:false,errorOnExist:true,
    filter:async path=>(await lstat(path)).isDirectory()||/^(?:layout\.json|(?:preview|thumbnail|[a-f0-9]{64})\.png)$/.test(basename(path))});
  }
  const bytes=JSON.stringify(project,(key,v)=>/(?:path|file|directory|root)$/i.test(key)&&typeof v==='string'&&(isAbsolute(v)||/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(v))?undefined:v);
  await writeFile(join(dest,'project.json'),bytes,{flag:'wx'});
 }
 return root;
}
