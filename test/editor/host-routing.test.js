import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, rm, rename, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { startTestServer } from '../../test-support/test-server.js';
import { labeledPng } from '../../test-support/labeled-png.js';
import { createQueueTransport } from '../../src/bridge/queue-transport.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, assertWorkflowPreflight, bindWorkflowChat, visible } from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { createContinuousCreation } from '../../src/editor/continuous-creation.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';

async function verifyHostAccess({binding,manifest}){
 const {digest,...content}=manifest;
 const files=await Promise.all(manifest.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true})));
 return {status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:createHash('sha256').update(JSON.stringify(content)).digest('hex'),files};
}

const identityProofs=new Map();
const thread='00000000-0000-0000-0000-000000000031';
async function fixture(t,root,transportFactory,codexOptions={}){
 root??=await mkdtemp(join(tmpdir(),'ls-host-routing-'));
 const service=new ProjectService(root),envelopes=[],capabilities={status:'verified'},proofs=identityProofs.get(root)??new Map();identityProofs.set(root,proofs);
 const transport=transportFactory?transportFactory(root):{async submit(e){envelopes.push(e);return {receipt:'queued'};}};
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{privateDirectory:join(root,'.test-private'),openClient:async()=>({status:'opened'}),verifyIdentity:async({proof})=>proofs.get(proof)},codex:{routing:true,verifyHostAccess,verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),transport,...codexOptions,checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,capabilities[k]??{status:capabilities.status,evidence:'受控宿主边界'}]))}}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,value,headers={})=>{const r=await fetch(origin+path,{method:value===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:value===undefined?undefined:JSON.stringify(value)});const output={status:r.status,value:await r.json()};if(value&&((r.status===202&&/^\/api\/[^/]*codex\/requests$/.test(path))||(r.status===200&&path.endsWith('/continuous-analysis')))&&output.value.requestId)await dispatched({envelopes,call},output.value.requestId);return output;};
 const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 t.after(async()=>{await stop();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});
 return {root,service,envelopes,call,stop,origin,proofs,capabilities};
}
async function dispatched(f,requestId){
 const deadline=Date.now()+10000;
 while(Date.now()<deadline){
  const envelope=f.envelopes.find(e=>e.requestId===requestId);
  if(envelope){
   const prefix=new URL(envelope.callback.url).pathname.split('/callback/')[0],binding=(await f.call(prefix+'/binding')).value;
   const current=await f.call(prefix+'/requests/'+encodeURIComponent(requestId),undefined,{'x-layerscene-session':binding.sessionToken});
   if(current.value.status!=='submitting')return envelope;
  }
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.fail('受控宿主未收到原请求：'+requestId);
}
async function dispatchedText(f,text){
 const deadline=Date.now()+10000;
 while(Date.now()<deadline){const envelope=f.envelopes.find(e=>e.context.kind!=='host-operation'&&e.text===text);if(envelope)return dispatched(f,envelope.requestId);await new Promise(resolve=>setTimeout(resolve,10));}
 assert.fail('受控宿主未收到明确开始的原输入：'+text);
}

async function claimed(f,e){
 const result=await f.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 assert.equal(result.status,200);return result.value;
}
async function result(f,e,c,result,status='completed'){
 if(result?.thread&&c.request.kind==='threads.inspect')await f.call(e.management.url+'/begin-initialize',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 if(result?.thread){const proof=randomUUID();f.proofs.set(proof,{operationId:c.request.operationId,digest:c.inputDigest,host:result.thread.hostId,projectId:result.thread.projectId,threadId:result.thread.threadId});result={...result,proof};}
 return f.call(e.management.url+'/result',{claimId:c.claimId,inputDigest:e.management.inputDigest,status,result},{authorization:`Bearer ${e.management.token}`});
}
async function startPlanning(f,e){
 for(const operation of ['execution-claim','execution-start']){
  const r=await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',result:{operation,executorId:'controlled-'+e.requestId,coordinatorThreadId:e.targetThreadId,capacity:2,evidence:'受控外部执行者，用于原路由业务回归'}},{authorization:`Bearer ${e.callback.token}`});
  assert.equal(r.status,200);
 }
}
async function preparedProject(f,p){
 await f.service.selectCodexProject(p.id,{host:'local',projectId:'real-project',name:'游戏UI',actor:'user'});
 await f.service.bindConversation(p.id,{role:'planning',operationId:'seed-'+p.id,actor:'user',evidence:'受控已核验初次绑定',binding:{host:'local',projectId:'real-project',threadId:randomUUID(),title:'工程规划'}});
 const refresh=await f.call('/api/host/projects',{operationId:'list-'+p.id,workspaceId:p.id});assert.equal(refresh.status,202);
 const e=f.envelopes.at(-1),c=await claimed(f,e);assert.equal(e.context.kind,'host-operation');assert.equal(e.targetThreadId,f.service.conversationState(p.id).planning.current.threadId);
 assert.equal((await result(f,e,c,{projects:[{projectId:'real-project',hostId:'local',projectKind:'local',label:'游戏UI',path:'E:\\LayerScene'}]})).status,200);
 return p;
}
async function selected(f){return preparedProject(f,(await f.call('/api/projects',{name:'奖励',width:512,height:512})).value);}
async function created(f,p,role,threadId=thread,pageId=p.pages[0].id){
 const state=f.service.conversationState(p.id,{pageId}),existing=role==='planning'?state.planning.current:state.editing.current;
 const pending=await f.call(`/api/projects/${p.id}/conversations/${existing?'associate':'ensure'}`,{operationId:`${p.id}-${role}-${threadId}`,role,pageId,confirmed:true,...(existing?{threadId,previousBindingId:existing.id}:{})});
 assert.equal(pending.status,200,JSON.stringify(pending.value));
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 if(!existing)assert.equal((await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`})).value.execute,true);
 const r=await result(f,e,c,{thread:{threadId,hostId:'local',projectId:'real-project',title:role==='planning'?'项目规划':'奖励编辑',role,workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:existing?'list_threads':'create_thread',environment:'local'},...(!existing?{toolResult:{threadId,hostId:'local'}}:{})});
 assert.equal(r.status,200,JSON.stringify(r.value));return r.value.binding;
}

test('未绑定工程点击业务保留草稿并展示准备入口，可返回原界面继续编辑',async t=>{
 const f=await fixture(t),p=await f.service.create({name:'等待绑定',width:512,height:512});await f.service.addText(p.id,{content:'购买'});
 const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('.instance');await page.click('#generation-button');
 assert.ok(visible(page.$('#codex-instruction')));assert.ok(visible(page.$('#codex-submit')));
 page.$('#codex-instruction').value='改为立即领取';
 page.$('#codex-submit').focus();
 await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assert.equal(f.envelopes.length,0);assert.equal(f.service.conversationState(p.id).codexProject,null);assert.equal(page.$('#codex-instruction').value,'改为立即领取');
 assert.equal(page.$('#codex-submit').disabled,false);assert.equal(page.$('#project-onboarding').hidden,true);
 await assertBindingRoundTrip(page,'#component-generation',['#codex-instruction','#codex-submit'],{focus:'#codex-submit'});
 assert.equal(page.$('#codex-instruction').value,'改为立即领取');assert.equal(f.envelopes.length,0);
});

test('文字修改已绑定时留在制作面板并显示具体投递能力失败',async t=>{
 const f=await fixture(t),p=await selected(f),binding=await created(f,p,'editing');
 await f.service.addText(p.id,{content:'购买'});
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('.instance');await page.click('#generation-button');
 const instruction=$('#codex-instruction'),submit=$('#codex-submit');
 assert.ok(visible(instruction)&&visible(submit));assert.equal(submit.disabled,false);
 const count=f.envelopes.length;
 f.capabilities.messageDelivery={status:'unavailable',message:'当前主聊天暂停接收业务消息'};
 instruction.value='改为立即领取';submit.focus();
 await submit.parentElement.onsubmit({preventDefault(){}});await page.idle();
 assertWorkflowPreflight(page,{binding:false,detail:/消息投递.*当前主聊天暂停接收业务消息/});
 assert.ok(visible($('#component-generation')));assert.equal($('#codex-instruction'),instruction);assert.equal(instruction.value,'改为立即领取');
 assert.ok(visible($('#workflow-preflight-recheck')));
 await page.click('#workflow-preflight-recheck');
 assertWorkflowPreflight(page,{binding:false,detail:/消息投递.*当前主聊天暂停接收业务消息/});
 delete f.capabilities.messageDelivery;
 await page.click('#workflow-preflight-recheck');
 assert.match($('#workflow-preflight').querySelector('p').textContent,/预检已通过/);
 assert.equal($('#conversation-workbench').hidden,true);
 assert.equal(instruction.value,'改为立即领取');
 assert.equal(f.service.conversationState(p.id).editing.current.id,binding.id);
 assert.equal(f.envelopes.length,count);
});

test('原对象准备完成后返回原功能按同一请求的候选状态替换准备失败提示',async t=>{
 const f=await fixture(t),p=await selected(f);await f.service.addText(p.id,{content:'购买'});const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());
 await page.click('.instance');await page.click('#generation-button');assert.ok(visible(page.$('#codex-instruction')));
 page.$('#codex-instruction').value='改为立即领取';await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assertWorkflowPreflight(page,{binding:true});await page.click('#workflow-preflight-binding');
 const draft=(await f.call(`/api/projects/${p.id}/pending-drafts`)).value.drafts[0];await created(f,p,'editing');const reviewed=await f.call(`/api/projects/${p.id}/pending-drafts/${draft.id}/review`,{confirmed:true});assert.equal(reviewed.value.canStart,true);const sent=await f.call(`/api/projects/${p.id}/pending-drafts/${draft.id}/submit`,{confirmed:true,revision:reviewed.value.draft.revision});assert.equal(sent.status,200);const e=await dispatched(f,draft.operation.input.requestId),done=await f.call('/api/codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'原请求文字候选已保存',source:{host:'local',interface:'controlled host',responseId:'prepared-original'},result:{projectId:p.id,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}]}},{authorization:'Bearer '+e.callback.token});assert.equal(done.status,200);assert.equal(done.value.application.status,'candidate');
 await page.click('#conversation-back');await page.click('#generation-button');await page.advanceTimers(1200);await page.idle();assert.ok(page.$('#preview-'+done.value.application.candidateId));assert.match(page.$('#codex-status').textContent,/候选已保存|已收到回复/);assert.doesNotMatch(page.$('#codex-status').textContent,/准备.*组件制作聊天/);assert.equal(page.$('#codex-instruction').value,'改为立即领取');assert.equal(f.envelopes.filter(x=>x.context.kind!=='host-operation').length,1);
});

test('文字修改确认后自动检查原主聊天，检查通过自动发出同一条修改请求',async t=>{
 const f=await fixture(t,undefined,undefined,{verifyHostProbe:async({challenge})=>({
  status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images
 })});
 const p=await selected(f),binding=await created(f,p,'editing');
 await f.service.addText(p.id,{content:'购买'});
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),count=f.envelopes.length;
 t.after(()=>page.dispose());
 await page.click('.instance');await page.click('#generation-button');
 page.$('#codex-instruction').value='改为立即领取';
 f.capabilities.messageDelivery={status:'unverified'};
 await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});
 assert.match(page.$('#workflow-preflight').querySelector('p').textContent,/正在检查主聊天.*自动提交/);
 assert.equal(page.$('#workflow-preflight-diagnose'),null);
 const [probe]=f.envelopes.slice(count),base='/api/projects/'+p.id;
 assert.equal(probe.targetThreadId,binding.threadId);
 assert.equal(probe.context.kind,'host-diagnostic');
 const draft=(await f.call(base+'/pending-drafts')).value.drafts[0];
 assert.equal(draft.stage,'preparing');
 const {operationId,digest}=probe.diagnostic;
 delete f.capabilities.messageDelivery;
 const response=await f.call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:'Bearer '+probe.callback.token});
 assert.equal(response.status,200,JSON.stringify(response.value));
 await page.advanceTimers(1600);
 const request=await dispatched(f,draft.operation.input.requestId);
 assert.equal(request.targetThreadId,binding.threadId);
 assert.equal(f.envelopes.length,count+2);
 assert.match(page.$('#workflow-preflight').querySelector('p').textContent,/任务已提交/);
});

test('原准备请求迟到候选不覆盖其他对象新请求的未知失败状态与输入',async t=>{
 const f=await fixture(t),p=await selected(f);await f.service.addText(p.id,{content:'购买'});await f.service.addText(p.id,{content:'返回'});const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());const [original,other]=f.service.current(p.id).pages[0].instances;
 await page.click(`.instance[data-id="${original.id}"]`);await page.click('#generation-button');assert.ok(visible(page.$('#codex-instruction')));
 page.$('#codex-instruction').value='原对象改为立即领取';await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assertWorkflowPreflight(page,{binding:true});await page.click('#workflow-preflight-binding');
 const draft=(await f.call(`/api/projects/${p.id}/pending-drafts`)).value.drafts[0];await created(f,p,'editing');const reviewed=await f.call(`/api/projects/${p.id}/pending-drafts/${draft.id}/review`,{confirmed:true});await f.call(`/api/projects/${p.id}/pending-drafts/${draft.id}/submit`,{confirmed:true,revision:reviewed.value.draft.revision});const e=await dispatched(f,draft.operation.input.requestId);await page.click('#conversation-back');await page.click(`.instance[data-id="${other.id}"]`);await page.click('#codex-new');page.$('#codex-instruction').value='其他对象新的要求';await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});const newer=await dispatchedText(f,'其他对象新的要求');assert.equal((await f.call('/api/codex/callback/'+newer.requestId,{requestId:newer.requestId,targetThreadId:newer.targetThreadId,status:'unknown',error:'新对象执行结果未知，请核对原请求'},{authorization:'Bearer '+newer.callback.token})).status,200);await page.advanceTimers(1200);assert.match(page.$('#codex-status').textContent,/结果未知/);
 const done=await f.call('/api/codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'原对象候选',source:{host:'local',interface:'controlled host',responseId:'late-prepared-original'},result:{projectId:p.id,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}]}},{authorization:'Bearer '+e.callback.token});assert.equal(done.value.application.status,'candidate');await page.advanceTimers(1200);await page.click('#generation-button');assert.match(page.$('#codex-status').textContent,/结果未知/);assert.equal(page.$('#codex-instruction').value,'其他对象新的要求');assert.equal(page.$('#preview-'+done.value.application.candidateId),null);assert.equal((await f.call('/api/codex/callback/'+newer.requestId,{requestId:newer.requestId,targetThreadId:newer.targetThreadId,status:'failed',error:'新对象执行失败，请核对原结果'},{authorization:'Bearer '+newer.callback.token})).status,200);await page.advanceTimers(1200);assert.match(page.$('#codex-status').textContent,/请求失败.*新对象执行失败/);assert.equal(f.envelopes.filter(x=>x.context.kind!=='host-operation').length,2);
});

test('工程退役后原宿主创建操作不能领取或执行，历史prepared记录与凭据保持原字节',async t=>{
 const f=await fixture(t),p=await selected(f);
 const started=await f.call(`/api/projects/${p.id}/conversations/ensure`,{operationId:'retired-host-create',role:'editing',confirmed:true,pageId:p.pages[0].id});assert.equal(started.status,200);
 const e=f.envelopes.at(-1),path=new URL(e.management.url,f.origin).pathname,file=join(f.root,'.host-operations',createHash('sha256').update('retired-host-create').digest('hex')+'.json');
 for(let i=0;i<100;i++){if((await f.call(path)).value.operation.delivery?.status==='queued')break;await new Promise(r=>setTimeout(r,10));}
 const bytes=await readFile(file);assert.equal(JSON.parse(bytes).state,'prepared');assert.equal(JSON.parse(bytes).workspaceId,p.id);
 await f.stop();const offline=new ProjectService(f.root),plan=await offline.previewProjectRetirement(p.id);
 await offline.retireProject(p.id,{...plan,confirmed:true,deleteBackups:true,operationId:'retire-host-create-fixture'});
 const cold=await fixture(t,f.root);await cold.service.create({name:'当前工程',width:160,height:96});
 for(const action of ['claim','begin-create','result']){
  const denied=await cold.call(path+'/'+action,{inputDigest:e.management.inputDigest,status:'completed',result:{}},{authorization:`Bearer ${e.management.token}`});
  assert.equal(denied.status,409,JSON.stringify({action,value:denied.value}));assert.match(denied.value.error,/永久删除|退役/);
 }
 assert.equal((await cold.call(path)).status,409);assert.deepEqual(await readFile(file),bytes);assert.equal(cold.envelopes.length,0);
});

test('单张与批量组件分析未绑定时保留来源且不创建分析或占用图片预算',async t=>{
 const f=await fixture(t),p=await f.service.create({name:'未绑定分析',width:160,height:96}),base=`/api/projects/${p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await f.call(base+'/references',{pageId:p.pages[0].id,name:'原图.png',role:'structure',png:png.toString('base64')});const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#reference-button');
 page.$('#analysis-extra-options').open=true;
 page.$('#planning-instruction').value='保留原图独立普通文字';
 page.$('#planning-instruction').oninput();
 await page.click('#continuous-adopt');
 await assertBindingRoundTrip(page,'#reference-planning',['#planning-instruction','#continuous-adopt'],{focus:'#continuous-adopt'});
 assert.equal(page.$('#planning-instruction').value,'保留原图独立普通文字');
 assert.equal(f.service.current(p.id).continuousCreation?.analyses?.length??0,0);
 const files=['one','two'].map(id=>[id,labeledPng(png,id)]);
 const entries=files.map(([id,bytes])=>({id,name:`${id}.png`,relativePath:`${id}.png`,size:bytes.length}));
 const {batch}= (await f.call(base+'/image-import-batches',{operationId:'batch-no-project',sourceKind:'files',entries})).value;
 const pageIds=[];
 for(const [id,bytes] of files){
  const {value:{item}}=await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')});
  assert.equal(item.status,'imported');
  pageIds.push(item.pageId);
 }
 const scope=()=>page.$('#analysis-scope');
 await page.advanceTimers(1200);await page.click('#reference-button');scope().value='batch';await scope().onchange();
 for(const n of page.$('#batch-component-items').querySelectorAll('input')){n.checked=pageIds.includes(n.dataset.itemId);n.onchange();}
 await page.click('#batch-component-analyze');
 await assertBindingRoundTrip(page,'#batch-component-production',['#batch-component-step-analysis','#batch-component-analyze'],{focus:'#batch-component-analyze'});
 assert.deepEqual(page.$('#batch-component-items').querySelectorAll('input').filter(n=>n.checked).map(n=>n.dataset.itemId),pageIds);
 assert.equal(f.envelopes.length,0);
 await bindWorkflowChat(f.service,p.id,'editing');
 f.capabilities.messageDelivery={status:'unavailable',message:'当前主聊天暂停接收业务消息'};
 await assertBoundWorkflowFailure(page,'#batch-component-production','#batch-component-analyze');
 scope().value='single';await scope().onchange();
 page.$('#planning-instruction').value='单张分析保留按钮底板完整边界';
 page.$('#planning-instruction').oninput();
 await assertBoundWorkflowFailure(page,'#reference-planning','#continuous-adopt');
 assert.equal(f.service.current(p.id).batchComponentProduction?.batches?.length??0,0);assert.equal(f.service.current(p.id).continuousCreation?.analyses?.length??0,0);assert.equal(f.envelopes.length,0);assert.equal(f.service.current(p.id).referencePlanning.approvals.length,0);
});

test('选择聊天项目后同步工程修订，保留表单草稿并可直接导出和删除页面',async t=>{
 const f=await fixture(t);await selected(f);
 const p=await f.service.create({name:'聊天设置后的编辑',width:512,height:512});await preparedProject(f,p);
 await f.service.addText(p.id,{content:'原文'});
 await f.service.createPage(p.id,{operationId:'second-page',name:'第二页',width:512,height:512});
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;
 await page.click('.instance');const node=$('.instance');
 $('#text-form').elements.content.value='未提交的输入';$('#text-form').oninput({target:$('#text-form').elements.content});
 await page.click('#conversation-button');$('#conversation-projects').value='real-project';
 await page.click('#conversation-select-project');
 assert.equal($('.instance'),node);assert.equal($('#text-form').elements.content.value,'未提交的输入');
 await page.click('#export-button');assert.equal($('#export-generate').disabled,false);assert.match($('#export-status').textContent,/可以导出/);
 await page.key('Escape');await page.click('#batch-delete-pages');const pageChoice=page.$('#batch-delete-item-'+page.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId);pageChoice.checked=true;pageChoice.onchange();await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');
 assert.equal(f.service.current(p.id).pages.length,1);assert.match($('#notice').textContent,/已删除 1 项并保存/);
});

test('聊天反馈和项目选择随当前工程页面恢复，首页入口不可用',async t=>{
 const f=await fixture(t),p=await selected(f);
 await f.service.createPage(p.id,{operationId:'another-page',name:'另页',width:512,height:512});
 const other=await f.service.create({name:'未绑定工程',width:512,height:512});
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;
 await page.click('#conversation-button');assert.equal($('#conversation-projects').value,'real-project');
 await page.click('#conversation-select-project');assert.match($('#conversation-status').textContent,/Codex项目已保存/);
 await $('#page-list').children[1].onclick();await page.click('#conversation-button');
 assert.doesNotMatch($('#conversation-status').textContent,/已保存/);
 await $('#page-list').children[0].onclick();await page.click('#conversation-button');assert.match($('#conversation-status').textContent,/Codex项目已保存/);
 await page.click('#home-button');assert.equal($('#conversation-button').disabled,true);
 await $('#projects').children.find(row=>row.children[0].textContent===other.name).children[1].onclick();await page.idle();
 await page.click('#conversation-button');assert.equal($('#conversation-projects').value,'');assert.doesNotMatch($('#conversation-status').textContent,/已保存/);
 assert.equal($('#conversation-button').disabled,false);
});

test('迟到聊天设置与目录刷新保留新工程选择，旧上下文不覆盖等待期间的新编辑',async t=>{
 const f=await fixture(t);await selected(f);
 const p=await f.service.create({name:'原工程',width:512,height:512}),other=await f.service.create({name:'当前工程',width:512,height:512});
 await f.service.addText(other.id,{content:'原文'});
 for(const q of [p,other])await preparedProject(f,q);
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;
 await page.click('#conversation-button');$('#conversation-projects').value='real-project';
 const gate=page.delayNextResponse({path:`/api/projects/${p.id}/conversations/project`}),selecting=page.click('#conversation-select-project');await gate.arrived;
 await page.click('#home-button');await $('#projects').children.find(row=>row.children[0].textContent===other.name).children[1].onclick();await page.idle();
 await page.click('#conversation-button');$('#conversation-projects').value='real-project';$('#conversation-projects').onchange();
 gate.release();await selecting;
 assert.match($('#conversation-scope').textContent,/当前工程/);assert.doesNotMatch($('#conversation-status').textContent,/Codex项目已保存/);assert.equal($('#conversation-projects').value,'real-project');
 assert.equal(f.service.conversationState(other.id).codexProject.projectId,'real-project');
 const catalogGate=page.delayNextResponse({path:'/api/host/projects?workspaceId='+other.id,method:'GET'}),opening=page.click('#conversation-button');await catalogGate.arrived;
 $('#conversation-projects').value='';$('#conversation-projects').onchange();catalogGate.release();await opening;assert.equal($('#conversation-projects').value,'');
 await page.key('Escape');await page.click('.instance');
 const snapshotGate=page.delayNextResponse({path:`/api/projects/${other.id}/conversations?editorContext=1&pageId=${other.pages[0].id}`,method:'GET'}),reading=page.click('#conversation-button');await snapshotGate.arrived;
 $('#text-form').elements.content.value='等待期间的新文案';$('#text-form').oninput({target:$('#text-form').elements.content});
 await $('#text-form').onsubmit({target:$('#text-form'),preventDefault(){}});await page.idle();
 const node=$('.instance');snapshotGate.release();await reading;
 assert.ok($('.instance')===node);assert.equal($('#text-form').elements.content.value,'等待期间的新文案');
 assert.equal(f.service.current(other.id).pages[0].instances[0].content,'等待期间的新文案');
 $('#text-form').elements.content.value='仍未提交草稿';$('#text-form').oninput({target:$('#text-form').elements.content});
 await page.click('#conversation-button');assert.equal($('#text-form').elements.content.value,'仍未提交草稿');
});

test('对象请求和未提交草稿按工程页面恢复，旧工程在途请求不阻断新作用域',async t=>{
 const f=await fixture(t),p=await selected(f);await created(f,p,'editing');
 await f.service.addText(p.id,{content:'B文字'});
 await f.service.createPage(p.id,{operationId:'draft-page',name:'B第二页',width:512,height:512});
 await f.service.addText(p.id,{pageId:f.service.current(p.id).pages[1].id,content:'第二页文字'});
 const other=await f.service.create({name:'A工程',width:512,height:512});await f.service.addText(other.id,{content:'A文字'});
 const storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:p.id,storage}),{$}=page;
 await page.click('.instance');$('#codex-instruction').value='B原请求';
 await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 const requestId=JSON.parse(storage.get('layerscene-codex-editor-requests'))[0].requestId;
 assert.equal($('#codex-submit').disabled,true);assert.equal($('#codex-records').children.length,1);
 await $('#page-list').children[1].onclick();await page.click('.instance');
 assert.equal($('#codex-instruction').value,'');assert.equal($('#codex-records').children.length,0);assert.equal($('#codex-submit').disabled,false);
 $('#codex-instruction').value='B第二页草稿';$('#codex-instruction').oninput();
 await page.click('#home-button');await $('#projects').children.find(row=>row.children[0].textContent===other.name).children[1].onclick();await page.idle();
 assert.equal($('#codex-instruction').value,'');assert.equal($('#codex-records').children.length,0);
 await page.click('.instance');assert.equal($('#codex-submit').disabled,false);
 $('#codex-instruction').value='A未提交草稿';$('#codex-instruction').oninput();
 await page.click('#home-button');await $('#projects').children.find(row=>row.children[0].textContent===p.name).children[1].onclick();await page.idle();
 assert.equal($('#codex-instruction').value,'B第二页草稿');
 await $('#page-list').children[0].onclick();await page.click('.instance');
 assert.equal($('#codex-instruction').value,'B原请求');assert.equal($('#codex-records').children.length,1);assert.equal($('#codex-submit').disabled,true);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,1);
 assert.equal(JSON.parse(storage.get('layerscene-codex-editor-requests'))[0].requestId,requestId);
 const reopened=await openEditorPage({origin:f.origin,projectId:other.id,storage});
 assert.equal(reopened.$('#codex-instruction').value,'A未提交草稿');assert.equal(reopened.$('#codex-records').children.length,0);
});

test('离开当前页面的准备保留其他页面原输入，绑定晚到后仍须在原页面单独开始',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id;
 await f.service.addText(p.id,{content:'原页'});await f.service.createPage(p.id,{operationId:'waiting-other-page',name:'另一页面',width:512,height:512});
 const second=f.service.current(p.id).pages[1];await f.service.addText(p.id,{pageId:second.id,content:'新页'});
 const storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:p.id,storage}),{$}=page;
 await page.click('.instance');$('#codex-instruction').value='原页等待请求';await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assert.equal(f.envelopes.length,1);await page.click('#conversation-button');await page.click('#conversation-editing-create');const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 await $('#page-list').children[1].onclick();await page.click('.instance');$('#codex-instruction').value='新页保留请求';await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await page.click('#conversation-back');
 assert.equal(f.envelopes.length,2);assert.equal($('#codex-instruction').value,'新页保留请求');
 await result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'原页编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:thread,hostId:'local'}});await page.advanceTimers(1200);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);assert.equal($('#codex-instruction').value,'新页保留请求');
 await page.click('#conversation-button');await page.click('#conversation-back');await page.click('#export-button');assert.equal($('#export-generate').disabled,false);await page.key('Escape');
 await $('#page-list').children[0].onclick();await page.click('.instance');assert.equal($('#codex-instruction').value,'原页等待请求');
 await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await dispatchedText(f,'原页等待请求');const business=f.envelopes.filter(e=>e.context.kind!=='host-operation');assert.equal(business.length,1);assert.equal(business[0].context.pageId,pageId);assert.equal(business[0].text,'原页等待请求');
});

