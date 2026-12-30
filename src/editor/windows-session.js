// 由当前用户的登录启动器调用。只读核对安装，不安装、切换、恢复任务或变更工程位置。
import {spawn} from 'node:child_process';
import {readFile,realpath,readdir,lstat} from 'node:fs/promises';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {get} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {pluginRoot} from './installation.js';
import {newer,sha,verifyManifest,verifyMarket,UpdateError,requireUpdate as check} from './plugin-release.js';

const {installationProbe,canvasHealth,editorDataRoot}=await import(new URL('windows-session.mjs',pluginRoot));

const read=async file=>JSON.parse(await readFile(file,'utf8'));
const optional=file=>read(file).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});

async function verifiedReceipt(updates,version){
 const recent=await read(join(updates,'switch.json'));
 const matches=item=>item?.phase==='已复验'&&item.target===version&&item.installed===version&&item.editor===version&&
  /^candidate-[a-z0-9]{6}$/i.test(item.id);
 if(matches(recent))return recent;
 // 取消、停止及回退都会占用全局回执。核实上一操作的终态后，再查找当前安装的独立成功回执。
 check(recent.installed===version&&recent.operationId&&/^switch-[\w-]+$/.test(relative(updates,recent.folder))&&
  !relative(recent.folder,await realpath(recent.folder)),'请核对上一次更新的安装记录。');
 if(['已取消','已停止'].includes(recent.phase)){
  const original=await read(join(recent.folder,'switch.json'));
  const ticket=recent.phase==='已取消'?await read(join(recent.folder,'cancelled.json')):
   await optional(join(recent.folder,'reconciled.json'))??await read(join(recent.folder,'finished.json'));
  const missing=path=>lstat(path).then(()=>false,error=>error.code==='ENOENT');
  check(ticket.operationId===recent.operationId&&ticket.folder===recent.folder&&
   JSON.stringify(original)===JSON.stringify(recent)&&await missing(join(recent.folder,'executing.json'))&&
   await missing(join(updates,'recovery.json')),'更新停止记录与原操作不一致，请核对安装。');
 }else{
  const recovery=await read(join(updates,'recovery.json'));
  check(recent.phase==='已回退'&&recent.rollback?.ok&&recent.editor===version&&
   recovery.version===version&&recovery.operationId===recent.operationId&&recovery.root===recent.recoveryRoot&&
   /^recovery-[\w-]+$/.test(relative(recent.folder,recovery.root))&&!relative(recovery.root,await realpath(recovery.root)),
   '回退记录与恢复保护不一致，请保留原工程和备份。');
 }
 for(const item of await readdir(updates,{withFileTypes:true})){
  if(!item.isDirectory()||!/^switch-[\w-]+$/.test(item.name))continue;
  const folder=join(updates,item.name);
  const receipt=await optional(join(folder,'switch.json'));
  if(matches(receipt)&&receipt.folder===folder)return receipt;
 }
 throw Error('请核对已安装版本的升级回执。');
}
async function releaseAfterSwitch({pin,root},version){
 const updates=join(root,'updates'),receipt=await verifiedReceipt(updates,version);
 const folder=join(updates,receipt.id);
 check(!relative(folder,await realpath(folder)),'候选目录含链接。');
 const proof=verifyManifest(await read(join(folder,'LayerScene-release.json')),pin);
 check(proof.metadata.productVersion===version&&proof.asset.sha256===receipt.sha256,'升级包与签名记录不符。');
 return verifyMarket({name:proof.asset.name,bytes:await readFile(join(folder,proof.asset.name))},proof).release;
}

export async function verifiedEditor(input){
 const {root,home,market,version,releaseDigest}=input;
 await requireIdle(root);
 const cache=join(home,'plugins/cache/layerscene-local/layerscene');
 check(isAbsolute(home)&&!relative(cache,await realpath(cache)),'安装位置含链接。');
 const entries=await readdir(cache,{withFileTypes:true});
 const [item]=entries;
 check(entries.length===1&&item.isDirectory()&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(item.name),'请核对唯一的正式版安装。');
 const directory=join(cache,item.name);
 let release;
 if(item.name===version){
  const bytes=await readFile(join(market,'release.json'));
  check(sha(bytes)===releaseDigest,'本机发行清单校验失败。');
  release=JSON.parse(bytes);
 }else{
  check(newer(item.name,version),'无法确认当前安装版本。');
  release=await releaseAfterSwitch(input,item.name);
 }
 check(release.productVersion===item.name,'运行清单与当前版本不符。');
 const expected=new Map(release.files.filter(file=>file.path.startsWith('layerscene/'))
  .map(file=>[file.path.slice('layerscene/'.length),file]));
 for(const path of ['runtime/node/node.exe','app/src/editor/start.js','plugin.json'])check(expected.has(path),'安装文件清单不完整。');
 for(const file of await readdir(directory,{recursive:true,withFileTypes:true})){
  if(file.isDirectory())continue;
  const path=join(file.parentPath,file.name);
  const name=relative(directory,path).replaceAll('\\','/');
  const match=expected.get(name);
  check(match&&file.isFile()&&expected.delete(name),'安装目录包含不明文件。');
  const bytes=await readFile(path);
  check(bytes.length===match.size&&sha(bytes)===match.sha256,'安装文件校验失败，请在安装器中修复。');
 }
 check(!expected.size,'安装文件缺失，请修复后继续。');
 const manifest=await read(join(directory,'plugin.json'));
 check(manifest.name==='layerscene'&&manifest.version===item.name,'请核对叠境安装版本。');
 return directory;
}

