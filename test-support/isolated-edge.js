import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';

export const edgePath='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export const browserTestOptions={skip:process.env.npm_lifecycle_event==='test:browser'?false:'真实浏览器验收使用 npm run test:browser'};

async function debugPage(port){
 const address=`http://127.0.0.1:${port}/json/list`,signal=AbortSignal.timeout(5000);
 const response=await fetch(address,{signal}).catch(async error=>{
  if(error.cause?.code!=='ECONNREFUSED')throw error;
  await delay(100);
  return fetch(address,{signal});
 });
 const tabs=await response.json();
 return tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl;
}

async function waitForSocket(socket){
 let timer;
 try{
  await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(new Error('隔离浏览器调试连接超时')),5000);
   socket.onopen=resolve;
   socket.onerror=event=>reject(event.error??new Error('隔离浏览器调试连接失败'));
   socket.onclose=()=>reject(new Error('隔离浏览器调试连接已关闭'));
  });
 }finally{clearTimeout(timer);socket.onopen=socket.onerror=socket.onclose=null;}
}

// 仅打开独立测试资料目录，不连接正在使用的浏览器或产品服务。
export async function openIsolatedEdge(t,root){
 try{await access(edgePath);}catch{t.skip('本机未安装用于真实绘制的 Edge');return null;}
 const profile=join(root,'browser-profile'),child=spawn(edgePath,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
 const closed=new Promise(resolve=>child.once('close',resolve));
 let socket;
 async function stop(){
  try{socket?.close();}finally{
   if(child.pid&&child.exitCode===null&&child.signalCode===null)child.kill();
   await closed;
  }
 }
 try{
  await once(child,'spawn');
  let port;
  for(let n=0;n<100;n++){
   try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}catch{}
   if(port)break;
   await delay(100);
  }
  assert.ok(port,'隔离浏览器应建立调试连接');
  socket=new WebSocket(await debugPage(port));
  await waitForSocket(socket);
 }catch(error){
  await stop().catch(()=>{});
  throw error;
 }
 const pending=new Map();let sequence=0;
 socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const p=pending.get(message.id);pending.delete(message.id);message.error?p.reject(new Error(message.error.message)):p.resolve(message.result);}};
 socket.onclose=()=>{for(const p of pending.values())p.reject(new Error('隔离浏览器连接已关闭'));pending.clear();};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);return result.result.value;};
 async function wait(expression,polls=200){
  for(let attempt=0;attempt<polls;attempt++){
   if(await evaluate(expression))return;
   await delay(30);
  }
  throw new Error('浏览器等待失败：'+expression+'；可见内容：'+await evaluate(`document.body.innerText.slice(-3500)`));
 }
 return {call,evaluate,wait,async close(){try{await Promise.race([call('Browser.close'),delay(1000)]);}catch{}await stop();}};
}
