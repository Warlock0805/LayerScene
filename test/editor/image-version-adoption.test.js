import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,rename,rm} from 'node:fs/promises';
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

test('浏览第二张原图后明确采用旧原图，组件观察仍呈现这次确认的源图与清单',async t=>{
 const f=await fixture(t);
 await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'新原图.png',role:'structure',
  canvasAction:'append',png:solidPng(96,72,50).toString('base64')});
 const {currentOriginalId:newId}=await f.ok(f.route);
 assert.notEqual(newId,f.source.id);
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 await editor.click('#image-version-node-'+f.source.id);
 assert.equal((await f.ok(f.route)).adoptedNodeId,null);
 assert.equal(editor.$('#image-version-adopt').textContent,'采用这版');
 await editor.click('#image-version-adopt');
 const graph=await f.ok(f.route);
 assert.equal(graph.adoptedNodeId,f.source.id);
 assert.equal(graph.adoptedVersionId,f.source.versionId);
 await editor.click('#image-version-node-'+newId);
 assert.match(editor.$('#image-version-adoption-summary').textContent,/已采用.*签到/);
 await editor.click('#image-version-adopted-components');
 assert.deepEqual(await f.ok(editor.$('#canvas-observation-image').getAttribute('src')),f.sourceBytes);
 assert.deepEqual(await f.ok(editor.$('#canvas-observation-download').href),Buffer.from(adoptionFixtureList));
 await editor.click('#canvas-observation-close');
 assert.equal(editor.$('#image-version-node-'+newId).getAttribute('aria-pressed'),'true');
 assert.equal(editor.document.activeElement.id,'image-version-adopted-components');
});


test('采用分层保存版后用同一版完成三画幅确认，并消费正式美术包和程序包',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const {assets:[savedAsset]}=await f.ok(node.preview.layoutUrl);
 const pixels=await f.ok(savedAsset.url);
 assert.deepEqual([savedAsset.width,savedAsset.height],[30,22]);
 const editor=await openEditorPage({origin:f.url.href});t.after(()=>editor.dispose());
 await editor.click('#image-version-node-'+node.id);
 await editor.click('#image-version-adopt');
 assert.match(editor.$('#image-version-adoption-summary').textContent,new RegExp(node.versionId.slice(0,8)));
 assert.deepEqual(await f.ok(editor.$('#image-version-adopted-list').href),Buffer.from(adoptionFixtureList));
 await editor.click('#image-version-adaptation');
 assert.equal(editor.$('#project-adaptation').hidden,false);
 assert.equal(editor.$('#project-restoration-version').value,node.versionId);
 await editor.click('#project-adaptation-back');
 assert.equal(editor.document.activeElement.id,'image-version-adaptation');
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
 await editor.click('#image-version-delivery');
 assert.equal(editor.$('#project-delivery').open,true);
 assert.match(editor.$('#project-delivery-pages').children[0].children[0].children[1].textContent,
  new RegExp(node.versionId));
 const location=editor.$('#project-delivery-directory');
 location.value=directory;location.oninput();
 assert.equal(editor.$('#project-delivery-submit').disabled,false);
 await editor.click('#project-delivery-submit');
 assert.match(editor.$('#project-delivery-status').textContent,/正式双包已生成/);
 await editor.click('#project-delivery-close');
 assert.equal(editor.document.activeElement.id,'image-version-delivery');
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
 await editor.click('#image-version-delivery-receipts');
 const results=editor.$('#project-delivery-result').children;
 assert.equal(results.length,2);
 const oldArticle=results.find(item=>item.children[0].textContent.includes(original.deliveryId));
 for(const button of oldArticle.querySelector('.delivery-package-actions').children.slice(0,2))await button.onclick();
 assert.deepEqual(f.opened,[original.art.directory,original.program.directory]);
 await editor.click('#project-delivery-close');
 assert.equal(editor.document.activeElement.id,'image-version-delivery-receipts');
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
