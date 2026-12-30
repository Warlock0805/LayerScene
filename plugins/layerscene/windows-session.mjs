import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {userInfo} from 'node:os';
import {join,win32,isAbsolute,relative} from 'node:path';
import {promisify} from 'node:util';

// 仅用于区分同机不同登录用户和安装位置的同版服务。每次探测使用独立的随机值。
// 沙箱连接以插件实际安装位置和原用户的 AppData 为准，不能把沙箱账号当成登录账号。
function installationId(key,{directory,privateDirectory,username=userInfo().username}){
 const path=value=>win32.resolve(value).toLowerCase();
 return createHash('sha256').update(JSON.stringify([key,path(directory),path(privateDirectory),
  key.startsWith('u-')?username.toLowerCase():null])).digest('hex');
}
export function editorDataRoot(launch,explicit,expected){
 const valid=path=>typeof path==='string'&&isAbsolute(path);
 const root=explicit||launch?.dataRoot;
 if(launch!==undefined&&(launch?.schemaVersion!==1||launch.dataRoot!==undefined&&!valid(launch.dataRoot))||
    root!==undefined&&(!valid(root)||expected&&relative(expected,root)))
  throw Error('启动记录的工程位置无效或与原更新不符，请先核对数据位置。');
 return root;
}
export function installationProbe(input){
 const key=(sandboxAccount(input.username??userInfo().username)?'s-':'u-')+randomUUID();
 const expected=installationId(key,input);
 return {headers:{'X-LayerScene-Probe':key},verify(headers,{feedback=false}={}){
  const header=name=>typeof headers.get==='function'?headers.get(name):headers[name];
  const actual=header('x-layerscene-installation');
  if(actual!==expected)throw new Error('当前 4325 服务与 Windows 登录用户或安装位置不符。请切回原账号保存工作并退出原服务，再打开叠境。');
  if(header('x-layerscene-registration')==='changed'&&!feedback)
   throw Error('叠境安装记录或登录用户已变化，已保留原服务。请在原账号保存工作并核对安装记录。');
 }};
}
export function installationReply(headers,input){
 const key=headers['x-layerscene-probe'];
 if(typeof key==='string'&&/^[us]-[a-f0-9-]{36}$/.test(key))return installationId(key,input);
}
export function canvasHealth(headers,probe){
 probe?.verify(headers,{feedback:true});
 if(headers['x-layerscene-handoff'])throw new Error('编辑器正在交接，请等待升级完成。');
 const data=headers['x-layerscene-data'],account=headers['x-layerscene-account'];
 if(probe&&(!account||!data))throw new Error('无法核对现有服务的运行身份和工程状态。'+sessionHelp);
 if(account&&account!=='windows-user')return {state:'restricted',issue:'编辑器运行身份未通过 Windows 登录用户核对。请切回原账号并核对 Codex 配置，仍有异常时从画布下载反馈包。'};
 if(data&&data!=='ready')return {state:'unavailable',issue:'当前工程目录不可用。请在设置中核对数据位置，或从错误提示导出反馈包。'};
 return {state:'ready'};
}

// 只返回归属类别。目录由环境传给固定脚本，避免把用户名和路径拼进命令。
async function readWindowsIdentity(directory,projects){
 const script=String.raw`
$ErrorActionPreference='Stop'
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
function Get-OwnerCategory([string]$path) {
 if(!$path){return 'unknown'}
 try{
  $owner=[IO.Directory]::GetAccessControl($path,[Security.AccessControl.AccessControlSections]::Owner).GetOwner([Security.Principal.SecurityIdentifier]).Value
  if($owner -eq $sid){return 'current'}
  if($owner -in 'S-1-5-32-544','S-1-5-18'){return 'system'}
  return 'other'
 }catch{return 'unknown'}
}
[ordered]@{
 sid=$sid
 privateOwner=Get-OwnerCategory $env:LAYERSCENE_CHECK_PRIVATE
 projectOwner=Get-OwnerCategory $env:LAYERSCENE_CHECK_PROJECTS
 interactive=[Environment]::UserInteractive -and [Diagnostics.Process]::GetCurrentProcess().SessionId -gt 0
 profileMatches=[Environment]::GetFolderPath('UserProfile') -eq $env:USERPROFILE
}|ConvertTo-Json -Compress`;
 const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const {stdout}=await promisify(execFile)(exe,['-NoProfile','-NonInteractive','-Command',script],{
  windowsHide:true,timeout:7000,maxBuffer:8192,env:{...process.env,LAYERSCENE_CHECK_PRIVATE:directory,LAYERSCENE_CHECK_PROJECTS:projects??''}
 });
 return JSON.parse(stdout);
}

export const sessionHelp='请先保存工作，重启 Windows 后先双击最新版叠境安装程序，完成安装或修复后再从 Codex 打开。';
export function sandboxAccount(name){
 return /^(?:[^\\]+\\)?CodexSandbox(?:Offline|Online)$/i.test(name);
}
export async function inspectProjectOwner(projects){
 if(!/^[A-Za-z]:[\\/]/.test(projects))return 'unknown';
 const {projectOwner}=await readWindowsIdentity('',projects);
 return ['current','other','system'].includes(projectOwner)?projectOwner:'unknown';
}
export async function inspectWindowsSession(directory,{username=userInfo().username,projects,readIdentity=readWindowsIdentity}={}){
 if(sandboxAccount(username))return {role:'codex-sandbox',allowed:false};
 try{
  if(!projects){
   const config=await readFile(join(directory,'data-location.json'),'utf8').then(JSON.parse).catch(()=>null);
   projects=process.env.LAYERSCENE_EDITOR_ROOT||config?.directory||join(directory,'projects');
  }
  const info=await readIdentity(directory,typeof projects==='string'&&/^[A-Za-z]:[\\/]/.test(projects)?projects:undefined);
  if(!/^S-1-\d+(?:-\d+)+$/.test(info.sid)||/^S-1-5-(?:18|19|20)$/.test(info.sid))return {role:'system',allowed:false};
  const registration=()=>readFile(join(directory,'windows-session.json'),'utf8').then(JSON.parse,error=>{
   if(error.code!=='ENOENT')throw error;
   return undefined;
  });
  const hash=createHash('sha256').update(info.sid).digest('hex');
  const owned=record=>record?.schemaVersion===1&&record.owner===hash;
  const marker=await registration();
  const allowed=marker!==undefined?owned(marker):
   info.profileMatches===true&&info.privateOwner!=='other';
  const category=value=>['current','other','system'].includes(value)?value:'unknown';
  const state={role:allowed?'windows-user':'identity-mismatch',allowed,interactive:info.interactive===true,
   privateOwner:category(info.privateOwner),projectOwner:category(info.projectOwner)};
  // 同一进程的令牌不变。每次建立新连接时复核登记文件，兼容先启动再登记的安装过程。
  let registered=marker!==undefined;
  if(allowed)Object.defineProperty(state,'sameRegistration',{value:async()=>{
   try{
    const current=await registration();
    if(current===undefined)return !registered;
    registered=true;
    return owned(current);
   }catch{return false;}
  }});
  return state;
 }catch(error){
  return {role:'unverified',allowed:false,code:['EACCES','EPERM','ENOENT','ETIMEDOUT'].includes(error.code)?error.code:'IDENTITY_UNAVAILABLE'};
 }
}
