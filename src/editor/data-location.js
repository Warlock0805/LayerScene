import {legacyFeatures,supportsProject} from './project-features.js';
import * as filesystem from 'node:fs/promises';
import {homedir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {launchModule,installationRoot as location,releaseVersion} from './installation.js';
import {join,resolve,isAbsolute,dirname,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {ProjectError} from './project-service.js';
import {pendingResourceWork} from './resource-presence.js';
import {isProjectRemovalReceipt} from './project-purge.js';
import {diagnosticProtocol} from '../bridge/diagnostic-loader.js';

const installation=resolve(fileURLToPath(location));
const {editorPrivateDirectory}=await import(launchModule);
const fail=(message,status=409)=>{throw new ProjectError(message,status);};
const projectId=/^[0-9a-f-]{36}$/;

async function hasPermanentRemovalReceipt(fs,root,id){
 const registry=join(root,'.purged-projects'),file=join(registry,id+'.json');
 try{
  if(!(await fs.lstat(registry)).isDirectory()||!(await fs.lstat(file)).isFile())return false;
  const receipt=JSON.parse(await fs.readFile(file,'utf8'));
  return isProjectRemovalReceipt(receipt,id);
 }catch{return false;}
}

async function hasRemovalHistory(fs,root){
 const registry=join(root,'.purged-projects');
 const info=await fs.lstat(registry).catch(()=>null);
 if(!info?.isDirectory())return false;
 const entries=await fs.readdir(registry,{withFileTypes:true}).catch(()=>[]);
 for(const entry of entries){
  if(entry.isFile()&&entry.name.endsWith('.json')&&projectId.test(entry.name.slice(0,-5))&&
     await hasPermanentRemovalReceipt(fs,root,entry.name.slice(0,-5)))return true;
 }
 return false;
}

const checkNames={
 'read-config':'读取数据位置配置','initialize':'初始化默认目录','resolve':'解析工程目录',
 'list':'列出工程目录','stat':'读取目录属性','read-project':'读取工程文件','read-marker':'读取工程标记',
 'test-write':'写入测试文件','test-cleanup':'清理测试文件','publish':'保存数据位置配置','check':'核对数据目录'
};
const systemErrors=new Set(('EACCES EAGAIN EBADF EBUSY EDQUOT EEXIST EFBIG EINVAL EIO EISDIR ELOOP EMFILE ENAMETOOLONG '+
 'ENFILE ENODEV ENOENT ENOMEM ENOSPC ENOTDIR ENOTEMPTY ENXIO EPERM EROFS ETIMEDOUT EXDEV UNKNOWN ERR_FS_FILE_TOO_LARGE').split(' '));
function directoryDiagnostic(error,stage='check'){
 const operation=error.stageName??stage;
 const code=systemErrors.has(error.code)?error.code:error instanceof SyntaxError?'INVALID_JSON':'INVALID_DATA';
 const syscall=['open','read','write','close','stat','lstat','realpath','scandir','mkdir','unlink','copyfile','link','rename','access','readlink','rmdir'].includes(error.syscall)?error.syscall:null;
 return {stage:Object.hasOwn(checkNames,operation)?operation:stage,syscall,code};
}
// Windows 独占复制首次配置时，其他启动请求可能暂时无法打开该文件。只重试共享冲突。
async function duringPublication(operation){
 for(let wait=10;;wait*=2){
  try{return await operation();}
  catch(error){
   if(error.code!=='EBUSY'||wait>160)throw error;
   await delay(wait);
  }
 }
}
async function checked(stage,action){
 try{return await action();}
 catch(error){error.stageName??=stage;throw error;}
}
function checkMessage(detail){
 const code=[detail.syscall,detail.code].filter(Boolean).join(' ');
 return checkNames[detail.stage]+'失败（'+code+'）。';
}

async function checkWritable(fs,directory){
 const probe=join(directory,'.layerscene-check-'+randomUUID()+'.tmp');
 try{await checked('test-write',()=>fs.writeFile(probe,'LayerScene',{flag:'wx',mode:0o600}));}
 catch(error){
  // 独占创建成功后的写入或关闭错误才属于本次探针。打开失败时保留同名文件。
  if(['write','close'].includes(error.syscall))await fs.rm(probe,{force:true}).catch(()=>{});
  throw error;
 }
 await checked('test-cleanup',()=>fs.rm(probe,{force:true}));
}
async function inspectDirectory(fs,directory,{existing=false,writable=false}={}){
 if(!isAbsolute(directory))fail('请输入既有工程目录的完整绝对路径。',400);
 const actual=await checked('resolve',()=>fs.realpath(directory));
 const entries=await checked('list',()=>fs.readdir(actual,{withFileTypes:true})),projects=[];
 if(!(await checked('stat',()=>fs.stat(actual))).isDirectory())fail('选择的位置不是文件夹。',400);
 let recognizedRemoval=false;
 for(const entry of entries.filter(e=>projectId.test(e.name))){
  if(!entry.isDirectory()||entry.isSymbolicLink())fail('工程目录结构不符，请选择包含原始工程的目录。');
  let projectBytes;
  try{projectBytes=await checked('read-project',()=>fs.readFile(join(actual,entry.name,'project.json'),'utf8'));}
  catch(error){
   if(error.code!=='ENOENT'||!await hasPermanentRemovalReceipt(fs,actual,entry.name))throw error;
   // 旧版本可能在已清除目录中写入迟到回执，以同一工程的永久删除记录识别。
   recognizedRemoval=true;
   continue;
  }
  const p=await checked('read-project',()=>JSON.parse(projectBytes));
  if(p.id!==entry.name||p.schemaVersion!==1||typeof p.name!=='string'||!Array.isArray(p.pages)||!Array.isArray(p.versions)||!Array.isArray(p.components))fail('工程目录格式不符，请核对 project.json。');
  projects.push(p);
 }
 if(existing&&!projects.length&&!recognizedRemoval){
  let marker;
  try{marker=await checked('read-marker',async()=>JSON.parse(await duringPublication(()=>fs.readFile(join(actual,'.layerscene-data.json'),'utf8'))));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(marker?.schemaVersion!==1&&!await hasRemovalHistory(fs,actual))
   await checked('read-marker',()=>fail('所选目录没有可识别的 LayerScene 工程；请选择包含工程子目录的原数据目录。'));
 }
 if(writable)await checkWritable(fs,actual);
 return {directory:actual,projects};
}

async function assertSafe(fs,directory,service,privateDirectory,receiptRoots=[],allowQueued=false){
 const busy=p=>pendingResourceWork(p,undefined,{allowQueued,includePendingReturns:allowQueued}).length;
 if(service?.saving.size||service?.candidateLocks.size)fail('工程正在保存或处理，请等待当前操作完成后重试。');
 for(const p of service?.projects.values()??[]){
  if(p.editorDirty)fail('工程有未保存的修改，请先保存工程。');
  if(busy(p))fail('工程有在途或结果未确认的任务，请先在任务中心核对原请求。');
 }
 const {projects}=directory?await inspectDirectory(fs,directory):{projects:[]};
 for(const p of service?.projects.values()??[])if(!projects.some(saved=>saved.id===p.id))fail('已加载工程的原目录或工程文件缺失，无法核对保存状态；请恢复原位置并保存工程、核对原请求后重试。');
 for(const saved of projects){const p=service?.projects.get(saved.id)??saved;
  if(p.editorDirty||p.revision!==saved.revision)fail('工程有未保存的修改，请先保存工程。');
  if(busy(p)||busy(saved))fail('工程有在途或结果未确认的任务，请先在任务中心核对原请求。');
 }
 const sameRoot=(a,b)=>process.platform==='win32'?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b);
 const retiredRecord=async(record,recordDirectory)=>{
  const roots=[directory,...receiptRoots].filter(Boolean),hostOperation=/^threads\./.test(record.kind??'');
  const id=hostOperation?record.workspaceId:record.projectId;
  if(!projectId.test(id??''))return false;
  const projectFile=record.initialization?.projectFile;
  // 宿主管理记录的 projectId 属于 Codex；workspaceId 才是 LayerScene 工程身份。
  let root;
  if(hostOperation)root=roots.find(candidate=>sameRoot(recordDirectory,join(candidate,'.host-operations'))||typeof projectFile==='string'&&isAbsolute(projectFile)&&sameRoot(projectFile,join(candidate,id,'project.json')));
  else if(typeof record.dataRoot==='string'&&isAbsolute(record.dataRoot))root=roots.find(candidate=>sameRoot(candidate,record.dataRoot));
  if(!root)return false;
  if(hostOperation&&projectFile&&(!isAbsolute(projectFile)||!sameRoot(projectFile,join(root,id,'project.json'))))return false;
  const file=join(root,'.purged-projects',id+'.json');
  try{
   await noLinks(fs,file);
   const receipt=JSON.parse(await fs.readFile(file,'utf8'));
   return receipt.id===id&&receipt.retired===true&&receipt.state==='purged';
  }catch(error){if(error.code==='ENOENT')return false;throw error;}
 };
 const diagnosticIndex=async(index,path,name)=>{
  const bad=()=>fail('宿主诊断资料索引无法核对，请保留原记录并核对原诊断。');
  if(!sameRoot(path,join(dirname(path),'.host-diagnostics'))||!/^scope-[a-f0-9]{64}$/.test(index.operationId??'')||!/^probe-[a-f0-9]{64}$/.test(index.currentOperationId??'')||name!==hash(index.operationId)+'.json'||index.state!==undefined||index.status!==undefined)bad();
  const legacy=Object.keys(index).length===2&&index.kind===undefined;
  if(!legacy&&(index.kind!=='host-diagnostic-scope'||index.schemaVersion!==1))bad();
  let actual;try{const target=join(path,hash(index.currentOperationId)+'.json');await noLinks(fs,target);actual=JSON.parse(await fs.readFile(target,'utf8'));}catch{bad();}
  if(actual.operationId!==index.currentOperationId||!projectId.test(actual.workspaceId??'')||!['planning','editing'].includes(actual.role)||typeof actual.binding?.id!=='string'||!Array.isArray(actual.files)||actual.files.some(f=>typeof f.path!=='string'||!/^[a-f0-9]{64}$/.test(f.sha256??''))||!Array.isArray(actual.images))bad();
  const scope=hash(JSON.stringify({executionProtocol:diagnosticProtocol,id:actual.workspaceId,role:actual.role,binding:actual.binding.id,connectionGeneration:actual.connectionGeneration,files:actual.files.map(f=>[f.path,f.sha256]),images:actual.images}));
  if(index.operationId!=='scope-'+scope||actual.scope!==undefined&&actual.scope!==scope||!legacy&&(index.scope!==scope||index.workspaceId!==actual.workspaceId||index.role!==actual.role||index.bindingId!==actual.binding.id||index.connectionGeneration!==actual.connectionGeneration))bad();
  return actual;
 };
 const inspectRecords=async(path,{hostOperations=false,depth=0}={})=>{
  let entries;try{entries=await fs.readdir(path,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
  for(const entry of entries){
   if(entry.isSymbolicLink())fail('原请求目录包含无法核对的位置，请保留原目录并核对。');
   if(entry.isDirectory()){if(depth<1&&entry.name!=='queue-messages')await inspectRecords(join(path,entry.name),{depth:depth+1});continue;}
   if(entry.name.endsWith('.tmp'))fail('有尚未完成保存的原操作，请先核对原请求。');
   if(!entry.name.endsWith('.json'))continue;
   const value=JSON.parse(await fs.readFile(join(path,entry.name),'utf8'));
   // 缓存只描述目录，不是待执行操作；只有明确终态记录才能解除占用。
   if(!value.record&&!value.kind&&Array.isArray(value.projects??value.threads))continue;
   let r=value.record??value;
   if(r.kind==='host-diagnostic-scope'||/^scope-/.test(r.operationId??''))r=await diagnosticIndex(r,path,entry.name);
   // 退役回执已使该根中的工程及回写失效；保留原记录的未知事实，不冒充操作终态。
   if(await retiredRecord(r,path))continue;
   // 旧聊天链接只交给系统打开，回执未知时仍原样保存，没有业务结果等待写回。
   const historyOpen=hostOperations&&r===value&&r.kind==='threads.open-history'&&r.state==='unknown'&&r.delivery?.status==='unknown'&&typeof r.operationId==='string'&&entry.name===hash(r.operationId)+'.json';
   if(r.pendingReturn||r.inFlight||(!historyOpen&&!['completed','failed','bound','cancelled','closed'].includes(r.status??r.state)&&!(r.state==='verified'&&/^(?:probe-|evidence-)/.test(r.operationId??''))))fail('服务有在途、结果未确认或待保存的原操作，请先核对原请求。');
  }
 };
 if(directory)for(const name of ['.host-operations','.host-diagnostics','.routed-requests','.component-requests','.planning-requests'])await inspectRecords(join(directory,name),{hostOperations:name==='.host-operations'});
 if(privateDirectory){await inspectRecords(join(privateDirectory,'.host-operations'),{hostOperations:true});await inspectRecords(join(privateDirectory,'.connection-orders'));await inspectRecords(join(privateDirectory,'.host-diagnostics'));}
}

function checkUpdateRecord(p,workflows,batch=false){
 if(!batch){
  if(!supportsProject(p))fail('工程包含较新格式，请保留原件。');
  if(pendingResourceWork(p,undefined,{includePendingReturns:true,allowQueued:true}).length||
    p.visualDrafts?.imageVersionEdits?.some(item=>item.inFlight||item.pendingReturn||['running','unknown','submitting'].includes(item.status))||
    p.visualDrafts?.canvasRestyleRequests?.some(item=>item.status==='submitted'))fail('工程 '+p.id+' 有在途任务或未知回执，请核对原请求。');
 }
 function visit(value,key){
  if(!value||typeof value!=='object')return;
  const version=value.workflowVersion??value.version;
  const guide=typeof version==='string'&&/^(component-assembly|component-reuse|project-restyle)-/.test(version);
  const fingerprint=value.workflowFingerprint??value.fingerprint??(guide?value.sha256:undefined);
  if(guide||value.workflowFingerprint||fingerprint&&(key==='workflow'||typeof version==='string'&&/^(black-white-pair-ui-assets|change-ui-style|open-canvas|component-assembly|component-reuse|project-restyle)-/.test(version))){
   if(!workflows.some(w=>w.fingerprint===fingerprint&&(!version||w.version===version)&&(!value.name||key!=='workflow'||w.name===value.name)))
    fail('候选包缺少历史工作流 '+(version??fingerprint)+'，请保留原批准和预算，核对原版本。');
  }
  for(const [name,child] of Object.entries(value))visit(child,name);
 }
 visit(p);
}

const markerName='.layerscene-migration.json';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const inside=(parent,child)=>{const part=relative(parent,child);return !part||(!part.startsWith('..'+sep)&&part!=='..'&&!isAbsolute(part));};
async function noLinks(fs,path){
 for(let current=resolve(path);;current=dirname(current)){
  try{if((await fs.lstat(current)).isSymbolicLink())fail('迁移位置包含链接，请选择独立的普通目录。');}catch(error){if(error.code!=='ENOENT')throw error;}
  if(dirname(current)===current)break;
 }
}
async function snapshot(fs,directory,{optional=false}={}){
 const files=[],directories=[];
 async function walk(path,prefix=''){
  let entries;try{entries=await fs.readdir(path,{withFileTypes:true});}catch(error){if(optional&&error.code==='ENOENT'&&!prefix)return;throw error;}
  for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
   const name=prefix+entry.name;if(!prefix&&entry.name===markerName)continue;
   const file=join(path,entry.name);await noLinks(fs,file);
   if(entry.isDirectory()){directories.push(name);await walk(file,name+'/');}
   else if(entry.isFile()){const bytes=await fs.readFile(file);files.push({path:name,size:bytes.length,sha256:hash(bytes)});}
   else fail('数据目录包含无法安全复制的特殊文件：'+name);
  }
 }
 await noLinks(fs,directory);await walk(directory);
 return {files,directories,digest:hash(JSON.stringify({files,directories}))};
}
async function verifyMigration(fs,root,target,migration,privateDirectory){
 if(migration.invalidated)fail('迁移复制后已发生新操作，请先保存工程并重新迁移。');
 await assertSafe(fs,root,undefined,privateDirectory);
 if((await snapshot(fs,root)).digest!==migration.sourceDigest)fail('原目录在复制后已有变化，请保存工程并重新核对迁移；继续使用原位置。');
 if((await snapshot(fs,join(privateDirectory,'.host-operations'),{optional:true})).digest!==migration.privateDigest)fail('原请求记录在复制后已有变化，请核对原请求并重新迁移。');
 if((await snapshot(fs,target)).digest!==migration.sourceDigest)fail('目标复制校验不符，请保留原目录并核对目标未完成状态。');
 await noLinks(fs,join(target,markerName));const marker=JSON.parse(await fs.readFile(join(target,markerName),'utf8'));
 if(marker.id!==migration.id||marker.status!=='verified')fail('目标迁移状态尚未完成，请保留原目录并核对。');
}

async function assertSourceSafe(fs,directory,service,privateDirectory,selectedDirectory){
 // 写探针失败不代表原请求不可读；只有已确认缺失的原根才允许恢复接入。
 let exists=true;
 try{await fs.stat(directory);}catch(error){if(error.code!=='ENOENT')throw error;exists=false;}
 await assertSafe(fs,exists?directory:null,service,privateDirectory,[directory,selectedDirectory].filter(Boolean));
}

export {editorPrivateDirectory};

// 预检只在持有本次写锁时有效。序列化的请求或旧回执不能充当凭据。
const preflights=new WeakMap();
export function requirePreflight(unlock,{root,privateDirectory,candidate,current,operationId}){
 const check=preflights.get(unlock);
 if(!check||check.root!==root||check.privateDirectory!==privateDirectory||check.candidate!==candidate||
    check.current!==current||check.operationId!==operationId||check.release!==JSON.stringify(candidate.release)||
    check.id!==candidate.id||check.sha256!==candidate.sha256)fail('请通过正式入口重新完成工程预检。');
 return check;
}

// 用户配置独立于程序与工程目录；只检查明确配置的位置及当前安装的历史位置。
export function restrictedDataLocation(privateDirectory,identity){
  const root=join(privateDirectory,'projects');
  const message=identity.role==='identity-mismatch'?
   'Windows 登录用户与安装记录或数据目录不一致，已保护原工程。请切回原账号并核对 Codex 配置。仍有异常时请用浏览器下载反馈包，联系维护者核对。':
   '编辑器未能核对 Windows 登录用户，已保护原工程。请使用原账号运行最新版安装程序核对安装，仍有异常时请用浏览器下载反馈包。';
  const blocked=async()=>{throw Object.assign(new ProjectError(message,503),{errorCode:'EDITOR_IDENTITY'});};
  const diagnostic={stage:'identity',syscall:null,code:identity.code??'EDITOR_IDENTITY'};
  return {root,privateDirectory,runtimeDirectory:join(privateDirectory,'runtime'),sessionBlocked:true,
   state:()=>({status:'unavailable',message,source:'unverified',identity,diagnostic,canSelect:false}),
   assertAvailable:blocked,beginMutation:blocked,prepareUpdate:blocked};
}

export async function openDataLocation({forUpdate=false,identity,inspectProjectOwner,env=process.env,platform=process.platform,userHome=homedir(),installationRoot=installation,fs=filesystem,privateDirectory=editorPrivateDirectory({env,platform,userHome})}={}){

 if(identity?.allowed===false)return restrictedDataLocation(privateDirectory,identity);
 async function checkLocation(directory){
  if(!releaseVersion)return;
  let current=resolve(directory);
  for(;;){
   if(inside(installationRoot,current))fail('用户数据必须存放在叠境安装目录以外。');
   try{
    if(inside(installationRoot,await fs.realpath(current)))fail('用户数据必须存放在叠境安装目录以外。');
    return;
   }catch(error){
    if(error.code!=='ENOENT'||dirname(current)===current)throw error;
    current=dirname(current);
   }
  }
 }
 const configFile=join(privateDirectory,'data-location.json'),defaultRoot=join(privateDirectory,'projects');
 const readConfig=()=>duringPublication(()=>fs.readFile(configFile,'utf8'));
 let config=null,status='ready',message='',source='configuration',diagnostic=null;
 try{await checkLocation(privateDirectory);if(!env.LAYERSCENE_EDITOR_ROOT){config=JSON.parse(await readConfig());if(config.schemaVersion!==1||typeof config.directory!=='string'||!isAbsolute(config.directory))throw new Error('format');}}
 catch(error){if(error.status)throw error;config=null;if(error.code!=='ENOENT'){status='unavailable';diagnostic=directoryDiagnostic(error,'read-config');message=checkMessage(diagnostic)+'数据位置配置无法读取，请在设置中核对原配置及访问权限。';}}
 let root=resolve(env.LAYERSCENE_EDITOR_ROOT||config?.directory||defaultRoot),pendingDirectory=env.LAYERSCENE_EDITOR_ROOT?null:config?.pendingDirectory??null;
 if(env.LAYERSCENE_EDITOR_ROOT)source='environment';else if(!config)source='default';
 async function save(value){
  const temporary=join(privateDirectory,'.data-location-'+randomUUID()+'.tmp');
  try{await fs.mkdir(privateDirectory,{recursive:true});await fs.writeFile(temporary,JSON.stringify(value),{flag:'wx',mode:0o600});await fs.rename(temporary,configFile);}
  catch(error){
   if(error.code!=='EEXIST')await fs.rm(temporary,{force:true}).catch(()=>{});
   const detail=directoryDiagnostic(error,'publish');
   const failure=new ProjectError(checkMessage(detail)+'数据位置设置保存失败，原目录和原配置保持有效。请检查本机配置目录权限和磁盘空间。',500);
   throw Object.assign(failure,{stageName:detail.stage,code:detail.code,syscall:detail.syscall});
  }
 }
 let issue=status==='unavailable'?'DATA_CONFIG_INVALID':null;
 // 先写完整，再独占发布。并发启动只复用已经核对的结果，避免覆盖后来保存的设置。
 async function publishInitial(file,value){
  const temporary=join(privateDirectory,'.data-location-'+randomUUID()+'.tmp');
  try{
   await fs.writeFile(temporary,JSON.stringify(value),{flag:'wx',mode:0o600});
   // Windows 上先建硬链接再移除临时名，可能导致下次替换配置时被拒绝。
   if(platform==='win32')return await duringPublication(()=>fs.copyFile(temporary,file,filesystem.constants.COPYFILE_EXCL));
   try{await fs.link(temporary,file);}
   catch(error){
    if(['ENOSYS','ENOTSUP','EPERM'].includes(error.code))await fs.copyFile(temporary,file,filesystem.constants.COPYFILE_EXCL);
    else throw error;
   }
  }catch(error){if(error.code!=='EEXIST')throw error;}
  finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
 }
 async function prepareDefault(){
  const info=await fs.lstat(root).catch(error=>{if(error.code!=='ENOENT')throw error;});
  if(info&&(forUpdate||!info.isDirectory()||(await fs.readdir(root)).length))return;
  const legacy=join(installationRoot,'.runtime','editor-projects');
  if(await fs.stat(legacy).catch(error=>{if(error.code!=='ENOENT')throw error;})){
   status='selection-required';message='发现当前安装的既有工程目录，请在设置中明确选择后接入：'+legacy;
   return;
  }
  // 仅初始化没有配置、没有旧工程且仍为空的默认位置。其他实例可能也在首次启动。
  await fs.mkdir(root,{recursive:true});
  if(!(await fs.lstat(root)).isDirectory()||(await fs.readdir(root)).length)return;
  await publishInitial(join(root,'.layerscene-data.json'),{schemaVersion:1});
 }
 async function checkRoot(){
  try{
   await checked('resolve',()=>checkLocation(root));
   if(source==='default'&&!config){
    await checked('initialize',prepareDefault);
    if(status==='selection-required')return;
   }
   await inspectDirectory(fs,root,{existing:forUpdate||source!=='environment',writable:true});
   if(source==='default'&&!config){
    const initial={schemaVersion:1,directory:root};
    await checked('publish',()=>publishInitial(configFile,initial));
    if(await checked('read-config',readConfig)!==JSON.stringify(initial))fail('数据位置配置已变化，请重新启动以核对原配置。');
    config=initial;
   }
   status='ready';issue=null;diagnostic=null;message='';
  }catch(error){
   status='unavailable';diagnostic=directoryDiagnostic(error);
   const reason={
    ENOENT:['DATA_MISSING','工程目录不可用，目录或工程文件缺失。请恢复原位置后刷新列表，或在设置中选择既有工程目录。'],
    ENOSPC:['DATA_FULL','工程目录所在磁盘空间不足，请清理空间后刷新列表。'],
    EACCES:['DATA_ACCESS','工程目录不可用，请检查读写权限后刷新列表。'],
    EPERM:['DATA_ACCESS','工程目录不可用，请检查读写权限后刷新列表。']
   }[error.code];
   issue=reason?.[0]??'DATA_UNAVAILABLE';
   message=checkMessage(diagnostic)+(error.status?error.message:reason?.[1]??'工程目录不可用，请在设置中检查目录和工程文件后刷新列表。');
  }
 }
 if(status==='ready')await checkRoot();
 if(forUpdate&&pendingDirectory)fail('数据位置待迁移或启用，请先在画布设置中核对。');
 if(pendingDirectory)try{
  await checkLocation(pendingDirectory);
  if(config?.migration)await verifyMigration(fs,root,pendingDirectory,config.migration,privateDirectory);
  // 冷启动重新核对原位置；保存选择以后新增的未决工作也不能被遗留。
  await assertSourceSafe(fs,root,undefined,privateDirectory,pendingDirectory);
  const target=await inspectDirectory(fs,pendingDirectory,{existing:true,writable:true});await assertSafe(fs,target.directory);
  const activated={...(target.directory===root?config:{}),schemaVersion:1,directory:target.directory,...(config?.migration?{migrationIndex:{id:config.migration.id,sha256:hash(await fs.readFile(join(target.directory,markerName)))}}:{})};
  delete activated.pendingDirectory;delete activated.migration;
  await save(activated);config=activated;root=target.directory;pendingDirectory=null;status='ready';issue=null;diagnostic=null;message='';
 }catch(error){
  diagnostic=directoryDiagnostic(error);
  message='待启用目录尚未切换：'+(error.status?error.message:checkMessage(diagnostic)+'请检查目标目录、权限及原任务状态。');
 }
 async function refreshOwner(){
  if(!identity||!inspectProjectOwner)return;
  const projectOwner=await inspectProjectOwner(root).catch(()=>'unknown');
  identity={...identity,projectOwner};
 }
 await refreshOwner();
 const state=()=>({status,message,source,identity,diagnostic,currentDirectory:root,backupDirectory:join(root,'.backups'),privateDirectory,runtimeDirectory:join(privateDirectory,'runtime'),configFile,canSelect:source!=='environment',pendingDirectory,migration:migrationState()});
 let updating=false,selecting=false,inspection=null,migrating=false,activeWrites=0;
 async function readMigrationIndex(){
  if(!config?.migrationIndex)return null;
  await noLinks(fs,join(root,markerName));const bytes=await fs.readFile(join(root,markerName));
  if(hash(bytes)!==config.migrationIndex.sha256)fail('迁移索引摘要不符，请恢复本机迁移记录。');
  const index=JSON.parse(bytes);if(index.id!==config.migrationIndex.id||index.targetDirectory!==root||index.status!=='verified')fail('迁移索引归属不符，请恢复迁移记录。');
  return index;
 }
 const migrationState=()=>({targetDirectory:pendingDirectory,status:config?.migration?'verified':null});
 return {root,privateDirectory,runtimeDirectory:join(privateDirectory,'runtime'),configFile,state,
  async assertAvailable({retry=false}={}){
   if(retry&&status==='unavailable'&&issue!=='DATA_CONFIG_INVALID'&&!pendingDirectory&&!selecting&&!updating&&!migrating){
    selecting=true;
    try{await checkRoot();await refreshOwner();}finally{selecting=false;}
   }
   if(status!=='ready')throw Object.assign(new ProjectError(message,503),{errorCode:issue});
   try{await fs.readdir(root);}catch(error){
    status='unavailable';diagnostic=directoryDiagnostic(error,'list');issue='DATA_UNAVAILABLE';
    message=checkMessage(diagnostic)+'已配置的工程目录不可达，请打开设置核对，原配置已保留。';
    throw Object.assign(new ProjectError(message,503),{errorCode:issue});
   }
  },
  hasMigration:!!config?.migrationIndex,
  async resolveArtifact(id,artifact,file){
   const index=await readMigrationIndex();if(!index)return structuredClone(artifact);
   const result=structuredClone(artifact),prefixes=[index.sourceDirectory,...(index.sourceAliases??[])];
   let local=file;
   if(!local&&typeof artifact.path==='string')for(const prefix of prefixes){const project=join(prefix,id);if(inside(project,artifact.path)){local=relative(project,artifact.path).split(sep).join('/');break;}}
   if(!local)return result;
   if(typeof local!=='string'||! /^(assets|references|visual-drafts)\//.test(local)||local.split('/').some(n=>!n||n==='.'||n==='..')||local.includes('\\')||isAbsolute(local))fail('新任务素材不属于当前工程图片目录。');
   const destination=resolve(root,id,local);
   if(artifact.path&&resolve(artifact.path)!==destination&&!prefixes.some(prefix=>resolve(artifact.path)===resolve(prefix,id,local)))fail('素材路径与迁移索引不符，请核对原图归属。');
   const migrated=index.files.find(f=>f.path===id+'/'+local);
   if(artifact.path&&resolve(artifact.path)!==destination&&(!migrated||migrated.sha256!==artifact.sha256))fail('素材与迁移索引摘要不符。');
   await noLinks(fs,destination);if(!artifact.sha256||hash(await fs.readFile(destination))!==artifact.sha256)fail('当前工程素材摘要不符，请恢复原图。');
   return {...result,path:destination};
  },
  async prepareUpdate(service,{workflows,projectFeatures,windows=[],batchWorkbench,batchWorkbenchExecution,candidate,current,operationId,preview=false}){
   if(status!=='ready')fail(message);
   if(pendingDirectory)fail('工程位置待迁移或启用，请在设置中核对后重试。');
   if(candidate){
    if(!current||!operationId||resolve(service.root)!==root)fail('工程预检的更新身份不完整。');
    workflows=candidate.release.workflows;
    projectFeatures=candidate.release.projectFeatures??legacyFeatures;
   }
   if(selecting||migrating||activeWrites||service.saving.size||service.candidateLocks.size)
    fail('数据位置或工程写入尚未完成，请稍后重试。');
   selecting=updating=true;
   const unlock=()=>{preflights.delete(unlock);selecting=updating=false;};
   try{
    const {projects}=await inspectDirectory(fs,root,{existing:!!candidate});
    const problems=[];
    for(const [id,p] of service.projects){
     const saved=projects.find(item=>item.id===id),file=join(root,id,'project.json');
     await noLinks(fs,file);
     if(saved&&!supportsProject(saved,projectFeatures))fail('工程含较新格式，请保留原件。');
     if(!saved||hash(await fs.readFile(file))!==service.savedDigests.get(id)||saved.revision>p.revision||
      windows.some(w=>w.projectId===id&&w.revision!==p.revision)){
      problems.push(p.name+' 保存冲突，请核对磁盘和所有窗口');continue;
     }
     if(preview&&p.revision!==saved.revision)fail(p.name+' 有未保存的修改，请先保存。');
     if(p.revision!==saved.revision)await service.saveBeforeUpdate(id,p.revision,service.savedDigests.get(id));
    }
    if(windows.some(w=>w.blocked||w.projectId&&!service.projects.has(w.projectId)))problems.push('有未应用的草稿或未确认的窗口，请先处理');
    if(problems.length)fail(problems.join('。'));
    const inventoryReader=candidate&&!preview?(await import('./plugin-switch.js')).updateInventory:null;
    const inventory=await inventoryReader?.(root,privateDirectory);
    for(const saved of (await inspectDirectory(fs,root)).projects){
     if(!supportsProject(saved,projectFeatures))fail('候选包不支持工程所需能力，请保留原件。');
     checkUpdateRecord(saved,workflows);
     const directory=join(root,saved.id,'.creative-batches');
     await noLinks(fs,directory);
     for(const name of await fs.readdir(directory).catch(error=>{if(error.code!=='ENOENT')throw error;return [];})){
      if(name.endsWith('.tmp'))fail('创作批次正在保存，请稍后重试。');
      if(!name.endsWith('.json'))continue;
      const file=join(directory,name);
      await noLinks(fs,file);
      const record=JSON.parse(await fs.readFile(file));
      if(record.scope?.projectId!==saved.id||name!==record.scope.batchId+'.json'||hash(JSON.stringify(record.scope))!==record.hash)
       fail('创作批次冻结范围无法核对，请保留原记录。');
      if(Object.values(record.progress??{}).some(step=>step.unknown||step.inFlight||step.pendingReturn||['running','unknown','submitting','dispatched'].includes(step.state)))
       fail('创作批次 '+record.scope.batchId+' 有在途任务或未知回执，请核对原请求。');
      checkUpdateRecord(record,workflows,true);
     }
     const {pendingCanvasRestyle}=await import('./canvas-restyle.js');
     for(const page of saved.pages)if(await pendingCanvasRestyle(service,saved,page.id))fail('换风格任务待核对，请先检查原请求。');
     const p=service.projects.get(saved.id);
     if(p)checkUpdateRecord(p,workflows);
    }
    const production=join(root,'.canvas-component-production');
    await noLinks(fs,production);
    for(const name of await fs.readdir(production).catch(error=>{if(error.code!=='ENOENT')throw error;return [];})){
     if(name.endsWith('.tmp'))fail('组件制作正在保存，请稍后重试。');
     if(!name.endsWith('.json'))continue;
     const file=join(production,name);
     await noLinks(fs,file);
     const record=JSON.parse(await fs.readFile(file));
     if(record.authorityError||record.members?.some(member=>['call_reserved','dispatched','deferred_timeout','saved','reviewed'].includes(member.stages?.at(-1)?.status)))
      fail('组件制作有在途调用或回执未核对，请检查原工作目录。');
     checkUpdateRecord(record,workflows,true);
    }
    if(batchWorkbench)for await(const {record} of batchWorkbench.registeredBatches()){
     if(!record||batchWorkbenchExecution.inFlight(record))fail('批次有在途任务或记录无法核对，请检查原批次。');
     checkUpdateRecord(record,workflows,true);
    }
    await assertSafe(fs,root,service,privateDirectory,[],true);
    if(candidate&&!preview){
     preflights.set(unlock,{root,privateDirectory,candidate,current,operationId,inventory,
      id:candidate.id,sha256:candidate.sha256,release:JSON.stringify(candidate.release)});
    }
    return unlock;
   }catch(error){unlock();throw error;}
  },
  async beginMutation(){
   if(updating)fail('正在更新，请等待切换完成。');
   if(migrating)fail('数据正在复制校验，请等待完成后再编辑或核对原请求。');
   if(selecting)fail('正在设置数据位置，请等待完成后再编辑。');
   activeWrites++;
   try{
    if(config?.migration&&pendingDirectory&&!config.migration.invalidated){
     const value={...config,migration:{...config.migration,invalidated:true}};await save(value);config=value;
     message='迁移复制后已有新操作；请保存工程并重新迁移，当前服务继续使用原目录。';
    }
   }catch(error){activeWrites--;throw error;}
   return ()=>{activeWrites--;};
  },
  async inspectMigration(input,service){
   if(input?.directory)await checkLocation(input.directory);
   if(source==='environment')fail('当前目录由启动设置指定，请先调整启动设置后重新启动。');
   if(status!=='ready')fail('当前数据目录不可用，请先恢复原工程目录。');
   if(selecting||migrating)fail('正在处理数据位置，请等待当前操作完成。');
   if(typeof input?.directory!=='string'||!isAbsolute(input.directory))fail('请输入目标目录的完整绝对路径。',400);
   try{
    const target=resolve(input.directory);await noLinks(fs,target);
    if(inside(root,target)||inside(target,root)||inside(privateDirectory,target)||inside(target,privateDirectory))fail('迁移目标必须独立于当前数据目录和本机私有配置目录。');
    await assertSafe(fs,root,service,privateDirectory);
    const entries=await fs.readdir(target).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
    if(entries.length)fail('目标目录已有内容，请选择新的空目录；已有文件保持原样。');
    const parent=await fs.stat(target).then(()=>target,error=>{if(error.code==='ENOENT')return dirname(target);throw error;});
    await checkWritable(fs,parent);
    const inventory=await snapshot(fs,root),requiredBytes=inventory.files.reduce((sum,f)=>sum+f.size,0),capacity=await fs.statfs(parent);
    const availableBytes=Number(capacity.bavail)*Number(capacity.bsize);
    if(availableBytes<requiredBytes+65536)fail('目标磁盘可用空间不足，请选择空间充足的位置。');
    const {projects}=await inspectDirectory(fs,root);
    inspection={inspectionId:randomUUID(),directory:target,inventory,requiredBytes,availableBytes,writable:true,projects:projects.map(p=>({id:p.id,name:p.name}))};
    const {inventory:_,...view}=inspection;return {...view,sourceDirectory:root};
   }catch(error){if(error.status)throw error;fail('迁移目录无法核对，请检查源和目标目录的容量及读写权限。');}
  },
  async checkMigration(input,service){
   if(input?.directory)await checkLocation(input.directory);
   if(source==='environment'||status!=='ready')fail('请先恢复可用的本机数据位置，再核对迁移。');
   if(selecting||migrating)fail('正在处理数据位置，请等待完成。');
   if(typeof input?.directory!=='string'||!isAbsolute(input.directory))fail('请输入未完成迁移目标的完整绝对路径。',400);
   try{
    const target=resolve(input.directory);await noLinks(fs,target);
    if(inside(root,target)||inside(target,root)||inside(privateDirectory,target)||inside(target,privateDirectory))fail('迁移目标必须使用独立目录。');
    await assertSafe(fs,root,service,privateDirectory);
    const marker=JSON.parse(await fs.readFile(join(target,markerName),'utf8')),inventory=await snapshot(fs,root),copied=await snapshot(fs,target);
    if(marker.schemaVersion!==1||marker.sourceDirectory!==root||marker.targetDirectory!==target||marker.sourceDigest!==inventory.digest)fail('未完成记录与当前源目录不符，请保留目标并选择新的空目录重新迁移。');
    const expected=new Map(inventory.files.map(f=>[f.path,f]));
    for(const file of copied.files)if(!expected.has(file.path)||expected.get(file.path).sha256!==file.sha256)fail('目标含冲突或校验不符的文件，请保留目标并选择新的空目录。');
    if(copied.directories.some(d=>!inventory.directories.includes(d)))fail('目标含额外目录，请保留目标并选择新的空目录。');
    const requiredBytes=inventory.files.reduce((n,f)=>n+f.size,0),capacity=await fs.statfs(target),availableBytes=Number(capacity.bavail)*Number(capacity.bsize);
    const copiedPaths=new Set(copied.files.map(f=>f.path)),remainingBytes=inventory.files.filter(f=>!copiedPaths.has(f.path)).reduce((n,f)=>n+f.size,0);
    if(availableBytes<remainingBytes+65536)fail('目标磁盘可用空间不足，请释放空间后再次核对。');
    const probe=join(target,'.layerscene-check-'+randomUUID()+'.tmp');try{await fs.writeFile(probe,'check',{flag:'wx'});}finally{await fs.rm(probe,{force:true}).catch(()=>{});}
    const {projects}=await inspectDirectory(fs,root);
    inspection={inspectionId:randomUUID(),directory:target,inventory,requiredBytes,availableBytes,writable:true,projects:projects.map(p=>({id:p.id,name:p.name})),recoveryId:marker.id};
    return {...inspection,inventory:undefined,sourceDirectory:root,canResume:true,verifiedFiles:copied.files.length,missingFiles:inventory.files.length-copied.files.length};
   }catch(error){if(error.status)throw error;fail('未完成迁移无法核对，请检查目标记录和权限；原目录保持有效。');}
  },
  async migrate(input,service){
   if(source==='environment')fail('当前目录由启动设置指定，请先调整启动设置后重新启动。');
   if(!input?.confirmed||!inspection||input.inspectionId!==inspection.inspectionId||resolve(input.directory??'')!==inspection.directory)fail('请先核对迁移范围、容量和权限，再明确确认迁移。');
   if(selecting||migrating)fail('正在处理数据位置，请等待当前操作完成。');
   const plan=inspection,target=plan.directory;let marker,markerOwned=false;
   if(activeWrites)fail('工程或原请求正在处理，请等待完成后重新核对。');
   migrating=true;selecting=true;
   try{
    await assertSafe(fs,root,service,privateDirectory);
    if((await snapshot(fs,root)).digest!==plan.inventory.digest)fail('源目录在核对后已有变化，请重新核对迁移范围。');
    const privateDigest=(await snapshot(fs,join(privateDirectory,'.host-operations'),{optional:true})).digest;
    await fs.mkdir(target,{recursive:false}).catch(error=>{if(error.code!=='EEXIST')throw error;});
    await noLinks(fs,target);
    const copied=plan.recoveryId?await snapshot(fs,target):null;
    if(!plan.recoveryId&&(await fs.readdir(target)).length)fail('目标目录已有内容，迁移停止；请重新选择空目录。');
    if(plan.recoveryId){
     const prior=JSON.parse(await fs.readFile(join(target,markerName),'utf8'));
     if(prior.id!==plan.recoveryId||prior.sourceDigest!==plan.inventory.digest)fail('目标恢复记录已变化，请重新核对。');
     for(const file of copied.files)if(!plan.inventory.files.some(f=>f.path===file.path&&f.sha256===file.sha256))fail('目标文件在核对后发生冲突，请保留目标。');
     if(copied.directories.some(d=>!plan.inventory.directories.includes(d)))fail('目标目录在核对后已有冲突。');
    }
    const priorIndex=await readMigrationIndex();
    marker={schemaVersion:1,sourceAliases:priorIndex?[priorIndex.sourceDirectory,...(priorIndex.sourceAliases??[])]:[],id:plan.recoveryId??randomUUID(),status:'copying',sourceDirectory:root,targetDirectory:target,sourceDigest:plan.inventory.digest,privateDigest,files:plan.inventory.files,directories:plan.inventory.directories};
    await fs.writeFile(join(target,markerName),JSON.stringify(marker),{flag:plan.recoveryId?'w':'wx',mode:0o600});markerOwned=true;
    for(const directory of plan.inventory.directories)await fs.mkdir(join(target,directory),{recursive:true});
    for(const file of plan.inventory.files){
     if(copied?.files.some(f=>f.path===file.path))continue;
     const destination=join(target,file.path);await noLinks(fs,destination);
     await fs.copyFile(join(root,file.path),destination,1);
    }
    await assertSafe(fs,root,service,privateDirectory);
    marker.status='verified';await fs.writeFile(join(target,markerName),JSON.stringify(marker));
    await verifyMigration(fs,root,target,marker,privateDirectory);
    const value={schemaVersion:1,directory:root,pendingDirectory:target,...(config?.migrationIndex?{migrationIndex:config.migrationIndex}:{}),migration:{id:marker.id,sourceDigest:marker.sourceDigest,privateDigest}};
    await save(value);config=value;pendingDirectory=target;
    return {...state(),message:'工程与素材已复制并校验，将在下次启动再次核对后启用。当前服务继续使用原位置；原目录保留。'};
   }catch(error){
    if(markerOwned){marker.status='failed';marker.message=error.message;await fs.writeFile(join(target,markerName),JSON.stringify(marker)).catch(()=>{});}
    if(error.status)throw error;fail('迁移未完成：复制、校验或保存失败。原目录和原配置保持有效，请检查目标目录容量、权限及未完成记录。',500);
   }finally{migrating=false;selecting=false;inspection=null;}
  },
  async selectExisting(input,service){
   if(input?.directory)await checkLocation(input.directory);
   if(source==='environment')fail('当前目录由 LAYERSCENE_EDITOR_ROOT 启动配置指定，请先调整该配置；保存的目录不能覆盖它。');
   if(selecting)fail('正在保存数据位置，请等待当前操作完成。');
   if(typeof input?.directory!=='string'||!isAbsolute(input.directory))fail('请输入既有工程目录的完整绝对路径。',400);
   selecting=true;
   try{
    const target=await inspectDirectory(fs,input.directory,{existing:true,writable:true});
    if(target.directory===root){
     if(status==='unavailable'&&issue!=='DATA_CONFIG_INVALID'&&!pendingDirectory)await checkRoot();
     if(status!=='ready')fail(message);
     return {...state(),message:'当前目录已在使用，数据位置设置保持。'};
    }
    if(target.directory!==root&&await fs.stat(join(target.directory,markerName)).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;}))fail('所选位置包含迁移记录，请通过“核对未完成迁移”核对源与目标，不能直接接入迁移快照。');
    await assertSourceSafe(fs,root,service,privateDirectory,target.directory);
    await assertSafe(fs,target.directory);
    if(activeWrites)fail('工程或原请求正在处理，请等待完成后重新核对。');
    const selected={schemaVersion:1,directory:root,pendingDirectory:target.directory};await save(selected);config=selected;
    pendingDirectory=target.directory;return {...state(),message:'数据位置已保存，将在下次启动时核对并启用。当前服务继续使用原位置，请先保存工程并完成任务核对。'};
   }catch(error){if(error.status)throw error;fail(checkMessage(directoryDiagnostic(error))+'请核对所选工程目录、格式和读写权限，原配置已保留。');}
   finally{selecting=false;}
  },
 };
}
