import test from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, rename, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide, openImageImportBatch } from '../../test-support/editor-page.js';
import { solidPng } from '../../test-support/alpha-continuation-fixture.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { createWorkflowRuntime } from '../../src/editor/component-runtime.js';

async function fixture(t,componentOptions={},size={width:1280,height:720}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-batch-'));
 const envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,componentOptions,codex:{
  routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){envelopes.push(envelope);return {};}}
 }}));
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const html=await (await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
 const call=async(path,body,signal)=>{const r=await fetch(origin+path,{signal,method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=r.headers.get('content-type')?.startsWith('image/')?Buffer.from(await r.arrayBuffer()):await r.json();if(!r.ok)throw Object.assign(new Error(result.error),{status:r.status});return result;};
 const project=await call('/api/projects',{name:'批量测试',...size});
 return {call,project,root,origin,envelopes,base:`/api/projects/${project.id}`,png:await readFile(new URL('../fixtures/panel.png',import.meta.url))};
}

test('旧素材库单图作为原图时，改名的单图和整批导入复用同一个界面',async t=>{
 const f=await fixture(t),pageId=f.project.pages[0].id;
 await f.call(f.base+'/import',{pageId,name:'原图',png:f.png.toString('base64')});
 await f.call(f.base+'/save',{});
 await f.call(f.base+'/open',{});
 const directory=join(f.root,'sources');await mkdir(directory);
 const filePath=join(directory,'改名后的原图.png');await writeFile(filePath,f.png);
 const single=await f.call('/api/canvas/single-image',{projectId:f.project.id,operationId:randomUUID(),filePath});
 assert.equal(single.pageId,pageId);
 assert.equal(single.status,'reused');
 const base='/api/canvas/image-batches';
 const operationId=randomUUID();
 await f.call(base+'/prepare',{projectId:f.project.id,operationId,directory});
 const batch=await f.call(base+'/'+operationId+'/start',{projectId:f.project.id});
 assert.deepEqual(batch.items.map(item=>[item.status,item.pageId]),[['reused',pageId]]);
 assert.deepEqual((await f.call(f.base)).pages.map(page=>page.id),[pageId]);
});

test('导入竖图时独立设置图层与横版画布，生图使用画布尺寸和原始 PNG',async t=>{
 const f=await fixture(t,{}, {width:720,height:1280}),png=solidPng(600,900);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 const picker=$('#page-source-file');picker.click=()=>{};
 await page.click('#workspace-import-image');
 picker.files=[{name:'竖版.png',size:png.length,png:png.toString('base64')}];
 await picker.onchange();
 assert.equal($('#image-import-options')?.hidden,false);
 assert.match($('#image-size-source').textContent,/600 × 900/);
 assert.equal((await f.call(f.base)).pages[0].instances.length,0);
 await page.click('#image-size-swap');
 $('#image-size-layer-mode').value='fit';$('#image-size-layer-mode').onchange();
 await page.click('#image-size-apply');
 let current=await f.call(f.base);
 const {width,height,instances:[layer]}=current.pages[0],source=current.referencePlanning.references[0];
 assert.deepEqual([width,height,layer.x,layer.y,layer.width,layer.height],[1280,720,0,0,480,720]);
 assert.deepEqual(await f.call(f.base+'/references/'+source.id),png);
 assert.deepEqual(await f.call(f.base+'/assets/'+layer.versionId),png);
 const [undo,redo]=$('#history-actions').querySelectorAll('button');
 await undo.onclick();assert.equal((await f.call(f.base)).pages[0].width,720);
 await redo.onclick();assert.equal((await f.call(f.base)).pages[0].width,1280);
 await page.click('#visual-button');
 $('#visual-layout-control').value='change';$('#visual-layout-control').onchange();
 $('#visual-requirements').value='重排为横版，保留功能，采用暗铜材质';
 await page.click('#visual-generate-one');
 const sent=f.envelopes[0]?.context;
 assert.deepEqual([sent?.input.width,sent?.input.height],[1280,720],$('#visual-status').textContent);
 assert.match(sent.parameters.prompt,/目标画布比例按 1280 × 720/);
 assert.equal(sent.structureReference.sha256,source.sha256);
 assert.deepEqual([sent.structureReference.width,sent.structureReference.height],[600,900]);
 current=await f.call(f.base+'/open',{});
 assert.deepEqual([current.pages[0].width,current.pages[0].height],[1280,720]);
});

test('已导入界面可单独调整画布，自定义追加图层时可取消或核对无效尺寸',async t=>{
 const f=await fixture(t);
 const {project}=await f.call(f.base+'/references',{pageId:f.project.pages[0].id,canvasAction:'append',name:'原图.png',png:f.png.toString('base64')});
 const source=project.referencePlanning.references[0],oldLayer=project.pages[0].instances[0];
 const page=await openEditorPage({origin:f.origin,projectId:project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#page-resize-button');await page.click('#image-size-swap');await page.click('#image-size-apply');
 assert.match(page.canvasSize(),/720 × 1280/,$('#image-size-error').textContent);
 assert.deepEqual((await f.call(f.base)).pages[0].instances,[oldLayer]);
 assert.equal($('#image-import-options').hidden,true);
 const picker=$('#page-source-file');picker.click=()=>{};
 const choose=async()=>{
  if($('#canvas-layer-tools').hidden)await page.click('#canvas-edit-toggle');
  assert.equal($('#canvas-layer-tools').hidden,false);
  await page.click('#workspace-import-image');
  picker.files=[{name:'素材.png',size:f.png.length,png:f.png.toString('base64')}];await picker.onchange();
  assert.equal($('#image-size-title').textContent,'导入图片图层');
  assert.match($('#image-size-source').textContent,/原图 · 素材.png/);
 };
 await choose();await page.key('Escape');
 assert.equal($('#image-import-options').hidden,true);
 assert.equal(page.document.activeElement?.id,'workspace-import-image');
 assert.equal((await f.call(f.base)).pages[0].instances.length,1);
 await choose();
 $('#image-size-layer-mode').value='custom';$('#image-size-layer-mode').onchange();
 $('#image-size-layer-width').value='0';$('#image-size-layer-height').value='300';
 await page.click('#image-size-apply');
 assert.match($('#image-size-error').textContent,/图层宽高/);
 assert.equal((await f.call(f.base)).pages[0].instances.length,1);
 $('#image-size-layer-width').value='200';
 await page.click('#image-size-apply');
 const reopened=await f.call(f.base+'/open',{}),{width,height,instances}=reopened.pages[0];
 assert.deepEqual(reopened.pages.map(page=>page.id),[project.pages[0].id]);
 assert.deepEqual([width,height],[720,1280]);
 assert.deepEqual(instances[0],oldLayer);
 assert.deepEqual([instances[1].width,instances[1].height],[200,300]);
 assert.deepEqual(reopened.referencePlanning.references,[source]);
 assert.deepEqual(await f.call(f.base+'/assets/'+instances[1].versionId),f.png);
});

test('批量导入可选统一横版画布并分别等比适配图层，重试和批量创作沿用所选尺寸',async t=>{
 const f=await fixture(t),portrait=solidPng(600,900),landscape=solidPng(900,600);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#project-restyle-button');
 $('#batch-import-files').files=[['竖图.png',portrait],['横图.png',landscape],['坏图.png',Buffer.from('broken')]].map(([name,bytes])=>({name,size:bytes.length,png:bytes.toString('base64')}));
 await $('#batch-import-files').onchange();
 await page.click('#batch-import-back');await page.click('#project-restyle-button');
 $('#batch-import-settings').open=true;
 const canvas=$('#batch-import-canvas-mode'),layerMode=$('#batch-import-layer-mode');
 assert.ok(canvas&&layerMode,'批量选择图片后应能分别设置画布和图层尺寸');
 assert.equal(canvas.value,'original');assert.equal(layerMode.value,'original');
 canvas.value='custom';canvas.onchange();
 $('#batch-import-canvas-width').value='0';$('#batch-import-canvas-height').value='720';
 layerMode.value='fit';layerMode.onchange();
 await page.click('#batch-import-only');assert.match($('#batch-import-status').textContent,/画布宽高/);
 assert.equal((await f.call(f.base+'/image-import-batches')).batches.length,0);
 $('#batch-import-canvas-width').value='1280';await page.click('#batch-import-only');
 const initial=await f.call(f.base),[batch]=initial.imageImport.batches,[vertical,horizontal,bad]=batch.items;
 assert.deepEqual(batch.items.map(item=>item.status),['imported','imported','failed']);
 const dimensions=(project,item)=>{const p=project.pages.find(value=>value.id===item.pageId);const [layer]=p.instances;return [p.width,p.height,layer.x,layer.y,layer.width,layer.height];};
 assert.deepEqual(dimensions(initial,vertical),[1280,720,0,0,480,720]);
 assert.deepEqual(dimensions(initial,horizontal),[1280,720,0,0,1080,720]);
 assert.deepEqual(await f.call(f.base+'/image-import-source/'+batch.id+'?itemId='+vertical.id),portrait);
 assert.deepEqual(await f.call(f.base+'/references/'+horizontal.referenceId),landscape);
 const repair=solidPng(400,800),retried=await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:bad.id,base64:repair.toString('base64')});
 assert.deepEqual(dimensions(retried.project,retried.item),[1280,720,0,0,360,720]);
 const repeated=await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:bad.id,base64:repair.toString('base64')});
 assert.equal(repeated.item.pageId,retried.item.pageId);
 const reopened=await f.call(f.base+'/open',{});
 assert.deepEqual(dimensions(reopened,vertical),[1280,720,0,0,480,720]);
 await page.click('#batch-import-page-'+vertical.id);
 assert.equal($('#workflow-panel').hidden,true);assert.match(page.canvasSize(),/1280 × 720/);assert.ok($('.instance'));
 await f.call(f.base+'/batch-visual/settings',{batchId:batch.id,settings:{visualRequirements:'重排为横版',creationControls:{style:'change',layout:'change',layoutRequirements:'重排为横版'},scope:'当前界面视觉稿',maxCalls:1,stopCondition:'一份返回即停止'}});
 const {review}=await f.call(f.base+'/batch-visual/review',{batchId:batch.id,itemIds:[vertical.id],mode:'direct'});
 assert.deepEqual([review.members[0].input.width,review.members[0].input.height],[1280,720]);
 const extra=solidPng(420,610);
 await page.click('#project-restyle-button');
 $('#batch-import-files').files=[{name:'自定义图层.png',size:extra.length,png:extra.toString('base64')}];
 await $('#batch-import-files').onchange();
 assert.equal(canvas.disabled,false);assert.equal(layerMode.disabled,false);
 canvas.value='original';canvas.onchange();layerMode.value='custom';layerMode.onchange();
 $('#batch-import-layer-width').value='200';$('#batch-import-layer-height').value='300';
 await page.click('#batch-import-only');
 const current=await f.call(f.base),custom=current.imageImport.batches[1].items[0];
 assert.deepEqual(dimensions(current,custom),[420,610,0,0,200,300]);
 assert.equal(f.envelopes.length,0);
});

