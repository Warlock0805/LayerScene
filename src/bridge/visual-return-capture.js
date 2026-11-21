import {fileURLToPath} from 'node:url';
import {nodeCommand} from './diagnostic-loader.js';
import {visualReturnLimit} from '../editor/visual-return.js';

const runner=fileURLToPath(new URL('./visual-return-runner.mjs',import.meta.url));

// 在同一个工具运行环境内获得、传递和展示返回，模型只接收短回执。
async function capture({key,prepare,save,windows,maxBytes}){
 if(load(key))throw new Error('本次调用已开始。沿原返回核对或补存。');
 if(!['image_gen__imagegen','apply_patch','exec_command'].every(name=>ALL_TOOLS.some(tool=>tool.name===name)))
  throw new Error('本次宿主缺少生图返回的直接保存工具');
 const ready=await tools.exec_command(prepare);
 if(ready.exit_code!==0)throw new Error('本次视觉稿保存目录准备失败');
 const {stagingPath,parameters}=JSON.parse(ready.output.trim());
 if(typeof stagingPath!=='string'||/[\r\n]/.test(stagingPath)||!parameters)throw new Error('缺少本次专用临时文件路径或冻结参数');
 store(key,{started:true,stagingPath});
 const result=await tools.image_gen__imagegen(parameters);
 let staged=false;
 try{
  const json=JSON.stringify(result);
  if(!json||json.length>=maxBytes)throw new Error('完整返回超出保存上限');
  const patchPath=stagingPath.replaceAll('\\','/');
  const written=await tools.apply_patch(`*** Begin Patch\n*** Add File: ${patchPath}\n+${json}\n*** End Patch`);
  if(written?.isError)throw new Error('原始返回临时文件保存失败');
  staged=true;
  const argument=windows?"'"+stagingPath.replaceAll("'","''")+"'":"'"+stagingPath.replaceAll("'","'\"'\"'")+"'";
  const saved=await tools.exec_command({...save,cmd:save.cmd+' '+argument});
  if(saved.exit_code!==0){
   store(key,{started:true,stagingPath});
   text({status:'save-pending',stagingPath,saveCommand:save.cmd+' '+argument,message:saved.output.trim().slice(0,1000)});
  }else{
   const receipt=JSON.parse(saved.output.trim());
   store(key,{saved:true});
   text(receipt);
  }
 }catch{
  store(key,staged?{started:true,stagingPath}:{started:true,stagingPath,result});
  text({status:'save-pending',stagingPath,staged,resultKey:staged?undefined:key,message:'同次生图已返回，待补存原结果。'});
 }
 generatedImage(result);
}

export function visualReturnCaptureCode(context){
 const {directory,parametersSha256}=context.storage??{};
 if(!directory||!parametersSha256||!context.attemptId)return null;
 const prepare={cmd:nodeCommand(runner,['prepare',directory,parametersSha256]),max_output_tokens:50000};
 const save={cmd:nodeCommand(runner,['save',directory]),sandbox_permissions:'require_escalated',
  justification:'允许固定脚本原样保存这张已经生成的 PNG 和工具完整返回到本次视觉稿目录吗？',yield_time_ms:10000,max_output_tokens:1500};
 return '// @exec: {"yield_time_ms": 120000}\nawait ('+capture.toString()+')('+JSON.stringify({key:'layerscene-visual-return-'+context.attemptId,prepare,save,windows:process.platform==='win32',maxBytes:visualReturnLimit})+');';
}
