import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createLocalCodexIdentity} from '../../src/editor/local-codex-identity.js';

test('固定宿主探测需原生代码调用、关联实际命令与原生输出一致，回调自报及错误范围不能核验',async t=>{
 const home=await mkdtemp(join(tmpdir(),'ls-native-probe-'));t.after(()=>rm(home,{recursive:true,force:true}));await mkdir(join(home,'sessions'));
 const rollout=join(home,'sessions','known.jsonl'),state=new DatabaseSync(join(home,'state_5.sqlite'));
 state.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT,rollout_path TEXT);CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
 state.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run('known-thread','native-project','E:\\LayerScene',0,'探测聊天',rollout);state.prepare('INSERT INTO projects VALUES(?,?)').run('native-project','工程');state.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('native-project','E:\\LayerScene',0);state.close();await writeFile(join(home,'.codex-global-state.json'),'{}');
 const files=[{path:'E:\\LayerScene\\allowed.txt',sha256:'a'.repeat(64),readable:true}],command='fixed-approved-command',code='const result=await tools.exec_command({cmd:"fixed-approved-command"});text(result.output);',output={operationId:'probe-original',digest:'approved-digest',files};
 const history=new DatabaseSync(join(home,'thread_history_1.sqlite'));history.exec('CREATE TABLE thread_items(thread_id TEXT,item_id TEXT,turn_id TEXT,created_at_ms INTEGER,item_type TEXT,item_json TEXT,rollout_ordinal INTEGER)');
 history.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run('known-thread','native-request','native-turn',1000,'userMessage',JSON.stringify({content:'probe-original approved-digest'}),1);
 const native={type:'commandExecution',id:'native-command',source:'unifiedExecStartup',command:JSON.stringify('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')+' -Command '+JSON.stringify(command),cwd:'E:\\LayerScene',status:'completed',exitCode:0,aggregatedOutput:JSON.stringify(output)};
 history.prepare('INSERT INTO thread_items VALUES(?,?,?,?,?,?,?)').run('known-thread','native-command','native-turn',2000,'commandExecution',JSON.stringify(native),2);history.close();
 const records=[{timestamp:new Date(1800).toISOString(),type:'response_item',payload:{type:'custom_tool_call',name:'exec',call_id:'native-call',input:code+'\n',internal_chat_message_metadata_passthrough:{turn_id:'native-turn'}}},{timestamp:new Date(2200).toISOString(),type:'response_item',payload:{type:'custom_tool_call_output',call_id:'native-call',output:[{type:'input_text',text:JSON.stringify(output)}],internal_chat_message_metadata_passthrough:{turn_id:'native-turn'}}}];
 await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 const adapter=createLocalCodexIdentity({codexHome:home,now:()=>2500}),proof={threadId:'known-thread',projectId:'native-project'},challenge={operationId:'probe-original',digest:'approved-digest',createdAt:900,expiresAt:4000,expectedProject:'native-project',command,code,files};
 const verified=await adapter.verifyProbe({proof,challenge});assert.equal(verified.status,'verified');assert.deepEqual(verified.files,files);assert.equal(verified.nativeEvidence.commandItemId,'native-command');assert.equal(verified.nativeEvidence.callId,'native-call');
 const catalog={operationId:'probe-original',digest:'approved-digest',tools:[{name:'image_gen__imagegen',description:'actual generation contract'},{name:'view_image',description:'actual image reading contract'}]};records[1].payload.output.push({type:'input_text',text:JSON.stringify(catalog)});await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 assert.deepEqual((await adapter.verifyProbe({proof,challenge})).catalog,catalog);
 const reordered={digest:'approved-digest',files:[{readable:true,sha256:'a'.repeat(64),path:'E:\\LayerScene\\allowed.txt'}],operationId:'probe-original'};native.aggregatedOutput=JSON.stringify(reordered);
 const reorderedDb=new DatabaseSync(join(home,'thread_history_1.sqlite'));reorderedDb.prepare('UPDATE thread_items SET item_json = ? WHERE item_id = ?').run(JSON.stringify(native),'native-command');reorderedDb.close();records[1].payload.output[0].text=JSON.stringify(reordered);await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 assert.deepEqual((await adapter.verifyProbe({proof,challenge})).files,files);
 const mixedCommand="Write-Output '限定'; $value='Bearer "+'c'.repeat(64)+"'",mixedCode='const result=await tools.exec_command('+JSON.stringify({cmd:mixedCommand})+');text(result.output);',mixedChallenge={...challenge,command:mixedCommand,code:mixedCode};
 const quoteWord=value=>"'"+value.replaceAll("'","'\"'\"'")+"'";
 const originalNativeCommand=native.command;native.command=JSON.stringify('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')+' -Command '+quoteWord(mixedCommand.replace('c'.repeat(64),'[REDACTED_SECRET]'));records[0].payload.input=mixedCode+'\n';
 const mixedDb=new DatabaseSync(join(home,'thread_history_1.sqlite'));mixedDb.prepare('UPDATE thread_items SET item_json = ? WHERE item_id = ?').run(JSON.stringify(native),'native-command');mixedDb.close();await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');assert.equal((await adapter.verifyProbe({proof,challenge:mixedChallenge})).status,'verified');
 native.command=JSON.stringify('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')+' -Command '+quoteWord(mixedCommand.replace('c'.repeat(64),'d'.repeat(64)));const wrongSecretDb=new DatabaseSync(join(home,'thread_history_1.sqlite'));wrongSecretDb.prepare('UPDATE thread_items SET item_json = ? WHERE item_id = ?').run(JSON.stringify(native),'native-command');wrongSecretDb.close();assert.equal(await adapter.verifyProbe({proof,challenge:mixedChallenge}),null);
 native.command=originalNativeCommand;records[0].payload.input=code+'\n';const resetDb=new DatabaseSync(join(home,'thread_history_1.sqlite'));resetDb.prepare('UPDATE thread_items SET item_json = ? WHERE item_id = ?').run(JSON.stringify(native),'native-command');resetDb.close();await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 const imagePath=files[0].path,imageCode=code+'const viewed0=await tools.view_image({path:'+JSON.stringify(imagePath)+'});image(viewed0.image_url);',imageChallenge={...challenge,code:imageCode,images:[imagePath]};records[0].payload.input=imageCode+'\n';records[1].payload.output.push({type:'input_image',image_url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII='});await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 assert.deepEqual((await adapter.verifyProbe({proof,challenge:imageChallenge})).viewedImages,[imagePath]);
 records[1].payload.output.pop();await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');assert.deepEqual((await adapter.verifyProbe({proof,challenge:imageChallenge})).viewedImages,[]);
 records[0].payload.input=code+'\n';await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 assert.equal(await adapter.verifyProbe({proof,challenge:{...challenge,command:'different-command'}}),null);
 assert.equal(await adapter.verifyProbe({proof,challenge:{...challenge,files:[...files,{path:'E:\\LayerScene\\extra.txt',sha256:'b'.repeat(64)}]}}),null);
 records[1].payload.call_id='foreign-call';await writeFile(rollout,records.map(r=>JSON.stringify(r)).join('\n')+'\n');assert.equal(await adapter.verifyProbe({proof,challenge}),null);
});

test('宿主索引模块不可用时仍能加载适配入口并明确返回未知',async t=>{
 const home=await mkdtemp(join(tmpdir(),'ls-no-sqlite-'));t.after(()=>rm(home,{recursive:true,force:true}));await writeFile(join(home,'.codex-global-state.json'),'{}');
 const source=`import {registerHooks} from 'node:module';registerHooks({resolve(specifier,context,next){if(specifier==='node:sqlite')throw new Error('controlled optional dependency unavailable');return next(specifier,context);}});const {createLocalCodexIdentity}=await import(${JSON.stringify(new URL('../../src/editor/local-codex-identity.js',import.meta.url).href)});const result=await createLocalCodexIdentity({codexHome:${JSON.stringify(home)}}).inspectThread({threadId:'known-thread',projectId:'known-project'});console.log(JSON.stringify({loaded:true,result}));`;
 const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',source]);assert.deepEqual(JSON.parse(stdout),{loaded:true,result:null});
});
