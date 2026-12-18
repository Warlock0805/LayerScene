import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ProjectError} from './project-service.js';

// 本机时钟可能落后于签发方。仅对签发和生效时间允许短暂偏差，过期判断独立。
const futureClockSkewSeconds = 30;
const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const tokenEndpoint = issuer + '/api/accounts/oauth/token';
const requestedScopes = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const diagnosticOAuthCodes = new Set(['invalid_request','unauthorized_client','unsupported_grant_type','invalid_scope','server_error','temporarily_unavailable']);
export const planScope = 'chatgpt.tokens.use.direct';
export const resourceScope = 'resource.invoke';
export const callbackPath = '/auth/callback';

export function subscriptionError(code, message, status = 409) {
 return Object.assign(new ProjectError(message, status), {code});
}

const run = promisify(execFile);
export async function openSubscriptionBrowser(url) {
 if (process.platform === 'win32') {
  const result = run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Start-Process -FilePath ([Console]::In.ReadLine()) -ErrorAction Stop'],{windowsHide:true,timeout:10000});
  result.child.stdin.on('error',()=>{});
  result.child.stdin.end(url+'\n');
  await result;
 } else {
  await run(process.platform==='darwin'?'open':'xdg-open',[url],{timeout:10000});
 }
}

export function authorizationRequest({origin,hostId,account,registrationId}) {
 const clientId = account?.clientId ?? registrationId ?? 'dynamic_agent_client';
 const nonce = randomBytes(32).toString('base64url');
 const state = randomBytes(32).toString('base64url');
 const verifier = randomBytes(32).toString('base64url');
 const redirectUri = origin + callbackPath;
 const url = new URL(issuer+'/api/accounts/authorize');
 const fields = {
  client_id:clientId,ext_agent_host_id:hostId,response_type:'code',redirect_uri:redirectUri,
  scope:requestedScopes,resource,state,nonce,code_challenge_method:'S256',
  code_challenge:createHash('sha256').update(verifier).digest('base64url')
 };
 if (clientId==='dynamic_agent_client') fields.agent_name_hint = 'LayerScene';
 if (account?.tokens?.idToken) fields.id_token_hint = account.tokens.idToken;
 if (account?.email) fields.login_hint = account.email;
 if (account?.tokens && !account.tokens.scopes.includes(planScope)) fields.prompt = 'consent';
 url.search = new URLSearchParams(fields);
 return {url:url.href,state,nonce,verifier,redirectUri,account};
}

function identityServiceFailure(stage,response) {
 return subscriptionError('subscription-service-unavailable',`无法读取 ChatGPT ${stage}（HTTP ${response.status}），请检查网络和代理后重新授权。`,503);
}

function identityFailure(reason='身份凭据的格式或签名无效') {
 return subscriptionError('subscription-identity-unverified',`无法验证此次 ChatGPT 账号身份。${reason}。请重新发起授权。`,422);
}

