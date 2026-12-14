import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-integrated-entry-')),service=new ProjectService(root),envelopes=[];
 const project=await service.create({name:'组件入口验收',width:160,height:96});
 await service.selectCodexProject(project.id,{actor:'user',host:'local',projectId:'saved-project',name:'已选美术项目'});
 await service.bindConversation(project.id,{actor:'user',role:'planning',operationId:'initial',evidence:'受控宿主已核验',binding:{host:'local',projectId:'saved-project',threadId:'00000000-0000-0000-0000-000000000131',title:'界面设计'}});
 await service.addText(project.id,{content:'领取奖励'});await service.save(project.id);
 const running=await startTestServer(()=>createEditorServer({root,service,codex:{routing:true,verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified',evidence:'受控宿主边界'}])),transport:{async submit(e){envelopes.push(e);return {receipt:'controlled'};}}}}));
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,authorization)=>{
  const response=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...(authorization?{authorization}: {})},body:body===undefined?undefined:JSON.stringify(body)});
  assert.equal(response.ok,true,await response.clone().text());return response.json();
 };
 t.after(async()=>{running.server.closeAllConnections();await new Promise(resolve=>running.server.close(resolve));await rm(root,{recursive:true,force:true});});
 const completeListing=async(kind,result)=>{
  const {management}=envelopes.at(-1),auth='Bearer '+management.token;
  const claim=await call(management.url+'/claim',{inputDigest:management.inputDigest},auth);
  assert.equal(claim.request.kind,kind);
  await call(management.url+'/result',{claimId:claim.claimId,inputDigest:management.inputDigest,status:'completed',result},auth);
 };
 return {...running,service,project,envelopes,call,completeListing,root,base:`/api/projects/${project.id}/conversations`};
}

test('项目目录为空时保留工程归属并阻止绑定，刷新后可选择原组件聊天候选且返回保留输入',async t=>{
 const f=await fixture(t),chosen='00000000-0000-0000-0000-000000000132';
 assert.deepEqual((await f.call('/api/host/projects?workspaceId='+f.project.id)).projects,[]);
 await f.call(f.base+'/candidates',{operationId:'original-candidates',role:'editing',pageId:f.project.pages[0].id});
 await f.completeListing('threads.list',{threads:[{threadId:chosen,hostId:'local',projectId:'saved-project',title:'组件制作候选'}]});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 if(!$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('.instance');$('#text-form').elements.content.value='保留的编辑草稿';const node=$('.instance');
 const before=f.service.conversationState(f.project.id);
 $('#project-more').open=true;await page.click('#generation-button');
 $('#project-more').open=true;assert.equal($('#workspace-chat').hidden,false);await page.click('#workspace-chat');
 assert.equal($('#conversation-workbench').hidden,false);
 assert.match($('#conversation-selection-problem').textContent,/项目目录待核对/);
 assert.equal($('#conversation-projects').value,'');assert.equal($('#conversation-chats').disabled,true);assert.equal($('#conversation-confirm').disabled,true);
 assert.deepEqual(f.service.conversationState(f.project.id),before);assert.equal(f.envelopes.length,1);
 await f.call('/api/host/projects',{operationId:'restore-projects',workspaceId:f.project.id});
 await f.completeListing('projects.list',{projects:[{projectId:'saved-project',hostId:'local',projectKind:'local',label:'已选美术项目',path:f.root}]});
 await page.click('#conversation-refresh-catalog');
 assert.equal($('#conversation-projects').value,'saved-project');assert.equal($('#conversation-projects').disabled,false);
 assert.equal($('#conversation-chats').disabled,false);assert.ok($('#conversation-chats').children.some(n=>n.value===chosen&&n.textContent==='组件制作候选'));
 $('#conversation-chats').value=chosen;await $('#conversation-chats').onchange();assert.equal($('#conversation-confirm').disabled,false);
 assert.equal(f.envelopes.length,2,'目录与聊天候选各读取一次，选择本身不提交业务');
 await page.click('#conversation-confirm');assert.equal(f.envelopes.length,3);assert.equal(f.envelopes.at(-1).context.kind,'host-operation');
 assert.equal(f.service.conversationState(f.project.id).editing.current,null,'核验完成前不保存绑定');
 await page.click('#conversation-back');assert.equal($('#conversation-workbench').hidden,true);assert.equal($('.instance'),node);assert.equal($('#text-form').elements.content.value,'保留的编辑草稿');
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);
});
