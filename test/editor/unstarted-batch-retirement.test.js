import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning,digest} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {componentExecutionHooks} from '../../src/editor/component-execution.js';
import {portableHooks} from '../../src/editor/portable-project.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {retireUnstartedBatch} from '../../src/editor/unstarted-batch-retirement.js';
import {createContinuousCreation} from '../../src/editor/continuous-creation.js';
import {createComponentRequestStore} from '../../src/editor/component-request-store.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {advanceAssemblyBatch} from '../../src/editor/scene-assembly.js';
import {openEditorPage} from '../../test-support/editor-page.js';
const coordinator='00000000-0000-0000-0000-000000000001';

test('永久停止批次再次继续先拒绝，暂停状态与持久原件完全保留',async t=>{
 const f=await fixture(t);await retireUnstartedBatch(f.service,f.id,f.stopInput());
 const before=structuredClone(f.service.current(f.id)),file=join(f.service.directory(f.id),'project.json'),bytes=await readFile(file);
 await assert.rejects(advanceAssemblyBatch(f.service,f.id,{batchId:f.batch.id,enabled:true},async()=>{throw new Error('已停止批次不得派发');}),/永久停止/);
 assert.deepEqual(f.service.current(f.id),before);assert.deepEqual(await readFile(file),bytes);
 assert.equal((await new ProjectService(f.root).open(f.id)).sceneAssembly.batches[0].enabled,false);
});

test('批次界面明确停止未开始范围，显示持久停止反馈且可返回原画布',async t=>{
 const f=await fixture(t),running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:coordinator,transport:{async submit(){throw new Error('停止验收不得派发');}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const page=await openEditorPage({origin:running.origin,projectId:f.id});t.after(()=>page.dispose());
 if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#generation-button');
 const pageButton=()=>page.$('#page-list').children.find(button=>button.dataset.pageId===f.pageId);assert.match(pageButton().textContent,/排队中/);
 assert.ok(page.$('#assembly-retire'),'暂停批次提供明确停止入口');
 assert.equal(page.$('#assembly-retire').disabled,false);
 page.$('#assembly-retire-evidence').value='实际核对原请求未取得执行权，停止本批原许可';
 await page.click('#assembly-retire');
 assert.match(page.$('#assembly-notice').textContent,/永久停止.*原批准.*保留/);
 assert.equal(page.$('#assembly-retire').disabled,true);assert.equal(page.$('#assembly-closeout-continue').disabled,true);
 await page.key('Escape');assert.equal(page.$('#editor').hidden,false);
 assert.match(pageButton().textContent,/已停止/);assert.doesNotMatch(pageButton().textContent,/排队中|等待工程主聊天派发/);
 assert.equal(f.service.current(f.id).executionStops.length,1);assert.equal(f.service.current(f.id).sceneAssembly.batches[0].enabled,false);
 assert.equal(f.service.current(f.id).componentGeneration.tasks[0].requestStatus,'queued');
 await page.click('#task-recovery-button');
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],recovery=await(await fetch(`${running.origin}/api/projects/${f.id}/task-recovery`,{headers:{'X-LayerScene-Token':token}})).json(),task=recovery.tasks.find(t=>t.requestId===f.record.requestId);
 assert.equal(task.state,'stopped');assert.equal(task.nextAction,'view_original_record');assert.equal(task.actions.check,false);assert.equal(task.actions.coordinate,false);assert.equal(task.actions.continueOriginal,false);
 assert.equal(page.$('#task-recovery-check-'+f.record.requestId),null);
 const reopened=await openEditorPage({origin:running.origin,projectId:f.id});t.after(()=>reopened.dispose());
 assert.match(reopened.$('#page-list').children.find(button=>button.dataset.pageId===f.pageId).textContent,/已停止/);
});

