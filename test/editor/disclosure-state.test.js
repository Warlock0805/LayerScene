import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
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
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-details-')),service=new ProjectService(root),p=await service.create({name:'展开状态',width:512,height:512});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 return {service,p,origin};
}
const detail=(page,text)=>page.document.querySelectorAll('details').find(n=>n.children.some(c=>c.tagName==='SUMMARY'&&c.textContent.includes(text)));
test('历史分析请求展开后连续轮询和状态更新保持，手动收起同样保持',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id),request={requestId:'stable-request',status:'unknown',text:'实际观察当前页面',context:{pageId:p.pages[0].id,references:[]}};
 p.referencePlanning={references:[],requests:[request],versions:[],approvals:[]};
 const page=await openEditorPage({origin:f.origin,projectId:p.id});await page.click('#reference-button');
 const entry=detail(page,'实际观察当前页面');assert.ok(entry);entry.open=true;
 await page.poll();assert.equal(detail(page,'实际观察当前页面').open,true,'轮询后历史请求应保持展开');
 const summary=detail(page,'实际观察当前页面').querySelector('summary');summary.focus();await page.poll();assert.equal(page.document.activeElement,detail(page,'实际观察当前页面').querySelector('summary'),'重绘保留摘要焦点');
 p.referencePlanning.requests.push({requestId:'new-request',status:'completed',text:'新加入请求',context:{pageId:p.pages[0].id}});await page.poll();assert.equal(detail(page,'实际观察当前页面').open,true);assert.equal(!!detail(page,'新加入请求').open,false,'新增条目不沿用旧条目的展开');
 request.status='failed';request.error='状态更新';await page.poll();assert.equal(detail(page,'实际观察当前页面').open,true,'状态变化仍按原请求保留展开');
 detail(page,'实际观察当前页面').open=false;await page.poll();assert.equal(detail(page,'实际观察当前页面').open,false,'手动收起不能被刷新展开');
});
test('组件库版本来源在画布编辑导致重绘后保持展开',async t=>{
 const f=await fixture(t);await f.service.importPng(f.p.id,{name:'测试组件',bytes:await readFile(new URL('../fixtures/panel.png',import.meta.url))});
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});detail(page,'版本来源与高级复用').open=true;
 await page.click('#add-text');assert.equal(detail(page,'版本来源与高级复用').open,true,'其他图层编辑不应收起组件详情');
});

test('页面切换独立保存动态条目状态，返回原页保持选择',async t=>{
 const f=await fixture(t);await f.service.createPage(f.p.id,{operationId:'add-page',name:'页面二',width:512,height:512});const p=f.service.current(f.p.id);
 p.referencePlanning={references:[],versions:[],approvals:[],requests:[{requestId:'scope-request',status:'failed',text:'页面隔离请求',context:{pageId:p.pages[0].id}}]};
 const page=await openEditorPage({origin:f.origin,projectId:p.id});await page.click('#reference-button');detail(page,'页面隔离请求').open=true;
 await page.click('#reference-back');await page.$('#page-list').children[1].onclick();await page.idle();await page.click('#reference-button');assert.equal(!!detail(page,'页面隔离请求').open,false);
 await page.click('#reference-back');await page.$('#page-list').children[0].onclick();await page.idle();await page.click('#reference-button');assert.equal(detail(page,'页面隔离请求').open,true);
});
test('视觉稿请求历史的详情在轮询后保持展开及手动收起',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id);p.visualDrafts={requests:[{requestId:'visual-record',status:'completed',context:{pageId:p.pages[0].id}}],attempts:[],candidates:[],approvals:[]};
 const page=await openEditorPage({origin:f.origin,projectId:p.id});await page.click('#visual-button');
 const row=()=>page.document.querySelectorAll('details').find(n=>n.dataset.disclosureKey==='visual-request:visual-record');
 assert.ok(row());row().open=true;await page.poll();assert.equal(row().open,true);row().open=false;await page.poll();assert.equal(row().open,false);
});
