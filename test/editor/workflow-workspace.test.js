import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-workflow-workspace-')),service=new ProjectService(root);
 const project=await service.create({name:'创作工作区',width:720,height:1280});
 const envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{transport:{async submit(envelope){envelopes.push(envelope);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const page=await openEditorPage({origin,projectId:project.id});
 return {page,project,service,origin,envelopes};
}

test('创建工程和页面进入同一六功能工作台，各功能可查看并返回且不提交业务请求',async t=>{
 const {page,service,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const labels=['界面创作','组件分析','组件制作','风格管理','素材管理','任务中心'];
 assert.deepEqual(Array.from($('#workflow-navigation').querySelectorAll('button'),n=>n.getAttribute('aria-label')),labels);
 assert.equal($('#home-start-text'),null);assert.equal($('#new-start-analysis'),null);
 await page.click('#home-button');const form=$('#create-form');form.elements.name.value='统一工作台工程';
 await form.onsubmit({preventDefault(){},target:form});await page.idle();
 assert.equal($('#editor').hidden,false);assert.equal($('#workflow-panel').hidden,true);
 await page.click('#new-page-button');const create=$('#page-create-form');create.elements.name.value='奖励页';
 await create.onsubmit({preventDefault(){},target:create});await page.idle();
 const id=(await service.list()).find(p=>p.name==='统一工作台工程').id,before=await readFile(join(service.directory(id),'project.json'),'utf8');
 for(const entry of ['visual-button','reference-button','generation-button','style-button','assets-button','task-recovery-button']){
  await page.click('#'+entry);assert.equal($('#workflow-panel').hidden,false,entry);
  assert.equal($('#'+entry).getAttribute('aria-expanded'),'true');
  assert.match($('#workspace-context').textContent,/统一工作台工程.*奖励页/);
  await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement,$('#'+entry));
 }
 assert.equal(await readFile(join(service.directory(id),'project.json'),'utf8'),before);assert.equal(envelopes.length,0);
 assert.equal(service.current(id).componentGeneration.tasks.length,0);assert.equal(service.current(id).continuousCreation.analyses.length,0);
});

test('从工程列表切换再返回保留每页选择、画布视图和创作草稿，保存重开仍归原工程',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#add-text');await page.click('#zoom-in');$('#viewport').scrollTop=124;$('#viewport').scrollLeft=31;
 const scale=$('#stage').style.transform,content=$('#text-form').elements.content;
 content.value='原工程未提交文案';$('#text-form').oninput({target:content});
 await page.click('#visual-button');$('#visual-functions').value='原工程创作草稿';$('#visual-functions').oninput();
 await page.click('#save-button');await page.click('#home-button');
 const form=$('#create-form');form.elements.name.value='独立工程';await form.onsubmit({preventDefault(){},target:form});await page.idle();
 await page.click('#visual-button');assert.notEqual($('#visual-functions').value,'原工程创作草稿');
 $('#visual-functions').value='独立工程草稿';$('#visual-functions').oninput();await page.click('#home-button');
 const row=Array.from($('#projects').children).find(row=>row.children[0].textContent===project.name);
 await row.querySelector('button').onclick();await page.idle();
 assert.equal($('#stage').style.transform,scale);assert.equal($('#viewport').scrollTop,124);assert.equal($('#viewport').scrollLeft,31);
 assert.match($('.instance').className,/selected/);assert.equal($('#text-form').elements.content.value,'原工程未提交文案');
 await page.click('#visual-button');assert.equal($('#visual-functions').value,'原工程创作草稿');
 await page.click('#visual-back');await page.click('#save-button');
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 assert.equal(reopened.$('.text-fill').textContent,'文字');assert.equal(envelopes.length,0);
 assert.equal((await service.open(project.id)).pages[0].instances.length,1);
});

test('工作台导航模块由真实服务提供，主导航键盘移动焦点保持当前业务状态',async t=>{
 const {page,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const script=await fetch(origin+'/workspace-navigation.js');assert.equal(script.status,200);assert.match(script.headers.get('content-type'),/javascript/);
 await page.click('#visual-button');$('#visual-functions').value='键盘导航保留草稿';$('#visual-functions').oninput();
 $('#reference-button').focus();$('#workflow-navigation').onkeydown({key:'ArrowDown',preventDefault(){}});
 assert.equal(page.document.activeElement,$('#generation-button'));assert.equal($('#visual-drafts').hidden,false);
 $('#workflow-navigation').onkeydown({key:'End',preventDefault(){}});assert.equal(page.document.activeElement,$('#task-recovery-button'));
 $('#workflow-navigation').onkeydown({key:'Home',preventDefault(){}});assert.equal(page.document.activeElement?.id,'visual-button');
 assert.equal($('#visual-functions').value,'键盘导航保留草稿');assert.equal(envelopes.length,0);
});

test('已有原图页面选择文字来源后，切换功能及重开仍恢复相同来源与输入',async t=>{
 const {page,project,origin,envelopes}=await fixture(t),{$}=page,storage=new Map();t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'已有原图.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 const browser=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>browser.dispose());
 await browser.click('#visual-button');await browser.click('#start-text');
 browser.$('#visual-functions').value='由文字描述另一视觉方向';browser.$('#visual-functions').oninput();
 await browser.click('#reference-button');await browser.click('#visual-button');
 assert.equal(browser.$('#start-text').getAttribute('aria-expanded'),'true');assert.equal(browser.$('#visual-functions').value,'由文字描述另一视觉方向');
 await browser.key('Escape');const reopened=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');assert.equal(reopened.$('#start-text').getAttribute('aria-expanded'),'true');assert.equal(envelopes.length,0);
});

test('同一创作入口承接文字及原图模式，缺少原图时保留设置与选图指引',async t=>{
 const {page,service,project}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');
 $('#visual-functions').value='奖励展示与领取按钮';$('#visual-functions').oninput();
 $('#visual-requirements').value='暖色木质';$('#visual-requirements').oninput();
 await page.click('#visual-save-input');
 assert.equal(service.current(project.id).visualDrafts.input.functions,'奖励展示与领取按钮');
 await page.click('#reference-button');assert.equal($('#reference-planning').hidden,false);
 assert.equal($('#page-source-tools').hidden,false);assert.match($('#workspace-context').textContent,/尚未选择原图/);
 await page.click('#visual-button');assert.equal($('#visual-functions').value,'奖励展示与领取按钮');
 await page.click('#visual-button');await page.click('#start-screenshot');assert.equal($('#visual-drafts').hidden,false);assert.equal($('#visual-source').hidden,true);
 assert.match($('#notice').textContent,/主工作区选择图片/);
 await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement?.id,'visual-button');
});

test('空白工程从截图上传后按原图和明确需求提交视觉稿，实际请求携带可核对的原图',async t=>{
 const {page,service,project,envelopes,origin}=await fixture(t),{$}=page;
 await page.click('#visual-button');await page.click('#start-screenshot');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'奖励截图.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();
 assert.equal($('#visual-source').hidden,true);assert.ok($('#page-source-preview'));
 $('#visual-requirements').value='保留功能内容，改为暖色木质';
 await page.click('#visual-save-input');await page.click('#visual-approve');await page.click('#visual-submit');
 assert.equal(envelopes.length,1);
 const e=envelopes[0],ref=service.current(project.id).referencePlanning.references[0];
 assert.match($('#page-list').children[0].textContent,/排队中/);
 assert.equal(e.context.structureReference.sha256,ref.sha256);
 assert.deepEqual(e.context.parameters.referenced_image_paths,[ref.path]);
 assert.match(e.context.parameters.prompt,/实际查看该原图/);
 const response=await fetch(origin+`/api/visual-codex/callback/${e.requestId}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',source:{host:'controlled',interface:'test queue',responseId:e.requestId},result:{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters}})});
 assert.equal(response.status,200);const value=await response.json();assert.equal(value.application.dispatchGranted,true);
});

test('首页创建工程与新建页面仅确定属性，随后从主导航创作当前页面',async t=>{
 const {page,service}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#home-button');const create=$('#create-form');create.elements.name.value='新建工程';
 await create.onsubmit({preventDefault(){},target:create});await page.idle();
 assert.equal($('#workflow-panel').hidden,true);assert.equal($('#page-source-tools').hidden,false);
 await page.click('#new-page-button');const form=$('#page-create-form');form.elements.name.value='商店界面';
 await form.onsubmit({preventDefault(){},target:form});await page.idle();
 assert.equal($('#workflow-panel').hidden,true);await page.click('#visual-button');
 $('#visual-functions').value='商店购买';$('#visual-requirements').value='暖色';await page.click('#visual-save-input');
 const id=(await service.list()).find(p=>p.name==='新建工程').id,p=service.current(id);
 assert.equal(p.pages.find(page=>page.id===p.visualDrafts?.input?.pageId)?.name,'商店界面');
});

test('主工作区选择一次原图，截图修改及默认组件分析沿用同一图片，保存重开保持预览',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#reference-button');
 assert.equal($('#workflow-panel').hidden,false);assert.equal($('#page-source-tools').hidden,false);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'当前原图.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();
 const reference=service.current(project.id).referencePlanning.references[0];
 assert.equal(reference.source.pageId,project.pages[0].id);assert.ok($('#page-source-preview').src.endsWith('/references/'+reference.id));
 assert.equal($('#analysis-source-options').hidden,true);assert.notEqual($('#analysis-extra-options').open,true);
 assert.equal($('#planning-instruction').value,'');assert.equal(envelopes.length,0);
 await page.click('#continuous-adopt');
 assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.visualBasis.referenceId,reference.id);
 assert.match(envelopes[0].context.instructions,/识别图片组件与独立普通文字/);
 await page.click('#visual-button');await page.click('#start-screenshot');
 assert.equal($('#visual-source').hidden,true);assert.equal($('#visual-source-reference').value,reference.id);
 $('#visual-requirements').value='改为暖木风格';await page.click('#visual-save-input');
 assert.equal(service.current(project.id).visualDrafts.pageInputs[project.pages[0].id].structureReferenceId,reference.id);
 assert.equal(service.current(project.id).referencePlanning.references.length,1);assert.equal(envelopes.length,1);
 await page.key('Escape');assert.ok($('#page-source-preview'));assert.equal(service.current(project.id).pages[0].instances.length,0);
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 assert.ok(reopened.$('#page-source-preview').src.endsWith('/references/'+reference.id));assert.equal(reopened.$('#empty-stage'),null);
});

test('已有单张画布图片可直接作为修改原图，读取期间保护当前页，随后切换不串图',async t=>{
 const {page:initial,service,project,origin,envelopes}=await fixture(t);initial.dispose();
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await service.importPng(project.id,{name:'已导入截图',bytes:png,pageId:project.pages[0].id});
 await service.createPage(project.id,{operationId:'another-page',name:'另一页',width:720,height:1280});
 const page=await openEditorPage({origin,projectId:project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');await page.click('#start-screenshot');
 const current=service.current(project.id),ref=current.referencePlanning.references.at(-1);
 assert.equal(ref.source.versionId,imported.versions.at(-1).id);assert.equal($('#visual-source-reference').value,ref.id);assert.equal($('#visual-source').hidden,true);
 assert.equal(ref.sha256,createHash('sha256').update(png).digest('hex'));
 const delayed=page.delayNextFileRead();$('#page-source-file').files=[{name:'稍后读取.png',size:png.length,png:png.toString('base64')}];const reading=$('#page-source-file').onchange();await delayed.arrived;
 await $('#page-list').children[1].onclick();assert.equal($('#page-list').children[0].getAttribute('aria-current'),'true');delayed.release();await reading;await page.idle();
 assert.equal(service.current(project.id).referencePlanning.references.length,2);
 await $('#page-list').children[1].onclick();await page.idle();assert.equal($('#page-source-preview'),null);assert.equal(envelopes.length,0);
});

test('主工作区原图保存失败保留选图入口，不发布预览或启动分析',async t=>{
 const {page,service,project,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#reference-button');const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),save=service.save;
 service.save=async()=>{throw new Error('受控原图保存失败');};
 try{$('#page-source-file').files=[{name:'需重试.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();}
 finally{service.save=save;}
 assert.match($('#notice').textContent,/保存|目录权限/);assert.equal($('#page-source-preview'),null);assert.equal($('#workflow-panel').hidden,false);
 assert.equal(service.current(project.id).referencePlanning?.references.length??0,0);assert.equal(envelopes.length,0);assert.equal($('#page-source-choose').disabled,false);
});

test('文字创作逐步审阅范围与预算，明确点击形成确认记录；保存失败保留草稿并阻止后续',async t=>{
 const {page,project,service}=await fixture(t),{$}=page;
 await page.click('#visual-button');
 assert.equal($('#visual-input-step').hidden,false);assert.equal($('#visual-approval-step').hidden,true);
 $('#visual-functions').value='领取奖励';$('#visual-requirements').value='';
 await page.click('#visual-save-input');
 assert.match($('#visual-status').textContent,/视觉要求/);
 assert.equal($('#visual-functions').value,'领取奖励');
 assert.equal($('#visual-approval-step').hidden,true);
 assert.equal(service.current(project.id).visualDrafts,undefined);
 $('#visual-requirements').value='暖色木质';await page.click('#visual-save-input');
 assert.equal($('#visual-input-step').hidden,true);assert.equal($('#visual-approval-step').hidden,false);
 assert.equal($('#visual-actor'),null);assert.equal($('#visual-evidence'),null);
 $('#visual-budget').value='2';await page.click('#visual-approve');
 const approval=service.current(project.id).visualDrafts.approvals.at(-1);
 assert.equal(approval.maxCalls,2);assert.equal(approval.actor,'user');
 assert.equal(approval.authorizationSource,'local-editor-explicit-confirmation');
 assert.match(approval.authorizationEvidence,/明确点击/);
 assert.equal($('#visual-execution-step').hidden,false);
 await page.click('#visual-step-input');assert.equal($('#visual-functions').value,'领取奖励');
});

test('切换制作面板后恢复当前步骤、编辑焦点与未提交修改，进度轮询保持原输入节点',async t=>{
 const {page}=await fixture(t),{$}=page;
 await page.click('#visual-button');$('#visual-functions').value='领取奖励';$('#visual-requirements').value='木质';
 await page.click('#visual-save-input');
 $('#visual-stop').value='保留的停止条件草稿';$('#visual-stop').oninput();$('#visual-stop').focus();
 await page.click('#reference-button');await page.click('#visual-button');
 assert.equal($('#visual-approval-step').hidden,false);
 assert.equal(page.document.activeElement?.id,'visual-stop');
 assert.equal($('#visual-stop').value,'保留的停止条件草稿');
 const node=$('#visual-stop');await page.poll();assert.equal($('#visual-stop'),node);assert.equal(page.document.activeElement?.id,'visual-stop');
 await page.click('#visual-step-input');$('#visual-functions').focus();
 await page.click('#reference-button');await page.click('#visual-button');
 assert.equal($('#visual-input-step').hidden,false);assert.equal(page.document.activeElement?.id,'visual-functions');
});
