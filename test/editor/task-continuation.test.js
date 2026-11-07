import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,mkdir,rmdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

// 只使用受控外部委派回执，不启动模型、图片工具或产品服务。
async function fixture(t,{verifyTaskRecovery=async()=>null,timeoutMs=600000,maxCalls=1,clientOptions={}}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-task-continuation-')),envelopes=[];let service=new ProjectService(root),server,origin,token;
 async function start(){({server,origin}=await startTestServer(()=>createEditorServer({root,service,clientOptions:{privateDirectory:join(root,'.client-connection'),...clientOptions},codex:{routing:false,componentExecution:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs,verifyTaskRecovery,transport:{async submit(e){envelopes.push(e);return {};}}}})));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 const close=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true,maxRetries:5});});
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'恢复原执行记录',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),uploaded=await planning.upload(p.id,{name:'原图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控清单',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整独立底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 await planning.approve(p.id,{digest:planning.state(p.id).draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls,stopCondition:'合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value,requestId='original-continuation';
 assert.equal((await call('/api/component-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控原任务，零图片调用',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:planning.state(p.id).approvals[0].id,componentId:'C01',maxCalls}},{'x-layerscene-session':binding.sessionToken})).status,202);
 const e=envelopes[0],base='/api/projects/'+p.id;
 const callback=(result,status='running',extra={})=>call('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=async()=>{assert.equal((await callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'/root/controlled-original-owner'},evidence:'受控外部委派夹具，非真实模型执行'}})).status,200);assert.equal((await callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:e.context.imageCoordinationId,evidence:'受控原执行开始夹具'})).status,200);};
 let operation=0;
 const op=(name,args={})=>callback({taskId:e.context.id,operationId:'controlled-'+(++operation),operation:name,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:e.context.imageCoordinationId});
 return {p,e,base,call,envelopes,callback,claim,op,png,get service(){return service;},get origin(){return origin;},async restart(){await close();service=new ProjectService(root);await service.open(p.id);await start();}};
}

async function candidateFixture(t,options={}){
 const f=await fixture(t,{...options,verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'original-owner-completed'}})});await f.claim();
 const reference=await f.op('reference',{box:[0,0,80,80]});assert.equal(reference.status,200,JSON.stringify(reference.value));
 const ids=['subject','geometry','appearance','details','exclusions','completion','effects'],identity={...reference.value.application.authority,observation:{status:'observed',location:'受控独立主体观察，非真实模型验收',reference_sha256:reference.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,'受控完整独立主体，排除相邻组件及普通文字'])),effects_kind:'none'};
 assert.equal((await f.op('initialize',{identity,fallback:{background:'black',reason:'受控浅色主体在黑底边缘清晰'}})).status,200);
 const work=(await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}})).value.application.work;
 assert.ok(work);
 assert.equal((await f.op('return-blocked',{attempt_id:work.attempt_id,phase:work.phase,code:'blocked_save_failed',evidence:'受控原返回暂未保存'})).status,200);
 const raw={image_url:'data:image/png;base64,'+f.png.toString('base64')},sha=v=>createHash('sha256').update(v).digest('hex');await writeFile(work.rawResultPath,JSON.stringify(raw));
 assert.equal((await f.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(f.png),forwarded:true})).status,200);
 const reconcile=async()=>{const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;return f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}});};
 return Object.assign(f,{work,reconcile});
}

test('原保存阻塞已解决且候选已核对后，零剩余额度仍可唯一接续原owner审核',async t=>{
 const f=await candidateFixture(t);await f.restart();
 const r=await f.reconcile();assert.equal(r.status,200,JSON.stringify(r.value));
 const task=f.service.current(f.p.id).componentGeneration.tasks[0];
 assert.equal(r.value.application.resumeGranted,true,JSON.stringify({candidate:task.candidate,status:task.status,recovery:task.recovery,receipt:task.events.findLast(e=>e.rawResultSha256)}));assert.equal(r.value.application.ownerContinuation.imageCallsAuthorized,false);
 assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].remainingCalls,0);
 assert.equal((await f.reconcile()).value.application.ownerContinuation,undefined);
});

