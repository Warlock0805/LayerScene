import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
async function chooseResource(ui,kind,mode,resourceId){
 const entries={page:{delete:'batch-delete-pages',restore:'batch-restore-pages',purge:'batch-purge-pages'},version:{delete:'batch-delete-components',restore:'batch-restore-components',purge:'batch-purge-components'},reference:{delete:'batch-delete-references',restore:'batch-restore-references',purge:'batch-purge-references'}};
 await ui.click('#'+entries[kind][mode]);const checkbox=ui.$('#batch-delete-item-'+resourceId);assert.ok(checkbox,'统一选择器包含目标条目');checkbox.checked=true;checkbox.onchange();await ui.idle();
}

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-trash-purge-')),service=new ProjectService(root);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,value:await r.json()};};
 const p=(await call('/api/projects',{name:'清理验收',width:512,height:512})).value;return {root,service,origin,call,p,base:'/api/projects/'+p.id,png:await readFile(new URL('../fixtures/panel.png',import.meta.url))};
}
test('已删除参考图在素材管理提供永久删除，并从磁盘和恢复列表移除',async t=>{
 const f=await fixture(t),p=(await f.call(f.base+'/references',{name:'source.png',role:'structure',png:f.png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'archive-ref'});
 const page=await openEditorPage({origin:f.origin,projectId:p.id});await page.click('#assets-button');
 assert.ok(page.$('#batch-purge-references'),'已删除参考图需要永久删除入口');
 assert.equal(page.$('#batch-purge-references').className,'danger');
 await chooseResource(page,'reference','purge',ref.id);assert.equal(page.$('#batch-delete-dialog').getAttribute('role'),'dialog');await page.click('#batch-delete-cancel');assert.deepEqual(await readFile(join(f.root,p.id,ref.file)),f.png);
 await chooseResource(page,'reference','purge',ref.id);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');
 assert.equal(f.service.current(p.id).referencePlanning.references.length,0);await assert.rejects(readFile(join(f.root,p.id,ref.file)),{code:'ENOENT'});assert.equal(page.$('#assets-references').querySelector('#reference-'+ref.id),null);
 const cold=new ProjectService(f.root);assert.equal((await cold.open(p.id)).referencePlanning.references.length,0);
 assert.equal((await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:false,revision:f.service.current(p.id).revision,operationId:'restore-purged'})).status,404);
});

