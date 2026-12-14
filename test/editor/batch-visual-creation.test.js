import test from 'node:test';
import {deflateSync,crc32} from 'node:zlib';
import {assertVisualFinishPrompt,comparisonReview,controlledCanvasReview} from '../../test-support/visual-review.js';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, rename, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createEditorServer } from '../../src/editor/server.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { openEditorPage as openEditorPageWithGuide, openImageImportBatch } from '../../test-support/editor-page.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, bindWorkflowChat, blockedWorkflowCapabilities } from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { startTestServer } from '../../test-support/test-server.js';
import { labeledPng } from '../../test-support/labeled-png.js';

const sha=v=>createHash('sha256').update(v).digest('hex');
async function fixture(t,{timeoutMs=120000,routing=false,codexOptions={},imageCount=2,businessStates={},structure}={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-batch-visual-')),envelopes=[];
 let service;
 const create=()=>{service=new ProjectService(root);return createEditorServer({root,service,bindingOptions:{openClient:async()=>({status:'opened'})},codex:{routing,...(routing?blockedWorkflowCapabilities:{}),threadId:'00000000-0000-0000-0000-000000000001',timeoutMs,executionScheduling:true,transport:{async submit(e){envelopes.push(e);return {};}},...codexOptions}});};
 let {server,origin}=await startTestServer(create);
 const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));while(service.assemblyAdvances?.size||service.candidateLocks.size||service.saving.size)await Promise.all([...service.assemblyAdvances?.values()??[],...service.candidateLocks.values(),...service.saving.values()]);};
 t.after(async()=>{await stop();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 let token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw Object.assign(new Error(result.error),{status:r.status});return result;};
 const project=await call('/api/projects',{name:'批量创作',width:160,height:90}),base=`/api/projects/${project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=[['a',structure??png],['b',labeledPng(png,'b')]];
 for(let i=2;i<imageCount;i++)files.push([`source-${i}`,labeledPng(png,`source-${i}`)]);
 const imported=await call(base+'/image-import-batches',{operationId:'source',sourceKind:'files',entries:files.map(([id,bytes])=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length,businessState:businessStates[id]}))});
 for(const [id,bytes] of files)await call(base+'/image-import-items',{batchId:imported.batch.id,itemId:id,base64:bytes.toString('base64')});
 const batchId=imported.batch.id;
 const settings={functions:'实际查看原图，保留全部功能与普通文字',visualRequirements:'水彩暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'各生成一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回即停止'};
 const restart=async()=>{await stop();({server,origin}=await startTestServer(create));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];await call(base+'/open',{});};
 return {call,base,project,batchId,settings,png,envelopes,origin,root,restart,get service(){return service;}};
}

async function completeAndReviewBatch(f,{review=true,host='controlled',items={},alreadyStarted=false,archiveOnly=false,omitIndependentReview=false}={}){
 const {call,png}=f;
 const callback=(e,status,result)=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,response:'受控外部图片返回，仅验证协议与归属',source:{host,interface:'test',responseId:e.requestId}},{authorization:`Bearer ${e.callback.token}`});
 for(const [i,e]of f.envelopes.entries()){
  const c=e.context;
  if(!alreadyStarted){
   for(const operation of ['execution-claim','execution-start'])await callback(e,'running',{operation,executorId:'batch-worker-'+i,capacity:2,coordinatorThreadId:e.targetThreadId,evidence:'受控外部执行，不调用真实图片'});
   await callback(e,'running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
  }
  const raw=Buffer.from(JSON.stringify({image:png.toString('base64')}));await writeFile(c.storage.rawResultPath,raw);
  await callback(e,'completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(png)},...(archiveOnly?{operation:'archive-visual-return'}:c.canvasReview&&!omitIndependentReview?{canvasReview:controlledCanvasReview(c,sha(png),items)}:{})});
 }
 // 返回归档后，以独立用户步骤对照已知 PNG；生成回调不携带审核。
 if(review){const project=await call(f.base);for(const candidate of project.visualDrafts.candidates)await call(f.base+'/review-visual',comparisonReview(candidate));}
}

test('旧批量结果总览隐藏已删除候选，保留同批其他候选和原请求',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:f.settings});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'direct'});
 const target={batchId,reviewId:review.id};
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控逐图审核确认'});
 await call(base+'/batch-visual/advance',target);
 await completeAndReviewBatch(f,{review:false});
 const state=async()=>(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const [a,b]=await state(),candidate=a.candidates[0];
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
 await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
 assert.ok(ui.$('#batch-visual-preview-candidate-'+candidate.id));
 const path=base+'/pages/'+a.source.pageId+'/image-version-canvas/delete-node';
 const selected={nodeId:candidate.id,versionId:candidate.id};
 const {revision,reason}=await call(path+'?'+new URLSearchParams(selected));
 assert.equal(reason,null);
 await call(path,{...selected,revision});
 await ui.advanceTimers(1600);
 const [hidden,unaffected]=await state();
 assert.equal(hidden.candidates.length,0);
 assert.equal(hidden.requestId,a.requestId);
 assert.equal(hidden.status,a.status);
 assert.ok(!ui.$('#batch-visual-preview-candidate-'+candidate.id));
 assert.equal(unaffected.candidates[0].id,b.candidates[0].id);
 assert.ok(ui.$('#batch-visual-preview-candidate-'+b.candidates[0].id));
 const choice={itemId:a.itemId,candidateId:candidate.id};
 const updated=await call(base+'/visual-input',{...a.input,visualRequirements:'删除后保存的新需求'});
 const newInput=updated.visualDrafts.pageInputs[a.source.pageId];
 await assert.rejects(call(base+'/batch-visual/select',{...target,selections:[choice],confirmed:true,confirmationEvidence:'过期候选确认'}),{status:409});
 await assert.rejects(call(base+'/batch-visual/supplement-review',{...target,...choice}),{status:409});
 assert.deepEqual((await call(base)).visualDrafts.pageInputs[a.source.pageId],newInput);
 await call(base+'/undo',{});
 await ui.advanceTimers(1600);
 assert.equal((await state())[0].candidates[0].id,candidate.id);
 assert.ok(ui.$('#batch-visual-preview-candidate-'+candidate.id));
});

test('删除批量代表界面的失败候选后，任务管理仍记录原审核失败',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:f.settings});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'representative',representativeItemId:'a'});
 const target={batchId,reviewId:review.id};
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控代表图审核确认'});
 await call(base+'/batch-visual/advance',target);
 const check=f.envelopes[0].context.canvasReview.checks.find(item=>item.blocking!==false);
 await completeAndReviewBatch(f,{review:false,items:{[check.id]:{status:'failed',evidence:'代表图遗漏原入口',revisionInstruction:'恢复原入口'}}});
 const [member]=(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const [candidate]=member.candidates;
 const management=async()=>(await call(base+'/batch-visual/management')).reviews.find(item=>item.id===review.id);
 const before=await management();
 assert.equal(before.status,'needs-attention');
 assert.equal(before.counts.failed,1);
 const path=base+'/pages/'+member.source.pageId+'/image-version-canvas/delete-node';
 const selected={nodeId:candidate.id,versionId:candidate.id};
 const {revision,reason}=await call(path+'?'+new URLSearchParams(selected));
 assert.equal(reason,null);
 await call(path,{...selected,revision});
 assert.equal((await call(base+'/batch-visual')).batches[0].reviews[0].members[0].candidates.length,0);
 const after=await management();
 assert.equal(after.status,before.status);
 assert.deepEqual(after.counts,before.counts);
 assert.equal(after.canCancel,before.canCancel);
});

test('独立补审未结束时禁止删候选，重启后仍保护并接收原审核回执',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:f.settings});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'direct'});
 const target={batchId,reviewId:review.id},supplement=base+'/batch-visual/supplement-review';
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控逐图审核确认'});
 await call(base+'/batch-visual/advance',target);
 const originals=[...f.envelopes];
 await completeAndReviewBatch(f,{review:false,omitIndependentReview:true});
 const members=async()=>(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const [a,b]=await members(),[candidate]=a.candidates;
 assert.equal(a.status,'completed');
 assert.equal(candidate.archivedReview,'missing');
 const removal=member=>{
  const {id}=member.candidates[0],path=base+'/pages/'+member.source.pageId+'/image-version-canvas/delete-node';
  const node={nodeId:id,versionId:id};
  return {check:()=>call(path+'?'+new URLSearchParams(node)),remove:revision=>call(path,{...node,revision})};
 };
 const deleting=removal(a),before=await deleting.check();
 assert.equal(before.reason,null);
 const editTarget={...target,itemId:a.itemId,candidateId:candidate.id};
 await call(supplement,editTarget);
 assert.equal(f.envelopes.length,originals.length+1);
 const [request]=f.envelopes.slice(-1);
 assert.match((await deleting.check()).reason??'',/补审/);
 const preview=await call(base+'/preview-resource-batch',{revision:before.revision,kind:'page',mode:'delete',resourceIds:[a.source.pageId]});
 assert.match(preview.blockers.join(''),new RegExp('补审.*'+request.requestId));
 await assert.rejects(deleting.remove(before.revision),error=>error.status===409&&/补审/.test(error.message));
 await f.restart();
 const restarted=await deleting.check();
 assert.match(restarted.reason??'',/补审/);
 await assert.rejects(deleting.remove(restarted.revision),{status:409});
 const original=originals.find(item=>item.context.attemptId===candidate.id);
 const canvasReview=controlledCanvasReview(original.context,candidate.sha256);
 await call('/api/archived-visual-review-codex/callback/'+request.requestId,{requestId:request.requestId,targetThreadId:request.targetThreadId,
  status:'completed',result:{canvasReview},response:'真实协议的受控补审回执',source:{host:'controlled',interface:'test',responseId:request.requestId}},
  {authorization:`Bearer ${request.callback.token}`});
 assert.equal((await members())[0].candidates[0].canvasReview.status,'pass');
 const completed=await deleting.check();
 assert.equal(completed.reason,null);
 await deleting.remove(completed.revision);
 const other=removal(b);
 await other.remove((await other.check()).revision);
 const otherSupplement={...target,itemId:b.itemId,candidateId:b.candidates[0].id};
 await assert.rejects(call(supplement,otherSupplement),{status:409});
 assert.equal(f.envelopes.length,originals.length+1);
 await call(base+'/undo',{});
 await call(supplement,otherSupplement);
 await assert.rejects(call(base+'/redo',{}),error=>error.status===409&&/补审/.test(error.message));
 const previous=f.envelopes.at(-1),callback=(job,event)=>call('/api/archived-visual-review-codex/callback/'+job.requestId,
  {requestId:job.requestId,targetThreadId:job.targetThreadId,...event},{authorization:`Bearer ${job.callback.token}`});
 await callback(previous,{status:'unknown',error:'原补审响应待核对'});
 await call(supplement,otherSupplement);
 const retry=f.envelopes.at(-1);
 assert.equal(retry.requestId,previous.requestId);
 assert.notEqual(retry.callback.token,previous.callback.token);
 await f.restart();
 await assert.rejects(callback(previous,{status:'failed',error:'旧一轮补审迟到的失败'}),{status:403});
 assert.match((await other.check()).reason??'',/补审/);
 const bOriginal=originals.find(item=>item.context.attemptId===b.candidates[0].id);
 await callback(retry,{status:'completed',result:{canvasReview:controlledCanvasReview(bOriginal.context,b.candidates[0].sha256)},
  response:'最新一轮补审完成',source:{host:'controlled',interface:'test',responseId:retry.requestId}});
 assert.equal((await members())[1].candidates[0].canvasReview.status,'pass');
 assert.equal((await other.check()).reason,null);
});

test('独立补审收到回执后保存失败，重试沿用原回执且不重新派发',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:f.settings});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'direct'});
 const target={batchId,reviewId:review.id};
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控补审确认'});
 await call(base+'/batch-visual/advance',target);
 const originals=[...f.envelopes];
 await completeAndReviewBatch(f,{review:false,omitIndependentReview:true});
 const [member]=(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const [candidate]=member.candidates,original=originals.find(item=>item.context.attemptId===candidate.id);
 const supplement=base+'/batch-visual/supplement-review',scope={...target,itemId:member.itemId,candidateId:candidate.id};
 await call(supplement,scope);
 const job=f.envelopes.at(-1),count=f.envelopes.length;
 const failOnce=t.mock.method(f.service,'writeProject',async()=>{
  throw Object.assign(new Error('受控工程写入失败'),{status:503});
 });
 try{
  await assert.rejects(call('/api/archived-visual-review-codex/callback/'+job.requestId,
   {requestId:job.requestId,targetThreadId:job.targetThreadId,status:'completed',
    result:{canvasReview:controlledCanvasReview(original.context,candidate.sha256)},response:'首轮实际回执',
    source:{host:'controlled',interface:'test',responseId:'original-independent-review'}},
   {authorization:`Bearer ${job.callback.token}`}),{status:503});
 }finally{failOnce.mock.restore();}
 await f.restart();
 const check=()=>call(base+'/pages/'+member.source.pageId+'/image-version-canvas/delete-node?'+
  new URLSearchParams({nodeId:candidate.id,versionId:candidate.id}));
 assert.match((await check()).reason??'',/补审/);
 await assert.rejects(call('/api/archived-visual-review-codex/callback/'+job.requestId,
  {requestId:job.requestId,targetThreadId:job.targetThreadId,status:'failed',error:'同一补审的迟到失败通知'},
  {authorization:`Bearer ${job.callback.token}`}),{status:409});
 assert.match((await check()).reason??'',/补审/);
 const receiptPath=join(f.root,'.routed-requests','archived-visual-review',sha(job.requestId)+'.json');
 const legacyRecord=JSON.parse(await readFile(receiptPath,'utf8'));
 legacyRecord.record.status='failed';
 await writeFile(receiptPath,JSON.stringify(legacyRecord));
 await f.restart();
 assert.match((await check()).reason??'',/补审/);
 const resumed=await call(supplement,scope);
 assert.equal(f.envelopes.length,count);
 assert.equal(resumed.status,'completed');
 assert.equal((await call(base)).visualDrafts.candidates.find(item=>item.id===candidate.id).canvasReview.status,'pass');
 assert.equal((await check()).reason,null);

 const [,other]=(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const [second]=other.candidates,secondOriginal=originals.find(item=>item.context.attemptId===second.id);
 await call(supplement,{...target,itemId:other.itemId,candidateId:second.id});
 const latest=f.envelopes.at(-1),latestFile=sha(latest.requestId)+'.json';
 f.service.requestFileIO={async rename(source,destination){
  if(destination.endsWith(latestFile)&&JSON.parse(await readFile(source,'utf8')).record.status==='completed')
   throw Object.assign(new Error('受控终态记录写入失败'),{code:'EIO'});
  return rename(source,destination);
 }};
 const complete=()=>call('/api/archived-visual-review-codex/callback/'+latest.requestId,
  {requestId:latest.requestId,targetThreadId:latest.targetThreadId,status:'completed',
   result:{canvasReview:controlledCanvasReview(secondOriginal.context,second.sha256)},response:'已应用的审核回执',
   source:{host:'controlled',interface:'test',responseId:'same-receipt-after-write-failure'}},
  {authorization:`Bearer ${latest.callback.token}`});
 try{await assert.rejects(complete(),{status:503});}
 finally{delete f.service.requestFileIO;}
 const secondCheck=()=>call(base+'/pages/'+other.source.pageId+'/image-version-canvas/delete-node?'+
  new URLSearchParams({nodeId:second.id,versionId:second.id}));
 assert.match((await secondCheck()).reason??'',/补审/);
 assert.equal((await complete()).status,'completed');
 assert.equal(f.envelopes.length,count+1);
 assert.equal((await secondCheck()).reason,null);
});

test('批量卡片补审原候选，核对回执归属，通过后才进入待选用分页',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:{...f.settings,maxCalls:5}});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'direct'});
 const target={batchId,reviewId:review.id};
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控逐图审核确认'});
 await call(base+'/batch-visual/advance',target);
 const originals=[...f.envelopes];
 await completeAndReviewBatch(f,{archiveOnly:true,review:false});
 // 模拟原生成者只归档图片，结束前没有送回独立审核。
 for(const e of originals)await call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'原审核回执缺失'},{authorization:`Bearer ${e.callback.token}`});
 const state=async ()=>(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const [a,b]=await state(),candidate=a.candidates[0];
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
 await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
 assert.ok(ui.$('#batch-visual-results').children[0].children.some(node=>node.textContent==='图片已保存，独立审核待补'));
 assert.equal(ui.$('#batch-visual-result-tab-available').textContent,'审核通过待选用 0');
 assert.equal(ui.$('#batch-visual-candidate-a').children[1].disabled,true);
 const request={...target,itemId:a.itemId,candidateId:candidate.id};
 await assert.rejects(call(base+'/batch-visual/supplement-review',{...request,candidateId:b.candidates[0].id}),{status:409});
 await ui.click('#batch-visual-supplement-review-'+candidate.id);
 await call(base+'/batch-visual/supplement-review',request);
 assert.equal(f.envelopes.length,3);
 const e=f.envelopes[2],original=originals.find(item=>item.requestId===a.requestId);
 assert.ok(ui.$('#batch-visual-results').children[0].children.some(node=>node.textContent==='图片已保存，正在等待独立审核回执。'));
 assert.equal(e.context.imageCalls,0);
 assert.equal(e.context.candidateId,candidate.id);
 assert.match(e.text,new RegExp(candidate.sha256));
 const callback=(envelope,canvasReview)=>call(`/api/archived-visual-review-codex/callback/${envelope.requestId}`,{requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',result:{canvasReview},response:'受控独立审核',source:{host:'controlled',interface:'test',responseId:envelope.requestId}},{authorization:`Bearer ${envelope.callback.token}`});
 const evidence=controlledCanvasReview(original.context,candidate.sha256);
 await assert.rejects(callback(e,{...evidence,candidateSha256:b.candidates[0].id}),{status:409});
 await callback(e,evidence);
 const [passed,waiting]=await state();
 assert.equal(passed.candidates[0].canvasReview.status,'pass');
 assert.equal(passed.candidates[0].onCanvas,false);
 assert.equal(waiting.candidates[0].canvasReview.status,'uncertain');
 assert.equal(passed.callsUsed,1);
 await ui.advanceTimers(1600);
 await ui.click('#batch-visual-result-tab-available');
 await ui.waitFor(()=>ui.$('#batch-visual-result-tab-available').textContent==='审核通过待选用 1');
 assert.equal(ui.$('#batch-visual-candidate-a').children[1].disabled,false);
 assert.equal(ui.$('#batch-visual-supplement-review-'+candidate.id),null);
 const adopted=await call(base+'/batch-visual/select',{...target,confirmed:true,confirmationEvidence:'受控补审通过后选用',selections:[{itemId:a.itemId,candidateId:candidate.id}]});
 assert.equal(adopted.review.members[0].selection.candidateId,candidate.id);
 await call(base+'/batch-visual/supplement-review',{...target,itemId:b.itemId,candidateId:b.candidates[0].id});
 const bOriginal=originals.find(item=>item.requestId===b.requestId),check=bOriginal.context.canvasReview.checks.find(item=>item.blocking!==false);
 await f.restart();
 await callback(f.envelopes[3],controlledCanvasReview(bOriginal.context,b.candidates[0].sha256,{[check.id]:{status:'failed',evidence:'底部有未保留的入口',revisionInstruction:'恢复底部原入口'}}));
 await f.restart();
 assert.deepEqual((await state()).map(m=>[m.candidates[0].canvasReview.status,m.callsUsed]),[['pass',1],['failed',1]]);
 assert.equal(f.envelopes.length,4);
});

async function quickBatch(f,{itemIds=['a','b'],maxCalls=3,requirements='按暗木风格重绘',advance=false}={}){
 const {call,base,batchId}=f,settings={...f.settings,maxCalls,visualRequirements:requirements};
 await call(base+'/batch-visual/settings',{batchId,settings,itemIds});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds,mode:'direct',canvasOperationId:randomUUID(),canvasSettings:settings});
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控测试确认批量次数'});
 if(advance)await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});
 return review;
}

test('工程对话单次提交非当前页的原批次修图并使用原额度和候选',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 const review=await quickBatch(f,{advance:true});
 const original=[...f.envelopes];
 await completeAndReviewBatch(f,{review:false});
 const project=await call(base),candidate=project.visualDrafts.candidates.find(item=>item.pageId===original[1].context.pageId);
 const page=project.pages.find(item=>item.id===candidate.pageId);
 const ui=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>ui.dispose());
 await ui.click('#project-dialogue-button');
 const command=`修图 ${page.name}：保留布局，只修复背包图标`;
 const input=ui.$('#project-dialogue-input');input.value=command;input.oninput();
 assert.equal(ui.$('#project-dialogue-submit').textContent,'提交修图');
 assert.equal(ui.$('#project-dialogue-analysis-options').hidden,true);
 await ui.click('#project-dialogue-submit');
 assert.match(ui.$('#project-dialogue-repair-status').textContent,/修图已提交/);
 assert.equal(f.envelopes.length,3);
 const [latest]=f.envelopes.slice(-1),c=latest.context;
 assert.equal(c.approvalId,original[1].context.approvalId);
 assert.equal((await call(base+'/project-dialogue/batch-repair?id='+latest.requestId)).reviewId,review.id);
 assert.equal(c.approval.maxCalls,3);
 assert.equal(c.pageId,page.id);
 assert.equal(c.parentCandidateId,candidate.id);
 assert.equal(c.parameters.referenced_image_paths[0],candidate.path);
 assert.match(c.parameters.prompt,/本次修改要求：保留布局，只修复背包图标/);
 assert.match(c.canvasReview.checks.find(item=>item.id==='requirements').requirement,/修复背包图标/);
 const path=base+'/project-dialogue/batch-repair',operationId=latest.requestId.replace(/^chat-repair-/,'');
 const repeat=await call(path,{operationId,text:command});assert.equal(repeat.id,latest.requestId);
 await assert.rejects(call(path,{operationId,text:command+'，加入宝箱'}),/编号已用于其他输入/);
 await assert.rejects(call(path,{operationId:randomUUID(),text:command}),/原请求仍在处理/);
 await assert.rejects(call(path,{operationId:randomUUID(),text:'修图 不存在：去掉背景'}),/找不到界面/);
 assert.equal(f.envelopes.length,3);
 await ui.click('#project-dialogue-repair-batch');
 assert.equal(ui.$('#batch-visual-creation').hidden,false);
});

test('分步批量调整布局逐页保护原图内容，参考串入须通过不了独立审核及选用',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 const project=await call(base+'/references',{name:'风格界面.png',role:'style',png:labeledPng(f.png,'style').toString('base64')});
 const referenceId=project.referencePlanning.references.at(-1).id;
 const settings={...f.settings,visualRequirements:'改成横版，所有文字按参考修改',creationControls:{style:'change',layout:'change',text:'change',layoutRequirements:'横版中间显示设置弹窗'},referenceBindings:[{referenceId,purpose:'style',scope:'整个界面'}]};
 await call(base+'/batch-visual/settings',{batchId,settings});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'direct'});
 const target={batchId,reviewId:review.id};
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控逐图审核确认'});
 await call(base+'/batch-visual/advance',target);
 assert.equal(f.envelopes.length,2);
 const [a,b]=f.envelopes;
 for(const {context:c} of [a,b]){
  assert.match(c.parameters.prompt,/本页原图.*唯一.*功能、文案和状态/);
  assert.match(c.parameters.prompt,/只借鉴配色、材质、边框和字形/);
  assert.doesNotMatch(c.parameters.prompt,/按新题材重做标题/);
  assert.match(c.parameters.prompt,/空、低、中、高、满/);
  assert.equal(c.parameters.referenced_image_paths[0],c.structureReference.path);
  assert.equal(c.canvasReview.checks.find(check=>check.id==='source-content').blocking,true);
  assert.match(c.canvasReview.checks.find(check=>check.id==='source-content').requirement,/低进度变满或次序颠倒/);
 }
 assert.notEqual(a.context.structureReference.sha256,b.context.structureReference.sha256);
 await completeAndReviewBatch({...f,envelopes:[a]},{items:{'source-content':{status:'failed',evidence:'来自风格图的征兵入口重现两次'}}});
 await completeAndReviewBatch({...f,envelopes:[b]});
 const {members}= (await call(base+'/batch-visual')).batches[0].reviews[0];
 for(const [member,status] of [[members[0],'failed'],[members[1],'pass']])assert.equal(member.candidates[0].canvasReview.status,status);
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
 await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
 assert.equal(ui.$('#batch-visual-candidate-a').children[1].disabled,true);
 assert.equal(ui.$('#batch-visual-candidate-b').children[1].disabled,false);
 assert.equal(ui.$('#batch-visual-result-a').disabled,false);
 const select=member=>call(base+'/batch-visual/select',{...target,confirmed:true,confirmationEvidence:'受控候选选择',selections:[{itemId:member.itemId,candidateId:member.candidates[0].id}]});
 await assert.rejects(select(members[0]),{status:409});
 assert.equal((await select(members[1])).review.members[1].selection.candidateId,members[1].candidates[0].id);
});

test('任务记录可管理、打开和修改原批次并返回列表',async t=>{
 const f=await fixture(t),older=await quickBatch(f),newer=await quickBatch(f,{itemIds:['b'],maxCalls:2,requirements:'浅绿铜器'});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#task-recovery-button');
 assert.equal($('#task-recovery').hidden,false);
 assert.ok($('#task-recovery').contains($('#batch-tasks-button')));
 await page.click('#batch-tasks-button');
 assert.equal($('#batch-task-management').hidden,false);
 assert.equal($('#batch-tasks-button').getAttribute('aria-current'),'true');
 assert.equal($('#batch-task-list').children.length,2);
 await page.click('#batch-task-view-'+older.id);
 assert.equal($('#batch-visual-overview-stage').hidden,false);
 assert.deepEqual(Array.from($('#batch-visual-results').children,card=>card.querySelector('h3').textContent),['a.png','b.png']);
 await page.click('#batch-visual-back');
 assert.equal($('#batch-task-management').hidden,false);
 await page.click('#batch-task-edit-'+newer.id);
 assert.equal(f.envelopes.length,0);
 await page.click('#batch-task-confirm-'+newer.id);
 assert.equal($('#batch-visual-settings-stage').hidden,false);
 assert.equal($('#batch-visual-item-a').checked,false);
 assert.equal($('#batch-visual-item-b').checked,true);
 assert.equal($('#batch-visual-quick-budget').value,'2');
 assert.equal($('#batch-visual-quick-requirements').value,'浅绿铜器');
 $('#batch-visual-quick-requirements').value='改为蓝色铜器';$('#batch-visual-quick-requirements').oninput();
 assert.equal(f.envelopes.length,0);
 await page.click('#batch-visual-generate');
 assert.equal(f.envelopes.length,1,$('#batch-visual-status').textContent);
 assert.equal(f.envelopes[0].context.approval.maxCalls,2);
 assert.match(f.envelopes[0].context.parameters.prompt,/改为蓝色铜器/);
 const {reviews}=await f.call(f.base+'/batch-visual/management');
 assert.equal(reviews.length,3);
 assert.equal(reviews.find(r=>r.id===newer.id).status,'cancelled');
 assert.equal(reviews.find(r=>r.id===older.id).status,'ready');
 assert.notEqual(reviews[0].id,newer.id);
 await assert.rejects(f.call(f.base+'/batch-visual/advance',{batchId:f.batchId,reviewId:newer.id}),{status:409,message:'批量任务已取消。'});
});

for(const passes of [true,false])test(`取消批次撤销尚未领取的生图许可，迟到返回${passes?'通过审核也保留为候选':'有阻断项也不再修订'}`,async t=>{
 const f=await fixture(t),r=await quickBatch(f,{advance:true}),[first,queued]=f.envelopes;
 const callback=(e,status,result)=>f.call(`/api/visual-codex/callback/${e.requestId}`,
  {requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,response:'受控回执',source:{host:'controlled',interface:'test',responseId:e.requestId}},
  {authorization:`Bearer ${e.callback.token}`});
 const worker=(e,operation)=>callback(e,'running',{operation,executorId:'batch-worker-'+e.requestId,coordinatorThreadId:e.targetThreadId,
  capacity:2,evidence:'受控执行'});
 const claim=e=>callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 await worker(first,'execution-claim');await worker(first,'execution-start');await claim(first);
 await worker(queued,'execution-claim');await worker(queued,'execution-start');
 await f.call(f.base+'/batch-visual/cancel',{batchId:f.batchId,reviewId:r.id,confirmed:true});
 await f.call(f.base+'/batch-visual/cancel',{batchId:f.batchId,reviewId:r.id,confirmed:true});
 const {tasks}=await f.call(f.base+'/task-recovery');
 assert.equal(tasks.find(task=>task.requestId===queued.requestId).state,'stopped');
 await assert.rejects(claim(queued),error=>error.status===409&&/批量任务已取消/.test(error.message));
 await completeAndReviewBatch({...f,envelopes:[first]},{review:false,alreadyStarted:true,
  items:passes?{}:{requirements:{status:'failed',evidence:'领取入口缺失',revisionInstruction:'恢复领取入口'}}});
 const after=await f.call(f.base);
 assert.equal(after.visualDrafts.candidates.length,1);
 assert.equal(after.visualDrafts.candidates[0].canvasPlacement,undefined);
 assert.equal(after.visualDrafts.attempts.filter(a=>a.dispatchedAt).length,1);
 assert.equal(f.envelopes.length,2);
 await f.restart();
 const {reviews}=await f.call(f.base+'/batch-visual/management');
 assert.equal(reviews[0].status,'cancelled');
 assert.equal(reviews[0].callsUsed,1);
 assert.equal(reviews[0].counts.results,1);
 assert.equal(reviews[0].counts.active,0);
});

async function useStepped(page){
 const enter=page.$('#batch-visual-enter-stepped');
 if(!enter.hidden)await page.click('#batch-visual-enter-stepped');
}

test('界面设计批量按现有界面选择，可混选单张原图和批量导入的界面',async t=>{
 const f=await fixture(t),firstId=f.project.pages[0].id;
 const manual=await f.call(f.base+'/references',{pageId:firstId,name:'手动导入.png',role:'structure',canvasAction:'append',png:f.png.toString('base64')});
 const before=await f.call(f.base+'/pages',{operationId:'blank-page',name:'空白界面',width:160,height:90});
 const blank=before.pages.at(-1),a=before.pages.find(page=>page.name==='a'),b=before.pages.find(page=>page.name==='b');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');
 $('#visual-requirements').value='单张保留的草稿';
 $('#visual-range').value='batch';await $('#visual-range').onchange();
 assert.equal($('#batch-visual-creation').hidden,false);
 assert.equal($('#visual-drafts').hidden,true);
 assert.equal($('#batch-visual-range').value,'batch');
 assert.equal($('#batch-visual-settings-stage').hidden,false);
 const order=Array.from($('#batch-visual-settings-stage').children).map(node=>node.id);
 assert.ok(order.indexOf('batch-visual-items')<order.indexOf('batch-visual-requirements'));
 assert.equal($('#batch-visual-requirements').querySelector('h3').textContent,'图片与创作要求');
 assert.equal($(`#batch-visual-item-${blank.id}`).disabled,true);
 assert.equal($(`#batch-visual-item-${firstId}`).checked,true);
 const exclude=$(`#batch-visual-item-${a.id}`);exclude.checked=false;await exclude.onchange();
 $('#batch-visual-quick-requirements').value='批量改用浅色木纹';$('#batch-visual-quick-requirements').oninput();
 $('#batch-visual-range').value='single';await $('#batch-visual-range').onchange();
 assert.equal($('#visual-drafts').hidden,false);
 assert.equal($('#batch-visual-creation').hidden,true);
 assert.equal($('#visual-requirements').value,'单张保留的草稿');
 $('#visual-range').value='batch';await $('#visual-range').onchange();
 assert.equal($(`#batch-visual-item-${a.id}`).checked,false);
 assert.equal($('#batch-visual-quick-requirements').value,'批量改用浅色木纹');
 assert.equal($('#batch-visual-generate').textContent,'生图 · 2 张');
 await page.click('#batch-visual-generate');
 const state=await f.call(f.base+'/batch-visual'),review=state.batches.find(batch=>batch.batchId==='current-pages').reviews.at(-1);
 assert.deepEqual(review.members.map(member=>member.source.pageId),[firstId,b.id]);
 assert.deepEqual(review.members.map(member=>member.name),['手动导入','b']);
 assert.equal(review.members[0].input.structureReferenceId,manual.referenceId);
 assert.ok(review.members.every(member=>member.input.visualRequirements==='批量改用浅色木纹'));
 assert.equal(review.members[0].input.height,before.pages[0].height);
 assert.equal(review.totalMaxCalls,10);
 assert.equal(review.members.every(member=>member.submittedAt),true,$('#batch-visual-status').textContent);
});

