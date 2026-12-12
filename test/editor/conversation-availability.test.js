import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {DatabaseSync} from 'node:sqlite';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';

async function fixture(t,verifyAvailability){
 const root=await mkdtemp(join(tmpdir(),'ls-chat-availability-')),service=new ProjectService(root),p=await service.create({name:'持续编辑',width:64,height:64}),envelopes=[],proofs=new Map();
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 await service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'initial',evidence:'受控真实宿主',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000061',title:'规划'}});
 const start=async(active=service,connectionGeneration='generation-1')=>{
  const running=await startTestServer(()=>createEditorServer({root,service:active,codex:{routing:true,verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),verifyAvailability,connectionGeneration,knownConnectionGeneration:()=>typeof connectionGeneration==='function'?connectionGeneration():connectionGeneration,transport:{async submit(e){envelopes.push(e);return {receipt:'queued'};}},checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified'}]))},bindingOptions:{privateDirectory:join(root,'.private'),verifyIdentity:async({proof})=>proofs.get(proof)}}));
  t.after(()=>new Promise(resolve=>{running.server.closeAllConnections();running.server.close(resolve);}));
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body)=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};
  return {...running,call};
 };
 t.after(()=>rm(root,{recursive:true,force:true}));return {root,service,p,start,envelopes,proofs,path:`/api/projects/${p.id}/conversations/availability`};
}

test('已保存绑定待真实核验，明确删除证据独立持久化并在重开后重新核验',async t=>{
 let status='deleted';const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status,connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start();
 assert.equal((await s.call(f.path+'?role=planning')).availability.status,'unknown');
 const checked=await s.call(f.path,{role:'planning'});assert.equal(checked.status,200);assert.equal(checked.availability.status,'deleted');assert.ok(checked.availability.checkedAt);assert.equal(checked.ready,false);
 const cold=new ProjectService(f.root);await cold.open(f.p.id);const reopened=await f.start(cold,'generation-2'),state=await reopened.call(f.path+'?role=planning');
 assert.equal(state.availability.status,'unknown');assert.equal(state.availability.lastKnownStatus,'deleted');assert.ok(state.availability.checkedAt);assert.equal(cold.conversationState(f.p.id).planning.current.threadId,'00000000-0000-0000-0000-000000000061');
 status='available';assert.equal((await reopened.call(f.path,{role:'planning'})).ready,true);
});

test('归档、移出项目、不可达及未知按宿主证据分别呈现，异常和HTTP自报不能推定删除',async t=>{
 let evidence;const f=await fixture(t,async({binding,connectionGeneration})=>{if(evidence==='throw')throw new Error('timeout');return {host:binding.host,threadId:binding.threadId,projectId:binding.projectId,connectionGeneration,checkedAt:new Date().toISOString(),...evidence};}),s=await f.start();
 for(const [input,expected] of [[{status:'archived'},'archived'],[{status:'available',projectId:'other-project'},'moved'],[{status:'unreachable'},'unreachable'],[{status:'deleted',host:'another-host'},'unknown'],['throw','unknown'],[{},'unknown']]){
  evidence=input;const r=await s.call(f.path,{role:'planning',status:'deleted',host:'local'});assert.equal(r.availability.status,expected);assert.equal(r.ready,false);
 }
});

test('原生索引确认聊天移到其他项目时显示移出，原绑定和其他职责保持',async t=>{
 let native;const f=await fixture(t,context=>native.verifyAvailability(context)),home=join(f.root,'native');await mkdir(home);
 await writeFile(join(home,'.codex-global-state.json'),'{}');
 const state=new DatabaseSync(join(home,'state_5.sqlite'));
 state.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 const original=f.service.conversationState(f.p.id).planning.current;
 state.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run(original.threadId,'native-project','E:\\LayerScene',0,'原主聊天');
 for(const id of ['native-project','other-project']){state.prepare('INSERT INTO projects VALUES(?,?)').run(id,id);state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run(id,'E:\\LayerScene',0);}
 state.close();native=createLocalCodexIdentity({codexHome:home});const s=await f.start(),before=f.service.conversationState(f.p.id);
 assert.equal((await s.call(f.path,{role:'planning'})).availability.status,'available');
 const moved=new DatabaseSync(join(home,'state_5.sqlite'));moved.prepare('UPDATE threads SET project_id=? WHERE id=?').run('other-project',original.threadId);moved.close();
 const result=await s.call(f.path,{role:'planning'});assert.equal(result.availability.status,'moved');assert.equal(result.ready,false);assert.match(result.availability.message,/移出/);
 const cold=new ProjectService(f.root);await cold.open(f.p.id);const reopened=await f.start(cold,'generation-2'),cached=await reopened.call(f.path+'?role=planning');
 assert.equal(cached.availability.status,'unknown');assert.equal(cached.availability.lastKnownStatus,'moved');assert.equal((await reopened.call(f.path,{role:'planning'})).availability.status,'moved');
 const missing=new DatabaseSync(join(home,'state_5.sqlite'));missing.prepare('DELETE FROM threads WHERE id=?').run(original.threadId);missing.close();
 assert.equal((await reopened.call(f.path,{role:'planning'})).availability.status,'unknown','仅本机索引缺项不能证明真实聊天已删除');
 assert.deepEqual(f.service.conversationState(f.p.id),before);assert.equal(f.envelopes.length,0);
});

test('核验入口显示失效原因和时间，核对原连接单及返回画布保留原输入',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'archived',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='保留的局部修改';await page.click('#conversation-button');
 assert.match(page.$('#conversation-planning-availability').textContent,/待核对.*尚未核验/);
 await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/已归档.*最后核验：\d{4}-/);
 await page.click('#conversation-binding-check');assert.match(page.$('#conversation-planning-availability').textContent,/已归档/);
 await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(page.$('#codex-instruction').value,'保留的局部修改');
});

