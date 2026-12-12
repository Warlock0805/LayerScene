import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {startTestServer} from '../../test-support/test-server.js';

async function chooseResource(ui,kind,mode,resourceId){
 const entries={page:{delete:'batch-delete-pages',restore:'batch-restore-pages',purge:'batch-purge-pages'},version:{delete:'batch-delete-components',restore:'batch-restore-components',purge:'batch-purge-components'},reference:{delete:'batch-delete-references',restore:'batch-restore-references',purge:'batch-purge-references'}};
 await ui.click('#'+entries[kind][mode]);const checkbox=ui.$('#batch-delete-item-'+resourceId);assert.ok(checkbox,'统一选择器包含目标条目');checkbox.checked=true;checkbox.onchange();await ui.idle();
}

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-assets-management-')),service=new ProjectService(root),project=await service.create({name:'材料用途工程',width:720,height:1280});
 const sent=[],placements=[],{server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));
 server.on('request',req=>{if(req.method==='POST'&&req.url.endsWith('/place-imported-version')){let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>placements.push(JSON.parse(body)));}});
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const page=await openEditorPage({origin,projectId:project.id});t.after(()=>page.dispose());
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 return {root,service,project,sent,placements,origin,page,bytes};
}
async function upload(page,bytes,name='风格.png'){
 page.$('#assets-reference-upload').files=[{name,size:bytes.length,arrayBuffer:async()=>bytes}];
 await page.$('#assets-reference-upload').onchange();await page.idle();
}

test('原图参考卡以页面名说明归属，完整页面标识与摘要可在高级来源核对',async t=>{
 const f=await fixture(t),{page,bytes,service,project}=f,{$}=page;
 $('#page-source-file').files=[{name:'奖励界面原图.png',size:bytes.length,png:bytes.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();await page.click('#assets-button');
 const ref=service.current(project.id).referencePlanning.references[0],card=$('#reference-'+ref.id),caption=card.querySelector('p');
 assert.match(caption.textContent,/奖励界面原图.*界面原图 · 页面 1/);
 assert.doesNotMatch(caption.textContent,new RegExp(ref.source.pageId+'|'+ref.sha256));
 const details=card.querySelector('details');assert.ok(details,'默认卡片可展开完整技术来源');
 assert.match(details.querySelector('p').textContent,new RegExp(ref.source.pageId));assert.match(details.querySelector('p').textContent,new RegExp(ref.sha256));
 assert.deepEqual(await readFile(join(f.root,project.id,ref.file)),bytes);assert.equal(f.sent.length,0);
});

test('素材管理保存同页参考用途与主要关系，原文件与重开结果保持',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 await page.click('#assets-button');assert.ok($('#assets-reference-upload'),'素材管理提供参考导入');
 await upload(page,bytes);await upload(page,bytes,'局部.png');
 assert.match($('#assets-status').textContent,/已保存/);
 const refs=service.current(project.id).referencePlanning.references;assert.equal(refs.length,2);
 for(let i=1;i<=2;i++){
  await page.click('#assets-reference-add');await page.click('#assets-reference-image-'+i);await page.click('#assets-reference-image-'+i+'-option-'+refs[i-1].id);
 }
 await page.click('#assets-reference-save');assert.match($('#assets-status').textContent,/参考冲突/);
 await page.click('#assets-reference-conflict-0');await page.click('#assets-reference-conflict-0-option-'+refs[1].id);await page.click('#assets-reference-save');
 assert.match($('#assets-status').textContent,/用途.*已保存/);
 const saved=service.current(project.id).referencePlanning.pageReferenceUsages[project.pages[0].id];
 assert.deepEqual(saved.referenceBindings.map(b=>[b.referenceId,b.purpose,b.scope]),refs.map(r=>[r.id,'style','整个界面']));
 assert.equal(saved.referenceResolutions[0].referenceId,refs[1].id);
 await page.click('#visual-button');assert.equal($('#visual-reference-image-1').value,refs[0].id,'创作选用素材管理的同页参考用途');
 assert.equal($('#visual-reference-conflict-0').value,refs[1].id);$('#visual-functions').value='奖励页包含奖励区与领取按钮';
 await page.click('#visual-save-input');assert.match($('#visual-status').textContent,/已保存/);
 assert.equal(service.current(project.id).visualDrafts.input.referenceBindings[0].referenceId,refs[0].id);
 assert.equal(service.current(project.id).referencePlanning.references.length,2);assert.equal(f.sent.length,0);
 await page.click('#visual-back');assert.equal($('#workflow-panel').hidden,true);
 const reopened=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>reopened.dispose());await reopened.click('#assets-button');
 assert.equal(reopened.$('#assets-reference-conflict-0').value,refs[1].id);
 assert.deepEqual(await readFile(join(f.root,project.id,refs[0].file)),bytes);
 assert.equal((await service.open(project.id)).referencePlanning.references.length,2);assert.equal(f.sent.length,0);
 assert.equal((await fetch(f.origin+'/assets-management.js')).status,200);
});

