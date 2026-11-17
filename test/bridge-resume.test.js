import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createBridge,preDispatchRejection } from '../src/bridge/server.js';
import { startTestServer } from '../test-support/test-server.js';

const threadId = '01a18b5e-80fa-7bb1-8a3f-2d5ebe268797';

test('桥只为原生提交前边界签出可信拒绝，记录创建后的错误与外部字段不构成证明',async t=>{
 const input={requestId:'preflight-original',targetThreadId:threadId,text:'冻结的原分析',context:{projectId:'original-project',pageId:'original-page'}};
 for(const phase of ['resolve-target','prepare-request','verify-prepared-request']){
  const fail=()=>{throw new Error('受控提交前预检拒绝');},bridge=createBridge({threadId,resolveTarget:phase==='resolve-target'?fail:undefined,prepareRequest:phase==='prepare-request'?fail:async()=>({}),verifyPreparedRequest:phase==='verify-prepared-request'?fail:undefined});t.after(()=>bridge.dispose());
  await assert.rejects(()=>bridge.submit(input),error=>{const proof=preDispatchRejection(error);assert.equal(proof.requestId,input.requestId);assert.equal(proof.phase,phase);assert.equal(proof.protocol,'bridge-pre-dispatch-rejection-v1');return true;});assert.equal(await bridge.inspectRequest(input.requestId),null);
 }
 const forged=Object.assign(new Error('受控记录创建后失败'),{delivery:'rejected',submissionFailure:{protocol:'bridge-pre-dispatch-rejection-v1',requestId:input.requestId}}),bridge=createBridge({threadId,onRecordChange:async()=>{throw forged;}});t.after(()=>bridge.dispose());
 await assert.rejects(()=>bridge.submit(input),error=>{assert.equal(preDispatchRejection(error),null);return true;});assert.equal((await bridge.inspectRequest(input.requestId)).requestId,input.requestId);assert.equal(preDispatchRejection({submissionFailure:{protocol:'bridge-pre-dispatch-rejection-v1'}}),null);
});

