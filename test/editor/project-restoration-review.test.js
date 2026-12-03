import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-project-restoration-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,input){
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});
  const value=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 }
 async function ok(path,input){
  const {status,value}=await call(path,input);
  assert.ok(status>=200&&status<300,JSON.stringify({path,status,value}));return value;
 }
 const original=solidPng(160,90),filePath=join(root,'官职.png');
 await writeFile(filePath,original);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath}],workingDirectory:root});
 const [item]=batch.items,batchBase=`/api/batch-workbench/${batch.id}/layout`;
 const source=await ok('/api/projects',{name:'历史装配',width:1280,height:720});
 const sourceBase='/api/projects/'+source.id,sourcePageId=source.pages[0].id;
 const oldPng=solidPng(16,12);
 let assembled=await ok(sourceBase+'/import',{name:'返回.png',pageId:sourcePageId,png:oldPng.toString('base64')});
 await ok(sourceBase+'/transform',{pageId:sourcePageId,instanceId:assembled.pages[0].instances[0].id,
  changes:{x:25,y:15,width:57,height:51}});
 for(const [name,content,role,x] of [['官职标题','官职','ordinary',480],['官阶数值','100','value',620]]){
  assembled=await ok(sourceBase+'/text',{pageId:sourcePageId,name,content,role});
  await ok(sourceBase+'/transform',{pageId:sourcePageId,instanceId:assembled.pages[0].instances.at(-1).id,
   changes:{x,y:275,width:120,height:40}});
 }
 await ok(sourceBase+'/save',{});
 const {sha256}=await ok(batchBase+'/project-pages',{projectId:source.id});
 const attached=await ok(batchBase+'/attach',{itemId:item.id,sourceProjectId:source.id,sourcePageId,sha256});
 const legacyId=attached.pages[0].currentVersionId;
 const originalProject=await ok('/api/projects',{name:'原工程',width:1280,height:720});
 const base='/api/projects/'+originalProject.id,pageId=originalProject.pages[0].id;
 await ok(base+'/import',{name:'官职.png',pageId,png:original.toString('base64')});
 await ok(base+'/save',{});
 const association=await ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:association.previewDigest,selections:[{itemId:item.id,pageId}]});
 const before=await ok(base+'/open',{});
 const project=await ok(base+'/batch-attachments/select-layout',{pageId,batchId:batch.id,itemId:item.id,versionId:legacyId,revision:before.revision});
 const route=`${base}/pages/${pageId}/restoration`;
 return {origin,call,ok,base,route,pageId,project,legacyId,batchBase,item,oldPng};
}

test('原工程保存图片位置和两种独立文字后仍可比较和打开原还原稿',async t=>{
 const {ok,base,route,pageId,project}=await fixture(t);
 const [image,title,value]=project.pages[0].instances;
 await ok(base+'/transform',{pageId,instanceId:image.id,changes:{x:42,y:26,width:61}});
 await ok(base+'/text/'+title.id,{pageId,content:'新的官职'});
 await ok(base+'/text/'+value.id,{pageId,content:'275'});
 await ok(base+'/save',{});
 const reopened=await ok(base+'/open',{});
 const published=await ok(route);
 assert.equal(published.versions.length,2);
 const prior=published.versions.find(version=>version.id!==published.currentVersionId);
 const old=await ok(route+'/versions/'+prior.id);
 assert.deepEqual(old.layout.layers.map(({x,content,role})=>[x,content,role]),
  [[25,undefined,undefined],[480,'官职','ordinary'],[620,'100','value']]);
 const current=await ok(route+'/versions/'+published.currentVersionId);
 assert.deepEqual(current.layout.layers.map(({x,content,role})=>[x,content,role]),
  [[42,undefined,undefined],[480,'新的官职','ordinary'],[620,'275','value']]);
 const adopted=await ok(route+'/select',{versionId:prior.id,revision:reopened.revision});
 assert.equal(adopted.project.pages[0].instances[2].content,'100');
 const again=await ok(route+'/select',{versionId:published.currentVersionId,revision:adopted.project.revision});
 assert.equal(again.project.pages[0].instances[2].content,'275');
});

