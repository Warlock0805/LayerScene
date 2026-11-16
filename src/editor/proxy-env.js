import {spawn} from 'node:child_process';
import http from 'node:http';

const loopbackHosts=['127.0.0.1','localhost','[::1]','::1'];

export async function configureEditorProxy(){
 const {env}=process;
 const httpProxy=env.http_proxy||env.HTTP_PROXY;
 const httpsProxy=env.https_proxy||env.HTTPS_PROXY;
 if(!httpProxy&&!httpsProxy)return true;

 const configuredExclusions=env.no_proxy??env.NO_PROXY??'';
 const exclusions=configuredExclusions.split(',').map(entry=>entry.trim()).filter(Boolean);
 const noProxy=[...new Set([...exclusions,...loopbackHosts])].join(',');
 const settings={http_proxy:httpProxy??'',https_proxy:httpsProxy??'',no_proxy:noProxy};
 if(http.setGlobalProxyFromEnv){
  try{http.setGlobalProxyFromEnv(settings);}
  catch{throw new Error('无法启用编辑器网络代理，请核对代理配置。');}
  return true;
 }

 const flag='--use-env-proxy';
 if(!process.allowedNodeEnvironmentFlags.has(flag))throw new Error('当前 Node.js 版本不支持编辑器网络代理，请使用 Node.js 22.21 或支持此功能的更新版本。');
 if(process.execArgv.includes(flag)&&configuredExclusions===noProxy)return true;
 const forwardedEnv=Object.fromEntries(Object.entries(env).filter(([key])=>!Object.hasOwn(settings,key.toLowerCase())));
 const child=spawn(process.execPath,[...process.execArgv.filter(arg=>arg!==flag),flag,...process.argv.slice(1)],{
  env:{...forwardedEnv,...settings},stdio:'inherit'
 });
 const forwardSignal=signal=>child.kill(signal);
 process.on('SIGINT',forwardSignal);
 process.on('SIGTERM',forwardSignal);
 try{
  process.exitCode=await new Promise((resolve,reject)=>{
   child.once('error',()=>reject(new Error('无法启动启用代理的编辑器。')));
   child.once('exit',(code,signal)=>resolve(code??({SIGINT:130,SIGTERM:143}[signal]??1)));
  });
 }finally{
  process.off('SIGINT',forwardSignal);
  process.off('SIGTERM',forwardSignal);
 }
 return false;
}