test('批量导入同批相同原字节只保留第一张，成功和跳过项均可幂等重传',async t=>{
 const {call,project,root,base,png}=await fixture(t);
 const input={operationId:'import-one',sourceKind:'files',entries:[{id:'one',name:'奖励.png',relativePath:'奖励.png',size:png.length},{id:'two',name:'奖励.png',relativePath:'奖励.png',size:png.length}]};
 const started=await call(base+'/image-import-batches',input);
 const first=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'one',base64:png.toString('base64')});
 assert.equal(first.item.status,'imported');assert.equal(first.project.pages.length,2);assert.equal(first.project.pages[1].name,'奖励');
 assert.equal(first.project.pages[1].instances.length,0);
 assert.deepEqual(await call(`${base}/image-import-source/${started.batch.id}?itemId=one`),png);
 const replay=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'one',base64:png.toString('base64')});
 assert.equal(replay.item.pageId,first.item.pageId);assert.equal(replay.project.pages.length,2);
 const references=join(root,project.id,'references'),files=await readdir(references);
 const secondInput={batchId:started.batch.id,itemId:'two',base64:png.toString('base64')};
 const second=await call(base+'/image-import-items',secondInput);
 assert.equal(second.item.status,'skipped-duplicate');
 assert.deepEqual(second.item.duplicateOf,{batchId:started.batch.id,itemId:'one',relativePath:'奖励.png',pageId:first.item.pageId,pageName:'奖励'});
 assert.equal(second.item.sha256,first.item.source.sha256);
 assert.deepEqual(second.project.pages,first.project.pages);
 assert.deepEqual(second.project.referencePlanning.references,first.project.referencePlanning.references);
 assert.deepEqual(await readdir(references),files);
 assert.deepEqual((await call(base+'/image-import-items',secondInput)).item,second.item);
 await assert.rejects(call(base+'/image-import-items',{...secondInput,base64:Buffer.from('other').toString('base64')}),{status:409});
 await assert.rejects(call(`${base}/image-import-source/${started.batch.id}?itemId=two`),{status:409});
 const again=await call(base+'/image-import-batches',input);assert.equal(again.batch.id,started.batch.id);
 const opened=await call(base+'/open',{});assert.equal(opened.imageImport.batches[0].items[0].pageId,first.item.pageId);
 assert.deepEqual(opened.imageImport.batches[0].items[1],second.item);
});

test('跨批按原字节识别改名或换目录的图片，同名不同图和删除后重导均可建立界面',async t=>{
 const {call,base,png}=await fixture(t);
 const anotherPng=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 const start=(operationId,entries)=>call(base+'/image-import-batches',{operationId,sourceKind:'folder',
  entries:entries.map(([id,relativePath,bytes])=>({id,name:relativePath.split('/').at(-1),relativePath,size:bytes.length}))});
 const upload=(batchId,itemId,bytes)=>call(base+'/image-import-items',{batchId,itemId,base64:bytes.toString('base64')});
 const original=await start('original',[['one','旧目录/奖励.png',png]]);
 const first=await upload(original.batch.id,'one',png);
 await call(base+'/open',{});
 const next=await start('next',[['renamed','新目录/改名.png',png],['same-name','新目录/奖励.png',anotherPng]]);
 const duplicate=await upload(next.batch.id,'renamed',png);
 assert.equal(duplicate.item.status,'skipped-duplicate');
 assert.deepEqual(duplicate.item.duplicateOf,{batchId:original.batch.id,itemId:'one',relativePath:'旧目录/奖励.png',
  pageId:first.item.pageId,pageName:'奖励'});
 assert.deepEqual(duplicate.project.pages,first.project.pages);
 const distinct=await upload(next.batch.id,'same-name',anotherPng);
 assert.equal(distinct.item.status,'imported');
 assert.deepEqual(distinct.project.pages.map(page=>page.name),['页面 1','奖励','奖励']);
 assert.notEqual(distinct.item.source.sha256,first.item.source.sha256);

 await call(base+'/delete-page',{operationId:'remove-original',pageId:first.item.pageId,revision:distinct.project.revision});
 assert.equal((await upload(next.batch.id,'renamed',png)).item.status,'skipped-duplicate');
 assert.equal((await upload(original.batch.id,'one',png)).item.pageId,first.item.pageId);
 const resumed=await start('after-delete',[['returning','回收的素材/重导.png',png]]);
 const reimported=await upload(resumed.batch.id,'returning',png);
 assert.equal(reimported.item.status,'imported');
 assert.notEqual(reimported.item.pageId,first.item.pageId);
 assert.deepEqual(reimported.project.pages.map(page=>page.id),[first.project.pages[0].id,distinct.item.pageId,reimported.item.pageId]);
});

test('批量导入跳过现有界面单张导入的原图，其他图层照常导入，删页后可重导原图',async t=>{
 const {call,base,png,origin,project,root}=await fixture(t);
 const page=await openEditorPage({origin,projectId:project.id}),{$}=page;t.after(()=>page.dispose());
 const pageId=project.pages[0].id,other=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 const picker=$('#page-source-file');picker.click=()=>{};
 for(const [name,bytes] of [['4-战役.png',png],['额外图层.png',other]]){
  await page.click('#workspace-import-image');
  picker.files=[{name,size:bytes.length,png:bytes.toString('base64')}];
  await picker.onchange();await page.idle();
  await page.click('#image-size-apply');
 }
 assert.match($('#page-source-summary').textContent,/当前原图.*4-战役\.png/);
 assert.match(page.currentPageLabel(),/^4-战役 ·/);
 await page.click('#rename-page-button');
 const renameForm=$('#page-rename-form');renameForm.elements.name.value='战役界面';
 await renameForm.onsubmit({preventDefault(){},target:renameForm});await page.idle();
 assert.equal(renameForm.hidden,true,$('#notice').textContent);
 assert.match(page.currentPageLabel(),/^战役界面 ·/);
 assert.equal((await call(base)).pages[0].id,pageId);
 await page.click('#save-button');
 const original=await call(base+'/open',{}),references=join(root,project.id,'references'),files=await readdir(references);
 assert.equal(original.pages[0].name,'战役界面');
 const start=(operationId,items)=>call(base+'/image-import-batches',{operationId,sourceKind:'folder',
  entries:items.map(([id,name,bytes])=>({id,name,relativePath:'另一目录/'+name,size:bytes.length}))});
 const upload=(batch,itemId,bytes)=>call(base+'/image-import-items',{batchId:batch.id,itemId,base64:bytes.toString('base64')});
 const {batch}=await start('existing-manual',[['original','改名.png',png],['layer','额外图层.png',other]]);
 const skipped=await upload(batch,'original',png);
 assert.equal(skipped.item.status,'skipped-duplicate');
 assert.equal(skipped.item.duplicateOf.pageId,pageId);
 assert.equal(skipped.item.duplicateOf.pageName,'战役界面');
 assert.equal(skipped.item.duplicateOf.relativePath,'4-战役.png');
 assert.ok(skipped.item.duplicateOf.referenceId);
 assert.deepEqual(skipped.project.pages,original.pages);
 assert.deepEqual(await readdir(references),files);
 await openImageImportBatch(page,batch.id);
 assert.ok($(`#batch-import-duplicate-${skipped.item.id}`).querySelectorAll('p').some(node=>/原图导入到界面「战役界面」.*4-战役\.png/.test(node.textContent)));
 const distinct=await upload(batch,'layer',other);
 assert.equal(distinct.item.status,'imported');
 assert.equal(distinct.project.pages.length,2);

 const deleted=await call(base+'/delete-page',{operationId:'remove-source-page',pageId,revision:distinct.project.revision});
 assert.ok(!deleted.pages.some(item=>item.id===pageId));
 const {batch:resumed}=await start('manual-after-delete',[['original','重导.png',png]]);
 const imported=await upload(resumed,'original',png);
 assert.equal(imported.item.status,'imported');
 assert.notEqual(imported.item.pageId,pageId);
});

