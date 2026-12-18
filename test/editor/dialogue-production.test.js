import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {fillVisualReview} from '../../test-support/visual-review.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';

const result={advice:['顶部显示签到进度，采用浅蓝色纸张。'],questions:[]};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t,{setup,componentOptions,projectFileIO,codexOptions,onAnalysis}={}){
 const root=await mkdtemp(join(tmpdir(),'layerscene-dialogue-production-'));
 const deliveries=[];
 const analyses=[];
 let active;
 const remote=controlledSubscription({responses:async(_,options)=>{
  analyses.push(JSON.parse(options.body));
  await onAnalysis?.(analyses.at(-1));
  const type='response.completed',response={id:'resp_plan',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]};
  return new Response(`event: ${type}\ndata: ${JSON.stringify({type,response})}\n\n`,{headers:{'content-type':'text/event-stream'}});
 }});
 async function start(){
  if(active){active.closeAllConnections();await new Promise(resolve=>active.close(resolve));}
  const {server,origin}=await startTestServer(()=>createEditorServer({service:new ProjectService(join(root,'projects'),{projectFileIO}),
   componentOptions,codex:{routing:false,...codexOptions,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控制作边界',async submit(envelope){deliveries.push(envelope);return {};}}},
   subscriptionOptions:{...remote.options,privateDirectory:join(root,'private')}}));
  active=server;
  const html=await(await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  const request=(path,body,headers)=>fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});
  async function api(path,body,headers){const response=await request(path,body,headers);assert.ok(response.ok,await response.clone().text());return response.json();}
  return {origin,api,request};
 }
 t.after(async()=>{if(active){active.closeAllConnections();await new Promise(resolve=>active.close(resolve));}await rm(root,{recursive:true,force:true,maxRetries:5});});
 const first=await start();
 const project=await first.api('/api/projects',{name:'签到交接',width:360,height:640});
 const base='/api/projects/'+project.id,path=base+'/project-dialogue',pageId=project.pages[0].id;
 await first.api('/api/subscription/authorize',{addAccount:true});
 const callback=await remote.callback();
 assert.equal(callback.status,200,await callback.text());
 await first.api('/api/subscription/check',{});
 await setup?.({...first,project,base,path,pageId,deliveries});
 const {context}=await first.api(path);
 await first.api(path,{operationId:'sign-in-plan',pageId,expectedPageDigest:context.pageDigest,text:'设计每日签到页面。'});
 for(let i=0;i<300;i++){
  const {revisions}=await first.api(path);
  if(revisions.length)return {...first,start,deliveries,analyses,project,base,path,pageId,revisionId:revisions[0].id};
  await delay(30);
 }
 assert.fail('分析方案未保存');
}

test('工程对话原视觉稿冷重开先核对未领取的原许可，失败返回补存同一原图',async t=>{
 let failCandidateSave=false;
 const f=await fixture(t,{projectFileIO:{async writeFile(path,bytes){
  if(failCandidateSave&&JSON.parse(bytes).visualDrafts?.candidates.length)throw Object.assign(new Error('受控候选保存失败'),{code:'EIO'});
  return writeFile(path,bytes);
 }}});
 const {pageId}=f,requestId='cold-original-visual';
 const {visualDrafts}=await f.api(f.base+'/visual-input',{pageId,width:360,height:640,functions:'每日签到',visualRequirements:'蓝灰底色'});
 const inputDigest=visualDrafts.input.digest;
 const {approvals}= (await f.api(f.base+'/approve-visual',{inputDigest,scope:'整体视觉稿',maxCalls:1,stopCondition:'一次即停',actor:'user',purpose:'production',authorizationEvidence:'受控批准'})).visualDrafts;
 const {intent}=await f.api(f.path+'/production',{operationId:'cold-visual-intent',kind:'visual',source:'result-button',revisionId:f.revisionId,pageId});
 const draft=f.base+'/pending-drafts/'+intent.id;
 await f.api(f.base+'/pending-drafts',{productionIntentId:intent.id,role:'planning',operation:{path:'/api/visual-codex/requests',
  input:{requestId,targetThreadId:'00000000-0000-0000-0000-000000000001',text:'制作冻结范围内的签到整体视觉稿',context:{projectId:f.project.id,pageId,inputDigest,approvalId:approvals[0].id}}}});
 const review=await f.api(draft+'/review',{confirmed:true});
 await f.api(draft+'/submit',{confirmed:true,revision:review.draft.revision});
 assert.equal(f.deliveries.length,1);
 const envelope=f.deliveries[0],context=envelope.context;
 const claim={operation:'claim-dispatch',attemptId:context.attemptId,inputDigest,parameters:context.parameters};
 const callback=(server,status,result)=>server.request('/api/visual-codex/callback/'+requestId,{requestId,targetThreadId:envelope.targetThreadId,status,result,
  ...(status==='completed'?{response:'受控原图',source:{host:'controlled',interface:'test',responseId:requestId}}:{})},{Authorization:'Bearer '+envelope.callback.token});
 const reopen=async()=>{const server=await f.start();await server.api(f.base+'/open',{});return server;};
 let server=await reopen();
 let [task]=(await server.api(f.path)).production[0].tasks;
 assert.equal(task.state,'interrupted');
 assert.deepEqual(task.budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:0,remainingCalls:1});
 const blocked=await callback(server,'running',claim);
 assert.equal(blocked.status,409,await blocked.clone().text());
 const page=await openEditorPage({origin:server.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 await page.click('#project-dialogue-production-resume-'+requestId);
 assert.equal((await (await callback(server,'running',claim)).json()).application.dispatchGranted,true);
 assert.equal((await (await callback(server,'running',claim)).json()).application.dispatchGranted,false);

 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const raw=Buffer.from(JSON.stringify({image:'data:image/png;base64,'+png.toString('base64')}));
 await writeFile(context.storage.rawResultPath,raw,{flag:'wx'});
 const returned={projectId:f.project.id,pageId,inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,
  rawResultPath:context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}};
 failCandidateSave=true;
 assert.equal((await callback(server,'completed',returned)).status,500);
 server=await reopen();
 failCandidateSave=false;
 [task]=(await server.api(f.path)).production[0].tasks;
 assert.equal(task.state,'save_failed');
 assert.equal(task.budget.remainingCalls,0);
 const resumedPage=await openEditorPage({origin:server.origin,projectId:f.project.id});
 t.after(()=>resumedPage.dispose());
 if(!resumedPage.$('#project-onboarding').hidden)await resumedPage.click('#project-onboarding-later');
 await resumedPage.click('#project-dialogue-button');
 await resumedPage.click('#project-dialogue-production-save-'+requestId);
 [task]=(await server.api(f.path)).production[0].tasks;
 assert.equal(task.requestId,requestId);
 assert.equal(task.approvalId,approvals[0].id);
 assert.equal(task.candidate.sha256,hash(png));
 assert.equal(task.budget.usedCalls,1);
 assert.equal(task.budget.remainingCalls,0);
 assert.equal(f.deliveries.length,1);
 assert.equal(f.analyses.length,1);
});

