import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t,{thirdPage=false}={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-scheduling-')),envelopes=[];
 const create=()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',executionScheduling:true,transport:{async submit(e){envelopes.push(e);return {};}}}});
 let {server,origin}=await startTestServer(create);
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 let token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const restart=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));({server,origin}=await startTestServer(create));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];};
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=(await call('/api/projects',{name:'多界面调度',width:512,height:512})).value,base=`/api/projects/${p.id}`;
 await call(base+'/pages',{operationId:'second',name:'另一个界面',width:512,height:512});
 if(thirdPage)await call(base+'/pages',{operationId:'third',name:'第三个界面',width:512,height:512});
 const project=(await call(base)).value;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const upload=await call(base+'/references',{name:'源图.png',role:'structure',png:png.toString('base64')});assert.equal(upload.status,200,JSON.stringify(upload.value));const uploaded=upload.value;
 const referenceId=uploaded.referencePlanning.references[0].id;
 const binding=(await call('/api/planning-codex/binding')).value;
 const submit=async(index,id)=>{
  const payload={requestId:id,targetThreadId:binding.targetThreadId,text:'分析源图，普通文字独立',context:{projectId:p.id,pageId:project.pages[index].id,referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId}}};
  const response=await call('/api/planning-codex/requests',payload,{'x-layerscene-session':binding.sessionToken});
  await new Promise(r=>setImmediate(r));return {response,envelope:envelopes.find(e=>e.requestId===id),payload};
 };
 const callback=(e,status,result,extra={})=>call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:`Bearer ${e.callback.token}`});
 const execution=(e,operation,executorId,capacity=1)=>callback(e,'running',{operation,executorId,capacity,coordinatorThreadId:e.targetThreadId,evidence:'受控外部执行者已就绪；只验证协议，不是真实宿主并发'});
 const visual=async(index,id)=>{
  let p=(await call(base+'/visual-input',{pageId:project.pages[index].id,width:512,height:512,functions:'标题、奖励图标、领取按钮',visualRequirements:'木质暖色'})).value;
  const input=p.visualDrafts.input;
  p=(await call(base+'/approve-visual',{inputDigest:input.digest,scope:'当前界面视觉稿',maxCalls:1,stopCondition:'取得一份返回即停止',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控测试预算，不调用图片'})).value;
  const b=(await call('/api/visual-codex/binding')).value;
  const response=await call('/api/visual-codex/requests',{requestId:id,targetThreadId:b.targetThreadId,text:'生成当前界面',context:{projectId:project.id,pageId:input.pageId,inputDigest:input.digest,approvalId:p.visualDrafts.approvals.at(-1).id}},{'x-layerscene-session':b.sessionToken});
  await new Promise(r=>setImmediate(r));return {response,envelope:envelopes.find(e=>e.requestId===id)};
 };
 return {call,base,submit,callback,execution,binding,envelopes,visual,restart,get origin(){return origin;},project};
}

test('同一规划聊天的独立界面按实际执行容量排队，许可与开始分开，终态释放容量',async t=>{
 const f=await fixture(t),a=await f.submit(0,'first'),b=await f.submit(1,'second');
 assert.equal(a.response.status,202);assert.equal(b.response.status,202);
 assert.equal(a.envelope.targetThreadId,b.envelope.targetThreadId);
 assert.equal(a.envelope.executionContract.protocol,'planning-execution-v1');
 const first=await f.execution(a.envelope,'execution-claim','worker-first');
 assert.equal(first.value.application.executionGranted,true);
 assert.equal(first.value.status,'queued');assert.equal(first.value.execution.startedAt,undefined);
 const waiting=await f.execution(b.envelope,'execution-claim','worker-second');
 assert.equal(waiting.value.application.executionGranted,false);assert.equal(waiting.value.status,'queued');
 assert.match(waiting.value.execution.queueReason,/容量/);
 const replay=await f.execution(a.envelope,'execution-claim','worker-first');assert.equal(replay.value.application.executionGranted,false);
 const started=await f.execution(a.envelope,'execution-start','worker-first');
 assert.equal(started.value.status,'running');assert.ok(started.value.execution.startedAt);
 const failed=await f.callback(a.envelope,'failed',undefined,{error:'受控任务明确失败，确认执行已结束'});
 assert.ok(failed.value.execution.endedAt);
 const next=await f.execution(b.envelope,'execution-claim','worker-second');assert.equal(next.value.application.executionGranted,true);
 const project=(await f.call(f.base+'/open',{})).value;
 assert.equal(project.referencePlanning.requests.find(r=>r.requestId==='first').execution.executorId,'worker-first');
});

test('不同界面视觉请求独立提交，异阶段共用实际容量，开始和完成证据形成可核对区间',async t=>{
 const f=await fixture(t,{thirdPage:true}),v1=await f.visual(0,'visual-first'),v2=await f.visual(1,'visual-second');
 assert.equal(v1.response.status,202);assert.equal(v2.response.status,202,JSON.stringify(v2.response.value));
 const a=await f.submit(2,'analysis-second');
 const cv=(e,status,result,extra={})=>f.call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:`Bearer ${e.callback.token}`});
 const execute=(e,op)=>cv(e,'running',{operation:op,executorId:'visual-worker',capacity:2,coordinatorThreadId:e.targetThreadId,evidence:'受控外部执行者，仅协议证据'});
 assert.equal((await execute(v1.envelope,'execution-claim')).value.application.executionGranted,true);
 assert.equal((await execute(v1.envelope,'execution-start')).value.status,'running');
 assert.equal((await f.execution(a.envelope,'execution-claim','analysis-worker',2)).value.application.executionGranted,true);
 const analysisStarted=await f.execution(a.envelope,'execution-start','analysis-worker',2);assert.equal(analysisStarted.value.status,'running');
 const unknown=await cv(v1.envelope,'unknown',undefined,{error:'受控未知状态，原执行者仍待核对'});assert.equal(unknown.value.execution.endedAt,undefined);
 const blocked=await cv(v2.envelope,'running',{operation:'execution-claim',executorId:'third-worker',capacity:2,coordinatorThreadId:v2.envelope.targetThreadId,evidence:'受控容量报告'});assert.equal(blocked.value.application.executionGranted,false);
 const queued=(await f.call(f.base+'/visual-request-status?pageId='+v2.envelope.context.pageId+'&requestId='+v2.envelope.requestId)).value.original;
 assert.equal(queued.state,'queued');assert.match(queued.message,/容量已满.*生图尚未开始/);
 const done=await f.callback(a.envelope,'failed',undefined,{error:'受控任务已结束'});assert.ok(done.value.execution.endedAt);
 const project=(await f.call(f.base+'/open',{})).value;
 assert.ok(project.visualDrafts.requests.find(r=>r.requestId==='visual-first').execution.startedAt<=done.value.execution.endedAt);
 assert.equal(project.referencePlanning.requests.find(r=>r.requestId==='analysis-second').context.pageId,a.envelope.context.pageId);
});