test('导入原图点击后沿普通图片图层移动缩放旋转，撤销恢复保存重开保持原文件与来源',async t=>{
 const f=await fixture(t),started=await f.call(f.base+'/image-import-batches',{operationId:'source-layer',sourceKind:'folder',entries:[{id:'source',name:'奖励.png',relativePath:'界面/奖励.png',size:f.png.length}]}),result=await f.call(f.base+'/image-import-items',{batchId:started.batch.id,itemId:'source',base64:f.png.toString('base64')}),source=result.project.referencePlanning.references.find(r=>r.id===result.item.referenceId),storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>page.dispose());
 await page.$('#page-list').children.find(n=>n.dataset.pageId===result.item.pageId).onclick();await page.idle();assert.ok(page.$('#page-source-layer'));await page.click('#page-source-preview');assert.match(page.$('#workspace-context').textContent,/已选 1 个对象/);assert.equal(page.$('#properties-form').hidden,false);let p=await f.call(f.base),layer=p.pages.find(n=>n.id===result.item.pageId).instances[0];assert.equal(layer.type,'image');assert.equal(layer.sourceImage.referenceId,source.id);assert.deepEqual(await f.call(f.base+'/assets/'+layer.versionId),f.png);
 const input={pageId:result.item.pageId,referenceId:source.id,sourceSha256:source.sha256},again=await f.call(f.base+'/place-page-source',input);assert.equal(again.instanceId,layer.id);assert.equal(again.reused,true);assert.equal(again.project.versions.length,1);assert.equal(again.project.referencePlanning.approvals.length,0);
 await page.$('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();assert.ok(page.$('#page-source-preview'));await page.$('#history-actions').querySelectorAll('button')[1].onclick();await page.idle();await page.click('.instance');const node=page.$('.instance');node.onpointerdown({button:0,clientX:0,clientY:0,pointerId:1,preventDefault(){}});node.onpointermove({clientX:20,clientY:30});node.onpointerup();await page.idle();assert.equal((await f.call(f.base)).pages.find(n=>n.id===result.item.pageId).instances[0].x,20);
 const form=page.$('#properties-form');for(const [k,v]of Object.entries({x:12,y:18,width:80,height:48,rotation:15}))form.elements[k].value=String(v);await form.onsubmit({preventDefault(){},target:form});await page.idle();await page.click('#save-button');p=await f.call(f.base+'/open',{});layer=p.pages.find(n=>n.id===result.item.pageId).instances[0];assert.deepEqual(Object.fromEntries(['x','y','width','height','rotation'].map(k=>[k,layer[k]])),{x:12,y:18,width:80,height:48,rotation:15});assert.equal(p.pages[0].instances.length,0);assert.deepEqual(p.imageImport.batches[0],result.batch);assert.deepEqual(await f.call(f.base+'/image-import-source/'+started.batch.id+'?itemId=source'),f.png);assert.deepEqual(await f.call(f.base+'/references/'+source.id),f.png);
 const replay=await f.call(f.base+'/place-page-source',input);assert.equal(replay.project.versions.length,1);assert.equal(replay.project.pages.find(n=>n.id===result.item.pageId).instances[0].rotation,15);page.dispose();const cold=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>cold.dispose());await cold.click('.instance');assert.equal(Number(cold.$('#properties-form').elements.width.value),80);await cold.click('#reference-button');assert.match(cold.$('#analysis-source-summary').textContent,/当前图片：奖励/);
});

test('旧工程原图从图层列表可选择，准备失败与过期来源保留预览及原数据',async t=>{
 const f=await fixture(t),started=await f.call(f.base+'/image-import-batches',{operationId:'source-errors',sourceKind:'files',entries:[{id:'source',name:'旧图.png',relativePath:'旧图.png',size:f.png.length}]}),result=await f.call(f.base+'/image-import-items',{batchId:started.batch.id,itemId:'source',base64:f.png.toString('base64')}),source=result.project.referencePlanning.references.find(r=>r.id===result.item.referenceId),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.$('#page-list').children.find(n=>n.dataset.pageId===result.item.pageId).onclick();await page.idle();
 const assets=join(f.root,f.project.id,'assets'),saved=assets+'.saved';await mkdir(assets,{recursive:true});await rename(assets,saved);await writeFile(assets,'controlled-file');try{await page.click('#page-source-layer');assert.ok(page.$('#page-source-preview'));assert.equal((await f.call(f.base)).pages.find(n=>n.id===result.item.pageId).instances.length,0);assert.match(page.$('#notice').textContent,/工程操作失败.*目录权限/);}finally{await rm(assets);await rename(saved,assets);}
 await page.click('#page-source-layer');assert.match(page.$('#workspace-context').textContent,/已选 1 个对象/);assert.equal(page.$('#page-source-preview'),null);await page.$('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();await f.call(f.base+'/references',{pageId:result.item.pageId,name:'更新原图.png',role:'structure',png:f.png.toString('base64')});await assert.rejects(f.call(f.base+'/place-page-source',{pageId:result.item.pageId,referenceId:source.id,sourceSha256:source.sha256}),/已变化/);assert.equal((await f.call(f.base)).pages.find(n=>n.id===result.item.pageId).instances.length,0);
});

test('旧原图仍在预览时连续导入保全两张图，更换落盘失败保留现有画布和原文件',async t=>{
 const {call,base,project,png,root}=await fixture(t),pageId=project.pages[0].id;
 const upload={pageId,role:'structure',png:png.toString('base64')};
 const previous=await call(base+'/references',{...upload,name:'旧预览.png'}),old=previous.referencePlanning.references[0];
 const added=await call(base+'/references',{...upload,name:'新增.png',canvasAction:'append'});
 const [original,extra]=added.project.pages[0].instances;
 assert.equal(original.sourceImage.referenceId,old.id);
 assert.equal(extra.id,added.instanceId);
 assert.equal(added.referenceId,old.id);
 assert.deepEqual(await call(base+'/assets/'+original.versionId),png);
 assert.deepEqual(await call(base+'/assets/'+extra.versionId),png);
 const references=join(root,project.id,'references'),assets=join(root,project.id,'assets'),savedAssets=assets+'.saved';
 const before=await readdir(references);
 await rename(assets,savedAssets);await writeFile(assets,'受控写入冲突');
 try{
  await assert.rejects(call(base+'/references',{...upload,name:'新原图.png',canvasAction:'replace'}));
  assert.deepEqual((await call(base)).pages[0].instances,[original,extra]);
  assert.deepEqual(await readdir(references),before);
 }finally{await rm(assets);await rename(savedAssets,assets);}
 const replaced=await call(base+'/references',{...upload,name:'新原图.png',canvasAction:'replace'});
 assert.equal(replaced.instanceId,original.id);
 assert.deepEqual(replaced.project.pages[0].instances[1],extra);
 assert.deepEqual(await call(base+'/assets/'+original.versionId),png);
 assert.deepEqual(await call(base+'/references/'+old.id),png);
});

for(const first of ['旧图片','已有文字'])test('追加或首次导入后仍能更换原图：'+first,async t=>{
 const f=await fixture(t),pageId=f.project.pages[0].id,png=f.png.toString('base64');
 const seed=await (first==='旧图片'?f.call(f.base+'/import',{pageId,name:'旧图片.png',png}):f.call(f.base+'/text',{pageId,content:'已有文字'}));
 const initial=seed.pages[0].instances[0],page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());
 const upload=async(button,name)=>{
  const picker=$('#page-source-file');picker.click=()=>{};
  await page.click(button);picker.files=[{name,size:f.png.length,png}];await picker.onchange();await page.idle();
  if(button==='#workspace-import-image')await page.click('#image-size-apply');
 };
 await upload('#workspace-import-image','导入.png');
 const added=(await f.call(f.base)).pages[0].instances;
 assert.equal(added.length,2);assert.deepEqual(added[0],initial);
 const originalIndex=first==='旧图片'?0:1;
 assert.ok($('#page-source-summary').textContent.includes(added[originalIndex].name));
 assert.equal($('#page-source-choose').textContent,'添加原图版本');
 if(first==='旧图片'){
  const {componentId,versionId}=initial;
  const placed=await f.call(f.base+'/place-imported-version',{pageId,componentId,versionId,operationId:'same-source-copy'});
  const duplicate=placed.pages[0].instances.at(-1);
  for(let step=0;step<2;step++)await f.call(f.base+'/layers',{pageId,ids:[duplicate.id],action:'lower'});
  page.dispose();
  const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>reopened.dispose());
  const picker=reopened.$('#page-source-file');picker.click=()=>{};
  await reopened.click('#page-source-choose');picker.files=[{name:'换图.png',size:f.png.length,png}];await picker.onchange();await reopened.idle();
  const layers=(await f.call(f.base+'/open',{})).pages[0].instances;
  assert.deepEqual(layers.map(layer=>layer.id),[duplicate.id,initial.id,added[1].id]);
  assert.deepEqual(layers[0],duplicate);assert.equal(layers[1].name,'换图.png');assert.deepEqual(layers[2],added[1]);
  return;
 }
 await upload('#page-source-choose','换图.png');
 const reopened=await f.call(f.base+'/open',{}),layers=reopened.pages[0].instances;
 assert.equal(layers.length,2);
 assert.equal(layers[originalIndex].id,added[originalIndex].id);
 assert.equal(layers[originalIndex].name,'换图.png');
 assert.deepEqual(layers[1-originalIndex],added[1-originalIndex]);
});