test('直接与分步批量共用创作要求且各自只显示自己的提交入口',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 const shown=node=>{for(;node;node=node.parentElement)if(node.hidden)return false;return true;};
 await openImageImportBatch(page,f.batchId);await page.click('#batch-import-generate-'+f.batchId);
 assert.equal(shown($('#batch-visual-generate')),true);
 assert.equal(shown($('#batch-visual-review')),false);
 $('#batch-visual-quick-method').value='change';await $('#batch-visual-quick-method').onchange();
 $('#batch-visual-quick-requirements').value='改用深蓝木刻风格';$('#batch-visual-quick-requirements').oninput();
 await page.click('#batch-visual-enter-stepped');
 assert.equal(shown($('#batch-visual-generate')),false);
 assert.equal(shown($('#batch-visual-review')),true);
 await page.click('#batch-visual-edit-shared');
 assert.equal($('#visual-layout-control').value,'change');
 assert.equal($('#visual-requirements').value,'改用深蓝木刻风格');
 $('#visual-layout-control').value='preserve';await $('#visual-layout-control').onchange();
 $('#visual-requirements').value='采用浅绿磨砂材质';
 await page.click('#visual-settings-apply');
 assert.equal($('#batch-visual-quick-method').value,'preserve');
 assert.equal($('#batch-visual-quick-requirements').value,'采用浅绿磨砂材质');
 assert.equal(shown($('#batch-visual-review')),true);
 $('#batch-visual-mode').value='direct';await $('#batch-visual-mode').onchange();
 assert.equal(shown($('#batch-visual-representative')),false);
 await page.click('#batch-visual-review');
 const stepped=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.equal(f.envelopes.length,0);
 await page.click('#batch-visual-step-settings');
 await page.click('#batch-visual-edit-shared');await page.click('#visual-back');
 assert.equal(shown($('#batch-visual-review')),true);
 await page.click('#batch-visual-return-quick');
 assert.equal(shown($('#batch-visual-generate')),true);
 assert.equal(shown($('#batch-visual-review')),false);
 await page.click('#batch-visual-generate');
 const quick=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.ok(quick.canvasOperationId);
 for(const review of [stepped,quick])for(const {input} of review.members){
  assert.equal(input.creationControls.layout,'preserve');
  assert.equal(input.visualRequirements,'采用浅绿磨砂材质');
 }
});

