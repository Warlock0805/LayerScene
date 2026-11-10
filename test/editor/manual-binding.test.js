import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {openDataLocation} from '../../src/editor/data-location.js';
import {runInNewContext} from 'node:vm';
import {projectMainConversation} from '../../public/editor/workspace-navigation.js';

// 页面模块的公开 DOM/HTTP 接缝；时钟独立于服务，定时器模拟浏览器的最大延迟。
async function timedWorkbench(editor,{project,api,now}){
 const timers=new Map();let sequence=0,current=project;
 class Clock extends Date {static now(){return now();}}
 const source=await readFile(new URL('../../public/editor/conversation-workbench.js',import.meta.url),'utf8');
 const create=runInNewContext(source.replace(/^import .*;\r?\n/gm,'').replace('export function ','function ')+'\ncreateConversationWorkbench',{document:editor.document,projectMainConversation,Date:Clock,structuredClone,setTimeout(fn,ms=0){const delay=ms>2147483647?1:ms;timers.set(++sequence,{fn,due:now()+delay});return sequence;},clearTimeout:id=>timers.delete(id)});
 const root=editor.document.createElement('section'),workbench=create({root,summary:editor.document.createElement('p'),api,getProject:()=>current,getPage:()=>current.pages[0],onBack(){},onMetadata(id,value){if(current.id===id&&value.project)current=value.project;}});workbench.render();
 return {root,workbench,$:selector=>root.querySelector(selector),click:async selector=>root.querySelector(selector).onclick(),switchProject(project){current=project;workbench.render();},async tick(){for(const [id,timer] of [...timers])if(timer.due<=now()&&timers.delete(id))await timer.fn();},delays:()=>[...timers.values()].map(timer=>timer.due-now())};
}

for(const clientState of ['open-failed','open-unknown'])test(`手动${clientState}原说明本地到期自动清空且不查询或重开原单`,async t=>{
 let now=Date.now(),calls=0,opens=0;const f=await setup(t,{now:()=>now,ttlMs:1000,openClient:async()=>{opens++;if(clientState==='open-failed')throw Error('受控失败');return {status:'unknown'};}}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 editor.$('#codex-instruction').value='原输入';const ui=await timedWorkbench(editor,{project:await s.call(`/api/projects/${f.project.id}`),now:()=>now,api:(...args)=>{calls++;return s.call(...args);}});
 await ui.click('#conversation-bind-project');await ui.click('#conversation-bind-project');assert.equal(ui.$('#conversation-binding-handoff').hidden,false);ui.$('#conversation-binding-handoff').open=true;
 await ui.click('#conversation-stop-wait');const before=calls;now+=1001;await ui.tick();
 assert.equal(ui.$('#conversation-binding-handoff').hidden,true);assert.equal(ui.$('#conversation-binding-handoff').open,false);assert.equal(ui.$('#conversation-binding-handoff-text').textContent,'');assert.match(ui.$('#conversation-binding-status').textContent,/已过期/);assert.equal(calls,before);assert.equal(opens,1);assert.equal(editor.$('#codex-instruction').value,'原输入');
});

for(const state of ['open-failed','open-unknown','candidate'])test(`更换项目${state}本地到期收起说明和候选确认且保留原项目`,async t=>{
 let now=Date.now(),calls=0,opens=0;const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity,now:()=>now,ttlMs:1000,openClient:async()=>{opens++;if(state==='open-unknown')return {status:'unknown'};throw Error('受控失败');}});await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'original-project',name:'原项目'});
 const s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());const ui=await timedWorkbench(editor,{project:await s.call(`/api/projects/${f.project.id}`),now:()=>now,api:(...args)=>{calls++;return s.call(...args);}});
 await ui.click('#conversation-change-project');await ui.click('#conversation-change-project');assert.equal(ui.$('#conversation-change-handoff').hidden,false);
 if(state==='candidate'){const r=await receiver(f,s);r.payload.proof=native.proof(r.order);assert.equal((await r.send()).operation.state,'awaiting-confirmation');await ui.click('#conversation-change-check');assert.equal(ui.$('#conversation-change-confirm').hidden,false);}
 await ui.click('#conversation-stop-wait');const before=calls;now+=1001;await ui.tick();assert.equal(ui.$('#conversation-change-handoff').hidden,true);assert.equal(ui.$('#conversation-change-handoff-text').textContent,'');assert.equal(ui.$('#conversation-change-confirm').hidden,true);assert.equal(ui.$('#conversation-change-impact').textContent,'');assert.match(ui.$('#conversation-change-status').textContent,/已过期/);assert.equal(calls,before);assert.equal(opens,1);assert.equal((await s.call(f.path)).project.conversationBindings.codexProject.projectId,'original-project');
});

