import {execFile} from 'node:child_process';
import http, {createServer} from 'node:http';
import {once} from 'node:events';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import test from 'node:test';
import {startTestServer} from '../../test-support/test-server.js';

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
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!['http_proxy','https_proxy','no_proxy','node_use_env_proxy','node_options'].includes(key.toLowerCase())));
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
  env:{...env,http_proxy:proxyOrigin,no_proxy:'excluded.invalid'}
 });
 assert.deepEqual(JSON.parse(result.stdout),{external:'configured proxy',local:'editor loopback',preserved:true});
 assert.equal(observed.length,1);
 assert.match(observed[0],/outside\.invalid/);
});
