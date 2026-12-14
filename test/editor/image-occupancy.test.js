import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createPlanningScheduling} from '../../src/editor/planning-scheduling.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';
import {routedRequestStore} from '../../src/editor/routed-request-store.js';
import {startTestServer} from '../../test-support/test-server.js';

const thread='00000000-0000-0000-0000-000000000128';
const stamp=minutes=>new Date(Date.now()-minutes*60000).toISOString();
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-occupancy-')),service=new ProjectService(root);
 const servers=[];
 const state=new DatabaseSync(join(root,'state_5.sqlite'));
 state.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,source TEXT,archived INTEGER,cwd TEXT,project_id TEXT)');
 const history=new DatabaseSync(join(root,'thread_history_1.sqlite'));
 history.exec('CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,status TEXT,started_at INTEGER);CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,item_json TEXT)');
 t.after(async()=>{
  for(const {server,close} of servers)if(server.listening)await close();
  state.close();history.close();await rm(root,{recursive:true,force:true,maxRetries:4});
 });
 const owner=await service.create({name:'旧工程',width:320,height:320});
 const current=await service.create({name:'等待中的工程',width:320,height:320});
 const project=service.current(owner.id),pageId=project.pages[0].id;
 const context={kind:'visual-draft',projectId:project.id,pageId,attemptId:'attempt',approvalId:'approval'};
 const record={requestId:'visual-old',targetThreadId:thread,revision:7,status:'unknown',reasonCode:'response-timeout',lastConfirmedStatus:'running',context,
  conversation:{hostId:'local',workspaceId:project.id,targetThreadId:thread},executionContract:{protocol:'planning-execution-v1'},
  execution:{state:'running',executorId:'/root/visual_old',coordinatorThreadId:thread,reservedAt:stamp(2999),startedAt:stamp(2998),startEvidence:'执行已开始'},
  responseWait:{directHandoff:true,handoffReceived:{receivedAt:stamp(3000)},status:'expired',expiresAt:stamp(2980),phase:'visual-return'},
  application:{status:'dispatch-authorized',dispatchGranted:true,attemptId:context.attemptId}};
 const attempt={id:context.attemptId,requestId:record.requestId,approvalId:context.approvalId,context,status:'unknown',dispatchedAt:stamp(2995)};
 project.visualDrafts={attempts:[attempt],requests:[record],approvals:[{id:context.approvalId,maxCalls:1,callAuthorized:true}],candidates:[]};
 const store=routedRequestStore(service,'visual');
 async function save(){await store.saveRequest(record,'scope');await service.save(project.id);}
 await save();
 async function start(overrides={}){
  const native=createLocalCodexIdentity({codexHome:root});
  const {server,origin}=await startTestServer(()=>createEditorServer({root,codex:{...native,...overrides}}));
  const close=()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});
  servers.push({server,close});
  const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const url=origin+'/api/projects/'+current.id+'/image-coordination/';
  const call=async(action='occupancy',body,credential=token)=>{
   const response=await fetch(url+action,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-LayerScene-Token':credential},body:body?JSON.stringify(body):undefined});
   return {...await response.json(),httpStatus:response.status};
  };
  return {call,close};
 }
 return {root,service,project,record,attempt,state,history,save,start,...await start()};
}

test('跨工程查看共享名额，原生索引明确缺失的旧超时请求可供核对，查看不改变容量',async t=>{
 const {call,record}=await fixture(t);
 const detail=await call();
 assert.equal(detail.httpStatus,200);
 assert.equal(detail.available,1);
 assert.equal(detail.occupied.length,1);
 const [slot]=detail.occupied;
 assert.equal(slot.projectName,'旧工程');
 assert.equal(slot.pageName,'页面 1');
 assert.equal(slot.startedAt,record.execution.startedAt);
 assert.equal(slot.state,'unknown');
 assert.match(slot.reason,/超时/);
 assert.ok(slot.releaseKey);
 assert.equal((await call('capacity')).available,1);
});

