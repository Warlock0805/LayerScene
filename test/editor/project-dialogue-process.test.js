import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rename,rmdir,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

const firstText='保持签到层级，核对补签条件与领取反馈。';
const waitingText='依据原设计列出空状态文案。';
const firstResult={advice:['保留签到进度，并在可补签时显示入口。'],questions:[]};
const waitingResult={advice:['空状态显示「暂无补签记录」，并保留返回签到的入口。'],questions:['需要说明补签记录的保留周期吗？']};
const firstUsage={input_tokens:13,output_tokens:20,total_tokens:33};
const waitingUsage={input_tokens:12,output_tokens:17,total_tokens:29};
const firstResponseId='resp_s10_first';
const waitingResponseId='resp_s10_waiting';
const childScript=new URL('../../test-support/project-dialogue-process.js',import.meta.url);

const sha256=text=>createHash('sha256').update(text).digest('hex');

function originalFile(f,task){
 const name=task.dispatchEvidenceId===undefined?task.id:JSON.stringify([task.id,task.dispatchEvidenceId]);
 return join(f.originalReturns,sha256(name)+'.json');
}

function originalRecord(task,response){
 return {requestDigest:sha256(JSON.stringify([task.id,task.input,task.context,task.kind,task.references])),
  dispatchEvidenceId:task.dispatchEvidenceId,response};
}

function event(type,fields){
 return `event: ${type}\ndata: ${JSON.stringify({type,...fields})}\n\n`;
}

function finish(response,id,result,usage){
 const text=JSON.stringify(result);
 response.write(event('response.output_text.delta',{output_index:0,content_index:0,delta:text}));
 response.end(event('response.completed',{response:{id,status:'completed',usage,
  output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]}}));
}

async function openDialogue(t,origin,projectId){
 const page=await openEditorPage({origin,projectId});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 page.$('#project-more').open=true;
 assert.equal(page.$('#project-dialogue-button').disabled,false);
 await page.click('#project-dialogue-button');
 assert.equal(page.$('#project-dialogue').hidden,false);
 assert.match(page.$('#project-dialogue-context').textContent,/页面 1/);
 return page;
}

async function fixture(t,{holdFirstHeaders=false,beforeSecondLimit}={}){
 const root=await mkdtemp(join(tmpdir(),'layerscene-dialogue-process-'));
 const cleanup=[()=>rm(root,{recursive:true,force:true})];
 t.after(async()=>{
  const errors=[];
  for(const dispose of cleanup.reverse()){
   try{await dispose();}catch(error){errors.push(error);}
  }
  if(errors.length)throw new AggregateError(errors,'隔离分析测试资源清理失败');
 });
 const calls=[];
 const firstResponse=Promise.withResolvers();
 const firstClosed=Promise.withResolvers();
 const {origin:upstream,server}=await startTestServer(()=>createServer(async(request,response)=>{
  const chunks=[];
  for await(const chunk of request)chunks.push(chunk);
  calls.push({requestId:request.headers['x-client-request-id'],body:JSON.parse(Buffer.concat(chunks).toString('utf8'))});
  const isFirst=calls.length===1,id=isFirst?firstResponseId:waitingResponseId;
  if(isFirst&&holdFirstHeaders){
   firstResponse.resolve(response);
   return;
  }
  if(beforeSecondLimit&&calls.length===2){
   await beforeSecondLimit();
   response.writeHead(429);
   response.end();
   return;
  }
  response.writeHead(200,{'content-type':'text/event-stream'});
  response.write(event('response.created',{response:{id,status:'in_progress'}}));
  if(isFirst){
   response.once('close',()=>firstClosed.resolve(response.writableEnded));
   firstResponse.resolve(response);
  }
  else finish(response,id,waitingResult,waitingUsage);
 }));
 cleanup.push(()=>new Promise((resolve,reject)=>{
  server.close(error=>error?reject(error):resolve());
  server.closeAllConnections();
 }));

 async function start(){
  const child=fork(childScript,[root,upstream],{execArgv:[],windowsHide:true});
  const exited=once(child,'exit');
  const stop=async()=>{
   if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
   return exited;
  };
  cleanup.push(stop);
  const nextMessage=()=>once(child,'message',{signal:AbortSignal.any([t.signal,AbortSignal.timeout(15000)])});
  const [{origin,pid}]=await Promise.race([
   nextMessage(),exited.then(([code,signal])=>assert.fail(`隔离编辑器在启动前退出（${code}, ${signal}）`))
  ]);
  assert.equal(pid,child.pid);
  assert.notEqual(pid,process.pid);
  const html=await(await fetch(origin)).text();
  const token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  async function request(path,body){
   return fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),signal:t.signal});
  }
  async function api(path,body){
   const response=await request(path,body);
   const result=await response.json();
   assert.ok(response.ok,`${path}：${JSON.stringify(result)}`);
   return result;
  }
  async function authorize(){
   await api('/api/subscription/authorize',{addAccount:true});
   const callback=nextMessage();
   child.send('authorize');
   assert.equal((await callback)[0].status,200);
   const connection=await api('/api/subscription/check',{});
   assert.equal(connection.analysis.ready,true);
   return connection.account.id;
  }
  return {origin,pid,api,request,authorize,stop};
 }

 const first=await start();
 const project=await first.api('/api/projects',{name:'签到恢复样本',width:360,height:640});
 const accountId=await first.authorize();
 const base='/api/projects/'+project.id,path=base+'/project-dialogue';
 return {start,first,project,accountId,base,path,calls,journal:join(root,'private','.subscription','usage.json'),
  projectFile:join(root,'projects',project.id,'project.json'),
  originalReturns:join(root,'projects',project.id,'generation','project-dialogue'),
  firstResponse:firstResponse.promise,firstClosed:firstClosed.promise};
}