test('未知执行记录从界面拒绝停止并说明原因，暂停状态和原批准保持',async t=>{
 const f=await fixture(t);f.service.current(f.id).componentGeneration.tasks[0].status='unknown';await f.service.save(f.id);
 const running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:coordinator,transport:{async submit(){throw new Error('未知验收不得派发');}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const page=await openEditorPage({origin:running.origin,projectId:f.id});t.after(()=>page.dispose());
 if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#generation-button');const before=structuredClone(f.service.current(f.id));
 page.$('#assembly-retire-evidence').value='请求未知，要求核对是否能够停止';await page.click('#assembly-retire');
 assert.match(page.$('#assembly-notice').textContent,/不能停止.*状态无法证明从未开始/);assert.deepEqual(f.service.current(f.id),before);
 assert.equal(page.$('#assembly-retire').disabled,false);await page.key('Escape');assert.equal(page.$('#editor').hidden,false);
});

test('独立备份不能接管或停止原请求，拒绝继续保留暂停，素材编辑撤销保存导出可用',async t=>{
 const f=await fixture(t);await f.service.importPng(f.id,{name:'历史素材',bytes:await readFile(new URL('../fixtures/panel.png',import.meta.url))});await f.service.addText(f.id,{content:'历史文案'});await f.service.save(f.id);
 const original=structuredClone(f.service.current(f.id)),archive=await f.service.backupProject(f.id),destination=new ProjectService(join(f.root,'independent')),{project}=await destination.importProject({archive}),batch=destination.current(project.id).sceneAssembly.batches[0];
 const before=structuredClone(destination.current(project.id));
 await assert.rejects(advanceAssemblyBatch(destination,project.id,{batchId:batch.id,enabled:true},async()=>{throw new Error('副本不得派发原预算');}),/原工程|历史批准/);assert.deepEqual(destination.current(project.id),before);
 await assert.rejects(retireUnstartedBatch(destination,project.id,{...f.stopInput(),expectedBatchDigest:digest(batch),operationId:'copy-stop'}),/历史批次执行权属于原工程/);
 const text=project.pages[0].instances.find(n=>n.type==='text');await destination.updateText(project.id,text.id,{content:'副本编辑'});await destination.undo(project.id);assert.equal(destination.current(project.id).pages[0].instances.find(n=>n.id===text.id).content,'历史文案');await destination.redo(project.id);await destination.save(project.id);
 const reopened=await new ProjectService(join(f.root,'independent')).open(project.id);assert.equal(reopened.pages[0].instances.find(n=>n.id===text.id).content,'副本编辑');assert.deepEqual(await destination.asset(project.id,project.versions[0].id),await f.service.asset(f.id,original.versions[0].id));
 const exported=await destination.preparePageExport(project.id,{pageId:reopened.pages[0].id,revision:destination.current(project.id).revision});assert.equal(exported.layout.layers.find(n=>n.id===text.id).content,'副本编辑');assert.equal(exported.layout.layers.find(n=>n.type==='image').assetStatus,'available');
 const sent=[],running=await startTestServer(()=>createEditorServer({root:destination.root,service:destination,codex:{routing:false,threadId:coordinator,transport:{async submit(envelope){sent.push(envelope);return {};}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const page=await openEditorPage({origin:running.origin,projectId:project.id});t.after(()=>page.dispose());
 assert.match(page.$('#page-list').children.find(button=>button.dataset.pageId===f.pageId).textContent,/历史记录/);
 assert.doesNotMatch(page.$('#page-list').children.find(button=>button.dataset.pageId===f.pageId).textContent,/排队中|制作中|等待工程主聊天派发/);
 if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#generation-button');
 assert.match(page.$('#generation-status').textContent,/历史记录 · 原工程/);
 assert.match(page.$('#generation-status').textContent,/副本不继承.*执行权/);
 assert.match(page.$('#generation-status').textContent,/原工程.*剩余额度/);
 assert.match(page.$('#continuous-production-members').children[0].children[1].textContent,/历史记录 · 原工程：排队中/);
 assert.match(page.$('#continuous-scope').textContent,/原工程历史批准.*剩余2次/);
 assert.match(page.$('#continuous-route').textContent,/副本不继承.*执行权/);
 assert.equal(page.$('#continuous-create').disabled,true);
 assert.match(page.$('#continuous-create').textContent,/历史范围.*只读/);
 await page.click('#continuous-create');assert.match(page.$('#planning-status').textContent,/历史范围只读.*副本不继承.*执行权/);assert.equal(sent.length,0);
 page.$('#generation-component').value='1';await page.$('#generation-component').onchange();
 assert.match(page.$('#generation-status').textContent,/历史批准.*只读.*不继承.*执行权/);
 await page.key('Escape');await page.click('#task-recovery-button');
 const content=node=>[node.textContent,...node.children.map(content)].join(' ');
 assert.match(content(page.$('#task-recovery-list')),/历史记录 · 原工程：已排队/);
 assert.equal(page.$('#task-recovery-coordinate-'+f.record.requestId),null);assert.equal(destination.current(project.id).componentGeneration.tasks[0].requestStatus,'queued');
 assert.deepEqual(f.service.current(f.id),original);assert.equal(original.executionStops,undefined);
 assert.equal(sent.length,0);
 await page.click('#reference-button');await page.click('#plan-add-ordinaryTexts');
 page.$('#plan-ordinaryTexts-0-content').value='副本新范围普通文字';page.$('#plan-ordinaryTexts-0-content').oninput();
 page.$('#component-description-C01').value='完整底板；不包含副本新范围普通文字';page.$('#component-description-C01').oninput();
 await page.click('#component-confirm-boundary-C01');
 await page.click('#continuous-save');assert.match(page.$('#planning-status').textContent,/清单修订已保存/);await page.click('#generation-button');
 page.$('#continuous-text-dependency-0').value='none';page.$('#continuous-text-dependency-0').onchange();
 assert.equal(page.$('#continuous-create').disabled,false,[page.$('#planning-status').textContent,page.$('#continuous-scope').textContent,page.$('#continuous-create').textContent].join('\n'));assert.match(page.$('#continuous-create').textContent,/生成可编辑图层.*2次新增调用/);
 await page.click('#continuous-create');
 assert.equal(sent.length,1,page.$('#planning-status').textContent);
 await page.poll();
 assert.match(page.$('#page-list').children.find(button=>button.dataset.pageId===f.pageId).textContent,/排队中/);
 const fresh=destination.current(project.id).componentGeneration.tasks.filter(task=>!project.portableRecovery.taskIds.includes(task.id));
 assert.ok(fresh.length);assert.ok(fresh.every(task=>task.requestStatus==='queued'));
 assert.deepEqual(destination.current(project.id).componentGeneration.tasks.find(task=>task.id===before.componentGeneration.tasks[0].id),before.componentGeneration.tasks[0]);
 assert.deepEqual(destination.current(project.id).referencePlanning.approvals[0],before.referencePlanning.approvals[0]);
 assert.deepEqual(f.service.current(f.id),original);
});

test('永久停止后重新审阅只使用新批准，旧批准与其未开始成员不能保留可消费许可',async t=>{
 const f=await fixture(t),input=f.stopInput();await retireUnstartedBatch(f.service,f.id,input);
 const creation=createContinuousCreation(f.service,f.planning),d=f.planning.state(f.id).draft;
 const created=await creation.create(f.id,{pageId:f.pageId,listDigest:d.digest,componentIds:['C01','C02'],productionReview:fixtureProductionReview(d),route:'transparent-first-v3',maxCalls:2,memberBudgets:[{componentId:'C01',maxCalls:1},{componentId:'C02',maxCalls:1}],stopCondition:'新范围每件一次，合格即停',actor:'user',purpose:'production'});
 assert.notEqual(created.batch.id,f.batch.id);assert.equal(f.service.current(f.id).referencePlanning.approvals.length,2);assert.equal(f.service.current(f.id).executionStops.length,1);
 const fresh=created.batch.members[0];assert.notEqual(fresh.approvalId,f.a.id);assert.equal(fresh.maxCalls,1);
 for(const componentId of ['C01','C02'])await assert.rejects(f.hooks.prepareRequest({...f.input,requestId:'retired-resubmit-'+componentId,context:{...f.input.context,componentId}}),/永久停止/);
 const prepared=await f.hooks.prepareRequest({requestId:fresh.requestId,text:'新范围原请求',context:{projectId:f.id,pageId:f.pageId,batchId:created.batch.id,approvalId:fresh.approvalId,componentId:'C01',maxCalls:1}});assert.equal(prepared.context.maxCalls,1);assert.equal(prepared.context.approval.id,fresh.approvalId);
 const record={requestId:fresh.requestId,text:'新范围原请求',targetThreadId:coordinator,...prepared,status:'queued',createdAt:new Date().toISOString()};await f.hooks.onRecordChange(record);await f.hooks.saveRequest(record,'controlled-fresh-secret');
 const running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:coordinator,transport:{async submit(){throw new Error('页面投影验收不得派发');}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const page=await openEditorPage({origin:running.origin,projectId:f.id});t.after(()=>page.dispose());
 assert.match(page.$('#page-list').children.find(button=>button.dataset.pageId===f.pageId).textContent,/排队中/);
});

async function fixture(t,{prepare=true}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-unstarted-stop-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'独立停止验收',width:512,height:512}),id=p.id,pageId=p.pages[0].id,planning=createReferencePlanning(service);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(id,{name:'原图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控源图分析',context:{projectId:id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'图标',description:'完整图标',outputType:'透明PNG',englishName:'icon'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],observations:['C01','C02'].map(componentId=>({componentId,sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,80,48],includes:'完整主体',excludes:'其他内容',evidence:'受控实际看图',observationMethod:'actual-image-review',status:'observed'}))}});
 const d=planning.state(id).draft;
 await planning.approve(id,{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}],stopCondition:'逐件合格即停，合计最多四次',actor:'user',purpose:'production'});
 const a=planning.state(id).approvals[0];
 const batch=await service.createAssemblyBatch(id,{operationId:'old-batch',pageId,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d)},members:['C01','C02'].map(componentId=>({componentId,approvalId:a.id,maxCalls:2}))});
 const hooks=portableHooks(service,componentExecutionHooks(service,createComponentGeneration(service,{adapter:async()=>{throw new Error('零图片验收不得调用工作流');}}).hooks));
 const input={requestId:batch.members[0].requestId,text:'制作底板',context:{projectId:id,pageId,batchId:batch.id,approvalId:a.id,componentId:'C01',maxCalls:2}};
 let record;
 if(prepare){
  record={...input,targetThreadId:coordinator,...await hooks.prepareRequest(input),status:'queued'};
  await hooks.onRecordChange(record);await hooks.saveRequest(record,'controlled-secret');
 }
 const current=service.current(id),liveBatch=current.sceneAssembly.batches[0];liveBatch.enabled=false;await service.save(id);
 const stopInput=()=>({batchId:batch.id,operationId:'stop-original',evidence:'已核对原执行权从未领取，停止原批次供当前范围重新审阅',expectedPageId:pageId,expectedBatchDigest:digest(liveBatch),expectedMemberRequestIds:liveBatch.members.map(m=>m.requestId)});
 return {root,service,id,pageId,planning,a,batch:liveBatch,record,hooks,input,stopInput};
}

