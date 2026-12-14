import {fixtureProductionReview} from '../../test-support/production-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

const componentThread='00000000-0000-0000-0000-000000000072';
async function fixture(t,{controlledDelivery=false,diagnostics=false,requestFileIO}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-production-workflow-')),service=new ProjectService(root,{requestFileIO}),envelopes=[],proofs=new Map();
 const p=await service.create({name:'单界面组件制作',width:512,height:512});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'controlled-project',name:'受控宿主项目'});
 for(const role of ['planning','editing'])await service.bindConversation(p.id,{actor:'user',role,operationId:'bind-'+role,evidence:'受控宿主元数据',binding:{host:'local',projectId:'controlled-project',threadId:role==='editing'?componentThread:'00000000-0000-0000-0000-000000000071',title:role}});
 let ref,live,call;
 async function start(){
  live=await startTestServer(()=>createEditorServer({root,service,...(controlledDelivery?{componentOptions:{adapter:async r=>{assert.equal(r.operation,'delivery');return {path:ref.path,sha256:ref.sha256,info:{controlled:true}};}}}:{}),codex:{routing:true,executionScheduling:false,transport:{async submit(e){envelopes.push(e);return {}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),...(diagnostics?{verifyHostProbe:async({challenge})=>proofs.get(challenge.operationId)}:{verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(f=>({...f,readable:true}))})}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified'}]))}}));
  const token=(await(await fetch(live.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  call=async(path,body,headers={})=>{const r=await fetch(new URL(path,live.origin),{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 }
 async function stop(){if(live){live.server.closeAllConnections();await new Promise(r=>live.server.close(r));}while(service.assemblyAdvances?.size||service.saving.size)await Promise.all([...service.assemblyAdvances?.values()??[],...service.saving.values()]);}
 t.after(async()=>{await stop();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});await start();
 const base=`/api/projects/${p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 ref=(await call(base+'/references',{name:'满意图片.png',role:'structure',pageId:p.pages[0].id,png:png.toString('base64')})).value.referencePlanning.references.at(-1);
 const executors=new Map();
 const callback=(e,result,status='running',extra={})=>call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,...(result?{result:{imageCoordinationId:e.context.imageCoordinationId,...(executors.has(e.requestId)?{coordinatorThreadId:e.targetThreadId,executorId:executors.get(e.requestId)}:{}),...result}}:{}),...extra},{authorization:`Bearer ${e.callback.token}`});
 async function confirmDiagnostic(e){proofs.set(e.diagnostic.operationId,{status:'verified',files:e.diagnostic.files.map(file=>({...file,readable:true})),viewedImages:e.diagnostic.images,nativeEvidence:{itemId:'controlled-read-'+e.diagnostic.operationId}});return call(e.callback.url,{operationId:e.diagnostic.operationId,digest:e.diagnostic.digest},{authorization:'Bearer '+e.callback.token});}
 async function analyze(count=1,outputType='透明PNG',pageId=p.pages[0].id,source=ref){
  if(diagnostics){await call(base+'/conversations/diagnostics',{confirmed:true,role:'editing',operationId:'analysis-'+pageId,context:{kind:'reference-analysis',pageId,referenceIds:[source.id],visualBasis:{mode:'uploaded',referenceId:source.id}}});await confirmDiagnostic(envelopes.at(-1));}
  assert.equal((await call(base+'/continuous-analysis',{pageId,referenceIds:[source.id],visualBasis:{mode:'uploaded',referenceId:source.id}})).status,200);
  const e=await delivered('reference-analysis',null,pageId);
  const rows=Array.from({length:count},(_,i)=>({id:`C0${i+1}`,name:i?'关闭图标':'底板',description:'独立资源，排除领取文字',outputType,englishName:i?'close':'plate'}));
  const result={projectId:p.id,pageId,inputDigest:e.context.inputDigest,rows,ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[],observations:rows.map((row,i)=>({componentId:row.id,sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[i*40,0,i*40+40,40],includes:row.name,excludes:'领取',evidence:'受控边界观察',observationMethod:'actual-image-review',status:'observed'}))};
  const done=await call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控组件分析结果',source:{host:'local',interface:'controlled-test',responseId:e.requestId},result},{authorization:`Bearer ${e.callback.token}`});
  if(done.status!==200){const binding=(await call('/api/planning-codex/binding')).value,stored=await call('/api/planning-codex/requests/'+e.requestId,undefined,{'X-LayerScene-Session':binding.sessionToken});assert.fail(JSON.stringify({status:done.status,error:done.value.error,preservationError:stored.value.pendingReturn?.error}));}
  return (await call(base)).value.referencePlanning.draft;
 }
 async function delivered(kind,componentId,pageId){for(let i=0;i<300;i++){const e=envelopes.find(e=>e.context.kind===kind&&(!componentId||e.context.componentId===componentId)&&(!pageId||e.context.pageId===pageId));if(e)return e;await new Promise(r=>setTimeout(r,10));}assert.fail('没有收到预期的受控任务');}
 async function batchDelivered(batchId,componentId){
  const until=Date.now()+15000;let snapshot;
  while(Date.now()<until){
   const current=await call(base+'/continuous-state/'+p.pages[0].id);assert.equal(current.status,200);const batch=current.value.batch,member=batch?.members.find(m=>m.componentId===componentId);assert.equal(batch?.id,batchId);assert.ok(member);assert.equal(member.dispatchError,undefined,member.dispatchError);assert.equal(batch.lastError,undefined,batch.lastError);
   const task=current.value.details.tasks.find(t=>t.requestId===member.requestId);snapshot={batchId,componentId,requestId:member.requestId,taskStatus:task?.status,requestStatus:task?.requestStatus};assert.ok(!['failed','unknown'].includes(task?.requestStatus),JSON.stringify(snapshot));
   const e=envelopes.find(e=>e.requestId===member.requestId&&e.context.assemblyScope?.batchId===batchId);
   if(e){const binding=(await call('/api/component-codex/binding')).value,response=await call('/api/component-codex/requests/'+member.requestId,undefined,{'X-LayerScene-Session':binding.sessionToken});assert.equal(response.status,200);assert.equal(response.value.persistenceError,undefined);assert.equal(response.value.targetThreadId,componentThread);if(response.value.status==='queued')return e;assert.equal(response.value.status,'submitting',JSON.stringify(response.value));}
   await new Promise(r=>setTimeout(r,10));
  }
  assert.fail('原批次自动接续未达到原请求排队状态：'+JSON.stringify(snapshot));
 }
 const claim=(e,executorId,extra={})=>callback(e,{operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控外部工具返回，用于协议验收'},...extra});
 const begin=(e,executorId)=>{executors.set(e.requestId,executorId);return callback(e,{operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,evidence:'受控执行者开始读取本件冻结输入'});};
 return {root,service,p,base,ref,png,envelopes,get origin(){return live.origin;},get call(){return call;},callback,analyze,delivered,batchDelivered,claim,begin,confirmDiagnostic,async restart(){await stop();await start();}};
}

test('已分析工程确认制作后原地核验新增资料，冻结两件各两次与原图后只派发原制作',async t=>{
 const f=await fixture(t,{diagnostics:true}),list=await f.analyze(2,'单图'),previous=f.base+'/pending-drafts/earlier-analysis';
 await f.call(f.base+'/pending-drafts',{id:'earlier-analysis',role:'editing',operation:{path:f.base+'/continuous-analysis',input:{pageId:f.p.pages[0].id,referenceIds:[f.ref.id],visualBasis:{mode:'uploaded',referenceId:f.ref.id}}}});const reviewed=(await f.call(previous+'/review',{confirmed:true})).value;assert.equal((await f.call(previous+'/prepare-start',{confirmed:true,revision:reviewed.draft.revision})).value.draft.stage,'submitted');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#generation-button');
 for(const id of ['C01','C02']){page.$('#continuous-member-budget-'+id).value='2';page.$('#continuous-member-budget-'+id).oninput();}
 await page.click('#continuous-create');
 const saved=(await f.call(f.base+'/pending-drafts')).value.drafts[0],path=f.base+'/pending-drafts/'+saved.id;assert.equal(saved.role,'editing');assert.equal(saved.operation.path,f.base+'/continuous-create');assert.equal(saved.operation.input.maxCalls,4);assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,0);
 assert.equal(saved.stage,'preparing');assert.equal(saved.requestId,undefined);
 assert.equal(page.$('#component-generation').hidden,false);assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.match(page.$('#workflow-preflight').querySelector('p').textContent,/正在检查主聊天.*检查通过后会自动提交/);
 const preparing=(await f.call(path)).value.draft,summary=preparing.preparation.summary;assert.equal(summary.budget.maxCalls,4);assert.deepEqual(summary.budget.memberBudgets,[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}]);assert.equal(summary.budget.source.sha256,f.ref.sha256);assert.deepEqual(summary.budget.componentIds,['C01','C02']);
 const diagnostic=f.envelopes.at(-1);assert.equal(diagnostic.context.kind,'host-diagnostic');assert.equal(diagnostic.targetThreadId,componentThread);assert.ok(diagnostic.diagnostic.files.some(file=>file.path.endsWith('component-generation.md')));
 assert.equal((await f.confirmDiagnostic(diagnostic)).status,200);
 const started=(await f.call(path)).value;assert.equal(started.draft.stage,'submitted',JSON.stringify(started));assert.deepEqual(started.draft.operation,saved.operation);
 const production=await f.delivered('component-generation'),p=(await f.call(f.base)).value;assert.equal(production.targetThreadId,componentThread);assert.equal(production.context.source.sha256,f.ref.sha256);assert.equal(p.referencePlanning.approvals.length,1);assert.equal(p.referencePlanning.approvals[0].maxCalls,4);assert.deepEqual(p.referencePlanning.approvals[0].memberBudgets,[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}]);assert.equal(p.sceneAssembly.batches.length,1);assert.deepEqual(p.sceneAssembly.batches[0].members.map(m=>m.maxCalls),[2,2]);
 const count=f.envelopes.filter(e=>e.context.kind==='component-generation').length;await f.call(path+'/prepare-start',{confirmed:true,revision:saved.revision});await f.confirmDiagnostic(diagnostic);assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,count);assert.equal((await f.call(f.base)).value.referencePlanning.approvals.length,1);
 assert.equal(list.digest,saved.operation.input.listDigest);
 await page.advanceTimers(1500);assert.match(page.$('#workflow-preflight').querySelector('p').textContent,/任务已提交/);
});

test('一次批次业务确认冻结工程职责成员文字与成果范围，重开重传复用原批准，新增影响被拒绝',async t=>{
 const f=await fixture(t),d=await f.analyze(2,'单图');
 const input={pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01','C02'],maxCalls:3,memberBudgets:[{componentId:'C01',maxCalls:1},{componentId:'C02',maxCalls:2}],actor:'user',purpose:'production',stopCondition:'逐件合格即停，完成文字装配与保存；未知先核对'};
 const created=await f.call(f.base+'/continuous-create',input);assert.equal(created.status,200,JSON.stringify(created.value));
 const a=created.value.batch.confirmation.authorization;
 assert.equal(a.projectId,f.p.id);assert.equal(a.pageId,f.p.pages[0].id);assert.equal(a.listDigest,d.digest);
 assert.equal(a.conversation.threadId,componentThread);assert.equal(a.conversation.role,'editing');assert.equal(a.conversation.host,'local');
 assert.equal(a.interfaceVersionId,f.ref.id);assert.match(a.pageDigest,/^[a-f0-9]{64}$/);
 assert.deepEqual(a.members.map(m=>[m.componentId,m.row.name,m.maxCalls]),[['C01','底板',1],['C02','关闭图标',2]]);
 assert.deepEqual(a.texts.map(t=>t.content),['领取']);assert.equal(a.maxCalls,3);assert.equal(a.stopCondition,input.stopCondition);
 assert.deepEqual(a.operations,['qualified-assets','component-versions','image-placement','editable-text','assembly','save']);assert.equal(a.platformApproval,'independent');
 const dispatched=await f.delivered('component-generation');assert.deepEqual(dispatched.context.assemblyScope.authorization,a);
 await f.call(f.base+'/save',{});await f.restart();
 const replay=await f.call(f.base+'/continuous-create',input);assert.equal(replay.status,200,JSON.stringify(replay.value));assert.equal(replay.value.batch.id,created.value.batch.id);assert.deepEqual(replay.value.batch.confirmation.authorization,a);
 const changed=await f.call(f.base+'/continuous-create',{...input,maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}]});assert.equal(changed.status,409);
 const p=(await f.call(f.base)).value;assert.equal(p.referencePlanning.approvals.length,1);assert.equal(p.sceneAssembly.batches.length,1);assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,1);
});

test('Windows分析原返回短暂保存占用后形成唯一清单，原认证重开重传仍属同一请求',{skip:process.platform!=='win32'},async t=>{
 const faults=['EPERM','EACCES','EBUSY'];
 const f=await fixture(t,{requestFileIO:{async rename(from,to){if(to.includes('.planning-requests')&&JSON.parse(await readFile(from,'utf8')).record.pendingReturn&&faults.length)throw Object.assign(new Error('受控分析原返回短暂替换占用'),{code:faults.shift()});return rename(from,to);}}});
 const draft=await f.analyze(1,'单图'),e=f.envelopes.find(e=>e.context.kind==='reference-analysis'),binding=(await f.call('/api/planning-codex/binding')).value;
 const stored=(await f.call('/api/planning-codex/requests/'+e.requestId,undefined,{'X-LayerScene-Session':binding.sessionToken})).value;
 const event={requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:stored.response,source:stored.source,result:stored.result};
 await f.restart();const replay=await f.call('/api/planning-codex/callback/'+e.requestId,event,{authorization:'Bearer '+e.callback.token});assert.equal(replay.status,200,replay.value.error);assert.equal(replay.value.requestId,e.requestId);
 const project=(await f.call(f.base)).value;assert.equal(project.referencePlanning.versions.length,1);assert.equal(project.referencePlanning.draft.digest,draft.digest);assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,1);
});

test('Windows分析原返回持续保存受阻后同请求恢复，清单只保存一次且不重新派发',{skip:process.platform!=='win32'},async t=>{
 let blocked=true;
 const f=await fixture(t,{requestFileIO:{async rename(from,to){if(blocked&&to.includes('.planning-requests')&&JSON.parse(await readFile(from,'utf8')).record.pendingReturn)throw Object.assign(new Error('受控分析原返回持续替换占用'),{code:'EPERM'});return rename(from,to);}}});
 await assert.rejects(()=>f.analyze(1,'单图'),/"status":500/);
 const e=f.envelopes.find(e=>e.context.kind==='reference-analysis'),binding=(await f.call('/api/planning-codex/binding')).value,stored=(await f.call('/api/planning-codex/requests/'+e.requestId,undefined,{'X-LayerScene-Session':binding.sessionToken})).value;
 assert.equal(stored.status,'unknown');assert.equal(stored.reasonCode,'return-save-failed');assert.equal((await f.call(f.base)).value.referencePlanning.versions.length,0);
 const event=stored.pendingReturn.event;blocked=false;
 const recovered=await f.call('/api/planning-codex/callback/'+e.requestId,event,{authorization:'Bearer '+e.callback.token});assert.equal(recovered.status,200,recovered.value.error);assert.equal(recovered.value.requestId,e.requestId);
 await f.restart();const replay=await f.call('/api/planning-codex/callback/'+e.requestId,event,{authorization:'Bearer '+e.callback.token});assert.equal(replay.status,200);
 assert.equal((await f.call(f.base)).value.referencePlanning.versions.length,1);assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,1);
});

test('原批次两个成员由同一协调者持续提交并装配独立文字，重开重复操作不建立新版本或批准',async t=>{
 const f=await fixture(t,{controlledDelivery:true}),d=await f.analyze(2,'单图');
 const input={pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01','C02'],maxCalls:2,memberBudgets:[{componentId:'C01',maxCalls:1},{componentId:'C02',maxCalls:1}],actor:'user',purpose:'production',stopCondition:'每件一次，合格成果与独立文字装配并保存即停'};
 const created=await f.call(f.base+'/continuous-create',input);assert.equal(created.status,200);
 for(const [i,id]of ['C01','C02'].entries()){
  const e=await f.batchDelivered(created.value.batch.id,id);assert.equal(e.targetThreadId,componentThread);assert.deepEqual(e.context.assemblyScope.authorization,created.value.batch.confirmation.authorization);
  await f.claim(e,'two-member-image-owner');await f.begin(e,'two-member-image-owner');
  const observation={observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'受控外部审核与布局返回，不作为实际图片质量证据',image:{referenceBBox:[i*40,0,i*40+40,40],placement:{x:20+i*190,y:20,width:160,height:96},z:i,evidence:'受控交付主体显示框'},texts:i?[{textRef:e.context.assemblyScope.texts[0].textRef,placement:{x:40,y:180,width:120,height:30},style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:2,createNew:true,evidence:'受控独立文字显示框'}]:[]};
  const done=await f.callback(e,{taskId:e.context.id,assemblyObservation:observation},'completed',{response:'受控合格原成果协调提交',source:{host:'local',interface:'controlled-test',responseId:e.requestId}});assert.equal(done.status,200,JSON.stringify(done.value));
 }
 await f.call(f.base+'/save',{});await f.restart();const replay=await f.call(f.base+'/continuous-create',input);assert.equal(replay.status,200,JSON.stringify(replay.value));
 const p=(await f.call(f.base)).value;assert.equal(p.referencePlanning.approvals.length,1);assert.equal(p.componentGeneration.tasks.length,2);assert.equal(p.versions.length,2);assert.deepEqual(p.pages[0].instances.map(n=>n.type),['image','image','text']);assert.equal(p.pages[0].instances[2].content,'领取');assert.equal(p.sceneAssembly.batches.length,1);assert.equal(p.sceneAssembly.batches[0].id,created.value.batch.id);assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,2);
 assert.equal(p.componentGeneration.tasks.flatMap(t=>t.events).filter(e=>e.application.work).length,0,'受控交付替身不授予真实图片调用');
});

test('本批暂停后保全在途原合格版本和观察且保持画布，重开恢复只应用原结果一次',async t=>{
 const f=await fixture(t),d=await f.analyze(1,'单图'),sha=b=>createHash('sha256').update(b).digest('hex');
 const created=await f.call(f.base+'/continuous-create',{pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'一次，合格后装配与保存即停'});assert.equal(created.status,200);
 const e=await f.delivered('component-generation');await f.claim(e,'paused-worker');await f.begin(e,'paused-worker');
 let seq=0;const op=async(operation,args={})=>{const r=await f.callback(e,{taskId:e.context.id,operationId:'paused-production-'+(++seq),operation,arguments:args});assert.equal(r.status,200,JSON.stringify(r.value));return r.value.application;};
 const reference=(await op('reference',{box:[0,0,40,40]})).authority,ids=['subject','geometry','appearance','details','exclusions','completion','effects'];
 const identity={...reference,observation:{status:'observed',location:'受控暂停前单图底板边界',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取':'受控夹具底板已知外观事实'])),effects_kind:'none'};
 const initialized=await op('initialize',{identity}),reserved=await op('advance',{ready:{executor:'paused-worker',storage_verified:true}}),work=reserved.work;assert.equal(reserved.dispatchGranted,true);assert.equal(work.phase,'single');
 assert.equal((await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:false})).status,200);
 const raw={image_url:`data:image/png;base64,${f.png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));
 await op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(f.png),forwarded:true});
 const review={schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控测试审核，非真实图片质量证据',candidate_sha256:sha(f.png),identity_sha256:initialized.authority.identity_sha256,checks:Object.fromEntries(ids.map(id=>[id,{status:'pass',observed:'受控夹具该项符合独立指定的预期'}]))},output:{mode:'单图',status:'pass',details:'受控图片返回用于暂停恢复契约验证'}};
 assert.equal((await op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:review})).status,'delivered');
 const observation={observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'受控在途原合格结果观察',image:{referenceBBox:[0,0,40,40],placement:{x:20,y:30,width:160,height:96},z:0,evidence:'受控主体位置'},texts:[{textRef:e.context.assemblyScope.texts[0].textRef,placement:{x:40,y:180,width:120,height:30},style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,createNew:true,evidence:'受控独立文字位置'}]};
 const completed=await f.callback(e,{taskId:e.context.id,assemblyObservation:observation},'completed',{response:'受控暂停后的原合格交付',source:{host:'local',interface:'controlled-test',responseId:e.requestId}});assert.equal(completed.status,200,JSON.stringify(completed.value));
 const paused=(await f.call(f.base)).value;assert.equal(paused.versions.length,1);assert.deepEqual(paused.pages[0].instances,[]);assert.equal(paused.componentGeneration.tasks[0].deferredApplication,true);assert.equal(paused.componentGeneration.tasks[0].requestStatus,'completed');
 const summary=(await f.call(f.base+'/continuous-state/'+f.p.pages[0].id)).value.assembly;assert.equal(summary.qualified,1);assert.equal(summary.members[0].status,'pending_placement');assert.equal(summary.closeout.status,'paused');
 const versionId=paused.versions[0].id;await f.call(f.base+'/save',{});await f.restart();
 const resumed=await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:true});assert.equal(resumed.status,200,JSON.stringify(resumed.value));
 const p=(await f.call(f.base)).value;assert.equal(p.versions.length,1);assert.deepEqual(p.pages[0].instances.map(n=>[n.type,n.x,n.y]),[['image',20,30],['text',40,180]]);assert.equal(p.pages[0].instances[0].versionId,versionId);assert.equal(p.componentGeneration.tasks[0].deferredApplication,false);assert.equal(p.referencePlanning.approvals.length,1);
 await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:true});const repeated=(await f.call(f.base)).value;assert.equal(repeated.versions.length,1);assert.equal(repeated.pages[0].instances.length,2);assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,1);assert.equal(p.componentGeneration.tasks.flatMap(t=>t.events).filter(e=>e.application.work).length,1);
});

