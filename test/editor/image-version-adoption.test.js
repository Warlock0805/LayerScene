import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {adoptionFixtureList,prepareImageVersionAdoption,prepareAdoptionRestoration} from '../../test-support/image-version-restoration-fixture.js';

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-image-version-adoption-')));
 const opened=[];
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),openDirectory:async path=>{opened.push(path);},
  componentProductionSkillDirectory:fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url))}));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function ok(path,body,expected=200){
  const response=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});
  const type=response.headers.get('content-type'),value=type?.includes('application/json')?
   await response.json():Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,expected,JSON.stringify({path,value}));
  return value;
 }
 return {root,ok,opened,...await prepareImageVersionAdoption({ok,origin,directory:root})};
}

async function candidateFrom(f,parent,{queued=false}={}){
 const route=f.route.replace('/image-version-canvas','/image-edits');
 const source={nodeId:parent.id,versionId:parent.versionId};
 const {sha256,width,height}=await f.ok(route+'/preview?'+new URLSearchParams(source));
 const requestId=randomUUID(),attemptId=randomUUID(),request=route+'/'+requestId;
 await f.ok(route,{...source,requestId,sha256,instructions:'生成节点删除回归用候选',callLimit:1});
 if(queued)return request;
 const resultPath=join(f.root,requestId+'.png');
 await writeFile(resultPath,solidPng(width,height,80));
 await f.ok(request+'/begin',{attemptId});
 const {attempts}=await f.ok(request+'/sync',{attemptId,status:'completed',resultPath});
 return (await f.ok(f.route)).nodes.find(node=>node.id===attempts[0].result.nodeId);
}

async function deleteNode(f,node,expected=200){
 const target={nodeId:node.id,versionId:node.versionId},route=f.route+'/delete-node';
 const {revision}=await f.ok(route+'?'+new URLSearchParams(target));
 return f.ok(route,{...target,revision},expected);
}

test('删除独立历史原图后撤销重做，恢复同一节点和位置并保留原图文件',async t=>{
 const f=await fixture(t),id=f.source.id,card='#image-version-node-'+id;
 assert.match((await deleteNode(f,f.source,409)).error,/当前原图/);
 await f.ok(f.route+'/layout',{nodeId:id,position:{x:240,y:90}});
 await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'当前原图.png',role:'structure',
  canvasAction:'replace',png:solidPng(80,60,50).toString('base64')});
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 await editor.click(card);
 assert.equal(editor.$('#image-version-delete')?.textContent,'删除节点');
 await editor.waitFor(()=>!editor.$('#image-version-delete').disabled);
 await editor.click('#image-version-delete');
 await editor.waitFor(()=>!editor.$(card));
 let graph=await f.ok(f.route);
 assert.ok(!graph.nodes.some(node=>node.id===id));
 assert.deepEqual(await f.ok(f.source.preview.url),f.sourceBytes);
 assert.deepEqual(graph.layout[id].position,{x:240,y:90});
 const [undo,redo]=editor.$('#history-actions').querySelectorAll('button');
 await undo.onclick();
 await editor.waitFor(()=>editor.$(card));
 graph=await f.ok(f.route);
 assert.equal(graph.nodes.find(node=>node.id===id).versionId,f.source.versionId);
 assert.deepEqual(graph.layout[id].position,{x:240,y:90});
 await redo.onclick();
 await editor.waitFor(()=>!editor.$(card));
 assert.ok(!(await f.ok(f.route)).nodes.some(node=>node.id===id));
 await editor.click('#save-button');
 await f.ok(f.projectPath+'/open',{});
 assert.ok(!(await f.ok(f.route)).nodes.some(node=>node.id===id));
});