test('解码期间撤销既有编辑后，导入写入最新工程且不复活已撤销图层',async t=>{
 let release,arrive,decodes=0;const wait=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),runtime=createWorkflowRuntime(),locate=runtime.imagePython;
 runtime.imagePython=async()=>{decodes++;arrive();await wait;return locate();};
 const {call,base}=await fixture(t,{runtime});
 await call(base+'/text',{name:'待撤销文字',content:'临时文字'});
 const jpg=await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url)),started=await call(base+'/image-import-batches',{operationId:'undo-during-decode',sourceKind:'files',entries:[{id:'jpg',name:'photo.jpg',relativePath:'photo.jpg',size:jpg.length}]});
 const upload=()=>call(base+'/image-import-items',{batchId:started.batch.id,itemId:'jpg',base64:jpg.toString('base64')});
 const uploading=upload();
 await arrived;
 const replaying=upload();
 let result,replay;
 try{await call(base+'/undo',{},AbortSignal.timeout(5000));}
 catch(error){if(error.name==='TimeoutError')assert.fail('图片解码暂停期间，撤销请求超时');throw error;}
 finally{release();[result,replay]=await Promise.all([uploading,replaying]);}
 assert.equal(result.item.status,'imported');
 assert.equal(replay.item.pageId,result.item.pageId);assert.equal(decodes,1);
 const opened=await call(base+'/open',{});assert.equal(opened.pages.length,2);assert.equal(opened.pages[0].instances.length,0);assert.equal(opened.imageImport.batches[0].items[0].pageId,opened.pages[1].id);
});

test('解码期间撤销删页恢复同一图片时，按当前界面跳过且不写入副本',async t=>{
 let release,arrive,decodes=0;const wait=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),runtime=createWorkflowRuntime(),locate=runtime.imagePython;
 runtime.imagePython=async()=>{if(++decodes===2){arrive();await wait;}return locate();};
 const {call,base,project,root}=await fixture(t,{runtime});
 const jpg=await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url));
 const start=operationId=>call(base+'/image-import-batches',{operationId,sourceKind:'files',
  entries:[{id:'item',name:'界面.jpg',relativePath:'界面.jpg',size:jpg.length}]});
 const upload=batchId=>call(base+'/image-import-items',{batchId,itemId:'item',base64:jpg.toString('base64')});
 const first=await upload((await start('before-delete')).batch.id);
 await call(base+'/delete-page',{operationId:'delete-original',pageId:first.item.pageId,revision:first.project.revision});
 const references=join(root,project.id,'references'),files=await readdir(references);
 const second=await start('while-deleted'),uploading=upload(second.batch.id);
 let result;
 try{
  await Promise.race([arrived,uploading.then(()=>assert.fail('原界面已删除时应开始解码'))]);
  await call(base+'/undo',{},AbortSignal.timeout(5000));
 }finally{release();result=await uploading;}
 assert.equal(result.item.status,'skipped-duplicate');
 assert.equal(result.item.duplicateOf.pageId,first.item.pageId);
 assert.deepEqual(result.project.pages,first.project.pages);
 assert.deepEqual(await readdir(references),files);
});

test('解码依赖缺失时明确反馈且PNG继续，准备入口与导入独立于组件规则目录',async t=>{
 const missing=await fixture(t,{runtimeOptions:{python:'layerscene-unavailable-python',runtimeDirectory:join(tmpdir(),'layerscene-unavailable-decoder-directory')}});
 const jpg=await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url));
 const started=await missing.call(missing.base+'/image-import-batches',{operationId:'missing-decoder',sourceKind:'files',entries:[{id:'jpg',name:'photo.jpeg',relativePath:'photo.jpeg',size:jpg.length},{id:'png',name:'ok.png',relativePath:'ok.png',size:missing.png.length}]});
 const failed=await missing.call(missing.base+'/image-import-items',{batchId:started.batch.id,itemId:'jpg',base64:jpg.toString('base64')});assert.equal(failed.item.status,'failed');assert.match(failed.item.error,/准备图片解码依赖/);
 const success=await missing.call(missing.base+'/image-import-items',{batchId:started.batch.id,itemId:'png',base64:missing.png.toString('base64')});assert.equal(success.item.status,'imported');
 assert.equal((await missing.call(missing.base+'/image-import-decoder')).ready,false);
 assert.equal((await missing.call(missing.base+'/image-import-decoder',{})).ready,false);
 const independent=await fixture(t,{runtimeOptions:{skillRoot:join(tmpdir(),'layerscene-unavailable-workflow-directory')}});
 assert.equal((await independent.call(independent.base+'/image-import-decoder',{})).ready,true);
 const batch=await independent.call(independent.base+'/image-import-batches',{operationId:'independent',sourceKind:'files',entries:[{id:'jpg',name:'photo.jpeg',relativePath:'photo.jpeg',size:jpg.length}]});
 assert.equal((await independent.call(independent.base+'/image-import-items',{batchId:batch.batch.id,itemId:'jpg',base64:jpg.toString('base64')})).item.status,'imported');
});

test('落盘失败不发布界面，恢复存储后同项重试保持幂等并隔离后续失败',async t=>{
 const {root,project,png,call,base}=await fixture(t);
 const started=await call(base+'/image-import-batches',{operationId:'save-failure',sourceKind:'files',placement:{mode:'fit',canvasSize:{width:1280,height:720}},entries:[{id:'good',name:'保存.png',relativePath:'保存.png',size:png.length},{id:'large',name:'过大.png',relativePath:'过大.png',size:26*1024*1024}]});
 const file=join(root,project.id,'project.json'),saved=file+'.saved';
 await rename(file,saved);await mkdir(file);
 try{await assert.rejects(call(base+'/image-import-items',{batchId:started.batch.id,itemId:'good',base64:png.toString('base64')}),{status:500});}
 finally{await rm(file,{recursive:true});await rename(saved,file);}
 const failed=await call(base+'/image-import-batches');assert.equal(failed.batches[0].items[0].status,'failed');assert.equal(failed.batches[0].items[0].pageId,undefined);
 const assetDirectory=join(root,project.id,'assets');assert.deepEqual(await readdir(assetDirectory),[]);
 const retried=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'good',base64:png.toString('base64')});assert.equal(retried.item.status,'imported');assert.equal(retried.project.pages.length,2);
 const replay=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'good',base64:png.toString('base64')});assert.equal(replay.project.pages.length,2);
 assert.equal((await readdir(assetDirectory)).length,1);
 const large=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'large',readError:'文件超过 25 MB，请缩小后重试'});assert.equal(large.item.status,'failed');
 const invalid=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'large',base64:'!invalid'});assert.equal(invalid.item.status,'failed');
 const opened=await call(base+'/open',{});assert.equal(opened.pages.length,2);assert.equal(opened.imageImport.batches[0].items[1].status,'failed');
});

test('Codex 已有空白工程刷新后提示选择界面文件夹，返回画布后可从入口再打开',async t=>{
 const {origin,project,base,call,envelopes}=await fixture(t),storage=new Map();
 const address=`${origin}/?canvas=${randomUUID()}&projectId=${project.id}&pageId=${project.pages[0].id}`;
 const open=async()=>{const page=await openEditorPageWithGuide({origin:address,storage});t.after(()=>page.dispose());return page;};
 const first=await open();
 await first.waitFor(()=>!first.$('#batch-image-import').hidden,'已有空白工程提示界面文件夹');
 assert.equal(first.$('#batch-image-import').querySelector('h2').textContent,'导入界面图片');
 assert.equal(first.$('#batch-import-folder-dialog').open,true);
 assert.equal(first.$('#batch-image-import').parentElement,first.$('#batch-import-folder-dialog'));
 assert.equal(first.document.activeElement,first.$('#batch-import-choose-folder'));
 let pickerOpened=0;first.$('#batch-import-folder').click=()=>pickerOpened++;
 await first.click('#batch-import-choose-folder');assert.equal(pickerOpened,1);
 first.dispose();
 const refreshed=await open();
 await refreshed.waitFor(()=>!refreshed.$('#batch-image-import').hidden,'刷新可回到文件夹提示');
 await refreshed.click('#batch-import-back');refreshed.dispose();
 const dismissed=await open();
 assert.equal(dismissed.$('#batch-image-import').hidden,true);
 const html=await(await fetch(origin)).text();
 const more=html.slice(html.indexOf('id="project-more"')).split('</details>')[0];
 const entries=[...more.matchAll(/<button[^>]+id="([^"]+)"[^>]*>(选择素材|导入界面图片|批量导入为新界面)<\/button>/g)];
 assert.deepEqual(entries.map(([,id,label])=>[id,label]),[['project-restyle-button','导入界面图片']]);
 await dismissed.click('#'+entries[0][1]);
 assert.equal(dismissed.$('#batch-image-import').hidden,false);
 assert.equal(dismissed.$('#batch-import-folder-dialog').open,true);
 assert.equal((await call(base)).revision,project.revision);
 assert.equal(envelopes.length,0);
});

