import {fixtureProductionReview} from '../../test-support/production-review.js';
import { comparisonReview, fillVisualReview } from '../../test-support/visual-review.js';
import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createVisualDrafts } from '../../src/editor/visual-drafts.js';
import { createSceneRedesign } from '../../src/editor/scene-redesign.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t) {
 const root=await mkdtemp(join(tmpdir(),'ls-redesign-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'奖励界面',width:512,height:512});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await service.importPng(p.id,{name:'领取底板',bytes:png});
 await service.addText(p.id,{name:'按钮文案',content:'领取'});
 await service.addText(p.id,{name:'奖励数值',content:'100',role:'value'});
 const planning=createReferencePlanning(service),visual=createVisualDrafts(service,planning),redesign=createSceneRedesign(service,{visual,planning});
 return {root,service,p,planning,visual,redesign,png};
}
const proposal={operationId:'redesign-1',requirements:'卡片横排，暖色木质',scope:'当前页面的布局与外观探索，保留全部功能及普通文字',maxCalls:1,stopCondition:'取得一份视觉稿即停；失败或未知先核对'};
async function approved(f){const r=await f.redesign.propose(f.p.id,{...proposal,pageId:f.p.pages[0].id});await f.redesign.approve(f.p.id,{redesignId:r.id,digest:r.digest,actor:'user',evidence:'受控测试确认本次独立探索一次，非真实生图批准'});return f.redesign.state(f.p.id).versions[0];}

test('独立范围确认前只冻结原内容，确认后建立重设计版本并复用视觉稿账本，原页和原始素材保留',async t=>{
 const f=await fixture(t),source=structuredClone(f.service.current(f.p.id).pages[0]);
 const r=await f.redesign.propose(f.p.id,{...proposal,pageId:source.id});
 assert.equal(f.service.current(f.p.id).pages.length,1);
 assert.deepEqual(r.content.map(c=>[c.kind,c.content]),[['image','领取底板'],['text','领取'],['text','100']]);
 assert.deepEqual(r.sourcePage,source);
 await assert.rejects(f.redesign.approve(f.p.id,{redesignId:r.id,digest:'old',actor:'user',evidence:'测试'}),/范围.*变化/);
 const result=await f.redesign.approve(f.p.id,{redesignId:r.id,digest:r.digest,actor:'user',evidence:'受控测试独立确认'});
 const p=result.project,version=p.sceneRedesign.versions[0];
 assert.equal(p.pages.length,2);assert.deepEqual(p.pages[0],source);assert.notEqual(version.pageId,source.id);
 assert.match(p.visualDrafts.input.functions,/领取底板.*领取.*100/s);
 assert.equal(p.visualDrafts.approvals.length,1);assert.equal(p.visualDrafts.approvals[0].maxCalls,1);
 const again=await f.redesign.approve(f.p.id,{redesignId:r.id,digest:r.digest,actor:'user',evidence:'受控测试独立确认'});
 assert.equal(again.project.pages.length,2);assert.equal(again.project.visualDrafts.approvals.length,1);
 assert.deepEqual(await f.service.asset(f.p.id,source.instances[0].versionId),f.png);
 await f.service.save(f.p.id);await f.service.open(f.p.id);
 assert.deepEqual(f.redesign.state(f.p.id).versions[0].sourcePage,source);
});

test('直接调用视觉稿接口也不能改写冻结内容或扩大预算；源页改后撤销仍拒绝旧范围',async t=>{
 const f=await fixture(t),v=await approved(f),input=f.visual.state(f.p.id).input;
 await assert.rejects(f.visual.saveInput(f.p.id,{...input,functions:'只有背景'}),/冻结.*内容/);
 await assert.rejects(f.visual.approve(f.p.id,{inputDigest:input.digest,scope:proposal.scope,maxCalls:2,stopCondition:proposal.stopCondition,actor:'user',purpose:'production',authorizationEvidence:'伪造扩大'}),/独立.*预算/);
 await f.visual.approve(f.p.id,{inputDigest:input.digest,scope:proposal.scope,maxCalls:1,stopCondition:proposal.stopCondition,actor:'user',purpose:'production',authorizationEvidence:'相同范围重复确认'});
 assert.equal(f.visual.state(f.p.id).approvals.length,1);
 await f.service.transform(f.p.id,v.sourcePage.instances[0].id,{x:42},v.sourcePage.id);await f.service.undo(f.p.id);
 await assert.rejects(f.visual.hooks.prepareRequest({requestId:'stale-source',text:'生成',context:{projectId:f.p.id,pageId:v.pageId,inputDigest:input.digest,approvalId:v.visualApprovalId}}),/原页面版本已变化/);
 assert.equal(f.visual.state(f.p.id).attempts.length,0);
});
const hash=b=>createHash('sha256').update(b).digest('hex');
async function returnedVisual(f,v){
 const input=f.visual.state(f.p.id).input,record={requestId:'visual-redesign',text:'生成已批准重新设计视觉稿',...await f.visual.hooks.prepareRequest({requestId:'visual-redesign',text:'生成已批准重新设计视觉稿',context:{projectId:f.p.id,pageId:v.pageId,inputDigest:input.digest,approvalId:v.visualApprovalId}})};
 await f.visual.hooks.progressRequest(record,{result:{operation:'claim-dispatch',attemptId:record.context.attemptId,inputDigest:input.digest,parameters:record.context.parameters}});
 const raw=Buffer.from(JSON.stringify({fixture:f.png.toString('base64')}));await writeFile(record.context.storage.rawResultPath,raw,{flag:'wx'});
 const event={source:{host:'controlled',interface:'受控图片返回',responseId:'fixture'},result:{projectId:f.p.id,pageId:v.pageId,inputDigest:input.digest,requestDigest:record.context.requestDigest,attemptId:record.context.attemptId,rawResultPath:record.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/fixture',encoding:'base64',sha256:hash(f.png)}}};
 const result=await f.visual.hooks.completeRequest(record,event);
 return {candidateId:result.candidateId,inputDigest:input.digest,record,event};
}
async function selectVisual(f,v){const c=await returnedVisual(f,v);await f.redesign.confirmVisual(f.p.id,{redesignId:v.id,candidateId:c.candidateId,review:comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===c.candidateId)),contentIds:v.content.map(c=>c.id),evidence:'受控观察全部功能与普通文字',layoutEvidence:'受控确认新的布局与外观',actor:'user'});return c;}
test('显式再核对保留当前文字效果和布局，零调用继续原返回并保存独立核对记录',async t=>{
 const f=await fixture(t),v=await approved(f),c=await returnedVisual(f,v),frozen=structuredClone(v),ledger=structuredClone(f.visual.state(f.p.id));
 await f.service.updateText(f.p.id,v.content[1].id,{style:{fontWeight:700,color:'#ffcc00'}},v.sourcePage.id);
 await f.service.transform(f.p.id,v.content[0].id,{x:60},v.sourcePage.id);await f.service.undo(f.p.id);
 const currentPage=structuredClone(f.service.current(f.p.id).pages[0]);
 const selection={redesignId:v.id,candidateId:c.candidateId,review:comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===c.candidateId)),contentIds:v.content.map(c=>c.id),actor:'user',evidence:'受控对照',layoutEvidence:'确认新布局'};
 await assert.rejects(f.redesign.confirmVisual(f.p.id,selection),/原页面版本已变化/);
 const review=await f.redesign.reviewSource(f.p.id,{redesignId:v.id,candidateId:c.candidateId});
 assert.deepEqual(review.sourcePage,currentPage);assert.notEqual(review.sourceVersion,v.sourceVersion);
 const input={redesignId:v.id,operationId:'recheck-source-1',reviewDigest:review.digest,candidateId:c.candidateId,actor:'user',evidence:'逐项核对相同内容与具体素材版本，保留当前原页编辑并继续已有视觉稿'};
 const result=await f.redesign.reconcileSource(f.p.id,input);
 assert.deepEqual(result.project.pages[0],currentPage);assert.equal(result.project.sceneRedesign.versions[0].sourceReconciliations.length,1);
 assert.deepEqual(f.visual.state(f.p.id),ledger);
 const updated=result.project.sceneRedesign.versions[0],{sourceReconciliations,...original}=updated;
 assert.deepEqual(original,frozen);assert.equal(sourceReconciliations[0].originalDigest,frozen.digest);
 await f.redesign.reconcileSource(f.p.id,input);assert.equal(f.redesign.state(f.p.id).versions[0].sourceReconciliations.length,1);
 await assert.rejects(f.redesign.reconcileSource(f.p.id,{...input,evidence:'另一份输入'}),/操作标识/);
 await f.service.open(f.p.id);await f.redesign.confirmVisual(f.p.id,selection);
 assert.equal(f.visual.state(f.p.id).selection.candidateId,c.candidateId);assert.equal(f.visual.state(f.p.id).attempts.length,1);
 await f.service.transform(f.p.id,v.content[0].id,{x:70},v.sourcePage.id);
 await assert.rejects(f.redesign.confirmVisual(f.p.id,selection),/原页面版本已变化/);
});
test('真实面板再核对当前原页并明确保留编辑，陈旧审阅拒绝，继续同一已有视觉稿且无派发',async t=>{
 const f=await fixture(t),v=await approved(f),c=await returnedVisual(f,v),sent=[];
 await f.service.updateText(f.p.id,v.content[1].id,{style:{fontWeight:700}},v.sourcePage.id);await f.service.save(f.p.id);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控零调用边界',async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;await openCreationMode(page,'scene-redesign');
 await page.click('#redesign-explore');assert.ok($('#redesign-review-source'));assert.equal($('#redesign-confirm-source').disabled,true);
 await page.click('#redesign-review-source');assert.match($('#redesign-source-summary').textContent,/保留.*当前.*编辑.*0.*调用/);
 $('#redesign-source-keep').checked=true;$('#redesign-source-evidence').value='已对照当前原页并保留文字效果、位置，继续这一已有候选';
 await f.service.transform(f.p.id,v.content[0].id,{x:75},v.sourcePage.id);await f.service.save(f.p.id);
 await page.click('#redesign-confirm-source');assert.match($('#redesign-status').textContent,/原页或候选已变化/);
 await page.click('#redesign-review-source');$('#redesign-source-keep').checked=true;$('#redesign-source-evidence').value='已查看最新原页，保留当前位置和文字效果';
 await page.click('#redesign-confirm-source');assert.match($('#redesign-status').textContent,/当前原页编辑已保留/);await page.click('#redesign-explore');
 for(const label of $('#redesign-content-checks').children)label.querySelector('input').checked=true;
 $('#redesign-layout').checked=true;$('#redesign-evidence').value='已对照原页全部内容与已有候选的新布局';$('#visual-choice').value=c.candidateId;
 await f.visual.review(f.p.id,comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===($('#visual-choice').value||c?.candidateId))));await page.click('#redesign-confirm-visual');assert.equal(f.visual.state(f.p.id).selection.candidateId,c.candidateId);
 assert.equal(f.service.current(f.p.id).pages[0].instances[0].x,75);assert.equal(f.service.current(f.p.id).pages[0].instances[1].style.fontWeight,700);
 assert.equal(sent.length,0);assert.equal(f.visual.state(f.p.id).attempts.length,1);assert.equal(f.visual.state(f.p.id).approvals.length,1);
 await page.click('#visual-back');assert.equal($('#editor').hidden,false);
});
test('原页再核对拒绝内容和角色变化、其他页面候选以及被改写的原始素材',async t=>{
 const f=await fixture(t),v=await approved(f),c=await returnedVisual(f,v),input={redesignId:v.id,candidateId:c.candidateId};
 await f.service.updateText(f.p.id,v.content[1].id,{content:'立即领取'},v.sourcePage.id);
 await assert.rejects(f.redesign.reviewSource(f.p.id,input),/内容.*改变.*新方案/);
 await f.service.undo(f.p.id);await f.service.updateText(f.p.id,v.content[1].id,{role:'value'},v.sourcePage.id);
 await assert.rejects(f.redesign.reviewSource(f.p.id,input),/角色.*改变.*新方案/);await f.service.undo(f.p.id);
 const other=await fixture(t),otherVersion=await approved(other),otherCandidate=await returnedVisual(other,otherVersion);
 await assert.rejects(f.redesign.reviewSource(f.p.id,{...input,candidateId:otherCandidate.candidateId}),/本方案已实际返回/);
 const file=join(f.service.directory(f.p.id),'assets',v.sourceAssets[0].versionId+'.png');await writeFile(file,other.png.subarray(0,30));
 await assert.rejects(f.redesign.reviewSource(f.p.id,input),/摘要|PNG|图片/);
 assert.equal(f.redesign.state(f.p.id).versions[0].sourceReconciliations,undefined);
 assert.equal(f.visual.state(f.p.id).attempts.length,1);assert.equal(f.visual.state(f.p.id).approvals.length,1);
});
test('同组件切换到另一具体版本须审阅新方案，恢复原版本后仍需明确再核对',async t=>{
 const f=await fixture(t);await f.service.importPng(f.p.id,{name:'另一个素材版本',bytes:f.png});await f.service.save(f.p.id);
 // 准备含两个既有素材版本的工程输入，运行中的版本切换走公共命令。
 const file=join(f.service.directory(f.p.id),'project.json'),project=JSON.parse(await readFile(file,'utf8'));
 project.versions[1].componentId=project.versions[0].componentId;project.pages[0].instances.pop();await writeFile(file,JSON.stringify(project));await f.service.open(f.p.id);
 const v=await approved(f),c=await returnedVisual(f,v),target=v.sourcePage.instances[0],scope={pageId:v.sourcePage.id,instanceId:target.id};
 await f.service.restoreVersion(f.p.id,{...scope,operationId:'use-other-image',versionId:project.versions[1].id,targetVersion:f.service.instanceCandidates(f.p.id,scope).targetVersion});
 await assert.rejects(f.redesign.reviewSource(f.p.id,{redesignId:v.id,candidateId:c.candidateId}),/图片具体版本.*改变.*新方案/);
 await f.service.restoreVersion(f.p.id,{...scope,operationId:'use-original-image',versionId:target.versionId,targetVersion:f.service.instanceCandidates(f.p.id,scope).targetVersion});
 await assert.rejects(f.redesign.confirmVisual(f.p.id,{redesignId:v.id,candidateId:c.candidateId}),/原页面版本已变化/);
 const review=await f.redesign.reviewSource(f.p.id,{redesignId:v.id,candidateId:c.candidateId});assert.notEqual(review.sourceVersion,v.sourceVersion);
 assert.equal(f.redesign.state(f.p.id).versions[0].sourceReconciliations,undefined);
});
async function analyze(f,v,{missing=false}={}){
 const ref=f.visual.state(f.p.id).selection.referenceId;
 const {context}=await f.planning.hooks.prepareRequest({text:'受控观察新视觉稿',context:{projectId:f.p.id,pageId:v.pageId,referenceIds:[ref],visualBasis:{mode:'uploaded',referenceId:ref}}});
 const result={projectId:f.p.id,pageId:v.pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'领取底板',description:'领取底板完整按钮，排除领取、100普通文字',outputType:'透明PNG',englishName:'claim-base'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'},...(missing?[]:[{content:'100',classification:'variable',owner:'独立文字层'}])],artworkTexts:[],completions:[],ambiguities:[]};
 await f.planning.hooks.completeRequest({context},{result});return f.planning.state(f.p.id).draft;
}

test('其他页面分析后返回重新设计页，内容映射和清单确认继续绑定本页权威版本',async t=>{
 const f=await fixture(t),v=await approved(f);await selectVisual(f,v);const d=await analyze(f,v);
 const other=(await f.service.createPage(f.p.id,{operationId:'other-analysis-page',name:'另一页面',width:720,height:960})).pages.at(-1),ref=f.planning.state(f.p.id).references[0];
 const {context}=await f.planning.hooks.prepareRequest({text:'其他页独立观察',context:{projectId:f.p.id,pageId:other.id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await f.planning.hooks.completeRequest({context},{result:{projectId:f.p.id,pageId:other.id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'其他页装饰',description:'其他页面独立装饰',outputType:'透明PNG',englishName:'other-decoration'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const otherDigest=f.planning.state(f.p.id).draft.digest;
 await f.redesign.confirmPlan(f.p.id,{redesignId:v.id,listDigest:d.digest,images:[{contentId:v.content[0].id,componentId:'C01'}],evidence:'返回原重设计页逐项核对',actor:'user'});
 assert.equal(f.redesign.state(f.p.id).versions[0].planReview.listDigest,d.digest);assert.equal(f.planning.state(f.p.id).draft.digest,otherDigest);
 await f.service.save(f.p.id);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id});await page.$('#page-list').children[1].onclick();await openCreationMode(page,'scene-redesign');
 const mapping=page.$('#redesign-mapping');assert.equal(mapping.children.length,1);assert.equal(mapping.querySelector('select').value,'C01');assert.equal(mapping.querySelector('option').textContent,'领取底板');
 await page.click('#reference-button');page.$('#redesign-plan-evidence').value='实际页面返回后继续核对同一内容清单';await page.click('#redesign-confirm-plan');assert.match(page.$('#redesign-plan-status').textContent,/内容对应已确认/);
 assert.equal(f.redesign.state(f.p.id).versions[0].planReview.listDigest,d.digest);assert.equal(f.planning.state(f.p.id).draft.digest,otherDigest);
});
test('视觉稿及内容映射分别确认，普通文字缺失会定位并阻止从原规划接口绕过制作门槛',async t=>{
 const f=await fixture(t),v=await approved(f),c=await returnedVisual(f,v);
 await assert.rejects(f.visual.select(f.p.id,{...c,actor:'user',confirmationEvidence:'跳过内容审阅'}),/内容.*布局/);
 await assert.rejects(f.redesign.confirmVisual(f.p.id,{redesignId:v.id,candidateId:c.candidateId,review:comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===c.candidateId)),contentIds:[v.content[0].id],evidence:'未完整',layoutEvidence:'新布局',actor:'user'}),/领取|100/);
 await f.redesign.confirmVisual(f.p.id,{redesignId:v.id,candidateId:c.candidateId,review:comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===c.candidateId)),contentIds:v.content.map(c=>c.id),evidence:'已逐项对照',layoutEvidence:'已确认新布局',actor:'user'});
 const d=await analyze(f,v,{missing:true}),permission={digest:d.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格停止',actor:'user',purpose:'production'};
 await assert.rejects(f.planning.approve(f.p.id,permission),/内容.*清单/);
 await assert.rejects(f.redesign.confirmPlan(f.p.id,{redesignId:v.id,listDigest:d.digest,images:[{contentId:v.content[0].id,componentId:'C01'}],evidence:'核对新清单',actor:'user'}),/100/);
 await f.planning.revise(f.p.id,{...d,baseDigest:d.digest,ordinaryTexts:[...d.ordinaryTexts,{content:'100',classification:'variable',owner:'独立文字层'}]});
 const full=f.planning.state(f.p.id).draft;
 await f.redesign.confirmPlan(f.p.id,{redesignId:v.id,listDigest:full.digest,images:[{contentId:v.content[0].id,componentId:'C01'}],evidence:'逐项对照全部内容与组件边界',actor:'user'});
 assert.equal(f.planning.state(f.p.id).approvals.length,0);
 await f.planning.approve(f.p.id,{...permission,digest:full.digest});
 assert.equal(f.planning.state(f.p.id).approvals.length,1);
 assert.equal(f.visual.state(f.p.id).attempts.length,1);
});

async function planned(f,v){await selectVisual(f,v);const d=await analyze(f,v);await f.redesign.confirmPlan(f.p.id,{redesignId:v.id,listDigest:d.digest,images:[{contentId:v.content[0].id,componentId:'C01'}],evidence:'受控逐项内容确认',actor:'user'});await f.planning.approve(f.p.id,{digest:d.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'本件合格停止',actor:'user',purpose:'production'});return {d,a:f.planning.state(f.p.id).approvals.at(-1)};}
const style={fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2};
test('新分层版本经逐件与整屏验收才可采用，文字独立编辑、恢复原内容和重复操作均保持归属',async t=>{
 const f=await fixture(t),v=await approved(f),{d,a}=await planned(f,v),source=structuredClone(f.service.current(f.p.id).pages[0]);
 const generation=createComponentGeneration(f.service,{adapter:async()=>({path:f.planning.state(f.p.id).references.at(-1).path,sha256:hash(f.png),info:{controlled:true}})});
 const record={requestId:'component-redesign',text:'制作新布局组件',...await generation.hooks.prepareRequest({requestId:'component-redesign',text:'制作新布局组件',context:{projectId:f.p.id,pageId:v.pageId,approvalId:a.id,componentId:'C01',maxCalls:1}})};
 await generation.hooks.completeRequest(record,{result:{taskId:record.context.id},source:{host:'controlled',interface:'原skill合格交付边界替身',responseId:'component-redesign'}});
 const b=await f.service.createAssemblyBatch(f.p.id,{operationId:'redesign-batch',pageId:v.pageId,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d)},members:[{componentId:'C01',approvalId:a.id,maxCalls:1}]});
 await assert.rejects(f.redesign.adopt(f.p.id,{redesignId:v.id,batchId:b.id,actor:'user',evidence:'过早采用'}),/布局|装配/);
 const n=f.service.current(f.p.id).pages.find(p=>p.id===v.pageId).instances[0];
 const plan=await f.service.planAssembly(f.p.id,{batchId:b.id,sourceReferenceId:b.source.id,sourceSha256:b.source.sha256,evidence:'受控整图布局对照',images:[{componentId:'C01',instanceId:n.id,versionId:n.versionId,referenceBBox:[0,0,b.source.width,b.source.height],placement:{x:150,y:80,width:200,height:80},z:0,placeExisting:true,evidence:'受控确认新位置'}],texts:b.texts.map((m,i)=>({textRef:m.textRef,placement:{x:150,y:90+i*35,width:200,height:30},style,z:i+1,evidence:'受控确认普通文字独立'}))});
 const result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'redesign-assembly'});
 assert.equal(result.state.status,'awaiting_layout_review');
 const temporary=result.project.pages[1].instances.find(n=>n.type==='text');
 await f.service.updateText(f.p.id,temporary.id,{content:'被删改的关键文案'},v.pageId);
 await f.service.addText(f.p.id,{name:'无关人工文字',content:temporary.content,pageId:v.pageId});
 await assert.rejects(f.service.reviewAssembly(f.p.id,{batchId:b.id,pageDigest:f.service.assemblyState(f.p.id,b.id).pageDigest,status:'pass',reviewer:'受控整屏观察',evidence:'必须发现缺失'}),/普通文字.*领取/);
 await f.service.updateText(f.p.id,temporary.id,{content:temporary.content},v.pageId);
 await f.service.reviewAssembly(f.p.id,{batchId:b.id,pageDigest:f.service.assemblyState(f.p.id,b.id).pageDigest,status:'pass',reviewer:'受控整屏观察',evidence:'逐件合格与新布局对照'});
 const sent=[],{server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const ui=await openEditorPage({origin,projectId:f.p.id});await ui.$('#page-list').children.find(n=>n.dataset.pageId===v.pageId).onclick();await ui.click('#generation-button');
 assert.equal(ui.$('#redesign-adopt').disabled,false);ui.$('#redesign-adoption-evidence').value='受控用户确认新布局与全部分层内容';await ui.click('#redesign-adopt');assert.equal(sent.length,0);
 const adopted={project:f.service.current(f.p.id),pageId:v.pageId};
 assert.equal(adopted.pageId,v.pageId);assert.equal(adopted.project.sceneRedesign.versions[0].status,'adopted');
 assert.deepEqual(adopted.project.pages[0],source);assert.equal(adopted.project.pages[1].instances[0].x,150);
 const text=adopted.project.pages[1].instances.find(n=>n.type==='text');await f.service.updateText(f.p.id,text.id,{content:'立即领取'},v.pageId);
 assert.equal(f.service.current(f.p.id).pages[0].instances[1].content,'领取');
 await f.redesign.activate(f.p.id,{redesignId:v.id,version:'source'});
 const again=await f.redesign.activate(f.p.id,{redesignId:v.id,version:'redesign'});assert.equal(again.project.visualDrafts.selection.candidateId,v.visualReview.candidateId);
 const restored=await f.redesign.restoreSource(f.p.id,{redesignId:v.id,operationId:'restore-original'}),replay=await f.redesign.restoreSource(f.p.id,{redesignId:v.id,operationId:'restore-original'});
 assert.equal(restored.pageId,replay.pageId);assert.equal(replay.project.pages.length,3);assert.deepEqual(replay.project.pages[2].instances.map(n=>n.content).filter(Boolean),['领取','100']);
 await f.service.save(f.p.id);await f.service.open(f.p.id);assert.equal(f.redesign.state(f.p.id).versions[0].status,'adopted');
});

