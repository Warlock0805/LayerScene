import {requirePreflight} from './data-location.js';
import {createPluginUpdates,createUpdateFile} from './plugin-updates.js';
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
// 兼容 0.1.31 的配置摘要，旧项目顺序参与摘要计算。
const legacySettings=['data-location.json','editor-launch.json','.host-operations','.connection-orders','.host-diagnostics'];
const privateItems=[...legacySettings,'image-runtime.json','.global-styles','.batch-workbench','.batch-readiness',
 '.conversation-availability','client-connection.json','windows-session.json'];
export async function updateInventory(root,privateDirectory){
 const inventory={size:0};
 inventory.dataDigest=await digest(root,inventory);
 await settingsInventory(privateDirectory,inventory);
 return inventory;
}
export async function settingsInventory(privateDirectory,inventory={size:0},launchDirectory=privateDirectory){
 const extra=[];
 for(const name of privateItems){
  const path=join(name==='editor-launch.json'?launchDirectory:privateDirectory,name);
  await plain(path);
  const file=await info(path);
  if(name==='windows-session.json'&&!file)continue; // 保留未登记登录启动时的配置摘要。
  if(file?.isFile())inventory.size+=file.size+4096;
  extra.push(!file?null:file.isDirectory()?await digest(path,inventory):sha(await readFile(path)));
 }
 inventory.configDigest=sha(JSON.stringify(extra));
 inventory.configDigest0131=sha(JSON.stringify(extra.slice(0,legacySettings.length)));
 inventory.userSettingsDigest=sha(JSON.stringify(extra.filter((_,i)=>privateItems[i]!=='editor-launch.json')));
 return inventory;
}
export function legacySettingsFolder({home,current,id,privateDirectory},digest){
 const name='settings-'+sha(JSON.stringify([home,current,id,digest])).slice(0,24);
 return join(privateDirectory,'updates',name);
}
export async function verifySettingsBackup(plan){
 const expected=plan.backupConfigDigest??plan.configDigest;
 const folder=plan.separateSettings?legacySettingsFolder(plan,expected):plan.folder;
 await plain(folder);
 ensure((await settingsInventory(folder)).configDigest===expected,'配置备份不一致，请保留原安装和备份。');
}
const prepared=new WeakMap();
export const planHash=plan=>sha(JSON.stringify(plan));
export const switchPlanPath=({folder,migrated})=>join(folder,migrated?'installer-plan.json':'plan.json');
export async function readSwitchPlan(ticket){
 const path=switchPlanPath(ticket);
 const plan=await readFile(path,'utf8').then(JSON.parse,error=>{
  if(error.code!=='ENOENT')throw error;
  return null;
 });
 ensure(plan&&plan.folder===ticket.folder&&plan.operationId===ticket.operationId&&
  plan.migrated===ticket.migrated&&(!ticket.planHash||planHash(plan)===ticket.planHash),
  '交接记录不一致。请保留原安装和备份，核对原升级操作。');
 return plan;
}
// Windows 上旧 MCP 仍可能占用 node.exe。只允许 CLI 处理可逐项追溯到备份的残留文件。
async function verifyRemainder(old,backup,allowPartial=false){
 await plain(old);
 let count=0,partial=false;
 for(const entry of await readdir(old,{recursive:true,withFileTypes:true})){
  const path=join(entry.parentPath,entry.name),original=join(backup,relative(old,path));
  const expected=await info(original);
  if(entry.isDirectory()&&expected?.isDirectory())continue;
  ensure(entry.isFile()&&expected?.isFile(),'缓存目录含有未备份的内容，请保留现场。');
  const bytes=await readFile(path),source=await readFile(original);
  if(!bytes.equals(source)){
   ensure(allowPartial&&bytes.length<source.length&&bytes.equals(source.subarray(0,bytes.length)),
    '缓存目录含有未备份的内容，请保留现场。');
   partial=true;
  }
  count++;
 }
 return allowPartial&&(partial||count!==(await readdir(backup,{recursive:true,withFileTypes:true})).filter(e=>e.isFile()).length);
}

