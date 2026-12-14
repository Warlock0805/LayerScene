import {startTestServer} from '../../test-support/test-server.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage({layers=true,...options}){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 if(layers)await enterLayers(page);
 return page;
}

async function enterLayers(page){
 await page.click('#canvas-edit-toggle');
 assert.equal(page.$('#project-layer-editor').open,true);
}

async function openTool(page,selector){
 const menu=page.$('#project-more');
 menu.open=true;
 await page.click(selector);
 assert.equal(menu.open,false);
 assert.equal(page.$('#workflow-panel').hidden,false);
}

async function fixture(t,{multiplePages=false,codex={},layers=true}={}){
  const root=await mkdtemp(join(tmpdir(),'ls-workbench-'));const service=new ProjectService(root);
  let project=await service.create({name:'奖励界面',width:720,height:1280});
  project=await service.addText(project.id,{content:'领取奖励'});
  if(multiplePages)project=await service.createPage(project.id,{operationId:randomUUID(),name:'奖励详情',width:1280,height:720});
  await service.save(project.id);
  const requests=[];const {server}=await startTestServer(()=>createEditorServer({root,service,codex}));server.on('request',req=>requests.push({method:req.method,path:req.url}));
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
  const origin=`http://127.0.0.1:${server.address().port}`,page=await openEditorPage({origin,projectId:project.id,layers});
  return {service,project,page,origin,requests};
}

test('打开和键盘关闭创作面板保留常驻画布、对象、视图、属性草稿和焦点',async t=>{
  const {page}=await fixture(t),{$}=page;
  await page.click('.instance');const node=$('.instance');
  $('#text-form').elements.content.value='尚未提交的奖励';$('#viewport').scrollTop=75;
  await openTool(page,'#visual-button');
  assert.equal($('#editor').hidden,false);
  const scale=$('#stage').style.transform;await page.click('#zoom-in');const zoomed=$('#stage').style.transform;assert.notEqual(zoomed,scale);$('#viewport').scrollTop=75;
  await page.poll();await page.poll();
  assert.ok($('.instance')===node,'保留原画布对象');
  assert.equal($('#text-form').elements.content.value,'尚未提交的奖励');
  await page.key('Escape');
  assert.equal($('#visual-drafts').hidden,true);
  assert.equal($('#viewport').scrollTop,75);
  assert.equal($('#stage').style.transform,zoomed);
  assert.ok(page.document.activeElement===$('#project-more-toggle'),'焦点回到更多菜单入口');
  assert.match($('.instance').className,/selected/);
});

function dragSidebar(page,movement,end='pointerup'){
 const handle=page.$('#right-sidebar-resize'),pointerId=1,clientX=400;
 handle.onpointerdown({pointerId,clientX,button:0,preventDefault(){}});
 handle.onpointermove({pointerId,clientX:clientX+movement});
 handle['on'+end]({pointerId});
}

test('侧栏左边沿调整宽度，关闭重开保留原画布及输入',async t=>{
  const {page}=await fixture(t),{$}=page;
  await page.click('.instance');const node=$('.instance');
  $('#text-form').elements.content.value='保留的文案';$('#viewport').scrollTop=90;
  await openTool(page,'#reference-button');$('#planning-instruction').value='检查奖励底板';$('#planning-instruction').oninput();
  const handle=$('#right-sidebar-resize');assert.equal(handle.getAttribute('aria-valuenow'),'360');
  dragSidebar(page,40);assert.equal(handle.getAttribute('aria-valuenow'),'320');
  await page.key('Escape');
  assert.ok(page.document.activeElement===$('#project-more-toggle'),'焦点回到更多菜单入口');
  await openTool(page,'#reference-button');assert.equal(handle.getAttribute('aria-valuenow'),'320');
  assert.equal($('#planning-instruction').value,'检查奖励底板');
  assert.equal($('#text-form').elements.content.value,'保留的文案');assert.ok($('.instance')===node,'保留原画布对象');assert.equal($('#viewport').scrollTop,90);
});

