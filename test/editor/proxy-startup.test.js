import {execFile,spawn} from 'node:child_process';
import http, {createServer} from 'node:http';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import test from 'node:test';
import {startTestServer} from '../../test-support/test-server.js';

const proxyTestEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!['http_proxy','https_proxy','no_proxy','node_use_env_proxy','node_options'].includes(key.toLowerCase())));

test('编辑器出站请求使用配置的代理，本机及已排除地址保持直接访问', {skip:!http.setGlobalProxyFromEnv}, async t=>{
 const local=await startTestServer(()=>createServer((request,response)=>response.end('editor loopback')));
 t.after(()=>local.server.close());
 const observed=[];
 const proxyServer=createServer((request,response)=>{
  observed.push(request.url);
  response.end('configured proxy');
 });
 proxyServer.on('connect',(request,socket)=>{
  observed.push(request.url);
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  socket.once('data',()=>socket.end('HTTP/1.1 200 OK\r\nContent-Length: 16\r\nConnection: close\r\n\r\nconfigured proxy'));
 });
 proxyServer.listen(0,'127.0.0.1');
 await once(proxyServer,'listening');
 t.after(()=>proxyServer.close());
 const proxyOrigin='http://127.0.0.1:'+proxyServer.address().port;
 const script=`
  import {configureEditorProxy} from './src/editor/proxy-env.js';
  await configureEditorProxy();
  const external=await (await fetch('http://outside.invalid/config')).text();
  const local=await (await fetch(${JSON.stringify(local.origin)})).text();
  const preserved=await fetch('http://excluded.invalid/',{signal:AbortSignal.timeout(3000)}).then(()=>false,()=>true);
  console.log(JSON.stringify({external,local,preserved}));
 `;
 const result=await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{
  cwd:new URL('../../',import.meta.url),windowsHide:true,timeout:10000,
  env:{...proxyTestEnv,http_proxy:proxyOrigin,no_proxy:'excluded.invalid'}
 });
 assert.deepEqual(JSON.parse(result.stdout),{external:'configured proxy',local:'editor loopback',preserved:true});
 assert.equal(observed.length,1);
 assert.match(observed[0],/outside\.invalid/);
});

test('代理重启模式收到 SIGTERM 时关闭其子进程的监听端口',{
 skip:!process.allowedNodeEnvironmentFlags.has('--use-env-proxy')
},async t=>{
 const script=`
  import http from 'node:http';
  import {configureEditorProxy} from './src/editor/proxy-env.js';
  delete http.setGlobalProxyFromEnv;
  if(process.platform==='win32'&&!process.execArgv.includes('--use-env-proxy')){
   process.stdin.once('data',()=>process.emit('SIGTERM','SIGTERM'));
  }
  if(!await configureEditorProxy())process.exit(process.exitCode);
  http.createServer((request,response)=>response.end('listening')).listen(0,'127.0.0.1',function(){
   console.log(JSON.stringify({pid:process.pid,port:this.address().port}));
  });
 `;
 const supervisor=spawn(process.execPath,['--input-type=module','-e',script],{
  cwd:new URL('../../',import.meta.url),windowsHide:true,
  env:{...proxyTestEnv,http_proxy:'http://127.0.0.1:1'},stdio:['pipe','pipe','inherit']
 });
 const lines=createInterface({input:supervisor.stdout});
 let childPid,stopped=false;
 t.after(()=>{
  lines.close();
  supervisor.stdin.destroy();
  supervisor.kill();
  if(childPid&&!stopped)try{process.kill(childPid);}catch(error){if(error.code!=='ESRCH')throw error;}
 });
 const [line]=await once(lines,'line',{signal:AbortSignal.timeout(8000)});
 const {pid,port}=JSON.parse(line);
 childPid=pid;
 assert.notEqual(pid,supervisor.pid);
 const address='http://127.0.0.1:'+port;
 assert.equal(await (await fetch(address)).text(),'listening');
 const exited=once(supervisor,'exit',{signal:AbortSignal.timeout(5000)});
 if(process.platform==='win32')supervisor.stdin.write('SIGTERM');
 else supervisor.kill('SIGTERM');
 assert.deepEqual(await exited,[143,null]);
 await assert.rejects(fetch(address));
 stopped=true;
});