test('重复视觉稿完成回写只归档同一候选；切换原版本保留原输入清单，新版本依据可恢复',async t=>{
 const f=await fixture(t);await f.visual.saveInput(f.p.id,{pageId:f.p.pages[0].id,width:512,height:512,functions:'原页面领奖功能',visualRequirements:'原木质外观'});
 const sourceInput=structuredClone(f.visual.state(f.p.id).input),v=await approved(f),c=await returnedVisual(f,v);
 const duplicate=await f.visual.hooks.completeRequest(c.record,c.event);assert.equal(duplicate.candidateId,c.candidateId);assert.equal(f.visual.state(f.p.id).candidates.length,1);
 await f.redesign.confirmVisual(f.p.id,{redesignId:v.id,candidateId:c.candidateId,review:comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===c.candidateId)),contentIds:v.content.map(c=>c.id),actor:'user',evidence:'已对照全部内容',layoutEvidence:'已对照新布局'});
 const d=await analyze(f,v);await f.redesign.activate(f.p.id,{redesignId:v.id,version:'source'});
 assert.deepEqual(f.visual.state(f.p.id).input,sourceInput);assert.equal(f.planning.state(f.p.id).draft,null);
 await f.redesign.activate(f.p.id,{redesignId:v.id,version:'redesign'});assert.equal(f.planning.state(f.p.id).draft.digest,d.digest);assert.equal(f.visual.state(f.p.id).selection.candidateId,c.candidateId);
 assert.equal(f.visual.state(f.p.id).attempts.length,1);
});

