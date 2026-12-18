import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {mkdir, mkdtemp, readFile, rename, rmdir, rm, writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openDataLocation} from '../../src/editor/data-location.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';

const result = {advice:['顶部显示连续签到进度。'],questions:['补签成本是多少？']};

function event(type, properties) {
 return 'event: '+type+'\r\ndata: '+JSON.stringify({type,...properties})+'\r\n\r\n';
}
function analysisCompletedEvent(output,id='resp_text',usage) {
 return event('response.completed',{response:{id,status:'completed',
  output:[{type:'message',role:'assistant',content:[{type:'output_text',text:output}]}],...(usage?{usage}:{})}});
}
function completed(output = JSON.stringify(result), contentType = 'text/event-stream', usage = {input_tokens:12,output_tokens:17,total_tokens:29},
 {keepOpen=false,newline='\r\n',headers:initialHeaders,...init}={}) {
 const body=event('response.created',{response:{id:'resp_text',status:'in_progress'}})
  +event('response.output_text.delta',{output_index:0,content_index:0,delta:output})
  +analysisCompletedEvent(output,'resp_text',usage);
 const bytes=new TextEncoder().encode(body.replaceAll('\r\n',newline));
 const headers=new Headers(initialHeaders);
 if(contentType!==null)headers.set('content-type',contentType);
 const bodyStream=new ReadableStream({start(controller){
  for(let i=0;i<bytes.length;i+=13)controller.enqueue(bytes.slice(i,i+13));
  if(!keepOpen)controller.close();
 }});
 return new Response(bodyStream,{...init,headers});
}

async function fixture(t, responses, {subscriptionOptions={},projectFileIO,projectDirectory,existingProjectId,trackDataLocation}={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-project-dialogue-'));
 const remote=controlledSubscription({responses,...subscriptionOptions}),servers=new Set();
 let transportCalls=0;
 async function start() {
  const dataLocation=trackDataLocation&&await trackDataLocation({directory:join(root,'projects'),userHome:root});
  const {origin,server}=await startTestServer(()=>createEditorServer({
   service:new ProjectService(projectDirectory??join(root,'projects'),{projectFileIO}),codex:{transport:{async submit(){transportCalls++;throw new Error('分析不得唤起桌面聊天');}}},
   dataLocation,
   subscriptionOptions:{...remote.options,privateDirectory:join(root,'private'),now:subscriptionOptions.now}
  }));
  servers.add(server);
  const html=await (await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  async function request(path,body) {
   return fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  }
  async function api(path,body) {
   const response=await request(path,body);
   assert.ok(response.ok,await response.clone().text());
   return response.json();
  }
  async function close() {
   servers.delete(server);
   server.closeAllConnections();
   await new Promise(resolve=>server.close(resolve));
  }
  return {origin,api,request,close};
 }
 t.after(async()=>{
  for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(root,{recursive:true,force:true});
 });
 const first=await start();
 const project=existingProjectId?await first.api('/api/projects/'+existingProjectId+'/open',{}):await first.api('/api/projects',{name:'签到样本',width:360,height:640});
 await first.api('/api/subscription/authorize',{addAccount:true});
 const callback=await remote.callback();
 assert.equal(callback.status,200,await callback.text());
 await first.api('/api/subscription/check',{});
 return {start,...first,project,privateDirectory:join(root,'private'),path:'/api/projects/'+project.id+'/project-dialogue',remote,transportCalls:()=>transportCalls};
}

async function openDialogue(t, origin, projectId, storage) {
 const page=await openEditorPage({origin,projectId,storage});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 assert.equal(page.$('#project-dialogue-button')?.disabled,false,'工程可打开工程对话');
 await page.click('#project-dialogue-button');
 assert.equal(page.$('#project-dialogue').hidden,false);
 return page;
}

async function waitForTask(api,path,predicate) {
 let task;
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  task=(await api(path)).tasks.at(-1);
  if(task&&predicate(task))return task;
  await delay(30);
 }
 assert.fail('分析任务未进入预期状态：'+JSON.stringify({id:task?.id,status:task?.status,response:task?.response?.status,code:task?.code}));
}

for(const timing of ['晚于','早于'])test('订阅响应'+timing+'永久删除时可补记用量，原工程目录保持清除', {timeout:60000}, async t=>{
 const response=Promise.withResolvers(),received=Promise.withResolvers(),idle=Promise.withResolvers();
 let locationOptions,activeWrites=0,trackIdle=false;
 t.after(()=>response.resolve());
 const f=await fixture(t,async()=>{
  received.resolve();
  await response.promise;
  return completed();
 },{async trackDataLocation({directory,userHome}){
  await mkdir(directory,{recursive:true});
  locationOptions={env:{LAYERSCENE_EDITOR_ROOT:directory},userHome};
  const location=await openDataLocation(locationOptions);
  return {...location,async beginMutation(){
   const release=await location.beginMutation();
   activeWrites++;
   return ()=>{
    release();
    if(--activeWrites===0&&trackIdle)idle.resolve();
   };
  }};
 }});
 const base='/api/projects/'+f.project.id,{context}=await f.api(f.path);
 await f.api(f.path,{operationId:'late-after-purge',pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'核对签到页面。'});
 await received.promise;
 await waitForTask(f.api,f.path,task=>task.status==='running');
 const journal=join(f.privateDirectory,'.subscription','usage.json'),held=journal+'.held';
 await rename(journal,held);
 await mkdir(journal);
 const settle=async()=>{trackIdle=true;response.resolve();await idle.promise;};
 if(timing==='早于'){
  await settle();
  assert.equal((await f.api(f.path)).tasks[0].status,'completed');
 }
 const {revision}=await f.api(base);
 await f.api(base+'/delete-project',{revision,operationId:'archive-active-analysis'});
 await f.api(base+'/purge-project',{revision,operationId:'purge-active-analysis',confirmed:true});
 const directory=join(locationOptions.env.LAYERSCENE_EDITOR_ROOT,f.project.id);
 await assert.rejects(fs.stat(directory),{code:'ENOENT'});
 if(timing==='晚于')await settle();
 assert.equal((await openDataLocation(locationOptions)).state().status,'ready');
 await assert.rejects(fs.stat(directory),{code:'ENOENT'});
 assert.deepEqual(await f.api('/api/projects?includeDeleted=1'),[]);
 await f.close();
 await rmdir(journal);
 await rename(held,journal);
 const cold=await f.start();
 const checked=await cold.api('/api/subscription/check',{});
 assert.deepEqual(checked.usage.lastReported.counts,{input_tokens:12,output_tokens:17,total_tokens:29});
 assert.equal(checked.analysis.ready,true);
 await assert.rejects(fs.stat(directory),{code:'ENOENT'});
});

test('同一在途订阅分析保护其页面和迁移，分析完成后解除保护', {timeout:30000}, async t=>{
 const response=Promise.withResolvers(),received=Promise.withResolvers();
 t.after(()=>response.resolve());
 let target;
 const f=await fixture(t,async()=>{
  received.resolve();
  await response.promise;
  return completed();
 },{async trackDataLocation({directory,userHome}){
  const options={env:{},userHome,installationRoot:join(userHome,'installation')};
  const initial=await openDataLocation(options);
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,'.layerscene-data.json'),JSON.stringify({schemaVersion:1}));
  await writeFile(initial.state().configFile,JSON.stringify({schemaVersion:1,directory}));
  target=join(userHome,'migration-target');
  return openDataLocation(options);
 }});
 const base='/api/projects/'+f.project.id,{context}=await f.api(f.path),pageId=context.pageId;
 await f.api(base+'/pages',{name:'独立页面',width:360,height:640,operationId:'other-page'});
 await f.api(f.path,{operationId:'protect-analysis-page',pageId,expectedPageDigest:context.pageDigest,text:'核对签到页面。'});
 await received.promise;
 await waitForTask(f.api,f.path,task=>task.status==='running');
 const {revision}=await f.api(base);
 const preview=await f.api(base+'/preview-resource-batch',{kind:'page',mode:'delete',resourceIds:[pageId],revision});
 assert.match(preview.blockers.join(' '),/进行中或待核对/);
 assert.equal((await f.request(base+'/delete-page',{pageId,revision,operationId:'delete-analysis-page'})).status,409);
 const check=()=>f.request('/api/data-location/migration/inspect',{directory:target});
 const blocked=await check();
 assert.equal(blocked.status,409);
 assert.match((await blocked.json()).error,/在途或结果未确认/);
 const archive=await f.api(base+'/backup',{}),{project:copy}=await f.api('/api/project-import',{archive});
 const copyPreview=await f.api('/api/projects/'+copy.id+'/preview-resource-batch',{kind:'page',mode:'delete',resourceIds:[copy.pages[0].id],revision:copy.revision});
 assert.deepEqual(copyPreview.blockers,[]);
 response.resolve();
 await waitForTask(f.api,f.path,task=>task.status==='completed');
 assert.equal((await check()).status,200);
 const completedProject=await f.api(base);
 assert.equal((await f.request(base+'/delete-page',{pageId,revision:completedProject.revision,operationId:'delete-ended-analysis-page'})).status,200);
});

test('在工程对话提交一次文字分析，用量未知时仍显示有效结果并保存重开',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const sent=[];
 const f=await fixture(t,async(_,options)=>{sent.push({headers:new Headers(options.headers),body:JSON.parse(options.body)});await pending;return completed(undefined,'Text/Event-Stream; charset=utf-8; profile="stage,control"',null);});
 await f.api('/api/projects/'+f.project.id+'/text',{content:'待撤销的画布文字'});
 const page=await openDialogue(t,f.origin,f.project.id);
 assert.match(page.$('#project-dialogue-context').textContent,/签到样本.*页面 1.*360.*640/);
 assert.equal(sent.length,0);
 const input=page.$('#project-dialogue-input');
 input.value='请为竖屏每日签到设计进度和补签交互。';
 await page.click('#project-dialogue-submit');
 await waitForTask(f.api,f.path,task=>task.status==='running');
 assert.match(page.$('#project-dialogue-history').children[0].children[1].textContent,/排队|执行/);
 assert.equal(sent.length,1);
 assert.equal(sent[0].headers.get('authorization'),'Bearer controlled-access');
 assert.equal(sent[0].body.model,'test-model');
 assert.equal(Object.hasOwn(sent[0].body,'reasoning'),false);
 assert.equal(sent[0].body.store,false);
 assert.equal(sent[0].body.stream,true);
 assert.match(JSON.stringify(sent[0].body.input),/每日签到/);
 assert.equal(sent[0].body.tools?.length??0,0);
 release();

 const task=await waitForTask(f.api,f.path,task=>task.status==='completed');
 await page.poll();
 assert.deepEqual(task.result,result);
 assert.equal(task.response.status,'completed');
 assert.equal(task.validation.status,'valid');
 assert.equal(task.saveStatus,'saved');
 assert.equal(task.usageStatus,'unknown');
 assert.match(page.$('#project-dialogue-history').children[0].children[1].textContent,/已保存/);
 assert.deepEqual(page.$('#project-dialogue-history').querySelectorAll('li').map(item=>item.textContent),[...result.advice,...result.questions]);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.equal(page.$('#project-dialogue').hidden,true);
 assert.equal(page.$('#project-more').open,false);assert.equal(page.document.activeElement.id,'project-more-toggle');

 await f.api('/api/projects/'+f.project.id+'/undo',{});
 assert.equal((await f.api(f.path)).tasks[0].id,task.id);
 await f.api('/api/projects/'+f.project.id+'/save',{});
 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 assert.deepEqual((await reopened.api(f.path)).tasks[0],task);
 assert.equal(reopenedPage.$('#project-dialogue-history').children.length,1);
 assert.deepEqual(reopenedPage.$('#project-dialogue-history').querySelectorAll('li').map(item=>item.textContent),[...result.advice,...result.questions]);
 assert.equal(sent.length,1);
 assert.equal(f.transportCalls(),0);
});

