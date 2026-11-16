import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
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
 assert.equal(page.$('#project-dialogue-button').disabled,false);
 await page.click('#project-dialogue-button');
 assert.equal(page.$('#project-dialogue').hidden,false);
 assert.match(page.$('#project-dialogue-context').textContent,/页面 1/);
 return page;
}

async function fixture(t){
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
   await api('/api/subscription/authorize',{});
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
 return {start,first,project,accountId,base,path,calls,firstResponse:firstResponse.promise,firstClosed:firstClosed.promise};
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

async function save(page){
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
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

test('终止在途分析的编辑器进程后重开，原结果与用量待核对，同目标等待任务保持未派发',{timeout:60000},async t=>{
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

 const usageGate='subscription-usage-receipt-unverified';
 await reopened.click('#subscription-settings-button');
 assert.equal(reopened.$('#subscription-settings').hidden,false);
 assert.equal(reopened.$('#subscription-check').hidden,false);
 await reopened.click('#subscription-check');
 assert.match(reopened.$('#subscription-feedback').textContent,/已检查当前 ChatGPT 账号的模型目录/);
 assert.match(reopened.$('#subscription-usage').textContent,/原分析用量回执待核对/);
 const unverified=await restarted.api('/api/subscription');
 assert.equal(unverified.account.id,f.accountId);
 assert.deepEqual(unverified.analysis,{ready:false,code:usageGate});
 await reopened.click('#subscription-back');
 assert.equal(reopened.$('#subscription-settings').hidden,true);
 assert.equal(reopened.$('#project-dialogue').hidden,false);
 await reopened.click('#project-dialogue-resume-'+waiting.id);
 assert.match(reopened.$('#project-dialogue-feedback').textContent,/等待同一界面.*较早分析结束/);
 assert.deepEqual((await restarted.api(f.path)).tasks.map(task=>task.status),['unknown','interrupted']);
 assert.equal(f.calls.length,1);
 await reopened.click('#project-dialogue-back');
 assert.equal(reopened.$('#editor').hidden,false);

 await reopened.click('#new-page-button');
 const form=reopened.$('#page-create-form');
 assert.equal(form.hidden,false);
 form.elements.name.value='签到帮助';
 await form.onsubmit({target:form,preventDefault(){}});
 await reopened.waitFor(()=>reopened.$('#notice').textContent.includes('页面已创建并保存'),'新页面创建完成');
 const other=(await restarted.api(f.base)).pages.find(item=>item.name==='签到帮助');
 assert.ok(other&&other.id!==active.context.pageId);
 await reopened.click('#project-dialogue-button');
 assert.match(reopened.$('#project-dialogue-context').textContent,/签到帮助/);
 const otherText='列出签到帮助页的常见问题。';
 await submit(reopened,otherText);
 const blocked=(await waitForTasks(f,restarted,tasks=>tasks[2]?.status==='blocked'))[2];
 assert.equal(blocked.context.pageId,other.id);
 assert.equal(blocked.accountId,f.accountId);
 assert.deepEqual([blocked.code,blocked.usageStatus,blocked.response.status],[usageGate,'not-dispatched','not-started']);
 await reopened.poll();
 const blockedCard=reopened.$('#project-dialogue-history').children.find(card=>card.children.some(node=>node.textContent===otherText));
 assert.ok(blockedCard?.children.some(node=>node.textContent.includes('原分析用量回执待核对')));
 assert.equal(f.calls.length,1);
 await reopened.click('#project-dialogue-back');
 assert.equal(reopened.$('#editor').hidden,false);
 t.diagnostic(JSON.stringify({pids:[f.first.pid,restarted.pid],requestIds:[active.id,waiting.id],responses:f.calls.length,
  states:['unknown/unknown','interrupted/not-dispatched'],usageGate:unverified.analysis.code,
  blocked:{pageId:other.id,requestId:blocked.id,status:blocked.status,usageStatus:blocked.usageStatus}}));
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
