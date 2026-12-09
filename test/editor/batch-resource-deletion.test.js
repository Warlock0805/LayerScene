import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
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

async function openPageManagement(ui,{trash=false}={}){
 if(ui.$('#canvas-page-list').hidden)await ui.click('#canvas-page-select');
 assert.equal(ui.$('#canvas-page-list').hidden,false);
 ui.$('#page-list-menu').open=true;
 if(trash){
  assert.equal(ui.$('#deleted-pages').hidden,false);
  ui.$('#deleted-pages').open=true;
 }
}

async function chooseResource(ui,kind,mode,resourceId){
 const entries={page:{delete:'batch-delete-pages',restore:'batch-restore-pages',purge:'batch-purge-pages'},version:{delete:'batch-delete-components',restore:'batch-restore-components',purge:'batch-purge-components'},reference:{delete:'batch-delete-references',restore:'batch-restore-references',purge:'batch-purge-references'}};
 if(kind==='page')await openPageManagement(ui,{trash:mode!=='delete'});
 await ui.click('#'+entries[kind][mode]);const checkbox=ui.$('#batch-delete-item-'+resourceId);assert.ok(checkbox,'统一选择器包含目标条目');checkbox.checked=true;checkbox.onchange();await ui.idle();
}

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-batch-delete-')),service=new ProjectService(root);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,value:await r.json()};};
 const p=(await call('/api/projects',{name:'批量删除验收',width:512,height:512})).value;
 return {root,service,origin,call,p,base:'/api/projects/'+p.id,png:await readFile(new URL('../fixtures/panel.png',import.meta.url))};
}
async function pages(f){for(let i=2;i<=3;i++)await f.service.createPage(f.p.id,{operationId:'page-'+i,name:'页面 '+i,width:512,height:512});return f.service.current(f.p.id).pages.map(p=>p.id);}
async function versions(f){for(let i=1;i<=3;i++)await f.service.importPng(f.p.id,{name:'素材 '+i,bytes:f.png});return f.service.current(f.p.id).versions.map(v=>v.id);}
async function plan(f,kind,mode,resourceIds,operationId='batch-'+kind+'-'+mode){
 const result=await f.call(f.base+'/preview-resource-batch',{kind,mode,resourceIds,revision:f.service.current(f.p.id).revision});assert.equal(result.status,200,JSON.stringify(result.value));
 return {preview:result.value,input:result.value.retryInput??{kind,mode,resourceIds,operationId,revision:result.value.revision,previewDigest:result.value.digest,confirmed:true}};
}
async function apply(f,kind,mode,ids,operationId){const value=await plan(f,kind,mode,ids,operationId);const result=await f.call(f.base+'/delete-resource-batch',value.input);assert.equal(result.status,200,JSON.stringify(result.value));return value;}
async function select(page,id){const input=page.$('#batch-delete-item-'+id);assert.ok(input);input.checked=true;input.onchange();await page.idle();}

test('恢复最后一条已删页面后返回仍可见的页面操作区',async t=>{
 const f=await fixture(t),ids=await pages(f);await apply(f,'page','delete',[ids[0]]);
 const ui=await openEditorPage({origin:f.origin,projectId:f.p.id});
 await chooseResource(ui,'page','restore',ids[0]);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.equal(ui.$('#deleted-pages').hidden,true);assert.equal(ui.document.activeElement.id,'batch-delete-pages');assert.equal(ui.document.activeElement.disabled,false);
});

for(const kind of ['page','version','reference'])for(const mode of ['restore','purge']){
 test(`${kind} ${mode} 最后一条后回退到可见控件，取消返回原入口且轮询保持焦点`,async t=>{
  const f=await fixture(t);let id;
  if(kind==='page')id=(await pages(f))[0];
  else if(kind==='version'){const p=await f.service.importPng(f.p.id,{name:'最后组件',bytes:f.png});id=p.versions[0].id;await f.service.layers(p.id,{action:'delete',pageId:p.pages[0].id,ids:p.pages[0].instances.map(i=>i.id)});}
  else id=(await f.call(f.base+'/references',{name:'最后参考.png',role:'style',png:f.png.toString('base64')})).value.referencePlanning.references[0].id;
  await apply(f,kind,'delete',[id]);const ui=await openEditorPage({origin:f.origin,projectId:f.p.id});if(kind!=='page'){await ui.click('#assets-button');ui.$('#assets-trash').open=true;}
  const group=kind==='page'?'pages':kind==='version'?'components':'references',entry='batch-'+(mode==='restore'?'restore':'purge')+'-'+group;
  await chooseResource(ui,kind,mode,id);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-cancel');assert.equal(ui.document.activeElement.id,entry);assert.equal(ui.document.activeElement.isConnected,true);
  await chooseResource(ui,kind,mode,id);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
  const expected=kind==='page'?'batch-delete-pages':kind==='reference'?'batch-delete-references':mode==='restore'?'batch-delete-components':'assets-back';
  assert.equal(ui.$('#batch-delete-dialog').hidden,true);assert.equal(ui.document.activeElement.id,expected);assert.equal(ui.document.activeElement.isConnected,true);assert.equal(ui.document.activeElement.disabled,false);
  for(let node=ui.document.activeElement;node;node=node.parentElement)assert.equal(!!node.hidden,false);
  const observer=ui.document.activeElement;await ui.poll();assert.equal(ui.document.activeElement,observer);
 });
}