test('真实编辑器入口冻结当前页，范围表单改变使确认失效，HTTP守卫保护内容，返回原页面可继续编辑',async t=>{
 const f=await fixture(t);const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控未调用队列',async submit(){throw new Error('此测试不派发生图');}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;
 assert.equal(!!$('#redesign-button'),false);
 await openCreationMode(page,'scene-redesign');assert.equal($('#editor').hidden,false);assert.equal($('#scene-redesign').hidden,false);
 $('#visual-requirements').value=proposal.requirements;$('#visual-scope').value=proposal.scope;$('#visual-budget').value='1';$('#visual-stop').value=proposal.stopCondition;
 await page.click('#visual-save-input');assert.match($('#redesign-content').children.map(n=>n.textContent).join(' '),/领取底板.*领取.*100/);
 $('#visual-budget').value='2';await page.click('#redesign-approve');assert.match($('#redesign-status').textContent,/重新审阅/);assert.equal(f.service.current(f.p.id).pages.length,1);
 $('#visual-budget').value='1';await page.click('#redesign-approve');assert.equal(f.service.current(f.p.id).pages.length,2);
 assert.match($('#redesign-status').textContent,/已确认|已保存/);
 const version=f.redesign.state(f.p.id).versions[0],visual=await returnedVisual(f,version);await page.click('#redesign-refresh');
 await page.click('#redesign-explore');await page.click('#visual-select');assert.equal($('#scene-redesign').hidden,false);
 for(const label of $('#redesign-content-checks').children)label.querySelector('input').checked=true;
 $('#redesign-layout').checked=true;$('#redesign-evidence').value='受控逐项对照原功能、文字与新的布局';$('#visual-choice').value=visual.candidateId;
 await f.visual.review(f.p.id,comparisonReview(f.visual.state(f.p.id).candidates.find(n=>n.id===visual.candidateId)));await page.click('#redesign-confirm-visual');assert.equal(f.visual.state(f.p.id).selection.candidateId,visual.candidateId);
 await analyze(f,version);await page.click('#redesign-refresh');await page.click('#reference-button');$('#redesign-plan-evidence').value='逐项核对实际组件清单';await page.click('#redesign-confirm-plan');assert.ok(f.redesign.state(f.p.id).versions[0].planReview);
 await openCreationMode(page,'scene-redesign');await page.click('#redesign-source');assert.equal(page.canvasSize().includes('512'),true);
 await page.click('#visual-back');await page.click('.instance');assert.ok($('#properties-form'));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)/)[1];
 const r=f.redesign.state(f.p.id).versions[0];await f.redesign.activate(f.p.id,{redesignId:r.id,version:'redesign'});
 const response=await fetch(`${origin}/api/projects/${f.p.id}/visual-input`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({pageId:r.pageId,width:512,height:512,functions:'删掉全部文字',visualRequirements:proposal.requirements})});
 assert.equal(response.status,409);assert.match((await response.json()).error,/冻结.*内容/);
 assert.equal(f.visual.state(f.p.id).attempts.length,1);
});