test('批量生图从导入批次选择处理方式后一次点击，逐张放回对应画布',async t=>{
 const f=await fixture(t,{routing:true,codexOptions:{
  checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(name=>[name,{status:'verified'}])),
  verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,
   files:manifest.files.map(file=>({...file,readable:true}))})
 }});
 const binding=(await bindWorkflowChat(f.service,f.project.id,'planning')).planning.current;
 const before=await f.call(f.base),page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);
 await page.click('#batch-import-generate-'+f.batchId);
 const method=page.$('#batch-visual-quick-method');method.value='change';await method.onchange();
 assert.equal(page.$('#batch-visual-generate').textContent,'生图 · 2 张');
 await page.click('#batch-visual-generate');
 const {members}= (await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.ok(members.every(m=>m.submittedAt),JSON.stringify(members.map(m=>[m.name,m.status,m.error])));
 await page.waitFor(()=>f.envelopes.length===2,'两张图都送到原主聊天');
 for(const {context,targetThreadId} of f.envelopes){
  assert.equal(targetThreadId,binding.threadId);
  assert.equal(context.approval.canvasLayer,true);
  assert.equal(context.approval.maxCalls,5);
  assert.equal(context.approval.autoRepair,true);
  assert.equal(context.input.creationControls.layout,'change');
  assert.match(context.input.visualRequirements,/仅调整.*沿用原图外观/);
  assert.ok(context.canvasReview);
  assertVisualFinishPrompt(context.parameters.prompt,{layoutOnly:true});
 }
 await completeAndReviewBatch({...f,envelopes:f.envelopes.slice(0,1)},{review:false,host:binding.host});
 await page.poll();
 assert.match(page.$('#batch-visual-next-step').textContent,/已放入画布 1\/2 张/);
 assert.equal(page.$('#batch-visual-result-tab-adopted').textContent,'已选用 / 已入画布 1');
 assert.equal(page.$('#batch-visual-result-tab-progress').textContent,'排队与执行 1');
 await completeAndReviewBatch(f,{review:false,host:binding.host});
 await page.poll();
 assert.match(page.$('#batch-visual-next-step').textContent,/已放入画布 2\/2 张/);
 assert.equal(page.$('#batch-visual-result-tab-adopted').getAttribute('aria-current'),'true');
 await page.click('#batch-visual-page-b');
 assert.equal(page.$('#batch-visual-creation').hidden,true);
 const expectedPage=before.imageImport.batches[0].items.find(item=>item.id==='b').pageId;
 const version=f.envelopes.find(e=>e.context.pageId===expectedPage).context.interfaceVersionId;
 assert.ok(page.$('#stage').children.some(layer=>layer.children.some(image=>image.src===f.base+'/assets/'+version)));
 await f.restart();
 const after=await f.call(f.base);
 assert.equal(after.visualDrafts.candidates.length,2);
 for(const {context} of f.envelopes){
  const original=before.pages.find(p=>p.id===context.pageId),actual=after.pages.find(p=>p.id===context.pageId);
  assert.equal(actual.instances.length,original.instances.length+1);
  assert.deepEqual(actual.instances.slice(0,-1),original.instances);
  const candidate=after.visualDrafts.candidates.find(c=>c.pageId===context.pageId);
  assert.equal(actual.instances.at(-1).id,candidate.canvasPlacement.instanceId);
  assert.equal(candidate.canvasPlacement.pageId,actual.id);
 }
 assert.equal(f.envelopes.length,2);
});

for(const outcome of ['通过','用完次数','没有明确修订','调用失败','结果未知'])test('分步批量使用含首稿的自动修订额度：'+outcome,async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);await page.click('#batch-import-generate-'+f.batchId);
 await page.click('#batch-visual-enter-stepped');
 const budget=page.$('#batch-visual-quick-budget');assert.equal(budget.parentElement.hidden,false);
 assert.match(budget.parentElement.textContent,/每页最多生图次数（含首稿）/);
 budget.value='2';budget.oninput();
 page.$('#batch-visual-item-b').checked=false;
 page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();
 await page.click('#batch-visual-review');
 assert.match(page.$('#batch-visual-review-summary').textContent,/总调用上限：2/);
 assert.match(page.$('#batch-visual-results').children[0].children.map(child=>child.textContent).join(' '),/每页最多生图 2 次（含首稿）/);
 await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');
 const first=await page.waitFor(()=>f.envelopes[0],'首稿进入队列');
 assert.equal(first.context.approval.maxCalls,2);
 assert.equal(first.context.approval.autoRepair,true);
 assert.equal(first.context.approval.canvasLayer,undefined);
 assert.match(first.context.approval.stopCondition,/审核通过.*次数用完.*核对原请求/);
 const reviewState=async()=>(await f.call(f.base+'/batch-visual')).batches[0].reviews[0].members[0];
 const known={requirements:{status:'failed',evidence:'右下角领取入口缺失',revisionInstruction:'恢复右下角领取入口'}};
 if(outcome==='调用失败'||outcome==='结果未知'){
  const status=outcome==='调用失败'?'failed':'unknown';
  const send=event=>f.call(`/api/visual-codex/callback/${first.requestId}`,{requestId:first.requestId,targetThreadId:first.targetThreadId,...event},{authorization:`Bearer ${first.callback.token}`});
  for(const operation of ['execution-claim','execution-start'])await send({status:'running',result:{operation,executorId:'batch-review-worker',capacity:1,coordinatorThreadId:first.targetThreadId,evidence:'受控执行者'}});
  const {attemptId,inputDigest,parameters}=first.context;
  assert.equal((await send({status:'running',result:{operation:'claim-dispatch',attemptId,inputDigest,parameters}})).application.dispatchGranted,true);
  await send({status,error:outcome+'，核对同一次请求'});
  const member=await reviewState();assert.equal(member.status,status);assert.match(member.error,/核对同一次请求/);
  assert.equal(member.callsUsed,1);assert.equal(f.envelopes.length,1);
  return;
 }
 if(outcome==='没有明确修订'){
  await completeAndReviewBatch({...f,envelopes:[first]},{review:false,items:{requirements:{status:'failed',evidence:'观察到局部异常，尚无明确修改目标'}}});
  const member=await reviewState();assert.equal(member.repairPending,undefined);assert.equal(member.callsUsed,1);assert.equal(f.envelopes.length,1);
  assert.match(member.repairMessage,/没有明确可修复项/);return;
 }
 const initial=outcome==='通过'?{...known,layout:{status:'uncertain',evidence:'底部第二个状态需核对'}}:known;
 await completeAndReviewBatch({...f,envelopes:[first]},{review:false,items:initial});
 const repair=await page.waitFor(()=>f.envelopes[1],'明确的阻断项自动修订');
 assert.equal(repair.context.autoRepairOf,first.requestId);assert.equal(repair.context.approvalId,first.context.approvalId);
 assert.match(repair.context.parameters.prompt,/恢复右下角领取入口/);
 const displayNote={status:'advice',evidence:'左前蓝条填充约三成，原图约一成，两者均为低进度，顺序保留',revisionInstruction:'可微调左前蓝条的填充长度'};
 assert.equal(repair.context.canvasReview.checks.find(check=>check.id==='display-details')?.blocking,false);
 await completeAndReviewBatch({...f,envelopes:[repair]},{review:false,items:outcome==='用完次数'?known:{'display-details':displayNote}});
 const member=await reviewState();assert.equal(member.callsUsed,2);assert.equal(f.envelopes.length,2);
 assert.equal(member.candidates.at(-1).canvasReview.status,outcome==='用完次数'?'failed':'pass');
 if(outcome==='通过')assert.equal(member.candidates.at(-1).canvasReview.items.find(item=>item.id==='display-details').status,'advice');
 assert.equal(member.candidates.at(-1).canvasPlacement,undefined);
 if(outcome==='用完次数')assert.match(member.repairMessage,/已用完/);
});

test('一键批量调用失败后用相同设置打开原请求，不补发',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);await page.click('#batch-import-generate-'+f.batchId);
 $('#batch-visual-item-b').checked=false;
 await page.click('#batch-visual-generate');
 const [first]=f.envelopes;
 const send=event=>f.call(`/api/visual-codex/callback/${first.requestId}`,{requestId:first.requestId,targetThreadId:first.targetThreadId,...event},{authorization:`Bearer ${first.callback.token}`});
 for(const operation of ['execution-claim','execution-start'])await send({status:'running',result:{operation,executorId:'batch-failure-worker',capacity:1,coordinatorThreadId:first.targetThreadId,evidence:'受控执行者'}});
 const {attemptId,inputDigest,parameters}=first.context;
 assert.equal((await send({status:'running',result:{operation:'claim-dispatch',attemptId,inputDigest,parameters}})).application.dispatchGranted,true);
 await send({status:'failed',error:'受控图片调用失败'});
 await page.advanceTimers(1500);
 await page.click('#batch-visual-step-settings');await page.click('#batch-visual-generate');
 assert.match($('#batch-visual-results').children[0].children[1].textContent,/先核对原请求.*受控图片调用失败/);
 await page.click('#batch-visual-original-a-check');
 assert.equal(f.envelopes.length,1);
 const {reviews}=(await f.call(f.base+'/batch-visual')).batches[0];
 assert.equal(reviews.length,1);assert.equal(reviews[0].members[0].requestId,first.requestId);assert.equal(reviews[0].members[0].callsUsed,1);
});

test('历史已确认的分步批量保留原停止规则，旧待确认总览按新规则重建',async t=>{
 const f=await fixture(t),{call,base,batchId}=f,path=base+'/batch-visual';
 await call(path+'/settings',{batchId,settings:{...f.settings,maxCalls:2}});
 const create=()=>call(path+'/review',{batchId,itemIds:['a'],mode:'direct'});
 const {review:previous}=await create();
 const stored=f.service.current(f.project.id).batchVisualCreation.batches[0].reviews[0];
 delete stored.repairPolicy;delete stored.autoRepair;
 stored.settings.stopCondition=stored.members[0].effective.stopCondition='取得一份返回即停止';
 const approve=review=>call(path+'/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控确认'});
 await assert.rejects(approve(previous),/重新生成逐图总览/);
 assert.equal((await call(base)).visualDrafts.approvals.length,0);
 const {review:current}=await create();assert.match(current.settings.stopCondition,/审核通过/);
 await approve(current);
 // 模拟升级前已经确认并持久化的批准。
 const state=f.service.current(f.project.id),legacy=state.batchVisualCreation.batches[0].reviews.at(-1),approval=state.visualDrafts.approvals.at(-1);
 delete legacy.repairPolicy;delete legacy.autoRepair;delete approval.repairPolicy;delete approval.autoRepair;
 legacy.settings.stopCondition=legacy.members[0].effective.stopCondition=approval.stopCondition='取得一份返回即停止';
 await f.service.save(f.project.id);
 await f.restart();await approve(current);
 await call(path+'/advance',{batchId,reviewId:current.id});
 const [first]=f.envelopes;
 assert.equal(first.context.approval.autoRepair,undefined);assert.equal(first.context.approval.stopCondition,'取得一份返回即停止');
 await completeAndReviewBatch({...f,envelopes:[first]},{review:false,items:{requirements:{status:'failed',evidence:'漏掉领取入口',revisionInstruction:'恢复领取入口'}}});
 const member=(await call(path)).batches[0].reviews.at(-1).members[0];
 assert.equal(member.callsUsed,1);assert.equal(member.repairPending,undefined);assert.equal(f.envelopes.length,1);
});

test('分步批量的自动修订沿用原圈选范围和上一张候选',async t=>{
 const f=await fixture(t),{call,base,batchId}=f,path=base+'/batch-visual';
 await call(path+'/settings',{batchId,settings:{...f.settings,creationControls:{style:'preserve',layout:'preserve'},maxCalls:2,detailTarget:{kind:'region',description:'只加厚领取边框',region:{x:0,y:0,width:1,height:1}}}});
 const {review}=await call(path+'/review',{batchId,itemIds:['a'],mode:'direct'});
 const target={batchId,reviewId:review.id};
 await call(path+'/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控确认局部修改次数'});
 await call(path+'/advance',target);
 const first=f.envelopes[0];await completeAndReviewBatch({...f,envelopes:[first]},{review:false,items:{requirements:{status:'failed',evidence:'左上圈选位置的领取边框过细',revisionInstruction:'加厚圈选范围内的领取边框'}}});
 const candidate=(await call(base)).visualDrafts.candidates.at(-1);
 for(let i=0;i<100&&f.envelopes.length<2;i++)await new Promise(resolve=>setTimeout(resolve,10));
 const repair=f.envelopes[1];assert.ok(repair,'应派发一次局部自动修订');
 assert.equal(repair.context.parameters.referenced_image_paths[0],candidate.path);
 assert.match(repair.context.parameters.prompt,/x=0，y=0，width=1，height=1/);
 assert.match(repair.context.canvasReview.checks.find(check=>check.id==='revision-scope').requirement,/x=0、y=0、宽=1、高=1/);
});

test('批量一键生图恢复所选次数，按每个界面的独立审核自动修订并遵守上限',async t=>{
 const f=await fixture(t),storage=new Map();
 const firstPage=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>firstPage.dispose());
 await openImageImportBatch(firstPage,f.batchId);await firstPage.click('#batch-import-generate-'+f.batchId);
 const control=firstPage.$('#batch-visual-quick-budget');
 assert.equal(control?.value,'5');
 control.value='0';control.oninput();
 assert.equal(firstPage.$('#batch-visual-generate').disabled,true);
 assert.match(firstPage.$('#batch-visual-quick-budget-hint').textContent,/1 至 20/);
 control.value='2';control.oninput();
 firstPage.dispose();
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage}),{$}=page;t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);await page.click('#batch-import-generate-'+f.batchId);
 assert.equal($('#batch-visual-quick-budget').value,'2');
 assert.match($('#batch-visual-quick-budget-hint').textContent,/最多 4 次/);
 await page.click('#batch-visual-generate');
 await page.waitFor(()=>f.envelopes.length===2,'各界面的首张已提交');
 const [first,second]=f.envelopes;
 for(const {context} of [first,second]){
  assert.equal(context.approval.maxCalls,2);
  assert.equal(context.approval.autoRepair,true);
  assert.ok(context.canvasReview);
 }
 assert.notEqual(first.context.approvalId,second.context.approvalId);
 const blocked={requirements:{status:'failed',evidence:'领取入口缺失',revisionInstruction:'恢复右下角领取入口'}};
 await completeAndReviewBatch({...f,envelopes:[first]},{review:false,items:blocked});
 const repairA=await page.waitFor(()=>f.envelopes[2],'第一个界面自动修订');
 assert.equal(repairA.context.approvalId,first.context.approvalId);
 assert.equal(repairA.context.autoRepairOf,first.requestId);
 const saved=(await f.call(f.base)).visualDrafts.candidates[0];
 assert.equal(repairA.context.parameters.referenced_image_paths[0],saved.path);
 assert.match(repairA.context.parameters.prompt,/恢复右下角领取入口/);
 await page.poll();
 assert.equal($('#batch-visual-result-a'),null);
 await completeAndReviewBatch({...f,envelopes:[repairA]},{review:false});
 await completeAndReviewBatch({...f,envelopes:[second]},{review:false,items:blocked});
 const repairB=await page.waitFor(()=>f.envelopes[3],'第二个界面自动修订');
 assert.equal(repairB.context.approvalId,second.context.approvalId);
 assert.equal(repairB.context.autoRepairOf,second.requestId);
 await completeAndReviewBatch({...f,envelopes:[repairB]},{review:false,items:blocked});
 await page.poll();
 const review=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.equal(review.totalMaxCalls,4);
 assert.deepEqual(review.members.map(m=>m.callsUsed),[2,2]);
 const messages=Array.from($('#batch-visual-results').querySelectorAll('p'),node=>node.textContent).join('\n');
 assert.match(messages,/已放入对应画布/);
 assert.match(messages,/已用 2 \/ 2 次.*已用完本次生图次数/);
 const result=await f.call(f.base);
 assert.equal(result.visualDrafts.candidates.filter(c=>c.canvasPlacement).length,1);
 assert.equal(result.visualDrafts.candidates.find(c=>c.canvasPlacement).requestId,repairA.requestId);
 assert.equal(f.envelopes.length,4);
});

