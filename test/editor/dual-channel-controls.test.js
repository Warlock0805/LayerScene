import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {openEditorPage} from '../../test-support/editor-page.js';

function completed() {
 const type='response.completed',response={id:'resp_controls',status:'completed',output:[{type:'message',role:'assistant',content:[
  {type:'output_text',text:JSON.stringify({advice:['优先显示签到状态'],questions:[]})}
 ]}],usage:{input_tokens:12,output_tokens:17,total_tokens:29}};
 return new Response(`event: ${type}\ndata: ${JSON.stringify({type,response})}\n\n`,{headers:{'content-type':'text/event-stream'}});
}

async function fixture(t,responses) {
 const directory=await mkdtemp(join(tmpdir(),'layerscene-dual-channel-'));
 const remote=controlledSubscription({responses}),deliveries=[];
 let running;
 async function start(){
  if(running){running.closeAllConnections();await new Promise(resolve=>running.close(resolve));}
  const {server,origin}=await startTestServer(()=>createEditorServer({service:new ProjectService(join(directory,'projects')),
   codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部边界',async submit(envelope){deliveries.push(envelope);return {};}}},
   subscriptionOptions:{...remote.options,privateDirectory:join(directory,'private')}}));
  running=server;
  const html=await(await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  async function request(path,body,headers={}){return fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'X-LayerScene-Token':token,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});}
  async function api(path,body,headers){const response=await request(path,body,headers);assert.ok(response.ok,await response.clone().text());return response.json();}
  return {api,request,origin};
 }
 t.after(async()=>{
  if(running){running.closeAllConnections();await new Promise(resolve=>running.close(resolve));}
  await rm(directory,{recursive:true,force:true});
 });
 const first=await start(),project=await first.api('/api/projects',{name:'双通道排队',width:360,height:640});
 async function authorize(options){
  await first.api('/api/subscription/authorize',{addAccount:true});
  const callback=await remote.callback(options);
  assert.equal(callback.status,200,await callback.text());
  return first.api('/api/subscription/check',{});
 }
 await authorize();
 const base='/api/projects/'+project.id,path=base+'/project-dialogue';
 async function submit(operationId,pageId=project.pages[0].id){
  const {context}=await first.api(path+'?pageId='+pageId);
  return first.api(path,{operationId,pageId,expectedPageDigest:context.pageDigest,text:operationId});
 }
 return {...first,start,deliveries,project,base,path,submit,authorize};
}

async function eventually(read,predicate,timeout=22000){
 const deadline=Date.now()+timeout;
 let value;
 while(Date.now()<deadline){
  value=await read();
  if(predicate(value))return value;
  await delay(20);
 }
 assert.fail('状态未更新：'+JSON.stringify(value?.tasks?.map(task=>({id:task.id,status:task.status,message:task.message}))??value));
}

test('同一分析目标顺序执行且重复提交只派发一次',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const calls=[];
 const f=await fixture(t,async(_,options)=>{calls.push(JSON.parse(options.body));if(calls.length===1)await pending;return completed();});
 try{
  await f.submit('first-analysis');
  await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='running');
  await Promise.all([f.submit('same-target'),f.submit('same-target')]);
  const {tasks}=await f.api(f.path);
  assert.equal(tasks.length,2);
  assert.equal(tasks[1].status,'queued');
  assert.match(tasks[1].message,/同一界面/);
  assert.equal(calls.length,1);
 }finally{release();}
 const finished=await eventually(()=>f.api(f.path),state=>state.tasks.every(task=>task.status==='completed'));
 assert.equal(calls.length,2);
 assert.ok(finished.tasks[0].endedAt<=finished.tasks[1].startedAt);
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 assert.deepEqual((await reopened.api(f.path)).tasks,finished.tasks);
});

