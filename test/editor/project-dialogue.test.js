import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';

const result = {advice:['顶部显示连续签到进度。'],questions:['补签成本是多少？']};

function event(type, properties) {
 return 'event: '+type+'\r\ndata: '+JSON.stringify({type,...properties})+'\r\n\r\n';
}
function completed(output = JSON.stringify(result)) {
 const body=event('response.created',{response:{id:'resp_text',status:'in_progress'}})
  +event('response.output_text.delta',{output_index:0,content_index:0,delta:output})
  +event('response.completed',{response:{id:'resp_text',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:output}]}],usage:{input_tokens:12,output_tokens:17,total_tokens:29}}});
 const bytes=new TextEncoder().encode(body);
 return new Response(new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=13)controller.enqueue(bytes.slice(i,i+13));controller.close();}}),{headers:{'content-type':'text/event-stream'}});
}

async function fixture(t, responses, {subscriptionOptions={},projectFileIO}={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-project-dialogue-'));
 const remote=controlledSubscription({responses,...subscriptionOptions}),servers=new Set();
 let transportCalls=0;
 async function start() {
  const {origin,server}=await startTestServer(()=>createEditorServer({
   service:new ProjectService(join(root,'projects'),{projectFileIO}),codex:{transport:{async submit(){transportCalls++;throw new Error('分析不得唤起桌面聊天');}}},
   subscriptionOptions:{...remote.options,privateDirectory:join(root,'private')}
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
 const first=await start(),project=await first.api('/api/projects',{name:'签到样本',width:360,height:640});
 await first.api('/api/subscription/authorize',{});
 const callback=await remote.callback();
 assert.equal(callback.status,200,await callback.text());
 await first.api('/api/subscription/check',{});
 return {start,...first,project,path:'/api/projects/'+project.id+'/project-dialogue',remote,transportCalls:()=>transportCalls};
}

async function openDialogue(t, origin, projectId) {
 const page=await openEditorPage({origin,projectId});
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

test('在工程对话明确提交一次文字分析，显示建议与待澄清项，返回并保存重开',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const sent=[];
 const f=await fixture(t,async(_,options)=>{sent.push({headers:new Headers(options.headers),body:JSON.parse(options.body)});await pending;return completed();});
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
 assert.match(page.$('#project-dialogue-history').children[0].children[1].textContent,/已保存/);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.equal(page.$('#project-dialogue').hidden,true);
 assert.equal(page.document.activeElement.id,'project-dialogue-button');

 await f.api('/api/projects/'+f.project.id+'/undo',{});
 assert.equal((await f.api(f.path)).tasks[0].id,task.id);
 await f.api('/api/projects/'+f.project.id+'/save',{});
 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 assert.deepEqual((await reopened.api(f.path)).tasks[0],task);
 assert.equal(reopenedPage.$('#project-dialogue-history').children.length,1);
 assert.equal(sent.length,1);
 assert.equal(f.transportCalls(),0);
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
 await secondPage.click('#project-dialogue-back');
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
 await page.click('#project-dialogue-recover-shared-submission');
 assert.equal((await reopened.api(f.path)).tasks[0].status,'completed');
 assert.deepEqual((await reopened.api(f.path,input)).task.result,result);
 await reopened.close();

 const saved=await f.start();
 await openDialogue(t,saved.origin,f.project.id);
 assert.equal((await saved.api(f.path)).tasks[0].saveStatus,'saved');
 assert.equal(sent,1);
 assert.equal(f.transportCalls(),0);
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

test('订阅额度范围无法核实时，工程记录阻塞且没有实际派发',async t=>{
 let sent=0;
 const f=await fixture(t,()=>{sent++;return completed();},{subscriptionOptions:{planOnly:false}});
 const page=await openDialogue(t,f.origin,f.project.id);
 page.$('#project-dialogue-input').value='请提出签到设计建议。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,task=>task.status==='blocked');
 await page.poll();
 assert.equal(task.code,'subscription-plan-only-unverified');
 assert.equal(task.response.status,'not-started');
 assert.equal(task.usageStatus,'not-dispatched');
 assert.match(page.$('#project-dialogue-history').children[0].children[2].textContent,/无法确认.*额外积分/);
 assert.equal(sent,0);
});