for(const kind of ['binding','change'])test(`切换工程且新工程查询失败时清空${kind}原说明，旧到期回调不影响新工程`,async t=>{
 let now=Date.now();const f=await setup(t,{now:()=>now,ttlMs:1000,openClient:async()=>{throw Error('受控失败');}});await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'original-project',name:'原项目'});const other=await f.service.create({name:'新工程',width:64,height:64}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 const ui=await timedWorkbench(editor,{project:await s.call(`/api/projects/${f.project.id}`),now:()=>now,api:(path,...args)=>{if(path===`/api/projects/${other.id}/manual-binding`)throw Error('受控查询失败');return s.call(path,...args);}}),button=kind==='binding'?'#conversation-bind-project':'#conversation-change-project';await ui.click(button);await ui.click(button);assert.equal(ui.$(`#conversation-${kind}-handoff`).hidden,false);
 ui.workbench.close();ui.switchProject(other);await ui.workbench.open();assert.equal(ui.$(`#conversation-${kind}-handoff`).hidden,true);assert.equal(ui.$(`#conversation-${kind}-handoff-text`).textContent,'');const before=ui.$(`#conversation-${kind}-status`).textContent;now+=1001;await ui.tick();assert.equal(ui.$(`#conversation-${kind}-status`).textContent,before);
});

test('长有效期分段等待不会因浏览器定时器溢出提前收起原说明',async t=>{
 let now=Date.now();const f=await setup(t,{now:()=>now,ttlMs:2147484647,openClient:async()=>{throw Error('受控失败');}}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());const ui=await timedWorkbench(editor,{project:await s.call(`/api/projects/${f.project.id}`),now:()=>now,api:s.call});await ui.click('#conversation-bind-project');await ui.click('#conversation-bind-project');await ui.click('#conversation-stop-wait');
 now+=1;await ui.tick();assert.equal(ui.$('#conversation-binding-handoff').hidden,false);now+=2147483646;await ui.tick();assert.equal(ui.$('#conversation-binding-handoff').hidden,false);now+=999;await ui.tick();assert.equal(ui.$('#conversation-binding-handoff').hidden,false);now++;await ui.tick();assert.equal(ui.$('#conversation-binding-handoff').hidden,true);assert.equal(ui.$('#conversation-binding-handoff-text').textContent,'');
});

for(const kind of ['binding','change'])test(`取消${kind}后旧到期回调不清除后续明确新建的连接说明`,async t=>{
 let now=Date.now();const f=await setup(t,{now:()=>now,ttlMs:1000,openClient:async()=>{throw Error('受控失败');}});await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'original-project',name:'原项目'});const s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());const ui=await timedWorkbench(editor,{project:await s.call(`/api/projects/${f.project.id}`),now:()=>now,api:s.call}),button=kind==='binding'?'#conversation-bind-project':'#conversation-change-project';await ui.click(button);await ui.click(button);now+=500;await ui.click(`#conversation-${kind}-cancel`);assert.equal(ui.$(`#conversation-${kind}-handoff-text`).textContent,'');await ui.click(button);await ui.click(button);await ui.click('#conversation-stop-wait');const text=ui.$(`#conversation-${kind}-handoff-text`).textContent;now+=501;await ui.tick();assert.equal(ui.$(`#conversation-${kind}-handoff`).hidden,false);assert.equal(ui.$(`#conversation-${kind}-handoff-text`).textContent,text);now+=500;await ui.tick();assert.equal(ui.$(`#conversation-${kind}-handoff`).hidden,true);
});

