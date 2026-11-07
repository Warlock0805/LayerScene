import {fixtureProductionReview} from '../../test-support/production-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createContinuousCreation } from '../../src/editor/continuous-creation.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import {ProjectError} from '../../src/editor/project-service.js';

async function fixture(t,{verifyPreparedRequest}={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-continuous-')),sent=[];
 let live,service=new ProjectService(root),deliveryRef;
 async function start(){live=await startTestServer(()=>createEditorServer({root,service,componentOptions:{adapter:async r=>{assert.equal(r.operation,'delivery');return {path:deliveryRef.path,sha256:deliveryRef.sha256,info:{controlled:true}};}},codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',verifyPreparedRequest,transport:{name:'受控外部聊天',async submit(e){sent.push(e);return {reasonCode:'busy'};}}}}));
  const html=await(await fetch(live.origin)).text();const token=html.match(/name="editor-token" content="([^"]+)/)[1];
  return async(path,input,headers={})=>{const r=await fetch(live.origin+path,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};}
 async function stop(){
  // 停止本夹具的自动后续工作，先等待已登记的原请求持久化，再释放测试目录。
  for(const p of service.projects.values())for(const b of p.sceneAssembly?.batches??[])b.enabled=false;
  await new Promise(r=>setImmediate(r));
  while(service.assemblyAdvances?.size||service.pageCloseoutAdvances?.size||service.candidateLocks.size||service.saving.size)await Promise.all([...service.assemblyAdvances?.values()??[],...service.pageCloseoutAdvances?.values()??[],...service.candidateLocks.values(),...service.saving.values()]);
  const binding=await(await fetch(live.origin+'/api/component-codex/binding')).json();for(const e of sent.filter(e=>e.context.kind==='page-closeout'))await(await fetch(live.origin+'/api/component-codex/requests/'+e.requestId,{headers:{'X-LayerScene-Session':binding.sessionToken}})).json();
  live.server.closeAllConnections();await new Promise(r=>live.server.close(r));await new Promise(r=>setImmediate(r));
  while(service.assemblyAdvances?.size||service.pageCloseoutAdvances?.size||service.candidateLocks.size||service.saving.size)await Promise.all([...service.assemblyAdvances?.values()??[],...service.pageCloseoutAdvances?.values()??[],...service.candidateLocks.values(),...service.saving.values()]);
 }
 let call=await start();t.after(async()=>{await stop();await rm(root,{recursive:true,force:true});});
 const p=(await call('/api/projects',{name:'连续创建',width:512,height:512})).value,base=`/api/projects/${p.id}`;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await call(`${base}/references`,{name:'依据.png',role:'structure',png:png.toString('base64')})).value,ref=uploaded.referencePlanning.references[0];
 deliveryRef=ref;
 const input={pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id},instructions:'实际观察当前画面，普通文字独立'};
 return {root,p,base,ref,sent,input,get service(){return service;},get call(){return call;},async restart(){await stop();service=new ProjectService(root);call=await start();await call(`${base}/open`,{});}};
}
const plan={rows:[{id:'C01',name:'底板',description:'完整底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]};
async function callback(f,e,result=plan){return f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'实际受控观察',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{projectId:f.p.id,pageId:f.p.pages[0].id,inputDigest:e.context.inputDigest,...result}},{Authorization:`Bearer ${e.callback.token}`});}

test('资料读取预检明确拒绝后完成诊断，沿原连续分析身份只派发一次',async t=>{
 let readable=false;
 const f=await fixture(t,{verifyPreparedRequest:async()=>{if(!readable)throw new ProjectError('受控宿主尚未核验本次源图资料读取权限',409);return {};}});
 const refused=await f.call(f.base+'/continuous-analysis',f.input);assert.equal(refused.status,409);const before=(await f.call(f.base)).value.continuousCreation.analyses[0];assert.equal(before.status,'blocked_before_dispatch');assert.equal(before.submissionFailure.phase,'verify-prepared-request');assert.equal(f.sent.length,0);assert.equal((await f.call(f.base)).value.referencePlanning.requests.length,0);
 await f.restart();assert.equal((await f.call(f.base+'/continuous-analysis',f.input)).status,409);assert.equal(f.sent.length,0);assert.equal((await f.call(f.base)).value.continuousCreation.analyses[0].requestId,before.requestId);readable=true;const replies=await Promise.all([f.call(f.base+'/continuous-analysis',f.input),f.call(f.base+'/continuous-analysis',f.input)]);for(const r of replies){assert.equal(r.status,200,JSON.stringify(r.value));assert.equal(r.value.requestId,before.requestId);}assert.equal(f.sent.length,1);assert.equal(f.sent[0].requestId,before.requestId);
 assert.equal((await callback(f,f.sent[0])).status,200);await f.restart();assert.equal((await f.call(f.base+'/continuous-analysis',f.input)).value.requestId,before.requestId);assert.equal(f.sent.length,1);assert.equal((await f.call(f.base)).value.continuousCreation.analyses.length,1);
});

test('没有桥可信预检证明的接收未知保持原分析，缺失记录与自报拒绝标记不能触发重派',async t=>{
 const f=await fixture(t),continuous=createContinuousCreation(f.service,createReferencePlanning(f.service));let calls=0;
 const submit=async input=>{calls++;throw Object.assign(new Error('受控：提交后响应丢失，是否接收未知'),{delivery:'rejected',submissionFailure:{protocol:'bridge-pre-dispatch-rejection-v1',requestId:input.requestId,phase:'verify-prepared-request'}});};
 await assert.rejects(()=>continuous.analyze(f.p.id,f.input,submit),/是否接收未知/);const original=(await f.call(f.base)).value.continuousCreation.analyses[0];assert.equal(original.status,'unknown');assert.equal(original.submissionFailure,undefined);assert.equal((await f.call(f.base)).value.referencePlanning.requests.length,0);
 const same=await continuous.analyze(f.p.id,f.input,submit);assert.equal(same.requestId,original.requestId);assert.equal(same.status,'unknown');assert.equal(calls,1);await f.restart();
 const restored=createContinuousCreation(f.service,createReferencePlanning(f.service));const after=await restored.analyze(f.p.id,f.input,async()=>assert.fail('接收未知不能因桥记录缺失而重新提交'));assert.equal(after.requestId,original.requestId);assert.equal(after.status,'unknown');assert.equal(f.sent.length,0);
 await assert.rejects(()=>restored.analyze(f.p.id,{...f.input,instructions:'改变要求仍须先核对未决原分析'},async()=>assert.fail('未决原分析不能换身份派发')),/原分析仍待核实/);assert.equal((await f.call(f.base)).value.continuousCreation.analyses.length,1);
});

test('相同视觉依据并发采用、服务重启和迟到原回写只分析一次，草稿修订不会重新分析',async t=>{
 const f=await fixture(t);
 const [a,b]=await Promise.all([f.call(`${f.base}/continuous-analysis`,f.input),f.call(`${f.base}/continuous-analysis`,f.input)]);
 assert.equal(a.status,200);assert.equal(b.value.requestId,a.value.requestId);
 await new Promise(r=>setImmediate(r));assert.equal(f.sent.length,1);
 const envelope=f.sent[0];await f.restart();
 const replay=await f.call(`${f.base}/continuous-analysis`,f.input);assert.equal(replay.value.requestId,envelope.requestId);assert.equal(f.sent.length,1);
 const done=await callback(f,envelope);assert.equal(done.status,200);assert.equal(done.value.application.status,'applied');
 const p=(await f.call(f.base)).value,d=p.referencePlanning.draft;
 await f.call(`${f.base}/plan`,{...d,rows:[{...plan.rows[0],name:'修订底板'}],baseDigest:d.digest});
 const after=await f.call(`${f.base}/continuous-analysis`,f.input);assert.equal(after.status,200);assert.equal(f.sent.length,1);
 assert.equal(after.value.draft.rows[0].name,'修订底板');assert.equal((await f.call(f.base)).value.referencePlanning.approvals.length,0);
});

test('撤销画布编辑保留随后建立的分析选择与原请求，重开继续核对同一任务',async t=>{
 const f=await fixture(t);await f.call(f.base+'/text',{content:'可以撤销的画布文字'});
 const started=await f.call(f.base+'/continuous-analysis',f.input);await new Promise(r=>setImmediate(r));
 const original=f.sent[0],undone=await f.call(f.base+'/undo',{});assert.equal(undone.status,200);assert.equal(undone.value.pages[0].instances.length,0);
 assert.equal(undone.value.continuousCreation.analyses[0].requestId,original.requestId);assert.equal(undone.value.continuousCreation.selectedAnalyses[f.input.pageId],started.value.key);
 await f.call(f.base+'/save',{});await f.restart();
 assert.equal((await f.call(f.base+'/continuous-analysis',f.input)).value.requestId,original.requestId);assert.equal(f.sent.length,1);
 assert.equal((await callback(f,original)).value.application.status,'applied');
});

test('省略要求沿用已有长要求，明确修改只建立一份新分析，等待和未知状态保护旧成果及新范围制作',async t=>{
 const f=await fixture(t),original={...f.input,instructions:'这是既有页面的完整长要求：实际查看源图，完整底板、独立普通文字、原图边界和材质均须核对。'};
 await f.call(`${f.base}/continuous-analysis`,original);await new Promise(r=>setImmediate(r));await callback(f,f.sent[0]);
 const d=(await f.call(f.base)).value.referencePlanning.draft,{instructions,...withoutInstructions}=original;
 const reuse=await f.call(`${f.base}/continuous-analysis`,withoutInstructions);assert.equal(reuse.status,200);assert.equal(f.sent.length,1);assert.equal(reuse.value.draft.digest,d.digest);
 const revised={...f.input,instructions:'明确改变拆分要求：底板与外边框分别列出，普通文案继续独立。'};
 const [a,b]=await Promise.all([f.call(`${f.base}/continuous-analysis`,revised),f.call(`${f.base}/continuous-analysis`,revised)]);assert.equal(a.status,200);assert.equal(a.value.requestId,b.value.requestId);await new Promise(r=>setImmediate(r));assert.equal(f.sent.length,2);assert.equal(a.value.draft,null);
 let state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;assert.equal(state.draft.digest,d.digest);assert.equal(state.analysis.isCurrentDraft,false);assert.match(state.analysis.message,/旧范围.*新分析/);
 const blocked=await f.call(`${f.base}/continuous-create`,{pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'合格停止'});assert.equal(blocked.status,409);assert.match(blocked.value.error,/新分析/);
 const e=f.sent[1];await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'受控原分析返回待核实'},{Authorization:`Bearer ${e.callback.token}`});
 await f.restart();const same=await f.call(`${f.base}/continuous-analysis`,withoutInstructions);assert.equal(same.value.requestId,e.requestId);assert.equal(same.value.status,'unknown');assert.equal(f.sent.length,2);
 const conflict=await f.call(`${f.base}/continuous-analysis`,{...revised,instructions:'再次修改未决分析要求'});assert.equal(conflict.status,409);assert.match(conflict.value.error,/核对原分析/);assert.equal(f.sent.length,2);
 await callback(f,e,{...plan,rows:[{...plan.rows[0],name:'新要求底板'}]});state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;assert.equal(state.analysis.isCurrentDraft,true);assert.equal(state.draft.rows[0].name,'新要求底板');assert.equal((await f.call(f.base)).value.referencePlanning.versions.length,2);
});