test('更换主聊天后合法迟到交付保存原版本，旧执行权与批准保持且新派发须核对',async t=>{
 const f=await fixture(t,{controlledDelivery:true}),d=await f.analyze(1,'单图');
 const input={pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'一次，合格即停'};
 await f.call(f.base+'/continuous-create',input);const e=await f.delivered('component-generation');await f.claim(e,'original-owner-worker');await f.begin(e,'original-owner-worker');
 const before=(await f.call(f.base)).value,old=before.conversationBindings.editing.current,original=structuredClone(before.componentGeneration.tasks[0]);
 await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',operationId:'controlled-owner-change',previousBindingId:old.id,evidence:'受控宿主切换真实绑定选择器',binding:{host:'local',projectId:'controlled-project',threadId:'00000000-0000-0000-0000-000000000073',title:'新组件制作聊天'}});
 const forged=await f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:'00000000-0000-0000-0000-000000000073',status:'completed',response:'新聊天不能冒领旧请求',source:{host:'local',interface:'controlled-test',responseId:e.requestId},result:{taskId:e.context.id}},{authorization:'Bearer '+e.callback.token});assert.equal(forged.status,409);
 const late=await f.callback(e,{taskId:e.context.id},'completed',{response:'旧职责迟到成果',source:{host:'local',interface:'controlled-test',responseId:e.requestId}});assert.equal(late.status,200,JSON.stringify(late.value));
 const replay=await f.call(f.base+'/continuous-create',input);assert.equal(replay.status,409);assert.match(replay.value.error,/审阅新增影响/);
 const recovery=(await f.call(f.base+'/generation-recovery')).value.tasks.find(t=>t.task.requestId===e.requestId);assert.equal(recovery.canContinue,false);assert.doesNotMatch(recovery.issues.join('；'),/职责归属已变化/);
 const p=(await f.call(f.base)).value;assert.equal(p.versions.length,1);assert.equal(p.pages[0].instances.length,0);assert.equal(p.referencePlanning.approvals.length,1);assert.equal(p.sceneAssembly.batches.length,1);assert.equal(p.componentGeneration.tasks[0].request.execution.executorId,'original-owner-worker');
 assert.equal(p.componentGeneration.tasks[0].request.targetThreadId,e.targetThreadId);assert.deepEqual(p.componentGeneration.tasks[0].request.conversation,original.request.conversation);assert.deepEqual(p.componentGeneration.tasks[0].workflow,original.workflow);assert.deepEqual(p.referencePlanning.approvals,before.referencePlanning.approvals);assert.deepEqual(await f.service.asset(f.p.id,p.versions[0].id),f.png);
 await f.call(f.base+'/save',{});await f.restart();const reopened=(await f.call(f.base+'/open',{})).value;assert.equal(reopened.versions.length,1);assert.equal(reopened.componentGeneration.tasks[0].request.targetThreadId,e.targetThreadId);assert.deepEqual(reopened.componentGeneration.tasks[0].workflow,original.workflow);
});