test('冷重开后继续较早分析时，等待较新同页分析的实际执行结束',async t=>{
 const first=Promise.withResolvers(),newer=Promise.withResolvers();
 const calls=[];
 const f=await fixture(t,async(_,options)=>{
  calls.push(new Headers(options.headers).get('x-client-request-id'));
  if(calls.length===1)await first.promise;
  if(calls.length===2)await newer.promise;
  return completed();
 });
 try{
  await f.submit('first');
  await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='running'&&calls.length===1);
  await f.submit('original-waiting');
  const input={stage:'dialogue-analysis',requestId:'original-waiting'};
  await f.api(f.base+'/task-control',{...input,action:'pause',operationId:'pause-original'});
  first.resolve();
  await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='completed');
  await f.api(f.base+'/save',{});
  const reopened=await f.start();
  await reopened.api(f.base+'/open',{});
  const read=()=>reopened.api(f.path);
  const {context,tasks}=await read();
  assert.equal(tasks[1].status,'paused');
  await reopened.api(f.path,{operationId:'newer',pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'新一轮签到建议'});
  await eventually(read,state=>state.tasks[2]?.status==='running'&&calls.length===2);
  const resume={...input,action:'resume',operationId:'resume-original'};
  const denied=await reopened.request(f.base+'/task-control',resume);
  assert.equal(denied.status,409,await denied.clone().text());
  assert.match((await denied.json()).error,/等待同一界面.*分析结束/);
  assert.equal((await read()).tasks[1].status,'paused');
  assert.equal(calls.length,2);
  newer.resolve();
  await eventually(read,state=>state.tasks[2]?.status==='completed');
  await reopened.api(f.base+'/task-control',resume);
  const finished=await eventually(read,state=>state.tasks[1]?.status==='completed');
  assert.ok(finished.tasks[2].endedAt<=finished.tasks[1].startedAt);
  assert.deepEqual(calls.map(id=>id.replace(f.project.id+'-','')),['first','newer','original-waiting']);
 }finally{first.resolve();newer.resolve();}
});

test('任务中心暂停原排队任务，工程对话沿同一记录停止，重开保留决定',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const calls=[];
 const f=await fixture(t,async(_,options)=>{calls.push(JSON.parse(options.body));await pending;return completed();});
 try{
  await f.submit('hold-analysis');
  await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='running');
  await f.submit('queued-analysis');
  await f.submit('continue-analysis');
  const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
  t.after(()=>page.dispose());
  if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
  await page.click('#task-recovery-button');
  assert.match(page.$('#task-recovery-current-summaries').children[0].textContent,/当前界面：页面 1 · 订阅分析 3 项/);
  await page.click('#task-recovery-pause-queued-analysis');
  await page.click('#task-recovery-pause-continue-analysis');
  const afterPause=await f.api(f.path);
  assert.equal(afterPause.tasks[1].status,'paused');
  assert.equal(afterPause.tasks[1].usageStatus,'not-dispatched');
  await page.click('#task-recovery-back');
  await page.click('#project-dialogue-button');
  await page.click('#project-dialogue-stop-queued-analysis');
  assert.equal((await f.api(f.base+'/task-recovery')).analysisTasks[1].status,'stopped');
  assert.equal(calls.length,1);
  release();
  await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='completed');
  assert.equal((await f.api(f.path)).tasks[2].status,'paused');
  await f.submit('behind-paused-analysis');
  const waiting=(await f.api(f.path)).tasks[3];
  assert.equal(waiting.status,'queued');
  assert.match(waiting.message,/等待同一界面.*分析结束/);
  assert.equal(calls.length,1);
  await page.click('#project-dialogue-resume-continue-analysis');
 }finally{release();}
 const finished=await eventually(()=>f.api(f.path),state=>state.tasks[3]?.status==='completed',60000);
 assert.equal(finished.tasks[2].status,'completed');
 assert.ok(finished.tasks[2].endedAt<=finished.tasks[3].startedAt);
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const {tasks}=await reopened.api(f.path);
 assert.equal(tasks[1].status,'stopped');
 assert.equal(tasks[1].usageStatus,'not-dispatched');
 assert.equal(tasks[2].control.state,'active');
 assert.equal(calls.length,3);
});