test('回接外部 PNG 前显示透明边界与尺寸，采用新版本保留位置和独立文字',async t=>{
 const {call,ok,base,route,pageId,project,oldPng}=await fixture(t);
 const [image,title,value]=project.pages[0].instances;
 const expanded=await ok(base+'/pages',{operationId:randomUUID(),name:'官职已领取',width:1280,height:720});
 const otherPageId=expanded.pages[1].id;
 const shared=await ok(base+'/place-imported-version',{operationId:randomUUID(),pageId:otherPageId,
  componentId:image.componentId,versionId:image.versionId});
 const otherInstanceId=shared.pages[1].instances[0].id;
 const state=await ok(route),versionId=state.currentVersionId;
 const replacement=solidPng(23,19);
 const candidate=await ok(route+'/art-revisions',{versionId,instanceId:image.id,fileName:'新版返回.png',png:replacement.toString('base64')});
 assert.deepEqual(candidate.references.map(item=>[item.pageId,item.instanceId,item.x,item.y]),
  [[pageId,image.id,25,15],[otherPageId,otherInstanceId,0,0]]);
 const [comparison]=candidate.comparisons;
 assert.deepEqual(comparison.before,{width:16,height:12,alphaBounds:[0,0,16,12]});
 assert.deepEqual(comparison.after,{width:23,height:19,alphaBounds:[0,0,23,19]});
 assert.deepEqual(await ok(candidate.imageUrl),replacement);
 assert.deepEqual(await ok(comparison.imageUrl),oldPng);
 const selected=[{pageId,instanceId:image.id}],adopt=route+'/art-revisions/'+candidate.id+'/adopt';
 const changed=await ok(adopt,{selected});
 const update=await ok(base+'/open',{});
 const [after,...texts]=update.pages[0].instances;
 assert.deepEqual(texts,[title,value]);
 assert.deepEqual([after.x,after.y,after.width,after.height],[25,15,57,51]);
 assert.notEqual(after.versionId,image.versionId);
 assert.deepEqual(await ok(base+'/assets/'+after.versionId),replacement);
 assert.equal(update.pages[1].instances[0].versionId,image.versionId);
 assert.deepEqual((await ok(adopt,{selected})).adoption,changed.adoption);
 assert.equal((await call(adopt,{selected:[{pageId,instanceId:title.id}]})).status,409);
});

test('同一布局映射允许从原页认领旧确认，后续编辑继续保留历史合成',async t=>{
 const {ok,route,legacyId,batchBase,item,base,pageId,project}=await fixture(t);
 const legacyPath=batchBase+'/'+item.id+'/versions/'+legacyId+'/adaptation';
 const old=await ok(legacyPath),previews=[];
 for(const viewport of old.viewports)previews.push(await ok(batchBase+'/adaptation/preview',{
  itemId:item.id,versionId:legacyId,reviewDigest:old.reviewDigest,viewportId:viewport.id,
  png:solidPng(viewport.width,viewport.height).toString('base64')}));
 const legacy=await ok(batchBase+'/adaptation/confirm',{selected:[{itemId:item.id,versionId:legacyId,reviewDigest:old.reviewDigest,previews}]});
 const receiptId=legacy.pages[0].adaptation.confirmationId;
 const {currentVersionId:versionId}=await ok(route),path=route+'/versions/'+versionId+'/adaptation';
 const draft=await ok(path);
 assert.equal(draft.legacyConfirmation.id,receiptId);
 assert.equal(draft.canClaimLegacy,true);
 const confirmation=await ok(route+'/adaptation/confirm',{versionId,reviewDigest:draft.reviewDigest,legacyConfirmationId:receiptId});
 assert.equal(confirmation.legacyConfirmation.id,receiptId);
 assert.deepEqual(confirmation.previews.map(({sha256})=>sha256),previews.map(({sha256})=>sha256));
 const change=await ok(base+'/transform',{pageId,instanceId:project.pages[0].instances[0].id,changes:{x:41}});
 await ok(base+'/save',{expectedRevision:change.revision});
 const saved=await ok(route),revised=await ok(route+'/versions/'+saved.currentVersionId+'/adaptation');
 assert.equal(revised.canClaimLegacy,false);
 assert.equal(revised.legacyConfirmation.id,receiptId);
 assert.deepEqual(await ok(path+'?confirmationId='+confirmation.id),confirmation);
});

