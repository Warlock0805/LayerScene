import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { isAbsolute } from 'node:path';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = () => { throw new Error('alpha冻结包、参考或实际参数不符'); };

// 仅核对已有真实冻结包；不建许可、attempt、观察结论或实际调用记录。
export async function auditAlphaPacket({ packetPath, packageSha256, attemptId, executorId,
  qualifiedSolidSha256, frozenToolArguments }) {
  const bytes = await readFile(packetPath);
  if (sha(bytes) !== packageSha256) fail();
  const packet = JSON.parse(bytes);
  if (packet.schema !== 'component-alpha-task-v1' || packet.attemptId !== attemptId || packet.executorId !== executorId ||
      packet.limit !== 1 || packet.reference?.sha256 !== qualifiedSolidSha256 || !isAbsolute(packet.reference?.path ?? '') ||
      !isDeepStrictEqual(packet.toolArguments, frozenToolArguments)) fail();
  const args = packet.toolArguments;
  if (Object.keys(args).sort().join(',') !== 'prompt,referenced_image_paths,transparent_background' ||
      typeof args.prompt !== 'string' || !args.prompt.trim() || args.transparent_background !== true ||
      !isDeepStrictEqual(args.referenced_image_paths, [packet.reference.path])) fail();
  if (sha(await readFile(packet.reference.path)) !== qualifiedSolidSha256 ||
      packet.governance?.writeScope !== 'own-return-only' || packet.governance?.stopBeforeCall !== true ||
      !isAbsolute(packet.governance?.pauseMarker ?? '') ||
      ['resultJsonPath', 'pngPath', 'receiptPath'].some(key => !isAbsolute(packet.save?.[key] ?? ''))) fail();
  return { packet, packageSha256, referenceSha256: qualifiedSolidSha256 };
}

// 工具边界前由实际执行者保存将原样传给 imagegen 的同一参数对象。
export async function preserveActualToolArguments(path, actualArguments, frozenArguments) {
  if (!isDeepStrictEqual(actualArguments, frozenArguments)) fail();
  const bytes = Buffer.from(JSON.stringify(actualArguments, null, 2) + '\n');
  await writeFile(path, bytes, { flag: 'wx' });
  return { path, sha256: sha(bytes) };
}