async function waitForTasks(f,editor,predicate){
 const deadline=Date.now()+15000;
 let tasks;
 do{
  ({tasks}=await editor.api(f.path));
  if(predicate(tasks))return tasks;
  await delay(30);
 }while(Date.now()<deadline);
 assert.fail('分析未进入预期状态：'+JSON.stringify(tasks.map(({id,status,usageStatus})=>({id,status,usageStatus}))));
}

async function submit(page,text){
 page.$('#project-dialogue-input').value=text;
 assert.equal(page.$('#project-dialogue-submit').disabled,false);
 await page.click('#project-dialogue-submit');
}

async function startOriginal(f,operationId){
 const {context}=await f.first.api(f.path);
 await f.first.api(f.path,{operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:firstText});
 const [active]=await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='running'&&f.calls.length===1);
 return {active,response:await f.firstResponse};
}

async function enterLayerEditor(page){
 assert.equal(page.$('#canvas-edit-toggle').hidden,false);
 await page.click('#canvas-edit-toggle');
 assert.equal(page.$('#project-layer-editor').open,true);
 assert.equal(page.$('#save-button').hidden,false);
 assert.equal(page.$('#save-button').disabled,false);
}

async function save(page){
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
 await enterLayerEditor(page);
 await page.click('#save-button');
 await page.waitFor(()=>page.$('#notice').textContent.includes('工程已保存'),'工程保存完成');
}

async function submitPair(t,f){
 const page=await openDialogue(t,f.first.origin,f.project.id);
 await submit(page,firstText);
 await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='running'&&f.calls.length===1);
 await submit(page,waitingText);
 const [active,waiting]=await waitForTasks(f,f.first,tasks=>tasks[1]?.status==='queued');
 assert.equal(active.usageStatus,'unknown');
 assert.ok(active.startedAt);
 assert.equal(waiting.usageStatus,'not-dispatched');
 assert.equal(waiting.response.status,'not-started');
 assert.deepEqual(waiting.context,active.context);
 assert.equal(waiting.accountId,f.accountId);
 assert.equal(active.accountId,f.accountId);
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].requestId,`${f.project.id}-${active.id}`);
 assert.match(JSON.stringify(f.calls[0].body.input),new RegExp(firstText));
 return {page,active,waiting,response:await f.firstResponse};
}

function assertOriginalTasks(tasks,originals){
 assert.deepEqual(tasks.map(({id,input,context,accountId})=>({id,input,context,accountId})),
  originals.map(({id,input,context,accountId})=>({id,input,context,accountId})));
}

