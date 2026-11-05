import * as filesystem from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,resolve,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {ProjectError} from './project-service.js';
import {pendingResourceWork} from './resource-presence.js';

const installation=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const fail=(message,status=409)=>{throw new ProjectError(message,status);};
const projectId=/^[0-9a-f-]{36}$/;

async function inspectDirectory(fs,directory,{existing=false,writable=false}={}){
 if(!isAbsolute(directory))fail('请输入既有工程目录的完整绝对路径。',400);
 const actual=await fs.realpath(directory),entries=await fs.readdir(actual,{withFileTypes:true}),projects=[];
 if(!(await fs.stat(actual)).isDirectory())fail('选择的位置不是文件夹。',400);
 for(const entry of entries.filter(e=>projectId.test(e.name))){
  if(!entry.isDirectory()||entry.isSymbolicLink())fail('工程目录结构不符，请选择包含原始工程的目录。');
  const p=JSON.parse(await fs.readFile(join(actual,entry.name,'project.json'),'utf8'));
  if(p.id!==entry.name||p.schemaVersion!==1||typeof p.name!=='string'||!Array.isArray(p.pages)||!Array.isArray(p.versions)||!Array.isArray(p.components))fail('工程目录格式不符，请核对 project.json。');
  projects.push(p);
 }
 if(existing&&!projects.length){
  let marker;try{marker=JSON.parse(await fs.readFile(join(actual,'.layerscene-data.json'),'utf8'));}catch{}
  if(marker?.schemaVersion!==1)fail('所选目录没有可识别的 LayerScene 工程；请选择包含工程子目录的原数据目录。');
 }
 if(writable){const probe=join(actual,'.layerscene-check-'+randomUUID()+'.tmp');try{await fs.writeFile(probe,'LayerScene',{flag:'wx',mode:0o600});}finally{await fs.rm(probe,{force:true}).catch(()=>{});}}
 return {directory:actual,projects};
}

