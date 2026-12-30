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
export async function runningCanvas(version,expectedRoot,request=fetch,{probe,privateDirectory,recoveryPlan}={}){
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
 check(state.status!==503&&location?.status!=='unavailable'&&location?.identity?.allowed!==false,
  '旧版编辑器无法访问用户工程，已保留原服务。请保存工作并重启 Windows，登录后先运行本安装程序，再打开 Codex。');
 if(!probe&&privateDirectory&&(recoveryPlan||location?.privateDirectory))
  check(same(location.privateDirectory,privateDirectory),'当前编辑器与安装账号的用户配置位置不符，请保留原服务并切换回原登录用户。');
 check(location?.status==='ready'&&(!expectedRoot||same(location.currentDirectory,expectedRoot)),'当前编辑器工程位置不符，请保留窗口并核对。');
 return async(action,input)=>{
  const result=await request(origin+'api/updates/'+action,{method:'POST',redirect:'error',headers:{'X-LayerScene-Token':token,
   'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(900000)});
  const value=await result.json();
  check(result.ok,value.error??'原编辑器无法完成预检。');
  return value;
 };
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
  check(hash(zipFiles(archive))===archiveSha,'本机来源与签名发布包不符。');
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

async function run(){
 let [market,work,root,pin,current,previous,home,command,gate]=process.argv.slice(2);
 const load=name=>import(pathToFileURL(join(market,'layerscene/app/src/editor',name+'.js')));
 const {verifyManifest,verifyMarket,newer}=await load('plugin-release');
 const envelope=JSON.parse(await readFile(join(work,'signed.json')));
 const signed=verifyManifest(envelope,pin),{asset,metadata}=signed;
 const bytes=await readFile(join(work,'market.zip'));
 const {files}=verifyMarket({name:asset.name,bytes},signed);
 const target=metadata.productVersion;
 const directory=join(root,'updates');
 const state=await load('plugin-update-status');
 const {settingsInventory,backupSettings,legacySettingsFolder,verifySettingsBackup,verifyEnvironment,prepareSwitch,activateSwitch,resumeRollback,interruptedInstall,planHash,readSwitchPlan,
  switchPlanPath,saveProgress,updateInventory,codex,requireBackupSpace}=await load('plugin-switch');
 const pending=current==='待恢复';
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
 const action=setupAction({version:current,market:previous,root,target,verifiedMarket:market});
 const {createPluginUpdates,createUpdateFile}=await load('plugin-updates');
 const updates=createPluginUpdates({directory,currentVersion:current||'0.0.0'});
 const {fingerprint}=await updates.status();
 check(fingerprint===null||fingerprint===pin,'已保存的可信指纹与正式发布指纹不同，请先联系维护者核对。');
 const {marketRoot}=await load('plugin-marketplace');
 const old=join(home,'plugins/cache/layerscene-local/layerscene',current);
 const {installationProbe,editorDataRoot}=await import(pathToFileURL(join(market,'layerscene/windows-session.mjs')));
 const inspectRunning=(version,expectedRoot,recoveryPlan)=>runningCanvas(version,expectedRoot,fetch,{
  privateDirectory:root,recoveryPlan,probe:newer(version,'0.1.34')?installationProbe({directory:join(dirname(old),version),privateDirectory:root}):null
 });
 const record=version=>join(directory,'verified-'+version+'.json');
 const evidence={manifest:envelope,releaseSha:hash(files.get('release.json'))};
 async function remember(){
  const path=record(target),prior=await readJson(path);
  if(!prior)await createUpdateFile(path,JSON.stringify(evidence));
  else check(prior.releaseSha===evidence.releaseSha&&verifyManifest(prior.manifest,pin).asset.sha256===asset.sha256,'同一版本的本机发布证明冲突。');
 }
 if(action!=='install'){
  const activeMarket=await marketRoot(codex);
  check(same(activeMarket,previous)||pending&&!torn&&(!activeMarket||same(activeMarket,interruptedPlan.target)),'安装来源发生变化，请重新核对。');
  let releaseSha,archiveSha;
  if(current===target)releaseSha=evidence.releaseSha;
  else if(!historical.has(current)){
   const prior=await readJson(record(current));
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
    releaseSha=hash(pack.files.get('release.json'));break;
   }
  }
  await verifyOrigin({market:previous,version:current,root,releaseSha,archiveSha,zipFiles:(await load('zip')).zipFiles});
 }
 // 旧版的切换接口在数据不可用时不会进行窗口应答。首次探测保持只读，保留原进程与回执。
 if(action==='upgrade'&&!pending){
  const free=await reservePort();
  if(free)await free();
  else await inspectRunning(current);
 }
 // 仅正式 EXE 启用。签名、版本、来源和运行中旧服务通过核对后，
 // 由同一安装器进程预检当前用户入口。实际登记在切换并复验完成后进行。
 if(gate){
  check(/^[a-f0-9]{32}$/.test(gate),'安装器核对请求无效。');
  progress(gate);
  let reply='';
  for await(const chunk of process.stdin){
   reply+=chunk;
   if(reply.includes('\n')||reply.length>64)break;
  }
  check(reply.trim()===gate,'登录启动登记未完成，请重新运行安装器。');
 }
 if(!fingerprint)await updates.trust({fingerprint:pin,confirmed:true});
 await remember();
 if(action==='install')return;
 progress('正在核对原插件、工程位置和上次升级记录…');
 const oldLock=pending&&legacyWindows(current)&&!interruptedPlan.operationId;
 async function compareTarget(){
  await (await load('plugin-marketplace')).compareFiles(market,interruptedPlan.target);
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
  await interruptedInstall(interruptedPlan,previousState.phase,market));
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
   const result=await resumeRollback(plan,{settingsPlan:expected,signedMarket:market,alreadyRunning:!release,launch:async input=>{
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
 if(!release){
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
 // 没有运行中的画布时，直接使用相同的数据预检和切换器，不为升级打开旧工程。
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
