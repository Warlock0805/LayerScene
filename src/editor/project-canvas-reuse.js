import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validId} from './canvas-sources.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const componentIdPattern=/^C[0-9]{2,3}$/;

export function createProjectCanvasReuse(service,workbench,{resume,components,observations,execution}){
 const error=(message,status=409)=>service.editError(message,status);

 function verifyLocation({projectId,pageId}){
  if(!validId(projectId)||!validId(pageId))throw error('请核对原工程和界面。',400);
 }

 async function projectSource({projectId,pageId,sourceVersionId,sourceSha256}){
  const project=await service.readCanvasProject(projectId),page=service.pageFor(project,pageId);
  const {sources}=await observations.state({projectId,pageId});
  const source=sources.find(value=>value.id===sourceVersionId&&['original','selected-visual'].includes(value.kind));
  if(!source||source.sha256!==sourceSha256)
   throw error('工程界面的原图或采用图版与原清单依据图不一致。');
  const {bytes}=await observations.image({projectId,pageId,sourceVersionId});
  if(hash(bytes)!==sourceSha256)throw error('工程界面的图版字节已变化。');
  return {projectName:project.name,pageName:page.name,sourceName:source.name};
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
   const {entries,items}=await resume.inspect(batch);
   const entry=entries.find(entry=>entry.id===listEntryId&&entry.kind==='list'&&entry.current&&entry.status==='confirmed');
   const item=items.find(item=>item.id===entry?.itemId&&item.stage.listId===listEntryId);
   if(!item)throw error('请选择原批次成员当前图版的已确认清单。');
   const {sha256:sourceSha256}=entry.basis,{sha256:listSha256}=entry.artifact;
   const names=await projectSource({...selection,sourceSha256});
   const ids=entry.rows.filter(row=>componentIds.includes(row.id)).map(row=>row.id);
   if(ids.length!==componentIds.length)throw error('所选组件须属于已登记的同一份清单。');
   const assets=(await components.resolveReuse(batch,entry,ids)).map(asset=>({
    ...asset,name:entry.rows.find(row=>row.id===asset.componentId).name
   }));
   batch.projectCanvasReuse={selection,target:{batchId,itemId:item.id,projectId,pageId,sourceVersionId,listEntryId,
    sourceSha256,listSha256,listVersion:entry.review.listVersion,...names},assets,reviewVersion:entry.review.version};
   return true;
  });
  return view(batch);
 }

 function locate(batch,{projectId,pageId}){
  verifyLocation({projectId,pageId});
  const record=batch.projectCanvasReuse;
  if(record?.target.projectId!==projectId||record.target.pageId!==pageId)
   throw error('当前工程界面没有这一条已登记的复用范围。',404);
  return record;
 }

 function receipt({requestId,approvalId,status,reason,evidence,sendState,startedAt,finishedAt}){
  return {requestId,approvalId,status,reason,evidence,sendState,startedAt,finishedAt};
 }

 function view(batch){
  const {target,assets,requestId}=batch.projectCanvasReuse;
  const current=batch.chatExecution?.find(entry=>entry.requestId===requestId);
  const busy=current?null:execution.inFlight(batch);
  return {target,assets,nextStep:'复用已审核的 PNG',callLimit:0,
   ...(current?{receipt:receipt(current)}:{}),...(busy?{busy:{requestId:busy.requestId,status:busy.status}}:{})};
 }

 async function read(batchId,input){
  const batch=await workbench.read(batchId);
  locate(batch,input);
  return view(batch);
 }

 async function list({projectId,pageId}){
  verifyLocation({projectId,pageId});
  service.pageFor(await service.readCanvasProject(projectId),pageId);
  const records=[];
  for await(const {record} of workbench.registeredBatches()){
   const target=record?.projectCanvasReuse?.target;
   if(target?.projectId===projectId&&target.pageId===pageId)records.push(view(record));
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
   if(entry?.status!=='confirmed'||!entry.current||entry.review.version!==reviewVersion||
    !items.some(item=>item.id===record.target.itemId&&item.stage.listId===listEntryId))
    throw error('图版或清单审核记录已变化，请核对原登记范围。');
   await resume.approveReview(batch,{entryId:listEntryId,sha256:listSha256,sourceSha256,reviewVersion,
    componentIds:assets.map(asset=>asset.componentId),expectedAssets:assets.map(({name,...asset})=>asset),intent:'reuse',callLimit:0},
   components.resolveReuse);
   const approvalId=batch.resume.entries.find(value=>value.id===listEntryId).review.approval.id;
   if(!await components.enqueue(batch,{listEntryId,approvalId},record.target))
    throw error('该组件确认已有工作台请求，请核对原请求。');
   dispatch=await execution.claimInBatch(batch,{kind:'component-production',listEntryId,approvalId},record.target);
   record.requestId=dispatch.requestId;
   return true;
  });
  return {...view(batch),...(dispatch?{dispatch}:{})};
 }

 return {register,read,list,confirm};
}
