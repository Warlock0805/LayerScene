import {readEnvelope} from './frozen-envelope.js';

async function run([path,digest,notificationId,threadId]){
 const notice=await readEnvelope(path,digest,'唤醒通知'),claim=notice.currentSessionClaim,visualPreflight=notice.visualPreflight;
 const {operationId,role,requestId}=claim??{},projectId=notice.context?.projectId;
 const validId=value=>typeof value==='string'&&/^[\w-]{1,256}$/.test(value);
 if(notice.requestId!==notificationId||notice.targetThreadId!==threadId||!validId(threadId)||notificationId!=='wake-'+requestId||
    notice.context?.kind!=='current-session-wake'||![projectId,operationId,requestId].every(validId)||!['planning','editing'].includes(role)||!/^[a-f0-9]{64}$/.test(claim?.sessionToken??''))throw Error('唤醒通知身份不符');
 if(visualPreflight!==undefined&&(!requestId.startsWith('probe-')||!validId(visualPreflight?.visualRequestId)||
    visualPreflight.visualRequestId===requestId||visualPreflight.visualRequestId===notificationId||
    !Number.isSafeInteger(visualPreflight.expiresAt)||role!=='planning'||notice.handoffAcknowledgement))
  throw Error('唤醒通知的零图片检查范围不符');
 const statusUrl=new URL(notice.currentSessionStatus?.url),claimUrl=new URL(claim.url);
 const base='/api/projects/'+projectId+'/current-session',selectors={operationId,role,requestId};
 if([statusUrl,claimUrl].some(url=>url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.hash)||
    statusUrl.origin!==claimUrl.origin||statusUrl.pathname!==base+'/request-status'||claimUrl.pathname!==base+'/claim'||claimUrl.search||
    [...statusUrl.searchParams].length!==3||Object.entries(selectors).some(([key,value])=>statusUrl.searchParams.get(key)!==value))throw Error('唤醒通知本机地址不符');
 const headers={Authorization:'Bearer '+claim.sessionToken};
 async function request(url,step,body,expectRequestId=true){
  let response;
  try{response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6000),headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});}
  catch{throw Error(`本机${step}未收到响应`);}
  if(!response.ok)throw Error(`本机${step}返回 HTTP ${response.status}`);
  const result=await response.json();
  if(expectRequestId&&result.requestId!==requestId)throw Error(`本机${step}的原请求编号不符`);
  return result;
 }
 const status=await request(statusUrl,'状态查询');
 if(status.claimable!==true||status.claimed!==false)return {requestId,claimGranted:false,status:status.status};
 const receipt=await request(claimUrl,'领取',selectors);
 if(receipt.claimGranted!==true)return {requestId,claimGranted:false,status:receipt.status};
 if(visualPreflight){
  if(receipt.acknowledgement||receipt.sessionId!==status.sessionId||!validId(receipt.sessionId))throw Error('原信封的零图片检查会话不符');
  const {path,sha256}=receipt.handoff??{},envelope=await readEnvelope(path,sha256,'原信封');
  if(envelope.requestId!==requestId||envelope.targetThreadId!==threadId||envelope.context?.kind!=='host-diagnostic'||
    envelope.context.projectId!==projectId||envelope.context.visualRequestId!==visualPreflight.visualRequestId||
    envelope.diagnostic?.operationId!==requestId||(envelope.diagnostic.claimBy??envelope.diagnostic.expiresAt)!==visualPreflight.expiresAt||
    envelope.conversation?.role!==role)throw Error('原信封的零图片检查归属不符');
  return receipt;
 }
 if(role==='planning'&&receipt.acknowledgement){
  const address=new URL(base+'/acknowledge',claimUrl.origin);
  if(receipt.acknowledgement.url!==address.href||receipt.sessionId!==status.sessionId||!validId(receipt.sessionId))throw Error('原信封接收确认范围不符');
  const {path,sha256}=receipt.handoff??{},envelope=await readEnvelope(path,sha256,'原信封');
  const c=envelope.conversation;
  if(envelope.requestId!==requestId||envelope.targetThreadId!==threadId||envelope.context?.projectId!==projectId||
    envelope.context.kind!=='visual-draft'||envelope.context.input?.detailTarget||envelope.executionContract?.protocol!=='planning-execution-v1'||
    c?.workspaceId!==projectId||c.targetThreadId!==threadId||c.role!==role)throw Error('原信封身份不符');
  const {receivedAt,expiresAt}=await request(address,'接收确认',{...selectors,sessionId:receipt.sessionId,sha256},false);
  if(!Number.isFinite(Date.parse(receivedAt))||!(Date.parse(expiresAt)>Date.parse(receivedAt)))throw Error('本机接收确认回执无效');
  const {executionInstructions,...rest}=receipt;
  return {...rest,...(receipt.visualDelegation?{}:{executionInstructions}),handoffConfirmation:{receivedAt,expiresAt}};
 }
 return receipt;
}

try{process.stdout.write(JSON.stringify(await run(process.argv.slice(2))));}
catch(error){process.stderr.write(/^(本机|唤醒通知|原信封)/.test(error.message)?error.message:'无法核对本机唤醒领取结果');process.exitCode=1;}
