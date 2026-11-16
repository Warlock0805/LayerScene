import {randomUUID,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,readdir,stat} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ProjectError} from './project-service.js';
import {conversationBindingOperation} from './conversation-bindings.js';
import {pendingResourceWork} from './resource-presence.js';
import {createScopedArtifacts} from './scoped-artifacts.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(message,status=409)=>{throw new ProjectError(message,status);};
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const execute=promisify(execFile);
// 系统只确认打开请求已交给协议处理程序。
export async function openCodexLink(url){
 try{
  if(process.platform==='win32')await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command','Start-Process -FilePath $env:LAYERSCENE_CODEX_LINK -ErrorAction Stop'],{windowsHide:true,timeout:10000,env:{...process.env,LAYERSCENE_CODEX_LINK:url}});
  else await execute(process.platform==='darwin'?'open':'xdg-open',[url],{timeout:10000});
  return {status:'accepted'};
 }catch(error){
  if(error.killed||error.signal)return {status:'unknown'};
  return {status:'rejected',message:'无法打开 Codex，请检查客户端安装及 codex:// 链接关联。'};
 }
}

export async function openCodexDraft(url){
 const receipt=await openCodexLink(url);
 if(receipt.status==='accepted')return {status:'opened'};
 if(receipt.status==='rejected')fail('无法打开Codex，请检查客户端安装及 codex:// 链接关联；连接单已保留。',503);
 return receipt;
}

