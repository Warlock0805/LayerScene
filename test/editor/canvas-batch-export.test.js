import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createCanvasAssembly} from '../../src/editor/canvas-assembly.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {labeledPng} from '../../test-support/labeled-png.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t,{projectFileIO}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-canvas-batch-export-')),projects=join(root,'projects'),directory=join(root,'sources');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const opened=[];
 let server,origin,token,service;
 async function launch(){
  service=new ProjectService(projects,{projectFileIO});
  ({server,origin}=await startTestServer(()=>createEditorServer({service,openDirectory:async path=>opened.push(path)})));
  token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 }
 async function close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 await launch();await mkdir(directory);
 const sources=['first','second','third'].map(label=>labeledPng(png,label));
 for(const [index,bytes] of [...sources,sources[0]].entries())await writeFile(join(directory,`${index+1}.png`),bytes);
 async function call(path,body){
  const response=await fetch(origin+path,{method:'POST',headers:{'x-layerscene-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,value:await response.json()};
 }
 async function ok(path,body){const {status,value}=await call(path,body);assert.equal(status,200,JSON.stringify(value));return value;}
 const operationId=randomUUID(),intake='/api/canvas/image-batches';
 await ok(intake+'/prepare',{operationId,createProject:true,directory});
 const {projectId,items}=await ok(`${intake}/${operationId}/start`,{}),projectPath=`/api/projects/${projectId}`;
 const pages=items.map(item=>item.pageId),components=[labeledPng(png,'front'),labeledPng(solidPng(160,96,37),'back')];
 assert.equal(pages[3],pages[0]);
 for(const [index,bytes] of components.entries()){
  const pageId=pages[index],sourceVersionId=randomUUID(),revisionId=randomUUID();
  const row={id:'C01',name:'关闭按钮',description:'关闭按钮',outputType:'透明PNG',englishName:'close-button'};
  const requestId=String(index).repeat(64),artifactId='b'.repeat(64);
  const source={pageId,sourceVersionId,revisionId,requestId,artifactId,sha256:createHash('sha256').update(bytes).digest('hex')};
  const assembly=createCanvasAssembly(service,{state:async()=>({sources:[{id:sourceVersionId,width:160,height:96,lists:[{id:revisionId,observations:[]}]}]})},
   {delivery:async()=>({row,source,readBytes:async()=>bytes})});
  await ok(projectPath+'/rename-page',{pageId,name:'同名界面'});
  await assembly.apply({projectId,pageId,sourceVersionId,revisionId,revision:service.current(projectId).revision,
   operationId:randomUUID(),selected:[{requestId,artifactId}],position:{x:10+index,y:20}});
 }
 await close();await launch();
 const project=await ok(projectPath+'/open',{});
 const base=projectPath+'/canvas-batch-exports';
 return {project,projectId,projectPath,operationId,items,pages,png,sources,components,opened,
  origin:()=>origin,canvasPost:(action,body)=>ok('/api/canvas/'+action,body),call:(action,body)=>call(base+'/'+action,body),ok:(action,body)=>ok(base+'/'+action,body),projectPost:(action,body)=>ok(projectPath+'/'+action,body)};
}

async function checkBatch({directory,pages}){
 async function verified(root,{path,bytes,sha256}){
  assert.doesNotMatch(path,/^[/\\]|\.\.|:/);
  const data=await readFile(join(root,path));
  assert.equal(data.length,bytes);
  assert.equal(createHash('sha256').update(data).digest('hex'),sha256);
  return data;
 }
 const receipt=JSON.parse(await readFile(join(directory,'manifest.json')));
 assert.deepEqual(receipt.pages,pages);
 for(const page of pages){
  assert.equal(page.revision,receipt.revision);
  assert.equal(page.manifest.path,page.folder+'/manifest.json');
  assert.equal(page.guide.path,page.folder+'/程序实现说明.md');
  const manifest=JSON.parse(await verified(directory,page.manifest));
  assert.equal(manifest.pageId,page.pageId);
  assert.equal(manifest.pageDigest,page.pageDigest);
  const guide=await verified(directory,page.guide);
  assert.ok(guide.toString().includes(page.pageId));
  const detached=join(dirname(dirname(directory)),'独立收件',manifest.exportId);
  await cp(join(directory,page.folder),detached,{recursive:true});
  for(const file of manifest.files)await verified(detached,file);
  const layout=JSON.parse(await readFile(join(detached,'layout.json')));
  for(const layer of layout.layers.filter(layer=>layer.type==='image')){
   const asset=manifest.files.find(file=>file.path===layer.asset);
   assert.ok(asset,layer.asset);
   assert.ok(guide.toString().includes(layer.asset));
   assert.ok(guide.toString().includes(layer.versionId));
  }
 }
}

async function checkComponent(f,directory,index){
 const layer=f.project.pages[index].instances[1];
 const version=f.project.versions.find(item=>item.id===layer.versionId);
 const exported=await readFile(join(directory,'assets','close-button.png'));
 const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 assert.equal(version.canvasDelivery.sha256,digest(f.components[index]));
 assert.equal(digest(exported),version.sha256);
 assert.deepEqual([exported.readUInt32BE(16),exported.readUInt32BE(20)],index?[160,96]:[144,80]);
 if(index)assert.deepEqual(exported,f.components[index]);
}

test('重开批次后按所选界面独立交付同名组件的装配版本，保留原审核摘要',async t=>{
 const f=await fixture(t),pageIds=f.pages.slice(0,2);
 const unsaved=await f.projectPost('text',{pageId:pageIds[1],content:'独立可编辑文案'});
 const {exportId}=await f.ok('start',{operationId:f.operationId,pageIds,revision:unsaved.revision,includeOriginals:true});
 for(const [index,pageId] of pageIds.entries()){
  const snapshot=await f.ok('prepare-page',{exportId,pageId});
  assert.equal(snapshot.layout.pageId,pageId);
  assert.equal(snapshot.layout.layers[1].asset,'assets/close-button.png');
  const fonts=index?[{instanceId:snapshot.layout.layers[2].id,fontFamily:'sans-serif',available:true}]:[];
  await f.ok('write-page',{exportId,pageId,png:f.png.toString('base64'),fonts});
 }
 const result=await f.ok('finish',{exportId});
 assert.deepEqual(result.pages.map(page=>page.pageId),pageIds);
 assert.deepEqual((await readdir(result.directory)).sort(),['manifest.json',...result.pages.map(page=>page.folder)].sort());
 assert.equal(new Set(result.pages.map(page=>page.folder.toLowerCase())).size,2);
 for(const [index,page] of result.pages.entries()){
  const directory=join(result.directory,page.folder);
  await checkComponent(f,directory,index);
  assert.deepEqual(await readFile(join(directory,'preview.png')),f.png);
  const layout=JSON.parse(await readFile(join(directory,'layout.json'),'utf8'));
  assert.equal(layout.pageId,pageIds[index]);assert.equal(layout.pageName,'同名界面');
  assert.deepEqual(await readFile(join(directory,layout.layers[0].asset)),f.sources[index]);
  const original=layout.assets.find(asset=>asset.path===layout.layers[0].asset).original;
  assert.deepEqual(await readFile(join(directory,original.path)),f.sources[index]);
  assert.equal(layout.layers[1].version.id,f.project.pages[index].instances[1].versionId);
  assert.equal(layout.layers[1].x,10+index);assert.equal(layout.layers[1].z,1);
  if(index)assert.equal(layout.layers[2].content,'独立可编辑文案');
 }
 const persisted=JSON.parse(await readFile(join(dirname(dirname(result.directory)),'project.json'),'utf8'));
 assert.equal(persisted.pages[1].instances[2].content,'独立可编辑文案');
 await f.ok('open',{exportId});assert.deepEqual(f.opened,[result.directory]);
 const forged=await f.call('open',{exportId:randomUUID(),directory:dirname(result.directory)});
 assert.equal(forged.status,404);assert.equal(f.opened.length,1);
 assert.equal(basename(result.directory),exportId);
});

test('总览显示实际勾选范围，生成期间变动的界面可进入处理并返回原选择重试',async t=>{
 const f=await fixture(t),url=new URL(f.origin()),[first,second,unselected]=f.pages;
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId:f.projectId,pageId:first,canvasBatch:f.operationId}))url.searchParams.set(key,value);
 const editor=await openEditorPage({origin:url.href,previewPng:f.png.toString('base64')}),{$}=editor;
 t.after(()=>editor.dispose());
 const control=id=>'#canvas-batch-export-check-'+id,generate='#canvas-batch-export-run';
 assert.equal($(generate)?.disabled,true);
 assert.equal($('#canvas-batch-items').querySelectorAll('input').length,3,'复用原图的别名对应同一个导出勾选');
 await editor.click('#canvas-batch-export-all');
 for(const pageId of [first,second,unselected])assert.equal($(control(pageId)).checked,true);
 $(control(unselected)).checked=false;$(control(unselected)).onchange();
 assert.match($(generate).textContent,/2/);
 const pause=editor.delayNextResponse({path:f.projectPath+'/canvas-batch-exports/prepare-page'});
 const pending=editor.click(generate);
 await pause.arrived;
 try{await f.projectPost('rename-page',{pageId:second,name:'核对后的界面'});}finally{pause.release();}
 await pending;
 assert.match($('#canvas-batch-export-feedback').textContent,/已变化/);
 const fix='#canvas-batch-export-fix-'+second;
 assert.match($(fix).textContent,/同名界面/);
 assert.equal($('#canvas-batch-export-fix-'+first),null);
 await editor.click(fix);
 assert.equal($('#canvas-batch-overview').hidden,true);
 assert.equal(editor.location.searchParams.get('pageId'),second);
 await editor.click('#canvas-batch-button');
 assert.equal($('#canvas-batch-overview').hidden,false);
 assert.equal($(control(first)).checked,true);assert.equal($(control(second)).checked,true);assert.equal($(control(unselected)).checked,false);
 await editor.click(generate);
 assert.match($('#canvas-batch-export-feedback').textContent,/已导出 2 个界面/);
 await editor.click('#canvas-batch-export-open');
 const [directory]=f.opened,receipt=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
 assert.deepEqual(receipt.pages.map(page=>page.pageId),[first,second]);
 assert.deepEqual(receipt.pages.map(page=>page.pageName),['同名界面','核对后的界面']);
 await editor.click('#canvas-batch-close');
 assert.equal($('#canvas-batch-overview').hidden,true);
 assert.equal(editor.location.searchParams.get('pageId'),second);
});

