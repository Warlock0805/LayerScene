import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { localApi } from './local-api.mjs';

const origin = 'http://127.0.0.1:4325';
const projectId = 'dc7daf79-1057-486a-8633-ed49b722933c';
const call = await localApi();
const home = await (await fetch(origin, { redirect: 'error' })).text();
const editorToken = home.match(/name="editor-token" content="([^"]+)"/)?.[1];
assert(editorToken);
const query = new URLSearchParams({ operationId: 'upc-real-editing-01', role: 'editing', requestId: '0a7b933f-b0c2-4d6d-ab29-48ececa0d097' });
const placeholder = { Authorization: 'Bearer ' + '0'.repeat(64) };
const cases = [
  { name: 'no-bearer', query: new URLSearchParams(query), headers: {}, expected: 403 },
  { name: 'invalid-bearer', query: new URLSearchParams(query), headers: placeholder },
  { name: 'editor-auth-is-not-wake-auth', query: new URLSearchParams(query), headers: { 'X-LayerScene-Token': editorToken }, expected: 403 },
  { name: 'missing-explicit-role', query: new URLSearchParams(query), headers: placeholder, expected: 400 },
  { name: 'duplicate-role', query: new URLSearchParams(query), headers: placeholder, expected: 400 },
];
cases[3].query.delete('role');
cases[4].query.append('role', 'editing');
const results = [];
for (const item of cases) {
  const response = await fetch(`${origin}/api/projects/${projectId}/current-session/request-status?${item.query}`, { headers: item.headers, redirect: 'error' });
  const body = await response.json();
  assert(response.status >= 400);
  if (item.expected) assert.equal(response.status, item.expected);
  assert(!JSON.stringify(body).includes(editorToken));
  assert(!Object.keys(body).some(key => ['handoff', 'instructions', 'callback', 'sessionToken', 'token'].includes(key)));
  results.push({ name: item.name, httpStatus: response.status, error: body.error ?? null });
}
const project = await call(`/api/projects/${projectId}`);
assert.equal(project.status, 200);
assert.equal(project.body.revision, 98);
assert.equal(project.body.editorDirty, false);
const record = { capturedAt: new Date().toISOString(), origin, projectId, sourceHead: 'dd65f35e1644d073709ad9fad02135245e308edd', revision: project.body.revision, cases: results, newImageCalls: 0, scope: '正式服务仅GET验证认证/选择器拒绝；未使用旧通知凭据、未POST旧领取，不代表合法Bearer或真实宿主正向验证。' };
await writeFile(new URL('../evidence/02-terminal-wake-formal-api-negative.json', import.meta.url), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(record));