test('分层稿和整图候选移除后按顺序撤销重做，分支及冻结输入保留',async t=>{
 const f=await fixture(t),candidate=await candidateFrom(f,f.source);
 const version=f.route+'/nodes/'+candidate.id+'/versions/'+candidate.versionId;
 const {layout}=await f.ok(version+'/layers');
 const {node:layered}=await f.ok(version+'/branch',{operationId:randomUUID(),layers:layout.layers});
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 const card=id=>'#image-version-node-'+id;
 const [undo,redo]=editor.$('#history-actions').querySelectorAll('button');
 await editor.click(card(candidate.id));
 await editor.waitFor(()=>editor.$('#image-version-delete-reason').textContent.includes('后续分支'));
 assert.equal(editor.$('#image-version-delete').disabled,true);
 assert.match((await deleteNode(f,candidate,409)).error,/后续分支/);
 const branch='#image-version-branch-'+candidate.id;
 await editor.click(branch);
 await editor.waitFor(()=>!editor.$(card(layered.id)));
 assert.match((await deleteNode(f,candidate,409)).error,/后续分支/);
 await editor.click(branch);
 for(const node of [layered,candidate]){
  await editor.click(card(node.id));
  await editor.waitFor(()=>editor.$('#image-version-delete')?.disabled===false);
  await editor.click('#image-version-delete');
  await editor.waitFor(()=>!editor.$(card(node.id)));
 }
 await editor.click('#canvas-version-more');
 assert.equal(editor.$('#canvas-version-history').hidden,true);
 await editor.click('#canvas-version-list-close');
 await undo.onclick();
 await editor.waitFor(()=>editor.$(card(candidate.id)));
 await editor.click('#canvas-version-more');
 await editor.waitFor(()=>!editor.$('#canvas-version-history').hidden);
 await editor.click('#canvas-version-history');
 await editor.click('#canvas-version-pick-'+candidate.id);
 assert.deepEqual(await f.ok(editor.$('#canvas-version-image').querySelector('img').src),await f.ok(candidate.preview.url));
 await editor.click('#canvas-version-locate-node');
 assert.equal(editor.$(card(candidate.id)).getAttribute('aria-pressed'),'true');
 await undo.onclick();
 await editor.waitFor(()=>editor.$(card(layered.id)));
 const graph=await f.ok(f.route);
 assert.deepEqual(graph.nodes.find(node=>node.id===layered.id).parent,layered.parent);
 assert.deepEqual(graph.nodes.find(node=>node.id===candidate.id).parent,candidate.parent);
 for(const node of [layered,candidate]){
  await redo.onclick();
  await editor.waitFor(()=>!editor.$(card(node.id)));
 }
 assert.deepEqual(await f.ok(layered.preview.layoutUrl).then(result=>result.layout.layers),layout.layers);
});

test('重做节点删除会拦截后来登记的原任务、后续分支和采用',async t=>{
 const f=await fixture(t),candidate=await candidateFrom(f,f.source);
 await deleteNode(f,candidate);
 await f.ok(f.projectPath+'/undo',{});
 const request=await candidateFrom(f,candidate,{queued:true});
 const taskReason=new RegExp('进行中或待核对.*整图改图.*'+request.split('/').at(-1));
 assert.match((await f.ok(f.projectPath+'/redo',{},409)).error,taskReason);
 assert.match((await deleteNode(f,candidate,409)).error,taskReason);
 const attemptId=randomUUID(),resultPath=join(f.root,'续作.png');
 await writeFile(resultPath,solidPng(80,60,95));
 await f.ok(request+'/begin',{attemptId});
 await f.ok(request+'/sync',{attemptId,status:'completed',resultPath});
 assert.match((await f.ok(f.projectPath+'/redo',{},409)).error,/后续分支/);
 await f.ok(f.route+'/nodes/'+candidate.id+'/versions/'+candidate.versionId+'/adopt',{});
 assert.match((await f.ok(f.projectPath+'/redo',{},409)).error,/当前采用版/);
 assert.match((await deleteNode(f,candidate,409)).error,/当前采用版/);
 assert.ok((await f.ok(f.route)).nodes.some(node=>node.id===candidate.id));
});

test('再次生成已删除的同一分层还原稿，恢复原节点与版次并支持撤销重做',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const position={x:410,y:175};
 await f.ok(f.route+'/layout',{nodeId:node.id,position});
 const layers=(await f.ok(node.preview.layoutUrl)).layout.layers;
 await deleteNode(f,node);
 const route='/api/canvas/component-restoration';
 const target={...f.target,nodeId:f.source.id,imageVersionId:f.source.versionId};
 const {restoration}=await f.ok(route+'/state?'+new URLSearchParams(target));
 const {revision}=await f.ok(f.projectPath);
 const restored=await f.ok(route+'/generate-node',{...target,versionId:restoration.versionId,revision});
 assert.equal(restored.nodeId,node.id);
 async function checkVisible(){
  const graph=await f.ok(f.route),matches=graph.nodes.filter(item=>item.id===node.id);
  assert.equal(matches.length,1);
  assert.equal(matches[0].versionId,node.versionId);
  assert.deepEqual(matches[0].parent,node.parent);
  assert.deepEqual(graph.layout[node.id].position,position);
  assert.deepEqual((await f.ok(matches[0].preview.layoutUrl)).layout.layers,layers);
 }
 await checkVisible();
 await f.ok(f.projectPath+'/undo',{});
 assert.ok(!(await f.ok(f.route)).nodes.some(item=>item.id===node.id));
 await f.ok(f.projectPath+'/redo',{});
 await checkVisible();
 const project=await f.ok(f.projectPath);
 assert.equal(project.pages.find(page=>page.id===f.pageId).imageVersionCanvas.nodes.filter(item=>item.id===node.id).length,1);
});

