import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createQueueTransport} from '../src/bridge/queue-transport.js';
import {startTestServer} from '../test-support/test-server.js';
import {preparationFeedback} from '../public/editor/business-operation.js';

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

test('独立补审发给原聊天的完成回写示例包含全部真实来源字段',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-archived-review-queue-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const peer=join(root,'peer.mjs'),log=join(root,'received.txt');
 await writeFile(peer,`import {writeFile} from 'node:fs/promises';
const [log,command,threadFlag,threadId,messageFlag,message]=process.argv.slice(2);
if(command!=='queue'||threadFlag!=='--thread'||messageFlag!=='--message')process.exit(3);
await writeFile(log,message);`);
 const transport=createQueueTransport({executable:process.execPath,prefixArgs:[peer,log],messageDirectory:join(root,'private')});
 const envelope={requestId:'archived-review-original',targetThreadId:'00000000-0000-0000-0000-000000000152',
  text:'只审核原候选',context:{kind:'archived-visual-review'},conversation:{hostId:'local'},
  callback:{url:'http://127.0.0.1:4325/api/archived-visual-review-codex/callback/archived-review-original',token:'fixture-secret'}};
 await transport.submit(envelope);

 const pointer=JSON.parse((await readFile(log,'utf8')).split('LAYERSCENE_REQUEST_FILE_JSON\n')[1]);
 const [instructions,delivered]=(await readFile(pointer.path,'utf8')).split('\nLAYERSCENE_REQUEST_JSON\n');
 assert.deepEqual(JSON.parse(delivered),envelope);
 const example=instructions.split('\n').find(line=>line.startsWith('{"requestId":'));
 assert.ok(example,'补审通知需提供首个完成回写的 JSON 示例');
 const event=JSON.parse(example);
 assert.equal(event.status,'completed');
 assert.equal(typeof event.response,'string');
 assert.deepEqual(Object.keys(event.source).sort(),['host','interface','responseId']);
 for(const value of Object.values(event.source))assert.ok(value.trim());
 assert.deepEqual(event.result.canvasReview,{});
 assert.match(instructions,/source\.responseId.*原生.*(?:消息|回执).*ID/);
 assert.match(instructions,/首次.*POST.*source\.host、source\.interface、source\.responseId.*非空/);
});

