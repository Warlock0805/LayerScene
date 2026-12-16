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
  const oldModeKey=['layerscene-version-view',context.canvas??'browser',projectId,pageId].join(':');
  const storage=new Map([[oldModeKey,JSON.stringify({showImageVersions:false,canvasEditing:false,canvasVersionView:null})]]);
  const page=await open({projectId,pageId,...context},storage);
  await page.waitFor(()=>!page.$('#editor').hidden,'工程已打开');
  assert.equal(page.$('#image-version-canvas').hidden,false);
  assert.equal(page.$('#canvas-layer-tools').hidden,true);
  await page.waitFor(()=>page.$('#image-version-nodes').querySelector('.image-version-node'), '出现已登记的原图');
  assert.equal(page.$('#project-title').textContent,project.name);
  assert.equal(page.$('#image-version-canvas').hidden,false);
  const original=page.$('#image-version-nodes').querySelector('.image-version-node');
  assert.equal(original.querySelector('img').alt,'奖励原图.png');
  await page.click('#'+original.id);
  assert.equal(page.$('#image-version-detail').hidden,false);
  assert.match(page.$('#image-version-detail').querySelector('.image-version-dimensions').textContent,/30 × 20/);
  await page.click('#image-version-open-layered-node');
  assert.equal(page.$('#node-layer-editor').open,true);
  await page.waitFor(()=>page.$('#node-layer-add-text').disabled===false,'所选原图分层已打开');
  await page.click('#node-layer-return');
  assert.equal(page.$('#image-version-canvas').hidden,false);
  assert.equal(page.$('#canvas-layer-tools').hidden,true);
  assert.equal(original.getAttribute('aria-pressed'),'true');
  const reopened=await open({projectId,pageId,...context},storage);
  await reopened.waitFor(()=>reopened.$('#'+original.id),'重开恢复已选图版视图');
  assert.equal(reopened.$('#image-version-canvas').hidden,false);
  assert.equal(reopened.$('#'+original.id).getAttribute('aria-pressed'),'true');

  const layers=await open({projectId,pageId,...context,view:'layers'},storage);
  assert.equal(layers.$('#image-version-canvas').hidden,true);
  assert.equal(layers.$('#canvas-layer-tools').hidden,false);
  await layers.click('#canvas-edit-return');
  assert.equal(layers.$('#image-version-canvas').hidden,false);

  const nodeEditor=await open({projectId,pageId,...context,view:'layers',nodeId:original.dataset.nodeId},storage);
  await nodeEditor.waitFor(()=>nodeEditor.$('#node-layer-add-text').disabled===false&&nodeEditor.$('#node-layer-editor').open,
   '直接编辑指定原图的分层');
  await nodeEditor.click('#node-layer-return');
  assert.equal(nodeEditor.$('#image-version-canvas').hidden,false);
  assert.equal(nodeEditor.location.searchParams.has('view'),false);
  assert.equal(nodeEditor.$('#'+original.id).getAttribute('aria-pressed'),'true');
 }
});

