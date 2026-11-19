import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,writeFile,unlink,link,symlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createCurrentSessionDelivery} from '../../src/bridge/current-session-delivery.js';
import {diagnosticRunner,diagnosticProtocol} from '../../src/bridge/diagnostic-loader.js';

const scope = {projectId:'project-1',bindingId:'binding-1',threadId:'thread-1',hostId:'host-1',role:'editing'};
const envelope = (requestId='request-1') => ({requestId,targetThreadId:'thread-1',conversation:{bindingGeneration:'binding-1',targetThreadId:'thread-1',hostId:'host-1',role:'editing'},text:'原始制作请求',context:{projectId:'project-1',kind:'component-generation'},callback:{url:'http://127.0.0.1:4325/api/callback/request-1',token:'original-callback-secret'}});
const parseHandoff=text=>JSON.parse(text.slice('LAYERSCENE_REQUEST_JSON\n'.length));
async function setup() {
 await mkdir('.scratch/current-session-delivery-tests',{recursive:true});
 const directory=await mkdtemp(join(process.cwd(),'.scratch/current-session-delivery-tests/run-'));
 const queued=[];
 const transport={async submit(input){queued.push(input);return {accepted:true,delivery:'queued'};}};
 let time=1000;
 const options={directory,transport,now:()=>time};
 return {directory,queued,options,adapter:createCurrentSessionDelivery(options),setTime(value){time=value;}};
}

test('已核验当前聊天只领取原冻结信封和原 callback，重复提交不进入旧队列',async()=>{
 const {adapter,queued}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 const first=await adapter.submit(envelope());
 assert.equal(first.accepted,true);
 assert.equal(first.delivery,'direct');
 assert.deepEqual(await adapter.submit(envelope()),first);
 assert.deepEqual(queued,[]);
 const claimed=await adapter.claim({sessionId:session.sessionId,token:session.token,requestId:'request-1'});
 assert.equal(claimed.claimGranted,true);
 assert.deepEqual(parseHandoff(await readFile(claimed.handoff.path,'utf8')),envelope());
 assert.deepEqual(await adapter.claim({sessionId:session.sessionId,token:session.token,requestId:'request-1'}),{...claimed,claimGranted:false});
});

test('当前聊天诊断交付沿固定 runner 提供安全代码，重启保留同一冻结交接',async()=>{
 const {adapter,options,queued}=await setup();
 const session=await adapter.register({operationId:'verify-diagnostic',scope,expiresAt:5000});
 const input={...envelope('diagnostic-1'),context:{projectId:scope.projectId,kind:'host-diagnostic'},diagnostic:{operationId:'diagnostic-1',digest:'frozen-digest',expiresAt:5000,images:[],files:[]}};
 const accepted=await adapter.submit(input);
 assert.equal(accepted.delivery,'direct');
 assert.equal(accepted.diagnosticMessage.executionProtocol,diagnosticProtocol);
 assert.equal(JSON.stringify(accepted).includes(input.callback.token),false);
 assert.equal(JSON.stringify(accepted).includes(input.callback.url),false);
 assert.match(accepted.diagnosticMessage.code,/tools.exec_command/);
 const claim=await adapter.claim({sessionId:session.sessionId,token:session.token,requestId:input.requestId});
 assert.deepEqual(claim.handoff,{path:accepted.diagnosticMessage.path,sha256:accepted.diagnosticMessage.sha256});
 const bytes=await readFile(claim.handoff.path,'utf8');
 assert.ok(bytes.startsWith('LAYERSCENE_REQUEST_JSON\n'));
 assert.deepEqual(parseHandoff(bytes),{...input,diagnostic:{...input.diagnostic,runner:await diagnosticRunner(),executionProtocol:diagnosticProtocol}});
 assert.deepEqual(await createCurrentSessionDelivery(options).submit(input),accepted);
 assert.deepEqual(queued,[]);
});

