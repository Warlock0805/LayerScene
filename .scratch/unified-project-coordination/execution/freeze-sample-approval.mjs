import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root = 'E:/LayerScene/.scratch/unified-project-coordination';
const entries = [];
for (const stem of ['teal', 'teal2', 'amber']) {
  const source = `${root}/samples/${stem}.png`, list = `${root}/samples/${stem}(组件列表).md`;
  const digest = async path => createHash('sha256').update(await readFile(path)).digest('hex');
  entries.push({ source, sourceSha256: await digest(source), list, listSha256: await digest(list), revision: 1 });
}
const approval = {
  approvedAt: '2026-11-07T03:37:59Z',
  source: '当前聊天用户对专项样本预算问题的明确回复：批准该样本与最多 7 次新额度',
  threadId: '01a1b40e-a7d4-7b20-9b74-a8a631366c26',
  scope: '工程主聊天专项验收',
  plan: `${root}/samples/sample-plan.md`,
  entries,
  callLimits: { 'teal/C01': 1, 'teal/C02': 1, 'teal2/C01': 1, 'amber/C01': 4 },
  phaseCallLimits: { directOnly: { direct: 1, solid: 0, alpha: 0 }, amber: { direct: 1, solid: 1, alpha: 2 } },
  totalLimit: 7,
  visualDraftLimit: 0,
  stopConditions: '见已批准 sample-plan.md；成功即停；未知、保存失败不重生；不额外超时回补；原奖励额度独立保留',
};
const frozenApproval = JSON.stringify(approval, null, 2) + '\n';
try {
  await writeFile(`${root}/samples/approval.json`, frozenApproval, { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST' || JSON.stringify(JSON.parse(await readFile(`${root}/samples/approval.json`, 'utf8'))) !== JSON.stringify(approval)) throw error;
}
const args = ['resources/component-workflow/black-white-pair-ui-assets-2026-10-27/scripts/workflow_guard.py', 'confirmation-receipt'];
for (const entry of entries) args.push('--entry', entry.list, '1');
args.push('--evidence-ref', `${root}/samples/approval.json`, '--confirmed-at', String(Math.floor(Date.parse(approval.approvedAt) / 1000)), '--output-policy', 'transparent-first-v3');
const raw = execFileSync('python', args, { cwd: 'E:/LayerScene', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const receipt = JSON.parse(raw.toString('utf8'));
await writeFile(`${root}/samples/confirmation-receipt.json`, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ approved: true, totalLimit: approval.totalLimit, lists: entries.length, receiptPath: `${root}/samples/confirmation-receipt.json` }));
