import {startTestServer} from '../../test-support/test-server.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {createSceneVisuals} from '../../src/editor/scene-visuals.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';
import {assertBindingRoundTrip,assertBoundWorkflowFailure,bindWorkflowChat,blockedWorkflowCapabilities} from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {createHash,randomUUID} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');

async function deliverControlled(f,record){
 let n=0;const progress=f.callback??(event=>f.gen.hooks.progressRequest(record,event)),complete=f.callback??(event=>f.gen.hooks.completeRequest(record,event));
 const op=(operation,args={})=>progress({status:'running',result:{taskId:record.context.id,operationId:`controlled-${++n}`,operation,arguments:args}});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),reference=(await op('reference',{box:[0,0,160,96]})).authority;
 const ids=['subject','geometry','appearance','details','exclusions','completion','effects'];
 const identity={...reference,observation:{status:'observed',location:'受控测试单件区域，不代表真实观察',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,id==='exclusions'?'排除领取 100等普通文字':'受控夹具指定的具体主体结构'])),effects_kind:'none'};
 const init=await op('initialize',{identity,fallback:{background:'black',reason:'受控浅色夹具的黑底对照'}}),work=(await op('advance',{ready:{executor:'controlled-external',storage_verified:true}})).work;
 if(f.onDispatched)await f.onDispatched();
 const raw={image_url:`data:image/png;base64,${png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));
 await op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(png),forwarded:true});
 await assert.rejects(complete({status:'completed',response:'受控未审核结果',source:{host:'controlled',interface:'test',responseId:'premature'},result:{taskId:record.context.id}}),/合格|交付|审核/);
 const note={schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控外部观察记录，不代表真实质量',candidate_sha256:sha(png),identity_sha256:init.authority.identity_sha256,checks:Object.fromEntries(ids.map(id=>[id,{status:'pass',observed:'受控夹具指定的该项具体预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控原尺寸深浅底与边缘预期'}]))},output:{mode:'透明PNG',status:'pass',details:'受控外部返回验证原skill本地事务'}};
 await op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:note});
 return complete({status:'completed',response:'受控原skill交付',result:{taskId:record.context.id},source:{host:'controlled',interface:'test',responseId:'controlled-19'}});
}

test('原skill实际本地审核后才有合格候选；采用恢复共用历史、保持独立布局与其他实例，迟到候选保护新编辑',async t=>{
 for(const edited of [false,true]){
  const f=await fixture(t);Object.assign(f.page.instances[1],{componentId:f.page.instances[0].componentId,versionId:f.page.instances[0].versionId});
  const before=structuredClone(f.page),proposal=await f.visuals.propose(f.p.id,f.input);
  await f.visuals.approve(f.p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控新增一件批准，最多一次'});
  let record;await f.visuals.advance(f.p.id,{proposalId:proposal.id,enabled:true},async input=>{record={...input,...await f.gen.hooks.prepareRequest(input),status:'queued'};await f.gen.hooks.onRecordChange(record);});
  if(edited){await f.service.transform(f.p.id,before.instances[0].id,{x:90});await f.service.undo(f.p.id);}
  const result=await deliverControlled(f,record),st=f.visuals.inspect(f.p.id,proposal.id);assert.equal(st.qualified,1);assert.equal(st.status,'awaiting_adoption');
  assert.deepEqual(f.service.current(f.p.id).pages[0],before);
  if(edited){assert.equal(result.status,'conflict');await assert.rejects(f.service.adoptCandidate(f.p.id,{candidateId:result.candidateId}),/新编辑/);}
  else{
   const applied=await f.service.adoptCandidate(f.p.id,{candidateId:result.candidateId}),instance=applied.pages[0].instances[0];
   assert.notEqual(instance.versionId,before.instances[0].versionId);assert.deepEqual({...instance,versionId:before.instances[0].versionId},before.instances[0]);assert.deepEqual(applied.pages[0].instances.slice(1),before.instances.slice(1));
   assert.deepEqual(await f.service.asset(f.p.id,instance.versionId),await readFile(new URL('../fixtures/panel.png',import.meta.url)));
   assert.equal(f.visuals.inspect(f.p.id,proposal.id).status,'complete');
   await f.service.undo(f.p.id);assert.deepEqual(f.service.current(f.p.id).pages[0],before);assert.equal(f.visuals.inspect(f.p.id,proposal.id).status,'awaiting_adoption');await f.service.redo(f.p.id);
   const current=f.service.current(f.p.id).pages[0].instances[0];await f.service.restoreVersion(f.p.id,{operationId:'restore-original',pageId:before.id,instanceId:current.id,versionId:before.instances[0].versionId,targetVersion:f.service.targetVersion(f.p.id,current)});assert.deepEqual(f.service.current(f.p.id).pages[0],before);
  }
  const service=new ProjectService(f.root);await service.open(f.p.id);assert.equal(createSceneVisuals(service,createComponentGeneration(service)).inspect(f.p.id,proposal.id).qualified,1);assert.equal(service.current(f.p.id).sceneVisuals.proposals[0].members[0].requestId,record.requestId);
 }
});

test('当前页面限定所选图片范围，禁止文字及跨页成员；未知在途阻止后续新增提交',async t=>{
 const f=await fixture(t),text=f.page.instances.find(n=>n.type==='text');
 await assert.rejects(f.visuals.propose(f.p.id,{...f.input,members:[{instanceId:text.id,maxCalls:1}]}),/当前页面图片/);
 await assert.rejects(f.visuals.propose(f.p.id,{...f.input,members:[{instanceId:'other-page-instance',maxCalls:1}]}),/当前页面图片/);
 const input={...f.input,members:f.page.instances.filter(n=>n.type==='image').map(n=>({instanceId:n.id,maxCalls:1}))},p=await f.visuals.propose(f.p.id,input);
 await f.visuals.approve(f.p.id,{proposalId:p.id,digest:p.digest,actor:'user',evidence:'受控两件明确范围，最多2次'});
 const records=[],submit=async input=>{const record={...input,...await f.gen.hooks.prepareRequest(input),status:'queued'};records.push(record);await f.gen.hooks.onRecordChange(record);};
 await f.visuals.advance(f.p.id,{proposalId:p.id,enabled:true},submit);
 f.onDispatched=async()=>{await f.gen.hooks.onRecordChange({...records[0],status:'unknown'});const waiting=await f.visuals.advance(f.p.id,{proposalId:p.id,automatic:true},submit);assert.equal(waiting.members[0].status,'unknown');assert.equal(records.length,1);};
 await deliverControlled(f,records[0]);
 await f.visuals.advance(f.p.id,{proposalId:p.id,automatic:true},submit);assert.equal(records.length,2);
 await f.gen.hooks.onRecordChange({...records[1],status:'failed',error:'受控外部失败，不代表图片合格'});
 const result=f.visuals.inspect(f.p.id,p.id);assert.equal(result.qualified,1);assert.equal(result.total,2);assert.equal(result.status,'partial');assert.equal(result.members[1].status,'failed');
});

test('真实编辑器整体外观入口审阅当前页面、明确确认后提交，返回画布保留草稿和选择',async t=>{
 const f=await fixture(t),envelopes=[];const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;
 const text=f.page.instances.find(n=>n.type==='text');await page.click(`.instance[data-id="${text.id}"]`);const node=$('.instance');
 $('#text-form').elements.content.value='保留尚未提交的领取文案';$('#text-form').oninput({target:$('#text-form').elements.content});
 await openCreationMode(page,'scene-appearance');
 assert.equal($('#editor').hidden,false);assert.match($('#scene-visuals').textContent??'',/.*/);
 $('#visual-budget').value='2';$('#visual-requirements').value='暖色木纹';$('#visual-stop').value='每件合格即停，最多一次';
 await page.click('#visual-save-input');assert.equal(envelopes.length,0);
 assert.equal($('#scene-visuals-confirm').disabled,false);
 $('#scene-visuals-calls-0').value='2';$('#scene-visuals-calls-0').oninput();
 await page.click('#scene-visuals-confirm');assert.equal(envelopes.length,0);
 $('#scene-visuals-calls-0').value='1';$('#scene-visuals-calls-0').oninput();await page.click('#visual-save-input');await page.click('#scene-visuals-confirm');
 assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.instance.id,f.page.instances[0].id);
 assert.equal($('.instance'),node);
 assert.ok($('#scene-visuals').querySelectorAll('p').some(n=>n.textContent.includes('等待执行')),'已提交成员显示真实等待执行状态');
 assert.match($('#scene-visuals-summary').textContent,/合格 0\/2/);
 const e=envelopes[0];f.callback=async event=>{const response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,...event})}),body=await response.json();if(!response.ok)throw new Error(body.error);return body.application;};
 await deliverControlled(f,{...e,status:'running'});
 const deadline=Date.now()+5000;while(envelopes.length<2&&Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
 await page.advanceTimers(1500);assert.equal(envelopes.length,2);
 assert.match($('#scene-visuals-summary').textContent,/合格 1\/2.*部分成果/);
 const target=f.page.instances[0],oldVersion=target.versionId;
 assert.equal(!!$(`#scene-visuals-adopt-${target.id}`),false);assert.equal(!!$(`#scene-visuals-restore-${target.id}-${oldVersion}`),false);
 await page.click(`#scene-visuals-candidate-${target.id}`);
 assert.equal($('#component-generation').hidden,false);assert.equal($('#scene-visuals').hidden,true);
 const candidate=f.service.current(f.p.id).instanceEditing.candidates.find(c=>c.instanceId===target.id);
 assert.equal(page.document.activeElement.id,`preview-${candidate.id}`);assert.equal(page.document.activeElement.isConnected,true);assert.equal(envelopes.length,2);
 await page.click(`#preview-${candidate.id}`);assert.match($('.instance').className,/candidate-preview/);
 await page.click('#candidate-current');assert.doesNotMatch($('.instance').className,/candidate-preview/);
 await page.click(`#adopt-${candidate.id}`);assert.notEqual(f.service.current(f.p.id).pages[0].instances[0].versionId,oldVersion);
 await page.click(`#version-restore-${oldVersion}`);assert.equal(f.service.current(f.p.id).pages[0].instances[0].versionId,oldVersion);
 assert.equal($(`#adopt-${candidate.id}`).disabled,true);
 await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.$('#project-more').open,false);assert.equal(page.document.activeElement.id,'project-more-toggle');
 await page.click(`.instance[data-id="${text.id}"]`);assert.equal($('#text-form').elements.content.value,'保留尚未提交的领取文案');
});

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-scene-visuals-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'整体外观',width:720,height:1280});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await service.importPng(p.id,{name:'奖励底板',bytes:png});await service.importPng(p.id,{name:'保留图标',bytes:png});await service.addText(p.id,{content:'领取 100'});
 const page=service.current(p.id).pages[0];await service.transform(p.id,page.instances[0].id,{x:21,y:35,width:240,height:86,rotation:7});await service.save(p.id);
 const gen=createComponentGeneration(service),visuals=createSceneVisuals(service,gen),input={operationId:'appearance-one',pageId:page.id,requirements:'改为木质暖色',stopCondition:'每件合格即停，额度用完停止',members:[{instanceId:page.instances[0].id,maxCalls:1}]};
 return {root,service,p,page,gen,visuals,input};
}