test('已知候选恢复先保持未知，原有效审核解除对应未知后按原批准预留下一阶段',async t=>{
 const f=await candidateFixture(t,{maxCalls:2});assert.equal((await f.callback(undefined,'unknown',{error:'原主聊天执行结束状态尚待核对'})).status,200);await f.restart();
 const r=await f.reconcile();assert.equal(r.status,200);assert.equal(r.value.application.resumeGranted,true,JSON.stringify(r.value.application.continuation));
 assert.equal(r.value.application.ownerContinuation.scope,'candidate-review');assert.equal(r.value.application.ownerContinuation.attemptId,f.work.attempt_id);
 assert.equal(r.value.status,'unknown');assert.equal((await f.op('inspect')).value.status,'unknown');
 assert.equal((await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}})).status,409);
 const rejected=await f.op('reject-reviewed',{component_id:'C01',phase:f.work.phase,attempt_id:f.work.attempt_id,candidate_sha256:createHash('sha256').update(f.png).digest('hex'),reason:'受控候选边框确实缺失',review:{content_status:'fail',details:'受控外部观察夹具质量失败'}});assert.equal(rejected.status,200);assert.equal(rejected.value.status,'running');
 await f.restart();const advanced=await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}});assert.equal(advanced.status,200,JSON.stringify(advanced.value.application));assert.equal(advanced.value.application.dispatchGranted,true);assert.equal(advanced.value.application.work.phase,'solid');assert.notEqual(advanced.value.application.work.attempt_id,f.work.attempt_id);
 const task=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(task.remainingCalls,0);assert.equal(task.budget.usedCalls,1);assert.equal(task.budget.reservedCalls,1);
 assert.equal((await f.callback(undefined,'unknown',{error:'后续新attempt实际返回未知'})).status,200);
 const oldReview=f.service.current(f.p.id).componentGeneration.tasks[0].events.findLast(e=>e.input.operation==='reject-reviewed').input;
 assert.equal((await f.callback(oldReview)).value.status,'unknown','旧候选审核重放不能解除后续attempt未知');
});

test('同owner已知候选过期锁只经真实completed核对授权后由原callback官方恢复',async t=>{
 const f=await candidateFixture(t,{maxCalls:2}),task=f.service.current(f.p.id).componentGeneration.tasks[0],directory=join(f.service.directory(f.p.id),'generation',task.id,'workflow'),paths=[join(directory,'.workflow.lock'),join(directory,'stages','C01','direct','.workflow.lock')];
 const originals=await Promise.all(paths.map(async path=>{const lock=JSON.parse(await readFile(path,'utf8'));await writeFile(path,JSON.stringify({...lock,lease_until:1}));return {path,lock,bytes:await readFile(path)};}));
 await f.restart();
 assert.equal((await f.op('resume',{executor_ended:true,evidence:'自报旧执行者结束，尚无真实核对'})).status,409);
 const r=await f.reconcile();assert.equal(r.status,200);assert.equal(r.value.application.resumeGranted,true,JSON.stringify(r.value.application.continuation));assert.equal(r.value.application.ownerContinuation.requiresResume,true);
 for(const item of originals)assert.deepEqual(await readFile(item.path),item.bytes,'核对本身不写原锁');
 const operationId=r.value.application.continuation.operationId;
 assert.equal((await f.op('resume',{executor_ended:true,evidence:'受控真实完成核对',recovery_operation_id:'wrong-challenge'})).status,409);
 const resumed=await f.op('resume',{executor_ended:true,evidence:'受控真实completed及原候选完整核对',recovery_operation_id:operationId});assert.equal(resumed.status,200,JSON.stringify(resumed.value.application));assert.equal(resumed.value.application.dispatchGranted,false);
 for(const item of originals){const lock=JSON.parse(await readFile(item.path,'utf8'));assert.equal(lock.owner,item.lock.owner);assert.equal(lock.run_id,item.lock.run_id);assert.ok(lock.lease_until>Date.now()/1000);}
 assert.deepEqual(await readFile(task.candidate.candidate_path),f.png);
 const rejected=await f.op('reject-reviewed',{component_id:'C01',phase:f.work.phase,attempt_id:f.work.attempt_id,candidate_sha256:createHash('sha256').update(f.png).digest('hex'),reason:'受控候选边框缺失',review:{content_status:'fail',details:'受控独立观察夹具审核失败'}});assert.equal(rejected.status,200);
 assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].budget.usedCalls,1);
 const next=await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}});assert.equal(next.status,200,JSON.stringify(next.value));assert.equal(next.value.application.dispatchGranted,true);assert.equal(next.value.application.work.phase,'solid');
 assert.equal((await f.op('pause')).status,200);
 const paused=await readFile(join(directory,'workflow-paused.json'));
 assert.equal((await f.op('resume',{executor_ended:true,evidence:'迟到原恢复授权',recovery_operation_id:operationId})).status,409);
 assert.deepEqual(await readFile(join(directory,'workflow-paused.json')),paused);
});

