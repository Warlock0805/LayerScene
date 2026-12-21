import {supportsProject} from './project-features.js';
import {cp,mkdir,mkdtemp,readFile,readdir,writeFile,rename,lstat} from 'node:fs/promises';
import {join,resolve,relative,dirname,isAbsolute,sep,basename} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {marketRoot,pluginDirectory,selectMarket,compareFiles} from './plugin-marketplace.js';
import {installedPlugin,listTools,compatibility} from './plugin-compatibility.js';
import {newer,sha,requireUpdate as ensure} from './plugin-release.js';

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
async function digest(root){
 const files=[];
 async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
   const path=join(dir,entry.name);
   if(entry.isDirectory())await walk(path);
   else{
    ensure(entry.isFile(),'目录含链接或特殊文件，请核对后再试。');
    files.push([relative(root,path),sha(await readFile(path))]);
   }
  }
 }
 await plain(root);
 await walk(root);
 return sha(JSON.stringify(files.sort(([a],[b])=>a<b?-1:1)));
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
 await compareFiles(expected,dir);
 const actual=await listTools(dir);
 ensure(actual.version===version&&!Object.values(compatibility(actual.version,actual.tools)).some(check=>check.status==='blocked'),'安装版本或工具字段不匹配。');
}
export async function prepareSwitch({home,old,current,run=codex,candidate,privateDirectory,root}){
 const {files,release:{productVersion:version},id}=candidate;
 ensure(newer(version,current)&&basename(old)===current,'请核对本机安装版本。');
 const previous=await marketRoot(run);
 ensure(previous,'请先在 Codex 登记叠境本地市场。');
 const updates=join(privateDirectory,'updates');
 const target=join(updates,'markets',version);
 ensure(!target.includes('#')&&!previous.includes('#'),'市场路径含 #，请先核对 Codex 本地来源。');
 for(const path of [updates,target,root,previous,old])await plain(path);
 for(const path of [updates,previous,dirname(old)])
  ensure(!inside(root,path)&&!inside(path,root),'请将工程目录和程序、更新目录分开存放。');
 const source=await pluginDirectory(previous);
 await verifyInstalled({home,old},run,previous,source,current);
 ensure(!await info(join(dirname(old),version)),'已存在同版本缓存，请先核对安装。');
 await mkdir(dirname(target),{recursive:true});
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
 const oldDigest=await digest(old);
 await copy(old,backup);
 ensure(await digest(backup)===oldDigest,'插件备份不一致。');
 const dataDigest=await digest(root);
 await copy(root,join(folder,'projects'));
 ensure(await digest(join(folder,'projects'))===dataDigest,'工程备份不一致，请核对外部写入。');
 for(const name of ['editor-launch.json','data-location.json']){
  const path=join(privateDirectory,name);
  if(await info(path)){
   await plain(path);
   await copy(path,join(folder,name));
  }
 }
 await copy(join(previous,'.agents/plugins/marketplace.json'),join(folder,'marketplace.json'));
 const plan={id,version,current,folder,backup,privateDirectory,home,root,old,previous,target,targetDigest,oldDigest,dataDigest};
 await writeFile(join(folder,'plan.json'),JSON.stringify(plan,null,2),{flag:'wx'});
 return plan;
}
export async function saveProgress(plan,result){
 const data={...result,id:plan.id,folder:plan.folder,target:plan.version,previous:plan.previous};
 for(const dir of [plan.folder,join(plan.privateDirectory,'updates')]){
  const file=join(dir,'switch.json'),tmp=file+'.'+randomUUID();
  await writeFile(tmp,JSON.stringify(data,null,2),{flag:'wx'});
  await rename(tmp,file);
 }
 return data;
}
export async function activateSwitch(plan,{run=codex,launch}){
 const {version,previous,target,old,current,backup,oldDigest,root,dataDigest}=plan;
 const source=await verifyTarget(plan);
 const active=await marketRoot(run);
 if(same(active,target)){
  await verifyInstalled(plan,run,target,source,version);
  return saveProgress(plan,{installed:version,editor:null,message:'已安装此版本，请核对画布和聊天。'});
 }
 ensure(same(active,previous)&&await digest(backup)===oldDigest,'原来源或备份已变动，请核对。');
 await verifyInstalled(plan,run,previous,backup,current);
 ensure(await digest(root)===dataDigest,'切换前工程内容变化，已延后。');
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
  return saveProgress(plan,{installed:version,editor:version,message:'请重开聊天核对字段和面板，保留原任务。'});
 }catch(error){
  const reason=phase+'失败（'+(error.code??error.message).toString().split('\n')[0].slice(0,180)+'）。';
  try{
   const recoveryRoot=await recoveryCopy(plan);
   const recovery={root:recoveryRoot,version:current,original:root};
   await writeFile(join(plan.privateDirectory,'updates','recovery.json'),JSON.stringify(recovery),{flag:'wx'});
   const previousPlugin=await pluginDirectory(previous);
   ensure(await digest(previousPlugin)===oldDigest&&await digest(backup)===oldDigest,'原来源与备份不一致，请核对。');
   await selectMarket(run,target,previous);
   if(!same(await installedPlugin(plan.home),old)){
    ensure(!await info(old),'原缓存目录已有其他内容。');
    ensure((await run(['add','layerscene@layerscene-local'])).version===current,'原版本未恢复。');
   }
   await verifyInstalled(plan,run,previous,backup,current);
   installedVersion=current;
   await launch({dir:old,root:recoveryRoot,version:current,recovery:true});
   return await saveProgress(plan,{installed:current,editor:current,recoveryRoot,
    message:reason+'已恢复原来源和兼容副本。副本仅供本机编辑核对，原件和历史任务保存在 '+root+'。请按安装与恢复说明继续。'});
  }catch(failure){
   return saveProgress(plan,{installed:installedVersion,editor:null,
    message:reason+'恢复失败（'+(failure.code??failure.message).toString().split('\n')[0].slice(0,180)+'）。保留未知进程，按安装与恢复说明核对来源 '+previous+' 和备份 '+plan.folder+'，在 Codex 重新启用后再打开。'});
  }
 }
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