test('没有对比对象时也可从节点放大原图，滚轮缩放后关闭返回原入口',async t=>{
 const {call,open,readImage}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'单图预览工程',width:56,height:32});
 const projectId=project.id,pageId=project.pages[0].id,png=solidPng(56,32);
 await call('/api/projects/'+projectId+'/references',{pageId,name:'单图.png',role:'structure',png,canvasAction:'append'});
 const page=await open({projectId,pageId});
 const icon=await page.waitFor(()=>page.$('.image-version-node-preview'),'节点放大入口');
 await page.click('#'+icon.id);
 const dialog=page.$('#image-version-compare-dialog');
 assert.equal(dialog.open,true);
 assert.equal(page.$('#image-version-compare-title').textContent,'图版预览');
 assert.equal(page.$('#image-version-compare-linked').hidden,true);
 assert.equal(page.$('#image-version-compare-images').childElementCount,1);
 const image=page.$('#image-version-compare-single-image');
 assert.deepEqual(await readImage(image.src),Buffer.from(png,'base64'));
 const viewport=page.$('#image-version-compare-single-viewport');
 let scrolled=false;
 viewport.onwheel({deltaY:-120,clientX:200,clientY:200,preventDefault(){scrolled=true;}});
 assert.equal(scrolled,true);
 assert.ok(!image.style.transform.endsWith('scale(1)'));
 await page.click('#image-version-compare-fit');
 assert.ok(image.style.transform.endsWith('scale(1)'));
 await page.click('#image-version-compare-close');
 assert.equal(dialog.open,false);
 assert.equal(page.document.activeElement,icon);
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
 await page.waitFor(()=>!page.$('#image-version-empty').hidden,'设置原图入口已就绪');
 let opened=false;
 const picker=page.$('#page-source-file');
 picker.click=()=>{opened=true;};
 assert.equal(page.$('.canvas-page-actions').querySelector('#page-source-choose'),page.$('#page-source-choose'));
 await page.click('#page-source-choose');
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
 const pan=(x,y)=>({pointerId:1,button:0,target:view,clientX:x,clientY:y,preventDefault(){}});
 view.onpointerdown(pan(140,200));view.onpointermove(pan(170,248));view.onpointerup(pan(170,248));
 const transform=page.$('#image-version-nodes').style.transform;
 await page.click('#image-version-detail-close');
 assert.equal(page.$('#image-version-detail').hidden,true);
 const reloaded=await open(Object.fromEntries(page.location.searchParams),storage);
 await reloaded.waitFor(()=>reloaded.$(cardId(first)),'冷重开同一个原图');
 assert.equal(reloaded.$('#image-version-detail').hidden,true);
 assert.equal(reloaded.$(cardId(first)).getAttribute('aria-pressed'),'true');
 assert.equal(reloaded.$('#image-version-nodes').style.transform,transform);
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
 assert.equal(reloaded.$('#image-version-nodes').style.transform,transform);
});