test('原 HTTP 503 用量限制在账本写入失败和冷重开后继续拦截同账号派发',{timeout:60000},async t=>{
 const f=await fixture(t,{holdFirstHeaders:true});
 const {active,response}=await startOriginal(f,'platform-503-original');
 const held=f.journal+'.held';
 await rename(f.journal,held);
 await mkdir(f.journal);
 const code='subscription_sharing_usage_unavailable',gate='subscription-usage-unavailable';
 response.writeHead(503,{'content-type':'application/json'});
 response.end(JSON.stringify({error:{code}}));
 const original=(await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='unknown'))[0];
 assert.equal(original.response.status,'unknown');
 assert.equal(original.response.code,code);
 assert.equal(original.response.diagnostic.httpStatus,503);
 assert.equal(original.usageStatus,'unknown');
 assert.equal(original.saveStatus,'saved');
 assert.deepEqual((await f.first.api('/api/subscription')).analysis,{ready:false,code:gate});
 assert.equal((await f.first.api('/api/subscription')).usage.canTryOnce,false);
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 await rmdir(f.journal);
 await rename(held,f.journal);

 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const cold=await reopened.api('/api/subscription');
 assert.deepEqual(cold.analysis,{ready:false,code:gate});
 assert.equal(cold.usage.canTryOnce,false);
 for(let attempt=0;attempt<2;attempt++){
  const authorizing=await reopened.api('/api/subscription/authorize',{accountId:cold.account.id});
  assert.equal(authorizing.pending,true);
  assert.deepEqual(authorizing.analysis,cold.analysis);
  assert.deepEqual(authorizing.usage,cold.usage);
 }
 const cancelled=await reopened.api('/api/subscription/cancel',{});
 assert.equal(cancelled.pending,false);
 assert.deepEqual(cancelled.analysis,cold.analysis);
 assert.deepEqual(cancelled.usage,cold.usage);
 const other=await reopened.api('/api/projects',{name:'同账号另一工程',width:360,height:640});
 const otherPath='/api/projects/'+other.id+'/project-dialogue';
 const {context}=await reopened.api(otherPath);
 const assertBlocked=async(operationId,extra)=>{
  await reopened.api(otherPath,{operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:firstText,...extra});
  const tasks=await waitForTasks({...f,path:otherPath},reopened,tasks=>tasks.at(-1)?.id===operationId&&['blocked','completed'].includes(tasks.at(-1).status));
  assert.equal(tasks.at(-1).code,gate);
  assert.equal(tasks.at(-1).usageStatus,'not-dispatched');
 };
 await assertBlocked('retry-before-platform-check',{usageRetry:true});
 const checked=await reopened.api('/api/subscription/check',{});
 assert.deepEqual(checked.analysis,{ready:false,code:gate});
 assert.equal(checked.usage.lastReported,null);
 await assertBlocked('new-after-platform-check');
 const restored=(await reopened.api(f.path)).tasks;
 assert.deepEqual(restored,[original]);
 assert.deepEqual(f.calls.map(call=>call.requestId),[f.project.id+'-'+active.id]);
});

for(const [code,gate] of [
 ['responses-error',null],
 ['subscription_sharing_usage_unavailable','subscription-usage-unavailable']
])test(gate?'冷重开后旧版 HTTP 503 明确平台限制仍拦截新分析':
 '冷重开后旧版普通 HTTP 503 回执只允许独立新分析',{timeout:60000},async t=>{
 const f=await fixture(t,{holdFirstHeaders:true});
 const {active,response}=await startOriginal(f,'legacy-503-original');
 const waiting=(await f.first.api(f.path,{...active.input,operationId:'legacy-503-waiting',text:waitingText})).task;
 const control=action=>({stage:'dialogue-analysis',action,requestId:waiting.id,operationId:action+'-legacy-503'});
 await f.first.api(f.base+'/task-control',control('pause'));
 await waitForTasks(f,f.first,tasks=>tasks[1]?.status==='paused');
 const held=f.journal+'.held';
 await rename(f.journal,held);
 await mkdir(f.journal);
 response.writeHead(503,{'content-type':'application/json'});
 response.end(JSON.stringify({error:{code}}));
 await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='unknown'&&tasks[0].saveStatus==='saved');
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 await rmdir(f.journal);
 await rename(held,f.journal);
 // 使用诊断字段引入前的适配器输出填充已保存的任务和原回执。
 const legacy={status:'unknown',id:null,rawText:'',code};
 const snapshot=JSON.parse(await readFile(f.projectFile,'utf8'));
 const legacyTask=snapshot.projectDialogue.tasks[0];
 legacyTask.response=legacy;
 delete legacyTask.dispatchEvidenceId;
 await writeFile(f.projectFile,JSON.stringify(snapshot));
 await writeFile(originalFile(f,legacyTask),JSON.stringify(originalRecord(legacyTask,legacy)));

 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const {analysis,usage}=await reopened.api('/api/subscription');
 assert.deepEqual(analysis,{ready:gate===null,code:gate});
 assert.equal(usage.lastReported,null);
 const {tasks:[original,paused]}=await reopened.api(f.path);
 assert.deepEqual(original.response,legacy);
 assert.equal(original.status,'unknown');
 assert.equal(original.usageStatus,'unknown');
 assert.equal(original.saveStatus,'saved');
 const resume=await reopened.request(f.base+'/task-control',control('resume'));
 assert.equal(resume.status,409);
 assert.match((await resume.json()).error,gate?/暂时无法核对用量/:/原分析用量回执待核对/);
 const submit=operationId=>reopened.api(f.path,{...active.input,operationId});
 assert.deepEqual((await submit(active.id)).task,original);
 const {task:next}=await submit('legacy-503-independent');
 const restored=await waitForTasks(f,reopened,tasks=>['completed','blocked'].includes(tasks[2]?.status));
 assert.equal(restored[2].status,gate?'blocked':'completed',restored[2].code??restored[2].message);
 if(gate){
  assert.equal(restored[2].code,gate);
  assert.equal(restored[2].usageStatus,'not-dispatched');
 }
 assert.deepEqual(restored[0],original);
 assert.equal(paused.status,'paused');
 assert.deepEqual(restored[1],paused);
 assert.deepEqual(f.calls.map(call=>call.requestId),(gate?[active.id]:[active.id,next.id]).map(id=>f.project.id+'-'+id));
});