test('首次制作的原审核完成回写携带实际交付观察，图片与独立文字自动装配且没有额外分析或生图请求',async t=>{
 const f=await fixture(t);await f.call(`${f.base}/continuous-analysis`,f.input);await new Promise(r=>setImmediate(r));
 const observation={componentId:'C01',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,referenceBBox:[0,0,80,48],includes:'底板',excludes:'领取',evidence:'实际源图观察',observationMethod:'actual-image-review',status:'observed'};
 await callback(f,f.sent[0],{...plan,rows:[{...plan.rows[0],description:'底板，排除领取'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],observations:[observation]});
 const d=(await f.call(f.base)).value.referencePlanning.draft;
 const first=await f.call(`${f.base}/continuous-create`,{pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,stopCondition:'本件一次，合格即停',actor:'user',purpose:'production'});assert.equal(first.status,200);
 await new Promise(r=>setImmediate(r));const e=f.sent.find(e=>e.context.kind==='component-generation');assert.ok(e);
 assert.equal(e.context.assemblyScope.batchId,first.value.batch.id);
 const textRef=e.context.assemblyScope.texts[0].textRef;
 const assemblyObservation={observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'实际对照源图与合格交付PNG的主体和透明留白',image:{referenceBBox:[0,0,80,48],placement:{x:50,y:60,width:200,height:100},z:0,evidence:'单独观察交付主体确定显示框'},texts:[{textRef,placement:{x:90,y:92,width:120,height:32},style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,createNew:true,evidence:'实际源图文字框和样式'}]};
 const done=await f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'原单件已合格交付并实际观察布局',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{taskId:e.context.id,assemblyObservation}},{Authorization:`Bearer ${e.callback.token}`});assert.equal(done.status,200,JSON.stringify(done.value));
 const current=(await f.call(f.base)).value.pages[0].instances;assert.equal(current.length,2);assert.deepEqual(current.map(n=>[n.type,n.x,n.y]),[['image',50,60],['text',90,92]]);
 const state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;assert.equal(state.assembly.status,'awaiting_layout_review');assert.equal(state.assembly.texts[0].status,'placed');assert.equal(f.sent.filter(e=>e.context.kind!=='page-closeout').length,2);
 await f.call(`${f.base}/open`,{});assert.equal((await f.call(f.base)).value.pages[0].instances.length,2);
});