async function assertSafe(fs,directory,service,privateDirectory){
 if(service?.saving.size||service?.candidateLocks.size)fail('工程正在保存或处理，请等待当前操作完成后重试。');
 for(const p of service?.projects.values()??[]){
  if(p.editorDirty)fail('工程有未保存的修改，请先保存工程。');
  if(pendingResourceWork(p).length)fail('工程有在途或结果未确认的任务，请先在任务中心核对原请求。');
 }
 const {projects}=directory?await inspectDirectory(fs,directory):{projects:[]};
 for(const p of service?.projects.values()??[])if(!projects.some(saved=>saved.id===p.id))fail('已加载工程的原目录或工程文件缺失，无法核对保存状态；请恢复原位置并保存工程、核对原请求后重试。');
 for(const saved of projects){const p=service?.projects.get(saved.id)??saved;
  if(p.editorDirty||p.revision!==saved.revision)fail('工程有未保存的修改，请先保存工程。');
  if(pendingResourceWork(p).length||pendingResourceWork(saved).length)fail('工程有在途或结果未确认的任务，请先在任务中心核对原请求。');
 }
 const inspectRecords=async(path,depth=0)=>{
  let entries;try{entries=await fs.readdir(path,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
  for(const entry of entries){
   if(entry.isSymbolicLink())fail('原请求目录包含无法核对的位置，请保留原目录并核对。');
   if(entry.isDirectory()){if(depth<1&&entry.name!=='queue-messages')await inspectRecords(join(path,entry.name),depth+1);continue;}
   if(entry.name.endsWith('.tmp'))fail('有尚未完成保存的原操作，请先核对原请求。');
   if(!entry.name.endsWith('.json'))continue;
   const value=JSON.parse(await fs.readFile(join(path,entry.name),'utf8'));
   // 缓存只描述目录，不是待执行操作；只有明确终态记录才能解除占用。
   if(!value.record&&!value.kind&&Array.isArray(value.projects??value.threads))continue;
   const r=value.record??value;
   if(r.pendingReturn||r.inFlight||!['completed','failed','bound','cancelled','closed'].includes(r.status??r.state))fail('服务有在途、结果未确认或待保存的原操作，请先核对原请求。');
  }
 };
 if(directory)for(const name of ['.host-operations','.routed-requests','.component-requests','.planning-requests'])await inspectRecords(join(directory,name));
 if(privateDirectory)await inspectRecords(join(privateDirectory,'.host-operations'));
}

async function assertSourceSafe(fs,directory,service,privateDirectory){
 // 写探针失败不代表原请求不可读；只有已确认缺失的原根才允许恢复接入。
 let exists=true;
 try{await fs.stat(directory);}catch(error){if(error.code!=='ENOENT')throw error;exists=false;}
 await assertSafe(fs,exists?directory:null,service,privateDirectory);
}

// 用户配置独立于程序与工程目录；只检查明确配置的位置及当前安装的历史位置。
export async function openDataLocation({env=process.env,platform=process.platform,userHome=homedir(),installationRoot=installation,fs=filesystem}={}){
 const privateDirectory=platform==='win32'?join(env.LOCALAPPDATA||join(userHome,'AppData','Local'),'LayerScene'):platform==='darwin'?join(userHome,'Library','Application Support','LayerScene'):join(env.XDG_DATA_HOME||join(userHome,'.local','share'),'LayerScene');
 const configFile=join(privateDirectory,'data-location.json'),defaultRoot=join(privateDirectory,'projects');
 let config=null,status='ready',message='',source='configuration';
 try{if(!env.LAYERSCENE_EDITOR_ROOT){config=JSON.parse(await fs.readFile(configFile,'utf8'));if(config.schemaVersion!==1||typeof config.directory!=='string'||!isAbsolute(config.directory))throw new Error('format');}}
 catch(error){config=null;if(error.code!=='ENOENT'){status='unavailable';message='数据位置配置无法读取，请在设置中选择正确的既有工程目录。';}}
 let root=resolve(env.LAYERSCENE_EDITOR_ROOT||config?.directory||defaultRoot),pendingDirectory=env.LAYERSCENE_EDITOR_ROOT?null:config?.pendingDirectory??null;
 if(env.LAYERSCENE_EDITOR_ROOT)source='environment';else if(!config)source='default';
 async function save(value){
  const temporary=join(privateDirectory,'.data-location-'+randomUUID()+'.tmp');
  try{await fs.mkdir(privateDirectory,{recursive:true});await fs.writeFile(temporary,JSON.stringify(value),{flag:'wx',mode:0o600});await fs.rename(temporary,configFile);}
  catch{await fs.rm(temporary,{force:true}).catch(()=>{});fail('数据位置设置保存失败，原目录和原配置保持有效。请检查本机配置目录权限和磁盘空间。',500);}
 }
 if(status==='ready')try{
  if(source==='default'){
   const stableExists=await fs.stat(root).then(()=>true,error=>{if(error.code!=='ENOENT')throw error;return false;});
   const legacy=join(installationRoot,'.runtime','editor-projects');
   const exists=await fs.stat(legacy).then(()=>true,error=>{if(error.code!=='ENOENT')throw error;return false;});
   if(stableExists){await inspectDirectory(fs,root,{existing:true});await save({schemaVersion:1,directory:root});}
   else if(exists){status='selection-required';message='发现当前安装的既有工程目录，请在设置中明确选择后接入：'+legacy;}
   else{await fs.mkdir(root,{recursive:true});await fs.writeFile(join(root,'.layerscene-data.json'),JSON.stringify({schemaVersion:1}),{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});await save({schemaVersion:1,directory:root});}
  }
  if(status==='ready')await inspectDirectory(fs,root,{existing:source!=='environment',writable:true});
 }catch(error){status='unavailable';message=error.status?error.message:'已配置的工程目录不可用，请在设置中检查目录是否存在及访问权限；原配置已保留。';}
 if(pendingDirectory)try{
  // 冷启动重新核对原位置；保存选择以后新增的未决工作也不能被遗留。
  await assertSourceSafe(fs,root,undefined,privateDirectory);
  const target=await inspectDirectory(fs,pendingDirectory,{existing:true,writable:true});await assertSafe(fs,target.directory);
  await save({schemaVersion:1,directory:target.directory});root=target.directory;pendingDirectory=null;status='ready';message='';
 }catch(error){message='待启用目录尚未切换：'+(error.status?error.message:'请检查目标目录、权限及原任务状态。');}
 const state=()=>({status,message,source,currentDirectory:root,backupDirectory:join(root,'.backups'),privateDirectory,runtimeDirectory:join(privateDirectory,'runtime'),configFile,canSelect:source!=='environment',pendingDirectory});
 let selecting=false;
 return {root,privateDirectory,runtimeDirectory:join(privateDirectory,'runtime'),configFile,state,
  async assertAvailable(){if(status!=='ready')fail(message,503);try{await fs.readdir(root);}catch{fail('已配置的工程目录不可达，请打开设置核对；原配置已保留。',503);}},
  async selectExisting(input,service){
   if(source==='environment')fail('当前目录由 LAYERSCENE_EDITOR_ROOT 启动配置指定，请先调整该配置；保存的目录不能覆盖它。');
   if(selecting)fail('正在保存数据位置，请等待当前操作完成。');
   if(typeof input?.directory!=='string'||!isAbsolute(input.directory))fail('请输入既有工程目录的完整绝对路径。',400);
   selecting=true;
   try{
    const target=await inspectDirectory(fs,input.directory,{existing:true,writable:true});
    await assertSourceSafe(fs,root,service,privateDirectory);
    await assertSafe(fs,target.directory);
    await save({schemaVersion:1,directory:root,pendingDirectory:target.directory});
    pendingDirectory=target.directory;return {...state(),message:'数据位置已保存，将在下次启动时核对并启用。当前服务继续使用原位置，请先保存工程并完成任务核对。'};
   }catch(error){if(error.status)throw error;fail('既有目录不可读取、格式不符或无法写入，请检查所选目录及权限；原配置已保留。');}
   finally{selecting=false;}
  },
 };
}
