import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const projectId = '18bd83cc-b36d-4c63-8664-b9f2a8e9cd6b';
const exportId = '6e9f53ce-2638-45a0-a936-1f1f24157f8e';
const base = path.resolve('.runtime/editor-projects', projectId);
const out = path.join(base, 'exports', exportId);
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const [project, manifest, layout, archive] = await Promise.all([
  json(path.join(base, 'project.json')), json(path.join(out, 'manifest.json')),
  json(path.join(out, 'layout.json')), json(path.join(out, 'project.layerscene.json')),
]);
assert.equal(project.revision, 62);
assert.equal(manifest.revision, 62);
const page = project.pages.find(p => p.id === layout.pageId);
assert.equal(layout.layers.length, 17);
assert.equal(layout.layers.filter(l => l.type === 'text').length, 14);
for (const layer of layout.layers) {
  const source = page.instances.find(i => i.id === layer.id);
  assert.ok(source);
  for (const key of ['x', 'y', 'width', 'height']) assert.equal(layer[key], source[key]);
  assert.equal(layer.rotation, source.rotation ?? 0);
  assert.equal(layer.visible, source.visible !== false);
  assert.equal(layer.locked, source.locked === true);
  if (layer.type === 'text') {
    assert.equal(layer.content, source.content);
    assert.deepEqual(layer.style, source.style);
  }
}
for (const asset of manifest.assets) {
  const version = project.versions.find(v => v.id === asset.versionId);
  const [original, exported] = await Promise.all([
    fs.readFile(path.join(base, version.originalFile)), fs.readFile(path.join(out, asset.path)),
  ]);
  assert.deepEqual(exported, original);
  assert.equal(sha(exported), asset.sha256);
  assert.equal(exported.readUInt32BE(16), version.width);
  assert.equal(exported.readUInt32BE(20), version.height);
  assert.equal(asset.source, 'original');
}
assert.equal(manifest.quality.fonts.length, 14);
assert.ok(manifest.quality.fonts.every(f => f.available));
for (const file of archive.files) {
  const bytes = Buffer.from(file.base64, 'base64');
  assert.equal(bytes.length, file.size);
  assert.equal(sha(bytes), file.sha256);
}
const backed = JSON.parse(Buffer.from(archive.files.find(f => f.path === 'project.json').base64, 'base64'));
assert.deepEqual(backed.pages, project.pages);
assert.deepEqual(backed.versions, project.versions);
const result = {
  observedAt: new Date().toISOString(), scope: '真实浏览器保存、图层上移与撤销、资源导出及刷新重开；文件逐项独立核对',
  projectId, exportId, revision: project.revision, pageId: page.id,
  objects: layout.layers.length, ordinaryTexts: 14, geometryAndTextEqual: true,
  originalPngsEqual: manifest.assets, fontsAvailable: true, archiveFiles: archive.files.length,
  archiveHashesValid: true, backupPagesAndVersionsEqual: true, assembly: manifest.quality.assembly,
  screenshots: ['04-browser-layer-order.json', '04-browser-final-export.jpg', '04-browser-final-reopen.jpg'],
};
await fs.writeFile('.scratch/unified-project-coordination/evidence/04-final-browser-export.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({revision: 62, objects: 17, ordinaryTexts: 14, pngs: manifest.assets.length, archiveFiles: archive.files.length, verified: true}));