test('已替换的原候选经completed核对恢复过期原锁并审核到原版本，旧范围继续冻结',async t=>{
 const f=await candidateFixture(t,{maxCalls:2}),task=f.service.current(f.p.id).componentGeneration.tasks[0];
 assert.equal((await f.call(f.base+'/direction-replacements',{operationId:'replace-before-original-review',intent:'replace',confirmed:true,requirements:'采用新的按钮方向，保留原返回',targets:[{requestId:f.e.requestId}]})).status,200);
 const directory=join(f.service.directory(f.p.id),'generation',task.id,'workflow'),paths=[join(directory,'.workflow.lock'),join(directory,'stages','C01','direct','.workflow.lock')];
 const locks=await Promise.all(paths.map(async path=>{const lock=JSON.parse(await readFile(path,'utf8'));await writeFile(path,JSON.stringify({...lock,lease_until:1}));return {path,lock,bytes:await readFile(path)};}));
 await f.restart();const checked=await f.reconcile();assert.equal(checked.status,200);
 assert.equal(checked.value.application.resumeGranted,true,'替换范围仍允许同owner恢复原候选所需锁');
 assert.equal(checked.value.application.ownerContinuation.scope,'candidate-review');
 assert.equal(checked.value.application.ownerContinuation.imageCallsAuthorized,false);
 for(const item of locks)assert.deepEqual(await readFile(item.path),item.bytes);
 assert.equal((await f.op('resume',{executor_ended:true,evidence:'未绑定本次核对'})).status,409);
 assert.equal((await f.op('resume',checked.value.application.ownerContinuation.resumeArguments)).status,200);
 for(const item of locks){const lock=JSON.parse(await readFile(item.path,'utf8'));assert.equal(lock.owner,item.lock.owner);assert.equal(lock.run_id,item.lock.run_id);}
 assert.equal((await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}})).status,409);
 const ids=['subject','geometry','appearance','details','exclusions','completion','effects'],sha=v=>createHash('sha256').update(v).digest('hex');
 const reviewed=await f.op('commit-reviewed',{component_id:'C01',phase:f.work.phase,attempt_id:f.work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控独立观察，非真实视觉验收',candidate_sha256:sha(f.png),identity_sha256:task.identitySha256,checks:Object.fromEntries(ids.map(id=>[id,{status:'pass',observed:'受控独立预期相符'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控原图边缘透明观察'}]))},output:{mode:'透明PNG',status:'pass',details:'受控旧返回输出完整，符合原冻结透明PNG规格'}}});
 assert.equal(reviewed.status,200,JSON.stringify(reviewed.value));assert.equal(!!reviewed.value.application.authority.error,false,JSON.stringify(reviewed.value.application));
 const delivered=await f.callback({taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:f.e.context.imageCoordinationId},'completed',{response:'原候选审核归档',source:{host:'controlled',interface:'test',responseId:f.e.requestId}});
 assert.equal(delivered.status,200,JSON.stringify(delivered.value));assert.equal(delivered.value.application.status,'delivered');
 const p=(await f.call(f.base)).value;assert.equal(p.pages[0].instances.length,0);assert.equal(p.componentGeneration.tasks[0].deliveredVersionId,delivered.value.application.versionId);
 const terminal=await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}});assert.equal(terminal.status,200);assert.equal(terminal.value.application?.dispatchGranted===true,false);assert.equal(terminal.value.application?.work,undefined);
 assert.equal((await f.call(f.base+'/image-coordination/capacity')).value.occupied.length,0);
 assert.deepEqual(await readFile(task.candidate.candidate_path),f.png);
 const history=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(history.state,'completed');assert.equal(history.nextAction,'view_result');assert.match(history.continuation.message,/原锁已过期/);
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');
 const card=page.$('#task-recovery-current-records').children[0],visible=node=>node.tagName==='DETAILS'&&!node.open?'':[node.textContent,...node.children.map(visible)].join(' ');
 assert.doesNotMatch(visible(card),/原锁已过期|等待同一 owner|下一安全动作：核对原记录并确认下一步/);
 const originalState=page.$('#task-recovery-resume-state-'+f.e.requestId);assert.equal(originalState.parentElement.tagName,'DETAILS');assert.match(originalState.textContent,/原锁已过期/);assert.equal(page.$('#task-recovery-resume-'+f.e.requestId),null);originalState.parentElement.open=true;assert.match(visible(card),/历史恢复核对.*原锁已过期/);assert.match(visible(card),/历史核对动作/);
 await page.click('#task-recovery-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.deepEqual((await f.call(f.base+'/task-recovery')).value.tasks[0].continuation,history.continuation);
});

test('已知候选的原锁缺失或身份不符时保持阻塞，不把完成证明当作接管许可',async t=>{
 const f=await candidateFixture(t),task=f.service.current(f.p.id).componentGeneration.tasks[0],path=join(f.service.directory(f.p.id),'generation',task.id,'workflow','.workflow.lock'),bytes=await readFile(path),lock=JSON.parse(bytes);
 for(const replacement of [null,{...lock,owner:'different-owner'},{...lock,run_id:'different-run',lease_until:1}]){
  if(replacement)await writeFile(path,JSON.stringify(replacement));else await rename(path,path+'.controlled-backup');
  const result=await f.reconcile();assert.equal(result.status,200);assert.equal(result.value.application.resumeGranted,false);assert.equal(result.value.application.ownerContinuation,undefined);
  if(replacement)assert.deepEqual(JSON.parse(await readFile(path,'utf8')),replacement);else await rename(path+'.controlled-backup',path);
  assert.deepEqual(await readFile(task.candidate.candidate_path),f.png);
 }
 await writeFile(path,bytes);assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].budget.usedCalls,1);
});