async function setup(t,options={}){
 const base=await mkdtemp(join(tmpdir(),'ls-manual-binding-')),root=join(base,'projects'),privateDirectory=join(base,'private');
 const service=new ProjectService(root),project=await service.create({name:'绑定工程',width:512,height:512}),opened=[];
 const start=async(activeService=service)=>{
  const running=await startTestServer(()=>createEditorServer({root,service:activeService,bindingOptions:{privateDirectory,openClient:async url=>{opened.push(url);return {status:'opened'};},...options}}));
  t.after(()=>new Promise(resolve=>{running.server.closeAllConnections();running.server.close(resolve);}));
  const html=await(await fetch(running.origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body)=>{const response=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,...await response.json()};};
  return {...running,call};
 };
 t.after(()=>rm(base,{recursive:true,force:true}));
 return {base,root,privateDirectory,service,project,opened,start,path:`/api/projects/${project.id}/manual-binding`};
}

function trustedBoundary(){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 return {verifyIdentity:async({proof,challenge})=>{if(!proof||!verify(null,Buffer.from(JSON.stringify(proof.context)),publicKey,Buffer.from(proof.signature,'base64')))throw new Error('原生签名无效');if(proof.context.operationId!==challenge.operationId||proof.context.digest!==challenge.digest)throw new Error('签名不属于原操作');return proof.context;},proof:(order,overrides={})=>{const context={operationId:order.id,digest:order.digest,host:'controlled-native-host',projectId:'actual-project',projectName:'实际项目',threadId:'actual-planning-chat',threadTitle:'实际规划聊天',...overrides};return {context,signature:sign(null,Buffer.from(JSON.stringify(context)),privateKey).toString('base64')};}};
}
async function receiver(f,s,overrides={}){
 const state=await s.call(f.path),order=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',state.operation.id+'.json'),'utf8'));
 const payload={projectId:f.project.id,operationId:order.id,digest:order.digest,...overrides};
 return {order,payload,async send(body=payload){const response=await fetch(s.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify(body)});return {status:response.status,...await response.json()};}};
}

test('打开失败后可查看原连接单公开说明，原操作重查与重开服务不新建或再次打开',async t=>{
 let opens=0;const f=await setup(t,{openClient:async()=>{opens++;throw Error('受控系统链接未关联');}}),s=await f.start();
 const begun=await s.call(f.path+'/begin',{confirmed:true}),r=await receiver(f,s),handoff=begun.operation.handoff;
 assert.equal(begun.operation.state,'open-failed');assert.ok(handoff,'打开失败时提供原连接单转交说明');
 assert.deepEqual({path:handoff.path,digest:handoff.digest,projectId:handoff.projectId,projectName:handoff.projectName,operationId:handoff.operationId,createdAt:handoff.createdAt,expiresAt:handoff.expiresAt},{path:join(f.privateDirectory,'.connection-orders',r.order.id+'.json'),digest:r.order.digest,projectId:f.project.id,projectName:f.project.name,operationId:r.order.id,createdAt:r.order.createdAt,expiresAt:r.order.expiresAt});
 assert.ok(handoff.prompt.includes(handoff.path));assert.ok(handoff.prompt.includes(r.order.digest));assert.match(handoff.prompt,/仅初始化.*Unix 毫秒.*不要分析、制作或生成图片/);
 const publicText=JSON.stringify(begun.operation);assert.ok(!publicText.includes(r.order.callbackToken));assert.ok(!publicText.includes(r.order.callbackUrl));assert.doesNotMatch(publicText,/callbackToken|Bearer|authorization|summary|artifacts/);
 assert.deepEqual((await s.call(f.path)).operation.handoff,handoff);assert.deepEqual((await s.call(f.path+'/begin',{confirmed:true})).operation.handoff,handoff);
 const restarted=await f.start();assert.deepEqual((await restarted.call(f.path)).operation.handoff,handoff);assert.equal(opens,1);assert.equal((await restarted.call(f.path)).operation.id,r.order.id);
});