test('切工程后退出当前准备保留原工程在途请求，迟到成功不改变当前工程输入',async t=>{
 const f=await fixture(t),p=await selected(f);await f.service.addText(p.id,{content:'原工程文字'});
 const other=await f.service.create({name:'新工程',width:512,height:512});await f.service.addText(other.id,{content:'新工程文字'});
 const storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:p.id,storage}),{$}=page;
 await page.click('.instance');$('#codex-instruction').value='原工程等待';
 const first=$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await page.click('#conversation-button');await page.click('#conversation-editing-create');const e=f.envelopes.at(-1);
 await page.click('#home-button');await $('#projects').children.find(row=>row.children[0].textContent===other.name).children[1].onclick();await page.idle();
 await page.click('#conversation-button');assert.equal($('#conversation-cancel-wait').hidden,true);assert.doesNotMatch($('#conversation-status').textContent,/宿主|正在建立/);
 await page.key('Escape');await page.click('.instance');$('#codex-instruction').value='新工程取消等待';
 const second=$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await page.click('#conversation-button');assert.equal($('#conversation-cancel-wait').hidden,true);await page.advanceTimers(1200);await second;await page.key('Escape');
 const c=await claimed(f,e);await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 await result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'原工程编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:thread,hostId:'local'}});
 await page.advanceTimers(1200);await first;
 assert.equal($('#conversation-projects').value,'');assert.match($('#conversation-status').textContent+$('#conversation-selection-problem').textContent,/绑定|连接|无法读取/);assert.equal($('#codex-instruction').value,'新工程取消等待');assert.equal($('#codex-records').children.length,0);
 assert.equal(f.service.conversationState(other.id).codexProject,null);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);
 await page.click('#home-button');await $('#projects').children.find(row=>row.children[0].textContent===p.name).children[1].onclick();await page.idle();await page.click('.instance');
 assert.equal($('#codex-instruction').value,'原工程等待');assert.equal($('#codex-submit').disabled,false);await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await dispatchedText(f,'原工程等待');const business=f.envelopes.filter(e=>e.context.kind!=='host-operation');assert.equal(business.length,1);assert.equal(business[0].context.projectId,p.id);assert.equal($('#codex-records').children.length,1);assert.equal($('#codex-submit').disabled,true);
 // 旧版仅保存请求数组；提交结果未知的记录仍按原作用域恢复且只读查询。
 storage.delete('layerscene-codex-editor-drafts');storage.set('layerscene-conversation-waiting',JSON.stringify([{id:'unknown-sending',kind:'bridge',prefix:'/api/codex',path:'/requests',body:{requestId:business[0].requestId,context:{projectId:p.id,pageId:p.pages[0].id}},projectId:p.id,phase:'sending'}]));
 const reopened=await openEditorPage({origin:f.origin,projectId:p.id,storage});await reopened.click('.instance');await reopened.advanceTimers(1200);
 assert.equal(reopened.$('#codex-instruction').value,'原工程等待');assert.equal(reopened.$('#codex-records').children.length,1);assert.equal(reopened.$('#codex-submit').disabled,true);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,1);assert.equal(JSON.parse(storage.get('layerscene-conversation-waiting'))[0].phase,'sending');assert.equal(JSON.parse(storage.get('layerscene-codex-editor-requests')).length,1);
});

