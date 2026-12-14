import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {startTestServer} from '../../test-support/test-server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';

async function editorFixture(t,{delivery}={}){
 const root=await mkdtemp(join(process.cwd(),'.scratch','ls-recovery-http-')),service=new ProjectService(root),project=await service.create({name:'恢复原制作',width:512,height:512}),submissions=[];
 let server;const f={root,service,project,submissions};
 async function start(){
  ({server}=await startTestServer(()=>createEditorServer({root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){submissions.push(envelope);if(delivery)throw Object.assign(new Error('受控消息通道故障'),{delivery});return {};}}}})));
  f.origin=`http://127.0.0.1:${server.address().port}`;const html=await(await fetch(f.origin)).text();f.token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 }
 const close=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 f.restart=async()=>{await close();f.service=new ProjectService(root);await f.service.open(project.id);await start();};
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});return f;
}

test('恢复核对HTTP返回本工程任务摘要，凭据保护且不向聊天提交制作',async t=>{
 const f=await editorFixture(t),path=`${f.origin}/api/projects/${f.project.id}/generation-recovery`;
 assert.equal((await fetch(path)).status,403);
 const response=await fetch(path,{headers:{'X-LayerScene-Token':f.token}});
 assert.equal(response.status,200);assert.deepEqual((await response.json()).tasks,[]);assert.equal(f.submissions.length,0);
});

import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {openComponentPanel} from '../../test-support/component-page.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
async function openTaskCenter(t,f){
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');
 return {page,root:page.$('#task-recovery'),elements:{get:id=>page.$('#'+id),has:id=>!!page.$('#'+id)},click:id=>page.click('#'+id)};
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function queuedTask(f,{throughBridge=false,withAssembly=false}={}){
 const planning=createReferencePlanning(f.service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(f.project.id,{name:'original.png',role:'structure',png:png.toString('base64')}),reference=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控清单',context:{projectId:f.project.id,pageId:f.project.pages[0].id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:f.project.id,pageId:f.project.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板，排除普通文字领取',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=planning.state(f.project.id).draft;await planning.approve(f.project.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格即停，批准上限停止',actor:'user',purpose:'production'});
 const gen=createComponentGeneration(f.service),record={requestId:'original-recovery',targetThreadId:'00000000-0000-0000-0000-000000000001',text:'制作奖励底板',context:{projectId:f.project.id,pageId:f.project.pages[0].id,approvalId:planning.state(f.project.id).approvals[0].id,componentId:'C01',maxCalls:1}};
 let batch;if(withAssembly){const response=await fetch(`${f.origin}/api/projects/${f.project.id}/assembly-batches`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({operationId:'original-recovery-assembly',pageId:f.project.pages[0].id,listDigest:draft.digest,members:[{componentId:'C01',approvalId:record.context.approvalId,maxCalls:1}]})});assert.equal(response.status,200);batch=await response.json();record.requestId=batch.members[0].requestId;record.context.batchId=batch.id;}
 if(throughBridge){
  const binding=await(await fetch(f.origin+'/api/component-codex/binding')).json();
  const response=await fetch(f.origin+'/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:JSON.stringify(record)});assert.equal(response.status,202);Object.assign(record,await response.json());
  for(let i=0;i<20&&f.service.current(f.project.id).componentGeneration.tasks[0].requestStatus!=='queued';i++)await new Promise(r=>setImmediate(r));
 }else{Object.assign(record,await gen.hooks.prepareRequest(record),{status:'queued'});await gen.hooks.onRecordChange(record);}
 let n=0;const op=(operation,args={})=>gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`recovery-http-${++n}`,operation,arguments:args}});
 const identity=(await op('reference',{box:[0,0,160,96]})).authority;
 await op('initialize',{identity:{...identity,observation:{status:'observed',location:'受控夹具完整底板',reference_sha256:identity.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(key=>[key,key==='exclusions'?'排除普通文字领取':'受控底板具体结构与外观事实'])),effects_kind:'none'},fallback:{background:'black',reason:'夹具浅色边缘在黑底清楚'}});
 return {gen,record,op,png,batch};
}

