import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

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
 await reloadedLeft.click('#home-button');
 const home=await open(reloadedLeft.location.href);
 assert.equal(home.$('#editor').hidden,true);

 const legacy=await open(origin);
 await legacy.waitFor(()=>!legacy.$('#project-onboarding').hidden,'传统入口的工程主聊天引导可见');
 assert.equal(legacy.$('#project-title').textContent,second.name);
});
