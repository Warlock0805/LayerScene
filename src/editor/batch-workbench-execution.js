import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {boundRestyleWorkflow} from './batch-restyle-skill.js';
import {validId} from './canvas-sources.js';

const digest=value=>createHash('sha256').update(value).digest('hex');
const terminal=new Set(['completed','failed','rejected']);
const now=()=>new Date().toISOString();

function sampleGrant(batch,id){
 const exploration=batch.sampleStyle?.explorations.at(-1);
 if(exploration?.id!==id||!exploration.approval)return null;
 const {source,reference,limit,stop,workflow}=exploration.approval;
 if(exploration.calls.length||batch.sampleStyle.references.some(value=>value.explorationId===id))return null;
 return {source,reference,limit,stop,workflow};
}

function sampleResult(batch,id){
 const exploration=batch.sampleStyle?.explorations.find(value=>value.id===id);
 return exploration?.candidates.length>0;
}

export const batchWorkInFlight=batch=>(batch.chatExecution??[]).find(entry=>!terminal.has(entry.status));

export function createBatchWorkbenchExecution(service,workbench,{restyle,componentAssets}){
 const fail=(message,status=409)=>service.editError(message,status);
 const items=batch=>batch.chatExecution??[];
 const summarize=batch=>({batchId:batch.id,requests:items(batch).map(({authorizationHash,...entry})=>entry)});
 const inFlight=batchWorkInFlight;
 const stages={
  sample:{
   async grant(batch,id){
    const scope=sampleGrant(batch,id);
    if(scope)await boundRestyleWorkflow(service,scope.workflow);
    return scope;
   },result:sampleResult,title:'样图探索',
   use:'读取该批次的 layerscene_batch_style 及同一授权，仅按返回的 workflowSource 和已核对的随附文件完成这一次已确认范围，禁止读取个人 Skill。'
  },
  visuals:{
   grant:restyle.executionGrant,result:restyle.executionEvidence,title:'按依赖换风格',
   use:'调用 layerscene_batch_visuals 的 read，核对当前 reference.id 与本次授权。仅用返回的内置规则及脚本建立或读取唯一原清单，先绑定再领取调用。按原准备顺序处理范围内的独立页，依赖页等待实际底图通过。'
  },
  'component-production':{
   grant:componentAssets.executionGrant,result:componentAssets.executionEvidence,title:'组件 PNG 制作',
   use:'用原批次、listEntryId 和 approvalId 调用 layerscene_batch_component_assets 的 handoff，先核对可复用的合格原件。已齐备时直接回接。仅在用户明确允许委派后，每图交给一名全新上下文的图片级子代理串行处理全部授权成员，含每次 alpha 独立委派。主对话从 handoff 或 progress 核对 workflowSource，子代理只用 take 返回的内置规则。禁止读取个人 Skill。主对话只读 progress。'
  }
 };

 function fields(input,allowed){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!allowed.includes(key)))
   throw fail('请核对原批次的确认请求。',400);
 }

 async function claim(id,input){
  fields(input,['kind','approvalId','listEntryId','afterAdoptionId']);
  const {kind,approvalId,listEntryId,afterAdoptionId}=input;
  if(!Object.hasOwn(stages,kind)||!validId(approvalId)||(kind==='component-production'?!validId(listEntryId):listEntryId!==undefined)||
   afterAdoptionId!==undefined&&(kind!=='visuals'||!validId(afterAdoptionId)))
   throw fail('请核对已确认的工作阶段及授权版本。',400);
  let dispatch;
  const updated=await workbench.updateWorkflow(id,async batch=>{
   dispatch=await claimInBatch(batch,input);
   return !!dispatch;
  });
  return {...summarize(updated),...(dispatch?{dispatch}:{})};
 }

 async function claimInBatch(batch,{kind,approvalId,listEntryId,afterAdoptionId},projectTarget){
  const existing=items(batch).filter(entry=>entry.kind===kind&&entry.approvalId===approvalId&&entry.listEntryId===listEntryId&&
   entry.afterAdoptionId===afterAdoptionId);
  if(existing.length&&kind!=='visuals')return;
  const stage=stages[kind],id=batch.id;
  const scope=await stage.grant(batch,approvalId,listEntryId??afterAdoptionId);
  if(existing.some(entry=>entry.scope.selectionId===scope?.selectionId))return;
  if(inFlight(batch))throw fail('批次已有在途任务，请先核对原请求。');
  if(!scope)throw fail('阶段授权或任务状态已变化，请核对实际版本。');
  const requestId=randomUUID(),authorization=randomBytes(32).toString('hex');
  const args={batchId:id,requestId,authorization};
  const reuse=kind==='component-production'&&scope.intent==='reuse';
  const stageTitle=reuse?'已审核组件 PNG 复用':stage.title;
  const use=reuse?`本次调用额度为 0。调用 layerscene_batch_component_assets，参数 ${JSON.stringify({
   action:'claim',batchId:id,listEntryId,approvalId,...(projectTarget?{requestId,authorization}:{})})}。工具会复用并保存已冻结的原审核 PNG。只执行这一项复用和回执；不调用生图或制作工具。`:stage.use;
  const prompt=[
   `${projectTarget?'叠境工程画布':'叠境工作台'}已确认当前批次的${stageTitle}。`,
   `批次 ${id}，授权 ${approvalId}${listEntryId?`，listEntryId ${listEntryId}`:''}，请求 ${requestId}。`,
   ...(projectTarget?[`原工程 ${projectTarget.projectId}，界面 ${projectTarget.pageId}，图版 ${projectTarget.sourceVersionId}，清单 SHA-256 ${projectTarget.listSha256}。`]:[]),
   ...(afterAdoptionId?[`本次从采用记录 ${afterAdoptionId} 继续，范围为界面 ${scope.items.map(item=>item.itemId).join('、')}。`]:[]),
   ...(scope.selectionId?[`工程确认范围 ${scope.selectionId}，界面 ${scope.items.map(item=>item.itemId).join('、')}。`]:[]),
   ...(scope.repair?[`按已确认范围仅返修本页原候选 ${scope.repair.callId}，编辑对象 ${scope.repair.image.path}，SHA-256 ${scope.repair.image.sha256}。新增生图上限 ${scope.limit} 次。返修意见 ${scope.repair.note}`]:[]),
   `先调用 layerscene_return_batch_execution，参数 ${JSON.stringify({...args,stage:'started'})}。`,
   `开始回执通过后，${use}`,
   ...(scope.workflow?[`核对返回的 workflow 为 ${scope.workflow.version}，指纹 ${scope.workflow.fingerprint}。只从该工具返回的 resources 加载规则、参考与脚本，缺失或不符时停止并报告。`]:[]),
   ...(reuse?[]:['按原调用路径登记并回接结果。出现失败或结果不明时，保留原请求，按原记录核对。']),
   `${reuse?'复用工具确认结果后':'实际有可审候选后'}调用 layerscene_return_batch_execution，参数 ${JSON.stringify({...args,stage:'completed'})}。`,
   '实际发生确定失败时，在同一回执工具登记 failed 和具体原因。'
  ].join('\n');
  (batch.chatExecution??=[]).push({requestId,kind,approvalId,...(listEntryId?{listEntryId}:{}),...(afterAdoptionId?{afterAdoptionId}:{}),
   authorizationHash:digest(authorization),scope:projectTarget?{...scope,projectTarget}:scope,status:'sending',requestedAt:now()});
  return {...args,prompt};
 }

 async function recordResponse(id,input,source){
  fields(input,['requestId','authorization','stage','reason']);
  const {requestId,authorization,stage,reason}=input;
  const states=source==='host'?['accepted','rejected','unknown']:['started','completed','failed'];
  if(!validId(requestId)||typeof authorization!=='string'||!/^[a-f0-9]{64}$/.test(authorization)||!states.includes(stage)||
   (stage==='failed'?typeof reason!=='string'||!reason.trim()||reason.length>2000:reason!==undefined))
   throw fail('请沿原请求提交有效的状态回执。',400);
  const updated=await workbench.updateWorkflow(id,async batch=>{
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
    const current=await stages[entry.kind].grant(batch,entry.approvalId,entry.listEntryId??entry.afterAdoptionId);
    if(entry.sendState==='rejected'||!current||entry.scope.selectionId!==current.selectionId||
     current.workflow&&entry.scope.workflow?.fingerprint!==current.workflow.fingerprint)
     throw fail('原授权无法用于当前任务，请核对原请求。');
    Object.assign(entry,{status:'running',startedAt:now()});
    return true;
   }
   if(entry.status===stage)return false;
   if(!entry.startedAt||terminal.has(entry.status))throw fail('任务须沿同一原请求登记开始并回接。');
   const evidence=stage==='completed'?await stages[entry.kind].result(batch,entry.approvalId,entry.scope):null;
   if(stage==='completed'&&!evidence)throw fail('本次原工作记录尚无可核对的候选。');
   Object.assign(entry,{status:stage,finishedAt:now(),...(reason?{reason:reason.trim()}:{})});
   if(evidence&&entry.scope.projectTarget)entry.evidence=evidence;
   return true;
  });
  return summarize(updated);
 }

 return {
  read:async id=>summarize(await workbench.read(id)),
  claim,
  claimInBatch,
  inFlight,
  host:(id,input)=>recordResponse(id,input,'host'),
  receipt:(id,input)=>recordResponse(id,input,'chat')
 };
}
