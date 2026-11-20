import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';
import {assertBindingRoundTrip,assertBoundWorkflowFailure,bindWorkflowChat,blockedWorkflowCapabilities} from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t,{routing=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-revision-workspace-')),service=new ProjectService(root),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=await service.create({name:'组件修订验收',width:720,height:1280});
 p=await service.importPng(p.id,{name:'领取底板',bytes:png});p=await service.importPng(p.id,{name:'受控候选原图',bytes:png});
 // 已保存工程夹具：同一组件的两个真实 PNG 版本，另一个实例继续绑定原版。
 const instance=p.pages[0].instances[0],versionId=p.versions[1].id;p.versions[1].componentId=instance.componentId;p.pages[0].instances[1]={...instance,id:randomUUID(),name:'其他底板',x:200};
 await writeFile(join(root,p.id,'project.json'),JSON.stringify(p));await service.open(p.id);
 p=await service.addText(p.id,{content:'领取 100'});p=await service.transform(p.id,instance.id,{x:32,y:48,width:240,height:144});
 p=await service.createPage(p.id,{operationId:randomUUID(),name:'其他页面',width:512,height:512});
 const target=service.current(p.id).pages[0].instances[0],candidate=await service.stageCandidate(p.id,{requestId:'controlled-qualified',pageId:p.pages[0].id,instanceId:instance.id,targetSnapshot:structuredClone(target),targetVersion:service.targetVersion(p.id,target),versionId,requirements:'加厚底板边框',source:{host:'controlled',interface:'saved fixture'}});
 const envelopes=[],requests=[];const {server,origin}=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{openClient:async()=>({status:'opened'})},codex:{routing,...(routing?blockedWorkflowCapabilities:{}),threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));server.on('request',r=>requests.push({method:r.method,path:r.url}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const storage=new Map(),page=await openEditorPage({origin,projectId:p.id,storage});t.after(()=>page.dispose());
 return {root,service,project:p,instance:structuredClone(target),versionId,candidate,envelopes,requests,origin,page,storage};
}
async function select(f,id=f.instance.id){await f.page.click('.instance[data-id="'+id+'"]');}
async function submit(page){await page.$('#codex-instruction').parentElement.parentElement.onsubmit({preventDefault(){}});await page.idle();}
// 浏览器在禁用已聚焦按钮时会移开焦点；轻量 DOM 在本场景补齐该浏览器边界。
function blurOnDisable(page,button){let disabled=button.disabled;Object.defineProperty(button,'disabled',{get:()=>disabled,set:value=>{disabled=value;if(value&&page.document.activeElement===button)page.document.activeElement=page.document.body;}});}

test('恢复版本禁用触发按钮失焦后聚焦同版本比较，布局和普通文字保持',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 blurOnDisable(page,$(`#version-restore-${f.instance.versionId}`));await page.click(`#version-restore-${f.instance.versionId}`);
 assert.match($('#codex-status').textContent,/已恢复并保存/);assert.equal(page.document.activeElement.id,`version-preview-${f.instance.versionId}`);assert.equal(page.document.activeElement.isConnected,true);
 assert.deepEqual(f.service.current(f.project.id).pages[0].instances[0],f.instance);assert.equal(f.service.current(f.project.id).pages[0].instances[2].content,'领取 100');assert.equal(f.envelopes.length,0);
});

test('恢复版本等待期间用户移到修订输入，迟到返回保持用户焦点',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 blurOnDisable(page,$(`#version-restore-${f.instance.versionId}`));const gate=page.delayNextResponse({path:`/api/projects/${f.project.id}/restore-version`}),restoring=page.click(`#version-restore-${f.instance.versionId}`);await gate.arrived;
 await page.click('#codex-instruction');gate.release();await restoring;
 assert.match($('#codex-status').textContent,/已恢复并保存/);assert.equal(page.document.activeElement.id,'codex-instruction');assert.equal(page.document.activeElement.isConnected,true);
});