test('合格结果按实际登记交付布局自动装配，历史失败不遮盖当前成果且人工修改受保护',async t=>{
 const f=await fixture(t);await f.call(`${f.base}/continuous-analysis`,f.input);await new Promise(r=>setImmediate(r));await callback(f,f.sent[0]);
 const d=(await f.call(f.base)).value.referencePlanning.draft;
 await f.call(`${f.base}/approve-plan`,{digest:d.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'一件一次',actor:'user',purpose:'production'});
 const a=(await f.call(f.base)).value.referencePlanning.approvals[0];
 const generation=createComponentGeneration(f.service,{adapter:async()=>({path:f.ref.path,sha256:f.ref.sha256,info:{controlled:true}})});
 const record={requestId:'qualified-original',text:'受控合格交付',...await generation.hooks.prepareRequest({requestId:'qualified-original',text:'受控合格交付',context:{projectId:f.p.id,pageId:f.input.pageId,approvalId:a.id,componentId:'C01',maxCalls:1}})};
 const q=await generation.hooks.completeRequest(record,{result:{taskId:record.context.id},source:{host:'controlled',interface:'test',responseId:'original'}});
 await generation.hooks.onRecordChange({...record,status:'failed',error:'原制作请求的历史失败，合格补充交付保留'});
 const batch=(await f.call(`${f.base}/continuous-create`,{pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:0})).value.batch;
 const layout={batchId:batch.id,sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'实际源图与交付主体分别观察，确定交付显示框',autoApply:true,images:[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:{x:50,y:60,width:200,height:100},z:0,placeExisting:true,evidence:'交付留白单独核对，显示框不等于源框'}],texts:[]};
 const registered=await f.call(`${f.base}/assembly-plan`,layout);assert.equal(registered.status,200);
 const current=(await f.call(f.base)).value.pages[0].instances[0];assert.deepEqual([current.x,current.y,current.width,current.height],[50,60,200,100]);
 let state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;assert.equal(state.cards[0].status,'qualified');assert.equal(state.assembly.qualified,1);assert.equal(state.scope.maxNewCalls,0);
 await f.call(`${f.base}/transform`,{pageId:f.input.pageId,instanceId:current.id,changes:{x:77}});
 await f.call(`${f.base}/advance-assembly`,{batchId:batch.id});
 assert.equal((await f.call(f.base)).value.pages[0].instances[0].x,77);
 assert.equal(f.sent.filter(e=>e.context.kind!=='page-closeout').length,1);
});

