import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,rename,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {labeledPng} from '../../test-support/labeled-png.js';
import {openEditorPage} from '../../test-support/editor-page.js';
async function setup(t,options={},codexOptions={}){
 const base=await mkdtemp(join(tmpdir(),'ls-onboarding-')),root=join(base,'projects'),opened=[],envelopes=[];
 t.after(()=>rm(base,{recursive:true,force:true}));
 const service=new ProjectService(root),project=await service.create({name:'本地创作',width:512,height:512});
 const start=async(active=service)=>{
  const running=await startTestServer(()=>createEditorServer({root,service:active,codex:{routing:true,transport:{async submit(value){envelopes.push(value);return {receipt:'controlled'};}},...codexOptions},bindingOptions:{privateDirectory:join(base,'private'),openClient:async url=>{opened.push(url);return {status:'opened'};},...options}}));
  t.after(()=>new Promise(resolve=>{running.server.closeAllConnections();running.server.close(resolve);}));
  const html=await(await fetch(running.origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body)=>{const response=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,...await response.json()};};
  return {...running,call};
 };
 return {base,root,service,project,opened,envelopes,start,path:`/api/projects/${project.id}/onboarding`};
}
test('稍后绑定按工程保存，重启后仍先本地编辑且不准备聊天',async t=>{
 const f=await setup(t),s=await f.start();
 const initial=await s.call(f.path);assert.equal(initial.status,200);assert.equal(initial.shouldPrompt,true);assert.equal(initial.bindingStatus,'unbound');
 const later=await s.call(f.path,{deferred:true});assert.equal(later.deferred,true);assert.equal(later.shouldPrompt,false);
 const fresh=new ProjectService(f.root);await fresh.open(f.project.id);const restarted=await f.start(fresh);
 const reopened=await restarted.call(f.path);assert.equal(reopened.deferred,true);assert.equal(reopened.shouldPrompt,false);assert.equal(f.opened.length,0);
});
test('稍后绑定并发重试与冷重开重试只保存一次选择',async t=>{
 const f=await setup(t),s=await f.start(),base=`/api/projects/${f.project.id}`;
 const {revision}=await s.call(base),choice={deferred:true};
 const [first,retry]=await Promise.all([s.call(f.path,choice),s.call(f.path,choice)]);
 assert.equal(first.status,200);
 assert.equal(retry.status,200);
 assert.equal(first.projectMetadata.revision,revision+1);
 assert.deepEqual(retry.projectMetadata,first.projectMetadata);
 const next=await f.start(new ProjectService(f.root));
 assert.equal((await next.call(base+'/open',{})).status,200);
 const coldRetry=await next.call(f.path,choice);
 assert.equal(coldRetry.status,200);
 assert.equal(coldRetry.shouldPrompt,false);
 assert.deepEqual(coldRetry.projectMetadata,first.projectMetadata);
 const saved=await next.call(base);
 assert.equal(saved.revision,revision+1);
 assert.deepEqual(saved.onboarding,first.projectMetadata.onboarding);
 assert.equal(f.opened.length,0);
 assert.equal(f.envelopes.length,0);
});
test('首次打开展示引导，稍后返回画布并跨重开记忆，主动入口复用绑定的两次点击',async t=>{
 const f=await setup(t),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden,'工程开始引导');
 assert.equal(f.opened.length,0);assert.equal(page.document.activeElement.id,'project-onboarding-later');
 await page.click('#project-onboarding-later');assert.equal(page.$('#project-onboarding').hidden,true);assert.equal(page.document.activeElement.id,'project-more-toggle');
 const reopened=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>reopened.dispose());
 assert.equal(reopened.$('#project-onboarding').hidden,true);
 await reopened.click('#conversation-button');await reopened.click('#conversation-bind-project');assert.equal(f.opened.length,0);
 await reopened.click('#conversation-bind-project');assert.equal(f.opened.length,1);
});