test('暂停且未开始的双成员批次追加停止记录，原批准请求素材保持，重开仍不可执行',async t=>{
 const f=await fixture(t),before=structuredClone(f.service.current(f.id)),result=await retireUnstartedBatch(f.service,f.id,f.stopInput());
 assert.equal(result.stop.batchId,f.batch.id);assert.equal(result.stop.approvals[0].maxCalls,4);
 assert.deepEqual(result.stop.members.map(m=>[m.componentId,m.maxCalls,!!m.taskId]),[['C01',2,true],['C02',2,false]]);
 const after=structuredClone(f.service.current(f.id));delete after.executionStops;after.revision=before.revision;assert.deepEqual(after,before);
 const reopened=new ProjectService(f.root);await reopened.open(f.id);assert.deepEqual(reopened.current(f.id).executionStops,[result.stop]);
 assert.equal(reopened.current(f.id).componentGeneration.tasks.length,1);assert.equal(reopened.current(f.id).referencePlanning.approvals.length,1);
});

test('同一停止操作按原范围幂等，其他范围拒绝，保存失败保持当前工程与原文件',async t=>{
 const f=await fixture(t),input=f.stopInput(),before=structuredClone(f.service.current(f.id)),bytes=await readFile(join(f.service.directory(f.id),'project.json'));
 const fileIO=f.service.projectFileIO;f.service.projectFileIO={async writeFile(){throw Object.assign(new Error('受控文件系统故障'),{code:'EIO'});}};
 await assert.rejects(retireUnstartedBatch(f.service,f.id,input),/保存失败/);assert.deepEqual(f.service.current(f.id),before);assert.deepEqual(await readFile(join(f.service.directory(f.id),'project.json')),bytes);
 f.service.projectFileIO=fileIO;
 const first=await retireUnstartedBatch(f.service,f.id,input),replay=await retireUnstartedBatch(f.service,f.id,input);
 assert.equal(replay.replayed,true);assert.deepEqual(replay.stop,first.stop);assert.equal(f.service.current(f.id).executionStops.length,1);
 await assert.rejects(retireUnstartedBatch(f.service,f.id,{...input,expectedPageId:'other-page'}),/其他范围/);
});