test('浏览第二张原图后明确采用旧原图，组件观察仍呈现这次确认的源图与清单',async t=>{
 const f=await fixture(t);
 await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'新原图.png',role:'structure',
  canvasAction:'append',png:solidPng(96,72,50).toString('base64')});
 const {currentOriginalId:newId}=await f.ok(f.route);
 assert.notEqual(newId,f.source.id);
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-original');
 await editor.click('#canvas-version-pick-'+f.source.id);
 assert.deepEqual(await f.ok(editor.$('#canvas-version-image').querySelector('img').src),f.sourceBytes);
 await editor.click('#canvas-version-locate-node');
 assert.equal(editor.$('#image-version-node-'+f.source.id).getAttribute('aria-pressed'),'true');
 assert.equal((await f.ok(f.route)).currentOriginalId,newId);
 assert.equal((await f.ok(f.route)).adoptedNodeId,null);
 assert.equal(editor.$('#image-version-adopt').textContent,'采用整图');
 await editor.click('#image-version-adopt');
 const graph=await f.ok(f.route);
 assert.equal(graph.adoptedNodeId,f.source.id);
 assert.equal(graph.adoptedVersionId,f.source.versionId);
 await editor.click('#image-version-node-'+newId);
 assert.match(editor.$('#canvas-version').textContent,/已采用.*签到/);
 assert.equal(editor.$('#canvas-current-action').hidden,true);
 assert.equal(editor.$('#canvas-component-observations').hidden,true);
 await editor.click('#image-version-locate-adopted');
 assert.equal(editor.$('#image-version-node-'+f.source.id).getAttribute('aria-pressed'),'true');
 await editor.click('#image-version-node-'+f.source.id);
 await editor.click('#image-version-component-observation');
 assert.deepEqual(await f.ok(editor.$('#canvas-observation-image').getAttribute('src')),f.sourceBytes);
 assert.deepEqual(await f.ok(editor.$('#canvas-observation-download').href),Buffer.from(adoptionFixtureList));
 await editor.click('#canvas-observation-close');
 assert.equal(editor.$('#image-version-node-'+f.source.id).getAttribute('aria-pressed'),'true');
 assert.equal(editor.document.activeElement.id,'image-version-component-observation');
});

test('图版详情按素材、冻结来源和采用版次显示可用动作',async t=>{
 const f=await fixture(t);
 async function open(){
  const page=await openEditorPage({origin:f.url.href,previewPng:f.sourceBytes.toString('base64')});
  t.after(()=>page.dispose());
  return page;
 }
 let editor=await open();
 const $=selector=>editor.$(selector),by=id=>'#image-version-'+id;
 const card=node=>by('node-'+node.id);
 const pick=async node=>{
  await editor.click(card(node));
  await editor.waitFor(()=>$('.image-version-picture-actions')?.hidden===false);
 };
 const directPictureAction=action=>assert.equal($(by(action)).parentElement,$('.image-version-picture-actions'));
 await pick(f.source);
 assert.equal($(by('adopt')).textContent,'采用整图');
 assert.equal($(by('compare-start')),null);
 assert.match($(by('compare-reason'))?.textContent??'',/对比.*另一张/);
 assert.match($(by('style-reason'))?.textContent??'',/采用.*风格/);
 assert.equal($(by('component-observation')).textContent,'组件观察');
 assert.equal($(by('open-layered-node')).textContent,'以此图开始分层');
 directPictureAction('open-layered-node');
 directPictureAction('edit-whole');
 directPictureAction('edit-region');
 assert.equal($(by('read-legacy-request')),null);
 await editor.click(by('adopt'));
 assert.equal($(by('adopt')),null);
 assert.equal($(by('detail-adoption')).textContent,'已采用整图');
 assert.equal($(by('style-reason')),null);
 directPictureAction('save-style');

 const editPath=f.route.replace('/image-version-canvas','/image-edits');
 const requestId=randomUUID(),attemptId=randomUUID(),task=editPath+'/'+requestId;
 const original={nodeId:f.source.id,versionId:f.source.versionId};
 const frozen=await f.ok(editPath+'/preview?'+new URLSearchParams(original));
 await f.ok(editPath,{...original,requestId,sha256:frozen.sha256,instructions:'已登记的整图修改',callLimit:1});
 const resultPath=join(f.root,'整图修改.png');
 await writeFile(resultPath,solidPng(frozen.width,frozen.height,97));
 await f.ok(task+'/begin',{attemptId});
 const {attempts}=await f.ok(task+'/sync',{attemptId,status:'completed',resultPath});
 const candidate=(await f.ok(f.route)).nodes.find(node=>node.id===attempts[0].result.nodeId);
 const {node:layered}=await prepareAdoptionRestoration(f.ok,f,f.root);
 editor=await open();
 await pick(candidate);
 assert.equal($(by('adopt')).textContent,'采用整图');
 assert.equal($(by('component-observation')).textContent,'组件观察');
 assert.equal($(by('compare-start')).hidden,false);
 assert.ok(!$(by('compare-reason'))||$(by('compare-reason')).hidden);
 directPictureAction('open-layered-node');
 directPictureAction('edit-whole');
 directPictureAction('edit-region');
 assert.equal($(by('edit-origin')).querySelector('a').textContent,'查看原请求');
 assert.ok($('.image-version-node-records').contains($(by('edit-origin'))));
 assert.equal($(by('read-legacy-request')),null);
 await editor.click(by('adopt'));
 await pick(f.source);
 const candidateStatus=$(card(candidate)).querySelector('.image-version-node-status').textContent;
 assert.equal(candidateStatus,'整图候选 · 已采用整图');
 assert.equal($(card(candidate)).getAttribute('aria-pressed'),'false');

 await pick(layered);
 assert.equal($(by('open-layered-node')).textContent,'编辑此节点分层');
 directPictureAction('edit-whole');
 directPictureAction('edit-region');
 await editor.waitFor(()=>$(by('component-observation'))?.textContent==='查看源图组件');
 assert.ok($('.image-version-node-records').contains($(by('component-observation'))));
 await editor.click(by('component-observation'));
 assert.deepEqual(await f.ok($('#canvas-observation-image').getAttribute('src')),f.sourceBytes);
 await editor.click('#canvas-observation-close');
 assert.equal($(by('adopt')).textContent,'采用分层稿');
 await editor.click(by('adopt'));
 assert.equal($(by('adopt')),null);
 const layerPath=f.route+'/nodes/'+layered.id+'/versions/'+layered.versionId;
 const {layout}=await f.ok(layerPath+'/layers');
 await f.ok(layerPath+'/save',{operationId:randomUUID(),layers:layout.layers});
 editor=await open();
 await pick(layered);
 assert.equal($(by('detail-adoption')).textContent,'已采用较早保存版');
 assert.equal($(by('adopt')).textContent,'采用当前保存版');
 $('.image-version-large').onerror();
 assert.equal($('.image-version-picture-actions').hidden,true);
 assert.equal($(by('open-layered-node')).hidden,false);
 assert.equal($(by('image-error')).hidden,false);
});