test('整体外观轮询关闭即停止，页面切换并重开后迟到读取不覆盖新会话或重复续约',async t=>{
 const f=await fixture(t),second={id:randomUUID(),name:'另一页面',width:720,height:1280,instances:[]};
 f.service.current(f.p.id).pages.push(second);await f.service.save(f.p.id);
 const nextProject=await f.service.create({name:'另一工程',width:512,height:512});
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const requests=[];server.on('request',req=>requests.push({method:req.method,path:req.url}));
 const page=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:f.p.id}),{$}=page;
 const reads=()=>requests.filter(r=>r.method==='GET'&&/^\/api\/projects\/[^/]+$/.test(r.path)).length;
 const checkPolling=async(expected,message)=>{const before=reads();await page.advanceTimers(1500);assert.equal(reads()-before,expected,message);};
 await openCreationMode(page,'scene-appearance');await checkPolling(1,'打开面板后每轮读取一次工程状态');
 $('#visual-budget').value='2';await page.click('#visual-save-input');assert.match($('#scene-visuals-status').textContent,/要求/);
 $('#visual-budget').value='2';$('#visual-requirements').value='当前页面的新外观';const actionGate=page.delayNextProjectRead(),oldReview=page.click('#visual-save-input');await actionGate.arrived;
 await page.click('#visual-back');await openCreationMode(page,'scene-appearance');const reopenedMessage=$('#scene-visuals-status').textContent;
 actionGate.release();await oldReview;assert.equal($('#scene-visuals-status').textContent,reopenedMessage,'旧操作的迟到提示不覆盖重开后的状态');await checkPolling(1,'旧审阅返回后只有当前面板续读');
 const reviewGate=page.delayNextProjectRead(),beforeReviewRead=page.advanceTimers(1500);await reviewGate.arrived;
 $('#visual-budget').value='2';$('#visual-requirements').value='当前页面的木质要求';await page.click('#visual-save-input');const reviewedSummary=$('#scene-visuals-summary').textContent,reviewedChoice=$('#scene-visuals-history').value;
 assert.match(reviewedSummary,/合格 0\/2/);await checkPolling(1,'审阅范围后继续读取当前状态');
 reviewGate.release();await beforeReviewRead;assert.equal($('#scene-visuals-summary').textContent,reviewedSummary);assert.equal($('#scene-visuals-history').value,reviewedChoice);await checkPolling(1,'旧读取返回不重复续读');
 const closedGate=page.delayNextProjectRead(),closingRead=page.advanceTimers(1500);await closedGate.arrived;
 await page.click('#visual-back');await checkPolling(0,'关闭面板停止状态读取');const closedSummary=$('#scene-visuals-summary').textContent;
 closedGate.release();await closingRead;assert.equal($('#scene-visuals').hidden,true);await checkPolling(0,'关闭后的迟到读取不会续读');assert.equal($('#scene-visuals-summary').textContent,closedSummary);
 await openCreationMode(page,'scene-appearance');const switchedGate=page.delayNextProjectRead(),oldRead=page.advanceTimers(1500);await switchedGate.arrived;
 await $('#page-list').children.find(n=>n.dataset.pageId===second.id).onclick();await page.idle();assert.equal($('#scene-visuals').hidden,true);await checkPolling(0,'切页后停止旧面板读取');
 await openCreationMode(page,'scene-appearance');$('#visual-requirements').value='另一页面的新要求';$('#visual-requirements').oninput();
 const newSummary=$('#scene-visuals-summary').textContent;assert.match(page.currentPageLabel(),/另一页面/);await checkPolling(1,'新页面独立续读');
 switchedGate.release();await oldRead;assert.equal($('#scene-visuals').hidden,false);assert.equal($('#visual-requirements').value,'另一页面的新要求');assert.equal($('#scene-visuals-summary').textContent,newSummary);assert.match(page.currentPageLabel(),/另一页面/);await checkPolling(1,'旧页面迟到读取不会重复续读');
 await page.click('#visual-back');await checkPolling(0,'返回画布停止面板读取');
 await openCreationMode(page,'scene-appearance');const projectGate=page.delayNextProjectRead(),oldProjectRead=page.advanceTimers(1500);await projectGate.arrived;
 await page.returnToProjects();await checkPolling(0,'返回首页停止旧工程读取');
 const row=$('#projects').children.find(n=>n.querySelector('span')?.textContent===nextProject.name);await row.querySelector('button').onclick();await page.idle();
 await openCreationMode(page,'scene-appearance');$('#visual-requirements').value='新工程的外观要求';const projectSummary=$('#scene-visuals-summary').textContent;
 projectGate.release();await oldProjectRead;assert.equal($('#project-title').textContent,'另一工程');assert.equal($('#visual-requirements').value,'新工程的外观要求');assert.equal($('#scene-visuals-summary').textContent,projectSummary);await checkPolling(1,'旧工程迟到读取不影响当前工程续读');
 await page.click('#visual-back');await checkPolling(0,'当前工程返回画布后停止读取');
});

