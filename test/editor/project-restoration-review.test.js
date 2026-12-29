import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function fixture(t,{legacyVisual=false,grouped=false,groupLocked=false,listEvidence,noTexts=false,anchorPair=false}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-project-restoration-')));
 const opened=[];
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),openDirectory:async directory=>{opened.push(directory);}}));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,input){
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});
  const value=response.headers.get('content-type')?.includes('application/json')?await response.json():Buffer.from(await response.arrayBuffer());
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
 let legacyEntry;
 if(legacyVisual){
  const adoptedFile=join(root,'历史定稿.png'),resume=batchBase.replace('/layout','/resume');
  await writeFile(adoptedFile,solidPng(166,92,17));
  ({entries:[legacyEntry]}=await ok(resume,{action:'register',kind:'visual',itemId:item.id,filePath:adoptedFile}));
  await ok(resume,{itemId:item.id,action:'confirm',entryId:legacyEntry.id,sha256:legacyEntry.artifact.sha256,
   sourceSha256:legacyEntry.original.sha256,evidence:'已核对历史工作台采用的定稿'});
 }
 const source=await ok('/api/projects',{name:'历史装配',width:1280,height:720});
 const sourceBase='/api/projects/'+source.id,sourcePageId=source.pages[0].id;
 const oldPng=solidPng(16,12);
 let assembled=await ok(sourceBase+'/import',{name:anchorPair?'顶部按钮.png':'返回.png',pageId:sourcePageId,png:oldPng.toString('base64')});
 await ok(sourceBase+'/transform',{pageId:sourcePageId,instanceId:assembled.pages[0].instances[0].id,
  changes:anchorPair?{x:400,y:10,width:40,height:30}:{x:25,y:15,width:57,height:51}});
 if(anchorPair){
  const overlay=await ok(sourceBase+'/import',{name:'图标.png',pageId:sourcePageId,png:solidPng(12,12,61).toString('base64')});
  await ok(sourceBase+'/transform',{pageId:sourcePageId,instanceId:overlay.pages[0].instances.at(-1).id,
   changes:{x:410,y:15,width:12,height:12}});
 }
 for(const [name,content,role,x] of noTexts?[]:[['官职标题','官职','ordinary',480],['官阶数值','100','value',620]]){
  assembled=await ok(sourceBase+'/text',{pageId:sourcePageId,name,content,role});
  await ok(sourceBase+'/transform',{pageId:sourcePageId,instanceId:assembled.pages[0].instances.at(-1).id,
   changes:{x,y:275,width:120,height:40}});
 }
 if(grouped){
  const ids=assembled.pages[0].instances.slice(0,2).map(layer=>layer.id);
  const result=await ok(sourceBase+'/layers',{pageId:sourcePageId,action:'group',ids});
  if(groupLocked)await ok(sourceBase+'/layers',{pageId:sourcePageId,action:'lock',ids:[result.pages[0].groups[0].id],locked:true});
 }
 await ok(sourceBase+'/save',{});
 const {sha256}=await ok(batchBase+'/project-pages',{projectId:source.id});
 const attached=await ok(batchBase+'/attach',{itemId:item.id,sourceProjectId:source.id,sourcePageId,sha256});
 const legacyId=attached.pages[0].currentVersionId;
 if(listEvidence){
  const workbench=JSON.parse(await readFile(batch.recordPath,'utf8'));
  Object.assign(workbench.pageRestorations[0].versions.find(version=>version.id===legacyId),await listEvidence(root));
  await writeFile(batch.recordPath,JSON.stringify(workbench));
 }
 const originalProject=await ok('/api/projects',{name:'原工程',width:1280,height:720});
 const base='/api/projects/'+originalProject.id,pageId=originalProject.pages[0].id;
 await ok(base+'/import',{name:'官职.png',pageId,png:original.toString('base64')});
 if(legacyVisual)await ok(base+'/references',{pageId,role:'structure',canvasAction:'replace',name:'官职原图.png',png:original.toString('base64')});
 await ok(base+'/save',{});
 const association=await ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:association.previewDigest,selections:[{itemId:item.id,pageId}]});
 const before=await ok(base+'/open',{});
 const project=await ok(base+'/batch-attachments/select-layout',{pageId,batchId:batch.id,itemId:item.id,versionId:legacyId,revision:before.revision});
 const route=`${base}/pages/${pageId}/restoration`;
 async function adoptLegacyVisual(){
  const screen=base+'/screen-review',{pages:[page]}=await ok(screen+'?batchId='+batch.id);
  const candidate=page.candidates.find(candidate=>candidate.entryId===legacyEntry.id);
  const review={batchId:batch.id,scope:{kind:'page',pageId},choices:[{pageId,candidateId:candidate.id}]};
  const {digest}=await ok(screen,{...review,action:'preview'});
  return (await ok(screen,{...review,action:'adopt',operationId:randomUUID(),digest})).pages[0];
 }
 return {root,origin,call,ok,base,route,pageId,project,legacyId,batchBase,batch,item,oldPng,legacyEntry,adoptLegacyVisual,opened};
}

test('分层节点整组移动并在只剩一个组员时解除编组，服务拒绝打散组的保存与另存',async t=>{
 const {origin,ok,call,base,pageId,legacyId}=await fixture(t,{grouped:true});
 const graph=base+'/pages/'+pageId+'/image-version-canvas';
 const version=graph+'/nodes/'+legacyId+'/versions/'+legacyId;
 const {layout}=await ok(version+'/layers');
 const [image,title,value]=layout.layers;
 assert.equal(layout.groups.length,1);
 const invalid={operationId:randomUUID(),layers:[image,value,title]};
 for(const action of ['save','branch']){
  const rejected=await call(version+'/'+action,invalid);
  assert.equal(rejected.status,400);
  assert.match(rejected.value.error,/分组/);
 }
 const url=new URL(origin);url.search=new URLSearchParams({projectId:base.split('/').at(-1),pageId,nodeId:legacyId,view:'layers'});
 const editor=await openEditorPage({origin:url.href,previewPng:solidPng(1280,720).toString('base64')});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#node-layer-select-'+title.id),'打开回接分层稿');
 await editor.click('#node-layer-select-'+title.id);
 await editor.click('#node-layer-up');
 await editor.click('#node-layer-save');
 const latest=(await ok(graph)).nodes.find(node=>node.id===legacyId);
 const {layout:moved}=await ok(latest.preview.layoutUrl);
 assert.deepEqual(moved.layers.map(layer=>layer.id),[value.id,image.id,title.id]);
 const [group]=layout.groups;
 assert.deepEqual(moved.groups,[{...group,visible:true,locked:false}]);
 assert.deepEqual(moved.layers.map(layer=>layer.groupId),[undefined,group.id,group.id]);
 await editor.click('#node-layer-remove');
 await editor.click('#node-layer-branch');
 const branch=(await ok(graph)).nodes.find(node=>node.parent?.nodeId===legacyId);
 const {layout:remaining}=await ok(branch.preview.layoutUrl);
 assert.deepEqual(remaining.groups,[]);
 assert.deepEqual(remaining.layers.map(layer=>[layer.id,layer.groupId]),[[value.id,undefined],[image.id,undefined]]);
});

test('分层节点的锁定组阻止组员移动、删除和文案修改',async t=>{
 const {origin,ok,call,base,pageId,legacyId}=await fixture(t,{grouped:true,groupLocked:true});
 const version=base+'/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/'+legacyId;
 const {layout}=await ok(version+'/layers');
 const [image,title,value]=layout.layers;
 for(const layers of [[image,value],[image,{...title,content:'修改锁定文字'},value]]){
  const rejected=await call(version+'/save',{operationId:randomUUID(),layers});
  assert.equal(rejected.status,400);
  assert.match(rejected.value.error,/锁定/);
 }
 const url=new URL(origin);url.search=new URLSearchParams({projectId:base.split('/').at(-1),pageId,nodeId:legacyId,view:'layers'});
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#node-layer-select-'+title.id),'打开锁定组');
 await editor.click('#node-layer-select-'+title.id);
 for(const id of ['up','down','remove','text','x'])assert.equal(editor.$('#node-layer-'+id).disabled,true,id);
});