test('手动连接打开未知时可选取原说明，核验保存后收起说明且不自动投递业务',async t=>{
 const native=trustedBoundary();let opens=0;const f=await setup(t,{verifyIdentity:native.verifyIdentity,openClient:async()=>{opens++;return {status:'unknown'};}}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 editor.$('#codex-instruction').value='保留的本地要求';await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 const state=await s.call(f.path),details=editor.$('#conversation-binding-handoff');assert.ok(details,'原卡片应提供可展开的原连接说明');assert.equal(details.hidden,false);
 const text=editor.$('#conversation-binding-handoff-text').textContent;assert.ok(text.includes(state.operation.handoff.prompt));assert.ok(text.includes(f.project.id));assert.ok(text.includes(state.operation.id));assert.ok(text.includes(String(state.operation.expiresAt)));
 const r=await receiver(f,s);assert.ok(!text.includes(r.order.callbackToken));r.payload.proof=native.proof(r.order);assert.equal((await r.send()).bound,true);
 await editor.click('#conversation-binding-check');assert.equal(details.hidden,true);assert.equal(editor.$('#conversation-binding-handoff-text').textContent,'');assert.equal(opens,1);assert.equal(f.service.current(f.project.id).instanceEditing,undefined);
 await editor.click('#conversation-back');assert.equal(editor.$('#codex-instruction').value,'保留的本地要求');
});

test('工程绑定代次变化后原连接说明收起，原单仍保留供核对',async t=>{
 const f=await setup(t),s=await f.start(),begun=await s.call(f.path+'/begin',{confirmed:true});assert.ok(begun.operation.handoff);
 await f.service.selectCodexProject(f.project.id,{actor:'user',host:'changed-host',projectId:'changed-project',name:'新归属'});
 const state=await s.call(f.path);assert.equal(state.operation.id,begun.operation.id);assert.equal(state.operation.handoff,null);assert.equal(f.opened.length,1);
});

test('重开历史打开失败单时展示同原单转交说明与接续提示',async t=>{
 const f=await setup(t,{openClient:async()=>{throw Error('链接未关联');}}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);
 r.order.message='链接未关联。 可停止原连接单，修复客户端后再次两次点击绑定项目。';await writeFile(join(f.privateDirectory,'.connection-orders',r.order.id+'.json'),JSON.stringify(r.order));
 const restarted=await f.start(),state=await restarted.call(f.path);assert.equal(state.operation.id,r.order.id);assert.ok(state.operation.handoff);assert.match(state.operation.message,/原连接说明.*已打开的Codex/);assert.doesNotMatch(state.operation.message,/停止原连接单|再次两次点击/);
});

test('绑定入口先说明，再次点击保存连接单并只打开一次预填草稿，重开仍查询原单',async t=>{
 const f=await setup(t),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');
 assert.match(editor.$('#conversation-binding-status').textContent,/再次点击.*手动发送/);assert.equal(f.opened.length,0);
 await editor.poll();assert.match(editor.$('#conversation-binding-status').textContent,/再次点击.*手动发送/);
 await editor.click('#conversation-bind-project');
 assert.equal(f.opened.length,1);const url=new URL(f.opened[0]);assert.equal(url.protocol,'codex:');assert.equal(url.pathname,'/new');
 assert.match(url.searchParams.get('prompt'),/连接单.*SHA-256/);assert.doesNotMatch(f.opened[0],/Bearer|callbackToken/);
 const first=await s.call(f.path);assert.equal(first.operation.state,'awaiting-return');assert.equal(first.bound,false);
 assert.equal(first.operation.handoff.prompt,url.searchParams.get('prompt'));
 const order=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',first.operation.id+'.json'),'utf8'));
 assert.equal(order.summary.artifacts.schema,'layerscene-scoped-artifacts-v1');assert.equal(order.summary.artifacts.locations.project,f.service.directory(f.project.id));assert.ok(order.summary.artifacts.files.some(file=>file.relativePath==='AGENTS.md'&&file.path.endsWith('AGENTS.md')));
 await editor.click('#conversation-bind-project');assert.equal(f.opened.length,1);
 const next=await f.start(),recovered=await next.call(f.path);assert.equal(recovered.operation.id,first.operation.id);
 assert.deepEqual(f.service.conversationState(f.project.id).codexProject,null);
});

test('检查连接结果在原卡片明确显示核验能力缺口，重复检查不打开客户端',async t=>{
 const f=await setup(t),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 const original=(await s.call(f.path)).operation.id;
 await editor.click('#conversation-binding-check');
 const feedback=editor.$('#conversation-binding-check-feedback');
 assert.ok(feedback,'检查结果应直接显示在所点按钮附近');assert.equal(feedback.hidden,false);
 assert.match(feedback.textContent,/无法完成连接.*身份核验/);
 assert.match(editor.$('#conversation-selection-problem').textContent,/暂时无法绑定/);
 assert.doesNotMatch(feedback.textContent,/请.*手动发送|等待你/,'缺少核验能力时不能只要求用户继续等待或发送');
 await editor.click('#conversation-binding-check');assert.equal(f.opened.length,1);
 assert.equal((await s.call(f.path)).operation.id,original);assert.equal((await s.call(f.path)).bound,false);
});

test('日常刷新优先提示连接单过期并保留原单，明确取消后重新连接才打开新说明',async t=>{
 let now=Date.now();const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity,now:()=>now,ttlMs:100}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');const original=(await s.call(f.path)).operation.id;
 now+=101;await editor.advanceTimers(1200);const expired=await s.call(f.path);
 assert.equal(expired.operation.state,'awaiting-return');assert.equal(expired.operation.expired,true);assert.equal(expired.operation.resultReceived,false);
 assert.equal(expired.operation.handoff,null);assert.equal(editor.$('#conversation-binding-handoff').hidden,true);assert.equal(editor.$('#conversation-binding-handoff-text').textContent,'');
 assert.match(editor.$('#conversation-binding-status').textContent,/已过期.*取消.*重新连接/);assert.doesNotMatch(editor.$('#conversation-binding-status').textContent,/手动发送|等待核验结果/);
 assert.equal(editor.$('#conversation-bind-project').hidden,true);assert.equal(editor.$('#conversation-binding-cancel').hidden,false);
 await editor.click('#conversation-binding-check');assert.match(editor.$('#conversation-binding-check-feedback').textContent,/已过期.*取消.*重新连接/);await editor.poll();
 assert.equal((await s.call(f.path)).operation.id,original);assert.equal(f.opened.length,1);
 await editor.click('#conversation-binding-cancel');assert.equal((await s.call(f.path)).operation.state,'cancelled');assert.equal(editor.$('#conversation-bind-project').disabled,false);
 assert.equal((await s.call(f.path)).operation.handoff,null);
 await editor.click('#conversation-bind-project');assert.equal(f.opened.length,1);await editor.click('#conversation-bind-project');
 const next=await s.call(f.path);assert.notEqual(next.operation.id,original);assert.equal(next.operation.expired,false);assert.equal(f.opened.length,2);
});