test('主聊天接续后原已领取执行者继续冻结初始化与唯一许可，新聊天不能冒领或增加预算',async t=>{
 const f=await fixture(t),d=await f.analyze(1,'单图'),created=await f.call(f.base+'/continuous-create',{pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'原范围最多一次，未知必须核对'});
 assert.equal(created.status,200);const e=await f.delivered('component-generation');await f.call(f.base+'/text',{content:'可撤销用户编辑'});await f.claim(e,'historical-owner');await f.begin(e,'historical-owner');
 const undone=await f.call(f.base+'/undo',{});assert.equal(undone.status,200);assert.equal(undone.value.componentImageCoordination.images[0].owner?.executorId,'historical-owner');
 const original=(await f.call(f.base)).value,old=original.conversationBindings.editing.current;
 await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',operationId:'historical-owner-continuation',previousBindingId:old.id,evidence:'受控明确接续，只改变后续新请求归属',binding:{host:'local',projectId:'controlled-project',threadId:'00000000-0000-0000-0000-000000000073',title:'接续主聊天'}});
 let seq=0;const op=async(operation,args={},extra={})=>f.callback(e,{taskId:e.context.id,operationId:'historical-op-'+(++seq),operation,arguments:args,...extra});
 const ref=await op('reference',{box:[0,0,40,40]});assert.equal(ref.status,200);
 const keys=['subject','geometry','appearance','details','exclusions','completion','effects'],identity={...ref.value.application.authority,observation:{status:'observed',location:'受控历史原边界',reference_sha256:ref.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(keys.map(k=>[k,k==='exclusions'?'排除普通文字领取':'受控原规格主体已知外观'])),effects_kind:'none'};
 const initialized=await op('initialize',{identity});assert.equal(initialized.status,200,JSON.stringify(initialized.value));
 const recovered=(await f.call(f.base+'/generation-recovery')).value.tasks.find(t=>t.task.requestId===e.requestId);assert.equal(recovered.canContinue,true,JSON.stringify(recovered.issues));
 const wrongOwner=await op('advance',{ready:{executor:'new-owner',storage_verified:true}},{executorId:'new-owner'});assert.equal(wrongOwner.status,409);
 const input={taskId:e.context.id,operationId:'historical-one-permit',operation:'advance',arguments:{ready:{executor:'historical-owner',storage_verified:true}}},reserved=await f.callback(e,input);assert.equal(reserved.status,200,JSON.stringify(reserved.value));assert.equal(reserved.value.application.dispatchGranted,true);
 const duplicate=await f.callback(e,input);assert.equal(duplicate.status,200);assert.equal(duplicate.value.application.dispatchGranted,false);
 const after=(await f.call(f.base)).value,task=after.componentGeneration.tasks[0];assert.equal(task.events.filter(v=>v.application.work).length,1);assert.equal(task.attempt.attempt_id,reserved.value.application.work.attempt_id);assert.equal(task.request.execution.executorId,'historical-owner');assert.deepEqual(task.workflow,original.componentGeneration.tasks[0].workflow);assert.deepEqual(after.referencePlanning.approvals,original.referencePlanning.approvals);
 assert.equal((await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:true})).status,409);
});