test('切换同一原页的已确认方案和待审草稿并重新进入时，提示与当前方案的确认记录一致',async t=>{
 const f=await fixture(t),confirmed=await approved(f);
 await f.redesign.activate(f.p.id,{redesignId:confirmed.id,version:'source'});
 const pending=await f.redesign.propose(f.p.id,{...proposal,pageId:confirmed.sourcePage.id,operationId:'redesign-2',requirements:'保留内容，探索竖排卡片'});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){throw new Error('查看方案不得派发');}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;
 await openCreationMode(page,'scene-redesign');
 const select=$('#redesign-version');
 async function choose(id){select.value=id;await select.onchange();await page.idle();}
 function check(version,pattern){
  assert.equal(select.value,version.id);assert.equal($('#visual-requirements').value,version.requirements);
  assert.equal($('#redesign-approve').disabled,!!version.approval);assert.match($('#redesign-status').textContent,pattern);
 }
 check(pending,/已冻结.*确认/);
 await choose(confirmed.id);check(confirmed,/已确认重新设计探索范围/);
 await page.click('#visual-back');await openCreationMode(page,'scene-redesign');check(confirmed,/已确认重新设计探索范围/);
 await choose(pending.id);check(pending,/已冻结.*确认/);
 assert.equal(f.service.current(f.p.id).visualDrafts.approvals.length,1);
});