for(const usage of [undefined,firstUsage])test(
 usage?'已保存成功终态有用量时，冷重开可从工程对账后提交新分析':
  '已保存成功终态缺少用量时，冷重开可越过不可解析的遗留文件提交新分析',{timeout:60000},async t=>{
 const f=await fixture(t);
 const {active,response}=await startOriginal(f,'saved-success-without-usage');
 const waiting=(await f.first.api(f.path,{...active.input,operationId:'waiting-for-recovery',text:waitingText})).task;
 const control=(action)=>({stage:'dialogue-analysis',action,requestId:waiting.id,operationId:action+'-waiting'});
 await f.first.api(f.base+'/task-control',control('pause'));
 await waitForTasks(f,f.first,tasks=>tasks[1]?.status==='paused');
 const held=f.journal+'.held';
 await rename(f.journal,held);
 await mkdir(f.journal);
 finish(response,firstResponseId,firstResult,usage);
 const [original]=await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='completed');
 assert.equal(original.response.id,firstResponseId);
 assert.deepEqual(original.result,firstResult);
 assert.equal(original.usageStatus,usage?'reported':'unknown');
 assert.equal(original.saveStatus,'saved');
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 await rmdir(f.journal);
 await rename(held,f.journal);
 await writeFile(originalFile(f,active),'{');

 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const restored=(await reopened.api(f.path)).tasks;
 assert.deepEqual(restored[0],original);
 assert.equal(restored[1].status,'paused');
 const connection=await reopened.api('/api/subscription');
 assert.equal(connection.usage.lastReported,null);
 assert.deepEqual(connection.analysis,usage?{ready:false,code:'subscription-usage-receipt-unverified'}:{ready:true,code:null});
 const resume=await reopened.request(f.base+'/task-control',control('resume'));
 assert.equal(resume.status,409);
 assert.match((await resume.json()).error,/原分析用量回执待核对/);
 assert.deepEqual((await reopened.api(f.path)).tasks,restored);
 assert.equal(f.calls.length,1);
 if(usage){
  const checked=await reopened.api('/api/subscription/check',{});
  assert.deepEqual(checked.analysis,{ready:true,code:null});
  assert.deepEqual(checked.usage.lastReported.counts,usage);
 }

 await reopened.api(f.path,{...active.input,operationId:'explicit-new-analysis',text:'检查签到页在奖励领完后的提示。'});
 const tasks=await waitForTasks(f,reopened,items=>['completed','blocked'].includes(items[2]?.status));
 const next=tasks[2];
 assert.equal(next.status,'completed',next.code??next.message);
 assert.deepEqual(tasks.slice(0,2),restored);
 assert.deepEqual(next.response.usage,waitingUsage);
 assert.deepEqual(f.calls.map(call=>call.requestId),[active.id,next.id].map(id=>f.project.id+'-'+id));
});

