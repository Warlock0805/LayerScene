import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, readFile, stat, cp, appendFile, rename } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createComponentGeneration, createSkillAdapter } from '../../src/editor/component-generation.js';
import { createWorkflowRuntime } from '../../src/editor/component-runtime.js';
import { createScopedArtifacts } from '../../src/editor/scoped-artifacts.js';
import { openDataLocation } from '../../src/editor/data-location.js';
import {openTaskCenterPage} from '../../test-support/task-center-page.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';
import {fetchTestRoot} from '../../test-support/test-http.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

test('生成入口拒绝0预算代理验收清单，不创建生产任务或账本',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-components-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'组件',width:512,height:512});
 p.referencePlanning={draft:{digest:'abc'},approvals:[{id:'validation',digest:'abc',actor:'agent-validation',purpose:'validation',route:'list-only',maxCalls:0,productionAuthorized:false,componentIds:['C01']}]};
 service.projects.set(p.id,p);await service.save(p.id);
 const gen=createComponentGeneration(service);
 await assert.rejects(gen.hooks.prepareRequest({requestId:'test',text:'制作',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:'validation',componentId:'C01',maxCalls:1}}),/实际用户.*生产/);
 assert.equal(service.current(p.id).componentGeneration?.tasks?.length??0,0);
});
import { writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import {createComponentImageCoordination} from '../../src/editor/component-image-coordination.js';
import {canonicalAlpha} from '../../src/editor/component-alpha-isolation.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const ids=['subject','geometry','appearance','details','exclusions','completion','effects'];
async function generationFixture(t,maxCalls=1,outputType='透明PNG',prepare=true,targeted=false,generationOptions={}){
 const root=generationOptions.root??await mkdtemp(join(tmpdir(),'ls-generation-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'受控组件验证',width:512,height:512}),planning=createReferencePlanning(service);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{name:'source.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板；排除普通文字领取',outputType,englishName:'plate'}],...(generationOptions.observed?{observations:[{componentId:'C01',sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,160,96],includes:'完整底板',excludes:'普通文字领取',evidence:'受控实际看图确认底板边界',observationMethod:'actual-image-review',status:'observed'}]}:{}),ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=planning.state(p.id).draft;
 await planning.approve(p.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls,stopCondition:'合格即停止，达到批准上限停止',actor:'user',purpose:'production',...(generationOptions.phaseCallLimits?{memberBudgets:[{componentId:'C01',maxCalls,phaseCallLimits:generationOptions.phaseCallLimits}]}:{})});
 const a=planning.state(p.id).approvals[0],gen=createComponentGeneration(service,generationOptions),input={requestId:'generate',text:'生成所选底板',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:a.id,componentId:'C01',maxCalls}};
 if(targeted){await service.importPng(p.id,{name:'已有底板',bytes:png});const target=service.current(p.id).pages[0].instances[0];await service.transform(p.id,target.id,{x:14,y:20,width:80,height:48});await service.importPng(p.id,{name:'其他底板',bytes:png});input.context.instanceId=target.id;const proposal=await gen.proposeRevision(p.id,{pageId:p.pages[0].id,instanceId:target.id,requirements:input.text,maxCalls,stopCondition:'本次局部合格即停止'});const local=await gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试明确批准本次局部修订'});input.context.approvalId=local.id;}
 if(!prepare)return {root,service,p:structuredClone(service.current(p.id)),gen,input,png};
 const record={...input,targetThreadId:'00000000-0000-0000-0000-000000000001',...await gen.hooks.prepareRequest(input),status:'queued'};await gen.hooks.onRecordChange(record);
 let n=0;
 const op=(operation,args={})=>gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`op-${++n}`,operation,arguments:args}});
 const reference=await op('reference',{box:[0,0,png.readUInt32BE(16),png.readUInt32BE(20)]});
 const identity={...reference.authority,observation:{status:'observed',location:'受控测试源图完整底板区域',reference_sha256:reference.authority.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取及周围其他图形':'受控夹具完整主体的具体结构外观'])),effects_kind:'none'};
 const init=await op('initialize',{identity,...(outputType==='透明PNG'?{fallback:{background:'black',reason:'受控夹具浅色主体边缘在黑底清晰'}}:{})});
 return {root,service,p,gen,record,op,png,identity:init.authority.identity,identitySha256:init.authority.identity_sha256};
}
const ready={executor:'controlled-direct',storage_verified:true};

test('原批准较小阶段上限进入原契约，solid失败不突破1次上限进入alpha',async t=>{
 const caps={direct:1,solid:1,alpha:2},f=await generationFixture(t,4,'透明PNG',true,false,{phaseCallLimits:caps});
 const contract=JSON.parse(await readFile(join(f.record.context.taskDirectory,'workflow','two-stage-contract.json')));
 assert.deepEqual(contract.phase_call_limits,caps);
 const direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);
 await f.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控缺失边框',review:{content_status:'fail',details:'受控direct边框缺失'}});
 const solid=(await f.op('advance',{ready:{...ready,executor:'solid'}})).work;f.png=fixturePng();await saveCandidate(f,solid);
 await f.op('reject-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,candidate_sha256:sha(f.png),reason:'受控solid边框仍缺失',review:{content_status:'fail',details:'受控solid结构不合格'}});
 const ended=await f.op('advance',{ready:{...ready,executor:'no-more-solid'}});assert.equal(ended.dispatchGranted,false);assert.equal(ended.authority.result.summary.reserved_calls,2);
 assert.ok(['ended_with_missing','budget_exhausted'].includes(ended.status));
});

test('图片级alpha在许可消费前拒绝声明隔离，取得许可后仅以最小包接收原owner回执',async t=>{
 const f=await generationFixture(t,4),direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);
 await f.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控direct结构失败',review:{content_status:'fail',details:'受控需要透明回退'}});
 const solid=(await f.op('advance',{ready:{...ready,executor:'solid'}})).work;f.png=fixturePng();await saveCandidate(f,solid);await f.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,review_note:note(f,null,'solid')});
 const images=createComponentImageCoordination(f.service);await images.prepare(f.record.context);await images.claim(f.record,{executorId:'owner',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'owner'}}});f.record.executionContract={protocol:'component-image-coordination-v1'};
 await f.gen.hooks.onRecordChange(f.record);
 const alphaReady={executor:'alpha-real',storage_verified:true,fork_turns:'none',fresh:true};
 await assert.rejects(f.op('advance',{ready:alphaReady}),/委派/);
 const next=(await f.op('inspect')).authority;assert.equal(next.result.summary.reserved_calls,2);
 alphaReady.delegation={tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{agent_id:'alpha-real'},evidence:'受控真实宿主边界返回'};
 const granted=await f.op('advance',{ready:alphaReady}),work=granted.work;assert.equal(work.phase,'alpha');assert.ok(work.alphaIsolation);assert.equal(granted.dispatchGranted,true);
 assert.equal((await f.gen.hooks.progressRequest(f.record,{result:structuredClone(f.gen.state(f.p.id).tasks[0].events.at(-1).input)})).dispatchGranted,false);
 await assert.rejects(f.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'未核对包'}),/任务包|中间图/);
 const start={attempt_id:work.attempt_id,executor:work.executor,evidence:'受控开始事件仅证明协议边界',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:work.frozen_input.reference_sha256};await f.op('image-started',start);
 await assert.rejects(f.op('image-started',start),/禁止再次派发/);
 await f.op('return-blocked',{attempt_id:work.attempt_id,phase:'alpha',code:'blocked_save_failed',evidence:'受控保存受阻'});
 await assert.rejects(f.op('advance',{ready:{...alphaReady,executor:'another'}}),/禁止重发/);
 assert.equal(images.get(f.p.id,f.record.context.imageCoordinationId).owner.executorId,'owner');
 f.png=fixturePng(true);const packet=JSON.parse(await readFile(work.alphaIsolation.path)),raw={image_url:'data:image/png;base64,'+f.png.toString('base64')};await writeFile(packet.save.resultJsonPath,JSON.stringify(raw));await writeFile(packet.save.pngPath,f.png);
 const receipt={schema:'component-alpha-receipt-v1',attemptId:work.attempt_id,executorId:work.executor,parent:packet.parent,packageSha256:work.alphaIsolation.sha256,toolArgumentsSha256:work.alphaIsolation.toolArgumentsSha256,tool:'image_gen.imagegen',forwarded:true,observedReferenceSha256:packet.reference.sha256,resultJsonPath:packet.save.resultJsonPath,pngPath:packet.save.pngPath,resultFingerprint:sha(canonicalAlpha(raw)),rawResultSha256:sha(JSON.stringify(raw)),imageSha256:sha(f.png)};await writeFile(packet.save.receiptPath,JSON.stringify(receipt));
 const args={component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:packet.save.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:packet.save.receiptPath};
 const saved=await f.op('accept-return',args);assert.equal(saved.status,'saved_pending_review');
 await f.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控透明边缘失败',review:{content_status:'fail',details:'受控首次alpha轮廓缺失'}});
 await assert.rejects(f.op('advance',{ready:alphaReady}),/全新/);
 const retryReady={...alphaReady,executor:'alpha-retry',delegation:{...alphaReady.delegation,toolResult:{task_name:'alpha-retry'}}},retry=(await f.op('advance',{ready:retryReady})).work;
 assert.equal(retry.phase,'alpha');assert.notEqual(retry.attempt_id,work.attempt_id);assert.notEqual(retry.alphaIsolation.path,work.alphaIsolation.path);assert.equal(retry.frozen_input.reference_sha256,work.frozen_input.reference_sha256);
 const late=await f.op('accept-return',args);assert.equal(late.status,'late_return_pending_reconcile');assert.equal(f.gen.state(f.p.id).tasks[0].attempt.attempt_id,retry.attempt_id);assert.equal(f.gen.state(f.p.id).tasks[0].inFlight,true);
 await assert.rejects(f.op('advance',{ready:{...retryReady,executor:'unknown-replacement'}}),/禁止重发/);
 const service=new ProjectService(f.root);await service.open(f.p.id);const recovered=await createComponentGeneration(service).recover(f.p.id,{requestId:f.record.requestId});assert.equal(recovered.canContinue,false);assert.equal(recovered.task.attempt.attempt_id,retry.attempt_id);assert.deepEqual(recovered.task.attempt.alphaIsolation,retry.alphaIsolation);
});

test('原alpha预留成功但外层中断时恢复同一冻结包且不再授予调用',async t=>{
 const native=createSkillAdapter(),adapter=async request=>{const result=await native(request);if(request.operation==='advance'&&result.result?.prepared?.phase==='alpha')throw new Error('受控alpha原事务成功后外层断连');return result;};adapter.runtime=native.runtime;
 const f=await generationFixture(t,3,'透明PNG',true,false,{adapter}),direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);await f.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控direct失败',review:{content_status:'fail',details:'受控结构缺失'}});
 const solid=(await f.op('advance',{ready:{...ready,executor:'solid'}})).work;f.png=fixturePng();await saveCandidate(f,solid);await f.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,review_note:note(f,null,'solid')});
 const images=createComponentImageCoordination(f.service);await images.prepare(f.record.context);await images.claim(f.record,{executorId:'owner',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:'owner'}}});f.record.executionContract={protocol:'component-image-coordination-v1'};await f.gen.hooks.onRecordChange(f.record);
 await assert.rejects(f.op('advance',{ready:{executor:'alpha-disconnected',storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:'alpha-disconnected'},evidence:'受控同次新执行者回执'}}}),/外层断连/);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),recovered=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.equal(recovered.dispatchGranted,false);assert.equal(recovered.canContinue,false);assert.equal(recovered.task.attempt.phase,'alpha');assert.ok(recovered.task.attempt.alphaIsolation);const attempt=recovered.task.attempt.attempt_id;
 const again=await gen.recover(f.p.id,{requestId:f.record.requestId});assert.equal(again.task.attempt.attempt_id,attempt);assert.deepEqual(again.task.attempt.alphaIsolation,recovered.task.attempt.alphaIsolation);assert.equal(again.remainingCalls,0);
});

test('已完成且原审核与素材均核验通过的历史任务，过期锁保留诊断但恢复返回画布',async t=>{
 const f=await generationFixture(t,3),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});const completed=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 await f.gen.hooks.onRecordChange({...f.record,status:'completed'});
 const task=f.gen.state(f.p.id).tasks[0],inspection=(await f.op('inspect')).authority,paths=[inspection.locks.parent.path,...inspection.locks.stages.map(lock=>lock.path)],before=structuredClone(task);
 const expired=await Promise.all(paths.map(async path=>{const lock=JSON.parse(await readFile(path,'utf8'));await writeFile(path,JSON.stringify({...lock,lease_until:1}));return {path,bytes:await readFile(path)};}));
 await f.service.save(f.p.id);const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),summary=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.deepEqual(summary.issues,[]);assert.equal(summary.nextAction,'return_to_canvas');assert.equal(summary.canContinue,false);assert.equal(summary.dispatchGranted,false);assert.equal(summary.remainingCalls,2);
 assert.equal(summary.authority.locks.parent.state,'expired');assert.equal(summary.authority.locks.stages[0].state,'expired');assert.deepEqual(summary.task.binding,completed.binding);
 assert.deepEqual(summary.task.events,before.events);assert.deepEqual(summary.task.operations,before.operations);assert.deepEqual(summary.task.workflow,before.workflow);assert.deepEqual(await service.asset(f.p.id,completed.binding.versionId),f.png);
 for(const lock of expired)assert.deepEqual(await readFile(lock.path),lock.bytes);
 await writeFile(paths[0],'{broken-lock');const corrupt=await gen.recover(f.p.id,{requestId:f.record.requestId});assert.ok(corrupt.issues.length>0);assert.equal(corrupt.nextAction,'reconcile_evidence');assert.equal(corrupt.canContinue,false);assert.equal(await readFile(paths[0],'utf8'),'{broken-lock');
});

test('未完成且原调用未知的任务仍提示过期锁核对，不续作、不消除未知或改写锁',async t=>{
 const f=await generationFixture(t,3),work=(await f.op('advance',{ready})).work;await f.gen.hooks.onRecordChange({...f.record,status:'unknown',error:'受控原图片调用结果未知'});
 const inspection=(await f.op('inspect')).authority,paths=[inspection.locks.parent.path,...inspection.locks.stages.map(lock=>lock.path)],before=structuredClone(f.gen.state(f.p.id).tasks[0]);
 const expired=await Promise.all(paths.map(async path=>{const lock=JSON.parse(await readFile(path,'utf8'));await writeFile(path,JSON.stringify({...lock,lease_until:1}));return {path,bytes:await readFile(path)};}));
 await f.service.save(f.p.id);const service=new ProjectService(f.root);await service.open(f.p.id);const summary=await createComponentGeneration(service).recover(f.p.id,{requestId:f.record.requestId});
 assert.match(summary.issues.join('；'),/原锁expired/);assert.equal(summary.nextAction,'reconcile_evidence');assert.equal(summary.canContinue,false);assert.equal(summary.dispatchGranted,false);assert.equal(summary.remainingCalls,2);
 assert.equal(summary.task.requestStatus,'unknown');assert.equal(summary.task.inFlight,true);assert.equal(summary.task.attempt.attempt_id,work.attempt_id);assert.deepEqual(summary.task.events,before.events);assert.deepEqual(summary.task.operations,before.operations);assert.equal(service.current(f.p.id).versions.length,0);
 for(const lock of expired)assert.deepEqual(await readFile(lock.path),lock.bytes);
});