test('删除最后活动组件后不返回已禁用的删除入口',async t=>{
 const f=await fixture(t),p=await f.service.importPng(f.p.id,{name:'单个组件',bytes:f.png}),ui=await openEditorPage({origin:f.origin,projectId:f.p.id});await ui.click('#assets-button');
 await chooseResource(ui,'version','delete',p.versions[0].id);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.equal(ui.$('#batch-delete-components').disabled,true);assert.equal(ui.document.activeElement.id,'assets-back');
});

test('页面、组件和参考图各只有列表统一操作区，一项与多项从同一入口删除恢复',async t=>{
 const f=await fixture(t),pageIds=await pages(f),versionIds=await versions(f),referenceIds=[];
 for(const name of ['参考一.png','参考二.png']){const p=(await f.call(f.base+'/references',{name,role:'style',png:f.png.toString('base64')})).value;referenceIds.push(p.referencePlanning.references.at(-1).id);}
 const ui=await openEditorPage({origin:f.origin,projectId:f.p.id});
 assert.equal(!!ui.$('#delete-page-button'),false);
 for(const [kind,ids,remove,restore,purge,row] of [['page',pageIds,'batch-delete-pages','batch-restore-pages','batch-purge-pages','deleted-page-'],['version',versionIds,'batch-delete-components','batch-restore-components','batch-purge-components','library-version-'],['reference',referenceIds,'batch-delete-references','batch-restore-references','batch-purge-references','reference-']]){
  if(kind==='page')await openPageManagement(ui);else await ui.click('#assets-button');
  for(const selected of [[ids[0]],ids.slice(0,2)]){
   assert.equal(ui.document.querySelectorAll('#'+remove).length,1);
   assert.equal(ui.document.querySelectorAll('button').filter(b=>/^(delete-library-|restore-library-|purge-library-|delete-reference-|restore-reference-|purge-reference-|restore-page-|purge-page-)/.test(b.id)).length,0);
   await ui.click('#'+remove);for(const id of selected)await select(ui,id);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
   const deleted=ui.$('#'+row+ids[0]);assert.ok(deleted);assert.match((kind==='page'?deleted:deleted.querySelector(kind==='reference'?'p':'span')).textContent,/已删除/);assert.equal(ui.document.querySelectorAll('#'+restore).length,1);assert.equal(ui.document.querySelectorAll('#'+purge).length,1);assert.equal(ui.$('#save-state').textContent,'已保存');
   if(kind==='page')await openPageManagement(ui,{trash:true});
   await ui.click('#'+restore);for(const id of selected)await select(ui,id);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
  }
 }
 const cold=await new ProjectService(f.root).open(f.p.id);assert.deepEqual(cold.pages.map(p=>p.id),pageIds);assert.deepEqual(cold.libraryTrash,[]);assert.ok(cold.referencePlanning.references.every(r=>!r.deletedAt));
});

test('删除范围核对切换确认阶段后聚焦取消，键盘保留在弹窗并返回原入口',async t=>{
 const f=await fixture(t),ids=await pages(f),ui=await openEditorPage({origin:f.origin,projectId:f.p.id});
 await openPageManagement(ui);await ui.click('#batch-delete-pages');await select(ui,ids[0]);ui.$('#batch-delete-sort').value='name';await ui.$('#batch-delete-sort').onchange();
 await ui.click('#batch-delete-preview');assert.equal(ui.document.activeElement,ui.$('#batch-delete-cancel'));assert.equal(ui.document.activeElement.disabled,false);
 const modal=ui.$('#batch-delete-dialog'),key=(key,shiftKey=false)=>modal.onkeydown({key,shiftKey,target:ui.document.activeElement,preventDefault(){},stopPropagation(){}});
 ui.$('#batch-delete-sort').focus();key('Tab',true);assert.equal(ui.document.activeElement,ui.$('#batch-delete-apply'));key('Tab');assert.equal(ui.document.activeElement,ui.$('#batch-delete-sort'));
 await ui.click('#batch-delete-back');assert.equal(ui.document.activeElement,ui.$('#batch-delete-cancel'));key('Escape');assert.equal(modal.hidden,true);assert.equal(ui.document.activeElement,ui.$('#batch-delete-pages'));
 assert.equal(f.service.current(f.p.id).pages.length,3);
});

for(const mode of ['delete','restore','purge'])for(const stale of [false,true]){
 test(`${mode} 核对${stale?'HTTP失败':'成功'}后焦点位于安全取消，Escape返回原触发按钮且不执行操作`,async t=>{
  const f=await fixture(t),ids=await pages(f);if(mode!=='delete')await apply(f,'page','delete',[ids[0]]);
  const ui=await openEditorPage({origin:f.origin,projectId:f.p.id}),entry=mode==='delete'?'batch-delete-pages':mode==='restore'?'batch-restore-pages':'batch-purge-pages';
  await openPageManagement(ui,{trash:mode!=='delete'});await ui.click('#'+entry);await select(ui,ids[0]);if(stale)await f.service.addText(f.p.id,{content:'核对前的新编辑'});
  const before=structuredClone((await f.call(f.base)).value);await ui.click('#batch-delete-preview');
  assert.equal(ui.document.activeElement.id,'batch-delete-cancel');assert.equal(ui.document.activeElement.hidden,false);assert.equal(ui.document.activeElement.disabled,false);assert.equal(ui.$('#editor').inert,true);
  if(stale)assert.match(ui.$('#batch-delete-error').textContent,/已更新/);else assert.equal(ui.$('#batch-delete-preview').hidden,true);
  assert.deepEqual((await f.call(f.base)).value,before);
  ui.$('#batch-delete-dialog').onkeydown({key:'Escape',target:ui.document.activeElement,preventDefault(){},stopPropagation(){}});
  assert.equal(ui.$('#batch-delete-dialog').hidden,true);assert.equal(ui.$('#editor').inert,false);assert.equal(ui.document.activeElement.id,entry);
 });
}