test('批量生图一次确认后自动核验各源图，沿原批次提交各一次',async t=>{
 const checked=new Set(),opened=[];
 const f=await fixture(t,{routing:true,codexOptions:{
  checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(name=>[name,{status:'verified'}])),
  verifyHostAccess:async({binding,manifest})=>({status:manifest.files.every(file=>checked.has(file.path))?'verified':'unverified',
   host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.filter(file=>checked.has(file.path)).map(file=>({...file,readable:true}))}),
  verifyHostProbe:async({challenge})=>{
   for(const file of challenge.files)checked.add(file.path);
   return {status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images};
  }
 }});
 await bindWorkflowChat(f.service,f.project.id,'planning');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);await page.click('#batch-import-generate-'+f.batchId);await page.click('#batch-visual-generate');
 const draft=(await f.call(f.base+'/pending-drafts')).drafts[0];
 assert.equal(draft.stage,'preparing');assert.match(page.$('#workflow-preflight').querySelector('p').textContent,/检查通过后会自动提交/);
 const project=await f.call(f.base),review=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);
 const sources=review.members.map(m=>project.referencePlanning.references.find(r=>r.id===m.source.referenceId).path);
 assert.equal(sources.length,2);
 // 当前聊天尚未核验安装文件。通过后，两张原图在同一组读取。
 for(const [i,expected] of [[],sources].entries()){
  const probe=await page.waitFor(()=>f.envelopes[i],'准备原批次对应页面');
  assert.equal(probe.context.kind,'host-diagnostic');
  assert.ok(probe.diagnostic.files.length>0);
  assert.deepEqual([...probe.diagnostic.images].sort(),[...expected].sort());
  assert.equal((await f.call(f.base)).visualDrafts.attempts.length,0);
  opened.push(...probe.diagnostic.images);
  const {operationId,digest}=probe.diagnostic;
  await f.call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:`Bearer ${probe.callback.token}`});
 }
 await page.waitFor(()=>f.envelopes.length===4,'只有核验通过后才发送两张图');
 assert.equal(new Set(opened).size,2);
 assert.deepEqual(f.envelopes.slice(2).map(e=>[e.requestId,e.context.approval.id]),review.members.map(m=>[m.requestId,m.approvalId]));
 assert.equal(new Set(f.envelopes.slice(2).map(e=>e.context.pageId)).size,2);
 assert.ok(f.envelopes.slice(2).every(e=>e.context.approval.maxCalls===5&&e.context.approval.autoRepair));
 await page.poll();
 assert.match(page.$('#workflow-preflight').querySelector('p').textContent,/任务已提交/);
});

for(const imageCount of [2,9])test(`分步批量核验 ${imageCount} 张冻结原图及共同风格图，按原总览继续`,async t=>{
 const checked=new Set(),f=await fixture(t,{imageCount,routing:true,codexOptions:{
  checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(name=>[name,{status:'verified'}])),
  verifyHostAccess:async({binding,manifest})=>{
   const files=manifest.files.filter(file=>file.source==='installation'||checked.has(file.path));
   return {status:files.length===manifest.files.length?'verified':'unverified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:files.map(file=>({...file,readable:true}))};
  },
  verifyHostProbe:async({challenge})=>{
   for(const file of challenge.files)checked.add(file.path);
   return {status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images};
  }
 }});
 await bindWorkflowChat(f.service,f.project.id,'planning');
 const {call,base,batchId}=f;
 const p=await call(base+'/references',{name:'共同风格.png',role:'style',png:labeledPng(f.png,'style').toString('base64')});
 const style=p.referencePlanning.references.at(-1),settings={...f.settings,referenceBindings:[{referenceId:style.id,purpose:'style',scope:'整个界面'}]};
 await call(base+'/batch-visual/settings',{batchId,settings});
 const itemIds=p.imageImport.batches[0].items.map(item=>item.id);
 const {review}=await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds});
 const {review:approved}=await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控分步批准'});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();
 $('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');await page.click('#batch-visual-advance');
 assert.equal($('#workflow-preflight')?.querySelector('p')?.textContent.includes('检查通过后会自动提交'),true);
 const inputs=review.members.map(m=>p.referencePlanning.references.find(r=>r.id===m.source.referenceId).path);
 const groups=[[...inputs.slice(0,7),style.path],...(imageCount>7?[inputs.slice(7)]:[])];
 for(const [index,expected] of groups.entries()){
  const probe=await page.waitFor(()=>f.envelopes[index],'核验当前一组冻结图片');
  assert.equal(probe.context.kind,'host-diagnostic');
  assert.deepEqual([...probe.diagnostic.images].sort(),expected.sort());
  assert.equal((await call(base)).visualDrafts.attempts.length,0);
  const {operationId,digest}=probe.diagnostic;
  await call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:`Bearer ${probe.callback.token}`});
 }
 // 同一主聊天逐项接收请求，按下一项的进度等待，并在结束后核对整批的顺序和批准。
 for(let index=0;index<imageCount;index++){
  await page.waitFor(()=>f.envelopes[groups.length+index],`原总览自动提交第 ${index+1}/${imageCount} 个图项`);
 }
 await page.advanceTimers(1500);assert.match($('#workflow-preflight').querySelector('p').textContent,/任务已提交/);
 assert.deepEqual(f.envelopes.slice(groups.length).map(e=>[e.requestId,e.context.approval.id]),approved.members.map(m=>[m.requestId,m.approvalId]));
});

for(const action of ['原批量设置','批量任务'])test(`批量检查无回执可在${action}结束，迟到的检查回执不启动图片`,async t=>{
 const f=await fixture(t,{routing:true,codexOptions:{
  checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(name=>[name,{status:'verified'}])),
  verifyHostAccess:async()=>({status:'unverified'}),
  verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images})
 }});
 await bindWorkflowChat(f.service,f.project.id,'planning');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);await page.click('#batch-import-generate-'+f.batchId);
 const requirement=page.$('#batch-visual-quick-requirements');
 requirement.value='保留领取功能，调整背景';requirement.oninput();
 await page.click('#batch-visual-generate');
 const [probe]=f.envelopes;
 assert.equal(probe.context.kind,'host-diagnostic');
 assert.equal(page.$('#workflow-stop-visual-check').hidden,false);
 if(action==='批量任务'){
  const {reviews:[r]}=await f.call(f.base+'/batch-visual/management');
  assert.equal(r.status,'checking');
  await page.click('#batch-tasks-button');await page.click('#batch-task-cancel-'+r.id);
  await page.click('#batch-task-confirm-'+r.id);
  assert.equal(page.$('#batch-task-cancel-'+r.id),null);
  assert.equal((await f.call(f.base+'/batch-visual/management')).reviews[0].status,'cancelled');
  assert.equal((await f.call(f.base+'/pending-drafts')).drafts.length,0);
 }else{
  await page.click('#workflow-stop-visual-check');
  assert.equal(page.$('#batch-visual-settings-stage').hidden,false);
  assert.equal(requirement.value,'保留领取功能，调整背景');
  assert.equal(page.$('#batch-visual-generate').disabled,false);
 }
 const {operationId,digest}=probe.diagnostic;
 await assert.rejects(f.call(new URL(probe.callback.url).pathname,{operationId,digest},{authorization:`Bearer ${probe.callback.token}`}),
  error=>error.status===409&&/已停止|失效/.test(error.message));
 assert.equal(f.envelopes.length,1);
 assert.equal(f.service.current(f.project.id).visualDrafts.attempts.length,0);
});

test('批量生图遇到一张原请求未知时，其他图片仍进入生图且原请求可核对',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 await call(base+'/batch-visual/settings',{batchId,settings});
 const {review}=await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['b']});
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控验证只准原图一张'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});
 const [original]=f.envelopes;
 await call(`/api/visual-codex/callback/${original.requestId}`,{requestId:original.requestId,targetThreadId:original.targetThreadId,status:'unknown',error:'原结果待核对'},{authorization:`Bearer ${original.callback.token}`});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 await openImageImportBatch(page,batchId);
 await page.click('#batch-import-generate-'+batchId);
 await page.click('#batch-visual-generate');
 assert.equal(f.envelopes.length,2,page.$('#batch-visual-status').textContent);
 const sent=f.envelopes[1];
 assert.notEqual(sent.context.pageId,original.context.pageId);
 assert.equal(sent.context.approval.canvasLayer,true);
 const direct=(await call(base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.equal(direct.totalMaxCalls,5);
 assert.equal(direct.members.find(m=>m.itemId==='b').priorRequestId,original.requestId);
 assert.ok(page.$('#batch-visual-original-b-check'));
});

test('批量总览冻结逐图覆盖并一次确认独立额度，后改设置和单项失败保留其他请求',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 settings.creationControls.text='change';settings.creationControls.instructions='将按钮文案改为立即领取';
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{b:{visualRequirements:'石雕冷色',creationControls:{layout:'change',layoutRequirements:'将主按钮移到下方'}}}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a','b']})).review;
 assert.equal(review.totalMaxCalls,2);assert.equal(review.members[0].input.creationControls.layout,'preserve');assert.equal(review.members[1].input.creationControls.style,'change');assert.equal(review.members[1].input.creationControls.layout,'change');
 await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:review.id}),{status:409});
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控测试明确确认两项各一次，不调用真实图片'});
 const submitted=await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});
 assert.equal(submitted.review.members.length,2);assert.equal(new Set(submitted.review.members.map(m=>m.approvalId)).size,2);
 await new Promise(r=>setImmediate(r));assert.equal(f.envelopes.length,2);
 assert.ok(f.envelopes[0].context.parameters.prompt.includes('水彩暖色'));assert.ok(f.envelopes[1].context.parameters.prompt.includes('石雕冷色'));
 for(const {context} of f.envelopes)assertVisualFinishPrompt(context.parameters.prompt,{layoutOnly:context.input.creationControls.layout==='change'});
 assert.equal(f.envelopes[0].context.input.creationControls.text,'change');assert.match(f.envelopes[0].context.parameters.prompt,/将按钮文案改为立即领取/);
 await call(base+'/batch-visual/settings',{batchId,settings:{...settings,visualRequirements:'金色'},overrides:{}});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});assert.equal(f.envelopes.length,2);
 const e=f.envelopes[0];await call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'failed',error:'受控外部明确失败'},{authorization:`Bearer ${e.callback.token}`});
 const reopened=await call(base+'/open',{});assert.equal(reopened.batchVisualCreation.batches[0].settings.visualRequirements,'金色');
 const state=await call(base+'/batch-visual');assert.equal(state.batches[0].reviews[0].members[0].status,'failed');assert.equal(state.batches[0].reviews[0].members[0].error,'受控外部明确失败');assert.notEqual(state.batches[0].reviews[0].members[1].status,'failed');
 assert.equal(state.batches[0].reviews[0].members[0].source.batchId,batchId);
 assert.equal(state.batches[0].reviews[0].members[0].source.sha256,sha(f.png));
});

test('编辑器从导入批次进入创作，总览核对覆盖与总额后一次确认并可返回画布',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 assert.equal($('#batch-visual-creation').hidden,false);
 await useStepped(page);await page.click('#batch-visual-edit-shared');
 $('#visual-requirements').value='水彩暖色';
 await page.click('#visual-settings-apply');
 await useStepped(page);await page.click('#batch-visual-edit-b');
 $('#visual-requirements').value='石雕冷色';
 await page.click('#visual-settings-apply');
 page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');
 assert.match($('#batch-visual-review-summary').textContent,/总调用上限：10/);
 assert.ok($('#batch-visual-results').querySelectorAll('p').some(n=>n.textContent.includes('石雕冷色')));
 assert.equal(f.envelopes.length,0);
 await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');assert.equal(f.envelopes.length,2);
 await page.click('#batch-visual-back');assert.equal($('#workflow-panel').hidden,true);
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 assert.match($('#batch-visual-review-summary').textContent,/已确认/);
});

test('批量界面制作未绑定时保留单图覆盖、已确认总额和执行步骤',async t=>{
 const f=await fixture(t,{routing:true}),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();
 $('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 await useStepped(page);await page.click('#batch-visual-edit-shared');$('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');
 await useStepped(page);await page.click('#batch-visual-edit-b');$('#visual-requirements').value='石雕冷色';await page.click('#visual-settings-apply');
 $('#batch-visual-mode').value='direct';await $('#batch-visual-mode').onchange();
 await useStepped(page);await page.click('#batch-visual-review');await page.click('#batch-visual-approve');
 assert.equal($('#batch-visual-advance').disabled,false);
 await page.click('#batch-visual-advance');
 await assertBindingRoundTrip(page,'#batch-visual-creation',['#batch-visual-step-execution','#batch-visual-advance'],
  {focus:'#batch-visual-advance',feedbackContainer:'#batch-visual-submission-preflight'});
 assert.equal(f.envelopes.length,0);
 await bindWorkflowChat(f.service,f.project.id,'planning');
 await assertBoundWorkflowFailure(page,'#batch-visual-creation','#batch-visual-advance',{feedbackContainer:'#batch-visual-submission-preflight'});
 assert.equal($('#batch-visual-step-execution').getAttribute('aria-current'),'true');
 assert.match($('#batch-visual-review-summary').textContent,/总调用上限：10/);
 assert.ok($('#batch-visual-results').querySelectorAll('p').some(node=>node.textContent.includes('石雕冷色')));
 assert.equal(f.envelopes.length,0);
});

test('分步批量在提交按钮旁显示等待与超时，重开原总览后可结束检查并保留批准',async t=>{
 let accessVerified=false;
 const f=await fixture(t,{routing:true,codexOptions:{
  checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(name=>[name,{status:'verified'}])),
  verifyHostAccess:async({binding,manifest})=>accessVerified?{status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,
   files:manifest.files.map(file=>({...file,readable:true}))}:{status:'unverified'},verifyHostProbe:async()=>({status:'unverified'})
 }});
 await bindWorkflowChat(f.service,f.project.id,'planning');
 await f.call(f.base+'/batch-visual/settings',{batchId:f.batchId,settings:f.settings,overrides:{}});
 const {review}=await f.call(f.base+'/batch-visual/review',{mode:'direct',batchId:f.batchId,itemIds:['a','b']});
 await f.call(f.base+'/batch-visual/approve',{batchId:f.batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控分步批量确认'});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 async function openBatch(){
  await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();
  $('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 }
 await openBatch();
 const gate=page.delayNextResponse({path:f.base+'/pending-drafts'}),submitting=page.click('#batch-visual-advance');
 await gate.arrived;
 try{
  assert.match($('#batch-visual-submission-status')?.textContent??'',/正在提交 2 个图项/);
  assert.equal($('#batch-visual-advance').disabled,true);
 }finally{gate.release();await submitting;}
 const probe=await page.waitFor(()=>f.envelopes[0]?.diagnostic,'原批次只读检查');
 assert.equal($('#workflow-preflight')?.parentElement?.id,'batch-visual-submission-preflight');
 assert.match($('#workflow-preflight').querySelector('p').textContent,/检查通过后会自动提交/);
 assert.equal($('#batch-visual-advance').disabled,true);
 const path=join(f.root,'.host-diagnostics',sha(probe.operationId)+'.json');
 const record=JSON.parse(await readFile(path,'utf8'));record.expiresAt=Date.now()-1;
 await writeFile(path+'.test',JSON.stringify(record));await rename(path+'.test',path);
 await page.poll();
 await page.waitFor(()=>$('#workflow-preflight').querySelector('p').textContent.includes('超时'),'按钮旁显示原检查超时');
 await page.click('#batch-visual-back');await openBatch();
 assert.match($('#batch-visual-submission-preflight')?.querySelector('p')?.textContent??'',/超时/);
 assert.equal($('#batch-visual-advance').disabled,true);
 assert.equal(f.envelopes.length,1);
 await page.click('#workflow-stop-visual-check');
 assert.equal($('#batch-visual-settings-stage').hidden,true);
 assert.equal($('#batch-visual-advance').disabled,false);
 const r=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.equal(r.id,review.id);assert.deepEqual(r.members.map(m=>m.status),['approved','approved']);
 assert.equal(f.service.current(f.project.id).visualDrafts.attempts.length,0);
 accessVerified=true;
 await page.click('#batch-visual-advance');
 await page.waitFor(()=>f.envelopes.length===3,'使用原总览的两个请求进入队列');
 assert.deepEqual(f.envelopes.slice(1).map(e=>e.requestId),review.members.map(m=>m.requestId));
 assert.match($('#batch-visual-submission-status').textContent,/本次已提交 2 项/);
});

test('批量界面部分已提交时显示余项预检原因，明确继续只提交余项',async t=>{
 let blockedPage,checks=0;
 const f=await fixture(t,{routing:true,codexOptions:{
  checkCapabilities:async({pageId})=>{
   const blocked=!!blockedPage&&pageId===blockedPage&&++checks>=3;
   return Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(name=>[name,
    blocked&&name==='imageGeneration'?{status:'unavailable',message:'第二个界面暂时无法生图'}:{status:'verified'}]));
  },
  verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,
   files:manifest.files.map(file=>({...file,readable:true}))})
 }});
 const binding=(await bindWorkflowChat(f.service,f.project.id,'planning')).planning.current;
 await f.call(f.base+'/batch-visual/settings',{batchId:f.batchId,settings:f.settings,overrides:{}});
 const {review}=await f.call(f.base+'/batch-visual/review',{mode:'direct',batchId:f.batchId,itemIds:['a','b']});
 await f.call(f.base+'/batch-visual/approve',{batchId:f.batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控整批范围确认'});
 blockedPage=review.members[1].source.pageId;
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();
 $('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 await page.click('#batch-visual-advance');
 await page.waitFor(()=>f.envelopes.length===1,'首项已提交');
 assert.equal($('#conversation-workbench').hidden,true);
 assert.match($('#workflow-preflight').querySelector('p').textContent,/已经提交的请求继续保留/);
 assert.match($('#workflow-preflight').querySelectorAll('li').map(node=>node.textContent).join(' '),/第二个界面暂时无法生图/);
 assert.equal($('#workflow-preflight-binding'),null);
 assert.equal(f.envelopes[0].requestId,review.members[0].requestId);
 await page.waitFor(()=>$('#batch-visual-original-a-check'),'首项原请求操作可直接使用');
 await page.click('#batch-visual-original-a-check');
 assert.equal(f.envelopes.length,1);
 assert.equal($('#batch-visual-creation').hidden,false);
 assert.equal($('#task-recovery').hidden,true);
 blockedPage=null;
 await page.click('#batch-visual-advance');
 await page.waitFor(()=>f.envelopes.length===2,'余项通过后提交');
 assert.deepEqual(f.envelopes.map(item=>item.requestId),review.members.map(item=>item.requestId));
 assert.ok(f.envelopes.every(item=>item.targetThreadId===binding.threadId));
 assert.equal($('#batch-visual-advance').disabled,true);
});

test('批次打开及共享与单图设置应用或取消返回后聚焦可见返回动作',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');assert.equal($('#visual-range').getAttribute('aria-label'),'创作数量范围');assert.equal($('#visual-range').parentElement.getAttribute('for'),'visual-range');
 $('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 const focusedBack=()=>{assert.equal(page.document.activeElement,$('#batch-visual-back'));for(let node=page.document.activeElement;node;node=node.parentElement)assert.equal(node.hidden,false);};
 focusedBack();
 for(const target of ['shared','b']){
  await page.click('#batch-visual-edit-'+target);$('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');focusedBack();
  await page.click('#batch-visual-edit-'+target);await page.click('#visual-back');focusedBack();
 }
 assert.equal(f.envelopes.length,0);
});

test('生成总览和步骤切换聚焦当前标题，明确确认前保留冻结范围且键盘返回不派发',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 $('#project-more').open=true;await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 await useStepped(page);await page.click('#batch-visual-edit-shared');$('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');
 const focusTitle=id=>{assert.equal(page.document.activeElement.id,id);assert.equal(page.document.activeElement.tabIndex,-1);for(let node=page.document.activeElement;node;node=node.parentElement)assert.equal(node.hidden,false);};
 await useStepped(page);await page.click('#batch-visual-edit-b');await page.click('#visual-settings-apply');await page.click('#batch-visual-reset-b');focusTitle('batch-visual-settings-title');
 $('#batch-visual-item-b').checked=false;page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');
 focusTitle('batch-visual-stage-title');assert.match($('#batch-visual-stage-title').textContent,/总览确认/);
 const frozen=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);assert.deepEqual(frozen.members.map(m=>m.itemId),['a']);assert.equal(frozen.confirmedAt,undefined);assert.equal(frozen.totalMaxCalls,5);
 assert.equal((await f.call(f.base)).visualDrafts.approvals.length,0);assert.equal(f.envelopes.length,0);
 await page.click('#batch-visual-step-settings');focusTitle('batch-visual-settings-title');assert.equal($('#batch-visual-item-b').checked,false);
 await page.click('#batch-visual-step-approval');focusTitle('batch-visual-stage-title');assert.equal((await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1).digest,frozen.digest);
 await page.click('#batch-visual-approve');focusTitle('batch-visual-stage-title');assert.match($('#batch-visual-stage-title').textContent,/制作与结果/);assert.equal(f.envelopes.length,0);
 await page.click('#batch-visual-step-execution');assert.equal(page.document.activeElement.id,'batch-visual-step-execution');
 await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement.id,'project-more-toggle');
 assert.equal($('#project-more').open,false);assert.equal(f.envelopes.length,0);
});