test('升级后旧任务按冻结版本恢复和读取原审核，新任务使用当前已验证版本',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'ls-workflow-upgrade-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const original=new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url);
 const previous=join(directory,'previous'),current=join(directory,'current');
 await cp(original,previous,{recursive:true});await cp(original,current,{recursive:true});
 const manifest=JSON.parse(await readFile(join(current,'manifest.json'),'utf8'));manifest.version='controlled-upgrade-2026-11-03';await writeFile(join(current,'manifest.json'),JSON.stringify(manifest));
 const f=await generationFixture(t,3,'透明PNG',true,false,{runtime:createWorkflowRuntime({skillRoot:previous})});
 const work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]),frozen=await readFile(work.input_record_path),contract=await readFile(join(f.record.context.taskDirectory,'workflow','two-stage-contract.json'));
 const upgraded=createWorkflowRuntime({currentVersion:manifest.version,releases:[{version:before.workflow.version,fingerprint:before.workflow.fingerprint,root:previous},{version:manifest.version,fingerprint:before.workflow.fingerprint,root:current}]});
 const service=new ProjectService(f.root);service.workflowRuntime=upgraded;await service.open(f.p.id);const gen=createComponentGeneration(service,{runtime:upgraded});
 const summary=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.deepEqual(summary.issues,[]);assert.equal(summary.remainingCalls,2);assert.equal(summary.nextAction,'review_candidate');
 assert.deepEqual(summary.task.workflow,before.workflow);assert.deepEqual(summary.task.references,before.references);assert.deepEqual(await gen.candidateImage(f.p.id,before.id),f.png);
 const reviewed=await gen.hooks.progressRequest(f.record,{result:{taskId:before.id,operationId:'upgrade-original-review',operation:'commit-reviewed',arguments:{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)}}});assert.equal(reviewed.status,'delivered');
 const completed=await gen.hooks.completeRequest(f.record,{result:{taskId:before.id}}),version=completed.project.versions.find(v=>v.id===completed.binding.versionId);
 const archived=await service.readQualifiedDelivery(f.p.id,version);assert.deepEqual(archived.workflow,{version:before.workflow.version,fingerprint:before.workflow.fingerprint});assert.deepEqual(await readFile(archived.path),f.png);
 assert.deepEqual(await readFile(work.input_record_path),frozen);assert.deepEqual(await readFile(join(f.record.context.taskDirectory,'workflow','two-stage-contract.json')),contract);
 const newTask=await generationFixture(t,1,'透明PNG',true,false,{runtime:upgraded});assert.equal(newTask.record.context.workflow.version,manifest.version);
});

test('旧任务缺少版本指纹时停止恢复与合格档案重算，原PNG和审核历史仍可读取',async t=>{
 const f=await generationFixture(t,3),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
 const completed=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),version=completed.project.versions.find(v=>v.id===completed.binding.versionId);
 const task=f.gen.state(f.p.id).tasks[0],workflow=structuredClone(task.workflow);delete task.workflow;const before=structuredClone(task);await f.service.save(f.p.id);
 const summary=await f.gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.match(summary.issues.join('；'),/缺少完整工作流版本与指纹/);assert.equal(summary.canContinue,false);assert.equal(summary.dispatchGranted,false);
 await assert.rejects(f.service.readQualifiedDelivery(f.p.id,version),/缺少完整工作流版本与指纹/);
 assert.deepEqual(await f.gen.candidateImage(f.p.id,task.id),f.png);assert.deepEqual(await f.service.asset(f.p.id,version.id),f.png);
 for(const background of ['light','dark'])assert.deepEqual(await f.gen.candidateImage(f.p.id,task.id,background),await readFile(task.candidate.previews[background]));
 assert.deepEqual(task.events,before.events);assert.deepEqual(task.operations,before.operations);assert.equal(task.maxCalls,3);assert.equal(task.workflow,undefined);
 task.workflow={...workflow,fingerprint:'0'.repeat(64)};const invalid=structuredClone(task.workflow);
 const mismatched=await f.gen.recover(f.p.id,{requestId:f.record.requestId});assert.match(mismatched.issues.join('；'),/未随工具提供/);assert.equal(mismatched.canContinue,false);
 await assert.rejects(f.service.readQualifiedDelivery(f.p.id,version),/未随工具提供/);assert.deepEqual(await f.service.asset(f.p.id,version.id),f.png);assert.deepEqual(task.workflow,invalid);assert.deepEqual(task.events,before.events);assert.deepEqual(task.operations,before.operations);assert.equal(task.maxCalls,3);
});

test('升级移动规则目录后原协调信封和素材复用仍使用已核验的原版本入口',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'ls-workflow-relocate-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const original=join(directory,'before'),relocated=join(directory,'after');await cp(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url),original,{recursive:true});
 const f=await generationFixture(t,3,'透明PNG',true,false,{runtime:createWorkflowRuntime({skillRoot:original})}),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});const completed=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]);await rename(original,relocated);
 const runtime=createWorkflowRuntime({skillRoot:relocated}),service=new ProjectService(f.root);service.workflowRuntime=runtime;await service.open(f.p.id);const gen=createComponentGeneration(service,{runtime});
 await gen.recover(f.p.id,{requestId:f.record.requestId});
 const coordination=await gen.coordinationRecord(f.p.id,{requestId:f.record.requestId,evidence:'核对原聊天、原审核和原版本，仅定位升级后的规则入口'});
 assert.equal(coordination.coordinationContext.workflow.skillFile,join(relocated,'SKILL.md'));assert.equal(coordination.coordinationContext.workflow.fingerprint,before.workflow.fingerprint);
 const page=await service.createPage(f.p.id,{operationId:'reuse-page-upgrade',name:'沿用原素材',width:512,height:512}),pageId=page.pages.at(-1).id,versionId=completed.binding.versionId;
 const placed=await service.placeVersion(f.p.id,{operationId:'reuse-upgraded-original',pageId,componentId:completed.project.versions.find(v=>v.id===versionId).componentId,versionId});
 assert.equal(placed.pages.at(-1).instances[0].versionId,versionId);assert.deepEqual(service.current(f.p.id).componentGeneration.tasks[0].workflow,before.workflow);assert.deepEqual(await service.asset(f.p.id,versionId),f.png);
});

test('当前版本就绪而旧清单缺失或不兼容时，编辑器明确阻塞原任务并保留PNG预览与返回入口',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'ls-workflow-compatibility-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const previous=join(directory,'previous'),current=join(directory,'current'),original=new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url);
 await cp(original,previous,{recursive:true});await cp(original,current,{recursive:true});
 const f=await generationFixture(t,3,'透明PNG',true,false,{runtime:createWorkflowRuntime({skillRoot:previous})}),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]),manifestPath=join(previous,'manifest.json'),manifest=await readFile(manifestPath,'utf8'),newVersion='controlled-current-2026-11-03';
 await writeFile(join(current,'manifest.json'),JSON.stringify({...JSON.parse(manifest),version:newVersion}));
 const runtime=createWorkflowRuntime({currentVersion:newVersion,releases:[{version:before.workflow.version,fingerprint:before.workflow.fingerprint,root:previous},{version:newVersion,fingerprint:before.workflow.fingerprint,root:current}]}),envelopes=[];
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,componentOptions:{runtime},codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部聊天边界',async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],headers={'X-LayerScene-Token':token,'Content-Type':'application/json'};
 const panel=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))}),center=await openTaskCenterPage({origin,token,projectId:f.p.id});t.after(()=>center.dispose());
 for(const mode of ['missing','incompatible']){
  if(mode==='missing')await rename(manifestPath,manifestPath+'.saved');else{await rename(manifestPath+'.saved',manifestPath);await writeFile(manifestPath,JSON.stringify({...JSON.parse(manifest),schema:'controlled-incompatible-schema'}));}
  await center.click(`task-recovery-check-${f.record.requestId}`);const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(center.root),mode==='missing'?/manifest.json 缺失/:/清单不兼容/);
  assert.match(text(center.root),/原记录|核对/);assert.ok(panel.elements.get(`generation-candidate-${before.id}`));
  const status=await(await fetch(origin+'/api/component-workflow',{headers})).json();assert.equal(status.ready,true);assert.equal(status.workflow.version,newVersion);
  const candidate=await fetch(origin+`/api/projects/${f.p.id}/generation-candidate/${before.id}`,{headers});assert.equal(candidate.status,200);assert.deepEqual(Buffer.from(await candidate.arrayBuffer()),f.png);
  const coordinated=await fetch(origin+`/api/projects/${f.p.id}/recover-generation`,{method:'POST',headers,body:JSON.stringify({requestId:f.record.requestId,evidence:'受控核对旧任务契约，规则不可用不派发'})});assert.equal(coordinated.status,503);assert.match((await coordinated.json()).error,/恢复对应|恢复该版本/);
  const task=f.service.current(f.p.id).componentGeneration.tasks[0];assert.equal(task.recovery.canContinue,false);assert.equal(task.maxCalls,3);assert.deepEqual(task.workflow,before.workflow);assert.deepEqual(task.events,before.events);assert.deepEqual(task.operations,before.operations);
 }
 assert.equal(envelopes.length,0);await panel.click('generation-back');assert.equal(panel.back,true);
});

test('原任务冻结运行库清单缺失或不兼容时给出明确恢复原因，原审核PNG与预算保持',async t=>{
 const f=await generationFixture(t,3),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});const completed=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),version=completed.project.versions.find(v=>v.id===completed.binding.versionId);
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]),manifestPath=join(f.record.context.taskDirectory,'workflow','layerscene-runtime.json');
 await rename(manifestPath,manifestPath+'.saved');
 for(const mode of ['缺失','不兼容']){
  if(mode==='不兼容')await writeFile(manifestPath,'{}');
  const summary=await f.gen.recover(f.p.id,{requestId:f.record.requestId});assert.match(summary.issues.join('；'),new RegExp(`原任务冻结运行库清单${mode}`));assert.equal(summary.remainingCalls,2);assert.equal(summary.canContinue,false);
  await assert.rejects(f.service.readQualifiedDelivery(f.p.id,version),new RegExp(`原任务冻结运行库清单${mode}`));assert.deepEqual(await f.gen.candidateImage(f.p.id,before.id),f.png);assert.deepEqual(await f.service.asset(f.p.id,version.id),f.png);
  const task=f.gen.state(f.p.id).tasks[0];assert.deepEqual(task.events,before.events);assert.deepEqual(task.operations,before.operations);assert.deepEqual(task.workflow,before.workflow);assert.equal(task.maxCalls,3);
 }
});

test('规则依赖探测等待期间修改已批准实例会阻止旧请求建立，当前编辑和原预算保留',async t=>{
 let release,arrive;const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r);
 const runtime=createWorkflowRuntime({runtimeDirectory:join(tmpdir(),'ls-unused-controlled-runtime'),runProcess:async()=>{arrive();await gate;return JSON.stringify({python:[3,11,0],executable:'controlled-python',pillow:'10.3.0',capabilities:true});}});
 const f=await generationFixture(t,1,'透明PNG',false,true,{runtime}),pending=f.gen.hooks.prepareRequest(f.input);
 await arrived;const target=f.service.current(f.p.id).pages[0].instances[0];await f.service.transform(f.p.id,target.id,{x:99});release();
 await assert.rejects(pending,/准备期间|目标已变化/);
 assert.equal(f.service.current(f.p.id).pages[0].instances[0].x,99);assert.equal(f.gen.state(f.p.id).tasks.length,0);assert.equal(f.service.current(f.p.id).componentGeneration.revisionApprovals[0].maxCalls,1);
});

test('上传源图的局部实例修订归属于当前界面版本，并保留其独立持续界面身份',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false,true),record=await f.gen.hooks.prepareRequest(f.input);
 assert.equal(record.context.interfaceVersionId,f.p.referencePlanning.draft.basis.visualBasis.referenceId);
 assert.equal(record.context.interfaceId,f.p.conversationBindings.interfaces.find(i=>i.pageIds.includes(f.p.pages[0].id)).id);
});

