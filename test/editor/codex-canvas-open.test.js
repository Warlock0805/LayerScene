import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const batchModules=['batch-workbench-style','batch-workbench-resume','batch-workbench-restyle','batch-workbench'];

test('两份画布独立选择和恢复工程界面，同工程可在另一画布打开',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-codex-canvas-'));
 const original=new ProjectService(root);
 const first=await original.create({name:'奖励弹窗工程',width:160,height:120});
 const updated=await original.createPage(first.id,{operationId:'second-page',name:'奖励详情',width:200,height:140});
 const detail=updated.pages.at(-1);
 const second=await original.create({name:'道具商店工程',width:320,height:240});
 const service=new ProjectService(root);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
 const pages=[];
 t.after(async()=>{
  for(const page of pages)page.dispose();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const storage=new Map([
  ['layerscene-last-project',second.id],
  [`layerscene-page-${first.id}`,first.pages[0].id]
 ]);
 const launch=(projectId,pageId)=>{
  const url=new URL(origin);
  url.searchParams.set('canvas',randomUUID());
  if(projectId)url.searchParams.set('projectId',projectId);
  if(pageId)url.searchParams.set('pageId',pageId);
  return url.href;
 };
 const open=async url=>{
  const page=await openEditorPage({origin:url,storage});
  pages.push(page);
  return page;
 };
 const activePage=page=>page.$('#page-list').children.find(item=>item.getAttribute('aria-current')==='true')?.dataset.pageId;
 const chooseProject=(page,name)=>page.$('#projects').children.find(row=>row.children[0].textContent===name).children[1];

 const left=await open(launch());
 assert.equal(left.$('#editor').hidden,true);
 await chooseProject(left,first.name).onclick();
 await left.idle();
 assert.equal(left.$('#project-onboarding').hidden,true);
 assert.equal(left.$('#add-text').disabled,false);
 assert.equal(left.$('#conversation-button').disabled,false);
 left.$('#page-list').children.find(item=>item.dataset.pageId===detail.id).onclick();
 const right=await open(launch(second.id,second.pages[0].id));
 assert.equal(left.$('#project-title').textContent,first.name);
 assert.equal(right.$('#project-title').textContent,second.name);
 assert.equal(left.location.searchParams.get('projectId'),first.id);
 assert.equal(left.location.searchParams.get('pageId'),detail.id);
 assert.equal(activePage(left),detail.id);
 assert.equal(activePage(right),second.pages[0].id);

 await left.click('#add-text');
 await left.click('#save-button');
 assert.match(left.$('#notice').textContent,/工程已保存/);
 const reloadedLeft=await open(left.location.href),reloadedRight=await open(right.location.href);
 assert.equal(activePage(reloadedLeft),detail.id);
 assert.equal(activePage(reloadedRight),second.pages[0].id);
 assert.equal(reloadedLeft.document.querySelectorAll('.instance').length,1);
 assert.equal(reloadedRight.document.querySelectorAll('.instance').length,0);
 const sameProject=await open(launch(first.id,first.pages[0].id));
 assert.equal(activePage(sameProject),first.pages[0].id);
 assert.equal(sameProject.document.querySelectorAll('.instance').length,0);
 assert.equal(activePage(reloadedLeft),detail.id);

 const missing=await open(launch(first.id,second.pages[0].id));
 assert.equal(missing.$('#editor').hidden,true);
 assert.match(missing.$('#notice').textContent,/界面/);
 assert.ok(chooseProject(missing,first.name));
 await reloadedLeft.returnToProjects();
 const home=await open(reloadedLeft.location.href);
 assert.equal(home.$('#editor').hidden,true);

 const legacy=await open(origin);
 await legacy.waitFor(()=>!legacy.$('#editor').hidden,'传统入口恢复上次工程画布');
 assert.equal(legacy.$('#project-onboarding').hidden,true);
 assert.equal(legacy.$('#project-title').textContent,second.name);
});

test('独立网页复制当前工程和界面的画布地址，无聊天位置时从最近工程开始',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-shared-canvas-address-'));
 const service=new ProjectService(root);
 const project=await service.create({name:'导航测试',width:320,height:240});
 const updated=await service.createPage(project.id,{operationId:'detail',name:'独立网页详情',width:320,height:240});
 const detail=updated.pages.at(-1);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
 const pages=[],storage=new Map();
 t.after(async()=>{
  for(const page of pages)page.dispose();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const open=async url=>{
  const page=await openEditorPage({origin:url,storage});
  pages.push(page);return page;
 };
 const browser=await open(origin);
 const row=browser.$('#projects').children.find(item=>item.children[0].textContent===project.name);
 await row.children[1].onclick();
 await browser.idle();
 await browser.click('#batch-import-back');
 browser.$('#page-list').children.find(item=>item.dataset.pageId===detail.id).onclick();
 await browser.click('#canvas-copy-link');
 const address=new URL(browser.$('#canvas-link-field').value);
 assert.match(address.searchParams.get('canvas'),/^[0-9a-f-]{36}$/);
 assert.equal(address.searchParams.get('projectId'),project.id);
 assert.equal(address.searchParams.get('pageId'),detail.id);
 const shared=await open(address.href);
 assert.ok(shared.currentPageLabel().startsWith(detail.name+' · '));
 for(const id of ['project-more','save-state','fit-button','canvas-version'])assert.equal(shared.$('#'+id).hidden,browser.$('#'+id).hidden);
 const home=await open(origin+'?canvas='+randomUUID());
 assert.equal(home.$('#home').hidden,false);
 const recent=home.$('#recent-projects').children.find(button=>button.textContent===project.name);
 assert.ok(recent);
 await recent.onclick();
 assert.ok(home.currentPageLabel().startsWith(detail.name+' · '));
});

test('工程画布首页可进入素材，工程内可查看阶段、审核并打开交付与旧管理入口',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-project-canvas-'));
 const service=new ProjectService(root);
 const p=await service.create({name:'官职分层工程',width:1280,height:720});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
 const url=new URL(origin);
 url.searchParams.set('canvas',randomUUID());
 const page=await openEditorPage({origin:url.href});
 t.after(async()=>{
  page.dispose();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const $=page.$;
 const materials=new URL($('#home-materials').href,origin);
 assert.equal(materials.pathname,'/');
 assert.equal(materials.searchParams.get('canvas'),url.searchParams.get('canvas'));
 await page.click('#home-materials');
 assert.equal($('#canvas-batch-source-form').hidden,false);
 await page.click('#canvas-batch-close');
 assert.equal($('#home').hidden,false);

 await $('#projects').children.find(row=>row.children[0].textContent===p.name).children[1].onclick();
 await page.idle();
 assert.equal($('#editor').hidden,false);
 assert.equal($('#page-list').children[0].getAttribute('aria-current'),'true');
 assert.match($('#page-list').children[0].textContent,/选择创作起点/);
 await page.click('#add-text');
 assert.equal(page.document.querySelectorAll('.instance').length,1);
 await page.click('#visual-button');
 assert.equal($('#visual-drafts').hidden,false);
 await page.click('#visual-back');
 await page.click('#export-button');
 assert.equal($('#page-export').hidden,false);
 await page.click('#export-back');
 await page.click('#project-adaptation-button');
 assert.equal($('#project-adaptation').open,true);
 assert.match($('#project-adaptation-status').textContent,/已有还原/);
 await page.click('#project-adaptation-close');
 assert.equal($('#project-adaptation').open,false);

 const more=$('#project-more');
 assert.equal(more.querySelector('summary').id,'project-more-toggle');
 for(const id of ['project-dialogue-button','conversation-button','subscription-settings-button','client-settings-button'])assert.ok(more.contains($('#'+id)));
 more.open=true;
 await page.click('#conversation-button');
 assert.equal($('#conversation-workbench').hidden,false);
 await page.click('#conversation-back');
 assert.equal($('#editor').hidden,false);
});

test('从已接回的分层界面打开该界面的画幅审批并能返回同一画布',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-project-canvas-adapt-'));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const request=async (path,body)=>{
  const response=await fetch(origin+path,{method:body?'POST':'GET',headers:{'x-layerscene-token':token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  assert.ok(response.ok,await response.clone().text());
  return response.json();
 };
 const original=await request('/api/projects',{name:'官职分层工程',width:1280,height:720});
 const projectRoute=`/api/projects/${original.id}`;
 await request(projectRoute+'/text',{content:'官职标题'});
 await request(projectRoute+'/save',{});
 const source=join(root,'官职.png'),png=solidPng(8,5);
 await writeFile(source,png,'base64');
 const batch=await request('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:source}],workingDirectory:root});
 const layout=`/api/batch-workbench/${batch.id}/layout`,itemId=batch.items[0].id;
 const {sha256}=await request(layout+'/project-pages',{projectId:original.id});
 const {pages:[restored]}=await request(layout+'/attach',{itemId,sourcePageId:original.pages[0].id,sourceProjectId:original.id,sha256});
 const address=new URL(origin);
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId:restored.projectId,pageId:restored.pageId}))address.searchParams.set(key,value);
 const projectPage=await openEditorPage({origin:address.href});
 t.after(()=>projectPage.dispose());
 await projectPage.click('#project-adaptation-button');
 const href=projectPage.$('#project-adaptation-open').href;
 const workbench=await openEditorPage({origin:href,previewPng:png,modules:batchModules});
 t.after(()=>workbench.dispose());
 await workbench.waitFor(()=>workbench.$('#batch-layout-adaptation'),'原界面的画幅审批入口已加载');
 assert.equal(workbench.$('#batch-layout-adaptation').getAttribute('aria-pressed'),'true');
 assert.equal(workbench.$('#batch-layout-page-'+itemId).getAttribute('aria-pressed'),'true');
 assert.equal(workbench.$('#batch-open-project').href,address.href);
 const returned=await openEditorPage({origin:workbench.$('#batch-open-project').href});
 t.after(()=>returned.dispose());
 assert.equal(returned.$('#page-list').children[0].dataset.pageId,restored.pageId);
 assert.equal(returned.document.querySelectorAll('.instance').length,1);

 const restoredRoute=`/api/projects/${restored.projectId}`;
 const expanded=await request(restoredRoute+'/pages',{operationId:'another-page',name:'活动说明',width:1280,height:720});
 await request(restoredRoute+'/delete-page',{operationId:'delete-restoration',revision:expanded.revision,pageId:restored.pageId});
 address.searchParams.set('pageId',expanded.pages.at(-1).id);
 const unrelated=await openEditorPage({origin:address.href});
 t.after(()=>unrelated.dispose());
 await unrelated.click('#project-adaptation-button');
 assert.equal(new URL(unrelated.$('#project-adaptation-open').href).searchParams.has('restoreItem'),false);
});
