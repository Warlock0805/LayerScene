import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {get} from 'node:http';
import {homedir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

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

async function readEditorLaunch(port){
 const file=launchFile(editorPrivateDirectory(),port);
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

function probeCanvas(origin){
 return new Promise((resolve,reject)=>{
  const request=get(origin,{agent:false,signal:AbortSignal.timeout(1500)},response=>{
   response.resume();
   if(response.statusCode===200&&response.headers['x-layerscene-canvas']==='1')resolve();
   else reject(new Error(`本机地址 ${origin.href} 的服务未提供叠境画布入口（HTTP ${response.statusCode}）。请核对编辑器版本和端口。`));
  });
  request.on('error',reject);
 });
}

export async function ensureCanvasEditor(origin){
 try{await probeCanvas(origin);return;}
 catch(error){
  if(error.code!=='ECONNREFUSED'){
   if(!error.code)throw error;
   throw new Error(`无法连接叠境服务 ${origin.href}（${error.code}）。`);
  }
 }
 const port=Number(origin.port||80),{entryPath,dataRoot}=await readEditorLaunch(port);
 const env={...process.env,LAYERSCENE_EDITOR_PORT:String(port)};
 if(dataRoot)env.LAYERSCENE_EDITOR_ROOT=dataRoot;
 else delete env.LAYERSCENE_EDITOR_ROOT;
 const child=spawn(process.execPath,[entryPath],{env,detached:true,windowsHide:true,stdio:['ignore','ignore','pipe']});
 child.unref();
 let output='',startupError;
 child.stderr.setEncoding('utf8').on('data',text=>{output=(output+text).slice(-2000);});
 const exited=new Promise(resolve=>{
  child.once('error',error=>{startupError=error.message;resolve();});
  child.once('close',(code,signal)=>{startupError=output.trim()||(signal?`进程收到 ${signal}`:`进程退出，代码 ${code}`);resolve();});
 });
 try{
  const deadline=Date.now()+10000;
  while(Date.now()<deadline){
   await Promise.race([exited,delay(150)]);
   try{await probeCanvas(origin);return;}
   catch(error){if(error.code!=='ECONNREFUSED')throw error;}
   if(startupError)throw new Error(`叠境服务启动失败：${startupError}`);
  }
  throw new Error(`等待叠境服务 ${origin.href} 启动超时。请在当前聊天重试。${output.trim()?' '+output.trim():''}`);
 }finally{child.stderr.destroy();}
}