test('工程对话明确按方案制作，沿原制作审批进入审阅并在保存重开后保留原要求',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 await page.click('#project-dialogue-follow-'+f.revisionId);
 page.$('#project-dialogue-input').value='按方案制作';
 await page.click('#project-dialogue-submit');
 const state=await f.api(f.path);
 assert.equal(state.production.length,1);
 const {intent,handoff}=state.production[0];
 assert.equal(intent.revisionId,f.revisionId);
 assert.equal(intent.text,'按方案制作');
 assert.equal(intent.source,'message');
 assert.equal(intent.context.pageId,f.pageId);
 assert.equal(handoff,null);
 assert.equal(f.analyses.length,1);
 assert.equal(f.deliveries.length,0);
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 assert.deepEqual((await reopened.api(f.path)).production[0].intent,intent);
});

async function fixtureComponentHandoff(t,options={}){
 let source;
 let f=await fixture(t,{...options,async setup(f){
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
  const uploaded=await f.api(f.base+'/references',{name:'签到原图.png',role:'structure',png:png.toString('base64')});
  source=uploaded.referencePlanning.references[0];
  await f.api(f.base+'/continuous-analysis',{pageId:f.pageId,referenceIds:[source.id],visualBasis:{mode:'uploaded',referenceId:source.id},instructions:'看图核对签到底板'});
  const request=f.deliveries[0];
  await f.api('/api/planning-codex/callback/'+request.requestId,{requestId:request.requestId,targetThreadId:request.targetThreadId,status:'completed',
   response:'受控外部观察',source:{host:'controlled',interface:'test',responseId:request.requestId},
   result:{projectId:f.project.id,pageId:f.pageId,inputDigest:request.context.inputDigest,
    rows:[{id:'C01',name:'底板',description:'签到底板，排除普通文字',outputType:'透明PNG',englishName:'plate'},
     {id:'C02',name:'图标',description:'独立签到图标，排除普通文字',outputType:'透明PNG',englishName:'icon'}],
    ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],
    observations:[{componentId:'C01',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[0,0,80,48],
     includes:'底板',excludes:'普通文字',evidence:'受控的原图观察结果',observationMethod:'actual-image-review',status:'observed'},
     {componentId:'C02',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[80,0,160,48],
      includes:'图标',excludes:'普通文字',evidence:'受控的原图观察结果',observationMethod:'actual-image-review',status:'observed'}]}},
   {Authorization:'Bearer '+request.callback.token});
 }});
 const {draft}=await f.api(f.base+'/continuous-state/'+f.pageId);
 const componentIds=options.componentIds??['C01','C02'];
 const approved=await f.api(f.base+'/approve-plan',{digest:draft.digest,componentIds,route:'transparent-first-v3',maxCalls:componentIds.length,
  memberBudgets:componentIds.map(componentId=>({componentId,maxCalls:1})),stopCondition:'逐件一次，合格即停',actor:'user',purpose:'production'});
 const approval=approved.referencePlanning.approvals[0];
 const state=await f.api(f.base+'/continuous-state/'+f.pageId);
 const {members,blockedComponentIds,newComponentIds}=state.scope;
 f={...f,...await options.beforeProduction?.(f)};
 const {intent}=await f.api(f.path+'/production',{operationId:'component-handoff',source:'result-button',kind:'components',revisionId:f.revisionId,pageId:f.pageId});
 const pending=f.base+'/pending-drafts';
 const operation={path:f.base+'/continuous-create',input:{pageId:f.pageId,listDigest:draft.digest,expectedPageDigest:state.pageDigest,
  expectedScope:{members:members.filter(m=>componentIds.includes(m.componentId)),blockedComponentIds:blockedComponentIds.filter(id=>componentIds.includes(id)),
   newComponentIds:newComponentIds.filter(id=>componentIds.includes(id))},componentIds,maxCalls:0,memberBudgets:[],
  productionReview:fixtureProductionReview(draft,{coverage:componentIds.length===draft.rows.length?'full':'partial'})}};
 await f.api(pending,{productionIntentId:intent.id,role:'editing',operation});
 const reviewed=await f.api(pending+'/'+intent.id+'/review',{confirmed:true});
 assert.equal(reviewed.canStart,true,JSON.stringify(reviewed.changes));
 assert.equal(reviewed.summary.productionHandoff.input.listDigest,draft.digest);
 assert.equal(reviewed.summary.productionHandoff.input.basis.references[0].sha256,source.sha256);
 assert.equal(reviewed.summary.productionHandoff.approvals[0].id,approval.id);
 const submitted=await f.api(pending+'/'+intent.id+'/submit',{confirmed:true,revision:reviewed.draft.revision});
 assert.equal(submitted.draft.stage,'submitted',JSON.stringify(submitted));
 assert.equal(f.deliveries.filter(record=>record.context.kind==='component-generation').length,1);
 const entry=(await f.api(f.path)).production[0];
 assert.equal(entry.tasks.length,1);
 assert.equal(entry.tasks[0].approvalId,approval.id);
 assert.equal(entry.tasks[0].requestId,submitted.result.batch.members[0].requestId);
 assert.equal(entry.batches[0].batchId,submitted.result.batch.id);
 return {f,entry,approval,intent,submitted};
}

test('按方案制作组件时引用原清单、源图与逐件批准，并将原请求显示在对话',async t=>{
 const {f,entry,approval,intent,submitted}=await fixtureComponentHandoff(t);
 const requestId=entry.tasks[0].requestId;
 const control=(action)=>({stage:'component',requestId,action,operationId:action+'-cold-component'});
 await f.api(f.base+'/task-control',control('pause'));
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const before=(await reopened.api(f.path)).production[0].tasks[0];
 assert.equal(before.state,'paused');
 await reopened.api(f.base+'/task-control',control('resume'));
 const after=(await reopened.api(f.path)).production[0].tasks[0];
 assert.equal(after.state,'queued');
 assert.equal(after.approvalId,approval.id);
 assert.deepEqual(after.budget,before.budget);
 assert.equal(f.deliveries.filter(record=>record.context.kind==='component-generation').length,1);

 const cold=await f.start();
 await cold.api(f.base+'/open',{});
 const first=f.deliveries.find(record=>record.requestId===requestId),batchId=entry.batches[0].batchId;
 await cold.api('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:first.targetThreadId,status:'failed',error:'受控原制作未调用即结束'},
  {Authorization:'Bearer '+first.callback.token});
 await delay(250);
 assert.equal(f.deliveries.filter(record=>record.context.kind==='component-generation').length,1,'接收原终态后等待明确继续批次');
 assert.equal((await cold.api(f.path)).production[0].tasks[0].state,'failed');
 await cold.api(f.base+'/advance-assembly',{batchId,enabled:true});
 const second=f.deliveries.filter(record=>record.context.kind==='component-generation').at(-1);
 assert.equal(second.context.componentId,'C02');
 assert.equal(second.requestId,submitted.result.batch.members[1].requestId);
 assert.equal(second.context.dialogueProductionIntentId,intent.id);
 assert.deepEqual((await cold.api(f.path)).production[0].tasks.map(task=>task.requestId),[requestId,second.requestId]);
 const nextCold=await f.start();
 await nextCold.api(f.base+'/open',{});
 assert.equal((await nextCold.api(f.path)).production[0].tasks[1].state,'interrupted');
});