test('受控HTTP返回未知或失败保留原请求和已用额度，预算耗尽不派发新调用，面板显示可恢复状态',async t=>{
 const f=await fixture(t),v=await approved(f),sent=[];const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控队列',async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const binding=(await call('/api/visual-codex/binding')).value,context={projectId:f.p.id,pageId:v.pageId,inputDigest:v.visualInput.digest,approvalId:v.visualApprovalId};
 const payload={requestId:'redesign-unknown',targetThreadId:binding.targetThreadId,text:'受控范围',context};
 assert.equal((await call('/api/visual-codex/requests',payload,{'X-LayerScene-Session':binding.sessionToken})).status,202);await new Promise(r=>setImmediate(r));
 const e=sent[0],callback=(status,result,error)=>call(new URL(e.callback.url).pathname,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,error},{Authorization:`Bearer ${e.callback.token}`});
 await callback('running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 await callback('unknown',undefined,'受控返回归属待核实');
 const blocked=await call('/api/visual-codex/requests',{...payload,requestId:'redesign-second'},{'X-LayerScene-Session':binding.sessionToken});assert.equal(blocked.status,400);assert.equal(sent.length,1);
 const page=await openEditorPage({origin,projectId:f.p.id});await openCreationMode(page,'scene-redesign');assert.match(page.$('#redesign-progress').textContent,/待核实|预算已用尽/);
 await page.click('#redesign-source');await page.click('#visual-back');assert.equal(page.$('#editor').hidden,false);
 await callback('failed',undefined,'受控核实为确定失败');
 await f.redesign.activate(f.p.id,{redesignId:v.id,version:'redesign'});
 const exhausted=await call('/api/visual-codex/requests',{...payload,requestId:'redesign-third'},{'X-LayerScene-Session':binding.sessionToken});assert.equal(exhausted.status,400);assert.match(exhausted.value.error,/预算/);assert.equal(sent.length,1);
});