test('核对存在阻塞时聚焦取消，Tab跳过禁用确认且Escape返回原入口',async t=>{
 const f=await fixture(t);await pages(f);const ui=await openEditorPage({origin:f.origin,projectId:f.p.id});await openPageManagement(ui);await ui.click('#batch-delete-pages');await ui.click('#batch-delete-all');await ui.click('#batch-delete-preview');
 assert.equal(ui.$('#batch-delete-apply').disabled,true);assert.equal(ui.document.activeElement.id,'batch-delete-cancel');
 const modal=ui.$('#batch-delete-dialog');ui.$('#batch-delete-sort').focus();modal.onkeydown({key:'Tab',shiftKey:true,preventDefault(){},stopPropagation(){}});assert.equal(ui.document.activeElement.id,'batch-delete-back');
 modal.onkeydown({key:'Escape',target:ui.document.activeElement,preventDefault(){},stopPropagation(){}});assert.equal(modal.hidden,true);assert.equal(ui.document.activeElement.id,'batch-delete-pages');assert.equal(f.service.current(f.p.id).pages.length,3);
});

test('单项组件与页面使用同一范围核对，取消保留数据，删除与恢复均保存',async t=>{
 const f=await fixture(t),ids=await versions(f);await pages(f);const ui=await openEditorPage({origin:f.origin,projectId:f.p.id});
 await ui.click('#assets-button');await chooseResource(ui,'version','delete',ids[0]);
 assert.equal(ui.$('#batch-delete-dialog').hidden,false);assert.equal(ui.$('#batch-delete-item-'+ids[0]).checked,true);
 await ui.click('#batch-delete-cancel');assert.equal(f.service.current(f.p.id).libraryTrash,undefined);
 await chooseResource(ui,'version','delete',ids[0]);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.deepEqual((await new ProjectService(f.root).open(f.p.id)).libraryTrash,[ids[0]]);assert.equal(ui.$('#save-state').textContent,'已保存');
 await ui.click('#assets-button');await chooseResource(ui,'version','restore',ids[0]);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.deepEqual((await new ProjectService(f.root).open(f.p.id)).libraryTrash,[]);
 await chooseResource(ui,'page','delete',ui.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId);const current=ui.$('#page-list').children.find(b=>b.getAttribute('aria-current')==='true').dataset.pageId;
 assert.equal(ui.$('#batch-delete-item-'+current).checked,true);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 await chooseResource(ui,'page','restore',current);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 assert.equal((await new ProjectService(f.root).open(f.p.id)).pages.length,3);
});

test('参考图与组件共用已删除素材列表和范围核对，冻结原图保留，恢复保存失败可重试',async t=>{
 const f=await fixture(t),ids=await versions(f);
 const refProject=(await f.call(f.base+'/references',{name:'2-参考.png',role:'structure',png:f.png.toString('base64')})).value,ref=refProject.referencePlanning.references[0];
 const p=f.service.current(f.p.id);p.referencePlanning.requests.push({requestId:'original-analysis',status:'unknown',context:{references:[structuredClone(ref)]}});
 const ui=await openEditorPage({origin:f.origin,projectId:p.id});await ui.click('#assets-button');
 await chooseResource(ui,'reference','delete',ref.id);assert.equal(ui.$('#batch-delete-item-'+ref.id).checked,true);
 await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 await ui.click('#assets-button');assert.ok(ui.$('#assets-trash').querySelector('#reference-'+ref.id));
 assert.deepEqual(await readFile(join(f.root,p.id,ref.file)),f.png);assert.equal(f.service.current(p.id).referencePlanning.requests[0].status,'unknown');
 await chooseResource(ui,'reference','purge',ref.id);await ui.click('#batch-delete-preview');assert.match(ui.$('#batch-delete-impact').children.map(n=>n.textContent).join(''),/历史记录.*不能再读取/);await ui.click('#batch-delete-cancel');assert.deepEqual(await readFile(join(f.root,p.id,ref.file)),f.png);
 await chooseResource(ui,'reference','restore',ref.id);await ui.click('#batch-delete-preview');
 const save=f.service.save.bind(f.service);f.service.save=async()=>{throw new Error('恢复保存失败');};await ui.click('#batch-delete-apply');
 assert.match(ui.$('#batch-delete-error').textContent,/工程操作失败.*原范围/);assert.ok(f.service.current(p.id).referencePlanning.references[0].deletedAt);assert.equal(ui.document.activeElement.id,'batch-delete-cancel');
 f.service.save=save;await ui.click('#batch-delete-apply');assert.equal((await new ProjectService(f.root).open(p.id)).referencePlanning.references[0].deletedAt,undefined);
 await ui.click('#assets-button');await chooseResource(ui,'version','delete',ids[0]);await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');
 await ui.click('#assets-button');assert.ok(ui.$('#assets-trash').querySelector('#library-version-'+ids[0]));
});

