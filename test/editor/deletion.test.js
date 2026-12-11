import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function chooseResource(ui,kind,mode,resourceId){
 const entries={page:{delete:'batch-delete-pages',restore:'batch-restore-pages',purge:'batch-purge-pages'},version:{delete:'batch-delete-components',restore:'batch-restore-components',purge:'batch-purge-components'},reference:{delete:'batch-delete-references',restore:'batch-restore-references',purge:'batch-purge-references'}};
 await ui.click('#'+entries[kind][mode]);const checkbox=ui.$('#batch-delete-item-'+resourceId);assert.ok(checkbox,'统一选择器包含目标条目');checkbox.checked=true;checkbox.onchange();await ui.idle();
}

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'layerscene-delete-')),service=new ProjectService(root);
 let p=await service.create({name:'删除与恢复',width:512,height:512});
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 p=await service.importPng(p.id,{name:'导入底板',bytes});p=await service.addText(p.id,{content:'奖励'});
 p=await service.createPage(p.id,{operationId:'second-page',name:'另一页面',width:512,height:512});
 service.current(p.id).pages[1].instances.push({...p.pages[0].instances[0],id:'other-instance'});
 await service.save(p.id);p=structuredClone(service.current(p.id));
 t.after(()=>rm(root,{recursive:true,force:true}));return {root,service,p,bytes};
}

test('删除当前图片可撤销恢复，跨页引用与原素材保留，分组正确收拢且锁定原子拒绝',async t=>{
 const {service,p,bytes}=await fixture(t),[image,text]=p.pages[0].instances,other=structuredClone(p.pages[1]);
 let next=await service.layers(p.id,{action:'delete',ids:[image.id],pageId:p.pages[0].id});
 assert.deepEqual(next.pages[0].instances.map(i=>i.id),[text.id]);assert.deepEqual(next.pages[1],other);
 assert.deepEqual(await service.asset(p.id,image.versionId),bytes);
 next=await service.undo(p.id);assert.deepEqual(next.pages[0],p.pages[0]);
 next=await service.redo(p.id);assert.equal(next.pages[0].instances.length,1);
 await service.save(p.id);assert.deepEqual((await new ProjectService(service.root).open(p.id)).pages,next.pages);
 await service.undo(p.id);await service.layers(p.id,{action:'group',ids:[image.id,text.id],pageId:p.pages[0].id});
 next=await service.layers(p.id,{action:'delete',ids:[image.id],pageId:p.pages[0].id});
 assert.equal(next.pages[0].groups.length,0);assert.equal(next.pages[0].instances[0].groupId,undefined);
 await service.undo(p.id);await service.layers(p.id,{action:'lock',ids:[text.id],locked:true,pageId:p.pages[0].id});
 const before=structuredClone(service.current(p.id));
 await assert.rejects(service.layers(p.id,{action:'delete',ids:[image.id,text.id],pageId:p.pages[0].id}),/锁定/);
 assert.deepEqual(service.current(p.id),before);
 await service.layers(p.id,{action:'lock',ids:[text.id],locked:false,pageId:p.pages[0].id});
 const groupId=service.current(p.id).pages[0].groups[0].id;
 next=await service.layers(p.id,{action:'delete',ids:[groupId],pageId:p.pages[0].id});
 assert.equal(next.pages[0].instances.length,0);assert.equal(next.pages[0].groups.length,0);assert.deepEqual(next.pages[1],other);
 await service.undo(p.id);
 next=await service.layers(p.id,{action:'delete',ids:[image.id,text.id],pageId:p.pages[0].id});
 assert.equal(next.pages[0].instances.length,0);assert.equal(next.pages[0].groups.length,0);
});

test('组件库删除和恢复保持两页引用与原文件，幂等、撤销和保存重开有效',async t=>{
 const {service,p,bytes}=await fixture(t),versionId=p.versions[0].id;
 let next=await service.library(p.id,{versionId,deleted:true});
 assert.deepEqual(next.libraryTrash,[versionId]);assert.deepEqual(next.pages,p.pages);assert.deepEqual(next.versions,p.versions);
 const revision=next.revision;next=await service.library(p.id,{versionId,deleted:true});assert.equal(next.revision,revision);
 await service.save(p.id);const reopened=new ProjectService(service.root);next=await reopened.open(p.id);
 assert.deepEqual(next.libraryTrash,[versionId]);assert.deepEqual(await reopened.asset(p.id,versionId),bytes);
 next=await service.undo(p.id);assert.equal(next.libraryTrash?.includes(versionId)??false,false);
 next=await service.redo(p.id);assert.deepEqual(next.libraryTrash,[versionId]);
 next=await service.library(p.id,{versionId,deleted:false});assert.deepEqual(next.libraryTrash,[]);
 await service.save(p.id);assert.deepEqual((await service.open(p.id)).libraryTrash,[]);
});

test('实际界面脚本提供图层删除和组件库恢复，输入框删除键不误删，画布删除键有效',async t=>{
 const {service,p,root}=await fixture(t),{server}=await startTestServer(()=>createEditorServer({root,service}));
 t.after(()=>new Promise(r=>server.close(r)));
 const page=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:p.id}),{$}=page;
 await page.click('#canvas-edit-toggle');
 const image=p.pages[0].instances[0],versionId=image.versionId;
 await page.click(`.instance[data-id="${image.id}"]`);await page.click('#delete-layer');
 assert.equal(service.current(p.id).pages[0].instances.length,1);
 await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();
 await page.click('#assets-button');await chooseResource(page,'version','delete',versionId);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');assert.deepEqual(service.current(p.id).libraryTrash,[versionId]);
 assert.ok($('#library-trash'));assert.ok($('#library-version-'+versionId));
 await chooseResource(page,'version','restore',versionId);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');assert.deepEqual(service.current(p.id).libraryTrash,[]);
 await page.click('#assets-back');await page.click(`.instance[data-id="${p.pages[0].instances[1].id}"]`);$('#text-form').elements.content.focus();
 await page.key('Delete');assert.equal(service.current(p.id).pages[0].instances.length,2);
  $('#assets-button').focus();await page.key('Backspace');assert.equal(service.current(p.id).pages[0].instances.length,2);
 await page.click(`.instance[data-id="${image.id}"]`);await page.key('Delete');
 assert.equal(service.current(p.id).pages[0].instances.length,1);assert.equal(service.current(p.id).pages[1].instances.length,1);
});