test('独立PNG与艺术字保持材料身份，放置导入版本形成独立实例且损坏时明确阻止',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 await page.click('#assets-button');$('#image-kind').value='artwork';$('#image-kind').onchange();$('#artwork-text').value='胜利';
 $('#import-file').files=[{name:'胜利.png',size:bytes.length,arrayBuffer:async()=>bytes}];await $('#import-file').onchange({target:$('#import-file')});await page.idle();
 const imported=service.current(project.id),version=imported.versions[0];assert.equal(imported.pages.length,1);
 assert.equal(imported.components[0].textTreatment.content,'胜利');assert.equal(imported.pages[0].instances.length,1);
 assert.match($('#component-library').querySelector('.library-usage').textContent,/导入.*待审核/);
 assert.ok($('#place-imported-version-'+version.id),'导入素材有独立放置入口');
 await page.click('#place-imported-version-'+version.id);
 const state=service.current(project.id),instances=state.pages[0].instances;assert.equal(instances.length,2);assert.notEqual(instances[0].id,instances[1].id);
 assert.equal(instances[1].versionId,version.id);assert.equal(instances[1].reuse.kind,'imported-version');assert.equal(instances[1].reuse.source.versionId,version.id);
 assert.deepEqual([instances[1].width,instances[1].height],[version.width,version.height]);
 assert.deepEqual(await service.asset(project.id,version.id),bytes);
 const form=$('#properties-form');form.elements.x.value='135';await form.onsubmit({target:form,preventDefault(){}});await page.idle();
 assert.equal(service.current(project.id).pages[0].instances[0].x,0);assert.equal(service.current(project.id).pages[0].instances[1].x,135);
 assert.equal((service.current(project.id).componentGeneration?.tasks??[]).length,0);assert.equal((service.current(project.id).referencePlanning?.approvals??[]).length,0);
 assert.equal((await service.open(project.id)).pages[0].instances.length,2);assert.equal(f.sent.length,0);
 await writeFile(join(f.root,project.id,version.originalFile),'damaged PNG');await page.click('#place-imported-version-'+version.id);
 assert.match($('#assets-status').textContent,/PNG|摘要|素材/);assert.equal(service.current(project.id).pages[0].instances.length,2);
});