test('统一永久删除核对可继续旧单项清理的原操作，保持原摘要与成员',async t=>{
 const f=await fixture(t),p=(await f.call(f.base+'/references',{name:'旧单项参考.png',role:'structure',png:f.png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'legacy-delete'});
 const preview=(await f.call(f.base+'/preview-resource-purge',{kind:'reference',resourceId:ref.id})).value;
 const input={kind:'reference',resourceId:ref.id,revision:preview.revision,previewDigest:preview.digest,operationId:'legacy-purge',confirmed:true};
 const save=f.service.save.bind(f.service);let saves=0;f.service.save=async id=>{if(++saves===2)throw new Error('终态保存失败');return save(id);};
 assert.equal((await f.call(f.base+'/purge-resource',input)).status,500);f.service.save=save;
 const ui=await openEditorPage({origin:f.origin,projectId:p.id});await ui.click('#assets-button');await chooseResource(ui,'reference','purge',ref.id);
 assert.equal(ui.$('#batch-delete-item-'+ref.id).checked,true);assert.equal(ui.$('#batch-delete-all').disabled,true);
 assert.match(ui.$('#batch-delete-error').textContent,/同一原范围/);assert.equal(ui.document.activeElement.id,'batch-delete-cancel');await ui.click('#batch-delete-apply');
 assert.equal(ui.$('#batch-delete-dialog').hidden,true);assert.equal(f.service.current(p.id).referencePlanning.references.length,0);
 assert.deepEqual(f.service.current(p.id).resourcePurges[0].input,input);assert.equal(f.service.current(p.id).resourcePurges[0].state,'purged');assert.equal(f.service.current(p.id).resourceBatchOperations,undefined);
});

test('参考图批量永久删除核对全部引用，排序后范围冻结，中断重开仅继续原成员',async t=>{
 const f=await fixture(t),ids=[];for(const name of ['10-参考.png','2-参考.png','1-参考.png']){const p=(await f.call(f.base+'/references',{name,role:'structure',png:f.png.toString('base64')})).value;ids.push(p.referencePlanning.references.at(-1).id);}
 await apply(f,'reference','delete',ids);const p=f.service.current(f.p.id);p.styleLibrary={versions:[{name:'正式风格',referenceId:ids[1]}]};
 let ui=await openEditorPage({origin:f.origin,projectId:p.id});await ui.click('#assets-button');await ui.click('#batch-purge-references');await select(ui,ids[0]);await select(ui,ids[1]);await ui.click('#batch-delete-preview');
 assert.equal(ui.$('#batch-delete-apply').disabled,true);assert.match(ui.$('#batch-delete-impact').children.map(n=>n.textContent).join(''),/正式风格/);await ui.click('#batch-delete-cancel');
 for(const ref of p.referencePlanning.references)assert.deepEqual(await readFile(join(f.root,p.id,ref.file)),f.png);
 delete p.styleLibrary;await ui.click('#batch-purge-references');await select(ui,ids[0]);await select(ui,ids[1]);await ui.click('#batch-delete-preview');
 const impact=ui.$('#batch-delete-impact').children.map(n=>n.textContent).join('');ui.$('#batch-delete-sort').value='name';await ui.$('#batch-delete-sort').onchange();
 assert.deepEqual(ui.$('#batch-delete-items').querySelectorAll('input').map(n=>n.value),[ids[2],ids[1],ids[0]]);assert.equal(ui.$('#batch-delete-item-'+ids[2]).checked,false);assert.equal(ui.$('#batch-delete-impact').children.map(n=>n.textContent).join(''),impact);
 const save=f.service.save.bind(f.service);let saves=0;f.service.save=async id=>{if(++saves===2)throw new Error('终态保存失败');return save(id);};await ui.click('#batch-delete-apply');f.service.save=save;
 assert.match(ui.$('#batch-delete-error').textContent,/原范围/);const input=structuredClone(f.service.current(p.id).resourceBatchOperations.at(-1).input);await ui.click('#batch-delete-cancel');ui.dispose();
 const newer=(await f.call(f.base+'/references',{name:'后来参考.png',role:'style',png:f.png.toString('base64')})).value.referencePlanning.references.at(-1);await f.service.open(p.id);
 ui=await openEditorPage({origin:f.origin,projectId:p.id});await ui.click('#assets-button');await ui.click('#batch-purge-references');assert.equal(ui.$('#batch-delete-all').disabled,true);assert.equal(ui.$('#batch-delete-item-'+ids[2]).checked,false);await ui.click('#batch-delete-apply');
 const result=(await f.call(f.base)).value;assert.deepEqual(result.resourceBatchOperations.at(-1).input,input);assert.deepEqual(result.referencePlanning.references.map(r=>r.id),[ids[2],newer.id]);
 for(const ref of result.referencePlanning.references)assert.deepEqual(await readFile(join(f.root,p.id,ref.file)),f.png);assert.equal((await new ProjectService(f.root).open(p.id)).referencePlanning.references.length,2);
});

test('永久清理中断后撤销不能恢复正在清理的组件，同一原范围可继续',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id);await f.service.layers(p.id,{action:'delete',pageId:p.pages[0].id,ids:p.pages[0].instances.map(i=>i.id)});await apply(f,'version','delete',ids);
 const value=await plan(f,'version','purge',ids.slice(0,2)),save=f.service.save.bind(f.service);let saves=0;f.service.save=async id=>{if(++saves===2)throw new Error('终态保存失败');return save(id);};await f.call(f.base+'/delete-resource-batch',value.input);f.service.save=save;
 await f.service.addText(p.id,{content:'独立文字编辑'});const ui=await openEditorPage({origin:f.origin,projectId:p.id});
 await ui.$('#history-actions').querySelectorAll('button')[0].onclick();await ui.idle();assert.match(ui.$('#notice').textContent,/已撤销/);assert.equal(f.service.current(p.id).pages[0].instances.length,0);
 const before=structuredClone(f.service.current(p.id));
 await ui.$('#history-actions').querySelectorAll('button')[0].onclick();await ui.idle();assert.match(ui.$('#notice').textContent,/清理.*原范围/);assert.deepEqual(f.service.current(p.id),before);
 await ui.click('#assets-button');await ui.click('#batch-purge-components');await ui.click('#batch-delete-apply');assert.equal(f.service.current(p.id).versions.length,1);
});