test('工程引导进入可用主聊天选择器时聚焦项目选择，返回保留输入且零业务',async t=>{
 const f=await setup(t,{}, {readProjectCatalog:async()=>({projects:[{projectId:'controlled-project',hostId:'local',projectKind:'local',label:'本工程项目',path:'E:\\LayerScene'}],selectionOnly:true})}),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='当前工程待编辑文字';
 await page.click('#project-onboarding-bind');
 assert.equal(page.$('#conversation-workbench').hidden,false);
 assert.equal(page.document.activeElement.id,'conversation-projects');
 assert.equal((await s.call(`/api/projects/${f.project.id}/conversations`)).codexProject,null);
 await page.click('#conversation-back');
 assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(page.$('#codex-instruction').value,'当前工程待编辑文字');assert.equal(f.opened.length,0);assert.equal(f.envelopes.length,0);
});
test('独立恢复副本重新引导，保留页面并隔离来源稍后选择与聊天',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path,{deferred:true});
 await f.service.selectCodexProject(f.project.id,{actor:'user',host:'controlled-host',projectId:'source-project',name:'来源项目'});
 await f.service.bindConversation(f.project.id,{role:'planning',actor:'user',operationId:'source-association',evidence:'受控原工程绑定',binding:{host:'controlled-host',projectId:'source-project',threadId:'source-thread',title:'来源规划'}});
 const archive=await f.service.backupProject(f.project.id),result=await s.call('/api/project-import',{archive});assert.equal(result.status,201);
 const copy=await s.call(`/api/projects/${result.project.id}/onboarding`);assert.equal(copy.shouldPrompt,true);assert.equal(copy.deferred,false);assert.equal(copy.bindingStatus,'unbound');
 assert.equal(result.project.pages[0].id,f.project.pages[0].id);assert.equal(result.project.conversationBindings.planning.current,null);
 const page=await openEditorPage({origin:s.origin,projectId:result.project.id});t.after(()=>page.dispose());assert.equal(page.$('#project-onboarding').hidden,false);assert.equal(f.opened.length,0);
 assert.equal((await s.call(f.path)).deferred,true);
});
test('稍后选择保存失败保留引导、输入及原状态，可在修复目录后重试',async t=>{
 const f=await setup(t),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='当前工程的编辑输入';
 const file=join(f.service.directory(f.project.id),'project.json'),backup=file+'.retained';await rename(file,backup);await mkdir(file);
 try{
  await page.click('#project-onboarding-later');assert.equal(page.$('#project-onboarding').hidden,false);assert.match(page.$('#project-onboarding-status').textContent,/稍后选择保存失败/);
  assert.equal((await s.call(f.path)).deferred,false);assert.equal(page.$('#codex-instruction').value,'当前工程的编辑输入');
 }finally{await rm(file,{recursive:true});await rename(backup,file);}
 await page.click('#project-onboarding-later');assert.equal(page.$('#project-onboarding').hidden,true);assert.equal((await s.call(f.path)).deferred,true);assert.equal(f.opened.length,0);
});
test('引导键盘焦点循环，Escape持久选择稍后并返回可用入口',async t=>{
 const f=await setup(t),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());
 await page.key('Tab');assert.equal(page.document.activeElement.id,'project-onboarding-retry');await page.key('Tab');assert.equal(page.document.activeElement.id,'project-onboarding-bind');
 await page.key('Escape');await page.waitFor(()=>page.$('#project-onboarding').hidden);assert.equal((await s.call(f.path)).deferred,true);assert.equal(page.$('#editor').hidden,false);assert.equal(f.opened.length,0);
});
test('网页新建工程直接进入素材选择，恢复备份后展示工程引导',async t=>{
 const f=await setup(t),s=await f.start(),page=await openEditorPage({origin:s.origin});t.after(()=>page.dispose());
 const form=page.$('#create-form');form.elements.name.value='新建引导';form.elements.width.value='320';form.elements.height.value='480';form.onsubmit({preventDefault(){},target:form});
 await page.waitFor(()=>page.$('#batch-import-folder-dialog')?.open,'新建工程的素材选择');assert.equal(page.$('#project-title').textContent,'新建引导');
 assert.equal(page.$('#batch-import-choose-folder').textContent,'选择文件夹');
 await page.click('#batch-import-back');await page.click('#home-button');await page.click('#backup-button');
 const archive=await f.service.backupProject(f.project.id),input=page.$('#project-archive-file');input.files=[{text:async()=>JSON.stringify(archive)}];await input.onchange();await page.idle();
 assert.equal(page.$('#project-onboarding').hidden,false);assert.match(page.$('#project-title').textContent,/恢复副本/);assert.equal(f.opened.length,0);
});
test('工程切换后的旧稍后保存响应不覆盖新工程提示与输入',async t=>{
 const f=await setup(t),other=await f.service.create({name:'另一工程',width:320,height:320});
 await f.service.addText(other.id,{content:'另一工程已有文字'});await f.service.save(other.id);
 const s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());
 const delayed=page.delayNextResponse({path:f.path}),saving=page.click('#project-onboarding-later');await delayed.arrived;
 try{
  await page.click('#project-title');
  const row=page.$('#projects').children.find(n=>n.querySelector('span')?.textContent===other.name);
  await row.querySelector('button').onclick();await page.idle();
  assert.equal(page.$('#project-onboarding').hidden,true);
  page.$('#project-more').open=true;await page.click('#conversation-button');
  page.$('#codex-instruction').value='另一工程的原输入';
  assert.equal(page.$('#conversation-workbench').hidden,false);
 }finally{delayed.release();await saving;}
 assert.equal(page.$('#project-title').textContent,other.name);
 assert.equal(page.$('#project-onboarding').hidden,true);
 assert.equal(page.$('#conversation-workbench').hidden,false);
 assert.equal(page.$('#codex-instruction').value,'另一工程的原输入');
 assert.equal((await s.call(`/api/projects/${other.id}/onboarding`)).deferred,false);assert.equal((await s.call(f.path)).deferred,true);assert.equal(f.opened.length,0);
});