test('恢复保存失败与同一操作重试均保留可用比较焦点',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 blurOnDisable(page,$(`#version-restore-${f.instance.versionId}`));const save=f.service.save;f.service.save=async()=>{throw new Error('受控恢复保存失败');};
 try{await page.click(`#version-restore-${f.instance.versionId}`);}finally{f.service.save=save;}
 assert.match($('#codex-status').textContent,/恢复失败/);assert.equal(page.document.activeElement.id,`version-preview-${f.instance.versionId}`);
 await page.poll();blurOnDisable(page,$(`#version-restore-${f.instance.versionId}`));await page.click(`#version-restore-${f.instance.versionId}`);
 assert.match($('#codex-status').textContent,/已恢复并保存/);assert.equal(page.document.activeElement.id,`version-preview-${f.instance.versionId}`);assert.equal(f.service.current(f.project.id).instanceEditing.operations.length,1);
});

test('恢复等待期间返回画布再重开制作，原会话返回不抢新会话焦点',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 blurOnDisable(page,$(`#version-restore-${f.instance.versionId}`));const gate=page.delayNextResponse({path:`/api/projects/${f.project.id}/restore-version`}),restoring=page.click(`#version-restore-${f.instance.versionId}`);await gate.arrived;
 await page.key('Escape');await page.click('#generation-button');const newFocus=page.document.activeElement.id;assert.ok(newFocus);assert.equal(page.document.activeElement.isConnected,true);gate.release();await restoring;
 assert.equal(page.document.activeElement.id,newFocus);assert.equal(page.document.activeElement.isConnected,true);assert.equal(f.envelopes.length,0);
});

test('组件候选在唯一制作位置比较采用及恢复，保护布局、文字、其他实例并保存重开',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');
 assert.equal($('#codex-panel').parentElement.id,'component-generation');
 assert.equal(page.document.querySelector('.properties').querySelector('#codex-panel'),null);
 await page.waitFor(()=>$(`#preview-${f.candidate.id}`));
 await page.click(`#preview-${f.candidate.id}`);assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,f.instance.versionId);
 await page.click(`#adopt-${f.candidate.id}`);assert.match($('#codex-status').textContent,/已采用并保存/);
 let saved=f.service.current(f.project.id);assert.equal(saved.pages[0].instances[0].versionId,f.versionId);
 assert.deepEqual({...saved.pages[0].instances[0],versionId:f.instance.versionId},f.instance);
 assert.equal(saved.pages[0].instances[1].versionId,f.instance.versionId);assert.equal(saved.pages[0].instances[2].content,'领取 100');
 await page.click(`#version-restore-${f.instance.versionId}`);assert.match($('#codex-status').textContent,/已恢复并保存/);
 assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,f.instance.versionId);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>reopened.dispose());
 await reopened.click('.instance[data-id="'+f.instance.id+'"]');await reopened.click('#generation-button');
 assert.equal(reopened.$(`#version-restore-${f.instance.versionId}`).disabled,true);assert.ok(reopened.$(`#adopt-${f.candidate.id}`).disabled);
 assert.equal(f.envelopes.length,0);
});

test('采用候选时早先的历史查询在途，保存后立即显示新绑定且原版可恢复',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 await select(f);await page.click('#generation-button');
 const oldVersion=f.instance.versionId,newVersion=f.versionId;
 const path=`/api/projects/${f.project.id}/instance-candidates?pageId=${f.project.pages[0].id}&instanceId=${f.instance.id}`;
 const gate=page.delayNextResponse({path,method:'GET'}),reading=page.poll();
 await gate.arrived;
 const adopting=page.click(`#adopt-${f.candidate.id}`);
 try{await page.waitFor(()=>/素材版本 2/.test($('#revision-source').textContent));}finally{gate.release();}
 await Promise.all([reading,adopting]);

 const oldRestore=$(`#version-restore-${oldVersion}`),newRestore=$(`#version-restore-${newVersion}`);
 assert.match(newRestore.parentElement.children[0].textContent,/素材版本 2.*当前绑定/);
 assert.equal(newRestore.disabled,true);
 assert.doesNotMatch(oldRestore.parentElement.children[0].textContent,/当前绑定/);
 assert.equal(oldRestore.disabled,false);
 assert.match($(`#adopt-${f.candidate.id}`).parentElement.children[0].textContent,/已采用/);

 await page.click(`#version-restore-${oldVersion}`);
 assert.match($('#codex-status').textContent,/已恢复并保存/);
 assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,oldVersion);
 assert.equal(f.envelopes.length,0);
});

