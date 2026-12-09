import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { once } from 'node:events';

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-layers-'));
  try {
    const service = new ProjectService(root);
    let p = await service.create({ name: '图层工程', width: 720, height: 960 });
    p = await service.importPng(p.id, { name: '底板', bytes: await readFile(new URL('../fixtures/panel.png', import.meta.url)) });
    p = await service.addText(p.id, { name: '标题', content: '购买' });
    await run(service, p, root);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('图片与文字排序、显隐、锁定可恢复并保存重开', () => fixture(async (service, p, root) => {
  const [image, text] = p.pages[0].instances;
  p = await service.layers(p.id, { action: 'raise', ids: [image.id] });
  assert.deepEqual(p.pages[0].instances.map(n => n.id), [text.id, image.id]);
  p = await service.layers(p.id, { action: 'visibility', ids: [image.id], visible: false });
  assert.equal(p.pages[0].instances[1].visible, false);
  p = await service.layers(p.id, { action: 'lock', ids: [image.id], locked: true });
  await assert.rejects(service.transform(p.id, image.id, { x: 150 }), /锁定/);
  p = await service.undo(p.id);
  assert.equal(p.pages[0].instances[1].locked, undefined);
  p = await service.redo(p.id);
  assert.equal(p.pages[0].instances[1].locked, true);
  await service.save(p.id);
  const reopened = await new ProjectService(root).open(p.id);
  assert.deepEqual(reopened.pages, p.pages);
}));

test('无效分组工程与越界组移动被拒绝，当前编辑和可恢复操作保留', () => fixture(async (service, p) => {
  const [image,text]=p.pages[0].instances;
  p=await service.layers(p.id,{action:'group',ids:[image.id,text.id]});
  const group=p.pages[0].groups[0];
  await assert.rejects(service.transform(p.id,group.id,{x:100000}),/位置/);
  p=await service.transform(p.id,group.id,{x:100,y:200});
  p=await service.undo(p.id);
  await assert.rejects(service.layers(p.id,{action:'raise',ids:[group.id]}),/最上方/);
  p=await service.redo(p.id);
  assert.equal(p.pages[0].instances[1].x,124);
  await service.save(p.id);
  const broken=structuredClone(p);broken.pages[0].instances[1].groupId='missing-group';
  await writeFile(join(service.directory(p.id),'project.json'),JSON.stringify(broken));
  await assert.rejects(service.open(p.id),/分组/);
  const saved=await service.save(p.id);
  assert.deepEqual(saved.pages,p.pages);
}));

test('添加和导入也可撤销恢复，素材原字节保留且历史修订持续递增', () => fixture(async (service, p) => {
  const version=p.versions[0].id, revision=p.revision;
  p=await service.undo(p.id);
  assert.equal(p.pages[0].instances.length,1);
  p=await service.undo(p.id);
  assert.equal(p.pages[0].instances.length,0);
  p=await service.redo(p.id);
  p=await service.redo(p.id);
  assert.equal(p.pages[0].instances.length,2);
  assert.equal(p.revision,revision+4);
  assert.deepEqual(await service.asset(p.id,version),await readFile(new URL('../fixtures/panel.png',import.meta.url)));
}));

test('网页编组图片与文字、整组移动并撤销恢复文字样式和编组', () => fixture(async (service, p) => {
  const server=createEditorServer({service}); server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const base=`http://127.0.0.1:${server.address().port}`;
    const html=await (await fetch(base)).text(), token=html.match(/name="editor-token" content="([^"]+)"/)[1];
    async function send(action,body={}) {
      const response=await fetch(`${base}/api/projects/${p.id}/${action}`, {method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});
      const result=await response.json(); assert.equal(response.status,200,result.error); return result;
    }
    const [image,text]=p.pages[0].instances;
    p=await send('layers',{action:'group',ids:[image.id,text.id]});
    const group=p.pages[0].groups[0];
    p=await send('transform',{instanceId:group.id,changes:{x:100,y:200}});
    assert.deepEqual(p.pages[0].instances.map(n=>[n.x,n.y]),[[100,200],[124,224]]);
    p=await send(`text/${text.id}`,{content:'确认',style:{fontSize:48}});
    p=await send('undo');
    assert.equal(p.pages[0].instances[1].content,'购买');
    assert.equal(p.pages[0].instances[1].style.fontSize,32);
    p=await send('redo');
    assert.equal(p.pages[0].instances[1].content,'确认');
    assert.equal(p.pages[0].instances[1].style.fontSize,48);
    p=await send('layers',{action:'lock',ids:[text.id],locked:true});
    await assert.rejects(service.transform(p.id,group.id,{x:500}),/锁定/);
    await assert.rejects(service.layers(p.id,{action:'ungroup',ids:[group.id]}),/锁定/);
    p=await send('undo');
    p=await send('layers',{action:'ungroup',ids:[group.id]});
    assert.equal(p.pages[0].groups.length,0);
    assert.equal(p.pages[0].instances[0].groupId,undefined);
    p=await send('undo');
    assert.equal(p.pages[0].instances[0].groupId,group.id);
    p=await send('layers',{action:'visibility',ids:[group.id],visible:false});
    await assert.rejects(service.redo(p.id),/没有可恢复/);
    await send('save');
    const reopened=await send('open');
    assert.deepEqual(reopened.pages,p.pages);
  } finally { await new Promise(resolve=>server.close(resolve)); }
}));

test('分层撤销、恢复及页面软删除保留各页最新保存的图版与采用记录', () => fixture(async (service, p, root) => {
  const firstId=p.pages[0].id;
  p=await service.createPage(p.id,{name:'次页',width:720,height:960,operationId:'create-second-page',revision:p.revision});
  const secondId=p.pages[1].id;
  const graph=id=>({adoptedNodeId:id,nodes:[{id,versionId:id,kind:'layered'}]});
  const saveGraph=(pageId,id)=>service.save(p.id,{imageVersionCanvas:{pageId,graph:graph(id)}});

  p=await service.addText(p.id,{pageId:firstId,name:'待撤销文字'});
  await saveGraph(firstId,'first-adopted');
  await saveGraph(secondId,'second-adopted');
  p=await service.undo(p.id);
  assert.equal(p.pages[0].instances.length,2);
  assert.deepEqual(p.pages.map(page=>page.imageVersionCanvas),[graph('first-adopted'),graph('second-adopted')]);
  await service.save(p.id);
  const reopened=await new ProjectService(root).open(p.id);
  assert.deepEqual(reopened.pages,p.pages);

  await saveGraph(firstId,'first-updated');
  p=await service.redo(p.id);
  assert.equal(p.pages[0].instances.at(-1).name,'待撤销文字');
  assert.deepEqual(p.pages.map(page=>page.imageVersionCanvas),[graph('first-updated'),graph('second-adopted')]);

  p=await service.deletePage(p.id,{pageId:secondId,operationId:'soft-delete-page',revision:p.revision});
  p=await service.undo(p.id);
  await saveGraph(secondId,'second-updated');
  p=await service.redo(p.id);
  assert.equal(p.deletedPages[0].page.id,secondId);
  assert.deepEqual(p.deletedPages[0].page.imageVersionCanvas,graph('second-updated'));
  p=await service.undo(p.id);
  assert.deepEqual(p.pages.find(page=>page.id===secondId).imageVersionCanvas,graph('second-updated'));
}));