test('未批准且无候选的总览明确说明前置条件，候选查看与单项结果动作均不可执行',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');await useStepped(page);await page.click('#batch-visual-edit-shared');$('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');
 assert.equal($('#batch-visual-result-a').disabled,true);assert.match($('#batch-visual-candidate-status-a').textContent,/尚未确认.*没有.*候选/);
 await page.click('#batch-visual-result-a');assert.equal($('#visual-drafts').hidden,true);assert.equal($('#batch-visual-creation').hidden,false);
 await page.click('#batch-visual-page-a');await page.click('#visual-button');
 for(const id of ['visual-submit','visual-select','visual-restore-input','visual-revise'])assert.equal($('#'+id).disabled,true,id);
 assert.match($('#visual-execution-availability').textContent,/确认.*范围.*预算/);assert.match($('#visual-execution-availability').textContent,/没有.*候选/);
 assert.equal((await f.call(f.base)).visualDrafts.approvals.length,0);assert.equal(f.envelopes.length,0);
});

test('共享设置默认沿用各图原尺寸，显式统一尺寸与单图覆盖分别生效',async t=>{
 const f=await fixture(t),files=[{id:'panel',name:'面板.png',bytes:labeledPng(f.png,'different-sizes')},{id:'jpg',name:'小图.jpg',bytes:await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url))},{id:'webp',name:'小图.webp',bytes:await readFile(new URL('../fixtures/import-sample.webp',import.meta.url))}];
 const {batch}=await f.call(f.base+'/image-import-batches',{operationId:'different-sizes',sourceKind:'files',entries:files.map(file=>({id:file.id,name:file.name,relativePath:file.name,size:file.bytes.length}))});
 for(const file of files)await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:file.id,base64:file.bytes.toString('base64')});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=batch.id;await page.click('#visual-open-batch');await useStepped(page);await page.click('#batch-visual-edit-shared');
 $('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');
 let state=await f.call(f.base+'/batch-visual'),review=state.batches.find(b=>b.batchId===batch.id).reviews.at(-1);
 assert.deepEqual(review.members.map(m=>[m.input.width,m.input.height]),[[160,96],[7,5],[7,5]]);
 const saved=state.batches.find(b=>b.batchId===batch.id).settings;assert.equal(saved.width,undefined);assert.equal(saved.height,undefined);
 await page.click('#batch-visual-step-settings');await useStepped(page);await page.click('#batch-visual-edit-shared');
 assert.equal($('#visual-size-policy').value,'source');assert.equal($('#visual-width').disabled,true);assert.equal($('#visual-height').disabled,true);
 $('#visual-size-policy').value='explicit';await $('#visual-size-policy').onchange();assert.equal($('#visual-width').disabled,false);$('#visual-width').value='320';$('#visual-height').value='180';
 await page.click('#visual-settings-apply');await page.click('#batch-visual-step-settings');await useStepped(page);await page.click('#batch-visual-edit-jpg');$('#visual-width').value='14';$('#visual-height').value='10';await page.click('#visual-settings-apply');
 await page.click('#batch-visual-step-settings');page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');state=await f.call(f.base+'/batch-visual');review=state.batches.find(b=>b.batchId===batch.id).reviews.at(-1);
 assert.deepEqual(review.members.map(m=>[m.input.width,m.input.height]),[[320,180],[14,10],[320,180]]);
 await page.click('#batch-visual-step-settings');await useStepped(page);await page.click('#batch-visual-edit-shared');assert.equal($('#visual-size-policy').value,'explicit');$('#visual-size-policy').value='source';await $('#visual-size-policy').onchange();await page.click('#visual-settings-apply');
 await page.click('#batch-visual-step-settings');page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');state=await f.call(f.base+'/batch-visual');review=state.batches.find(b=>b.batchId===batch.id).reviews.at(-1);
 assert.deepEqual(review.members.map(m=>[m.input.width,m.input.height]),[[160,96],[14,10],[7,5]],'回到原尺寸时保留独立覆盖，其他图恢复导入尺寸');
 assert.equal(f.envelopes.length,0);assert.equal((await f.call(f.base)).visualDrafts.approvals.length,0);
 const current=await f.call(f.base),pageId=review.members.find(m=>m.itemId==='webp').source.pageId;
 await f.call(f.base+'/resize-page',{pageId,width:20,height:12,expectedRevision:current.revision});
 const revised=await f.call(f.base+'/batch-visual/review',{batchId:batch.id,mode:'direct',itemIds:files.map(file=>file.id)});
 const resized=revised.review.members.find(m=>m.itemId==='webp');
 assert.deepEqual([resized.input.width,resized.input.height],[20,12]);
 assert.deepEqual([resized.input.structureReference.width,resized.input.structureReference.height],[7,5]);
});

test('单项与批量使用完整设置，尺寸细节和预算等价且编辑不覆盖单项草稿',async t=>{
 const f=await fixture(t);let refs;
 for(const name of ['暖色参考.png','木质参考.png'])refs=(await f.call(f.base+'/references',{name,role:'style',png:f.png.toString('base64')})).referencePlanning.references.filter(r=>r.role==='style');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 const imported=(await f.call(f.base)).imageImport.batches[0],first=imported.items[0];
 await openImageImportBatch(page,imported.id);await page.click('#batch-import-page-'+first.id);await page.click('#visual-button');
 $('#visual-functions').value='单项未保存草稿';await $('#visual-functions').oninput();
 $('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=f.batchId;
 await page.click('#visual-open-batch');await useStepped(page);await page.click('#batch-visual-edit-shared');
 assert.equal($('#visual-drafts').hidden,false);assert.equal($('#visual-save-input').hidden,true);
 $('#visual-size-policy').value='explicit';await $('#visual-size-policy').onchange();$('#visual-width').value='320';$('#visual-height').value='180';$('#visual-functions').value='保留奖励、领取与数值100';
 $('#visual-detail-mode').value='description';await $('#visual-detail-mode').onchange();$('#visual-detail-description').value='只加厚领取按钮边框';
 $('#visual-budget').value='2';$('#visual-scope').value='仅修改按钮细节';$('#visual-stop').value='返回一份后停止，失败或未知核对原请求';
 const fillReferences=async()=>{for(const [index,ref]of refs.entries()){await page.click('#visual-reference-add');await page.click('#visual-reference-image-'+(index+1));await page.click('#visual-reference-image-'+(index+1)+'-option-'+ref.id);}await page.click('#visual-reference-conflict-0');await page.click('#visual-reference-conflict-0-option-'+refs[1].id);};
 await fillReferences();
 await page.click('#visual-settings-apply');assert.equal($('#batch-visual-creation').hidden,false);
 await useStepped(page);await page.click('#batch-visual-edit-b');
 assert.equal($('#visual-width').value,'320');assert.equal($('#visual-detail-description').value,'只加厚领取按钮边框');assert.equal($('#visual-budget').value,'2');
 await page.click('#visual-settings-apply');assert.equal($('#batch-visual-creation').hidden,false);
 page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');assert.match($('#batch-visual-review-summary').textContent,/2 张图.*总调用上限：4/);
 const state=await f.call(f.base+'/batch-visual'),members=state.batches[0].reviews[0].members;
 for(const member of members){assert.equal(member.input.width,320);assert.equal(member.input.height,180);assert.equal(member.input.detailTarget.description,'只加厚领取按钮边框');assert.equal(member.effective.maxCalls,2);assert.equal(member.input.creationControls.style,'preserve');assert.equal(member.input.creationControls.layout,'preserve');assert.deepEqual(member.input.referenceBindings.map(b=>b.referenceId),refs.map(r=>r.id));assert.equal(member.input.referenceResolutions[0].referenceId,refs[1].id);}
 assert.equal(members[0].input.detailTarget.source.id,first.referenceId);assert.equal(members[1].input.detailTarget.source.id,imported.items[1].referenceId);
 assert.equal(f.envelopes.length,0);assert.equal((await f.call(f.base)).visualDrafts.approvals.length,0);
 await page.click('#batch-visual-back');await page.click('#visual-button');assert.equal($('#visual-functions').value,'单项未保存草稿');
 $('#visual-functions').value='保留奖励、领取与数值100';$('#visual-width').value='320';$('#visual-height').value='180';
 $('#visual-detail-mode').value='description';await $('#visual-detail-mode').onchange();$('#visual-detail-description').value='只加厚领取按钮边框';await fillReferences();
 await page.click('#visual-save-input');assert.deepEqual((await f.call(f.base)).visualDrafts.pageInputs[first.pageId],members[0].input,'同图在单项和批量产生完全相同的冻结输入');
});

test('批量完整设置校验失败保留编辑，返回再进入恢复草稿且排序保持成员',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');await useStepped(page);await page.click('#batch-visual-edit-shared');
 $('#visual-requirements').value='水彩暖色';$('#visual-budget').value='0';
 await page.click('#visual-settings-apply');assert.match($('#visual-status').textContent,/最多生图次数/);assert.equal($('#visual-budget').value,'0');assert.equal($('#visual-drafts').hidden,false);
 $('#visual-budget').value='3';await $('#visual-budget').oninput();await page.click('#visual-back');
 await useStepped(page);await page.click('#batch-visual-edit-shared');assert.equal($('#visual-budget').value,'3');assert.equal($('#visual-requirements').value,'水彩暖色');
 await page.click('#visual-settings-apply');$('#batch-visual-item-b').checked=false;
 $('#batch-visual-sort').value='name';await $('#batch-visual-sort').onchange();assert.equal($('#batch-visual-item-b').checked,false);
 page.$('#batch-visual-mode').value='direct';await page.$('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');assert.match($('#batch-visual-review-summary').textContent,/1 张图.*总调用上限：3/);assert.equal(f.envelopes.length,0);
});

test('批量完整设置沿同一单项校验拒绝缺少细节目标，保留草稿且不写入单项输入',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');await useStepped(page);await page.click('#batch-visual-edit-shared');
 $('#visual-style-control').value='preserve';$('#visual-layout-control').value='preserve';
 await page.click('#visual-settings-apply');assert.equal($('#visual-drafts').hidden,false);assert.match($('#visual-status').textContent,/指定需要修改的一项或进入细节修改/);
 assert.equal((await f.call(f.base)).visualDrafts?.input??null,null);assert.equal(f.envelopes.length,0);
});

