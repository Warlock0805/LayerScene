import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ProjectError} from './project-service.js';

const execute=promisify(execFile);
const fail=(message,status=422)=>{throw new ProjectError(message,status);};
export const clientCapabilityNames={open:'打开客户端',prefill:'新聊天预填',login:'登录状态',identity:'真实聊天身份',message:'消息投递',imageRead:'图片读取',imageGeneration:'生图契约',fileAccess:'工程文件访问',callback:'结果回写'};
// 仅查询当前系统注册及指定程序元数据，不执行客户端、读取数据库或更改设置。
async function powershell(script,env={}){const {stdout}=await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:10000,maxBuffer:128*1024,env:{...process.env,...env}});return JSON.parse(stdout.replace(/^\uFEFF/,''));}
export async function discoverCodexProgram(){
 if(process.platform!=='win32')return null;
 return powershell(`$ErrorActionPreference='Stop'; $key='Registry::HKEY_CLASSES_ROOT\\codex\\shell\\open\\command'; if(!(Test-Path -LiteralPath $key)){ Write-Output 'null'; exit }; $command=(Get-Item -LiteralPath $key).GetValue(''); if($command -match '^"([^\"]+\\.exe)"'){ $Matches[1] | ConvertTo-Json -Compress } else { Write-Output 'null' }`);
}
export async function inspectCodexProgram(executable){
 if(process.platform!=='win32')fail('当前平台尚未提供只读程序身份核验，请使用受支持的客户端检查方式。',503);
 const metadata=await powershell(`$ErrorActionPreference='Stop'; $item=Get-Item -LiteralPath $env:LAYERSCENE_CLIENT_PROGRAM; if($item.PSIsContainer -or $item.Extension -ne '.exe'){throw '需要客户端程序'}; Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1') -ErrorAction Stop; $sig=Get-AuthenticodeSignature -LiteralPath $item.FullName; @{executable=$item.FullName; version=$item.VersionInfo.ProductVersion; product=$item.VersionInfo.ProductName; publisher=$sig.SignerCertificate.Subject; signature=[string]$sig.Status} | ConvertTo-Json -Compress`,{LAYERSCENE_CLIENT_PROGRAM:executable}).catch(()=>fail('客户端程序检查失败，请核对程序位置、文件访问权限及系统核验环境后重新检查。',503));
 if(metadata.signature!=='Valid'||!/codex/i.test(metadata.product??'')||!/(OpenAI|Microsoft Corporation)/i.test(metadata.publisher??''))fail('程序身份尚未通过Codex产品与有效发布者签名核验，请选择正式客户端并重新检查。');
 const registered=await discoverCodexProgram();
 return {executable:metadata.executable,version:metadata.version,versionSource:'program-file',identity:metadata.product+'|'+metadata.publisher,reachable:true,capabilities:{open:{status:registered?.toLowerCase()===metadata.executable.toLowerCase()?'verified':'unavailable',detail:registered?.toLowerCase()===metadata.executable.toLowerCase()?'已核对系统 codex:// 注册与此程序一致；打开仅在明确绑定时执行。':'系统 codex:// 未关联此程序，请在客户端或系统设置中修复后重新检查。'}}};
}

