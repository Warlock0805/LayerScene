import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,mkdir,rename,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {DatabaseSync} from 'node:sqlite';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';

async function setup(t,{verify=true,identityVerifier,projectFileIO,initial=false,routed=false,clientOptions,openClient,now}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-project-change-')),service=new ProjectService(join(root,'projects'),{projectFileIO}),privateDirectory=join(root,'private'),opened=[],envelopes=[];const originalPlanning=routed?'00000000-0000-0000-0000-000000000081':'original-planning',originalEditing=routed?'00000000-0000-0000-0000-000000000082':'original-editing',candidatePlanning=routed?'00000000-0000-0000-0000-000000000083':'candidate-planning';
 const p=await service.create({name:'更换项目工程',width:512,height:512});
 await service.addText(p.id,{content:'保留的原稿'});
 if(!initial){await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'original-project',name:'原项目'});
 for(const role of ['planning','editing'])await service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:'original-'+role,evidence:'既有绑定',binding:{host:'local',projectId:'original-project',threadId:role==='planning'?originalPlanning:originalEditing,title:role==='planning'?'原规划聊天':'原编辑聊天'}});}
 const servers=[],services=new Set([service]);const start=async(active=service)=>{services.add(active);
  const server=await startTestServer(()=>createEditorServer({root:service.root,service:active,clientOptions,...(routed?{codex:{routing:true,timeoutMs:10,verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),transport:{async submit(e){envelopes.push(e);return {receipt:'queued'};}},checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified',evidence:'受控宿主边界'}]))}}:{}),bindingOptions:{privateDirectory,...(now?{now}:{}),openClient:async url=>{opened.push(url);return openClient?openClient(url):{status:'opened'};},...(verify?{verifyIdentity:identityVerifier??(async({proof,challenge})=>{if(proof!=='native-test-proof')throw Error('无效');return {...challenge,host:'local',projectId:'new-project',projectName:'候选项目',threadId:candidatePlanning,threadTitle:'候选规划聊天'};})}:{})}}));
  servers.push(server.server);
  const token=(await(await fetch(server.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body,headers={})=>{const r=await fetch(server.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {...await r.json(),status:r.status};};return {...server,call};
 };
 t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}for(const active of services)await Promise.allSettled([...active.saving.values()]);await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:20});});
 const path=`/api/projects/${p.id}/manual-binding`;
 const returned=async(s,proof='native-test-proof')=>{const state=await s.call(path),order=JSON.parse(await readFile(join(privateDirectory,'.connection-orders',state.operation.id+'.json'),'utf8'));const payload={projectId:p.id,operationId:order.id,digest:order.digest,proof};return {order,async send(){const r=await fetch(s.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify(payload)});return {...await r.json(),status:r.status};}};};
 return {root,service,p,opened,envelopes,start,path,returned,originalPlanning,originalEditing,candidatePlanning};
}

test('更换项目打开失败可查看原说明，原回写后仍须核对影响并明确确认',async t=>{
 const f=await setup(t,{openClient:async()=>{throw Error('受控链接未关联');}}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>editor.dispose());
 editor.$('#codex-instruction').value='项目更换前的本地要求';await editor.click('#conversation-button');await editor.click('#conversation-change-project');await editor.click('#conversation-change-project');
 const original=await s.call(f.path),details=editor.$('#conversation-change-handoff');assert.ok(details,'项目更换卡片应显示原连接说明');assert.equal(details.hidden,false);assert.ok(editor.$('#conversation-change-handoff-text').textContent.includes(original.operation.handoff.prompt));
 assert.equal(original.operation.handoff.prompt,new URL(f.opened[0]).searchParams.get('prompt'));assert.equal(editor.$('#conversation-change-confirm').hidden,true);
 await editor.click('#conversation-change-check');assert.equal((await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'})).operation.id,original.operation.id);assert.equal(f.opened.length,1);
 const r=await f.returned(s);assert.equal((await r.send()).operation.state,'awaiting-confirmation');await editor.click('#conversation-change-check');assert.equal(details.hidden,true);assert.equal(editor.$('#conversation-change-handoff-text').textContent,'');assert.equal(editor.$('#conversation-change-confirm').hidden,false);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'original-project');
 await editor.click('#conversation-change-confirm');assert.equal((await s.call(f.path)).operation.state,'bound');await editor.click('#conversation-back');assert.equal(editor.$('#codex-instruction').value,'项目更换前的本地要求');assert.equal(f.service.current(f.p.id).instanceEditing,undefined);assert.equal(f.opened.length,1);
});

test('候选连接单过期后收起原说明与确认入口，保留原项目供核对',async t=>{
 let now=Date.now();const f=await setup(t,{now:()=>now,openClient:async()=>{throw Error('受控链接未关联');}}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-change-project');await editor.click('#conversation-change-project');const begun=await s.call(f.path);assert.equal(editor.$('#conversation-change-handoff').hidden,false);
 const r=await f.returned(s);await r.send();await editor.click('#conversation-change-check');assert.equal(editor.$('#conversation-change-confirm').hidden,false);
 now=begun.operation.expiresAt+1;await editor.click('#conversation-change-check');const state=await s.call(f.path);assert.equal(state.operation.id,begun.operation.id);assert.equal(state.operation.handoff,null);assert.equal(editor.$('#conversation-change-handoff').hidden,true);assert.equal(editor.$('#conversation-change-confirm').hidden,true);assert.match(editor.$('#conversation-change-status').textContent,/已过期/);assert.equal(state.project.conversationBindings.codexProject.projectId,'original-project');assert.equal(f.opened.length,1);
});

test('切换工程后项目更换卡片不保留上一工程的原连接说明',async t=>{
 const f=await setup(t,{openClient:async()=>{throw Error('受控链接未关联');}}),other=await f.service.create({name:'另一工程',width:64,height:64});await f.service.selectCodexProject(other.id,{actor:'user',host:'local',projectId:'other-project',name:'另一项目'});
 const s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>editor.dispose());await editor.click('#conversation-button');await editor.click('#conversation-change-project');await editor.click('#conversation-change-project');assert.equal(editor.$('#conversation-change-handoff').hidden,false);
 await editor.click('#conversation-back');await editor.click('#home-button');const row=editor.$('#projects').children.find(n=>n.querySelector('span')?.textContent===other.name);await row.querySelector('button').onclick();await editor.idle();await editor.click('#conversation-button');
 assert.equal(editor.$('#conversation-change-handoff').hidden,true);assert.equal(editor.$('#conversation-change-handoff-text').textContent,'');assert.equal((await s.call(`/api/projects/${other.id}/manual-binding`)).operation,null);assert.equal(f.opened.length,1);
});

test('更换项目先核验候选再展示影响，明确确认后原子更换且冷重开保留本地成果与原聊天历史',async t=>{
 const f=await setup(t),s=await f.start(),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await f.service.importPng(f.p.id,{name:'保留原图',bytes:png});const before=structuredClone(f.service.current(f.p.id));
 const begin=await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});assert.equal(begin.status,200);assert.equal(begin.operation.kind,'project-change');
 const r=await f.returned(s),candidate=await r.send();assert.equal(candidate.status,200);assert.equal(candidate.operation.state,'awaiting-confirmation');
 assert.equal(candidate.project.conversationBindings.codexProject.projectId,'original-project');
 const preview=await s.call(f.path+'/preview');assert.equal(preview.change.candidate.projectId,'new-project');assert.equal(preview.change.original.name,'原项目');assert.equal(preview.change.roles.length,2);
 assert.equal((await s.call(f.path+'/confirm',{orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest})).status,400);
 const changed=await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});assert.equal(changed.status,200);assert.equal(changed.operation.state,'bound');
 const bindings=changed.project.conversationBindings;assert.equal(bindings.codexProject.projectId,'new-project');assert.equal(bindings.planning.current.threadId,'candidate-planning');assert.equal(bindings.editing.current,null);assert.equal(bindings.planning.history[0].threadId,'original-planning');assert.equal(bindings.editing.history[0].threadId,'original-editing');assert.equal(bindings.generation,1);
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
 const result=await s.call(f.path+'/confirm',payload);assert.equal(result.operation.state,'pending-save');assert.equal(result.project.conversationBindings.codexProject.projectId,'original-project');assert.equal(result.project.conversationBindings.editing.current.threadId,'original-editing');assert.equal(result.project.conversationBindings.projectHistory,undefined);
 assert.equal((await s.call(f.path+'/retry',{})).project.conversationBindings.codexProject.projectId,'original-project');
 await rm(path,{recursive:true});await rename(saved,path);const cold=new ProjectService(f.service.root);await cold.open(f.p.id);const next=await f.start(cold),again=await next.call(f.path+'/preview');assert.equal(again.change.confirmationDigest,payload.confirmationDigest);const success=await next.call(f.path+'/confirm',payload);assert.equal(success.project.conversationBindings.codexProject.projectId,'new-project');assert.equal(f.opened.length,1);
});