test('初次连接读取期间核验聊天，读取结束后保留真实不可达状态和核验时间',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'unreachable',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='原输入保持';const delayed=page.delayNextResponse({path:`/api/projects/${f.p.id}/manual-binding`,method:'GET'}),opening=page.$('#conversation-button').onclick();await delayed.arrived;
 try{await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);}
 finally{delayed.release();await opening;}
 assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);
 assert.equal(f.envelopes.length,0);await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(page.$('#codex-instruction').value,'原输入保持');
});

test('初次聊天状态晚于新核验返回，界面保持新状态而不恢复旧快照',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'unreachable',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 const delayed=page.delayNextResponse({path:`/api/projects/${f.p.id}/conversations?editorContext=1&pageId=${f.p.pages[0].id}`,method:'GET'}),opening=page.$('#conversation-button').onclick();await delayed.arrived;
 try{await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达/);}
 finally{delayed.release();await opening;}
 assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);assert.equal(f.envelopes.length,0);
 await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('跨工程后原核验晚到，当前工程最新聊天读取仍显示真实结果',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'archived',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start();
 const other=await f.service.create({name:'当前工程',width:64,height:64});
 await f.service.selectCodexProject(other.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 await f.service.bindConversation(other.id,{actor:'user',role:'planning',operationId:'other-initial',evidence:'受控真实宿主',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000065',title:'当前规划'}});
 const page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 const original=page.delayNextResponse({path:f.path}),checking=page.$('#conversation-planning-check').onclick();await original.arrived;
 await page.returnToProjects();await page.$('#projects').children.find(row=>row.children[0].textContent===other.name).children[1].onclick();await page.idle();
 await s.call(`/api/projects/${other.id}/conversations/availability`,{role:'planning'});
 const latest=page.delayNextResponse({path:`/api/projects/${other.id}/conversations?editorContext=1&pageId=${other.pages[0].id}`,method:'GET'}),opening=page.$('#conversation-button').onclick();await latest.arrived;
 const historical=page.delayNextResponse({path:`/api/projects/${f.p.id}/conversations?editorContext=1&pageId=${f.p.pages[0].id}`,method:'GET'});
 try{original.release();await historical.arrived;historical.release();await page.idle();}
 finally{original.release();historical.release();latest.release();await Promise.all([checking,opening]);}
 assert.match(page.$('#conversation-scope').textContent,/当前工程：当前工程/);
 assert.match(page.$('#conversation-planning-availability').textContent,/已归档.*最后核验：\d{4}-/);
 assert.equal(f.envelopes.length,0);await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('同工程同页面离开重开后，原面板核验晚到不回写新面板状态',async t=>{
 let status='archived';const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status,connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 page.$('#codex-instruction').value='重开后保留输入';const original=page.delayNextResponse({path:f.path}),checking=page.$('#conversation-planning-check').onclick();await original.arrived;await page.click('#conversation-back');
 const path=`/api/projects/${f.p.id}/conversations?editorContext=1&pageId=${f.p.pages[0].id}`,latest=page.delayNextResponse({path,method:'GET'}),opening=page.$('#conversation-button').onclick();await latest.arrived;
 status='unreachable';await s.call(f.path,{role:'planning'});const historical=page.delayNextResponse({path,method:'GET'});
 try{original.release();await historical.arrived;historical.release();await page.idle();}
 finally{original.release();historical.release();latest.release();await Promise.all([checking,opening]);}
 assert.match(page.$('#conversation-planning-availability').textContent,/已归档.*最后核验：\d{4}-/);
 assert.equal(f.envelopes.length,0);await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'重开后保留输入');
});

test('同工程跨页面后原核验晚到，当前页面最新聊天读取保持可见',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'unreachable',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start();
 await f.service.createPage(f.p.id,{operationId:'other-page',name:'当前页面',width:64,height:64});const other=f.service.current(f.p.id).pages[1];
 const page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 const original=page.delayNextResponse({path:f.path}),checking=page.$('#conversation-planning-check').onclick();await original.arrived;
 await page.$('#page-list').children.find(button=>button.dataset.pageId===other.id).onclick();await page.idle();
 const latest=page.delayNextResponse({path:`/api/projects/${f.p.id}/conversations?editorContext=1&pageId=${other.id}`,method:'GET'}),opening=page.$('#conversation-button').onclick();await latest.arrived;
 const historical=page.delayNextResponse({path:`/api/projects/${f.p.id}/conversations?editorContext=1&pageId=${f.p.pages[0].id}`,method:'GET'});
 try{original.release();await historical.arrived;historical.release();await page.idle();}
 finally{original.release();historical.release();latest.release();await Promise.all([checking,opening]);}
 assert.match(page.$('#conversation-scope').textContent,/当前界面：当前页面/);assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);
 assert.equal(f.envelopes.length,0);await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('同工程文字编辑快照刷新后，当前绑定最新显式核验状态与时间保持',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');await page.click('#conversation-planning-check');const checked=page.$('#conversation-planning-availability').textContent;assert.match(checked,/当前状态：可用.*最后核验：\d{4}-/);
 await page.click('#add-text');assert.equal(page.$('#conversation-planning-availability').textContent,checked);
 assert.equal(f.envelopes.length,0);await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('工程快照包含更换后的绑定时，原聊天核验状态失效并重新核验新聊天',async t=>{
 let status='available';const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status,connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/当前状态：可用/);
 const previous=f.service.conversationState(f.p.id).planning.current;
 await f.service.bindConversation(f.p.id,{actor:'user',role:'planning',operationId:'replacement',previousBindingId:previous.id,evidence:'受控真实宿主',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000066',title:'接续规划'}});
 await page.click('#add-text');assert.match(page.$('#conversation-planning-availability').textContent,/待核对.*尚未核验/);
 status='unreachable';await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);
 assert.deepEqual(f.service.conversationState(f.p.id).planning.history,[previous]);assert.equal(f.envelopes.length,0);
});

test('同范围两次显式核验读取乱序时，界面保持后发读取的真实状态',async t=>{
 let status='archived';const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status,connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 const earlier=page.delayNextResponse({path:`/api/projects/${f.p.id}/conversations?editorContext=1&pageId=${f.p.pages[0].id}`,method:'GET'}),checking=page.$('#conversation-planning-check').onclick();await earlier.arrived;
 try{status='unreachable';await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);}
 finally{earlier.release();await checking;}
 assert.match(page.$('#conversation-planning-availability').textContent,/暂时不可达.*最后核验：\d{4}-/);assert.equal(f.envelopes.length,0);
});

test('失效规划聊天经本工程有效编辑聊天明确接续，旧任务保留且准备不派发新业务',async t=>{
 const old='00000000-0000-0000-0000-000000000061',replacement='00000000-0000-0000-0000-000000000063',editor='00000000-0000-0000-0000-000000000062';
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:binding.threadId===old?'deleted':'available',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),base=`/api/projects/${f.p.id}/conversations`,pageId=f.p.pages[0].id;
 await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',pageId,operationId:'editing',evidence:'受控有效编辑',binding:{host:'local',projectId:'native-project',threadId:editor,title:'编辑'}});
 const original=f.service.conversationState(f.p.id).planning.current,editingBefore=f.service.conversationState(f.p.id,{pageId}).editing;
 f.service.current(f.p.id).instanceEditing={requests:[{requestId:'historical',targetThreadId:old,status:'unknown',approval:{maxCalls:2},review:{accepted:true}}]};await f.service.save(f.p.id);const historical=structuredClone(f.service.current(f.p.id).instanceEditing);
 const blocked=await s.call(base+'/preflight',{role:'planning'});assert.equal(blocked.ready,false);assert.equal(blocked.availability.status,'deleted');assert.equal(blocked.conversationWait.reason,'chat-availability-required');
 assert.equal((await s.call(base+'/continue',{role:'planning',operationId:'recover-planning',previousBindingId:original.id,confirmed:true})).status,200);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.envelopes.length,1);const envelope=f.envelopes[0];assert.equal(envelope.targetThreadId,editor);
 const headers={authorization:'Bearer '+envelope.management.token,'content-type':'application/json'},send=async(action,body)=>{const response=await fetch(s.origin+envelope.management.url+'/'+action,{method:'POST',headers,body:JSON.stringify({inputDigest:envelope.management.inputDigest,...body})});return {status:response.status,...await response.json()};};
 const claim=await send('claim',{});assert.equal((await send('begin-create',{claimId:claim.claimId})).execute,true);
 f.proofs.set('native-replacement',{operationId:'recover-planning',digest:envelope.management.inputDigest,host:'local',projectId:'native-project',threadId:replacement});
 const result={thread:{threadId:replacement,hostId:'local',projectId:'native-project',title:'规划接续',role:'planning',workspaceId:f.p.id,interfaceId:null},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:replacement,hostId:'local'},proof:'native-replacement'};
 assert.equal((await send('result',{claimId:claim.claimId,status:'completed',result})).state,'bound');assert.equal((await send('result',{claimId:claim.claimId,status:'completed',result})).state,'bound');
 const state=f.service.conversationState(f.p.id,{pageId});assert.equal(state.planning.current.threadId,replacement);assert.deepEqual(state.planning.history,[original]);assert.deepEqual(state.editing,editingBefore);assert.deepEqual(f.service.current(f.p.id).instanceEditing,historical);assert.equal(f.envelopes.length,1);
 assert.equal((await s.call(base+'/preflight',{role:'planning'})).ready,true);assert.equal(f.envelopes.length,1);
});

