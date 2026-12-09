import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {labeledPng} from '../../test-support/labeled-png.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-materials-'))),projects=join(root,'projects');
 const original=join(root,'原素材'),destination=join(root,'搬移后');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await mkdir(join(original,'子目录'),{recursive:true});
 const bytes=label=>labeledPng(png,label);
 await Promise.all(['原图.png','变更.png','缺失.png','子目录/原图.png'].map(name=>
  writeFile(join(original,name),bytes(name.endsWith('原图.png')?'same':name))));
 let server,origin,token;
 async function launch(){
  ({server,origin}=await startTestServer(()=>createEditorServer({root:projects})));
  token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 }
 async function close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 await launch();
 async function request(path,body){
  return fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'x-layerscene-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
 }
 async function ok(path,body){
  const res=await request(path,body),value=await res.json();
  assert.equal(res.status,200,JSON.stringify(value));return value;
 }
 const intake='/api/canvas/image-batches',operationId=randomUUID(),batch=intake+'/'+operationId;
 await ok(intake+'/prepare',{operationId,createProject:true,directory:original,recursive:true,directoryStates:[
  {relativePath:'原图.png',businessState:'可领取'},{relativePath:'子目录/原图.png',businessState:'已领取'}
 ]});
 const imported=await ok(batch+'/start',{});
 const {projectId}=imported,projectPath='/api/projects/'+projectId,params='?projectId='+projectId;
 const members=Object.fromEntries(imported.items.map(item=>[item.relativePath,item]));
 async function move(){
  await rename(original,destination);
  await Promise.all([writeFile(join(destination,'变更.png'),bytes('new')),rm(join(destination,'缺失.png')),
   writeFile(join(destination,'新增甲.png'),bytes('add-a')),writeFile(join(destination,'新增乙.png'),bytes('add-b'))]);
 }
 return {original,destination,projectId,projectPath,params,intake,batch,imported,members,move,request,ok,bytes,
  origin:()=>origin,restart:async()=>{await close();await launch();}};
}

test('迁移前确认摘要和业务状态，迁移后重开同一界面和工程内素材',async t=>{
 const f=await fixture(t),raw=f.members['原图.png'],claimed=f.members['子目录/原图.png'];
 assert.notEqual(raw.pageId,claimed.pageId);
 const adoptedBytes=f.bytes('adopted component');
 const withComponent=await f.ok(f.projectPath+'/import',{pageId:raw.pageId,name:'已采用组件',png:adoptedBytes.toString('base64')});
 const adopted=withComponent.versions.at(-1);
 await f.ok(f.projectPath+'/text',{pageId:raw.pageId,content:'可继续编辑的文字'});
 const before=await f.ok(f.projectPath+'/save',{});
 await f.move();
 const context=()=>f.ok('/api/canvas/context'+f.params+'&pageId='+raw.pageId);
 const offline=await f.ok(f.projectPath+'/open',{});
 assert.deepEqual(offline.pages,before.pages);
 assert.equal(adopted.originalFile,`assets/${adopted.id}.png`);
 const asset=()=>f.request(f.projectPath+'/assets/'+adopted.id);
 assert.deepEqual(Buffer.from(await (await asset()).arrayBuffer()),adoptedBytes);
 const image=await f.request(f.projectPath+'/image-import-source/'+f.imported.batchId+'?itemId='+raw.id);
 assert.equal(image.status,200);
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),f.bytes('same'));
 const preview=await f.ok(f.batch+'/relocate-preview',{projectId:f.projectId,directory:f.destination});
 assert.deepEqual(Object.fromEntries(preview.items.map(i=>[i.relativePath,i.availability])),
  {'原图.png':'available','变更.png':'changed','缺失.png':'missing','子目录/原图.png':'available'});
 assert.deepEqual(preview.items.filter(i=>i.availability==='available').map(i=>[i.businessState,i.pageId,i.sha256]).sort(),
  [['可领取',raw.pageId,raw.sha256],['已领取',claimed.pageId,claimed.sha256]].sort());
 assert.deepEqual(preview.pending.map(i=>i.relativePath).sort(),['新增乙.png','新增甲.png']);
 assert.equal((await context()).page.sourcePath,join(f.original,'原图.png'));
 const relocated=await f.ok(f.batch+'/relocate',{projectId:f.projectId,relocationId:preview.id});
 assert.equal(relocated.id,preview.id);
 await f.restart();
 const reopened=await f.ok(f.projectPath+'/open',{});
 assert.deepEqual(reopened.pages,before.pages);
 assert.deepEqual(reopened.versions,before.versions);
 assert.deepEqual(Buffer.from(await (await asset()).arrayBuffer()),adoptedBytes);
 assert.deepEqual(reopened.imageImport.batches,before.imageImport.batches);
 const state=await f.ok(f.batch+f.params);
 assert.equal(state.source.directory,f.destination);
 assert.equal(state.items.find(i=>i.id===raw.id).filePath,join(f.destination,'原图.png'));
 assert.equal(state.items.find(i=>i.relativePath==='变更.png').pageId,f.members['变更.png'].pageId);
 const page=(await context()).page;
 assert.equal(page.sourcePath,join(f.destination,'原图.png'));
 assert.equal(page.sources[0].originalPath,join(f.original,'原图.png'));
 assert.equal(page.restyleSource.originalPath,page.sourcePath);
 assert.equal(page.restyleSource.id,before.imageImport.batches[0].items.find(i=>i.id===raw.id).referenceId);
 assert.deepEqual(await f.ok(f.batch+'/relocate',{projectId:f.projectId,relocationId:preview.id}),relocated);
 const textLayer=reopened.pages.find(page=>page.id===raw.pageId).instances.find(layer=>layer.type==='text');
 await f.ok(f.projectPath+'/text/'+textLayer.id,{pageId:raw.pageId,content:'重开后继续编辑'});
 await f.ok(f.projectPath+'/save',{});
 await f.restart();
 const continued=await f.ok(f.projectPath+'/open',{});
 assert.equal(continued.pages.find(page=>page.id===raw.pageId).instances.find(layer=>layer.id===textLayer.id).content,'重开后继续编辑');
});

