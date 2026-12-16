import {createDesktopMainChat} from './desktop-main-chat.js';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { createLocalCodexIdentity } from './local-codex-identity.js';
import { createConnection } from 'node:net';
import { createEditorServer } from './server.js';
import { openDataLocation } from './data-location.js';
import { createQueueTransport } from '../bridge/queue-transport.js';
import { configureEditorProxy } from './proxy-env.js';
import { recordEditorLaunch } from '../../plugins/layerscene/editor-launch.mjs';
const port=Number(process.env.LAYERSCENE_EDITOR_PORT||4325);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('编辑器端口配置不正确。');
// 先核对正在运行的服务，避免重复启动在端口绑定失败前发布待启用的数据位置。
try{await new Promise((accept,reject)=>{
 const socket=createConnection({host:'127.0.0.1',port});
 socket.once('connect',()=>{socket.destroy();reject(new Error(`编辑器端口 ${port} 已被占用。请由主代理核对现有服务，保存工程后在同一地址重启。`));});
 socket.once('error',error=>{socket.destroy();error.code==='ECONNREFUSED'?accept():reject(new Error('无法核对编辑器端口，请检查本机网络访问条件；数据位置配置保持不变。'));});
 socket.setTimeout(2000,()=>{socket.destroy();reject(new Error('核对编辑器端口超时，数据位置配置保持不变。'));});
});}catch(error){console.error(error.message);process.exit(1);}
try{if(!await configureEditorProxy())process.exit(process.exitCode);}
catch(error){console.error(error.message);process.exit(1);}
const dataLocation=await openDataLocation(),root=dataLocation.root;
const messageDirectory=join(root,'.component-requests','queue-messages'),currentSessionDirectory=join(dataLocation.state().source!=='environment'?dataLocation.privateDirectory:root,'.current-sessions'),nativeIdentity=createLocalCodexIdentity({desktopPipe:process.env.CODEX_APP_TOOLS_PIPE_PATH,requireDesktopConnection:true,codexHome:process.env.CODEX_HOME||join(homedir(),'.codex'),messageDirectory,currentSessionDirectory:join(currentSessionDirectory,'challenges'),currentSessionMessageDirectory:join(currentSessionDirectory,'delivery')});
const desktop={codexHome:process.env.CODEX_HOME||join(homedir(),'.codex'),desktopPipe:process.env.CODEX_APP_TOOLS_PIPE_PATH,callerThreadId:process.env.CODEX_THREAD_ID};
const visualStyleSkillDirectory=join(desktop.codexHome,'skills','change-ui-style');
const createMainThread=createDesktopMainChat({...desktop,verifyCaller:nativeIdentity.inspectInheritedCaller,readProjectCatalog:nativeIdentity.readProjectCatalog,inspectThreadProject:nativeIdentity.inspectThreadProject});
const workflowDevelopment=process.argv.includes('--workflow-development')?{
 skillsDirectory:process.env.LAYERSCENE_WORKFLOW_SKILLS||join(desktop.codexHome,'skills'),
 directory:join(dataLocation.privateDirectory,'workflow-candidates')
}:undefined;
const server=createEditorServer({workflowDevelopment,root,dataLocation,visualStyleSkillDirectory,currentSessionOptions:{directory:currentSessionDirectory},bindingOptions:{verifyIdentity:nativeIdentity.verifyIdentity},componentOptions:{runtimeOptions:{runtimeDirectory:dataLocation.runtimeDirectory,configFile:join(dataLocation.privateDirectory,'image-runtime.json')}},codex:{routing:true,createMainThread,moveCreatedMainThread:createMainThread?.moveCreatedThread,inspectThread:nativeIdentity.inspectThread,inspectThreadProject:nativeIdentity.inspectThreadProject,readProjectCatalog:nativeIdentity.readProjectCatalog,readProjectThreads:nativeIdentity.readProjectThreads,verifyCurrentSession:nativeIdentity.verifyCurrentSession,verifyCurrentSessionContinuity:nativeIdentity.verifyCurrentSessionContinuity,recoverCurrentSessionIdentity:nativeIdentity.recoverCurrentSessionIdentity,verifyAvailability:nativeIdentity.verifyAvailability,verifyTaskRecovery:nativeIdentity.verifyTaskRecovery,verifyVisualExecutorExit:nativeIdentity.verifyVisualExecutorExit,verifyArchivedVisualExecutorExit:nativeIdentity.verifyArchivedVisualExecutorExit,checkMissingVisualExecutor:nativeIdentity.checkMissingVisualExecutor,verifyHostProbe:nativeIdentity.verifyProbe,verifyDiagnosticDenial:nativeIdentity.verifyDiagnosticDenial,timeoutMs:Number(process.env.LAYERSCENE_RESPONSE_TIMEOUT_MS||120000),transport:createQueueTransport({executable:process.env.LAYERSCENE_CODEX_EXECUTABLE||'codex',messageDirectory})}});
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`编辑器端口 ${port} 已被占用。请由主代理核对现有服务，保存工程后在同一地址重启。`:error.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',async()=>{
 try{
  await recordEditorLaunch(dataLocation.privateDirectory,{
   port,entryPath:fileURLToPath(import.meta.url),dataRoot:dataLocation.state().source==='environment'?root:undefined
  });
 }catch(error){console.error(`叠境启动配置保存失败（${error.code??error.message}）。`);}
 console.log(`LayerScene 编辑器：http://127.0.0.1:${port}\n工程目录：${root}`);
});
