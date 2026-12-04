import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {ProjectError} from './project-service.js';
import {visualPageState} from './page-state.js';
import {diagnosticProtocol} from '../bridge/diagnostic-loader.js';

const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const claimWindowMs=3*60*1000,executionWindowMs=5*60*1000,batchExecutionWindowMs=20*60*1000;
const terminalStates=['verified','cancelled','expired','blocked','failed'];
const diagnosticRoute=r=>({requestId:r.operationId,scope:{projectId:r.workspaceId,bindingId:r.binding.id,threadId:r.binding.threadId,hostId:r.binding.host,role:r.role}});

// 诊断只登记宿主实际执行的只读证据；浏览器与聊天回写均不能自报能力。
export function createHostDiagnostics({service,transport,verifyProbe,verifyDiagnosticDenial,verifyAvailability,checkArtifacts,getConnectionGeneration,unclaimedDiagnosticWake,withUnclaimedQueuedDiagnostic,diagnosticWakeEvidence,directory=join(service.root,'.host-diagnostics'),now=()=>Date.now(),ioTimeoutMs=12000}){
 let origin='',serial=Promise.resolve();const snapshots=new Map();
 const lock=fn=>{const next=serial.catch(()=>{}).then(fn);serial=next;return next;};
 const file=id=>join(directory,hash(id)+'.json');
 // 草稿先保存准备意图。用该意图定位诊断文件，重开时无需重新计算资料范围。
 const draftProbeId=(id,role,draftIntent)=>'probe-'+hash({id,role,draftIntent});
 const recoveryProbeId=(id,role,recoveryIntent)=>'probe-'+hash({id,role,recoveryIntent});
 const read=async id=>{try{return JSON.parse(await readFile(file(id),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw new ProjectError('宿主诊断记录无法读取，请核对原操作',409);}};
 async function withIoDeadline(action){
  let timer;
  try{return await Promise.race([Promise.resolve().then(action),new Promise(resolve=>{timer=setTimeout(resolve,ioTimeoutMs);})]);}
  finally{clearTimeout(timer);}
 }
 async function save(value){await mkdir(directory,{recursive:true});const temp=file(value.operationId)+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(value),{mode:0o600});await rename(temp,file(value.operationId));snapshots.set(value.operationId,clone(value));}
 function selection(id,role){const s=service.conversationState(id);if(!['planning','editing'].includes(role))throw new ProjectError('聊天职责无效');const binding=s[role]?.current;if(!binding||!s.codexProject)throw new ProjectError('请先核验并保存本工程的职责聊天',409);return {binding,codexProject:s.codexProject};}
 const view=r=>r?{operationId:r.operationId,kind:'host-diagnostic',workspaceId:r.workspaceId,role:r.role,bindingId:r.binding.id,state:r.state,createdAt:r.createdAt,message:r.message??null,...(r.claimedAt!==undefined?{claimedAt:r.claimedAt}:{}),...(r.approvalDenied?{approvalDenied:r.approvalDenied}:{}),...(r.wakeOutcome?{wakeOutcome:r.wakeOutcome}:{}),...(r.deliveryOutcome?{deliveryOutcome:r.deliveryOutcome}:{}),requiredFiles:r.files.map(f=>({path:f.path,sha256:f.sha256})),capabilities:r.capabilities??{}}:null;
 async function evidence(id,role,binding){const generation=await getConnectionGeneration(),r=await read('evidence-'+id+'-'+role);return r?.binding.id===binding.id&&r.connectionGeneration===generation?r:null;}
 async function recordWakeOutcome(r,expired){
  const stopped=r.state==='cancelled',state=stopped?r.cancelledFrom:r.state;
  if(r.callbackReceived||r.wakeOutcome||!['submitting','waiting','expired'].includes(state))return;
  const {id:bindingId,threadId,host:hostId}=r.binding;
  const scope={projectId:r.workspaceId,bindingId,threadId,hostId,role:r.role};
  const wake=await unclaimedDiagnosticWake?.({requestId:r.operationId,scope});
  if(!wake||!stopped&&(expired||state==='expired')&&wake.status!=='unavailable')return;
  r.wakeOutcome=wake;
  if(!stopped){
   r.state=wake.status==='unavailable'?'failed':'unknown';
   r.message=wake.status==='unavailable'?
    '宿主未接收唤醒通知。原任务与批准保留，请恢复连接后重新审阅。':
    '宿主唤醒接收结果未知。原任务与批准保留，请核对原诊断。';
  }
  await save(r);
 }
 async function recordApprovalDenial(r,deadline,timing){
  if(!verifyDiagnosticDenial||r.state!=='waiting'||r.callbackReceived||r.binding.host!=='local')return;
  const {requestId,scope}=diagnosticRoute(r),{threadId,projectId:codexProjectId}=r.binding;
  const wake=timing?timing.wake:await diagnosticWakeEvidence?.({requestId,scope});
  if(!wake?.pointer)return;
  const stage=wake.claimed?'diagnostic':'claim';
  const denied=await withIoDeadline(()=>verifyDiagnosticDenial({threadId,codexProjectId,workspaceId:r.workspaceId,requestId,role:r.role,pointer:wake.pointer,createdAt:r.createdAt,expiresAt:deadline,...(wake.claimed?{diagnosticCode:r.code}:{})}));
  if(denied?.stage!==stage)return;
  const persist=async()=>{
   r.state='blocked';r.approvalDenied=stage;
   r.message=stage==='claim'?
    'Codex 自动审批拒绝了领取检查的本机命令，该命令需要向叠境发送带认证的本机请求并核对交接文件。':
    'Codex 自动审批拒绝了只读诊断的本机命令，该命令需要核对资料并向叠境回写。';
   await save(r);
  };
  // 读取原生证据期间若已有其他合法领取，领取阶段的拒绝不能终止正在进行的检查。
  if(wake.claimed)await persist();
  else await withUnclaimedQueuedDiagnostic?.({requestId,scope},persist);
 }
 async function diagnosticTiming(r){
  if(terminalStates.includes(r.state))return {deadline:r.expiresAt};
  const before=now();
  let wake=await diagnosticWakeEvidence?.(diagnosticRoute(r));
  // 在检查跨越领取截止点时，再读取一次同一交付记录，以免把并发的有效领取判为超时。
  if(!wake?.claimed&&before<r.claimBy&&now()>=r.claimBy)wake=await diagnosticWakeEvidence?.(diagnosticRoute(r));
  const claimedAt=wake?.claimedAt;
  const claimed=wake?.claimed&&Number.isSafeInteger(claimedAt)&&claimedAt>=r.createdAt&&claimedAt<r.claimBy;
  if(claimed)r.claimedAt=claimedAt;
  return {wake,deadline:Math.min(r.expiresAt,claimed?claimedAt+(r.executionWindowMs??executionWindowMs):r.claimBy)};
 }
 async function finalize(r){
  if(!r)return r;
  // 持有诊断锁时仍停在 prepared，说明未曾保存提交状态，也未调用宿主。
  if(r.state==='prepared'){
   r.state='failed';r.deliveryOutcome='not-sent';
   r.message='诊断尚未发送。原任务与批准保留，可重新审阅后准备。';
   await save(r);return r;
  }
  if(r.state==='cancelled'&&r.cancelledFrom==='prepared'&&!r.deliveryOutcome){
   r.deliveryOutcome='not-sent';await save(r);
  }
  const timing=Number.isSafeInteger(r.claimBy)?await diagnosticTiming(r):null;
  const deadline=timing?.deadline??r.expiresAt,expired=now()>=deadline;
  await recordWakeOutcome(r,expired);
  if(!expired)await recordApprovalDenial(r,deadline,timing);
  if(terminalStates.includes(r.state))return r;
  if(!expired&&now()>=deadline)return finalize(r);
  if(expired){r.state='expired';r.message=r.automaticVisual?'主聊天检查超时，未取得通过回执。可结束检查并修改需求。':'只读诊断已过期，原任务与实际执行状态保留；不会重复投递';await save(r);return r;}
  if(!r.callbackReceived)return r;
  const current=selection(r.workspaceId,r.role);if(current.binding.id!==r.binding.id||await getConnectionGeneration()!==r.connectionGeneration){r.state='blocked';r.message='聊天或本机连接已变化，诊断证据保留在原归属';await save(r);return r;}
  const verified=await withIoDeadline(()=>verifyProbe?.({workspaceId:r.workspaceId,bindingId:r.binding.id,proof:{threadId:r.binding.threadId,projectId:r.binding.projectId},challenge:{operationId:r.operationId,digest:r.digest,createdAt:r.createdAt,expiresAt:r.expiresAt,expectedProject:r.binding.projectId,expectedHost:r.binding.host,command:r.command,code:r.code,...(r.executionProtocol?{executionProtocol:r.executionProtocol,runner:clone(r.runner)}:{}),...(r.loaderCode?{loaderCode:r.loaderCode}:{}),files:clone(r.files),images:clone(r.images),...(r.deliveryMessage?{deliveryMessage:clone(r.deliveryMessage)}:{})}}));
  if(now()>=deadline)return finalize(r);
  if(verified?.status!=='verified'){r.state='pending-native';r.message='已收到诊断回写，等待核对当前聊天的实际执行记录';await save(r);return r;}
  const checked=r.files.every(f=>verified.files?.some(v=>v.path===f.path&&v.sha256===f.sha256&&v.readable===true));
  if(!checked){r.state='blocked';r.message='宿主实际读取的资料与冻结范围不符';await save(r);return r;}
  if(r.images.some(path=>!verified.viewedImages?.includes(path))){r.state='pending-native';r.message='文件指纹已核对，等待当前原图的实际读取记录';await save(r);return r;}
  const previous=await evidence(r.workspaceId,r.role,r.binding),files=new Map((previous?.files??[]).map(f=>[f.path,f]));for(const f of r.files)files.set(f.path,f);
  r.state='verified';r.message='当前职责聊天的只读诊断已通过';r.nativeEvidence=verified.nativeEvidence;
  const catalog=verified.catalog?.tools??[],hasGeneration=catalog.some(t=>/image_gen.*imagegen/.test(t.name)),hasView=catalog.some(t=>/view_image/.test(t.name)),viewed=r.images.every(path=>verified.viewedImages?.includes(path));
  r.capabilities={identity:{status:'verified'},messageDelivery:{status:'verified'},fileAccess:{status:'verified'},callback:{status:'verified'},...(hasGeneration?{imageGeneration:{status:'verified',evidenceKind:'native-tool-catalog',message:'当前聊天已实际列出图片工具契约；图片执行结果由原任务核对'}}:{}),...(hasView&&viewed?{imageRead:{status:'verified',evidenceKind:r.images.length?'native-image-read':'native-tool-catalog'}}:{}),...(verified.capabilities??{})};
  await save({...r,operationId:'evidence-'+r.workspaceId+'-'+r.role,files:[...files.values()]});await save(r);return r;
 }
 async function inspect(id,operationId){return lock(async()=>{const r=await read(operationId);if(!r||r.workspaceId!==id)throw new ProjectError('未找到本工程宿主诊断',404);return {operation:view(await finalize(r))};});}
 async function inspectRecovery(id,role,intent){
  const operation=await read(recoveryProbeId(id,role,intent));
  return operation&&{operationId:operation.operationId,state:operation.state,message:operation.message};
 }
 async function inspectDraftIntent(id,role,draftIntent,{settle=true}={}){return lock(async()=>{
  const operationId=draftProbeId(id,role,draftIntent),r=await read(operationId);
  if(!r)return null;
  if(r.operationId!==operationId||r.workspaceId!==id||r.role!==role||r.draftIntent!==draftIntent)throw new ProjectError('原草稿准备与只读诊断归属不符',409);
  return {operation:view(settle?await finalize(r):r)};
 });}
 async function retryable(id,operationId,{retire=false}={}){return lock(async()=>{
  const saved=await read(operationId);
  if(saved?.workspaceId!==id)return false;
  const r=await finalize(saved);
  if(!r||!r.draftIntent||r.callbackReceived||!(r.state==='expired'||r.state==='cancelled'&&r.replacedBeforeClaim))return false;
  if(r.state==='expired'&&verifyAvailability){
   const available=await withIoDeadline(()=>verifyAvailability({binding:r.binding,connectionGeneration:r.connectionGeneration}));
   if(available?.status!=='available'||available.activity?.state!=='idle')return false;
  }
  const scope={projectId:id,bindingId:r.binding.id,threadId:r.binding.threadId,hostId:r.binding.host,role:r.role};
  return withUnclaimedQueuedDiagnostic?.({requestId:operationId,scope},retire?async()=>{
   if(!r.replacedBeforeClaim){
    r.cancelledFrom=r.state;r.state='cancelled';r.cancelledAt=now();r.replacedBeforeClaim=true;
    r.message='未领取的原检查已结束，保留原记录。';await save(r);
   }
   return true;
  }:undefined);
 });}
 // 状态核对不完成诊断、不核验原生证据；最终缓存复核与领取决定之间不让出执行权。
 async function snapshotRequest(envelope,decide){
  const saved=await read(envelope.requestId),cached=snapshots.get(envelope.requestId),r=terminalStates.includes(saved?.state)?saved:cached??saved,c=envelope.conversation;
  if(!r||r.workspaceId!==envelope.context?.projectId||r.binding.id!==c?.bindingGeneration||r.binding.threadId!==envelope.targetThreadId||r.role!==c?.role||r.binding.host!==c?.hostId||r.binding.projectId!==c?.codexProjectId)return decide({status:'unknown',claimable:false});
  const status=now()>=Math.min(r.expiresAt,r.claimBy??r.expiresAt)&&!terminalStates.includes(r.state)?'expired':r.state;
  return decide({status,claimable:['submitting','waiting'].includes(status)&&!r.callbackReceived});
 }
 async function prepare(id,input,{draftIntent,expectedBindingId,recoveryIntent,automaticVisual=false,visualRequestId,batchContexts}={}){return lock(async()=>{
  if(input.confirmed!==true)throw new ProjectError('请明确确认当前任务的只读宿主准备',409);
  const recoveryId=recoveryIntent?recoveryProbeId(id,input.role,recoveryIntent):null;
  if(recoveryId){const original=await read(recoveryId);if(original)return {operation:view(await finalize(original))};}
  const {binding,codexProject}=selection(id,input.role);
  if(expectedBindingId&&binding.id!==expectedBindingId)throw new ProjectError('原聊天绑定已变化，请重新核对业务能力。',409);
  const manifestFiles=new Map();
  for(const raw of clone(batchContexts??[input.context??input])){
   const context={...raw.context,...raw};delete context.context;
   if(context.kind==='visual-draft'&&context.pageId){
    const visual=visualPageState(service.current(id),context.pageId);
    if(visual.input?.digest===context.inputDigest)context.visualInput=clone(visual.input);
   }
   const {checks,manifest}=await checkArtifacts({id,input:context,binding});
   const blocked=checks.find(c=>c.id==='artifacts'&&!c.ready);
   if(blocked)throw new ProjectError(blocked.detail||'必要资料尚未就绪，请恢复原任务资料',409);
   for(const file of manifest.files){
    const prior=manifestFiles.get(file.path);
    if(prior&&prior.sha256!==file.sha256)throw new ProjectError('批量检查期间资料已变化，请核对原总览',409);
    manifestFiles.set(file.path,file);
   }
  }
  const previous=await evidence(id,input.role,binding),files=[...manifestFiles.values()].filter(f=>!previous?.files.some(old=>old.path===f.path&&old.sha256===f.sha256));
  const connectionGeneration=await getConnectionGeneration(),scope=hash({executionProtocol:diagnosticProtocol,id,role:input.role,binding:binding.id,connectionGeneration,files:files.map(f=>[f.path,f.sha256]),images:files.filter(f=>/\.(?:png|webp|jpe?g)$/i.test(f.path)).map(f=>f.path)}),key=recoveryId??(draftIntent?draftProbeId(id,input.role,draftIntent):'probe-'+(input.operationId?hash({scope,intent:input.operationId}):scope));
  const prior=await read(key);if(prior)return {operation:view(await finalize(prior))};
  if(!files.length&&previous){
   if(draftIntent)return {diagnosticBlocked:true,message:'原资料已有核验记录，请核对当前任务缺少的宿主能力'};
   return {operation:view(previous)};
  }
  // 操作身份用于重入，资料范围仅用于合并在途核对；结束的原操作不会被重新投递。
  const active=await read('scope-'+scope),scoped=await finalize(await read(active?.currentOperationId??'probe-'+scope));
  if(scoped&&!['failed','cancelled','expired','blocked'].includes(scoped.state)){
   if(draftIntent)return {diagnosticBlocked:true,message:'相同资料范围已有其他只读诊断，请先核对该操作'};
   return {operation:view(scoped)};
  }
  const createdAt=now(),callbackToken=randomBytes(32).toString('hex'),claimBy=automaticVisual?createdAt+claimWindowMs:null;
  const executionWindow=batchContexts?.length>1?batchExecutionWindowMs:executionWindowMs;
  const r={operationId:key,scope,workspaceId:id,role:input.role,binding:clone(binding),codexProject:clone(codexProject),connectionGeneration,files:files.map(f=>({path:f.path,sha256:f.sha256})),images:files.filter(f=>/\.(?:png|webp|jpe?g)$/i.test(f.path)).map(f=>f.path),createdAt,expiresAt:claimBy?claimBy+executionWindow:createdAt+30*60*1000,state:'prepared',tokenDigest:hash(callbackToken),...(draftIntent?{draftIntent}:{}),...(automaticVisual?{automaticVisual:true,claimBy,executionWindowMs:executionWindow}:{})};
  r.digest=hash({operationId:key,workspaceId:id,role:r.role,binding:r.binding,connectionGeneration,files:r.files,createdAt});
  const callbackUrl=origin+`/api/host/diagnostics/${key}/result`;
  await save(r);await save({schemaVersion:1,kind:'host-diagnostic-scope',operationId:'scope-'+scope,scope,workspaceId:id,role:r.role,bindingId:binding.id,connectionGeneration,currentOperationId:key});r.state='submitting';await save(r);
  if(expectedBindingId&&(await getConnectionGeneration()!==connectionGeneration||service.conversationState(id)[input.role]?.current?.id!==expectedBindingId)){
   r.state='blocked';r.deliveryOutcome='not-sent';r.message='聊天绑定或本机连接已变化，请核对当前连接。';await save(r);return {operation:view(r)};
  }
  try{
   const receipt=await withIoDeadline(async()=>({value:await transport.submit({requestId:key,targetThreadId:binding.threadId,conversation:{hostId:binding.host,codexProjectId:binding.projectId,targetThreadId:binding.threadId,workspaceId:id,role:input.role,bindingGeneration:binding.id,interfaceId:binding.interfaceId??null},text:'核对当前任务的宿主只读能力',context:{kind:'host-diagnostic',projectId:id,...(automaticVisual&&visualRequestId?{visualRequestId}:{})},callback:{url:callbackUrl,token:callbackToken},diagnostic:{executionProtocol:diagnosticProtocol,operationId:key,digest:r.digest,files:r.files,images:r.images,expiresAt:r.expiresAt,...(claimBy?{claimBy}:{})}})}));
   if(!receipt)throw new ProjectError('诊断投递超时',504);
   const {value}=receipt;
   if(value?.diagnosticMessage){r.deliveryMessage={path:value.diagnosticMessage.path,sha256:value.diagnosticMessage.sha256};for(const field of ['executionProtocol','runner','command','code'])if(value.diagnosticMessage[field]!==undefined)r[field]=clone(value.diagnosticMessage[field]);}
   r.state='waiting';r.message=value?.delivery==='direct'?'只读诊断已登记，等待原主聊天领取并回写':'只读诊断已投递，等待实际执行记录';
  }
  catch(error){r.state=error.delivery==='rejected'?'failed':'unknown';r.message=error.delivery==='rejected'?'诊断消息未被接收，原任务与输入保留':'诊断投递结果未知，请核对原操作；不会重复投递';}
  await save(r);return {operation:view(await finalize(r))};
 });}
 async function receive(operationId,token,input){return lock(async()=>{const r=await read(operationId);if(!r||!same(hash(token??''),r.tokenDigest))throw new ProjectError('宿主诊断凭据无效',403);await finalize(r);if(['cancelled','expired','blocked','failed'].includes(r.state))throw new ProjectError('宿主诊断已停止或失效，请核对原操作',409);if(input.operationId!==operationId||input.digest!==r.digest)throw new ProjectError('宿主诊断与原操作不符',409);r.callbackReceived=true;await save(r);return {operation:view(await finalize(r))};});}
 async function cancel(id,operationId){return lock(async()=>{const r=await read(operationId);if(!r||r.workspaceId!==id)throw new ProjectError('未找到本工程宿主诊断',404);if(!['verified','cancelled'].includes(r.state)){r.cancelledFrom=r.state;if(r.state==='prepared')r.deliveryOutcome='not-sent';r.cancelledAt=now();r.state='cancelled';r.message='只读诊断已停止，原实际执行状态保留；不接受迟到回写';await save(r);}return {operation:view(r)};});}
 async function sharedEvidence(id,role,binding,enabled){
  if(!enabled)return null;
  const otherRole=role==='planning'?'editing':'planning',state=service.conversationState(id);
  const current=state[role]?.current,peer=state[otherRole]?.current,proof=current?.currentSession;
  if(current?.id!==binding.id||!proof||!peer?.currentSession||
     peer.currentSession.operationId!==proof.operationId||peer.currentSession.digest!==proof.digest||
     !['host','projectId','threadId'].every(key=>current[key]===binding[key]&&current[key]===peer[key]))return null;
  const result=await evidence(id,otherRole,peer),latest=service.conversationState(id);
  return latest[role]?.current?.id===current.id&&latest[otherRole]?.current?.id===peer.id?result:null;
 }
 async function checkCapabilities({workspaceId,role,binding,sharedMainEvidence}){
  if(!binding)return {};
  const r=await evidence(workspaceId,role,binding),peer=await sharedEvidence(workspaceId,role,binding,sharedMainEvidence);
  return clone({...peer?.capabilities,...r?.capabilities});
 }
 async function verifyHostAccess({id,input,binding,manifest,sharedMainEvidence}){
  const role=input.role??binding.role,r=await evidence(id,role,binding),peer=await sharedEvidence(id,role,binding,sharedMainEvidence);
  return {status:r||peer?'verified':'unverified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,
   files:[...(r?.files??[]),...(peer?.files??[])].map(f=>({...f,readable:true})),message:r||peer?undefined:'当前资料尚未由本职责聊天实际读取；确认开始后自动核对'};
 }
 async function instructions(id,operationId){const r=await read(operationId);if(!r||r.workspaceId!==id)throw new ProjectError('未找到本工程宿主诊断',404);return {operation:view(r),code:r.executionProtocol===diagnosticProtocol?r.code:undefined};}
 return {setOrigin:value=>{origin=value;},prepare,inspect,inspectDraftIntent,inspectRecovery,snapshotRequest,receive,cancel,retryable,checkCapabilities,verifyHostAccess,instructions};
}