test('上一交付在单页写入失败或已暂存页面变化后仍完整，可重试同一批选择',async t=>{
 const f=await fixture(t),pageIds=f.pages.slice(0,2);
 const start=async revision=>(await f.ok('start',{operationId:f.operationId,pageIds,revision})).exportId;
 const input=(exportId,pageId)=>({exportId,pageId,png:f.png.toString('base64'),fonts:[]});
 async function writePage(exportId,pageId){
  await f.ok('prepare-page',{exportId,pageId});await f.ok('write-page',input(exportId,pageId));
 }
 const initial=await start(f.project.revision);
 for(const pageId of pageIds)await writePage(initial,pageId);
 const original=await f.ok('finish',{exportId:initial}),root=dirname(original.directory);
 const failed=await start(f.project.revision);
 await writePage(failed,pageIds[0]);await f.ok('prepare-page',{exportId:failed,pageId:pageIds[1]});
 const staging=(await readdir(root)).find(name=>name.includes(failed));
 await mkdir(join(root,staging,original.pages[1].folder,'程序实现说明.md'),{recursive:true});
 const writeError=await f.call('write-page',input(failed,pageIds[1]));
 assert.equal(writeError.status,500);
 assert.deepEqual(writeError.value.batchExportPages.map(page=>page.pageId),[pageIds[1]]);
 assert.deepEqual(await readdir(root),[initial]);

 const stale=await start(f.project.revision);
 for(const pageId of pageIds)await writePage(stale,pageId);
 const latest=await f.projectPost('rename-page',{pageId:pageIds[0],name:'修订版'});
 const staleResult=await f.call('finish',{exportId:stale});
 assert.equal(staleResult.status,409);
 assert.deepEqual(staleResult.value.batchExportPages.map(page=>page.pageId),[pageIds[0]]);
 assert.deepEqual(await readdir(root),[initial]);

 const retried=await start(latest.revision);
 await writePage(retried,pageIds[0]);
 await f.projectPost('rename-page',{pageId:f.pages[2],name:'未选界面修改'});
 await writePage(retried,pageIds[1]);
 const delivered=await f.ok('finish',{exportId:retried});
 await checkBatch(original);
 await checkBatch(delivered);
 assert.deepEqual(delivered.pages.map(page=>page.pageId),pageIds);
 assert.deepEqual(await f.ok('finish',{exportId:retried}),delivered,'发布回执可在响应中断后恢复');
 for(const [index,page] of original.pages.entries()){
  const path=join(original.directory,page.folder);
  await checkComponent(f,path,index);
  assert.deepEqual(await readFile(join(path,'preview.png')),f.png);
  assert.equal(JSON.parse(await readFile(join(path,'layout.json'),'utf8')).pageName,'同名界面');
 }
});