test('组件制作由原职责聊天派发无历史执行者，缺委派或开始证据不能制作及完成，重开保持原执行身份',async t=>{
 const f=await fixture(t),d=await f.analyze();
 const input={pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,memberBudgets:[{componentId:'C01',maxCalls:1}],actor:'user',purpose:'production',stopCondition:'本件一次，合格即停'};
 const created=await f.call(f.base+'/continuous-create',input);assert.equal(created.status,200,JSON.stringify(created.value));
 const e=await f.delivered('component-generation');assert.equal(e.targetThreadId,componentThread);
 assert.equal(e.executionContract?.protocol,'component-image-coordination-v1');
 const op={taskId:e.context.id,operationId:'observe-before-start',operation:'reference',arguments:{box:[0,0,40,40]}};
 assert.equal((await f.callback(e,op)).status,409);
 assert.equal((await f.claim(e,'fresh-one',{forkTurns:'all'})).status,409);
 assert.equal((await f.claim(e,'fresh-one',{delegation:{tool:'collaboration.spawn_agent'}})).status,409);
 const claimed=await f.claim(e,'fresh-one');assert.equal(claimed.status,200,JSON.stringify(claimed.value));assert.equal(claimed.value.application.executionGranted,true);
 assert.equal((await f.callback(e,op)).status,409);
 assert.equal((await f.begin(e,'other-agent')).status,409);
 assert.equal((await f.begin(e,'fresh-one')).status,200);
 const observed=await f.callback(e,op);assert.equal(observed.status,200,JSON.stringify(observed.value));
 const completion=await f.callback(e,{taskId:e.context.id},'completed',{response:'未审核的受控完成声明',source:{host:'local',interface:'controlled-test',responseId:e.requestId}});assert.equal(completion.status,409);
 await f.restart();
 const replay=await f.claim(e,'fresh-one');assert.equal(replay.value.application.executionGranted,false);
 assert.equal((await f.claim(e,'other-agent')).status,409);
 const project=(await f.call(f.base)).value,task=project.componentGeneration.tasks[0];
 assert.equal(task.request.execution.executorId,'fresh-one');assert.equal(task.request.execution.evidenceKind,'reported-tool-result');
 assert.equal(task.request.execution.delegation.toolResult.agent_id,'fresh-one');
 assert.equal(project.referencePlanning.approvals.length,1);assert.equal(project.versions.length,0);assert.equal(task.maxCalls,1);assert.equal(task.events.some(v=>v.application.work),false);
});