test('备份包含未打开的回接整图和分层稿，原批次离线后副本仍能预览和编辑',async t=>{
 const f=await fixture(t,{legacyVisual:true});
 const {root,ok,call,base,pageId,project,legacyId,oldPng,legacyEntry}=f;
 const path=base+'/pages/'+pageId+'/image-version-canvas';
 const {nodes}=await ok(path);
 const image=nodes.find(node=>node.id===legacyEntry.id),layers=nodes.find(node=>node.id===legacyId);
 assert.ok(image&&layers,'回接整图和分层稿分别登记在画布');
 const directory=join(root,'projects',project.id);
 async function inventory(){
  const entries=await readdir(directory,{recursive:true,withFileTypes:true});
  return Promise.all(entries.map(async entry=>[entry.parentPath,entry.name,entry.isFile()?createHash('sha256').update(await readFile(join(entry.parentPath,entry.name))).digest('hex'):null]));
 }
 const before=await inventory();
 const archive=await ok(base+'/backup',{});
 assert.deepEqual(await inventory(),before,'打包不在源工程写入还原稿缓存或素材');
 const {project:copy}=await ok('/api/project-import',{archive});
 await rename(join(root,'projects','.batch-workbench'),join(root,'原批次离线'));
 assert.equal((await call(f.batchBase+'/'+f.item.id+'/versions/'+legacyId)).status,404);

 const copyBase='/api/projects/'+copy.id+'/pages/'+pageId;
 const graph=await ok(copyBase+'/image-version-canvas');
 const copiedImage=graph.nodes.find(node=>node.id===image.id),copiedLayers=graph.nodes.find(node=>node.id===layers.id);
 const bytes=solidPng(166,92,17);
 assert.deepEqual(await ok(copiedImage.preview.url),bytes);
 const imagePreview=await ok(copyBase+'/image-edits/preview?'+new URLSearchParams({
  nodeId:copiedImage.id,versionId:copiedImage.versionId,
 }));
 assert.deepEqual(await ok(imagePreview.url),bytes);
 const {layout,assets}=await ok(copiedLayers.preview.layoutUrl);
 assert.deepEqual(layout.layers.map(layer=>layer.content??layer.x),[25,'官职','100']);
 assert.deepEqual(await ok(assets[0].url),oldPng);
 assert.equal(layout.projectId,copy.id);
 assert.equal((await ok(base)).revision,project.revision);
});


test('旧回接稿及其后续分层编辑在恢复副本中可采用并读取同一原始证据',async t=>{
 const {root,ok,call,base,pageId,project,legacyId,batchBase,batch,item,legacyEntry}=await fixture(t,{legacyVisual:true});
 const list=Buffer.from('| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n'+
  '| --- | --- | --- | --- | --- |\n| C01 | 底板 | 保留原图轮廓 | 透明PNG | panel |\n');
 const sha256=createHash('sha256').update(list).digest('hex');
 const listPath=join(root,'原还原稿(组件列表).md');
 await writeFile(listPath,list);
 const record=JSON.parse(await readFile(batch.recordPath,'utf8'));
 const saved=record.pageRestorations[0].versions.find(version=>version.id===legacyId);
 Object.assign(saved,{list:{path:listPath,sha256},listEntryId:randomUUID(),listVersion:1});
 await writeFile(batch.recordPath,JSON.stringify(record));

 const originalVersion=batchBase+'/'+item.id+'/versions/'+legacyId;
 const {layout,assets}=await ok(originalVersion);
 const cache=join(root,'projects',project.id,'image-version-canvas');
 const directory=join(cache,pageId,legacyId,legacyId);
 await Promise.all([mkdir(join(cache,'assets'),{recursive:true}),mkdir(directory,{recursive:true})]);
 for(const asset of assets)await writeFile(join(cache,'assets',asset.sha256+'.png'),await ok(asset.url));
 const oldSnapshot={layout,assets:assets.map(({url,...asset})=>asset),
  restoration:{batchId:batch.id,itemId:item.id,versionId:legacyId}};
 await writeFile(join(directory,'layout.json'),JSON.stringify(oldSnapshot));
 const oldLayers=base+'/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/'+legacyId+'/layers';
 const opened=await ok(oldLayers);
 assert.equal(opened.layout.layers.at(-1).content,'100');
 const {node:branch}=await ok(oldLayers.replace('/layers','/branch'),{operationId:randomUUID(),
  layers:opened.layout.layers.map(layer=>layer.content==='100'?{...layer,content:'120'}:layer)});
 const editedRoute=oldLayers.replace(legacyId+'/versions/'+legacyId,branch.id+'/versions/'+branch.versionId);
 const {node:edited}=await ok(editedRoute.replace('/layers','/save'),{operationId:randomUUID(),
  layers:(await ok(editedRoute)).layout.layers.map(layer=>layer.content==='120'?{...layer,content:'150'}:layer)});

 const archive=await ok(base+'/backup',{});
 const {project:copy}=await ok('/api/project-import',{archive});
 await rename(join(root,'projects','.batch-workbench'),join(root,'原批次离线'));
 assert.equal((await call(originalVersion)).status,404);
 const route='/api/projects/'+copy.id+'/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/'+legacyId;
 const adoption=await ok(route+'/adopt',{});
 assert.equal(adoption.componentSource.sha256,legacyEntry.artifact.sha256);
 assert.equal(adoption.componentSource.listId,saved.listEntryId);
 assert.equal(adoption.attachedRestoration.source.versionId,legacyEntry.id);
 assert.deepEqual(await ok(route+'/component-list'),list);
 const branchRoute=route.replace(legacyId+'/versions/'+legacyId,edited.id+'/versions/'+edited.versionId);
 const updated=await ok(branchRoute+'/adopt',{});
 assert.equal(updated.versionId,edited.versionId);
 assert.equal(updated.componentSource.sha256,legacyEntry.artifact.sha256);
 assert.deepEqual(await ok(branchRoute+'/component-list'),list);
 assert.equal((await ok(branchRoute+'/layers')).layout.layers.at(-1).content,'150');
 assert.deepEqual(JSON.parse(await readFile(join(directory,'layout.json'),'utf8')),oldSnapshot);
});


test('已登记的回接布局仍可恢复，缺失的定稿和清单显示在备份与恢复面板',async t=>{
 const {root,origin,ok,base,pageId,batch,legacyId}=await fixture(t,{legacyVisual:true});
 const list=Buffer.from('原始清单');
 const route=base+'/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/'+legacyId;
 const prior=await ok(route+'/layers');
 const cache=join(root,'projects',base.split('/').at(-1),'image-version-canvas');
 const snapshot=join(cache,pageId,legacyId,legacyId);
 await mkdir(snapshot,{recursive:true});
 await writeFile(join(snapshot,'layout.json'),JSON.stringify({...prior,assets:prior.assets.map(({url,...asset})=>asset)}));
 await rename(join(cache,'evidence',prior.restoration.source.sha256+'.png'),
  join(cache,'evidence',prior.restoration.source.sha256+'.png.offline'));
 const record=JSON.parse(await readFile(batch.recordPath,'utf8'));
 const saved=record.pageRestorations[0].versions.find(version=>version.id===legacyId);
 saved.list={path:join(root,'待恢复(组件列表).md'),sha256:createHash('sha256').update(list).digest('hex')};
 saved.listEntryId=randomUUID();saved.listVersion=1;
 await writeFile(batch.recordPath,JSON.stringify(record));
 // Preserve source identity in the layout while making its registered source bytes unavailable.
 const paths=await readdir(root,{recursive:true,withFileTypes:true});
 for(const file of paths.filter(value=>value.isFile()&&value.name===saved.source.sha256+'.png'))
  await rename(join(file.parentPath,file.name),join(file.parentPath,file.name+'.offline'));
 const url=new URL(origin);url.search=new URLSearchParams({projectId:base.split('/').at(-1),pageId});
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 await editor.click('#backup-button');await editor.click('#portable-create');
 const archive=await ok(base+'/backup',{});
 const missing=archive.omitted.filter(value=>value.path.includes('/versions/'+legacyId));
 assert.deepEqual(missing.map(value=>value.path.split('/').at(-1)),['source','components.md']);
 assert.ok(missing.every(value=>value.reason.length>0));
 assert.match(editor.$('#portable-issues').children.map(row=>row.textContent).join('\n'),/components\.md/);
 const {project:copy,recovery}=await ok('/api/project-import',{archive});
 assert.deepEqual(recovery.issues.filter(value=>value.kind==='image-version-attachment').map(value=>value.path),missing.map(value=>value.path));
 const copyAddress=new URL(url);copyAddress.searchParams.set('projectId',copy.id);
 const reopened=await openEditorPage({origin:copyAddress.href});t.after(()=>reopened.dispose());
 await reopened.click('#backup-button');
 assert.match(reopened.$('#portable-issues').children.map(row=>row.textContent).join('\n'),/components\.md/);
 const {nodes}=await ok('/api/projects/'+copy.id+'/pages/'+pageId+'/image-version-canvas');
 const layout=await ok(nodes.find(node=>node.id===legacyId).preview.layoutUrl);
 assert.equal(layout.layout.layers.at(-1).content,'100');
 await writeFile(saved.list.path,list);
 const repaired=await ok(base+'/backup',{});
 assert.equal(repaired.omitted.some(value=>value.path.endsWith('/components.md')),false);
 assert.ok(!repaired.files.some(value=>value.path.endsWith('layout-assets/'+saved.list.sha256+'.md')));
 await assert.rejects(readFile(join(dirname(batch.recordPath),'layout-assets',saved.list.sha256+'.md')),{code:'ENOENT'});
 const imported=await ok('/api/project-import',{archive:repaired});
 await rename(saved.list.path,saved.list.path+'.offline');
 assert.deepEqual(await ok(route.replace(base,'/api/projects/'+imported.project.id)+'/component-list'),list);
});