test('页面、组件与参考图的批量恢复经过同一核对并保存全部所选成员',async t=>{
 const f=await fixture(t),pageIds=await pages(f),versionIds=await versions(f),refs=[];
 for(const name of ['参考一.png','参考二.png']){const p=(await f.call(f.base+'/references',{name,role:'structure',png:f.png.toString('base64')})).value;refs.push(p.referencePlanning.references.at(-1).id);}
 await apply(f,'page','delete',pageIds.slice(0,2));await apply(f,'version','delete',versionIds.slice(0,2));await apply(f,'reference','delete',refs);
 const ui=await openEditorPage({origin:f.origin,projectId:f.p.id});
 for(const entry of ['batch-restore-pages','batch-restore-components','batch-restore-references']){
  if(entry!=='batch-restore-pages')await ui.click('#assets-button');await ui.click('#'+entry);await ui.click('#batch-delete-all');await ui.click('#batch-delete-preview');await ui.click('#batch-delete-apply');assert.equal(ui.$('#save-state').textContent,'已保存');
 }
 const cold=await new ProjectService(f.root).open(f.p.id);assert.deepEqual(cold.pages.map(p=>p.id),pageIds);assert.deepEqual(cold.libraryTrash,[]);assert.ok(cold.referencePlanning.references.every(r=>!r.deletedAt));
});

test('页面批量入口可多选、全选、清空、取消，一次确认后切回剩余页面并可整批撤销',async t=>{
 const f=await fixture(t),ids=await pages(f),page=await openEditorPage({origin:f.origin,projectId:f.p.id});
 await page.click('#batch-delete-pages');assert.equal(page.$('#batch-delete-dialog').getAttribute('role'),'dialog');assert.equal(page.$('#batch-delete-preview').disabled,true);
 await page.click('#batch-delete-all');assert.match(page.$('#batch-delete-count').textContent,/3 \/ 3/);await page.click('#batch-delete-preview');assert.equal(page.$('#batch-delete-apply').disabled,true);assert.match(page.$('#batch-delete-impact').children.map(n=>n.textContent).join(''),/至少保留/);
 await page.click('#batch-delete-back');await page.click('#batch-delete-clear');await select(page,ids[0]);await select(page,ids[1]);await page.click('#batch-delete-preview');await page.click('#batch-delete-cancel');assert.equal(f.service.current(f.p.id).pages.length,3);
 await page.click('#batch-delete-pages');await select(page,ids[0]);await select(page,ids[1]);await page.click('#batch-delete-preview');assert.equal(page.$('#batch-delete-item-'+ids[0]).disabled,true);await page.click('#batch-delete-apply');
 assert.equal(page.$('#batch-delete-dialog').hidden,true);assert.equal(f.service.current(f.p.id).pages.length,1);assert.match(page.$('#page-size').textContent,/页面 3/);assert.match(page.$('#notice').textContent,/2 项并保存/);
 assert.equal((await new ProjectService(f.root).open(f.p.id)).deletedPages.length,2);
 await f.service.undo(f.p.id);assert.equal(f.service.current(f.p.id).pages.length,3);
});

test('页面任务保护、修订变化、确认与认证失败均不影响任何选中项',async t=>{
 const f=await fixture(t),ids=await pages(f),p=f.service.current(f.p.id);p.visualDrafts={requests:[{status:'unknown',context:{pageId:ids[1]}}]};
 let value=await plan(f,'page','delete',ids.slice(0,2));assert.match(value.preview.blockers.join(''),/页面 2.*待核对/);assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,409);assert.equal(p.pages.length,3);
 p.visualDrafts.requests=[];value=await plan(f,'page','delete',ids.slice(0,2));
 assert.equal((await f.call(f.base+'/delete-resource-batch',{...value.input,confirmed:false})).status,400);
 assert.equal((await fetch(f.origin+f.base+'/delete-resource-batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value.input)})).status,403);
 await f.service.addText(f.p.id,{content:'新编辑'});assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,409);assert.equal(p.pages.length,3);
 for(const resourceIds of [[],[ids[0],ids[0]],[ids[0],'missing']])assert.notEqual((await f.call(f.base+'/preview-resource-batch',{kind:'page',mode:'delete',resourceIds,revision:p.revision})).status,200);
});

test('组件批量删除保留所有页面实例与原 PNG，重复提交稳定且可整批撤销',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id),instances=structuredClone(p.pages[0].instances),value=await apply(f,'version','delete',ids.slice(0,2));
 assert.deepEqual(p.libraryTrash,ids.slice(0,2));assert.deepEqual(p.pages[0].instances,instances);
 assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,200);assert.equal((await f.call(f.base+'/delete-resource-batch',{...value.input,resourceIds:[ids[2]]})).status,409);
 for(const version of p.versions)assert.deepEqual(await readFile(join(f.root,p.id,version.originalFile)),f.png);
 await f.service.undo(p.id);assert.deepEqual(f.service.current(p.id).libraryTrash??[],[]);
});