test('工程对话按所选订阅模型和推理强度只派发一次，保存重开后保留原选择',async t=>{
 const sent=[];
 const f=await fixture(t,async(_,options)=>{
  sent.push(JSON.parse(options.body));
  return completed();
 },{subscriptionOptions:{models:()=>[
  {visibility:'list',slug:'test-model',display_name:'目录首选'},
  {visibility:'list',slug:'gpt-6.2-sol',display_name:'GPT-6.2-Sol'},
  {visibility:'hidden',slug:'gpt-6.2-astra',display_name:'隐藏模型'}
 ]}});
 const page=await openDialogue(t,f.origin,f.project.id);
 const model=page.$('#project-dialogue-analysis-model'),effort=page.$('#project-dialogue-reasoning-effort');
 assert.deepEqual(model.children.map(option=>option.value),['test-model','gpt-6.2-sol']);
 assert.equal(model.value,'test-model');
 assert.equal(effort.disabled,true);
 await page.click('#subscription-settings-button');
 const modalModel=page.$('#subscription-analysis-model'),modalEffort=page.$('#subscription-reasoning-effort');
 assert.deepEqual(modalModel.children.map(option=>option.value),['test-model','gpt-6.2-sol']);
 assert.equal(modalEffort.disabled,true);
 modalModel.value='gpt-6.2-sol';
 modalModel.onchange();
 modalEffort.value='medium';
 modalEffort.onchange();
 await page.click('#subscription-back');
 assert.equal(model.value,'gpt-6.2-sol');
 assert.equal(effort.disabled,false);
 assert.deepEqual(effort.children.map(option=>option.value),['','low','medium','high','xhigh','max']);
 assert.equal(effort.value,'medium');
 effort.value='high';
 effort.onchange();
 await page.click('#subscription-settings-button');
 assert.equal(modalModel.value,'gpt-6.2-sol');
 assert.equal(modalEffort.value,'high');
 await page.click('#subscription-back');
 page.$('#project-dialogue-input').value='分析签到进度的不同场景。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,item=>item.status==='completed');
 assert.equal(task.model,'gpt-6.2-sol');
 assert.equal(task.input.reasoningEffort,'high');
 assert.deepEqual(sent.map(({model,reasoning})=>({model,reasoning})),[{model:'gpt-6.2-sol',reasoning:{effort:'high'}}]);
 await f.api(f.path,{...task.input,operationId:task.id});
 assert.equal((await f.request(f.path,{...task.input,operationId:task.id,reasoningEffort:'low'})).status,409);
 assert.equal((await f.request(f.path,{...task.input,operationId:'stale-account',analysisAccountId:'previous-account'})).status,409);
 assert.equal((await f.api(f.path)).tasks.length,1);
 assert.equal(sent.length,1);

 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 assert.match(reopenedPage.$('#project-dialogue-history').children[0].children.map(child=>child.textContent).join(' '),/gpt-6\.2-sol.*高/i);
 await reopened.api(f.path,{...task.input,operationId:'unsupported-effort',reasoningEffort:'none'});
 const blocked=await waitForTask(reopened.api,f.path,item=>item.status==='blocked');
 assert.equal(blocked.code,'subscription-reasoning-unsupported');
 assert.equal(blocked.usageStatus,'not-dispatched');
 assert.equal(sent.length,1);
 assert.equal(f.transportCalls(),0);
});

test('工程对话按账号记住模型和推理强度，重开恢复，目录变化时核对可用性',async t=>{
 let choiceListed=true,sent=0;
 const f=await fixture(t,()=>{
  sent++;
  return completed();
 },{subscriptionOptions:{models:()=>[
  {visibility:'list',slug:'gpt-6.2-astra',display_name:'GPT-6.2-Astra'},
  ...(choiceListed?[{visibility:'list',slug:'gpt-6.2-sol',display_name:'GPT-6.2-Sol'}]:[])
 ]}});
 const originalAccount=(await f.api('/api/subscription')).account.id;
 const storage=new Map(),page=await openDialogue(t,f.origin,f.project.id,storage);
 const modelSelector='#project-dialogue-analysis-model',effortSelector='#project-dialogue-reasoning-effort';
 const choose=(page,selector,value)=>{
  const control=page.$(selector);
  control.value=value;
  control.onchange();
 };
 const choice=page=>[page.$(modelSelector).value,page.$(effortSelector).value];
 choose(page,modelSelector,'gpt-6.2-sol');
 choose(page,effortSelector,'high');
 page.dispose();
 const reopened=await openDialogue(t,f.origin,f.project.id,storage);
 assert.deepEqual(choice(reopened),['gpt-6.2-sol','high']);

 async function refreshOptions() {
  await reopened.click('#subscription-settings-button');
  await reopened.click('#subscription-back');
 }
 await f.api('/api/subscription/authorize',{addAccount:true});
 assert.equal((await f.remote.callback({clientId:'oaiapp_second',code:'wrong-account'})).status,200);
 await f.api('/api/subscription/check',{});
 await refreshOptions();
 assert.deepEqual(choice(reopened),['gpt-6.2-astra','']);
 choose(reopened,effortSelector,'low');

 await f.api('/api/subscription/authorize',{accountId:originalAccount});
 assert.equal((await f.remote.callback()).status,200);
 await f.api('/api/subscription/check',{});
 await refreshOptions();
 assert.deepEqual(choice(reopened),['gpt-6.2-sol','high']);

 choiceListed=false;
 await f.api('/api/subscription/check',{});
 await refreshOptions();
 assert.deepEqual(choice(reopened),['','']);
 assert.equal(reopened.$('#project-dialogue-submit').textContent,'核对订阅设置');
 reopened.$('#project-dialogue-input').value='已失效模型不会派发。';
 await reopened.click('#project-dialogue-submit');
 assert.match(reopened.$('#project-dialogue-feedback').textContent,/重新选择/);
 choiceListed=true;
 await f.api('/api/subscription/check',{});
 await refreshOptions();
 assert.deepEqual(choice(reopened),['gpt-6.2-sol','high']);
 assert.equal((await f.api(f.path)).tasks.length,0);
 assert.equal(sent,0);
});

test('旧标签页首次提交使用另一标签页保存的当前订阅账号、模型与强度',async t=>{
 const sent=[];
 const f=await fixture(t,(_,options)=>{
  sent.push(JSON.parse(options.body));
  return completed();
 },{subscriptionOptions:{models:()=>[
  {visibility:'list',slug:'gpt-6.2-astra',display_name:'GPT-6.2-Astra'},
  {visibility:'list',slug:'gpt-6.2-sol',display_name:'GPT-6.2-Sol'}
 ]}});
 await f.api('/api/subscription/sign-out',{});
 const storage=new Map(),old=await openDialogue(t,f.origin,f.project.id,storage);
 assert.equal(old.$('#project-dialogue-analysis-model').value,'');
 await f.api('/api/subscription/authorize',{});
 assert.equal((await f.remote.callback()).status,200);
 await f.api('/api/subscription/check',{});
 const current=await openDialogue(t,f.origin,f.project.id,storage);
 await current.click('#subscription-settings-button');
 const model=current.$('#subscription-analysis-model'),effort=current.$('#subscription-reasoning-effort');
 model.value='gpt-6.2-sol';model.onchange();
 effort.value='high';effort.onchange();
 old.$('#project-dialogue-input').value='核对签到进度方案。';
 await old.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,item=>item.status==='completed');
 assert.equal(task.input.analysisAccountId,(await f.api('/api/subscription')).account.id);
 assert.deepEqual(sent.map(item=>[item.model,item.reasoning]),[['gpt-6.2-sol',{effort:'high'}]]);
});

test('查询订阅设置期间页面更新时，拒绝将提交前的输入应用到新页面版本',async t=>{
 let sent=0;
 const f=await fixture(t,()=>{sent++;return completed();});
 const page=await openDialogue(t,f.origin,f.project.id);
 const input=page.$('#project-dialogue-input');
 input.value='核对点击提交时看到的页面。';
 const gate=page.delayNextResponse({path:'/api/subscription',method:'GET'});
 const submitting=page.click('#project-dialogue-submit');
 await gate.arrived;
 try{
  await f.api('/api/projects/'+f.project.id+'/text',{content:'另一标签页的新编辑'});
  await page.click('#subscription-settings-button');
  await page.click('#subscription-back');
 }finally{gate.release();}
 await submitting;
 assert.match(page.$('#project-dialogue-feedback').textContent,/界面|页面|更新/);
 assert.equal(input.value,'核对点击提交时看到的页面。');
 assert.equal((await f.api(f.path)).tasks.length,0);
 assert.equal(sent,0);
});

test('文字分析的 HTTP 200 缺少媒体类型时，完整事件流只派发一次并保存重开',async t=>{
 const requestId='req_aabbccddeeff00112233445566778899';
 const request='请为每日签到页设计进度和补签方式。';
 let sent=0;
 const f=await fixture(t,()=>{
  sent++;
  const response=completed(undefined,null,null,{headers:{'x-request-id':requestId},keepOpen:true,newline:'\r'});
  assert.equal(response.headers.has('content-type'),false);
  return response;
 });
 const page=await openDialogue(t,f.origin,f.project.id);
 page.$('#project-dialogue-input').value=request;
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,task=>task.saveStatus==='saved'&&['completed','failed','unknown','blocked','limited'].includes(task.status));
 assert.equal(task.status,'completed');
 assert.equal(task.response.status,'completed');
 assert.equal(task.response.id,'resp_text');
 assert.deepEqual(task.response.diagnostic,{reason:'missing-media-type',httpStatus:200,requestId,mediaType:'missing'});
 assert.equal(task.validation.status,'valid');
 assert.equal(task.saveStatus,'saved');
 assert.equal(task.usageStatus,'unknown');
 assert.deepEqual(task.result,result);
 for(let i=0;i<2;i++)await page.poll();
 assert.deepEqual(page.$('#project-dialogue-history').querySelectorAll('li').map(item=>item.textContent),[...result.advice,...result.questions]);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);

 await f.api('/api/projects/'+f.project.id+'/save',{});
 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 assert.deepEqual((await reopened.api(f.path)).tasks,[task]);
 assert.deepEqual(reopenedPage.$('#project-dialogue-history').querySelectorAll('li').map(item=>item.textContent),[...result.advice,...result.questions]);
 assert.deepEqual((await reopened.api(f.path,{operationId:task.id,...task.input})).task,task);
 const recovered=(await reopened.api(f.path+'/recover',{taskId:task.id})).task;
 assert.equal(recovered.id,task.id);
 assert.deepEqual(recovered.response,task.response);
 assert.equal(sent,1);
 assert.equal(f.transportCalls(),0);
});