test('最终发布等待工程在途保存并核对其间发生的所选页面编辑',async t=>{
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 let block=false;
 const f=await fixture(t,{projectFileIO:{async writeFile(path,content){
  if(block){entered.resolve();await release.promise;}
  await writeFile(path,content);
 }}});
 const pageId=f.pages[0],pageIds=[pageId];
 const {exportId}=await f.ok('start',{operationId:f.operationId,pageIds,revision:f.project.revision});
 await f.ok('prepare-page',{exportId,pageId});
 await f.ok('write-page',{exportId,pageId,png:f.png.toString('base64'),fonts:[]});
 block=true;
 const save=f.projectPost('save',{});
 await entered.promise;
 const finish=f.call('finish',{exportId});
 try{
  assert.equal(await Promise.race([finish.then(()=> 'published'),delay(200,'waiting')]),'waiting');
  await f.projectPost('text',{pageId,content:'发布前新增文字'});
 }finally{block=false;release.resolve();await save;}
 const result=await finish;
 assert.equal(result.status,409);
 assert.deepEqual(result.value.batchExportPages.map(page=>page.pageId),pageIds);
 assert.equal((await f.call('open',{exportId})).status,404);
 await f.projectPost('save',{});
 const reopened=await f.projectPost('open',{});
 assert.equal(reopened.pages[0].instances.at(-1).content,'发布前新增文字');
});

