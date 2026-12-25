import {productionMembers} from '../../public/editor/creative-scope.js';
import {workflowSource} from './workflow-source.js';
import {componentAnalysisRules} from './component-analysis-rules.js';
import {componentSeries,reviewSeries,validateSeries} from './component-series.js';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {validId} from './canvas-sources.js';

export function createCanvasComponentBatches(service,observations,production,imports){
 const directory=join(service.root,'.canvas-component-batches'),active=new Map();
 const invalid=(message,status=400)=>service.editError(message,status);
 function path(projectId,batchId){
  if(!validId(projectId)||!validId(batchId))throw invalid('请核对组件批次所属的工程与批次标识');
  return join(directory,projectId,batchId+'.json');
 }
 async function load(projectId,batchId){
  try{return JSON.parse(await readFile(path(projectId,batchId),'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
 }
 async function required(projectId,batchId){
  const batch=await load(projectId,batchId);
  if(!batch)throw invalid('找不到原组件批次，请核对聊天中的批次标识',404);
  return batch;
 }
 async function persist(record){
  const target=path(record.projectId,record.batchId),folder=join(directory,record.projectId);
  await mkdir(folder,{recursive:true});
  const temporary=join(folder,randomUUID()+'.tmp');
  try{await writeFile(temporary,JSON.stringify(record),{flag:'wx'});await rename(temporary,target);}
  finally{await rm(temporary,{force:true});}
 }
 async function exclusive(projectId,batchId,action){
  const key=path(projectId,batchId);
  const task=(active.get(key)??Promise.resolve()).catch(()=>{}).then(action);
  active.set(key,task);
  try{return await task;}finally{if(active.get(key)===task)active.delete(key);}
 }
 function choices(selections,required=false){
  if(!Array.isArray(selections)||selections.length>500||required&&!selections.length||
   selections.some(item=>!validId(item?.pageId)||item.sourceVersionId!=null&&!validId(item.sourceVersionId))||
   new Set(selections.map(item=>item.pageId)).size!==selections.length)
   throw invalid('请明确每个界面及其组件分析所用的图片版本');
  return selections.map(({pageId,sourceVersionId,analysisTarget})=>({pageId,sourceVersionId:sourceVersionId??null,
   ...(analysisTarget!==undefined?{analysisTarget}:{})}));
 }
 function received(item,list){
  const {receipt,analysisTarget}=item;
  return receipt&&list&&list.id===receipt.revisionId&&list.listSha256===receipt.listSha256&&
   list.observationVersion===receipt.observationVersion&&list.chatRequestId===analysisTarget.requestId&&
   list.workflow?.version===analysisTarget.workflowVersion&&list.workflow.fingerprint===analysisTarget.workflowFingerprint;
 }
 async function analysisView(record,item){
  if(item.id!==item.workItemId)return {...item,status:item.workItemId?'reused':'needs-attention'};
  if(!item.source)return {...item,status:'needs-attention'};
  try{
   const prepared=await observations.inspect({projectId:record.projectId,pageId:item.pageId,sourceVersionId:item.source.id});
   const {target:analysisTarget,list,listFileStatus}=prepared;
   if(prepared.source.removed)return {...item,list,listFileStatus,status:'needs-attention',reason:'来源图版已删除，请先恢复节点。'};
   const filePath=analysisTarget.filePath;
   if(filePath!==item.filePath||analysisTarget.sourceSha256!==item.source.sha256)
    throw invalid('原请求绑定的源图路径或摘要已变化，请核对原文件',409);
   const status=!list?'needs-analysis':listFileStatus!=='verified'?'needs-attention':!list.rows.length?'empty':'ready';
   const members=list?productionMembers(list):[];
   const reason=status==='needs-attention'?'原权威清单文件已变化或暂不可用，请先在原聊天核对。':members.find(m=>m.action==='review')?.reason??null;
   const productionTarget=status==='ready'&&members.some(m=>m.action==='generate')&&(!record.analysisWorkflow||received(item,list))?(await production.prepareFromObservation(prepared,undefined,{batch:record})).target:null;
   return {...item,corrections:prepared.corrections,analysisTarget:item.analysisTarget??analysisTarget,list,listFileStatus,status,reason,productionTarget,...(members.some(m=>m.baseId)?{productionPlan:members}:{})};
  }catch(error){
   if(!error.status)throw error;
   return {...item,status:'needs-attention',reason:error.message};
  }
 }
 async function viewItem(record,item){
  const result=await analysisView(record,item);
  const entry=record.productionItems?.find(value=>value.memberId===item.id);
  if(!entry)return {...result,runs:[]};
  const {target,requestId,error,outputDirectory}=entry;
  const {runs}=requestId?await production.state({...target,componentRevision:target.revisionId}):{runs:[]};
  const run=runs.find(value=>value.requestId===requestId);
  const reason=run?.authorityError??error??(!run?result.reason:null);
  const status=reason||run?.members.some(member=>member.status==='needs-attention')?'needs-attention':
   run?.members.every(member=>member.status==='qualified')?'qualified':
    run?.members.some(member=>member.status==='in-progress')?'in-progress':
     run?'pending':'awaiting-registration';
  return {...result,status,reason,analysisIssue:result.reason,approvedTarget:target,outputDirectory,runs:run?[run]:[]};
 }
 async function view(record){
  const project=await service.readCanvasProject(record.projectId),items=[];
  for(const item of record.members){
   const page=project.pages.find(page=>page.id===item.pageId);
   items.push({...await viewItem(record,item),pageAvailable:!!page,pageName:page?.name??item.pageName??item.name});
  }
  const {batchId,projectId,importOperationId,createdAt,approval=null}=record;
  const workItems=items.filter(item=>item.id===item.workItemId);
  const result={batchId,projectId,importOperationId,createdAt,approval,items,workItems};
  if(record.analysisWorkflow){
   result.workflow=record.analysisWorkflow;
   result.seriesValidated=false;
   try{
    result.workflowSource=workflowSource(await componentAnalysisRules(service.workflowRuntime,result.workflow));
    result.workflowRoot=result.workflowSource.root;
    const missing=workItems.find(i=>!i.list||i.listFileStatus!=='verified'||i.source?.removed);
    if(missing)result.analysisIssue=missing.name+' 缺少已核对的独立清单。';
    else if(workItems.length){
     for(const item of workItems){
      if(!item.list.seriesReview&&workItems.some(other=>other.seriesId===item.seriesId&&item.id!==other.id))
       throw invalid(item.name+' 缺少系列成员外观核对。',409);
      if(item.canvas?.target&&item.list.chatRequestId!==item.analysisTarget.requestId)
       throw invalid(item.name+' 请先核对本次指定的目标层及排除项。',409);
     }
     await validateSeries(service,result.workflowRoot,workItems);
     const unverified=workItems.find(item=>!received(item,item.list));
     if(unverified)throw invalid(unverified.name+' 请按本批次原请求核对清单修订、观察版本及分析规则。',409);
     result.seriesValidated=true;
    }
   }
   catch(error){result.analysisIssue=error.message;}
   if(!result.seriesValidated)for(const item of workItems)item.productionTarget=null;
  }
  if(record.workflow){
   result.productionWorkflow=record.workflow;
   try{
    result.productionSource=workflowSource(await production.binding(record));
    result.productionRoot=result.productionSource.root;
   }catch(error){
    result.productionIssue=error.message;
    for(const item of workItems)item.productionTarget=null;
   }
  }
  return result;
 }
 async function publish(input,bindPlan){
  const {projectId,batchId,pageId}=input.target;
  return exclusive(projectId,batchId,async()=>{
   const record=await required(projectId,batchId);
   const item=record.members.find(i=>i.pageId===pageId&&i.analysisTarget);
   if(!item||!isDeepStrictEqual(item.analysisTarget,input.target))throw invalid('请核对批次及原图版的冻结目标。',409);
   try{
    const group=record.members.filter(i=>i.seriesId===item.seriesId);
    const prior=[];
    for(const member of group.slice(0,item.seriesIndex)){
     const current=await analysisView(record,member);
     if(current.listFileStatus!=='verified'||!current.list?.seriesReview||!received(member,current.list))
      throw invalid('请先核对 '+member.name+' 的独立清单及系列观察。',409);
     prior.push(current);
    }
    const series=group.length>1||input.seriesObservations!==undefined?
     {item,review:(result,scope)=>reviewSeries(service,item,prior,input.seriesObservations,result,scope)}:null;
    const result=await observations.publish(input,series,bindPlan);
    const {list}=await observations.inspect({projectId,pageId,sourceVersionId:item.source.id});
    if(list?.id!==result.revisionId||list.chatRequestId!==item.analysisTarget.requestId)
     throw invalid('当前清单已变化，请重新核对本次回执。',409);
    item.receipt={revisionId:result.revisionId,listSha256:result.listSha256,observationVersion:list.observationVersion};
    await persist(record);
    return result;
   }catch(error){throw invalid(item.name+' · '+error.message,error.status??409);}
  });
 }
 function productionScope(record,items){
  if(!Array.isArray(items)||!items.length||items.length>record.members.length||
   items.some(item=>!validId(item?.memberId)||typeof item.outputDirectory!=='string'||!item.target)||
   new Set(items.map(item=>item.memberId)).size!==items.length)
   throw invalid('请提供整批已确认成员、原图级目录与各图冻结的制作目标');
  return items.map(({memberId,target,outputDirectory})=>({memberId,target,outputDirectory}));
 }
 async function checkApproval(record,confirmation){
  const targets=record.productionItems.map(item=>item.target);
  if(record.approval&&!isDeepStrictEqual(record.approval,confirmation)||confirmation.entries.length!==targets.length||
   !targets.every(target=>confirmation.entries.some(entry=>!relative(entry.component_list_path,target.listPath)&&
    entry.component_list_sha256===(target.productionListSha256??target.listSha256)&&entry.revision===target.listVersion)))
   throw invalid('图级目录须使用同一份整批确认回执，原清单、实际成员与修订须符合该回执',409);
  if(!record.approval){record.approval=confirmation;await persist(record);}
 }
 async function start({projectId,batchId,items}){
  return exclusive(projectId,batchId,async()=>{
   const record=await required(projectId,batchId),scope=productionScope(record,items);
   if(record.productionItems){
    if(!isDeepStrictEqual(scope,productionScope(record,record.productionItems)))
     throw invalid('制作批次已有冻结的原确认范围，请沿用原成员、图版、清单和目录',409);
   }else{
    if(record.analysisWorkflow){
     const result=await view(record);
     if(!result.seriesValidated)throw invalid(result.analysisIssue??'请先核对系列清单。',409);
    }
    const paths=new Set();
    for(const entry of scope){
     const member=record.members.find(item=>item.id===entry.memberId&&item.workItemId===item.id);
     const current=member&&await analysisView(record,member),target=current?.productionTarget;
     if(!target||!isDeepStrictEqual(target,entry.target))
      throw invalid('制作范围须使用本批次已核对的来源和原权威清单，请重新核对整批范围',409);
     const key=process.platform==='win32'?target.authorityListPath.toLowerCase():target.authorityListPath;
     if(paths.has(key))throw invalid('整批确认中同一份权威清单只能登记一次',409);
     paths.add(key);
    }
    if(!record.workflow)throw invalid('原批次未绑定制作规则，请重新核对制作依据与确认范围。',409);
    await production.binding(record);
    record.productionItems=scope;
    await persist(record);
   }
   for(const entry of record.productionItems){
    if(entry.requestId)continue;
    try{
     const {requestId}=await production.start(entry,{batch:record,allowLegacyListPath:true,checkConfirmation:value=>checkApproval(record,value)});
     entry.requestId=requestId;delete entry.error;
    }catch(error){
     if(!error.status)throw error;
     entry.error=error.message;
    }
    await persist(record);
   }
   return view(record);
  });
 }
 async function sync({projectId,batchId,memberId}){
  return exclusive(projectId,batchId,async()=>{
   const record=await required(projectId,batchId);
   const entries=(record.productionItems??[]).filter(item=>item.requestId&&(!memberId||item.memberId===memberId));
   if(memberId&&!entries.length)throw invalid('该成员暂无已登记的原制作请求',404);
   for(const entry of entries){
    try{await production.sync(entry);delete entry.error;}
    catch(error){if(!error.status)throw error;entry.error=error.message;}
   }
   if(entries.length)await persist(record);
   return view(record);
  });
 }
 async function prepare({projectId,batchId,importOperationId, selections=[],chatAnalysis=false},frozen){
  if(importOperationId!==undefined&&!validId(importOperationId))throw invalid('请指定已确认的原图导入批次');
  const selection=choices(selections,!importOperationId),request={importOperationId:importOperationId??null,selections:selection};
  return exclusive(projectId,batchId,async()=>{
   const prior=await load(projectId,batchId);
   if(prior){
    if(!isDeepStrictEqual(prior.request,request))throw invalid('组件批次已有冻结的成员和来源版本，请沿原标识读取',409);
    return view(prior);
   }
   const project=await service.readCanvasProject(projectId);
   const selected=new Map(selection.map(item=>[item.pageId,item]));
   const imported=importOperationId&&await imports.state({projectId,operationId:importOperationId});
   if(imported&&!imported.batchId)throw invalid('请先完成原图批次导入',409);
   if(imported&&selection.some(item=>!imported.items.some(entry=>entry.pageId===item.pageId&&entry.pageAvailable)))
    throw invalid('所选图片版本须属于导入批次中的可用界面',409);
   const entries=imported?imported.items:selection.map(({pageId})=>{
    const page=project.pages.find(item=>item.id===pageId);
    return {id:randomUUID(),pageId,pageName:page?.name,name:page?.name??pageId,pageAvailable:!!page};
   });
   const batch=chatAnalysis?{...await (frozen?componentAnalysisRules(service.workflowRuntime,frozen.components):componentAnalysisRules(service.workflowRuntime)),batchId}:null;
   const members=[],seen=new Map();
   for(const {id,name,pageId,pageName,pageAvailable,filePath,sourcePath,error} of entries){
    const item={id,name,pageId:pageId??null,pageName:pageName??null,importPath:filePath??sourcePath??null,
     workItemId:null,source:null};
    members.push(item);
    if(!pageAvailable){
     item.reason=error??(pageId?'原界面当前不可用。':'来源尚未导入，无法按图版识别组件。');
     continue;
    }
    if(seen.has(pageId)){item.workItemId=seen.get(pageId);continue;}
    seen.set(pageId,id);item.workItemId=id;
    try{
     const input={projectId,pageId,...selected.get(pageId)};
     const prepared=batch?await observations.prepareBatch(input,batch):await observations.prepare(input);
     if(batch){item.analysisTarget=prepared.target;item.canvas=prepared.canvas;}
     if(prepared.corrections)item.corrections=prepared.corrections;
     item.source=prepared.source;item.filePath=prepared.filePath;
    }catch(error){
     if(!error.status)throw error;
     item.reason=error.message;
    }
   }
   const {workflow}=await production.binding(frozen?{workflow:frozen.production}:undefined);
   const record={projectId,batchId,workflow,importOperationId:request.importOperationId,request,members,createdAt:new Date().toISOString()};
   if(batch){
    record.analysisWorkflow=batch.workflow;
    const work=members.filter(item=>item.analysisTarget);
    const groups=await componentSeries(service,batch.root,work);
    record.members=groups.flatMap(group=>group.map((index,seriesIndex)=>({...work[index],seriesIndex,seriesId:work[group[0]].id})))
     .concat(members.filter(item=>!item.analysisTarget));
   }
   await persist(record);
   return view(record);
  });
 }
 async function state({projectId,batchId}){
  if(batchId)return view(await required(projectId,batchId));
  if(!validId(projectId))throw invalid('请核对组件批次所属的工程');
  await service.readCanvasProject(projectId);
  const names=await readdir(join(directory,projectId)).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
  const batches=await Promise.all(names.filter(name=>name.endsWith('.json')&&validId(name.slice(0,-5))).map(name=>load(projectId,name.slice(0,-5))));
  return {projectId,batches:batches.filter(Boolean).map(record=>({batchId:record.batchId,createdAt:record.createdAt,
   importOperationId:record.importOperationId,names:record.members.map(item=>item.name)
  })).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
 }
 async function exportMembers(projectId,batchId){
  return (await required(projectId,batchId)).members;
 }
 return {prepare,state,start,sync,exportMembers,publish};
}