test('探索确认保存失败可重试同一范围，原素材摘要变化会定位并保护版本恢复',async t=>{
 const f=await fixture(t),r=await f.redesign.propose(f.p.id,{...proposal,pageId:f.p.pages[0].id}),directory=f.service.directory(f.p.id),backup=directory+'-backup';
 await rename(directory,backup);await writeFile(directory,'受控文件系统故障');
 await assert.rejects(f.redesign.approve(f.p.id,{redesignId:r.id,digest:r.digest,actor:'user',evidence:'受控保存失败测试'}));
 await rm(directory);await rename(backup,directory);
 const retried=await f.redesign.approve(f.p.id,{redesignId:r.id,digest:r.digest,actor:'user',evidence:'受控保存失败测试'});
 assert.equal(retried.project.pages.length,2);assert.equal(retried.project.visualDrafts.approvals.length,1);assert.ok(retried.project.sceneRedesign.versions[0].visualApprovalId);
 const file=join(directory,'assets',r.sourcePage.instances[0].versionId+'.png');await writeFile(file,Buffer.from('受控原始素材损坏'));
 await assert.rejects(f.redesign.restoreSource(f.p.id,{redesignId:r.id,operationId:'bad-asset'}),/原素材.*摘要|领取底板/);
 assert.equal(f.service.current(f.p.id).pages.length,2);
});