test('注册幂等保留原范围和有效期，凭据只在首次发放',async()=>{
 const {adapter,options,directory,setTime}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 const repeated=await createCurrentSessionDelivery(options).register({operationId:'verify-1',scope,expiresAt:9000});
 assert.deepEqual(repeated,{sessionId:session.sessionId,operationId:'verify-1',scope,expiresAt:5000,createdAt:1000});
 assert.equal((await readFile(join(directory,'registry.json'),'utf8')).includes(session.token),false);
 await assert.rejects(adapter.register({operationId:'verify-1',scope:{...scope,threadId:'other'},expiresAt:5000}),/其他范围/);
 await assert.rejects(adapter.register({operationId:'verify-other',scope:{...scope,projectId:'other'},expiresAt:5000}),/范围/);
 setTime(6000);
 assert.deepEqual(await adapter.register({operationId:'verify-1',scope,expiresAt:5000}),repeated);
});

test('并发提交与跨实例领取只产生一个冻结文件和一次领取许可，重启保持原结果',async()=>{
 const {adapter,options,directory,queued}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 const restarted=createCurrentSessionDelivery(options);
 const receipts=await Promise.all([adapter.submit(envelope()),restarted.submit(envelope())]);
 assert.deepEqual(receipts[0],receipts[1]);
 const claims=await Promise.all(Array.from({length:8},(_,i)=>(i%2?adapter:restarted).claim({sessionId:session.sessionId,token:session.token,requestId:'request-1'})));
 assert.equal(claims.filter(result=>result.claimGranted).length,1);
 for(const claim of claims)assert.deepEqual(claim.handoff,claims[0].handoff);
 assert.equal(createHash('sha256').update(await readFile(claims[0].handoff.path)).digest('hex'),claims[0].handoff.sha256);
 assert.deepEqual((await readdir(directory)).filter(name=>name.endsWith('.envelope.json')),['request-1.envelope.json']);
 assert.equal((await createCurrentSessionDelivery(options).claim({sessionId:session.sessionId,token:session.token,requestId:'request-1'})).claimGranted,false);
 assert.deepEqual(queued,[]);
});

test('未注册绑定保留原队列；注册后原请求仍沿原队列，新请求才走直接交付',async()=>{
 const {adapter,options,queued}=await setup();
 const original=envelope('queue-1');
 assert.deepEqual(await adapter.submit(original),{accepted:true,delivery:'queued'});
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 assert.deepEqual(await createCurrentSessionDelivery(options).submit(original),{accepted:true,delivery:'queued'});
 await assert.rejects(adapter.claim({sessionId:session.sessionId,token:session.token,requestId:original.requestId}),/不属于/);
 assert.equal((await adapter.submit(envelope('direct-1'))).delivery,'direct');
 assert.deepEqual(queued,[original]);
});

test('原队列接收结果未知时保存原路由，注册会话或重启均不重新派发',async()=>{
 const {directory,options}=await setup();
 const sent=[];
 const failing={...options,transport:{async submit(input){sent.push(input);throw new Error('受控队列响应中断');}}};
 const adapter=createCurrentSessionDelivery(failing);
 await assert.rejects(adapter.submit(envelope()),/响应中断/);
 await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await assert.rejects(createCurrentSessionDelivery({...failing,directory}).submit(envelope()),/待核对/);
 assert.equal(sent.length,1);
 const state=await adapter.inspect();
 assert.deepEqual(state.deliveries,[{requestId:'request-1',delivery:'queue',sessionId:null,status:'unknown',claimed:false}]);
});