test('批量受控返回保持候选，明确多项选用形成独立分析来源并保留备份与原图',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,png}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{b:{maxCalls:2}}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控外部返回测试，两项各一次'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});await new Promise(r=>setImmediate(r));
 await completeAndReviewBatch(f,{review:false});
 let state=await call(base+'/batch-visual'),members=state.batches[0].reviews[0].members;
 assert.equal(members[0].status,'completed');assert.equal(members[0].selection,undefined);assert.equal(members[1].selection,undefined);
 assert.ok(members.every(m=>m.candidates[0].canvasReview.status==='pass'&&!m.candidates[0].preservationReview));
 const choices=members.map(m=>({itemId:m.itemId,candidateId:m.candidates[0].id}));
 await assert.rejects(call(base+'/batch-visual/select',{batchId,reviewId:review.id,selections:[{itemId:'a',candidateId:choices[1].candidateId}],confirmed:true,confirmationEvidence:'错误归属'}),{status:409});
 const stored=f.service.current(f.project.id).visualDrafts.candidates.find(candidate=>candidate.id===choices[0].candidateId);
 const reviewedSha=stored.canvasReview.candidateSha256;
 stored.canvasReview.candidateSha256='0'.repeat(64);
 try{await assert.rejects(call(base+'/batch-visual/select',{batchId,reviewId:review.id,selections:[choices[0]],confirmed:true,confirmationEvidence:'核对审核依据与原图不一致'}),{status:409});}
 finally{stored.canvasReview.candidateSha256=reviewedSha;}
 await call(base+'/approve-visual',{pageId:members[0].source.pageId,inputDigest:members[0].input.digest,scope:'单项另行批准的不同探索范围',maxCalls:3,stopCondition:'单项新范围返回后停止',actor:'user',purpose:'production',authorizationEvidence:'受控测试，另行明确批准单项范围'});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());const {$}=page;
 const deadline=Date.now()+5000;
 while($('#project-title').textContent!==f.project.name&&Date.now()<deadline)await page.idle();
 assert.equal($('#project-title').textContent,f.project.name,'工程实际打开后再进入批次');
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');
 for(const c of choices)assert.equal($('#batch-visual-candidate-'+c.itemId).value,'','未采用的候选保持暂不选用');
 assert.equal($('#batch-visual-result-tab-available').getAttribute('aria-current'),'true');
 assert.equal($('#batch-visual-result-tab-available').textContent,'审核通过待选用 2');
 assert.equal($('#batch-visual-result-tab-adopted').textContent,'已选用 / 已入画布 0');
 assert.equal($('#batch-visual-select').textContent,'采用所选');
 await page.click('#batch-visual-select');
 assert.match($('#batch-visual-adoption-feedback').textContent,/请先在图片下方选择/);
 const preview=$('#batch-visual-image-preview'),originalPreview='#batch-visual-preview-source-'+choices[0].itemId;
 await page.click(originalPreview);
 assert.equal(preview.hidden,false);assert.equal(preview.getAttribute('role'),'dialog');
 assert.equal($('#batch-visual-image-preview-content').src,$(originalPreview).children[0].src);
 await page.click('#batch-visual-image-preview-close');
 assert.equal(preview.hidden,true);assert.equal(page.document.activeElement.id,$(originalPreview).id);
 const candidatePreview='#batch-visual-preview-candidate-'+choices[0].candidateId;
 await page.click(candidatePreview);
 assert.equal(preview.hidden,false);
 assert.equal($('#batch-visual-image-preview-content').src,base+'/visual-images/'+choices[0].candidateId);
 preview.onkeydown({key:'Escape',stopPropagation(){},preventDefault(){}});
 assert.equal(preview.hidden,true);assert.equal(page.document.activeElement.id,$(candidatePreview).id);
 const candidateLabel=$('#batch-visual-candidate-'+choices[0].itemId).children[1].textContent;
 assert.match(candidateLabel,/版本 1/);assert.doesNotMatch(candidateLabel,new RegExp(choices[0].candidateId));
 assert.ok($('#batch-visual-results').querySelectorAll('details').some(d=>d.querySelectorAll('p').some(p=>p.textContent.includes(choices[0].candidateId))),'高级来源保留完整候选标识');
 await page.click('#batch-visual-result-'+choices[0].itemId);assert.equal($('#visual-choice').value,choices[0].candidateId);
 assert.equal($('#visual-back').textContent,'返回批量总览');assert.match($('#visual-status').textContent,/待选.*总览/);
 assert.equal((await call(base+'/batch-visual')).batches[0].reviews[0].members[0].selection,undefined);assert.equal(f.envelopes.length,2);
 assert.equal($('#visual-restore-input').disabled,false);assert.equal($('#visual-select').disabled,false);$('#visual-revision').value='只加厚按钮边框';await $('#visual-revision').oninput();$('#visual-same-scope').checked=true;await $('#visual-same-scope').onchange();assert.equal($('#visual-revise').disabled,true);assert.match($('#visual-execution-availability').textContent,/预算已用尽/);
 await page.click('#visual-restore-input');assert.equal($('#visual-budget').value,'1','查看批次候选和恢复均沿原批准，不借另行单项批准');await page.click('#visual-step-execution');
 await page.click('#visual-select');assert.equal($('#batch-visual-creation').hidden,false,'批量范围只设置待选并返回原总览');assert.equal(page.document.activeElement.id,'batch-visual-back','待选返回聚焦可见批次返回动作');assert.equal(f.envelopes.length,2);
 const staged=await call(base+'/batch-visual');assert.equal(staged.batches[0].reviews[0].members[0].selection,undefined,'本图选择仅为待选草稿，不实际采用');assert.equal(staged.batches[0].reviews[0].members[1].selection,undefined);
 assert.equal($('#batch-visual-candidate-a').value,choices[0].candidateId,'总览恢复本图待选候选');
 assert.equal((await call(base)).visualDrafts.approvals.length,3,'查看及待选不增加批准');
 assert.equal((await call(base)).referencePlanning.requests.length,0,'查看及待选不启动分析');
 const cardStatus=index=>$('#batch-visual-results').children[index].querySelectorAll('p')[0].textContent;
 assert.equal(cardStatus(0),'已完成，等待明确选用');assert.equal(cardStatus(1),'已完成，等待明确选用');
 assert.equal($('#batch-visual-next-step').textContent,'下一步：预览各图候选，选择后一次明确选用。');
 if(process.env.LAYERSCENE_BATCH_CANDIDATES_BACKUP)await writeFile(process.env.LAYERSCENE_BATCH_CANDIDATES_BACKUP,JSON.stringify(await call(base+'/backup',{}),null,2));
 for(const c of choices){$('#batch-visual-candidate-'+c.itemId).value=c.candidateId;await $('#batch-visual-candidate-'+c.itemId).onchange();}
 await page.click('#batch-visual-result-tab-attention');
 assert.equal($('#batch-visual-candidate-a').parentElement.parentElement.hidden,true,'卡片按分页隐藏，保留本批待选');
 const projectFile=join(f.root,f.project.id,'project.json'),savedFile=projectFile+'.candidate-adoption-saved';
 await rename(projectFile,savedFile);await mkdir(projectFile);
 try{await page.click('#batch-visual-select');assert.match($('#batch-visual-status').textContent,/设置与已有结果保留/);assert.doesNotMatch($('#batch-visual-status').textContent,/所选视觉稿已采用并保存/);assert.match($('#batch-visual-adoption-feedback').textContent,/采用未完成/);}
 finally{await rm(projectFile,{recursive:true});await rename(savedFile,projectFile);}
 for(const c of choices)assert.equal($('#batch-visual-candidate-'+c.itemId).value,c.candidateId,'采用保存受阻仍保留待选草稿');
 assert.ok((await call(base+'/batch-visual')).batches[0].reviews[0].members.every(m=>!m.selection),'采用保存失败没有发布已选状态');
 await page.click('#batch-visual-back');await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');
 for(const c of choices)assert.equal($('#batch-visual-candidate-'+c.itemId).value,c.candidateId,'返回批次恢复同一冻结总览的待选草稿');
 assert.equal((await call(base+'/batch-visual')).batches[0].reviews[0].id,review.id);assert.equal(f.envelopes.length,2);
 const legacy=staged.batches[0].reviews[0].members[0];
 await call(base+'/select-visual',{pageId:legacy.source.pageId,candidateId:choices[0].candidateId,inputDigest:legacy.candidates[0].inputDigest,actor:'user',confirmationEvidence:'已确认选用的历史候选'});
 await page.advanceTimers(1500);
 assert.match(cardStatus(0),/已选用，待放入画布/);
 assert.equal($('#batch-visual-result-tab-available').textContent,'审核通过待选用 2');
 assert.equal($('#batch-visual-result-tab-adopted').textContent,'已选用 / 已入画布 0');
 await page.click('#batch-visual-select');assert.match($('#batch-visual-status').textContent,/已采用/);
 const immediatelySaved=await call(base);
 for(const [i,choice] of choices.entries()){
  const pageId=staged.batches[0].reviews[0].members[i].source.pageId;
  assert.equal(immediatelySaved.pages.find(p=>p.id===pageId).instances.filter(layer=>layer.versionId===choice.candidateId).length,1,'点击采用后立即在对应画布新增图层');
  assert.match($('#page-list').children.find(button=>button.dataset.pageId===pageId).textContent,/已入画布$/);
 }
 assert.equal($('#batch-visual-adoption-feedback').textContent,'已采用 2 张图片并放入画布。');
 assert.equal($('#batch-visual-result-tab-adopted').getAttribute('aria-current'),'true');
 assert.equal($('#batch-visual-result-tab-available').textContent,'审核通过待选用 0');
 assert.equal($('#batch-visual-result-tab-adopted').textContent,'已选用 / 已入画布 2');
 await page.click('#batch-visual-result-tab-adopted');
 assert.equal($('#batch-visual-candidate-a').parentElement.parentElement.hidden,false);
 for(const i of [0,1])assert.equal(cardStatus(i),'已放入画布，可供后续分析');
 assert.equal($('#batch-visual-next-step').textContent,'所选各图的采用结果已保存，可从组件制作明确开始分析。');
 await page.click('#batch-visual-page-a');
 const placedA=immediatelySaved.pages.find(p=>p.id===legacy.source.pageId).instances.find(layer=>layer.versionId===choices[0].candidateId);
 assert.ok($(`.instance[data-id="${placedA.id}"]`),'当前网页打开对应画布就显示已采用的图层');
 await page.click('#visual-button');page.$('#visual-range').value='batch';await page.$('#visual-range').onchange();page.$('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');
 for(const i of [0,1])assert.equal(cardStatus(i),'已放入画布，可供后续分析');
 assert.equal($('#batch-visual-next-step').textContent,'所选各图的采用结果已保存，可从组件制作明确开始分析。');
 const cold=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>cold.dispose());
 await cold.click('#visual-button');cold.$('#visual-range').value='batch';await cold.$('#visual-range').onchange();cold.$('#visual-import-batch').value=batchId;await cold.click('#visual-open-batch');
 for(const c of choices)assert.equal(cold.$('#batch-visual-candidate-'+c.itemId).value,c.candidateId,'冷重开下拉框显示实际已采用候选');
 cold.$('#batch-visual-candidate-'+choices[0].itemId).value='';await cold.$('#batch-visual-candidate-'+choices[0].itemId).onchange();
 await cold.advanceTimers(1500);
 assert.equal(cold.$('#batch-visual-candidate-'+choices[0].itemId).value,'','刷新保留本次主动清空的待选值');
 assert.equal(cold.$('#batch-visual-candidate-'+choices[1].itemId).value,choices[1].candidateId);
 assert.equal(f.envelopes.length,2);
 state=await call(base+'/batch-visual');members=state.batches[0].reviews[0].members;
 assert.equal(members[0].selection.candidateId,choices[0].candidateId);assert.equal(members[1].selection.candidateId,choices[1].candidateId);assert.notEqual(members[0].selection.referenceId,members[1].selection.referenceId);
 await call(base+'/batch-visual/select',{batchId,reviewId:review.id,selections:choices,confirmed:true,confirmationEvidence:'重复确认同一候选'});
 const opened=await call(base+'/open',{});assert.equal(opened.visualDrafts.candidates.length,2);assert.equal(opened.referencePlanning.references.length,4);
 for(const [i,choice] of choices.entries()){
  const persisted=opened.pages.find(p=>p.id===members[i].source.pageId);
  assert.equal(persisted.instances.filter(layer=>layer.versionId===choice.candidateId).length,1,'重复采用和重新打开保留同一图层');
 }
 const archive=await call(base+'/backup',{}),restored=await call('/api/project-import',{archive}),restoredId=(restored.project??restored).id;
 const copied=await call(`/api/projects/${restoredId}/batch-visual`);assert.deepEqual(copied.batches[0].reviews[0].members.map(m=>m.selection.candidateId),choices.map(c=>c.candidateId));
 assert.equal(copied.batches[0].reviews[0].members[0].callsUsed,1);
 await page.click('#batch-visual-result-b');assert.equal($('#visual-restore-input').disabled,false);$('#visual-revision').value='仅加厚领取按钮边框';await $('#visual-revision').oninput();$('#visual-same-scope').checked=true;await $('#visual-same-scope').onchange();assert.equal($('#visual-revise').disabled,false);
 await page.click('#visual-revise');assert.equal(f.envelopes.length,3);const revised=f.envelopes.at(-1);assert.equal(revised.context.approvalId,members[1].approvalId);assert.equal(revised.context.parentCandidateId,choices[1].candidateId);assert.equal(revised.context.approval.maxCalls,2);
});

test('未知图项冷重开只核对原请求，单页全部受阻时不能确认零额度总览',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'两图受控未知恢复测试'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});await new Promise(r=>setImmediate(r));
 const e=f.envelopes[0];await call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'外部结果待核对'},{authorization:`Bearer ${e.callback.token}`});
 await call(base+'/batch-visual/settings',{batchId,settings:{...settings,visualRequirements:'新的统一设置'},overrides:{}});
 await f.restart();
 const r=(await call(base+'/batch-visual/advance',{batchId,reviewId:review.id})).review;
 assert.equal(r.members[0].status,'unknown');assert.equal(r.members[0].requestId,e.requestId);assert.equal(r.members[0].input.visualRequirements,'水彩暖色');assert.equal(f.envelopes.length,2);
 const blocked=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a']})).review;
 assert.equal(blocked.members.length,0);assert.equal(blocked.totalMaxCalls,0);
 assert.equal(blocked.skippedMembers[0].priorRequestId,e.requestId);
 await assert.rejects(call(base+'/batch-visual/approve',{batchId,reviewId:blocked.id,reviewDigest:blocked.digest,confirmed:true,authorizationEvidence:'受控空总览不得批准'}),{status:409});
 const reopened=await call(base+'/open',{});assert.equal(reopened.batchVisualCreation.batches[0].settings.visualRequirements,'新的统一设置');
});

for(const cancelled of [false,true])test(`分步总览${cancelled?'结束旧批次后纳入原页并分开归档迟到结果':'只跳过未结束批次的未知页，在按钮旁核对'}`,async t=>{
 const f=await fixture(t),{call,base,batchId}=f,old=await quickBatch(f,{itemIds:['a'],advance:true});
 const [original]=f.envelopes;
 const event=(e,status,result,error)=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,error},{authorization:`Bearer ${e.callback.token}`});
 const claim=async(e,executorId)=>{
  for(const operation of ['execution-claim','execution-start'])await event(e,'running',{operation,executorId,capacity:2,coordinatorThreadId:e.targetThreadId,evidence:'模拟执行名额'});
  const {attemptId,inputDigest,parameters}=e.context;
  assert.equal((await event(e,'running',{operation:'claim-dispatch',attemptId,inputDigest,parameters})).application.dispatchGranted,true);
 };
 await claim(original,'original-worker');
 await event(original,'unknown',undefined,'已授予生图许可，等待原结果超时');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 if(cancelled){
  await page.click('#batch-tasks-button');await page.click('#batch-task-edit-'+old.id);await page.click('#batch-task-confirm-'+old.id);
 }else{await openImageImportBatch(page,batchId);await page.click('#batch-import-generate-'+batchId);}
 await useStepped(page);
 $('#batch-visual-item-b').checked=true;
 $('#batch-visual-mode').value='direct';await $('#batch-visual-mode').onchange();
 $('#batch-visual-quick-requirements').value='换用青灰石材';$('#batch-visual-quick-requirements').oninput();
 await page.click('#batch-visual-review');
 const reviews=(await call(base+'/batch-visual')).batches[0].reviews,next=reviews.at(-1);
 assert.equal(reviews.length,2,$('#batch-visual-status').textContent);
 assert.deepEqual(next.members.map(m=>m.itemId),cancelled?['a','b']:['b']);
 assert.equal(f.envelopes.length,1);
 if(!cancelled){
  assert.equal(next.skippedMembers[0].priorRequestId,original.requestId);
  const panel=$('#batch-visual-skipped');assert.match(panel.children[1].children[0].textContent,/a\.png.*等待原结果超时/);
  await page.click('#batch-visual-step-settings');assert.equal(panel.parentElement,$('#batch-visual-review').parentElement);
  assert.equal($('#batch-visual-item-a').checked,true);
  await page.click('#batch-visual-skipped-a-check');assert.equal(f.envelopes.length,1);
  await page.click('#batch-visual-step-approval');
 }
 await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');
 assert.deepEqual(f.envelopes.slice(1).map(e=>e.context.pageId),next.members.map(m=>m.source.pageId));
 if(cancelled){
  const current=f.envelopes[1];assert.notEqual(current.requestId,original.requestId);assert.notEqual(current.context.approvalId,original.context.approvalId);
  await claim(current,'new-worker');
  await completeAndReviewBatch({...f,envelopes:[current]},{review:false,alreadyStarted:true});
  const newCandidate=(await call(base)).visualDrafts.candidates.find(c=>c.requestId===current.requestId);
  await call(base+'/review-visual',comparisonReview(newCandidate));
  await call(base+'/batch-visual/select',{batchId,reviewId:next.id,selections:[{itemId:'a',candidateId:newCandidate.id}],confirmed:true,confirmationEvidence:'模拟选用新任务结果'});
  await completeAndReviewBatch({...f,envelopes:[original]},{review:false,alreadyStarted:true});
  const candidates=(await call(base)).visualDrafts.candidates;
  assert.equal(candidates.find(c=>c.requestId===original.requestId).canvasPlacement,undefined);
  const final=(await call(base+'/batch-visual')).batches[0].reviews;
  assert.equal(final[0].members[0].callsUsed,1);assert.equal(final.at(-1).members[0].callsUsed,1);
  assert.equal(final.at(-1).members[0].selection.candidateId,newCandidate.id);
 }
});

test('超时未知的原图项恢复执行后显示当前状态，保留历史错误且完成不重派或重分额度',async t=>{
 const f=await fixture(t,{timeoutMs:200}),{call,base,batchId,settings,png}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控超时后恢复原执行测试，仅一项一次'});
 const input={batchId,reviewId:review.id};
 await call(base+'/batch-visual/advance',input);await new Promise(r=>setImmediate(r));
 const e=f.envelopes[0],callback=(status,result)=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,response:'受控原执行返回',source:{host:'controlled',interface:'test',responseId:e.requestId}},{authorization:`Bearer ${e.callback.token}`});
 const execution=operation=>callback('running',{operation,executorId:'original-batch-worker',capacity:1,coordinatorThreadId:e.targetThreadId,evidence:'原执行者核对同一冻结任务，不重新派发'});
 await execution('execution-claim');
 let member;
 const deadline=Date.now()+3000;
 do{member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];if(member.status!=='unknown')await new Promise(r=>setTimeout(r,10));}while(member.status!=='unknown'&&Date.now()<deadline);
 assert.equal(member.status,'unknown');assert.match(member.error,/等待聊天初始响应超时/);
 const timeoutError=member.error,approvalId=member.approvalId;
 await execution('execution-start');
 member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];
 assert.equal(member.status,'running');assert.equal(member.error,null,'已恢复执行的当前卡片不再显示旧超时错误');
 let project=await call(base);
 assert.equal(project.visualDrafts.attempts[0].error,timeoutError,'保留原尝试的超时记录');
 assert.equal(project.visualDrafts.requests[0].error,null);
 assert.equal(member.execution.executorId,'original-batch-worker');assert.equal(member.requestId,e.requestId);
 assert.equal(member.callsUsed,0);
 await call(base+'/batch-visual/advance',input);
 await callback('running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const raw=Buffer.from(JSON.stringify({image:png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw);
 const c=e.context;
 await callback('completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(png)}});
 await call(base+'/batch-visual/advance',input);
 member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];
 assert.equal(member.status,'completed');assert.equal(member.error,null);assert.equal(member.callsUsed,1);
 assert.equal(member.approvalId,approvalId);assert.equal(member.requestId,e.requestId);assert.equal(member.candidates.length,1);assert.equal(member.selection,undefined);
 project=await call(base+'/open',{});
 assert.equal(project.visualDrafts.requests.length,1);assert.equal(project.visualDrafts.attempts.length,1);assert.equal(project.visualDrafts.approvals.length,1);assert.equal(project.visualDrafts.approvals[0].maxCalls,1);assert.equal(f.envelopes.length,1);
 assert.equal((await call(base+'/batch-visual')).batches[0].reviews[0].totalMaxCalls,1);
});