for(const outcome of ['成功','明确失败','待核对'])test('更换聊天在按钮旁反馈确认、提交和'+outcome,async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start();
 const page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');
 page.$('#conversation-more').open=true;
 const original=f.service.conversationState(f.p.id).planning.current;
 const button='#conversation-planning-continue',feedback='#conversation-planning-change-feedback';
 await page.click(button);
 assert.equal(f.envelopes.length,0,'在面板内确认前不提交');
 assert.equal(page.$(button).textContent,'更换聊天');
 assert.equal(page.$('#conversation-planning-confirm-change').parentElement.hidden,false);
 await page.click('#conversation-planning-cancel-change');
 assert.equal(page.$('#conversation-planning-confirm-change').parentElement.hidden,true);
 await page.click(button);
 const response=page.delayNextResponse({path:`/api/projects/${f.p.id}/conversations/continue`});
 const change=page.click('#conversation-planning-confirm-change');
 await response.arrived;
 try{
  assert.match(page.$(feedback).textContent,/正在提交/);
  assert.equal(page.$(button).disabled,true);
  assert.equal(f.service.conversationState(f.p.id).planning.current.id,original.id);
 }finally{response.release();await change;}
 assert.match(page.$(feedback).textContent,/已提交|等待|正在创建/);
 const envelope=await page.waitFor(()=>f.envelopes[0],'原更换操作已投递');
 const send=async(action,body)=>{const r=await fetch(s.origin+envelope.management.url+'/'+action,{method:'POST',
  headers:{authorization:'Bearer '+envelope.management.token,'content-type':'application/json'},body:JSON.stringify({inputDigest:envelope.management.inputDigest,...body})});return r.json();};
 const claim=await send('claim',{});
 if(outcome==='成功'){
  const replacement='00000000-0000-0000-0000-000000000063';
  await send('begin-create',{claimId:claim.claimId});
  f.proofs.set('verified-replacement',{operationId:claim.request.operationId,digest:claim.inputDigest,host:'local',projectId:'native-project',threadId:replacement});
  assert.equal((await send('result',{claimId:claim.claimId,status:'completed',result:{
   thread:{threadId:replacement,hostId:'local',projectId:'native-project',title:'新主聊天',role:'planning',workspaceId:f.p.id,interfaceId:null},
   evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:replacement,hostId:'local'},proof:'verified-replacement',
  }})).state,'bound');
  await page.advanceTimers(1200);
  assert.match(page.$(feedback).textContent,/已更换为「新主聊天」/);
  assert.deepEqual(f.service.conversationState(f.p.id).planning.history,[original]);
 }else if(outcome==='明确失败'){
  assert.equal((await send('result',{claimId:claim.claimId,status:'failed',error:'Codex 未接受创建操作'})).state,'failed');
  await page.advanceTimers(1200);
  assert.match(page.$(feedback).textContent,/更换失败.*Codex 未接受创建操作/);
  assert.equal(page.$(button).disabled,false);
  assert.equal(f.service.conversationState(f.p.id).planning.current.id,original.id);
 }else{
  await page.advanceTimers(30000);
  assert.match(page.$(feedback).textContent,/仍未收到换绑结果/);
  await send('begin-create',{claimId:claim.claimId});
  assert.equal((await send('result',{claimId:claim.claimId,status:'unknown',error:'Codex 创建结果未知'})).state,'unknown');
  await page.click('#conversation-planning-check-change');
  assert.match(page.$(feedback).textContent,/已核对.*Codex 创建结果未知/);
  assert.equal(page.$(button).disabled,true);
  assert.equal(f.service.conversationState(f.p.id).planning.current.id,original.id);
 }
 assert.equal(f.envelopes.length,1);
 await page.click('#conversation-back');
 assert.equal(page.$('#conversation-workbench').hidden,true);
});