test('文字分析缺少媒体类型时保留无法核对的响应与结构校验结果，重开后可查询原任务',async t=>{
 const encode=text=>new TextEncoder().encode(text);
 const body=(text,init)=>new Response(encode(text),init);
 const started=event('response.created',{response:{id:'resp_text',status:'in_progress'}});
 const done=analysisCompletedEvent(JSON.stringify(result));
 const partial='已收到的文字片段';
 const delta=event('response.output_text.delta',{delta:partial});
 const validDelta=event('response.output_text.delta',{delta:JSON.stringify(result)});
 const inconsistent=event('response.output_text.delta',{response_id:'resp_different',delta:partial});
 const requestId='req_aabbccddeeff00112233445566778899';
 const invalidOutputs=[
  ['invalid-terminal-output',{}],
  ['invalid-assistant-content',[{type:'message',role:'assistant',content:{}}]],
  ['invalid-output-text',[{type:'message',role:'assistant',content:[{type:'output_text',text:42}]}]],
  ['invalid-refusal',[{type:'message',role:'assistant',content:[{type:'refusal',refusal:[]}]}]]
 ];
 const cases=[
  ...invalidOutputs.map(([id,output])=>({id,response:()=>body(started+validDelta+
   event('response.completed',{response:{id:'resp_text',status:'completed',output}})),
   reason:'malformed-stream',responseId:'resp_text',partial:JSON.stringify(result)})),
  {id:'empty',response:()=>body(''),reason:'missing-body'},
  {id:'json-body',response:()=>body('{"error":"上游未完成"}\r\n\r\n'+done),reason:'malformed-stream'},
  {id:'html-body',response:()=>body('<html>\r\n\r\n'+done+'</html>'),reason:'malformed-stream'},
  {id:'disconnected',response:()=>new Response(ReadableStream.from((async function*(){
   yield encode(started+delta);
   throw new Error('受控断流',{cause:{code:'ECONNRESET'}});
  })())),reason:'stream-read-error',responseId:'resp_text',partial,transportCode:'ECONNRESET'},
  {id:'missing-completed',response:()=>body(started+delta+'data: [DONE]\r\n\r\n'),reason:'missing-terminal',responseId:'resp_text',partial},
  {id:'unfinished-event',response:()=>body(started+done.slice(0,-2)),reason:'missing-terminal',responseId:'resp_text'},
  {id:'mismatched-response',response:()=>body(started+analysisCompletedEvent(JSON.stringify(result),'resp_different')),
   reason:'malformed-stream',responseId:'resp_text'},
  {id:'mismatched-delta',response:()=>body(started+inconsistent+done),reason:'malformed-stream',responseId:'resp_text'},
  {id:'blank-response-id',response:()=>body(analysisCompletedEvent(JSON.stringify(result),'')),reason:'malformed-stream'},
  {id:'mismatched-event',response:()=>body(done.replace('event: response.completed','event: response.created')),reason:'malformed-stream'},
  {id:'oversized',response:()=>body(':'+ 'a'.repeat(2*1024*1024)+'\r\n\r\n'+done),reason:'stream-byte-limit'},
  {id:'invalid-result',response:()=>completed('{"advice":[],"questions":[]}',null,undefined,{headers:{'x-request-id':requestId}}),
   reason:'missing-media-type',requestId,
   responseId:'resp_text',partial:'{"advice":[],"questions":[]}',invalid:true},
  {id:'created-status',response:()=>body(done,{status:201}),reason:'unexpected-media-type',httpStatus:201},
  {id:'empty-header',response:()=>body(done,{headers:{'content-type':''}}),reason:'unexpected-media-type'},
  {id:'invalid-header',response:()=>body(done,{headers:{'content-type':'no-media-type'}}),reason:'unexpected-media-type',mediaType:'other'},
  {id:'json-header',response:()=>body(done,{headers:{'content-type':'application/json'}}),reason:'unexpected-media-type',mediaType:'application/json'},
  {id:'html-header',response:()=>body(done,{headers:{'content-type':'text/html'}}),reason:'unexpected-media-type',mediaType:'text/html'},
  {id:'conflicting-header',response:()=>body(done,{headers:[['content-type','text/event-stream'],['content-type','text/html']]}),
   reason:'unexpected-media-type',mediaType:'other'}
 ];
 let sent=0;
 const f=await fixture(t,()=>cases[sent++].response());
 const {context}=await f.api(f.path),saved=[];
 for(const entry of cases){
  const input={operationId:entry.id,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'请提出签到设计建议。'};
  await f.api(f.path,input);
  const task=await waitForTask(f.api,f.path,task=>task.id===entry.id&&task.saveStatus==='saved'&&['unknown','failed','completed'].includes(task.status));
  const {invalid,transportCode}=entry;
  assert.equal(task.status,invalid?'failed':'unknown',entry.id);
  assert.equal(task.response.status,invalid?'completed':'unknown',entry.id);
  assert.equal(task.validation.status,invalid?'invalid':'not-run',entry.id);
  assert.equal(task.usageStatus,invalid?'reported':'unknown',entry.id);
  assert.deepEqual(task.response.diagnostic,{reason:entry.reason,httpStatus:entry.httpStatus??200,mediaType:entry.mediaType??'missing',
   ...(transportCode?{transportCode}:{}),...(entry.requestId?{requestId:entry.requestId}:{})},entry.id);
  assert.equal(task.response.id,entry.responseId??null,entry.id);
  assert.equal(task.response.rawText,entry.partial??'',entry.id);
  assert.equal(task.result,undefined,entry.id);
  saved.push(task);
 }
 await f.close();
 const reopened=await f.start();
 const page=await openDialogue(t,reopened.origin,f.project.id);
 assert.deepEqual((await reopened.api(f.path)).tasks,saved);
 const messages=[...page.$('#project-dialogue-history').children].map(card=>card.children[2].textContent);
 assert.ok(messages.some(message=>message.includes('事件流读取中断')));
 assert.ok(messages.some(message=>message.includes('返回格式未通过校验')&&message.includes(requestId)));
 for(const task of saved){
  assert.deepEqual((await reopened.api(f.path,{operationId:task.id,...task.input})).task,task);
  const recovered=(await reopened.api(f.path+'/recover',{taskId:task.id})).task;
  assert.equal(recovered.id,task.id);
  assert.deepEqual(recovered.response,task.response);
 }
 assert.equal(sent,cases.length);
 assert.equal(f.transportCalls(),0);
});

test('离开原页面后在另一页继续完成同一次订阅分析，返回和冷重开均保留原结果',async t=>{
 const terminal=Promise.withResolvers();
 t.after(terminal.resolve);
 const responseId='resp_page_departure',usage={input_tokens:12,output_tokens:17,total_tokens:29};
 let sent=0,streamStarted=false;
 const f=await fixture(t,()=>{
  sent++;
  const encoder=new TextEncoder();
  const body=ReadableStream.from((async function*(){
   yield encoder.encode(event('response.created',{response:{id:responseId,status:'in_progress'}}));
   streamStarted=true;
   await terminal.promise;
   yield encoder.encode(event('response.completed',{response:{id:responseId,status:'completed',usage,
    output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]}}));
  })());
  return new Response(body,{headers:{'content-type':'text/event-stream'}});
 });
 const base='/api/projects/'+f.project.id;
 const {pages:[first,second]}=await f.api(base+'/pages',{operationId:'departure-page',name:'签到规则',width:360,height:640});
 const page=await openDialogue(t,f.origin,f.project.id);
 const request='请检查页面 1 的签到进度和补签入口。';
 assert.match(page.$('#project-dialogue-context').textContent,/页面 1/);
 page.$('#project-dialogue-input').value=request;
 await page.click('#project-dialogue-submit');
 const running=await waitForTask(f.api,f.path,task=>task.status==='running'&&streamStarted);
 assert.equal(running.context.pageId,first.id);
 assert.equal(sent,1);

 await page.click('#project-dialogue-back');
 await page.$('#page-list').children.find(button=>button.dataset.pageId===second.id).onclick();
 assert.match(page.currentPageLabel(),/签到规则/);
 assert.equal(page.$('#project-dialogue').hidden,true);
 assert.equal((await f.api(f.path)).tasks[0].status,'running');

 terminal.resolve();
 const saved=await waitForTask(f.api,f.path,task=>task.status==='completed'&&task.saveStatus==='saved');
 assert.equal(saved.id,running.id);
 assert.equal(saved.context.pageId,first.id);
 assert.equal(saved.response.id,responseId);
 assert.equal(saved.usageStatus,'reported');
 assert.deepEqual(saved.response.usage,usage);
 assert.deepEqual(saved.result,result);
 assert.match(page.currentPageLabel(),/签到规则/);
 assert.equal(page.$('#project-dialogue').hidden,true);
 assert.deepEqual((await f.api(base)).pages.find(item=>item.id===second.id),second);

 await page.$('#page-list').children.find(button=>button.dataset.pageId===first.id).onclick();
 await page.click('#project-dialogue-button');
 assert.match(page.$('#project-dialogue-context').textContent,/页面 1/);
 const [entry]=page.$('#project-dialogue-history').children;
 assert.equal(entry.children[0].textContent,request);
 assert.match(entry.children[1].textContent,/已保存/);

 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 assert.match(reopenedPage.$('#project-dialogue-context').textContent,/页面 1/);
 assert.deepEqual((await reopened.api(f.path)).tasks,[saved]);
 assert.equal(reopenedPage.$('#project-dialogue-history').children.length,1);
 assert.equal(sent,1);
 assert.equal(f.transportCalls(),0);
});

test('服务冷重开后，仅明确继续确证未派发的原分析，保留暂停和停止',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const sent=[];
 const f=await fixture(t,async(_,options)=>{
  sent.push(JSON.stringify(JSON.parse(options.body).input));
  if(sent.length===1)await pending;
  return completed();
 });
 t.after(release);
 const {context}=await f.api(f.path),base='/api/projects/'+f.project.id;
 const input=operationId=>({operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:operationId});
 const control=(requestId,action,operationId=action+'-'+requestId)=>({stage:'dialogue-analysis',requestId,action,operationId});
 await f.api(f.path,input('active-original'));
 await waitForTask(f.api,f.path,task=>task.status==='running');
 await f.api(f.path,input('paused-original'));
 await f.api(f.path,input('stopped-original'));
 await f.api(f.path,input('unstarted-original'));
 await f.api(f.path,input('stale-original'));
 await f.api(base+'/task-control',control('paused-original','pause'));
 await f.api(base+'/task-control',control('stopped-original','stop'));
 await f.api(base+'/save',{});
 await f.close();
 const reopened=await f.start();
 const page=await openDialogue(t,reopened.origin,f.project.id);
 const restored=(await reopened.api(f.path)).tasks;
 assert.deepEqual(restored.map(task=>[task.status,task.usageStatus]),[
  ['unknown','unknown'],['paused','not-dispatched'],['stopped','not-dispatched'],['interrupted','not-dispatched'],['interrupted','not-dispatched']
 ]);
 assert.equal(page.$('#project-dialogue-resume-active-original'),null);
 assert.equal(page.$('#project-dialogue-resume-stopped-original'),null);
 assert.ok(page.$('#project-dialogue-resume-paused-original'),'原排队分析有明确继续入口');
 assert.equal((await reopened.request(base+'/task-control',control('active-original','resume'))).status,409);
 assert.equal(sent.length,1);

 assert.equal((await reopened.request(base+'/task-control',control('paused-original','resume'))).status,409);
 release();
 const readOriginal=async path=>({tasks:(await reopened.api(path)).tasks.slice(0,1)});
 const late=await waitForTask(readOriginal,f.path,task=>task.status==='save-failed');
 assert.equal(late.response.id,'resp_text');
 assert.equal(sent.length,1);
 await page.click('#project-dialogue-back');
 await page.click('#task-recovery-button');
 await page.click('#task-recovery-save-active-original');
 const [,duplicate]=await Promise.all([
  page.click('#task-recovery-resume-paused-original'),
  reopened.request(base+'/task-control',control('paused-original','resume','another-page-resume'))
 ]);
 assert.ok([200,409].includes(duplicate.status),await duplicate.text());
 const readPaused=async path=>({tasks:(await reopened.api(path)).tasks.slice(1,2)});
 assert.deepEqual((await waitForTask(readPaused,f.path,task=>task.status==='completed')).result,result);
 await page.click('#task-recovery-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.equal(sent.length,2);
 assert.match(sent[1],/paused-original/);
 await page.click('#project-dialogue-button');
 await page.click('#project-dialogue-resume-unstarted-original');
 const readUnstarted=async path=>({tasks:(await reopened.api(path)).tasks.slice(3,4)});
 await waitForTask(readUnstarted,f.path,task=>task.status==='completed');
 assert.equal(sent.length,3);
 assert.match(sent[2],/unstarted-original/);
 await reopened.api(base+'/text',{content:'重开后的新画布编辑'});
 const stale=await reopened.request(base+'/task-control',control('stale-original','resume'));
 assert.equal(stale.status,409);
 assert.match((await stale.json()).error,/原分析目标已更新/);
 assert.deepEqual((await reopened.api(f.path)).tasks.map(task=>task.status),['completed','completed','stopped','completed','interrupted']);
 assert.equal(sent.length,3);
});