test('总览批准保存失败不允许后续提交，恢复存储后可确认同一总览',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,root,project}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a','b']})).review,file=join(root,project.id,'project.json'),backup=file+'.saved';
 await rename(file,backup);await mkdir(file);
 try{await assert.rejects(call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控保存失败测试'}),{status:500});}
 finally{await rm(file,{recursive:true});await rename(backup,file);}
 await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:review.id}),{status:409});assert.equal(f.envelopes.length,0);
 await f.restart();const state=await call(base+'/batch-visual');assert.equal(state.batches[0].reviews[0].confirmedAt,undefined);
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'存储恢复后受控明确确认'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});assert.equal(f.envelopes.length,2);
});

test('派发前保存失败的图项保留失败提示且不领取图片调用',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,root,project}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控派发前保存失败测试，仅一项一次'});
 const file=join(root,project.id,'project.json'),backup=file+'.saved';
 await rename(file,backup);await mkdir(file);
 try{await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:review.id}),{status:500});}
 finally{await rm(file,{recursive:true});await rename(backup,file);}
 const member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];
 assert.equal(member.status,'failed');assert.equal(member.error,'派发前保存失败，未领取生图执行权');assert.equal(member.callsUsed,0);assert.equal(f.envelopes.length,0);
 assert.equal((await call(base)).visualDrafts.requests.length,0);
});


test('批次候选待选迟到返回不覆盖其他批次，总览草稿按冻结范围隔离并可冷重开',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,png}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控批次隔离验证，两图各一次'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});await new Promise(r=>setImmediate(r));await completeAndReviewBatch(f);
 const members=(await call(base+'/batch-visual')).batches[0].reviews[0].members,originalIds=members.map(m=>m.approvalId);
 const another=labeledPng(png,'other');
 const other=(await call(base+'/image-import-batches',{operationId:'other',sourceKind:'files',entries:[{id:'a',name:'另一批a.png',relativePath:'另一批a.png',size:another.length}]})).batch;
 await call(base+'/image-import-items',{batchId:other.id,itemId:'a',base64:another.toString('base64')});
 await call(base+'/batch-visual/settings',{batchId:other.id,settings,overrides:{}});const otherReview=(await call(base+'/batch-visual/review',{mode:'direct',batchId:other.id,itemIds:['a']})).review;
 const storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage,nativeFocus:true});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');
 await page.click('#batch-visual-result-b');
 const setStorage=storage.set;storage.set=function(k,v){if(k.startsWith('layerscene-batch-visual-candidates-'))throw new Error('受控待选草稿保存失败');return setStorage.call(this,k,v);};
 try{await page.click('#visual-select');assert.match($('#visual-status').textContent,/受控待选草稿保存失败/);assert.equal(page.document.activeElement.id,'visual-select','待选保存失败后恢复可见重试动作焦点');assert.equal($('#visual-drafts').hidden,false);}
 finally{storage.set=setStorage;}
 await page.click('#visual-select');assert.equal($('#batch-visual-candidate-b').value,members[1].candidates[0].id);
 await page.click('#batch-visual-result-a');
 assert.equal($('#visual-range').value,'batch','候选界面显示原批次数量范围');assert.equal($('#visual-range').disabled,true);assert.match($('#visual-select').textContent,/待选.*返回总览/);assert.match($('#visual-selection').textContent,/批量总览.*待选草稿/);assert.equal($('#visual-save-input').disabled,true);assert.equal($('#visual-approve').disabled,true);
 const delayed=page.delayNextResponse({path:base+'/batch-visual?recovery=1',method:'GET'}),selecting=page.click('#visual-select');await delayed.arrived;
 await $('#visual-button').onclick();$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=other.id;await $('#visual-open-batch').onclick();
 assert.equal($('#batch-visual-creation').hidden,false);assert.equal($('#batch-visual-candidate-a').value,'');
 const otherSummary=$('#batch-visual-review-summary').textContent;
 delayed.release();await selecting;
 assert.equal($('#batch-visual-creation').hidden,false,'迟到待选不会抢回原批次候选界面');assert.equal($('#batch-visual-review-summary').textContent,otherSummary);assert.equal($('#batch-visual-candidate-a').value,'','同名成员不接收另一批候选');
 await page.click('#batch-visual-back');await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');
 assert.equal($('#batch-visual-candidate-a').value,'','已离开的候选待选未写入原草稿');assert.equal($('#batch-visual-candidate-b').value,members[1].candidates[0].id,'其他本批待选草稿保留');
 const cold=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>cold.dispose());await cold.click('#visual-button');cold.$('#visual-range').value='batch';await cold.$('#visual-range').onchange();cold.$('#visual-import-batch').value=batchId;await cold.click('#visual-open-batch');
 assert.equal(cold.$('#batch-visual-candidate-a').value,'');assert.equal(cold.$('#batch-visual-candidate-b').value,members[1].candidates[0].id);
 const state=await call(base+'/batch-visual'),original=state.batches.find(b=>b.batchId===batchId).reviews[0],newBatch=state.batches.find(b=>b.batchId===other.id).reviews[0];
 assert.equal(original.id,review.id);assert.deepEqual(original.members.map(m=>m.approvalId),originalIds);assert.ok(original.members.every(m=>!m.selection));assert.equal(newBatch.id,otherReview.id);assert.ok(newBatch.members.every(m=>!m.selection));
 const project=await call(base);assert.equal(project.visualDrafts.approvals.length,2);assert.equal(project.visualDrafts.requests.length,2);assert.equal(project.referencePlanning.requests.length,0);assert.equal(f.envelopes.length,2);
});


test('新风格默认先做可更换的代表界面，明确采用具体版本后单独确认剩余额度',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{a:{functions:'主页保留开始与设置',creationControls:{layout:'change',layoutRequirements:'开始按钮居中'}}}});
 const initial=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],representativeItemId:'b'})).review;
 assert.equal(initial.phase,'representative');assert.deepEqual(initial.members.map(m=>m.itemId),['b']);assert.deepEqual(initial.plannedItemIds,['a','b']);assert.equal(initial.totalMaxCalls,1);
 await call(base+'/batch-visual/approve',{batchId,reviewId:initial.id,reviewDigest:initial.digest,confirmed:true,authorizationEvidence:'确认代表界面一图一次'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:initial.id});await completeAndReviewBatch(f);
 const representative=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0],candidateId=representative.candidates[0].id;
 await assert.rejects(call(base+'/batch-visual/adopt',{batchId,reviewId:initial.id,candidateId,reviewDigest:initial.digest,confirmed:true,confirmationEvidence:'采用代表方向'}),{status:409});
 await call(base+'/batch-visual/select',{batchId,reviewId:initial.id,selections:[{itemId:'b',candidateId}],confirmed:true,confirmationEvidence:'明确选用代表版本'});
 await f.restart();
 await call(base+'/batch-visual/settings',{batchId,settings:{...settings,visualRequirements:'霓虹金属',functions:'后续设置'},overrides:{}});
 const adopted=await call(base+'/batch-visual/adopt',{batchId,reviewId:initial.id,candidateId,reviewDigest:initial.digest,confirmed:true,confirmationEvidence:'采用已选代表方向并审阅剩余范围'});
 const rest=adopted.review;assert.equal(rest.phase,'remaining');assert.deepEqual(rest.members.map(m=>m.itemId),['a']);assert.equal(rest.totalMaxCalls,1);assert.equal(rest.confirmedAt,undefined);assert.equal(rest.representative.candidateId,candidateId);assert.equal(rest.members[0].input.functions,'主页保留开始与设置');assert.equal(rest.members[0].input.visualRequirements,'水彩暖色');assert.equal(rest.members[0].input.creationControls.layoutRequirements,'开始按钮居中');assert.equal(rest.members[0].input.referenceBindings[0].purpose,'style');assert.equal(rest.members[0].input.structureReferenceId,(await call(base)).imageImport.batches[0].items[0].referenceId);
 assert.equal((await call(base)).visualDrafts.approvals.length,1);assert.equal(f.envelopes.length,1);
 const replay=await call(base+'/batch-visual/adopt',{batchId,reviewId:initial.id,candidateId,reviewDigest:initial.digest,confirmed:true,confirmationEvidence:'采用已选代表方向并审阅剩余范围'});assert.equal(replay.review.id,rest.id);
 await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:rest.id}),{status:409});
 await call(base+'/batch-visual/approve',{batchId,reviewId:rest.id,reviewDigest:rest.digest,confirmed:true,authorizationEvidence:'确认剩余一图一次'});await call(base+'/batch-visual/advance',{batchId,reviewId:rest.id});await call(base+'/batch-visual/advance',{batchId,reviewId:rest.id});assert.equal(f.envelopes.length,2);
 const project=await call(base);assert.equal(project.referencePlanning.requests.length,0);assert.equal(project.visualDrafts.approvals.length,2);assert.match(f.envelopes[1].context.parameters.prompt,/整体风格参考/);
});

test('分步代表界面有原请求待核对时，先展示可用的代表页供确认',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await quickBatch(f,{itemIds:['a'],advance:true});
 const [original]=f.envelopes;
 await call(`/api/visual-codex/callback/${original.requestId}`,{requestId:original.requestId,targetThreadId:original.targetThreadId,status:'unknown',error:'原代表页结果未知'},{authorization:`Bearer ${original.callback.token}`});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'representative',representativeItemId:'a'});
 assert.deepEqual(review.members.map(member=>member.itemId),['b']);
 assert.deepEqual(review.plannedSources.map(source=>source.itemId),['b']);
 assert.equal(review.skippedMembers[0].priorRequestId,original.requestId);
 assert.equal(review.totalMaxCalls,3);assert.equal(review.confirmedAt,undefined);assert.equal(f.envelopes.length,1);
});


test('批量画布默认推荐代表界面且可更换，选择直接批量后展示完整范围',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 assert.equal($('#batch-visual-mode').value,'representative');assert.equal($('#batch-visual-representative').value,'a');
 $('#batch-visual-representative').value='b';await $('#batch-visual-representative').onchange();
 await useStepped(page);await page.click('#batch-visual-edit-shared');$('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');await useStepped(page);await page.click('#batch-visual-review');
 assert.match($('#batch-visual-review-summary').textContent,/代表界面.*1 张图.*总调用上限：5/);assert.match($('#batch-visual-review-summary').textContent,/剩余.*1/);assert.equal($('#batch-visual-result-a'),null);
 await page.click('#batch-visual-step-settings');$('#batch-visual-mode').value='direct';await $('#batch-visual-mode').onchange();await useStepped(page);await page.click('#batch-visual-review');
 assert.match($('#batch-visual-review-summary').textContent,/2 张图.*总调用上限：10/);assert.equal(f.envelopes.length,0);assert.equal((await f.call(f.base)).referencePlanning.requests.length,0);
});


test('代表方向采用在画布可达，预览待选不分析，剩余预算未确认时不执行',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');
 await useStepped(page);await page.click('#batch-visual-edit-shared');$('#visual-requirements').value='水彩暖色';await page.click('#visual-settings-apply');await useStepped(page);await page.click('#batch-visual-review');await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');await completeAndReviewBatch(f);await page.advanceTimers(1500);
 assert.equal($('#batch-visual-adopt').hidden,false);assert.equal($('#batch-visual-adopt').disabled,true);
 await page.click('#batch-visual-result-a');await page.click('#visual-select');assert.equal($('#batch-visual-creation').hidden,false);assert.equal($('#batch-visual-adopt').disabled,true);
 const candidateId=$('#batch-visual-candidate-a').value;assert.ok(candidateId);assert.equal((await f.call(f.base)).referencePlanning.requests.length,0);assert.equal(f.envelopes.length,1);
 await page.click('#batch-visual-select');assert.equal($('#batch-visual-adopt').disabled,false);await page.click('#batch-visual-adopt');
 assert.match($('#batch-visual-review-summary').textContent,/剩余界面.*1 张图.*总调用上限：5/);assert.match($('#batch-visual-review-summary').textContent,/a.png · 版本 1/);assert.equal($('#batch-visual-direction').querySelector('img').src,`/api/projects/${f.project.id}/visual-images/${candidateId}`);assert.equal($('#batch-visual-advance').disabled,true);assert.equal($('#batch-visual-approve').disabled,false);assert.equal($('#batch-visual-result-a'),null);assert.ok($('#batch-visual-result-b'));assert.equal(f.envelopes.length,1);assert.equal((await f.call(f.base)).visualDrafts.approvals.length,1);
 await page.click('#batch-visual-back');assert.equal($('#workflow-panel').hidden,true);
 await page.click('#visual-button');$('#visual-range').value='batch';await $('#visual-range').onchange();$('#visual-import-batch').value=f.batchId;await page.click('#visual-open-batch');assert.match($('#batch-visual-review-summary').textContent,/剩余界面/);const previousReview=(await f.call(f.base+'/batch-visual')).batches[0].reviews.at(-1);await page.click('#batch-visual-step-settings');await useStepped(page);await page.click('#batch-visual-edit-b');$('#visual-budget').value='2';await page.click('#visual-settings-apply');await useStepped(page);await page.click('#batch-visual-review');assert.match($('#batch-visual-review-summary').textContent,/剩余界面.*1 张图.*总调用上限：2/);assert.equal($('#batch-visual-result-a'),null);await assert.rejects(f.call(f.base+'/batch-visual/approve',{batchId:f.batchId,reviewId:previousReview.id,reviewDigest:previousReview.digest,confirmed:true,authorizationEvidence:'旧总览不得重复确认'}),{status:409});await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');assert.equal(f.envelopes.length,2);assert.equal((await f.call(f.base)).referencePlanning.requests.length,0);
});


test('已有满意风格自动进入直接批量，风格选择不新增批准与分析',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});const r=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:'确认代表界面'});await call(base+'/batch-visual/advance',{batchId,reviewId:r.id});await completeAndReviewBatch(f);
 const m=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0],candidateId=m.candidates[0].id;
 await call(base+'/batch-visual/select',{batchId,reviewId:r.id,selections:[{itemId:'a',candidateId}],confirmed:true,confirmationEvidence:'选定已有满意图'});
 const {style}=await call(base+'/save-style',{operationId:'satisfied-style',name:'暖色水彩',pageId:m.source.pageId,candidateId,rules:{palette:'暖色',shape:'圆润',material:'水彩'}});
 await call(base+'/batch-visual/settings',{batchId,settings:{...settings,savedStyleId:style.id},overrides:{}});
 const direct=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b']})).review;assert.equal(direct.phase,'saved-style');assert.deepEqual(direct.members.map(m=>m.itemId),['a','b']);assert.equal(direct.totalMaxCalls,2);assert.ok(direct.members.every(m=>m.input.savedStyleId===style.id));assert.equal((await call(base)).visualDrafts.approvals.length,1);assert.equal(f.envelopes.length,1);assert.equal((await call(base)).referencePlanning.requests.length,0);

 // 当前界面范围先有一次独立设置，直接生图应采用用户刚选择的风格。
 await call(base+'/batch-visual/settings',{batchId:'current-pages',settings,overrides:{}});
 const storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage}),{$}=page;
 t.after(()=>page.dispose());
 const enter=async editor=>{
  await editor.click('#visual-button');
  const range=editor.$('#visual-range');range.value='batch';await range.onchange();
 };
 await enter(page);
 const picker=$('#batch-visual-saved-style');
 assert.ok(picker,'图片与创作要求中应提供风格选择');
 assert.equal(picker.parentElement.parentElement.id,'batch-visual-requirements');
 assert.ok(Array.from(picker.children).some(option=>option.value===style.id&&option.textContent.includes('暖色水彩')));
 picker.value=style.id;await picker.onchange();
 assert.equal($('#batch-visual-mode').value,'saved-style');
 assert.match($('#batch-visual-style-preview').querySelector('img').src,new RegExp('/global-styles/'+style.id+'/image'));
 $('#batch-visual-quick-requirements').value='';$('#batch-visual-quick-requirements').oninput();
 assert.equal(f.envelopes.length,1);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>reopened.dispose());
 await enter(reopened);
 assert.equal(reopened.$('#batch-visual-saved-style').value,style.id);
 await reopened.click('#batch-visual-generate');
 const quick=(await call(base+'/batch-visual')).batches.find(b=>b.batchId==='current-pages').reviews.at(-1);
 assert.equal(quick.phase,'saved-style');
 assert.equal(quick.totalMaxCalls,10);
 assert.equal(quick.members.length,2);
 assert.ok(quick.members.every(member=>member.input.savedStyleId===style.id&&member.input.visualRequirements===''));
 await reopened.waitFor(()=>f.envelopes.length===3,'两张选中的界面提交已保存风格');
 for(const {context} of f.envelopes.slice(1)){
  assert.equal(context.savedStyle.id,style.id);
  assert.deepEqual(context.styleReferences.map(reference=>reference.sha256),style.references.map(reference=>reference.sha256));
  assert.match(context.parameters.prompt,/水彩/);
  assert.match(context.parameters.prompt,/只借鉴配色、材质、边框和字形/);
 }
});

