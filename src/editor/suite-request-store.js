import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
// 仅保存本命名空间的回写认证，工程文件不保存凭据。
export function createSuiteRequestStore(service) {
  const directory = join(service.root, '.suite-requests'), path = id => join(directory, `${hash(id)}.json`);
  async function read(id) {
    try {
      const saved = JSON.parse(await readFile(path(id), 'utf8'));
      if (saved.namespace !== 'suite-plan' || saved.record?.requestId !== id || saved.record.context?.kind !== 'suite-plan' || !saved.record.context.projectId) throw new Error('binding');
      return saved;
    } catch (error) { if (error.code === 'ENOENT') return null; throw service.editError('原整套规划认证记录损坏，请核对原请求', 409); }
  }
  async function save(record, token) {
    const old = await read(record.requestId);
    if (old && (old.record.context.projectId !== record.context.projectId || old.record.context.inputDigest !== record.context.inputDigest || old.record.targetThreadId !== record.targetThreadId)) throw service.editError('原整套规划认证绑定冲突', 409);
    const tokenDigest = token ? hash(token) : old?.tokenDigest;
    if (!tokenDigest) throw service.editError('缺少原整套规划回写认证', 409);
    const safe = structuredClone(record);
    if (safe.application) delete safe.application.project;
    await mkdir(directory, { recursive: true });
    const temporary = join(directory, `${randomUUID()}.tmp`);
    await writeFile(temporary, JSON.stringify({ namespace: 'suite-plan', tokenDigest, record: safe }));
    await rename(temporary, path(record.requestId));
  }
  async function restore(id) {
    const saved = await read(id);
    if (!saved) return null;
    if (!service.projects.has(saved.record.context.projectId)) await service.open(saved.record.context.projectId);
    return { record: saved.record, tokenDigest: saved.tokenDigest };
  }
  return { save, restore };
}