async function requireIdle(root){
 const pending=await lstat(join(root,'updates','active.json')).catch(error=>{
  if(error.code!=='ENOENT')throw error;
 });
 check(!pending,'升级仍在进行，请在原安装程序中继续。');
}

export function inspectCanvas(version,port=4325,probe,diagnostic=false){
 return new Promise((resolve,reject)=>{
  const request=get({host:'127.0.0.1',port,headers:probe?.headers,agent:false,signal:AbortSignal.timeout(2500)},response=>{
   response.resume();
   const headers=response.headers;
   if(response.statusCode!==200||headers['x-layerscene-canvas']!=='1')reject(Error('请核对编辑器端口。'));
   else if(headers['x-layerscene-version']!==version)reject(Error('请核对正在运行的编辑器版本。'));
   else try{
    const {state}=canvasHealth(headers,probe);
    if(headers['x-layerscene-registration']==='changed'||(state==='restricted')!==diagnostic||!headers['x-layerscene-account'])reject(Error('请核对正在运行的编辑器身份。'));
    else resolve(state);
   }catch(error){reject(error);}
  });
  request.on('error',error=>error.code==='ECONNREFUSED'?resolve(null):reject(error));
 });
}

export async function editorEnvironment(root,home,inherited,diagnostic=false){
 const env={...inherited,CODEX_HOME:home};
 for(const key of Object.keys(env))if(/^(?:NODE_OPTIONS$|NODE_PATH$|LAYERSCENE_)/i.test(key))delete env[key];
 if(diagnostic)return env;
 const launch=await read(join(root,'editor-launch.json')).catch(error=>{if(error.code!=='ENOENT')throw error;});
 const dataRoot=editorDataRoot(launch,inherited.LAYERSCENE_EDITOR_ROOT);
 if(dataRoot!==undefined)env.LAYERSCENE_EDITOR_ROOT=dataRoot;
 return env;
}

let stage='核对安装';
function startupFailure(error){
 const code=/^(?:E[A-Z0-9_]{1,40}|ABORT_ERR)$/.test(error.code)?error.code:null;
 const syscall=/^(?:open|read|lstat|stat|scandir|realpath|connect|spawn)$/.test(error.syscall)?error.syscall:null;
 const detail=[syscall,code].filter(Boolean).join(' ');
 const action=error instanceof UpdateError?error.message:
  stage==='核对现有画布'?'请保留现有服务，核对原登录用户、安装记录和画布版本。':
  stage==='核对数据位置'?'请核对原数据位置和本机启动记录。':
  '请保存工作后运行最新版叠境安装程序核对安装。';
 return stage+'失败'+(detail?'（'+detail+'）':'')+'。'+action;
}
async function start(){
 const [root,home,market,version,releaseDigest,pin,mode]=process.argv.slice(2);
 const diagnostic=mode==='feedback';
 const directory=await verifiedEditor({root,home,market,version,releaseDigest,pin});
 const installed=basename(directory);
 const inspect=()=>inspectCanvas(installed,4325,installationProbe({directory,privateDirectory:root}),diagnostic);
 stage='核对现有画布';
 const running=await inspect();
 if(running)return running;
 stage='核对数据位置';
 const env=await editorEnvironment(root,home,process.env,diagnostic);
 await requireIdle(root);
 stage='启动本机编辑器';
 const child=spawn(join(directory,'runtime/node/node.exe'),[join(directory,'app/src/editor/start.js'),...(diagnostic?['--feedback-only']:[])],{
  cwd:directory,detached:true,windowsHide:true,stdio:'ignore',env
 });
 await new Promise((ok,fail)=>{child.once('error',fail);child.once('spawn',ok);});
 child.unref();
 const deadline=Date.now()+25000;
 while(Date.now()<deadline){
  await delay(200);
  const state=await inspect();
  if(state)return state;
  if(child.exitCode!==null||child.signalCode)break;
 }
 throw Error('未核对到当前用户的编辑器，请在安装器中修复。');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{if(await start()!=='ready')process.exitCode=2;}
 catch(error){console.error('LayerScene '+startupFailure(error));process.exitCode=1;}
}
