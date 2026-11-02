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
import { openEditorPage } from '../../test-support/editor-page.js';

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
const bindings=p=>p.pages.flatMap(page=>page.instances.map(i=>i.versionId));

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
 const f=await fixture(t),{service,id}=f,original=structuredClone(service.current(id).pages);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:id}),{$}=page;
 await page.click('#version-sync-button');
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
 await page.click('#sync-restore-'+f.instances[2].instanceId);
 assert.match($('#sync-notice').textContent,/已恢复.*同步前版本/);
 assert.deepEqual(bindings(service.current(id)),[f.sourceVersionId,f.targetVersionId,f.sourceVersionId,f.sourceVersionId]);
 await page.click('#sync-back');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement.id,'version-sync-button');
 await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();assert.equal(bindings(service.current(id))[2],f.targetVersionId);
 await $('#history-actions').querySelectorAll('button')[1].onclick();await page.idle();assert.equal(bindings(service.current(id))[2],f.sourceVersionId);
 await page.click('#save-button');await page.click('#home-button');await $('#projects').children[0].children[1].onclick();await page.idle();
 assert.deepEqual(service.current(id).pages,original.map(p=>({...p,instances:p.instances.map(i=>({...i,versionId:i.id===f.instances[1].instanceId?f.targetVersionId:i.versionId}))})));
 await page.click('#version-sync-button');assert.match($('#sync-results').querySelector('p').textContent,/成功 2/);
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

test('实际面板显示失败和冲突且可定位对象；关闭后迟到预览不覆盖新工程',async t=>{
 const f=await fixture(t),{service,id}=f;
 const other=await service.create({name:'另一个工程',width:256,height:256});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:id}),{$}=page;
 await page.click('#version-sync-button');await page.click('#sync-preview');
 const checks=$('#sync-targets').querySelectorAll('input');checks[0].checked=true;checks[0].onchange();checks[2].checked=true;checks[2].onchange();
 await service.transform(id,f.instances[2].instanceId,{x:222},f.instances[2].pageId);
 await rm(join(f.root,id,'assets',f.targetVersionId+'.png'));
 await page.click('#sync-apply');assert.match($('#sync-notice').textContent,/成功 0.*冲突 1.*失败 1/);
 assert.match($('#sync-results').children[1].querySelector('p').textContent,/素材缺失/);
 await page.click('#sync-locate-'+f.instances[2].instanceId);assert.equal($('#workflow-panel').hidden,true);assert.match($('#page-size').textContent,/详情页/);assert.match($('#selected-name').textContent,/木牌/);
 await writeFile(join(f.root,id,'assets',f.targetVersionId+'.png'),f.png);
 await page.click('#version-sync-button');const delayed=page.delayNextResponse({path:`/api/projects/${id}/preview-version-sync`});
 const pending=page.click('#sync-preview');await delayed.arrived;
 await page.click('#sync-back');await page.click('#home-button');
 const row=$('#projects').children.find(n=>n.children[0].textContent===other.name);await row.children[1].onclick();await page.idle();
 delayed.release();await pending;
 assert.equal($('#project-title').textContent,other.name);assert.equal($('#workflow-panel').hidden,true);
 await page.click('#version-sync-button');assert.equal($('#sync-targets').children.length,0);assert.match($('#sync-notice').textContent,/尚无/);
});