test('拖动图版时连线跟随，另一个入口重开工程后保留卡片位置',async t=>{
 const {root,open,call}=await imageCanvasFixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),originalId=randomUUID(),childId=randomUUID();
 const directory=join(root,projectId);
 await mkdir(directory,{recursive:true});
 const nodes=[
  {id:originalId,versionId:originalId,kind:'original',name:'原图',status:'当前原图',preview:{url:'/original.png'}},
  {id:childId,versionId:childId,kind:'candidate',name:'改图',status:'整图候选',
   parent:{nodeId:originalId,versionId:originalId},preview:{url:'/child.png'}},
 ];
 await writeFile(join(directory,'project.json'),JSON.stringify({
  schemaVersion:1,id:projectId,name:'排列图版',revision:1,components:[],versions:[],
  pages:[{id:pageId,name:'界面',width:30,height:20,groups:[],instances:[],imageVersionCanvas:{nodes,currentOriginalId:originalId}}],
 }));
 const cardId='#image-version-node-'+childId;
 const edge=page=>page.$('.image-version-edge');
 const page=await open({projectId,pageId,view:'versions'});
 const card=await page.waitFor(()=>page.$(cardId),'出现可移动的派生图版');
 const start={left:card.style.left,top:card.style.top,d:edge(page).getAttribute('d')};
 const viewport=page.$('#image-version-viewport');
 const pointer=(x,y)=>({pointerId:1,pointerType:'mouse',button:0,clientX:x,clientY:y,
  preventDefault(){},stopPropagation(){}});
 card.onpointerdown(pointer(320,190));
 viewport.onpointermove(pointer(565,253));
 assert.equal(card.style.left,Number.parseFloat(start.left)+245+'px');
 assert.equal(card.style.top,Number.parseFloat(start.top)+63+'px');
 const moved=edge(page).getAttribute('d');
 assert.notEqual(moved,start.d);
 await viewport.onpointerup(pointer(565,253));
 await page.idle();
 assert.equal(page.$('#image-version-detail').hidden,true);

 const reopened=await open({projectId,pageId,canvas:randomUUID(),view:'versions'});
 const saved=await reopened.waitFor(()=>reopened.$(cardId),'Codex 侧栏出现同一图版');
 assert.equal(saved.style.left,card.style.left);
 assert.equal(saved.style.top,card.style.top);
 assert.equal(edge(reopened).getAttribute('d'),moved);

 const [undo,redo]=page.$('#history-actions').querySelectorAll('button');
 const position=()=>({left:page.$(cardId).style.left,top:page.$(cardId).style.top,d:edge(page).getAttribute('d')});
 const end=position();
 await undo.onclick();
 await page.idle();
 assert.deepEqual(position(),start,page.$('#notice').textContent);
 assert.equal((await call('/api/projects/'+projectId)).imageVersionLayouts[pageId][childId]?.position,undefined);
 await redo.onclick();
 await page.idle();
 assert.deepEqual(position(),end);

 const route='/api/projects/'+projectId,layout=route+'/pages/'+pageId+'/image-version-canvas/layout';
 const change={nodeId:childId,position:{x:435,y:110}};
 await call(layout,change);
 await call(layout,change);
 await call(layout,{nodeId:originalId,collapsed:true});
 const undone=await call(route+'/undo',{});
 assert.equal(undone.imageVersionLayouts[pageId][originalId].collapsed,true);
 assert.deepEqual(undone.imageVersionLayouts[pageId][childId].position,{x:515,y:87});
 await call(layout,{nodeId:originalId,collapsed:false});

 const savedProject=await call('/api/projects/'+projectId);
 const resultId=randomUUID();
 savedProject.pages[0].imageVersionCanvas.nodes.push({
  id:resultId,versionId:resultId,kind:'candidate',name:'下一轮结果',status:'整图候选',
  parent:{nodeId:childId,versionId:childId},preview:{url:'/result.png'},
 });
 savedProject.revision++;
 await writeFile(join(directory,'project.json'),JSON.stringify(savedProject));
 await call('/api/projects/'+projectId+'/open',{});
 const withResult=await open({projectId,pageId,view:'versions'});
 const result=await withResult.waitFor(()=>withResult.$('#image-version-node-'+resultId),'出现迟到结果');
 assert.equal(withResult.$(cardId).style.left,saved.style.left);
 assert.equal(withResult.$(cardId).style.top,saved.style.top);
 assert.ok(Number.parseFloat(result.style.left)>=Number.parseFloat(saved.style.left)+188);
});