test('单次创建可用精确新聊天的原生项目归属回执核对，错误回执与关联已有聊天拒绝此回退',async t=>{
 const f=await fixture(t),p=await selected(f),operationId='native-assignment-create',base=`/api/projects/${p.id}/conversations`;
 await f.call(base+'/ensure',{confirmed:true,operationId,role:'editing',pageId:p.pages[0].id});const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 const raw=value=>({content:[{type:'text',text:JSON.stringify(value)}],isError:false});
 const identity={source:'codex',threadId:thread,hostId:'local',projectId:'real-project'};
 const body={thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'项目规划',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},toolResult:raw({threadId:thread,hostId:'local'}),evidence:{tool:'create_thread',environment:'local',projectAssignment:{tool:'move_thread_to_project',operationId,toolResult:raw(identity)}}};
 for(const change of [{projectId:'wrong-project'},{threadId:'00000000-0000-0000-0000-000000000099'},{hostId:'other-host'}]){
  const bad=structuredClone(body);bad.evidence.projectAssignment.toolResult=raw({...identity,...change});assert.equal((await result(f,e,c,bad)).status,409);
 }
 for(const change of [{operationId:'other-operation'},{tool:'list_threads'},{toolResult:{...raw(identity),isError:true}}]){
  const bad=structuredClone(body);Object.assign(bad.evidence.projectAssignment,change);assert.equal((await result(f,e,c,bad)).status,409);
 }
 assert.equal((await result(f,e,c,body)).value.state,'bound');assert.equal((await f.call(base+'?pageId='+p.pages[0].id)).value.editing.current.threadId,thread);assert.equal(f.envelopes.length,2);
 const projection=(await f.call(e.management.url)).value;assert.ok(!JSON.stringify(projection).includes('projectAssignment'));
 await f.call(base+'/associate',{operationId:'inspect-native-assignment',role:'planning',threadId:thread,previousBindingId:f.service.conversationState(p.id).planning.current.id});const inspect=f.envelopes.at(-1),claim=await claimed(f,inspect);
 const association={...body,thread:{...body.thread,role:'planning',interfaceId:null},evidence:{...body.evidence,tool:'list_threads',projectAssignment:{...body.evidence.projectAssignment,operationId:claim.request.operationId}}};
 assert.equal((await result(f,inspect,claim,association)).status,409);
});