test('界面改用另一上传源图后旧实例修订批准失效，原图层和批准记录保留',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false,true),planning=createReferencePlanning(f.service);
 const p=await planning.upload(f.p.id,{name:'新源图.png',role:'structure',png:f.png.toString('base64')}),ref=p.referencePlanning.references.at(-1);
 await planning.hooks.prepareRequest({requestId:'new-source',text:'明确采用另一源图分析',context:{projectId:f.p.id,pageId:f.p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await assert.rejects(f.gen.hooks.prepareRequest(f.input),/局部批准.*已变化/);
 assert.equal(f.service.current(f.p.id).pages[0].instances.length,2);assert.equal(f.service.current(f.p.id).componentGeneration.revisionApprovals.length,1);
});
const reuseChecks=['subject_style','internal_geometry','colors_material','details_orientation','completeness_exclusions'];
async function failedReuseFixture(t,options={},targeted=false){
 const f=await generationFixture(t,1,targeted?'透明PNG':'单图',true,targeted,options),work=(await f.op('advance',{ready})).work;
 f.png=fixturePng(targeted);await saveCandidate(f,work);
 await f.op('reject-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控原范围补全失败',review:{content_status:'fail',details:'受控夹具原范围不允许中央景物补全'}});
 await f.op('advance',{ready});f.record.status='failed';f.record.error='受控原范围失败';await f.gen.hooks.onRecordChange(f.record);
 f.reuseInput={requestId:f.record.requestId,taskId:f.record.context.id,attemptId:work.attempt_id,candidateSha256:sha(f.png),specification:{directObservation:'受控原图主体与现有候选',approximation:'受控近似比例',completion:'用户新范围允许中央景物延伸，普通文字领取仍排除',acceptance:'受控暖色庭院完整单图单件审核'}};
 f.reuseReview={observed:true,reviewer:'受控外部观察夹具，不代表真实看图',checks:Object.fromEntries([...reuseChecks,...(targeted?['light_background','dark_background','holes_edges']:[])].map(id=>[id,{status:'pass',observed:'受控单件观察夹具的明确预期：主体完整且排除领取'}]))};
 return f;
}
test('用户修订范围后原失败候选零调用补充交付，保留原失败、原字节及次数，重复恢复只有一个版本',async t=>{
 const f=await failedReuseFixture(t),before=structuredClone(f.gen.state(f.p.id).tasks[0]),frozen=await readFile(join(f.record.context.taskDirectory,'workflow','two-stage-contract.json'));
 const proposal=await f.gen.proposeReuse(f.p.id,f.reuseInput);
 const originalFiles=[proposal.source.path,before.attempt.rawResultPath,before.attempt.input_record_path],preserved=await Promise.all(originalFiles.map(async path=>({bytes:await readFile(path),mtime:(await stat(path)).mtimeMs})));
 await f.gen.approveReuse(f.p.id,{revisionId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控实际用户明确允许本候选新补全范围，0新增调用'});
 const input={revisionId:proposal.id,taskId:before.id,attemptId:before.attempt.attempt_id,candidateSha256:sha(f.png),review:f.reuseReview};
 const result=await f.gen.reviewReuse(f.p.id,input);assert.equal(result.status,'applied');
 const task=f.gen.state(f.p.id).tasks[0];assert.equal(task.requestStatus,'failed');assert.equal(task.status,before.status);assert.deepEqual(task.events,before.events);assert.equal(task.maxCalls,1);assert.equal(task.supplementalDeliveries[0].newCalls,0);
 assert.deepEqual(await f.service.asset(f.p.id,result.binding.versionId),f.png);assert.deepEqual(await readFile(join(f.record.context.taskDirectory,'workflow','two-stage-contract.json')),frozen);
 const inspected=await f.op('inspect');assert.equal(inspected.authority.result.summary.reserved_calls,1);assert.equal(inspected.authority.result.summary.all_components_delivered,false);assert.equal(inspected.authority.result.summary.qualification.additional_deliveries,1);
 const again=await f.gen.reviewReuse(f.p.id,input);assert.equal(again.binding.versionId,result.binding.versionId);assert.equal(again.project.versions.length,1);assert.equal(again.project.pages[0].instances.length,1);
 await f.service.save(f.p.id);await f.service.open(f.p.id);assert.equal((await f.gen.reviewReuse(f.p.id,input)).binding.versionId,result.binding.versionId);
 for(let i=0;i<originalFiles.length;i++){assert.deepEqual(await readFile(originalFiles[i]),preserved[i].bytes);assert.equal((await stat(originalFiles[i])).mtimeMs,preserved[i].mtime);}
 const stopped=await f.op('advance');assert.equal(stopped.dispatchGranted,false);assert.equal(stopped.work,undefined);
});
test('零调用复核拒绝未知在途、错误归属摘要、未经授权与未审通过；错误不改变原候选',async t=>{
 const f=await failedReuseFixture(t),task=f.gen.state(f.p.id).tasks[0];
 for(const changes of [{taskId:'wrong'},{attemptId:'wrong'},{candidateSha256:'0'.repeat(64)}])await assert.rejects(f.gen.proposeReuse(f.p.id,{...f.reuseInput,...changes}),/归属|摘要|任务/);
 await assert.rejects(f.gen.proposeReuse(f.p.id,{...f.reuseInput,candidatePath:join(f.root,'other.png')}),/路径|字段/);
 await f.gen.hooks.onRecordChange({...f.record,status:'unknown'});await assert.rejects(f.gen.proposeReuse(f.p.id,f.reuseInput),/未知/);await f.gen.hooks.onRecordChange(f.record);
 const r=await f.gen.proposeReuse(f.p.id,f.reuseInput),input={revisionId:r.id,taskId:task.id,attemptId:task.attempt.attempt_id,candidateSha256:sha(f.png),review:f.reuseReview};
 await assert.rejects(f.gen.reviewReuse(f.p.id,input),/授权/);
 await assert.rejects(f.gen.approveReuse(f.p.id,{revisionId:r.id,digest:r.digest,actor:'agent-validation',evidence:'受控代理声明'}),/用户/);
 await f.gen.approveReuse(f.p.id,{revisionId:r.id,digest:r.digest,actor:'user',evidence:'受控用户明确批准新范围零调用原字节复用'});
 await assert.rejects(f.gen.reviewReuse(f.p.id,{...input,review:{...f.reuseReview,observed:false}}),/实际单件/);
 await assert.rejects(f.gen.reviewReuse(f.p.id,{...input,review:{...f.reuseReview,checks:{}}}),/未审/);
 assert.equal(f.service.current(f.p.id).versions.length,0);assert.deepEqual(await readFile(r.source.path),f.png);
 const original=await readFile(task.attempt.rawResultPath);await writeFile(task.attempt.rawResultPath,'{}');await assert.rejects(f.gen.reviewReuse(f.p.id,input),/原返回摘要/);await writeFile(task.attempt.rawResultPath,original);
 const result=await f.gen.reviewReuse(f.p.id,input);assert.equal(result.status,'applied');
});
test('零调用复核入口可完成授权和实际观察登记，认证失败拒绝且不派发新聊天',async t=>{
 const f=await failedReuseFixture(t),envelopes=[];
 const server=createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const denied=await fetch(origin+`/api/projects/${f.p.id}/reuse-proposal`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f.reuseInput)});assert.equal(denied.status,403);
 const page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))}),suffix=f.record.context.id;
 assert.ok(page.elements.get(`reuse-approve-${suffix}`));
 for(const [key,value] of Object.entries(f.reuseInput.specification))page.elements.get(`reuse-${key}-${suffix}`).value=value;
 page.elements.get(`reuse-authorization-${suffix}`).value='受控实际用户新范围授权，0新增调用';await page.click(`reuse-approve-${suffix}`);
 assert.match(page.elements.get('generation-status').textContent,/等待实际单件复核/);
 page.elements.get(`reuse-reviewer-${suffix}`).value=f.reuseReview.reviewer;page.elements.get(`reuse-observed-${suffix}`).checked=true;
 for(const key of reuseChecks)page.elements.get(`reuse-check-${key}-${suffix}`).value=f.reuseReview.checks[key].observed;
 await page.click(`reuse-review-${suffix}`);assert.match(page.elements.get('generation-status').textContent,/零新增调用.*画布/);assert.equal(page.project.versions.length,1);assert.equal(page.project.componentGeneration.tasks[0].requestStatus,'failed');assert.equal(envelopes.length,0);
 await page.click('generation-back');assert.equal(page.back,true);
});
test('补充交付等待期间目标编辑后撤销仍保留合格候选，保护当前实例及原失败',async t=>{
 const real=createSkillAdapter();let release,arrive;const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r);
 const f=await failedReuseFixture(t,{adapter:async request=>{const result=await real(request);if(request.operation==='delivery'){arrive();await gate;}return result;}},true),target=structuredClone(f.service.current(f.p.id).pages[0].instances[0]);
 const r=await f.gen.proposeReuse(f.p.id,f.reuseInput);await f.gen.approveReuse(f.p.id,{revisionId:r.id,digest:r.digest,actor:'user',evidence:'受控用户批准本候选新补全范围零调用复用'});
 const pending=f.gen.reviewReuse(f.p.id,{revisionId:r.id,taskId:r.input.taskId,attemptId:r.input.attemptId,candidateSha256:r.input.candidateSha256,review:f.reuseReview});await arrived;
 await f.service.transform(f.p.id,target.id,{x:81});await f.service.undo(f.p.id);release();const result=await pending;
 assert.equal(result.status,'conflict');assert.deepEqual(result.project.pages[0].instances[0],target);assert.equal(result.project.versions.length,3);assert.equal(result.project.componentGeneration.tasks[0].requestStatus,'failed');assert.equal(result.project.componentGeneration.tasks[0].supplementalDeliveries.length,1);
});
test('原skill已登记但响应中断后恢复同一补充交付，不重复审核或创建版本',async t=>{
 const real=createSkillAdapter();let lose=true;
 const f=await failedReuseFixture(t,{adapter:async request=>{const result=await real(request);if(request.operation==='raw-reuse'&&lose){lose=false;throw new Error('受控原事务完成后的响应中断');}return result;}});
 const r=await f.gen.proposeReuse(f.p.id,f.reuseInput);await f.gen.approveReuse(f.p.id,{revisionId:r.id,digest:r.digest,actor:'user',evidence:'受控用户批准本候选新范围零调用复用'});
 const input={revisionId:r.id,taskId:r.input.taskId,attemptId:r.input.attemptId,candidateSha256:r.input.candidateSha256,review:f.reuseReview};
 await assert.rejects(f.gen.reviewReuse(f.p.id,input),/响应中断/);assert.equal(f.service.current(f.p.id).versions.length,0);await f.service.open(f.p.id);
 const done=await f.gen.reviewReuse(f.p.id,input);assert.equal(done.status,'applied');assert.equal(done.project.versions.length,1);assert.equal(done.project.componentGeneration.tasks[0].supplementalDeliveries.length,1);
 const journal=JSON.parse(await readFile(join(f.record.context.taskDirectory,'workflow','standalone-acceptance.json'),'utf8'));assert.equal(journal.reviews.length,1);
});
async function saveCandidate(f,work){
 const result={image_url:`data:image/png;base64,${f.png.toString('base64')}`};
 await writeFile(work.rawResultPath,JSON.stringify(result));
 return f.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(result)),expected_image_sha256:sha(f.png),forwarded:true});
}
test('组件运行依赖缺失时提交保留批准和已有成果，不创建任务、账本或图片许可',async t=>{
 const runtime=createWorkflowRuntime({python:'layerscene-missing-python-for-test',runtimeDirectory:join(tmpdir(),'layerscene-missing-runtime-for-test')});
 const f=await generationFixture(t,1,'透明PNG',false,false,{runtime});
 await f.service.importPng(f.p.id,{name:'已有底板',bytes:f.png});
 const before=structuredClone(f.service.current(f.p.id));
 await assert.rejects(f.gen.hooks.prepareRequest(f.input),error=>error.status===503&&/Python|运行依赖/.test(error.message));
 const after=f.service.current(f.p.id);
 assert.deepEqual(after.referencePlanning.approvals,before.referencePlanning.approvals);
 assert.deepEqual(after.versions,before.versions);
 assert.deepEqual(await f.service.asset(f.p.id,before.versions[0].id),f.png);
 assert.equal(after.componentGeneration?.tasks?.length??0,0);
 await f.service.save(f.p.id);assert.equal((await f.service.open(f.p.id)).name,before.name);
});
test('随附规则变化先阻止受影响执行，原操作记录及剩余额度保持原状',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'ls-bundled-rules-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 await cp(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url),directory,{recursive:true});
 const f=await generationFixture(t,1,'透明PNG',true,false,{runtime:createWorkflowRuntime({skillRoot:directory})});
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]);
 await appendFile(join(directory,'scripts/local_runner.py'),'\n# controlled changed resource\n');
 await assert.rejects(f.op('advance',{ready}),/指纹不符/);
 assert.deepEqual(f.gen.state(f.p.id).tasks[0].operations,before.operations);
 assert.deepEqual(f.gen.state(f.p.id).tasks[0].events,before.events);
});
test('未安装个人组件skill的用户环境可完成受控单件链并用同一随附版本读取合格档案',async t=>{
 const profile=await mkdtemp(join(tmpdir(),'ls-user-without-skill-')),original={HOME:process.env.HOME,USERPROFILE:process.env.USERPROFILE};
 t.after(async()=>{for(const [key,value]of Object.entries(original)){if(value===undefined)delete process.env[key];else process.env[key]=value;}await rm(profile,{recursive:true,force:true});});
 process.env.HOME=profile;process.env.USERPROFILE=profile;
 await assert.rejects(stat(join(homedir(),'.codex','skills','black-white-pair-ui-assets')),error=>error.code==='ENOENT');
 const f=await generationFixture(t),work=(await f.op('advance',{ready})).work;
 await saveCandidate(f,work);await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
 const done=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 const version=done.project.versions.find(v=>v.id===done.binding.versionId),archived=await f.service.readQualifiedDelivery(f.p.id,version);
 assert.equal(archived.archived_at_source,true);assert.equal(archived.dispatchGranted,false);assert.equal(archived.sha256,sha(f.png));
 assert.equal(archived.workflow.fingerprint,f.record.context.workflow.fingerprint);assert.equal(archived.workflow.version,f.record.context.workflow.version);
 assert.deepEqual(await readFile(archived.path),f.png);
 assert.equal(f.gen.state(f.p.id).tasks[0].workflow.fingerprint,f.record.context.workflow.fingerprint);
 const coordination=await f.gen.coordinationRecord(f.p.id,{requestId:f.record.requestId,evidence:'受控核对原任务及已有审核'});
 assert.equal(coordination.coordinationContext.workflow.fingerprint,f.record.context.workflow.fingerprint);
 await f.service.save(f.p.id);await f.service.open(f.p.id);assert.deepEqual(await f.service.asset(f.p.id,version.id),f.png);
});
function note(f,candidate,phase='direct'){
 return {schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控测试审核记录非真实视觉证据',candidate_sha256:sha(f.png),identity_sha256:f.identitySha256,checks:Object.fromEntries(ids.map(id=>[id,{status:'pass',observed:'受控夹具该项已指定的确定性预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控夹具原尺寸深浅底与边缘观察'}]))},output:{mode:phase==='solid'?'单图':'透明PNG',status:'pass',details:'受控结果用于本地协议，不代表真实生成质量'}};
}

test('原skill预留唯一attempt，未审核不回退；保存原对象与深浅底证据，合格才入画布且原字节重开可追溯',async t=>{
 const f=await generationFixture(t),dispatch=await f.op('advance',{ready}),work=dispatch.work;
 assert.equal(dispatch.status,'permission_consumed');assert.equal(work.phase,'direct');
 assert.equal(work.frozen_input.tool_options.transparent_background,true);
 await assert.rejects(f.op('advance',{ready:{...ready,executor:'duplicate'}}),/禁止重发/);
 await assert.rejects(f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),/尚未通过/);
 const saved=await saveCandidate(f,work);assert.equal(saved.status,'saved_pending_review');
 assert.ok(saved.authority.result.previews);assert.equal(f.service.current(f.p.id).versions.length,0);
 const review=note(f,saved);const committed=await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:review});
 assert.equal(committed.status,'delivered');
 const done=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});assert.equal(done.status,'applied');
 assert.equal(done.project.pages[0].instances.length,1);assert.deepEqual(await f.service.asset(f.p.id,done.binding.versionId),f.png);
 await f.service.transform(f.p.id,done.binding.instanceId,{x:40,width:170});await f.service.undo(f.p.id);assert.equal(f.service.current(f.p.id).pages[0].instances[0].x,0);
 await f.service.save(f.p.id);const reopened=await f.service.open(f.p.id);assert.equal(reopened.versions[0].generation.taskId,f.record.context.id);
 assert.deepEqual(await f.service.asset(f.p.id,done.binding.versionId),f.png);
 const repeated=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});assert.equal(repeated.project.versions.length,1);
 const stopped=await f.op('advance');assert.notEqual(stopped.authority.result.boundary,'generate');
});
test('入画布可撤销恢复，生成任务与原素材版本保留；撤销不产生第二次派发',async t=>{
 const f=await generationFixture(t),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
 const done=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 const undone=await f.service.undo(f.p.id);assert.equal(undone.pages[0].instances.length,0);
 assert.equal(undone.componentGeneration.tasks[0].status,'applied');assert.equal(undone.versions.length,1);
 const restored=await f.service.redo(f.p.id);assert.equal(restored.pages[0].instances[0].versionId,done.binding.versionId);
 assert.deepEqual(await f.service.asset(f.p.id,done.binding.versionId),f.png);
});
test('实际内容失败才进入solid；未审中间图不进入alpha；alpha隔离许可受保护且原预算累计',async t=>{
 const f=await generationFixture(t,4),direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);
 const rejected=await f.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控内容差异：底板缺少关键边框',review:{content_status:'fail',details:'受控测试观察到关键边框缺失'}});assert.equal(rejected.status,'rejected_content');
 const solid=(await f.op('advance',{ready:{...ready,executor:'solid-executor'}})).work;assert.equal(solid.phase,'solid');assert.equal(solid.frozen_input.tool_options.transparent_background,false);
 await saveCandidate(f,solid);
 const pending=await f.op('advance',{ready:{...ready,executor:'another-executor'}});assert.equal(pending.authority.result.boundary,'review');
 await f.op('reject-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,candidate_sha256:sha(f.png),reason:'受控中间图结构失败',review:{content_status:'fail',details:'测试中间图结构仍不完整'}});
 const retry=await f.op('advance',{ready:{...ready,executor:'retry'}});
 assert.equal(retry.authority.result.boundary,'retry_review');
 assert.equal(f.service.current(f.p.id).versions.length,0);
});
test('未知或保存失败保持同一attempt；坏路径、错误摘要、错误审核与过早完成不扣新预算',async t=>{
 const f=await generationFixture(t,1),work=(await f.op('advance',{ready})).work;
 const args={component_id:'C01',phase:'direct',attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:'0'.repeat(64),expected_image_sha256:sha(f.png),forwarded:true};
 await assert.rejects(f.op('accept-return',{...args,result_json_path:join(f.root,'other.json')}),/归属/);
 const raw={image_url:`data:image/png;base64,${f.png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));
 const bad=await f.op('accept-return',args);assert.match(bad.authority.error,/指纹/);
 assert.equal(f.gen.state(f.p.id).tasks[0].inFlight,true);
 const recovered=await saveCandidate(f,work);assert.equal(recovered.status,'saved_pending_review');
 const badNote=note(f);badNote.identity_review.candidate_sha256='0'.repeat(64);
 const reject=await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:badNote});assert.match(reject.authority.error,/绑定|候选/);
 const okay=await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});assert.equal(okay.status,'delivered');
 const status=await f.op('inspect');assert.equal(status.authority.result.summary.reserved_calls,1);
});
test('同一操作重传返回恢复状态但不重发许可；不同内容与未经批准范围被拒绝',async t=>{
 const f=await generationFixture(t,1),event={result:{taskId:f.record.context.id,operationId:'dispatch-one',operation:'advance',arguments:{ready}}};
 const first=await f.gen.hooks.progressRequest(f.record,event),again=await f.gen.hooks.progressRequest(f.record,event);
 assert.equal(first.dispatchGranted,true);assert.equal(again.dispatchGranted,false);assert.equal(again.replayed,true);
 await assert.rejects(f.gen.hooks.progressRequest(f.record,{result:{...event.result,arguments:{ready:{...ready,executor:'changed'}}}}),/不同内容/);
 const c=f.record.inputContext??f.record.context;
 await assert.rejects(f.gen.hooks.prepareRequest({requestId:'new',text:'测试',context:{...c,componentId:'C02',approvalId:f.record.context.approval.id,maxCalls:1}}),/批准范围/);
 const timeout=await f.op('timeout',{component_id:'C01',phase:'direct',attempt_id:first.work.attempt_id,tool_wait_seconds:299,tool_evidence:'受控等待记录'}).catch(e=>e);assert.match(timeout.message,/五分钟/);
});
import { once } from 'node:events';
import { createEditorServer } from '../../src/editor/server.js';
import { openComponentPanel } from '../../test-support/component-page.js';

test('已保存候选的原尺寸深浅底可从制作面板查看，核对只读取原预览且不改变审核与预算',async t=>{
 const f=await generationFixture(t,1),work=(await f.op('advance',{ready})).work,saved=await saveCandidate(f,work);
 const server=createEditorServer({root:f.root,service:f.service});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))}),taskId=f.record.context.id;
 for(const background of ['light','dark']){
  const link=page.elements.get(`generation-preview-${background}-${taskId}`);assert.ok(link,`${background}预览入口可见`);
  const response=await fetch(new URL(link.href,origin),{headers:{'X-LayerScene-Token':token}});assert.equal(response.status,200,await response.clone().text());
  const actual=Buffer.from(await response.arrayBuffer()),expected=await readFile(saved.authority.result.previews[background]);
  assert.deepEqual(actual,expected);assert.notDeepEqual(actual,f.png);
  assert.equal(actual.readUInt32BE(16),160);assert.equal(actual.readUInt32BE(20),96);
 }
 const invalid=await fetch(origin+`/api/projects/${f.p.id}/generation-candidate/${taskId}?background=other`,{headers:{'X-LayerScene-Token':token}});assert.equal(invalid.status,409);
 assert.equal(f.service.current(f.p.id).versions.length,0);assert.equal(f.gen.state(f.p.id).tasks[0].status,'saved_pending_review');
 assert.equal((await f.op('inspect')).authority.result.summary.reserved_calls,1);
 await page.click('generation-back');assert.equal(page.back,true);
});

test('透明审核预览拒绝错误候选摘要、损坏预览和跨任务路径，失败不产生素材或调用',async t=>{
 const f=await generationFixture(t,1),work=(await f.op('advance',{ready})).work,saved=await saveCandidate(f,work);
 const server=createEditorServer({root:f.root,service:f.service});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetchTestRoot({server,origin,phase:'candidate-preview-initial-root',diagnostic:message=>t.diagnostic(message)})).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const taskId=f.record.context.id,path=`/api/projects/${f.p.id}/generation-candidate/${taskId}?background=light`,get=()=>fetch(origin+path,{headers:{'X-LayerScene-Token':token}});
 const qaPath=saved.authority.result.qa_record,qaBytes=await readFile(qaPath),qa=JSON.parse(qaBytes),previewPath=qa.previews.light,previewBytes=await readFile(previewPath);
 await writeFile(qaPath,JSON.stringify({...qa,candidate_sha256:'0'.repeat(64)}));assert.equal((await get()).status,409);await writeFile(qaPath,qaBytes);
 await writeFile(previewPath,f.png);assert.equal((await get()).status,409);await writeFile(previewPath,previewBytes);
 const receipt=f.gen.state(f.p.id).tasks[0].events.findLast(e=>e.input.operation==='accept-return').application.authority.result;
 receipt.previews.light=f.record.context.source.path;assert.equal((await get()).status,409);receipt.previews.light=previewPath;
 assert.equal((await get()).status,200);assert.equal(f.service.current(f.p.id).versions.length,0);
 assert.equal(f.gen.state(f.p.id).tasks[0].status,'saved_pending_review');assert.equal((await f.op('inspect')).authority.result.summary.reserved_calls,1);
});
test('统一制作入口串联原批准、真实工作流审核入库、布局审核与保存重开，重复执行不增加请求',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false,false,{observed:true}),envelopes=[];
 const server=createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];assert.match(html,/id="generation-button"/);
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;t.after(()=>page.dispose());$('#project-more').open=true;await page.click('#generation-button');
 $('#continuous-coverage').value='full';$('#continuous-coverage').onchange();$('#continuous-text-dependency-0').value='C01';$('#continuous-text-dependency-0').onchange();
 await Promise.all([page.click('#continuous-create'),page.click('#continuous-create')]);await new Promise(r=>setImmediate(r));assert.equal(envelopes.length,1);
 const e=envelopes[0];assert.equal(e.context.kind,'component-generation');assert.equal(e.context.approval.maxCalls,1);
 const callback=async event=>{const r=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,...event})});return {status:r.status,value:await r.json()};};
 const denied=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'running'})});assert.equal(denied.status,403);
 let n=0;f.op=async(operation,args={})=>{const r=await callback({status:'running',result:{taskId:e.context.id,operationId:`http-${++n}`,operation,arguments:args}});assert.equal(r.status,200,JSON.stringify(r.value));return r.value.application;};
 const reference=(await f.op('reference',{box:[0,0,160,96]})).authority;
 const identity={...reference,observation:{status:'observed',location:'受控HTTP夹具局部完整区域',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取及其他区域':'受控HTTP夹具具体单件视觉事实'])),effects_kind:'none'};
 const init=await f.op('initialize',{identity,fallback:{background:'black',reason:'受控夹具浅色边缘使用黑底清晰'}});f.identitySha256=init.authority.identity_sha256;
 const dispatch=await f.op('advance',{ready}),work=dispatch.work;await saveCandidate(f,work);await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
 const done=await callback({status:'completed',response:'受控图片已经按原skill协议完成本地交付与绑定',source:{host:'controlled',interface:'controlled external image queue',responseId:'controlled-09'},result:{taskId:e.context.id}});assert.equal(done.status,200);assert.equal(done.value.application.status,'applied');
 await page.poll();assert.match($('#generation-history').children[0].textContent,/合格版本已在画布使用/);
 const call=async(path,body)=>{const r=await fetch(origin+`/api/projects/${f.p.id}`+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)}),value=await r.json();assert.equal(r.ok,true,JSON.stringify(value));return value;};
 const p=await call(''),b=p.sceneAssembly.batches[0],binding=p.componentGeneration.tasks[0].binding;
 assert.equal(p.referencePlanning.approvals.length,1,'沿用进入制作前有效的原批准');
 await call('/assembly-plan',{batchId:b.id,sourceReferenceId:b.source.id,sourceSha256:b.source.sha256,evidence:'受控核对合格底板与独立文字的完整布局',images:[{componentId:'C01',instanceId:binding.instanceId,versionId:binding.versionId,referenceBBox:[0,0,160,96],placement:{x:20,y:30,width:400,height:240},z:0,placeExisting:true,evidence:'底板显示框与独立文案分离'}],texts:[{textRef:b.texts[0].textRef,placement:{x:80,y:100,width:140,height:30},z:1,createNew:true,style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},evidence:'领取保持普通文字'}]});
 await page.poll();await page.click('#assembly-apply');assert.match($('#assembly-notice').textContent,/布局已应用/);
 $('#assembly-review-evidence').value='受控全屏对照：主体比例、层级、领取普通文字归属均通过';await page.click('#assembly-pass');assert.match($('#assembly-summary').textContent,/整屏布局合格/);
 await page.click('#generation-back');assert.equal($('#workflow-panel').hidden,true);assert.equal($('#project-more').open,false);assert.equal(page.document.activeElement?.id,'project-more-toggle');
 await page.click('#save-button');const reopened=await call('/open',{});assert.equal(reopened.pages[0].instances.length,2);assert.equal(reopened.pages[0].instances.find(n=>n.type==='text').content,'领取');
 assert.equal((await call(`/assembly-state/${b.id}`)).status,'complete');assert.deepEqual(Buffer.from(await(await fetch(origin+`/api/projects/${f.p.id}/assets/${binding.versionId}`,{headers:{'X-LayerScene-Token':token}})).arrayBuffer()),f.png);
 const completedRequests=envelopes.map(e=>e.requestId);assert.equal(envelopes.filter(e=>e.context.kind==='component-generation').length,1);
 $('#project-more').open=true;await page.click('#generation-button');await page.poll();assert.match($('#assembly-summary').textContent,/整屏布局合格/);assert.deepEqual(envelopes.map(e=>e.requestId),completedRequests);
 const disk=await readFile(join(f.root,f.p.id,'project.json'),'utf8');assert.equal(disk.includes(e.callback.token),false);assert.deepEqual(envelopes.map(e=>e.requestId),completedRequests);
});
import { deflateSync } from 'node:zlib';
function fixturePng(transparent=false){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const name=Buffer.from(type),body=Buffer.concat([name,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(16);header.writeUInt32BE(16,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(16*(16*4+1));for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=y*65+1+x*4,inside=x>=4&&x<12&&y>=4&&y<12;pixels[i]=pixels[i+1]=pixels[i+2]=inside?255:0;pixels[i+3]=inside||!transparent?255:0;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
test('合格solid原样冻结为alpha唯一参考；每次alpha全新隔离，合格即停止且次数累计',async t=>{
 const f=await generationFixture(t,3),direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);
 await f.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控直接透明候选结构失败',review:{content_status:'fail',details:'受控候选中段边框缺失，需要回退纯色'}});
 const solid=(await f.op('advance',{ready:{...ready,executor:'solid'}})).work;f.png=fixturePng();await saveCandidate(f,solid);
 const intermediate=await f.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,review_note:note(f,null,'solid')});assert.equal(intermediate.status,'stage_done',JSON.stringify(intermediate.authority));
 await assert.rejects(f.op('advance',{ready:{...ready,executor:'history'}}),/全新/);
 const alpha=(await f.op('advance',{ready:{executor:'fresh-alpha',storage_verified:true,fork_turns:'none',fresh:true}})).work;assert.equal(alpha.phase,'alpha');assert.equal(alpha.frozen_input.tool_options.transparent_background,true);
 assert.notEqual(alpha.frozen_input.reference_path,solid.frozen_input.reference_path);assert.equal(alpha.frozen_input.reference_sha256,sha(f.png));
 const images=createComponentImageCoordination(f.service);await images.prepare(f.record.context);await images.claim(f.record,{executorId:'original-owner',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:'original-owner'}}});f.record.executionContract={protocol:'component-image-coordination-v1'};
 f.png=fixturePng(true);await saveCandidate(f,alpha);const finish=await f.op('commit-reviewed',{component_id:'C01',phase:'alpha',attempt_id:alpha.attempt_id,review_note:note(f)});assert.equal(finish.status,'delivered');
 const status=await f.op('advance');assert.equal(status.authority.result.boundary,'finished');assert.equal(status.authority.result.summary.reserved_calls,3);
});
test('同一批准范围并发分配预算不会重复获得批次额度，清单或参考变化阻止派发',async t=>{
 const f=await generationFixture(t,2,'透明PNG',false),planning=createReferencePlanning(f.service),draft=planning.state(f.p.id).draft;
 await planning.revise(f.p.id,{...draft,baseDigest:draft.digest,rows:[...draft.rows,{...draft.rows[0],id:'C02',name:'第二底板',englishName:'second-plate'}]});
 const d=planning.state(f.p.id).draft;await planning.approve(f.p.id,{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:2,stopCondition:'合格即停，批次最多2次',actor:'user',purpose:'production'});const approval=planning.state(f.p.id).approvals.at(-1);
 const input=id=>({requestId:`request-${id}`,text:'受控预算测试',context:{...f.input.context,approvalId:approval.id,componentId:id,maxCalls:2}});
 const outcomes=await Promise.allSettled([f.gen.hooks.prepareRequest(input('C01')),f.gen.hooks.prepareRequest(input('C02'))]);assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);assert.match(outcomes.find(o=>o.status==='rejected').reason.message,/额度不足/);
 assert.equal(f.gen.state(f.p.id).tasks.length,1);
 const task=outcomes.find(o=>o.status==='fulfilled').value.context;await writeFile(task.source.path,fixturePng());
 await assert.rejects(f.gen.hooks.progressRequest({requestId:task.requestId,context:task},{result:{taskId:task.id,operationId:'badref',operation:'reference',arguments:{box:[0,0,16,16]}}}),/摘要不符/);
});
test('完整背景走single且保存原尺寸；较小预算耗尽保留缺件而不转质量成功',async t=>{
 const f=await generationFixture(t,1,'单图'),work=(await f.op('advance',{ready})).work;assert.equal(work.phase,'single');assert.equal(work.toolArguments.transparent_background,false);
 f.png=fixturePng();await saveCandidate(f,work);
 await f.op('reject-reviewed',{component_id:'C01',phase:'single',attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控背景主体结构失败',review:{content_status:'fail',details:'受控背景关键景物缺失，不能交付'}});
 const stop=await f.op('advance',{ready:{...ready,executor:'unused'}});assert.equal(stop.dispatchGranted,false);assert.equal(f.gen.state(f.p.id).tasks[0].maxCalls,1);assert.equal(f.service.current(f.p.id).versions.length,0);
 assert.ok(['budget_exhausted','ended_with_missing','rejected_content','reconcile'].includes(stop.status));
 const inspected=await f.op('inspect');assert.equal(inspected.authority.result.summary.reserved_calls,1);assert.equal(inspected.authority.result.summary.all_components_delivered,false);
});
test('合格版本只替换冻结实例并保留布局与其他版本；迟到结果保护生成期间的目标编辑',async t=>{
 for(const edited of [false,true]){
  const f=await generationFixture(t,1,'透明PNG',true,true),before=structuredClone(f.service.current(f.p.id)),target=before.pages[0].instances[0],other=before.pages[0].instances[1];
  const work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
  if(edited)await f.service.transform(f.p.id,target.id,{x:70});
  const done=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),p=f.service.current(f.p.id),after=p.pages[0].instances[0];
  if(edited){assert.equal(done.status,'conflict');assert.equal(after.x,70);assert.equal(after.versionId,target.versionId);assert.equal(p.versions.length,3);}
  else{assert.equal(done.status,'candidate');assert.equal(after.versionId,target.versionId);const adopted=await f.service.adoptCandidate(p.id,{candidateId:done.candidateId});assert.notEqual(adopted.pages[0].instances[0].versionId,target.versionId);assert.equal(after.x,14);assert.equal(after.width,80);assert.equal(p.versions.length,3);
   const versions=f.service.instanceCandidates(p.id,{pageId:before.pages[0].id,instanceId:target.id}),newVersion=adopted.pages[0].instances[0].versionId;
   const restore={operationId:'restore-old',pageId:before.pages[0].id,instanceId:target.id,versionId:target.versionId,targetVersion:versions.targetVersion};
   const restored=await f.service.restoreVersion(p.id,restore);assert.equal(restored.pages[0].instances[0].versionId,target.versionId);assert.equal(restored.pages[0].instances[0].width,80);
   assert.equal((await f.service.restoreVersion(p.id,restore)).revision,restored.revision);await assert.rejects(f.service.restoreVersion(p.id,{...restore,versionId:newVersion}),/操作标识/);
   const undo=await f.service.undo(p.id);assert.equal(undo.pages[0].instances[0].versionId,newVersion);const redo=await f.service.redo(p.id);assert.equal(redo.pages[0].instances[0].versionId,target.versionId);assert.equal(redo.versions.length,3);
   await f.service.save(p.id);const reopen=await f.service.open(p.id);assert.equal(reopen.pages[0].instances[0].versionId,target.versionId);assert.equal(reopen.instanceEditing.candidates.length,1);
  }
  assert.deepEqual(p.pages[0].instances[1],other);assert.deepEqual(await f.service.asset(f.p.id,target.versionId),f.png);
 }
});
test('满五分钟工具等待按原共享额度回补，两次基础设施超时熔断且不伪造内容失败',async t=>{
 const f=await generationFixture(t,3),first=(await f.op('advance',{ready})).work;
 await f.op('timeout',{phase:'direct',attempt_id:first.attempt_id,tool_wait_seconds:300,tool_evidence:'受控工具连续等待事件，非预留年龄'});
 await f.op('requeue-timeout');
 const second=(await f.op('advance',{ready:{...ready,executor:'controlled-timeout-retry'}})).work;assert.equal(second.phase,'direct');assert.notEqual(second.attempt_id,first.attempt_id);
 await f.op('timeout',{phase:'direct',attempt_id:second.attempt_id,tool_wait_seconds:300,tool_evidence:'第二次受控连续工具等待事件'});
 await assert.rejects(f.op('advance',{ready:{...ready,executor:'forbidden-third'}}),/连续两次基础设施超时/);
 const status=await f.op('inspect');assert.equal(status.authority.result.summary.reserved_calls,2);assert.equal(status.authority.result.summary.circuit_open,true);assert.equal(f.service.current(f.p.id).versions.length,0);
});
test('锁定组内的实例不能成为生成绑定目标，解锁后可提交且批准预算保留',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false,true),p=f.service.current(f.p.id),members=p.pages[0].instances;
 const grouped=await f.service.layers(p.id,{action:'group',ids:members.map(i=>i.id)}),group=grouped.pages[0].groups[0];await f.service.layers(p.id,{action:'lock',ids:[group.id],locked:true});
 await assert.rejects(f.gen.hooks.prepareRequest(f.input),/锁定|变化/);assert.equal(f.gen.state(p.id).tasks.length,0);
 await f.service.layers(p.id,{action:'lock',ids:[group.id],locked:false});const proposal=await f.gen.proposeRevision(p.id,{pageId:p.pages[0].id,instanceId:members[0].id,requirements:f.input.text,maxCalls:1,stopCondition:'合格即停'}),approval=await f.gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试重新审阅解锁后的目标'});f.input.context.approvalId=approval.id;const prepared=await f.gen.hooks.prepareRequest(f.input);assert.equal(prepared.context.instance.id,members[0].id);assert.equal(prepared.context.maxCalls,1);
});
test('共享原skill确认回执只包含全部实际批准成员，保留完整父清单来源和父编号映射',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false),planning=createReferencePlanning(f.service),draft=planning.state(f.p.id).draft;
 await planning.revise(f.p.id,{...draft,baseDigest:draft.digest,rows:[...draft.rows,{...draft.rows[0],id:'C02',name:'第二底板',englishName:'second-plate'}]});const d=planning.state(f.p.id).draft;
 await planning.approve(f.p.id,{digest:d.digest,componentIds:['C02'],route:'transparent-first-v3',maxCalls:1,stopCondition:'本件合格即停，最多一次',actor:'user',purpose:'production'});
 const approval=planning.state(f.p.id).approvals.at(-1),input={...f.input,context:{...f.input.context,approvalId:approval.id,componentId:'C02'}};
 const record={...input,...await f.gen.hooks.prepareRequest(input),status:'queued'};await f.gen.hooks.onRecordChange(record);
 let n=0;const op=(operation,args)=>f.gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`scope-${++n}`,operation,arguments:args}});
 const ref=(await op('reference',{box:[0,0,160,96]})).authority,identity={...ref,observation:{status:'observed',location:'受控批准成员第二底板区域',reference_sha256:ref.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取及其他实体':'受控夹具单件可见外观具体事实'])),effects_kind:'none'};
 await op('initialize',{identity,fallback:{background:'black',reason:'受控第二底板浅色边缘在黑底清楚'}});
 const contract=JSON.parse(await readFile(join(record.context.taskDirectory,'workflow','two-stage-contract.json'),'utf8'));
 assert.equal(contract.rows[0]['组件英文名'],'second-plate');assert.equal(contract.confirmation_receipt.entries.length,1);
 const entry=contract.confirmation_receipt.entries[0],nativeList=await readFile(entry.component_list_path,'utf8');assert.match(nativeList,/second-plate/);assert.doesNotMatch(nativeList,/\| plate \|/);
 const evidence=JSON.parse(await readFile(contract.confirmation_receipt.evidence_ref,'utf8'));assert.deepEqual(evidence.approval.componentIds,['C02']);assert.equal(evidence.approvedMembers[0].parentComponentId,'C02');assert.equal(evidence.parentList,d.historyFile?record.context.listing:null);
});
test('局部修订冻结当前PNG与要求，新增批准独立于旧额度且拒绝代理授权和变化输入',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false,true),p=f.service.current(f.p.id),target=p.pages[0].instances[0];
 const planning=createReferencePlanning(f.service),uploaded=await planning.upload(p.id,{name:'本次选用的风格.png',role:'style',png:fixturePng(true).toString('base64')});
 const style=uploaded.referencePlanning.references.at(-1);
 const proposal=await f.gen.proposeRevision(p.id,{pageId:p.pages[0].id,instanceId:target.id,requirements:'木牌颜色加深，保留结构与布局',maxCalls:1,stopCondition:'合格即停止，最多一次'},{supplementalReferences:[style]});
 assert.equal(proposal.targetSnapshot.versionId,target.versionId);assert.equal(proposal.source.sha256,sha(f.png));assert.equal(proposal.maxCalls,1);
 assert.deepEqual(proposal.references,[proposal.source,style]);
 await assert.rejects(f.gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'agent-validation',evidence:'受控代理'}),/用户/);
 const approval=await f.gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试中的明确用户确认'});
 assert.equal(approval.maxCalls,1);assert.notEqual(approval.id,f.input.context.approvalId);
 const input={requestId:'local-1',text:proposal.requirements,context:{projectId:p.id,pageId:proposal.pageId,instanceId:target.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1}};
 await assert.rejects(f.gen.hooks.prepareRequest({...input,text:'换成别的组件'}),/修订要求/);
 const prepared=await f.gen.hooks.prepareRequest(input);assert.equal(prepared.context.source.sha256,sha(f.png));assert.equal(prepared.context.instance.versionId,target.versionId);
 assert.deepEqual(prepared.context.references,[proposal.source,style]);
 assert.match(prepared.context.row.description,/木牌颜色加深/);assert.deepEqual(prepared.context.ordinaryTexts.map(t=>t.content),['领取']);
 assert.equal(f.service.current(p.id).referencePlanning.approvals.length,1);
});
test('稳定数据目录迁移后可确认原提案和首次提交原批准，冻结新任务时使用迁入的选中版本',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-revision-migration-')));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:50}));
 const options={env:{LOCALAPPDATA:root},platform:'win32',userHome:root,installationRoot:join(root,'installation')};
 const before=await openDataLocation(options),service=new ProjectService(before.root),p=await service.create({name:'原工程局部修订',width:128,height:128});
 const png=fixturePng(true),pageId=p.pages[0].id;
 await service.importPng(p.id,{pageId,name:'选中版本',bytes:png});
 await service.importPng(p.id,{pageId,name:'同摘要的另一版本',bytes:png});
 const [selected,other]=service.current(p.id).pages[0].instances,instanceId=selected.id;
 const selectedFile='assets/'+selected.versionId+'.png',otherFile='assets/'+other.versionId+'.png';
 const uploaded=await createReferencePlanning(service).upload(p.id,{pageId,name:'明确选入的风格.png',role:'style',png:png.toString('base64')});
 const style=uploaded.referencePlanning.references[0];
 const input={pageId,instanceId,requirements:'加厚边框',maxCalls:1,stopCondition:'收到一件即停止'};
 const gen=createComponentGeneration(service),pending=await gen.proposeRevision(p.id,input);
 const proposed=await gen.proposeRevision(p.id,input,{supplementalReferences:[style]});
 const confirm=proposal=>({proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试用户批准'});
 const approval=await gen.approveRevision(p.id,confirm(proposed));
 const mismatched=await gen.proposeRevision(p.id,input),{digest:_,...mismatchedScope}=mismatched;
 mismatchedScope.source.path=join(before.root,p.id,otherFile);
 mismatchedScope.references=[mismatchedScope.source];
 const wrongVersion={...mismatchedScope,digest:sha(JSON.stringify(mismatchedScope))};
 service.current(p.id).componentGeneration.revisionProposals[2]=wrongVersion;await service.save(p.id);
 const target=join(root,'迁入的数据'),plan=await before.inspectMigration({directory:target},service);
 await before.migrate({directory:target,inspectionId:plan.inspectionId,confirmed:true},service);
 const active=await openDataLocation(options);assert.equal(active.root,target);
 await rename(before.root,join(root,'保留原目录'));
 const after=new ProjectService(target);await after.open(p.id);
 const next=createComponentGeneration(after),request={requestId:'first-submit-after-migration',text:proposed.requirements,
  context:{projectId:p.id,pageId,instanceId,componentId:proposed.row.id,approvalId:approval.id,maxCalls:1}};
 await assert.rejects(next.approveRevision(p.id,confirm(pending)),error=>error.status===409);
 await assert.rejects(next.hooks.prepareRequest(request),error=>error.status===409);
 after.resolveDataArtifact=active.resolveArtifact;
 await assert.rejects(next.approveRevision(p.id,confirm(wrongVersion)),/路径与迁移索引不符/);
 const selectedPath=join(target,p.id,selectedFile),otherPath=join(target,p.id,otherFile),stylePath=join(target,p.id,style.file);
 const scoped=createScopedArtifacts({service:after,workflowRuntime:createWorkflowRuntime()});
 const artifacts=async context=>scoped.check({id:p.id,input:{kind:'component-generation',context}});
 const pendingCheck=await artifacts({projectId:p.id,pageId,instanceId,proposalId:pending.id,proposalDigest:pending.digest});
 assert.equal(pendingCheck.checks[0].ready,true,JSON.stringify(pendingCheck.checks[0]));
 assert.deepEqual(pendingCheck.manifest.files.filter(file=>file.source==='project').map(file=>file.path),[selectedPath]);
 const approvedAfterMigration=await next.approveRevision(p.id,confirm(pending));
 assert.deepEqual(approvedAfterMigration.references,pending.references);
 const approvedCheck=await artifacts(request.context);
 assert.equal(approvedCheck.checks[0].ready,true,JSON.stringify(approvedCheck.checks[0]));
 assert.deepEqual(approvedCheck.manifest.files.filter(file=>file.source==='project').map(file=>file.path),[selectedPath,stylePath]);
 assert.deepEqual(await readFile(otherPath),png);
 await writeFile(selectedPath,fixturePng(false));
 await assert.rejects(next.hooks.prepareRequest(request),/摘要/);
 await writeFile(selectedPath,png);
 const {context}=await next.hooks.prepareRequest(request);
 assert.deepEqual(context.source,{...proposed.source,path:selectedPath});
 assert.deepEqual(context.references,[context.source,{...style,path:stylePath}]);
 assert.deepEqual(context.approval,approval);
 const saved=(await new ProjectService(target).open(p.id)).componentGeneration;
 assert.deepEqual(saved.revisionProposals,[pending,proposed,wrongVersion]);
 assert.deepEqual(saved.revisionApprovals[0],approval);
});
test('修订已合格组件时仅将选中版本交给本次制作，原结构参考留在历史',async t=>{
 const f=await generationFixture(t),oldWork=(await f.op('advance',{ready})).work;
 f.png=fixturePng(true);await saveCandidate(f,oldWork);
 await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:oldWork.attempt_id,review_note:note(f)});
 await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 await f.gen.hooks.onRecordChange({...f.record,status:'completed'});
 const p=f.service.current(f.p.id),page=p.pages[0],target=page.instances.find(n=>n.type==='image'),oldTask=structuredClone(p.componentGeneration.tasks[0]);
 const proposal=await f.gen.proposeRevision(p.id,{pageId:page.id,instanceId:target.id,requirements:'只加厚浅金边框',maxCalls:1,stopCondition:'收到首份返回后停止'});
 assert.equal(proposal.source.sha256,sha(f.png));
 assert.deepEqual(proposal.references,[proposal.source]);
 const approval=await f.gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试明确批准选中版本一份'});
 assert.deepEqual(approval.references,[proposal.source]);
 const input={requestId:'revise-selected-version',text:proposal.requirements,context:{projectId:p.id,pageId:page.id,instanceId:target.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1}};
 const record={...input,...await f.gen.hooks.prepareRequest(input),status:'queued'};
 assert.deepEqual(record.context.references,[proposal.source]);
 const scoped=createScopedArtifacts({service:f.service,workflowRuntime:createWorkflowRuntime()});
 const {manifest,checks}=await scoped.check({id:p.id,input:{context:record.context}});
 assert.equal(checks[0].ready,true,JSON.stringify(checks[0].files));
 assert.deepEqual(manifest.files.filter(file=>file.source==='project').map(({path,sha256})=>({path,sha256})),[{path:proposal.source.path,sha256:sha(f.png)}]);
 await f.gen.hooks.onRecordChange(record);
 const op=(operation,args)=>f.gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`selected-${operation}`,operation,arguments:args}});
 const reference=(await op('reference',{box:[0,0,16,16]})).authority;
 assert.equal(reference.source_sha256,sha(f.png));
 const identity={...reference,observation:{status:'observed',location:'受控选中版本完整边界',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取和其他实体':'受控夹具选中版本的主体外观'])),effects_kind:'none'};
 await op('initialize',{identity,fallback:{background:'black',reason:'受控夹具浅色边缘在黑底清晰'}});
 const {work}=await op('advance',{ready});
 assert.equal(work.phase,'direct');
 assert.deepEqual(work.toolArguments.referenced_image_paths,[work.frozen_input.reference_path]);
 assert.equal(work.toolArguments.transparent_background,true);
 assert.equal(sha(await readFile(work.frozen_input.reference_path)),reference.reference_sha256);
 assert.equal((await op('inspect')).authority.result.summary.reserved_calls,1);
 assert.deepEqual(p.componentGeneration.tasks[0],oldTask);
});
test('含继承参考的旧未批准提案须重新准备，原批准和请求按原材料保留',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false,true),p=f.service.current(f.p.id),state=p.componentGeneration;
 const approved=state.revisionApprovals[0],approvedProposal=state.revisionProposals[0],ref=p.referencePlanning.references[0];
 const input={pageId:approvedProposal.pageId,instanceId:approvedProposal.instanceId,requirements:approvedProposal.requirements,maxCalls:1,stopCondition:approvedProposal.stopCondition};
 const pendingProposal=await f.gen.proposeRevision(p.id,input);
 // 模拟升级前保存的提案格式与原批准，旧版本没有记录额外参考的选入方式。
 const legacy=({digest,referenceScope,...proposal})=>{
  const frozen={...proposal,references:[proposal.source,ref]};return {...frozen,digest:sha(JSON.stringify(frozen))};
 };
 const oldApproved=legacy(approvedProposal),oldPending=legacy(pendingProposal),oldApproval={...approved,digest:oldApproved.digest,references:oldApproved.references,draft:{...approved.draft,digest:oldApproved.digest}};
 state.revisionProposals=[oldApproved,oldPending];state.revisionApprovals=[oldApproval];await f.service.save(p.id);
 const service=new ProjectService(f.root);await service.open(p.id);const gen=createComponentGeneration(service);
 const confirm=proposal=>gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户明确确认'});
 const oldRequest=await gen.hooks.prepareRequest(f.input);
 assert.deepEqual(oldRequest.context.references,oldApproved.references);
 await assert.rejects(confirm(oldPending),error=>error.status===409&&/重新准备/.test(error.message));
 assert.deepEqual(await confirm(oldApproved),oldApproval);
 const fresh=await gen.proposeRevision(p.id,input);
 assert.notEqual(fresh.id,oldPending.id);assert.notEqual(fresh.digest,oldPending.digest);
 assert.deepEqual((await confirm(fresh)).references,[fresh.source]);
 const reopened=await new ProjectService(f.root).open(p.id),saved=reopened.componentGeneration;
 assert.deepEqual(saved.revisionProposals.slice(0,2),[oldApproved,oldPending]);
 assert.deepEqual(saved.revisionApprovals[0],oldApproval);
 assert.equal(saved.revisionApprovals.some(a=>a.proposalId===oldPending.id),false);
 assert.deepEqual(saved.tasks,[oldRequest.context]);
});
test('已有清单的剩余额度不能直接授权选中实例的局部重生成',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false),p=await f.service.importPng(f.p.id,{name:'现有实例',bytes:f.png});
 await assert.rejects(f.gen.hooks.prepareRequest({...f.input,context:{...f.input.context,instanceId:p.pages[0].instances[0].id}}),/局部.*新增批准/);
 assert.equal(f.gen.state(p.id).tasks.length,0);
});

test('单实例修订按本次明确批准的调用上限开始，不能以不同额度建立任务',async t=>{
 const f=await generationFixture(t,2,'透明PNG',false,true);
 await assert.rejects(f.gen.hooks.prepareRequest({...f.input,context:{...f.input.context,maxCalls:1}}),/本次.*额度/);
 assert.equal(f.gen.state(f.p.id).tasks.length,0);
 const prepared=await f.gen.hooks.prepareRequest(f.input);
 assert.equal(prepared.context.maxCalls,2);assert.equal(prepared.context.approval.maxCalls,2);
 assert.equal(prepared.context.instance.id,f.input.context.instanceId);
});

test('原skill协调等待期间撤销替换工程对象，派发回执仍登记到当前任务且不可重复领取',async t=>{
 const real=createSkillAdapter();let release,arrive;const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r);
 const f=await generationFixture(t,1,'透明PNG',true,false,{adapter:async request=>{const result=await real(request);if(request.operation==='advance'){arrive();await gate;}return result;}});
 const pending=f.op('advance',{ready});await arrived;await f.service.addText(f.p.id,{content:'等待期间编辑'});await f.service.undo(f.p.id);release();
 const result=await pending;assert.equal(result.dispatchGranted,true);const task=f.gen.state(f.p.id).tasks[0];assert.equal(task.status,'permission_consumed');assert.equal(task.inFlight,true);assert.equal(task.attempt.attempt_id,result.work.attempt_id);assert.equal(task.events.at(-1).application.dispatchGranted,true);
 await assert.rejects(f.op('advance',{ready:{...ready,executor:'no-second'}}),/禁止重发/);
});

test('组件合格交付写原图期间撤销，首次绑定与局部候选均登记到当前工程和任务',async t=>{
 for(const targeted of [false,true]){
  const real=createSkillAdapter();let deliveryReturned=false,triggered=false;
  const f=await generationFixture(t,1,'透明PNG',true,targeted,{adapter:async request=>{const result=await real(request);if(request.operation==='delivery')deliveryReturned=true;return result;}});
  const work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
  if(!targeted)await f.service.importPng(f.p.id,{name:'保留原图',bytes:f.png});
  const existing=f.service.current(f.p.id).pages[0].instances.at(-1);await f.service.transform(f.p.id,existing.id,{x:80});
  const directory=f.service.directory.bind(f.service);f.service.directory=id=>{if(deliveryReturned&&!triggered){triggered=true;f.service.undo(id);}return directory(id);};
  const result=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),current=f.service.current(f.p.id),task=f.gen.state(f.p.id).tasks[0];
  assert.equal(triggered,true);assert.equal(current.pages[0].instances.find(i=>i.id===existing.id).x,0);assert.deepEqual(result.project,current);
  if(targeted){assert.equal(result.status,'candidate');assert.equal(current.versions.length,3);assert.equal(current.instanceEditing.candidates.length,1);assert.equal(task.candidateId,result.candidateId);assert.equal(current.pages[0].instances.length,2);}
  else{assert.equal(result.status,'applied');assert.equal(current.versions.length,2);assert.equal(current.pages[0].instances.length,2);assert.equal(task.binding.versionId,result.binding.versionId);}
  assert.deepEqual(await f.service.asset(f.p.id,targeted?result.candidate.versionId:result.binding.versionId),f.png);
  const reopened=await new ProjectService(f.root).open(f.p.id);assert.equal(reopened.versions.length,current.versions.length);assert.equal(reopened.componentGeneration.tasks[0].status,task.status);
 }
});

test('重开原任务核对保留未知许可和原预算，不重复派发',async t=>{
 const f=await generationFixture(t,1),work=(await f.op('advance',{ready})).work;
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service);
 const summary=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.equal(summary.dispatchGranted,false);assert.equal(summary.task.attempt.attempt_id,work.attempt_id);assert.equal(summary.remainingCalls,0);assert.equal(summary.nextAction,'verify_original_call');
 assert.equal(summary.task.inFlight,true);assert.equal(summary.task.maxCalls,1);
 const again=await gen.recover(f.p.id,{requestId:f.record.requestId});assert.equal(again.task.events.length,summary.task.events.length);
});

test('原预留已发生但外层回执丢失时，只读核对原证据且永不补发旧许可',async t=>{
 const real=createSkillAdapter();let lose=true;
 const f=await generationFixture(t,1,'透明PNG',true,false,{adapter:async request=>{const result=await real(request);if(request.operation==='advance'&&lose){lose=false;throw new Error('受控原预留事务完成后断线');}return result;}});
 await assert.rejects(f.op('advance',{ready}),/断线/);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service);
 const result=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.deepEqual(result.issues,[]);assert.equal(result.dispatchGranted,false);assert.equal(result.task.inFlight,true);assert.equal(result.remainingCalls,0);assert.equal(result.task.events.at(-1).application.dispatchGranted,false);
 const original=result.task.events.at(-1).input,replay=await gen.hooks.progressRequest(f.record,{result:original});assert.equal(replay.dispatchGranted,false);assert.equal(replay.work.attempt_id,result.task.attempt.attempt_id);
 await assert.rejects(gen.hooks.progressRequest(f.record,{result:{taskId:result.task.id,operationId:'resend',operation:'advance',arguments:{ready}}}),/禁止重发/);
});

test('初始化原事务成功但工程未记完成时恢复原契约，随后只继续原安全动作',async t=>{
 const real=createSkillAdapter();let lose=true;
 const f=await generationFixture(t,1,'透明PNG',false,false,{adapter:async request=>{const result=await real(request);if(request.operation==='initialize'&&lose){lose=false;throw new Error('受控初始化后断线');}return result;}});
 const record={...f.input,...await f.gen.hooks.prepareRequest(f.input),status:'queued'};await f.gen.hooks.onRecordChange(record);
 const result=operation=>f.gen.hooks.progressRequest(record,{result:operation}),ref=await result({taskId:record.context.id,operationId:'ref',operation:'reference',arguments:{box:[0,0,160,96]}});
 const identity={...ref.authority,observation:{status:'observed',location:'受控恢复初始化源图区域',reference_sha256:ref.authority.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取及周围其他图形':'受控完整组件结构外观事实'])),effects_kind:'none'};
 const input={taskId:record.context.id,operationId:'init',operation:'initialize',arguments:{identity,fallback:{background:'black',reason:'受控浅色边缘使用黑底'}}};await assert.rejects(result(input),/断线/);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),recovered=await gen.recover(f.p.id,{requestId:record.requestId});
 assert.equal(recovered.task.initialized,true);assert.equal(recovered.task.status,'prepared');assert.equal(recovered.remainingCalls,1);assert.deepEqual(recovered.issues,[]);
 const replay=await gen.hooks.progressRequest(record,{result:input});assert.equal(replay.dispatchGranted,false);assert.equal(replay.replayed,true);
});

test('最后一次原返回已保存但外层中断，重启后余额零仍可实际审核交付且只绑定一次',async t=>{
 const real=createSkillAdapter();let lose=true;
 const f=await generationFixture(t,1,'透明PNG',true,false,{adapter:async request=>{const result=await real(request);if(request.operation==='accept-return'&&lose){lose=false;throw new Error('受控保存成功后断线');}return result;}}),work=(await f.op('advance',{ready})).work;
 await assert.rejects(saveCandidate(f,work),/断线/);
 const preserved=await readFile(work.rawResultPath),mtime=(await stat(work.rawResultPath)).mtimeMs;
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),recovered=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.deepEqual(recovered.issues,[]);assert.equal(recovered.remainingCalls,0);assert.equal(recovered.nextAction,'review_candidate');assert.equal(recovered.task.inFlight,false);
 assert.deepEqual(await gen.candidateImage(f.p.id,recovered.task.id),f.png);
 const reviewed=await gen.hooks.progressRequest(f.record,{result:{taskId:recovered.task.id,operationId:'review-after-reopen',operation:'commit-reviewed',arguments:{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:note(f)}}});assert.equal(reviewed.status,'delivered');assert.equal(reviewed.dispatchGranted,false);
 const completed=await gen.hooks.completeRequest(f.record,{result:{taskId:recovered.task.id}}),again=await gen.hooks.completeRequest(f.record,{result:{taskId:recovered.task.id}});
 assert.equal(completed.binding.versionId,again.binding.versionId);assert.equal(again.project.versions.length,1);assert.deepEqual(await readFile(work.rawResultPath),preserved);assert.equal((await stat(work.rawResultPath)).mtimeMs,mtime);
});

test('原交付版本已持久化而任务绑定投影缺失时复用原版本与实例',async t=>{
 const f=await generationFixture(t),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);await f.op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:note(f)});
 const first=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}}),project=f.service.current(f.p.id);delete project.componentGeneration.tasks[0].binding;await f.service.save(f.p.id);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),result=await gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 assert.equal(result.binding.versionId,first.binding.versionId);assert.equal(result.project.versions.length,1);assert.equal(result.project.pages[0].instances.length,1);
});

test('重启只打开另一工程，原工程未知在途仍阻止同系列新增派发',async t=>{
 const f=await generationFixture(t),work=(await f.op('advance',{ready})).work;
 const other=await generationFixture(t,1,'透明PNG',true,false,{root:f.root});
 const service=new ProjectService(f.root);await service.open(other.p.id);const gen=createComponentGeneration(service);
 const waiting=await gen.hooks.progressRequest(other.record,{result:{taskId:other.record.context.id,operationId:'new-after-restart',operation:'advance',arguments:{ready:{...ready,executor:'other-project'}}}});
 assert.equal(waiting.dispatchGranted,false);assert.equal(waiting.requestStatus,'queued');assert.match(waiting.queueReason,/同系列/);
 assert.equal(service.projects.has(f.p.id),false);const own=await gen.recover(other.p.id,{requestId:other.record.requestId});assert.equal(own.remainingCalls,1);
 const original=JSON.parse(await readFile(join(f.root,f.p.id,'project.json'),'utf8'));assert.equal(original.componentGeneration.tasks[0].attempt.attempt_id,work.attempt_id);
});

test('单件冻结素材缺失只阻塞受影响任务，其他原候选仍可恢复且零调用补充交付保持原失败',async t=>{
 const f=await failedReuseFixture(t),proposal=await f.gen.proposeReuse(f.p.id,f.reuseInput);await f.gen.approveReuse(f.p.id,{revisionId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户明确批准零调用范围'});
 const delivered=await f.gen.reviewReuse(f.p.id,{revisionId:proposal.id,taskId:proposal.input.taskId,attemptId:proposal.input.attemptId,candidateSha256:proposal.input.candidateSha256,review:f.reuseReview});
 const p=f.service.current(f.p.id),original=structuredClone(p.componentGeneration.tasks[0]),broken=structuredClone(original);broken.id='broken-task';broken.requestId='broken-request';broken.references[0].path=join(f.root,'missing-source.png');delete broken.binding;p.componentGeneration.tasks.push(broken,null);await f.service.save(f.p.id);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),result=await gen.recoverAll(f.p.id);
 assert.equal(result.tasks.length,3);assert.ok(result.tasks[2].issues.length>0);assert.deepEqual(result.tasks[0].issues,[]);assert.ok(result.tasks[1].issues.length>0);assert.equal(result.tasks[0].task.requestStatus,'failed');assert.equal(result.tasks[0].task.status,original.status);assert.equal(result.tasks[0].task.supplementalDeliveries.length,1);assert.equal(result.tasks[0].remainingCalls,0);
 assert.deepEqual(await service.asset(f.p.id,delivered.binding.versionId),f.png);assert.equal(service.current(f.p.id).versions.length,1);
});

test('旧调用超时回补后的晚到只保全原返回，不覆盖新attempt、候选或重发',async t=>{
 const f=await generationFixture(t,3),old=(await f.op('advance',{ready})).work;
 await f.op('timeout',{phase:old.phase,attempt_id:old.attempt_id,tool_wait_seconds:300,tool_evidence:'受控完整工具连续等待事件'});await f.op('requeue-timeout');
 const current=(await f.op('advance',{ready:{...ready,executor:'new-executor'}})).work;await saveCandidate(f,current);const candidate=structuredClone(f.gen.state(f.p.id).tasks[0].candidate);
 const latePng=fixturePng(true),raw={image_url:`data:image/png;base64,${latePng.toString('base64')}`};await writeFile(old.rawResultPath,JSON.stringify(raw));
 const args={component_id:'C01',phase:old.phase,attempt_id:old.attempt_id,result_json_path:old.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(latePng),forwarded:true};
 const late=await f.op('accept-return',args);assert.equal(late.status,'late_return_pending_reconcile');assert.equal(late.dispatchGranted,false);
 const task=f.gen.state(f.p.id).tasks[0];assert.equal(task.attempt.attempt_id,current.attempt_id);assert.deepEqual(task.candidate,candidate);assert.equal(task.lateReturns[0].attemptId,old.attempt_id);assert.equal(task.maxCalls,3);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),summary=await gen.recover(f.p.id,{requestId:f.record.requestId});assert.equal(summary.remainingCalls,1);assert.equal(summary.task.lateReturns.length,1);assert.deepEqual(await gen.candidateImage(f.p.id,summary.task.id),f.png);
});

test('原阶段已保存而历史工程投影仍显示未知时，由原候选收据恢复审核位置',async t=>{
 const f=await generationFixture(t),work=(await f.op('advance',{ready})).work,unknown=structuredClone(f.gen.state(f.p.id).tasks[0]);await saveCandidate(f,work);
 // 模拟旧版本没有操作前索引，原skill成功后工程仍停在上一持久位置。
 delete unknown.operations;f.service.current(f.p.id).componentGeneration.tasks[0]=unknown;await f.service.save(f.p.id);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),result=await gen.recover(f.p.id,{requestId:f.record.requestId});
 assert.equal(result.task.inFlight,false);assert.equal(result.nextAction,'review_candidate');assert.equal(result.remainingCalls,0);assert.deepEqual(await gen.candidateImage(f.p.id,result.task.id),f.png);
});

test('原实际审核交付事务已成功但回执丢失，重启后从原审核证据完成同一交付',async t=>{
 const real=createSkillAdapter();let lose=true;
 const f=await generationFixture(t,1,'透明PNG',true,false,{adapter:async request=>{const result=await real(request);if(request.operation==='commit-reviewed'&&lose){lose=false;throw new Error('受控审核完成后断线');}return result;}}),work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);
 await assert.rejects(f.op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:note(f)}),/断线/);
 const service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),recovered=await gen.recover(f.p.id,{requestId:f.record.requestId});assert.deepEqual(recovered.issues,[]);assert.equal(recovered.nextAction,'complete_delivery');assert.equal(recovered.remainingCalls,0);assert.equal(recovered.dispatchGranted,false);
 const done=await gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});assert.equal(done.status,'applied');assert.equal(done.project.versions.length,1);assert.deepEqual(await service.asset(f.p.id,done.binding.versionId),f.png);
});

test('组件原请求跨服务重启以原凭据回写，完整请求可读且同标识重提不再次排队',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false),envelopes=[];
 const start=async(service)=>startTestServer(()=>createEditorServer({root:f.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控恢复队列',async submit(e){envelopes.push(e);return {reasonCode:'busy',id:'original-receipt'};}}}}));
 const first=await start(f.service),binding=await(await fetch(first.origin+'/api/component-codex/binding')).json(),input={...f.input,targetThreadId:binding.targetThreadId};
 let response=await fetch(first.origin+'/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:JSON.stringify(input)});assert.equal(response.status,202);const original=await response.json();
 await new Promise(r=>setTimeout(r,20));assert.equal(envelopes.length,1);const callback=envelopes[0].callback;first.server.closeAllConnections();await new Promise(r=>first.server.close(r));
 const service=new ProjectService(f.root),second=await start(service);t.after(()=>new Promise(r=>{second.server.closeAllConnections();second.server.close(r);}));const nextBinding=await(await fetch(second.origin+'/api/component-codex/binding')).json();
 const post=token=>fetch(second.origin+new URL(callback.url).pathname,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({requestId:input.requestId,targetThreadId:binding.targetThreadId,status:'unknown',error:'受控原调用待核实'})});
 assert.equal((await post('wrong')).status,403);response=await post(callback.token);assert.equal(response.status,200);const restored=await response.json();assert.equal(restored.context.id,original.context.id);assert.equal(restored.receipt.id,'original-receipt');
 response=await fetch(second.origin+'/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':nextBinding.sessionToken},body:JSON.stringify(input)});assert.equal(response.status,200);assert.equal(envelopes.length,1);const same=await response.json();assert.equal(same.status,'unknown');
 const project=service.current(f.p.id);assert.equal(JSON.stringify(project).includes(callback.token),false);assert.equal(JSON.stringify(same).includes(callback.token),false);
 const summary=await createComponentGeneration(service).recover(f.p.id,{requestId:input.requestId});assert.equal(summary.authentication,'original_callback');assert.equal(summary.dispatchGranted,false);
});

test('重启后未打开原超时工程，连续两次基础设施超时保护仍约束其他工程',async t=>{
 const f=await generationFixture(t,3),first=(await f.op('advance',{ready})).work;
 await f.op('timeout',{phase:first.phase,attempt_id:first.attempt_id,tool_wait_seconds:300,tool_evidence:'受控第一次完整连续等待证据'});await f.op('requeue-timeout');const second=(await f.op('advance',{ready:{...ready,executor:'second-timeout'}})).work;
 await f.op('timeout',{phase:second.phase,attempt_id:second.attempt_id,tool_wait_seconds:300,tool_evidence:'受控第二次完整连续等待证据'});
 const other=await generationFixture(t,1,'透明PNG',true,false,{root:f.root}),service=new ProjectService(f.root);await service.open(other.p.id);const gen=createComponentGeneration(service);
 await assert.rejects(gen.hooks.progressRequest(other.record,{result:{taskId:other.record.context.id,operationId:'after-two-timeouts',operation:'advance',arguments:{ready:{...ready,executor:'forbidden'}}}}),/连续两次基础设施超时/);assert.equal(service.projects.has(f.p.id),false);
});

test('终态同一原返回保全不会改变失败事实或已有零调用复核依据',async t=>{
 const f=await failedReuseFixture(t),task=f.gen.state(f.p.id).tasks[0],accepted=task.events.findLast(e=>e.input.operation==='accept-return');
 const result=await f.gen.hooks.terminalProgressRequest(f.record,{result:{...accepted.input,operationId:'terminal-preserve'}});assert.equal(result.dispatchGranted,false);assert.equal(task.requestStatus,'failed');
 const proposal=await f.gen.proposeReuse(f.p.id,f.reuseInput);assert.equal(proposal.input.attemptId,task.attempt.attempt_id);assert.equal(proposal.input.candidateSha256,sha(f.png));assert.deepEqual(await f.gen.candidateImage(f.p.id,task.id),f.png);
});

test('暂停只停止新增调用，原返回仍可保存审核；明确续作不增加预留',async t=>{
 const f=await generationFixture(t),work=(await f.op('advance',{ready})).work,paused=await f.op('pause');assert.equal(paused.status,'paused');
 const saved=await saveCandidate(f,work);assert.equal(saved.status,'saved_pending_review');
 const summary=await f.gen.recover(f.p.id,{requestId:f.record.requestId});assert.equal(summary.task.paused,true);assert.equal(summary.remainingCalls,0);assert.equal(summary.task.inFlight,false);
 const resumed=await f.op('resume',{executor_ended:true,evidence:'受控原执行者已结束并核对同一已保存原返回'});assert.equal(resumed.dispatchGranted,false);assert.equal(f.gen.state(f.p.id).tasks[0].paused,false);
});

test('新任务在原契约建立前重启，冻结批准与全部未派发余额可恢复',async t=>{
 const f=await generationFixture(t,2,'透明PNG',false),prepared=await f.gen.hooks.prepareRequest(f.input),service=new ProjectService(f.root);await service.open(f.p.id);const gen=createComponentGeneration(service),recovered=await gen.recover(f.p.id,{requestId:f.input.requestId});
 assert.equal(recovered.remainingCalls,2);assert.deepEqual(recovered.issues,[]);assert.equal(recovered.dispatchGranted,false);assert.equal(recovered.task.id,prepared.context.id);assert.equal(recovered.task.approval.id,f.input.context.approvalId);assert.equal(recovered.task.initialized,undefined);
});

import {createQueueTransport} from '../../src/bridge/queue-transport.js';
import {startTestServer} from '../../test-support/test-server.js';
test('面板按原余额接续经实际队列脚本取得原skill唯一许可，未知原调用再次继续被拒绝',async t=>{
 const f=await generationFixture(t),script=join(f.root,'controlled-production-queue.mjs'),log=join(f.root,'production-log.json');
 await writeFile(script,`import {writeFile} from 'node:fs/promises';
 const args=process.argv.slice(2),message=args[args.indexOf('--message')+1],e=JSON.parse(message.split('LAYERSCENE_REQUEST_JSON\\n')[1]);
 if(e.context.kind!=='component-generation-continue'||e.context.originalRequestId!=='generate')throw new Error('wrong continuation');
 if(!message.includes('dispatchGranted')||!message.includes('唯一'))throw new Error('missing gate');
 const post=async event=>{const r=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.context.originalRequestId,targetThreadId:e.targetThreadId,...event})});const value=await r.json();if(r.status!==200)throw new Error(JSON.stringify(value));return value;};
 const operation={taskId:e.context.taskId,operationId:'controlled-continue-advance',operation:'advance',arguments:{ready:{executor:'controlled-script-executor',storage_verified:true}}};
 const first=await post({status:'running',result:operation}),replay=await post({status:'running',result:operation});
 await post({status:'unknown',error:'受控许可已领取，实际工具结果待核实；不重发'});
 await writeFile(process.argv[2],JSON.stringify({deliveryId:e.requestId,kind:e.context.kind,firstGrant:first.application.dispatchGranted,replayGrant:replay.application.dispatchGranted,attemptId:first.application.work.attempt_id,replayAttemptId:replay.application.work.attempt_id}));
 process.stdout.write('controlled continuation accepted');`);
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:createQueueTransport({executable:process.execPath,prefixArgs:[script,log],commandTimeoutMs:20000})}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],page=await openTaskCenterPage({origin,token,projectId:f.p.id}),id=f.record.requestId;t.after(()=>page.dispose());await page.click(`task-recovery-check-${id}`);
 assert.equal(page.project.componentGeneration.tasks[0].recovery.canContinue,true);assert.match(page.elements.get(`task-recovery-continue-${id}`).textContent,/原剩余 1 次/);
 page.elements.get(`task-recovery-evidence-${id}`).value='核对原批准和原契约prepared，未领取任何调用，明确使用原剩余一次';await page.click(`task-recovery-continue-${id}`);
 const output=JSON.parse(await readFile(log,'utf8'));assert.equal(output.firstGrant,true);assert.equal(output.replayGrant,false);assert.equal(output.attemptId,output.replayAttemptId);assert.equal(output.kind,'component-generation-continue');
 const summary=await createComponentGeneration(f.service).recover(f.p.id,{requestId:'generate'});assert.equal(summary.canContinue,false);assert.equal(summary.remainingCalls,0);assert.equal(summary.task.inFlight,true);assert.equal(summary.task.attempt.attempt_id,output.attemptId);
 const blocked=await fetch(`${origin}/api/projects/${f.p.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({requestId:'generate',targetThreadId:f.record.targetThreadId,evidence:'重复核对旧调用'})});assert.equal(blocked.status,409);
 assert.deepEqual(JSON.parse(await readFile(log,'utf8')),output);await page.click('task-recovery-back');assert.equal(page.page.$('#workflow-panel').hidden,true);
});