test('暂停批次的原账本合格素材摘要显示已保存待装配，恢复使用同一版本',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f,{withAssembly:true}),work=(await task.op('advance',{ready:{executor:'paused-summary-executor',storage_verified:true}})).work,raw=JSON.stringify({image_url:`data:image/png;base64,${task.png.toString('base64')}`});await writeFile(work.rawResultPath,raw);
 await task.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(raw),expected_image_sha256:hash(task.png),forwarded:true});
 const current=task.gen.state(f.project.id).tasks[0],keys=['subject','geometry','appearance','details','exclusions','completion','effects'];await task.op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控原账本暂停保存审核',candidate_sha256:hash(task.png),identity_sha256:current.identitySha256,checks:Object.fromEntries(keys.map(k=>[k,{status:'pass',observed:'受控确定性单件预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(k=>[k,{status:'pass',observed:'受控原尺寸边缘预期'}]))},output:{mode:'透明PNG',status:'pass',details:'受控保存协议结果'}}});
 const post=async enabled=>fetch(`${f.origin}/api/projects/${f.project.id}/advance-assembly`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({batchId:task.batch.id,enabled})});assert.equal((await post(false)).status,200);
 const delivered=await task.gen.hooks.completeRequest(task.record,{result:{taskId:task.record.context.id}});assert.equal(delivered.status,'delivered');Object.assign(task.record,{status:'completed',result:{taskId:task.record.context.id}});await task.gen.hooks.onRecordChange(task.record);
 const response=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}}),value=await response.json(),summary=value.tasks.find(t=>t.requestId===task.record.requestId);assert.equal(response.status,200);assert.equal(summary.state,'saved_pending_placement');assert.equal(summary.result,'合格素材已保存，恢复本批后装配');assert.equal(summary.actions.continueOriginal,false);assert.equal(f.service.current(f.project.id).pages[0].instances.length,0);
 const panel=await openTaskCenter(t,f),text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(panel.elements.get('task-recovery-current-summaries')),/合格素材已保存，恢复本批后装配/);const versionId=f.service.current(f.project.id).versions[0].id;
 assert.equal((await post(true)).status,200);const p=f.service.current(f.project.id);assert.equal(p.versions.length,1);assert.equal(p.componentGeneration.tasks[0].binding.versionId,versionId);assert.equal(f.submissions.filter(e=>e.context.kind==='component-generation').length,0);
});