test('最后成员完成的自动方案保留先前成员的人工移动，越界文字归属只暂停该文字且不替代布局审核',async t=>{
 const f=await fixture(t);await f.call(`${f.base}/continuous-analysis`,f.input);await new Promise(r=>setImmediate(r));
 const rows=[{...plan.rows[0],description:'底板排除领取'},{id:'C02',name:'图标',description:'独立图标',outputType:'透明PNG',englishName:'icon'}];
 const observations=rows.map((r,i)=>({componentId:r.id,sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,referenceBBox:[i*40,0,i*40+40,40],includes:r.name,excludes:'普通文字',evidence:'实际看图确定边界',observationMethod:'actual-image-review',status:'observed'}));
 await callback(f,f.sent[0],{...plan,rows,ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],observations});
 const d=(await f.call(f.base)).value.referencePlanning.draft;
 const created=await f.call(`${f.base}/continuous-create`,{pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01','C02'],maxCalls:2,stopCondition:'每件各一次，合格即停',actor:'user',purpose:'production'});assert.equal(created.status,200);
 const finish=async(e,extraTexts=[])=>{const index=e.context.componentId==='C01'?0:1;return f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'实际合格交付和独立布局观察',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{taskId:e.context.id,assemblyObservation:{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'实际源图与交付主体对照',image:{referenceBBox:observations[index].referenceBBox,placement:{x:20+index*180,y:30,width:120,height:80},z:index,evidence:'交付主体显示框已独立观察'},texts:extraTexts}}},{Authorization:`Bearer ${e.callback.token}`});};
 await new Promise(r=>setImmediate(r));const first=f.sent.find(e=>e.context.componentId==='C01');assert.equal((await finish(first)).status,200);
 const original=(await f.call(f.base)).value.pages[0].instances.find(n=>n.name==='底板');
 await f.call(`${f.base}/transform`,{pageId:f.input.pageId,instanceId:original.id,changes:{x:111}});
 for(let i=0;i<250&&!f.sent.some(e=>e.context.componentId==='C02');i++)await new Promise(r=>setTimeout(r,20));
 const second=f.sent.find(e=>e.context.componentId==='C02');assert.ok(second,JSON.stringify((await f.call(f.base)).value.sceneAssembly));
 const done=await finish(second,[{textRef:'foreign-page:T001',content:'越界文字',createNew:true,placement:{x:0,y:0,width:100,height:30},style:{fontSize:20},z:9,evidence:'错误归属'}]);
 assert.equal(done.status,200);assert.equal(done.value.status,'completed');assert.equal(done.value.application.status,'applied');assert.equal(done.value.application.layoutObservation.status,'partial');assert.match(done.value.application.layoutObservation.conflicts.join(''),/冻结当前页清单/);
 const current=(await f.call(f.base)).value.pages[0].instances;assert.equal(current.find(n=>n.id===original.id).x,111);assert.equal(current.filter(n=>n.type==='image').length,2);assert.equal(current.some(n=>n.content==='越界文字'),false);
 const state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;assert.equal(state.assembly.qualified,2);assert.notEqual(state.assembly.layout.status,'pass');assert.equal(state.assembly.texts[0].status,'pending');assert.equal(f.sent.filter(e=>e.context.kind!=='page-closeout').length,3);
 const replay=await finish(second,[{textRef:'foreign-page:T001',content:'越界文字',createNew:true,placement:{x:0,y:0,width:100,height:30},style:{fontSize:20},z:9,evidence:'错误归属'}]);assert.equal(replay.status,200);assert.equal(replay.value.application.status,'applied');assert.equal((await f.call(f.base)).value.versions.length,2);assert.equal((await f.call(f.base)).value.pages[0].instances.length,2);
});