test('已保存旧记录明确待核对，受控可信绑定重开后复用且不重复引导',async t=>{
 const f=await setup(t,{verifyIdentity:async({proof,challenge})=>{assert.equal(proof,'受控宿主证明');return {...challenge,host:'controlled-host',projectId:'controlled-project',projectName:'受控项目',threadId:'controlled-planning',threadTitle:'受控规划'};}}),s=await f.start();
 await s.call(`/api/projects/${f.project.id}/manual-binding/begin`,{confirmed:true});
 const state=await s.call(`/api/projects/${f.project.id}/manual-binding`),order=JSON.parse(await readFile(join(f.base,'private','.connection-orders',state.operation.id+'.json'),'utf8'));
 const returned=await fetch(s.origin+'/api/manual-binding/'+order.id+'/result',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:f.project.id,operationId:order.id,digest:order.digest,proof:'受控宿主证明'})});assert.equal(returned.status,200);
 const fresh=new ProjectService(f.root);await fresh.open(f.project.id);const next=await f.start(fresh),page=await openEditorPage({origin:next.origin,projectId:f.project.id});t.after(()=>page.dispose());
 assert.equal(page.$('#project-onboarding').hidden,true);assert.match(page.$('#project-onboarding-summary').textContent,/已保存核验绑定/);assert.equal(f.opened.length,1);
 const legacy=await f.service.create({name:'旧工程',width:320,height:320});
 await f.service.selectCodexProject(legacy.id,{actor:'user',host:'legacy-host',projectId:'legacy-project',name:'旧项目'});
 await f.service.bindConversation(legacy.id,{role:'planning',actor:'user',operationId:'legacy-association',evidence:'旧记录来源',binding:{host:'legacy-host',projectId:'legacy-project',threadId:'legacy-thread',title:'旧规划'}});
 const oldPage=await openEditorPage({origin:s.origin,projectId:legacy.id});t.after(()=>oldPage.dispose());assert.equal(oldPage.$('#project-onboarding').hidden,false);assert.match(oldPage.$('#project-onboarding-status').textContent,/真实身份及可用性待核对/);
 await oldPage.click('#project-onboarding-bind');assert.equal(oldPage.$('#project-onboarding').hidden,true);assert.equal(oldPage.$('#conversation-workbench').hidden,false);assert.equal(oldPage.document.activeElement.id,'conversation-bind-project');assert.equal(f.opened.length,1);
});
test('稍后绑定仍可本机导入88张图，规划与界面聊天按需保持未创建',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path,{deferred:true});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),base=`/api/projects/${f.project.id}`;
 const files=Array.from({length:88},(_,i)=>labeledPng(png,'image-'+i));
 const entries=files.map((bytes,i)=>({id:'image-'+i,name:`界面${i}.png`,relativePath:`界面${i}.png`,size:bytes.length}));
 const started=await s.call(base+'/image-import-batches',{operationId:'onboarding-88',sourceKind:'files',entries});assert.equal(started.status,200);
 for(const [i,bytes] of files.entries()){const result=await s.call(base+'/image-import-items',{batchId:started.batch.id,itemId:entries[i].id,base64:bytes.toString('base64')});assert.equal(result.status,200);}
 const p=await s.call(base);assert.equal(p.pages.length,89);assert.equal(p.conversationBindings.planning.current,null);assert.equal(p.conversationBindings.editing.current,null);assert.equal(p.conversationBindings.editing.creations.length,0);assert.equal(p.referencePlanning.approvals.length,0);assert.equal(f.opened.length,0);
});
test('旧工程稍后保存等待时，新工程仍可独立选择稍后',async t=>{
 const f=await setup(t),other=await f.service.create({name:'独立选择工程',width:320,height:320});
 const archive=await f.service.backupProject(other.id),s=await f.start();
 const page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());
 const delayed=page.delayNextResponse({path:f.path}),saving=page.click('#project-onboarding-later');await delayed.arrived;
 try{
  await page.click('#project-title');
  page.$('#project-more').open=true;await page.click('#backup-button');
  const file=page.$('#project-archive-file');file.files=[{text:async()=>JSON.stringify(archive)}];
  await file.onchange();
  await page.waitFor(()=>!page.$('#project-onboarding').hidden&&page.$('#project-title').textContent.includes('恢复副本'),'恢复的工程可独立打开引导');
  const {status,...rows}=await s.call('/api/projects');assert.equal(status,200);
  const restored=Object.values(rows).find(project=>project.name===page.$('#project-title').textContent);
  assert.ok(restored);
  await page.click('#project-onboarding-later');
  assert.equal(page.$('#project-onboarding').hidden,true);
  assert.equal((await s.call(`/api/projects/${restored.id}/onboarding`)).deferred,true);
 }finally{delayed.release();await saving;}
 assert.equal((await s.call(f.path)).deferred,true);
});

