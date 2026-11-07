import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {createCurrentSessionDelivery} from '../bridge/current-session-delivery.js';

const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const copy=value=>structuredClone(value);
const fail=(message,status=409)=>{throw new ProjectError(message,status);};
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,200}$/.test(value);
const marker='current-session-open-v1:';

// 当前聊天身份只由本机原生索引核验；会话凭据及交付记录均在工程之外。
export function createCurrentSession({service,verifyCurrentSession,transport,directory=join(service.root,'.current-sessions'),getConnectionGeneration,knownConnectionGeneration,now=()=>Date.now(),ttlMs=30*60*1000}){
 directory=resolve(directory);
 const challengeDirectory=join(directory,'challenges');
 let serial=Promise.resolve();
 const lock=fn=>{const next=serial.catch(()=>{}).then(fn);serial=next;return next;};
 const delivery=createCurrentSessionDelivery({directory:join(directory,'delivery'),transport,now});
 const file=id=>join(directory,hash(id)+'.json');
 async function read(id){try{return JSON.parse(await readFile(file(id),'utf8'));}catch(error){if(error.code==='ENOENT')return null;fail('当前聊天接入记录无法核对，请保留原操作');}}
 async function save(record){await mkdir(directory,{recursive:true,mode:0o700});const temporary=file(record.operationId)+'.'+randomUUID()+'.tmp';await writeFile(temporary,JSON.stringify(record),{mode:0o600,flag:'wx'});await rename(temporary,file(record.operationId));}
 const view=r=>({operationId:r.operationId,kind:'current-session',projectId:r.projectId,role:r.role,state:r.state,createdAt:r.createdAt,expiresAt:r.expiresAt,expired:now()>=r.expiresAt,previousBindingId:r.previousBindingId,binding:r.binding??null,session:r.session??null,message:r.message??null,challenge:copy(r.challenge)});
 function requireVerifier(){if(typeof verifyCurrentSession!=='function')fail('当前聊天的独立原生身份核验尚未接入',503);}
 function selection(id){return service.conversationState(id);}
 function stamp(state,role){return hash({project:state.codexProject,role,slot:state[role]});}
 function sessionProof(r){if(!r.identity)fail('当前聊天缺少服务保存的原生核验身份');return {protocol:'current-session-open-v1',workspaceId:r.projectId,role:r.role,operationId:r.operationId,host:r.identity.host,projectId:r.identity.projectId,threadId:r.identity.threadId,digest:r.challenge.digest};}
 function assertFrozen(r,{bound=false}={}){
  if(now()<r.createdAt||now()>=r.expiresAt)fail('当前聊天接入已过期，请核对原操作');
  const state=selection(r.projectId);
  const expected=bound?(r.publishedProject??r.expectedProject):Object.hasOwn(r,'previousProject')?r.previousProject:r.expectedProject;
  if(!isDeepStrictEqual(state.codexProject,expected))fail('本工程选定的 Codex 项目已变化');
  if(knownConnectionGeneration()!==r.connectionGeneration)fail('本机连接代次已变化，请重新核对当前聊天');
  if(bound){if(state[r.role].current?.id!==r.binding?.id)fail('当前职责聊天绑定已变化');}
  else if(stamp(state,r.role)!==r.bindingGeneration||(state[r.role].current?.id??null)!==r.previousBindingId)fail('工程聊天绑定已变化，请核对原接续目标');
 }
 async function load(id,operationId){if(!validId(operationId))fail('当前聊天操作标识无效',400);const r=await read(operationId);if(!r||r.projectId!==id)fail('未找到本工程当前聊天接入',404);return r;}
 function rejectClientIdentity(input,allowProject=false){if(input.role!==undefined&&!['planning','editing'].includes(input.role))fail('当前聊天职责无效',400);if(Object.keys(input).some(key=>!['operationId','confirmed','role','threadId','sessionToken','requestId',...(allowProject?['codexProjectId']:[])].includes(key)))fail('当前聊天接入只接受查询选择器，身份须由原生记录核对',400);}
 async function begin(id,input){return lock(async()=>{
  requireVerifier();rejectClientIdentity(input,true);
  if(input.confirmed!==true||!['planning','editing'].includes(input.role)||!validId(input.operationId))fail('请明确确认当前聊天接续职责及稳定操作标识',400);
  const previous=await read(input.operationId);if(previous){if(previous.projectId!==id||previous.role!==input.role||input.codexProjectId!==undefined&&input.codexProjectId!==previous.expectedProject.projectId)fail('原操作已冻结其他工程、职责或 Codex 项目');return {operation:view(previous)};}
  const state=selection(id);
  if(input.codexProjectId!==undefined&&!validId(input.codexProjectId))fail('Codex 项目查询选择器无效',400);
  if((state.codexProject&&state.codexProject.host!=='local')||(!state.codexProject&&!input.codexProjectId))fail('请先选择并保存本工程的本机 Codex 项目，或提供当前聊天的 Codex 项目查询选择器');
  if(state.codexProject&&input.codexProjectId!==undefined&&input.codexProjectId!==state.codexProject.projectId)fail('当前聊天项目查询选择器与工程已选项目不符');
  const createdAt=now(),r={operationId:input.operationId,projectId:id,role:input.role,state:'prepared',previousProject:copy(state.codexProject),expectedProject:copy(state.codexProject??{host:'local',projectId:input.codexProjectId}),previousBindingId:state[input.role].current?.id??null,bindingGeneration:stamp(state,input.role),connectionGeneration:await getConnectionGeneration(),createdAt,expiresAt:createdAt+ttlMs};
  const text=JSON.stringify({mode:'current-session-open-v1',operationId:r.operationId,projectId:id,role:r.role,nonce:randomBytes(32).toString('hex'),bindingGeneration:r.bindingGeneration,connectionGeneration:r.connectionGeneration,createdAt,expiresAt:r.expiresAt});
  await mkdir(challengeDirectory,{recursive:true,mode:0o700});
  const path=join(challengeDirectory,randomUUID()+'.json');await writeFile(path,text,{mode:0o600,flag:'wx'});
  r.challenge={mode:'current-session-open-v1',operationId:r.operationId,digest:hash(text),createdAt,expiresAt:r.expiresAt,expectedHost:'local',expectedProject:copy(r.expectedProject),artifact:{path,sha256:hash(text)}};
  await save(r);return {operation:view(r),instructions:{tool:'open_in_codex',arguments:{target:{type:'file',path}},message:'在当前聊天打开精确挑战文件；使用默认当前聊天目标，然后提交当前聊天选择器核验。'}};
 });}
 async function complete(id,input){return lock(async()=>{
  requireVerifier();rejectClientIdentity(input);
  const r=await load(id,input.operationId);
  if(input.role!==undefined&&input.role!==r.role)fail('接入操作的职责与冻结范围不符');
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
   if(!identity||identity.operationId!==r.operationId||identity.digest!==r.challenge.digest||identity.host!=='local'||identity.projectId!==r.expectedProject.projectId||identity.threadId!==input.threadId)fail('当前聊天的原生文件请求与工程项目身份尚未核验',403);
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
 async function trustedRecord(projectId,bindingId){
  if(!projectId||!bindingId)return null;
  const state=service.conversationState(projectId),matches=['planning','editing'].flatMap(role=>(state[role].associations??[]).filter(a=>a.bindingId===bindingId&&a.input.evidence===marker+a.operationId).map(association=>({role,association}))),{role,association}=matches[0]??{};
  if(!association)return null;
  const r=await read(association.operationId);
  if(matches.length!==1||!r||r.projectId!==projectId||r.role!==role||r.binding?.id!==bindingId||r.identity?.threadId!==association.input.binding.threadId||!isDeepStrictEqual(r.binding.currentSession,sessionProof(r)))fail('当前聊天私有接入记录尚未就绪，请核对原操作');
  return r;
 }
 async function submit(envelope){
  try{
   const r=await trustedRecord(envelope.context?.projectId,envelope.conversation?.bindingGeneration);
   if(r){if(r.state!=='ready')fail('当前聊天直接交付尚未就绪，请核对原接入操作');await getConnectionGeneration();assertFrozen(r,{bound:true});}
  }catch(error){error.delivery='rejected';throw error;}
  return delivery.submit(envelope);
 }
 async function probeChallenge({workspaceId,bindingId,proof,challenge}){
  const r=await trustedRecord(workspaceId,bindingId);if(!r)return undefined;
  if(proof?.threadId!==r.binding.threadId||proof.projectId!==r.binding.projectId||challenge?.expectedHost!==r.binding.host)fail('宿主诊断与当前聊天私有归属不匹配');
  await getConnectionGeneration();assertFrozen(r,{bound:true});if(r.state!=='ready')fail('当前聊天直接交付尚未就绪');return copy(r.challenge);
 }
 async function inspect(id,operationId){const r=await load(id,operationId);return {operation:view(r),...(r.session?{delivery:await delivery.inspect({sessionId:r.session.sessionId})}:{})};}
 async function claim(id,input){rejectClientIdentity(input);const r=await load(id,input.operationId);if(input.role!==undefined&&input.role!==r.role)fail('领取职责与原接入范围不符');await getConnectionGeneration();assertFrozen(r,{bound:true});if(r.state!=='ready'||!r.session)fail('当前聊天直接交付尚未就绪');return delivery.claim({sessionId:r.session.sessionId,token:input.sessionToken,requestId:input.requestId});}
 return {begin,complete,inspect,claim,submit,probeChallenge,challengeDirectory};
}
