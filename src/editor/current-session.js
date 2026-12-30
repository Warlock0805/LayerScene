import {mkdir,readFile,writeFile,rename,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectError} from './project-service.js';
import {replacementConversationTitle} from './conversation-bindings.js';
import {createCurrentSessionDelivery} from '../bridge/current-session-delivery.js';

const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const copy=value=>structuredClone(value);
const fail=(message,status=409)=>{throw new ProjectError(message,status);};
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,200}$/.test(value);
const marker='current-session-open-v1:';

// 当前聊天身份只由本机原生索引核验；会话凭据及交付记录均在工程之外。
export function createCurrentSession({service,verifyCurrentSession,verifyCurrentSessionContinuity,recoverCurrentSessionIdentity,verifyAvailability,inspectThread,inspectThreadProject,createMainThread,moveCreatedMainThread,transport,withRequestState,acknowledgeRequest,directory=join(service.root,'.current-sessions'),getConnectionGeneration,knownConnectionGeneration,now=()=>Date.now(),ttlMs=30*60*1000,renameFile=rename}){
 directory=resolve(directory);
 const challengeDirectory=join(directory,'challenges');
 let serial=Promise.resolve(),origin;const creating=new Set(),creationReturns=new Map();
 const lock=fn=>{const next=serial.catch(()=>{}).then(fn);serial=next;return next;};
 async function wake({session,requestId,token,handoffAcknowledgement,visualPreflight}){
  if(!origin)fail('宿主唤醒服务地址尚未就绪');
  const record=await ensureConnection(session.scope.projectId,session.scope.bindingId);
  if(verifyAvailability){
   const checked=await verifyAvailability({binding:record.binding,connectionGeneration:record.connectionGeneration});
   if(checked?.status!=='available')throw Object.assign(new Error(checked?.message??'当前宿主连接尚未核实'),{delivery:'rejected'});
  }
  assertFrozen(record,{bound:true});
  const base=origin+'/api/projects/'+session.scope.projectId+'/current-session',selectors={operationId:record.operationId,role:session.scope.role,requestId};
  return delivery.notifyIfPending({sessionId:session.sessionId,requestId,token},()=>transport.wake({
   requestId:'wake-'+requestId,targetThreadId:session.scope.threadId,text:visualPreflight?'核对本次生图需要的只读宿主能力':'处理工程主聊天已保存的原请求',
   ...(visualPreflight?{visualPreflight}:{}),...(handoffAcknowledgement?{handoffAcknowledgement:true}:{}),
   context:{kind:'current-session-wake',projectId:session.scope.projectId},
   currentSessionStatus:{url:base+'/request-status?'+new URLSearchParams(selectors)},
   currentSessionClaim:{url:base+'/claim',...selectors,sessionToken:token},
  }));
 }
 const delivery=createCurrentSessionDelivery({directory:join(directory,'delivery'),transport,withRequestState,acknowledgeRequest,now,...(transport?.wake?{wake}:{})});
 const file=id=>join(directory,hash(id)+'.json');
 async function read(id){try{return JSON.parse(await readFile(file(id),'utf8'));}catch(error){if(error.code==='ENOENT')return null;fail('当前聊天接入记录无法核对，请保留原操作');}}
 async function save(record){record.updatedAt=now();await mkdir(directory,{recursive:true,mode:0o700});const temporary=file(record.operationId)+'.'+randomUUID()+'.tmp';await writeFile(temporary,JSON.stringify(record),{mode:0o600,flag:'wx'});const waits=[20,40,80,160,200];for(let attempt=0;;attempt++)try{await renameFile(temporary,file(record.operationId));break;}catch(error){if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;await delay(waits[attempt]);}}
 const view=r=>({operationId:r.operationId,kind:'current-session',projectId:r.projectId,role:r.role,state:r.state,createdAt:r.createdAt,expiresAt:r.expiresAt,expired:now()>=r.expiresAt,previousBindingId:r.previousBindingId,binding:r.binding??null,session:r.session??null,message:r.message??null,challenge:copy(r.challenge)});
 function requireVerifier(){if(typeof verifyCurrentSession!=='function')fail('当前聊天的独立原生身份核验尚未接入',503);}
 function selection(id){return service.conversationState(id);}
 function stamp(state,role){return hash({project:state.codexProject,role,slot:state[role],...(state.projectSelectionGeneration?{projectSelectionGeneration:state.projectSelectionGeneration}:{})});}
 function sessionProof(r){if(!r.identity)fail('当前聊天缺少服务保存的原生核验身份');return {protocol:'current-session-open-v1',workspaceId:r.projectId,role:r.role,operationId:r.operationId,host:r.identity.host,projectId:r.identity.projectId,threadId:r.identity.threadId,digest:r.challenge.digest};}
 function assertFrozen(r,{bound=false,allowExpired=false,connectionGeneration=r.connectionGeneration}={}){
  if(now()<r.createdAt||!allowExpired&&now()>=r.expiresAt)fail('当前聊天接入已过期，请核对原操作');
  const state=selection(r.projectId);
  const expected=bound?(r.publishedProject??r.expectedProject):Object.hasOwn(r,'previousProject')?r.previousProject:r.expectedProject;
  if(!isDeepStrictEqual(state.codexProject,expected))fail('本工程选定的 Codex 项目已变化');
  if(knownConnectionGeneration()!==connectionGeneration)fail('本机连接代次已变化，请重新核对当前聊天');
  if(bound){if(state[r.role].current?.id!==r.binding?.id)fail('当前职责聊天绑定已变化');}
  else if(stamp(state,r.role)!==r.bindingGeneration||(state[r.role].current?.id??null)!==r.previousBindingId)fail('工程聊天绑定已变化，请核对原接续目标');
 }
 async function load(id,operationId){if(!validId(operationId))fail('当前聊天操作标识无效',400);const r=await read(operationId);if(!r||r.projectId!==id)fail('未找到本工程当前聊天接入',404);return r;}
 function rejectClientIdentity(input,allowProject=false){if(input.role!==undefined&&!['planning','editing'].includes(input.role))fail('当前聊天职责无效',400);if(Object.keys(input).some(key=>!['operationId','confirmed','role','threadId','sessionToken','requestId',...(allowProject?['codexProjectId']:[])].includes(key)))fail('当前聊天接入只接受查询选择器，身份须由原生记录核对',400);}
 async function begin(id,input){return lock(()=>prepareSession(id,input));}
 async function prepareSession(id,input){
  requireVerifier();rejectClientIdentity(input,true);
  if(input.confirmed!==true||!['planning','editing'].includes(input.role)||!validId(input.operationId))fail('请明确确认当前聊天接续职责及稳定操作标识',400);
  const previous=await read(input.operationId);if(previous){if(previous.projectId!==id||previous.role!==input.role||input.codexProjectId!==undefined&&input.codexProjectId!==previous.expectedProject.projectId)fail('原操作已冻结其他工程、职责或 Codex 项目');return {operation:view(previous)};}
  const state=selection(id);
  if(input.codexProjectId!==undefined&&!validId(input.codexProjectId))fail('Codex 项目查询选择器无效',400);
  if((state.codexProject&&state.codexProject.host!=='local')||(!state.codexProject&&!input.codexProjectId))fail('请先选择并保存本工程的本机 Codex 项目，或提供当前聊天的 Codex 项目查询选择器');
  if(state.codexProject&&input.codexProjectId!==undefined&&input.codexProjectId!==state.codexProject.projectId)fail('当前聊天项目查询选择器与工程已选项目不符');
  const createdAt=now(),r={operationId:input.operationId,projectId:id,role:input.role,state:'prepared',previousProject:copy(state.codexProject),expectedProject:copy(state.codexProject??{host:'local',projectId:input.codexProjectId}),previousBindingId:state[input.role].current?.id??null,bindingGeneration:stamp(state,input.role),projectSelectionGeneration:state.projectSelectionGeneration??0,connectionGeneration:await getConnectionGeneration(),createdAt,expiresAt:createdAt+ttlMs};
  const text=JSON.stringify({mode:'current-session-open-v1',operationId:r.operationId,workspaceId:id,codexProjectId:r.expectedProject.projectId,role:r.role,nonce:randomBytes(32).toString('hex'),bindingGeneration:r.bindingGeneration,connectionGeneration:r.connectionGeneration,createdAt,expiresAt:r.expiresAt});
  await mkdir(challengeDirectory,{recursive:true,mode:0o700});
  const path=join(challengeDirectory,randomUUID()+'.json');await writeFile(path,text,{mode:0o600,flag:'wx'});
  r.challenge={mode:'current-session-open-v1',operationId:r.operationId,digest:hash(text),createdAt,expiresAt:r.expiresAt,expectedHost:'local',expectedProject:copy(r.expectedProject),artifact:{path,sha256:hash(text)}};
  await save(r);return {operation:view(r),instructions:{tool:'open_in_codex',arguments:{target:{type:'file',path}},message:'在当前聊天打开精确挑战文件；使用默认当前聊天目标，然后提交当前聊天选择器核验。'}};
 }
 async function complete(id,input,{waitForNative=false}={}){return lock(async()=>{
  requireVerifier();rejectClientIdentity(input);
  const r=await load(id,input.operationId);
  if(r.creation&&!r.selection)fail('原创建结果尚待核对，不能另选聊天完成该操作');
  if(input.role!==undefined&&input.role!==r.role)fail('接入操作的职责与冻结范围不符');if(r.selection&&input.threadId!==r.selection.threadId)fail('当前接入只接受原先明确选择的主聊天',403);
  if(input.confirmed!==true||!validId(input.threadId))fail('请明确确认当前聊天接续，并提供当前聊天选择器',400);
  if(r.identity&&r.identity.threadId!==input.threadId)fail('原操作已有其他核验身份');
  await getConnectionGeneration();
  // 重入时按工程中已原子发布的 association 恢复，覆盖绑定成功后私有登记中断的窗口。
  const state=selection(id),association=state[r.role].associations?.find(a=>a.operationId===r.operationId&&a.input.evidence===marker+r.operationId);
  if(association){
   if(state[r.role].current?.id!==association.bindingId||association.input.binding.threadId!==input.threadId)fail('原当前聊天接续已被其他绑定替换');
   r.binding=copy(state[r.role].current);if(!isDeepStrictEqual(r.binding.currentSession,sessionProof(r)))fail('当前聊天绑定与服务保存的原生接入证明不符');assertFrozen(r,{bound:true});
  }else{
   assertFrozen(r);
   const identity=await verifyCurrentSession({proof:{threadId:input.threadId,projectId:r.expectedProject.projectId},challenge:copy(r.challenge)});
   if(!identity||identity.operationId!==r.operationId||identity.digest!==r.challenge.digest||identity.host!=='local'||identity.projectId!==r.expectedProject.projectId||identity.threadId!==input.threadId){
    if(waitForNative)return {operation:view(r)};
    fail('当前聊天的原生文件请求与工程项目身份尚未核验',403);
   }
   if(r.previousProject===null){if(typeof identity.projectName!=='string'||!identity.projectName.trim())fail('当前聊天的原生项目名称尚未核验',403);r.publishedProject={host:identity.host,projectId:identity.projectId,name:identity.projectName};}
   r.identity=copy(identity);r.state='verified';await save(r);
   assertFrozen(r);
   try{
    const currentSession=sessionProof(r);
    const saved=await service.bindConversation(id,{actor:'user',role:r.role,operationId:r.operationId,evidence:marker+r.operationId,...(r.previousBindingId?{previousBindingId:r.previousBindingId}:{}),binding:{host:identity.host,projectId:identity.projectId,threadId:identity.threadId,title:identity.threadTitle||'当前工作聊天'}},{currentSession,...(r.previousProject===null?{initialCodexProject:r.publishedProject}:{}),reverifyCurrentSession:async()=>{assertFrozen(r);return verifyCurrentSession({proof:{threadId:input.threadId,projectId:r.expectedProject.projectId},challenge:copy(r.challenge)});},beforePublish:()=>assertFrozen(r)});
    r.binding=copy(saved[r.role].current);
   }catch(error){if(error.status!==500)throw error;r.state='pending-save';r.message='原生身份已保留，原绑定保持有效；请重试原接入操作保存。';await save(r);return {operation:view(r)};}
  }
  if(r.state==='ready')return {operation:view(r)};
  r.state='pending-delivery';r.message='当前聊天绑定已保存，直接交付登记待完成。';await save(r);
  try{
   const registered=await delivery.register({operationId:r.operationId,scope:{projectId:id,bindingId:r.binding.id,threadId:r.binding.threadId,hostId:r.binding.host,role:r.role},expiresAt:r.expiresAt});
   const {token,...session}=registered;r.session=session;r.state='ready';r.message='当前聊天已接续本工程职责；业务按原请求范围领取。';await save(r);
   return {operation:view(r),...(token?{sessionToken:token}:{})};
  }catch(error){r.state='pending-delivery';r.message='当前聊天绑定已保存，直接交付尚未就绪；请重试原接入操作，后续请求保持阻止。';await save(r);return {operation:view(r)};}
 });}
 const scopedRecord=(record,role)=>record?.role===role?record:record?.additionalRoles?.[role]?{...record,role,...record.additionalRoles[role]}:null;
 const activeChallenge=r=>r.activeChallenge??r.challenge;
 function matchesActiveIdentity(r,identity){
  const challenge=activeChallenge(r);
  return !!identity&&challenge.operationId===r.operationId&&identity.operationId===r.operationId&&identity.digest===challenge.digest&&
   ['host','projectId','threadId'].every(key=>identity[key]===r.identity[key]);
 }
 const savedActiveIdentity=r=>[r.activeIdentity,r.renewal?.identity,r.identity].find(identity=>matchesActiveIdentity(r,identity));
 async function trustedRecord(projectId,bindingId){
  if(!projectId||!bindingId)return null;
  const state=service.conversationState(projectId),matches=['planning','editing'].flatMap(role=>(state[role].associations??[]).filter(a=>a.bindingId===bindingId&&a.input.evidence===marker+a.operationId).map(association=>({role,association}))),{role,association}=matches[0]??{};
  if(!association)return null;
  const r=scopedRecord(await read(association.operationId),role);
  if(matches.length!==1||!r||r.projectId!==projectId||r.role!==role||r.binding?.id!==bindingId||r.identity?.threadId!==association.input.binding.threadId||!isDeepStrictEqual(r.binding.currentSession,sessionProof(r)))fail('当前聊天私有接入记录尚未就绪，请核对原操作');
  return r;
 }
 async function ensureConnection(projectId,bindingId){return lock(async()=>{
  const scoped=await trustedRecord(projectId,bindingId);
  if(!scoped)return null;
  await getConnectionGeneration();
  assertFrozen(scoped,{bound:true,allowExpired:true});
  if(scoped.state!=='ready')fail('当前聊天直接交付尚未就绪，请核对原接入操作');
  const needsRenewal=scoped.expiresAt-now()<=ttlMs/2;
  if(!verifyCurrentSessionContinuity||(!needsRenewal&&savedActiveIdentity(scoped)))return scoped;
  const record=await load(projectId,scoped.operationId);
  const challenge=copy(activeChallenge(record));
  const original=savedActiveIdentity(record);
  const proof={threadId:record.identity.threadId,projectId:record.identity.projectId};
  const identity=original
   ?await verifyCurrentSessionContinuity({proof,challenge,identity:copy(original)})
   :await recoverCurrentSessionIdentity?.({proof,challenge});
  if(!matchesActiveIdentity(record,identity))fail(original?'原工程主聊天身份无法持续核对':'旧工程缺少与活动挑战匹配的身份，无法核对该挑战的原生文件事件',403);
  const available=await verifyAvailability?.({binding:scoped.binding,connectionGeneration:record.connectionGeneration});
  if(available?.status!=='available'||available.host!==identity.host||available.projectId!==identity.projectId||available.threadId!==identity.threadId||available.connectionGeneration!==record.connectionGeneration)fail('原工程主聊天当前不可用，请恢复连接后核对原请求');
  await getConnectionGeneration();assertFrozen(scoped,{bound:true,allowExpired:true});
  if(!original)record.activeIdentity=copy(identity);
  if(!needsRenewal){await save(record);return scopedRecord(record,scoped.role);}
  const expiresAt=now()+ttlMs;
  for(const role of [record.role,...Object.keys(record.additionalRoles??{})]){
   const current=scopedRecord(record,role);
   if(current.state!=='ready'||!current.session)fail('原主聊天职责交付尚未就绪');
   assertFrozen(current,{bound:true,allowExpired:true});
   const session=await delivery.renew({sessionId:current.session.sessionId,scope:current.session.scope,expiresAt});
   if(role===record.role)record.session=session;
   else record.additionalRoles[role].session=session;
  }
  assertFrozen(scoped,{bound:true,allowExpired:true});
  record.expiresAt=expiresAt;
  record.continuity={verifiedAt:now(),nativeEvidence:copy(identity.nativeEvidence)};
  await save(record);
  return scopedRecord(record,scoped.role);
 });}
 async function submit(envelope,options){
  try{
   const r=await ensureConnection(envelope.context?.projectId,envelope.conversation?.bindingGeneration);
   if(r){if(r.state!=='ready')fail('当前聊天直接交付尚未就绪，请核对原接入操作');await getConnectionGeneration();assertFrozen(r,{bound:true});}
  }catch(error){error.delivery='rejected';throw error;}
  return delivery.submit(envelope,options);
 }
 function handoffDeadline(record){
  const {context,conversation,targetThreadId,requestId}=record;
  if(!conversation)return undefined;
  return delivery.handoffDeadline({requestId,scope:{projectId:context.projectId,bindingId:conversation.bindingGeneration,
   threadId:targetThreadId,hostId:conversation.hostId,role:conversation.role}});
 }
 async function probeChallenge({workspaceId,bindingId,proof,challenge}){
  const r=await ensureConnection(workspaceId,bindingId);if(!r)return undefined;
  if(proof?.threadId!==r.binding.threadId||proof.projectId!==r.binding.projectId||challenge?.expectedHost!==r.binding.host)fail('宿主诊断与当前聊天私有归属不匹配');
  await getConnectionGeneration();assertFrozen(r,{bound:true});if(r.state!=='ready')fail('当前聊天直接交付尚未就绪');return {...copy(activeChallenge(r)),...(verifyCurrentSessionContinuity?{establishedIdentity:copy(savedActiveIdentity(r))}:{})};
 }
 async function inspect(id,operationId){const r=await load(id,operationId);return {operation:view(r),...(r.session?{delivery:await delivery.inspect({sessionId:r.session.sessionId})}:{})};}
 async function claim(id,input){
  rejectClientIdentity(input);
  const original=await load(id,input.operationId);
  let r=input.role===undefined?original:scopedRecord(original,input.role);
  if(!r)fail('领取职责与原接入范围不符');
  if(r.state!=='ready'||!r.session)fail('当前聊天直接交付尚未就绪');
  const selector={sessionId:r.session.sessionId,token:input.sessionToken,requestId:input.requestId};
  // 先核对原请求凭据，错误凭据不能触发连接维护。最终领取仍检查原请求执行状态。
  await delivery.requestStatus(selector).catch(error=>{if(error.reasonCode==='current-session-rejected')fail(error.message,error.status);throw error;});
  r=await ensureConnection(id,r.binding.id);
  await getConnectionGeneration();assertFrozen(r,{bound:true});
  const {acknowledgement,...result}=await delivery.claim(selector).catch(error=>{if(error.reasonCode==='current-session-rejected')fail(error.message,error.status);throw error;});
  return acknowledgement?{...result,acknowledgement:{url:origin+'/api/projects/'+id+'/current-session/acknowledge'}}:result;
 }
 async function acknowledge(id,input,bearer){
  if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).some(key=>!['operationId','role','requestId','sessionId','sha256'].includes(key))||
    input.role!==undefined&&!['planning','editing'].includes(input.role))fail('原请求接收回执格式无效',400);
  const original=await load(id,input.operationId),r=input.role===undefined?original:scopedRecord(original,input.role);
  if(!r||r.state!=='ready'||r.session?.sessionId!==input.sessionId||!r.session)
   fail('接收回执与原会话不匹配',403);
  const verifyScope=()=>assertFrozen(r,{bound:true});
  try{return await delivery.acknowledge({sessionId:input.sessionId,token:bearer,requestId:input.requestId,sha256:input.sha256},verifyScope);}
  catch(error){if(error.reasonCode==='current-session-rejected')fail(error.message,error.status);throw error;}
 }
 async function requestStatus(id,input){
  rejectClientIdentity(input);if(Object.keys(input).some(key=>!['operationId','role','sessionToken','requestId'].includes(key)))fail('原请求状态查询选择器无效',400);
  const original=await load(id,input.operationId),r=input.role===undefined?original:scopedRecord(original,input.role);
  if(!r||r.state!=='ready'||!r.session)fail('原请求状态查询范围无效',403);
  // 先以原请求凭据认证；状态读取不刷新连接、不续租或完成身份核验。
  const status=await delivery.requestStatus({sessionId:r.session.sessionId,token:input.sessionToken,requestId:input.requestId});
  if(status.claimable!==true)return status;
  if(!service.projects.has(id))return {...status,status:'unknown',claimable:false};
  assertFrozen(r,{bound:true,allowExpired:true});return status;
 }
 async function renewBegin(id,input){return lock(async()=>{
  requireVerifier();rejectClientIdentity(input);if(input.confirmed!==true)fail('请明确重新核验工程主聊天连接',400);const r=await load(id,input.operationId),generation=await getConnectionGeneration();assertFrozen(r,{bound:true,allowExpired:true,connectionGeneration:generation});
  if(!r.renewal||r.renewal.state==='completed'||now()>=r.renewal.challenge.expiresAt||r.renewal.connectionGeneration!==generation){
   const createdAt=now(),expiresAt=createdAt+ttlMs,text=JSON.stringify({mode:'current-session-open-v1',operationId:r.operationId,workspaceId:id,codexProjectId:r.expectedProject.projectId,role:r.role,renewal:true,connectionGeneration:generation,nonce:randomBytes(32).toString('hex'),createdAt,expiresAt}),path=join(challengeDirectory,randomUUID()+'.json');await writeFile(path,text,{mode:0o600,flag:'wx'});
   const identity=savedActiveIdentity(r);
   if(identity)r.activeIdentity=copy(identity);
   else delete r.activeIdentity;
   r.renewal={state:'prepared',connectionGeneration:generation,challenge:{mode:'current-session-open-v1',operationId:r.operationId,digest:hash(text),createdAt,expiresAt,expectedHost:'local',expectedProject:copy(r.expectedProject),artifact:{path,sha256:hash(text)}}};await save(r);
  }
  return {operation:{...view(r),challenge:copy(r.renewal.challenge)},instructions:{tool:'open_in_codex',arguments:{target:{type:'file',path:r.renewal.challenge.artifact.path}},message:'在同一工程主聊天打开此精确文件完成连接续期；沿原请求与原批准继续。'}};
 });}
 async function renewComplete(id,input){return lock(async()=>{
  requireVerifier();rejectClientIdentity(input);if(input.confirmed!==true)fail('请明确重新核验工程主聊天连接',400);const r=await load(id,input.operationId);await getConnectionGeneration();assertFrozen(r,{bound:true,allowExpired:true,connectionGeneration:r.renewal?.connectionGeneration});if(!r.renewal)fail('请先准备同一主聊天的新连接挑战');if(input.threadId!==r.identity.threadId)fail('连接续期必须属于原工程主聊天',403);
  if(r.renewal.state!=='completed'){const identity=await verifyCurrentSession({proof:{threadId:r.identity.threadId,projectId:r.expectedProject.projectId},challenge:copy(r.renewal.challenge)});if(!identity||identity.operationId!==r.operationId||identity.digest!==r.renewal.challenge.digest||['host','projectId','threadId'].some(key=>identity[key]!==r.identity[key]))fail('续期尚未取得同一主聊天的新原生文件核验',403);assertFrozen(r,{bound:true,allowExpired:true,connectionGeneration:r.renewal.connectionGeneration});r.renewal.identity=copy(identity);r.activeIdentity=copy(identity);r.connectionGeneration=r.renewal.connectionGeneration;r.activeChallenge=copy(r.renewal.challenge);r.expiresAt=Math.max(r.expiresAt,r.renewal.challenge.expiresAt);r.renewal.state='verified';r.state='pending-renewal';for(const value of Object.values(r.additionalRoles??{}))value.state='pending-renewal';await save(r);
   for(const scope of [r,...Object.keys(r.additionalRoles??{}).map(role=>scopedRecord(r,role))])if(scope.session){const session=await delivery.renew({sessionId:scope.session.sessionId,scope:scope.session.scope,expiresAt:r.expiresAt});if(scope.role===r.role)r.session=session;else r.additionalRoles[scope.role].session=session;}
   r.renewal.state='completed';r.state='ready';for(const value of Object.values(r.additionalRoles??{}))value.state='ready';await save(r);
  }
  return {operation:view(r),delivery:await delivery.inspect({sessionId:r.session.sessionId})};
 });}
 async function reuse(id,input,{expectedPeerId}={}){
 if(input.confirmed===true&&['planning','editing'].includes(input.role)){
  const other=selection(id)[input.role==='planning'?'editing':'planning'].current;
  if(expectedPeerId&&other?.id!==expectedPeerId)fail('工程主聊天已变化，请重新核对连接');
  if(other)await ensureConnection(id,other.id);
 }
 return lock(async()=>{
  requireVerifier();if(input.confirmed!==true||!['planning','editing'].includes(input.role)||Object.keys(input).some(key=>!['confirmed','role'].includes(key)))fail('请明确准备本工程主聊天职责',400);
  const state=selection(id),role=input.role,otherRole=role==='planning'?'editing':'planning',other=state[otherRole].current;
  if(expectedPeerId&&other?.id!==expectedPeerId)fail('工程主聊天已变化，请重新核对连接');
  if(!other)return {reused:false,message:'本工程尚无可复用的已核验主聊天，请准备或选择主聊天。'};
  const source=await trustedRecord(id,other.id);if(!source)return {reused:false,message:'原聊天缺少当前主聊天的独立核验证据，请核对原绑定。'};
  await getConnectionGeneration();assertFrozen(source,{bound:true});
  let record=await read(source.operationId),current=state[role].current;
  if(current){const trusted=await trustedRecord(id,current.id);if(trusted?.state==='ready'&&trusted.identity.threadId===source.identity.threadId)return {operation:view(trusted),reused:true};if(current.currentSession?.operationId!==source.operationId)fail('本职责已有其他聊天，请明确接续后再开始');}
  const scoped={...source,role},proof=sessionProof(scoped);
  const verify=async()=>{assertFrozen(source,{bound:true});const identity=await (verifyCurrentSessionContinuity??verifyCurrentSession)({proof:{threadId:source.identity.threadId,projectId:source.expectedProject.projectId},challenge:copy(activeChallenge(source)),identity:copy(savedActiveIdentity(source))});if(!matchesActiveIdentity(source,identity))fail('原主聊天原生身份已变化，请重新核验',403);return copy(source.identity);};
  if(!current){const saved=await service.bindConversation(id,{actor:'user',role,operationId:source.operationId,evidence:marker+source.operationId,binding:{host:source.identity.host,projectId:source.identity.projectId,threadId:source.identity.threadId,title:source.identity.threadTitle||'工程主聊天'}},{currentSession:proof,reverifyCurrentSession:verify,beforePublish:()=>assertFrozen(source,{bound:true})});current=saved[role].current;}
  if(!isDeepStrictEqual(current.currentSession,proof))fail('本职责保存的主聊天核验范围不一致');
  record.additionalRoles??={};record.additionalRoles[role]={binding:copy(current),state:'pending-delivery',session:null};await save(record);
  const registered=await delivery.register({operationId:'role-'+hash([source.operationId,role]),scope:{projectId:id,bindingId:current.id,threadId:current.threadId,hostId:current.host,role},expiresAt:source.expiresAt});
  const {token,...session}=registered;Object.assign(record.additionalRoles[role],{session,state:'ready'});await save(record);
  return {operation:view(scopedRecord(record,role)),reused:true,...(token?{sessionToken:token}:{})};
 });}
 function selectionView(r){
  const delivery=r.selection?.notification??r.creation?.delivery??null;
  const chosen=!!r.selection&&!r.creation;
  const state=r.state==='ready'?'bound':r.state==='pending-save'?'pending-save':r.selection?.notification?.status==='failed'||r.creation?.state==='failed'?'failed':chosen&&delivery?.status==='unknown'||r.creation?.state==='unknown'?'unknown':'pending';
  const operation={...view(r),inputDigest:r.challenge.digest,bindingGeneration:r.bindingGeneration,connectionGeneration:r.connectionGeneration,updatedAt:r.updatedAt??r.createdAt,resultReceived:!!(r.creation?.result||r.identity),bindingSaved:!!r.binding,creationPermissionGranted:!!r.creation,kind:r.creation?'threads.create':'threads.inspect',workspaceId:r.projectId,state:r.state==='ready'?'bound':chosen&&['failed','unknown'].includes(state)?state:['unknown','failed','pending-save'].includes(r.creation?.state)?r.creation.state:r.state==='prepared'?'initializing':r.state,delivery,message:r.state==='ready'?'所选主聊天已通过原生核验并保存。':r.message??r.selection?.message??r.creation?.message??'正在等待所选主聊天打开核验文件，叠境会自动核对。'};
  if(chosen||r.creation)operation.codexProjectId=r.expectedProject.projectId;
  if(r.projectSelectionGeneration)operation.projectSelectionGeneration=r.projectSelectionGeneration;
  if(r.creation){
   operation.creationAttempt=r.creation.attempt??1;
   operation.creationRetryAllowed=r.creation.state==='failed';
   if(operation.creationRetryAllowed)operation.message='桌面明确未接受创建。连接恢复后，可重试创建或选择已有聊天。';
   else if(state==='failed')operation.state='failed';
   else if(operation.expired&&state!=='bound')operation.message='原创建的核验已到期。可从已有聊天选择目标并重新核验，原创建记录仍可查询。';
   else if(!r.selection&&r.creation.preparationProblem){operation.state='action-required';operation.message=r.creation.preparationProblem;}
   else if(r.creation.state==='invoking')operation.message=r.creation.message;
  }
  if(r.creation?.result?.hostId==='local'&&validId(r.creation.result.threadId))
   operation.createdThreadId=r.creation.result.threadId;
  if(chosen){
   operation.selectedThreadId=r.selection.threadId;
   if(!['bound','failed'].includes(state)&&operation.expired)operation.message='原绑定核验已到期，保留原操作，请核对原记录。';
  }
  return {state:operation.state==='action-required'?'action-required':state,binding:r.binding??null,operation};
 }
 async function inspectSelection(operationId){
  if(!validId(operationId))return null;let r=await read(operationId);if(!r?.selection&&!r?.creation)return null;
  if(r.creation&&!r.selection)r=await resumeCreation(r);
  if(r.state!=='ready'&&(r.projectSelectionGeneration??0)!==(selection(r.projectId).projectSelectionGeneration??0)){
   const result=selectionView(r);
   result.operation.message='工程已更正项目。原聊天及创建记录保留在原项目。';
   return result;
  }
  const pending=r.selection&&r.selection.notification?.status!=='failed'&&
   ['prepared','verified','pending-save','pending-delivery'].includes(r.state)&&now()<r.expiresAt;
  if(pending){
   if(await getConnectionGeneration()!==r.connectionGeneration){
    const result=selectionView(r);result.operation.message='本机连接代次已变化，保留原绑定核验操作，请核对原记录。';return result;
   }
   await complete(r.projectId,{confirmed:true,operationId:r.operationId,role:r.role,threadId:r.selection.threadId},{waitForNative:true});
   r=await read(operationId);
  }
  return selectionView(r);
 }
 async function verifySelection(id,input){
  if(input?.confirmed!==true)fail('请明确核对同一次聊天绑定',400);
  const {operationId}=input;
  const original=await load(id,operationId);
  if(!original.selection){
   if(!original.creation)fail('原操作没有已保存的聊天选择',409);
   return selectionView(await resumeCreation(original));
  }
  if(original.state==='ready')return selectionView(original);
  await complete(id,{confirmed:true,operationId,role:original.role,threadId:original.selection.threadId});
  return selectionView(await load(id,operationId));
 }
 async function selectionRecords(id){let names;try{names=await readdir(directory);}catch(error){if(error.code==='ENOENT')return [];throw error;}const records=[];for(const name of names.filter(name=>/^[a-f0-9]{64}\.json$/.test(name))){const r=JSON.parse(await readFile(join(directory,name),'utf8'));if(r.projectId===id&&(r.selection||r.creation))records.push(r);}return records;}
 async function selectionHistory(id){return (await selectionRecords(id)).map(record=>selectionView(record).operation);}
 async function resumeCreation(record){
  let r=await lock(async()=>{const r=await load(record.projectId,record.operationId),returned=creationReturns.get(r.operationId);if(returned){r.creation={...r.creation,state:'created',delivery:{status:'received'},result:copy(returned),message:'真实创建返回已保全，等待新目标原生核验。'};try{await save(r);creationReturns.delete(r.operationId);}catch{r.creation.state='pending-save';r.creation.message='真实创建返回待保存，保留同次结果；请核对并保存原操作，不再创建。';}}else if(r.creation.state==='invoking'&&!creating.has(r.operationId)){r.creation.state='unknown';r.creation.message='原聊天创建结果未知；请核对原操作与宿主结果，不会再次创建。';await save(r);}return r;});
  if(r.creation.state==='created'&&!r.selection&&now()<r.expiresAt){
   const result=r.creation.result;
   if(result?.hostId!=='local'||!validId(result.threadId)){r.creation.state='unknown';r.creation.message='原创建尚未返回可核验的正式聊天标识；保留同次返回，不会再次创建。';await save(r);return r;}
   try{await prepareSelected(r.projectId,{confirmed:true,operationId:r.operationId,role:r.role,threadId:result.threadId});r=await load(r.projectId,r.operationId);}
   catch(error){
    const reason=error instanceof ProjectError?error.message:'本机核验准备记录暂时无法保存';
    const message=`新聊天已创建，绑定尚未完成。${reason}。处理后点击「核对原创建」。`;
    r=await lock(async()=>{const latest=await load(r.projectId,r.operationId);
     if(!latest.selection&&latest.creation.preparationProblem!==message){latest.creation.preparationProblem=message;await save(latest);}
     return latest;
    });
   }
  }
  return r;
 }
 async function verifyCreatedProject(r,query){
  const projectName=r.expectedProject.name??'所选 Codex 项目';
  const status=await inspectThreadProject?.(query);
  if(status==='other-project')fail(`Codex 聊天已有其他项目归属，请在 Codex 将原聊天移到「${projectName}」`);
  if(status!=='unassigned')fail(`无法核实原聊天在「${projectName}」的归属，请在 Codex 核对原聊天所在项目`);
  if(!moveCreatedMainThread)fail(`当前桌面不支持自动补齐归属，请在 Codex 将原聊天移到「${projectName}」`);
  let moved=false;
  if(!r.creation.projectMoveAttempted){
   if(moveCreatedMainThread.available?.()===false)fail('桌面尚未连接，请在 Codex 打开画布后核对原创建。',503);
   assertFrozen(r);
   r.creation.projectMoveAttempted=true;await save(r);
   try{await moveCreatedMainThread(query);moved=true;}
   catch(error){r.creation.projectMoveProblem=typeof error.message==='string'?error.message.slice(0,240):'未取得桌面操作结果';await save(r);}
  }
  let actual=await inspectThread(query);
  for(const pause of moved?[150,400,800]:[]){if(actual)break;await delay(pause);actual=await inspectThread(query);}
  if(actual&&!actual.archived&&actual.host==='local')return actual;
  if(r.creation.projectMoveProblem)fail(`自动补齐项目归属未完成（${r.creation.projectMoveProblem}），请在 Codex 核对原聊天归属，必要时移到「${projectName}」`);
  fail(`Codex 尚未确认归属已补齐，请在 Codex 检查原聊天是否已归入「${projectName}」`);
 }
 async function create(id,input,{legacyOperationId}={}){
  if(!createMainThread||createMainThread.available?.()===false)fail('当前桌面尚未接入自动创建契约',503);
  if(input.confirmed!==true||!['planning','editing'].includes(input.role))fail('请明确准备本工程主聊天职责',400);
  const state=selection(id),continuation=input.previousBindingId!==undefined;
  if(!state.codexProject||state.codexProject.host!=='local')fail('请先选择本工程的本机 Codex 项目');
  if(continuation?state[input.role].current?.id!==input.previousBindingId:state.planning.current||state.editing.current)
   fail(continuation?'当前聊天已变化，请核对绑定后再更换':'自动首次创建只适用于已选项目且尚无主聊天的工程');
  const prefix=continuation?'replace-main-':'first-main-';
  const root=continuation?(await selectionRecords(id)).find(r=>r.creation?.attempt===1&&r.role===input.role&&
   r.previousBindingId===input.previousBindingId&&(r.projectSelectionGeneration??0)===(state.projectSelectionGeneration??0)):null;
  let operationId=root?.operationId??legacyOperationId??prefix+hash(continuation?
   [id,input.role,input.previousBindingId]:[id,state.codexProject.host,state.codexProject.projectId,...(state.projectSelectionGeneration?[state.projectSelectionGeneration]:[])]);
  let old=await read(operationId),attempt=1;
  while(old?.creation?.state==='failed'){
   // 同一次明确重试始终落在同一个后继操作。未知、已创建及待保存结果继续沿原标识核对。
   const nextId=prefix+hash([old.operationId]),next=await read(nextId);
   if(!next?.creation&&(!(continuation||input.firstChat===true)||input.retryCreationId!==old.operationId))break;
   operationId=nextId;old=next;attempt++;
  }
  if(old?.creation)return selectionView(await resumeCreation(old));
  if(input.retryCreationId&&attempt===1)fail('原聊天创建不属于当前项目或已变化，请刷新后重新核对');
  await begin(id,{confirmed:true,role:old?.role??input.role,operationId,codexProjectId:state.codexProject.projectId});
  const r=await load(id,operationId);
  if(continuation&&r.previousBindingId!==input.previousBindingId)fail('当前聊天已变化，请核对绑定后再更换');
  const name=service.current(id).name;
  const title=continuation?replacementConversationTitle(name,r.role,state[r.role]):name+' · 工程主聊天';
  r.creation={attempt,state:'invoking',delivery:{status:'submitting'},message:'已保存单次创建许可，正在通过既有桌面准备工程主聊天；业务尚未派发。'};
  await save(r);creating.add(operationId);
  setImmediate(()=>{void(async()=>{try{try{await getConnectionGeneration();assertFrozen(r);}catch(error){error.delivery='rejected';throw error;}const result=await createMainThread({operationId,projectId:r.expectedProject.projectId,title,prompt:'这是用户从 LayerScene 编辑器创建的工程主聊天。本轮只回复「工程主聊天已创建。」并立即结束当前回合。不要等待或轮询后续消息，不要调用工具或执行业务。身份核验通知会在后续独立回合送达。'});creationReturns.set(operationId,copy(result));}catch(error){await lock(async()=>{const latest=await load(id,operationId);latest.creation={...latest.creation,state:error.delivery==='rejected'?'failed':'unknown',delivery:{status:error.delivery==='rejected'?'failed':'unknown'},message:error.delivery==='rejected'?'桌面未接受创建，请核对原操作与当前连接。':'聊天创建结果未知，请核对原操作，不会再次创建。'};await save(latest);});}finally{creating.delete(operationId);}await resumeCreation(r);})().catch(()=>{});});return selectionView(r);
 }
 async function prepareSelected(id,input,{existingOnly=false}={}){
  if(input.confirmed!==true||!validId(input.threadId)||!validId(input.operationId)||!['planning','editing'].includes(input.role)){
   if(existingOnly)return null;
   fail('请明确选择本工程主聊天',400);
  }
  return lock(async()=>{
   const previous=await read(input.operationId);
   const current=selection(id),selected=current.codexProject,binding=current[input.role].current;
   const matches=r=>!r.creation&&r.role===input.role&&(r.projectSelectionGeneration??0)===(current.projectSelectionGeneration??0)&&(r.previousBindingId===(binding?.id??null)||r.operationId===binding?.currentSession?.operationId)&&r.expectedProject.host===selected?.host&&r.expectedProject.projectId===selected?.projectId&&r.selection?.threadId===input.threadId;
   if(previous?.projectId===id&&matches(previous))return selectionView(previous);
   if(!previous||previous.projectId===id&&previous.role===input.role&&!previous.selection&&!previous.creation){
    const records=await selectionRecords(id);
    const original=records.filter(r=>matches(r)&&(r.state==='ready'?r.binding?.id===binding?.id:r.selection.notification?.status!=='failed')).sort((a,b)=>a.createdAt-b.createdAt)[0];
    if(original)return selectionView(original);
   }
   if(existingOnly){
    if(previous)fail('原操作已冻结其他工程、职责、Codex 项目或主聊天');
    return null;
   }
   if(!inspectThread||!transport?.submit)fail('当前宿主尚未接入所选聊天的独立核验准备',503);
   await prepareSession(id,{confirmed:true,role:input.role,operationId:input.operationId});
   const r=await load(id,input.operationId);if(r.selection){if(r.selection.threadId!==input.threadId)fail('原操作已经冻结其他主聊天');return selectionView(r);}await getConnectionGeneration();assertFrozen(r);
   if(r.creation&&r.creation.result?.threadId!==input.threadId)fail('只接受原创建返回的新目标聊天',403);
   const query={threadId:input.threadId,projectId:r.expectedProject.projectId};
   let actual=await inspectThread(query);
   if(!actual&&r.creation)actual=await verifyCreatedProject(r,query);
   if(!actual||actual.archived||actual.host!=='local')fail('所选聊天的原生项目归属尚未核对',403);
   if(verifyAvailability){const status=await verifyAvailability({binding:{host:actual.host,projectId:actual.projectId,threadId:actual.threadId},connectionGeneration:r.connectionGeneration});if(status?.status!=='available')fail(status?.message??'所选聊天的桌面连接尚未就绪；请恢复连接后核对原选择',503);}
   assertFrozen(r);
   const token=randomBytes(32).toString('hex');r.selection={threadId:input.threadId,tokenDigest:hash(token),notification:{status:'submitting'}};await save(r);
   const dispatch=async()=>{
    let patch;
    try{
     try{assertFrozen(r);}catch(error){error.delivery='rejected';throw error;}
     await transport.submit({requestId:'prepare-'+hash(r.operationId),targetThreadId:r.selection.threadId,text:'核验用户选择的工程主聊天',context:{kind:'current-session-prepare',projectId:id,imageCalls:0},currentSessionPreparation:{challenge:copy(r.challenge),completion:{url:origin+'/api/projects/'+id+'/current-session/complete',token,body:{confirmed:true,operationId:r.operationId,role:r.role,threadId:r.selection.threadId}}}});
     patch={notification:{status:'queued'},message:'核验通知已排队，等待所选主聊天打开核验文件。叠境会自动核对并保存。'};
    }catch(error){
     patch={notification:{status:error.delivery==='rejected'?'failed':'unknown'},message:error.delivery==='rejected'?'所选主聊天未接收核验通知；原选择已保留，请恢复连接后核对。':'所选主聊天核验通知接收未知；请核对原操作，不重复选择或投递。'};
    }
    await lock(async()=>{const latest=await load(id,r.operationId);Object.assign(latest.selection,patch);await save(latest);});
   };
   setImmediate(()=>{void dispatch().catch(()=>{});});
   return selectionView(r);
  });
 }
 async function completeSelected(id,bearer,input){const r=await load(id,input.operationId);if(!r.selection||typeof bearer!=='string'||!timingSafeEqual(Buffer.from(r.selection.tokenDigest),Buffer.from(hash(bearer))))fail('所选主聊天核验凭据不匹配',403);if(input.threadId!==r.selection.threadId)fail('核验回写不是原先选择的主聊天',403);return complete(id,input);}
 async function inspectBinding(projectId,bindingId){let r=await trustedRecord(projectId,bindingId);if(!r)return null;try{r=await ensureConnection(projectId,bindingId);await getConnectionGeneration();assertFrozen(r,{bound:true});if(r.state!=='ready')fail('当前聊天直接交付尚未就绪，请核对原接入操作');return {verified:true,expiresAt:r.expiresAt,operationId:r.operationId};}catch(error){return {verified:false,operationId:r.operationId,message:error.message+'；请沿原接入记录重新核验。'};}}
 return {begin,complete,inspect,claim,acknowledge,requestStatus,submit,handoffDeadline,activateComponentHandoff:delivery.activateComponentHandoff,unclaimedDiagnosticWake:delivery.unclaimedDiagnosticWake,withUnclaimedQueuedDiagnostic:delivery.withUnclaimedQueuedDiagnostic,diagnosticWakeEvidence:delivery.diagnosticWakeEvidence,probeChallenge,inspectBinding,create,prepareSelected,completeSelected,inspectSelection,verifySelection,selectionHistory,reuse,renewBegin,renewComplete,challengeDirectory,setOrigin:value=>{origin=value;}};
}