test('原批次已不可读时备份记录待核对图版，仍可恢复工程',async t=>{
 const {root,origin,ok,call,base,pageId,legacyId,legacyEntry}=await fixture(t,{legacyVisual:true});
 await rename(join(root,'projects','.batch-workbench'),join(root,'原批次离线'));
 const url=new URL(origin);url.search=new URLSearchParams({projectId:base.split('/').at(-1),pageId});
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 await editor.click('#backup-button');
 await editor.click('#portable-create');
 const archive=await ok(base+'/backup',{});
 assert.match(editor.$('#portable-status').textContent,/2 项回接图版证据待核对/);
 assert.equal(editor.$('#portable-download').hidden,false);
 assert.equal(archive.omitted.filter(item=>item.path.includes('/versions/'+legacyId)).length,2);
 const {project:copy}=await ok('/api/project-import',{archive});
 const {nodes}=await ok('/api/projects/'+copy.id+'/pages/'+pageId+'/image-version-canvas');
 const image=nodes.find(node=>node.id===legacyEntry.id),layers=nodes.find(node=>node.id===legacyId);
 assert.ok(image&&layers);
 assert.equal((await call(image.preview.url)).status,404);
 assert.equal((await call(layers.preview.layoutUrl)).status,404);
});


test('从原工程选择待补页，失败后仍能按原范围一次生成美术稿和程序联调包',async t=>{
 const {root,ok,call,base,route,pageId}=await fixture(t);
 const directory=join(root,'交付'),deliveryRoute=base+'/delivery';
 await mkdir(directory);
 const extra=await ok(base+'/pages',{operationId:randomUUID(),name:'空白待做',width:1280,height:720});
 const excludedId=extra.pages[1].id;
 const plan=await ok(deliveryRoute);
 assert.deepEqual(plan.pages.map(({itemId,status})=>[itemId,status]),[[pageId,'preview'],[excludedId,'unavailable']]);
 const {versionId,reviewDigest}=plan.pages[0],review=await ok(route+'/versions/'+versionId+'/adaptation');
 const previews=[];
 for(const view of review.viewports)previews.push(await ok(route+'/adaptation/preview',{
  versionId,reviewDigest,viewportId:view.id,png:solidPng(view.width,view.height).toString('base64')}));
 const snapshot=await ok(route+'/versions/'+versionId);
 const fonts=snapshot.layout.layers.filter(layer=>layer.type==='text').map(layer=>({
  instanceId:layer.id,fontFamily:layer.style.fontFamily,available:true}));
 const input={directory,mode:'partial',planDigest:plan.planDigest,selected:[{itemId:pageId,versionId,reviewDigest,previews,fonts}]};
 assert.equal((await call(deliveryRoute,{...input,mode:'all'})).status,409);
 assert.equal((await call(deliveryRoute,{...input,selected:[{...input.selected[0],fonts:[]}]})).status,400);
 assert.deepEqual(await readdir(directory),[]);
 const [shipment,repeat]=await Promise.all([ok(deliveryRoute,input),ok(deliveryRoute,input)]);
 assert.deepEqual(repeat,shipment);
 assert.equal((await readdir(directory)).length,1);
 const {receipts:[receipt]}=await ok(deliveryRoute+'/receipts?pageId='+pageId);
 assert.equal(receipt.deliveryId,shipment.deliveryId);
 assert.equal(receipt.formal,false);
 assert.deepEqual(await ok(deliveryRoute+'/receipts?pageId='+excludedId),{receipts:[]});
 assert.equal((await call(deliveryRoute,{...input,formalOnly:true})).status,409);
 const [art,program]=await Promise.all([shipment.art.directory,shipment.program.directory].map(async path=>
  JSON.parse(await readFile(join(path,'manifest.json'),'utf8'))));
 assert.equal(art.mode,'draft');
 assert.equal(art.pages[0].versionId,versionId);
 assert.equal(program.mode,'partial');
 assert.equal(program.pages[0].directory,'pages/'+art.pages[0].directory);
 const artPage=JSON.parse(await readFile(join(shipment.art.directory,art.pages[0].manifest.path),'utf8'));
 const programPage=JSON.parse(await readFile(join(shipment.program.directory,program.pages[0].layout.path),'utf8'));
 assert.match(artPage.assets[0].path,/^assets\/[a-z][a-z0-9_]*\.png$/);
 assert.equal(programPage.assets.find(a=>a.versionId===artPage.assets[0].versionId).path,artPage.assets[0].path);
 assert.equal(program.pages[0].versionId,versionId);
 assert.equal(program.pages[0].status,'preview');
 assert.equal(program.pages[0].confirmationId,null);
 assert.equal(art.excluded[0].itemId,excludedId);
 assert.equal(program.excluded[0].itemId,excludedId);
 const adaptation=JSON.parse(await readFile(join(shipment.program.directory,program.pages[0].adaptation.path),'utf8'));
 assert.deepEqual(adaptation.previews.map(({sha256})=>sha256),previews.map(({sha256})=>sha256));
 const hd=await ok(deliveryRoute,{...input,includeOriginals:true});
 assert.notEqual(hd.deliveryId,shipment.deliveryId);
 const layout=JSON.parse(await readFile(join(hd.program.directory,program.pages[0].layout.path),'utf8'));
 const image=layout.layers.find(layer=>layer.type==='image');
 const asset=layout.assets.find(item=>item.path===image.asset);
 const folder=join(hd.program.directory,program.pages[0].directory);
 const design=await readFile(join(folder,image.asset)),original=await readFile(join(folder,asset.original.path));
 assert.deepEqual([design.readUInt32BE(16),design.readUInt32BE(20)],[image.width,image.height]);
 assert.equal(createHash('sha256').update(original).digest('hex'),asset.original.sha256);
 assert.equal((await ok(deliveryRoute,{...input,includeOriginals:true})).deliveryId,hd.deliveryId);
 assert.equal((await ok(deliveryRoute,input)).deliveryId,shipment.deliveryId);
});

test('工程交付可以从缺项直接定位待处理界面',async t=>{
 const {origin,ok,base,pageId,project}=await fixture(t);
 const {pages:[,other]}=await ok(base+'/pages',{operationId:randomUUID(),name:'尚缺还原稿',width:80,height:60});
 const address=new URL(origin);
 address.search=new URLSearchParams({projectId:project.id,pageId,view:'versions'});
 const editor=await openEditorPage({origin:address.href,projectId:project.id});
 t.after(()=>editor.dispose());
 await editor.click('#project-delivery-open');
 const issue=editor.$('#project-delivery-pages').children[1];
 assert.match(issue.querySelector('small').textContent,/尚未采用/);
 const locate=issue.querySelector('button');
 assert.ok(locate,'缺项所在行可直接打开受影响界面');
 await locate.click();
 assert.equal(editor.$('#project-delivery').open,false);
 assert.equal(new URL(editor.location.href).searchParams.get('pageId'),other.id);
 assert.equal(editor.$('#image-version-canvas').hidden,false);
});

test('从原画布打开双交付，整批缺口可核对，选页写入后可以返回画布',async t=>{
 const {root,origin,ok,base,route,pageId,project}=await fixture(t);
 const directory=join(root,'交付');
 await mkdir(directory);
 for(const layer of project.pages[0].instances.filter(layer=>layer.type==='text'))
  await ok(base+'/text/'+layer.id,{pageId,style:{fontFamily:'serif'}});
 await ok(base+'/save',{});
 const {currentVersionId}=await ok(route),adaptation=await ok(route+'/versions/'+currentVersionId+'/adaptation'),previews=[];
 for(const view of adaptation.viewports)previews.push(await ok(route+'/adaptation/preview',{
  versionId:currentVersionId,reviewDigest:adaptation.reviewDigest,viewportId:view.id,
  png:solidPng(view.width,view.height).toString('base64')}));
 const reuse=await ok(route+'/adaptation/confirm',{versionId:currentVersionId,reviewDigest:adaptation.reviewDigest,previews,reuseOnly:true});
 assert.equal(reuse.requiresReview,true);
 await ok(route+'/adaptation/confirm',{versionId:currentVersionId,reviewDigest:adaptation.reviewDigest,previews});
 const address=new URL(origin);
 address.search=new URLSearchParams({canvas:randomUUID(),projectId:project.id,pageId});
 const editor=await openEditorPage({origin:address.href,projectId:project.id});
 t.after(()=>editor.dispose());
 await editor.click('#project-delivery-open');
 assert.equal(editor.$('#project-delivery').open,true);
 assert.equal(editor.$('#project-delivery-submit').disabled,true);
 const mode=editor.$('#project-delivery-mode');
 mode.value='partial';mode.onchange();
 const path=editor.$('#project-delivery-directory');
 path.value=directory;path.oninput();
 assert.equal(editor.$('#project-delivery-submit').disabled,true,'待补稿不可使用选页正式交付');
 await editor.click('#project-delivery-refresh');
 assert.equal(editor.$('#project-delivery-pages').querySelector('input').checked,false,'刷新后待补稿应保持未选中');
 mode.value='preview';mode.onchange();
 assert.equal(editor.$('#project-delivery-submit').disabled,false);
 assert.equal(editor.$('#project-delivery-submit').textContent,'生成美术稿和程序联调包');
 await editor.click('#project-delivery-submit');
 assert.match(editor.$('#project-delivery-status').textContent,/联调包已生成/);
 assert.equal(await readdir(directory).then(paths=>paths.length),1);
 await editor.click('#project-delivery-close');
 assert.equal(editor.$('#project-delivery').open,false);
 assert.equal(editor.document.activeElement,editor.$('#project-delivery-open'));
});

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
 const {ok,route,legacyId,batchBase,item,base,pageId,project,legacyEntry,adoptLegacyVisual}=await fixture(t,{legacyVisual:true});
 const legacyPath=batchBase+'/'+item.id+'/versions/'+legacyId+'/adaptation';
 const old=await ok(legacyPath),previews=[];
 for(const viewport of old.viewports)previews.push(await ok(batchBase+'/adaptation/preview',{
  itemId:item.id,versionId:legacyId,reviewDigest:old.reviewDigest,viewportId:viewport.id,
  png:solidPng(viewport.width,viewport.height).toString('base64')}));
 const legacy=await ok(batchBase+'/adaptation/confirm',{selected:[{itemId:item.id,versionId:legacyId,reviewDigest:old.reviewDigest,previews}]});
 const receiptId=legacy.pages[0].adaptation.confirmationId;
 const adopted=await adoptLegacyVisual();
 assert.notEqual(adopted.id,legacyEntry.id);
 assert.equal(adopted.entryId,legacyEntry.id);
 const {currentVersionId:versionId}=await ok(route),path=route+'/versions/'+versionId+'/adaptation';
 const draft=await ok(path);
 assert.equal(draft.legacyConfirmation.id,receiptId);
 assert.equal(draft.canClaimLegacy,true);
 const confirmation=await ok(route+'/adaptation/confirm',{versionId,reviewDigest:draft.reviewDigest,legacyConfirmationId:receiptId});
 assert.equal(confirmation.legacyConfirmation.id,receiptId);
 assert.deepEqual(confirmation.previews.map(({sha256})=>sha256),previews.map(({sha256})=>sha256));
 const repeated=await adoptLegacyVisual();
 assert.equal(repeated.id,adopted.id);
 assert.equal((await ok(route)).adaptation.confirmationId,confirmation.id);
 const change=await ok(base+'/transform',{pageId,instanceId:project.pages[0].instances[0].id,changes:{x:41}});
 await ok(base+'/save',{expectedRevision:change.revision});
 const saved=await ok(route),revised=await ok(route+'/versions/'+saved.currentVersionId+'/adaptation');
 assert.equal(revised.canClaimLegacy,false);
 assert.equal(revised.legacyConfirmation.id,receiptId);
 assert.deepEqual(await ok(path+'?confirmationId='+confirmation.id),confirmation);
});