test('原失败及零调用补充交付经恢复信封后的running和completed仍保留原失败与单份成果',async t=>{
 const f=await failedReuseFixture(t),proposal=await f.gen.proposeReuse(f.p.id,f.reuseInput);await f.gen.approveReuse(f.p.id,{revisionId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户明确批准零调用新范围'});await f.gen.reviewReuse(f.p.id,{revisionId:proposal.id,taskId:proposal.input.taskId,attemptId:proposal.input.attemptId,candidateSha256:proposal.input.candidateSha256,review:f.reuseReview});
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]),envelopes=[];const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 let response=await fetch(`${origin}/api/projects/${f.p.id}/recover-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({requestId:f.record.requestId,targetThreadId:f.record.targetThreadId,evidence:'核对原失败和独立零调用补充交付，原调用不重发'})});assert.equal(response.status,200);assert.equal(envelopes.length,1);const envelope=envelopes[0];
 const post=event=>fetch(envelope.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${envelope.callback.token}`},body:JSON.stringify({requestId:f.record.requestId,targetThreadId:f.record.targetThreadId,...event})});
 response=await post({status:'running',result:{taskId:before.id,operationId:'terminal-inspect',operation:'inspect',arguments:{}}});assert.equal(response.status,200);assert.equal((await response.json()).status,'failed');
 response=await post({status:'completed',response:'受控冲突完成不能改原失败',source:{host:'controlled',interface:'test callback',responseId:'conflict'},result:{taskId:before.id}});assert.equal(response.status,409);
 const accepted=before.events.findLast(e=>e.input.operation==='accept-return');response=await post({status:'running',result:{...accepted.input,operationId:'preserve-after-supplement'}});assert.equal(response.status,200);assert.equal((await response.json()).status,'failed');
 const current=f.service.current(f.p.id),task=current.componentGeneration.tasks[0];assert.equal(task.requestStatus,'failed');assert.equal(task.status,before.status);assert.equal(task.supplementalDeliveries.length,1);assert.equal(current.versions.length,1);assert.equal(task.maxCalls,1);assert.equal(envelopes.length,1);
});