test('消息响应超时但双持久记录明确未领取执行权时可以永久停止',async t=>{
 const f=await fixture(t),record={...f.record,status:'unknown',error:'等待聊天响应超时'};
 await f.hooks.onRecordChange(record);await f.hooks.saveRequest(record);
 const result=await retireUnstartedBatch(f.service,f.id,f.stopInput());
 assert.equal(result.stop.members[0].taskId,f.record.context.id);assert.equal(f.service.current(f.id).componentGeneration.tasks[0].requestStatus,'unknown');
});

test('停止保存尚未提交时当前工程与撤销看不到停止记录，并发编辑在发布前拒绝',async t=>{
 const f=await fixture(t);await f.service.addText(f.id,{content:'保存前用户编辑'});await f.service.save(f.id);
 let entered,release;const arrived=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;}),fileIO=f.service.projectFileIO;
 f.service.projectFileIO={async writeFile(...args){await fileIO.writeFile(...args);entered();await gate;}};
 const stopping=retireUnstartedBatch(f.service,f.id,f.stopInput());await arrived;
 assert.equal(f.service.current(f.id).executionStops,undefined);await f.service.undo(f.id);assert.equal(f.service.current(f.id).executionStops,undefined);
 release();await assert.rejects(stopping,/工程已变化|保存停止记录期间已变化/);
 assert.equal(f.service.current(f.id).executionStops,undefined);assert.equal(JSON.parse(await readFile(join(f.service.directory(f.id),'project.json'),'utf8')).executionStops,undefined);
});

