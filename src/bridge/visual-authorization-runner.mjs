import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {readEnvelope} from './frozen-envelope.js';

const id=value=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value);
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const report=(status,step,error)=>({status,step,dispatchGranted:false,...(error?{error}:{})});

async function run([path,digest,requestId,targetThreadId,metadataHex]){
 const envelope=await readEnvelope(path,digest,'原生图信封');
 const {callback,context,executionContract}=envelope;
 if(!id(requestId)||!id(targetThreadId)||envelope.requestId!==requestId||envelope.targetThreadId!==targetThreadId||
    context?.kind!=='visual-draft'||!id(context.attemptId)||!sha(context.requestDigest)||!sha(context.inputDigest)||
    typeof context.parameters?.prompt!=='string'||!sha(callback?.token))throw Error('原生图信封身份不符');
 const url=new URL(callback.url);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password||url.search||url.hash||
    url.pathname!=='/api/visual-codex/callback/'+requestId)throw Error('原生图信封回写地址不符');
 const scheduled=executionContract?.protocol==='planning-execution-v1';
 if(executionContract&&!scheduled)throw Error('原生图信封执行协议不符');
 let executor;
 if(scheduled){
  if(!/^(?:[a-f0-9]{2}){1,6600}$/.test(metadataHex??''))throw Error('缺少实际临时执行者资料');
  const {executorId,capacity,evidence}=JSON.parse(Buffer.from(metadataHex,'hex').toString('utf8'));
  if(typeof executorId!=='string'||!/^[-\w/]{1,180}$/.test(executorId)||!Number.isInteger(capacity)||capacity<1||capacity>executionContract.maxConcurrency||
     typeof evidence!=='string'||!evidence.trim()||evidence.length>2000)throw Error('临时执行者、真实容量或委派依据无效');
  executor={executorId,coordinatorThreadId:targetThreadId,capacity,evidence};
 }
 const options=(timeout=6000)=>({signal:AbortSignal.timeout(timeout),redirect:'error'});
 let connected=false;
 try{
  const response=await fetch(new URL('/',url),options());
  connected=response.ok;
  await response.body?.cancel();
 }catch{}
 if(!connected)return report('unavailable','connection','本机回写连接未确认，尚未发送领取请求。');

 async function callbackReceipt(operation,fields,timeout){
  let response,body;
  try{
   response=await fetch(url,{...options(timeout),method:'POST',headers:{Authorization:'Bearer '+callback.token,'Content-Type':'application/json'},
    body:JSON.stringify({requestId,targetThreadId,status:'running',result:{operation,...fields}})});
   body=await response.json();
  }catch{return {stop:report('unknown',operation,'未收到可核对的直接回执，请核对同一原请求。')};}
  if(response.status!==200){
   const raw=body?.error,detail=typeof raw==='string'?raw:raw?.message;
   const error=typeof detail==='string'&&detail.trim()?detail.replaceAll(callback.token,'[已隐藏凭据]').slice(0,500):'本机回写返回 HTTP '+response.status;
   return {stop:report(response.status>=500?'unknown':'rejected',operation,error)};
  }
  if(body?.requestId!==requestId||body.targetThreadId!==targetThreadId||body.context?.attemptId!==context.attemptId||
     body.context.requestDigest!==context.requestDigest)return {stop:report('unknown',operation,'回执与原请求或生图尝试不符。')};
  return {body};
 }
 if(executor){
  const queueDeadline=Date.now()+10000;
  const claim=()=>callbackReceipt('execution-claim',executor,Math.min(6000,Math.max(1,queueDeadline-Date.now())));
  const queued=receipt=>receipt.body?.status==='queued'&&receipt.body.application?.status==='execution-queued'&&
   receipt.body.application.executionGranted===false;
  let reserved=await claim();
  // 仅明确的未授予名额回执可接着等待。为开始和图片许可回执预留固定脚本的执行时间。
  for(const wait of [250,1000,2000]){
   if(!queued(reserved)||Date.now()+wait>=queueDeadline)break;
   await delay(wait);
   if(Date.now()>=queueDeadline)break;
   reserved=await claim();
  }
  if(reserved.stop)return reserved.stop;
  const {status,execution,application}=reserved.body;
  if(queued(reserved))
   return report('queued','execution-claim','暂时没有执行位置，原请求仍在排队。');
  if(status!=='queued'||application?.status!=='execution-reserved'||application.executionGranted!==true||execution?.executorId!==executor.executorId)
   return report('not-granted','execution-claim','此次回执未授予执行名额，请核对原请求。');
  const {capacity,...actualExecutor}=executor;
  const started=await callbackReceipt('execution-start',actualExecutor);
  if(started.stop)return started.stop;
  if(started.body.status!=='running'||started.body.application?.status!=='execution-started'||started.body.execution?.executorId!==executor.executorId)
   return report('not-granted','execution-start','本次实际开始尚未确认，请核对原请求。');
 }
 const {attemptId,inputDigest,parameters}=context;
 const dispatched=await callbackReceipt('claim-dispatch',{attemptId,inputDigest,parameters});
 if(dispatched.stop)return dispatched.stop;
 const {status,application}=dispatched.body;
 if(application?.status==='dispatch-authorized'&&application.dispatchGranted===true){
  if(status==='running'&&application.attemptId===attemptId&&isDeepStrictEqual(application.parameters,parameters))
   return {status:'dispatch-authorized',dispatchGranted:true,requestId,attemptId};
  return report('unknown','claim-dispatch','直接授权与本次冻结参数不符，请核对原请求。');
 }
 return report('not-granted','claim-dispatch','此次回执未授予图片许可，请核对同一原请求。');
}

try{process.stdout.write(JSON.stringify(await run(process.argv.slice(2))));}
catch{process.stdout.write(JSON.stringify(report('unknown','authorization','原生图信封或授权结果无法核对。')));}
