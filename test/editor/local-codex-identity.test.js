import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';

test('限定本机线程按原生项目映射与原生接收事件核验挑战，正文自报及其他线程不能通过',async t=>{
 const home=await mkdtemp(join(tmpdir(),'ls-native-identity-'));t.after(()=>rm(home,{recursive:true,force:true}));
 const state=new DatabaseSync(join(home,'state_5.sqlite'));state.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 state.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run('known-thread','native-project','E:\\LayerScene',0,'测试组件聊天');state.prepare('INSERT INTO projects VALUES(?,?)').run('native-project','叠境');state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('native-project','E:\\LayerScene',0);state.close();
 const globalState={'local-projects':{'legacy-project':{id:'legacy-project',name:'叠境',rootPaths:['E:\\LayerScene']}},'app-server-project-id-by-legacy-project-id-by-host':{['local:'+home]:{'legacy-project':'native-project'}},'thread-project-assignments':{'known-thread':{projectKind:'local',projectId:'legacy-project'}},'thread-project-membership-host-ids':{'known-thread':'local'}};
 await writeFile(join(home,'.codex-global-state.json'),JSON.stringify(globalState));
 const history=new DatabaseSync(join(home,'thread_history_1.sqlite'));history.exec("CREATE TABLE thread_items(thread_id TEXT,item_id TEXT,turn_id TEXT,created_at_ms INTEGER,item_type TEXT,item_json TEXT); CREATE INDEX user_events ON thread_items(thread_id) WHERE item_type='userMessage'");
 history.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?)').run('known-thread','native-user-event','native-turn',2000,'userMessage',JSON.stringify({content:'仅初始化 operation-1，摘要 digest-1'}));history.exec('ALTER TABLE thread_items ADD COLUMN rollout_ordinal INTEGER DEFAULT 1');history.close();
 const messageDirectory=join(home,'messages');await mkdir(messageDirectory);let now=2500;
 const adapter=createLocalCodexIdentity({codexHome:home,workspaceRoot:'E:\\LayerScene',allowedThreadIds:['known-thread'],messageDirectory,now:()=>now});
 const challenge={operationId:'operation-1',digest:'digest-1',createdAt:1000,expiresAt:4000},proof={threadId:'known-thread',projectId:'legacy-project'};
 assert.equal(await adapter.verifyIdentity({proof:{...proof,threadId:'foreign-thread'},challenge}),null);
 assert.equal(await adapter.verifyIdentity({proof,challenge:{...challenge,digest:'self-reported-only'}}),null);
 const verified=await adapter.verifyIdentity({proof,challenge});assert.equal(verified.threadId,'known-thread');assert.equal(verified.projectId,'legacy-project');assert.equal(verified.operationId,'operation-1');assert.equal(verified.nativeEvidence.itemId,'native-user-event');assert.equal(verified.nativeEvidence.nativeProjectId,'native-project');
 const available=await adapter.verifyAvailability({binding:{host:'local',threadId:'known-thread',projectId:'legacy-project'},connectionGeneration:7});assert.equal(available.status,'available');assert.equal(available.connectionGeneration,7);
 const wrong=await adapter.verifyAvailability({binding:{host:'local',threadId:'known-thread',projectId:'foreign-project'},connectionGeneration:7});assert.equal(wrong.status,'moved');assert.equal(wrong.projectId,'legacy-project');
 const updated=new DatabaseSync(join(home,'state_5.sqlite'));updated.prepare('UPDATE threads SET project_id = NULL, cwd = ? WHERE id = ?').run('\\\\?\\E:\\LayerScene','known-thread');updated.close();
 assert.equal((await adapter.inspectThread(proof)).projectId,'legacy-project');
 const envelope={requestId:'host-original',targetThreadId:'known-thread',management:{url:'/api/host/operations/operation-file',inputDigest:'digest-file',token:'secret-not-output'}},bytes=Buffer.from('仅处理原操作\nLAYERSCENE_REQUEST_JSON\n'+JSON.stringify(envelope)),path=join(messageDirectory,'original.txt'),sha256=createHash('sha256').update(bytes).digest('hex');await writeFile(path,bytes);
 const events=new DatabaseSync(join(home,'thread_history_1.sqlite'));events.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run('known-thread','file-receive-event','file-turn',2200,'userMessage',JSON.stringify({text:'LAYERSCENE_REQUEST_FILE_JSON '+JSON.stringify({path,sha256,requestId:'host-original',targetThreadId:'known-thread'})}),2);events.close();
 const fileChallenge={operationId:'operation-file',digest:'digest-file',createdAt:1000,expiresAt:4000,expectedProject:'legacy-project',deliveryMessage:{path,sha256}};
 const fileVerified=await adapter.verifyIdentity({proof,challenge:fileChallenge});assert.equal(fileVerified.nativeEvidence.itemId,'file-receive-event');assert.equal(JSON.stringify(fileVerified).includes('secret-not-output'),false);
 assert.equal(await adapter.verifyIdentity({proof,challenge:{...fileChallenge,deliveryMessage:{path:join(home,'outside.txt'),sha256}}}),null);
 assert.equal(await adapter.verifyIdentity({proof,challenge:{...fileChallenge,digest:'different-operation'}}),null);
 now=5000;assert.equal(await adapter.verifyIdentity({proof,challenge:fileChallenge}),null);now=2500;
 await writeFile(path,'tampered');assert.equal(await adapter.verifyIdentity({proof,challenge:fileChallenge}),null);
 const delegated=new DatabaseSync(join(home,'thread_history_1.sqlite'));delegated.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run('known-thread','native-delegated-event','delegated-turn',2300,'functionCallOutput',JSON.stringify({type:'functionCallOutput',namespace:'codex_app',name:'send_message_to_thread',output:'<codex_delegation>\n<source_thread_id>approved-sender</source_thread_id>\n<input>delegated-operation delegated-digest</input>\n</codex_delegation>'}),3);delegated.close();
 const delegatedChallenge={operationId:'delegated-operation',digest:'delegated-digest',createdAt:1000,expiresAt:4000,expectedSenderThreadId:'approved-sender'};
 const received=await adapter.verifyIdentity({proof,challenge:delegatedChallenge});assert.equal(received.nativeEvidence.itemId,'native-delegated-event');assert.equal(received.nativeEvidence.senderThreadId,'approved-sender');
 assert.equal(await adapter.verifyIdentity({proof,challenge:{...delegatedChallenge,expectedSenderThreadId:'foreign-sender'}}),null);
 assert.equal(await adapter.verifyIdentity({proof,challenge:{...delegatedChallenge,expectedSenderThreadId:undefined}}),null);
 const dynamic=createLocalCodexIdentity({codexHome:home,now:()=>now});
 assert.equal((await dynamic.inspectThread(proof)).threadId,'known-thread');
 assert.equal((await dynamic.verifyAvailability({binding:{host:'local',...proof},connectionGeneration:8})).status,'available');
 assert.equal(await dynamic.inspectThread({...proof,threadId:'unknown-thread'}),null);
});

