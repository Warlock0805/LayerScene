import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBridge } from '../src/bridge/server.js';
import { createQueueTransport } from '../src/bridge/queue-transport.js';
import { mkdtemp, rm, writeFile, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../test-support/test-server.js';

const threadId = '01a18b5e-80fa-7bb1-8a3f-2d5ebe268797';

async function fixture(t, options = {}) {
  const {server:bridge,origin:url}=await startTestServer(()=>createBridge({threadId,...options}));
  t.after(() => bridge.close());
  const binding = await (await fetch(`${url}/api/binding`)).json();
  const headers = { 'content-type': 'application/json', 'x-layerscene-session': binding.sessionToken, origin: url };
  return { url, headers, binding,
    submit: (body) => fetch(`${url}/api/requests`, { method: 'POST', headers, body: JSON.stringify({ targetThreadId: threadId, ...body }) }),
    read: async (id) => (await fetch(`${url}/api/requests/${id}`, { headers })).json(),
  };
}

test('网页提交关联绑定聊天，排队回执保持等待，实际回写后可读取回复', async (t) => {
  let delivered;
  const f = await fixture(t, { transport: { async submit(envelope) { delivered = envelope; return { receipt: 'queue-accepted', host: 'test-host', interface: 'external-test' }; } } });
  const res = await f.submit({ requestId: 'request-one', text: '请回复：叠境已收到' });
  assert.equal(res.status, 202);
  let state = await f.read('request-one');
  assert.equal(state.status, 'queued');
  assert.equal(state.targetThreadId, threadId);
  assert.equal(state.text, '请回复：叠境已收到');
  assert.equal(state.response, null);
  const callback = await fetch(delivered.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${delivered.callback.token}` }, body: JSON.stringify({ requestId: 'request-one', targetThreadId: threadId, status: 'completed', response: '叠境已收到', source: { host: 'test-host', interface: 'external-test', responseId: 'reply-one' } }) });
  assert.equal(callback.status, 200);
  state = await f.read('request-one');
  assert.equal(state.status, 'completed');
  assert.equal(state.response, '叠境已收到');
  assert.equal(state.source.responseId, 'reply-one');
  assert.equal(JSON.stringify(state).includes(delivered.callback.token), false);
});

test('通过参数数组提交文字并在聊天实际执行回写后完成，文字原样保留', async (t) => {
  const f = await fixture(t, { transport: createQueueTransport({ executable: process.execPath, prefixArgs: [new URL('../test-support/queue-peer.js', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1')] }) });
  const text = '中文与 "引号"；$(不会执行) `原样`\n第二行';
  await f.submit({ requestId: 'command-one', text });
  let state;
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await f.read('command-one');
    if (state.status === 'completed' || state.status === 'failed') break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(state.status, 'completed', state.error);
  assert.equal(state.response, text);
  assert.equal(state.source.responseId, 'external-peer-response');
});

test('长消息经独占文件在同一聊天完整执行协议及认证回写，重传沿用原请求', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ls-queue-message-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const f = await fixture(t, { prepareRequest: () => ({ context: { frozen: '上下文'.repeat(20000) } }), transport: createQueueTransport({ messageDirectory: directory, executable: process.execPath, prefixArgs: [new URL('../test-support/queue-peer.js', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1')] }) });
  const text = '完整上下文：中文😀"\\'.repeat(200);
  await f.submit({ requestId: 'long-command', text });
  let state;
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await f.read('long-command');
    if (state.status === 'completed' || state.status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(state.status, 'completed', state.error);
  assert.equal(state.response, text);
  assert.equal((await f.submit({ requestId: 'long-command', text })).status, 200);
  assert.equal((await f.read('long-command')).source.responseId, 'external-peer-response');
  const files = await readdir(directory);
  assert.equal(files.length, 1);
  const saved = await readFile(join(directory, files[0]), 'utf8');
  assert.match(saved, /LAYERSCENE_REQUEST_JSON/);
  assert.match(saved, /不创建新聊天/);
  assert.equal(JSON.parse(saved.split('\nLAYERSCENE_REQUEST_JSON\n')[1]).context.frozen, '上下文'.repeat(20000));
});

test('同步进程启动失败明确未接收，原请求重传保持失败', async t => {
  const f = await fixture(t, { transport: createQueueTransport({ executable: 'invalid\0executable' }) });
  await f.submit({ requestId: 'sync-spawn-failure', text: '保留原请求' });
  const state = await f.read('sync-spawn-failure');
  assert.equal(state.status, 'failed', state.error);
  assert.equal(state.reasonCode, 'interface-unavailable');
  assert.match(state.error, /未接收/);
  assert.equal((await (await f.submit({ requestId: 'sync-spawn-failure', text: '保留原请求' })).json()).status, 'failed');
});

test('长消息保存失败明确未接收且不启动消息接口', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ls-queue-storage-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'existing-file');
  await writeFile(path, '原文件');
  // 若调用了该无效程序，会成为 interface-unavailable，而非保存失败。
  const f = await fixture(t, { prepareRequest: () => ({ context: { frozen: '上下文'.repeat(20000) } }), transport: createQueueTransport({ messageDirectory: path, executable: 'invalid\0executable' }) });
  await f.submit({ requestId: 'storage-failure', text: '保留冻结内容' });
  let state;
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await f.read('storage-failure');
    if (state.status !== 'submitting') break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(state.status, 'failed', state.error);
  assert.equal(state.reasonCode, 'message-storage-unavailable');
  assert.equal(await readFile(path, 'utf8'), '原文件');
});

test('长消息接收未知时保留原文件及认证上下文，网络重传不再次派发', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ls-queue-unknown-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const f = await fixture(t, { prepareRequest: () => ({ context: { frozen: '上下文'.repeat(20000) } }), transport: createQueueTransport({ messageDirectory: directory, executable: process.execPath, prefixArgs: [new URL('../test-support/queue-peer.js', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1'), '--hold'], commandTimeoutMs: 60 }) });
  await f.submit({ requestId: 'long-unknown', text: '核对同一原请求' });
  let state;
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await f.read('long-unknown');
    if (state.status !== 'submitting') break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(state.status, 'unknown', state.error);
  const files = await readdir(directory);
  assert.equal(files.length, 1);
  const before = await readFile(join(directory, files[0]));
  assert.equal((await (await f.submit({ requestId: 'long-unknown', text: '核对同一原请求' })).json()).status, 'unknown');
  assert.deepEqual(await readdir(directory), files);
  assert.deepEqual(await readFile(join(directory, files[0])), before);
});

test('拒绝缺少对象结构的回写，原请求继续等待真实回复', async (t) => {
  let delivered;
  const f = await fixture(t, { transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await f.submit({ requestId: 'invalid-event', text: '你好' });
  const response = await fetch(delivered.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${delivered.callback.token}` }, body: 'null' });
  assert.equal(response.status, 400);
  assert.equal((await f.read('invalid-event')).status, 'queued');
});