test('当前页面整体外观先冻结所选实例及内容布局，新增批准独立且重复审阅幂等',async t=>{
 const f=await fixture(t),before=structuredClone(f.page);
 const proposal=await f.visuals.propose(f.p.id,f.input);
 assert.deepEqual(proposal.pageSnapshot,before);assert.equal(proposal.maxCalls,1);assert.equal(proposal.members.length,1);
 assert.equal(proposal.members[0].revision.assetVersion.id,before.instances[0].versionId);
 assert.equal(f.gen.state(f.p.id).tasks.length,0);
 assert.equal((await f.visuals.propose(f.p.id,f.input)).id,proposal.id);
 await assert.rejects(f.visuals.approve(f.p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'agent-validation',evidence:'测试'}),/用户/);
 const a=await f.visuals.approve(f.p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户批准所选一件、新增最多一次'});
 assert.equal(a.members[0].approvalId,f.gen.state(f.p.id).revisionApprovals[0].id);
 assert.deepEqual(f.service.current(f.p.id).pages[0],before);
 assert.equal((await f.visuals.approve(f.p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'重试'})).id,a.id);
});

test('内容或布局改后撤销仍须重新审阅；旧批准与调用记录保持',async t=>{
 const f=await fixture(t),old={id:'old',maxCalls:1,usedCalls:1};
 f.service.current(f.p.id).referencePlanning={approvals:[old]};
 const proposal=await f.visuals.propose(f.p.id,f.input),text=f.page.instances.find(n=>n.type==='text');
 await f.service.updateText(f.p.id,text.id,{content:'新内容'});await f.service.undo(f.p.id);
 await assert.rejects(f.visuals.approve(f.p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控批准'}),/页面.*变化/);
 assert.deepEqual(f.service.current(f.p.id).referencePlanning.approvals,[old]);
 assert.equal(f.service.current(f.p.id).sceneVisuals.proposals.length,1);
});

test('批准后请求稳定串行提交，未知与失败保留真实状态，重开不重派旧请求',async t=>{
 const f=await fixture(t),input={...f.input,members:f.page.instances.filter(n=>n.type==='image').map(n=>({instanceId:n.id,maxCalls:1}))};
 const p=await f.visuals.propose(f.p.id,input);await f.visuals.approve(f.p.id,{proposalId:p.id,digest:p.digest,actor:'user',evidence:'受控批准两件，总上限2'});
 const records=[],submit=async input=>{const record={...input,...await f.gen.hooks.prepareRequest(input),status:'queued'};records.push(record);await f.gen.hooks.onRecordChange(record);};
 await f.visuals.advance(f.p.id,{proposalId:p.id,enabled:true},submit);await f.visuals.advance(f.p.id,{proposalId:p.id,enabled:true},submit);
 assert.equal(records.length,1);assert.equal(f.visuals.inspect(f.p.id,p.id).members[0].status,'queued');
 await f.gen.hooks.onRecordChange({...records[0],status:'unknown'});
 const partial=await f.visuals.advance(f.p.id,{proposalId:p.id,automatic:true},submit);
 assert.equal(records.length,2);assert.equal(partial.members[0].status,'unknown');assert.equal(partial.status,'partial');
 await f.gen.hooks.onRecordChange({...records[1],status:'failed',error:'受控外部失败'});
 const service=new ProjectService(f.root);await service.open(f.p.id);
 const reopened=createSceneVisuals(service,createComponentGeneration(service));
 await reopened.advance(f.p.id,{proposalId:p.id,enabled:true},()=>{throw new Error('禁止重派');});
 const result=reopened.inspect(f.p.id,p.id);assert.equal(result.members[1].status,'failed');assert.equal(result.qualified,0);assert.equal(result.maxCalls,2);
});

test('已保存提交意图缺少可核对任务时保留未知，不继续提交或用重开绕过',async t=>{
 const f=await fixture(t),input={...f.input,members:f.page.instances.filter(n=>n.type==='image').map(n=>({instanceId:n.id,maxCalls:1}))},p=await f.visuals.propose(f.p.id,input);
 await f.visuals.approve(f.p.id,{proposalId:p.id,digest:p.digest,actor:'user',evidence:'受控明确两件范围，最多两次'});
 let submits=0;await f.visuals.advance(f.p.id,{proposalId:p.id,enabled:true},async()=>{submits++;});
 await f.visuals.advance(f.p.id,{proposalId:p.id,enabled:true},async()=>{submits++;});assert.equal(submits,1);assert.equal(f.visuals.inspect(f.p.id,p.id).members[0].status,'unknown');
 const service=new ProjectService(f.root);await service.open(f.p.id);const restored=createSceneVisuals(service,createComponentGeneration(service));
 await restored.advance(f.p.id,{proposalId:p.id,enabled:true},async()=>{submits++;});assert.equal(submits,1);
});

async function openCreationMode(page,mode){await page.click('#visual-button');const select=page.$('#visual-creation-mode');select.value=mode;await select.onchange();await page.idle();}

test('整屏外观更新未绑定时停在图片范围与预算审阅并返回同一步',async t=>{
 const f=await fixture(t),sent=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({service:f.service,
  bindingOptions:{openClient:async()=>({status:'opened'})},
  codex:{routing:true,...blockedWorkflowCapabilities,transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;t.after(()=>page.dispose());
 await openCreationMode(page,'scene-appearance');
 const requirements=$('#visual-requirements'),rows=$('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox');
 rows[1].checked=false;rows[1].onchange();
 requirements.value='仅将领取底板改为暖色木纹';$('#visual-budget').value='1';
 await page.click('#visual-save-input');
 const original=f.service.current(f.p.id).sceneVisuals.proposals.at(-1);
 assert.equal($('#scene-visuals-confirm').disabled,false);
 await page.click('#scene-visuals-confirm');
 await assertBindingRoundTrip(page,'#visual-drafts',['#visual-creation-mode','#scene-visuals-calls-0','#scene-visuals-confirm'],{focus:'#scene-visuals-confirm'});
 assert.equal(sent.length,0);
 await bindWorkflowChat(f.service,f.p.id,'editing');
 await assertBoundWorkflowFailure(page,'#visual-drafts','#scene-visuals-confirm');
 assert.equal($('#visual-requirements'),requirements);assert.equal(requirements.value,'仅将领取底板改为暖色木纹');
 assert.deepEqual($('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox').map(n=>n.checked),[true,false]);
 const current=f.service.current(f.p.id).sceneVisuals.proposals.at(-1);
 assert.equal(current.id,original.id);assert.deepEqual(current.members.map(m=>m.instanceId),original.members.map(m=>m.instanceId));
 assert.equal(sent.length,0);
});

test('整体外观草稿恢复原提案与原选图片，较新提案不替换其要求和预算',async t=>{
 const f=await fixture(t),sent=[],{server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:true,transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id});t.after(()=>page.dispose());await openCreationMode(page,'scene-appearance');const rows=page.$('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox');rows[1].checked=false;rows[1].onchange();page.$('#visual-requirements').value='原提案暖木要求';page.$('#visual-budget').value='1';page.$('#visual-stop').value='原提案一份即停';await page.click('#visual-save-input');const original=f.service.current(f.p.id).sceneVisuals.proposals.at(-1);
 rows[0].checked=false;rows[1].checked=true;rows[1].onchange();page.$('#visual-requirements').value='新提案冰晶要求';await page.click('#visual-save-input');assert.notEqual(f.service.current(f.p.id).sceneVisuals.proposals.at(-1).id,original.id);
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],base=`/api/projects/${f.p.id}/pending-drafts`,response=await fetch(origin+base,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({id:'appearance-return',role:'editing',operation:{path:`/api/projects/${f.p.id}/advance-scene-visuals`,input:{proposalId:original.id,enabled:true}}})});assert.equal(response.status,200);
 await page.click('#conversation-button');await page.click('#pending-draft-continue-appearance-return');await page.click('#pending-draft-review-appearance-return');
 assert.equal(page.$('#visual-drafts').hidden,false);assert.equal(page.$('#visual-creation-mode').value,'scene-appearance');assert.equal(page.$('#scene-visuals').hidden,false);assert.equal(page.$('#scene-visuals-history').value,original.id);assert.equal(page.$('#visual-requirements').value,'原提案暖木要求');assert.equal(page.$('#visual-budget').value,'1');assert.equal(page.$('#visual-stop').value,'原提案一份即停');assert.deepEqual(page.$('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox').map(n=>n.checked),[true,false]);assert.equal(page.$('#pending-draft-restored').hidden,false);assert.equal(sent.length,0);
});

test('整体外观模式保存完整共同设置及实际图片范围，冷重开后只提交所选实例并保护文字布局和原素材',async t=>{
 const f=await fixture(t),before=structuredClone(f.page),sent=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外观范围',async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;await openCreationMode(page,'scene-appearance');
 assert.equal(!!$('#scene-visuals-button'),false);assert.equal(!!$('#scene-visuals-requirements'),false);assert.equal($('#visual-layout-control').value,'preserve');
 $('#visual-requirements').value='仅将领取底板改为暖色木纹';$('#visual-budget').value='1';$('#visual-stop').value='本件合格即停；未知核对原记录';
 const rows=$('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox');rows[1].checked=false;rows[1].onchange();
 await page.click('#visual-save-input');assert.equal(sent.length,0);assert.match($('#scene-visuals-summary').textContent,/合格 0\/1/);
 const saved=f.service.current(f.p.id).sceneVisuals.proposals.at(-1);assert.equal(saved.creationSettings.input.creationControls.layout,'preserve');assert.deepEqual(saved.members.map(m=>m.instanceId),[before.instances[0].id]);
 await page.click('#visual-back');page.dispose();
 const reopened=await openEditorPage({origin,projectId:f.p.id});await openCreationMode(reopened,'scene-appearance');
 assert.equal(reopened.$('#visual-requirements').value,'仅将领取底板改为暖色木纹');assert.equal(reopened.$('#visual-stop').value,'本件合格即停；未知核对原记录');
 const reopenedRows=reopened.$('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox');assert.deepEqual(reopenedRows.map(n=>n.checked),[true,false]);
 await reopened.click('#scene-visuals-confirm');assert.equal(sent.length,1);assert.equal(sent[0].context.instance.id,before.instances[0].id);
 assert.deepEqual(f.service.current(f.p.id).pages[0],before);assert.deepEqual(await f.service.asset(f.p.id,before.instances[0].versionId),await readFile(new URL('../fixtures/panel.png',import.meta.url)));
 await reopened.click('#visual-back');assert.equal(reopened.$('#workflow-panel').hidden,true);assert.equal(reopened.document.activeElement.id,'project-more-toggle');
});

test('未确认图片范围保存后准确提示尚未制作，原按钮因禁用失焦时交接确认且保持零调用',async t=>{
 const f=await fixture(t),sent=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;await openCreationMode(page,'scene-appearance');
 $('#visual-requirements').value='只更新第一件图片的暖色木质外观';$('#visual-budget').value='1';
 const member=$('#scene-visuals').querySelectorAll('input').filter(n=>n.type==='checkbox')[1];member.checked=false;member.onchange();
 const save=$('#visual-save-input');let disabled=save.disabled;Object.defineProperty(save,'disabled',{get:()=>disabled,set:value=>{disabled=value;if(value&&page.document.activeElement===save)page.document.activeElement=page.document.body;}});
 await page.click('#visual-save-input');
 assert.equal(page.document.activeElement.id,'scene-visuals-confirm');assert.equal(page.document.activeElement.isConnected,true);
 assert.match($('#scene-visuals-summary').textContent,/待确认.*尚未制作/);assert.doesNotMatch($('#scene-visuals-summary').textContent,/部分成果/);
 assert.match($('#visual-scope').value,/所选.*图片/);assert.match($('#visual-budget-summary').textContent,/1 件图片.*待确认/);assert.doesNotMatch($('#visual-input-review').textContent,/整体视觉稿|整屏视觉稿/);
 assert.equal(sent.length,0);assert.equal(f.service.current(f.p.id).sceneVisuals.proposals.at(-1).approval,undefined);
 await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement.id,'project-more-toggle');
});

test('图片范围保存期间用户移焦或离开会话时迟到完成保持当前焦点与零派发',async t=>{
 const f=await fixture(t),sent=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;await openCreationMode(page,'scene-appearance');$('#visual-requirements').value='保留布局，改变所选图片材质';$('#visual-budget').value='2';
 const save=$('#visual-save-input');let disabled=save.disabled;Object.defineProperty(save,'disabled',{get:()=>disabled,set:value=>{disabled=value;if(value&&page.document.activeElement===save)page.document.activeElement=page.document.body;}});
 const gate=page.delayNextResponse({path:`/api/projects/${f.p.id}/scene-visuals-proposal`}),saving=page.click('#visual-save-input');await gate.arrived;$('#visual-requirements').focus();page.document.body.focus();gate.release();await saving;assert.equal(page.document.activeElement,page.document.body,'用户移焦后不因完成保存重新抢焦');
 const next=page.delayNextResponse({path:`/api/projects/${f.p.id}/scene-visuals-proposal`}),leaving=page.click('#visual-save-input');await next.arrived;await page.key('Escape');const focus=page.document.activeElement;next.release();await leaving;assert.equal(page.document.activeElement,focus);assert.equal(focus.id,'project-more-toggle');assert.equal($('#workflow-panel').hidden,true);assert.equal(sent.length,0);
});