test('图层属性和各创作面板共用同一立即保存的宽度，调整过程独立于工程',async t=>{
  const {service,project,origin}=await fixture(t),storage=new Map(),file=join(service.directory(project.id),'project.json'),before=await readFile(file);
  let browser=await openEditorPage({origin,projectId:project.id,storage});
  const width=p=>p.$('#editor').style.getPropertyValue('--right-sidebar-width');
  const mode=async value=>{browser.$('#visual-creation-mode').value=value;await browser.$('#visual-creation-mode').onchange();await browser.idle();};
  assert.equal(width(browser),'360px');
  dragSidebar(browser,40);assert.equal(width(browser),'320px');
  assert.equal(storage.get('layerscene-right-sidebar-width'),'320');
  await openTool(browser,'#visual-button');await mode('scene-redesign');assert.equal(width(browser),'320px');
  await openTool(browser,'#reference-button');dragSidebar(browser,-50);assert.equal(width(browser),'370px');
  assert.equal(storage.get('layerscene-right-sidebar-width'),'370');
  dragSidebar(browser,50,'pointercancel');assert.equal(width(browser),'370px');
  await openTool(browser,'#visual-button');assert.equal(width(browser),'370px');
  await browser.key('Escape');assert.equal(width(browser),'370px');
  browser.dispose();browser=await openEditorPage({origin,projectId:project.id,storage});
  assert.equal(width(browser),'370px');
  await openTool(browser,'#visual-button');await mode('scene-appearance');assert.equal(width(browser),'370px');
  browser.dispose();
  assert.deepEqual(await readFile(file),before);
});

test('切换已有页面后文字、移动和图层操作只作用当前页，保存重开保持页面及素材版本',async t=>{
  const {page,service,project,origin}=await fixture(t,{multiplePages:true}),{$}=page;
  await $('#page-list').children[1].onclick();await page.click('#add-text');
  let state=service.current(project.id);assert.equal(state.pages[0].instances.length,1);assert.equal(state.pages[1].instances.length,1);
  const content=$('#text-form');content.elements.content.value='详细奖励';await content.onsubmit({preventDefault(){},target:content});await page.idle();
  const layout=$('#properties-form');layout.elements.x.value='140';await layout.onsubmit({preventDefault(){},target:layout});await page.idle();
  const lock=$('.layer-tools').children[3];await lock.onclick();await page.idle();
  state=service.current(project.id);assert.equal(state.pages[1].instances[0].content,'详细奖励');assert.equal(state.pages[1].instances[0].x,140);assert.equal(state.pages[1].instances[0].locked,true);
  assert.equal(state.pages[0].instances[0].content,'领取奖励');
  await page.click('#save-button');
  const reopened=await service.open(project.id);assert.equal(reopened.pages[1].instances[0].content,'详细奖励');
  await $('#page-list').children[0].onclick();await page.click('.instance');await $('#page-list').children[1].onclick();await $('#page-list').children[0].onclick();
  assert.match($('.instance').className,/selected/);
});

test('当前页视觉需求保留自己的目标尺寸，页面切换后面板关闭且各页草稿分别恢复',async t=>{
  const {page,service,project}=await fixture(t,{multiplePages:true,layers:false}),{$}=page;
  await openTool(page,'#visual-button');$('#visual-functions').value='首页奖励';$('#visual-functions').oninput();await page.key('Escape');
  await $('#page-list').children[1].onclick();await openTool(page,'#visual-button');
  assert.equal(Number($('#visual-width').value),1280);
  $('#visual-functions').value='详情页面';$('#visual-requirements').value='木质暖色';await page.click('#visual-save-input');
  assert.equal(service.current(project.id).visualDrafts.input.pageId,project.pages[1].id);
  assert.equal(service.current(project.id).pages[0].width,720);
  await $('#page-list').children[0].onclick();assert.equal($('#workflow-panel').hidden,true);
  await openTool(page,'#visual-button');assert.equal($('#visual-functions').value,'首页奖励');assert.equal(Number($('#visual-width').value),720);
});