test('双页面重复提交同一请求，保存受阻时重开并补存同次原返回',async t=>{
 let allowQueueWrite,announceQueueWrite,releaseResponse,received,failedSave=false,blockResultSave=true,blockQueueSave=true;
 const queueWait=new Promise(resolve=>{allowQueueWrite=resolve;}),queueWrite=new Promise(resolve=>{announceQueueWrite=resolve;});
 const responseWait=new Promise(resolve=>{releaseResponse=resolve;}),responseSent=new Promise(resolve=>{received=resolve;});
 t.after(()=>{allowQueueWrite();releaseResponse();});
 let sent=0;
 const f=await fixture(t,async()=>{sent++;received();await responseWait;return completed();},{
  projectFileIO:{async writeFile(path,body){
   const task=JSON.parse(body).projectDialogue?.tasks.at(-1);
   if(blockQueueSave&&task?.status==='queued'){announceQueueWrite();await queueWait;}
   if(blockResultSave&&task?.status==='completed'){failedSave=true;throw Object.assign(new Error('受控保存失败'),{code:'EIO'});}
   return writeFile(path,body);
  }}
 });
 const firstPage=await openDialogue(t,f.origin,f.project.id),secondPage=await openDialogue(t,f.origin,f.project.id);
 const context=(await f.api(f.path)).context,input={operationId:'shared-submission',pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'请给每日签到建议。'};
 const first=f.api(f.path,input);
 await queueWrite;
 const second=f.api(f.path,input);
 assert.equal(sent,0);
 blockQueueSave=false;
 allowQueueWrite();
 assert.equal((await first).task.id,(await second).task.id);
 await responseSent;
 assert.equal(sent,1);
 await firstPage.click('#project-dialogue-back');
 secondPage.dispose();
 releaseResponse();

 const blocked=await waitForTask(f.api,f.path,task=>task.status==='save-failed');
 assert.equal(failedSave,true);
 assert.equal(blocked.id,'shared-submission');
 assert.equal(blocked.response.id,'resp_text');
 assert.equal(blocked.response.rawText,JSON.stringify(result));
 assert.equal(blocked.validation.status,'valid');
 assert.equal(blocked.saveStatus,'failed');
 assert.equal(blocked.result,undefined);
 assert.equal((await f.api(f.path,input)).task.status,'save-failed');
 assert.equal(sent,1);
 await f.close();
 blockResultSave=false;
 const reopened=await f.start();
 const page=await openDialogue(t,reopened.origin,f.project.id);
 assert.equal((await reopened.api(f.path)).tasks[0].response.rawText,JSON.stringify(result));
 assert.match(page.$('#project-dialogue-history').children[0].children[1].textContent,/保存失败/);
 const edited=await reopened.api('/api/projects/'+f.project.id+'/text',{content:'恢复前的新画布编辑'});
 await page.click('#project-dialogue-recover-shared-submission');
 const recovered=await reopened.api(f.path);
 assert.equal(recovered.tasks[0].status,'completed');
 assert.equal(recovered.revisions[0].id,'shared-submission');
 assert.deepEqual(recovered.heads,{});
 assert.deepEqual((await reopened.api('/api/projects/'+f.project.id)).pages,edited.pages);
 assert.deepEqual((await reopened.api(f.path,input)).task.result,result);
 await reopened.close();

 const saved=await f.start();
 await openDialogue(t,saved.origin,f.project.id);
 assert.equal((await saved.api(f.path)).tasks[0].saveStatus,'saved');
 assert.equal(sent,1);
 assert.equal(f.transportCalls(),0);
});

test('分析提交响应丢失后，跨页面和刷新核对原任务，明确新提交才另建任务',async t=>{
 let sent=0;
 const f=await fixture(t,async()=>{sent++;return completed();});
 const storage=new Map(),request='请检查每日签到的补签入口。';
 const first=await openDialogue(t,f.origin,f.project.id,storage);
 const second=await openDialogue(t,f.origin,f.project.id,storage);
 const lost=first.delayNextResponse({path:f.path});
 first.$('#project-dialogue-input').value=request;
 const submit=first.click('#project-dialogue-submit');
 await lost.arrived;
 lost.disconnect();
 await submit;
 const original=await waitForTask(f.api,f.path,task=>task.status==='completed');
 second.$('#project-dialogue-input').value=request;
 await second.$('#project-dialogue-input').oninput();
 assert.equal(second.$('#project-dialogue-submit').textContent,'核对原分析提交');
 first.dispose();

 const refreshed=await openDialogue(t,f.origin,f.project.id,storage);
 assert.equal(refreshed.$('#project-dialogue-input').value,request);
 assert.equal(refreshed.$('#project-dialogue-submit').textContent,'核对原分析提交');
 await Promise.all([refreshed.click('#project-dialogue-submit'),second.click('#project-dialogue-submit')]);
 for(const page of [refreshed,second])assert.match(page.$('#project-dialogue-feedback').textContent,/原分析已保存/);
 assert.deepEqual((await f.api(f.path)).tasks.map(task=>task.id),[original.id]);
 assert.equal(sent,1);

 refreshed.$('#project-dialogue-input').value=request;
 await refreshed.click('#project-dialogue-submit');
 assert.equal(refreshed.$('#project-dialogue-feedback').textContent,'');
 const next=await waitForTask(f.api,f.path,task=>task.id!==original.id&&task.status==='completed');
 assert.notEqual(next.id,original.id);
 assert.equal(sent,2);
});

test('断流、未完成、格式异常与用量限额各自保留原文字和终态证据',async t=>{
 const partial='已经收到的分析片段';
 function stream(id,type,error){
  const body=event('response.created',{response:{id,status:'in_progress'}})
   +event('response.output_text.delta',{delta:partial,output_index:0,content_index:0})
   +(type?event('response.'+type,{response:{id,status:type,output:[],error}}):'data: [DONE]\r\n\r\n');
  return new Response(body,{headers:{'content-type':'text/event-stream'}});
 }
 let sent=0;
 const responses=[
  ()=>stream('resp_disconnected'),
  ()=>stream('resp_incomplete','incomplete'),
  ()=>completed('不是结构化建议'),
  ()=>stream('resp_limited','failed',{code:'subscription_sharing_usage_limit_exceeded'})
 ];
 const f=await fixture(t,()=>responses[sent++]());
 const page=await openDialogue(t,f.origin,f.project.id),context=(await f.api(f.path)).context;
 const base={pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'请提出签到设计建议。'};
 const cases=[
  ['disconnected','unknown','unknown','not-run','resp_disconnected',partial,'unknown'],
  ['incomplete','failed','incomplete','not-run','resp_incomplete',partial,'unknown'],
  ['invalid','failed','completed','invalid','resp_text','不是结构化建议','reported'],
  ['limited','limited','failed','not-run','resp_limited',partial,'unknown']
 ];
 for(const [id,status,responseStatus,validation,responseId,raw,usageStatus] of cases){
  const input={...base,operationId:id};
  await f.api(f.path,input);
  const task=await waitForTask(f.api,f.path,task=>task.id===id&&task.status===status);
  assert.equal(task.response.status,responseStatus);
  assert.equal(task.response.id,responseId);
  assert.equal(task.response.rawText,raw);
  assert.equal(task.validation.status,validation);
  assert.equal(task.usageStatus,usageStatus);
  assert.equal(task.saveStatus,'saved');
  assert.equal(task.result,undefined);
  assert.equal((await f.api(f.path,input)).task.status,status);
 }
 await f.api(f.path,{...base,operationId:'limit-preflight'});
 const limited=await waitForTask(f.api,f.path,task=>task.id==='limit-preflight'&&task.status==='limited');
 assert.equal(limited.code,'subscription-usage-limit');
 assert.equal(limited.usageStatus,'not-dispatched');
 assert.equal(sent,4);
 await page.click('#project-dialogue-back');
 await f.close();

 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 const disconnected=(await reopened.api(f.path)).tasks[0];
 assert.equal(disconnected.id,'disconnected');
 assert.equal(disconnected.response.id,'resp_disconnected');
 assert.equal(disconnected.response.rawText,partial);
 assert.match(reopenedPage.$('#project-dialogue-history').children[0].children[1].textContent,/结果未知/);
 assert.match(reopenedPage.$('#project-dialogue-history').children[3].children[1].textContent,/限额|受限/);
 assert.equal((await reopened.api(f.path,{...base,operationId:'disconnected'})).task.status,'unknown');
 assert.equal(sent,4);
});

test('未核对的响应保留可公开的诊断，重开和核对原请求均不再次派发',async t=>{
 const requestId='req_aabbccddeeff00112233445566778899';
 const partial='已收到的建议片段';
 const streamHeaders={'content-type':'text/event-stream','x-request-id':requestId};
 const cases=[
  {kind:'transport',response:()=>{throw new Error('不应保留的传输内部详情',{cause:{code:'ECONNRESET'}});},diagnostic:{reason:'transport',transportCode:'ECONNRESET'},hint:'连接在收到响应前中断'},
  {kind:'body',response:()=>new Response(null,{headers:streamHeaders}),diagnostic:{reason:'missing-body',httpStatus:200,requestId},hint:'响应正文为空'},
  {kind:'html',response:()=>new Response('不应保留的页面正文',{headers:{'content-type':'Text/HTML; profile="private_s02"','x-request-id':'private_s02'}}),diagnostic:{reason:'unexpected-media-type',httpStatus:200,mediaType:'text/html'},hint:'响应媒体类型为 text/html'},
  {kind:'json',response:()=>Response.json({text:'不应保留的 JSON 正文'}),diagnostic:{reason:'unexpected-media-type',httpStatus:200,mediaType:'application/json'},hint:'响应媒体类型为 application/json'},
  {kind:'problem',response:()=>new Response('不应保留的问题详情',{headers:{'content-type':'application/problem+json'}}),diagnostic:{reason:'unexpected-media-type',httpStatus:200,mediaType:'application/problem+json'},hint:'响应媒体类型为 application/problem+json'},
  {kind:'plain',response:()=>new Response('不应保留的纯文本正文'),diagnostic:{reason:'unexpected-media-type',httpStatus:200,mediaType:'text/plain'},hint:'响应媒体类型为 text/plain'},
  {kind:'other-media',response:()=>new Response('不应保留的其他正文',{headers:{'content-type':'application/private_s02+json'}}),diagnostic:{reason:'unexpected-media-type',httpStatus:200,mediaType:'other'},hint:'响应媒体类型为其他格式'},
  {kind:'malformed',response:()=>new Response('data: 不应保留的异常事件\r\n\r\n',{headers:streamHeaders}),diagnostic:{reason:'malformed-stream',httpStatus:200,requestId},hint:'事件流格式异常'},
  {kind:'no-terminal',response:()=>new Response(event('response.created',{response:{id:'resp_s02',status:'in_progress'}}),{headers:streamHeaders}),diagnostic:{reason:'missing-terminal',httpStatus:200,requestId},responseId:'resp_s02',hint:'事件流结束时未收到有效终态'},
  {kind:'interrupted',response:()=>{
   const chunks=[event('response.created',{response:{id:'resp_s02',status:'in_progress'}}),event('response.output_text.delta',{delta:partial})];
   return new Response(new ReadableStream({pull(controller){if(chunks.length)controller.enqueue(new TextEncoder().encode(chunks.shift()));else controller.error(new Error('不应保留的流异常',{cause:{code:'private_s02'}}));}}),{headers:streamHeaders});
  },diagnostic:{reason:'stream-read-error',httpStatus:200,requestId},responseId:'resp_s02',partial,hint:'事件流读取中断'},
  {kind:'http',response:()=>Response.json({error:{message:'不应保留的服务器详情'}},{status:503,headers:{'x-request-id':requestId}}),diagnostic:{reason:'http-error',httpStatus:503,requestId},hint:'ChatGPT 返回 HTTP 503'}
 ];
 let sent=0;
 const f=await fixture(t,()=>cases[sent++].response());
 const context=(await f.api(f.path)).context;
 const inputs=cases.map(({kind})=>({operationId:'response-'+kind,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'请提出签到设计建议。'}));
 for(const [index,input] of inputs.entries()){
  const entry=cases[index];
  await f.api(f.path,input);
  const task=await waitForTask(f.api,f.path,task=>task.id===input.operationId&&task.status==='unknown');
  assert.deepEqual(task.response.diagnostic,entry.diagnostic);
  assert.equal(task.response.id,entry.responseId??null);
  assert.equal(task.response.rawText,entry.partial??'');
  assert.equal(task.usageStatus,'unknown');
  assert.equal(task.saveStatus,'saved');
  assert.ok(task.message.includes(entry.hint));
  assert.doesNotMatch(JSON.stringify(task),/不应保留|private_s02/);
 }
 await f.close();
 const reopened=await f.start();
 const editor=await openDialogue(t,reopened.origin,f.project.id);
 const cards=editor.$('#project-dialogue-history').children;
 for(const [index,input] of inputs.entries()){
  assert.ok(cards[index].children[2].textContent.includes(cases[index].hint));
  assert.deepEqual((await reopened.api(f.path,input)).task.response.diagnostic,cases[index].diagnostic);
 }
 assert.equal(sent,cases.length);
 assert.equal(f.transportCalls(),0);
});

