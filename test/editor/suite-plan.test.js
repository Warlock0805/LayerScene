import {fixtureProductionReview} from '../../test-support/production-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createEditorServer } from '../../src/editor/server.js';
import { reviseSuiteDialogue, suiteDialogueRequest, validateSuiteDialogue } from '../../src/editor/dialogue-suite-planning.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, bindWorkflowChat, blockedWorkflowCapabilities, visible } from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
async function fixture(t, { qualified = true, reviewed = true, sourceDescription = '完整页面背景' } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ls-style-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let delivery, deliveryGate;
  const adapter = async request => {
    assert.equal(request.operation, 'delivery');
    if (deliveryGate) { const gate = deliveryGate; deliveryGate = null; gate.arrive(); await gate.wait; }
    if (!qualified) throw new Error('原skill审核未通过');
    return delivery;
  };
  const service = new ProjectService(root, { styleAdapter: adapter });
  const project = await service.create({ name: '风格定稿', width: 500, height: 250 });
  const id = project.id, pageId = project.pages[0].id, planning = createReferencePlanning(service);
  const png = await readFile(new URL('../fixtures/panel.png', import.meta.url));
  const uploaded = await planning.upload(id, { name: '界面.png', role: 'style', png: png.toString('base64') });
  const reference = uploaded.referencePlanning.references[0];
  delivery = { path: reference.path, sha256: reference.sha256, info: { controlled: true }, summary: { qualification: { all_qualified: true } } };
  const { context } = await planning.hooks.prepareRequest({ text: '观察', context: { projectId: id, pageId, referenceIds: [reference.id], visualBasis: { mode: 'uploaded', referenceId: reference.id } } });
  await planning.hooks.completeRequest({ context }, { result: { projectId: id, pageId, inputDigest: context.inputDigest, rows: [{ id: 'C01', name: '背景', description: sourceDescription, outputType: '单图', englishName: 'background' }], ordinaryTexts: [], artworkTexts: [], completions: [], ambiguities: [] } });
  const draft = planning.state(id).draft;
  await planning.approve(id, { digest: draft.digest, componentIds: ['C01'], route: 'transparent-first-v3', maxCalls: 1, stopCondition: '合格停止', actor: 'user', purpose: 'production' });
  const approval = planning.state(id).approvals[0];
  const generation = createComponentGeneration(service, { adapter: async () => delivery });
  const request = { requestId: 'style-fixture', text: '制作', context: { projectId: id, pageId, approvalId: approval.id, componentId: 'C01', maxCalls: 1 } };
  const record = { ...request, ...await generation.hooks.prepareRequest(request) };
  const result = await generation.hooks.completeRequest(record, { result: { taskId: record.context.id } });
  const batch = await service.createAssemblyBatch(id, { operationId: 'style-batch', pageId, listDigest: draft.digest, confirmation: { productionReview: fixtureProductionReview(draft) }, members: [{ componentId: 'C01', approvalId: approval.id, maxCalls: 1 }] });
  const plan = await service.planAssembly(id, { batchId: batch.id, sourceReferenceId: reference.id, sourceSha256: reference.sha256, evidence: '受控布局观察', images: [{ componentId: 'C01', instanceId: result.binding.instanceId, versionId: result.binding.versionId, referenceBBox: [0, 0, reference.width, reference.height], placement: { x: 0, y: 0, width: 500, height: 250, rotation: 0 }, z: 0, evidence: '明确整图关联' }], texts: [] });
  await service.applyAssembly(id, { batchId: batch.id, planDigest: plan.digest, operationId: 'style-place' });
  const state = service.assemblyState(id, batch.id);
  if (reviewed) await service.reviewAssembly(id, { batchId: batch.id, pageDigest: state.pageDigest, status: 'pass', reviewer: '受控全屏观察', evidence: '受控完整页面与参考核对' });
  const input = { operationId: 'style-finalize', pageId, batchId: batch.id, pageDigest: state.pageDigest, name: '海岛风格', rules: { palette: '青绿与暖金', shape: '圆角雕花边框', material: '木纹与磨砂金属', effects: '柔和投影' }, confirmation: { actor: 'user', purpose: 'production', confirmed: true, evidence: '受控测试中的明确用户操作' } };
  return { root, service, id, pageId, batch, png, reference, input, binding: result.binding, adapter, blockNextInspection() { let arrive, release; const arrived = new Promise(r => arrive = r), wait = new Promise(r => release = r); deliveryGate = { arrive, wait }; return { arrived, release }; } };
}