test('重复提交同一请求不产生新状态，改变内容或绑定聊天会被拒绝', async (t) => {
  const f = await fixture(t, { transport: { async submit() { return { receipt: 'same-accepted-request' }; } } });
  await f.submit({ requestId: 'once', text: '保留这条请求' });
  const again = await f.submit({ requestId: 'once', text: '保留这条请求' });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).receipt.receipt, 'same-accepted-request');
  assert.equal((await f.submit({ requestId: 'once', text: '另一条内容' })).status, 409);
  assert.equal((await f.submit({ requestId: 'other-target', text: '你好', targetThreadId: '00000000-0000-0000-0000-000000000000' })).status, 409);
  assert.equal((await f.read('once')).text, '保留这条请求');
});

test('外部站点、伪造凭据和错误目标均不能完成本地请求', async (t) => {
  let delivered;
  const f = await fixture(t, { transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  const foreign = await fetch(`${f.url}/api/requests`, { method: 'POST', headers: { ...f.headers, origin: 'https://other.example' }, body: JSON.stringify({ requestId: 'foreign', text: '恶意提交', targetThreadId: threadId }) });
  assert.equal(foreign.status, 403);
  const unauthenticated = await fetch(`${f.url}/api/requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: 'missing-session', text: '未授权', targetThreadId: threadId }) });
  assert.equal(unauthenticated.status, 403);
  await f.submit({ requestId: 'protected', text: '真实请求' });
  const callback = (token, patch) => fetch(delivered.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ requestId: 'protected', targetThreadId: threadId, status: 'completed', response: '伪造回复', source: { host: 'host', interface: 'test', responseId: 'response' }, ...patch }) });
  assert.equal((await callback('forged', {})).status, 403);
  assert.equal((await callback(delivered.callback.token, { targetThreadId: 'other-thread' })).status, 409);
  assert.equal((await callback(delivered.callback.token, { response: '' })).status, 400);
  assert.equal((await f.read('protected')).status, 'queued');
});

test('提交结果未知和等待超时保留原请求，核对后的迟到回复仍可完成', async (t) => {
  const failed = await fixture(t, { transport: { async submit() { throw new Error('宿主未连接'); } } });
  await failed.submit({ requestId: 'unavailable', text: '连接失败后仍保留' });
  const state = await failed.read('unavailable');
  assert.equal(state.status, 'unknown');
  assert.match(state.error, /宿主未连接/);
  assert.equal(state.text, '连接失败后仍保留');
  let delivered;
  const timed = await fixture(t, { timeoutMs: 60, transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await timed.submit({ requestId: 'timed-out', text: '请等待实际结果' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal((await timed.read('timed-out')).status, 'unknown');
  const late = await fetch(delivered.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${delivered.callback.token}` }, body: JSON.stringify({ requestId: 'timed-out', targetThreadId: threadId, status: 'completed', response: '迟到', source: { host: 'host', interface: 'test', responseId: 'late' } }) });
  assert.equal(late.status, 200);
  assert.equal((await timed.read('timed-out')).response, '迟到');
});