test('当前组件卡片使用实际观察，清单修订保留旧批准并一次确认当前成员，重放保持原批次',async t=>{
 const f=await fixture(t);await f.call(`${f.base}/continuous-analysis`,f.input);await new Promise(r=>setImmediate(r));
 const observation={componentId:'C01',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,referenceBBox:[0,0,80,48],includes:'实际底板',excludes:'周围装饰',evidence:'受控观察实际源图',observationMethod:'actual-image-review',status:'observed'};
 await callback(f,f.sent[0],{...plan,observations:[observation]});
 let d=(await f.call(f.base)).value.referencePlanning.draft;
 await f.call(`${f.base}/approve-plan`,{digest:d.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'一件合格即停',actor:'user',purpose:'production'});
 const rows=[...d.rows,{id:'C02',name:'图标',description:'完整独立图标',outputType:'透明PNG',englishName:'icon'},{id:'C03',name:'待观察件',description:'边界未明确',outputType:'透明PNG',englishName:'pending'}];
 const updated=await f.call(`${f.base}/plan`,{...d,baseDigest:d.digest,rows,observations:[observation,{...observation,componentId:'C02',referenceBBox:[80,0,120,40]}]});d=updated.value.referencePlanning.draft;
 const state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;
 assert.equal(state.cards[0].observation.includes,'实际底板');assert.equal(state.cards[2].status,'awaiting_observation');
 assert.deepEqual(state.scope.existingComponentIds,[]);assert.deepEqual(state.scope.newComponentIds,['C01','C02']);assert.deepEqual(state.scope.blockedComponentIds,['C03']);
 const create={pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d,{coverage:'partial'}),componentIds:['C01','C02','C03'],maxCalls:2,stopCondition:'当前两件各一次，合格即停',actor:'user',purpose:'production'};
 const first=await f.call(`${f.base}/continuous-create`,create);assert.equal(first.status,200,JSON.stringify(first.value));
 assert.equal(first.value.project.referencePlanning.approvals.length,2);assert.deepEqual(first.value.project.referencePlanning.approvals[1].componentIds,['C01','C02']);
 assert.deepEqual(first.value.batch.members.map(m=>m.maxCalls),[1,1]);
 const replay=await f.call(`${f.base}/continuous-create`,create);assert.equal(replay.value.batch.id,first.value.batch.id);assert.equal(replay.value.project.referencePlanning.approvals.length,2);
 const saved=(await f.call(`${f.base}/open`,{})).value;assert.equal(saved.sceneAssembly.batches.length,1);
});