test('恢复版本与历史查询交错时，当前绑定、可恢复版本和比较焦点一致',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 const oldVersion=f.instance.versionId,newVersion=f.versionId,base=`/api/projects/${f.project.id}`;
 const oldRestore=$(`#version-restore-${oldVersion}`);
 blurOnDisable(page,oldRestore);
 const restoreGate=page.delayNextResponse({path:`${base}/restore-version`});
 const restoring=page.click(`#version-restore-${oldVersion}`);
 await restoreGate.arrived;
 const historyGate=page.delayNextResponse({path:`${base}/instance-candidates?pageId=${f.project.pages[0].id}&instanceId=${f.instance.id}`,method:'GET'});
 const reading=page.poll();
 try{
  await historyGate.arrived;
  restoreGate.release();
  await page.waitFor(()=>/素材版本 1/.test($('#revision-source').textContent));
 }finally{restoreGate.release();historyGate.release();}
 await Promise.all([reading,restoring]);
 await page.poll();

 assert.match($(`#version-restore-${oldVersion}`).parentElement.children[0].textContent,/素材版本 1.*当前绑定/);
 assert.equal($(`#version-restore-${oldVersion}`).disabled,true);
 assert.doesNotMatch($(`#version-restore-${newVersion}`).parentElement.children[0].textContent,/当前绑定/);
 assert.equal($(`#version-restore-${newVersion}`).disabled,false);
 assert.equal(page.document.activeElement,$(`#version-preview-${oldVersion}`));

 await page.click(`#version-restore-${newVersion}`);
 assert.match($('#codex-status').textContent,/已恢复并保存/);
 assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,newVersion);
 assert.equal(f.envelopes.length,0);
});

test('恢复请求在途时轮询重画仍禁用恢复入口，只提交一次',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 const path=`/api/projects/${f.project.id}/restore-version`,buttonId=`#version-restore-${f.instance.versionId}`;
 const gate=page.delayNextResponse({path}),restoring=page.click(buttonId);
 try{
  await gate.arrived;
  await page.poll();
  const restore=$(buttonId);
  if(!restore.disabled)await page.click(buttonId);
  assert.equal(f.requests.filter(request=>request.method==='POST'&&request.path===path).length,1);
  assert.equal(restore.disabled,true);
  assert.doesNotMatch(restore.textContent,/重试/);
 }finally{gate.release();await restoring;}
 assert.match($('#codex-status').textContent,/已恢复并保存/);
 assert.equal(f.service.current(f.project.id).instanceEditing.operations.length,1);
});

test('采用请求在途时切换并选回同一对象，重画后仍只提交一次',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 await select(f);await page.click('#generation-button');
 const path=`/api/projects/${f.project.id}/adopt-candidate`,buttonId=`#adopt-${f.candidate.id}`;
 let arrive,release,duplicate;
 const arrived=new Promise(resolve=>{arrive=resolve;}),paused=new Promise(resolve=>{release=resolve;});
 const asset=f.service.asset;
 f.service.asset=async function(...args){
  const bytes=await asset.apply(this,args);
  if(args[1]===f.versionId){arrive();await paused;}
  return bytes;
 };
 const adopting=page.click(buttonId);
 try{
  await arrived;
  await page.poll();
  await select(f,f.project.pages[0].instances[1].id);
  await select(f);
  await page.poll();
  const adopt=$(buttonId);
  if(!adopt.disabled){
   duplicate=page.click(buttonId);
   await page.waitFor(()=>f.requests.filter(request=>request.method==='POST'&&request.path===path).length>1);
  }
  assert.equal(f.requests.filter(request=>request.method==='POST'&&request.path===path).length,1);
  assert.equal(adopt.disabled,true);
  assert.doesNotMatch(adopt.textContent,/重试/);
 }finally{
  release();
  await Promise.all([adopting,duplicate]);
  f.service.asset=asset;
 }
 assert.match($(`#adopt-${f.candidate.id}`).parentElement.children[0].textContent,/已采用/);
});