test('搬移后新的组件分析在已核实的原图同级发布清单，旧请求继续核对冻结路径',async t=>{
 const f=await fixture(t),base='/api/canvas/component-observation';
 const target={projectId:f.projectId,pageId:f.members['原图.png'].pageId};
 const original=await f.ok(base+'/prepare',target);
 const markdown='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 底板 | 活动底板 | 透明PNG | panel |\n';
 const listSha256=createHash('sha256').update(markdown).digest('hex');
 await f.move();
 const preview=await f.ok(f.batch+'/relocate-preview',{projectId:f.projectId,directory:f.destination});
 await f.ok(f.batch+'/relocate',{projectId:f.projectId,relocationId:preview.id});
 await f.restart();
 const listPath=join(f.destination,'原图(组件列表).md');
 await writeFile(listPath,markdown);
 assert.equal((await f.request(base+'/publish',{target:original.target,listPath,listSha256})).status,409);
 const fresh=await f.ok(base+'/prepare',target);
 assert.equal(fresh.filePath,join(f.destination,'原图.png'));
 assert.equal(fresh.source.id,original.source.id);
 assert.equal(fresh.source.sha256,original.source.sha256);
 const result=await f.ok(base+'/publish',{target:fresh.target,listPath,listSha256});
 assert.equal(result.filePath,listPath);
 const continued=await f.ok(base+'/prepare',target);
 assert.equal(continued.authorityListPath,listPath);
 assert.equal(continued.listFileStatus,'verified');
 const secondDirectory=f.destination+'再次登记';
 await cp(f.destination,secondDirectory,{recursive:true});
 const again=await f.ok(f.batch+'/relocate-preview',{projectId:f.projectId,directory:secondDirectory});
 await f.ok(f.batch+'/relocate',{projectId:f.projectId,relocationId:again.id});
 assert.equal((await f.ok(base+'/prepare',target)).filePath,join(secondDirectory,'原图.png'));
 const originalReceipt=await f.ok(base+'/publish',{target:continued.target,listPath,listSha256});
 assert.equal(originalReceipt.revisionId,result.revisionId);
 assert.equal(originalReceipt.filePath,listPath);
});