test('稍后选择后首次文字修改保留草稿，独立绑定后返回原输入且不派发业务',async t=>{
 const f=await setup(t,{verifyIdentity:async({proof,challenge})=>{assert.equal(proof,'受控回写');return {...challenge,host:'controlled-host',projectId:'controlled-project',projectName:'工程项目',threadId:'prepared-planning',threadTitle:'工程规划'};}});
 await f.service.addText(f.project.id,{content:'本地标题'});const s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#project-onboarding-later');await page.click('.instance');page.$('#codex-instruction').value='保留当前修改与批准范围';await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assert.equal(page.$('#conversation-workbench').hidden,false);assert.equal(f.opened.length,0);assert.equal(f.envelopes.length,0);
 const drafts=await s.call(`/api/projects/${f.project.id}/pending-drafts`),draft=drafts.drafts[0];assert.equal(draft.role,'editing');assert.equal(draft.operation.input.text,'保留当前修改与批准范围');assert.match(page.$('#pending-draft-summary-'+draft.id).textContent,/组件制作.*保留当前修改与批准范围/s);
 await page.click('#pending-draft-review-'+draft.id);assert.equal(page.$('#codex-instruction').value,'保留当前修改与批准范围');await page.click('#conversation-button');
 await page.click('#conversation-bind-project');assert.equal(f.opened.length,0);await page.click('#conversation-bind-project');assert.equal(f.opened.length,1);
 const binding=await s.call(`/api/projects/${f.project.id}/manual-binding`),order=JSON.parse(await readFile(join(f.base,'private','.connection-orders',binding.operation.id+'.json'),'utf8'));
 const returned=await fetch(s.origin+'/api/manual-binding/'+order.id+'/result',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:f.project.id,operationId:order.id,digest:order.digest,proof:'受控回写'})});assert.equal(returned.status,200);
 await page.click('#conversation-binding-check');await page.click('#conversation-back');assert.match(page.$('#project-onboarding-summary').textContent,/已保存核验绑定/);assert.equal(page.$('#codex-instruction').value,'保留当前修改与批准范围');await page.poll();assert.equal(f.envelopes.length,0);
});