test('原执行迟到返回等待保存期间保留解除记录，替换执行者不继承原解除',async t=>{
 const {call,record,save}=await fixture(t);
 const body=submission((await call()).occupied[0]);
 assert.equal((await call('occupancy',body)).httpStatus,200);
 record.pendingReturn={receivedAt:stamp(0)};record.revision++;await save();
 const received=await call();
 assert.equal(received.available,2);
 assert.match(received.releases[0].lateReturn,/等待保存/);
 delete record.pendingReturn;record.execution.executorId='/root/other';record.revision++;await save();
 assert.equal((await call('capacity')).available,1);
});

test('普通执行和无图片许可的超时保留占用，满 24 小时仍须等待',async t=>{
 const {record,attempt,save,call}=await fixture(t),now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const reason=async pattern=>{
  await save();
  const {occupied,available}=await call();
  assert.equal(available,1);assert.ok(!occupied[0].releaseKey);assert.match(occupied[0].reason,pattern);
 };
 record.status='running';await reason(/尚未结束/);
 record.status='unknown';record.application.dispatchGranted=false;await reason(/调用许可/);
 record.application.dispatchGranted=true;record.responseWait.expiresAt=stamp(1440);await reason(/24 小时/);
 record.responseWait.expiresAt=new Date(now-1440*60000-1).toISOString();
 await save();assert.ok((await call()).occupied[0].releaseKey);
 record.responseWait.expiresAt='2026-11-31T01:00:00.000Z';
 t.mock.method(Date,'now',()=>Date.parse('2026-12-04T01:00:00.000Z'));
 record.responseWait.handoffReceived.receivedAt='2026-11-30T00:00:00.000Z';
 record.execution.reservedAt='2026-11-30T00:01:00.000Z';record.execution.startedAt='2026-11-30T00:02:00.000Z';
 attempt.dispatchedAt='2026-11-30T00:03:00.000Z';await reason(/不完整/);
 record.responseWait.handoffReceived=null;await reason(/不完整/);
});

test('提交时重新核对原主聊天、执行者、历史消息和索引可读性',async t=>{
 const {state,history,call}=await fixture(t);
 const body=submission((await call()).occupied[0]);
 async function protectedBy(pattern){
  const {occupied}=await call();
  assert.equal(occupied[0].releaseKey,undefined);assert.match(occupied[0].reason,pattern);
  assert.equal((await call('occupancy',body)).httpStatus,409);
 }
 state.prepare('INSERT INTO threads(id) VALUES(?)').run(thread);await protectedBy(/主聊天仍有记录/);
 state.exec('DELETE FROM threads');
 state.prepare('INSERT INTO threads(id,source) VALUES(?,?)').run('child',JSON.stringify({subagent:{thread_spawn:{parent_thread_id:thread}}}));
 await protectedBy(/执行者记录/);
 state.exec('DELETE FROM threads');
 state.prepare('INSERT INTO threads(id,source) VALUES(?,?)').run('other','cli');
 assert.ok((await call()).occupied[0].releaseKey);
 state.prepare('INSERT INTO threads(id,source) VALUES(?,?)').run('missing','{"subagent":{"thread_spawn":{"parent_thread_id":"'+thread+'"');
 await protectedBy(/执行者/);
 state.exec('DELETE FROM threads');
 history.prepare('INSERT INTO thread_turns(thread_id,turn_id,started_at) VALUES(?,?,?)').run('worker','a',Date.parse(stamp(2999)));
 history.prepare('INSERT INTO thread_items(thread_id,turn_id,item_type,item_json) VALUES(?,?,?,?)').run('worker','a','functionCallOutput',JSON.stringify({output:'<codex_delegation><source_thread_id>'+thread+'</source_thread_id><input>LAYERSCENE_VISUAL_EXECUTOR visual-old attempt\n原任务</input></codex_delegation>'}));
 await protectedBy(/历史记录/);
 history.exec('UPDATE thread_turns SET started_at=NULL');
 await protectedBy(/历史记录/);
 history.exec('DELETE FROM thread_turns');
 await protectedBy(/历史记录/);
 history.exec('DELETE FROM thread_items');
 const message=history.prepare('INSERT INTO thread_items(thread_id,item_type,item_json) VALUES(?,?,?)');
 message.run('worker','userMessage',JSON.stringify({content:[{type:'text',text:'LAYERSCENE_VISUAL_EXECUTOR visual-old attempt-two\n其他执行'}]}));
 assert.ok((await call()).occupied[0].releaseKey);
 message.run('worker','userMessage',JSON.stringify({content:[{type:'text',text:'LAYERSCENE_VISUAL_EXECUTOR visual-old attempt\r\n原执行'}]}));
 await protectedBy(/历史记录/);
 history.exec('DELETE FROM thread_items');
 history.prepare('INSERT INTO thread_turns(thread_id) VALUES(?)').run(thread);await protectedBy(/历史记录/);
 history.exec('DELETE FROM thread_turns');
 history.prepare('INSERT INTO thread_items(thread_id) VALUES(?)').run(thread);await protectedBy(/历史记录/);
 history.exec('DROP TABLE thread_items');await protectedBy(/无法读取/);
 assert.equal((await call()).releases.length,0);
});