test('事件流媒体类型的后缀和重复值保留未知状态并释放未读正文',async t=>{
 let sent=0,released=0,finishRelease;
 const release=new Promise(resolve=>{finishRelease=resolve;});
 t.after(()=>finishRelease());
 const cases=[
  ['combined-stream','text/event-stream; charset=utf-8, text/html','other'],
  ['disguised-stream','text/event-stream-private_s02; charset=utf-8','other'],
  ['unread-body','text/html','text/html']
 ];
 const f=await fixture(t,()=>{
  const [,contentType]=cases[sent++];
  if(sent<cases.length)return completed(undefined,contentType);
  const body=new ReadableStream({
   start(controller){controller.enqueue(new TextEncoder().encode('不应保留的未读正文'));},
   cancel(){released++;return release;}
  });
  return new Response(body,{headers:{'content-type':contentType}});
 });
 const {context}=await f.api(f.path);
 for(const [operationId,,mediaType] of cases){
  const input={operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'请提出签到设计建议。'};
  await f.api(f.path,input);
  const task=await waitForTask(f.api,f.path,task=>task.id===operationId&&(task.status==='unknown'||task.status==='completed'));
  assert.equal(task.status,'unknown');
  assert.equal(task.response.rawText,'');
  assert.deepEqual(task.response.diagnostic,{reason:'unexpected-media-type',httpStatus:200,mediaType});
  assert.match(task.message,/已保留原请求和响应诊断.*收到 HTTP 200/);
  assert.equal(task.saveStatus,'saved');
  assert.deepEqual((await f.api(f.path,input)).task,task);
 }
 assert.equal(released,1);
 assert.equal(sent,cases.length);
});

test('用量保存失败仍拦住新派发，重开补存原限额后可明确试一次新分析',async t=>{
 let release,started;
 const received=new Promise(resolve=>{started=resolve;}),response=new Promise(resolve=>{release=resolve;});
 t.after(()=>release());
 let sent=0;
 const f=await fixture(t,async()=>{if(++sent!==1)return completed();started();await response;
  return Response.json({error:{code:'subscription_sharing_usage_limit_exceeded',message:'controlled limit'}},{status:429});
 });
 const pageId=f.project.pages[0].id;
 const submit=async(server,operationId)=>{
  const {context}=await server.api(f.path);
  return server.api(f.path,{operationId,pageId,expectedPageDigest:context.pageDigest,text:'签到用量测试 '+operationId});
 };
 await submit(f,'limited-original');
 await received;
 const journal=join(f.privateDirectory,'.subscription','usage.json'),held=journal+'.held';
 await rename(journal,held);
 await mkdir(journal);
 release();
 const original=await waitForTask(f.api,f.path,task=>task.status==='limited');
 assert.equal(original.response.code,'subscription_sharing_usage_limit_exceeded');
 await submit(f,'blocked-while-saving-usage');
 await waitForTask(f.api,f.path,task=>task.id==='blocked-while-saving-usage'&&task.status==='limited');
 assert.equal(sent,1);

 await f.close();
 await rmdir(journal);
 await rename(held,journal);
 const reopened=await f.start();
 await reopened.api('/api/projects/'+f.project.id+'/open',{});
 assert.equal((await reopened.api('/api/subscription')).analysis.code,'subscription-usage-limit');
 const checked=await reopened.api('/api/subscription/check',{});
 assert.equal(checked.analysis.code,'subscription-usage-limit');
 assert.equal(checked.usage.canTryOnce,true);
 assert.equal(sent,1);

 const page=await openDialogue(t,reopened.origin,f.project.id);
 assert.match(page.$('#project-dialogue-submit').textContent,/一次新分析/);
 page.$('#project-dialogue-input').value='为签到补充一天奖励规则。';
 await page.click('#project-dialogue-submit');
 const next=await waitForTask(reopened.api,f.path,task=>task.id!==original.id&&task.status==='completed');
 assert.equal(next.input.usageRetry,true);
 const tasks=(await reopened.api(f.path)).tasks;
 assert.deepEqual(tasks[0],original);
 assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);
 assert.equal(sent,2);
});

test('平台直接返回 429 时暂停同一订阅账号的派发，只有明确的新分析可尝试一次',async t=>{
 let release,started;
 const received=new Promise(resolve=>{started=resolve;}),response=new Promise(resolve=>{release=resolve;});
 t.after(()=>release());
 const sent=[];
 const f=await fixture(t,async(_,options)=>{
  sent.push(new Headers(options.headers).get('x-client-request-id'));
  if(sent.length===2)return new Response(event('response.failed',{
   response:{id:'resp_platform_limited',status:'failed',error:{code:'rate_limit_exceeded'}}
  }),{headers:{'content-type':'text/event-stream'}});
  if(sent.length>2)return completed();
  started();
  await response;
  return new Response(null,{status:429});
 });
 const {context}=await f.api(f.path);
 const submit=(server,operationId,extra={})=>server.api(f.path,{
  operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'为签到设计奖励 '+operationId,...extra
 });
 await submit(f,'platform-limit-original');
 await received;
 const queued=await submit(f,'platform-limit-queued');
 assert.equal(queued.task.status,'queued');
 release();

 const blocked=await waitForTask(f.api,f.path,task=>['completed','limited','blocked'].includes(task.status));
 const [original]=(await f.api(f.path)).tasks;
 assert.equal(original.status,'limited');
 assert.equal(original.response.code,'responses-rate-limit');
 assert.equal(original.response.diagnostic.httpStatus,429);
 assert.equal(blocked.id,'platform-limit-queued');
 assert.equal(blocked.code,'subscription-platform-rate-limit');
 assert.equal(blocked.usageStatus,'not-dispatched');
 assert.equal(sent.length,1);
 assert.equal((await submit(f,original.id)).task.id,original.id);
 assert.equal((await submit(f,blocked.id)).task.id,blocked.id);

 await f.close();
 const reopened=await f.start();
 await reopened.api('/api/projects/'+f.project.id+'/open',{});
 const checked=await reopened.api('/api/subscription/check',{});
 assert.equal(checked.status,'connected');
 assert.deepEqual(checked.analysis,{ready:false,code:'subscription-platform-rate-limit'});
 assert.match(checked.usage.message,/速率/);
 assert.equal(checked.usage.canTryOnce,true);
 assert.equal(sent.length,1);
 await submit(reopened,'platform-limit-retry',{usageRetry:true});
 const retry=await waitForTask(reopened.api,f.path,task=>task.id==='platform-limit-retry'&&['limited','failed'].includes(task.status));
 assert.equal(retry.status,'limited');
 assert.equal(retry.response.code,'responses-rate-limit');
 assert.equal(retry.response.id,'resp_platform_limited');
 assert.equal((await reopened.api('/api/subscription')).analysis.code,'subscription-platform-rate-limit');
 assert.equal((await submit(reopened,retry.id,{usageRetry:true})).task.id,retry.id);
 await submit(reopened,'platform-limit-recovery',{usageRetry:true});
 await waitForTask(reopened.api,f.path,task=>task.id==='platform-limit-recovery'&&task.status==='completed');
 assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);
 assert.deepEqual(sent,[original.id,retry.id,'platform-limit-recovery'].map(id=>f.project.id+'-'+id));
});

test('读取原分析证据期间订阅到期，工程对话隐藏一次新分析资格',async t=>{
 const connectedAt=Date.now();
 let now=connectedAt;
 const f=await fixture(t,undefined,{subscriptionOptions:{now:()=>now}});
 const projectId=f.project.id,requestId='original-before-expiration',viewId='original-return-for-view',draftId='production-before-expiration';
 const {context}=await f.api(f.path),{account}=await f.api('/api/subscription');
 const directory=join(f.privateDirectory,'..','projects',projectId);
 const projectFile=join(directory,'project.json');
 const journal=join(f.privateDirectory,'.subscription','usage.json');
 await f.close();
 const project=JSON.parse(await readFile(projectFile,'utf8'));
 const task={id:requestId,kind:'text-analysis',context,
  input:{text:'核对签到规则。'},references:[],accountId:account.id,status:'running',startedAt:new Date(now).toISOString(),
  saveStatus:'saved',usageStatus:'unknown',response:{status:'not-started',id:null,rawText:''},validation:{status:'not-run'}};
 project.projectDialogue={...project.projectDialogue,tasks:[task,{...task,id:viewId}],productionIntents:[{id:draftId,context}]};
 await writeFile(projectFile,JSON.stringify(project));
 const entry={projectId,requestId,key:projectId+'/'+requestId,retry:false,priorBlockReceipt:null};
 await writeFile(journal,JSON.stringify({version:1,accounts:[{id:account.id,block:'subscription-platform-rate-limit',pending:[entry]}]}));
 const returns=join(directory,'generation','project-dialogue');
 const hash=text=>createHash('sha256').update(text).digest('hex');
 const viewFile=join(returns,hash(viewId)+'.json');
 await mkdir(returns,{recursive:true});
 // 此回执只由任务展示读取，用量账本只核对另一项原分析。
 await writeFile(viewFile,JSON.stringify({
  requestDigest:hash(JSON.stringify([viewId,task.input,context,task.kind,task.references])),accountId:account.id,
  response:{status:'completed',id:'resp_before_expiration',rawText:JSON.stringify(result),usage:{}}
 }));
 const drafts=join(directory,'.pending-drafts'),draftFile=join(drafts,draftId+'.json');
 await mkdir(drafts,{recursive:true});
 await writeFile(draftFile,JSON.stringify({
  id:draftId,projectId,updatedAt:task.startedAt,stage:'reviewed',productionHandoff:{target:context}
 }));

 const reopened=await f.start();
 await reopened.api('/api/projects/'+projectId+'/open',{});
 const before=await reopened.api(f.path);
 assert.equal(before.usage?.canTryOnce,true);
 assert.equal(before.tasks[1].status,'save-failed');
 assert.equal(before.production[0].draft.id,draftId);
 const originalRead=fs.readFile;
 const callsBefore=f.remote.calls.length;
 let expireOnRead;
 const clock=t.mock.method(fs,'readFile',async (path,...options)=>{
  const data=originalRead(path,...options);
  if(path===expireOnRead){expireOnRead=undefined;now+=3600_000;}
  return data;
 });
 syncBuiltinESMExports();
 try{
  for(const [path,label] of [
   [projectFile,'对账读取工程时过期'],[viewFile,'展示读取独立原回执时过期'],[draftFile,'公开接口读取制作草稿时过期']
  ]){
   now=connectedAt;
   expireOnRead=path;
   const dialogue=await reopened.api(f.path);
   assert.equal(expireOnRead,undefined);
   assert.equal(dialogue.tasks[1].status,'save-failed');
   assert.equal(dialogue.production[0].draft.id,draftId);
   assert.equal(dialogue.usage,null,label);
   const subscription=await reopened.api('/api/subscription');
   assert.equal(subscription.status,'expired');
   assert.equal(subscription.usage.canTryOnce,false);
  }
  assert.equal(f.remote.calls.length,callsBefore);
 }finally{
  clock.mock.restore();
  syncBuiltinESMExports();
 }
});