async function currentSessionFixture(t){
 const home=await mkdtemp(join(tmpdir(),'ls-current-session-'));t.after(()=>rm(home,{recursive:true,force:true}));
 const directory=join(home,'current-session'),messageDirectory=join(home,'messages'),currentSessionMessageDirectory=join(home,'current-session-delivery');await mkdir(directory);await mkdir(messageDirectory);await mkdir(currentSessionMessageDirectory);
 const state=new DatabaseSync(join(home,'state_5.sqlite'));
 state.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 state.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run('current-thread','project-1','E:\\LayerScene',0,'当前开发聊天');
 state.prepare('INSERT INTO projects VALUES(?,?)').run('project-1','叠境');
 state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('project-1','E:\\LayerScene',0);state.close();
 await writeFile(join(home,'.codex-global-state.json'),'{}');
 const history=new DatabaseSync(join(home,'thread_history_1.sqlite'));
 history.exec('CREATE TABLE thread_items(thread_id TEXT,item_id TEXT,turn_id TEXT,created_at_ms INTEGER,item_type TEXT,item_json TEXT,rollout_ordinal INTEGER)');history.close();
 const path=join(directory,'challenge.txt'),bytes=Buffer.from('当前聊天挑战 operation-current digest-current');await writeFile(path,bytes);
 const challenge={mode:'current-session-open-v1',operationId:'operation-current',digest:'digest-current',createdAt:1000,expiresAt:4000,expectedProject:'project-1',expectedHost:'local',artifact:{path,sha256:createHash('sha256').update(bytes).digest('hex')}};
 const proof={threadId:'current-thread',projectId:'project-1'};
 const item={type:'mcpToolCall',id:'native-call',server:'codex_app',tool:'open_in_codex',status:'completed',arguments:{target:{type:'file',path}},appContext:null,mcpAppUi:null,pluginId:null,readOnlyHint:null,result:{content:[{type:'text',text:JSON.stringify({status:'queued',threadId:'current-thread'})}],structuredContent:null,_meta:null},error:null,durationMs:11};
 let ordinal=0;
 const insert=(value=item,row={})=>{const db=new DatabaseSync(join(home,'thread_history_1.sqlite'));db.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run(row.threadId??'current-thread',row.itemId??'native-call',row.turnId??'native-turn',row.createdAt??2000,row.itemType??'mcpToolCall',JSON.stringify(value),++ordinal);db.close();};
 const adapter=createLocalCodexIdentity({codexHome:home,workspaceRoot:'E:\\LayerScene',allowedThreadIds:['current-thread'],currentSessionDirectory:directory,messageDirectory,currentSessionMessageDirectory,now:()=>2500});
 return {home,directory,messageDirectory,currentSessionMessageDirectory,adapter,challenge,proof,item,insert};
}