test('冷重开后继续已领取组件，先保留暂停，核对原执行者后沿原批准恢复',async t=>{
 const {f,entry}=await fixtureComponentHandoff(t,{codexOptions:{componentExecution:true,
  async verifyTaskRecovery({proof,challenge}){
   if(proof.callId==='controlled-owner-completed')return {operationId:challenge.operationId,digest:challenge.digest,
    executorId:challenge.original.executorId,status:'completed',nativeEvidence:{callId:proof.callId}};
   return null;
  }
 }});
 const requestId=entry.tasks[0].requestId,original=f.deliveries.find(item=>item.requestId===requestId);
 const taskId=original.context.id,coordinatorThreadId=original.targetThreadId,executorId='/root/controlled-suite-owner';
 const imageCoordinationId=original.context.imageCoordinationId;
 const callback=(server,result)=>server.request('/api/component-codex/callback/'+requestId,
  {requestId,targetThreadId:coordinatorThreadId,status:'running',result},{Authorization:'Bearer '+original.callback.token});
 const claim=await callback(f,{operation:'execution-claim',taskId,coordinatorThreadId,executorId,forkTurns:'none',
  delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控边界的唯一执行者'}});
 assert.equal(claim.status,200,await claim.clone().text());
 assert.equal((await claim.json()).application.executionGranted,true);
 const started=await callback(f,{operation:'execution-start',taskId,coordinatorThreadId,executorId,imageCoordinationId,evidence:'受控开始回执'});
 assert.equal(started.status,200,await started.clone().text());
 await f.api(f.base+'/task-control',{stage:'component',requestId,action:'pause',operationId:'pause-claimed-component'});
 await f.api(f.base+'/save',{});
 const restarted=await f.start();
 await restarted.api(f.base+'/open',{});
 const page=await openEditorPage({origin:restarted.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 await page.click('#project-dialogue-resume-'+requestId);
 const read=async()=> (await restarted.api(f.path)).production[0].tasks[0];
 const waiting=await read();
 assert.equal(waiting.control.state,'paused');
 assert.equal(waiting.continuation.status,'awaiting_owner_check');
 assert.equal(waiting.budget.usedCalls,0);
 const challenge=waiting.continuation.challenge;
 const result={operation:'execution-reconcile',taskId,coordinatorThreadId,executorId,imageCoordinationId,runId:challenge.original.runId,
  proof:{operationId:challenge.operationId,digest:challenge.digest}};
 assert.equal((await callback(restarted,result)).status,409);
 assert.equal((await read()).control.state,'paused');
 result.proof.callId='controlled-owner-completed';
 const receipt=await callback(restarted,result);
 assert.equal(receipt.status,200,await receipt.clone().text());
 const applied=(await receipt.json()).application;
 assert.equal(applied.ownerContinuation.target,executorId);
 assert.equal(applied.ownerContinuation.imageCallsAuthorized,false);
 assert.equal((await read()).control.state,'active');
 assert.deepEqual((await read()).budget,waiting.budget);
 assert.equal(f.deliveries.filter(item=>item.context.kind==='component-generation').length,1);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const saved=(await reopened.api(f.path)).production[0].tasks[0];
 assert.equal(saved.control.state,'active');
 assert.equal(saved.continuation.original.executorId,executorId);
});

test('组件领取等待较早分析时保存等待依据，暂停后继续只唤醒原制作',async t=>{
 let release,started;
 const waiting=new Promise(resolve=>{release=resolve;}),active=new Promise(resolve=>{started=resolve;});
 t.after(()=>release());
 const {f,entry}=await fixtureComponentHandoff(t,{codexOptions:{componentExecution:true},
  async onAnalysis(body){if(JSON.stringify(body.input).includes('before-component')){started();await waiting;}},
  async beforeProduction(f){
   const {context}=await f.api(f.path);
   await f.api(f.path,{operationId:'before-component',pageId:f.pageId,expectedPageDigest:context.pageDigest,text:'before-component'});
   await active;
  }
 });
 const requestId=entry.tasks[0].requestId,original=f.deliveries.find(item=>item.requestId===requestId),executorId='/root/controlled-queued-owner';
 const claim={operation:'execution-claim',taskId:original.context.id,coordinatorThreadId:original.targetThreadId,executorId,forkTurns:'none',
  delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控原制作执行者'}};
 const callback=()=>f.api('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:original.targetThreadId,status:'running',result:claim},
  {Authorization:'Bearer '+original.callback.token});
 const queued=await callback();
 assert.equal(queued.application.executionGranted,false);
 assert.match(queued.application.message,/较早订阅分析/);
 let task=(await f.api(f.path)).production[0].tasks[0];
 assert.match(task.imageExecution.queueReason,/较早订阅分析/);
 const control=action=>f.api(f.base+'/task-control',{stage:'component',requestId,action,operationId:action+'-waiting-component'});
 await control('pause');
 release();
 const deadline=Date.now()+15000;
 while(Date.now()<deadline&&(await f.api(f.path)).tasks.at(-1).status!=='completed')await delay(30);
 assert.equal((await f.api(f.path)).tasks.at(-1).status,'completed');
 assert.equal(f.deliveries.filter(item=>item.context.originalRequestId===requestId).length,0);
 await control('resume');
 const wake=()=>f.deliveries.filter(item=>item.context.originalRequestId===requestId);
 while(Date.now()<deadline&&!wake().length)await delay(30);
 assert.equal(wake().length,1);
 assert.equal(wake()[0].targetThreadId,original.targetThreadId);
 assert.equal(wake()[0].context.taskId,original.context.id);
 assert.equal((await callback()).application.executionGranted,true);
 assert.equal((await callback()).application.executionGranted,false);
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 task=(await reopened.api(f.path)).production[0].tasks[0];
 assert.equal(task.requestId,requestId);
 assert.equal(task.execution.executorId,executorId);
 assert.equal(task.budget.usedCalls,0);
});

test('冷重开后同页未知与中断的分析保留原记录，独立批准的组件可继续领取',{timeout:60000},async t=>{
 const inFlight=Promise.withResolvers(),release=Promise.withResolvers();
 t.after(()=>release.resolve());
 const {f,entry,approval}=await fixtureComponentHandoff(t,{codexOptions:{componentExecution:true},
  async onAnalysis(body){if(JSON.stringify(body.input).includes('cold-active-analysis')){inFlight.resolve();await release.promise;}},
  async beforeProduction(f){
   const {context}=await f.api(f.path);
   const submit=operationId=>f.api(f.path,{operationId,pageId:f.pageId,expectedPageDigest:context.pageDigest,text:operationId});
   await submit('cold-active-analysis');
   await inFlight.promise;
   await submit('cold-waiting-analysis');
  }
 });
 const requestId=entry.tasks[0].requestId,original=f.deliveries.find(item=>item.requestId===requestId);
 const tasks=async editor=>(await editor.api(f.path)).tasks.slice(1);
 const before=await tasks(f);
 assert.deepEqual(before.map(task=>task.status),['running','queued']);
 const control=action=>({stage:'component',requestId,action,operationId:action+'-independent-component'});
 await f.api(f.base+'/task-control',control('pause'));
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const restored=await tasks(reopened);
 assert.deepEqual(restored.map(({id,status,usageStatus})=>[id,status,usageStatus]),[
  ['cold-active-analysis','unknown','unknown'],['cold-waiting-analysis','interrupted','not-dispatched']
 ]);
 assert.deepEqual(restored.map(task=>task.accountId),before.map(task=>task.accountId));
 const production=async()=> (await reopened.api(f.path)).production[0].tasks[0];
 const initial=await production();
 assert.deepEqual(initial.budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:0,remainingCalls:1});
 await reopened.api(f.base+'/task-control',control('resume'));
 const executorId='/root/controlled-cold-analysis-owner';
 const claim={operation:'execution-claim',taskId:original.context.id,coordinatorThreadId:original.targetThreadId,executorId,forkTurns:'none',
  delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控原制作执行者'}};
 const callback=()=>reopened.api('/api/component-codex/callback/'+requestId,
  {requestId,targetThreadId:original.targetThreadId,status:'running',result:claim},{Authorization:'Bearer '+original.callback.token});
 const {application}=await callback();
 assert.equal(application.executionGranted,true,application.message);
 assert.equal((await callback()).application.executionGranted,false);
 const current=await production();
 assert.equal(current.requestId,requestId);
 assert.equal(current.approvalId,approval.id);
 assert.deepEqual(current.budget,initial.budget);
 assert.equal(current.execution.executorId,executorId);
 assert.deepEqual(await tasks(reopened),restored);
 assert.equal(f.analyses.length,2);
});

test('继续较早分析时等待已领取并开始的同页组件，图片许可仍由原批准管理',async t=>{
 const inFlight=Promise.withResolvers(),release=Promise.withResolvers();
 t.after(()=>release.resolve());
 const analysisId='original-analysis-before-production';
 const queuedId='queued-analysis-before-production';
 const activeAnalysis=Promise.withResolvers(),releaseAnalysis=Promise.withResolvers();
 t.after(()=>releaseAnalysis.resolve());
 const resume={stage:'dialogue-analysis',requestId:analysisId,action:'resume',operationId:'resume-original-analysis'};
 const queuedResume={...resume,requestId:queuedId,operationId:'resume-queued-analysis'};
 async function waitForAnalysis(f,id,status){
  const deadline=Date.now()+22000;
  let task;
  do{
   task=(await f.api(f.path)).tasks.find(task=>task.id===id);
   if(task.status===status)return task;
   await delay(30);
  }while(Date.now()<deadline);
  assert.equal(task.status,status);
 }
 const {f,entry}=await fixtureComponentHandoff(t,{codexOptions:{componentExecution:true},
  async onAnalysis(body){
   const input=JSON.stringify(body.input);
   if(input.includes('analysis-before-restart')){inFlight.resolve();await release.promise;}
   if(input.includes(analysisId)){activeAnalysis.resolve();await releaseAnalysis.promise;}
  },
  async beforeProduction(f){
   const {context}=await f.api(f.path);
   const submit=operationId=>f.api(f.path,{operationId,pageId:f.pageId,expectedPageDigest:context.pageDigest,text:operationId});
   await submit('analysis-before-restart');
   await inFlight.promise;
   await submit(analysisId);
   await submit(queuedId);
   await f.api(f.base+'/task-control',{...resume,action:'pause',operationId:'pause-original-analysis'});
   await f.api(f.base+'/task-control',{...queuedResume,action:'pause',operationId:'pause-queued-analysis'});
   release.resolve();
   await waitForAnalysis(f,'analysis-before-restart','completed');
   await f.api(f.base+'/save',{});
   const reopened=await f.start();
   await reopened.api(f.base+'/open',{});
   return reopened;
  }
 });
 const ready=await f.api('/api/subscription');
 assert.equal(ready.analysis.ready,true);
 const originalAnalysis=(await f.api(f.path)).tasks.find(task=>task.id===analysisId);
 assert.equal(originalAnalysis.status,'paused');
 assert.equal(originalAnalysis.accountId,ready.account.id);
 const requestId=entry.tasks[0].requestId,original=f.deliveries.find(item=>item.requestId===requestId);
 const coordinatorThreadId=original.targetThreadId,executorId='/root/controlled-before-resume-owner';
 const execution={taskId:original.context.id,coordinatorThreadId,executorId,imageCoordinationId:original.context.imageCoordinationId};
 const requestCallback=(result,send=f.api)=>send('/api/component-codex/callback/'+requestId,
  {requestId,targetThreadId:coordinatorThreadId,status:'running',result:{...execution,...result}},{Authorization:'Bearer '+original.callback.token});
 async function assertWaitingForProduction(){
  const rejected=await f.request(f.base+'/task-control',resume);
  assert.equal(rejected.status,409,await rejected.clone().text());
  assert.match((await rejected.json()).error,/等待同一界面或依赖的原制作任务结束/);
  assert.equal(f.analyses.length,2);
 }
 const beforeRecordMirror=Promise.withResolvers(),allowRecordMirror=Promise.withResolvers();
 const requestFile=join('.component-requests',hash(requestId)+'.json');
 const rename=fs.rename;
 const renameMock=t.mock.method(fs,'rename',async(from,to)=>{
  if(String(to).endsWith(requestFile)&&JSON.parse(await readFile(from,'utf8')).record.execution?.reservedAt){
   beforeRecordMirror.resolve();
   await allowRecordMirror.promise;
  }
  return rename(from,to);
 });
 syncBuiltinESMExports();
 const claiming=requestCallback({operation:'execution-claim',forkTurns:'none',
  delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控原制作执行者'}});
 try{
  await Promise.race([beforeRecordMirror.promise,claiming.then(()=>assert.fail('原领取未经过受控写回窗口'))]);
  await assertWaitingForProduction();
 }finally{
  allowRecordMirror.resolve();
  renameMock.mock.restore();
  syncBuiltinESMExports();
  await claiming;
 }
 const claimed=await claiming;
 assert.equal(claimed.application.executionGranted,true);
 await assertWaitingForProduction();
 const componentControl=(action,round=1)=>f.api(f.base+'/task-control',{stage:'component',requestId,action,operationId:action+'-before-image-'+round});
 await componentControl('pause');
 const start={operation:'execution-start',evidence:'受控原执行者已开始，未申请图片许可'};
 const pausedStart=await requestCallback(start,f.request);
 assert.equal(pausedStart.status,409,await pausedStart.clone().text());
 assert.match((await pausedStart.json()).error,/原任务已暂停/);
 assert.equal((await f.api(f.path)).production[0].tasks[0].execution.startedAt,undefined);
 await f.api(f.base+'/task-control',resume);
 await activeAnalysis.promise;
 await componentControl('resume');
 const runningConflict=await requestCallback(start,f.request);
 assert.equal(runningConflict.status,409,await runningConflict.clone().text());
 assert.match((await runningConflict.json()).error,/等待同一界面.*订阅分析结束/);
 releaseAnalysis.resolve();
 const finished=await waitForAnalysis(f,analysisId,'completed');
 assert.equal(finished.accountId,originalAnalysis.accountId);
 await componentControl('pause',2);

 const prepareWaiting=Promise.withResolvers(),allowPrepare=Promise.withResolvers();
 const connectionPath=join('.subscription','connection.json');
 const read=fs.readFile;
 let reads=0;
 const readMock=t.mock.method(fs,'readFile',async(path,...args)=>{
  // 先放行明确继续的身份与用量核对，再挂住后台派发准备。
  if(String(path).endsWith(connectionPath)&&++reads===3){
   prepareWaiting.resolve();
   await allowPrepare.promise;
  }
  return read(path,...args);
 });
 syncBuiltinESMExports();
 try{
  await f.api(f.base+'/task-control',queuedResume);
  await prepareWaiting.promise;
  await componentControl('resume',2);
  const started=await requestCallback(start);
  assert.equal(started.application.status,'execution-started');
 }finally{
  allowPrepare.resolve();
  readMock.mock.restore();
  syncBuiltinESMExports();
 }
 const [production]=(await f.api(f.path)).production[0].tasks;
 assert.ok(production.execution.startedAt);
 assert.deepEqual(production.budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:0,remainingCalls:1});
 const waiting=await waitForAnalysis(f,queuedId,'queued');
 assert.match(waiting.message,/等待同一界面或依赖的原制作任务结束/);
 assert.equal(f.analyses.length,3);
 await componentControl('stop',2);
 const continued=await waitForAnalysis(f,queuedId,'completed');
 assert.equal(continued.accountId,originalAnalysis.accountId);
 assert.equal(f.analyses.length,4);
 assert.match(JSON.stringify(f.analyses.at(-1).input),new RegExp(queuedId));
});

test('组件领取被同页分析拦截后可永久停止原批次，重开仅使用独立新批准',async t=>{
 let release,started;
 const waiting=new Promise(resolve=>{release=resolve;}),active=new Promise(resolve=>{started=resolve;});
 t.after(()=>release());
 const {f,entry,approval}=await fixtureComponentHandoff(t,{componentIds:['C01'],codexOptions:{componentExecution:true},
  async onAnalysis(body){if(JSON.stringify(body.input).includes('before-retirement')){started();await waiting;}},
  async beforeProduction(f){
   const {context}=await f.api(f.path);
   await f.api(f.path,{operationId:'before-retirement',pageId:f.pageId,expectedPageDigest:context.pageDigest,text:'before-retirement'});
   await active;
  }
 });
 const [{requestId}]=entry.tasks,{batchId}=entry.batches[0],original=f.deliveries.find(item=>item.requestId===requestId),executorId='/root/controlled-waiting-owner';
 const callback=(server,event)=>server.request('/api/component-codex/callback/'+requestId,
  {requestId,targetThreadId:original.targetThreadId,...event},{Authorization:'Bearer '+original.callback.token});
 const claim={status:'running',result:{operation:'execution-claim',taskId:original.context.id,coordinatorThreadId:original.targetThreadId,
  executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控原制作执行者'}}};
 const refused=await callback(f,claim);
 assert.equal(refused.status,200,await refused.clone().text());
 const queued=await refused.json();
 assert.equal(queued.application.executionGranted,false);
 assert.match(queued.application.message,/同一界面的较早订阅分析/);

 const retirement=f.base+'/retire-unstarted-batch';
 const stopInput=async()=>({...await f.api(retirement+'?batchId='+batchId),operationId:'retire-ordered-component',evidence:'原领取仅被排序拦截，无开始和图片调用，明确永久停止'});
 const enabled=await f.request(retirement,await stopInput());
 assert.equal(enabled.status,409);
 assert.match((await enabled.json()).error,/精确暂停/);
 await f.api(f.base+'/advance-assembly',{batchId,enabled:false});
 const activeRequest=await f.request(retirement,await stopInput());
 assert.equal(activeRequest.status,409);
 assert.match((await activeRequest.json()).error,/先停止原组件任务/);
 const unknown=await callback(f,{status:'unknown',error:'原聊天响应待核对'});
 assert.equal(unknown.status,200,await unknown.clone().text());
 assert.equal((await unknown.json()).status,'unknown');
 const originalTaskView=async()=>(await f.api(f.path)).production[0].tasks[0];
 const waitDeadline=Date.now()+15000;
 let waitingTask=await originalTaskView();
 while(Date.now()<waitDeadline&&!waitingTask.imageExecution?.queueReason.includes('原请求结果未知')){
  await delay(30);waitingTask=await originalTaskView();
 }
 assert.match(waitingTask.imageExecution?.queueReason,/原请求结果未知/);
 await f.api(f.base+'/save',{});
 const control={stage:'component',requestId,action:'stop',operationId:'stop-ordered-component'};
 await f.api(f.base+'/task-control',control);
 const before=await f.api(f.base+'/save',{});
 const originalTask=before.componentGeneration.tasks.find(t=>t.requestId===requestId);
 assert.equal(originalTask.requestStatus,'unknown');
 assert.deepEqual(originalTask.events,[]);
 const stopped=await f.api(retirement,await stopInput());
 assert.equal(stopped.stop.batchId,batchId);
 assert.equal(stopped.stop.members[0].requestId,requestId);
 assert.deepEqual(stopped.stop.approvals[0].original,approval);
 const late=await callback(f,claim);
 assert.equal(late.status,409);
 assert.match((await late.json()).error,/永久停止/);

 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 const saved=await reopened.api(f.base+'/open',{});
 assert.deepEqual(saved.executionStops,[stopped.stop]);
 assert.deepEqual(saved.componentGeneration.tasks.find(t=>t.requestId===requestId),originalTask);
 assert.deepEqual(saved.referencePlanning.approvals,[approval]);
 assert.deepEqual(saved.projectDialogue.controls,before.projectDialogue.controls);
 const state=await reopened.api(f.base+'/continuous-state/'+f.pageId);
 assert.equal(state.batch,null);
 assert.deepEqual(state.scope.newComponentIds,['C01','C02']);
 assert.deepEqual(state.scope.existingComponentIds,[]);
 const fresh=await reopened.api(f.base+'/continuous-create',{pageId:f.pageId,listDigest:state.draft.digest,componentIds:['C01'],
  maxCalls:1,memberBudgets:[{componentId:'C01',maxCalls:1}],stopCondition:'本次独立批准，一次即停',actor:'user',purpose:'production',
  productionReview:fixtureProductionReview(state.draft,{coverage:'partial'})});
 assert.notEqual(fresh.batch.id,batchId);
 const [member]=fresh.batch.members;
 assert.notEqual(member.approvalId,approval.id);
 assert.notEqual(member.requestId,requestId);
 assert.equal(member.maxCalls,1);
 assert.deepEqual(fresh.project.referencePlanning.approvals.find(a=>a.id===approval.id),approval);
 const freshTask=async()=>(await reopened.api(f.base+'/continuous-state/'+f.pageId)).details.tasks.find(t=>t.requestId===member.requestId);
 const deadline=Date.now()+15000;
 let savedFresh=await freshTask();
 while(Date.now()<deadline&&savedFresh?.requestStatus!=='queued'){await delay(30);savedFresh=await freshTask();}
 assert.equal(savedFresh?.requestStatus,'queued');
 assert.deepEqual(savedFresh.events,[]);
 await reopened.api(f.base+'/save',{});
 assert.equal(f.deliveries.filter(item=>item.requestId===requestId).length,1);
});

test('从指定方案复用原视觉批准，一次派发并回流原图，采用和重开保持各自记录',async t=>{
 const f=await fixture(t);
 const input={pageId:f.pageId,width:360,height:640,functions:'每日签到，连续签到进度和补签交互',visualRequirements:'浅蓝色纸张'};
 let project=await f.api(f.base+'/visual-input',input);
 const inputDigest=project.visualDrafts.input.digest;
 const approval={scope:'签到整体视觉稿',maxCalls:1,stopCondition:'收到首份结果或失败即停止核对',actor:'user',purpose:'production',authorizationEvidence:'受控编辑器用户批准'};
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 await page.click('#project-dialogue-make-visual-'+f.revisionId);
 const {intent}= (await f.api(f.path)).production[0];
 assert.equal(intent.source,'result-button');
 const op={path:'/api/visual-codex/requests',input:{requestId:'dialogue-production-'+intent.id,targetThreadId:'00000000-0000-0000-0000-000000000001',
  text:'生成已确认范围的一份整体视觉稿',context:{projectId:f.project.id,pageId:f.pageId,inputDigest,approvalId:'missing'}}};
 const pending=f.base+'/pending-drafts',saveDraft=()=>f.api(pending,{operation:op,productionIntentId:intent.id,role:'planning'});
 const missing=await f.request(pending,{operation:op,productionIntentId:intent.id,role:'planning'});
 assert.equal(missing.status,409);
 assert.match((await missing.json()).error,/缺少适用的用户批准/);
 assert.equal(f.deliveries.length,0);
 project=await f.api(f.base+'/approve-visual',{...approval,inputDigest});
 op.input.context.approvalId=project.visualDrafts.approvals[0].id;
 await page.click('#project-dialogue-production-configure-'+intent.id);
 assert.equal(page.$('#visual-back').textContent,'返回工程对话');
 assert.equal(page.$('#visual-submit').disabled,false,page.$('#visual-submit').title);
 await page.click('#visual-submit');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.equal(page.$('#visual-handoff-start').hidden,false);
 assert.equal(f.deliveries.length,0);
 const [first,again]=await Promise.all([saveDraft(),saveDraft()]);
 assert.equal(first.draft.id,again.draft.id);
 const review=await f.api(pending+'/'+intent.id+'/review',{confirmed:true});
 assert.equal(review.canStart,true);
 assert.equal(review.summary.productionHandoff.revisionId,f.revisionId);
 assert.equal(review.summary.productionHandoff.target.interfaceVersionId,intent.context.interfaceVersionId);
 assert.equal(review.summary.productionHandoff.input.functions,input.functions);
 assert.equal(review.summary.productionHandoff.approvals[0].id,op.input.context.approvalId);
 assert.equal(review.summary.productionHandoff.approvals[0].stopCondition,approval.stopCondition);
 const begin=()=>f.api(pending+'/'+intent.id+'/submit',{confirmed:true,revision:review.draft.revision});
 const [one,two]=await Promise.all([begin(),begin()]);
 assert.equal(one.draft.requestId,two.draft.requestId);
 assert.equal(f.deliveries.length,1);
 const envelope=f.deliveries[0],context=envelope.context;
 const path='/api/visual-codex/callback/'+envelope.requestId;
 const callback=(status,result,token=envelope.callback.token)=>f.request(path,{requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status,result,
  ...(status==='completed'?{response:'受控原图片返回',source:{host:'controlled',interface:'test image boundary',responseId:envelope.requestId}}:{})},
  {Authorization:'Bearer '+token});
 const claim={operation:'claim-dispatch',attemptId:context.attemptId,inputDigest,parameters:context.parameters};
 assert.ok(!(await callback('running',claim,'wrong-owner')).ok);
 assert.equal((await (await callback('running',claim)).json()).application.dispatchGranted,true);
 assert.equal((await (await callback('running',claim)).json()).application.dispatchGranted,false);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const raw=Buffer.from(JSON.stringify({response:{original:'data:image/png;base64,'+png.toString('base64')}},null,2)+'\n');
 await writeFile(context.storage.rawResultPath,raw,{flag:'wx'});
 const returned={projectId:f.project.id,pageId:f.pageId,inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,
  rawResultPath:context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/response/original',encoding:'data-url',sha256:hash(png)}};
 assert.equal((await (await callback('completed',returned)).json()).application.status,'applied');
 assert.equal((await callback('completed',returned)).ok,true);
 await page.click('#conversation-back');
 await page.click('#project-dialogue-button');
 let entry=(await f.api(f.path)).production[0],task=entry.tasks[0],candidate=task.candidate;
 assert.equal(entry.tasks.length,1);
 assert.equal(task.state,'awaiting_review');
 assert.equal(task.budget.usedCalls,1);
 assert.equal(candidate.sha256,hash(png));
 const original=await f.request(f.base+'/visual-original-images/'+candidate.id);
 assert.deepEqual(Buffer.from(await original.arrayBuffer()),png);
 assert.equal(f.analyses.length,1,'制作回流只更新原任务');
 await page.click('#project-dialogue-production-result-'+task.requestId);
 assert.equal(page.$('#visual-back').textContent,'返回工程对话');
 await fillVisualReview(page);
 await page.click('#visual-select');
 await page.click('#visual-back');
 await f.api(f.base+'/save',{});
 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 entry=(await reopened.api(f.path)).production[0];
 assert.equal(entry.tasks[0].state,'completed');
 assert.equal(entry.tasks[0].candidate.review.status,'pass');
 assert.equal(entry.tasks[0].candidate.id,candidate.id);
 assert.equal((await reopened.api(f.base)).visualDrafts.selection.candidateId,candidate.id);
 assert.equal(f.deliveries.length,1);
 assert.equal(f.analyses.length,1);
 const archive=await reopened.api(f.base+'/backup',{});
 const {project:copy}=await reopened.api('/api/project-import',{archive});
 const copied=(await reopened.api('/api/projects/'+copy.id+'/project-dialogue')).production[0];
 assert.equal(copied.historical,true);
 assert.equal(copied.tasks[0].requestId,task.requestId);
 assert.equal(copied.tasks[0].candidate.id,candidate.id);
 const reviewPage=await openEditorPage({origin:reopened.origin,projectId:f.project.id});
 t.after(()=>reviewPage.dispose());
 if(!reviewPage.$('#project-onboarding').hidden)await reviewPage.click('#project-onboarding-later');
 await reviewPage.click('#project-dialogue-button');
 await reviewPage.click('#project-dialogue-production-review-'+intent.id);
 assert.equal(f.analyses.length,1);
 await reviewPage.click('#project-dialogue-submit');
 for(let i=0;i<300&&f.analyses.length<2;i++)await delay(30);
 assert.equal(f.analyses.length,2);
 const reviewInput=JSON.parse(f.analyses[1].input[1].content);
 assert.equal(reviewInput.productionReview.intentId,intent.id);
 assert.equal(reviewInput.productionReview.tasks[0].candidate.sha256,hash(png));
 assert.equal(f.deliveries.length,1);
});

test('停止未开始的未知整体稿后，同一方案的新制作要求须另行批准且只交接一次',async t=>{
 const f=await fixture(t),{pageId}=f;
 const {visualDrafts}=await f.api(f.base+'/visual-input',{pageId,width:360,height:640,functions:'每日签到',visualRequirements:'蓝灰底色'});
 const inputDigest=visualDrafts.input.digest;
 const approve=async()=> (await f.api(f.base+'/approve-visual',{inputDigest,scope:'一份签到整体视觉稿',maxCalls:1,
  stopCondition:'首份返回或失败即停止核对',actor:'user',purpose:'production',authorizationEvidence:'受控用户明确批准'})).visualDrafts.approvals.at(-1);
 const operation=(requestId,approvalId)=>({requestId,targetThreadId:'00000000-0000-0000-0000-000000000001',
  text:'制作冻结范围内的签到整体视觉稿',context:{projectId:f.project.id,pageId,inputDigest,approvalId}});
 const callback=(envelope,status,result)=>f.request('/api/visual-codex/callback/'+envelope.requestId,{
  requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status,result,
  ...(status==='unknown'?{error:'受控原请求结果待核对'}:{}),
  ...(status==='completed'?{response:'受控原图',source:{host:'controlled',interface:'test',responseId:envelope.requestId}}:{})
 },{Authorization:'Bearer '+envelope.callback.token});
 const claim=envelope=>callback(envelope,'running',{operation:'claim-dispatch',attemptId:envelope.context.attemptId,
  inputDigest,parameters:envelope.context.parameters});

 // 同一页已有保存的原图，未知请求本身尚未获得图片调用许可。
 const artworkApproval=await approve();
 const {sessionToken}=await f.api('/api/visual-codex/binding');
 await f.api('/api/visual-codex/requests',operation('preserved-visual',artworkApproval.id),{'X-LayerScene-Session':sessionToken});
 const artwork=f.deliveries[0];
 assert.equal((await (await claim(artwork)).json()).application.dispatchGranted,true);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const raw=Buffer.from(JSON.stringify({image:'data:image/png;base64,'+png.toString('base64')}));
 await writeFile(artwork.context.storage.rawResultPath,raw,{flag:'wx'});
 const completed=await callback(artwork,'completed',{projectId:f.project.id,pageId,inputDigest,requestDigest:artwork.context.requestDigest,
  attemptId:artwork.context.attemptId,rawResultPath:artwork.context.storage.rawResultPath,rawResultSha256:hash(raw),
  png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}});
 assert.equal((await completed.json()).application.status,'applied');
 const [candidate]=(await f.api(f.base)).visualDrafts.candidates;
 const savedImage=async server=>Buffer.from(await (await server.request(f.base+'/visual-original-images/'+candidate.id)).arrayBuffer());
 assert.deepEqual(await savedImage(f),png);

 const oldApproval=await approve(),page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 const chooseVisual=()=>page.click('#project-dialogue-make-visual-'+f.revisionId);
 await chooseVisual();
 const [original]=(await f.api(f.path)).production;
 const pending=f.base+'/pending-drafts',originalDraft=pending+'/'+original.intent.id;
 const oldRequestId='dialogue-production-'+original.intent.id;
 await f.api(pending,{productionIntentId:original.intent.id,role:'planning',operation:{path:'/api/visual-codex/requests',
  input:operation(oldRequestId,oldApproval.id)}});
 const {draft}=await f.api(originalDraft+'/review',{confirmed:true});
 assert.equal((await f.api(originalDraft+'/submit',{confirmed:true,revision:draft.revision})).draft.stage,'submitted');
 const oldEnvelope=f.deliveries.at(-1);
 assert.equal(oldEnvelope.requestId,oldRequestId);
 assert.equal((await callback(oldEnvelope,'unknown')).status,200);
 const oldVisual=(await f.api(f.base)).visualDrafts;
 const oldAttempt=oldVisual.attempts.find(item=>item.requestId===oldRequestId);
 const oldRequest=oldVisual.requests.find(item=>item.requestId===oldRequestId);
 assert.equal(oldAttempt.status,'unknown');
 assert.equal(oldAttempt.startedAt,undefined);
 assert.equal(oldAttempt.dispatchedAt,undefined);
 assert.equal(oldRequest.execution?.startedAt??null,null);

 await page.click('#project-dialogue-back');
 await page.click('#project-dialogue-button');
 await page.click('#project-dialogue-stop-'+oldRequestId);
 const [stopped]=(await f.api(f.path)).production;
 assert.equal(stopped.tasks[0].control.state,'stopped');
 assert.equal(stopped.tasks[0].state,'unknown');
 assert.equal(stopped.tasks[0].budgetTransferable,false);
 assert.deepEqual(stopped.tasks[0].budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:0,remainingCalls:1});
 assert.deepEqual(stopped.handoff.approvals,[oldApproval]);
 assert.equal((await claim(oldEnvelope)).status,409);
 await chooseVisual();
 await chooseVisual();
 assert.deepEqual((await f.api(f.path)).production.map(entry=>entry.intent),[original.intent]);
 assert.deepEqual(f.deliveries.map(item=>item.requestId),['preserved-visual',oldRequestId]);

 await page.click('#project-dialogue-follow-'+f.revisionId);
 const requirements='按这版方案生成整体视觉稿。';
 page.$('#project-dialogue-input').value=requirements;
 await page.click('#project-dialogue-submit');
 const entries=(await f.api(f.path)).production;
 assert.equal(entries.length,2);
 const next=entries[1].intent,nextDraft=pending+'/'+next.id,nextRequestId='dialogue-production-'+next.id;
 assert.notEqual(next.id,original.intent.id);
 assert.equal(next.revisionId,original.intent.revisionId);
 assert.equal(next.context.pageId,pageId);
 assert.equal(next.source,'message');
 assert.equal(next.text,requirements);
 assert.equal(entries[1].draft,null);

 const stale=await f.request(pending,{productionIntentId:next.id,role:'planning',operation:{path:'/api/visual-codex/requests',
  input:operation(nextRequestId,oldApproval.id)}});
 assert.equal(stale.status,409);
 assert.match((await stale.json()).error,/原批准对应的执行安排已结束/);
 assert.equal((await f.request(nextDraft)).status,404);
 await page.click('#project-dialogue-production-configure-'+next.id);
 await page.click('#visual-step-execution');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.equal(page.$('#visual-submit').disabled,true);
 assert.equal(page.$('#visual-revise').disabled,true);
 assert.match(page.$('#visual-execution-availability').textContent,/原批准对应的执行安排已结束.*明确确认制作范围与预算/);
 await page.click('#visual-step-approval');
 await page.click('#visual-approve');
 const newApproval=(await f.api(f.base)).visualDrafts.approvals.at(-1);
 assert.notEqual(newApproval.id,oldApproval.id);
 assert.equal(newApproval.inputDigest,inputDigest);
 assert.equal(newApproval.maxCalls,1);
 assert.equal(page.$('#visual-submit').disabled,false,page.$('#visual-submit').title);
 assert.equal(f.deliveries.length,2);
 for(const occupiedRequestId of [oldRequestId,artwork.requestId]){
  const conflict=await f.request(pending,{productionIntentId:next.id,role:'planning',operation:{path:'/api/visual-codex/requests',
   input:operation(occupiedRequestId,newApproval.id)}});
  assert.equal(conflict.status,409);
  assert.match((await conflict.json()).error,/请求标识已用于其他视觉稿/);
  assert.equal((await f.request(nextDraft)).status,404);
 }
 await page.click('#visual-submit');
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.equal(f.deliveries.length,2);
 await page.click('#visual-handoff-start');
 const submitted=await f.api(nextDraft);
 assert.equal(submitted.draft.stage,'submitted');
 assert.equal(submitted.draft.requestId,nextRequestId);
 assert.deepEqual(submitted.draft.productionHandoff.approvals,[newApproval]);
 const duplicate=await f.api(nextDraft+'/submit',{confirmed:true,revision:submitted.draft.revision});
 assert.equal(duplicate.draft.requestId,nextRequestId);
 assert.deepEqual(f.deliveries.map(item=>item.requestId),['preserved-visual',oldRequestId,nextRequestId]);
 assert.equal(f.deliveries.at(-1).context.approvalId,newApproval.id);

 const reopened=await f.start();
 await reopened.api(f.base+'/open',{});
 const after=(await reopened.api(f.base)).visualDrafts;
 assert.deepEqual(after.attempts.find(item=>item.requestId===oldRequestId),oldAttempt);
 assert.deepEqual(after.requests.find(item=>item.requestId===oldRequestId),oldRequest);
 assert.deepEqual(after.approvals.slice(0,2),[artworkApproval,oldApproval]);
 assert.deepEqual(await savedImage(reopened),png);
 const [oldEntry,newEntry]=(await reopened.api(f.path)).production;
 assert.deepEqual(oldEntry.tasks[0].control,stopped.tasks[0].control);
 assert.deepEqual(oldEntry.tasks[0].budget,stopped.tasks[0].budget);
 assert.equal(newEntry.tasks[0].approvalId,newApproval.id);
 assert.equal(newEntry.tasks[0].budget.remainingCalls,1);
 assert.equal(f.analyses.length,1);
 assert.equal(f.deliveries.length,3);
});

test('并发视觉交接保留先保存的请求标识，原宿主名额领取后阻止新交接',async t=>{
 const f=await fixture(t,{codexOptions:{executionScheduling:true}}),{pageId,revisionId}=f;
 const {visualDrafts}=await f.api(f.base+'/visual-input',{pageId,width:360,height:640,functions:'每日签到',visualRequirements:'蓝灰底色'});
 const inputDigest=visualDrafts.input.digest;
 const approve=async()=> (await f.api(f.base+'/approve-visual',{inputDigest,scope:'一份签到整体视觉稿',maxCalls:1,
  stopCondition:'首份返回或失败即停止核对',actor:'user',purpose:'production',authorizationEvidence:'受控用户明确批准'})).visualDrafts.approvals.at(-1);
 const oldApproval=await approve(),pending=f.base+'/pending-drafts',requestId='reserved-visual-request';
 const makeIntent=(operationId,source,text)=>f.api(f.path+'/production',{operationId,source,text,kind:'visual',pageId,revisionId});
 const [button,message]=await Promise.all([makeIntent('reserve-result','result-button'),makeIntent('reserve-message','message','按这版方案生成整体视觉稿。')]);
 const handoff=(intent,requestId,approvalId)=>({productionIntentId:intent.id,role:'planning',operation:{path:'/api/visual-codex/requests',
  input:{requestId,targetThreadId:'00000000-0000-0000-0000-000000000001',text:'制作已冻结的签到视觉稿',
   context:{projectId:f.project.id,pageId,inputDigest,approvalId}}}});
 const inputs=[button.intent,message.intent].map(intent=>handoff(intent,requestId,oldApproval.id));
 const attempts=await Promise.all(inputs.map(input=>f.request(pending,input)));
 assert.deepEqual(attempts.map(response=>response.status).sort(),[200,409]);
 const winner=attempts.findIndex(response=>response.ok),saved=(await attempts[winner].json()).draft,loser=inputs[1-winner];
 assert.match((await attempts[1-winner].json()).error,/请求标识已用于其他视觉稿/);
 assert.equal((await f.request(pending+'/'+loser.productionIntentId)).status,404);
 assert.deepEqual((await f.api(pending,inputs[winner])).draft,saved);
 const draftPath=pending+'/'+saved.id,{draft}=await f.api(draftPath+'/review',{confirmed:true});
 const submitted=await f.api(draftPath+'/submit',{confirmed:true,revision:draft.revision});
 assert.equal(submitted.draft.stage,'submitted');
 assert.deepEqual(f.deliveries.map(envelope=>envelope.requestId),[requestId]);
 const [envelope]=f.deliveries,callback='/api/visual-codex/callback/'+requestId;
 const progress=(status,result,extra={})=>f.api(callback,{requestId,targetThreadId:envelope.targetThreadId,status,result,...extra},
  {Authorization:'Bearer '+envelope.callback.token});
 const reserved=await progress('running',{operation:'execution-claim',capacity:1,coordinatorThreadId:envelope.targetThreadId,
  executorId:'controlled-reserved-visual',evidence:'受控宿主仅领取原执行名额'});
 assert.equal(reserved.application.executionGranted,true);
 assert.ok(reserved.execution.reservedAt);
 assert.equal(reserved.execution.startedAt,undefined);
 await f.api(f.base+'/task-control',{stage:'visual',requestId,action:'pause',operationId:'pause-reserved-visual'});
 const starting=await f.request(callback,{requestId,targetThreadId:envelope.targetThreadId,status:'running',
  result:{operation:'execution-start',coordinatorThreadId:envelope.targetThreadId,executorId:'controlled-reserved-visual',evidence:'受控执行者开始回执'}},
 {Authorization:'Bearer '+envelope.callback.token});
 assert.equal(starting.status,409,await starting.clone().text());
 assert.match((await starting.json()).error,/原任务已暂停/);
 await progress('unknown',undefined,{error:'受控已领取名额的原请求结果待核对'});
 const {control}=await f.api(f.base+'/task-control',{stage:'visual',requestId,action:'stop',operationId:'stop-reserved-visual'});
 assert.equal(control.state,'stopped');
 const after=(await f.api(f.base)).visualDrafts;
 assert.ok(after.requests[0].execution.reservedAt);
 assert.equal(after.requests[0].execution.startedAt,undefined);
 assert.equal(after.attempts[0].dispatchedAt,undefined);
 const newApproval=await approve(),blocked=await f.request(pending,handoff({id:loser.productionIntentId},'new-reserved-visual',newApproval.id));
 assert.equal(blocked.status,409);
 assert.match((await blocked.json()).error,/原视觉稿请求仍待核对/);
 assert.equal((await f.request(pending+'/'+loser.productionIntentId)).status,404);
 assert.deepEqual(f.deliveries.map(item=>item.requestId),[requestId]);
});

test('较新修订使未派发的旧交接重新核对，旧方案和批准记录仍可查看',async t=>{
 const f=await fixture(t),intentRequest={operationId:'original-handoff',source:'result-button',kind:'visual',revisionId:f.revisionId,pageId:f.pageId};
 const {intent}=await f.api(f.path+'/production',intentRequest);
 const duplicate=await f.api(f.path+'/production',{...intentRequest,operationId:'second-tab'});
 assert.equal(duplicate.intent.id,intent.id);
 let project=await f.api(f.base+'/visual-input',{pageId:f.pageId,width:360,height:640,functions:'签到进度',visualRequirements:'浅蓝色纸张'});
 const inputDigest=project.visualDrafts.input.digest;
 project=await f.api(f.base+'/approve-visual',{inputDigest,scope:'一份整体视觉稿',maxCalls:1,stopCondition:'收到一张图即停止',
  actor:'user',purpose:'production',authorizationEvidence:'受控测试用户明确批准'});
 const operation={path:'/api/visual-codex/requests',input:{requestId:'visual-original-handoff',text:'按已核对范围制作',
  context:{projectId:project.id,pageId:f.pageId,inputDigest,approvalId:project.visualDrafts.approvals[0].id}}};
 await f.api(f.base+'/pending-drafts',{productionIntentId:intent.id,role:'planning',operation});
 const draftPath=f.base+'/pending-drafts/'+intent.id;
 const ready=await f.api(draftPath+'/review',{confirmed:true});
 await f.api(f.path+'/revise',{operationId:'new-plan',sourceRevisionId:f.revisionId,result:{advice:['改为暖色'],questions:[]}});
 const blocked=await f.request(draftPath+'/submit',{confirmed:true,revision:ready.draft.revision});
 assert.equal(blocked.status,409);
 assert.match((await blocked.json()).error,/方案版本已变化/);
 assert.equal(f.deliveries.length,0);
 const state=await f.api(f.path);
 assert.equal(state.heads[f.revisionId],'new-plan');
 assert.equal(state.production[0].handoff.revisionId,f.revisionId);
 assert.equal(state.production[0].handoff.approvals[0].id,project.visualDrafts.approvals[0].id);
 await f.api(draftPath+'/cancel',{});
 assert.equal((await f.api(f.path)).production[0].draft.stage,'cancelled');
 assert.equal((await f.api(f.base+'/pending-drafts')).drafts.length,0);
});