// verifyIdentity 是宿主信任边界：只允许本机服务适配器提供，HTTP正文不能选择验证器或信任根。
export function createManualBinding({service,privateDirectory=join(process.env.LOCALAPPDATA||join(homedir(),'AppData','Local'),'LayerScene'),openClient=openCodexDraft,verifyIdentity,inspectCurrentSession,checkArtifacts=createScopedArtifacts({service}).check,now=()=>Date.now(),ttlMs=30*60*1000,getConnectionGeneration=async()=>0,knownConnectionGeneration=()=>0,renameFile=rename}={}){
 const directory=join(privateDirectory,'.connection-orders');let origin='';let serial=Promise.resolve();
 const lock=fn=>{const p=serial.catch(()=>{}).then(fn);serial=p;return p;};
 const file=id=>{if(!/^[0-9a-f-]{36}$/.test(id))fail('连接单标识无效',400);return join(directory,id+'.json');};
 async function save(order){
  order.updatedAt=now();await mkdir(directory,{recursive:true,mode:0o700});const destination=file(order.id),temporary=destination+'.'+randomUUID()+'.tmp',waits=[20,40,80,160,200];await writeFile(temporary,JSON.stringify(order),{flag:'wx',mode:0o600});
  for(let attempt=0;;attempt++)try{await renameFile(temporary,destination);break;}catch(error){
   if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;
   const target=await stat(destination).catch(()=>null);if(!target?.isFile()||!(target.mode&0o200))throw error;
   // 仅重试同一原子替换；原身份核验、返回与业务派发不重新执行。
   await delay(waits[attempt]);
  }
 }
 async function read(id){try{return JSON.parse(await readFile(file(id),'utf8'));}catch(error){if(error.status)throw error;fail('未找到本机连接单，请在原工程核对',404);}}
 const stamp=project=>hash({codexProject:project.conversationBindings.codexProject,planning:project.conversationBindings.planning.current,generation:project.conversationBindings.generation??0});
 async function orders(projectId){let names;try{names=await readdir(directory);}catch(error){if(error.code==='ENOENT')return [];throw error;}const values=[];for(const name of names.filter(n=>/^[0-9a-f-]{36}\.json$/.test(n))){const o=await read(name.slice(0,-5));if(o.projectId===projectId&&o.dataRoot===resolve(service.root))values.push(o);}return values.sort((a,b)=>b.createdAt-a.createdAt);}
 const handoffHint='可查看原连接说明，在已打开的Codex目标聊天中手动发送，再核对同一连接单的结果。';
 const initializationPrompt=order=>`请仅初始化LayerScene连接：读取本机连接单 ${file(order.id)}，核对SHA-256 ${order.digest}，createdAt/expiresAt 按 Unix 毫秒数用 Number 校验，按单内范围核验实际接收聊天身份并回写；不要分析、制作或生成图片。`;
 function view(order,connectionGeneration){if(!order)return null;const handoff=['opening','awaiting-return','open-failed','open-unknown'].includes(order.state)&&!order.resultDigest&&now()<=order.expiresAt&&stamp(service.current(order.projectId))===order.generation&&(order.connectionGeneration??0)===connectionGeneration?{path:file(order.id),digest:order.digest,projectId:order.projectId,projectName:order.summary.projectName,operationId:order.id,createdAt:order.createdAt,expiresAt:order.expiresAt,prompt:initializationPrompt(order)}:null;return {id:order.id,kind:order.kind,projectId:order.projectId,role:order.role,state:order.state,createdAt:order.createdAt,updatedAt:order.updatedAt??order.createdAt,bindingGeneration:order.generation,inputDigest:order.digest,resultReceived:!!order.resultDigest,bindingSaved:order.state==='bound',expiresAt:order.expiresAt,checkedAt:order.checkedAt,message:order.state==='open-failed'?(order.message??'打开Codex失败。').replace(' 可停止原连接单，修复客户端后再次两次点击绑定项目。','')+(handoff?' '+handoffHint:' 原连接单当前状态仅供核对。'):order.message,identity:order.identity??null,digest:order.digest,connectionGeneration:order.connectionGeneration??0,expired:now()>order.expiresAt,handoff};}
 async function inspect(projectId){
  const project=service.current(projectId),order=(await orders(projectId))[0],selected=project.conversationBindings.codexProject,bindings=[project.conversationBindings.planning.current,project.conversationBindings.editing.current].filter(Boolean),generation=await getConnectionGeneration();
  const currentSessions=await Promise.all(bindings.map(current=>inspectCurrentSession?.(projectId,current.id))),sessionVerified=currentSessions.some(value=>value?.verified===true),sessionMessage=currentSessions.find(value=>value?.verified===false)?.message;
  const savedBinding=!!selected&&bindings.length>0,bound=savedBinding&&(sessionVerified||bindings.some(current=>!!current.connectionOrderId&&!!current.verifiedAt&&current.host===selected.host&&current.projectId===selected.projectId&&(current.connectionGeneration??0)===generation));
  return {bound,savedBinding,bindingStatus:bound?'verified':savedBinding?'saved-unverified':'unbound',operation:view(order,generation),identityVerification:verifyIdentity?'available':'unavailable',message:bound?'工程主聊天身份已核验并保存；业务能力与执行状态按当前任务核对。':savedBinding?(sessionMessage??'已保存职责聊天记录，当前真实身份及可用性待核对。'):verifyIdentity?'等待实际接收聊天返回可信宿主身份。':'当前未取得接收聊天的可信身份与项目归属验证契约；回写会保持未绑定。',project:structuredClone(project)};
 }
 async function begin(projectId,input){return lock(async()=>{
  const p=service.current(projectId),kind=input?.kind??'manual-binding',recovery=kind==='chat-recovery',role=input?.role??'planning';if(!['manual-binding','project-change','chat-recovery'].includes(kind))fail('连接单用途无效',400);if(!['planning','editing'].includes(role)||kind!=='manual-binding'&&role!=='planning')fail('连接单职责无效',400);if(input?.confirmed!==true)fail('请先阅读说明，再次明确点击绑定项目',400);
  let order=(await orders(projectId))[0];
  if(order?.state==='bound'&&kind==='manual-binding')return inspect(projectId);
  if(order&&!['cancelled','rejected','expired','bound'].includes(order.state)){if(order.kind!==kind)fail('请先核对或停止原连接单');return inspect(projectId);}
  if(recovery&&p.conversationBindings.planning.creations.some(c=>['creating','unknown'].includes(c.status)))fail('原规划聊天创建待核对，请先核对原创建结果');
  if(recovery&&(!p.conversationBindings.planning.current||input.previousBindingId!==p.conversationBindings.planning.current.id))fail('原规划聊天已变化，请核对后明确接续');
  if(kind==='project-change'&&!p.conversationBindings.codexProject)fail('请先绑定工程项目');
  if(kind==='manual-binding'&&p.conversationBindings[role].current)fail('已有当前职责聊天，请核对当前绑定；更换项目须使用明确的更换流程');
  const materials=await checkArtifacts({id:projectId,input:{kind:'manual-binding'}}),invalid=materials.checks.find(c=>c.id==='artifacts'&&!c.ready);
  if(invalid)fail(invalid.detail+'：'+invalid.files.map(f=>f.path+' '+f.message+'；'+f.action).join('。'),409);
  const createdAt=now(),frozen={connectionGeneration:await getConnectionGeneration(),projectId,projectName:p.name,role,...(recovery?{previousBindingId:input.previousBindingId}:{}),operationId:randomUUID(),dataRoot:resolve(service.root),generation:stamp(p),expectedProject:kind==='project-change'?null:structuredClone(p.conversationBindings.codexProject),artifacts:materials.manifest,...(input.preparation?{preparation:structuredClone(input.preparation)}:{}),materialDigest:hash({pages:p.pages,versions:p.versions,components:p.components}),createdAt,expiresAt:createdAt+ttlMs};
  order={schemaVersion:1,kind,id:frozen.operationId,...frozen,summary:frozen,state:'opening',callbackToken:randomBytes(32).toString('hex'),callbackUrl:origin+'/api/manual-binding/'+frozen.operationId+'/result'};
  order.digest=hash(frozen);
  order.instructions={scope:'仅连接初始化，读取本连接单；核对SHA-256(UTF-8 JSON.stringify(summary))等于预填摘要，并核对工程、有效期和原操作。summary.createdAt 与 summary.expiresAt 均为 Unix 毫秒数；使用 Number 转为数值并用 Number.isFinite 校验，确认 createdAt < expiresAt 且 Date.now() 位于该毫秒区间。不得分析、制作或生成图片。',identity:'只使用实际接收聊天的宿主上下文及可核验原生结果证明宿主、项目、聊天及原操作身份；正文自报ID、用户确认和连接单凭据均不构成可信身份。缺少契约时不要猜测proof或身份。',callback:{method:'POST',authorization:'Bearer '+order.callbackToken,body:{projectId,operationId:order.id,digest:order.digest,proof:'当前受支持宿主契约产生的可核验原生证明'}}};await save(order);
  const prompt=initializationPrompt(order);
  try{const opened=await openClient('codex://threads/new?'+new URLSearchParams({prompt}));order.state=opened?.status==='opened'?'awaiting-return':'open-unknown';order.message=opened?.status==='opened'?'已请求系统打开；预填是否保留待用户在Codex核对，请选择项目后手动发送。':'客户端打开结果未知，请核对已有Codex草稿及连接说明；不会重复打开。';}
  catch(error){order.state='open-failed';order.message=error.message;}
  await save(order);return inspect(projectId);
 });}
 async function assertIdentityAvailable(p,identity){
  const containsSource=value=>value&&typeof value==='object'&&((value.host===identity.host&&value.threadId===identity.threadId)||Object.values(value).some(containsSource));
  if(containsSource(p.conversationBindings.sources))fail('独立副本不能接管历史来源聊天，请使用本工程新规划聊天');
  for(const project of await service.list({includeDeleted:true})){
   const other=service.projects.get(project.id)??JSON.parse(await readFile(join(service.directory(project.id),'project.json'),'utf8'));
   const s=other.conversationBindings;if(!s)continue;
   for(const slot of [s.planning,s.editing])for(const b of [slot.current,...slot.history].filter(Boolean))if(b.host===identity.host&&b.threadId===identity.threadId)fail('实际聊天已归属已有工程或角色，请核对原绑定');
  }
 }
 function assertLoadedIdentityAvailable(identity){
  for(const p of service.projects.values()){
   const s=p.conversationBindings;if(!s)continue;
   for(const slot of [s.planning,s.editing])for(const b of [slot.current,...slot.history].filter(Boolean))if(b.host===identity.host&&b.threadId===identity.threadId)fail('实际聊天已归属已有工程或角色，请核对原绑定');
  }
 }
 const identityChallenge=order=>({operationId:order.id,digest:order.digest,projectId:order.projectId,createdAt:order.createdAt,updatedAt:order.updatedAt??order.createdAt,bindingGeneration:order.generation,inputDigest:order.digest,resultReceived:!!order.resultDigest,bindingSaved:order.state==='bound',expiresAt:order.expiresAt});
 async function reverifyCandidate(order){
  const original=order.returns?.find(value=>value.digest===order.resultDigest)?.result;let identity;
  try{identity=await verifyIdentity?.({proof:original?.proof,challenge:{...identityChallenge(order),expectedHost:order.identity.host,expectedProject:order.identity.projectId}});}catch{}
  if(!identity||identity.operationId!==order.id||identity.digest!==order.digest||['host','projectId','projectName','threadId','threadTitle'].some(key=>identity[key]!==order.identity[key]))fail('候选项目或聊天身份已变化或暂时无法核验；原绑定与候选返回保留，请核对原候选。',403);
 }
 async function publish(order,confirmationDigest){
  return conversationBindingOperation(service,()=>service.candidateOperation(order.projectId,async()=>{
   const p=service.current(order.projectId),state=structuredClone(p.conversationBindings);
   if(state[order.role].current?.connectionOrderId===order.id){order.state='bound';await save(order);return inspect(order.projectId);}
   if(stamp(p)!==order.generation){order.state='rejected';order.message='工程绑定代次已变化，原核验结果保留供核对。';await save(order);fail(order.message);}
   if((order.connectionGeneration??0)!==await getConnectionGeneration()){order.state='rejected';order.message='本机连接代次已变化，原核验结果保留供核对。';await save(order);fail(order.message);}
   if(order.kind==='chat-recovery'){if(state.planning.current?.id!==order.previousBindingId)fail('原规划聊天已变化，请核对原连接单');state.planning.history.push(structuredClone(state.planning.current));}
   if(order.kind==='project-change'){if(confirmationDigest!==impact(order).confirmationDigest)fail('项目归属、聊天或在途请求已变化，请重新核对影响');await reverifyCandidate(order);await assertIdentityAvailable(p,order.identity);await reverifyCandidate(order);if(confirmationDigest!==impact(order).confirmationDigest)fail('项目归属、聊天或在途请求已变化，请重新核对影响');}
   if(order.kind==='project-change'){
    (state.projectHistory??=[]).push({generation:state.generation??0,codexProject:structuredClone(state.codexProject),planning:structuredClone(state.planning),editing:structuredClone(state.editing),interfaces:structuredClone(state.interfaces),connectionOrderId:order.id,changedAt:new Date(now()).toISOString()});
    for(const slot of [state.planning,state.editing]){if(slot.current)slot.history.push(structuredClone(slot.current));slot.current=null;slot.creations=[];delete slot.associations;}
   }
   state.codexProject={host:order.identity.host,projectId:order.identity.projectId,name:order.identity.projectName};
   state[order.role].current={id:randomUUID(),host:order.identity.host,projectId:order.identity.projectId,threadId:order.identity.threadId,title:order.identity.threadTitle,role:order.role,interfaceId:null,boundAt:new Date(now()).toISOString(),verifiedAt:order.checkedAt,connectionOrderId:order.id,connectionGeneration:order.connectionGeneration??0,...(order.previousBindingId?{previousBindingId:order.previousBindingId}:{})};state.generation=(state.generation??0)+1;
   try{await service.save(order.projectId,{conversationBindings:state,validate:()=>{if((order.connectionGeneration??0)!==knownConnectionGeneration())fail('本机连接代次已变化，请核对原结果');assertLoadedIdentityAvailable(order.identity);if(stamp(service.current(order.projectId))!==order.generation)fail('工程绑定代次已变化，请核对原结果');if(order.kind==='project-change'&&confirmationDigest!==impact(order).confirmationDigest)fail('项目归属、聊天或在途请求已变化，请重新核对影响');}});}catch(error){order.state='pending-save';order.message='真实准备结果已保留，请仅重试保存原结果：'+error.message;await save(order);return inspect(order.projectId);}
   order.state='bound';order.message='工程与'+(order.role==='planning'?'界面设计':'组件制作')+'聊天已保存。';await save(order);return inspect(order.projectId);
  }));
 }
 async function receive(id,token,input){return lock(async()=>{
  const order=await read(id);if(!safeEqual(token,order.callbackToken))fail('连接单回写凭据不正确',403);
  if(order.dataRoot!==resolve(service.root)||input.projectId!==order.projectId||input.operationId!==order.id||input.digest!==order.digest)fail('回写与原连接单工程或操作不符');
  const p=service.projects.has(order.projectId)?service.current(order.projectId):await service.open(order.projectId);
  if(order.resultDigest){if(order.resultDigest!==hash(input))fail('原连接单已有其他回写结果');return order.state==='pending-save'&&order.kind!=='project-change'?publish(order):inspect(order.projectId);}
  (order.returns??=[]).push({receivedAt:now(),digest:hash(input),result:structuredClone(input)});await save(order);
  if(['cancelled','rejected','expired','bound'].includes(order.state))fail('原连接单已停止或结束，晚到结果已保留供核对');
  order.returnedAt=now();order.returnedDigest=hash(input);
  if(now()>order.expiresAt){order.state='expired';order.message='连接单已过期，原返回摘要已保留。';await save(order);fail(order.message);}
  if(stamp(p)!==order.generation){order.state='rejected';order.message='工程绑定代次已变化，原返回摘要已保留。';await save(order);fail(order.message);}
  if((order.connectionGeneration??0)!==await getConnectionGeneration()){order.state='rejected';order.message='本机连接代次已变化，原返回摘要已保留。';await save(order);fail(order.message);}
  if(!verifyIdentity){order.state='identity-unavailable';order.message='缺少实际接收聊天的可信宿主、项目和聊天核验契约；连接凭据及正文自报ID不构成身份证据。';await save(order);fail(order.message,503);}
  let identity;try{identity=await verifyIdentity({proof:input.proof,challenge:identityChallenge(order)});}catch{order.state='identity-rejected';order.message='接收聊天身份凭据未通过可信宿主核验；请核对原连接单。';await save(order);fail(order.message,403);}
  if(!identity||identity.operationId!==order.id||identity.digest!==order.digest||!['host','projectId','projectName','threadId','threadTitle'].every(k=>typeof identity[k]==='string'&&identity[k].trim()&&identity[k].length<=1000)){order.state='identity-rejected';order.message='接收聊天身份未通过可信宿主核验，原返回已保留；请核对原连接单的项目、聊天及原操作身份。';await save(order);fail(order.message,403);}
  if(order.expectedProject&&(identity.host!==order.expectedProject.host||identity.projectId!==order.expectedProject.projectId))fail('接收聊天不属于原连接单预期Codex项目');
  await assertIdentityAvailable(p,identity);
  order.identity={host:identity.host,projectId:identity.projectId,projectName:identity.projectName,threadId:identity.threadId,threadTitle:identity.threadTitle};order.resultDigest=hash(input);order.checkedAt=new Date(now()).toISOString();order.state=order.kind==='project-change'?'awaiting-confirmation':'pending-save';order.message=order.kind==='project-change'?'候选项目与规划聊天已核验，请核对影响并明确确认更换。':order.message;await save(order);return order.kind==='project-change'?inspect(order.projectId):publish(order);
 });}
 function impact(order){
  const p=service.current(order.projectId),s=p.conversationBindings;
  const roles=[{role:'planning',interfaceId:null,binding:s.planning.current},{role:'editing',interfaceId:null,binding:s.editing.current}];
  const value={orderId:order.id,generation:s.generation??0,original:s.codexProject,candidate:order.identity??null,roles,inFlight:pendingResourceWork(p),bindingStamp:stamp(p)};
  return {...structuredClone(value),confirmationDigest:hash(value)};
 }
 async function preview(projectId){return lock(async()=>{const order=(await orders(projectId))[0];if(order?.kind!=='project-change'||!['awaiting-confirmation','pending-save','bound'].includes(order.state))fail('候选项目尚未完成可信核验');return {...await inspect(projectId),change:impact(order)};});}
 async function confirm(projectId,input){return lock(async()=>{
  if(input?.confirmed!==true)fail('请核对影响后明确确认更换项目',400);
  const order=(await orders(projectId))[0];if(order?.id!==input.orderId||order.kind!=='project-change')fail('请核对原项目更换连接单');
  if(order.state==='bound')return inspect(projectId);
  if(!['awaiting-confirmation','pending-save'].includes(order.state)||!order.identity||!order.resultDigest)fail('候选项目尚未完成可信核验');
  if(now()>order.expiresAt)fail('候选连接单已过期，请核对后重新准备');
  if(stamp(service.current(projectId))!==order.generation)fail('工程绑定代次已变化，请重新准备候选连接单');
  if(input.confirmationDigest!==impact(order).confirmationDigest)fail('项目归属、聊天或在途请求已变化，请重新核对影响');
  return publish(order,input.confirmationDigest);
 });}
 return {setOrigin(value){origin=value;},async authenticate(id,token){const order=await read(id);if(!safeEqual(token,order.callbackToken))fail('连接单回写凭据不正确',403);},inspect,begin,receive,preview,confirm,async retry(projectId){return lock(async()=>{const order=(await orders(projectId))[0];if(order?.state!=='pending-save'||order.kind==='project-change')return inspect(projectId);return publish(order);});},async cancel(projectId){return lock(async()=>{const order=(await orders(projectId))[0];if(order?.state==='pending-save')fail('已有核验结果待保存，请仅保存原结果');if(order&&order.state!=='bound'){order.state='cancelled';order.message='已停止本连接单，原记录保留。';await save(order);}return inspect(projectId);});}};
}