test('缺少具体聊天元数据时能力汇总已验证仍安全等待，不取得新的创建登记',async t=>{
 const f=await fixture(t),s=await f.start(),base=`/api/projects/${f.p.id}/conversations`;
 const r=await s.call(base+'/preflight',{role:'planning'});assert.equal(r.ready,false);assert.equal(r.availability.status,'unknown');
 assert.equal((await s.call(base+'/ensure',{role:'editing',pageId:f.p.pages[0].id,confirmed:true,operationId:'untrusted-manager'})).status,503);assert.equal(f.envelopes.length,0);assert.equal(f.service.conversationState(f.p.id,{pageId:f.p.pages[0].id}).editing.creations.length,0);
});

test('关联候选已归档时保留原绑定与原结果，恢复后核对同一操作才保存',async t=>{
 let archived=true;const candidate='00000000-0000-0000-0000-000000000064';
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:binding.threadId===candidate&&archived?'archived':'available',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),base=`/api/projects/${f.p.id}/conversations`,previous=f.service.conversationState(f.p.id).planning.current;
 await s.call(base+'/associate',{operationId:'associate-candidate',role:'planning',threadId:candidate,previousBindingId:previous.id});await new Promise(resolve=>setImmediate(resolve));const envelope=f.envelopes[0],headers={authorization:'Bearer '+envelope.management.token,'content-type':'application/json'};
 const send=async(action,body)=>{const response=await fetch(s.origin+envelope.management.url+'/'+action,{method:'POST',headers,body:JSON.stringify({inputDigest:envelope.management.inputDigest,...body})});return {status:response.status,...await response.json()};};
 const claim=await send('claim',{});assert.equal((await send('begin-initialize',{claimId:claim.claimId})).execute,true);f.proofs.set('native-candidate',{operationId:'associate-candidate',digest:envelope.management.inputDigest,host:'local',projectId:'native-project',threadId:candidate});
 const result={thread:{threadId:candidate,hostId:'local',projectId:'native-project',title:'候选规划',role:'planning',workspaceId:f.p.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'},proof:'native-candidate'};
 const rejected=await send('result',{claimId:claim.claimId,status:'completed',result});assert.equal(rejected.status,409);assert.equal(f.service.conversationState(f.p.id).planning.current.id,previous.id);
 archived=false;const recovered=await s.call(envelope.management.url);assert.equal(recovered.state,'bound');assert.equal(recovered.binding.threadId,candidate);assert.equal(f.envelopes.length,1);assert.deepEqual(f.service.conversationState(f.p.id).planning.history,[previous]);
});

test('项目与聊天每次打开仅核对一次绑定，显式复查与重新进入各自读取新身份',async t=>{
 const f=await fixture(t,async()=>({status:'unreachable'})),s=await f.start(),reads=[];
 s.server.on('request',req=>{if(req.method==='GET'&&req.url.endsWith('/manual-binding'))reads.push(req.url);});
 const page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 const path='/api/projects/'+f.p.id+'/manual-binding';
 assert.deepEqual(reads,[]);
 await page.click('#conversation-button');
 assert.deepEqual(reads,[path]);
 await page.click('#conversation-binding-check');
 assert.deepEqual(reads,[path,path]);
 await page.click('#conversation-back');
 await page.click('#conversation-button');
 assert.deepEqual(reads,[path,path,path]);
});
