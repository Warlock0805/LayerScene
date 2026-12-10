import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validId} from './canvas-sources.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const componentIdPattern=/^C[0-9]{2,3}$/;
const reviewDigest=({observations,annotations,ordinaryTexts})=>hash(JSON.stringify([observations,annotations,ordinaryTexts]));

export function createProjectCanvasReuse(service,workbench,{resume,components,observations,execution}){
 const error=(message,status=409)=>service.editError(message,status);

 function verifyLocation({projectId,pageId}){
  if(!validId(projectId)||!validId(pageId))throw error('请核对原工程和界面。',400);
 }

 async function projectSource({projectId,pageId,sourceVersionId,sourceSha256,revisionId,listSha256}){
  const project=await service.readCanvasProject(projectId),page=service.pageFor(project,pageId);
  const {sources}=await observations.state({projectId,pageId,sourceVersionId});
  const source=sources.find(value=>value.id===sourceVersionId&&(revisionId||['original','selected-visual'].includes(value.kind)));
  if(!source||source.sha256!==sourceSha256)
   throw error('工程界面的原图或采用图版与原清单依据图不一致。');
  if(revisionId){
   const prepared=await observations.prepare({projectId,pageId,sourceVersionId,componentRevision:revisionId});
   if(prepared.list?.archived||prepared.listFileStatus!=='verified'||prepared.list.listSha256!==listSha256)throw error('工程界面的原清单修订暂不可用。');
  }
  const {bytes}=await observations.image({projectId,pageId,sourceVersionId});
  if(hash(bytes)!==sourceSha256)throw error('工程界面的图版字节已变化。');
  return {projectName:project.name,pageName:page.name,sourceName:source.name};
 }

 async function confirmedEntry(batch,listEntryId){
  const {entries,items}=await resume.inspect(batch);
  const entry=entries.find(entry=>entry.id===listEntryId&&entry.kind==='list'&&entry.current&&entry.status==='confirmed');
  const item=entry&&items.find(item=>item.id===entry.itemId&&item.stage.listId===listEntryId);
  return {entry,item};
 }

 async function register(batchId,input){
  const {projectId,pageId,sourceVersionId,listEntryId,componentIds,...extra}=input??{};
  verifyLocation({projectId,pageId});
  if(Object.keys(extra).length||!validId(sourceVersionId)||!validId(listEntryId)||
   !Array.isArray(componentIds)||!componentIds.length||componentIds.length>200||
   new Set(componentIds).size!==componentIds.length||
   componentIds.some(id=>typeof id!=='string'||!componentIdPattern.test(id)))
   throw error('请选择已登记的图版、清单和审核组件。',400);
  const selection={projectId,pageId,sourceVersionId,listEntryId,componentIds};
  const batch=await workbench.updateWorkflow(batchId,async batch=>{
   if(batch.projectCanvasReuse){
    if(isDeepStrictEqual(batch.projectCanvasReuse.selection,selection))return false;
    throw error('此批次已登记另一工程画布范围，请核对原登记。');
   }
   const {entry,item}=await confirmedEntry(batch,listEntryId);
   if(!item)throw error('请选择原批次成员当前图版的已确认清单。');
   const {sha256:sourceSha256}=entry.basis,{sha256:listSha256}=entry.artifact;
   const names=await projectSource({...selection,sourceSha256});
   const ids=entry.rows.filter(row=>componentIds.includes(row.id)).map(row=>row.id);
   if(ids.length!==componentIds.length)throw error('所选组件须属于已登记的同一份清单。');
   const assets=(await components.resolveReuse(batch,entry,ids)).map(asset=>({
    ...asset,name:entry.rows.find(row=>row.id===asset.componentId).name
   }));
   batch.projectCanvasReuse={selection,target:{batchId,itemId:item.id,projectId,pageId,sourceVersionId,listEntryId,
    sourceSha256,listSha256,listVersion:entry.review.listVersion,...names},assets,reviewVersion:entry.review.version,
    reviewDigest:reviewDigest(entry.review)};
   return true;
  });
  return view(batch,batch.projectCanvasReuse);
 }

 async function sourcePages({source,list}){
  const matches=[];
  for await(const {record} of workbench.registeredBatches()){
   const entries=record?.resume?.entries?.filter(entry=>entry.kind==='list'&&entry.basis.sha256===source.sha256&&
    entry.artifact.sha256===list.listSha256);
   if(!entries?.length)continue;
   for(const {id:listEntryId,itemId} of entries){
    const {pages:[page]}=await components.read(record.id,{listEntryId});
    if(page)matches.push({record,itemId,listEntryId,page});
   }
  }
  return matches;
 }

 async function choices(input){
  const prepared=await observations.prepare(input);
  if(prepared.list?.archived||prepared.listStatus!=='current'||prepared.listFileStatus!=='verified')return {choices:[]};
  const matches=[];
  for(const {record,listEntryId,itemId,page} of await sourcePages(prepared)){
    const {entry,item}=await confirmedEntry(record,listEntryId);
    if(!item)continue;
    const ids=page?.members.filter(member=>member.reusable).map(member=>member.id)??[];
    if(!ids.length)continue;
    const assets=await components.resolveReuse(record,entry,ids).catch(error=>{if(error.status===409)return [];throw error;});
    if(assets.length)matches.push({batchId:record.id,listEntryId,itemId,name:item.name,assets});
  }
  return {choices:matches};
 }

 async function reserve(selection){
  const {batchId,listEntryId,componentIds,sourceSha256,listSha256}=selection;
  const names=await projectSource(selection);
  let reuse;
  const batch=await workbench.updateWorkflow(batchId,async batch=>{
   const records=batch.projectCanvasReuses??=[];
   reuse=records.find(record=>isDeepStrictEqual(record.selection,selection));
   if(reuse)return false;
   const {entry,item}=await confirmedEntry(batch,listEntryId);
   if(!item||entry.artifact.sha256!==listSha256||entry.basis.sha256!==sourceSha256)
    throw error('原批次的已审核版本与工程清单不一致，请重新核对。');
   const assets=(await components.resolveReuse(batch,entry,componentIds)).map(asset=>({
    ...asset,name:entry.rows.find(row=>row.id===asset.componentId).name
   }));
   const expected=selection.assets;
   if(!isDeepStrictEqual(expected,assets.map(({name,...asset})=>asset)))
    throw error('原审核 PNG 已变化，请重新核对所选成员。');
   const {assets:_,...target}=selection;
   const legacy=batch.projectCanvasReuse;
   const sameLegacy=legacy?.requestId&&legacy.target.projectId===target.projectId&&legacy.target.pageId===target.pageId&&
    legacy.target.sourceVersionId===target.sourceVersionId&&legacy.target.listEntryId===target.listEntryId&&isDeepStrictEqual(legacy.assets,assets);
   reuse={id:randomUUID(),selection,target:{...target,...names,itemId:item.id,sourceListVersion:entry.review.listVersion},
    assets,reviewDigest:reviewDigest(entry.review),...(sameLegacy?{requestId:legacy.requestId}:{})};
   records.push(reuse);
   return true;
  });
  return view(batch,reuse);
 }

 function locate(batch,{projectId,pageId,reuseId}){
  verifyLocation({projectId,pageId});
  const samePage=record=>record?.target?.projectId===projectId&&record.target.pageId===pageId;
  const records=batch.projectCanvasReuses??[];
  if(reuseId!==undefined){
   const match=records.find(record=>record.id===reuseId&&samePage(record));
   if(match)return match;
  }else{
   if(samePage(batch.projectCanvasReuse))return batch.projectCanvasReuse;
   const matches=records.filter(samePage);
   if(matches.length===1)return matches[0];
   if(matches.length>1)throw error('此界面有多个复用范围，请从原确认打开具体范围。');
  }
  throw error('当前工程界面没有这一条已登记的复用范围。',404);
 }

 function receipt({requestId,approvalId,status,reason,evidence,sendState,startedAt,finishedAt}){
  return {requestId,approvalId,status,reason,evidence,sendState,startedAt,finishedAt};
 }

 function view(batch,{id,target,assets,requestId}){
  const current=batch.chatExecution?.find(entry=>entry.requestId===requestId);
  const busy=current?null:execution.inFlight(batch);
  return {target,assets,nextStep:'复用已审核的 PNG',callLimit:0,...(id?{reuseId:id}:{}),
   ...(current?{receipt:receipt(current)}:{}),...(busy?{busy:{requestId:busy.requestId,status:busy.status}}:{})};
 }

 async function read(batchId,input){
  const batch=await workbench.read(batchId);
  return view(batch,locate(batch,input));
 }

 async function list({projectId,pageId},{projectWide=false}={}){
  if(!projectWide){
   verifyLocation({projectId,pageId});
   service.pageFor(await service.readCanvasProject(projectId),pageId);
  }
  const records=[];
  for await(const {record} of workbench.registeredBatches()){
   for(const reuse of [record?.projectCanvasReuse,...(record?.projectCanvasReuses??[])]){
    if(reuse?.target.projectId===projectId&&(!pageId||reuse.target.pageId===pageId))records.push(view(record,reuse));
   }
  }
  return {records};
 }

 async function confirm(batchId,input){
  let dispatch;
  const batch=await workbench.updateWorkflow(batchId,async batch=>{
   const record=locate(batch,input);
   if(record.requestId||execution.inFlight(batch))return false;
   const {target:{listEntryId,sourceSha256,listSha256},assets,reviewVersion}=record;
   await projectSource(record.target);
   const {entries,items}=await resume.inspect(batch);
   const entry=entries.find(value=>value.id===listEntryId);
   if(entry?.status!=='confirmed'||!entry.current||(record.reviewDigest?reviewDigest(entry.review)!==record.reviewDigest:entry.review.version!==reviewVersion)||
    !items.some(item=>item.id===record.target.itemId&&item.stage.listId===listEntryId))
    throw error('图版或清单审核记录已变化，请核对原登记范围。');
   await resume.approveReview(batch,{entryId:listEntryId,sha256:listSha256,sourceSha256,reviewVersion:entry.review.version,
    componentIds:assets.map(asset=>asset.componentId),expectedAssets:assets.map(({name,...asset})=>asset),intent:'reuse',callLimit:0},
   components.resolveReuse,record.id);
   const approvalId=batch.resume.entries.find(value=>value.id===listEntryId).review.approval.id;
   if(!await components.enqueue(batch,{listEntryId,approvalId},record.target))
    throw error('该组件确认已有工作台请求，请核对原请求。');
   dispatch=await execution.claimInBatch(batch,{kind:'component-production',listEntryId,approvalId},record.target);
   record.requestId=dispatch.requestId;
   return true;
  });
  return {...view(batch,locate(batch,input)),...(dispatch?{dispatch}:{})};
 }

 return {register,read,list,confirm,choices,reserve,sourcePages,projectSource};
}