test('主聊天队列唤醒只携带原请求领取通知，凭据留在私有消息文件并准确返回排队回执',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-main-wake-'));t.after(()=>rm(root,{recursive:true,force:true}));const peer=join(root,'peer.mjs'),log=join(root,'received.json');
 await writeFile(peer,`import {writeFile,readFile} from 'node:fs/promises';const args=process.argv.slice(2),message=args.at(-1),pointer=JSON.parse(message.split('LAYERSCENE_REQUEST_FILE_JSON\\n')[1]),full=await readFile(pointer.path,'utf8'),[instructions,json]=full.split('\\nLAYERSCENE_REQUEST_JSON\\n'),envelope=JSON.parse(json);await writeFile(args[0],JSON.stringify({instructions,envelope,commandMessage:message}));process.stdout.write('queued '+envelope.currentSessionClaim.sessionToken);`);
 const transport=createQueueTransport({executable:process.execPath,prefixArgs:[peer,log],messageDirectory:join(root,'private')}),envelope={requestId:'wake-original',targetThreadId:'00000000-0000-0000-0000-000000000152',text:'处理原请求',context:{kind:'current-session-wake',projectId:'project-1'},currentSessionClaim:{url:'http://127.0.0.1:4325/api/projects/project-1/current-session/claim',operationId:'original-connection',role:'editing',sessionToken:'c'.repeat(64),requestId:'original'}};
 const accepted=await transport.wake(envelope);assert.equal(accepted.accepted,true);assert.equal(accepted.delivery,'queued');assert.equal(JSON.stringify(accepted).includes(envelope.currentSessionClaim.sessionToken),false);
 const received=JSON.parse(await readFile(log,'utf8'));assert.deepEqual(received.envelope,envelope);assert.equal(received.commandMessage.includes(envelope.currentSessionClaim.sessionToken),false);assert.match(received.instructions,/claimGranted=true.*原冻结业务信封/);assert.match(received.instructions,/claimGranted=false.*立即结束/);assert.match(received.instructions,/队列接收不能作为执行证明/);
 const wakeHandoff=/同一原请求.*本次直接 HTTP 响应.*claimGranted=true.*核对交接时仅可读取.*精确 handoff\.path.*核对.*原字节.*handoff\.sha256。交接核验完成后.*instructions\.code.*原诊断.*固定公开代码.*原样调用一次\s*functions\.exec.*其余业务.*原冻结信封.*范围.*资料.*既有批准/;
 assert.match(received.commandMessage,wakeHandoff);
 assert.match(received.commandMessage,/通知指针.*requestId.*唤醒信封顶层.*requestId.*currentSessionClaim\.requestId.*原请求/);
 assert.match(received.commandMessage,/不扫描共享目录/);
 assert.doesNotMatch(received.commandMessage,/只读该指定文件/);
 assert.doesNotMatch(received.instructions,/currentSessionStatus/,'旧消息形状继续支持原领取协议');
 const statusEnvelope={...envelope,requestId:'wake-new-status',currentSessionStatus:{url:'http://127.0.0.1:4325/api/projects/project-1/current-session/request-status?operationId=original-connection&role=editing&requestId=original'}};
 const delivered=await transport.wake(statusEnvelope);const current=JSON.parse(await readFile(log,'utf8'));assert.deepEqual(current.envelope,statusEnvelope);
 assert.deepEqual(delivered.wakeMessage,JSON.parse(current.commandMessage.split('LAYERSCENE_REQUEST_FILE_JSON\n')[1]));
 assert.equal(createHash('sha256').update(await readFile(delivered.wakeMessage.path)).digest('hex'),delivered.wakeMessage.sha256);
 assert.equal(JSON.stringify(delivered).includes(envelope.currentSessionClaim.sessionToken),false);
 assert.match(current.commandMessage,wakeHandoff);
 assert.match(current.instructions,/先对currentSessionStatus\.url.*认证GET/);assert.match(current.instructions,/claimable=true.*继续领取/);assert.match(current.instructions,/claimed.*expired.*unknown.*立即结束.*不POST.*不执行.*不续租.*不重复领取/);
 assert.match(current.instructions,/正文仅为\{operationId:currentSessionClaim.operationId,role:currentSessionClaim.role,requestId:currentSessionClaim.requestId\}/);
 assert.match(current.instructions,/顶层 requestId.*通知编号.*currentSessionClaim\.requestId.*原请求编号.*是两个不同标识/);
 assert.match(current.instructions,/状态查询 URL.*requestId.*currentSessionClaim\.requestId/);
 assert.match(current.instructions,/领取响应含executionInstructions时.*核对原冻结信封后.*一并转交.*实际委派的临时执行者/);
 assert.doesNotMatch(current.instructions,/operation:"execution-claim"|operation:"claim-dispatch"/);
 assert.match(current.instructions,/实际开始仅在原业务协议要求时登记/);
 assert.match(current.instructions,/零图片设计建议.*直接回写完成或失败.*不单独回写开始状态/);
 assert.match(current.commandMessage,/LAYERSCENE_WAKE_CLAIM_CODE\r?\n.*wake-claim-runner.*require_escalated/);
 assert.doesNotMatch(received.commandMessage,/LAYERSCENE_WAKE_CLAIM_CODE/);
 assert.equal(current.commandMessage.includes(envelope.currentSessionClaim.sessionToken),false);assert.equal(JSON.stringify(accepted).includes(envelope.currentSessionClaim.sessionToken),false);
 await transport.wake({...statusEnvelope,handoffAcknowledgement:true});
 const componentWake=JSON.parse(await readFile(log,'utf8')).commandMessage;
 assert.doesNotMatch(componentWake,/visualDelegation|整体视觉稿请求/);
 await transport.wake({...statusEnvelope,handoffAcknowledgement:true,currentSessionClaim:{...statusEnvelope.currentSessionClaim,role:'planning'},
  currentSessionStatus:{url:statusEnvelope.currentSessionStatus.url.replace('role=editing','role=planning')}});
 const visualWake=JSON.parse(await readFile(log,'utf8')).commandMessage;
 assert.match(visualWake,/直接运行下方固定唤醒代码，由脚本核验通知和原信封的摘要及归属/);
 assert.match(visualWake,/直接使用 visualDelegation\.native\.spawn.*收到真实 task_name 后，立即用 visualDelegation\.native\.followup.*原 task_name/);
 assert.match(visualWake,/确认任务已投递给实际执行者后，立即简短回复并结束回合.*不要调用 wait_agent/);
 assert.match(visualWake,/创建执行者的回执只表示准备完成/);
 assert.match(visualWake,/没有上述两个原生协作工具时，原样执行一次 visualDelegation\.code/);
 const preflight={...statusEnvelope,requestId:'wake-probe-new-check',visualPreflight:{visualRequestId:'new-visual-request',expiresAt:Date.parse('2026-11-24T09:08:00.000Z')},
  currentSessionClaim:{...statusEnvelope.currentSessionClaim,requestId:'probe-new-check'},
  currentSessionStatus:{url:statusEnvelope.currentSessionStatus.url.replace('requestId=original','requestId=probe-new-check')}};
 const checked=await transport.wake(preflight),message=JSON.parse(await readFile(log,'utf8')).commandMessage;
 assert.match(message,/生图请求 new-visual-request 的零图片检查编号为 probe-new-check/);
 assert.match(message,/查询本次零图片检查 probe-new-check.*关联生图请求 new-visual-request 仅用于标明归属/);
 assert.doesNotMatch(message,/不是新任务或新增批准/);
 assert.equal(JSON.stringify(checked).includes(envelope.currentSessionClaim.sessionToken),false);
});