test('停止快照写盘后一次发布，等待中的迟到领取看到已提交停止并拒绝',async t=>{
 const f=await fixture(t);let entered,release;const arrived=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;}),fileIO=f.service.projectFileIO;
 f.service.projectFileIO={async writeFile(...args){await fileIO.writeFile(...args);entered();await gate;}};
 const stopping=retireUnstartedBatch(f.service,f.id,f.stopInput());await arrived;
 assert.equal(f.service.current(f.id).executionStops,undefined);
 const claiming=f.hooks.progressRequest(f.record,{result:{operation:'execution-claim',taskId:f.record.context.id,coordinatorThreadId:coordinator,executorId:'late-worker',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{id:'late-worker'},evidence:'受控迟到委派'}}});
 release();const result=await stopping;await assert.rejects(claiming,/永久停止/);
 assert.equal(f.service.current(f.id).executionStops.length,1);assert.deepEqual(f.service.current(f.id).executionStops[0],result.stop);assert.equal(f.record.execution.state,'queued');
});

test('执行权刚领取而桥尚未保存回执时，也不能将旧公开queued记录永久停止',async t=>{
 const f=await fixture(t);
 const claim=await f.hooks.progressRequest(f.record,{result:{operation:'execution-claim',taskId:f.record.context.id,coordinatorThreadId:coordinator,executorId:'claimed-worker',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{id:'claimed-worker'},evidence:'受控实际委派'}}});
 assert.equal(claim.executionGranted,true);
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/执行权|执行者/);
 assert.equal(f.service.current(f.id).executionStops,undefined);
});

test('停止记录不随画布撤销、恢复及重开消失',async t=>{
 const f=await fixture(t);await f.service.addText(f.id,{content:'用户编辑'});const result=await retireUnstartedBatch(f.service,f.id,f.stopInput());
 await f.service.undo(f.id);assert.deepEqual(f.service.current(f.id).executionStops,[result.stop]);assert.equal(f.service.current(f.id).pages[0].instances.length,0);
 await f.service.redo(f.id);assert.deepEqual(f.service.current(f.id).executionStops,[result.stop]);assert.equal(f.service.current(f.id).pages[0].instances[0].content,'用户编辑');
 await f.service.save(f.id);await f.service.open(f.id);await assert.rejects(f.hooks.prepareRequest({...f.input,requestId:'another'}),/永久停止/);
});

const refused=[
 ['非暂停批次',f=>{f.batch.enabled=true;}],
 ['已经领取执行权',f=>{f.service.current(f.id).componentGeneration.tasks[0].request.execution={state:'reserved',reservedAt:'2026-11-07T00:00:00Z',executorId:'worker'};}],
 ['已有工作流advance',f=>{f.service.current(f.id).componentGeneration.tasks[0].operations.push({operation:'advance',operationId:'old-call'});} ],
 ['工具状态未知',f=>{f.service.current(f.id).componentGeneration.tasks[0].status='unknown';}],
 ['缺少明确执行协议',f=>{delete f.service.current(f.id).componentGeneration.tasks[0].request.executionContract;}],
 ['其他批次共享批准',f=>{f.service.current(f.id).sceneAssembly.batches.push({...structuredClone(f.batch),id:'other-batch'});}],
 ['其他任务共享批准',f=>{f.service.current(f.id).componentGeneration.tasks.push({...structuredClone(f.service.current(f.id).componentGeneration.tasks[0]),id:'other-task',requestId:'other-request'});}],
 ['原批准被移除',f=>{f.service.current(f.id).referencePlanning.approvals=[];}],
 ['原任务被移除',f=>{f.service.current(f.id).componentGeneration.tasks=[];}],
 ['原页面被移除',f=>{f.service.current(f.id).pages=[];}],
 ['已有素材绑定',f=>{f.batch.imageBindings={C01:'bound-instance'};}],
 ['已有工具许可',f=>{f.service.current(f.id).componentGeneration.tasks[0].attempt={attempt_id:'reserved-image'};}],
 ['已有初始化',f=>{f.service.current(f.id).componentGeneration.tasks[0].initialized=true;}],
 ['已有在途调用',f=>{f.service.current(f.id).componentGeneration.tasks[0].inFlight=true;}],
 ['图片级owner已领取但单件回执尚未保存',f=>{f.service.current(f.id).componentImageCoordination={images:[{confirmation:{batchId:f.batch.id},owner:{state:'held',executorId:'image-owner'}}]};}],
 ['图片级owner已释放但已有领取历史',f=>{f.service.current(f.id).componentImageCoordination={images:[{confirmation:{batchId:f.batch.id},owner:{state:'released',executorId:'image-owner'}}]};}],
];
for(const [name,mutate]of refused)test(`${name}拒绝停止且保留原状态`,async t=>{
 const f=await fixture(t);mutate(f);const before=structuredClone(f.service.current(f.id));
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/不能停止/);assert.deepEqual(f.service.current(f.id),before);
});