async function frozen(f,kind,resourceId){
 const preview=await f.call(f.base+'/preview-resource-purge',{kind,resourceId});assert.equal(preview.status,200);
 return {preview:preview.value,input:{kind,resourceId,revision:preview.value.revision,previewDigest:preview.value.digest,operationId:kind+'-purge',confirmed:true}};
}
test('组件版本必须先移除活跃与已删除页面引用，永久删除原PNG后撤销不能复活',async t=>{
 const f=await fixture(t);let p=await f.service.importPng(f.p.id,{name:'素材',bytes:f.png}),version=p.versions[0],instance=p.pages[0].instances[0];
 p=await f.service.library(p.id,{versionId:version.id,deleted:true});
 const page=await openEditorPage({origin:f.origin,projectId:p.id});assert.ok(page.$('#batch-purge-components'));await chooseResource(page,'version','purge',version.id);
 await page.click('#batch-delete-preview');assert.equal(page.$('#batch-delete-apply').disabled,true);await page.click('#batch-delete-cancel');
 let plan=await frozen(f,'version',version.id);assert.match(plan.preview.blockers.join(''),/页面/);assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,409);assert.deepEqual(await f.service.asset(p.id,version.id),f.png);
 await f.service.layers(p.id,{action:'delete',ids:[instance.id],pageId:p.pages[0].id});
 plan=await frozen(f,'version',version.id);assert.equal(plan.preview.blockers.length,0);
 assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,200);assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,200);
 assert.equal(f.service.current(p.id).versions.length,0);await assert.rejects(readFile(join(f.root,p.id,version.originalFile)),{code:'ENOENT'});
 const other=await f.service.addText(p.id,{content:'其他编辑'});await f.service.undo(p.id);assert.equal(f.service.current(p.id).versions.length,0);assert.ok(f.service.current(p.id).resourcePurges.length);
});
test('已删除页面永久删除不移除素材，旧恢复和撤销不能带回页面',async t=>{
 const f=await fixture(t);let p=await f.service.importPng(f.p.id,{name:'素材',bytes:f.png}),pageId=p.pages[0].id,version=p.versions[0];
 p=await f.service.createPage(p.id,{operationId:'second',name:'保留页面',width:512,height:512});f.service.current(p.id).referencePlanning={references:[],requests:[{requestId:'finished-page',status:'completed',context:{pageId}}]};p=await f.service.deletePage(p.id,{operationId:'archive',pageId,revision:p.revision});
 const page=await openEditorPage({origin:f.origin,projectId:p.id});assert.ok(page.$('#batch-purge-pages'));await chooseResource(page,'page','purge',pageId);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');
 p=f.service.current(p.id);assert.equal(p.deletedPages.length,0);assert.equal(p.pages.length,1);assert.deepEqual(await f.service.asset(p.id,version.id),f.png);
 assert.equal((await f.call(f.base+'/restore-page',{pageId,revision:p.revision,operationId:'restore-gone'})).status,404);
});
test('冻结原文件摘要与修订、确认和认证均有效；正式风格依赖明确阻止',async t=>{
 const f=await fixture(t);let p=(await f.call(f.base+'/references',{name:'图.png',role:'structure',png:f.png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 p=(await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'archive'})).value;
 let plan=await frozen(f,'reference',ref.id);assert.equal((await f.call(f.base+'/purge-resource',{...plan.input,confirmed:false})).status,400);
 const unauthorized=await fetch(f.origin+f.base+'/purge-resource',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(plan.input)});assert.equal(unauthorized.status,403);
 await writeFile(join(f.root,p.id,ref.file),Buffer.concat([f.png,Buffer.from('changed')]));assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,409);await writeFile(join(f.root,p.id,ref.file),f.png);
 await f.service.addText(p.id,{content:'新编辑'});assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,409);
 f.service.current(p.id).styleLibrary={versions:[{name:'正式风格',references:[ref]}]};plan=await frozen(f,'reference',ref.id);assert.match(plan.preview.blockers.join(''),/正式/);assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,409);
});
test('旧unknown分析清理前展示原图不可再读取的影响，不改变原请求或派发新调用',async t=>{
 const f=await fixture(t);let p=(await f.call(f.base+'/references',{name:'图.png',role:'structure',png:f.png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 const request={requestId:'original-unknown',status:'unknown',context:{references:[structuredClone(ref)]}};f.service.current(p.id).referencePlanning.requests.push(request);
 await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'archive'});
 const plan=await frozen(f,'reference',ref.id);assert.equal(plan.preview.blockers.length,0);assert.match(plan.preview.warnings.join(''),/组件分析.*不能再读取/);
 assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,200);assert.deepEqual(f.service.current(p.id).referencePlanning.requests,[request]);
});
test('永久删除最终保存失败后可用原操作重试，不静默报告成功',async t=>{
 const f=await fixture(t);let p=(await f.call(f.base+'/references',{name:'图.png',role:'structure',png:f.png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'archive'});const plan=await frozen(f,'reference',ref.id),save=f.service.save.bind(f.service);let calls=0;f.service.save=async(...args)=>{if(++calls===2)throw Error('受控保存故障');return save(...args);};
 assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,500);assert.equal(f.service.current(p.id).resourcePurges[0].state,'removing');assert.equal(f.service.current(p.id).referencePlanning.references.length,1);
 f.service.save=save;assert.equal((await f.call(f.base+'/purge-resource',plan.input)).status,200);assert.equal(f.service.current(p.id).referencePlanning.references.length,0);
});
test('路径重解析与越界文件不执行永久清理',async t=>{
 const f=await fixture(t);let p=(await f.call(f.base+'/references',{name:'图.png',role:'structure',png:f.png.toString('base64')})).value,ref=f.service.current(p.id).referencePlanning.references[0];
 await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'archive'});
 const original=ref.file;ref.file='../external.png';assert.equal((await f.call(f.base+'/preview-resource-purge',{kind:'reference',resourceId:ref.id})).status,409);ref.file=original;
 const directory=join(f.root,p.id,'references'),other=join(f.root,'external-files');await mkdir(other);await writeFile(join(other,ref.id+'.png'),f.png);await rm(directory,{recursive:true});await symlink(other,directory,'junction');
 assert.equal((await f.call(f.base+'/preview-resource-purge',{kind:'reference',resourceId:ref.id})).status,409);assert.deepEqual(await readFile(join(other,ref.id+'.png')),f.png);
});