test('Codex 新建工程后选择界面文件夹，再核对代表图和风格参考，确认前不提交生图',async t=>{
 const {origin,png,call,envelopes}=await fixture(t);
 const page=await openEditorPageWithGuide({origin:`${origin}/?canvas=${randomUUID()}`}),{$}=page;t.after(()=>page.dispose());
 const form=$('#create-form');form.elements.name.value='文件夹换风格';form.elements.width.value='1280';form.elements.height.value='720';
 form.onsubmit({target:form,preventDefault(){}});
 await page.waitFor(()=>!$('#batch-image-import').hidden,'新工程打开界面文件夹入口');
 assert.equal($('#batch-image-import').querySelector('h2').textContent,'导入界面图片');
 assert.equal($('#batch-import-files').parentElement.hidden,true);
 const file=(name,bytes,webkitRelativePath)=>({name,size:bytes.length,png:bytes.toString('base64'),webkitRelativePath});
 const other=solidPng(24,20,[40,80,120,255]);
 $('#batch-import-folder').files=[file('首页.png',png,'界面/首页.png'),file('设置.png',other,'界面/设置.png'),file('旧稿.png',other,'界面/旧版/旧稿.png')];
 await $('#batch-import-folder').onchange();assert.match($('#batch-import-selection').textContent,/2 \/ 2/);
 const folderDialog=$('#batch-import-folder-dialog'),styleDialog=$('#batch-visual-restyle-source-dialog');
 const first=page.delayNextFileRead(),importing=page.click('#batch-import-submit');
 t.after(first.release);await first.arrived;
 assert.equal(folderDialog.open,true);assert.notEqual(styleDialog.open,true);
 assert.equal($('#batch-import-progress').max,2);assert.equal($('#batch-import-progress').value,0);
 assert.match($('#batch-import-progress-label').textContent,/首页.png.*0 \/ 2/);
 const second=page.delayNextFileRead();t.after(second.release);first.release();await second.arrived;
 assert.equal(folderDialog.open,true);assert.notEqual(styleDialog.open,true);
 assert.equal($('#batch-import-progress').value,1);assert.match($('#batch-import-progress-label').textContent,/设置.png.*1 \/ 2/);
 second.release();await importing;
 assert.equal($('#batch-import-progress').value,2);assert.equal(folderDialog.open,false);assert.equal(styleDialog.open,true);
 assert.equal($('#batch-visual-creation').hidden,false);
 assert.match($('#batch-visual-restyle-import-summary').textContent,/已导入 2 张，重复 0 张，失败 0 张/);
 const base='/api/projects/'+page.location.searchParams.get('projectId');
 const initial=await call(base),batch=initial.imageImport.batches[0];
 assert.deepEqual(batch.items.map(item=>item.name),['首页.png','设置.png']);
 assert.equal($('#batch-visual-generate').hidden,true);
 assert.equal($('#batch-visual-review').disabled,true);
 await page.click('#batch-visual-restyle-sample-option');
 assert.equal(styleDialog.open,false);
 const representative=$('#batch-visual-representative');representative.value=batch.items[1].id;await representative.onchange();
 const direction=$('#batch-visual-quick-requirements');direction.value='浅色纸质风格';await direction.oninput();
 assert.equal($('#batch-visual-review').disabled,false);
 direction.value='';await direction.oninput();assert.equal($('#batch-visual-review').disabled,true);
 const upload=$('#batch-visual-restyle-reference-upload');upload.files=[file('配色参考.png',png)];await upload.onchange();
 const referenceId=$('#batch-visual-restyle-reference').value;assert.ok(referenceId);
 await page.click('#batch-visual-review');
 const {reviews:[review]}=(await call(base)).batchVisualCreation.batches[0];
 assert.equal(review.phase,'representative');assert.deepEqual(review.members.map(member=>member.itemId),[batch.items[1].id]);
 assert.equal(review.members[0].input.referenceBindings[0].referenceId,referenceId);
 assert.equal(review.confirmedAt,undefined);assert.equal(envelopes.length,0);

 await page.click('#batch-visual-back');await page.click('#project-restyle-button');
 $('#batch-import-folder').files=[file('首页.png',png,'界面/首页.png'),file('设置.png',other,'界面/设置.png')];
 await $('#batch-import-folder').onchange();await page.click('#batch-import-submit');
 assert.equal($('#batch-visual-creation').hidden,false);
 const importedPageIds=batch.items.map(item=>item.pageId);
 for(const id of importedPageIds)assert.equal($(`#batch-visual-item-${id}`).checked,true);
 assert.equal($(`#batch-visual-item-${initial.pages[0].id}`),null);
 assert.match($('#batch-visual-restyle-import-summary').textContent,/已导入 0 张，重复 2 张，失败 0 张/);
 await page.click('#batch-visual-restyle-sample-option');
 const repeatedSample=$('#batch-visual-representative');repeatedSample.value=importedPageIds[0];await repeatedSample.onchange();
 const repeatedDirection=$('#batch-visual-quick-requirements');repeatedDirection.value='浅色纸质风格';await repeatedDirection.oninput();
 await page.click('#batch-visual-review');
 const repeated=(await call(base)).batchVisualCreation.batches.find(item=>item.batchId==='current-pages').reviews[0];
 assert.deepEqual(repeated.plannedItemIds,importedPageIds);
 assert.equal(repeated.members[0].input.visualRequirements,'浅色纸质风格');
 assert.equal(repeated.confirmedAt,undefined);assert.equal(envelopes.length,0);
});

test('新工程可只导入，部分失败后先重试或明确使用实际可用界面选风格',async t=>{
 const {origin,png,call,envelopes}=await fixture(t);
 const page=await openEditorPageWithGuide({origin:`${origin}/?canvas=${randomUUID()}`}),{$}=page;t.after(()=>page.dispose());
 const form=$('#create-form');form.elements.name.value='素材核对';
 form.onsubmit({target:form,preventDefault(){}});
 await page.waitFor(()=>$('#batch-import-folder-dialog').open,'新工程直接打开素材入口');
 assert.equal($('#batch-import-choose-folder').textContent,'选择文件夹');
 assert.equal($('#batch-import-choose-single').hidden,false);
 const file=(name,bytes,webkitRelativePath)=>({name,size:bytes.length,png:bytes.toString('base64'),webkitRelativePath});
 const first=file('首页.png',png,'素材/首页.png');
 const nested=file('旧图.png',solidPng(25,15,[10,130,210,255]),'素材/旧稿/旧图.png');
 const damaged=file('坏图.png',Buffer.from('damaged'),'素材/坏图.png');
 const folder=$('#batch-import-folder'),include=$('#batch-import-recursive'),style=$('#batch-visual-restyle-source-dialog');
 folder.files=[first,nested];await folder.onchange();
 assert.match($('#batch-import-selection').textContent,/1 \/ 1/);
 assert.equal($('#batch-import-recursive-field').children[0],include);
 assert.equal($('#batch-import-choices').querySelector('label').children[0].type,'checkbox');
 await page.click('#batch-import-only');
 assert.notEqual(style.open,true);
 assert.equal($('#batch-import-folder-dialog').open,true);
 const base='/api/projects/'+page.location.searchParams.get('projectId');
 const previous=(await call(base)).imageImport.batches[0].items[0];
 assert.equal(previous.name,'首页.png');
 folder.files=[first,nested,damaged];await folder.onchange();
 include.checked=true;await include.onchange();
 assert.match($('#batch-import-selection').textContent,/3 \/ 3/);
 const reading=page.delayNextFileRead(),writing=page.delayNextResponse({path:base+'/image-import-items'});
 const importing=page.click('#batch-import-submit');
 try{
  await reading.arrived;
  assert.match($('#batch-import-progress-label').textContent,/读取.*首页.png.*0 \/ 3/);
  reading.release();await writing.arrived;
  assert.match($('#batch-import-progress-label').textContent,/写入.*首页.png.*0 \/ 3/);
 }finally{reading.release();writing.release();await importing;}
 assert.notEqual(style.open,true);
 const batch=(await call(base)).imageImport.batches.at(-1),bad=batch.items[2];
 assert.deepEqual(batch.items.map(item=>item.status),['skipped-duplicate','imported','failed']);
 assert.equal($('#batch-import-retry-all-'+batch.id).textContent,'重试失败项');
 assert.ok($('#batch-import-retry-'+bad.id));
 const continueButton=$('#batch-import-generate-'+batch.id);
 assert.equal(continueButton.textContent,'用这 2 页选风格');
 await page.click('#'+continueButton.id);
 assert.equal(style.open,true);
 const itemIds=$('#batch-visual-creation').querySelectorAll('input').filter(input=>input.id.startsWith('batch-visual-item-')).map(input=>input.id);
 assert.deepEqual(itemIds.sort(),[previous.pageId,batch.items[1].pageId].map(id=>'batch-visual-item-'+id).sort());
 assert.equal(envelopes.length,0);
});
test('聊天指定换风格时，按已勾选的本机目录范围导入并进入风格选择',async t=>{
 const {origin,project,png,call,envelopes,root}=await fixture(t);
 const source=join(root,'本机素材');await mkdir(join(source,'旧稿'),{recursive:true});
 await Promise.all([
  writeFile(join(source,'首页.png'),png),
  writeFile(join(source,'其他.png'),solidPng(28,16,[10,120,200,255])),
  writeFile(join(source,'旧稿','旧图.png'),solidPng(25,15,[10,130,210,255]))
 ]);
 const operationId=randomUUID(),path='/api/canvas/image-batches',projectId=project.id;
 const preview=await call(path+'/prepare',{operationId,projectId,directory:source,purpose:'restyle'});
 assert.equal(preview.purpose,'restyle');
 assert.deepEqual(preview.items.map(item=>item.name).sort(),['其他.png','首页.png']);
 const canvas=`${origin}/?canvas=${randomUUID()}&projectId=${projectId}&canvasBatch=${operationId}`;
 const page=await openEditorPageWithGuide({origin:canvas}),{$}=page;t.after(()=>page.dispose());
 assert.equal($('#canvas-batch-start').textContent,'导入并选风格');
 assert.equal($('#canvas-batch-only').hidden,true);
 const exclude=preview.items.find(item=>item.name==='其他.png');
 const choice=$('#canvas-batch-choice-'+exclude.id);
 assert.equal(choice.parentElement.children[0],choice);
 choice.checked=false;await choice.onchange();
 await page.click('#canvas-batch-start');
 assert.equal($('#canvas-batch-overview').hidden,true);
 assert.equal($('#batch-visual-restyle-source-dialog').open,true);
 const state=await call(path+'/'+operationId+'?projectId='+projectId);
 assert.equal(state.purpose,'restyle');
 assert.deepEqual(state.items.map(item=>[item.name,item.status]),[['首页.png','imported']]);
 assert.equal(envelopes.length,0);
});