test('旧版直接交付的整体视觉稿沿用原冻结信封和原领取响应',async()=>{
 const {adapter,options,directory}=await setup();
 const scopeForVisual={...scope,role:'planning'};
 const session=await adapter.register({operationId:'verify-1',scope:scopeForVisual,expiresAt:5000});
 const original=envelope('old-visual');
 original.context.kind='visual-draft';
 original.conversation.role='planning';
 original.executionContract={protocol:'planning-execution-v1',maxConcurrency:2,owner:'project-planning-conversation'};
 const receipt=await adapter.submit(original);
 const registry=join(directory,'registry.json'),legacy=JSON.parse(await readFile(registry,'utf8'));
 delete legacy.routes[0].executionProtocol;
 await writeFile(registry,JSON.stringify(legacy));
 const originalFile=join(directory,'old-visual.envelope.json'),bytes=await readFile(originalFile);
 const restarted=createCurrentSessionDelivery(options);
 assert.deepEqual(await restarted.submit(original),receipt);
 const granted=await restarted.claim({sessionId:session.sessionId,token:session.token,requestId:original.requestId});
 assert.deepEqual(granted,{sessionId:session.sessionId,requestId:original.requestId,claimGranted:true,
  handoff:{path:originalFile,sha256:createHash('sha256').update(bytes).digest('hex')}});
 assert.deepEqual(await readFile(originalFile),bytes);
});

test('错工程、绑定目标、职责、令牌、过期及信封重放拒绝且不降级到队列',async()=>{
 const {adapter,options,queued,setTime}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 const wrong=[
  {...envelope(),context:{projectId:'wrong'}},
  {...envelope(),targetThreadId:'wrong'},
  {...envelope(),conversation:{...envelope().conversation,targetThreadId:'wrong'}},
  {...envelope(),conversation:{...envelope().conversation,hostId:'wrong'}},
  {...envelope(),conversation:{...envelope().conversation,role:'planning'}},
 ];
 for(const input of wrong)await assert.rejects(adapter.submit(input),/范围不匹配/);
 await adapter.submit(envelope());
 await assert.rejects(adapter.submit({...envelope(),text:'不同输入'}),/不同信封/);
 await assert.rejects(adapter.claim({sessionId:session.sessionId,token:'0'.repeat(64),requestId:'request-1'}),/凭据无效/);
 await assert.rejects(adapter.claim({sessionId:'unknown',token:session.token,requestId:'request-1'}),/凭据无效/);
 const other=await adapter.register({operationId:'verify-other',scope:{...scope,bindingId:'other-binding',threadId:'other-thread'},expiresAt:5000});
 await assert.rejects(adapter.claim({sessionId:other.sessionId,token:other.token,requestId:'request-1'}),/不属于/);
 setTime(5000);
 await assert.rejects(adapter.submit(envelope('late-1')),/过期/);
 await assert.rejects(createCurrentSessionDelivery(options).submit(envelope()),/过期/);
 await assert.rejects(adapter.claim({sessionId:session.sessionId,token:session.token,requestId:'request-1'}),/过期/);
 assert.deepEqual(queued,[]);
});

test('安全摘要不包含 token、callback、正文、交接文件路径或诊断执行代码',async()=>{
 const {adapter}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await adapter.submit(envelope());
 const summary=await adapter.inspect({sessionId:session.sessionId,requestId:'request-1'});
 assert.equal(summary.sessions.length,1);
 assert.deepEqual(summary.deliveries,[{requestId:'request-1',delivery:'direct',sessionId:session.sessionId,status:'accepted',claimed:false}]);
 for(const secret of [session.token,'tokenDigest','callback','original-callback-secret','原始制作请求','.envelope.json','diagnosticMessage'])assert.equal(JSON.stringify(summary).includes(secret),false);
});

test('领取拒绝调用者提供文件路径和非原请求选择器',async()=>{
 const {adapter}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await adapter.submit(envelope());
 const claim={sessionId:session.sessionId,token:session.token,requestId:'request-1'};
 for(const invalid of [{...claim,path:'E:/unrelated.json'},{...claim,handoff:{path:'E:/unrelated.json'}},{...claim,requestId:'../request-1'},{...claim,sessionId:'../session'}])await assert.rejects(adapter.claim(invalid),/无效/);
 assert.equal((await adapter.claim(claim)).claimGranted,true);
});