export function createClientConnection({privateDirectory=join(process.env.LOCALAPPDATA||join(homedir(),'AppData','Local'),'LayerScene'),discover=discoverCodexProgram,inspectProgram=inspectCodexProgram,now=()=>Date.now()}={}){
 const configFile=join(privateDirectory,'client-connection.json');let configuration,lastResult,busy=false;
 const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 const unknown=()=>Object.fromEntries(Object.keys(clientCapabilityNames).map(id=>[id,{status:'unknown',detail:'尚未取得当前客户端的适用证据。'}]));
 async function load(){if(configuration!==undefined)return;try{const candidate=JSON.parse(await readFile(configFile,'utf8'));if(candidate.schemaVersion!==1||!isAbsolute(candidate.executable)||!Number.isInteger(candidate.generation))throw new Error('format');configuration=candidate;}catch(error){if(error.code!=='ENOENT')fail('本机连接配置无法读取，请核对配置目录权限及配置版本；原文件已保留。',503);configuration=null;}}
 async function save(value){const temporary=configFile+'.'+randomUUID()+'.tmp';try{await mkdir(privateDirectory,{recursive:true,mode:0o700});await writeFile(temporary,JSON.stringify(value),{flag:'wx',mode:0o600});await rename(temporary,configFile);}catch{await rm(temporary,{force:true}).catch(()=>{});fail('连接设置未保存，请检查本机配置目录权限及磁盘空间；原有效配置保持不变。',503);}}
 async function check(executable,shouldSave=false){
  if(busy)fail('连接检查或保存正在进行，请稍后核对原操作。',409);busy=true;
  try{await load();executable??=configuration?.executable??await discover();
   if(!executable){lastResult={status:'unconfigured',message:'自动定位尚未取得可核验的Codex程序位置，请手动填写已安装程序的完整路径并验证保存，或重新检查。',client:null,capabilities:unknown(),saved:false,generation:configuration?.generation??0,checkedAt:new Date(now()).toISOString()};return lastResult;}
   if(typeof executable!=='string'||!isAbsolute(executable))fail('请填写客户端程序的完整绝对路径。');
   const result=await inspectProgram(executable);
   if(!result?.reachable)fail('客户端程序不可达，请确认文件存在及访问权限后重新选择。',503);
   if(result.compatible===false)fail('客户端版本或接口不兼容，请更新到支持当前动作的正式版本后重新检查。');
   if(typeof result.identity!=='string'||!result.identity.trim())fail('客户端程序身份尚未核实，请选择正式客户端并重新检查。');
   if(typeof result.version!=='string'||!result.version.trim())fail('无法核实客户端版本，请修复客户端安装后重新检查。');
   const capabilities=unknown();for(const id of Object.keys(capabilities)){const item=result.capabilities?.[id];if(item&&['verified','unknown','unavailable'].includes(item.status))capabilities[id]={status:item.status,detail:String(item.detail??'')};}
   const checkedAt=new Date(now()).toISOString(),identity=fingerprint(result.identity),permissionIdentity=result.permissionIdentity===undefined?(configuration?.permissionIdentity??null):fingerprint(result.permissionIdentity);
   const generation=configuration?configuration.generation+(configuration.identity!==identity||configuration.permissionIdentity!==permissionIdentity?1:0):1;
   const versionSource=['program-file','application'].includes(result.versionSource)?result.versionSource:'unknown';
   const candidate={schemaVersion:1,executable:result.executable??executable,identity,permissionIdentity,generation,version:result.version,versionSource,checkedAt};
   if(shouldSave||configuration){await save(candidate);configuration=candidate;}
   lastResult={status:capabilities.open.status==='verified'?'partial':'unavailable',message:capabilities.open.status==='verified'?'客户端打开能力已核实；其余功能按下列证据使用。请在绑定项目流程中核验真实归属。':'客户端已定位；请按分项结果恢复当前动作所需能力。',client:{executable:candidate.executable,version:result.version,versionSource},capabilities,saved:!!configuration,generation:configuration?.generation??0,checkedAt};return lastResult;
  }catch(error){if(shouldSave)throw error;return {status:'unavailable',message:error.status?error.message:'客户端检查失败，请核对程序位置、安装与访问权限后重新检查。',client:null,capabilities:unknown(),saved:!!configuration,generation:configuration?.generation??0,checkedAt:new Date(now()).toISOString()};}finally{busy=false;}
 }
 async function requireCapability(id){const state=await check();if(state.capabilities[id]?.status!=='verified')fail(state.message+' '+(state.capabilities[id]?.detail??''),503);return state;}
 return {knownGeneration:()=>configuration?.generation??0,check:()=>check(),select:executable=>check(executable,true),requireCapability,async prepareOpen(){await load();if(configuration)await requireCapability('open');},async getConnectionGeneration(){await load();return configuration?.generation??0;}};
}