test('较新修订保留属性草稿，拖动期间轮询不重建对象，核对冲突重新应用后沿用同一撤销历史',async t=>{
  const {page,service,project}=await fixture(t),{$}=page,id=project.pages[0].instances[0].id;
  await page.click('.instance');
  const form=$('#text-form');form.elements.content.value='草稿内容';form.oninput({target:form.elements.content});
  await service.addText(project.id,{content:'后台新增文字'});
  await openTool(page,'#reference-button');await page.poll();
  assert.equal(form.elements.content.value,'草稿内容');
  const node=$(`.instance[data-id="${id}"]`);
  node.onpointerdown({button:0,clientX:0,clientY:0,pointerId:1,preventDefault(){}});
  node.onpointermove({clientX:20,clientY:30});
  const layout=$('#properties-form'),draggedX=Number(layout.elements.x.value);
  assert.notEqual(draggedX,24);
  await service.addText(project.id,{content:'拖动期间后台新增'});
  await page.poll();await page.poll();assert.ok($(`.instance[data-id="${id}"]`)===node,'保留选中的画布对象');
  node.onpointerup();await page.idle();
  assert.equal($('#project-conflict').open,true);
  assert.equal(service.current(project.id).pages[0].instances[0].x,24);
  await page.click('#project-conflict-review');
  assert.equal($('#project-conflict').open,false);
  assert.equal(Number(layout.elements.x.value),draggedX);
  assert.equal(form.elements.content.value,'草稿内容');
  await page.key('Escape');
  await layout.onsubmit({target:layout,preventDefault(){}});await page.idle();
  assert.equal(service.current(project.id).pages[0].instances[0].x,draggedX);
  assert.equal(service.current(project.id).pages[0].instances.length,3);
  const undo=$('#history-actions').querySelectorAll('button')[0];await undo.onclick();await page.idle();
  assert.equal(service.current(project.id).pages[0].instances[0].x,24);
  assert.equal(service.current(project.id).pages[0].instances[2].content,'拖动期间后台新增');
  assert.equal(form.elements.content.value,'草稿内容');
});

test('双击普通文字就地提交、取消与锁定保护，撤销恢复和保存重开一致',async t=>{
  const {page,service,project}=await fixture(t),{$}=page;
  const edit=()=>$('.instance').ondblclick({stopPropagation(){}});
  edit();$('#inline-text-content').value='今日奖励';
  await page.click('#inline-text-apply');
  assert.equal(service.current(project.id).pages[0].instances[0].content,'今日奖励');
  await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();
  assert.equal(service.current(project.id).pages[0].instances[0].content,'领取奖励');
  await $('#history-actions').querySelectorAll('button')[1].onclick();await page.idle();
  edit();$('#inline-text-content').value='取消内容';$('#inline-text-content').onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});await page.idle();
  assert.equal(service.current(project.id).pages[0].instances[0].content,'今日奖励');
  await $('.layer-tools').children[3].onclick();await page.idle();edit();
  assert.ok($('#inline-text-content')===null,'锁定文字不进入就地编辑');
  await page.click('#save-button');assert.equal((await service.open(project.id)).pages[0].instances[0].content,'今日奖励');
});

test('组件库展示可读取的真实版本原图，空库反馈准确',async t=>{
  const {page,service,project,origin}=await fixture(t),{$}=page;
  await openTool(page,'#assets-button');
  assert.equal($('#assets-management').hidden,false);
  assert.match($('#component-library').textContent,/还没有图片组件/);
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
  await service.importPng(project.id,{name:'奖励底板',bytes:png});
  await page.poll();
  const card=$('.library-version'),image=card.querySelector('img');
  assert.equal(image.alt,'奖励底板');assert.match(card.querySelector('span').textContent,/版本 1 · 160 × 96/);
  const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const asset=await fetch(new URL(image.src,origin),{headers:{'X-LayerScene-Token':token}});
  assert.deepEqual(Buffer.from(await asset.arrayBuffer()),png);
});

