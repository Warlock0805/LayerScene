import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter} from 'node:events';
import {startTestServer} from '../test-support/test-server.js';
import {openEditorPage} from '../test-support/editor-page.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../src/editor/server.js';
import {ProjectService} from '../src/editor/project-service.js';
import {createBridge} from '../src/bridge/server.js';

// 端口分配是系统边界；受控分配只用于重现 OS 偶发选择禁用端口。
function assignedPort(port){
 const server=new EventEmitter();server.closed=false;
 server.listen=(requested,host)=>{assert.equal(requested,0);assert.equal(host,'127.0.0.1');queueMicrotask(()=>server.emit('listening'));};
 server.address=()=>({address:'127.0.0.1',port});
 server.close=callback=>{server.closed=true;callback();};
 return server;
}

test('系统分配到Fetch禁用端口时关闭该服务并重选，得到可实际读取的临时服务',async t=>{
 await assert.rejects(fetch('http://127.0.0.1:6000/'),error=>error.cause?.message==='bad port');
 const rejected=assignedPort(6000),diagnostics=[];let calls=0;
 const result=await startTestServer(()=>++calls===1?rejected:createServer((req,res)=>res.end('临时工程入口可达')),{onRejectedPort:entry=>diagnostics.push(entry)});
 t.after(()=>new Promise(r=>result.server.close(r)));
 assert.equal(rejected.closed,true);assert.equal(calls,result.rejectedPorts.length+1);assert.equal(result.rejectedPorts[0],6000);assert.equal(diagnostics.length,result.rejectedPorts.length);
 assert.equal(diagnostics[0].origin,'http://127.0.0.1:6000');assert.equal(diagnostics[0].port,6000);
 assert.equal(await(await fetch(result.origin)).text(),'临时工程入口可达');
});

test('连续禁用端口在固定上限停止，保留实际端口；未知启动错误不被吞掉或重试',async()=>{
 const servers=[],diagnostics=[];
 await assert.rejects(startTestServer(()=>{const server=assignedPort(6667);servers.push(server);return server;},{onRejectedPort:entry=>diagnostics.push(entry)}),error=>error.rejectedPorts?.length===8&&error.rejectedPorts.every(port=>port===6667));
 assert.equal(servers.length,8);assert.ok(servers.every(s=>s.closed));assert.equal(diagnostics.length,8);
 const failure=Object.assign(new Error('受控系统监听错误'),{code:'EACCES'});let calls=0;
 await assert.rejects(startTestServer(()=>{calls++;const server=assignedPort(6000);server.listen=()=>queueMicrotask(()=>server.emit('error',failure));return server;}),error=>error===failure);
 assert.equal(calls,1);
});

test('异步桥接服务遇到禁用端口先完成关闭，再重建可读取的服务；监听失败保留原错误',async t=>{
 let closed=false,calls=0;
 const rejected={async listen(port){assert.equal(port,0);return 'http://127.0.0.1:6000';},async close(){await new Promise(resolve=>setImmediate(resolve));closed=true;}};
 const {server,origin}=await startTestServer(()=>{if(++calls===1)return rejected;assert.equal(closed,true);return createBridge({threadId:'01a18b5e-80fa-7bb1-8a3f-2d5ebe268797'});},{onRejectedPort(){}});
 t.after(()=>server.close());assert.ok((await(await fetch(origin+'/api/binding')).json()).sessionToken);
 const failure=new Error('受控桥接监听失败');calls=0;
 await assert.rejects(startTestServer(()=>{calls++;return {async listen(){throw failure;}};}),error=>error===failure);assert.equal(calls,1);
});

test('编辑器初始读取失败保留实际origin与Fetch错误原因',async()=>{
 await assert.rejects(openEditorPage({origin:'http://127.0.0.1:6000'}),error=>error.message.includes('http://127.0.0.1:6000')&&error.cause?.cause?.message==='bad port');
});

test('编辑器等待工程响应正文及可见画布就绪后才交付页面操作入口',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-editor-ready-')),service=new ProjectService(root),project=await service.create({name:'延迟载入工程',width:640,height:480});
 const {server,origin}=await startTestServer(()=>{
  const server=createEditorServer({root,service}),handle=server.listeners('request')[0];server.removeAllListeners('request');
  server.on('request',(req,res)=>{
   if(req.url===`/api/projects/${project.id}`){
    const end=res.end.bind(res);res.end=(body,...args)=>{res.write(body.slice(0,1));setTimeout(()=>end(body.slice(1),...args),250);};
   }
   handle(req,res);
  });return server;
 });
 t.after(async()=>{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const page=await openEditorPage({origin,projectId:project.id});t.after(()=>page.dispose());
 assert.equal(page.$('#editor').hidden,false);assert.equal(page.$('#project-title').textContent,project.name);
 await page.click('#task-recovery-button');assert.equal(page.$('#task-recovery').hidden,false);
});