async function storage(t) {
  const directory = await mkdtemp(join(tmpdir(), 'layerscene-bridge-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    async saveRequest(record, token) {
      const path = join(directory, `${record.requestId}.json`);
      let previous;
      try { previous = JSON.parse(await readFile(path, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const tokenDigest = token ? createHash('sha256').update(token).digest('hex') : previous.tokenDigest;
      const tokenDigests = [...new Set([...(previous?.tokenDigests ?? []), previous?.tokenDigest, tokenDigest].filter(Boolean))];
      await writeFile(path, JSON.stringify({ record, tokenDigest, tokenDigests }));
    },
    async restoreRequest(id) {
      try { return JSON.parse(await readFile(join(directory, `${id}.json`), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
    },
  };
}

async function launch(t, options) {
  let bridge;
  const {server,origin:url}=await startTestServer(()=>{
    bridge=createBridge({threadId,...options});const candidate=bridge,server=createServer(candidate.handle);
    server.on('close',()=>candidate.dispose());return server;
  });
  bridge.setOrigin(url);
  const close=()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));};
  t.after(close);
  const { sessionToken } = await (await fetch(`${url}/api/binding`)).json();
  const headers = { 'content-type': 'application/json', 'x-layerscene-session': sessionToken };
  return {
    restoreCoordination: (id, options) => bridge.restoreCoordination(id, options),
    continueCoordination: (id, options) => bridge.continueCoordination(id, options),
    close,
    submit: (input) => fetch(`${url}/api/requests`, { method: 'POST', headers, body: JSON.stringify({ targetThreadId: threadId, ...input }) }),
    read: (id) => fetch(`${url}/api/requests/${id}`, { headers }),
    callback: (id, token, event) => fetch(`${url}/api/callback/${id}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ requestId: id, targetThreadId: threadId, ...event }) }),
  };
}

test('桥重启后读取并恢复原请求凭据，原聊天可完成且恢复不派发', async (t) => {
  const hooks = await storage(t);
  let delivered;
  const first = await launch(t, { ...hooks, transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await first.submit({ requestId: 'original', text: '继续同一组件', context: { taskId: 'task-one' } });
  await first.close();
  const restarted = await launch(t, { ...hooks, timeoutMs: 5, transport: { async submit() { assert.fail('恢复原请求不能再次派发'); } } });
  const restored = await (await restarted.read('original')).json();
  assert.equal(restored.status, 'queued');
  assert.deepEqual(restored.inputContext, { taskId: 'task-one' });
  assert.equal(Object.hasOwn(restored, 'token'), false);
  assert.equal(Object.hasOwn(restored, 'tokenDigest'), false);
  assert.equal((await restarted.callback('original', 'wrong', { status: 'running' })).status, 403);
  assert.equal((await restarted.callback('original', delivered.callback.token, { targetThreadId: '00000000-0000-0000-0000-000000000000', status: 'running' })).status, 409);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await (await restarted.read('original')).json()).status, 'queued');
  const response = await restarted.callback('original', delivered.callback.token, { status: 'completed', response: '原组件完成', source: { host: 'host', interface: 'test', responseId: 'reply' }, result: { taskId: 'task-one' } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).response, '原组件完成');
});

test('重启后直接重提原请求沿用完整完成记录，相同完成幂等且冲突拒绝', async (t) => {
  const hooks = await storage(t);
  let delivered;
  const input = { requestId: 'completed', text: '原批准组件', context: { approvalId: 'approval-one' } };
  const completion = { status: 'completed', response: '已归档原图', source: { host: 'host', interface: 'test', responseId: 'original-reply' }, result: { taskId: 'task-one' } };
  const first = await launch(t, { ...hooks, prepareRequest: async () => ({ context: { taskId: 'task-one' } }), completeRequest: async () => ({ versionId: 'version-one' }), transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await first.submit(input);
  assert.equal((await first.callback(input.requestId, delivered.callback.token, completion)).status, 200);
  await first.close();
  const restarted = await launch(t, { ...hooks, transport: { async submit() { assert.fail('原请求不能再次派发'); } }, prepareRequest: async () => assert.fail('不能重新准备原请求'), completeRequest: async () => assert.fail('不能重复应用原结果') });
  const duplicate = await restarted.submit(input);
  assert.equal(duplicate.status, 200);
  const state = await duplicate.json();
  assert.equal(state.status, 'completed');
  assert.deepEqual(state.context, { taskId: 'task-one' });
  assert.deepEqual(state.source, completion.source);
  assert.deepEqual(state.result, completion.result);
  assert.deepEqual(state.application, { versionId: 'version-one' });
  assert.equal((await restarted.submit({ ...input, text: '另一组件' })).status, 409);
  assert.equal((await restarted.callback(input.requestId, delivered.callback.token, completion)).status, 200);
  assert.equal((await restarted.callback(input.requestId, delivered.callback.token, { ...completion, result: { taskId: 'another-task' } })).status, 409);
  assert.equal((await restarted.callback(input.requestId, delivered.callback.token, { ...completion, response: '另一结果' })).status, 409);
  assert.equal((await (await restarted.read(input.requestId)).json()).application.versionId, 'version-one');
});

test('并发的不同完成回写只保存、应用一份原返回', {timeout:10000}, async (t) => {
  const hooks = await storage(t);
  const progressReady = Promise.withResolvers(), resumeProgress = Promise.withResolvers(), bothCallbacks = Promise.withResolvers();
  let delivered, mutations = 0, updates = Promise.resolve();
  const applied = [];
  const bridge = await launch(t, {
    ...hooks,
    beginMutation() { if (++mutations === 4) bothCallbacks.resolve(); },
    runRecordUpdate(record, update) {
      const operation = updates.then(update);
      updates = operation.catch(() => {});
      return operation;
    },
    async progressRequest() { progressReady.resolve(); await resumeProgress.promise; },
    async completeRequest(record, event) { applied.push(event.response); return { versionId: 'original-version' }; },
    transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } },
  });
  const id = 'concurrent-completion';
  assert.equal((await bridge.submit({ requestId: id, text: '冻结的制作请求' })).status, 202);
  const callback = event => bridge.callback(id, delivered.callback.token, event);
  const progress = callback({status:'running'});
  await progressReady.promise;
  const complete = response => callback({status:'completed',response,source:{host:'controlled',interface:'test',responseId:response}});
  const first = complete('第一份回执'), second = complete('第二份回执');
  await bothCallbacks.promise;
  resumeProgress.resolve();
  assert.equal((await progress).status,200);
  const callbacks = await Promise.all([first,second]);
  assert.deepEqual(callbacks.map(value=>value.status).sort(),[200,409]);
  const accepted = await callbacks.find(value=>value.ok).json();
  assert.deepEqual(applied,[accepted.response]);
  const {record} = await hooks.restoreRequest(id);
  assert.equal(record.status,'completed');
  assert.equal(record.response,accepted.response);
  assert.deepEqual(record.source,accepted.source);
});

test('直接交接到期时，并发失败回写只有一份成为终态', {timeout:10000}, async t=>{
  const hooks=await storage(t),bothCallbacks=Promise.withResolvers();
  let delivered,callbacks=0,updates=Promise.resolve();
  const bridge=await launch(t,{
    ...hooks,
    async beginMutation(){
      if(!delivered)return;
      if(++callbacks===2)bothCallbacks.resolve();
      await bothCallbacks.promise;
    },
    runRecordUpdate(record,update){
      const operation=updates.then(update);
      updates=operation.catch(()=>{});
      return operation;
    },
    transport:{async submit(envelope){delivered=envelope;return {delivery:'direct',handoffAcknowledgement:true};}},
  });
  const id='concurrent-failure-after-deadline';
  assert.equal((await bridge.submit({requestId:id,text:'原冻结交接'})).status,202);
  const before=await(await bridge.read(id)).json();
  assert.equal(before.responseWait.directHandoff,true);
  t.mock.method(Date,'now',()=>Date.parse(before.responseWait.expiresAt)+1);
  const fail=error=>bridge.callback(id,delivered.callback.token,{status:'failed',error});
  const results=await Promise.all([fail('第一份失败回报'),fail('第二份失败回报')]);
  assert.deepEqual(results.map(value=>value.status).sort(),[200,409]);
  const accepted=await results.find(value=>value.ok).json();
  const {record}=await hooks.restoreRequest(id);
  assert.equal(record.status,'failed');
  assert.equal(record.error,accepted.error);
});

test('历史请求经显式证据恢复协调凭据，保存后可回写且始终没有新增派发', async (t) => {
  const hooks = await storage(t);
  const bridge = await launch(t, { ...hooks, transport: { async submit() { assert.fail('恢复协调不能派发'); } } });
  const record = { requestId: 'historical', targetThreadId: threadId, text: '原聊天里的任务', status: 'unknown', revision: 4, lastConfirmedStatus: 'running', context: { taskId: 'old-task' } };
  await assert.rejects(() => bridge.restoreCoordination(record.requestId, { record }), /证据/);
  await assert.rejects(() => bridge.restoreCoordination(record.requestId, { record: { ...record, targetThreadId: '00000000-0000-0000-0000-000000000000' }, evidence: '核对原聊天与原账本' }), /匹配/);
  const recovered = await bridge.restoreCoordination(record.requestId, { record, evidence: '原聊天已结束派发，原账本与任务匹配' });
  assert.equal(recovered.dispatchGranted, false);
  assert.equal(recovered.request.requestId, 'historical');
  assert.equal(Object.hasOwn(recovered.request, 'token'), false);
  assert.equal(Object.hasOwn(recovered.request, 'tokenDigest'), false);
  assert.ok(recovered.callback.url.endsWith('/api/callback/historical'));
  await bridge.close();
  const restarted = await launch(t, hooks);
  assert.equal((await restarted.callback('historical', recovered.callback.token, { status: 'running' })).status, 200);
  assert.equal((await (await restarted.read('historical')).json()).status, 'running');
});

test('首次保存受阻时等待保存结果，保存失败不会向聊天派发', async (t) => {
  let started;
  const saving = new Promise((resolve) => { started = resolve; });
  let rejectSave;
  let delivered = false;
  const bridge = await launch(t, { saveRequest: () => { started(); return new Promise((resolve, reject) => { rejectSave = reject; }); }, transport: { async submit() { delivered = true; return { receipt: 'accepted' }; } } });
  const submitted = bridge.submit({ requestId: 'blocked-save', text: '先保存原请求' });
  await saving;
  assert.equal(delivered, false);
  rejectSave(new Error('磁盘不可写'));
  assert.equal((await submitted).status, 503);
  assert.equal(delivered, false);
});

test('完成记录保存失败及其相同重传均报告保存阻塞，不重复应用完成结果', async (t) => {
  const hooks = await storage(t);
  let delivered;
  let applications = 0;
  const bridge = await launch(t, { ...hooks, async saveRequest(record, token) { if (record.status === 'completed') throw new Error('完成记录不可写'); await hooks.saveRequest(record, token); }, completeRequest: async () => { applications++; return { versionId: 'once' }; }, transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await bridge.submit({ requestId: 'blocked-completion', text: '保留原完成结果' });
  const completion = { status: 'completed', response: '实际完成', source: { host: 'host', interface: 'test', responseId: 'reply' } };
  assert.equal((await bridge.callback('blocked-completion', delivered.callback.token, completion)).status, 503);
  assert.equal((await bridge.callback('blocked-completion', delivered.callback.token, completion)).status, 503);
  assert.equal(applications, 1);
});

test('终态请求重启后保全认证迟到返回，重复由保全钩子核对且原完成结果保持', async (t) => {
  const hooks = await storage(t);
  let delivered;
  const completion = { status: 'completed', response: '原组件已完成', source: { host: 'host', interface: 'test', responseId: 'final-reply' }, result: { taskId: 'task-one' } };
  const first = await launch(t, { ...hooks, completeRequest: async () => ({ versionId: 'original-version' }), transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await first.submit({ requestId: 'terminal-return', text: '保留原任务' });
  assert.equal((await first.callback('terminal-return', delivered.callback.token, completion)).status, 200);
  await first.close();
  const returns = new Set();
  let preserving = false;
  const restarted = await launch(t, { ...hooks, progressRequest: async () => assert.fail('终态不能走普通执行钩子'), async terminalProgressRequest(record, event) {
    assert.equal(preserving, false, '同一终态请求应串行保全');
    preserving = true;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const recovered = returns.has(event.result.operationId);
    returns.add(event.result.operationId);
    preserving = false;
    return { dispatchGranted: false, preserved: true, recovered };
  }, async onRecordChange(record, options) { assert.deepEqual(options, { coordinationOnly: true }); } });
  const late = { status: 'running', result: { operation: 'accept-return', operationId: 'late-one', taskId: 'task-one', arguments: { attempt_id: 'original-attempt' } } };
  assert.equal((await restarted.callback('terminal-return', 'wrong', late)).status, 403);
  assert.deepEqual((await (await restarted.callback('terminal-return', delivered.callback.token, { ...late, result: { ...late.result, operation: 'advance' } })).json()).application, { versionId: 'original-version' });
  const responses = await Promise.all(Array.from({ length: 3 }, () => restarted.callback('terminal-return', delivered.callback.token, late)));
  const states = await Promise.all(responses.map(async (response) => { assert.equal(response.status, 200); return response.json(); }));
  assert.deepEqual(states.map((state) => state.application.recovered), [false, true, true]);
  for (const state of states) {
    assert.equal(state.status, 'completed');
    assert.equal(state.response, completion.response);
    assert.deepEqual(state.source, completion.source);
    assert.deepEqual(state.result, completion.result);
    assert.equal(state.application.dispatchGranted, false);
  }
  await restarted.close();
  const reread = await launch(t, hooks);
  assert.equal((await (await reread.read('terminal-return')).json()).application.preserved, true);
  assert.equal((await reread.callback('terminal-return', delivered.callback.token, completion)).status, 200);
});

test('终态迟到返回保存失败报告503并保留原完成证据', async (t) => {
  const hooks = await storage(t);
  let delivered;
  const completion = { status: 'completed', response: '原完成回复', source: { host: 'host', interface: 'test', responseId: 'final-reply' }, result: { taskId: 'task-one' } };
  const first = await launch(t, { ...hooks, transport: { async submit(envelope) { delivered = envelope; return { receipt: 'accepted' }; } } });
  await first.submit({ requestId: 'blocked-terminal-return', text: '保全原完成' });
  assert.equal((await first.callback('blocked-terminal-return', delivered.callback.token, completion)).status, 200);
  await first.close();
  const restarted = await launch(t, { ...hooks, async saveRequest(record, token) { if (record.application?.preserved) throw new Error('保全记录不可写'); await hooks.saveRequest(record, token); }, async terminalProgressRequest() { return { preserved: true, dispatchGranted: false }; }, async onRecordChange() { assert.fail('保存失败不能触发后续装配通知'); } });
  const late = { status: 'running', result: { operation: 'accept-return', operationId: 'late-one', taskId: 'task-one' } };
  assert.equal((await restarted.callback('blocked-terminal-return', delivered.callback.token, late)).status, 503);
  const state = await (await restarted.read('blocked-terminal-return')).json();
  assert.equal(state.status, 'completed');
  assert.equal(state.response, completion.response);
  assert.deepEqual(state.source, completion.source);
  assert.deepEqual(state.result, completion.result);
  assert.match(state.persistenceError, /保存失败/);
});

test('继续协调只向原聊天发送一次专用信封，未知及重启后重复沿用稳定投递且页面不暴露凭据', async (t) => {
  const hooks = await storage(t);
  const record = { requestId: 'continue-original', targetThreadId: threadId, text: '原组件任务', status: 'unknown', revision: 7, lastConfirmedStatus: 'running', context: { kind: 'component-generation', id: 'task-one', attemptId: 'attempt-one' } };
  const evidence = '原聊天和原账本均已核对，保留原attempt及候选';
  let delivered;
  const bridge = await launch(t, { ...hooks, transport: { async submit(envelope) { assert.equal(delivered, undefined, '不得重复发送继续信封'); delivered = envelope; throw new Error('接收结果未知'); } } });
  const resumed = await bridge.continueCoordination(record.requestId, { record, evidence });
  assert.equal(resumed.dispatchGranted, false);
  assert.equal(resumed.coordination.status, 'unknown');
  assert.equal(delivered.requestId, resumed.coordination.id);
  assert.notEqual(delivered.requestId, record.requestId);
  assert.equal(delivered.targetThreadId, threadId);
  assert.equal(delivered.context.kind, 'component-generation-resume');
  assert.equal(delivered.context.originalRequestId, record.requestId);
  assert.equal(delivered.context.taskId, 'task-one');
  assert.equal(delivered.context.attemptId, 'attempt-one');
  assert.equal(delivered.context.evidence, evidence);
  assert.match(delivered.text, /不得重派原attempt/);
  assert.match(delivered.text, /不得调用图片工具/);
  assert.ok(delivered.callback.url.endsWith(`/api/callback/${record.requestId}`));
  assert.ok(delivered.callback.token);
  assert.equal(JSON.stringify(resumed).includes(delivered.callback.token), false);
  assert.equal(JSON.stringify(resumed).includes(delivered.callback.url), false);
  assert.deepEqual((await bridge.continueCoordination(record.requestId, { record, evidence })).coordination, resumed.coordination);
  assert.equal((await (await bridge.read(record.requestId)).json()).coordinationDelivery.id, resumed.coordination.id);
  await bridge.close();
  const restarted = await launch(t, { ...hooks, transport: { async submit() { assert.fail('重启后不能重投继续信封'); } } });
  const duplicate = await restarted.continueCoordination(record.requestId, { record, evidence });
  assert.deepEqual(duplicate.coordination, resumed.coordination);
  const publicState = await (await restarted.read(record.requestId)).json();
  assert.equal(JSON.stringify(publicState).includes(delivered.callback.token), false);
  assert.equal(JSON.stringify(publicState).includes(delivered.callback.url), false);
  assert.equal((await restarted.callback(record.requestId, delivered.callback.token, { status: 'running' })).status, 200);
});

test('继续信封采用服务端最新核对索引并保持原冻结context，过滤回执中的回写凭据', async (t) => {
  const hooks = await storage(t);
  let delivered;
  const original = { requestId: 'context-original', targetThreadId: threadId, text: '原请求', status: 'unknown', revision: 3, context: { kind: 'component-generation', id: 'task-one', projectId: 'project-one' } };
  const supplied = { ...original, coordinationContext: { projectId: 'project-one', taskId: 'task-one', requestId: original.requestId, attemptId: 'verified-attempt', nextAction: 'inspect' } };
  const bridge = await launch(t, { ...hooks, transport: { async submit(envelope) { delivered = envelope; return { receipt: envelope.callback.token, host: 'host', callback: envelope.callback }; } } });
  await bridge.restoreCoordination(original.requestId, { record: original, evidence: '原记录核对' });
  await assert.rejects(() => bridge.continueCoordination(original.requestId, { record: { ...supplied, coordinationContext: { ...supplied.coordinationContext, taskId: 'another-task' } }, evidence: '核对' }), /不匹配/);
  const result = await bridge.continueCoordination(original.requestId, { record: supplied, evidence: '最新原账本核对' });
  assert.equal(result.coordination.status, 'queued');
  assert.equal(delivered.context.attemptId, 'verified-attempt');
  assert.equal(delivered.context.nextAction, 'inspect');
  assert.deepEqual(result.request.context, original.context);
  assert.equal(JSON.stringify(result).includes(delivered.callback.token), false);
  assert.equal(JSON.stringify(result).includes(delivered.callback.url), false);
});

test('重启后显式继续保留原Bearer，新旧凭据再次重启均可回写且页面隐藏全部摘要', async (t) => {
  const hooks = await storage(t);
  let originalEnvelope;
  const first = await launch(t, { ...hooks, prepareRequest: async () => ({ context: { kind: 'component-generation', id: 'task-dual', projectId: 'project-dual' } }), transport: { async submit(envelope) { originalEnvelope = envelope; return { receipt: 'original-accepted' }; } } });
  await first.submit({ requestId: 'dual-credentials', text: '继续原组件' });
  const original = await (await first.read('dual-credentials')).json();
  await first.close();
  let continuedEnvelope;
  const second = await launch(t, { ...hooks, transport: { async submit(envelope) { continuedEnvelope = envelope; return { receipt: 'resume-accepted' }; } } });
  const continued = await second.continueCoordination(original.requestId, { record: original, evidence: '原任务及原账本核对一致' });
  assert.equal(continued.coordination.status, 'queued');
  assert.notEqual(continuedEnvelope.callback.token, originalEnvelope.callback.token);
  assert.equal((await second.callback(original.requestId, originalEnvelope.callback.token, { status: 'running' })).status, 200);
  assert.equal((await second.callback(original.requestId, continuedEnvelope.callback.token, { status: 'running' })).status, 200);
  await second.close();
  const third = await launch(t, hooks);
  assert.equal((await third.callback(original.requestId, originalEnvelope.callback.token, { status: 'running' })).status, 200);
  assert.equal((await third.callback(original.requestId, continuedEnvelope.callback.token, { status: 'running' })).status, 200);
  assert.equal((await third.callback(original.requestId, 'wrong', { status: 'running' })).status, 403);
  const state = await (await third.read(original.requestId)).json();
  for (const key of ['token', 'tokenDigest', 'tokenDigests']) assert.equal(Object.hasOwn(state, key), false);
  const publicJson = JSON.stringify({ continued, state });
  for (const token of [originalEnvelope.callback.token, continuedEnvelope.callback.token]) {
    assert.equal(publicJson.includes(token), false);
    assert.equal(publicJson.includes(createHash('sha256').update(token).digest('hex')), false);
  }
});

test('原任务制作接续与只读协调分开投递，未知及重启后分别沿用原投递', async (t) => {
  const hooks = await storage(t);
  const record = { requestId: 'production-original', targetThreadId: threadId, text: '原批准组件任务', status: 'queued', revision: 4, context: { id: 'task-production', projectId: 'project-one', kind: 'component-generation' }, coordinationContext: { requestId: 'production-original', taskId: 'task-production', projectId: 'project-one', attemptId: null, canContinue: true, remainingCalls: 2 } };
  const envelopes = [];
  const first = await launch(t, { ...hooks, transport: { async submit(envelope) { envelopes.push(envelope); throw new Error('继续信封接收结果未知'); } } });
  await assert.rejects(() => first.continueCoordination(record.requestId, { record: { ...record, coordinationContext: { ...record.coordinationContext, canContinue: false } }, evidence: '服务端核对', mode: 'production' }), /接续/);
  const coordination = await first.continueCoordination(record.requestId, { record, evidence: '只核对原任务' });
  const production = await first.continueCoordination(record.requestId, { record, evidence: '原批准和原账本剩余额度已核对', mode: 'production' });
  assert.equal(envelopes.length, 2);
  assert.equal(envelopes[0].context.kind, 'component-generation-resume');
  assert.equal(envelopes[1].context.kind, 'component-generation-continue');
  assert.match(envelopes[1].requestId, /-continue-/);
  assert.match(envelopes[1].text, /dispatchGranted=true/);
  assert.match(envelopes[1].text, /未知旧attempt禁重发/);
  assert.notEqual(production.coordination.id, coordination.coordination.id);
  assert.equal(production.coordination.status, 'unknown');
  assert.equal(coordination.coordination.status, 'unknown');
  await first.close();
  const restarted = await launch(t, { ...hooks, transport: { async submit() { assert.fail('两类未知投递均不得重发'); } } });
  assert.deepEqual((await restarted.continueCoordination(record.requestId, { record, evidence: '再次核对', mode: 'production' })).coordination, production.coordination);
  assert.deepEqual((await restarted.continueCoordination(record.requestId, { record, evidence: '再次核对' })).coordination, coordination.coordination);
  const state = await (await restarted.read(record.requestId)).json();
  assert.equal(state.productionDelivery.id, production.coordination.id);
  assert.equal(state.coordinationDelivery.id, coordination.coordination.id);
});

test('并发只读协调与制作接续都持久保留，重复及重启不重投且所有原回写凭据有效', async (t) => {
  const base = await storage(t);
  let saving = Promise.resolve();
  const hooks = {
    saveRequest(record, token) { const operation = saving.then(() => base.saveRequest(record, token)); saving = operation.catch(() => {}); return operation; },
    async restoreRequest(id) { await saving; return base.restoreRequest(id); },
  };
  let originalEnvelope;
  const first = await launch(t, { ...hooks, prepareRequest: async () => ({ context: { id: 'concurrent-task', projectId: 'project-one', kind: 'component-generation' } }), transport: { async submit(envelope) { originalEnvelope = envelope; return { receipt: 'accepted' }; } } });
  await first.submit({ requestId: 'concurrent-modes', text: '原批准组件任务' });
  const original = await (await first.read('concurrent-modes')).json();
  const record = { ...original, coordinationContext: { requestId: original.requestId, taskId: 'concurrent-task', projectId: 'project-one', attemptId: null, canContinue: true, remainingCalls: 2 } };
  await first.close();
  const envelopes = [];
  const second = await launch(t, { ...hooks, transport: { async submit(envelope) { envelopes.push(envelope); await new Promise((resolve) => setTimeout(resolve, 5)); return { receipt: 'continued' }; } } });
  const options = { record, evidence: '服务端已核对原批准和原账本' };
  const [coordination, production] = await Promise.all([second.continueCoordination(record.requestId, options), second.continueCoordination(record.requestId, { ...options, mode: 'production' })]);
  assert.equal(envelopes.length, 2);
  const state = await (await second.read(record.requestId)).json();
  assert.equal(state.coordinationDelivery?.id, coordination.coordination.id);
  assert.equal(state.productionDelivery?.id, production.coordination.id);
  await Promise.all([second.continueCoordination(record.requestId, options), second.continueCoordination(record.requestId, { ...options, mode: 'production' })]);
  assert.equal(envelopes.length, 2);
  for (const envelope of [originalEnvelope, ...envelopes]) assert.equal((await second.callback(record.requestId, envelope.callback.token, { status: 'running' })).status, 200);
  await second.close();
  const third = await launch(t, { ...hooks, transport: { async submit() { assert.fail('重启后两类投递均应保持原投递'); } } });
  const repeated = await Promise.all([third.continueCoordination(record.requestId, options), third.continueCoordination(record.requestId, { ...options, mode: 'production' })]);
  assert.deepEqual(repeated.map((result) => result.coordination.id), [coordination.coordination.id, production.coordination.id]);
  for (const envelope of [originalEnvelope, ...envelopes]) assert.equal((await third.callback(record.requestId, envelope.callback.token, { status: 'running' })).status, 200);
  const finalState = await (await third.read(record.requestId)).json();
  assert.equal(finalState.coordinationDelivery.id, coordination.coordination.id);
  assert.equal(finalState.productionDelivery.id, production.coordination.id);
  assert.equal(finalState.coordinationDeliveries.legacy.id, coordination.coordination.id);
  assert.equal(finalState.productionDeliveries.legacy.id, production.coordination.id);
  for (const key of ['token', 'tokenDigest', 'tokenDigests']) assert.equal(Object.hasOwn(finalState, key), false);
  const publicJson = JSON.stringify({ finalState, repeated });
  for (const envelope of [originalEnvelope, ...envelopes]) {
    assert.equal(publicJson.includes(envelope.callback.token), false);
    assert.equal(publicJson.includes(createHash('sha256').update(envelope.callback.token).digest('hex')), false);
  }
});

for (const production of [false, true]) {
test(`${production ? '制作接续' : '只读协调'}按原权威检查点保存多次继续记录，旧新记录重启均不重投`, async (t) => {
  const hooks = await storage(t);
  const alias = production ? 'productionDelivery' : 'coordinationDelivery';
  const history = production ? 'productionDeliveries' : 'coordinationDeliveries';
  const checkpointA = 'a'.repeat(64);
  const checkpointB = 'b'.repeat(64);
  const record = { requestId: `episodes-${production ? 'production' : 'coordination'}`, targetThreadId: threadId, text: '同一原任务', status: 'queued', revision: 10, context: { id: 'episode-task', projectId: 'project-one', kind: 'component-generation' }, coordinationContext: { taskId: 'episode-task', projectId: 'project-one', canContinue: true }, [alias]: { id: 'legacy-once', status: 'unknown' } };
  record.coordinationContext.requestId = record.requestId;
  const options = (checkpoint) => ({ record: { ...record, coordinationContext: { ...record.coordinationContext, checkpoint } }, evidence: '原权威稳定事实核对', mode: production ? 'production' : undefined });
  const envelopes = [];
  const first = await launch(t, { ...hooks, transport: { async submit(envelope) { envelopes.push(envelope); throw new Error('接收未知'); } } });
  const firstEpisode = await first.continueCoordination(record.requestId, options(checkpointA));
  assert.equal(envelopes.length, 1, '旧版无检查点别名只代表legacy，不能吞掉新检查点');
  assert.equal(firstEpisode.coordination.checkpoint, checkpointA);
  assert.equal(firstEpisode.coordination.status, 'unknown');
  assert.deepEqual((await first.continueCoordination(record.requestId, options(checkpointA))).coordination, firstEpisode.coordination);
  assert.equal(envelopes.length, 1);
  await first.close();
  const second = await launch(t, { ...hooks, transport: { async submit(envelope) { envelopes.push(envelope); throw new Error('接收未知'); } } });
  const secondEpisode = await second.continueCoordination(record.requestId, options(checkpointB));
  assert.equal(envelopes.length, 2);
  assert.notEqual(envelopes[0].callback.token, envelopes[1].callback.token);
  assert.equal(secondEpisode.coordination.checkpoint, checkpointB);
  assert.notEqual(secondEpisode.coordination.id, firstEpisode.coordination.id);
  const state = await (await second.read(record.requestId)).json();
  assert.equal(state[history].legacy.id, 'legacy-once');
  assert.equal(state[history][checkpointA].id, firstEpisode.coordination.id);
  assert.equal(state[history][checkpointB].id, secondEpisode.coordination.id);
  assert.equal(state[alias].id, secondEpisode.coordination.id);
  await second.close();
  const restarted = await launch(t, { ...hooks, transport: { async submit() { assert.fail('已记录的新旧检查点均不能重投'); } } });
  assert.deepEqual((await restarted.continueCoordination(record.requestId, options(checkpointA))).coordination, firstEpisode.coordination);
  assert.deepEqual((await restarted.continueCoordination(record.requestId, options(checkpointB))).coordination, secondEpisode.coordination);
  for (const envelope of envelopes) assert.equal((await restarted.callback(record.requestId, envelope.callback.token, { status: 'running' })).status, 200);
  const restored = await (await restarted.read(record.requestId)).json();
  assert.equal(restored[alias].id, secondEpisode.coordination.id);
  assert.equal(restored[history][checkpointA].id, firstEpisode.coordination.id);
  assert.equal(restored[history][checkpointB].id, secondEpisode.coordination.id);
  for (const key of ['token', 'tokenDigest', 'tokenDigests']) assert.equal(Object.hasOwn(restored, key), false);
});
}