test('当前聊天凭精确文件的原生当前面板回执核验，queued 只表示宿主接收请求',async t=>{
 const f=await currentSessionFixture(t);f.insert();
 const verified=await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge});
 assert.equal(verified.threadId,'current-thread');assert.equal(verified.projectId,'project-1');
 assert.equal(verified.operationId,'operation-current');assert.equal(verified.digest,'digest-current');
 assert.deepEqual(verified.nativeEvidence,{source:'local-codex-readonly-index',nativeProjectId:'project-1',itemId:'native-call',callId:'native-call',turnId:'native-turn',receivedAt:2000,eventType:'mcpToolCall',receiptStatus:'queued'});
 assert.equal(JSON.stringify(verified).includes('当前聊天挑战'),false);
 assert.equal(await f.adapter.verifyIdentity({proof:f.proof,challenge:f.challenge}),null);
});

test('当前聊天原生文件请求使用等价 Windows 分隔符时仍核验同一挑战文件',async t=>{
 for(const [name,path]of [['重复反斜杠',value=>value.replaceAll('\\','\\\\')],['正斜杠',value=>value.replaceAll('\\','/')]])await t.test(name,async t=>{
  const f=await currentSessionFixture(t);f.item.arguments.target.path=path(f.challenge.artifact.path);f.insert();
  const verified=await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge});
  assert.equal(verified?.threadId,'current-thread');assert.equal(verified?.nativeEvidence.itemId,'native-call');
 });
});

test('同一挑战存在重复或冲突原生回执时拒绝认定当前聊天',async t=>{
 for(const conflict of [false,true])await t.test(conflict?'冲突线程回执':'重复原生回执',async t=>{
  const f=await currentSessionFixture(t);f.insert();
  const second=structuredClone(f.item);if(conflict)second.result.content[0].text=JSON.stringify({status:'queued',threadId:'foreign-thread'});
  f.insert(second,{itemId:'second-event'});
  assert.equal(await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge}),null);
 });
});

test('原生回执明确错误或结果结构漂移时拒绝当前聊天身份',async t=>{
 const f=await currentSessionFixture(t);f.item.result.isError=true;f.insert();
 assert.equal(await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge}),null);
});

test('当前聊天回执必须具有有限且落在挑战窗口内的原生调用时间',async t=>{
 for(const duration of [-1,3000,'11',null])await t.test(String(duration),async t=>{
  const f=await currentSessionFixture(t);f.item.durationMs=duration;f.insert();
  assert.equal(await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge}),null);
 });
});

