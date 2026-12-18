import {randomUUID, timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {authorizationRequest, createSubscriptionProvider, openSubscriptionBrowser, planScope, resourceScope, subscriptionError} from './subscription-provider.js';
import {createSubscriptionStore} from './subscription-storage.js';

const messages = {
 unconfigured:'尚未连接 ChatGPT 账号。',
 connected:'ChatGPT 账号已连接。',
 'signed-out':'此 ChatGPT 账号已退出。',
 'identity-only':'ChatGPT 身份已验证，当前授权范围缺少订阅调用权限。',
 expired:'ChatGPT 授权已失效，请重新授权。',
 ineligible:'当前 ChatGPT 账号、工作区或策略不符合订阅使用资格。'
};
const usageLink = 'https://chatgpt.com/settings/usage';
const reasoningEfforts=['low','medium','high','xhigh','max'];
const effortsWithNone=['none',...reasoningEfforts];
const effortsByModel=new Map([
 ['gpt-6.2-astra',reasoningEfforts],
 ['gpt-6.2-sol',reasoningEfforts],
 ['gpt-6.1-sol',reasoningEfforts],
 ['gpt-6-astra',reasoningEfforts],
 ['gpt-6.1-terra',effortsWithNone],
 ['gpt-6-sol',effortsWithNone],
 ['gpt-6-luna',effortsWithNone],
 ['gpt-5.6-sol',effortsWithNone],
 ['gpt-5.6-terra',effortsWithNone],
 ['gpt-5.6-luna',effortsWithNone]
]);
const responseBlocks = new Map([
 ['subscription_sharing_user_not_eligible','subscription-ineligible'],
 ['subscription_sharing_usage_limit_exceeded','subscription-usage-limit'],
 ['subscription_sharing_usage_unavailable','subscription-usage-unavailable'],
 ['subscription_sharing_invalid_user','subscription-expired'],
 ['responses-rate-limit','subscription-platform-rate-limit']
]);
const boundedUsageBlocks=new Set(['subscription-usage-limit','subscription-usage-unavailable','subscription-platform-rate-limit']);
const unverifiedUsage='subscription-usage-receipt-unverified';
const usageMessages = {
 'subscription-usage-limit':'ChatGPT 返回订阅或应用用量已达限额。请在 ChatGPT 用量设置核对。',
 'subscription-usage-unavailable':'ChatGPT 暂时无法核对用量，请稍后重新检查。',
 'subscription-platform-rate-limit':'ChatGPT 返回速率限制，已暂停此账号的分析派发。请稍后尝试。',
 'subscription-usage-receipt-unverified':'原分析用量回执待核对。请在订阅设置重新检查，原记录会继续保留。'
};
const validClientId=id=>typeof id==='string'&&/^oaiapp_[A-Za-z0-9_-]+$/.test(id);
function activeAccount(data) {return data.accounts.find(account=>account.id===data.activeId);}
function scopes(value) {return typeof value==='string'?value.split(/\s+/).filter(Boolean):[];}
function tokenSet(value, now, previous) {
 const accessToken = value?.access_token;
 if (typeof accessToken!=='string' || !accessToken || value.token_type?.toLowerCase()!=='bearer' ||
     !Number.isFinite(value.expires_in) || value.expires_in<=0) {
  if (!previous && !scopes(value?.scope).includes(planScope)) return null;
  throw subscriptionError('subscription-token-invalid','ChatGPT 返回的授权凭据不完整，请重新授权。',422);
 }
 return {
  accessToken,
  refreshToken:typeof value.refresh_token==='string'&&value.refresh_token?value.refresh_token:previous?.refreshToken??null,
  idToken:typeof value.id_token==='string'?value.id_token:previous?.idToken??null,
  scopes:value.scope===undefined?previous?.scopes??[]:scopes(value.scope),
  expiresAt:now+value.expires_in*1000
 };
}
function matchesState(returned, expected) {
 if (typeof returned!=='string' || Buffer.byteLength(returned)!==Buffer.byteLength(expected)) return false;
 return timingSafeEqual(Buffer.from(returned),Buffer.from(expected));
}
function statusFor(account, now) {
 if (!account) return 'unconfigured';
 if (account.status!=='connected') return account.status;
 return account.tokens?.expiresAt<=now?'expired':'connected';
}
function modelState(account) {
 return account?.models ?? {status:'unknown',items:[],checkedAt:null};
}
function verifiedIdentity(account, identity) {
 return account.issuer===identity.issuer && account.subject===identity.subject;
}
function hasPlan(tokens) {return tokens?.scopes.includes(planScope) && tokens.scopes.includes(resourceScope);}
function validUsage(usage) {
 const fields = ['input_tokens','output_tokens','total_tokens'];
 return Object.fromEntries(fields.filter(key=>Number.isSafeInteger(usage?.[key])&&usage[key]>=0).map(key=>[key,usage[key]]));
}
function observedBlockFor(outcome){
 if(outcome?.kind==='recognized-unknown'||outcome?.kind==='original-receipt')return responseBlocks.get(outcome.response?.code);
}

export function createSubscription({privateDirectory,projectRoot,fetchImpl=fetch,openBrowser=openSubscriptionBrowser,readOriginalOutcome:readOriginalOutcomes,now=Date.now} = {}) {
 const store = createSubscriptionStore({privateDirectory,projectRoot});
 const provider = createSubscriptionProvider(fetchImpl);
 let pending,feedback,dialogueAccount,journal,usageRevision=0,queue=Promise.resolve();
 const live=new Set(),dirty=new Set();
 async function usageJournal(){return journal??=await store.readUsage();}
 function rememberDialogueAccount(data){
  const account=activeAccount(data);
  dialogueAccount=account?{id:account.id,status:account.status,models:account.models,usageBlock:account.usageBlock,
   tokens:{expiresAt:account.tokens?.expiresAt}}:null;
 }
 async function read(){
  await usageJournal();
  const data=await store.read();
  rememberDialogueAccount(data);
  return data;
 }
 async function write(data){
  await store.write(data);
  rememberDialogueAccount(data);
 }
 function usageRecord(id,create=false){
  let record=journal?.accounts.find(item=>item.id===id);
  if(!record&&create){record={id,pending:[]};journal.accounts.push(record);}
  return record;
 }
 function effectiveStatus(account){
  const status=statusFor(account,now());
  return status==='connected'?usageRecord(account.id)?.authorizationBlock?.replace(/^subscription-/,'')??status:status;
 }
 function analysisOptionsFor(account){
  const catalog=modelState(account);
  const models=effectiveStatus(account)==='connected'&&catalog.status==='listed'
   ?catalog.items.map(item=>({...item,reasoningEfforts:effortsByModel.get(item.id)??[]})):[];
  return {accountId:account?.id??null,models};
 }
 async function classifyPending(account){
  const byProject=new Map(),outcomes=new Map();
  for(const entry of usageRecord(account?.id)?.pending??[]){
   if(live.has(entry.key))continue;
   if(!byProject.has(entry.projectId))byProject.set(entry.projectId,[]);
   byProject.get(entry.projectId).push(entry);
  }
  for(const [projectId,entries] of byProject){
   const originals=await readOriginalOutcomes?.({projectId,requestIds:entries.map(entry=>entry.requestId)});
   for(const entry of entries){
    const outcome=originals?.get(entry.requestId);
    if(outcome?.accountId===account.id){outcomes.set(entry.key,outcome);continue;}
    if(outcome?.kind!=='purged-project')continue;
    const saved=await store.readUsageOutcome({accountId:account.id,projectId,requestId:entry.requestId});
    if(!saved||!['completed','failed','incomplete','unknown'].includes(saved.status))continue;
    const response={status:saved.status,usage:validUsage(saved.usage),code:responseBlocks.has(saved.code)?saved.code:undefined};
    outcomes.set(entry.key,{kind:saved.status==='unknown'?'recognized-unknown':'original-receipt',response});
   }
  }
  return outcomes;
 }
 function connectedEvidence(account){
  return effectiveStatus(account)==='connected'?classifyPending(account):undefined;
 }
 function savedUsageBlock(account){
  const record=usageRecord(account?.id);
  return record&&Object.hasOwn(record,'block')?record.block:account?.usageBlock;
 }
 function usageGate(account,outcomes,{key:retryKey,recovering}={}){
  const record=usageRecord(account?.id);
  let hasPending=false,newRequestBlocked=false,observedBlock;
  for(const entry of record?.pending??[]){
   if(live.has(entry.key))continue;
   hasPending=true;
   const outcome=outcomes?.get(entry.key);
   observedBlock??=observedBlockFor(outcome);
   // 新提交可跳过已分类的普通未知或缺用量的已保存成功，原请求恢复仍需核对。
   const allowsNewRequest=outcome?.kind==='recognized-unknown'||outcome?.kind==='original-receipt'&&outcome.savedSuccessWithoutUsage;
   if(entry.retry||!allowsNewRequest)newRequestBlocked=true;
  }
  const unsaved=dirty.has(account?.id);
  const savedBlock=savedUsageBlock(account);
  const currentBlock=unsaved?record?.block??unverifiedUsage:savedBlock;
  return {
   block:observedBlock??(newRequestBlocked?unverifiedUsage:currentBlock),
   strictBlock:observedBlock??(hasPending?unverifiedUsage:currentBlock),
   canTryOnce:!(recovering?hasPending:newRequestBlocked)&&!observedBlock&&!unsaved&&
    boundedUsageBlocks.has(savedBlock)&&!record?.pending.some(item=>item.retry&&item.key!==retryKey)
  };
 }
 async function persistUsage(){
  const revision=usageRevision;
  await store.writeUsage(journal);
  if(revision===usageRevision)dirty.clear();
 }
 const serial = action=>{
  const current = queue.then(action);
  queue = current.catch(()=>{});
  return current;
 };
 function currentAttempt() {
  if (pending && pending.expiresAt<=now()) {
   pending = null;
   feedback = '授权等待已过期，请重新发起授权。';
  }
  return pending;
 }
 async function view(data,outcomes) {
  const account = activeAccount(data);
  outcomes??=await connectedEvidence(account);
  const usageRecordForAccount=usageRecord(account?.id);
  const status=effectiveStatus(account),models=modelState(account);
  const {block,canTryOnce}=usageGate(account,outcomes);
  const message = messages[status];
  const authorizing = !!currentAttempt();
  const modelsReady = models.status==='listed'&&models.items.length>0;
  const analysisBlock = status!=='connected'?'subscription-'+status:block??(modelsReady?null:'subscription-model-unverified');
  const usage = {path:'chatgpt-plan',remaining:null,link:usageLink,canTryOnce:status==='connected'&&modelsReady&&canTryOnce,
   message:usageMessages[block]??messages[block?.replace(/^subscription-/,'')]??'订阅限额和额外积分偏好由 ChatGPT 用量设置管理。',
   lastReported:usageRecordForAccount?.lastReportedUsage??account?.lastReportedUsage??null};
  return {
   status,message,feedback:feedback??null,pending:authorizing,registrationPending:!!data.pendingClientId,
   account:account?{id:account.id,label:account.email??'ChatGPT 账号'}:null,
   accounts:data.accounts.map(item=>({id:item.id,label:item.email??'ChatGPT 账号',status:effectiveStatus(item)})),
   models,usage,analysisOptions:analysisOptionsFor(account),
   analysis:{ready:analysisBlock===null,code:analysisBlock}
  };
 }
 async function getState() {
  return view(await read());
 }
 async function begin(origin, accountId, addAccount=false) {
  const data = await read();
  if (currentAttempt()) return view(data);
  if (typeof addAccount!=='boolean'||(addAccount&&accountId!==undefined))
   throw subscriptionError('subscription-account-selection','添加账号与重新授权请分别操作。',400);
  const account=addAccount?undefined:accountId===undefined?activeAccount(data):data.accounts.find(item=>item.id===accountId);
  if (!addAccount&&!account) {
   if (accountId!==undefined) throw subscriptionError('subscription-account-unknown','未找到此本机 ChatGPT 账号。',404);
   throw subscriptionError('subscription-account-selection','请选择已有账号，首次连接请点击「添加新账号」。',409);
  }
  const registrationId=account?account.clientId:data.pendingClientId;
  if ((account||registrationId!==undefined)&&!validClientId(registrationId))
   throw subscriptionError('subscription-registration-missing','所选账号的应用注册信息不完整，请核对本机订阅设置。',409);
  if (!data.hostId) {
   data.hostId = 'urn:uuid:'+randomUUID();
   await write(data);
  }
  const attempt = authorizationRequest({origin,hostId:data.hostId,account,registrationId});
  pending = {...attempt,registrationId,expiresAt:now()+10*60*1000};
  feedback = '请在浏览器中完成 ChatGPT 授权，然后回到 LayerScene。';
  try {await openBrowser(attempt.url);}
  catch {
   pending = null;
   feedback = '无法打开 ChatGPT 授权页面，请检查系统浏览器后重试。';
  }
  return view(data);
 }
 async function finish(query) {
  const attempt = currentAttempt();
  if (!attempt || query.getAll('state').length!==1 || !matchesState(query.get('state'),attempt.state)) {
   return {status:400,message:'授权回调与当前操作不匹配，请回到 LayerScene 核对授权状态。'};
  }
  pending = null;
  if (query.has('error')) {
   feedback = query.get('error')==='access_denied'?'已取消 ChatGPT 授权或拒绝授予权限。':'ChatGPT 未完成本次授权，请重新检查。';
   return {status:200,message:feedback};
  }
  const code = query.get('code'), returnedId = query.get('client_id'), clientId = attempt.registrationId ?? returnedId;
  try {
   if (!code || query.getAll('code').length!==1 || query.getAll('client_id').length>1 ||
       !validClientId(clientId) || (returnedId!==null&&returnedId!==clientId)) {
    throw subscriptionError('subscription-callback-invalid','ChatGPT 授权回调缺少有效的应用注册，请重新发起授权。',422);
   }
   // 注册完成后先单独保存标识。兑换或验签中断时，保留原账号和重试所需的注册。
   if (!attempt.registrationId) {
    const registration=await read();
    if (!registration.accounts.some(item=>item.clientId===clientId)) {
     registration.pendingClientId=clientId;
     await write(registration);
    }
   }
   const result = await provider.exchange(attempt,code,clientId);
   const identity = await provider.validateIdentity(result?.id_token,{clientId,nonce:attempt.nonce,now:now()});
   const data = await read();
   const saved = data.accounts.find(account=>account.clientId===clientId);
   if (saved && !verifiedIdentity(saved,identity)) throw subscriptionError('subscription-account-mismatch','此次授权身份与所选账号不一致，已保留原账号。',422);
   if (!saved && data.accounts.some(item=>verifiedIdentity(item,identity)))
    throw subscriptionError('subscription-account-exists','本次登录与已有账号相同。请选择原账号并点击「重新授权所选账号」，或使用另一个账号继续添加。',422);
   const tokens = tokenSet(result,now());
   const account = {...saved,...identity,clientId,id:saved?.id??randomUUID(),tokens,
    status:hasPlan(tokens)?'connected':'identity-only',models:null};
   if (!tokens) account.tokens = {idToken:result.id_token,scopes:[],accessToken:null,refreshToken:null,expiresAt:0};
   if (saved) data.accounts[data.accounts.indexOf(saved)] = account;
   else data.accounts.push(account);
   if (data.pendingClientId===clientId) delete data.pendingClientId;
   data.activeId = account.id;
   await write(data);
   const usage=usageRecord(account.id);
   if(usage?.authorizationBlock&&account.status==='connected'){
    delete usage.authorizationBlock;
    usageRevision++;
    await persistUsage();
   }
   feedback = messages[account.status];
   return {status:200,message:feedback};
  } catch (error) {
   feedback = error instanceof Error&&error.status?error.message:'ChatGPT 授权未完成，请回到 LayerScene 重新检查。';
   return {status:error.status??503,message:feedback};
  }
 }
 async function renew(data,account) {
  const previous = account.tokens;
  if (previous?.expiresAt>now()+30000) return;
  if (!previous?.refreshToken) throw subscriptionError('subscription-expired',messages.expired,401);
  const result = await provider.refresh(account);
  if (result?.id_token) {
   const identity = await provider.validateIdentity(result.id_token,{clientId:account.clientId,now:now()});
   if (!verifiedIdentity(account,identity)) throw subscriptionError('subscription-account-mismatch','更新的授权身份与原账号不一致，请重新授权。',422);
  }
  account.tokens = tokenSet(result,now(),previous);
  account.status = hasPlan(account.tokens)?'connected':'identity-only';
  if (account.status==='identity-only') account.models = null;
  await write(data);
 }
 function disableAccount(account, code) {
  account.status = code==='subscription-ineligible'?'ineligible':'expired';
  if (account.status==='expired') account.tokens = null;
  account.models = null;
 }
 async function check() {
  const data = await read(), account = activeAccount(data);
  if (!account || account.status!=='connected') return view(data);
  let outcomes;
  try {
   await renew(data,account);
   if (account.status!=='connected') return view(data);
   account.models = {status:'listed',items:await provider.models(account.tokens.accessToken),checkedAt:new Date(now()).toISOString()};
   const usage=usageRecord(account.id);
   outcomes=await classifyPending(account);
   for(const item of usage?.pending??[]){
    const outcome=outcomes.get(item.key);
    if(outcome?.kind==='original-receipt'||observedBlockFor(outcome))applyUsageOutcome(account,item,outcome.response);
   }
   if(usage||dirty.size)await persistUsage();
   feedback = '已检查当前 ChatGPT 账号的模型目录。';
  } catch (error) {
   if (['subscription-ineligible','subscription-expired'].includes(error.code)) disableAccount(account,error.code);
   else account.models = {status:'unavailable',items:[],checkedAt:new Date(now()).toISOString()};
   feedback = error.status?error.message:'暂时无法检查 ChatGPT 模型目录。';
  }
  await write(data);
  return view(data,outcomes);
 }
 async function signOut() {
  const data = await read(),account=activeAccount(data);
  if (!account) return view(data);
  let revoked = null;
  if (account.tokens?.refreshToken) {
   try {revoked = await provider.revoke(account);}
   catch {revoked = false;}
  }
  account.tokens = null;
  account.status = 'signed-out';
  account.models = null;
  await write(data);
  pending = null;
  feedback = revoked===false?'已退出本机账号。远端撤销尚未确认，请在 ChatGPT 设置断开连接。':messages['signed-out'];
  return view(data);
 }
 function authorizeModel(account,{model,reasoningEffort,accountId,usageRetry,recovering,key},outcomes){
  if(!account||accountId&&accountId!==account.id)throw subscriptionError('subscription-account-required','请核对当前工程请求绑定的本机订阅账号。');
  const status=effectiveStatus(account);
  if(status!=='connected')throw subscriptionError('subscription-'+status,messages[status]);
  if(!hasPlan(account.tokens))throw subscriptionError('subscription-identity-only',messages['identity-only']);
  const gate=usageGate(account,outcomes,{key,recovering}),block=recovering||usageRetry===true?gate.strictBlock:gate.block;
  const retry=usageRetry===true&&gate.canTryOnce;
  if(block&&!retry)throw subscriptionError(block,usageMessages[block]??messages[block.replace(/^subscription-/,'')]);
  const catalog=modelState(account);
  const selected=model===undefined?catalog.items[0]:catalog.items.find(item=>item.id===model);
  if(catalog.status!=='listed'||!selected)throw subscriptionError('subscription-model-unverified','请先检查当前账号的模型目录并选择可见模型。');
  if(reasoningEffort!==undefined&&!effortsByModel.get(selected.id)?.includes(reasoningEffort))
   throw subscriptionError('subscription-reasoning-unsupported','所选模型不支持此推理强度。请选择可用强度或使用服务默认。');
  return {accountId:account.id,accessToken:account.tokens.accessToken,model:selected.id,reasoningEffort,retry};
 }
 async function prepareAnalysis(input){
  const {accountId}=input;
  const data=await read(),account=activeAccount(data);
  if(!account||accountId&&accountId!==account.id)throw subscriptionError('subscription-account-required','请核对当前工程请求绑定的本机订阅账号。');
  if(account.status!=='connected')throw subscriptionError('subscription-'+account.status,messages[account.status]);
  try{await renew(data,account);}
  catch(error){
   if(error.code==='subscription-expired'){
    disableAccount(account,error.code);
    await write(data);
   }
   throw error;
  }
  const outcomes=await connectedEvidence(account);
  return authorizeModel(account,input,outcomes);
 }
 async function dispatchAnalysis(input,invoke,verifyOriginalReturn){
  const data=await read(),account=activeAccount(data);
  // 预留前核对原证据与同步平台门禁。
  const outcomes=account?.id===input.accountId?await connectedEvidence(account):undefined;
  const authorization=authorizeModel(account,input,outcomes);
  const {projectId,requestId}=input,key=projectId+'/'+requestId,record=usageRecord(account.id,true);
  if(record.pending.some(item=>item.key===key))throw subscriptionError(unverifiedUsage,usageMessages[unverifiedUsage]);
  const entry={projectId,requestId,key,retry:authorization.retry,priorBlockReceipt:record.blockReceipt??null};
  record.pending.push(entry);
  live.add(key);
  try{await persistUsage();}
  catch(error){record.pending=record.pending.filter(item=>item!==entry);live.delete(key);throw error;}
  try{
   const latestOutcomes=await connectedEvidence(account);
   // 历史用量扫描跳过本次预留，同一请求的回执在派发前单独核对。
   verifyOriginalReturn();
   const current=authorizeModel(account,{...input,key},latestOutcomes);
   if(!isDeepStrictEqual(outcomes??new Map(),latestOutcomes)||current.retry!==entry.retry)
    throw subscriptionError(unverifiedUsage,usageMessages[unverifiedUsage]);
   return {response:invoke(current)};
  }
  catch(error){
   record.pending=record.pending.filter(item=>item!==entry);
   live.delete(key);
   try{await persistUsage();}
   catch{
    // 撤销尚未落盘，保留账本原预留供后续核对。
    record.pending.push(entry);
    dirty.add(account.id);
   }
   throw error;
  }
 }
 function applyUsageOutcome(account,entry,{code,status,usage}){
  const record=usageRecord(account.id,true),blocked=responseBlocks.get(code);
  if(boundedUsageBlocks.has(blocked)){
   record.block=blocked;
   record.blockReceipt=entry.key;
  }else if(entry.retry&&status==='completed'&&entry.priorBlockReceipt===(record.blockReceipt??null)){
   record.block=null;
   delete record.blockReceipt;
  }
  if(blocked==='subscription-expired'||blocked==='subscription-ineligible')record.authorizationBlock=blocked;
  const counts=validUsage(usage);
  if(Object.keys(counts).length)record.lastReportedUsage={counts,reportedAt:new Date(now()).toISOString()};
  usageRevision++;
  if(!entry.retry||status!=='unknown')record.pending=record.pending.filter(item=>item.key!==entry.key);
  live.delete(entry.key);
  return blocked;
 }
 function recordAnalysisOutcome(input){
  const {accountId,projectId,requestId}=input,key=projectId+'/'+requestId;
  const record=usageRecord(accountId),entry=record?.pending.find(item=>item.key===key);
  if(!entry)return Promise.resolve();
  // 同步应用平台回执，随后的派发门禁即时读取。持久化失败时仍保留原回执与门禁。
  const blocked=applyUsageOutcome({id:accountId},entry,input);
  if(blocked)dirty.add(accountId);
  return serial(async()=>{
   try{await persistUsage();}
   catch(error){
    dirty.add(accountId);
    // 独立保存核账所需字段，原工程随后永久删除时可沿同一请求补记。
    const {status,code,usage}=input;
    await store.writeUsageOutcome({accountId,projectId,requestId,status,usage:validUsage(usage),
     ...(responseBlocks.has(code)?{code}:{})}).catch(()=>{});
    throw error;
   }
   const data=await read(),account=data.accounts.find(item=>item.id===accountId);
   if(!account)return;
   if((blocked==='subscription-expired'||blocked==='subscription-ineligible')&&account.status==='connected'){
    disableAccount(account,blocked);
    await write(data);
   }
  });
 }
 return {
  state:()=>serial(getState),
  currentAccountId:()=>serial(async()=>activeAccount(await read())?.id??null),
  // 对话只读刷新使用本机账号标识，派发和原返回补存仍核对当前授权。
  dialogueOptions:()=>serial(async()=>{
   if(dialogueAccount===undefined){try{await read();}catch{return {accountId:null,models:[]};}}
   return analysisOptionsFor(dialogueAccount);
  }),
  dialogueUsage:()=>serial(async()=>{
   const account=dialogueAccount,models=modelState(account);
   if(models.status!=='listed'||!models.items.length||!boundedUsageBlocks.has(savedUsageBlock(account)))return null;
   const {canTryOnce}=usageGate(account,await connectedEvidence(account));
   return effectiveStatus(account)==='connected'&&canTryOnce?{canTryOnce:true,link:usageLink}:null;
  }),
  begin:(origin,id,addAccount)=>serial(()=>begin(origin,id,addAccount)),
  finish:query=>serial(()=>finish(query)),
  cancel:()=>serial(async()=>{
   if (currentAttempt()) {pending=null;feedback='已取消本次 ChatGPT 授权。';}
   return getState();
  }),
  check:()=>serial(check),
  signOut:()=>serial(signOut),
  prepareAnalysis:input=>serial(()=>prepareAnalysis(input)),
  dispatchAnalysis:(input,invoke,verifyOriginalReturn)=>serial(()=>dispatchAnalysis(input,invoke,verifyOriginalReturn)),
  recordAnalysisOutcome
 };
}