test('原目录移走后已登记清单在经核对位置继续观察、封存和修订',async t=>{
 const f=await fixture(t),base='/api/canvas/component-observation',production='/api/canvas/component-production';
 const context={projectId:f.projectId,pageId:f.members['原图.png'].pageId};
 const prepare=input=>f.ok(base+'/prepare',{...context,...input});
 const relocate=async directory=>{
  const preview=await f.ok(f.batch+'/relocate-preview',{projectId:f.projectId,directory});
  await f.ok(f.batch+'/relocate',{projectId:f.projectId,relocationId:preview.id});
 };
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const authority='原图(组件列表).md',markdown='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 底板 | 包含底板，不包含标题 | 透明PNG | panel |\n';
 const original=await prepare();
 const listSha256=sha(markdown),originalList=join(f.original,authority);
 await writeFile(originalList,markdown);
 const published=await f.ok(base+'/publish',{target:original.target,listPath:originalList,listSha256});
 const frozen=await f.ok(production+'/prepare',context);
 await f.move();
 await relocate(f.destination);
 const movedList=join(f.destination,authority);
 await writeFile(movedList,markdown.replace('包含底板','包含边框'));
 const mismatch=await prepare();
 assert.equal(mismatch.listFileStatus,'changed');
 assert.equal((await f.request(production+'/prepare',context)).status,409);
 await writeFile(movedList,markdown);
 const current=await prepare();
 assert.equal(current.list.id,published.revisionId);
 assert.equal(current.authorityListPath,movedList);
 assert.equal(current.listFileStatus,'verified');
 assert.equal((await f.request(base+'/publish',{target:{...original.target,baseRevisionId:published.revisionId,baseListSha256:listSha256},
  listPath:movedList,listSha256})).status,409);
 await f.ok(base+'/save-position',{...context,sourceVersionId:current.source.id,sourceSha256:current.source.sha256,
  componentRevision:current.list.id,listSha256,observationVersion:current.list.observationVersion,
  componentId:'C01',referenceBBox:[0,0,3,3],evidence:'在迁移后的原图核对了底板位置'});
 const nextFrozen=await f.ok(production+'/prepare',context);
 assert.notEqual(nextFrozen.target.listPath,frozen.target.listPath);
 assert.equal(nextFrozen.target.authorityListPath,movedList);
 assert.equal(sha(await readFile(nextFrozen.target.listPath)),listSha256);
 assert.equal((await f.request(base+'/publish',{target:current.target,listPath:movedList,listSha256,observations:[{
  componentId:'C01',referenceBBox:[1,1,4,4],evidence:'早于新观察的记录',includes:'底板',excludes:'标题',
  status:'observed',observationMethod:'actual-image-review'
 }]})).status,409);
 const revision=await prepare(),backup='原图(组件列表).rev-1.md';
 const revisedMarkdown=markdown.replace('包含底板','包含底板和边框');
 await writeFile(join(f.destination,backup),markdown);
 await writeFile(movedList,revisedMarkdown);
 const revised=await f.ok(base+'/publish',{target:revision.target,listPath:movedList,listSha256:sha(revisedMarkdown),
  backupPath:join(f.destination,backup)});
 const second=f.destination+'再次迁移';
 await rename(f.destination,second);
 await relocate(second);
 const latest=await prepare(),history=await prepare({componentRevision:published.revisionId});
 assert.equal(latest.list.id,revised.revisionId);
 assert.equal(latest.authorityListPath,join(second,authority));
 assert.equal(latest.listFileStatus,'verified');
 assert.equal(history.list.filePath,join(second,backup));
 assert.equal(history.listFileStatus,'verified');
 assert.equal(sha(await readFile(join(second,'.layerscene-component-lists',frozen.target.listPath.split(/[\\/]/).at(-1)))),listSha256);
});