for(const restoringVersion of [false,true]){
 test(`同页切换对象后，迟到的${restoringVersion?'恢复':'采用'}回执保留当前对象的比较、反馈与焦点`,async t=>{
  const f=await fixture(t),{page}=f,{$}=page;
  const other=f.project.pages[0].instances[1],path=`/api/projects/${f.project.id}`;
  const layer=id=>$(`.instance[data-id="${id}"]`);
  await select(f);await page.click('#generation-button');
  if(restoringVersion)await page.click(`#adopt-${f.candidate.id}`);
  const gate=page.delayNextResponse({path:path+(restoringVersion?'/restore-version':'/adopt-candidate')});
  const saving=page.click(restoringVersion?`#version-restore-${f.instance.versionId}`:`#adopt-${f.candidate.id}`);
  try{
   await gate.arrived;
   await select(f,other.id);
   $('#codex-mode').value='image';$('#codex-mode').onchange();$('#codex-instruction').value='加厚另一块底板内边框';$('#codex-instruction').oninput();
   await submit(page);
   await page.click(`#version-preview-${f.versionId}`);
   assert.equal(layer(other.id).querySelector('img').src,`${path}/assets/${f.versionId}`);
   assert.match($('#codex-status').textContent,/审阅本次新增制作范围/);
  }finally{gate.release();await saving;}
  assert.equal(layer(f.instance.id).querySelector('img').src,`${path}/assets/${restoringVersion?f.instance.versionId:f.versionId}`);
  assert.equal(layer(other.id).querySelector('img').src,`${path}/assets/${f.versionId}`);
  assert.match($('#codex-status').textContent,/审阅本次新增制作范围/);
  assert.equal(page.document.activeElement,$(`#version-preview-${f.versionId}`));
  await page.click('#candidate-current');
  assert.equal(layer(other.id).querySelector('img').src,`${path}/assets/${other.versionId}`);
 });

 test(`同一对象后选的版本比较在${restoringVersion?'恢复':'采用'}回执后保持`,async t=>{
  const f=await fixture(t),{page}=f,{$}=page;
  const path=`/api/projects/${f.project.id}`,prior=f.instance.versionId,alternate=f.versionId;
  const latestComparison=restoringVersion?alternate:prior,confirmed=restoringVersion?prior:alternate;
  await select(f);await page.click('#generation-button');
  if(restoringVersion)await page.click(`#adopt-${f.candidate.id}`);
  await page.click(restoringVersion?`#version-preview-${prior}`:`#preview-${f.candidate.id}`);
  const gate=page.delayNextResponse({path:path+(restoringVersion?'/restore-version':'/adopt-candidate')});
  const saving=page.click(restoringVersion?`#version-restore-${prior}`:`#adopt-${f.candidate.id}`);
  const previewId=`#version-preview-${latestComparison}`;
  try{
   await gate.arrived;
   await page.click(previewId);
  }finally{gate.release();await saving;}
  const currentImage=()=>$(`.instance[data-id="${f.instance.id}"]`).querySelector('img').src;
  assert.equal(currentImage(),`${path}/assets/${latestComparison}`);
  assert.match($('#revision-source').textContent,restoringVersion?/素材版本 1/:/素材版本 2/);
  assert.match($('#codex-status').textContent,restoringVersion?/已恢复并保存/:/已采用并保存/);
  assert.equal(page.document.activeElement,$(previewId));
  await page.click('#candidate-current');
  assert.equal(currentImage(),`${path}/assets/${confirmed}`);
 });
}

test('恢复等待期间离开再选回同一对象，旧回执保留新一轮比较',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 const path=`/api/projects/${f.project.id}`,restoreId=`#version-restore-${f.instance.versionId}`,previewId=`#version-preview-${f.versionId}`;
 const gate=page.delayNextResponse({path:path+'/restore-version'}),restoring=page.click(restoreId);
 try{
  await gate.arrived;
  await select(f,f.project.pages[0].instances[1].id);
  await select(f);
  assert.equal($(restoreId).disabled,true);
  await page.click(previewId);
 }finally{gate.release();await restoring;}
 const currentImage=()=>$(`.instance[data-id="${f.instance.id}"]`).querySelector('img').src;
 assert.match($('#revision-source').textContent,/素材版本 1/);
 assert.equal(currentImage(),`${path}/assets/${f.versionId}`);
 assert.doesNotMatch($('#codex-status').textContent,/已恢复并保存/);
 assert.equal(page.document.activeElement,$(previewId));
 await page.click('#candidate-current');
 assert.equal(currentImage(),`${path}/assets/${f.instance.versionId}`);
});

