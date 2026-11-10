import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-credentials-'));
 const scope={projectId:'project-1',pageId:'page-1',instanceId:'text-1',targetThreadId:'thread-1',role:'component-production',allowSubmit:true};
 const project={id:'project-1',name:'凭据更新验收',revision:7,pages:[{id:'page-1',name:'确认页',width:128,height:128,instances:[{id:'text-1',type:'text',content:'原文字'}]}]};
 const requests=[];let token='first-test-token',intercept;
 const running=await startTestServer(()=>createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const request={method:req.method,path:req.url,token:req.headers['x-layerscene-token'],session:req.headers['x-layerscene-session'],body:body?JSON.parse(body):undefined};requests.push(request);
  const send=(status,value)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));};
  if(req.url==='/'){res.end(`<meta name="editor-token" content="${token}">`);return;}
  if(intercept?.(request,send))return;
  if(req.headers['x-layerscene-token']!==token){send(403,{error:'连接凭据已失效，请刷新编辑器'});return;}
  if(req.method==='GET'&&req.url==='/api/projects/project-1'){send(200,project);return;}
  if(req.method==='GET'&&req.url==='/api/codex/binding'){send(200,{sessionToken:'original-session'});return;}
  send(404,{error:'原请求不存在'});
 }));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));await rm(root,{recursive:true,force:true});});
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify({...scope,origin:running.origin}));
 const child=spawn(process.execPath,[resolve('plugins/layerscene/server.mjs'),'--scope',scopePath],{stdio:['pipe','pipe','pipe'],windowsHide:true});
 const pending=new Map();let id=0,stderr='';child.stderr.on('data',chunk=>stderr+=chunk);
 const lines=createInterface({input:child.stdout});lines.on('line',line=>{const value=JSON.parse(line);pending.get(value.id)?.(value);pending.delete(value.id);});
 child.on('close',code=>{for(const done of pending.values())done({error:{message:`适配进程退出 ${code}: ${stderr}`}});pending.clear();});
 t.after(()=>{lines.close();child.kill();});
 const tool=(name,args={})=>new Promise((done,reject)=>{
  const current=++id,timeout=setTimeout(()=>reject(new Error(`等待工具超时: ${stderr}`)),5000);
  pending.set(current,value=>{clearTimeout(timeout);assert.equal(value.error,undefined,JSON.stringify(value.error));done(value.result);});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:current,method:'tools/call',params:{name,arguments:args}})+'\n');
 });
 return {scope,requests,tool,rotate(){token='second-test-token';},intercept(handler){intercept=handler;}};
}

test('插件在入口凭据更新后仍读取同一批准文字目标',async t=>{
 const f=await fixture(t);
 const initial=await f.tool('layerscene_read_target');assert.equal(initial.isError,undefined,JSON.stringify(initial));assert.equal(initial.structuredContent.target.content,'原文字');
 f.rotate();
 const result=await f.tool('layerscene_read_target');
 assert.equal(result.isError,undefined,JSON.stringify(result));
 assert.equal(result.structuredContent.projectId,'project-1');assert.equal(result.structuredContent.target.id,'text-1');
 assert.deepEqual(f.requests.map(({method,path})=>({method,path})),[
  {method:'GET',path:'/'},{method:'GET',path:'/api/projects/project-1'},
  {method:'GET',path:'/api/projects/project-1'},{method:'GET',path:'/'},{method:'GET',path:'/api/projects/project-1'}
 ]);
});

test('刷新后的只读资源仍拒绝授权时明确失败且停止重查',async t=>{
 const f=await fixture(t);await f.tool('layerscene_read_target');f.rotate();
 f.intercept((request,send)=>{if(request.path==='/api/projects/project-1'){send(403,{error:'范围授权已失效'});return true;}});
 const start=f.requests.length,result=await f.tool('layerscene_read_target');
 assert.equal(result.isError,true);assert.equal(result.structuredContent,undefined);assert.match(result.content[0].text,/范围授权已失效/);
 assert.deepEqual(f.requests.slice(start).map(({method,path})=>({method,path})),[
  {method:'GET',path:'/api/projects/project-1'},{method:'GET',path:'/'},{method:'GET',path:'/api/projects/project-1'}
 ]);
 const next=f.requests.length,again=await f.tool('layerscene_read_target');assert.equal(again.isError,true);
 assert.deepEqual(f.requests.slice(next).map(r=>r.path),['/api/projects/project-1','/']);
});

