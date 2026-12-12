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
 const root=await mkdtemp(join(tmpdir(),'layerscene-page-delete-')),service=new ProjectService(root);
 let p=await service.create({name:'页面恢复',width:512,height:512});
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 p=await service.importPng(p.id,{name:'底板',bytes});p=await service.addText(p.id,{content:'奖励'});
 p=await service.layers(p.id,{action:'group',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});
 p=await service.createPage(p.id,{operationId:'second',name:'保留页面',width:512,height:512});
 t.after(()=>rm(root,{recursive:true,force:true}));return {root,service,p,bytes};
}

test('删除页面保留其他页及原素材，可撤销、重做和冷重开恢复原页',async t=>{
 const {service,p,bytes,root}=await fixture(t),page=p.pages[0],other=p.pages[1];
 const formal={versions:[{page:structuredClone(page),versionIds:p.versions.map(v=>v.id)}]};
 service.current(p.id).styleLibrary=structuredClone(formal);
 const oldTarget=service.targetVersion(p.id,page.instances[0]);
 const input={operationId:'delete-first',pageId:page.id,revision:p.revision};
 let next=await service.deletePage(p.id,input);
 assert.deepEqual(next.pages,[other]);assert.deepEqual(next.deletedPages[0].page,page);
 assert.deepEqual(next.versions,p.versions);assert.deepEqual(await service.asset(p.id,p.versions[0].id),bytes);
 assert.deepEqual(next.styleLibrary,formal);
 assert.equal((await service.deletePage(p.id,input)).revision,next.revision);
 next=await service.undo(p.id);assert.deepEqual(next.pages,p.pages);
 next=await service.redo(p.id);assert.deepEqual(next.pages,[other]);await service.save(p.id);
 const cold=new ProjectService(root);next=await cold.open(p.id);
 const restore={operationId:'restore-first',pageId:page.id,revision:next.revision};
 next=await cold.restorePage(p.id,restore);assert.equal((await cold.restorePage(p.id,restore)).revision,next.revision);
 assert.deepEqual(next.pages,p.pages);assert.equal(next.deletedPages.length,0);
 assert.notEqual(cold.targetVersion(p.id,next.pages[0].instances[0]),oldTarget);assert.deepEqual(next.styleLibrary,formal);
 await cold.save(p.id);assert.deepEqual((await new ProjectService(root).open(p.id)).pages,p.pages);
});

test('页面删除界面先确认可取消，删除切换并可恢复，最后一页显示原因',async t=>{
 const {service,p,root}=await fixture(t),{server}=await startTestServer(()=>createEditorServer({root,service}));
 t.after(()=>new Promise(r=>server.close(r)));
 const ui=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:p.id}),{$}=ui;
 await chooseResource(ui,'page','delete',ui.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId);assert.equal($('#batch-delete-dialog').hidden,false);
 assert.equal(service.current(p.id).pages.length,2);
 await ui.click('#batch-delete-cancel');assert.equal($('#batch-delete-dialog').hidden,true);
 await chooseResource(ui,'page','delete',ui.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.deepEqual(service.current(p.id).pages.map(p=>p.id),[p.pages[1].id]);
 assert.match(ui.currentPageLabel(),/保留页面/);assert.equal($('#deleted-pages').hidden,false);
 await chooseResource(ui,'page','delete',ui.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId);await ui.click('#batch-delete-preview');assert.equal($('#batch-delete-apply').disabled,true);assert.match($('#batch-delete-impact').children.map(n=>n.textContent).join(''),/至少保留/);await ui.click('#batch-delete-cancel');
 await chooseResource(ui,'page','restore',p.pages[0].id);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.deepEqual(service.current(p.id).pages,p.pages);assert.equal($('#deleted-pages').hidden,true);
 assert.match(ui.currentPageLabel(),/页面 1/);
});

