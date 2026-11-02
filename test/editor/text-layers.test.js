import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { once } from 'node:events';
import { createEditorServer } from '../../src/editor/server.js';

test('普通文字与数值独立编辑，保存重开保留文字样式和布局以及底板原图', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-text-'));
  try {
    const service = new ProjectService(root);
    const p = await service.create({ name: '购买面板', width: 720, height: 1280 });
    const png = await readFile(new URL('../fixtures/panel.png', import.meta.url));
    const imported = await service.importPng(p.id, { name: '按钮底板', bytes: png });
    const withTitle = await service.addText(p.id, { name: '按钮文案', content: '购买' });
    const title = withTitle.pages[0].instances.at(-1);
    assert.equal(title.type, 'text');
    assert.equal(title.content, '购买');
    const withValue = await service.addText(p.id, { name: '价格', content: '100', role: 'value' });
    const value = withValue.pages[0].instances.at(-1);
    await service.updateText(p.id, title.id, { content: '立即购买', style: { fontFamily: 'Missing Game Font', fontSize: 28, color: '#ffee55', textAlign: 'center', fontWeight: 700, lineHeight: 1.5 } });
    await service.updateText(p.id, value.id, { content: '250' });
    await service.transform(p.id, title.id, { x: 24, y: 36, width: 220, height: 56, rotation: 5 });
    const saved = await service.save(p.id);
    const reopened = await new ProjectService(root).open(p.id);
    assert.deepEqual(reopened.pages[0].instances, saved.pages[0].instances);
    assert.equal(reopened.pages[0].instances[1].style.fontFamily, 'Missing Game Font');
    assert.equal(reopened.pages[0].instances[2].content, '250');
    assert.equal(reopened.pages[0].instances[2].role, 'value');
    assert.deepEqual(await service.asset(p.id, imported.versions[0].id), png);
    assert.equal(reopened.versions.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('编辑器入口可添加和修改文字，艺术字图片保留明确文案归属，重开旧图片工程仍可编辑', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-text-http-'));
  const server = createEditorServer({root}); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const html = await (await fetch(base)).text();
    const token = html.match(/name="editor-token" content="([^"]+)"/)[1];
    const send = (path, body) => fetch(base + path, {method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});
    const p = await (await send('/api/projects', {name:'文字页面',width:720,height:1280})).json();
    const path = `/api/projects/${p.id}`;
    const png = await readFile(new URL('../fixtures/panel.png', import.meta.url));
    await send(`${path}/import`, {name:'底板',png:png.toString('base64')});
    await send(`${path}/save`, {});
    await send(`${path}/open`, {});
    const response = await send(`${path}/text`, {name:'标题',content:'领取奖励'});
    assert.equal(response.status, 200);
    const added = await response.json(), layer = added.pages[0].instances.at(-1);
    const edited = await send(`${path}/text/${layer.id}`, {content:'奖励已领取',style:{fontSize:36,textAlign:'right'}});
    assert.equal(edited.status, 200);
    const art = await (await send(`${path}/import`, {name:'胜利艺术字',png:png.toString('base64'),artworkText:'胜利'})).json();
    assert.deepEqual(art.components.at(-1).textTreatment, {kind:'artwork',content:'胜利'});
    assert.equal(art.pages[0].instances.length, 3);
    const invalid = await send(`${path}/text/${layer.id}`, {style:{fontSize:-1}});
    assert.equal(invalid.status, 400);
    await send(`${path}/save`, {});
    const reopened = await (await send(`${path}/open`, {})).json();
    assert.equal(reopened.pages[0].instances[1].content, '奖励已领取');
    assert.equal(reopened.pages[0].instances[1].style.textAlign, 'right');
    assert.equal(reopened.pages[0].instances[1].style.color, '#ffffff');
    assert.deepEqual(reopened.components.at(-1).textTreatment, {kind:'artwork',content:'胜利'});
  } finally { await new Promise(resolve=>server.close(resolve)); await rm(root, {recursive:true,force:true}); }
});

test('无效文字或样式不会损坏已有文字，也不能把图片当作普通文字修改', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-text-'));
  try {
    const service = new ProjectService(root);
    const p = await service.create({ name: '错误恢复', width: 720, height: 1280 });
    const added = await service.addText(p.id, { content: '保留文案' });
    const layer = added.pages[0].instances[0];
    for (const changes of [{ content: null }, { style: { fontSize: 0 } }, { style: { color: 'invalid' } }, { style: { textAlign: 'invalid' } }, { style: { fontFamily: '' } }, { type: 'image' }, { role: 'unknown' }]) {
      await assert.rejects(service.updateText(p.id, layer.id, changes), /文字/);
    }
    await assert.rejects(service.addText(p.id, { content: 123 }), /文字/);
    const unchanged = await service.save(p.id);
    assert.deepEqual(unchanged.pages[0].instances, added.pages[0].instances);
    const png = await readFile(new URL('../fixtures/panel.png', import.meta.url));
    const imported = await service.importPng(p.id, { bytes: png });
    await assert.rejects(service.updateText(p.id, imported.pages[0].instances.at(-1).id, { content: '购买' }), /请选择普通文字层/);
    assert.equal((await service.updateText(p.id, layer.id, { content: '可继续修改' })).pages[0].instances[0].content, '可继续修改');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('重开时拒绝损坏的文字类型与样式并定位图层，修复工程文件后可以重开', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-text-'));
  try {
    const service = new ProjectService(root);
    const p = await service.create({name:'依赖恢复',width:720,height:1280});
    await service.addText(p.id, {name:'购买标题',content:'购买'});
    const saved = await service.save(p.id), path = join(root,p.id,'project.json');
    const damaged = structuredClone(saved); delete damaged.pages[0].instances[0].style;
    await writeFile(path, JSON.stringify(damaged));
    await assert.rejects(new ProjectService(root).open(p.id), /购买标题.*文字/);
    damaged.pages[0].instances[0].type='unknown';
    await writeFile(path, JSON.stringify(damaged));
    await assert.rejects(new ProjectService(root).open(p.id), /购买标题.*图层类型/);
    await writeFile(path, JSON.stringify(saved));
    assert.equal((await new ProjectService(root).open(p.id)).pages[0].instances[0].content, '购买');
  } finally { await rm(root, {recursive:true,force:true}); }
});