test('采用还原稿的工程原页直接显示画幅切换、外部改件和返回画布',async t=>{
 const {origin,pageId,project}=await fixture(t),address=new URL(origin);
 address.search=new URLSearchParams({canvas:randomUUID(),projectId:project.id,pageId});
 const page=await openEditorPage({origin:address.href,projectId:project.id,previewPng:solidPng(8,8).toString('base64')});
 t.after(()=>page.dispose());
 await page.click('#project-adaptation-button');
 assert.equal(page.$('#project-adaptation-open').hidden,true);
 assert.equal(page.$('#project-restoration-confirm').disabled,false);
 assert.equal(page.$('#batch-art-revision').querySelector('summary').textContent,'导入外部 PNG');
 for(const [viewportId,width,height] of [['design',1280,720],['typical-1',1280,800],['typical-2',1560,720]]){
  await page.click('#adaptation-viewport-'+viewportId);
  assert.match(page.$('#adaptation-current-image').alt,new RegExp(width+' × '+height));
 }
 await page.click('#project-adaptation-back');
 assert.equal(page.$('#project-adaptation').hidden,true);
 assert.equal(page.document.querySelectorAll('.instance').length,3);
});

test('三画幅实际合成凭据绑定保存版次和安全区，编辑后旧确认仍可打开',async t=>{
 const {call,ok,base,route,pageId,project}=await fixture(t);
 const {currentVersionId:versionId}=await ok(route),path=route+'/versions/'+versionId+'/adaptation';
 const draft=await ok(path);
 assert.deepEqual(draft.viewports.map(({width,height})=>[width,height]),[[1280,720],[1280,800],[1560,720]]);
 const inset=await ok(route+'/adaptation/rules',{versionId,scope:'page',configurationDigest:draft.configurationDigest,
  patch:{safeAreas:{'typical-2':{left:32,top:20,right:16,bottom:0}}}});
 assert.notEqual(inset.reviewDigest,draft.reviewDigest);
 const back=project.pages[0].instances[0];
 assert.deepEqual(inset.viewports[2].layers.find(layer=>layer.instanceId===back.id).bounds,{x:57,y:35,width:57,height:51});
 const payload={versionId,reviewDigest:inset.reviewDigest,previews:[]};
 assert.equal((await call(route+'/adaptation/confirm',payload)).status,400);
 for(const {id,width,height} of inset.viewports){
  const bytes=solidPng(width,height);
  const proof=await ok(route+'/adaptation/preview',{versionId,reviewDigest:inset.reviewDigest,viewportId:id,png:bytes.toString('base64')});
  assert.equal(proof.sha256,createHash('sha256').update(bytes).digest('hex'));
  payload.previews.push(proof);
 }
 const confirmation=await ok(route+'/adaptation/confirm',payload);
 assert.equal(confirmation.versionId,versionId);
 assert.equal(confirmation.reviewDigest,inset.reviewDigest);
 assert.equal((await ok(route+'/adaptation/confirm',payload)).id,confirmation.id);
 for(const {url,width,height} of confirmation.previews)assert.deepEqual(await ok(url),solidPng(width,height));
 await ok(base+'/transform',{pageId,instanceId:back.id,changes:{x:40,y:20}});
 const unsaved=await ok(route);
 assert.equal(unsaved.needsSave,true);
 assert.equal(unsaved.adaptation.status,'needs-review');
 await ok(base+'/save',{});
 const changed=await ok(route);
 assert.notEqual(changed.currentVersionId,versionId);
 assert.equal(changed.adaptation.status,'needs-review');
 assert.deepEqual(changed.impacts.map(value=>value.stage),['restoration','adaptation','delivery']);
 assert.deepEqual(await ok(path+'?confirmationId='+confirmation.id),confirmation);
 assert.equal((await call(route+'/adaptation/confirm',payload)).status,409);
});