test('批量导入的整张原图留在各自画布，组件库仍列出同字节的独立素材',async t=>{
 const {service,project,origin,bytes,sent}=await fixture(t),{id}=project,name='奖励.png';
 const {batch}=await service.startImageImport(id,{operationId:'interface-source',sourceKind:'files',placement:{mode:'original'},
  entries:[{id:'reward',name,relativePath:name,size:bytes.length}]});
 const {item,project:imported}=await service.uploadImageImportItem(id,{batchId:batch.id,itemId:'reward',base64:bytes.toString('base64')});
 const original=imported.pages.find(p=>p.id===item.pageId).instances[0];
 assert.equal(imported.versions.find(v=>v.id===original.versionId).batchImageLayer,true);
 // 使用旧格式的存档夹具验证升级时可沿原图关系识别版本。
 delete service.current(id).versions.find(v=>v.id===original.versionId).batchImageLayer;
 await service.save(id);
 await service.open(id);
 const page=await openEditorPage({origin,projectId:id}),{$}=page;t.after(()=>page.dispose());
 await $('#page-list').children.find(n=>n.dataset.pageId===item.pageId).onclick();await page.idle();
 assert.match($('#stage').querySelector('img').src,new RegExp(original.versionId));
 assert.deepEqual(await service.asset(id,original.versionId),bytes);
 await page.click('#assets-button');
 assert.ok(!$('#library-version-'+original.versionId));
 assert.equal($('#batch-delete-components').disabled,true);
 assert.ok($('#reference-'+item.referenceId),'仍可查看整张界面原图');
 const upload=$('#import-file');upload.files=[{name:'独立素材.png',size:bytes.length,arrayBuffer:async()=>bytes}];
 await upload.onchange({target:upload});await page.idle();
 const separate=service.current(id).pages.find(p=>p.id===item.pageId).instances.at(-1);
 assert.ok($('#library-version-'+separate.versionId));
 await page.click('#batch-delete-components');
 assert.ok(!$('#batch-delete-item-'+original.versionId));
 assert.ok($('#batch-delete-item-'+separate.versionId));
 await page.click('#batch-delete-cancel');await page.click('#assets-back');
 await page.click('#page-source-choose');
 const picker=$('#page-source-file');picker.files=[{name:'更新原图.png',size:bytes.length,png:bytes.toString('base64')}];
 await picker.onchange();await page.idle();
 const after=await service.open(id),instances=after.pages.find(p=>p.id===item.pageId).instances;
 assert.notEqual(instances[0].versionId,original.versionId);
 assert.equal(instances[1].id,separate.id);
 const reopened=await openEditorPage({origin,projectId:id});t.after(()=>reopened.dispose());
 await reopened.click('#assets-button');
 assert.ok(!reopened.$('#library-version-'+original.versionId));
 assert.ok(!reopened.$('#library-version-'+instances[0].versionId));
 assert.ok(reopened.$('#library-version-'+separate.versionId));
 assert.equal(sent.length,0);
});

test('材料格式、读取损坏与缺失依赖保留原用途，切页期间的导入不写入新页面',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 await page.click('#assets-button');await upload(page,bytes,'保留.png');
 const ref=service.current(project.id).referencePlanning.references[0];await page.click('#assets-reference-add');await page.click('#assets-reference-save');
 const saved=structuredClone(service.current(project.id).referencePlanning.pageReferenceUsages[project.pages[0].id]);
 await upload(page,bytes,'错误.jpg');assert.match($('#assets-status').textContent,/PNG/);assert.equal(service.current(project.id).referencePlanning.references.length,1);
 await upload(page,Buffer.from('broken'),'损坏.png');assert.match($('#assets-status').textContent,/解码.*PNG/);assert.equal(service.current(project.id).referencePlanning.references.length,1);
 await rm(join(f.root,project.id,ref.file));await page.click('#assets-reference-save');assert.match($('#assets-status').textContent,/ENOENT|原图|文件/);
 assert.deepEqual(service.current(project.id).referencePlanning.pageReferenceUsages[project.pages[0].id],saved);
 await page.click('#new-page-button');const form=$('#page-create-form');form.elements.name.value='第二页面';await form.onsubmit({target:form,preventDefault(){}});await page.idle();
 await page.click('#assets-button');const gate=page.delayNextFileRead();$('#import-file').files=[{name:'迟到.png',size:bytes.length,arrayBuffer:async()=>bytes}];
 const pending=$('#import-file').onchange({target:$('#import-file')});await gate.arrived;await $('#page-list').children[0].onclick();gate.release();await pending;await page.idle();
 assert.equal(service.current(project.id).versions.length,0);assert.equal(service.current(project.id).pages.every(p=>p.instances.length===0),true);
 assert.equal(f.sent.length,0);
});