test('外部改件后永久清理保留旧还原稿独有的素材，未使用素材仍可清理',async t=>{
 const {call,ok,base,route,pageId,project,oldPng}=await fixture(t);
 const [image]=project.pages[0].instances;
 const {currentVersionId:versionId}=await ok(route);
 const replacement=solidPng(23,19);
 const candidate=await ok(route+'/art-revisions',{versionId,instanceId:image.id,fileName:'新版返回.png',png:replacement.toString('base64')});
 await ok(route+'/art-revisions/'+candidate.id+'/adopt',{selected:[{pageId,instanceId:image.id}]});
 const expanded=await ok(base+'/import',{name:'临时素材.png',pageId,png:solidPng(11,17).toString('base64')});
 const unused=expanded.pages[0].instances.at(-1);
 const current=await ok(base+'/layers',{action:'delete',ids:[unused.id],pageId});
 const kind='version',resourceIds=[image.versionId,unused.versionId];
 const remove={kind,resourceIds,mode:'delete',revision:current.revision};
 const plan=await ok(base+'/preview-resource-batch',remove);
 const removed=await ok(base+'/delete-resource-batch',{...remove,previewDigest:plan.digest,confirmed:true,operationId:randomUUID()});
 const single=await ok(base+'/preview-resource-purge',{kind,resourceId:image.versionId});
 assert.match(single.blockers.join(''),/还原保存版次/);
 const purgeInput={kind,resourceId:image.versionId,revision:removed.revision,previewDigest:single.digest,confirmed:true,operationId:randomUUID()};
 assert.equal((await call(base+'/purge-resource',purgeInput)).status,409);
 const batch={kind,mode:'purge',resourceIds,revision:removed.revision};
 const batchPreview=await ok(base+'/preview-resource-batch',batch);
 assert.equal(batchPreview.blockers.length,1);
 assert.match(batchPreview.blockers[0],/还原保存版次/);
 assert.equal((await call(base+'/delete-resource-batch',{...batch,previewDigest:batchPreview.digest,confirmed:true,operationId:randomUUID()})).status,409);
 const unbind={...batch,resourceIds:[unused.versionId]};
 const unbindPreview=await ok(base+'/preview-resource-batch',unbind);
 assert.deepEqual(unbindPreview.blockers,[]);
 await ok(base+'/delete-resource-batch',{...unbind,previewDigest:unbindPreview.digest,confirmed:true,operationId:randomUUID()});
 assert.equal((await call(base+'/assets/'+unused.versionId)).status,404);
 const snapshot=await ok(route+'/versions/'+versionId);
 assert.deepEqual(await ok(snapshot.assets[0].url),oldPng);
 const saved=await ok(base+'/open',{});
 await ok(base+'/save',{expectedRevision:saved.revision});
 const restored=await ok(route+'/select',{versionId,revision:saved.revision});
 assert.equal(restored.project.pages[0].instances[0].versionId,image.versionId);
});

test('采用还原稿的工程原页直接显示画幅切换、外部改件和返回画布',async t=>{
 const {origin,pageId,project,ok,base}=await fixture(t),address=new URL(origin);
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
 await page.click('#project-adaptation-close');
 assert.equal(page.$('#project-adaptation').open,false);
 assert.equal(page.document.querySelectorAll('.instance').length,3);
 await page.click('#canvas-edit-toggle');
 const layer=project.pages[0].instances[0];
 await page.click('.instance[data-id="'+layer.id+'"]');
 const form=page.$('#properties-form');
 form.elements.width.value='57.6';
 form.elements.height.value='50.4';
 await form.onsubmit({target:form,preventDefault(){}});
 await page.idle();
 assert.equal(page.$('.instance[data-id="'+layer.id+'"]').style.width,'58px');
 assert.equal(page.$('.instance[data-id="'+layer.id+'"]').style.height,'50px');
 await page.click('#save-button');
 const reopened=(await ok(base+'/open',{})).pages[0].instances.find(instance=>instance.id===layer.id);
 assert.deepEqual([reopened.x,reopened.y,reopened.width,reopened.height],[25,15,58,50]);
});