test('同目标先完成分析，独立界面在原图片调用期间分析，停止后原图与原消耗继续回流',async t=>{
 let releaseSame,releaseOther;
 const same=new Promise(resolve=>{releaseSame=resolve;}),other=new Promise(resolve=>{releaseOther=resolve;});
 const calls=[];
 const f=await fixture(t,async(_,options)=>{
  calls.push(JSON.stringify(JSON.parse(options.body).input));
  if(calls.at(-1).includes('same-page-analysis'))await same;
  if(calls.at(-1).includes('different-page-analysis'))await other;
  return completed();
 });
 const pageId=f.project.pages[0].id;
 try{
  await f.submit('plan');
  await eventually(()=>f.api(f.path),state=>state.revisions.some(revision=>revision.id==='plan'));
  const page=(await f.api(f.base+'/pages',{operationId:'second-page',name:'签到规则',width:360,height:640})).pages.at(-1);
  await f.submit('same-page-analysis');
  await eventually(()=>f.api(f.path),state=>state.tasks.some(task=>task.id==='same-page-analysis'&&task.status==='running'));
  const visual=(await f.api(f.base+'/visual-input',{pageId,width:360,height:640,functions:'每日签到进度',visualRequirements:'蓝灰色纸张'})).visualDrafts;
  const inputDigest=visual.input.digest;
  const {approvals}=(await f.api(f.base+'/approve-visual',{inputDigest,scope:'签到整体视觉稿',maxCalls:1,
   stopCondition:'首份返回或失败即停止核对',actor:'user',purpose:'production',authorizationEvidence:'受控明确批准'})).visualDrafts;
  const {intent}=await f.api(f.path+'/production',{operationId:'original-production',kind:'visual',source:'result-button',revisionId:'plan',pageId});
  const pending=f.base+'/pending-drafts',requestId='original-visual-request';
  await f.api(pending,{productionIntentId:intent.id,role:'planning',operation:{path:'/api/visual-codex/requests',
   input:{requestId,targetThreadId:'00000000-0000-0000-0000-000000000001',text:'制作一份冻结范围内的签到整体视觉稿',context:{projectId:f.project.id,pageId,inputDigest,approvalId:approvals[0].id}}}});
  const review=await f.api(pending+'/'+intent.id+'/review',{confirmed:true});
  const submit=()=>f.api(pending+'/'+intent.id+'/submit',{confirmed:true,revision:review.draft.revision});
  const [one,two]=await Promise.all([submit(),submit()]);
  assert.equal(one.draft.stage,'submitted',JSON.stringify(one));
  assert.equal(two.draft.requestId,one.draft.requestId);
  assert.equal(f.deliveries.length,1);
  const envelope=f.deliveries[0],context=envelope.context;
  const callback=(status,result)=>f.request('/api/visual-codex/callback/'+requestId,{requestId,targetThreadId:envelope.targetThreadId,status,result,
   ...(status==='completed'?{response:'受控原图片返回',source:{host:'controlled',interface:'test',responseId:requestId}}:{}),
   ...(status==='unknown'?{error:'受控原图片终态待核对'}:{})},
   {Authorization:'Bearer '+envelope.callback.token});
  const claim={operation:'claim-dispatch',attemptId:context.attemptId,inputDigest,parameters:context.parameters};
  const waiting=await callback('running',claim);
  assert.equal(waiting.status,409);
  assert.match((await waiting.json()).error,/同一界面/);
  releaseSame();
  await eventually(()=>f.api(f.path),state=>state.tasks.some(task=>task.id==='same-page-analysis'&&task.status==='completed'));
  const first=await callback('running',claim),duplicate=await callback('running',claim);
  assert.equal((await first.json()).application.dispatchGranted,true);
  assert.equal((await duplicate.json()).application.dispatchGranted,false);
  await callback('running',{operation:'image-started',attemptId:context.attemptId,evidence:'受控图片边界已开始'});
  await f.submit('different-page-analysis',page.id);
  await eventually(()=>f.api(f.path),state=>state.tasks.some(task=>task.id==='different-page-analysis'&&task.status==='running'));
  await f.submit('wait-for-original-image');
  const queued=(await f.api(f.path)).tasks.at(-1);
  assert.equal(queued.status,'queued');
  assert.match(queued.message,/原制作任务/);
  const stop=()=>f.api(f.base+'/task-control',{stage:'visual',requestId,action:'stop',operationId:'stop-original-visual'});
  await Promise.all([stop(),stop()]);
  const stopping=(await f.api(f.path)).production[0].tasks[0];
  assert.equal(stopping.state,'stopping');
  assert.equal(stopping.budget.usedCalls,1);
  const unknown=await callback('unknown');
  assert.equal(unknown.status,200,await unknown.clone().text());
  assert.equal((await f.api(f.path)).production[0].tasks[0].state,'unknown');
  assert.equal((await f.api(f.path)).tasks.at(-1).status,'queued');
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const raw=Buffer.from(JSON.stringify({image:'data:image/png;base64,'+png.toString('base64')}));
  await writeFile(context.storage.rawResultPath,raw,{flag:'wx'});
  const returned=await callback('completed',{projectId:f.project.id,pageId,inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,
   rawResultPath:context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}});
  assert.equal(returned.status,200,await returned.clone().text());
  releaseOther();
  await eventually(()=>f.api(f.path),state=>state.tasks.some(task=>task.id==='different-page-analysis'&&task.status==='completed'));
  await eventually(()=>f.api(f.path),state=>state.tasks.at(-1).status==='completed');
  await f.api(f.base+'/save',{});
  const reopened=await f.start();
  await reopened.api(f.base+'/open',{});
  const saved=(await reopened.api(f.path)).production[0].tasks[0];
  assert.equal(saved.control.state,'stopped');
  assert.equal(saved.candidate.sha256,hash(png));
  assert.equal(saved.budget.usedCalls,1);
  assert.equal(saved.budget.remainingCalls,0);
  assert.equal(calls.length,4);
  assert.equal(f.deliveries.length,1);
 }finally{releaseSame();releaseOther();}
});