test('画布核对目录变化并仅导入勾选的新增图，原批次仍可逐页定位',async t=>{
 const f=await fixture(t);
 await f.move();
 const url=new URL(f.origin());
 url.searchParams.set('canvas',randomUUID());url.searchParams.set('projectId',f.projectId);
 url.searchParams.set('pageId',f.members['原图.png'].pageId);
 const editor=await openEditorPage({origin:url.href}),{$}=editor;
 t.after(()=>editor.dispose());
 assert.ok($('#project-more').contains($('#canvas-materials')));
 $('#project-more').open=true;
 $('#canvas-materials').open=true;
 const originalLink=$('#canvas-materials-sources').querySelector('a');
 assert.equal(originalLink.textContent,'打开原文件');
 const asset=await f.request(originalLink.href);
 assert.equal(asset.status,200);
 assert.deepEqual(Buffer.from(await asset.arrayBuffer()),f.bytes('same'));
 await editor.click('#canvas-materials-relocate');
 assert.equal($('#canvas-batch-relocate-fields').hidden,false);
 $('#canvas-batch-relocate-directory').value=f.destination;
 await editor.click('#canvas-batch-relocate-preview');
 assert.match($('#canvas-batch-relocate-summary').textContent,/一致 2.*变更 1.*缺失 1.*待纳入 2/);
 const previewRows=$('#canvas-batch-relocate-items').children;
 assert.ok(previewRows.some(row=>row.dataset.pageId===f.members['变更.png'].pageId&&row.querySelector('button')));
 await editor.click('#canvas-batch-relocate-confirm');
 assert.match($('#canvas-batch-feedback').textContent,/已保存/);
 const pending=$('#canvas-batch-pending-items').children;
 assert.equal(pending.length,2);
 assert.ok(pending.every(row=>!row.querySelector('input').checked));
 const chosen=pending.find(row=>row.dataset.relativePath==='新增甲.png');
 chosen.querySelector('input').checked=true;
 chosen.querySelector('input').onchange();
 chosen.querySelectorAll('input')[1].value='联调';
 await editor.click('#canvas-batch-include-selected');
 assert.equal($('#canvas-batch-items').children.length,1);
 await editor.click('#canvas-batch-start');
 assert.match($('#canvas-batch-summary').textContent,/新建 1/);
 const reopened=await f.ok(f.projectPath+'/open',{});
 assert.equal(reopened.pages.length,5);
 assert.equal(reopened.pages.find(page=>page.name==='新增甲').businessState,'联调');
 const state=await f.ok(f.batch+f.params);
 assert.equal(state.items.length,4);
 assert.deepEqual(state.pending.map(item=>item.relativePath),['新增乙.png']);
 const target=$('#canvas-batch-folder-history');
 target.value=f.imported.operationId;
 await target.onchange();
 await editor.click('#canvas-batch-page-'+f.members['变更.png'].id);
 assert.equal($('#canvas-batch-overview').hidden,true);
 assert.equal(editor.location.searchParams.get('pageId'),f.members['变更.png'].pageId);
 assert.match($('#canvas-materials-sources').children[0].textContent,/原文件已变化/);
 const movedAgain=f.destination+'-再次搬移';
 await rename(f.destination,movedAgain);
 const preview=await f.ok(f.batch+'/relocate-preview',{projectId:f.projectId,directory:movedAgain});
 assert.equal(preview.fromDirectory,f.destination);
 assert.equal(preview.items.find(item=>item.relativePath==='新增甲.png').businessState,'联调');
 assert.deepEqual(preview.pending.map(item=>item.relativePath),['新增乙.png']);
});

test('目录核对失效时保留原位置和范围，重新核对后可保存',async t=>{
 const f=await fixture(t);
 await f.move();
 const prepare=()=>f.ok(f.batch+'/relocate-preview',{projectId:f.projectId,directory:f.destination});
 const confirm=id=>f.request(f.batch+'/relocate',{projectId:f.projectId,relocationId:id});
 const preview=await prepare();
 await writeFile(join(f.destination,'原图.png'),f.bytes('changed since preview'));
 assert.equal((await confirm(preview.id)).status,409);
 assert.equal((await f.ok(f.batch+f.params)).source.directory,f.original);
 const next=await prepare();
 assert.equal(next.items.find(item=>item.relativePath==='原图.png').availability,'changed');
 assert.equal((await confirm(next.id)).status,200);
 const state=await f.ok(f.batch+f.params);
 assert.equal(state.items.find(item=>item.relativePath==='原图.png').filePath,null);
});