export function createSubscriptionProvider(fetchImpl) {
 let discovery, jwks;
 async function request(url, options = {}) {
  try {
   return await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
  } catch {
   throw subscriptionError('subscription-service-unavailable','暂时无法连接 ChatGPT 授权服务，请稍后重试。',503);
  }
 }
 async function json(response) {
  try {return await response.json();}
  catch {throw subscriptionError('subscription-service-unavailable','ChatGPT 授权服务返回无法读取的结果。',503);}
 }
 function authEndpoint(value) {
  try {
   const url = new URL(value);
   if (url.origin===issuer && !url.username && !url.password && !url.hash) return url.href;
  } catch {}
  throw identityFailure();
 }
 async function configuration() {
  if (discovery) return discovery;
  const response = await request(issuer+'/.well-known/openid-configuration');
  if (!response.ok) throw identityServiceFailure('登录配置',response);
  const data = await json(response);
  if (data?.issuer!==issuer) throw identityFailure('登录配置的签发方不匹配');
  return discovery = {jwks:authEndpoint(data.jwks_uri),revocation:data.revocation_endpoint};
 }
 async function token(fields) {
  const response = await request(tokenEndpoint,{method:'POST',body:new URLSearchParams({...fields,resource})});
  if (response.ok) return json(response);
  const body = await response.json().catch(()=>null);
  if (['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired','refresh_token_invalidated','refresh_token_reused'].includes(body?.error)) {
   throw subscriptionError('subscription-expired','ChatGPT 授权已失效，请重新授权。',401);
  }
  if (body?.error==='invalid_client') throw subscriptionError('subscription-client-invalid','ChatGPT 未接受此应用注册，请核对账号连接。',403);
  const code = typeof body?.error==='string'?body.error:body?.error?.code;
  const details = [`HTTP ${response.status}`];
  if (diagnosticOAuthCodes.has(code)) details.push(code);
  const requestId = response.headers.get('x-request-id');
  if (/^req_[0-9a-f]{32}$/i.test(requestId??'')) details.push(`请求 ${requestId}`);
  throw subscriptionError('subscription-service-unavailable',`ChatGPT 授权暂时未完成，请稍后重试。服务响应（${details.join('，')}）。`,503);
 }
 async function validateIdentity(value, {clientId,nonce,now}) {
  const parts = typeof value==='string'?value.split('.'):[];
  if (parts.length!==3 || parts.some(part=>!/^[-_A-Za-z0-9]+$/.test(part))) throw identityFailure();
  const decode = part=>JSON.parse(Buffer.from(part,'base64url').toString('utf8'));
  let header, claims;
  try {[header,claims]=parts.slice(0,2).map(decode);}catch{throw identityFailure();}
  if (header?.alg!=='RS256' || typeof header.kid!=='string' || header.crit!==undefined) throw identityFailure();
  const config = await configuration();
  const loadKeys = async()=>{
   const response = await request(config.jwks);
   if (!response.ok) throw identityServiceFailure('验签公钥',response);
   const data = await json(response);
   if (!Array.isArray(data?.keys)) throw identityFailure('验签公钥格式无效');
   jwks = {keys:data.keys,until:now+5*60*1000};
  };
  const matchingKey = ()=>jwks.keys.filter(k=>k?.kid===header.kid && k.kty==='RSA' && (!k.alg || k.alg==='RS256') && (!k.use || k.use==='sig'));
  if (!jwks || jwks.until<=now) await loadKeys();
  else if (!matchingKey().length) await loadKeys();
  const keys = matchingKey();
  try {
   if (keys.length!==1) throw identityFailure();
   const key = createPublicKey({format:'jwk',key:keys[0]});
   if (!verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),key,Buffer.from(parts[2],'base64url'))) throw identityFailure();
  } catch {throw identityFailure();}
  const seconds = now/1000, audience = [].concat(claims?.aud ?? []);
  if (claims?.iss!==issuer || !audience.includes(clientId) || (audience.length>1 && claims.azp!==clientId) ||
      (claims.azp!==undefined && claims.azp!==clientId) || typeof claims.sub!=='string' || !claims.sub.trim())
   throw identityFailure('身份凭据与签发方或应用不匹配');
  if (nonce!==undefined && claims.nonce!==nonce) throw identityFailure('身份凭据与本次授权不匹配');
  if (!Number.isFinite(claims.exp) || !Number.isFinite(claims.iat) || claims.exp<=claims.iat ||
      (claims.nbf!==undefined && (!Number.isFinite(claims.nbf) || claims.nbf>=claims.exp)))
   throw identityFailure('身份凭据的有效时间无效');
  if (claims.exp<=seconds-5) throw identityFailure('身份凭据已过期，请检查系统时间');
  if (claims.iat>seconds+futureClockSkewSeconds || claims.nbf>seconds+futureClockSkewSeconds)
   throw identityFailure('身份凭据的签发或生效时间超前，请检查系统时间');
  return {issuer,subject:claims.sub,email:typeof claims.email==='string'?claims.email:null};
 }
 return {
  exchange:(attempt,code,clientId)=>token({grant_type:'authorization_code',client_id:clientId,code,code_verifier:attempt.verifier,redirect_uri:attempt.redirectUri}),
  refresh:account=>token({grant_type:'refresh_token',client_id:account.clientId,refresh_token:account.tokens.refreshToken}),
  validateIdentity,
  async revoke(account) {
   const endpoint = authEndpoint((await configuration()).revocation);
   const response = await request(endpoint,{method:'POST',body:new URLSearchParams({token:account.tokens.refreshToken,token_type_hint:'refresh_token',client_id:account.clientId})});
   return response.status===200;
  },
  async models(accessToken) {
   const response = await request(resource+'/models',{headers:{Authorization:'Bearer '+accessToken}});
   if (response.status===401) throw subscriptionError('subscription-expired','ChatGPT 未接受当前授权，请重新授权。',401);
   const data = await json(response);
   if (data?.error?.code==='subscription_sharing_user_not_eligible') throw subscriptionError('subscription-ineligible','当前 ChatGPT 账号、工作区或策略不符合订阅使用资格。',403);
   if (!response.ok || !Array.isArray(data?.models)) throw subscriptionError('subscription-models-unavailable','暂时无法取得这个账号的模型目录。',503);
   return data.models.filter(model=>model?.visibility==='list' && typeof model.slug==='string' && model.slug && typeof model.display_name==='string').map(model=>({id:model.slug,name:model.display_name}));
  }
 };
}
