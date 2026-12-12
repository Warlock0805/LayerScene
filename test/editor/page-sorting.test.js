import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {orderedPages} from '../../src/editor/page-state.js';

test('页面名称按数字自然排序，创建时间从早到晚，旧页面和相同排序值保持原顺序',()=>{
 const p={pages:[
  {id:'10',name:'10-宝石详情',createdAt:'2026-11-04T03:00:00Z'},
  {id:'2',name:'2-主页',createdAt:'2026-11-04T01:00:00Z'},
  {id:'1b',name:'1-Loading_等待登录',createdAt:'2026-11-04T02:00:00Z'},
  {id:'1a',name:'1-Loading',createdAt:'2026-11-04T02:00:00Z'},
 ]},before=structuredClone(p);
 assert.deepEqual(orderedPages(p,'name').map(p=>p.id),['1a','1b','2','10']);
 assert.deepEqual(orderedPages(p,'created').map(p=>p.id),['2','1b','1a','10']);assert.deepEqual(p,before);
 const legacy={pages:[{id:'a',name:'同名'},{id:'b',name:'同名',createdAt:'invalid'},...p.pages]};
 assert.deepEqual(orderedPages(legacy,'created').slice(0,2).map(p=>p.id),['a','b']);
 assert.deepEqual(orderedPages(legacy,'name').filter(p=>p.name==='同名').map(p=>p.id),['a','b']);
});

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-page-sort-')),service=new ProjectService(root),p=await service.create({name:'页面排序',width:512,height:512});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});return {root,service,p,origin};
}
test('新建页面记录真实创建时间，删除恢复和保存重开保持时间',async t=>{
 const f=await fixture(t);let p=await f.service.createPage(f.p.id,{operationId:'new',name:'2-主页',width:512,height:512});
 assert.ok(Number.isFinite(Date.parse(p.pages[0].createdAt)));assert.ok(Number.isFinite(Date.parse(p.pages[1].createdAt)));
 const original=structuredClone(p.pages[0]);p=await f.service.deletePage(p.id,{operationId:'delete',pageId:original.id,revision:p.revision});
 p=await f.service.restorePage(p.id,{operationId:'restore',pageId:original.id,revision:p.revision});assert.deepEqual(p.pages.find(p=>p.id===original.id),original);
 const cold=await new ProjectService(f.root).open(p.id);assert.deepEqual(cold.pages.map(p=>p.createdAt),p.pages.map(p=>p.createdAt));
});
test('左侧两种排序可切换并按工程记忆，保持当前页面、布局及保存状态，新建与重开沿用选择',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id);p.pages[0].name='10-宝石详情';
 for(const [index,name] of ['2-主页','1-Loading'].entries())await f.service.createPage(p.id,{operationId:'new-'+index,name,width:512,height:512});
 const storage=new Map(),ui=await openEditorPage({origin:f.origin,projectId:p.id,storage}),names=()=>ui.$('#page-list').children.map(b=>b.textContent.split(' · ')[0]);
 assert.equal(ui.$('#page-sort').value,'created');assert.deepEqual(names(),['10-宝石详情','2-主页','1-Loading']);
 const before=structuredClone(f.service.current(p.id)),current=ui.currentPageLabel();
 ui.$('#page-sort').value='name';await ui.$('#page-sort').onchange();await ui.idle();
 assert.deepEqual(names(),['1-Loading','2-主页','10-宝石详情']);assert.equal(ui.currentPageLabel(),current);assert.equal(ui.$('#save-state').textContent,'已保存');assert.deepEqual(f.service.current(p.id),before);
 await ui.$('#page-list').children[1].onclick();await ui.idle();assert.match(ui.currentPageLabel(),/2-主页/);
 await ui.click('#new-page-button');const form=ui.$('#page-create-form');form.elements.name.value='3-奖励';form.elements.width.value='512';form.elements.height.value='512';await form.onsubmit({target:form,preventDefault(){}});await ui.idle();
 assert.deepEqual(names(),['1-Loading','2-主页','3-奖励','10-宝石详情']);assert.match(ui.currentPageLabel(),/3-奖励/);
 const reopened=await openEditorPage({origin:f.origin,projectId:p.id,storage});assert.equal(reopened.$('#page-sort').value,'name');assert.match(reopened.$('#page-list').children[0].textContent,/1-Loading/);
 const other=await f.service.create({name:'其他工程',width:512,height:512}),otherUi=await openEditorPage({origin:f.origin,projectId:other.id,storage});assert.equal(otherUi.$('#page-sort').value,'created');
 ui.$('#page-sort').value='created';await ui.$('#page-sort').onchange();assert.deepEqual(names(),['10-宝石详情','2-主页','1-Loading','3-奖励']);
});

