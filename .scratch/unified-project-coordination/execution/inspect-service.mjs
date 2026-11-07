import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
const origin = 'http://127.0.0.1:4325';
const home = await fetch(origin);
if (!home.ok) throw new Error(`首页 ${home.status}`);
const cookie = home.headers.get('set-cookie')?.split(';')[0];
if (!cookie) throw new Error('缺少编辑器连接凭据');
const get = async path => {
  const response = await fetch(origin + path, { headers: { cookie } });
  return { status: response.status, body: await response.json() };
};
const location = await get('/api/data-location');
const list = await get('/api/projects');
const dataRoot = location.body.currentDirectory ?? 'E:/LayerScene/.runtime/editor-projects';
const entries = Array.isArray(list.body) ? list.body : list.body.projects;
if (!Array.isArray(entries)) throw new Error(`工程列表格式错误 ${list.status}`);
const projects = [];
for (const meta of entries) {
  const response = await get(`/api/projects/${meta.id}`);
  if (response.status !== 200) {
    projects.push({ id: meta.id, status: response.status, open: false });
    continue;
  }
  const { editorDirty, ...current } = response.body;
  const disk = JSON.parse(await readFile(join(dataRoot, meta.id, 'project.json'), 'utf8'));
  projects.push({ id: meta.id, open: true, revision: current.revision, diskRevision: disk.revision, editorDirty, contentMatchesDisk: isDeepStrictEqual(current, disk) });
}
const snapshot = { capturedAt: new Date().toISOString(), origin, dataRoot, projects };
await mkdir('E:/LayerScene/.scratch/unified-project-coordination/evidence', { recursive: true });
const snapshotPath = process.argv[2] ?? `E:/LayerScene/.scratch/unified-project-coordination/evidence/service-${Date.now()}.json`;
await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(snapshot, null, 2));