test('折叠分支保留入口，重新打开工程并展开后恢复原位和直接来源',async t=>{
 const {root,open}=await imageCanvasFixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),originalId=randomUUID(),firstId=randomUUID(),secondId=randomUUID();
 const directory=join(root,projectId);
 await mkdir(directory,{recursive:true});
 const nodes=[originalId,firstId,secondId].map((id,index)=>({
  id,versionId:id,kind:index?'candidate':'original',name:['原图','第一分支','第二分支'][index],
  status:index?'整图候选':'当前原图',preview:{url:'/test.png'},
  parent:index?{nodeId:originalId,versionId:originalId}:null,
 }));
 await writeFile(join(directory,'project.json'),JSON.stringify({
  schemaVersion:1,id:projectId,name:'折叠分支',revision:1,components:[],versions:[],
  pages:[{id:pageId,name:'界面',width:30,height:20,groups:[],instances:[],imageVersionCanvas:{nodes,currentOriginalId:originalId}}],
 }));
 const node=id=>'#image-version-node-'+id,branch='#image-version-branch-'+originalId;
 const page=await open({projectId,pageId,view:'versions'});
 await page.waitFor(()=>page.$(node(secondId)),'同来源的两个分支已显示');
 const position=(tab,id)=>[tab.$(node(id)).style.left,tab.$(node(id)).style.top];
 const first=position(page,firstId),second=position(page,secondId);
 assert.ok(Number.parseFloat(first[0])>Number.parseFloat(position(page,originalId)[0]));
 assert.equal(first[0],second[0]);
 assert.notEqual(first[1],second[1]);
 const branchPosition=tab=>[tab.$(branch).style.left,tab.$(branch).style.top].map(Number.parseFloat);
 const lines=tab=>tab.document.querySelectorAll('.image-version-edge').map(edge=>edge.getAttribute('d'));
 const edgeStarts=tab=>lines(tab).map(line=>line.split(' ').slice(1,3).map(Number));
 const start=branchPosition(page);
 assert.deepEqual(edgeStarts(page),[start,start]);
 assert.equal(page.$(branch).textContent,'−');
 assert.equal(page.$(branch).getAttribute('aria-label'),'折叠分支 · 原图');
 assert.equal(page.$(branch).getAttribute('aria-expanded'),'true');
 assert.equal(page.document.querySelectorAll('.image-version-branch-toggle').length,1);

 const viewport=page.$('#image-version-viewport');
 const pointer=(clientX,clientY)=>({pointerId:1,pointerType:'mouse',button:0,clientX,clientY,
  preventDefault(){},stopPropagation(){}});
 page.$(node(originalId)).onpointerdown(pointer(115,180));
 viewport.onpointermove(pointer(150,218));
 const moved=branchPosition(page);
 assert.deepEqual(moved,[start[0]+35,start[1]+38]);
 assert.deepEqual(edgeStarts(page),[moved,moved]);
 await viewport.onpointerup(pointer(150,218));
 const expandedLines=lines(page),expandedPositions=[position(page,firstId),position(page,secondId)];

 await page.click('#image-version-zoom-out');
 assert.deepEqual(branchPosition(page),moved);
 assert.equal(page.$(branch).parentElement,page.$('.image-version-edge').parentElement.parentElement);
 await page.click(branch);
 assert.equal(page.document.activeElement,page.$(branch));
 assert.deepEqual(branchPosition(page),moved);
 assert.equal(page.$(branch).textContent,'+');
 assert.equal(page.$(branch).getAttribute('aria-label'),'展开分支 · 原图');
 assert.ok(page.$(node(originalId)));
 assert.equal(page.$(node(firstId)),null);
 assert.equal(page.$(node(secondId)),null);
 assert.equal(page.$('.image-version-edge'),null);
 assert.equal(page.$(branch).getAttribute('aria-expanded'),'false');
 const reopened=await open({projectId,pageId,canvas:randomUUID(),view:'versions'});
 await reopened.waitFor(()=>reopened.$(node(originalId)),'同一分支入口已重开');
 assert.equal(reopened.$(node(secondId)),null);
 assert.equal(reopened.$(branch).textContent,'+');
 assert.deepEqual(branchPosition(reopened),moved);
 await reopened.click(branch,{detail:0});
 assert.equal(reopened.$(branch).getAttribute('aria-expanded'),'true');
 assert.equal(reopened.$(branch).textContent,'−');
 assert.deepEqual(branchPosition(reopened),moved);
 assert.deepEqual([position(reopened,firstId),position(reopened,secondId)],expandedPositions);
 assert.deepEqual(lines(reopened),expandedLines);
 await reopened.click(node(secondId));
 assert.match(reopened.$('.image-version-direct-source').textContent,/直接来源 · 原图/);
});