function claimInChild(directory,input,{releaseBeforeRead=false}={}){
 const code=`
  import fs from 'node:fs/promises';
  import {syncBuiltinESMExports} from 'node:module';
  import {join} from 'node:path';
  import {createCurrentSessionDelivery} from ${JSON.stringify(new URL('../../src/bridge/current-session-delivery.js',import.meta.url).href)};
  const directory=process.env.LS_TEST_DIRECTORY;
  let simulated=false;
  if(process.env.LS_TEST_RELEASE_LOCK==='1'){
   const mkdir=fs.mkdir,lock=join(directory,'.transaction-lock');
   fs.mkdir=async(path,options)=>{
    if(path!==lock||simulated)return mkdir(path,options);
    simulated=true;
    await mkdir(path,options);
    try{return await mkdir(path,options);}
    finally{await fs.rmdir(path);}
   };
   syncBuiltinESMExports();
  }
  const adapter=createCurrentSessionDelivery({directory,now:()=>1000});
  const claim=await adapter.claim(JSON.parse(process.env.LS_TEST_CLAIM));
  console.log(JSON.stringify({claim,simulated}));
 `;
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--input-type=module','-e',code],{windowsHide:true,env:{...process.env,LS_TEST_DIRECTORY:directory,LS_TEST_CLAIM:JSON.stringify(input),LS_TEST_RELEASE_LOCK:releaseBeforeRead?'1':'0'},stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>stderr+=data);child.once('error',reject);child.once('close',status=>status===0?resolve(JSON.parse(stdout)):reject(new Error(stderr)));
 });
}

test('领取碰到另一进程释放锁的瞬间，仍能取得原请求的唯一许可',async()=>{
 const {adapter,directory}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await adapter.submit(envelope());
 const input={sessionId:session.sessionId,token:session.token,requestId:'request-1'};
 const {claim,simulated}=await claimInChild(directory,input,{releaseBeforeRead:true});
 assert.equal(claim.claimGranted,true);
 assert.equal((await adapter.claim(input)).claimGranted,false);
 assert.equal(simulated,true);
});

test('独立 Node 进程并发领取同一原请求时仅一次获得许可',async()=>{
 const {adapter,directory}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await adapter.submit(envelope());
 const input={sessionId:session.sessionId,token:session.token,requestId:'request-1'};
 const run=async()=>(await claimInChild(directory,input)).claim;
 const claims=await Promise.all([run(),run(),run()]);
 assert.equal(claims.filter(claim=>claim.claimGranted).length,1);
 assert.deepEqual(claims.map(claim=>claim.handoff),Array(3).fill(claims[0].handoff));
});

test('交接文件被替换或改写时拒绝领取，恢复原文件后仍保留一次领取',async()=>{
 const {adapter,directory,queued}=await setup();
 const session=await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await adapter.submit(envelope());
 const path=join(directory,'request-1.envelope.json'),bytes=await readFile(path);
 const claim={sessionId:session.sessionId,token:session.token,requestId:'request-1'};
 await writeFile(path,'LAYERSCENE_REQUEST_JSON\n{"callback":{"token":"tampered"}}');
 await assert.rejects(adapter.claim(claim),/摘要不匹配/);
 await writeFile(path,bytes);
 const alias=join(directory,'linked-envelope.json');await link(path,alias);
 await assert.rejects(adapter.claim(claim),/独立普通文件/);
 await unlink(alias);
 assert.equal((await adapter.claim(claim)).claimGranted,true);
 assert.deepEqual(queued,[]);
});

test('直接交付拒绝目录链接和任意文件路径标识',async()=>{
 const {directory,options,adapter,queued}=await setup();
 const alias=directory+'-junction';
 await symlink(directory,alias,process.platform==='win32'?'junction':'dir');
 await assert.rejects(createCurrentSessionDelivery({...options,directory:alias}).register({operationId:'verify-1',scope,expiresAt:5000}),/普通目录/);
 await assert.rejects(adapter.register({operationId:'../operation',scope,expiresAt:5000}),/无效/);
 await adapter.register({operationId:'verify-1',scope,expiresAt:5000});
 await assert.rejects(adapter.submit(envelope('../outside')),/无效/);
 await assert.rejects(adapter.inspect({sessionId:'../session'}),/无效/);
 assert.deepEqual(queued,[]);
});