test('冷重开时损坏或不匹配的原返回证据拒绝补存并拦截新派发',{timeout:120000},async t=>{
 const f=await fixture(t);
 const {active}=await startOriginal(f,'unknown-original-with-damaged-evidence');
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 assert.equal(await f.firstClosed,false);
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const {context,tasks:restored}=await reopened.api(f.path);
 assert.deepEqual(restored.map(task=>task.status),['unknown']);
 assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);

 await mkdir(f.originalReturns,{recursive:true});
 const file=originalFile(f,active);
 const completed={status:'completed',id:firstResponseId,rawText:JSON.stringify(firstResult),usage:{}};
 const evidence=[
  ['invalid-original-json','{'],
  ['mismatched-original-digest',JSON.stringify({requestDigest:'0'.repeat(64),response:completed})],
  ['not-started-original',JSON.stringify(originalRecord(active,{status:'not-started',id:null,rawText:''}))],
  ['http-error-without-code',JSON.stringify(originalRecord(active,{status:'unknown',id:null,rawText:'',diagnostic:{reason:'http-error',httpStatus:503}}))],
  ['legacy-http-error-without-code',JSON.stringify(originalRecord(active,{status:'unknown',id:null,rawText:''}))],
  ['legacy-http-error-with-unknown-code',JSON.stringify(originalRecord(active,{status:'unknown',id:null,rawText:'',code:'unknown-code'}))],
  ['legacy-http-error-with-response-id',JSON.stringify(originalRecord(active,{status:'unknown',id:firstResponseId,rawText:'',code:'responses-error'}))],
  ['other-account-original',JSON.stringify({...originalRecord(active,completed),accountId:'another-account'})]
 ];
 for(const [operationId,contents] of evidence){
  await t.test(operationId,async()=>{
   await writeFile(file,contents);
   const recover=await reopened.request(f.path+'/recover',{taskId:active.id});
   assert.equal(recover.status,409);
   const code='subscription-usage-receipt-unverified';
   const {analysis}=await reopened.api('/api/subscription');
   assert.deepEqual(analysis,{ready:false,code});
   await reopened.api(f.path,{operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:firstText});
   const tasks=await waitForTasks(f,reopened,items=>items.at(-1)?.id===operationId&&['blocked','completed'].includes(items.at(-1).status));
   assert.equal(tasks.at(-1).code,code);
   assert.equal(tasks.at(-1).usageStatus,'not-dispatched');
   assertOriginalTasks(tasks.slice(0,1),[active]);
   assert.deepEqual(tasks.slice(0,1),restored);
  });
 }
 assert.deepEqual(f.calls.map(call=>call.requestId),[f.project.id+'-'+active.id]);
});

test('持久任务仍在执行且缺独立回执时，内嵌失败不能让检查清除待核对用量',{timeout:60000},async t=>{
 const f=await fixture(t);
 const {active}=await startOriginal(f,'running-with-embedded-failure');
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 assert.equal(await f.firstClosed,false);
 const snapshot=JSON.parse(await readFile(f.projectFile,'utf8'));
 const response={status:'failed',id:null,rawText:'',code:'responses-error'};
 snapshot.projectDialogue.tasks[0].response=response;
 await writeFile(f.projectFile,JSON.stringify(snapshot));
 await assert.rejects(readFile(originalFile(f,active)),{code:'ENOENT'});
 const before=JSON.parse(await readFile(f.journal,'utf8'));

 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const {context,tasks:[original]}=await reopened.api(f.path);
 assert.equal(original.status,'unknown');
 assert.equal(original.usageStatus,'unknown');
 assert.equal(original.canRecover,undefined);
 assert.equal((await reopened.request(f.path+'/recover',{taskId:active.id})).status,409);
 const analysis={ready:false,code:'subscription-usage-receipt-unverified'};
 assert.deepEqual((await reopened.api('/api/subscription')).analysis,analysis);
 assert.deepEqual((await reopened.api('/api/subscription/check',{})).analysis,analysis);
 assert.deepEqual(JSON.parse(await readFile(f.journal,'utf8')),before);
 await reopened.api(f.path,{operationId:'after-embedded-failure',pageId:context.pageId,expectedPageDigest:context.pageDigest,text:waitingText});
 const tasks=await waitForTasks(f,reopened,items=>['completed','blocked'].includes(items[1]?.status));
 assert.deepEqual(tasks[0],original);
 assert.equal(tasks[1].code,analysis.code);
 assert.equal(tasks[1].usageStatus,'not-dispatched');
 assert.deepEqual(f.calls.map(call=>call.requestId),[f.project.id+'-'+active.id]);
});

