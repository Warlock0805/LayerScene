import { access, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { localApi } from './local-api.mjs';
import { createWorkflowRuntime } from '../../../src/editor/component-runtime.js';

const action = process.argv[2];
assert(['prepare', 'status-before', 'claim', 'inspect', 'status-after'].includes(action));
const cycle = process.argv[3] ?? 'initial';
assert(['initial', 'final'].includes(cycle));
const prefix = cycle === 'final' ? '07-alpha-single-final-host' : '07-alpha-single-host';
const evidence = new URL('../evidence/', import.meta.url);
const output = new URL(`${prefix}-${action}.json`, evidence);
try { await access(output); throw new Error('该步骤证据已存在，必须核对同一原请求，不重复操作'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const projectId = 'dc7daf79-1057-486a-8633-ed49b722933c';
const base = `/api/projects/${projectId}`;
const inputOperationId = cycle === 'final' ? 'upc-alpha-single-files-final-20261109' : 'upc-alpha-single-files-20261109';
const call = await localApi();
const record = { observedAt: new Date().toISOString(), action, projectId, inputOperationId, newImageCalls: 0 };
const operationView = operation => Object.fromEntries(['operationId', 'state', 'role', 'projectId', 'threadId', 'createdAt', 'expiresAt'].filter(key => ['string', 'boolean', 'number'].includes(typeof operation?.[key])).map(key => [key, operation[key]]));
if (action === 'prepare') {
  const response = await call(base);
  assert.equal(response.status, 200);
  const task = response.body.componentGeneration.tasks.find(task => task.id === 'ec08e808-5132-412f-a99a-0f32eaebd481');
  assert(task && !task.inFlight);
  const workflow = await createWorkflowRuntime().requireWorkflowVersion('black-white-pair-ui-assets-2026-11-09-alpha-single');
  const prepared = await call(base + '/conversations/diagnostics', { role: 'editing', confirmed: true, operationId: inputOperationId, context: { kind: 'component-generation', pageId: task.pageId, workflow, source: task.source, references: task.references } });
  record.httpStatus = prepared.status;
  assert.equal(prepared.status, 200, '新的零图片诊断尚未准备成功');
  record.operation = operationView(prepared.body.operation);
  assert(record.operation.operationId?.startsWith('probe-'));
  assert.notEqual(record.operation.operationId, 'probe-7084eda5b773bf463d4a560006ac4784c8ed9142dd33e57e247a42874f3d96a7');
  if (cycle === 'final') {
    const initial = JSON.parse(await readFile(new URL('07-alpha-single-host-prepare.json', evidence), 'utf8'));
    assert.notEqual(record.operation.operationId, initial.operation.operationId);
  }
} else {
  const prepared = JSON.parse(await readFile(new URL(`${prefix}-prepare.json`, evidence), 'utf8'));
  assert.equal(prepared.inputOperationId, inputOperationId);
  const requestId = prepared.operation.operationId;
  assert(requestId?.startsWith('probe-'));
  record.requestId = requestId;
  if (action === 'inspect') {
    const inspected = await call(base + '/conversations/diagnostics/' + requestId);
    record.httpStatus = inspected.status;
    assert.equal(inspected.status, 200);
    record.operation = operationView(inspected.body.operation);
  } else {
    const session = JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/editing-session.json', 'utf8'));
    assert.equal(session.operationId, 'upc-real-editing-01');
    assert.equal(prepared.operation.role, 'editing');
    assert(session.role === undefined || session.role === 'editing');
    const role = 'editing';
    assert.equal(typeof session.sessionToken, 'string');
    if (action === 'claim') {
      const checked = JSON.parse(await readFile(new URL(`${prefix}-status-before.json`, evidence), 'utf8'));
      assert.equal(checked.requestId, requestId);
      assert.equal(checked.status.claimable, true, '未取得明确可领取状态，不提交领取');
      const response = await fetch('http://127.0.0.1:4325' + base + '/current-session/claim', { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.sessionToken }, body: JSON.stringify({ operationId: session.operationId, role, requestId }) });
      const result = await response.json();
      record.httpStatus = response.status;
      record.claimGranted = result.claimGranted;
      assert.equal(response.status, 200);
      if (result.claimGranted === true) {
        assert.equal(typeof result.instructions?.code, 'string');
        assert(!result.instructions.code.includes(session.sessionToken));
        record.handoff = result.handoff;
        record.instructions = { code: result.instructions.code };
      }
    } else {
      const query = new URLSearchParams({ operationId: session.operationId, role, requestId });
      const response = await fetch('http://127.0.0.1:4325' + base + '/current-session/request-status?' + query, { headers: { Authorization: 'Bearer ' + session.sessionToken }, redirect: 'error' });
      const status = await response.json();
      record.httpStatus = response.status;
      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(status).sort(), ['sessionId', 'requestId', 'claimed', 'claimable', 'status'].sort());
      assert.equal(status.requestId, requestId);
      record.status = status;
      if (action === 'status-before') { assert.equal(status.claimed, false); assert.equal(status.claimable, true); }
      else { assert.equal(status.claimed, true); assert.equal(status.claimable, false); }
    }
  }
}
await writeFile(output, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(record, null, 2));