test('错页面、过期批次摘要与改动后的原成员请求全部拒绝',async t=>{
 const f=await fixture(t),input=f.stopInput();
 for(const change of [{expectedPageId:'other-page'},{expectedBatchDigest:'0'.repeat(64)},{expectedMemberRequestIds:['new-request','other-request']}])await assert.rejects(retireUnstartedBatch(f.service,f.id,{...input,...change}),/原页面与成员范围/);
 assert.equal(f.service.current(f.id).executionStops,undefined);
});

test('服务端仍有领取证据或工作流目录时拒绝仅凭公开queued状态停止',async t=>{
 const f=await fixture(t),store=createComponentRequestStore(f.service);
 await store.save({...f.record,execution:{state:'reserved',reservedAt:'2026-11-07T00:00:00Z',executorId:'worker'}});
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/执行者/);
 await store.save(f.record);const directory=join(f.service.directory(f.id),'generation',f.record.context.id,'workflow');await mkdir(directory,{recursive:true});await writeFile(join(directory,'two-stage-contract.json'),'{}');
 await assert.rejects(retireUnstartedBatch(f.service,f.id,f.stopInput()),/原账本/);
 assert.equal(f.service.current(f.id).executionStops,undefined);
});

test('永久停止后拒绝迟到执行权领取、初始化、完成、恢复和旧批准再次提交，当前范围显示需重新审阅',async t=>{
 const f=await fixture(t);await retireUnstartedBatch(f.service,f.id,f.stopInput());
 const before=structuredClone(f.service.current(f.id)),execution=structuredClone(f.record.execution);
 for(const operation of ['execution-claim','execution-start','reference','initialize'])await assert.rejects(f.hooks.progressRequest(f.record,{result:{operation,taskId:f.record.context.id,operationId:'late',coordinatorThreadId:coordinator,executorId:'fresh-executor',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{id:'fresh-executor'},evidence:'受控委派'}}}),/永久停止/);
 await assert.rejects(f.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),/永久停止/);
 await assert.rejects(f.hooks.prepareRequest({...f.input,requestId:'new-old-approval'}),/永久停止/);
 await assert.rejects(createComponentGeneration(f.service).coordinationRecord(f.id,{requestId:f.record.requestId,evidence:'恢复原任务'}),/永久停止/);
 assert.deepEqual(f.record.execution,execution);assert.deepEqual(f.service.current(f.id),before);
 const state=createContinuousCreation(f.service,f.planning).inspect(f.id,f.pageId);
 assert.deepEqual(state.scope.newComponentIds,['C01','C02']);assert.deepEqual(state.scope.existingComponentIds,[]);assert.equal(state.batch,null);
 assert.equal(f.service.current(f.id).referencePlanning.approvals.length,1);
});

test('公开停止接口认证后撤回原许可，迟到claim先被组件最外层门禁拒绝，旧批准与任务均不能再次派发',async t=>{
 const f=await fixture(t),running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,componentExecution:true,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){throw new Error('停止验收不得派发外部任务');}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],path=`/api/projects/${f.id}/retire-unstarted-batch`;
 const post=async(path,input,headers={})=>{const response=await fetch(running.origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:JSON.stringify(input)});return {status:response.status,body:await response.json()};};
 assert.equal((await post(path,f.stopInput(),{'X-LayerScene-Token':''})).status,403);
 assert.equal((await post(path,f.stopInput(),{Origin:'https://untrusted.example'})).status,403);
 const stopped=await post(path,f.stopInput());assert.equal(stopped.status,200,JSON.stringify(stopped.body));
 const callbackPath=`/api/component-codex/callback/${f.record.requestId}`,callback={requestId:f.record.requestId,targetThreadId:f.record.targetThreadId,status:'running',result:{operation:'execution-claim',taskId:f.record.context.id,coordinatorThreadId:f.record.targetThreadId,executorId:'late-http-worker',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'late-http-worker'},evidence:'受控外部委派'}}};
 for(const operation of ['execution-claim','reference','initialize']){const late=await post(callbackPath,{...callback,result:{...callback.result,operation}},{Authorization:'Bearer controlled-secret'});assert.equal(late.status,409,JSON.stringify(late.body));assert.match(late.body.error,/永久停止/);}
 const complete=await post(callbackPath,{...callback,status:'completed',response:'迟到完成',source:{host:'controlled',interface:'test',responseId:'late'},result:{taskId:f.record.context.id}},{Authorization:'Bearer controlled-secret'});assert.equal(complete.status,409);assert.match(complete.body.error,/永久停止/);
 const binding=await(await fetch(running.origin+'/api/component-codex/binding')).json();
 const resubmit=await post('/api/component-codex/requests',{...f.input,targetThreadId:coordinator,requestId:'resubmit-old-approval'},{'X-LayerScene-Session':binding.sessionToken});assert.equal(resubmit.status,409);assert.match(resubmit.body.error,/永久停止/);
 const restored=await post(`/api/projects/${f.id}/check-generation`,{requestId:f.record.requestId});assert.equal(restored.status,409);assert.match(restored.body.error,/永久停止/);
 assert.equal(f.service.current(f.id).componentGeneration.tasks[0].request.execution.state,'queued');assert.equal(f.service.current(f.id).referencePlanning.approvals.length,1);assert.equal(f.service.current(f.id).executionStops.length,1);
});

