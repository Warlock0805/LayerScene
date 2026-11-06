import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../src/editor/project-service.js';
import { createReferencePlanning } from '../src/editor/reference-planning.js';
import { createComponentGeneration } from '../src/editor/component-generation.js';
import { fixtureProductionReview } from './production-review.js';
// 只替代原skill这一外部依赖；清单、素材入库、装配和定稿均使用公共应用接口。
export async function formalStyleFixture(t, { qualified = true, reviewed = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ls-style-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 }));
  let delivery, deliveryGate;
  const adapter = async request => {
    assert.equal(request.operation, 'delivery');
    if (deliveryGate) { const gate = deliveryGate; deliveryGate = null; gate.arrive(); await gate.wait; }
    if (!qualified) throw new Error('原skill审核未通过');
    return delivery;
  };
  const service = new ProjectService(root, { styleAdapter: adapter, reuseAdapter: adapter });
  const project = await service.create({ name: '风格定稿', width: 500, height: 250 });
  const id = project.id, pageId = project.pages[0].id, planning = createReferencePlanning(service);
  const png = await readFile(new URL('../test/fixtures/panel.png', import.meta.url));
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