test('客户端结果、错线程、显式目标及原生结构漂移不能证明当前聊天',async t=>{
 const cases=[
  ['客户端复制回执',f=>{f.proof.toolResult=f.item.result;f.proof.verified=true;},false],
  ['其他线程原生事件',()=>{},{threadId:'foreign-thread'}],
  ['错结果线程',f=>{f.item.result.content[0].text=JSON.stringify({status:'queued',threadId:'foreign-thread'});}],
  ['显式同线程',f=>{f.item.arguments.threadId='current-thread';}],
  ['显式其他线程',f=>{f.item.arguments.threadId='foreign-thread';}],
  ['错误目标文件',f=>{f.item.arguments.target.path+='-other';}],
  ['不同文件重复分隔符',f=>{f.item.arguments.target.path=(f.challenge.artifact.path+'-other').replaceAll('\\','\\\\');}],
  ['非绝对文件路径',f=>{f.item.arguments.target.path='challenge.txt';}],
  ['非文件目标',f=>{f.item.arguments.target.type='page';}],
  ['缺少原生turn',()=>{},{turnId:''}],
  ['缺少原生call',f=>{delete f.item.id;}],
  ['错误工具',f=>{f.item.tool='send_message_to_thread';}],
  ['错误来源',f=>{f.item.server='client';}],
  ['未完成',f=>{f.item.status='inProgress';}],
  ['原生错误',f=>{f.item.error={message:'failed'};}],
  ['结果冲突',f=>{f.item.result.structuredContent={status:'queued',threadId:'foreign-thread'};}],
  ['未知状态',f=>{f.item.result.content[0].text=JSON.stringify({status:'accepted',threadId:'current-thread'});}],
  ['未知回执字段',f=>{f.item.result.content[0].text=JSON.stringify({status:'queued',threadId:'current-thread',approved:true});}],
  ['未知原生事件结构',f=>{f.item.type='functionCallOutput';}],
  ['回执非JSON',f=>{f.item.result.content[0].text='queued';}],
  ['调用早于挑战',()=>{},{createdAt:900}],
  ['调用晚于挑战',()=>{},{createdAt:4100}],
  ['调用在未来',()=>{},{createdAt:3000}],
 ];
 for(const [name,mutate,row] of cases)await t.test(name,async t=>{
  const f=await currentSessionFixture(t);mutate(f);if(row!==false)f.insert(f.item,row);
  assert.equal(await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge}),null);
 });
});

test('当前聊天核验独立确认项目、宿主、挑战有效期与受限普通文件摘要',async t=>{
 const cases=[
  ['错项目',f=>{f.challenge.expectedProject='foreign-project';}],
  ['错宿主',f=>{f.challenge.expectedHost='foreign-host';}],
  ['错项目宿主',f=>{f.challenge.expectedProject={projectId:'project-1',host:'foreign-host'};}],
  ['未冻结项目',f=>{delete f.challenge.expectedProject;}],
  ['未冻结宿主',f=>{delete f.challenge.expectedHost;}],
  ['非当前挑战模式',f=>{delete f.challenge.mode;}],
  ['过期挑战',f=>{f.challenge.expiresAt=2200;}],
  ['尚未生效',f=>{f.challenge.createdAt=2600;}],
  ['内容变化',async f=>{await writeFile(f.challenge.artifact.path,'changed');}],
  ['摘要变化',f=>{f.challenge.artifact.sha256='a'.repeat(64);}],
  ['普通目录',f=>{f.challenge.artifact.path=f.directory;f.item.arguments.target.path=f.directory;}],
  ['越过挑战目录',async f=>{const path=join(f.home,'outside.txt');await writeFile(path,'current');f.challenge.artifact.path=path;f.item.arguments.target.path=path;}],
  ['原生项目不符',f=>{const db=new DatabaseSync(join(f.home,'state_5.sqlite'));db.prepare('UPDATE threads SET project_id = ?').run('foreign-project');db.close();}],
  ['归档聊天',f=>{const db=new DatabaseSync(join(f.home,'state_5.sqlite'));db.exec('UPDATE threads SET archived = 1');db.close();}],
  ['索引结构漂移',f=>{const db=new DatabaseSync(join(f.home,'thread_history_1.sqlite'));db.exec('ALTER TABLE thread_items RENAME COLUMN turn_id TO changed_turn');db.close();}],
 ];
 for(const [name,mutate] of cases)await t.test(name,async t=>{
  const f=await currentSessionFixture(t);await mutate(f);if(name!=='索引结构漂移')f.insert();
  assert.equal(await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge}),null);
 });
});