test('重新设计面板的迟到版本响应不能改变另一个工程的当前页面和文字草稿',async t=>{
 const f=await fixture(t);await approved(f);
 const other=await f.service.create({name:'另一个创作工程',width:1280,height:720});await f.service.addText(other.id,{content:'另一个工程的内容'});await f.service.save(other.id);
 const {server}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:f.p.id}),{$}=page;
 await openCreationMode(page,'scene-redesign');const delayed=page.delayNextResponse({path:`/api/projects/${f.p.id}/activate-redesign`}),refresh=$('#redesign-draft').onclick();await delayed.arrived;
 await page.returnToProjects();const row=$('#projects').children.find(row=>row.children[0].textContent===other.name);await row.children[1].onclick();await page.idle();
 await page.click('.instance');$('#text-form').elements.content.value='另一个工程的草稿';$('#text-form').oninput({target:$('#text-form').elements.content});
 delayed.release();await refresh;await page.idle();
 assert.equal($('#project-title').textContent,other.name);assert.equal($('#text-form').elements.content.value,'另一个工程的草稿');assert.match($('.instance').className,/selected/);
});

test('重新设计使用同一创作模式和完整设置，切换只填草稿，明确保存及确认形成同一界面设计版本',async t=>{
 const f=await fixture(t),source=structuredClone(f.service.current(f.p.id).pages[0]),sent=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控创作边界',async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const requests=[];server.on('request',req=>requests.push({method:req.method,path:req.url}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;requests.length=0;
 await page.click('#visual-button');
 assert.ok($('#visual-creation-mode'),'同一创作表单提供设计模式');
 $('#visual-creation-mode').value='scene-redesign';await $('#visual-creation-mode').onchange();await page.idle();
 assert.equal($('#visual-drafts').hidden,false);assert.equal(!!$('#redesign-button'),false);assert.equal(!!$('#redesign-requirements'),false);
 assert.equal(requests.filter(r=>r.method==='POST').length,0);assert.equal(sent.length,0);assert.equal(f.service.current(f.p.id).pages.length,1);
 $('#visual-requirements').value=proposal.requirements;$('#visual-scope').value=proposal.scope;$('#visual-budget').value='1';$('#visual-stop').value=proposal.stopCondition;
 $('#visual-layout-control').value='change';$('#visual-layout-requirements').value='卡片横排，标题和领取区域分别保留';
 await page.click('#visual-save-input');
 assert.match($('#redesign-content').children.map(n=>n.textContent).join(' '),/领取底板.*领取.*100/);assert.equal(sent.length,0);
 $('#visual-budget').value='2';await page.click('#redesign-approve');assert.match($('#redesign-status').textContent,/重新审阅/);assert.equal(f.service.current(f.p.id).pages.length,1);
 $('#visual-budget').value='1';await page.click('#redesign-approve');
 const p=f.service.current(f.p.id),v=p.sceneRedesign.versions[0];
 assert.equal(p.pages.length,2);assert.deepEqual(p.pages[0],source);assert.equal(f.service.conversationState(p.id,{pageId:p.pages[1].id}).interfaceId,f.service.conversationState(p.id,{pageId:p.pages[0].id}).interfaceId);
 assert.equal(v.creationSettings.input.creationControls.layoutRequirements,'卡片横排，标题和领取区域分别保留');
 assert.equal(sent.length,0);assert.equal(p.visualDrafts.approvals.length,1);
 await page.click('#visual-submit');assert.equal(sent.length,1);const envelope=sent[0];
 assert.equal(envelope.context.input.creationControls.layoutRequirements,'卡片横排，标题和领取区域分别保留');assert.equal(envelope.context.pageId,v.pageId);
 const callback=async(status,result)=>{const response=await fetch(envelope.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${envelope.callback.token}`},body:JSON.stringify({requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status,response:'受控视觉稿返回',source:{host:'controlled',interface:'真实HTTP验收',responseId:envelope.requestId},result})});const body=await response.json();assert.ok(response.ok,JSON.stringify(body));return body;};
 await callback('running',{operation:'claim-dispatch',attemptId:envelope.context.attemptId,inputDigest:envelope.context.inputDigest,parameters:envelope.context.parameters});
 const raw=Buffer.from(JSON.stringify({fixture:f.png.toString('base64')}));await writeFile(envelope.context.storage.rawResultPath,raw,{flag:'wx'});
 await callback('completed',{projectId:p.id,pageId:v.pageId,inputDigest:envelope.context.inputDigest,requestDigest:envelope.context.requestDigest,attemptId:envelope.context.attemptId,rawResultPath:envelope.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/fixture',encoding:'base64',sha256:hash(f.png)}});await page.poll();
 const candidate=f.service.current(p.id).visualDrafts.candidates.at(-1);$('#visual-choice').value=candidate.id;await $('#visual-choice').onchange();await page.click('#visual-select');
 assert.equal(page.document.activeElement.id,'redesign-layout');assert.equal(f.service.current(p.id).visualDrafts.selection,null);
 for(const label of $('#redesign-content-checks').children)label.querySelector('input').checked=true;
 $('#redesign-layout').checked=true;$('#redesign-evidence').value='实际查看完整功能、普通文字与横排新布局';await fillVisualReview(page);await page.click('#redesign-confirm-visual');
 assert.equal(f.service.current(p.id).visualDrafts.selection.candidateId,candidate.id);assert.equal(sent.length,1);assert.equal(f.service.current(p.id).continuousCreation?.analyses.length??0,0);assert.deepEqual(f.service.current(p.id).pages[0],source);
 await page.click('#visual-back');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement.id,'project-more-toggle');
 const reopened=await openEditorPage({origin,projectId:f.p.id});await reopened.click('#visual-button');
 reopened.$('#visual-creation-mode').value='scene-redesign';await reopened.$('#visual-creation-mode').onchange();await reopened.idle();
 assert.match(reopened.$('#redesign-status').textContent,/视觉稿内容与新布局已确认/);
 assert.match(reopened.$('#redesign-content').children.map(n=>n.textContent).join(' '),/领取底板.*领取.*100/);assert.equal(sent.length,1);
});

async function openCreationMode(page,mode){await page.click('#visual-button');const select=page.$('#visual-creation-mode');select.value=mode;await select.onchange();await page.idle();}

test('重新设计无版本时只允许设置与保存，分析制作核对各归唯一主导航宿主',async t=>{
 const f=await fixture(t),sent=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const requests=[];server.on('request',req=>requests.push({method:req.method,path:req.url}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;requests.length=0;await openCreationMode(page,'scene-redesign');
 assert.equal(!!$('#redesign-open-plan'),false);assert.equal(!!$('#redesign-generate'),false);
 for(const id of ['redesign-approve','redesign-explore','redesign-confirm-visual','redesign-review-source','redesign-confirm-source','redesign-source','redesign-draft','redesign-restore'])assert.equal($('#'+id).disabled,true,id);
 for(const id of ['redesign-approve','redesign-explore','redesign-restore'])await page.click('#'+id);
 assert.equal(requests.filter(r=>r.method==='POST').length,0);assert.equal(sent.length,0);assert.equal(f.service.current(f.p.id).pages.length,1);
 const v=await approved(f);await selectVisual(f,v);await analyze(f,v);await f.service.save(f.p.id);
 await page.click('#visual-back');const reopened=await openEditorPage({origin,projectId:f.p.id});await reopened.$('#page-list').children.find(n=>n.dataset.pageId===v.pageId).onclick();await openCreationMode(reopened,'scene-redesign');const posts=requests.filter(r=>r.method==='POST').length;await reopened.click('#redesign-explore');assert.equal(requests.filter(r=>r.method==='POST').length,posts,'当前设计版本的候选步骤只定位，不重新保存或派发');await reopened.click('#reference-button');
 assert.ok(reopened.$('#reference-planning').querySelector('#redesign-mapping'));assert.equal(reopened.$('#redesign-confirm-plan').disabled,false);
 reopened.$('#redesign-plan-evidence').value='逐项核对当前清单保留功能图片及两项普通文字';await reopened.click('#redesign-confirm-plan');assert.ok(f.redesign.state(f.p.id).versions[0].planReview);
 await reopened.click('#generation-button');assert.ok(reopened.$('#component-generation').querySelector('#redesign-adopt'));assert.equal(reopened.$('#redesign-adopt').disabled,true);assert.equal(sent.length,0);
});

test('首次保存重新设计草稿在尚无设计页面与清单时成功反馈，源页清单不能充当新设计清单',async t=>{
 for(const withSourcePlan of [false,true]){
  const f=await fixture(t),source=structuredClone(f.service.current(f.p.id).pages[0]);let sourceDigest=null;
  if(withSourcePlan){await f.planning.upload(f.p.id,{name:'源页完整截图.png',role:'structure',png:f.png.toString('base64')});const reference=f.planning.state(f.p.id).references.at(-1),{context}=await f.planning.hooks.prepareRequest({text:'受控源页清单',context:{projectId:f.p.id,pageId:source.id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}});const returned=await f.planning.hooks.completeRequest({context},{result:{projectId:f.p.id,pageId:source.id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'源页领取底板',description:'源页的完整底板，排除领取、100普通文字',outputType:'透明PNG',englishName:'source-base'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});assert.equal(returned.status,'applied',JSON.stringify(returned));sourceDigest=f.planning.state(f.p.id).draft.digest;}
  await f.service.save(f.p.id);const sent=[],{server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
  const requests=[];server.on('request',req=>requests.push({method:req.method,path:req.url}));const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;requests.length=0;await openCreationMode(page,'scene-redesign');
  $('#visual-requirements').value='保留领取100与全部底板内容，探索新的左右组织布局';$('#visual-layout-requirements').value='仅审阅布局探索草稿，原页面与普通文字保持';
  await page.click('#visual-save-input');
  assert.doesNotMatch($('#visual-status').textContent,/Cannot read|读取.*失败|输入保留/);assert.match($('#visual-status').textContent,/已保存.*明确确认/);assert.match($('#redesign-status').textContent,/已冻结/);
  const saved=f.service.current(f.p.id),version=saved.sceneRedesign.versions.at(-1);assert.equal(version.pageId,undefined);assert.equal(version.workflow,undefined);assert.equal(saved.pages.length,1);assert.deepEqual(saved.pages[0],source);assert.equal(sent.length,0);
  assert.equal($('#redesign-mapping').children.length,0);assert.equal($('#redesign-confirm-plan').disabled,true);assert.equal($('#redesign-adopt').disabled,true);assert.match($('#redesign-plan-status').textContent,/先确认探索范围.*建立设计版本/);assert.doesNotMatch($('#redesign-plan-status').textContent,/已确认/);assert.equal(page.document.activeElement.id,'redesign-approve');
  assert.equal(f.planning.state(f.p.id).draft?.digest??null,sourceDigest);assert.equal(requests.filter(r=>r.method==='POST').length,1);assert.match(requests.find(r=>r.method==='POST').path,/redesign-proposal$/);
  await page.click('#visual-back');const reopened=await openEditorPage({origin,projectId:f.p.id});await openCreationMode(reopened,'scene-redesign');assert.doesNotMatch(reopened.$('#visual-status').textContent,/Cannot read/);assert.equal(reopened.$('#redesign-mapping').children.length,0);assert.equal(f.service.current(f.p.id).sceneRedesign.versions.length,1);assert.equal(sent.length,0);
 }
});