test('认证执行开始结束初始聊天等待，长事务不被原响应超时覆盖且真实未知保持阻塞',async t=>{
 const f=await fixture(t,{timeoutMs:500});await f.claim();
 await new Promise(r=>setTimeout(r,650));
 const binding=(await f.call('/api/component-codex/binding')).value;
 const task=(await f.call('/api/component-codex/requests/'+f.e.requestId,undefined,{'x-layerscene-session':binding.sessionToken})).value;
 assert.equal(task.status,'running');
 assert.equal(task.responseWait.status,'acknowledged');
 assert.equal(f.envelopes.length,1);
 assert.equal((await f.callback(undefined,'unknown',{error:'实际工具返回仍待核对'})).status,200);
 const replayed=await f.callback({operation:'execution-start',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:f.e.context.imageCoordinationId,evidence:'重复原执行开始，未核对原调用'});assert.equal(replayed.value.status,'unknown');
 await f.restart();const unknown=(await f.call(f.base+'/task-recovery')).value.tasks[0];
 assert.equal(unknown.status,'unknown');assert.match(unknown.reason,/实际工具返回/);
 assert.equal(unknown.actions.continueOriginal,false);
});

test('排队与仅领取保留初始超时，自报执行开始不能解除等待',async t=>{
 for(const claimed of [false,true]){
  const f=await fixture(t,{timeoutMs:500});
  if(claimed)assert.equal((await f.callback({operation:'execution-claim',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:'/root/controlled-original-owner',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:'/root/controlled-original-owner'},evidence:'受控领取，尚未执行开始'}})).status,200);
  assert.equal((await f.callback({operation:'execution-start',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:'/root/unclaimed-owner',imageCoordinationId:f.e.context.imageCoordinationId,evidence:'自报执行开始'})).status,409);
  await new Promise(r=>setTimeout(r,650));
  const binding=(await f.call('/api/component-codex/binding')).value,record=(await f.call('/api/component-codex/requests/'+f.e.requestId,undefined,{'x-layerscene-session':binding.sessionToken})).value;
  assert.equal(record.status,'unknown');assert.equal(record.reasonCode,'response-timeout');assert.equal(record.responseWait.status,'expired');assert.equal(f.envelopes.length,1);
 }
});

test('一次继续先向原聊天提交零图片核对，重复点击和冷重开保持同一核对与原owner',async t=>{
 const f=await fixture(t);await f.claim();
 const input={stage:'component',requestId:f.e.requestId},first=await f.call(f.base+'/continue-task',input);
 assert.equal(first.status,200,JSON.stringify(first.value));
 assert.equal(first.value.continuation.status,'awaiting_owner_check');
 assert.equal(first.value.dispatchGranted,false);
 const probe=f.envelopes[1];assert.ok(probe.context.recoveryProbe);assert.equal(probe.targetThreadId,f.e.targetThreadId);assert.equal(probe.context.kind,'component-generation-resume');
 assert.equal(probe.context.recoveryProbe.original.executorId,'/root/controlled-original-owner');
 const image=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value,approvalId=f.e.context.approval.id;
 await Promise.all([f.call(f.base+'/continue-task',input),f.call(f.base+'/continue-task',input)]);assert.equal(f.envelopes.length,2);
 await f.restart();const next=await f.call(f.base+'/continue-task',input);assert.equal(next.value.continuation.operationId,first.value.continuation.operationId);assert.equal(f.envelopes.length,2);
 const reopened=(await f.call(f.base+'/image-coordination/'+image.id)).value;assert.deepEqual(reopened.owner,image.owner);assert.equal(reopened.confirmation.approval.id,approvalId);
 const tasks=(await f.call(f.base+'/task-recovery')).value.tasks;assert.equal(tasks[0].continuation.status,'awaiting_owner_check');assert.equal(tasks[0].budget.maxCalls,1);assert.equal(tasks[0].budget.usedCalls,0);
});