test('HTTP编辑器入口可加载全部模块依赖，聊天工作台在真实网页中可达',async t=>{
 const f=await fixture(t),seen=new Set();
 async function load(path){if(seen.has(path))return;seen.add(path);const response=await fetch(f.origin+path);assert.equal(response.status,200,`编辑器模块应可通过HTTP读取：${path}`);assert.match(response.headers.get('content-type'),/javascript/);const script=await response.text();for(const match of script.matchAll(/^import .* from '([^']+)'/gm))await load(new URL(match[1],f.origin+path).pathname);}
 await load('/app.js');assert.ok(seen.has('/conversation-workbench.js'));
});

test('真实完整项目目录允许ChatGPT项目无本机host，错误目录可以原操作纠正而只选择local项目',async t=>{
 const f=await fixture(t),p=(await f.call('/api/projects',{name:'目录',width:512,height:512})).value;
 await preparedProject(f,p);await f.call('/api/host/projects',{operationId:'mixed-catalog',workspaceId:p.id});const e=f.envelopes.at(-1),c=await claimed(f,e);
 assert.equal((await result(f,e,c,{projects:[{projectId:'broken',projectKind:'local',label:'损坏'}]})).status,400);
 const catalog={projects:[{projectId:'real-project',hostId:'local',projectKind:'local',label:'本机游戏',path:'E:\\LayerScene'},{projectId:'chatgpt-project',hostId:null,projectKind:'chatgpt',label:'资料'}]};
 assert.equal((await result(f,e,c,catalog)).status,200);
 assert.equal((await f.call('/api/host/projects?workspaceId='+p.id)).value.projects.length,2);
 assert.equal((await f.call(`/api/projects/${p.id}/conversations/project`,{host:null,projectId:'chatgpt-project'})).status,409);
 assert.equal((await f.call(`/api/projects/${p.id}/conversations/project`,{host:'local',projectId:'real-project'})).status,200);
});

test('编辑器明确准备聊天后单独开始原输入，画布选择缩放与草稿保留',async t=>{
 const f=await fixture(t),p=await selected(f);await f.service.addText(p.id,{content:'购买'});await f.service.save(p.id);
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;
 assert.equal(f.envelopes.length,1);assert.match($('#conversation-summary').textContent,/游戏UI|首次提交后创建/);
 await page.click('.instance');const node=$('.instance');await page.click('#zoom-in');const scale=$('#stage').style.transform;
 $('#text-form').elements.content.value='待保存文案';$('#text-form').oninput({target:$('#text-form').elements.content});$('#codex-instruction').value='改成立即购买';
 const sending=$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assert.equal(f.envelopes.length,1);await page.click('#conversation-button');await page.click('#conversation-editing-create');assert.equal(f.envelopes.length,2);assert.equal(f.envelopes.at(-1).context.kind,'host-operation');
 const e=f.envelopes.at(-1),c=await claimed(f,e);assert.equal(c.request.role,'editing');
 assert.equal((await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`})).value.execute,true);
 assert.equal((await result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励 · 界面编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:thread,hostId:'local'}})).status,200);
 await page.advanceTimers(1200);await sending;await page.idle();assert.equal(f.envelopes.length,2);await page.click('#conversation-back');await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 await dispatchedText(f,'改成立即购买');assert.equal(f.envelopes.length,3);assert.equal(f.envelopes.at(-1).targetThreadId,thread);assert.equal(f.envelopes.at(-1).text,'改成立即购买');
 assert.equal($('.instance'),node);assert.match(node.className,/selected/);assert.equal($('#stage').style.transform,scale);assert.equal($('#text-form').elements.content.value,'待保存文案');
 assert.match($('#conversation-summary').textContent,/奖励 · 界面编辑/);
});

test('内部连续分析首提在进入工程事务前返回待连接，绑定后同输入只派发一次组件分析且无图片额度',async t=>{
 const f=await fixture(t),p=await f.service.create({name:'待绑定分析',width:512,height:512}),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(base+'/references',{name:'original.png',role:'structure',png:png.toString('base64')})).value;
 const reference=uploaded.referencePlanning.references[0],input={pageId,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}};
 const waiting=await f.call(base+'/continuous-analysis',input);
 assert.equal(waiting.status,409);assert.equal(waiting.value.conversationWait.role,'planning');
 assert.equal((await f.call(base)).value.continuousCreation?.analyses.length??0,0);
 assert.equal(f.envelopes.length,0);await preparedProject(f,p);await created(f,p,'editing');
 const submitted=await f.call(base+'/continuous-analysis',input);assert.equal(submitted.status,200);assert.equal(submitted.value.status,'submitting');
 const count=f.envelopes.length,requestId=submitted.value.requestId;
 const repeated=await f.call(base+'/continuous-analysis',input);assert.equal(repeated.value.requestId,requestId);assert.equal(f.envelopes.length,count);
 assert.equal(f.envelopes.at(-1).targetThreadId,thread);assert.equal(f.envelopes.at(-1).context.maxCalls??0,0);
 assert.equal((await f.call(base)).value.componentGeneration?.tasks.length??0,0);
});

test('组件分析内层预检明确未派发后，沿原分析与原草稿重试',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 await created(f,p,'editing');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const {value:uploaded}=await f.call(base+'/references',{name:'分析源图.png',role:'structure',png:png.toString('base64')});
 const referenceId=uploaded.referencePlanning.references[0].id,id='late-inline-analysis',draftPath=base+'/pending-drafts/'+id;
 const input={pageId,referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId},instructions:'核对底板与普通文字'};
 assert.equal((await f.call(base+'/pending-drafts',{id,inlinePreflight:true,operation:{path:base+'/continuous-analysis',input}})).status,200);
 const begin=async()=>{
  const snapshot=await f.call(draftPath+'/review',{});
  const review=await f.call(draftPath+'/review',{confirmed:true,reviewProof:snapshot.value.reviewProof});
  assert.equal(review.status,200,JSON.stringify(review.value));
  return f.call(draftPath+'/submit',{confirmed:true,revision:review.value.draft.revision});
 };
 let checks=0;
 Object.defineProperty(f.capabilities,'imageRead',{configurable:true,get:()=>++checks<=2?{status:'verified'}:{status:'unavailable',message:'受控内层图片读取失败'}});
 const rejected=await begin();
 assert.equal(rejected.value.notDispatched,true,JSON.stringify(rejected.value));
 assert.equal(rejected.value.draft.stage,'ready');
 assert.equal(rejected.value.preflight.checks.find(check=>check.capability==='imageRead').message,'受控内层图片读取失败');
 const analysis=f.service.current(p.id).continuousCreation.analyses.at(-1);
 assert.equal(analysis.status,'blocked_before_dispatch');
 assert.equal(f.envelopes.filter(item=>item.context.kind==='reference-analysis').length,0);
 delete f.capabilities.imageRead;
 const sent=await begin();
 assert.equal(sent.value.draft.stage,'submitted',JSON.stringify(sent.value));
 assert.equal((await dispatched(f,analysis.requestId)).targetThreadId,thread);
 assert.equal(f.envelopes.filter(item=>item.context.kind==='reference-analysis').length,1);
});

test('旧分析在派发前中断保存的reserved登记冷重开沿用原请求恢复，不生成第二份分析',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 await created(f,p,'editing');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(base+'/references',{name:'original.png',role:'structure',png:png.toString('base64')})).value;
 const reference=uploaded.referencePlanning.references[0],input={pageId,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}};
 let reserved;const arrived=new Promise(resolve=>{reserved=resolve;});
 const application=createContinuousCreation(f.service,createReferencePlanning(f.service));
 void application.analyze(p.id,input,request=>{reserved(request);return new Promise(()=>{});});
 const original=await arrived,cold=await fixture(t,f.root);await cold.service.open(p.id);
 const resumed=await cold.call(base+'/continuous-analysis',input);assert.equal(resumed.status,200);assert.equal(resumed.value.requestId,original.requestId);
 assert.equal(cold.envelopes.length,1);assert.equal(cold.envelopes[0].requestId,original.requestId);
 assert.equal((await cold.call(base)).value.continuousCreation.analyses.length,1);
});

test('连接页以项目和聊天两项为主，首次列表不可用时明确提示且零外部派发',async t=>{
 const f=await fixture(t),p=await f.service.create({name:'首次连接',width:512,height:512}),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');
 assert.ok(page.$('#conversation-chats'),'提供明确的聊天选择框');
 assert.equal(page.$('#conversation-more').open,false,'管理与恢复操作默认收起');
 assert.equal(page.$('#conversation-confirm').disabled,true,'没有真实列表时不能确认');
 assert.match(page.$('#conversation-selection-problem').textContent,/无法读取|暂不可用/);
 assert.equal(page.$('#conversation-projects').disabled,true);assert.equal(page.$('#conversation-chats').disabled,true);
 assert.equal(f.envelopes.length,0);assert.equal(page.$('#conversation-change-project').parentElement.parentElement.id,'conversation-more');
});

test('两项选择使用实际候选，明确确认后核验同一聊天，保存前不显示绑定成功',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}/conversations`,chosen=randomUUID();
 await f.call(base+'/candidates',{operationId:'selector-candidates',role:'planning'});
 const listing=f.envelopes.at(-1),claim=await claimed(f,listing);
 await result(f,listing,claim,{threads:[{threadId:chosen,hostId:'local',projectId:'real-project',title:'美术规划'}]});
 const before=f.envelopes.length,original=f.service.conversationState(p.id).planning.current;
 const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 assert.equal(page.$('#conversation-projects').value,'real-project');
 assert.equal(page.$('#conversation-chats').value,original.threadId);
 assert.ok(page.$('#conversation-chats').children.some(n=>n.value===chosen&&n.textContent==='美术规划'));
 page.$('#conversation-chats').value=chosen;await page.$('#conversation-chats').onchange();
 assert.equal(f.envelopes.length,before,'选择本身只读取列表');
 await page.click('#conversation-confirm');
 assert.equal(f.envelopes.length,before+1);const checking=f.envelopes.at(-1),checked=await claimed(f,checking);
 assert.equal(checked.request.kind,'threads.inspect');assert.equal(checked.request.threadId,chosen);
 assert.equal(f.service.conversationState(p.id).planning.current.id,original.id);
 assert.doesNotMatch(page.$('#conversation-status').textContent,/绑定已保存/);
 const initialization=await f.call(checking.management.url+'/begin-initialize',{claimId:checked.claimId,inputDigest:checked.inputDigest},{authorization:`Bearer ${checking.management.token}`});assert.equal(initialization.value.execute,true);assert.equal(initialization.value.initialization.threadId,chosen);assert.equal(initialization.value.initialization.imageCalls,0);
 const inspected={thread:{threadId:chosen,hostId:'local',projectId:'real-project',title:'美术规划',role:'planning',workspaceId:p.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'}};
 assert.equal((await f.call(checking.management.url+'/result',{claimId:checked.claimId,inputDigest:checked.inputDigest,status:'completed',result:inspected},{authorization:`Bearer ${checking.management.token}`})).status,403,'目标实际入站之前保持原绑定');assert.equal(f.service.conversationState(p.id).planning.current.id,original.id);assert.doesNotMatch(page.$('#conversation-status').textContent,/绑定已保存/);
 await result(f,checking,checked,inspected);
 await page.advanceTimers(1200);assert.equal(f.service.conversationState(p.id).planning.current.threadId,chosen);
 assert.equal(page.$('#conversation-status').hidden,false);assert.match(page.$('#conversation-status').textContent,/绑定已保存/);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);
});

test('工作台按真实名称选择项目及候选聊天，核对关联并打开后返回原画布，不手填技术标识',async t=>{
 const f=await fixture(t);await selected(f);const p=await f.service.create({name:'第二工程',width:512,height:512});await preparedProject(f,p);await f.service.addText(p.id,{content:'购买'});await f.service.save(p.id);
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;await page.click('.instance');const node=$('.instance');
 $('#text-form').elements.content.value='保留草稿';await page.click('#conversation-button');assert.equal($('#workflow-panel').hidden,false);
 assert.equal($('#conversation-projects').children[1].textContent,'游戏UI');$('#conversation-projects').value='real-project';await page.click('#conversation-select-project');assert.match($('#conversation-summary').textContent,/游戏UI/);
 const listing=page.click('#conversation-editing-candidates');await page.idle();const e=f.envelopes.at(-1),c=await claimed(f,e);assert.equal(c.request.kind,'threads.list');
 await result(f,e,c,{threads:[{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励编辑候选'}]});await page.advanceTimers(1200);await listing;
 assert.equal($('#conversation-editing-choices').children[0].textContent,'奖励编辑候选');await page.click('#conversation-editing-associate');
 const ae=f.envelopes.at(-1),ac=await claimed(f,ae);assert.equal(ac.request.kind,'threads.inspect');
 await result(f,ae,ac,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励编辑候选',role:'editing',workspaceId:p.id,interfaceId:ac.request.interfaceId},evidence:{tool:'list_threads',environment:'local'}});await page.advanceTimers(1200);
 assert.match($('#conversation-summary').textContent,/奖励编辑候选/);await page.click('#conversation-editing-open');const oe=f.envelopes.at(-1),oc=await claimed(f,oe);assert.equal(oc.request.kind,'threads.open');assert.equal(oc.request.threadId,thread);
 await result(f,oe,oc,{threadId:thread,hostId:'local',evidence:{tool:'navigate_to_codex_page'}});await page.advanceTimers(1200);assert.match($('#conversation-status').textContent,/宿主已确认完成打开聊天/);
 await page.click('#conversation-back');assert.equal($('#workflow-panel').hidden,true);assert.equal($('.instance'),node);assert.equal($('#text-form').elements.content.value,'保留草稿');assert.match(node.className,/selected/);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);
});

test('创建未知时返回画布保留原创建与输入，打开恢复只核对原操作且不重新派发业务',async t=>{
 const f=await fixture(t),p=await selected(f);await f.service.addText(p.id,{content:'购买'});await f.service.save(p.id);
 const page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;await page.click('.instance');const node=$('.instance');$('#codex-instruction').value='尚未提交的修改';
 const sending=$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await page.click('#conversation-button');await page.click('#conversation-editing-create');const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});await result(f,e,c,{},'unknown');await page.advanceTimers(1200);
 await page.click('#conversation-button');assert.match($('#conversation-status').textContent,/未知|核对/);const count=f.envelopes.length;
 await page.click('#conversation-editing-recover');assert.equal(f.envelopes.length,count);
 assert.equal($('#conversation-cancel-wait').hidden,true);await page.click('#conversation-back');await page.advanceTimers(1200);await sending;
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);assert.equal($('#codex-instruction').value,'尚未提交的修改');
 assert.equal((await f.call(`/api/projects/${p.id}/conversations?pageId=${p.pages[0].id}`)).value.editing.creations.length,1);
 await page.click('#conversation-back');assert.equal($('.instance'),node);assert.match(node.className,/selected/);
});

test('刷新编辑器保留准备前输入，绑定落盘及重开不派发，单独开始只提交一次',async t=>{
 const f=await fixture(t),p=await selected(f);await f.service.addText(p.id,{content:'购买'});await f.service.save(p.id);const storage=new Map();
 const first=await openEditorPage({origin:f.origin,projectId:p.id,storage});await first.click('.instance');first.$('#codex-instruction').value='刷新前的原修改';first.$('#codex-instruction').oninput();
 await first.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await first.idle();await first.click('#conversation-button');await first.click('#conversation-editing-create');const e=f.envelopes.at(-1),c=await claimed(f,e);first.dispose();
 const reopened=await openEditorPage({origin:f.origin,projectId:p.id,storage});t.after(()=>reopened.dispose());assert.equal(f.envelopes.length,2);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 await result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:thread,hostId:'local'}});
 await reopened.advanceTimers(1200);await reopened.idle();assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);assert.equal(reopened.$('#codex-instruction').value,'刷新前的原修改');
 await reopened.click('.instance');await reopened.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await reopened.idle();await dispatchedText(f,'刷新前的原修改');const business=f.envelopes.filter(e=>e.context.kind!=='host-operation');assert.equal(business.length,1);assert.equal(business[0].text,'刷新前的原修改');
 const saved=JSON.parse(storage.get('layerscene-codex-editor-requests'))[0];assert.equal(business[0].requestId,saved.requestId);await reopened.advanceTimers(1200);assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,1);
});

test('明确建立接续在真实结果落盘前保留当前聊天，成功后仅切换新请求并保留历史',async t=>{
 const f=await fixture(t),p=await selected(f),previous=await created(f,p,'editing'),base=`/api/projects/${p.id}/conversations`,pageId=p.pages[0].id;
 const input={confirmed:true,operationId:'explicit-continuation',role:'editing',pageId,previousBindingId:previous.id};
 assert.equal((await f.call(base+'/continue',{confirmed:true,...input,previousBindingId:'stale'})).status,409);
 const pending=await f.call(base+'/continue',input);assert.equal(pending.status,200);assert.equal(pending.value.state,'pending');
 assert.equal((await f.call(base+`?pageId=${pageId}`)).value.editing.current.id,previous.id);
 assert.equal((await f.call(base+'/ensure',{confirmed:true,operationId:'new-business',role:'editing',pageId})).value.binding.id,previous.id);
 const e=f.envelopes.at(-1),c=await claimed(f,e),count=f.envelopes.length;
 assert.equal(c.request.previousBindingId,previous.id);assert.equal(c.request.initialization.imageCalls,0);
 assert.equal(c.request.title,`${p.name} · 组件制作聊天 · 2`);
 assert.equal((await f.call(base+'/continue',{confirmed:true,...input,operationId:'double-click'})).value.operation.operationId,input.operationId);
 assert.equal((await f.call(base+'/associate',{operationId:'bypass',role:'editing',pageId,threadId:thread,previousBindingId:previous.id})).status,409);
 assert.equal(f.envelopes.length,count);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 await result(f,e,c,{},'unknown');
 assert.equal((await f.call(base+'/continue',{confirmed:true,...input,operationId:'unknown-retry'})).value.state,'unknown');
 const check=await f.call(base+'/reconcile',{operationId:'check-continuation',creationOperationId:input.operationId,role:'editing',pageId});assert.equal(check.status,200);
 const re=f.envelopes.at(-1),rc=await claimed(f,re),next='00000000-0000-0000-0000-000000000034';
 const r=await result(f,re,rc,{thread:{threadId:next,hostId:'local',projectId:'real-project',title:'奖励 · 界面编辑接续',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'list_threads',environment:'local',originalOperationId:input.operationId,registration:{operationId:input.operationId,workspaceId:p.id,role:'editing',interfaceId:c.request.interfaceId},projectContext:{threadId:next,projectId:'real-project',hostId:'local'}}});
 assert.equal(r.status,200);assert.equal(r.value.binding.previousBindingId,previous.id);
 const state=(await f.call(base+`?pageId=${pageId}`)).value;
 assert.equal(state.editing.current.threadId,next);assert.deepEqual(state.editing.history.map(b=>b.id),[previous.id]);
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 assert.equal((await cold.call(base+'/continue',input)).value.binding.threadId,next);assert.equal(cold.envelopes.length,0);
});

test('宿主项目来自认证结果，网页令牌不能伪造结果，首次创建许可持久且仅领取一次',async t=>{
 const f=await fixture(t),p=await selected(f),path=`/api/projects/${p.id}/conversations/ensure`;
 const both=await Promise.all(['first','second'].map(operationId=>f.call(path,{confirmed:true,operationId,role:'editing',pageId:p.pages[0].id})));
 assert.equal(both[0].value.operation.operationId,both[1].value.operation.operationId);
 assert.equal(f.envelopes.length,2);
 const e=f.envelopes[1];
 assert.equal((await f.call(e.management.url+'/result',{status:'completed'})).status,403);
 const c=await claimed(f,e);
 const begin=()=>f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 assert.equal((await begin()).value.execute,true);assert.equal((await begin()).value.execute,false);
 assert.equal((await f.call(path,{confirmed:true,operationId:'after-unknown',role:'editing',pageId:p.pages[0].id})).value.state,'unknown');
 assert.equal(f.envelopes.length,2);
 const body={thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:thread,hostId:'local'}};
 const bound=await result(f,e,c,body);
 assert.equal(bound.status,200);assert.equal(bound.value.state,'bound');
 assert.equal((await f.call(path,{confirmed:true,operationId:'reuse',role:'editing',pageId:p.pages[0].id})).value.binding.threadId,thread);
 const state=(await f.call(`/api/projects/${p.id}/conversations?pageId=${p.pages[0].id}`)).value;
 assert.equal(state.editing.creations.length,1);assert.ok(state.planning.current);assert.notEqual(state.planning.current.threadId,thread);
});

