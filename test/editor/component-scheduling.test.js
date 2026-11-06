import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter, once } from 'node:events';
import { createHash } from 'node:crypto';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createEditorServer } from '../../src/editor/server.js';

const sha=value=>createHash('sha256').update(value).digest('hex');
function withSeries(png,series){
 const body=Buffer.from('tEXtseries\0'+series),chunk=Buffer.alloc(body.length+8);chunk.writeUInt32BE(body.length-4);body.copy(chunk,4);
 let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}chunk.writeUInt32BE((crc^0xffffffff)>>>0,chunk.length-4);
 return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]);
}
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-component-queue-')),service=new ProjectService(root),envelopes=[],deliveries=new EventEmitter();
 const server=createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{name:'受控外部Codex',async submit(envelope){envelopes.push(envelope);if(envelope.context.kind==='component-generation-continue')deliveries.emit(envelope.context.originalRequestId,envelope);return {receipt:'受控消息接收'};}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const binding=(await call('/api/component-codex/binding')).value;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 async function task(requestId,series='same',project=null,targetPageId=null){
  const p=project??await service.create({name:requestId,width:512,height:512}),planning=createReferencePlanning(service);
  const pageId=targetPageId??p.pages[0].id;
  const source=series==='same'?png:withSeries(png,series);
  const uploaded=await planning.upload(p.id,{pageId,name:'源图.png',role:'structure',png:source.toString('base64')}),referenceId=uploaded.referencePlanning.references.at(-1).id;
  const {context}=await planning.hooks.prepareRequest({requestId:`analysis-${requestId}`,text:'受控组件分析',context:{projectId:p.id,pageId,referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId}}});
  await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'界面底板',description:'完整底板，排除领取文字',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
  const draft=planning.state(p.id).draft;
  await planning.approve(p.id,{pageId,digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'本件合格或达到一次调用即停止',actor:'user',purpose:'production'});
  const input={requestId,targetThreadId:binding.targetThreadId,text:'受控制作，不调用真实图片',context:{projectId:p.id,pageId,approvalId:planning.state(p.id).approvals.at(-1).id,componentId:'C01',maxCalls:1}};
  const submitted=await call('/api/component-codex/requests',input,{'x-layerscene-session':binding.sessionToken});assert.equal(submitted.status,202,JSON.stringify(submitted.value));
  await new Promise(r=>setImmediate(r));const envelope=envelopes.find(e=>e.requestId===requestId);let seq=0;
  const callback=(result,status='running',extra={})=>call(`/api/component-codex/callback/${requestId}`,{requestId,targetThreadId:envelope.targetThreadId,status,...(result?{result}:{}),...extra},{authorization:`Bearer ${envelope.callback.token}`});
  const op=(operation,args={})=>callback({taskId:envelope.context.id,operationId:`op-${++seq}`,operation,arguments:args});
  const reference=await op('reference',{box:[0,0,160,96]});assert.equal(reference.status,200,JSON.stringify(reference.value));
  const identity={...reference.value.application.authority,observation:{status:'observed',location:'受控外部观察整块底板',reference_sha256:reference.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(id=>[id,id==='exclusions'?'排除普通文字领取':'受控夹具完整组件结构外观事实'])),effects_kind:'none'};
  const initialized=await op('initialize',{identity,fallback:{background:'black',reason:'受控浅色边缘在黑底清晰'}});assert.equal(initialized.status,200,JSON.stringify(initialized.value));
  const advance=()=>op('advance',{ready:{executor:`worker-${requestId}`,storage_verified:true}});
  const state=async()=>(await call(`/api/projects/${p.id}`)).value.componentGeneration.tasks.find(t=>t.requestId===requestId);
  const save=async work=>{const raw={image_url:`data:image/png;base64,${png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(png),forwarded:true});};
  return {p,input,envelope,op,callback,advance,state,save};
 }
 const waitForContinuation=async requestId=>envelopes.find(e=>e.context.kind==='component-generation-continue'&&e.context.originalRequestId===requestId)??(await once(deliveries,requestId,{signal:AbortSignal.timeout(30000)}))[0];
 return {root,service,envelopes,call,task,binding,waitForContinuation};
}

test('同系列跨工程排队保留原预算，返回保存后自动通知原聊天，直接领取才授予唯一许可',async t=>{
 const f=await fixture(t),a=await f.task('series-first'),b=await f.task('series-waiting');
 const first=await a.advance();assert.equal(first.value.application.dispatchGranted,true);
 const waiting=await b.advance();assert.equal(waiting.status,200,JSON.stringify(waiting.value));
 assert.equal(waiting.value.application.dispatchGranted,false);assert.equal(waiting.value.status,'queued');
 assert.match((await b.state()).scheduling.queueReason,/同系列/);assert.equal((await b.state()).operations.filter(o=>o.operation==='advance').length,0);
 await a.callback(null,'unknown',{error:'受控调用结果未知，保留原名额'});
 assert.equal((await b.advance()).value.application.dispatchGranted,false);
 const saved=await a.save(first.value.application.work);assert.equal(saved.status,200,JSON.stringify(saved.value));
 const continuation=await f.waitForContinuation(b.envelope.requestId);assert.ok(continuation,'容量释放应通知原界面编辑聊天');
 assert.equal(continuation.context.originalRequestId,b.envelope.requestId);assert.equal(continuation.targetThreadId,b.envelope.targetThreadId);assert.equal(continuation.context.approvalId,b.envelope.context.approval.id);
 assert.equal((await b.state()).inFlight,undefined);
 const resumed=await b.advance();assert.equal(resumed.value.application.dispatchGranted,true,JSON.stringify(resumed.value));
 const duplicate=await f.call('/api/component-codex/requests',b.input,{'x-layerscene-session':f.binding.sessionToken});assert.equal(duplicate.status,200);
 assert.equal((await b.state()).operations.filter(o=>o.operation==='advance').length,1);assert.equal((await a.state()).status,'saved_pending_review');
 assert.equal((await b.state()).attempt.toolArguments.referenced_image_paths[0],resumed.value.application.work.frozen_input.reference_path);
});

test('不同系列跨工程共享两个实际在途名额，未知保持占用，保存后独立等待任务继续',async t=>{
 const f=await fixture(t),a=await f.task('capacity-a','a'),b=await f.task('capacity-b','b'),c=await f.task('capacity-c','c');
 const first=await a.advance(),second=await b.advance();
 assert.equal(first.value.application.dispatchGranted,true);assert.equal(second.value.application.dispatchGranted,true);
 const started=await a.op('image-started',{attempt_id:first.value.application.work.attempt_id,executor:'worker-capacity-a',evidence:'受控外部图片工具开始事件，仅用于本地调度协议'});
 assert.equal(started.status,200,JSON.stringify(started.value));assert.equal((await a.state()).scheduling.state,'running');assert.ok((await a.state()).scheduling.startedAt);
 const waiting=await c.advance();assert.equal(waiting.value.application.dispatchGranted,false);assert.match(waiting.value.application.queueReason,/两个/);
 await b.callback(null,'unknown',{error:'受控第二图片调用仍未知，不释放名额'});
 assert.equal((await c.advance()).value.application.dispatchGranted,false);
 await a.save(first.value.application.work);
 const continuation=await f.waitForContinuation('capacity-c');assert.ok(continuation);
 const next=await c.advance();assert.equal(next.value.application.dispatchGranted,true,JSON.stringify(next.value));
 const sa=await a.state(),sb=await b.state(),sc=await c.state();assert.ok(sa.scheduling.endedAt);assert.ok(sa.scheduling.startedAt<=sa.scheduling.endedAt);
 assert.equal(sb.inFlight,true);assert.equal(sc.inFlight,true);assert.notEqual(sc.projectId,sb.projectId);assert.notEqual(sc.series,sb.series);
 assert.equal((await c.op('image-started',{attempt_id:first.value.application.work.attempt_id,executor:'worker-capacity-a',evidence:'错误跨工程回写'})).status,409);
});

test('容量释放重新核对依赖与停止状态，受损或已停止成员不派发，其他已批准成员继续',async t=>{
 const f=await fixture(t),a=await f.task('release-first'),b=await f.task('broken-waiting'),c=await f.task('stopped-waiting'),d=await f.task('valid-waiting');
 const first=await a.advance();await b.advance();await c.advance();await d.advance();
 await writeFile(b.envelope.context.listing,'受控冻结清单损坏');
 await c.callback(null,'failed',{error:'用户明确停止该成员，其他独立批准保持'});
 await a.save(first.value.application.work);
 await f.waitForContinuation('valid-waiting');
 const broken=await b.state(),stopped=await c.state();
 assert.equal(broken.scheduling.state,'blocked');assert.match(broken.scheduling.queueReason,/摘要|清单/);
 assert.equal(stopped.scheduling.state,'stopped');assert.equal(stopped.requestStatus,'failed');
 const continued=f.envelopes.filter(e=>e.context.kind==='component-generation-continue');assert.deepEqual(continued.map(e=>e.context.originalRequestId),['valid-waiting']);
 const next=await d.advance();assert.equal(next.value.application.dispatchGranted,true,JSON.stringify(next.value));
 assert.equal(broken.operations.filter(o=>o.operation==='advance').length,0);assert.equal(stopped.operations.filter(o=>o.operation==='advance').length,0);
});

test('同组件换用另一来源系列仍串行，迟到返回保存原任务并保留新清单',async t=>{
 const f=await fixture(t),a=await f.task('component-old','old'),first=await a.advance(),b=await f.task('component-new','new',a.p);
 const waiting=await b.advance();assert.equal(waiting.value.application.dispatchGranted,false);assert.match(waiting.value.application.queueReason,/同组件/);
 const before=(await f.call(`/api/projects/${a.p.id}`)).value.referencePlanning.draft.digest;
 await a.save(first.value.application.work);
 await f.waitForContinuation('component-new');
 assert.ok(f.envelopes.some(e=>e.context.originalRequestId==='component-new'));
 const next=await b.advance();assert.equal(next.value.application.dispatchGranted,true,JSON.stringify(next.value));
 assert.equal((await f.call(`/api/projects/${a.p.id}`)).value.referencePlanning.draft.digest,before);
 assert.equal((await a.state()).attempt.attempt_id,first.value.application.work.attempt_id);assert.notEqual((await a.state()).series,(await b.state()).series);
});

test('同工程跨界面按各自冻结批准推进，未知排队成员不被自动唤醒或阻断另一独立界面',async t=>{
 const f=await fixture(t),a=await f.task('multi-page-first','source-a');
 const add=async(name,operationId)=>(await f.call(`/api/projects/${a.p.id}/pages`,{name,operationId,width:512,height:512})).value.pages.at(-1);
 const second=await add('第二界面','page-b'),third=await add('第三界面','page-c'),fourth=await add('第四界面','page-d');
 const b=await f.task('multi-page-second','source-b',a.p,second.id),c=await f.task('multi-page-unknown','source-c',a.p,third.id),d=await f.task('multi-page-continue','source-d',a.p,fourth.id);
 const wa=await a.advance(),wb=await b.advance();assert.equal(wa.value.application.dispatchGranted,true);assert.equal(wb.value.application.dispatchGranted,true);
 assert.equal((await c.advance()).value.application.dispatchGranted,false);assert.equal((await d.advance()).value.application.dispatchGranted,false);
 await c.callback(null,'unknown',{error:'受控第三界面执行回执未知，保留原请求'});
 await a.save(wa.value.application.work);await f.waitForContinuation(d.envelope.requestId);
 assert.equal(f.envelopes.some(e=>e.context.kind==='component-generation-continue'&&e.context.originalRequestId===c.envelope.requestId),false);
 assert.equal((await c.state()).requestStatus,'unknown');assert.match((await c.state()).scheduling.queueReason,/未知/);
 assert.equal((await d.advance()).value.application.dispatchGranted,true);
 const summary=(await f.call(`/api/projects/${a.p.id}/check-generation`,{requestId:c.envelope.requestId})).value.tasks,unknown=summary.find(t=>t.requestId===c.envelope.requestId);
 assert.equal(unknown.state,'unknown');assert.equal(unknown.remainingCalls,1);assert.equal(unknown.pageId,third.id);assert.equal(unknown.approvalId,c.envelope.context.approval.id);
 assert.equal((await a.state()).approval.id,a.envelope.context.approval.id);assert.equal((await b.state()).inFlight,true);
});
