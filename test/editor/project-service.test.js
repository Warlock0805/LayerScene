import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';

test('创建固定尺寸工程后可从工程入口重新打开', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-'));
  try {
    const service = new ProjectService(root);
    const project = await service.create({ name: '竖屏大厅', width: 720, height: 1280 });
    assert.equal(project.pages[0].width, 720);
    assert.equal(project.pages[0].height, 1280);
    const reopened = await new ProjectService(root).open(project.id);
    assert.equal(reopened.name, '竖屏大厅');
    assert.equal(reopened.pages[0].id, project.pages[0].id);
    assert.equal((await service.list())[0].id, project.id);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('导入原始PNG并调整实例后保存重开，原图字节和版本绑定保持', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-'));
  try {
    const service = new ProjectService(root);
    const p = await service.create({ name: '横屏界面', width: 1280, height: 720 });
    const png = await (await import('node:fs/promises')).readFile(new URL('../fixtures/panel.png', import.meta.url));
    const imported = await service.importPng(p.id, { name: '面板', bytes: png });
    const layer = imported.pages[0].instances[0];
    assert.equal(imported.versions[0].width, 160);
    assert.equal(imported.versions[0].height, 96);
    await service.transform(p.id, layer.id, { x: 32, y: 48, width: 320, height: 192, rotation: 30 });
    await service.save(p.id);
    const reopened = await new ProjectService(root).open(p.id);
    assert.deepEqual(reopened.pages[0].instances[0], { ...layer, x:32, y:48, width:320, height:192, rotation:30 });
    assert.deepEqual(await service.asset(p.id, imported.versions[0].id), png);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('无效素材不改变工程；缺失原图可定位，工程仍能编辑保存', async () => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-'));
  try {
    const service = new ProjectService(root);
    const p = await service.create({ name: '恢复', width: 1280, height: 720 });
    await assert.rejects(service.importPng(p.id, { name: '坏图', bytes: Buffer.from('invalid') }), /素材无效/);
    assert.equal(service.current(p.id).pages[0].instances.length, 0);
    const png = await (await import('node:fs/promises')).readFile(new URL('../fixtures/panel.png', import.meta.url));
    const imported = await service.importPng(p.id, { name: '面板', bytes: png });
    await service.save(p.id);
    await rm(join(root,p.id,imported.versions[0].originalFile));
    const reopened = await new ProjectService(root).open(p.id);
    assert.match(reopened.warnings[0], /素材缺失/);
    assert.match(reopened.warnings[0], new RegExp(imported.versions[0].id));
    await service.transform(p.id, imported.pages[0].instances[0].id, { x: 24 });
    assert.equal((await service.save(p.id)).pages[0].instances[0].x,24);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('保存错误明确且不丢失编辑，修复目录后可以重试', async () => {
  const { mkdir, unlink }=await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'layerscene-'));
  try {
    const service=new ProjectService(root);
    const p=await service.create({name:'保存恢复',width:720,height:1280});
    const png=await (await import('node:fs/promises')).readFile(new URL('../fixtures/panel.png',import.meta.url));
    const imported=await service.importPng(p.id,{name:'面板',bytes:png});
    await service.transform(p.id,imported.pages[0].instances[0].id,{x:80});
    await unlink(join(root,p.id,'project.json'));
    await mkdir(join(root,p.id,'project.json'));
    await assert.rejects(service.save(p.id),/保存失败.*当前编辑仍保留/);
    assert.equal(service.current(p.id).pages[0].instances[0].x,80);
    await rm(join(root,p.id,'project.json'),{recursive:true});
    await service.save(p.id);
    assert.equal((await new ProjectService(root).open(p.id)).pages[0].instances[0].x,80);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('PNG校验拒绝解压后像素行缺失的素材，避免导入空组件', async () => {
  const { deflateSync }=await import('node:zlib');
  const png=await (await import('node:fs/promises')).readFile(new URL('../fixtures/panel.png',import.meta.url));
  const payload=Buffer.concat([Buffer.from('IDAT'),deflateSync(Buffer.from([0]))]);
  let crc=0xffffffff;for(const byte of payload){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  const length=Buffer.alloc(4);length.writeUInt32BE(payload.length-4);const checksum=Buffer.alloc(4);checksum.writeUInt32BE((crc^0xffffffff)>>>0);
  const broken=Buffer.concat([png.subarray(0,33),length,payload,checksum,png.subarray(png.length-12)]);
  const root=await mkdtemp(join(tmpdir(),'layerscene-'));
  try{const service=new ProjectService(root);const p=await service.create({name:'坏像素',width:720,height:1280});await assert.rejects(service.importPng(p.id,{name:'损坏',bytes:broken}),/素材无效/);}finally{await rm(root,{recursive:true,force:true});}
});
