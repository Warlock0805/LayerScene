import {randomUUID, timingSafeEqual} from 'node:crypto';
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
const planOnlyUnknown = '无法确认 ChatGPT 对本应用的额外积分已禁用。分析已暂停，请在 ChatGPT 用量设置查看。';
const usageLink = 'https://chatgpt.com/settings/usage';
const officialBlocks = new Map([
 ['subscription_sharing_user_not_eligible','subscription-ineligible'],
 ['subscription_sharing_usage_limit_exceeded','subscription-usage-limit'],
 ['subscription_sharing_usage_unavailable','subscription-usage-unavailable'],
 ['subscription_sharing_invalid_user','subscription-expired']
]);
const boundedUsageBlocks=new Set(['subscription-usage-limit','subscription-usage-unavailable']);
const usageMessages = {
 'subscription-usage-limit':'ChatGPT 返回订阅或应用用量已达限额。请在 ChatGPT 用量设置核对。',
 'subscription-usage-unavailable':'ChatGPT 暂时无法核对用量，请稍后重新检查。',
 'subscription-usage-receipt-unverified':'原分析用量回执待核对。请在订阅设置重新检查，原记录会继续保留。'
};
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

export function createSubscription({privateDirectory,projectRoot,fetchImpl=fetch,openBrowser=openSubscriptionBrowser,verifyPlanOnly,readOriginalOutcome,now=Date.now} = {}) {
 const store = createSubscriptionStore({privateDirectory,projectRoot});
 const provider = createSubscriptionProvider(fetchImpl);
 let pending,feedback,latestView,journal,usageRevision=0,queue=Promise.resolve();
 const live=new Set(),dirty=new Set();
 async function usageJournal(){return journal??=await store.readUsage();}
 async function read(){
  await usageJournal();
  return store.read();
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
 function usageBlock(account){
  const record=usageRecord(account?.id);
  if(record?.pending.some(item=>!live.has(item.key)))return 'subscription-usage-receipt-unverified';
  if(dirty.has(account?.id))return record?.block??'subscription-usage-receipt-unverified';
  return record&&Object.hasOwn(record,'block')?record.block:account?.usageBlock;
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
 function view(data) {
  const account = activeAccount(data);
  const usageRecordForAccount=usageRecord(account?.id);
  const status=effectiveStatus(account),models=modelState(account);
  const planOnly = account?.planOnly===true;
  const block = usageBlock(account);
  const message = messages[status];
  const authorizing = !!currentAttempt();
  const analysisBlock = status!=='connected'?'subscription-'+status:block??(!planOnly?'subscription-plan-only-unverified':models.status!=='listed'||!models.items.length?'subscription-model-unverified':null);
  const usage = {path:'chatgpt-plan',planOnly:planOnly?'verified':'unknown',remaining:null,link:usageLink,canTryOnce:status==='connected'&&planOnly&&models.status==='listed'&&models.items.length>0&&boundedUsageBlocks.has(block)&&!dirty.has(account.id)&&!usageRecordForAccount?.pending.some(item=>item.retry),
   message:usageMessages[block]??(planOnly?'已核验仅使用订阅额度。ChatGPT 用量设置显示适用限额。':planOnlyUnknown),
   lastReported:usageRecordForAccount?.lastReportedUsage??account?.lastReportedUsage??null};
  return latestView={
   status,message,feedback:feedback??null,pending:authorizing,
   account:account?{id:account.id,label:account.email??'ChatGPT 账号'}:null,
   accounts:data.accounts.map(item=>({id:item.id,label:item.email??'ChatGPT 账号',status:effectiveStatus(item)})),
   models,usage,
   analysis:{ready:analysisBlock===null,code:analysisBlock}
  };
 }
 async function getState() {return view(await read());}
 async function begin(origin, accountId) {
  const data = await read();
  if (currentAttempt()) return view(data);
  const account = accountId?data.accounts.find(item=>item.id===accountId):undefined;
  if (accountId && !account) throw subscriptionError('subscription-account-unknown','未找到此本机 ChatGPT 账号。',404);
  if (!data.hostId) {
   data.hostId = 'urn:uuid:'+randomUUID();
   await store.write(data);
  }
  const attempt = authorizationRequest({origin,hostId:data.hostId,account});
  pending = {...attempt,expiresAt:now()+10*60*1000};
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
  const code = query.get('code'), returnedId = query.get('client_id'), clientId = attempt.account?.clientId ?? returnedId;
  try {
   if (!code || query.getAll('code').length!==1 || query.getAll('client_id').length>1 ||
       !/^oaiapp_[A-Za-z0-9_-]+$/.test(clientId??'') || (returnedId!==null&&returnedId!==clientId)) {
    throw subscriptionError('subscription-callback-invalid','ChatGPT 授权回调缺少有效的应用注册，请重新发起授权。',422);
   }
   const result = await provider.exchange(attempt,code,clientId);
   const identity = await provider.validateIdentity(result?.id_token,{clientId,nonce:attempt.nonce,now:now()});
   const data = await read();
   const saved = data.accounts.find(account=>account.clientId===clientId);
   if (saved && !verifiedIdentity(saved,identity)) throw subscriptionError('subscription-account-mismatch','此次授权身份与所选账号不一致，已保留原账号。',422);
   const tokens = tokenSet(result,now());
   const account = {...saved,...identity,clientId,id:saved?.id??randomUUID(),tokens,
    status:hasPlan(tokens)?'connected':'identity-only',models:null,planOnly:false};
   if (!tokens) account.tokens = {idToken:result.id_token,scopes:[],accessToken:null,refreshToken:null,expiresAt:0};
   if (saved) data.accounts[data.accounts.indexOf(saved)] = account;
   else data.accounts.push(account);
   data.activeId = account.id;
   await store.write(data);
   const usage=usageRecord(account.id);
   if(usage?.authorizationBlock&&account.status==='connected'){
    delete usage.authorizationBlock;
    usageRevision++;
    await persistUsage();
   }
   view(data);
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
  if (account.status==='identity-only') {
   account.models = null;
   account.planOnly = false;
  }
  view(data);
  await store.write(data);
 }
 function disableAccount(account, code) {
  account.status = code==='subscription-ineligible'?'ineligible':'expired';
  if (account.status==='expired') account.tokens = null;
  account.models = null;
  account.planOnly = false;
 }
 async function verifyUsage(account) {
  if (!verifyPlanOnly) return false;
  try {return await verifyPlanOnly({accessToken:account.tokens.accessToken})===true;}
  catch {return false;}
 }
 async function check() {
  const data = await read(), account = activeAccount(data);
  if (!account || account.status!=='connected') return view(data);
  try {
   await renew(data,account);
   if (account.status!=='connected') return view(data);
   account.models = {status:'listed',items:await provider.models(account.tokens.accessToken),checkedAt:new Date(now()).toISOString()};
   account.planOnly = await verifyUsage(account);
   const usage=usageRecord(account.id);
   for(const item of usage?.pending.filter(item=>!live.has(item.key))??[]){
    const outcome=await readOriginalOutcome?.(item);
    if(outcome&&outcome.accountId===account.id)applyUsageOutcome(account,item,outcome);
   }
   if(usage||dirty.size)await persistUsage();
   feedback = '已检查当前 ChatGPT 账号的模型目录。';
  } catch (error) {
   if (['subscription-ineligible','subscription-expired'].includes(error.code)) disableAccount(account,error.code);
   else account.models = {status:'unavailable',items:[],checkedAt:new Date(now()).toISOString()};
   feedback = error.status?error.message:'暂时无法检查 ChatGPT 模型目录。';
  }
  await store.write(data);
  return view(data);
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
  account.planOnly = false;
  await store.write(data);
  pending = null;
  feedback = revoked===false?'已退出本机账号。远端撤销尚未确认，请在 ChatGPT 设置断开连接。':messages['signed-out'];
  return view(data);
 }
 function authorizeModel(account,{model,accountId,usageRetry,key}){
  if(!account||accountId&&accountId!==account.id)throw subscriptionError('subscription-account-required','请核对当前工程请求绑定的本机订阅账号。');
  const status=effectiveStatus(account);
  if(status!=='connected')throw subscriptionError('subscription-'+status,messages[status]);
  if(!hasPlan(account.tokens))throw subscriptionError('subscription-identity-only',messages['identity-only']);
  const block=usageBlock(account);
  const retry=boundedUsageBlocks.has(block)&&usageRetry===true&&!dirty.has(account.id)&&!usageRecord(account.id)?.pending.some(item=>item.retry&&item.key!==key);
  if(block&&!retry)throw subscriptionError(block,usageMessages[block]);
  if(!account.planOnly)throw subscriptionError('subscription-plan-only-unverified',planOnlyUnknown);
  const catalog=modelState(account);
  const selected=model===undefined?catalog.items[0]:catalog.items.find(item=>item.id===model);
  if(catalog.status!=='listed'||!selected)throw subscriptionError('subscription-model-unverified','请先检查当前账号的模型目录并选择可见模型。');
  return {accountId:account.id,accessToken:account.tokens.accessToken,model:selected.id,retry};
 }
 async function prepareAnalysis({model,accountId,usageRetry}={}){
  const data=await read(),account=activeAccount(data);
  view(data);
  if(!account||accountId&&accountId!==account.id)throw subscriptionError('subscription-account-required','请核对当前工程请求绑定的本机订阅账号。');
  if(account.status!=='connected')throw subscriptionError('subscription-'+account.status,messages[account.status]);
  try{await renew(data,account);}
  catch(error){
   if(error.code==='subscription-expired'){
    disableAccount(account,error.code);
    view(data);
    await store.write(data);
   }
   throw error;
  }
  const authorization=authorizeModel(account,{model,accountId,usageRetry});
  if(!await verifyUsage(account)){
   account.planOnly=false;
   view(data);
   await store.write(data);
   throw subscriptionError('subscription-plan-only-unverified',planOnlyUnknown);
  }
  return authorization;
 }
 async function dispatchAnalysis(input,invoke){
  const data=await read(),account=activeAccount(data),authorization=authorizeModel(account,input);
  const {projectId,requestId}=input,key=projectId+'/'+requestId,record=usageRecord(account.id,true);
  if(record.pending.some(item=>item.key===key))throw subscriptionError('subscription-usage-receipt-unverified',usageMessages['subscription-usage-receipt-unverified']);
  const entry={projectId,requestId,key,retry:authorization.retry,priorBlockReceipt:record.blockReceipt??null};
  record.pending.push(entry);
  live.add(key);
  try{await persistUsage();}
  catch(error){record.pending=record.pending.filter(item=>item!==entry);live.delete(key);throw error;}
  try{return {response:invoke(authorizeModel(account,{...input,key}))};}
  catch(error){
   record.pending=record.pending.filter(item=>item!==entry);
   live.delete(key);
   await persistUsage();
   throw error;
  }
 }
 function applyUsageOutcome(account,entry,{code,status,usage}){
  const record=usageRecord(account.id,true),blocked=officialBlocks.get(code);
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
   catch(error){dirty.add(accountId);throw error;}
   const data=await read(),account=data.accounts.find(item=>item.id===accountId);
   if(!account)return;
   if((blocked==='subscription-expired'||blocked==='subscription-ineligible')&&account.status==='connected'){
    disableAccount(account,blocked);
    await store.write(data);
   }
   view(data);
  });
 }
 return {
  state:()=>serial(getState),
  // 对话只读刷新使用本机账号标识，派发和原返回补存仍核对当前授权。
  dialogueAccountId:()=>serial(async()=>{
   if(latestView)return latestView.account?.id??null;
   try{return (await getState()).account?.id??null;}catch{return null;}
  }),
  dialogueUsage:()=>serial(async()=>{
   if(!latestView){try{await getState();}catch{return null;}}
   const usage=latestView.usage,account=latestView.account;
   return usage.canTryOnce&&!dirty.has(account?.id)?{canTryOnce:true,link:usage.link}:null;
  }),
  begin:(origin,id)=>serial(()=>begin(origin,id)),
  finish:query=>serial(()=>finish(query)),
  cancel:()=>serial(async()=>{
   if (currentAttempt()) {pending=null;feedback='已取消本次 ChatGPT 授权。';}
   return getState();
  }),
  check:()=>serial(check),
  signOut:()=>serial(signOut),
  prepareAnalysis:input=>serial(()=>prepareAnalysis(input)),
  dispatchAnalysis:(input,invoke)=>serial(()=>dispatchAnalysis(input,invoke)),
  recordAnalysisOutcome
 };
}