test('原solid交付后的再次中断可经新权威检查点显式续alpha，刷新与续租不新建投递',async t=>{
 const f=await generationFixture(t,3),direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);await f.op('reject-reviewed',{component_id:'C01',phase:direct.phase,attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控直接透明结构不合格',review:{content_status:'fail',details:'受控直接候选缺少完整结构，允许原路线回退'}});
 f.png=fixturePng();const config=join(f.root,'episode-config.json'),log=join(f.root,'episode-log.jsonl'),script=join(f.root,'episode-peer.mjs');await writeFile(config,JSON.stringify({png:f.png.toString('base64'),review:note(f,null,'solid')}));
 await writeFile(script,`import {readFile,writeFile,appendFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
 const args=process.argv.slice(2),message=args[args.indexOf('--message')+1],e=JSON.parse(message.split('LAYERSCENE_REQUEST_JSON\\n')[1]),config=JSON.parse(await readFile(process.argv[2],'utf8')),sha=x=>createHash('sha256').update(x).digest('hex');
 if(e.context.kind!=='component-generation-continue')throw new Error('wrong production kind');
 const post=async event=>{const r=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.context.originalRequestId,targetThreadId:e.targetThreadId,...event})});const value=await r.json();if(r.status!==200)throw new Error(JSON.stringify(value));return value;};
 const prefix='episode-'+e.context.checkpoint.slice(0,12),op=async(operation,arguments_)=>{const r=await post({status:'running',result:{taskId:e.context.taskId,operationId:prefix+'-'+operation,operation,arguments:arguments_}});return r.application;};
 const dispatch=await op('advance',{ready:{executor:prefix,storage_verified:true,fork_turns:'none',fresh:true}}),work=dispatch.work;
 if(!dispatch.dispatchGranted)throw new Error('expected direct unique grant');
 const replay=await op('advance',{ready:{executor:prefix,storage_verified:true,fork_turns:'none',fresh:true}});if(replay.dispatchGranted)throw new Error('duplicate grant');
 if(work.phase==='solid'){const raw={image_url:'data:image/png;base64,'+config.png};await writeFile(work.rawResultPath,JSON.stringify(raw));await op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(Buffer.from(config.png,'base64')),forwarded:true});await op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:config.review});}
 else if(work.phase==='alpha')await post({status:'unknown',error:'受控alpha许可已领取，真实工具结果待核实，禁止重发'});else throw new Error('unexpected phase');
 await appendFile(process.argv[3],JSON.stringify({checkpoint:e.context.checkpoint,deliveryId:e.requestId,phase:work.phase,attemptId:work.attempt_id,firstGrant:dispatch.dispatchGranted,replayGrant:replay.dispatchGranted,referenceSha256:work.frozen_input.reference_sha256})+'\\n');process.stdout.write('controlled episode accepted');`);
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:createQueueTransport({executable:process.execPath,prefixArgs:[script,config,log],commandTimeoutMs:20000})}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],page=await openTaskCenterPage({origin,token,projectId:f.p.id}),id=f.record.requestId;t.after(()=>page.dispose());await page.click(`task-recovery-check-${id}`);
 const initial=page.project.componentGeneration.tasks[0].recovery;assert.equal(initial.canContinue,true,JSON.stringify({initial,status:page.project.componentGeneration.tasks[0].status,ref:page.project.componentGeneration.tasks[0].events.find(e=>e.input.operation==='reference')?.application.authority,root:page.project.componentGeneration.tasks[0].taskDirectory,native:(await f.op('inspect')).authority.status?.next_action}));page.elements.get(`task-recovery-evidence-${id}`).value='原direct已实际内容失败，明确原预算接续solid';await page.click(`task-recovery-continue-${id}`);
 await page.click(`task-recovery-check-${id}`);let state=page.project.componentGeneration.tasks[0].recovery;assert.equal(state.canContinue,true);assert.notEqual(state.checkpoint,initial.checkpoint);const solidCheckpoint=state.checkpoint;
 await f.op('resume',{executor_ended:true,evidence:'受控solid执行者已结束，原交付核对后仅续租原锁'});await page.click(`task-recovery-check-${id}`);assert.equal(page.project.componentGeneration.tasks[0].recovery.checkpoint,solidCheckpoint);await page.click(`task-recovery-check-${id}`);assert.equal(page.project.componentGeneration.tasks[0].recovery.checkpoint,solidCheckpoint);
 page.elements.get(`task-recovery-evidence-${id}`).value='核对solid实际审核已完成，明确在原剩余一次内接续新alpha阶段';await page.click(`task-recovery-continue-${id}`);
 const entries=(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse);assert.deepEqual(entries.map(e=>e.phase),['solid','alpha']);assert.ok(entries.every(e=>e.firstGrant&&!e.replayGrant));assert.equal(entries[1].referenceSha256,sha(f.png));assert.notEqual(entries[0].deliveryId,entries[1].deliveryId);
 const summary=await createComponentGeneration(f.service).recover(f.p.id,{requestId:f.record.requestId});assert.equal(summary.remainingCalls,0);assert.equal(summary.canContinue,false);assert.equal(summary.task.inFlight,true);assert.equal(Object.keys(summary.task.request.productionDeliveries).length,2);
 const blocked=await fetch(`${origin}/api/projects/${f.p.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({requestId:f.record.requestId,targetThreadId:f.record.targetThreadId,evidence:'未知alpha仍只核对原调用'})});assert.equal(blocked.status,409);assert.equal((await readFile(log,'utf8')).trim().split('\n').length,2);
});

test('审核失败后的原路线修正保留可追溯依据及冻结历史，面板显示已用额度和修正目标',async t=>{
 const f=await generationFixture(t,3),direct=(await f.op('advance',{ready})).work;await saveCandidate(f,direct);
 const defect='受控候选中段边框缺失，应按原局部补齐中段边框';
 const args={component_id:'C01',phase:'direct',attempt_id:direct.attempt_id,candidate_sha256:sha(f.png),reason:'受控中段边框缺失',review:{content_status:'fail',details:defect}};
 const rejected=await f.op('reject-reviewed',args);assert.equal(rejected.status,'rejected_content');
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]),frozen=await readFile(direct.input_record_path);
 const dispatched=await f.op('advance',{ready:{...ready,executor:'controlled-repair'}}),solid=dispatched.work;
 assert.equal(solid.phase,'solid');assert.match(solid.toolArguments.prompt,new RegExp(defect));
 assert.deepEqual(solid.correction,{targetPhase:'solid',sources:[{operationId:before.events.at(-1).operationId,phase:'direct',attemptId:direct.attempt_id,candidateSha256:sha(f.png),reason:args.reason,review:args.review}]});
 assert.deepEqual(await readFile(direct.input_record_path),frozen);assert.deepEqual(f.gen.state(f.p.id).tasks[0].events.slice(0,before.events.length),before.events);
 const server=createEditorServer({root:f.root,service:f.service});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))});
 assert.match(page.elements.get('generation-status').textContent,/已用额度 2.*3/);
 assert.match(page.elements.get('generation-status').textContent,/修正依据：受控中段边框缺失/);
 await page.click('generation-back');assert.equal(page.back,true);
});

test('连续两次内容失败停止派发并保留原剩余额度，重开后明确针对性检查入口',async t=>{
 const f=await generationFixture(t,3),first=(await f.op('advance',{ready})).work;await saveCandidate(f,first);
 const reject=work=>f.op('reject-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控边框结构不完整',review:{content_status:'fail',details:`受控${work.phase}候选右侧边框缺失，未达到原完整边界要求`}});
 await reject(first);const second=(await f.op('advance',{ready:{...ready,executor:'controlled-second'}})).work;f.png=fixturePng();await saveCandidate(f,second);await reject(second);
 const stopped=await f.op('advance',{ready:{...ready,executor:'must-not-dispatch'}});
 assert.equal(stopped.dispatchGranted,false);assert.equal(stopped.work,undefined);assert.equal(stopped.status,'needs_targeted_review');assert.equal(stopped.authority.result.boundary,'retry_review');assert.equal(stopped.authority.result.summary.reserved_calls,2);
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]);await f.service.save(f.p.id);await f.service.open(f.p.id);
 const recovered=await createComponentGeneration(f.service).recover(f.p.id,{requestId:'generate'});
 assert.deepEqual(recovered.issues,[]);assert.equal(recovered.remainingCalls,1);assert.equal(recovered.canContinue,false);assert.equal(recovered.nextAction,'review_repeated_failures');assert.equal(recovered.task.status,'needs_targeted_review');
 assert.deepEqual(recovered.task.events,before.events);assert.equal(f.service.current(f.p.id).versions.length,0);
 const server=createEditorServer({root:f.root,service:f.service});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))});assert.match(page.elements.get('generation-status').textContent,/连续内容失败.*针对性检查/);assert.match(page.elements.get('generation-status').textContent,/已用额度 2.*3/);assert.match(page.elements.get('generation-status').textContent,/源图.*参考.*修正依据/);
 await page.click('generation-back');assert.equal(page.back,true);
});

test('未知调用上的驳回被原工作流拒绝，面板不把未经登记的输入显示为质量失败',async t=>{
 const f=await generationFixture(t,2),work=(await f.op('advance',{ready})).work;
 const invalid=await f.op('reject-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,candidate_sha256:'0'.repeat(64),reason:'未经观察的假缺陷',review:{content_status:'fail',details:'尚无候选，不得作为实际观察'}});
 assert.ok(invalid.authority.error);const task=f.gen.state(f.p.id).tasks[0];assert.equal(task.inFlight,true);assert.equal(task.attempt.attempt_id,work.attempt_id);assert.equal(task.attempt.correction,undefined);
 await assert.rejects(f.op('advance',{ready:{...ready,executor:'no-retry'}}),/禁止重发/);assert.equal(f.service.current(f.p.id).versions.length,0);
 const server=createEditorServer({root:f.root,service:f.service});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))});assert.doesNotMatch(page.elements.get('generation-status').textContent,/未经观察的假缺陷|修正依据/);assert.match(page.elements.get('generation-status').textContent,/核对原调用|待核实/);
 await page.click('generation-back');assert.equal(page.back,true);
});

test('单次背景合格后达到预算上限仍完成收尾和画布绑定，后续推进保留合格成果且不再派发',async t=>{
 const f=await generationFixture(t,1,'单图'),work=(await f.op('advance',{ready})).work;
 assert.equal(work.phase,'single');assert.equal(work.toolArguments.transparent_background,false);await saveCandidate(f,work);
 const review=note(f);review.output.mode='单图';
 const committed=await f.op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:review});assert.equal(committed.status,'delivered');
 const closeout=await f.op('advance');assert.equal(closeout.authority.result.summary.reserved_calls,1);assert.equal(closeout.authority.result.summary.budget_exhausted,true);assert.equal(closeout.authority.result.summary.all_components_delivered,true);assert.equal(closeout.authority.result.summary.can_finish,true);
 assert.equal(closeout.dispatchGranted,false);assert.equal(closeout.work,undefined);assert.equal(closeout.status,'delivered');
 const completed=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});assert.equal(completed.status,'applied');assert.equal(completed.project.versions.length,1);
 const binding=completed.binding,instance=completed.project.pages[0].instances.find(i=>i.id===binding.instanceId);assert.equal(instance.versionId,binding.versionId);assert.deepEqual(await f.service.asset(f.p.id,binding.versionId),f.png);
 const again=await f.op('advance',{ready:{...ready,executor:'must-not-generate'}});assert.equal(again.dispatchGranted,false);assert.equal(again.work,undefined);assert.equal(again.status,'applied');assert.equal(again.authority.result.summary.reserved_calls,1);
 await f.service.save(f.p.id);await f.service.open(f.p.id);const recovered=await createComponentGeneration(f.service).recover(f.p.id,{requestId:'generate'});assert.equal(recovered.task.status,'applied');assert.deepEqual(recovered.task.binding,binding);assert.equal(recovered.remainingCalls,0);assert.equal(recovered.canContinue,false);assert.equal(recovered.nextAction,'return_to_canvas');assert.equal(f.service.current(f.p.id).versions.length,1);
});

test('合格背景只读查看用实际已用次数校正余额展示，保留原核对记录',async t=>{
 const f=await generationFixture(t,1,'单图');const initial=await f.gen.recover(f.p.id,{requestId:'generate'});assert.equal(initial.remainingCalls,1);
 const work=(await f.op('advance',{ready})).work;await saveCandidate(f,work);const review=note(f);review.output.mode='单图';await f.op('commit-reviewed',{component_id:'C01',phase:'single',attempt_id:work.attempt_id,review_note:review});await f.op('advance');const completed=await f.gen.hooks.completeRequest(f.record,{result:{taskId:f.record.context.id}});
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]);assert.equal(before.recovery.remainingCalls,1);assert.equal(before.status,'applied');
 const server=createEditorServer({root:f.root,service:f.service});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],visible=[];
 const page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id)),onStatus:text=>visible.push(text)}),summaries=visible.filter(text=>text.includes('合格版本已在画布使用'));
 assert.ok(summaries.length>=2,'首次展示和异步核对后均有合格成果反馈');for(const text of summaries){assert.match(text,/已用额度 1\/1 次/);assert.match(text,/实际剩余额度 0 次/);assert.doesNotMatch(text,/实际剩余额度 1 次|当前缺件|未交付/);}
 const task=page.project.componentGeneration.tasks[0];assert.equal(task.recovery.remainingCalls,1);assert.deepEqual(task.events,before.events);assert.deepEqual(task.binding,completed.binding);assert.equal(page.project.versions.length,1);assert.equal(page.elements.get('generation-submit'),undefined);assert.equal(page.elements.get(`generation-continue-${task.id}`),undefined);await page.click('generation-back');assert.equal(page.back,true);
});