test('候选采用保存失败后保持同一候选可重试保存，刷新状态不丢失恢复入口',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');
 await page.waitFor(()=>$(`#adopt-${f.candidate.id}`));
 const save=f.service.save;f.service.save=async()=>{throw new Error('受控磁盘保存失败');};
 try{await page.click(`#adopt-${f.candidate.id}`);}finally{f.service.save=save;}
 assert.match($('#codex-status').textContent,/采用失败/);
 await page.poll();assert.equal($(`#adopt-${f.candidate.id}`).disabled,false);assert.equal(page.document.activeElement.isConnected,true);assert.equal(page.document.activeElement.id,`adopt-${f.candidate.id}`);
 await page.click(`#adopt-${f.candidate.id}`);
 assert.match($('#codex-status').textContent,/已采用并保存/);
 await page.click('#codex-instruction');await page.poll();assert.equal(page.document.activeElement.id,'codex-instruction');assert.equal(page.document.activeElement.isConnected,true);
 const reopened=await new ProjectService(f.root).open(f.project.id);assert.equal(reopened.pages[0].instances[0].versionId,f.versionId);
 assert.equal(reopened.instanceEditing.candidates.length,1);assert.equal(f.envelopes.length,0);
});

test('恢复版本保存失败后沿原操作重试，轮询及重开保持同一恢复身份',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');await page.click(`#adopt-${f.candidate.id}`);
 const save=f.service.save;f.service.save=async()=>{throw new Error('受控恢复保存失败');};
 try{await page.click(`#version-restore-${f.instance.versionId}`);}finally{f.service.save=save;}
 assert.match($('#codex-status').textContent,/恢复失败/);const operationId=f.service.current(f.project.id).instanceEditing.operations[0].operationId;
 await page.poll();assert.equal($(`#version-restore-${f.instance.versionId}`).disabled,false);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id,storage:f.storage});
 // 复用同一标签页草稿；已有画布状态通过服务读取，失败的原恢复操作继续保存。
 t.after(()=>reopened.dispose());await reopened.click('.instance[data-id="'+f.instance.id+'"]');await reopened.click('#generation-button');
 await reopened.click(`#version-restore-${f.instance.versionId}`);
 assert.match(reopened.$('#codex-status').textContent,/已恢复并保存/);
 const saved=await new ProjectService(f.root).open(f.project.id);assert.equal(saved.instanceEditing.operations.length,1);assert.equal(saved.instanceEditing.operations[0].operationId,operationId);assert.equal(f.envelopes.length,0);
});

test('局部修订只审阅选中实例和独立新增额度，明确确认才提交，切页返回不增加批准或请求',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');
 $('#codex-mode').value='image';$('#codex-mode').onchange();$('#codex-instruction').value='只加厚底板右边框';$('#codex-instruction').oninput();
 $('#revision-budget').value='1';$('#revision-stop').value='本件合格即停止，最多一次，未知先核对';await submit(page);
 assert.match($('#revision-review').textContent,/领取底板.*原版本 1.*本次新增最多 1 次/);assert.match($('#revision-source').textContent,/32, 48.*240 × 144/);
 let state=f.service.current(f.project.id).componentGeneration;assert.equal(state.revisionProposals.length,1);assert.equal(state.revisionApprovals?.length??0,0);assert.equal(f.envelopes.length,0);
 await page.click('#revision-approve');state=f.service.current(f.project.id).componentGeneration;
 assert.equal(state.revisionApprovals.length,1);assert.equal(state.tasks.length,1);assert.equal(f.envelopes.length,1);
 const task=state.tasks[0];assert.equal(task.instance.id,f.instance.id);assert.equal(task.maxCalls,1);assert.equal(task.approval.id,state.revisionApprovals[0].id);assert.equal(task.instance.versionId,f.instance.versionId);
 await page.click('#revision-approve');assert.equal(f.envelopes.length,1);
 await $('#page-list').children.find(n=>n.dataset.pageId===f.project.pages[1].id).onclick();await page.idle();await page.click('#generation-button');assert.match($('#revision-source').textContent,/选择一个对象/);
 await $('#page-list').children.find(n=>n.dataset.pageId===f.project.pages[0].id).onclick();await page.idle();await page.click('#generation-button');
 assert.equal($('#codex-instruction').value,'只加厚底板右边框');assert.equal($('#revision-budget').value,'1');assert.equal(f.envelopes.length,1);assert.equal(f.service.current(f.project.id).componentGeneration.revisionApprovals.length,1);
});

