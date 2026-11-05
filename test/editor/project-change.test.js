import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,mkdir,rename,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function setup(t,{verify=true,projectFileIO,initial=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-project-change-')),service=new ProjectService(join(root,'projects'),{projectFileIO}),privateDirectory=join(root,'private'),opened=[];
 const p=await service.create({name:'更换项目工程',width:512,height:512});
 await service.addText(p.id,{content:'保留的原稿'});
 if(!initial){await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'original-project',name:'原项目'});
 for(const role of ['planning','editing'])await service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:'original-'+role,evidence:'既有绑定',binding:{host:'local',projectId:'original-project',threadId:'original-'+role,title:role==='planning'?'原规划聊天':'原编辑聊天'}});}
 const start=async(active=service)=>{
  const server=await startTestServer(()=>createEditorServer({root:service.root,service:active,bindingOptions:{privateDirectory,openClient:async url=>{opened.push(url);return {status:'opened'};},...(verify?{verifyIdentity:async({proof,challenge})=>{if(proof!=='native-test-proof')throw Error('无效');return {...challenge,host:'local',projectId:'new-project',projectName:'候选项目',threadId:'candidate-planning',threadTitle:'候选规划聊天'};}}:{})}}));
  t.after(()=>new Promise(r=>{server.server.closeAllConnections();server.server.close(r);}));
  const token=(await(await fetch(server.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body)=>{const r=await fetch(server.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};return {...server,call};
 };
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=`/api/projects/${p.id}/manual-binding`;
 const returned=async s=>{const state=await s.call(path),order=JSON.parse(await readFile(join(privateDirectory,'.connection-orders',state.operation.id+'.json'),'utf8'));const payload={projectId:p.id,operationId:order.id,digest:order.digest,proof:'native-test-proof'};return {order,async send(){const r=await fetch(s.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify(payload)});return {status:r.status,...await r.json()};}};};
 return {root,service,p,opened,start,path,returned};
}

test('更换项目先核验候选再展示影响，明确确认后原子更换且冷重开保留本地成果与原聊天历史',async t=>{
 const f=await setup(t),s=await f.start(),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await f.service.importPng(f.p.id,{name:'保留原图',bytes:png});const before=structuredClone(f.service.current(f.p.id));
 const begin=await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});assert.equal(begin.status,200);assert.equal(begin.operation.kind,'project-change');
 const r=await f.returned(s),candidate=await r.send();assert.equal(candidate.status,200);assert.equal(candidate.operation.state,'awaiting-confirmation');
 assert.equal(candidate.project.conversationBindings.codexProject.projectId,'original-project');
 const preview=await s.call(f.path+'/preview');assert.equal(preview.change.candidate.projectId,'new-project');assert.equal(preview.change.original.name,'原项目');assert.equal(preview.change.roles.length,2);
 assert.equal((await s.call(f.path+'/confirm',{orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest})).status,400);
 const changed=await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});assert.equal(changed.status,200);assert.equal(changed.operation.state,'bound');
 const bindings=changed.project.conversationBindings;assert.equal(bindings.codexProject.projectId,'new-project');assert.equal(bindings.planning.current.threadId,'candidate-planning');assert.equal(bindings.interfaces[0].editing.current,null);assert.equal(bindings.planning.history[0].threadId,'original-planning');assert.equal(bindings.interfaces[0].editing.history[0].threadId,'original-editing');assert.equal(bindings.generation,1);
 assert.deepEqual(await f.service.asset(f.p.id,before.versions[0].id),png);assert.deepEqual(changed.project.pages,before.pages);assert.deepEqual(changed.project.components,before.components);assert.deepEqual(changed.project.versions,before.versions);
 const cold=new ProjectService(f.service.root);await cold.open(f.p.id);const next=await f.start(cold);assert.equal((await next.call(f.path)).project.conversationBindings.codexProject.projectId,'new-project');assert.equal(f.opened.length,1);
 const repeated=await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});assert.equal(repeated.project.conversationBindings.generation,1);
});

