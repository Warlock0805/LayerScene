import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {validId} from './canvas-sources.js';

const digest=value=>createHash('sha256').update(value).digest('hex');
const terminal=new Set(['completed','failed','rejected']);
const now=()=>new Date().toISOString();

function sampleGrant(batch,id){
 const exploration=batch.sampleStyle?.explorations.at(-1);
 if(exploration?.id!==id||!exploration.approval)return null;
 const {source,reference,limit,stop}=exploration.approval;
 if(exploration.calls.length||batch.sampleStyle.references.some(value=>value.explorationId===id))return null;
 return {source,reference,limit,stop};
}

function sampleResult(batch,id){
 const exploration=batch.sampleStyle?.explorations.find(value=>value.id===id);
 return exploration?.candidates.length>0;
}

export function createBatchWorkbenchExecution(service,workbench){
 const fail=(message,status=409)=>service.editError(message,status);
 const items=batch=>batch.chatExecution??[];
 const summarize=batch=>({batchId:batch.id,requests:items(batch).map(({authorizationHash,...entry})=>entry)});

 function fields(input,allowed){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!allowed.includes(key)))
   throw fail('请核对原批次的确认请求。',400);
 }

 async function claim(id,input){
  fields(input,['kind','approvalId']);
  const {kind,approvalId}=input;
  if(kind!=='sample'||!validId(approvalId))throw fail('请核对已确认的工作阶段及授权版本。',400);
  let dispatch;
  const updated=await workbench.updateWorkflow(id,batch=>{
   if(items(batch).some(entry=>entry.kind===kind&&entry.approvalId===approvalId))return false;
   if(items(batch).some(entry=>!terminal.has(entry.status)))throw fail('批次已有在途任务，请先核对原请求。');
   const scope=sampleGrant(batch,approvalId);
   if(!scope)throw fail('样图授权或任务状态已变化，请核对实际版本。');
   const requestId=randomUUID(),authorization=randomBytes(32).toString('hex');
   const args={batchId:id,requestId,authorization};
   const prompt=[
    '叠境工作台已确认当前批次的样图探索。',
    `批次 ${id}，授权 ${approvalId}，请求 ${requestId}。`,
    `先调用 layerscene_return_batch_execution，参数 ${JSON.stringify({...args,stage:'started'})}。`,
    '开始回执通过后，读取该批次的 layerscene_batch_style 及同一授权，沿 change-ui-style 完成这一次已确认范围。',
    '按原调用路径登记并回接结果。出现失败或结果不明时，保留原请求，按原记录核对。',
    `实际有可审候选后调用 layerscene_return_batch_execution，参数 ${JSON.stringify({...args,stage:'completed'})}。`,
    '实际发生确定失败时，在同一回执工具登记 failed 和具体原因。'
   ].join('\n');
   (batch.chatExecution??=[]).push({requestId,kind,approvalId,authorizationHash:digest(authorization),scope,status:'sending',requestedAt:now()});
   dispatch={...args,prompt};
   return true;
  });
  return {...summarize(updated),...(dispatch?{dispatch}:{})};
 }

 async function recordResponse(id,input,source){
  fields(input,['requestId','authorization','stage','reason']);
  const {requestId,authorization,stage,reason}=input;
  const states=source==='host'?['accepted','rejected','unknown']:['started','completed','failed'];
  if(!validId(requestId)||typeof authorization!=='string'||!/^[a-f0-9]{64}$/.test(authorization)||!states.includes(stage)||
   (stage==='failed'?typeof reason!=='string'||!reason.trim()||reason.length>2000:reason!==undefined))
   throw fail('请沿原请求提交有效的状态回执。',400);
  const updated=await workbench.updateWorkflow(id,batch=>{
   const entry=items(batch).find(value=>value.requestId===requestId);
   if(!entry||entry.authorizationHash!==digest(authorization))throw fail('回执与原批次请求不一致。',404);
   if(source==='host'){
    if(entry.sendState===stage||entry.sendState&&!(entry.sendState==='unknown'&&stage==='accepted'))return false;
    entry.sendState=stage;
    if(entry.status==='sending'||entry.status==='unknown')entry.status=stage;
    return true;
   }
   if(stage==='started'){
    if(entry.startedAt)return false;
    if(entry.sendState==='rejected'||!sampleGrant(batch,entry.approvalId))throw fail('原授权无法用于当前任务，请核对原请求。');
    Object.assign(entry,{status:'running',startedAt:now()});
    return true;
   }
   if(entry.status===stage)return false;
   if(!entry.startedAt||terminal.has(entry.status))throw fail('任务须沿同一原请求登记开始并回接。');
   if(stage==='completed'&&!sampleResult(batch,entry.approvalId))throw fail('原样图记录尚无可核对的候选。');
   Object.assign(entry,{status:stage,finishedAt:now(),...(reason?{reason:reason.trim()}:{})});
   return true;
  });
  return summarize(updated);
 }

 return {
  read:async id=>summarize(await workbench.read(id)),
  claim,
  host:(id,input)=>recordResponse(id,input,'host'),
  receipt:(id,input)=>recordResponse(id,input,'chat')
 };
}