test('换风格导入可重试失败原项，全部可用后直接打开风格选择',async t=>{
 const {origin,project,png,base,call,envelopes}=await fixture(t);
 const page=await openEditorPage({origin,projectId:project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#project-restyle-button');
 const folder=$('#batch-import-folder'),styleDialog=$('#batch-visual-restyle-source-dialog');
 const file=(name,bytes)=>({name,size:bytes.length,png:bytes.toString('base64'),webkitRelativePath:'界面/'+name});
 const damaged=file('坏图.png',Buffer.from('damaged'));
 folder.files=[damaged];await folder.onchange();await page.click('#batch-import-submit');
 assert.equal($('#batch-import-progress').value,1);
 assert.equal($('#batch-import-folder-dialog').open,true);assert.notEqual(styleDialog.open,true);
 assert.match($('#batch-import-status').textContent,/0 项成功.*1 项失败/);
 folder.files=[file('首页.png',png),damaged];await folder.onchange();await page.click('#batch-import-submit');
 assert.equal($('#batch-import-progress').value,2);
 assert.equal($('#batch-import-folder-dialog').open,true);assert.notEqual(styleDialog.open,true);
 const last=(await call(base)).imageImport.batches.at(-1);
 await page.click('#batch-import-retry-all-'+last.id);
 assert.match($('#batch-import-status').textContent,/1 项成功.*1 项失败/);
 const replacement=$('#batch-import-retry-'+last.items[1].id);
 replacement.files=[file('坏图.png',solidPng(25,15,[8,9,10,255]))];await replacement.onchange();
 assert.equal($('#batch-import-folder-dialog').open,false);assert.equal(styleDialog.open,true);
 assert.match($('#batch-visual-restyle-import-summary').textContent,/已导入 2 张，重复 0 张，失败 0 张/);
 assert.equal($('#batch-visual-item-'+last.items[0].id).checked,true);
 assert.equal($('#batch-visual-item-'+last.items[1].id).checked,true);
 assert.equal(envelopes.length,0);
});

test('编辑器分别显示本批及跨批重复和坏图，后续图片照常导入并能往返对应界面',async t=>{
 const {origin,project,png,call,base}=await fixture(t),storage=new Map(),page=await openEditorPage({origin,projectId:project.id,storage}),{$}=page;t.after(()=>page.dispose());
 await page.click('#project-restyle-button');
 const file=(name,bytes,path='')=>({name,size:bytes.length,webkitRelativePath:path,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
 const anotherPng=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 $('#batch-import-files').files=[file('页面.png',png),file('备份.png',png),file('损坏.jpeg',Buffer.from('broken')),file('后续.png',anotherPng)];
 await $('#batch-import-files').onchange();await page.idle();
 assert.match($('#batch-import-selection').textContent,/4 \/ 4/);
 await page.click('#batch-import-back');await page.click('#project-restyle-button');
 assert.match($('#batch-import-selection').textContent,/4 \/ 4/);
 await page.click('#batch-import-submit');
 assert.match($('#batch-import-status').textContent,/2 项成功.*已跳过重复 1 项.*1 项失败/);
 assert.ok($('#batch-import-overview').querySelectorAll('p').some(n=>n.textContent.includes('导入失败：')));
 const state=await call(base+'/image-import-batches'),batch=state.batches[0],[item,skipped]=batch.items;
 assert.deepEqual(batch.items.map(item=>item.status),['imported','skipped-duplicate','failed','imported']);
 assert.equal((await call(base)).pages.length,3);
 assert.match($(`#batch-import-duplicates-${batch.id}`).querySelector('h5').textContent,/已跳过重复.*1 项/);
 assert.equal($(`#batch-import-duplicate-${skipped.id}`).querySelector('strong').textContent,'备份.png');
 assert.ok($(`#batch-import-duplicate-${skipped.id}`).querySelectorAll('p').some(node=>/本批第 1 项.*页面\.png/.test(node.textContent)));
 assert.equal($(`#batch-import-retry-${skipped.id}`),null);
 await page.click(`#batch-import-generate-${batch.id}`);
 assert.equal($('#batch-visual-creation').hidden,false);
 for(const accepted of [batch.items[0],batch.items[3]])assert.equal($(`#batch-visual-item-${accepted.id}`).checked,true);
 for(const excluded of [batch.items[1],batch.items[2]])assert.equal($(`#batch-visual-item-${excluded.id}`),null);
 await openImageImportBatch(page,batch.id);
 assert.ok($('#batch-import-preview-'+item.id).src.includes('image-import-source'));
 await page.click('#batch-import-page-'+item.id);
 assert.equal($('#workflow-panel').hidden,true);assert.equal(page.canvasSize().includes('160'),true);
 assert.ok($('#page-source-preview'),'打开导入界面时应在主画布显示原图预览');
 assert.ok($('#page-source-preview').src.includes(item.referenceId),'画布原图应属于当前导入项');
 assert.equal($('#empty-stage'),null,'已导入原图的界面不应提示继续导入图片');
 assert.deepEqual(await call(`${base}/references/${item.referenceId}`),png);
 await $('#page-list').children[0].onclick();await page.idle();assert.equal($('#page-source-preview'),null,'空白页面不借用其他界面的源图');
 await $('#page-list').children[1].onclick();await page.idle();assert.ok($('#page-source-preview').src.endsWith(item.referenceId));
 const reopened=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>reopened.dispose());assert.ok(reopened.$('#page-source-preview').src.endsWith(item.referenceId));
 await page.click('#visual-button');assert.match($('#visual-source-summary').textContent,/当前界面图片：页面/);
 await page.click('#reference-button');assert.match($('#analysis-source-summary').textContent,/当前图片：页面/);assert.notEqual($('#analysis-extra-options').open,true);
 await openImageImportBatch(page,batch.id);
 assert.match($('#batch-import-'+batch.id).querySelector('p').textContent,/2 项成功.*1 项需处理/);
 await page.click('#project-restyle-button');
 $('#batch-import-folder').files=[file('目录图片.png',png,'选中目录/sub/目录图片.png')];
 await $('#batch-import-folder').onchange();
 assert.match($('#batch-import-selection').textContent,/0 \/ 0/);
 $('#batch-import-recursive').checked=true;$('#batch-import-recursive').onchange();
 await page.click('#batch-import-only');
 const folderItem=(await call(base+'/image-import-batches')).batches[1].items[0];
 assert.equal(folderItem.relativePath,'选中目录/sub/目录图片.png');
 assert.equal(folderItem.status,'skipped-duplicate');
 assert.ok($(`#batch-import-duplicate-${folderItem.id}`).querySelectorAll('p').some(node=>/已导入到界面「页面」/.test(node.textContent)));
});

test('文件夹多格式原字节、PNG工作副本和坏图分别保存并随工程备份恢复',async t=>{
 const {call,base,png}=await fixture(t);
 const jpg=await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url)),webp=await readFile(new URL('../fixtures/import-sample.webp',import.meta.url));
 const files=[['photo.JPG',jpg],['picture.webp',webp],['bad.jpeg',Buffer.from('broken')],['note.txt',Buffer.from('not image')],['good.png',png]];
 const started=await call(base+'/image-import-batches',{operationId:'folder-one',sourceKind:'folder',entries:files.map(([name,b],i)=>({id:String(i),name,relativePath:'所选目录/sub/'+name,size:b.length}))});
 const results=[];for(const [i,[,bytes]]of files.entries())results.push(await call(base+'/image-import-items',{batchId:started.batch.id,itemId:String(i),base64:bytes.toString('base64')}));
 assert.deepEqual(results.map(r=>r.item.status),['imported','imported','failed','failed','imported']);
 assert.deepEqual([results[0].item.source.width,results[0].item.source.height],[7,5]);
 assert.equal(results[0].item.source.mime,'image/jpeg');assert.equal(results[1].item.source.mime,'image/webp');
 assert.equal(results[0].item.working.sourceSha256,results[0].item.source.sha256);
 assert.notEqual(results[0].item.working.sha256,results[0].item.source.sha256);
 assert.match(results[2].item.error,/图片|解码|损坏/);assert.match(results[3].item.error,/支持/);
 for(const i of [0,1,4])assert.deepEqual(await call(`${base}/image-import-source/${started.batch.id}?itemId=${i}`),files[i][1]);
 const archive=await call(base+'/backup',{}),restored=await call('/api/project-import',{archive});
 const restoredProject=restored.project??restored;
 const state=await call(`/api/projects/${restoredProject.id}/image-import-batches`);
 assert.deepEqual(state.batches[0].items.map(i=>i.status),['imported','imported','failed','failed','imported']);
 assert.deepEqual(await call(`/api/projects/${restoredProject.id}/image-import-source/${started.batch.id}?itemId=0`),jpg);
 const reference=restoredProject.referencePlanning.references.find(r=>r.id===results[0].item.referenceId);
 const working=await call(`/api/projects/${restoredProject.id}/references/${reference.id}`);assert.equal(working.subarray(1,4).toString(),'PNG');
 await assert.rejects(call(base+'/image-import-batches',{operationId:'unsafe',sourceKind:'folder',entries:[{id:'x',name:'photo.JPG',relativePath:'../photo.JPG',size:jpg.length}]}),{status:400});
});

test('批量导入的界面更换原图后，图版使用新图并保留历史原图来源',async t=>{
 const f=await fixture(t),replacement=solidPng(16,12);
 const {batch}=await f.call(f.base+'/image-import-batches',{operationId:'original-preview',sourceKind:'files',
  entries:[{id:'source',name:'旧原图.png',relativePath:'旧原图.png',size:f.png.length}]});
 const {item}=await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:'source',base64:f.png.toString('base64')});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.$('#page-list').children.find(button=>button.dataset.pageId===item.pageId).onclick();
 await page.idle();
 await page.click('#page-source-choose');
 const file=page.$('#page-source-file');
 file.files=[{name:'新原图.png',size:replacement.length,png:replacement.toString('base64')}];
 await file.onchange();
 await page.idle();
 await page.click('#canvas-version-more');
 await page.click('#canvas-version-original');
 await page.waitFor(()=>!page.$('#canvas-version-locate-node').hidden);
 await page.click('#canvas-version-locate-node');
 const graph=await f.call(f.base+'/pages/'+item.pageId+'/image-version-canvas');
 assert.equal(page.$('#image-version-node-'+graph.currentOriginalId).getAttribute('aria-pressed'),'true');
 assert.deepEqual(await f.call(page.$('#image-version-detail').querySelector('img').src),replacement);
 const historical='/api/canvas/component-observation/image?'+new URLSearchParams({
  projectId:f.project.id,pageId:item.pageId,sourceVersionId:item.referenceId});
 assert.deepEqual(await f.call(historical),f.png);
});

