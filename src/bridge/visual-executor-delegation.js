import {fileURLToPath} from 'node:url';
import {nodeCommand} from './diagnostic-loader.js';
import {utf8Bytes} from './visual-return-digest.js';

const runner=fileURLToPath(new URL('./visual-authorization-runner.mjs',import.meta.url));

async function confirmVisualExit(executorId,marker,failureCommand){
 if(typeof executorId!=='string'||!/^[-\w/]{1,180}$/.test(executorId))return;
 // 原生 v2 返回协作路径。由叠境按原父线程和业务标识核对该子线程。
 let exited=executorId.startsWith('/');
 if(!exited&&typeof tools.mcp__codex_app__read_thread==='function')try{
  const result=await tools.mcp__codex_app__read_thread({threadId:executorId,turnLimit:1,includeOutputs:false});
  const history=result?.structuredContent??JSON.parse(result?.content?.[0]?.text??'null');
  const turn=history?.thread?.id===executorId&&history.turns?.[0],items=turn?.items??[];
  exited=['completed','failed','interrupted'].includes(turn?.status)&&items.some(item=>item.type==='userMessage'&&
   item.content?.some(block=>block.type==='text'&&block.text?.startsWith(marker+'\n')))&&
   items.every(item=>['userMessage','reasoning','agentMessage'].includes(item.type));
 }catch{}
 if(!exited)return;
 const hex=Array.from(utf8Bytes(JSON.stringify({executorId})),byte=>byte.toString(16).padStart(2,'0')).join('');
 try{
  const result=await tools.exec_command({...failureCommand,cmd:failureCommand.cmd+" '"+hex+"' 'handoff-failure'"});
  if(result.exit_code===0)return JSON.parse(result.output.trim());
 }catch{}
 return {status:'handoff-exit-unconfirmed',executorId,message:'执行者已结束，原请求回写待核对。'};
}

async function delegateVisual({key,bootstrap,marker,workerMessage,capacity,failureCommand,verifyExitCode,queueUnavailableCode}){
 if(typeof tools.multi_agent_v1__spawn_agent!=='function'||typeof tools.multi_agent_v1__send_input!=='function'){
  text({status:'native-tools-required',bootstrap,marker,workerMessage,capacity,verifyExitCode,queueUnavailableCode});return;
 }
 if(load(key)){text({status:'handoff-already-attempted'});return;}
 store(key,{status:'creating'});
 let executorId;
 try{
  const created=await tools.multi_agent_v1__spawn_agent({agent_type:'default',fork_context:false,message:bootstrap});
  executorId=created?.agent_id;
  if(typeof executorId!=='string'||!/^[-\w/]{1,180}$/.test(executorId))throw new Error();
  store(key,{status:'sending',executorId});
  const startup=`实际执行者 executorId=${executorId}，本聊天允许的执行容量上限=${capacity}，实际可用名额以服务回执为准。`;
  const sent=await tools.multi_agent_v1__send_input({target:executorId,interrupt:false,message:[marker,startup,workerMessage].join('\n')});
  if(typeof sent?.submission_id!=='string'||!sent.submission_id)throw new Error();
  store(key,{status:'submitted',executorId,submissionId:sent.submission_id});
 }catch{
  text({status:'handoff-outcome-unconfirmed',executorId,message:'暂时无法确认本次委派回执，请核对同一原请求。'});return;
 }
 // 只短暂确认启动。子代理创建回合的结束状态不代表业务消息已处理。
 if(typeof tools.multi_agent_v1__wait_agent==='function'){
  try{
   const waited=await tools.multi_agent_v1__wait_agent({targets:[executorId],timeout_ms:10000});
   const outcome=waited?.status?.[executorId];
   if(outcome&&typeof outcome==='object'){
    const report=await confirmVisualExit(executorId,marker,failureCommand);
    if(report){text(report);return;}
   }
  }catch{}
 }
 text({status:'handoff-sent',executorId,message:'原生图任务已交给独立执行者，实际开始和图片许可由叠境核对。'});
}

export function visualExecutorDelegation(handoff,context,executionContract,taskFile){
 const bootstrap='这是叠境临时生图执行者的准备回合。请只回复「临时执行者就绪」并结束本回合。真实任务由下一条独立消息交付。';
 const marker=`LAYERSCENE_VISUAL_EXECUTOR ${handoff.requestId} ${context.attemptId}`;
 const capacity=executionContract.maxConcurrency;
 const workerMessage='你是本回合的临时生图执行者。这条消息交付唯一的实际生图任务。完整执行说明在以下 UTF-8 文件中。先核对原字节 SHA-256 与 sha256 一致，再读取其中的完整任务、原信封指针及固定代码并执行。文件缺失或摘要不符时报告具体原因并停止。\n'+JSON.stringify(taskFile);
 const failureCommand={cmd:nodeCommand(runner,[handoff.path,handoff.sha256,handoff.requestId,handoff.targetThreadId]),
  sandbox_permissions:'require_escalated',justification:'允许向叠境回写原生图执行者提前退出的状态吗？此脚本不会领取执行或图片许可。',yield_time_ms:15000,max_output_tokens:1200};
 const exitVerifier=[utf8Bytes,confirmVisualExit].map(fn=>fn.toString()).join('\n');
 const verifyExitCode=exitVerifier+'\ntext(await confirmVisualExit("ACTUAL_EXECUTOR_ID",'+JSON.stringify(marker)+','+JSON.stringify(failureCommand)+')??{status:"exit-not-confirmed"});';
 const queueCommand={...failureCommand,cmd:failureCommand.cmd+" '00' 'capacity-wait'",justification:'允许叠境记录原生图任务等待可用临时执行工具吗？此脚本只回写排队原因。'};
 const queueUnavailableCode='const result=await tools.exec_command('+JSON.stringify(queueCommand)+');\n'+
  'text(result.exit_code===0?JSON.parse(result.output.trim()):{status:"capacity-wait-unconfirmed"});';
 const options={key:'layerscene-visual-delegation-'+handoff.requestId,bootstrap,marker,workerMessage,capacity,failureCommand,verifyExitCode,queueUnavailableCode};
 const code='// @exec: {"yield_time_ms": 1000}\n'+exitVerifier+'\n'+delegateVisual.toString()+
  '\nawait delegateVisual('+JSON.stringify(options)+');';
 const native={spawn:{task_name:'Visual '+handoff.requestId.slice(0,8),fork_turns:'none',message:bootstrap},followup:{task_name:'ACTUAL_EXECUTOR_ID',message:[marker,
  `实际执行者 executorId=ACTUAL_EXECUTOR_ID，本聊天允许的执行容量上限=${capacity}，实际可用名额以服务回执为准。`,workerMessage].join('\n')},
  taskFile,verifyExitCode,queueUnavailableCode};
 return {protocol:'visual-executor-handoff-v1',native,code};
}