test('尺寸预览从左侧切换工程界面，适配确认只写入所选页，关闭恢复原画布',async t=>{
 const {origin,pageId,project,ok,base,route}=await fixture(t);
 const {pages:[,second]}=await ok(base+'/pages',{operationId:randomUUID(),name:'另一界面',width:96,height:72});
 const {pages:[,,blank]}=await ok(base+'/pages',{operationId:randomUUID(),name:'尚无分层稿',width:80,height:60});
 await ok(base+'/references',{pageId:second.id,name:'另一界面.png',role:'structure',canvasAction:'append',png:solidPng(96,72).toString('base64')});
 const graph=base+'/pages/'+second.id+'/image-version-canvas',secondRoute=base+'/pages/'+second.id+'/restoration';
 const {nodes:[source]}=await ok(graph);
 const sourcePath=graph+'/nodes/'+source.id+'/versions/'+source.versionId;
 const {layout}=await ok(sourcePath+'/layers');
 const {node}=await ok(sourcePath+'/branch',{operationId:randomUUID(),layers:layout.layers});
 await ok(graph+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const address=new URL(origin);address.search=new URLSearchParams({projectId:project.id,pageId,view:'versions'});
 const editor=await openEditorPage({origin:address.href,
  previewPng:({layout:{width,height}})=>solidPng(width,height).toString('base64')});
 t.after(()=>editor.dispose());
 const $=editor.$,entry=id=>'#project-adaptation-page-'+id;
 assert.equal($('#project-adaptation-button').hidden,true);
 await editor.click('#canvas-adaptation-recheck');
 assert.equal($(entry(pageId)).getAttribute('aria-current'),'true');
 assert.match($('#adaptation-current-image').alt,/1280 × 720/);
 const response=editor.delayNextResponse({path:secondRoute,method:'GET'});
 const late=$(entry(second.id)).onclick();
 await response.arrived;
 const missing=$(entry(blank.id)).onclick();
 response.release();
 await Promise.all([late,missing]);
 assert.equal($(entry(blank.id)).getAttribute('aria-current'),'true');
 assert.match($('#project-adaptation-status').textContent,/暂无可预览的分层稿/);
 assert.equal($('#adaptation-current-image'),null);
 await editor.click(entry(second.id));
 assert.equal($('#project-restoration-version').value,node.versionId);
 assert.match($('#adaptation-current-image').alt,/另一界面 · 96 × 72/);
 await editor.click('#project-restoration-confirm');
 assert.equal((await ok(secondRoute)).adaptation.status,'confirmed');
 assert.notEqual((await ok(route)).adaptation.status,'confirmed');
 await editor.click('#project-adaptation-close');
 assert.equal(editor.document.activeElement.id,'canvas-adaptation-recheck');
 assert.equal($('#project-adaptation').open,false);
 assert.equal(new URL(editor.location.href).searchParams.get('pageId'),pageId);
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

async function legacyListFixture(t){
 const bytes=Buffer.from('| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n'+
  '| --- | --- | --- | --- | --- |\n| C01 | 回接底板 | 保留原图轮廓 | 透明PNG | panel |\n');
 const sha256=createHash('sha256').update(bytes).digest('hex'),listEntryId=randomUUID(),listVersion=2;
 let listPath;
 const f=await fixture(t,{legacyVisual:true,listEvidence:root=>{
  listPath=join(root,'同版次组件清单.md');
  return {list:{path:listPath,sha256},listEntryId,listVersion};
 }});
 const {pageId,legacyId,batch,item}=f;
 const version='/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/'+legacyId;
 const omission='/api/batch-workbench/'+batch.id+'/layout/'+item.id+'/versions/'+legacyId+'/components.md';
 const batchIndex=join(f.root,'projects','.batch-workbench');
 return {...f,version,bytes,sha256,listEntryId,listVersion,listPath,batchIndex,omission};
}

async function recoveredLegacyListGap(t){
 const f=await legacyListFixture(t);
 const {root,ok,base,pageId,project,legacyId,batch,item,version,bytes,listPath,batchIndex,omission}=f;
 const route=base+version,{layout,assets}=await ok(route+'/layers');
 const file=join(root,'projects',project.id,'image-version-canvas',pageId,legacyId,legacyId,'layout.json');
 await mkdir(dirname(file),{recursive:true});
 const originalLayout={batchId:batch.id,itemId:item.id,versionId:legacyId};
 const snapshot={layout,assets:assets.map(({url,...asset})=>asset),restoration:originalLayout};
 await writeFile(file,JSON.stringify(snapshot));
 const adoption=await ok(route+'/adopt',{});
 assert.equal(adoption.attachedRestoration.list,null);
 const old={...adoption.attachedRestoration};delete old.missingList;
 await writeFile(file,JSON.stringify({...snapshot,restoration:old}));
 await rename(batchIndex,batchIndex+'.offline');
 const first=await ok(base+'/backup',{});
 assert.ok(first.omitted.some(issue=>issue.path===omission&&issue.versionId===legacyId&&issue.reason));
 const {project:copy,recovery}=await ok('/api/project-import',{archive:first});
 assert.ok(recovery.issues.some(issue=>issue.path===omission&&issue.versionId===legacyId));

 await rename(batchIndex+'.offline',batchIndex);
 await writeFile(listPath,bytes);
 return {...f,adoption,copy};
}

async function restoredLegacyList(t){
 const f=await recoveredLegacyListGap(t);
 const {ok,copy,batchIndex,listPath,omission}=f;
 const copyBase='/api/projects/'+copy.id;
 const second=await ok(copyBase+'/backup',{});
 assert.ok(!second.omitted.some(issue=>issue.path===omission));
 assert.ok(second.files.some(entry=>entry.path.endsWith('/restoration-evidence.json')));
 const {project:recovered}=await ok('/api/project-import',{archive:second});
 await rename(batchIndex,batchIndex+'.offline');
 await rename(listPath,listPath+'.offline');
 return {...f,recovered};
}

test('旧分层缓存保留原清单缺项，补齐后采用入口和交付继续指向原保存版',async t=>{
 const {root,origin,ok,call,pageId,legacyId,adoption,bytes,recovered,version,listEntryId,listVersion,sha256,opened,
  batchIndex,listPath}=await restoredLegacyList(t);
 const restoredBase='/api/projects/'+recovered.id,restored=restoredBase+version;
 assert.deepEqual(await ok(restored+'/component-list'),bytes);
 const address=new URL(origin);address.search=new URLSearchParams({projectId:recovered.id,pageId,view:'versions'});
 const editor=await openEditorPage({origin:address.href});t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#image-version-adopted-list').hidden===false,'已采用版组件清单文件夹');
 await editor.click('#image-version-adopted-list');
 assert.deepEqual(opened,[join(root,'projects',recovered.id,'image-version-canvas','evidence')]);
 assert.match(editor.$('#notice').textContent,/工程内的清单存档/);
 await rename(batchIndex+'.offline',batchIndex);
 await rename(listPath+'.offline',listPath);
 try{
  const folder=await ok(restored+'/component-list-folder',{});
  assert.equal(folder.archived,false);
  assert.equal(opened.at(-1),dirname(listPath));
 }finally{
  await rename(batchIndex,batchIndex+'.offline');
  await rename(listPath,listPath+'.offline');
 }
 const {version:detail}=await ok(restoredBase+'/pages/'+pageId+'/restoration/versions/'+legacyId);
 assert.deepEqual([detail.listEntryId,detail.listVersion,detail.list.sha256],[listEntryId,listVersion,sha256]);
 const plan=await ok(restoredBase+'/delivery');
 assert.equal(plan.pages[0].versionId,legacyId);
 assert.deepEqual(plan.pages[0].artIssues,[]);
 assert.deepEqual((await ok(restoredBase)).pages[0].imageVersionCanvas.adoptions.at(-1),adoption);
 const wrong=JSON.parse(await readFile(join(root,'projects',recovered.id,'image-version-canvas',pageId,legacyId,legacyId,'restoration-evidence.json'),'utf8'));
 wrong.list.id=randomUUID();
 await writeFile(join(root,'projects',recovered.id,'image-version-canvas',pageId,legacyId,legacyId,'restoration-evidence.json'),JSON.stringify(wrong));
 assert.equal((await call(restored+'/component-list')).status,404);
 assert.equal((await call(restored+'/component-list-folder',{})).status,404);
 assert.equal(opened.length,2);
});

test('恢复副本的补录证据损坏时仍可打开图版和分层编辑',async t=>{
 const {root,ok,call,pageId,legacyId,recovered,version}=await restoredLegacyList(t);
 const base='/api/projects/'+recovered.id,graph=base+'/pages/'+pageId+'/image-version-canvas';
 const evidencePath=['image-version-canvas',pageId,legacyId,legacyId,'restoration-evidence.json'].join('/');
 const before=await ok(graph);
 assert.equal(before.adoption.hasList,true);
 await writeFile(join(root,'projects',recovered.id,evidencePath),'{');
 const after=await ok(graph);
 assert.deepEqual(after.nodes,before.nodes);
 assert.equal(after.adoption.nodeId,legacyId);
 assert.equal(after.adoption.hasList,undefined);
 const {layout}=await ok(base+version+'/layers');
 assert.deepEqual(layout.layers.map(layer=>layer.name),['返回.png','官职标题','官阶数值']);
 const download=await call(base+version+'/component-list');
 assert.equal(download.status,409);
 assert.match(download.value.error,/restoration-evidence\.json.*待核对/);
 const {issues}=await ok(base+'/recovery-status');
 assert.ok(issues.some(issue=>issue.path===evidencePath));
});

async function restoredBeforeFirstAdoption(t){
 const f=await legacyListFixture(t);
 const {ok,base,legacyId,version,bytes,listPath,batchIndex,omission}=f;
 const route=base+version;
 const {restoration}=await ok(route+'/layers');
 assert.equal(restoration.list,null);
 assert.equal(restoration.originalLayout.versionId,legacyId);
 await ok(route+'/preview',{png:solidPng(1280,720).toString('base64')});
 await rename(batchIndex,batchIndex+'.offline');
 const first=await ok(base+'/backup',{});
 assert.ok(first.omitted.some(issue=>issue.path===omission));
 const {project:copy}=await ok('/api/project-import',{archive:first});
 await rename(batchIndex+'.offline',batchIndex);
 await writeFile(listPath,bytes);
 const second=await ok('/api/projects/'+copy.id+'/backup',{});
 await rename(batchIndex,batchIndex+'.offline');
 await rename(listPath,listPath+'.offline');
 const {project:recovered}=await ok('/api/project-import',{archive:second});
 return {...f,recovered};
}

test('先预览回接分层稿再离线恢复，首次采用带上补齐的原组件清单',async t=>{
 const {root,origin,ok,pageId,legacyId,version,bytes,listEntryId,listVersion,sha256,recovered,opened}=await restoredBeforeFirstAdoption(t);
 const restoredBase='/api/projects/'+recovered.id,restored=restoredBase+version;
 assert.deepEqual(await ok(restored+'/component-list'),bytes);
 const adoption=await ok(restored+'/adopt',{});
 assert.equal(adoption.versionId,legacyId);
 assert.equal(adoption.componentSource.listId,listEntryId);
 assert.deepEqual([adoption.attachedRestoration.list.id,adoption.attachedRestoration.list.version,adoption.attachedRestoration.list.sha256],
  [listEntryId,listVersion,sha256]);
 const graph=await ok(restoredBase+'/pages/'+pageId+'/image-version-canvas');
 assert.equal(graph.adoption.nodeId,legacyId);
 const address=new URL(origin);address.search=new URLSearchParams({projectId:recovered.id,pageId,view:'versions'});
 const editor=await openEditorPage({origin:address.href});t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#image-version-adopted-list').hidden===false,'已采用版组件清单文件夹');
 await editor.click('#image-version-adopted-list');
 assert.deepEqual(opened,[join(root,'projects',recovered.id,'image-version-canvas','evidence')]);
});

test('原清单重新可读后，恢复报告和交付仍提示当前副本缺少分层清单',async t=>{
 const {root,ok,call,copy,pageId,legacyId,version,omission}=await recoveredLegacyListGap(t);
 const base='/api/projects/'+copy.id,route=base+version;
 const graph=base+'/pages/'+pageId+'/image-version-canvas';
 const directory=join(root,'projects',copy.id,'image-version-canvas',pageId,legacyId,legacyId);
 const status=await ok(base+'/recovery-status');
 assert.equal(status.dispatchGranted,false);
 const issue=status.issues.find(value=>value.path===omission);
 assert.match(issue?.message??'',/重新备份.*恢复/);
 assert.equal((await ok(graph)).adoption.hasList,undefined);
 assert.equal((await call(route+'/component-list')).status,404);
 const [page]= (await ok(base+'/delivery')).pages;
 assert.match(page.artIssues.join(''),/清单/);
 await assert.rejects(readFile(join(directory,'restoration-evidence.json')),{code:'ENOENT'});
});

function restoredListEvidencePath(root,recovered,pageId,legacyId){
 return join(root,'projects',recovered.id,'image-version-canvas',pageId,legacyId,legacyId,'restoration-evidence.json');
}

test('恢复后首次采用和正式双交付拒绝同布局中另一份真实存在的清单',async t=>{
 const {root,ok,call,pageId,legacyId,version,bytes,recovered}=await restoredBeforeFirstAdoption(t);
 const base='/api/projects/'+recovered.id,route=base+version,delivery=base+'/delivery';
 assert.deepEqual(await ok(route+'/component-list'),bytes);
 const evidencePath=restoredListEvidencePath(root,recovered,pageId,legacyId);
 const originalEvidence=await readFile(evidencePath,'utf8');
 const evidence=JSON.parse(originalEvidence);
 const otherBytes=Buffer.from(bytes.toString().replace('回接底板','另一版底板'));
 const otherSha=createHash('sha256').update(otherBytes).digest('hex');
 Object.assign(evidence.list,{id:randomUUID(),sha256:otherSha});
 await writeFile(join(root,'projects',recovered.id,'image-version-canvas','evidence',otherSha+'.md'),otherBytes);
 const wrongEvidence=JSON.stringify(evidence);
 await writeFile(evidencePath,wrongEvidence);

 const download=await call(route+'/component-list');
 const {layout}=await ok(route+'/layers');
 const fonts=layout.layers.filter(layer=>layer.type==='text').map(layer=>({
  instanceId:layer.id,fontFamily:layer.style.fontFamily,available:true}));
 const adoption=await call(route+'/adopt',{});
 const adaptation=base+'/pages/'+pageId+'/restoration/adaptation';
 const directory=join(root,'正式双交付');await mkdir(directory);
 if(adoption.status===200){
  const {viewports,reviewDigest}=await ok(adaptation.replace('/adaptation','/versions/'+legacyId+'/adaptation'));
  const previews=[];
  for(const {id,width,height} of viewports)previews.push(await ok(adaptation+'/preview',{
   versionId:legacyId,reviewDigest,viewportId:id,png:solidPng(width,height).toString('base64')}));
  await ok(adaptation+'/confirm',{versionId:legacyId,reviewDigest,previews});
 }
 const {planDigest,pages:[scope]}=await ok(delivery);
 const result=await call(delivery,{directory,planDigest,mode:'all',selected:[{...scope,fonts}],formalOnly:true});
 let written;
 if(result.status===200){
  const directory=result.value.art.directory;
  const {pages:[page]}=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  written=await readFile(join(directory,page.directory,'定稿(组件列表).md'),'utf8');
 }
 assert.deepEqual({
  downloaded:download.status===200?download.value.toString():null,
  adoptedListId:adoption.value.componentSource?.listId,
  formalStatus:result.status,written
 },{downloaded:null,adoptedListId:undefined,formalStatus:409,written:undefined});
 assert.deepEqual(await readdir(directory),[]);

 await writeFile(evidencePath,originalEvidence);
 assert.equal((await ok(route+'/adopt',{})).componentSource.listId,JSON.parse(originalEvidence).list.id);
 assert.deepEqual(await ok(route+'/component-list'),bytes);
 await writeFile(evidencePath,wrongEvidence);
 assert.match((await call(route+'/adopt',{})).value.error,/清单.*待核对/);
 const graph=base+'/pages/'+pageId+'/image-version-canvas';
 const original=(await ok(graph)).nodes.find(node=>node.kind==='original');
 await ok(graph+'/nodes/'+original.id+'/versions/'+original.versionId+'/adopt',{});
 assert.match((await call(route+'/adopt',{})).value.error,/清单.*待核对/);
 assert.equal((await ok(graph)).adoptedWhole.nodeId,original.id);
});

test('已解析却无效的恢复补录只影响清单，分层编辑、另存和普通保存仍可用',async t=>{
 for(const kind of ['empty object','array','wrong saved version','invalid list shape']){
  await t.test(kind,async t=>{
   const {root,ok,call,pageId,legacyId,version,recovered}=await restoredLegacyList(t);
   const base='/api/projects/'+recovered.id,route=base+version;
   const evidencePath=restoredListEvidencePath(root,recovered,pageId,legacyId);
   const evidence=JSON.parse(await readFile(evidencePath,'utf8'));
   const replacements={'empty object':{},array:[],'wrong saved version':{...evidence,originalLayout:{...evidence.originalLayout,versionId:randomUUID()}},
    'invalid list shape':{...evidence,list:{...evidence.list,version:'2'}}};
   const {layout}=await ok(route+'/layers');
   await writeFile(evidencePath,JSON.stringify(replacements[kind]));
   const graph=await call(base+'/pages/'+pageId+'/image-version-canvas');
   const download=await call(route+'/component-list');
   const opened=await call(route+'/layers');
   const layers=layout.layers.map(layer=>layer.content==='100'?{...layer,content:'124'}:layer);
   const branch=await call(route+'/branch',{operationId:randomUUID(),layers});
   const save=await call(route+'/save',{operationId:randomUUID(),layers});
   assert.deepEqual([graph.status,graph.value.adoption.hasList,download.status,opened.status,branch.status,save.status],
    [200,undefined,409,200,200,200]);
   assert.match(download.value.error,/清单.*待核对/);
   for(const {value:{node}} of [branch,save]){
    const {layout:reopened}=await ok(base+'/pages/'+pageId+'/image-version-canvas/nodes/'+node.id+'/versions/'+node.versionId+'/layers');
    assert.equal(reopened.layers.find(layer=>layer.name==='官阶数值').content,'124');
   }
   const {pages:[page]}=await ok(base+'/delivery');
   assert.match(page.artIssues.join(''),/清单/);
  });
 }
});

async function restoredBareListFixture(t){
 const {root,ok,call,base,pageId,project,legacyId,batch,item,version,bytes,listPath,batchIndex,omission}=await legacyListFixture(t);
 const {layout,assets}=await ok(base+version+'/layers');
 const file=join(root,'projects',project.id,'image-version-canvas',pageId,legacyId,legacyId,'layout.json');
 await mkdir(dirname(file),{recursive:true});
 await writeFile(file,JSON.stringify({layout,assets:assets.map(({url,...asset})=>asset),restoration:{batchId:batch.id,itemId:item.id,versionId:legacyId}}));
 const registeredLayout=omission.replace('/components.md','');
 await rename(batchIndex,batchIndex+'.offline');
 const first=await ok(base+'/backup',{});
 assert.ok(first.omitted.some(issue=>issue.path===registeredLayout));
 assert.ok(!first.omitted.some(issue=>issue.path===omission));
 const {project:copy}=await ok('/api/project-import',{archive:first});
 await rename(batchIndex+'.offline',batchIndex);
 await writeFile(listPath,bytes);
 const copyBase='/api/projects/'+copy.id;
 const before=await ok(copyBase+'/recovery-status');
 const download=await call(copyBase+version+'/component-list');
 const second=await ok(copyBase+'/backup',{});
 const {project:recovered}=await ok('/api/project-import',{archive:second});
 await rename(batchIndex,batchIndex+'.offline');
 await rename(listPath,listPath+'.offline');
 return {root,ok,call,pageId,legacyId,version,bytes,recovered,omission,registeredLayout,before,download};
}

test('仅保存原布局定位的旧档保留当前恢复副本的清单缺项，重新归档后可下载原字节',async t=>{
 const {ok,version,legacyId,bytes,recovered,omission,registeredLayout,before,download}=await restoredBareListFixture(t);
 const after=await ok('/api/projects/'+recovered.id+'/recovery-status');
 assert.deepEqual(await ok('/api/projects/'+recovered.id+version+'/component-list'),bytes);
 assert.equal(download.status,404);
 assert.ok(before.issues.some(issue=>[omission,registeredLayout].includes(issue.path)&&issue.versionId===legacyId&&/重新备份.*恢复/.test(issue.message)),
  JSON.stringify(before.issues));
 assert.ok(!after.issues.some(issue=>[omission,registeredLayout].includes(issue.path)));
});

test('归档旧附件缺少清单登记时，只用原冻结布局中的清单采用与正式交付',async t=>{
 const {root,ok,call,base,pageId,legacyId,version,bytes,listPath,batchIndex}=await legacyListFixture(t);
 const source=base+version;
 await writeFile(listPath,bytes);
 await ok(source+'/preview',{png:solidPng(1280,720).toString('base64')});
 const archive=await ok(base+'/backup',{});
 const projectFile=archive.files.find(file=>file.path==='project.json');
 const old=JSON.parse(Buffer.from(projectFile.base64,'base64'));
 const registration=old.canvasBatchAttachments[0].restorations.find(item=>item.id===legacyId);
 for(const key of ['listEntryId','listSha256','listVersion'])delete registration[key];
 const projectBytes=Buffer.from(JSON.stringify(old));
 Object.assign(projectFile,{base64:projectBytes.toString('base64'),sha256:createHash('sha256').update(projectBytes).digest('hex'),size:projectBytes.length});
 delete archive.digest;
 archive.digest=createHash('sha256').update(JSON.stringify(archive)).digest('hex');
 await rename(batchIndex,batchIndex+'.offline');
 await rename(listPath,listPath+'.offline');
 const {project:copy}=await ok('/api/project-import',{archive});
 const copyBase='/api/projects/'+copy.id,route=copyBase+version,delivery=copyBase+'/delivery';
 const path=['image-version-canvas',pageId,legacyId,legacyId,'layout.json'].join('/');
 const file=join(root,'projects',copy.id,path);
 const snapshot=JSON.parse(await readFile(file,'utf8'));
 assert.equal(snapshot.restoration.list.sha256,createHash('sha256').update(bytes).digest('hex'));
 assert.deepEqual(await ok(route+'/component-list'),bytes);
 assert.ok(!(await ok(copyBase+'/recovery-status')).issues.some(issue=>issue.path===path));
 const cleanBackup=await ok(copyBase+'/backup',{});
 assert.equal(cleanBackup.files.find(file=>file.path===path).sha256,archive.files.find(file=>file.path===path).sha256);
 const {layout}=await ok(route+'/layers');
 const fonts=layout.layers.filter(layer=>layer.type==='text').map(layer=>({
  instanceId:layer.id,fontFamily:layer.style.fontFamily,available:true}));
 const otherBytes=Buffer.from(bytes.toString().replace('回接底板','错误的正式交付底板'));
 const otherSha=createHash('sha256').update(otherBytes).digest('hex');
 Object.assign(snapshot.restoration.list,{id:randomUUID(),sha256:otherSha});
 await writeFile(join(root,'projects',copy.id,'image-version-canvas','evidence',otherSha+'.md'),otherBytes);
 await writeFile(file,JSON.stringify(snapshot));
 assert.ok((await ok(copyBase+'/recovery-status')).issues.some(issue=>issue.path===path&&/摘要/.test(issue.message)));

 const download=await call(route+'/component-list');
 const adoption=await call(route+'/adopt',{});
 if(adoption.status===200){
  const adaptation=copyBase+'/pages/'+pageId+'/restoration';
  const {viewports,reviewDigest}=await ok(adaptation+'/versions/'+legacyId+'/adaptation');
  const previews=[];
  for(const {id,width,height} of viewports)previews.push(await ok(adaptation+'/adaptation/preview',{
   versionId:legacyId,reviewDigest,viewportId:id,png:solidPng(width,height).toString('base64')}));
  await ok(adaptation+'/adaptation/confirm',{versionId:legacyId,reviewDigest,previews});
 }
 const directory=join(root,'旧附件正式双交付');await mkdir(directory);
 const {planDigest,pages:[scope]}=await ok(delivery);
 const result=await call(delivery,{directory,planDigest,mode:'all',selected:[{...scope,fonts}],formalOnly:true});
 let written;
 if(result.status===200){
  const directory=result.value.art.directory;
  const {pages:[page]}=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  written=await readFile(join(directory,page.directory,'定稿(组件列表).md'),'utf8');
 }
 assert.deepEqual({download:download.status,adoptedList:adoption.value.componentSource?.listId,
  formalStatus:result.status,written,generated:(await readdir(directory)).length},
  {download:409,adoptedList:undefined,formalStatus:409,written:undefined,generated:0});
 assert.match(download.value.error,/layout\.json.*待核对/);
 assert.match(adoption.value.error,/layout\.json.*待核对/);
 const backup=await call(copyBase+'/backup',{});
 assert.equal(backup.status,409);
 assert.match(backup.value.error,/摘要不符.*layout\.json/);
});

test('已采用分层布局损坏时保留整页图版和其他预览，报告原保存文件',async t=>{
 const {root,ok,call,pageId,legacyId,version,recovered}=await restoredBeforeFirstAdoption(t);
 const base='/api/projects/'+recovered.id,graph=base+'/pages/'+pageId+'/image-version-canvas';
 const adopted=await ok(base+version+'/adopt',{});
 assert.ok(adopted.componentSource.listId);
 const before=await ok(graph);
 assert.equal(before.adoption.hasList,true);
 const path=['image-version-canvas',pageId,legacyId,legacyId,'layout.json'].join('/');
 await writeFile(join(root,'projects',recovered.id,path),'{');
 const [{status,value:canvas},statusReport]=await Promise.all([call(graph),ok(base+'/recovery-status')]);
 assert.ok(statusReport.issues.some(issue=>issue.path===path&&/摘要/.test(issue.message)));
 assert.equal(status,200,JSON.stringify(canvas));
 assert.deepEqual(canvas.nodes,before.nodes);
 assert.deepEqual(canvas.adoption,{nodeId:legacyId,versionId:legacyId});
 const original=canvas.nodes.find(node=>node.kind==='original');
 assert.ok((await ok(original.preview.url)).length);
});

test('旧恢复附档损坏时仍可编辑、保存和另存，原清单提示待核对',async t=>{
 for(const [kind,badFile] of [['截断','{'],['缺少清单证据结构','{}']]){
  await t.test(kind,async t=>{
   const {root,ok,call,pageId,legacyId,version,bytes,recovered}=await restoredBareListFixture(t);
   const base='/api/projects/'+recovered.id,route=base+version;
   const path=['image-version-canvas',pageId,legacyId,legacyId,'restoration.json'].join('/');
   const {layout}=await ok(route+'/layers');
   assert.deepEqual(await ok(route+'/component-list'),bytes);
   await writeFile(join(root,'projects',recovered.id,path),badFile);
   const layers=layout.layers.map(layer=>layer.content==='100'?{...layer,content:'127'}:layer);
   const opened=await call(route+'/layers');
   const branch=await call(route+'/branch',{operationId:randomUUID(),layers});
   const save=await call(route+'/save',{operationId:randomUUID(),layers});
   const download=await call(route+'/component-list');
   assert.ok((await ok(base+'/recovery-status')).issues.some(issue=>issue.path===path));
   assert.deepEqual([opened.status,branch.status,save.status,download.status],[200,200,200,409]);
   assert.match(download.value.error,/restoration\.json.*待核对/);
   for(const {value:{node}} of [branch,save]){
    const {layout:reopened}=await ok(base+'/pages/'+pageId+'/image-version-canvas/nodes/'+node.id+'/versions/'+node.versionId+'/layers');
    assert.equal(reopened.layers.find(layer=>layer.name==='官阶数值').content,'127');
   }
  });
 }
});

test('未冻结回接稿通过原批次读回清单后，恢复状态与原清单下载一致',async t=>{
 const {root,ok,call,base,pageId,legacyId,version,bytes,listPath,batchIndex,omission}=await legacyListFixture(t);
 await rename(batchIndex,batchIndex+'.offline');
 const archive=await ok(base+'/backup',{});
 const layoutPath=['image-version-canvas',pageId,legacyId,legacyId,'layout.json'].join('/');
 assert.ok(!archive.files.some(file=>file.path===layoutPath));
 const {project:copy,recovery}=await ok('/api/project-import',{archive});
 const copyBase='/api/projects/'+copy.id,versionPath=omission.replace('/components.md','');
 assert.ok(recovery.issues.some(issue=>issue.path===versionPath));
 assert.ok(!recovery.issues.some(issue=>issue.path===omission));
 await rename(batchIndex+'.offline',batchIndex);
 await writeFile(listPath,bytes);
 const original=await readFile(listPath);
 const evidence=join(root,'projects',copy.id,'image-version-canvas','evidence',createHash('sha256').update(bytes).digest('hex')+'.md');
 const status=await ok(copyBase+'/recovery-status');
 await assert.rejects(readFile(join(root,'projects',copy.id,layoutPath)),{code:'ENOENT'});
 await assert.rejects(readFile(evidence),{code:'ENOENT'});
 assert.deepEqual(await ok(copyBase+version+'/component-list'),bytes);
 assert.deepEqual(await readFile(listPath),original);
 assert.equal(status.dispatchGranted,false);
 assert.deepEqual(status.issues.filter(issue=>issue.path===omission),[]);
 await assert.rejects(readFile(evidence),{code:'ENOENT'});
 await rename(batchIndex,batchIndex+'.offline');
 assert.ok((await ok(copyBase+'/recovery-status')).issues.some(issue=>issue.path===versionPath));
 assert.equal((await call(copyBase+version+'/component-list')).status,404);
});

test('旧分层稿按确切清单修订和成员归属补证，单个同名成员不足以覆盖冲突',async()=>{
 const {matchRestorationList}=await import('../../src/editor/image-version-layered.js');
 const source={versionId:'source',sha256:'a'.repeat(64)},row={id:'C01',name:'通用按钮',englishName:'button'};
 const first={id:randomUUID(),version:1,listSha256:'1'.repeat(64),rows:[row,{id:'C02',name:'头像',englishName:'hero'}]};
 const second={id:randomUUID(),version:2,baseRevisionId:first.id,listSha256:'2'.repeat(64),rows:[row,{id:'C03',name:'头像',englishName:'other'}]};
 const images=first.rows.map(r=>({type:'image',id:r.englishName,name:r.name,restorationMember:{id:r.id,key:r.englishName}}));
 const binding={...source,listId:first.id,listSha256:first.listSha256};
 const pick=(lists,pin=undefined,ls=images)=>matchRestorationList(ls,lists,source,pin);
 assert.equal(pick([first]).entry.id,first.id);
 const extra={type:'image',id:'manual',name:row.name,componentId:'foreign',versionId:'manual'};
 assert.equal(pick([{...first,rows:[row]}],undefined,[extra]),undefined);
 assert.equal(pick([{...first,rows:[row]}],binding,[extra]),undefined);
 assert.equal(pick([first,second]),undefined);
 assert.equal(pick([second]),undefined);
 assert.equal(pick([first,second],binding).entry.id,first.id);
 assert.equal(pick([first],{...binding,listSha256:'f'.repeat(64)}),undefined);
 assert.equal(pick([first],{...binding,versionId:'other'}),undefined);
 assert.equal(pick([first],{...binding,listId:second.id}),undefined);
 assert.equal(pick([first],binding,[images[0],{...images[1],restorationMember:{id:'C02',key:'another'}}]),undefined);
 assert.equal(pick([first],undefined,images.slice(0,1)),undefined);
 assert.equal(pick([first],binding,images.slice(0,1)).members.length,1);
 assert.equal(pick([first],undefined,[{...images[0],canvasPlacement:{sourceVersionId:'other'}},images[1]]),undefined);
});

test('跨版回到已确认画面仅复用三幅、来源与字体核对一致的历史凭据，保留原记录',async t=>{
 const {createProjectRestorationAdaptation}=await import('../../src/editor/project-restoration-adaptation.js');
 const dir=await mkdtemp(join(tmpdir(),'ls-adaptation-return-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const service={editError:message=>Error(message),candidateOperation:(_,action)=>action()};
 const designSize={width:1280,height:720},pageId=randomUUID(),id=randomUUID();
 const layer={id:'img',name:'按钮',type:'image',effectiveVisible:true,x:40,y:20,width:40,height:40};
 const data=key=>({id:key,fingerprint:key,layoutKey:key,missing:[],layout:{...designSize,layers:[layer],groups:[]},
  source:{...designSize,versionId:key,sha256:key},conversion:{scale:1},designSize});
 let active=data(randomUUID()),legacy=null;
 const doc=join(dir,'adaptation.json');
 const read=()=>readFile(doc,'utf8').then(JSON.parse,e=>{if(e.code!=='ENOENT')throw e;});
 const adapter=createProjectRestorationAdaptation(service,{directory:()=>dir,routeFor:()=>'',json:read,
  lookup:()=>({current:active,version:active}),saved:()=>({version:active}),storedBytes:()=>{},freezeAssets:()=>{},legacyReview:()=>legacy,dependencyIssues:()=>[]});
 async function confirm(reuseOnly=false,shade=50,fonts){
  const {reviewDigest,viewports}=await adapter.read(id,pageId,active.id),previews=[];
  for(const {id:viewportId,width,height} of viewports)previews.push(await adapter.prepare(id,pageId,{versionId:active.id,
   reviewDigest,viewportId,png:solidPng(width,height,shade).toString('base64')}));
  return adapter.confirm(id,pageId,{versionId:active.id,reviewDigest,previews,reuseOnly,fonts});
 }
 const a=active,prior=await confirm();
 active=data(randomUUID());await confirm();
 const old=await read();
 active=a;
 assert.equal((await confirm(true,90)).requiresReview,true);
 const reused=await confirm(true);
 assert.equal(reused.inheritedConfirmationId,prior.id);
 assert.equal((await adapter.read(id,pageId,a.id)).confirmationId,reused.id);
 assert.equal((await adapter.status(id,pageId,a,false)).confirmationId,reused.id);
 assert.equal((await confirm(true)).id,reused.id);
 assert.equal((await confirm(true,90)).requiresReview,true);
 const after=await read();
 assert.deepEqual(after.confirmations.slice(0,2),old.confirmations);
 assert.equal(after.confirmations.length,3);
 active={...a,id:randomUUID(),fingerprint:'rename',layout:{...a.layout,layers:[{...layer,name:'按钮（手调）'}]}};
 const named=await confirm(true,50,[]);
 assert.equal(named.inheritedConfirmationId,reused.id);
 assert.equal(named.assignments[0].name,'按钮（手调）');
 active=data(randomUUID());
 const priorBatch={id:randomUUID(),versionId:'历史确认'};
 legacy={receipt:priorBatch,configuration:{},eligible:true,matches:()=>true,previews:prior.previews};
 assert.ok((await adapter.read(id,pageId,active.id)).canClaimLegacy);
 assert.equal((await confirm(true,85)).requiresReview,true);
 legacy.eligible=false;
 assert.equal((await confirm(true)).requiresReview,true);
 legacy.eligible=true;
 const carried=await confirm(true);
 assert.equal(carried.legacyConfirmation?.id,priorBatch.id);
 assert.equal(carried.inheritedConfirmationId,priorBatch.id);
 assert.equal(carried.actor,'inherited');
 assert.equal((await confirm(true)).id,carried.id);
});

for(const adoptedLayered of [false,true])test('旧工作台无文字页重合成三画幅后复用原确认编号，预览不一致时保留人工核对 · '+(adoptedLayered?'直接采用分层稿':'工作台回接'),async t=>{
 const {ok,route,legacyId,batchBase,item,adoptLegacyVisual,base,pageId}=await fixture(t,{legacyVisual:true,noTexts:true});
 const legacy=await ok(batchBase+'/'+item.id+'/versions/'+legacyId+'/adaptation');
 async function submit(url,review,versionId,shade,scope={}){
  const previews=[];
  for(const v of review.viewports)previews.push(await ok(url+'/adaptation/preview',{
   ...scope,versionId,reviewDigest:review.reviewDigest,viewportId:v.id,png:solidPng(v.width,v.height,shade).toString('base64')}));
  return previews;
 }
 const previews=await submit(batchBase,legacy,legacyId,27,{itemId:item.id});
 const receipt=await ok(batchBase+'/adaptation/confirm',{selected:[{itemId:item.id,versionId:legacyId,reviewDigest:legacy.reviewDigest,previews}]});
 await adoptLegacyVisual();
 if(adoptedLayered)await ok(base+'/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/'+legacyId+'/adopt',{});
 const {currentVersionId:versionId}=await ok(route),path=route+'/versions/'+versionId+'/adaptation';
 if(adoptedLayered)assert.equal(versionId,legacyId);
 const draft=await ok(path);
 assert.ok(draft.canClaimLegacy);
 const send=async shade=>ok(route+'/adaptation/confirm',{versionId,reviewDigest:draft.reviewDigest,fonts:[],reuseOnly:true,
  previews:await submit(route,draft,versionId,shade)});
 assert.equal((await send(62)).requiresReview,true);
 const saved=await send(27);
 assert.equal(saved.inheritedConfirmationId,receipt.pages[0].adaptation.confirmationId);
 assert.equal(saved.actor,'inherited');
 assert.equal((await ok(path)).confirmationId,saved.id);
});

test('回接时中性改名可沿用确认，改名引入新锚点即使三幅位置相同也要核对',async t=>{
 const {ok,route,legacyId,batchBase,item,adoptLegacyVisual,base,pageId}=await fixture(t,{legacyVisual:true,noTexts:true,anchorPair:true});
 const approved=await ok(batchBase+'/'+item.id+'/versions/'+legacyId+'/adaptation');
 const previews=[];
 for(const v of approved.viewports)previews.push(await ok(batchBase+'/adaptation/preview',{itemId:item.id,
  versionId:legacyId,reviewDigest:approved.reviewDigest,viewportId:v.id,png:solidPng(v.width,v.height,27).toString('base64')}));
 await ok(batchBase+'/adaptation/confirm',{selected:[{itemId:item.id,versionId:legacyId,reviewDigest:approved.reviewDigest,previews}]});
 await adoptLegacyVisual();
 const path=base+'/pages/'+pageId+'/image-version-canvas/nodes/'+legacyId+'/versions/';
 let version=legacyId;
 for(const name of ['装饰图标','红点']){
  const {layout}=await ok(path+version+'/layers');
  layout.layers[1].name=name;
  const {node}=await ok(path+version+'/save',{operationId:randomUUID(),layers:layout.layers});
  version=node.versionId;
  await ok(path+version+'/adopt',{});
  const draft=await ok(route+'/versions/'+version+'/adaptation');
  assert.deepEqual(draft.viewports,approved.viewports);
  assert.equal(!!draft.assignments[1].anchorInstanceId,name==='红点');
  assert.equal(draft.canClaimLegacy,name==='装饰图标');
 }
});