test('原callback只接受原生核验的精确owner核对，running保持等待且不产生图片许可',async t=>{
 let native=false;
 const f=await fixture(t,{verifyTaskRecovery:async({proof,challenge})=>native&&proof.callId==='actual-list-call'?{operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'running',nativeEvidence:{source:'controlled-native-boundary',callId:proof.callId}}:null});await f.claim();
 const checked=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId}),c=checked.value.continuation;
 const proof={operationId:c.operationId,digest:c.challenge.digest,tool:'collaboration.list_agents',callId:'actual-list-call',toolResult:{agents:[{agent_name:'/root/controlled-original-owner',agent_status:'running'}]}};
 const result={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:f.e.context.imageCoordinationId,runId:c.original.runId,proof};
 assert.equal((await f.callback(result)).status,409,'客户端复制工具返回不能证明原owner状态');
 native=true;const verified=await f.callback(result);assert.equal(verified.status,200,JSON.stringify(verified.value));
 assert.equal(verified.value.application.dispatchGranted,false);assert.equal(verified.value.application.continuation.status,'waiting_original');
 assert.equal(f.envelopes.length,2);const tasks=(await f.call(f.base+'/task-recovery')).value.tasks;assert.equal(tasks[0].continuation.nativeEvidence.callId,'actual-list-call');assert.equal(tasks[0].budget.usedCalls,0);
 await f.restart();assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].continuation.status,'waiting_original');
});

test('一次继续的原生核验失败持久显示具体阻塞并可沿同一挑战补充真实证据',async t=>{
 const f=await fixture(t);await f.claim();
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const result={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest,tool:'collaboration.list_agents',toolResult:{agents:[]}}};
 assert.equal((await f.callback(result)).status,409);
 let task=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(task.continuation.status,'blocked');assert.match(task.continuation.message,/原生.*未能证明.*保留原锁/);assert.equal(task.continuation.operationId,c.operationId);
 await f.restart();task=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(task.continuation.status,'blocked');assert.equal(task.budget.usedCalls,0);assert.equal(task.continuation.ownerContinuationGrantedAt,undefined);assert.equal(f.envelopes.length,2);
 assert.equal((await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation.operationId,c.operationId);assert.equal(f.envelopes.length,2);
});

test('任务中心一次继续展示待真实核对，离开视图和返回画布保留原owner与编辑',async t=>{
 const f=await fixture(t);await f.claim();
 const text=await f.call(f.base+'/text',{operationId:'manual-text',pageId:f.p.pages[0].id,name:'人工文字',content:'保留编辑',x:10,y:20,width:100,height:40});assert.equal(text.status,200,JSON.stringify(text.value));
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 const before=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value.owner;
 await page.click('#task-recovery-button');assert.ok(page.$('#task-recovery-resume-'+f.e.requestId));await page.click('#task-recovery-resume-'+f.e.requestId);
 assert.match(page.$('#task-recovery-status').textContent,/排队核对原执行者.*不表示模型/);assert.equal(f.envelopes.length,2);
 await page.click('#task-recovery-back');assert.equal(page.$('#workflow-panel').hidden,true);await page.click('#task-recovery-button');assert.match(page.$('#task-recovery-list').children.map(n=>JSON.stringify(n.textContent)).join(' '),/./);
 const p=(await f.call(f.base)).value;assert.ok(p.pages[0].instances.some(i=>i.content==='保留编辑'));assert.deepEqual((await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value.owner,before);assert.equal(f.envelopes.length,2);
});

test('原owner回合结束后仅一次允许接续同一owner，重复继续与回写不能重复唤起',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'original-completed-call'}})});await f.claim();
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest,tool:'collaboration.list_agents',toolResult:{agents:[{agent_name:c.original.executorId,agent_status:{completed:'原owner回合结束'}}]}}};
 const first=await f.callback(r);assert.equal(first.status,200,JSON.stringify(first.value));assert.equal(first.value.application.ownerContinuation.target,c.original.executorId);assert.equal(first.value.application.ownerContinuation.imageCallsAuthorized,false);
 const again=await f.callback(r);assert.equal(again.status,200);assert.equal(again.value.application.ownerContinuation,undefined);assert.equal(again.value.application.resumeGranted,false);
 await f.restart();assert.equal((await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation.operationId,c.operationId);assert.equal(f.envelopes.length,2);
});

test('宿主重开后两种原生证明竞争仅发放一次同child接续并保留原owner契约',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({proof,challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:proof.callId,...(proof.tool==='codex_app.read_thread'?{ownerThreadId:'original-native-child'}:{})},ownerTransport:{tool:'collaboration.followup_task'}})});await f.claim();
 const before=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value;
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const result=tool=>({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest,tool,callId:tool+'-call'}});
 const first=await f.callback(result('codex_app.read_thread'));assert.equal(first.status,200,JSON.stringify(first.value));
 const owner=first.value.application.ownerContinuation;assert.equal(owner.tool,'collaboration.followup_task');assert.equal(first.value.application.continuation.nativeEvidence.ownerThreadId,'original-native-child');assert.equal(owner.target,c.original.executorId);assert.deepEqual(owner.original,c.original);assert.equal(owner.imageCallsAuthorized,false);
 const competing=await Promise.all([f.callback(result('collaboration.list_agents')),f.callback(result('codex_app.read_thread'))]);for(const r of competing){assert.equal(r.status,200);assert.equal(r.value.application.resumeGranted,false);assert.equal(r.value.application.ownerContinuation,undefined);}
 await f.restart();assert.equal((await f.callback(result('codex_app.read_thread'))).value.application.ownerContinuation,undefined);const after=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value;assert.deepEqual(after.owner,before.owner);assert.equal(after.confirmation.approval.id,before.confirmation.approval.id);assert.equal(f.envelopes.length,2);
});

