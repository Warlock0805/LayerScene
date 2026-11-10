import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createServer} from 'node:http';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t,{routing=false,allowSubmit=true,role='component-production',receipt={receipt:'受控宿主已接收'}}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-')),envelopes=[],threadId='00000000-0000-0000-0000-000000000092';
 const running=await startTestServer(()=>createEditorServer({root,codex:{routing,threadId,timeoutMs:80,transport:{async submit(envelope){envelopes.push(envelope);return receipt;}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});return r.json();};
 let p=await call('/api/projects',{name:'入口能力验收',width:128,height:128});p=await call(`/api/projects/${p.id}/text`,{content:'原始文字'});
 const scope={origin:running.origin,projectId:p.id,pageId:p.pages[0].id,instanceId:p.pages[0].instances[0].id,targetThreadId:threadId,role,allowSubmit},scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify(scope));
 return {...running,root,p,scope,call,envelopes,...plugin(t,scopePath)};
}

function plugin(t,scopePath,{timeoutMs=5000}={}){
 const child=spawn(process.execPath,[resolve('plugins/layerscene/server.mjs'),'--scope',scopePath],{stdio:['pipe','pipe','pipe'],windowsHide:true}),pending=new Map();let id=0,stderr='';
 child.stderr.on('data',b=>stderr+=b);const lines=createInterface({input:child.stdout});lines.on('line',line=>{const value=JSON.parse(line);pending.get(value.id)?.(value);pending.delete(value.id);});child.on('close',code=>{for(const done of pending.values())done({error:{message:`适配进程退出 ${code}: ${stderr}`}});pending.clear();});
 t.after(()=>{lines.close();child.kill();});
 const rpc=(method,params={})=>new Promise((done,reject)=>{const current=++id;const timeout=setTimeout(()=>reject(new Error(`等待 ${method} 超时: ${stderr}`)),timeoutMs);pending.set(current,value=>{clearTimeout(timeout);done(value);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:current,method,params})+'\n');});
 const tool=async(name,args={})=>{const value=await rpc('tools/call',{name,arguments:args});assert.equal(value.error,undefined,JSON.stringify(value.error));return value.result;};
 return {rpc,tool};
}

test('MCP 入口读取限定工程与同一文字目标，并准确报告宿主身份尚未核验',async t=>{
 const f=await fixture(t);const init=await f.rpc('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'controlled-test',version:'1'}});assert.equal(init.result.serverInfo.name,'layerscene');
 const result=await f.tool('layerscene_read_target');assert.equal(result.structuredContent.projectId,f.p.id);assert.equal(result.structuredContent.target.content,'原始文字');assert.equal(result.structuredContent.hostIdentity,'unverified');assert.equal(result.structuredContent.role,'component-production');assert.equal(f.envelopes.length,0);
 assert.deepEqual(result.structuredContent.page,{id:f.p.pages[0].id,width:128,height:128});
 const tools=await f.rpc('tools/list');assert.deepEqual(tools.result.tools[0]._meta['openai/ui'].entrypoints,[{type:'thread'},{type:'global'}]);
 const resource=await f.rpc('resources/read',{uri:'ui://layerscene/canvas-v1.html'});assert.equal(resource.result.contents[0].mimeType,'text/html;profile=mcp-app');assert.match(resource.result.contents[0].text,/tools\/call/);
});

test('文字面板只在明确许可的组件制作范围开放提交',async t=>{
 const writable=await fixture(t),readonly=await fixture(t,{allowSubmit:false}),design=await fixture(t,{role:'interface-design'});
 assert.equal((await writable.tool('layerscene_read_target')).structuredContent.textSubmissionAllowed,true);
 for(const f of [readonly,design]){
  assert.equal((await f.tool('layerscene_read_target')).structuredContent.textSubmissionAllowed,false);
  const blocked=await f.tool('layerscene_submit_text_edit',{requestId:'scope-readonly',text:'改成接入成功'});
  assert.equal(blocked.isError,true);assert.equal(f.envelopes.length,0);
 }
});

test('MCP 提交原文字请求，重复操作与未知查询不重发，认证迟到回传可在本地采用并保存重开',async t=>{
 const f=await fixture(t),input={requestId:'plugin-edit-1',text:'把原始文字改为接入成功'};
 const queued=await f.tool('layerscene_submit_text_edit',input);assert.equal(queued.structuredContent.requestId,input.requestId);assert.equal(queued.structuredContent.targetThreadId,f.scope.targetThreadId);
 await f.tool('layerscene_submit_text_edit',input);assert.equal(f.envelopes.length,1);
 const wrong=await f.tool('layerscene_submit_text_edit',{...input,text:'另一项要求'});assert.equal(wrong.isError,true);assert.equal(f.envelopes.length,1);
 await new Promise(r=>setTimeout(r,100));assert.equal((await f.tool('layerscene_request_state',{requestId:input.requestId})).structuredContent.status,'unknown');assert.equal(f.envelopes.length,1);
 const e=f.envelopes[0],response=await fetch(e.callback.url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'已完成文字候选',source:{host:'controlled-host',interface:'controlled callback',responseId:'controlled-response'},result:{projectId:e.context.projectId,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'接入成功'}}]}})});assert.equal(response.status,200);
 const completed=await f.tool('layerscene_request_state',{requestId:input.requestId});assert.equal(completed.structuredContent.status,'completed');assert.equal(completed.structuredContent.application.status,'candidate');assert.equal((await f.call(`/api/projects/${f.p.id}`)).pages[0].instances[0].content,'原始文字');
 assert.equal(completed.structuredContent.currentCandidate.status,'candidate');
 assert.equal(JSON.stringify(completed).includes(e.callback.token),false);
 const requestBefore=(await f.call(`/api/projects/${f.p.id}`)).instanceEditing.requests;
 await f.call(`/api/projects/${f.p.id}/adopt-candidate`,{candidateId:completed.structuredContent.application.candidateId});await f.call(`/api/projects/${f.p.id}/save`,{});const reopened=await f.call(`/api/projects/${f.p.id}/open`,{});assert.equal(reopened.pages[0].instances[0].content,'接入成功');assert.deepEqual(reopened.pages[0].instances[0].style,f.p.pages[0].instances[0].style);assert.equal(f.envelopes.length,1);
 const adopted=await f.tool('layerscene_request_state',{requestId:input.requestId});
 assert.deepEqual(adopted.structuredContent.currentCandidate,{candidateId:completed.structuredContent.application.candidateId,status:'adopted',adoptedAt:reopened.instanceEditing.candidates[0].adoptedAt,revision:reopened.revision});
 for(const key of ['status','response','source','application'])assert.deepEqual(adopted.structuredContent[key],completed.structuredContent[key]);
 assert.deepEqual(reopened.instanceEditing.requests,requestBefore);assert.equal(reopened.instanceEditing.requests.length,1);
 assert.equal(f.envelopes.length,1);
});