test('影响变化和并发绑定代次变化要求重新核对，原未知请求的身份和批准预算保持',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview'),p=f.service.current(f.p.id);
 const request={requestId:'original-unknown',status:'unknown',context:{pageId:f.p.pages[0].id},targetThreadId:'original-editing',conversation:{codexProjectId:'original-project',bindingGeneration:p.conversationBindings.editing.current.id},approval:{id:'original-approval',maxCalls:3,usedCalls:1},input:{instruction:'原要求'}};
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


test('跨项目更换后冷重开仍按旧请求身份接收迟到结果，冲突编辑受保护，新业务须明确准备新角色',async t=>{
 const f=await setup(t,{routed:true}),s=await f.start(),p=f.service.current(f.p.id),page=p.pages[0],target=structuredClone(page.instances[0]);const originalBinding=f.service.conversationState(p.id,{pageId:page.id}).editing.current;
 const session=(await s.call('/api/codex/binding')).sessionToken,body={requestId:'before-project-change',text:'把原稿改为旧请求结果',context:{projectId:p.id,pageId:page.id,instanceId:target.id,inputRevision:p.revision,targetSnapshot:target}};
 assert.equal((await s.call('/api/codex/requests',body,{'X-LayerScene-Session':session})).status,202);for(let i=0;i<100&&f.envelopes.length<1;i++)await new Promise(r=>setTimeout(r,10));const envelope=f.envelopes[0];assert.equal(envelope.targetThreadId,f.originalEditing);
 for(let i=0;i<100;i++){if((await s.call(`/api/projects/${p.id}`)).instanceEditing.requests[0].status==='unknown')break;await new Promise(r=>setTimeout(r,5));}assert.equal((await s.call(`/api/projects/${p.id}`)).instanceEditing.requests[0].status,'unknown');
 await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview');assert.equal(preview.change.inFlight[0].requestId,body.requestId);assert.equal((await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest})).status,200);assert.equal(f.envelopes.length,1);
 assert.equal((await s.call(`/api/projects/${p.id}/conversations/preflight`,{role:'editing',pageId:page.id})).conversationWait.reason,'role-binding-required');
 await s.call(`/api/projects/${p.id}/text/${target.id}`,{pageId:page.id,content:'更换后保留的新编辑'});await s.call(`/api/projects/${p.id}/save`,{});
 const cold=new ProjectService(f.service.root);await cold.open(p.id);const next=await f.start(cold),event={requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'原聊天迟到结果',source:{host:'local',interface:'受控外部宿主',responseId:envelope.requestId},result:{projectId:p.id,pageId:page.id,instanceId:target.id,inputRevision:envelope.context.inputRevision,targetVersion:envelope.context.targetVersion,commands:[{type:'updateText',changes:{content:'旧请求结果'}}]}};
 const result=await next.call(`/api/codex/callback/${envelope.requestId}`,event,{Authorization:'Bearer '+envelope.callback.token});assert.equal(result.status,200);assert.equal(result.application.status,'conflict');assert.equal(result.targetThreadId,f.originalEditing);assert.equal(result.conversation.bindingGeneration,originalBinding.id);assert.equal(result.conversation.codexProjectId,'original-project');assert.equal((await next.call(`/api/projects/${p.id}`)).pages[0].instances[0].content,'更换后保留的新编辑');
 const newSession=(await next.call('/api/codex/binding')).sessionToken;assert.equal((await next.call('/api/codex/requests',body,{'X-LayerScene-Session':newSession})).targetThreadId,f.originalEditing);assert.equal(f.envelopes.length,1);
 const newEditing='00000000-0000-0000-0000-000000000084';await cold.bindConversation(p.id,{actor:'user',role:'editing',pageId:page.id,operationId:'explicit-new-role',evidence:'用户明确关联的新项目编辑聊天',binding:{host:'local',projectId:'new-project',threadId:newEditing,title:'新项目编辑'}});assert.equal(f.envelopes.length,1);
 const current=(await next.call(`/api/projects/${p.id}`)),newInput={requestId:'after-project-change',text:'新业务单独开始',context:{projectId:p.id,pageId:page.id,instanceId:target.id,inputRevision:current.revision,targetSnapshot:current.pages[0].instances[0]}};assert.equal((await next.call('/api/codex/requests',newInput,{'X-LayerScene-Session':newSession})).status,202);for(let i=0;i<100&&f.envelopes.length<2;i++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].targetThreadId,newEditing);assert.equal(f.envelopes[1].conversation.codexProjectId,'new-project');assert.notEqual(f.envelopes[1].conversation.bindingGeneration,originalBinding.id);const latest=f.envelopes[1];for(let i=0;i<100;i++){if((await next.call(`/api/projects/${p.id}`)).instanceEditing.requests.find(r=>r.requestId===latest.requestId).status==='unknown')break;await new Promise(r=>setTimeout(r,5));}const finalReturn=await next.call(`/api/codex/callback/${latest.requestId}`,{...event,requestId:latest.requestId,targetThreadId:latest.targetThreadId,result:{...event.result,inputRevision:latest.context.inputRevision,targetVersion:latest.context.targetVersion}},{Authorization:'Bearer '+latest.callback.token});assert.equal(finalReturn.status,200,JSON.stringify(finalReturn));
});