test('当前聊天兼容opened回执与一致的结构化回执，分别保留原生事件和调用标识',async t=>{
 const f=await currentSessionFixture(t),receipt={status:'opened',threadId:'current-thread'};
 f.item.result.content[0].text=JSON.stringify(receipt);f.item.result.structuredContent=receipt;f.insert(f.item,{itemId:'native-item-distinct-from-call'});
 const verified=await f.adapter.verifyCurrentSession({proof:f.proof,challenge:f.challenge});
 assert.equal(verified.nativeEvidence.receiptStatus,'opened');assert.equal(verified.nativeEvidence.itemId,'native-item-distinct-from-call');assert.equal(verified.nativeEvidence.callId,'native-call');
});

test('宿主探测跳过同回合不可解析的无关原生命令并核验冻结命令',async t=>{
 const f=await currentSessionFixture(t);f.insert();
 await mkdir(join(f.home,'sessions'));const rollout=join(f.home,'sessions','probe.jsonl');
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));state.exec('ALTER TABLE threads ADD COLUMN rollout_path TEXT');state.prepare('UPDATE threads SET rollout_path = ? WHERE id = ?').run(rollout,f.proof.threadId);state.close();
 const command='approved-probe-command',code='const result=await tools.exec_command({cmd:"approved-probe-command"});text(result.output);',files=[{path:'E:\\LayerScene\\fixture.txt',sha256:'a'.repeat(64),readable:true}];
 const challenge={operationId:'probe-operation',digest:'probe-digest',createdAt:1000,expiresAt:4000,expectedHost:'local',expectedProject:'project-1',currentSessionChallenge:f.challenge,command,code,files};
 const output={operationId:'probe-operation',digest:'probe-digest',files};
 const unrelated={type:'commandExecution',source:'unifiedExecStartup',status:'completed',exitCode:0,command:'"C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe" -Command "unrelated\ncommand"',aggregatedOutput:JSON.stringify(output)};
 const records=[{timestamp:new Date(1800).toISOString(),type:'response_item',payload:{type:'custom_tool_call',name:'exec',call_id:'probe-call',input:code,internal_chat_message_metadata_passthrough:{turn_id:'probe-turn'}}},{timestamp:new Date(2200).toISOString(),type:'response_item',payload:{type:'custom_tool_call_output',call_id:'probe-call',output:[{type:'text',text:JSON.stringify(output)}],internal_chat_message_metadata_passthrough:{turn_id:'probe-turn'}}}];
 await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n'));
 f.insert(unrelated,{itemId:'unrelated-only',turnId:'probe-turn',itemType:'commandExecution'});
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge}),null);
 f.insert({...unrelated,command:'"C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe" -Command '+JSON.stringify(command)},{itemId:'frozen-command',turnId:'probe-turn',itemType:'commandExecution'});
 f.insert(unrelated,{itemId:'later-unrelated-command',turnId:'probe-turn',itemType:'commandExecution',createdAt:2300});
 const verified=await f.adapter.verifyProbe({proof:f.proof,challenge});
 assert.equal(verified?.status,'verified');
 assert.equal(verified?.nativeEvidence.commandItemId,'frozen-command');
});