test('对象业务从持续界面解析聊天，换绑及服务重开后原回写仍按原目标认证',async t=>{
 const f=await fixture(t),p=await selected(f),binding=await created(f,p,'editing');
 const b=(await f.call('/api/codex/binding')).value;
 assert.equal(b.targetThreadId,null);
 const text=(await f.call(`/api/projects/${p.id}/text`,{pageId:p.pages[0].id,content:'购买'})).value;
 const request={requestId:'edit-old',targetThreadId:null,text:'修改购买文案',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:text.pages[0].instances[0].id,inputRevision:text.revision,targetSnapshot:text.pages[0].instances[0]}};
 assert.equal((await f.call('/api/codex/requests',request,{'x-layerscene-session':b.sessionToken})).status,202);
 await new Promise(r=>setImmediate(r));
 const e=f.envelopes.at(-1);assert.equal(e.targetThreadId,thread);
 assert.equal(e.conversation.handoff.pageId,p.pages[0].id);assert.equal(e.conversation.handoff.editingBindingId,binding.id);
 assert.equal(e.conversation.handoff.projectFile,join(f.service.directory(p.id),'project.json'));
 const newer='00000000-0000-0000-0000-000000000032';
 await f.call(`/api/projects/${p.id}/conversations/associate`,{operationId:'new-edit-chat',role:'editing',pageId:p.pages[0].id,threadId:newer,previousBindingId:binding.id});
 const ae=f.envelopes.at(-1),ac=await claimed(f,ae);
 assert.equal((await result(f,ae,ac,{thread:{threadId:newer,hostId:'local',projectId:'real-project',title:'继续编辑',role:'editing',workspaceId:p.id,interfaceId:ac.request.interfaceId},evidence:{tool:'list_threads',environment:'local'}})).status,200);
 const event={requestId:e.requestId,targetThreadId:thread,status:'completed',response:'候选已完成',source:{host:'local',interface:'controlled host',responseId:'actual-1'},result:{projectId:p.id,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即购买'}}]}};
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 const cb=await cold.call(`/api/codex/callback/${e.requestId}`,event,{authorization:`Bearer ${e.callback.token}`});
 assert.equal(cb.status,200);assert.equal(cb.value.application.status,'candidate');
 assert.equal(cb.value.targetThreadId,thread);assert.equal(cb.value.conversation.bindingGeneration,binding.id);
 const after=(await cold.call('/api/codex/binding')).value;
 const duplicate=await cold.call('/api/codex/requests',request,{'x-layerscene-session':after.sessionToken});
 assert.equal(duplicate.status,200);assert.equal(duplicate.value.targetThreadId,thread);assert.equal(cold.envelopes.length,0);
});

test('聊天候选限定已选项目，两个工程并发关联同一聊天仅一方绑定',async t=>{
 const f=await fixture(t),p=await selected(f),other=(await f.call('/api/projects',{name:'第二工程',width:512,height:512})).value;
 await preparedProject(f,other);
 const path=`/api/projects/${p.id}/conversations/candidates`;
 assert.equal((await f.call(path,{confirmed:true,operationId:'candidate-list',role:'planning'})).status,202);
 const le=f.envelopes.at(-1),lc=await claimed(f,le);
 assert.equal((await result(f,le,lc,{threads:[{threadId:thread,hostId:'local',projectId:'real-project',title:'规划'},{threadId:'00000000-0000-0000-0000-000000000099',hostId:'local',projectId:'other-project',title:'其他项目'}]})).status,200);
 const list=(await f.call(path+'?role=planning')).value;
 assert.deepEqual(list.threads.map(t=>t.threadId),[thread]);
 const attempts=[];
 for(const project of [p,other]){
  const r=await f.call(`/api/projects/${project.id}/conversations/associate`,{operationId:`associate-${project.id}`,role:'planning',threadId:thread,previousBindingId:f.service.conversationState(project.id).planning.current.id});assert.equal(r.status,200);
  const e=f.envelopes.at(-1),c=await claimed(f,e);attempts.push({project,e,c});
 }
 const results=await Promise.all(attempts.map(({project,e,c})=>result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'规划',role:'planning',workspaceId:project.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'}})));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal((await f.call(`/api/projects/${other.id}/conversations/candidates?role=planning`)).value.threads.length,0);
});

test('当前原生候选优先于非空旧缓存，空目录与不可用分别处理且保留跨工程现行历史保护',async t=>{
 let native;const f=await fixture(t,undefined,undefined,{readProjectThreads:async()=>native}),p=await selected(f),other=await selected(f),path=`/api/projects/${p.id}/conversations/candidates`,fresh='00000000-0000-0000-0000-000000000081',past='00000000-0000-0000-0000-000000000082',current='00000000-0000-0000-0000-000000000083';
 await created(f,other,'planning',past);await created(f,other,'planning',current);
 assert.equal((await f.call(path,{operationId:'stale-candidates',role:'planning'})).status,202);const e=f.envelopes.at(-1),c=await claimed(f,e);assert.equal((await result(f,e,c,{threads:[{threadId:thread,hostId:'local',projectId:'real-project',title:'原缓存聊天'}]})).status,200);
 native={threads:[fresh,past,current].map(threadId=>({threadId,hostId:'local',projectId:'real-project',title:threadId})),source:'local-codex-readonly-index',selectionOnly:true};const latest=await f.call(path+'?role=planning');assert.deepEqual(latest.value.threads.map(t=>t.threadId),[fresh]);assert.equal(latest.value.selectionOnly,true);assert.equal(latest.value.operation,null);
 native={threads:[],source:'local-codex-readonly-index',selectionOnly:true};assert.deepEqual((await f.call(path+'?role=planning')).value.threads,[]);
 native=null;const fallback=await f.call(path+'?role=planning');assert.deepEqual(fallback.value.threads.map(t=>t.threadId),[thread]);assert.equal(fallback.value.operation.operationId,'stale-candidates');assert.equal(f.service.conversationState(other.id).planning.current.threadId,current);assert.ok(f.service.conversationState(other.id).planning.history.some(b=>b.threadId===past));
});

test('创建结果未知冷重开只核对原创建，凭真实项目与初始化登记恢复同一聊天',async t=>{
 const f=await fixture(t),p=await selected(f),path=`/api/projects/${p.id}/conversations`;
 await f.call(path+'/ensure',{confirmed:true,operationId:'original-create',role:'editing',pageId:p.pages[0].id});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 await result(f,e,c,{clientThreadId:'pending-client'},'unknown');
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 assert.equal((await cold.call(path+'/ensure',{confirmed:true,operationId:'do-not-recreate',role:'editing',pageId:p.pages[0].id})).value.state,'unknown');
 assert.equal(cold.envelopes.length,0);
 const pending=await cold.call(path+'/reconcile',{operationId:'check-original',creationOperationId:'original-create',role:'editing',pageId:p.pages[0].id});
 assert.equal(pending.status,200);
 const re=cold.envelopes.at(-1),rc=await claimed(cold,re);
 assert.equal(rc.request.kind,'threads.reconcile');
 assert.equal((await cold.call(re.management.url+'/begin-create',{claimId:rc.claimId,inputDigest:re.management.inputDigest},{authorization:`Bearer ${re.management.token}`})).status,409);
 assert.equal((await result(cold,re,rc,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'规划',role:'editing',pageId:p.pages[0].id,workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'list_threads',environment:'local',originalOperationId:'original-create',registration:{operationId:'original-create',workspaceId:p.id,role:'editing',pageId:p.pages[0].id,interfaceId:c.request.interfaceId},projectContext:{threadId:thread,projectId:'real-project',hostId:'local'}}})).value.state,'bound');
 assert.equal((await cold.call(path+'?pageId='+p.pages[0].id)).value.editing.current.threadId,thread);
 assert.equal(cold.envelopes.length,1);
});

test('完整MCP创建返回在绑定保存中断后冷恢复，clientThreadId不能充当正式聊天',async t=>{
 const f=await fixture(t),p=await selected(f),path=`/api/projects/${p.id}/conversations`;
 await f.call(path+'/ensure',{confirmed:true,operationId:'save-interrupted',role:'editing',pageId:p.pages[0].id});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 const threadResult={thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{content:[{type:'text',text:JSON.stringify({clientThreadId:'pending-client'})}]}};
 assert.equal((await result(f,e,c,threadResult)).status,409);
 const actual={...threadResult,toolResult:{content:[{type:'text',text:JSON.stringify({threadId:thread,hostId:'local'})}]}};
 const target=join(f.service.directory(p.id),'project.json'),held=target+'.held';
 await rename(target,held);await mkdir(target);
 try{
  const pending=await result(f,e,c,actual);assert.equal(pending.status,200);assert.equal(pending.value.state,'pending-save');assert.equal((await f.call(path+'?pageId='+p.pages[0].id)).value.editing.current,null);
  const retained=await f.call(path+'/ensure',{confirmed:true,operationId:'do-not-dispatch',role:'editing',pageId:p.pages[0].id});assert.equal(retained.status,500);const originalPending=await f.call(e.management.url);assert.equal(originalPending.status,200);assert.equal(originalPending.value.state,'pending-save');assert.equal(originalPending.value.binding,null);
  assert.equal(f.envelopes.length,2);
 }finally{await rm(target,{recursive:true});await rename(held,target);}
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 const recovered=await cold.call(e.management.url);
 assert.equal(recovered.status,200);assert.equal(recovered.value.state,'bound');assert.equal(recovered.value.binding.threadId,thread);
 assert.equal(cold.envelopes.length,0);
});

test('五类入口按固定角色等待绑定，打开与手动编辑不建聊，等待不创建业务任务或消费预算',async t=>{
 const f=await fixture(t),p=await f.service.create({name:'入口预检',width:512,height:512}),pageId=p.pages[0].id;
 const entries=[['codex','editing'],['planning-codex','editing'],['visual-codex','planning'],['suite-codex','planning'],['component-codex','editing']];
 const bindings=[];
 for(const [prefix] of entries)bindings.push((await f.call(`/api/${prefix}/binding`)).value);
 await f.call(`/api/projects/${p.id}/text`,{pageId,content:'手动文字'});
 await f.call(`/api/projects/${p.id}`);
 assert.equal(f.envelopes.length,0);
 for(const [index,[prefix]] of entries.entries()){
  const r=await f.call(`/api/${prefix}/requests`,{requestId:`first-${prefix}`,targetThreadId:null,text:'明确业务请求',context:{projectId:p.id,pageId}},{'x-layerscene-session':bindings[index].sessionToken});
  assert.equal(r.status,409);assert.match(r.value.error,/聊天/);
 }
 assert.equal(f.envelopes.length,0);
 const pending=(await f.call(`/api/projects/${p.id}/conversations?pageId=${pageId}`)).value;
 assert.equal(pending.planning.creations.length,0);assert.equal(pending.editing.creations.length,0);
 const current=(await f.call(`/api/projects/${p.id}`)).value;
 assert.equal(current.componentGeneration?.tasks?.length??0,0);assert.equal(current.visualDrafts?.attempts?.length??0,0);
 await preparedProject(f,p);await created(f,p,'editing');await created(f,p,'planning','00000000-0000-0000-0000-000000000033');
 const preparedCount=f.envelopes.length;
 for(const [index,[prefix,role]] of entries.entries()){
  const wrong=role==='planning'?thread:'00000000-0000-0000-0000-000000000033';
  const r=await f.call(`/api/${prefix}/requests`,{requestId:`wrong-${prefix}`,targetThreadId:wrong,text:'明确业务请求',context:{projectId:p.id,pageId}},{'x-layerscene-session':bindings[index].sessionToken});
  assert.equal(r.status,409);assert.match(r.value.error,/工程聊天/);
 }
 assert.equal(f.envelopes.length,preparedCount);
});

test('工程副本的历史来源聊天即使原工程不在本机也不能关联为当前聊天',async t=>{
 const f=await fixture(t);await selected(f);
 const sourceRoot=await mkdtemp(join(tmpdir(),'ls-source-')),source=new ProjectService(sourceRoot);
 const original=await source.create({name:'原工程',width:512,height:512});
 await source.selectCodexProject(original.id,{host:'local',projectId:'real-project',name:'游戏UI',actor:'user'});
 await source.bindConversation(original.id,{role:'planning',operationId:'source-binding',actor:'user',evidence:'原工程真实核对',binding:{host:'local',projectId:'real-project',threadId:thread,title:'原工程规划'}});
 const archive=await source.backupProject(original.id);await rm(sourceRoot,{recursive:true,force:true});
 const {project:p}=await f.service.importProject({archive});
 await preparedProject(f,p);
 await f.call(`/api/projects/${p.id}/conversations/associate`,{operationId:'source-associate',role:'planning',threadId:thread,previousBindingId:f.service.conversationState(p.id).planning.current.id});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 assert.equal((await result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'原工程规划',role:'planning',workspaceId:p.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'}})).status,409);
 assert.notEqual((await f.call(`/api/projects/${p.id}/conversations`)).value.planning.current.threadId,thread);
});

test('组件原任务在换绑后恢复与接续仍投递原聊天，原批准和分配预算不变',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 const editing=await created(f,p,'editing'),planningThread='00000000-0000-0000-0000-000000000033';
 await created(f,p,'planning',planningThread);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(base+'/references',{name:'original.png',role:'structure',png:png.toString('base64')})).value;
 const reference=uploaded.referencePlanning.references[0],planning=(await f.call('/api/planning-codex/binding')).value;
 assert.equal((await f.call('/api/planning-codex/requests',{requestId:'plan-budget',targetThreadId:null,text:'识别组件',context:{projectId:p.id,pageId,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}},{'x-layerscene-session':planning.sessionToken})).status,202);
 await new Promise(r=>setImmediate(r));const planEnvelope=f.envelopes.at(-1);
 assert.equal(planEnvelope.targetThreadId,thread);
 await startPlanning(f,planEnvelope);
 const planDone=await f.call('/api/planning-codex/callback/plan-budget',{requestId:'plan-budget',targetThreadId:thread,status:'completed',response:'清单完成',source:{host:'local',interface:'controlled',responseId:'plan-response'},result:{projectId:p.id,pageId,inputDigest:planEnvelope.context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板，排除普通文字',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}},{authorization:`Bearer ${planEnvelope.callback.token}`});
 assert.equal(planDone.status,200);
 const draft=(await f.call(base)).value.referencePlanning.draft;
 const approved=(await f.call(base+'/approve-plan',{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格即停',actor:'user',purpose:'production'})).value;
 const approval=approved.referencePlanning.approvals.at(-1),component=(await f.call('/api/component-codex/binding')).value;
 const request={requestId:'original-component',targetThreadId:null,text:'制作奖励底板',context:{projectId:p.id,pageId,approvalId:approval.id,componentId:'C01',maxCalls:1}};
 assert.equal((await f.call('/api/component-codex/requests',request,{'x-layerscene-session':component.sessionToken})).status,202);
 await new Promise(r=>setImmediate(r));const original=f.envelopes.at(-1);
 const before=(await f.call(base)).value.componentGeneration.tasks[0];
 await f.call(base+'/conversations/associate',{operationId:'new-component-chat',role:'editing',pageId,threadId:'00000000-0000-0000-0000-000000000032',previousBindingId:editing.id});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 await result(f,e,c,{thread:{threadId:'00000000-0000-0000-0000-000000000032',hostId:'local',projectId:'real-project',title:'接续编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'list_threads',environment:'local'}});
 for(const action of ['recover-generation','continue-generation']){
  const r=await f.call(base+'/'+action,{requestId:request.requestId,evidence:'已核对原聊天和原任务，按原额度继续'});
  assert.equal(r.status,200);assert.equal(r.value.dispatchGranted,false);assert.equal(f.envelopes.at(-1).targetThreadId,thread);
  assert.equal(f.envelopes.at(-1).context.originalRequestId,request.requestId);
 }
 const count=f.envelopes.length;
 await f.call(base+'/continue-generation',{requestId:request.requestId,evidence:'再次核对同一原任务'});
 assert.equal(f.envelopes.length,count);
 const unknown=await f.call('/api/component-codex/callback/'+request.requestId,{requestId:request.requestId,targetThreadId:thread,status:'unknown',error:'核对原任务尚未执行'},{authorization:`Bearer ${original.callback.token}`});
 assert.equal(unknown.status,200);
 const after=(await f.call(base)).value;
 assert.equal(after.componentGeneration.tasks.length,1);assert.equal(after.componentGeneration.tasks[0].id,before.id);
 assert.equal(after.componentGeneration.tasks[0].maxCalls,1);assert.deepEqual(after.componentGeneration.tasks[0].approval,before.approval);
 assert.deepEqual(after.referencePlanning.approvals.at(-1),approval);assert.equal(after.componentGeneration.tasks[0].attempt??null,before.attempt??null);
});

test('控制宿主可在queue回执前领取并认证完成，管理原消息指针及摘要可核对且不公开',async t=>{
 const f=await fixture(t,undefined,root=>createQueueTransport({executable:process.execPath,prefixArgs:[new URL('../../test-support/host-queue-peer.js',import.meta.url).pathname.replace(/^\/([A-Z]:)/i,'$1')],messageDirectory:join(root,'.component-requests','queue-messages')}));
 const p=await f.service.create({name:'受控队列工程',width:512,height:512});await f.service.selectCodexProject(p.id,{host:'local',projectId:'controlled-project',name:'受控项目',actor:'user'});await f.service.bindConversation(p.id,{role:'planning',actor:'user',operationId:'seed-queue',evidence:'受控初次绑定',binding:{host:'local',projectId:'controlled-project',threadId:thread,title:'受控规划'}});assert.equal((await f.call('/api/host/projects',{operationId:'queue-peer-operation',workspaceId:p.id})).status,202);
 let operation;
 // 使用真实队列命令的正常期限；子进程还须完成两次认证 HTTP 回写与文件保存。
 const deadline=Date.now()+20000;
 do{
  operation=(await f.call('/api/host/operations/queue-peer-operation')).value;
  if(operation.state==='completed'&&operation.operation.delivery.status==='queued')break;
  await new Promise(r=>setTimeout(r,10));
 }while(Date.now()<deadline);
 assert.equal(operation.state,'completed');assert.equal(operation.operation.delivery.status,'queued');
 assert.equal(JSON.stringify(operation).includes('managementMessage'),false);
 const {createHash}=await import('node:crypto'),digest=v=>createHash('sha256').update(v).digest('hex');
 const stored=JSON.parse(await readFile(join(f.root,'.host-operations',digest('queue-peer-operation')+'.json'),'utf8'));
 const message=await readFile(stored.managementMessage.path);
 assert.equal(digest(message),stored.managementMessage.sha256);
 const envelope=JSON.parse(message.toString('utf8').split('\nLAYERSCENE_REQUEST_JSON\n')[1]);
 assert.equal(envelope.management.inputDigest,stored.inputDigest);
 assert.equal(JSON.stringify(operation).includes(envelope.management.token),false);
});

test('候选目录格式错误可在同一已领取操作纠正，保留原工程且不新建聊天',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}/conversations`;
 assert.equal((await f.call(base+'/candidates',{operationId:'repair-candidates',role:'editing',pageId:p.pages[0].id})).status,202);
 const e=f.envelopes.at(-1),c=await claimed(f,e),count=f.envelopes.length;
 const invalid=await result(f,e,c,{threads:[{threadId:'client-pending',hostId:'local',projectId:'real-project',title:'尚未建立'}]});
 assert.equal(invalid.status,400);
 assert.equal((await f.call(base+`?pageId=${p.pages[0].id}`)).value.editing.current,null);
 const repaired=await result(f,e,c,{threads:[{threadId:thread,hostId:'local',projectId:'real-project',title:'可选编辑聊天'}]});
 assert.equal(repaired.status,200,'格式错误的目录不能冻结为原操作唯一结果');
 assert.equal(repaired.value.state,'completed');
 assert.deepEqual((await f.call(base+`/candidates?role=editing&pageId=${p.pages[0].id}`)).value.threads.map(t=>t.title),['可选编辑聊天']);
 assert.equal(f.envelopes.length,count);
 assert.equal((await f.call(base+`?pageId=${p.pages[0].id}`)).value.editing.creations.length,0);
});

test('同项目两工程及独立界面按身份路由，重新规划后返回原编辑聊天并只采用原页面候选',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 const second=(await f.call(base+'/pages',{operationId:'second-interface',name:'页面 1',width:512,height:512})).value.pages.at(-1);
 const other=(await f.call('/api/projects',{name:'奖励',width:512,height:512})).value,otherBase=`/api/projects/${other.id}`;
 await preparedProject(f,other);
 const planningThread='00000000-0000-0000-0000-000000000041',secondThread='00000000-0000-0000-0000-000000000042',otherPlanning='00000000-0000-0000-0000-000000000043',otherEditing='00000000-0000-0000-0000-000000000044';
 const mainBinding=await created(f,p,'editing');await created(f,p,'planning',planningThread);
 assert.equal(f.service.conversationState(p.id,{pageId:second.id}).editing.current.id,mainBinding.id);await created(f,other,'planning',otherPlanning);await created(f,other,'editing',otherEditing);
 for(const [id,pg] of [[p.id,pageId],[p.id,second.id],[other.id,other.pages[0].id]])assert.equal((await f.call(`/api/projects/${id}/text`,{pageId:pg,content:'领取'})).status,200);
 const createCount=f.envelopes.filter(e=>e.context.kind==='host-operation').length;
 const editSession=(await f.call('/api/codex/binding')).value.sessionToken;
 async function edit(id,pg,requestId,expectedThread){
  const project=(await f.call(`/api/projects/${id}`)).value,target=project.pages.find(p=>p.id===pg).instances[0];
  const sending=await f.call('/api/codex/requests',{requestId,targetThreadId:null,text:'文字改为立即领取',context:{projectId:id,pageId:pg,instanceId:target.id,inputRevision:project.revision,targetSnapshot:target}},{'x-layerscene-session':editSession});
  assert.equal(sending.status,202);await new Promise(r=>setImmediate(r));
  const e=f.envelopes.at(-1);assert.equal(e.targetThreadId,expectedThread);assert.equal(e.conversation.workspaceId,id);assert.equal(e.conversation.pageId,pg);assert.equal(e.conversation.codexProjectId,'real-project');assert.equal(e.conversation.role,'editing');
  return e;
 }
 async function complete(e,overrides={}){
  return f.call(`/api/codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控宿主已完成文字候选',source:{host:'local',interface:'受控外部宿主',responseId:e.requestId},result:{projectId:e.context.projectId,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}],...overrides}},{authorization:`Bearer ${e.callback.token}`});
 }
 const original=await edit(p.id,pageId,'first-main-edit',thread),done=await complete(original);assert.equal(done.status,200);assert.equal(done.value.application.status,'candidate');
 const candidate=done.value.application.candidateId;
 assert.equal((await f.call(base)).value.pages[0].instances[0].content,'领取');
 assert.equal((await f.call(base+'/adopt-candidate',{candidateId:candidate})).value.pages[0].instances[0].content,'立即领取');
 assert.equal((await f.call(base+'/undo',{})).value.pages[0].instances[0].content,'领取');
 assert.equal((await f.call(base+'/redo',{})).value.pages[0].instances[0].content,'立即领取');
 const independent=await edit(p.id,second.id,'second-interface-edit',thread);assert.equal((await complete(independent)).status,200);
 const foreign=await edit(other.id,other.pages[0].id,'other-workspace-edit',otherEditing);
 const rejected=await complete(foreign,{projectId:p.id,pageId,instanceId:original.context.instanceId});
 assert.equal(rejected.status,200);assert.equal(rejected.value.application.status,'rejected');
 assert.equal((await complete(foreign)).status,409,'已终结的原返回不能被另一份结果覆盖');
 assert.equal((await complete(await edit(other.id,other.pages[0].id,'other-workspace-recovery',otherEditing))).value.application.status,'candidate');
 assert.equal((await f.call(otherBase)).value.pages[0].instances[0].content,'领取');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const reference=(await f.call(base+'/references',{name:'结构参考.png',role:'structure',png:png.toString('base64')})).value.referencePlanning.references[0];
 const planSession=(await f.call('/api/planning-codex/binding')).value.sessionToken;
 for(const [id,pg,expectedThread,requestId,ref] of [[p.id,pageId,thread,'main-replan',reference],[other.id,other.pages[0].id,otherEditing,'other-plan',(await f.call(otherBase+'/references',{name:'结构参考.png',role:'structure',png:png.toString('base64')})).value.referencePlanning.references[0]]]){
  assert.equal((await f.call('/api/planning-codex/requests',{requestId,targetThreadId:null,text:'核对当前界面清单',context:{projectId:id,pageId:pg,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'x-layerscene-session':planSession})).status,202);
  await new Promise(r=>setImmediate(r));const e=f.envelopes.at(-1);assert.equal(e.targetThreadId,expectedThread);assert.equal(e.conversation.role,'editing');
  await startPlanning(f,e);
  const returned=await f.call(`/api/planning-codex/callback/${requestId}`,{requestId,targetThreadId:expectedThread,status:'completed',response:'受控宿主已返回清单',source:{host:'local',interface:'受控外部宿主',responseId:requestId},result:{projectId:id,pageId:pg,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'按钮底板',description:'完整底板，不含普通文字',outputType:'透明PNG',englishName:'button-plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}},{authorization:`Bearer ${e.callback.token}`});
  assert.equal(returned.status,200);assert.equal(returned.value.application.status,'applied',JSON.stringify(returned.value.application));
 }
 const replanned=(await f.call(base)).value.referencePlanning.versions.find(v=>v.basis.pageId===pageId);
 const continued=await edit(p.id,pageId,'after-replan-edit',thread);
 assert.equal(continued.conversation.bindingGeneration,mainBinding.id);assert.ok(continued.conversation.handoff.planDigests.includes(replanned.digest));
 assert.equal(continued.conversation.handoff.planningBindingId,(await f.call(base+'/conversations')).value.planning.current.id);
 assert.equal((await complete(continued)).status,200);
 assert.equal(f.envelopes.filter(e=>e.context.kind==='host-operation').length,createCount);
 await f.call(base+'/save',{});await f.call(otherBase+'/save',{});const cold=await fixture(t,f.root);
 await cold.call(base+'/open',{});await cold.call(otherBase+'/open',{});
 assert.equal((await cold.call(base)).value.pages[0].instances[0].content,'立即领取');
 assert.equal((await cold.call(otherBase)).value.pages[0].instances[0].content,'领取');
 assert.equal((await cold.call(base+`/conversations?pageId=${pageId}`)).value.editing.current.threadId,thread);
 assert.equal((await cold.call(base+`/conversations?pageId=${second.id}`)).value.editing.current.threadId,thread);
 assert.equal((await cold.call(otherBase+`/conversations?pageId=${other.pages[0].id}`)).value.editing.current.threadId,otherEditing);assert.equal(cold.envelopes.length,0);
});

test('同界面另存设计版本及显示名称迁移冷重开仍取得原编辑聊天，独立同名页保留另一身份',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 await f.call(base+'/text',{pageId,content:'领取'});const binding=await created(f,p,'editing');
 const original=(await f.call(base+`/conversations?pageId=${pageId}`)).value;
 const proposal=(await f.call(base+'/redesign-proposal',{pageId,operationId:'design-version',requirements:'横排布局',scope:'当前界面另存布局版本',maxCalls:1,stopCondition:'测试只建立版本，不派发图片'})).value;
 const approved=await f.call(base+'/approve-redesign',{redesignId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控隔离测试版本建立'});assert.equal(approved.status,200);
 const alternative=approved.value.pageId;
 const sibling=(await f.call(base+'/pages',{operationId:'same-title-independent',name:p.pages[0].name,width:512,height:512})).value.pages.at(-1);
 const reused=await f.call(base+'/conversations/ensure',{confirmed:true,operationId:'version-edit',role:'editing',pageId:alternative});
 assert.equal(reused.value.binding.id,binding.id);assert.equal(reused.value.binding.threadId,thread);
 assert.equal((await f.call(base+`/conversations?pageId=${alternative}`)).value.interfaceId,original.interfaceId);
 assert.notEqual((await f.call(base+`/conversations?pageId=${sibling.id}`)).value.interfaceId,original.interfaceId);
 const count=f.envelopes.length;await f.call(base+'/save',{});
 // 外部持久工程作为冷重开输入；此处验证名称兼容，不代表工作台提供页面改名入口。
 const path=join(f.service.directory(p.id),'project.json'),saved=JSON.parse(await readFile(path,'utf8'));
 saved.pages.find(p=>p.id===pageId).name='奖励确认';saved.pages.find(p=>p.id===alternative).name='奖励确认 · 设计二';await writeFile(path,JSON.stringify(saved));
 const cold=await fixture(t,f.root);assert.equal((await cold.call(base+'/open',{})).status,200);
 const renamed=(await cold.call(base+`/conversations?pageId=${pageId}`)).value,version=(await cold.call(base+`/conversations?pageId=${alternative}`)).value;
 assert.equal(renamed.interfaceId,original.interfaceId);assert.equal(version.interfaceId,original.interfaceId);
 assert.equal((await cold.call(base+'/conversations/ensure',{confirmed:true,operationId:'renamed-edit',role:'editing',pageId:alternative})).value.binding.id,binding.id);
 assert.equal(renamed.editing.creations.length,1);assert.equal(f.envelopes.length,count);assert.equal(cold.envelopes.length,0);
 assert.equal((await cold.call(base)).value.visualDrafts.attempts.length,0);
});

test('已绑定聊天能力暂时不可用时保留绑定与原输入，恢复核验后原请求只投递原聊天一次',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 const binding=await created(f,p,'editing'),project=(await f.call(base+'/text',{pageId,content:'领取'})).value,target=project.pages[0].instances[0];
 const session=(await f.call('/api/codex/binding')).value.sessionToken,request={requestId:'after-project-restored',targetThreadId:null,text:'把领取改为立即领取',context:{projectId:p.id,pageId,instanceId:target.id,inputRevision:project.revision,targetSnapshot:target}};
 await f.call('/api/host/projects',{operationId:'project-unavailable',workspaceId:p.id});const missing=f.envelopes.at(-1),missingClaim=await claimed(f,missing);
 assert.equal((await result(f,missing,missingClaim,{projects:[]})).status,200);f.capabilities.status='unavailable';const count=f.envelopes.length;
 const unavailable=await f.call('/api/codex/requests',request,{'x-layerscene-session':session});
 assert.equal(unavailable.status,409);assert.match(unavailable.value.error,/能力.*核实/);
 assert.equal((await f.call(base+`/conversations?pageId=${pageId}`)).value.editing.current.id,binding.id);
 assert.equal((await f.call(base)).value.pages[0].instances[0].content,'领取');assert.equal(f.envelopes.length,count);
 await f.call('/api/host/projects',{operationId:'project-restored',workspaceId:p.id});const restored=f.envelopes.at(-1),restoredClaim=await claimed(f,restored);
 await result(f,restored,restoredClaim,{projects:[{projectId:'real-project',hostId:'local',projectKind:'local',label:'游戏UI',path:'E:\\LayerScene'}]});
 f.capabilities.status='verified';const submitted=await f.call('/api/codex/requests',request,{'x-layerscene-session':session});assert.equal(submitted.status,202);await new Promise(r=>setImmediate(r));
 const e=f.envelopes.at(-1);assert.equal(e.requestId,'after-project-restored');assert.equal(e.targetThreadId,thread);assert.equal(e.text,'把领取改为立即领取');assert.equal(e.conversation.bindingGeneration,binding.id);
 assert.equal((await f.call('/api/codex/requests',request,{'x-layerscene-session':session})).status,200);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,1);
 const after=(await f.call(base)).value;
 assert.equal((await f.call(base+`/conversations?pageId=${pageId}`)).value.editing.creations.length,1);
 assert.equal(after.componentGeneration?.tasks?.length??0,0);assert.equal(after.visualDrafts?.attempts?.length??0,0);
});

async function approveVisualInEditor(t,f,p){
 const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());
 await page.click('#visual-button');
 page.$('#visual-functions').value='每周签到奖励，保留领取按钮';
 page.$('#visual-requirements').value='暖色配色，木质按钮';
 await page.click('#visual-save-input');
 page.$('#visual-budget').value='2';
 await page.click('#visual-approve');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 return page;
}

test('界面设计保存草稿回执中断时提示尚未发送，可在原步骤明确提交',async t=>{
 const f=await fixture(t),p=await selected(f),page=await approveVisualInEditor(t,f,p),count=f.envelopes.length;
 const path='/api/projects/'+p.id+'/pending-drafts';
 const interrupted=page.delayNextResponse({path}),starting=page.click('#visual-submit');
 await interrupted.arrived;interrupted.disconnect();await starting;
 assert.match(page.$('#visual-status').textContent,/草稿保存失败，业务尚未发送/);
 assert.equal(page.$('#visual-original-actions').hidden,true);
 assert.equal(page.$('#visual-submit').disabled,false);
 assert.equal(page.$('#visual-requirements').value,'暖色配色，木质按钮');
 assert.equal(f.envelopes.length,count);
 const original=(await f.call(path)).value.drafts[0];
 await page.click('#visual-submit');
 const sent=await dispatchedText(f,'生成已确认范围的一份整体视觉稿');
 assert.equal(sent.requestId,original.operation.input.requestId);
 assert.equal(f.envelopes.length,count+1);
});

test('界面设计预检可在原页面核对自动诊断并继续同一请求',async t=>{
 const f=await fixture(t,undefined,undefined,{verifyHostProbe:async({challenge})=>({
  status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images
 })});
 const p=await selected(f),page=await approveVisualInEditor(t,f,p),count=f.envelopes.length;
 const base='/api/projects/'+p.id,pending=base+'/pending-drafts',binding=f.service.conversationState(p.id).planning.current;
 f.capabilities.imageGeneration={status:'unverified',message:'图片能力证据待核对'};
 await page.click('#visual-submit');
 await page.waitFor(()=>f.envelopes.length===count+1,'原草稿自动发起一次只读诊断');
 const [probe]=f.envelopes.slice(count);
 const {id,operation:{input}}=(await f.call(pending)).value.drafts[0];
 assert.equal(probe.context.kind,'host-diagnostic');assert.equal(probe.targetThreadId,binding.threadId);
 assert.equal((await f.call(pending+'/'+id+'/diagnose',{})).status,409);
 assert.equal((await f.call(base)).value.visualDrafts.attempts.length,0);
 const {operationId,digest}=probe.diagnostic;
 const returned=await f.call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:'Bearer '+probe.callback.token});
 assert.equal(returned.status,200,JSON.stringify(returned.value));assert.equal(returned.value.operation.state,'verified');
 const stopped=(await f.call(pending+'/'+id)).value.draft;
 assert.equal(stopped.preparation.status,'blocked');assert.equal(stopped.requestId,undefined);
 assert.equal((await f.call(pending+'/'+id+'/diagnose',{confirmed:true})).status,409);
 await page.click('#visual-back');await page.click('#visual-button');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.match(page.$('#visual-original-status').textContent,/生图尚未提交/);
 assert.ok(visible(page.$('#visual-original-check')));
 assert.equal(visible(page.$('#visual-submit')),false);
 assert.equal(visible(page.$('#visual-original-continue')),false);
 await page.click('#visual-original-check');
 assert.match(page.$('#visual-original-check-feedback').textContent,/仍未通过|图片能力证据待核对/);
 assert.equal(visible(page.$('#visual-original-continue')),false);
 delete f.capabilities.imageGeneration;
 await page.click('#visual-original-check');
 assert.match(page.$('#visual-original-check-feedback').textContent,/预检已通过/);
 assert.ok(visible(page.$('#visual-original-continue')));
 f.capabilities.imageGeneration={status:'unavailable',message:'宿主暂时失去生图能力'};
 await page.click('#visual-original-continue');
 assert.match(page.$('#visual-original-check-feedback').textContent,/宿主暂时失去生图能力/);
 assert.equal(f.envelopes.length,count+1);
 assert.equal(visible(page.$('#visual-original-continue')),false);
 delete f.capabilities.imageGeneration;
 const original=(await f.call(base+'/visual-request-status?'+new URLSearchParams({pageId:p.pages[0].id}))).value.original;
 assert.ok(original?.recheckPreflight,JSON.stringify({state:original?.state,message:original?.message}));
 assert.equal(page.$('#visual-original-check').textContent,'核对原检查',page.$('#visual-original-status').textContent);
 await page.click('#visual-original-check');
 assert.match(page.$('#visual-original-check-feedback').textContent,/预检已通过/);
 assert.ok(visible(page.$('#visual-original-continue')));
 assert.equal(page.$('#visual-requirements').value,'暖色配色，木质按钮');
 assert.equal(page.$('#visual-budget').value,'2');
 assert.equal((await f.call(base)).value.visualDrafts.attempts.length,0);
 assert.equal(f.envelopes.length,count+1);
 await page.click('#visual-original-continue');
 const sent=await dispatchedText(f,'生成已确认范围的一份整体视觉稿');
 assert.equal(sent.requestId,input.requestId);
 assert.equal(sent.context.approvalId,input.context.approvalId);
 assert.equal(sent.context.inputDigest,input.context.inputDigest);
 assert.equal(sent.targetThreadId,binding.threadId);
 assert.equal(f.envelopes.length,count+2);
 const repeated=await f.call(pending+'/'+id+'/submit',{confirmed:true,revision:stopped.revision,continueVerifiedPreflight:true});
 assert.equal(repeated.status,200);
 assert.equal(repeated.value.draft.requestId,input.requestId);
 assert.equal(f.envelopes.length,count+2);
});

test('一键生图预检受阻后留在生图结果，核对通过可继续同一次提交',async t=>{
 const f=await fixture(t),p=await selected(f);
 const page=await openEditorPage({origin:f.origin,projectId:p.id});
 t.after(()=>page.dispose());
 const count=f.envelopes.length;
 await page.click('#visual-button');
 page.$('#visual-requirements').value='每周签到奖励，保留领取按钮';
 f.capabilities.imageGeneration={status:'unavailable',message:'宿主暂未提供生图能力'};
 await page.click('#visual-generate-one');
 assert.equal(page.$('#visual-steps').hidden,true);
 assert.match(page.$('#visual-preflight').querySelector('p').textContent,/宿主暂未提供生图能力。需求已保存，生图尚未提交/);
 assert.equal(page.$('#visual-preflight').querySelector('li'),null);
 assert.equal(visible(page.$('#visual-submit')),false);
 assert.equal(page.$('#visual-preflight-diagnose'),null);
 assert.ok(visible(page.$('#visual-preflight-recheck')));
 assert.equal(visible(page.$('#visual-result-hint')),false);
 assert.equal(f.envelopes.length,count);
 const pending='/api/projects/'+p.id+'/pending-drafts';
 const draft=(await f.call(pending)).value.drafts[0];
 await page.click('#visual-back');
 await page.click('#visual-button');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.ok(visible(page.$('#visual-result-hint')));
 assert.match(page.$('#visual-result-hint').textContent,/需求已保存，生图尚未提交。点击「继续生图」开始/);
 assert.equal(f.envelopes.length,count);
 await page.click('#visual-submit');
 assert.equal(visible(page.$('#visual-result-hint')),false);
 assert.equal(f.envelopes.length,count);
 delete f.capabilities.imageGeneration;
 await page.click('#visual-preflight-recheck');
 assert.ok(visible(page.$('#visual-submit')));
 assert.equal(page.$('#visual-preflight-recheck'),null);
 await page.click('#visual-submit');
 const request=await dispatchedText(f,'生成已确认范围的一份整体视觉稿');
 assert.equal(request.requestId,draft.operation.input.requestId);
 assert.equal(request.context.approval.maxCalls,5);
 assert.equal(request.context.approval.canvasLayer,true);
 assert.equal(f.envelopes.length,count+1);
});

test('一键生图使用已选原图，检查主聊天期间移动画布图层仍提交同一个请求',async t=>{
 let accessReady=false;
 const f=await fixture(t,undefined,undefined,{
  verifyHostAccess:async input=>accessReady?verifyHostAccess(input):{status:'unverified',message:'工程资料读取待核验'},
  verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images})
 });
 const p=await selected(f),page=await openEditorPage({origin:f.origin,projectId:p.id}),count=f.envelopes.length;
 t.after(()=>page.dispose());
 f.capabilities.imageGeneration={status:'unverified'};
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),file=page.$('#page-source-file');
 file.files=[{name:'界面原图.png',size:png.length,png:png.toString('base64')}];
 await file.onchange();await page.idle();
 const layer=(await f.service.addText(p.id,{content:'独立画布文字'})).pages[0].instances.at(-1);
 await page.click('#visual-button');
 page.$('#visual-requirements').value='保留领取按钮，改用暖色风格';
 await page.click('#visual-generate-one');
 assert.match(page.$('#visual-original-status').textContent,/正在检查主聊天。检查通过后会自动提交生图/);
 assert.equal(visible(page.$('#visual-import-batch').parentElement),false);
 assert.equal(visible(page.$('#visual-submit')),false);
 assert.equal(page.$('#visual-preflight-recheck'),null);
 assert.equal(page.$('#visual-preflight-diagnose'),null);
 assert.equal(page.$('#visual-original-check').hidden,true);
 const [probe]=f.envelopes.slice(count);
 assert.equal(probe.context.kind,'host-diagnostic');
 assert.equal(probe.diagnostic.images.length,1);
 assert.equal(f.envelopes.length,count+1);
 const base='/api/projects/'+p.id,draft=(await f.call(base+'/pending-drafts')).value.drafts[0];
 assert.equal(draft.stage,'preparing');
 assert.equal((await f.call(base)).value.visualDrafts.attempts.length,0);
 await page.click('#visual-back');
 await f.service.transform(p.id,layer.id,{x:2},p.pages[0].id);
 const {operationId,digest}=probe.diagnostic;
 accessReady=true;
 delete f.capabilities.imageGeneration;
 const result=await f.call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:'Bearer '+probe.callback.token});
 assert.equal(result.status,200,JSON.stringify(result.value));
 const request=await dispatched(f,draft.operation.input.requestId);
 assert.equal(request.context.approval.maxCalls,5);
 assert.equal(request.context.structureReference.name,'界面原图.png');
 assert.equal(f.service.current(p.id).pages[0].instances.find(item=>item.id===layer.id).x,2);
 assert.equal(f.envelopes.length,count+2);
 await page.click('#visual-button');
 assert.match(page.$('#visual-original-status').textContent,/已提交.*排队/);
 await f.service.transform(p.id,layer.id,{x:4},p.pages[0].id);
 const context=request.context,callback=result=>f.call(new URL(request.callback.url).pathname,{
  requestId:request.requestId,targetThreadId:request.targetThreadId,status:'running',result
 },{Authorization:'Bearer '+request.callback.token});
 for(const operation of ['execution-claim','execution-start']){
  const started=await callback({operation,executorId:'visual-test-'+request.requestId,coordinatorThreadId:request.targetThreadId,capacity:2,evidence:'受控宿主执行安排'});
  assert.equal(started.status,200,JSON.stringify(started.value));
 }
 const verification={operation:'claim-dispatch',attemptId:context.attemptId,inputDigest:context.inputDigest,parameters:context.parameters};
 const claim=await callback(verification);
 assert.equal(claim.status,200,JSON.stringify(claim.value));
 assert.equal(claim.value.application.dispatchGranted,true);
 assert.equal((await callback(verification)).value.application.dispatchGranted,false);
});

test('自动检查完成但图片能力仍未通过时停止，重开显示原原因且不发送生图',async t=>{
 const f=await fixture(t,undefined,undefined,{verifyHostProbe:async({challenge})=>({
  status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images
 })});
 const p=await selected(f),page=await openEditorPage({origin:f.origin,projectId:p.id}),count=f.envelopes.length;
 t.after(()=>page.dispose());
 f.capabilities.imageGeneration={status:'unverified'};
 await page.click('#visual-button');
 page.$('#visual-requirements').value='保留领取按钮，改用浅色风格';
 await page.click('#visual-generate-one');
 const [probe]=f.envelopes.slice(count),{operationId,digest}=probe.diagnostic;
 const result=await f.call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:'Bearer '+probe.callback.token});
 assert.equal(result.status,200,JSON.stringify(result.value));
 const base='/api/projects/'+p.id,draft=(await f.call(base+'/pending-drafts')).value.drafts[0];
 const stopped=(await f.call(base+'/pending-drafts/'+draft.id)).value.draft;
 assert.equal(stopped.stage,'ready');assert.equal(stopped.preparation.status,'blocked');
 await page.click('#visual-back');await page.click('#visual-button');
 assert.match(page.$('#visual-original-status').textContent,/生图尚未提交.*能力未通过/);
 assert.equal(page.$('#visual-submit').hidden,true);
 assert.equal(f.envelopes.length,count+1);
 assert.equal((await f.call(base)).value.visualDrafts.attempts.length,0);
});

