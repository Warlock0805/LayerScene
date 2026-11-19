import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir, open, readFile, rename, rm, stat} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join, relative, resolve, isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {subscriptionError} from './subscription-provider.js';

const run = promisify(execFile);

function defaultPrivateDirectory() {
 if (process.platform==='win32') return join(process.env.LOCALAPPDATA||join(homedir(),'AppData','Local'),'LayerScene');
 if (process.platform==='darwin') return join(homedir(),'Library','Application Support','LayerScene');
 return join(process.env.XDG_DATA_HOME||join(homedir(),'.local','share'),'LayerScene');
}

async function protectWindows(value, action) {
 const script = `
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Security
 $data=[Convert]::FromBase64String([Console]::In.ReadToEnd())
 $result=[System.Security.Cryptography.ProtectedData]::${action}($data,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
 [Console]::Write([Convert]::ToBase64String($result))
 `;
 const result = run('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:10000,maxBuffer:4*1024*1024});
 result.child.stdin.on('error',()=>{});
 result.child.stdin.end(value);
 return (await result).stdout.trim();
}

export function createSubscriptionStore({privateDirectory=defaultPrivateDirectory(),projectRoot}) {
 const directory = join(resolve(privateDirectory),'.subscription');
 const path = join(directory,'connection.json'),usagePath=join(directory,'usage.json');
 const projectPath = relative(resolve(projectRoot),directory);
 const storageFailure = ()=>subscriptionError('subscription-storage-unavailable','无法读取或保存本机订阅设置，请检查当前系统用户和本机配置目录。',503);
 function assertSeparate() {
  if (projectPath==='' || (!isAbsolute(projectPath) && projectPath!=='..' && !projectPath.startsWith(process.platform==='win32'?'..\\':'../'))) throw storageFailure();
 }
 async function read() {
  assertSeparate();
  let raw;
  try {
   if (process.platform!=='win32') {
    const info = await stat(path);
    if (info.uid!==process.getuid() || (info.mode&0o077)) throw storageFailure();
   }
   raw = await readFile(path,'utf8');
  } catch (error) {
   if (error.code==='ENOENT') return {version:1, accounts:[], activeId:null};
   throw storageFailure();
  }
  try {
   const plaintext = process.platform==='win32'?Buffer.from(await protectWindows(raw,'Unprotect'),'base64').toString('utf8'):raw;
   const data = JSON.parse(plaintext);
   if (data?.version!==1 || typeof data.hostId!=='string' || !Array.isArray(data.accounts)) throw storageFailure();
   return data;
  } catch {throw storageFailure();}
 }
 async function readUsage() {
  assertSeparate();
  try{
   const value=JSON.parse(await readFile(usagePath,'utf8'));
   if(value?.version!==1||!Array.isArray(value.accounts))throw storageFailure();
   return value;
  }catch(error){
   if(error.code==='ENOENT')return {version:1,accounts:[]};
   throw storageFailure();
  }
 }
 async function writeFile(destination,data,protect) {
  assertSeparate();
  const temporary = destination+'.'+randomUUID()+'.tmp';
  try {
   const plaintext = JSON.stringify(data);
   const payload = protect&&process.platform==='win32'?await protectWindows(Buffer.from(plaintext).toString('base64'),'Protect'):plaintext;
   await mkdir(directory,{recursive:true,mode:0o700});
   const file = await open(temporary,'wx',0o600);
   try {await file.writeFile(payload);await file.sync();}
   finally {await file.close();}
   await rename(temporary,destination);
  } catch {
   await rm(temporary,{force:true}).catch(()=>{});
   throw storageFailure();
  }
 }
 function usageOutcomePath({accountId,projectId,requestId}) {
  const key=createHash('sha256').update(JSON.stringify([accountId,projectId,requestId])).digest('hex');
  return join(directory,'usage-outcome-'+key+'.json');
 }
 async function readUsageOutcome(selectors) {
  assertSeparate();
  try{
   const saved=JSON.parse(await readFile(usageOutcomePath(selectors),'utf8'));
   if(saved.version===1&&Object.keys(selectors).every(field=>saved[field]===selectors[field]))return saved;
  }catch{}
  return null;
 }
 return {read,write:data=>writeFile(path,data,true),readUsage,writeUsage:data=>writeFile(usagePath,data,false),
  readUsageOutcome,writeUsageOutcome:data=>writeFile(usageOutcomePath(data),{version:1,...data},false)};
}