test('当前聊天宿主探测复核私有原挑战后仍核对实际脚本和关联原生命令输出',async t=>{
 const f=await currentSessionFixture(t);f.insert();
 await mkdir(join(f.home,'sessions'));const rollout=join(f.home,'sessions','probe.jsonl');
 const state=new DatabaseSync(join(f.home,'state_5.sqlite'));state.exec('ALTER TABLE threads ADD COLUMN rollout_path TEXT');state.prepare('UPDATE threads SET rollout_path = ? WHERE id = ?').run(rollout,f.proof.threadId);state.close();
 const command='approved-probe-command',code='const result=await tools.exec_command({cmd:"approved-probe-command"});text(result.output);',files=[{path:'E:\\LayerScene\\fixture.txt',sha256:'a'.repeat(64),readable:true}];
 const challenge={operationId:'probe-operation',digest:'probe-digest',createdAt:1000,expiresAt:4000,expectedHost:'local',expectedProject:'project-1',currentSessionChallenge:f.challenge,command,code,files};
 const output={operationId:'probe-operation',digest:'probe-digest',files};
 f.insert({type:'commandExecution',source:'unifiedExecStartup',status:'completed',exitCode:0,command,aggregatedOutput:JSON.stringify(output)},{itemId:'probe-command',turnId:'probe-turn',itemType:'commandExecution'});
 const records=[{timestamp:new Date(1800).toISOString(),type:'response_item',payload:{type:'custom_tool_call',name:'exec',call_id:'probe-call',input:code,internal_chat_message_metadata_passthrough:{turn_id:'probe-turn'}}},{timestamp:new Date(2200).toISOString(),type:'response_item',payload:{type:'custom_tool_call_output',call_id:'probe-call',output:[{type:'text',text:JSON.stringify(output)}],internal_chat_message_metadata_passthrough:{turn_id:'probe-turn'}}}];
 await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n'));
 assert.equal((await f.adapter.verifyProbe({proof:f.proof,challenge}))?.status,'verified');
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...challenge,currentSessionChallenge:{...f.challenge,digest:'unverified',artifact:{...f.challenge.artifact,sha256:'b'.repeat(64)}}}}),null);
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...challenge,expectedProject:'foreign-project'}}),null);
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...challenge,expectedHost:'foreign-host'}}),null);
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...challenge,command:'unapproved-command'}}),null);
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...challenge,expiresAt:2200}}),null);
 assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...challenge,currentSessionChallenge:undefined}}),null);
 const runnerBytes=Buffer.from('export const protocol="local-runner-v1";'),runner={path:join(f.home,'runner.mjs'),sha256:createHash('sha256').update(runnerBytes).digest('hex')};await writeFile(runner.path,runnerBytes);
 const envelope={requestId:challenge.operationId,targetThreadId:f.proof.threadId,context:{kind:'host-diagnostic'},diagnostic:{operationId:challenge.operationId,digest:challenge.digest,executionProtocol:'local-runner-v1',runner,files:files.map(({path,sha256})=>({path,sha256})),images:[],expiresAt:challenge.expiresAt}},bytes=Buffer.from('LAYERSCENE_REQUEST_JSON\n'+JSON.stringify(envelope));
 const currentDelivery={path:join(f.currentSessionMessageDirectory,'probe-operation.envelope.json'),sha256:createHash('sha256').update(bytes).digest('hex')},legacyDelivery={...currentDelivery,path:join(f.messageDirectory,'probe-operation.envelope.json')};await writeFile(currentDelivery.path,bytes);await writeFile(legacyDelivery.path,bytes);
 const runnerChallenge={...challenge,executionProtocol:'local-runner-v1',runner,images:[],deliveryMessage:currentDelivery};
 await t.test('当前聊天原生探测只使用独立交付目录',async()=>{
  assert.equal((await f.adapter.verifyProbe({proof:f.proof,challenge:runnerChallenge}))?.status,'verified');
  assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...runnerChallenge,deliveryMessage:legacyDelivery}}),null);
 });
 await t.test('当前交付目录未配置时拒绝且不回退消息目录',async()=>{
  const adapter=createLocalCodexIdentity({codexHome:f.home,currentSessionDirectory:f.directory,messageDirectory:f.currentSessionMessageDirectory,now:()=>2500});
  assert.equal(await adapter.verifyProbe({proof:f.proof,challenge:runnerChallenge}),null);
 });
 await t.test('当前交付目录必须为绝对普通目录',async()=>{
  assert.throws(()=>createLocalCodexIdentity({codexHome:f.home,currentSessionMessageDirectory:'relative'}),/绝对目录/);
  const adapter=createLocalCodexIdentity({codexHome:f.home,currentSessionDirectory:f.directory,currentSessionMessageDirectory:currentDelivery.path,now:()=>2500});
  assert.equal(await adapter.verifyProbe({proof:f.proof,challenge:runnerChallenge}),null);
 });
 f.insert({type:'userMessage',content:'LAYERSCENE_REQUEST_FILE_JSON '+legacyDelivery.sha256+' probe-operation'},{itemId:'probe-request',itemType:'userMessage'});
 await t.test('原探测继续只使用原消息目录',async()=>{
  const legacyChallenge={...runnerChallenge,currentSessionChallenge:undefined,deliveryMessage:legacyDelivery};
  assert.equal((await f.adapter.verifyProbe({proof:f.proof,challenge:legacyChallenge}))?.status,'verified');
  assert.equal(await f.adapter.verifyProbe({proof:f.proof,challenge:{...legacyChallenge,deliveryMessage:currentDelivery}}),null);
 });
});