test('批量核对勾选原图与业务状态，取消后仅为选中界面创建可重开的原请求',async t=>{
 const f=await fixture(t,{businessStates:{a:'可领取',b:'已领取'}}),{base,call,batchId}=f,storage=new Map();
 const open=async()=>{
  const editor=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>editor.dispose());
  await editor.click('#visual-button');
  const range=editor.$('#visual-range');range.value='batch';await range.onchange();
  return editor;
 };
 const page=await open(),{$}=page;
 const [a,b]=(await call(base)).imageImport.batches[0].items;
 const selected=$('#batch-visual-item-'+a.pageId).parentElement.parentElement;
 assert.match(selected.querySelector('label').textContent,/可领取/);
 assert.equal(selected.querySelector('img').src,base+'/references/'+a.referenceId);
 $('#visual-import-batch').value=batchId;await page.click('#visual-open-batch');
 assert.match($('#batch-visual-item-b').parentElement.textContent,/已领取/);
 const exclude=$('#batch-visual-item-b');exclude.checked=false;await exclude.onchange();
 const text=$('#batch-visual-quick-requirements');text.value='纸雕水彩';text.oninput();
 await page.click('#batch-visual-back');
 assert.equal(f.envelopes.length,0);
 const reopened=await open();reopened.$('#visual-import-batch').value=batchId;await reopened.click('#visual-open-batch');
 assert.equal(reopened.$('#batch-visual-item-b').checked,false);
 await reopened.click('#batch-visual-generate');
 await reopened.waitFor(()=>f.envelopes.length===1,'仅勾选可领取界面');
 assert.equal(f.envelopes[0].context.pageId,a.pageId);
 assert.equal((await call(base+'/batch-visual')).batches[0].reviews[0].members[0].source.businessState,'可领取');
 assert.ok(!(await call(base)).visualDrafts.approvals.some(entry=>entry.pageId===b.pageId));
 await completeAndReviewBatch(f,{review:false});
 const history=await open();history.$('#visual-import-batch').value=batchId;await history.click('#visual-open-batch');
 assert.equal(history.$('#batch-visual-review-summary').hidden,false);
 assert.match(history.$('#batch-visual-review-summary').textContent,/总调用上限：5.*次数用完/);
 const record=history.$('#batch-visual-record-a');
 assert.match(record.querySelector('p').textContent,/纸雕水彩/);
 assert.equal(record.querySelector('img').src,base+'/image-import-source/'+batchId+'?itemId=a');
 assert.ok(history.$('#batch-visual-original-a-check'));
 await history.click('#batch-visual-original-a-check');
 await history.click('#batch-visual-result-a');
 assert.equal(history.$('#visual-drafts').hidden,false);
 await history.click('#visual-back');
 assert.equal(history.$('#batch-visual-creation').hidden,false);
 assert.equal(f.envelopes.length,1);
});

test('批量核对更换代表界面与余图范围，重新生成总览后才能确认新范围',async t=>{
 const f=await fixture(t,{imageCount:3}),{call,base,batchId}=f;
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await openImageImportBatch(page,batchId);await page.click('#batch-import-generate-'+batchId);
 await useStepped(page);
 const requirements=$('#batch-visual-quick-requirements');requirements.value='暗色漆器';requirements.oninput();
 assert.match($('#batch-visual-quick-budget-hint').textContent,/先试做 1 张.*最多生图 5 次.*次数用完/);
 await page.click('#batch-visual-review');await page.click('#batch-visual-step-settings');
 const representative=$('#batch-visual-representative');representative.value='b';await representative.onchange();
 assert.equal($('#batch-visual-step-approval').disabled,true);
 const old=(await call(base+'/batch-visual')).batches[0].reviews.at(-1);
 await page.click('#batch-visual-review');
 await assert.rejects(call(base+'/batch-visual/approve',{batchId,reviewId:old.id,reviewDigest:old.digest,confirmed:true,authorizationEvidence:'另一窗口核对原范围'}),{status:409});
 await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');
 await completeAndReviewBatch(f);await page.advanceTimers(1500);
 await page.click('#batch-visual-result-b');await page.click('#visual-select');
 await page.click('#batch-visual-select');await page.click('#batch-visual-adopt');
 assert.match($('#batch-visual-review-summary').textContent,/剩余界面.*2 张图.*b.png · 版本 1/);
 await page.click('#batch-visual-step-settings');
 assert.equal($('#batch-visual-return-quick').hidden,true);
 const exclude=$('#batch-visual-item-source-2');exclude.checked=false;await exclude.onchange();
 assert.equal($('#batch-visual-step-approval').disabled,true);
 await page.click('#batch-visual-review');
 assert.match($('#batch-visual-review-summary').textContent,/剩余界面.*1 张图.*总调用上限：5/);
 assert.equal(f.envelopes.length,1);
 const review=(await call(base+'/batch-visual')).batches[0].reviews.at(-1);
 assert.deepEqual(review.members.map(m=>m.itemId),['a']);
 assert.equal(review.members[0].input.structureReferenceId,(await call(base)).imageImport.batches[0].items[0].referenceId);
 assert.equal(review.members[0].input.referenceBindings.at(-1).referenceId,review.representative.referenceId);
 await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');
 assert.equal(f.envelopes.length,2);
 assert.equal(f.envelopes[1].context.pageId,review.members[0].source.pageId);
});

test('批量核对只替换原窗口已打开的总览，保留并发建立的独立范围',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await openImageImportBatch(page,batchId);await page.click('#batch-import-generate-'+batchId);
 await useStepped(page);
 const exclude=$('#batch-visual-item-a');exclude.checked=false;await exclude.onchange();
 const mode=$('#batch-visual-mode');mode.value='direct';await mode.onchange();
 await call(base+'/batch-visual/settings',{batchId,settings,itemIds:['a']});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a'],mode:'direct'});
 await page.click('#batch-visual-review');
 assert.match($('#batch-visual-review-summary').textContent,/直接批量.*1 张图/);
 const approved=await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'另一窗口只确认首页'});
 assert.deepEqual(approved.review.members.map(m=>m.itemId),['a']);
 assert.equal(f.envelopes.length,0);
});

function layoutPng(icon){
 const width=icon?14:96,height=icon?14:60,head=Buffer.alloc(13);
 head.writeUInt32BE(width);head.writeUInt32BE(height,4);head[8]=8;head[9]=6;
 const pixels=Buffer.alloc((width*4+1)*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const mark=Math.abs(x-(icon?6:44))+Math.abs(y-(icon?6:25))<=6;
  pixels.writeUInt32BE(mark?(icon?0x22abccff:0xe24477ff):icon?0:0xf2f2f2ff,y*(width*4+1)+1+x*4);
 }
 function chunk(type,bytes){
  const size=Buffer.alloc(4),data=Buffer.concat([Buffer.from(type),bytes]),crc=Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);crc.writeUInt32BE(crc32(data));
  return Buffer.concat([size,data,crc]);
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

async function misalignedLayers(t){
 const f=await fixture(t,{structure:layoutPng(false)}),{call,base,batchId}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:f.settings});
 const {review}=await call(base+'/batch-visual/review',{batchId,itemIds:['a','b'],mode:'representative',representativeItemId:'a'});
 const target={batchId,reviewId:review.id};
 await call(base+'/batch-visual/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控布局核对'});
 await call(base+'/batch-visual/advance',target);
 await completeAndReviewBatch(f,{review:false,items:{layout:{status:'failed',evidence:'位置偏离',revisionInstruction:'恢复原位置'}}});
 const [member]=(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 const candidateId=member.candidates[0].id,pageId=member.source.pageId;
 const project=await call(base+'/import',{pageId,name:'菱形',png:layoutPng(true).toString('base64')});
 const icon=project.pages.find(p=>p.id===pageId).instances.at(-1);
 return {f,project,icon,pageId,route:base+'/pages/'+pageId+'/layer-layout-review',input:{revision:project.revision,candidateId}};
}

test('分层纠偏按结构参考识别不同配色的透明轮廓，预览不改工程',async t=>{
 const {f:{call,base},icon,route,input}=await misalignedLayers(t);
 const before=await call(base),result=await call(route+'/preview',input);
 assert.equal(result.matches.length,1);
 assert.equal(result.matches[0].instanceId,icon.id);
 assert.deepEqual(result.matches[0].before,{x:0,y:0});
 assert.deepEqual(result.matches[0].after,{x:38,y:19});
 assert.deepEqual(await call(base),before);
});

test('分层纠偏确认后只调整核对过的图层，重开保留复验与独立审核，布局变化后提示复验失效',async t=>{
 const {f,project,icon,pageId,route,input}=await misalignedLayers(t);
 const {call,base}=f;
 const {previewDigest}=await call(route+'/preview',input);
 const confirm={...input,previewDigest,confirmed:true};
 await assert.rejects(call(route+'/apply',{...confirm,confirmed:false}),{status:400});
 await assert.rejects(call(route+'/apply',{...confirm,previewDigest:'旧预览'}),{status:409});
 await call(route+'/apply',confirm);
 await assert.rejects(call(route+'/apply',confirm),{status:409});
 await f.restart();
 const opened=await call(base),page=opened.pages.find(p=>p.id===pageId);
 assert.deepEqual(page.instances,[{...icon,x:38,y:19}]);
 assert.deepEqual(opened.pages.filter(p=>p.id!==pageId),project.pages.filter(p=>p.id!==pageId));
 assert.deepEqual(opened.visualDrafts.candidates,project.visualDrafts.candidates);
 assert.deepEqual(opened.visualDrafts.attempts,project.visualDrafts.attempts);
 const task=async()=>(await call(base+'/task-recovery')).tasks.find(t=>t.requestId===project.visualDrafts.candidates[0].requestId);
 const receipt=(await task()).layerLayoutReview;
 assert.equal(receipt.status,'confirmed');
 assert.equal(receipt.savedRevision,opened.revision);
 assert.equal(receipt.requestId,project.visualDrafts.candidates[0].requestId);
 assert.equal(receipt.candidateId,input.candidateId);
 assert.match((await task()).reason,/未通过/);
 const snapshot=await call(base+'/prepare-export',{pageId,revision:opened.revision});
 assert.equal(snapshot.quality.status,'unreviewed');
 assert.equal(snapshot.layerLayoutReview.status,'confirmed');
 const changed=await call(base+'/transform',{pageId,instanceId:icon.id,changes:{y:21}});
 assert.equal((await task()).layerLayoutReview.status,'stale');
 assert.equal((await call(base+'/prepare-export',{pageId,revision:changed.revision})).layerLayoutReview.status,'stale');
});

test('工程分层纠偏可取消、确认、已对齐时登记，任务和导出单列分层结果',async t=>{
 const {f,project,pageId}=await misalignedLayers(t);
 const {base,call}=f;
 await call(base+'/save',{expectedRevision:project.revision});
 const origin=f.origin+'/?'+new URLSearchParams({projectId:project.id,pageId,view:'layers'});
 const ui=await openEditorPage({origin,projectId:project.id,previewPng:f.png.toString('base64')});
 t.after(()=>ui.dispose());
 assert.equal(ui.$('#layer-layout-review')?.hidden,false);
 await ui.click('#layer-layout-review');
 assert.match(ui.$('#layer-layout-details').children[0]?.textContent??ui.$('#layer-layout-status').textContent,/38.*19/);
 await ui.click('#layer-layout-cancel');
 assert.equal((await call(base)).revision,project.revision);
 await ui.click('#layer-layout-review');
 await ui.click('#layer-layout-apply');
 assert.equal(ui.$('#layer-layout-dialog').open,false);
 await ui.click('#layer-layout-review');
 assert.match(ui.$('#layer-layout-details').children[0]?.textContent??ui.$('#layer-layout-status').textContent,/已对齐/);
 await ui.click('#layer-layout-apply');
 assert.equal((await call(base)).editorDirty,false);
 await ui.click('#canvas-edit-return');
 await ui.click('#task-recovery-button');
 assert.match(ui.$('#task-layer-review-'+project.visualDrafts.candidates[0].requestId)?.textContent,/分层复验已确认/);
 await ui.click('#task-recovery-back');
 await ui.click('#export-button');
 assert.match(ui.$('#export-layer-review').textContent,/分层复验已确认/);
 assert.match(ui.$('#export-quality').textContent,/待审核/);
 assert.match(ui.$('#export-layer-review').textContent,/原生图审核未通过.*新增生图 0 次/);
});

test('分层纠偏拒绝错页或旧候选、锁定图层和过时预览，旧工程可继续编辑',async t=>{
 const {f:{call,base},project,pageId,icon,route,input}=await misalignedLayers(t);
 const {previewDigest}=await call(route+'/preview',input);
 const other=project.pages.find(page=>page.id!==pageId);
 await assert.rejects(call(route.replace(pageId,other.id)+'/preview',input),{status:409});
 await assert.rejects(call(route+'/preview',{...input,candidateId:randomUUID()}),{status:409});
 const locked=await call(base+'/layers',{pageId,ids:[icon.id],action:'lock',locked:true});
 await assert.rejects(call(route+'/apply',{...input,previewDigest,confirmed:true}),{status:409});
 const retry={...input,revision:locked.revision};
 const preview=await call(route+'/preview',retry);
 assert.deepEqual(preview.matches,[]);
 assert.match(preview.skipped.find(item=>item.instanceId===icon.id).reason,/锁定/);
 await assert.rejects(call(route+'/apply',{...retry,previewDigest:preview.previewDigest,confirmed:true}),{status:409});
 assert.deepEqual((await call(base)).pages,locked.pages);
 const legacy=await call('/api/projects',{name:'手工工程',width:160,height:90});
 const path='/api/projects/'+legacy.id;
 await assert.rejects(call(path+'/pages/'+legacy.pages[0].id+'/layer-layout-review/preview',{...input,revision:legacy.revision}),{status:409});
 const updated=await call(path+'/text',{content:'仍能编辑'});
 assert.equal(updated.pages[0].instances[0].content,'仍能编辑');
});

test('分层纠偏冻结本次选定的修订，原任务可追溯，其他分支及后续请求各自核对',async t=>{
 const {f,project,pageId,route,input}=await misalignedLayers(t);
 const {call,base}=f;
 const original=project.visualDrafts.candidates[0];
 const referenceId=project.visualDrafts.approvals[0].input.structureReference.id;
 async function revise(description){
  const saved=await call(base+'/visual-input',{pageId,revisionOf:original.id,visualRequirements:description,referenceBindings:[{referenceId,purpose:'layout',scope:'整个界面'}]});
  const inputDigest=saved.visualDrafts.pageInputs[pageId].digest;
  const approved=await call(base+'/approve-visual',{pageId,inputDigest,scope:'调整图标',maxCalls:1,stopCondition:'取得一份返回后停止',actor:'user',purpose:'validation',authorizationEvidence:'受控修订记录'});
  const binding=await call('/api/visual-codex/binding');
  const context={projectId:project.id,pageId,inputDigest,approvalId:approved.visualDrafts.approvals.at(-1).id};
  await call('/api/visual-codex/requests',{requestId:randomUUID(),targetThreadId:binding.targetThreadId,text:'提交已确认修订',context},{'X-LayerScene-Session':binding.sessionToken});
  await completeAndReviewBatch({...f,envelopes:f.envelopes.slice(-1)},{review:false,items:{requirements:{status:'failed',evidence:'偏离布局',revisionInstruction:'按原图对齐'}}});
  const current=await call(base),candidate=current.visualDrafts.candidates.at(-1);
  assert.equal(candidate.canvasReview.status,'failed');
  return candidate;
 }
 const selected=await revise('只将图标上移'),sibling=await revise('只将图标左移');
 const check={...input,revision:(await call(base)).revision,revisionCandidateId:selected.id};
 const {previewDigest}=await call(route+'/preview',check);
 await call(route+'/apply',{...check,previewDigest,confirmed:true});
 const later=await revise('复验之后的新分支');
 const {tasks}=await call(base+'/task-recovery');
 const status=c=>tasks.find(t=>t.requestId===c.requestId).layerLayoutReview?.status;
 assert.equal(status(original),'confirmed');
 assert.equal(status(selected),'confirmed');
 assert.equal(status(sibling),undefined);
 assert.equal(status(later),undefined);
});

test('分层纠偏已经确认的素材离线时导出明确提示复验依据缺失',async t=>{
 const {f,project,icon,pageId,route,input}=await misalignedLayers(t);
 const {call,base}=f;
 const {previewDigest}=await call(route+'/preview',input);
 const saved=await call(route+'/apply',{...input,previewDigest,confirmed:true});
 const asset=join(f.root,project.id,project.versions.find(v=>v.id===icon.versionId).originalFile);
 await rename(asset,asset+'.offline');
 const snapshot=await call(base+'/prepare-export',{pageId,revision:saved.revision});
 assert.equal(snapshot.quality.status,'partial');
 assert.equal(snapshot.layerLayoutReview.status,'missing');
});
