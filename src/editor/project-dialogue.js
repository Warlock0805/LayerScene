import {randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {requestDialogueAnalysis} from './dialogue-responses.js';
import {digest} from './reference-planning.js';

const tasksOf=project=>project.projectDialogue?.tasks??[];
const limitCode='subscription_sharing_usage_limit_exceeded';
const providerMessages={
 'subscription_sharing_usage_unavailable':'ChatGPT 暂时无法核对本次用量，请在订阅设置重新检查。',
 'subscription_sharing_user_not_eligible':'当前 ChatGPT 账号或工作区不符合订阅使用资格。',
 'subscription_sharing_invalid_user':'ChatGPT 未接受当前授权，请在订阅设置重新授权。'
};
const operationIdPattern=/^[\w-]{1,100}$/;

function dialogueContext(service,project,pageId) {
 const page=service.pageFor(project,pageId);
 return {
  projectId:project.id,projectName:project.name,pageId:page.id,pageName:page.name,
  interfaceId:project.conversationBindings.interfaces.find(item=>item.pageIds.includes(page.id))?.id??null,
  pageDigest:digest(page),width:page.width,height:page.height
 };
}

function checkResult(response) {
 if(response.status!=='completed')return {status:'not-run'};
 let parsed;
 try{parsed=JSON.parse(response.rawText);}catch{return {status:'invalid'};}
 const valid=list=>Array.isArray(list)&&list.length<=20&&list.every(item=>typeof item==='string'&&item.trim()&&item.length<=2000);
 if(!parsed||!valid(parsed.advice)||!parsed.advice.length||!valid(parsed.questions))return {status:'invalid'};
 return {status:'valid',result:{advice:parsed.advice,questions:parsed.questions}};
}

function finishResponse(response) {
 const {result,...validation}=checkResult(response);
 const status=response.status==='unknown'?'unknown':response.code===limitCode||response.code==='responses-rate-limit'?'limited':
  validation.status==='valid'?'completed':'failed';
 const message={
  unknown:'未能核对原分析的终态，已保留原请求和收到的内容。',
  limited:'ChatGPT 返回用量或速率限额，请在订阅设置中核对。',
  failed:response.status==='incomplete'?'ChatGPT 返回未完成的分析，已保留收到的内容。':
   validation.status==='invalid'?'模型已完成响应，返回格式未通过校验，已保留原文。':providerMessages[response.code]??'ChatGPT 未能完成本次分析。',
  completed:'设计建议与待澄清项已保存。'
 }[status];
 const usageStatus=Object.keys(response.usage??{}).length?'reported':'unknown';
 return {response,validation,status,message,usageStatus,...(result?{result}:{})};
}

export function createProjectDialogue({service,subscription,fetchImpl=fetch,beginMutation,now=Date.now}) {
 const active=new Set(),pendingReturns=new Map();
 const keyFor=(id,taskId)=>id+'/'+taskId;
 const timestamp=()=>new Date(now()).toISOString();
 function originalPath(id,task) {
  const key=digest(task.id);
  return join(service.directory(id),'generation','project-dialogue',key+'.json');
 }
 function requestDigest(task) {
  return digest([task.id,task.input,task.context]);
 }
 async function pendingReturn(id,task) {
  if(task.context.projectId!==id)return null;
  const memory=pendingReturns.get(keyFor(id,task.id));
  if(memory?.requestDigest===requestDigest(task))return memory;
  try{
   const saved=JSON.parse(await readFile(originalPath(id,task),'utf8'));
   return saved?.requestDigest===requestDigest(task)&&typeof saved.response?.rawText==='string'?saved:null;
  }catch{return null;}
 }
 async function view(id,task) {
  if(task.status!=='running'&&task.status!=='queued')return task;
  const key=keyFor(id,task.id),running=active.has(key);
  const pending=running?pendingReturns.get(key):await pendingReturn(id,task);
  if(pending){
   const {response,validation,usageStatus}=finishResponse(pending.response);
   const message=pending.persisted===false?'工程和原返回文件保存失败。请保持当前服务开启，检查目录后补存同一次返回。':'工程保存失败，可补存同一次原分析返回。';
   return {...task,status:running?'saving':'save-failed',response,validation,usageStatus,saveStatus:running?'pending':'failed',
    message:running?'已收到模型返回，正在保存工程。':message,canRecover:!running};
  }
  if(running)return task;
  if(task.status==='running')return {...task,status:'unknown',response:{...task.response,status:'unknown'},message:'未能核对服务中断前原分析的终态。'};
  return {...task,status:'interrupted',message:'原分析在派发前已中止。'};
 }
 async function state(id,pageId) {
  const project=service.current(id);
  const tasks=await Promise.all(tasksOf(project).map(task=>view(id,task)));
  return {context:dialogueContext(service,project,pageId),tasks:structuredClone(tasks)};
 }
 async function replace(id,taskId,changes) {
  const project=service.current(id),tasks=tasksOf(project);
  const previous=tasks.find(task=>task.id===taskId);
  if(!previous||previous.context.projectId!==id)throw service.editError('未找到当前工程的原分析任务。',404);
  const updated={...previous,...changes,updatedAt:timestamp(),saveStatus:'saved'};
  await service.save(id,{projectDialogue:{...project.projectDialogue,tasks:tasks.map(task=>task.id===taskId?updated:task)}});
  return updated;
 }
 async function preserveReturn(id,task,response) {
  const original=originalPath(id,task),temporary=original+'.'+randomUUID()+'.tmp';
  const record={requestDigest:requestDigest(task),response};
  pendingReturns.set(keyFor(id,task.id),record);
  try{
   await mkdir(dirname(original),{recursive:true});
   await writeFile(temporary,JSON.stringify(record),{flag:'wx',flush:true});
   await rename(temporary,original);
  }catch{record.persisted=false;}
  finally{await rm(temporary,{force:true}).catch(()=>{});}
  return record;
 }
 async function publishReturn(id,task,record) {
  const saved=await replace(id,task.id,finishResponse(record.response));
  pendingReturns.delete(keyFor(id,task.id));
  await rm(originalPath(id,task),{force:true}).catch(()=>{});
  return saved;
 }
 async function recover(id,body) {
  return service.candidateOperation(id,async()=>{
   const task=tasksOf(service.current(id)).find(item=>item.id===body?.taskId);
   if(!task||task.context.projectId!==id)throw service.editError('未找到当前工程的原分析任务。',404);
   if(task.status!=='queued'&&task.status!=='running')return {task:structuredClone(task)};
   if(active.has(keyFor(id,task.id)))throw service.editError('原分析仍在执行，请稍后核对。',409);
   const pending=await pendingReturn(id,task);
   if(!pending)throw service.editError('当前工程暂无可补存的原分析返回。',409);
   return {task:await publishReturn(id,task,pending)};
  });
 }
 async function run(id,task,key) {
  let release;
  try {
   release=await beginMutation?.();
   let authorization;
   try{
    if(!task.accountId)throw Object.assign(new Error('请连接 ChatGPT 订阅并检查模型目录。'),{code:'subscription-account-required'});
    authorization=await subscription.prepareAnalysis({accountId:task.accountId});
   }catch(error){
    const code=typeof error.code==='string'&&error.code.startsWith('subscription-')?error.code:'subscription-unavailable';
    await service.candidateOperation(id,()=>replace(id,task.id,{status:code==='subscription-usage-limit'?'limited':'blocked',code,message:code==='subscription-unavailable'?'暂时无法检查订阅授权。':error.message}));
    return;
   }
   await service.candidateOperation(id,()=>replace(id,task.id,{status:'running',model:authorization.model,usageStatus:'unknown'}));
   const response=await requestDialogueAnalysis(fetchImpl,authorization,task);
   const record=await preserveReturn(id,task,response);
   await subscription.recordAnalysisOutcome({accountId:authorization.accountId,code:response.code,usage:response.usage}).catch(()=>{});
   await service.candidateOperation(id,()=>publishReturn(id,task,record));
  }finally{release?.();active.delete(key);}
 }
 async function submit(id,body) {
  if(!body||typeof body.operationId!=='string'||!operationIdPattern.test(body.operationId)||
    typeof body.pageId!=='string'||typeof body.expectedPageDigest!=='string'||typeof body.text!=='string'||
    !body.text.trim()||body.text.length>8000)throw service.editError('请核对当前界面并输入 1 至 8000 字的分析要求。');
  const input={pageId:body.pageId,expectedPageDigest:body.expectedPageDigest,text:body.text.trim()};
  return service.candidateOperation(id,async()=>{
   const project=service.current(id),tasks=tasksOf(project);
   const previous=tasks.find(task=>task.id===body.operationId);
   if(previous){
    if(!isDeepStrictEqual(previous.input,input))throw service.editError('此分析提交标识已有其他内容，请刷新后重新核对。',409);
    return {task:structuredClone(await view(id,previous))};
   }
   const accountId=(await subscription.state()).account?.id??null;
   if(service.current(id)!==project)throw service.editError('工程已更新，请重新核对分析目标。',409);
   const context=dialogueContext(service,project,input.pageId);
   if(context.pageDigest!==input.expectedPageDigest)throw service.editError('当前界面已更新，请重新核对分析目标。',409);
   const task={id:body.operationId,input,context,accountId,status:'queued',usageStatus:'not-dispatched',response:{status:'not-started',id:null,rawText:''},validation:{status:'not-run'},saveStatus:'saved',createdAt:timestamp()};
   await service.save(id,{projectDialogue:{...project.projectDialogue,tasks:[...tasks,task]}});
   const key=keyFor(id,task.id);
   active.add(key);
   void run(id,task,key).catch(()=>{});
   return {task:structuredClone(task)};
  });
 }
 return {state,submit,recover};
}