test('检查连接结果区分未收到回写和检查请求失败，并恢复按钮',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 await editor.click('#conversation-binding-check');assert.match(editor.$('#conversation-binding-check-feedback').textContent,/尚未收到.*回写/);
 await new Promise(resolve=>{s.server.closeAllConnections();s.server.close(resolve);});
 await editor.click('#conversation-binding-check');assert.match(editor.$('#conversation-binding-check-feedback').textContent,/检查失败/);
 assert.equal(editor.$('#conversation-binding-check').disabled,false);assert.equal(f.opened.length,1);
});

test('检查连接请求超时明确结束等待，迟到响应不覆盖失败提示且可再次检查',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 const gate=editor.delayNextResponse({path:f.path,method:'GET'}),checking=editor.click('#conversation-binding-check');await gate.arrived;
 assert.equal(editor.$('#conversation-binding-check').disabled,true);assert.match(editor.$('#conversation-binding-check-feedback').textContent,/正在检查/);
 await editor.advanceTimers(15000);const feedback=editor.$('#conversation-binding-check-feedback');assert.match(feedback.textContent,/检查失败.*超时/);
 assert.equal(editor.$('#conversation-binding-check').disabled,false);gate.release();await checking;await editor.idle();assert.match(feedback.textContent,/检查失败.*超时/);
 await editor.click('#conversation-binding-check');assert.match(feedback.textContent,/尚未收到.*回写/);assert.equal(f.opened.length,1);
});

