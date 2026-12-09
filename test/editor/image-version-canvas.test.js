import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

async function imageCanvasFixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-image-version-canvas-'));
 const {server,origin}=await startTestServer(()=>createEditorServer({root}));
 const pages=[];
 t.after(async()=>{
  for(const page of pages)page.dispose();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  assert.ok(response.ok,await response.clone().text());
  return response.json();
 };
 const open=async (params,storage)=>{
  const address=new URL(origin);
  address.search=new URLSearchParams(params);
  const page=await openEditorPage({origin:address.href,storage});
  pages.push(page);
  return page;
 };
 const readImage=async path=>{
  const response=await fetch(new URL(path,origin),{headers:{'x-layerscene-token':token}});
  assert.ok(response.ok,await response.clone().text());
  return Buffer.from(await response.arrayBuffer());
 };
 return {root,call,open,readImage};
}

test('独立网页和 Codex 画布都打开指定界面的原图，可进入分层编辑并返回图版画布',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'奖励弹窗工程',width:30,height:20});
 const projectId=project.id,pageId=project.pages[0].id;
 await call('/api/projects/'+projectId+'/references',{
  pageId,name:'奖励原图.png',role:'structure',png:solidPng(30,20),canvasAction:'append',
 });

 for(const context of [{},{canvas:randomUUID()}]){
  const storage=new Map();
  const page=await open({projectId,pageId,...context},storage);
  await page.waitFor(()=>!page.$('#editor').hidden,'工程已打开');
  assert.equal(page.$('#image-version-canvas').hidden,true);
  assert.equal(page.$('#image-version-canvas-open').hidden,false);
  await page.click('#canvas-edit-toggle');
  assert.equal(page.$('#canvas-layer-tools').hidden,false);
  await page.click('#canvas-edit-return');
  assert.equal(page.$('#canvas-layer-tools').hidden,true);
  assert.equal(page.$('#image-version-canvas').hidden,true);
  await page.click('#image-version-canvas-open');
  await page.waitFor(()=>page.$('#image-version-nodes').querySelector('.image-version-node'), '出现已登记的原图');
  assert.equal(page.$('#project-title').textContent,project.name);
  assert.equal(page.$('#image-version-canvas').hidden,false);
  const original=page.$('#image-version-nodes').querySelector('.image-version-node');
  assert.equal(original.querySelector('img').alt,'奖励原图.png');
  await page.click('#'+original.id);
  assert.equal(page.$('#image-version-detail').hidden,false);
  assert.match(page.$('#image-version-detail').querySelector('.image-version-dimensions').textContent,/30 × 20/);
  await page.click('#image-version-edit-layers');
  assert.equal(page.$('#image-version-canvas').hidden,true);
  assert.equal(page.$('#canvas-layer-tools').hidden,false);
  assert.equal(page.$('#image-version-canvas-open').hidden,false);
  await page.click('#canvas-edit-return');
  assert.equal(page.$('#image-version-canvas').hidden,false);
  assert.equal(page.$('#canvas-layer-tools').hidden,true);
  assert.equal(original.getAttribute('aria-pressed'),'true');
  const reopened=await open({projectId,pageId,...context},storage);
  await reopened.waitFor(()=>reopened.$('#'+original.id),'重开恢复已选图版视图');
  assert.equal(reopened.$('#image-version-canvas').hidden,false);
  assert.equal(reopened.$('#'+original.id).getAttribute('aria-pressed'),'true');
 }
});


test('旧工程按冻结的底图还原分支，来源缺失的图版仍可预览',async t=>{
 const {root,open,readImage}=await imageCanvasFixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),originalId=randomUUID();
 const firstId=randomUUID(),branchId=randomUUID(),orphanId=randomUUID();
 const png=Buffer.from(solidPng(30,20),'base64');
 const hash=createHash('sha256').update(png).digest('hex');
 const originalFile='references/'+originalId+'.png';
 const makeCandidate=(id,extra)=>({id,pageId,file:'visual-drafts/'+id+'/original.png',
  sha256:hash,width:30,height:20,...extra});
 const first=makeCandidate(firstId,{skill:{sourceVersionId:originalId,sourceSha256:hash}});
 const branch=makeCandidate(branchId,{parentCandidateId:firstId});
 const orphan=makeCandidate(orphanId,{skill:{sourceVersionId:originalId,sourceSha256:'f'.repeat(64)}});
 const legacy={schemaVersion:1,id:projectId,name:'原工程',revision:1,components:[],versions:[],
  pages:[{id:pageId,name:'原界面',width:30,height:20,groups:[],instances:[]}],
  referencePlanning:{references:[{id:originalId,name:'原始奖励.png',role:'structure',file:originalFile,
   width:30,height:20,sha256:hash,source:{kind:'page-source',pageId}}],requests:[],versions:[],approvals:[]},
  visualDrafts:{candidates:[first,branch,orphan],attempts:[],approvals:[],requests:[]}};
 const directory=join(root,projectId);
 for(const file of [originalFile,first.file,branch.file,orphan.file]){
  const path=join(directory,file);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,png);
 }
 await writeFile(join(directory,'project.json'),JSON.stringify(legacy));
 const page=await open({canvas:randomUUID(),projectId,pageId,view:'versions'});
 const edges=()=>page.$('#image-version-nodes').querySelectorAll('.image-version-edge');
 await page.waitFor(()=>page.$('#image-version-node-'+orphanId),'旧工程候选出现');
 assert.deepEqual(edges().map(edge=>[edge.dataset.parentId,edge.dataset.childId]),
  [[originalId,firstId],[firstId,branchId]]);
 await page.click('#image-version-node-'+firstId);
 assert.match(page.$('#image-version-detail').querySelector('.image-version-direct-source').textContent,/原始奖励\.png/);
 await page.click('#image-version-node-'+orphanId);
 assert.match(page.$('#image-version-detail').querySelector('.image-version-direct-source').textContent,/来源待核对/);
 assert.deepEqual(await readImage(page.$('#image-version-detail').querySelector('img').src),png);
});