test('四个批量入口可达，组件保护显示具体引用，取消后返回原列表',async t=>{
 const f=await fixture(t),ids=await versions(f);await pages(f);await apply(f,'page','delete',f.service.current(f.p.id).pages.slice(0,2).map(p=>p.id));
 let page=await openEditorPage({origin:f.origin,projectId:f.p.id});await page.click('#batch-delete-components');assert.equal(page.$('#batch-delete-items').querySelectorAll('img').length,3);assert.match(page.$('#batch-delete-items').querySelector('img').src,new RegExp(ids[0]));await select(page,ids[0]);await select(page,ids[1]);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');
 assert.deepEqual(f.service.current(f.p.id).libraryTrash,ids.slice(0,2));assert.ok(page.$('#batch-purge-components'));
 await page.click('#batch-purge-components');await page.click('#batch-delete-all');await page.click('#batch-delete-preview');assert.equal(page.$('#batch-delete-apply').disabled,true);assert.match(page.$('#batch-delete-impact').children.map(n=>n.textContent).join(''),/仍在使用/);await page.click('#batch-delete-cancel');
 await page.click('#batch-purge-pages');await page.click('#batch-delete-all');await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');
 assert.equal(f.service.current(f.p.id).deletedPages.length,0);assert.equal(f.service.current(f.p.id).versions.length,3);assert.equal(page.$('#deleted-pages').hidden,true);
 await page.click('#batch-purge-components');await page.click('#batch-delete-all');await page.click('#batch-delete-preview');assert.equal(page.$('#batch-delete-apply').disabled,false);await page.click('#batch-delete-apply');assert.deepEqual(f.service.current(f.p.id).versions.map(v=>v.id),[ids[2]]);assert.equal(page.$('#batch-delete-dialog').hidden,true);
});

test('组件永久删除先核对整批引用和文件摘要，任一阻塞均不清理其他素材',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id);await apply(f,'version','delete',ids.slice(0,2));await f.service.layers(p.id,{action:'delete',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});
 p.styleLibrary={versions:[{name:'正式风格',versionId:ids[1]}]};let value=await plan(f,'version','purge',ids.slice(0,2));assert.match(value.preview.blockers.join(''),/素材 2.*正式风格/);assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,409);
 for(const v of p.versions)assert.deepEqual(await readFile(join(f.root,p.id,v.originalFile)),f.png);
 delete p.styleLibrary;value=await plan(f,'version','purge',ids.slice(0,2));await writeFile(join(f.root,p.id,p.versions[1].originalFile),Buffer.concat([f.png,Buffer.from('changed')]));assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,409);assert.deepEqual(await readFile(join(f.root,p.id,p.versions[0].originalFile)),f.png);
});

test('批量可恢复删除保存失败时恢复页面与撤销栈',async t=>{
 const f=await fixture(t),ids=await pages(f),value=await plan(f,'page','delete',ids.slice(0,2)),before=structuredClone(f.service.current(f.p.id)),history=structuredClone(f.service.history.entries.get(f.p.id)),save=f.service.save.bind(f.service);
 f.service.save=async()=>{throw new Error('模拟保存失败');};assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,500);assert.deepEqual(f.service.current(f.p.id),before);assert.deepEqual(f.service.history.entries.get(f.p.id),history);
 f.service.save=save;assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,200);
});

test('批量删除保存失败期间的撤销与重做只处理已完成的编辑',async t=>{
 const f=await fixture(t),ids=await pages(f);
 await f.service.addText(f.p.id,{content:'已有文字'});
 const value=await plan(f,'page','delete',ids.slice(0,2));
 let release,arrive;
 const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),write=f.service.projectFileIO.writeFile;
 f.service.projectFileIO.writeFile=async()=>{arrive();await gate;throw new Error('受控批量删除保存失败');};
 const deleting=f.call(f.base+'/delete-resource-batch',value.input);
 await Promise.race([arrived,deleting.then(result=>assert.fail(JSON.stringify(result)))]);
 const undoing=f.service.undo(f.p.id);
 release();
 const [deleted,undone]=await Promise.all([deleting,undoing]);
 f.service.projectFileIO.writeFile=write;
 assert.equal(deleted.status,500);
 assert.deepEqual(undone.pages.map(page=>page.id),ids);
 assert.deepEqual(undone.pages[0].instances,[]);
 const redone=await f.service.redo(f.p.id);
 assert.deepEqual(redone.pages.map(page=>page.id),ids);
 assert.equal(redone.pages[0].instances[0].content,'已有文字');
});

test('永久删除终态保存失败可冷启动恢复同一范围，禁止扩大范围及单项交叉删除',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id);await f.service.layers(p.id,{action:'delete',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});await apply(f,'version','delete',ids);
 const value=await plan(f,'version','purge',ids.slice(0,2)),save=f.service.save.bind(f.service);let saves=0;
 f.service.save=async id=>{if(++saves===2)throw new Error('模拟最终保存失败');return save(id);};assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,500);assert.equal(p.resourceBatchOperations.at(-1).state,'removing');assert.equal(p.versions.length,3);
 f.service.save=save;
 const single=await f.call(f.base+'/preview-resource-purge',{kind:'version',resourceId:ids[0]});assert.match(single.value.blockers.join(''),/批量清理/);
 assert.equal((await f.call(f.base+'/library',{versionId:ids[0],deleted:false})).status,409);
 const cold=new ProjectService(f.root);await cold.open(p.id);assert.equal(cold.current(p.id).resourceBatchOperations.at(-1).state,'removing');
 const wider=await cold.previewResourceBatch(p.id,{kind:'version',mode:'purge',resourceIds:ids,revision:cold.current(p.id).revision});assert.match(wider.blockers.join(''),/原范围/);
 const resumed=await cold.previewResourceBatch(p.id,{kind:'version',mode:'purge',resourceIds:ids.slice(0,2),revision:cold.current(p.id).revision});assert.deepEqual(resumed.retryInput,value.input);
 const result=await cold.deleteResourceBatch(p.id,resumed.retryInput);assert.deepEqual(result.versions.map(v=>v.id),[ids[2]]);assert.deepEqual(await readFile(join(f.root,p.id,result.versions[0].originalFile)),f.png);
 assert.deepEqual((await cold.deleteResourceBatch(p.id,value.input)).versions.map(v=>v.id),[ids[2]]);
});