test('同类独立执行区间可核对，重复提交与完成幂等，迟到结果归原界面',async t=>{
 const f=await fixture(t),a=await f.submit(0,'parallel-first'),b=await f.submit(1,'parallel-second');
 const early=await f.callback(a.envelope,'completed',{}, {response:'尚未开始',source:{host:'controlled',interface:'test',responseId:'early'}});assert.equal(early.status,409);
 const duplicate=await f.call('/api/planning-codex/requests',a.payload,{'x-layerscene-session':f.binding.sessionToken});assert.equal(duplicate.status,200);assert.equal(f.envelopes.length,2);
 for(const [item,worker] of [[a,'same-worker-a'],[b,'same-worker-b']]){
  const granted=await f.execution(item.envelope,'execution-claim',worker,2);assert.equal(granted.value.application.executionGranted,true);
  assert.equal((await f.execution(item.envelope,'execution-start',worker,2)).value.status,'running');
 }
 const result=e=>({projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板，排除普通文字',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]});
 const completion=e=>f.callback(e,'completed',result(e),{response:'受控完成，仅证明协议',source:{host:'controlled',interface:'test',responseId:e.requestId}});
 const doneB=await completion(b.envelope),doneA=await completion(a.envelope);assert.equal(doneB.status,200);assert.equal(doneA.status,200);
 assert.ok(doneA.value.execution.startedAt<=doneB.value.execution.endedAt);assert.ok(doneB.value.execution.startedAt<=doneA.value.execution.endedAt);
 const repeated=await completion(a.envelope);assert.equal(repeated.status,200);assert.equal(repeated.value.execution.endedAt,doneA.value.execution.endedAt);
 const project=(await f.call(f.base+'/open',{})).value;
 assert.equal(project.referencePlanning.versions.length,2);
 assert.equal(project.referencePlanning.versions.find(d=>d.basis.requestId===a.envelope.requestId)?.basis.pageId,a.envelope.context.pageId);
 assert.equal(project.referencePlanning.versions.find(d=>d.basis.requestId===b.envelope.requestId)?.basis.pageId,b.envelope.context.pageId);
});

test('关闭未知分析等待及冷重开都不将仍未知的实际执行名额释放',async t=>{
 const f=await fixture(t),a=await f.submit(0,'unknown-worker'),b=await f.submit(1,'waiting-worker');
 await f.execution(a.envelope,'execution-claim','unknown-executor');await f.execution(a.envelope,'execution-start','unknown-executor');
 await f.callback(a.envelope,'unknown',undefined,{error:'受控执行结果未知，未核对结束'});
 const close=await f.call(f.base+'/close-analysis',{requestId:a.envelope.requestId,operationId:'close-unknown',confirmed:true});assert.equal(close.status,200);
 assert.equal(close.value.referencePlanning.requests.find(r=>r.requestId===a.envelope.requestId).execution.endedAt,undefined);
 await f.restart();await f.call(f.base+'/open',{});
 const stillBlocked=await f.execution(b.envelope,'execution-claim','waiting-executor');assert.equal(stillBlocked.value.application.executionGranted,false);
 assert.match(stillBlocked.value.execution.queueReason,/容量/);
});

test('宿主没有实际执行者时回写容量限制并保持排队，不伪造开始或完成',async t=>{
 const f=await fixture(t),a=await f.submit(0,'no-worker');
 const waiting=await f.callback(a.envelope,'running',{operation:'execution-wait',coordinatorThreadId:a.envelope.targetThreadId,capacity:0,evidence:'当前宿主不提供临时执行者工具'});
 assert.equal(waiting.status,200);assert.equal(waiting.value.status,'queued');assert.equal(waiting.value.application.executionGranted,false);
 assert.equal(waiting.value.execution.startedAt,undefined);assert.match(waiting.value.execution.queueReason,/当前宿主不提供临时执行者工具/);
});

test('处理其他界面期间进度自动更新，保留未提交文字及画布节点',async t=>{
 const f=await fixture(t);
 await f.call(f.base+'/text',{pageId:f.project.pages[1].id,content:'其他界面的原文字'});await f.call(f.base+'/save',{});
 const a=await f.submit(0,'background-progress');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await $('#page-list').children[1].onclick();await page.idle();await page.click('.instance');
 const node=$('.instance'),field=$('#text-form').elements.content;field.value='尚未提交的编辑';$('#text-form').oninput({target:field});
 await f.execution(a.envelope,'execution-claim','background-worker');await f.execution(a.envelope,'execution-start','background-worker');
 await page.advanceTimers(1500);
 assert.match($('#page-list').children[0].textContent,/制作中/);
 assert.equal($('.instance'),node);assert.equal($('#text-form').elements.content.value,'尚未提交的编辑');
});

test('切换界面等待组件读取时清空旧清单和预算并禁止操作，迟到回包不覆盖当前页',async t=>{
 const f=await fixture(t);
 for(const [index,id,name] of [[0,'panel-a','A页底板'],[1,'panel-b','B页图标']]){
  const a=await f.submit(index,id),e=a.envelope;
  await f.execution(e,'execution-claim','worker-'+id);await f.execution(e,'execution-start','worker-'+id);
  const done=await f.callback(e,'completed',{projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,rows:[{id:'C01',name,description:'完整独立资源，排除普通文字',outputType:'透明PNG',englishName:'panel-'+index}],observations:[{componentId:'C01',sourceReferenceId:e.context.references[0].id,sourceSha256:e.context.references[0].sha256,referenceBBox:[0,0,40,40],includes:name,excludes:'普通文字',evidence:'受控实际观察',observationMethod:'actual-image-review',status:'observed'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]},{response:'受控页面清单',source:{host:'controlled',interface:'test',responseId:id}});
  assert.equal(done.status,200);
 }
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#generation-button');
 assert.match($('#continuous-scope').textContent,/A页底板/);assert.ok($('#continuous-member-budgets').children.length);
 await $('#page-list').children[1].onclick();await page.idle();
 const bGate=page.delayNextResponse({path:`${f.base}/continuous-state/${f.project.pages[1].id}`,method:'GET'}),openingB=page.click('#generation-button');await bGate.arrived;
 assert.equal($('#continuous-member-budgets').children.length,0,'等待B页时不能显示A页预算');
 assert.equal($('#continuous-create').disabled,true);assert.equal($('#planning-result-step').hidden,true);assert.equal($('#planning-production-step').hidden,true);
 bGate.release();await openingB;assert.match($('#continuous-scope').textContent,/B页图标/);assert.doesNotMatch($('#continuous-scope').textContent,/A页底板/);
 await $('#page-list').children[0].onclick();await page.idle();
 const aGate=page.delayNextResponse({path:`${f.base}/continuous-state/${f.project.pages[0].id}`,method:'GET'}),openingA=page.click('#generation-button');await aGate.arrived;
 await $('#page-list').children[1].onclick();await page.idle();await page.click('#generation-button');
 aGate.release();await openingA;
 assert.match($('#continuous-scope').textContent,/B页图标/);assert.doesNotMatch($('#continuous-scope').textContent,/A页底板/);assert.equal($('#continuous-create').disabled,false);
});

test('收到但未通过的分析在界面列表和面板持续显示修订原因，核对不重发任务',async t=>{
 const f=await fixture(t),a=await f.submit(0,'rejected-analysis'),e=a.envelope;
 await f.execution(e,'execution-claim','rejected-worker');await f.execution(e,'execution-start','rejected-worker');
 const returned=await f.callback(e,'completed',{projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板',outputType:'透明PNG',englishName:'reward-panel'}],ordinaryTexts:[{content:'奖励',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]},{response:'受控已返回但内容校验拒绝',source:{host:'controlled',interface:'test',responseId:'rejected-analysis'}});
 assert.equal(returned.status,200);assert.equal(returned.value.status,'completed');assert.equal(returned.value.application.status,'rejected');assert.match(returned.value.application.message,/奖励/);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 assert.match($('#page-list').children[0].textContent,/分析结果未通过/);assert.match($('#page-list').children[0].textContent,/奖励.*排除/);
 await page.click('#reference-button');
 assert.match($('#current-analysis-feedback').querySelector('p').textContent,/分析结果未通过.*奖励.*排除/);
 assert.match($('#planning-status').textContent,/分析结果未通过.*奖励.*排除/);assert.equal($('#continuous-create').disabled,true);
 await page.poll();assert.match($('#planning-status').textContent,/分析结果未通过/);
 assert.equal(f.envelopes.length,1);assert.equal((await f.call(f.base)).value.referencePlanning.versions.length,0);
});

test('未领取的未知请求保持持久排队且不占真实宿主执行容量',async t=>{
 const f=await fixture(t),unclaimed=await f.submit(1,'unclaimed-unknown');await f.callback(unclaimed.envelope,'unknown',undefined,{error:'受控投递结果未知，尚未领取任何执行权'});
 const a=await f.submit(0,'actual-planning');assert.equal((await f.execution(a.envelope,'execution-claim','actual-planning-owner',2)).value.application.executionGranted,true);await f.execution(a.envelope,'execution-start','actual-planning-owner',2);
 const visual=await f.visual(1,'actual-visual'),e=visual.envelope;const granted=await f.call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',result:{operation:'execution-claim',coordinatorThreadId:e.targetThreadId,executorId:'actual-visual-owner',capacity:2,evidence:'受控实际设计执行者就绪'}},{authorization:'Bearer '+e.callback.token});assert.equal(granted.value.application.executionGranted,true);
 const capacity=(await f.call(f.base+'/image-coordination/capacity')).value;assert.equal(capacity.occupied.length,2);assert.equal(capacity.occupied.some(v=>v.id==='unclaimed-unknown'),false);
});
