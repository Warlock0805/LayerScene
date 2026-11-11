import { createHash } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';

const base = '.scratch/open-tasks-20261110/';
const [phase, output] = process.argv.slice(2);
if (!['before-adoption', 'after-adoption'].includes(phase) || !/^p12-successor-[\w-]+\.json$/.test(output ?? '')) throw Error('需要核对阶段和新的证据文件名');
const json = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fixture = await json(base + 'p12-fixture-prepared.json');
const prior = await json(base + 'p12-fixture/p12-successor-before-text.private.json');
const directory = resolve(fixture.dataRoot, fixture.projectId);
const disk = await readFile(join(directory, 'project.json'));
const current = JSON.parse(disk);
const authorization = await json(base + 'p12-authorization.json');
const priorProtection = await json(base + 'p12-protection-audit.json');
const originalConfig = await json(base + 'product-restart-09.json');
const protectedFiles = [];
for (const saved of [...priorProtection.checks.filter(c => c.sha256), ...originalConfig.originalConfigFiles]) {
  const bytes = await readFile(saved.path).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const actual = bytes ? sha(bytes) : null;
  protectedFiles.push({ path: saved.path, sha256: actual, unchanged: actual === (saved.sha256?.toLowerCase() ?? null) });
}
const expected = structuredClone(prior.pages);
const target = expected.find(p => p.id === fixture.pageId)?.instances.find(i => i.id === fixture.instanceId);
if (!equal(target, fixture.targetSnapshot)) throw Error('原目标不符合冻结记录');
if (phase === 'after-adoption') target.content = fixture.requestedText;
const actual = current.pages.find(p => p.id === fixture.pageId)?.instances.find(i => i.id === fixture.instanceId);
const portableIndex = await readFile(join(directory, '.portable', 'index.json'));
if (sha(portableIndex) !== prior.portableRecovery.indexSha256) throw Error('恢复索引与原快照不符');
const storedFiles = JSON.parse(portableIndex).files;
let verifiedStoredFiles = 0;
for (const entry of storedFiles) {
  const path = resolve(directory, entry.path), fromRoot = relative(directory, path);
  if (!fromRoot || fromRoot.startsWith('..') || isAbsolute(fromRoot) || !(await lstat(path)).isFile()) throw Error('恢复文件路径不符');
  if (sha(await readFile(path)) === entry.sha256) verifiedStoredFiles++;
}
const checks = {
  originalFiles: protectedFiles.every(item => item.unchanged),
  scope: current.id === prior.id && current.id === fixture.projectId,
  target: equal(target, actual),
  allPages: equal(expected, current.pages),
  materials: ['components', 'versions', 'referencePlanning', 'portableRecovery'].every(key => equal(prior[key], current[key])),
  restoredFileBytes: storedFiles.length === fixture.archiveFiles - 1 && verifiedStoredFiles === storedFiles.length,
  projectHistory: equal(prior.conversationBindings.projectHistory, current.conversationBindings.projectHistory),
  originalStops: equal(prior.executionStops, current.executionStops),
  imageBudget: authorization.used.imageCalls === 0 && equal(prior.componentImageCoordination, current.componentImageCoordination),
};
const receipt = { at: new Date().toISOString(), phase, projectId: current.id, revision: current.revision, projectSha256: sha(disk), target: actual, checks, verifiedStoredFiles, protectedFiles };
await writeFile(base + output, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
if (Object.values(checks).some(value => !value)) throw Error('有受保护内容不匹配，见核对回执');
console.log(JSON.stringify({ revision: current.revision, checks }));
