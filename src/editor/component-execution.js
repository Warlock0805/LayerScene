import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {createComponentRequestStore} from './component-request-store.js';

const fail=message=>{throw new ProjectError(message,409);};
const nonempty=value=>typeof value==='string'&&value.trim()&&value.length<=2000;

// 职责聊天协调、临时执行者处理单件；图片容量与许可仍由原组件账本管理。
export function componentExecutionHooks(service,original){
 const store=createComponentRequestStore(service),claimedExecutors=new Set();let transaction=Promise.resolve();
 async function execution(record,event){
  const r=event.result,e=record.execution??={state:'queued'};
  if(!['execution-claim','execution-start','execution-wait'].includes(r?.operation)){
   if(!e.startedAt)fail('请先由组件制作聊天派发无历史执行者并登记实际开始');
   return original.progressRequest?.(record,event);
  }
  if(r.taskId!==record.context.id||r.coordinatorThreadId!==record.targetThreadId)fail('组件执行回执须属于原任务及原组件制作聊天');
  if(r.operation==='execution-wait'){
   if(e.reservedAt||!nonempty(r.evidence))fail('请保留原执行者，并记录真实的委派受限原因');
   Object.assign(e,{state:'queued',queueReason:r.evidence});
   return {requestStatus:'queued',status:'execution-queued',executionGranted:false,message:r.evidence};
  }
  if(typeof r.executorId!=='string'||!/^[-\w/]{1,180}$/.test(r.executorId)||r.executorId===record.targetThreadId)fail('请登记实际临时执行者标识');
  if(r.operation==='execution-start'){
   if(e.executorId!==r.executorId||!e.reservedAt||!nonempty(r.evidence))fail('实际开始须属于原已领取任务的执行者并记录依据');
   if(!e.startedAt)Object.assign(e,{state:'running',startedAt:new Date().toISOString(),startEvidence:r.evidence});
   return {requestStatus:'running',status:'execution-started',executionGranted:false,message:'组件执行者已开始处理本件冻结输入'};
  }
  const d=r.delegation;
  if(r.forkTurns!=='none'||d?.tool!=='collaboration.spawn_agent'||!d.toolResult||typeof d.toolResult!=='object'||Array.isArray(d.toolResult)||!Object.keys(d.toolResult).length||JSON.stringify(d.toolResult).length>12000||!nonempty(d.evidence))fail('组件制作须保留 forkTurns:none 的实际委派返回及依据');
  if(e.reservedAt){
   if(e.executorId!==r.executorId||!isDeepStrictEqual(e.delegation,d))fail('原任务已有执行者，先核对原委派；不能替换执行者重做');
   return {requestStatus:e.startedAt?'running':'queued',status:'already-claimed',executionGranted:false,message:'原执行者已领取；重复回执不授予再次执行'};
  }
  if(claimedExecutors.has(r.executorId)||(await store.tasks()).some(t=>t.request?.execution?.executorId===r.executorId))fail('该执行者已用于其他组件，请派发新的无历史执行者');
  claimedExecutors.add(r.executorId);
  Object.assign(e,{state:'reserved',executorId:r.executorId,coordinatorThreadId:r.coordinatorThreadId,requestId:record.requestId,taskId:record.context.id,forkTurns:'none',delegation:structuredClone(d),evidenceKind:'reported-tool-result',reservedAt:new Date().toISOString()});delete e.queueReason;
  return {requestStatus:'queued',status:'execution-reserved',executionGranted:true,message:'本件执行权已领取；图片调用仍须原账本直接授予许可'};
 }
 return {...original,
  async prepareRequest(input){const prepared=await original.prepareRequest(input);return {...prepared,executionContract:{protocol:'component-execution-v1',owner:'component-production-conversation',forkTurns:'none'},execution:{state:'queued',queueReason:'等待组件制作聊天派发无历史执行者'}};},
  async progressRequest(record,event){
   if(!record.executionContract)return original.progressRequest?.(record,event);
   const operation=transaction.catch(()=>{}).then(()=>execution(record,event));transaction=operation;return operation;
  },
  async completeRequest(record,event){if(record.executionContract&&!record.execution?.startedAt)fail('尚无组件执行者实际开始证据，不能登记完成');return original.completeRequest?.(record,event);}
 };
}