test('在空白画布设置一张图后可以审核原图节点',async t=>{
 const {call,open,readImage}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'空白工程',width:30,height:20});
 const page=await open({projectId:project.id,pageId:project.pages[0].id});
 await page.click('#image-version-canvas-open');
 await page.waitFor(()=>!page.$('#image-version-empty').hidden,'设置原图入口已就绪');
 let opened=false;
 const picker=page.$('#page-source-file');
 picker.click=()=>{opened=true;};
 await page.click('#image-version-set-source');
 assert.equal(opened,true);
 const png=solidPng(30,20);
 picker.files=[{name:'活动.png',size:png.length,png:png.toString('base64')}];
 await picker.onchange();
 await page.waitFor(()=>page.$('.image-version-node'),'导入的原图出现在画布');
 const card=page.$('.image-version-node');
 assert.equal(page.$('#image-version-empty').hidden,true);
 const image=card.querySelector('img');
 assert.equal(image.alt,'活动.png');
 assert.deepEqual(await readImage(image.src),Buffer.from(png,'base64'));
});

test('批量导入界面分别保存图版选中状态和浏览位置，关闭详情后重开仍可接着查看',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'关卡工程',width:30,height:20});
 const base='/api/projects/'+project.id;
 const images=[['第一关.png',solidPng(31,20)],['第二关.png',solidPng(32,20)]];
 const {batch}=await call(base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',
  entries:images.map(([name,png],index)=>({name,id:String(index),relativePath:name,size:png.length}))});
 const items=[];
 for(const [index,[,png]] of images.entries()){
  const {item}=await call(base+'/image-import-items',{batchId:batch.id,itemId:String(index),base64:png.toString('base64')});
  items.push(item);
 }
 const [first,second]=items,storage=new Map();
 const context={canvas:randomUUID(),projectId:project.id,pageId:first.pageId,nodeId:first.referenceId};
 const page=await open(context,storage);
 await page.waitFor(()=>!page.$('#image-version-detail').hidden,'明确指定图版的详情已打开');
 const cardId=item=>'#image-version-node-'+item.referenceId;
 const view=page.$('#image-version-viewport');
 view.scrollTo(30,48);view.onscroll();
 await page.click('#image-version-detail-close');
 assert.equal(page.$('#image-version-detail').hidden,true);
 const reloaded=await open(Object.fromEntries(page.location.searchParams),storage);
 await reloaded.waitFor(()=>reloaded.$(cardId(first)),'冷重开同一个原图');
 assert.equal(reloaded.$('#image-version-detail').hidden,true);
 assert.equal(reloaded.$(cardId(first)).getAttribute('aria-pressed'),'true');
 assert.deepEqual([reloaded.$('#image-version-viewport').scrollLeft,reloaded.$('#image-version-viewport').scrollTop],[30,48]);
 const pick=async (tab,item)=>{
  const button=tab.$('#page-list').children.find(row=>row.dataset.pageId===item.pageId);
  await button.onclick();
  await tab.waitFor(()=>tab.$(cardId(item)),'出现对应界面的图版');
 };
 await pick(reloaded,second);
 assert.equal(reloaded.$(cardId(first)),null);
 assert.equal(reloaded.$(cardId(second)).querySelector('img').alt,'第二关.png');
 await reloaded.click(cardId(second));
 await pick(reloaded,first);
 assert.equal(reloaded.$(cardId(second)),null);
 assert.equal(reloaded.$(cardId(first)).getAttribute('aria-pressed'),'true');
 assert.equal(reloaded.$('#image-version-detail').hidden,true);
 assert.deepEqual([reloaded.$('#image-version-viewport').scrollLeft,reloaded.$('#image-version-viewport').scrollTop],[30,48]);
});