test('项目更换界面显示身份核验失败，可取消并返回原界面保留输入及原归属',async t=>{
 const f=await setup(t,{verify:false}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>editor.dispose());editor.$('#codex-instruction').value='失败后保留的要求';await editor.click('#conversation-button');await editor.click('#conversation-change-project');await editor.click('#conversation-change-project');const r=await f.returned(s);assert.equal((await r.send()).status,503);await editor.click('#conversation-change-check');assert.match(editor.$('#conversation-change-status').textContent,/缺少.*可信.*核验契约/);assert.equal(editor.$('#conversation-change-confirm').hidden,true);await editor.click('#conversation-change-cancel');assert.match(editor.$('#conversation-change-status').textContent,/已停止/);await editor.click('#conversation-back');assert.equal(editor.$('#conversation-workbench').hidden,true);assert.equal(editor.$('#codex-instruction').value,'失败后保留的要求');assert.equal(f.service.conversationState(f.p.id).codexProject.projectId,'original-project');assert.equal(f.opened.length,1);
});


test('候选写盘期间客户端可信身份改变时保全原绑定与候选，提交前同步拒绝旧连接代次',async t=>{
 let identity='controlled-original-client';const executable=join(tmpdir(),'controlled-Codex.exe'),clientOptions={discover:async()=>executable,inspectProgram:async path=>({executable:path,identity,version:'1.2.3',reachable:true,compatible:true,capabilities:{open:{status:'verified',detail:'受控客户端打开边界'}}})};
 const gate=delayedFileWrite(),f=await setup(t,{projectFileIO:gate.io,clientOptions}),s=await f.start();assert.equal((await s.call('/api/client-connection/program',{executable})).generation,1);await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s);await r.send();const preview=await s.call(f.path+'/preview');gate.arm();
 const changing=s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest});t.after(()=>gate.release());await Promise.race([gate.arrived,changing.then(()=>assert.fail('候选没有经过受控文件边界'))]);identity='controlled-new-client';assert.equal((await s.call('/api/client-connection/program',{executable})).generation,2);gate.release();const result=await changing;assert.equal(result.operation.state,'pending-save');assert.match(result.operation.message,/连接代次已变化/);assert.equal(result.project.conversationBindings.codexProject.projectId,'original-project');assert.equal(result.project.conversationBindings.planning.current.threadId,'original-planning');
 assert.equal((await s.call(f.path+'/confirm',{confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest})).status,409);
});