test('检查等待期间切换工程，旧结果不覆盖新工程提示或按钮状态',async t=>{
 const f=await setup(t),other=await f.service.create({name:'另一工程',width:320,height:320}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 const gate=editor.delayNextResponse({path:f.path,method:'GET'}),checking=editor.click('#conversation-binding-check');await gate.arrived;
 await editor.click('#home-button');const row=editor.$('#projects').children.find(n=>n.querySelector('span')?.textContent===other.name);await row.querySelector('button').onclick();await editor.idle();await editor.click('#project-onboarding-bind');
 gate.release();await checking;await editor.idle();
 assert.equal(editor.$('#project-title').textContent,other.name);assert.equal(editor.$('#conversation-binding-check-feedback').hidden,true);assert.equal(editor.$('#conversation-binding-check').disabled,false);assert.equal(f.opened.length,1);
});

test('实际接收侧受控签名核验后原子绑定项目与规划聊天，重复回写和返回不派发业务',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();
 const editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 editor.$('#codex-instruction').value='保留的修改要求';
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 const r=await receiver(f,s);r.payload.proof=native.proof(r.order);const bound=await r.send();
 assert.equal(bound.status,200);assert.equal(bound.bound,true);assert.equal(bound.project.conversationBindings.codexProject.name,'实际项目');assert.equal(bound.project.conversationBindings.planning.current.threadId,'actual-planning-chat');
 assert.equal((await r.send()).operation.id,r.order.id);assert.equal(f.opened.length,1);
 await editor.click('#conversation-binding-check');await editor.click('#conversation-back');
 assert.equal(editor.$('#codex-instruction').value,'保留的修改要求');assert.equal(editor.$('#conversation-workbench').hidden,true);
 const cold=new ProjectService(f.root);await cold.open(f.project.id);assert.equal(cold.conversationState(f.project.id).planning.current.threadId,'actual-planning-chat');
 assert.equal(f.service.current(f.project.id).instanceEditing,undefined);
});

test('失效规划聊天可两次点击手动接续，原绑定历史及业务记录保持',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});
 const initial=await receiver(f,s);initial.payload.proof=native.proof(initial.order);await initial.send();
 const previous=f.service.conversationState(f.project.id).planning.current;
 const editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());editor.$('#codex-instruction').value='接续后的新工作';
 await editor.click('#conversation-button');await editor.click('#conversation-planning-manual');assert.equal(f.opened.length,1);
 await editor.click('#conversation-planning-manual');assert.equal(f.opened.length,2);
 const next=await receiver(f,s);next.payload.proof=native.proof(next.order,{threadId:'replacement-planning'});
 assert.notEqual(next.order.id,initial.order.id);assert.equal(next.order.previousBindingId,previous.id);
 assert.equal(f.service.conversationState(f.project.id).planning.current.id,previous.id);
 const recovered=await next.send();assert.equal(recovered.status,200);assert.equal(recovered.bound,true);
 const slot=f.service.conversationState(f.project.id).planning;assert.equal(slot.current.threadId,'replacement-planning');assert.equal(slot.current.previousBindingId,previous.id);assert.deepEqual(slot.history,[previous]);
 assert.equal(f.service.current(f.project.id).instanceEditing,undefined);
 await editor.click('#conversation-back');assert.equal(editor.$('#codex-instruction').value,'接续后的新工作');
});

test('只有回写凭据和正文自报身份时拒绝绑定，提示可靠身份证据缺口',async t=>{
 const f=await setup(t),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});
 const r=await receiver(f,s,{host:'claimed-host',projectId:f.project.id,threadId:'claimed-thread',proof:{trusted:true}}),result=await r.send();
 assert.equal(result.status,503);assert.match(result.error,/可信.*核验契约/);
 const state=await s.call(f.path);assert.equal(state.bound,false);assert.equal(state.operation.state,'identity-unavailable');assert.equal(state.project.conversationBindings.codexProject,null);
});