test('永久删除终态保存期间撤销不会复活已清理的组件',async t=>{
 for(const batch of [false,true]){
  const f=await fixture(t),p=await f.service.importPng(f.p.id,{name:'待永久删除',bytes:f.png}),version=p.versions[0];
  await f.service.layers(p.id,{action:'delete',pageId:p.pages[0].id,ids:[p.pages[0].instances[0].id]});
  await f.service.library(p.id,{versionId:version.id,deleted:true});
  let path='/delete-resource-batch',input;
  if(batch)({input}=await plan(f,'version','purge',[version.id]));
  else{
   const target={kind:'version',resourceId:version.id},preview=await f.call(f.base+'/preview-resource-purge',target);
   assert.equal(preview.status,200);
   path='/purge-resource';
   input={...target,operationId:'purge-version',revision:preview.value.revision,previewDigest:preview.value.digest,confirmed:true};
  }
  let release,arrive,saves=0;
  const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),write=f.service.projectFileIO.writeFile;
  f.service.projectFileIO.writeFile=async(...args)=>{if(++saves===2){arrive();await gate;}return write(...args);};
  const deleting=f.call(f.base+path,input);
  await Promise.race([arrived,deleting.then(result=>assert.fail(JSON.stringify(result)))]);
  const undoing=f.service.undo(p.id);
  release();
  const [deleted,undone]=await Promise.all([deleting,undoing]);
  assert.equal(deleted.status,200);
  assert.deepEqual(undone.versions,[]);
  assert.deepEqual(f.service.current(p.id).versions,[]);
  assert.deepEqual((await new ProjectService(f.root).open(p.id)).versions,[]);
 }
});

test('批量永久删除重试界面锁定原成员，成功后撤销不能复活素材',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id);await f.service.layers(p.id,{action:'delete',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});await apply(f,'version','delete',ids);
 const value=await plan(f,'version','purge',ids.slice(0,2)),save=f.service.save.bind(f.service);let saves=0;
 f.service.save=async id=>{if(++saves===2)throw new Error('最终保存失败');return save(id);};await f.call(f.base+'/delete-resource-batch',value.input);f.service.save=save;
 const page=await openEditorPage({origin:f.origin,projectId:p.id});await page.click('#batch-purge-components');assert.match(page.$('#batch-delete-error').textContent,/同一原范围/);assert.equal(page.$('#batch-delete-all').disabled,true);assert.equal(page.$('#batch-delete-item-'+ids[2]).checked,false);
 page.$('#batch-delete-sort').value='name';await page.$('#batch-delete-sort').onchange();assert.equal(page.$('#batch-delete-item-'+ids[0]).checked,true);assert.equal(page.$('#batch-delete-item-'+ids[1]).checked,true);assert.equal(page.$('#batch-delete-item-'+ids[2]).checked,false);assert.equal(page.$('#batch-delete-item-'+ids[2]).disabled,true);await page.click('#batch-delete-apply');
 await f.service.addText(p.id,{content:'后续编辑'});await f.service.undo(p.id);assert.deepEqual(f.service.current(p.id).versions.map(v=>v.id),[ids[2]]);
});

test('确认期间其他编辑使整批请求失效，选择范围不自动加入新页面',async t=>{
 const f=await fixture(t),ids=await pages(f),page=await openEditorPage({origin:f.origin,projectId:f.p.id});await page.click('#batch-delete-pages');await select(page,ids[0]);await page.click('#batch-delete-preview');
 await f.service.createPage(f.p.id,{operationId:'new-arrival',name:'后来页面',width:512,height:512});await page.click('#batch-delete-apply');assert.match(page.$('#batch-delete-error').textContent,/工程已更新/);assert.equal(f.service.current(f.p.id).pages.length,4);assert.equal(page.$('#batch-delete-items').children.length,3);await page.click('#batch-delete-cancel');
});

test('永久删除原范围记录保存失败时不触及文件，同一确认恢复后并发重试仅完成一次',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id);await f.service.layers(p.id,{action:'delete',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});await apply(f,'version','delete',ids);
 const value=await plan(f,'version','purge',ids.slice(0,2)),save=f.service.save.bind(f.service);f.service.save=async()=>{throw new Error('原范围保存失败');};
 assert.equal((await f.call(f.base+'/delete-resource-batch',value.input)).status,500);for(const version of p.versions)assert.deepEqual(await readFile(join(f.root,p.id,version.originalFile)),f.png);
 f.service.save=save;const results=await Promise.all([f.call(f.base+'/delete-resource-batch',value.input),f.call(f.base+'/delete-resource-batch',value.input)]);assert.deepEqual(results.map(r=>r.status),[200,200]);assert.equal(p.resourceBatchOperations.filter(r=>r.input.mode==='purge').length,1);assert.deepEqual(p.versions.map(v=>v.id),[ids[2]]);
});