test('制作失败已到批准上限时明确停止，未知等待保留原请求且不能重复制作',async t=>{
  const {page,service,project}=await fixture(t),{$}=page;
  const p=service.current(project.id);
  p.referencePlanning={references:[],requests:[],versions:[],draft:{digest:'approved',basis:{pageId:p.pages[0].id},rows:[{id:'C01',name:'奖励底板',outputType:'透明PNG'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]},approvals:[{id:'approved',digest:'approved',actor:'user',purpose:'production',route:'transparent-first-v3',productionAuthorized:true,componentIds:['C01']}]};
  p.componentGeneration={tasks:[{requestId:'original',componentId:'C01',row:{name:'奖励底板'},approval:{id:'approved'},maxCalls:1,status:'rejected_content',events:[{application:{authority:{result:{next_action:'stop_at_approved_limit'}}}}]}]};p.revision++;
  await openTool(page,'#reference-button');await page.poll();await openTool(page,'#generation-button');
  assert.match($('#generation-history').children[0].textContent,/已停止|额度已用完/);
  assert.doesNotMatch($('#generation-history').children[0].textContent,/按原额度继续/);
  assert.equal(!!$('#generation-submit'),false);await page.poll();
  assert.equal(service.current(project.id).componentGeneration.tasks.length,1);
  p.componentGeneration.tasks[0].status='queued';p.componentGeneration.tasks[0].requestStatus='unknown';p.componentGeneration.tasks[0].events=[];
  const node=$('.instance');await openTool(page,'#reference-button');await page.poll();await openTool(page,'#generation-button');
  assert.match($('#generation-history').children[0].textContent,/尚未领取实际生图调用/);
  assert.ok($('.instance')===node,'保留原画布对象');
  await page.poll();assert.equal(service.current(project.id).componentGeneration.tasks.length,1);
});

test('切换工程后迟到面板读取不覆盖新工程、当前选择和输入',async t=>{
  const {page,service,project}=await fixture(t,{layers:false}),{$}=page;
  const other=await service.create({name:'另一个工程',width:1280,height:720});await service.addText(other.id,{content:'新的页面'});await service.save(other.id);
  await openTool(page,'#visual-button');
  const delayed=page.delayNextProjectRead(),poll=page.poll();await delayed.arrived;
  await page.returnToProjects();
  const row=$('#projects').children.find(row=>row.children[0].textContent==='另一个工程');await row.children[1].onclick();await page.idle();await enterLayers(page);
  await page.click('.instance');$('#text-form').elements.content.value='新工程草稿';$('#text-form').oninput({target:$('#text-form').elements.content});
  delayed.release();await poll;
  assert.equal($('#project-title').textContent,'另一个工程');assert.equal($('#text-form').elements.content.value,'新工程草稿');assert.match($('.instance').className,/selected/);
  assert.equal(service.current(project.id).pages[0].instances[0].content,'领取奖励');
});

test('选中对象真实脚本与HTTP回写先候选，原位置预览可比较返回，采用与撤销恢复共用画布历史',async t=>{
 const envelopes=[],f=await fixture(t,{codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(value){envelopes.push(value);return {};}}}}),{page,service,project}=f,{$}=page;
 await page.click('.instance');await openTool(page,'#generation-button');$('#codex-instruction').value='把领取奖励改成立即领取，保留布局';
 await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();assert.equal(envelopes.length,1);
 const e=envelopes[0],c=e.context,result=Object.fromEntries(['projectId','pageId','instanceId','inputRevision','targetVersion'].map(k=>[k,c[k]]));result.commands=[{type:'updateText',changes:{content:'立即领取'}}];
 const response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控回复，等待比较采用',source:{host:'controlled',interface:'test',responseId:'response-1'},result})});
 const record=await response.json();assert.equal(record.application.status,'candidate');await page.poll();
 const candidateId=record.application.candidateId;assert.equal($('.text-fill').textContent,'领取奖励');
 await page.click(`#preview-${candidateId}`);assert.equal($('.text-fill').textContent,'立即领取');assert.equal(service.current(project.id).pages[0].instances[0].content,'领取奖励');assert.equal($('#text-form').elements.content.value,'领取奖励');
 await page.click('#candidate-current');assert.equal($('.text-fill').textContent,'领取奖励');assert.match($('#notice').textContent,/已返回当前显示/);
 await page.click(`#preview-${candidateId}`);
 await page.click(`#adopt-${candidateId}`);assert.equal($('.text-fill').textContent,'立即领取');assert.match($('#codex-status').textContent,/已采用/);assert.doesNotMatch($('#notice').textContent,/正在原位置比较|绑定保持/);
 const buttons=$('#history-actions').querySelectorAll('button');await buttons[0].onclick();await page.idle();assert.equal($('.text-fill').textContent,'领取奖励');
 await buttons[1].onclick();await page.idle();assert.equal($('.text-fill').textContent,'立即领取');
 await page.click('#save-button');const reopened=await service.open(project.id);assert.equal(reopened.pages[0].instances[0].content,'立即领取');assert.equal(reopened.instanceEditing.candidates.length,1);
});