test('项目与聊天页面可核对候选影响并确认，返回画布保留输入且不自动开始业务',async t=>{
 const f=await setup(t),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>editor.dispose());
 editor.$('#codex-instruction').value='继续保留的输入';await editor.click('#conversation-button');
 assert.equal(editor.$('#conversation-change-project').hidden,false);await editor.click('#conversation-change-project');assert.equal(f.opened.length,0);assert.match(editor.$('#conversation-change-status').textContent,/再次点击.*手动发送/);
 await editor.click('#conversation-change-project');assert.equal(f.opened.length,1);const r=await f.returned(s);await r.send();await editor.click('#conversation-change-check');
 assert.match(editor.$('#conversation-change-impact').textContent,/原项目.*候选项目/s);assert.match(editor.$('#conversation-change-impact').textContent,/原规划聊天/);assert.equal(editor.$('#conversation-change-confirm').hidden,false);
 await editor.click('#conversation-change-confirm');assert.equal(f.service.conversationState(f.p.id).codexProject.projectId,'new-project');await editor.click('#conversation-back');assert.equal(editor.$('#conversation-workbench').hidden,true);assert.equal(editor.$('#codex-instruction').value,'继续保留的输入');assert.equal(f.service.current(f.p.id).instanceEditing,undefined);
});

test('取消项目更换及晚到返回均保留原项目，缺少可信核验不发布候选',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await s.call(f.path+'/cancel',{});assert.equal((await r.send()).status,409);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'original-project');
 const missing=await setup(t,{verify:false}),next=await missing.start();await next.call(missing.path+'/begin',{confirmed:true,kind:'project-change'});const receiver=await missing.returned(next);assert.equal((await receiver.send()).status,503);assert.equal((await next.call(missing.path+'/preview')).status,409);assert.equal((await next.call(missing.path)).project.conversationBindings.codexProject.projectId,'original-project');
});

test('工程保存失败保持原角色完整，冷重开重新确认仅保存同一候选不再打开或核验',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview'),payload={confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest};
 const path=join(f.service.directory(f.p.id),'project.json'),saved=path+'.saved';await rename(path,saved);await mkdir(path);
 const result=await s.call(f.path+'/confirm',payload);assert.equal(result.operation.state,'pending-save');assert.equal(result.project.conversationBindings.codexProject.projectId,'original-project');assert.equal(result.project.conversationBindings.interfaces[0].editing.current.threadId,'original-editing');assert.equal(result.project.conversationBindings.projectHistory,undefined);
 assert.equal((await s.call(f.path+'/retry',{})).project.conversationBindings.codexProject.projectId,'original-project');
 await rm(path,{recursive:true});await rename(saved,path);const cold=new ProjectService(f.service.root);await cold.open(f.p.id);const next=await f.start(cold),again=await next.call(f.path+'/preview');assert.equal(again.change.confirmationDigest,payload.confirmationDigest);const success=await next.call(f.path+'/confirm',payload);assert.equal(success.project.conversationBindings.codexProject.projectId,'new-project');assert.equal(f.opened.length,1);
});

test('影响变化和并发绑定代次变化要求重新核对，原未知请求的身份和批准预算保持',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview'),p=f.service.current(f.p.id);
 const request={requestId:'original-unknown',status:'unknown',context:{pageId:f.p.pages[0].id},targetThreadId:'original-editing',conversation:{codexProjectId:'original-project',bindingGeneration:p.conversationBindings.interfaces[0].editing.current.id},approval:{id:'original-approval',maxCalls:3,usedCalls:1},input:{instruction:'原要求'}};
 p.instanceEditing={requests:[structuredClone(request)]};await f.service.save(f.p.id);
 assert.equal((await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest})).status,409);
 const fresh=await s.call(f.path+'/preview');assert.equal(fresh.change.inFlight[0].requestId,'original-unknown');const changed=await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:fresh.change.confirmationDigest});assert.deepEqual(changed.project.instanceEditing.requests[0],request);
 await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const second=await f.returned(s);p.conversationBindings.generation++;await f.service.save(f.p.id);assert.equal((await second.send()).status,409);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'new-project');
});

test('候选回写后被其他工程关联时确认拒绝发布，原有效归属保持',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const other=await f.service.create({name:'另一工程',width:64,height:64});
 await f.service.selectCodexProject(other.id,{actor:'user',host:'local',projectId:'new-project',name:'候选项目'});await f.service.bindConversation(other.id,{actor:'user',role:'planning',operationId:'occupy-candidate',evidence:'并发关联',binding:{host:'local',projectId:'new-project',threadId:'candidate-planning',title:'被另一工程关联'}});
 const preview=await s.call(f.path+'/preview');assert.equal((await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest})).status,409);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'original-project');
});

function delayedFileWrite(){
 let resolveArrival,releaseWrite,active=false;const arrived=new Promise(r=>resolveArrival=r),wait=new Promise(r=>releaseWrite=r);
 return {arrived,arm(){active=true;},release:releaseWrite,io:{async writeFile(...args){if(active){active=false;resolveArrival();await wait;}return writeFile(...args);}}};
}

