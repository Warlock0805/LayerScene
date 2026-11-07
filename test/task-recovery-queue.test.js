import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createQueueTransport} from '../src/bridge/queue-transport.js';

test('恢复核对队列要求原生证明并沿唯一直接回执接续同一原owner',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'ls-recovery-queue-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const peer=join(directory,'peer.mjs'),log=join(directory,'message.json');
 await writeFile(peer,`import {readFile,writeFile} from 'node:fs/promises';const [log,command,flag,thread,option,raw]=process.argv.slice(2);if(command!=='queue'||flag!=='--thread'||option!=='--message')process.exit(4);let message=raw;if(raw.includes('LAYERSCENE_REQUEST_FILE_JSON')){const f=JSON.parse(raw.split('LAYERSCENE_REQUEST_FILE_JSON\\n')[1]);message=await readFile(f.path,'utf8');}await writeFile(log,JSON.stringify({thread,message}));process.stdout.write('controlled-readonly-queued');`);
 const transport=createQueueTransport({executable:process.execPath,prefixArgs:[peer,log],messageDirectory:directory});
 await transport.submit({requestId:'original-recovery-probe',targetThreadId:'original-thread',executionContract:{protocol:'component-image-coordination-v1'},execution:{executorId:'/root/original-image'},context:{kind:'component-generation-resume',originalRequestId:'original',taskId:'original-task',recoveryProbe:{operationId:'recovery-operation',digest:'a'.repeat(64),original:{executorId:'/root/original-image',runId:'original-run'}}},callback:{url:'http://127.0.0.1:1/original-callback',token:'controlled-private-token'}});
 const value=JSON.parse(await readFile(log,'utf8'));assert.equal(value.thread,'original-thread');assert.match(value.message,/实际直接调用collaboration\.list_agents/);assert.match(value.message,/execution-reconcile/);assert.match(value.message,/codex_app\.read_thread/);assert.match(value.message,/原spawn\/父子关系/);assert.match(value.message,/reverificationRequired/);assert.match(value.message,/continuation\.challenge/);assert.match(value.message,/只有直接HTTP200的application\.ownerContinuation存在/);assert.match(value.message,/collaboration\.followup_task/);assert.match(value.message,/不改通道重发/);assert.doesNotMatch(value.message,/codex_app\.send_message_to_thread|首次派发由|用collaboration\.spawn_agent创建|execution-claim/);
});