test('乱序状态与相同完成回写均关联原请求，较旧状态不覆盖执行或完成', async (t) => {
  let delivered;
  let releaseReceipt;
  const f = await fixture(t, { transport: { submit(envelope) { delivered = envelope; return new Promise((resolve) => { releaseReceipt = resolve; }); } } });
  await f.submit({ requestId: 'ordered', text: '依原请求执行' });
  const callback = (patch) => fetch(delivered.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${delivered.callback.token}` }, body: JSON.stringify({ requestId: 'ordered', targetThreadId: threadId, ...patch }) });
  assert.equal((await callback({ status: 'running' })).status, 200);
  releaseReceipt({ receipt: '迟到的入队回执' });
  assert.equal((await f.read('ordered')).status, 'running');
  assert.equal((await callback({ status: 'queued', reasonCode: 'busy' })).status, 200);
  assert.equal((await f.read('ordered')).status, 'running');
  const completed = { status: 'completed', response: '确定的实际回复', source: { host: 'test-host', interface: 'external-test', responseId: 'reply-ordered' } };
  assert.equal((await callback(completed)).status, 200);
  assert.equal((await callback(completed)).status, 200);
  assert.equal((await callback({ status: 'running' })).status, 200);
  assert.equal((await callback({ ...completed, response: '冲突结果' })).status, 409);
  const state = await f.read('ordered');
  assert.equal(state.status, 'completed');
  assert.equal(state.response, '确定的实际回复');
});


test('排队原因仅按宿主证据展示，忙碌与未加载可核实，明确不可达保留拒绝原因', async (t) => {
  const queued = await fixture(t, { transport: { async submit(envelope) { return { receipt: 'accepted', reasonCode: envelope.text === '忙碌请求' ? 'busy' : envelope.text === '未加载请求' ? 'not-loaded' : undefined }; } } });
  for (const [id, text, reason] of [['busy', '忙碌请求', 'busy'], ['unloaded', '未加载请求', 'not-loaded'], ['unverified', '普通请求', 'unverified']]) {
    await queued.submit({ requestId: id, text });
    const state = await queued.read(id);
    assert.equal(state.status, 'queued');
    assert.equal(state.reasonCode, reason);
  }
  const unreachable = await fixture(t, { transport: { async submit() { throw Object.assign(new Error('目标聊天不可达'), { delivery: 'rejected', reasonCode: 'target-unreachable' }); } } });
  await unreachable.submit({ requestId: 'unreachable', text: '原文字' });
  const state = await unreachable.read('unreachable');
  assert.equal(state.status, 'failed');
  assert.equal(state.reasonCode, 'target-unreachable');
  assert.match(state.error, /目标聊天不可达/);
});

test('迟到的提交回执补充原请求证据，超时仍待核实且网络重传不再派发', async (t) => {
  const deliveries = [];
  let release;
  const f = await fixture(t, { timeoutMs: 25, transport: { submit(envelope) { deliveries.push(envelope); return new Promise((resolve) => { release = resolve; }); } } });
  await f.submit({ requestId: 'late-receipt', text: '同一次提交' });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal((await f.read('late-receipt')).status, 'unknown');
  release({ receipt: '已接收但尚无执行结果' });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const retried = await (await f.submit({ requestId: 'late-receipt', text: '同一次提交' })).json();
  assert.equal(retried.status, 'unknown');
  assert.equal(retried.lastConfirmedStatus, 'queued');
  assert.equal(retried.receipt.receipt, '已接收但尚无执行结果');
  assert.equal(deliveries.length, 1);
});


test('队列命令超时保持接收未知，可执行文件不可调用才明确未接收', async (t) => {
  const timed = await fixture(t, { timeoutMs: 2000, transport: createQueueTransport({ executable: process.execPath, prefixArgs: [new URL('../test-support/queue-peer.js', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1'), '--hold'], commandTimeoutMs: 60 }) });
  await timed.submit({ requestId: 'command-timeout', text: '不能依据命令超时重发' });
  let state;
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await timed.read('command-timeout');
    if (state.status !== 'submitting') break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(state.status, 'unknown');
  assert.match(state.error, /是否已接收未知/);
  const unavailable = await fixture(t, { transport: createQueueTransport({ executable: `${process.execPath}-layerscene-missing` }) });
  await unavailable.submit({ requestId: 'interface-missing', text: '原文字保留' });
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await unavailable.read('interface-missing');
    if (state.status !== 'submitting') break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(state.status, 'failed');
  assert.equal(state.reasonCode, 'interface-unavailable');
});