test('稍后绑定后开始分析展示原任务摘要，返回后保留输入且准备确认前零派发',async t=>{
 const f=await setup(t),s=await f.start(),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await s.call(`/api/projects/${f.project.id}/references`,{pageId:f.project.pages[0].id,name:'原图.png',role:'structure',png:png.toString('base64')});
 const page=await openEditorPage({origin:s.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());
 await page.click('#project-onboarding-later');await page.click('#reference-button');page.$('#planning-instruction').value='保留奖励图标和普通文字';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');
 assert.equal(page.$('#conversation-workbench').hidden,false,JSON.stringify({notice:page.$('#notice').textContent,status:page.$('#planning-status')?.textContent,drafts:await s.call(`/api/projects/${f.project.id}/pending-drafts`)}));assert.equal(f.opened.length,0);assert.equal(f.envelopes.length,0);
 const drafts=await s.call(`/api/projects/${f.project.id}/pending-drafts`),draft=drafts.drafts[0];assert.ok(page.$('#pending-draft-prepare-'+draft.id));assert.match(page.$('#pending-draft-summary-'+draft.id).textContent,/保留奖励图标和普通文字/);
 await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(page.$('#planning-instruction').value,'保留奖励图标和普通文字');assert.equal(f.opened.length,0);assert.equal(f.envelopes.length,0);
});

test('绑定状态暂时无法读取时仍可保存稍后选择，准确显示待核对并继续本地编辑',async t=>{
 const f=await setup(t);await mkdir(join(f.base,'private'));const blocker=join(f.base,'private','.connection-orders');await writeFile(blocker,'受控读取故障');
 const s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());assert.match(page.$('#project-onboarding-status').textContent,/核对失败/);
 await page.click('#project-onboarding-later');assert.equal(page.$('#project-onboarding').hidden,true);assert.match(page.$('#project-onboarding-summary').textContent,/绑定状态待核对/);
 await rm(blocker);assert.equal((await s.call(f.path)).deferred,true);assert.equal(f.opened.length,0);assert.equal(f.envelopes.length,0);
});
test('私有接入记录缺失时冷重开沿用已保存的稍后选择并直接进入画布',async t=>{
 const f=await setup(t,{},{
  verifyCurrentSession:async({proof,challenge})=>({
   host:'local',projectId:challenge.expectedProject.projectId,projectName:'受控宿主项目',
   threadId:proof.threadId,threadTitle:'既有主聊天',operationId:challenge.operationId,digest:challenge.digest
  })
 });
 const s=await f.start(),base=`/api/projects/${f.project.id}`,operationId='onboarding-existing-main';
 const initial=await s.call(f.path,{deferred:true});
 assert.equal(initial.status,200);
 assert.equal((await s.call(base+'/current-session/begin',{confirmed:true,role:'planning',operationId,codexProjectId:'controlled-project'})).status,200);
 const completed=await s.call(base+'/current-session/complete',{confirmed:true,operationId,threadId:'controlled-main-chat'});
 assert.equal(completed.status,200,JSON.stringify(completed));
 assert.equal(completed.operation.state,'ready');
 assert.equal((await s.call(f.path)).bindingStatus,'verified');
 const before=await s.call(base);
 const sessions=join(f.base,'private','.current-sessions');
 await rename(sessions,sessions+'.retained');
 const next=await f.start(new ProjectService(f.root));
 const page=await openEditorPage({origin:next.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 const binding=await next.call(base+'/manual-binding');
 assert.equal(binding.status,409);
 assert.match(binding.error,/当前聊天私有接入记录尚未就绪/);
 const state=await next.call(f.path);
 assert.equal(state.status,200,JSON.stringify(state));
 assert.equal(state.deferred,true);
 assert.equal(state.shouldPrompt,false);
 assert.equal(state.bindingStatus,'unavailable');
 assert.equal(page.$('#project-onboarding').hidden,true);
 assert.equal(Boolean(page.$('#editor').inert),false);
 assert.match(page.$('#project-onboarding-summary').textContent,/绑定状态待核对.*已选择先本地编辑/);
 const reopened=await next.call(base);
 assert.equal(reopened.revision,before.revision);
 assert.deepEqual(reopened.onboarding,before.onboarding);
 assert.deepEqual(reopened.conversationBindings,before.conversationBindings);
 assert.equal(f.opened.length,0);
 assert.equal(f.envelopes.length,0);
});
test('浏览器模块通过公开静态地址可加载，编辑撤销保留工程级稍后选择',async t=>{
 const f=await setup(t),s=await f.start(),module=await fetch(s.origin+'/project-onboarding.js');assert.equal(module.status,200);assert.match(module.headers.get('content-type'),/javascript/);
 await s.call(`/api/projects/${f.project.id}/text`,{content:'撤销前的本地文字'});await s.call(f.path,{deferred:true});await s.call(`/api/projects/${f.project.id}/undo`,{});
 assert.equal((await s.call(f.path)).deferred,true);await s.call(`/api/projects/${f.project.id}/redo`,{});assert.equal((await s.call(f.path)).deferred,true);
});
test('真实稍后选择后立即批量删除及恢复有效，当前输入保留，保存冷重开仍记住选择',async t=>{
 const f=await setup(t);await f.service.addText(f.project.id,{content:'保留原文字'});await f.service.createPage(f.project.id,{operationId:'local-after-later',name:'待删除页面',width:320,height:320});
 const s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id,nativeFocus:true});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='尚未提交的原输入';page.$('#viewport').scrollLeft=28;page.$('#viewport').scrollTop=46;
 await page.click('#project-onboarding-later');assert.equal(page.$('#codex-instruction').value,'尚未提交的原输入');assert.equal(page.$('#viewport').scrollLeft,28);assert.equal(page.$('#viewport').scrollTop,46);
 const target=(await s.call(`/api/projects/${f.project.id}`)).pages.find(p=>p.name==='待删除页面').id;
 const choose=async action=>{await page.click(action);const checkbox=page.$('#batch-delete-item-'+target);checkbox.checked=true;checkbox.onchange();await page.click('#batch-delete-preview');};
 assert.equal(page.$('#canvas-page-list').hidden,false);
 page.$('#page-list-menu').open=true;
 await choose('#batch-delete-pages');assert.equal(page.$('#batch-delete-preview').hidden,true,page.$('#batch-delete-error').textContent);await page.click('#batch-delete-apply');assert.equal(page.$('#batch-delete-dialog').hidden,true);
 assert.equal((await s.call(`/api/projects/${f.project.id}`)).pages.some(p=>p.id===target),false);
 page.$('#deleted-pages').open=true;
 await choose('#batch-restore-pages');page.$('#page-list-menu').open=false;
 await page.click('#batch-delete-apply');assert.equal(page.$('#batch-delete-dialog').hidden,true);assert.equal(page.document.activeElement.id,'canvas-page-select');
 await page.click('#save-button');const cold=new ProjectService(f.root),opened=await cold.open(f.project.id);assert.equal(opened.onboarding.deferred,true);assert.ok(opened.pages.some(p=>p.id===target));
 const next=await f.start(cold),reopened=await openEditorPage({origin:next.origin,projectId:f.project.id});t.after(()=>reopened.dispose());assert.equal(reopened.$('#project-onboarding').hidden,true);assert.equal(f.opened.length,0);assert.equal(f.envelopes.length,0);
});
test('旧工程稍后响应不改变新工程修订，新工程随后本地批量操作有效',async t=>{
 const f=await setup(t);for(let i=0;i<4;i++)await f.service.addText(f.project.id,{content:'原工程'+i});const other=await f.service.create({name:'新工程修订',width:320,height:320});await f.service.createPage(other.id,{operationId:'other-local-page',name:'新工程待删除',width:320,height:320});
 const target=f.service.current(other.id).pages.at(-1).id,s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());
 const delayed=page.delayNextResponse({path:f.path}),saving=page.click('#project-onboarding-later');await delayed.arrived;
 await page.click('#home-button');await page.$('#projects').children.find(n=>n.querySelector('span')?.textContent===other.name).querySelector('button').onclick();await page.idle();
 delayed.release();await saving;await page.click('#project-onboarding-later');await page.click('#batch-delete-pages');const checkbox=page.$('#batch-delete-item-'+target);checkbox.checked=true;checkbox.onchange();await page.click('#batch-delete-preview');assert.equal(page.$('#batch-delete-preview').hidden,true,page.$('#batch-delete-error').textContent);await page.click('#batch-delete-apply');
 assert.equal(page.$('#batch-delete-dialog').hidden,true);assert.equal((await s.call(`/api/projects/${other.id}`)).pages.some(p=>p.id===target),false);assert.equal((await s.call(f.path)).deferred,true);
});
