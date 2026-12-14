import {fixtureProductionReview} from '../../test-support/production-review.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { formalStyleFixture } from '../../test-support/formal-style-fixture.js';
import { createVisualDrafts } from '../../src/editor/visual-drafts.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createStylePages } from '../../src/editor/style-pages.js';
import { createRestylePages, guardRestyleContent } from '../../src/editor/restyle-pages.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, bindWorkflowChat, blockedWorkflowCapabilities } from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const content = { functions: ['完整奖励展示与领取操作'], ordinaryTexts: ['奖励展示', '领取', '100'], artworkTexts: [] };
const confirmation = { actor: 'user', contentMatches: true, styleMatches: true, contentEvidence: '受控原图与目标逐项核对三项文字及完整奖励功能', styleEvidence: '受控正式版本木纹造型、青绿暖金外观对照', evidence: '受控应用测试明确确认，非生产图片质量证据' };
async function fixture(t) {
  const f = await formalStyleFixture(t), formal = (await f.service.finalizeStyle(f.id, f.input)).version;
  f.planning = createReferencePlanning(f.service);
  const visual = createVisualDrafts(f.service, f.planning), pages = createStylePages(f.service, { planning: f.planning, visual, guardCreation: guardRestyleContent });
  const restyle = createRestylePages(f.service, { planning: f.planning, stylePages: pages });
  const uploaded = await f.planning.upload(f.id, { name: '冷色结构.png', role: 'structure', png: f.png.toString('base64') });
  const structure = uploaded.referencePlanning.references.at(-1), input = { operationId: 'restyle-reward', sourcePageId: f.pageId, name: '正式风格奖励', width: 160, height: 96, structureReferenceId: structure.id, styleVersionId: formal.id, instructions: '保留结构图功能与组织，应用正式版本外观', restyleContent: content };
  return { ...f, formal, visual, pages, restyle, structure, startInput: input };
}
function result(f, ctx) {
  const style = { fontFamily: 'sans-serif', fontSize: 12, color: '#ffffff', textAlign: 'center', fontWeight: 400, lineHeight: 1.2 };
  return { projectId: f.id, pageId: f.c.pageId, creationId: f.c.id, styleVersionId: f.formal.id, inputDigest: ctx.inputDigest, rows: [{ id: 'C01', name: '奖励功能底图', description: '完整奖励功能底图，不包含奖励展示、领取和100普通文字', outputType: '单图', englishName: 'reward-base' }], ordinaryTexts: content.ordinaryTexts.map(content => ({ content, classification: content === '100' ? 'variable' : 'fixed', owner: '独立文字层' })), artworkTexts: [], completions: [], ambiguities: [], mappings: [{ componentId: 'C01', usage: 'reuse', sourceComponentId: f.binding.componentId, versionId: f.binding.versionId, assessment: '圆角造型对应展示和领取功能，无固定文字，青绿暖金配色，木纹材质，普通状态完整适用' }], layout: { evidence: '受控目标预览布局，生产实际布局须真实观察', images: [{ componentId: 'C01', sourceBBox: [0, 0, 160, 96], placement: { x: 0, y: 0, width: 160, height: 96 }, z: 0, evidence: '受控完整功能底图置底' }], texts: [0, 1, 2].map(i => ({ textIndex: i, placement: { x: 30, y: 8 + i * 26, width: 100, height: 20 }, style, z: i + 1, evidence: '受控独立文字框' })) } };
}
async function analyze(f, change = value => value) {
  let request; await f.pages.analyze(f.id, { creationId: f.c.id }, async value => (request = value, { requestId: value.requestId, status: 'queued' }));
  const record = { ...request, ...await f.pages.hooks.prepareRequest(request) };
  return { record, applied: await f.pages.hooks.completeRequest(record, { result: change(result(f, record.context)) }) };
}
function correspondence(f) { return { creationId: f.c.id, planDigest: f.pages.inspect(f.id, f.c.id).creation.plan.digest, actor: 'user', evidence: confirmation.contentEvidence, matches: [{ id: 'functions-1', componentId: 'C01', evidence: '受控原图完整功能底图对应本清单边界' }, ...content.ordinaryTexts.map((value, textIndex) => ({ id: `ordinaryTexts-${textIndex + 1}`, textIndex, evidence: `受控逐项核对原文：${value}` }))] }; }