test('原生身份无法核验时保留原连接单并显示核验未通过，重复检查不要求重发',async t=>{
 const f=await setup(t,{verifyIdentity:async()=>null}),s=await f.start(),editor=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');await editor.click('#conversation-bind-project');
 const r=await receiver(f,s,{proof:{threadId:'unverified-thread',projectId:'unverified-project'}});
 assert.equal((await r.send()).status,403);
 const state=await s.call(f.path);assert.equal(state.operation.id,r.order.id);assert.equal(state.operation.state,'identity-rejected');assert.equal(state.bound,false);assert.equal(state.project.conversationBindings.codexProject,null);
 await editor.click('#conversation-binding-check');const feedback=editor.$('#conversation-binding-check-feedback').textContent;
 assert.match(feedback,/身份.*核验|核验.*身份/);assert.doesNotMatch(feedback,/尚未收到.*回写|请先确认.*手动发送/);
 await editor.click('#conversation-binding-check');assert.equal(f.opened.length,1);assert.equal((await s.call(f.path)).operation.id,r.order.id);
 const restarted=await f.start();assert.equal((await restarted.call(f.path)).operation.state,'identity-rejected');assert.equal((await restarted.call(f.path+'/begin',{confirmed:true})).operation.id,r.order.id);assert.equal(f.opened.length,1);
});

test('停止连接单后晚到可信回写只保留原结果而不能绑定',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);r.payload.proof=native.proof(r.order);
 await s.call(f.path+'/cancel',{});const result=await r.send();assert.equal(result.status,409);assert.equal((await s.call(f.path)).bound,false);
});

test('工程保存失败保全已核验结果，冷重开仅保存原结果且不再打开或核验外部',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);r.payload.proof=native.proof(r.order);
 const path=join(f.service.directory(f.project.id),'project.json'),saved=path+'.saved';await rename(path,saved);await mkdir(path);
 const result=await r.send();assert.equal(result.status,200);assert.equal(result.operation.state,'pending-save');assert.equal(result.bound,false);assert.equal(result.project.conversationBindings.codexProject,null);
 await rm(path,{recursive:true});await rename(saved,path);
 const cold=new ProjectService(f.root);await cold.open(f.project.id);const next=await f.start(cold),retry=await next.call(f.path+'/retry',{});
 assert.equal(retry.bound,true);assert.equal(retry.operation.id,r.order.id);assert.equal(retry.project.conversationBindings.planning.current.threadId,'actual-planning-chat');assert.equal(f.opened.length,1);
 assert.equal((await next.call(f.path+'/retry',{})).operation.state,'bound');
});

test('跨工程、过期、旧绑定代次及变更后的重复回写均拒绝覆盖当前归属',async t=>{
 const native=trustedBoundary();let now=1000;const f=await setup(t,{verifyIdentity:native.verifyIdentity,now:()=>now,ttlMs:100}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);r.payload.proof=native.proof(r.order);
 const other=await f.service.create({name:'另一个工程',width:64,height:64});assert.equal((await r.send({...r.payload,projectId:other.id})).status,409);assert.equal((await s.call(f.path)).bound,false);
 now=1101;assert.equal((await r.send()).status,409);assert.equal((await s.call(f.path)).operation.state,'expired');
 now=1200;await s.call(f.path+'/begin',{confirmed:true});const next=await receiver(f,s);next.payload.proof=native.proof(next.order);
 await f.service.selectCodexProject(f.project.id,{host:'different-host',projectId:'changed-project',name:'变更归属',actor:'user'});
 assert.equal((await next.send()).status,409);assert.equal(f.service.conversationState(f.project.id).codexProject.name,'变更归属');assert.equal(f.service.conversationState(f.project.id).planning.current,null);
});

test('待保存结果不能被停止或新连接单替换',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);r.payload.proof=native.proof(r.order);
 const path=join(f.service.directory(f.project.id),'project.json'),saved=path+'.saved';await rename(path,saved);await mkdir(path);await r.send();
 assert.equal((await s.call(f.path+'/cancel',{})).status,409);
 assert.equal((await s.call(f.path+'/begin',{confirmed:true})).operation.id,r.order.id);
 await rm(path,{recursive:true});await rename(saved,path);assert.equal((await s.call(f.path+'/retry',{})).bound,true);assert.equal(f.opened.length,1);
});