test('组件成果只接受原协调职责提交，限定执行者身份及缺少审核的原候选保持保护',async t=>{
 const f=await fixture(t),d=await f.analyze(1,'单图');
 await f.call(f.base+'/continuous-create',{pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'本件一次，合格即停'});
 const e=await f.delivered('component-generation');
 assert.equal(e.executionContract.submissionOwner,'image-coordinator');
 await f.claim(e,'limited-worker');await f.begin(e,'limited-worker');
 const post=(result,status='running',source={host:'local',interface:'controlled-test',responseId:e.requestId})=>f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控成果提交',source}:{})},{authorization:`Bearer ${e.callback.token}`});
 const operation={taskId:e.context.id,imageCoordinationId:e.context.imageCoordinationId,operationId:'coordinator-reference',operation:'reference',arguments:{box:[0,0,40,40]}};
 assert.equal((await post(operation)).status,409,'缺少协调提交归属不能操作');
 assert.equal((await post({...operation,coordinatorThreadId:'wrong-thread',executorId:'limited-worker'})).status,409);
 assert.equal((await post({...operation,coordinatorThreadId:e.targetThreadId,executorId:'other-worker'})).status,409);
 const observed=await post({...operation,coordinatorThreadId:e.targetThreadId,executorId:'limited-worker'});assert.equal(observed.status,200,JSON.stringify(observed.value));
 assert.equal((await post({taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'limited-worker'},'completed')).status,409,'协调提交仍须原skill实际审核');
 const p=(await f.call(f.base)).value;assert.equal(p.versions.length,0);assert.equal(p.componentGeneration.tasks[0].events.length,1);
});