test('分析明确提交使用已保存的参考用途，重复打开不派发且冻结来源与主图分别保留',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 $('#page-source-file').files=[{name:'页面原图.png',size:bytes.length,arrayBuffer:async()=>bytes}];await $('#page-source-file').onchange();await page.idle();
 const source=service.current(project.id).referencePlanning.references[0];
 await page.click('#assets-button');$('#assets-reference-role').value='style';await upload(page,bytes,'按钮参考.png');
 const ref=service.current(project.id).referencePlanning.references[1];await page.click('#assets-reference-add');
 await page.click('#assets-reference-image-1');await page.click('#assets-reference-image-1-option-'+ref.id);$('#assets-reference-purpose-1').value='component';$('#assets-reference-purpose-1').onchange();
 $('#assets-reference-scope-1').value='底部领取按钮';$('#assets-reference-scope-1').oninput();$('#assets-reference-notes-1').value='只借用圆角边框';$('#assets-reference-notes-1').oninput();
 await page.click('#assets-reference-save');await page.click('#reference-button');assert.equal(f.sent.length,0);
 await page.click('#continuous-adopt');assert.equal(f.sent.length,1);
 const frozen=f.sent[0].context;assert.equal(frozen.visualBasis.referenceId,source.id);
 assert.equal(frozen.referenceBindings[0].referenceId,ref.id);assert.equal(frozen.referenceBindings[0].scope,'底部领取按钮');
 assert.equal(frozen.referenceBindings[0].notes,'只借用圆角边框');assert.ok(frozen.references.some(r=>r.id===ref.id));
 await page.key('Escape');await page.click('#reference-button');assert.equal(f.sent.length,1);
 assert.equal(service.current(project.id).referencePlanning.references.length,2);assert.deepEqual(await readFile(join(f.root,project.id,ref.file)),bytes);
});

test('参考用途保存受阻保留原记录与当前草稿，恢复目录后明确保存同一材料',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 await page.click('#assets-button');await upload(page,bytes);await page.click('#assets-reference-add');await page.click('#assets-reference-save');
 const saved=structuredClone(service.current(project.id).referencePlanning.pageReferenceUsages[project.pages[0].id]),file=join(f.root,project.id,'project.json');
 await rename(file,file+'.saved');await mkdir(file);$('#assets-reference-scope-1').value='奖励弹窗';$('#assets-reference-scope-1').oninput();
 await page.click('#assets-reference-save');assert.match($('#assets-status').textContent,/保存失败/);assert.equal($('#assets-reference-scope-1').value,'奖励弹窗');
 assert.deepEqual(service.current(project.id).referencePlanning.pageReferenceUsages[project.pages[0].id],saved);
 await rm(file,{recursive:true});await rename(file+'.saved',file);await page.click('#assets-reference-save');assert.match($('#assets-status').textContent,/用途.*已保存/);
 const reopened=await new ProjectService(f.root).open(project.id);assert.equal(reopened.referencePlanning.pageReferenceUsages[project.pages[0].id].referenceBindings[0].scope,'奖励弹窗');
 assert.equal(reopened.referencePlanning.references.length,1);assert.equal(f.sent.length,0);
});

test('返回画布取消当前参考删除核对，重新进入素材管理保持原材料',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 await page.click('#assets-button');await upload(page,bytes);const ref=service.current(project.id).referencePlanning.references[0];
 await chooseResource(page,'reference','delete',ref.id);assert.equal($('#batch-delete-dialog').hidden,false);
 await page.click('#batch-delete-cancel');await page.click('#assets-back');await page.click('#assets-button');assert.equal($('#batch-delete-dialog').hidden,true);
 assert.equal(service.current(project.id).referencePlanning.references[0].deletedAt,undefined);assert.equal(f.sent.length,0);
});