test('清单目录核对已采用版，原件离线时使用工程存档，存档失配时保留原定位',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 await editor.click('#image-version-node-'+node.id);
 await editor.click('#image-version-adopt');
 await editor.click('#image-version-adopted-list');
 assert.deepEqual(f.opened,[f.root]);
 const listPath=join(f.root,'签到(组件列表).md');
 await rename(listPath,listPath+'.offline');
 await editor.click('#image-version-adopted-list');
 const archive=join(f.root,'projects',f.projectId,'image-version-canvas','evidence');
 assert.equal(f.opened.at(-1),archive);
 assert.match(editor.$('#notice').textContent,/工程内的清单存档/);
 const {readdir}=await import('node:fs/promises');
 const listFile=(await readdir(archive)).find(name=>name.endsWith('.md'));
 assert.equal(await readFile(join(archive,listFile),'utf8'),adoptionFixtureList);
 await writeFile(join(archive,listFile),'模拟受损的工程存档');
 await editor.click('#image-version-adopted-list');
 assert.match(editor.$('#notice').textContent,/摘要已变化/);
 assert.equal(f.opened.length,2);
 assert.equal(editor.$('#image-version-node-'+node.id).getAttribute('aria-pressed'),'true');
});

test('采用分层保存版后用同一版完成三画幅确认，并消费正式美术包和程序包',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const {assets:[savedAsset]}=await f.ok(node.preview.layoutUrl);
 const pixels=await f.ok(savedAsset.url);
 assert.deepEqual([savedAsset.width,savedAsset.height],[30,22]);
 async function open(){
  const editor=await openEditorPage({origin:f.url.href});
  t.after(()=>editor.dispose());
  return editor;
 }
 let editor=await open();
 await editor.click('#image-version-node-'+node.id);
 const nodePath=node.preview.layoutUrl.replace(/\/layers$/,'');
 await f.ok(nodePath+'/component-list-folder',{},409);
 await editor.click('#image-version-adopt');
 const pageStatus=()=>editor.$('#page-list').children.find(row=>row.dataset.pageId===f.pageId).textContent;
 await editor.waitFor(()=>pageStatus().includes('屏幕适配待确认'),'采用分层稿后列表切换至适配阶段');
 assert.match(editor.$('#canvas-version').textContent,new RegExp(node.versionId.slice(0,8)));
 assert.ok(!editor.$('.canvas-next-step').contains(editor.$('#canvas-stage')));
 assert.ok(editor.$('#image-version-canvas-open').hidden);
 assert.ok(editor.$('.canvas-next-step').contains(editor.$('#image-version-zoom-in')));
 assert.ok(editor.$('.canvas-page-actions').contains(editor.$('#image-version-adopted-list')));
 assert.deepEqual(await f.ok(nodePath+'/component-list'),Buffer.from(adoptionFixtureList));
 assert.equal(editor.$('#image-version-adopted-list').tagName,'BUTTON');
 await editor.click('#image-version-adopted-list');
 assert.deepEqual(f.opened,[f.root]);
 const listPath=join(f.root,'签到(组件列表).md'),offline=listPath+'.offline';
 await rename(listPath,offline);
 try{
  await editor.click('#image-version-adopted-list');
  assert.equal(f.opened.at(-1),join(f.root,'projects',f.projectId,'image-version-canvas','evidence'));
  assert.match(editor.$('#notice').textContent,/工程内的清单存档/);
 }finally{await rename(offline,listPath);}
 assert.equal(editor.$('#canvas-project-delivery-actions').hidden,true);
 assert.equal(editor.$('#project-delivery-open').hidden,false);
 assert.equal(editor.$('#project-adaptation-button').hidden,true);
 assert.equal(editor.$('#canvas-current-action').hidden,true);
 await editor.click('#canvas-adaptation-recheck');
 assert.equal(editor.$('#project-adaptation').open,true);
 assert.equal(editor.$('#project-adaptation').getAttribute('aria-labelledby'),'project-adaptation-title');
 assert.equal(editor.$('#project-restoration-confirm').textContent,'确认这版的屏幕适配');
 assert.equal(editor.$('#project-restoration-version').value,node.versionId);
 await editor.click('#project-adaptation-close');
 assert.equal(editor.document.activeElement.id,'canvas-adaptation-recheck');
 assert.equal(editor.$('#image-version-node-'+node.id).getAttribute('aria-pressed'),'true');
 const delivery=f.projectPath+'/delivery',restoration=f.projectPath+'/pages/'+f.pageId+'/restoration';
 const pending=await f.ok(delivery);
 assert.equal(pending.pages[0].versionId,node.versionId);
 assert.equal(pending.pages[0].status,'preview');
 const scope=await confirmRestoration(f,restoration,node.versionId);
 const {planDigest,pages:[ready]}=await f.ok(delivery);
 assert.equal(ready.status,'confirmed');
 assert.deepEqual(ready.artIssues,[]);
 const directory=join(f.root,'双包');await mkdir(directory);
 editor=await open();
 await editor.waitFor(()=>!editor.$('#canvas-project-delivery-actions').hidden);
 assert.match(pageStatus(),/屏幕适配已确认/);
 assert.equal(editor.$('#canvas-stage').textContent,'屏幕适配已确认');
 assert.equal(editor.$('#canvas-adaptation-recheck').hidden,false);
 assert.equal(editor.$('#canvas-current-action').hidden,true);
 assert.equal(editor.$('#image-version-delivery'),null);
 assert.equal(editor.$('#image-version-delivery-receipts'),null);
 assert.equal(editor.$('#project-delivery-open').hidden,true);
 await editor.click('#canvas-project-delivery-action');
 assert.equal(editor.$('#project-delivery').open,true);
 assert.equal(editor.$('#project-delivery-submit').textContent,'生成美术包和程序包');
 assert.match(editor.$('#project-delivery-pages').children[0].children[0].children[1].textContent,
  new RegExp(node.versionId));
 const location=editor.$('#project-delivery-directory');
 location.value=directory;location.oninput();
 assert.equal(editor.$('#project-delivery-submit').disabled,false);
 await editor.click('#project-delivery-submit');
 assert.match(editor.$('#project-delivery-status').textContent,/正式双包已生成/);
 await editor.click('#project-delivery-close');
 assert.equal(editor.document.activeElement.id,'canvas-project-delivery-action');
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-delivery');
 await editor.waitFor(()=>!editor.$('#canvas-version-locate-node').hidden);
 assert.equal(editor.$('#canvas-version-locate-node').tagName,'BUTTON');
 const receiptRead=editor.delayNextResponse({path:delivery+'/receipts?pageId='+f.pageId,method:'GET'});
 const openReceipt=editor.click('#canvas-delivery-receipts');
 await receiptRead.arrived;
 // 上一次关闭对话框的事件可能在回执打开后才到达。
 editor.$('#project-delivery').onclose();
 receiptRead.release();
 await openReceipt;
 assert.match(editor.$('#project-delivery-status').textContent,/已读取当前界面的交付回执/);
 assert.equal(editor.$('#project-delivery-close').getAttribute('aria-label'),'关闭交付回执');
 await editor.click('#project-delivery-close');
 assert.equal(editor.$('#canvas-version-list').open,true);
 assert.equal(editor.document.activeElement.id,'canvas-delivery-receipts');
 await editor.click('#canvas-version-locate-node');
 assert.equal(editor.$('#image-version-node-'+node.id).getAttribute('aria-pressed'),'true');
 assert.equal(editor.$('#image-version-detail').hidden,false);
 const {receipts:[sent]}=await f.ok(delivery+'/receipts?pageId='+f.pageId);
 assert.equal(sent.formal,true);
 assert.equal(sent.planDigest,planDigest);
 assert.deepEqual(sent.pages,[scope]);
 const read=async (base,path)=>JSON.parse(await readFile(join(base,path),'utf8'));
 const [art,program]=await Promise.all([sent.art.directory,sent.program.directory].map(base=>read(base,'manifest.json')));
 const [artPage]=art.pages,[programPage]=program.pages;
 assert.equal(artPage.versionId,node.versionId);
 assert.equal(artPage.confirmation.id,scope.confirmationId);
 assert.equal(programPage.versionId,node.versionId);
 assert.equal(programPage.confirmationId,scope.confirmationId);
 const archive=await read(sent.art.directory,artPage.projectPath);
 const {project:artProject}=await f.ok('/api/project-import',{archive},201);
 const [component,text]=artProject.pages[0].instances;
 assert.equal(text.content,'每日签到');
 assert.deepEqual(await f.ok('/api/projects/'+artProject.id+'/assets/'+component.versionId),pixels);
 const layout=await read(sent.program.directory,programPage.layout.path);
 assert.deepEqual(layout.layers.map(({x,y,type,content})=>({x,y,type,content})),[
  {x:4,y:3,type:'image',content:undefined},{x:4,y:34,type:'text',content:'每日签到'}
 ]);
 assert.deepEqual(await readFile(join(sent.program.directory,dirname(programPage.layout.path),layout.layers[0].asset)),pixels);
 const adaptation=await read(sent.program.directory,programPage.adaptation.path);
 assert.equal(adaptation.viewports.length,3);
 await f.ok(f.route+'/nodes/'+f.source.id+'/versions/'+f.source.versionId+'/adopt',{});
 assert.equal((await f.ok(f.route)).adoptedNodeId,f.source.id);
 editor=await open();
 await editor.waitFor(()=>pageStatus().includes('屏幕适配已确认'));
 const both=await f.ok(f.route);
 assert.equal(both.adoptedLayered.versionId,node.versionId);
 assert.equal(both.adoptedWhole.versionId,f.source.versionId);
 assert.equal((await f.ok(restoration)).adaptation.confirmationId,scope.confirmationId);
 assert.match(editor.$('#image-version-node-'+node.id).querySelector('.image-version-node-status').textContent,/已采用分层稿/);
 assert.match(editor.$('#image-version-node-'+f.source.id).querySelector('.image-version-node-status').textContent,/已采用整图/);
 assert.equal((await f.ok(delivery)).pages[0].versionId,node.versionId);
 assert.match((await deleteNode(f,node,409)).error,/已用于正式交付/);
});