test('窄侧栏使用视口工具找到已折叠的采用版，并恢复图版视口和所选卡片',async t=>{
 const {root,open}=await imageCanvasFixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),originalId=randomUUID(),adoptedId=randomUUID();
 const directory=join(root,projectId);
 await mkdir(directory,{recursive:true});
 const nodes=[
  {id:originalId,versionId:originalId,kind:'original',name:'当前原图',status:'当前原图',preview:{url:'/test.png'}},
  {id:adoptedId,versionId:adoptedId,kind:'candidate',name:'采用版',status:'已采用整图',preview:{url:'/test.png'},
   parent:{nodeId:originalId,versionId:originalId}},
 ];
 await writeFile(join(directory,'project.json'),JSON.stringify({
  schemaVersion:1,id:projectId,name:'窄侧栏图版',revision:1,components:[],versions:[],
  pages:[{id:pageId,name:'界面',width:30,height:20,groups:[],instances:[],
   imageVersionCanvas:{nodes,currentOriginalId:originalId,adoptedNodeId:adoptedId}}],
 }));
 const context={projectId,pageId,canvas:randomUUID(),view:'versions'},storage=new Map();
 const page=await open(context,storage),viewport=page.$('#image-version-viewport');
 viewport.clientWidth=310;viewport.clientHeight=380;
 const node=id=>'#image-version-node-'+id,branch='#image-version-branch-'+originalId;
 await page.waitFor(()=>page.$(node(adoptedId)),'可审核采用版');
 const surface=tab=>tab.$('#image-version-nodes').style.transform;
 assert.ok(page.$('#image-version-fit'),'适合窗口入口可操作');
 await page.click('#image-version-fit');
 const fitted=Number.parseFloat(page.$('#image-version-zoom-value').textContent);
 assert.ok(fitted>0&&fitted<70,'窄侧栏能显示同列两张卡片');
 await page.click(branch);
 assert.equal(page.$(node(adoptedId)),null);
 await page.click('#image-version-locate-adopted');
 assert.equal(page.$(node(adoptedId)).getAttribute('aria-pressed'),'true');
 const start=surface(page);
 const pointer=(x,y,pointerId=1)=>({pointerId,pointerType:'touch',button:0,clientX:x,clientY:y,target:viewport,
  preventDefault(){},stopPropagation(){}});
 viewport.onpointerdown(pointer(320,190));
 viewport.onpointermove(pointer(365,253));
 viewport.onpointerup(pointer(365,253));
 assert.notEqual(surface(page),start);
 const panned=surface(page);
 viewport.onwheel({deltaY:-100,deltaMode:0,clientX:215,clientY:260,preventDefault(){}});
 assert.notEqual(surface(page),panned);
 const beforePinch=Number.parseFloat(page.$('#image-version-zoom-value').textContent);
 viewport.onpointerdown(pointer(150,240));
 viewport.onpointerdown(pointer(230,240,2));
 viewport.onpointermove(pointer(280,240,2));
 viewport.onpointerup(pointer(280,240,2));
 viewport.onpointerup(pointer(150,240));
 assert.ok(Number.parseFloat(page.$('#image-version-zoom-value').textContent)>beforePinch);
 const finalView=surface(page);

 const reopened=await open(context,storage);
 await reopened.waitFor(()=>reopened.$(node(adoptedId)),'恢复定位的采用版');
 assert.equal(reopened.$(node(adoptedId)).getAttribute('aria-pressed'),'true');
 assert.equal(surface(reopened),finalView);
 await reopened.click('#image-version-locate-original');
 assert.equal(reopened.$(node(originalId)).getAttribute('aria-pressed'),'true');
 assert.notEqual(surface(reopened),finalView);
});

test('图版画布和分层编辑各自恢复位置与选中对象',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'双视图恢复',width:1200,height:850});
 const projectId=project.id,pageId=project.pages[0].id,base='/api/projects/'+projectId;
 await call(base+'/references',{pageId,name:'原图.png',role:'structure',png:solidPng(30,20),canvasAction:'append'});
 const updated=await call(base+'/text',{pageId,name:'继续文字',content:'继续'});
 await call(base+'/save',{expectedRevision:updated.revision});
 const layerId=updated.pages[0].instances.at(-1).id;
 const storage=new Map(),context={projectId,pageId,canvas:randomUUID()};
 const page=await open({...context,view:'layers'},storage);
 const layer='.instance[data-id="'+layerId+'"]';
 await page.click(layer);
 await page.click('#zoom-in');
 const layerZoom=page.$('#zoom-label').textContent;
 const layerViewport=page.$('#viewport');
 layerViewport.scrollTo(65,84);layerViewport.onscroll?.();
 await page.click('#image-version-canvas-open');
 const graphCard=await page.waitFor(()=>page.$('.image-version-node'),'图版卡片已显示');
 await page.click('#'+graphCard.id);
 await page.click('#image-version-zoom-out');
 const graphView=page.$('#image-version-nodes').style.transform;

 const reopened=await open({...context,view:'versions'},storage);
 await reopened.waitFor(()=>reopened.$('#'+graphCard.id),'图版重开后可操作');
 assert.equal(reopened.$('#'+graphCard.id).getAttribute('aria-pressed'),'true');
 assert.equal(reopened.$('#image-version-nodes').style.transform,graphView);
 await reopened.click('#canvas-edit-toggle');
 assert.match(reopened.$(layer).className,/selected/);
 assert.equal(reopened.$('#zoom-label').textContent,layerZoom);
 assert.deepEqual([reopened.$('#viewport').scrollLeft,reopened.$('#viewport').scrollTop],[65,84]);
 await reopened.click('#canvas-edit-return');
 assert.equal(reopened.$('#image-version-nodes').style.transform,graphView);
});


