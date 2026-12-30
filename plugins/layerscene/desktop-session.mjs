import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {userInfo} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {sandboxAccount} from './windows-session.mjs';

const id=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function valid({desktopPipe,callerThreadId}={}){
 return typeof desktopPipe==='string'&&/^\\\\\.\\pipe\\codex-app-tools[-._a-z0-9]{0,120}$/i.test(desktopPipe)&&
  typeof callerThreadId==='string'&&id.test(callerThreadId);
}

// 登录启动的编辑器没有继承 Codex 桌面环境。只在同一用户、同一登录会话和同一权限级别内
// 转交宿主给插件的本机管道名称和调用者标识。使用一次性挑战，数据只在进程内存中存在。
async function exchange(kind,challenge,input){
 const script=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$actor=[Security.Principal.WindowsIdentity]::GetCurrent()
if($actor.IsSystem -or $actor.Name -match '\\CodexSandbox(Online|Offline)$'){exit 1}
$principal=[Security.Principal.WindowsPrincipal]::new($actor)
$admin=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$session=[Diagnostics.Process]::GetCurrentProcess().SessionId
if($session -le 0){exit 1}
$key=[Text.Encoding]::UTF8.GetBytes("LayerScene-Desktop/$session/$admin/"+$env:LAYERSCENE_CHALLENGE)
$data=[Convert]::FromBase64String($env:LAYERSCENE_OFFER)
$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
if($env:LAYERSCENE_EXCHANGE -eq 'seal'){
 $output=[Security.Cryptography.ProtectedData]::Protect($data,$key,$scope)
}else{
 $output=[Security.Cryptography.ProtectedData]::Unprotect($data,$key,$scope)
}
[Console]::Write([Convert]::ToBase64String($output))`;
 const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const {stdout}=await promisify(execFile)(exe,['-NoProfile','-NonInteractive','-Command',script],{
  windowsHide:true,timeout:6000,maxBuffer:16384,env:{...process.env,LAYERSCENE_EXCHANGE:kind,
   LAYERSCENE_CHALLENGE:challenge,LAYERSCENE_OFFER:input}
 });
 return stdout.trim();
}
export async function sealDesktopOffer(challenge,{env=process.env,username=userInfo().username}={}){
 const value={desktopPipe:env.CODEX_APP_TOOLS_PIPE_PATH,callerThreadId:env.CODEX_THREAD_ID};
 if(process.platform!=='win32'||!id.test(challenge)||sandboxAccount(username)||!valid(value))return null;
 const proof=await exchange('seal',challenge,Buffer.from(JSON.stringify(value)).toString('base64'));
 return {proof};
}
export function createDesktopOffer(connect){
 let key=randomUUID(),until=Date.now()+60000,busy=false;
 function challenge(){
  if(key&&Date.now()>until&&!busy){key=randomUUID();until=Date.now()+60000;}
  return key;
 }
 async function accept(input){
  if(!key||busy||Date.now()>until||typeof input?.proof!=='string'||input.proof.length>8192||
     !/^[A-Za-z0-9+/]+={0,2}$/.test(input.proof)||Object.keys(input).length!==1)return false;
  busy=true;
  try{
   const bytes=await exchange('open',key,input.proof);
   const {desktopPipe,callerThreadId}=JSON.parse(Buffer.from(bytes,'base64'));
   if(!valid({desktopPipe,callerThreadId})||Date.now()>until||!await connect({desktopPipe,callerThreadId}))return false;
   key=null;
   return true;
  }catch{return false;}
  finally{busy=false;}
 }
 return {challenge,accept};
}
