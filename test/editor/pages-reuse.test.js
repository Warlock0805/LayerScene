import {fixtureProductionReview} from '../../test-support/production-review.js';
import { comparisonReview } from '../../test-support/visual-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { createVisualDrafts } from '../../src/editor/visual-drafts.js';
import { createContinuousCreation } from '../../src/editor/continuous-creation.js';

async function fixture(t) {
 const root=await mkdtemp(join(tmpdir(),'ls-pages-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root,{reuseAdapter:async request=>{assert.equal(request.operation,'delivery');const p=[...service.projects.values()][0],v=p.versions.find(v=>v.generation?.taskId===request.task);return {path:join(root,p.id,v.originalFile),sha256:v.sha256,summary:{qualification:{all_qualified:true}}};}}),p=await service.create({name:'多页面工程',width:512,height:512});
 return {root,service,p};
}
test('公共页面命令创建不同固定尺寸页面，一次撤销恢复和保存重开保留原页',async t=>{
 const {root,service,p}=await fixture(t);
 const input={operationId:'create-detail',name:'奖励详情',width:720,height:1280};
 const result=await service.createPage(p.id,input);
 assert.equal(result.pages.length,2);assert.deepEqual(result.pages[0],p.pages[0]);
 assert.deepEqual([result.pages[1].name,result.pages[1].width,result.pages[1].height],['奖励详情',720,1280]);
 assert.equal((await service.createPage(p.id,input)).pages.length,2);
 await service.undo(p.id);assert.equal(service.current(p.id).pages.length,1);
 await service.createPage(p.id,input);assert.equal(service.current(p.id).pages.length,1);
 await service.redo(p.id);await service.save(p.id);
 assert.deepEqual((await new ProjectService(root).open(p.id)).pages,result.pages);
 await assert.rejects(service.createPage(p.id,{...input,name:'重复请求改范围'}),/操作标识/);
 await assert.rejects(service.createPage(p.id,{operationId:'bad',name:'',width:0,height:100}),/名称|尺寸/);
});
test('两页已保存文字输入与批准独立恢复，另一页保存不会使原页请求失效或借用其候选',async t=>{
 const f=await fixture(t),{service,p}=f,created=await service.createPage(p.id,{operationId:'two-inputs',name:'详情',width:720,height:1280}),planning=createReferencePlanning(service),visual=createVisualDrafts(service,planning);
 const first={pageId:p.pages[0].id,width:512,height:512,functions:'领取奖励',visualRequirements:'暖色木质'},second={pageId:created.pages[1].id,width:720,height:1280,functions:'奖励详情',visualRequirements:'相同木质，竖屏布局'};
 await visual.saveInput(p.id,first);const a=visual.state(p.id).input;
 await visual.approve(p.id,{inputDigest:a.digest,scope:'首页整体稿',maxCalls:1,stopCondition:'一次即停',actor:'user',purpose:'production',authorizationEvidence:'受控批准'});const approval=visual.state(p.id).approvals[0];
 await visual.saveInput(p.id,second);const b=visual.state(p.id).input;
 const {context}=await visual.hooks.prepareRequest({requestId:'first-page-after-second-input',text:'首页视觉稿',context:{projectId:p.id,pageId:first.pageId,inputDigest:a.digest,approvalId:approval.id}});
 assert.equal(context.input.functions,'领取奖励');
 await service.save(p.id);await service.open(p.id);
 assert.equal(visual.state(p.id,first.pageId).input.digest,a.digest);assert.equal(visual.state(p.id,second.pageId).input.digest,b.digest);
 const claim=await visual.hooks.progressRequest({context},{result:{operation:'claim-dispatch',attemptId:context.attemptId,inputDigest:a.digest,parameters:context.parameters}});assert.equal(claim.dispatchGranted,true);
 await assert.rejects(visual.hooks.prepareRequest({requestId:'new-second',text:'详情',context:{projectId:p.id,pageId:second.pageId,inputDigest:b.digest,approvalId:approval.id}}),/用户视觉稿范围|原视觉稿/);
});
test('两页各自采用真实协议归档候选后独立保留输入和选择，清单来源与重开均不串页',async t=>{
 const f=await fixture(t),{service,p}=f,planning=createReferencePlanning(service),visual=createVisualDrafts(service,planning),other=(await service.createPage(p.id,{operationId:'selection-page',name:'详情',width:720,height:1280})).pages[1];
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),hash=b=>createHash('sha256').update(b).digest('hex');
 async function make(page,functions,requestId){
  await visual.saveInput(p.id,{pageId:page.id,width:page.width,height:page.height,functions,visualRequirements:'暖色木质'});const input=visual.state(p.id).input;
  await visual.approve(p.id,{inputDigest:input.digest,scope:functions,maxCalls:1,stopCondition:'一次即停',actor:'user',purpose:'production',authorizationEvidence:'受控批准'});
  const {context}=await visual.hooks.prepareRequest({requestId,text:functions,context:{projectId:p.id,pageId:page.id,inputDigest:input.digest,approvalId:visual.state(p.id).approvals.at(-1).id}});
  await visual.hooks.progressRequest({context},{result:{operation:'claim-dispatch',attemptId:context.attemptId,inputDigest:input.digest,parameters:context.parameters}});
  const raw=Buffer.from(JSON.stringify({png:png.toString('base64')}));await writeFile(context.storage.rawResultPath,raw);
  const result=await visual.hooks.completeRequest({context,requestId},{source:{host:'controlled',interface:'test',responseId:requestId},result:{projectId:p.id,pageId:page.id,inputDigest:input.digest,requestDigest:context.requestDigest,attemptId:context.attemptId,rawResultPath:context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(png)}}});
  await visual.select(p.id,{pageId:page.id,candidateId:result.candidateId,review:comparisonReview(visual.state(p.id).candidates.find(c=>c.id===result.candidateId)),inputDigest:input.digest,actor:'user',confirmationEvidence:'受控明确选择'});
  return {input,selection:visual.state(p.id,page.id).selection};
 }
 const a=await make(p.pages[0],'奖励首页','candidate-A'),b=await make(other,'奖励详情','candidate-B');
 await service.save(p.id);await service.open(p.id);
 assert.equal(visual.state(p.id,p.pages[0].id).selection.candidateId,a.selection.candidateId);assert.equal(visual.state(p.id,other.id).selection.candidateId,b.selection.candidateId);
 assert.equal(visual.state(p.id,p.pages[0].id).candidates.length,1);assert.equal(visual.state(p.id,other.id).candidates.length,1);
 await assert.rejects(visual.select(p.id,{pageId:other.id,candidateId:a.selection.candidateId,inputDigest:b.input.digest,actor:'user',confirmationEvidence:'跨页错误'}),/候选与当前输入/);
 await visual.select(p.id,{pageId:p.pages[0].id,candidateId:a.selection.candidateId,inputDigest:a.input.digest,actor:'user',confirmationEvidence:'返回首页选择'});
 assert.equal(visual.state(p.id,other.id).selection.candidateId,b.selection.candidateId);
 await visual.approve(p.id,{pageId:other.id,inputDigest:b.input.digest,scope:'详情页一次修订',maxCalls:1,stopCondition:'一次即停',actor:'user',purpose:'production',authorizationEvidence:'受控详情页修订批准'});
 const approval=visual.state(p.id).approvals.at(-1),before=structuredClone(visual.state(p.id));
 await assert.rejects(visual.hooks.prepareRequest({requestId:'cross-page-parent',text:'详情页修订',context:{projectId:p.id,pageId:other.id,inputDigest:b.input.digest,approvalId:approval.id,parentCandidateId:a.selection.candidateId,revisionMessage:'沿用详情页范围修订',revisionScope:'within-approved-scope'}}),/修订依据.*目标页面/);
 assert.deepEqual(visual.state(p.id).attempts,before.attempts);assert.deepEqual(visual.state(p.id).approvals,before.approvals);assert.deepEqual(visual.state(p.id).pageInputs,before.pageInputs);assert.deepEqual(visual.state(p.id).pageSelections,before.pageSelections);
});
test('缺版本、原图、审核证据或目标页面准确拒绝，其他页面继续可编辑；迟到读取不复活已撤销页面',async t=>{
 const f=await fixture(t),q=await qualified(f),{service,p}=f;
 const input={operationId:'guard',pageId:p.pages[0].id,componentId:q.componentId,versionId:q.versionId,assessment};
 await assert.rejects(service.placeVersion(p.id,{...input,versionId:'missing'}),/组件版本不可用/);
 await assert.rejects(service.placeVersion(p.id,{...input,pageId:'missing'}),/目标页面/);
 const imported=await service.importPng(p.id,{name:'未审核导入',bytes:q.png}),unqualified=imported.versions.at(-1);
 await assert.rejects(service.placeVersion(p.id,{...input,componentId:unqualified.componentId,versionId:unqualified.id}),/合格来源/);
 const original=service.reuseAdapter;service.reuseAdapter=async()=>{throw new Error('原审核记录缺失');};
 await assert.rejects(service.placeVersion(p.id,input),new RegExp(q.versionId));service.reuseAdapter=original;
 const created=await service.createPage(p.id,{operationId:'late-page',name:'迟到页面',width:512,height:512});
 let arrive,release;const arrived=new Promise(r=>arrive=r),gate=new Promise(r=>release=r);
 service.reuseAdapter=async request=>{arrive();await gate;return original(request);};
 const pending=service.placeVersion(p.id,{...input,pageId:created.pages[1].id});await arrived;await service.undo(p.id);release();
 await assert.rejects(pending,/工程已重开|工程.*变化/);assert.equal(service.current(p.id).pages.length,1);service.reuseAdapter=original;
 await rm(join(f.root,p.id,'assets',q.versionId+'.png'));
 await assert.rejects(service.placeVersion(p.id,input),/素材缺失/);
 await service.addText(p.id,{pageId:p.pages[0].id,content:'其他页面继续编辑'});await service.save(p.id);
 const reopened=await service.open(p.id);assert.match(reopened.warnings[0],new RegExp(q.versionId));assert.equal(reopened.pages[0].instances.at(-1).content,'其他页面继续编辑');
});
test('实际工作台入口创建并切换页面，真实缩略图放入两次后独立编辑、保存和返回',async t=>{
 const f=await fixture(t),q=await qualified(f),old=structuredClone(f.service.current(f.p.id).pages[0]);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;
 await page.click('#new-page-button');const form=$('#page-create-form');
 form.elements.name.value='奖励详情';form.elements.width.value='720';form.elements.height.value='1280';
 await form.onsubmit({target:form,preventDefault(){}});await page.idle();
 assert.equal(f.service.current(f.p.id).pages.length,2);assert.match(page.currentPageLabel(),/奖励详情/);assert.equal(page.canvasSize(),'720 × 1280');
 assert.equal($('#editor').hidden,false);assert.equal(form.hidden,true);
 assert.match($('#component-library').querySelector('img').src,new RegExp(q.versionId));
 const library=$('#component-library').children[0],details=library.querySelector('details'),action=$('#place-version-'+q.versionId);
 assert.notEqual(action.parentElement,details);assert.equal(details.open===true,false);
 assert.equal($('#reuse-assessment-'+q.versionId).value,'');
 const main=library.children.filter(n=>n!==details).map(n=>n.textContent).join(' ');
 assert.doesNotMatch(main,new RegExp(f.p.pages[0].id));assert.doesNotMatch(main,/暖色木质圆角矩形底板/);
 assert.match(library.querySelector('.library-usage').textContent,/使用 1 处.*复用 0 处/);
 assert.match(details.querySelector('.library-source').textContent,/暖色木质圆角矩形底板/);
 await page.click('#place-version-'+q.versionId);
 assert.match($('#notice').textContent,/复用.*独立实例/);
 const direct=f.service.current(f.p.id).pages[1].instances[0];assert.match(direct.reuse.assessment,/手动选择.*具体原版本/);assert.match(direct.reuse.assessment,/造型.*功能外观.*固定内容.*颜色.*材质.*已有状态/);
 $('#reuse-assessment-'+q.versionId).value=assessment;$('#reuse-usage-'+q.versionId).value='state-variant';await page.click('#place-version-'+q.versionId);
 assert.match($('#component-library').querySelector('.library-usage').textContent,/新增制作合格版本.*使用 3 处.*复用 2 处.*已有状态变体 1 处/);
 const layout=$('#properties-form');layout.elements.x.value='210';await layout.onsubmit({target:layout,preventDefault(){}});await page.idle();
 const state=f.service.current(f.p.id);assert.equal(state.pages[1].instances.length,2);assert.equal(state.pages[1].instances[0].x,0);assert.equal(state.pages[1].instances[1].x,210);
 assert.match(state.pages[1].instances[1].reuse.assessment,new RegExp(assessment));
 assert.deepEqual(state.pages[1].instances.map(n=>n.reuse.usage),['reuse','state-variant']);
 await $('#page-list').children[0].onclick();assert.deepEqual(f.service.current(f.p.id).pages[0],old);
 await $('#page-list').children[1].onclick();assert.match($('#selected-name').textContent,/底板/);
 await page.click('#save-button');await page.returnToProjects();await $('#projects').children[0].children[1].onclick();await page.idle();
 assert.match(page.currentPageLabel(),/奖励详情/);assert.equal($('#stage').querySelectorAll('.instance').length,2);
 assert.deepEqual(await f.service.asset(f.p.id,q.versionId),q.png);
});
async function qualified(f,pageId=f.p.pages[0].id) {
 const planning=createReferencePlanning(f.service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await planning.upload(f.p.id,{name:'观察依据.png',role:'structure',png:png.toString('base64')});
 const ref=planning.state(f.p.id).references.at(-1);
 const {context}=await planning.hooks.prepareRequest({text:'观察底板',context:{projectId:f.p.id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:f.p.id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'暖色木质圆角矩形底板；无固定文案，正常状态',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=planning.state(f.p.id).draft;
 await planning.approve(f.p.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格停止',actor:'user',purpose:'production'});
 const a=planning.state(f.p.id).approvals.at(-1),generation=createComponentGeneration(f.service,{adapter:async()=>({path:ref.path,sha256:ref.sha256,info:{controlled:true}})});
 const requestId='qualified-source',record={requestId,text:'制作已批准件',...await generation.hooks.prepareRequest({requestId,text:'制作已批准件',context:{projectId:f.p.id,pageId,approvalId:a.id,componentId:'C01',maxCalls:1}})};
 const result=await generation.hooks.completeRequest(record,{result:{taskId:record.context.id},source:{host:'controlled',interface:'test',responseId:'delivery'}});
 return {planning,ref,draft,png,...result.binding};
}
const assessment='造型为圆角矩形，功能为底板，无固定文案，暖色木质与当前页一致，正常状态可复用';
test('慢速审核读取期间重复放置和随后的导入版本仍按原顺序各提交一次',async t=>{
 const f=await fixture(t),q=await qualified(f),{service,p}=f,id=p.id,pageId=p.pages[0].id;
 const imported=(await service.importPng(id,{name:'导入版本',bytes:q.png})).versions.at(-1);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const post=async(action,body)=>{
  const response=await fetch(origin+'/api/projects/'+id+'/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});
  return {status:response.status,body:await response.json()};
 };
 const adapter=service.reuseAdapter,arrived=Promise.withResolvers(),release=Promise.withResolvers();
 service.reuseAdapter=async request=>{arrived.resolve();await release.promise;return adapter(request);};
 const input={operationId:'qualified',pageId,componentId:q.componentId,versionId:q.versionId,assessment};
 const first=post('place-version',input);
 await arrived.promise;
 const retry=post('place-version',input),changed=post('place-version',{...input,usage:'state-variant'});
 const next=post('place-imported-version',{operationId:'imported',pageId,componentId:imported.componentId,versionId:imported.id});
 try{await post('save',{});}finally{release.resolve();}
 const responses=await Promise.all([first,retry,changed,next]);
 assert.deepEqual(responses.map(r=>r.status),[200,200,409,200]);
 const reopened=await new ProjectService(f.root).open(id);
 assert.deepEqual(reopened.pages[0].instances.map(i=>i.versionId),[q.versionId,imported.id,q.versionId,imported.id]);
 assert.equal(reopened.reuseOperations.length,1);
 assert.equal(reopened.importedPlacementOperations.length,1);
});

test('合格具体版本同页多次与跨页复用均为独立实例，零新增任务且原PNG字节不变',async t=>{
 const f=await fixture(t),q=await qualified(f),{service,p}=f;
 const two=await service.createPage(p.id,{operationId:'new',name:'详情',width:720,height:1280}),pageId=two.pages[1].id;
 const original=structuredClone(service.current(p.id)),input={operationId:'place-one',pageId,componentId:q.componentId,versionId:q.versionId,assessment};
 await service.placeVersion(p.id,input);await service.placeVersion(p.id,{...input,operationId:'place-two'});
 await service.placeVersion(p.id,{...input,operationId:'place-first',pageId:p.pages[0].id});
 let state=service.current(p.id);const first=state.pages[1].instances[0];
 assert.notEqual(first.id,state.pages[1].instances[1].id);assert.notEqual(first.id,state.pages[0].instances[1].id);
 await service.transform(p.id,first.id,{x:147,width:320},pageId);
 assert.equal(state.pages[1].instances[1].x,0);assert.equal(state.pages[0].instances[0].x,0);
 await service.placeVersion(p.id,input);assert.equal(service.current(p.id).pages[1].instances.length,2);
 assert.deepEqual(service.current(p.id).componentGeneration,original.componentGeneration);
 assert.deepEqual(service.current(p.id).referencePlanning.approvals,original.referencePlanning.approvals);
 assert.deepEqual(await service.asset(p.id,q.versionId),q.png);
 await service.save(p.id);const reopened=await new ProjectService(f.root).open(p.id);
 assert.equal(reopened.pages[1].instances[0].x,147);assert.equal(reopened.pages[1].instances[0].versionId,q.versionId);
 assert.deepEqual(reopened.pages[1].instances[0].reuse.source,{taskId:original.versions[0].generation.taskId,versionId:q.versionId,sha256:original.versions[0].sha256});
 await service.undo(p.id);await service.undo(p.id);assert.equal(service.current(p.id).pages[0].instances.length,1);
 await service.placeVersion(p.id,{...input,operationId:'place-first',pageId:p.pages[0].id});assert.equal(service.current(p.id).pages[0].instances.length,1);
 await service.redo(p.id);assert.equal(service.current(p.id).pages[0].instances.length,2);
});
test('新页面清单用显式零调用合格版本成员装配，目标观察与原审核分别绑定且不派发',async t=>{
 const f=await fixture(t),q=await qualified(f),{service,p}=f,old=structuredClone(service.current(p.id));
 const created=await service.createPage(p.id,{operationId:'reuse-page',name:'复用页面',width:720,height:1280}),pageId=created.pages[1].id;
 const {context}=await q.planning.hooks.prepareRequest({text:'独立观察新页结构',context:{projectId:p.id,pageId,referenceIds:[q.ref.id],visualBasis:{mode:'uploaded',referenceId:q.ref.id}}});
 await q.planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId,inputDigest:context.inputDigest,rows:[{...q.draft.rows[0],name:'详情底板'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=q.planning.state(p.id).draft;
 await assert.rejects(service.createAssemblyBatch(p.id,{operationId:'missing-target-assessment',pageId,listDigest:draft.digest,members:[{kind:'qualified-version',componentId:'C01',sourceComponentId:q.componentId,versionId:q.versionId}]}),/复用依据/);
 const batch=await service.createAssemblyBatch(p.id,{operationId:'reuse-batch',pageId,listDigest:draft.digest,confirmation:{productionReview:fixtureProductionReview(draft)},members:[{kind:'qualified-version',componentId:'C01',sourceComponentId:q.componentId,versionId:q.versionId,assessment}]});
 assert.equal(batch.members[0].kind,'qualified-version');assert.equal(batch.members[0].maxCalls,undefined);assert.equal(batch.members[0].requestId,undefined);assert.equal(batch.members[0].approvalId,undefined);
 const {advanceAssemblyBatch}=await import('../../src/editor/scene-assembly.js');let dispatched=0;
 await advanceAssemblyBatch(service,p.id,{batchId:batch.id},async()=>{dispatched++;});assert.equal(dispatched,0);
 const plan=await service.planAssembly(p.id,{batchId:batch.id,sourceReferenceId:q.ref.id,sourceSha256:q.ref.sha256,evidence:'对新目标布局单独观察',images:[{componentId:'C01',referenceBBox:[1,1,80,40],placement:{x:21,y:34,width:300,height:150},z:0,restoreMissing:true,evidence:'新页底板显示框'}],texts:[]});
 const result=await service.applyAssembly(p.id,{batchId:batch.id,planDigest:plan.digest,operationId:'apply-reuse'});
 assert.equal(result.state.qualified,1);assert.equal(result.state.status,'awaiting_layout_review');
 assert.deepEqual(result.project.pages[1].instances.map(n=>[n.versionId,n.x,n.y,n.width,n.height]),[[q.versionId,21,34,300,150]]);
 assert.deepEqual(result.project.componentGeneration,old.componentGeneration);assert.deepEqual(result.project.referencePlanning.approvals,old.referencePlanning.approvals);
 assert.deepEqual(result.project.pages[0],old.pages[0]);assert.deepEqual(await service.asset(p.id,q.versionId),q.png);
 assert.equal(result.project.pages[1].instances[0].reuse.source.versionId,q.versionId);
 assert.equal(result.project.pages[1].instances[0].reuse.usage,'reuse');
 const continuous=createContinuousCreation(service,q.planning),scope=continuous.inspect(p.id,pageId).scope;
 assert.deepEqual(scope.newComponentIds,[]);assert.deepEqual(scope.existingComponentIds,['C01']);assert.equal(scope.maxNewCalls,0);
 await service.reviewAssembly(p.id,{batchId:batch.id,pageDigest:result.state.pageDigest,status:'pass',reviewer:'受控目标页观察者',evidence:'独立检查新目标整屏'});
 assert.equal(service.assemblyState(p.id,batch.id).layout.status,'pass');
 await service.save(p.id);await service.open(p.id);assert.equal(service.assemblyState(p.id,batch.id).status,'complete');
 // 模拟旧已保存的明确合格版本引用，来源证据保留且尚无usage字段。
 delete service.current(p.id).pages[1].instances[0].reuse.usage;await service.save(p.id);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 try{const editor=await openEditorPage({origin,projectId:p.id});assert.match(editor.$('#component-library').querySelector('.library-usage').textContent,/使用 2 处.*复用 1 处/);assert.doesNotMatch(editor.$('#component-library').querySelector('.library-usage').textContent,/已有状态变体/);}
 finally{await new Promise(r=>{server.closeAllConnections();server.close(r);});}
 await assert.rejects(service.createAssemblyBatch(p.id,{operationId:'stolen-production',pageId,listDigest:draft.digest,members:[{componentId:'C01',approvalId:old.referencePlanning.approvals[0].id,maxCalls:1}]}),/用户批准/);
});
test('混合复用与新增清单只为新增成员建立独立正额度批准',async t=>{
 const f=await fixture(t),q=await qualified(f),{service,p}=f,page=(await service.createPage(p.id,{operationId:'mixed-page',name:'混合页面',width:512,height:512})).pages[1];
 const {context}=await q.planning.hooks.prepareRequest({text:'新页观察',context:{projectId:p.id,pageId:page.id,referenceIds:[q.ref.id],visualBasis:{mode:'uploaded',referenceId:q.ref.id}}});
 await q.planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:page.id,inputDigest:context.inputDigest,rows:[q.draft.rows[0],{id:'C02',name:'新图标',description:'蓝色星形，独立图标',outputType:'透明PNG',englishName:'new-star'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],observations:[{componentId:'C02',sourceReferenceId:q.ref.id,sourceSha256:q.ref.sha256,referenceBBox:[0,0,40,40],includes:'独立星形',excludes:'底板',evidence:'实际受控观察',observationMethod:'actual-image-review',status:'observed'}]}});
 const draft=q.planning.state(p.id).draft;
 await service.createAssemblyBatch(p.id,{operationId:'existing-reference',pageId:page.id,listDigest:draft.digest,members:[{kind:'qualified-version',componentId:'C01',sourceComponentId:q.componentId,versionId:q.versionId,assessment}]});
 const continuous=createContinuousCreation(service,q.planning),result=await continuous.create(p.id,{pageId:page.id,listDigest:draft.digest,productionReview:fixtureProductionReview(draft),componentIds:['C01','C02'],maxCalls:3,actor:'user',purpose:'production',stopCondition:'新图标三次内合格停止'});
 assert.equal(result.batch.members[0].kind,'qualified-version');assert.equal(result.batch.members[0].approvalId,undefined);assert.equal(result.batch.members[0].maxCalls,undefined);
 assert.equal(result.batch.members[1].maxCalls,3);assert.deepEqual(service.current(p.id).referencePlanning.approvals.at(-1).componentIds,['C02']);assert.equal(service.current(p.id).componentGeneration.tasks.length,1);
});
