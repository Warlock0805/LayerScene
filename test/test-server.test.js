import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter} from 'node:events';
import {startTestServer} from '../test-support/test-server.js';
import {openEditorPage} from '../test-support/editor-page.js';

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

test('编辑器初始读取失败保留实际origin与Fetch错误原因',async()=>{
 await assert.rejects(openEditorPage({origin:'http://127.0.0.1:6000'}),error=>error.message.includes('http://127.0.0.1:6000')&&error.cause?.cause?.message==='bad port');
});
