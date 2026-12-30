import {basename,dirname,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const same=(a,b)=>!!a&&!!b&&!relative(a,b);
function check(value,message){if(!value)throw Error(message);}
export function setupAction({version,root,market,target,verifiedMarket}){
 // 首次安装在登记市场后中断。只允许复用本次验签且路径精确匹配的市场。
 if(!version&&(!market||same(market,verifiedMarket)&&same(dirname(market),join(root,'markets'))&&
  basename(market).slice(0,-9)===target&&/-[a-f0-9]{8}$/.test(basename(market))))return 'install';
 check(/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(version),'无法确认版本，请核对原来源。');
 check(market&&(same(market,join(root,'updates','markets',version))||
  same(dirname(market),join(root,'markets'))&&basename(market).slice(0,-9)===version&&/-[a-f0-9]{8}$/.test(basename(market))),
  '已有其他来源的叠境，请保留原安装，从原版「关于叠境」检查更新或联系维护者。');
 const parts=target.split('.').map(Number);
 const delta=version.split('.').map((v,i)=>Number(v)-parts[i]).find(n=>n);
 check(!(delta>0),'已安装更高版本，无法自动降级。请使用较新的安装器。');
 return delta?'upgrade':'repair';
}

import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir,readFile,writeFile,rename,realpath,statfs,cp,mkdtemp,readdir} from 'node:fs/promises';
import {createServer} from 'node:net';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';


// 0.1.29 只有窗口接口。安装器只应答自己注册的窗口，其他窗口必须各自确认。
export async function legacySwitch(api,id){
 const windowId=randomUUID();
 await api('window',{windowId});
 let done=false,accepted=false;
 const confirmation=api('switch',{windowId,id,confirmed:true}).then(value=>{accepted=true;return value;});
 // 允许在轮询过程中收到切换失败。
 confirmation.then(()=>done=true,()=>done=true);
 try{
  do{
   let state;
   try{state=await api('window',{windowId});}catch{break;}
   if(state.challenge){
    await api('window',{windowId,challenge:state.challenge,blocked:false});break;
   }
   if(!done)await delay(100);
  }while(!done);
  return await confirmation;
 }finally{
  if(!accepted)await api('window',{windowId,leave:true}).catch(()=>{});
 }
}


