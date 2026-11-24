import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, rename, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { createWorkflowRuntime } from '../../src/editor/component-runtime.js';

async function fixture(t,componentOptions={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-batch-'));
 const server=createEditorServer({root,componentOptions});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${server.address().port}`,html=await (await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
 const call=async(path,body,signal)=>{const r=await fetch(origin+path,{signal,method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=r.headers.get('content-type')?.startsWith('image/')?Buffer.from(await r.arrayBuffer()):await r.json();if(!r.ok)throw Object.assign(new Error(result.error),{status:r.status});return result;};
 const project=await call('/api/projects',{name:'批量测试',width:1280,height:720});
 return {call,project,root,origin,base:`/api/projects/${project.id}`,png:await readFile(new URL('../fixtures/panel.png',import.meta.url))};
}

test('批量图片公开入口建立独立界面、保留原图并幂等重传',async t=>{
 const {call,project,base,png}=await fixture(t);
 const input={operationId:'import-one',sourceKind:'files',entries:[{id:'one',name:'奖励.png',relativePath:'奖励.png',size:png.length},{id:'two',name:'奖励.png',relativePath:'奖励.png',size:png.length}]};
 const started=await call(base+'/image-import-batches',input);
 const first=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'one',base64:png.toString('base64')});
 assert.equal(first.item.status,'imported');assert.equal(first.project.pages.length,2);assert.equal(first.project.pages[1].name,'奖励');
 assert.equal(first.project.pages[1].instances.length,0);
 assert.deepEqual(await call(`${base}/image-import-source/${started.batch.id}?itemId=one`),png);
 const replay=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'one',base64:png.toString('base64')});
 assert.equal(replay.item.pageId,first.item.pageId);assert.equal(replay.project.pages.length,2);
 const second=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'two',base64:png.toString('base64')});
 assert.equal(second.project.pages.length,3);assert.notEqual(second.item.pageId,first.item.pageId);
 assert.notEqual(second.project.conversationBindings.interfaces.find(i=>i.pageIds.includes(second.item.pageId)).id,second.project.conversationBindings.interfaces.find(i=>i.pageIds.includes(first.item.pageId)).id);
 assert.equal(second.project.pages[0].id,project.pages[0].id);
 const again=await call(base+'/image-import-batches',input);assert.equal(again.batch.id,started.batch.id);
 const opened=await call(base+'/open',{});assert.equal(opened.imageImport.batches[0].items[0].pageId,first.item.pageId);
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
 };
 await upload('#workspace-import-image','导入.png');
 const added=(await f.call(f.base)).pages[0].instances;
 assert.equal(added.length,2);assert.deepEqual(added[0],initial);
 const originalIndex=first==='旧图片'?0:1;
 assert.ok($('#page-source-summary').textContent.includes(added[originalIndex].name));
 assert.equal($('#page-source-choose').textContent,'更换原图');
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
 const started=await call(base+'/image-import-batches',{operationId:'save-failure',sourceKind:'files',entries:[{id:'good',name:'保存.png',relativePath:'保存.png',size:png.length},{id:'large',name:'过大.png',relativePath:'过大.png',size:26*1024*1024}]});
 const file=join(root,project.id,'project.json'),saved=file+'.saved';
 await rename(file,saved);await mkdir(file);
 try{await assert.rejects(call(base+'/image-import-items',{batchId:started.batch.id,itemId:'good',base64:png.toString('base64')}),{status:500});}
 finally{await rm(file,{recursive:true});await rename(saved,file);}
 const failed=await call(base+'/image-import-batches');assert.equal(failed.batches[0].items[0].status,'failed');assert.equal(failed.batches[0].items[0].pageId,undefined);
 const retried=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'good',base64:png.toString('base64')});assert.equal(retried.item.status,'imported');assert.equal(retried.project.pages.length,2);
 const replay=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'good',base64:png.toString('base64')});assert.equal(replay.project.pages.length,2);
 const large=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'large',readError:'文件超过 25 MB，请缩小后重试'});assert.equal(large.item.status,'failed');
 const invalid=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'large',base64:'!invalid'});assert.equal(invalid.item.status,'failed');
 const opened=await call(base+'/open',{});assert.equal(opened.pages.length,2);assert.equal(opened.imageImport.batches[0].items[1].status,'failed');
});

test('编辑器批量入口保留选择、逐项反馈与源图预览，并能往返对应界面',async t=>{
 const {origin,project,png,call,base}=await fixture(t),storage=new Map(),page=await openEditorPage({origin,projectId:project.id,storage}),{$}=page;t.after(()=>page.dispose());
 assert.ok($('#batch-import-button'));
 await page.click('#batch-import-button');
 const file=(name,bytes,path='')=>({name,size:bytes.length,webkitRelativePath:path,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
 $('#batch-import-files').files=[file('页面.png',png),file('损坏.jpeg',Buffer.from('broken'))];
 await $('#batch-import-files').onchange();await page.idle();
 assert.match($('#batch-import-selection').textContent,/2/);
 await page.click('#batch-import-back');await page.click('#batch-import-button');
 assert.match($('#batch-import-selection').textContent,/2/);
 await page.click('#batch-import-submit');
 assert.match($('#batch-import-status').textContent,/1.*成功.*1.*失败/);
 assert.ok($('#batch-import-overview').querySelectorAll('p').some(n=>n.textContent.includes('导入失败：')));
 const state=await call(base+'/image-import-batches'),item=state.batches[0].items[0];
 assert.ok($('#batch-import-preview-'+item.id).src.includes('image-import-source'));
 await page.click('#batch-import-page-'+item.id);
 assert.equal($('#workflow-panel').hidden,true);assert.equal($('#page-size').textContent.includes('160'),true);
 assert.ok($('#page-source-preview'),'打开导入界面时应在主画布显示原图预览');
 assert.ok($('#page-source-preview').src.includes(item.referenceId),'画布原图应属于当前导入项');
 assert.equal($('#empty-stage'),null,'已导入原图的界面不应提示继续导入图片');
 assert.deepEqual(await call(`${base}/references/${item.referenceId}`),png);
 await $('#page-list').children[0].onclick();await page.idle();assert.equal($('#page-source-preview'),null,'空白页面不借用其他界面的源图');
 await $('#page-list').children[1].onclick();await page.idle();assert.ok($('#page-source-preview').src.endsWith(item.referenceId));
 const reopened=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>reopened.dispose());assert.ok(reopened.$('#page-source-preview').src.endsWith(item.referenceId));
 await page.click('#visual-button');assert.match($('#visual-source-summary').textContent,/当前界面图片：页面/);
 await page.click('#reference-button');assert.match($('#analysis-source-summary').textContent,/当前图片：页面/);assert.notEqual($('#analysis-extra-options').open,true);
 await page.click('#batch-import-button');assert.match($('#batch-import-status').textContent,/1.*成功.*1.*失败/);
 $('#batch-import-folder').files=[file('目录图片.png',png,'选中目录/sub/目录图片.png')];
 await $('#batch-import-folder').onchange();await page.click('#batch-import-submit');
 assert.equal((await call(base+'/image-import-batches')).batches[1].items[0].relativePath,'选中目录/sub/目录图片.png');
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