test('永久停止后迟到的终态回写保留原请求及工程存档，冷重开仍保持停止',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.id}`,requestId=f.record.requestId;
 const requestFile=join(f.root,'.component-requests',createHash('sha256').update(requestId).digest('hex')+'.json');
 const projectFile=join(f.root,f.id,'project.json');
 let server;
 async function restart(service){
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  const running=await startTestServer(()=>createEditorServer({root:f.root,service,codex:{routing:false,componentExecution:true,
   threadId:coordinator,transport:{async submit(){assert.fail('迟到回写验收不得重新派发');}}}}));
  server=running.server;
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  return (path,body,headers={})=>fetch(running.origin+path,{method:body===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});
 }
 t.after(async()=>{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}});
 let request=await restart(f.service);
 const stopped=await request(base+'/retire-unstarted-batch',f.stopInput());
 assert.equal(stopped.status,200,await stopped.clone().text());
 const {stop}=await stopped.json(),beforeRequest=await readFile(requestFile),beforeProject=await readFile(projectFile);
 async function checkLateReturn(status,evidence={error:'迟到的执行状态'}){
  const response=await request('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:coordinator,status,...evidence},
    {Authorization:'Bearer controlled-secret'});
  const body=await response.json();
  const currentRequest=await readFile(requestFile);
  assert.equal(currentRequest.equals(beforeRequest),true,'原服务端请求改变为 '+JSON.parse(currentRequest).record.status);
  assert.equal((await readFile(projectFile)).equals(beforeProject),true,'原工程归档不得被迟到回写修改');
  assert.equal(response.status,409,JSON.stringify(body));
  assert.match(body.error,/永久停止/);
 }
 await checkLateReturn('unknown');
 await checkLateReturn('failed');
 await checkLateReturn('completed',{response:'迟到的回复',source:{host:'controlled',interface:'test',responseId:'late'}});
 const recovery=await request(base+'/generation-recovery');
 assert.equal(recovery.status,200,await recovery.clone().text());
 const [task]=(await recovery.json()).tasks;
 assert.equal(task.nextAction,'view_original_record');
 assert.equal(task.canContinue,false);
 assert.deepEqual(task.request,JSON.parse(beforeRequest).record);
 const mutation=await request(base+'/recover-generation',{requestId,evidence:'读取原记录'});
 assert.equal(mutation.status,409,await mutation.clone().text());
 assert.match((await mutation.json()).error,/永久停止/);
 assert.equal((await readFile(requestFile)).equals(beforeRequest),true);
 assert.equal((await readFile(projectFile)).equals(beforeProject),true);
 request=await restart();
 const reopen=await request(base+'/open',{});
 assert.equal(reopen.status,200,await reopen.clone().text());
 const project=await reopen.json();
 assert.deepEqual(project.executionStops,[stop]);
 assert.deepEqual(project.componentGeneration.tasks[0].request,JSON.parse(beforeRequest).record);
 await checkLateReturn('failed');
});

test('永久停止冻结在途响应计时，普通暂停仍会超时并接受同一原请求的终态回写',async t=>{
 const stopped=await fixture(t,{prepare:false}),paused=await fixture(t,{prepare:false});
 const originals=[];
 const timeoutMs=2000;
 for(const f of [stopped,paused]){
  const sent=[];
  const running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,componentExecution:true,
   threadId:coordinator,timeoutMs,transport:{async submit(envelope){sent.push(envelope);return {};}}}}));
  t.after(async()=>{running.server.closeAllConnections();await new Promise(resolve=>running.server.close(resolve));});
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const session=(await(await fetch(running.origin+'/api/component-codex/binding')).json()).sessionToken;
  async function api(path,body,headers={}){
   const response=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',
    headers:{'Content-Type':'application/json','X-LayerScene-Token':token,'X-LayerScene-Session':session,...headers},body:body===undefined?undefined:JSON.stringify(body)});
   assert.ok(response.ok,await response.clone().text());return response.json();
  }
  const requestId=f.input.requestId,requestPath='/api/component-codex/requests/'+requestId,projectFile=join(f.root,f.id,'project.json');
  const requestFile=join(f.root,'.component-requests',createHash('sha256').update(requestId).digest('hex')+'.json');
  await api('/api/component-codex/requests',{...f.input,targetThreadId:coordinator});
  const original=await api(requestPath);
  assert.equal(original.status,'queued');
  assert.equal(original.responseWait.status,'waiting');
  assert.equal(sent.length,1);
  if(f===stopped)await api(`/api/projects/${f.id}/retire-unstarted-batch`,f.stopInput());
  const beforeRequest=await readFile(requestFile),beforeProject=await readFile(projectFile);
  originals.push({api,original,requestPath,requestFile,projectFile,beforeRequest,beforeProject,envelope:sent[0]});
 }
 const [retired,ordinary]=originals;
 const deadline=Date.parse(ordinary.original.responseWait.expiresAt)+2000;
 let timedOut;
 do{
  timedOut=await ordinary.api(ordinary.requestPath);
  if(timedOut.reasonCode==='response-timeout')break;
  await delay(30);
 }while(Date.now()<deadline);
 assert.equal(timedOut.status,'unknown');
 assert.equal(timedOut.reasonCode,'response-timeout');
 assert.deepEqual(await retired.api(retired.requestPath),retired.original);
 assert.equal((await readFile(retired.requestFile)).equals(retired.beforeRequest),true);
 assert.equal((await readFile(retired.projectFile)).equals(retired.beforeProject),true);
 const {requestId,callback,targetThreadId}=ordinary.envelope;
 const late=await ordinary.api('/api/component-codex/callback/'+requestId,
  {requestId,targetThreadId,status:'failed',error:'原执行者回报失败'},{Authorization:'Bearer '+callback.token});
 assert.equal(late.status,'failed');
 assert.equal(late.reasonCode,'execution-failed');
 assert.deepEqual(JSON.parse(await readFile(ordinary.requestFile)).record,late);
 assert.deepEqual(JSON.parse(await readFile(ordinary.projectFile)).componentGeneration.tasks[0].request,late);
});

test('原返回暂存失败时，并发永久停止保留待补存的原回写', {timeout:10000}, async t=>{
 const f=await fixture(t),requestId=f.record.requestId,base=`/api/projects/${f.id}`;
 const requestFile=join(f.root,'.component-requests',createHash('sha256').update(requestId).digest('hex')+'.json');
 const beforeRequest=await readFile(requestFile),projectFile=join(f.root,f.id,'project.json'),beforeProject=await readFile(projectFile);
 const running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,componentExecution:true,
  threadId:coordinator,transport:{async submit(){assert.fail('保存原回复不得重新派发');}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(resolve=>running.server.close(resolve));});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const session=(await(await fetch(running.origin+'/api/component-codex/binding')).json()).sessionToken;
 const request=(path,body,headers={})=>fetch(running.origin+path,{method:body===undefined?'GET':'POST',
  headers:{'Content-Type':'application/json','X-LayerScene-Token':token,'X-LayerScene-Session':session,...headers},
  body:body===undefined?undefined:JSON.stringify(body)});
 const staged=Promise.withResolvers(),rejectWrite=Promise.withResolvers();
 const rename=fs.rename,controlled=t.mock.method(fs,'rename',async(from,to)=>{
  if(to===requestFile&&JSON.parse(await readFile(from,'utf8')).record.pendingReturn){
   staged.resolve();
   await rejectWrite.promise;
   throw Object.assign(new Error('受控原返回暂存失败'),{code:'EIO'});
  }
  return rename(from,to);
 });
 syncBuiltinESMExports();
 try{
  const returned=request('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:coordinator,status:'completed',
   response:'待补存的原回复',source:{host:'controlled',interface:'test',responseId:'original-return'}},{Authorization:'Bearer controlled-secret'});
  await staged.promise;
  const stopping=request(base+'/retire-unstarted-batch',f.stopInput());
  rejectWrite.resolve();
  const [result,stop]=await Promise.all([returned,stopping]);
  assert.ok(result.status>=500,await result.clone().text());
  assert.equal(stop.status,409);
  assert.match((await stop.json()).error,/原返回.*待补存/);
  assert.equal((await readFile(requestFile)).equals(beforeRequest),true);
  assert.equal((await readFile(projectFile)).equals(beforeProject),true);
  const original=await(await request('/api/component-codex/requests/'+requestId)).json();
  assert.equal(original.pendingReturn.event.source.responseId,'original-return');
 }finally{
  rejectWrite.resolve();
  controlled.mock.restore();
  syncBuiltinESMExports();
 }
});
