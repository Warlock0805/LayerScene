import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createComponentGeneration, createSkillAdapter } from '../../src/editor/component-generation.js';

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
const sha=b=>createHash('sha256').update(b).digest('hex');
const ids=['subject','geometry','appearance','details','exclusions','completion','effects'];
async function generationFixture(t,maxCalls=1,outputType='透明PNG',prepare=true,targeted=false,generationOptions={}){
 const root=generationOptions.root??await mkdtemp(join(tmpdir(),'ls-generation-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'受控组件验证',width:512,height:512}),planning=createReferencePlanning(service);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{name:'source.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板；排除普通文字领取',outputType,englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=planning.state(p.id).draft;
 await planning.approve(p.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls,stopCondition:'合格即停止，达到批准上限停止',actor:'user',purpose:'production'});
 const a=planning.state(p.id).approvals[0],gen=createComponentGeneration(service,generationOptions),input={requestId:'generate',text:'生成所选底板',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:a.id,componentId:'C01',maxCalls}};
 if(targeted){await service.importPng(p.id,{name:'已有底板',bytes:png});const target=service.current(p.id).pages[0].instances[0];await service.transform(p.id,target.id,{x:14,y:20,width:80,height:48});await service.importPng(p.id,{name:'其他底板',bytes:png});input.context.instanceId=target.id;const proposal=await gen.proposeRevision(p.id,{pageId:p.pages[0].id,instanceId:target.id,requirements:input.text,maxCalls,stopCondition:'本次局部合格即停止'});const local=await gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试明确批准本次局部修订'});input.context.approvalId=local.id;}
 if(!prepare)return {root,service,p:structuredClone(service.current(p.id)),gen,input,png};
 const record={...input,targetThreadId:'01a18b5e-80fa-7bb1-8a3f-2d5ebe268797',...await gen.hooks.prepareRequest(input),status:'queued'};await gen.hooks.onRecordChange(record);
 let n=0;
 const op=(operation,args={})=>gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`op-${++n}`,operation,arguments:args}});
 const reference=await op('reference',{box:[0,0,png.readUInt32BE(16),png.readUInt32BE(20)]});
 const identity={...reference.authority,observation:{status:'observed',location:'受控测试源图完整底板区域',reference_sha256:reference.authority.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取及周围其他图形':'受控夹具完整主体的具体结构外观'])),effects_kind:'none'};
 const init=await op('initialize',{identity,...(outputType==='透明PNG'?{fallback:{background:'black',reason:'受控夹具浅色主体边缘在黑底清晰'}}:{})});
 return {root,service,p,gen,record,op,png,identity:init.authority.identity,identitySha256:init.authority.identity_sha256};
}
const ready={executor:'controlled-direct',storage_verified:true};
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
 const server=createEditorServer({root:f.root,service:f.service,codex:{transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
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
test('HTTP认证和可见面板串联明确提交、真实原skill审核入库、状态恢复及返回画布；重复提交只排队一次',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false),envelopes=[];
 const server=createEditorServer({root:f.root,service:f.service,codex:{transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];assert.match(html,/id="generation-button"/);
 const page=await openComponentPanel({origin,token,project:f.p});
 await Promise.all([page.click('generation-submit'),page.click('generation-submit')]);await new Promise(r=>setImmediate(r));assert.equal(envelopes.length,1);
 const e=envelopes[0];assert.equal(e.context.kind,'component-generation');assert.equal(e.context.approval.maxCalls,1);
 const callback=async event=>{const r=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,...event})});return {status:r.status,value:await r.json()};};
 const denied=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'running'})});assert.equal(denied.status,403);
 let n=0;f.op=async(operation,args={})=>{const r=await callback({status:'running',result:{taskId:e.context.id,operationId:`http-${++n}`,operation,arguments:args}});assert.equal(r.status,200,JSON.stringify(r.value));return r.value.application;};
 const reference=(await f.op('reference',{box:[0,0,160,96]})).authority;
 const identity={...reference,observation:{status:'observed',location:'受控HTTP夹具局部完整区域',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除普通文字领取及其他区域':'受控HTTP夹具具体单件视觉事实'])),effects_kind:'none'};
 const init=await f.op('initialize',{identity,fallback:{background:'black',reason:'受控夹具浅色边缘使用黑底清晰'}});f.identitySha256=init.authority.identity_sha256;
 const dispatch=await f.op('advance',{ready}),work=dispatch.work;await saveCandidate(f,work);await f.op('commit-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,review_note:note(f)});
 const done=await callback({status:'completed',response:'受控图片已经按原skill协议完成本地交付与绑定',source:{host:'controlled',interface:'controlled external image queue',responseId:'controlled-09'},result:{taskId:e.context.id}});assert.equal(done.status,200);assert.equal(done.value.application.status,'applied');
 await page.click('generation-recover');assert.equal(page.project.pages[0].instances.length,1);assert.match(page.elements.get('generation-status').textContent,/画布/);
 await page.click('generation-back');assert.equal(page.back,true);assert.equal(page.root.hidden,true);
 const disk=await readFile(join(f.root,f.p.id,'project.json'),'utf8');assert.equal(disk.includes(e.callback.token),false);assert.equal(envelopes.length,1);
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
 const proposal=await f.gen.proposeRevision(p.id,{pageId:p.pages[0].id,instanceId:target.id,requirements:'木牌颜色加深，保留结构与布局',maxCalls:1,stopCondition:'合格即停止，最多一次'});
 assert.equal(proposal.targetSnapshot.versionId,target.versionId);assert.equal(proposal.source.sha256,sha(f.png));assert.equal(proposal.maxCalls,1);
 await assert.rejects(f.gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'agent-validation',evidence:'受控代理'}),/用户/);
 const approval=await f.gen.approveRevision(p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试中的明确用户确认'});
 assert.equal(approval.maxCalls,1);assert.notEqual(approval.id,f.input.context.approvalId);
 const input={requestId:'local-1',text:proposal.requirements,context:{projectId:p.id,pageId:proposal.pageId,instanceId:target.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1}};
 await assert.rejects(f.gen.hooks.prepareRequest({...input,text:'换成别的组件'}),/修订要求/);
 const prepared=await f.gen.hooks.prepareRequest(input);assert.equal(prepared.context.source.sha256,sha(f.png));assert.equal(prepared.context.instance.versionId,target.versionId);
 assert.match(prepared.context.row.description,/木牌颜色加深/);assert.deepEqual(prepared.context.ordinaryTexts.map(t=>t.content),['领取']);
 assert.equal(f.service.current(p.id).referencePlanning.approvals.length,1);
});
test('已有清单的剩余额度不能直接授权选中实例的局部重生成',async t=>{
 const f=await generationFixture(t,1,'透明PNG',false),p=await f.service.importPng(f.p.id,{name:'现有实例',bytes:f.png});
 await assert.rejects(f.gen.hooks.prepareRequest({...f.input,context:{...f.input.context,instanceId:p.pages[0].instances[0].id}}),/局部.*新增批准/);
 assert.equal(f.gen.state(p.id).tasks.length,0);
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
 await assert.rejects(gen.hooks.progressRequest(other.record,{result:{taskId:other.record.context.id,operationId:'new-after-restart',operation:'advance',arguments:{ready:{...ready,executor:'other-project'}}}}),/同系列/);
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
 const start=async(service)=>{const server=createEditorServer({root:f.root,service,codex:{transport:{name:'受控恢复队列',async submit(e){envelopes.push(e);return {reasonCode:'busy',id:'original-receipt'};}}}});server.listen(0,'127.0.0.1');await once(server,'listening');return {server,origin:`http://127.0.0.1:${server.address().port}`};};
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
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{transport:createQueueTransport({executable:process.execPath,prefixArgs:[script,log],commandTimeoutMs:20000})}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))}),id=f.record.context.id;
 assert.equal(page.project.componentGeneration.tasks[0].recovery.canContinue,true);assert.match(page.elements.get(`generation-continue-${id}`).textContent,/原剩余 1 次/);
 page.elements.get(`generation-recovery-evidence-${id}`).value='核对原批准和原契约prepared，未领取任何调用，明确使用原剩余一次';await page.click(`generation-continue-${id}`);
 const output=JSON.parse(await readFile(log,'utf8'));assert.equal(output.firstGrant,true);assert.equal(output.replayGrant,false);assert.equal(output.attemptId,output.replayAttemptId);assert.equal(output.kind,'component-generation-continue');
 const summary=await createComponentGeneration(f.service).recover(f.p.id,{requestId:'generate'});assert.equal(summary.canContinue,false);assert.equal(summary.remainingCalls,0);assert.equal(summary.task.inFlight,true);assert.equal(summary.task.attempt.attempt_id,output.attemptId);
 const blocked=await fetch(`${origin}/api/projects/${f.p.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({requestId:'generate',targetThreadId:f.record.targetThreadId,evidence:'重复核对旧调用'})});assert.equal(blocked.status,409);
 assert.deepEqual(JSON.parse(await readFile(log,'utf8')),output);await page.click('generation-back');assert.equal(page.back,true);
});

test('原失败及零调用补充交付经恢复信封后的running和completed仍保留原失败与单份成果',async t=>{
 const f=await failedReuseFixture(t),proposal=await f.gen.proposeReuse(f.p.id,f.reuseInput);await f.gen.approveReuse(f.p.id,{revisionId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户明确批准零调用新范围'});await f.gen.reviewReuse(f.p.id,{revisionId:proposal.id,taskId:proposal.input.taskId,attemptId:proposal.input.attemptId,candidateSha256:proposal.input.candidateSha256,review:f.reuseReview});
 const before=structuredClone(f.gen.state(f.p.id).tasks[0]),envelopes=[];const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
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
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{transport:createQueueTransport({executable:process.execPath,prefixArgs:[script,config,log],commandTimeoutMs:20000})}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],page=await openComponentPanel({origin,token,project:structuredClone(f.service.current(f.p.id))}),id=f.record.context.id;
 const initial=page.project.componentGeneration.tasks[0].recovery;assert.equal(initial.canContinue,true,JSON.stringify({initial,status:page.project.componentGeneration.tasks[0].status,ref:page.project.componentGeneration.tasks[0].events.find(e=>e.input.operation==='reference')?.application.authority,root:page.project.componentGeneration.tasks[0].taskDirectory,native:(await f.op('inspect')).authority.status?.next_action}));page.elements.get(`generation-recovery-evidence-${id}`).value='原direct已实际内容失败，明确原预算接续solid';await page.click(`generation-continue-${id}`);
 await page.click('generation-recover');let state=page.project.componentGeneration.tasks[0].recovery;assert.equal(state.canContinue,true);assert.notEqual(state.checkpoint,initial.checkpoint);const solidCheckpoint=state.checkpoint;
 await f.op('resume',{executor_ended:true,evidence:'受控solid执行者已结束，原交付核对后仅续租原锁'});await page.click('generation-recover');assert.equal(page.project.componentGeneration.tasks[0].recovery.checkpoint,solidCheckpoint);await page.click('generation-recover');assert.equal(page.project.componentGeneration.tasks[0].recovery.checkpoint,solidCheckpoint);
 page.elements.get(`generation-recovery-evidence-${id}`).value='核对solid实际审核已完成，明确在原剩余一次内接续新alpha阶段';await page.click(`generation-continue-${id}`);
 const entries=(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse);assert.deepEqual(entries.map(e=>e.phase),['solid','alpha']);assert.ok(entries.every(e=>e.firstGrant&&!e.replayGrant));assert.equal(entries[1].referenceSha256,sha(f.png));assert.notEqual(entries[0].deliveryId,entries[1].deliveryId);
 const summary=await createComponentGeneration(f.service).recover(f.p.id,{requestId:f.record.requestId});assert.equal(summary.remainingCalls,0);assert.equal(summary.canContinue,false);assert.equal(summary.task.inFlight,true);assert.equal(Object.keys(summary.task.request.productionDeliveries).length,2);
 const blocked=await fetch(`${origin}/api/projects/${f.p.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({requestId:f.record.requestId,targetThreadId:f.record.targetThreadId,evidence:'未知alpha仍只核对原调用'})});assert.equal(blocked.status,409);assert.equal((await readFile(log,'utf8')).trim().split('\n').length,2);
});