test('原图预览保护已经选中的分层，回到编辑后可以继续删除',async t=>{
 const f=await fixture(t),pageId=f.project.pages[0].id;
 await f.call(f.base+'/references',{pageId,name:'原图.png',role:'structure',png:f.png.toString('base64')});
 await f.call(f.base+'/text',{pageId,name:'说明',content:'已选文字'});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#canvas-edit-toggle');
 await page.click('.instance');
 const initial=await f.call(f.base);
 await page.click('#canvas-version-more');
 await page.click('#canvas-version-original');
 await page.waitFor(()=>!page.$('#canvas-version-locate-node').hidden);
 await page.click('#canvas-version-locate-node');
 assert.equal(page.$('#image-version-canvas').hidden,false);
 assert.equal(page.$('#image-version-detail').hidden,false);
 page.document.body.focus();
 await page.key('Delete');
 await page.key('Backspace');
 assert.deepEqual((await f.call(f.base)).pages[0].instances,initial.pages[0].instances);
 await page.click('#canvas-edit-toggle');
 await page.click('.instance');
 await page.key('Delete');
 assert.equal((await f.call(f.base)).pages[0].instances.length,0);
});

test('从任务记录重开换风格导入批次，重试最后一项后继续原批次选风格',async t=>{
 const f=await fixture(t),broken=Buffer.from('broken');
 const files=[['first','首页.png',f.png],['last','奖励.png',broken]];
 const {batch}=await f.call(f.base+'/image-import-batches',{operationId:'task-restyle-retry',sourceKind:'files',purpose:'restyle',
  entries:files.map(([id,name,bytes])=>({id,name,relativePath:name,size:bytes.length}))});
 for(const [itemId,,bytes] of files)
  await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId,base64:bytes.toString('base64')});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#task-recovery-button');
 page.$('#task-recovery-scope').value='project';
 await page.$('#task-recovery-scope').onchange();
 await page.click('#task-recovery-open-import-'+batch.id);
 const retry=page.$('#batch-import-retry-last'),fixed=solidPng(25,15,[8,9,10,255]);
 retry.files=[{name:'奖励.png',size:fixed.length,png:fixed.toString('base64')}];
 await retry.onchange();
 await page.idle();
 assert.equal(page.$('#batch-visual-restyle-source-dialog').open,true);
 assert.match(page.$('#batch-visual-restyle-import-summary').textContent,/已导入 2 张，重复 0 张，失败 0 张/);
 for(const id of ['first','last'])assert.equal(page.$('#batch-visual-item-'+id).checked,true);
 assert.equal((await f.call(f.base+'/image-import-batches')).batches.length,1);
});

test('批量导入两张原图后撤销较早的文字编辑，仍可从批次打开各自界面和原图',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#add-text');
 assert.equal((await f.call(f.base)).pages[0].instances[0].type,'text');
 const originals=[f.png,solidPng(36,24)];
 await page.click('#project-restyle-button');
 $('#batch-import-files').files=originals.map((png,index)=>({name:'界面'+index+'.png',size:png.length,png:png.toString('base64')}));
 await $('#batch-import-files').onchange();
 $('#batch-import-settings').open=true;
 $('#batch-import-layer-mode').value='fit';
 $('#batch-import-layer-mode').onchange();
 await page.click('#batch-import-only');
 const [batch]=(await f.call(f.base+'/image-import-batches')).batches;
 assert.deepEqual(batch.items.map(item=>item.status),['imported','imported']);
 await page.click('#batch-import-back');
 await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();
 const current=await f.call(f.base);
 assert.deepEqual(current.pages[0].instances,[]);
 assert.deepEqual(current.pages.slice(1).map(p=>p.id),batch.items.map(item=>item.pageId));
 assert.deepEqual(current.imageImport.batches,[batch]);
 for(const [index,item] of batch.items.entries()){
  await openImageImportBatch(page,batch.id);
  await page.click('#batch-import-page-'+item.id);
  assert.equal($('#workflow-panel').hidden,true);
  const [layer]=current.pages[index+1].instances;
  assert.ok($('.instance[data-id="'+layer.id+'"]'));
  assert.equal(layer.sourceImage.referenceId,item.referenceId);
  assert.deepEqual(await f.call(f.base+'/image-import-source/'+batch.id+'?itemId='+item.id),originals[index]);
  assert.deepEqual(await f.call(f.base+'/references/'+item.referenceId),originals[index]);
  assert.deepEqual(await f.call(f.base+'/assets/'+layer.versionId),originals[index]);
 }
});

test('跨过批量导入撤销和重做两次文字编辑后，冷重开保留图层、原图版、独立分层稿和改图回执',async t=>{
 const {call,base,project,png,root}=await fixture(t);
 const initial=await call(base+'/text',{pageId:project.pages[0].id,name:'标题',content:'大厅'});
 const {batch}=await call(base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',placement:{mode:'original'},
  entries:[{id:'reward',name:'奖励.png',relativePath:'奖励.png',size:png.length}]});
 const {item,project:imported}=await call(base+'/image-import-items',{batchId:batch.id,itemId:'reward',base64:png.toString('base64')});
 const {pageId}=item,edited=await call(base+'/text',{pageId,name:'按钮',content:'领取'});
 const path=base+'/pages/'+pageId,canvas=path+'/image-version-canvas',edits=path+'/image-edits';
 const [original]=(await call(canvas)).nodes;
 const source={nodeId:original.id,versionId:original.versionId};
 const {sha256,width,height}=await call(edits+'/preview?'+new URLSearchParams(source));
 const requestId=randomUUID(),request=edits+'/'+requestId,attemptId=randomUUID();
 await call(edits,{...source,sha256,requestId,instructions:'更新图标配色',callLimit:1});
 await call(request+'/begin',{attemptId});
 const resultPath=join(root,'回执.png'),result=solidPng(width,height,90);
 await writeFile(resultPath,result);
 const receipt=await call(request+'/sync',{attemptId,status:'completed',resultPath});
 const nodeId=receipt.attempts[0].result.nodeId;
 const candidate=(await call(canvas)).nodes.find(node=>node.id===nodeId);
 const version=canvas+'/nodes/'+nodeId+'/versions/'+candidate.versionId;
 const {layout}=await call(version+'/layers');
 const {node}=await call(version+'/branch',{operationId:randomUUID(),layers:layout.layers});
 const check=async(state,home,reward)=>{
  assert.deepEqual(state.pages.map(p=>p.id),[project.pages[0].id,pageId]);
  assert.deepEqual(state.pages[0].instances,home.instances);
  assert.deepEqual(state.pages[1].instances,reward.instances);
  assert.deepEqual(state.imageImport,imported.imageImport);
  assert.deepEqual(state.versions,imported.versions);
  assert.deepEqual(state.components,imported.components);
  const graph=await call(canvas);
  assert.equal(graph.currentOriginalId,original.id);
  assert.equal(graph.nodes.find(n=>n.id===original.id).versionId,original.versionId);
  assert.equal(graph.nodes.find(n=>n.id===node.id).versionId,node.versionId);
  assert.deepEqual((await call(request)).attempts,receipt.attempts);
  assert.deepEqual(await call(original.preview.url),png);
  assert.deepEqual(await call(candidate.preview.url),result);
 };
 await check(await call(base+'/undo',{}),initial.pages[0],imported.pages[1]);
 await check(await call(base+'/undo',{}),project.pages[0],imported.pages[1]);
 await check(await call(base+'/redo',{}),initial.pages[0],imported.pages[1]);
 await check(await call(base+'/redo',{}),initial.pages[0],edited.pages[1]);
 await call(base+'/save',{});
 const reopened=await new ProjectService(root).open(project.id);
 await call(base+'/open',{});
 await check(reopened,initial.pages[0],edited.pages[1]);
});

