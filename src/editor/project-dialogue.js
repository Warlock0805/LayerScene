import {componentAnalysisRules} from './component-analysis-rules.js';
import {canvasProgressFormat} from './progress-fill.js';
import {canvasAnalysisKind,prepareCanvasAnalysis,validateCanvasAnalysis} from './canvas-recognition.js';
import {randomUUID} from 'node:crypto';
import {lstatSync} from 'node:fs';
import {link, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {isOriginalResponse, knownResponseMediaTypes, requestDialogueAnalysis} from './dialogue-responses.js';
import {digest} from './reference-planning.js';
import {dialoguePageVersion, externalDialogueReferences, freezeDialogueReferences, localDialogueReferences, normalizeDialogueSelections} from './project-dialogue-references.js';
import {dialogueHandoff} from './project-dialogue-history.js';
import {archivedDialogueReturn} from './portable-project.js';
import {purgeReceipt} from './project-purge.js';
import {applySuiteDialogue,currentSuiteDialogue,freezeSuiteDialogue,normalizeSuiteDialogueInput,reviseSuiteDialogue,suiteDialogueKind,suiteDialogueRequest,suiteDialogueSourceMatches,validateSuiteDialogue} from './dialogue-suite-planning.js';
import {analysisImageReadable, freezeAnalysisImage, imageAnalysisBase, imageAnalysisIsCurrent, imageAnalysisKind,
 prepareImageComponentAnalysis, previousImageList, saveImageAnalysisList, selectedAnalysisImage, validateImageComponentResult} from './image-component-analysis.js';
import {freezeLayoutPlanning, layoutPlanningOptions, layoutStyleKind, layoutStylePrompt, normalizeLayoutPlanning, validateLayoutStyleResult} from './dialogue-layout-style.js';
import {analysisStage,analysisControlActions,analysisSchedulingState,analysisTarget,overlapsTarget,productionBlocksAnalysis,registerAnalysisLiveness,saveTaskControl,taskControlFor,withWorkflowAdmission} from './workflow-task-control.js';

const tasksOf=project=>project.projectDialogue?.tasks??[];
const unreadableOutcome={kind:'unreadable-evidence'};
const notStartedResponse={status:'not-started',id:null,rawText:''};
function hasUnfinishedEvidence(task,status) {
 if(task.status!==status||task.saveStatus!=='saved'||task.validation?.status!=='not-run'||
  !isDeepStrictEqual(task.response,notStartedResponse)||
  ['result','revisionId','endedAt','code'].some(field=>Object.hasOwn(task,field)))return false;
 if(status==='queued')return task.startedAt==null&&task.usageStatus==='not-dispatched'&&
  !Object.hasOwn(task,'model')&&!Object.hasOwn(task,'dispatchEvidenceId');
 return status==='running'&&task.usageStatus==='unknown'&&typeof task.startedAt==='string'&&Number.isFinite(Date.parse(task.startedAt));
}
function analysisRevision(task) {
 return {id:task.id,lineageId:task.sourceRevision?.lineageId??task.id,parentRevisionId:task.sourceRevision?.id??null,taskId:task.id,context:task.context,
  result:task.result,kind:'analysis',createdAt:task.updatedAt??task.createdAt};
}

export function dialogueVersions(project) {
 const dialogue=project.projectDialogue;
 const revisions=[...(dialogue?.revisions??[])],heads={...dialogue?.heads};
 const recorded=new Set(revisions.map(revision=>revision.id));
 // S02 工程已经保存的分析结果可继续修订。
 for(const task of tasksOf(project)){
  if(task.kind===canvasAnalysisKind||task.status!=='completed'||!task.result||task.revisionId||recorded.has(task.id))continue;
  const revision=analysisRevision(task);
  revisions.push(revision);
  Object.defineProperty(heads,revision.lineageId,{value:revision.id,enumerable:true,writable:true,configurable:true});
 }
 return {revisions,heads};
}

const currentHead=(versions,lineageId)=>Object.hasOwn(versions.heads,lineageId)?versions.heads[lineageId]:null;
const sameTarget=(a,b)=>a.projectId===b.projectId&&a.pageId===b.pageId&&a.interfaceId===b.interfaceId&&
 (a.interfaceVersionId??null)===(b.interfaceVersionId??null);

const limitCode='subscription_sharing_usage_limit_exceeded';
const dispatchLimitCodes=new Set(['subscription-usage-limit','subscription-platform-rate-limit']);
const unverifiedOriginalReturn='analysis-original-return-unverified';
const unverifiedOriginalReturnMessage='原分析回执待核对，执行结果和用量未知。';
const providerMessages={
 'subscription_sharing_usage_unavailable':'ChatGPT 暂时无法核对本次用量，请在订阅设置重新检查。',
 'subscription_sharing_user_not_eligible':'当前 ChatGPT 账号或工作区不符合订阅使用资格。',
 'subscription_sharing_invalid_user':'ChatGPT 未接受当前授权，请在订阅设置重新授权。',
 'subscription_sharing_unsupported_capability':'当前 ChatGPT 模型或订阅授权不支持本次请求的能力。',
 'unsupported_image_input':'当前模型未接受本次图片输入。',
 'image_input_not_supported':'当前模型未接受本次图片输入。'
};
const responseDiagnosticMessages=new Map([
 ['transport','连接在收到响应前中断'],
 ['missing-body','响应正文为空'],
 ['unexpected-media-type','返回格式不是事件流'],
 ['malformed-stream','事件流格式异常'],
 ['missing-terminal','事件流结束时未收到有效终态'],
 ['stream-read-error','事件流读取中断'],
 ['stream-byte-limit','事件流达到读取上限']
]);
const operationIdPattern=/^[\w-]{1,100}$/;

export function dialogueContext(service,project,pageId) {
 const page=service.pageFor(project,pageId);
 return {
  projectId:project.id,projectName:project.name,pageId:page.id,pageName:page.name,
  interfaceId:project.conversationBindings.interfaces.find(item=>item.pageIds.includes(page.id))?.id??null,
  interfaceVersionId:dialoguePageVersion(project,page.id),
  pageDigest:digest(page),width:page.width,height:page.height
 };
}

const frozenCanvasFormat=task=>task.canvasProgressFormat===undefined?'linear-v1':task.canvasProgressFormat;

function validatedResult(kind,value,task,options) {
 if(kind===canvasAnalysisKind)return validateCanvasAnalysis(value,task.input.canvas,options?.report,task.canvasReferences,frozenCanvasFormat(task));
 if(kind===imageAnalysisKind)return validateImageComponentResult(value,task.imageSource,options);
 if(kind===layoutStyleKind)return validateLayoutStyleResult(value);
 const valid=list=>Array.isArray(list)&&list.length<=20&&list.every(item=>typeof item==='string'&&item.trim()&&item.length<=2000);
 if((kind??'text-analysis')!=='text-analysis'||!value||!valid(value.advice)||!value.advice.length||!valid(value.questions))return null;
 return {advice:value.advice,questions:value.questions};
}

function checkResult(service,response,task,project) {
 if(response.status!=='completed')return {status:'not-run'};
 let parsed;
 try{parsed=JSON.parse(response.rawText);}catch{return {status:'invalid'};}
 let reason;
 const result=task.kind===suiteDialogueKind?validateSuiteDialogue(service,task,parsed,project):validatedResult(task.kind,parsed,task,{modelResponse:true,report:message=>{reason=message;}});
 return result?{status:'valid',result}:{status:'invalid',...(reason&&task.workflow?{reason}:{})};
}

function responseDiagnosticMessage(diagnostic,status) {
 if(!diagnostic||status==='completed'&&diagnostic.reason==='missing-media-type')return '';
 const reason=responseDiagnosticMessages.get(diagnostic.reason);
 const mediaType=knownResponseMediaTypes.has(diagnostic.mediaType)?`响应媒体类型为 ${diagnostic.mediaType}`:
  diagnostic.mediaType==='missing'?'响应缺少媒体类型':diagnostic.mediaType==='other'?'响应媒体类型为其他格式':null;
 const httpOrigin=diagnostic.reason==='unexpected-media-type'?'收到':'ChatGPT 返回';
 const http=diagnostic.httpStatus?`${httpOrigin} HTTP ${diagnostic.httpStatus}`:null;
 const request=diagnostic.requestId?`请求 ${diagnostic.requestId}`:null;
 const transport=diagnostic.transportCode?`连接错误 ${diagnostic.transportCode}`:null;
 return [reason,mediaType,transport,http,request].filter(Boolean).map(value=>value+'。').join('');
}

function analysisTaskStatus(response,validation) {
 if(response.status==='unknown')return 'unknown';
 if(response.code===limitCode||response.code==='responses-rate-limit')return 'limited';
 return validation.status==='valid'?'completed':'failed';
}

function finishResponse(service,response,task) {
 const {result,...validation}=checkResult(service,response,task);
 const {kind}=task;
 const status=analysisTaskStatus(response,validation);
 const message={
  unknown:response.diagnostic?.reason==='unexpected-media-type'?
   '未能核对原分析的终态，已保留原请求和响应诊断。':'未能核对原分析的终态，已保留原请求和收到的内容。',
  limited:response.code==='responses-rate-limit'?'ChatGPT 返回速率限制，请稍后通过订阅设置核对。':'ChatGPT 返回用量限额，请在订阅设置中核对。',
  failed:response.status==='incomplete'?'ChatGPT 返回未完成的分析，已保留收到的内容。':
   validation.status==='invalid'?'模型已完成响应，返回格式未通过校验。'+(validation.reason?validation.reason+'。':'')+'已保留原文。':
   task.kind===imageAnalysisKind&&response.code==='subscription_sharing_unsupported_capability'?'当前 ChatGPT 模型或订阅授权未接受本次图片输入。':
   response.code==='subscription_sharing_unsupported_capability'&&task.kind===layoutStyleKind?
    (task.planning?.images.length?'当前订阅或模型未接受本轮图片输入，请检查模型或选择其他布局与风格依据。':'当前订阅或模型未接受本轮布局规划所需能力，请核对所选模型。'):
   providerMessages[response.code]??'ChatGPT 未能完成本次分析。',
  completed:{[canvasAnalysisKind]:'图版识别完成，请在组件观察中核对并应用。',[imageAnalysisKind]:'源图分析已保存，可核对组件清单。',[layoutStyleKind]:'布局建议、视觉规范和制作要求已保存。',[suiteDialogueKind]:'整套规划分析已保存，可返回核对。'}[kind]??'设计建议与待澄清项已保存。'
 }[status]+responseDiagnosticMessage(response.diagnostic,status);
 const usageStatus=Object.keys(response.usage??{}).length?'reported':'unknown';
 return {response,validation,status,message,usageStatus,...(result?{result}:{})};
}

export function createProjectDialogue({service,planning,canvasComponents,subscription,fetchImpl=fetch,beginMutation,readProductionReview,onAnalysisSettled,now=Date.now}) {
 const active=new Set(),waiting=new Map(),pendingReturns=new Map();
 let closed=false;
 const keyFor=(id,taskId)=>id+'/'+taskId;
 registerAnalysisLiveness(service,(id,task)=>!closed&&(task.status==='running'?active:waiting).has(keyFor(id,task.id)));
 const timestamp=()=>new Date(now()).toISOString();
 const controlFor=(id,taskId)=>taskControlFor(service.current(id),analysisStage,taskId);
 const pausedOrEnded=(id,taskId)=>['paused','stopped','replaced'].includes(controlFor(id,taskId)?.state);
 function analysisBlocker(id,task){
  const project=service.current(id),tasks=tasksOf(project);
  const index=tasks.findIndex(item=>item.id===task.id);
  const target=analysisTarget(task);
  if(tasks.some((other,otherIndex)=>{
   if(other.id===task.id)return false;
   const state=analysisSchedulingState(service,project,other);
   if(state!=='running'&&!(state==='queued'&&otherIndex<index))return false;
   const previous=analysisTarget(other);
   return !!target.scopeDigest&&target.scopeDigest===previous.scopeDigest||overlapsTarget(project,target,previous);
  }))return '等待同一界面或整套范围的其他分析结束。';
  return productionBlocksAnalysis(service,project,task)?'等待同一界面或依赖的原制作任务结束。':null;
 }
 function wake(id){
  if(closed)return;
  for(const task of tasksOf(service.current(id))){
   const key=keyFor(id,task.id),entry=waiting.get(key);
   if(!entry||active.has(key)||task.status!=='queued'||pausedOrEnded(id,task.id)||analysisBlocker(id,task))continue;
   active.add(key);
   void run(id,task,key,entry).catch(()=>{});
  }
 }
 function originalFilename(taskId,dispatchEvidenceId) {
  return digest(dispatchEvidenceId===undefined?taskId:[taskId,dispatchEvidenceId])+'.json';
 }
 function originalPath(id,taskId,dispatchEvidenceId) {
  return join(service.directory(id),'generation','project-dialogue',originalFilename(taskId,dispatchEvidenceId));
 }
 function requestDigest(task) {
  return digest([task.id,task.input,task.context,...(task.kind?[task.kind]:[]),...(task.references?[task.references]:[]),...(task.sourceRevision?[task.sourceRevision]:[]),
   ...(task.imageSource?[task.imageSource,task.imageAnalysisBase]:[]),...[task.previousImageList,task.planning,task.productionReview,task.suite,task.workflow].filter(Boolean)]);
 }
 async function readOriginalReturn(id,task) {
  const historical=task.context.projectId!==id;
  const expected=requestDigest(task);
  const memory=historical?null:pendingReturns.get(keyFor(id,task.id));
  const {dispatchEvidenceId}=task;
  const matches=record=>record?.requestDigest===expected&&
   record.dispatchEvidenceId===dispatchEvidenceId&&
   (dispatchEvidenceId===undefined||typeof dispatchEvidenceId==='string'&&!!dispatchEvidenceId)&&
   (!Object.hasOwn(record,'accountId')||record.accountId===task.accountId)&&isOriginalResponse(record.response);
  let saved;
  try{
   saved=historical?await archivedDialogueReturn(service,id,originalFilename(task.id,dispatchEvidenceId)):
    JSON.parse(await readFile(originalPath(id,task.id,dispatchEvidenceId),'utf8'));
   if(historical&&saved===null)return {kind:'missing'};
  }catch(error){
   if(!memory){
    if(error.code!=='ENOENT')return {kind:'unreadable'};
    // 缺少本次回执时，运行中任务的旧路径冲突仍需核对。
    if(!historical&&dispatchEvidenceId!==undefined&&task.status==='running'&&!originalFileMissing(originalPath(id,task.id)))
     return {kind:'invalid'};
    return {kind:'missing'};
   }
   saved=memory;
  }
  if(!matches(saved)||memory&&(!matches(memory)||!isDeepStrictEqual(saved.response,memory.response)))return {kind:'invalid'};
  // 只有已落盘的运行中空壳可以先取得原回执，再写入工程任务。
  if(task.status==='queued'||(task.status==='running'?!hasUnfinishedEvidence(task,'running'):!isDeepStrictEqual(saved.response,task.response)))
   return {kind:'invalid'};
  return {kind:'original',record:saved};
 }
 function originalFileMissing(path) {
  try{lstatSync(path);}
  catch(error){return error.code==='ENOENT';}
  return false;
 }
 function originalReturnMissing(id,task,dispatchEvidenceId=task.dispatchEvidenceId) {
  return !pendingReturns.has(keyFor(id,task.id))&&originalFileMissing(originalPath(id,task.id))&&
   (dispatchEvidenceId===undefined||originalFileMissing(originalPath(id,task.id,dispatchEvidenceId)));
 }
 function assertMissingOriginalReturn(id,task,dispatchEvidenceId) {
  if(!originalReturnMissing(id,task,dispatchEvidenceId))
   throw Object.assign(service.editError(unverifiedOriginalReturnMessage,409),{code:unverifiedOriginalReturn});
 }
 function resultView(id,task,accountId,{running,original}) {
  const historical=task.context.projectId!==id;
  const foreignAccount=!!task.accountId&&task.accountId!==accountId;
  const history=historical?{historical:true,canRecover:false,executionMessage:'历史分析属于原工程。可核对保存内容，并在副本发起新的分析。'}:
   foreignAccount?{canRecover:false,executionMessage:'原分析属于另一订阅授权。可查看记录；新工作使用当前账号。'}:{};
  if(task.status!=='running'&&task.status!=='queued')return {...task,...history};
  const pending=original?.record;
  if(pending){
   if(historical){
    const response=pending.response;
    const usageStatus=Object.keys(response.usage??{}).length?'reported':task.usageStatus;
    return {...task,...history,status:'save-failed',saveStatus:'failed',response,usageStatus,
     message:'原工程在保存前收到模型返回，已保留原文和用量记录。'};
   }
   const {response,validation,usageStatus}=finishResponse(service,pending.response,task);
   const message=pending.persisted===false?'工程和原返回文件保存失败。请保持当前服务开启，检查目录后补存同一次返回。':'工程保存失败，可补存同一次原分析返回。';
   return {...task,status:running?'saving':'save-failed',response,validation,usageStatus,saveStatus:running?'pending':'failed',
    message:running?'已收到模型返回，正在保存工程。':message,canRecover:!running,...history};
  }
  const conflictingReturn=task.status==='queued'&&original?.kind!==undefined&&original.kind!=='missing';
  if(task.status==='queued'&&!conflictingReturn&&waiting.has(keyFor(id,task.id))){
   const message=analysisBlocker(id,task);
   return {...task,...history,...(message?{message}:{})};
  }
  if(running)return {...task,...history};
  if(conflictingReturn||!hasUnfinishedEvidence(task,'queued'))return {...task,...history,status:'unknown',usageStatus:'unknown',response:{...task.response,status:'unknown'},
   message:conflictingReturn?unverifiedOriginalReturnMessage:'未能核对服务中断前原分析的终态。'};
  return {...task,...history,status:'interrupted',message:'原分析在派发前中断，等待明确继续后核对原范围。'};
 }
 async function view(id,task,accountId){
  const key=keyFor(id,task.id),running=active.has(key);
  const original=running?{record:pendingReturns.get(key)}:['queued','running'].includes(task.status)?await readOriginalReturn(id,task):null;
  const value=resultView(id,task,accountId,{running,original}),control=controlFor(id,task.id);
  const canResume=original?.kind==='missing'&&hasUnfinishedEvidence(task,'queued')&&task.accountId!=null&&task.accountId===accountId;
  const controlActions=analysisControlActions(task,control,{canResume,interrupted:value.status==='interrupted',historical:task.context.projectId!==id});
  const overlay={};
  if(task.status==='queued'&&value.status!=='unknown'&&['paused','stopped','replaced'].includes(control?.state)){
   overlay.status=control.state==='paused'?'paused':'stopped';
   overlay.message=control.state==='replaced'?'原分析方向已替换，新要求可单独提交。':control.state==='paused'?'后续派发已暂停。':'本次分析安排已停止。';
  }else if(task.status==='running'&&value.status==='running'&&['stopped','replaced'].includes(control?.state)){
   overlay.status='stopping';
   overlay.message='等待已发出的原分析确认终态，收到的内容继续保留。';
  }
  return {...value,...overlay,control,controlActions,stage:analysisStage,requestId:task.id};
 }
 async function taskStates(id){
  const {accountId}=await subscription.dialogueOptions();
  return Promise.all(tasksOf(service.current(id)).map(task=>view(id,task,accountId)));
 }
 function originalTarget(project,task){
  const target=project.pages.some(page=>page.id===task.context.pageId)?dialogueContext(service,project,task.context.pageId):null;
  if(!target||!(task.kind===suiteDialogueKind?currentSuiteDialogue(project,task):sameTarget(target,task.context)&&target.pageDigest===task.context.pageDigest))
   throw service.editError('原分析目标已更新，请核对后发起新要求。',409);
  return target;
 }
 async function recoveryOptions(id,task){
  const project=service.current(id),target=originalTarget(project,task),snapshot=JSON.stringify(project);
  const references=await freezeDialogueReferences(service,project,target,task.input.referenceSelections??[]);
  const suite=task.suite?await freezeSuiteDialogue(service,project,task.input.suite):null;
  const layout=task.planning?await freezeLayoutPlanning(service,project,target,task.input.planning,references):null;
  const review=task.productionReview?await readProductionReview(id,task.productionReview.intentId,target.pageId):null;
  if(!isDeepStrictEqual(references,task.references??[])||!isDeepStrictEqual(suite,task.suite??null)||
     !isDeepStrictEqual(layout?.details??null,task.planning??null)||!isDeepStrictEqual(review,task.productionReview??null)||
     task.sourceRevision&&currentHead(dialogueVersions(project),task.sourceRevision.lineageId)!==task.sourceRevision.id||
     task.imageSource&&!imageAnalysisIsCurrent(project,target,task)||service.current(id)!==project||JSON.stringify(project)!==snapshot)
   throw service.editError('原分析资料、清单或方案版本已变化，请核对后发起新要求。',409);
  return layout?{prompt:layoutStylePrompt,images:layout.images,details:{planning:task.planning}}:suite?suiteDialogueRequest(task):undefined;
 }
 async function control(id,input){
  const apply=async()=>{
   const project=service.current(id),task=tasksOf(project).find(item=>item.id===input.requestId);
   if(!task||task.context.projectId!==id)throw service.editError('未找到当前工程的原分析任务。',404);
   const key=keyFor(id,task.id);
   if(input.action==='resume')assertMissingOriginalReturn(id,task);
   let recovery;
   const control=await saveTaskControl(service,id,input,async()=>{
    const current=taskControlFor(project,analysisStage,task.id),unfinished=hasUnfinishedEvidence(task,'queued');
    const interrupted=unfinished&&!waiting.has(key)&&!active.has(key),canResume=unfinished&&!!task.accountId;
    if(!analysisControlActions(task,current,{canResume,interrupted}).includes(input.action))
     throw service.editError('原分析的当前状态不支持此控制，请刷新后核对。',409);
    if(input.action==='resume'){
     originalTarget(project,task);
     assertOriginalExecution(id,task,await subscription.currentAccountId());
     if(interrupted){
      const reason=analysisBlocker(id,task);
      if(reason)throw service.editError(reason,409);
      await recoveryOptions(id,task);
      try{await subscription.prepareAnalysis({accountId:task.accountId,model:task.input.model,reasoningEffort:task.input.reasoningEffort,usageRetry:task.input.usageRetry,recovering:true});}
      catch(error){throw service.editError(error.message,409);}
      recovery={recovering:true};
     }
    }
   },now);
   if(recovery)waiting.set(key,recovery);
   return control;
  };
  const result=await service.candidateOperation(id,()=>input.action==='resume'?withWorkflowAdmission(service,id,apply):apply());
  if(['stopped','replaced'].includes(result.state)){
   waiting.delete(keyFor(id,result.requestId));
   onAnalysisSettled?.(id);
  }
  wake(id);
  return {control:result,dispatchGranted:false};
 }
 async function state(id,pageId) {
  const analysisOptions=await subscription.dialogueOptions(),{accountId}=analysisOptions;
  const project=service.current(id);
  const context=dialogueContext(service,project,pageId),versions=dialogueVersions(project);
  const referenceOptions=localDialogueReferences(project,context);
  const handoff=dialogueHandoff(project,context.pageId),planning=layoutPlanningOptions(project,context);
  const imageSource=selectedAnalysisImage(project,context);
  const tasks=await Promise.all(tasksOf(project).map(task=>view(id,task,accountId)));
  const draft=project.suitePlanning?.draft;
  const suiteProduction=draft?.dialogueRevisionId&&draft.scopeDigest===project.suitePlanning.scope?.digest?
   {revisionId:draft.dialogueRevisionId,planDigest:draft.digest,targets:project.pages.filter(page=>!page.deletedAt)
    .map(page=>dialogueContext(service,project,page.id))}:null;
  const usage=await subscription.dialogueUsage();
  return structuredClone({context,tasks,...versions,referenceOptions,handoff,imageSource,layoutPlanningOptions:planning,suiteProduction,usage,analysisOptions});
 }
 async function replace(id,taskId,changes) {
  const validate=()=>{if(closed)throw service.editError('服务已关闭，请重开后核对原分析。',409);};
  validate();
  const project=service.current(id),tasks=tasksOf(project);
  const previous=tasks.find(task=>task.id===taskId);
  if(!previous||previous.context.projectId!==id)throw service.editError('未找到当前工程的原分析任务。',404);
  const updated={...previous,...changes,updatedAt:timestamp(),saveStatus:'saved'};
  const dialogue={...project.projectDialogue,tasks:tasks.map(task=>task.id===taskId?updated:task)};
  let suitePlanning;
  if(changes.result&&updated.kind!==canvasAnalysisKind){
   const revision=analysisRevision(updated);
   const versions=dialogueVersions(project),pageExists=project.pages.some(page=>page.id===updated.context.pageId);
   const target=pageExists?dialogueContext(service,project,updated.context.pageId):null;
   const suite=updated.kind===suiteDialogueKind;
   const matchingTarget=suite?currentSuiteDialogue(project,updated):target&&sameTarget(target,updated.context)&&target.pageDigest===updated.context.pageDigest;
   const current=controlFor(id,taskId)?.state!=='replaced'&&matchingTarget&&
    currentHead(versions,revision.lineageId)===revision.parentRevisionId&&
    (updated.kind!==imageAnalysisKind||changes.imageSourceReadable&&imageAnalysisIsCurrent(project,target,updated));
   updated.revisionId=revision.id;
   dialogue.revisions=[...versions.revisions,revision];
   dialogue.heads=current?{...versions.heads,[revision.lineageId]:revision.id}:versions.heads;
   if(!current)updated.message='原分析结果已保存为历史版本。';
   else if(suite)suitePlanning=applySuiteDialogue(project,updated,revision);
  }
  delete updated.imageSourceReadable;
  await service.save(id,{projectDialogue:dialogue,suitePlanning,validate});
  return updated;
 }
 async function preserveReturn(id,task,response,dispatchEvidenceId) {
  const original=originalPath(id,task.id,dispatchEvidenceId),temporary=original+'.'+randomUUID()+'.tmp';
  const record={requestDigest:requestDigest(task),accountId:task.accountId,dispatchEvidenceId,response};
  pendingReturns.set(keyFor(id,task.id),record);
  try{
   await mkdir(dirname(original),{recursive:true});
   await writeFile(temporary,JSON.stringify(record),{flag:'wx',flush:true});
   // 排他发布完整回执，保留同路径已存在的独立文件。
   await link(temporary,original);
  }catch{record.persisted=false;}
  finally{await rm(temporary,{force:true}).catch(()=>{});}
  return record;
 }
 async function publishReturn(id,task,record) {
  const changes=finishResponse(service,record.response,task);
  if(changes.result&&task.kind===imageAnalysisKind)changes.imageSourceReadable=await analysisImageReadable(planning,id,task);
  const saved=await replace(id,task.id,{...changes,...(changes.status==='unknown'?{}:{endedAt:timestamp()})});
  pendingReturns.delete(keyFor(id,task.id));
  if(record.persisted!==false)await rm(originalPath(id,task.id,record.dispatchEvidenceId),{force:true}).catch(()=>{});
  return saved;
 }
 async function recover(id,body) {
  const recovered=await service.candidateOperation(id,async()=>{
   const task=tasksOf(service.current(id)).find(item=>item.id===body?.taskId);
   if(!task)throw service.editError('未找到当前工程的原分析任务。',404);
   assertOriginalExecution(id,task,await subscription.currentAccountId());
   if(task.status!=='queued'&&task.status!=='running')return {task:structuredClone(task)};
   if(active.has(keyFor(id,task.id)))throw service.editError('原分析仍在执行，请稍后核对。',409);
   const {record:pending}=await readOriginalReturn(id,task);
   if(!pending)throw service.editError('当前工程暂无可补存的原分析返回。',409);
   await subscription.recordAnalysisOutcome({...pending.response,accountId:task.accountId,projectId:id,requestId:task.id}).catch(()=>{});
   return {task:await publishReturn(id,task,pending)};
  });
  onAnalysisSettled?.(id);
  wake(id);
  return recovered;
 }
 function assertOriginalExecution(id,task,accountId) {
  if(task.context.projectId!==id)throw service.editError('该历史分析属于原工程，请在原工程核对原请求。副本可发起新分析。',409);
  if(task.accountId&&task.accountId!==accountId)throw service.editError('原分析属于另一订阅授权。请切回原账号核对，或发起新的分析。',409);
 }
 async function run(id,task,key,{options:analysisOptions,recovering}) {
  let release,keepWaiting=false;
  try {
   release=await beginMutation?.();
   if(closed)return;
   let authorization;
   try{
    if(!task.accountId)throw Object.assign(new Error('请连接 ChatGPT 订阅并检查模型目录。'),{code:'subscription-account-required'});
    authorization=await subscription.prepareAnalysis({accountId:task.accountId,model:task.input.model,reasoningEffort:task.input.reasoningEffort,usageRetry:task.input.usageRetry,recovering});
   }catch(error){
    const code=typeof error.code==='string'&&error.code.startsWith('subscription-')?error.code:'subscription-unavailable';
    await service.candidateOperation(id,()=>{
     if(pausedOrEnded(id,task.id)){keepWaiting=controlFor(id,task.id)?.state==='paused';return;}
     return replace(id,task.id,{status:dispatchLimitCodes.has(code)?'limited':'blocked',code,
      endedAt:timestamp(),message:code==='subscription-unavailable'?'暂时无法检查订阅授权。':error.message});
    });
    return;
   }
   let requestOptions=analysisOptions;
   const dispatchEvidenceId=randomUUID();
   const dispatch=await service.candidateOperation(id,()=>withWorkflowAdmission(service,id,async()=>{
    if(closed)return null;
    if(pausedOrEnded(id,task.id)){keepWaiting=controlFor(id,task.id)?.state==='paused';return null;}
    if(analysisBlocker(id,task)){keepWaiting=true;return null;}
    if(recovering){
     try{requestOptions=await recoveryOptions(id,task);}
     catch(error){await replace(id,task.id,{status:'blocked',code:'analysis-recovery-scope',message:error.message});return null;}
    }
    if(task.kind===canvasAnalysisKind){
     try{
      const project=service.current(id);
      originalTarget(project,task);
      requestOptions=await prepareCanvasAnalysis(service,canvasComponents,project,task.context.pageId,task.input.canvas,true,task.workflow,frozenCanvasFormat(task));
     }catch(error){
      await replace(id,task.id,{status:'blocked',code:'analysis-image-stale',message:error.status?error.message:'无法核对图版或原清单，请刷新后重试。'});
      return false;
     }
    }
    if(task.kind===imageAnalysisKind){
     try{requestOptions=await prepareImageComponentAnalysis(planning,id,task,service.workflowRuntime);}catch(error){
      await replace(id,task.id,{status:'blocked',code:'analysis-image-unreadable',message:'原图读取失败或分析规则不可用。'+(error.status?error.message:'请核对工程中的原图。')});
      return false;
     }
     const project=service.current(id),page=project.pages.find(item=>item.id===task.context.pageId);
     const target=page?dialogueContext(service,project,page.id):null;
     if(!target||!sameTarget(target,task.context)||target.pageDigest!==task.context.pageDigest||!imageAnalysisIsCurrent(project,target,task)){
      await replace(id,task.id,{status:'blocked',code:'analysis-image-stale',message:'分析目标、原图或清单已有更新，请核对后提交新要求。'});
      return false;
     }
    }
    const markUnverifiedReturn=()=>replace(id,task.id,{status:'unknown',code:unverifiedOriginalReturn,
     message:unverifiedOriginalReturnMessage,usageStatus:'unknown',startedAt:null});
    if(!originalReturnMissing(id,task,dispatchEvidenceId)){
     await markUnverifiedReturn();
     return null;
    }
    await replace(id,task.id,{status:'running',model:authorization.model,usageStatus:'unknown',startedAt:timestamp(),dispatchEvidenceId});
    if(closed)return null;
    try{
     return await subscription.dispatchAnalysis({accountId:authorization.accountId,model:authorization.model,reasoningEffort:authorization.reasoningEffort,usageRetry:task.input.usageRetry,
      projectId:id,requestId:task.id,recovering},current=>{
       if(closed)throw service.editError('服务已关闭，请重开后核对原分析。',409);
       return requestDialogueAnalysis(fetchImpl,current,task,requestOptions);
      },()=>assertMissingOriginalReturn(id,task,dispatchEvidenceId));
    }catch(error){
     const code=error.code??'subscription-unavailable';
     if(code===unverifiedOriginalReturn)await markUnverifiedReturn();
     else await replace(id,task.id,{status:dispatchLimitCodes.has(code)?'limited':'blocked',code,
      message:error.status?error.message:'订阅条件在派发前已变化，请在订阅设置重新核对。',usageStatus:'not-dispatched',startedAt:null,endedAt:timestamp()});
     return null;
    }
   }));
   if(!dispatch)return;
   const response=await dispatch.response;
   const outcome=closed?null:subscription.recordAnalysisOutcome({...response,accountId:authorization.accountId,projectId:id,requestId:task.id}).catch(()=>{});
   await service.candidateOperation(id,async()=>{
    // 永久删除与原返回保存使用同一工程锁，清除开始后只更新订阅用量。
    if(await purgeReceipt(service,id)){await outcome;return;}
    const record=await preserveReturn(id,task,response,dispatchEvidenceId);
    await outcome;
    if(!closed)await publishReturn(id,task,record);
   });
  }finally{
   release?.();
   active.delete(key);
   if(!keepWaiting){waiting.delete(key);if(!closed)onAnalysisSettled?.(id);}
   wake(id);
  }
 }
 async function revise(id,body) {
  if(!body||typeof body.operationId!=='string'||!operationIdPattern.test(body.operationId)||
   typeof body.sourceRevisionId!=='string'||!operationIdPattern.test(body.sourceRevisionId))throw service.editError('请选择要修订的分析版本。');
  return service.candidateOperation(id,async()=>{
   const project=service.current(id),versions=dialogueVersions(project),tasks=tasksOf(project);
   const source=versions.revisions.find(item=>item.id===body.sourceRevisionId);
   const original=tasks.find(task=>task.id===source?.taskId);
   if(!source||!original)throw service.editError('未找到当前工程的来源版本。',404);
   const existing=versions.revisions.find(item=>item.id===body.operationId);
   const suite=original.kind===suiteDialogueKind;
   const editDigest=suite?digest([body.baseDigest,body.result]):undefined;
   const textResult=suite?null:validatedResult(original.kind,body.result,original);
   if(existing?.kind==='manual'&&existing.parentRevisionId===source.id&&
     (suite?existing.editDigest===editDigest:isDeepStrictEqual(existing.result,textResult))){
    const draft=suite?project.suitePlanning.versions.find(plan=>plan.dialogueRevisionId===existing.id):undefined;
    return structuredClone({revision:existing,...(draft?{draft,project}:{})});
   }
   if(existing||tasks.some(task=>task.id===body.operationId))throw service.editError('此操作标识已有其他内容，请重新核对。',409);
   if(currentHead(versions,source.lineageId)!==source.id)throw service.editError('方案已有较新修订，请从当前版本继续。',409);
   const result=suite?reviseSuiteDialogue(service,project,original,source,body):textResult;
   if(!result)throw service.editError(original.kind===imageAnalysisKind?'请核对组件、文字和源图标注。':original.kind===layoutStyleKind?'请核对布局建议、配色、造型、材质与制作要求。每组最多 20 项，每项最多 2000 字。':'请填写至少一项设计建议。建议与待澄清项每组最多 20 项，每项最多 2000 字。');
   const context=source.context.projectId===id?source.context:dialogueContext(service,project,source.context.pageId);
   const revision={...source,context,id:body.operationId,parentRevisionId:source.id,kind:'manual',result,createdAt:timestamp(),...(suite?{editDigest}:{})};
   const suitePlanning=suite?applySuiteDialogue(project,original,revision):undefined;
   const saved=await service.save(id,{projectDialogue:{...project.projectDialogue,revisions:[...versions.revisions,revision],
    heads:{...versions.heads,[source.lineageId]:revision.id}},suitePlanning});
   return {revision:structuredClone(revision),...(suitePlanning?{draft:suitePlanning.draft,project:saved}:{})};
  });
 }
 async function openComponentList(id,body) {
  return service.candidateOperation(id,async()=>{
   const project=service.current(id),versions=dialogueVersions(project),snapshot=JSON.stringify(project);
   const revision=versions.revisions.find(item=>item.id===body?.revisionId);
   const task=tasksOf(project).find(item=>item.id===revision?.taskId);
   if(task?.kind!==imageAnalysisKind||task.context.projectId!==id)throw service.editError('未找到当前工程的看图分析版本。',404);
   const context=dialogueContext(service,project,body.pageId);
   if(!sameTarget(context,task.context)||context.pageDigest!==task.context.pageDigest||
    currentHead(versions,revision.lineageId)!==revision.id)throw service.editError('当前界面或分析版本已变化，请核对后继续。',409);
   const assertCurrent=()=>{
    if(service.current(id)!==project||JSON.stringify(project)!==snapshot)
     throw service.editError('工程在核对清单期间已更新，请刷新后继续。',409);
   };
   return saveImageAnalysisList({service,planning,id,project,context,revision,task,assertCurrent});
  });
 }
 async function submit(id,body) {
  if(!body||typeof body.operationId!=='string'||!operationIdPattern.test(body.operationId)||
    typeof body.pageId!=='string'||typeof body.expectedPageDigest!=='string'||typeof body.text!=='string'||
    !body.text.trim()||body.text.length>8000||body.usageRetry!==undefined&&body.usageRetry!==true||body.kind!==undefined&&!['text-analysis',imageAnalysisKind,layoutStyleKind,suiteDialogueKind,canvasAnalysisKind].includes(body.kind)||
    body.sourceRevisionId!==undefined&&(typeof body.sourceRevisionId!=='string'||!operationIdPattern.test(body.sourceRevisionId))||
    body.productionReviewId!==undefined&&(typeof body.productionReviewId!=='string'||!operationIdPattern.test(body.productionReviewId)||body.sourceRevisionId))
   throw service.editError('请核对当前界面并输入 1 至 8000 字的分析要求。');
  if(body.model!==undefined&&(typeof body.model!=='string'||!body.model.trim()||body.model.length>128)||
   body.reasoningEffort!==undefined&&(!body.model||typeof body.reasoningEffort!=='string'||!operationIdPattern.test(body.reasoningEffort))||
   body.analysisAccountId!==undefined&&(!body.model||typeof body.analysisAccountId!=='string'||!operationIdPattern.test(body.analysisAccountId)))
   throw service.editError('请选择有效的订阅分析模型和推理强度。');
  if(body.kind===canvasAnalysisKind&&(!body.canvas||!body.analysisAccountId||body.sourceRevisionId||body.referenceSelections||body.productionReviewId))
   throw service.editError('请从图版组件观察中确认订阅和识别目标。',400);
  const input={...(body.kind===canvasAnalysisKind?{canvas:body.canvas}:{}),pageId:body.pageId,expectedPageDigest:body.expectedPageDigest,text:body.text.trim(),...(body.usageRetry?{usageRetry:true}:{}),
   ...(body.model?{model:body.model}:{}),...(body.reasoningEffort?{reasoningEffort:body.reasoningEffort}:{}),...(body.analysisAccountId?{analysisAccountId:body.analysisAccountId}:{}),
   ...(body.kind===suiteDialogueKind?{suite:normalizeSuiteDialogueInput(service,body)}:{}),
   ...(Object.hasOwn(body,'expectedInterfaceVersionId')?{expectedInterfaceVersionId:body.expectedInterfaceVersionId}:{}),
   ...(Object.hasOwn(body,'referenceSelections')?{referenceSelections:normalizeDialogueSelections(service,body.referenceSelections)}:{}),
   ...(body.sourceRevisionId?{sourceRevisionId:body.sourceRevisionId}:{}),
   ...(body.productionReviewId?{productionReviewId:body.productionReviewId}:{}),
   ...(body.kind===imageAnalysisKind?{imageReferenceId:body.imageReferenceId,expectedImageSha256:body.expectedImageSha256}:{}),
   ...(body.kind===layoutStyleKind?{planning:normalizeLayoutPlanning(service,body.planning)}:{})};
  return service.candidateOperation(id,async()=>{
   const project=service.current(id),tasks=tasksOf(project);
   const previous=tasks.find(task=>task.id===body.operationId);
   if(previous){
    const accountId=await subscription.currentAccountId();
    assertOriginalExecution(id,previous,accountId);
    if(!isDeepStrictEqual(previous.input,input)||(previous.kind??'text-analysis')!==(body.kind??'text-analysis'))throw service.editError('此分析提交标识已有其他内容，请刷新后重新核对。',409);
    return {task:structuredClone(await view(id,previous,accountId))};
   }
   const versions=dialogueVersions(project);
   if(versions.revisions.some(item=>item.id===body.operationId))throw service.editError('此操作标识已有其他内容，请重新核对。',409);
   const context=dialogueContext(service,project,input.pageId);
   if(context.pageDigest!==input.expectedPageDigest||Object.hasOwn(input,'expectedInterfaceVersionId')&&context.interfaceVersionId!==input.expectedInterfaceVersionId)throw service.editError('当前界面已更新，请重新核对分析目标。',409);
   const imageSource=body.kind===imageAnalysisKind?freezeAnalysisImage(service,project,context,input):null;
   let sourceRevision;
   if(input.sourceRevisionId){
    const source=versions.revisions.find(item=>item.id===input.sourceRevisionId);
    const original=tasks.find(task=>task.id===source?.taskId);
    const matchingSource=source&&original&&(input.suite?
     original.kind===suiteDialogueKind&&suiteDialogueSourceMatches(project,input.suite,source):
     original.kind!==suiteDialogueKind&&sameTarget(context,source.context));
    if(!matchingSource||currentHead(versions,source.lineageId)!==source.id||
     (imageSource||original.kind===imageAnalysisKind)&&!isDeepStrictEqual(imageSource,original.imageSource))
     throw service.editError('来源版本或当前分析目标已变化，请重新核对后续要求。',409);
    if((original.kind===layoutStyleKind)!==(body.kind===layoutStyleKind))throw service.editError('请使用来源方案的分析类型继续。',409);
    sourceRevision={id:source.id,lineageId:source.lineageId,taskId:source.taskId,context:source.context,result:source.result,requirements:original.input.text};
   }
   const frozen=JSON.stringify(project);
   const canvasReferences=input.canvas&&await prepareCanvasAnalysis(service,canvasComponents,project,context.pageId,input.canvas);
   const workflow=input.canvas||imageSource?(await componentAnalysisRules(service.workflowRuntime)).workflow:null;
   const productionReview=input.productionReviewId?await readProductionReview(id,input.productionReviewId,context.pageId):null;
   const references=await freezeDialogueReferences(service,project,context,input.referenceSelections??[]);
   const suite=input.suite?await freezeSuiteDialogue(service,project,input.suite):undefined;
   const planning=input.planning?await freezeLayoutPlanning(service,project,context,input.planning,references):null;
   const accountId=await subscription.currentAccountId();
   if(input.analysisAccountId&&input.analysisAccountId!==accountId)
    throw service.editError('订阅账号已切换，请核对当前账号的模型后重新提交。',409);
   if(service.current(id)!==project||JSON.stringify(project)!==frozen)throw service.editError('工程在核对资料期间已更新，请重新核对分析目标及参考范围。',409);
   const previousList=imageSource?previousImageList(project,context,imageSource):null;
   const task={id:body.operationId,kind:body.kind??'text-analysis',input,context,references,...(workflow?{workflow}:{}),...(sourceRevision?{sourceRevision}:{}),
    ...(input.canvas?{canvasProgressFormat}:{}),...(canvasReferences?.length?{canvasReferences}:{}),
    ...(imageSource?{imageSource,imageAnalysisBase:imageAnalysisBase(project,context)}:{}),...(previousList?{previousImageList:previousList}:{}),
    ...(planning?{planning:planning.details}:{}),...(suite?{suite}:{}),...(productionReview?{productionReview}:{}),
    accountId,status:'queued',usageStatus:'not-dispatched',response:{...notStartedResponse},validation:{status:'not-run'},saveStatus:'saved',createdAt:timestamp()};
   await service.save(id,{projectDialogue:{...project.projectDialogue,tasks:[...tasks,task]}});
   const key=keyFor(id,task.id);
   const analysisOptions=planning?{prompt:layoutStylePrompt,images:planning.images,details:{planning:task.planning}}:suite?suiteDialogueRequest(task):undefined;
   waiting.set(key,{options:analysisOptions});
   wake(id);
   return {task:structuredClone(task)};
  });
 }
 async function classifyOriginalOutcome(id,task,project){
  if(!task)return unreadableOutcome;
  try{
   const {kind,record:original}=await readOriginalReturn(id,task),response=original?.response??task.response;
   if(kind==='invalid')return unreadableOutcome;
   const {accountId}=task;
   const awaiting=hasUnfinishedEvidence(task,'running');
   if(kind==='missing'&&awaiting)return {kind:'recognized-unknown',accountId};
   const reported=Object.keys(response?.usage??{}).length>0;
   if(!original||!awaiting){
    // 工程终态作为对账依据时，保存状态、校验结果和用量必须与原响应一致。
    if(task.saveStatus!=='saved'||!isOriginalResponse(response)||task.usageStatus!==(reported?'reported':'unknown')||
     kind==='unreadable'&&task.status!=='completed')return unreadableOutcome;
    const {result,...validation}=checkResult(service,response,task,project);
    if(task.status!==analysisTaskStatus(response,validation)||!isDeepStrictEqual(validation,task.validation)||
     !isDeepStrictEqual(result,task.result))return unreadableOutcome;
   }
   if(response.status==='unknown')return {kind:'recognized-unknown',accountId,response};
   return {kind:'original-receipt',accountId,response,savedSuccessWithoutUsage:task.status==='completed'&&!reported};
  }catch{return unreadableOutcome;}
 }
 async function readOriginalOutcomes({projectId:id,requestIds}){
  const requested=new Set(requestIds);
  let project,tasks;
  try{
   project=JSON.parse(await readFile(join(service.directory(id),'project.json'),'utf8'));
   if(project.id!==id)return new Map();
   tasks=new Map(tasksOf(project).filter(task=>requested.has(task?.id)&&task.context?.projectId===id).map(task=>[task.id,task]));
  }catch(error){
   if(error.code==='ENOENT'){
    const receipt=await purgeReceipt(service,id).catch(()=>null);
    if(receipt)return new Map(requestIds.map(requestId=>[requestId,{kind:'purged-project'}]));
   }
   return new Map();
  }
  const outcomes=new Map();
  for(const requestId of requestIds)outcomes.set(requestId,await classifyOriginalOutcome(id,tasks.get(requestId),project));
  return outcomes;
 }
  return {state,taskStates,control,wake,submit,recover,readOriginalOutcome:readOriginalOutcomes,revise,openComponentList,close(){closed=true;waiting.clear();},async references(id,sourceProjectId){return {referenceOptions:await externalDialogueReferences(service,id,sourceProjectId)};}};
}