test('从其他界面打开工程，已采用分层稿的列表状态跟随该页的适配确认和规则变化',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 await f.ok(f.route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const {pages}=await f.ok(f.projectPath+'/pages',{name:'其他界面',width:80,height:60,operationId:randomUUID()});
 const other=pages.find(page=>page.id!==f.pageId),url=new URL(f.url);
 url.searchParams.set('pageId',other.id);
 const route=f.projectPath+'/pages/'+f.pageId+'/restoration';
 await confirmRestoration(f,route,node.versionId);
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 const row=id=>editor.$('#page-list').children.find(button=>button.dataset.pageId===id);
 await editor.waitFor(()=>row(f.pageId)?.textContent.includes('屏幕适配已确认'));
 assert.equal(row(other.id).getAttribute('aria-current'),'true');
 assert.doesNotMatch(row(other.id).textContent,/屏幕适配/);
 const filter=editor.$('#project-screen-review-filter');
 filter.checked=true;filter.onchange();
 assert.equal(row(f.pageId).hidden,true);
 await editor.click(editor.$('#canvas-adaptation-recheck').hidden?'#project-adaptation-button':'#canvas-adaptation-recheck');
 await editor.click('#project-adaptation-page-'+f.pageId);
 const revision=await editor.waitFor(()=>editor.$('#adaptation-revision'));
 revision.value='';await revision.onchange();
 await editor.waitFor(()=>editor.$('#adaptation-anchor-x'));
 editor.$('#adaptation-anchor-x').value='start';
 await editor.click('#adaptation-save-rule');
 await editor.waitFor(()=>row(f.pageId).textContent.includes('屏幕适配待确认'));
 assert.equal(row(f.pageId).hidden,false);
 assert.equal(row(other.id).getAttribute('aria-current'),'true');
});