async function formal(t, options) {
 const f=await fixture(t,options); f.style=(await f.service.finalizeStyle(f.id,f.input)).version; return f;
}
const scopeInput=f=>({operationId:'suite-scope',styleVersionId:f.style.id,sourceMode:'page-list',pages:[{name:'奖励领取成功',width:512,height:512},{name:'奖励预览',width:512,height:512}]});
test('明确页面列表可保存修订、确认冻结和重开，规划与画布分别保留',async t=>{
 const f=await formal(t),original=structuredClone(f.service.current(f.id).pages);
 const draft=await f.service.saveSuiteScope(f.id,scopeInput(f));
 assert.equal(draft.scope.confirmation,null);
 assert.deepEqual(draft.scope.pages.map(p=>p.name),['奖励领取成功','奖励预览']);
 await assert.rejects(f.service.confirmSuiteScope(f.id,{scopeDigest:draft.scope.digest,confirmed:false}),/确认/);
 const frozen=await f.service.confirmSuiteScope(f.id,{scopeDigest:draft.scope.digest,confirmed:true});
 assert.equal(frozen.scope.confirmation.confirmed,true);
 const revised=await f.service.saveSuiteScope(f.id,{...scopeInput(f),operationId:'suite-revise',baseDigest:frozen.scope.digest,pages:[...frozen.scope.pages,{name:'关卡选择',width:512,height:512}]});
 assert.equal(revised.scope.confirmation,null);
 assert.equal(revised.scope.pages[0].id,frozen.scope.pages[0].id);
 await assert.rejects(f.service.confirmSuiteScope(f.id,{scopeDigest:frozen.scope.digest,confirmed:true}),/范围已变化/);
 await f.service.undo(f.id);
 assert.deepEqual(f.service.current(f.id).suitePlanning.scope,revised.scope);
 await f.service.open(f.id);
 const reopened=await f.service.suiteState(f.id);
 assert.equal(reopened.scope.pages.length,3);
 assert.equal(reopened.scopes.length,2);
 assert.deepEqual(f.service.current(f.id).pages,original);
 assert.equal(f.service.current(f.id).suitePlanning.versions.length,0);
});
async function network(t,f,{timeoutMs=120000,transport,routing=false}={}) {
 const envelopes=[]; const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,bindingOptions:{openClient:async()=>({status:'opened'})},codex:{routing,...(routing?blockedWorkflowCapabilities:{}),threadId:'00000000-0000-0000-0000-000000000001',timeoutMs,transport:transport??{name:'受控整套规划外部队列',async submit(e){envelopes.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)/)[1];
 const call=async(path,body,headers={})=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,value:await response.json()};};
 return {server,origin,envelopes,call,base:`/api/projects/${f.id}`};
}
async function freeze(f,n) {
 const d=await n.call(n.base+'/suite-scope',scopeInput(f)); assert.equal(d.status,200);
 const r=await n.call(n.base+'/suite-confirm-scope',{scopeDigest:d.value.scope.digest,confirmed:true});assert.equal(r.status,200);return r.value.scope;
}
async function requestPlan(n,scope,extra={}) {
 const r=await n.call(n.base+'/suite-request',{phase:'components',scopeDigest:scope.digest,instructions:'正式基准原版复用，标题、按钮文字和数量独立；只规划',...extra});
 await new Promise(r=>setImmediate(r)); return r;
}
const assessment={shape:'原版完整连续造型',function:'作为奖励区域底板',fixedContent:'原版无固定文案',color:'沿用基准颜色',material:'沿用基准材质',state:'原版常态',evidence:'受控外部观察：具体原图与源规格对照'};
function planResult(f,e) {
 return {projectId:f.id,inputDigest:e.context.inputDigest,scopeDigest:e.context.scopeDigest,styleVersionId:f.style.id,styleDigest:f.style.digest,pages:e.context.pages.map(p=>({pageId:p.id,rows:[{id:'C01',name:'背景',description:'完整原版背景，排除标题“奖励”和按钮“领取”及动态数量“100”',outputType:'单图',englishName:'reward-background'}],ordinaryTexts:[{content:'奖励',classification:'fixed',owner:'独立文字层'},{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]})),mapping:e.context.pages.map(p=>({pageId:p.id,componentId:'C01',kind:'reuse',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,assessment})),stateSuggestions:[{pageId:e.context.pages[0].id,componentId:'C01',state:'disabled',reason:'如需禁用时可另行评估'}]};
}
async function callback(n,e,result,status='completed') {
 return n.call(`/api/suite-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,...(status==='completed'?{response:'受控整套规划结果',source:{host:'controlled',interface:'test external queue',responseId:e.requestId},result}:{error:'受控外部失败'})},{Authorization:`Bearer ${e.callback.token}`});
}
test('逐页规划只认直接排除的完整文案，支持引号、括号和多项列举',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const cases=[
  {description:'绘制“签到奖励”，排除边框。',contents:['签到奖励'],valid:false},
  {description:'底板；排除边框和绘制“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'底板；排除“签到奖励”的边框。',contents:['签到奖励'],valid:false},
  {description:'底板（说明，排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'底板（（（（（背景）））））；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'图标；排除标题“签到奖励”，仅限其边框；保留标题字样。',contents:['签到奖励'],valid:false},
  {description:'绘制“签到奖励”；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'绘制签到奖励；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'绘制说明：奖励翻倍。排除“说明：奖励翻倍”。',contents:['说明：奖励翻倍'],valid:false},
  {description:'保留说明：奖励翻倍。排除“奖励翻倍”。',contents:['奖励翻倍'],valid:false},
  {description:'背景；保留签到奖励和补签记录；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'保留签到奖励和返回（居中）；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'保留签到奖励（居中）和返回；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'保留签到奖励(居中)；排除“签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'保留标题（居中）；排除“标题”。',contents:['标题'],valid:false},
  {description:'排除“签到奖励”和返回（居中）。',contents:['签到奖励'],valid:false},
  {description:'背景；包含标题“活动规则”、按钮领取以及补签记录；排除“补签记录”。',contents:['补签记录'],valid:false},
  {description:'底板；排除标题“每日签到奖励”。',contents:['签到奖励'],valid:false},
  {description:'底板；排除“连续 2 天”。',contents:['连续2天'],valid:false},
  {description:'底板；去除“奖励，详情！”。',contents:['奖励，详情！'],valid:true},
  {description:'底板，排除标题“奖励”和按钮“领取”及动态数量“100”。',contents:['奖励','领取','100'],valid:true},
  {description:'底板；排除标题“奖励”，按钮“领取”，说明「日期，详情」。',contents:['奖励','领取','日期，详情'],valid:true},
  {description:'底板；不包含普通标题（签到奖励，‘补签记录’）以及按钮文案（“返回”）。',contents:['签到奖励','补签记录','返回'],valid:true},
  {description:'底板；排除说明：奖励翻倍。',contents:['说明：奖励翻倍'],valid:true},
  {description:'底板；排除说明：奖励翻倍。',contents:['奖励翻倍'],valid:true},
  {description:"底板；排除标题 'Boss's emblem'。",contents:["Boss's emblem"],valid:true},
  {description:"底板；排除标题'领取'和'返回'。",contents:['领取','返回'],valid:true},
  {description:'保留返回（居中）和补签记录；排除“签到奖励”。',contents:['签到奖励'],valid:true},
  {description:'Café’s menu 金色纹饰；排除“领取”。',contents:['领取'],valid:true},
  {description:'金色‘边缘’纹饰；排除‘Cafe\u0301’s menu’和‘领取’。',contents:['Cafe\u0301’s menu','领取'],valid:true},
 ];
 for(const {description,contents,valid} of cases)await t.test(description,async()=>{
  assert.equal((await requestPlan(n,scope,{instructions:description,requestRevision:contents.join('、')})).status,200);
  const e=n.envelopes.at(-1),result=planResult(f,e),page=result.pages[0];
  page.rows[0].description=description;
  page.ordinaryTexts=contents.map(content=>({content,classification:'fixed',owner:'独立文字层'}));
  result.mapping[0]={...result.mapping[0],kind:'new',sharedKey:'page-base',reason:'该页需新增底板'};
  delete result.mapping[0].sourceComponentId;
  delete result.mapping[0].versionId;
  assert.equal((await callback(n,e,result)).value.application.status,'applied');
  const {draft}= (await n.call(n.base+'/suite-state')).value;
  if(valid){
   assert.deepEqual(draft.issues,[]);
   assert.deepEqual(draft.pages[0].ordinaryTexts,page.ordinaryTexts);
  }else{
   assert.equal(draft.issues[0]?.pageId,page.pageId);
  assert.match(draft.issues[0].message,/明确排除|引号或括号/);
  }
 });
});
test('冻结来源的词内英文撇号在复用与跨页共用规格中按原样保留',async t=>{
 const sourceDescription="Boss's emblem，金色纹饰";
 const f=await formal(t,{sourceDescription}),n=await network(t,f),scope=await freeze(f,n);
 await requestPlan(n,scope);
 const e=n.envelopes.at(-1),result=planResult(f,e);
 for(const page of result.pages){
  page.rows[0].description='沿用金色纹饰';
  page.ordinaryTexts=[];
 }
 const response=await callback(n,e,result);
 assert.equal(response.value.application.status,'applied',JSON.stringify(response.value.application));
 const {plan}= (await n.call(n.base+'/suite-export')).value;
 assert.deepEqual(plan.pages.map(page=>page.rows[0].description),[sourceDescription,sourceDescription]);
 assert.equal(plan.sharedResources[0].row.description,sourceDescription);
 assert.equal(plan.mapping[1].source.versionId,f.binding.versionId);
});
test('近长度上限的重复开引号无排除证据，成对长引文可通过',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const ordinary={content:'签到奖励',classification:'fixed',owner:'独立文字层'};
 await requestPlan(n,scope);
 const e=n.envelopes.at(-1),result=planResult(f,e),[bad,good]=result.pages;
 bad.rows[0].description='“'.repeat(9999);
 bad.ordinaryTexts=[];
 good.rows=Array.from({length:200},(_,index)=>({
  id:'C'+String(index+1).padStart(2,'0'),name:'底板',englishName:'board-'+index,outputType:'单图',
  description:'视觉引文“'+ '“'.repeat(9960)+'”；排除“签到奖励”。'
 }));
 good.ordinaryTexts=[ordinary];
 result.mapping=[result.mapping[0],...good.rows.map(row=>({pageId:good.pageId,componentId:row.id,
  kind:'new',sharedKey:row.englishName,reason:'按独立底板制作'}))];
 assert.equal((await callback(n,e,result)).value.application.status,'applied');
 const {draft}=(await n.call(n.base+'/suite-state')).value;
 assert.deepEqual(draft.pages.map(page=>page.pageId),[good.pageId]);
 assert.equal(draft.pages[0].rows.length,200);
 assert.equal(draft.issues[0].pageId,bad.pageId);
 assert.match(draft.issues[0].message,/引号或括号/);
});
test('不确定普通文字需要同页逐字证据和受影响图片，歧义随有效清单重开导出',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const content='〈签到奖励文案〉';
 const cases=[
  {name:'仅有图标轮廓歧义',ambiguity:{componentIds:['C02'],question:'奖励图标采用哪种物品轮廓？'}},
  {name:'文案引用不完整',ambiguity:{componentIds:['C01'],question:'签到奖励文案的完整内容是什么？',textContents:['签到奖励文案']}},
  {name:'图片在本页但与该文案无关',ambiguity:{componentIds:['C02'],question:'签到奖励文案的完整内容是什么？',textContents:[content]}},
  {name:'同页完整文案与相关图片',valid:true,ambiguity:{componentIds:['C01'],question:'签到奖励文案的完整内容是什么？',textContents:[content]}},
 ];
 for(const {name,valid,ambiguity} of cases)await t.test(name,async()=>{
  assert.equal((await requestPlan(n,scope,{instructions:name})).status,200);
  const e=n.envelopes.at(-1),result=planResult(f,e),page=result.pages[0];
  page.rows[0].description='完整页面背景。排除“〈签到奖励文案〉”。';
  page.rows.push({id:'C02',name:'奖励图标',description:'奖励物品轮廓',outputType:'透明PNG',englishName:'reward-icon'});
  page.ordinaryTexts=[{content,classification:'uncertain',owner:'独立文字层'}];
  page.ambiguities=[ambiguity];
  result.mapping.push({pageId:page.pageId,componentId:'C02',kind:'new',sharedKey:'reward-icon',reason:'本页需要奖励图标'});
  assert.equal((await callback(n,e,result)).value.application.status,'applied');
  const {draft}=(await n.call(n.base+'/suite-state')).value;
  if(!valid){
   assert.equal(draft.issues[0]?.pageId,page.pageId);
   assert.match(draft.issues[0].message,/文字.*歧义/);
   return;
  }
  assert.deepEqual(draft.issues,[]);
  assert.equal(draft.status,'partial');
  assert.deepEqual(draft.pages[0].ordinaryTexts,page.ordinaryTexts);
  assert.deepEqual((await n.call(n.base+'/open',{})).value.suitePlanning.draft.pages[0].ambiguities,[ambiguity]);
  const {files}=(await n.call(n.base+'/suite-export')).value;
  assert.deepEqual(JSON.parse(files['suite-plan.json']).pages[0].ambiguities,[ambiguity]);
 });
});
test('复用与已有状态版本共用冻结五列，逐页只追加当前页的普通文字排除',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 assert.equal((await requestPlan(n,scope)).status,200);
 const e=n.envelopes.at(-1),result=planResult(f,e),sourceRow=e.context.style.components[0].row;
 const [first,second]=result.pages;
 first.rows[0]={...first.rows[0],description:'改成全紫色；排除边框。排除“签到奖励”。'};
 second.rows[0]={...second.rows[0],name:'补签背景的已确认状态',englishName:'history-background',description:'此页另有红色边框。去除标题（“补签记录”）。'};
 first.ordinaryTexts=[{content:'签到奖励',classification:'fixed',owner:'独立文字层'}];
 second.ordinaryTexts=[{content:'补签记录',classification:'fixed',owner:'独立文字层'}];
 result.mapping[1].kind='state-variant';
 result.mapping[1].assessment={...assessment,state:'以绑定的具体版本用于补签记录状态'};
 assert.equal((await callback(n,e,result)).value.application.status,'applied');
 const {draft}=(await n.call(n.base+'/suite-state')).value;
 assert.deepEqual(draft.issues,[]);
 assert.deepEqual(draft.sharedResources[0].row,sourceRow);
 assert.deepEqual(draft.sharedResources[0].uses,[{pageId:first.pageId,componentId:'C01'},{pageId:second.pageId,componentId:'C01'}]);
 assert.deepEqual(draft.mapping.map(item=>item.source.row),[sourceRow,sourceRow]);
 assert.equal(draft.mapping[1].kind,'state-variant');
 assert.equal(draft.mapping[1].assessment.state,'以绑定的具体版本用于补签记录状态');
 assert.deepEqual(draft.pages.map(page=>page.rows[0].description),[
  '完整页面背景。排除“签到奖励”。','完整页面背景。排除“补签记录”。'
 ]);
 assert.equal(draft.pages[1].rows[0].name,'补签背景的已确认状态');
 assert.equal(draft.pages[1].rows[0].englishName,'history-background');
 const revised=structuredClone(draft);
 revised.pages[1].rows[0].outputType='透明PNG';
 const saved=await n.call(n.base+'/suite-revise',{...revised,baseDigest:draft.digest});
 assert.equal(saved.status,200);
 assert.match(saved.value.draft.issues[0].message,/相同输出类型/);
 assert.deepEqual(saved.value.draft.pages[1],draft.pages[1]);
 const reopened=(await n.call(n.base+'/open',{})).value.suitePlanning;
 assert.deepEqual(reopened.versions[0],draft);
 assert.deepEqual(reopened.draft.sharedResources[0].row,sourceRow);
 const {files}=(await n.call(n.base+'/suite-export')).value;
 assert.match(files['pages/01-components.md'],/排除“签到奖励”/);
 assert.match(files['pages/02-components.md'],/排除“补签记录”/);
 assert.doesNotMatch(files['pages/02-components.md'],/签到奖励|红色边框/);
 assert.deepEqual(JSON.parse(files['suite-plan.json']).sharedResources[0].row,sourceRow);
});
async function legacySuiteDraft(f,n,scope,{dialogue=false,legacyDescription='底板（说明，排除“签到奖励”。'}={}) {
 await requestPlan(n,scope);
 const e=n.envelopes.at(-1),result=planResult(f,e);
 for(const [index,page] of result.pages.entries()){
  result.mapping[index]={pageId:page.pageId,componentId:'C01',kind:'new',sharedKey:'base-'+index,reason:'规划新增底板'};
 }
 assert.equal((await callback(n,e,result)).value.application.status,'applied');
 const {maxCalls,productionAuthorized,...state}=(await n.call(n.base+'/suite-state')).value;
 const draft=structuredClone(state.draft),old=draft.pages[0];
 old.rows[0].description=legacyDescription;
 old.rows[0].englishName='legacy-base';
 old.ordinaryTexts=[{content:'签到奖励',classification:'uncertain',owner:'独立文字层'}];
 old.ambiguities=[{componentIds:['C01'],question:'底板如何描边？'}];
 draft.sharedResources[0].row=structuredClone(old.rows[0]);
 const projectDialogue={tasks:[],revisions:[],heads:{}};
 if(dialogue){
  const id='legacy-suite-review';
  draft.dialogueRevisionId=id;
  draft.dependencies=[{resourceKey:'new:base-1',requires:['new:base-0'],reason:'原有依赖理由'}];
  const context={projectId:f.id,pageId:f.pageId};
  projectDialogue.tasks.push({id,kind:'ui-suite-planning',context,suite:{phase:'components',scope,style:e.context.style}});
  projectDialogue.revisions.push({id,taskId:id,lineageId:id,context,result:draft});
  projectDialogue.heads[id]=id;
 }
 const {digest,createdAt,basis,...body}=draft;
 draft.digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
 await f.service.save(f.id,{projectDialogue,suitePlanning:{...state,draft,versions:[draft]}});
 return draft;
}
test('局部失败仅回退到通过现行校验的页，旧快照重开后仍可查',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const legacy=await legacySuiteDraft(f,n,scope);
 assert.equal((await requestPlan(n,scope,{requestRevision:'legacy-fallback'})).status,200);
 const e=n.envelopes.at(-1),result=planResult(f,e);
 result.pages[0]={pageId:legacy.pages[0].pageId,status:'failed',error:'本页未返回清单'};
 assert.equal((await callback(n,e,result)).value.application.status,'applied');
 const reopened=(await n.call(n.base+'/open',{})).value.suitePlanning;
 assert.deepEqual(reopened.versions[0],legacy);
 assert.deepEqual(reopened.draft.pages.map(page=>page.pageId),[legacy.pages[1].pageId]);
 assert.match(reopened.draft.issues[0].message,/本页未返回清单.*历史/);
 assert.equal(reopened.draft.mapping.some(item=>item.pageId===legacy.pages[0].pageId),false);
 const {files,plan}= (await n.call(n.base+'/suite-export')).value;
 assert.deepEqual(plan.pages.map(page=>page.pageId),[legacy.pages[1].pageId]);
 assert.equal(Object.keys(files).length,2);
});
test('新通过的共用规格优先，冲突的旧回退页只保留历史和局部失败',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 await requestPlan(n,scope);
 const e=n.envelopes.at(-1),result=planResult(f,e),[a,b]=result.pages;
 for(const page of result.pages){
  page.rows[0].description='蓝色底板';
  page.ordinaryTexts=[];
 }
 result.mapping=result.pages.map(page=>({pageId:page.pageId,componentId:'C01',kind:'new',sharedKey:'shared',reason:'共用底板'}));
 a.rows.push({id:'C02',name:'边框',description:'独立边框',outputType:'透明PNG',englishName:'page-border'});
 result.mapping.unshift({pageId:a.pageId,componentId:'C02',kind:'new',sharedKey:'page-border',reason:'A 页专属边框'});
 assert.equal((await callback(n,e,result)).value.application.status,'applied');
 const {draft:old}=(await n.call(n.base+'/suite-state')).value;
 assert.equal((await requestPlan(n,scope,{requestRevision:'green-shared-base'})).status,200);
 const next=n.envelopes.at(-1);
 const revised={...planResult(f,next),pages:[{pageId:a.pageId,status:'failed',error:'A 页未完成'},
  {...b,rows:[{...b.rows[0],description:'绿色底板'}]}],mapping:[result.mapping.find(item=>item.pageId===b.pageId)],stateSuggestions:[]};
 const response=await callback(n,next,revised);
 assert.equal(response.value.application.status,'applied',JSON.stringify(response.value.application));
 const saved=(await n.call(n.base+'/open',{})).value.suitePlanning;
 assert.deepEqual(saved.versions[0],old);
 assert.deepEqual(saved.draft.pages.map(page=>page.pageId),[b.pageId]);
 assert.equal(saved.draft.issues[0].pageId,a.pageId);
 assert.match(saved.draft.issues[0].message,/A 页未完成.*共用.*历史/);
 const {plan,files}=(await n.call(n.base+'/suite-export')).value;
 assert.deepEqual(plan.sharedResources.map(item=>[item.key,item.row.description,item.uses]),[
  ['new:shared','绿色底板',[{pageId:b.pageId,componentId:'C01'}]]
 ]);
 assert.match(files['pages/01-components.md'],/绿色底板/);
});
test('仅修订依赖理由允许保留未改动的旧文案快照，导出及制作顺序采用通过校验的资源',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const legacy=await legacySuiteDraft(f,n,scope,{dialogue:true});
 const revise=async (base, reason,operationId)=>{
  const result={pages:base.pages,mapping:base.mapping,stateSuggestions:base.stateSuggestions,
   dependencies:[{resourceKey:'new:base-1',requires:['new:base-0'],reason}]};
  const changed=await n.call(n.base+'/project-dialogue/revise',{operationId,sourceRevisionId:base.dialogueRevisionId,
   baseDigest:base.digest,result});
  assert.equal(changed.status,200,JSON.stringify(changed.value));
  return changed.value.draft;
 };
 const draft=await revise(legacy,'仅补上复用关系说明','legacy-suite-edit');
 assert.deepEqual(draft.issues,[]);
 assert.deepEqual(draft.pages.map(page=>page.pageId),[legacy.pages[1].pageId]);
 assert.deepEqual(draft.retainedPages.map(item=>item.page),[legacy.pages[0]]);
 assert.deepEqual(draft.dependencies,[]);
 assert.deepEqual(draft.productionOrder,[]);
 assert.equal(draft.retainedDependencies[0].reason,'仅补上复用关系说明');
 const next=await revise(draft,'更新依赖说明并保留历史','legacy-suite-edit-again');
 assert.deepEqual(next.retainedPages,draft.retainedPages);
 assert.equal(next.retainedDependencies[0].reason,'更新依赖说明并保留历史');
 const production=await n.call(n.base+'/project-dialogue/production',{
  operationId:'legacy-suite-make',revisionId:next.dialogueRevisionId,pageId:f.pageId,kind:'visual',source:'result-button',
  suite:{suitePageId:legacy.pages[0].pageId,planDigest:next.digest,expectedPageDigest:'0'.repeat(64),expectedInterfaceVersionId:null}
 });
 assert.equal(production.status,409);
 assert.match(JSON.stringify(production.value),/整套方案版本或规划页已变化/);
 const cold=(await n.call(n.base+'/open',{})).value.suitePlanning;
 assert.deepEqual(cold.versions[0],legacy);
 assert.deepEqual(cold.draft,next);
 const exported=(await n.call(n.base+'/suite-export')).value.plan;
 assert.deepEqual(exported.pages.map(page=>page.pageId),[legacy.pages[1].pageId]);
 assert.deepEqual(exported.retainedPages,next.retainedPages);
});
test('同键资源规格变化时保留历史依赖，回到原蓝底规格后才能恢复制作顺序',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const legacy=await legacySuiteDraft(f,n,scope,{dialogue:true,legacyDescription:'蓝色底板；排除“签到奖励”。'});
 const legacyProject=(await n.call(n.base+'/open',{})).value;
 const edit=async(base,result,operationId)=>{
  const changed=await n.call(n.base+'/project-dialogue/revise',{operationId,sourceRevisionId:base.dialogueRevisionId,
   baseDigest:base.digest,result});
  assert.equal(changed.status,200,JSON.stringify(changed.value));
  return changed.value.draft;
 };
 const retained=await edit(legacy,legacy,'save-retained-blue');
 assert.equal(retained.retainedPages.length,1);
 assert.equal(retained.retainedDependencies[0].reason,'原有依赖理由');
 assert.deepEqual(retained.productionOrder,[]);
 const candidate=structuredClone(retained);
 const blueRow={...legacy.pages[0].rows[0],id:'C02'};
 candidate.pages[0].rows.push({...blueRow,description:'绿色底板'});
 candidate.mapping.push({pageId:candidate.pages[0].pageId,componentId:'C02',kind:'new',sharedKey:'base-0',reason:'使用本轮绿色底板'});
 const beforeGreen=(await n.call(n.base+'/open',{})).value;
 const task=structuredClone(beforeGreen.projectDialogue.tasks[0]);
 task.suite.basePlanDigest=retained.digest;
 const freshModel=structuredClone(candidate);
 freshModel.pages[0].rows[0].description='绿色边框';
 freshModel.pages[0].ordinaryTexts=[];
 const freshA={...legacy.pages[0],rows:[{...legacy.pages[0].rows[0],description:'完整页面背景'}],ordinaryTexts:[],ambiguities:[]};
 freshModel.pages.push(freshA);
 freshModel.mapping.push({pageId:freshA.pageId,componentId:'C01',kind:'reuse',
  sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,assessment});
 freshModel.dependencies=[{...legacy.dependencies[0],reason:'本轮绿色边框叠在绿色底板上'}];
 const legacyTask=structuredClone(legacyProject.projectDialogue.tasks[0]);
 legacyTask.suite.basePlanDigest=legacy.digest;
 await t.test('首次有效依赖保存两端资源摘要',()=>{
  const initial={...task,suite:{...task.suite,basePlanDigest:null}};
  const first=validateSuiteDialogue(f.service,initial,freshModel,beforeGreen);
  assert.deepEqual(first.productionOrder,['new:base-0','new:base-1']);
  assert.deepEqual(Object.keys(first.dependencies[0].resourceDigests??{}),['new:base-1','new:base-0']);
  for(const value of Object.values(first.dependencies[0].resourceDigests))assert.match(value,/^[a-f0-9]{64}$/);
 });
 await t.test('旧有效依赖在普通修订或失败回退时沿用原规格和理由',()=>{
  const historical=reviseSuiteDialogue(f.service,legacyProject,legacyTask,{id:legacy.dialogueRevisionId},
   {baseDigest:legacy.digest,result:freshModel});
  assert.deepEqual(historical.dependencies,[]);
  assert.deepEqual(historical.retainedDependencies,retained.retainedDependencies);
  const fallback=structuredClone(freshModel);
  fallback.pages[0].status='failed';
  fallback.pages[1].rows[0]={...freshModel.pages[0].rows[1],id:'C01'};
  fallback.mapping=[{...candidate.mapping.find(item=>item.sharedKey==='base-0'),pageId:freshA.pageId,componentId:'C01'}];
  const partial=validateSuiteDialogue(f.service,legacyTask,fallback,legacyProject);
  assert.deepEqual(partial.productionOrder,['new:base-0']);
  assert.deepEqual(partial.retainedDependencies,retained.retainedDependencies);
 });
 const fresh=validateSuiteDialogue(f.service,task,freshModel,beforeGreen);
 assert.deepEqual(fresh.productionOrder,['new:base-0','new:base-1'],JSON.stringify({
  issues:fresh.issues,resources:fresh.sharedResources,retainedDependencies:fresh.retainedDependencies
 }));
 assert.equal(fresh.dependencies[0].reason,'本轮绿色边框叠在绿色底板上');
 assert.equal(fresh.retainedDependencies,undefined);
 const failedModel=structuredClone(freshModel);
 failedModel.pages[0].status='failed';
 const partial=validateSuiteDialogue(f.service,task,failedModel,beforeGreen);
 assert.deepEqual(partial.dependencies,[]);
 assert.equal(partial.retainedDependencies[0].reason,'原有依赖理由');
 assert.deepEqual(partial.retainedDependencies[0].resourceDigests,retained.retainedDependencies[0].resourceDigests);
 failedModel.dependencies[0].bindCurrent=true;
 assert.equal(validateSuiteDialogue(f.service,task,failedModel,beforeGreen),null);
 const green=await edit(retained,candidate,'add-green-with-same-key');
 assert.deepEqual(green.productionOrder,['new:base-0']);
 assert.deepEqual(green.dependencies,[]);
 assert.equal(green.retainedDependencies[0].reason,'原有依赖理由');
 assert.deepEqual(green.retainedDependencies[0].resourceDigests,retained.retainedDependencies[0].resourceDigests);
 const coldGreen=(await n.call(n.base+'/open',{})).value.suitePlanning.draft;
 assert.deepEqual(coldGreen,green);
 const relabeled=await edit(coldGreen,{...coldGreen,dependencies:[{...legacy.dependencies[0],reason:'核对旧蓝底的用途'}]},'revise-retained-blue-reason');
 assert.deepEqual(relabeled.productionOrder,['new:base-0']);
 assert.equal(relabeled.retainedDependencies[0].reason,'核对旧蓝底的用途');
 const restored=structuredClone(relabeled);
 restored.pages[0].rows[1]=blueRow;
 const blue=await edit(relabeled,restored,'restore-frozen-blue');
 assert.equal(blue.retainedDependencies,undefined);
 assert.deepEqual(blue.productionOrder,['new:base-0','new:base-1']);
 assert.equal(blue.dependencies[0].reason,'核对旧蓝底的用途');
 const rebound=await edit(blue,{...freshModel,dependencies:[{...freshModel.dependencies[0],bindCurrent:true}]},'bind-new-green-resources');
 assert.deepEqual(rebound.productionOrder,['new:base-0','new:base-1']);
 assert.equal(rebound.dependencies[0].reason,'本轮绿色边框叠在绿色底板上');
 assert.notDeepEqual(rebound.dependencies[0].resourceDigests,blue.dependencies[0].resourceDigests);
 assert.equal(rebound.retainedDependencies,undefined);
 const opened=(await n.call(n.base+'/open',{})).value.suitePlanning;
 assert.deepEqual(opened.versions[0],legacy);
 assert.deepEqual(opened.versions.find(item=>item.digest===relabeled.digest),relabeled);
 assert.deepEqual(opened.draft,rebound);
});
test('工程对话逐页规划提示约定小写英文名格式及同页唯一',()=>{
 const {prompt}=suiteDialogueRequest({suite:{phase:'components'}});
 assert.ok(prompt.includes('^[a-z][a-z0-9-]{0,119}$'));
 assert.match(prompt,/englishName[^。]*小写[^。]*同一页内唯一/);
});
test('HTTP冻结正式基准与两页规划，通过认证回写绑定原版共用映射及独立文字，零调用保存重开导出',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const r=await requestPlan(n,scope);assert.equal(r.status,200);assert.equal(n.envelopes.length,1);
 const e=n.envelopes[0];assert.equal(e.context.kind,'suite-plan');assert.equal(e.context.style.digest,f.style.digest);
 assert.equal(e.context.maxCalls,0);assert.equal(e.context.pages.length,2);
 const value=planResult(f,e),done=await callback(n,e,value);assert.equal(done.value.application.status,'applied');
 const duplicate=await callback(n,e,value);assert.equal(duplicate.value.application.version,done.value.application.version);
 const state=(await n.call(n.base+'/suite-state')).value;
 assert.equal(state.draft.pages.length,2);assert.equal(state.draft.sharedResources.length,1);
 assert.equal(state.draft.sharedResources[0].uses.length,2);
 assert.equal(state.draft.mapping[0].source.sha256,f.style.components[0].version.sha256);
 assert.equal(state.draft.stateSuggestions[0].included,false);
 assert.equal(state.draft.productionAuthorized,false);
 await requestPlan(n,scope);assert.equal(n.envelopes.length,1);
 const reopened=(await n.call(n.base+'/open',{})).value;
 assert.equal(reopened.suitePlanning.versions.length,1);assert.equal(reopened.pages.length,1);
 const exported=await n.call(n.base+'/suite-export');assert.equal(exported.status,200);
 assert.match(exported.value.files['pages/01-components.md'],/\| 组件编号 \| 组件名称 \| 组件描述 \| 输出类型 \| 组件英文名 \|/);
 assert.equal(exported.value.plan.mapping.length,2);
 assert.equal(reopened.componentGeneration.tasks.length,1);
 assert.equal(reopened.referencePlanning.approvals.length,1);
});
test('游戏说明先提出待确认页草案，修订范围前后都须显式冻结；新组件和状态仅建议',async t=>{
 const f=await formal(t),n=await network(t,f);
 let scope=(await n.call(n.base+'/suite-scope',{operationId:'game-description',styleVersionId:f.style.id,sourceMode:'game-description',description:'庭院奖励流程，玩家查看奖励后领取，标题、操作与100均为普通文字',pages:[]})).value.scope;
 assert.equal((await requestPlan(n,scope)).status,409);
 let r=await n.call(n.base+'/suite-request',{phase:'pages',scopeDigest:scope.digest});assert.equal(r.status,200);await new Promise(r=>setImmediate(r));
 const e=n.envelopes[0];
 r=await callback(n,e,{projectId:f.id,inputDigest:e.context.inputDigest,scopeDigest:scope.digest,styleVersionId:f.style.id,styleDigest:f.style.digest,pages:[{name:'奖励详情',width:512,height:512},{name:'奖励领取',width:512,height:512},{name:'主页',width:512,height:512}]});
 assert.equal(r.value.application.status,'applied');
 scope=(await n.call(n.base+'/suite-state')).value.scope;
 assert.equal(scope.confirmation,null);assert.equal(scope.pages.length,3);
 scope=(await n.call(n.base+'/suite-scope',{operationId:'game-revise',baseDigest:scope.digest,styleVersionId:f.style.id,sourceMode:'game-description',description:scope.description,pages:scope.pages.slice(0,2)})).value.scope;
 await n.call(n.base+'/suite-confirm-scope',{scopeDigest:scope.digest,confirmed:true});await requestPlan(n,scope);
 const planEnvelope=n.envelopes.at(-1),result=planResult(f,planEnvelope);
 result.pages[1].rows.push({id:'C02',name:'奖励图标',description:'奖励物品轮廓，内部种类待确认；排除普通文字',outputType:'透明PNG',englishName:'reward-icon'});
 result.pages[1].ambiguities.push({componentIds:['C02'],question:'奖励物品应采用何种图标？'});
 result.mapping.push({pageId:scope.pages[1].id,componentId:'C02',kind:'uncertain',sharedKey:'reward-icon',reason:'游戏说明未确定物品种类'});
 result.pages[0].rows.push({id:'C02',name:'关闭底板',description:'符合正式风格的关闭按钮底板，排除文字与图标',outputType:'透明PNG',englishName:'close-base'});
 result.mapping.push({pageId:scope.pages[0].id,componentId:'C02',kind:'new',sharedKey:'close-base',reason:'正式基准中没有关闭底板'});
 assert.equal((await callback(n,planEnvelope,result)).value.application.status,'applied');
 let draft=(await n.call(n.base+'/suite-state')).value.draft;
 assert.equal(draft.status,'partial');assert.equal(draft.mapping.length,4);assert.equal(draft.pages[1].ambiguities.length,1);
 const revision={baseDigest:draft.digest,pages:structuredClone(result.pages),mapping:structuredClone(result.mapping),stateSuggestions:result.stateSuggestions};
 revision.pages[0].rows[1].name='关闭按钮底板';
 const changed=await n.call(n.base+'/suite-revise',revision);assert.equal(changed.status,200);
 assert.equal(changed.value.draft.version,2);assert.equal(changed.value.draft.sharedResources.find(r=>r.key==='new:close-base').row.name,'关闭按钮底板');
 assert.equal((await n.call(n.base+'/suite-revise',revision)).status,409);
 assert.equal((await n.call(n.base+'/open',{})).value.suitePlanning.versions.length,2);
 assert.equal(n.envelopes.length,2);
});
test('真实编辑器从正式版本进入整套侧栏，确认两页后查看真实复用卡片、五列表及导出，返回画布保留编辑',async t=>{
 const f=await formal(t),n=await network(t,f),page=await openEditorPage({origin:n.origin,projectId:f.id}),{$}=page;
 await page.click('.instance');await page.click('#style-button');assert.equal($('#style-next-suite').disabled,false);
 await page.click('#style-next-suite');assert.equal($('#suite-plan').hidden,false);assert.match($('#suite-style').textContent,/海岛风格/);
 $('#suite-pages').value='奖励领取成功\n奖励预览';await $('#suite-pages').oninput();
 await page.click('#suite-save-scope');assert.match($('#suite-status').textContent,/待确认/);
 await page.click('#suite-confirm-scope');assert.match($('#suite-status').textContent,/已确认/);
 await page.click('#suite-plan-components');assert.equal(n.envelopes.length,1);
 for(let i=0;i<12&&!/已排队/.test($('#suite-status').textContent);i++){await new Promise(r=>setTimeout(r,10));await page.click('#suite-refresh');}
 assert.match($('#suite-status').textContent,/已排队/);
 const e=n.envelopes[0];await callback(n,e,planResult(f,e));await page.click('#suite-refresh');
 assert.equal($('#suite-cards').querySelectorAll('img').length,2);
 assert.ok($('#suite-cards').querySelector('img').src.endsWith(`/assets/${f.binding.versionId}`));
 assert.equal($('#suite-results').querySelectorAll('table').length,2);
 assert.ok($('#suite-downloads').querySelectorAll('a').length>=3);
 const before=f.service.current(f.id).pages[0].instances.length;
 const draft=(await n.call(n.base+'/suite-state')).value.draft;
 const editor=JSON.parse($('#suite-revision').value);editor.pages[0].rows[0].name='复用背景';
 $('#suite-revision').value=JSON.stringify(editor);await $('#suite-revision').oninput();await page.click('#suite-save-revision');
 assert.equal((await n.call(n.base+'/suite-state')).value.draft.version,draft.version+1);
 await page.click('#suite-back');assert.equal($('#workflow-panel').hidden,true);assert.equal($('.instance').className.includes('selected'),true);
 assert.equal(f.service.current(f.id).pages[0].instances.length,before);
 await page.click('#style-button');await page.click('#style-next-suite');assert.match($('#suite-status').textContent,/已规划/);
 assert.equal(n.envelopes.length,1);
});

test('整套 UI 直接 Codex 规划未绑定时保留页面范围与规划要求',async t=>{
 const f=await formal(t),n=await network(t,f,{routing:true}),page=await openEditorPage({origin:n.origin,projectId:f.id}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#style-button');await page.click('#style-next-suite');
 const pages=$('#suite-pages'),instruction=$('#suite-instructions');
 pages.value='奖励领取成功\n奖励预览';pages.oninput();
 await page.click('#suite-save-scope');await page.click('#suite-confirm-scope');
 instruction.value='复用原背景，标题与数量保持独立';instruction.oninput();
 assert.ok(visible($('#suite-plan-components')));assert.equal($('#suite-plan-components').disabled,false);
 const scope=(await n.call(n.base+'/suite-state')).value.scope;
 await page.click('#suite-plan-components');
 await assertBindingRoundTrip(page,'#suite-plan',['#suite-pages','#suite-instructions','#suite-plan-components'],{focus:'#suite-plan-components'});
 assert.equal(n.envelopes.length,0);
 await bindWorkflowChat(f.service,f.id,'planning');
 await assertBoundWorkflowFailure(page,'#suite-plan','#suite-plan-components');
 assert.equal(instruction.value,'复用原背景，标题与数量保持独立');
 const after=(await n.call(n.base+'/suite-state')).value;
 assert.equal(after.scope.digest,scope.digest);assert.equal(after.requests.length,0);assert.equal(n.envelopes.length,0);
});
test('错正式版本及跨页回写保留原清单，局部失败保留另一页；未知重开不重派，原认证仍可完成',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 await requestPlan(n,scope);let e=n.envelopes.at(-1),result=planResult(f,e);
 await callback(n,e,result);const first=(await n.call(n.base+'/suite-state')).value.draft;
 await requestPlan(n,scope,{requestRevision:'wrong-style'});e=n.envelopes.at(-1);result=planResult(f,e);result.styleVersionId=randomUUID();
 assert.equal((await callback(n,e,result)).value.application.status,'rejected');
 assert.equal((await n.call(n.base+'/suite-state')).value.draft.digest,first.digest);
 await requestPlan(n,scope,{requestRevision:'cross-page'});e=n.envelopes.at(-1);result=planResult(f,e);result.pages[0].pageId=randomUUID();
 assert.equal((await callback(n,e,result)).value.application.status,'rejected');
 await requestPlan(n,scope,{requestRevision:'partial'});e=n.envelopes.at(-1);result=planResult(f,e);result.mapping[1].versionId=randomUUID();
 assert.equal((await callback(n,e,result)).value.application.status,'applied');
 let state=(await n.call(n.base+'/suite-state')).value;
 assert.equal(state.draft.pages.length,2);assert.equal(state.draft.issues.length,1);assert.equal(state.draft.status,'partial');
 assert.equal(state.draft.mapping[1].source.versionId,f.binding.versionId);
 await requestPlan(n,scope,{requestRevision:'unknown'});e=n.envelopes.at(-1);
 await callback(n,e,null,'unknown');let count=n.envelopes.length;
 assert.equal((await requestPlan(n,scope,{requestRevision:'replacement'})).status,409);
 await requestPlan(n,scope,{requestRevision:'unknown'});assert.equal(n.envelopes.length,count);
 await new Promise(r=>n.server.close(r));
 const restored=new ProjectService(f.root,{styleAdapter:f.adapter});await restored.open(f.id);
 const n2=await network(t,{...f,service:restored});
 assert.equal((await requestPlan(n2,scope,{requestRevision:'unknown'})).value.reused,true);assert.equal(n2.envelopes.length,0);
 const result2=planResult(f,e);assert.equal((await callback(n2,e,result2)).value.application.status,'applied');
 assert.equal((await n2.call(n2.base+'/suite-state')).value.requests.at(-1).status,'completed');
 assert.equal(JSON.stringify((await n2.call(n2.base+'/open',{})).value).includes(e.callback.token),false);
});
test('范围或清单人工修订后迟到结果只保留候选；失败后仍可导出有效规划',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 await requestPlan(n,scope);let e=n.envelopes.at(-1);await callback(n,e,planResult(f,e));
 const first=(await n.call(n.base+'/suite-state')).value.draft;
 await requestPlan(n,scope,{requestRevision:'late-revision'});e=n.envelopes.at(-1);
 const revision={baseDigest:first.digest,pages:first.pages,mapping:first.mapping,stateSuggestions:first.stateSuggestions};revision.pages[0].rows[0].name='人工改名';
 const edited=await n.call(n.base+'/suite-revise',revision);assert.equal(edited.status,200);
 assert.equal((await callback(n,e,planResult(f,e))).value.application.status,'conflict');
 assert.equal((await n.call(n.base+'/suite-state')).value.draft.pages[0].rows[0].name,'人工改名');
 await requestPlan(n,scope,{requestRevision:'failed'});e=n.envelopes.at(-1);await callback(n,e,null,'failed');
 assert.equal((await n.call(n.base+'/suite-export')).value.plan.digest,edited.value.draft.digest);
 await requestPlan(n,scope,{requestRevision:'late-scope'});e=n.envelopes.at(-1);
 const changed=(await n.call(n.base+'/suite-scope',{...scopeInput(f),operationId:'change-scope',baseDigest:scope.digest,pages:scope.pages.slice(0,1)})).value.scope;
 assert.equal((await callback(n,e,planResult(f,e))).value.application.status,'conflict');
 assert.equal((await n.call(n.base+'/suite-state')).value.draft,null);assert.equal((await n.call(n.base+'/suite-export')).status,409);
 assert.notEqual(changed.digest,scope.digest);assert.equal((await n.call(n.base+'/suite-state')).value.versions.length,2);
});
test('首次保存失败后的同一规划操作可恢复提交一次，正式原图损坏阻止新规划且保留已有清单',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);
 const originalFile=join(f.service.directory(f.id),'project.json');
 const {rename,mkdir}=await import('node:fs/promises');
 await rename(originalFile,originalFile+'.held');await mkdir(originalFile);
 assert.equal((await requestPlan(n,scope)).status,500);assert.equal(n.envelopes.length,0);
 await rm(originalFile,{recursive:true});await rename(originalFile+'.held',originalFile);
 const retried=await requestPlan(n,scope);assert.equal(retried.status,200);assert.equal(n.envelopes.length,1);
 const e=n.envelopes[0];await callback(n,e,planResult(f,e));const draft=(await n.call(n.base+'/suite-state')).value.draft;
 await writeFile(join(f.service.directory(f.id),f.style.components[0].version.originalFile),Buffer.from('damaged'));
 assert.equal((await requestPlan(n,scope,{requestRevision:'damaged-style'})).status,409);
 assert.equal((await n.call(n.base+'/suite-state')).value.draft.digest,draft.digest);assert.equal(n.envelopes.length,1);
});
test('真实queue适配器发送整套规划专用协议并按同聊天认证回写，支持超过单页大小的返回',async t=>{
 const f=await formal(t),{createQueueTransport}=await import('../../src/bridge/queue-transport.js');
 const script=join(f.root,'suite-queue-peer.mjs'),config=join(f.root,'suite-queue-fixture.json');
 await writeFile(config,JSON.stringify({sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,assessment}));
 await writeFile(script,`import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';const args=process.argv.slice(2),message=args[args.indexOf('--message')+1],e=JSON.parse(message.split('LAYERSCENE_REQUEST_JSON\\n')[1]);assert.match(message,/docs\\/suite-plan\\.md/);assert.match(message,/整套 UI/);assert.match(message,/不调用生图/);assert.match(message,/stateSuggestions/);const config=JSON.parse(await readFile(args[0],'utf8'));const result={projectId:e.context.projectId,inputDigest:e.context.inputDigest,scopeDigest:e.context.scopeDigest,styleVersionId:e.context.styleVersionId,styleDigest:e.context.styleDigest,pages:e.context.pages.map(p=>({pageId:p.id,rows:[{id:'C01',name:'背景',description:'完整基准背景'+'结构'.repeat(4000),outputType:'单图',englishName:'background'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]})),mapping:e.context.pages.map(p=>({pageId:p.id,componentId:'C01',kind:'reuse',...config})),stateSuggestions:[]};const r=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控queue子进程真实发送HTTP：'+ '依据'.repeat(1000),source:{host:'controlled-queue-peer',interface:'test external queue',responseId:e.requestId},result})});assert.equal(r.status,200);`);
 const n=await network(t,f,{transport:createQueueTransport({executable:process.execPath,prefixArgs:[script,config]})}),scope=await freeze(f,n);
 await requestPlan(n,scope);
 let state;for(let i=0;i<80;i++){state=(await n.call(n.base+'/suite-state')).value;if(state.requests[0].status==='completed')break;await new Promise(r=>setTimeout(r,15));}
 assert.equal(state.requests[0].status,'completed',state.requests[0].error);assert.equal(state.draft.pages.length,2);
});
test('真实侧栏核对迟到后不会打开已关闭面板，未保存范围与清单修订跨关闭重开保留',async t=>{
 const f=await formal(t),n=await network(t,f),page=await openEditorPage({origin:n.origin,projectId:f.id}),{$}=page;
 await page.click('.instance');await page.click('#style-button');
 const gate=page.delayNextResponse({path:n.base+'/suite-state',method:'GET'}),opening=page.click('#style-next-suite');await gate.arrived;
 await page.click('#suite-back');gate.release();await opening;assert.equal($('#workflow-panel').hidden,true);
 await page.click('#style-button');await page.click('#style-next-suite');
 $('#suite-pages').value='奖励领取成功\n奖励预览';await $('#suite-pages').oninput();
 await page.click('#suite-back');await page.click('#style-button');await page.click('#style-next-suite');assert.equal($('#suite-pages').value,'奖励领取成功\n奖励预览');
 await page.click('#suite-save-scope');await page.click('#suite-confirm-scope');await page.click('#suite-plan-components');
 const e=n.envelopes[0];await callback(n,e,planResult(f,e));await page.click('#suite-refresh');
 $('#suite-revision').value='未完成的JSON编辑';await $('#suite-revision').oninput();await page.click('#suite-refresh');assert.equal($('#suite-revision').value,'未完成的JSON编辑');
 await page.click('#suite-save-revision');assert.match($('#suite-notice').textContent,/JSON/);
 await page.click('#suite-back');await page.click('#style-button');await page.click('#style-next-suite');assert.equal($('#suite-revision').value,'未完成的JSON编辑');
 assert.equal(n.envelopes.length,1);assert.equal($('.instance').className.includes('selected'),true);
});
test('修订规划是明确的新请求；局部无效修订保留输入和其余有效页，额外状态不默认纳入',async t=>{
 const f=await formal(t),n=await network(t,f),scope=await freeze(f,n);await requestPlan(n,scope);let e=n.envelopes.at(-1);await callback(n,e,planResult(f,e));
 const page=await openEditorPage({origin:n.origin,projectId:f.id}),{$}=page;await page.click('#style-button');await page.click('#style-next-suite');
 await page.click('#suite-replan');assert.equal(n.envelopes.length,2);e=n.envelopes.at(-1);await callback(n,e,planResult(f,e));await page.click('#suite-refresh');
 const edit=JSON.parse($('#suite-revision').value);edit.pages[0].rows[0].name='有效修订';edit.stateSuggestions[0].included=true;
 $('#suite-revision').value=JSON.stringify(edit);await $('#suite-revision').oninput();await page.click('#suite-save-revision');
 assert.equal(JSON.parse($('#suite-revision').value).stateSuggestions[0].included,true);
 assert.match($('#suite-notice').textContent,/待明确|核对/);
 const current=(await n.call(n.base+'/suite-state')).value.draft;assert.equal(current.stateSuggestions[0].included,false);assert.equal(current.pages.length,2);
 edit.stateSuggestions[0].included=false;$('#suite-revision').value=JSON.stringify(edit);await $('#suite-revision').oninput();await page.click('#suite-save-revision');
 assert.equal((await n.call(n.base+'/suite-state')).value.draft.pages[0].rows[0].name,'有效修订');
});
test('范围依赖核对期间撤销画布时保护新工程状态，拒绝旧保存后仍可重试',async t=>{
 const f=await formal(t),gate=f.blockNextInspection();
 const saving=f.service.saveSuiteScope(f.id,scopeInput(f));await gate.arrived;await f.service.undo(f.id);gate.release();
 await assert.rejects(saving,/工程|规划/);
 assert.equal((await f.service.suiteState(f.id)).scope,null);
 const retry=await f.service.saveSuiteScope(f.id,scopeInput(f));assert.equal(retry.scope.pages.length,2);
});
test('范围与清单保存等待期间继续输入，已保存结果不会清除较新的表单编辑',async t=>{
 const f=await formal(t),n=await network(t,f),page=await openEditorPage({origin:n.origin,projectId:f.id}),{$}=page;
 await page.click('#style-button');await page.click('#style-next-suite');
 $('#suite-pages').value='奖励领取成功\n奖励预览';await $('#suite-pages').oninput();
 let gate=page.delayNextResponse({path:n.base+'/suite-scope'}),saving=page.click('#suite-save-scope');await gate.arrived;
 $('#suite-pages').value='奖励领取成功\n奖励预览\n关卡选择';await $('#suite-pages').oninput();gate.release();await saving;
 assert.match($('#suite-pages').value,/关卡选择/);assert.equal($('#suite-confirm-scope').disabled,true);
 await page.click('#suite-save-scope');await page.click('#suite-confirm-scope');await page.click('#suite-plan-components');
 const e=n.envelopes[0];await callback(n,e,planResult(f,e));await page.click('#suite-refresh');
 const edit=JSON.parse($('#suite-revision').value);edit.pages[0].rows[0].name='保存前修订';$('#suite-revision').value=JSON.stringify(edit);await $('#suite-revision').oninput();
 gate=page.delayNextResponse({path:n.base+'/suite-revise'});saving=page.click('#suite-save-revision');await gate.arrived;
 edit.pages[0].rows[0].name='保存等待中新输入';$('#suite-revision').value=JSON.stringify(edit);await $('#suite-revision').oninput();gate.release();await saving;
 assert.equal(JSON.parse($('#suite-revision').value).pages[0].rows[0].name,'保存等待中新输入');
 await page.click('#suite-save-revision');assert.equal((await n.call(n.base+'/suite-state')).value.draft.pages[0].rows[0].name,'保存等待中新输入');
});