test('转换页面组件分析未绑定时保留冻结结构图、正式外观和内容对应步骤', async t => {
  const f = await fixture(t), sent = [];
  const { creation } = await f.restyle.start(f.id, f.startInput);
  const { server, origin } = await startTestServer(() => createEditorServer({ service: f.service,
    bindingOptions: { openClient: async () => ({ status: 'opened' }) },
    codex: { routing: true, ...blockedWorkflowCapabilities, transport: { async submit(e) { sent.push(e); return {}; } } } }));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const page = await openEditorPage({ origin, projectId: f.id }), { $ } = page;
  t.after(() => page.dispose());
  await $('#page-list').children.find(button => button.dataset.pageId === creation.pageId).onclick();
  await page.click('#reference-button');
  assert.equal($('#continuous-adopt').disabled, false);
  await page.click('#continuous-adopt');
  await assertBindingRoundTrip(page, '#reference-planning', ['#continuous-adopt', '#restyle-page-progress'], { focus: '#continuous-adopt' });
  assert.equal(sent.length, 0);
  await bindWorkflowChat(f.service, f.id, 'editing');
  await assertBoundWorkflowFailure(page, '#reference-planning', '#continuous-adopt');
  const current = f.pages.inspect(f.id, creation.id).creation;
  assert.equal(current.structure.sha256, f.structure.sha256);
  assert.equal(current.styleVersionId, f.formal.id);
  assert.deepEqual(current.input.restyleContent, content);
  assert.equal(current.analyses.length, 0);
  assert.equal(sent.length, 0);
});

test('上传结构与正式外观分别冻结，逐项内容确认后零新增装配独立图片文字页并重开', async t => {
  const f = await fixture(t), original = structuredClone(f.service.current(f.id).pages[0]), version = JSON.parse(JSON.stringify(f.formal));
  await assert.rejects(f.restyle.start(f.id, { ...f.startInput, styleVersionId: 'missing' }), /正式风格/);
  f.c = (await f.restyle.start(f.id, f.startInput)).creation;
  assert.deepEqual(f.c.input.restyleContent, content); assert.equal(f.c.structure.role, 'structure'); assert.equal(f.c.structure.sha256, f.structure.sha256);
  const again = await f.restyle.start(f.id, f.startInput); assert.equal(again.creation.id, f.c.id); assert.equal(again.project.pages.length, 2);
  const { record, applied } = await analyze(f); assert.equal(applied.status, 'applied');
  assert.equal(record.context.references.find(r => r.id === f.structure.id).role, 'structure'); assert.equal(record.context.references.find(r => r.id === f.reference.id).role, 'style');
  assert.match(record.context.requirements.content, /普通文字（独立可编辑）/);
  const snapshot = await f.pages.preview(f.id, { creationId: f.c.id }); await f.pages.storePreview(f.id, { creationId: f.c.id, planDigest: snapshot.planDigest, snapshotDigest: snapshot.snapshotDigest, png: f.png.toString('base64') });
  let c = f.pages.inspect(f.id, f.c.id).creation;
  await assert.rejects(f.pages.confirmVisual(f.id, { creationId: c.id, previewSha256: c.preview.sha256, ...confirmation }), /逐项/);
  const wrong = correspondence(f); wrong.matches[2].textIndex = 0; await assert.rejects(f.restyle.confirmContent(f.id, wrong), /领取/);
  await f.restyle.confirmContent(f.id, correspondence(f));
  c = f.pages.inspect(f.id, f.c.id).creation; await f.pages.confirmVisual(f.id, { creationId: c.id, previewSha256: c.preview.sha256, ...confirmation });
  await f.pages.confirmPlan(f.id, { creationId: c.id, planDigest: c.plan.digest, actor: 'user', evidence: confirmation.evidence });
  const before = f.service.current(f.id).componentGeneration.tasks.length;
  await f.pages.create(f.id, { creationId: c.id, productionReview: fixtureProductionReview(c.plan), maxCalls: 0 }); const assembled = await f.pages.assemble(f.id, { creationId: c.id });
  assert.equal(assembled.project.pages[1].instances.length, 4); assert.deepEqual(assembled.project.pages[1].instances.filter(n => n.type === 'text').map(n => n.content), ['奖励展示', '领取', '100']);
  assert.equal(f.service.current(f.id).componentGeneration.tasks.length, before);
  await f.pages.review(f.id, { creationId: c.id, pageDigest: assembled.state.pageDigest, status: 'pass', ...confirmation });
  const title = f.service.current(f.id).pages[1].instances.find(n => n.type === 'text'); await f.service.updateText(f.id, title.id, { content: '奖励展示' }, c.pageId);
  await f.service.save(f.id); await f.service.open(f.id);
  assert.deepEqual(f.service.current(f.id).pages[0], original); assert.deepEqual(f.service.current(f.id).styleLibrary.versions[0], version);
  assert.equal(f.restyle.inspect(f.id, c.id).creation.restyleReview.matches.length, 4); assert.deepEqual(await f.planning.image(f.id, f.structure.id), f.png); assert.deepEqual(await f.service.asset(f.id, f.binding.versionId), f.png);
});

