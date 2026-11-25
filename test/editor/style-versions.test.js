import {fixtureProductionReview} from '../../test-support/production-review.js';
import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function http(t, f) {
  const {server}=await startTestServer(()=>createEditorServer({ root: f.root, service: f.service }));
  t.after(() => new Promise(r => { server.closeAllConnections(); server.close(r); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const html = await (await fetch(origin)).text(), token = html.match(/name="editor-token" content="([^"]+)/)[1];
  const request = async (action, body) => {
    const response = await fetch(`${origin}/api/projects/${f.id}/${action}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-LayerScene-Token': token }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return { origin, request };
}

// 只替代原skill这一外部依赖；清单、素材入库、装配和定稿均使用公共应用接口。
async function fixture(t, { qualified = true, reviewed = true } = {}) {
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
  await planning.hooks.completeRequest({ context }, { result: { projectId: id, pageId, inputDigest: context.inputDigest, rows: [{ id: 'C01', name: '背景', description: '完整页面背景', outputType: '单图', englishName: 'background' }], ordinaryTexts: [], artworkTexts: [], completions: [], ambiguities: [] } });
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

test('完成页面经明确确认建立正式风格，冻结真实参考、规则和具体合格素材', async t => {
  const f = await fixture(t);
  f.input.confirmation.source = 'project-finalization-api';
  f.input.confirmation.evidence = '受控测试：按明确委托通过公共接口定稿';
  const finalized = await f.service.finalizeStyle(f.id, f.input);
  assert.equal(finalized.version.status, 'formal');
  assert.equal(finalized.version.name, '海岛风格');
  assert.deepEqual(finalized.version.rules, f.input.rules);
  assert.equal(finalized.version.page.id, f.pageId);
  assert.equal(finalized.version.components[0].version.id, f.binding.versionId);
  assert.equal(finalized.version.references[0].sha256, f.reference.sha256);
  assert.equal(finalized.version.confirmation.actor, 'user');
  assert.equal(finalized.version.confirmation.source, 'project-finalization-api');
  assert.equal(finalized.version.confirmation.evidence, '受控测试：按明确委托通过公共接口定稿');
  const library = await f.service.styleVersions(f.id, { pageId: f.pageId, batchId: f.batch.id });
  assert.equal(library.versions[0].available, true);
  assert.equal(library.pageBinding, finalized.version.id);
});

test('编辑与撤销保留正式版本；选择旧风格不迁移页面绑定，保存重开仍可追溯', async t => {
  const f = await fixture(t);
  const first = (await f.service.finalizeStyle(f.id, f.input)).version;
  await f.service.transform(f.id, f.binding.instanceId, { x: 47 });
  await f.service.undo(f.id);
  let library = await f.service.styleVersions(f.id, { pageId: f.pageId });
  assert.deepEqual(library.versions[0].page, first.page);
  assert.equal(library.pageBinding, first.id);
  // 再撤销定稿之前的布局操作，也必须保留正式版本及原页面引用。
  await f.service.undo(f.id);
  library = await f.service.styleVersions(f.id, { pageId: f.pageId });
  assert.equal(library.versions[0].id, first.id);
  assert.equal(library.pageBinding, first.id);
  await f.service.redo(f.id);
  const state = f.service.assemblyState(f.id, f.batch.id);
  await f.service.reviewAssembly(f.id, { batchId: f.batch.id, pageDigest: state.pageDigest, status: 'pass', reviewer: '受控观察', evidence: '恢复布局后重新对照' });
  const second = (await f.service.finalizeStyle(f.id, { ...f.input, pageDigest: state.pageDigest, operationId: 'style-second', name: '海岛风格二版' })).version;
  await f.service.selectStyleVersion(f.id, { versionId: first.id });
  await f.service.save(f.id);
  const reopened = new ProjectService(f.root, { styleAdapter: f.adapter });
  await reopened.open(f.id);
  library = await reopened.styleVersions(f.id, { pageId: f.pageId });
  assert.equal(library.versions.length, 2);
  assert.equal(library.selectedVersionId, first.id);
  assert.equal(library.pageBinding, second.id);
  assert.deepEqual(library.versions[0].page, first.page);
});

test('HTTP定稿要求实际用户确认，当前布局合格，规则完整；拒绝后可继续编辑及明确定稿', async t => {
  const f = await fixture(t, { reviewed: false }), { request } = await http(t, f);
  let response = await request('finalize-style', f.input);
  assert.equal(response.status, 409);
  assert.match(response.body.error, /布局待审核/);
  const state = f.service.assemblyState(f.id, f.batch.id);
  await f.service.reviewAssembly(f.id, { batchId: f.batch.id, pageDigest: state.pageDigest, status: 'pass', reviewer: '受控观察', evidence: '受控整屏对照' });
  for (const confirmation of [undefined, { actor: 'agent-validation', purpose: 'validation', confirmed: true, evidence: '代理验收' }, { ...f.input.confirmation, confirmed: false }]) {
    response = await request('finalize-style', { ...f.input, confirmation });
    assert.equal(response.status, 409);
    assert.match(response.body.error, /实际用户明确确认/);
  }
  response = await request('finalize-style', { ...f.input, rules: { palette: '金绿' } });
  assert.equal(response.status, 409);
  response = await request('finalize-style', f.input);
  assert.equal(response.status, 200);
  const firstId = response.body.version.id;
  response = await request('finalize-style', f.input);
  assert.equal(response.body.replayed, true);
  assert.equal(response.body.version.id, firstId);
  response = await request('style-versions' + `?pageId=${f.pageId}`);
  assert.equal(response.body.versions.length, 1);
  response = await request('select-style', { versionId: firstId });
  assert.equal(response.status, 200);
  await f.service.transform(f.id, f.binding.instanceId, { x: 10 });
  response = await request('finalize-style', { ...f.input, operationId: 'late-page' });
  assert.equal(response.status, 409);
  assert.match(response.body.error, /画布已变化/);
  assert.equal(f.service.current(f.id).pages[0].instances[0].x, 10);
});

test('原skill未审、原素材摘要损坏及范围外未审图片均阻止定稿并定位受影响对象', async t => {
  const unreviewed = await fixture(t, { qualified: false });
  let state = await unreviewed.service.styleVersions(unreviewed.id, { pageId: unreviewed.pageId });
  assert.equal(state.candidate.status, 'candidate');
  assert.equal(state.candidate.issues.some(i => i.instanceId === unreviewed.binding.instanceId && /审核未通过/.test(i.message)), true);
  await assert.rejects(unreviewed.service.finalizeStyle(unreviewed.id, unreviewed.input), /审核未通过/);
  const f = await fixture(t);
  await writeFile(join(f.service.directory(f.id), 'assets', `${f.binding.versionId}.png`), Buffer.from('damaged'));
  state = await f.service.styleVersions(f.id, { pageId: f.pageId });
  assert.equal(state.candidate.issues.some(i => i.versionId === f.binding.versionId && /摘要不符/.test(i.message)), true);
  await assert.rejects(f.service.finalizeStyle(f.id, f.input), /摘要不符/);
  await writeFile(join(f.service.directory(f.id), 'assets', `${f.binding.versionId}.png`), f.png);
  await f.service.importPng(f.id, { name: '手工待审装饰', bytes: f.png });
  state = await f.service.styleVersions(f.id, { pageId: f.pageId });
  assert.equal(state.candidate.issues.some(i => /手工待审装饰.*合格审核/.test(i.message)), true);
  assert.equal(state.candidate.status, 'candidate');
});

test('定稿后丢失视觉参考或原素材，重开定位依赖损坏并保留正式页面及规则', async t => {
  const f = await fixture(t), first = (await f.service.finalizeStyle(f.id, f.input)).version;
  await rm(f.reference.path);
  await rm(join(f.service.directory(f.id), 'assets', `${f.binding.versionId}.png`));
  const reopened = new ProjectService(f.root, { styleAdapter: f.adapter });
  await reopened.open(f.id);
  const state = await reopened.styleVersions(f.id, { pageId: f.pageId });
  assert.equal(state.versions[0].available, false);
  assert.match(state.versions[0].warnings.join('；'), /参考.*原图缺失/);
  assert.match(state.versions[0].warnings.join('；'), /素材缺失/);
  assert.deepEqual(state.versions[0].page, first.page);
  assert.deepEqual(state.versions[0].rules, first.rules);
  assert.equal(state.pageBinding, first.id);
  await assert.rejects(reopened.selectStyleVersion(f.id, { versionId: first.id }), /依赖待恢复/);
});

test('编辑器顶部可查看定稿状态、明确提交风格规则、查看真实素材并返回原画布', async t => {
  const f = await fixture(t), { origin, request } = await http(t, f);
  const page = await openEditorPage({ origin, projectId: f.id }), { $ } = page;
  assert.equal($('#style-button').disabled, false);
  await page.click('.instance');
  await page.click('#style-button');
  assert.equal($('#style-versions').hidden, false);
  assert.equal($('#style-page-formal').hidden, true);
  await page.click('#style-tab-formal');
  assert.equal($('#style-page-formal').hidden, false);
  const guideItems = Array.from($('#style-formal-guide').querySelectorAll('li'), item => item.textContent);
  assert.match(guideItems[0], /组件全部通过审核.*布局已审核通过/);
  assert.ok(guideItems.some(item => item.includes('规划整套 UI')));
  assert.ok(guideItems.some(item => item.includes('保存风格')));
  assert.match($('#style-status').textContent, /组件合格 1\/1.*布局合格/);
  assert.equal($('#style-finalize').disabled, false);
  $('#style-name').value = '海岛风格';
  $('#style-palette').value = '青绿与暖金';
  $('#style-shape').value = '圆角雕花边框';
  $('#style-material').value = '木纹与磨砂金属';
  await page.click('#style-finalize');
  assert.match($('#style-notice').textContent, /正式风格已建立/);
  assert.equal((await request('style-versions')).body.versions.length, 1);
  const frozen = f.service.current(f.id).styleLibrary.versions[0];
  const image = await fetch(`${origin}/api/projects/${f.id}/style-reference/${frozen.id}?referenceId=${f.reference.id}`, { headers: { 'X-LayerScene-Token': (await (await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)/)[1] } });
  assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), f.png);
  assert.equal($('#style-reference-images').children[0].src.includes('style-reference'), true);
  assert.equal($('#style-next-suite').disabled, false);
  await page.click('#style-choose');
  assert.match($('#style-notice').textContent, /已选用 海岛风格/);
  await page.click('#style-back');
  assert.equal($('#workflow-panel').hidden, true);
  assert.equal($('#properties-form').hidden, false);
  assert.equal($('.instance').className.includes('selected'), true);
  $('#properties-form').elements.x.value = '23';
  await $('#properties-form').onsubmit({ target: $('#properties-form'), preventDefault() {} });
  await page.idle();
  assert.equal(f.service.current(f.id).pages[0].instances[0].x, 23);
  await page.click('#style-button');
  assert.match($('#style-status').textContent, /布局待审核/);
  assert.equal($('#style-finalize').disabled, true);
});

test('定稿核对期间的人工编辑受到保护；正式记录字段丢失可定位且不清除原记录', async t => {
  const f = await fixture(t), gate = f.blockNextInspection();
  const finalizing = f.service.finalizeStyle(f.id, f.input);
  await gate.arrived;
  await f.service.transform(f.id, f.binding.instanceId, { x: 77 });
  gate.release();
  await assert.rejects(finalizing, /核对期间工程已变化/);
  assert.equal(f.service.current(f.id).pages[0].instances[0].x, 77);
  await f.service.undo(f.id);
  const first = (await f.service.finalizeStyle(f.id, f.input)).version;
  const saved = await f.service.save(f.id);
  delete saved.styleLibrary.versions[0].components;
  delete saved.styleLibrary.versions[0].rules;
  await writeFile(join(f.service.directory(f.id), 'project.json'), JSON.stringify(saved));
  const reopened = new ProjectService(f.root, { styleAdapter: f.adapter });
  await reopened.open(f.id);
  const state = await reopened.styleVersions(f.id, { pageId: f.pageId });
  assert.equal(state.versions[0].available, false);
  assert.match(state.versions[0].warnings.join('；'), /冻结记录|组件|规则/);
  assert.deepEqual(state.versions[0].page, first.page);
  assert.equal(state.pageBinding, first.id);
});

test('缺审核时顶部定稿面板定位对应图层，返回后仍能在原画布继续编辑', async t => {
  const f = await fixture(t, { qualified: false }), { origin } = await http(t, f);
  const page = await openEditorPage({ origin, projectId: f.id }), { $ } = page;
  await page.click('#style-button');
  assert.equal($('#style-finalize').disabled, true);
  assert.match($('#style-issues').children[0].textContent, /原skill审核未通过/);
  await page.click(`#style-locate-${f.binding.instanceId}`);
  assert.equal($('#workflow-panel').hidden, true);
  assert.equal($('.instance').className.includes('selected'), true);
  assert.equal($('#properties-form').hidden, false);
  assert.equal(f.service.current(f.id).styleLibrary, undefined);
});

test('定稿依赖核对期间可关闭并重新打开面板，迟到状态保留当前选择与输入', async t => {
  const f = await fixture(t), { origin } = await http(t, f);
  const page = await openEditorPage({ origin, projectId: f.id }), { $ } = page;
  await page.click('.instance');
  const gate = f.blockNextInspection(), opening = page.click('#style-button');
  await gate.arrived;
  await page.click('#style-back');
  const closed = $('#workflow-panel').hidden;
  gate.release();
  await opening;
  assert.equal(closed, true);
  await page.click('#style-button');
  $('#style-name').value = '当前草稿';
  assert.equal($('#style-name').value, '当前草稿');
  assert.equal($('.instance').className.includes('selected'), true);
  assert.equal($('#style-finalize').disabled, false);
});

test('正式版本结构损坏逐件隔离，HTTP及真实编辑器仍可查看健康版本和当前页面', async t => {
  const f = await fixture(t), first = (await f.service.finalizeStyle(f.id, f.input)).version;
  const saved = await f.service.save(f.id);
  const changes = [{ components: {} }, { references: {} }, { components: [null] }, { components: [{}] }, { references: [null] }, { references: [{}] }, { rules: {} }];
  const broken = changes.map((changes, index) => ({ ...structuredClone(first), id: randomUUID(), name: `待恢复版本${index}`, ...changes }));
  saved.styleLibrary.versions.push(...broken, null);
  await writeFile(join(f.service.directory(f.id), 'project.json'), JSON.stringify(saved));
  await f.service.open(f.id);
  const { origin, request } = await http(t, f), response = await request(`style-versions?pageId=${f.pageId}`);
  assert.equal(response.status, 200);
  assert.equal(response.body.candidate.status, 'ready');
  assert.equal(response.body.versions[0].available, true);
  for (const version of response.body.versions.slice(1)) {
    assert.equal(version.available, false);
    assert.ok(version.warnings.length);
  }
  assert.equal(response.body.pageBinding, first.id);
  assert.deepEqual(f.service.current(f.id).styleLibrary.versions.at(-1), null);
  const page = await openEditorPage({ origin, projectId: f.id }), { $ } = page;
  await page.click('#style-button');
  for (const version of broken) {
    $('#style-version-select').value = version.id;
    await $('#style-version-select').onchange();
    assert.match($('#style-version-status').textContent, /待恢复|摘要不符|缺失|损坏/);
    assert.equal($('#style-choose').disabled, true);
    assert.equal($('#style-finalize').disabled, false);
  }
  $('#style-version-select').value = first.id;
  await $('#style-version-select').onchange();
  assert.equal($('#style-choose').disabled, false);
  await page.click('#style-back');
  assert.equal($('#workflow-panel').hidden, true);
});

test('定稿草稿按工程和页面隔离，同页关闭重开及切回原工程可恢复自己的名称与规则', async t => {
  const f = await fixture(t), stored = await f.service.save(f.id);
  stored.pages.push({ id: randomUUID(), name: '第二页', width: 600, height: 400, instances: [] });
  await writeFile(join(f.service.directory(f.id), 'project.json'), JSON.stringify(stored));
  await f.service.open(f.id);
  const other = await f.service.create({ name: '另一个风格工程', width: 600, height: 400 });
  const { origin } = await http(t, f), page = await openEditorPage({ origin, projectId: f.id }), { $ } = page;
  const fields = ['name', 'palette', 'shape', 'material', 'effects'];
  const values = prefix => fields.map(field => `${prefix}-${field}`);
  const writeDraft = prefix => fields.forEach(field => { $(`#style-${field}`).value = `${prefix}-${field}`; });
  const readDraft = () => fields.map(field => $(`#style-${field}`).value);
  const selectPage = name => Array.from($('#page-list').children).find(button => button.textContent.startsWith(name + ' · ')).onclick();
  await page.click('#style-button'); writeDraft('首页');
  await page.click('#style-back'); await page.click('#style-button');
  assert.deepEqual(readDraft(), values('首页'));
  await selectPage('第二页'); await page.click('#style-button');
  assert.deepEqual(readDraft(), ['', '', '', '', '']);
  writeDraft('次页');
  await selectPage(stored.pages[0].name); await page.click('#style-button');
  assert.deepEqual(readDraft(), values('首页'));
  await page.click('#home-button');
  let row = $('#projects').children.find(row => row.children[0].textContent === other.name);
  await row.children[1].onclick(); await page.idle(); await page.click('#style-button');
  assert.deepEqual(readDraft(), ['', '', '', '', '']);
  writeDraft('新工程');
  await page.click('#home-button');
  row = $('#projects').children.find(row => row.children[0].textContent === '风格定稿');
  await row.children[1].onclick(); await page.idle(); await page.click('#style-button');
  assert.deepEqual(readDraft(), values('首页'));
  await selectPage('第二页'); await page.click('#style-button');
  assert.deepEqual(readDraft(), values('次页'));
});

test('当前页原任务或装配依赖结构损坏时局部提示并拒绝定稿，冻结正式信息保留', async t => {
  const f = await fixture(t), first = (await f.service.finalizeStyle(f.id, f.input)).version;
  const stored = await f.service.save(f.id), { request } = await http(t, f);
  const corruptions = [
    p => { p.componentGeneration.tasks[0].references = {}; },
    p => { p.componentGeneration.tasks[0].references = [null]; },
    p => { p.componentGeneration.tasks[0].approval = null; },
    p => { p.sceneAssembly.batches[0].source = null; },
    p => { p.sceneAssembly.batches[0].members = {}; },
    p => { p.sceneAssembly.batches[0].texts = {}; }
  ];
  for (const corrupt of corruptions) {
    const damaged = structuredClone(stored); corrupt(damaged);
    await writeFile(join(f.service.directory(f.id), 'project.json'), JSON.stringify(damaged));
    await f.service.open(f.id);
    const response = await request(`style-versions?pageId=${f.pageId}`);
    assert.equal(response.status, 200);
    assert.equal(response.body.candidate.status, 'candidate');
    assert.ok(response.body.candidate.issues.length);
    assert.deepEqual(response.body.versions[0].page, first.page);
    assert.equal(response.body.pageBinding, first.id);
    const rejected = await request('finalize-style', { ...f.input, operationId: randomUUID() });
    assert.equal(rejected.status, 409);
  }
});
