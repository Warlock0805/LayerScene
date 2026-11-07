import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { localApi } from './local-api.mjs';

const output = 'E:/LayerScene/.scratch/unified-project-coordination/evidence/10-real-service-copy.json';
try { await fs.access(output); throw new Error('已有本次导入证据，先核对原副本，不重复创建'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const source = 'E:/LayerScene/.scratch/unified-project-coordination/evidence/10-browser-fixtures/10-history-independent.layerscene.json';
const archive = JSON.parse(await fs.readFile(source, 'utf8'));
const call = await localApi();
const imported = await call('/api/project-import', { archive });
assert.equal(imported.status, 201);
const id = imported.body.project.id;
assert.notEqual(id, '2c76b7b1-2d4d-445a-b639-e2974751dcd2');
const base = `/api/projects/${id}`;
const pageId = 'ab3c5833-69fa-4789-968c-81519b36e4b2';
const textId = '8418f8a5-f975-4487-ba37-07a5decbec20';
const readProject = response => response.body.project ?? response.body;
const text = project => project.pages.find(p => p.id === pageId).instances.find(n => n.id === textId).content;
const evidence = { observedAt: new Date().toISOString(), scope: '本轮历史种子夹具的正式应用API；实际浏览器验收另行记录', source, sourceSha256: crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex'), projectId: id, importStatus: imported.status, steps: [] };
await fs.writeFile(output, JSON.stringify(evidence, null, 2));
for (const [operation, input, expected] of [
  [`text/${textId}`, { pageId, content: '独立副本文案' }, '独立副本文案'],
  ['undo', {}, '历史素材与文案'],
  ['redo', {}, '独立副本文案'],
  ['save', {}, '独立副本文案'],
  ['open', {}, '独立副本文案'],
]) {
  const response = await call(`${base}/${operation}`, input);
  assert.equal(response.status, 200);
  const project = readProject(response);
  assert.equal(text(project), expected);
  assert.deepEqual(project.versions, imported.body.project.versions);
  evidence.steps.push({ operation, status: response.status, revision: project.revision, content: text(project), versionsEqual: true });
  await fs.writeFile(output, JSON.stringify(evidence, null, 2));
}
evidence.recoverDenied = await call(`${base}/recover-generation`, { requestId: '777f4a6f-c1ec-4b9f-a4e3-2633d940d8c5', evidence: '核对本轮独立副本原请求执行权隔离' });
evidence.advanceDenied = await call(`${base}/advance-assembly`, { batchId: '3a0d7e95-f713-4389-8c5e-b977bb395261', enabled: true });
assert.equal(evidence.recoverDenied.status, 409);
assert.equal(evidence.advanceDenied.status, 409);
const project = (await call(base)).body;
assert.equal(project.sceneAssembly.batches.find(b => b.id === '3a0d7e95-f713-4389-8c5e-b977bb395261').enabled, false);
const backup = await call(`${base}/backup`, {});
assert.equal(backup.status, 200);
const backupPath = `E:/LayerScene/.runtime/upc-acceptance/10-independent-${id}.layerscene.json`;
await fs.mkdir('E:/LayerScene/.runtime/upc-acceptance', { recursive: true });
await fs.writeFile(backupPath, JSON.stringify(backup.body));
evidence.backup = { status: backup.status, path: backupPath, id: backup.body.id, sha256: crypto.createHash('sha256').update(await fs.readFile(backupPath)).digest('hex') };
evidence.paused = true;
evidence.imagesCalled = 0;
await fs.writeFile(output, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({ projectId: id, steps: evidence.steps, recoverDenied: evidence.recoverDenied.status, advanceDenied: evidence.advanceDenied.status, backup: evidence.backup, imagesCalled: 0 }));