test('已有页面的组件批次总览可勾选并交付页面，范围外页面被拒绝',async t=>{
 const f=await fixture(t),[first,second,outside]=f.pages,batchId=randomUUID();
 await f.canvasPost('component-batches/prepare',{projectId:f.projectId,batchId,selections:[{pageId:first},{pageId:second}]});
 const url=new URL(f.origin());
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId:f.projectId,pageId:first,canvasComponentBatch:batchId}))
  url.searchParams.set(key,value);
 const editor=await openEditorPage({origin:url.href,previewPng:f.png.toString('base64')}),{$}=editor;
 t.after(()=>editor.dispose());
 const check=id=>$('#canvas-component-batch-export-check-'+id);
 assert.ok(check(first));assert.ok(check(second));assert.equal(check(outside),null);
 const run='#canvas-component-batch-export-run';
 assert.equal($(run).disabled,true);
 check(second).checked=true;check(second).onchange();
 await editor.click(run);
 assert.match($('#canvas-component-batch-export-feedback').textContent,/已导出 1 个界面/);
 await editor.click('#canvas-component-batch-export-open');
 const [directory]=f.opened,receipt=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
 assert.deepEqual(receipt.pages.map(page=>page.pageId),[second]);
 await checkComponent(f,join(directory,receipt.pages[0].folder),1);
 const rejected=await f.call('start',{operationId:batchId,batchKind:'component',pageIds:[outside],revision:f.project.revision});
 assert.equal(rejected.status,409);
});

test('素材与参考可保存组件显示名，原组件、实例和导出英文文件名保持关联',async t=>{
 const f=await fixture(t),pageId=f.pages[0],instance=f.project.pages[0].instances[1];
 const version=f.project.versions.find(v=>v.id===instance.versionId),componentId=version.componentId;
 const {exportId}=await f.ok('start',{operationId:f.operationId,pageIds:[pageId],revision:f.project.revision});
 const url=new URL(f.origin());
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId:f.projectId,pageId}))url.searchParams.set(key,value);
 const editor=await openEditorPage({origin:url.href}),{$}=editor;
 t.after(()=>editor.dispose());
 await editor.click('#assets-button');
 const name='#library-display-name-'+componentId,save='#library-save-name-'+componentId;
 assert.equal($(name)?.value,'关闭按钮');
 $(name).value=' ';await editor.click(save);
 assert.match($('#assets-status').textContent,/1 至 120 字/);
 $(name).value='右上关闭';await editor.click(save);
 assert.match($('#assets-status').textContent,/已保存组件显示名/);
 assert.match($('#library-version-'+version.id).querySelector('span').textContent,/右上关闭/);
 await editor.click('#assets-back');
 const persisted=await f.projectPost('open',{});
 assert.equal(persisted.components.find(c=>c.id===componentId).displayName,'右上关闭');
 assert.equal(persisted.components.find(c=>c.id===componentId).name,'关闭按钮');
 assert.deepEqual(persisted.pages[0].instances[1],instance);
 assert.deepEqual(persisted.versions.find(v=>v.id===version.id),version);
 const snapshot=await f.ok('prepare-page',{exportId,pageId});
 assert.equal(snapshot.layout.layers[1].asset,'assets/close-button.png');
 await f.ok('cancel',{exportId});
});