test('界面设计已绑定时在当前步骤显示具体生图预检失败，通过后复用同一聊天',async t=>{
 let chatStatus='available';
 const f=await fixture(t,undefined,undefined,{verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:chatStatus,connectionGeneration,checkedAt:new Date().toISOString()})});
 const p=await selected(f),id=p.pages[0].id;
 const binding=f.service.conversationState(p.id).planning.current;
 const page=await approveVisualInEditor(t,f,p);
 f.capabilities.imageGeneration={status:'unavailable',message:'宿主暂未提供生图能力'};
 const count=f.envelopes.length;
 await page.click('#visual-submit');
 assert.equal(page.$('#project-onboarding').hidden,true);
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.match(page.$('#visual-preflight').querySelectorAll('li').map(node=>node.textContent).join(' '),/图片生成.*宿主暂未提供生图能力/);
 assert.equal(page.$('#visual-preflight-binding').hidden,true);
 assert.equal(f.envelopes.length,count);
 const pending='/api/projects/'+p.id+'/pending-drafts';
 const waiting=(await f.call(pending)).value.drafts[0];
 assert.equal((await f.call('/api/projects/'+p.id)).value.visualDrafts.attempts.length,0);
 delete f.capabilities.imageGeneration;
 const stale=await f.call(pending+'/'+waiting.id+'/submit',{confirmed:true,revision:waiting.revision-1});
 assert.equal(stale.status,409);assert.equal(f.envelopes.length,count);
 assert.ok(visible(page.$('#visual-preflight-recheck')));
 await page.click('#visual-preflight-recheck');
 assert.match(page.$('#visual-preflight').querySelector('p').textContent,/预检已通过/);
 assert.equal(page.$('#visual-functions').value,'每周签到奖励，保留领取按钮');
 assert.equal(page.$('#visual-budget').value,'2');
 assert.equal((await f.call('/api/projects/'+p.id)).value.visualDrafts.attempts.length,0);
 assert.equal(f.envelopes.length,count);
 await page.click('#visual-submit');
 const request=await dispatchedText(f,'生成已确认范围的一份整体视觉稿');
 assert.equal(request.requestId,waiting.operation.input.requestId);
 const lateSave=await f.call(pending,{id:randomUUID(),role:'planning',operation:{...waiting.operation,input:{...waiting.operation.input,requestId:randomUUID()}}});
 assert.equal(lateSave.status,200,JSON.stringify(lateSave.value));
 assert.equal(lateSave.value.draft.id,waiting.id);
 assert.equal((await f.call(pending)).value.drafts.length,1);
 assert.equal(request.targetThreadId,binding.threadId);
 assert.equal(request.context.pageId,id);
 assert.equal(page.$('#visual-preflight').hidden,true);

 const context=request.context,headers={Authorization:'Bearer '+request.callback.token};
 const callback=(status,result)=>f.call(new URL(request.callback.url).pathname,{requestId:request.requestId,targetThreadId:request.targetThreadId,status,result,
  ...(status==='completed'?{response:'受控视觉稿',source:{host:binding.host,interface:'test',responseId:request.requestId}}:{})},headers);
 for(const operation of ['execution-claim','execution-start']){
  const started=await callback('running',{operation,executorId:'visual-test-'+request.requestId,coordinatorThreadId:request.targetThreadId,capacity:2,evidence:'受控宿主执行安排'});
  assert.equal(started.status,200,JSON.stringify(started.value));
 }
 const claim=await callback('running',{operation:'claim-dispatch',attemptId:context.attemptId,inputDigest:context.inputDigest,parameters:context.parameters});
 assert.equal(claim.status,200,JSON.stringify(claim.value));
 assert.equal(claim.value.application.dispatchGranted,true);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=Buffer.from(JSON.stringify({png:png.toString('base64')}));
 await writeFile(context.storage.rawResultPath,raw);
 const done=await callback('completed',{projectId:p.id,pageId:id,inputDigest:context.inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,
  rawResultPath:context.storage.rawResultPath,rawResultSha256:createHash('sha256').update(raw).digest('hex'),
  png:{pointer:'/png',encoding:'base64',sha256:createHash('sha256').update(png).digest('hex')}});
 assert.equal(done.status,200,JSON.stringify(done.value));
 assert.equal(done.value.application.status,'applied');
 await page.advanceTimers(1500);
 const revision=page.$('#visual-revision'),text='按钮底板颜色加深，保留原布局';
 revision.value=text;
 page.$('#visual-same-scope').checked=true;
 let checks=0;
 Object.defineProperty(f.capabilities,'imageGeneration',{configurable:true,get:()=>++checks<=2?{status:'verified'}:{status:'unavailable',message:'提交时图片生成暂不可用'}});
 await page.click('#visual-revise');
 assert.ok(checks>=3,'覆盖生成尝试已冻结后最后一次预检失败');
 assert.equal(page.$('#project-onboarding').hidden,true);
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.equal(page.$('#visual-preflight-binding').hidden,true);
 assert.match(page.$('#visual-preflight').querySelector('p').textContent,/修订暂未提交/);
 assert.match(page.$('#visual-preflight').querySelectorAll('li').map(node=>node.textContent).join(' '),/图片生成.*提交时图片生成暂不可用/);
 assert.equal(revision.value,text);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,1);
 const retry=(await f.call(pending)).value.drafts.find(draft=>draft.operation.input.text===text);
 assert.equal(retry.stage,'ready');
 assert.equal(retry.requestId,undefined);
 assert.equal((await f.call('/api/projects/'+p.id)).value.visualDrafts.attempts.length,1);
 delete f.capabilities.imageGeneration;
 chatStatus='archived';
 await page.click('#visual-revise');
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.equal(page.$('#visual-preflight-binding').hidden,false);
 assert.match(page.$('#visual-preflight-binding').textContent,/换绑/);
 assert.equal(revision.value,text);
 chatStatus='available';
 await page.click('#visual-revise');
 assert.equal(page.$('#visual-preflight').hidden,true,page.$('#visual-preflight').querySelectorAll('li').map(node=>node.textContent).join(' '));
 assert.doesNotMatch(page.$('#visual-status').textContent,/输入保留/);
 const revised=await dispatchedText(f,text);
 assert.equal(revised.targetThreadId,binding.threadId);
 assert.equal(revised.requestId,retry.operation.input.requestId);
 assert.equal((await f.call(pending)).value.drafts.length,2);
});

