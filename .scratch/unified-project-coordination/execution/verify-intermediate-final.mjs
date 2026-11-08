import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { localApi } from './local-api.mjs';

const root = new URL('../evidence/', import.meta.url);
const runtime = new URL('intermediate-runtime/teal-dd1f00e7/', root);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const audit = JSON.parse(await readFile(new URL('runtime-audit-receipt.json', runtime), 'utf8'));
const finalBytes = await readFile(new URL('runtime-final-receipt.json', runtime));
assert.equal(sha(finalBytes), '4329272d14e559cf083f7bcbc59cd9af43458311c585b19cc3fd2b78dfebeaea');
const final = JSON.parse(finalBytes);
assert.equal(final.actualCalls, 2);
assert.equal(final.lineageActualCalls, 6);
assert.equal(final.unknownDispatchCalls, 0);
assert.equal(final.qualifiedTransparentCount, 0);
assert.equal(audit.attempts.length, 2);
assert.equal(new Set(audit.attempts.map(a => a.executorId)).size, 2);
const files = [];
for (const attempt of audit.attempts) {
  assert.equal(attempt.forkTurns, 'none');
  assert.equal(attempt.reviewResult, 'fail');
  assert.equal(attempt.observedReferenceSha256, '5291973960f52cbef41b7e4f19ebdb925f0a345cb1c53fd042c3ac86585a15f7');
  for (const key of ['delegation', 'package', 'actualParameters', 'rawResult', 'originalPng', 'receipt', 'review']) {
    const item = attempt[key];
    assert.equal(sha(await readFile(item.path)), item.sha256, `${attempt.attemptId}:${key}`);
    files.push({ attemptId: attempt.attemptId, kind: key, path: item.path, sha256: item.sha256 });
  }
  const parameters = JSON.parse(await readFile(attempt.actualParameters.path, 'utf8'));
  assert.deepEqual(Object.keys(parameters).sort(), ['prompt', 'referenced_image_paths', 'transparent_background']);
  assert.equal(parameters.transparent_background, true);
  assert.equal(parameters.referenced_image_paths.length, 1);
  assert.equal(sha(await readFile(parameters.referenced_image_paths[0])), attempt.observedReferenceSha256);
}
const call = await localApi();
const response = await call(`/api/projects/${audit.projectId}`);
assert.equal(response.status, 200);
const project = response.body;
const task = project.componentGeneration.tasks.find(t => t.id === audit.taskId);
const image = project.componentImageCoordination.images.find(i => i.id === audit.imageCoordinationId);
assert.equal(task.requestId, audit.requestId);
assert.equal(task.requestStatus, 'failed');
assert.equal(task.status, 'budget_exhausted');
assert(!task.inFlight);
assert.equal(image.owner.state, 'released');
assert.equal(image.receipt.workflowEnded, true);
assert.equal(project.versions.length, 4);
const browser = JSON.parse(await readFile(new URL('07-rea-intermediate-failed-closeout.json', root), 'utf8'));
assert(browser.normalized_result.steps.every(s => s.status === 'completed'));
assert.equal(browser.normalized_result.completeness.status, 'complete');
assert(!browser.normalized_result.events.items.some(e => e.kind === 'page-error'));
assert.equal(sha(await readFile(new URL('07-rea-intermediate-failed-closeout.png', root))), '8e81f278c84356d00f2f7b74e267c7e0819697f1d8cba64bbd13d00307fb8ebd');
const publicNames = (await readdir(runtime)).filter(name => name.endsWith('.proof.json') || ['04-alpha-01-delegation.json', '06-alpha-01-observation.json', '09-alpha-01-actual-visual-review.json', '11-alpha-02-delegation.json', '12-targeted-retry-check.json', '14-alpha-02-observation.json', '17-alpha-02-actual-visual-review.json', 'host-binding-check.json', 'runtime-audit-receipt.json', 'runtime-final-receipt.json', 'runtime-qa-integrity.json'].includes(name));
for (const name of publicNames) {
  const value = await readFile(new URL(name, runtime), 'utf8');
  assert(!/"(?:token|authorization|cookie|credential|callbackToken|executionToken|secret)"\s*:/i.test(value), `公开记录含凭据键：${name}`);
}
const record = {
  capturedAt: new Date().toISOString(), projectId: project.id, revision: project.revision,
  requestId: task.requestId, taskId: task.id, imageCoordinationId: image.id,
  actualCalls: 2, lineageActualCalls: 6, unknownDispatchCalls: 0,
  requestStatus: task.requestStatus, taskStatus: task.status, inFlight: task.inFlight,
  ownerState: image.owner.state, workflowEnded: image.receipt.workflowEnded,
  qualifiedTransparentCount: 0, existingVersions: project.versions.length,
  files, publicEvidenceFiles: publicNames,
  browser: { evidenceId: browser.evidence_id, completedSteps: browser.normalized_result.steps.length, completeness: browser.normalized_result.completeness.status, pageErrors: 0 },
  scope: '只读复核同一真实原请求的终态、两份实际参数及完整返回、两名隔离执行者和浏览器失败收尾；不新增调用，不代替图片质量审核。',
};
await writeFile(new URL('07-intermediate-final-verification.json', root), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ revision: project.revision, actualCalls: 2, lineageActualCalls: 6, verifiedAttemptFiles: files.length, publicEvidenceFiles: publicNames.length, browserCompletedSteps: record.browser.completedSteps, ownerState: image.owner.state }));
