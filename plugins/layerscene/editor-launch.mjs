import {spawn} from 'node:child_process';
import {inspectWindowsSession,sessionHelp,installationProbe,canvasHealth,editorDataRoot} from './windows-session.mjs';
export {inspectWindowsSession,installationReply,inspectProjectOwner} from './windows-session.mjs';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {get} from 'node:http';
import {homedir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import plugin from './plugin.json' with {type:'json'};

export const packaged=plugin.extensions?.['com.openai']?.requires_local_executor===true;
const restore='请保留用户数据目录，核对 Codex 中的市场来源，从可信 ZIP 完整解压并重新启用叠境。';

export function editorPrivateDirectory({env=process.env,platform=process.platform,userHome=homedir()}={}){
 if(platform==='win32')return join(env.LOCALAPPDATA||join(userHome,'AppData','Local'),'LayerScene');
 if(platform==='darwin')return join(userHome,'Library','Application Support','LayerScene');
 return join(env.XDG_DATA_HOME||join(userHome,'.local','share'),'LayerScene');
}

const launchFile=(directory,port)=>join(directory,port===4325?'editor-launch.json':`editor-launch-${port}.json`);

export async function recordEditorLaunch(directory,{entryPath,dataRoot,port}){
 const file=launchFile(directory,port),temporary=`${file}.${randomUUID()}.tmp`;
 await mkdir(directory,{recursive:true});
 try{
  await writeFile(temporary,JSON.stringify({schemaVersion:1,entryPath,dataRoot}),{flag:'wx',mode:0o600});
  await rename(temporary,file);
 }finally{await rm(temporary,{force:true});}
}

export async function resolveEditorLaunch(port){
 const file=launchFile(editorPrivateDirectory(),port);
 if(packaged){
  const entryPath=fileURLToPath(new URL('./app/src/editor/start.js',import.meta.url));
  for(const path of ['app/src/editor/start.js','app/package.json','app/public/editor/index.html','runtime/node/node.exe']){
   if(!(await stat(new URL(path,import.meta.url)).catch(()=>null))?.isFile())throw new Error('叠境随包入口缺失 '+path+'。'+restore);
  }
  // 保留用户明确选定的数据位置。旧版记录中的可执行入口始终不参与发行版定位。
  let previous;
  try{previous=JSON.parse(await readFile(file,'utf8'));}
  catch(error){
   if(error.code!=='ENOENT')throw new Error('叠境启动记录无法核对。请保留工程并从备份恢复 '+file+' 中的数据位置。');
  }
  return {entryPath,dataRoot:editorDataRoot(previous,process.env.LAYERSCENE_EDITOR_ROOT)};
 }
 let config;
 try{config=JSON.parse(await readFile(file,'utf8'));}
 catch(error){
  if(error.code!=='ENOENT')throw new Error(`叠境启动配置无法读取（${error.code??error.message}）。请从当前安装目录重新启动编辑器以更新配置。`);
  const entryPath=fileURLToPath(new URL('../../src/editor/start.js',import.meta.url));
  if(!(await stat(entryPath).catch(()=>null))?.isFile()){
   throw new Error('找不到本机叠境启动配置。请先从叠境安装目录运行 npm start，随后在当前聊天重试。');
  }
  return {entryPath,dataRoot:process.env.LAYERSCENE_EDITOR_ROOT};
 }
 if(config?.schemaVersion!==1||typeof config.entryPath!=='string'||!isAbsolute(config.entryPath)||
  config.dataRoot!==undefined&&(typeof config.dataRoot!=='string'||!isAbsolute(config.dataRoot))){
  throw new Error('本机叠境启动配置无效。请从当前安装目录重新启动编辑器以更新配置。');
 }
 if(!(await stat(config.entryPath).catch(()=>null))?.isFile()){
  throw new Error(`叠境启动入口不存在（${config.entryPath}）。请从当前安装目录重新启动编辑器以更新配置。`);
 }
 return config;
}

export function localProbe(){
 if(packaged&&process.platform==='win32')return installationProbe({
  directory:fileURLToPath(new URL('./',import.meta.url)),privateDirectory:editorPrivateDirectory()
 });
}
function probeCanvas(origin,update,feedback){
 const probe=localProbe();
 return new Promise((resolve,reject)=>{
  const request=get(origin,{headers:probe?.headers,agent:false,signal:AbortSignal.timeout(1500)},response=>{
   response.resume();
   if(response.statusCode===200&&response.headers['x-layerscene-canvas']==='1'){
    if(packaged&&response.headers['x-layerscene-version']!==plugin.version)
     reject(new Error('现有画布版本不兼容。请保存所有工程，完成任务后关闭已核实的旧版服务，再从新聊天打开。'));
    else{
     try{
      const {issue}=canvasHealth(response.headers,probe);
      if(issue&&(!feedback||update))reject(new Error(issue+(update?'请先从最新版安装程序恢复。':'')));
      else if(issue)resolve({issue});
      else if(probe&&!update&&response.headers['x-layerscene-desktop'])resolve({challenge:response.headers['x-layerscene-desktop']});
      else resolve();
     }catch(error){reject(error);}
    }
   }else reject(new Error(`本机地址 ${origin.href} 的服务未提供叠境画布入口（HTTP ${response.statusCode}）。请联系维护者核对占用并释放端口，保留未知进程。`));
  });
  request.on('error',reject);
 });
}

export async function ensureCanvasEditor(origin,{update=false,feedback=false,inspect=inspectWindowsSession,waitMs=12000}={}){
 try{return await probeCanvas(origin,update,feedback);}
 catch(error){
  if(error.code!=='ECONNREFUSED'){
   if(!error.code)throw error;
   throw new Error(`无法连接叠境服务 ${origin.href}（${error.code}）。请联系维护者核对端口和本机访问权限，保留未知进程。`);
  }
 }
 let feedbackOnly=false;
 if(packaged&&process.platform==='win32'){
  const session=await inspect(editorPrivateDirectory());
  feedbackOnly=feedback&&!update&&['identity-mismatch','unverified'].includes(session.role);
  if(!session.allowed&&!feedbackOnly){
   // 仅连接登录时启动的固定画布。沙箱进程不能代替用户启动编辑器或修改用户数据。
   const deadline=Date.now()+waitMs;
   while(Date.now()<deadline){
    await delay(200);
    try{return await probeCanvas(origin,update,feedback);}
    catch(error){if(error.code!=='ECONNREFUSED')throw error;}
   }
   throw new Error('没有连接到 Windows 登录用户的叠境编辑器。请在开始菜单打开“叠境”，并检查系统启动应用是否已启用。'+sessionHelp);
  }
 }
 const port=Number(origin.port||80);
 const {entryPath,dataRoot}=feedbackOnly?{entryPath:fileURLToPath(new URL('./app/src/editor/start.js',import.meta.url))}:await resolveEditorLaunch(port);
 const env={...process.env,LAYERSCENE_EDITOR_PORT:String(port)};
 if(dataRoot)env.LAYERSCENE_EDITOR_ROOT=dataRoot;
 else delete env.LAYERSCENE_EDITOR_ROOT;
 const args=update?[entryPath,'--update-service']:feedbackOnly?[entryPath,'--feedback-only']:[entryPath];
 const child=spawn(process.execPath,args,{env,detached:true,windowsHide:true,stdio:['ignore','ignore','pipe']});
 child.unref();
 let output='',startupError;
 child.stderr.setEncoding('utf8').on('data',text=>{output=(output+text).slice(-2000);});
 const exited=new Promise(resolve=>{
  child.once('error',error=>{startupError=error.message;resolve();});
  child.once('close',(code,signal)=>{startupError=output.trim()||(signal?`进程收到 ${signal}`:`进程退出，代码 ${code}`);resolve();});
 });
 try{
  const deadline=Date.now()+20000;
  while(Date.now()<deadline){
   await Promise.race([exited,delay(150)]);
   try{return await probeCanvas(origin,update,feedback);}
   catch(error){if(error.code!=='ECONNREFUSED')throw error;}
   if(startupError)throw new Error(`叠境服务启动失败：${startupError}`+(packaged?restore:''));
  }
  throw new Error(`等待叠境服务 ${origin.href} 启动超时。请在当前聊天重试。${output.trim()?' '+output.trim():''}`);
 }finally{child.stderr.destroy();}
}
