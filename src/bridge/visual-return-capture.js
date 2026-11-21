import {fileURLToPath} from 'node:url';
import {nodeCommand} from './diagnostic-loader.js';
import {nativeImagePath,nativeRawTemplateLimit,visualReturnProtocol} from '../editor/visual-return.js';
import {base64Bytes,sha256Bytes,utf8Bytes} from './visual-return-digest.js';

const runner=fileURLToPath(new URL('./visual-return-runner.mjs',import.meta.url));

async function capture({key,prepare,rawResultPath,templateLimit}){
 if(load(key))throw new Error('本次调用已开始。沿原返回核对。');
 const ready=await tools.exec_command(prepare);
 if(ready.exit_code!==0)throw new Error('本次生图冻结参数无法读取');
 const {parameters}=JSON.parse(ready.output.trim());
 if(typeof parameters?.prompt!=='string')throw new Error('本次生图冻结参数无效');
 store(key,{started:true});
 const result=await tools.image_gen__imagegen(parameters);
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
  text({status:'save-pending',resultKey:key,message:error.message});
 }
 generatedImage(result);
}

export function visualReturnCaptureCode(context){
 const {directory,parametersSha256,rawResultPath,returnProtocol}=context.storage??{};
 if(returnProtocol!==visualReturnProtocol||!directory||!parametersSha256||!rawResultPath||!context.attemptId)return null;
 const prepare={cmd:nodeCommand(runner,['parameters',directory,parametersSha256]),max_output_tokens:50000};
 const options={key:'layerscene-visual-return-'+context.attemptId,prepare,rawResultPath,templateLimit:nativeRawTemplateLimit};
 return '// @exec: {"yield_time_ms": 120000}\n'+[nativeImagePath,base64Bytes,sha256Bytes,utf8Bytes,capture].map(fn=>fn.toString()).join('\n')+'\nawait capture('+JSON.stringify(options)+');';
}