test('任务中心与制作区核对同一未知组件调用，原预算耗尽禁止续作',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);await task.op('advance',{ready:{executor:'controlled-http-executor',storage_verified:true}});
 const panel=await openTaskCenter(t,f),id=task.record.requestId;
 await panel.click(`task-recovery-check-${id}`);assert.equal(f.submissions.length,0);
 const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(panel.root),/剩余 0 次/);assert.match(text(panel.root),/原调用|未知/);
 assert.equal(panel.elements.has(`task-recovery-continue-${id}`),false);
 const refused=await fetch(`${f.origin}/api/projects/${f.project.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({requestId:task.record.requestId,targetThreadId:task.record.targetThreadId,evidence:'受控核对原调用仍未知'})});assert.equal(refused.status,409);assert.equal(f.submissions.length,0);
 assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
 await panel.click('task-recovery-back');panel.page.$('#project-more').open=true;
 await panel.page.click('#generation-button');assert.equal(panel.page.$('#component-generation').hidden,false);
 const prefix='generation-original-'+task.record.context.id;
 assert.equal(panel.elements.get(prefix+'-check').textContent,'核对原请求');
 await panel.click(prefix+'-check');
 assert.match(panel.elements.get(prefix+'-continue').textContent,/原剩余 0 次/);
 assert.equal(panel.elements.get(prefix+'-continue').hidden,true);
 const [checked]=f.service.current(f.project.id).componentGeneration.tasks;
 assert.equal(checked.requestId,id);assert.equal(checked.recovery.remainingCalls,0);assert.equal(checked.recovery.canContinue,false);
 assert.equal(checked.recovery.nextAction,'verify_original_call');assert.equal(f.submissions.length,0);
 await panel.page.click('#generation-back');assert.equal(panel.page.$('#workflow-panel').hidden,true);
});

test('执行回执未知且图片尚未领取时也须核对原请求，余额不能成为重新派发许可',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f,{throughBridge:true}),e=f.submissions[0];
 const unknown=await fetch(`${f.origin}/api/component-codex/callback/${e.requestId}`,{method:'POST',headers:{'Content-Type':'application/json',authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'受控执行者响应未知，图片尚未领取'})});assert.equal(unknown.status,200);
 const headers={'X-LayerScene-Token':f.token},checked=await(await fetch(`${f.origin}/api/projects/${f.project.id}/generation-recovery`,{headers})).json();
 assert.equal(checked.tasks[0].remainingCalls,1);assert.equal(checked.tasks[0].canContinue,false);assert.equal(checked.tasks[0].nextAction,'verify_original_call');
 const continued=await fetch(`${f.origin}/api/projects/${f.project.id}/continue-generation`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,evidence:'仍无法确认原执行者是否处理过'})});assert.equal(continued.status,409);
 const direct=await fetch(`${f.origin}/api/component-codex/callback/${e.requestId}`,{method:'POST',headers:{'Content-Type':'application/json',authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',result:{taskId:e.context.id,operationId:'unknown-direct-advance',operation:'advance',arguments:{ready:{executor:'original-unknown',storage_verified:true}}}})});assert.equal(direct.status,409);
 assert.equal(f.submissions.length,1);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('任务中心恢复原候选协调只向既有聊天投递一次，原PNG与认证保持',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),work=(await task.op('advance',{ready:{executor:'saved-candidate-http',storage_verified:true}})).work;
 const raw={image_url:`data:image/png;base64,${task.png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));
 await task.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(JSON.stringify(raw)),expected_image_sha256:hash(task.png),forwarded:true});
 const preview=await openComponentPanel({origin:f.origin,token:f.token,project:structuredClone(f.service.current(f.project.id))}),candidate=preview.elements.get(`generation-candidate-${task.record.context.id}`);
 const original=await fetch(f.origin+candidate.href,{headers:{'X-LayerScene-Token':f.token}});assert.equal(original.status,200);assert.deepEqual(Buffer.from(await original.arrayBuffer()),task.png);
 const panel=await openTaskCenter(t,f),id=task.record.requestId;await panel.click(`task-recovery-check-${id}`);assert.equal(f.submissions.length,0);
 await panel.click(`task-recovery-coordinate-${id}`);assert.match(panel.elements.get('task-recovery-status').textContent,/核对依据|实际证据/);
 panel.elements.get(`task-recovery-evidence-${id}`).value='实际核对既有绑定聊天、原请求及已保存候选';await panel.click(`task-recovery-coordinate-${id}`);
 assert.equal(f.submissions.length,1);const envelope=f.submissions[0];assert.equal(envelope.context.kind,'component-generation-resume');assert.equal(envelope.targetThreadId,task.record.targetThreadId);
 assert.match(panel.elements.get('task-recovery-status').textContent,/既有聊天.*新增生图调用须另经原账本授权/);
 const token=envelope.callback.token,text=n=>[n.textContent??'',...(n.children??[]).map(text)].join(' ');assert.ok(token);assert.equal(text(panel.root).includes(token),false);assert.equal(JSON.stringify(f.service.current(f.project.id)).includes(token),false);
 await panel.click(`task-recovery-coordinate-${id}`);assert.equal(f.submissions.length,1);
 const recover=async()=>{const r=await fetch(`${f.origin}/api/projects/${f.project.id}/recover-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({requestId:id,targetThreadId:task.record.targetThreadId,evidence:'核对同一原请求及既有聊天，继续候选审核'})});assert.equal(r.status,200);const body=await r.text();assert.equal(body.includes(token),false);const result=JSON.parse(body);assert.equal(result.dispatchGranted,false);assert.equal(result.callback,undefined);};
 await f.restart();await recover();assert.equal(f.submissions.length,1);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
 const denied=await fetch(`${f.origin}/api/projects/${f.project.id}/recover-generation`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:id,evidence:'未认证请求'})});assert.equal(denied.status,403);
});

for(const [delivery,label] of [['unknown','投递结果待核实'],['rejected','明确拒绝']])test(`任务中心协调请求${label}时保留原任务且重复操作不再投递`,async t=>{
 const f=await editorFixture(t,{delivery}),task=await queuedTask(f),panel=await openTaskCenter(t,f),id=task.record.requestId;
 await panel.click(`task-recovery-check-${id}`);panel.elements.get(`task-recovery-evidence-${id}`).value='核对原任务和既有聊天后继续';await panel.click(`task-recovery-coordinate-${id}`);
 assert.match(panel.elements.get('task-recovery-status').textContent,delivery==='rejected'?/明确拒绝/:/投递结果待核实/);assert.equal(f.submissions.length,1);
 await panel.click(`task-recovery-coordinate-${id}`);assert.equal(f.submissions.length,1);assert.equal(f.submissions[0].context.kind,'component-generation-resume');assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('原回写认证已保存的任务重启后在任务中心继续原聊天，刷新与重开不重复发送',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f,{throughBridge:true}),initial=f.submissions[0];await f.restart();
 const panel=await openTaskCenter(t,f),id=task.record.requestId;await panel.click(`task-recovery-check-${id}`);
 assert.equal(f.service.current(f.project.id).componentGeneration.tasks[0].recovery.authentication,'original_callback');
 panel.elements.get(`task-recovery-evidence-${id}`).value='核对原聊天、原回写及未完成任务后继续';await panel.click(`task-recovery-coordinate-${id}`);
 const resume=f.submissions.find(e=>e.context.kind==='component-generation-resume');assert.ok(resume);assert.equal(resume.targetThreadId,initial.targetThreadId);
 const text=n=>[n.textContent??'',...(n.children??[]).map(text)].join(' ');assert.equal(text(panel.root).includes(initial.callback.token),false);assert.equal(text(panel.root).includes(resume.callback.token),false);
 await panel.click('task-recovery-refresh');assert.match(panel.elements.get(`task-recovery-coordination-state-${id}`).textContent,/既有聊天/);
 await panel.click(`task-recovery-coordinate-${id}`);assert.equal(f.submissions.filter(e=>e.context.kind==='component-generation-resume').length,1);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('任务中心先核对再按原预算续作，冻结身份不变且重复与重启仅投递一次',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),id=task.record.requestId,panel=await openTaskCenter(t,f);
 assert.equal(panel.elements.has(`task-recovery-continue-${id}`),false);await panel.click('task-recovery-refresh');assert.equal(f.submissions.length,0);
 await panel.click(`task-recovery-check-${id}`);const button=panel.elements.get(`task-recovery-continue-${id}`);assert.ok(button);assert.equal(button.textContent,'使用原剩余 1 次额度继续制作');assert.equal(f.submissions.length,0);
 panel.elements.get(`task-recovery-evidence-${id}`).value='核对原批准、冻结输入和剩余1次，继续本件原任务';await panel.click(`task-recovery-continue-${id}`);
 assert.equal(f.submissions.length,1);const envelope=f.submissions[0];assert.equal(envelope.context.kind,'component-generation-continue');assert.equal(envelope.context.canContinue,true);assert.equal(envelope.context.remainingCalls,1);assert.equal(envelope.context.taskId,task.record.context.id);assert.equal(envelope.context.approvalId,task.record.context.approval.id);
 assert.match(panel.elements.get('task-recovery-status').textContent,/原预算续作.*只有原账本新许可才会调用/);
 const text=n=>[n.textContent??'',...(n.children??[]).map(text)].join(' ');assert.equal(text(panel.root).includes(envelope.callback.token),false);
 await panel.click(`task-recovery-continue-${id}`);assert.equal(f.submissions.length,1);
 const post=async()=>{const response=await fetch(`${f.origin}/api/projects/${f.project.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({requestId:id,targetThreadId:task.record.targetThreadId,evidence:'继续核对同一原任务原预算'})});assert.equal(response.status,200);const body=await response.text();assert.equal(body.includes(envelope.callback.token),false);const result=JSON.parse(body);assert.equal(result.dispatchGranted,false);assert.equal(result.callback,undefined);};
 await f.restart();await post();assert.equal(f.submissions.length,1);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('恢复继续使用原权威契约中的完整视觉规格，初始裁图回执不覆盖冻结规格',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);
 const response=await fetch(`${f.origin}/api/projects/${f.project.id}/generation-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);
 const recovery=(await response.json()).tasks[0];assert.deepEqual(recovery.issues,[]);assert.equal(recovery.reference.visual_spec.exclusions,'排除普通文字领取');assert.equal(recovery.canContinue,true);assert.equal(recovery.remainingCalls,1);
});

test('任务恢复总览用实际已领取调用校正旧核对余额，不把已用完组件额度显示可继续',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);
 assert.equal((await task.gen.recover(f.project.id,{requestId:task.record.requestId})).remainingCalls,1);
 await task.op('advance',{ready:{executor:'recovery-budget-executor',storage_verified:true}});
 const response=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);
 const item=(await response.json()).tasks.find(t=>t.requestId===task.record.requestId);assert.equal(item.usedCalls,1);assert.equal(item.remainingCalls,0);
});

test('界面摘要区分原账本预留与实际图片开始，未知原调用先核对且刷新不派发',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),work=(await task.op('advance',{ready:{executor:'summary-executor',storage_verified:true}})).work;
 const inspect=async()=>{const r=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(r.status,200);return (await r.json()).summaries[0];};
 const reserved=await inspect();assert.deepEqual(reserved.budget,{maxCalls:1,usedCalls:0,reservedCalls:1,unknownCalls:0,remainingCalls:0});
 await task.op('image-started',{attempt_id:work.attempt_id,executor:'summary-executor',evidence:'受控外部图片工具已开始的回执'});
 const started=await inspect();assert.equal(started.budget.usedCalls,1);assert.equal(started.budget.reservedCalls,0);
 await f.restart();const restarted=await inspect();assert.equal(restarted.budget.usedCalls,1);assert.equal(restarted.nextAction.kind,'verify_original_call');
 const panel=await openTaskCenter(t,f);const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(panel.elements.get('task-recovery-summaries')),/已用 1 次.*预留 0 次.*待核对 0 次/);assert.equal(f.submissions.length,0);
});

test('原预留事务回执缺失时摘要保留未知余额，旧核对余额不能开启续作',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);await task.gen.recover(f.project.id,{requestId:task.record.requestId});
 const original=f.service.current(f.project.id).componentGeneration.tasks[0];original.operations.push({operationId:'unacknowledged-original-reservation',operation:'advance',arguments:{ready:{executor:'interrupted-executor',storage_verified:true}}});await f.service.save(f.project.id);
 const response=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}}),value=await response.json();assert.equal(response.status,200);assert.equal(value.summaries[0].budget.remainingCalls,null);assert.equal(value.summaries[0].budget.unknownCalls,null);assert.equal(value.tasks[0].actions.continueOriginal,false);assert.equal(value.summaries[0].nextAction.kind,'reconcile_evidence');assert.equal(value.tasks[0].recovery.canContinue,false);assert.equal(f.submissions.length,0);
});

test('恢复总览按真实组件交付归属区分未审核候选与已合格保存的素材',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),work=(await task.op('advance',{ready:{executor:'classification-executor',storage_verified:true}})).work;
 const raw=JSON.stringify({image_url:`data:image/png;base64,${task.png.toString('base64')}`});await writeFile(work.rawResultPath,raw);
 await task.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(raw),expected_image_sha256:hash(task.png),forwarded:true});
 const inspect=async()=>{const r=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(r.status,200);return (await r.json()).tasks[0];};
 assert.equal((await inspect()).state,'awaiting_review');
 const current=task.gen.state(f.project.id).tasks[0],keys=['subject','geometry','appearance','details','exclusions','completion','effects'];
 await task.op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控夹具审核，仅验证本地交付协议',candidate_sha256:hash(task.png),identity_sha256:current.identitySha256,checks:Object.fromEntries(keys.map(k=>[k,{status:'pass',observed:'受控夹具确定性预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(k=>[k,{status:'pass',observed:'受控原尺寸候选与边缘预期'}]))},output:{mode:'透明PNG',status:'pass',details:'受控结果，不代表真实生成质量'}}});
 const completed=await task.gen.hooks.completeRequest(task.record,{result:{taskId:task.record.context.id}});assert.equal(completed.status,'applied');
 const summary=await inspect();assert.equal(summary.state,'completed');assert.equal(summary.result,'已保存原成果');assert.equal(summary.nextAction,'view_result');assert.equal(f.submissions.length,0);
});