for(const failUsageWrite of [false,true])test(failUsageWrite?
 '平台 429 已保存但用量写入失败，冷重开仍显示真实限流并保留旧未知':
 '历史普通未知保留原用量，平台 429 检查后仍可明确发起一次有界新分析',{timeout:90000},async t=>{
 const f=await fixture(t,{async beforeSecondLimit(){
  if(!failUsageWrite)return;
  await rename(f.journal,f.journal+'.held');
  await mkdir(f.journal);
 }});
 const {active}=await startOriginal(f,'historical-unknown');
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 assert.equal(await f.firstClosed,false);

 let reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const [original]=(await reopened.api(f.path)).tasks;
 assert.deepEqual([original.status,original.usageStatus],['unknown','unknown']);
 assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);
 const submit=(operationId,extra)=>reopened.api(f.path,{...active.input,operationId,text:waitingText,...extra});
 await submit('actual-platform-429');
 const [,limited]=await waitForTasks(f,reopened,tasks=>tasks[1]?.status==='limited');
 assert.equal(limited.response.diagnostic.httpStatus,429);
 assert.equal(limited.saveStatus,'saved');

 if(failUsageWrite){
  assert.deepEqual(await reopened.stop(),[null,'SIGKILL']);
  await rmdir(f.journal);
  await rename(f.journal+'.held',f.journal);
  await assert.rejects(readFile(originalFile(f,limited)),{code:'ENOENT'});
  reopened=await f.start();
  await reopened.api(f.base+'/open',{});
  const cold=await reopened.api('/api/subscription');
  assert.deepEqual(cold.analysis,{ready:false,code:'subscription-platform-rate-limit'});
  assert.match(cold.usage.message,/速率限制/);
  assert.equal(cold.usage.canTryOnce,false);
  assert.deepEqual((await reopened.api(f.path)).tasks,[original,limited]);
 }

 const checked=await reopened.api('/api/subscription/check',{});
 assert.deepEqual(checked.analysis,{ready:false,code:'subscription-platform-rate-limit'});
 assert.equal(checked.usage.canTryOnce,true);
 assert.deepEqual((await reopened.api(f.path)).usage,{canTryOnce:true,link:checked.usage.link});
 const file=originalFile(f,active);
 await mkdir(f.originalReturns,{recursive:true});
 await writeFile(file,'{');
 assert.equal((await reopened.api(f.path)).usage,null);
 assert.equal((await reopened.api('/api/subscription')).usage.canTryOnce,false);
 await rm(file);
 assert.deepEqual((await reopened.api(f.path)).usage,{canTryOnce:true,link:checked.usage.link});
 await submit('ordinary-during-429');
 const blocked=(await waitForTasks(f,reopened,tasks=>['limited','completed'].includes(tasks[2]?.status)))[2];
 assert.equal(blocked.code,'subscription-platform-rate-limit');
 assert.equal(blocked.usageStatus,'not-dispatched');
 assert.equal(f.calls.length,2);
 await submit('explicit-after-429',{usageRetry:true});
 const tasks=await waitForTasks(f,reopened,items=>['limited','blocked','completed'].includes(items[3]?.status));
 assert.equal(tasks[3].status,'completed',tasks[3].code);
 assert.deepEqual(tasks.slice(0,2),[original,limited]);
 assert.deepEqual(f.calls.map(call=>call.requestId),[active.id,limited.id,tasks[3].id].map(id=>f.project.id+'-'+id));
 assert.equal((await reopened.api('/api/subscription')).analysis.ready,true);
 assert.deepEqual(JSON.parse(await readFile(f.journal,'utf8')).accounts[0].pending.map(item=>item.requestId),[original.id]);
});

test('工程对话按 Escape 返回后可立即保存，其他窗口的编辑仍需核对',{timeout:60000},async t=>{
 const f=await fixture(t);
 const page=await openDialogue(t,f.first.origin,f.project.id);
 await submit(page,firstText);
 const [active]=await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='running'&&f.calls.length===1);
 const reading=page.delayNextProjectRead();
 await page.key('Escape');
 assert.equal(page.$('#project-dialogue').hidden,true);
 await enterLayerEditor(page);
 const saving=page.click('#save-button');
 await reading.arrived;
 reading.release();
 await saving;
 assert.match(page.$('#notice').textContent,/工程已保存/);

 page.$('#project-more').open=true;
 await page.click('#project-dialogue-button');
 await submit(page,waitingText);
 const tasks=await waitForTasks(f,f.first,tasks=>tasks[1]?.status==='queued');
 const other=await f.first.api(f.base+'/text',{pageId:f.project.pages[0].id,name:'提示',content:'其他窗口输入'});
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#save-button').hidden,false);
 await page.click('#save-button');
 assert.equal(page.$('#project-conflict').open,true);
 assert.match(page.$('#notice').textContent,/工程修订冲突/);
 assert.equal((await f.first.api(f.base)).editorDirty,true);
 await page.click('#project-conflict-review');
 await page.click('#save-button');
 assert.match(page.$('#notice').textContent,/工程已保存/);
 const saved=JSON.parse(await readFile(f.projectFile,'utf8'));
 assert.deepEqual(saved.pages,other.pages);
 assert.equal(saved.projectDialogue.tasks[0].id,active.id);
 assert.deepEqual(saved.projectDialogue,other.projectDialogue);
 assert.deepEqual((await f.first.api(f.path)).tasks,tasks);
 assert.equal(f.calls.length,1);
});