test('模型已启动后出现旧回执且工程保存失败，重开只补存本次实际回执',async t=>{
 const transport=Promise.withResolvers(),release=Promise.withResolvers(),terminalSave=Promise.withResolvers();
 let failSave=true,sent=0;
 const f=await fixture(t,async()=>{
  sent++;
  transport.resolve();
  await release.promise;
  return completed();
 },{projectFileIO:{async writeFile(path,body){
  if(failSave&&JSON.parse(body).projectDialogue?.tasks.at(-1)?.status==='completed'){
   terminalSave.resolve(true);
   throw Object.assign(new Error('受控工程终态保存失败'),{code:'EIO'});
  }
  return writeFile(path,body);
 }}
 });
 t.after(release.resolve);
 const projectId=f.project.id,requestId='late-conflicting-receipt';
 const {context}=await f.api(f.path);
 await f.api(f.path,{operationId:requestId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'核对每日签到。'});
 await transport.promise;
 const task=await waitForTask(f.api,f.path,value=>value.status==='running');
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const returns=join(f.privateDirectory,'..','projects',projectId,'generation','project-dialogue');
 const receipt=join(returns,hash(requestId)+'.json');
 const contents=JSON.stringify({
  requestDigest:hash(JSON.stringify([requestId,task.input,task.context,task.kind,task.references])),accountId:task.accountId,
  response:{status:'unknown',id:null,rawText:'',code:'responses-error'}
 });
 await mkdir(returns,{recursive:true});
 await writeFile(receipt,contents);
 release.resolve();
 assert.equal(await Promise.race([terminalSave.promise,delay(15000,false,{ref:false})]),true);
 await f.close();
 failSave=false;
 const reopened=await f.start();
 await reopened.api('/api/projects/'+projectId+'/open',{});
 const [pending]=(await reopened.api(f.path)).tasks;
 assert.deepEqual([pending.status,pending.canRecover,pending.response.id],['save-failed',true,'resp_text']);
 const {task:saved}=await reopened.api(f.path+'/recover',{taskId:requestId});
 assert.deepEqual([saved.status,saved.usageStatus,saved.result],['completed','reported',result]);
 assert.equal(sent,1);
 assert.equal(await readFile(receipt,'utf8'),contents);
 assert.deepEqual(await fs.readdir(returns),[hash(requestId)+'.json']);
});

test('本进程暂停的排队分析有冲突回执时，直接继续原 ID 仍零派发',async t=>{
 const first=Promise.withResolvers(),calls=[];
 const f=await fixture(t,async(_,options)=>{
  calls.push(new Headers(options.headers).get('x-client-request-id'));
  if(calls.length===1)await first.promise;
  return completed();
 });
 t.after(first.resolve);
 const {context}=await f.api(f.path),projectId=f.project.id,requestId='paused-in-this-process';
 const base='/api/projects/'+projectId;
 const input={pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'核对每日签到。'};
 const control=action=>({stage:'dialogue-analysis',requestId,action,operationId:action+'-live-queued'});
 await f.api(f.path,{...input,operationId:'earlier-in-flight'});
 await waitForTask(f.api,f.path,task=>task.status==='running');
 await f.api(f.path,{...input,operationId:requestId});
 await f.api(base+'/task-control',control('pause'));
 const before=(await f.api(f.path)).tasks[1];
 assert.equal(before.status,'paused');
 assert.equal(before.controlActions.includes('resume'),true);

 const hash=value=>createHash('sha256').update(value).digest('hex');
 const returns=join(f.privateDirectory,'..','projects',projectId,'generation','project-dialogue');
 const receipt=join(returns,hash(requestId)+'.json');
 await mkdir(returns,{recursive:true});
 await writeFile(receipt,JSON.stringify({
  requestDigest:hash(JSON.stringify([requestId,before.input,before.context,before.kind,before.references])),accountId:before.accountId,
  response:{status:'unknown',id:null,rawText:'',code:'responses-error'}
 }));
 const projection=(await f.api(f.path)).tasks[1];
 const resume=await f.request(base+'/task-control',control('resume'));
 first.resolve();
 const readFirst=async path=>({tasks:(await f.api(path)).tasks.slice(0,1)});
 await waitForTask(readFirst,f.path,task=>task.status==='completed');
 if(resume.ok)await waitForTask(f.api,f.path,task=>task.id===requestId&&task.status==='completed');
 assert.deepEqual(calls,[projectId+'-earlier-in-flight']);
 assert.equal(resume.status,409);
 assert.deepEqual([projection.status,projection.usageStatus,projection.control.state],['unknown','unknown','paused']);
 assert.equal(projection.controlActions.includes('resume'),false);
});

test('原分析回执与工程保存状态矛盾时，冷重开后的新分析零派发',async t=>{
 let sent=0;
 const f=await fixture(t,()=>{sent++;return completed();});
 const projectId=f.project.id,requestId='original-before-reconciliation';
 const {context}=await f.api(f.path),{account}=await f.api('/api/subscription');
 const input={pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'核对签到规则。'};
 const noReturn={status:'not-started',id:null,rawText:''};
 const original={id:requestId,kind:'text-analysis',context,input,references:[],accountId:account.id,
  status:'running',startedAt:'2026-11-18T00:00:00Z',saveStatus:'saved',usageStatus:'unknown',
  response:noReturn,validation:{status:'not-run'}};
 const directory=join(f.privateDirectory,'..','projects',projectId);
 const projectFile=join(directory,'project.json'),journal=join(f.privateDirectory,'.subscription','usage.json');
 const returns=join(directory,'generation','project-dialogue');
 const hash=text=>createHash('sha256').update(text).digest('hex');
 const requestDigest=hash(JSON.stringify([requestId,input,context,original.kind,original.references]));
 const entry={projectId,requestId,key:projectId+'/'+requestId,retry:false,priorBlockReceipt:null};
 await f.close();
 const project=JSON.parse(await readFile(projectFile,'utf8'));
 await mkdir(returns,{recursive:true});
 const originalFile=join(returns,hash(requestId)+'.json');
 await writeFile(originalFile,JSON.stringify({requestDigest,accountId:account.id,
  response:{status:'unknown',id:null,rawText:'',code:'responses-error'}}));
 await writeFile(journal,JSON.stringify({version:1,accounts:[{id:account.id,pending:[entry]}]}));
 const saveOriginal=changes=>writeFile(projectFile,JSON.stringify({
  ...project,projectDialogue:{...project.projectDialogue,tasks:[{...original,...changes}]}
 }));

 for(const [operationId,changes] of [
  ['queued-with-return',{status:'queued',startedAt:undefined,usageStatus:'not-dispatched'}],
  ['running-with-nonempty-placeholder',{response:{...noReturn,id:'resp_conflict',rawText:'已有原文'}}],
  ['running-with-reported-usage',{usageStatus:'reported'}]
 ]){
  await t.test(operationId,async()=>{
   await saveOriginal(changes);
   const reopened=await f.start(),before=sent;
   try{
    await reopened.api('/api/projects/'+projectId+'/open',{});
    if(changes.status==='queued'){
     const resume=await reopened.request('/api/projects/'+projectId+'/task-control',{
      stage:'dialogue-analysis',action:'resume',requestId,operationId:'resume-conflicting-return'
     });
     assert.equal(resume.status,409);
     const dialogue=(await reopened.api(f.path)).tasks[0];
     const recovery=(await reopened.api('/api/projects/'+projectId+'/task-recovery')).analysisTasks[0];
     for(const task of [dialogue,recovery]){
      assert.equal(task.controlActions.includes('resume'),false);
      assert.deepEqual([task.status,task.usageStatus],['unknown','unknown']);
     }
    }
    await reopened.api(f.path,{...input,operationId});
    const settled=await waitForTask(reopened.api,f.path,task=>task.id===operationId&&['blocked','completed'].includes(task.status));
    assert.equal(sent-before,0);
    assert.equal(settled.code,'subscription-usage-receipt-unverified');
    assert.equal(settled.usageStatus,'not-dispatched');
   }finally{
    await reopened.close();
   }
  });
 }
 await rm(originalFile);
 await writeFile(journal,JSON.stringify({version:1,accounts:[]}));
 for(const [label,changes] of [
  ['账本无待对账时，畸形排队占位也不能继续原 ID',{response:{...noReturn,usage:{},code:'responses-rate-limit'}}],
  ['账本无待对账时，带校验和结果的排队任务不能继续原 ID',{validation:{status:'valid'},result}],
  ['账本无待对账时，带已选模型的排队任务不能继续原 ID',{model:'test-model'}]
 ]){
  await t.test(label,async()=>{
   await saveOriginal({status:'queued',startedAt:undefined,usageStatus:'not-dispatched',...changes});
   const reopened=await f.start(),before=sent;
   try{
    await reopened.api('/api/projects/'+projectId+'/open',{});
    assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);
    const resume=await reopened.request('/api/projects/'+projectId+'/task-control',{
     stage:'dialogue-analysis',action:'resume',requestId,operationId:'resume-malformed-queued'
    });
    if(resume.ok)await waitForTask(reopened.api,f.path,task=>task.id===requestId&&task.status==='completed');
    assert.equal(sent-before,0);
    assert.equal(resume.status,409);
    assert.equal((await reopened.api(f.path)).tasks[0].controlActions.includes('resume'),false);
   }finally{
    await reopened.close();
   }
  });
 }
});