test('过期且未授予的原核验原子续窗，保留同一操作并要求新证明且不再次投递',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const f=await fixture(t,{verifyTaskRecovery:async({proof,challenge})=>proof.callId==='fresh-native-call'?{operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:proof.callId}}:null});await f.claim();
 const input={stage:'component',requestId:f.e.requestId},first=(await f.call(f.base+'/continue-task',input)).value.continuation;
 t.mock.timers.tick(30*60*1000+1);
 const values=await Promise.all([f.call(f.base+'/continue-task',input),f.call(f.base+'/continue-task',input)]),fresh=values[0].value.continuation;
 assert.equal(fresh.operationId,first.operationId);assert.notEqual(fresh.challenge.digest,first.challenge.digest);assert.equal(fresh.challenge.digest,values[1].value.continuation.challenge.digest);assert.equal(fresh.verificationRound,2);assert.equal(f.envelopes.length,2);assert.deepEqual(fresh.original,first.original);
 const reconcile=c=>f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest,callId:'fresh-native-call'}});
 assert.equal((await reconcile(first)).status,409);await f.restart();assert.equal((await f.call(f.base+'/continue-task',input)).value.continuation.challenge.digest,fresh.challenge.digest);
 const granted=await reconcile(fresh);assert.equal(granted.status,200,JSON.stringify(granted.value));assert.equal(granted.value.application.resumeGranted,true);assert.equal(granted.value.application.ownerContinuation.tool,'collaboration.followup_task');assert.equal(f.envelopes.length,2);
});

test('原callback遇到已过期核验直接返回新挑战，旧证明失效且实际新证明才授予',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});let nativeChecks=0;
 const f=await fixture(t,{verifyTaskRecovery:async({proof,challenge})=>{nativeChecks++;return {operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:proof.callId}};}});await f.claim();
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const reconcile=value=>f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:value.original.executorId,imageCoordinationId:value.original.imageCoordinationId,runId:value.original.runId,proof:{operationId:value.operationId,digest:value.challenge.digest,callId:'controlled-fresh-observation'}});
 t.mock.timers.tick(30*60*1000+1);const expired=await reconcile(c);assert.equal(expired.status,200,JSON.stringify(expired.value));assert.equal(expired.value.application.reverificationRequired,true);assert.equal(expired.value.application.resumeGranted,false);assert.equal(expired.value.application.ownerContinuation,undefined);assert.equal(nativeChecks,0);
 const fresh=expired.value.application.continuation;assert.equal(fresh.operationId,c.operationId);assert.notEqual(fresh.challenge.digest,c.challenge.digest);assert.equal((await reconcile(c)).status,409);assert.equal(f.envelopes.length,2);
 const grant=await reconcile(fresh);assert.equal(grant.status,200);assert.equal(grant.value.application.resumeGranted,true);assert.equal(nativeChecks,1);assert.equal(f.envelopes.length,2);
});

test('连接代次变化重新冻结未授予核验，原回写必须使用新窗口实际证明',async t=>{
 let identity='controlled-client-one',checks=0;
 const f=await fixture(t,{clientOptions:{inspectProgram:async executable=>({executable,reachable:true,identity,version:'controlled-1'})},verifyTaskRecovery:async({proof,challenge})=>{checks++;return {operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:proof.callId}};}});await f.claim();
 assert.equal((await f.call('/api/client-connection/program',{executable:process.execPath})).status,200);
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;identity='controlled-client-two';assert.equal((await f.call('/api/client-connection/program',{executable:process.execPath})).status,200);
 const reconcile=value=>f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:value.original.executorId,imageCoordinationId:value.original.imageCoordinationId,runId:value.original.runId,proof:{operationId:value.operationId,digest:value.challenge.digest,callId:'controlled-current-connection-proof'}});
 const renewed=await reconcile(c);assert.equal(renewed.status,200);assert.equal(renewed.value.application.reverificationRequired,true);assert.equal(renewed.value.application.resumeGranted,false);assert.equal(checks,0);const fresh=renewed.value.application.continuation;assert.equal(fresh.operationId,c.operationId);assert.equal(fresh.challenge.connectionGeneration,c.challenge.connectionGeneration+1);assert.deepEqual(fresh.original,c.original);
 assert.equal((await reconcile(c)).status,409);assert.equal((await reconcile(fresh)).value.application.resumeGranted,true);assert.equal(checks,1);assert.equal(f.envelopes.length,2);
});

