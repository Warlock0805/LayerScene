import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';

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
