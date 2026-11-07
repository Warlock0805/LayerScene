import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';

test('宿主重开丢失协作registry后以原生父子来源和本次read_thread接续同一原owner',async t=>{
 const home=await mkdtemp(join(tmpdir(),'ls-reopened-owner-'));let history;t.after(async()=>{history?.close();await rm(home,{recursive:true,force:true});});await mkdir(join(home,'sessions'));
 const rootPath=join(home,'sessions','root.jsonl'),childPath=join(home,'sessions','child.jsonl'),source={subagent:{thread_spawn:{parent_thread_id:'original-thread',depth:1,agent_path:'/root/image-owner'}}};
 const db=new DatabaseSync(join(home,'state_5.sqlite'));db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT,rollout_path TEXT,source TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?)').run('original-thread','native-project','E:\\LayerScene',0,'原主聊天',rootPath,'cli');db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?)').run('original-child',null,'E:\\LayerScene',0,'原执行者',childPath,JSON.stringify(source));db.prepare('INSERT INTO projects VALUES(?,?)').run('native-project','原工程');db.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('native-project','E:\\LayerScene',0);db.close();await writeFile(join(home,'.codex-global-state.json'),'{}');
 const event=(at,payload)=>({type:'response_item',timestamp:new Date(at).toISOString(),payload}),meta={turn_id:'spawn-turn'},spawn=event(100,{type:'function_call',status:'completed',namespace:'collaboration',name:'spawn_agent',call_id:'spawn-call',arguments:JSON.stringify({task_name:'image-owner',fork_turns:'none',message:'原限定任务'}),internal_chat_message_metadata_passthrough:meta}),spawnOutput=event(200,{type:'function_call_output',call_id:'spawn-call',output:JSON.stringify({task_name:'/root/image-owner'}),internal_chat_message_metadata_passthrough:meta});
 const emptyList=event(1800,{type:'function_call',status:'completed',namespace:'collaboration',name:'list_agents',call_id:'empty-list',arguments:'{}',internal_chat_message_metadata_passthrough:{turn_id:'recovery-turn'}}),emptyOutput=event(1850,{type:'function_call_output',call_id:'empty-list',output:'{"agents":[]}',internal_chat_message_metadata_passthrough:{turn_id:'recovery-turn'}});
 const saveRoot=rs=>writeFile(rootPath,rs.map(r=>JSON.stringify(r)).join('\n')+'\n');await saveRoot([spawn,spawnOutput,emptyList,emptyOutput]);
 const childMeta={type:'session_meta',timestamp:new Date(200).toISOString(),payload:{id:'original-child',parent_thread_id:'original-thread',cwd:'E:\\LayerScene',source,thread_source:'subagent',agent_path:'/root/image-owner'}};await writeFile(childPath,JSON.stringify(childMeta)+'\n');
 const receipt={schemaVersion:1,thread:{id:'original-child',kind:'codex',hostId:'local',status:{type:'notLoaded'},cwd:'E:\\LayerScene'},page:{order:'newest_first',limit:1},turns:[{id:'original-last-turn',status:'completed',error:null}]},toolResult={content:[{type:'text',text:JSON.stringify(receipt)}],structuredContent:null,_meta:null};
 history=new DatabaseSync(join(home,'thread_history_1.sqlite'));history.exec('CREATE TABLE thread_items(thread_id TEXT,item_id TEXT,turn_id TEXT,created_at_ms INTEGER,item_type TEXT,item_json TEXT,rollout_ordinal INTEGER); CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,status TEXT,rollout_ordinal INTEGER)');
 const item={type:'mcpToolCall',id:'read-call',server:'codex_app',tool:'read_thread',status:'completed',arguments:{threadId:'original-child',hostId:'local',turnLimit:1,includeOutputs:false},error:null,durationMs:50,result:toolResult};
 const saveItem=()=>{history.exec('DELETE FROM thread_items');history.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run('original-thread','read-call','recovery-turn',2000,'mcpToolCall',JSON.stringify(item),1);};saveItem();history.prepare('INSERT INTO thread_turns VALUES(?,?,?,?)').run('original-child','original-last-turn','completed',1);
 const proof={operationId:'recovery-operation',digest:'a'.repeat(64),tool:'codex_app.read_thread',threadId:'original-child',callId:'read-call',toolResult},challenge={operationId:proof.operationId,digest:proof.digest,createdAt:1000,expiresAt:4000,original:{targetThreadId:'original-thread',expectedHost:'local',expectedProject:'native-project',executorId:'/root/image-owner',runId:'original-run'}};
 const adapter=createLocalCodexIdentity({codexHome:home,workspaceRoot:'E:\\LayerScene',now:()=>2500}),verify=()=>adapter.verifyTaskRecovery({proof,challenge});
 const result=await verify();assert.equal(result?.status,'completed');assert.deepEqual(result?.ownerTransport,{tool:'codex_app.send_message_to_thread',hostId:'local',threadId:'original-child'});assert.equal(result.executorId,'/root/image-owner');
 const originalResult=structuredClone(toolResult);toolResult.content[0].text=toolResult.content[0].text.replace('completed','inProgress');assert.equal(await verify(),null,'复制或改写工具返回不能改变原生状态');Object.assign(toolResult,originalResult);
 await saveRoot([emptyList,emptyOutput]);assert.equal(await verify(),null,'模型自报的child映射没有原spawn不能接续');await saveRoot([spawn,spawnOutput,emptyList,emptyOutput]);
 await writeFile(childPath,JSON.stringify({...childMeta,payload:{...childMeta.payload,parent_thread_id:'another-root'}})+'\n');assert.equal(await verify(),null,'原生父子来源不一致拒绝');await writeFile(childPath,JSON.stringify(childMeta)+'\n');
 item.arguments.threadId='other-child';saveItem();assert.equal(await verify(),null,'读取其他thread不能证明原owner');item.arguments.threadId='original-child';saveItem();
 history.prepare('UPDATE thread_turns SET status=?').run('inProgress');assert.equal(await verify(),null,'read完成后原child已开始新回合，旧completed不能授权');
});

