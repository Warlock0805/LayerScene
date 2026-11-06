/** 只读核对本轮文档引用、需求正文和任务状态；不验证产品行为。 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const feature = path.join(root, '.scratch/workflow-reliability');
const originalSpecCommit = '10383a900ea66344061ebca37e67a9ecb2bb69e3';
const relative = (file) => path.relative(root, file).replaceAll('\\', '/');
const read = (file) => readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
const arguments_ = process.argv.slice(2);
assert(arguments_.every((arg) => arg.startsWith('--open=')), '只支持 --open=all、--open=none 或 --open=06,07,08');
assert(arguments_.length <= 1, '--open 只能提供一次');
const openArgument = arguments_[0]?.slice('--open='.length) ?? 'all';
const openIds = openArgument === 'all' ? [1, 2, 3, 4, 5, 6, 7, 8]
  : openArgument === 'none' ? [] : openArgument.split(',').map(Number);
assert(openIds.every((id) => Number.isInteger(id) && id >= 1 && id <= 8), '--open 必须为有效任务编号');
assert(new Set(openIds).size === openIds.length, '--open 不能重复任务编号');

const specFile = path.join(feature, 'spec.md');
const originalSpec = execFileSync('git', ['show', `${originalSpecCommit}:.scratch/workflow-reliability/spec.md`], {
  cwd: root, encoding: 'utf8', windowsHide: true,
}).replaceAll('\r\n', '\n');
const spec = read(specFile);
assert(spec.startsWith(originalSpec), '当前规格需求正文与固定原文不一致');
assert(spec.slice(originalSpec.length).startsWith('\n## 当前实施与验收进度\n'), '规格只允许在原文后维护当前进度附录');

const issueFiles = readdirSync(path.join(feature, 'issues')).filter((name) => /^\d{2}-.+\.md$/.test(name)).sort();
assert.equal(issueFiles.length, 8, '当前规格应有八项任务');
const dependencies = { 1: [], 2: [1], 3: [], 4: [], 5: [], 6: [2, 3, 4, 5], 7: [6], 8: [7] };
const statuses = [];
for (const [index, name] of issueFiles.entries()) {
  const id = index + 1;
  const number = String(id).padStart(2, '0');
  const text = read(path.join(feature, 'issues', name));
  assert(name.startsWith(`${number}-`), `任务 ${number} 文件编号不一致`);
  assert(new RegExp(`^# ${number}:`, 'm').test(text), `任务 ${number} 标题编号不一致`);
  assert(/^Status: ready-for-agent$/m.test(text), `任务 ${number} 分诊标签发生变化`);
  assert(new RegExp(`^\\*\\*覆盖：\\*\\* R${number}。$`, 'm').test(text), `任务 ${number} 验收编号不一致`);
  const blocked = text.match(/^\*\*Blocked by:\*\* (.*)$/m)?.[1];
  assert.notEqual(blocked, undefined, `任务 ${number} 缺少依赖字段`);
  const actualDependencies = [...blocked.matchAll(/\((\d{2})-[^)]+\.md\)/g)].map((match) => Number(match[1]));
  assert.deepEqual(actualDependencies, dependencies[id], `任务 ${number} 依赖发生变化`);
  const resolution = text.match(/^\*\*Resolution:\*\* (.+)$/m)?.[1];
  if (openIds.includes(id)) assert.equal(resolution, undefined, `任务 ${number} 应保持开放`);
  else assert.equal(resolution, 'completed', `任务 ${number} 应有明确 completed 记录`);
  statuses.push({ issue: number, resolution: resolution ?? 'open', dependencies: actualDependencies });
}

const documents = [specFile, path.join(feature, 'ticket-plan.md')];
for (const directory of ['issues', 'evidence']) {
  for (const name of readdirSync(path.join(feature, directory)).sort()) {
    if (name.endsWith('.md')) documents.push(path.join(feature, directory, name));
  }
}
let linkCount = 0;
const brokenLinks = [];
for (const file of documents) {
  const text = read(file).replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/gm, '');
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, '');
    if (/^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith('#')) continue;
    const localTarget = decodeURIComponent(target.split('#')[0]);
    if (!localTarget) continue;
    linkCount += 1;
    if (!existsSync(path.resolve(path.dirname(file), localTarget))) brokenLinks.push({ file: relative(file), target });
  }
}
assert.deepEqual(brokenLinks, [], `发现失效本地链接：${JSON.stringify(brokenLinks)}`);
console.log(JSON.stringify({
  boundary: '只读文档结构核对，不代表产品或质量验收通过',
  originalSpecCommit,
  documents: documents.length,
  localLinks: linkCount,
  specBodyPreserved: true,
  issues: statuses,
}, null, 2));
