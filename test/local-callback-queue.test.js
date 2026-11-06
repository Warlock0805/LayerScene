import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createQueueTransport} from '../src/bridge/queue-transport.js';

test('分析、组件与页级收尾的实际队列消息要求领取前检查本机连接并保留平台审批边界',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-callback-queue-'));t.after(()=>rm(root,{recursive:true,force:true}));const peer=join(root,'peer.mjs'),log=join(root,'message.json');
 await writeFile(peer,`import {writeFile} from 'node:fs/promises';const [log,command,flag,threadId,messageFlag,message]=process.argv.slice(2);if(command!=='queue'||flag!=='--thread'||messageFlag!=='--message')process.exit(3);const [instructions,json]=message.split('\\nLAYERSCENE_REQUEST_JSON\\n');await writeFile(log,JSON.stringify({instructions,envelope:JSON.parse(json)}));process.stdout.write('受控消息已接收');`);
 const transport=createQueueTransport({executable:process.execPath,prefixArgs:[peer,log]});
 for(const kind of ['reference-analysis','component-generation','page-closeout']){
  const envelope={requestId:'original-'+kind,targetThreadId:'00000000-0000-0000-0000-000000000152',text:'继续原任务',conversation:{hostId:kind==='component-generation'?'verified-remote-host':'local'},context:{kind,...(kind==='page-closeout'?{}:{workflow:{skillFile:'E:/fixture/workflow/SKILL.md',version:'fixture-v1',fingerprint:'a'.repeat(64)}})},callback:{url:'http://127.0.0.1:4325/original/'+kind,token:'fixture-secret'},executionContract:{protocol:kind==='component-generation'?'component-execution-v1':'planning-execution-v1',maxConcurrency:2}};
  await transport.submit(envelope);const delivered=JSON.parse(await readFile(log,'utf8'));assert.deepEqual(delivered.envelope,envelope);
  assert.match(delivered.instructions,/普通 Node 脚本.*exec_command.*require_escalated/);assert.match(delivered.instructions,/领取前.*GET.*连接检查/);assert.match(delivered.instructions,/EACCES.*不.*平台.*拒绝/);assert.match(delivered.instructions,/明确.*平台.*拒绝.*不得.*换.*通道/);assert.match(delivered.instructions,/领取.*未知.*核对原记录.*不得.*重领/);
  if(kind!=='page-closeout'){assert.match(delivered.instructions,/SKILL\.md.*scripts\/.*\.py.*references\/.*\.md.*sort\(\)/);assert.match(delivered.instructions,/JSON\.stringify\(Object\.fromEntries\(paths\.map\(p=>\[p,manifest\.files\[p\]\]\)\)\)/);assert.match(delivered.instructions,/UTF-8.*SHA-256.*context\.workflow\.fingerprint/);}
  assert.match(delivered.instructions,/source\.host.*Codex.*原生.*hostId/);assert.match(delivered.instructions,/运行时元数据.*envelope\.conversation\.hostId.*一致/);assert.match(delivered.instructions,/不得.*机器名.*hostname.*cwd.*自报/);assert.match(delivered.instructions,/缺失.*不一致.*保留.*结果.*核对/);
  if(kind==='page-closeout'){assert.match(delivered.instructions,/原工程组件制作聊天/);assert.match(delivered.instructions,/result\.pageCloseout.*observationMethod.*sourceReferenceId.*sourceSha256.*pageDigest/);assert.match(delivered.instructions,/新页.*首次.*restoreMissing:true/);assert.match(delivered.instructions,/用户.*撤销.*不得.*自动恢复/);assert.match(delivered.instructions,/context\.targets.*instanceId.*版本/);}
 }
});