test('恢复证据只采信原聊天本次窗口的原生list_agents完整返回及精确canonical owner',async t=>{
 const home=await mkdtemp(join(tmpdir(),'ls-recovery-native-'));t.after(()=>rm(home,{recursive:true,force:true}));
 await mkdir(join(home,'sessions'));const rollout=join(home,'sessions','original.jsonl'),db=new DatabaseSync(join(home,'state_5.sqlite'));
 db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT,rollout_path TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 db.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run('original-thread','native-project','E:\\LayerScene',0,'原聊天',rollout);db.prepare('INSERT INTO projects VALUES(?,?)').run('native-project','原工程');db.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('native-project','E:\\LayerScene',0);db.close();await writeFile(join(home,'.codex-global-state.json'),'{}');
 const toolResult={agents:[{agent_name:'/root/image-owner',agent_status:{completed:'原任务短回执\n只按外层状态判断'}}]},proof={operationId:'recovery-operation',digest:'a'.repeat(64),tool:'collaboration.list_agents',callId:'native-list-call',toolResult};
 const challenge={operationId:proof.operationId,digest:proof.digest,createdAt:1000,expiresAt:4000,original:{targetThreadId:'original-thread',expectedHost:'local',expectedProject:'native-project',executorId:'/root/image-owner',runId:'original-run',attemptId:'original-attempt'}};
 const event=(timestamp,payload)=>({type:'response_item',timestamp:new Date(timestamp).toISOString(),payload});
 const call=event(2000,{type:'function_call',status:'completed',name:'list_agents',namespace:'collaboration',call_id:proof.callId,arguments:'{}',internal_chat_message_metadata_passthrough:{turn_id:'original-turn'}}),output=event(2100,{type:'function_call_output',call_id:proof.callId,output:JSON.stringify(toolResult),internal_chat_message_metadata_passthrough:{turn_id:'original-turn'}});
 const save=records=>writeFile(rollout,records.map(v=>JSON.stringify(v)).join('\n')+'\n');await save([call,output]);
 const adapter=createLocalCodexIdentity({codexHome:home,workspaceRoot:'E:\\LayerScene',now:()=>2500});
 const verified=await adapter.verifyTaskRecovery({proof,challenge});assert.equal(verified.status,'completed');assert.equal(verified.executorId,'/root/image-owner');assert.equal(verified.nativeEvidence.callId,proof.callId);
 assert.equal(await adapter.verifyTaskRecovery({proof:{...proof,toolResult:{agents:[{agent_name:'/root/image-owner',agent_status:'running'}]}},challenge}),null,'复制或修订原生返回不能改变状态');
 assert.equal(await adapter.verifyTaskRecovery({proof,challenge:{...challenge,createdAt:2200}}),null,'旧窗口工具记录不能续用');
 assert.equal(await adapter.verifyTaskRecovery({proof,challenge:{...challenge,original:{...challenge.original,executorId:'/root/image-owner-other'}}}),null);
 await save([call,{...output,payload:{...output.payload,internal_chat_message_metadata_passthrough:{turn_id:'other-turn'}}}]);assert.equal(await adapter.verifyTaskRecovery({proof,challenge}),null);
 await save([call,output,output]);assert.equal(await adapter.verifyTaskRecovery({proof,challenge}),null,'重复或冲突native完成记录拒绝');
});