test('实际清单包含未确认文案或关键歧义时保持待修订，不以勾选代替内容对应', async t => {
  const f = await fixture(t); f.c = (await f.restyle.start(f.id, f.startInput)).creation;
  const { applied } = await analyze(f, value => {
    value.rows[0].description += '，排除新增文案';
    value.ordinaryTexts.push({ content: '新增文案', classification: 'fixed', owner: '独立文字层' });
    value.layout.texts.push({ ...value.layout.texts[0], textIndex: 3 }); return value;
  });
  assert.equal(applied.status, 'applied');
  await assert.rejects(f.restyle.confirmContent(f.id, correspondence(f)), /文字范围/);
  assert.equal(f.restyle.inspect(f.id, f.c.id).creation.restyleReview, undefined);
  const g = await fixture(t); g.c = (await g.restyle.start(g.id, g.startInput)).creation;
  await analyze(g, value => ({ ...value, ambiguities: [{ question: '面板与领取操作边界待确认', componentIds: ['C01'] }] }));
  await assert.rejects(g.restyle.confirmContent(g.id, correspondence(g)), /待明确/);
  assert.equal(g.service.current(g.id).componentGeneration.tasks.length, 1);
});

async function openRestyleAnalysis(page,f){const button=Array.from(page.$('#page-list').children).find(n=>n.dataset.pageId===f.c.pageId);await button.onclick();await page.idle();await page.click('#reference-button');}
test('真实前端从素材管理选用结构图并冻结新页，同聊天分析失败准确返回且迟到读取不串页', async t => {
  const f = await fixture(t), queued = [];
  const { server, origin } = await startTestServer(() => createEditorServer({ root: f.root, service: f.service, codex: {routing:false,threadId:'00000000-0000-0000-0000-000000000001', transport: { async submit(value) { queued.push(value); return { messageId: 'controlled-restyle' }; } } } }));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const page = await openEditorPage({ origin, projectId: f.id }), { $ } = page; await page.click('.instance'); const selection = $('#selected-name').textContent;
  await page.click('#visual-button');$('#visual-creation-mode').value='style-restyle';await $('#visual-creation-mode').onchange();
  assert.equal($('#visual-drafts').hidden, false);assert.match($('#visual-mode-summary').textContent,/独立新页面/);
  await page.click('#visual-save-input');assert.match($('#visual-status').textContent,/功能|名称|图片|结构参考/); assert.equal(f.service.current(f.id).pages.length, 1);
  $('#page-source-file').files=[{name:'上传冷色结构.png',size:f.png.length,png:f.png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();await page.click('#visual-button');$('#visual-creation-mode').value='style-restyle';await $('#visual-creation-mode').onchange();
  const structure=f.planning.state(f.id).references.at(-1);assert.equal(structure.role,'structure');assert.equal(structure.name,'上传冷色结构.png');
  $('#visual-page-name').value='上传转换奖励';$('#visual-width').value='160';$('#visual-height').value='96';$('#visual-functions').value=content.functions.join('\n');$('#visual-ordinary-content').value=content.ordinaryTexts.join('\n');$('#visual-requirements').value='保留功能组织，沿用正式风格';
  await page.click('#visual-save-input');assert.equal(f.service.current(f.id).pages.length,2);f.c=f.service.current(f.id).stylePages.creations[0];await page.click('#reference-button');
  await page.click('#continuous-adopt'); assert.equal(queued.length, 1); assert.equal(queued[0].context.references.find(r => r.id === structure.id).role, 'structure'); await page.click('#continuous-adopt'); assert.equal(queued.length, 1);
  await page.click('#restyle-page-confirm-visual'); assert.match($('#restyle-page-status').textContent, /规划|内容/);
  await page.click('#restyle-page-source');assert.equal($('#workflow-panel').hidden,true);assert.equal($('#selected-name').textContent,selection);
  await page.click('#visual-button');assert.equal($('#visual-page-name').value,'上传转换奖励');
  await page.click('#assets-button');const before = f.planning.state(f.id).references.length, gate = page.delayNextFileRead(); $('#assets-reference-upload').files = [{ name: '迟到结构.png', size: f.png.length, png: f.png.toString('base64') }]; const uploading = $('#assets-reference-upload').onchange(); await gate.arrived; await page.click('#assets-back'); gate.release(); await uploading;
  assert.equal(f.planning.state(f.id).references.length, before);assert.equal($('#assets-management').hidden,true);assert.equal($('#visual-drafts').hidden,false);assert.equal($('#visual-page-name').value,'上传转换奖励');
  await page.click('#visual-back');assert.equal($('#workflow-panel').hidden,true);
});

test('实际前端逐项对应、查看预览、独立确认、装配审核和返回原页；直接HTTP不能跳过内容门禁', async t => {
  const f = await fixture(t); f.c = (await f.restyle.start(f.id, f.startInput)).creation; await analyze(f);
  const { server, origin } = await startTestServer(() => createEditorServer({ root: f.root, service: f.service })); t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const page = await openEditorPage({ origin, projectId: f.id, previewPng: f.png.toString('base64') }), { $ } = page; await page.click('.instance'); const selected = $('#selected-name').textContent;
  await openRestyleAnalysis(page,f); await page.click('#restyle-page-render-preview'); assert.match($('#restyle-page-status').textContent, /尚待/);
  let c = f.restyle.inspect(f.id, f.c.id).creation;
  const post = async (action, body, token = $('meta[name="editor-token"]').content) => { const response = await fetch(`${origin}/api/projects/${f.id}/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LayerScene-Token': token }, body: JSON.stringify(body) }); return { status: response.status, body: await response.json() }; };
  assert.equal((await post('restyle-page-confirm-content', correspondence(f), 'wrong')).status, 403);
  const bypass = await post('style-page-confirm-visual', { creationId: c.id, previewSha256: c.preview.sha256, ...confirmation }); assert.equal(bypass.status, 409); assert.match(bypass.body.error, /逐项/);
  $('#restyle-input-functions-1-target').value = 'C01'; $('#restyle-input-functions-1-evidence').value = '受控原图功能与实际图片边界相符';
  for (const i of [0, 1, 2]) { $(`#restyle-input-ordinaryTexts-${i + 1}-target`).value = String(i); $(`#restyle-input-ordinaryTexts-${i + 1}-evidence`).value = `受控原文和文字项${i + 1}逐项对应`; }
  $('#restyle-input-evidence').value = confirmation.contentEvidence; await page.click('#restyle-input-confirm-content'); assert.match($('#restyle-input-status').textContent, /对应已保存/);
  $('#restyle-page-content-check').checked = true; $('#restyle-page-style-check').checked = true; $('#restyle-page-content-evidence').value = confirmation.contentEvidence; $('#restyle-page-style-evidence').value = confirmation.styleEvidence; $('#restyle-page-evidence').value = confirmation.evidence;
  await page.click('#restyle-page-confirm-visual'); await page.click('#restyle-page-confirm-plan');await page.click('#generation-button'); $('#continuous-coverage').value='full';$('#continuous-coverage').onchange();for(let i=0;i<3;i++){$('#continuous-text-dependency-'+i).value='C01';$('#continuous-text-dependency-'+i).onchange();}await page.click('#continuous-create'); await page.click('#restyle-page-assemble');
  assert.equal($('#stage').querySelectorAll('.instance').length, 4); assert.match(page.currentPageLabel(), /正式风格奖励/); $('#restyle-page-content-check').checked=$('#restyle-page-style-check').checked=true;$('#restyle-page-content-evidence').value=confirmation.contentEvidence;$('#restyle-page-style-evidence').value=confirmation.styleEvidence;$('#restyle-page-evidence').value=confirmation.evidence;await page.click('#restyle-page-review'); assert.match($('#restyle-page-status').textContent, /已完成实际确认/);
  await page.click('#restyle-page-source'); assert.match(page.currentPageLabel(), /页面 1/); assert.equal($('#selected-name').textContent, selected); await page.click('#save-button'); await f.service.open(f.id);
  c = f.restyle.inspect(f.id, f.c.id).creation; assert.equal(c.status, 'complete'); assert.equal(c.restyleReview.matches.length, 4); assert.equal(f.service.current(f.id).pages[1].instances.length, 4);
});

async function exploration(f, requestId) {
  await f.pages.explore(f.id, { creationId: f.c.id, actor: 'user', evidence: '受控协议测试独立预算，不执行实际图片调用', scope: '保留上传结构的正式风格视觉探索', maxCalls: 1, stopCondition: '取得一份停止，失败或未知核对原请求' });
  const approval = f.visual.state(f.id).approvals.at(-1);
  return { requestId, text: '受控结构与风格参数契约', context: { projectId: f.id, pageId: f.c.pageId, inputDigest: approval.inputDigest, approvalId: approval.id } };
}
const claim = (f, record) => f.visual.hooks.progressRequest(record, { result: { operation: 'claim-dispatch', attemptId: record.context.attemptId, inputDigest: record.context.inputDigest, parameters: record.context.parameters } });
test('上传转换视觉探索携带冻结结构原图和正式外观两种用途，调用领取前仍核对同一来源', async t => {
  const f = await fixture(t); f.c = (await f.restyle.start(f.id, f.startInput)).creation;
  const request = await exploration(f, 'restyle-two-reference-roles'), record = { ...request, ...await f.visual.hooks.prepareRequest(request) }, c = record.context;
  assert.equal(c.structureReference.id, f.structure.id); assert.equal(c.structureReference.role, 'structure'); assert.equal(c.structureReference.sha256, f.structure.sha256);
  assert.equal(c.structureReference.width, 160); assert.equal(c.structureReference.height, 96); assert.equal(c.styleReferences[0].role, 'style');
  assert.deepEqual(c.parameters.referenced_image_paths, [f.structure.path, f.reference.path]);
  assert.equal(c.structureReference.path, f.structure.path);
  assert.equal(c.styleVersionId, f.formal.id);
  assert.equal(c.styleReferences[0].id, f.reference.id);
  assert.equal(c.styleReferences[0].path, f.reference.path);
  assert.equal(c.styleReferences[0].sha256, f.reference.sha256);
  const { prompt } = c.parameters;
  assert.match(prompt, /^第 1 张是原图.*保留功能与状态/m);
  assert.match(prompt, /^第 2 张是整体风格参考.*整张图的外观/m);
  assert.ok(prompt.includes(f.startInput.instructions));
  assert.match(prompt, /布局控制：保留关键功能控件的外框位置和宽高/);
  assert.match(prompt, /未要求重排的控件保留原顺序和位置/);
  const granted = await claim(f, record); assert.equal(granted.dispatchGranted, true); assert.equal((await claim(f, record)).dispatchGranted, false);
});

test('上传结构原图在准备前或领取前损坏均停止调用，恢复原字节后仍只领取一次原额度', async t => {
  const f = await fixture(t); f.c = (await f.restyle.start(f.id, f.startInput)).creation;
  const request = await exploration(f, 'restyle-structure-integrity');
  await writeFile(f.structure.path, Buffer.from('damaged controlled structure'));
  await assert.rejects(f.visual.hooks.prepareRequest(request), /摘要不符/); assert.equal(f.visual.state(f.id).attempts.length, 0);
  await writeFile(f.structure.path, f.png);
  const record = { ...request, ...await f.visual.hooks.prepareRequest(request) };
  await writeFile(f.structure.path, Buffer.from('changed after prepare'));
  await assert.rejects(claim(f, record), /摘要不符/); assert.equal(f.visual.state(f.id).attempts[0].dispatchedAt, undefined);
  await writeFile(f.structure.path, f.png);
  const mismatched = structuredClone(record); mismatched.context.structureReference.width = 512;
  await assert.rejects(claim(f, mismatched), /结构范围/); assert.equal(f.visual.state(f.id).attempts[0].dispatchedAt, undefined);
  const wrongRole = structuredClone(record); wrongRole.context.structureReference.role = 'style';
  await assert.rejects(claim(f, wrongRole), /结构范围/); assert.equal(f.visual.state(f.id).attempts[0].dispatchedAt, undefined);
  assert.equal((await claim(f, record)).dispatchGranted, true); assert.equal((await claim(f, record)).dispatchGranted, false);
  assert.equal(f.visual.state(f.id).approvals.at(-1).maxCalls, 1);
});

test('重开后结构参考角色或原图尺寸记录损坏时，停止准备且保留原预算和输入', async t => {
  const f = await fixture(t); f.c = (await f.restyle.start(f.id, f.startInput)).creation;
  const request = await exploration(f, 'restyle-reopened-metadata'), path = join(f.service.directory(f.id), 'project.json'), original = await readFile(path);
  for (const change of [{ role: 'style' }, { width: 512 }]) {
    const project = JSON.parse(original.toString('utf8')); Object.assign(project.referencePlanning.references.find(r => r.id === f.structure.id), change);
    await writeFile(path, JSON.stringify(project)); await f.service.open(f.id);
    await assert.rejects(f.visual.hooks.prepareRequest(request), /结构参考.*角色.*尺寸/); assert.equal(f.visual.state(f.id).attempts.length, 0);
    assert.equal(f.visual.state(f.id).approvals.at(-1).maxCalls, 1);
  }
  await writeFile(path, original); await f.service.open(f.id); const prepared = await f.visual.hooks.prepareRequest(request); assert.equal(prepared.context.structureReference.width, 160); assert.equal(prepared.context.structureReference.role, 'structure');
});