test('已发放接续在发送未知、过期、暂停与冷重开后仍保留唯一grant',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'once-only'}})});await f.claim();
 const input={stage:'component',requestId:f.e.requestId},c=(await f.call(f.base+'/continue-task',input)).value.continuation,result={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}};
 assert.equal((await f.callback(result)).value.application.resumeGranted,true);assert.equal((await f.callback(undefined,'unknown',{error:'受控：原协作接续已发送但接收未知'})).status,200);t.mock.timers.tick(30*60*1000+1);
 const unchanged=(await f.call(f.base+'/continue-task',input)).value.continuation;assert.equal(unchanged.challenge.digest,c.challenge.digest);assert.ok(unchanged.ownerContinuationGrantedAt);
 const task=f.service.current(f.p.id).componentGeneration.tasks[0];task.paused=true;await f.service.save(f.p.id);assert.equal((await f.call(f.base+'/continue-task',input)).value.continuation.status,'paused');task.paused=false;await f.service.save(f.p.id);await f.restart();
 const repeated=await f.callback(result);assert.equal(repeated.status,200);assert.equal(repeated.value.application.resumeGranted,false);assert.equal(repeated.value.application.ownerContinuation,undefined);assert.ok(repeated.value.application.continuation.ownerContinuationGrantedAt);assert.equal(repeated.value.application.continuation.challenge.digest,c.challenge.digest);assert.equal(f.envelopes.length,2);
});

test('暂停与冻结输入冲突阻止过期核验续窗，核对跨过有效期不能授予',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});let crossExpiry=false;
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>{if(crossExpiry)t.mock.timers.tick(30*60*1000+1);return {operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'controlled-slow-observation'}};}});await f.claim();
 const input={stage:'component',requestId:f.e.requestId},c=(await f.call(f.base+'/continue-task',input)).value.continuation,reconcile=value=>f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:value.original.executorId,imageCoordinationId:value.original.imageCoordinationId,runId:value.original.runId,proof:{operationId:value.operationId,digest:value.challenge.digest}});
 t.mock.timers.tick(30*60*1000+1);const task=f.service.current(f.p.id).componentGeneration.tasks[0];task.paused=true;await f.service.save(f.p.id);const paused=(await f.call(f.base+'/continue-task',input)).value.continuation;assert.equal(paused.status,'paused');assert.equal(paused.challenge.digest,c.challenge.digest);assert.equal((await reconcile(c)).status,409);
 task.paused=false;const row=task.row;task.row={...row,description:'受控冻结输入冲突'};await f.service.save(f.p.id);const blocked=(await f.call(f.base+'/continue-task',input)).value.continuation;assert.equal(blocked.status,'blocked');assert.equal(blocked.challenge.digest,c.challenge.digest);assert.equal((await reconcile(c)).status,409);task.row=row;await f.service.save(f.p.id);
 const fresh=(await f.call(f.base+'/continue-task',input)).value.continuation;crossExpiry=true;const expiredWhileChecking=await reconcile(fresh);assert.equal(expiredWhileChecking.status,409);assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].continuation.ownerContinuationGrantedAt,undefined);assert.equal(f.envelopes.length,2);
});

test('旧恢复回执在冻结范围变化后拒绝，原暂停在冷重开后继续保持',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'old-scope-call'}})});await f.claim();
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}};
 // 受控磁盘状态变化，模拟冻结清单已变化；验证仍经原callback公开入口。
 const task=f.service.current(f.p.id).componentGeneration.tasks[0],digest=task.listDigest;task.listDigest='changed-frozen-scope';await f.service.save(f.p.id);
 const refused=await f.callback(r);assert.equal(refused.status,409,JSON.stringify(refused.value));
 task.listDigest=digest;task.paused=true;task.status='paused';await f.service.save(f.p.id);await f.restart();
 const paused=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(paused.value.continuation.status,'paused');assert.equal(f.envelopes.length,2);assert.equal(f.service.current(f.p.id).componentGeneration.tasks[0].paused,true);
});