test('恢复清理前发现原文件被替换则保留新文件，原范围不可借重试接管',async t=>{
 const f=await fixture(t),ids=await versions(f),p=f.service.current(f.p.id);await f.service.layers(p.id,{action:'delete',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});await apply(f,'version','delete',ids);
 const value=await plan(f,'version','purge',ids.slice(0,2)),file=p.versions[0].originalFile,save=f.service.save.bind(f.service);f.service.save=async()=>{throw new Error('原范围保存失败');};await f.call(f.base+'/delete-resource-batch',value.input);f.service.save=save;
 const changed=Buffer.concat([f.png,Buffer.from('new-source')]);await writeFile(join(f.root,p.id,file),changed);const result=await f.call(f.base+'/delete-resource-batch',value.input);assert.equal(result.status,500);assert.match(result.value.error,/原图已变化/);assert.deepEqual(await readFile(join(f.root,p.id,file)),changed);assert.deepEqual(await readFile(join(f.root,p.id,p.versions[1].originalFile)),f.png);
});

for(const [kind,mode,entry] of [['page','delete','batch-delete-pages'],['page','purge','batch-purge-pages'],['version','delete','batch-delete-components'],['version','purge','batch-purge-components']]){
 test(`${kind}/${mode} 批量界面可切换排序，勾选及确认身份保持，提交只处理原成员`,async t=>{
  const f=await fixture(t),ids=kind==='page'?await pages(f):await versions(f),p=f.service.current(f.p.id);
  if(kind==='page')p.pages.forEach((page,index)=>{page.name=['10-界面','2-界面','1-界面'][index];});
  else p.components.forEach((component,index)=>{component.name=['10-组件','2-组件','1-组件'][index];});
  (kind==='page'?p.pages:p.versions).forEach((item,index)=>{item.createdAt=['2026-11-04T03:00:00Z','2026-11-04T01:00:00Z','2026-11-04T02:00:00Z'][index];});
  if(mode==='purge'){
   if(kind==='version')await f.service.layers(p.id,{action:'delete',ids:p.pages[0].instances.map(i=>i.id),pageId:p.pages[0].id});
   await apply(f,kind,'delete',ids.slice(0,2));
  }
  const page=await openEditorPage({origin:f.origin,projectId:p.id}),before=structuredClone(f.service.current(p.id)),sort=()=>page.$('#batch-delete-sort'),order=()=>page.$('#batch-delete-items').querySelectorAll('input').map(n=>n.value);
  await page.click('#'+entry);assert.equal(sort().value,'created');assert.deepEqual(order(),mode==='purge'?[ids[1],ids[0]]:[ids[1],ids[2],ids[0]]);
  await select(page,ids[0]);page.$('#batch-delete-items').scrollTop=99;sort().value='name';await sort().onchange();assert.equal(page.$('#batch-delete-items').scrollTop,0);
  assert.deepEqual(order(),mode==='purge'?[ids[1],ids[0]]:[ids[2],ids[1],ids[0]]);assert.equal(page.$('#batch-delete-item-'+ids[0]).checked,true);assert.equal(page.$('#batch-delete-item-'+ids[1]).checked,false);assert.deepEqual(f.service.current(p.id),before);
  await select(page,ids[1]);await page.click('#batch-delete-preview');const impact=page.$('#batch-delete-impact').children.map(n=>n.textContent).join('');
  sort().value='created';await sort().onchange();assert.equal(page.$('#batch-delete-item-'+ids[0]).disabled,true);assert.equal(page.$('#batch-delete-item-'+ids[1]).checked,true);assert.equal(page.$('#batch-delete-impact').children.map(n=>n.textContent).join(''),impact);
  await page.click('#batch-delete-apply');const result=f.service.current(p.id),record=result.resourceBatchOperations.at(-1);assert.equal(record.input.kind,kind);assert.equal(record.input.mode,mode);assert.deepEqual(record.input.resourceIds,ids.slice(0,2));assert.equal(record.state,'completed');
  if(mode==='purge')assert.ok((kind==='page'?result.pages:result.versions).some(r=>r.id===ids[2]));
 });
}

test('批量排序继承当前页面排序，各工程和操作类型分别记忆，取消保留选择范围外的数据',async t=>{
 const f=await fixture(t),ids=await pages(f),storage=new Map([[`layerscene-page-sort-${f.p.id}`,'name']]),page=await openEditorPage({origin:f.origin,projectId:f.p.id,storage});
 await page.click('#batch-delete-pages');assert.equal(page.$('#batch-delete-sort').value,'name');page.$('#batch-delete-sort').value='created';await page.$('#batch-delete-sort').onchange();await page.click('#batch-delete-cancel');
 await page.click('#batch-delete-pages');assert.equal(page.$('#batch-delete-sort').value,'created');await page.click('#batch-delete-cancel');
 await apply(f,'page','delete',ids.slice(0,2));
 const reopened=await openEditorPage({origin:f.origin,projectId:f.p.id,storage});await reopened.click('#batch-purge-pages');assert.equal(reopened.$('#batch-delete-sort').value,'name');await reopened.click('#batch-delete-cancel');
 const other=await f.service.create({name:'另一个工程',width:512,height:512}),otherPage=await openEditorPage({origin:f.origin,projectId:other.id,storage});await otherPage.click('#batch-delete-pages');assert.equal(otherPage.$('#batch-delete-sort').value,'created');await otherPage.click('#batch-delete-cancel');
 assert.equal(f.service.current(f.p.id).pages.length,1);assert.equal(f.service.current(f.p.id).deletedPages.length,2);
});