test('固定唤醒脚本只向同一回环服务查询状态，可领取时仅提交一次原请求',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-wake-claim-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const runner=new URL('../src/bridge/wake-claim-runner.mjs',import.meta.url),execute=promisify(execFile),path=join(root,'notice.txt');
 const projectId='project-1',threadId='thread-1',requestId='original',token='c'.repeat(64),selectors={operationId:'original-connection',role:'planning',requestId};
 const base='/api/projects/'+projectId+'/current-session',events=[];
 const sessionId='original-session',handoffPath=join(root,'frozen.txt');
 const frozen='LAYERSCENE_REQUEST_JSON\n'+JSON.stringify({requestId,targetThreadId:threadId,context:{kind:'visual-draft',projectId},conversation:{workspaceId:projectId,targetThreadId:threadId,role:'planning'},executionContract:{protocol:'planning-execution-v1'}});
 const sha256=createHash('sha256').update(frozen).digest('hex');await writeFile(handoffPath,frozen);
 const confirmation={receivedAt:'2026-11-20T09:01:00.000Z',expiresAt:'2026-11-20T09:08:00.000Z'};
 let status='waiting',acknowledgement=false,decline=false;
 const {server,origin}=await startTestServer(()=>createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  events.push({method:req.method,path:req.url,authorized:req.headers.authorization==='Bearer '+token,body:Buffer.concat(chunks).toString()});
  res.setHeader('Content-Type','application/json');
  if(status==='denied')res.statusCode=403;
  if(req.url===base+'/acknowledge'){
   if(decline)res.statusCode=409;
   res.end(JSON.stringify(confirmation));return;
  }
  res.end(JSON.stringify(req.method==='GET'?{requestId,sessionId,claimed:status==='claimed',claimable:status==='waiting',status}:{requestId,sessionId,claimGranted:true,handoff:{path:handoffPath,sha256},...(acknowledgement?{acknowledgement:{url:origin+base+'/acknowledge'}}:{})}));
 }));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const notice={requestId:'wake-'+requestId,targetThreadId:threadId,context:{kind:'current-session-wake',projectId},currentSessionStatus:{url:origin+base+'/request-status?'+new URLSearchParams(selectors)},currentSessionClaim:{url:origin+base+'/claim',...selectors,sessionToken:token}};
 async function run(change){
  const value=structuredClone(notice);change?.(value);
  const bytes='LAYERSCENE_REQUEST_JSON\n'+JSON.stringify(value);await writeFile(path,bytes);
  const {stdout}=await execute(process.execPath,[fileURLToPath(runner),path,createHash('sha256').update(bytes).digest('hex'),notice.requestId,threadId],{windowsHide:true});
  assert.equal(stdout.includes(token),false);return JSON.parse(stdout);
 }
 assert.equal((await run()).claimGranted,true);
 assert.deepEqual(events.map(e=>e.method),['GET','POST']);assert.ok(events.every(e=>e.authorized));
 assert.deepEqual(JSON.parse(events[1].body),selectors);
 status='claimed';assert.equal((await run()).claimGranted,false);
 assert.deepEqual(events.map(e=>e.method),['GET','POST','GET']);
 await assert.rejects(run(value=>{value.currentSessionClaim.url='http://127.0.0.1:1'+base+'/claim';}),/唤醒通知本机地址不符/);
 assert.equal(events.length,3);
 status='denied';await assert.rejects(run(),/本机状态查询返回 HTTP 403/);
 assert.deepEqual(events.map(e=>e.method),['GET','POST','GET','GET']);
 status='waiting';acknowledgement=true;events.length=0;
 assert.deepEqual((await run()).handoffConfirmation,confirmation);
 assert.deepEqual(events.map(e=>e.path.split('?')[0]),[base+'/request-status',base+'/claim',base+'/acknowledge']);
 assert.deepEqual(JSON.parse(events[2].body),{...selectors,sessionId,sha256});
 assert.ok(events.every(e=>e.authorized));
 decline=true;events.length=0;await assert.rejects(run(),/本机接收确认返回 HTTP 409/);
 assert.deepEqual(events.map(e=>e.method),['GET','POST','POST']);
 await writeFile(handoffPath,'受控损坏');events.length=0;
 await assert.rejects(run(),/原信封摘要不符/);
 assert.deepEqual(events.map(e=>e.path.split('?')[0]),[base+'/request-status',base+'/claim']);
});

