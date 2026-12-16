import {createHash,randomUUID} from 'node:crypto';
import {link,lstat,mkdir,realpath,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageLimit,localPath,readSource,validId} from './canvas-sources.js';
import {manifestMembers} from './canvas-batch-restyle.js';
import {readRestyleJob,repairHoldingVisual,restyleDependencies,restyleId} from './canvas-restyle.js';
import {boundRestyleWorkflow,runBoundRestyleSkill} from './batch-restyle-skill.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const samePath=(a,b)=>typeof a==='string'&&typeof b==='string'&&relative(a,b)==='';
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const imageMethods=new Set(['full_screen_generate','full_canvas_edit']);
const now=()=>new Date().toISOString();
const latestReference=record=>record.sampleStyle?.references.at(-1)??null;
const runs=record=>record.visualProduction?.runs??[];
const currentRun=record=>runs(record).find(run=>run.reference&&run.reference.id===latestReference(record)?.id)??null;
const pendingSelection=(record,referenceId)=>record.visualProduction?.pendingSelections?.[referenceId]?.at(-1);
const reviewCallId=/^[a-f0-9]{32}$/;
const hashPattern=/^[a-f0-9]{64}$/;
const currentIssue=(run,callId)=>run.issues?.filter(issue=>issue.callId===callId).at(-1)??null;
const knownVersion=(run,row,version)=>version===row.version||
 run.repairs?.some(repair=>repair.stem===row.stem&&repair.previousVersion===version);
const activeRepair=run=>run?.repairs?.find(repair=>repair.id===run.selection.id);