async function confirmRestoration(f,route,versionId,tone=91){
 const {reviewDigest,viewports}=await f.ok(route+'/versions/'+versionId+'/adaptation');
 const previews=[];
 for(const {id,width,height} of viewports)previews.push(await f.ok(route+'/adaptation/preview',{
  versionId,reviewDigest,viewportId:id,png:solidPng(width,height,tone).toString('base64')}));
 const {layout}=await f.ok(route+'/versions/'+versionId);
 const fonts=layout.layers.filter(layer=>layer.type==='text').map(layer=>({
  instanceId:layer.id,fontFamily:layer.style.fontFamily,available:true
 }));
 const {id:confirmationId}=await f.ok(route+'/adaptation/confirm',{versionId,reviewDigest,previews,fonts});
 return {itemId:f.pageId,versionId,reviewDigest,confirmationId};
}

test('就绪界面生成选页联调包后仍可独立正式交付，取消保留原定稿',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 await f.ok(f.route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const restoration=f.projectPath+'/pages/'+f.pageId+'/restoration',delivery=f.projectPath+'/delivery';
 const scope=await confirmRestoration(f,restoration,node.versionId);
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 const $=editor.$,receipts=async()=> (await f.ok(delivery+'/receipts?pageId='+f.pageId)).receipts;
 await editor.waitFor(()=>!$('#canvas-project-delivery-actions').hidden);
 await editor.click('#canvas-project-delivery-action');
 const mode=$('#project-delivery-mode'),directory=$('#project-delivery-directory');
 directory.value=f.root;directory.oninput();
 mode.value='preview';mode.onchange();
 await editor.click('#project-delivery-submit');
 assert.match($('#project-delivery-status').textContent,/联调包已生成/);
 const [preview]=await receipts();
 assert.equal(preview.formal,false);
 assert.deepEqual(preview.pages,[scope]);
 mode.value='partial';mode.onchange();
 await editor.click('#project-delivery-submit');
 assert.match($('#project-delivery-status').textContent,/正式双包已生成/);
 const shipped=await receipts();
 assert.equal(shipped.length,2);
 const formal=shipped.find(record=>record.formal);
 assert.deepEqual(formal.pages,[scope]);
 assert.notEqual(formal.directory,preview.directory);
 await editor.click('#project-delivery-close');
 await editor.click('#canvas-project-delivery-action');
 await editor.click('#project-delivery-close');
 assert.deepEqual(await receipts(),shipped);
});