test('界面设计按需打开绑定入口，返回原步骤和原范围且不会自动提交',async t=>{
 const f=await fixture(t),p=await f.service.create({name:'需要绑定',width:512,height:512});
 const page=await approveVisualInEditor(t,f,p),scope=page.$('#visual-scope').value;
 await page.click('#visual-submit');
 assert.equal(page.$('#project-onboarding').hidden,true);
 assert.equal(page.$('#visual-preflight-binding').hidden,false);
 const panel=page.$('#visual-drafts'),execution=page.$('#visual-execution-step'),functions=page.$('#visual-functions');
 await page.click('#visual-preflight-binding');
 assert.equal(page.$('#conversation-workbench').hidden,false);
 await page.key('Escape');
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.ok(page.$('#visual-drafts')===panel&&visible(panel));
 assert.ok(page.$('#visual-execution-step')===execution&&visible(execution));
 assert.ok(page.$('#visual-functions')===functions);
 assert.equal(functions.value,'每周签到奖励，保留领取按钮');
 assert.equal(page.$('#visual-scope').value,scope);
 assert.equal(f.envelopes.length,0);
 await page.click('#visual-submit');
 await page.click('#visual-preflight-binding');
 assert.equal(page.$('#conversation-workbench').hidden,false);
 await preparedProject(f,p);
 await page.click('#conversation-back');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.equal(page.$('#visual-functions').value,'每周签到奖励，保留领取按钮');
 assert.equal(page.$('#visual-scope').value,scope);
 assert.equal(f.envelopes.some(e=>e.context.kind==='visual-draft'),false);
 await page.click('#visual-submit');
 assert.equal((await dispatchedText(f,'生成已确认范围的一份整体视觉稿')).targetThreadId,f.service.conversationState(p.id).planning.current.threadId);
});