// 缓存的写入和回退都由 Codex 完成。中断时仅识别本次签名包的原文件和未写完的前缀。
async function partialCache(plan,source){
 const cache=dirname(plan.old),target=join(cache,plan.version);
 if(!await info(target))return false;
 for(const entry of await readdir(cache))ensure(entry===plan.current||entry===plan.version,'缓存中存在其他安装，请保留现场。');
 // 回退时若新版缓存尚未创建，旧版恢复只依赖已核验的原来源与备份。
 return verifyRemainder(target,source??await verifyTarget(plan),true);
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
// 只补齐已核对的同一操作。部分写入的文件另存，已完成的文件不重复复制。
async function backupCopy(source,destination,resumable){
 if(!resumable)return copy(source,destination);
 await plain(destination);
 await cp(source,destination,{recursive:true,force:false,errorOnExist:false,filter:async(from,to)=>{
  const saved=await info(to);
  if(!saved)return true;
  const original=await lstat(from);
  if(original.isDirectory()&&saved.isDirectory())return true;
  ensure(original.isFile()&&saved.isFile(),'备份目录含链接或未知内容。');
  if(saved.size===original.size&&sha(await readFile(to))===sha(await readFile(from)))return false;
  ensure(saved.size<original.size,'原备份内容不符，请保留现场。');
  await rename(to,join(dirname(destination),'partial-'+randomUUID()));
  return true;
 }});
}
export async function backupSettings(privateDirectory,folder,resumable=false){
 for(const name of privateItems){
  const path=join(privateDirectory,name);
  if(await info(path)){
   await plain(path);
   await backupCopy(path,join(folder,name),resumable);
   const backupPath=join(folder,name);
   const sameCopy=(await info(path)).isDirectory()?await digest(path)===await digest(backupPath):
    sha(await readFile(path))===sha(await readFile(backupPath));
   ensure(sameCopy,'配置备份不一致。');
  }
 }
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
 const packageSize=[...files.values()].reduce((sum,b)=>sum+b.length+4096,0);
 const required=oldSize.size+inventory.size+(await info(target)?0:packageSize);
 requireBackupSpace(space,required);
 requireBackupSpace(await statfs(old),packageSize);
 const key=sha(JSON.stringify({operationId,home,current,root,previous,oldDigest,dataDigest,configDigest,version,id,sha256:candidate.sha256}));
 const {resumeFolder}=options;
 if(resumeFolder)ensure(options.resumable&&/^switch-[A-Za-z0-9]{6}$/.test(relative(updates,resumeFolder)),'原备份位置无效。');
 const folder=resumeFolder??(options.resumable?join(updates,'switch-'+key.slice(0,24)):await mkdtemp(join(updates,'switch-')));
 if(options.resumable){
  await plain(folder);
  await mkdir(folder,{recursive:true});
  ensure(!await info(join(folder,'executing.json'))&&!await info(join(folder,'finished.json')),'请先核对已执行的更新。');
 }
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
 await backupCopy(old,backup,options.resumable);
 ensure(await digest(backup)===oldDigest,'插件备份不一致。');
 await backupCopy(root,join(folder,'projects'),options.resumable);
 ensure(await digest(join(folder,'projects'))===dataDigest,'工程备份不一致，请核对外部写入。');
 await backupSettings(privateDirectory,folder,options.resumable);
 const manifest=join(previous,'.agents/plugins/marketplace.json');
 await plain(manifest);
 await backupCopy(manifest,join(folder,'marketplace.json'),options.resumable);
 const marketDigest=sha(await readFile(manifest));
 ensure(sha(await readFile(join(folder,'marketplace.json')))===marketDigest,'原市场备份不一致。');
 requirePreflight(preflight,options);
 const plan={id,operationId,marketDigest,configDigest,sha256:candidate.sha256,version,current,folder,backup,privateDirectory,home,root,old,previous,target,targetDigest,oldDigest,dataDigest};
 const file=join(folder,'plan.json');
 if(options.resumable&&await info(file)){
  await plain(file);
  const bytes=await readFile(file);
  let saved;
  try{saved=JSON.parse(bytes);}
  catch(error){
   // 旧版直接写 plan.json，中断时只允许在已逐项重验的备份内保留残片并重建。
   if(!resumeFolder||!(error instanceof SyntaxError)||await info(join(updates,'active.json')))throw error;
  }
  if(resumeFolder&&(!saved||planHash(saved)!==planHash(plan))){
   if(saved)ensure(['id','version','current','home','old','previous','folder','root','privateDirectory','oldDigest','dataDigest','targetDigest'].every(
    field=>saved[field]===plan[field]),'原备份计划与本次操作不符。');
   await rename(file,join(folder,'legacy-'+randomUUID()+'.json'));
  }else ensure(planHash(saved)===planHash(plan),'原备份计划已变化。');
 }
 if(!await info(file)){
  await createUpdateFile(file,JSON.stringify(plan,null,2));
 }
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
export async function activateSwitch(plan,{run=codex,launch,resume=false}){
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
 ensure(planHash(await readSwitchPlan(plan))===hash,'预检计划已改变。');
 ensure(!await info(join(directory,'recovery.json')),'恢复保护已启用，请先核对兼容副本。');
 const source=await verifyTarget(plan);
 const active=await marketRoot(run);
 const executing=join(plan.folder,'executing.json');
 if(resume){
  const prior=JSON.parse(await readFile(executing));
  ensure(prior.operationId===plan.operationId,'切换记录与原操作编号不符。');
 }
 if(same(active,target)&&!resume){
  await verifySettingsBackup(plan);
  await verifyInstalled(plan,run,target,source,version);
  return JSON.parse(await readFile(join(plan.folder,'switch.json')));
 }
 ensure((same(active,previous)||resume&&(!active||same(active,target)))&&await digest(backup)===oldDigest,'原来源或备份已变动，请核对。');
 const incomplete=resume&&await partialCache(plan,source);
 const installedDir=resume&&!incomplete?await installedPlugin(plan.home).catch(error=>{if(error.code!=='ENOENT')throw error;}):null;
 const ready=resume&&same(active,target)&&same(installedDir,join(dirname(old),version));
 if(ready)await verifyInstalled(plan,run,target,source,version);
 else if(same(active,previous))await verifyInstalled(plan,run,previous,backup,current);
 else{
  ensure(!installedDir||same(installedDir,old),'中断后安装目录已改变。');
  if(await info(old))await verifyRemainder(old,backup);
  ensure(incomplete&&same(active,target)||!await info(join(dirname(old),version)),'新版缓存与切换进度不一致，请保留现场并核对原操作。');
 }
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
 await verifySettingsBackup(plan);
 const registered=await marketRoot(run);
 ensure(active?same(registered,active):!registered,'原市场来源变化，请重新核对。');
 if(!resume)await createUpdateFile(executing,JSON.stringify({operationId:plan.operationId}));
 let phase='安装',installedVersion=null;
 try{
  await saveProgress(plan,{phase:'安装',installed:null,editor:null});
  if(incomplete)throw new UpdateError('新版缓存只写入了部分文件，正在恢复原安装。');
  if(!ready){
   await selectMarket(run,previous,target);
   const installed=await run(['add','layerscene@layerscene-local']);
   ensure(installed.version===version,'Codex 返回版本不符。');
   await verifyInstalled(plan,run,target,await verifyTarget(plan),version);
  }
  const after=await updateInventory(root,plan.privateDirectory);
  ensure(after.dataDigest===dataDigest&&after.configDigest===plan.configDigest,'安装后工程、素材、任务或配置已变化，请核对备份。');
  phase='启动';installedVersion=version;
  await saveProgress(plan,{phase:'启动',installed:version,editor:null});
  await launch({dir:join(dirname(old),version),root,version});
  // 启动已成功，状态文件写入失败时保留正在使用的新版本。
  return saveProgress(plan,{phase:'已复验',installed:version,editor:version,message:'请重开聊天核对字段和面板，保留原任务。'});
 }catch(error){
  const failure=describeFailure(error,phase);
  await saveProgress(plan,{phase:'恢复',failure,installed:installedVersion,editor:null});
  return restorePrevious(plan,{run,launch,failure,installedVersion});
 }
}

// 安装阶段失去暂存文件就中断时，只有执行编号和签名包匹配、现场没有未知内容才允许转入回退。
export async function interruptedInstall(plan,phase,signedMarket){
 if(phase!=='安装'||!signedMarket||!plan.operationId||await info(join(dirname(plan.old),plan.version)))return false;
 const executing=JSON.parse(await readFile(join(plan.folder,'executing.json')));
 ensure(executing.operationId===plan.operationId,'执行编号与原操作不符。');
 ensure(await digest(signedMarket)===plan.targetDigest,'签名市场与原操作不符。');
 await plain(plan.target);
 return !await info(plan.target)||verifyRemainder(plan.target,signedMarket,true);
}

// 复用同一回退步骤。接续仅接受原活动计划和完整备份，兼容副本如有新编辑则保留现场。
export async function resumeRollback(plan,{run=codex,launch,settingsPlan=plan,alreadyRunning=false,signedMarket}){
 const directory=join(plan.privateDirectory,'updates');
 const active=JSON.parse(await readFile(join(directory,'active.json')));
 ensure(planHash(await readSwitchPlan(active))===planHash(plan),'回退操作与活动计划不符。');
 const receipt=JSON.parse(await readFile(join(plan.folder,'switch.json')));
 const file=join(directory,'recovery.json');
 await plain(file);
 const recovery=await info(file)?JSON.parse(await readFile(file)):null;
 const lost=!recovery&&await interruptedInstall(plan,receipt.phase,signedMarket);
 const interrupted=lost||['恢复','恢复失败','已回退'].includes(receipt.phase);
 const legacy=!plan.operationId&&recovery&&(['安装','启动'].includes(receipt.phase)||!receipt.phase);
 ensure((interrupted||legacy)&&receipt.id===plan.id&&receipt.operationId===plan.operationId&&
  receipt.folder===plan.folder&&receipt.target===plan.version&&receipt.previous===plan.previous,
  '请核对原回退记录与备份。');
 ensure(!recovery||recovery.operationId===plan.operationId&&recovery.version===plan.current&&recovery.original===plan.root&&
  typeof recovery.root==='string'&&/^recovery-[A-Za-z0-9]{6}$/.test(relative(plan.folder,recovery.root)),
  '回退保护记录与原操作不一致。');
 ensure(recovery||!alreadyRunning&&(lost||['恢复','恢复失败'].includes(receipt.phase)),'无法确认回退副本。');
 await verifySettingsBackup(settingsPlan);
 const market=await marketRoot(run);
 ensure(!market||same(market,plan.previous)||same(market,plan.target),'回退前市场来源发生变化。');
 const manifest=sha(await readFile(join(plan.previous,'.agents/plugins/marketplace.json')));
 ensure((!plan.marketDigest||manifest===plan.marketDigest)&&sha(await readFile(join(plan.folder,'marketplace.json')))===manifest&&
  await digest(await pluginDirectory(plan.previous))===plan.oldDigest&&await digest(plan.backup)===plan.oldDigest,
  '回退来源或原备份已经改变。');
 const cache=dirname(plan.old);
 await plain(cache);
 for(const entry of await info(cache)?await readdir(cache):[]){
  const path=join(cache,entry);
  ensure(entry===plan.current||entry===plan.version,'回退前发现未知的其他安装。');
  if(entry===plan.version){
   if(signedMarket)await compareFiles(signedMarket,plan.target);
   await verifyRemainder(path,await verifyTarget(plan),true);
  }else await verifyRemainder(path,plan.backup);
 }
 if(recovery)await recoveryCopy(plan,recovery.root);
 if(alreadyRunning)await verifyInstalled(plan,run,plan.previous,plan.backup,plan.current);
 const failure=receipt.failure??{stage:'安装',code:'UPDATE_FAILED',reason:lost?'暂存的新版市场文件不完整':'上次回退尚未完成'};
 if(lost)await saveProgress(plan,{phase:'恢复',failure,installed:null,editor:null});
 return restorePrevious(plan,{run,launch,failure,installedVersion:receipt.installed,recoveryRoot:recovery?.root,alreadyRunning});
}

async function restorePrevious(plan,{run,launch,failure,installedVersion,recoveryRoot,alreadyRunning=false}){
 const {target,previous,current,old,backup,root,oldDigest}=plan;
 const reason=failure.stage+'失败（'+failure.reason+'）。';
 try{
  if(!recoveryRoot){
   recoveryRoot=await recoveryCopy(plan);
   const recovery={operationId:plan.operationId,root:recoveryRoot,version:current,original:root};
   await createUpdateFile(join(plan.privateDirectory,'updates','recovery.json'),JSON.stringify(recovery));
  }
  const previousPlugin=await pluginDirectory(previous);
  ensure(await digest(previousPlugin)===oldDigest&&await digest(backup)===oldDigest,'原来源与备份不一致，请核对。');
  const incomplete=await partialCache(plan);
  await selectMarket(run,target,previous);
  if(incomplete||!same(await installedPlugin(plan.home).catch(error=>{if(error.code!=='ENOENT')throw error;}),old)){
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
  if(!alreadyRunning)await launch({dir:old,root:recoveryRoot,version:current,recovery:true});
  return await saveProgress(plan,{phase:'已回退',failure,rollback:{ok:true},installed:current,editor:current,recoveryRoot,
   message:reason+'已恢复原来源和兼容副本。副本仅供本机编辑核对，原件和历史任务保存在 '+root+'。请按安装与恢复说明继续。'});
 }catch(rollbackError){
  const rollbackFailure=describeFailure(rollbackError,'恢复');
  return saveProgress(plan,{phase:'恢复失败',failure,rollback:{ok:false,failure:rollbackFailure},installed:installedVersion,editor:null,
   message:reason+'恢复失败（'+rollbackFailure.reason+'）。保留未知进程，按安装与恢复说明核对来源 '+previous+' 和备份 '+plan.folder+'，在 Codex 重新启用后再打开。'});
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
async function recoveryCopy(plan,existing){
 const snapshot=join(plan.folder,'projects');
 ensure(await digest(snapshot)===plan.dataDigest,'工程备份校验失败。');
 const root=existing??await mkdtemp(join(plan.folder,'recovery-'));
 const expected=[];
 async function put(file,bytes){
  if(existing)expected.push([file,sha(bytes)]);
  else{
   const path=join(root,file);
   await mkdir(dirname(path),{recursive:true});
   await writeFile(path,bytes,{flag:'wx'});
  }
 }
 await put('.layerscene-data.json','{"schemaVersion":1}');
 for(const id of await readdir(snapshot)){
  if(!/^[a-f0-9-]{36}$/.test(id))continue;
  const path=join(snapshot,id,'project.json');
  if(!await info(path))continue;
  const value=JSON.parse(await readFile(path));
  const {name,schemaVersion,revision,pages,components,versions,requiredFeatures}=value;
  ensure(value.id===id&&supportsProject(value),'工程备份格式不兼容。');
  const project={id,name:name+' · 恢复副本',schemaVersion,revision,pages,components,versions,requiredFeatures};
  for(const folder of ['assets','color-masks','image-version-canvas']){
   const dir=join(snapshot,id,folder);
   if(!await info(dir))continue;
   for(const entry of await readdir(dir,{recursive:true,withFileTypes:true})){
    if(entry.isDirectory())continue;
    ensure(entry.isFile(),'回退备份含链接或特殊文件。');
    // 保留本地可编辑分层稿，不携带批次执行记录。
    if(folder==='image-version-canvas'&&!/^(?:layout\.json|(?:preview|thumbnail|[a-f0-9]{64})\.png)$/.test(entry.name))continue;
    const item=join(entry.parentPath,entry.name);
    await put(relative(snapshot,item),await readFile(item));
   }
  }
  const bytes=JSON.stringify(project,(key,v)=>/(?:path|file|directory|root)$/i.test(key)&&typeof v==='string'&&(isAbsolute(v)||/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(v))?undefined:v);
  await put(join(id,'project.json'),bytes);
 }
 if(existing)ensure(await digest(root)===sha(JSON.stringify(expected.sort(([a],[b])=>a<b?-1:1))),
  '兼容副本有新编辑或内容缺失，已保留副本，请先核对。');
 return root;
}