test('重做导入前撤销的编辑时保留同图两种业务状态，重复处理各自定位原界面',async t=>{
 const {call,base,png}=await fixture(t);
 const edited=await call(base+'/text',{name:'标题',content:'官职'});
 await call(base+'/undo',{});
 const entries=['可领取','已领取','可领取'].map((businessState,index)=>({
  id:String(index),name:'官职.png',relativePath:'官职.png',size:png.length,businessState
 }));
 const {batch}=await call(base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',entries});
 const upload=itemId=>call(base+'/image-import-items',{batchId:batch.id,itemId,base64:png.toString('base64')});
 const first=(await upload('0')).item,second=(await upload('1')).item;
 assert.notEqual(first.pageId,second.pageId);
 assert.equal((await upload('2')).item.duplicateOf.pageId,first.pageId);
 const redone=await call(base+'/redo',{});
 assert.deepEqual(redone.pages[0].instances,edited.pages[0].instances);
 assert.deepEqual(redone.pages.slice(1).map(p=>[p.businessState,p.id]),[['可领取',first.pageId],['已领取',second.pageId]]);
 assert.equal((await upload('1')).item.pageId,second.pageId);
 const again=await call(base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',entries:entries.slice(0,2)});
 for(const {id,pageId} of [first,second]){
  const {item,project}=await call(base+'/image-import-items',{batchId:again.batch.id,itemId:id,base64:png.toString('base64')});
  assert.equal(item.status,'skipped-duplicate');
  assert.equal(item.duplicateOf.pageId,pageId);
  assert.deepEqual(project.pages,redone.pages);
 }
});

test('部分导入失败后跨越编辑历史仅重试失败图项，成功素材和新结果都可重开',async t=>{
 const {call,base,png}=await fixture(t),fixed=solidPng(32,27);
 await call(base+'/text',{name:'标题',content:'首页'});
 const {batch}=await call(base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',placement:{mode:'original'},
  entries:[png,fixed].map((bytes,i)=>({id:String(i),name:i+'.png',relativePath:i+'.png',size:bytes.length}))});
 const upload=(itemId,data)=>call(base+'/image-import-items',{batchId:batch.id,itemId,...data});
 const {item:first,project}=await upload('0',{base64:png.toString('base64')});
 await upload('1',{readError:'文件暂不可读'});
 const undone=await call(base+'/undo',{});
 const [success,failure]=undone.imageImport.batches[0].items;
 assert.deepEqual(success,first);
 assert.deepEqual([failure.status,failure.error],['failed','文件暂不可读']);
 assert.deepEqual(undone.pages[1],project.pages[1]);
 const {item:retried}=await upload('1',{base64:fixed.toString('base64')});
 assert.equal(retried.status,'imported');
 assert.equal(retried.error,undefined);
 const check=async state=>{
  assert.deepEqual(state.imageImport.batches[0].items,[first,retried]);
  assert.deepEqual(state.pages.slice(1).map(p=>p.id),[first.pageId,retried.pageId]);
  for(const [index,bytes] of [png,fixed].entries()){
   const [layer]=state.pages[index+1].instances;
   assert.deepEqual(await call(base+'/assets/'+layer.versionId),bytes);
   assert.deepEqual(await call(base+'/image-import-source/'+batch.id+'?itemId='+index),bytes);
  }
 };
 await check(await call(base+'/redo',{}));
 await check(await call(base+'/undo',{}));
 await call(base+'/save',{});
 await check(await call(base+'/open',{}));
});

test('设计画幅允许 7680 × 4320，原图解码与整屏合成分别提前提示像素上限',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#page-resize-button');
 const width=$('#image-size-canvas-width'),height=$('#image-size-canvas-height');
 width.value='7680';height.value='4320';height.oninput();
 assert.match($('#image-size-source').textContent,/整屏.*3200 万/);
 await page.click('#image-size-apply');
 const current=new ProjectService(f.root);
 const p=await current.open(f.project.id);
 assert.deepEqual([p.pages[0].width,p.pages[0].height],[7680,4320]);
 await assert.rejects(current.resizePage(p.id,{pageId:p.pages[0].id,width:8193,height:1,expectedRevision:p.revision}),/8192/);
 await page.click('#project-restyle-button');
 for(const [w,h,reason] of [[7680,4320,/7680 × 4320.*解码.*3200 万/],[1,8193,/8192/],[8192,1,null],[8000,4000,null]]){
  const png=solidPng(w,h);
  const name='测试.png';
  $('#batch-import-files').files=[{name,size:png.length,arrayBuffer:async()=>png}];
  await $('#batch-import-files').onchange();
  const preview=$('#batch-import-choices').querySelector('small').textContent;
  const {batch}=await f.call(f.base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',entries:[{name,id:'one',relativePath:name,size:png.length}]});
  const {item}=await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:'one',base64:png.toString('base64')});
  if(reason){assert.match(preview,reason);assert.equal(item.error,preview);}
  else{assert.match(preview,new RegExp(w+' × '+h));assert.equal(item.status,'imported');}
 }
});

test('聊天附件与目录原图在预览阶段标出具体解码限制，提交后逐项复核',async t=>{
 const f=await fixture(t),materialsDirectory=join(f.root,'素材目录');await mkdir(materialsDirectory);
 const path=join(materialsDirectory,'超宽.png');await writeFile(path,solidPng(8193,1));
 for(const source of [{directory:materialsDirectory},{attachments:[{filePath:path}],materialsDirectory}]){
  const operationId=randomUUID(),projectId=f.project.id;
  const preview=await f.call('/api/canvas/image-batches/prepare',{projectId,operationId,...source});
  assert.match(preview.items[0].error,/8193 × 1.*解码.*8192/);
  assert.equal(preview.items[0].proposed,undefined);
  const result=await f.call('/api/canvas/image-batches/'+operationId+'/start',{projectId});
  assert.equal(result.items[0].status,'failed');
  assert.equal(result.items[0].error,preview.items[0].error);
 }
});

test('超出单图容量一字节时预检、直接上传和本机目录核对给出相同限制',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 const bytes=Buffer.alloc(25*1024*1024+1),name='超限.png';
 await page.click('#project-restyle-button');
 $('#batch-import-files').files=[{name,size:bytes.length}];await $('#batch-import-files').onchange();
 const message=$('#batch-import-choices').querySelector('small').textContent;
 assert.match(message,/25 MB/);
 const {batch}=await f.call(f.base+'/image-import-batches',{operationId:randomUUID(),sourceKind:'files',entries:[{name,id:'one',relativePath:name,size:bytes.length}]});
 const {item}=await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:'one',base64:bytes.toString('base64')});
 assert.equal(item.error,message);
 const directory=join(f.root,'超限');await mkdir(directory);await writeFile(join(directory,name),bytes);
 const preview=await f.call('/api/canvas/image-batches/prepare',{projectId:f.project.id,operationId:randomUUID(),directory});
 assert.equal(preview.items[0].error,message);
});

test('登记失败保留选择和业务状态，恢复存储后原位重试，未勾选子目录保持在读取范围外',async t=>{
 const {root,origin,project,png}=await fixture(t);
 const page=await openEditorPage({origin,projectId:project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#project-restyle-button');
 const file={name:'菜单.png',size:png.length,png:png.toString('base64'),webkitRelativePath:'目录/菜单.png'};
 let nestedReads=0;
 $('#batch-import-folder').files=[file,{...file,webkitRelativePath:'目录/备份/菜单.png',arrayBuffer:async()=>{nestedReads++;return png;}}];
 await $('#batch-import-folder').onchange();
 assert.equal(nestedReads,0);
 const state=$('#batch-import-choices').querySelectorAll('input').find(input=>input.type==='text');
 state.value='已展开';state.oninput();
 const path=join(root,project.id,'project.json'),saved=path+'.saved';
 await rename(path,saved);await mkdir(path);
 try{await page.click('#batch-import-only');}
 finally{await rm(path,{recursive:true});await rename(saved,path);}
 assert.equal($('#batch-import-only').hidden,false);
 assert.equal($('#batch-import-only').disabled,false);
 assert.match($('#batch-import-selection').textContent,/1 \/ 1/);
 assert.equal($('#batch-import-choices').querySelectorAll('input').find(field=>field.type==='text').value,'已展开');
 await page.click('#batch-import-only');
 const cold=await new ProjectService(root).open(project.id);
 assert.deepEqual(cold.pages.map(page=>page.businessState),[undefined,'已展开']);
 assert.equal(cold.imageImport.batches.length,1);
});
