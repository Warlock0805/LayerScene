import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBridge } from '../src/bridge/server.js';
import { openBridgePage, until } from '../test-support/bridge-page.js';
import { startTestServer } from '../test-support/test-server.js';

const threadId = '01a18b5e-80fa-7bb1-8a3f-2d5ebe268797';
async function serve(t, options = {}) {
  const delivered = [];
  const {server:bridge,origin:url}=await startTestServer(()=>createBridge({threadId,transport:{async submit(envelope){delivered.push(envelope);return {receipt:'已接收'};}},...options}));
  t.after(() => bridge.close());
  return { url, delivered };
}

test('网页重复点击沿用一次请求，明确新建允许相同文字成为另一可追踪请求', async (t) => {
  const service = await serve(t);
  const page = await openBridgePage(t, service.url);
  await Promise.all([page.submit('相同文字'), page.submit('相同文字')]);
  assert.equal(service.delivered.length, 1);
  const firstId = service.delivered[0].requestId;
  await page.click('new-request');
  await page.submit('相同文字');
  assert.equal(service.delivered.length, 2);
  assert.notEqual(service.delivered[1].requestId, firstId);
  assert.equal(page.elements.get('requests').children.length, 2);
});

test('断连保留已确认状态，恢复连接和刷新只读取原请求并接收离线期间的完成', async (t) => {
  const service = await serve(t);
  const page = await openBridgePage(t, service.url);
  await page.submit('断连期间仍在处理');
  await until(() => page.elements.get('result').dataset.status === 'queued');
  page.network.offline = true;
  await until(() => page.elements.get('connection')?.textContent.includes('连接中断'));
  assert.equal(page.elements.get('result').dataset.status, 'queued');
  const envelope = service.delivered[0];
  const response = await fetch(envelope.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${envelope.callback.token}` }, body: JSON.stringify({ requestId: envelope.requestId, targetThreadId: threadId, status: 'completed', response: '离线期间的实际回复', source: { host: 'test-host', interface: 'external-test', responseId: 'offline-result' } }) });
  assert.equal(response.status, 200);
  page.network.offline = false;
  await page.click('reconnect');
  assert.equal(page.elements.get('result').dataset.status, 'completed');
  assert.equal(page.elements.get('response').textContent, '离线期间的实际回复');
  page.close();
  const reopened = await openBridgePage(t, service.url, { storage: page.storage, network: page.network });
  assert.equal(reopened.elements.get('result').dataset.status, 'completed');
  assert.equal(reopened.elements.get('message').value, '断连期间仍在处理');
  assert.equal(reopened.network.posts, 1);
  assert.equal(service.delivered.length, 1);
});


test('较早发出的查询迟到时不会将页面已确认的完成状态回退', async (t) => {
  const service = await serve(t);
  const page = await openBridgePage(t, service.url);
  await page.submit('保护已确认结果');
  await until(() => page.elements.get('result').dataset.status === 'queued');
  page.network.deferNextRead = true;
  await until(() => page.network.releaseRead);
  const envelope = service.delivered[0];
  await fetch(envelope.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${envelope.callback.token}` }, body: JSON.stringify({ requestId: envelope.requestId, targetThreadId: threadId, status: 'completed', response: '保留这个完成结果', source: { host: 'test-host', interface: 'external-test', responseId: 'preserved-result' } }) });
  await page.click('reconnect');
  assert.equal(page.elements.get('result').dataset.status, 'completed');
  page.network.releaseRead();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(page.elements.get('result').dataset.status, 'completed');
  assert.equal(page.elements.get('response').textContent, '保留这个完成结果');
});


test('提交响应丢失后只查询稳定请求，超时与刷新保持待核实而不自动重发', async (t) => {
  const service = await serve(t, { timeoutMs: 25 });
  const network = { offline: false, posts: 0, dropPostResponse: true };
  const page = await openBridgePage(t, service.url, { network });
  await page.submit('未知结果保留原请求');
  assert.equal(page.elements.get('result').dataset.status, 'unknown');
  const originalId = service.delivered[0].requestId;
  await new Promise((resolve) => setTimeout(resolve, 60));
  await page.click('reconnect');
  assert.equal(page.elements.get('result').dataset.status, 'unknown');
  assert.match(page.elements.get('request-id').textContent, new RegExp(originalId));
  page.close();
  const reopened = await openBridgePage(t, service.url, { storage: page.storage, network });
  assert.equal(reopened.elements.get('result').dataset.status, 'unknown');
  assert.match(reopened.elements.get('detail').textContent, /超时/);
  assert.equal(network.posts, 1);
  assert.equal(service.delivered.length, 1);
});


test('网页按已核实的忙碌与未加载原因反馈，普通入队不推断原因', async (t) => {
  for (const [reasonCode, expected] of [['busy', /宿主报告聊天忙碌/], ['not-loaded', /宿主报告聊天未加载/], [undefined, /排队原因待核实/]]) {
    const service = await serve(t, { transport: { async submit() { return { receipt: 'accepted', reasonCode }; } } });
    const page = await openBridgePage(t, service.url);
    await page.submit('等待原请求');
    await until(() => page.elements.get('result').dataset.status === 'queued');
    assert.match(page.elements.get('detail').textContent, expected);
    page.close();
  }
});
