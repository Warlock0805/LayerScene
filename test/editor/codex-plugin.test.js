import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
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
 const child=spawn(process.execPath,[resolve('plugins/layerscene/server.mjs'),'--scope',scopePath],{stdio:['pipe','pipe','pipe'],windowsHide:true}),pending=new Map();let id=0,stderr='';
 child.stderr.on('data',b=>stderr+=b);const lines=createInterface({input:child.stdout});lines.on('line',line=>{const value=JSON.parse(line);pending.get(value.id)?.(value);pending.delete(value.id);});child.on('close',code=>{for(const done of pending.values())done({error:{message:`适配进程退出 ${code}: ${stderr}`}});pending.clear();});
 t.after(()=>{lines.close();child.kill();});
 const rpc=(method,params={})=>new Promise((done,reject)=>{const current=++id;const timeout=setTimeout(()=>reject(new Error(`等待 ${method} 超时: ${stderr}`)),5000);pending.set(current,value=>{clearTimeout(timeout);done(value);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:current,method,params})+'\n');});
 const tool=async(name,args={})=>{const value=await rpc('tools/call',{name,arguments:args});assert.equal(value.error,undefined,JSON.stringify(value.error));return value.result;};
 return {...running,root,p,scope,call,envelopes,rpc,tool};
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
 assert.equal(JSON.stringify(completed).includes(e.callback.token),false);
 await f.call(`/api/projects/${f.p.id}/adopt-candidate`,{candidateId:completed.structuredContent.application.candidateId});await f.call(`/api/projects/${f.p.id}/save`,{});const reopened=await f.call(`/api/projects/${f.p.id}/open`,{});assert.equal(reopened.pages[0].instances[0].content,'接入成功');assert.deepEqual(reopened.pages[0].instances[0].style,f.p.pages[0].instances[0].style);assert.equal(f.envelopes.length,1);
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
