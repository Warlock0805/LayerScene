import {fileURLToPath} from 'node:url';
import {nodeCommand} from './diagnostic-loader.js';
import {nativeImagePath,nativeRawTemplateLimit,visualReturnProtocol} from '../editor/visual-return.js';
import {base64Bytes,sha256Bytes,utf8Bytes} from './visual-return-digest.js';

const runner=fileURLToPath(new URL('./visual-return-runner.mjs',import.meta.url));
const authorizationRunner=fileURLToPath(new URL('./visual-authorization-runner.mjs',import.meta.url));

async function capture({key,prepare,authorization,rawResultPath,templateLimit},executor){
 if(load(key))throw new Error('本次调用已开始或原回执待核对。');
 const ready=await tools.exec_command(prepare);
 if(ready.exit_code!==0)throw new Error('本次生图冻结参数无法读取');
 const {parameters}=JSON.parse(ready.output.trim());
 if(typeof parameters?.prompt!=='string')throw new Error('本次生图冻结参数无效');
 if(load(key))throw new Error('本次调用已开始或原回执待核对。');
 let authorizationOptions;
 if(authorization){
  if(typeof tools.image_gen__imagegen!=='function')throw new Error('当前执行者缺少内置生图工具。');
  const {options,requestId,attemptId,scheduled}=authorization;
  if(scheduled&&(typeof executor?.executorId!=='string'||!/^[-\w/]{1,180}$/.test(executor.executorId)||
     typeof executor.evidence!=='string'||!executor.evidence.trim()||!Number.isInteger(executor.capacity)||executor.capacity<1||executor.capacity>2))
   throw new Error('请传入已核对的实际临时执行者资料。');
  const fields=scheduled?{executorId:executor.executorId,capacity:executor.capacity,evidence:executor.evidence}:{};
  if(fields.executorId?.length>180||fields.evidence?.length>2000)throw new Error('临时执行者资料过长。');
  const metadata=Array.from(utf8Bytes(JSON.stringify(fields)),byte=>byte.toString(16).padStart(2,'0')).join('');
  authorizationOptions={...options,cmd:options.cmd+" '"+metadata+"'"};
  store(key,{authorization:'pending'});
  let receipt;
  try{
   const result=await tools.exec_command(authorizationOptions);
   if(result.exit_code===0)receipt=JSON.parse(result.output.trim());
  }catch{}
  if(receipt?.status!=='dispatch-authorized'||receipt.dispatchGranted!==true||receipt.requestId!==requestId||receipt.attemptId!==attemptId){
   if(receipt?.dispatchGranted===false&&['queued','unavailable'].includes(receipt.status))store(key,null);
   text(receipt?.dispatchGranted===false?receipt:{status:'unknown',dispatchGranted:false,error:'生图授权回执未确认，请核对同一原请求。'});
   return;
  }
 }
 store(key,{started:true});
 async function reportUnconfirmed(){
  if(!authorizationOptions)return false;
  try{
   const report=await tools.exec_command({...authorizationOptions,cmd:authorizationOptions.cmd+" 'image-return-unknown'",
    justification:'允许把同一次生图结果未确认的状态回写给本机叠境吗？该操作不会再次调用生图。'});
   return report.exit_code===0&&JSON.parse(report.output.trim())?.status==='image-return-unconfirmed';
  }catch{return false;}
 }
 let result;
 try{result=await tools.image_gen__imagegen(parameters);}catch{
  if(!authorizationOptions)throw new Error('生图工具未返回可确认的结果。');
  text({status:'unknown',acknowledged:await reportUnconfirmed(),message:'生图工具未返回可确认的结果。请核对同一次原请求。'});return;
 }
 try{
  const imagePath=nativeImagePath(result?.output_hint),prefix='data:image/png;base64,';
  if(!imagePath||typeof result?.image_url!=='string'||!result.image_url.startsWith(prefix))
   throw new Error('当前工具返回缺少明确的本机 PNG 路径或原始 PNG 数据');
  const template=JSON.stringify({...result,image_url:null});
  if(utf8Bytes(template).length>templateLimit)throw new Error('工具返回的非图像字段超出接收范围');
  const png=base64Bytes(result.image_url.slice(prefix.length));
  const receipt={rawResultPath,rawResultSha256:sha256Bytes(utf8Bytes(JSON.stringify(result))),pngPath:imagePath,
   png:{pointer:'/image_url',encoding:'data-url',sha256:sha256Bytes(png)},generatedReturn:{template}};
  store(key,{started:true,receipt});text(receipt);
 }catch(error){
  store(key,{started:true,result});
  text({status:'save-pending',resultKey:key,acknowledged:await reportUnconfirmed(),message:error.message});
 }
 if(typeof result?.image_url==='string'&&result.image_url.startsWith('data:image/'))generatedImage(result);
}

export function visualReturnCaptureCode(context,handoff,executionContract){
 const {directory,parametersSha256,rawResultPath,returnProtocol}=context.storage??{};
 if(returnProtocol!==visualReturnProtocol||!directory||!parametersSha256||!rawResultPath||!context.attemptId)return null;
 const prepare={cmd:nodeCommand(runner,['parameters',directory,parametersSha256]),max_output_tokens:50000};
 const authorization=handoff?{requestId:handoff.requestId,attemptId:context.attemptId,scheduled:executionContract?.protocol==='planning-execution-v1',
  options:{cmd:nodeCommand(authorizationRunner,[handoff.path,handoff.sha256,handoff.requestId,handoff.targetThreadId]),
   sandbox_permissions:'require_escalated',justification:'允许固定脚本核对同一原生图请求并领取已批准的一次图片许可吗？',yield_time_ms:30000,max_output_tokens:1500}}:null;
 const options={key:'layerscene-visual-return-'+context.attemptId,prepare,authorization,rawResultPath,templateLimit:nativeRawTemplateLimit};
 return '// @exec: {"yield_time_ms": 120000}\n'+[nativeImagePath,base64Bytes,sha256Bytes,utf8Bytes,capture].map(fn=>fn.toString()).join('\n')+
  '\nawait capture('+JSON.stringify(options)+',typeof visualExecutionInput==="undefined"?undefined:visualExecutionInput);';
}