test('普通保存及另存保留历次交付，恢复副本可查看两版原确认和回执',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 const restoration=f.projectPath+'/pages/'+f.pageId+'/restoration',delivery=f.projectPath+'/delivery';
 const directory=join(f.root,'交付版次');await mkdir(directory);
 async function ship(versionId,tone){
  const scope=await confirmRestoration(f,restoration,versionId,tone),{planDigest}=await f.ok(delivery);
  return f.ok(delivery,{directory,planDigest,formalOnly:true,selected:[scope]});
 }
 await editor.click('#image-version-node-'+node.id);
 await editor.click('#image-version-adopt');
 const original=await ship(node.versionId);
 async function editText(text,button){
  await editor.click('#image-version-open-layered-node');
  const field=editor.$('#node-layer-text');
  field.value=text;field.oninput();
  await editor.click(button);
 }
 await editText('分支版签到','#node-layer-branch');
 assert.equal(editor.$('#node-layer-editor').open,false);
 let graph=await f.ok(f.route);
 const fork=graph.nodes.find(item=>item.parent?.nodeId===node.id);
 assert.equal(editor.$('#image-version-node-'+fork.id).getAttribute('aria-pressed'),'true');
 assert.equal(graph.adoptedVersionId,node.versionId);
 await editor.click('#image-version-node-'+node.id);
 await editText('新版签到奖励','#node-layer-save');
 await editor.click('#node-layer-return');
 graph=await f.ok(f.route);
 const newest=graph.nodes.find(item=>item.id===node.id);
 assert.notEqual(newest.versionId,node.versionId);
 const card=editor.$('#image-version-node-'+node.id);
 assert.match(card.querySelector('.image-version-node-status').textContent,/已采用较早保存版/);
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-restoration');
 const versions=editor.$('#canvas-version-list-items').querySelectorAll('button');
 assert.equal(versions.length,3,'已采用版、当前保存版及分支均可选取');
 assert.match(versions.find(button=>button.getAttribute('aria-current')==='true').textContent,/已采用较早保存版/);
 await editor.click('#canvas-version-pick-'+fork.versionId);
 await editor.click('#canvas-version-locate-node');
 assert.equal(editor.$('#image-version-node-'+fork.id).getAttribute('aria-pressed'),'true');
 assert.equal((await f.ok(delivery)).pages[0].versionId,node.versionId);
 assert.equal((await f.ok(delivery)).pages[0].confirmationId,original.pages[0].confirmationId);
 await editor.click('#image-version-node-'+node.id);
 await editor.click('#image-version-adopt');
 const updated=await ship(newest.versionId,33);
 assert.notEqual(updated.deliveryId,original.deliveryId);
 assert.equal(updated.pages[0].versionId,newest.versionId);
 assert.equal((await f.ok(restoration+'/versions/'+node.versionId)).layout.layers.at(-1).content,'每日签到');
 assert.equal((await f.ok(restoration+'/versions/'+newest.versionId)).layout.layers.at(-1).content,'新版签到奖励');
 await editor.click('#image-version-node-'+fork.id);
 await editor.advanceTimers(1500);
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-delivery');
 await editor.waitFor(()=>!editor.$('#canvas-delivery-receipts').hidden);
 await editor.click('#canvas-delivery-receipts');
 const results=editor.$('#project-delivery-result').children;
 assert.equal(results.length,2);
 const oldArticle=results.find(item=>item.children[0].textContent.includes(original.deliveryId));
 for(const button of oldArticle.querySelector('.delivery-package-actions').children.slice(0,2))await button.onclick();
 assert.deepEqual(f.opened,[original.art.directory,original.program.directory]);
 await editor.click('#project-delivery-close');
 assert.equal(editor.document.activeElement.id,'canvas-delivery-receipts');
 const originalEntry='#canvas-version-pick-'+original.deliveryId;
 assert.ok(editor.$(originalEntry),'可按正式交付记录选择旧定稿');
 await editor.click(originalEntry);
 assert.match(editor.$('#canvas-version-image').querySelector('img').src,new RegExp(original.pages[0].confirmationId));
 await editor.click('#canvas-delivery-receipts');
 const selectedReceipts=editor.$('#project-delivery-result').children;
 assert.equal(selectedReceipts.length,1);
 assert.match(selectedReceipts[0].children[0].textContent,new RegExp(original.deliveryId));
 await editor.click('#project-delivery-close');
 assert.equal(editor.$(originalEntry).getAttribute('aria-current'),'true');
 await editor.click('#canvas-version-locate-node');
 assert.equal(editor.$('#image-version-node-'+node.id).getAttribute('aria-pressed'),'true');
 const old=await f.ok(delivery+'/receipts/'+original.deliveryId);
 assert.deepEqual(old.pages,original.pages);
 for(const key of ['art','program'])assert.equal(old[key].sha256,original[key].sha256);

 const approved=[];
 for(const [shipment,tone] of [[original,91],[updated,33]]){
  const [scope]=shipment.pages;
  const suffix='/versions/'+scope.versionId+'/adaptation?confirmationId='+scope.confirmationId;
  const confirmation=await f.ok(restoration+suffix);
  assert.equal(confirmation.previews.length,3);
  approved.push({shipment,tone,suffix,confirmation});
 }
 const archive=await f.ok(f.projectPath+'/backup',{});
 const {project:copy}=await f.ok('/api/project-import',{archive},201);
 assert.notEqual(copy.id,f.projectId);
 await rename(join(f.root,'projects',f.projectId),join(f.root,'原工程离线'));
 await rename(directory,join(f.root,'外部交付目录离线'));
 const rebind=url=>url.replace(f.projectId,copy.id);
 const copiedGraph=await f.ok(rebind(f.route));
 assert.equal(copiedGraph.adoptedNodeId,node.id);
 assert.equal(copiedGraph.adoptedVersionId,newest.versionId);
 for(const {shipment,tone,suffix,confirmation} of approved){
  const archived=await f.ok(rebind(delivery)+'/receipts/'+shipment.deliveryId);
  assert.equal(archived.availability,'archived');
  assert.equal(archived.sourceProjectId,f.projectId);
  assert.equal(archived.projectId,copy.id);
  assert.deepEqual(archived.pages,shipment.pages);
  assert.equal(archived.directory,shipment.directory);
  assert.equal(archived.art.sha256,shipment.art.sha256);
  assert.equal(archived.program.sha256,shipment.program.sha256);
  const restored=await f.ok(rebind(restoration)+suffix);
  const previews=confirmation.previews.map(image=>({...image,url:rebind(image.url)}));
  assert.deepEqual(restored,{...confirmation,previews});
  for(const {url,width,height} of previews)
   assert.deepEqual(await f.ok(url),solidPng(width,height,tone));
 }
 const copiedPlan=await f.ok(rebind(delivery));
 assert.equal(copiedPlan.pages[0].confirmationId,updated.pages[0].confirmationId);
 assert.equal(copiedPlan.pages[0].status,'confirmed');

 const copiedRestoration=rebind(restoration),versionId=newest.versionId;
 const {configurationDigest}=await f.ok(copiedRestoration+'/versions/'+versionId+'/adaptation');
 const revised=await f.ok(copiedRestoration+'/adaptation/rules',{versionId,configurationDigest,scope:'page',
  patch:{safeAreas:{'typical-1':{top:1,right:0,bottom:0,left:0}}}});
 assert.equal(revised.confirmationId,null);
 const {issues}=await f.ok(rebind(f.projectPath)+'/recovery-status');
 assert.deepEqual(issues.filter(issue=>issue.path?.endsWith('/adaptation.json')),[]);
 const duplicateArchive=await f.ok(rebind(f.projectPath)+'/backup',{});
 const {project:duplicate}=await f.ok('/api/project-import',{archive:duplicateArchive},201);
 const duplicateRestoration=restoration.replace(f.projectId,duplicate.id);
 for(const {suffix,confirmation} of approved){
  const restored=await f.ok(duplicateRestoration+suffix);
  assert.equal(restored.id,confirmation.id);
  assert.deepEqual(restored.previews.map(({sha256})=>sha256),confirmation.previews.map(({sha256})=>sha256));
 }
});