test('公开状态查询在当前工程读取失败、候选缺失或关联不符时保留原终态与限定范围',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-state-boundary-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const scope={projectId:'project-1',pageId:'page-1',instanceId:'text-1',targetThreadId:'thread-1',role:'component-production'},requestId='original-1';
 const original={requestId,status:'completed',targetThreadId:scope.targetThreadId,context:scope,response:'已完成文字候选',source:{host:'controlled-host'},application:{status:'candidate',candidateId:'candidate-1',message:'候选已保存，请比较后明确采用。'}};
 const candidate={id:'candidate-1',requestId,pageId:scope.pageId,instanceId:scope.instanceId,status:'candidate',preview:{content:'仅供本地比较'}};
 const project={id:scope.projectId,revision:9,pages:[{id:scope.pageId,instances:[{id:scope.instanceId,type:'text',content:'仅供本地读取'}]}],instanceEditing:{candidates:[candidate]}};
 let snapshot=project,unavailable=false,record=original;const paths=[];
 const running=await startTestServer(()=>createServer((req,res)=>{
  paths.push({method:req.method,path:req.url});res.setHeader('content-type','application/json');
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<meta name="editor-token" content="controlled-token">');}
  if(req.url==='/api/codex/binding')return res.end(JSON.stringify({sessionToken:'controlled-session'}));
  if(req.url===`/api/codex/requests/${requestId}`)return res.end(JSON.stringify(record));
  if(req.url===`/api/projects/${scope.projectId}`){res.statusCode=unavailable?503:200;return res.end(JSON.stringify(unavailable?{error:'工程暂不可用'}:snapshot));}
  res.statusCode=404;res.end('{}');
 }));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify({...scope,origin:running.origin}));const f=plugin(t,scopePath);
 snapshot={...project,pages:[{id:scope.pageId,instances:[{id:scope.instanceId,type:'text',content:candidate.preview.content}]}]};
 const sameText=await f.tool('layerscene_request_state',{requestId});assert.equal(sameText.structuredContent.currentCandidate.status,'candidate');
 const snapshots=[null,{...project,id:'another-project'},{...project,pages:[]},{...project,pages:[{id:scope.pageId,instances:[]}]},{...project,instanceEditing:{candidates:[]}},...['id','requestId','pageId','instanceId'].map(key=>({...project,instanceEditing:{candidates:[{...candidate,[key]:'other-target',status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z'}]}}))];
 for(snapshot of snapshots){
  unavailable=snapshot===null;const result=await f.tool('layerscene_request_state',{requestId});
  assert.equal(result.isError,undefined);const value=result.structuredContent;
  for(const key of ['status','response','source','application'])assert.deepEqual(value[key],original[key]);
  assert.deepEqual(value.currentCandidate,{candidateId:'candidate-1',status:'unverified'});
  assert.equal(JSON.stringify(value).includes('仅供本地'),false);
 }
 unavailable=false;snapshot={...project,instanceEditing:{candidates:[{...candidate,status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z',conflict:true,unrelated:{secret:'其他目标内容'}}]}};
 const adopted=await f.tool('layerscene_request_state',{requestId});assert.deepEqual(adopted.structuredContent.currentCandidate,{candidateId:'candidate-1',status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z',revision:9});
 assert.equal(JSON.stringify(adopted).includes('其他目标内容'),false);
 snapshot=project;record={...original,status:'failed',error:'原执行失败',application:undefined};
 const failed=await f.tool('layerscene_request_state',{requestId});assert.equal(failed.structuredContent.status,'failed');assert.equal(failed.structuredContent.error,'原执行失败');
 record={...original,context:{...scope,instanceId:'another-text'}};const before=paths.length;
 const denied=await f.tool('layerscene_request_state',{requestId});assert.equal(denied.isError,true);assert.match(denied.content[0].text,/超出限定/);assert.equal(paths.slice(before).some(p=>p.path.startsWith('/api/projects/')),false);
 assert.ok(paths.every(p=>p.method==='GET'));assert.deepEqual([...new Set(paths.map(p=>p.path))].sort(),['/','/api/codex/binding',`/api/codex/requests/${requestId}`,`/api/projects/${scope.projectId}`].sort());
});

test('当前工程响应挂起时在面板截止前降级返回已确认的原执行回执',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-state-deadline-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const scope={projectId:'project-1',pageId:'page-1',instanceId:'text-1',targetThreadId:'thread-1',role:'component-production'},requestId='original-deadline';
 const original={requestId,status:'completed',targetThreadId:scope.targetThreadId,context:scope,response:'已完成文字候选',source:{host:'controlled-host'},application:{status:'candidate',candidateId:'candidate-1'}};
 let projectReads=0;
 const running=await startTestServer(()=>createServer((req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<meta name="editor-token" content="controlled-token">');}
  if(req.url==='/api/codex/binding')return res.end(JSON.stringify({sessionToken:'controlled-session'}));
  if(req.url===`/api/codex/requests/${requestId}`){setTimeout(()=>res.end(JSON.stringify(original)),2500);return;}
  if(req.url===`/api/projects/${scope.projectId}`){projectReads++;res.writeHead(200);res.flushHeaders();return;}
  res.writeHead(404);res.end('{}');
 }));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify({...scope,origin:running.origin}));
 // 宿主面板等待 10 秒；测试要求降级回包在 9.5 秒内可用，给消息传递留下余量。
 const f=plugin(t,scopePath,{timeoutMs:9500}),result=await f.tool('layerscene_request_state',{requestId});
 assert.equal(result.isError,undefined);
 for(const key of ['status','response','source','application'])assert.deepEqual(result.structuredContent[key],original[key]);
 assert.deepEqual(result.structuredContent.currentCandidate,{candidateId:'candidate-1',status:'unverified'});
 assert.equal(projectReads,1);
});

test('生产身份未核验时拒绝派发，限定工程仍可读取和本地编辑',async t=>{
 const f=await fixture(t,{routing:true});
 const blocked=await f.tool('layerscene_submit_text_edit',{requestId:'production-proof-missing',text:'改成新文字'});assert.equal(blocked.isError,true);assert.match(blocked.content[0].text,/项目|绑定|聊天/);assert.equal(f.envelopes.length,0);
 const foreign=await f.tool('layerscene_read_target',{projectId:'another-project'});assert.equal(foreign.isError,true);
 const unknown=await f.tool('layerscene_request_state',{requestId:'missing'});assert.equal(unknown.isError,true);assert.equal(f.envelopes.length,0);
 await f.call(`/api/projects/${f.p.id}/text/${f.scope.instanceId}`,{pageId:f.scope.pageId,content:'本地继续编辑'});
 const local=await f.tool('layerscene_read_target');assert.equal(local.structuredContent.target.content,'本地继续编辑');assert.equal(local.structuredContent.hostIdentity,'unverified');
});

test('宿主忙碌时原请求保持排队，重复提交与查询均不增加派发',async t=>{
 const f=await fixture(t,{receipt:{reasonCode:'busy'}}),input={requestId:'plugin-busy-1',text:'改成确认成功'};
 await f.tool('layerscene_submit_text_edit',input);
 const state=await f.tool('layerscene_request_state',{requestId:input.requestId});
 assert.equal(state.structuredContent.lastConfirmedStatus,'queued');assert.equal(state.structuredContent.reasonCode,'busy');
 await f.tool('layerscene_submit_text_edit',input);await f.tool('layerscene_request_state',{requestId:input.requestId});
 assert.equal(f.envelopes.length,1);assert.equal((await f.call(`/api/projects/${f.p.id}`)).pages[0].instances[0].content,'原始文字');
});