// 旧版的来源证明取自使用固定公钥验签的市场包内 release.json。
const historical=new Map([
 ['0.1.27',['4ed9e088c5455b0085ebeface91987682570ce29164d7126ea85e855d273550c']],
 ['0.1.28',['f12ed576113ce249e071daf51ee0e487c82baeeec32a1190883340476135d03e',
  'fa498422b07a7b31539b4a78b802198cc0da5b8d5b8df8adef94b687e6e237ab']],
 ['0.1.29',['0f3d438cb38de8e2062916f7f5c04c31d330d32f872097a867e52847ebf4e21b']],
 ['0.1.31',['447588f7c57b289b082706063536536ed42093e8397773126e9329b892991754']]
]);
const legacyWindows=version=>historical.has(version)&&version!=='0.1.31';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const optional=async file=>readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
const readJson=async file=>JSON.parse(await optional(file));
const origin='http://127.0.0.1:4325/';
const progress=message=>console.log(message);
export async function runningCanvas(version,expectedRoot,request=fetch,{probe,privateDirectory,recoveryPlan,recoverStartup=false,migrateMcp=false}={}){
 if(recoveryPlan){
  const {folder,current}=recoveryPlan;
  check(current===version&&same(privateDirectory,recoveryPlan.privateDirectory)&&
   /^switch-[\w-]+$/.test(relative(join(privateDirectory,'updates'),folder))&&
   typeof expectedRoot==='string'&&/^recovery-[A-Za-z0-9]{6}$/.test(relative(folder,expectedRoot)),
   '回退服务与原计划不符，已保留原安装和备份。');
  privateDirectory=join(folder,'private');
 }
 const response=await request(origin,{headers:probe?.headers,redirect:'error',signal:AbortSignal.timeout(4000)});
 check(response.ok&&response.headers.get('X-LayerScene-Canvas')==='1'&&response.headers.get('X-LayerScene-Version')===version,
  '4325 端口已有其他服务，已保留现场。请保存工程并核对服务来源。');
 probe?.verify(response.headers);
 const token=(await response.text()).match(/name="editor-token" content="([^"]+)"/)?.[1];
 check(token,'无法核对编辑器身份。');
 const state=await request(origin+'api/data-location',{headers:{'X-LayerScene-Token':token},redirect:'error',signal:AbortSignal.timeout(5000)});
 const location=state.ok?await state.json():null;
 // 这两个正式版只在启动初始化时置为 unavailable，运行中丢失磁盘会保留 ready。
 // 还须核对正式来源、系统进程和旧服务自己的工程摘要，单独的 HTTP 503 不能授权结束进程。
 if(recoverStartup&&!probe&&!recoveryPlan&&['0.1.29','0.1.31'].includes(version)&&location?.status==='unavailable'){
  check(!response.headers.get('X-LayerScene-Handoff')&&!location.pendingDirectory&&location.identity?.allowed!==false&&
   ['configuration','default','environment'].includes(location.source)&&same(location.privateDirectory,privateDirectory)&&
   typeof location.currentDirectory==='string'&&(!expectedRoot||same(expectedRoot,location.currentDirectory)),
   '旧服务的安装账号、工程位置或迁移状态无法核对，原服务已保留。请先核对原配置。');
  const projects=await request(origin+'api/projects',{headers:{'X-LayerScene-Token':token},redirect:'error',signal:AbortSignal.timeout(5000)});
  await projects.body?.cancel();
  check(projects.status===503,'旧服务的工程状态发生变化，已保留现场，请重新核对。');
  return {startupUnavailable:true,version,stamp:hash(JSON.stringify([version,token,location])),summary:()=>api('status',{})};
 }
 check(state.status!==503&&location?.status!=='unavailable'&&location?.identity?.allowed!==false,
  '旧版编辑器无法访问用户工程，已保留原服务。请保存工作并重启 Windows，登录后先运行本安装程序，再打开 Codex。');
 if(!probe&&privateDirectory&&(recoveryPlan||location?.privateDirectory))
  check(same(location.privateDirectory,privateDirectory),'当前编辑器与安装账号的用户配置位置不符，请保留原服务并切换回原登录用户。');
 check(location?.status==='ready'&&(!expectedRoot||same(location.currentDirectory,expectedRoot)),'当前编辑器工程位置不符，请保留窗口并核对。');
 // 旧版在线切换器要求旧 command，无法接收使用相对路径的新版。由安装器在用户确认后接手。
 if(migrateMcp&&!recoveryPlan&&['0.1.29','0.1.31','0.1.35'].includes(version)){
  check(!response.headers.get('X-LayerScene-Handoff')&&!location.pendingDirectory&&same(location.privateDirectory,privateDirectory)&&
   ['configuration','default','environment'].includes(location.source),'旧编辑器正在交接或位置不符，请保留原服务。');
  return {migrateMcp:true,version,stamp:hash(JSON.stringify([version,token,location])),summary:()=>api('status',{})};
 }
 return api;
 async function api(action,input){
  const result=await request(origin+'api/updates/'+action,{method:'POST',redirect:'error',headers:{'X-LayerScene-Token':token,
   'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(900000)});
  const value=await result.json();
  check(result.ok,value.error??'原编辑器无法完成预检。');
  return value;
 }
}
export async function verifyEditorRestart(previous,inspect,candidate){
 const latest=await inspect();
 check((previous?.startupUnavailable&&latest?.startupUnavailable||previous?.migrateMcp&&latest?.migrateMcp)&&previous.stamp===latest.stamp,
  '旧服务或数据位置发生变化，请重新核对。');
 const state=await latest.summary();
 const match=state?.staged?.find(item=>item.id===candidate.id);
 check(state?.currentVersion===previous.version&&match?.metadata?.productVersion===candidate.release.productVersion&&
  match.metadata.commit===candidate.release.commit&&(previous.version==='0.1.29'||match.sha256===candidate.sha256)&&
  Array.isArray(state.unsaved)&&Array.isArray(state.tasks),'旧版编辑器未能确认升级包、未保存内容和任务，已保留现场。');
 check(!state.unsaved.length&&!state.tasks.length,'旧版编辑器仍有未保存内容或任务，请保留原服务，处理后再升级。');
}

export function sameReleasePayload(before,after){
 return /^[0-9a-f]{40}$/.test(before?.commit)&&/^[0-9a-f]{40}$/.test(after?.commit)&&
  JSON.stringify({...before,commit:after.commit})===JSON.stringify(after);
}

async function reservePort(){
 const socket=createServer(c=>c.destroy());
 return new Promise((accept,reject)=>{
  socket.once('error',err=>err.code==='EADDRINUSE'?accept(null):reject(err));
  socket.listen(4325,'127.0.0.1',()=>accept(()=>new Promise(done=>socket.close(done))));
 });
}

async function plainFiles(dir){
 check(same(await realpath(dir),dir),'来源目录含链接，请先核对。');
 const names=new Set();
 for(const entry of await readdir(dir,{recursive:true,withFileTypes:true})){
  if(entry.isDirectory())continue;
  check(entry.isFile(),'来源包含特殊文件，请先核对。');
  names.add(relative(dir,join(entry.parentPath,entry.name)).split(sep).join('/'));
 }
 return names;
}
export async function verifyOrigin({market,version,root,releaseSha,archiveSha,zipFiles}){
 const names=await plainFiles(market);
 check(names.delete('release.json'),'原来源缺少发布记录。');
 const source=await readFile(join(market,'release.json'));
 const meta=JSON.parse(source);
 const expected=historical.get(version)??[releaseSha];
 check(meta.productVersion===version&&expected.includes(hash(source))&&
  (same(market,join(root,'updates','markets',version))||same(market,join(root,'markets',version+'-'+meta.commit.slice(0,8)))),
  '无法确认现有安装的正式发布来源，请核对来源，保留原安装。');
 const archive=[];
 for(const file of meta.files){
  check(names.delete(file.path),'原来源文件清单不符。');
  const content=await readFile(join(market,file.path));
  check(hash(content)===file.sha256,'原市场文件校验未通过，请保留原版本并核对来源。');
  if(archiveSha)archive.push([file.path,content]);
 }
 check(!names.size,'原来源包含未核验的额外文件。');
 if(archiveSha){
  archive.push(['release.json',source]);
  const packed=zipFiles(archive);
  check(hash(packed)===archiveSha,'本机来源与签名发布包不符。');
  return packed;
 }
}

// 0.1.29 没有在交接锁中记录进程号。只在确认备份中的切换程序已经退出后接续。
async function legacyWorkerStopped(folder){
 const binary=join(folder,'layerscene/runtime/node/node.exe');
 const shell=join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const {stdout}=await promisify(execFile)(shell,['-NoProfile','-NonInteractive','-Command',
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process -ErrorAction Stop | Where-Object ProcessName -eq node | ForEach-Object { if (!$_.MainModule.FileName) { throw "unknown" }; $_.MainModule.FileName }'],
  {windowsHide:true,timeout:10000});
 return !stdout.trim().split(/\r?\n/).some(path=>same(path,binary));
}

export function editorEnvironment(env,temporaryCli){
 const result={...env};
 if(temporaryCli)delete result.LAYERSCENE_CODEX_EXECUTABLE;
 return result;
}

const checkpointId=(home,current,id,sha256)=>hash(JSON.stringify([home,current,id,sha256])).slice(0,32);
async function switchFolders(directory){
 return (await readdir(directory,{withFileTypes:true})).filter(e=>e.isDirectory()&&/^switch-[A-Za-z0-9]{6}$/.test(e.name)).map(e=>e.name);
}
const prefix=(bytes,text)=>Buffer.from(text).subarray(0,bytes.length).equals(bytes);
function partialTicket(plan,raw,ticket){
 const folder=JSON.stringify({folder:plan.folder});
 if(legacyWindows(plan.current))return prefix(raw,folder);
 const first=folder.slice(0,-1)+',"worker":';
 if(prefix(raw,first))return true;
 const value=raw.toString();
 if(!value.startsWith(first))return false;
 let rest=value.slice(first.length);
 for(const field of [',"owner":',',"operationId":']){
  const digits=rest.match(/^[1-9]\d{0,9}/)?.[0];
  if(!digits)return false;
  rest=rest.slice(digits.length);
  if(field.startsWith(rest))return true;
  if(!rest.startsWith(field))return false;
  rest=rest.slice(field.length);
 }
 return (JSON.stringify(ticket.operationId)+',"planHash":"'+ticket.planHash+'"}').startsWith(rest);
}

// 旧版直接写入活动文件。只有本次 EXE 检查点之后唯一的新备份才可作为交接依据。
// 这里只读，直到核实名下插件、安装包、目录、配置及原工作进程后才发布新交接。
export async function interruptedHandoff({directory,home,target,sha256}){
 const lock=join(directory,'active.json'),raw=await optional(lock);
 if(!raw)return null;
 try{JSON.parse(raw);return null;}catch{}
 const message='旧版交接文件不完整，请保留现场并核对原安装、操作编号和备份。';
 check(raw.length<8192&&same(await realpath(lock),lock)&&!await optional(join(directory,'recovery.json')),message);
 const folders=await switchFolders(directory),matches=[];
 for(const name of await readdir(directory)){
  if(!/^legacy-[a-f0-9]{32}\.json$/.test(name))continue;
  const mark=await readJson(join(directory,name));
  if(!historical.has(mark?.current)||mark.target!==target||mark.sha256!==sha256||!same(mark.home,home)||
    name!=='legacy-'+checkpointId(home,mark.current,mark.id,sha256)+'.json'||!Array.isArray(mark.folders))continue;
  const added=folders.filter(f=>!mark.folders.includes(f));
  if(added.length!==1)continue;
  const folder=join(directory,added[0]),file=join(folder,'plan.json');
  const plan=await readJson(file);
  if(!plan||plan.id!==mark.id||plan.current!==mark.current)continue;
  check(!plan.migrated&&same(file,await realpath(file))&&same(plan.home,home)&&plan.version===target&&
   same(plan.root,mark.root)&&same(plan.privateDirectory,dirname(directory))&&same(plan.previous,mark.previous)&&
   same(plan.folder,folder)&&same(plan.old,join(home,'plugins/cache/layerscene-local/layerscene',plan.current))&&
   same(plan.backup,join(folder,'layerscene'))&&same(plan.target,join(directory,'markets',target)),message);
  const legacy=legacyWindows(plan.current);
  check(legacy?!plan.operationId:plan.operationId&&plan.operationId===mark.operationId&&plan.sha256===sha256,message);
  for(const state of ['switch','cancelled','finished','executing','reconciled']){
   check(!await optional(join(folder,state+'.json')),message);
  }
  const ticket=legacy?{folder}:{folder,operationId:plan.operationId,planHash:hash(JSON.stringify(plan))};
  check(partialTicket(plan,raw,ticket),message);
  matches.push({raw,ticket});
 }
 check(matches.length===1,message);
 return matches[0];
}

export function resumeExecution(plan,raw){
 // 0.1.29 的活动记录本身代表可能已开始切换。迁移后即使执行记录尚未写出也要核对现场。
 return !!raw||legacyWindows(plan.current)&&(!plan.operationId||!!plan.migrated);
}
export function partialExecution(plan,raw,phase){
 if(!raw)return false;
 const content=JSON.stringify({operationId:plan.operationId});
 if(raw.equals(Buffer.from(content)))return false;
 check(plan.current==='0.1.31'&&!plan.migrated&&phase==='已受理'&&plan.operationId&&prefix(raw,content),
  '原执行记录与本次操作不符，请保留备份并核对。');
 return true;
}

// 正式发布的 0.1.35 首版 ZIP 与包内 release.json 摘要。原始签名仍须由同一可信指纹验证。
const firstArchive='ff766ac18359390178be12ee762caa59059bc4abc23e860c92dbbe35db8381ef';
const firstRelease='9423ab879d1c594e02196440d8e03b26ab24d6cedbb39b5c487aee68d08fdf1f';
const proofPath=(directory,version,suffix='')=>join(directory,'verified-'+version+suffix+'.json');
export async function versionProof(directory,version,releaseSha){
 const prior=await readJson(proofPath(directory,version));
 if(prior?.releaseSha===releaseSha)return prior;
 return readJson(proofPath(directory,version,'-'+releaseSha));
}
export async function rememberPackage(directory,version,retained,createUpdateFile){
 const {files,envelope,priorSeal}=retained;
 const releaseSha=hash(files.get('release.json'));
 const original=proofPath(directory,version),raw=await optional(original);
 const conflict='同一版本的本机发布证明冲突。';
 check((raw&&hash(raw))===priorSeal,conflict);
 if(raw&&JSON.parse(raw).releaseSha===releaseSha)return;
 // 首版预检和画布实际交接可能使用不同提交，旧的有效证明仍需留给原安装。
 const path=raw?proofPath(directory,version,'-'+releaseSha):original;
 const expected=JSON.stringify({manifest:envelope,releaseSha});
 const found=await optional(path);
 if(found)check(found.equals(Buffer.from(expected)),conflict);
 else await createUpdateFile(path,expected);
}
export async function retainedPackage({directory,market,verified,bytes,envelope,pin,verifyManifest,verifyMarket,zipFiles,readActive,current,previous}){
 const {asset,metadata}=verified;
 const {files,release}=verifyMarket({name:asset.name,bytes},verified);
 const version=metadata.productVersion;
 const raw=await optional(proofPath(directory,version));
 const result={asset,files,bytes,envelope,market,priorSeal:raw&&hash(raw)};
 function restore(manifest,id){
  const proof=verifyManifest(manifest,pin);
  if(proof.asset.sha256===asset.sha256)return {digest:hash(files.get('release.json')),open:()=>result};
  check(sameReleasePayload(proof.metadata,metadata),'同版本发布内容不同，原安装已保留，请核对原签名清单。');
  const root=dirname(directory),source=join(root,'markets',version+'-'+proof.metadata.commit.slice(0,8));
  function verifiedOriginal(packed){
   const original=verifyMarket({name:proof.asset.name,bytes:packed},proof);
   return {...result,asset:proof.asset,files:original.files,bytes:packed,envelope:manifest,market:source};
  }
  // 首版 0.1.35 的目录初始化文件与重发版不同。只按独立签名和已发布的精确摘要复用原件。
  if(version==='0.1.35'&&proof.asset.sha256===firstArchive){
   return {digest:firstRelease,async open(staged){
    const candidate=id&&await optional(join(directory,id,proof.asset.name));
    if(candidate)return verifiedOriginal(candidate);
    const original=staged??(same(previous,join(directory,'markets',version))?previous:source);
    const packed=await verifyOrigin({market:original,version,root,releaseSha:firstRelease,archiveSha:firstArchive,zipFiles});
    return verifiedOriginal(packed);
   }};
  }
  const archive=new Map(files);
  archive.set('release.json',Buffer.from(JSON.stringify({...release,commit:proof.metadata.commit},null,2)+'\n'));
  const original=verifiedOriginal(zipFiles(archive));
  return {digest:hash(original.files.get('release.json')),open:()=>original};
 }
 const prior=raw&&JSON.parse(raw);
 const first=prior&&restore(prior.manifest);
 if(raw)check(first&&prior.releaseSha===first.digest,'同版本原始清单记录不符，请核对安装。');
 // 旧版的预检可能只留下签名记录。新发起的升级使用本次市场，已受理的操作继续使用原候选。
 const active=await readActive?.(directory);
 if(!active&&(readActive||current&&current!==version)){
  // 市场先于备份和交接锁落盘。锁尚未发布或写入中断时，用目标清单区分两份同版签名。
  const staged=join(directory,'markets',version);
  const present=await optional(join(staged,'release.json'));
  if(present){
   const digest=hash(present);
   if(digest===hash(files.get('release.json')))return result;
   if(digest===first?.digest)return first.open(staged);
   // 从画布发起的更新可能只有本机候选，没有 EXE 预检证明。
   if(version==='0.1.35'&&digest===firstRelease){
    for(const entry of await readdir(directory,{withFileTypes:true})){
     if(!entry.isDirectory()||!/^candidate-[a-z0-9]{6}$/i.test(entry.name))continue;
     const manifest=await readJson(join(directory,entry.name,'LayerScene-release.json')).catch(()=>null);
     if(!manifest)continue;
     let proof;
     try{proof=verifyManifest(manifest,pin);}catch{continue;}
     if(proof.asset.sha256===firstArchive)return restore(manifest,entry.name).open(staged);
    }
   }
   throw Error('同版本市场来源冲突，已保留原目录和备份，请核对签名记录。');
  }
 }
 if(!readActive&&(!previous||current&&current!==version))return result;
 if(!active&&previous&&(!current||current===version)){
  const digest=hash(await readFile(join(previous,'release.json')));
  if(digest===hash(files.get('release.json')))return result;
  if(digest===prior?.releaseSha)return first.open();
 }
 const receipt=active?.active?{target:active.targetVersion,id:active.candidateId}:await readJson(join(directory,'switch.json'));
 if(receipt?.target===version&&/^candidate-[a-z0-9]{6}$/i.test(receipt.id)){
  const manifest=await readJson(join(directory,receipt.id,'LayerScene-release.json'));
  if(manifest)return restore(manifest,receipt.id).open();
 }
 return first?first.open():result;
}

// 画布发起的交接只有候选和切换目标，可能没有 EXE 的原登记目录。
// 在本次私有临时目录建立独立的验签参照，供原有接续和缺件回退检查使用。
export async function referenceMarket({files},work){
 const reference=await mkdtemp(join(work,'original-'));
 for(const [name,data] of files){
  const path=resolve(reference,name);
  check(relative(reference,path)===name.split('/').join(sep)&&!name.split('/').includes('..'),'原件路径无法核对。');
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,data,{flag:'wx'});
 }
 return reference;
}

// 仅与本安装器的同一次调用通信。安装器自己核对当前用户、端口和进程，拒绝外部指定进程号。
export function installerChannel(gate){
 let replies;
 return async action=>{
  check(/^[a-f0-9]{32}$/.test(gate),'安装程序连接无效，请重新运行正式安装器。');
  const first=!replies;
  if(first){
   const {createInterface}=await import('node:readline');
   replies=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]();
   process.stdin.unref?.();
  }
  const request=gate+':'+action;
  process.stdin.ref?.();
  try{
   progress(request);
   const {value}=await replies.next();
   // .NET Framework 的标准输入写入器会随控制台编码在第一行前写入 UTF-8 BOM。
   check(value===request||first&&value==='\uFEFF'+request,'安装器未确认本次核对，请保留原安装。');
  }finally{process.stdin.unref?.();}
 };
}

async function run(){
 let [market,work,root,pin,current,previous,home,command,gate]=process.argv.slice(2);
 const load=name=>import(pathToFileURL(join(market,'layerscene/app/src/editor',name+'.js')));
 const {verifyManifest,verifyMarket,newer}=await load('plugin-release');
 const incoming=JSON.parse(await readFile(join(work,'signed.json')));
 const signed=verifyManifest(incoming,pin);
 const target=signed.metadata.productVersion;
 const directory=join(root,'updates');
 const {zipFiles}=await load('zip');
 const state=await load('plugin-update-status');
 const pending=current==='待恢复';
 async function readActive(dir){
  const raw=await optional(join(dir,'active.json'));
  // 截断的旧版交接锁仍由 interruptedHandoff 核对独立检查点。
  try{JSON.parse(raw);}catch{return null;}
  return state.readOperation(dir);
 }
 const retained=await retainedPackage({
  directory,market,verified:signed,bytes:await readFile(join(work,'market.zip')),envelope:incoming,current,previous,readActive:pending?readActive:null,
  pin,verifyManifest,verifyMarket,zipFiles});
 const {asset,envelope,files,bytes}=retained;
 const reissued=!same(retained.market,market);
 const confirm=installerChannel(gate);
 const {settingsInventory,backupSettings,legacySettingsFolder,verifySettingsBackup,verifyEnvironment,prepareSwitch,activateSwitch,resumeRollback,interruptedInstall,planHash,readSwitchPlan,
  switchPlanPath,saveProgress,updateInventory,codex,requireBackupSpace}=await load('plugin-switch');
 const torn=pending?await interruptedHandoff({directory,home,target,sha256:asset.sha256}):null;
 const previousState=torn?{phase:'已备份',active:true,interrupted:true,targetVersion:target,backup:basename(torn.ticket.folder)}:
  await state.readOperation(directory);
 check(!previousState?.protectedCopy||pending,'当前处于回退保护，请先核对原工程和兼容副本。');
 check(pending===!!previousState?.active,'升级状态已变化，请重试核对原操作。');
 let interruptedPlan;
 if(pending){
  const active=torn?.ticket??await readJson(join(directory,'active.json'));
  const folder=join(directory,previousState.backup);
  if(torn)check(await legacyWorkerStopped(folder),'原交接进程仍在运行，请等待其结束。');
  check(same(active.folder,folder),'原升级记录已变化，请保留原安装及备份。');
  interruptedPlan=await readSwitchPlan(active);
  const legacy=legacyWindows(interruptedPlan.current)&&!active.planHash&&!interruptedPlan.operationId;
  check(previousState.targetVersion===target&&(previousState.interrupted||legacy&&await legacyWorkerStopped(folder)),previousState.next);
  check((legacy||interruptedPlan.sha256===asset.sha256)&&same(interruptedPlan.home,home)&&same(interruptedPlan.privateDirectory,root)&&
   same(interruptedPlan.target,join(directory,'markets',target))&&same(interruptedPlan.backup,join(interruptedPlan.folder,'layerscene')),
   '请使用与原更新相同的正式安装器并核对备份。');
  previous=interruptedPlan.previous;
  current=interruptedPlan.current;
 }
 progress('正在核对原安装版本和插件来源…');
 const action=setupAction({version:current,market:previous,root,target,verifiedMarket:retained.market});
 if(reissued&&action==='install')
  await verifyOrigin({market:retained.market,version:target,root,releaseSha:hash(files.get('release.json')),archiveSha:asset.sha256,zipFiles});
 let signedMarket=market;
 if(reissued&&pending){
  requireBackupSpace(await statfs(work),asset.size);
  signedMarket=await referenceMarket(retained,work);
 }
 const {createPluginUpdates,createUpdateFile}=await load('plugin-updates');
 const updates=createPluginUpdates({directory,currentVersion:current||'0.0.0'});
 const {fingerprint}=await updates.status();
 check(fingerprint===null||fingerprint===pin,'已保存的可信指纹与正式发布指纹不同，请先联系维护者核对。');
 const {marketRoot}=await load('plugin-marketplace');
 const old=join(home,'plugins/cache/layerscene-local/layerscene',current);
 const {installationProbe,editorDataRoot}=await import(pathToFileURL(join(market,'layerscene/windows-session.mjs')));
 const inspectRunning=(version,expectedRoot,recoveryPlan,recoverStartup=false)=>runningCanvas(version,expectedRoot,fetch,{
  privateDirectory:root,recoveryPlan,recoverStartup,migrateMcp:recoverStartup&&newer(target,'0.1.35'),probe:newer(version,'0.1.34')?installationProbe({directory:join(dirname(old),version),privateDirectory:root}):null
 });
 const activeMarket=await marketRoot(codex);
 if(action==='install'){
  check(!previous&&!activeMarket||same(previous,activeMarket),'市场登记已变化，请重新核对。');
 }else{
  check(same(activeMarket,previous)||pending&&!torn&&(!activeMarket||same(activeMarket,interruptedPlan.target)),'安装来源发生变化，请重新核对。');
  let releaseSha,archiveSha;
  if(current===target)releaseSha=hash(files.get('release.json'));
  else if(!historical.has(current)){
   const actual=hash(await readFile(join(previous,'release.json')));
   const prior=await versionProof(directory,current,actual);
   if(prior){
    const proof=verifyManifest(prior.manifest,pin);
    check(proof.metadata.productVersion===current,'原发布记录版本不符。');
    releaseSha=prior.releaseSha;
    archiveSha=proof.asset.sha256;
   }
   // 画布和聊天入口留下的是完整的已验签候选。
   if(!releaseSha)for(const id of (await updates.status()).candidates){
    const path=join(directory,id);
    const proof=await readJson(join(path,'LayerScene-release.json'));
    if(!proof||JSON.parse(proof.payload).metadata.productVersion!==current)continue;
    const checked=verifyManifest(proof,pin);
    const pack=verifyMarket({name:checked.asset.name,bytes:await readFile(join(path,checked.asset.name))},checked);
    if(hash(pack.files.get('release.json'))===actual){releaseSha=actual;break;}
   }
  }
  await verifyOrigin({market:previous,version:current,root,releaseSha,archiveSha,zipFiles:(await load('zip')).zipFiles});
 }
 let restart;
 if(action==='upgrade'&&!pending){
  progress('正在核对旧版编辑器和工程访问状态…');
  const free=await reservePort();
  if(free)await free();
  else{
   const live=await inspectRunning(current,undefined,undefined,true);
   if(live.startupUnavailable||live.migrateMcp)restart=live;
  }
 }
 // 先核对签名、版本、来源和服务。这里只预检，复验完成后再登记。
 await confirm('register');
 if(!fingerprint)await updates.trust({fingerprint:pin,confirmed:true});
 await rememberPackage(directory,target,retained,createUpdateFile);
 if(action==='install'){
  if(reissued)await confirm('source-'+basename(retained.market).slice(-8));
  return;
 }
 progress('正在核对原插件、工程位置和上次升级记录…');
 const oldLock=pending&&legacyWindows(current)&&!interruptedPlan.operationId;
 async function compareTarget(){
  await (await load('plugin-marketplace')).compareFiles(signedMarket,interruptedPlan.target);
 }
 if(action==='repair'){
  const {compareFiles}=await load('plugin-marketplace');
  await plainFiles(old);
  const source=join(previous,'layerscene');
  try{await compareFiles(source,old);}
  catch{
   const release=await reservePort();
   check(release,'请先保存工程并退出叠境编辑器，再修复已损坏的插件。');
   try{
    requireBackupSpace(await statfs(directory),asset.size);
    const backup=join(await mkdtemp(join(directory,'repair-')),'layerscene');
    progress('正在备份受损的插件并通过 Codex 修复…');
    await cp(old,backup,{recursive:true,force:false,errorOnExist:true});
    await compareFiles(backup,old);
    check(same(await marketRoot(codex),previous),'插件来源已变化，已停止修复。');
    await codex(['add','layerscene@layerscene-local']);
   }finally{await release();}
  }
  return verifyEnvironment({home,current,old});
 }
 if(pending)check(same(interruptedPlan.old,old),'回退位置与原安装不一致，请保留备份。');
 const recovering=pending&&(previousState.protectedCopy||['恢复','恢复失败','已回退'].includes(previousState.phase)||
  await interruptedInstall(interruptedPlan,previousState.phase,signedMarket));
 const launchBytes=await optional(join(root,'editor-launch.json'));
 const launch=launchBytes===null?undefined:JSON.parse(launchBytes);
 const newEntry=join(dirname(old),target,'app/src/editor/start.js');
 const activated=pending&&(recovering||['启动','已复验'].includes(previousState.phase))&&same(launch?.entryPath,newEntry);
 if(launch){
  check(launch.schemaVersion===1&&(activated||same(launch.entryPath,join(old,'app/src/editor/start.js'))),
   '启动记录与正式版不一致，请保留正在使用的开发版，在原环境核对启动位置。');
 }
 const dataRoot=editorDataRoot(launch,process.env.LAYERSCENE_EDITOR_ROOT,interruptedPlan?.root);
 if(dataRoot)process.env.LAYERSCENE_EDITOR_ROOT=dataRoot;
 const {openDataLocation}=await load('data-location');
 progress('正在以当前登录用户核对工程目录的读写权限…');
 const location=await openDataLocation({privateDirectory:root,forUpdate:true});
 await location.assertAvailable();
 const options={home,current,old,root:location.root,privateDirectory:root};
 const {launchEditor}=await load('plugin-handoff');
 async function backupPlan(plan){
  if(!oldLock&&(plan.migrated||!historical.has(current)))return plan;
  const before=await settingsInventory(root,{size:0},plan.folder);
  if(!oldLock&&plan.configDigest!==before.configDigest0131)return plan;
  return {...plan,separateSettings:true,backupConfigDigest:before.configDigest};
 }
 if(recovering){
  const plan=interruptedPlan;
  check(action==='upgrade'&&same(plan.root,location.root)&&same(plan.old,old),'回退位置与原安装不一致，请保留备份。');
  const lock=join(directory,'active.json'),ticket=await readJson(lock);
  const expected=await backupPlan(plan);
  let release=await reservePort();
  try{
   if(!release){
    const recovery=await readJson(join(directory,'recovery.json'));
    check(recovery?.root,'回退被占用的编辑器端口阻止，请先保存并核对原服务。');
    await inspectRunning(current,recovery.root,plan);
   }
   check((oldLock?await legacyWorkerStopped(plan.folder):(await state.readOperation(directory))?.interrupted)&&
    planHash(await readSwitchPlan(ticket))===planHash(plan),'原交接仍在运行或记录已改变。');
   progress('正在核对原备份并接续上次回退…');
   const result=await resumeRollback(plan,{settingsPlan:expected,signedMarket,alreadyRunning:!release,launch:async input=>{
    await release();release=null;
    return launchEditor(input,{env:editorEnvironment(process.env,command==='temporary')});
   }});
   if(result.phase==='已回退'){
    await inspectRunning(current,result.recoveryRoot,plan);
    check(planHash(await readJson(lock))===planHash(ticket),'原回退记录已变化，请保留现场。');
    await rename(lock,join(plan.folder,'finished.json'));
   }
   throw Error(result.message);
  }finally{if(release)await release();}
 }
 const completed=async()=>{
  const result=await state.readOperation(directory);
  check(result?.installedVersion===target&&result.editorVersion===target&&!result.protectedCopy,
   result?.next??'未确认升级结果，请保留备份并重新运行安装器。');
  await verifyEnvironment({home,current:target,old:join(dirname(old),target)});
  await inspectRunning(target,location.root);
 };
 const execution=pending&&await optional(join(interruptedPlan.folder,'executing.json'));
 const partial=pending&&partialExecution(interruptedPlan,execution,previousState.phase);
 const resume=pending&&resumeExecution(interruptedPlan,execution);
 if(torn||partial||!resume)await verifyEnvironment(options);
 else await compareTarget();
 requireBackupSpace(await statfs(directory),asset.size*2);
 requireBackupSpace(await statfs(home),asset.size);
 const existing=(await updates.overview()).staged.find(c=>c.sha256===asset.sha256);
 const {id}=interruptedPlan??existing??await updates.importPackage({name:asset.name,bytes,envelope});
 const candidate=await updates.candidate(id);
 check(candidate.sha256===asset.sha256,'上次暂存的候选与本次安装包不一致。');
 const operationId=interruptedPlan?.operationId??checkpointId(home,current,id,asset.sha256);
 const settingsRoot=digest=>legacySettingsFolder({...options,id},digest);
 const checkpoint=join(directory,'legacy-'+operationId+'.json');
 async function snapshotLegacySettings(requestId){
  if(!historical.has(current))return;
  const inventory=await updateInventory(location.root,root);
  requireBackupSpace(await statfs(directory),inventory.size);
  const folder=settingsRoot(inventory.configDigest);
  await mkdir(folder,{recursive:true});
  await backupSettings(root,folder,true);
  check((await settingsInventory(folder)).configDigest===inventory.configDigest,'原配置已变化，请重新检查。');
  const marker={id,current,target,sha256:asset.sha256,operationId:requestId,home,previous,root:location.root,
   configDigest:inventory.configDigest,dataDigest:inventory.dataDigest,folders:await switchFolders(directory)};
  const tmp=checkpoint+'.'+randomUUID();
  await writeFile(tmp,JSON.stringify(marker),{flag:'wx'});
  await rename(tmp,checkpoint);
 }
 // 旧画布在完整备份后才创建 active.json。仅接续本次调用后唯一新增、尚未执行的目录。
 async function interruptedBackup(){
  if(!historical.has(current))return;
  const marker=await readJson(checkpoint);
  if(!marker||marker.id!==id||!same(marker.home,home)||!same(marker.previous,previous)||!same(marker.root,location.root))return;
  const folders=(await switchFolders(directory)).filter(name=>!marker.folders.includes(name));
  if(folders.length!==1)return;
  const folder=join(directory,folders[0]);
  for(const name of ['switch','cancelled','finished','executing','reconciled']){
   if(await optional(join(folder,name+'.json')))return;
  }
  const inventory=await updateInventory(location.root,root);
  // 旧窗口应答后可能自动保存。接续时由 prepareSwitch 逐项比对原备份与最新工程。
  if(marker.configDigest!==inventory.configDigest||!legacyWindows(current)&&marker.dataDigest!==inventory.dataDigest)return;
  check(await legacyWorkerStopped(folder),'原切换程序仍在运行，请等待其结束。');
  return folder;
 }
 async function waitForSwitch(){
  for(let i=0;i<1800;i++){
   const lock=await optional(join(directory,'active.json'));
   if(!lock)return completed();
   if(i%10===0)progress('正在切换并复验 · '+((await readJson(join(directory,'switch.json')))?.phase??'等待原服务交接'));
   await delay(500);
  }
  throw Error('升级仍在进行，请稍后重新运行安装器核对原操作。');
 }
 let release=await reservePort();
 const inspectRestart=()=>inspectRunning(current,location.root,undefined,true);
 if(restart&&!release){
  progress('正在用当前 Windows 账号核对旧服务、工程和未保存内容…');
  check(launch,'旧服务没有正式启动记录，请保留原进程并核对安装。');
  if(await interruptedBackup()){
   await confirm('resume-backup');
   throw Error('请先关闭旧编辑器再接续备份。');
  }
  await verifyEditorRestart(restart,inspectRestart,candidate);
  await confirm(restart.migrateMcp?'confirm-restart':'inspect');
  if(restart.migrateMcp)await verifyEditorRestart(restart,inspectRestart,candidate);
 }
 if(!release&&!restart){
  if(activated){
   const lock=join(directory,'active.json'),ticket=await readJson(lock);
   check(same(interruptedPlan.root,location.root)&&same(interruptedPlan.old,old)&&
    ticket.folder===interruptedPlan.folder&&(oldLock?await legacyWorkerStopped(ticket.folder):
     ticket.planHash===planHash(interruptedPlan)&&(await state.readOperation(directory)).interrupted),
    '无法确认原启动记录。请保留现场。');
   await verifyEnvironment({home,current:target,old:join(dirname(old),target)});
   await inspectRunning(target,location.root);
   await verifySettingsBackup(await backupPlan(interruptedPlan));
   await saveProgress(interruptedPlan,{phase:'已复验',installed:target,editor:target});
   await rename(lock,join(ticket.folder,'finished.json'));
   return completed();
  }
  check(!pending,'原更新中断，编辑器端口仍在使用，请先核对原服务。');
  check(launch,'现有画布缺少正式版启动记录，请保存并核对正在运行的服务。');
  const api=await inspectRunning(current,location.root);
  // 旧画布重新打开后不能接续备份。保留原检查点，等服务退出后由本安装器核验并补齐。
  if(await interruptedBackup()){
   if(['0.1.29','0.1.31'].includes(current))await confirm('resume-backup');
   throw Error('发现上次升级的备份。请保存工作，关闭旧编辑器后再运行安装器。');
  }
  progress('正在核对编辑窗口、历史任务并备份工程…');
  if(legacyWindows(current)){await snapshotLegacySettings();await legacySwitch(api,id);}
  else{
   const environmentId=hash(JSON.stringify([resolve(home),resolve(old),resolve(directory)]));
   const input={id,operationId:randomUUID(),sha256:asset.sha256,confirmed:true,currentVersion:current,environmentId};
   await api('preview',input);
   await snapshotLegacySettings(input.operationId);
   await api('apply',input);
  }
  return waitForSwitch();
 }
 // 安装器接手时使用同一套数据预检和切换器，备份复核成功后才停止已确认的旧服务。
 let unlock;
 try{
  const {ProjectService}=await load('project-service');
  const {createBatchWorkbench}=await load('batch-workbench');
  const {batchWorkInFlight}=await load('batch-workbench-execution');
  const service=new ProjectService(location.root);
  const batchWorkbench=createBatchWorkbench(service,join(location.state().source==='environment'?location.root:root,'.batch-workbench'));
  const batchWorkbenchExecution={inFlight:batchWorkInFlight};
  progress('正在检查工程、任务和空间，备份旧版及用户数据…');
  unlock=await location.prepareUpdate(service,{candidate,current,operationId,batchWorkbench,batchWorkbenchExecution});
  const lock=join(directory,'active.json');
  let plan;
  if(pending){
   const active=torn?.ticket??await readJson(lock);
   check(same(active.folder,interruptedPlan.folder),'原升级记录已变化，请保留原安装及备份。');
   plan=await readSwitchPlan(active);
   const inventory=await updateInventory(location.root,root);
   check((oldLock||active.planHash===planHash(plan)&&plan.sha256===asset.sha256&&active.operationId===operationId)&&
    plan.version===target&&plan.current===current&&
    same(plan.home,home)&&same(plan.root,location.root)&&same(plan.previous,previous)&&same(plan.old,old)&&
    same(plan.privateDirectory,root)&&same(plan.target,join(directory,'markets',target))&&
    inventory.dataDigest===plan.dataDigest&&planHash(interruptedPlan)===planHash(plan)&&
    (oldLock||torn?await legacyWorkerStopped(plan.folder):(await state.readOperation(directory))?.interrupted),
    '原记录或数据已变化，请保留现场并核对原备份。');
   if(oldLock||plan.configDigest!==inventory.configDigest){
    const before=activated?await settingsInventory(root,{size:0},plan.folder):inventory;
    const legacy=oldLock||current==='0.1.31'&&plan.configDigest===before.configDigest0131;
    check((legacy||activated&&before.configDigest===plan.configDigest)&&before.userSettingsDigest===inventory.userSettingsDigest,
     '上次升级的配置与备份不一致，请先核对。');
    plan={...plan,migrated:true,operationId,sha256:asset.sha256,configDigest:inventory.configDigest,
     separateSettings:legacy||!!plan.separateSettings,backupConfigDigest:plan.backupConfigDigest??before.configDigest,
     marketDigest:plan.marketDigest??hash(await readFile(join(plan.folder,'marketplace.json')))};
    await verifySettingsBackup(plan);
    const file=switchPlanPath(plan);
    const saved=await readJson(file);
    if(saved)check(planHash(saved)===planHash(plan),'接续计划已变化。');
    else await createUpdateFile(file,JSON.stringify(plan));
   }
  }else plan=await prepareSwitch({...options,preflight:unlock,candidate,operationId,resumable:true,resumeFolder:await interruptedBackup()});
  if(restart&&!release){
   progress('正在复核工程备份和旧版编辑器状态…');
   await verifySettingsBackup(plan);
   const inventory=await updateInventory(location.root,root);
   check(inventory.dataDigest===plan.dataDigest&&inventory.configDigest===plan.configDigest&&
    (await readFile(join(root,'editor-launch.json'))).equals(launchBytes)&&!await optional(lock)&&!await optional(join(directory,'recovery.json')),
    '备份后工程、配置或更新状态发生变化，已保留原服务。请重新核对。');
   await verifyEnvironment(options);
   await verifyEditorRestart(restart,inspectRestart,candidate);
   progress('正在重启已备份的旧版编辑器…');
   await confirm('stop');
   release=await reservePort();
   check(release,'编辑器端口已被其他进程占用，原安装及备份已保留。请核对后重试。');
  }
  async function preservePartial(path,bytes){
   check(same(path,await realpath(path))&&(await readFile(path)).equals(bytes)&&await legacyWorkerStopped(plan.folder),
    '交接文件或进程状态已变化，请保留原操作。');
   await createUpdateFile(join(plan.folder,'legacy-'+randomUUID()+'.json'),bytes);
  }
  if(partial){
   const path=join(plan.folder,'executing.json'),temp=path+'.'+randomUUID();
   await preservePartial(path,execution);
   await createUpdateFile(temp,JSON.stringify({operationId}));
   await rename(temp,path);
  }
  if(torn)await preservePartial(lock,torn.raw);
  const ticket={migrated:plan.migrated,operationId:plan.operationId,folder:plan.folder,planHash:planHash(plan),worker:process.pid,owner:process.pid};
  const destination=pending?join(plan.folder,'resume-'+randomUUID()+'.json'):lock;
  await createUpdateFile(destination,JSON.stringify(ticket));
  if(pending)await rename(destination,lock);
  // 先发布新版交接身份，再登记对应执行编号，避免旧计划读到不属于它的编号。
  if(resume&&!execution)await createUpdateFile(join(plan.folder,'executing.json'),JSON.stringify({operationId}));
  await saveProgress(plan,{phase:'已受理',installed:current,editor:null});
  progress('正在安装新版并在原地址复验编辑器…');
  const result=await activateSwitch(plan,{resume,launch:async input=>{
   if(release){await release();release=null;}
   return launchEditor(input,{env:editorEnvironment(process.env,command==='temporary')});
  }});
  if(result.phase!=='恢复失败')await rename(lock,join(plan.folder,'finished.json'));
  check(result.phase==='已复验',result.message);
  await completed();
 }finally{unlock?.();if(release)await release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 run().catch(error=>{console.error(error.message);process.exitCode=1;});
}