test('主聊天检查等待过久时提示原回执和未提交状态',()=>{
 const preparation={authorizedAt:new Date(1000).toISOString()};
 assert.equal(preparationFeedback(preparation,'生图',30999).delayed,false);
 const waiting=preparationFeedback(preparation,'生图',31000);
 assert.equal(waiting.delayed,true);assert.match(waiting.message,/仍在等待主聊天的检查回执.*需求已保存，生图尚未提交/);
 const received=preparationFeedback({...preparation,operation:{operation:{createdAt:1000,state:'pending-native'}}},'生图',31000);
 assert.match(received.message,/已收到主聊天回执.*核对实际执行记录/);
});

test('首次选择现有主聊天通过私有队列发送精确零图片核验而不授予业务执行权',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-main-select-'));t.after(()=>rm(root,{recursive:true,force:true}));const peer=join(root,'peer.mjs'),log=join(root,'received.json');
 await writeFile(peer,`import {writeFile,readFile} from 'node:fs/promises';const args=process.argv.slice(2),message=args.at(-1),pointer=JSON.parse(message.split('LAYERSCENE_REQUEST_FILE_JSON\\n')[1]),full=await readFile(pointer.path,'utf8'),[instructions,json]=full.split('\\nLAYERSCENE_REQUEST_JSON\\n'),envelope=JSON.parse(json);await writeFile(args[0],JSON.stringify({instructions,envelope,commandMessage:message}));process.stdout.write('queued '+envelope.currentSessionPreparation.completion.token);`);
 const envelope={requestId:'prepare-original',targetThreadId:'00000000-0000-0000-0000-000000000152',text:'核验所选主聊天',context:{kind:'current-session-prepare',projectId:'project-1',imageCalls:0},currentSessionPreparation:{challenge:{artifact:{path:'E:/fixture/challenge.md',sha256:'a'.repeat(64)}},completion:{url:'http://127.0.0.1:4325/api/projects/project-1/current-session/complete',token:'b'.repeat(64),body:{confirmed:true,operationId:'original-selection',role:'editing',threadId:'00000000-0000-0000-0000-000000000152'}}}};
 const accepted=await createQueueTransport({executable:process.execPath,prefixArgs:[peer,log],messageDirectory:join(root,'private')}).submit(envelope);
 assert.equal(JSON.stringify(accepted).includes(envelope.currentSessionPreparation.completion.token),false);
 const received=JSON.parse(await readFile(log,'utf8'));assert.deepEqual(received.envelope,envelope);assert.equal(received.commandMessage.includes(envelope.currentSessionPreparation.completion.token),false);
 assert.match(received.commandMessage,/通知文件的摘要与归属核对通过后，只可再读取并打开.*currentSessionPreparation\.challenge\.artifact\.path.*精确挑战文件.*核对.*artifact\.sha256/);
 assert.match(received.commandMessage,/不扫描共享目录/);
 assert.doesNotMatch(received.commandMessage,/只读该指定文件/);
 assert.doesNotMatch(received.commandMessage,/claimGranted|handoff\.path/);
 assert.match(received.instructions,/workspaceId.*旧文件.*projectId.*context\.projectId/);
 assert.match(received.instructions,/codexProjectId.*challenge\.expectedProject\.projectId/);
 assert.match(received.instructions,/叠境工程编号.*Codex 项目编号.*允许不同/);
 assert.match(received.instructions,/open_in_codex.*challenge\.artifact\.path/);assert.match(received.instructions,/叠境会自动读取 Codex 原生记录.*保存绑定/);assert.match(received.instructions,/业务.*尚未.*批准/);assert.match(received.instructions,/不创建.*聊天/);
 assert.doesNotMatch(received.instructions,/completion\.token|认证 POST|核对原绑定/);
});