test('制作执行身份与装配冻结范围随工程保存重开和备份恢复保全，副本只能查看原许可来源',async t=>{
 const f=await fixture(t),draft=await f.analyze();
 const created=await f.call(f.base+'/continuous-create',{pageId:f.p.pages[0].id,listDigest:draft.digest,productionReview:fixtureProductionReview(draft),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'本件一次，合格即停'});assert.equal(created.status,200);
 const e=await f.delivered('component-generation');await f.claim(e,'delivery-frozen-executor');await f.begin(e,'delivery-frozen-executor');
 const before=(await f.call(f.base)).value,task=before.componentGeneration.tasks[0];
 assert.equal(task.request.execution.executorId,'delivery-frozen-executor');assert.equal(task.assemblyScope.batchId,created.value.batch.id);
 await f.call(f.base+'/save',{});await f.restart();
 const reopened=(await f.call(f.base+'/open',{})).value;
 assert.deepEqual(reopened.componentGeneration.tasks,before.componentGeneration.tasks);assert.deepEqual(reopened.sceneAssembly,before.sceneAssembly);assert.deepEqual(reopened.conversationBindings,before.conversationBindings);
 const archive=(await f.call(f.base+'/backup',{})).value,recovered=await f.call('/api/project-import',{archive});assert.equal(recovered.status,201,JSON.stringify(recovered.value));
 const copy=recovered.value.project,base=`/api/projects/${copy.id}`;
 assert.deepEqual(copy.componentGeneration.tasks,reopened.componentGeneration.tasks);assert.deepEqual(copy.sceneAssembly,reopened.sceneAssembly);
 assert.equal(copy.conversationBindings.planning.current,null);assert.equal(copy.conversationBindings.editing.current,null);
 assert.equal(copy.conversationBindings.sources.at(-1).editing.current.threadId,componentThread);
 assert.ok(copy.portableRecovery.requestIds.includes(e.requestId));assert.ok(copy.portableRecovery.approvalIds.includes(task.approval.id));
 const count=f.envelopes.length,status=(await f.call(base+'/recovery-status')).value;
 assert.equal(status.tasks[0].dispatchGranted,false);assert.equal(status.tasks[0].canContinue,false);assert.equal(status.tasks[0].task.request.execution.executorId,'delivery-frozen-executor');
 const denied=await f.call(base+'/recover-generation',{requestId:e.requestId,evidence:'查看恢复副本的原执行项'});assert.equal(denied.status,409);assert.match(denied.value.error,/原工程|历史|冻结路径/);
 assert.equal(f.envelopes.length,count);assert.deepEqual((await f.call(base)).value.componentGeneration.tasks,reopened.componentGeneration.tasks);
 assert.deepEqual((await f.call(f.base)).value.componentGeneration.tasks,reopened.componentGeneration.tasks);
});