async function reviewImagePreflight(f){
 const {page}=f,{$}=page;
 await select(f);await page.click('#generation-button');
 $('#codex-mode').value='image';$('#codex-mode').onchange();
 const instruction=$('#codex-instruction'),budget=$('#revision-budget');
 instruction.value='只加厚底板右边框';instruction.oninput();
 budget.value='2';await submit(page);
 assert.match($('#revision-review').textContent,/领取底板.*新增最多 2 次/);
 assert.equal($('#revision-approve').disabled,false);
 return {instruction,budget};
}

test('未绑定时局部图片制作保留选中实例、修订要求和预算审阅',async t=>{
 const f=await fixture(t,{routing:true}),{page}=f,{$}=page;
 const {instruction,budget}=await reviewImagePreflight(f);
 await page.click('#revision-approve');
 await assertBindingRoundTrip(page,'#component-generation',['#codex-mode','#codex-instruction','#revision-budget','#revision-approve'],{focus:'#revision-approve'});
 assert.equal($('#codex-instruction'),instruction);assert.equal(instruction.value,'只加厚底板右边框');
 assert.equal($('#revision-budget'),budget);assert.equal(budget.value,'2');
 assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,0);
 assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,f.instance.versionId);
 assert.equal(f.envelopes.length,0);
});

test('局部图片制作已绑定时留在同一预算审阅并显示具体投递能力失败',async t=>{
 const f=await fixture(t,{routing:true}),{page}=f,{$}=page;
 await bindWorkflowChat(f.service,f.project.id,'editing');
 const {instruction,budget}=await reviewImagePreflight(f);
 await assertBoundWorkflowFailure(page,'#component-generation','#revision-approve');
 assert.equal($('#codex-instruction'),instruction);assert.equal(instruction.value,'只加厚底板右边框');
 assert.equal($('#revision-budget'),budget);assert.equal(budget.value,'2');
 assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,0);
 assert.equal(f.envelopes.length,0);
});

test('局部范围返回期间切换实例或修改要求，旧审阅不进入当前选择且可继续准备',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');
 $('#codex-mode').value='image';$('#codex-mode').onchange();$('#codex-instruction').value='加厚边框';$('#codex-instruction').oninput();
 const gate=page.delayNextResponse({path:`/api/projects/${f.project.id}/revision-proposal`}),preparing=submit(page);await gate.arrived;
 await select(f,f.project.pages[0].instances[1].id);$('#codex-instruction').value='改变当前底板颜色';$('#codex-instruction').oninput();
 gate.release();await preparing;
 assert.equal($('#revision-approve').hidden,true);assert.equal($('#revision-review').textContent,'');assert.equal($('#codex-instruction').value,'改变当前底板颜色');
 assert.equal(f.envelopes.length,0);assert.equal(f.service.current(f.project.id).componentGeneration.revisionApprovals?.length??0,0);
 await submit(page);assert.match($('#revision-review').textContent,/其他底板.*改变当前底板颜色/);assert.equal($('#revision-approve').hidden,false);
 const changed=page.delayNextResponse({path:`/api/projects/${f.project.id}/revision-proposal`}),rechecking=submit(page);await changed.arrived;
 $('#codex-instruction').value='保留颜色，只加厚内边框';$('#codex-instruction').oninput();changed.release();await rechecking;
 assert.equal($('#revision-approve').hidden,true);assert.equal($('#revision-review').textContent,'');assert.equal($('#codex-instruction').value,'保留颜色，只加厚内边框');
 await submit(page);assert.match($('#revision-review').textContent,/保留颜色，只加厚内边框/);assert.equal(f.envelopes.length,0);
});

