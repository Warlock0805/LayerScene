import { createHash } from 'node:crypto';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const id = value => typeof value === 'string' && /^[-A-Za-z0-9_/:.]{1,180}$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const status = value => typeof value === 'string' && /^[-a-z_]{1,80}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const select = (source, predicates) => Object.fromEntries(Object.entries(predicates)
  .filter(([key, predicate]) => predicate(source?.[key])).map(([key]) => [key, source[key]]));

// 只逐字段重建公开投影，不传播 task、owner、locks、work 或任意错误正文。
export function publicHttpProof({ httpStatus, body, requestId, taskId, operationId, operation }) {
  const proof = { schema: 'alpha-intermediate-http-proof-v1', ...select(
    { requestId, taskId, operationId, operation },
    { requestId: id, taskId: id, operationId: id, operation: status }) };
  if (Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) proof.httpStatus = httpStatus;
  if (object(body)) {
    Object.assign(proof, select(body, { status, ok: value => typeof value === 'boolean' }));
    const application = select(body.application, {
      status, executionGranted: value => typeof value === 'boolean', dispatchGranted: value => typeof value === 'boolean',
      workflowEnded: value => typeof value === 'boolean', allQualified: value => typeof value === 'boolean',
      qualifiedCount: count, total: count, actualCalls: value => value === null || count(value),
    });
    if (Object.keys(application).length) proof.application = application;
    const receipt = select(body.application?.receipt, {
      id, taskId: id, requestId: id, sha256: sha, state: status,
      workflowEnded: value => typeof value === 'boolean', allQualified: value => typeof value === 'boolean',
      qualifiedCount: count, total: count,
    });
    if (Object.keys(receipt).length) proof.receipt = receipt;
  }
  return proof;
}

export async function writePublicProof(path, proof) {
  // 调用方传入原 client 生成的白名单对象；再次投影，避免误写完整 HTTP 返回。
  if (!object(proof) || proof.schema !== 'alpha-intermediate-http-proof-v1') throw new Error('公开回执格式不符');
  const within = relative(fileURLToPath(new URL('../', import.meta.url)), resolve(path));
  if (!within || within === '..' || within.startsWith('..\\') || within.startsWith('../') || isAbsolute(within) || !path.endsWith('.json')) throw new Error('公开回执须位于本期独立证据目录');
  const safe = publicHttpProof({ ...proof, body: { status: proof.status, ok: proof.ok, application: {
    ...proof.application, receipt: proof.receipt,
  } } });
  const directory = dirname(resolve(path));
  for (let current = directory; ; current = dirname(current)) {
    try { if ((await lstat(current)).isSymbolicLink()) throw new Error('公开回执路径包含链接'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current === dirname(current)) break;
  }
  await mkdir(directory, { recursive: true });
  const bytes = Buffer.from(JSON.stringify(safe, null, 2) + '\n');
  await writeFile(path, bytes, { flag: 'wx' });
  return { path: resolve(path), sha256: createHash('sha256').update(bytes).digest('hex') };
}
