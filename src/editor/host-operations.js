import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from './project-service.js';
import { purgeReceipt } from './project-purge.js';
import { dialogueHistoryChats } from './project-dialogue-history.js';
import { replacementConversationTitle } from './conversation-bindings.js';

const hash=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex');
const clone=v=>structuredClone(v);
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<1001;
const uuid=v=>/^[0-9a-f-]{36}$/i.test(v??'');
const canonicalUuid=v=>typeof v==='string'&&v.length===36&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const fail=(message,status=409)=>{throw new ProjectError(message,status);};
const acceptedHistoryOpenMessage='系统已接收旧聊天链接，桌面打开结果尚未确认。请在 Codex 核对当前显示的聊天。';
function toolIdentity(value,depth=0,withProject=false){
 if(!value||typeof value!=='object'||depth>6||value.isError)return null;
 if(uuid(value.threadId)&&text(value.hostId)&&(!withProject||text(value.projectId)))return {threadId:value.threadId,hostId:value.hostId,...(withProject?{projectId:value.projectId}:{})};
 const identities=[];
 if(value.structuredContent){const identity=toolIdentity(value.structuredContent,depth+1,withProject);if(identity)identities.push(identity);}
 for(const block of value.content??[])if(block.type==='text')try{const identity=toolIdentity(JSON.parse(block.text),depth+1,withProject);if(identity)identities.push(identity);}catch{}
 if(!identities.length||identities.some(i=>i.threadId!==identities[0].threadId||i.hostId!==identities[0].hostId||withProject&&i.projectId!==identities[0].projectId))return null;
 return identities[0];
}
// 管理凭据与真实宿主结果只保存在服务私有目录，不进入工程导出。
export function createHostOperations({service,availability,knownConnectionGeneration,transport,reuseCurrentSession,createCurrentSession,canCreateSession=()=>!!createCurrentSession,prepareSelectedCurrentSession,inspectCurrentSessionSelection,currentSessionSelectionHistory,inspectCurrentSession,readProjectCatalog,readProjectThreads,inspectThread,openHistoryLink,checkCapabilities,verifyIdentity,checkArtifacts,directory=join(service.root,'.host-operations'),beginMutation}) {
 let transaction=Promise.resolve(),origin;
 const serial=fn=>{const p=transaction.catch(()=>{}).then(fn);transaction=p;return p;};
 const file=id=>join(directory,`${hash(id)}.json`);
 const read=async id=>{try{return JSON.parse(await readFile(file(id),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw new ProjectError('宿主管理记录损坏，请核对原操作',409);}};
 const save=async record=>{record.updatedAt=new Date().toISOString();await mkdir(directory,{recursive:true});const temp=join(directory,`${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(record),{mode:0o600});await rename(temp,file(record.operationId));};
 const canContinueDirectly=r=>!!(canCreateSession()&&r.kind==='threads.create'&&r.previousBindingId&&
  (r.continuedDirectly||r.state==='prepared'&&r.delivery?.status==='queued'&&!r.claimId&&!r.createStarted&&!r.result&&!r.reconciledOperationId));
 const view=r=>{
  if(!r)return null;
  const message=r.kind==='threads.open-history'&&r.delivery?.status==='accepted'?acceptedHistoryOpenMessage:r.message??null;
  return {operationId:r.operationId,kind:r.kind,state:r.state,connectionGeneration:r.connectionGeneration??null,inputDigest:r.inputDigest,bindingGeneration:r.bindingGeneration??null,createdAt:r.createdAt,updatedAt:r.updatedAt??r.createdAt,resultReceived:!!r.resultDigest,bindingSaved:r.state==='bound',delivery:r.delivery??null,workspaceId:r.workspaceId??null,role:r.role??null,interfaceId:r.interfaceId??null,message,...(r.previousBindingId?{previousBindingId:r.previousBindingId,canContinueDirectly:canContinueDirectly(r)}:{}),...(r.binding?{binding:clone(r.binding)}:{})};
 };
 const state=r=>({state:r.state==='bound'?'bound':r.state==='completed'?'completed':r.state==='pending-save'?'pending-save':['creating','unknown'].includes(r.state)?'unknown':['failed'].includes(r.state)?'failed':'pending',operation:view(r),binding:r.binding??null});
 async function prepare(operationId,request){
  if(!text(operationId))fail('请提供稳定宿主操作标识',400);
  const old=await read(operationId),inputDigest=hash(request);
  if(old){if(old.inputDigest!==inputDigest)fail('操作标识已有其他宿主请求');return old;}
  const managementTarget=await checkedManagementBinding(request.workspaceId);
  if(!transport)fail('消息投递能力尚未核实，工程与输入已保留',503);
  const token=randomBytes(32).toString('hex');
  const record={operationId,...clone(request),inputDigest,connectionGeneration:managementTarget.connectionGeneration,managementBinding:clone(managementTarget),bindingGeneration:request.workspaceId?service.current(request.workspaceId).conversationBindings.generation??0:null,state:'prepared',tokenDigest:hash(token),createdAt:new Date().toISOString()};
  if(request.kind==='threads.create')record.initialization={...record.initialization,identityChallenge:{operationId,inputDigest}};
  await save(record);
  // 投递意图先持久化；即使进程在 queue 返回前中断，也不能自动重投管理操作。
  record.delivery={status:'submitting'};await save(record);
  const dispatch=async()=>{
   const patch={};
   try{
    const receipt=await transport.submit({requestId:`host-${hash(operationId).slice(0,48)}`,targetThreadId:record.managementBinding.threadId,text:'执行已记录的宿主管理操作',context:{kind:'host-operation'},management:{url:`/api/host/operations/${encodeURIComponent(operationId)}`,origin,inputDigest,token}});
    if(text(receipt?.managementMessage?.path)&&/^[a-f0-9]{64}$/.test(receipt.managementMessage.sha256??''))patch.managementMessage=clone(receipt.managementMessage);
    patch.delivery={status:'queued',acceptedAt:new Date().toISOString()};
   }catch(error){patch.delivery={status:error.delivery==='rejected'?'failed':'unknown'};patch.message=error.delivery==='rejected'?'宿主管理消息未接收，请核对控制聊天通道':'宿主管理消息接收未知，请核对原操作';}
   // 传输等待不持有管理锁，允许宿主先领取或完成，再收到queue回执。
   await serial(async()=>{
    const latest=await read(operationId);Object.assign(latest,patch);
    if(latest.state==='prepared'&&!latest.continuedDirectly&&['failed','unknown'].includes(patch.delivery.status)){
     latest.state=patch.delivery.status;
     if(latest.kind==='threads.create')await service.finishConversationCreation(latest.workspaceId,{role:latest.role,interfaceId:latest.interfaceId??undefined,creationId:latest.creationId,status:latest.state,message:latest.message});
    }
    await save(latest);
   });
  };
  void dispatch().catch(()=>{});
  return record;
 }
 async function projects(id){
  if(!id)return {projects:[],operation:null};
  service.current(id);
  const catalog=await readProjectCatalog?.();
  if(catalog){
   const selected=service.conversationState(id).codexProject;
   const projects=catalog.projects.map(item=>selected&&item.hostId===selected.host&&item.aliases?.includes(selected.projectId)
    ?{...item,projectId:selected.projectId,aliases:[item.projectId,...item.aliases.filter(alias=>alias!==selected.projectId)]}
    :item);
   return {...catalog,projects,liveLocalCatalog:true,operation:null};
  }
  const cached=await read('projects-cache-'+hash(id));
  if(cached?.projects?.length)return {projects:cached.projects,operation:cached.operation??null};
  if(readProjectCatalog)fail('本机项目目录暂时无法核对；可使用连接说明入口完成原生核验。',503);
  managementBinding(id);
  return {projects:[],operation:null};
 }
 async function refresh(input){return serial(async()=>view(await prepare(input.operationId,{kind:'projects.list',workspaceId:input.workspaceId})));}
 async function select(id,input){return serial(async()=>{
  const previous=service.conversationState(id).codexProject,catalog=await projects(id);
  const available=catalog.projects.find(p=>p.hostId===input.host&&p.projectKind==='local'&&
   (p.projectId===input.projectId||catalog.liveLocalCatalog===true&&p.aliases?.includes(input.projectId)));
  if(!available)fail('请刷新并选择当前宿主中可用的本机Codex项目');
  const removedProject=catalog.liveLocalCatalog===true&&previous?.host==='local'&&available.hostId==='local'&&
   !catalog.projects.some(p=>p.projectId===previous.projectId&&p.hostId===previous.host)?previous:null;
  return service.selectCodexProject(id,{host:available.hostId,projectId:available.projectId,name:available.label,actor:'user',expectedProjectId:input.expectedProjectId,removedProject});
 });}
 const selection=(id,input)=>{
  const current=service.conversationState(id,input),selected=current.codexProject;
  if(!selected)fail('请先选择工程的Codex项目');
  if(!['planning','editing'].includes(input.role))fail('聊天角色无效',400);
  const slot=input.role==='editing'?current.editing:current.planning;
  return {current,selected,slot,interfaceId:null};
 };
 const candidateKey=(selected)=>`threads-cache-${hash([selected.host,selected.projectId])}`;
 const containsThread=(value,host,threadId)=>{
  if(!value||typeof value!=='object')return false;
  if(value.threadId===threadId&&(value.host===host||value.hostId===host))return true;
  return Object.values(value).some(v=>v&&typeof v==='object'&&containsThread(v,host,threadId));
 };
 async function availableThread(workspaceId,role,interfaceId,host,threadId){
  for(const entry of await service.list({includeDeleted:true})){
   if(entry.purgePending)continue;
   const project=service.projects.get(entry.id)??JSON.parse(await readFile(join(service.directory(entry.id),'project.json'),'utf8'));
   const bindings=project.conversationBindings;if(!bindings)continue;
   if(entry.id===workspaceId&&containsThread(bindings.sources,host,threadId))return false;
   const slots=[{role:'planning',interfaceId:null,...bindings.planning},{role:'editing',interfaceId:null,...bindings.editing}];
   for(const slot of slots)if([slot.current,...slot.history].some(b=>b?.host===host&&b.threadId===threadId)&&(entry.id!==workspaceId||role!==slot.role||interfaceId!==slot.interfaceId))return false;
  }
  return true;
 }
 async function candidates(id,input){
  const {selected,interfaceId}=selection(id,input),native=readProjectThreads?await readProjectThreads({projectId:selected.projectId}):null,cache=native?null:await read(candidateKey(selected)),threads=[];
  for(const t of native?.threads??cache?.threads??[])if(await availableThread(id,input.role,interfaceId,t.hostId,t.threadId))threads.push(t);
  return {threads,canCreateFirstChat:canCreateSession()&&selected.host==='local',operation:cache?.operation??null,...(native?{source:native.source,selectionOnly:true}:{})};
 }
 async function refreshCandidates(id,input){return serial(async()=>{
  const {selected,interfaceId}=selection(id,input);
  return view(await prepare(input.operationId,{kind:'threads.list',workspaceId:id,role:input.role,interfaceId,projectId:selected.projectId,expectedHostId:selected.host,environment:'local'}));
 });}
 async function validateThread(r,result){
  const t=result?.thread,e=result?.evidence;
  if(!t||!uuid(t.threadId)||t.hostId!==r.expectedHostId||t.projectId!==r.projectId||t.role!==r.role||t.workspaceId!==r.workspaceId||t.interfaceId!==r.interfaceId||!text(t.title)||e?.environment!=='local'||e.tool!==(r.kind==='threads.create'?'create_thread':'list_threads'))fail('真实聊天的项目、角色、工程或界面归属不匹配');
  const actual=toolIdentity(result.toolResult);
  if(r.kind==='threads.create'&&(!r.createStarted||actual?.threadId!==t.threadId||actual?.hostId!==t.hostId))fail('创建结果缺少原单次许可与真实工具返回');
  if(e.projectAssignment){
   const assignment=e.projectAssignment,assigned=toolIdentity(assignment.toolResult,0,true);
   if(r.kind!=='threads.create'||assignment.tool!=='move_thread_to_project'||assignment.operationId!==r.operationId||assigned?.threadId!==actual?.threadId||assigned?.hostId!==r.expectedHostId||assigned?.projectId!==r.projectId)fail('原生项目归属回执必须来自同一许可实际新建的聊天及冻结项目');
  }
  if(r.kind==='threads.inspect'&&t.threadId!==r.threadId)fail('核对结果不是用户选择的原聊天');
  if(r.kind==='threads.inspect'&&!r.initializeStarted)fail('请先领取原目标聊天的单次零图片初始化许可');
  if(r.kind==='threads.reconcile'){
   const registration=e.registration,metadata=e.projectContext;
   if(e.originalOperationId!==r.creationOperationId||registration?.operationId!==r.creationOperationId||registration.workspaceId!==r.workspaceId||registration.interfaceId!==r.interfaceId||registration.role!==r.role||metadata?.threadId!==t.threadId||metadata.projectId!==r.projectId||metadata.hostId!==r.expectedHostId)fail('原创建核对缺少真实项目上下文和原初始化登记');
  }
  if(!verifyIdentity)fail('缺少真实宿主身份核验契约，角色聊天仍未绑定',503);
  const actualIdentity=await verifyIdentity({proof:result.proof,challenge:{operationId:r.operationId,digest:r.inputDigest,createdAt:Date.parse(r.createdAt),expiresAt:Date.parse(r.createdAt)+30*60*1000,projectId:r.workspaceId,role:r.role,interfaceId:r.interfaceId,expectedHost:r.expectedHostId,expectedProject:r.projectId,expectedSenderThreadId:r.managementBinding?.threadId}});
  if(!actualIdentity||actualIdentity.operationId!==r.operationId||actualIdentity.digest!==r.inputDigest||actualIdentity.host!==t.hostId||actualIdentity.projectId!==t.projectId||actualIdentity.threadId!==t.threadId)fail('真实宿主身份与原角色准备操作不符',403);
  return t;
 }
 function validateProjects(result){
  if(!Array.isArray(result?.projects)||result.projects.some(p=>![p.projectId,p.projectKind,p.label].every(text)||(p.projectKind==='local'?(!text(p.hostId)||!text(p.path)):(p.hostId!==null&&p.hostId!==undefined&&!text(p.hostId)))))fail('宿主项目目录缺少真实稳定身份',400);
 }
 function validateThreads(result){
  if(!Array.isArray(result?.threads)||result.threads.some(t=>!uuid(t.threadId)||![t.hostId,t.projectId,t.title].every(text)))fail('宿主聊天目录缺少稳定身份',400);
 }
 async function finalize(r){
  if(!r.result||r.state==='bound'||r.state==='completed')return r;
  if(r.workspaceId&&availability&&(r.connectionGeneration===undefined||r.connectionGeneration!==await availability.getConnectionGeneration()))fail('本机连接代次已变化，原管理结果保留供核对；请重新核对连接与聊天归属');
  const result=r.result;
  if(r.kind==='projects.list'){
   validateProjects(result);
   await save({operationId:'projects-cache-'+hash(r.workspaceId),projects:clone(result.projects),operation:view({...r,state:'completed'})});r.state='completed';
  }else if(r.kind==='threads.list'){
   validateThreads(result);
   const threads=result.threads.filter(t=>t.projectId===r.projectId&&t.hostId===r.expectedHostId).map(t=>({threadId:t.threadId,hostId:t.hostId,projectId:t.projectId,title:t.title}));
   await save({operationId:candidateKey({host:r.expectedHostId,projectId:r.projectId}),threads,operation:view({...r,state:'completed'})});r.state='completed';
  }else if(['threads.create','threads.inspect','threads.reconcile'].includes(r.kind)){
   const checkBindingGeneration=()=>{if(r.bindingGeneration===undefined||r.bindingGeneration!==(service.current(r.workspaceId).conversationBindings.generation??0))fail('工程绑定代次已变化，原管理结果保留供核对；请重新核对工程与聊天归属');};
   checkBindingGeneration();
   const t=r.resultVerified?result.thread:await validateThread(r,result);
   if(!await availableThread(r.workspaceId,r.role,r.interfaceId,t.hostId,t.threadId))fail('该聊天已归属其他工程、界面、角色或副本历史来源');
   const binding={host:t.hostId,projectId:t.projectId,threadId:t.threadId,title:t.title};
   if(!r.availabilityVerified){const candidateAvailability=await availability?.verifyBinding(r.workspaceId,{role:r.role,interfaceId:r.interfaceId??undefined},binding);
   if(!candidateAvailability?.ready)fail(candidateAvailability?.availability.message??'候选聊天当前可用性待核对，原结果已保留');r.availabilityVerified=true;await save(r);}
   const beforePublish=()=>{checkBindingGeneration();if(r.connectionGeneration===undefined||r.connectionGeneration!==knownConnectionGeneration?.())fail('本机连接代次已变化，原管理结果保留供核对；请重新核对连接与聊天归属');};
   try{
    if(r.kind!=='threads.inspect')await service.finishConversationCreation(r.workspaceId,{role:r.role,interfaceId:r.interfaceId??undefined,creationId:r.creationId,status:'bound',binding},{beforePublish});
    else await service.bindConversation(r.workspaceId,{role:r.role,interfaceId:r.interfaceId??undefined,operationId:r.operationId,actor:'user',evidence:`宿主list_threads核对：${r.operationId}`,previousBindingId:r.previousBindingId,binding},{beforePublish});
   }catch(error){
    if(error.status!==500)throw error;
    r.state='pending-save';r.message='真实结果已保全，绑定尚未保存；请仅核对并保存原操作结果：'+error.message;await save(r);return r;
   }
   const s=selection(r.workspaceId,{role:r.role,interfaceId:r.interfaceId??undefined});r.binding=s.slot.current;r.state='bound';
   if(r.kind==='threads.reconcile'){
    const original=await read(r.creationOperationId);original.state='bound';original.binding=clone(r.binding);original.reconciledOperationId=r.operationId;await save(original);
   }
  }else if(r.kind==='threads.open'){
   if(result.threadId!==r.threadId||result.hostId!==r.expectedHostId||result.evidence?.tool!=='navigate_to_codex_page')fail('打开结果与原聊天不匹配');
   r.state='completed';
  }
  await save(r);return r;
 }
 async function ensure(id,input,continuation=false){return serial(async()=>{
  const {current,selected,slot,interfaceId}=selection(id,input);
  if(input.firstChat===true){
   if(continuation||input.expectedProjectId!==selected.projectId||selected.host!=='local'||current.planning.current||current.editing.current)fail('所选项目或工程主聊天已变化，请重新核对后操作');
   if(!canCreateSession())fail('当前桌面不支持直接创建主聊天，请选择已有聊天或恢复客户端连接',503);
   return createCurrentSession(id,input);
  }
  if(!continuation&&input.confirmed===true&&canCreateSession()&&!current.planning.current&&!current.editing.current)return createCurrentSession(id,input);
  if(continuation&&canCreateSession()&&selected.host==='local'){
   if(input.confirmed!==true||!text(input.previousBindingId)||slot.current?.id!==input.previousBindingId)fail('请核对当前聊天后确认更换');
   const pending=slot.creations.find(item=>item.previousBindingId===input.previousBindingId&&['creating','unknown'].includes(item.status));
   const legacy=pending?await read(pending.operationId):text(input.operationId)?await read(input.operationId):null;
   if(pending&&!legacy)fail('原换绑操作的结果仍待核对');
   if(legacy?.kind==='threads.create'&&legacy.previousBindingId===input.previousBindingId&&legacy.workspaceId===id&&legacy.role===input.role&&
      legacy.projectId===selected.projectId&&legacy.expectedHostId===selected.host){
    if(!canContinueDirectly(legacy)||input.operationId!==legacy.operationId)return state(await finalize(legacy));
    // 与旧通知的领取共用串行区。桌面创建前先落盘撤销旧通知的领取权。
    if(!legacy.continuedDirectly){legacy.continuedDirectly=true;legacy.message='原通知已停止领取，可用同一次确认由桌面直接创建。';await save(legacy);}
    if(pending)await service.finishConversationCreation(id,{role:legacy.role,creationId:legacy.creationId,status:'failed',message:legacy.message});
    return createCurrentSession(id,input,{legacyOperationId:legacy.operationId});
   }
   if(pending)fail('原换绑操作归属已变化，请核对原记录');
   return createCurrentSession(id,input);
  }
  managementBinding(id);
  const available=(await projects(id)).projects.find(p=>p.projectId===selected.projectId&&p.hostId===selected.host&&p.projectKind==='local');
  if(continuation&&!text(input.previousBindingId))fail('请明确确认原聊天后建立接续');
  if(slot.current&&!continuation){await service.save(id);return {state:'bound',binding:slot.current,operation:null};}
  if(!slot.current&&!continuation&&input.confirmed===true&&reuseCurrentSession){const reused=await reuseCurrentSession(id,{confirmed:true,role:input.role});if(reused.operation?.state==='ready')return {state:'bound',binding:reused.operation.binding,operation:reused.operation};}
  if(input.confirmed!==true)fail('请明确确认工程、项目、界面和角色后创建聊天');
  await checkedManagementBinding(id);
  const materials=await checkArtifacts?.({id,input:{kind:'manual-binding',role:input.role},binding:clone(managementBinding(id))});
  if(materials?.checks.some(c=>!c.ready&&c.status!=='verified'))fail(materials.checks.filter(c=>!c.ready).map(c=>c.detail+'；'+(c.files??[]).map(f=>f.path).join('；')+'；'+(c.action??'重新检查')).join('。'));
  const creation=await service.beginConversationCreation(id,{role:input.role,interfaceId:interfaceId??undefined,operationId:input.operationId,...(continuation?{previousBindingId:input.previousBindingId}:{})});
  if(creation.binding)return {state:'bound',binding:creation.binding,operation:null};
  const key=creation.creation.operationId,prior=await read(key);
  if(prior)return state(await finalize(prior));
  const project=service.current(id);
  const title=continuation?replacementConversationTitle(project.name,input.role,slot):project.name+' · '+(input.role==='planning'?'界面设计':'组件制作');
  const r=await prepare(key,{kind:'threads.create',workspaceId:id,role:input.role,interfaceId,creationId:creation.creation.id,...(creation.creation.previousBindingId?{previousBindingId:creation.creation.previousBindingId}:{}),projectId:selected.projectId,expectedHostId:selected.host,environment:'local',projectPath:available?.path??null,title,initialization:{...(materials?.manifest?{artifacts:materials.manifest}:{}),imageCalls:0,projectFile:join(service.directory(id),'project.json'),documents:materials?.manifest?.files.filter(f=>f.source==='installation').map(f=>f.path)??['AGENTS.md','CONTEXT.md','docs/adr/0003-project-and-interface-conversations.md'],instruction:'只登记本操作身份、读取当前阶段必要资料并就绪。不得执行业务、调用图片、创建任务、批准或预算；正式业务等待绑定持久化后由独立唯一请求投递。'}});
  return state(r);
 });}
 async function associate(id,input){return serial(async()=>{
  const {current,selected,slot,interfaceId}=selection(id,input);
  if(slot.creations.some(c=>['creating','unknown'].includes(c.status)))fail('原聊天创建待核对，请先核对原创建结果');
  if(!uuid(input.threadId))fail('请选择真实聊天',400);
  const nativeInput={confirmed:true,role:input.role,operationId:input.operationId,threadId:input.threadId};
  const nativeEligible=prepareSelectedCurrentSession&&(!current.planning.current&&!current.editing.current||slot.current?.currentSession?.operationId===input.operationId);
  if(prepareSelectedCurrentSession&&!nativeEligible){const original=await prepareSelectedCurrentSession(id,nativeInput,{existingOnly:true});if(original)return original;}
  if(!await availableThread(id,input.role,interfaceId,selected.host,input.threadId))fail('该聊天已有其他工程或职责归属');
  if(nativeEligible)return prepareSelectedCurrentSession(id,nativeInput);
  if(!await read(input.operationId)&&slot.current&&input.previousBindingId!==slot.current.id)fail('请明确确认原聊天后接续');
  return state(await prepare(input.operationId,{kind:'threads.inspect',workspaceId:id,role:input.role,interfaceId,projectId:selected.projectId,expectedHostId:selected.host,threadId:input.threadId,previousBindingId:input.previousBindingId??null,environment:'local'}));
 });}
 function openRequest(id,input){
  const {slot,selected,interfaceId}=selection(id,input);
  const candidates=input.viaDesktopLink===true?[slot.current]:[slot.current,...slot.history];
  const binding=input.expectedThreadId===undefined?slot.current:candidates.find(item=>
   item?.threadId===input.expectedThreadId&&item.host===selected.host&&item.projectId===selected.projectId);
  if(!binding)fail(input.expectedThreadId===undefined?'此角色聊天尚未建立':'原请求的聊天归属与当前工程连接不匹配，请核对原聊天记录');
  return {kind:input.viaDesktopLink===true?'threads.open-current':'threads.open',workspaceId:id,role:input.role,interfaceId,
   projectId:selected.projectId,expectedHostId:binding.host,threadId:binding.threadId};
 }
 async function open(id,input){
  if(input.viaDesktopLink===true){
   if(!canonicalUuid(input.expectedThreadId))fail('请核对原主聊天标识。',400);
   return openDesktopThread(input.operationId,()=>openRequest(id,input),'原主聊天');
  }
  return serial(async()=>state(await prepare(input.operationId,openRequest(id,input))));
 }
 function historyOpenRequest(id,input){
  if(!text(input?.operationId))fail('请提供稳定宿主操作标识',400);
  const chat=dialogueHistoryChats(service.current(id)).find(item=>item.key===input?.key);
  if(!chat||!text(chat.codexProjectId))fail('未找到可核对的旧聊天。',404);
  return {kind:'threads.open-history',workspaceId:id,role:chat.role==='界面设计'?'planning':'editing',interfaceId:null,projectId:chat.codexProjectId,expectedHostId:chat.host,threadId:chat.threadId};
 }
 async function inspectHistoryOpen(id,input){
  const request=historyOpenRequest(id,input),record=await read(input.operationId);
  if(!record||record.operationId!==input.operationId||record.kind!==request.kind||record.workspaceId!==id||record.inputDigest!==hash(request))fail('未找到同一工程和旧聊天的原打开记录。',404);
  return state(record);
 }
 async function openHistory(id,input){
  return openDesktopThread(input.operationId,()=>historyOpenRequest(id,input),'旧聊天');
 }
 async function openDesktopThread(operationId,requestFor,label){
  const {record,shouldNavigate}=await serial(async()=>{
   if(!text(operationId))fail('请提供稳定宿主操作标识',400);
   const request=requestFor();
   const inputDigest=hash(request),old=await read(operationId);
   if(old){if(old.inputDigest!==inputDigest)fail('操作标识已有其他宿主请求');return {record:old};}
   if(!canonicalUuid(request.threadId))fail(label+'标识无法用于 Codex 桌面链接。',400);
   if(request.expectedHostId!=='local'||!inspectThread||!openHistoryLink)fail('此'+label+'需要当前本机 Codex 中可核对的项目与聊天归属。');
   const target=await inspectThread({threadId:request.threadId,projectId:request.projectId});
   if(target?.host!=='local'||target.threadId!==request.threadId||target.projectId!==request.projectId)fail('当前本机 Codex 未能核对'+label+'和原项目归属。');
   if(hash(requestFor())!==inputDigest)fail(label+'归属已变化，请重新核对。');
   const record={operationId,...request,inputDigest,createdAt:new Date().toISOString(),state:'unknown',delivery:{status:'unknown'},message:label+'打开结果尚未确认，请在 Codex 核对所列聊天。'};
   // 先保存原操作。同一标识遇到进程中断或响应遗失时沿原记录查询。
   await save(record);
   return {record,shouldNavigate:true};
  });
  if(!shouldNavigate)return state(record);
  let receipt;
  try{receipt=await openHistoryLink('codex://threads/'+record.threadId);}catch{}
  if(receipt?.status==='accepted'){
   const message=record.kind==='threads.open-history'?acceptedHistoryOpenMessage:'已请求 Codex 打开原主聊天，请在其中完成续期文件核验。';
   Object.assign(record,{state:'completed',resultDigest:hash(receipt),delivery:{status:'accepted'},message});
  }else if(receipt?.status==='rejected'){
   const detail=text(receipt.message)?receipt.message+' ':'';
   Object.assign(record,{state:'failed',delivery:{status:'failed'},message:detail+'可按所列项目和聊天标识在 Codex 查找。'});
  }
  await serial(()=>save(record));
  return state(record);
 }
 async function reconcile(id,input){return serial(async()=>{
  const {selected,slot,interfaceId}=selection(id,input);
  const original=await read(input.creationOperationId);
  if(!original||original.kind!=='threads.create'||original.workspaceId!==id||original.role!==input.role||original.interfaceId!==interfaceId)fail('请核对同一工程与角色的原创建操作');
  if(original.continuedDirectly)return await inspectCurrentSessionSelection?.(original.operationId)??state(original);
  if(original.result||original.state==='bound')return state(await finalize(original));
  if(slot.current&&slot.current.id!==original.previousBindingId)fail('已有当前聊天，请核对原绑定');
  if(selected.projectId!==original.projectId||selected.host!==original.expectedHostId)fail('原创建归属已变化，请核对原操作，不能转投当前项目');
  const reconciliationId=original.reconciledOperationId??`reconcile-${hash(original.operationId).slice(0,48)}`;
  original.reconciledOperationId=reconciliationId;await save(original);
  return state(await prepare(reconciliationId,{kind:'threads.reconcile',creationOperationId:original.operationId,creationId:original.creationId,workspaceId:id,role:original.role,interfaceId,projectId:original.projectId,expectedHostId:original.expectedHostId,initialization:original.initialization,environment:'local'}));
 });}
 async function history(workspaceId){
  service.current(workspaceId);let names;
  try{names=await readdir(directory);}catch(error){if(error.code==='ENOENT')return {operations:await currentSessionSelectionHistory?.(workspaceId)??[]};throw error;}
  const operations=await currentSessionSelectionHistory?.(workspaceId)??[];
  for(const name of names.filter(n=>/^[a-f0-9]{64}\.json$/.test(n))){
   let record;try{record=JSON.parse(await readFile(join(directory,name),'utf8'));}catch{fail('宿主管理记录损坏，请核对原操作');}
   if(record.workspaceId===workspaceId&&typeof record.kind==='string'&&record.kind!=='threads.open-history'&&
      !(record.continuedDirectly&&operations.some(op=>op.operationId===record.operationId)))operations.push(view(record));
  }
  operations.sort((a,b)=>Date.parse(b.updatedAt??b.createdAt)-Date.parse(a.updatedAt??a.createdAt));
  return {operations};
 }
 async function assertWorkspaceActive(record){if(record.workspaceId&&await purgeReceipt(service,record.workspaceId))fail('工程已永久删除，原宿主管理操作已失效；历史状态保留。');}
 async function inspect(id){return serial(async()=>{const r=await read(id);if(r)await assertWorkspaceActive(r);if(!r||r.continuedDirectly){const selected=await inspectCurrentSessionSelection?.(id);if(selected)return selected;}if(!r||id==='projects-cache')fail('宿主操作不存在',404);return state(await finalize(r));});}
 async function authenticate(id,bearer,input){
  const r=await read(id);if(!r||!bearer||!same(hash(bearer),r.tokenDigest))fail('宿主管理凭据不匹配',403);
  if(input.inputDigest!==r.inputDigest)fail('宿主操作摘要不匹配');await assertWorkspaceActive(r);return r;
 }
 async function receive(id,action,bearer,input){return serial(async()=>{
  const r=await authenticate(id,bearer,input);
  if(r.continuedDirectly)fail('原换绑已转为桌面直接创建，此通知的领取权已结束');
  if(action!=='claim'&&(input.claimId!==r.claimId||!r.claimId))fail('宿主管理领取身份不匹配',403);
  const releaseMutation=await beginMutation?.();
  try{
  if(action==='claim'){
   if(!r.claimId){r.claimId=randomUUID();if(r.state==='prepared')r.state='claimed';await save(r);}
   return {claimId:r.claimId,inputDigest:r.inputDigest,request:clone(Object.fromEntries(Object.entries(r).filter(([key])=>!['tokenDigest','claimId','result'].includes(key)))),operation:view(r)};
  }
  if(action==='begin-initialize'){
   if(r.kind!=='threads.inspect')fail('此操作不能初始化既有聊天');
   if(r.initializeStarted||r.result||['failed','unknown','pending-save','bound'].includes(r.state))return {execute:false,operation:view(r)};
   if(Date.now()>=Date.parse(r.createdAt)+30*60*1000)fail('原关联操作已过期，请核对原操作');
   const {selected}=selection(r.workspaceId,{role:r.role});if(selected.host!==r.expectedHostId||selected.projectId!==r.projectId||!await availableThread(r.workspaceId,r.role,r.interfaceId,r.expectedHostId,r.threadId))fail('目标工程或职责归属已变化，请核对原关联');
   r.initialization={identityChallenge:{operationId:r.operationId,inputDigest:r.inputDigest},workspaceId:r.workspaceId,interfaceId:r.interfaceId,role:r.role,projectId:r.projectId,hostId:r.expectedHostId,threadId:r.threadId,imageCalls:0,instruction:'这是用户明确选择本聊天后进行的职责关联初始化。只登记原操作身份并就绪；不得执行业务、调用图片、创建任务、批准、预算或新聊天，正式业务等待绑定持久化后的独立原请求。'};
   r.initializeStarted=true;r.state='initializing';await save(r);return {execute:true,initialization:clone(r.initialization),operation:view(r)};
  }
  if(action==='begin-create'){
   if(r.kind!=='threads.create')fail('此操作不能创建聊天');
   if(r.createStarted||r.result||['failed','unknown','pending-save','bound'].includes(r.state))return {execute:false,operation:view(r)};
   r.createStarted=true;r.state='creating';await save(r);return {execute:true,operation:view(r)};
  }
  if(action!=='result')fail('宿主管理接口不存在',404);
  if(!['completed','failed','unknown'].includes(input.status))fail('宿主管理结果状态无效',400);
  if(input.status!=='completed'){
   if(r.result)fail('宿主操作已有结果');
   r.state=r.createStarted||r.initializeStarted||input.status==='unknown'?'unknown':'failed';r.message=text(input.error)?input.error.replaceAll(bearer,'[已隐藏凭据]'):'宿主操作未完成，请核对原操作';
   if(input.result!==undefined)r.pendingResult=clone(input.result);
   if(r.kind==='threads.create')await service.finishConversationCreation(r.workspaceId,{role:r.role,interfaceId:r.interfaceId??undefined,creationId:r.creationId,status:r.state,message:r.message});
   await save(r);return state(r);
  }
  const resultDigest=hash(input.result);
  if(r.resultDigest){if(r.resultDigest!==resultDigest)fail('宿主操作已有不同结果');return state(await finalize(r));}
  if(r.kind==='projects.list')validateProjects(input.result);
  if(r.kind==='threads.list')validateThreads(input.result);
  if(['threads.create','threads.inspect','threads.reconcile'].includes(r.kind))await validateThread(r,input.result);
  if(r.resultDigest&&r.resultDigest!==resultDigest)fail('宿主操作已有不同结果');
  // 先保全原工具结果；绑定落盘失败只能恢复同一结果，不能再次创建。
  r.result=clone(input.result);r.resultDigest=resultDigest;r.resultVerified=true;r.state='result-received';await save(r);
  return state(await finalize(r));
  }finally{releaseMutation?.();}
 });}
 function managementBinding(id){
  if(!id)fail('请从当前工程绑定项目；管理准备不能使用全局聊天');
  const current=service.conversationState(id),selected=current.codexProject;
  const binding=[current.planning.current,current.editing.current].find(b=>b&&b.host===selected?.host&&b.projectId===selected?.projectId&&uuid(b.threadId));
  if(!selected||!binding){const error=new ProjectError('请先通过绑定项目入口完成工程规划绑定',409);error.conversationWait={projectId:id,role:'planning',reason:'project-binding-required',bindingPath:`/api/projects/${id}/manual-binding`};throw error;}
  return binding;
 }
 async function checkedManagementBinding(id){
  managementBinding(id);
  const current=service.conversationState(id),selected=current.codexProject;
  for(const binding of [current.planning.current,current.editing.current].filter(b=>b&&b.host===selected.host&&b.projectId===selected.projectId&&uuid(b.threadId))){
   const verified=await availability?.check(id,{role:binding.role,interfaceId:binding.interfaceId??undefined});
   if(!verified?.ready)continue;
   let evidence={};try{evidence=await checkCapabilities?.({workspaceId:id,role:binding.role,interfaceId:binding.interfaceId,binding:clone(binding),requirements:['identity','messageDelivery','callback'],connectionGeneration:await availability?.getConnectionGeneration(),management:true})??{};}catch{}
   if(['identity','messageDelivery','callback'].every(k=>evidence[k]?.status==='verified'))return {...binding,connectionGeneration:verified.availability.connectionGeneration};
  }
  fail('本工程工作聊天身份或管理投递能力尚未核实，请先核对连接；原操作与输入保留',503);
 }
 const bindingBasis=state=>({project:state.codexProject,generation:state.generation??0,
  planning:state.planning.current?.id??null,editing:state.editing.current?.id??null});
 async function preflight(id,input={},{reuseSharedMain=false,sharedMainEvidence=reuseSharedMain}={}){
  const wait={projectId:id,role:input.role,pageId:input.pageId??null,bindingPath:`/api/projects/${id}/manual-binding`};
  let s,sharedBinding;
  try{managementBinding(id);s=selection(id,input);}catch(error){if(!error.conversationWait)throw error;return {ready:false,checks:[],conversationWait:{...wait,...error.conversationWait}};}
  const otherRole=input.role==='planning'?'editing':'planning',main=s.current[otherRole].current;
  if(reuseSharedMain&&!s.slot.current&&main?.currentSession&&reuseCurrentSession){
   const before=bindingBasis(s.current),peerInput={...input,role:otherRole};
   const peer=await availability?.check(id,peerInput);
   if(peer&&!peer.ready)return {ready:false,checks:[],availability:peer.availability,
    conversationWait:{...wait,reason:'chat-availability-required'},message:peer.availability.message};
   const verified=await inspectCurrentSession?.(id,main.id);
   const messageForReuse=verified?.message??'现有主聊天的连接身份待核验。';
   const waitingForSession=message=>({ready:false,checks:[{name:'复用工程主聊天',status:'unverified',detail:message}],
    binding:main,currentSession:verified,conversationWait:{...wait,reason:'current-session-required'},message});
   if(!verified?.verified)return waitingForSession(messageForReuse);
   let message,reused;
   try{const result=await reuseCurrentSession(id,{confirmed:true,role:input.role},{expectedPeerId:main.id});message=result.message;if(result.reused)reused=result.operation.binding;}
   catch(error){if(!(error instanceof ProjectError))throw error;message=error.message;}
   s=selection(id,input);
   if(!s.slot.current)return waitingForSession(message??messageForReuse);
   const after=bindingBasis(s.current);
   if(reused?.id!==s.slot.current.id||reused.threadId!==main.threadId||!isDeepStrictEqual(after,{...before,[input.role]:reused?.id}))
    return {ready:false,checks:[],conversationWait:{...wait,reason:'binding-changed'},message:'工程或角色绑定已变化，请重新核对后单独开始'};
   sharedBinding={before,after};
  }
  if(!s.slot.current)return {ready:false,checks:[],conversationWait:{...wait,interfaceId:s.interfaceId,reason:'role-binding-required'},message:input.role==='planning'?'请准备本工程的界面设计聊天。':'请准备本工程的组件制作聊天。'};
  const requirements=['identity','messageDelivery','fileAccess','callback'];
  const target=service.current(id).pages.find(p=>p.id===input.pageId)?.instances.find(i=>i.id===input.instanceId);
  if(input.imageRead||input.targetSnapshot?.type==='image'||target?.type==='image'||input.referenceIds?.length||['reference-analysis','style-page-analysis','component-generation','visual-draft'].includes(input.kind))requirements.push('imageRead');
  if(input.imageGeneration||['component-generation','visual-draft'].includes(input.kind))requirements.push('imageGeneration');
  let evidence={};try{evidence=await checkCapabilities?.({workspaceId:id,role:input.role,pageId:input.pageId??null,interfaceId:s.interfaceId,binding:clone(s.slot.current),requirements:clone(requirements),connectionGeneration:await availability?.getConnectionGeneration(),sharedMainEvidence})??{};}catch{}
  const checks=requirements.map(capability=>({capability,status:['verified','unavailable'].includes(evidence[capability]?.status)?evidence[capability].status:'unverified',message:evidence[capability]?.message??null}));
  const artifacts=await checkArtifacts?.({id,input,binding:clone(s.slot.current),sharedMainEvidence});
  if(artifacts?.checks)checks.push(...artifacts.checks);
  const capabilitiesReady=checks.every(c=>c.status==='verified'||c.ready===true);
  const verified=await availability?.check(id,input)??{ready:false,availability:{status:'unknown',message:'聊天当前可用性待核对。'}};
  const currentSession=await inspectCurrentSession?.(id,s.slot.current.id);
  if(currentSession)checks.push({id:'current-session',name:'当前聊天连接时效',ready:currentSession.verified,status:currentSession.verified?'verified':'unverified',detail:currentSession.verified?'当前直接交付连接已核验。':currentSession.message,action:'沿原接入操作续期当前聊天连接，再在原功能开始。'});
  const latest=selection(id,input),stable=latest.slot.current?.id===s.slot.current.id&&(latest.current.generation??0)===(s.current.generation??0);
  const ready=stable&&capabilitiesReady&&verified.ready&&currentSession?.verified!==false;
  return {ready,checks,bindingGeneration:s.current.generation??0,availability:verified.availability,...(currentSession?{currentSession}:{}),...(artifacts?.manifest?{artifacts:artifacts.manifest}:{}),binding:clone(s.slot.current),...(ready&&sharedBinding?{sharedBinding}:{}),...(!ready?{conversationWait:{...wait,interfaceId:s.interfaceId,reason:!stable?'binding-changed':currentSession?.verified===false?'current-session-required':capabilitiesReady?'chat-availability-required':'capability-required'},message:!stable?'工程或角色绑定已变化，请重新核对后单独开始':currentSession?.verified===false?currentSession.message:capabilitiesReady?verified.availability.message:'必要连接能力尚未全部核实，请核对下列项目后在原功能重新开始；原输入已保留。'}:{})};
 }
 function assertExpectedBinding(id,pageId,expected){
  if(expected===undefined)return;
  const state=service.conversationState(id,{pageId});
  const roles=['planning','editing'];
  if(!expected||!uuid(expected.targetThreadId)||state.codexProject?.host!=='local'||!roles.every(role=>{
   const binding=state[role]?.current;
   return uuid(expected[role])&&binding?.id===expected[role]&&binding.role===role&&binding.threadId===expected.targetThreadId&&binding.host===state.codexProject.host&&binding.projectId===state.codexProject.projectId;
  }))fail('工程主聊天的双职责绑定已变化或尚未核对，请保留原请求',409);
 }
 async function resolveTarget(input,role,options){
  const id=input.context?.projectId;if(!id)fail('业务请求需要工程身份',400);
  assertExpectedBinding(id,input.context?.pageId,input.expectedBinding);
  const readiness=await preflight(id,{...input.context,role},options);
  if(!readiness.ready){const {checks,availability,message:summary}=readiness,blocked=checks.filter(c=>c.id&&!c.ready),message=blocked.length?blocked.map(c=>c.detail+'；'+(c.files??[]).map(f=>f.path+(f.message?'：'+f.message:'')).join('；')+'；'+(c.action??'重新检查')).join('。'):summary;const error=new ProjectError(message??'请先绑定工程项目和工作聊天，完成后单独开始',409);error.conversationWait=readiness.conversationWait;error.preflight={checks,availability,message:summary};error.readiness=readiness;throw error;}
  const s=selection(id,{role,pageId:input.context?.pageId}),binding=s.slot.current;
  assertExpectedBinding(id,input.context?.pageId,input.expectedBinding);
  if(!binding||binding.id!==readiness.binding.id||binding.host!==readiness.binding.host||binding.projectId!==readiness.binding.projectId||(s.current.generation??0)!==readiness.bindingGeneration){const error=new ProjectError('工程或角色绑定已变化，请重新核对后单独开始',409);error.conversationWait={projectId:id,role,pageId:input.context?.pageId??null,reason:'binding-changed',bindingPath:`/api/projects/${id}/manual-binding`};throw error;}
  const project=service.current(id),pageId=input.context?.pageId??null;
  const handoff={...(readiness.artifacts?{artifacts:readiness.artifacts}:{}),schemaVersion:1,projectFile:join(service.directory(id),'project.json'),workspaceId:id,revision:project.revision,pageId,interfaceId:s.current.interfaceId,role,planningBindingId:s.current.planning.current?.id??null,editingBindingId:s.current.editing?.current?.id??null,rulesDocuments:['AGENTS.md','CONTEXT.md','docs/adr/0003-project-and-interface-conversations.md'],formalStyleVersionId:project.styleLibrary?.selectedVersionId??null,referenceIds:(project.referencePlanning?.references??[]).map(r=>r.id),planDigests:(project.referencePlanning?.versions??[]).filter(v=>!pageId||v.basis?.pageId===pageId).map(v=>v.digest),approvalIds:(project.referencePlanning?.approvals??[]).filter(a=>!pageId||a.pageId===pageId).map(a=>a.id),assetVersionIds:(project.pages.find(p=>p.id===pageId)?.instances??[]).filter(i=>i.versionId).map(i=>i.versionId),tasks:(project.componentGeneration?.tasks??[]).filter(t=>!pageId||t.pageId===pageId).map(t=>({id:t.id,requestId:t.requestId,status:t.status,approvalId:t.approval?.id}))};
  return {targetThreadId:binding.threadId,conversation:{hostId:binding.host,codexProjectId:binding.projectId,targetThreadId:binding.threadId,workspaceId:id,interfaceId:s.current.interfaceId,role,bindingGeneration:binding.id,pageId,handoff}};
 }
 return {setOrigin:v=>{origin=v;},projects,refresh,select,ensure,continue:(id,input)=>ensure(id,input,true),associate,open,openHistory,inspectHistoryOpen,reconcile,inspect,history,receive,resolveTarget,preflight,assertExpectedBinding,candidates,refreshCandidates};
}
