import {once} from 'node:events';
import {prepareHandoff,startupOptions} from './plugin-handoff.js';
import {createEditorDesktop} from './editor-desktop.js';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { createConnection } from 'node:net';
import { createEditorServer } from './server.js';
import { openDataLocation } from './data-location.js';
import { createQueueTransport } from '../bridge/queue-transport.js';
import { configureEditorProxy } from './proxy-env.js';
import {launchModule,releaseVersion} from './installation.js';
const nonce=process.connected&&process.env.LAYERSCENE_UPDATE_NONCE;
let stage='port',failed=false;
function stop(error){
 if(failed)return;
 failed=true;
 if(!nonce||!process.connected){console.error(error.message);process.exit(1);}
 const code=stage==='port'?(error.code==='EADDRINUSE'?'PORT_IN_USE':'PORT_CHECK'):
  stage==='data'?(/没有可识别/.test(error.message)?'DATA_UNRECOGNIZED':'DATA_UNAVAILABLE'):
  stage==='dependencies'?'DEPENDENCIES':stage==='activation'?'ACTIVATION':'CONFIG';
 process.send({phase:'failed',nonce,stage,code},()=>process.exit(1));
}
async function boot(){
const {recordEditorLaunch,editorPrivateDirectory,inspectWindowsSession,inspectProjectOwner,installationReply}=await import(launchModule);
const port=releaseVersion?4325:Number(process.env.LAYERSCENE_EDITOR_PORT||4325);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('编辑器端口配置不正确。');
// 先核对正在运行的服务，避免重复启动在端口绑定失败前发布待启用的数据位置。
await new Promise((accept,reject)=>{
 const socket=createConnection({host:'127.0.0.1',port});
 socket.once('connect',()=>{socket.destroy();reject(Object.assign(new Error(`编辑器端口 ${port} 已被占用。请由主代理核对现有服务，保存工程后在同一地址重启。`),{code:'EADDRINUSE'}));});
 socket.once('error',error=>{socket.destroy();error.code==='ECONNREFUSED'?accept():reject(new Error('无法核对编辑器端口，请检查本机网络访问条件；数据位置配置保持不变。'));});
 socket.setTimeout(2000,()=>{socket.destroy();reject(Object.assign(new Error('核对编辑器端口超时，数据位置配置保持不变。'),{code:'ETIMEDOUT'}));});
});
stage='config';
if(!await configureEditorProxy())process.exit(process.exitCode);
let identity=releaseVersion&&process.platform==='win32'?await inspectWindowsSession(editorPrivateDirectory()):undefined;
if(identity?.role==='codex-sandbox')throw new Error('请由 Windows 登录用户打开叠境，沙箱中的插件只能连接已启动的画布。');
if(identity?.allowed&&process.argv.includes('--feedback-only'))identity={role:'unverified',allowed:false,code:'LOGIN_RECORD'};
const startup=identity?.allowed===false?{}:await startupOptions();
delete process.env.LAYERSCENE_UPDATE_NONCE;
stage='data';
const forUpdate=!!nonce||process.argv.includes('--update-service');
const dataLocation=await openDataLocation({...startup,forUpdate,identity,inspectProjectOwner}),root=dataLocation.root;
if(forUpdate)await dataLocation.assertAvailable();
stage='dependencies';
const messageDirectory=join(root,'.component-requests','queue-messages');
const currentSessionDirectory=join(dataLocation.state().source!=='environment'?dataLocation.privateDirectory:root,'.current-sessions');
const desktop={codexHome:process.env.CODEX_HOME||join(homedir(),'.codex'),desktopPipe:process.env.CODEX_APP_TOOLS_PIPE_PATH,callerThreadId:process.env.CODEX_THREAD_ID};
const {nativeIdentity,createMainThread,connect}=createEditorDesktop({
 ...desktop,requireDesktopConnection:true,messageDirectory,connect:identity?.allowed===true&&!startup.recovery,
 currentSessionDirectory:join(currentSessionDirectory,'challenges'),currentSessionMessageDirectory:join(currentSessionDirectory,'delivery')
});
const workflowDevelopment=!releaseVersion&&process.argv.includes('--workflow-development')?{
 skillsDirectory:process.env.LAYERSCENE_WORKFLOW_SKILLS||join(desktop.codexHome,'skills'),
 directory:join(dataLocation.privateDirectory,'workflow-candidates')
}:undefined;
const updateOptions=startup.recovery?{directory:startup.directory,recovery:true}:releaseVersion?{prepareHandoff:(candidate,options)=>prepareHandoff(server,dataLocation,candidate,options)}:{};
const server=createEditorServer(dataLocation.sessionBlocked?{root,dataLocation}:{updateOptions,workflowDevelopment,root,dataLocation,currentSessionOptions:{directory:currentSessionDirectory},bindingOptions:{verifyIdentity:nativeIdentity.verifyIdentity},componentOptions:{runtimeOptions:{runtimeDirectory:dataLocation.runtimeDirectory,configFile:join(dataLocation.privateDirectory,'image-runtime.json')}},codex:{routing:true,batchStylePlanning:true,createMainThread,moveCreatedMainThread:createMainThread?.moveCreatedThread,inspectThread:nativeIdentity.inspectThread,inspectThreadProject:nativeIdentity.inspectThreadProject,readProjectCatalog:nativeIdentity.readProjectCatalog,readProjectThreads:nativeIdentity.readProjectThreads,verifyCurrentSession:nativeIdentity.verifyCurrentSession,verifyCurrentSessionContinuity:nativeIdentity.verifyCurrentSessionContinuity,recoverCurrentSessionIdentity:nativeIdentity.recoverCurrentSessionIdentity,verifyAvailability:nativeIdentity.verifyAvailability,verifyTaskRecovery:nativeIdentity.verifyTaskRecovery,verifyVisualExecutorExit:nativeIdentity.verifyVisualExecutorExit,verifyArchivedVisualExecutorExit:nativeIdentity.verifyArchivedVisualExecutorExit,checkMissingVisualExecutor:nativeIdentity.checkMissingVisualExecutor,verifyHostProbe:nativeIdentity.verifyProbe,verifyDiagnosticDenial:nativeIdentity.verifyDiagnosticDenial,timeoutMs:Number(process.env.LAYERSCENE_RESPONSE_TIMEOUT_MS||120000),transport:createQueueTransport({executable:process.env.LAYERSCENE_CODEX_EXECUTABLE||'codex',messageDirectory})}});
if(connect){
 const {createDesktopOffer}=await import(new URL('desktop-session.mjs',launchModule));
 server.desktopOffer=createDesktopOffer(connect);
}
server.sameRegistration=identity?.sameRegistration;
if(identity)server.installationReply=headers=>installationReply(headers,{
 directory:fileURLToPath(new URL('./',launchModule)),privateDirectory:editorPrivateDirectory()
});
server.on('error',error=>{if(nonce)return stop(error);console.error(error.code==='EADDRINUSE'?`编辑器端口 ${port} 已被占用。请由主代理核对现有服务，保存工程后在同一地址重启。`:error.message);process.exitCode=1;});
if(nonce){
 await server.checkUpdate();
 server.handoff=nonce;
 process.once('disconnect',()=>{if(server.handoff)process.exit(1);});
}
stage='port';
server.listen(port,'127.0.0.1',async()=>{
 stage='activation';
 try{
  if(nonce){
   const activated=once(process,'message');
   process.send({nonce,root,version:releaseVersion,port});
   const [receipt]=await activated;
   if(receipt.nonce!==nonce)process.exit(1);
  }
  if(!dataLocation.sessionBlocked)await recordEditorLaunch(dataLocation.privateDirectory,{
   port,entryPath:fileURLToPath(import.meta.url),dataRoot:dataLocation.state().source==='environment'?root:undefined
  });
  if(nonce){
   server.handoff=null;
   process.send({phase:'active'});
   process.disconnect();
  }
 }catch(error){if(nonce)return stop(error);console.error(`叠境启动配置保存失败（${error.code??error.message}）。`);}
 console.log(`LayerScene 编辑器：http://127.0.0.1:${port}\n工程目录：${root}`);
});
}
await boot().catch(stop);