test('更换项目停止页面等待后迟到打开响应只更新原候选，保留输入且不重开或执行业务',async t=>{
 const f=await setup(t),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>editor.dispose());editor.$('#codex-instruction').value='停止等待保留的要求';await editor.click('#conversation-button');await editor.click('#conversation-change-project');const gate=editor.delayNextResponse({path:f.path+'/begin'}),opening=editor.click('#conversation-change-project');await gate.arrived;await editor.click('#conversation-stop-wait');gate.release();await opening;await editor.poll();assert.match(editor.$('#conversation-status').textContent,/已停止当前页面等待/);assert.equal(f.opened.length,1);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'original-project');await editor.click('#conversation-back');assert.equal(editor.$('#codex-instruction').value,'停止等待保留的要求');assert.equal(f.service.current(f.p.id).instanceEditing,undefined);
});

test('原生候选回写后移出项目时确认保留原归属，恢复原身份后仅保存同一更换结果',async t=>{
 let native;const f=await setup(t,{identityVerifier:input=>native.verifyIdentity(input),openClient:async()=>{throw Error('受控链接未关联');}}),home=join(f.root,'native-codex');await mkdir(home);
 const indexPath=join(home,'state_5.sqlite'),index=new DatabaseSync(indexPath);
 index.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 index.prepare('INSERT INTO projects VALUES(?,?)').run('native-candidate-project','候选项目');
 index.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('native-candidate-project',f.root,0);
 index.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run(f.candidatePlanning,'native-candidate-project',f.root,0,'候选主聊天');index.close();
 await writeFile(join(home,'.codex-global-state.json'),JSON.stringify({'app-server-project-id-by-legacy-project-id-by-host':{['local:'+home]:{'new-project':'native-candidate-project'}}}));
 const historyPath=join(home,'thread_history_1.sqlite'),history=new DatabaseSync(historyPath);
 history.exec('CREATE TABLE thread_items(thread_id TEXT,item_id TEXT,turn_id TEXT,created_at_ms INTEGER,item_type TEXT,item_json TEXT,rollout_ordinal INTEGER)');history.close();
 native=createLocalCodexIdentity({codexHome:home});const s=await f.start(),before=(await s.call(`/api/projects/${f.p.id}`));
 const opened=await s.call(f.path+'/begin',{confirmed:true,kind:'project-change'});const r=await f.returned(s,{threadId:f.candidatePlanning,projectId:'new-project'});
 assert.equal(opened.operation.state,'open-failed');assert.equal(opened.operation.handoff.operationId,r.order.id);assert.equal(opened.operation.handoff.digest,r.order.digest);assert.equal(opened.operation.handoff.prompt,new URL(f.opened[0]).searchParams.get('prompt'));
 assert.equal((await r.send()).status,403);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'original-project');
 const received=new DatabaseSync(historyPath);received.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run(f.candidatePlanning,'candidate-user-message','candidate-turn',Date.now(),'userMessage',JSON.stringify({content:`初始化 ${r.order.id} ${r.order.digest}`}),1);received.close();
 const receivedCandidate=await r.send();assert.equal(receivedCandidate.operation.state,'awaiting-confirmation');assert.equal(receivedCandidate.operation.id,r.order.id);assert.equal(receivedCandidate.operation.handoff,null);assert.equal(receivedCandidate.project.conversationBindings.codexProject.projectId,'original-project');const preview=await s.call(f.path+'/preview');assert.equal(preview.change.candidate.projectId,'new-project');
 const move=projectId=>{const db=new DatabaseSync(indexPath);db.prepare('UPDATE threads SET project_id = ? WHERE id = ?').run(projectId,f.candidatePlanning);db.close();};
 move('other-native-project');
 const input={confirmed:true,orderId:r.order.id,confirmationDigest:preview.change.confirmationDigest},rejected=await s.call(f.path+'/confirm',input);
 assert.equal(rejected.status,403);assert.match(rejected.error,/候选.*身份.*变化|候选.*核验/);
 const preserved=await s.call(`/api/projects/${f.p.id}`);assert.deepEqual(preserved.conversationBindings,before.conversationBindings);assert.deepEqual(preserved.pages,before.pages);
 move('native-candidate-project');const saved=await s.call(f.path+'/confirm',input);assert.equal(saved.operation.state,'bound');assert.equal(saved.project.conversationBindings.codexProject.projectId,'new-project');assert.equal(saved.project.conversationBindings.planning.current.threadId,f.candidatePlanning);
 const cold=new ProjectService(f.service.root);await cold.open(f.p.id);const reopened=await f.start(cold);assert.equal((await reopened.call(f.path)).project.conversationBindings.projectHistory[0].codexProject.projectId,'original-project');assert.equal(f.opened.length,1);
});
