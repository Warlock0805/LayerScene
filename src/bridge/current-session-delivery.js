import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdir,lstat,open,rename,unlink,rmdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,dirname,join,isAbsolute} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {isDeepStrictEqual} from 'node:util';
import {diagnosticExecution,diagnosticRunner,diagnosticProtocol} from './diagnostic-loader.js';
import {currentSessionComponentExecutionInstructions,currentSessionVisualExecutionInstructions,currentSessionVisualWorkerMessage} from './queue-transport.js';
import {visualExecutorDelegation} from './visual-executor-delegation.js';
import {directHandoffKind} from './direct-handoff.js';

const transactions=new Map();
const submittingDiagnosticWakes=new Set();
const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status,delivery:'rejected',reasonCode:'current-session-rejected'});};
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,200}$/.test(value);
const fields=['projectId','bindingId','threadId','hostId','role'];
const sessionView=({sessionId,operationId,scope,expiresAt,createdAt})=>({sessionId,operationId,scope:structuredClone(scope),expiresAt,createdAt});
const marker='LAYERSCENE_REQUEST_JSON\n';
const receipt=route=>({accepted:true,delivery:'direct',requestId:route.requestId,sessionId:route.sessionId,status:'accepted',...(route.handoffAcknowledgement?{handoffAcknowledgement:true}:{}),...(route.diagnosticMessage?{diagnosticMessage:structuredClone(route.diagnosticMessage)}:{})});
const wakeRejectionReasons=new Set(['message-storage-unavailable','interface-unavailable','current-session-rejected']);
const unknownWake={status:'unknown',reasonCode:'wake-outcome-unknown'};

