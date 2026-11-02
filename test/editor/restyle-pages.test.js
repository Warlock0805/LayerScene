import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createRestylePages } from '../../src/editor/restyle-pages.js';

const content = { functions: ['奖励展示及领取操作'], ordinaryTexts: ['奖励展示', '领取', '100'], artworkTexts: [] };
test('上传转换拒绝风格角色作为结构图，未明确功能文字时不创建目标页面', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ls-restyle-')); t.after(() => rm(root, { recursive: true, force: true }));
  const service = new ProjectService(root), project = await service.create({ name: '上传转换', width: 500, height: 250 });
  const planning = createReferencePlanning(service), png = await readFile(new URL('../fixtures/panel.png', import.meta.url));
  const uploadedStyle = await planning.upload(project.id, { name: '风格.png', role: 'style', png: png.toString('base64') });
  const f = { service, planning, png, id: project.id, pageId: project.pages[0].id, reference: uploadedStyle.referencePlanning.references[0] }, restyle = createRestylePages(service, { planning });
  const input = { operationId: 'restyle-reward', sourcePageId: f.pageId, name: '换风格奖励', width: 500, height: 250, styleVersionId: 'formal', structureReferenceId: f.reference.id, instructions: '保留功能组织，使用正式风格', restyleContent: content };
  await assert.rejects(restyle.start(f.id, input), /结构参考/);
  assert.equal(f.service.current(f.id).pages.length, 1);
  const uploaded = await f.planning.upload(f.id, { name: '结构.png', role: 'structure', png: f.png.toString('base64') });
  input.structureReferenceId = uploaded.referencePlanning.references.at(-1).id;
  await assert.rejects(restyle.start(f.id, { ...input, restyleContent: { ...content, functions: [] } }), /功能/);
  await assert.rejects(restyle.start(f.id, { ...input, restyleContent: { ...content, ordinaryTexts: undefined } }), /普通文字/);
  assert.equal(f.service.current(f.id).pages.length, 1);
});