test('界面设计在派发登记后遇到换绑时保留原草稿，明确重提才发送到新聊天',async t=>{
 const f=await fixture(t),p=await selected(f),previous=f.service.conversationState(p.id).planning.current;
 const page=await approveVisualInEditor(t,f,p),nextThread=randomUUID(),originalFetch=globalThis.fetch;
 let replaced=false;
 globalThis.fetch=async (url,options)=>{
  if(!replaced&&url===f.origin+'/api/visual-codex/requests'&&options?.headers?.['X-LayerScene-Internal-Draft']){
   replaced=true;
   await f.service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'safe-concurrent-rebind',previousBindingId:previous.id,
    evidence:'受控宿主换绑',binding:{host:previous.host,projectId:previous.projectId,threadId:nextThread,title:'新工程主聊天'}});
  }
  return originalFetch(url,options);
 };
 try{await page.click('#visual-submit');}finally{globalThis.fetch=originalFetch;}
 assert.equal(replaced,true);
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.match(page.$('#visual-preflight').querySelector('li').textContent,/聊天绑定已变化/);
 assert.equal(f.envelopes.filter(envelope=>envelope.context.kind!=='host-operation').length,0);
 const pending='/api/projects/'+p.id+'/pending-drafts',prior=(await f.call(pending)).value.drafts[0];
 assert.equal(prior.requestId,undefined);
 await page.click('#visual-submit');
 const sent=await dispatchedText(f,'生成已确认范围的一份整体视觉稿');
 assert.equal(sent.targetThreadId,nextThread);
 assert.equal(sent.requestId,prior.operation.input.requestId);
 assert.equal((await f.call(pending)).value.drafts.length,1);
});

test('关联既有聊天须领取单次零图片初始化并取得目标原生入站，元数据不能直接绑定',async t=>{
 const f=await fixture(t),p=await selected(f),chosen=randomUUID(),base=`/api/projects/${p.id}/conversations`,previous=f.service.conversationState(p.id).planning.current;
 await f.call(base+'/associate',{operationId:'existing-initialize-once',role:'planning',threadId:chosen,previousBindingId:previous.id});const e=f.envelopes.at(-1),c=await claimed(f,e),threadResult={thread:{threadId:chosen,hostId:'local',projectId:'real-project',title:'既有界面设计',role:'planning',workspaceId:p.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'}},send=result=>f.call(e.management.url+'/result',{claimId:c.claimId,inputDigest:c.inputDigest,status:'completed',result},{authorization:`Bearer ${e.management.token}`});
 assert.equal((await send(threadResult)).status,409,'尚未领取初始化时不能关联');
 const permit=await f.call(e.management.url+'/begin-initialize',{claimId:c.claimId,inputDigest:c.inputDigest},{authorization:`Bearer ${e.management.token}`});assert.equal(permit.status,200);assert.equal(permit.value.execute,true);assert.equal(permit.value.initialization.imageCalls,0);assert.deepEqual(permit.value.initialization.identityChallenge,{operationId:c.request.operationId,inputDigest:c.inputDigest});assert.equal(permit.value.initialization.threadId,chosen);assert.equal(JSON.stringify(permit.value.initialization).includes(e.management.token),false);assert.equal((await f.call(e.management.url+'/begin-initialize',{claimId:c.claimId,inputDigest:c.inputDigest},{authorization:`Bearer ${e.management.token}`})).value.execute,false,'目标实际入站之前重放也不能再次投递');
 assert.equal((await send(threadResult)).status,403,'许可与metadata不能代替目标实际入站');assert.equal(f.service.conversationState(p.id).planning.current.id,previous.id);
 const proof=randomUUID();f.proofs.set(proof,{operationId:c.request.operationId,digest:c.inputDigest,host:'local',projectId:'real-project',threadId:chosen});assert.equal((await send({...threadResult,proof})).value.state,'bound');assert.equal((await f.call(e.management.url+'/begin-initialize',{claimId:c.claimId,inputDigest:c.inputDigest},{authorization:`Bearer ${e.management.token}`})).value.execute,false);assert.equal(f.service.conversationState(p.id).planning.current.threadId,chosen);
});