test('并发查看同一占用时共享正在读取的历史，确认时独立核验',{timeout:30000},async t=>{
 const {start,call,close}=await fixture(t);
 const body=submission((await call()).occupied[0]);
 await close();
 const entered=Promise.withResolvers(),finish=Promise.withResolvers();
 let reading=false;
 const editor=await start({async checkMissingVisualExecutor(){
  if(reading)return '历史索引正在读取，暂时无法独立核验。';
  reading=true;entered.resolve();
  await finish.promise;
  reading=false;return true;
 }});
 const first=editor.call();
 await entered.promise;
 const others=Array.from({length:4},()=>editor.call());
 const confirmation=await editor.call('occupancy',body);
 finish.resolve();
 assert.equal(confirmation.httpStatus,409);
 for(const view of await Promise.all([first,...others])){
  assert.equal(view.occupied[0].releaseKey,body.releaseKey,view.occupied[0].reason);
  assert.equal(view.available,1);
 }
});

test('原执行或回执发生变化使旧确认失效，待存回执不会释放并发',async t=>{
 const {call,record,save}=await fixture(t),body=submission((await call()).occupied[0]);
 record.execution.executorId='/root/different';await save();
 assert.equal((await call('occupancy',body)).httpStatus,409);
 record.execution.executorId='/root/visual_old';record.pendingReturn={receivedAt:stamp(0)};await save();
 assert.equal((await call('occupancy',body)).httpStatus,409);
 assert.equal((await call('capacity')).available,1);
});

test('确认核验期间原请求收到迟到回执时保留占用',async t=>{
 const {call,record,save,close,start}=await fixture(t);
 const body=submission((await call()).occupied[0]);
 await close();
 const cold=await start({async checkMissingVisualExecutor(){
  record.pendingReturn={receivedAt:stamp(0)};await save();
  return true;
 }});
 assert.equal((await cold.call('occupancy',body)).httpStatus,409);
 const details=await cold.call();
 assert.equal(details.available,1);assert.equal(details.releases.length,0);
});

test('解除仅匹配原执行，迟到回执沿原记录展示，其他执行继续计入占用',async t=>{
 const {call,record,project,attempt,save}=await fixture(t);
 const other=structuredClone(record);other.requestId='second';other.context.attemptId='other-attempt';
 other.application.attemptId=other.context.attemptId;other.execution.executorId='/root/second';
 project.visualDrafts.requests.push(other);
 project.visualDrafts.attempts.push({...attempt,id:other.context.attemptId,requestId:other.requestId});
 await save();
 const before=await call();
 assert.equal(before.available,0);
 const body=submission(before.occupied.find(v=>v.id===record.requestId));
 assert.equal((await call('occupancy',body)).httpStatus,200);
 assert.deepEqual((await call('capacity')).occupied.map(v=>v.id),['second']);
 record.execution.endedAt=stamp(1);record.status='completed';record.revision++;
 attempt.status='completed';attempt.completedAt=record.execution.endedAt;
 for(let i=0;i<2;i++){
  await save();
  const after=await call();
  assert.equal(after.available,1);assert.equal(after.releases.length,1);
  assert.match(after.releases[0].lateReturn,/终态回执/);
  assert.equal((await call('occupancy',body)).httpStatus,409);
 }
});