test('选中图片可先审阅具体新增范围，受控明确确认后只提交冻结当前PNG的独立批准',async t=>{
 const envelopes=[],f=await fixture(t,{codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(value){envelopes.push(value);return {};}}}}),{page,service,project}=f,{$}=page;
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));await service.importPng(project.id,{name:'木牌',bytes});await service.save(project.id);
 // 保存重开使用实际工程入口，加载已有图片。
 const fresh=await openEditorPage({origin:f.origin,projectId:project.id});await fresh.click(`.instance[data-id="${service.current(project.id).pages[0].instances[1].id}"]`);
 await openTool(fresh,'#generation-button');
 fresh.$('#codex-mode').value='image';fresh.$('#codex-mode').onchange();fresh.$('#codex-instruction').value='木牌深色一版，保留轮廓';
 await fresh.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await fresh.idle();assert.equal(envelopes.length,0);assert.match(fresh.$('#revision-review').textContent,/木牌深色一版/);assert.match(fresh.$('#revision-review').textContent,/新增最多 1 次/);
 const before=service.current(project.id).pages[0].instances[1].versionId;
 await fresh.click('#revision-approve');assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.instance.versionId,before);assert.match(envelopes[0].context.row.description,/木牌深色一版/);
 assert.equal(service.current(project.id).pages[0].instances[1].versionId,before);assert.equal(service.current(project.id).componentGeneration.revisionApprovals.length,1);assert.match(fresh.$('#codex-status').textContent,/已提交/);
 const binding=await(await fetch(`${f.origin}/api/component-codex/binding`)).json();
 const response=await fetch(`${f.origin}/api/component-codex/requests/${envelopes[0].requestId}`,{headers:{'X-LayerScene-Session':binding.sessionToken}});assert.equal(response.status,200);
 const request=await response.json();assert.equal(request.status,'queued');assert.equal(request.requestId,envelopes[0].requestId);assert.equal(request.targetThreadId,envelopes[0].targetThreadId);assert.equal(request.context.approval.id,service.current(project.id).componentGeneration.revisionApprovals[0].id);
});