test('独立网页从首页或列表重开回到图版画布，主动进入分层才恢复文字选择和视口',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'本地文字工程',width:1200,height:850});
 const projectId=project.id,pageId=project.pages[0].id,base='/api/projects/'+projectId;
 const updated=await call(base+'/text',{pageId,name:'标题',content:'主菜单'});
 await call(base+'/save',{expectedRevision:updated.revision});
 const storage=new Map(),layer='.instance[data-id="'+updated.pages[0].instances[0].id+'"]';
 const page=await open({projectId,pageId},storage);
 await page.click('#canvas-edit-toggle');
 await page.click(layer);
 await page.click('#zoom-in');
 const zoom=page.$('#zoom-label').textContent;
 page.$('#viewport').scrollTo(51,75);
 page.$('#viewport').onscroll();
 const home=await open({},storage);
 await home.waitFor(()=>!home.$('#editor').hidden,'首页自动进入上次工程');
 for(const route of ['首页','列表']){
  if(route==='列表'){
   await home.returnToProjects();
   await home.$('#projects').children[0].children[1].onclick();
   await home.idle();
  }
  assert.equal(home.$('#image-version-canvas').hidden,false,route+'普通重开应显示图版画布');
  assert.equal(home.$('#canvas-layer-tools').hidden,true);
  await home.click('#canvas-edit-toggle');
  assert.match(home.$(layer).className,/selected/);
  assert.equal(home.$('#zoom-label').textContent,zoom);
  assert.deepEqual([home.$('#viewport').scrollLeft,home.$('#viewport').scrollTop],[51,75]);
 }
});


test('在当前聊天恢复多界面工程副本，从原界面的图版画布进入独立分层',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'本地副本',width:900,height:720});
 const base='/api/projects/'+project.id;
 const pageId=(await call(base+'/pages',{operationId:'second',name:'第二界面',width:1200,height:850})).pages.at(-1).id;
 const updated=await call(base+'/text',{pageId,name:'副标题',content:'详情'});
 await call(base+'/save',{expectedRevision:updated.revision});
 const layer='.instance[data-id="'+updated.pages.at(-1).instances[0].id+'"]';
 const storage=new Map(),canvas=randomUUID();
 const page=await open({canvas,projectId:project.id,pageId,view:'layers'},storage);
 await page.click(layer);
 await page.click('#zoom-in');
 const zoom=page.$('#zoom-label').textContent;
 page.$('#viewport').scrollTo(52,85);
 page.$('#viewport').onscroll();
 const archive=await call(base+'/backup',{});
 await page.returnToProjects();
 await page.click('#backup-button');
 const file=page.$('#project-archive-file');
 file.files=[{text:async()=>JSON.stringify(archive)}];
 await file.onchange();
 await page.idle();
 assert.match(page.$('#project-title').textContent,/恢复副本/);
 assert.notEqual(page.location.searchParams.get('projectId'),project.id);
 assert.equal(page.location.searchParams.get('pageId'),pageId);
 assert.equal(page.$('#image-version-canvas').hidden,false);
 await page.click('#canvas-edit-toggle');
 assert.match(page.$(layer).className,/selected/);
 assert.equal(page.$('#zoom-label').textContent,zoom);
 assert.deepEqual([page.$('#viewport').scrollLeft,page.$('#viewport').scrollTop],[52,85]);
});