test('原请求查询只更新入口凭据并保留原请求和会话范围',async t=>{
 const f=await fixture(t);await f.tool('layerscene_read_target');let rotated=false;
 f.intercept((request,send)=>{
  if(request.path!=='/api/codex/requests/original-request')return;
  if(!rotated){rotated=true;f.rotate();send(403,{error:'连接凭据已失效，请刷新编辑器'});return true;}
  send(200,{requestId:'original-request',targetThreadId:'thread-1',context:{projectId:'project-1',pageId:'page-1',instanceId:'text-1'},status:'unknown',lastConfirmedStatus:'queued'});return true;
 });
 const result=await f.tool('layerscene_request_state',{requestId:'original-request'});
 assert.equal(result.isError,undefined);assert.equal(result.structuredContent.requestId,'original-request');assert.equal(result.structuredContent.status,'unknown');
 assert.deepEqual(f.requests.filter(r=>r.path.startsWith('/api/codex/requests/')).map(({method,path,session})=>({method,path,session})),[
  {method:'GET',path:'/api/codex/requests/original-request',session:'original-session'},
  {method:'GET',path:'/api/codex/requests/original-request',session:'original-session'}
 ]);
 assert.equal(f.requests.some(r=>r.method==='POST'),false);
 f.intercept((request,send)=>{if(request.path==='/api/codex/requests/original-request'){send(403,{error:'原请求会话授权已失效'});return true;}});
 const denied=await f.tool('layerscene_request_state',{requestId:'original-request'});
 assert.equal(denied.isError,true);assert.equal(denied.structuredContent,undefined);assert.match(denied.content[0].text,/原请求会话授权已失效/);
 assert.equal(f.requests.some(r=>r.method==='POST'),false);
});

test('凭据更新后的原请求返回仍须匹配批准工程和文字目标',async t=>{
 const f=await fixture(t);await f.tool('layerscene_read_target');let rotated=false;
 f.intercept((request,send)=>{
  if(request.path!=='/api/codex/requests/original-request')return;
  if(!rotated){rotated=true;f.rotate();send(403,{error:'连接凭据已失效，请刷新编辑器'});return true;}
  send(200,{requestId:'original-request',targetThreadId:'thread-1',context:{projectId:'another-project',pageId:'page-1',instanceId:'text-1'},status:'completed'});return true;
 });
 const result=await f.tool('layerscene_request_state',{requestId:'original-request'});
 assert.equal(result.isError,true);assert.equal(result.structuredContent,undefined);assert.match(result.content[0].text,/超出限定工程/);
 assert.equal(f.requests.some(r=>r.method==='POST'),false);
});

test('文字提交收到凭据拒绝后保留失败且不自动重派POST',async t=>{
 const f=await fixture(t);await f.tool('layerscene_read_target');
 f.intercept((request,send)=>{
  if(request.method!=='POST')return;
  f.rotate();send(403,{error:'提交凭据已失效，请刷新编辑器'});return true;
 });
 const result=await f.tool('layerscene_submit_text_edit',{requestId:'original-submit',text:'改成确认成功'});
 assert.equal(result.isError,true);assert.equal(result.structuredContent,undefined);assert.match(result.content[0].text,/提交凭据已失效/);
 const submissions=f.requests.filter(r=>r.method==='POST');assert.equal(submissions.length,1);
 assert.equal(submissions[0].path,'/api/codex/requests');assert.equal(submissions[0].body.requestId,'original-submit');assert.equal(submissions[0].body.context.projectId,'project-1');
 assert.equal(f.requests.at(-1).method,'POST');
 const read=await f.tool('layerscene_read_target');assert.equal(read.structuredContent.target.id,'text-1');
 assert.equal(f.requests.filter(r=>r.method==='POST').length,1);
});