test('在途分析中断后可明确发起新分析，保留原未知用量和同目标等待任务',{timeout:60000},async t=>{
 const f=await fixture(t);
 const {page,active,waiting}=await submitPair(t,f);
 await save(page);
 const saved=await f.first.api(f.base);
 assert.equal(saved.editorDirty,false);
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);
 assert.equal(await f.firstClosed,false,'上游连接随编辑器进程终止，首条未发送终态');
 const restarted=await f.start();
 assert.notEqual(restarted.pid,f.first.pid);
 const reopened=await openDialogue(t,restarted.origin,f.project.id);
 const restored=(await restarted.api(f.path)).tasks;
 assertOriginalTasks(restored,[active,waiting]);
 assert.deepEqual(restored.map(task=>[task.status,task.usageStatus,task.response.status]),[
  ['unknown','unknown','unknown'],['interrupted','not-dispatched','not-started']
 ]);
 assert.equal(restored[0].startedAt,active.startedAt);
 assert.deepEqual((await restarted.api(f.base)).pages,saved.pages);
 const [originalCard,waitingCard]=reopened.$('#project-dialogue-history').children;
 assert.ok(originalCard.children.some(node=>node.textContent.includes('原分析结果未知')));
 assert.ok(originalCard.children.some(node=>node.textContent.includes('此请求的订阅用量待核对')));
 assert.ok(waitingCard.children.some(node=>node.textContent.includes('派发前已中断')));
 assert.equal(reopened.$('#project-dialogue-resume-'+active.id),null);
 assert.equal(f.calls.length,1);

 await reopened.click('#project-dialogue-resume-'+waiting.id);
 assert.match(reopened.$('#project-dialogue-feedback').textContent,/原分析用量回执待核对/);
 assert.deepEqual((await restarted.api(f.path)).tasks.map(task=>task.status),['unknown','interrupted']);
 assert.equal(f.calls.length,1);

 const newText='核对签到页的常见问题。';
 await submit(reopened,newText);
 const tasks=await waitForTasks(f,restarted,tasks=>['completed','blocked','limited','failed'].includes(tasks[2]?.status));
 const dispatched=tasks[2];
 assert.equal(dispatched.status,'completed',dispatched.code??dispatched.message);
 assert.deepEqual(tasks.slice(0,2),restored);
 assert.equal(dispatched.context.pageId,active.context.pageId);
 assert.ok(![active.id,waiting.id].includes(dispatched.id));
 assert.equal(dispatched.accountId,f.accountId);
 assert.deepEqual(dispatched.result,waitingResult);
 assert.deepEqual(dispatched.response.usage,waitingUsage);
 assert.equal(dispatched.saveStatus,'saved');
 const connection=await restarted.api('/api/subscription');
 assert.equal(connection.account.id,f.accountId);
 assert.deepEqual(connection.analysis,{ready:true,code:null});
 assert.deepEqual((await restarted.api('/api/subscription/check',{})).analysis,connection.analysis);
 await reopened.poll();
 assert.ok(reopened.$('#project-dialogue-revision-'+dispatched.revisionId));
 await save(reopened);
 assert.deepEqual(await restarted.stop(),[null,'SIGKILL']);

 const cold=await f.start();
 const fresh=await openDialogue(t,cold.origin,f.project.id);
 assert.deepEqual((await cold.api(f.path)).tasks,tasks);
 await fresh.click('#project-dialogue-resume-'+waiting.id);
 assert.match(fresh.$('#project-dialogue-feedback').textContent,/原分析用量回执待核对/);
 const duplicate=await cold.api(f.path,{operationId:active.id,...active.input});
 assert.equal(duplicate.task.status,'unknown');
 assert.equal(duplicate.task.usageStatus,'unknown');
 assert.deepEqual(f.calls.map(call=>call.requestId),[active.id,dispatched.id].map(id=>f.project.id+'-'+id));
 await fresh.click('#project-dialogue-back');
 assert.equal(fresh.$('#editor').hidden,false);
});

