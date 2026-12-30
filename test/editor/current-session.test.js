import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile,rename,readdir,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {DatabaseSync} from 'node:sqlite';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';
import {execFile,spawn} from 'node:child_process';
import {EventEmitter,once} from 'node:events';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {createBridge} from '../../src/bridge/server.js';
import {createCurrentSessionDelivery} from '../../src/bridge/current-session-delivery.js';
import {wakeClaimExecution} from '../../src/bridge/diagnostic-loader.js';
import {routedRequestStore} from '../../src/editor/routed-request-store.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {labeledPng} from '../../test-support/labeled-png.js';

const currentThread='00000000-0000-0000-0000-000000000152';
test('旧工程从活动挑战的原生事件恢复连接，保留待续期挑战及原交付，冷重开后仍可延续',async t=>{
 let clock=Date.now();
 const projectFixture=await formalStyleFixture(t);
 const f=await nativeFixture(t,{projectFixture,continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:verifiedBusinessHost});
 const initial=await begin(f);await f.open(initial.operation);const connected=await complete(f);
 const reused=await f.call(f.base+'/reuse',{confirmed:true,role:'planning'});
 const projectPath=`/api/projects/${f.project.id}`;
 const diagnosis=await f.call(projectPath+'/conversations/diagnostics',{confirmed:true,role:'editing',operationId:'legacy-original-request'});
 clock+=30001;
 const input={confirmed:true,operationId:'current-open'};
 const active=await f.call(f.base+'/renew-begin',input);await f.open(active.operation);
 assert.equal((await f.call(f.base+'/renew-complete',{...input,threadId:currentThread})).httpStatus,200);
 clock+=10000;
 const pending=await f.call(f.base+'/renew-begin',input);
 const statusPath=f.base+'/status?operationId=current-open';
 const before=await f.call(statusPath),projectBefore=await f.call(projectPath);
 assert.equal(before.delivery.deliveries[0].requestId,diagnosis.operation.operationId);
 const recordPath=join(f.sessionDirectory,createHash('sha256').update(input.operationId).digest('hex')+'.json');
 await f.close();
 // 旧版本替换待续期记录后，只留下活动挑战、首次身份和新的待续期挑战。
 const legacy=JSON.parse(await readFile(recordPath,'utf8'));
 delete legacy.activeIdentity;
 await writeFile(recordPath,JSON.stringify(legacy));
 clock+=50001;
 const reopened=await f.reopen();
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:reopened.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#conversation-button');await page.click('#conversation-editing-preflight');
 assert.match(page.$('#conversation-status').textContent,/当前聊天连接时效：已验证/);
 const preflight=(editor,role)=>editor.call(projectPath+'/conversations/preflight',{role});
 const editing=await preflight(reopened,'editing'),planning=await preflight(reopened,'planning');
 assert.equal(editing.currentSession.verified,true,JSON.stringify(editing.currentSession));
 assert.equal(planning.currentSession.verified,true,JSON.stringify(planning.currentSession));
 assert.equal(editing.binding.id,connected.operation.binding.id);
 assert.equal(planning.binding.id,reused.operation.binding.id);
 assert.equal(editing.currentSession.operationId,'current-open');
 assert.equal(planning.currentSession.operationId,'current-open');
 const after=await reopened.call(statusPath);
 assert.equal(after.operation.expiresAt,clock+60000);
 assert.deepEqual(after.delivery.deliveries,before.delivery.deliveries);
 assert.deepEqual(await reopened.call(projectPath),projectBefore);
 assert.deepEqual(await readFile(projectFixture.reference.path),projectFixture.png);
 assert.deepEqual((await reopened.call(f.base+'/renew-begin',input)).operation.challenge,pending.operation.challenge);
 await page.click('#conversation-back');await page.click('#save-button');
 await reopened.close();
 clock+=60001;
 const cold=await f.reopen();
 assert.equal((await preflight(cold,'editing')).currentSession.verified,true);
 assert.equal((await preflight(cold,'planning')).currentSession.verified,true);
 assert.equal((await cold.call(statusPath)).operation.expiresAt,clock+60000);
 // 第二个有效事件不能取代已保存的第一个活动身份。
 const events=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
 const changed=events.prepare('SELECT rowid,item_json FROM thread_items WHERE item_json LIKE ?').get('%'+active.operation.challenge.artifact.path.split(/[\\/]/).at(-1)+'%');
 const updated={...JSON.parse(changed.item_json),id:'different-native-call'};
 events.prepare('UPDATE thread_items SET item_json=? WHERE rowid=?').run(JSON.stringify(updated),changed.rowid);events.close();
 clock+=60001;
 const rejected=await preflight(cold,'editing');
 assert.equal(rejected.currentSession.verified,false);
 assert.match(rejected.currentSession.message,/身份无法持续核对/);
 assert.equal(f.queue.length,0);
});

test('续期准备沿活动挑战保留旧版已保存身份，即使另一个字段还保存首次身份',async t=>{
 let clock=Date.now();
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:verifiedBusinessHost});
 const initial=await begin(f);await f.open(initial.operation);await complete(f);
 clock+=30001;
 const input={confirmed:true,operationId:'current-open'};
 const active=await f.call(f.base+'/renew-begin',input);await f.open(active.operation);
 const connected=await f.call(f.base+'/renew-complete',{...input,threadId:currentThread});
 assert.equal(connected.httpStatus,200);
 const recordPath=join(f.sessionDirectory,createHash('sha256').update(input.operationId).digest('hex')+'.json');
 await f.close();
 const legacy=JSON.parse(await readFile(recordPath,'utf8'));
 legacy.activeIdentity=legacy.identity;
 await writeFile(recordPath,JSON.stringify(legacy));
 const reopened=await f.reopen();
 const pending=await reopened.call(f.base+'/renew-begin',input);
 assert.equal(pending.httpStatus,200);
 assert.notEqual(pending.operation.challenge.digest,active.operation.challenge.digest);
 const history=join(f.home,'thread_history_1.sqlite');
 await rename(history,history+'.paused');
 const status=await reopened.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing'});
 assert.equal(status.currentSession.verified,true,JSON.stringify(status.currentSession));
 assert.equal(status.currentSession.expiresAt,connected.operation.expiresAt);
 assert.equal(status.binding.id,connected.operation.binding.id);
 assert.equal(f.queue.length,0);
});

test('旧工程找不到活动挑战原事件时保留阻塞，用户可从原操作重新核验并返回画布',async t=>{
 let clock=Date.now();
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:verifiedBusinessHost});
 await f.service.addText(f.project.id,{content:'原始文字'});
 const initial=await begin(f);await f.open(initial.operation);const connected=await complete(f);
 const reused=await f.call(f.base+'/reuse',{confirmed:true,role:'planning'});
 const projectPath=`/api/projects/${f.project.id}`;
 clock+=30001;
 const input={confirmed:true,operationId:'current-open'};
 const active=await f.call(f.base+'/renew-begin',input);await f.open(active.operation);
 const renewed=await f.call(f.base+'/renew-complete',{...input,threadId:currentThread});
 assert.equal(renewed.httpStatus,200);
 clock+=10000;
 const pending=await f.call(f.base+'/renew-begin',input);
 const recordPath=join(f.sessionDirectory,createHash('sha256').update(input.operationId).digest('hex')+'.json');
 await f.close();
 const legacy=JSON.parse(await readFile(recordPath,'utf8'));
 legacy.activeIdentity=legacy.identity;
 await writeFile(recordPath,JSON.stringify(legacy));
 const events=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
 events.prepare('DELETE FROM thread_items WHERE item_json LIKE ?').run('%'+active.operation.challenge.artifact.path.split(/[\\/]/).at(-1)+'%');events.close();
 clock+=50001;
 const reopened=await f.reopen();
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:reopened.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('.instance');page.$('#codex-instruction').value='保留原文字修改要求';
 await page.click('#conversation-button');await page.click('#conversation-editing-preflight');
 const before=await reopened.call(projectPath);
 assert.match(page.$('#conversation-status').textContent,/当前聊天连接时效：待核实（旧工程缺少与活动挑战匹配的身份，无法核对该挑战的原生文件事件/);
 const statusPath=f.base+'/status?operationId=current-open';
 assert.equal((await reopened.call(statusPath)).operation.expiresAt,renewed.operation.expiresAt);
 await page.click('#conversation-editing-renew');
 const instructions=JSON.parse(page.$('#conversation-editing-renew-instructions').textContent);
 assert.deepEqual(instructions,{tool:pending.instructions.tool,arguments:pending.instructions.arguments});
 await page.click('#conversation-editing-renew-complete');
 assert.match(page.$('#conversation-status').textContent,/续期尚未取得同一主聊天的新原生文件核验/);
 await f.open(pending.operation);await page.click('#conversation-editing-renew-complete');
 assert.match(page.$('#conversation-status').textContent,/当前聊天连接续期已保存/);
 await page.click('#conversation-back');
 assert.equal(page.$('#codex-instruction').value,'保留原文字修改要求');
 const editing=await reopened.call(projectPath+'/conversations/preflight',{role:'editing'});
 const planning=await reopened.call(projectPath+'/conversations/preflight',{role:'planning'});
 assert.equal(editing.currentSession.verified,true);
 assert.equal(planning.currentSession.verified,true);
 assert.equal(editing.binding.id,connected.operation.binding.id);
 assert.equal(planning.binding.id,reused.operation.binding.id);
 assert.equal(editing.currentSession.operationId,input.operationId);
 assert.deepEqual(await reopened.call(projectPath),before);
 assert.equal(f.queue.length,0);
});

test('人工续期与自动延续交叠时保留较晚有效期，下一张挑战不丢失当前证明',async t=>{
 let clock=Date.now();
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000}});
 const prepared=await begin(f);await f.open(prepared.operation);await complete(f);
 clock+=10000;
 const renewal=await f.call(f.base+'/renew-begin',{confirmed:true,operationId:'current-open'});
 clock+=30000;
 const preflight=()=>f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing'});
 assert.equal((await preflight()).currentSession.verified,true);
 await f.open(renewal.operation);
 const completed=await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread});
 assert.equal(completed.httpStatus,200,JSON.stringify(completed));
 assert.equal(completed.operation.expiresAt,clock+60000);
 await f.call(f.base+'/renew-begin',{confirmed:true,operationId:'current-open'});
 clock+=60001;
 assert.equal((await preflight()).currentSession.verified,true);
 assert.equal(f.queue.length,0);
});
test('到期后的原诊断领取先认证再延续，首次领取唯一且只读查询不续期',async t=>{
 let clock=Date.now();
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000}});
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);
 const diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'continuous-claim'});
 const requestId=diagnosis.operation.operationId;
 clock+=60001;
 const query=new URLSearchParams({operationId:'current-open',role:'editing',requestId});
 const readonly=await f.call(f.base+'/request-status?'+query,undefined,{Authorization:'Bearer '+connected.sessionToken});
 assert.equal(readonly.status,'expired',JSON.stringify(readonly));
 const input={operationId:'current-open',requestId,sessionToken:connected.sessionToken};
 assert.equal((await f.call(f.base+'/claim',{...input,sessionToken:'a'.repeat(64)})).httpStatus,403);
 assert.equal((await f.call(f.base+'/status?operationId=current-open')).operation.expiresAt,connected.operation.expiresAt);
 const claims=await Promise.all([f.call(f.base+'/claim',input),f.call(f.base+'/claim',input)]);
 assert.equal(claims.filter(c=>c.claimGranted===true).length,1,JSON.stringify(claims));
 assert.equal(claims.filter(c=>c.claimGranted===false).length,1);
 assert.equal((await f.call(f.base+'/status?operationId=current-open')).operation.expiresAt,clock+60000);
 assert.equal(f.queue.length,0);
});

test('连续核验保存失败后沿原记录恢复有效期，原生首次接入仍拒绝过期证明',async t=>{
 let clock=Date.now(),blocked=false;
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000,async renameFile(from,to){
  if(blocked&&JSON.parse(await readFile(from,'utf8')).continuity)throw Object.assign(new Error('受控保存失败'),{code:'EIO'});
  return rename(from,to);
 }}});
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);
 clock+=60001;blocked=true;
 assert.equal(await f.native.verifyCurrentSession({proof:{threadId:currentThread,projectId:'native-project'},challenge:prepared.operation.challenge}),null);
 const preflight=()=>f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing'});
 assert.equal((await preflight()).currentSession.verified,false);
 assert.equal((await f.call(f.base+'/status?operationId=current-open')).operation.expiresAt,connected.operation.expiresAt);
 blocked=false;
 assert.equal((await preflight()).currentSession.verified,true);
 assert.equal(f.queue.length,0);
});

test('同一主聊天到期后自动核对原生身份并延续双职责，原挑战和绑定保持',async t=>{
 let clock=Date.now();
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000}});
 const prepared=await begin(f);await f.open(prepared.operation);
 const connected=await complete(f);
 const reused=await f.call(f.base+'/reuse',{confirmed:true,role:'planning'});
 assert.equal(reused.httpStatus,200);
 const before=f.service.conversationState(f.project.id);
 clock+=60001;
 const results=await Promise.all(['editing','planning'].map(role=>f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role})));
 for(const result of results)assert.equal(result.currentSession.verified,true,JSON.stringify(result));
 const saved=await f.call(f.base+'/status?operationId=current-open');
 assert.equal(saved.operation.expiresAt,clock+60000);
 assert.deepEqual(saved.operation.challenge,connected.operation.challenge);
 assert.deepEqual(f.service.conversationState(f.project.id),before);
 assert.equal(f.queue.length,0);
 assert.equal((await readdir(join(f.sessionDirectory,'challenges'))).length,1);
 const repeated=await f.call(f.base+'/reuse',{confirmed:true,role:'planning'});
 assert.equal(repeated.operation.binding.id,reused.operation.binding.id);
});

for(const failure of ['archived','moved','tampered-proof','unavailable'])test('自动延续核对实际身份并拒绝变化：'+failure,async t=>{
 let clock=Date.now(),available=true;
 const f=await nativeFixture(t,{continuousSession:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},...(failure==='unavailable'?{codex:{verifyAvailability:async({binding,connectionGeneration})=>({...binding,connectionGeneration,checkedAt:new Date(clock).toISOString(),status:available?'available':'unreachable'})}}:{})});
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);
 if(failure==='archived'||failure==='moved'){
  const db=new DatabaseSync(join(f.home,'state_5.sqlite'));
  if(failure==='archived')db.prepare('UPDATE threads SET archived=1 WHERE id=?').run(currentThread);
  else db.prepare('UPDATE threads SET project_id=? WHERE id=?').run('other-project',currentThread);
  db.close();
 }
 if(failure==='tampered-proof')await writeFile(prepared.operation.challenge.artifact.path,'changed');
 available=false;clock+=60001;
 const result=await f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing'});
 assert.equal(result.ready,false);
 assert.equal(result.currentSession.verified,false);
 const saved=await f.call(f.base+'/status?operationId=current-open');
 assert.equal(saved.operation.expiresAt,connected.operation.expiresAt);
 assert.equal(f.queue.length,0);
});
const verifiedBusinessHost={
 checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(key=>[key,{status:'verified'}])),
 verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),
 verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,connectionGeneration,checkedAt:new Date().toISOString(),status:'available'})
};
async function nativeFixture(t,options={}){
 const home=await mkdtemp(join(tmpdir(),'ls-current-native-')),privateDirectory=join(home,'private'),sessionDirectory=join(privateDirectory,'.current-sessions'),queue=[];
 t.after(()=>rm(home,{recursive:true,force:true,maxRetries:4,retryDelay:30}));
 const state=new DatabaseSync(join(home,'state_5.sqlite'));
 state.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT,rollout_path TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 for(const thread of [currentThread,'00000000-0000-0000-0000-000000000151'])state.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(thread,'native-project','E:\\LayerScene',0,'受控聊天',null);
 state.prepare('INSERT INTO projects VALUES(?,?)').run('native-project','宿主项目');state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('native-project','E:\\LayerScene',0);state.close();
 await writeFile(join(home,'.codex-global-state.json'),'{}');
 const events=new DatabaseSync(join(home,'thread_history_1.sqlite'));events.exec('CREATE TABLE thread_items(thread_id TEXT,item_id TEXT,turn_id TEXT,created_at_ms INTEGER,item_type TEXT,item_json TEXT,rollout_ordinal INTEGER)');events.close();
 const native=createLocalCodexIdentity({codexHome:home,currentSessionDirectory:join(sessionDirectory,'challenges'),currentSessionMessageDirectory:join(sessionDirectory,'delivery'),...options.nativeOptions,...(options.currentSessionOptions?.now?{now:options.currentSessionOptions.now}:{})});
 if(options.continuousSession)options.codex={verifyCurrentSessionContinuity:native.verifyCurrentSessionContinuity,recoverCurrentSessionIdentity:native.recoverCurrentSessionIdentity,...options.codex};
 const f=await fixture(t,{...options,...(options.subscriptionOptions?{subscriptionOptions:{...options.subscriptionOptions,privateDirectory:join(home,'subscription')}}:{}),currentSessionOptions:{directory:sessionDirectory,...options.currentSessionOptions},codex:{verifyCurrentSession:native.verifyCurrentSession,verifyAvailability:native.verifyAvailability,verifyHostProbe:native.verifyProbe,verifyDiagnosticDenial:native.verifyDiagnosticDenial,verifyVisualExecutorExit:native.verifyVisualExecutorExit,verifyArchivedVisualExecutorExit:native.verifyArchivedVisualExecutorExit,readProjectCatalog:native.readProjectCatalog,readProjectThreads:native.readProjectThreads,inspectThread:native.inspectThread,inspectThreadProject:native.inspectThreadProject,transport:{async submit(e){queue.push(e);return {accepted:true};}},...options.codex}});
 async function open(operation,{explicitThread=false,projectId='native-project',threadId=currentThread}={}){
  const db=new DatabaseSync(join(home,'thread_history_1.sqlite')),time=options.currentSessionOptions?.now?.()??Date.now();
  const args={target:{type:'file',path:operation.challenge.artifact.path},...(explicitThread?{threadId}:{})};
  db.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run(threadId,'native-open-'+operation.operationId,'native-turn',time,'mcpToolCall',JSON.stringify({id:'open-'+operation.operationId,type:'mcpToolCall',server:'codex_app',tool:'open_in_codex',arguments:args,status:'completed',error:null,durationMs:0,result:{content:[{type:'text',text:JSON.stringify({status:'queued',threadId})}]}}),1);db.close();
  if(projectId!=='native-project'){const changed=new DatabaseSync(join(home,'state_5.sqlite'));changed.prepare('UPDATE threads SET project_id=? WHERE id=?').run(projectId,threadId);changed.close();}
 }
 return {...f,home,native,queue,sessionDirectory,open};
}
const begin=f=>f.call(f.base+'/begin',{confirmed:true,role:'editing',operationId:'current-open'});
const complete=f=>f.call(f.base+'/complete',{confirmed:true,operationId:'current-open',threadId:currentThread});
async function connectRole(f,role,operationId){const prepared=await f.call(f.base+'/begin',{confirmed:true,role,operationId});assert.equal(prepared.httpStatus,200,JSON.stringify(prepared));await f.open(prepared.operation);return f.call(f.base+'/complete',{confirmed:true,role,operationId,threadId:currentThread});}

async function fixture(t,{codex={},currentSessionOptions={},clientOptions={},bindingOptions={},subscriptionOptions,projectFixture,unboundProject=false}={}){
 const root=projectFixture?.root??await mkdtemp(join(tmpdir(),'ls-current-session-')),service=projectFixture?.service??new ProjectService(root),project=projectFixture?structuredClone(service.current(projectFixture.id)):await service.create({name:'当前聊天工程',width:256,height:256});
 if(!unboundProject){await service.selectCodexProject(project.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 await service.bindConversation(project.id,{actor:'user',role:'editing',operationId:'original-editing',evidence:'受控原生身份',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000151',title:'原组件制作聊天'}});}
 const activeServers=[];
 t.after(async()=>{await Promise.all(activeServers.map(close=>close()));await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:30});});
 async function start(editorService,codexOverrides){
  const running=await startTestServer(()=>createEditorServer({root,service:editorService,bindingOptions:{privateDirectory:join(root,'.private'),...bindingOptions},clientOptions,currentSessionOptions,subscriptionOptions,codex:{routing:true,...codex,...codexOverrides}}));
  let closing;
  const close=()=>closing??=(async()=>{
   await new Promise(resolve=>{running.server.closeAllConnections();running.server.close(resolve);});
   // 关闭 HTTP 监听后，旧测试实例仍与重开的服务同处一个进程。等已进入的工程写入完成再读取磁盘。
   await Promise.allSettled([...editorService.candidateLocks.values(),...editorService.saving.values()]);
  })();
  activeServers.push(close);
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body,headers={})=>{const r=await fetch(new URL(path,running.origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json(),httpStatus:r.status};};
  return {...running,service:editorService,call,close};
 }
 return {...await start(service),root,project,base:`/api/projects/${project.id}/current-session`,reopen:async codexOverrides=>{const cold=new ProjectService(root);await cold.open(project.id);return start(cold,codexOverrides);}};
}

for(const legacy of ['无旧请求','旧请求未领取','旧请求已开始'])test('更换主聊天独立于旧聊天队列：'+legacy,async t=>{
 const f=await nativeFixture(t,{codex:{checkCapabilities:verifiedBusinessHost.checkCapabilities,
  verifyHostAccess:verifiedBusinessHost.verifyHostAccess}}),id=f.project.id;
 const base=`/api/projects/${id}/conversations`,first=await connectRole(f,'planning','original-main-for-replacement');
 assert.equal(first.operation.state,'ready');
 const original=first.operation.binding,replacement='00000000-0000-0000-0000-000000000174';
 const db=new DatabaseSync(join(f.home,'state_5.sqlite'));
 db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(replacement,'native-project','E:\\LayerScene',0,'新工程主聊天',null);db.close();
 const request={role:'planning',confirmed:true,previousBindingId:original.id,operationId:'replace-original-main'};
 let legacyEnvelope,claimId;
 const send=(editor,envelope,action,body)=>editor.call(envelope.management.url+'/'+action,
  {inputDigest:envelope.management.inputDigest,...body},{Authorization:'Bearer '+envelope.management.token});
 if(legacy!=='无旧请求'){
  const old=await f.call(base+'/continue',request);assert.equal(old.state,'pending',JSON.stringify(old));
  for(let n=0;n<100&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));
  [legacyEnvelope]=f.queue;assert.equal(legacyEnvelope.targetThreadId,currentThread);
  if(legacy==='旧请求已开始'){
   claimId=(await send(f,legacyEnvelope,'claim',{})).claimId;
   assert.equal((await send(f,legacyEnvelope,'begin-create',{claimId})).execute,true);
  }
 }
 await f.close();let createCalls=0,requestedTitle;
 const editor=await f.reopen({async createMainThread({title}){
  createCalls++;requestedTitle=title;
  const db=new DatabaseSync(join(f.home,'state_5.sqlite'));
  try{db.prepare('UPDATE threads SET name=? WHERE id=?').run(title,replacement);}finally{db.close();}
  return {threadId:replacement,hostId:'local'};
 }});
 let page;
 if(legacy==='旧请求未领取'){
  const status=await editor.call(legacyEnvelope.management.url);
  assert.equal(status.operation.canContinueDirectly,true);
  const {openEditorPage}=await import('../../test-support/editor-page.js');
  page=await openEditorPage({origin:editor.origin,projectId:id});t.after(()=>page.dispose());
  await page.click('#conversation-button');page.$('#conversation-more').open=true;
  assert.match(page.$('#conversation-planning-change-feedback').textContent,/仍未被领取.*继续换绑/);
  await page.click('#conversation-planning-continue-directly');
 }
 const changed=await editor.call(page?legacyEnvelope.management.url:base+'/continue',page?undefined:request);
 assert.equal(changed.httpStatus,200,JSON.stringify(changed));
 if(legacy==='旧请求已开始'){
  assert.equal(changed.operation.operationId,request.operationId);
  assert.equal(changed.operation.canContinueDirectly,false);
  assert.equal(createCalls,0);assert.equal(f.queue.length,1);return;
 }
 const replay=await editor.call(base+'/continue',{...request,operationId:'second-click-on-replacement'});
 assert.equal(replay.operation.operationId,changed.operation.operationId);
 if(legacyEnvelope)assert.equal((await send(editor,legacyEnvelope,'claim',{})).httpStatus,409);
 for(let n=0;n<100&&!f.queue.some(e=>e.currentSessionPreparation);n++)await new Promise(r=>setTimeout(r,10));
 assert.equal(createCalls,1);
 assert.equal(requestedTitle,`${f.project.name} · 工程主聊天 · 2`);
 const notices=f.queue.filter(e=>e.currentSessionPreparation);
 assert.deepEqual(notices.map(e=>e.targetThreadId),[replacement]);
 assert.equal(f.queue.length,legacyEnvelope?2:1);
 assert.equal(editor.service.conversationState(id).planning.current.id,original.id);
 const {challenge,completion}=notices[0].currentSessionPreparation;await f.open({challenge},{threadId:replacement});
 const bound=await editor.call(completion.url,completion.body,{Authorization:'Bearer '+completion.token});
 assert.equal(bound.operation.state,'ready',JSON.stringify(bound));
 if(page){
  await page.advanceTimers(1200);
  assert.ok(page.$('#conversation-planning-change-feedback').textContent.includes(`已更换为「${requestedTitle}」`));
  await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);
 }
 const state=editor.service.conversationState(id);
 assert.equal(state.planning.current.threadId,replacement);
 assert.equal(state.planning.current.title,requestedTitle);
 assert.deepEqual(state.planning.history,[original]);
 assert.equal(state.editing.current.id,f.service.conversationState(id).editing.current.id);
});

for(const archived of [false,true])test(archived?'旧直投稿已中断并归档后，保留原未知结果并自动派发批量首项':'共享执行位已满时批量留在本地，过期且未开始的旧保留释放后自动派一页',async t=>{
 const {checkCapabilities,verifyHostAccess}=verifiedBusinessHost,wakes=[];
 const f=await nativeFixture(t,{codex:{checkCapabilities,verifyHostAccess,
  transport:{async submit(){assert.fail('受控主聊天使用直接交付');},async wake(notice){wakes.push(notice);return {accepted:true};}}}});
 assert.equal((await connectRole(f,'planning','batch-capacity-main')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,store=routedRequestStore(f.service,'visual');
 const stamp=offset=>new Date(Date.now()+offset).toISOString();
 const makeReservation=(requestId,projectId,started)=>({requestId,targetThreadId:currentThread,revision:1,status:started?'unknown':'queued',lastConfirmedStatus:started?'running':'queued',
  context:{kind:'visual-draft',projectId},executionContract:{protocol:'planning-execution-v1'},
  execution:{state:started?'running':'reserved',executorId:requestId,reservedAt:stamp(-600000),...(started?{startedAt:stamp(-590000)}:{})},
  application:started?{status:'dispatch-authorized',dispatchGranted:true}:{status:'execution-reserved',executionGranted:true},
  responseWait:{directHandoff:true,handoffReceived:{receivedAt:stamp(-610000)},status:started?'expired':'waiting',expiresAt:stamp(started?-200000:60000),...(started?{phase:'visual-return'}:{})},
  ...(started?{reasonCode:'response-timeout'}:{})});
 const unstarted=makeReservation('old-unstarted','00000000-0000-0000-0000-000000000061',false);
 const issued=makeReservation('old-issued',archived?f.project.id:'00000000-0000-0000-0000-000000000062',true);
 const oldParent='00000000-0000-0000-0000-000000000062',oldChild='00000000-0000-0000-0000-000000000063';
 if(archived){
  const executorId='/root/visual-old-issued',attemptId='old-visual-attempt';
  Object.assign(issued,{targetThreadId:oldParent,conversation:{hostId:'local',targetThreadId:oldParent,workspaceId:f.project.id},
   context:{...issued.context,attemptId},execution:{...issued.execution,executorId,coordinatorThreadId:oldParent},
   application:{...issued.application,attemptId}});
  const db=new DatabaseSync(join(f.home,'state_5.sqlite'));
  db.exec('ALTER TABLE threads ADD COLUMN source TEXT');
  const add=db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?)');
  add.run(oldParent,'native-project','E:\\LayerScene',1,'历史主聊天',null,null);
  add.run(oldChild,'native-project','E:\\LayerScene',1,'历史执行者',null,JSON.stringify({subagent:{thread_spawn:{parent_thread_id:oldParent,agent_path:executorId,depth:1}}}));
  db.close();
  const history=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
  history.exec('CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,root_turn_id TEXT)');
  const addTurn=history.prepare('INSERT INTO thread_turns VALUES(?,?,?,?,?,?,?)');
  const start=Math.floor(Date.parse(issued.responseWait.handoffReceived.receivedAt)/1000),end=Math.floor(Date.parse(issued.responseWait.expiresAt)/1000)-1;
  addTurn.run(oldParent,'old-root-turn',1,'interrupted',start,end,'old-root-turn');
  addTurn.run(oldChild,'old-work-turn',1,'inProgress',start+1,null,'old-root-turn');
  history.close();
 }
 await store.saveRequest(unstarted,'controlled-unstarted');await store.saveRequest(issued,'controlled-issued');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),files=[['a',png],['b',labeledPng(png,'b')]];
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'batch-capacity-import',sourceKind:'files',entries:files.map(([id,image])=>({id,name:id+'.png',relativePath:id+'.png',size:image.length}))});
 for(const [id,image]of files)assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:image.toString('base64')})).httpStatus,200);
 const plan=base+'/batch-visual',scope={batchId:batch.id},settings={functions:'保留原功能',visualRequirements:'使用暖色',creationControls:{style:'change',layout:'preserve'},scope:'逐页生成',maxCalls:1};
 assert.equal((await f.call(plan+'/settings',{...scope,settings})).httpStatus,200);
 const {review}=await f.call(plan+'/review',{...scope,mode:'direct',itemIds:['a','b']});
 const target={...scope,reviewId:review.id};
 assert.equal((await f.call(plan+'/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控确认'})).httpStatus,200);
 if(archived)f.service.current(f.project.id).visualDrafts.attempts.push({id:issued.context.attemptId,requestId:issued.requestId,status:'unknown',context:{},dispatchedAt:stamp(-585000)});
 assert.equal((await f.call(plan+'/advance',target)).httpStatus,200);
 const wait=async(predicate,description)=>{const until=Date.now()+7500;while(Date.now()<until){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}assert.fail(description);};
 await wait(async()=>{assert.equal(wakes.length,0,'名额满时不得向主聊天派图');return (await f.call(plan+'/management')).reviews[0].reason?.includes('共享执行名额');},'批量应显示正在等待共享执行名额');
 assert.equal((await f.call(base+'/image-coordination/capacity')).available,0);
 assert.equal((await f.call(base)).visualDrafts.attempts.length,archived?1:0);
 const expired={...unstarted,revision:2,status:'unknown',reasonCode:'response-timeout',responseWait:{...unstarted.responseWait,status:'expired',expiresAt:stamp(-1000),expiredAt:stamp(0)}};
 if(archived){
  const history=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
  const end=history.prepare("UPDATE thread_turns SET status='interrupted',completed_at=? WHERE thread_id=?");
  end.run(Math.floor(Date.parse(issued.execution.startedAt)/1000)-1,oldChild);
  assert.equal((await f.call(base+'/image-coordination/capacity')).available,0,'归档回合时间与原实际开始不符时继续占位');
  end.run(Math.floor(Date.parse(issued.responseWait.expiresAt)/1000)-1,oldChild);
  history.close();
 }else await store.saveRequest(expired);
 const capacity=await f.call(base+'/image-coordination/capacity');
 assert.equal(capacity.available,1);assert.deepEqual(capacity.occupied.map(item=>item.id),[archived?unstarted.requestId:issued.requestId]);
 if(archived)assert.deepEqual(capacity.endedVisualExecutors.map(v=>[v.id,v.threadId,v.status]),[[issued.requestId,oldChild,'interrupted']]);
 const notice=await wait(()=>wakes[0],'名额释放后应自动派发');
 assert.equal(notice.currentSessionClaim.requestId,review.members[0].requestId);assert.equal(wakes.length,1);
 assert.deepEqual(await store.snapshotRequest(unstarted.requestId),archived?unstarted:expired);assert.deepEqual(await store.snapshotRequest(issued.requestId),issued);
 if(archived)assert.equal((await f.call(base)).visualDrafts.attempts.find(attempt=>attempt.requestId===issued.requestId).status,'unknown');
 const current=(await f.call(plan)).batches[0].reviews[0];
 assert.equal(current.members[1].status,'scheduled');assert.equal(current.members[0].callsUsed,0);
});

test('缺少独立原生核验器时当前聊天接入明确失败，保留原组件制作聊天',async t=>{
 const f=await fixture(t),before=f.service.conversationState(f.project.id);
 const result=await f.call(f.base+'/begin',{confirmed:true,role:'editing',operationId:'current-open'});
 assert.equal(result.status,503);assert.match(result.error,/核验/);assert.deepEqual(f.service.conversationState(f.project.id),before);
});

test('真实受控原生文件请求接续组件制作职责，重入保持原绑定且只首回返回会话凭据',async t=>{
 const f=await nativeFixture(t),before=f.service.conversationState(f.project.id).editing.current,prepared=await begin(f);
 assert.equal(prepared.status,200);assert.equal(prepared.instructions.arguments.threadId,undefined);
 assert.equal((await complete(f)).status,403,'客户端选择器不构成真实原生记录');
 await f.open(prepared.operation);
 const result=await complete(f);assert.equal(result.status,200);assert.equal(result.operation.state,'ready',result.operation.message);assert.match(result.sessionToken,/^[a-f0-9]{64}$/);
 const current=(await f.call(`/api/projects/${f.project.id}/conversations`)).editing;assert.equal(current.current.threadId,currentThread);assert.deepEqual(current.history,[before]);
 const replay=await complete(f);assert.equal(replay.operation.binding.id,result.operation.binding.id);assert.equal(replay.sessionToken,undefined);assert.equal(replay.operation.expiresAt,result.operation.expiresAt);
 assert.equal((await f.call(f.base+'/status?operationId=current-open')).operation.state,'ready');
 const saved=await readFile(join(f.service.directory(f.project.id),'project.json'),'utf8');assert.equal(saved.includes(result.sessionToken),false);assert.equal(saved.includes('artifact'),false);
 assert.equal(f.queue.length,0);
});

for(const scenario of ['explicit-thread','wrong-project','client-identity','changed-binding','expired','cross-role'])test('当前聊天拒绝不匹配接入：'+scenario,async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000}}),before=f.service.conversationState(f.project.id),prepared=await begin(f);
 await f.open(prepared.operation,{explicitThread:scenario==='explicit-thread',projectId:scenario==='wrong-project'?'other-project':'native-project'});
 if(scenario==='changed-binding')await f.service.bindConversation(f.project.id,{actor:'user',role:'editing',operationId:'other-editing',evidence:'独立接续',previousBindingId:before.editing.current.id,binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000153',title:'另一组件制作聊天'}});
 if(scenario==='expired')clock+=60001;
 if(scenario==='cross-role')await f.service.bindConversation(f.project.id,{actor:'user',role:'planning',operationId:'planning-owned',evidence:'同线程已有规划职责',binding:{host:'local',projectId:'native-project',threadId:currentThread,title:'规划聊天'}});
 const current=f.service.conversationState(f.project.id),result=scenario==='client-identity'?await f.call(f.base+'/complete',{confirmed:true,operationId:'current-open',threadId:currentThread,toolResult:{status:'queued',threadId:currentThread},identity:{host:'local'}}):await complete(f);
 assert.ok([400,403,409].includes(result.status),JSON.stringify(result));assert.deepEqual(f.service.conversationState(f.project.id),current);assert.equal(f.queue.length,0);
});

test('本机连接代次改变后拒绝发布当前聊天绑定',async t=>{
 const f=await nativeFixture(t,{clientOptions:{discover:async()=>null,inspectProgram:async executable=>({executable,reachable:true,identity:'受控本机程序',version:'1',capabilities:{open:{status:'verified'}}})}}),prepared=await begin(f),before=f.service.conversationState(f.project.id);
 await f.open(prepared.operation);assert.equal((await f.call('/api/client-connection/program',{executable:process.execPath})).httpStatus,200);
 const result=await complete(f);assert.equal(result.status,409);assert.match(result.error,/连接代次/);assert.deepEqual(f.service.conversationState(f.project.id),before);
});

test('原子保存失败保持原绑定，重试原操作仅保存已核验身份',async t=>{
 const f=await nativeFixture(t),prepared=await begin(f),before=f.service.conversationState(f.project.id);
 await f.open(prepared.operation);
 const write=f.service.projectFileIO.writeFile;let blocked=true;
 f.service.projectFileIO.writeFile=async(...args)=>{if(blocked)throw Object.assign(new Error('受控磁盘写入失败'),{code:'EIO'});return write(...args);};
 const failed=await complete(f);assert.equal(failed.operation.state,'pending-save');assert.deepEqual(f.service.conversationState(f.project.id),before);
 blocked=false;const recovered=await complete(f);assert.equal(recovered.operation.state,'ready');assert.equal(recovered.operation.binding.previousBindingId,before.editing.current.id);
});

test('当前聊天公开接口继承编辑器凭据和来源保护',async t=>{
 const f=await nativeFixture(t);
 assert.equal((await f.call(f.base+'/begin',{confirmed:true,role:'editing',operationId:'blocked'},{Origin:'https://untrusted.example'})).status,403);
 assert.equal((await f.call(f.base+'/begin',{confirmed:true,role:'editing',operationId:'blocked'},{'X-LayerScene-Token':'wrong'})).status,403);
 assert.equal((await f.call(f.base+'?operationId=blocked',undefined,{'X-LayerScene-Token':'wrong'})).status,403);
});

test('普通聊天已承担界面设计职责时不能通过当前接入接管组件制作职责',async t=>{
 const f=await nativeFixture(t);
 await f.service.bindConversation(f.project.id,{actor:'user',role:'planning',operationId:'planning-current',evidence:'已核验界面设计职责',binding:{host:'local',projectId:'native-project',threadId:currentThread,title:'界面设计聊天'}});
 const prepared=await begin(f),before=f.service.conversationState(f.project.id);await f.open(prepared.operation);
 const result=await complete(f);assert.equal(result.httpStatus,409);assert.match(result.error,/角色/);assert.deepEqual(f.service.conversationState(f.project.id),before);
});

test('直接交付登记失败后诊断阻止派发，原接入重试成功才允许当前聊天领取',async t=>{
 const f=await nativeFixture(t),prepared=await begin(f);await f.open(prepared.operation);
 const delivery=join(f.sessionDirectory,'delivery');await writeFile(delivery,'受控目录故障');
 const failed=await complete(f);assert.equal(failed.operation.state,'pending-delivery');assert.equal(failed.sessionToken,undefined);
 const diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'blocked-direct'});
 assert.equal(diagnosis.operation.state,'failed');assert.equal(f.queue.length,0);
 await rename(delivery,delivery+'.blocked');const recovered=await complete(f);assert.equal(recovered.operation.state,'ready');assert.match(recovered.sessionToken,/^[a-f0-9]{64}$/);assert.equal(f.queue.length,0);
});

test('过期当前聊天会话不能领取已冻结诊断，状态明确显示到期且不转队列',async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000}}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);
 const diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'expiring-direct'});assert.equal(diagnosis.operation.state,'waiting');
 clock+=60001;const result=await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId});assert.equal(result.httpStatus,409);assert.match(result.error,/过期/);
 assert.equal((await f.call(f.base+'?operationId=current-open')).operation.expired,true);assert.equal(f.queue.length,0);
});

for(const continuity of [false,true])test('当前聊天领取诊断并以原生执行证据建立能力，零图片文字候选按原callback回流且不进入队列：'+continuity,async t=>{
 let offset=continuity?-60001:0;
 const f=await nativeFixture(t,{continuousSession:continuity,currentSessionOptions:{now:()=>Date.now()+offset,ttlMs:60000}});await f.service.addText(f.project.id,{content:'领取'});
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);assert.equal(connected.operation.state,'ready');
 offset=0;
 const diagnosticPath=`/api/projects/${f.project.id}/conversations/diagnostics`,diagnosis=await f.call(diagnosticPath,{confirmed:true,role:'editing',operationId:'zero-edit-diagnostic',context:{kind:'editing',pageId:f.project.pages[0].id}});
 assert.equal(diagnosis.operation.state,'waiting');
 const requestId=diagnosis.operation.operationId,claim=token=>f.call(f.base+'/claim',{operationId:'current-open',sessionToken:token,requestId});
 assert.equal((await claim('a'.repeat(64))).httpStatus,403);const claimed=await claim(connected.sessionToken);assert.equal(claimed.claimGranted,true);assert.equal((await claim(connected.sessionToken)).claimGranted,false);
 const frozen=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);assert.equal(frozen.context.projectId,f.project.id);assert.equal(frozen.conversation.bindingGeneration,connected.operation.binding.id);
 const instructions=await f.call(diagnosticPath+'/'+requestId+'/instructions'),output=[];let executedCommand,stdout;
 const execute=promisify(execFile),AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 await new AsyncFunction('tools','text','image','ALL_TOOLS',instructions.code)({exec_command:async({cmd})=>{executedCommand=cmd;const result=await execute(process.platform==='win32'?'powershell.exe':'/bin/sh',process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],{windowsHide:true});stdout=result.stdout;return {output:stdout};}},value=>output.push({type:'input_text',text:value}),()=>{},[]);
 assert.equal((await f.call(diagnosticPath+'/'+requestId)).operation.state,'pending-native','HTTP回写本身不能自报宿主能力');
 const time=Date.now(),turn='diagnostic-native-turn',rollout=join(f.home,'sessions','diagnostic.jsonl');await mkdir(join(f.home,'sessions'));
 await writeFile(rollout,[{timestamp:new Date(time).toISOString(),type:'response_item',payload:{type:'custom_tool_call',name:'exec',call_id:'native-exec',input:instructions.code,internal_chat_message_metadata_passthrough:{turn_id:turn}}},{timestamp:new Date(time).toISOString(),type:'response_item',payload:{type:'custom_tool_call_output',call_id:'native-exec',output,internal_chat_message_metadata_passthrough:{turn_id:turn}}}].map(r=>JSON.stringify(r)).join('\n'));
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));state.prepare('UPDATE threads SET rollout_path=? WHERE id=?').run(rollout,currentThread);state.close();
 const history=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));history.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run(currentThread,'native-diagnostic-command',turn,time,'commandExecution',JSON.stringify({type:'commandExecution',source:'unifiedExecStartup',status:'completed',exitCode:0,command:executedCommand,aggregatedOutput:stdout}),2);history.close();
 assert.equal((await f.call(diagnosticPath+'/'+requestId)).operation.state,'verified');
 const preflight=await f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing',pageId:f.project.pages[0].id});assert.equal(preflight.ready,true,JSON.stringify(preflight));
 const p=f.service.current(f.project.id),instance=p.pages[0].instances[0],bridge=await f.call('/api/codex/binding'),editingId='direct-zero-edit';
 const submitted=await f.call('/api/codex/requests',{requestId:editingId,text:'将领取改为立即领取',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}},{'X-LayerScene-Session':bridge.sessionToken});assert.equal(submitted.httpStatus,202,JSON.stringify(submitted));
 let status;for(let n=0;n<100;n++){status=await f.call(f.base+'?operationId=current-open');if(status.delivery.deliveries.some(r=>r.requestId===editingId))break;await new Promise(r=>setTimeout(r,10));}
 const editClaim=await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:editingId});assert.equal(editClaim.claimGranted,true);
 const envelope=JSON.parse((await readFile(editClaim.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);assert.equal(envelope.targetThreadId,currentThread);
 const result=await f.call(envelope.callback.url,{requestId:editingId,targetThreadId:currentThread,status:'completed',response:'文字候选已完成',source:{host:'local',interface:'受控当前聊天',responseId:'zero-native-response'},result:{projectId:p.id,pageId:envelope.context.pageId,instanceId:envelope.context.instanceId,inputRevision:envelope.context.inputRevision,targetVersion:envelope.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}]}},{Authorization:'Bearer '+envelope.callback.token});
 assert.equal(result.httpStatus,200,JSON.stringify(result));assert.equal(result.application.status,'candidate');assert.equal(result.targetThreadId,currentThread);assert.equal(f.queue.length,0);
 assert.equal((await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:editingId})).claimGranted,false);
});

test('当前聊天预检就绪后，缺少输入版本的原文字草稿在登记前提示并保留冻结输入',async t=>{
 const f=await nativeFixture(t,{codex:verifiedBusinessHost});
 await f.service.addText(f.project.id,{name:'插件零图片验收文字',content:'已回流文字'});
 const p=f.service.current(f.project.id),page=p.pages[0],instance=page.instances[0],base=`/api/projects/${p.id}`;
 const operation={path:'/api/codex/requests',input:{requestId:'controlled-frozen-text',text:'仅将“已回流文字”改为“P12接续确认”，图片调用上限0。',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,targetSnapshot:instance,imageCalls:0}}};
 const draftPath=base+'/pending-drafts',draftId='controlled-frozen-draft',originalPath=draftPath+'/'+draftId;
 assert.equal((await f.call(draftPath,{id:draftId,role:'editing',operation,scope:{pageIds:[page.id],selectedPageIds:[page.id],readyPageIds:[page.id]}})).httpStatus,200);
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);assert.equal(connected.operation.state,'ready');
 const reviewed=await f.call(originalPath+'/review',{confirmed:true});assert.equal(reviewed.draft.stage,'ready');
 assert.equal((await f.call(base+'/conversations/preflight',{role:'editing',...operation.input.context})).ready,true);
 const binding=await f.call('/api/codex/binding'),headers={'X-LayerScene-Session':binding.sessionToken};
 const direct=await f.call('/api/codex/requests',{...operation.input,dispatchStatus:'not-dispatched'},{...headers,'X-LayerScene-Draft':draftId,'X-LayerScene-Draft-Project':p.id});
 assert.equal(direct.httpStatus,400);assert.match(direct.error,/输入版本/);
 assert.equal(direct.dispatchStatus,undefined);
 const rejected=await f.call(originalPath+'/submit',{confirmed:true,revision:reviewed.draft.revision});
 const original=await f.call(originalPath);
 assert.equal((await f.call('/api/codex/requests/'+operation.input.requestId,undefined,headers)).httpStatus,404);
 assert.equal((await f.call(f.base+'?operationId=current-open')).delivery.deliveries.length,0);
 assert.equal(f.queue.length,0);
 assert.equal(rejected.httpStatus,400,JSON.stringify({rejected,original}));
 assert.match(rejected.error,/输入版本/);
 assert.equal(original.draft.stage,'ready');assert.equal(original.draft.intent,undefined);
 assert.equal(original.draft.requestId,undefined);assert.deepEqual(original.draft.requestRefs,[]);
 assert.deepEqual(original.draft.operation,operation);
 const prepareStart=await f.call(originalPath+'/prepare-start',{confirmed:true,revision:reviewed.draft.revision});
 assert.equal(prepareStart.httpStatus,400);assert.match(prepareStart.error,/输入版本/);
 assert.deepEqual((await f.call(originalPath)).draft,original.draft);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),editor=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#pending-draft-continue-'+draftId);await editor.click('#pending-draft-review-'+draftId);
 assert.equal(editor.$('#codex-instruction').value,operation.input.text);
 await editor.click('#pending-draft-start-'+draftId);
 const restored=editor.$('#pending-draft-restored');
 assert.equal(restored.hidden,false);assert.match(restored.querySelectorAll('p').map(line=>line.textContent).join('\n'),/输入版本.*返回原功能/);
 await editor.click('#pending-draft-return');assert.equal(restored.hidden,true);
 assert.ok(editor.$('#pending-draft-continue-'+draftId));
 const returned=(await f.call(originalPath)).draft;
 assert.deepEqual(returned.operation,operation);assert.equal(returned.intent,undefined);
});

test('接续前旧请求保持旧聊天和原callback凭据，当前会话不能领取旧请求',async t=>{
 const f=await nativeFixture(t,{codex:{checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:await Promise.all(manifest.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true})))})}});
 await f.service.addText(f.project.id,{content:'旧请求文字'});const p=f.service.current(f.project.id),instance=p.pages[0].instances[0],bridge=await f.call('/api/codex/binding');
 const input={requestId:'original-queue-edit',text:'旧请求文案',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}};
 assert.equal((await f.call('/api/codex/requests',input,{'X-LayerScene-Session':bridge.sessionToken})).httpStatus,202);
 for(let n=0;n<100&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.queue.length,1);
 const original=f.queue[0],oldBinding=f.service.conversationState(p.id).editing.current;
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);assert.equal(connected.operation.state,'ready');
 assert.equal((await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:input.requestId})).httpStatus,409);
 const result=await f.call(original.callback.url,{requestId:input.requestId,targetThreadId:oldBinding.threadId,status:'completed',response:'旧请求候选',source:{host:'local',interface:'旧聊天',responseId:'original-response'},result:{projectId:p.id,pageId:original.context.pageId,instanceId:original.context.instanceId,inputRevision:original.context.inputRevision,targetVersion:original.context.targetVersion,commands:[{type:'updateText',changes:{content:'旧候选已完成'}}]}},{Authorization:'Bearer '+original.callback.token});
 assert.equal(result.httpStatus,200);assert.equal(result.application.status,'candidate');assert.equal(result.targetThreadId,oldBinding.threadId);assert.equal(result.conversation.bindingGeneration,oldBinding.id);
 const replay=await f.call('/api/codex/requests',input,{'X-LayerScene-Session':bridge.sessionToken});assert.equal(replay.httpStatus,200);assert.equal(replay.targetThreadId,oldBinding.threadId);assert.equal(f.queue.length,1);
});

test('同一真实核验当前聊天分别接续组件制作与界面设计，职责绑定和会话凭据独立',async t=>{
 const f=await nativeFixture(t),editing=await connectRole(f,'editing','root-editing'),planning=await connectRole(f,'planning','root-planning');
 assert.equal(editing.operation.state,'ready');assert.equal(planning.operation.state,'ready',planning.error??planning.operation.message);
 assert.notEqual(editing.operation.binding.id,planning.operation.binding.id);assert.notEqual(editing.sessionToken,planning.sessionToken);
 const state=(await f.call(`/api/projects/${f.project.id}/conversations`));assert.equal(state.editing.current.threadId,currentThread);assert.equal(state.planning.current.threadId,currentThread);
 assert.equal(state.editing.current.currentSession.protocol,'current-session-open-v1');assert.equal(state.planning.current.currentSession.protocol,'current-session-open-v1');
 assert.equal((await f.call(f.base+'/status?operationId=root-editing')).operation.state,'ready');assert.equal(f.queue.length,0);
});

test('双职责请求分别从原namespace直接领取与callback回流，令牌及职责范围不可交叉',async t=>{
 const formal=await formalStyleFixture(t),style=(await formal.service.finalizeStyle(formal.id,formal.input)).version;
 const f=await nativeFixture(t,{projectFixture:formal,codex:{checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','callback'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:await Promise.all(manifest.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true})))})}});
 const editing=await connectRole(f,'editing','dual-editing'),planning=await connectRole(f,'planning','dual-planning');assert.equal(planning.operation.state,'ready');
 await f.service.addText(f.project.id,{content:'领取'});const p=f.service.current(f.project.id),instance=p.pages[0].instances.find(i=>i.type==='text'),bridge=await f.call('/api/codex/binding');
 const scope=await f.call(`/api/projects/${p.id}/suite-scope`,{operationId:'zero-design-scope',sourceMode:'game-description',description:'根据已定稿风格规划奖励领取界面，只提出页面结构。',pages:[],styleVersionId:style.id});assert.equal(scope.httpStatus,200,JSON.stringify(scope));
 const requested=await f.call(`/api/projects/${p.id}/suite-request`,{phase:'pages',scopeDigest:scope.scope.digest,instructions:'只规划页面，不生成图片'});assert.equal(requested.httpStatus,200,JSON.stringify(requested));const planningId=requested.request.requestId;
 const editingId='dual-text-edit',sent=await f.call('/api/codex/requests',{requestId:editingId,text:'将领取改为立即领取',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}},{'X-LayerScene-Session':bridge.sessionToken});assert.equal(sent.httpStatus,202,JSON.stringify(sent));
 for(const [operationId,requestId] of [['dual-planning',planningId],['dual-editing',editingId]])for(let n=0;n<100;n++){const value=await f.call(f.base+'/status?operationId='+operationId);if(value.delivery.deliveries.some(d=>d.requestId===requestId))break;await new Promise(r=>setTimeout(r,10));}
 const claim=(operationId,sessionToken,requestId,extra={})=>f.call(f.base+'/claim',{operationId,sessionToken,requestId,...extra});
 assert.equal((await claim('dual-editing',planning.sessionToken,editingId)).httpStatus,403);assert.equal((await claim('dual-editing',editing.sessionToken,planningId)).httpStatus,409);
 assert.equal((await claim('dual-planning',planning.sessionToken,planningId,{role:'editing'})).httpStatus,409);
 const designClaim=await claim('dual-planning',planning.sessionToken,planningId),editClaim=await claim('dual-editing',editing.sessionToken,editingId);assert.equal(designClaim.claimGranted,true);assert.equal(editClaim.claimGranted,true);
 const readEnvelope=async result=>JSON.parse((await readFile(result.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]),design=await readEnvelope(designClaim),edit=await readEnvelope(editClaim);
 assert.equal(design.conversation.role,'planning');assert.equal(edit.conversation.role,'editing');assert.equal(design.context.maxCalls,0);assert.equal(design.context.productionAuthorized,false);
 const callback=(e,result)=>f.call(e.callback.url,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'当前聊天零图片结果',source:{host:'local',interface:'受控当前聊天',responseId:'response-'+e.requestId},result},{Authorization:'Bearer '+e.callback.token});
 const designResult=await callback(design,{projectId:p.id,inputDigest:design.context.inputDigest,scopeDigest:design.context.scopeDigest,styleVersionId:design.context.styleVersionId,styleDigest:design.context.styleDigest,pages:[{name:'奖励领取',width:500,height:250}]});assert.equal(designResult.httpStatus,200,JSON.stringify(designResult));assert.equal(designResult.application.status,'applied');assert.equal(designResult.conversation.bindingGeneration,planning.operation.binding.id);
 const editResult=await callback(edit,{projectId:p.id,pageId:edit.context.pageId,instanceId:edit.context.instanceId,inputRevision:edit.context.inputRevision,targetVersion:edit.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}]});assert.equal(editResult.httpStatus,200,JSON.stringify(editResult));assert.equal(editResult.application.status,'candidate');assert.equal(editResult.conversation.bindingGeneration,editing.operation.binding.id);assert.equal(f.queue.length,0);
 assert.equal((await claim('dual-planning',planning.sessionToken,planningId)).claimGranted,false);assert.equal((await claim('dual-editing',editing.sessionToken,editingId)).claimGranted,false);
 const adopted=await f.call(`/api/projects/${p.id}/adopt-candidate`,{candidateId:editResult.application.candidateId});assert.equal(adopted.httpStatus,200,JSON.stringify(adopted));
 assert.equal((await f.call(`/api/projects/${p.id}/save`,{})).httpStatus,200);
 const cold=new ProjectService(f.root),reopened=await cold.open(p.id);
 assert.equal(reopened.pages.find(page=>page.id===p.pages[0].id).instances.find(value=>value.id===instance.id).content,'立即领取');
 assert.equal(reopened.suitePlanning.scope.pages[0].name,'奖励领取');assert.equal(reopened.suitePlanning.requests.find(r=>r.requestId===planningId).status,'completed');
 assert.equal(cold.conversationState(p.id).planning.current.id,planning.operation.binding.id);assert.equal(cold.conversationState(p.id).editing.current.id,editing.operation.binding.id);
 assert.equal(JSON.stringify(reopened).includes(planning.sessionToken),false);assert.equal(JSON.stringify(reopened).includes(editing.sessionToken),false);
});

test('一侧职责接续后另一侧原冻结绑定继续领取，旧一侧会话保持拒绝',async t=>{
 const f=await nativeFixture(t),editing=await connectRole(f,'editing','stable-editing'),planning=await connectRole(f,'planning','old-planning'),diagnosticPath=`/api/projects/${f.project.id}/conversations/diagnostics`;
 const a=await f.call(diagnosticPath,{confirmed:true,role:'editing',operationId:'stable-editing-probe'}),b=await f.call(diagnosticPath,{confirmed:true,role:'planning',operationId:'old-planning-probe'});assert.equal(a.operation.state,'waiting');assert.equal(b.operation.state,'waiting');
 const next=await connectRole(f,'planning','new-planning');assert.equal(next.operation.state,'ready');assert.notEqual(next.operation.binding.id,planning.operation.binding.id);
 assert.equal((await f.call(f.base+'/claim',{operationId:'old-planning',sessionToken:planning.sessionToken,requestId:b.operation.operationId})).httpStatus,409);
 const retained=await f.call(f.base+'/claim',{operationId:'stable-editing',sessionToken:editing.sessionToken,requestId:a.operation.operationId});assert.equal(retained.claimGranted,true);assert.equal((await f.call(f.base+'/status?operationId=stable-editing')).operation.binding.id,editing.operation.binding.id);assert.equal(f.queue.length,0);
});

test('公开接入不能伪造共享标记或改换冻结职责，普通关联仍禁止跨职责共用',async t=>{
 const f=await nativeFixture(t),editing=await connectRole(f,'editing','protected-editing');
 const fake=editing.operation.binding.currentSession;
 assert.equal((await f.call(f.base+'/begin',{confirmed:true,role:'planning',operationId:'fake-planning',currentSession:fake})).httpStatus,400);
 assert.equal((await f.call(f.base+'/complete',{confirmed:true,role:'planning',operationId:'protected-editing',threadId:currentThread})).httpStatus,409);
 const ordinary=await f.call(`/api/projects/${f.project.id}/conversations/associate`,{confirmed:true,role:'planning',operationId:'ordinary-planning',threadId:currentThread,currentSession:fake,binding:{currentSession:fake}});assert.equal(ordinary.httpStatus,409);assert.equal(f.queue.length,0);
});

test('当前聊天模式始终拒绝跨工程承接同一聊天',async t=>{
 const f=await nativeFixture(t);await connectRole(f,'editing','owned-editing');
 const other=await f.service.create({name:'另一个工程',width:256,height:256});await f.service.selectCodexProject(other.id,{actor:'user',host:'local',projectId:'native-project',name:'宿主项目'});
 const base=`/api/projects/${other.id}/current-session`,prepared=await f.call(base+'/begin',{confirmed:true,role:'planning',operationId:'foreign-planning'});await f.open(prepared.operation);
 const result=await f.call(base+'/complete',{confirmed:true,role:'planning',operationId:'foreign-planning',threadId:currentThread});assert.equal(result.httpStatus,409);assert.match(result.error,/其他工程/);assert.equal(f.service.conversationState(other.id).planning.current,null);
});

test('原工程不在当前目录时，副本历史来源仍阻止当前聊天接管',async t=>{
 const f=await nativeFixture(t),connected=await connectRole(f,'editing','source-editing');
 const backup=await f.call(`/api/projects/${f.project.id}/backup`,{});assert.equal(backup.httpStatus,200);assert.equal(JSON.stringify(backup).includes(connected.sessionToken),false);
 const {httpStatus,status,...archive}=backup,imported=await f.call('/api/project-import',{archive});assert.equal(imported.httpStatus,201,JSON.stringify(imported));const copy=imported.project;
 await f.service.selectCodexProject(copy.id,{actor:'user',host:'local',projectId:'native-project',name:'宿主项目'});await rename(f.service.directory(f.project.id),f.service.directory(f.project.id)+'.source');
 const base=`/api/projects/${copy.id}/current-session`,prepared=await f.call(base+'/begin',{confirmed:true,role:'planning',operationId:'copied-planning'});await f.open(prepared.operation);
 const result=await f.call(base+'/complete',{confirmed:true,role:'planning',operationId:'copied-planning',threadId:currentThread});assert.equal(result.httpStatus,409);assert.match(result.error,/副本历史来源/);assert.equal(f.service.conversationState(copy.id).planning.current,null);assert.equal(f.queue.length,0);
});

test('组件工作区可打开工程主聊天，界面设计隐藏快捷入口并保留草稿',async t=>{
 const f=await nativeFixture(t);await connectRole(f,'editing','view-editing');await connectRole(f,'planning','view-planning');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#visual-button');page.$('#visual-requirements').value='保留领取文字，稍后调整布局';page.$('#visual-requirements').oninput();
 assert.equal(page.$('#workspace-chat').hidden,true);
 await page.click('#generation-button');assert.equal(page.$('#workspace-chat').hidden,false);assert.equal(page.$('#workspace-chat').textContent,'工程主聊天');assert.match(page.$('#workspace-chat').title,/受控聊天.*已保存绑定/);
 await page.click('#workspace-chat');assert.match(page.$('#conversation-summary').textContent,/工程主聊天：受控聊天/);assert.equal(page.$('#conversation-workbench').hidden,false);
 await page.click('#conversation-back');await page.click('#visual-button');assert.equal(page.$('#workspace-chat').hidden,true);assert.equal(page.$('#visual-requirements').value,'保留领取文字，稍后调整布局');assert.equal(f.queue.length,0);
});

test('工程首次从当前聊天接入时由原生项目归属原子保存项目选择与职责，客户端选择器不能替代身份证明',async t=>{
 const f=await nativeFixture(t,{unboundProject:true}),path=f.base+'/begin',input={confirmed:true,role:'planning',operationId:'first-current',codexProjectId:'native-project'};
 const prepared=await f.call(path,input);assert.equal(prepared.httpStatus,200,JSON.stringify(prepared));assert.equal(f.service.conversationState(f.project.id).codexProject,null);
 const completeFirst=()=>f.call(f.base+'/complete',{confirmed:true,operationId:input.operationId,threadId:currentThread});
 assert.equal((await completeFirst()).httpStatus,403);assert.equal(f.service.conversationState(f.project.id).codexProject,null);
 await f.open(prepared.operation);
 const write=f.service.projectFileIO.writeFile;f.service.projectFileIO.writeFile=async()=>{throw Object.assign(new Error('受控首次保存失败'),{code:'EIO'});};
 const pending=await completeFirst();assert.equal(pending.operation.state,'pending-save');assert.equal(f.service.conversationState(f.project.id).codexProject,null);assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 f.service.projectFileIO.writeFile=write;const result=await completeFirst();assert.equal(result.operation.state,'ready',JSON.stringify(result));
 const selected=f.service.conversationState(f.project.id);assert.deepEqual(selected.codexProject,{host:'local',projectId:'native-project',name:'宿主项目'});assert.equal(selected.planning.current.threadId,currentThread);
 const editing=await connectRole(f,'editing','first-editing');assert.equal(editing.operation.state,'ready');
 const cold=new ProjectService(f.root);await cold.open(f.project.id);assert.equal(cold.conversationState(f.project.id).planning.current.id,result.operation.binding.id);
 const changed=await f.call(path,{...input,operationId:'wrong-selector',codexProjectId:'another-project'});assert.equal(changed.httpStatus,409);assert.equal(f.queue.length,0);
});

test('主聊天查看冻结参考原图给出逐图设计建议，原请求回流并冷重开',async t=>{
 const f=await nativeFixture(t,{codex:{checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback','imageRead'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:await Promise.all(manifest.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true})))})}});
 const planning=await connectRole(f,'planning','advice-planning'),before=structuredClone(f.service.current(f.project.id).pages);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#visual-button');assert.ok(page.$('#visual-request-advice'),'设计工作区应提供零图片建议入口');
 await page.click('#visual-request-advice');assert.match(page.$('#visual-status').textContent,/请先填写页面内容或设计要求/);assert.equal((await f.call(`/api/projects/${f.project.id}/suite-state`)).requests.length,0);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const upload=await f.call(`/api/projects/${f.project.id}/references`,{name:'领取按钮参考.png',role:'style',png:png.toString('base64'),includeReferenceId:true});assert.equal(upload.httpStatus,200);
 await page.poll();await page.click('#visual-reference-add');
 page.$('#visual-reference-purpose-1').value='component';page.$('#visual-reference-purpose-1').onchange();
 page.$('#visual-reference-scope-1').value='领取按钮';page.$('#visual-reference-scope-1').oninput();
 page.$('#visual-requirements').value='奖励标题在上，说明居中，领取按钮在底部；只提供结构建议';page.$('#visual-requirements').oninput();await page.click('#visual-request-advice');
 assert.equal(page.$('#visual-request-advice').disabled,true,'同一建议在途时使用原请求核对入口');
 assert.equal(page.$('#visual-advice-check').hidden,false);
 await page.click('#visual-advice-check');
 assert.equal((await f.call(`/api/projects/${f.project.id}/suite-state`)).requests.length,1);
 const state=await f.call(`/api/projects/${f.project.id}/suite-state`),request=state.requests.find(r=>r.context.phase==='design-advice');assert.ok(request,JSON.stringify(state));assert.equal(request.context.maxCalls,0);assert.equal(request.context.productionAuthorized,false);assert.equal(request.context.pageId,f.project.pages[0].id);
 for(let n=0;n<100;n++){const status=await f.call(f.base+'/status?operationId=advice-planning');if(status.delivery.deliveries.some(d=>d.requestId===request.requestId))break;await new Promise(r=>setTimeout(r,10));}
 const claimed=await f.call(f.base+'/claim',{operationId:'advice-planning',sessionToken:planning.sessionToken,requestId:request.requestId});assert.equal(claimed.claimGranted,true);
 const envelope=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);assert.equal(envelope.conversation.role,'planning');assert.equal(envelope.conversation.bindingGeneration,planning.operation.binding.id);assert.equal(envelope.context.maxCalls,0);assert.equal(envelope.context.productionAuthorized,false);assert.match(envelope.context.instructions,/奖励标题在上/);
 const [binding]=envelope.context.referenceBindings;
 assert.equal(binding.referenceId,upload.referenceId);assert.equal(binding.purpose,'component');assert.equal(binding.scope,'领取按钮');
 assert.match(envelope.text,/实际用 view_image 查看/);
 assert.equal(binding.reference.sha256,createHash('sha256').update(await readFile(binding.reference.path)).digest('hex'));
 assert.ok(envelope.context.artifactManifest.files.some(file=>file.path===binding.reference.path&&file.sha256===binding.reference.sha256));
 const referenceObservations=[{referenceId:binding.referenceId,purpose:binding.purpose,scope:binding.scope,sha256:binding.reference.sha256,observed:'图中轮廓有圆角。',usage:'只用在领取按钮边缘。'}];
 const result=await f.call(envelope.callback.url,{requestId:request.requestId,targetThreadId:currentThread,status:'completed',response:'结构建议已完成',source:{host:'local',interface:'受控当前聊天',responseId:'design-advice-result'},result:{projectId:f.project.id,pageId:envelope.context.pageId,inputDigest:envelope.context.inputDigest,advice:'标题区放置在顶部。',referenceObservations}},{Authorization:'Bearer '+envelope.callback.token});assert.equal(result.httpStatus,200);assert.equal(result.application.status,'applied',JSON.stringify(result));
 await page.poll();assert.match(page.$('#visual-advice-results').textContent,/标题区放置在顶部/);await page.click('#visual-request-advice');assert.equal((await f.call(`/api/projects/${f.project.id}/suite-state`)).requests.length,1);
 await page.click('#visual-back');await page.click('#save-button');const cold=new ProjectService(f.root),reopened=await cold.open(f.project.id);assert.deepEqual(reopened.pages,before);assert.equal(reopened.suitePlanning.requests[0].application.advice,result.application.advice);assert.equal(reopened.styleLibrary?.versions?.length??0,0);assert.equal(reopened.visualDrafts?.attempts?.length??0,0);assert.equal(f.queue.length,0);
});

test('普通队列的设计建议协议只要求文字建议并经原callback回流，空白工程不依赖正式风格',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-advice-queue-'));t.after(()=>rm(root,{recursive:true,force:true}));const script=join(root,'advice-peer.mjs');
 await writeFile(script,`import assert from 'node:assert/strict';const args=process.argv.slice(2),message=args[args.indexOf('--message')+1],e=JSON.parse(message.split('LAYERSCENE_REQUEST_JSON\\n')[1]);assert.match(message,/零图片设计建议/);assert.equal(e.context.phase,'design-advice');assert.equal(e.context.maxCalls,0);assert.equal(e.context.productionAuthorized,false);assert.doesNotMatch(message,/必须实际view_image/);const r=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'文字设计建议',source:{host:'controlled-queue-peer',interface:'test queue',responseId:e.requestId},result:{projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,advice:'页面上方标题，中间说明，底部确认按钮。'}})});assert.equal(r.status,200);`);
 const {createQueueTransport}=await import('../../src/bridge/queue-transport.js'),f=await fixture(t,{codex:{routing:false,threadId:currentThread,transport:createQueueTransport({executable:process.execPath,prefixArgs:[script]})}});
 const sent=await f.call(`/api/projects/${f.project.id}/suite-request`,{phase:'design-advice',pageId:f.project.pages[0].id,instructions:'仅讨论奖励界面的文字与布局'});assert.equal(sent.httpStatus,200,JSON.stringify(sent));
 let state;for(let n=0;n<100;n++){state=await f.call(`/api/projects/${f.project.id}/suite-state`);if(['completed','failed'].includes(state.requests[0].status))break;await new Promise(r=>setTimeout(r,15));}
 assert.equal(state.requests[0].status,'completed',state.requests[0].error);assert.equal(state.requests[0].application.status,'applied');assert.match(state.requests[0].application.advice,/底部确认按钮/);
});

test('设计建议拒绝范围外回写与编辑命令，浏览器显示拒绝原因并保留原画布',async t=>{
 const envelopes=[],f=await fixture(t,{codex:{routing:false,threadId:currentThread,transport:{async submit(e){envelopes.push(e);return {accepted:true};}}}}),before=structuredClone(f.service.current(f.project.id).pages);
 const sent=await f.call(`/api/projects/${f.project.id}/suite-request`,{phase:'design-advice',pageId:f.project.pages[0].id,instructions:'讨论标题位置',maxCalls:99,productionAuthorized:true});assert.equal(sent.httpStatus,200);
 for(let n=0;n<100&&!envelopes.length;n++)await new Promise(r=>setTimeout(r,10));const envelope=envelopes[0];assert.equal(envelope.context.maxCalls,0);assert.equal(envelope.context.productionAuthorized,false);
 const result=await f.call(envelope.callback.url,{requestId:envelope.requestId,targetThreadId:currentThread,status:'completed',response:'包含额外命令的返回',source:{host:'controlled',interface:'test callback',responseId:'invalid-advice'},result:{projectId:f.project.id,pageId:envelope.context.pageId,inputDigest:envelope.context.inputDigest,advice:'标题置顶',commands:[{type:'updateText',changes:{content:'覆盖'}}]}},{Authorization:'Bearer '+envelope.callback.token});assert.equal(result.httpStatus,200);assert.equal(result.application.status,'rejected');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#visual-button');assert.match(page.$('#visual-advice-status').textContent,/只包含文字建议/);assert.equal(page.$('#visual-advice-results').textContent,'');assert.deepEqual(f.service.current(f.project.id).pages,before);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const upload=await f.call(`/api/projects/${f.project.id}/references`,{name:'风格参考.png',role:'style',png:png.toString('base64'),includeReferenceId:true});
 const referenceBindings=[{referenceId:upload.referenceId,purpose:'style',scope:'整个界面'}];
 const next=await f.call(`/api/projects/${f.project.id}/suite-request`,{phase:'design-advice',pageId:f.project.pages[0].id,instructions:'讨论颜色',referenceBindings});assert.equal(next.httpStatus,200);
 for(let n=0;n<100&&envelopes.length<2;n++)await new Promise(r=>setTimeout(r,10));
 const withReference=envelopes[1],context=withReference.context;
 const withoutObservation=await f.call(withReference.callback.url,{requestId:withReference.requestId,targetThreadId:currentThread,status:'completed',response:'缺少原图观察',source:{host:'controlled',interface:'test callback',responseId:'missing-observation'},result:{projectId:context.projectId,pageId:context.pageId,inputDigest:context.inputDigest,advice:'只根据文件名写出的泛泛建议'}},{Authorization:'Bearer '+withReference.callback.token});
 assert.equal(withoutObservation.application.status,'rejected');assert.match(withoutObservation.application.message,/缺少逐图观察/);
});

test('原生当前聊天就绪后项目管理与引导准确显示核验绑定，会话到期提示沿原记录重新核验',async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000}}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);assert.equal(connected.operation.state,'ready');
 const manager=await f.call(`/api/projects/${f.project.id}/manual-binding`),onboarding=await f.call(`/api/projects/${f.project.id}/onboarding`);assert.equal(manager.bindingStatus,'verified');assert.equal(manager.bound,true);assert.equal(onboarding.shouldPrompt,false);assert.equal(onboarding.bindingStatus,'verified');
 clock+=60001;const expired=await f.call(`/api/projects/${f.project.id}/manual-binding`);assert.equal(expired.bindingStatus,'saved-unverified');assert.match(expired.message,/过期.*原.*核验/);assert.equal(expired.project.conversationBindings.editing.current.id,connected.operation.binding.id);
});

test('主聊天唤醒通知沿公开接口唯一领取原诊断，直接领取与队列通知竞争不重复执行',async t=>{
 const wakes=[];const f=await nativeFixture(t,{codex:{transport:{async submit(){throw new Error('当前主聊天业务不走普通队列');},async wake(value){wakes.push(value);return {accepted:true,interface:'controlled-existing-desktop-queue'};}}}}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);
 const diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'auto-wake-diagnostic'});
 for(let n=0;n<50&&!wakes.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(wakes.length,1,'已登记原请求必须向同一真实主聊天发送领取通知');const notice=wakes[0];assert.equal(notice.targetThreadId,currentThread);assert.equal(notice.context.kind,'current-session-wake');assert.equal(notice.currentSessionClaim.requestId,diagnosis.operation.operationId);assert.equal(notice.callback,undefined);assert.equal(notice.diagnostic,undefined);
 let wakeStatus;
 for(let n=0;n<100&&wakeStatus!=='queued';n++){
  wakeStatus=(await f.call(f.base+'?operationId=current-open')).delivery.deliveries[0]?.wake?.status;
  if(wakeStatus!=='queued')await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.equal(wakeStatus,'queued');
 assert.equal((await f.call(`/api/projects/${f.project.id}/conversations/diagnostics/${diagnosis.operation.operationId}`)).operation.state,'waiting');
 const claim=notice.currentSessionClaim;assert.equal(claim.url,f.origin+f.base+'/claim');const {url,...body}=claim;
 const {sessionToken,...nativeBody}=body;const nativeClaim=async()=>{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionToken},body:JSON.stringify(nativeBody)});return {...await r.json(),httpStatus:r.status};};
 const both=await Promise.all([nativeClaim(),f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId})]);assert.equal(both.filter(r=>r.claimGranted).length,1);assert.match(both.find(r=>r.claimGranted).instructions?.code??'',/tools.exec_command/);assert.equal(both.find(r=>!r.claimGranted).instructions,undefined);assert.equal(both.every(r=>r.httpStatus===200),true);assert.deepEqual(both[0].handoff,both[1].handoff);const original=JSON.parse((await readFile(both[0].handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);assert.equal(original.requestId,diagnosis.operation.operationId);assert.equal(original.targetThreadId,currentThread);
 const state=await f.call(f.base+'?operationId=current-open');assert.equal(state.delivery.deliveries[0].claimed,true);assert.equal(JSON.stringify(state).includes(claim.sessionToken),false);assert.equal((await nativeClaim()).claimGranted,false);assert.equal(wakes.length,1);
});

function batchWakeLog(){
 const wakes=[],events=new EventEmitter();
 return {
  wakes,
  async wake(notice){wakes.push(notice);events.emit(String(wakes.length-1));return {accepted:true};},
  async waitForWake(index,requestId){
   // 宿主可能早于提交响应收到通知。按顺序核对，不能跳过错发或重复交接。
   if(!wakes[index]){
    const signal=AbortSignal.timeout(30000);
    try{await once(events,String(index),{signal});}
    catch(error){
     if(!signal.aborted)throw error;
     assert.fail(`等待批次第 ${index+1} 份交接超时，目标 ${requestId??'待核对'}，已收到 ${wakes.map(w=>w.currentSessionClaim.requestId).join('、')}`);
    }
   }
   const notice=wakes[index];
   if(requestId!==undefined)assert.equal(notice.currentSessionClaim.requestId,requestId);
   return notice;
  }
 };
}

for(const outcome of ['完成后继续','晚签收后实际开始','超时待核对','超时重试','列表一次重试两项','一次恢复超时首稿及修订','一次恢复已记失败的超时修订','本页原图变化时保留修订','一键超时重试','缺少资料读取证据的超时重试','恢复原读取报错的超时重试','资料读取检查失败的超时重试','已签收未生图超时后继续','已授予生图许可超时则暂停','结束旧批次后独立派发同页','中断后超时重试','中断后本地等待','取消批次'])test('批量主聊天直投逐项送达：'+outcome,async t=>{
 t.mock.timers.enable({apis:['Date']});
 const {checkCapabilities,verifyHostAccess}=verifiedBusinessHost;
 const recoverReadError=outcome==='恢复原读取报错的超时重试',readCheckFails=outcome==='资料读取检查失败的超时重试';
 const damagedRepairMaterial=outcome==='本页原图变化时保留修订';
 const savedRepairFailure=outcome==='一次恢复已记失败的超时修订'||damagedRepairMaterial;
 const mixedRecovery=outcome==='一次恢复超时首稿及修订'||savedRepairFailure;
 const needsReadCheck=outcome==='缺少资料读取证据的超时重试'||recoverReadError||readCheckFails||mixedRecovery;let readVerified=true;
 const {wakes,wake,waitForWake}=batchWakeLog(),f=await nativeFixture(t,{...(outcome==='列表一次重试两项'?{currentSessionOptions:{ttlMs:60*60000}}:{}),codex:{checkCapabilities,verifyHostAccess,
  ...(needsReadCheck?{verifyHostAccess:input=>readVerified?verifyHostAccess(input):{status:'unverified'},verifyHostProbe:async({challenge})=>{
   readVerified=!readCheckFails;return {status:'verified',files:challenge.files.map(file=>({...file,readable:readVerified})),viewedImages:challenge.images};
  }}:{}),
  transport:{async submit(){assert.fail('已绑定主聊天的任务使用直接交付');},wake}
 }});
 assert.equal((await connectRole(f,'planning','batch-serial-main')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),next=labeledPng(png,'next');
 const files=[['a',png],['b',next]];
 if(outcome==='取消批次')for(let i=2;i<56;i++)files.push([`source-${i}`,labeledPng(png,`source-${i}`)]);
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'serial-fixture',sourceKind:'files',entries:files.map(([id,bytes])=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length}))});
 for(const [id,bytes] of files)assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')})).item.status,'imported');
 const plan=base+'/batch-visual',settings={functions:'保留原功能',visualRequirements:'采用暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'每页生成一张',maxCalls:mixedRecovery?2:1,stopCondition:'收到一张即停止'};
 assert.equal((await f.call(plan+'/settings',{batchId:batch.id,settings})).httpStatus,200);
 const {review}=await f.call(plan+'/review',{batchId:batch.id,mode:'direct',itemIds:files.map(([id])=>id),
  ...(outcome==='取消批次'||outcome==='一键超时重试'?{canvasOperationId:'00000000-0000-0000-0000-000000000015',canvasSettings:settings}:{})});
 const input={batchId:batch.id,reviewId:review.id};
 assert.equal((await f.call(plan+'/approve',{...input,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控批量确认'})).httpStatus,200);
 // 历史批次保持原审批边界，继续提供原来的手动核对和重试路径。
 if(outcome==='超时待核对'||outcome.endsWith('超时重试')){
  delete f.service.current(f.project.id).batchVisualCreation.batches[0].reviews[0].workflowVersion;
  await f.service.save(f.project.id);
 }
 const wait=async predicate=>{for(let i=0;i<150;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,15));}assert.fail('受控队列等待超时');};
 const state=async(editor=f)=>(await editor.call(plan)).batches[0].reviews[0];
 async function continueAfterRestart(editor){
  assert.match((await state(editor)).restartMessage,/服务.*重开/);
  assert.equal(wakes.some(item=>item.currentSessionClaim.requestId===second.requestId),false);
  // 仅继续尚未派发的图项，保留超时首稿供单独重试。
  for(const paused of [true,false])assert.equal((await editor.call(plan+'/dispatch-pause',{...input,paused})).httpStatus,200);
 }
 function recordTurn(turnId,ordinal,status){
  const nativeHistory=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
  nativeHistory.exec('CREATE TABLE IF NOT EXISTS thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT)');
  nativeHistory.prepare('INSERT INTO thread_turns VALUES(?,?,?,?)').run(currentThread,turnId,ordinal,status);nativeHistory.close();
 }
 if(outcome==='中断后本地等待')recordTurn('last-interrupted',1,'interrupted');
 assert.equal((await f.call(plan+'/advance',input)).httpStatus,200);
 if(outcome==='中断后本地等待'){
  const blocked=await wait(async()=>{const value=(await f.call(plan+'/management')).reviews[0];return value.status==='needs-attention'&&value;});
  assert.match(blocked.reason,/回合已中断.*继续/);assert.equal(blocked.counts.waiting,2);assert.equal(blocked.callsUsed,0);
  assert.equal(wakes.length,0);assert.equal((await f.call(base)).visualDrafts.requests.length,0);
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  const ui=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
  assert.equal(ui.$('#batch-visual-open-interrupted-chat').getAttribute('href'),`codex://threads/${currentThread}`);
  assert.equal(wakes.length,0);
  assert.equal((await cold.call(plan+'/resume',{...input,confirmed:false})).httpStatus,409);
  recordTurn('new-interrupted',2,'interrupted');
  await ui.click('#batch-visual-resume-interrupted');
  await wait(async()=>(await state(cold)).dispatchQueue.interruption?.turnId==='new-interrupted');
  assert.equal(wakes.length,0,'对旧中断的确认不能越过新的中断');
  recordTurn('desktop-recovered',3,'completed');
  await ui.click('#batch-visual-resume-interrupted');
  const notice=await waitForWake(0);assert.equal(notice.currentSessionClaim.requestId,review.members[0].requestId);
  assert.equal((await cold.call(plan+'/resume',{...input,confirmed:true})).httpStatus,409);
  assert.equal(wakes.length,1);assert.equal((await state(cold)).members[1].status,'scheduled');
  return;
 }
 const notice=await waitForWake(0);
 const [first,second]=review.members;
 assert.equal(notice.currentSessionClaim.requestId,first.requestId);
 assert.equal((await state()).members.filter(m=>m.status==='scheduled').length,files.length-1);
 assert.deepEqual((await f.call(base)).visualDrafts.requests.map(r=>r.requestId),[first.requestId]);
 assert.equal((await f.call(plan+'/advance',input)).httpStatus,200);
 assert.equal(wakes.length,1,'重复提交不能唤醒后续图项');
 const {url,sessionToken,...claim}=notice.currentSessionClaim;
 const nativeClaim=editor=>editor.call(new URL(url).pathname,claim,{Authorization:'Bearer '+sessionToken});
 if(mixedRecovery){
  const granted=await nativeClaim(f);assert.equal(granted.claimGranted,true);
  const envelope=JSON.parse((await readFile(granted.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]),c=envelope.context;
  assert.equal((await f.call(f.base+'/acknowledge',{...claim,sessionId:granted.sessionId,sha256:granted.handoff.sha256},{Authorization:'Bearer '+sessionToken})).httpStatus,200);
  const send=(result,status='running')=>f.call(new URL(envelope.callback.url).pathname,{requestId:first.requestId,targetThreadId:currentThread,status,result,
   ...(status==='completed'?{response:'受控原图及审核',source:{host:'local',interface:'controlled fixture',responseId:'mixed-recovery'}}:{})},{Authorization:'Bearer '+envelope.callback.token});
  for(const operation of ['execution-claim','execution-start'])assert.equal((await send({operation,executorId:'mixed-worker',coordinatorThreadId:currentThread,capacity:1,evidence:'受控'})).httpStatus,200);
  assert.equal((await send({operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).application.dispatchGranted,true);
  recordTurn('repair-busy',1,'inProgress');
  const raw=JSON.stringify({image:png.toString('base64')}),hash=value=>createHash('sha256').update(value).digest('hex');
  await writeFile(c.storage.rawResultPath,raw);
  const {controlledCanvasReview}=await import('../../test-support/visual-review.js');
  const canvasReview=controlledCanvasReview(c,hash(png),{requirements:{status:'failed',evidence:'按钮缺失',revisionInstruction:'恢复原来按钮'}});
  readVerified=false;
  assert.equal((await send({projectId:c.projectId,pageId:c.pageId,attemptId:c.attemptId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,
   rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'base64',sha256:hash(png)},canvasReview},'completed')).application.status,'review-failed');
  const diagnostic=await wait(()=>wakes.find(wake=>wake.visualPreflight)),diagnosticId=diagnostic.currentSessionClaim.requestId;
  const draft=await wait(async()=>(await f.call(base+'/pending-drafts')).drafts.find(d=>d.preparation?.operation?.operation?.operationId===diagnosticId));
  const diagnosticPath=join(f.root,'.host-diagnostics',hash(diagnosticId)+'.json'),record=JSON.parse(await readFile(diagnosticPath,'utf8'));
  record.expiresAt=Date.now()-1;await writeFile(diagnosticPath,JSON.stringify(record));
  assert.equal((await f.call(base+'/pending-drafts/'+draft.id)).draft.preparation.status,'expired');
  if(savedRepairFailure){
   const project=f.service.current(f.project.id),candidate=project.visualDrafts.candidates.find(c=>c.requestId===first.requestId);
   candidate.autoRepairFailure='自动修订尚未提交。主聊天检查超时，未取得通过回执。可结束检查并修改需求。';
   project.batchVisualCreation.batches[0].reviews[0].dispatchQueue.recoveryIssues={[first.itemId]:'原草稿需要重新审阅：原图或参考图已变化'};
   await f.service.save(project.id);
   const draftPath=join(f.root,f.project.id,'.pending-drafts',draft.id+'.json'),legacy=JSON.parse(await readFile(draftPath,'utf8'));
   for(const basis of [legacy.sourceBasis,legacy.preparation.basis]){
    delete basis.repairApproval;
    basis.references=hash(JSON.stringify(project.referencePlanning.references));
    basis.approvals=hash(JSON.stringify({planning:project.referencePlanning.approvals,visual:project.visualDrafts.approvals,revision:project.componentGeneration?.revisionApprovals??[]}));
   }
   legacy.preparation.status='reviewed';
   await writeFile(draftPath,JSON.stringify(legacy));
   const unrelated=await f.call(base+'/references',{role:'style',name:'另一页新增的参考.png',png:labeledPng(png,'unrelated-recovery-reference').toString('base64')});
   assert.equal(unrelated.httpStatus,200,unrelated.error);
  }
  readVerified=true;recordTurn('repair-idle',2,'completed');
  await f.call(plan+'/advance',input);
  await wait(()=>wakes.find(wake=>wake.currentSessionClaim.requestId===second.requestId));
  t.mock.timers.setTime(Date.now()+16*60000);
  await f.call(base+'/visual-request-status?pageId='+second.source.pageId+'&requestId='+second.requestId);
  await wait(async()=>(await state()).members[1].canRetry);
  const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');
  const cardText=()=>Array.from(ui.$('#batch-task-list').querySelector('article').children,child=>child.textContent).join('\n');
  assert.match(cardText(),/1 项超时，已确认未生图.*1 项修订的主聊天检查已超时/s);
  assert.doesNotMatch(cardText(),/原图或参考图已变化/);
  await ui.click('#batch-task-view-'+review.id);
  assert.equal(ui.$('#batch-visual-result-tab-attention').getAttribute('aria-current'),'true');
  assert.equal(ui.$('#batch-visual-result-tab-attention').textContent,'需处理 2');
  assert.equal(ui.$('#batch-visual-result-tab-progress').textContent,'排队与执行 0');
  await ui.click('#batch-visual-back');
  const noticesBeforeRecovery=wakes.length;
  if(damagedRepairMaterial)await writeFile(c.structureReference.path,labeledPng(png,'damaged-original'));
  if(savedRepairFailure)readVerified=false;
  await ui.click('#batch-task-recover-'+review.id);
  assert.match(cardText(),/已登记 2 项/);
  if(damagedRepairMaterial){
   await wait(async()=>(await f.call(plan+'/management')).reviews[0].recovery.issues
    .some(issue=>issue.itemId===first.itemId&&/源图摘要已变化|原图.*摘要/.test(issue.message)));
   assert.equal((await f.call(base+'/pending-drafts/'+draft.id)).draft.preparation.operation.operation.operationId,diagnosticId);
   assert.equal((await f.call(base)).visualDrafts.attempts.some(a=>a.requestId===draft.operation.input.requestId),false);
   return;
  }
  if(savedRepairFailure){
   const notice=await wait(()=>wakes.slice(noticesBeforeRecovery).find(wake=>wake.visualPreflight));
   const {url,sessionToken,...selectors}=notice.currentSessionClaim;
   assert.notEqual(selectors.requestId,diagnosticId);
   const report=await f.call(new URL(url).pathname,selectors,{Authorization:'Bearer '+sessionToken});
   assert.equal(report.claimGranted,true,report.error);
   const replacement=JSON.parse((await readFile(report.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
   assert.deepEqual(replacement.diagnostic.images,[c.structureReference.path,c.storage.candidatePngPath]);
   assert.equal((await f.call(base)).visualDrafts.attempts.filter(attempt=>attempt.dispatchedAt).length,1);
   const finished=await f.call(new URL(replacement.callback.url).pathname,{operationId:replacement.diagnostic.operationId,digest:replacement.diagnostic.digest},{Authorization:'Bearer '+replacement.callback.token});
   assert.equal(finished.httpStatus,200,finished.error);
  }
  await wait(()=>wakes.find(wake=>wake.currentSessionClaim.requestId===draft.operation.input.requestId));
  assert.equal((await f.call(base+'/pending-drafts/'+draft.id)).draft.requestId,draft.operation.input.requestId);
  const recoveredAttempt=(await f.call(base)).visualDrafts.attempts.find(a=>a.requestId===draft.operation.input.requestId);
  assert.equal(recoveredAttempt.approvalId,c.approvalId);
  assert.equal(recoveredAttempt.context.autoRepairOf,first.requestId);
  assert.equal(recoveredAttempt.context.approval.maxCalls,2);
  assert.notEqual((await state()).members[1].requestId,second.requestId);
  const repeated=await f.call(plan+'/recover',{...input,confirmed:true});
  assert.deepEqual([repeated.retried,repeated.checks],[0,0]);
  assert.equal((await f.call(base)).visualDrafts.attempts.filter(attempt=>attempt.dispatchedAt).length,1);
  return;
 }
 if(outcome==='列表一次重试两项'){
  t.mock.timers.setTime(Date.now()+16*60000);
  await f.close();const next=await f.reopen();
  await next.call(base+'/open',{onlyIfClosed:true});
  await continueAfterRestart(next);
  assert.equal((await waitForWake(1)).currentSessionClaim.requestId,second.requestId);
  t.mock.timers.setTime(Date.now()+16*60000);
  await next.close();const cold=await f.reopen();
  await cold.call(base+'/open',{onlyIfClosed:true});
  await wait(async()=>(await state(cold)).members.every(m=>m.canRetry&&m.timeoutSkipped&&m.callsUsed===0));
  const ui=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
  const control=ui.$('#batch-visual-recover');
  const actions=control.parentElement.parentElement.children;
  assert.equal(actions[actions.length-1].id,'batch-visual-recovery');
  assert.equal(control.hidden,false);
  await ui.click('#batch-visual-recover');
  assert.match(ui.$('#batch-visual-recovery-notice').textContent,/已登记 2 项/);
  const recovered=await state(cold),replacementIds=recovered.members.map(m=>m.requestId);
  assert.equal(new Set([...replacementIds,first.requestId,second.requestId]).size,4);
  const nextNotice=await wait(async()=>{const current=await state(cold);return wakes[2]??((current.dispatchQueue.error||current.members.find(m=>m.status==='failed')?.error)&&current);});
  assert.equal(nextNotice.currentSessionClaim?.requestId,replacementIds[0],JSON.stringify(nextNotice.dispatchQueue??nextNotice));
  const replay=await cold.call(plan+'/recover',{...input,confirmed:true});
  assert.equal(replay.retried,0);assert.equal(wakes.length,3);
  assert.deepEqual((await state(cold)).members.map(m=>m.requestId),replacementIds);
  assert.ok((await cold.call(base)).visualDrafts.attempts.every(attempt=>!attempt.dispatchedAt));
  return;
 }
 if(['已签收未生图超时后继续','已授予生图许可超时则暂停','结束旧批次后独立派发同页'].includes(outcome)){
  const claimed=await nativeClaim(f);assert.equal(claimed.claimGranted,true);
  const envelope=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]),c=envelope.context;
  const receipt=await f.call(f.base+'/acknowledge',{...claim,sessionId:claimed.sessionId,sha256:claimed.handoff.sha256},{Authorization:'Bearer '+sessionToken});
  assert.equal(receipt.httpStatus,200,receipt.error);
  const permit=outcome!=='已签收未生图超时后继续';
  if(permit){
   const progress=result=>f.call(new URL(envelope.callback.url).pathname,{requestId:first.requestId,targetThreadId:currentThread,status:'running',result},{Authorization:'Bearer '+envelope.callback.token});
   for(const operation of ['execution-claim','execution-start'])assert.equal((await progress({operation,executorId:'batch-timeout-worker',coordinatorThreadId:currentThread,capacity:1,evidence:'受控执行者'})).httpStatus,200);
   assert.equal((await progress({operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).application.dispatchGranted,true);
  }
  t.mock.timers.setTime(Date.parse(receipt.expiresAt)+20*60*1000);
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  const current=await wait(async()=>{const r=await state(cold);return (permit?r.members[0].status==='unknown':r.members[0].timeoutSkipped)&&r;});
  assert.equal(current.members[0].callsUsed,permit?1:0);
  if(permit){
   assert.equal(current.members[1].status,'scheduled');assert.equal(wakes.length,1);
   const recovery=await cold.call(plan+'/recover',{...input,confirmed:true});
   assert.equal(recovery.retried,0);
   assert.ok(recovery.issues.some(issue=>issue.name===first.name));
   assert.equal(wakes.length,1);
   if(outcome==='结束旧批次后独立派发同页'){
    assert.equal((await cold.call(plan+'/cancel',{...input,confirmed:true})).httpStatus,200);
    const {review:fresh}=await cold.call(plan+'/review',{batchId:batch.id,mode:'direct',itemIds:['a','b']});
    assert.deepEqual(fresh.members.map(member=>member.itemId),['a','b']);
    assert.equal(wakes.length,1);
    const freshInput={batchId:batch.id,reviewId:fresh.id};
    assert.equal((await cold.call(plan+'/approve',{...freshInput,reviewDigest:fresh.digest,confirmed:true,authorizationEvidence:'受控确认新批次'})).httpStatus,200);
    assert.equal((await cold.call(plan+'/advance',freshInput)).httpStatus,200);
    const freshNotice=await waitForWake(1),{url:freshUrl,sessionToken:freshToken,...freshClaim}=freshNotice.currentSessionClaim;
    assert.equal(freshClaim.requestId,fresh.members[0].requestId);assert.notEqual(freshClaim.requestId,first.requestId);
    const acquired=await cold.call(new URL(freshUrl).pathname,freshClaim,{Authorization:'Bearer '+freshToken});
    assert.equal(acquired.claimGranted,true);
    const freshEnvelope=JSON.parse((await readFile(acquired.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
    assert.notEqual(freshEnvelope.context.approvalId,envelope.context.approvalId);
    const accepted=await cold.call(f.base+'/acknowledge',{...freshClaim,sessionId:acquired.sessionId,sha256:acquired.handoff.sha256},{Authorization:'Bearer '+freshToken});
    assert.equal(accepted.httpStatus,200,accepted.error);
    const reserved=await cold.call(new URL(freshEnvelope.callback.url).pathname,{requestId:freshClaim.requestId,targetThreadId:currentThread,status:'running',
     result:{operation:'execution-claim',executorId:'new-batch-worker',coordinatorThreadId:currentThread,capacity:2,evidence:'独立模拟执行者'}},{Authorization:'Bearer '+freshEnvelope.callback.token});
    assert.equal(reserved.application.executionGranted,true,reserved.error??reserved.application.queueReason);
    const original=(await cold.call(plan)).batches[0].reviews[0];
    assert.equal(original.members[0].status,'unknown');assert.equal(original.members[0].callsUsed,1);assert.equal(wakes.length,2);
   }
  }
  else{
   assert.equal(current.members[0].status,'closed');assert.match(current.members[0].error,/批次继续/);
   await continueAfterRestart(cold);
   const nextNotice=await waitForWake(1);assert.equal(nextNotice.currentSessionClaim.requestId,second.requestId);
   const historical=(await cold.call(base)).visualDrafts.requests.find(r=>r.requestId===first.requestId);
   assert.equal(historical.status,'unknown');assert.equal((await nativeClaim(cold)).claimGranted,false);
   const late=await cold.call(new URL(envelope.callback.url).pathname,{requestId:first.requestId,targetThreadId:currentThread,status:'running',
    result:{operation:'execution-claim',executorId:'late-batch-worker',coordinatorThreadId:currentThread,capacity:1,evidence:'受控迟到执行者'}},
   {Authorization:'Bearer '+envelope.callback.token});
   assert.equal(late.httpStatus,409);
  }
  return;
 }
 if(outcome==='取消批次'){
  const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');
  assert.match(ui.$('#batch-task-list').querySelector('article').children[2].textContent,/处理中 1 · 待提交 55/);
  assert.equal((await f.call(plan+'/cancel',{...input,confirmed:true})).httpStatus,200);
  await f.close();const cold=await f.reopen();
  assert.ok((await state(cold)).members.slice(1).every(m=>m.status==='closed'));
  assert.equal(wakes.length,1);return;
 }
 if(outcome==='超时待核对'||outcome.endsWith('超时重试')){
  t.mock.timers.setTime(Date.now()+900001);
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  await wait(async()=>((await cold.call(plan+'/management')).reviews[0].status==='needs-attention'));
  const r=await wait(async()=>{const review=await state(cold);return review.members[0].status==='unknown'&&review;});
  assert.deepEqual(r.members.map(m=>m.status),['unknown','scheduled']);
  assert.equal(wakes.length,1);
  assert.equal((await nativeClaim(cold)).claimGranted,false);
  const {original}=await cold.call(`${base}/visual-request-status?pageId=${first.source.pageId}&requestId=${first.requestId}`);
  assert.equal(original.closeUnstarted,true);assert.match(original.message,/签收超时.*下一项/);
  if(outcome.endsWith('超时重试')){
   const retryInput={...input,itemId:first.itemId,requestId:first.requestId,confirmed:true};
   assert.equal((await cold.call(plan+'/retry',{...retryInput,itemId:second.itemId})).httpStatus,409);
   const ui=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>ui.dispose());
   if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
   await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
   assert.equal(ui.$('#batch-visual-retry-'+first.itemId)?.textContent,'重试此图');
   assert.equal(ui.$('#batch-visual-retry-'+second.itemId),null);
   if(outcome==='中断后超时重试')recordTurn('retry-interrupted',1,'interrupted');
   if(needsReadCheck)readVerified=false;
   if(recoverReadError){
    const {saveTaskControl}=await import('../../src/editor/workflow-task-control.js');
    const p=cold.service.current(f.project.id),member=p.batchVisualCreation.batches[0].reviews[0].members[0];
    await saveTaskControl(cold.service,p.id,{stage:'visual',requestId:first.requestId,action:'stop',operationId:'existing-retry',
     batchRetry:{approvalId:member.approvalId,requestId:'saved-original-retry-id'}},()=>{});
    p.batchVisualCreation.batches[0].reviews[0].dispatchQueue.error='当前宿主的资料读取权限尚待核验；在当前 Codex 宿主核对后重新检查';await cold.service.save(p.id);
    await cold.call(base+'/open',{onlyIfClosed:true});
    assert.equal(wakes.length,1);
    assert.equal((await cold.call(plan+'/recover',{...input,confirmed:true})).httpStatus,200);
   }else if(outcome==='超时重试'){
    await ui.click('#batch-visual-back');
    assert.equal(ui.$('#batch-task-recover-'+review.id)?.textContent,'恢复批量任务');
    await ui.click('#batch-task-recover-'+review.id);
   }else await ui.click('#batch-visual-retry-'+first.itemId);
   if(outcome==='中断后超时重试'){
    await wait(async()=>(await state(cold)).dispatchQueue.interruption?.turnId==='retry-interrupted');
    assert.equal(wakes.length,1);assert.equal((await cold.call(base)).visualDrafts.requests.length,1);
    await cold.call(plan+'/resume',{...input,confirmed:true});
   }
   let offset=0;
   if(needsReadCheck){
    const diagnosticNotice=await waitForWake(1),{url:diagUrl,sessionToken:diagToken,...diagClaim}=diagnosticNotice.currentSessionClaim;
    const diagGrant=await cold.call(new URL(diagUrl).pathname,diagClaim,{Authorization:'Bearer '+diagToken});
    assert.equal(diagGrant.claimGranted,true);
    const diag=JSON.parse((await readFile(diagGrant.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
    assert.equal(diag.context.kind,'host-diagnostic');assert.equal(diag.diagnostic.images.length,1);
    const checking=await state(cold),retryRequest=checking.members[0].requestId;
    if(recoverReadError)assert.equal(retryRequest,'saved-original-retry-id');
    assert.match(checking.dispatchQueue.retryReadCheck.message,/检查.*资料/);
    assert.equal((await cold.call(base)).visualDrafts.requests.length,1);
    assert.equal((await cold.call(plan+'/retry',retryInput)).review.members[0].requestId,retryRequest);
    const reported=await cold.call(new URL(diag.callback.url).pathname,{operationId:diag.diagnostic.operationId,digest:diag.diagnostic.digest},{Authorization:'Bearer '+diag.callback.token});
    assert.equal(reported.httpStatus,200,reported.error);
    if(readCheckFails){
     await wait(async()=>((await state(cold)).dispatchQueue.retryReadCheck?.state==='blocked'));
     assert.match((await state(cold)).dispatchQueue.error,/资料.*不符/);
     await cold.call(base+'/open',{onlyIfClosed:true});assert.equal(wakes.length,2);
     assert.equal((await cold.call(base)).visualDrafts.attempts.length,1);return;
    }
    assert.equal((await waitForWake(2)).currentSessionClaim.requestId,retryRequest);offset=1;
   }
   const nextNotice=await waitForWake(1+offset),retryId=nextNotice.currentSessionClaim.requestId;
   assert.notEqual(retryId,first.requestId);assert.notEqual(retryId,second.requestId);
   const replays=await Promise.all([cold.call(plan+'/retry',retryInput),cold.call(plan+'/retry',retryInput)]);
   assert.ok(replays.every(replay=>replay.httpStatus===200&&replay.review.members[0].requestId===retryId));
   assert.equal((await cold.call(plan+'/retry',{...retryInput,requestId:retryId})).httpStatus,409);
   assert.equal(wakes.length,2+offset);
   assert.equal((await nativeClaim(cold)).claimGranted,false);
   const current=await state(cold);
   assert.deepEqual(current.members.map(m=>m.status),['queued','scheduled']);
   assert.equal(current.members[0].requestId,retryId);assert.equal(current.totalMaxCalls,r.totalMaxCalls);
   const project=await cold.call(base),old=project.visualDrafts.requests.find(request=>request.requestId===first.requestId),retried=project.visualDrafts.requests.find(request=>request.requestId===retryId);
   assert.equal(old.status,'unknown');assert.equal(retried.context.approvalId,old.context.approvalId);
   assert.equal(retried.context.inputDigest,old.context.inputDigest);
   assert.equal(project.visualDrafts.approvals.length,2);
   assert.equal(project.visualDrafts.attempts.filter(a=>a.dispatchedAt).length,0);
   await ui.dispose();await cold.close();const reopened=await f.reopen();
   assert.equal((await reopened.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
   assert.equal((await state(reopened)).members[0].requestId,retryId);
   assert.equal((await nativeClaim(reopened)).claimGranted,false);
   const retryClaim=nextNotice.currentSessionClaim;
   const {url:retryUrl,sessionToken:retryToken,...retrySelector}=retryClaim;
   const retryGrant=await reopened.call(new URL(retryUrl).pathname,retrySelector,{Authorization:'Bearer '+retryToken});
   assert.equal(retryGrant.claimGranted,true);
   if(outcome==='中断后超时重试')recordTurn('retry-received',2,'completed');
   const envelope=JSON.parse((await readFile(retryGrant.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
   const done=await reopened.call(new URL(envelope.callback.url).pathname,{requestId:retryId,targetThreadId:currentThread,status:'failed',error:'受控重试已结束'},{Authorization:'Bearer '+envelope.callback.token});
   assert.equal(done.httpStatus,200,done.error);
   await continueAfterRestart(reopened);
   await waitForWake(2+offset);
   assert.deepEqual(wakes.filter((_,index)=>!offset||index!==1).map(n=>n.currentSessionClaim.requestId),[first.requestId,retryId,second.requestId]);
   return;
  }
  assert.equal((await cold.call(base+'/visual-end-unstarted',{requestId:first.requestId,pageId:first.source.pageId,confirmed:true})).httpStatus,200);
  await continueAfterRestart(cold);
  await waitForWake(1);
  assert.deepEqual(wakes.map(n=>n.currentSessionClaim.requestId),[first.requestId,second.requestId]);return;
 }
 if(outcome==='晚签收后实际开始'){
  const sent=await wait(async()=>{const record=(await f.call(base)).visualDrafts.requests[0];return record.status==='queued'&&record;});
  t.mock.timers.setTime(Date.parse(sent.createdAt)+12*60*1000);
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  const {original}=await cold.call(`${base}/visual-request-status?pageId=${first.source.pageId}&requestId=${first.requestId}`);
  assert.equal(original.state,'queued');assert.match(original.message,/等待签收/);
  const members=(await state(cold)).members;
  assert.deepEqual(members.map(m=>m.status),['queued','scheduled']);
  assert.equal(members[0].waitingForReceipt,true);
  const claimed=await nativeClaim(cold);assert.equal(claimed.claimGranted,true,claimed.error);
  const envelope=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
  const claimHeaders={Authorization:'Bearer '+sessionToken};
  const receipt=await cold.call(f.base+'/acknowledge',{...claim,sessionId:claimed.sessionId,sha256:claimed.handoff.sha256},claimHeaders);
  assert.equal(receipt.httpStatus,200,receipt.error);
  assert.equal(Date.parse(receipt.expiresAt)-Date.parse(receipt.receivedAt),480000);
  assert.equal((await state(cold)).members[0].waitingForReceipt,undefined);
  t.mock.timers.setTime(Date.parse(receipt.receivedAt)+7*60*1000);
  const callback=new URL(envelope.callback.url).pathname,headers={Authorization:'Bearer '+envelope.callback.token};
  const progress=operation=>cold.call(callback,{requestId:first.requestId,targetThreadId:currentThread,status:'running',
   result:{operation,executorId:'batch-serial-worker',coordinatorThreadId:currentThread,capacity:1,evidence:'受控执行者'}},headers);
  const reserved=await progress('execution-claim');assert.equal(reserved.application?.executionGranted,true,reserved.error);
  const started=await progress('execution-start');assert.equal(started.application?.status,'execution-started',started.error);
  assert.equal((await nativeClaim(cold)).claimGranted,false);
  assert.equal(wakes.length,1);
  assert.equal((await cold.call(base)).visualDrafts.attempts.filter(a=>a.dispatchedAt).length,0);
  return;
 }
 const claimed=await nativeClaim(f);assert.equal(claimed.claimGranted,true);
 const envelope=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
 await f.close();const cold=await f.reopen();
 t.mock.timers.setTime(Date.now()+60000);
 const done=await cold.call(new URL(envelope.callback.url).pathname,{requestId:first.requestId,targetThreadId:currentThread,status:'failed',error:'受控执行已结束'},{Authorization:'Bearer '+envelope.callback.token});
 assert.equal(done.httpStatus,200,done.error);
 await continueAfterRestart(cold);
 await waitForWake(1);
 assert.deepEqual(wakes.map(n=>n.currentSessionClaim.requestId),[first.requestId,second.requestId]);
 const project=await cold.call(base),nextRequest=project.visualDrafts.requests.find(r=>r.requestId===second.requestId);
 assert.equal(Date.parse(nextRequest.createdAt),Date.now());
 assert.equal(Date.parse(nextRequest.responseWait.expiresAt)-Date.parse(nextRequest.createdAt),900000);
 assert.equal(project.visualDrafts.attempts.filter(a=>a.dispatchedAt).length,0);
});

test('恢复首稿队列时自动检查每页，某页检查失败后按原请求继续下一页',async t=>{
 let busy=true;
 let verifiedPage;
 const unchecked=new Set(),wakes=[];
 const f=await nativeFixture(t,{codex:{...verifiedBusinessHost,
  async verifyAvailability(context){return {...await verifiedBusinessHost.verifyAvailability(context),activity:{state:busy?'busy':'idle',turnId:'batch-read-turn'}};},
  async verifyHostAccess(input){return unchecked.has(input.input.pageId)?{status:'unverified'}:verifiedBusinessHost.verifyHostAccess(input);},
  async verifyHostProbe({challenge}){
   const readable=challenge.images.includes(verifiedPage.input.structureReference.path);
   if(readable)unchecked.delete(verifiedPage.source.pageId);
   return {status:'verified',files:challenge.files.map(file=>({...file,readable})),viewedImages:readable?challenge.images:[]};
  },
  transport:{async submit(){assert.fail('应沿已绑定主聊天');},async wake(notice){wakes.push(notice);return {accepted:true};}}
 }});
 assert.equal((await connectRole(f,'planning','recovered-queue-read')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,path=base+'/batch-visual',png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=['a','b'].map(id=>({id,bytes:labeledPng(png,id)}));
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'recovered-queue-read',sourceKind:'files',entries:files.map(({id,bytes})=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length}))});
 for(const {id,bytes} of files)assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')})).item.status,'imported');
 const settings={functions:'保留原功能',visualRequirements:'采用暖色',creationControls:{style:'change',layout:'preserve'},scope:'每页一张',maxCalls:2};
 assert.equal((await f.call(path+'/settings',{batchId:batch.id,settings})).httpStatus,200);
 const {review}=await f.call(path+'/review',{batchId:batch.id,mode:'direct',itemIds:['a','b']});
 const target={batchId:batch.id,reviewId:review.id,confirmed:true},[first,second]=review.members;
 verifiedPage=second;
 assert.equal((await f.call(path+'/approve',{...target,reviewDigest:review.digest,authorizationEvidence:'受控恢复逐页检查'})).httpStatus,200);
 assert.equal((await f.call(path+'/advance',target)).httpStatus,200);
 const state=async()=>(await f.call(path)).batches[0].reviews[0];
 const wait=async predicate=>{for(let i=0;i<450;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,15));}assert.fail('等待恢复队列动作超时');};
 await wait(async()=>(await state()).dispatchQueue.hostWait);
 for(const member of [first,second])unchecked.add(member.source.pageId);
 busy=false;
 await f.call(path+'/advance',target);
 await wait(async()=>(await state()).dispatchQueue.error?.includes('当前宿主的资料读取权限尚待核验'));
 const management=(await f.call(path+'/management')).reviews[0];
 assert.equal(management.recovery.continueQueue,true);
 assert.match(management.reason,/恢复后会自动逐页核对/);
 await Promise.all([f.call(path+'/recover',target),f.call(path+'/recover',target)]);
 for(const [i,member] of [first,second].entries()){
  const notice=await wait(()=>wakes.filter(item=>item.visualPreflight)[i]);
  const {url,sessionToken,...selectors}=notice.currentSessionClaim;
  const claimed=await f.call(new URL(url).pathname,selectors,{Authorization:'Bearer '+sessionToken});
  assert.equal(claimed.claimGranted,true);
  const diagnostic=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
  assert.equal(diagnostic.context.visualRequestId,member.requestId);
  assert.deepEqual(diagnostic.diagnostic.images,[member.input.structureReference.path]);
  const reported=await f.call(new URL(diagnostic.callback.url).pathname,{operationId:diagnostic.diagnostic.operationId,digest:diagnostic.diagnostic.digest},{Authorization:'Bearer '+diagnostic.callback.token});
  assert.equal(reported.httpStatus,200,reported.error);
 }
 await wait(()=>wakes.find(wake=>wake.currentSessionClaim.requestId===second.requestId));
 const restored=await state();
 assert.equal(restored.members[0].status,'failed');assert.match(restored.members[0].error,/检查未通过/);
 assert.equal(restored.members[0].callsUsed,0);
 assert.equal((await f.call(base)).visualDrafts.requests.some(r=>r.requestId===first.requestId),false);
 assert.equal(wakes.filter(wake=>wake.visualPreflight).length,2);
});

for(const baseline of ['通过','失败','缺底图','恢复旧规划缺底图','底图变化','规划时取消','暂停与恢复','原版本缺失','暂停时延后修订','暂停时对话修底图'])test('批量换风格先调用 change-ui-style 规划整批：'+baseline,async t=>{
 let coordinatorBusy=baseline==='缺底图';
 let coordinatorInterrupted=false;
 const missingBase=baseline==='缺底图'||baseline==='恢复旧规划缺底图';
 const pausedRepair=baseline==='暂停时延后修订',dialogueRepair=baseline==='暂停时对话修底图';
 let dialogueReadVerified=true;
 const wakes=[],f=await nativeFixture(t,{codex:{batchStylePlanning:true,...verifiedBusinessHost,
  async verifyAvailability(context){return {...await verifiedBusinessHost.verifyAvailability(context),activity:{state:coordinatorInterrupted?'interrupted':coordinatorBusy?'busy':'idle',turnId:'style-coordinator-turn'}};},
  async verifyHostAccess(input){if(!dialogueReadVerified&&input.input.dialogueBatchRepair)return {status:'unverified'};const access=await verifiedBusinessHost.verifyHostAccess(input);return {...access,files:access.files.filter(file=>file.path!==input.input.batchStyle?.base?.path)};},
  ...(dialogueRepair?{verifyHostProbe:async({challenge})=>{
   dialogueReadVerified=true;
   return {status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images};
  }}:{}),
  transport:{async submit(){assert.fail('批量换风格沿原主聊天');},async wake(notice){wakes.push(notice);return {accepted:true};}}}});
 assert.equal((await connectRole(f,'planning','batch-style-plan')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,path=base+'/batch-visual',png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=['引导','Loading','底图','独立页'].map(name=>({name,bytes:labeledPng(png,name)}));
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'style-plan-fixture',sourceKind:'files',entries:files.map(({name,bytes},i)=>({id:`page-${i}`,name:name+'.png',relativePath:name+'.png',size:bytes.length}))});
 for(const [{name,bytes},i] of files.map((file,i)=>[file,i]))assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:`page-${i}`,base64:bytes.toString('base64')})).item.status,'imported',name);
 const refs=await Promise.all(['风格','结构'].map(name=>f.call(base+'/references',{name:name+'.png',role:'style',png:labeledPng(png,name).toString('base64'),includeReferenceId:true})));
 assert.ok(refs.every(item=>item.httpStatus===200&&item.referenceId));
 const settings={visualRequirements:'换为暗金风格',creationControls:{style:'change',layout:'change'},scope:'每页一张',maxCalls:pausedRepair||dialogueRepair?2:1,stopCondition:'得到一张即停止',
  referenceBindings:refs.map((ref,i)=>({referenceId:ref.referenceId,purpose:i===0?'style':'layout',scope:'整个界面'}))};
 assert.equal((await f.call(path+'/settings',{batchId:batch.id,settings})).httpStatus,200);
 const {review}=await f.call(path+'/review',{batchId:batch.id,mode:'direct',itemIds:files.map((_,i)=>`page-${i}`),
  ...(baseline==='通过'?{canvasOperationId:'00000000-0000-0000-0000-000000000016',canvasSettings:settings}:{})});
 const input={batchId:batch.id,reviewId:review.id};
 assert.equal((await f.call(path+'/approve',{...input,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控逐页审批'})).httpStatus,200);
 const wait=async predicate=>{const deadline=Date.now()+7500;while(Date.now()<deadline){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,20));}assert.fail('受控工作流等待超时');};
 const claim=async(notice,editor=f)=>{const {url,sessionToken,...selectors}=notice.currentSessionClaim;const receipt=await editor.call(new URL(url).pathname,selectors,{Authorization:'Bearer '+sessionToken});assert.equal(receipt.claimGranted,true,JSON.stringify(receipt));return {receipt,selectors,sessionToken,envelope:JSON.parse((await readFile(receipt.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1])};};
 assert.equal((await f.call(path+'/advance',input)).httpStatus,200);
 if(coordinatorBusy){
  const waiting=await wait(async()=>{const {reviews:[value]}=await f.call(path+'/management');return value.reason?.includes('主聊天正在处理当前回合')&&value;});
  assert.equal(waiting.status,'scheduled');assert.equal(wakes.length,0);
  coordinatorBusy=false;
 }
 const {envelope,receipt:planReceipt}=await claim(await wait(()=>wakes[0]));
 assert.equal(planReceipt.batchStylePlan,true);
 assert.equal(envelope.context.kind,'batch-style-plan');
 assert.match(envelope.text,/禁止.*个人 Skill/);
 const {workflow,resources}=await f.call('/api/canvas/restyle/workflow',{});
 assert.deepEqual(envelope.context.workflow,workflow);
 assert.deepEqual(review.workflow,workflow);
 for(const name of ['SKILL.md','references/screen-checkpoints.md','references/prompt-templates.md','references/theme-and-asset-profiles.md']){
  const rule=envelope.context.skillFiles.find(file=>file.name===name);
  assert.equal(rule.path,resources[name]);
  assert.equal(rule.sha256,createHash('sha256').update(await readFile(rule.path)).digest('hex'));
 }
 assert.equal(envelope.context.maxCalls,0);
 assert.match(envelope.text,/没有匹配底图.*其他独立页继续/);
 assert.deepEqual(envelope.context.pages.map(page=>page.name),files.map(item=>item.name+'.png'));
 assert.match(envelope.text,/change-ui-style/);
 assert.equal((await f.call(base)).visualDrafts.attempts.length,0);
 const management=(await f.call(path+'/management')).reviews[0];assert.equal(management.status,'planning');assert.equal(management.canCancel,true);assert.equal(management.callsUsed,0);
 if(baseline==='通过'){
  const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');
  const card=ui.$('#batch-task-list').querySelector('article');
  assert.match(card.children[1].textContent,/正在逐页规划/);assert.match(card.children[3].textContent,/尚未生图/);
  await ui.click('#batch-task-view-'+review.id);assert.match(ui.$('#batch-visual-next-step').textContent,/底图依赖，尚未生图/);
  await ui.click('#batch-visual-back');assert.equal(ui.$('#batch-tasks-button').getAttribute('aria-current'),'true');
  await ui.dispose();
 }
 assert.equal((await f.call(path+'/advance',input)).httpStatus,200);
 assert.equal(wakes.length,1);
 const [guide,loading,foundation,independent]=envelope.context.pages;
 const specs=[{kind:'guide_overlay',family:'战役',basePageId:foundation.pageId,current:['白手指指向布阵','前往布阵'],lower:['底栏和开始游戏'],changes:['蒙层和布阵高亮区域']},
  {kind:'loading',family:'加载',current:['三名士兵','满格加载条','健康游戏忠告']},
  {kind:'full_screen_base',family:'战役',current:['开始游戏','底栏布阵']},
  {kind:'full_screen_base',family:'独立页',current:['独立入口']}];
 if(missingBase){delete specs[0].basePageId;specs[0].blockedReason='本批没有对应的战役底图。';}
 const pages=[guide,loading,foundation,independent].map((page,i)=>({pageId:page.pageId,sourceSha256:page.source.sha256,shared:[],lower:[],occluded:[],changes:[],style:'暗金细边',...specs[i]}));
 const reply=(pages,editor=f)=>editor.call(new URL(envelope.callback.url).pathname,{requestId:envelope.requestId,targetThreadId:currentThread,status:'completed',response:'已逐图核对并规划',source:{host:'local',interface:'controlled style plan',responseId:'batch-style-plan'},result:{planDigest:envelope.context.planDigest,imageCalls:0,pages}},{Authorization:'Bearer '+envelope.callback.token});
 if(baseline==='规划时取消'){
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  assert.equal((await cold.call(path+'/cancel',{...input,confirmed:true})).httpStatus,200);
  assert.equal((await reply(pages,cold)).httpStatus,409);
  assert.equal((await cold.call(path+'/management')).reviews[0].status,'cancelled');assert.equal(wakes.length,1);
  return;
 }
 assert.equal((await reply(pages.slice(1))).httpStatus,409);
 assert.equal((await reply([{...pages[0],blockedReason:undefined,basePageId:loading.pageId},...pages.slice(1)])).httpStatus,409);
 assert.equal(wakes.length,1);
 if(baseline==='恢复旧规划缺底图')coordinatorBusy=true;
 assert.equal((await reply(pages)).httpStatus,200);
 if(baseline==='恢复旧规划缺底图'){
  const project=f.service.current(f.project.id),saved=project.batchVisualCreation.batches[0].reviews[0];
  // 模拟旧版已经把缺少底图的依赖页放进独立生成名单，且仍未派发。
  saved.dispatchQueue.independentPageIds=[guide.pageId];
  await f.service.save(project.id);
  const blocked=(await f.call(path+'/management')).reviews[0];
  assert.match(blocked.recovery.issues.find(item=>item.itemId==='page-0').message,/缺少同状态底图/);
  const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');
  assert.match(ui.$('#batch-task-list').querySelectorAll('li')[0].textContent,/缺少同状态底图/);
  coordinatorBusy=false;
  assert.equal((await f.call(path+'/recover',{...input,confirmed:true})).httpStatus,200);
 }
 const first=await claim(await wait(()=>wakes[1]));
 const checkLoading=({envelope:{context}})=>{
  assert.equal(context.pageId,loading.pageId);
  assert.match(context.parameters.prompt,/健康游戏忠告/);
  assert.match(context.parameters.prompt,/设置.*入口|新增.*入口/);
  assert.deepEqual(context.canvasReview.images.map(image=>image.purpose),['layout-source','style','layout']);
  assert.equal(context.parameters.referenced_image_paths[0],loading.source.path);
  assert.match(context.canvasReview.checks.find(check=>check.id==='page-specification').requirement,/健康游戏忠告/);
 };
 const send=(job,event,editor=f)=>editor.call(new URL(job.envelope.callback.url).pathname,{requestId:job.envelope.requestId,targetThreadId:currentThread,...event},{Authorization:'Bearer '+job.envelope.callback.token});
 if(missingBase){
  checkLoading(first);
  const {members}=(await f.call(path)).batches[0].reviews[0];
  assert.equal(members[0].status,'blocked');
  assert.equal(members[0].callsUsed,0);
  assert.equal((await f.call(base)).visualDrafts.attempts.some(item=>item.context.pageId===guide.pageId),false);
  return;
 }
 assert.equal((await f.call(path)).batches[0].reviews[0].members[0].status,'awaiting-base');
 const baseJob=first,c=baseJob.envelope.context;
 assert.deepEqual(c.batchStyle.workflow,workflow);
 assert.equal(c.pageId,foundation.pageId,'优先派发能解锁后续页面的底图');
 if(pausedRepair)assert.equal((await f.call(path+'/dispatch-pause',{...input,paused:true})).httpStatus,200);
 if(baseline==='原版本缺失'){
  assert.equal((await f.call(path+'/dispatch-pause',{...input,paused:true})).httpStatus,200);
  const project=f.service.current(f.project.id);
  project.batchVisualCreation.batches[0].reviews[0].workflow.version='change-ui-style-历史';
  await f.service.save(project.id);
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  const resume=await cold.call(path+'/dispatch-pause',{...input,paused:false});
  assert.equal(resume.httpStatus,503);
  assert.match(resume.error,/历史.*恢复/);
  assert.equal((await cold.call(path+'/management')).reviews[0].status,'paused');
  assert.equal((await cold.call(path+'/management')).reviews[0].callsUsed,0);
  assert.equal(wakes.length,2);
  return;
 }
 if(baseline==='暂停与恢复'){
  const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');
  const buttonId='#batch-task-dispatch-'+review.id;
  assert.equal(ui.$(buttonId).textContent,'暂停派发');
  await ui.click(buttonId);
  assert.equal(ui.$(buttonId).textContent,'继续派发');
  assert.equal((await f.call(path+'/management')).reviews[0].status,'paused');
  assert.equal((await f.call(path+'/recover',{...input,confirmed:true})).httpStatus,409);
  await ui.click('#batch-task-view-'+review.id);
  assert.match(ui.$('#batch-visual-next-step').textContent,/本批已暂停派发/);
  assert.ok(ui.$('#batch-visual-next-step').textContent.includes(workflow.version));
  await ui.dispose();
 }
 const ack=await f.call(f.base+'/acknowledge',{...baseJob.selectors,sessionId:baseJob.receipt.sessionId,sha256:baseJob.receipt.handoff.sha256},{Authorization:'Bearer '+baseJob.sessionToken});
 assert.equal(ack.httpStatus,200,ack.error);
 for(const result of [directVisualReserve,directVisualStart])assert.equal((await send(baseJob,{status:'running',result})).httpStatus,200);
 const permit=await send(baseJob,{status:'running',result:{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters}});
 assert.equal(permit.application.dispatchGranted,true);
 const raw=JSON.stringify({image:png.toString('base64')}),sha=value=>createHash('sha256').update(value).digest('hex');
 await writeFile(c.storage.rawResultPath,raw);
 const result={projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(png)}};
 const {controlledCanvasReview}=await import('../../test-support/visual-review.js');
 const canvasReview=controlledCanvasReview(c,sha(png));
 if(baseline==='失败')canvasReview.items['page-specification']={status:'failed',evidence:'没有保留底栏布阵'};
 if(pausedRepair)canvasReview.items['page-specification']={status:'failed',evidence:'底栏布阵入口缺失',revisionInstruction:'补回底栏布阵入口'};
 const returned=await send(baseJob,{status:'completed',response:'受控底图及审核返回',source:{host:'local',interface:'controlled fixture',responseId:'style-base'},result:{...result,canvasReview}});
 assert.equal(returned.httpStatus,200,returned.error);
 if(pausedRepair){
  assert.equal(returned.application.status,'review-failed');
  assert.equal(wakes.length,2);
  assert.equal((await f.call(path+'/management')).reviews[0].callsUsed,1);
  assert.equal((await f.call(path+'/dispatch-pause',{...input,paused:false})).httpStatus,200);
  const repair=await claim(await wait(()=>wakes.find(n=>n.currentSessionClaim?.requestId.startsWith('visual-repair-'))));
  assert.equal(repair.envelope.context.autoRepairOf,baseJob.envelope.requestId);
  assert.equal(repair.envelope.context.approvalId,c.approvalId);
  assert.equal(repair.envelope.context.parentCandidateId,returned.application.candidateId);
  assert.equal((await f.call(path+'/management')).reviews[0].callsUsed,1);
  return;
 }
 if(baseline==='暂停与恢复'){
  assert.equal(wakes.length,2);
  const project=f.service.current(f.project.id),queue=project.batchVisualCreation.batches[0].reviews[0].dispatchQueue;
  queue.interruption={threadId:currentThread,turnId:'style-coordinator-turn'};
  await f.service.save(project.id);
  coordinatorInterrupted=true;
  await f.close();const cold=await f.reopen();
  assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
  const manage=async()=>(await cold.call(path+'/management')).reviews[0];
  const saved=(await cold.call(path)).batches[0].reviews[0];
  assert.deepEqual(saved.workflow,workflow);
  assert.equal(saved.stylePlan.requestId,envelope.requestId);
  assert.equal((await manage()).status,'paused');assert.equal((await manage()).callsUsed,1);
  assert.equal((await cold.call(path+'/advance',input)).httpStatus,200);
  assert.equal(wakes.length,2);
  const ui=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>ui.dispose());
  if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
  await ui.click('#batch-tasks-button');await ui.click('#batch-task-dispatch-'+review.id);
  const continued=await claim(await wait(()=>wakes[2]),cold);
  assert.equal(continued.envelope.context.pageId,guide.pageId);
  assert.deepEqual(continued.envelope.context.batchStyle.workflow,workflow);
  assert.equal(continued.envelope.context.batchStyle.base.sha256,sha(png));
  assert.equal((await manage()).callsUsed,1);
  assert.equal((await cold.call(base)).visualDrafts.attempts.filter(item=>item.context.pageId===foundation.pageId).length,1);
  return;
 }
 const follow=await claim(await wait(()=>wakes[2])),followContext=follow.envelope.context;
 if(baseline==='失败'){
  checkLoading(follow);
  const waiting=(await f.call(path)).batches[0].reviews[0].members[0];assert.equal(waiting.status,'awaiting-base');assert.match(waiting.error,/未通过独立审核/);
  assert.equal((await f.call(base)).visualDrafts.attempts.some(item=>item.context.pageId===guide.pageId),false);
  const recovery=await f.call(path+'/recover',{...input,confirmed:true});
  assert.match(recovery.issues.find(item=>item.itemId==='page-0').message,/未通过独立审核/);
  assert.equal((await send(follow,{status:'failed',error:'受控结束 Loading，未生图'})).httpStatus,200);
  const nextIndependent=await claim(await wait(()=>wakes[3]));
  assert.equal(nextIndependent.envelope.context.pageId,independent.pageId);
  assert.equal((await f.call(base)).visualDrafts.attempts.some(item=>item.context.pageId===guide.pageId),false);
  return;
 }
 assert.equal(followContext.pageId,guide.pageId);
 assert.deepEqual(followContext.parameters.referenced_image_paths,[c.storage.candidatePngPath,guide.source.path]);
 assert.deepEqual(followContext.canvasReview.images.map(image=>image.purpose),['family-base','layout-source']);
 assert.match(followContext.parameters.prompt,/第 1 张是已验收的同族底图/);
 assert.match(followContext.parameters.prompt,/全屏要求和风格说明也只应用于这些变化区域/);
 assert.match(followContext.parameters.prompt,/白手指指向布阵.*前往布阵/);
 assert.match(followContext.canvasReview.checks.find(check=>check.id==='page-specification').requirement,/蒙层和布阵高亮区域/);
 assert.equal(wakes.length,3);
 if(dialogueRepair){
  assert.equal((await f.call(path+'/dispatch-pause',{...input,paused:true})).httpStatus,200);
  async function finishGuide(job,key,pass){
   const c=job.envelope.context;
   const ack=await f.call(f.base+'/acknowledge',{...job.selectors,sessionId:job.receipt.sessionId,sha256:job.receipt.handoff.sha256},{Authorization:'Bearer '+job.sessionToken});
   assert.equal(ack.httpStatus,200,ack.error);
   for(const result of [directVisualReserve,directVisualStart])assert.equal((await send(job,{status:'running',result})).httpStatus,200);
   const permit=await send(job,{status:'running',result:{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters}});
   assert.equal(permit.application.dispatchGranted,true,permit.error);
   const bytes=labeledPng(png,key),raw=JSON.stringify({image:bytes.toString('base64')});await writeFile(c.storage.rawResultPath,raw);
   const review=controlledCanvasReview(c,sha(bytes));
   if(!pass)review.items['page-specification']={status:'failed',evidence:'下层底栏被重绘',revisionInstruction:'恢复同族底图'};
   return send(job,{status:'completed',response:'受控引导图审核',source:{host:'local',interface:'controlled fixture',responseId:key},
    result:{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(bytes)},canvasReview:review}});
  }
  const previous=await finishGuide(follow,'old-guide',false);
  assert.equal(previous.application?.status,'review-failed',previous.error);
  const command={operationId:'00000000-0000-0000-0000-000000000044',text:'修图 引导：恢复同族底图，只修改手势'};
  const live=f.service.current(f.project.id),foundationCandidate=live.visualDrafts.candidates.find(item=>item.id===returned.application.candidateId);
  foundationCandidate.canvasReview.status='failed';
  const missing=await f.call(base+'/project-dialogue/batch-repair',command);
  assert.equal(missing.httpStatus,409,missing.error);assert.match(missing.error,/底图.*通过独立审核/);
  assert.equal(wakes.length,3);
  foundationCandidate.canvasReview.status='pass';
  dialogueReadVerified=false;
  const launched=await f.call(base+'/project-dialogue/batch-repair',command);
  assert.equal(launched.httpStatus,200,launched.error);
  assert.equal(launched.waiting,true);assert.match(launched.message,/检查主聊天|只读/);
  const notice=await wait(()=>wakes.find(wake=>wake.visualPreflight));
  const diagnostic=(await claim(notice)).envelope;
  assert.equal(diagnostic.context.visualRequestId,launched.id);
  assert.ok(diagnostic.diagnostic.images.includes(guide.source.path));
  assert.ok(diagnostic.diagnostic.images.includes(c.storage.candidatePngPath));
  assert.ok(!diagnostic.diagnostic.images.includes(loading.source.path));
  assert.equal(wakes.some(wake=>wake.currentSessionClaim?.requestId===launched.id),false);
  const checked=await f.call(new URL(diagnostic.callback.url).pathname,{operationId:diagnostic.diagnostic.operationId,digest:diagnostic.diagnostic.digest},{Authorization:'Bearer '+diagnostic.callback.token});
  assert.equal(checked.httpStatus,200,checked.error);
  const repair=await claim(await wait(()=>wakes.find(wake=>wake.currentSessionClaim?.requestId===launched.id)));
  const repaired=repair.envelope.context;
  assert.equal(repaired.approvalId,followContext.approvalId);
  assert.equal(repaired.parentCandidateId,previous.application.candidateId);
  assert.equal(repaired.parameters.referenced_image_paths[0],c.storage.candidatePngPath);
  assert.ok(!repaired.parameters.referenced_image_paths.includes(followContext.storage.candidatePngPath));
  assert.match(repaired.parameters.prompt,/恢复同族底图，只修改手势/);
  assert.match(repaired.canvasReview.checks.find(check=>check.id==='page-specification').requirement,/共享区域及下层界面/);
  assert.equal((await finishGuide(repair,'repaired-guide',true)).httpStatus,200);
  const final=await f.call(base+'/project-dialogue/batch-repair?id='+launched.id);
  assert.match(final.message,/已通过审核/);
  assert.equal((await f.call(path+'/management')).reviews[0].status,'paused');
  const exhausted=await f.call(base+'/project-dialogue/batch-repair',{...command,operationId:'00000000-0000-0000-0000-000000000045'});
  assert.equal(exhausted.httpStatus,409,exhausted.error);assert.match(exhausted.error,/已用完/);
  assert.equal(wakes.length,5);
  return;
 }
 if(baseline==='底图变化'){
  await writeFile(c.storage.candidatePngPath,labeledPng(png,'底图已变化'));
  const ack=await f.call(f.base+'/acknowledge',{...follow.selectors,sessionId:follow.receipt.sessionId,sha256:follow.receipt.handoff.sha256},{Authorization:'Bearer '+follow.sessionToken});
  assert.equal(ack.httpStatus,200,ack.error);
  for(const result of [directVisualReserve,directVisualStart])assert.equal((await send(follow,{status:'running',result})).httpStatus,200);
  const denied=await send(follow,{status:'running',result:{operation:'claim-dispatch',attemptId:followContext.attemptId,inputDigest:followContext.inputDigest,parameters:followContext.parameters}});
  assert.equal(denied.status,'failed',denied.error);assert.equal(denied.application.dispatchGranted,false);assert.match(denied.error,/原图|底图|原始/);
  assert.equal((await f.call(path)).batches[0].reviews[0].members[0].callsUsed,0);
  const next=await claim(await wait(()=>wakes[3]));checkLoading(next);
  assert.equal((await send(next,{status:'failed',error:'受控结束 Loading，未生图'})).httpStatus,200);
  const last=await claim(await wait(()=>wakes[4]));assert.equal(last.envelope.context.pageId,independent.pageId);
 }
});

for(const quick of [true,false])test(`批量本地排队等待主聊天，两个名额可重叠且归档后不等独立审核：${quick?'一键':'分步'}`,async t=>{
 const {checkCapabilities,verifyHostAccess}=verifiedBusinessHost;
 const wakes=[],f=await nativeFixture(t,{codex:{checkCapabilities,verifyHostAccess,transport:{
  async submit(){assert.fail('应复用已绑定的主聊天');},async wake(notice){wakes.push(notice);return {accepted:true};}
 }}});
 assert.equal((await connectRole(f,'planning','batch-parallel')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,path=base+'/batch-visual',png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=['missing','a','b','c','d'].map(id=>({id,bytes:labeledPng(png,id)}));
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'parallel-fixture',sourceKind:'files',entries:files.map(({id,bytes})=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length}))});
 for(const {id,bytes} of files)assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')})).item.status,'imported');
 const settings={functions:'保留原功能',visualRequirements:'采用暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'每页一张',maxCalls:1,stopCondition:'收到一张即停止'};
 assert.equal((await f.call(path+'/settings',{batchId:batch.id,settings})).httpStatus,200);
 const {review}=await f.call(path+'/review',{batchId:batch.id,mode:'direct',itemIds:files.map(file=>file.id),
  ...(quick?{canvasSettings:settings,canvasOperationId:'00000000-0000-0000-0000-000000000021'}:{})});
 const input={batchId:batch.id,reviewId:review.id};
 assert.equal((await f.call(path+'/approve',{...input,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控确认'})).httpStatus,200);
 const [missing,...members]=review.members,{revision}=await f.call(base);
 assert.equal((await f.call(base+'/delete-page',{pageId:missing.source.pageId,revision,operationId:'parallel-deleted-source'})).httpStatus,200);
 const wait=async(predicate,message)=>{for(let i=0;i<360;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,20));}assert.fail(message);};
 const state=async(editor=f)=>(await editor.call(path)).batches[0].reviews[0];
 const recordTurn=(turnId,ordinal,status)=>{
  const db=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT)');
  db.prepare('INSERT INTO thread_turns VALUES(?,?,?,?)').run(currentThread,turnId,ordinal,status);db.close();
 };
 const job=async(index,editor=f)=>{
  const notice=await wait(()=>wakes[index-1],`等待派发第 ${index} 页`),{url,sessionToken,...claim}=notice.currentSessionClaim;
  assert.equal(claim.requestId,members[index-1].requestId);
  const granted=await editor.call(new URL(url).pathname,claim,{Authorization:'Bearer '+sessionToken});assert.equal(granted.claimGranted,true);
  const envelope=JSON.parse((await readFile(granted.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]),c=envelope.context;
  assert.equal((await editor.call(f.base+'/acknowledge',{...claim,sessionId:granted.sessionId,sha256:granted.handoff.sha256},{Authorization:'Bearer '+sessionToken})).httpStatus,200);
  const send=(result,status='running')=>editor.call(new URL(envelope.callback.url).pathname,{requestId:envelope.requestId,targetThreadId:currentThread,status,result,
   ...(status==='completed'?{response:'受控原图',source:{host:'local',interface:'controlled fixture',responseId:'parallel-archive'}}:{})},{Authorization:'Bearer '+envelope.callback.token});
  const worker={...directVisualExecutor,executorId:`parallel-worker-${index}`,capacity:2};
  const start=async()=>{
   assert.equal((await send({...worker,operation:'execution-claim'})).application?.executionGranted,true);
   assert.equal((await send({...worker,operation:'execution-start'})).application?.status,'execution-started');
  };
  const permit=async()=>assert.equal((await send({operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).application?.dispatchGranted,true);
  const markUnknown=()=>send({operation:'image-call-unconfirmed',attemptId:c.attemptId,requestDigest:c.requestDigest,executorId:worker.executorId});
  return {c,send,start,permit,markUnknown};
 };
 recordTurn('coordinator-busy',1,'inProgress');
 assert.equal((await f.call(path+'/advance',input)).httpStatus,200);
 await wait(async()=>(await state()).dispatchQueue.hostWait||wakes.length,'主聊天忙时应保留在本地队列');
 assert.equal(wakes.length,0);
 assert.equal((await f.call(base)).visualDrafts.requests.length,0);
 const waiting=await state();
 assert.equal(waiting.members[0].status,'failed');
 assert.match(waiting.members[0].error,/来源界面或原图已变化/);
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>ui.dispose());
 if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
 await ui.click('#batch-tasks-button');await ui.click('#batch-task-view-'+review.id);
 assert.match(ui.$('#batch-visual-next-step').textContent,/主聊天正在处理当前回合/);
 await ui.click('#batch-visual-back');
 await ui.click('#batch-task-records-'+review.id);
 assert.equal(ui.$('#task-recovery-scope').value,'batch');
 assert.equal(ui.$('#task-recovery-batch').value,batch.id);
 const progress=member=>ui.$('#task-progress-'+member.requestId)?.textContent;
 assert.match(progress(missing),/失败.*来源界面或原图已变化/);
 for(const member of members)assert.match(progress(member),/本地排队.*主聊天正在处理当前回合/);
 await ui.click('#task-recovery-back');
 assert.equal(ui.document.activeElement.id,'batch-task-records-'+review.id);
 await ui.dispose();
 recordTurn('coordinator-interrupted',2,'interrupted');
 assert.equal((await f.call(path+'/advance',input)).httpStatus,200);
 await wait(async()=>(await state()).dispatchQueue.interruption?.turnId==='coordinator-interrupted','应保留原中断');
 assert.equal(wakes.length,0);
 recordTurn('coordinator-idle',3,'completed');
 const readMember=async(index,editor=f)=>{
  const {tasks}=await editor.call(base+'/task-recovery');
  const found=tasks.filter(task=>task.requestId===members[index].requestId);
  assert.equal(found.length,1);
  return found[0];
 };
 const first=await job(1);
 assert.equal((await readMember(0)).progress,'dispatched');
 await first.start();
 assert.equal((await readMember(0)).progress,'running');
 assert.equal(wakes.length,1,'没有生图许可时不提前派下一页');
 await first.permit();
 const second=await job(2);await second.start();await second.permit();
 assert.equal((await second.markUnknown()).status,'unknown');
 await Promise.all(Array.from({length:4},()=>f.call(path+'/advance',input)));
 await wait(async()=>(await state()).dispatchQueue.capacityWait,'两份原许可仍占用现有名额');
 assert.equal(wakes.length,2);
 assert.deepEqual((await state()).members.slice(3).map(m=>m.status),['scheduled','scheduled']);
 const unknown=await readMember(1);
 assert.equal(unknown.progress,'unknown');
 assert.deepEqual(unknown.budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:1,remainingCalls:0});
 assert.match((await readMember(2)).reason,/共享执行名额已满/);
 const sha=value=>createHash('sha256').update(value).digest('hex'),raw=JSON.stringify({image:png.toString('base64')});
 await writeFile(first.c.storage.rawResultPath,raw);
 const archived=await first.send({operation:'archive-visual-return',projectId:first.c.projectId,pageId:first.c.pageId,attemptId:first.c.attemptId,inputDigest:first.c.inputDigest,
  requestDigest:first.c.requestDigest,rawResultPath:first.c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(png)}},'completed');
 assert.equal(archived.application?.status,'awaiting-canvas-review',archived.error);
 const receipt=await readMember(0);
 assert.equal(receipt.progress,'received');
 assert.equal(receipt.budget.usedCalls,1);
 const third=await job(3);await third.start();await third.permit();
 assert.equal(wakes.length,3);
 await f.close();const cold=await f.reopen();
 assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
 assert.equal((await cold.call(path+'/advance',input)).httpStatus,200);
 const recovered=await state(cold);
 assert.equal(recovered.members[1].candidates[0].awaitingCanvasReview,true);
 assert.equal(recovered.members[2].status,'unknown');
 assert.equal(recovered.members[2].callsUsed,1);
 assert.equal(recovered.members[4].status,'scheduled');
 assert.deepEqual((await cold.call(base)).visualDrafts.attempts.map(attempt=>attempt.requestId),members.slice(0,3).map(m=>m.requestId));
 assert.equal(wakes.length,3);
});

for(const outcome of ['按时回写','领取后超时','未领取','分组领取后较晚回写','分组领取后超时'])test('批量主聊天检查区分领取与执行时限：'+outcome,async t=>{
 t.mock.timers.enable({apis:['Date']});
 const grouped=outcome.startsWith('分组'),{wakes,wake,waitForWake}=batchWakeLog();let accessible=false;
 const f=await nativeFixture(t,{codex:{
  checkCapabilities:context=>accessible?verifiedBusinessHost.checkCapabilities(context):{},
  verifyHostAccess:context=>accessible?verifiedBusinessHost.verifyHostAccess(context):{status:'unverified'},
  verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images}),
  transport:{async submit(){assert.fail('批量任务沿已绑定的主聊天直接交付');},wake}
 }});
 assert.equal((await connectRole(f,'planning','batch-check-deadline')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=[['a',png],...(grouped?[['b',labeledPng(png,'第二页')]]:[])];
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'deadline-fixture',sourceKind:'files',entries:files.map(([id,bytes])=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length}))});
 for(const [id,bytes] of files)assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')})).item.status,'imported');
 const plan=base+'/batch-visual',settings={functions:'保留原功能',visualRequirements:'采用暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'生成一张',maxCalls:1,stopCondition:'收到一张即停止'};
 const configured=await f.call(plan+'/settings',{batchId:batch.id,settings});assert.equal(configured.httpStatus,200,configured.error);
 const {review}=await f.call(plan+'/review',{batchId:batch.id,mode:'direct',itemIds:files.map(([id])=>id)});
 const approval=await f.call(plan+'/approve',{batchId:batch.id,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控测试确认原总览范围'});
 assert.equal(approval.httpStatus,200,approval.error);
 const operation={path:plan+'/advance',input:{batchId:batch.id,reviewId:review.id}};
 const draftPath=base+'/pending-drafts/batch-check-deadline';
 assert.equal((await f.call(base+'/pending-drafts',{id:'batch-check-deadline',role:'planning',operation,inlinePreflight:true})).httpStatus,200);
 const {draft}=await f.call(draftPath+'/review',{confirmed:true});
 assert.equal((await f.call(draftPath+'/submit',{confirmed:true,revision:draft.revision,autoCheckBoundChat:true})).draft.stage,'preparing');
 await waitForWake(0);
 assert.equal(wakes.length,1);
 const {url,sessionToken,...body}=wakes[0].currentSessionClaim,claim=(editor=f)=>editor.call(new URL(url).pathname,body,{Authorization:'Bearer '+sessionToken});
 const diagnostic=base+'/conversations/diagnostics/'+body.requestId,start=(await f.call(diagnostic)).operation.createdAt;
 if(outcome==='未领取'){
  t.mock.timers.setTime(start+180000);
  const late=await claim();assert.equal(late.claimGranted,false);assert.equal(late.status,'expired');
  assert.equal((await f.call(diagnostic)).operation.state,'expired');assert.equal(wakes.length,1);
  return;
 }
 // 主聊天很快领取，但在原三分钟窗口以后才运行检查脚本。
 t.mock.timers.setTime(start+6000);
 const receipt=await claim();assert.equal(receipt.claimGranted,true,receipt.error);
 const envelope=JSON.parse((await readFile(receipt.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
 t.mock.timers.setTime(start+(grouped?12*60000:217000));
 await f.close();const cold=await f.reopen();
 const waiting=(await cold.call(diagnostic)).operation;
 assert.equal(waiting.state,'waiting');assert.equal(waiting.claimedAt,start+6000);
 assert.equal(envelope.diagnostic.claimBy,start+180000);assert.equal(envelope.diagnostic.expiresAt,start+(grouped?23*60000:480000));
 if(grouped)assert.equal(envelope.diagnostic.images.length,2);
 assert.equal((await claim(cold)).claimGranted,false);
 const expired=outcome.endsWith('超时');
 if(expired)t.mock.timers.setTime(start+(grouped?20*60000+6000:306000));
 accessible=true;
 const response=await cold.call(new URL(envelope.callback.url).pathname,{operationId:envelope.requestId,digest:envelope.diagnostic.digest},{Authorization:'Bearer '+envelope.callback.token});
 if(expired){
  assert.equal(response.httpStatus,409);assert.equal((await cold.call(diagnostic)).operation.state,'expired');
  assert.equal((await cold.call(draftPath)).draft.requestId,undefined);assert.equal(wakes.length,1);
 }else{
  assert.equal(response.operation?.state,'verified',response.error);
  assert.equal((await cold.call(draftPath)).draft.stage,'submitted');
  await waitForWake(1,review.members[0].requestId);
  const continued=(await cold.call(plan)).batches[0].reviews[0];
  assert.equal(continued.id,review.id);
  assert.deepEqual(continued.members.map(m=>[m.requestId,m.approvalId]),approval.review.members.map(m=>[m.requestId,m.approvalId]));
  assert.deepEqual(wakes.map(w=>w.currentSessionClaim.requestId),[envelope.requestId,review.members[0].requestId]);
 }
});

test('生图检查超过三十秒仍等待，原检查过期且主聊天空闲后可用新编号继续同一草稿',async t=>{
 const wakes=[],{openEditorPage}=await import('../../test-support/editor-page.js');
 let accessReady=false,busy=true;
 const f=await nativeFixture(t,{codex:{
  verifyAvailability:async input=>({...await verifiedBusinessHost.verifyAvailability(input),activity:{state:busy?'busy':'idle'}}),
  checkCapabilities:context=>accessReady?verifiedBusinessHost.checkCapabilities(context):{},
  verifyHostAccess:context=>accessReady?verifiedBusinessHost.verifyHostAccess(context):{status:'unverified'},
  verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images}),
  transport:{async submit(){throw new Error('此测试不走普通队列');},async wake(notice){wakes.push(notice);return {accepted:true};}}
 }});
 const binding=await connectRole(f,'planning','visual-retry-main');assert.equal(binding.operation.state,'ready');
 const p=f.project,base='/api/projects/'+p.id,page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),file=page.$('#page-source-file');
 file.files=[{name:'原图.png',size:png.length,png:png.toString('base64')}];await file.onchange();await page.idle();
 await page.click('#visual-button');page.$('#visual-requirements').value='保留内容并改成暖色';await page.click('#visual-generate-one');
 await page.waitFor(()=>wakes.length===1,'原只读检查已排队');
 const draft=(await f.call(base+'/pending-drafts')).drafts[0],originalId=wakes[0].currentSessionClaim.requestId;
 const diagnostics=base+'/conversations/diagnostics/',path=join(f.root,'.host-diagnostics',createHash('sha256').update(originalId).digest('hex')+'.json');
 const record=JSON.parse(await readFile(path,'utf8'));record.createdAt-=31000;await writeFile(path,JSON.stringify(record));
 const retryPath=base+'/pending-drafts/'+draft.id+'/retry-preflight';
 await f.call(base+'/pending-drafts/'+draft.id);
 await page.advanceTimers(3000);
 assert.equal(page.$('#visual-original-retry').hidden,true);
 assert.match(page.$('#visual-original-status').textContent,/等待.*检查回执/);
 assert.equal((await f.call(retryPath,{confirmed:true,diagnosticId:originalId})).httpStatus,409);
 assert.equal(wakes.length,1);
 record.expiresAt=Date.now()-1;await writeFile(path,JSON.stringify(record));
 assert.equal((await f.call(base+'/pending-drafts/'+draft.id)).draft.preparation.status,'expired');
 await page.advanceTimers(3000);
 assert.equal(page.$('#visual-original-retry').hidden,true,'已到期仍保留正在处理的聊天');
 assert.equal((await f.call(retryPath,{confirmed:true,diagnosticId:originalId})).httpStatus,409);
 busy=false;
 for(let attempt=0;attempt<20&&page.$('#visual-original-retry').hidden;attempt++){
  await f.call(base+'/pending-drafts/'+draft.id);
  await page.advanceTimers(3000);
 }
 assert.equal(page.$('#visual-original-retry').hidden,false);
 assert.match(page.$('#visual-original-status').textContent,/已到时限.*生图尚未提交/);
 await page.click('#visual-original-retry');await page.waitFor(()=>wakes.length===2,'同一原草稿的新零图片检查已排队');
 assert.equal((await f.call(diagnostics+originalId)).operation.state,'cancelled');
 assert.equal((await f.call(retryPath,{confirmed:true,diagnosticId:originalId})).httpStatus,200);
 const old=wakes[0].currentSessionClaim,{url,sessionToken,...body}=old;
 const rejected=await f.call(url,body,{Authorization:'Bearer '+sessionToken});assert.equal(rejected.claimGranted,false);
 const saved=(await f.call(base+'/pending-drafts/'+draft.id)).draft;
 assert.equal(saved.operation.input.requestId,draft.operation.input.requestId);
 assert.deepEqual(saved.operation.input.context,draft.operation.input.context);
 assert.equal(saved.requestId,undefined);assert.equal(wakes.length,2);
 assert.equal(f.service.current(p.id).visualDrafts.attempts.length,0);
 const {url:nextUrl,sessionToken:nextToken,...nextBody}=wakes[1].currentSessionClaim;
 assert.notEqual(nextBody.requestId,originalId);
 assert.equal(wakes[1].visualPreflight?.visualRequestId,draft.operation.input.requestId);
 assert.ok(wakes[1].visualPreflight?.expiresAt>Date.now());
 const next=await f.call(nextUrl,nextBody,{Authorization:'Bearer '+nextToken});
 assert.equal(next.claimGranted,true);
 const nextPath=join(f.root,'.host-diagnostics',createHash('sha256').update(nextBody.requestId).digest('hex')+'.json');
 const nextRecord=JSON.parse(await readFile(nextPath,'utf8'));nextRecord.createdAt-=31000;await writeFile(nextPath,JSON.stringify(nextRecord));
 assert.equal((await f.call(retryPath,{confirmed:true,diagnosticId:nextBody.requestId})).httpStatus,409);
 const envelope=JSON.parse((await readFile(next.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
 accessReady=true;
 const result=await f.call(envelope.callback.url,{operationId:envelope.diagnostic.operationId,digest:envelope.diagnostic.digest},{Authorization:'Bearer '+envelope.callback.token});
 assert.equal(result.httpStatus,200,result.error);
 await page.waitFor(()=>wakes.length===3,'同一原生图已自动派发');
 assert.equal(wakes[2].currentSessionClaim.requestId,draft.operation.input.requestId);
 const submitted=(await f.call(base+'/pending-drafts/'+draft.id)).draft;
 assert.equal(submitted.stage,'submitted');assert.equal(submitted.requestId,draft.operation.input.requestId);
});

for(const action of ['领取','诊断'])test('Codex 自动审批拒绝'+action+'原主聊天检查时，结果页立即说明原因并可回到原需求',async t=>{
 const notices=[],messageDirectory=await mkdtemp(join(tmpdir(),'ls-visual-wake-notices-'));
 t.after(()=>rm(messageDirectory,{recursive:true,force:true,maxRetries:4,retryDelay:30}));
 const f=await nativeFixture(t,{nativeOptions:{messageDirectory},codex:{
  checkCapabilities:()=>({}),verifyHostAccess:()=>({status:'unverified'}),
  transport:{async submit(){assert.fail('不走普通队列');},async wake(notice){
   const path=join(messageDirectory,notice.requestId+'.txt');
   const bytes='LAYERSCENE_REQUEST_JSON\n'+JSON.stringify(notice);
   await writeFile(path,bytes);
   const pointer={requestId:notice.requestId,targetThreadId:notice.targetThreadId,path,sha256:createHash('sha256').update(bytes).digest('hex')};
   notices.push({notice,pointer});return {accepted:true,wakeMessage:pointer};
  }}
 }});
 const binding=await connectRole(f,'planning','visual-approval-rejected');
 assert.equal(binding.operation.state,'ready');
 const base='/api/projects/'+f.project.id,pageId=f.project.pages[0].id;
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 const requirements='保留领取入口，改用暖色';
 await page.click('#visual-button');page.$('#visual-requirements').value=requirements;
 await page.click('#visual-generate-one');
 await page.waitFor(()=>notices.length===1,'主聊天检查已排队');
 const {notice,pointer}=notices[0],{url,sessionToken,...body}=notice.currentSessionClaim;
 const claim=()=>f.call(url,body,{Authorization:'Bearer '+sessionToken});
 const claimed=action==='诊断'?await claim():null;
 if(claimed)assert.equal(claimed.claimGranted,true);
 const code=claimed?claimed.instructions.code:wakeClaimExecution(pointer,notice.visualPreflight);
 const time=new Date().toISOString(),turnId='original-wake-turn';
 const event=(payload,turn=turnId)=>({timestamp:time,type:'response_item',payload:{...payload,internal_chat_message_metadata_passthrough:{turn_id:turn}}});
 const message=event({type:'message',role:'user',content:[{type:'input_text',text:'LAYERSCENE_REQUEST_FILE_JSON\n'+JSON.stringify(pointer)}]});
 const call=event({type:'custom_tool_call',name:'exec',call_id:'original-check-call',input:code});
 const output=event({type:'custom_tool_call_output',call_id:'original-check-call',output:[
  {type:'input_text',text:'Script failed\nWall time 10.0 seconds\nOutput:'},
  {type:'input_text',text:'Script error:\nexec_command failed: CreateProcess { message: "Rejected(\\"This action was rejected due to unacceptable risk.\\nReason: private-review-detail\\nDo not bypass this rejection through a workaround or indirect execution.\\")\\" }'}
 ]});
 const rollout=join(f.home,'sessions','visual-wake.jsonl');await mkdir(join(f.home,'sessions'));
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));state.prepare('UPDATE threads SET rollout_path=? WHERE id=?').run(rollout,currentThread);state.close();
 const writeEvents=records=>writeFile(rollout,records.map(record=>JSON.stringify(record)+'\n').join(''));
 const statusPath=base+'/visual-request-status?pageId='+pageId;
 const diagnosticId=notice.currentSessionClaim.requestId;
 const diagnosticPath=base+'/conversations/diagnostics/'+diagnosticId;
 await writeEvents([message,call,event(output.payload,'unrelated-turn')]);
 assert.equal((await f.call(diagnosticPath)).operation.state,'waiting');
 assert.equal((await f.call(statusPath)).original.state,'checking_host');
 await writeEvents([message,call,event({...output.payload,output:[{type:'input_text',text:'Script failed\nconnect EACCES 127.0.0.1'}]})]);
 assert.equal((await f.call(diagnosticPath)).operation.state,'waiting');
 await writeEvents([message,call,output]);
 const draft=(await f.call(base+'/pending-drafts')).drafts[0];
 const diagnostic=(await f.call(diagnosticPath)).operation;
 assert.equal(diagnostic.state,'blocked');
 assert.ok(Date.now()-diagnostic.createdAt<30000,'拒绝在等待提示的 30 秒阈值前可见');
 await f.call(base+'/pending-drafts/'+draft.id);
 await page.advanceTimers(3000);
 const result=(await f.call(statusPath)).original;
 assert.equal(result.state,'preflight_failed');assert.equal(result.blocking,false);
 assert.match(page.$('#visual-original-status').textContent,new RegExp('Codex 自动审批拒绝.*'+action));
 assert.doesNotMatch(JSON.stringify(result),/private-review-detail/);
 assert.equal(page.$('#visual-original-open').hidden,false);
 assert.equal(page.$('#visual-original-retry').hidden,true);
 assert.match(page.$('#visual-edit-requirements').textContent,/结束检查并修改需求/);
 assert.equal((await f.call(base+'/pending-drafts/'+draft.id+'/retry-preflight',{confirmed:true,diagnosticId})).httpStatus,409);
 assert.equal((await claim()).claimGranted,false);
 if(claimed){
  const frozen=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
  assert.equal((await f.call(frozen.callback.url,{operationId:frozen.diagnostic.operationId,digest:frozen.diagnostic.digest},{Authorization:'Bearer '+frozen.callback.token})).httpStatus,409);
 }
 await page.click('#visual-edit-requirements');
 assert.equal(page.$('#visual-requirements').value,requirements);
 assert.equal(notices.length,1);
 assert.equal((await f.call(base+'/task-recovery')).dispatchGranted,false);
 assert.equal(f.service.current(f.project.id).visualDrafts.attempts.length,0);
});

test('主聊天已领取但不回写检查时，可以结束检查并修改需求，迟到回执不能派发生图',async t=>{
 const wakes=[],f=await nativeFixture(t,{codex:{
  checkCapabilities:()=>({}),verifyHostAccess:()=>({status:'unverified'}),
  verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images}),
  transport:{async wake(notice){wakes.push(notice);return {accepted:true};}}
 }});
 const binding=await connectRole(f,'planning','visual-stop-claimed-check');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 const base='/api/projects/'+f.project.id,pageId=f.project.pages[0].id;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const upload=page.$('#page-source-file');
 upload.files=[{name:'原图.png',size:png.length,png:png.toString('base64')}];await upload.onchange();await page.idle();
 const requirements='保留领取功能，按参考修改界面';
 await page.click('#visual-button');page.$('#visual-requirements').value=requirements;await page.click('#visual-generate-one');
 await page.waitFor(()=>wakes.length===1,'已排队检查');
 const {url,sessionToken,...body}=wakes[0].currentSessionClaim;
 const claim=()=>f.call(url,body,{Authorization:'Bearer '+sessionToken});
 const granted=await claim();assert.equal(granted.claimGranted,true);
 const envelope=JSON.parse((await readFile(granted.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
 const path=join(f.root,'.host-diagnostics',createHash('sha256').update(envelope.requestId).digest('hex')+'.json');
 const diagnostic=JSON.parse(await readFile(path,'utf8'));diagnostic.createdAt-=31000;await writeFile(path,JSON.stringify(diagnostic));
 await f.call(base+'/pending-drafts/'+(await f.call(base+'/pending-drafts')).drafts[0].id);
 await page.advanceTimers(3000);
 const original=(await f.call(base+'/visual-request-status?pageId='+pageId)).original;
 assert.equal(original.targetThreadId,binding.operation.binding.threadId);
 assert.equal(original.state,'checking_host');assert.ok(original.stopCheck);
 assert.equal(page.$('#visual-original-retry').hidden,true,'已领取检查不能直接替换');
 assert.match(page.$('#visual-edit-requirements').textContent,/结束检查并修改需求/);
 await page.click('#visual-edit-requirements');
 assert.equal(page.$('#visual-requirements').value,requirements);
 assert.equal(page.$('#visual-generate-one').disabled,false);
 assert.equal((await f.call(envelope.callback.url,{operationId:envelope.diagnostic.operationId,digest:envelope.diagnostic.digest},{Authorization:'Bearer '+envelope.callback.token})).httpStatus,409);
 assert.equal((await claim()).claimGranted,false);
 assert.equal(wakes.length,1);
 assert.equal(f.service.current(f.project.id).visualDrafts.attempts.length,0);
 await page.click('#visual-generate-one');
 await page.waitFor(()=>wakes.length===2,'再次确认后只发起一次新检查');
 const nextId=wakes[1].currentSessionClaim.requestId;
 assert.notEqual(nextId,envelope.requestId);
 const nextPath=join(f.root,'.host-diagnostics',createHash('sha256').update(nextId).digest('hex')+'.json');
 const next=JSON.parse(await readFile(nextPath,'utf8'));
 assert.equal(next.claimBy-next.createdAt,180000);
 next.expiresAt=Date.now()-1;await writeFile(nextPath,JSON.stringify(next));
 const nextDraft=(await f.call(base+'/pending-drafts')).drafts[0];
 assert.equal((await f.call(base+'/pending-drafts/'+nextDraft.id)).draft.preparation.status,'expired');
 const expired=(await f.call(base+'/visual-request-status?pageId='+pageId)).original;
 assert.equal(expired.state,'preflight_failed');assert.equal(expired.blocking,false);
 assert.equal(f.service.current(f.project.id).visualDrafts.attempts.length,0);
 assert.equal(wakes.length,2);
});

for(const {failure,routeStatus,state,reasonCode,message,legacyStopped=false,pastExpiry=false} of [
 {failure:'rejected',routeStatus:'unavailable',state:'failed',reasonCode:'interface-unavailable',message:/未接收唤醒通知/},
 {failure:'rejected',routeStatus:'unavailable',state:'failed',reasonCode:'interface-unavailable',message:/未接收唤醒通知/,pastExpiry:true},
 {failure:'unknown',routeStatus:'unknown',state:'unknown',reasonCode:'wake-outcome-unknown',message:/唤醒接收结果未知/},
 {failure:'rejected',routeStatus:'unavailable',state:'cancelled',reasonCode:'interface-unavailable',message:/只读诊断已停止/,legacyStopped:true}
])test('组件制作的只读诊断唤醒'+(legacyStopped?'被拒且旧记录已停止':pastExpiry?'被拒且过期后才核对':failure==='rejected'?'被拒':'结果未知')+'，保留原批准草稿，保存重开可核对且不派发',async t=>{
 const wakes=[],ordinary=[];
 const wakeResult=Promise.withResolvers(),wakeStarted=Promise.withResolvers();
 let independentHostEvidence=false;
 const f=await nativeFixture(t,{codex:{
  checkCapabilities:context=>independentHostEvidence?verifiedBusinessHost.checkCapabilities(context):{},
  verifyHostAccess:context=>independentHostEvidence?verifiedBusinessHost.verifyHostAccess(context):{status:'unverified'},
  transport:{
  async submit(envelope){ordinary.push(envelope);return {accepted:true};},
  async wake(envelope){
   wakes.push(envelope);
   wakeStarted.resolve();
   await wakeResult.promise;
   throw Object.assign(new Error('受控宿主私有错误'),{delivery:failure,reasonCode:failure==='rejected'?reasonCode:'受控宿主私有码'});
  }
 }}});
 t.after(wakeResult.resolve);
 const connected=await connectRole(f,'editing','wake-rejected-editing');
 assert.equal(connected.operation.state,'ready');
 const base=`/api/projects/${f.project.id}`,pageId=f.project.pages[0].id;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await f.call(base+'/import',{pageId,name:'原按钮底板',png:png.toString('base64')});
 assert.equal(imported.httpStatus,200,imported.error);
 const instance=imported.pages[0].instances.find(row=>row.type==='image');
 const requirements='只加厚按钮底板边框';
 const proposal=await f.call(base+'/revision-proposal',{pageId,instanceId:instance.id,requirements,maxCalls:1,stopCondition:'收到首份返回即停止'});
 assert.equal(proposal.httpStatus,200,proposal.error);
 const approval=await f.call(base+'/approve-revision',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'明确批准该实例一次'});
 assert.equal(approval.httpStatus,200,approval.error);
 const draftId='rejected-component-wake',drafts=base+'/pending-drafts',draftPath=drafts+'/'+draftId;
 const operation={path:'/api/component-codex/requests',input:{requestId:'original-component-wake',text:requirements,
  context:{projectId:f.project.id,pageId,instanceId:instance.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1}}};
 assert.equal((await f.call(drafts,{id:draftId,role:'editing',operation})).httpStatus,200);
 const reviewed=await f.call(draftPath+'/review',{confirmed:true});
 const start={confirmed:true,revision:reviewed.draft.revision};
 const started=await f.call(draftPath+'/prepare-start',start);
 assert.equal(started.httpStatus,200,started.error);
 const probeId=started.draft.preparation.operation.operation.operationId;
 const diagnostic=base+'/conversations/diagnostics/'+probeId;
 await wakeStarted.promise;
 assert.equal((await f.call(diagnostic)).operation.state,'waiting','唤醒通知仍在提交时应继续等待');
 if(failure==='unknown'){
  independentHostEvidence=true;
  const preflight=await f.call(base+'/conversations/preflight',{role:'editing',kind:'component-generation',...operation.input.context});
  assert.equal(preflight.ready,true);
  assert.equal((await f.call(draftPath)).draft.preparation.status,'waiting');
  const rereview=await f.call(draftPath+'/review',{confirmed:true});
  const confirmation={confirmed:true,revision:rereview.draft.revision};
  assert.equal((await f.call(draftPath+'/submit',confirmation)).httpStatus,409);
  const resumed=await f.call(draftPath+'/prepare-start',confirmation);
  assert.equal(resumed.draft.preparation.operation.operation.operationId,probeId);
  assert.equal(resumed.draft.preparation.status,'waiting');
  assert.equal(resumed.request,null);
 }
 await f.close();
 const checking=await f.reopen();
 wakeResult.resolve();
 const originalRoute=async current=>(await current.call(f.base+'?operationId=wake-rejected-editing')).delivery.deliveries.find(route=>route.requestId===probeId);
 let route;
 for(let n=0;n<100;n++){
  route=await originalRoute(checking);
  if(route?.wake?.status===routeStatus&&route.wake.message)break;
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.equal(route?.wake?.status,routeStatus);
 assert.ok(route.wake.message,'唤醒回执已落盘');
 assert.equal(route.claimed,false);
 const claimInput={operationId:'wake-rejected-editing',sessionToken:connected.sessionToken,requestId:probeId};
 const lateClaim=await checking.call(f.base+'/claim',claimInput);
 assert.equal(lateClaim.claimGranted,false,'首次领取必须直接遵守已落盘的诊断唤醒结果');
 assert.equal(lateClaim.instructions,undefined);
 assert.equal((await checking.call(diagnostic+'/instructions')).operation.state,'waiting','领取核对不更新诊断记录');
 if(pastExpiry){
  const diagnosticFile=join(f.root,'.host-diagnostics',createHash('sha256').update(probeId).digest('hex')+'.json');
  const saved=JSON.parse(await readFile(diagnosticFile,'utf8'));
  delete saved.deliveryMessage;
  await writeFile(diagnosticFile,JSON.stringify({...saved,state:'expired',expiresAt:Date.now()-1}));
 }
 if(legacyStopped){
  const stopped=(await checking.call(diagnostic+'/cancel',{confirmed:true})).operation;
  assert.equal(stopped.state,'cancelled');
  assert.equal(stopped.wakeOutcome,undefined,'模拟升级前已停止、尚未核对交付结果的旧记录');
 }
 const outcome=(await checking.call(diagnostic)).operation;
 assert.equal(outcome.state,state);
 assert.deepEqual(outcome.wakeOutcome,{status:routeStatus,reasonCode});
 assert.match(outcome.message,message);
 assert.doesNotMatch(JSON.stringify(outcome),/受控宿主私有/);
 const assertDraft=async current=>{
  const {draft,request}=await current.call(draftPath);
  assert.equal(draft.stage,'ready');
  assert.equal(draft.preparation.status,state);
  assert.equal(draft.preparation.operation.operation.operationId,probeId);
  assert.match(draft.preparation.message,message);
  assert.deepEqual(draft.operation,operation);
  assert.deepEqual(draft.approvalRefs,[approval.id]);
  assert.deepEqual(draft.requestRefs,[]);
  assert.equal(draft.intent,undefined);
  assert.equal(request,null);
  const project=await current.call(base);
  const {status,httpStatus,...approved}=approval;
  assert.deepEqual(project.componentGeneration.revisionApprovals,[approved]);
  assert.deepEqual(project.componentGeneration.tasks,[]);
 };
 if(failure==='rejected'){
  independentHostEvidence=true;
  const preflight=await checking.call(base+'/conversations/preflight',{role:'editing',kind:'component-generation',...operation.input.context});
  assert.equal(preflight.ready,true,'其他宿主证据已就绪时也不能自动续交此草稿');
 }
 await assertDraft(checking);
 assert.equal((await checking.call(draftPath+'/prepare-start',start)).draft.preparation.status,state);
 assert.equal((await checking.call(base+'/save',{})).httpStatus,200);
 await checking.close();
 const cold=await f.reopen();
 await assertDraft(cold);
 assert.deepEqual((await cold.call(diagnostic)).operation,outcome);
 assert.equal((await originalRoute(cold)).claimed,false);
 const claim=await cold.call(f.base+'/claim',claimInput);
 assert.equal(claim.claimGranted,false);
 assert.equal(claim.instructions,undefined);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const editor=await openEditorPage({origin:cold.origin,projectId:f.project.id});
 t.after(()=>editor.dispose());
 if(!editor.$('#project-onboarding').hidden)await editor.click('#project-onboarding-later');
 await editor.click('#conversation-button');
 await editor.click('#pending-draft-continue-'+draftId);
 await editor.click('#pending-draft-prepare-'+draftId);
 assert.match(editor.$('#pending-drafts-status').textContent,message);
 if(failure==='unknown'){
  const retryReview=await cold.call(draftPath+'/review',{confirmed:true});
  const rechecked=await cold.call(draftPath+'/prepare-start',{confirmed:true,revision:retryReview.draft.revision});
  assert.equal(rechecked.draft.preparation.operation.operation.operationId,probeId,'原诊断接收未知时应核对同一操作');
  assert.equal(rechecked.draft.preparation.status,'unknown');
  assert.equal((await cold.call(diagnostic+'/cancel',{confirmed:true})).operation.state,'cancelled');
  const stoppedReview=await cold.call(draftPath+'/review',{confirmed:true});
  const stopped=await cold.call(draftPath+'/prepare-start',{confirmed:true,revision:stoppedReview.draft.revision});
  assert.equal(stopped.draft.preparation.status,'cancelled');
  assert.equal(stopped.draft.preparation.operation.operation.operationId,probeId);
 }
 assert.equal(wakes.length,1);
 assert.deepEqual(ordinary,[]);
 if(failure==='rejected'){
  independentHostEvidence=false;
  const remediation=await cold.call(draftPath+'/review',{confirmed:true});
  const retried=await cold.call(draftPath+'/prepare-start',{confirmed:true,revision:remediation.draft.revision});
  const nextProbeId=retried.draft.preparation.operation.operation.operationId;
  assert.notEqual(nextProbeId,probeId,'明确未送达后，新授权可以重新准备宿主诊断');
  let nextWake;
  for(let n=0;n<100;n++){
   const deliveries=(await cold.call(f.base+'?operationId=wake-rejected-editing')).delivery.deliveries;
   nextWake=deliveries.find(route=>route.requestId===nextProbeId)?.wake;
   if(nextWake?.status==='unavailable')break;
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(nextWake?.status,'unavailable');
  assert.deepEqual(wakes.map(wake=>wake.currentSessionClaim.requestId),[probeId,nextProbeId]);
  assert.deepEqual((await cold.call(diagnostic)).operation,outcome);
  assert.equal(retried.request,null);
  assert.deepEqual(ordinary,[]);
 }
});

test('诊断记录无法原子替换时，原领取状态与冷重开一致', {skip:process.platform!=='win32'},async t=>{
 const f=await nativeFixture(t),prepared=await begin(f);
 await f.open(prepared.operation);
 const connected=await complete(f);
 const path=`/api/projects/${f.project.id}/conversations/diagnostics`;
 const {operation}=await f.call(path,{confirmed:true,role:'editing',operationId:'read-only-diagnostic-file'});
 const requestId=operation.operationId,diagnostic=path+'/'+requestId;
 const query=f.base+'/request-status?'+new URLSearchParams({operationId:'current-open',role:'editing',requestId});
 const auth={Authorization:'Bearer '+connected.sessionToken};
 const before=await f.call(query,undefined,auth);
 assert.equal(before.status,'waiting');assert.equal(before.claimable,true);
 const file=join(f.root,'.host-diagnostics',createHash('sha256').update(requestId).digest('hex')+'.json');
 await chmod(file,0o444);
 try{
  assert.equal((await f.call(diagnostic+'/cancel',{confirmed:true})).httpStatus,500);
  assert.deepEqual(await f.call(query,undefined,auth),before);
  await f.close();
  const cold=await f.reopen();
  assert.equal((await cold.call(diagnostic)).operation.state,'waiting');
  assert.deepEqual(await cold.call(query,undefined,auth),before);
  await chmod(file,0o600);
  assert.equal((await cold.call(diagnostic+'/cancel',{confirmed:true})).operation.state,'cancelled');
  assert.equal((await cold.call(query,undefined,auth)).claimable,false);
 }finally{await chmod(file,0o600);}
});

test('诊断在唤醒回执落盘前已被原聊天领取时，随后唤醒被拒仍保留原领取',async t=>{
 const started=Promise.withResolvers(),receipt=Promise.withResolvers();
 t.after(receipt.resolve);
 const f=await nativeFixture(t,{codex:{transport:{async wake(input){started.resolve(input);await receipt.promise;return {accepted:false};}}}});
 const connected=await connectRole(f,'editing','claim-before-rejection');
 const path=`/api/projects/${f.project.id}/conversations/diagnostics`;
 const {operation}=await f.call(path,{confirmed:true,role:'editing',operationId:'claim-before-rejection-probe'});
 assert.equal((await started.promise).currentSessionClaim.requestId,operation.operationId);
 const input={requestId:operation.operationId,operationId:'claim-before-rejection',sessionToken:connected.sessionToken};
 const claim=await f.call(f.base+'/claim',input);
 assert.equal(claim.claimGranted,true);
 assert.ok(claim.instructions?.code);
 receipt.resolve();
 let route;
 for(let n=0;n<100;n++){
  route=(await f.call(f.base+'?operationId=claim-before-rejection')).delivery.deliveries[0];
  if(route?.wake?.status==='unavailable')break;
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.equal(route.wake.status,'unavailable');
 assert.equal(route.claimed,true);
 const result=(await f.call(path+'/'+operation.operationId)).operation;
 assert.equal(result.state,'waiting');
 assert.equal(result.wakeOutcome,undefined);
 assert.equal((await f.call(f.base+'/claim',input)).instructions,undefined);
});

test('提交唤醒的进程中断后只核对原诊断，状态查询不落盘也不重新投递', {timeout:15000},async t=>{
 const wakes=[];
 const f=await nativeFixture(t,{codex:{transport:{async submit(){assert.fail('原诊断不能转普通队列');},async wake(input){wakes.push(input);return {accepted:true};}}}});
 const connected=await connectRole(f,'editing','interrupted-diagnostic');
 await f.close();
 const script=`
  import {createEditorServer} from ${JSON.stringify(new URL('../../src/editor/server.js',import.meta.url).href)};
  import {ProjectService} from ${JSON.stringify(new URL('../../src/editor/project-service.js',import.meta.url).href)};
  import {startTestServer} from ${JSON.stringify(new URL('../../test-support/test-server.js',import.meta.url).href)};
  const [root,directory,projectId]=process.argv.slice(1),service=new ProjectService(root);
  await service.open(projectId);
  const {origin}=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{privateDirectory:root+'/.private'},currentSessionOptions:{directory},codex:{routing:true,
   verifyCurrentSession:()=>null,verifyHostProbe:()=>({status:'pending-native'}),transport:{submit(){throw Error('unexpected queue');},wake(){process.send('wake');return new Promise(()=>{});}}
  }}));
  process.send(origin);
 `;
 const child=spawn(process.execPath,['--input-type=module','--eval',script,f.root,f.sessionDirectory,f.project.id],{stdio:['ignore','inherit','inherit','ipc'],windowsHide:true});
 const exited=once(child,'exit');
 t.after(async()=>{child.kill();await exited;});
 const nextMessage=()=>Promise.race([once(child,'message').then(([message])=>message),exited.then(([code])=>assert.fail(`临时测试服务提前退出 ${code}`))]);
 const origin=await nextMessage(),token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const diagnosisPath=`/api/projects/${f.project.id}/conversations/diagnostics`;
 const wakeStarted=nextMessage();
 const response=await fetch(origin+diagnosisPath,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({confirmed:true,role:'editing',operationId:'interrupted-wake'})});
 const diagnosed=await response.json();
 assert.equal(response.status,200,JSON.stringify(diagnosed));
 const requestId=diagnosed.operation.operationId,diagnostic=diagnosisPath+'/'+requestId;
 assert.equal(await wakeStarted,'wake');
 const query=f.base+'/request-status?'+new URLSearchParams({operationId:'interrupted-diagnostic',role:'editing',requestId});
 const auth={Authorization:'Bearer '+connected.sessionToken};
 const inProgress=await(await fetch(origin+query,{headers:auth})).json();
 assert.equal(inProgress.claimable,true,JSON.stringify(inProgress));
 child.kill();await exited;
 const cold=await f.reopen();
 const readonly=await cold.call(query,undefined,auth);
 assert.equal(readonly.status,'unknown');
 assert.equal(readonly.claimable,false);
 assert.equal((await cold.call(diagnostic+'/instructions')).operation.state,'waiting','只读状态查询不落盘诊断状态');
 const late=await cold.call(f.base+'/claim',{operationId:'interrupted-diagnostic',requestId,sessionToken:connected.sessionToken});
 assert.equal(late.claimGranted,false);
 assert.equal(late.instructions,undefined);
 const {operation}=await cold.call(diagnostic);
 assert.equal(operation.state,'unknown');
 assert.deepEqual(operation.wakeOutcome,{status:'unknown',reasonCode:'wake-outcome-unknown'});
 assert.equal((await cold.call(diagnosisPath,{confirmed:true,role:'editing',operationId:'interrupted-wake'})).operation.operationId,requestId);
 await cold.close();
 assert.deepEqual((await (await f.reopen()).call(diagnostic)).operation,operation);
 assert.deepEqual(wakes,[]);
});

test('原诊断已结束且尚未领取时，迟到唤醒不得授予首次执行权',async t=>{
 const wakes=[],f=await nativeFixture(t,{codex:{transport:{async submit(){throw new Error('不走普通队列');},async wake(value){wakes.push(value);return {accepted:true};}}}}),prepared=await begin(f);
 await f.open(prepared.operation);await complete(f);
 const path=`/api/projects/${f.project.id}/conversations/diagnostics`,diagnosis=await f.call(path,{confirmed:true,role:'editing',operationId:'terminal-before-first-claim'});
 for(let n=0;n<50&&!wakes.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(wakes.length,1);
 assert.equal((await f.call(path+'/'+diagnosis.operation.operationId+'/cancel',{confirmed:true})).operation.state,'cancelled');
 const {url,sessionToken,...input}=wakes[0].currentSessionClaim,r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionToken},body:JSON.stringify(input)}),claim=await r.json();
 assert.equal(claim.claimGranted,false,'原诊断已结束；迟到通知不得重新授予执行权');
 assert.equal(claim.handoff,undefined);assert.equal(claim.instructions,undefined);
});

for(const scenario of ['unknown','recovery','competing','consent-save'])test({unknown:'诊断已登记而草稿状态保存失败后冷开继续核对接收未知的原探针',recovery:'诊断已登记而草稿状态保存失败后冷开继承新授权的原探针',competing:'草稿重新准备时保留原探针并明确阻止复用同范围其他探针','consent-save':'新诊断授权保存后在首个探针登记前中断，冷重开沿已授权意图准备一次'}[scenario],{skip:scenario!=='competing'&&process.platform!=='win32'},async t=>{
 const wakes=[],ordinary=[],recovery=scenario!=='unknown';
 let protectDraft,hasIndependentEvidence=false;
 const f=await nativeFixture(t,{codex:{
  async checkCapabilities(context){if(protectDraft){await chmod(protectDraft,0o444);protectDraft=undefined;}return hasIndependentEvidence?verifiedBusinessHost.checkCapabilities(context):{};},
  verifyHostAccess:context=>hasIndependentEvidence?verifiedBusinessHost.verifyHostAccess(context):{status:'unverified'},
  verifyHostProbe:({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images}),
  transport:{
   async submit(envelope){ordinary.push(envelope);return {accepted:true};},
   async wake(notice){wakes.push(notice);if(recovery&&wakes.length===1)return {accepted:false};if(recovery)return {accepted:true};throw new Error('受控宿主私有错误');}
  }
 }});
 const operationId='diagnostic-disk-boundary';
 await connectRole(f,'editing',operationId);
 const base=`/api/projects/${f.project.id}`,pageId=f.project.pages[0].id,draftId='diagnostic-disk-draft',draftPath=base+'/pending-drafts/'+draftId;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await f.call(base+'/import',{pageId,name:'原按钮底板',png:png.toString('base64')});
 const instance=imported.pages[0].instances.find(row=>row.type==='image');
 const requirements='只加厚按钮底板边框';
 const proposal=await f.call(base+'/revision-proposal',{pageId,instanceId:instance.id,requirements,maxCalls:1,stopCondition:'收到首份返回即停止'});
 const approval=await f.call(base+'/approve-revision',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'明确批准该实例一次'});
 const requestId='original-diagnostic-disk-business';
 const operation={path:'/api/component-codex/requests',input:{requestId,text:requirements,context:{projectId:f.project.id,pageId,instanceId:instance.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1}}};
 assert.equal((await f.call(base+'/pending-drafts',{id:draftId,role:'editing',operation})).httpStatus,200);
 const review=async editor=>({confirmed:true,revision:(await editor.call(draftPath+'/review',{confirmed:true})).draft.revision});
 const deliveries=async editor=>(await editor.call(f.base+'?operationId='+operationId)).delivery.deliveries;
 async function settled(editor,status){
  for(let n=0;n<100;n++){
   const probe=wakes.at(-1)?.currentSessionClaim.requestId;
   const delivery=(await deliveries(editor)).find(route=>route.requestId===probe);
   if(delivery?.wake?.status===status&&(status==='queued'||delivery.wake.message))return probe;
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('诊断唤醒回执未保存');
 }
 let oldProbe;
 if(recovery){
  const first=await f.call(draftPath+'/prepare-start',await review(f));
  oldProbe=await settled(f,'unavailable');
  const diagnostic=base+'/conversations/diagnostics/'+oldProbe;
  assert.equal(first.draft.preparation.operation.operation.operationId,oldProbe);
  assert.equal((await f.call(diagnostic+'/cancel',{confirmed:true})).operation.state,'cancelled');
  const retained=await f.call(draftPath);
  assert.equal(retained.draft.preparation.operation.operation.operationId,oldProbe);
  assert.equal(retained.request,null);
 }
 const confirmation=await review(f),draftFile=join(f.service.directory(f.project.id),'.pending-drafts',draftId+'.json');
 if(scenario==='consent-save'){
  const directory=join(f.root,'.conversation-availability'),files=(await readdir(directory)).filter(name=>name.endsWith('.json'));
  assert.equal(files.length,1);
  const availability=join(directory,files[0]);
  await chmod(availability,0o444);
  try{
   assert.equal((await f.call(draftPath+'/prepare-start',confirmation)).httpStatus,500);
   const pending=(await f.call(base+'/pending-drafts')).drafts.find(draft=>draft.id===draftId);
   assert.equal(pending.stage,'preparing');
   assert.equal(pending.preparation.operation.operation.operationId,oldProbe);
   assert.deepEqual((await deliveries(f)).map(route=>route.requestId),[oldProbe]);
   assert.equal((await f.call(base+'/save',{})).httpStatus,200);
   await f.close();
  }finally{await chmod(availability,0o600);}
  const cold=await f.reopen(),resumed=await cold.call(draftPath);
  const newProbe=resumed.draft.preparation.operation.operation.operationId;
  assert.notEqual(newProbe,oldProbe);
  assert.equal(newProbe,await settled(cold,'queued'));
  const checked=await cold.call(draftPath);
  assert.equal(checked.draft.preparation.operation.operation.operationId,newProbe);
  assert.equal(checked.draft.preparation.status,'waiting');
  assert.equal(checked.request,null);
  assert.deepEqual(checked.draft.operation,operation);
  assert.deepEqual(checked.draft.approvalRefs,[approval.id]);
  assert.deepEqual((await deliveries(cold)).map(route=>route.requestId),[oldProbe,newProbe]);
  assert.deepEqual(ordinary,[]);
  return;
 }
 if(scenario==='competing'){
  const competing=await f.call(base+'/conversations/diagnostics',{confirmed:true,role:'editing',operationId:'another-diagnostic',context:{kind:'component-generation',...operation.input.context}});
  assert.equal(competing.httpStatus,200,competing.error);
  const otherProbe=await settled(f,'queued');
  assert.equal(competing.operation.operationId,otherProbe);
  const blocked=await f.call(draftPath+'/prepare-start',confirmation);
  assert.equal(blocked.draft.preparation.status,'blocked');
  assert.match(blocked.draft.preparation.message,/相同资料范围已有其他只读诊断/);
  assert.equal(blocked.draft.preparation.operation.operation.operationId,oldProbe);
  hasIndependentEvidence=true;
  await f.close();
  const cold=await f.reopen();
  assert.equal((await cold.call(draftPath)).draft.preparation.status,'blocked');
  assert.equal((await cold.call(draftPath+'/submit',confirmation)).httpStatus,409);
  assert.deepEqual((await deliveries(cold)).map(route=>route.requestId),[oldProbe,otherProbe]);
  assert.deepEqual(wakes.map(wake=>wake.currentSessionClaim.requestId),[oldProbe,otherProbe]);
  assert.deepEqual(ordinary,[]);
  return;
 }
 try{
  protectDraft=draftFile;
  assert.equal((await f.call(draftPath+'/prepare-start',confirmation)).httpStatus,500);
  const probe=await settled(f,recovery?'queued':'unknown');
  assert.notEqual(probe,oldProbe);
  const saved=JSON.parse(await readFile(draftFile,'utf8'));
  assert.equal(saved.preparation.operation?.operation.operationId,oldProbe);
  await f.close();
  await chmod(draftFile,0o600);
  const cold=await f.reopen();
  hasIndependentEvidence=true;
  assert.equal((await cold.call(base+'/conversations/preflight',{...operation.input.context,role:'editing',kind:'component-generation'})).ready,true);
  const resumed=await cold.call(draftPath);
  assert.equal(resumed.draft.preparation.operation.operation.operationId,probe);
  assert.equal(resumed.draft.preparation.status,recovery?'waiting':'unknown');
  assert.equal(resumed.request,null);
  assert.deepEqual(resumed.draft.operation,operation);
  assert.deepEqual(resumed.draft.approvalRefs,[approval.id]);
  assert.deepEqual((await deliveries(cold)).map(route=>route.requestId),recovery?[oldProbe,probe]:[probe]);
  assert.deepEqual(ordinary,[]);
  assert.doesNotMatch(JSON.stringify(resumed),/draftIntent|tokenDigest|sessionToken|callbackToken|受控宿主私有/);
  if(recovery){
   const claim=await cold.call(f.base+'/claim',{operationId,requestId:probe,sessionToken:wakes.at(-1).currentSessionClaim.sessionToken});
   assert.equal(claim.claimGranted,true);
   const envelope=JSON.parse((await readFile(claim.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
   assert.ok(!JSON.stringify(resumed).includes(envelope.callback.token));
   const callback=await cold.call(new URL(envelope.callback.url).pathname,{operationId:probe,digest:envelope.diagnostic.digest},{Authorization:'Bearer '+envelope.callback.token});
   assert.equal(callback.httpStatus,200,callback.error);
   const completed=await cold.call(draftPath);
   assert.equal(completed.draft.requestId,requestId);
   assert.equal(completed.draft.preparation.operation.operation.operationId,probe);
   assert.equal(completed.draft.stage,'submitted');
   const countDispatches=async()=> (await deliveries(cold)).filter(route=>route.requestId===requestId).length+ordinary.filter(envelope=>envelope.requestId===requestId).length;
   for(let n=0;n<100&&(await countDispatches())===0;n++)await new Promise(resolve=>setTimeout(resolve,10));
   assert.equal(await countDispatches(),1);
   assert.equal((await cold.call(draftPath+'/prepare-start',confirmation)).draft.requestId,requestId);
   assert.equal(await countDispatches(),1);
  }else{
   const rereviewed=await review(cold);
   assert.equal((await cold.call(draftPath+'/submit',rereviewed)).httpStatus,409);
   const rechecked=await cold.call(draftPath+'/prepare-start',rereviewed);
   assert.equal(rechecked.draft.preparation.operation.operation.operationId,probe);
   assert.equal(rechecked.draft.preparation.status,'unknown');
   assert.deepEqual(ordinary,[]);
   assert.deepEqual((await deliveries(cold)).map(route=>route.requestId),[probe]);
  }
  assert.deepEqual(wakes.filter(wake=>wake.currentSessionClaim.requestId!==requestId).map(wake=>wake.currentSessionClaim.requestId),recovery?[oldProbe,probe]:[probe]);
 }finally{await chmod(draftFile,0o600);}
});

for(const failure of ['scope-save','result-save','result-unreadable'])test('制作草稿保留诊断磁盘故障边界：'+failure,{skip:process.platform!=='win32'},async t=>{
 const calls=[];
 let protectedFile,diagnosticBytes;
 const f=await fixture(t,{codex:{
  verifyAvailability:verifiedBusinessHost.verifyAvailability,
  verifyHostProbe:()=>({status:'pending-native'}),
  transport:{async submit(envelope){
   calls.push(envelope);
   if(failure==='scope-save')throw Object.assign(new Error('受控宿主拒绝'),{delivery:'rejected'});
   protectedFile=diagnosticFile(envelope.requestId);
   if(failure==='result-unreadable'){
    diagnosticBytes=await readFile(protectedFile);
    await writeFile(protectedFile,'受控不可读诊断记录');
   }
   await chmod(protectedFile,0o444);
   return {accepted:true};
  }}
 }});
 const base='/api/projects/'+f.project.id,pageId=f.project.pages[0].id,drafts=base+'/pending-drafts',draftPath=drafts+'/diagnostic-file-failure',diagnostics=base+'/conversations/diagnostics';
 const directory=join(f.root,'.host-diagnostics');
 const diagnosticFile=requestId=>join(directory,createHash('sha256').update(requestId).digest('hex')+'.json');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await f.call(base+'/import',{pageId,name:'原按钮底板',png:png.toString('base64')});
 const instance=imported.pages[0].instances.find(row=>row.type==='image');
 const text='只加厚按钮底板边框';
 const proposal=await f.call(base+'/revision-proposal',{pageId,instanceId:instance.id,requirements:text,maxCalls:1,stopCondition:'收到首份返回即停止'});
 const approval=await f.call(base+'/approve-revision',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'明确批准该实例一次'});
 const operation={path:'/api/component-codex/requests',input:{requestId:'diagnostic-file-original-business',text,context:{projectId:f.project.id,pageId,instanceId:instance.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1}}};
 assert.equal((await f.call(drafts,{id:'diagnostic-file-failure',role:'editing',operation})).httpStatus,200);
 const review=async editor=>({confirmed:true,revision:(await editor.call(draftPath+'/review',{confirmed:true})).draft.revision});
 let firstProbe;
 if(failure==='scope-save'){
  const first=await f.call(diagnostics,{confirmed:true,role:'editing',operationId:'seed-diagnostic-scope',context:{kind:'component-generation',...operation.input.context}});
  assert.equal(first.operation.state,'failed');
  firstProbe=first.operation.operationId;
  const record=JSON.parse(await readFile(diagnosticFile(firstProbe),'utf8'));
  protectedFile=diagnosticFile('scope-'+record.scope);
  await chmod(protectedFile,0o444);
 }
 try{
  const started=await f.call(draftPath+'/prepare-start',await review(f));
  assert.equal(started.httpStatus,200,started.error);
  let original=started.draft.preparation.operation?.operation;
  const unreadableMessage='无法读取原只读诊断记录，草稿已保留，核对期间不会重复发起诊断。';
  if(failure==='result-unreadable'){
   assert.equal(started.draft.stage,'preparing');
   assert.equal(started.draft.preparation.status,'preparing');
   assert.equal(started.draft.preparation.message,unreadableMessage);
   const rechecked=await f.call(draftPath);
   assert.equal(rechecked.draft.preparation.status,'preparing');
   assert.equal(rechecked.draft.preparation.message,unreadableMessage);
   assert.equal(rechecked.request,null);
  }else{
   assert.ok(original,'原草稿应当立即显示已登记的诊断');
   assert.notEqual(original.operationId,firstProbe);
   if(failure==='scope-save'){
    assert.equal(original.state,'failed');
    assert.match(original.message,/尚未发送/);
   }else{
    assert.equal(original.operationId,calls[0].requestId);
    assert.equal(original.state,'submitting');
   }
  }
  assert.equal(calls.length,1);
  assert.equal((await f.call(base+'/save',{})).httpStatus,200);
  await f.close();
  const cold=await f.reopen();
  if(failure==='result-unreadable'){
   const listed=(await cold.call(drafts)).drafts.find(draft=>draft.id===started.draft.id);
   assert.equal(listed.preparation.message,unreadableMessage);
   const stillUnreadable=await cold.call(draftPath);
   assert.equal(stillUnreadable.draft.stage,'preparing');
   assert.equal(stillUnreadable.draft.preparation.operationId,started.draft.preparation.operationId);
   assert.equal(stillUnreadable.draft.preparation.message,unreadableMessage);
   assert.equal(stillUnreadable.request,null);
   assert.equal(calls.length,1);
  }
  await chmod(protectedFile,0o600);
  if(diagnosticBytes)await writeFile(protectedFile,diagnosticBytes);
  const reopened=await cold.call(draftPath);
  if(failure==='result-unreadable'){
   original=reopened.draft.preparation.operation.operation;
   assert.equal(original.operationId,calls[0].requestId);
   assert.equal(original.state,'submitting');
   assert.equal(reopened.draft.preparation.message,'原只读诊断已登记，等待核对提交结果');
  }
  assert.equal(reopened.draft.preparation.operation.operation.operationId,original.operationId);
  assert.deepEqual(reopened.draft.operation,operation);
  assert.deepEqual(reopened.draft.approvalRefs,[approval.id]);
  assert.equal(reopened.request,null);
  assert.equal(calls.length,1);
  const confirmation=await review(cold);
  assert.equal((await cold.call(draftPath+'/submit',confirmation)).httpStatus,409);
  const next=await cold.call(draftPath+'/prepare-start',confirmation);
  const nextProbe=next.draft.preparation.operation.operation.operationId;
  assert.equal(next.request,null);
  if(failure==='scope-save'){
   assert.notEqual(nextProbe,original.operationId);
   assert.deepEqual(calls.map(call=>call.requestId),[firstProbe,nextProbe]);
   assert.equal((await cold.call(diagnostics+'/'+original.operationId)).operation.state,'failed');
  }else{
   assert.equal(nextProbe,original.operationId);
   assert.equal(calls.length,1);
  }
 }finally{if(protectedFile)await chmod(protectedFile,0o600).catch(()=>{});}
});

async function terminalWakeFixture(t,options={}){
 const wakes=[],f=await nativeFixture(t,{...options,codex:{checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images}),...options.codex,transport:{async submit(){throw new Error('不走普通队列');},async wake(value){wakes.push(value);return {accepted:true};}}}});
 const prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);
 const waitNotice=async requestId=>{for(let n=0;n<100;n++){const notice=wakes.find(w=>w.currentSessionClaim.requestId===requestId);if(notice){const state=await f.call(f.base+'?operationId=current-open');if(state.delivery.deliveries.find(r=>r.requestId===requestId)?.wake?.status==='queued')return notice;}await new Promise(r=>setTimeout(r,5));}assert.fail('未收到原请求通知');};
 const readEnvelope=async requestId=>JSON.parse((await readFile(join(f.sessionDirectory,'delivery',requestId+'.envelope.json'),'utf8')).slice('LAYERSCENE_REQUEST_JSON\n'.length));
 const getStatus=async notice=>{const r=await fetch(notice.currentSessionStatus.url,{headers:{Authorization:'Bearer '+notice.currentSessionClaim.sessionToken}});return {httpStatus:r.status,...await r.json()};};
 const postClaim=async notice=>{const {url,sessionToken,...input}=notice.currentSessionClaim,r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionToken},body:JSON.stringify(input)});return {httpStatus:r.status,...await r.json()};};
 return {...f,wakes,connected,waitNotice,readEnvelope,getStatus,postClaim};
}
async function fileSnapshot(directory){const entries=await readdir(directory,{withFileTypes:true}),result={};for(const entry of entries){const path=join(directory,entry.name);if(entry.isDirectory())Object.assign(result,await fileSnapshot(path));else if(entry.isFile())result[path]=createHash('sha256').update(await readFile(path)).digest('hex');}return result;}

async function directVisualFixture(t,requestId,{fromDialogue=false,text='制作已批准的签到视觉稿',failQueuedSave=false,failFinalPreflight=false,canvasLayer=false,audit=false,submitToQueue,hostReady=()=>true,sourceSeed,repairLimit,repairProbe,targetSize={width:256,height:256}}={}){
 const subscription=fromDialogue?controlledSubscription({responses:()=>{
  const type='response.completed',response={id:'resp_visual_plan',status:'completed',output:[{type:'message',role:'assistant',content:[
   {type:'output_text',text:JSON.stringify({advice:['优先显示签到状态'],questions:[]})}
  ]}],usage:{input_tokens:12,output_tokens:17,total_tokens:29}};
  return new Response(`event: ${type}\ndata: ${JSON.stringify({type,response})}\n\n`,{headers:{'content-type':'text/event-stream'}});
 }}):undefined;
 let checksUntilFailure=0;
 const wakes=[],f=await nativeFixture(t,{subscriptionOptions:subscription?.options,codex:{...verifiedBusinessHost,
 ...(repairProbe?{verifyHostProbe:repairProbe}:{}),
 verifyHostAccess:async context=>hostReady()?verifiedBusinessHost.verifyHostAccess(context):{status:'unverified'},
 checkCapabilities:async context=>{
  if(!hostReady())return {};
  const checks=await verifiedBusinessHost.checkCapabilities(context);
  if(context.requirements.includes('imageGeneration')&&checksUntilFailure>0&&--checksUntilFailure===0)checks.imageGeneration={status:'unavailable',message:'受控最终预检失败'};
  return checks;
 },transport:{
  async submit(envelope){if(submitToQueue)return submitToQueue(envelope);assert.fail('直接交付不应进入普通队列');},
  async wake(notice){wakes.push(notice);return {accepted:true};},
 }}});
 const connected=await connectRole(f,'planning','original-visual-planning');
 assert.equal(connected.httpStatus,200,connected.error);
 const {id:projectId,pages:[{id:pageId}]}=f.project,base=`/api/projects/${projectId}`;
 if(sourceSeed){
  const png=(await readFile(new URL('../fixtures/panel.png',import.meta.url))).toString('base64');
  const seeded=await f.call(base+'/'+sourceSeed,{pageId,png,name:'既有原图.png',...(sourceSeed==='references'?{role:'structure'}:{})});
  assert.equal(seeded.httpStatus,200,seeded.error);
 }
 const input=await f.call(base+'/visual-input',{pageId,...targetSize,functions:'签到进度和领取反馈',visualRequirements:'蓝灰底色',...(audit?{creationControls:{layout:'change',style:'change'}}:{})});
 assert.equal(input.httpStatus,200,input.error);
 const inputDigest=input.visualDrafts.input.digest;
 const approved=await f.call(base+'/approve-visual',{inputDigest,scope:'当前页面一份整体视觉稿',maxCalls:repairLimit??1,stopCondition:'关键项通过或授权次数用完即停',actor:'user',purpose:'production',authorizationEvidence:'受控验收，仅核对调用许可',canvasLayer,
  ...(repairLimit?{autoRepair:true,authorizationSource:'local-editor-explicit-confirmation'}:{})});
 assert.equal(approved.httpStatus,200,approved.error);
 const approval=approved.visualDrafts.approvals.at(-1);
 const visualInput={requestId,text,context:{projectId,pageId,inputDigest,approvalId:approval.id}};
 if(failQueuedSave)f.service.requestFileIO={async rename(source,destination){
  const {record}=JSON.parse(await readFile(source,'utf8'));
  if(record?.requestId===requestId&&record.status==='queued')throw Object.assign(new Error('受控排队快照写入失败'),{code:'EIO'});
  await rename(source,destination);
 }};
 if(subscription){
  const dialogue=base+'/project-dialogue',revisionId='direct-handoff-plan';
  assert.equal((await f.call('/api/subscription/authorize',{addAccount:true})).httpStatus,200);
  assert.equal((await subscription.callback()).status,200);
  assert.equal((await f.call('/api/subscription/check',{})).httpStatus,200);
  const {context}=await f.call(dialogue+'?pageId='+pageId);
  assert.equal((await f.call(dialogue,{operationId:revisionId,pageId,expectedPageDigest:context.pageDigest,text:'签到计划'})).httpStatus,202);
  let dialogueState;
  for(let n=0;n<100;n++){
   dialogueState=await f.call(dialogue);
   if(dialogueState.revisions?.some(item=>item.id===revisionId))break;
   await new Promise(r=>setTimeout(r,5));
  }
  assert.ok(dialogueState.revisions?.some(item=>item.id===revisionId),JSON.stringify(dialogueState.tasks));
  const {intent,error}=await f.call(dialogue+'/production',{operationId:'direct-visual-intent',kind:'visual',source:'result-button',revisionId,pageId});
  assert.ok(intent,error);
  const pending=base+'/pending-drafts';
  assert.equal((await f.call(pending,{productionIntentId:intent.id,role:'planning',operation:{path:'/api/visual-codex/requests',input:visualInput}})).httpStatus,200);
  const draftPath=pending+'/'+intent.id;
  let review=await f.call(draftPath+'/review',{confirmed:true});
  if(failFinalPreflight){
   checksUntilFailure=3;
   const blocked=await f.call(draftPath+'/submit',{confirmed:true,revision:review.draft.revision});
   assert.equal(blocked.notDispatched,true,JSON.stringify(blocked));
   assert.equal(blocked.draft.stage,'ready');assert.equal(blocked.draft.requestId,undefined);
   assert.equal(blocked.preflight.checks.find(check=>check.capability==='imageGeneration').message,'受控最终预检失败');
   assert.equal(wakes.length,0);
   const p=await f.call(base);assert.equal(p.visualDrafts.attempts.length,0);
   const stale=await f.call(draftPath+'/submit',{confirmed:true,revision:review.draft.revision});
   assert.equal(stale.httpStatus,409);assert.equal(wakes.length,0);
   review=await f.call(draftPath+'/review',{confirmed:true});assert.equal(review.canStart,true);
  }
  const queued=await f.call(draftPath+'/submit',{confirmed:true,revision:review.draft?.revision});
  assert.equal(queued.draft?.stage,'submitted',JSON.stringify(queued));
  assert.equal(queued.draft.requestId,requestId);
 }else{
  const binding=await f.call('/api/visual-codex/binding');
  const queued=await f.call('/api/visual-codex/requests',visualInput,{'X-LayerScene-Session':binding.sessionToken});
  assert.equal(queued.httpStatus,202,queued.error);
 }
 const wakeDeadline=performance.now()+15000;
 while(!wakes.length&&performance.now()<wakeDeadline)await new Promise(r=>setTimeout(r,20));
 assert.equal(wakes.length,1);
 assert.equal(wakes[0].targetThreadId,currentThread);
 const notice=wakes[0],{url,sessionToken,...selector}=notice.currentSessionClaim;
 const claim=async (editor=f)=>{
  const r=await fetch(new URL(new URL(url).pathname,editor.origin),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionToken},body:JSON.stringify(selector)});
  assert.equal(r.status,200);
  return r.json();
 };
 const request=async (editor=f)=>{
  const bridge=await editor.call('/api/visual-codex/binding');
  return editor.call('/api/visual-codex/requests/'+requestId,undefined,{'X-LayerScene-Session':bridge.sessionToken});
 };
 const acknowledge=async (granted,patch={},bearer=sessionToken,editor=f)=>{
  const path=new URL(url).pathname.replace(/\/claim$/,'/acknowledge');
  const response=await fetch(new URL(path,editor.origin),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+bearer},
   body:JSON.stringify({...selector,sessionId:granted.sessionId,sha256:granted.handoff.sha256,...patch})});
  return {httpStatus:response.status,...await response.json()};
 };
 const readHandoff=async granted=>JSON.parse((await readFile(granted.handoff.path,'utf8')).slice('LAYERSCENE_REQUEST_JSON\n'.length));
 const status=async (editor=f,bearer=sessionToken)=>{
  const original=new URL(notice.currentSessionStatus.url);
  const result=await fetch(new URL(original.pathname+original.search,editor.origin),{headers:{Authorization:'Bearer '+bearer}});
  assert.equal(result.status,200);
  return result.json();
 };
 const progress=(envelope,result,editor=f)=>editor.call(new URL(envelope.callback.url).pathname,
  {requestId,targetThreadId:currentThread,status:'running',result},{Authorization:'Bearer '+envelope.callback.token});
 return {...f,base,claim,inputDigest,notice,requestId,request,acknowledge,wakes,readHandoff,progress,connected,status};
}

const directVisualExecutor={coordinatorThreadId:currentThread,executorId:'/root/controlled-visual-worker',evidence:'受控外部执行者真实名额与开始的边界替身'};
const directVisualReserve={...directVisualExecutor,capacity:1,operation:'execution-claim'};
const directVisualStart={...directVisualExecutor,operation:'execution-start'};

for(const needsProof of [false,true])test('自动修订沿原绑定直投一次，重复回执不另发'+(needsProof?'，缺少读取证据时自动零图检查':''),async t=>{
 let accessReady=true;
 const f=await directVisualFixture(t,'auto-repair-routed',{canvasLayer:true,audit:true,repairLimit:2,hostReady:()=>accessReady,
  ...(needsProof?{repairProbe:async({challenge})=>{
   accessReady=true;return {status:'verified',files:challenge.files.map(file=>({...file,readable:true})),viewedImages:challenge.images};
  }}:{})}),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 assert.equal((await f.acknowledge(grant)).httpStatus,200);
 assert.equal((await f.progress(envelope,directVisualReserve)).application.executionGranted,true);
 await f.progress(envelope,directVisualStart);
 assert.equal((await f.progress(envelope,{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).application.dispatchGranted,true);
 const {controlledCanvasReview}=await import('../../test-support/visual-review.js'),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const sha256=createHash('sha256').update(png).digest('hex'),raw=JSON.stringify({image:png.toString('base64')});
 await writeFile(c.storage.rawResultPath,raw);
 const result={projectId:c.projectId,pageId:c.pageId,attemptId:c.attemptId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,rawResultPath:c.storage.rawResultPath,
  rawResultSha256:createHash('sha256').update(raw).digest('hex'),png:{pointer:'/image',encoding:'base64',sha256},
  canvasReview:controlledCanvasReview(c,sha256,{requirements:{status:'failed',evidence:'缺少领取按钮',revisionInstruction:'恢复领取按钮'}})};
 const send=()=>f.call(new URL(envelope.callback.url).pathname,{requestId:f.requestId,targetThreadId:currentThread,status:'completed',
  response:'受控一次图片返回',source:{host:'local',interface:'controlled',responseId:'auto-repair-return'},result},{Authorization:'Bearer '+envelope.callback.token});
 accessReady=!needsProof;
 assert.equal((await send()).application.status,'review-failed');
 for(let n=0;n<150&&f.wakes.length<2;n++)await new Promise(resolve=>setTimeout(resolve,20));
 const statusPath=f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId;
 const status=(await f.call(statusPath)).original;
 assert.equal(f.wakes.length,2,status?.message);
 assert.equal(f.wakes[1].targetThreadId,currentThread);
 if(needsProof){
  assert.equal(status.state,'checking_host');assert.match(status.message,/已用 1 \/ 2/);
  const {url,sessionToken,...selectors}=f.wakes[1].currentSessionClaim;
  const claimed=await f.call(url,selectors,{Authorization:'Bearer '+sessionToken});assert.equal(claimed.claimGranted,true);
  const diagnostic=await f.readHandoff(claimed);
  assert.equal(diagnostic.context.kind,'host-diagnostic');assert.deepEqual(diagnostic.diagnostic.images,[c.storage.candidatePngPath]);
  const before=await f.call(f.base);assert.equal(before.visualDrafts.attempts.length,1);
  const result=await f.call(diagnostic.callback.url,{operationId:diagnostic.diagnostic.operationId,digest:diagnostic.diagnostic.digest},{Authorization:'Bearer '+diagnostic.callback.token});
  assert.equal(result.httpStatus,200,result.error);
  for(let n=0;n<150&&f.wakes.length<3;n++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(f.wakes.length,3,(await f.call(statusPath)).original?.message);
 }
 assert.equal((await send()).application.status,'review-failed');
 assert.equal((await f.call(statusPath)).original.requestId,f.wakes.at(-1).currentSessionClaim.requestId);
 assert.equal(f.wakes.length,needsProof?3:2);
 const attempts=(await f.call(f.base)).visualDrafts.attempts;
 assert.equal(attempts.length,2);assert.equal(attempts[1].approvalId,attempts[0].approvalId);
 assert.equal(attempts[1].dispatchedAt,undefined);
});

for(const [label,oldExecutorId] of [['执行者路径不同','/root/other-visual-worker'],['执行者路径相同',directVisualExecutor.executorId]])
test('主聊天签收后用本聊天唯一执行者占用宿主剩余名额，另一聊天的未知名额保持原状态：'+label,async t=>{
 const ordinary=[];
 const f=await directVisualFixture(t,'visual-with-one-local-worker',{submitToQueue:async envelope=>{ordinary.push(envelope);return {accepted:true};}});
 const otherThread='00000000-0000-0000-0000-000000000153';
 const native=new DatabaseSync(join(f.home,'state_5.sqlite'));
 native.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(otherThread,'native-project','E:\\LayerScene',0,'另一个主聊天',null);native.close();
 const other=await f.service.create({name:'另一个工程',width:256,height:256});
 const otherBase='/api/projects/'+other.id;
 await f.service.selectCodexProject(other.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 await f.service.bindConversation(other.id,{actor:'user',role:'planning',operationId:'other-planning',evidence:'独立受控聊天',
  binding:{host:'local',projectId:'native-project',threadId:otherThread,title:'另一个主聊天'}});
 const saved=await f.call(otherBase+'/visual-input',{pageId:other.pages[0].id,width:256,height:256,functions:'标题与领取',visualRequirements:'木质暖色'});
 assert.equal(saved.httpStatus,200,saved.error);
 const inputDigest=saved.visualDrafts.input.digest;
 const approval=await f.call(otherBase+'/approve-visual',{inputDigest,scope:'另一界面一张',maxCalls:1,stopCondition:'一张即停',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控验收仅占用名额'});
 assert.equal(approval.httpStatus,200,approval.error);
 const selector=await f.call('/api/visual-codex/binding');
 const received=await f.call('/api/visual-codex/requests',{requestId:'older-visual-slot',text:'另一界面',context:{projectId:other.id,pageId:other.pages[0].id,inputDigest,approvalId:approval.visualDrafts.approvals.at(-1).id}},{'X-LayerScene-Session':selector.sessionToken});
 assert.equal(received.httpStatus,202,received.error);
 for(let n=0;n<100&&!ordinary.length;n++)await new Promise(r=>setTimeout(r,10));
 const old=ordinary[0];assert.equal(old.targetThreadId,otherThread);
 const oldProgress=(status,result,extra)=>f.call(old.callback.url,{requestId:old.requestId,targetThreadId:otherThread,status,result,...extra},{Authorization:'Bearer '+old.callback.token});
 const oldClaim=await oldProgress('running',{...directVisualReserve,coordinatorThreadId:otherThread,executorId:oldExecutorId});
 assert.equal(oldClaim.application?.executionGranted,true,JSON.stringify(oldClaim));
 const unknown=await oldProgress('unknown',undefined,{error:'受控旧执行记录待核对'});
 assert.equal(unknown.status,'unknown');assert.ok(unknown.execution?.reservedAt);
 const capacity=()=>f.call(otherBase+'/image-coordination/capacity');
 assert.equal((await capacity()).available,1);

 const claim=await f.claim();assert.equal(claim.claimGranted,true);
 assert.equal((await f.acknowledge(claim)).httpStatus,200);
 const envelope=await f.readHandoff(claim);
 const reservation=await f.progress(envelope,directVisualReserve);
 assert.equal(reservation.application?.executionGranted,true,JSON.stringify({application:reservation.application,error:reservation.error}));
 assert.equal((await f.progress(envelope,directVisualStart)).application.status,'execution-started');
 const {attemptId,inputDigest:visualDigest,parameters}=envelope.context;
 const dispatch=()=>f.progress(envelope,{operation:'claim-dispatch',attemptId,inputDigest:visualDigest,parameters});
 assert.equal((await dispatch()).application.dispatchGranted,true);
 assert.equal((await dispatch()).application.dispatchGranted,false);
 const after=await capacity();assert.equal(after.available,0);
 assert.deepEqual(after.occupied.map(item=>item.id).sort(),[old.requestId,envelope.requestId].sort());
 assert.equal((await f.call(otherBase)).visualDrafts.attempts[0].dispatchedAt,undefined);
 assert.equal(f.wakes.length,1);
});

async function directComponentFixture(t,{componentCount=1,direct=true,fromDialogue=false,withQualifiedReuse=false,duringQueueSave}={}){
 const ordinary=[],wakes=[],deliveries=new EventEmitter();
 const projectFixture=withQualifiedReuse?await formalStyleFixture(t):undefined;
 const subscription=fromDialogue?controlledSubscription({responses:()=>{
  const type='response.completed',response={id:'resp_component_plan',status:'completed',output:[{type:'message',role:'assistant',
   content:[{type:'output_text',text:JSON.stringify({advice:['独立制作确认底板'],questions:[]})}]}],
   usage:{input_tokens:12,output_tokens:17,total_tokens:29}};
  return new Response(`event: ${type}\ndata: ${JSON.stringify({type,response})}\n\n`,{headers:{'content-type':'text/event-stream'}});
 }}):undefined;
 const f=await nativeFixture(t,{projectFixture,subscriptionOptions:subscription?.options,codex:{...verifiedBusinessHost,executionScheduling:false,transport:{
  async submit(envelope){ordinary.push(envelope);deliveries.emit('ordinary:'+envelope.requestId);return {accepted:true};},
  async wake(notice){wakes.push(notice);deliveries.emit('direct:'+notice.currentSessionClaim.requestId);return {accepted:true};},
 }}});
 const {id:projectId,pages:[{id:originalPageId}]}=f.project,base='/api/projects/'+projectId;
 const target=withQualifiedReuse?await f.call(base+'/pages',{operationId:'add-reuse-target',name:'确认底板目标界面',width:256,height:256}):null;
 if(withQualifiedReuse)assert.equal(target.httpStatus,200,target.error);
 const pageId=target?.pages.at(-1).id??originalPageId;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await f.call(base+'/references',{name:'签到截图.png',role:'structure',pageId,png:png.toString('base64')});
 const ref=uploaded.referencePlanning.references.at(-1);
 const analyzed=await f.call(base+'/continuous-analysis',{pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}});
 assert.equal(analyzed.httpStatus,200,analyzed.error);
 const originalAnalysis=()=>ordinary.find(e=>e.requestId===analyzed.requestId);
 if(!originalAnalysis())await once(deliveries,'ordinary:'+analyzed.requestId,{signal:AbortSignal.timeout(15000)});
 const analysis=originalAnalysis();
 assert.ok(analysis,'原清单分析已投递');
 assert.equal(analysis.context.kind,'reference-analysis');
 assert.equal(analysis.context.pageId,pageId);
 const rows=[
  {id:'C01',name:'确认底板',description:'独立底板，排除普通文字',outputType:'透明PNG',englishName:'confirm-plate'},
  withQualifiedReuse?{id:'C02',name:'背景',description:'沿用已审核的完整页面背景',outputType:'单图',englishName:'background'}
   :{id:'C02',name:'关闭图标',description:'独立图标，排除普通文字',outputType:'透明PNG',englishName:'close-icon'},
 ];
 const completed=await f.call(new URL(analysis.callback.url).pathname,{
  requestId:analysis.requestId,targetThreadId:analysis.targetThreadId,status:'completed',response:'受控原图分析',
  source:{host:'local',interface:'test',responseId:analysis.requestId},
  result:{projectId,pageId,inputDigest:analysis.context.inputDigest,rows,ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],
   observations:rows.map((r,i)=>({componentId:r.id,sourceReferenceId:ref.id,sourceSha256:ref.sha256,
    referenceBBox:[i*40,0,i*40+40,40],includes:r.name,excludes:'普通文字',evidence:'受控原图观察',observationMethod:'actual-image-review',status:'observed'}))},
 },{Authorization:'Bearer '+analysis.callback.token});
 assert.equal(completed.httpStatus,200,completed.error);
 const state=await f.call(base+'/continuous-state/'+pageId),{draft}=state;
 if(withQualifiedReuse){
  const picked=await f.call(base+'/continuous-reuse',{pageId,listDigest:draft.digest,pageDigest:state.pageDigest,componentId:'C02',
   sourceComponentId:projectFixture.binding.componentId,versionId:projectFixture.binding.versionId,sha256:projectFixture.reference.sha256,
   assessment:'沿用合格完整背景，核对既有造型、功能、固定内容、颜色、材质和普通状态。'});
  assert.equal(picked.httpStatus,200,picked.error);
 }
 const ready=direct?await connectRole(f,'editing','direct-component-editing'):null;
 if(ready)assert.equal(ready.operation?.state,'ready',ready.error);
 let queueSaveCheck;
 if(duringQueueSave)f.service.requestFileIO={async rename(source,destination){
  const {record}=JSON.parse(await readFile(source,'utf8'));
  if(!queueSaveCheck&&record?.context?.kind==='component-generation'&&record.status==='queued'){
   queueSaveCheck=Promise.resolve(duringQueueSave(f,ready,record,wakes));
   await queueSaveCheck.catch(()=>{});
  }
  await rename(source,destination);
 }};
 const productionIds=rows.slice(0,componentCount).map(row=>row.id);
 const componentIds=withQualifiedReuse?[...productionIds,'C02']:productionIds;
 const operation={path:base+'/continuous-create',input:{pageId,listDigest:draft.digest,componentIds,
  memberBudgets:productionIds.map(componentId=>({componentId,maxCalls:1})),maxCalls:componentCount,
  productionReview:fixtureProductionReview(draft,{coverage:componentIds.length===rows.length?'full':'partial'}),
  actor:'user',purpose:'production',stopCondition:'本件一次，合格即停'}};
 let created;
 if(fromDialogue){
  const dialogue=base+'/project-dialogue',revisionId='direct-single-component-plan';
  assert.equal((await f.call('/api/subscription/authorize',{addAccount:true})).httpStatus,200);
  assert.equal((await subscription.callback()).status,200);
  assert.equal((await f.call('/api/subscription/check',{})).httpStatus,200);
  const {context}=await f.call(dialogue+'?pageId='+pageId);
  assert.equal((await f.call(dialogue,{operationId:revisionId,pageId,expectedPageDigest:context.pageDigest,text:'独立制作确认底板'})).httpStatus,202);
  for(let n=0;n<100;n++){
   if((await f.call(dialogue)).revisions.some(item=>item.id===revisionId))break;
   await new Promise(resolve=>setTimeout(resolve,5));
  }
  const {intent,error}=await f.call(dialogue+'/production',{operationId:'direct-single-component-intent',kind:'components',source:'result-button',revisionId,pageId});
  assert.ok(intent,error);
  const pending=base+'/pending-drafts';
  const {members,blockedComponentIds,newComponentIds}=state.scope;
  operation.input.expectedPageDigest=state.pageDigest;
  operation.input.expectedScope={members:members.filter(m=>componentIds.includes(m.componentId)),
   blockedComponentIds:blockedComponentIds.filter(id=>componentIds.includes(id)),
   newComponentIds:newComponentIds.filter(id=>componentIds.includes(id))};
  const stored=await f.call(pending,{productionIntentId:intent.id,role:'editing',operation});
  assert.equal(stored.httpStatus,200,stored.error);
  const path=pending+'/'+intent.id,reviewed=await f.call(path+'/review',{confirmed:true});
  const submitted=await f.call(path+'/submit',{confirmed:true,revision:reviewed.draft?.revision});
  assert.equal(submitted.draft?.stage,'submitted',JSON.stringify(submitted));
  created=submitted.result;
 }else{
  created=await f.call(operation.path,operation.input);
  assert.equal(created.httpStatus,200,created.error);
 }
 const {requestId}=created.batch.members.find(member=>member.kind!=='qualified-version');
 const request=async(editor=f)=>{
  const binding=await editor.call('/api/component-codex/binding');
  return editor.call('/api/component-codex/requests/'+requestId,undefined,{'X-LayerScene-Session':binding.sessionToken});
 };
 // 交接可能早于创建响应。只等待目标请求，查询接口会等候排队快照写入。
 const delivered=direct?wakes.some(w=>w.currentSessionClaim.requestId===requestId):ordinary.some(e=>e.requestId===requestId);
 const signal=AbortSignal.timeout(15000);
 if(!delivered)await once(deliveries,(direct?'direct:':'ordinary:')+requestId,{signal});
 let queued=await request();
 while(queued.status==='submitting'&&!signal.aborted){
  await new Promise(resolve=>setTimeout(resolve,20));
  queued=await request();
 }
 if(duringQueueSave)assert.ok(queueSaveCheck,'核对原组件排队快照写入期间的领取限制');
 await queueSaveCheck;
 assert.equal(queued.requestId,requestId);
 assert.equal(queued.status,'queued',queued.error);
 const notice=wakes.find(w=>w.currentSessionClaim.requestId===requestId);
 if(direct)assert.ok(notice,'原组件收到直接通知');
 const claim=async(editor=f)=>{
  const {url,sessionToken,...selector}=notice.currentSessionClaim;
  return editor.call(new URL(url).pathname,selector,{Authorization:'Bearer '+sessionToken});
 };
 const acknowledge=(granted,patch={},editor=f,bearer=notice.currentSessionClaim.sessionToken)=>{
  const {url,sessionToken,...selector}=notice.currentSessionClaim;
  return editor.call(new URL(url).pathname.replace(/\/claim$/,'/acknowledge'),
   {...selector,sessionId:granted.sessionId,sha256:granted.handoff.sha256,...patch},{Authorization:'Bearer '+bearer});
 };
 const readEnvelope=async granted=>JSON.parse((await readFile(granted.handoff.path,'utf8')).slice('LAYERSCENE_REQUEST_JSON\n'.length));
 const progress=(envelope,result,editor=f)=>editor.call(new URL(envelope.callback.url).pathname,
  {requestId,targetThreadId:envelope.targetThreadId,status:'running',result:{taskId:envelope.context.id,
   imageCoordinationId:envelope.context.imageCoordinationId,coordinatorThreadId:envelope.targetThreadId,executorId:'/root/controlled-component-worker',...result}},
  {Authorization:'Bearer '+envelope.callback.token});
 const task=async(editor=f)=>(await editor.call(base+'/task-recovery')).tasks.find(item=>item.requestId===requestId);
 const control=(action,editor=f,suffix='')=>editor.call(base+'/task-control',{stage:'component',requestId,action,operationId:'direct-component-'+action+suffix});
 return {...f,base,requestId,request,notice,claim,acknowledge,readEnvelope,progress,task,control,wakes,ordinary,ready,batch:created.batch};
}

const directComponentReserve={operation:'execution-claim',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',
 toolResult:{agent_id:'/root/controlled-component-worker'},evidence:'受控外部委派工具返回'}};
const directComponentStart={operation:'execution-start',evidence:'受控外部执行者实际开始依据'};

test('单件组件直接交付签收后仍待实际开始，原时限与证据冷重开一致',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directComponentFixture(t),granted=await f.claim();
 assert.equal(granted.claimGranted,true,granted.error);
 assert.ok(granted.acknowledgement?.url,'组件主聊天领取时收到认证签收地址');
 const before=await f.request(),submitted=Date.parse(before.createdAt);
 assert.equal(Date.parse(before.responseWait.expiresAt),submitted+120000);
 t.mock.timers.setTime(submitted+110000);
 assert.equal((await f.acknowledge(granted,{sha256:'0'.repeat(64)})).httpStatus,409);
 assert.equal((await f.acknowledge(granted,{role:'planning'})).httpStatus,403);
 assert.equal((await f.acknowledge(granted,{},f,f.ready.sessionToken)).httpStatus,403);
 const [receipt,duplicate]=await Promise.all([f.acknowledge(granted),f.acknowledge(granted)]);
 assert.equal(receipt.httpStatus,200,receipt.error);
 assert.deepEqual(duplicate,receipt);
 assert.equal(Date.parse(receipt.expiresAt),submitted+480000);
 const waiting=await f.request(),task=await f.task();
 assert.equal(waiting.status,'queued');
 assert.equal(waiting.execution.reservedAt,undefined);
 assert.equal(waiting.execution.startedAt,undefined);
 assert.equal(waiting.responseWait.handoffReceived.sha256,granted.handoff.sha256);
 assert.equal(task.reason,'主聊天已接收，等待实际开始。');
 assert.equal(task.budget.usedCalls,0);
 assert.equal(task.budget.reservedCalls,0);
 t.mock.timers.setTime(submitted+200000);
 await f.close();
 const cold=await f.reopen();
 assert.deepEqual((await f.request(cold)).responseWait,waiting.responseWait);
 assert.deepEqual(await f.acknowledge(granted,{},cold),receipt);
 assert.equal((await f.request(cold)).revision,waiting.revision);
 assert.equal(f.wakes.filter(w=>w.currentSessionClaim.requestId===f.requestId).length,1);
});

test('工程对话单件签收后暂停再继续，在原两分钟以后登记同一实际执行者',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const f=await directComponentFixture(t,{fromDialogue:true}),granted=await f.claim(),envelope=await f.readEnvelope(granted);
 assert.match(granted.executionInstructions.join('\n'),/签收后立即[\s\S]*execution-claim[\s\S]*execution-start[\s\S]*dispatchGranted/);
 const {createdAt,responseWait}=await f.request(),submitted=Date.parse(createdAt);
 const premature=await f.progress(envelope,directComponentReserve);
 assert.equal(premature.httpStatus,409);
 assert.match(premature.error,/签收/);
 assert.equal((await f.control('pause')).httpStatus,200);
 assert.equal((await f.acknowledge(granted)).httpStatus,409);
 assert.deepEqual((await f.request()).responseWait,responseWait);
 assert.equal((await f.control('resume')).httpStatus,200);
 t.mock.timers.setTime(submitted+110000);
 const receipt=await f.acknowledge(granted);
 assert.equal(receipt.httpStatus,200,receipt.error);
 assert.equal((await f.control('pause',f,'-received')).httpStatus,200);
 t.mock.timers.setTime(submitted+180000);
 const paused=await f.progress(envelope,directComponentReserve);
 assert.equal(paused.httpStatus,409);
 assert.equal((await f.control('resume',f,'-received')).httpStatus,200);
 assert.equal((await f.progress(envelope,directComponentReserve)).application?.executionGranted,true);
 const delayed=await f.call(new URL(envelope.callback.url).pathname,{requestId:f.requestId,targetThreadId:envelope.targetThreadId,status:'queued'},
  {Authorization:'Bearer '+envelope.callback.token});
 assert.equal(delayed.httpStatus,200,delayed.error);
 assert.equal(delayed.application?.executionGranted,false);
 assert.equal((await f.request()).application?.executionGranted,true);
 assert.equal((await f.progress(envelope,directComponentReserve)).application?.executionGranted,false);
 assert.equal((await f.request()).execution.startedAt,undefined);
 t.mock.timers.setTime(submitted+479999);
 const started=await f.progress(envelope,directComponentStart);
 assert.equal(started.application?.status,'execution-started',started.error);
 assert.equal(started.execution.startedAt,new Date(submitted+479999).toISOString());
 assert.equal(started.responseWait.status,'acknowledged');
 assert.equal(started.responseWait.evidence,'authenticated-execution-start');
 assert.equal(started.responseWait.expiresAt,receipt.expiresAt);
 assert.equal((await f.task()).state,'running');
 assert.equal((await f.task()).budget.usedCalls,0);
 t.mock.timers.setTime(submitted+480000);
 assert.equal((await f.progress(envelope,directComponentStart)).execution.startedAt,started.execution.startedAt);
 const execute=async(operation,args)=>{
  const response=await f.progress(envelope,{operation,operationId:'bounded-component-'+operation,arguments:args});
  assert.equal(response.httpStatus,200,response.error);
  return response.application;
 };
 const reference=(await execute('reference',{box:[0,0,40,40]})).authority;
 const identity={...reference,observation:{status:'observed',location:'受控确认底板位置',reference_sha256:reference.reference_sha256},
  visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(field=>[field,field==='exclusions'?'排除普通文字':'受控夹具底板的已知外观'])),effects_kind:'none'};
 assert.equal((await execute('initialize',{identity,fallback:{background:'black',reason:'受控夹具的浅色边缘在黑底可辨'}})).dispatchGranted,false);
 const ready={executor:'/root/controlled-component-worker',storage_verified:true};
 const permission=await execute('advance',{ready});
 assert.equal(permission.dispatchGranted,true);
 assert.ok(permission.work?.attempt_id);
 assert.equal((await execute('advance',{ready})).dispatchGranted,false);
 assert.equal((await f.task()).budget.usedCalls,0);
 const persisted=await f.request();
 await f.close();
 const cold=await f.reopen(),original=await f.request(cold);
 assert.deepEqual(original.responseWait,started.responseWait);
 assert.deepEqual(original.execution,persisted.execution);
 assert.equal((await f.task(cold)).budget.usedCalls,0);
 assert.equal(f.wakes.filter(w=>w.currentSessionClaim.requestId===f.requestId).length,1);
});

for(const mode of ['未签收','已签收未开始','停止'])test('单件直接制作拒绝逾期或停止后的新许可：'+mode,async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directComponentFixture(t,{fromDialogue:mode==='停止'}),granted=await f.claim(),envelope=await f.readEnvelope(granted);
 const submitted=Date.parse((await f.request()).createdAt);
 const received=mode!=='未签收',deadline=submitted+(received?480000:120000);
 if(received){
  const receipt=await f.acknowledge(granted);
  assert.equal(receipt.httpStatus,200,receipt.error);
  assert.equal(Date.parse(receipt.expiresAt),deadline);
 }
 if(mode==='已签收未开始'){
  t.mock.timers.setTime(deadline-1);
  assert.equal((await f.progress(envelope,directComponentReserve)).application?.executionGranted,true);
 }
 if(mode==='停止')assert.equal((await f.control('stop')).httpStatus,200);
 else t.mock.timers.setTime(deadline);
 assert.equal((await f.acknowledge(granted)).httpStatus,409);
 const claim=await f.progress(envelope,directComponentReserve);
 if(mode==='已签收未开始')assert.equal(claim.application?.executionGranted,false,claim.error);
 else assert.equal(claim.httpStatus,409,claim.error);
 assert.equal((await f.progress(envelope,directComponentStart)).httpStatus,409);
 assert.equal((await f.progress(envelope,{operation:'advance',operationId:'late-image',arguments:{ready:{executor:'/root/controlled-component-worker',storage_verified:true}}})).httpStatus,409);
 await f.close();
 const cold=await f.reopen(),original=await f.request(cold),task=await f.task(cold);
 assert.equal(Date.parse(original.responseWait.expiresAt),deadline);
 assert.equal(!!original.responseWait.handoffReceived,received);
 assert.equal(original.execution.startedAt,undefined);
 assert.equal(task.budget.usedCalls,0);
 assert.equal(task.budget.reservedCalls,0);
 assert.equal(task.state,mode==='停止'?'stopped':'unknown');
 if(mode!=='停止')assert.equal(original.reasonCode,'response-timeout');
 const unrelated=f.wakes.filter(w=>w.currentSessionClaim.requestId!==f.requestId);
 for(const notice of unrelated){
  const {requestId}=notice.currentSessionClaim;
  const delivered=await f.readEnvelope({handoff:{path:join(f.sessionDirectory,'delivery',requestId+'.envelope.json')}});
  assert.notEqual(delivered.context.originalRequestId,f.requestId,JSON.stringify({requestId,kind:delivered.context.kind}));
 }
 assert.equal(f.wakes.filter(w=>w.currentSessionClaim.requestId===f.requestId).length,1);
});

for(const [variant,available] of [['当前单件无许可',2],['旧流程单件无许可',2],['只读检查未领取许可',2],['本图还有成员',1],['已领取原图片许可',1],['已登记原图片实际开始',1]])test('原组件实际开始后停止并冷重开的图片容量：'+variant,async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const direct=variant!=='旧流程单件无许可',multi=variant==='本图还有成员';
 const f=await directComponentFixture(t,{fromDialogue:true,direct,componentCount:multi?2:1});
 const request=await f.request(),submitted=Date.parse(request.createdAt);
 const granted=direct?await f.claim():null;
 const envelope=granted?await f.readEnvelope(granted):f.ordinary.find(item=>item.requestId===f.requestId);
 const extended=direct&&!multi,imageId=envelope.context.imageCoordinationId;
 t.mock.timers.setTime(submitted+110000);
 if(extended){
  assert.equal((await f.acknowledge(granted)).httpStatus,200);
  t.mock.timers.setTime(submitted+300000);
 }else assert.equal(request.responseWait.directHandoff,undefined);
 assert.equal((await f.progress(envelope,directComponentReserve)).application?.executionGranted,true);
 const started=await f.progress(envelope,directComponentStart);
 assert.equal(started.application?.status,'execution-started',started.error);
 assert.deepEqual((await f.task()).budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:0,remainingCalls:1});
 const execute=async(operation,args)=>{
  const response=await f.progress(envelope,{operation,operationId:'stopped-component-'+operation,arguments:args});
  assert.equal(response.httpStatus,200,response.error);
  return response.application;
 };
 const reference=(await execute('reference',{box:[0,0,40,40]})).authority;
 const identity={...reference,observation:{status:'observed',location:'受控确认底板位置',reference_sha256:reference.reference_sha256},
  visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(field=>[field,field==='exclusions'?'排除普通文字':'受控夹具底板的已知外观'])),effects_kind:'none'};
 assert.equal((await execute('initialize',{identity,fallback:{background:'black',reason:'受控夹具的浅色边缘在黑底可辨'}})).dispatchGranted,false);
 if(variant==='只读检查未领取许可'){
  const inspected=await execute('inspect',{});
  assert.equal(inspected.dispatchGranted,false);
  assert.equal(inspected.authority.result.summary.reserved_calls,0);
 }
 const ready={executor:'/root/controlled-component-worker',storage_verified:true};
 const grantedImage=variant.startsWith('已')?await execute('advance',{ready}):null;
 if(grantedImage)assert.equal(grantedImage.dispatchGranted,true);
 if(variant==='已登记原图片实际开始')assert.equal((await execute('image-started',{attempt_id:grantedImage.work.attempt_id,executor:ready.executor,
  evidence:'受控原图片工具已经开始'})).authority?.image_started,true);
 const capacityPath=f.base+'/image-coordination/capacity',imagePath=f.base+'/image-coordination/'+imageId;
 const originalImage=await f.call(imagePath),originalTask=await f.task();
 assert.equal(originalImage.members.length,multi?2:1);
 assert.equal(originalImage.owner.state,'held');
 assert.equal(originalImage.owner.startedAt,started.execution.startedAt);
 assert.deepEqual((await f.call(capacityPath)).occupied,[{kind:'component-image',projectId:f.project.id,id:imageId,state:'running'}]);
 assert.equal((await f.control('pause')).control?.state,'paused');
 assert.equal((await f.call(capacityPath)).available,1);
 assert.equal((await f.control('stop')).control?.state,'stopped');
 assert.equal((await f.progress(envelope,{operation:'advance',operationId:'late-stopped-component-image',
  arguments:{ready}})).httpStatus,409);
 const saved=await f.call(f.base+'/save',{});
 assert.equal(saved.httpStatus,200,saved.error);
 await f.close();
 const cold=await f.reopen(),restored=await f.task(cold),capacity=await cold.call(capacityPath);
 assert.equal(restored.control?.state,'stopped');
 if(variant==='当前单件无许可'){
  assert.equal(restored.state,'unknown');
  const page=await openEditorPage({origin:cold.origin,projectId:f.project.id});
  t.after(()=>page.dispose());
  await page.click('#task-recovery-button');
  const openOriginal=page.$('#task-recovery-open-'+f.requestId);
  assert.ok(openOriginal);
  const labels=openOriginal.parentElement.children.map(item=>item.textContent);
  assert.ok(labels.includes('结果未知，先核对原调用'));
  assert.ok(labels.includes('已停止'));
  assert.equal(!!page.$('#task-recovery-resume-'+f.requestId),false);
  await page.click('#task-recovery-back');
  assert.equal(page.$('#workflow-panel').hidden,true);
 }
 if(!grantedImage)assert.deepEqual(restored.budget,originalTask.budget);
 else assert.equal(restored.budget.usedCalls+restored.budget.reservedCalls+restored.budget.unknownCalls,1);
 assert.deepEqual((await cold.call(imagePath)).owner,originalImage.owner);
 assert.equal((await f.request(cold)).execution.startedAt,started.execution.startedAt);
 assert.deepEqual(capacity.intervals.filter(interval=>interval.id===imageId),[{kind:'component-image',projectId:f.project.id,
  id:imageId,startedAt:started.execution.startedAt,endedAt:null,evidence:directComponentStart.evidence}]);
 assert.equal(capacity.available,available);
 assert.deepEqual(capacity.occupied.map(item=>item.id),available===2?[]:[imageId]);
 if(!direct){
  await cold.close();
  const projectPath=join(f.root,f.project.id,'project.json');
  const requestPath=join(f.root,'.component-requests',createHash('sha256').update(f.requestId).digest('hex')+'.json');
  const originalProject=JSON.parse(await readFile(projectPath,'utf8')),originalRequest=JSON.parse(await readFile(requestPath,'utf8'));
  // 模拟历史上图级投影与请求投影先后保存，以及两份持久证据都受损的工程。
  for(const [scenario,expected] of [['图级开始略早于原请求开始',2],['缺少运行标识',1],['停止早于原请求开始',1]]){
   const project=structuredClone(originalProject),request=structuredClone(originalRequest);
   const owner=project.componentImageCoordination.images.find(item=>item.id===imageId).owner;
   const execution=project.componentGeneration.tasks.find(item=>item.requestId===f.requestId).request.execution;
   if(scenario==='缺少运行标识'){
    delete owner.runId;
    delete execution.runId;
    delete request.record.execution.runId;
   }else{
    const laterStart=new Date(Date.parse(started.execution.startedAt)+7).toISOString();
    execution.startedAt=laterStart;
    request.record.execution.startedAt=laterStart;
    if(expected===2)project.projectDialogue.controls.findLast(item=>item.requestId===f.requestId).createdAt=laterStart;
   }
   await writeFile(projectPath,JSON.stringify(project));
   await writeFile(requestPath,JSON.stringify(request));
   const damaged=await f.reopen();
   assert.equal((await damaged.call(capacityPath)).available,expected,scenario);
   await damaged.close();
  }
 }
});

test('单件组件普通队列和多件直接交付沿既有领取流程',async t=>{
 const queued=await directComponentFixture(t,{direct:false});
 assert.equal((await queued.request()).responseWait.directHandoff,undefined);
 const queuedEnvelope=queued.ordinary.find(e=>e.requestId===queued.requestId);
 assert.equal((await queued.progress(queuedEnvelope,directComponentReserve)).application?.executionGranted,true);
 const multi=await directComponentFixture(t,{componentCount:2}),granted=await multi.claim();
 assert.equal(granted.claimGranted,true,granted.error);
 assert.equal(granted.acknowledgement,undefined);
 assert.equal((await multi.request()).responseWait.directHandoff,undefined);
 assert.equal((await multi.acknowledge(granted)).httpStatus,409);
 const envelope=await multi.readEnvelope(granted);
 assert.equal((await multi.progress(envelope,directComponentReserve)).application?.executionGranted,true);
});

test('单件直接制作可同时复用既有合格版本，签收仍只绑定唯一新组件',async t=>{
 const f=await directComponentFixture(t,{withQualifiedReuse:true}),granted=await f.claim();
 assert.equal(f.batch.members.length,2);
 assert.equal(f.batch.members.filter(member=>member.kind==='qualified-version'&&!member.requestId).length,1);
 assert.equal(granted.claimGranted,true,granted.error);
 assert.ok(granted.acknowledgement?.url,'合格版本复用仍是单件新制作交付');
 const receipt=await f.acknowledge(granted);
 assert.equal(receipt.httpStatus,200,receipt.error);
 const frozen=await f.readEnvelope(granted);
 assert.equal(frozen.context.componentId,'C01');
 assert.deepEqual(frozen.context.approval.componentIds,['C01']);
 assert.equal((await f.task()).budget.usedCalls,0);
});

test('单件直投排队快照保存期间，原主聊天不能提前领取信封或业务凭据',async t=>{
 const f=await directComponentFixture(t,{async duringQueueSave(editor,ready,record,wakes){
  assert.equal(record.responseWait.directHandoff,true);
  const early=await editor.call(editor.base+'/claim',{operationId:ready.operation.operationId,role:'editing',
   requestId:record.requestId,sessionToken:ready.sessionToken});
  assert.equal(early.httpStatus,200,early.error);
  assert.equal(early.claimGranted,false);
  assert.equal(early.handoff,undefined);
  assert.equal(wakes.some(notice=>notice.currentSessionClaim.requestId===record.requestId),false);
 }});
 const granted=await f.claim();
 assert.equal(granted.claimGranted,true,granted.error);
 const envelope=await f.readEnvelope(granted);
 const documents=envelope.conversation.handoff.artifacts.files.filter(file=>file.source==='installation');
 for(const path of ['docs/component-generation.md','docs/component-image-coordination.md'])
  assert.match(documents.find(file=>file.relativePath===path)?.sha256??'',/^[0-9a-f]{64}$/);
 assert.equal((await f.acknowledge(granted)).httpStatus,200);
 assert.equal(f.wakes.filter(w=>w.currentSessionClaim.requestId===f.requestId).length,1);
});

for(const phase of ['预约','实际开始'])test('单件直投冷重开保留截止前的原图级执行证据：'+phase,async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directComponentFixture(t),granted=await f.claim(),envelope=await f.readEnvelope(granted);
 const submitted=Date.parse((await f.request()).createdAt),started=phase==='实际开始',receipt=await f.acknowledge(granted);
 assert.equal(receipt.httpStatus,200,receipt.error);
 t.mock.timers.setTime(submitted+300000);
 if(started)assert.equal((await f.progress(envelope,directComponentReserve)).application?.executionGranted,true);
 const deadline=Date.parse(receipt.expiresAt),operationTime=new Date(deadline-1).toISOString();
 t.mock.timers.setTime(deadline-1);
 f.service.requestFileIO={async rename(source,destination){
  const {record}=JSON.parse(await readFile(source,'utf8'));
  if(record?.requestId===f.requestId&&(started?record.execution?.startedAt:record.execution?.reservedAt))
   throw Object.assign(new Error('受控原桥执行快照保存中断'),{code:'EIO'});
  await rename(source,destination);
 }};
 const operation=await f.progress(envelope,started?directComponentStart:directComponentReserve);
 assert.equal(operation.httpStatus,503,operation.error);
 await f.close();
 t.mock.timers.setTime(deadline);
 const cold=await f.reopen();
 if(started){
  const writeProject=cold.service.projectFileIO.writeFile;
  cold.service.projectFileIO.writeFile=async(path,content)=>{
   const stored=JSON.parse(content).componentGeneration.tasks.find(item=>item.requestId===f.requestId);
   if(stored?.request?.execution?.startedAt)throw Object.assign(new Error('受控原工程执行投影保存中断'),{code:'EIO'});
   return writeProject(path,content);
  };
  assert.equal((await f.request(cold)).httpStatus,500);
  cold.service.projectFileIO.writeFile=writeProject;
  await cold.close();
 }
 const recovery=started?await f.reopen():cold,original=await f.request(recovery);
 if(started){
  const projected=await recovery.call(f.base);
  assert.equal(projected.componentGeneration.tasks.find(item=>item.requestId===f.requestId).request.execution.startedAt,operationTime);
 }
 assert.equal(original.execution?.[started?'startedAt':'reservedAt'],operationTime);
 assert.equal(original.execution.executorId,'/root/controlled-component-worker');
 assert.equal(original.responseWait.handoffReceived.sha256,granted.handoff.sha256);
 assert.equal(original.responseWait.expiresAt,receipt.expiresAt);
 assert.equal(original.responseWait.status,started?'acknowledged':'expired');
 const delayed=await recovery.call(new URL(envelope.callback.url).pathname,{requestId:f.requestId,targetThreadId:envelope.targetThreadId,status:'queued'},
  {Authorization:'Bearer '+envelope.callback.token});
 assert.equal(delayed.httpStatus,200,delayed.error);
 assert.notEqual(delayed.application?.executionGranted,true);
 assert.deepEqual((await f.request(recovery)).application,original.application);
 const replay=await f.progress(envelope,directComponentReserve,recovery);
 assert.equal(replay.application?.executionGranted,false,replay.error);
 if(!started)assert.equal((await f.progress(envelope,directComponentStart,recovery)).httpStatus,409);
 const image=await f.progress(envelope,{operation:'advance',operationId:'recover-direct-image',arguments:{ready:{executor:'/root/controlled-component-worker',storage_verified:true}}},recovery);
 assert.ok(image.httpStatus===409||image.application?.dispatchGranted===false,image.error);
 assert.equal((await f.task(recovery)).budget.usedCalls,0);
 if(started){
  await recovery.close();
  const reopened=await f.reopen(),project=await reopened.call(f.base);
  assert.equal(project.componentGeneration.tasks.find(item=>item.requestId===f.requestId).request.execution.startedAt,operationTime);
 }
});

test('固定唤醒脚本在同一次调用中完成整体稿领取和接收确认',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'visual-wake-claim-and-confirm'),queued=await f.request(),submitted=Date.parse(queued.createdAt);
 t.mock.timers.setTime(submitted+110000);
 const noticePath=join(f.root,'visual-wake-notice.txt'),bytes='LAYERSCENE_REQUEST_JSON\n'+JSON.stringify(f.notice);
 await writeFile(noticePath,bytes);
 const runner=fileURLToPath(new URL('../../src/bridge/wake-claim-runner.mjs',import.meta.url));
 const {stdout}=await promisify(execFile)(process.execPath,[runner,noticePath,createHash('sha256').update(bytes).digest('hex'),f.notice.requestId,currentThread],{windowsHide:true});
 const receipt=JSON.parse(stdout);
 assert.equal(receipt.claimGranted,true);
 assert.equal(receipt.visualDelegation?.protocol,'visual-executor-handoff-v1');
 assert.match(receipt.visualDelegation.code,/multi_agent_v1__send_input/);
 const {spawn,followup,taskFile}=receipt.visualDelegation.native;
 const envelope=await f.readHandoff(receipt);
 assert.equal(spawn.fork_turns,'none');
 assert.doesNotMatch(spawn.message,/工程主聊天|visual-wake-claim-and-confirm/);
 assert.equal(followup.task_name,'ACTUAL_EXECUTOR_ID');
 assert.ok(followup.message.startsWith(`LAYERSCENE_VISUAL_EXECUTOR ${f.requestId} ${envelope.context.attemptId}\n`));
 assert.ok(followup.message.length<1500);
 assert.ok(followup.message.includes(JSON.stringify(taskFile)));
 const taskBytes=await readFile(taskFile.path);
 assert.equal(createHash('sha256').update(taskBytes).digest('hex'),taskFile.sha256);
 const task=taskBytes.toString('utf8');
 assert.match(task,/LAYERSCENE_VISUAL_CAPTURE_CODE/);
 assert.ok(task.includes(receipt.handoff.sha256));
 assert.ok(!JSON.stringify(receipt).includes(envelope.callback.token));
 assert.ok(!task.includes(envelope.callback.token));
 assert.equal(Date.parse(receipt.handoffConfirmation.receivedAt),submitted+110000);
 assert.equal(Date.parse(receipt.handoffConfirmation.expiresAt),submitted+480000);
 const request=await f.request();assert.equal(request.status,'queued');
 assert.equal(request.responseWait.handoffReceived.sessionId,receipt.sessionId);
 assert.equal(request.execution.startedAt,undefined);
 assert.equal(f.service.current(f.project.id).visualDrafts.attempts[0].dispatchedAt,undefined);
 assert.deepEqual((await f.status()).acknowledgement,receipt.handoffConfirmation);
 const duplicate=await f.claim();
 assert.equal(duplicate.claimGranted,false);
 assert.equal(duplicate.visualDelegation,undefined);
});

for(const [phase,suffix] of [['签收前','unacknowledged'],['签收后','acknowledged'],['已领取生图许可','dispatched']])test('视觉执行者退出回执只在原交接已签收且零许可时结束等待：'+phase,async t=>{
 const f=await directVisualFixture(t,'visual-worker-exited-'+suffix),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 const failure={operation:'execution-handoff-failed',attemptId:c.attemptId,requestDigest:c.requestDigest,
  coordinatorThreadId:currentThread,executorId:'controlled-worker',reason:'executor-exited'};
 if(phase!=='签收前')assert.equal((await f.acknowledge(grant)).httpStatus,200);
 if(phase==='已领取生图许可'){
  assert.equal((await f.progress(envelope,directVisualReserve)).application?.executionGranted,true);
  await f.progress(envelope,directVisualStart);
  assert.equal((await f.progress(envelope,{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).application?.dispatchGranted,true);
 }
 assert.equal((await f.progress(envelope,{...failure,requestDigest:'0'.repeat(64)})).httpStatus,409);
 const result=await f.progress(envelope,failure);
 if(phase!=='签收后'){
  assert.equal(result.httpStatus,409);
  assert.equal((await f.request()).status,phase==='签收前'?'queued':'running');
  return;
 }
 assert.equal(result.status,'failed',result.error);
 assert.match(result.error,/执行者.*退出.*生图尚未开始/);
 assert.equal((await f.progress(envelope,failure)).status,'failed');
 await f.close();const cold=await f.reopen();
 const status=(await cold.call(f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId)).original;
 assert.equal(status.state,'failed');assert.equal(status.blocking,false);assert.match(status.message,/生图尚未开始/);
 assert.notEqual((await f.progress(envelope,directVisualReserve,cold)).application?.executionGranted,true);
 const replay=await f.progress(envelope,{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters},cold);
 assert.notEqual(replay.application?.dispatchGranted,true);
 const project=await cold.call(f.base);
 assert.equal(project.visualDrafts.attempts[0].dispatchedAt,undefined);assert.equal(project.visualDrafts.candidates.length,0);assert.equal(f.wakes.length,1);
});

for(const outcome of ['bootstrap-only','business-active','worker-exited','capacity-queued','delivery-lost','late-after-dispatch','native-exit','no-native-capacity'])test('固定生图交接对抗：'+outcome,async t=>{
 const f=await directVisualFixture(t,'visual-delegation-'+outcome),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 await f.acknowledge(grant);
 const executorId='00000000-0000-0000-0000-000000000154',marker=`LAYERSCENE_VISUAL_EXECUTOR ${f.requestId} ${c.attemptId}`;
 const operations=[],output=[],memory=new Map();let task='';
 const tools={
  async multi_agent_v1__spawn_agent(input){
   operations.push('bootstrap');assert.equal(input.fork_context,false);assert.ok(!input.message.includes(f.requestId));
   return {agent_id:executorId};
  },
  async multi_agent_v1__send_input(input){
   operations.push('task');assert.equal(input.target,executorId);assert.equal(input.interrupt,false);
   task=input.message;assert.ok(task.startsWith(marker+'\n'));assert.match(task,/临时生图执行者.*本回合|本回合.*临时生图执行者/);
   const instructions=await readFile(grant.visualDelegation.native.taskFile.path,'utf8');
   assert.match(instructions,/LAYERSCENE_VISUAL_CAPTURE_CODE/);assert.ok(!task.includes(envelope.callback.token));
   if(outcome==='delivery-lost')throw Error('受控消息回执丢失');
   return {submission_id:'sent-once'};
  },
  async multi_agent_v1__wait_agent(input){assert.equal(input.timeout_ms,10000);operations.push('startup');
   return outcome==='business-active'?{status:{},timed_out:true}:{status:{[executorId]:{completed:'工程主聊天已创建。'}}};},
  async mcp__codex_app__read_thread(input){
   operations.push('inspect');assert.equal(input.threadId,executorId);assert.equal(input.turnLimit,1);
   if(outcome==='late-after-dispatch'){
    await f.progress(envelope,{...directVisualReserve,executorId});await f.progress(envelope,{...directVisualStart,executorId});
    const allowed=await f.progress(envelope,{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
    assert.equal(allowed.application?.dispatchGranted,true);
   }
   return {structuredContent:{thread:{id:executorId},turns:[{status:'completed',items:[
    {type:'userMessage',content:[{type:'text',text:outcome==='bootstrap-only'?'准备回合':task}]},
    ...(outcome==='capacity-queued'?[{type:'commandExecution'}]:[]),{type:'agentMessage',text:'工程主聊天已创建。'},
   ]}]}};
  },
  async exec_command({cmd}){
   operations.push('finish');
   const {stdout}=await promisify(execFile)(process.platform==='win32'?'powershell.exe':'/bin/sh',process.platform==='win32'?
    ['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],{windowsHide:true});return {exit_code:0,output:stdout};
  },
 };
 const execute=(code=grant.visualDelegation.code,available=tools)=>runInNewContext(`(async()=>{${code}\n})()`,{tools:available,
  load:key=>memory.get(key),store:(key,value)=>memory.set(key,value),text:value=>output.push(value)});
 if(outcome==='native-exit'||outcome==='no-native-capacity'){
  await execute(grant.visualDelegation.code,{});
  const fallback=output[0];assert.equal(fallback.status,'native-tools-required');assert.equal(fallback.marker,marker);
  if(outcome==='native-exit'){
   await tools.multi_agent_v1__spawn_agent({fork_context:false,message:fallback.bootstrap});
   await tools.multi_agent_v1__send_input({target:executorId,interrupt:false,message:marker+'\n'+fallback.workerMessage});
   await execute(fallback.verifyExitCode.replace('ACTUAL_EXECUTOR_ID',executorId));
   assert.equal(output.at(-1).status,'handoff-failed');assert.equal((await f.request()).status,'failed');
   assert.deepEqual(operations,['bootstrap','task','inspect','finish']);
  }else{
   await execute(fallback.queueUnavailableCode);
   assert.equal(output.at(-1).status,'execution-queued');
   const request=await f.request();assert.equal(request.execution.capacity,0);assert.match(request.execution.queueReason,/缺少可用的临时执行者/);
   const status=(await f.call(f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId)).original;
   assert.match(status.message,/缺少可用的临时执行者/);assert.deepEqual(operations,['finish']);
  }
  assert.equal((await f.call(f.base)).visualDrafts.attempts[0].dispatchedAt,undefined);
  return;
 }
 await execute();
 assert.deepEqual(operations,outcome==='delivery-lost'?['bootstrap','task']:['bootstrap','task','startup',
  ...(outcome==='business-active'?[]:['inspect']),...(['worker-exited','late-after-dispatch'].includes(outcome)?['finish']:[])]);
 assert.equal(output[0]?.status,({ 'delivery-lost':'handoff-outcome-unconfirmed','worker-exited':'handoff-failed','late-after-dispatch':'rejected' })[outcome]??'handoff-sent');
 const request=await f.request();
 assert.equal(request.status,outcome==='worker-exited'?'failed':outcome==='late-after-dispatch'?'running':'queued');
 await execute();assert.equal(output.at(-1).status,'handoff-already-attempted');assert.equal(operations.filter(item=>item==='task').length,1);
 assert.equal(f.wakes.length,1);
});

test('生图交接按原生协作路径核对独立子线程，只有业务回合提前退出才结束原任务',async t=>{
 const f=await directVisualFixture(t,'visual-native-child'),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 assert.equal((await f.acknowledge(grant)).httpStatus,200);
 const executorId='/root/visual-native-child',childThreadId='00000000-0000-0000-0000-000000000291',now=Date.now(),marker=`LAYERSCENE_VISUAL_EXECUTOR ${f.requestId} ${c.attemptId}`;
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));
 try{
  state.exec('ALTER TABLE threads ADD COLUMN source TEXT');
  state.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?,?)').run(childThreadId,null,'E:\\LayerScene',0,'受控子线程',null,
   JSON.stringify({subagent:{thread_spawn:{parent_thread_id:currentThread,agent_path:executorId,depth:1}}}));
 }finally{state.close();}
 const events=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));
 try{
 events.exec('CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,status TEXT,rollout_ordinal INTEGER)');
 const addItem=events.prepare('INSERT INTO thread_items VALUES (?,?,?,?,?,?,?)');
 const addTurn=events.prepare('INSERT INTO thread_turns VALUES (?,?,?,?)');
 addTurn.run(childThreadId,'prepare','completed',1);
 addItem.run(childThreadId,'prepare-message','prepare',now,'agentMessage','{}',1);
 const output=[],run=(code,tools)=>runInNewContext(`(async()=>{${code}\n})()`,{tools,text:value=>output.push(value)});
 const {verifyExitCode,followup}=grant.visualDelegation.native;
 const code=verifyExitCode.replace('ACTUAL_EXECUTOR_ID',executorId);
 const shell={async exec_command({cmd}){
  const {stdout}=await promisify(execFile)(process.platform==='win32'?'powershell.exe':'/bin/sh',process.platform==='win32'?
   ['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],{windowsHide:true});return {exit_code:0,output:stdout};
 }};
 await run(code,shell);assert.equal(output.at(-1).status,'rejected');
 addTurn.run(childThreadId,'actual','inProgress',2);
 const businessMessage=followup.message.replace('ACTUAL_EXECUTOR_ID',executorId);
 assert.ok(businessMessage.startsWith(marker+'\n'));
 assert.ok(businessMessage.includes('executorId='+executorId));
 addItem.run(childThreadId,'business-message','actual',now,'userMessage',JSON.stringify({content:[{type:'text',text:businessMessage}]}),2);
 await run(code,shell);assert.equal(output.at(-1).status,'rejected');
 events.exec("UPDATE thread_turns SET status='completed' WHERE turn_id='actual'");
 addItem.run(childThreadId,'unrelated-tool','actual',now,'commandExecution','{}',3);
 await run(code,shell);assert.equal(output.at(-1).status,'rejected');
 events.exec("DELETE FROM thread_items WHERE item_id='unrelated-tool'");
 await run(code,shell);assert.equal(output.at(-1).status,'handoff-failed');assert.equal((await f.request()).status,'failed');
 assert.equal((await f.call(f.base)).visualDrafts.attempts[0].dispatchedAt,undefined);
 }finally{events.close();}
});

for(const order of ['exit-first','claim-first'])test('生图交接退出和图片许可并发时只有一方生效：'+order,async t=>{
 const f=await directVisualFixture(t,'visual-exit-permit-'+order),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 await f.acknowledge(grant);await f.progress(envelope,directVisualReserve);await f.progress(envelope,directVisualStart);
 const exit={operation:'execution-handoff-failed',attemptId:c.attemptId,requestDigest:c.requestDigest,
  coordinatorThreadId:currentThread,executorId:directVisualReserve.executorId,reason:'executor-exited'};
 const claim={operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters};
 const [first,second]=await Promise.all((order==='exit-first'?[exit,claim]:[claim,exit]).map(event=>f.progress(envelope,event)));
 const latest=await f.request(),issued=[first,second].some(receipt=>receipt.application?.dispatchGranted===true);
 const attempt=(await f.call(f.base)).visualDrafts.attempts[0];
 assert.equal(!!attempt.dispatchedAt,issued);
 assert.equal(latest.status,issued?'running':'failed');
 assert.equal(f.wakes.length,1);
});

test('图片许可后的异常回写保留待核对额度，重开后仅接收迟到的原图',async t=>{
 const f=await directVisualFixture(t,'visual-image-tool-unknown'),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 await f.acknowledge(grant);await f.progress(envelope,directVisualReserve);await f.progress(envelope,directVisualStart);
 const uncertain={operation:'image-call-unconfirmed',attemptId:c.attemptId,requestDigest:c.requestDigest,executorId:directVisualReserve.executorId};
 const claim={operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters};
 assert.equal((await f.progress(envelope,uncertain)).httpStatus,409);
 assert.equal((await f.progress(envelope,claim)).application?.dispatchGranted,true);
 assert.equal((await f.progress(envelope,{...uncertain,executorId:'foreign-worker'})).httpStatus,409);
 const report=await f.progress(envelope,uncertain);
 assert.equal(report.status,'unknown');assert.equal(report.reasonCode,'image-return-unconfirmed');
 assert.equal(report.responseWait.status,'uncertain');
 await f.close();const cold=await f.reopen();
 const status=await cold.call(f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId);
 assert.match(status.original.message,/已取得生图许可.*未返回/);assert.equal(status.original.retryUnstarted,undefined);
 const originalTask=async()=>(await cold.call(f.base+'/task-recovery')).tasks.find(task=>task.requestId===f.requestId);
 const pending=await originalTask();
 assert.equal(pending.usedCalls,1,'原许可占用一次预算');
 assert.deepEqual(pending.budget,{maxCalls:1,usedCalls:0,reservedCalls:0,unknownCalls:1,remainingCalls:0});
 assert.notEqual((await f.progress(envelope,claim,cold)).application?.dispatchGranted,true);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image:png.toString('base64')});
 await writeFile(c.storage.rawResultPath,raw);
 const result={projectId:c.projectId,pageId:c.pageId,attemptId:c.attemptId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,
  rawResultPath:c.storage.rawResultPath,rawResultSha256:createHash('sha256').update(raw).digest('hex'),
  png:{pointer:'/image',encoding:'base64',sha256:createHash('sha256').update(png).digest('hex')}};
 const late=await cold.call(new URL(envelope.callback.url).pathname,{requestId:f.requestId,targetThreadId:currentThread,status:'completed',
  response:'同一次返回已补齐',source:{host:'local',interface:'controlled',responseId:'late-image'},result},{Authorization:'Bearer '+envelope.callback.token});
 assert.equal(late.status,'completed',late.error);assert.equal((await cold.call(f.base)).visualDrafts.candidates.length,1);
 const confirmed=await originalTask();
 assert.equal(confirmed.budget.usedCalls,1);
 assert.equal(confirmed.budget.unknownCalls,0);
 assert.equal(confirmed.budget.remainingCalls,0);
 assert.equal(f.wakes.length,1);
});

test('主聊天确认当前整体稿原信封后保留排队状态和原提交起八分钟上限',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'direct-visual-verified-ack'),granted=await f.claim();
 assert.equal(granted.claimGranted,true);
 const queued=await f.request(),submitted=Date.parse(queued.createdAt);
 assert.equal(queued.status,'queued');
 assert.equal(Date.parse(queued.responseWait.expiresAt),submitted+120000);
 assert.equal(new URL(granted.acknowledgement.url).pathname,new URL(f.notice.currentSessionClaim.url).pathname.replace(/\/claim$/,'/acknowledge'));
 t.mock.timers.setTime(submitted+110000);
 const mismatched=await f.acknowledge(granted,{sha256:'a'.repeat(64)});
 assert.equal(mismatched.httpStatus,409);
 assert.equal((await f.acknowledge(granted,{},'a'.repeat(64))).httpStatus,403);
 assert.equal((await f.acknowledge(granted,{},f.connected.sessionToken)).httpStatus,403);
 const [accepted,duplicate]=await Promise.all([f.acknowledge(granted),f.acknowledge(granted)]);
 assert.equal(accepted.httpStatus,200,accepted.error);
 assert.deepEqual(duplicate,accepted);
 assert.equal(Date.parse(accepted.expiresAt),submitted+480000);
 const persisted=await f.request();
 assert.equal(persisted.revision,queued.revision+1);
 assert.equal(persisted.status,'queued');
 assert.equal(persisted.execution.reservedAt,undefined);
 assert.equal(persisted.execution.startedAt,undefined);
 const project=await f.call(f.base);
 assert.equal(project.visualDrafts.attempts[0].dispatchedAt,undefined);
 assert.equal(project.visualDrafts.requests[0].responseWait.expiresAt,accepted.expiresAt);
 const task=(await f.call(f.base+'/task-recovery')).tasks.find(item=>item.requestId===f.requestId);
 assert.equal(task.state,'queued');
 assert.equal(task.reason,'主聊天已接收，等待实际开始。');
 assert.equal(task.budget.usedCalls,0);
 const checked=await f.status();
 assert.deepEqual(checked.acknowledgement,{receivedAt:accepted.receivedAt,expiresAt:accepted.expiresAt});
 assert.equal((await f.status(f,f.connected.sessionToken)).acknowledgement,undefined);
 assert.equal(JSON.stringify(persisted).includes(f.notice.currentSessionClaim.sessionToken),false);
 assert.equal(JSON.stringify(accepted).includes(f.notice.currentSessionClaim.sessionToken),false);
 t.mock.timers.setTime(submitted+200000);
 await f.close();
 const cold=await f.reopen(),restored=await f.request(cold);
 assert.deepEqual(restored.responseWait,persisted.responseWait);
 assert.equal(restored.status,'queued');
 const replay=await f.acknowledge(granted,{},undefined,cold);
 assert.equal(replay.httpStatus,200,replay.error);
 assert.deepEqual(replay,accepted);
 assert.equal((await f.request(cold)).revision,persisted.revision);
 assert.equal(f.wakes.length,1);
});

for(const action of ['重生','编辑','新检查'])test('接收超时且无图片许可的一键生图：'+action+'，原任务保持零调用',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const edit=action==='编辑',check=action==='新检查';
 let ready=true;
 const f=await directVisualFixture(t,'direct-visual-retry-after-confirmation-timeout',{canvasLayer:true,hostReady:()=>ready});
 const granted=await f.claim(),envelope=await f.readHandoff(granted),submitted=Date.parse((await f.request()).createdAt);
 const pageId=f.project.pages[0].id,body={confirmed:true,pageId,requestId:f.requestId},statusPath=f.base+'/visual-request-status?pageId='+pageId+'&requestId='+f.requestId;
 assert.equal((await f.call(f.base+'/visual-end-unstarted',body)).httpStatus,409);
 t.mock.timers.setTime(submitted+120001);
 assert.equal((await f.acknowledge(granted)).httpStatus,409);
 await f.close();const cold=await f.reopen();
 assert.equal((await f.request(cold)).status,'unknown');
 assert.equal((await cold.call(statusPath)).original.retryUnstarted,true);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:cold.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#visual-button');await page.click('#visual-view-progress');
 assert.equal(page.$('#visual-original-regenerate').hidden,false);
 assert.equal(page.$('#visual-original-check').hidden,true);
 assert.match(page.$('#visual-edit-requirements').textContent,/结束等待并修改需求/);
 if(edit){
  await page.click('#visual-edit-requirements');
  assert.equal(page.$('#visual-generate-one').disabled,false);
  assert.equal(f.wakes.length,1);
 }else{
  ready=!check;
  page.$('#visual-requirements').value='尚未保存的改动';
  await page.click('#visual-original-regenerate');
  await page.waitFor(()=>f.wakes.length===2,'原需求的新操作已通知主聊天');
 }
 const project=cold.service.current(f.project.id),attempts=project.visualDrafts.attempts;
 assert.equal(attempts.length,edit||check?1:2);
 assert.equal(attempts[0].status,'unknown');assert.equal(attempts[0].dispatchedAt,undefined);
 if(!edit&&!check){assert.notEqual(attempts[1].approvalId,attempts[0].approvalId);assert.equal(attempts[1].context.inputDigest,attempts[0].context.inputDigest);}
 if(check){
  const notice=f.wakes[1],id=notice.currentSessionClaim.requestId;
  assert.notEqual(id,f.requestId);
  assert.match(id,/^probe-/);
  const pending=(await cold.call(f.base+'/pending-drafts')).drafts.find(draft=>draft.stage==='preparing');
  assert.notEqual(pending.operation.input.requestId,f.requestId);
  assert.equal(notice.visualPreflight?.visualRequestId,pending.operation.input.requestId);
  assert.equal(pending.operation.input.context.inputDigest,attempts[0].context.inputDigest);
  assert.equal(notice.handoffAcknowledgement,undefined);
  assert.notEqual(notice.currentSessionClaim.sessionToken,f.notice.currentSessionClaim.sessionToken);
  const path=join(f.root,'controlled-visual-preflight-recovery.txt'),bytes='LAYERSCENE_REQUEST_JSON\n'+JSON.stringify(notice);
  await writeFile(path,bytes);
  const runner=fileURLToPath(new URL('../../src/bridge/wake-claim-runner.mjs',import.meta.url));
  const {stdout}=await promisify(execFile)(process.execPath,[runner,path,createHash('sha256').update(bytes).digest('hex'),notice.requestId,notice.targetThreadId]);
  const receipt=JSON.parse(stdout);assert.equal(receipt.claimGranted,true);assert.equal(receipt.requestId,id);
  assert.ok(receipt.instructions?.code);assert.equal(receipt.acknowledgement,undefined);
 }
 assert.equal((await cold.call(f.base+'/visual-end-unstarted',body)).httpStatus,200);
 assert.equal(f.wakes.length,edit?1:2);
 assert.equal((await f.progress(envelope,directVisualReserve,cold)).httpStatus,409);
});

for(const dispatched of [false,true])test('直接整体稿执行者失联后退出进行中：'+(dispatched?'已授予图片许可，迟到原图仍可入画布':'尚未授予图片许可，可以结束等待'),async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'visual-executor-stalled',{canvasLayer:true});
 const grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 assert.equal((await f.acknowledge(grant)).httpStatus,200);
 assert.equal((await f.progress(envelope,directVisualReserve)).application.executionGranted,true);
 assert.equal((await f.progress(envelope,directVisualStart)).application.status,'execution-started');
 const claim={operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters};
 if(dispatched)assert.equal((await f.progress(envelope,claim)).application.dispatchGranted,true);
 const waiting=await f.request();
 assert.equal(waiting.responseWait.phase,dispatched?'visual-return':'visual-dispatch');
 t.mock.timers.setTime(Date.parse(waiting.responseWait.expiresAt));
 const original=await f.request();
 assert.equal(original.status,'unknown');
 const statusPath=f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId;
 const state=(await f.call(statusPath)).original;
 assert.equal(state.state,'unknown');
 assert.equal(!!state.retryUnstarted,!dispatched);
 const close=await f.call(f.base+'/visual-end-unstarted',{confirmed:true,pageId:c.pageId,requestId:f.requestId});
 assert.equal(close.httpStatus,dispatched?409:200);
 if(!dispatched){
  assert.equal((await f.progress(envelope,claim)).httpStatus,409);
  assert.equal((await f.call(statusPath)).original.state,'closed');
  assert.equal(f.service.current(f.project.id).visualDrafts.attempts[0].dispatchedAt,undefined);
  const {hostImageCapacity}=await import('../../src/editor/host-image-capacity.js');
  assert.equal((await hostImageCapacity(f.service)).available,2,'已结束且未发出图片许可的任务释放执行位置');
  return;
 }
 t.mock.timers.setTime(Date.parse(waiting.responseWait.expiresAt)+86400001);
 f.service.checkMissingVisualExecutor=async id=>id===currentThread;
 const path=f.base+'/image-coordination/occupancy';
 const [slot]=(await f.call(path)).occupied;
 assert.ok(slot.releaseKey,slot.reason);
 const released=await f.call(path,{id:slot.id,projectId:slot.projectId,releaseKey:slot.releaseKey,reason:'核对原生记录缺失',confirmed:true});
 assert.equal(released.released,true,released.error);
 const lateStart=await f.progress(envelope,{operation:'image-started',attemptId:c.attemptId,evidence:'迟到的同一图片调用开始记录'});
 assert.equal(lateStart.status,'unknown');
 assert.equal((await f.progress(envelope,claim)).application.dispatchGranted,false);
 await f.close();const cold=await f.reopen();
 assert.equal((await f.request(cold)).status,'unknown');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),sha256=createHash('sha256').update(png).digest('hex');
 const raw=JSON.stringify({image:png.toString('base64')});await writeFile(c.storage.rawResultPath,raw);
 const complete={requestId:f.requestId,targetThreadId:currentThread,status:'completed',response:'同一次迟到原图',source:{host:'local',interface:'controlled',responseId:'late-original'},result:{projectId:c.projectId,pageId:c.pageId,attemptId:c.attemptId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,rawResultPath:c.storage.rawResultPath,rawResultSha256:createHash('sha256').update(raw).digest('hex'),png:{pointer:'/image',encoding:'base64',sha256}}};
 const send=()=>cold.call(new URL(envelope.callback.url).pathname,complete,{Authorization:'Bearer '+envelope.callback.token});
 for(const result of await Promise.all([send(),send()]))assert.equal(result.httpStatus,200,result.error);
 const p=(await cold.call(f.base));
 assert.equal(p.visualDrafts.attempts.filter(a=>a.dispatchedAt).length,1);
 assert.equal(p.visualDrafts.candidates.length,1);assert.equal(p.pages[0].instances.length,1);
 const [candidate]=p.visualDrafts.candidates;
 assert.equal(candidate.requestId,f.requestId);assert.equal(candidate.pageId,c.pageId);
 const task=(await cold.call(f.base+'/task-recovery')).tasks.find(t=>t.requestId===f.requestId);
 assert.equal(task.budget.usedCalls,1);assert.equal(task.budget.remainingCalls,0);
 const audit=await cold.call(path);
 assert.equal(audit.available,2);assert.equal(audit.releases.length,1);assert.match(audit.releases[0].lateReturn,/终态/);
 assert.equal(f.wakes.length,1);
});

for(const outcome of ['late','pass','failed','replaced','deleted-layer','append'])test('已归档视觉稿从独立审核交接继续：'+({late:'审核失联可接收原图迟到审核',pass:'补审通过自动入画布',failed:'补审不通过保留具体原因和原图',replaced:'更换原图并删除参考后保留旧稿和审核','deleted-layer':'删除换入的图层后仍保留旧稿和审核',append:'追加独立图层不干扰原稿入画布'}[outcome]),async t=>{
 t.mock.timers.enable({apis:['Date']});
 const replaced=['replaced','deleted-layer'].includes(outcome);
 const nearFit=outcome==='pass';
 const f=await directVisualFixture(t,'visual-review-stalled',{canvasLayer:true,audit:true,sourceSeed:replaced?'references':outcome==='append'?'import':undefined,
  ...(nearFit?{targetSize:{width:1280,height:720}}:{})});
 const grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 assert.ok(c.canvasReview);
 assert.equal((await f.acknowledge(grant)).httpStatus,200);
 await f.progress(envelope,directVisualReserve);await f.progress(envelope,directVisualStart);
 assert.equal((await f.progress(envelope,{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).application.dispatchGranted,true);
 const png=nearFit?(await import('../../test-support/alpha-continuation-fixture.js')).solidPng(1672,941):await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const sha256=createHash('sha256').update(png).digest('hex');
 const raw=JSON.stringify({image:png.toString('base64'),extra:'完整工具返回保留字段'});await writeFile(c.storage.rawResultPath,raw);
 const result={projectId:c.projectId,pageId:c.pageId,attemptId:c.attemptId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,rawResultPath:c.storage.rawResultPath,rawResultSha256:createHash('sha256').update(raw).digest('hex'),png:{pointer:'/image',encoding:'base64',sha256}};
 const send=(editor,payload)=>editor.call(new URL(envelope.callback.url).pathname,{requestId:f.requestId,targetThreadId:currentThread,status:'completed',response:'同一原图已保存',source:{host:'local',interface:'controlled',responseId:'archived-result'},result:payload},{Authorization:'Bearer '+envelope.callback.token});
 const archive={...result,operation:'archive-visual-return'};
 const saved=await send(f,archive);
 assert.equal(saved.application.status,'awaiting-canvas-review');
 const task=saved.application.reviewTask;
 assert.equal(task.kind,'archived-visual-review');
 assert.equal(task.imageCalls,0);
 assert.match(task.message,/本回合.*独立视觉审核/);
 assert.match(task.message,/当前审核任务.*已归档/);
 if(nearFit){
  const scope=JSON.parse(task.message.split('\n').at(-1));
  assert.deepEqual(scope.canvasDisplay,{target:{width:1280,height:720},original:{width:1672,height:941},mode:'cover'});
  assert.match(task.message,/按画布适配后的显示效果核对/);
 }
 assert.ok(task.message.includes(c.storage.candidatePngPath.replaceAll('\\','\\\\')));
 assert.ok(task.message.includes(sha256));
 assert.ok(task.message.includes(c.inputDigest));
 assert.doesNotMatch(JSON.stringify(task),/callback|Bearer|工程主聊天已创建/);
 assert.equal(JSON.stringify(task).includes(envelope.callback.token),false);
 const before=await f.call(f.base);
 const originalCount=outcome==='append'?1:0;
 assert.equal(before.visualDrafts.candidates.length,1);assert.equal(before.pages[0].instances.length,originalCount);
 assert.deepEqual(await readFile(c.storage.candidatePngPath),png);assert.equal(await readFile(c.storage.rawResultPath,'utf8'),raw);
 const waiting=await f.request();assert.equal(waiting.responseWait.phase,'visual-review');
 const {controlledCanvasReview}=await import('../../test-support/visual-review.js');
 if(outcome!=='late'){
  assert.equal((await send(f,result)).application.status,'review-unconfirmed');
  await f.close();const cold=await f.reopen();
  const review=controlledCanvasReview(c,sha256),submission={operation:'review-archived-visual',projectId:c.projectId,pageId:c.pageId,
   attemptId:c.attemptId,requestDigest:c.requestDigest,candidateId:saved.application.candidateId,canvasReview:review};
  const blockingCheck=c.canvasReview.checks.find(check=>check.blocking!==false);
  if(outcome==='failed')review.items[blockingCheck.id]={status:'failed',evidence:'主按钮仍采用结构参考中的高亮外框',revisionInstruction:'用风格参考的窄边重绘主按钮'};
  assert.equal((await f.progress(envelope,{...submission,canvasReview:{...review,candidateSha256:'0'.repeat(64)}},cold)).httpStatus,409);
  assert.equal((await f.progress(envelope,{...submission,canvasReview:{...review,reviewerId:directVisualExecutor.executorId}},cold)).httpStatus,409);
  assert.equal((await cold.call(f.base)).pages[0].instances.length,originalCount);
  const replacement=replaced&&await cold.call(f.base+'/references',{pageId:c.pageId,name:'新原图.png',role:'structure',canvasAction:'replace',png:png.toString('base64')});
  if(replacement){
   const removed=await cold.call(f.base+'/reference-presence',{referenceId:replacement.referenceId,deleted:true,revision:replacement.project.revision,operationId:'remove-replacement-reference'});
   assert.equal(removed.httpStatus,200,removed.error);
   assert.equal(removed.pages[0].instances[0].id,replacement.instanceId);
  }
  if(outcome==='deleted-layer'){
   const removed=await cold.call(f.base+'/layers',{pageId:c.pageId,ids:[replacement.instanceId],action:'delete'});
   assert.equal(removed.httpStatus,200,removed.error);assert.equal(removed.pages[0].instances.length,0);
   assert.equal((await cold.call(f.base+'/save',{})).httpStatus,200);
   assert.equal((await cold.call(f.base+'/open',{})).pages[0].instances.length,0);
  }
  if(outcome==='append')assert.equal((await cold.call(f.base+'/references',{pageId:c.pageId,name:'独立图层.png',role:'structure',canvasAction:'append',png:png.toString('base64')})).httpStatus,200);
  const applied=await f.progress(envelope,submission,cold);
  assert.equal(applied.application.status,replaced?'conflict':{pass:'applied',failed:'review-failed',append:'applied'}[outcome]);
  assert.deepEqual((await f.progress(envelope,submission,cold)).application,applied.application);
  const after=await cold.call(f.base);
  assert.equal(after.visualDrafts.candidates.length,1);
  assert.equal(after.pages[0].instances.length,{pass:1,failed:0,replaced:1,'deleted-layer':0,append:3}[outcome]);
  if(replacement){
   if(outcome==='replaced')assert.equal(after.pages[0].instances[0].id,replacement.instanceId);
   assert.equal(after.visualDrafts.candidates[0].canvasReview.status,'pass');
   assert.equal(after.visualDrafts.candidates[0].canvasPlacement,undefined);
   const status=(await cold.call(f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId)).original;
   assert.match(status.message,/已变化.*保留为候选/);
  }
  if(outcome==='failed')assert.equal(after.visualDrafts.candidates[0].canvasReview.items.find(item=>item.id===blockingCheck.id).evidence,review.items[blockingCheck.id].evidence);
  if(nearFit){
   const [layer]=after.pages[0].instances;
   assert.deepEqual([layer.x,layer.y,layer.width,layer.height,layer.imageFit],[0,0,1280,720,'cover']);
  }
  assert.equal(after.visualDrafts.attempts.filter(attempt=>attempt.dispatchedAt).length,1);
  assert.deepEqual(await readFile(c.storage.candidatePngPath),png);
  assert.equal(await readFile(c.storage.rawResultPath,'utf8'),raw);
  assert.equal(f.wakes.length,1);
  return;
 }
 t.mock.timers.setTime(Date.parse(waiting.responseWait.expiresAt)-100);
 assert.equal((await send(f,archive)).application.status,'awaiting-canvas-review');
 assert.equal((await f.request()).responseWait.expiresAt,waiting.responseWait.expiresAt);
 t.mock.timers.setTime(Date.parse(waiting.responseWait.expiresAt)+1);
 await f.close();const cold=await f.reopen();
 const latest=(await cold.call(f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId)).original;
 assert.equal(latest.state,'awaiting_review');assert.equal(latest.blocking,false);assert.match(latest.message,/原图已保存.*审核.*回传/);
 assert.equal((await cold.call(f.base+'/visual-request-status?pageId='+c.pageId)).original.state,'awaiting_review');
 const taskState=(await cold.call(f.base+'/task-recovery')).tasks.find(task=>task.requestId===f.requestId);
 assert.equal(taskState.state,'awaiting_review');assert.match(taskState.result,/等待独立审核回传/);
 assert.equal((await send(cold,archive)).status,'unknown','重复归档不能重启已到期的审核等待');
 assert.equal((await send(cold,{...result,png:{...result.png,sha256:'0'.repeat(64)},canvasReview:controlledCanvasReview(c,sha256)})).httpStatus,409);
 assert.equal((await cold.call(f.base)).pages[0].instances.length,0);
 const audited=await send(cold,{...result,canvasReview:controlledCanvasReview(c,sha256)});
 assert.equal(audited.application.status,'applied');
 assert.equal((await cold.call(f.base+'/visual-request-status?pageId='+c.pageId+'&requestId='+f.requestId)).original.state,'completed');
 const after=await cold.call(f.base);
 assert.equal(after.visualDrafts.candidates.length,1);assert.equal(after.pages[0].instances.length,1);
 assert.equal(after.visualDrafts.attempts.filter(attempt=>attempt.dispatchedAt).length,1);
 assert.equal(f.wakes.length,1);
});

for(const received of [false,true])test('直接整体稿首次等待到绝对时限后拒绝新开始：'+(received?'已接收':'未接收'),async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'direct-visual-exact-cutoff',{canvasLayer:received}),granted=await f.claim(),envelope=await f.readHandoff(granted);
 const submitted=Date.parse((await f.request()).createdAt),deadline=submitted+(received?480000:120000);
 t.mock.timers.setTime(submitted+90000);
 if(received){
  assert.equal((await f.acknowledge(granted)).httpStatus,200);
  t.mock.timers.setTime(deadline-1);
  assert.equal((await f.progress(envelope,directVisualReserve)).application?.executionGranted,true);
 }
 t.mock.timers.setTime(deadline);
 if(!received)assert.equal((await f.acknowledge(granted)).httpStatus,409);
 const late=await f.progress(envelope,received?directVisualStart:directVisualReserve);
 assert.equal(late.httpStatus,409,late.error);
 assert.match(late.error,/时限/);
 await f.close();
 const cold=await f.reopen(),original=await f.request(cold);
 assert.equal(original.status,'unknown');
 assert.equal((await cold.call(f.base+'/visual-end-unstarted',{confirmed:true,pageId:f.project.pages[0].id,requestId:f.requestId})).httpStatus,200);
 assert.equal(original.reasonCode,'response-timeout');
 assert.match(original.error,received?/主聊天已接收原冻结信封，等待实际开始超时/:/等待聊天初始响应超时/);
 assert.equal(Date.parse(original.responseWait.expiresAt),deadline);
 assert.equal(original.responseWait.status,'expired');
 assert.equal(!!original.responseWait.handoffReceived,received);
 assert.equal(original.execution.startedAt,undefined);
 const delayedWait=await f.progress(envelope,{operation:'execution-wait',coordinatorThreadId:currentThread,capacity:0,evidence:'迟到的零名额'},cold);
 assert.equal(delayedWait.status,'unknown');
 const delayedQueued=await cold.call(new URL(envelope.callback.url).pathname,{requestId:f.requestId,targetThreadId:currentThread,status:'queued'},{Authorization:'Bearer '+envelope.callback.token});
 assert.equal(delayedQueued.status,'unknown');
 assert.deepEqual(delayedQueued.responseWait,original.responseWait);
 assert.equal((await f.progress(envelope,directVisualReserve,cold)).httpStatus,409);
 const {attempts}=((await cold.call(f.base)).visualDrafts);
 assert.equal(attempts[0].dispatchedAt,undefined);
 assert.equal(f.wakes.length,1);
});

for(const failQueuedSave of [false,true])test('未领取的直接整体稿冷重开到原时限后拒绝迟到唤醒：'+(failQueuedSave?'排队快照写入失败':'排队快照已存'),async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'direct-visual-unclaimed-cutoff',{failQueuedSave}),submitted=Date.parse((await f.request()).createdAt);
 const saved=await routedRequestStore(f.service,'visual').snapshotRequest(f.requestId);
 assert.equal(saved.status,failQueuedSave?'submitting':'queued');
 const envelope=await f.readHandoff({handoff:{path:join(f.sessionDirectory,'delivery',f.requestId+'.envelope.json')}});
 await f.close();
 t.mock.timers.setTime(submitted+120000);
 const cold=await f.reopen(),{url,sessionToken,...selector}=f.notice.currentSessionClaim;
 const headers={'Content-Type':'application/json',Authorization:'Bearer '+sessionToken};
 const statusUrl=new URL(new URL(f.notice.currentSessionStatus.url).pathname+new URL(f.notice.currentSessionStatus.url).search,cold.origin);
 const status=await fetch(statusUrl,{headers});
 assert.equal(status.status,200);
 assert.deepEqual(await status.json(),{sessionId:f.connected.operation.session.sessionId,requestId:f.requestId,claimable:false,claimed:false,status:'unknown'});
 const claim=await fetch(new URL(new URL(url).pathname,cold.origin),{method:'POST',headers,body:JSON.stringify(selector)});
 assert.equal(claim.status,200);
 const selected=await claim.json();
 assert.equal(selected.claimGranted,false);
 assert.equal(selected.handoff,undefined);
 assert.equal((await f.progress(envelope,directVisualReserve,cold)).httpStatus,409);
 assert.equal(f.wakes.length,1);
});

for(const fromDialogue of [false,true])test('直接整体稿排队快照写入失败后，在原两分钟内冷重开仍可确认同一冻结信封：'+(fromDialogue?'工程对话原继续':'直接领取'),async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'direct-visual-recover-submitting',{failQueuedSave:true,fromDialogue});
 const original=await routedRequestStore(f.service,'visual').snapshotRequest(f.requestId),submitted=Date.parse(original.createdAt);
 assert.equal(original.status,'submitting');
 await f.close();
 t.mock.timers.setTime(submitted+110000);
 const cold=await f.reopen();
 if(fromDialogue){
  assert.equal((await f.status(cold)).claimable,false);
  assert.equal((await f.claim(cold)).claimGranted,false);
  const resumed=await cold.call(f.base+'/continue-task',{stage:'visual',requestId:f.requestId});
  assert.equal(resumed.httpStatus,200,resumed.error);
  assert.equal(resumed.continuation?.status,'waiting_original');
  assert.equal(resumed.dispatchGranted,false);
 }
 assert.equal((await f.status(cold)).claimable,true);
 const granted=await f.claim(cold);
 assert.equal(granted.claimGranted,true);
 const accepted=await f.acknowledge(granted,{},undefined,cold);
 assert.equal(accepted.httpStatus,200,accepted.error);
 assert.equal(Date.parse(accepted.expiresAt),submitted+480000);
 const recovered=await f.request(cold);
 assert.equal(recovered.status,'queued');
 assert.equal(recovered.revision,original.revision+1);
 assert.equal(recovered.execution.reservedAt,undefined);
 assert.equal(recovered.execution.startedAt,undefined);
 assert.equal(f.wakes.length,1);
});

test('接收回执依据原信封字节摘要，拒绝解码成相同文本的改写',async t=>{
 const f=await directVisualFixture(t,'direct-visual-byte-proof',{text:'制作签到视觉稿 �'}),granted=await f.claim(),original=await f.request();
 const bytes=await readFile(granted.handoff.path),replacement=Buffer.from('�'),offset=bytes.indexOf(replacement);
 assert.ok(offset>=0);
 const altered=Buffer.concat([bytes.subarray(0,offset),Buffer.from([0xff]),bytes.subarray(offset+replacement.length)]);
 assert.equal(altered.toString('utf8'),bytes.toString('utf8'));
 await writeFile(granted.handoff.path,altered);
 assert.equal((await f.acknowledge(granted)).httpStatus,409);
 assert.deepEqual((await f.request()).responseWait,original.responseWait);
 await writeFile(granted.handoff.path,bytes);
 assert.equal((await f.acknowledge(granted)).httpStatus,200);
});

test('工程对话的直接整体稿暂停时拒绝接收，停止与回执同时完成仍不授予执行',async t=>{
 const f=await directVisualFixture(t,'direct-visual-controlled-ack',{fromDialogue:true});
 const control=(action,suffix='')=>f.call(f.base+'/task-control',{stage:'visual',requestId:f.requestId,action,operationId:'direct-visual-'+action+suffix});
 const readTask=async editor=>(await editor.call(f.base+'/task-recovery')).tasks.find(item=>item.requestId===f.requestId);
 assert.equal((await control('pause','-before-claim')).httpStatus,200);
 assert.equal((await f.status()).claimable,false);
 assert.equal((await f.claim()).claimGranted,false);
 assert.equal((await control('resume','-before-claim')).httpStatus,200);
 const granted=await f.claim(),envelope=await f.readHandoff(granted);
 const initial=await f.request();
 assert.equal((await control('pause')).httpStatus,200);
 assert.equal((await f.acknowledge(granted)).httpStatus,409);
 assert.deepEqual((await f.request()).responseWait,initial.responseWait);
 assert.equal((await readTask(f)).state,'paused');
 assert.equal((await control('resume')).httpStatus,200);
 const [receipt,stop]=await Promise.all([f.acknowledge(granted),control('stop')]);
 assert.ok([200,409].includes(receipt.httpStatus),receipt.error);
 assert.equal(stop.httpStatus,200,stop.error);
 const stopped=await readTask(f);
 assert.equal(stopped.state,'stopped');
 assert.equal(stopped.budget.usedCalls,0);
 assert.equal(stopped.budget.reservedCalls,0);
 assert.equal(stopped.startedAt,null);
 assert.equal((await f.acknowledge(granted)).httpStatus,409);
 assert.equal((await f.progress(envelope,directVisualReserve)).httpStatus,409);
 const persisted=(await f.request()).responseWait;
 assert.equal(persisted.expiresAt,receipt.expiresAt??initial.responseWait.expiresAt);
 await f.close();
 const cold=await f.reopen(),restored=await readTask(cold);
 assert.equal(restored.control.state,'stopped');
 assert.equal(restored.budget.usedCalls,0);
 assert.deepEqual((await f.request(cold)).responseWait,persisted);
 assert.equal(f.wakes.length,1);
});

for(const reserved of [false,true])test('工程对话中收到直接整体稿后冷重开，按原执行预约继续：'+(reserved?'已有预约待核对':'未预约可明确继续'),async t=>{
 const f=await directVisualFixture(t,'dialogue-visual-restart-ack',{fromDialogue:true}),granted=await f.claim(),envelope=await f.readHandoff(granted);
 const receipt=await f.acknowledge(granted);
 assert.equal(receipt.httpStatus,200,receipt.error);
 if(reserved)assert.equal((await f.progress(envelope,directVisualReserve)).application?.executionGranted,true);
 const control=(editor,action)=>editor.call(f.base+'/task-control',{stage:'visual',requestId:f.requestId,action,operationId:'direct-visual-restart-'+action});
 assert.equal((await control(f,'pause')).httpStatus,200);
 await f.close();
 const cold=await f.reopen(),original=await f.request(cold);
 assert.equal(original.responseWait.expiresAt,receipt.expiresAt);
 assert.equal(!!original.execution.reservedAt,reserved);
 assert.equal(original.execution.startedAt,undefined);
 assert.equal((await f.acknowledge(granted,{},undefined,cold)).httpStatus,409);
 const resumed=await control(cold,'resume');
 assert.equal(resumed.httpStatus,reserved?409:200,resumed.error);
 if(!reserved)assert.equal((await f.progress(envelope,directVisualReserve,cold)).application?.executionGranted,true);
 const started=await f.progress(envelope,directVisualStart,cold);
 assert.equal(started.httpStatus,reserved?409:200,started.error);
 const wait=(await f.request(cold)).responseWait;
 if(reserved)assert.equal(wait.expiresAt,receipt.expiresAt);
 else{
  assert.equal(wait.phase,'visual-dispatch');assert.deepEqual(wait.handoffReceived,original.responseWait.handoffReceived);
  assert.equal(Date.parse(wait.expiresAt)-Date.parse(started.execution.startedAt),120000);
 }
 assert.equal(f.wakes.length,1);
});

test('接收回执权威记录保存失败保留原时限，工程镜像可补存同一次确认',async t=>{
 const f=await directVisualFixture(t,'direct-visual-ack-save-recovery'),granted=await f.claim(),original=await f.request();
 f.service.requestFileIO={async rename(){throw Object.assign(new Error('受控权威记录故障'),{code:'EIO'});}};
 assert.equal((await f.acknowledge(granted)).httpStatus,503);
 assert.deepEqual((await f.request()).responseWait,original.responseWait);
 delete f.service.requestFileIO;
 const writeProject=f.service.writeProject;
 f.service.writeProject=async()=>{throw new Error('受控工程镜像故障');};
 try{assert.equal((await f.acknowledge(granted)).httpStatus,500);}
 finally{f.service.writeProject=writeProject;}
 const received=await f.request();
 assert.equal(received.status,'queued');
 assert.equal(received.revision,original.revision+1);
 assert.equal(Date.parse(received.responseWait.expiresAt),Date.parse(original.createdAt)+480000);
 await f.close();
 const cold=await f.reopen();
 assert.deepEqual((await cold.call(f.base)).visualDrafts.requests[0].responseWait,original.responseWait);
 assert.equal((await f.acknowledge(granted,{},undefined,cold)).httpStatus,200);
 assert.deepEqual((await cold.call(f.base)).visualDrafts.requests[0].responseWait,received.responseWait);
 assert.equal((await f.request(cold)).revision,received.revision);
 assert.equal(f.wakes.length,1);
});

test('主聊天委派的固定脚本使用真实本机回执，依次登记开始并只授予一次生图许可',async t=>{
 const f=await directVisualFixture(t,'direct-fixed-visual-receipts'),grant=await f.claim(),envelope=await f.readHandoff(grant),c=envelope.context;
 assert.equal((await f.acknowledge(grant)).httpStatus,200);
 assert.match(grant.executionInstructions.join('\n'),/visual-authorization-runner\.mjs/);
 assert.equal(grant.executionInstructions.join('\n').includes(envelope.callback.token),false);
 const runner=fileURLToPath(new URL('../../src/bridge/visual-authorization-runner.mjs',import.meta.url));
 const metadata=Buffer.from(JSON.stringify({executorId:directVisualExecutor.executorId,capacity:1,evidence:'受控原委派和执行者'})).toString('hex');
 const run=async sha256=>JSON.parse((await promisify(execFile)(process.execPath,
  [runner,grant.handoff.path,sha256,f.requestId,currentThread,metadata],{windowsHide:true})).stdout);
 const wrong=await run('0'.repeat(64));assert.equal(wrong.dispatchGranted,false);
 assert.equal((await f.request()).execution.reservedAt,undefined);
 const first=await run(grant.handoff.sha256);
 assert.deepEqual(first,{status:'dispatch-authorized',dispatchGranted:true,requestId:f.requestId,attemptId:c.attemptId});
 assert.equal((await f.request()).application?.dispatchGranted,false,'只读查询没有图片许可');
 const second=await run(grant.handoff.sha256);
 assert.equal(second.dispatchGranted,false);
 assert.equal(second.step,'execution-claim');
 const persisted=(await f.call(f.base)).visualDrafts;
 assert.deepEqual(persisted.attempts.map(attempt=>[attempt.id,!!attempt.dispatchedAt]),[[c.attemptId,true]]);
 assert.equal(persisted.candidates.length,0);
});

test('对话整体稿按原合同取得唯一图片许可，冷重开显示已认证的实际执行区间',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const f=await directVisualFixture(t,'direct-visual-execution-contract',{fromDialogue:true}),{claim,inputDigest,requestId}=f;
 const getTask=async(editor=f)=>(await editor.call(f.base+'/task-recovery')).tasks.find(task=>task.requestId===requestId);
 const granted=await claim();
 assert.equal(granted.claimGranted,true);
 const bytes=await readFile(granted.handoff.path);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),granted.handoff.sha256);
 const envelope=JSON.parse(bytes.toString('utf8').slice('LAYERSCENE_REQUEST_JSON\n'.length));
 const {context,callback}=envelope;
 assert.equal(envelope.targetThreadId,currentThread);
 assert.equal(envelope.executionContract.protocol,'planning-execution-v1');
 assert.equal(context.inputDigest,inputDigest);
 const instructions=granted.executionInstructions?.join('\n')??'';
 const [coordination,execution]=instructions.split('\n以下由同一次委派的实际执行者处理。');
 assert.ok(execution,'领取回执明确区分原主聊天协调与实际执行者的职责');
 assert.match(coordination,/原界面设计聊天先核对本次直接领取回执[\s\S]*handoff\.sha256[\s\S]*立即委派[\s\S]*collaboration\.spawn_agent[\s\S]*operation:"execution-wait"/);
 const delegation=coordination.split('\n').filter(line=>line.includes('collaboration.spawn_agent'));
 assert.equal(delegation.length,1);
 assert.match(delegation[0],/仅传本次完整冻结信封、本次直接领取回执随附的原执行说明、当前治理规则及必要文档路径/);
 assert.doesNotMatch(coordination,/context\.artifactManifest|operation:"(?:execution-claim|execution-start|claim-dispatch)"/);
 assert.match(execution,/context\.artifactManifest[\s\S]*GET 连接检查[\s\S]*operation:"execution-claim"/);
 assert.match(instructions,/planning-execution-v1/);
 assert.match(instructions,/collaboration\.spawn_agent/);
 assert.match(instructions,/context\.artifactManifest.*原字节 SHA-256/);
 assert.match(instructions,/原生宿主的 hostId.*envelope\.conversation\.hostId/);
 assert.match(instructions,/GET 连接检查[\s\S]*operation:"execution-claim"[\s\S]*operation:"execution-start"[\s\S]*operation:"claim-dispatch"/);
 assert.match(instructions,/interface:"current-session direct handoff \+ authenticated HTTP callback"/);
 assert.match(execution,/LAYERSCENE_VISUAL_CAPTURE_CODE/);
 assert.ok(!execution.includes(context.parameters.prompt),'领取说明只传捕获代码和参数摘要，完整提示词留在冻结数据');
 assert.equal(instructions.includes(callback.token),false);
 const duplicate=await claim();
 assert.equal(duplicate.claimGranted,false);
 assert.equal(duplicate.executionInstructions,undefined);
 const progress=result=>f.call(callback.url,{requestId,targetThreadId:currentThread,status:'running',result},{Authorization:'Bearer '+callback.token});
 const submitted=Date.parse((await f.request()).createdAt);
 const acknowledged=await f.acknowledge(granted);
 assert.equal(acknowledged.httpStatus,200,acknowledged.error);
 t.mock.timers.setTime(submitted+479999);
 const start=directVisualStart,reserve=directVisualReserve;
 const dispatch={operation:'claim-dispatch',attemptId:context.attemptId,inputDigest,parameters:context.parameters};
 assert.equal((await progress(dispatch)).httpStatus,409);
 assert.equal((await progress(start)).httpStatus,409);
 const reserved=await progress(reserve);
 assert.equal(reserved.httpStatus,200,reserved.error);
 assert.equal(reserved.application?.executionGranted,true);
 assert.equal(reserved.status,'queued');
 assert.equal((await getTask()).startedAt,null);
 assert.equal((await progress(dispatch)).httpStatus,409);
 const started=await progress(start);
 assert.equal(started.httpStatus,200,started.error);
 assert.equal(started.application?.status,'execution-started');
 assert.equal(started.status,'running');
 assert.equal(started.responseWait.evidence,'authenticated-execution-start');
 t.mock.timers.setTime(submitted+480001);
 assert.equal((await progress(reserve)).application?.executionGranted,false);
 const dispatched=await progress(dispatch);
 assert.equal(dispatched.httpStatus,200,dispatched.error);
 assert.equal(dispatched.application?.dispatchGranted,true);
 assert.equal((await progress(dispatch)).application?.dispatchGranted,false);
 const permitted=await getTask();
 assert.equal(permitted.state,'reserved');
 assert.deepEqual(permitted.budget,{maxCalls:1,usedCalls:0,reservedCalls:1,unknownCalls:0,remainingCalls:0});
 const startedAt=new Date(submitted+479999).toISOString();
 assert.equal(started.execution.startedAt,startedAt);
 assert.equal(permitted.startedAt,startedAt);
 assert.equal(permitted.endedAt,null);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const raw=Buffer.from(JSON.stringify({png:png.toString('base64')}));
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const captureRunner=fileURLToPath(new URL('../../src/bridge/visual-return-runner.mjs',import.meta.url));
 const capture=async(...args)=>JSON.parse((await promisify(execFile)(process.execPath,[captureRunner,...args],{windowsHide:true})).stdout);
 const {stagingPath,parameters}=await capture('prepare',context.storage.directory,context.storage.parametersSha256);
 assert.deepEqual(parameters,context.parameters);
 await writeFile(stagingPath,raw,{flag:'wx'});
 const archived=await capture('save',context.storage.directory,stagingPath);
 assert.equal(archived.rawResultPath,context.storage.rawResultPath);
 assert.equal(archived.pngPath,context.storage.candidatePngPath);
 assert.deepEqual(await readFile(archived.pngPath),png);
 const source={host:envelope.conversation.hostId,interface:'current-session direct handoff + authenticated HTTP callback',responseId:'controlled-direct-visual-return'};
 const complete=source=>f.call(callback.url,{requestId,targetThreadId:currentThread,status:'completed',response:'受控夹具原图回流',source,
  result:{projectId:context.projectId,pageId:context.pageId,inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,
   rawResultPath:archived.rawResultPath,rawResultSha256:archived.rawResultSha256,png:archived.png}},{Authorization:'Bearer '+callback.token});
 assert.equal((await complete({...source,host:'wrong-host'})).httpStatus,409);
 const finished=await complete(source);
 assert.equal(finished.httpStatus,200,finished.error);
 assert.equal(finished.application?.status,'applied');
 const endedAt=new Date(submitted+480001).toISOString();
 assert.equal(finished.execution.endedAt,endedAt);
 assert.deepEqual(await readFile(granted.handoff.path),bytes);
 await f.close();
 const reopened=await f.reopen(),saved=(await reopened.call(f.base)).visualDrafts;
 const candidate=saved.candidates.find(candidate=>candidate.requestId===requestId);
 assert.equal(candidate?.status,'pending-user-review');
 assert.deepEqual(candidate.source,source);
 assert.equal(candidate.sha256,sha(png));
 assert.equal(candidate.rawResultSha256,sha(raw));
 assert.deepEqual(await readFile(candidate.path),png);
 assert.deepEqual(await readFile(candidate.rawResultPath),raw);
 assert.equal(saved.attempts.find(attempt=>attempt.requestId===requestId).startedAt,undefined);
 const task=await getTask(reopened);
 assert.equal(task.startedAt,startedAt);
 assert.equal(task.endedAt,endedAt);
 assert.equal(task.state,'awaiting_review');
 assert.deepEqual(task.budget,{maxCalls:1,usedCalls:1,reservedCalls:0,unknownCalls:0,remainingCalls:0});

 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:reopened.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 const row=page.$('#project-dialogue-production-result-'+requestId).parentElement;
 const interval=`开始 ${startedAt} · 结束 ${endedAt}`;
 assert.ok(row.querySelectorAll('p').some(line=>line.textContent===interval));
 await page.click('#project-dialogue-back');
 await page.click('#task-recovery-button');
 const detail=page.$('#task-recovery-open-'+requestId).parentElement.querySelector('details');
 detail.open=true;
 assert.ok(detail.querySelectorAll('p').some(line=>line.textContent===interval));
 await page.click('#task-recovery-back');
 assert.equal(page.$('#workflow-panel').hidden,true);
});

test('整体视觉稿交付结果未知时，迟到唤醒不返回执行说明或调用许可',async t=>{
 const f=await directVisualFixture(t,'direct-visual-unknown'),{notice,requestId}=f;
 const file=join(f.sessionDirectory,'delivery',requestId+'.envelope.json'),bytes=await readFile(file);
 const {callback,context}=JSON.parse(bytes.toString('utf8').slice('LAYERSCENE_REQUEST_JSON\n'.length));
 const status=async()=>{
  const response=await fetch(notice.currentSessionStatus.url,{headers:{Authorization:'Bearer '+notice.currentSessionClaim.sessionToken}});
  assert.equal(response.status,200);
  return response.json();
 };
 assert.equal((await status()).claimable,true);
 const unknown=await f.call(callback.url,{requestId,targetThreadId:currentThread,status:'unknown',error:'受控原窗口返回未知'}, {Authorization:'Bearer '+callback.token});
 assert.equal(unknown.httpStatus,200,unknown.error);
 assert.equal(unknown.status,'unknown');
 const unavailable=await status();
 assert.equal(unavailable.status,'unknown');
 assert.equal(unavailable.claimable,false);
 assert.equal(unavailable.claimed,false);
 const denied=await f.claim();
 assert.equal(denied.claimGranted,false);
 assert.equal(denied.handoff,undefined);
 assert.equal(denied.executionInstructions,undefined);
 const saved=(await f.call(f.base)).visualDrafts;
 assert.equal(saved.requests.find(request=>request.requestId===requestId).status,'unknown');
 assert.equal(saved.attempts.find(attempt=>attempt.id===context.attemptId).dispatchedAt,undefined);
 assert.deepEqual(await readFile(file),bytes);
});

test('诊断verified后的已排队通知仅查询最小只读状态，未claimed也不再授予执行权',async t=>{
 const f=await terminalWakeFixture(t),path=`/api/projects/${f.project.id}/conversations/diagnostics`,diagnosis=await f.call(path,{confirmed:true,role:'editing',operationId:'verified-before-notice'}),requestId=diagnosis.operation.operationId,notice=await f.waitNotice(requestId),envelope=await f.readEnvelope(requestId);
 const completed=await f.call(envelope.callback.url,{operationId:requestId,digest:envelope.diagnostic.digest},{Authorization:'Bearer '+envelope.callback.token});assert.equal(completed.operation.state,'verified');
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory),status=await f.getStatus(notice);
 assert.equal(status.httpStatus,200);assert.equal(status.status,'verified');assert.equal(status.claimable,false);assert.equal(status.claimed,false);
 assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
 const requests=['GET'];if(status.claimable===true){requests.push('POST');await f.postClaim(notice);}assert.deepEqual(requests,['GET']);
 const denied=await f.postClaim(notice);assert.equal(denied.claimGranted,false);assert.equal(denied.handoff,undefined);assert.equal(denied.instructions,undefined);
 for(const secret of ['handoff','callback','token','owner','code','原始'])assert.equal(JSON.stringify(status).includes(secret),false);
});

for(const terminal of ['completed','failed','unknown'])test('业务'+terminal+'后的已排队通知仅GET且不能首次领取，原结果保持',async t=>{
 const f=await terminalWakeFixture(t);await f.service.addText(f.project.id,{content:'原文案'});const p=f.service.current(f.project.id),instance=p.pages[0].instances[0],binding=await f.call('/api/codex/binding'),requestId='terminal-business-'+terminal;
 const sent=await f.call('/api/codex/requests',{requestId,text:'生成文案候选',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}},{'X-LayerScene-Session':binding.sessionToken});assert.equal(sent.httpStatus,202,JSON.stringify(sent));
 const notice=await f.waitNotice(requestId),envelope=await f.readEnvelope(requestId),active=await f.getStatus(notice);assert.equal(active.claimable,true);
 const event={requestId,targetThreadId:currentThread,status:terminal,...(terminal!=='completed'?{error:'受控原业务待核对或失败'}:{response:'原候选结果',source:{host:'local',interface:'controlled',responseId:requestId},result:{projectId:p.id,pageId:envelope.context.pageId,instanceId:envelope.context.instanceId,inputRevision:envelope.context.inputRevision,targetVersion:envelope.context.targetVersion,commands:[{type:'updateText',changes:{content:'候选文案'}}]}})};
 assert.equal((await f.call(envelope.callback.url,event,{Authorization:'Bearer '+envelope.callback.token})).httpStatus,200);
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory),status=await f.getStatus(notice),requests=['GET'];if(status.claimable===true){requests.push('POST');await f.postClaim(notice);}
 assert.equal(status.status,terminal);assert.equal(status.claimable,false);assert.deepEqual(requests,['GET']);assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
 const denied=await f.postClaim(notice);assert.equal(denied.claimGranted,false);assert.equal(denied.handoff,undefined);
 const original=await f.call('/api/codex/requests/'+requestId,undefined,{'X-LayerScene-Session':binding.sessionToken});assert.equal(original.status,terminal);
});

test('状态GET后原诊断终结的竞态在claim临界区拒绝，GET与并发准备不推进诊断',async t=>{
 const f=await terminalWakeFixture(t),path=`/api/projects/${f.project.id}/conversations/diagnostics`,diagnosis=await f.call(path,{confirmed:true,role:'editing',operationId:'between-get-and-claim'}),requestId=diagnosis.operation.operationId,notice=await f.waitNotice(requestId);
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory);
 const states=await Promise.all(Array.from({length:4},()=>f.getStatus(notice)));assert.equal(states.every(s=>s.claimable===true),true);assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
 const concurrent=await Promise.all([f.getStatus(notice),f.call(path,{confirmed:true,role:'editing',operationId:'concurrent-preparation'})]);assert.equal(concurrent[0].httpStatus,200);assert.equal(concurrent[1].httpStatus,200);
 await f.call(path+'/'+requestId+'/cancel',{confirmed:true});const claim=await f.postClaim(notice);assert.equal(claim.claimGranted,false);assert.equal(claim.handoff,undefined);assert.equal((await f.getStatus(notice)).claimed,false);
});

test('活跃原请求状态只读，首次唯一领取后新通知查询claimed并立即停止',async t=>{
 const f=await terminalWakeFixture(t),diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'claimed-status-original'}),notice=await f.waitNotice(diagnosis.operation.operationId),active=await f.getStatus(notice);assert.equal(active.claimable,true);
 const claims=await Promise.all([f.postClaim(notice),f.postClaim(notice)]);assert.equal(claims.filter(c=>c.claimGranted===true).length,1);
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory),status=await f.getStatus(notice);assert.equal(status.claimed,true);assert.equal(status.status,'claimed');assert.equal(status.claimable,false);assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
});

test('原请求状态GET要求显式职责选择器',async t=>{
 const f=await terminalWakeFixture(t),diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'required-status-role'}),notice=await f.waitNotice(diagnosis.operation.operationId),url=new URL(notice.currentSessionStatus.url);
 url.searchParams.delete('role');
 const response=await fetch(url,{headers:{Authorization:'Bearer '+notice.currentSessionClaim.sessionToken}});
 assert.equal(response.status,400,'新GET缺少role必须拒绝，不沿原操作默认职责查询');
});

test('原请求状态GET仅接受三个非空且唯一的选择器，旧POST保持默认职责兼容',async t=>{
 const f=await terminalWakeFixture(t),diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'required-status-selectors'}),notice=await f.waitNotice(diagnosis.operation.operationId),url=new URL(notice.currentSessionStatus.url),headers={Authorization:'Bearer '+notice.currentSessionClaim.sessionToken};
 const active=await f.getStatus(notice);assert.equal(active.httpStatus,200);assert.equal(active.claimable,true);assert.equal(active.claimed,false);
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory);
 for(const key of ['operationId','role','requestId'])for(const value of [undefined,'','   ']){
  const target=new URL(url);if(value===undefined)target.searchParams.delete(key);else target.searchParams.set(key,value);
  const response=await fetch(target,{headers});assert.equal(response.status,400,`${key} 缺失或空白必须拒绝`);
 }
 for(const key of ['operationId','role','requestId','extra','sessionToken']){
  const target=new URL(url);target.searchParams.append(key,key==='sessionToken'?notice.currentSessionClaim.sessionToken:'unexpected');
  const response=await fetch(target,{headers});assert.equal(response.status,400,`${key} 重复或额外字段必须拒绝`);
 }
 assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
 const {url:claimUrl,sessionToken,role,...input}=notice.currentSessionClaim;
 const response=await fetch(claimUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionToken},body:JSON.stringify(input)}),claim=await response.json();
 assert.equal(response.status,200);assert.equal(claim.claimGranted,true,'旧POST省略role继续使用原操作职责');
 assert.equal((await f.getStatus(notice)).claimed,true);
});

test('受限原请求状态拒绝错身份和越权查询，过期只读不续租且不授权',async t=>{
 let clock=Date.now();const f=await terminalWakeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000}}),path=`/api/projects/${f.project.id}/conversations/diagnostics`,diagnosis=await f.call(path,{confirmed:true,role:'editing',operationId:'restricted-status'}),notice=await f.waitNotice(diagnosis.operation.operationId),url=new URL(notice.currentSessionStatus.url),token=notice.currentSessionClaim.sessionToken;
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory);
 const cases=[{token:'f'.repeat(64)},{project:'00000000-0000-0000-0000-000000000099'},{key:'operationId',value:'wrong-operation'},{key:'requestId',value:'wrong-request'},{key:'role',value:'planning'},{key:'sessionToken',value:token},{token:null}];
 for(const c of cases){const target=new URL(url);if(c.project)target.pathname=target.pathname.replace(f.project.id,c.project);if(c.key)target.searchParams.set(c.key,c.value);const r=await fetch(target,{headers:c.token===null?{}:{Authorization:'Bearer '+(c.token??token)}});assert.ok([400,403,404,409].includes(r.status));}
 assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
 clock+=60001;const expired=await f.getStatus(notice);assert.equal(expired.status,'expired');assert.equal(expired.claimable,false);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);assert.equal((await f.postClaim(notice)).httpStatus,409);
});

test('宿主可用性核对期间原诊断终结，发送前再次核对并抑制通知',async t=>{
 let release,entered;const blocked=new Promise(r=>{release=r;}),checking=new Promise(r=>{entered=r;}),f=await terminalWakeFixture(t,{codex:{verifyAvailability:async()=>{entered();await blocked;return {status:'available'};}}});
 t.after(()=>release());
 const path=`/api/projects/${f.project.id}/conversations/diagnostics`,diagnosis=await f.call(path,{confirmed:true,role:'editing',operationId:'terminal-before-host-send'});await checking;
 await f.call(path+'/'+diagnosis.operation.operationId+'/cancel',{confirmed:true});release();
 for(let n=0;n<100;n++){const state=await f.call(f.base+'?operationId=current-open');if(state.delivery.deliveries[0].wake?.status==='suppressed')break;await new Promise(r=>setTimeout(r,5));}
 assert.equal(f.wakes.length,0,'发送前已终结原请求不得提交宿主通知');
 assert.equal((await f.call(f.base+'?operationId=current-open')).delivery.deliveries[0].claimed,false);
});

test('持久业务已终态而缓存仍排队时安全拒绝，状态GET不恢复或覆盖原记录',async t=>{
 const f=await terminalWakeFixture(t);await f.service.addText(f.project.id,{content:'原文案'});const p=f.service.current(f.project.id),instance=p.pages[0].instances[0],binding=await f.call('/api/codex/binding'),requestId='persisted-terminal-cache-queued';
 await f.call('/api/codex/requests',{requestId,text:'文案候选',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}},{'X-LayerScene-Session':binding.sessionToken});
 const notice=await f.waitNotice(requestId),file=join(f.root,'.routed-requests','editing',createHash('sha256').update(requestId).digest('hex')+'.json'),saved=JSON.parse(await readFile(file,'utf8'));saved.record.status='completed';saved.record.response='原持久完成结果';await writeFile(file,JSON.stringify(saved));
 const before=await fileSnapshot(f.root),status=await f.getStatus(notice);assert.equal(status.status,'completed');assert.equal(status.claimable,false);assert.deepEqual(await fileSnapshot(f.root),before);
 assert.equal((await f.postClaim(notice)).claimGranted,false);assert.equal((JSON.parse(await readFile(file,'utf8'))).record.response,'原持久完成结果');
});

for(const namespace of ['editing','component'])test('冷读'+namespace+'原请求终态不打开工程或恢复桥，不改写原文件',async t=>{
 const f=await terminalWakeFixture(t),delivery=createCurrentSessionDelivery({directory:join(f.sessionDirectory,'delivery')}),store=routedRequestStore(f.service,namespace),requestId='cold-terminal-'+namespace,envelopes=[];
 const producer=createBridge({threadId:currentThread,apiPrefix:namespace==='editing'?'/api/codex':'/api/component-codex',resolveTarget:()=>({targetThreadId:currentThread,conversation:{hostId:'local',codexProjectId:'native-project',targetThreadId:currentThread,workspaceId:f.project.id,role:'editing',bindingGeneration:f.connected.operation.binding.id}}),prepareRequest:input=>({context:{...input.context,kind:namespace==='component'?'component-generation':'editing'}}),transport:{async submit(envelope){envelopes.push(envelope);return delivery.submit(envelope);}},...store});
 await startTestServer(()=>producer);t.after(()=>producer.close());
 await producer.submit({requestId,text:'限定原请求',context:{projectId:f.project.id}});
 for(let n=0;n<100&&producer.snapshotRequest(requestId)?.status!=='queued';n++)await new Promise(r=>setTimeout(r,5));assert.equal(producer.snapshotRequest(requestId).status,'queued');
 const envelope=envelopes[0],response=await fetch(envelope.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+envelope.callback.token},body:JSON.stringify({requestId,targetThreadId:currentThread,status:'failed',error:'原执行已真实结束'})});assert.equal(response.status,200);
 await producer.inspectRequest(requestId);
 const coldService=new ProjectService(f.root);let opens=0;coldService.open=async()=>{opens++;throw new Error('只读状态不得打开工程');};
 const cold=await startTestServer(()=>createEditorServer({root:f.root,service:coldService,bindingOptions:{privateDirectory:join(f.root,'.private')},currentSessionOptions:{directory:f.sessionDirectory},codex:{routing:true,transport:{async submit(){throw new Error('冷状态不得投递');}}}}));t.after(async()=>{cold.server.closeAllConnections();await new Promise(r=>cold.server.close(r));});
 const before=await fileSnapshot(f.root),privateBefore=await fileSnapshot(f.sessionDirectory),query=new URLSearchParams({operationId:'current-open',role:'editing',requestId}),r=await fetch(cold.origin+f.base+'/request-status?'+query,{headers:{Authorization:'Bearer '+f.connected.sessionToken}}),status=await r.json();
 assert.equal(r.status,200);assert.equal(status.status,'failed');assert.equal(status.claimable,false);assert.equal(opens,0);assert.equal(coldService.projects.size,0);assert.deepEqual(await fileSnapshot(f.root),before);assert.deepEqual(await fileSnapshot(f.sessionDirectory),privateBefore);
});

test('活跃原请求的明确制作接续按原delivery唯一领取，原请求结束后接续也关闭',async t=>{
 const f=await terminalWakeFixture(t),delivery=createCurrentSessionDelivery({directory:join(f.sessionDirectory,'delivery')}),requestId='pending-production-original',envelopes=[],store=routedRequestStore(f.service,'component');
 const producer=createBridge({threadId:currentThread,apiPrefix:'/api/component-codex',resolveTarget:()=>({targetThreadId:currentThread,conversation:{hostId:'local',codexProjectId:'native-project',targetThreadId:currentThread,workspaceId:f.project.id,role:'editing',bindingGeneration:f.connected.operation.binding.id}}),prepareRequest:input=>({context:input.context}),transport:{async submit(e){envelopes.push(e);return delivery.submit(e);}},...store});await startTestServer(()=>producer);t.after(()=>producer.close());
 await producer.submit({requestId,text:'原限定任务',context:{id:'production-task',projectId:f.project.id,kind:'component-generation'}});for(let n=0;n<100&&producer.snapshotRequest(requestId)?.status!=='queued';n++)await new Promise(r=>setTimeout(r,5));
 const record=await producer.inspectRequest(requestId),continuation=await producer.continueCoordination(requestId,{record:{...record,coordinationContext:{requestId,taskId:'production-task',projectId:f.project.id,canContinue:true,remainingCalls:1}},mode:'production',evidence:'服务端已核对同一原任务的剩余许可'}),deliveryId=continuation.coordination.id;
 const query=new URLSearchParams({operationId:'current-open',role:'editing',requestId:deliveryId}),url=f.origin+f.base+'/request-status?'+query,read=async()=>{const r=await fetch(url,{headers:{Authorization:'Bearer '+f.connected.sessionToken}});assert.equal(r.status,200);return r.json();};
 assert.equal((await read()).claimable,true,'原活跃请求的服务端明确接续不应因delivery ID不同而被阻断');
 const original=envelopes[0];await fetch(original.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+original.callback.token},body:JSON.stringify({requestId,targetThreadId:currentThread,status:'failed',error:'原任务已结束'})});
 assert.equal((await read()).claimable,false);assert.equal((await read()).status,'failed');
});

for(const originalStatus of ['unknown','failed'])test('原'+originalStatus+'请求的已授权零图片协调恢复可领取自身delivery，原业务与伪造接续保持关闭',async t=>{
 const f=await terminalWakeFixture(t),delivery=createCurrentSessionDelivery({directory:join(f.sessionDirectory,'delivery')}),requestId='readonly-resume-'+originalStatus,envelopes=[],store=routedRequestStore(f.service,'component');
 const producer=createBridge({threadId:currentThread,apiPrefix:'/api/component-codex',resolveTarget:()=>({targetThreadId:currentThread,conversation:{hostId:'local',codexProjectId:'native-project',targetThreadId:currentThread,workspaceId:f.project.id,role:'editing',bindingGeneration:f.connected.operation.binding.id}}),prepareRequest:input=>({context:input.context}),transport:{async submit(e){envelopes.push(e);return delivery.submit(e);}},...store});await startTestServer(()=>producer);t.after(()=>producer.close());
 await producer.submit({requestId,text:'原限定任务',context:{id:'readonly-task',projectId:f.project.id,kind:'component-generation'}});for(let n=0;n<100&&producer.snapshotRequest(requestId)?.status!=='queued';n++)await new Promise(r=>setTimeout(r,5));
 const original=envelopes[0];await fetch(original.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+original.callback.token},body:JSON.stringify({requestId,targetThreadId:currentThread,status:originalStatus,error:'原状态保留'})});
 const record=await producer.inspectRequest(requestId),checkpoint='a'.repeat(64),resumed=await producer.continueCoordination(requestId,{record:{...record,coordinationContext:{requestId,taskId:'readonly-task',projectId:f.project.id,checkpoint,nextAction:'inspect'}},evidence:'仅核对原执行者或保全同一次原返回'}),deliveryId=resumed.coordination.id,resumeEnvelope=envelopes[1];
 const read=async id=>{const query=new URLSearchParams({operationId:'current-open',role:'editing',requestId:id}),r=await fetch(f.origin+f.base+'/request-status?'+query,{headers:{Authorization:'Bearer '+f.connected.sessionToken}});assert.equal(r.status,200);return r.json();};
 assert.equal((await read(requestId)).claimable,false);assert.equal((await read(deliveryId)).claimable,true,'零图片协调恢复具有自己的持久授权，不恢复原业务执行权');
 const before=await fileSnapshot(f.root),claim=await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:f.connected.sessionToken,requestId:deliveryId});assert.equal(claim.claimGranted,true);assert.deepEqual(await fileSnapshot(f.root),before);
 const frozen=JSON.parse((await readFile(claim.handoff.path,'utf8')).slice('LAYERSCENE_REQUEST_JSON\n'.length));assert.equal(frozen.context.kind,'component-generation-resume');assert.equal(frozen.context.originalRequestId,requestId);assert.equal(producer.snapshotRequest(requestId).status,originalStatus);
 for(const [suffix,kind] of [['wrong-delivery','component-generation-resume'],['wrong-kind','component-generation']]){const forged={...resumeEnvelope,requestId:requestId+'-'+suffix,context:{...resumeEnvelope.context,kind}};await delivery.submit(forged);assert.equal((await read(forged.requestId)).claimable,false);}
 const second=await producer.continueCoordination(requestId,{record:{...record,coordinationContext:{requestId,taskId:'readonly-task',projectId:f.project.id,checkpoint:'b'.repeat(64),nextAction:'inspect'}},evidence:'另一原只读检查点'}),source=await store.snapshotRequest(requestId);source.coordinationContext.checkpoint='c'.repeat(64);await store.saveRequest(source);
 assert.equal((await read(second.coordination.id)).claimable,false,'权威检查点与冻结只读投递不一致不得领取');
});

test('当前主聊天缺失职责沿同一真实核验复用，并发准备只建立一个职责绑定',async t=>{
 const f=await nativeFixture(t),prepared=await begin(f);await f.open(prepared.operation);const editing=await complete(f);const before=f.service.conversationState(f.project.id);
 const results=await Promise.all([f.call(f.base+'/reuse',{confirmed:true,role:'planning'}),f.call(f.base+'/reuse',{confirmed:true,role:'planning'})]);assert.equal(results.every(r=>r.httpStatus===200),true,JSON.stringify(results));assert.equal(results[0].operation.binding.id,results[1].operation.binding.id);assert.equal(results[0].operation.binding.threadId,currentThread);assert.notEqual(results[0].operation.binding.id,editing.operation.binding.id);
 const state=f.service.conversationState(f.project.id);assert.equal(state.editing.current.id,before.editing.current.id);assert.equal(state.planning.current.currentSession.role,'planning');assert.equal(state.planning.associations.length,1);assert.equal(f.queue.length,0);
 const diagnostic=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'planning',operationId:'reused-planning-diagnostic'});assert.equal(diagnostic.operation.state,'waiting');const claimant=results.find(r=>r.sessionToken);assert.ok(claimant);const claim=await f.call(f.base+'/claim',{operationId:claimant.operation.operationId,role:'planning',sessionToken:claimant.sessionToken,requestId:diagnostic.operation.operationId});assert.equal(claim.claimGranted,true);assert.equal((await f.call(`/api/projects/${f.project.id}/manual-binding`)).bindingStatus,'verified');
});

test('更换项目后接入同一候选主聊天可复用组件制作职责并保留连接单历史',async t=>{
 const f=await nativeFixture(t,{unboundProject:true,bindingOptions:{openClient:async()=>({status:'opened'}),verifyIdentity:async({challenge})=>({...challenge,host:'local',projectId:'native-project',projectName:'宿主项目',threadId:currentThread,threadTitle:'候选主聊天'})}});
 await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'original-project',name:'原项目'});
 await f.service.bindConversation(f.project.id,{actor:'user',role:'planning',operationId:'original-planning',evidence:'原工程绑定',binding:{host:'local',projectId:'original-project',threadId:'original-main',title:'原主聊天'}});
 const path=`/api/projects/${f.project.id}/manual-binding`;
 const started=await f.call(path+'/begin',{confirmed:true,kind:'project-change'});assert.equal(started.httpStatus,200,JSON.stringify(started));
 const order=JSON.parse(await readFile(join(f.root,'.private','.connection-orders',started.operation.id+'.json'),'utf8'));
 const response=await fetch(f.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:f.project.id,operationId:order.id,digest:order.digest,proof:'受控候选身份'})});assert.equal(response.status,200,await response.text());
 const preview=await f.call(path+'/preview'),changed=await f.call(path+'/confirm',{confirmed:true,orderId:order.id,confirmationDigest:preview.change.confirmationDigest});assert.equal(changed.httpStatus,200,JSON.stringify(changed));
 const manual=changed.project.conversationBindings.planning.current,projectHistory=changed.project.conversationBindings.projectHistory;
 const connected=await connectRole(f,'planning','candidate-main');assert.equal(connected.httpStatus,200,JSON.stringify(connected));assert.equal(connected.operation.state,'ready');
 const before=await f.call(`/api/projects/${f.project.id}/conversations`);
 assert.deepEqual(before.planning.history.at(-1),manual);assert.equal(manual.currentSession,undefined);
 const reused=await f.call(`/api/projects/${f.project.id}/conversations/ensure`,{confirmed:true,role:'editing',pageId:f.project.pages[0].id});assert.equal(reused.httpStatus,200,JSON.stringify(reused));assert.equal(reused.state,'bound');
 const state=await f.call(`/api/projects/${f.project.id}/conversations`);assert.equal(state.editing.current.threadId,currentThread);assert.equal(state.editing.current.projectId,'native-project');assert.equal(state.editing.current.currentSession.role,'editing');assert.notEqual(state.editing.current.id,state.planning.current.id);assert.deepEqual(state.planning,before.planning);assert.deepEqual(state.projectHistory,projectHistory);
 const saved=await f.call(`/api/projects/${f.project.id}`),cold=new ProjectService(f.service.root),reopened=await cold.open(f.project.id);assert.deepEqual(reopened.conversationBindings,saved.conversationBindings);assert.equal(f.queue.length,0);
});


test('会话续期经全新原生挑战保持原绑定与已排队请求，不重复要求业务确认或派发',async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000}}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f),bindingId=connected.operation.binding.id;
 const diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'renewal-pending-original'});clock+=60001;
 const renewal=await f.call(f.base+'/renew-begin',{confirmed:true,operationId:'current-open'});assert.equal(renewal.httpStatus,200,JSON.stringify(renewal));assert.notEqual(renewal.operation.challenge.digest,prepared.operation.challenge.digest);
 const invalid=await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread});assert.equal(invalid.httpStatus,403);
 await f.open(renewal.operation);const renewed=await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread});assert.equal(renewed.httpStatus,200,JSON.stringify(renewed));assert.equal(renewed.operation.binding.id,bindingId);assert.equal(renewed.operation.expired,false);assert.equal(renewed.delivery.deliveries[0].requestId,diagnosis.operation.operationId);
 const claim=await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId});assert.equal(claim.claimGranted,true);assert.equal((await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId})).claimGranted,false);assert.equal(f.service.conversationState(f.project.id).editing.history.length,1);assert.equal(f.queue.length,0);
});

test('公开业务预检独立阻止过期主聊天，原操作续期后恢复且保留资料和可用性事实',async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:verifiedBusinessHost}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f),path=`/api/projects/${f.project.id}/conversations/preflight`,input={role:'editing',pageId:f.project.pages[0].id};
 assert.equal((await f.call(path,input)).ready,true);
 clock+=60001;
 const blocked=await f.call(path,input);assert.equal(blocked.ready,false);assert.equal(blocked.availability.status,'available');assert.equal(blocked.checks.find(c=>c.capability==='fileAccess').status,'verified');assert.equal(blocked.checks.find(c=>c.id==='current-session').ready,false);assert.match(blocked.message,/过期/);assert.equal(blocked.conversationWait.reason,'current-session-required');assert.equal(blocked.currentSession.verified,false);assert.equal(blocked.currentSession.operationId,'current-open');assert.equal(blocked.currentSession.sessionToken,undefined);
 const renewal=await f.call(f.base+'/renew-begin',{confirmed:true,operationId:blocked.currentSession.operationId});assert.equal((await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread})).httpStatus,403);
 assert.equal((await f.call(path,input)).ready,false);
 await f.open(renewal.operation);assert.equal((await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread})).httpStatus,200);
 const ready=await f.call(path,input);assert.equal(ready.ready,true);assert.equal(ready.binding.id,connected.operation.binding.id);assert.equal(ready.currentSession.operationId,'current-open');assert.equal(ready.checks.find(c=>c.id==='current-session').ready,true);assert.equal(f.queue.length,0);
});

test('组件制作预检直接续期原主聊天，核验后保留原步骤和输入',async t=>{
 let clock=Date.now();const opened=[];
 const f=await nativeFixture(t,{unboundProject:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:verifiedBusinessHost,
  clientOptions:{openLink:async url=>{opened.push(url);return {status:'accepted'};}}});
 await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 await f.service.addText(f.project.id,{content:'原始文字'});
 const original=await connectRole(f,'planning','planning-primary');
 clock+=60001;
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());if(!$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('.instance');await page.click('#generation-button');
 const input=$('#codex-instruction');input.value='保留这次文字修改要求';
 await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 assert.ok($('#workflow-preflight-renew'));assert.equal($('#conversation-workbench').hidden,true);
 await page.click('#workflow-preflight-renew');
 const instructions=JSON.parse($('#workflow-preflight-renew-instructions').textContent.split('\n').slice(1).join('\n'));
 assert.equal(instructions.tool,'open_in_codex');
 await page.click('#workflow-preflight-open-chat');
 assert.match($('#workflow-preflight-recovery-status').textContent,/已请求 Codex 打开原主聊天/);
 await page.click('#workflow-preflight-open-chat');
 assert.deepEqual(opened,['codex://threads/'+currentThread]);
 await page.click('#workflow-preflight-renew-complete');
 assert.match($('#workflow-preflight-recovery-status').textContent,/新原生文件核验/);
 await f.open({operationId:'planning-primary',challenge:{artifact:instructions.arguments.target}});
 await page.click('#workflow-preflight-renew-complete');
 assert.match($('#workflow-preflight').querySelector('p').textContent,/预检已通过/);
 assert.equal($('#conversation-workbench').hidden,true);
 assert.equal($('#component-generation').hidden,false);
 assert.equal(input.value,'保留这次文字修改要求');
 const state=f.service.conversationState(f.project.id);
 assert.equal(state.planning.current.id,original.operation.binding.id);assert.equal(state.editing.current.threadId,currentThread);
 assert.equal(f.service.current(f.project.id).pages[0].instances[0].content,'原始文字');
 assert.equal(f.queue.length,0);
});

test('编辑职责从界面沿规划原接入续期，原生核验失败可修正成功并返回原输入',async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{unboundProject:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:verifiedBusinessHost});await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});await f.service.addText(f.project.id,{content:'原始文字'});
 const planning=await connectRole(f,'planning','planning-primary'),editing=await f.call(f.base+'/reuse',{confirmed:true,role:'editing'});assert.equal(editing.operation.operationId,'planning-primary');const before=f.service.conversationState(f.project.id);clock+=60001;
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('.instance');page.$('#codex-instruction').value='保留这次文字修改要求';await page.click('#conversation-button');await page.click('#conversation-editing-preflight');assert.match(page.$('#conversation-status').textContent,/连接时效.*过期/);
 assert.ok(page.$('#conversation-editing-renew'),'当前职责可进入原操作续期');await page.click('#conversation-editing-renew');const instructions=JSON.parse(page.$('#conversation-editing-renew-instructions').textContent);assert.equal(instructions.tool,'open_in_codex');assert.equal(instructions.arguments.threadId,undefined);
 await page.click('#conversation-editing-renew-complete');assert.match(page.$('#conversation-status').textContent,/新原生文件核验/);assert.equal((await f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing'})).ready,false);
 await f.open({operationId:'planning-primary',challenge:{artifact:instructions.arguments.target}});await page.click('#conversation-editing-renew-complete');assert.match(page.$('#conversation-status').textContent,/续期已保存/);assert.equal((await f.call(`/api/projects/${f.project.id}/conversations/preflight`,{role:'editing'})).ready,true);
 const after=f.service.conversationState(f.project.id);assert.equal(after.editing.current.id,before.editing.current.id);assert.equal(after.planning.current.id,planning.operation.binding.id);await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'保留这次文字修改要求');assert.equal(f.service.current(f.project.id).pages[0].instances[0].content,'原始文字');assert.equal(f.queue.length,0);
});

test('错误领取凭据的公开失败提示可定位原请求且不消费唯一许可',async t=>{
 const f=await nativeFixture(t),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f),diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'claim-error-detail'});
 const rejected=await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:'f'.repeat(64),requestId:diagnosis.operation.operationId});assert.equal(rejected.httpStatus,403);assert.match(rejected.error,/领取凭据无效/);assert.equal((await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId})).claimGranted,true);
});


test('宿主连接边界核对忙闲与断连，原生归属存在不能代替在线状态',async t=>{
 const {createServer}=await import('node:net'),{randomUUID}=await import('node:crypto'),pipe=process.platform==='win32'?'\\\\.\\pipe\\layerscene-02-'+randomUUID():join(process.cwd(),'.scratch','desktop-'+randomUUID()+'.sock');
 const peer=createServer(socket=>{let bytes=Buffer.alloc(0);socket.on('data',part=>{bytes=Buffer.concat([bytes,part]);if(bytes.length<4||bytes.length<4+bytes.readUInt32LE(0))return;const request=JSON.parse(bytes.subarray(4,4+bytes.readUInt32LE(0))),body=Buffer.from(JSON.stringify({jsonrpc:'2.0',id:request.id,result:{tools:[{name:'list_threads'},{name:'send_message_to_thread'}]}})),header=Buffer.alloc(4);header.writeUInt32LE(body.length);socket.end(Buffer.concat([header,body]));});});await new Promise((resolve,reject)=>{peer.once('error',reject);peer.listen(pipe,resolve);});t.after(()=>new Promise(r=>peer.close(r)));
 const f=await nativeFixture(t,{nativeOptions:{desktopPipe:pipe,requireDesktopConnection:true}}),db=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));db.exec('CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER)');db.prepare('INSERT INTO thread_turns VALUES(?,?,?,?,?,?)').run('00000000-0000-0000-0000-000000000151','native-busy',1,'inProgress',Date.now(),null);db.close();
 const path=`/api/projects/${f.project.id}/conversations/availability`,busy=await f.call(path,{role:'editing'});assert.equal(busy.ready,true);assert.equal(busy.availability.activity.state,'busy');assert.match(busy.availability.message,/忙碌.*排队/);
 const finished=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));finished.prepare("UPDATE thread_turns SET status='completed',completed_at=?").run(Date.now());finished.close();const idle=await f.call(path,{role:'editing'});assert.equal(idle.availability.activity.state,'idle');
 const interrupted=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));interrupted.prepare("UPDATE thread_turns SET status='interrupted' ").run();interrupted.close();const paused=await f.call(path,{role:'editing'});assert.equal(paused.ready,true);assert.equal(paused.availability.activity.state,'interrupted');assert.match(paused.availability.message,/回合已中断/);
 await new Promise(r=>peer.close(r));const disconnected=await f.call(path,{role:'editing'});assert.equal(disconnected.ready,false);assert.equal(disconnected.availability.status,'unreachable');assert.match(disconnected.availability.message,/连接.*断开|不可达/);assert.equal(f.service.conversationState(f.project.id).editing.current.threadId,'00000000-0000-0000-0000-000000000151');
});

test('续期核验后的私有原子保存短暂忙只重试同一文件并保持原绑定与请求',{skip:process.platform!=='win32'},async t=>{
 let clock=Date.now(),blocked=false;const attempted=[];const f=await nativeFixture(t,{currentSessionOptions:{now:()=>clock,ttlMs:60000,renameFile:async(from,to)=>{const value=JSON.parse(await readFile(from,'utf8'));if(value.renewal?.state==='verified'&&!blocked){blocked=true;attempted.push(from);throw Object.assign(new Error('受控续期保存临时读占用'),{code:'EPERM'});}if(blocked&&value.renewal?.state==='verified')attempted.push(from);return rename(from,to);}}}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f);clock+=60001;
 const renewal=await f.call(f.base+'/renew-begin',{confirmed:true,operationId:'current-open'});await f.open(renewal.operation);const saved=await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread});assert.equal(saved.httpStatus,200,JSON.stringify(saved));assert.equal(blocked,true);assert.equal(attempted.length,2);assert.equal(attempted[0],attempted[1]);assert.equal(saved.operation.binding.id,connected.operation.binding.id);assert.equal(saved.operation.expired,false);assert.equal((await f.call(f.base+'?operationId=current-open')).operation.expired,false);assert.equal(f.queue.length,0);
});

test('共同聊天准备入口优先复用已核验主聊天，不另建第二职责聊天',async t=>{
 const f=await nativeFixture(t),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f),path=`/api/projects/${f.project.id}/conversations/ensure`,value=await f.call(path,{confirmed:true,role:'planning',operationId:'common-prepare-planning'});assert.equal(value.httpStatus,200,JSON.stringify(value));assert.equal(value.state,'bound');assert.equal(value.binding.threadId,connected.operation.binding.threadId);assert.equal(f.queue.length,0);assert.equal(f.service.conversationState(f.project.id).planning.creations.length,0);
});

test('工程对话视觉交接在最终预检未派发后，沿原草稿和请求标识确认重试一次',async t=>{
 await directVisualFixture(t,'visual-handoff-retry-after-preflight',{fromDialogue:true,failFinalPreflight:true});
});

test('组件文字修改首次提交直接复用已核验的规划主聊天',async t=>{
 const f=await nativeFixture(t,{codex:verifiedBusinessHost,unboundProject:true});
 await f.service.selectCodexProject(f.project.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 const connected=await connectRole(f,'planning','text-shared-main');
 assert.equal(connected.operation.state,'ready');
 await f.service.addText(f.project.id,{content:'已领取'});
 const p=f.service.current(f.project.id),page=p.pages[0],instance=page.instances[0],id='component-edit-using-shared-main';
 assert.equal(f.service.conversationState(p.id).editing.current,null);
 const base=`/api/projects/${p.id}/pending-drafts`,input={requestId:id,text:'将按钮改为查看记录',
  context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}};
 const saved=await f.call(base,{id,role:'editing',inlinePreflight:true,operation:{path:'/api/codex/requests',input}});
 assert.equal(saved.httpStatus,200,JSON.stringify(saved));
 const reviewPath=base+'/'+id+'/review',preview=await f.call(reviewPath,{});
 assert.ok(preview.reviewProof);
 await f.service.addText(p.id,{content:'独立说明'});
 const stale=await f.call(reviewPath,{confirmed:true,reviewProof:preview.reviewProof});
 assert.equal(stale.httpStatus,409);assert.equal(f.queue.length,0);
 const refreshed=await f.call(reviewPath,{});
 const review=await f.call(reviewPath,{confirmed:true,reviewProof:refreshed.reviewProof});
 const sent=await f.call(base+'/'+id+'/submit',{confirmed:true,revision:review.draft.revision});
 assert.equal(sent.httpStatus,200,JSON.stringify(sent));
 assert.equal(sent.draft.stage,'submitted');
 assert.equal(sent.result.targetThreadId,connected.operation.binding.threadId);
 assert.equal(f.service.conversationState(p.id).editing.current.threadId,connected.operation.binding.threadId);
 assert.equal(f.service.conversationState(p.id).editing.creations.length,0);
});

test('视觉稿首次提交直接复用已核验的工程主聊天，无需单独绑定另一个职责',async t=>{
 const f=await nativeFixture(t,{codex:verifiedBusinessHost});
 const connected=await connectRole(f,'editing','visual-main-reuse');
 assert.equal(connected.operation.state,'ready');
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 const {id:projectId,pages:[{id:pageId}]}=f.project,base=`/api/projects/${projectId}`;
 const saved=await f.call(base+'/visual-input',{pageId,width:256,height:256,functions:'签到进度和领取反馈',visualRequirements:'蓝灰底色'});
 const inputDigest=saved.visualDrafts.input.digest;
 const approved=await f.call(base+'/approve-visual',{inputDigest,scope:'当前页面一份整体视觉稿',maxCalls:1,stopCondition:'一张即停',actor:'user',purpose:'production',authorizationEvidence:'受控验收，仅核对调用许可'});
 assert.equal(approved.httpStatus,200,approved.error);
 const pending=base+'/pending-drafts',id='first-visual-main-reuse';
 const input={requestId:id,text:'生成签到界面',context:{projectId,pageId,inputDigest,approvalId:approved.visualDrafts.approvals.at(-1).id}};
 const drafts=await Promise.all([id,id+'-other-tab'].map(requestId=>f.call(pending,{id:requestId,role:'planning',operation:{path:'/api/visual-codex/requests',input:{...input,requestId}}})));
 for(const draft of drafts)assert.equal(draft.httpStatus,200,JSON.stringify(draft));
 assert.equal(drafts[0].draft.id,drafts[1].draft.id);
 const savedDraft=pending+'/'+drafts[0].draft.id;
 const review=await f.call(savedDraft+'/review',{confirmed:true});assert.equal(review.canStart,true);
 const sent=await f.call(savedDraft+'/submit',{confirmed:true,revision:review.draft.revision});
 assert.equal(sent.httpStatus,200,JSON.stringify(sent));
 assert.equal(sent.draft.stage,'submitted');
 assert.equal(sent.result.targetThreadId,connected.operation.binding.threadId);
 assert.equal(f.queue.length,0);
 assert.equal(f.service.conversationState(f.project.id).planning.creations.length,0);
});

test('连接代次变化后新原生挑战可安全续期原主聊天，旧请求与绑定保持原身份',async t=>{
 const f=await nativeFixture(t,{clientOptions:{discover:async()=>null,inspectProgram:async executable=>({executable,reachable:true,identity:'受控本机程序',version:'1',capabilities:{open:{status:'verified'}}})}}),prepared=await begin(f);await f.open(prepared.operation);const connected=await complete(f),diagnosis=await f.call(`/api/projects/${f.project.id}/conversations/diagnostics`,{confirmed:true,role:'editing',operationId:'connection-generation-original'});await f.call('/api/client-connection/program',{executable:process.execPath});
 assert.equal((await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId})).httpStatus,409);
 const renewal=await f.call(f.base+'/renew-begin',{confirmed:true,operationId:'current-open'});assert.equal(renewal.httpStatus,200,JSON.stringify(renewal));await f.open(renewal.operation);const saved=await f.call(f.base+'/renew-complete',{confirmed:true,operationId:'current-open',threadId:currentThread});assert.equal(saved.httpStatus,200,JSON.stringify(saved));assert.equal(saved.operation.binding.id,connected.operation.binding.id);assert.equal((await f.call(f.base+'/claim',{operationId:'current-open',sessionToken:connected.sessionToken,requestId:diagnosis.operation.operationId})).claimGranted,true);assert.equal(f.queue.length,0);
});


test('首次准备可读取本机原生项目与所选项目聊天作为选择器，目录不产生绑定或在线证明',async t=>{
 const f=await nativeFixture(t,{unboundProject:true}),catalog=await f.call('/api/host/projects?workspaceId='+f.project.id);assert.equal(catalog.httpStatus,200,JSON.stringify(catalog));assert.deepEqual(catalog.projects.map(p=>({projectId:p.projectId,hostId:p.hostId,label:p.label})),[{projectId:'native-project',hostId:'local',label:'宿主项目'}]);assert.equal(catalog.selectionOnly,true);assert.equal(f.service.conversationState(f.project.id).codexProject,null);
 const selected=await f.call(`/api/projects/${f.project.id}/conversations/project`,{host:'local',projectId:'native-project'});assert.equal(selected.httpStatus,200);const candidates=await f.call(`/api/projects/${f.project.id}/conversations/candidates?role=planning`);assert.equal(candidates.httpStatus,200);assert.equal(candidates.selectionOnly,true);assert.ok(candidates.threads.some(row=>row.threadId===currentThread));const state=f.service.conversationState(f.project.id);assert.equal(state.planning.current,null);assert.equal(state.editing.current,null);assert.equal(f.queue.length,0);
});

test('新工程浏览器首次选择项目后可选择现有主聊天，目录展示保持待核验而非已绑定',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await nativeFixture(t,{unboundProject:true}),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#conversation-button');assert.equal(page.$('#conversation-workbench').hidden,false);assert.equal(page.$('#conversation-projects').disabled,false);page.$('#conversation-projects').value='native-project';await page.$('#conversation-projects').onchange();await page.idle();assert.equal(f.service.conversationState(f.project.id).codexProject?.projectId,'native-project');assert.equal(page.$('#conversation-chats').disabled,false);page.$('#conversation-chats').value=currentThread;page.$('#conversation-chats').onchange();assert.equal(page.$('#conversation-confirm').disabled,false);assert.equal(f.service.conversationState(f.project.id).planning.current,null);assert.match(page.$('#conversation-status').textContent,/选择.*核验|选择.*绑定|当前.*核验/);assert.equal(f.queue.length,0);
 await page.click('#conversation-confirm');for(let n=0;n<50&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.queue.length,1);assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 const {challenge,completion}=f.queue[0].currentSessionPreparation;await f.open({challenge});const response=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});assert.equal(response.status,200);
 await page.advanceTimers(1200);assert.match(page.$('#conversation-status').textContent,/核验并保存/);
 await page.advanceTimers(30000);assert.match(page.$('#conversation-status').textContent,/核验并保存/);
 await page.click('#conversation-planning-recover');await page.idle();assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,currentThread);assert.match(page.$('#conversation-summary').textContent,/受控聊天/);await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(f.queue.length,1);
});

test('本机项目目录呈现别名后，原生标识的绑定与换绑门禁保持有效',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await nativeFixture(t);
 assert.equal((await connectRole(f,'planning','before-alias')).operation.state,'ready');
 const before=f.service.conversationState(f.project.id);
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));
 state.prepare('INSERT INTO projects VALUES(?,?)').run('other-native-project','其他项目');
 state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('other-native-project','E:/other-project',0);
 state.close();
 await writeFile(join(f.home,'.codex-global-state.json'),JSON.stringify({
  'app-server-project-id-by-legacy-project-id-by-host':{['local:'+f.home]:{'legacy-project':'native-project'}}
 }));
 const base='/api/projects/'+f.project.id+'/conversations';
 const rejected=await f.call(base+'/project',{host:'local',projectId:'other-native-project',expectedProjectId:'native-project'});
 assert.equal(rejected.httpStatus,409);
 assert.match(rejected.error,/核对影响/);
 assert.deepEqual(f.service.conversationState(f.project.id),before);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#conversation-button');
 assert.equal(page.$('#conversation-projects').value,'native-project');
 assert.equal(page.$('#conversation-chats').value,currentThread);
 assert.doesNotMatch(page.$('#conversation-summary').textContent,/目录不可用/);
 assert.equal(f.queue.length,0);
});

for(const choice of ['已有聊天','新聊天'])test('原绑定项目移除后可直接改选并接入'+choice+'，保留原绑定和任务',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const saved={projectId:'native-project',hostId:'local',projectKind:'local',label:'宿主项目',path:'E:/LayerScene'};
 const replacement={...saved,projectId:'replacement',label:'可用项目',path:'E:/replacement'};
 let catalog=[saved,replacement];
 const creations=[];
 const replacementThread='00000000-0000-0000-0000-000000000192';
 const f=await nativeFixture(t,{codex:{async readProjectCatalog(){return catalog?{projects:catalog,selectionOnly:true}:null;},async createMainThread(input){
  creations.push(input);
  assert.equal(choice,'新聊天');
  const db=new DatabaseSync(join(f.home,'state_5.sqlite'));
  db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(replacementThread,replacement.projectId,replacement.path,0,'新项目新建聊天',null);
  db.close();
  return {threadId:replacementThread,hostId:'local'};
 }}});
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));
 state.prepare('INSERT INTO projects VALUES(?,?)').run(replacement.projectId,replacement.label);
 state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run(replacement.projectId,replacement.path,0);
 if(choice==='已有聊天')state.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run(replacementThread,replacement.projectId,replacement.path,0,'新项目已有聊天',null);
 state.close();
 assert.equal((await connectRole(f,'planning','binding-deleted-project')).operation.state,'ready');
 const before=f.service.conversationState(f.project.id);
 const existing=structuredClone(f.service.current(f.project.id));
 const projectRoute=`/api/projects/${f.project.id}/conversations/project`;
 const input={host:'local',projectId:replacement.projectId,expectedProjectId:saved.projectId};
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#conversation-button');
 assert.equal(page.$('#conversation-projects').value,saved.projectId);
 catalog=[replacement];
 await page.click('#conversation-refresh-catalog');
 assert.deepEqual(page.$('#conversation-projects').children.map(o=>o.value),['',replacement.projectId]);
 assert.equal(page.$('#conversation-chats').value,'');
 assert.equal(page.$('#conversation-confirm').disabled,true);
 const warning=page.$('#conversation-selection-problem').textContent;
 assert.ok(warning.includes(before.codexProject.name));
 assert.match(warning,/不在.*目录/);
 assert.deepEqual(f.service.conversationState(f.project.id),before);
 assert.equal(f.queue.length,0);
 catalog=null;
 await page.click('#conversation-refresh-catalog');
 assert.match(page.$('#conversation-selection-problem').textContent,/无法读取/);
 assert.equal((await f.call(projectRoute,input)).httpStatus,503);
 catalog=[saved,replacement];
 assert.equal((await f.call(projectRoute,input)).httpStatus,409);
 await page.click('#conversation-refresh-catalog');
 assert.equal(page.$('#conversation-projects').value,saved.projectId);
 assert.equal(page.$('#conversation-chats').value,currentThread);
 catalog=[replacement];
 await page.click('#conversation-refresh-catalog');
 const projects=page.$('#conversation-projects');
 projects.value=replacement.projectId;
 await projects.onchange();
 const after=f.service.conversationState(f.project.id);
 assert.equal(after.codexProject.projectId,replacement.projectId);
 assert.equal(after.planning.current,null);
 assert.equal(after.editing.current,null);
 assert.deepEqual(after.planning.history.at(-1),before.planning.current);
 assert.deepEqual(after.projectHistory.at(-1).planning,before.planning);
 assert.deepEqual(after.projectHistory.at(-1).codexProject,before.codexProject);
 assert.deepEqual(f.service.current(f.project.id).referencePlanning,existing.referencePlanning);
 assert.deepEqual(f.service.current(f.project.id).componentGeneration,existing.componentGeneration);
 assert.equal(page.$('#conversation-more').open,false);
 assert.equal(page.$('#conversation-create-chat').hidden,false);
 assert.equal(page.$('#conversation-create-chat').disabled,false);
 assert.equal(f.queue.length,0);
 assert.equal(creations.length,0);
 if(choice==='已有聊天'){
  const chats=page.$('#conversation-chats');
  chats.value=replacementThread;chats.onchange();
  assert.equal(page.$('#conversation-confirm').disabled,false);
  await page.click('#conversation-confirm');
 }else await page.click('#conversation-create-chat');
 await page.waitFor(()=>f.queue.length===1,'改选后只通知新项目中的目标聊天');
 assert.equal(f.queue[0].targetThreadId,replacementThread);
 assert.deepEqual(creations.map(item=>item.projectId),choice==='新聊天'?[replacement.projectId]:[]);
 const {challenge,completion}=f.queue[0].currentSessionPreparation;
 await f.open({challenge,operationId:challenge.operationId},{projectId:replacement.projectId,threadId:replacementThread});
 const reply=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});
 assert.equal(reply.status,200,await reply.text());
 await page.advanceTimers(1200);
 assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,replacementThread);
 assert.deepEqual(f.service.conversationState(f.project.id).planning.history.at(-1),before.planning.current);
 const dialoguePath='/api/projects/'+f.project.id+'/project-dialogue';
 const {handoff}=await f.call(dialoguePath);
 const originalChat=handoff.chats.find(chat=>chat.threadId===currentThread);
 assert.equal(originalChat.codexProjectId,saved.projectId);
 assert.equal(originalChat.codexProjectName,before.codexProject.name);
 if(choice==='已有聊天'){
  const {httpStatus,status,...archive}=await f.call('/api/projects/'+f.project.id+'/backup',{});
  assert.equal(httpStatus,200);
  const imported=await f.call('/api/project-import',{archive});
  assert.equal(imported.httpStatus,201);
  assert.equal(imported.project.conversationBindings.planning.current,null);
  const restored=await f.call('/api/projects/'+imported.project.id+'/project-dialogue');
  assert.deepEqual(restored.handoff.chats.find(chat=>chat.threadId===currentThread),originalChat);
  catalog=[{...saved,label:'原宿主项目改名'}];
  const reselected=await f.call(projectRoute,{host:'local',projectId:saved.projectId,expectedProjectId:replacement.projectId});
  assert.equal(reselected.httpStatus,200);
  const {handoff:afterRename}=await f.call(dialoguePath);
  assert.equal(afterRename.chats.find(chat=>chat.threadId===currentThread).codexProjectName,originalChat.codexProjectName);
 }
});

test('项目没有聊天时可明确创建，自动发送首条消息并选中核验后的新聊天',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),creations=[];
 const catalog=[{projectId:'native-project',hostId:'local',projectKind:'local',label:'宿主项目',path:'E:/test-project'}];
 const f=await nativeFixture(t,{unboundProject:true,codex:{async readProjectCatalog(){return {projects:catalog,selectionOnly:true};},async readProjectThreads(){return {threads:[],selectionOnly:true};},async createMainThread(input){creations.push(input);return {threadId:currentThread,hostId:'local',rawResult:{content:[{type:'text',text:'受控新聊天'}]}};}}});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');const create=page.$('#conversation-create-chat');
 assert.ok(create?.hidden||create?.disabled,'未选择项目时不能创建');
 assert.equal(page.$('#conversation-refresh-catalog')?.hidden,false);
 catalog.push({projectId:'new-project',hostId:'local',projectKind:'local',label:'新项目',path:'E:/new-project'});
 await page.click('#conversation-refresh-catalog');
 assert.ok(page.$('#conversation-projects').children.some(option=>option.value==='new-project'));
 assert.equal(f.queue.length,0);
 page.$('#conversation-projects').value='native-project';await page.$('#conversation-projects').onchange();await page.idle();
 assert.equal(create.hidden,false);assert.equal(create.disabled,false);assert.equal(creations.length,0);assert.equal(f.queue.length,0);
 const stale=await f.call(`/api/projects/${f.project.id}/conversations/ensure`,{confirmed:true,role:'planning',firstChat:true,expectedProjectId:'previous-project'});
 assert.equal(stale.httpStatus,409);assert.equal(creations.length,0);
 await page.click('#conversation-create-chat');await page.waitFor(()=>f.queue.length===1,'新聊天已取得唯一核验通知');
 assert.equal(creations.length,1);assert.equal(creations[0].projectId,'native-project');assert.match(creations[0].prompt,/身份核验/);
 assert.match(creations[0].prompt,/立即结束当前回合/);
 assert.match(creations[0].prompt,/不要等待或轮询/);
 await page.advanceTimers(1200);
 assert.equal(page.$('#conversation-chats').value,currentThread);
 assert.match(page.$('#conversation-chats').children.at(-1).textContent,/待核验/);
 assert.match(page.$('#conversation-status').textContent,/新聊天已创建/);
 assert.equal(page.$('#conversation-confirm').disabled,true);
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 await page.click('#conversation-refresh-catalog');
 assert.equal(page.$('#conversation-chats').value,currentThread);
 assert.equal(creations.length,1);assert.equal(f.queue.length,1);
 const notice=f.queue[0],{challenge}=notice.currentSessionPreparation;
 const artifact=JSON.parse(await readFile(challenge.artifact.path,'utf8'));
 assert.equal(artifact.workspaceId,f.project.id);
 assert.equal(artifact.workspaceId,notice.context.projectId);
 assert.equal(artifact.codexProjectId,'native-project');
 assert.equal(artifact.codexProjectId,challenge.expectedProject.projectId);
 assert.notEqual(artifact.workspaceId,artifact.codexProjectId);
 assert.equal(Object.hasOwn(artifact,'projectId'),false);
 await f.open({challenge});
 await page.advanceTimers(1200);assert.equal(page.$('#conversation-chats').value,currentThread);assert.equal(page.$('#conversation-chats').disabled,false);
 assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,currentThread);
 assert.match(page.$('#conversation-status').textContent,/已选中/);assert.equal(page.$('#conversation-confirm').disabled,true);
 await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(creations.length,1);assert.equal(f.queue.length,1);
});

for(const mode of ['自动补齐','桌面归属索引','宿主拒绝','归属其他项目','接入后核对'])test('首次建聊核对原聊天的项目归属：'+mode,async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),moves=[];
 let creations=0,connected=mode!=='接入后核对';
 const f=await nativeFixture(t,{unboundProject:true,codex:{async createMainThread(){
  creations++;assign(mode==='归属其他项目'?'other-project':null);return {threadId:currentThread,hostId:'local'};
 },moveCreatedMainThread:Object.assign(async input=>{
  moves.push(input);
  if(mode==='宿主拒绝')throw Object.assign(new Error('桌面审批拒绝移动聊天'),{delivery:'rejected'});
  if(mode==='桌面归属索引'){
   const db=new DatabaseSync(join(f.home,'.codex-global-state.sqlite'));
   try{
    db.exec('CREATE TABLE settings(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope,key))');
    const insert=db.prepare('INSERT INTO settings VALUES(?,?,?)');
    insert.run('global','thread-project-assignments',JSON.stringify({[currentThread]:{projectKind:'local',projectId:'native-project'}}));
    insert.run('global','thread-project-membership-host-ids',JSON.stringify({[currentThread]:'local'}));
   }finally{db.close();}
  }else assign('native-project');
 },{available:()=>connected})}});
 function assign(projectId){const db=new DatabaseSync(join(f.home,'state_5.sqlite'));try{db.prepare('UPDATE threads SET project_id=? WHERE id=?').run(projectId,currentThread);}finally{db.close();}}
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');const project=page.$('#conversation-projects');
 project.value='native-project';await project.onchange();await page.idle();await page.click('#conversation-create-chat');
 await page.waitFor(()=>creations===1,'创建原聊天');
 for(let probe=0;probe<4;probe++)await page.advanceTimers(1200);
 if(mode==='接入后核对'){
  assert.equal(moves.length,0);assert.equal(f.queue.length,0);
  assert.match(page.$('#conversation-status').textContent,/连接|接入/);
  connected=true;
  await page.click('#conversation-create-chat');
 }
 if(['宿主拒绝','归属其他项目'].includes(mode)){
  assert.equal(f.queue.length,0);
  const message=page.$('#conversation-status').textContent;
  assert.match(message,mode==='宿主拒绝'?/审批拒绝/:/已有其他项目归属/);
  assert.match(message,/核对原创建/);
  assert.equal(f.service.conversationState(f.project.id).planning.current,null);
  await page.click('#conversation-create-chat');assert.equal(f.queue.length,0);
  assign('native-project');await page.click('#conversation-create-chat');
 }
 await page.waitFor(()=>f.queue.length===1,'只向原聊天发送一次身份核验');
 assert.equal(f.queue[0].targetThreadId,currentThread);
 assert.deepEqual(moves,mode==='归属其他项目'?[]:[{threadId:currentThread,projectId:'native-project'}]);
 const {challenge}=f.queue[0].currentSessionPreparation;await f.open({challenge,operationId:challenge.operationId});
 await page.advanceTimers(1200);
 assert.equal(f.service.conversationState(f.project.id).planning.current?.threadId,currentThread);
 assert.equal(creations,1);assert.equal(f.queue.length,1);
});

test('首次建聊明确被拒后，同一项目可手动重试并自动选中新聊天',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),attempts=[];
 const f=await nativeFixture(t,{unboundProject:true,codex:{async createMainThread(input){
  attempts.push(input.operationId);
  if(attempts.length===1)throw Object.assign(new Error('受控宿主拒绝'),{delivery:'rejected'});
  return {threadId:currentThread,hostId:'local'};
 }}});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');
 page.$('#conversation-projects').value='native-project';
 await page.$('#conversation-projects').onchange();await page.idle();
 await page.click('#conversation-create-chat');
 await page.waitFor(()=>attempts.length===1,'原创建已送至受控宿主');
 const operations='/api/projects/'+f.project.id+'/conversations/operations';
 let failed;
 for(let attempt=0;attempt<100&&!failed;attempt++){
  failed=(await f.call(operations)).operations.find(op=>op.operationId===attempts[0]&&op.state==='failed');
  if(!failed)await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.ok(failed,'保留明确拒绝的原创建');
 await page.click('#conversation-back');
 await page.click('#conversation-button');
 const retry=page.$('#conversation-create-chat');
 assert.match(retry.textContent,/重试创建/);
 assert.equal(retry.disabled,false);
 assert.equal(attempts.length,1);
 await page.click('#conversation-create-chat');
 await page.waitFor(()=>f.queue.length===1,'重试仅发送一次身份核验');
 assert.equal(attempts.length,2);
 assert.notEqual(attempts[0],attempts[1]);
 const sameRetry=await f.call('/api/projects/'+f.project.id+'/conversations/ensure',{confirmed:true,role:'planning',firstChat:true,expectedProjectId:'native-project',operationId:'duplicate-retry',retryCreationId:attempts[0]});
 assert.equal(sameRetry.operation.operationId,attempts[1]);
 assert.equal((await f.call(operations)).operations.find(op=>op.operationId===attempts[0]).state,'failed');
 const {challenge,completion}=f.queue[0].currentSessionPreparation;
 await f.open({challenge});
 const reply=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});
 assert.equal(reply.status,200);
 await page.advanceTimers(1200);
 assert.equal(page.$('#conversation-chats').value,currentThread);
 assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,currentThread);
 assert.equal(attempts.length,2);
});

test('首次建聊的核验过期后可从已有聊天重新核验原聊天',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 let clock=Date.now(),creations=0;
 const f=await nativeFixture(t,{unboundProject:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},codex:{async createMainThread(){
  creations++;
  return {threadId:currentThread,hostId:'local'};
 }}});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');
 page.$('#conversation-projects').value='native-project';
 await page.$('#conversation-projects').onchange();await page.idle();
 await page.click('#conversation-create-chat');
 await page.waitFor(()=>f.queue.length===1,'首次核验通知已发出');
 await page.advanceTimers(1200);
 assert.equal(page.$('#conversation-confirm').disabled,true);
 clock+=60001;
 await page.advanceTimers(1200);
 assert.equal(page.$('#conversation-chats').value,currentThread);
 assert.equal(page.$('#conversation-confirm').disabled,false);
 await page.click('#conversation-confirm');
 await page.waitFor(()=>f.queue.length===2,'用户明确选择原聊天后取得新核验');
 for(const [index,{currentSessionPreparation:{challenge,completion}}]of f.queue.entries()){
  await f.open({challenge});
  const reply=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});
  assert.equal(reply.status,index===0?409:200);
 }
 await page.advanceTimers(1200);
 assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,currentThread);
 assert.equal(creations,1);
});

test('目标聊天本机回写未送达时，核对原创建可用同一原生证据保存绑定',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),created=[];
 const f=await nativeFixture(t,{unboundProject:true,codex:{async createMainThread(input){created.push(input);return {threadId:currentThread,hostId:'local'};}}});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');
 const project=page.$('#conversation-projects');
 project.value='native-project';await project.onchange();await page.idle();
 await page.click('#conversation-create-chat');
 await page.waitFor(()=>f.queue.length===1,'原聊天收到唯一核验通知');
 await page.advanceTimers(1200);
 await page.click('#conversation-create-chat');
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 const {challenge}=f.queue[0].currentSessionPreparation;
 await f.open({challenge,operationId:challenge.operationId});
 const verifyRoute=f.base+'/verify-selection';
 const withoutEditorToken=await fetch(f.origin+verifyRoute,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({confirmed:true,operationId:challenge.operationId})});
 assert.equal(withoutEditorToken.status,403);
 await page.click('#conversation-create-chat');
 assert.equal(f.service.conversationState(f.project.id).planning.current?.threadId,currentThread);
 assert.equal(page.$('#conversation-chats').value,currentThread);
 assert.match(page.$('#conversation-status').textContent,/绑定已保存/);
 const repeated=await f.call(verifyRoute,{confirmed:true,operationId:challenge.operationId});
 assert.equal(repeated.state,'bound');
 assert.equal(Object.hasOwn(repeated,'sessionToken'),false);
 assert.equal(created.length,1);
 assert.equal(f.queue.length,1);
});

test('首次聊天尚未核验时直接更正项目，原创建保留且切回也拒绝迟到核验',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),creations=[];
 const catalog=['native-project','correct-project'].map(projectId=>({projectId,hostId:'local',projectKind:'local',label:projectId,path:'E:/'+projectId}));
 const f=await nativeFixture(t,{unboundProject:true,codex:{async readProjectCatalog(){return {projects:catalog};},async readProjectThreads(){return {threads:[]};},async createMainThread(input){creations.push(input);return {threadId:currentThread,hostId:'local'};}}});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 const base='/api/projects/'+f.project.id+'/conversations';
 await page.click('#conversation-button');
 async function choose(id){const select=page.$('#conversation-projects');select.value=id;await select.onchange();await page.idle();}
 await choose('native-project');
 await page.click('#conversation-create-chat');await page.waitFor(()=>f.queue.length===1,'原项目取得核验通知');
 const {challenge,completion}=f.queue[0].currentSessionPreparation;
 await choose('correct-project');
 assert.equal(f.service.conversationState(f.project.id).codexProject.projectId,'correct-project');
 assert.equal(page.$('#conversation-create-chat').hidden,false);
 assert.equal(page.$('#conversation-create-chat').textContent,'创建新聊天');
 assert.equal(creations.length,1);assert.equal(f.queue.length,1);
 const original=await f.call('/api/host/operations/'+challenge.operationId);
 assert.equal(original.operation.createdThreadId,currentThread);
 assert.match(original.operation.message,/已更正项目/);
 await f.open({challenge});
 const reply=()=>fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});
 assert.equal((await reply()).status,409);
 await choose('native-project');
 assert.equal((await reply()).status,409);
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 const history=await f.call(base+'/operations');
 assert.equal(history.operations.find(op=>op.operationId===challenge.operationId)?.createdThreadId,currentThread);
 assert.equal(creations.length,1);assert.equal(f.queue.length,1);
});

test('首次选择现有主聊天通过既有队列精确挑战独立核验，重复确认与回写不重复投递',async t=>{
 const f=await nativeFixture(t,{unboundProject:true}),base=`/api/projects/${f.project.id}/conversations`;await f.call(base+'/project',{host:'local',projectId:'native-project'});const input={confirmed:true,role:'planning',operationId:'first-selected-main',threadId:currentThread};const started=await f.call(base+'/associate',input);assert.equal(started.httpStatus,200,JSON.stringify(started));assert.equal(started.state,'pending');assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 for(let n=0;n<50&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.queue.length,1);const notice=f.queue[0];assert.equal(notice.targetThreadId,currentThread);assert.equal(notice.context.kind,'current-session-prepare');assert.equal(notice.callback,undefined);const preparation=notice.currentSessionPreparation,completion=preparation.completion;
 const finish=async(body=completion.body)=>{const r=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(body)});return {...await r.json(),httpStatus:r.status};};assert.equal((await finish()).httpStatus,403);assert.equal(f.service.conversationState(f.project.id).planning.current,null);await f.open({challenge:preparation.challenge});const connected=await finish();assert.equal(connected.httpStatus,200,JSON.stringify(connected));assert.equal(connected.operation.state,'ready');assert.equal(connected.operation.binding.threadId,currentThread);
 const replay=await f.call(base+'/associate',input);assert.equal(replay.state,'bound');assert.equal(replay.binding.id,connected.operation.binding.id);assert.equal((await f.call('/api/host/operations/first-selected-main')).state,'bound');assert.equal((await f.call(base+'/operations')).operations.some(op=>op.operationId===input.operationId),true);assert.equal((await finish()).operation.binding.id,connected.operation.binding.id);assert.equal(f.queue.length,1);
 const sameCurrent=await f.call(base+'/associate',{...input,operationId:'new-tab-after-binding'});assert.equal(sameCurrent.operation.operationId,input.operationId);assert.equal(sameCurrent.binding.id,replay.binding.id);assert.equal(f.queue.length,1);
});

test('所选主聊天超过前台等待后，刷新编辑器仍能核对同一原绑定',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const f=await nativeFixture(t,{unboundProject:true}),base=`/api/projects/${f.project.id}/conversations`;
 await f.call(base+'/project',{host:'local',projectId:'native-project'});
 async function choosePage(){
  const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
  await page.click('#conversation-button');
  page.$('#conversation-chats').value=currentThread;await page.$('#conversation-chats').onchange();
  return page;
 }
 const page=await choosePage();await page.click('#conversation-confirm');
 await page.waitFor(()=>f.queue.length===1,'原生核验通知已投递');
 const originalId=f.queue[0].currentSessionPreparation.completion.body.operationId;
 await page.advanceTimers(30000);assert.match(page.$('#conversation-status').textContent,/前台等待已到期/);
 await page.click('#conversation-confirm');
 const reopened=await choosePage();await reopened.click('#conversation-confirm');
 const history=await f.call(base+'/operations');
 assert.deepEqual(history.operations.filter(op=>op.kind==='threads.inspect').map(op=>op.operationId),[originalId]);
 assert.equal(f.queue.length,1);
 assert.equal(reopened.$('#conversation-confirm').textContent,'核对原绑定');
 assert.equal(f.service.conversationState(f.project.id).editing.current,null);
});

test('所选主聊天在返回画布后完成迟到核验，当前画布同步同一已保存绑定',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const f=await nativeFixture(t,{unboundProject:true}),base=`/api/projects/${f.project.id}/conversations`;
 await f.call(base+'/project',{host:'local',projectId:'native-project'});await f.service.addText(f.project.id,{content:'原画布内容'});await f.service.save(f.project.id);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#conversation-button');page.$('#conversation-chats').value=currentThread;await page.$('#conversation-chats').onchange();
 await page.click('#conversation-confirm');await page.waitFor(()=>f.queue.length===1,'原生核验通知已投递');
 await page.advanceTimers(30000);assert.match(page.$('#conversation-status').textContent,/前台等待已到期/);
 await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);
 const node=page.$('.instance');await page.click('.instance');page.$('#text-form').elements.content.value='当前编辑输入';
 assert.doesNotMatch(page.$('#conversation-summary').textContent,/受控聊天/);
 const other=await f.call(base+'/associate',{role:'editing',threadId:'00000000-0000-0000-0000-000000000151',operationId:'editing-still-awaiting'});
 assert.equal(other.state,'pending');await page.waitFor(()=>f.queue.length===2,'另一职责保留自己的待核验通知');
 const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>reopened.dispose());
 await reopened.click('#conversation-button');
 const {challenge}=f.queue[0].currentSessionPreparation;await f.open({challenge});
 await page.advanceTimers(86000);
 assert.equal(f.service.conversationState(f.project.id).planning.current.threadId,currentThread);
 assert.match(page.$('#conversation-summary').textContent,/受控聊天/);
 assert.match(page.$('#project-onboarding-summary').textContent,/已保存核验绑定/);
 assert.equal(page.$('.instance'),node);assert.equal(page.$('#text-form').elements.content.value,'当前编辑输入');
 assert.equal(page.$('#conversation-workbench').hidden,true);
 await reopened.advanceTimers(3000);assert.match(reopened.$('#conversation-status').textContent,/核验并保存/);
 await reopened.advanceTimers(30000);assert.match(reopened.$('#conversation-status').textContent,/核验并保存/);
 assert.deepEqual(f.queue.map(notice=>notice.currentSessionPreparation.completion.body.role),['planning','editing']);
});

test('并发确认同一候选时保留接收结果未知的原通知',async t=>{
 const sent=[],f=await nativeFixture(t,{unboundProject:true,codex:{transport:{async submit(notice){sent.push(notice);throw new Error('受控通知接收未知');}}}}),base=`/api/projects/${f.project.id}/conversations`;
 await f.call(base+'/project',{host:'local',projectId:'native-project'});
 const request=operationId=>f.call(base+'/associate',{role:'planning',threadId:currentThread,operationId});
 const [first,second]=await Promise.all([request('candidate-first-tab'),request('candidate-second-tab')]);
 assert.equal(first.httpStatus,200,JSON.stringify(first));assert.equal(second.httpStatus,200,JSON.stringify(second));
 assert.equal(first.operation.operationId,second.operation.operationId);
 const original=first.operation.operationId,path='/api/host/operations/'+original;
 let status;for(let n=0;n<50;n++){status=await f.call(path);if(status.state==='unknown')break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(status.state,'unknown');
 const later=await request('candidate-after-unknown');assert.equal(later.operation.operationId,original);
 assert.equal(sent.length,1);
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
});

test('核验通知明确被拒后可以重新确认，两个职责各自保留核验范围',async t=>{
 const sent=[],f=await nativeFixture(t,{unboundProject:true,codex:{transport:{async submit(notice){sent.push(notice);if(sent.length===1)throw Object.assign(new Error('受控通知拒绝'),{delivery:'rejected'});return {accepted:true};}}}}),base=`/api/projects/${f.project.id}/conversations`;
 await f.call(base+'/project',{host:'local',projectId:'native-project'});
 const request=(role,operationId)=>f.call(base+'/associate',{role,threadId:currentThread,operationId});
 const first=await request('planning','first-rejected-selection');assert.equal(first.httpStatus,200,JSON.stringify(first));
 const path='/api/host/operations/'+first.operation.operationId;
 let rejected;for(let n=0;n<50;n++){rejected=await f.call(path);if(rejected.state==='failed')break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(rejected.state,'failed');
 const retry=await request('planning','new-planning-selection');assert.equal(retry.operation.operationId,'new-planning-selection');
 const editing=await request('editing','new-editing-selection');assert.equal(editing.operation.operationId,'new-editing-selection');assert.equal(editing.operation.role,'editing');
 for(let n=0;n<50&&sent.length<3;n++)await new Promise(r=>setTimeout(r,10));
 assert.deepEqual(sent.map(notice=>notice.currentSessionPreparation.completion.body.role),['planning','planning','editing']);
 const state=f.service.conversationState(f.project.id);assert.equal(state.planning.current,null);assert.equal(state.editing.current,null);
});

test('另一职责先完成绑定后，原候选继续沿同次原生核验',async t=>{
 const f=await nativeFixture(t,{unboundProject:true}),base=`/api/projects/${f.project.id}/conversations`;
 await f.call(base+'/project',{host:'local',projectId:'native-project'});
 const threadId='00000000-0000-0000-0000-000000000151';
 const request=operationId=>f.call(base+'/associate',{role:'editing',threadId,operationId});
 const first=await request('editing-pending-selection');assert.equal(first.httpStatus,200,JSON.stringify(first));
 const planning=await connectRole(f,'planning','other-role-bound-before-check');assert.equal(planning.operation.state,'ready');
 const conflicting=await f.call(base+'/associate',{role:'planning',threadId,operationId:first.operation.operationId,previousBindingId:planning.operation.binding.id});
 assert.equal(conflicting.httpStatus,409);assert.match(conflicting.error,/原操作已冻结其他工程、职责、Codex 项目或主聊天/);
 for(const operationId of ['editing-pending-selection','editing-new-tab-selection']){
  const checked=await request(operationId);assert.equal(checked.httpStatus,200,JSON.stringify(checked));assert.equal(checked.operation.operationId,first.operation.operationId);assert.equal(checked.operation.role,'editing');
 }
 assert.equal(f.queue.length,1);assert.equal(f.queue[0].targetThreadId,threadId);
 assert.equal(f.service.conversationState(f.project.id).editing.current,null);
});

test('连接代次变化及核验到期保留同一待核对操作和单次通知',async t=>{
 let clock=Date.now();const f=await nativeFixture(t,{unboundProject:true,currentSessionOptions:{now:()=>clock,ttlMs:60000},clientOptions:{discover:async()=>null,inspectProgram:async executable=>({executable,reachable:true,identity:'受控本机程序',version:'1',capabilities:{open:{status:'verified'}}})}}),base=`/api/projects/${f.project.id}/conversations`;
 await f.call(base+'/project',{host:'local',projectId:'native-project'});
 const request=operationId=>f.call(base+'/associate',{role:'planning',threadId:currentThread,operationId});
 const first=await request('selection-before-connection-change');assert.equal(first.httpStatus,200,JSON.stringify(first));
 await f.call('/api/client-connection/program',{executable:process.execPath});
 const status=()=>f.call('/api/host/operations/'+first.operation.operationId);
 const changed=await status();assert.match(changed.operation.message,/连接代次已变化.*保留原绑定核验操作/);
 assert.equal((await request('selection-after-connection-change')).operation.operationId,first.operation.operationId);
 clock+=60001;
 const expired=await status();assert.equal(expired.operation.expired,true);assert.match(expired.operation.message,/已到期.*保留原操作/);
 assert.equal((await request('selection-after-expiry')).operation.operationId,first.operation.operationId);
 assert.equal(f.queue.length,1);
 assert.equal(f.service.conversationState(f.project.id).planning.current,null);
});

test('编辑器首次自动创建只消费同一工程的一次许可，重复职责准备仍等待新目标独立原生核验',async t=>{
 const creations=[],f=await nativeFixture(t,{unboundProject:true,codex:{async createMainThread(input){creations.push(input);return {threadId:currentThread,hostId:'local',rawResult:{content:[{type:'text',text:JSON.stringify({threadId:currentThread,hostId:'local'})}]},caller:{threadId:'00000000-0000-0000-0000-000000000151',host:'local'}};}}}),base=`/api/projects/${f.project.id}/conversations`;await f.call(base+'/project',{host:'local',projectId:'native-project'});
 const requests=await Promise.all(['planning','editing','planning'].map((role,n)=>f.call(base+'/ensure',{confirmed:true,role,operationId:'first-auto-'+n})));assert.ok(requests.every(r=>r.httpStatus===200),JSON.stringify(requests));for(let n=0;n<50&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(creations.length,1);assert.equal(f.queue.length,1);assert.equal(creations[0].projectId,'native-project');assert.equal(f.service.conversationState(f.project.id).planning.current,null);assert.equal(f.service.conversationState(f.project.id).editing.current,null);
 const {challenge,completion}=f.queue[0].currentSessionPreparation,finish=async()=>{const r=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});return {httpStatus:r.status,...await r.json()};};assert.equal((await finish()).httpStatus,403);await f.open({challenge});const connected=await finish();assert.equal(connected.httpStatus,200,JSON.stringify(connected));assert.equal(connected.operation.binding.threadId,currentThread);assert.equal((await f.call('/api/host/operations/'+connected.operation.operationId)).state,'bound');assert.equal((await f.call(base+'/ensure',{confirmed:true,role:'editing',operationId:'first-auto-reuse'})).state,'bound');assert.equal(f.service.conversationState(f.project.id).editing.current.threadId,currentThread);assert.equal(creations.length,1);assert.equal(f.queue.length,1);
});

test('自动创建返回保存暂失败时核对原操作重存同次结果，不重复创建或先投递身份通知',async t=>{
 let blocked=true,count=0;const f=await nativeFixture(t,{unboundProject:true,currentSessionOptions:{async renameFile(from,to){const value=JSON.parse(await readFile(from,'utf8'));if(blocked&&value.creation?.result)throw Object.assign(new Error('受控创建返回保存失败'),{code:'EIO'});return rename(from,to);}},codex:{async createMainThread(){count++;return {threadId:currentThread,hostId:'local',rawResult:{content:[{type:'text',text:'原创建返回'}]}};}}}),base=`/api/projects/${f.project.id}/conversations`;await f.call(base+'/project',{host:'local',projectId:'native-project'});const started=await f.call(base+'/ensure',{confirmed:true,role:'planning',operationId:'create-save'});for(let n=0;n<50&&!count;n++)await new Promise(r=>setTimeout(r,10));const pending=await f.call('/api/host/operations/'+started.operation.operationId);assert.equal(pending.httpStatus,200,JSON.stringify(pending));assert.equal(pending.operation.state,'pending-save');assert.equal(count,1);assert.equal(f.queue.length,0);assert.equal(f.service.conversationState(f.project.id).planning.current,null);
 blocked=false;const saved=await f.call('/api/host/operations/'+started.operation.operationId);assert.equal(saved.httpStatus,200);for(let n=0;n<50&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.queue[0].targetThreadId,currentThread);assert.equal(count,1);assert.equal((await f.call(base+'/ensure',{confirmed:true,role:'planning',operationId:'create-save-recheck'})).httpStatus,200);assert.equal(count,1);
});

test('自动创建结果未知后冷重开核对同一原操作，不重新调用创建或投递业务',async t=>{
 let count=0;const createMainThread=async()=>{count++;throw new Error('受控宿主返回未知');},f=await nativeFixture(t,{unboundProject:true,codex:{createMainThread}}),base=`/api/projects/${f.project.id}/conversations`;await f.call(base+'/project',{host:'local',projectId:'native-project'});const started=await f.call(base+'/ensure',{confirmed:true,role:'planning',operationId:'create-unknown'});let original;for(let n=0;n<50;n++){original=await f.call('/api/host/operations/'+started.operation.operationId);if(original.state==='unknown')break;await new Promise(r=>setTimeout(r,10));}assert.equal(original.state,'unknown');assert.equal(count,1);f.server.closeAllConnections();await new Promise(r=>f.server.close(r));
 const service=new ProjectService(f.root);await service.open(f.project.id);const cold=await startTestServer(()=>createEditorServer({root:f.root,service,bindingOptions:{privateDirectory:join(f.root,'.private')},currentSessionOptions:{directory:f.sessionDirectory},codex:{routing:true,createMainThread,verifyCurrentSession:f.native.verifyCurrentSession,inspectThread:f.native.inspectThread,verifyAvailability:f.native.verifyAvailability,transport:{async submit(){assert.fail('未知创建不能发送身份或业务通知');}}}}));t.after(async()=>{cold.server.closeAllConnections();await new Promise(r=>cold.server.close(r));});const token=(await(await fetch(cold.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],response=await fetch(cold.origin+base+'/ensure',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({confirmed:true,role:'editing',operationId:'new-click-after-restart'})}),reopened=await response.json();assert.equal(response.status,200);assert.equal(reopened.state,'unknown');assert.equal(reopened.operation.operationId,started.operation.operationId);assert.equal(count,1);assert.equal(service.conversationState(f.project.id).planning.current,null);assert.equal(service.conversationState(f.project.id).editing.current,null);
});

test('共同准备主聊天并开始沿首次创建、新目标核验和原零图片请求回流形成闭环',async t=>{
 let count=0;const f=await nativeFixture(t,{unboundProject:true,bindingOptions:{openClient:async()=>({status:'opened'})},codex:{async createMainThread(){count++;return {threadId:currentThread,hostId:'local',rawResult:{content:[{type:'text',text:JSON.stringify({threadId:currentThread,hostId:'local'})}]}};},checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:await Promise.all(manifest.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true})))})}});await f.call(`/api/projects/${f.project.id}/conversations/project`,{host:'local',projectId:'native-project'});const p=await f.service.addText(f.project.id,{content:'领取'}),instance=p.pages[0].instances[0],base=`/api/projects/${p.id}/pending-drafts`,draftId='00000000-0000-0000-0000-000000000181',requestId='first-created-zero-edit';await f.call(base,{id:draftId,role:'editing',operation:{path:'/api/codex/requests',input:{requestId,text:'改为立即领取',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}}}});const reviewed=await f.call(base+'/'+draftId+'/review',{confirmed:true});assert.equal(reviewed.canStart,true);const started=await f.call(base+'/'+draftId+'/prepare-start',{confirmed:true,revision:reviewed.draft.revision});assert.equal(started.httpStatus,200);for(let n=0;n<50&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(count,1);assert.equal(f.queue.length,1);assert.equal(started.draft.preparation.operation.operation.kind,'threads.create');
 const {challenge,completion}=f.queue[0].currentSessionPreparation;assert.equal(f.service.conversationState(p.id).editing.current,null);await f.open({challenge});const response=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)}),connected=await response.json();assert.equal(response.status,200,JSON.stringify(connected));let status;for(let n=0;n<300;n++){status=await f.call(base+'/'+draftId);if(status.draft.stage==='submitted')break;await new Promise(r=>setTimeout(r,10));}assert.equal(status.draft.stage,'submitted',JSON.stringify(status));assert.equal(status.draft.requestId,requestId);
 for(let n=0;n<100;n++){const direct=await f.call(f.base+'?operationId='+connected.operation.operationId);if(direct.delivery?.deliveries.some(d=>d.requestId===requestId))break;await new Promise(r=>setTimeout(r,10));}
 const claimed=await f.call(f.base+'/claim',{operationId:connected.operation.operationId,sessionToken:connected.sessionToken,requestId});assert.equal(claimed.claimGranted,true,JSON.stringify(claimed));const envelope=JSON.parse((await readFile(claimed.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]),done=await f.call(envelope.callback.url,{requestId,targetThreadId:currentThread,status:'completed',response:'原文字候选已保存',source:{host:'local',interface:'controlled new main',responseId:'first-created-zero-return'},result:{projectId:p.id,pageId:envelope.context.pageId,instanceId:envelope.context.instanceId,inputRevision:envelope.context.inputRevision,targetVersion:envelope.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}]}},{Authorization:'Bearer '+envelope.callback.token});assert.equal(done.application.status,'candidate');assert.equal(count,1);assert.equal(f.queue.length,1);
});

test('首次浏览器准备先明确选择真实项目，沿原确认自动创建并核验后可返回原画布',async t=>{
 let count=0,opened=0;const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await nativeFixture(t,{unboundProject:true,bindingOptions:{openClient:async()=>{opened++;return {status:'opened'};}},codex:{async createMainThread(){count++;return {threadId:currentThread,hostId:'local',rawResult:{content:[{type:'text',text:JSON.stringify({threadId:currentThread,hostId:'local'})}]}};}}});await f.service.addText(f.project.id,{content:'领取'});const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('.instance');page.$('#codex-instruction').value='原草稿只改文字';await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();const draft=(await f.call(`/api/projects/${f.project.id}/pending-drafts`)).drafts[0];await page.click('#pending-draft-prepare-'+draft.id);assert.equal(count,0);assert.equal(opened,0);assert.equal(page.$('#conversation-workbench').hidden,false);assert.equal(page.$('#conversation-projects').disabled,false);
 page.$('#conversation-projects').value='native-project';await page.$('#conversation-projects').onchange();for(let n=0;n<250&&!f.queue.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(count,1);assert.equal(f.queue.length,1);const {challenge,completion}=f.queue[0].currentSessionPreparation;await f.open({challenge});const response=await fetch(completion.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+completion.token},body:JSON.stringify(completion.body)});assert.equal(response.status,200);await page.click('#conversation-editing-recover');await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(page.$('#codex-instruction').value,'原草稿只改文字');assert.equal(f.service.conversationState(f.project.id).editing.current.threadId,currentThread);assert.equal(count,1);assert.equal(opened,0);
});

async function ninePageBatch(t,{verifyImages}={}){
 const {wakes,wake,waitForWake}=batchWakeLog(),sha=v=>createHash('sha256').update(v).digest('hex');
 const f=await nativeFixture(t,{codex:{
  verifyHostProbe:async({challenge})=>({status:'verified',files:challenge.files.map(file=>({...file,readable:true})),
   viewedImages:challenge.images,capabilities:await verifiedBusinessHost.checkCapabilities(),...verifyImages?.(challenge)}),
  transport:{async submit(){assert.fail('沿原主聊天直接交付');},wake}
 }});
 assert.equal((await connectRole(f,'planning','nine-page-batch')).operation.state,'ready');
 const base='/api/projects/'+f.project.id,path=base+'/batch-visual',png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=Array.from({length:9},(_,index)=>({id:'page-'+index,bytes:labeledPng(png,'page-'+index)}));
 const {batch}=await f.call(base+'/image-import-batches',{operationId:'nine-pages',sourceKind:'files',entries:files.map(({id,bytes})=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length}))});
 for(const {id,bytes} of files)assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')})).item.status,'imported');
 const style=labeledPng(png,'shared-style');
 const {referenceId}=await f.call(base+'/references',{name:'风格.png',role:'style',png:style.toString('base64'),includeReferenceId:true});
 const settings={functions:'保留各页原功能',visualRequirements:'共享暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},
  scope:'每页一张',maxCalls:1,stopCondition:'收到一张即停止',referenceBindings:[{referenceId,purpose:'style',scope:'全部页面'}]};
 assert.equal((await f.call(path+'/settings',{batchId:batch.id,settings})).httpStatus,200);
 const {review}=await f.call(path+'/review',{batchId:batch.id,mode:'direct',itemIds:files.map(file=>file.id),
  canvasSettings:settings,canvasOperationId:'00000000-0000-0000-0000-000000000018'});
 const target={batchId:batch.id,reviewId:review.id};
 assert.equal(review.totalMaxCalls,9);
 assert.equal(new Set(review.members.map(m=>m.requestId)).size,9);
 assert.equal((await f.call(path+'/advance',target)).httpStatus,409);
 assert.equal((await f.call(path+'/approve',{...target,reviewDigest:'wrong',confirmed:true,authorizationEvidence:'错误范围'})).httpStatus,409);
 assert.equal(wakes.length,0);
 const approval=await f.call(path+'/approve',{...target,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'按原图和共用风格逐项批准'});
 assert.equal(approval.httpStatus,200,approval.error);
 const wait=async(predicate,message)=>{const until=Date.now()+15000;while(Date.now()<until){const v=await predicate();if(v)return v;await new Promise(resolve=>setTimeout(resolve,40));}assert.fail(message);};
 const claim=async(index,editor=f)=>{
  const notice=await waitForWake(index,index<2?undefined:approval.review.members[index-2].requestId);
  const {url,sessionToken,...selectors}=notice.currentSessionClaim,headers={Authorization:'Bearer '+sessionToken};
  const receipt=await editor.call(new URL(url).pathname,selectors,headers);
  assert.equal(receipt.claimGranted,true,receipt.error);
  const envelope=JSON.parse((await readFile(receipt.handoff.path,'utf8')).split('LAYERSCENE_REQUEST_JSON\n')[1]);
  const callback=body=>editor.call(new URL(envelope.callback.url).pathname,body,{Authorization:'Bearer '+envelope.callback.token});
  return {envelope,callback,ack:()=>editor.call(f.base+'/acknowledge',{...selectors,sessionId:receipt.sessionId,sha256:receipt.handoff.sha256},headers)};
 };
 const prepare=async()=>{
  const operation={path:path+'/advance',input:target},draftPath=base+'/pending-drafts/nine-page-check';
  assert.equal((await f.call(base+'/pending-drafts',{id:'nine-page-check',role:'planning',operation,inlinePreflight:true})).httpStatus,200);
  const {draft}=await f.call(draftPath+'/review',{confirmed:true});
  assert.equal((await f.call(draftPath+'/submit',{confirmed:true,revision:draft.revision,autoCheckBoundChat:true})).draft.stage,'preparing');
  for(const [index,expected] of [[0,[...files.slice(0,7).map(file=>sha(file.bytes)),sha(style)]],[1,files.slice(7).map(file=>sha(file.bytes))]]){
   const {envelope,callback}=await claim(index);
   const images=await Promise.all(envelope.diagnostic.images.map(async path=>sha(await readFile(path))));
   assert.deepEqual(images.sort(),expected.sort());
   assert.equal((await f.call(base)).visualDrafts.attempts.length,0);
   const body={operationId:envelope.requestId,digest:envelope.diagnostic.digest};
   assert.equal((await callback({...body,digest:'wrong'})).httpStatus,409);
   const response=await callback(body);
   if(verifyImages&&index===1)return {response,callback,body};
   assert.equal(response.operation?.state,'verified');
  }
  await wait(async()=>(await f.call(draftPath)).draft.stage==='submitted','两轮读图后应完成本地登记');
 };
 return {f,base,path,files,png,style,sha,review:approval.review,target,prepare,claim,wakes,waitForWake,wait};
}

test('九图一键批量分组读图，名额按次释放后全部回写并冷重开',async t=>{
 const batch=await ninePageBatch(t);
 const {f,base,path,review,wakes,wait}=batch;
 const {releaseFirst,releaseSecond}=await occupyImageSlots(f);
 await batch.prepare();
 const capacity=()=>f.call(base+'/image-coordination/capacity');
 await wait(async()=>(await f.call(path+'/management')).reviews[0].reason?.includes('共享执行名额'),'两份未知结果占位时应本地排队');
 assert.equal((await capacity()).available,0);
 assert.equal(wakes.length,2);
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>ui.dispose());
 if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
 await ui.click('#batch-tasks-button');await ui.click('#batch-task-records-'+review.id);
 for(const m of review.members)assert.match(ui.$('#task-progress-'+m.requestId)?.textContent,/本地排队.*共享执行名额已满/);
 assert.match(ui.$('#task-recovery-batch-progress')?.textContent,/本地排队 9 项.*实际提交 0 项/);
 await ui.click('#task-recovery-back');
 await ui.dispose();
 const {controlledCanvasReview}=await import('../../test-support/visual-review.js');
 const {claim,files,sha,style,png}=batch;
 const start=async index=>{
  const m=review.members[index],{envelope,callback,ack}=await claim(index+2);
  assert.equal(envelope.requestId,m.requestId);
  const c=envelope.context;
  assert.equal(c.pageId,m.source.pageId);
  assert.equal(c.approvalId,m.approvalId);
  assert.deepEqual(await Promise.all(c.parameters.referenced_image_paths.map(async path=>sha(await readFile(path)))),[sha(files[index].bytes),sha(style)]);
  assert.equal((await ack()).httpStatus,200);
  const worker={...directVisualExecutor,executorId:'nine-worker-'+index,capacity:2};
  const send=(result,status='running')=>callback({requestId:envelope.requestId,targetThreadId:currentThread,status,result,
   ...(status==='completed'?{response:'受控回执',source:{host:'local',interface:'controlled fixture',responseId:'nine-receipt-'+index}}:{})});
  const reserved=await send({...worker,operation:'execution-claim'});
  assert.equal(reserved.application?.executionGranted,true,reserved.error);
  assert.equal((await send({...worker,operation:'execution-start'})).application?.status,'execution-started');
  const permit=await send({operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
  assert.equal(permit.application?.dispatchGranted,true,permit.error);
  assert.ok((await capacity()).occupied.length<=2);
  return async()=>{
   const bytes=labeledPng(png,'result-'+index),raw=JSON.stringify({image:bytes.toString('base64')});
   await writeFile(c.storage.rawResultPath,raw);
   const response={projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,
    rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(bytes)},canvasReview:controlledCanvasReview(c,sha(bytes))};
   const receipt=await send(response,'completed');
   assert.equal(receipt.httpStatus,200,receipt.error);
   if(index===0)assert.equal((await send(response,'completed')).httpStatus,200);
  };
 };
 await releaseFirst();
 const first=await start(0);
 assert.equal(wakes.length,3);
 assert.deepEqual((await capacity()).occupied.map(v=>v.id).sort(),['second-slot',review.members[0].requestId].sort());
 await releaseSecond();
 const second=await start(1);
 const inFlight=[first,second];
 for(let i=2;i<9;i++){
  assert.equal((await capacity()).available,0);
  assert.equal(wakes.length,i+2);
  await inFlight.pop()();
  inFlight.push(await start(i));
 }
 for(const finish of inFlight)await finish();
 assert.equal((await capacity()).available,2);
 await f.close();const cold=await f.reopen();
 assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
 const restored=(await cold.call(path)).batches[0].reviews[0];
 const {tasks}=await cold.call(base+'/task-recovery');
 assert.equal(tasks.length,9);
 for(const [i,m] of restored.members.entries()){
  assert.equal(m.requestId,review.members[i].requestId);
  assert.equal(m.status,'completed');assert.equal(m.callsUsed,1);
  assert.equal(m.candidates.length,1);
  assert.equal(m.candidates[0].requestId,m.requestId);
  assert.equal(m.candidates[0].pageId,m.source.pageId);
  assert.equal(m.candidates[0].sha256,sha(labeledPng(png,'result-'+i)));
  assert.equal(m.candidates[0].onCanvas,true);
  const task=tasks.find(task=>task.requestId===m.requestId);
  assert.equal(task.progress,'completed');
  assert.equal(task.budget.usedCalls,1);assert.equal(task.budget.remainingCalls,0);
 }
 assert.deepEqual(wakes.slice(2).map(w=>w.currentSessionClaim.requestId),review.members.map(m=>m.requestId));
 const reopened=await openEditorPage({origin:cold.origin,projectId:f.project.id});
 t.after(()=>reopened.dispose());
 if(!reopened.$('#project-onboarding').hidden)await reopened.click('#project-onboarding-later');
 await reopened.click('#batch-tasks-button');await reopened.click('#batch-task-records-'+review.id);
 assert.match(reopened.$('#task-recovery-batch-progress')?.textContent,/本地排队 0 项.*实际提交 9 项/);
 await reopened.click('#task-recovery-back');
 assert.equal(reopened.document.activeElement.id,'batch-task-records-'+review.id);
});

async function occupyImageSlots(f){
 const store=routedRequestStore(f.service,'visual');
 const hold=async requestId=>{
  const at=new Date().toISOString();
  const record={requestId,revision:1,status:'unknown',lastConfirmedStatus:'running',context:{kind:'visual-draft',projectId:'other-project'},
   executionContract:{protocol:'planning-execution-v1'},execution:{state:'running',executorId:requestId,reservedAt:at,startedAt:at},
   application:{status:'dispatch-authorized',dispatchGranted:true}};
  await store.saveRequest(record,'controlled-'+requestId);
  return ()=>store.saveRequest({...record,revision:2,status:'completed',execution:{...record.execution,state:'completed',endedAt:new Date().toISOString()}});
 };
 const releaseFirst=await hold('first-slot'),releaseSecond=await hold('second-slot');
 return {releaseFirst,releaseSecond};
}

test('九图队列在另一工程逐条解除超时占用后仅自动派发首项一次',async t=>{
 const {f,base,path,review,wakes,wait,prepare,claim}=await ninePageBatch(t);
 const {releaseFirst}=await occupyImageSlots(f);
 await releaseFirst();
 const old=await f.service.create({name:'历史工程',width:256,height:256});
 const thread='00000000-0000-0000-0000-000000000128',requestId='old-visual',attemptId='old-attempt';
 const stamp=minutes=>new Date(Date.now()-minutes*60000).toISOString();
 const context={kind:'visual-draft',projectId:old.id,pageId:old.pages[0].id,attemptId,approvalId:'old-approval'};
 const record={requestId,targetThreadId:thread,revision:7,status:'unknown',reasonCode:'response-timeout',lastConfirmedStatus:'running',context,
  conversation:{hostId:'local',workspaceId:old.id,targetThreadId:thread},executionContract:{protocol:'planning-execution-v1'},
  execution:{state:'running',executorId:'/root/old',coordinatorThreadId:thread,reservedAt:stamp(2999),startedAt:stamp(2998),startEvidence:'原执行已开始'},
  responseWait:{directHandoff:true,handoffReceived:{receivedAt:stamp(3000)},status:'expired',expiresAt:stamp(2980),phase:'visual-return'},
  application:{status:'dispatch-authorized',dispatchGranted:true,attemptId}};
 const attempt={id:attemptId,requestId,approvalId:context.approvalId,context,status:'unknown',dispatchedAt:stamp(2995)};
 f.service.current(old.id).visualDrafts={attempts:[attempt],requests:[record],approvals:[{id:context.approvalId,maxCalls:1,callAuthorized:true}],candidates:[]};
 await f.service.save(old.id);
 await routedRequestStore(f.service,'visual').saveRequest(record,'old-visual');
 f.service.checkMissingVisualExecutor=async target=>target===thread;
 await prepare();
 await wait(async()=>(await f.call(path+'/management')).reviews[0].reason?.includes('共享执行名额'),'等待两个共享名额');
 const control=base+'/image-coordination/occupancy';
 const slot=(await f.call(control)).occupied.find(v=>v.id===requestId);
 assert.equal(wakes.length,2);
 const body={id:slot.id,projectId:old.id,releaseKey:slot.releaseKey,reason:'受控人工核对',confirmed:true};
 assert.equal((await f.call(control,body)).httpStatus,200);
 assert.equal((await f.call(control,body)).httpStatus,409);
 const {envelope,ack,callback}=await claim(2);
 assert.equal(envelope.requestId,review.members[0].requestId);
 assert.equal((await ack()).httpStatus,200);
 const reserve=await callback({requestId:envelope.requestId,targetThreadId:currentThread,status:'running',result:directVisualReserve});
 assert.equal(reserve.application?.executionGranted,true,reserve.error);
 const active=await f.call(control);
 assert.equal(active.available,0);
 assert.deepEqual(active.occupied.map(v=>v.id).sort(),['second-slot',envelope.requestId].sort());
 assert.equal(wakes.length,3);
 assert.equal(active.releases.length,1);
});

test('九图派发首项后服务中断，核对在途回执后其余图项须明确恢复',async t=>{
 const {f,base,path,review,wakes,prepare,target,claim}=await ninePageBatch(t);
 await prepare();
 const {envelope,ack}=await claim(2);
 assert.equal((await ack()).httpStatus,200);
 await f.close();
 const cold=await f.reopen();
 assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
 const receipt=await cold.call(new URL(envelope.callback.url).pathname,
  {requestId:envelope.requestId,targetThreadId:currentThread,status:'failed',error:'首项未申请生图许可'},
  {Authorization:'Bearer '+envelope.callback.token});
 assert.equal(receipt.httpStatus,200,receipt.error);
 const state=(await cold.call(path+'/management')).reviews[0];
 assert.match(state.reason,/服务.*重开.*恢复批量任务/);
 assert.equal(state.counts.waiting,8);
 assert.equal(state.callsUsed,0);
 assert.equal(wakes.length,3);
 assert.equal((await cold.call(path+'/recover',{...target,confirmed:true})).httpStatus,200);
 assert.equal((await claim(3,cold)).envelope.requestId,review.members[1].requestId);
 assert.equal(wakes.length,4);
});

test('九图等待名额时保护尚未派发的界面，停止后可继续重做删除',async t=>{
 const {f,base,path,review,wait,prepare,target}=await ninePageBatch(t);
 const {source:{pageId},requestId}=review.members.at(-1);
 const remove=async operationId=>f.call(base+'/delete-page',{pageId,operationId,revision:(await f.call(base)).revision});
 assert.equal((await remove('before-queue')).httpStatus,200);
 assert.equal((await f.call(base+'/undo',{})).httpStatus,200);
 await occupyImageSlots(f);
 await prepare();
 await wait(async()=>(await f.call(path+'/management')).reviews[0].reason?.includes('共享执行名额'),'等待本地排队');
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>ui.dispose());
 if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
 await ui.click('#batch-delete-pages');
 const selected=ui.$('#batch-delete-item-'+pageId);
 selected.checked=true;selected.onchange();
 await ui.click('#batch-delete-preview');
 assert.equal(ui.$('#batch-delete-apply').disabled,true);
 const locate=ui.$('#batch-delete-impact').querySelector('button');
 assert.match(locate?.textContent??'',/查看原任务/);
 await ui.click('#'+locate.id);
 assert.equal(ui.$('#batch-delete-dialog').hidden,true);
 assert.match(ui.$('#task-progress-'+requestId)?.textContent??'',/本地排队.*共享执行名额已满/);
 assert.equal(ui.document.activeElement.id,'task-progress-'+requestId);
 await ui.click('#task-recovery-back');
 for(const action of [()=>remove('after-queue'),()=>f.call(base+'/redo',{})]){
  const result=await action();
  assert.equal(result.httpStatus,409,result.error);
  assert.ok(result.error.includes(requestId),result.error);
  assert.ok((await f.call(base)).pages.some(page=>page.id===pageId));
 }
 assert.equal((await f.call(path+'/cancel',{...target,confirmed:true})).httpStatus,200);
 const removed=await f.call(base+'/redo',{});
 assert.equal(removed.httpStatus,200,removed.error);
 assert.ok(!removed.pages.some(page=>page.id===pageId));
});

test('九图等待名额期间服务中断，重开后明确恢复、暂停与停止均保留原请求',async t=>{
 const {f,base,path,review,wakes,waitForWake,wait,prepare,target,claim}=await ninePageBatch(t);
 const {releaseFirst}=await occupyImageSlots(f);
 await prepare();
 await wait(async()=>(await f.call(path+'/management')).reviews[0].reason?.includes('共享执行名额'),'先确认本地队列');
 await f.close();await releaseFirst();
 const cold=await f.reopen();
 assert.equal((await cold.call(base+'/open',{onlyIfClosed:true})).httpStatus,200);
 const ui=await openEditorPage({origin:cold.origin,projectId:f.project.id});
 t.after(()=>ui.dispose());
 if(!ui.$('#project-onboarding').hidden)await ui.click('#project-onboarding-later');
 await ui.click('#batch-tasks-button');
 assert.equal(wakes.length,2,'冷重开只查看原队列');
 const card=ui.$('#batch-task-list').querySelector('article');
 assert.match(card.children[3].textContent,/服务.*重开.*恢复批量任务/);
 await ui.click('#batch-task-view-'+review.id);
 assert.match(ui.$('#batch-visual-next-step').textContent,/服务.*重开.*恢复批量任务/);
 await ui.click('#batch-visual-back');
 assert.equal((await cold.call(path+'/recover',{...target,confirmed:false})).httpStatus,409);
 await ui.click('#batch-task-recover-'+review.id);
 const {envelope,callback}=await claim(2,cold);
 assert.equal(envelope.requestId,review.members[0].requestId);
 await ui.click('#batch-task-dispatch-'+review.id);
 assert.equal((await cold.call(path+'/management')).reviews[0].status,'paused');
 const failed=await callback({requestId:envelope.requestId,targetThreadId:currentThread,status:'failed',error:'受控失败，尚未申请生图许可'});
 assert.equal(failed.httpStatus,200,failed.error);
 assert.equal(wakes.length,3);
 await ui.click('#batch-task-dispatch-'+review.id);
 await waitForWake(3,review.members[1].requestId);
 assert.equal(wakes[3].currentSessionClaim.requestId,review.members[1].requestId);
 await ui.click('#batch-task-cancel-'+review.id);await ui.click('#batch-task-confirm-'+review.id);
 const cancelled=(await cold.call(path+'/management')).reviews[0];
 assert.equal(cancelled.status,'cancelled');
 assert.equal(cancelled.callsUsed,0);
 assert.equal((await cold.call(path+'/recover',{...target,confirmed:true})).httpStatus,409);
 assert.equal((await cold.call(path+'/advance',target)).httpStatus,409);
 assert.equal(wakes.length,4);
});

test('九图次轮缺少读图记录或文件摘要错配时说明原因并保留九项待处理',async t=>{
 let mismatch=false;
 const {f,base,prepare,wakes,review}=await ninePageBatch(t,{verifyImages:({images,files})=>{
  if(images.length===2)return mismatch?{files:files.map(file=>({...file,readable:true,sha256:'0'.repeat(64)}))}:{viewedImages:images.slice(0,1)};
 }});
 const {response,callback,body}=await prepare();
 assert.equal(response.operation.state,'pending-native');
 assert.match(response.operation.message,/等待.*原图.*读取记录/);
 mismatch=true;
 const blocked=await callback(body);
 assert.equal(blocked.httpStatus,409);
 const diagnostic=await f.call(base+'/conversations/diagnostics/'+body.operationId);
 assert.equal(diagnostic.operation.state,'blocked');
 assert.match(diagnostic.operation.message,/读取.*冻结范围不符/);
 const {tasks}=await f.call(base+'/task-recovery');
 assert.equal(tasks.length,9);
 for(const member of review.members){
  const task=tasks.find(v=>v.requestId===member.requestId);
  assert.equal(task.progress,'registered');
  assert.equal(task.budget.remainingCalls,1);
 }
 assert.equal(wakes.length,2);
});
