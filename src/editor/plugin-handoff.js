import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {join,relative,dirname,resolve} from 'node:path';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {releaseVersion,pluginRoot,launchModule} from './installation.js';
import {prepareSwitch,saveProgress} from './plugin-switch.js';
import {requireUpdate as ensure} from './plugin-release.js';

const binary=dir=>join(dir,'runtime/node/node.exe');
function spawnChild(node,entry,cwd,env){
 return spawn(node,[entry],{cwd,env,windowsHide:true,detached:true,stdio:['ignore','ignore','ignore','ipc']});
}
function message(child){
 return new Promise((accept,reject)=>{
  const timer=setTimeout(()=>fail('等待独立进程超时。'),45000);
  function clean(){
   clearTimeout(timer);
   child.off('message',receive);child.off('exit',exit);child.off('error',fail);
  }
  function receive(value){clean();accept(value);}
  function fail(reason){clean();reject(new Error(reason));}
  function exit(code){fail('独立进程提前退出，代码 '+code);}
  child.once('message',receive);child.once('exit',exit);child.once('error',fail);
 });
}
export async function startWorker(plan,{entry=join(plan.backup,'app/src/editor/plugin-switch-worker.js'),node=binary(plan.backup)}={}){
 const worker=spawnChild(node,entry,plan.folder,process.env);
 try{
  ensure((await message(worker)).phase==='ready','独立更新入口异常。');
  return {
   folder:plan.folder,cancel:()=>worker.kill(),
   async commit(){
    const receipt=message(worker);
    worker.send(plan);
    ensure((await receipt).phase==='received','更新交接未确认。');
    worker.unref();
   }
  };
 }catch(error){worker.kill();throw error;}
}
export async function launchEditor({dir,root,version},{entry=join(dir,'app/src/editor/start.js'),node=binary(dir),port=4325}={}){
 const nonce=randomUUID();
 const child=spawnChild(node,entry,dir,{...process.env,LAYERSCENE_UPDATE_NONCE:nonce});
 try{
  const ready=await message(child);
  ensure(ready.root===root&&ready.version===version&&ready.nonce===nonce&&(!port||ready.port===port),'启动身份、工程目录或版本不符。');
  const res=await fetch('http://127.0.0.1:'+ready.port+'/',{redirect:'error',signal:AbortSignal.timeout(5000)});
  ensure(res.ok&&res.headers.get('X-LayerScene-Version')===version&&res.headers.get('X-LayerScene-Canvas')==='1'&&
   res.headers.get('X-LayerScene-Handoff')===nonce&&(await res.text()).includes('editor-token'),'画布入口未就绪。');
  const active=message(child);
  child.send({nonce});
  ensure((await active).phase==='active','激活画布失败。');
  child.unref();
 }catch(error){
  if(child.exitCode===null&&child.signalCode===null&&child.pid){
   const closed=new Promise(done=>child.once('exit',done));
   child.kill();await closed;
  }
  throw error;
 }
}

export async function prepareHandoff(server,location,candidate){
 const old=resolve(fileURLToPath(pluginRoot));
 ensure(releaseVersion&&server.address()?.port===4325&&server.address().address==='127.0.0.1'&&
  !relative(process.execPath,binary(old))&&!relative(process.argv[1],join(old,'app/src/editor/start.js')),'请从已安装的正式版画布切换。');
 const launch=JSON.parse(await readFile(join(location.privateDirectory,'editor-launch.json')));
 ensure(launch.schemaVersion===1&&launch.entryPath&&!relative(launch.entryPath,process.argv[1])&&
  (location.state().source!=='environment'||launch.dataRoot&&!relative(launch.dataRoot,location.root)),'启动记录与当前画布不符，请核对启动位置。');
 const plan=await prepareSwitch({home:process.env.CODEX_HOME||join(homedir(),'.codex'),current:releaseVersion,
  old,root:location.root,privateDirectory:location.privateDirectory,candidate});
 const worker=await startWorker(plan);
 const lock=join(plan.privateDirectory,'updates','active.json');
 try{
  await writeFile(lock,JSON.stringify({folder:plan.folder}),{flag:'wx'});
 }catch(error){worker.cancel();throw error;}
 const unlock=()=>rename(lock,join(plan.folder,'cancelled.json'));
 return {folder:plan.folder,
  cancel(){worker.cancel();unlock().catch(console.error);},
  commit(){
   server.close(async()=>{
    try{await worker.commit();process.exit(0);}
    catch(error){
     await saveProgress(plan,{installed:null,editor:null,message:'交接中断，请核对安装与启动记录。'});
     console.error(error.message);process.exit(1);
    }
   });
  }};
}

// 回退即使再次从 Codex 打开也只读独立目录，原数据位置及其配置保持原状。
export async function startupOptions(){
 if(!releaseVersion)return {};
 const {editorPrivateDirectory}=await import(launchModule);
 const directory=join(editorPrivateDirectory(),'updates');
 const record=async name=>readFile(join(directory,name),'utf8').then(JSON.parse,error=>{if(error.code!=='ENOENT')throw error;});
 const active=await record('active.json');
 if(active&&!(process.connected&&process.env.LAYERSCENE_UPDATE_NONCE))throw Error('正在切换或交接未完成，请核对 '+active.folder+' 中的 switch.json。');
 const recovery=await record('recovery.json');
 if(!recovery)return {};
 const parent=dirname(recovery.root);
 ensure(releaseVersion===recovery.version&&/^switch-[\w-]+$/.test(relative(directory,parent))&&/^recovery-[\w-]+$/.test(relative(parent,recovery.root)),
  '回退保护已启用，请按安装与恢复说明核对原工程和兼容副本。');
 return {env:{...process.env,LAYERSCENE_EDITOR_ROOT:recovery.root},privateDirectory:join(parent,'private'),recovery:true,directory};
}