test('目标编辑和撤销后的候选保持冲突，切换实例或页面后旧查询不进入当前对象区',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');
 const oldAdopt=$(`#adopt-${f.candidate.id}`),form=$('#properties-form');form.elements.x.value='64';form.onsubmit({target:form,preventDefault(){}});await page.idle();await $('#history-actions').querySelector('button').onclick();await page.idle();
 await oldAdopt.onclick();await page.idle();assert.match($('#codex-status').textContent,/采用失败.*新编辑/);assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,f.instance.versionId);
 await page.poll();assert.equal($(`#adopt-${f.candidate.id}`).disabled,true);
 const path=`/api/projects/${f.project.id}/instance-candidates?pageId=${f.project.pages[0].id}&instanceId=${f.instance.id}`;
 const previousInstance=page.delayNextResponse({path,method:'GET'}),readingInstance=page.poll();await previousInstance.arrived;
 try{await select(f,f.project.pages[0].instances[1].id);}finally{previousInstance.release();}
 await readingInstance;await page.waitFor(()=>$(`#version-restore-${f.instance.versionId}`));
 assert.match($('#codex-panel').children[1].textContent,/其他底板/);
 assert.equal($(`#version-restore-${f.instance.versionId}`).disabled,true);
 assert.equal($(`#adopt-${f.candidate.id}`),null);

 await select(f);
 const delayed=page.delayNextResponse({path,method:'GET'}),reading=page.poll();await delayed.arrived;
 await $('#page-list').children.find(n=>n.dataset.pageId===f.project.pages[1].id).onclick();await page.idle();await page.click('#generation-button');delayed.release();await reading;await page.idle();
 assert.equal(!!$(`#adopt-${f.candidate.id}`),false);assert.equal(f.envelopes.length,0);
});

test('普通文字修改沿原聊天认证形成独立候选，在同一对象区采用并保持图片及布局',async t=>{
 const f=await fixture(t),{page}=f,{$}=page,text=f.project.pages[0].instances.find(i=>i.type==='text');await select(f,text.id);await page.click('#generation-button');
 $('#codex-instruction').value='把领取 100改成领取 200';$('#codex-instruction').oninput();await submit(page);assert.equal(f.envelopes.length,1);
 const e=f.envelopes[0],response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控文字修改返回',source:{host:'controlled',interface:'text boundary',responseId:e.requestId},result:{projectId:e.context.projectId,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'领取 200'}}]}})});
 assert.equal(response.status,200);const result=await response.json();await page.poll();assert.equal(f.service.current(f.project.id).pages[0].instances[2].content,'领取 100');
 await page.click(`#adopt-${result.application.candidateId}`);assert.equal(f.service.current(f.project.id).pages[0].instances[2].content,'领取 200');
 assert.deepEqual(f.service.current(f.project.id).pages[0].instances.slice(0,2),f.project.pages[0].instances.slice(0,2));
 assert.equal(f.service.current(f.project.id).componentGeneration?.revisionApprovals?.length??0,0);
});

test('恢复目标冲突后重新比较当前版本可明确恢复，原冲突不形成恢复记录',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await select(f);await page.click('#generation-button');
 const stale=$(`#version-restore-${f.versionId}`),form=$('#properties-form');form.elements.x.value='64';form.onsubmit({target:form,preventDefault(){}});await page.idle();
 await stale.onclick();await page.idle();assert.match($('#codex-status').textContent,/恢复失败.*目标已变化/);assert.equal(f.service.current(f.project.id).instanceEditing.operations.length,0);
 await page.poll();await page.click(`#version-preview-${f.versionId}`);await page.click(`#version-restore-${f.versionId}`);
 assert.match($('#codex-status').textContent,/已恢复并保存/);assert.equal(f.service.current(f.project.id).pages[0].instances[0].x,64);assert.equal(f.service.current(f.project.id).pages[0].instances[0].versionId,f.versionId);assert.equal(f.envelopes.length,0);
});