const submission=slot=>({id:slot.id,projectId:slot.projectId,releaseKey:slot.releaseKey,confirmed:true,reason:'原主聊天和执行者缺失，接受可能短时超出并发的风险。'});

test('逐条确认异常占用，并发重复只解除一次，跨工程冷重开保持原记录、用量和审计',async t=>{
 const {call,project,close,start,root}=await fixture(t);
 const original=await readFile(join(root,project.id,'project.json'));
 const [slot]=(await call()).occupied,body=submission(slot);
 assert.equal((await call('occupancy',body,'wrong')).httpStatus,403);
 for(const change of [{id:'wrong'},{confirmed:false},{reason:' '},{projectId:'wrong'},{releaseKey:'wrong'}])
  assert.equal((await call('occupancy',{...body,...change})).httpStatus,409);
 const result=await Promise.all([call('occupancy',body),call('occupancy',body)]);
 assert.deepEqual(result.map(r=>r.httpStatus).sort(),[200,409]);
 assert.equal(result.find(r=>r.httpStatus===200).released,true);
 assert.equal((await call('capacity')).available,2);
 await close();
 const cold=await start(),detail=await cold.call();
 assert.equal(detail.available,2);
 assert.equal(detail.occupied.length,0);
 assert.equal(detail.releases.length,1);
 const [release]=detail.releases;
 assert.equal(release.id,slot.id);
 assert.equal(release.reason,body.reason);
 assert.equal(release.startedAt,slot.startedAt);
 assert.equal(release.overdueMs,Date.parse(release.releasedAt)-Date.parse(slot.expiresAt));
 assert.ok(release.durationMs>24*60*60*1000);
 assert.equal(release.lateReturn,'尚无迟到回执');
 assert.equal((await cold.call('occupancy',body)).httpStatus,409);
 assert.deepEqual(await readFile(join(root,project.id,'project.json')),original);
});

test('解除并发占用后原界面和执行者仍受保护，其他独立任务可用名额',async t=>{
 const {call,record,service,project}=await fixture(t);
 assert.equal((await call('occupancy',submission((await call()).occupied[0]))).httpStatus,200);
 const scheduling=createPlanningScheduling(service).hooks({});
 const claim=(requestId,pageId,executorId)=>scheduling.progressRequest({
  requestId,targetThreadId:thread,context:{kind:'reference-analysis',projectId:project.id,pageId},executionContract:record.executionContract
 },{result:{operation:'execution-claim',executorId,coordinatorThreadId:thread,capacity:1,evidence:'受控执行者'}});
 assert.equal((await claim('same',record.context.pageId,'/root/another')).executionGranted,false);
 await assert.rejects(claim('same-executor','other',record.execution.executorId),/同一执行者/);
 assert.equal((await claim('independent','other','/root/another')).executionGranted,true);
});

test('非规划占用标识与对应原请求分别保留',async t=>{
 const {call,project,attempt,save}=await fixture(t);
 project.visualDrafts.attempts.push({...attempt,id:'another-attempt',requestId:'another-request'});
 project.componentGeneration={tasks:[{id:'other-task',requestId:'component-request',inFlight:true,pageId:project.pages[0].id}]};
 await save();
 const {occupied}=await call();
 assert.equal(occupied.find(s=>s.id==='another-attempt').requestId,'another-request');
 assert.equal(occupied.find(s=>s.id==='other-task').requestId,'component-request');
});
