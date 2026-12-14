import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t) {
 const root=await mkdtemp(join(tmpdir(),'ls-sync-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const reuseAdapter=async request=>{const p=service.current(id),v=p.versions.find(v=>v.generation?.taskId===request.task);return {path:join(root,id,v.originalFile),sha256:v.sha256,summary:{qualification:{all_qualified:true}}};};
 const service=new ProjectService(root,{reuseAdapter}),p=await service.create({name:'范围同步',width:512,height:512}),id=p.id,pageId=p.pages[0].id;
 const planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await planning.upload(id,{name:'观察依据.png',role:'structure',png:png.toString('base64')});
 const ref=planning.state(id).references.at(-1),{context}=await planning.hooks.prepareRequest({text:'观察木牌',context:{projectId:id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'木牌',description:'木质底板，正常状态，排除普通文案',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 await planning.approve(id,{digest:planning.state(id).draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格停止',actor:'user',purpose:'production'});
 const generation=createComponentGeneration(service,{adapter:async()=>({path:ref.path,sha256:ref.sha256,info:{controlled:true}})});
 let input={requestId:'source',text:'制作木牌',context:{projectId:id,pageId,approvalId:planning.state(id).approvals.at(-1).id,componentId:'C01',maxCalls:1}};
 let prepared=await generation.hooks.prepareRequest(input);
 const source=await generation.hooks.completeRequest({...input,...prepared},{result:{taskId:prepared.context.id}}),first=service.current(id).pages[0].instances[0],componentId=first.componentId;
 const proposal=await generation.proposeRevision(id,{pageId,instanceId:first.id,requirements:'木牌颜色加深',maxCalls:1,stopCondition:'一次停止'});
 const approval=await generation.approveRevision(id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试批准本件'});
 input={requestId:'target',text:proposal.requirements,context:{projectId:id,pageId,instanceId:first.id,componentId:'C01',approvalId:approval.id,maxCalls:1}};
 prepared=await generation.hooks.prepareRequest(input);
 const target=await generation.hooks.completeRequest({...input,...prepared},{result:{taskId:prepared.context.id}}),targetVersionId=target.candidate.versionId,sourceVersionId=source.binding.versionId;
 const second=(await service.createPage(id,{operationId:'page-two',name:'详情页',width:720,height:1280})).pages[1];
 for(const [operationId,where] of [['first-again',pageId],['second-a',second.id],['second-b',second.id]])await service.placeVersion(id,{operationId,pageId:where,componentId,versionId:sourceVersionId});
 const instances=service.current(id).pages.flatMap(page=>page.instances.map(instance=>({pageId:page.id,instanceId:instance.id})));
 await service.transform(id,instances[2].instanceId,{x:150,y:87,width:260,height:180,rotation:12},second.id);
 await service.save(id);
 return {root,service,id,pageId,componentId,sourceVersionId,targetVersionId,instances,png,reuseAdapter};
}
const versions=f=>({componentId:f.componentId,sourceVersionId:f.sourceVersionId,targetVersionId:f.targetVersionId});
const bindings=p=>p.pages.flatMap(page=>page.instances.filter(i=>i.type==='image').map(i=>i.versionId));

test('预览冻结两页准确实例，显式选中范围同步且布局、范围外、原素材及生产记录保持',async t=>{
 const f=await fixture(t),{service,id}=f,before=structuredClone(service.current(id));
 const preview=await service.previewVersionSync(id,versions(f));
 assert.deepEqual(preview.targets.map(({pageId,instanceId})=>({pageId,instanceId})),f.instances);
 assert.deepEqual(preview.targets.map(i=>i.pageName),['页面 1','页面 1','详情页','详情页']);
 assert.deepEqual(bindings(service.current(id)),Array(4).fill(f.sourceVersionId));
 const input={operationId:'sync-selected',previewId:preview.id,targets:[f.instances[1],f.instances[2]]},result=await service.applyVersionSync(id,input);
 assert.deepEqual(result.result.items.map(i=>i.status),['success','success']);
 assert.deepEqual(bindings(result.project),[f.sourceVersionId,f.targetVersionId,f.targetVersionId,f.sourceVersionId]);
 assert.deepEqual(result.project.pages,before.pages.map(page=>({...page,instances:page.instances.map(instance=>({...instance,versionId:[f.instances[1].instanceId,f.instances[2].instanceId].includes(instance.id)?f.targetVersionId:instance.versionId}))})));
 assert.deepEqual(result.project.componentGeneration,before.componentGeneration);
 assert.deepEqual(await service.asset(id,f.sourceVersionId),f.png);assert.deepEqual(await service.asset(id,f.targetVersionId),f.png);
 assert.deepEqual(await service.applyVersionSync(id,input),result);
 await service.undo(id);assert.deepEqual(bindings(service.current(id)),Array(4).fill(f.sourceVersionId));
 await service.applyVersionSync(id,input);assert.deepEqual(bindings(service.current(id)),Array(4).fill(f.sourceVersionId));
 await service.redo(id);assert.deepEqual(bindings(service.current(id)),bindings(result.project));
 await service.save(id);const reopened=await new ProjectService(f.root).open(id);assert.deepEqual(reopened.pages,result.project.pages);
});

test('认证HTTP先预览再选范围；过期对象逐项冲突，重复及异范围重传受到保护',async t=>{
 const f=await fixture(t),{service,id}=f;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const post=async(action,body,auth=token)=>{const response=await fetch(`${origin}/api/projects/${id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':auth},body:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
 assert.equal((await post('preview-version-sync',versions(f),'wrong')).status,403);
 const response=await post('preview-version-sync',versions(f));assert.equal(response.status,200);
 const preview=response.body;
 await service.transform(id,f.instances[2].instanceId,{x:300},f.instances[2].pageId);await service.undo(id);
 await service.layers(id,{pageId:f.pageId,action:'lock',ids:[f.instances[1].instanceId],locked:true});
 const input={operationId:'http-sync',previewId:preview.id,targets:f.instances.slice(0,3)};
 const synced=await post('apply-version-sync',input);assert.equal(synced.status,200);
 assert.deepEqual(synced.body.result.items.map(i=>i.status),['success','conflict','conflict']);
 assert.deepEqual(bindings(synced.body.project),[f.targetVersionId,f.sourceVersionId,f.sourceVersionId,f.sourceVersionId]);
 assert.equal((await post('apply-version-sync',input)).body.project.revision,synced.body.project.revision);
 assert.equal((await post('apply-version-sync',{...input,targets:[f.instances[3]]})).status,409);
 assert.equal((await post('apply-version-sync',{...input,operationId:'outside',targets:[{pageId:f.pageId,instanceId:'absent'}]})).status,400);
 assert.equal((await post('apply-version-sync',{...input,operationId:'empty',targets:[]})).status,400);
});

test('真实编辑器脚本通过入口预览两页、勾选同步、恢复旧版并返回；保存重开保持',async t=>{
 const f=await fixture(t),{service,id}=f;
 await service.addText(id,{pageId:f.pageId,content:'领取 100'});await service.save(id);
 const original=structuredClone(service.current(id).pages);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:id}),{$}=page;t.after(()=>page.dispose());
 page.$('#project-more').open=true;await page.click('#generation-button');
 assert.equal($('#version-sync-button'),null);
 assert.equal($('#version-sync').parentElement.id,'component-generation');
 assert.equal($('#version-sync').hidden,false);assert.equal($('#editor').hidden,false);
 $('#sync-source').value=f.sourceVersionId;$('#sync-target').value=f.targetVersionId;
 await page.click('#sync-preview');
 assert.equal($('#sync-targets').querySelectorAll('input').length,4);
 assert.ok($('#sync-targets').querySelectorAll('input').every(n=>!n.checked));
 assert.match($('#sync-scope-summary').textContent,/2.*页面.*4.*实例/);
 assert.doesNotMatch($('#sync-scope-summary').textContent,new RegExp(f.componentId));
 const first=$('#sync-select-'+f.instances[1].instanceId),second=$('#sync-select-'+f.instances[2].instanceId);
 first.checked=true;first.onchange();second.checked=true;second.onchange();
 await page.click('#sync-apply');
 assert.match($('#sync-notice').textContent,/成功 2.*冲突 0.*失败 0/);
 assert.deepEqual(bindings(service.current(id)),[f.sourceVersionId,f.targetVersionId,f.targetVersionId,f.sourceVersionId]);
 assert.equal($('#sync-restore-'+f.instances[2].instanceId),null);
 await page.click('#sync-version-'+f.instances[2].instanceId);
 assert.equal(page.document.activeElement.id,'version-preview-'+f.sourceVersionId);
 assert.equal(bindings(service.current(id))[2],f.targetVersionId);
 await page.click('#version-restore-'+f.sourceVersionId);
 assert.match($('#codex-status').textContent,/已恢复并保存/);
 assert.deepEqual(bindings(service.current(id)),[f.sourceVersionId,f.targetVersionId,f.sourceVersionId,f.sourceVersionId]);
 await page.click('#sync-return-origin');assert.match(page.currentPageLabel(),/页面 1/);
 await page.click('#generation-back');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.$('#project-more').open,false);assert.equal(page.document.activeElement.id,'project-more-toggle');
 await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();assert.equal(bindings(service.current(id))[2],f.targetVersionId);
 await $('#history-actions').querySelectorAll('button')[1].onclick();await page.idle();assert.equal(bindings(service.current(id))[2],f.sourceVersionId);
 await page.click('#save-button');await page.returnToProjects();await $('#projects').children[0].children[1].onclick();await page.idle();
 assert.deepEqual(service.current(id).pages,original.map(p=>({...p,instances:p.instances.map(i=>({...i,...(i.type==='image'?{versionId:i.id===f.instances[1].instanceId?f.targetVersionId:i.versionId}:{})}))})));
 await page.click('#generation-button');assert.match($('#sync-results').querySelector('p').textContent,/成功 2/);
 const cold=await openEditorPage({origin,projectId:id});t.after(()=>cold.dispose());await cold.click('#generation-button');
 await cold.click('#sync-version-'+f.instances[2].instanceId);
 assert.equal(cold.$('#sync-return-origin').hidden,false);
 await cold.click('#sync-return-origin');assert.match(cold.currentPageLabel(),/页面 1/);
});

test('预览后新增实例不进入冻结范围；缺失原图逐项失败，修复后使用新操作同步，锁定对象保留',async t=>{
 const f=await fixture(t),{service,id}=f;
 await service.layers(id,{pageId:f.pageId,action:'lock',ids:[f.instances[1].instanceId],locked:true});
 const preview=await service.previewVersionSync(id,versions(f));
 await service.placeVersion(id,{operationId:'new-after-preview',pageId:f.pageId,componentId:f.componentId,versionId:f.sourceVersionId});
 const late=service.current(id).pages[0].instances.at(-1),input={operationId:'missing-asset',previewId:preview.id,targets:[f.instances[0],f.instances[1]]};
 await assert.rejects(service.applyVersionSync(id,{...input,targets:[{pageId:f.pageId,instanceId:late.id}]}),/预览中的/);
 await rm(join(f.root,id,'assets',f.targetVersionId+'.png'));
 const failed=await service.applyVersionSync(id,input);assert.deepEqual(failed.result.items.map(i=>i.status),['failed','failed']);assert.match(failed.result.items[0].message,/素材缺失/);
 assert.ok(bindings(failed.project).every(v=>v===f.sourceVersionId));
 await writeFile(join(f.root,id,'assets',f.targetVersionId+'.png'),f.png);
 const applied=await service.applyVersionSync(id,{...input,operationId:'repaired'});assert.deepEqual(applied.result.items.map(i=>i.status),['success','failed']);assert.match(applied.result.items[1].message,/锁定/);
 assert.equal(applied.project.pages[0].instances.at(-1).versionId,f.sourceVersionId);
 await assert.rejects(service.applyVersionSync(id,{...input,operationId:'malformed',targets:[null]}),error=>error.status===400);
});

for(const action of ['preview-version-sync','apply-version-sync'])test(action+' 版本核验期间可撤销新增页面，返回后按当前目标提交',async t=>{
 const f=await fixture(t),{service,id}=f;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const post=async(action,body,auth=token)=>{const response=await fetch(`${origin}/api/projects/${id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':auth},body:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
 const preview=(await post('preview-version-sync',versions(f))).body;
 const input=action==='preview-version-sync'?versions(f):{operationId:'late-sync',previewId:preview.id,targets:[f.instances[0]]};
 const created=await post('pages',{operationId:'temp-page',name:'临时页',width:512,height:512});
 assert.equal(created.body.pages.length,3);
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 service.reuseAdapter=async request=>{entered.resolve();await release.promise;return f.reuseAdapter(request);};
 const pending=post(action,input);
 await entered.promise;
 const undo=post('undo',{});
 let timer;
 try{
  const result=await Promise.race([undo,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('撤销被只读核验阻塞')),5000);})]);
  assert.equal(result.body.pages.length,2);
 }finally{clearTimeout(timer);release.resolve();await Promise.allSettled([pending,undo]);}
 const result=await pending;
 assert.equal(result.status,200,result.body.error);
 if(action==='preview-version-sync')assert.deepEqual(result.body.targets.map(({pageId,instanceId})=>({pageId,instanceId})),f.instances);
 else assert.equal(result.body.result.items[0].status,'success');
});

test('合格来源读取等待期间仅撤销其他实例仍同步当前工程，目标改后撤销则逐项冲突',async t=>{
 for(const changedTarget of [false,true]){
  const f=await fixture(t),{service,id}=f,preview=await service.previewVersionSync(id,versions(f));
  let arrive,release,once=true;const arrived=new Promise(r=>arrive=r),gate=new Promise(r=>release=r);
  service.reuseAdapter=async input=>{const result=await f.reuseAdapter(input);if(once){once=false;arrive();await gate;}return result;};
  const pending=service.applyVersionSync(id,{operationId:'delayed',previewId:preview.id,targets:[f.instances[0],f.instances[2]]});
  await arrived;const object=changedTarget?f.instances[2]:f.instances[3];await service.transform(id,object.instanceId,{x:240},object.pageId);await service.undo(id);release();
  const applied=await pending;assert.deepEqual(applied.result.items.map(i=>i.status),changedTarget?['success','conflict']:['success','success']);
  assert.deepEqual(bindings(applied.project),[f.targetVersionId,f.sourceVersionId,changedTarget?f.sourceVersionId:f.targetVersionId,f.sourceVersionId]);
  assert.deepEqual((await new ProjectService(f.root).open(id)).pages,applied.project.pages);
 }
});

test('同步保存失败后并发重传恢复持久化，一次撤销恢复；重启后旧范围仍检测单调冲突',async t=>{
 const f=await fixture(t),{service,id}=f,preview=await service.previewVersionSync(id,versions(f)),input={operationId:'save-retry',previewId:preview.id,targets:[f.instances[2]]};
 await rm(join(f.root,id,'project.json'));await mkdir(join(f.root,id,'project.json'));
 await assert.rejects(service.applyVersionSync(id,input),/保存失败/);assert.equal(bindings(service.current(id))[2],f.targetVersionId);
 await rm(join(f.root,id,'project.json'),{recursive:true});
 const [one,two]=await Promise.all([service.applyVersionSync(id,input),service.applyVersionSync(id,input)]);assert.equal(one.project.revision,two.project.revision);
 assert.equal(service.current(id).versionSync.operations.length,1);
 await service.undo(id);assert.equal(bindings(service.current(id))[2],f.sourceVersionId);
 await service.redo(id);assert.equal(bindings(service.current(id))[2],f.targetVersionId);
 await service.undo(id);await service.save(id);
 const next=new ProjectService(f.root,{reuseAdapter:f.reuseAdapter});await next.open(id);
 const retry=await next.applyVersionSync(id,input);assert.equal(bindings(retry.project)[2],f.sourceVersionId);
 const stale=await next.applyVersionSync(id,{...input,operationId:'old-after-restart'});assert.equal(stale.result.items[0].status,'conflict');
});

test('实际面板显示失败和过期范围且可定位对象；关闭后迟到预览不覆盖新工程',async t=>{
 const f=await fixture(t),{service,id}=f;
 const other=await service.create({name:'另一个工程',width:256,height:256});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:id}),{$}=page;
 await page.click('#generation-button');await page.click('#sync-preview');
 const checks=$('#sync-targets').querySelectorAll('input');checks[0].checked=true;checks[0].onchange();checks[2].checked=true;checks[2].onchange();
 await service.transform(id,f.instances[2].instanceId,{x:222},f.instances[2].pageId);
 await page.click('#sync-apply');assert.match($('#sync-notice').textContent,/已变化.*重新预览/);
 await page.click('#sync-preview');
 for(const index of [0,2]){const check=$('#sync-targets').querySelectorAll('input')[index];check.checked=true;check.onchange();}
 await rm(join(f.root,id,'assets',f.targetVersionId+'.png'));
 await page.click('#sync-apply');assert.match($('#sync-notice').textContent,/成功 0.*冲突 0.*失败 2/);
 assert.match($('#sync-results').children[1].querySelector('p').textContent,/素材缺失/);
 await page.click('#sync-locate-'+f.instances[2].instanceId);assert.equal($('#workflow-panel').hidden,false);assert.match(page.currentPageLabel(),/详情页/);assert.match($('#selected-name').textContent,/木牌/);
 assert.match($('#workspace-context').textContent,/范围同步.*详情页.*已选 1 个对象/);
 await writeFile(join(f.root,id,'assets',f.targetVersionId+'.png'),f.png);
 await page.click('#generation-button');const delayed=page.delayNextResponse({path:`/api/projects/${id}/preview-version-sync`});
 const pending=page.click('#sync-preview');await delayed.arrived;
 await page.click('#generation-back');await page.returnToProjects();
 const row=$('#projects').children.find(n=>n.children[0].textContent===other.name);await row.children[1].onclick();await page.idle();
 delayed.release();await pending;
 assert.equal($('#project-title').textContent,other.name);assert.equal($('#workflow-panel').hidden,true);
 await page.click('#generation-button');assert.equal($('#sync-targets').children.length,0);assert.match($('#sync-notice').textContent,/尚无/);
});

test('制作内同步审阅跨页返回及同标签重开保持实际勾选，保存受阻沿原操作补存',async t=>{
 const f=await fixture(t),{service,id}=f,envelopes=[],requests=[],storage=new Map();
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 server.on('request',r=>requests.push({method:r.method,path:r.url}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 let page=await openEditorPage({origin,projectId:id,storage});t.after(()=>page.dispose());
 await page.click('#generation-button');await page.click('#sync-preview');
 let check=page.$('#sync-select-'+f.instances[2].instanceId);check.checked=true;check.onchange();
 const previewId=service.current(id).versionSync.previews.at(-1).id;
 await page.click('#generation-back');
 await page.$('#page-list').children.find(n=>n.dataset.pageId===f.instances[2].pageId).onclick();await page.idle();
 await page.click('#generation-button');assert.match(page.currentPageLabel(),/详情页/);
 assert.equal(page.$('#sync-select-'+f.instances[2].instanceId)?.checked,true);
 await page.click('#sync-return-origin');assert.match(page.currentPageLabel(),/页面 1/);
 assert.equal(page.$('#sync-select-'+f.instances[2].instanceId)?.checked,true);
 assert.equal(page.$('#sync-apply').disabled,false);
 assert.equal(service.current(id).versionSync.previews.length,1);
 assert.equal(service.current(id).versionSync.operations.length,0);
 const projectFile=join(f.root,id,'project.json');await rm(projectFile);await mkdir(projectFile);
 await page.click('#sync-apply');assert.match(page.$('#sync-notice').textContent,/保存失败/);
 const operationId=service.current(id).versionSync.operations[0].input.operationId;
 assert.equal(service.current(id).versionSync.operations[0].input.previewId,previewId);
 await rm(projectFile,{recursive:true});
 page.dispose();page=await openEditorPage({origin,projectId:id,storage});await page.click('#generation-button');
 assert.equal(page.$('#sync-select-'+f.instances[2].instanceId).checked,true);
 await page.click('#sync-apply');assert.match(page.$('#sync-notice').textContent,/成功 1/);
 assert.equal(service.current(id).versionSync.operations.length,1);
 assert.equal(service.current(id).versionSync.operations[0].input.operationId,operationId);
 const reopened=await new ProjectService(f.root).open(id);
 assert.deepEqual(bindings(reopened),[f.sourceVersionId,f.sourceVersionId,f.targetVersionId,f.sourceVersionId]);
 assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/apply-version-sync')).length,2);
 assert.equal(envelopes.length,0);
});

test('制作内同步重新核对已编辑范围，选源和浏览不派发且返回保留未选实例',async t=>{
 const f=await fixture(t),{service,id}=f,requests=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 server.on('request',r=>requests.push({method:r.method,path:r.url}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:id});t.after(()=>page.dispose());
 await page.click('#generation-button');
 page.$('#sync-source').value=f.sourceVersionId;page.$('#sync-source').onchange();
 assert.equal(service.current(id).versionSync?.operations?.length??0,0);
 await page.click('#sync-preview');
 const check=page.$('#sync-select-'+f.instances[2].instanceId);check.checked=true;check.onchange();
 await service.transform(id,f.instances[2].instanceId,{x:309},f.instances[2].pageId);await service.undo(id);
 await page.click('#sync-apply');
 assert.match(page.$('#sync-notice').textContent,/已变化.*重新预览/);
 assert.match(page.$('#sync-notice').textContent,/详情页 · 木牌 · 第 1 层/);
 assert.equal(service.current(id).versionSync.operations.length,0);
 assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/apply-version-sync')).length,0);
 assert.equal(page.document.activeElement.id,'sync-preview');
 await page.click('#sync-preview');
 assert.ok(page.$('#sync-targets').querySelectorAll('input').every(n=>!n.checked));
 assert.deepEqual(bindings(service.current(id)),Array(4).fill(f.sourceVersionId));
});

test('同步预览完成后保留同步焦点，等待期间其他编辑及离开会话的焦点保持',async t=>{
 const f=await fixture(t),{service,id}=f;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:id,nativeFocus:true});t.after(()=>page.dispose());
 page.$('#project-more').open=true;await page.click('#generation-button');
 let gate=page.delayNextResponse({path:`/api/projects/${id}/preview-version-sync`});
 let pending=page.click('#sync-preview');await gate.arrived;
 assert.equal(page.document.activeElement,page.document.body);
 gate.release();await pending;
 assert.equal(page.document.activeElement.id,'sync-preview');
 assert.equal(page.document.activeElement.disabled,false);
 assert.equal(page.document.activeElement.isConnected,true);
 const check=page.$('#sync-select-'+f.instances[0].instanceId);await page.click('#'+check.id);check.checked=true;check.onchange();
 assert.equal(page.document.activeElement,check);
 gate=page.delayNextResponse({path:`/api/projects/${id}/apply-version-sync`});
 pending=page.click('#sync-apply');await gate.arrived;
 assert.equal(page.document.activeElement,page.document.body);
 gate.release();await pending;
 assert.equal(page.document.activeElement.id,'sync-preview');
 assert.equal(page.document.activeElement.disabled,false);
 gate=page.delayNextResponse({path:`/api/projects/${id}/preview-version-sync`});
 pending=page.click('#sync-preview');await gate.arrived;await page.click('#codex-instruction');
 gate.release();await pending;
 assert.equal(page.document.activeElement.id,'codex-instruction');
 const next=page.$('#sync-targets').querySelectorAll('input')[0];next.checked=true;next.onchange();
 gate=page.delayNextResponse({path:`/api/projects/${id}/apply-version-sync`});
 pending=page.click('#sync-apply');await gate.arrived;await page.click('#codex-instruction');
 gate.release();await pending;
 assert.equal(page.document.activeElement.id,'codex-instruction');
 gate=page.delayNextResponse({path:`/api/projects/${id}/preview-version-sync`});
 pending=page.click('#sync-preview');await gate.arrived;await page.key('Escape');
 assert.equal(page.$('#project-more').open,false);assert.equal(page.document.activeElement.id,'project-more-toggle');
 gate.release();await pending;
 assert.equal(page.document.activeElement.id,'project-more-toggle');
 assert.equal(page.$('#workflow-panel').hidden,true);
});