// 仅由本机服务在独立核验原生身份后注册；此模块不接受 HTTP 自报身份。
export function createCurrentSessionDelivery({directory,transport,wake,withRequestState,acknowledgeRequest,now=()=>Date.now()}={}) {
 if(!isAbsolute(directory??''))fail('当前会话交付需要独立私有绝对目录',400);
 directory=resolve(directory);
 const registry=join(directory,'registry.json');
 const wakeKey=requestId=>join(directory,requestId);
 function diagnosticWakeOutcome(route){
  if(!route?.diagnosticMessage||route.claimed||!route.wake)return;
  const wake=route.wake;
  // 进程中断后无法从 submitting 判断宿主是否接收，仍沿原请求核对。
  if(wake.status==='submitting'&&!submittingDiagnosticWakes.has(wakeKey(route.requestId)))return unknownWake;
  if(['unavailable','unknown'].includes(wake.status))return {status:wake.status,reasonCode:wake.reasonCode};
 }
 async function checkDirectories() {
  for(let cursor=directory;;cursor=dirname(cursor)){
   try{const info=await lstat(cursor);if(info.isSymbolicLink()||!info.isDirectory())fail('当前会话交付目录必须是普通目录');}catch(error){if(error.code!=='ENOENT')throw error;}
   if(dirname(cursor)===cursor)break;
  }
 }
 async function read(path,encoding='utf8') {
  await checkDirectories();
  const info=await lstat(path);
  if(info.isSymbolicLink()||!info.isFile()||info.nlink!==1)fail('当前会话交付记录必须是独立普通文件');
  const file=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{const actual=await file.stat();if(!actual.isFile()||actual.dev!==info.dev||actual.ino!==info.ino)fail('当前会话交付文件已变化');return await file.readFile(encoding);}finally{await file.close();}
 }
 async function write(path,text) {
  await checkDirectories();
  try{await read(path);}catch(error){if(error.code!=='ENOENT')throw error;}
  const temporary=join(directory,randomUUID()+'.tmp');
  try{
   const file=await open(temporary,'wx',0o600);
   try{await file.writeFile(text);await file.sync();}finally{await file.close();}
   const waits=[20,40,80,160,200];
   for(let attempt=0;;attempt++)try{await rename(temporary,path);break;}catch(error){
    if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;
    await checkDirectories();await delay(waits[attempt]);
   }
  }finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
 }
 async function locked(action) {
  const previous=transactions.get(directory)??Promise.resolve();
  const pending=previous.catch(()=>{}).then(async()=>{
   await checkDirectories();await mkdir(directory,{recursive:true,mode:0o700});await checkDirectories();
   const lock=join(directory,'.transaction-lock');
   for(let attempt=0;;attempt++)try{await mkdir(lock,{mode:0o700});break;}catch(error){
    if(error.code!=='EEXIST')throw error;
    if(attempt>=100)fail('当前会话交付保存忙碌或需核对原保存状态',503);
    const info=await lstat(lock).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
    if(!info)continue;
    if(info.isSymbolicLink()||!info.isDirectory())fail('当前会话交付锁不是普通目录');
    await delay(20);
   }
   try{
    let state;
    try{state=JSON.parse(await read(registry));}catch(error){if(error.code!=='ENOENT')throw error;state={version:1,sessions:[],routes:[]};}
    return await action(state,()=>write(registry,JSON.stringify(state)));
   }finally{await rmdir(lock);}
  });
  transactions.set(directory,pending);
  try{return await pending;}finally{if(transactions.get(directory)===pending)transactions.delete(directory);}
 }
 async function wakeRoute(requestId){
  let activeWake;
  try{
   const pending=await locked(async(state,save)=>{
    const route=state.routes.find(r=>r.requestId===requestId);
    if(!route||route.mode!=='direct'||route.claimed||route.wake)return null;
    const session=state.sessions.find(s=>s.sessionId===route.sessionId);requireValid(session);
    return requestState(route,session,async (status,envelope)=>{
     if(status.claimable!==true)return null;
     const token=randomBytes(32).toString('hex');route.wake={status:'submitting',tokenDigest:sha(token),startedAt:now()};
     if(route.diagnosticMessage){activeWake=wakeKey(requestId);submittingDiagnosticWakes.add(activeWake);}
     const visualRequestId=envelope.context.visualRequestId,expiresAt=envelope.diagnostic?.claimBy??envelope.diagnostic?.expiresAt;
     const visualPreflight=route.diagnosticMessage&&id(visualRequestId)&&Number.isSafeInteger(expiresAt)?{visualRequestId,expiresAt}:null;
     await save();return {session:sessionView(session),requestId,token,...(visualPreflight?{visualPreflight}:{}),...(route.handoffAcknowledgement?{handoffAcknowledgement:true}:{})};
    });
   });
   if(!pending)return;
   let result;
   try{
    const receipt=await wake(pending);
    if(receipt?.accepted===false)throw Object.assign(new Error('宿主未接收唤醒通知'),{delivery:'rejected'});
    result=receipt?.suppressed?{status:'suppressed'}:{status:'queued',acceptedAt:now(),...(activeWake&&receipt?.wakeMessage?{messageFile:receipt.wakeMessage}:{})};
   }catch(error){
    result=error.delivery==='rejected'?
     {status:'unavailable',reasonCode:wakeRejectionReasons.has(error.reasonCode)?error.reasonCode:'wake-rejected',message:'宿主未接收唤醒通知；原请求已保留，请恢复连接后核对原请求。'}:
     {...unknownWake,message:'宿主唤醒接收结果待核对；请核对原请求，避免重复执行。'};
   }
   await locked(async(state,save)=>{const route=state.routes.find(r=>r.requestId===requestId);if(route?.wake){Object.assign(route.wake,result);await save();}});
  }finally{
   if(activeWake)submittingDiagnosticWakes.delete(activeWake);
  }
 }
 const requireValid=session=>{if(now()>=session.expiresAt)fail('当前会话交付身份已过期，请重新核验');};
 function scopeOf(envelope) {
  const c=envelope.conversation;
  const scope={projectId:envelope.context?.projectId,bindingId:c?.bindingGeneration,threadId:c?.targetThreadId,hostId:c?.hostId,role:c?.role};
  if(fields.some(key=>!id(scope[key]))||envelope.targetThreadId!==scope.threadId)fail('当前会话交付目标或工程范围不匹配');
  return scope;
 }
 async function frozenRequest(route,session){
  const path=join(directory,route.requestId+'.envelope.json'),bytes=await read(path,null);
  if(sha(bytes)!==route.digest)fail('原冻结信封范围或摘要不匹配');
  const text=bytes.toString('utf8');
  if(!text.startsWith(marker))fail('原冻结信封范围或摘要不匹配');
  const envelope=JSON.parse(text.slice(marker.length));
  if(envelope.requestId!==route.requestId||!isDeepStrictEqual(scopeOf(envelope),session.scope))fail('原冻结信封范围或摘要不匹配');
  return envelope;
 }
 async function requestState(route,session,decide){
  if(!route.claimed&&route.handoffExpiresAt&&!(now()<route.handoffExpiresAt))
   return decide({status:'unknown',claimable:false});
  const envelope=await frozenRequest(route,session);
  const respond=status=>{
   const outcome=status.claimable&&diagnosticWakeOutcome(route);
   return decide(outcome?{status:outcome.status==='unavailable'?'failed':'unknown',claimable:false}:status,envelope);
  };
  return withRequestState?withRequestState(envelope,respond,route.handoffExpiresAt):respond({status:'pending',claimable:true});
 }
 const sameClaimToken=(route,token)=>/^[a-f0-9]{64}$/.test(route.claimTokenDigest??'')&&timingSafeEqual(Buffer.from(route.claimTokenDigest),Buffer.from(sha(token)));
 function authenticated(state,input){
  if(!input||Object.keys(input).some(key=>!['sessionId','token','requestId'].includes(key)))fail('当前会话交付领取参数无效',400);
  const {sessionId,token,requestId}=input;
  if(!id(sessionId)||!id(requestId)||typeof token!=='string'||token.length!==64)fail('当前会话交付领取凭据无效',403);
  const session=state.sessions.find(s=>s.sessionId===sessionId),route=state.routes.find(r=>r.requestId===requestId);
  if(!session)fail('当前会话交付领取凭据无效',403);
  if(!route||route.mode!=='direct'||route.sessionId!==sessionId)fail('原请求不属于当前会话');
  if(![session.tokenDigest,route.wake?.tokenDigest].filter(Boolean).some(digest=>timingSafeEqual(Buffer.from(digest),Buffer.from(sha(token)))))fail('当前会话交付领取凭据无效',403);
  return {session,route};
 }
 return {
  name:'当前会话直接交付',
  async register({operationId,scope,expiresAt}={}) {
   if(!id(operationId)||!scope||Object.keys(scope).length!==fields.length||fields.some(key=>!id(scope[key]))||!['planning','editing'].includes(scope.role)||!Number.isSafeInteger(expiresAt))fail('当前会话交付注册范围或有效期无效',400);
   scope=structuredClone(scope);
   return locked(async(state,save)=>{
    const prior=state.sessions.find(s=>s.operationId===operationId);
    if(prior){if(!isDeepStrictEqual(prior.scope,scope))fail('原核验操作已经绑定其他范围');return sessionView(prior);}
    if(expiresAt<=now())fail('当前会话交付注册有效期无效',400);
    if(state.sessions.some(s=>s.scope.bindingId===scope.bindingId&&!isDeepStrictEqual(s.scope,scope)))fail('原工作聊天绑定已经冻结其他范围');
    const token=randomBytes(32).toString('hex');
    const session={sessionId:randomUUID(),operationId,scope,expiresAt,createdAt:now(),tokenDigest:sha(token)};
    state.sessions.push(session);await save();return {...sessionView(session),token};
   });
  },
  async renew({sessionId,scope,expiresAt}){return locked(async(state,save)=>{const session=state.sessions.find(s=>s.sessionId===sessionId);if(!session||!isDeepStrictEqual(session.scope,scope)||!Number.isSafeInteger(expiresAt)||expiresAt<=now())fail('当前会话续期范围无效');if(expiresAt<session.expiresAt)fail('当前会话续期不能缩短原有效期');session.expiresAt=expiresAt;await save();return sessionView(session);});},
  async submit(envelope,{handoffExpiresAt}={}) {
   const inputText=JSON.stringify(envelope),frozen=JSON.parse(inputText);
   if(!id(frozen.requestId))fail('原请求标识无效',400);
   return locked(async(state,save)=>{
    const inputDigest=sha(inputText),prior=state.routes.find(r=>r.requestId===frozen.requestId);
    if(prior){
     if(prior.inputDigest!==inputDigest)fail('原请求标识已经用于不同信封');
     if(prior.mode==='direct'){
      const session=state.sessions.find(s=>s.sessionId===prior.sessionId);requireValid(session);
      if(sha(await read(join(directory,prior.requestId+'.envelope.json'),null))!==prior.digest)fail('原冻结信封摘要不匹配');
      return receipt(prior);
     }
     if(prior.state!=='accepted')fail('原队列交付结果待核对，不可重新投递');
     return structuredClone(prior.receipt);
    }
    const binding=frozen.conversation?.bindingGeneration;
    const session=state.sessions.findLast(s=>s.scope.bindingId===binding);
    if(session){
     if(!isDeepStrictEqual(session.scope,scopeOf(frozen)))fail('当前会话交付目标或工程范围不匹配');
     requireValid(session);
     if(frozen.context?.kind==='host-diagnostic')frozen.diagnostic={...frozen.diagnostic,runner:await diagnosticRunner(),executionProtocol:diagnosticProtocol};
     const text=marker+JSON.stringify(frozen),digest=sha(text);
     const path=join(directory,frozen.requestId+'.envelope.json');
     try{if(sha(await read(path,null))!==digest)fail('原请求文件已有不同冻结信封');}catch(error){if(error.code!=='ENOENT')throw error;await write(path,text);}
     const route={requestId:frozen.requestId,inputDigest,digest,mode:'direct',sessionId:session.sessionId,state:'accepted',claimed:false};
     if(frozen.context?.kind==='visual-draft'&&frozen.executionContract?.protocol==='planning-execution-v1')route.executionProtocol=frozen.executionContract.protocol;
     const handoffKind=directHandoffKind(frozen);
     if(acknowledgeRequest&&handoffKind&&Number.isSafeInteger(handoffExpiresAt)){
      route.handoffAcknowledgement=true;route.handoffExpiresAt=handoffExpiresAt;
      if(handoffKind==='component')route.executionProtocol=frozen.executionContract.protocol;
     }
     if(frozen.context?.kind==='host-diagnostic'){
      route.diagnosticMessage={path,sha256:digest};
      Object.assign(route.diagnosticMessage,diagnosticExecution({...route.diagnosticMessage,requestId:frozen.requestId,targetThreadId:frozen.targetThreadId,diagnostic:frozen.diagnostic}));
     }
     state.routes.push(route);await save();
     if(wake&&!(route.handoffAcknowledgement&&handoffKind==='component'))setImmediate(()=>{void wakeRoute(route.requestId).catch(()=>{});});
     return receipt(route);
    }
    const route={requestId:frozen.requestId,inputDigest,mode:'queue',state:'unknown'};
    state.routes.push(route);await save();
    if(!transport?.submit)fail('原聊天队列未配置',503);
    const result=await transport.submit(frozen);
    route.state='accepted';route.receipt=result;await save();return result;
   });
  },
  activateComponentHandoff(requestId){
   if(wake)setImmediate(()=>{void wakeRoute(requestId).catch(()=>{});});
  },
  async claim(input={}) {
   return locked(async(state,save)=>{
    const {session,route}=authenticated(state,input),{sessionId,requestId}=input;
    requireValid(session);
    return requestState(route,session,async(status,envelope)=>{
    if(!route.claimed&&status.claimable!==true)return {sessionId,requestId,claimGranted:false,status:status.status};
    const path=join(directory,requestId+'.envelope.json');
    const claimGranted=!route.claimed;
    const handoff={path,sha256:route.digest};
    const workerHandoff={...handoff,requestId,targetThreadId:envelope.targetThreadId};
    const visual=claimGranted&&route.executionProtocol==='planning-execution-v1';
    let visualDelegation;
    if(visual&&route.handoffAcknowledgement){
     const task=currentSessionVisualWorkerMessage(envelope,workerHandoff),digest=sha(task);
     const taskPath=join(directory,requestId+'-'+digest+'.visual-task.txt');
     try{if(sha(await read(taskPath,null))!==digest)fail('原生图执行说明摘要不匹配');}
     catch(error){if(error.code!=='ENOENT')throw error;await write(taskPath,task);}
     visualDelegation=visualExecutorDelegation(workerHandoff,envelope.context,envelope.executionContract,{path:taskPath,sha256:digest});
    }
    if(claimGranted){
     if(route.diagnosticMessage&&Number.isSafeInteger(envelope.diagnostic?.claimBy)){
      const claimedAt=now();
      if(claimedAt>=envelope.diagnostic.claimBy)return {sessionId,requestId,claimGranted:false,status:'expired'};
      route.claimedAt=claimedAt;
     }
     route.claimed=true;
     if(route.handoffAcknowledgement)route.claimTokenDigest=sha(input.token);
     await save();
    }
    return {sessionId,requestId,claimGranted,handoff,
     ...(claimGranted&&envelope.context?.kind==='batch-style-plan'?{batchStylePlan:true}:{}),
     ...(claimGranted&&route.diagnosticMessage?.code?{instructions:{tool:'functions.exec',code:route.diagnosticMessage.code}}:{}),
     ...(visual?{executionInstructions:currentSessionVisualExecutionInstructions(envelope,route.handoffAcknowledgement,workerHandoff),
      ...(visualDelegation?{visualDelegation}:{})}:{}),
     ...(claimGranted&&route.handoffAcknowledgement&&route.executionProtocol==='component-image-coordination-v1'?{executionInstructions:currentSessionComponentExecutionInstructions(envelope)}:{}),
     ...(claimGranted&&route.handoffAcknowledgement?{acknowledgement:true}:{}),
    };
    });
   });
  },
  async acknowledge({sha256,...selector},verifyScope) {
   const {envelope,sessionId}=await locked(async state=>{
    const {session,route}=authenticated(state,selector);
    requireValid(session);
    if(!acknowledgeRequest||!route.handoffAcknowledgement||!route.claimed||typeof sha256!=='string'||sha256!==route.digest)
     fail('接收回执需要本次已领取的原请求及冻结信封摘要');
    if(!sameClaimToken(route,selector.token))
     fail('接收回执需要本次领取所用的原主聊天凭据',403);
    return {envelope:await frozenRequest(route,session),sessionId:session.sessionId};
   });
   return acknowledgeRequest(envelope,{sessionId,sha256},verifyScope);
  },
  async requestStatus(input={}){
   return locked(async state=>{
    const {session,route}=authenticated(state,input),base={sessionId:session.sessionId,requestId:route.requestId,claimed:!!route.claimed,claimable:false};
    if(now()>=session.expiresAt)return {...base,status:'expired'};
    if(route.claimed){
     if(!route.handoffAcknowledgement||!sameClaimToken(route,input.token))return {...base,status:'claimed'};
     return requestState(route,session,status=>{
      const proof=status.handoffReceived;
      return {...base,status:'claimed',...(proof?.sessionId===session.sessionId&&proof.sha256===route.digest?
       {acknowledgement:{receivedAt:proof.receivedAt,expiresAt:status.expiresAt}}:{})};
     });
    }
    return requestState(route,session,status=>({...base,status:status.status,claimable:status.claimable===true}));
   });
  },
  async handoffDeadline({requestId,scope}){
   let state;
   try{state=JSON.parse(await read(registry));}catch(error){if(error.code==='ENOENT')return undefined;throw error;}
   const route=state.routes.find(r=>r.requestId===requestId&&r.mode==='direct'&&r.state==='accepted'&&r.handoffAcknowledgement);
   const session=route&&state.sessions.find(s=>s.sessionId===route.sessionId);
   if(session&&isDeepStrictEqual(session.scope,scope))return route.handoffExpiresAt;
  },
  async unclaimedDiagnosticWake({requestId,scope}){
   // 交付门禁直接拒绝未送达或结果未知的首次领取，诊断记录可在区间外保存。
   return locked(state=>{
    const route=state.routes.find(r=>r.requestId===requestId&&r.mode==='direct'&&r.diagnosticMessage&&!r.claimed);
    const session=route&&state.sessions.find(s=>s.sessionId===route.sessionId);
    const outcome=diagnosticWakeOutcome(route);
    if(outcome&&session&&isDeepStrictEqual(session.scope,scope))return outcome;
   });
  },
  async withUnclaimedQueuedDiagnostic({requestId,scope},action){
   return locked(state=>{
    const route=state.routes.find(r=>r.requestId===requestId&&r.mode==='direct'&&r.state==='accepted'&&r.diagnosticMessage&&!r.claimed&&r.wake?.status==='queued');
    const session=route&&state.sessions.find(s=>s.sessionId===route.sessionId);
    return !!session&&isDeepStrictEqual(session.scope,scope)&&(action?action():true);
   });
  },
  async diagnosticWakeEvidence({requestId,scope}){
   return locked(state=>{
    const route=state.routes.find(r=>r.requestId===requestId&&r.mode==='direct'&&r.diagnosticMessage);
    const session=route&&state.sessions.find(s=>s.sessionId===route.sessionId);
    if(!session||!isDeepStrictEqual(session.scope,scope))return;
    const pointer=route.wake?.status==='queued'?route.wake.messageFile:undefined;
    if(pointer||Number.isSafeInteger(route.claimedAt))return {pointer,claimed:route.claimed,claimedAt:route.claimedAt};
   });
  },
  async notifyIfPending(input,send){
   const result=await locked(async state=>{
    const {session,route}=authenticated(state,input);requireValid(session);
    if(route.claimed)return null;
    // 同步启动发送，再释放交付锁；不在锁内等待宿主队列回执。
    return requestState(route,session,status=>{if(status.claimable!==true)return null;const receipt=Promise.resolve(send());receipt.catch(()=>{});return {receipt};});
   });
   return result?result.receipt:{accepted:true,suppressed:true};
  },
  async inspect({sessionId,requestId}={}) {
   if(sessionId!==undefined&&!id(sessionId)||requestId!==undefined&&!id(requestId))fail('当前会话交付查询标识无效',400);
   return locked(async state=>({
    sessions:state.sessions.filter(s=>!sessionId||s.sessionId===sessionId).map(s=>({...sessionView(s),expired:now()>=s.expiresAt})),
    deliveries:state.routes.filter(r=>(!sessionId||r.sessionId===sessionId)&&(!requestId||r.requestId===requestId)).map(r=>({requestId:r.requestId,delivery:r.mode,sessionId:r.sessionId??null,status:r.state,claimed:!!r.claimed,...(r.wake?{wake:{status:r.wake.status==='submitting'?'unknown':r.wake.status,...(r.wake.message?{message:r.wake.message}:{})}}:{})})),
   }));
  },
 };
}