test('最后一页、陈旧确认和对应页面在途或未知任务原子拒绝；完成记录保持',async t=>{
 const {service,p}=await fixture(t),id=p.id,pageId=p.pages[0].id;
 const attempt=()=>service.deletePage(id,{operationId:'guarded-delete',pageId,revision:service.current(id).revision});
 const stale=p.revision;await service.addText(id,{content:'新编辑'});
 await assert.rejects(service.deletePage(id,{operationId:'stale',pageId,revision:stale}),/已更新/);
 const active=service.current(id);
 for(const [key,records] of [
  ['instanceEditing',{requests:[{context:{pageId},status:'queued'}]}],
  ['referencePlanning',{requests:[{context:{pageId},status:'running'}]}],
  ['visualDrafts',{attempts:[{context:{pageId},status:'unknown'}]}],
  ['componentGeneration',{tasks:[{pageId,status:'permission_consumed',inFlight:true}]}]
 ]){
  active[key]=records;const before=structuredClone(active);
  await assert.rejects(attempt(),/任务/);assert.deepEqual(service.current(id),before);delete active[key];
 }
 active.instanceEditing={requests:[{context:{pageId},status:'completed'},{context:{pageId:p.pages[1].id},status:'running'}]};
 const history=structuredClone(active.instanceEditing);const next=await attempt();assert.deepEqual(next.instanceEditing,history);
 const before=structuredClone(service.current(id));
 await assert.rejects(service.deletePage(id,{operationId:'last',pageId:p.pages[1].id,revision:next.revision}),/至少保留/);
 assert.deepEqual(service.current(id),before);
 await assert.rejects(service.restorePage(id,{operationId:'guarded-delete',pageId,revision:next.revision}),/标识/);
});

test('待核对回执阻止重做移除普通界面，核对完成后保留业务记录',async t=>{
 const {service,p}=await fixture(t),id=p.id,pageId=p.pages[0].id;
 await service.deletePage(id,{operationId:'remove',pageId,revision:p.revision});
 await service.undo(id);
 const task={id:'component',pageId,requestId:'late-component',status:'completed',requestStatus:'completed',
  lateReturns:[{status:'pending_reconcile'}]};
 service.current(id).componentGeneration={tasks:[task]};
 await assert.rejects(service.redo(id),/待核对.*late-component/);
 assert.equal(service.current(id).pages[0].id,pageId);
 task.lateReturns[0].status='reconciled';
 const after=await service.redo(id);
 assert.equal(after.deletedPages[0].page.id,pageId);
 assert.deepEqual(after.componentGeneration.tasks,[task]);
});

test('确认后新编辑保持，取消后切页；旧页面操作的保存失败可按原标识继续',async t=>{
 const {service,p,root}=await fixture(t),{server}=await startTestServer(()=>createEditorServer({root,service}));
 t.after(()=>new Promise(r=>server.close(r)));
 const origin=`http://127.0.0.1:${server.address().port}`,storage=new Map();
 const ui=await openEditorPage({origin,projectId:p.id,storage});
 await chooseResource(ui,'page','delete',ui.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId);await ui.click('#batch-delete-preview');await service.addText(p.id,{content:'确认后的新文字'});
 await ui.click('#batch-delete-apply');assert.match(ui.$('#batch-delete-error').textContent,/已更新/);
 assert.equal(service.current(p.id).pages.length,2);assert.equal(service.current(p.id).pages[0].instances.at(-1).content,'确认后的新文字');
 await ui.click('#batch-delete-cancel');await ui.$('#page-list').children.find(b=>b.dataset.pageId===p.pages[1].id).onclick();assert.equal(ui.$('#batch-delete-dialog').hidden,true);
 const input={operationId:'save-failure',pageId:p.pages[0].id,revision:service.current(p.id).revision};
 const save=service.save;service.save=async()=>{throw new Error('写入故障');};
 await assert.rejects(service.deletePage(p.id,input),/写入故障/);const revision=service.current(p.id).revision;
 service.save=save;const next=await service.deletePage(p.id,input);assert.equal(next.revision,revision);assert.equal(next.deletedPages.length,1);
 const reopened=await openEditorPage({origin,projectId:p.id,storage});assert.ok(reopened.$('#deleted-page-'+p.pages[0].id));
 await chooseResource(reopened,'page','restore',p.pages[0].id);await reopened.click('#batch-delete-preview');await reopened.click('#batch-delete-apply');assert.equal(service.current(p.id).pages[0].instances.at(-1).content,'确认后的新文字');
});