test('候选写盘期间GET仍显示原绑定，保存成功后才同时发布项目和规划聊天',async t=>{
 const gate=delayedFileWrite(),f=await setup(t,{projectFileIO:gate.io}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview');gate.arm();
 const changing=s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});t.after(()=>gate.release());await Promise.race([gate.arrived,changing.then(()=>assert.fail('候选没有经过受控文件边界'))]);
 const visible=await s.call(`/api/projects/${f.p.id}`);assert.equal(visible.conversationBindings.codexProject.projectId,'original-project');assert.equal(visible.conversationBindings.planning.current.threadId,'original-planning');
 gate.release();assert.equal((await changing).project.conversationBindings.codexProject.projectId,'new-project');
});

test('候选写盘期间的本地编辑保全且更换转待保存，重新核对后可保存同一候选与最新编辑',async t=>{
 const gate=delayedFileWrite(),f=await setup(t,{projectFileIO:gate.io}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview');gate.arm();
 const changing=s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});t.after(()=>gate.release());await Promise.race([gate.arrived,changing.then(()=>assert.fail('候选没有经过受控文件边界'))]);
 const edited=await s.call(`/api/projects/${f.p.id}/text`,{content:'写盘期间新增的本地文字'});assert.equal(edited.status,200);gate.release();const delayed=await changing;assert.equal(delayed.operation.state,'pending-save');assert.equal(delayed.project.conversationBindings.codexProject.projectId,'original-project');assert.equal(delayed.project.pages[0].instances.at(-1).content,'写盘期间新增的本地文字');
 await s.call(`/api/projects/${f.p.id}/save`,{});const fresh=await s.call(f.path+'/preview');assert.equal((await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:fresh.change.confirmationDigest})).operation.state,'bound');const cold=new ProjectService(f.service.root),restored=await cold.open(f.p.id);assert.equal(restored.pages[0].instances.at(-1).content,'写盘期间新增的本地文字');assert.equal(restored.conversationBindings.codexProject.projectId,'new-project');assert.equal(f.opened.length,1);
});

test('候选写盘期间其他工程关联同一聊天保持排他，只发布一个真实归属',async t=>{
 const gate=delayedFileWrite(),f=await setup(t,{projectFileIO:gate.io}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview');gate.arm();
 const changing=s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});t.after(()=>gate.release());await Promise.race([gate.arrived,changing.then(()=>assert.fail('候选没有经过受控文件边界'))]);
 const other=await f.service.create({name:'并发工程',width:64,height:64});await f.service.selectCodexProject(other.id,{actor:'user',host:'local',projectId:'new-project',name:'候选项目'});let settled=false;const occupying=f.service.bindConversation(other.id,{actor:'user',role:'planning',operationId:'concurrent-occupy',evidence:'并发关联',binding:{host:'local',projectId:'new-project',threadId:'candidate-planning',title:'另一工程规划'}}).then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});await new Promise(r=>setImmediate(r));assert.equal(settled,false);gate.release();const result=await changing;assert.equal(result.operation.state,'bound');assert.equal(result.project.conversationBindings.codexProject.projectId,'new-project');assert.equal((await occupying).error.status,409);assert.equal(f.service.conversationState(other.id).planning.current,null);
});

test('首次绑定复用候选原子保存，写盘窗口未绑定且并发本地编辑不会被覆盖',async t=>{
 const gate=delayedFileWrite(),f=await setup(t,{projectFileIO:gate.io,initial:true}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await f.returned(s);gate.arm();const receiving=r.send();t.after(()=>gate.release());await Promise.race([gate.arrived,receiving.then(()=>assert.fail('初次绑定没有经过受控文件边界'))]);
 const visible=await s.call(`/api/projects/${f.p.id}`);assert.equal(visible.conversationBindings.codexProject,null);assert.equal(visible.conversationBindings.planning.current,null);await s.call(`/api/projects/${f.p.id}/text`,{content:'首次绑定保存时的本地编辑'});gate.release();const result=await receiving;assert.equal(result.operation.state,'pending-save');assert.equal(result.bound,false);assert.equal(result.project.pages[0].instances.at(-1).content,'首次绑定保存时的本地编辑');
 const saved=await s.call(f.path+'/retry',{});assert.equal(saved.bound,true);const cold=new ProjectService(f.service.root),restored=await cold.open(f.p.id);assert.equal(restored.pages[0].instances.at(-1).content,'首次绑定保存时的本地编辑');assert.equal(restored.conversationBindings.planning.current.threadId,'candidate-planning');
});