export function createBatchWorkbenchRestyle(service,workbench,restyles,resume){
 const fail=(message,status=409)=>service.editError(message,status);
 const live=new Map();

 function fields(input,allowed){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!allowed.includes(key)))
   throw fail('请核对整图制作的操作参数。',400);
 }
 async function verified(file,root){
  const bytes=await readSource(service,localPath(service,file.path),imageLimit,root);
  if(hash(bytes)!==file.sha256)throw fail(`「${file.path}」的文件版本已变化，请核对原工作记录。`);
  return bytes;
 }
 function referenceFor(record,referenceId){
  const reference=latestReference(record);
  if(!validId(referenceId)||reference?.id!==referenceId)throw fail('请使用最近一次明确锁定的样图及余图授权。');
  return reference;
 }
 function runFor(record,id){
  const run=runs(record).find(run=>run.id===id);
  if(!run)throw fail('未找到该批次的整图制作记录。',404);
  return run;
 }
 function activeRun(record,referenceId){
  referenceFor(record,referenceId);
  const run=currentRun(record);
  if(!run)throw fail('请在开始调用前绑定唯一的原 change-ui-style 清单。');
  if(run.repairs?.some(repair=>!repair.completed))throw fail('有尚未保存完成的单页返修确认，请恢复原确认。');
  return run;
 }

 async function members(record,job,reference,targets){
  const sourceDirectory=localPath(service,job.source_dir);
  const rows=manifestMembers(service,job,sourceDirectory);
  const allowed=reference?[...reference.remaining.items,reference.source]:record.items.flatMap(item=>item.sources.map(source=>({
   ...item.version,itemId:item.id,sourceId:source.id,path:source.path,name:item.name,businessState:item.businessState
  })));
  const specified=new Map((targets??[]).map(({stem,itemId})=>[stem,itemId]));
  if(specified.size!==(targets?.length??0)||[...specified.keys()].some(stem=>!rows.some(row=>row.stem===stem)))
   throw fail('逐页对应关系须定位原清单的每个实际页面。');
  const used=new Set(),result=[];
  for(const row of rows){
   const candidates=allowed.filter(source=>source.sha256===row.sourceSha256&&
    (!specified.has(row.stem)||specified.get(row.stem)===source.itemId));
   const pathMatches=candidates.filter(source=>samePath(source.path,row.sourcePath));
   const choices=pathMatches.length?pathMatches:candidates;
   const unique=[...new Map(choices.map(source=>[source.itemId,source])).values()];
   if(unique.length!==1||used.has(unique[0].itemId))
    throw fail(`原清单页面「${row.stem}」无法唯一对应确认范围与业务状态，请核对页面及版本。`);
   const [source]=unique;
   await verified(source,record.scope.sourceRoot);
   await verified({path:row.sourcePath,sha256:source.sha256},sourceDirectory);
   used.add(source.itemId);
   const item=job.items.find(item=>item.stem===row.stem);
   result.push({...row,source,sampleBase:source.itemId===reference?.source.itemId,kind:item.kind??null,family:item.family??null,baseStem:item.base_stem??null,
    dependencies:restyleDependencies(item)});
  }
  const byStem=new Map(result.map(row=>[row.stem.toLowerCase(),row])),checked=new Set(),visiting=new Set();
  function check(row){
   if(visiting.has(row.stem))throw fail(`「${row.stem}」的原清单依赖形成循环。`);
   if(checked.has(row.stem))return;
   visiting.add(row.stem);
   for(const dependency of row.dependencies){
    if(!byStem.has(dependency))throw fail(`「${row.stem}」的实际底图「${dependency}」须登记在同一原清单。`);
    check(byStem.get(dependency));
   }
   visiting.delete(row.stem);
   checked.add(row.stem);
  }
  for(const row of result)check(row);
  if(reference?.remaining.items.some(source=>!used.has(source.itemId)))throw fail('原清单须覆盖已冻结的全部余图，单页与整批沿用同一清单。');
  const support=result.find(row=>row.sampleBase);
  if(support&&(support.dependencies.length||!result.some(row=>row.dependencies.includes(support.stem.toLowerCase()))))
   throw fail('样图只作为同一原清单的实际依赖底图接入。');
  return result;
 }

 function validateCurrent(run,job){
  const {reference,rows}=run;
  const style=job.style_ref;
  if(!samePath(style?.path,reference.pinnedPath)||style.sha256!==reference.image.sha256)
   throw fail('原清单须引用实际锁定的样图文件和 SHA-256。');
  if(job.decisions.target!=='keep'||job.decisions.layout!=='in_place'||job.decisions.language!=='original')
   throw fail('本次换风格授权使用原图画幅、结构和语言，请核对原清单制作决策。');
  const limit=job.budget?.batch_limit,pageLimit=job.budget?.page_limit;
  const charged=job.calls.filter(call=>imageMethods.has(call.method));
  if(!Number.isInteger(limit)||limit<1||limit>reference.remaining.limit||
   !Number.isInteger(pageLimit)||pageLimit<1||pageLimit>3||charged.length>limit)
   throw fail('原清单的总额度或逐页额度超出本次余图授权。');
  const byStem=new Map(rows.map(row=>[row.stem,row]));
  for(const item of job.items){
   const row=byStem.get(item.stem),versionLimit=item.versions?.[item.requirement_version]?.limit;
   if(!row||row.version!==item.requirement_version||row.sourceSha256!==item.source?.sha256||!samePath(row.sourcePath,item.source.path)||
    row.baseStem!==(item.base_stem??null)||row.kind!==(item.kind??null)||row.family!==(item.family??null)||
    !isDeepStrictEqual(row.dependencies,restyleDependencies(item))||!Number.isInteger(versionLimit)||versionLimit<1||versionLimit>pageLimit||
    charged.filter(call=>call.item_id===row.stem&&call.version===row.version).length>versionLimit)
    throw fail(`原清单「${item.stem}」的范围、需求版本、依赖或额度已变化，请核对原授权。`);
  }
  if(job.items.length!==rows.length||new Set(job.items.map(item=>item.stem)).size!==rows.length||
   new Set(job.calls.map(call=>call.id)).size!==job.calls.length||
   job.calls.some(call=>{
    const row=byStem.get(call.item_id);
    return !row||!reviewCallId.test(call.id??'')||!knownVersion(run,row,call.version)||
     (row.sampleBase?(call.method!=='exact_copy'||call.images?.edit_object?.sha256!==reference.image.sha256||
      !samePath(call.images?.edit_object?.path,reference.pinnedPath)):!imageMethods.has(call.method))||
     !(Date.parse(call.created_at)>=Math.max(Date.parse(reference.confirmedAt),Date.parse(run.boundAt)))||
     call.inputs?.source?.sha256!==row.sourceSha256||!samePath(call.inputs?.source?.path,row.sourcePath)||
     call.inputs?.style_ref?.sha256!==style.sha256||!samePath(call.inputs?.style_ref?.path,style.path);
   }))throw fail('原清单的页面或调用记录与本次已确认余图版本不符。');
  if(run.contract&&!isDeepStrictEqual(run.contract,contract(job)))throw fail('原清单的制作目录、布局或额度已变化，请核对本次批准。');
  return charged.length;
 }
 function contract(job){
  return {sourceDirectory:job.source_dir,outputDirectory:job.output_dir,candidateDirectory:job.candidate_dir,
   promptDirectory:job.prompt_dir,recursive:job.recursive??false,budget:job.budget,decisions:job.decisions};
 }
 async function useManifest(record,run){
  const job=await readRestyleJob(service,run.manifestPath);
  if(run.reference){
   validateCurrent(run,job);
   await verified({path:run.reference.pinnedPath,sha256:run.reference.image.sha256},dirname(record.recordPath));
  }
  return job;
 }
 function currentAdoption(record,itemId){
  const id=record.resume?.visuals[itemId];
  return record.resume?.entries.find(entry=>entry.id===id)??null;
 }
 function affectedResults(record,itemId,sha256){
  const previous=currentAdoption(record,itemId);
  const selected=Object.values(record.resume?.visuals??{});
  const entries=record.resume?.entries??[];
  const pages=[],lists=[],shares=[];
  if(!previous||previous.artifact.sha256===sha256)return {pages,lists,shares};
  const queue=[previous.id],visited=new Set(queue);
  for(const basisId of queue){
   for(const entry of entries){
    if(entry.kind==='list'&&entry.basisId===basisId)
     lists.push({id:entry.id,itemId:entry.itemId,basisId,sha256:entry.artifact.sha256});
    if(entry.kind!=='visual'||visited.has(entry.id)||!selected.includes(entry.id)||
     !entry.adoption?.dependencies?.some(dependency=>dependency.adoptionId===basisId))continue;
    visited.add(entry.id);queue.push(entry.id);
    pages.push({id:entry.id,itemId:entry.itemId,basisId,sha256:entry.artifact.sha256});
   }
  }
  for(const share of record.visualProduction?.shares??[]){
   const states=share.states.filter(state=>state.adoptionId&&visited.has(state.adoptionId));
   if(states.length)shares.push({id:share.id,states});
  }
  return {previousAdoptionId:previous.id,pages,lists,shares};
 }
 function repairImpact(record,run,job,row){
  const closure=new Set([row.stem.toLowerCase()]);
  for(const stem of closure)for(const dependent of run.rows){
   if(dependent.dependencies.includes(stem))closure.add(dependent.stem.toLowerCase());
  }
  const dependents=run.rows.filter(other=>other!==row&&closure.has(other.stem.toLowerCase())).map(other=>{
   const {status,active_call,output}=job.items.find(item=>item.stem===other.stem);
   const {itemId,name,businessState}=other.source;
   const adopted=currentAdoption(record,itemId);
   return {itemId,name,businessState,stem:other.stem,status,activeCall:active_call??null,
    outputSha256:output?.sha256??null,adoptionId:adopted?.id??null};
  });
  const impact=affectedResults(record,row.source.itemId,null);
  const origins=new Set([impact.previousAdoptionId,...impact.pages.map(page=>page.id),...dependents.map(page=>page.adoptionId)].filter(Boolean));
  const restorations=(record.pageRestorations??[]).flatMap(page=>page.versions.filter(version=>origins.has(version.source.versionId))
   .map(version=>({itemId:page.itemId,id:version.id,confirmed:page.confirmedVersionId===version.id})));
  return {dependents,impact:{...impact,restorations}};
 }
 async function evidence(row,run,job){
  return restyles.sampleEvidence({recordPath:run.manifestPath,stem:row.stem,sourceSha256:row.sourceSha256,loaded:job});
 }
 async function pageResult(record,row,run,job,tasks){
  const item=job.items.find(item=>item.stem===row.stem);
  const adoption=currentAdoption(record,row.source.itemId);
  const adopted=adoption?{id:adoption.id,artifact:adoption.artifact,confirmation:adoption.confirmation??null,adoption:adoption.adoption??null}:null;
  const waitingFor=row.dependencies.flatMap(stem=>{
   const base=run.rows.find(row=>row.stem.toLowerCase()===stem);
   const current=job.items.find(item=>item.stem===base.stem);
   const adopted=currentAdoption(record,base.source.itemId);
   return current?.status==='accepted'&&adopted&&current.output?.sha256===adopted.artifact.sha256&&!repairHoldingVisual(record,adopted.id)?[]:
    [{itemId:base.source.itemId,stem:base.stem}];
  });
  let candidates=[],calls=[],error;
  try{
   const info=await evidence(row,run,job);
   calls=info.calls.map(({plan,...call})=>call);
   candidates=calls.filter(call=>call.image).map(call=>{
    const issue=currentIssue(run,call.id);
    return {callId:call.id,sha256:call.image.sha256,image:call.image,sequence:call.sequence,createdAt:call.createdAt??null,status:call.status,reason:call.reason,
     issue,warning:call.issue??null,files:call.files??null,
     dependencies:Object.entries(call.dependencies??{}).map(([stem,file])=>({stem,sha256:file.sha256,
      itemId:run.rows.find(base=>base.stem.toLowerCase()===stem.toLowerCase())?.source.itemId})),
     imageUrl:`/api/batch-workbench/${record.id}/restyle/${run.id}/images/${call.id}`,
     canAdopt:!!call.files&&!['taste','authorization'].includes(issue?.kind),
     ...(call.files?{impact:affectedResults(record,row.source.itemId,call.image.sha256)}:{})};
   });
  }catch(cause){error=cause.message;}
  const task=tasks.find(task=>task.stem===row.stem);
  return {...row,status:item?.status??'pending',activeCall:item?.active_call??null,reason:error??item?.blocked_reason??null,
   ready:waitingFor.length&&!['recover_call','review_output','sync_components','promote'].includes(task?.phase)?null:task?.phase??null,
   waitingFor,calls,candidates,adopted};
 }
 async function inspect(record){
  const reference=latestReference(record),active=currentRun(record),history=[];
  let production=null;
  for(const run of runs(record)){
   const result={...run,limit:run.reference?.remaining.limit??null,used:null};
   try{
    const job=await useManifest(record,run);
    result.used=job.calls.filter(call=>imageMethods.has(call.method)).length;
    result.originalStyle=job.style_ref;
    const tasks=run===active?await ready(run).catch(error=>{result.schedulingIssue=error.message;return [];}):[];
    result.rows=await Promise.all(run.rows.map(row=>pageResult(record,row,run,job,tasks)));
   }catch(error){result.error=error.message;}
   if(run===active)production=result;
   else history.push(result);
  }
  const request=record.chatExecution?.findLast(value=>value.kind==='visuals'&&value.approvalId===reference?.id);
  const execution=request?{status:request.status,requestId:request.requestId,reason:request.reason,afterAdoptionId:request.afterAdoptionId,
   selectionId:request.scope?.selectionId}:null;
  const nextAfterAdoptionId=production?.adoptions?.findLast(adoption=>readyAfterAdoption(production,adoption).length)?.id??null;
  const binding=reference?.remaining.limit>0?await boundRestyleWorkflow(service,active?active.workflow:reference.workflow)
   .catch(error=>({workflowIssue:error.message})):{};
  return {...binding,batchId:record.id,reference,production,history,execution,nextAfterAdoptionId,workingDirectory:record.workingDirectory,
   selection:production?.selection??pendingSelection(record,reference?.id)??null,
   shares:record.visualProduction?.shares??[],stage:reference&&!reference.remaining.items.length?'sample-complete':
    production?.selection.finishAtVisuals&&production.selection.itemIds.every(id=>production.rows.some(row=>row.source.itemId===id&&
     row.adopted?.adoption?.runId===production.id&&row.adopted.adoption.callId===row.activeCall))?'visuals-complete':'visual-review'};
 }
 async function bind(id,input){
  fields(input,['referenceId','manifestPath','mode','targets']);
  const {referenceId,mode='current',targets}=input;
  if(!['current','reuse'].includes(mode)||mode==='reuse'&&referenceId!==undefined||targets!==undefined&&
   (!Array.isArray(targets)||targets.some(target=>typeof target?.stem!=='string'||!validId(target.itemId))))
   throw fail('请选择本轮制作或已有清单，并核对每张源图。',400);
  const manifestPath=await realpath(localPath(service,input.manifestPath)).catch(()=>null);
  if(!manifestPath)throw fail('请核对原 change-ui-style 清单位置。');
  return inspect(await workbench.updateWorkflow(id,async record=>{
   const reference=mode==='current'?referenceFor(record,referenceId):null;
   if(reference&&!reference.remaining.items.length)throw fail('本次授权在样图阶段交付。');
   if(reference&&reference.remaining.limit===0)throw fail('本次风格范围的新增生图额度为零。请选择采用已有审核成果。');
   const existing=runs(record).find(run=>reference?run.reference?.id===reference.id:!run.reference&&samePath(run.manifestPath,manifestPath));
   if(existing){
    if(!samePath(existing.manifestPath,manifestPath))throw fail('该余图授权已绑定另一份原清单，请沿原记录继续。');
    return false;
   }
   if(runs(record).some(run=>samePath(run.manifestPath,manifestPath)))throw fail('原清单已绑定到批次的另一确认版本，请保留原工作记录。');
   const job=await readRestyleJob(service,manifestPath);
   if(reference&&job.calls.length)throw fail('本次余图须在原清单首个调用前绑定。已有结果可按原记录接续。');
   const rows=await members(record,job,reference,targets);
   const run={id:reference?.id??restyleId(['restyle-reuse',record.id,manifestPath]),reference,manifestPath,rows,boundAt:now(),
    ...(reference?{workflow:(await boundRestyleWorkflow(service,reference.workflow)).workflow,contract:contract(job),selection:pendingSelection(record,reference.id)?{
     ...pendingSelection(record,reference.id)
    }:{id:reference.id,itemIds:reference.remaining.items.map(item=>item.itemId),finishAtVisuals:false}}:{})};
   if(reference)await useManifest(record,run);
   (record.visualProduction??={runs:[],shares:[]}).runs.push(run);
   return true;
  }));
 }
 async function select(id,input){
  fields(input,['referenceId','operationId','itemIds','finishAtVisuals','projectId']);
  const {operationId,finishAtVisuals=false}=input;
  if(!validId(operationId)||typeof finishAtVisuals!=='boolean')throw fail('请确认单页或整批的交付范围。',400);
  return inspect(await workbench.updateWorkflow(id,async record=>{
   const projectInput=input.projectId!==undefined;
   const reference=referenceFor(record,input.referenceId);
   const run=projectInput?currentRun(record):activeRun(record,input.referenceId),allowed=reference.remaining.items.map(item=>item.itemId);
   if(run?.repairs?.some(repair=>!repair.completed))throw fail('有尚未保存完成的单页返修确认，请恢复原确认。');
   const itemIds=input.itemIds??allowed;
   if(!Array.isArray(itemIds)||!itemIds.length||new Set(itemIds).size!==itemIds.length||itemIds.some(id=>!allowed.includes(id)))
    throw fail('只能选择余图授权中已冻结的页面。');
   const selection={id:operationId,itemIds,finishAtVisuals,...(projectInput?{projectId:input.projectId}:{})};
   const previous=[...(record.visualProduction?.pendingSelections?.[reference.id]??[]),...(run?.selections??[])]
    .find(row=>row.id===operationId)??(run?.selection.id===operationId?run.selection:null);
   const resumeRepair=previous&&run?.repairs?.some(repair=>repair.id===previous.id&&repair.completed);
   if(projectInput&&record.projectStyleSample?.projectId!==input.projectId&&!resumeRepair)throw fail('仅可由原工程保存此批次的整图范围。');
   if(previous){
    if(!isDeepStrictEqual(selection,previous))throw fail('同一选择标识已对应另一范围。');
    if(!resumeRepair||run.selection.id===operationId)return false;
   }
   if(projectInput&&!reference.remaining.limit)throw fail('此样图范围已确认零调用，请选择采用已有正式稿。');
   if(record.chatExecution?.some(request=>request.approvalId===reference.id&&['sending','accepted','running','unknown'].includes(request.status)))
    throw fail('已有原请求正在执行或等待核对，请继续原请求。');
   if(run&&(await useManifest(record,run)).calls.some(call=>call.status==='submitted'))
    throw fail('请先核对原调用，再更换整图制作范围。');
   if(run){
    if(!previous)(run.selections??=[]).push(selection);
    run.selection=previous??selection;
   }else{
    const store=record.visualProduction??={runs:[],shares:[]};
    const pending=(store.pendingSelections??={});
    (pending[reference.id]??=[]).push(selection);
   }
   return true;
  }));
 }
 async function originalCall(run,job,callId){
  if(!reviewCallId.test(callId??''))throw fail('请提供原清单中的调用 ID。',400);
  const matches=job.calls.filter(call=>call.id===callId);
  const call=matches[0],row=run.rows.find(row=>row.stem===call?.item_id);
  if(matches.length!==1||!row||!knownVersion(run,row,call.version)||call.inputs?.source?.sha256!==row.sourceSha256||
   !samePath(call.inputs?.source?.path,row.sourcePath)||
   run.reference&&(call.inputs?.style_ref?.sha256!==run.reference.image.sha256||!samePath(call.inputs?.style_ref?.path,run.reference.pinnedPath)))
   throw fail('请先核对该结果所属的原清单、页面、需求版本与调用。');
  const candidateDirectory=run.contract?.candidateDirectory??job.candidate_dir;
  if(!samePath(candidateDirectory,job.candidate_dir))throw fail('原清单的候选目录已变化。');
  await restyles.callSnapshot({call,stem:row.stem,version:call.version,source:call.inputs.source,
   reference:call.inputs.style_ref,candidateDirectory});
  return {call,row};
 }
 async function ready(run){
  return JSON.parse(await runBoundRestyleSkill(service,run.workflow,'ready',run.manifestPath)).ready;
 }
 async function adoptedDependencies(record,run,job,row){
  const dependencies=job.items.filter(item=>row.dependencies.includes(item.stem.toLowerCase()));
  for(const base of dependencies){
   const member=run.rows.find(item=>item.stem===base.stem);
   const activeId=record.resume?.visuals[member.source.itemId],entry=record.resume?.entries.find(entry=>entry.id===activeId);
   if(base.status!=='accepted'||!base.output||!entry||entry.artifact.sha256!==base.output.sha256||repairHoldingVisual(record,entry.id))
    throw fail(`「${row.stem}」等待实际底图「${base.stem}」正式晋级和采用。`);
   await restyles.verifyHistorical({recordPath:run.manifestPath,job,item:base});
   await verified(entry.artifact);
  }
 }
 async function begin(id,input){
  fields(input,['referenceId','selectionId','itemId','operationId','plan','inFlightCallIds','coordinatorLease']);
  const {operationId,plan,inFlightCallIds=[],coordinatorLease}=input;
  const planKeys=['route','method','tool','edit_object','scope','base_compatibility','diagnosis','substantive_change'];
  if(!validId(operationId)||!validId(input.itemId)||!plan||Array.isArray(plan)||
   Object.keys(plan).some(key=>!planKeys.includes(key))||!imageMethods.has(plan.method)||
   planKeys.slice(0,6).some(key=>!text(plan[key],key==='edit_object'?4096:10000))||
   !Array.isArray(inFlightCallIds)||new Set(inFlightCallIds).size!==inFlightCallIds.length||inFlightCallIds.some(id=>!reviewCallId.test(id))||
   coordinatorLease!==undefined&&!validId(coordinatorLease))
   throw fail('请按原 skill 提供本页唯一编辑对象、路线、范围和调用标识。',400);
  let dispatch;
  const record=await workbench.updateWorkflow(id,async record=>{
   const run=activeRun(record,input.referenceId),job=await useManifest(record,run);
   const row=run.rows.find(row=>row.source.itemId===input.itemId);
   if(!row)throw fail('本页不在确认范围内。');
   const registeredPlan={...plan,edit_object:localPath(service,plan.edit_object),layerscene_operation_id:operationId,
    layerscene_selection_id:input.selectionId};
   const old=job.calls.find(call=>call.plan?.layerscene_operation_id===operationId);
   if(old){
    if(old.item_id!==row.stem||!isDeepStrictEqual(registeredPlan,old.plan))throw fail('同一调用指令对应另一原页或制作计划。');
    dispatch={callId:old.id,maySubmit:false};
    return false;
   }
   if(run.selection.id!==input.selectionId||!run.selection.itemIds.includes(input.itemId))
    throw fail('本页未纳入当前单页或整批制作范围。');
   const repair=activeRepair(run);
   if(run.repairs?.some(value=>value.formal&&value.stem===row.stem&&row.version==='repair-'+value.id)&&!repair)
    throw fail('请恢复此页已经确认的原返修范围。');
   if(repair&&job.calls.filter(call=>call.plan?.layerscene_selection_id===repair.id).length>=repair.callLimit)
    throw fail('本页已达到本次确认的返修额度。');
   const submitted=job.calls.filter(call=>call.status==='submitted');
   const owned=live.get(run.manifestPath);
   const allowed=call=>{
    const claim=owned?.get(call.id);
    return coordinatorLease&&inFlightCallIds.includes(call.id)&&claim?.coordinatorLease===coordinatorLease&&claim.selectionId===input.selectionId;
   };
   if(submitted.some(call=>!allowed(call)))
    throw fail('旧调用尚未回接。请根据原清单和调用 ID 先核对工具结果。');
   for(const oldRun of runs(record).filter(oldRun=>oldRun!==run&&oldRun.reference)){
    const earlier=await readRestyleJob(service,oldRun.manifestPath);
    if(earlier.calls.some(call=>call.status==='submitted'))throw fail('旧确认版本仍有未回接调用，请先核对原请求。');
   }
   await verified(row.source,record.scope.sourceRoot);
   await verified({path:row.sourcePath,sha256:row.sourceSha256},localPath(service,job.source_dir));
   await adoptedDependencies(record,run,job,row);
   const tasks=await ready(run);
   const scope=new Set(run.rows.filter(member=>run.selection.itemIds.includes(member.source.itemId)).map(member=>member.stem));
   const waiting=tasks.find(task=>scope.has(task.stem)&&['review_output','sync_components','promote'].includes(task.phase)&&
    !['taste','authorization'].includes(currentIssue(run,task.active_call)?.kind));
   if(waiting)throw fail(`「${waiting.stem}」已有候选，请先完成原审查或晋级。`);
   const task=tasks.find(task=>task.stem===row.stem);
   const item=job.items.find(item=>item.stem===row.stem),active=job.calls.find(call=>call.id===item.active_call);
   const diagnosed=task?.phase==='diagnose'&&text(plan.diagnosis,10000)&&text(plan.substantive_change,10000);
   const retryFailed=item.status==='blocked'&&active?.status==='failed'&&!!active.resolution_note;
   if(task?.phase!=='generate'&&!diagnosed&&!retryFailed)throw fail(task?.phase==='budget_exhausted'?'本次已到原清单批准额度。':
    task?.phase==='diagnose'?'已经触发原 skill 止损，请先核对具体原因与实质变化。':'本页还没有达到原 skill 的生成条件。');
   if(active?.status==='needs_repair'){
    const issue=currentIssue(run,active.id);
    if(issue?.kind!=='specific'||issue.defect!==active.review?.defect||
     !['semantic_repair','geometric_fix'].includes(plan.route)||!samePath(plan.edit_object,active.result?.path))
     throw fail('请先核对原候选和可定向修复的实际缺陷，审美和额度问题待明确处理。');
    await verified(active.result);
   }else if(repair?.formal){
    if(!['semantic_repair','geometric_fix'].includes(plan.route)||!samePath(plan.edit_object,repair.image.path))
     throw fail('请按本页返修确认使用该版原候选和定向返修路线。');
    await verified(repair.image);
   }else if(['semantic_repair','geometric_fix'].includes(plan.route))throw fail('定向返修须关联已复核的原候选。');
   const directory=dirname(record.recordPath),path=join(directory,`${operationId}-restyle-plan.json`);
   let raw;
   try{
    await writeFile(path,JSON.stringify(registeredPlan),{flag:'wx'});
    raw=await runBoundRestyleSkill(service,run.workflow,'begin',run.manifestPath,'--stem',row.stem,'--plan',path);
   }finally{await rm(path,{force:true}).catch(()=>{});}
   const call=JSON.parse(raw);
   const updated=await useManifest(record,run);
   await originalCall(run,updated,call.id);
   if(!live.has(run.manifestPath))live.set(run.manifestPath,new Map());
   const lease=submitted.length?coordinatorLease:randomUUID();
   live.get(run.manifestPath).set(call.id,{selectionId:input.selectionId,coordinatorLease:lease});
   dispatch={callId:call.id,maySubmit:true,stem:call.item_id,snapshot:call.snapshot,images:call.images,
    plan:call.plan,promptText:call.prompt_text,coordinatorLease:lease};
   return false;
  });
  return {...await inspect(record),dispatch};
 }
 async function repairPlan(record,input){
  const {runId,itemId,callId,sha256,callLimit}=input,run=currentRun(record);
  if(!run||run.id!==runId)throw fail('请在已有制作授权的工作台核对当前候选。');
  const pending=run.repairs?.find(repair=>repair.id===input.operationId);
  if(pending){
   if(!isDeepStrictEqual(pending.input,input))throw fail('此返修确认已对应另一图版、页面或额度。');
   return pending.plan;
  }
  if(run.repairs?.some(repair=>!repair.completed)||
   record.chatExecution?.some(entry=>entry.kind==='visuals'&&entry.approvalId===run.id&&['sending','accepted','running','unknown'].includes(entry.status)))
   throw fail('请先核对原在途请求，再确认本页返修。');
  const job=await useManifest(record,run);
  const {call,row}=await originalCall(run,job,callId);
  const item=job.items.find(item=>item.stem===row.stem),formal=item.status==='accepted'&&call.status==='accepted';
  if(row.source.itemId!==itemId||row.sampleBase||!run.reference.remaining.items.some(item=>item.itemId===itemId)||
   call.id!==item.active_call||call.result?.sha256!==sha256||
   !formal&&(call.status!=='needs_repair'||!text(call.review?.defect,200)))
   throw fail('请核对本页当前正式稿或已有具体失败审查的候选。');
  if(job.calls.some(call=>call.status==='submitted'))throw fail('请先核对原调用结果。');
  const totalLeft=job.budget.batch_limit-job.calls.filter(call=>imageMethods.has(call.method)).length;
  const pageLeft=formal?job.budget.page_limit:item.versions[row.version].limit-
   job.calls.filter(call=>call.item_id===row.stem&&call.version===row.version&&imageMethods.has(call.method)).length;
  if(!Number.isInteger(callLimit)||callLimit<1||callLimit>Math.min(totalLeft,pageLeft))
   throw fail('本页返修次数须在仍可用的原授权额度内。');
  const review=(await evidence(row,run,job)).calls.find(value=>value.id===callId);
  if(!review?.image||formal&&!review.files)throw fail('原候选或正式晋级证据待核对。');
  const {path,sha256:imageSha}=call.result;
  return {runId,itemId,callId,sha256,stem:row.stem,previousVersion:row.version,formal,
   image:{path,sha256:imageSha},reference:{id:run.reference.id,sha256:run.reference.image.sha256,name:run.reference.source.name},
   ...(formal?repairImpact(record,run,job,row):{defect:call.review.defect})};
 }

 async function repair(id,input,expected){
  await workbench.updateWorkflow(id,async record=>{
   const plan=await repairPlan(record,input),run=runFor(record,plan.runId);
   if(!isDeepStrictEqual(plan,expected))throw fail('原候选、图版或额度已变化，请重新核对。');
   if(run.repairs?.some(repair=>repair.id===input.operationId))return false;
   const {callLimit,note,operationId,projectId}=input;
   (run.repairs??=[]).push({...plan,input,plan,id:operationId,callLimit,note,projectId});
   return true;
  });
  return workbench.updateWorkflow(id,async record=>{
   const run=runFor(record,expected.runId),repair=run.repairs.find(repair=>repair.id===input.operationId);
   if(repair.completed)return false;
   const row=run.rows.find(row=>row.stem===repair.stem),{manifestPath}=run;
   if(repair.formal){
    let job=await readRestyleJob(service,manifestPath),item=job.items.find(item=>item.stem===row.stem);
    const version='repair-'+repair.id;
    if(item.requirement_version!==version){
     if(item.requirement_version!==repair.previousVersion)throw fail('返修处理中原清单的需求版本已变化。');
     if(item.status==='accepted'){
      if(item.active_call!==repair.callId||item.output?.sha256!==repair.sha256)throw fail('原正式稿已变化，请重新核对。');
      const {dependents,impact}=repairImpact(record,run,job,row);
      if(job.calls.some(call=>call.status==='submitted')||
       !isDeepStrictEqual(dependents,repair.dependents??[])||repair.impact&&!isDeepStrictEqual(impact,repair.impact))
       throw fail('底图的依赖或旧成果已变化，请重新核对当前范围。');
      await runBoundRestyleSkill(service,run.workflow,'reopen',manifestPath,'--stem',row.stem,...(dependents.length?['--cascade']:[]));
     }else if(item.status!=='prompt_ready'||item.active_call||item.output?.sha256){
      throw fail('原清单未处于本次返修可恢复的状态。');
     }
     await runBoundRestyleSkill(service,run.workflow,'new-version',manifestPath,'--stem',row.stem,'--version',version,
      '--limit',String(repair.callLimit),'--authorization',repair.note);
     job=await readRestyleJob(service,manifestPath);
     item=job.items.find(item=>item.stem===row.stem);
    }
    if(item.requirement_version!==version||item.versions[version]?.limit!==repair.callLimit)
     throw fail('原清单未保存本次已确认的返修版次。');
    row.version=version;
    await useManifest(record,run);
   }else{
    const job=await useManifest(record,run);
    const {call}=await originalCall(run,job,repair.callId);
    if(call.status!=='needs_repair'||call.review.defect!==repair.defect||
     job.items.find(item=>item.stem===row.stem)?.active_call!==call.id)
     throw fail('已核对的失败候选状态已变化，请重新确认。');
    (run.issues??=[]).push({kind:'specific',callId:repair.callId,defect:repair.defect,note:repair.note,actor:'user',recordedAt:now()});
   }
   const selection={id:repair.id,itemIds:[repair.itemId],finishAtVisuals:false,projectId:repair.projectId};
   (run.selections??=[]).push(selection);
   run.selection=selection;
   repair.completed=true;
   return true;
  });
 }
 async function recover(id,input){
  fields(input,['runId','callId','resultPath','handle','resolution','note']);
  const {callId,resultPath,handle,resolution,note}=input;
  if(!validId(input.runId)||resolution!==undefined&&(!['failed','unrecoverable'].includes(resolution)||!text(note,4000)||resultPath!==undefined)||
   handle!==undefined&&!text(handle,500)||note!==undefined&&!text(note,4000))
   throw fail('请提供原调用的真实结果、句柄或查核依据。',400);
  let recovery;
  const record=await workbench.updateWorkflow(id,async record=>{
   const run=runFor(record,input.runId),job=await readRestyleJob(service,run.manifestPath);
   const {call,row}=await originalCall(run,job,callId);
   if(!run.reference&&(resultPath!==undefined||handle!==undefined||resolution!==undefined||note!==undefined))
    throw fail('已有制作沿原 skill 处理回执，工作台可核对原调用。');
   if(run.reference&&!samePath(call.raw_path,join(run.contract.candidateDirectory,'calls',callId,'raw.png')))
    throw fail('原调用的返回文件位置已变化，请核对原清单。');
   const args=['--call-id',callId];
   if(resultPath!==undefined)args.push('--result',localPath(service,resultPath));
   if(handle!==undefined)args.push('--handle',handle);
   if(resolution!==undefined)args.push('--resolution',resolution);
   if(note!==undefined)args.push('--note',note);
   if(run.reference)await runBoundRestyleSkill(service,run.workflow,'recover',run.manifestPath,...args);
   const updated=run.reference?await readRestyleJob(service,run.manifestPath):job;
   const original=updated.calls.find(entry=>entry.id===call.id);
   if(original.status!=='submitted')live.get(run.manifestPath)?.delete(callId);
   recovery={itemId:row.source.itemId,call:{id:callId,handle:original.handle??null,snapshot:original.snapshot,
    result:original.result??null},status:original.status,
    reason:original.resolution_note??(original.status==='submitted'?'请核对这次原工具调用是否已有返回。':null)};
   return false;
  });
  return {...await inspect(record),recovery};
 }
 async function reuseBase(id,input){
  fields(input,['referenceId','confirmed','note']);
  if(input.confirmed!==true||!text(input.note,4000))throw fail('请核对样图作为底图时的状态与未变化区域，并明确确认原样复用。',400);
  return inspect(await workbench.updateWorkflow(id,async record=>{
   const run=activeRun(record,input.referenceId),job=await useManifest(record,run);
   const row=run.rows.find(row=>row.sampleBase);
   if(!row)throw fail('本轮原清单没有使用样图作为底图的页面。');
   const prior=job.calls.find(call=>call.item_id===row.stem);
   if(prior){
    if(prior.status==='submitted')throw fail('请先按原调用标识核对样图副本。');
    return false;
   }
   await verified(row.source,record.scope.sourceRoot);
   await runBoundRestyleSkill(service,run.workflow,'copy-final',run.manifestPath,'--stem',row.stem,'--source',run.reference.pinnedPath,
    '--authorization','用户在整图工作台确认原样复用锁定样图作为底图','--review-note',input.note.trim());
   return false;
  }));
 }
 async function issue(id,input){
  fields(input,['runId','callId','kind','defect','note']);
  const {kind,defect,note}=input;
  if(!['specific','taste','authorization'].includes(kind)||!text(note,4000)||kind==='specific'&&!text(defect,200))
   throw fail('请定位实际候选并记录具体缺陷、审美决策或额外授权事项。',400);
  return inspect(await workbench.updateWorkflow(id,async record=>{
   const run=runFor(record,input.runId),job=await useManifest(record,run);
   const {call}=await originalCall(run,job,input.callId);
   if(!call.result)throw fail('该调用尚无可核对的原候选。');
   await verified(call.result);
   if(kind==='specific'&&(call.status!=='needs_repair'||defect!==call.review?.defect))
    throw fail('具体缺陷须与原 skill 的本版失败审查一致。');
   const original={callId:call.id,kind,defect:kind==='specific'?defect:null,note:note.trim()};
   const previous=currentIssue(run,call.id);
   if(previous&&Object.entries(original).every(([key,value])=>previous[key]===value))return false;
   (run.issues??=[]).push({...original,recordedAt:now()});
   return true;
  }));
 }
 async function pinFile(directory,filename,file){
  const path=join(directory,filename),bytes=await verified(file);
  await mkdir(directory,{recursive:true});
  if(!(await lstat(directory)).isDirectory()||!samePath(await realpath(directory),directory))throw fail('整图版本的工作目录暂不可用。');
  const temporary=join(directory,`${randomUUID()}.tmp`);
  try{
   await writeFile(temporary,bytes,{flag:'wx'});
   await link(temporary,path);
  }
  catch(error){
   if(error.code!=='EEXIST')throw error;
   await verified({path,sha256:file.sha256},directory);
  }finally{await rm(temporary,{force:true}).catch(()=>{});}
  return {path,sha256:file.sha256,byteLength:bytes.length};
 }
 async function adopt(id,input){
  fields(input,['runId','operationId','choices']);
  const {operationId,choices}=input;
  if(!validId(operationId)||!Array.isArray(choices)||!choices.length||choices.some(choice=>
   !validId(choice?.itemId)||!reviewCallId.test(choice.callId??'')||!hashPattern.test(choice.sha256??'')||
   choice.expectedAdoptionId!==null&&!validId(choice.expectedAdoptionId))||new Set(choices.map(choice=>choice.itemId)).size!==choices.length)
   throw fail('请逐项核对要采用的正式图、当前采用版和文件摘要。',400);
  let adoption;
  const record=await workbench.updateWorkflow(id,async record=>{
   const run=runFor(record,input.runId),previous=run.adoptions?.find(adoption=>adoption.id===operationId);
   if(previous){
    if(!isDeepStrictEqual(previous.choices,choices))throw fail('该确认标识已对应另一组采用版本。');
    adoption={...previous,entries:previous.entryIds.map(id=>record.resume.entries.find(entry=>entry.id===id))};
    return false;
   }
   const job=await useManifest(record,run),picks=[];
   for(const choice of choices){
    const {call,row}=await originalCall(run,job,choice.callId);
    const current=currentAdoption(record,choice.itemId);
    if(row.source.itemId!==choice.itemId||(current?.id??null)!==choice.expectedAdoptionId)
     throw fail('当前采用版发生变化，请刷新并重新核对原图与候选。');
    const verifiedCall=(await evidence(row,run,job)).calls.find(entry=>entry.id===call.id);
    if(!verifiedCall?.files||verifiedCall.image.sha256!==choice.sha256)
     throw fail('请先核对原 skill 的正式 PNG、同名组件记录及验收报告。');
    const issue=currentIssue(run,call.id);
    if(['taste','authorization'].includes(issue?.kind))throw fail('请先处理这版整体视觉稿的待决事项。');
    await verified(row.source,record.scope.sourceRoot);
    const visualId=restyleId([record.id,run.id,row.source.itemId,call.id,choice.sha256]);
    const impact=affectedResults(record,choice.itemId,choice.sha256);
    picks.push({choice,call,row,verifiedCall,visualId,impact});
   }
   const entries=[];
   for(const pick of picks){
    const {choice,call,row,verifiedCall,visualId,impact}=pick;
    const dependencies=[];
    for(const [stem,file] of Object.entries(call.inputs.dependencies??{})){
     const base=run.rows.find(row=>row.stem.toLowerCase()===stem.toLowerCase());
     const chosen=picks.find(pick=>pick.row.stem===base?.stem);
     const current=base&&currentAdoption(record,base.source.itemId);
     const adopted=chosen?{id:chosen.visualId,artifact:chosen.verifiedCall.image}:current;
     if(!adopted||adopted.artifact.sha256!==file.sha256)throw fail(`「${row.stem}」须沿实际采用的底图「${stem}」继续。`);
     await verified(adopted.artifact);
     dependencies.push({stem,itemId:base.source.itemId,adoptionId:adopted.id,sha256:file.sha256});
    }
    const directory=join(dirname(record.recordPath),`${record.id}-visuals`,visualId);
    const {files,image}=verifiedCall;
    const [artifact,components]=await Promise.all([
     pinFile(directory,basename(files.formal.path),files.formal),
     pinFile(directory,basename(files.components.path),files.components)
    ]);
    const historical={kind:'restyle',recordPath:run.manifestPath,stem:row.stem};
    const provenance={...historical,requirementVersion:row.version,skillStatus:'accepted',formalPath:files.formal.path,
     verification:files.promotion,components:files.components,archivedComponents:components};
    const original={...row.source,id:row.source.sourceId};
    const entry=resume.adoptVerifiedVisual(record,{
     id:visualId,itemId:choice.itemId,original,artifact:{...artifact,width:image.width,height:image.height,mime:image.mime},
     evidence:historical,provenance,adoption:{operationId,runId:run.id,callId:call.id,
      referenceId:run.reference?.id??null,styleReference:job.style_ref,dependencies,impact,files}
    });
    entries.push(entry);
   }
   const saved={id:operationId,choices,entryIds:entries.map(entry=>entry.id),impacts:picks.map(pick=>pick.impact),confirmedAt:now()};
   (run.adoptions??=[]).push(saved);
   adoption={...saved,entries};
   return true;
  });
  return {...await inspect(record),adoption};
 }
 async function image(id,runId,callId,{requireFormal=false}={}){
  const record=await workbench.read(id),run=runFor(record,runId),job=await readRestyleJob(service,run.manifestPath);
  const {row}=await originalCall(run,job,callId);
  const call=(await evidence(row,run,job)).calls.find(call=>call.id===callId);
  if(!call?.image)throw fail('该原调用没有可核对的候选图。',404);
  const issue=currentIssue(run,callId);
  if(requireFormal&&(!call.files||['taste','authorization'].includes(issue?.kind)))throw fail('该图版的原晋级或审核证据已变化。');
  return {bytes:await verified(call.image),mime:call.image.mime};
 }
 async function resolveIssue(id,input){
  fields(input,['runId','callId','decision','note']);
  const {decision,note}=input;
  if(!['keep','repair'].includes(decision)||!text(note,4000))throw fail('请明确记录这版候选的用户判断。',400);
  return inspect(await workbench.updateWorkflow(id,async record=>{
   const run=runFor(record,input.runId),job=await useManifest(record,run);
   const {call}=await originalCall(run,job,input.callId),prior=currentIssue(run,call.id);
   if(prior?.actor==='user'&&prior.decision===decision&&prior.note===note.trim())return false;
   if(prior?.kind!=='taste'||!call.result)throw fail('请核对该候选的审美待决事项。');
   await verified(call.result);
   if(decision==='repair'&&(call.status!=='needs_repair'||!text(call.review?.defect,200)))
    throw fail('定向返修须有原 skill 的具体失败审查。');
   run.issues.push({callId:call.id,kind:decision==='repair'?'specific':'confirmed',
    defect:decision==='repair'?call.review.defect:null,note:note.trim(),actor:'user',decision,recordedAt:now()});
   return true;
  }));
 }
 async function share(id,input){
  fields(input,['operationId','name','itemIds','parts']);
  const {operationId,itemIds,name,parts}=input;
  if(!validId(operationId)||!text(name,200)||!Array.isArray(itemIds)||itemIds.length<2||itemIds.some(id=>!validId(id))||
   new Set(itemIds).size!==itemIds.length||!Array.isArray(parts)||!parts.length||parts.length>100||
   parts.some(part=>!text(part,300))||new Set(parts.map(part=>part.trim())).size!==parts.length)
   throw fail('请明确选择属于同一界面的不同业务状态，填写界面名与已核对的共享内容。',400);
  return inspect(await workbench.updateWorkflow(id,async record=>{
   const section=record.visualProduction??={runs:[],shares:[]};
   const identity={itemIds,name:name.trim(),parts:parts.map(part=>part.trim())};
   const previous=section.shares.find(relation=>relation.id===operationId);
   if(previous){
    if(!isDeepStrictEqual(previous.identity,identity))throw fail('同一确认标识已对应其他共享关系。');
    return false;
   }
   const items=itemIds.map(id=>record.items.find(item=>item.id===id));
   if(items.some(item=>!item?.businessState)||new Set(items.map(item=>item.businessState)).size!==items.length)
    throw fail('所选素材须具有彼此独立的已登记业务状态。');
   const states=[];
   for(const item of items){
    const entry=currentAdoption(record,item.id);
    if(!entry)throw fail(`请先采用「${item.name}」的对应状态，再确认共享关系。`);
    await verified(entry.artifact);
    states.push({itemId:item.id,businessState:item.businessState,sourceSha256:item.version.sha256,adoptionId:entry.id,sha256:entry.artifact.sha256});
   }
   const existing=section.shares.findLast(share=>share.states.some(state=>itemIds.includes(state.itemId)));
   if(existing&&existing.states.some(state=>!itemIds.includes(state.itemId)))throw fail('请核对既有共享关系，已有状态须在相同界面范围内一起确认。');
   section.shares.push({id:operationId,interfaceId:existing?.interfaceId??operationId,identity,states,confirmedAt:now(),actor:'user'});
   return true;
  }));
 }
 function readyAfterAdoption(run,adoption){
  const bases=run.rows.filter(row=>adoption.choices.some(choice=>choice.itemId===row.source.itemId)&&row.adopted?.adoption?.operationId===adoption.id);
  return run.rows.filter(row=>run.selection.itemIds.includes(row.source.itemId)&&['generate','write_prompt'].includes(row.ready)&&
   row.dependencies.some(dependency=>bases.some(base=>base.stem===dependency))).map(row=>row.source);
 }

 async function executionGrant(record,approvalId,afterAdoptionId){
  const reference=latestReference(record);
  if(reference?.id!==approvalId||!reference.remaining.items.length||reference.remaining.limit===0)return null;
  let {items}=reference.remaining;
  const run=currentRun(record);
  const selection=run?.selection??pendingSelection(record,reference.id);
  if(selection)items=items.filter(item=>selection.itemIds.includes(item.itemId));
  if(afterAdoptionId){
   const adoption=run?.adoptions?.find(value=>value.id===afterAdoptionId);
   if(!adoption)return null;
   const {production}=await inspect(record);
   items=readyAfterAdoption(production,adoption);
   if(!items.length)return null;
  }
  const job=run&&await useManifest(record,run);
  if(job?.calls.some(call=>call.status==='submitted'))
   throw fail('旧调用尚未回接，请先按原清单和调用 ID 核对原调用。');
  const repair=activeRepair(run);
  const {workflow}=await boundRestyleWorkflow(service,run?run.workflow:reference.workflow);
  return {workflow,reference:{path:reference.pinnedPath,sha256:reference.image.sha256},items,limit:repair?.callLimit??reference.remaining.limit,
   ...(repair?{repair:{callId:repair.callId,image:repair.image,note:repair.note,stem:repair.stem}}:{}),
   ...(selection&&selection.id!==reference.id?{selectionId:selection.id}:{}),
   stop:reference.remaining.stop,priorCallIds:job?job.calls.filter(call=>call.result?.sha256).map(call=>call.id):[]};
 }

 async function executionEvidence(record,approvalId,scope){
  const run=runs(record).find(value=>value.id===approvalId&&value.reference);
  if(!run)return false;
  const job=await useManifest(record,run);
  for(const item of run.rows){
   if(scope&&!scope.items.some(row=>row.itemId===item.source.itemId))continue;
   if(!job.items.some(row=>row.stem===item.stem&&row.active_call&&!scope?.priorCallIds?.includes(row.active_call)))continue;
   const row=await pageResult(record,item,run,job,[]);
   if(row.activeCall&&row.candidates.some(candidate=>candidate.callId===row.activeCall&&candidate.image?.sha256))return true;
  }
  return false;
 }

 return {read:async id=>inspect(await workbench.read(id)),inspect,bind,select,begin,recover,issue,adopt,image,reuseBase,resolveIssue,share,
  previewRepair:async(id,input)=>repairPlan(await workbench.read(id),input),repair,executionGrant,executionEvidence};
}
