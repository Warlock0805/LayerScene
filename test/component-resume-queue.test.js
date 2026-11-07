import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBridge } from '../src/bridge/server.js';
import { createQueueTransport } from '../src/bridge/queue-transport.js';

for (const protocol of ['component-execution-v1','component-image-coordination-v1'])for (const production of [false, true]) {
test(`实际队列进程收到${protocol==='component-image-coordination-v1'?'图片级':'组件'}${production ? '制作接续' : '只读协调'}专用指令并回写原请求，重复继续只执行一次`, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'layerscene-resume-queue-'));
  const peer = join(directory, 'controlled-queue.mjs');
  const callsPath = join(directory, 'calls.jsonl');
  await writeFile(peer, String.raw`
import { appendFile } from 'node:fs/promises';
const [callsPath, command, threadFlag, threadId, messageFlag, message] = process.argv.slice(2);
if (command !== 'queue' || threadFlag !== '--thread' || messageFlag !== '--message') process.exit(3);
const [instructions, json] = message.split('\nLAYERSCENE_REQUEST_JSON\n');
const envelope = JSON.parse(json);
if (envelope.targetThreadId !== threadId) process.exit(4);
const requestId = envelope.context.originalRequestId;
const response = await fetch(envelope.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + envelope.callback.token }, body: JSON.stringify({ requestId, targetThreadId: threadId, status: 'unknown', error: '受控脚本已核对原请求，原attempt继续保留' }) });
await appendFile(callsPath, JSON.stringify({ instructions, deliveryId: envelope.requestId, requestId, status: response.status, kind: envelope.context.kind, executionContract: envelope.executionContract, execution: envelope.execution }) + '\n');
if (!response.ok) process.exit(5);
process.stdout.write('controlled-resume-accepted');
`);
  const stored = new Map();
  const threadId = '01a18b5e-80fa-7bb1-8a3f-2d5ebe268797';
  const bridge = createBridge({ threadId, transport: createQueueTransport({ executable: process.execPath, prefixArgs: [peer, callsPath] }), async saveRequest(record, token) { stored.set(record.requestId, { record: structuredClone(record), tokenDigest: token ? createHash('sha256').update(token).digest('hex') : stored.get(record.requestId).tokenDigest }); }, async restoreRequest(id) { return structuredClone(stored.get(id)); } });
  const url = await bridge.listen(0);
  t.after(async () => { await bridge.close(); await rm(directory, { recursive: true, force: true }); });
  const record = { requestId: 'queue-original', targetThreadId: threadId, text: '原组件请求', status: 'unknown', revision: 5, lastConfirmedStatus: 'running', executionContract: {protocol:'component-execution-v1',owner:'component-production-conversation',forkTurns:'none'}, execution: {state:'running',executorId:'original-fresh-agent',startedAt:'2026-11-06T01:00:00Z'}, context: { kind: 'component-generation', id: 'original-task', projectId: 'project-one' }, coordinationContext: { requestId: 'queue-original', taskId: 'original-task', projectId: 'project-one', attemptId: 'old-attempt', canContinue: true } };
  record.executionContract.protocol=protocol;
  if(protocol==='component-image-coordination-v1'){record.context.imageCoordinationId='original-image';record.coordinationContext.imageCoordinationId='original-image';}
  const options = { record, evidence: '原账本和原聊天已核对', mode: production ? 'production' : undefined };
  const resumed = await bridge.continueCoordination(record.requestId, options);
  assert.equal(resumed.coordination.status, 'queued');
  assert.equal(resumed.dispatchGranted, false);
  const calls = (await readFile(callsPath, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].status, 200);
  assert.equal(calls[0].requestId, record.requestId);
  assert.equal(calls[0].deliveryId, resumed.coordination.id);
  assert.equal(calls[0].kind, production ? 'component-generation-continue' : 'component-generation-resume');
  assert.equal(calls[0].executionContract.protocol,protocol);
  assert.equal(calls[0].execution.executorId,'original-fresh-agent');
  assert.match(calls[0].instructions,/collaboration\.followup_task/);
  assert.match(calls[0].instructions,/fork_turns="none"/);
  assert.doesNotMatch(calls[0].instructions,/本请求使用planning-execution-v1/);
  assert.doesNotMatch(calls[0].instructions, /updateText/);
  assert.match(calls[0].instructions, /callback.*context\.originalRequestId/);
  assert.match(calls[0].instructions, /inspect/);
  assert.match(calls[0].instructions, /accept-return/);
  assert.doesNotMatch(calls[0].instructions, /缺少workflow字段时从组件工作流检查入口定位/);
  assert.match(calls[0].instructions, /缺少.*版本.*指纹.*停止/);
  if (production) {
    assert.match(calls[0].instructions, /dispatchGranted===true/);
    assert.match(calls[0].instructions, /实际image_gen调用前.*image-started/);
    assert.match(calls[0].instructions, /attempt_id.*executor.*evidence/);
    assert.match(calls[0].instructions, /execution_queued.*不把排队当作失败/);
    assert.match(calls[0].instructions, /原批准.*剩余/);
    assert.match(calls[0].instructions, /原契约.*initialize/);
  } else {
    assert.match(calls[0].instructions, /不得.*advance/);
    assert.match(calls[0].instructions, /不得.*image_gen/);
  }
  await bridge.continueCoordination(record.requestId, options);
  assert.equal((await readFile(callsPath, 'utf8')).trim().split('\n').length, 1);
  const { sessionToken } = await (await fetch(`${url}/api/binding`)).json();
  const state = await (await fetch(`${url}/api/requests/${record.requestId}`, { headers: { 'x-layerscene-session': sessionToken } })).json();
  assert.equal(state.status, 'unknown');
  assert.match(state.error, /受控脚本已核对原请求/);
  assert.equal(Object.hasOwn(state, 'token'), false);
  assert.equal(Object.hasOwn(state, 'tokenDigest'), false);
  assert.doesNotMatch(JSON.stringify({ resumed, state }), /Bearer|callback/);
});
}