test('局部审阅后修改上限、停止条件或要求会阻止旧批准，重新审阅按新冻结值提交',async t=>{
 for(const changed of ['budget','stop','requirements']){
  const envelopes=[],f=await fixture(t,{codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(value){envelopes.push(value);return {};}}}}),{service,project}=f;
  const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));await service.importPng(project.id,{name:'木牌',bytes});await service.save(project.id);
  const page=await openEditorPage({origin:f.origin,projectId:project.id});await page.click(`.instance[data-id="${service.current(project.id).pages[0].instances[1].id}"]`);
  await openTool(page,'#generation-button');
  const {$}=page;$('#codex-mode').value='image';$('#codex-mode').onchange();$('#codex-instruction').value='木牌深色一版';$('#revision-budget').value='6';$('#revision-stop').value='合格即停止，最多六次';
  const review=async()=>{await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();};
  await review();assert.match($('#revision-review').textContent,/新增最多 6 次/);
  if(changed==='budget')$('#revision-budget').value='1';
  if(changed==='stop')$('#revision-stop').value='仅执行一次direct后停止';
  if(changed==='requirements')$('#codex-instruction').value='木牌暖色一版';
  await page.click('#revision-approve');assert.match($('#codex-status').textContent,/重新审阅/);assert.equal($('#revision-approve').hidden,true);
  assert.equal(f.requests.filter(r=>r.method==='POST'&&(/approve-revision$/.test(r.path)||r.path==='/api/component-codex/requests')).length,0);assert.equal(envelopes.length,0);assert.equal(service.current(project.id).componentGeneration.revisionApprovals?.length??0,0);
  await review();assert.equal($('#revision-approve').hidden,false);await page.click('#revision-approve');assert.equal(envelopes.length,1);
  assert.equal(envelopes[0].context.maxCalls,Number($('#revision-budget').value));assert.equal(envelopes[0].context.stopCondition,$('#revision-stop').value.trim());assert.equal(envelopes[0].text,$('#codex-instruction').value.trim());
  assert.equal(service.current(project.id).componentGeneration.revisionApprovals.length,1);
 }
});


test('图片版本比较返回时顶部提示与画布一致，初始选择不产生返回提示',async t=>{
 const f=await fixture(t),{service,project}=f,bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));await service.importPng(project.id,{name:'木牌',bytes});await service.save(project.id);
 const page=await openEditorPage({origin:f.origin,projectId:project.id}),{$}=page,instance=service.current(project.id).pages[0].instances[1],node=`.instance[data-id="${instance.id}"]`,initialNotice=$('#notice').textContent;
 await page.click(node);assert.equal($('#notice').textContent,initialNotice);assert.doesNotMatch($('#notice').textContent,/已返回/);
 await page.click('#layer-material-versions');assert.equal($('#component-generation').hidden,false);
 await page.click(`#version-preview-${instance.versionId}`);assert.match($(node).className,/candidate-preview/);assert.match($('#notice').textContent,/正在原位置比较/);
 await page.click('#candidate-current');assert.doesNotMatch($(node).className,/candidate-preview/);assert.match($('#notice').textContent,/已返回当前显示/);assert.doesNotMatch($('#notice').textContent,/正在原位置比较/);assert.equal(service.current(project.id).pages[0].instances[1].versionId,instance.versionId);
});
test('保存期间的较早轮询先显示未保存，同修订号的保存完成通知恢复准确标记并保留草稿与拖动',async t=>{
 const {page,service,project,origin}=await fixture(t),{$}=page,id=project.pages[0].instances[0].id;
 await page.click('.instance');const form=$('#text-form');form.elements.content.value='保留未提交草稿';form.oninput({target:form.elements.content});
 // 先让画布进入空闲轮询周期，单独延迟下一次组件分析读取，避免同轮再读取一次保存后的工程。
 await page.poll();await openTool(page,'#reference-button');await service.transform(project.id,id,{x:36});
 const delayed=page.delayNextProjectRead(),poll=page.advanceTimers(1500);await delayed.arrived;
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],response=await fetch(`${origin}/api/projects/${project.id}/save`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:'{}'});assert.equal(response.status,200);
 const saved=await response.json();delayed.release();await poll;assert.equal($('#save-state').textContent,'有未保存的修改');
 const node=$(`.instance[data-id="${id}"]`);node.onpointerdown({button:0,clientX:0,clientY:0,pointerId:1,preventDefault(){}});node.onpointermove({clientX:20,clientY:30});const draggedX=$('#properties-form').elements.x.value;
 await page.poll();assert.equal(service.current(project.id).revision,saved.revision);assert.equal($('#save-state').textContent,'已保存');assert.ok($(`.instance[data-id="${id}"]`)===node,'保留选中的画布对象');assert.equal($('#properties-form').elements.x.value,draggedX);assert.equal(form.elements.content.value,'保留未提交草稿');
 node.onpointercancel();await page.idle();
});
test('同修订号保存通知保留就地编辑内容、焦点和画布对象',async t=>{
 const {page,service,project}=await fixture(t),{$}=page,id=project.pages[0].instances[0].id;
 await openTool(page,'#reference-button');await service.transform(project.id,id,{x:40});await page.poll();assert.equal($('#save-state').textContent,'有未保存的修改');
 const node=$(`.instance[data-id="${id}"]`);node.ondblclick({stopPropagation(){}});const input=$('#inline-text-content');input.value='仍在就地编辑的草稿';input.focus();
 await service.save(project.id);await page.poll();assert.equal($('#save-state').textContent,'已保存');assert.ok($('#inline-text-content')===input,'保留就地编辑框');assert.equal(input.value,'仍在就地编辑的草稿');assert.ok(page.document.activeElement===input,'焦点留在就地编辑框');assert.ok($(`.instance[data-id="${id}"]`)===node,'保留选中的画布对象');assert.equal(service.current(project.id).pages[0].instances[0].content,'领取奖励');
 input.onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});await page.idle();
});