test('待回写连接单阻止数据目录迁移，停止后可核对迁移且工程副本没有连接单',async t=>{
 const base=await mkdtemp(join(tmpdir(),'ls-binding-migration-'));t.after(()=>rm(base,{recursive:true,force:true}));
 const location=await openDataLocation({env:{LOCALAPPDATA:base},platform:'win32',userHome:base,installationRoot:join(base,'程序')});
 const service=new ProjectService(location.root),project=await service.create({name:'迁移保护',width:64,height:64});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:location.root,service,dataLocation:location,bindingOptions:{openClient:async()=>({status:'opened'})}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],call=async(path,body)=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,...await response.json()};};
 const path=`/api/projects/${project.id}/manual-binding`,target=join(base,'目标');await call(path+'/begin',{confirmed:true});
 assert.equal((await call('/api/data-location/migration/inspect',{directory:target})).status,409);
 const archive=await service.backupProject(project.id),destination=new ProjectService(join(base,'副本'));const {project:copy}=await destination.importProject({archive});
 assert.equal(destination.conversationState(copy.id).planning.current,null);assert.equal(JSON.stringify(archive).includes('callbackToken'),false);assert.equal(JSON.stringify(archive).includes('.connection-orders'),false);
 await call(path+'/cancel',{});assert.equal((await call('/api/data-location/migration/inspect',{directory:target})).status,200);
});

test('独立副本保留历史来源但不能接管来源规划聊天',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);r.payload.proof=native.proof(r.order);await r.send();
 const archive=await f.service.backupProject(f.project.id),destination=new ProjectService(join(f.base,'copy')),{project}=await destination.importProject({archive});
 const next=await f.start(destination),path=`/api/projects/${project.id}/manual-binding`;await next.call(path+'/begin',{confirmed:true});
 const state=await next.call(path),order=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',state.operation.id+'.json'),'utf8'));
 const result=await fetch(next.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:project.id,operationId:order.id,digest:order.digest,proof:native.proof(order)})});
 assert.equal(result.status,409);assert.equal((await next.call(path)).bound,false);
});

test('客户端打开结果未知只核对同一连接单，不宣称预填成功或循环打开',async t=>{
 let calls=0;const f=await setup(t,{openClient:async()=>{calls++;return {status:'unknown'};}}),s=await f.start();const first=await s.call(f.path+'/begin',{confirmed:true});
 assert.equal(first.operation.state,'open-unknown');assert.equal(first.bound,false);assert.match(first.operation.message,/未知/);
 assert.equal((await s.call(f.path+'/begin',{confirmed:true})).operation.id,first.operation.id);assert.equal(calls,1);
});

test('回写签名篡改、错误凭据及冲突结果不能产生或覆盖绑定',async t=>{
 const native=trustedBoundary(),f=await setup(t,{verifyIdentity:native.verifyIdentity}),s=await f.start();await s.call(f.path+'/begin',{confirmed:true});const r=await receiver(f,s);r.payload.proof=native.proof(r.order);
 const forged=structuredClone(r.payload);forged.proof.context.threadId='message-claimed-thread';assert.equal((await r.send(forged)).status,403);assert.equal((await s.call(f.path)).bound,false);
 const response=await fetch(s.origin+`/api/manual-binding/${r.order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer wrong-token'},body:JSON.stringify(r.payload)});assert.equal(response.status,403);
 assert.equal((await r.send()).bound,true);assert.equal((await r.send({...r.payload,extra:'conflicting-return'})).status,409);assert.equal((await s.call(f.path)).project.conversationBindings.planning.current.threadId,'actual-planning-chat');
});

test('已有规划聊天记录独立显示待核对，不能代替本次可信绑定核验',async t=>{
 const f=await setup(t),s=await f.start();await f.service.selectCodexProject(f.project.id,{host:'local',projectId:'legacy-project',name:'已有项目',actor:'user'});
 await f.service.bindConversation(f.project.id,{role:'planning',operationId:'legacy-binding',actor:'user',evidence:'已有记录',binding:{host:'local',projectId:'legacy-project',threadId:'legacy-thread',title:'原规划聊天'}});
 const state=await s.call(f.path);assert.equal(state.bound,false);assert.equal(state.savedBinding,true);assert.equal(state.bindingStatus,'saved-unverified');assert.match(state.message,/已保存.*待核对/);
});