test('导入素材放置保存失败保护内存画布和重开，恢复后同一操作重试只创建一个实例',async t=>{
 const f=await fixture(t),{page,service,project,bytes}=f,{$}=page;
 await page.click('#assets-button');$('#import-file').files=[{name:'普通底板.png',size:bytes.length,arrayBuffer:async()=>bytes}];await $('#import-file').onchange({target:$('#import-file')});await page.idle();await page.click('#save-button');
 const version=service.current(project.id).versions[0],before=structuredClone(service.current(project.id)),file=join(f.root,project.id,'project.json');
 await rename(file,file+'.saved');await mkdir(file);await page.click('#place-imported-version-'+version.id);
 assert.match($('#assets-status').textContent,/保存失败/);
 assert.equal(service.current(project.id).pages[0].instances.length,1,'保存失败不得留下未持久化实例');
 assert.equal((service.current(project.id).importedPlacementOperations??[]).length,0);assert.equal(service.current(project.id).revision,before.revision);
 assert.equal(page.document.querySelectorAll('.instance').length,1);
 await rm(file,{recursive:true});await rename(file+'.saved',file);assert.equal((await new ProjectService(f.root).open(project.id)).pages[0].instances.length,1);
 await page.click('#place-imported-version-'+version.id);assert.equal(f.placements.length,2);assert.equal(f.placements[0].operationId,f.placements[1].operationId,'修复写入后沿用原放置操作');
 const saved=service.current(project.id);assert.equal(saved.pages[0].instances.length,2);assert.equal(saved.importedPlacementOperations.length,1);
 assert.equal((await new ProjectService(f.root).open(project.id)).pages[0].instances.length,2);assert.deepEqual(saved.components,before.components);assert.deepEqual(saved.versions,before.versions);
 assert.equal(saved.referencePlanning?.approvals?.length??0,0);assert.equal(saved.componentGeneration?.tasks?.length??0,0);assert.deepEqual(await service.asset(project.id,version.id),bytes);assert.equal(f.sent.length,0);
 await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();assert.equal(service.current(project.id).pages[0].instances.length,1);
});

test('重开素材管理时按版本列出真实引用的界面名和数量，导入原图可回到目录核对来源',async t=>{
 const {service,project,origin,bytes,root}=await fixture(t),{id}=project,name='商店.png';
 const folder=join(root,'素材');await mkdir(folder);await writeFile(join(folder,name),bytes);
 const token=/name="editor-token" content="([^"]+)"/.exec(await (await fetch(origin)).text())[1];
 const call=async(path,body)=>(await fetch(origin+path,{method:'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
 const operationId=crypto.randomUUID(),path='/api/canvas/image-batches';
 await call(path+'/prepare',{projectId:id,operationId,directory:folder});
 const {items:[item]}=await call(path+'/'+operationId+'/start',{projectId:id});
 const p=await service.importPng(id,{pageId:item.pageId,name:'商店底板',bytes});
 const versionId=p.pages.find(page=>page.id===item.pageId).instances.at(-1).versionId;
 await service.save(id);
 const ui=await openEditorPage({origin,projectId:id}),{$}=ui;t.after(()=>ui.dispose());
 await ui.click('#assets-button');
 assert.match($('#library-version-'+versionId).querySelector('.library-usage').textContent,/商店.*1 处/);
 const {referenceId}=p.imageImport.batches[0].items[0];
 const sourceCard=$('#reference-'+referenceId);
 assert.match(sourceCard.querySelector('p').textContent,/界面原图.*商店/);
 await ui.click('#assets-source-'+referenceId);
 assert.equal($('#canvas-batch-relocation').hidden,false);
 assert.match($('#canvas-batch-scope').textContent,/素材/);
 await ui.click('#canvas-batch-close');
 assert.deepEqual(await readFile(join(folder,name)),bytes);
});
