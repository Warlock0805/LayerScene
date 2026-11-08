import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { publicHttpProof } from './public-http-proof.mjs';

const origin = 'http://127.0.0.1:4325';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error(message); };
const allowedOperations = new Set(['execution-start', 'execution-wait', 'reference', 'initialize',
  'advance', 'image-started', 'accept-return', 'return-blocked', 'commit-reviewed', 'reject-reviewed',
  'inspect', 'closeout']);

// 本模块导入时不读信封、不联网。expected 由 root 的真实交接提供，不能从信封自行推导。
export async function openOriginalCallback({ envelopePath, expected }) {
  const required = ['rawSha256', 'requestId', 'targetThreadId', 'taskId', 'projectId', 'executorId', 'imageCoordinationId'];
  if (!isObject(expected) || required.some(key => typeof expected[key] !== 'string' || !expected[key])) fail('缺少原交接核验字段');
  if (!/^[a-f0-9]{64}$/.test(expected.rawSha256)) fail('原信封摘要格式不符');
  const raw = await readFile(envelopePath);
  if (hash(raw) !== expected.rawSha256) fail('原信封字节摘要不符');
  const text = raw.toString('utf8').replace(/^\uFEFF/, '');
  let envelope;
  try {
    if (expected.format === 'delivery-message') {
      const marker = '\nLAYERSCENE_REQUEST_JSON\n';
      const position = text.lastIndexOf(marker);
      if (position < 0) fail('原交接标记缺失');
      envelope = JSON.parse(text.slice(position + marker.length));
    } else if (expected.format === undefined || expected.format === 'json') envelope = JSON.parse(text);
    else fail('原信封格式未明确支持');
  } catch { fail('原信封格式核验失败'); }
  if (!isObject(envelope) || envelope.requestId !== expected.requestId || envelope.targetThreadId !== expected.targetThreadId ||
      envelope.context?.id !== expected.taskId || envelope.context?.projectId !== expected.projectId ||
      envelope.executionContract?.protocol !== 'component-image-coordination-v1') fail('原信封请求、聊天、任务或工程归属不符');
  const callback = envelope.callback;
  const callbackUrl = `${origin}/api/component-codex/callback/${encodeURIComponent(expected.requestId)}`;
  if (!isObject(callback) || callback.url !== callbackUrl || typeof callback.token !== 'string' ||
      callback.token.length < 32 || /[\r\n]/.test(callback.token)) fail('原回写地址或凭据核验失败');
  const url = new URL(callback.url);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash) fail('原回写地址不符');
  const token = callback.token;
  const used = new Set();
  let closed = false;
  const pins = Object.freeze({ ...expected });
  function safeProof(input) {
    const proof = publicHttpProof(input);
    const serialized = JSON.stringify(proof);
    if (serialized.includes(token) || serialized.includes(callbackUrl) || /Bearer /i.test(serialized)) {
      return publicHttpProof({ ...input, body: undefined });
    }
    return proof;
  }

  // fullBody 仅供同一进程后续事务使用；不得写盘、打印或作为公开回执。
  async function post(payload) {
    if (closed) fail('原回写 client 已关闭');
    if (!isObject(payload) || payload.requestId !== pins.requestId || payload.targetThreadId !== pins.targetThreadId ||
        !['running', 'completed', 'failed', 'unknown'].includes(payload.status)) fail('回写请求或状态不符');
    const result = payload.result;
    if (!isObject(result) || result.taskId !== pins.taskId || result.coordinatorThreadId !== pins.targetThreadId ||
        result.executorId !== pins.executorId || result.imageCoordinationId !== pins.imageCoordinationId) fail('回写执行归属不符');
    if (payload.status === 'running' && !allowedOperations.has(result.operation)) fail('回写操作不在本执行者范围');
    if (result.operation === 'execution-claim') fail('领取由原主聊天单独处理');
    const operationId = result.operationId;
    if (payload.status === 'running' && result.operation !== 'execution-start' && result.operation !== 'execution-wait' &&
        (typeof operationId !== 'string' || !/^[-A-Za-z0-9_]{1,100}$/.test(operationId))) fail('缺少本次唯一操作标识');
    const body = JSON.stringify(payload);
    if (body.includes(token) || body.includes(callbackUrl) || /"(?:authorization|callback|callbackToken|sessionToken)"\s*:/i.test(body)) fail('回写正文含认证材料');
    const key = operationId ?? `${payload.status}:${result.operation ?? 'terminal'}`;
    if (used.has(key)) fail('本操作已尝试发送，须核对同一次原结果');
    used.add(key);
    let response;
    try {
      response = await fetch(callbackUrl, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body });
    } catch { return { transportState: 'unknown', publicProof: safeProof({ requestId: pins.requestId, taskId: pins.taskId,
      operationId, operation: result.operation }), fullBody: null }; }
    let fullBody;
    try { fullBody = await response.json(); }
    catch { return { transportState: 'response-unreadable', httpStatus: response.status, fullBody: null,
      publicProof: safeProof({ httpStatus: response.status, requestId: pins.requestId, taskId: pins.taskId,
        operationId, operation: result.operation }) }; }
    return { transportState: 'response-received', httpStatus: response.status, ok: response.ok, fullBody,
      publicProof: safeProof({ httpStatus: response.status, body: fullBody, requestId: pins.requestId,
        taskId: pins.taskId, operationId, operation: result.operation }) };
  }
  return Object.freeze({ post, close() { closed = true; },
    binding: Object.freeze({ requestId: pins.requestId, taskId: pins.taskId, targetThreadId: pins.targetThreadId,
      projectId: pins.projectId, executorId: pins.executorId, imageCoordinationId: pins.imageCoordinationId,
      envelopeSha256: pins.rawSha256 }) });
}