test('替换原分析方向仅保留原结果历史，副本和新订阅账号不能恢复原暂停请求',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const calls=[];
 const f=await fixture(t,async(_,options)=>{calls.push(JSON.parse(options.body));await pending;return completed();});
 const input=(requestId,action,extra)=>({stage:'dialogue-analysis',requestId,action,operationId:action+'-'+requestId,...extra});
 const control=(requestId,action,extra)=>f.api(f.base+'/task-control',input(requestId,action,extra));
 try{
  await f.submit('original-direction');
  await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='running');
  await f.submit('paused-followup');
  await control('paused-followup','pause');
  await control('original-direction','replace',{requirements:'切换到绿色签到卡'});
  const waiting=await f.api(f.path);
  assert.equal(waiting.tasks[0].status,'stopping');
  assert.equal(waiting.tasks[1].status,'paused');
  assert.equal(calls.length,1);
  release();
  const archived=await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='completed');
  assert.equal(archived.revisions[0].id,'original-direction');
  assert.equal(archived.heads['original-direction'],undefined);
  assert.equal(archived.tasks[0].control.requirements,'切换到绿色签到卡');
  assert.equal(archived.tasks[0].response.usage.total_tokens,29);
  const archive=await f.api(f.base+'/backup',{});
  const {project:copy}=await f.api('/api/project-import',{archive});
  const copyBase='/api/projects/'+copy.id;
  assert.equal((await f.api(copyBase+'/task-recovery')).analysisTasks[1].historical,true);
  assert.equal((await f.request(copyBase+'/task-control',input('paused-followup','stop'))).status,404);
  const other=await f.authorize({clientId:'oaiapp_second',code:'wrong-account'});
  assert.notEqual(other.account.id,waiting.tasks[1].accountId);
  const rejected=await f.request(f.base+'/task-control',input('paused-followup','resume'));
  assert.equal(rejected.status,409);
  assert.match((await rejected.json()).error,/另一订阅授权/);
  await control('paused-followup','stop');
  const preserved=(await f.api(f.base+'/task-recovery')).analysisTasks[1];
  assert.equal(preserved.status,'stopped');
  assert.equal(preserved.usageStatus,'not-dispatched');
  assert.equal(calls.length,1);
 }finally{release();}
});