test('一次继续优先保全待保存原返回并保留明确暂停，不重新派发分析或制作',async t=>{
 const f=await fixture(t),ref=f.e.context.references[0],binding=(await f.call('/api/planning-codex/binding')).value,requestId='analysis-pending-return';
 const submitted=await f.call('/api/planning-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'沿原图核对清单',context:{projectId:f.p.id,pageId:f.p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'x-layerscene-session':binding.sessionToken});assert.equal(submitted.status,202);
 const e=f.envelopes.at(-1),path=join(ref.path,'..','plan-0002(组件列表).md');await mkdir(path);
 const result={projectId:f.p.id,pageId:f.p.pages[0].id,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整独立底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]};
 const failed=await f.call('/api/planning-codex/callback/'+requestId,{requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控原清单返回',source:{host:'controlled',interface:'test',responseId:requestId},result},{authorization:'Bearer '+e.callback.token});assert.equal(failed.status,500);
 const p=f.service.current(f.p.id),task=p.referencePlanning.requests.find(r=>r.requestId===requestId);task.paused=true;await f.service.save(f.p.id);await f.restart();await rmdir(path);
 const resumed=await f.call(f.base+'/continue-task',{stage:'analysis',requestId});assert.equal(resumed.status,200);assert.equal(resumed.value.continuation.status,'return_preserved');
 const final=(await f.call(f.base)).value;assert.equal(final.referencePlanning.versions.length,2);assert.equal(final.referencePlanning.requests.find(r=>r.requestId===requestId).paused,true);assert.equal(f.envelopes.length,2);
 assert.equal((await f.call(f.base+'/continue-task',{stage:'analysis',requestId})).value.continuation.status,'paused');assert.equal(f.envelopes.length,2);
});

test('宿主不支持原owner恢复时明确阻塞，仅保留原写入者、素材与编辑',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:null});await f.claim();const before=(await f.call(f.base+'/image-coordination/'+f.e.context.imageCoordinationId)).value;
 const r=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(r.status,200);assert.equal(r.value.continuation.status,'blocked');assert.match(r.value.continuation.message,/宿主.*不支持.*恢复/);assert.equal(f.envelopes.length,1);
 assert.deepEqual((await f.call(f.base+'/image-coordination/'+before.id)).value.owner,before.owner);assert.equal((await f.call(f.base+'/text',{content:'仍可编辑'})).status,200);
});

test('原请求未知即使有余额也只核对，旧继续入口不能绕过原owner门禁',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'ended-unknown-request'}})});await f.claim();
 assert.equal((await f.callback(undefined,'unknown',{error:'原调用及执行结果尚待核对'})).status,200);
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r=await f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}});
 assert.equal(r.status,200);assert.equal(r.value.application.continuation.status,'blocked');assert.equal(r.value.application.ownerContinuation,undefined);
 for(const path of ['continue-generation','recover-generation'])assert.equal((await f.call(f.base+'/'+path,{requestId:f.e.requestId,evidence:'原unknown保持'})).value.continuation.operationId,c.operationId);
 await f.restart();const task=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(task.state,'unknown');assert.equal(task.remainingCalls,1);assert.equal(task.actions.continueOriginal,false);assert.equal(f.envelopes.length,2);
});

test('冻结工作流不可用时持久展示具体阻塞，保留原owner和额度',async t=>{
 const f=await fixture(t);await f.claim();const task=f.service.current(f.p.id).componentGeneration.tasks[0];task.workflow={...task.workflow,fingerprint:'0'.repeat(64)};await f.service.save(f.p.id);
 const result=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(result.status,200);assert.equal(result.value.continuation.status,'blocked');assert.match(result.value.continuation.message,/指纹|工作流|规则/);assert.equal(f.envelopes.length,1);
 await f.restart();const current=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(current.continuation.status,'blocked');assert.equal(current.budget.maxCalls,1);
});

test('撤销和重做画布编辑不能撤回已发放的原owner接续记录',async t=>{
 const f=await fixture(t,{verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'undo-protected-owner'}})});await f.claim();
 await f.call(f.base+'/text',{content:'恢复前人工编辑'});
 const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;
 const r={operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}};
 assert.equal((await f.callback(r)).value.application.resumeGranted,true);
 await f.call(f.base+'/undo',{});const undone=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.ok(undone.continuation?.ownerContinuationGrantedAt);
 await f.call(f.base+'/redo',{});const repeated=await f.callback(r);assert.equal(repeated.value.application.resumeGranted,false);assert.equal(repeated.value.application.ownerContinuation,undefined);assert.equal(f.envelopes.length,2);
});

test('原任务冻结索引与原request不一致时不能以新继续建立替代恢复契约',async t=>{
 const f=await fixture(t);await f.claim();const task=f.service.current(f.p.id).componentGeneration.tasks[0];task.listDigest='changed-original-index';await f.service.save(f.p.id);
 const result=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(result.status,200);assert.equal(result.value.continuation.status,'blocked');assert.match(result.value.continuation.message,/原请求.*冻结/);assert.equal(f.envelopes.length,1);
 task.listDigest=f.e.context.listDigest;delete task.row;await f.service.save(f.p.id);const missing=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(missing.status,200);assert.equal(missing.value.continuation.status,'blocked');assert.equal(f.envelopes.length,1);
});

test('冷重开原认证缺失时继续仅阻塞，不新建callback凭据或重新投递',async t=>{
 const f=await fixture(t);await f.claim();const name=createHash('sha256').update(f.e.requestId).digest('hex')+'.json';
 for(const path of [join(f.service.root,'.component-requests',name),join(f.service.root,'.routed-requests','component',name)])await rename(path,path+'.controlled-backup');
 await f.restart();const result=await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId});assert.equal(result.status,200);assert.equal(result.value.continuation.status,'blocked');assert.match(result.value.continuation.message,/原.*认证/);assert.equal(f.envelopes.length,1);
});
