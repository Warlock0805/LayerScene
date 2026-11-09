import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { localApi } from './local-api.mjs';

const phase = process.argv[2];
assert(['before', 'after', 'final'].includes(phase), '指定 before、after 或 final');
const evidence = new URL('../evidence/', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const projectId = 'dc7daf79-1057-486a-8633-ed49b722933c';
const projectPath = `E:/LayerScene/.runtime/editor-projects/${projectId}/project.json`;
const rewardPath = 'E:/LayerScene/.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json';
const old = JSON.parse(await readFile(new URL('07-intermediate-after-preservation.json', evidence), 'utf8'));
const final = JSON.parse(await readFile(new URL('07-intermediate-final-verification.json', evidence), 'utf8'));
const materialRefs = [...old.files, ...final.files];
const materials = [];
for (const item of materialRefs) {
  const digest = sha(await readFile(item.path));
  assert.equal(digest, item.sha256, '原图片调用材料摘要变化');
  materials.push({ path: item.path, sha256: digest });
}
const rewardSha256 = sha(await readFile(rewardPath));
assert.equal(rewardSha256, old.rewardSha256, '原奖励工程变化');
const originalChanges = [];
for (const name of ['current-session-plan.md', 'execution/reward-current-state.json']) {
  const path = `E:/LayerScene/.scratch/workflow-reliability/${name}`;
  originalChanges.push({ path, sha256: sha(await readFile(path)) });
}
const call = await localApi();
const response = await call(`/api/projects/${projectId}`);
assert.equal(response.status, 200);
const { editorDirty, ...project } = response.body;
assert.equal(editorDirty, false, '原工程存在未保存编辑');
const disk = await readFile(projectPath);
assert.deepEqual(project, JSON.parse(disk), '原工程内存与磁盘不一致');
const tasks = [old.tasks[0].id, old.tasks[1].id, final.taskId].map(id => {
  const task = project.componentGeneration.tasks.find(task => task.id === id);
  const image = project.componentImageCoordination.images.find(image => image.id === task?.imageCoordinationId);
  assert.equal(task?.requestStatus, 'failed');
  assert.equal(task?.inFlight, false);
  assert.equal(image?.owner.state, 'released');
  assert.equal(image?.receipt.workflowEnded, true);
  return { taskId: id, requestId: task.requestId, taskSha256: sha(JSON.stringify(task)), imageSha256: sha(JSON.stringify(image)) };
});
const preserved = { projectId, revision: project.revision, diskSha256: sha(disk), projectSha256: sha(JSON.stringify(project)), rewardSha256, originalChanges, tasks, materials };
if (phase === 'after' || phase === 'final') {
  const before = JSON.parse(await readFile(new URL('02-terminal-wake-before-preservation.json', evidence), 'utf8'));
  assert.deepEqual(preserved, before.preserved, '迟到通知修复期间原工程或材料发生变化');
}
await writeFile(new URL(`02-terminal-wake-${phase}-preservation.json`, evidence), JSON.stringify({ capturedAt: new Date().toISOString(), phase, preserved, scope: '只读核对同一专项、三代已结束请求、31份调用材料、原奖励及两处已有修改；不分配、领取或回写请求。' }, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ phase, projectId, revision: project.revision, historicalTasks: tasks.length, materialFiles: materials.length, editorDirty, rewardUnchanged: true }));