test('绑定后首次布局观察迟到也依据绑定时初始目标保护手工移动，而非重新读取当前版本授权覆盖',async t=>{
 const f=await fixture(t);await f.call(`${f.base}/continuous-analysis`,f.input);await new Promise(r=>setImmediate(r));
 const observation={componentId:'C01',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,referenceBBox:[0,0,80,48],includes:'底板',excludes:'周围装饰',evidence:'源图实际观察',observationMethod:'actual-image-review',status:'observed'};
 await callback(f,f.sent[0],{...plan,observations:[observation]});const d=(await f.call(f.base)).value.referencePlanning.draft;
 await f.call(`${f.base}/continuous-create`,{pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,stopCondition:'一件一次',actor:'user',purpose:'production'});await new Promise(r=>setImmediate(r));
 const e=f.sent.find(e=>e.context.kind==='component-generation'),generation=createComponentGeneration(f.service,{adapter:async()=>({path:f.ref.path,sha256:f.ref.sha256,info:{controlled:true}})});
 const q=await generation.hooks.completeRequest({requestId:e.requestId,context:e.context},{result:{taskId:e.context.id}});
 const continuous=createContinuousCreation(f.service,createReferencePlanning(f.service));
 const bad=await continuous.observeDelivery(f.p.id,e.context.id,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:'wrong-source',evidence:'错源布局只拒绝布局',image:{referenceBBox:[0,0,80,48],placement:{x:20,y:30,width:100,height:80},z:0,evidence:'错源布局'},texts:[]});assert.equal(bad.status,'rejected');assert.equal((await f.call(f.base)).value.versions.length,1);assert.equal(continuous.inspect(f.p.id,f.input.pageId).cards[0].status,'qualified');
 await f.service.transform(f.p.id,q.binding.instanceId,{x:135},f.input.pageId);
 const result=await continuous.observeDelivery(f.p.id,e.context.id,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'同次实际源图和交付观察',image:{referenceBBox:[0,0,80,48],placement:{x:20,y:30,width:100,height:80},z:0,evidence:'独立交付主体显示框'},texts:[]});
 assert.equal(result.status,'partial');assert.match(result.conflicts.join(''),/人工编辑/);
 const current=(await f.call(f.base)).value.pages[0].instances[0];assert.equal(current.x,135);assert.equal(current.width,160);assert.equal(result.state.members[0].status,'placed');assert.equal(result.state.layout.status,'pending');
});
test('原权威事件的耗尽摘要决定连续主流程停止与零余额，重复操作不替代原请求',async t=>{
 const f=await fixture(t);await f.call(`${f.base}/continuous-analysis`,f.input);await new Promise(r=>setImmediate(r));
 await callback(f,f.sent[0],{...plan,observations:[{componentId:'C01',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,referenceBBox:[0,0,80,48],includes:'底板',excludes:'周围装饰',evidence:'源图实际观察',observationMethod:'actual-image-review',status:'observed'}]});
 const d=(await f.call(f.base)).value.referencePlanning.draft,input={pageId:f.input.pageId,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,stopCondition:'一件一次',actor:'user',purpose:'production'};
 await f.call(`${f.base}/continuous-create`,input);await new Promise(r=>setImmediate(r));const e=f.sent.find(e=>e.context.kind==='component-generation');
 const original=createComponentGeneration(f.service),record={requestId:e.requestId,context:e.context},op=(operation,args)=>original.hooks.progressRequest(record,{result:{taskId:e.context.id,operationId:`original-${operation}`,operation,arguments:args}});
 const ref=(await op('reference',{box:[0,0,80,48]})).authority;
 await op('initialize',{identity:{...ref,observation:{status:'observed',location:'受控夹具左上底板完整区域；测试不代表真实视觉验收',reference_sha256:ref.reference_sha256},visual_spec:{subject:'受控夹具中完整圆角底板',geometry:'完整的矩形边框与圆角',appearance:'受控确定的颜色和材质',details:'连续边框完整可见',exclusions:'普通文字及周围其他装饰',completion:'当前框内完整主体无需补全',effects:'受控样本无额外光效'},effects_kind:'none'},fallback:{background:'black',reason:'受控夹具浅色边缘在黑底可辨'}});
 const generation=createComponentGeneration(f.service,{adapter:async r=>{assert.equal(r.operation,'inspect');return {result:{summary:{reserved_calls:1,budget_exhausted:true,next_action:'stop_at_approved_limit'}}};}});
 await generation.hooks.progressRequest({requestId:e.requestId,context:e.context},{result:{taskId:e.context.id,operationId:'inspect-limit',operation:'inspect',arguments:{}}});
 const state=(await f.call(`${f.base}/continuous-state/${f.input.pageId}`)).value;assert.equal(state.cards[0].status,'budget_exhausted');assert.equal(state.scope.members[0].remainingCalls,0);assert.equal(state.scope.maxNewCalls,0);
 await f.call(`${f.base}/continuous-create`,{...input,maxCalls:0});assert.equal(f.sent.length,2);assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,1);
});
