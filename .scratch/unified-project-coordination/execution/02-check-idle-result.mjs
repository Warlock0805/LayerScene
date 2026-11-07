import fs from 'node:fs/promises';
import { localApi } from './local-api.mjs';
const call = await localApi();
const id = '02bedf9f-2850-4110-8b82-ff5d1e3877e7';
const result = await call(`/api/projects/${id}`);
if (result.status !== 200) throw new Error(`工程读取 ${result.status}`);
const project = result.body;
const diagnostic = await call(`/api/projects/${id}/conversations/diagnostics/probe-773666acd4c767ced14e16316ff5ff31b605e6885473ecf05b54813d1b588bfd`);
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) => !/token|credential|authorization|callback/i.test(key)).map(([key, item]) => [key, redact(item)]));
  return value;
}
const proof = redact({ observedAt: new Date().toISOString(), projectId: id, revision: project.revision,
  requests: project.instanceEditing, drafts: project.conversationBindings?.pendingDrafts,
  diagnostic, scope: '真实宿主原业务回合与正式服务只读查询；候选尚待浏览器采用，图片0' });
await fs.writeFile('.scratch/unified-project-coordination/evidence/02-idle-business-result.json', JSON.stringify(proof, null, 2) + '\n');
console.log(JSON.stringify(proof));