test('真实新建页面自然排序后刷新任务进度，名称与点击目标保持对应',async t=>{
 const f=await fixture(t),ui=await openEditorPage({origin:f.origin,projectId:f.p.id});
 for(const name of ['10-奖励','2-主页','1-登录']){
  await ui.click('#new-page-button');const form=ui.$('#page-create-form');form.elements.name.value=name;
  await form.onsubmit({target:form,preventDefault(){}});await ui.idle();
 }
 ui.$('#page-sort').value='name';await ui.$('#page-sort').onchange();
 const p=f.service.current(f.p.id),target=p.pages.find(p=>p.name==='2-主页');
 p.visualDrafts={requests:[{requestId:'sorting-progress',status:'unknown',context:{pageId:target.id}}]};
 await ui.click('#generation-button');
 const button=ui.$('#page-list').children.find(b=>b.textContent.startsWith('2-主页 · '));
 assert.match(button.textContent,/结果待核实/);
 const filter=ui.$('#project-screen-review-filter');
 filter.checked=true;filter.onchange();
 assert.deepEqual(ui.$('#page-list').children.filter(row=>!row.hidden).map(row=>row.dataset.pageId),[target.id]);
 await button.onclick();await ui.idle();
 assert.equal(ui.$('#canvas-current-action').textContent,'本界面任务');
 await ui.click('#new-page-button');
 const form=ui.$('#page-create-form');form.elements.name.value='3-商店';
 await form.onsubmit({target:form,preventDefault(){}});await ui.idle();
 assert.equal(filter.checked,false);
 assert.match(ui.currentPageLabel(),/3-商店/);
 await ui.$('#page-list').children.find(row=>row.dataset.pageId===target.id).onclick();await ui.idle();
 assert.match(ui.currentPageLabel(),/2-主页/);
 assert.deepEqual(ui.$('#page-list').children.map(b=>b.textContent.split(' · ')[0]),['1-登录','2-主页','3-商店','10-奖励','页面 1']);
});

test('左侧界面进度以已入画布的结果为准，同时显示更新的待核对请求',async t=>{
 const f=await fixture(t),id=f.p.id,pageId=f.p.pages[0].id;
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const {instances:[layer]}=(await f.service.importPng(id,{name:'已采用视觉稿',pageId,bytes})).pages[0];
 const p=f.service.current(id),request=(requestId,status,day)=>({
  requestId,status,createdAt:`2026-11-${day}T04:00:00.000Z`,context:{pageId},executionContract:{}
 });
 const old=request('previous-visual','unknown',25),completed=request('applied-visual','completed',26);
 const candidate={id:layer.versionId,pageId,requestId:completed.requestId,createdAt:'2026-11-26T04:10:00.000Z',
  canvasPlacement:{pageId,instanceId:layer.id,versionId:layer.versionId}};
 p.visualDrafts={candidates:[candidate],pageSelections:{[pageId]:{candidateId:candidate.id,pageId}},requests:[old,completed]};
 await f.service.save(id);
 const ui=await openEditorPage({origin:f.origin,projectId:id});t.after(()=>ui.dispose());
 const progress=()=>ui.$('#page-list').children.find(button=>button.dataset.pageId===pageId).textContent;
 assert.match(progress(),/已入画布$/);
 f.service.current(id).visualDrafts.requests.push(request('new-visual','unknown',27));
 await ui.advanceTimers(1500);
 assert.match(progress(),/结果待核实$/);
 assert.equal(f.service.current(id).visualDrafts.requests.find(r=>r.requestId===old.requestId).status,'unknown');
});