test('原随附账本要求实际候选审核，内容失败与保存受阻均恢复原批准，合格后自动装配并停止调用',async t=>{
 const f=await fixture(t),d=await f.analyze(1,'单图'),sha=b=>createHash('sha256').update(b).digest('hex');
 const created=await f.call(f.base+'/continuous-create',{pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01'],maxCalls:2,actor:'user',purpose:'production',stopCondition:'本件最多两次，合格即停'});assert.equal(created.status,200);
 const e=await f.delivered('component-generation');await f.claim(e,'fresh-reviewed');await f.begin(e,'fresh-reviewed');let seq=0;
 const op=async(operation,args={})=>{const r=await f.callback(e,{taskId:e.context.id,operationId:'production-'+(++seq),operation,arguments:args});assert.equal(r.status,200,JSON.stringify(r.value));return r.value.application;};
 const reference=(await op('reference',{box:[0,0,40,40]})).authority;
 const ids=['subject','geometry','appearance','details','exclusions','completion','effects'];
 const identity={...reference,observation:{status:'observed',location:'受控单图底板边界',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取':'受控夹具底板已知外观事实'])),effects_kind:'none'};
 const initialized=await op('initialize',{identity}),identitySha256=initialized.authority.identity_sha256;
 await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:false});
 const pausedAdvance=await f.callback(e,{taskId:e.context.id,operationId:'paused-before-call',operation:'advance',arguments:{ready:{executor:'fresh-reviewed',storage_verified:true}}});assert.equal(pausedAdvance.status,409);assert.match(pausedAdvance.value.error,/本批已暂停/);
 await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:true});
 const save=async work=>{const raw={image_url:`data:image/png;base64,${f.png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(f.png),forwarded:true});};
 const first=await op('advance',{ready:{executor:'fresh-reviewed',storage_verified:true}});assert.equal(first.dispatchGranted,true);assert.equal(first.work.phase,'single');
 const taskState=(await f.call(f.base+'/task-recovery')).value.tasks.find(t=>t.requestId===e.requestId);
 assert.equal(taskState.execution.executorId,'fresh-reviewed');assert.equal(taskState.execution.state,'running');assert.equal(taskState.imageExecution.state,'reserved');assert.equal(taskState.imageExecution.startedAt,undefined);
 await save(first.work);
 const unreviewed=await f.callback(e,{taskId:e.context.id},'completed',{response:'候选仍待审核',source:{host:'local',interface:'controlled-test',responseId:e.requestId}});assert.equal(unreviewed.status,409);
 await op('reject-reviewed',{component_id:'C01',phase:'single',attempt_id:first.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控首轮底板边框缺失',review:{content_status:'fail',details:'受控夹具边框检查未满足预期'}});
 const second=await op('advance',{ready:{executor:'fresh-reviewed',storage_verified:true}});assert.equal(second.dispatchGranted,true);assert.notEqual(second.work.attempt_id,first.work.attempt_id);assert.equal(second.work.correction.sources[0].reason,'受控首轮底板边框缺失');await save(second.work);
 const review={schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控测试审核，非真实图片质量证据',candidate_sha256:sha(f.png),identity_sha256:identitySha256,checks:Object.fromEntries(ids.map(id=>[id,{status:'pass',observed:'受控夹具该项符合独立指定的预期'}]))},output:{mode:'单图',status:'pass',details:'受控图片返回用于本地契约验证'}};
 const committed=await op('commit-reviewed',{component_id:'C01',phase:'single',attempt_id:second.work.attempt_id,review_note:review});assert.equal(committed.status,'delivered',JSON.stringify(committed));
 await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:false});
 const textRef=e.context.assemblyScope.texts[0].textRef;
 const blockedAssets=join(f.root,f.p.id,'assets');await writeFile(blockedAssets,'受控文件系统保存故障');
 const completed=await f.callback(e,{taskId:e.context.id,assemblyObservation:{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'受控源图与交付布局观察',image:{referenceBBox:[0,0,40,40],placement:{x:10,y:20,width:400,height:250},z:0,evidence:'受控交付主体显示框'},texts:[{textRef,placement:{x:40,y:80,width:120,height:30},style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,createNew:true,evidence:'受控独立文字布局'}]}},'completed',{response:'受控原账本审核交付完成',source:{host:'local',interface:'controlled-test',responseId:e.requestId}});
 assert.equal(completed.status,500,JSON.stringify(completed.value));
 const blocked=(await f.call(f.base)).value.componentGeneration.tasks[0];assert.equal(blocked.requestStatus,'unknown');assert.equal(blocked.request.reasonCode,'return-save-failed');assert.ok(blocked.request.pendingReturn);assert.equal(blocked.events.filter(event=>event.application.work).length,2);
 await rm(blockedAssets);await f.restart();
 const recovered=await f.call(f.base+'/recover-task-return',{stage:'component',requestId:e.requestId});assert.equal(recovered.status,200,JSON.stringify(recovered.value));
 const preserved=(await f.call(f.base)).value;assert.equal(preserved.versions.length,1);assert.deepEqual(preserved.pages[0].instances,[]);assert.equal(preserved.componentGeneration.tasks[0].deferredApplication,true);
 const resumed=await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id,enabled:true});assert.equal(resumed.status,200,JSON.stringify(resumed.value));assert.equal((await f.call(f.base)).value.versions[0].id,preserved.versions[0].id);
 const state=(await f.call(f.base+'/continuous-state/'+f.p.pages[0].id)).value;assert.equal(state.assembly.qualified,1);assert.equal(state.assembly.status,'awaiting_layout_review');
 const project=(await f.call(f.base)).value,task=project.componentGeneration.tasks[0];assert.equal(task.events.filter(event=>event.application.work).length,2);assert.equal(task.maxCalls,2);assert.equal(project.referencePlanning.approvals.length,1);assert.equal(project.versions.length,1);
 assert.equal(project.versions[0].generation.completionSource.submissionOwner,'image-coordinator');assert.equal(project.versions[0].generation.completionSource.executorId,'fresh-reviewed');
 assert.equal(project.pages[0].instances.find(n=>n.type==='text').content,'领取');
 const duplicate=await f.call(f.base+'/recover-task-return',{stage:'component',requestId:e.requestId});assert.equal(duplicate.status,200);assert.equal((await f.call(f.base)).value.versions.length,1);
 await f.call(f.base+'/undo',{});await f.call(f.base+'/undo',{});const undone=(await f.call(f.base)).value.pages[0].instances;assert.equal(undone.filter(n=>n.type==='image').length,0);
 await f.call(f.base+'/recover-task-return',{stage:'component',requestId:e.requestId});assert.deepEqual((await f.call(f.base)).value.pages[0].instances,undone);
 await f.call(f.base+'/advance-assembly',{batchId:created.value.batch.id});assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,1);
});

test('一件明确未调用的失败保留原因与原分配，原图片级协调者接续后续成员并装配普通文字',async t=>{
 const f=await fixture(t,{controlledDelivery:true}),d=await f.analyze(2);
 const created=await f.call(f.base+'/continuous-create',{pageId:f.p.pages[0].id,listDigest:d.digest,productionReview:fixtureProductionReview(d),componentIds:['C01','C02'],maxCalls:2,memberBudgets:[{componentId:'C01',maxCalls:1},{componentId:'C02',maxCalls:1}],actor:'user',purpose:'production',stopCondition:'每件一次，合格即停，单件失败继续其他成员'});
 assert.equal(created.status,200,JSON.stringify(created.value));
 const first=await f.delivered('component-generation','C01');
 assert.equal((await f.claim(first,'fresh-failed')).value.application.executionGranted,true);await f.begin(first,'fresh-failed');
 assert.equal((await f.callback(first,null,'failed',{error:'受控输入准备失败，本件未领取图片许可'})).status,200);
 const second=await f.delivered('component-generation','C02');assert.equal(second.targetThreadId,first.targetThreadId);
 assert.equal((await f.claim(second,'fresh-next')).status,409);
 assert.equal((await f.claim(second,'fresh-failed')).value.application.executionGranted,true);await f.begin(second,'fresh-failed');
 const textRef=second.context.assemblyScope.texts[0].textRef;
 const done=await f.callback(second,{taskId:second.context.id,assemblyObservation:{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'受控布局观察只用于状态装配验收',image:{referenceBBox:[40,0,80,40],placement:{x:390,y:20,width:64,height:64},z:1,evidence:'受控独立图标显示框'},texts:[{textRef,placement:{x:150,y:400,width:120,height:32},style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:2,createNew:true,evidence:'受控普通文字框'}]}},'completed',{response:'受控合格交付替身结果',source:{host:'local',interface:'controlled-test',responseId:second.requestId}});
 assert.equal(done.status,200,JSON.stringify(done.value));
 const state=(await f.call(f.base+'/continuous-state/'+f.p.pages[0].id)).value;
 assert.equal(state.cards.find(c=>c.componentId==='C01').error,'受控输入准备失败，本件未领取图片许可');
 assert.equal(state.cards.find(c=>c.componentId==='C01').status,'failed');
 assert.deepEqual(state.assembly.missing,['C01']);assert.equal(state.assembly.qualified,1);assert.equal(state.assembly.texts[0].status,'placed');assert.equal(state.assembly.layout.status,'pending');
 const project=(await f.call(f.base)).value;
 assert.deepEqual(project.pages[0].instances.map(n=>[n.type,n.x,n.y]),[['image',390,20],['text',150,400]]);
 assert.deepEqual(project.componentGeneration.tasks.map(t=>t.maxCalls),[1,1]);assert.equal(project.referencePlanning.approvals.length,1);assert.equal(project.referencePlanning.approvals[0].maxCalls,2);
 const text=project.pages[0].instances.find(n=>n.type==='text');
 const edited=await f.call(f.base+'/text/'+text.id,{pageId:f.p.pages[0].id,content:'已领取'});assert.equal(edited.status,200,JSON.stringify(edited.value));
 assert.equal((await f.call(f.base)).value.pages[0].instances.find(n=>n.id===text.id).content,'已领取');
 assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,2);
});

test('多界面组件状态在画布持续更新，未知与失败独立可达，重开及迟到交付保留人工文字和原额度',async t=>{
 const f=await fixture(t,{controlledDelivery:true}),first=f.p.pages[0],draft=await f.analyze(1,'单图');
 const submit=(pageId,listDigest)=>f.call(f.base+'/continuous-create',{pageId,listDigest,productionReview:fixtureProductionReview(f.service.current(f.p.id).referencePlanning.versions.find(d=>d.digest===listDigest)),componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'每件一次，合格即停，独立界面继续'});
 assert.equal((await submit(first.id,draft.digest)).status,200);
 const second=(await f.call(f.base+'/pages',{operationId:'second-recovery-page',name:'独立奖励页',width:512,height:512})).value.pages.at(-1);
 const source=(await f.call(f.base+'/references',{pageId:second.id,name:'奖励页.png',role:'structure',png:f.png.toString('base64')})).value.referencePlanning.references.at(-1),otherDraft=await f.analyze(1,'单图',second.id,source);
 assert.equal((await submit(second.id,otherDraft.digest)).status,200);
 const a=await f.delivered('component-generation','C01',first.id),b=await f.delivered('component-generation','C01',second.id);
 assert.equal(a.targetThreadId,b.targetThreadId);assert.notEqual(a.context.id,b.context.id);assert.notEqual(a.context.approval.id,b.context.approval.id);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 await f.claim(a,'recovery-page-a');await f.begin(a,'recovery-page-a');await f.claim(b,'recovery-page-b');await f.begin(b,'recovery-page-b');
 await page.advanceTimers(1500);
 const pageButton=id=>page.$('#page-list').children.find(n=>n.dataset.pageId===id);
 assert.match(pageButton(first.id).textContent,/制作中/);assert.match(pageButton(second.id).textContent,/制作中/);
 await f.callback(a,null,'unknown',{error:'受控原执行者回执待核对'});await f.callback(b,null,'failed',{error:'受控第二界面局部失败'});await page.advanceTimers(1500);
 assert.match(pageButton(first.id).textContent,/结果待核实/);assert.match(pageButton(second.id).textContent,/需要处理/);
 await page.click('#task-recovery-button');const summary=(await f.call(f.base+'/task-recovery')).value,ta=summary.tasks.find(t=>t.requestId===a.requestId),tb=summary.tasks.find(t=>t.requestId===b.requestId);
 assert.equal(ta.state,'unknown');assert.equal(tb.state,'failed');assert.equal(ta.remainingCalls,1);assert.equal(tb.remainingCalls,1);assert.equal(ta.actions.continueOriginal,false);
 await page.click('#task-recovery-open-'+b.requestId);assert.equal(page.$('#component-generation').hidden,false);await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);
 const text=(await f.call(f.base+'/text',{pageId:second.id,content:'人工保留文字',x:14,y:24,width:120,height:30}));assert.equal(text.status,200,JSON.stringify(text.value));
 const manual=text.value.pages.find(p=>p.id===second.id).instances.find(n=>n.type==='text');
 await f.call(f.base+'/save',{});await f.restart();
 const reopened=(await f.call(f.base+'/open',{})).value,original=reopened.componentGeneration.tasks.find(t=>t.requestId===a.requestId);
 assert.equal(original.request.execution.executorId,'recovery-page-a');assert.equal(original.approval.id,a.context.approval.id);assert.equal(original.maxCalls,1);
 const done=await f.callback(a,{taskId:a.context.id},'completed',{response:'受控原合格交付迟到返回',source:{host:'local',interface:'controlled-test',responseId:a.requestId}});assert.equal(done.status,200,JSON.stringify(done.value));
 const final=(await f.call(f.base)).value;
 assert.deepEqual(final.pages.find(p=>p.id===second.id).instances.find(n=>n.id===manual.id),manual);
 assert.equal(final.componentGeneration.tasks.length,2);assert.deepEqual(final.componentGeneration.tasks.map(t=>t.maxCalls),[1,1]);
 assert.equal(final.componentGeneration.tasks.find(t=>t.requestId===a.requestId).binding.versionId,final.versions.at(-1).id);
 assert.equal(final.componentGeneration.tasks.find(t=>t.requestId===b.requestId).error,'受控第二界面局部失败');
 assert.equal(f.envelopes.filter(e=>e.context.kind==='component-generation').length,2);
});