for(const [label,failRollback,failProjectSave] of [
 ['冷重开继续时本次预留落盘若出现同 ID 原回执，撤销预留且零派发',false,false],
 ['同 ID 原回执冲突且撤销预留写失败时，原结果未知并在重开前后保护用量',true,false],
 ['同 ID 原回执冲突且工程终态保存失败时，冷重开也不能补存该回执',false,true]
])test(label,async t=>{
 let sent=0;
 const requestId='interrupted-before-reservation',unknownSave=Promise.withResolvers();
 const f=await fixture(t,()=>{sent++;return completed();},{projectFileIO:{async writeFile(path,body){
  if(failProjectSave&&JSON.parse(body).projectDialogue?.tasks.some(task=>task.id===requestId&&task.status==='unknown')){
   unknownSave.resolve(true);
   throw Object.assign(new Error('受控工程终态保存失败'),{code:'EIO'});
  }
  return writeFile(path,body);
 }}});
 const projectId=f.project.id,base='/api/projects/'+projectId;
 const {context}=await f.api(f.path),{account}=await f.api('/api/subscription');
 const input={pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'核对每日签到。'};
 const task={id:requestId,kind:'text-analysis',context,input,references:[],accountId:account.id,status:'queued',
  saveStatus:'saved',usageStatus:'not-dispatched',response:{status:'not-started',id:null,rawText:''},validation:{status:'not-run'}};
 const directory=join(f.privateDirectory,'..','projects',projectId);
 const projectFile=join(directory,'project.json'),journal=join(f.privateDirectory,'.subscription','usage.json');
 const returns=join(directory,'generation','project-dialogue');
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const receipt=join(returns,hash(requestId)+'.json');
 const response=failProjectSave?{status:'completed',id:'resp_conflicting',rawText:JSON.stringify(result),usage:{total_tokens:29}}:
  {status:'unknown',id:null,rawText:'',code:'responses-error'};
 const contents=JSON.stringify({requestDigest:hash(JSON.stringify([requestId,input,context,task.kind,task.references])),accountId:account.id,response});
 await f.close();
 const project=JSON.parse(await readFile(projectFile,'utf8'));
 await writeFile(projectFile,JSON.stringify({...project,projectDialogue:{...project.projectDialogue,tasks:[task]}}));
 await mkdir(returns,{recursive:true});

 const reopened=await f.start();
 await reopened.api(base+'/open',{});
 const [before]=(await reopened.api(f.path)).tasks;
 assert.deepEqual([before.status,before.usageStatus,before.controlActions.includes('resume')],['interrupted','not-dispatched',true]);
 const readPending=async()=>JSON.parse(await readFile(journal,'utf8')).accounts[0].pending;
 const realRename=fs.rename;
 let observedReservation=false,rollbackFailed=false;
 const fault=t.mock.method(fs,'rename',async(from,to)=>{
  if(to===journal&&observedReservation&&failRollback&&!rollbackFailed){
   const {accounts}=JSON.parse(await readFile(from,'utf8'));
   if(!accounts[0].pending.some(entry=>entry.requestId===requestId)){
    rollbackFailed=true;
    throw Object.assign(new Error('受控用量账本替换占用'),{code:'EBUSY'});
   }
  }
  await realRename(from,to);
  if(to!==journal||observedReservation)return;
  if(!(await readPending()).some(entry=>entry.requestId===requestId))return;
  await writeFile(receipt,contents);
  observedReservation=true;
 });
 syncBuiltinESMExports();
 try{
  await reopened.api(base+'/task-control',{stage:'dialogue-analysis',requestId,action:'resume',operationId:'resume-before-reservation'});
  if(failProjectSave){
   assert.equal(await Promise.race([unknownSave.promise,delay(15000,false,{ref:false})]),true);
   assert.deepEqual(await readPending(),[]);
   const stored=JSON.parse(await readFile(projectFile,'utf8')).projectDialogue.tasks[0];
   assert.equal(stored.status,'running');
   await reopened.close();
   const cold=await f.start();
   await cold.api(base+'/open',{});
   const recovery=await cold.request(f.path+'/recover',{taskId:requestId});
   assert.equal(recovery.status,409,await recovery.text());
   const [original]=(await cold.api(f.path)).tasks;
   assert.deepEqual([original.status,original.usageStatus,original.canRecover,original.result],['unknown','unknown',undefined,undefined]);
   assert.equal((await cold.api('/api/subscription')).usage.lastReported,null);
   assert.equal(await readFile(receipt,'utf8'),contents);
   assert.equal(sent,0);
   return;
  }
  const settled=await waitForTask(reopened.api,f.path,value=>value.id===requestId&&['blocked','unknown','completed'].includes(value.status));
  assert.equal(observedReservation,true);
  assert.equal(rollbackFailed,failRollback);
  assert.equal(sent,0);
  const subscription=await reopened.api('/api/subscription');
  const gate=failRollback?{ready:false,code:'subscription-usage-receipt-unverified'}:{ready:true,code:null};
  assert.deepEqual({status:settled.status,code:settled.code,usageStatus:settled.usageStatus,analysis:subscription.analysis},
   {status:'unknown',code:'analysis-original-return-unverified',usageStatus:'unknown',analysis:gate});
  assert.equal(settled.controlActions.includes('resume'),false);
  const expectedPending=failRollback?[{projectId,requestId,key:projectId+'/'+requestId,retry:false,priorBlockReceipt:null}]:[];
  assert.deepEqual(await readPending(),expectedPending);
  assert.equal(subscription.usage.lastReported,null);
  assert.equal(await readFile(receipt,'utf8'),contents);
  if(failRollback){
   const assertBlocked=async(editor,operationId)=>{
    await editor.api(f.path,{...input,operationId});
    const next=await waitForTask(editor.api,f.path,value=>value.id===operationId&&['blocked','completed'].includes(value.status));
    assert.equal(next.code,gate.code);
    assert.equal(next.usageStatus,'not-dispatched');
    assert.equal(sent,0);
    assert.deepEqual(await readPending(),expectedPending);
   };
   await assertBlocked(reopened,'after-failed-rollback');
   await reopened.close();
   const cold=await f.start();
   await cold.api(base+'/open',{});
   assert.deepEqual((await cold.api(f.path)).tasks[0],settled);
   assert.deepEqual((await cold.api('/api/subscription')).analysis,gate);
   const checked=await cold.api('/api/subscription/check',{});
   assert.deepEqual(checked.analysis,gate);
   assert.equal(checked.usage.lastReported,null);
   await assertBlocked(cold,'after-failed-rollback-reopen');
   assert.equal(await readFile(receipt,'utf8'),contents);
  }
 }finally{
  fault.mock.restore();
  syncBuiltinESMExports();
 }
});

test('订阅预留落盘期间原证据变化会撤销本次预留并拦截派发',async t=>{
 const calls=[];
 const f=await fixture(t,(_,options)=>{
  calls.push(new Headers(options.headers).get('x-client-request-id'));
  return completed();
 });
 const projectId=f.project.id,requestId='original-before-reservation';
 const {context}=await f.api(f.path),{account}=await f.api('/api/subscription');
 const input={pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'检查签到奖励。'};
 const original={id:requestId,kind:'text-analysis',context,input,references:[],accountId:account.id,status:'running',
  startedAt:'2026-11-18T00:00:00.000Z',saveStatus:'saved',usageStatus:'unknown',
  response:{status:'not-started',id:null,rawText:''},validation:{status:'not-run'}};
 const directory=join(f.privateDirectory,'..','projects',projectId);
 const projectFile=join(directory,'project.json'),journal=join(f.privateDirectory,'.subscription','usage.json');
 const returns=join(directory,'generation','project-dialogue');
 const hash=text=>createHash('sha256').update(text).digest('hex');
 const file=join(returns,hash(requestId)+'.json');
 const originalEntry={projectId,requestId,key:projectId+'/'+requestId,retry:false,priorBlockReceipt:null};
 await f.close();
 const saved=JSON.parse(await readFile(projectFile,'utf8'));
 await writeFile(projectFile,JSON.stringify({...saved,projectDialogue:{...saved.projectDialogue,tasks:[original]}}));
 await writeFile(journal,JSON.stringify({version:1,accounts:[{id:account.id,pending:[originalEntry]}]}));
 await mkdir(returns,{recursive:true});

 const reopened=await f.start();
 await reopened.api('/api/projects/'+projectId+'/open',{});
 const readPending=async()=>JSON.parse(await readFile(journal,'utf8')).accounts[0].pending;
 const realRename=fs.rename;
 let reservation;
 const fault=t.mock.method(fs,'rename',async(from,to)=>{
  await realRename(from,to);
  if(to!==journal||!reservation)return;
  const pending=await readPending();
  if(!pending.some(item=>item.requestId===reservation.operationId))return;
  const {contents}=reservation;
  reservation=null;
  await writeFile(file,contents);
 });
 syncBuiltinESMExports();
 try{
  const sameDigest=hash(JSON.stringify([requestId,input,context,original.kind,original.references]));
  const recognizedReturn=JSON.stringify({requestDigest:sameDigest,response:{status:'unknown',id:'resp_received',
   rawText:'',code:'responses-terminal-unverified',diagnostic:{reason:'missing-terminal',httpStatus:200}}});
  const submit=operationId=>reopened.api(f.path,{...input,operationId});
  for(const [operationId,contents] of [['damaged-after-reservation','{'],['changed-after-reservation',recognizedReturn]]){
   assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);
   reservation={operationId,contents};
   await submit(operationId);
   const blocked=await waitForTask(reopened.api,f.path,task=>task.id===operationId&&['blocked','completed'].includes(task.status));
   assert.equal(reservation,null,'原返回在本次预留落盘期间替换');
   assert.equal(blocked.code,'subscription-usage-receipt-unverified');
   assert.equal(blocked.usageStatus,'not-dispatched');
   assert.deepEqual(await readPending(),[originalEntry]);
   assert.deepEqual(calls,[]);
   await rm(file);
  }
  await submit('stable-after-reservation');
  const next=await waitForTask(reopened.api,f.path,task=>task.status==='completed');
  assert.equal(next.id,'stable-after-reservation');
  assert.deepEqual(calls,[projectId+'-'+next.id]);
  assert.deepEqual(await readPending(),[originalEntry]);
 }finally{
  fault.mock.restore();
  syncBuiltinESMExports();
 }
});

test('派发前目录换成另一模型时，原冻结模型保留为待核对且没有调用',async t=>{
 let release,writing,replaceModel=false;
 const wait=new Promise(resolve=>{release=resolve;}),ready=new Promise(resolve=>{writing=resolve;});
 t.after(()=>release());
 let sent=0;
 const f=await fixture(t,async()=>{sent++;return completed();},{
  subscriptionOptions:{models:()=>[{visibility:'list',slug:replaceModel?'new-model':'test-model',display_name:'受控模型'}]},
  projectFileIO:{async writeFile(path,body){
   if(JSON.parse(body).projectDialogue?.tasks.at(-1)?.status==='running'){writing();await wait;}
   return writeFile(path,body);
  }}
 });
 const page=await openDialogue(t,f.origin,f.project.id);
 page.$('#project-dialogue-input').value='检查每日签到。';
 const submit=page.click('#project-dialogue-submit');
 await ready;
 replaceModel=true;
 const status=await f.api('/api/subscription/check',{});
 assert.equal(status.analysis.ready,true);
 assert.equal(status.models.items[0].id,'new-model');
 release();
 await submit;
 const blocked=await waitForTask(f.api,f.path,task=>task.status==='blocked');
 assert.equal(blocked.code,'subscription-model-unverified');
 assert.equal(blocked.model,'test-model');
 assert.equal(blocked.usageStatus,'not-dispatched');
 assert.equal(sent,0);
});

test('重开保留原先阻塞的分析，只派发明确提交的新任务',async t=>{
 let sent=0;
 const f=await fixture(t,()=>{sent++;return completed();});
 const projectPath='/api/projects/'+f.project.id;
 const {context}=await f.api(f.path),{account}=await f.api('/api/subscription');
 const input={pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'上次计划的签到设计。'};
 const timestamp='2026-11-12T00:00:00.000Z';
 const historical={id:'previously-blocked',kind:'text-analysis',input,context,references:[],accountId:account.id,status:'blocked',
  code:'subscription-plan-only-unverified',message:'上次分析未派发。',usageStatus:'not-dispatched',response:{status:'not-started',id:null,rawText:''},
  validation:{status:'not-run'},createdAt:timestamp,updatedAt:timestamp,endedAt:timestamp,saveStatus:'saved'};
 await f.close();
 const projectFile=join(f.privateDirectory,'..','projects',f.project.id,'project.json');
 const saved=JSON.parse(await readFile(projectFile,'utf8'));
 saved.projectDialogue={...saved.projectDialogue,tasks:[historical]};
 await writeFile(projectFile,JSON.stringify(saved));

 const reopened=await f.start();
 await reopened.api(projectPath+'/open',{});
 const [original]=(await reopened.api(f.path)).tasks;
 assert.equal(original.status,'blocked');
 assert.equal(original.usageStatus,'not-dispatched');
 assert.deepEqual((await reopened.api(f.path,{operationId:historical.id,...input})).task,original);
 assert.equal(sent,0);

 const page=await openDialogue(t,reopened.origin,f.project.id);
 page.$('#project-dialogue-input').value='请提出新的签到设计建议。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(reopened.api,f.path,task=>task.status==='completed');
 assert.notEqual(task.id,original.id);
 assert.deepEqual(task.result,result);
 await reopened.close();
 const savedAgain=await f.start();
 await savedAgain.api(projectPath+'/open',{});
 const tasks=(await savedAgain.api(f.path)).tasks;
 assert.deepEqual(tasks,[original,task]);
 assert.equal(sent,1);
});