test('候选采用通知缺少保存状态时保留现有标记，明确布尔轮询后更新',async t=>{
 const {page,service,project}=await fixture(t),{$}=page,target=project.pages[0].instances[0];
 const candidate=await service.stageCandidate(project.id,{requestId:'saved-state-candidate',pageId:project.pages[0].id,instanceId:target.id,targetSnapshot:target,targetVersion:service.targetVersion(project.id,target),command:{type:'updateText',changes:{content:'候选采用的文案'}}});
 await page.click('#add-text');await page.click(`.instance[data-id="${target.id}"]`);
 await openTool(page,'#generation-button');assert.equal($('#save-state').textContent,'有未保存的修改');
 await page.click(`#adopt-${candidate.id}`);assert.equal(service.current(project.id).pages[0].instances[0].content,'候选采用的文案');assert.equal($('#save-state').textContent,'有未保存的修改');
 await page.poll();assert.equal($('#save-state').textContent,'已保存');
});

test('工程分层切换界面前可保留草稿、继续应用或保存后切换，标题及反馈标明原目标',async t=>{
 const {page,project,service}=await fixture(t,{multiplePages:true}),{$}=page;
 const [first,second]=project.pages;
 await page.click('.instance');
 const form=$('#text-form'),input=form.elements.content;
 input.value='保留的文字';form.oninput({target:input});
 const go=async target=>{await $('#page-list').children.find(row=>row.dataset.pageId===target.id).onclick();await page.idle();};
 const prompt=$('#project-layer-close-confirm');
 await go(second);
 assert.equal(prompt.open,true);
 assert.match($('#project-layer-close-message').textContent,/草稿/);
 assert.equal($('#project-layer-close-save').hidden,true);
 await page.click('#project-layer-close-return');
 assert.ok($('#project-layer-editor-title').textContent.includes(second.name));
 await go(first);
 assert.equal(input.value,'保留的文字');
 await form.onsubmit({target:form,preventDefault(){}});await page.idle();
 await go(second);
 assert.equal(prompt.open,true);
 await page.click('#project-layer-close-keep');
 assert.ok($('#project-layer-editor-title').textContent.includes(first.name));
 assert.equal(input.value,'保留的文字');
 await go(second);
 await page.click('#project-layer-close-save');
 assert.ok($('#project-layer-editor-title').textContent.includes(second.name));
 assert.ok($('#notice').textContent.includes(first.name));
 assert.equal($('#project-layer-editor').open,true);
 const saved=await service.open(project.id);
 assert.equal(saved.pages[0].instances[0].content,'保留的文字');
 assert.deepEqual(saved.pages[1].instances,[]);
});