test('原终态与用量已保存时，重开后明确继续同一暂停请求一次并冷重开核对',{timeout:60000},async t=>{
 const f=await fixture(t);
 const {page,active,waiting,response}=await submitPair(t,f);
 await page.click('#project-dialogue-pause-'+waiting.id);
 await waitForTasks(f,f.first,tasks=>tasks[1]?.status==='paused');
 finish(response,firstResponseId,firstResult,firstUsage);
 const [finished]=await waitForTasks(f,f.first,tasks=>tasks[0]?.status==='completed');
 assert.equal(finished.response.id,firstResponseId);
 assert.deepEqual(finished.result,firstResult);
 assert.deepEqual(finished.response.usage,firstUsage);
 assert.equal(f.calls.length,1);
 await save(page);
 assert.deepEqual(await f.first.stop(),[null,'SIGKILL']);

 const restarted=await f.start();
 assert.notEqual(restarted.pid,f.first.pid);
 const reopened=await openDialogue(t,restarted.origin,f.project.id);
 const restored=(await restarted.api(f.path)).tasks;
 assertOriginalTasks(restored,[active,waiting]);
 assert.deepEqual(restored.map(task=>[task.status,task.usageStatus]),[['completed','reported'],['paused','not-dispatched']]);
 assert.equal(restored[1].response.status,'not-started');
 assert.equal(restored[1].startedAt,undefined);
 const ready=await restarted.api('/api/subscription');
 assert.equal(ready.account.id,f.accountId);
 assert.equal(ready.analysis.ready,true);
 assert.deepEqual(ready.usage.lastReported.counts,firstUsage);
 assert.equal(f.calls.length,1);

 await reopened.click('#project-dialogue-resume-'+waiting.id);
 const [original,resumed]=await waitForTasks(f,restarted,tasks=>tasks[1]?.status==='completed');
 assertOriginalTasks([original,resumed],[active,waiting]);
 assert.equal(original.response.id,firstResponseId);
 assert.equal(resumed.response.id,waitingResponseId);
 assert.deepEqual(resumed.result,waitingResult);
 assert.deepEqual(resumed.response.usage,waitingUsage);
 assert.equal(resumed.validation.status,'valid');
 assert.equal(resumed.usageStatus,'reported');
 assert.equal(resumed.saveStatus,'saved');
 assert.equal(resumed.control.action,'resume');
 assert.equal(f.calls.length,2);
 assert.equal(f.calls[1].requestId,`${f.project.id}-${waiting.id}`);
 assert.match(JSON.stringify(f.calls[1].body.input),new RegExp(waitingText));
 await reopened.poll();
 assert.equal(reopened.$('#project-dialogue-resume-'+waiting.id),null);
 const resumedCard=reopened.$('#project-dialogue-revision-'+resumed.revisionId).parentElement;
 assert.ok(resumedCard.children.some(node=>node.textContent.includes('已保存')));
 const control=f.base+'/task-control';
 await restarted.api(control,resumed.control.input);
 const duplicate=await restarted.request(control,{...resumed.control.input,operationId:'repeat-resume'});
 assert.equal(duplicate.status,409);
 await duplicate.text();
 assert.equal(f.calls.length,2);
 await save(reopened);
 assert.deepEqual(await restarted.stop(),[null,'SIGKILL']);

 const cold=await f.start();
 assert.ok(![f.first.pid,restarted.pid].includes(cold.pid));
 const fresh=await openDialogue(t,cold.origin,f.project.id);
 const persisted=await cold.api(f.path);
 assert.deepEqual(persisted.tasks,[original,resumed]);
 assert.equal(persisted.revisions.find(item=>item.taskId===waiting.id).id,resumed.revisionId);
 assert.deepEqual((await cold.api('/api/subscription')).usage.lastReported.counts,waitingUsage);
 assert.deepEqual(fresh.$('#project-dialogue-revision-'+resumed.revisionId).querySelectorAll('li').map(item=>item.textContent),
  [...waitingResult.advice,...waitingResult.questions]);
 assert.equal(f.calls.length,2);
 await fresh.click('#project-dialogue-back');
 assert.equal(fresh.$('#editor').hidden,false);
 t.diagnostic(JSON.stringify({pids:[f.first.pid,restarted.pid,cold.pid],requestIds:[active.id,waiting.id],
  responses:f.calls.length,upstreamRequestIds:f.calls.map(call=>call.requestId),restoredId:resumed.id,upstreamId:waitingResponseId,
  usage:waitingUsage,revisionId:resumed.revisionId}));
});