test('从当前界面的组件分析进入工程对话，并保存带界面版本的分析结果',async t=>{
 const sent=[];
 const f=await fixture(t,(_,options)=>{sent.push(JSON.parse(options.body));return completed();});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const withSource=await f.api('/api/projects/'+f.project.id+'/references',
  {pageId:f.project.pages[0].id,name:'签到界面原图.png',role:'structure',png:png.toString('base64')});
 const sourceId=withSource.referencePlanning.references.at(-1).id;
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#reference-button');
 assert.equal(page.$('#reference-planning').hidden,false);
 const entry=page.$('#reference-project-dialogue');
 assert.ok(entry,'现有组件分析提供进入工程对话的入口');
 await page.click('#reference-project-dialogue');
 assert.equal(page.$('#project-dialogue').hidden,false);
 page.$('#project-dialogue-input').value='请核对当前签到界面的进度。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,task=>task.status==='completed');
 const state=await f.api(f.path),source=JSON.parse(sent[0].input[1].content);
 assert.equal(source.target.pageId,f.project.pages[0].id);
 assert.equal(source.target.interfaceVersionId,sourceId);
 assert.equal(task.input.expectedInterfaceVersionId,sourceId);
 assert.equal(state.revisions[0].context.interfaceVersionId,sourceId);
 assert.equal(source.target.pageDigest,state.context.pageDigest);
 assert.equal(state.revisions[0].taskId,task.id);
 assert.equal(state.revisions[0].context.interfaceId,state.context.interfaceId);
 assert.equal(state.heads[state.revisions[0].lineageId],state.revisions[0].id);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#reference-planning').hidden,false);
 assert.equal(page.$('#project-dialogue').hidden,true);
 const replaced=await f.api('/api/projects/'+f.project.id+'/references',
  {pageId:f.project.pages[0].id,name:'更新的签到原图.png',role:'structure',png:png.toString('base64')});
 assert.notEqual(replaced.referencePlanning.references.at(-1).id,sourceId);
 const stale=await f.request(f.path,{operationId:'stale-page-version',pageId:state.context.pageId,
  expectedPageDigest:state.context.pageDigest,expectedInterfaceVersionId:sourceId,text:'检查旧版本'});
 assert.equal(stale.status,409);
 assert.equal(sent.length,1);
});

test('核对同工程和主动选入的跨工程资料，实际分析只收到勾选项',async t=>{
 const sent=[];
 const f=await fixture(t,(_,options)=>{sent.push(JSON.parse(options.body));return completed();});
 const base='/api/projects/'+f.project.id;
 const added=await f.api(base+'/pages',{operationId:'reference-page',name:'签到规则',width:360,height:640});
 const related=added.pages.at(-1);
 const before=await f.api(base+'/text',{pageId:related.id,content:'仅同工程参考中存在的规则'});
 const source=await f.api('/api/projects',{name:'风格备份工程',width:400,height:600});
 const sourceBase='/api/projects/'+source.id;
 await f.api(sourceBase+'/text',{content:'主动选入的跨工程内容'});
 await f.api(sourceBase+'/save',{});
 const page=await openDialogue(t,f.origin,f.project.id);
 const local=page.$('#project-dialogue-reference-page-'+related.id);
 assert.ok(local,'可审阅和排除同工程页面');
 local.checked=false;
 local.onchange();
 assert.equal(page.$('#project-dialogue-reference-page-'+source.pages[0].id),null);
 page.$('#project-dialogue-source-project').value=source.id;
 await page.click('#project-dialogue-read-source');
 const external=page.$('#project-dialogue-reference-page-'+source.pages[0].id);
 assert.ok(external,'主动读取指定工程后才显示其资料');
 assert.equal(external.checked,false);
 external.checked=true;
 external.onchange();
 page.$('#project-dialogue-input').value='对照所选资料完善签到页面。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,task=>task.status==='completed');
 const input=JSON.parse(sent[0].input[1].content);
 assert.deepEqual(input.references,task.references);
 assert.deepEqual(input.references.map(item=>[item.projectId,item.id]),[[source.id,source.pages[0].id]]);
 assert.match(JSON.stringify(input.references),/主动选入的跨工程内容/);
 assert.doesNotMatch(JSON.stringify(input),/仅同工程参考中存在的规则|productionAuthorized|originalFile/);
 assert.equal(input.target.pageId,f.project.pages[0].id);
 assert.deepEqual((await f.api(base)).pages,before.pages);
 assert.equal(sent[0].tools,undefined);
 await page.click('#project-dialogue-back');
 await f.close();
 const reopened=await f.start();
 await openDialogue(t,reopened.origin,f.project.id);
 assert.deepEqual((await reopened.api(f.path)).tasks[0].references,task.references);
 assert.equal(sent.length,1);
});

test('人工修订与后续要求保留原任务，迟到结果存为历史版本',async t=>{
 const sent=[];
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 t.after(()=>release());
 const f=await fixture(t,async(_,options)=>{
  sent.push(JSON.parse(options.body));
  if(sent.length===2){
   await pending;
   return completed(JSON.stringify({advice:['迟到的续问建议'],questions:[],productionAuthorized:true}),null);
  }
  return completed();
 });
 const page=await openDialogue(t,f.origin,f.project.id);
 page.$('#project-dialogue-input').value='为签到页提出方案。';
 await page.click('#project-dialogue-submit');
 const initialTask=await waitForTask(f.api,f.path,task=>task.status==='completed');
 await page.poll();
 const initial=(await f.api(f.path)).revisions[0];
 const follow=page.$('#project-dialogue-follow-'+initial.id);
 assert.ok(follow,'当前分析版本可继续提要求');
 await page.click('#project-dialogue-follow-'+initial.id);
 assert.match(page.$('#project-dialogue-source-revision').textContent,/版本 1/);
 page.$('#project-dialogue-input').value='把补签说明放到进度下方。';
 await page.click('#project-dialogue-submit');
 const inFlight=await waitForTask(f.api,f.path,task=>task.id!==initialTask.id&&task.status==='running');

 await page.click('#project-dialogue-edit-'+initial.id);
 page.$('#project-dialogue-edit-advice').value='用户修订：补签说明放在日期下方。';
 page.$('#project-dialogue-edit-questions').value='';
 await page.click('#project-dialogue-save-revision');
 const revised=(await f.api(f.path)).revisions.at(-1);
 assert.equal(revised.parentRevisionId,initial.id);
 assert.equal(revised.taskId,initialTask.id);
 assert.deepEqual(revised.result,{advice:['用户修订：补签说明放在日期下方。'],questions:[]});
 const stale=await f.request(f.path+'/revise',{operationId:'stale-revision',sourceRevisionId:initial.id,result});
 assert.equal(stale.status,409);

 release();
 const late=await waitForTask(f.api,f.path,task=>task.id===inFlight.id&&task.status==='completed');
 assert.deepEqual(late.response.diagnostic,{reason:'missing-media-type',httpStatus:200,mediaType:'missing'});
 assert.deepEqual(late.response.usage,{input_tokens:12,output_tokens:17,total_tokens:29});
 await page.poll();
 const final=await f.api(f.path),historical=final.revisions.find(item=>item.taskId===late.id);
 assert.equal(final.heads[initial.lineageId],revised.id);
 assert.equal(historical.parentRevisionId,initial.id);
 assert.deepEqual(historical.result,{advice:['迟到的续问建议'],questions:[]});
 assert.equal(late.input.sourceRevisionId,initial.id);
 const secondInput=JSON.parse(sent[1].input[1].content);
 assert.equal(secondInput.sourceRevision.id,initial.id);
 assert.equal(secondInput.sourceRevision.requirements,initialTask.input.text);
 assert.deepEqual(secondInput.sourceRevision.result,initial.result);
 assert.doesNotMatch(JSON.stringify(secondInput),/productionAuthorized|approvalId/);
 assert.match(page.$('#project-dialogue-revision-'+historical.id).children[0].textContent,/历史/);
 assert.equal(f.transportCalls(),0);

 await page.click('#project-dialogue-back');
 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 const saved=await reopened.api(f.path);
 assert.deepEqual(saved.revisions,final.revisions);
 assert.deepEqual(saved.heads,final.heads);
 assert.ok(reopenedPage.$('#project-dialogue-follow-'+revised.id));
 assert.equal(sent.length,2);
});

test('参考资料版本变化后提示重新选择，读取权限失败不派发',async t=>{
 const sent=[];
 const f=await fixture(t,(_,options)=>{sent.push(JSON.parse(options.body));return completed();});
 const base='/api/projects/'+f.project.id;
 const p=await f.api(base+'/pages',{operationId:'old-reference',name:'签到说明',width:360,height:640});
 const ref=p.pages.at(-1),selector='#project-dialogue-reference-page-'+ref.id;
 const page=await openDialogue(t,f.origin,f.project.id);
 page.$(selector).checked=true;
 page.$(selector).onchange();
 await f.api(base+'/text',{pageId:ref.id,content:'需要重新确认的说明'});
 page.$('#project-dialogue-input').value='按本轮选择给出签到方案。';
 await page.click('#project-dialogue-submit');
 assert.match(page.$('#project-dialogue-feedback').textContent,/已变化.*重新核对/);
 assert.equal(page.$('#project-dialogue-submit').disabled,true);
 assert.match(page.$(selector).parentElement.children[1].textContent,/重新选择/);
 assert.equal(sent.length,0);
 assert.equal((await f.api(f.path)).tasks.length,0);

 const missingSource='00000000-0000-4000-8000-000000000000';
 const referencesPath=f.path+'/references?sourceProjectId='+missingSource;
 assert.equal((await fetch(f.origin+referencesPath)).status,403);
 const unavailable=await f.request(referencesPath);
 assert.equal(unavailable.status,409);
 assert.match((await unavailable.json()).error,/来源工程不可读取/);
 page.$(selector).checked=false;
 page.$(selector).onchange();
 assert.equal(page.$('#project-dialogue-submit').disabled,false);
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,task=>task.status==='completed');
 assert.deepEqual(task.references,[]);
 assert.deepEqual(JSON.parse(sent[0].input[1].content).references,[]);
});

test('正式风格和当前使用的组件版本可审阅，送入内容保留版本来源与设计依据',async t=>{
 const source=await formalStyleFixture(t);
 const formal=await source.service.finalizeStyle(source.id,source.input);
 const sent=[];
 const f=await fixture(t,(_,options)=>{sent.push(JSON.parse(options.body));return completed();},
  {projectDirectory:source.root,existingProjectId:source.id});
 const page=await openDialogue(t,f.origin,source.id);
 const style=page.$('#project-dialogue-reference-style-'+formal.version.id);
 const component=page.$('#project-dialogue-reference-component-'+source.binding.versionId);
 assert.equal(style?.checked,true);
 assert.equal(component?.checked,true);
 page.$('#project-dialogue-input').value='沿用选中的正式风格和按钮素材。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,task=>task.status==='completed');
 const input=JSON.parse(sent[0].input[1].content);
 assert.deepEqual(input.references,task.references);
 assert.deepEqual(input.references.map(item=>[item.kind,item.id]),[['style',formal.version.id],['component',source.binding.versionId]]);
 assert.deepEqual(input.references[0].content.rules,formal.version.rules);
 assert.equal(input.references[1].content.sha256,f.project.versions.find(version=>version.id===source.binding.versionId).sha256);
 assert.doesNotMatch(JSON.stringify(input),/approvalId|productionAuthorized|\bconfirmation\b|originalFile/);
 assert.equal(f.transportCalls(),0);
});