test('图版和原任务目标失效时说明原因，保留当前界面和返回工程列表入口',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const project=await call('/api/projects',{name:'链接核对',width:30,height:20});
 const projectId=project.id,pageId=project.pages[0].id,canvas=randomUUID();
 await call('/api/projects/'+projectId+'/references',{
  pageId,name:'可用原图.png',role:'structure',png:solidPng(30,20),canvasAction:'append',
 });
 const storage=new Map(),original=await open({projectId,pageId,canvas},storage);
 const card=await original.waitFor(()=>original.$('.image-version-node'),'原图可选');
 await original.click('#'+card.id);
 for(const [target,reason] of [[{nodeId:randomUUID(),view:'layers'},/指定图版/],
  [{nodeId:card.dataset.nodeId,imageEdit:randomUUID()},/原任务/]]){
  const page=await open({projectId,pageId,canvas,...target},storage);
  await page.waitFor(()=>page.$('.image-version-node'),'图版已加载');
  assert.equal(page.$('#image-version-status').hidden,false);
  assert.match(page.$('#image-version-status').textContent,reason);
  assert.ok(!page.$('#node-layer-editor').open);
  assert.equal(page.$('#image-version-detail').hidden,true);
  await page.click('#'+card.id);
  assert.equal(page.$('#image-version-detail').hidden,false);
  await page.returnToProjects();
  assert.equal(page.$('#home').hidden,false);
 }
});


test('两个聊天切换同一工程的界面，各自重开恢复图版平移、缩放和选择',async t=>{
 const {call,open}=await imageCanvasFixture(t);
 const {id:projectId,pages}=await call('/api/projects',{name:'双聊天位置',width:300,height:200});
 const base='/api/projects/'+projectId;
 const second=(await call(base+'/pages',{operationId:'second',name:'第二界面',width:300,height:200})).pages.at(-1);
 const targets=[pages[0].id,second.id],storage=new Map();
 for(const pageId of targets)await call(base+'/references',{pageId,name:'原图.png',role:'structure',png:solidPng(30,20),canvasAction:'append'});
 const chats=[];
 for(const [index,pageId] of targets.entries()){
  const canvas=randomUUID();
  const page=await open({canvas,projectId,pageId:targets[1-index]},storage);
  await page.click('#canvas-edit-toggle');
  page.$('#page-list').children.find(row=>row.dataset.pageId===pageId).onclick();
  assert.equal(page.$('#canvas-layer-tools').hidden,false);
  await page.click('#canvas-edit-return');
  const card=await page.waitFor(()=>page.$('.image-version-node'),'当前界面的原图');
  await page.click('#'+card.id);
  await page.click(index?'#image-version-zoom-in':'#image-version-zoom-out');
  const view=page.$('#image-version-viewport');
  const pan=(x,y)=>({pointerId:1,button:0,target:view,clientX:x,clientY:y,preventDefault(){}});
  view.onpointerdown(pan(80,70));view.onpointermove(pan(120,120));view.onpointerup(pan(120,120));
  chats.push({canvas,pageId,cardId:card.id,transform:page.$('#image-version-nodes').style.transform});
  await page.click('#canvas-edit-toggle');
 }
 for(const {canvas,pageId,cardId,transform} of chats){
  const reopened=await open({canvas},storage);
  assert.equal(reopened.location.searchParams.get('pageId'),pageId);
  const card=await reopened.waitFor(()=>reopened.$('#'+cardId),'当前聊天保留所选图版');
  assert.equal(card.getAttribute('aria-pressed'),'true');
  assert.equal(reopened.$('#image-version-nodes').style.transform,transform);
  await reopened.returnToProjects();
  await reopened.$('#projects').children[0].children[1].onclick();
  await reopened.idle();
  assert.equal(reopened.location.searchParams.get('pageId'),pageId);
 }
});