test('既有视觉稿先排队时，同一界面后提交的分析等待原制作终态',async t=>{
 let sent=0;
 const f=await fixture(t,async()=>{sent++;return completed();});
 const pageId=f.project.pages[0].id;
 const {input}= (await f.api(f.base+'/visual-input',{pageId,width:360,height:640,functions:'签到进度',visualRequirements:'浅蓝纸张'})).visualDrafts;
 const {approvals}=(await f.api(f.base+'/approve-visual',{inputDigest:input.digest,scope:'签到视觉稿',maxCalls:1,stopCondition:'首份返回或失败即止',
  actor:'user',purpose:'production',authorizationEvidence:'受控原批准'})).visualDrafts;
 const requestId='legacy-visual',binding=await f.api('/api/visual-codex/binding');
 await f.api('/api/visual-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控原视觉稿',
  context:{projectId:f.project.id,pageId,inputDigest:input.digest,approvalId:approvals[0].id}},{'x-layerscene-session':binding.sessionToken});
 const original=f.deliveries[0];
 await eventually(()=>f.api(f.base),project=>project.visualDrafts.requests.find(record=>record.requestId===requestId)?.status==='queued');
 await f.submit('analysis-after-legacy-visual');
 const queued=(await f.api(f.path)).tasks[0];
 assert.equal(queued.status,'queued');
 assert.match(queued.message,/原制作任务/);
 assert.equal(sent,0);
 await f.api('/api/visual-codex/callback/'+requestId,{requestId,targetThreadId:original.targetThreadId,status:'failed',error:'受控原终态'},
  {Authorization:'Bearer '+original.callback.token});
 await eventually(()=>f.api(f.path),state=>state.tasks[0]?.status==='completed');
 assert.equal(sent,1);
});


test('沿同一原图分出的独立局部修改可分析，原界面分析仍等待较早制作',async t=>{
 let sent=0;
 const f=await fixture(t,async()=>{sent++;return completed();});
 const pageId=f.project.pages[0].id;
 const input={pageId,width:360,height:640,functions:'签到进度',visualRequirements:'浅蓝纸张'};
 const binding=await f.api('/api/visual-codex/binding');
 async function submitVisual(requestId,requirements){
  const {visualDrafts}=await f.api(f.base+'/visual-input',requirements),inputDigest=visualDrafts.input.digest;
  const {approvals}=(await f.api(f.base+'/approve-visual',{inputDigest,scope:'签到视觉稿',maxCalls:1,stopCondition:'首份返回或失败即止',
   actor:'user',purpose:'production',authorizationEvidence:'受控原批准'})).visualDrafts;
  await f.api('/api/visual-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控原视觉稿',
   context:{projectId:f.project.id,pageId,inputDigest,approvalId:approvals.at(-1).id}},{'x-layerscene-session':binding.sessionToken});
  await eventually(()=>f.api(f.base),project=>project.visualDrafts.requests.find(record=>record.requestId===requestId)?.status==='queued');
  return f.deliveries.find(item=>item.requestId===requestId);
 }
 const original=await submitVisual('source-visual',input),c=original.context;
 const callback=(envelope,status,result)=>f.api('/api/visual-codex/callback/'+envelope.requestId,
  {requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status,result,
   ...(status==='completed'?{response:'受控原图返回',source:{host:'controlled',interface:'test',responseId:envelope.requestId}}:
    status==='failed'?{error:'受控原终态'}:{})},
  {Authorization:'Bearer '+envelope.callback.token});
 await callback(original,'running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const raw=Buffer.from(JSON.stringify({image:'data:image/png;base64,'+png.toString('base64')}));
 await writeFile(c.storage.rawResultPath,raw,{flag:'wx'});
 await callback(original,'completed',{projectId:f.project.id,pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,
  rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}});
 const source=(await f.api(f.base)).visualDrafts.candidates[0];
 const pending=await submitVisual('pending-source-visual',{...input,creationControls:{style:'preserve',layout:'preserve'},
  detailTarget:{kind:'description',description:'加厚按钮边框',sourceCandidateId:source.id}});
 const fork=await f.api(f.base+'/fork-visual-detail',{operationId:'fork-analysis-target',pageId,inputDigest:pending.context.inputDigest});
 assert.ok(fork.project.conversationBindings.interfaces.some(binding=>binding.pageIds.includes(pageId)&&binding.pageIds.includes(fork.pageId)));

 await f.submit('source-page-analysis');
 await f.submit('fork-page-analysis',fork.pageId);
 const state=await eventually(()=>f.api(f.path),value=>value.tasks.some(task=>task.id==='fork-page-analysis'&&task.status==='completed'));
 assert.equal(state.tasks.find(task=>task.id==='source-page-analysis').status,'queued');
 assert.equal(sent,1);
 await callback(pending,'failed');
 await eventually(()=>f.api(f.path),value=>value.tasks.every(task=>task.status==='completed'));
 assert.equal(sent,2);
});
