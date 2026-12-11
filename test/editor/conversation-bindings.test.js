import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createVisualDrafts } from '../../src/editor/visual-drafts.js';
import { createSceneRedesign } from '../../src/editor/scene-redesign.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t) {
 const root=await mkdtemp(join(tmpdir(),'ls-conversations-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),project=await service.create({name:'奖励工程',width:512,height:512});
 return {root,service,project};
}

test('工程选择Codex项目后保存冷重开，独立工程具有各自持续界面身份且尚未建立聊天',async t=>{
 const {root,service,project}=await fixture(t),before=structuredClone(project.pages);
 const initial=service.conversationState(project.id,{pageId:project.pages[0].id});
 assert.equal(initial.codexProject,null);
 assert.equal(initial.planning.current,null);
 assert.equal(initial.editing.current,null);
 assert.ok(initial.interfaceId);
 await service.selectCodexProject(project.id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const cold=new ProjectService(root);await cold.open(project.id);
 const reopened=cold.conversationState(project.id,{pageId:project.pages[0].id});
 assert.equal(reopened.codexProject.projectId,'codex-game');
 assert.equal(reopened.interfaceId,initial.interfaceId);
 assert.deepEqual(cold.current(project.id).pages,before);
 const other=await cold.create({name:'另一工程',width:512,height:512});
 await cold.selectCodexProject(other.id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 assert.notEqual(cold.conversationState(other.id,{pageId:other.pages[0].id}).interfaceId,initial.interfaceId);
 assert.equal(cold.conversationState(other.id).planning.current,null);
});

const trustedSessionOptions=(id,input)=>({currentSession:{protocol:'current-session-open-v1',workspaceId:id,role:input.role,operationId:input.operationId,host:input.binding.host,projectId:input.binding.projectId,threadId:input.binding.threadId,digest:'a'.repeat(64)},reverifyCurrentSession:async()=>({operationId:input.operationId,host:input.binding.host,projectId:input.binding.projectId,threadId:input.binding.threadId,digest:'a'.repeat(64)}),beforePublish:()=>{}});
test('服务可信当前聊天模式在同工程允许两个职责，持久保存各自身份且普通关联仍拒绝共享',async t=>{
 const {root,service,project}=await fixture(t),id=project.id,binding={host:'local',projectId:'codex-game',threadId:'verified-current',title:'当前主聊天'};
 await service.selectCodexProject(id,{actor:'user',host:'local',projectId:'codex-game',name:'游戏UI'});
 const edit={actor:'user',role:'editing',operationId:'current-editing',evidence:'原生当前聊天',binding};await service.bindConversation(id,edit,trustedSessionOptions(id,edit));
 const cold=new ProjectService(root);await cold.open(id);
 const plan={actor:'user',role:'planning',operationId:'current-planning',evidence:'原生当前聊天',binding};await cold.bindConversation(id,plan,trustedSessionOptions(id,plan));
 const state=cold.conversationState(id);assert.equal(state.planning.current.threadId,state.editing.current.threadId);assert.notEqual(state.planning.current.id,state.editing.current.id);assert.equal(state.planning.current.currentSession.role,'planning');assert.equal(state.editing.current.currentSession.role,'editing');
 await assert.rejects(cold.bindConversation(id,{...plan,operationId:'ordinary-planning',previousBindingId:state.planning.current.id,binding:{...binding,currentSession:state.editing.current.currentSession},currentSession:state.editing.current.currentSession}),/其他.*角色/);
 assert.deepEqual(cold.conversationState(id),state);
});

test('正文伪造当前聊天标记不持久生效，也不能放宽旧绑定跨职责排他',async t=>{
 const {service,project}=await fixture(t),id=project.id,binding={host:'local',projectId:'codex-game',threadId:'ordinary-current',title:'普通聊天'};
 await service.selectCodexProject(id,{actor:'user',host:'local',projectId:'codex-game',name:'游戏UI'});
 const edit={actor:'user',role:'editing',operationId:'fake-editing',evidence:'自报标记',binding};const fake=trustedSessionOptions(id,edit).currentSession;
 await service.bindConversation(id,{...edit,currentSession:fake,binding:{...binding,currentSession:fake}});assert.equal(service.conversationState(id).editing.current.currentSession,undefined);
 const plan={...edit,role:'planning',operationId:'verified-planning'};await assert.rejects(service.bindConversation(id,plan,trustedSessionOptions(id,plan)),/其他.*角色/);
});

test('可信当前聊天绑定在锁内复核原生身份，缺少复核或落盘前身份变化均保护原归属',async t=>{
 const {service,project}=await fixture(t),id=project.id,binding={host:'local',projectId:'codex-game',threadId:'verified-current',title:'当前主聊天'};
 await service.selectCodexProject(id,{actor:'user',host:'local',projectId:'codex-game',name:'游戏UI'});
 const input={actor:'user',role:'editing',operationId:'verified-edit',evidence:'原生当前聊天',binding},before=service.conversationState(id),options=trustedSessionOptions(id,input);
 await assert.rejects(service.bindConversation(id,input,{...options,reverifyCurrentSession:undefined}),/原生复核/);assert.deepEqual(service.conversationState(id),before);
 let checks=0;await assert.rejects(service.bindConversation(id,input,{...options,reverifyCurrentSession:async()=>++checks===1?options.reverifyCurrentSession():null}),/原生身份复核/);assert.deepEqual(service.conversationState(id),before);
 await assert.rejects(service.bindConversation(id,input,{...options,currentSession:{...options.currentSession,role:'planning'}}),/可信接入证明/);assert.deepEqual(service.conversationState(id),before);
});

test('首次并发提交只取得一个创建登记，冷重开保留未知创建，核对后绑定且撤销编辑不清除聊天',async t=>{
 const {root,service,project}=await fixture(t),id=project.id,pageId=project.pages[0].id;
 await assert.rejects(service.beginConversationCreation(id,{role:'planning',operationId:'before-selection'}),/选择.*Codex项目/);
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 await service.addText(id,{content:'领取',pageId});
 const attempts=await Promise.all(['first-click','duplicate-click'].map(operationId=>service.beginConversationCreation(id,{role:'editing',pageId,operationId})));
 assert.equal(attempts.filter(result=>result.shouldCreate).length,1);
 assert.equal(attempts[0].creation.id,attempts[1].creation.id);
 const cold=new ProjectService(root);await cold.open(id);
 const repeated=await cold.beginConversationCreation(id,{role:'editing',pageId,operationId:'after-restart'});
 assert.equal(repeated.shouldCreate,false);
 assert.equal(repeated.creation.status,'creating');
 await cold.finishConversationCreation(id,{role:'editing',pageId,creationId:repeated.creation.id,status:'unknown',message:'宿主返回中断，待核对原创建'});
 assert.equal((await cold.beginConversationCreation(id,{role:'editing',pageId,operationId:'unknown-retry'})).shouldCreate,false);
 await cold.finishConversationCreation(id,{role:'editing',pageId,creationId:repeated.creation.id,status:'bound',binding:{host:'local',projectId:'codex-game',threadId:'edit-rewards',title:'奖励界面编辑'}});
 const bound=cold.conversationState(id,{pageId});
 assert.equal(bound.editing.current.threadId,'edit-rewards');
 assert.equal(bound.editing.creations.length,1);
 assert.equal(bound.editing.creations[0].status,'bound');
 await cold.addText(id,{content:'新文字',pageId});await cold.undo(id);
 assert.deepEqual(cold.conversationState(id,{pageId}).editing,bound.editing);
 await cold.save(id);const reopened=new ProjectService(root);await reopened.open(id);
 assert.deepEqual(reopened.conversationState(id,{pageId}).editing,bound.editing);
});

test('重新设计与恢复原内容延续编辑聊天，独立新页、删除还原和旧工程来源迁移保持各自身份',async t=>{
 const {root,service,project}=await fixture(t),id=project.id,pageId=project.pages[0].id;
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const created=await service.beginConversationCreation(id,{role:'editing',pageId,operationId:'edit-first'});
 await service.finishConversationCreation(id,{role:'editing',pageId,creationId:created.creation.id,status:'bound',binding:{host:'local',projectId:'codex-game',threadId:'edit-rewards',title:'奖励界面编辑'}});
 const identity=service.conversationState(id,{pageId});
 await service.addText(id,{content:'领取',pageId});
 const planning=createReferencePlanning(service),visual=createVisualDrafts(service,planning),redesign=createSceneRedesign(service,{visual,planning});
 const proposal=await redesign.propose(id,{pageId,operationId:'new-design',requirements:'横排暖色',scope:'当前内容的新布局',maxCalls:1,stopCondition:'取得一稿即停'});
 const alternative=await redesign.approve(id,{redesignId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控范围批准'});
 assert.equal(service.conversationState(id,{pageId:alternative.pageId}).interfaceId,identity.interfaceId);
 assert.deepEqual(service.conversationState(id,{pageId:alternative.pageId}).editing,identity.editing);
 const restored=await redesign.restoreSource(id,{redesignId:proposal.id,operationId:'restore-original'});
 assert.equal(service.conversationState(id,{pageId:restored.pageId}).interfaceId,identity.interfaceId);
 const newPage=await service.createPage(id,{operationId:'independent',name:'页面 1',width:512,height:512}),independent=newPage.pages.at(-1);
 assert.notEqual(service.conversationState(id,{pageId:independent.id}).interfaceId,identity.interfaceId);
 await service.deletePage(id,{pageId,revision:service.current(id).revision,operationId:'delete-source'});
 assert.equal(service.conversationState(id,{pageId}).editing.current.threadId,'edit-rewards');
 await service.restorePage(id,{pageId,revision:service.current(id).revision,operationId:'restore-source'});
 assert.equal(service.conversationState(id,{pageId}).interfaceId,identity.interfaceId);
 await service.save(id);
 // 旧格式工程仅依据重新设计的明确来源关系迁移，不按相同标题推断。
 const path=join(service.directory(id),'project.json'),legacy=JSON.parse(await readFile(path,'utf8'));
 delete legacy.conversationBindings;
 legacy.instanceEditing={requests:[{id:'old-request',context:{pageId,threadId:'old-service-thread',inputDigest:'original-digest'}}]};
 const frozen=structuredClone(legacy);await writeFile(path,JSON.stringify(legacy));
 const cold=new ProjectService(root);await cold.open(id);
 const migrated=cold.conversationState(id,{pageId}),sourceId=migrated.interfaceId;
 assert.equal(cold.conversationState(id,{pageId:alternative.pageId}).interfaceId,sourceId);
 assert.equal(cold.conversationState(id,{pageId:restored.pageId}).interfaceId,sourceId);
 assert.notEqual(cold.conversationState(id,{pageId:independent.id}).interfaceId,sourceId);
 assert.equal(migrated.planning.current,null);assert.equal(migrated.editing.current,null);
 assert.deepEqual(cold.current(id).instanceEditing,frozen.instanceEditing);
 assert.deepEqual(cold.current(id).pages,frozen.pages);
 assert.deepEqual(cold.current(id).sceneRedesign,frozen.sceneRedesign);
 const again=new ProjectService(root);await again.open(id);
 assert.equal(again.conversationState(id,{pageId}).interfaceId,sourceId);
});

test('明确接续只更新当前角色绑定，保留旧请求批准且拒绝跨工程跨角色共用与错误项目',async t=>{
 const {root,service,project}=await fixture(t),id=project.id,pageId=project.pages[0].id;
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const binding={host:'local',projectId:'codex-game',threadId:'edit-original',title:'奖励编辑'};
 await service.bindConversation(id,{role:'editing',pageId,operationId:'associate-original',actor:'user',evidence:'已核对该聊天的工程与角色',binding});
 const original=service.conversationState(id,{pageId}).editing.current;
 const live=service.current(id);
 live.instanceEditing={requests:[{requestId:'old-request',context:{threadId:binding.threadId,inputDigest:'frozen-input',bindingId:original.id},status:'unknown'}]};
 live.referencePlanning={approvals:[{id:'old-approval',requestId:'old-request',threadId:binding.threadId,maxCalls:2}]};
 const oldRequests=structuredClone(live.instanceEditing),oldApprovals=structuredClone(live.referencePlanning);
 await assert.rejects(service.bindConversation(id,{role:'planning',operationId:'wrong-role',actor:'user',evidence:'测试',binding}),/其他.*角色|其他.*界面/);
 await assert.rejects(service.bindConversation(id,{role:'editing',pageId,operationId:'wrong-project',actor:'user',evidence:'测试',binding:{...binding,projectId:'other',threadId:'other-thread'}}),/项目归属/);
 await assert.rejects(service.bindConversation(id,{role:'editing',pageId,operationId:'implicit-replace',binding:{...binding,threadId:'edit-new'}}),/明确.*确认/);
 const other=await service.create({name:'另一工程',width:512,height:512});
 await service.selectCodexProject(other.id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const separate=new ProjectService(root);await separate.open(other.id);
 await assert.rejects(separate.bindConversation(other.id,{role:'editing',pageId:other.pages[0].id,operationId:'reuse-other-project',actor:'user',evidence:'测试',binding}),/其他工程/);
 const continuation={role:'editing',pageId,operationId:'continue-original',actor:'user',evidence:'原聊天不可达，明确接续此界面',previousBindingId:original.id,binding:{...binding,threadId:'edit-continuation',title:'奖励编辑接续'}};
 await service.bindConversation(id,continuation);await service.bindConversation(id,continuation);
 const state=service.conversationState(id,{pageId});
 assert.equal(state.editing.current.threadId,'edit-continuation');
 assert.equal(state.editing.current.previousBindingId,original.id);
 assert.deepEqual(state.editing.history,[original]);
 assert.deepEqual(service.current(id).instanceEditing,oldRequests);
 assert.deepEqual(service.current(id).referencePlanning,oldApprovals);
 await assert.rejects(service.bindConversation(id,{...continuation,binding:{...binding,threadId:'different'}}),/操作标识/);
 await service.addText(id,{content:'本地修改',pageId});await service.undo(id);await service.save(id);
 const cold=new ProjectService(root);await cold.open(id);
 assert.deepEqual(cold.conversationState(id,{pageId}).editing,state.editing);
 assert.deepEqual(cold.current(id).instanceEditing,oldRequests);
});

test('接续绑定保存失败保留原当前绑定，恢复后仅保存同一接续结果',async t=>{
 const {service,project}=await fixture(t),id=project.id,pageId=project.pages[0].id;
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 await service.bindConversation(id,{role:'editing',pageId,operationId:'original',actor:'user',evidence:'受控原绑定',binding:{host:'local',projectId:'codex-game',threadId:'original',title:'原编辑'}});
 const original=service.conversationState(id,{pageId}).editing.current,creation=await service.beginConversationCreation(id,{role:'editing',pageId,operationId:'continuation',previousBindingId:original.id});
 const path=join(service.directory(id),'project.json'),saved=path+'.saved';await rename(path,saved);await mkdir(path);
 const result={role:'editing',pageId,creationId:creation.creation.id,status:'bound',binding:{host:'local',projectId:'codex-game',threadId:'continuation',title:'接续编辑'}};
 await assert.rejects(service.finishConversationCreation(id,result),/保存失败/);
 assert.equal(service.conversationState(id,{pageId}).editing.current.id,original.id);
 assert.equal(service.conversationState(id,{pageId}).editing.history.length,0);
 await rm(path,{recursive:true});await rename(saved,path);await service.finishConversationCreation(id,result);
 const slot=service.conversationState(id,{pageId}).editing;assert.equal(slot.current.threadId,'continuation');assert.deepEqual(slot.history,[original]);assert.equal(slot.creations.length,1);
});

test('独立导入副本保留聊天来源和页面原字节，建立独立身份与空绑定且不接管历史任务',async t=>{
 const {root,service,project}=await fixture(t),id=project.id,pageId=project.pages[0].id;
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 await service.bindConversation(id,{role:'editing',pageId,operationId:'original',actor:'user',evidence:'受控来源',binding:{host:'local',projectId:'codex-game',threadId:'source-edit',title:'原工程编辑'}});
 const creation=await service.beginConversationCreation(id,{role:'planning',operationId:'planning-unknown'});
 await service.finishConversationCreation(id,{role:'planning',creationId:creation.creation.id,status:'unknown'});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await service.importPng(id,{name:'原图',bytes:png,pageId});
 service.current(id).instanceEditing={requests:[{requestId:'source-unknown',status:'unknown',context:{projectId:id,pageId,threadId:'source-edit',inputDigest:'unchanged'}}]};
 await service.save(id);
 const original=structuredClone(service.current(id)),archive=await service.backupProject(id),destination=new ProjectService(join(root,'copy'));
 const {project:restored}=await destination.importProject({archive});
 const state=destination.conversationState(restored.id,{pageId});
 assert.notEqual(restored.id,id);assert.notEqual(state.interfaceId,service.conversationState(id,{pageId}).interfaceId);
 assert.equal(state.codexProject,null);assert.equal(state.planning.current,null);assert.deepEqual(state.planning.creations,[]);
 assert.equal(state.editing.current,null);assert.deepEqual(state.editing.history,[]);
 assert.equal(state.sources.at(-1).projectId,id);
 assert.equal(state.sources.at(-1).editing.current.threadId,'source-edit');
 assert.equal(state.sources.at(-1).planning.creations[0].status,'unknown');
 assert.deepEqual(restored.pages,original.pages);assert.deepEqual(restored.instanceEditing,original.instanceEditing);
 assert.ok(restored.portableRecovery.requestIds.includes('source-unknown'));
 assert.deepEqual(await destination.asset(restored.id,original.versions[0].id),png);
 await assert.rejects(destination.beginConversationCreation(restored.id,{role:'planning',operationId:'copy-no-project'}),/选择.*Codex项目/);
 await destination.selectCodexProject(restored.id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const fresh=await destination.beginConversationCreation(restored.id,{role:'planning',operationId:'copy-fresh'});
 assert.equal(fresh.shouldCreate,true);assert.notEqual(fresh.creation.id,creation.creation.id);
 assert.deepEqual(service.current(id),original);
});

test('不同工程并发关联同一聊天时只有一个工程取得归属',async t=>{
 const {service,project}=await fixture(t),other=await service.create({name:'独立工程',width:512,height:512});
 for(const p of [project,other])await service.selectCodexProject(p.id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const results=await Promise.allSettled([project,other].map(p=>service.bindConversation(p.id,{role:'editing',pageId:p.pages[0].id,operationId:'same-thread',actor:'user',evidence:'核对项目与角色',binding:{host:'local',projectId:'codex-game',threadId:'exclusive-thread',title:'界面编辑'}})));
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
 assert.equal(results.filter(result=>result.status==='rejected').length,1);
 assert.equal([project,other].filter(p=>service.conversationState(p.id,{pageId:p.pages[0].id}).editing.current).length,1);
});

test('宿主创建成功但绑定保存中断后，冷重开核对原创建并保存同一聊天',async t=>{
 const {root,service,project}=await fixture(t),id=project.id;
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const {creation}=await service.beginConversationCreation(id,{role:'planning',operationId:'original-create'});
 const path=join(service.directory(id),'project.json'),saved=path+'.saved';
 await rename(path,saved);await mkdir(path);
 const finish={role:'planning',creationId:creation.id,status:'bound',binding:{host:'local',projectId:'codex-game',threadId:'created-once',title:'项目规划'}};
 await assert.rejects(service.finishConversationCreation(id,finish),/保存失败/);
 await rm(path,{recursive:true});await rename(saved,path);
 const cold=new ProjectService(root);await cold.open(id);
 const resumed=await cold.beginConversationCreation(id,{role:'planning',operationId:'restart-must-reconcile'});
 assert.equal(resumed.shouldCreate,false);assert.equal(resumed.creation.id,creation.id);
 await cold.finishConversationCreation(id,finish);await cold.finishConversationCreation(id,finish);
 assert.equal(cold.conversationState(id).planning.creations.length,1);
 assert.equal(cold.conversationState(id).planning.current.threadId,'created-once');
});

test('编辑器新建页与公共归属入口共同保存身份，撤销不删除创建登记且冷重开可查询',async t=>{
 const {root,service,project}=await fixture(t),id=project.id;
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 await service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 const editor=await openEditorPage({origin,projectId:id});await editor.click('#new-page-button');
 const form=editor.$('#page-create-form');form.elements.name.value='详情';form.elements.width.value='720';form.elements.height.value='1280';
 await form.onsubmit({target:form,preventDefault(){}});await editor.idle();
 assert.match(editor.currentPageLabel(),/详情/);assert.equal(editor.canvasSize(),'720 × 1280');
 const pageId=service.current(id).pages.at(-1).id;
 const pending=await service.beginConversationCreation(id,{role:'editing',pageId,operationId:'detail-first'});
 await service.finishConversationCreation(id,{role:'editing',pageId,creationId:pending.creation.id,status:'bound',binding:{host:'local',projectId:'codex-game',threadId:'detail-edit',title:'详情编辑'}});
 await editor.$('#history-actions').querySelectorAll('button').find(button=>button.textContent==='撤销').onclick();await editor.idle();
 assert.equal(service.current(id).pages.length,1);
 await editor.click('#save-button');
 const current=service.conversationState(id,{pageId});assert.equal(current.editing.current.threadId,'detail-edit');
 const cold=new ProjectService(root);await cold.open(id);
 assert.deepEqual(cold.conversationState(id,{pageId}).editing,current.editing);
 const response=await fetch(`${origin}/api/projects/${id}/conversations?pageId=${pageId}`,{headers});
 assert.equal(response.status,200);assert.equal((await response.json()).editing.current.threadId,'detail-edit');
 assert.equal((await fetch(`${origin}/api/projects/${id}/conversations`)).status,403);
 assert.equal((await fetch(`${origin}/api/projects/${id}/conversations/bind`,{method:'POST',headers,body:JSON.stringify({role:'planning',binding:{threadId:'unverified'}})})).status,404);
});
