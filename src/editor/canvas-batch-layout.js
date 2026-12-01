import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {validId} from './canvas-sources.js';

const outstanding=new Set(['pending','needs-verification']);
const artifactFor=member=>member.status==='qualified'&&member.artifacts.find(asset=>asset.kind==='qualified');
const deliveryKey=value=>value.requestId+value.artifactId;

export function createCanvasBatchLayout(service,batches,production,assembly){
 const active=new Map();
 const invalid=(message,status=409)=>service.editError(message,status);
 function path(projectId,batchId){
  if(!validId(projectId)||!validId(batchId))throw invalid('请指定原工程与组件批次。',400);
  return join(service.root,'.canvas-batch-layout',projectId,batchId+'.json');
 }
 async function read(file){
  try{return JSON.parse(await readFile(file,'utf8'));}
  catch(error){if(error.code==='ENOENT')return [];throw error;}
 }
 async function persist(file,records){
  await mkdir(dirname(file),{recursive:true});
  const temporary=join(dirname(file),randomUUID()+'.tmp');
  try{await writeFile(temporary,JSON.stringify(records),{flag:'wx'});await rename(temporary,file);}
  finally{await rm(temporary,{force:true});}
 }
 async function exclusive(file,action){
  const task=(active.get(file)??Promise.resolve()).catch(()=>{}).then(action);
  active.set(file,task);
  try{return await task;}
  finally{if(active.get(file)===task)active.delete(file);}
 }
 function describe(project,item,run){
  const {pageId,id:memberId}=item,page=project.pages.find(page=>page.id===pageId);
  const revisionId=run?.target.revisionId??item.list?.id;
  const sourceVersionId=run?.target.sourceVersionId??item.source?.id;
  const member={memberId,pageId,name:page?.name??item.pageName??item.name,sourceVersionId,revisionId,
   status:'needs-attention',issues:[]};
  if(!page||!run){
   member.issues.push({message:!page?'原界面当前不可用。':item.reason??'请在原聊天完成此页组件制作并交付。'});
   return {member,page};
  }
  const target={projectId:project.id,pageId,sourceVersionId,revisionId},selected=[];
  const deliveries=new Map(project.versions.filter(version=>version.canvasDelivery?.pageId===pageId)
   .map(version=>[version.id,deliveryKey(version.canvasDelivery)]));
  const placed=new Set(page.instances.map(instance=>deliveries.get(instance.versionId)));
  const list=project.canvasComponentLists?.find(value=>value.id===revisionId);
  for(const component of run.members){
   const {componentId,row:{name}}=component,artifact=artifactFor(component);
   const choice=artifact&&{requestId:run.requestId,artifactId:artifact.id};
   if(choice&&placed.has(deliveryKey(choice)))continue;
   if(run.authorityError||!choice){
    member.issues.push({componentId,message:`${name} · ${run.authorityError??component.reason??'等待原制作交付合格 PNG。'}`});
    continue;
   }
   selected.push(choice);
   if(!list?.observations.some(observation=>observation.componentId===componentId&&observation.referenceBBox))
    member.issues.push({componentId,message:`${name} · 位置待确认，请在界面手动放置。`});
  }
  if(!member.issues.length)member.status=selected.length?'ready':'adopted';
  return {member,page,input:selected.length?{...target,selected}:null};
 }
 function receiptView(project,record,operations=new Map(project.canvasAssemblyOperations?.map(operation=>[operation.operationId,operation]))){
  const versions=new Map(project.versions.map(version=>[version.id,version.canvasDelivery]));
  const members=record.members.map(({operationId,memberId,pageId,name,status,reason})=>{
   const applied=operations.get(operationId);
   if(!applied)return {memberId,pageId,name,status,reason};
   const page=project.pages.find(value=>value.id===pageId);
   const instances=new Map(page?.instances.map(instance=>[instance.id,instance]));
   const currentInstanceIds=applied.instanceIds.filter((id,index)=>{
    const proof=versions.get(instances.get(id)?.versionId),original=applied.input.selected[index];
    return proof&&deliveryKey(proof)===deliveryKey(original);
   });
   return {memberId,pageId,name,status:'adopted',instanceIds:applied.instanceIds,currentInstanceIds};
  });
  return {operationId:record.operationId,createdAt:record.createdAt,
   pending:members.some(member=>outstanding.has(member.status)),members};
 }
 async function state({projectId,batchId}){
  const file=path(projectId,batchId),{workItems}=await batches.state({projectId,batchId});
  const records=await read(file),project=await service.readCanvasProject(projectId);
  const operations=new Map(project.canvasAssemblyOperations?.map(operation=>[operation.operationId,operation]));
  const receipts=records.map(record=>receiptView(project,record,operations));
  return {projectId,batchId,members:workItems.map(item=>describe(project,item,item.runs[0]).member),receipts};
 }
 async function preview({projectId,batchId,memberId}){
  path(projectId,batchId);
  const {workItems}=await batches.state({projectId,batchId}),item=workItems.find(value=>value.id===memberId);
  if(!item)throw invalid('请选择原批次中独立的界面。',404);
  await service.open(projectId,{onlyIfClosed:true});
  const run=item.runs[0]&&await production.sync({requestId:item.runs[0].requestId});
  const project=service.current(projectId),{member,page,input}=describe(project,item,run);
  const canvas=page&&{width:page.width,height:page.height,instances:page.instances,groups:page.groups};
  let layout;
  try{if(input)layout=await assembly.previewLayout(input);}
  catch(error){
   if(!(error.status>=400&&error.status<500))throw error;
   member.status='needs-attention';member.issues.push({message:error.message});
  }
  return {...member,canvas,entries:layout?.entries??[],...(member.status==='ready'&&layout?{digest:layout.digest}:{})};
 }
 function selection(selected,workItems){
  if(!Array.isArray(selected)||!selected.length||selected.length>workItems.length||
   selected.some(item=>!validId(item?.memberId)||typeof item.digest!=='string'||!(/^[a-f0-9]{64}$/).test(item.digest))||
   new Set(selected.map(item=>item.memberId)).size!==selected.length)
   throw invalid('请勾选已核对预览的批次界面。',400);
  const byId=new Map(selected.map(item=>[item.memberId,item.digest]));
  const ordered=workItems.filter(item=>byId.has(item.id)).map(item=>({memberId:item.id,digest:byId.get(item.id)}));
  if(ordered.length!==selected.length)throw invalid('仅可采用当前组件批次中的独立界面。',400);
  return ordered;
 }
 async function apply({projectId,batchId,operationId,selected}){
  const file=path(projectId,batchId);
  if(!validId(operationId))throw invalid('请使用本次批次采用的确认标识。',400);
  return exclusive(file,async()=>{
   const {workItems}=await batches.state({projectId,batchId}),records=await read(file);
   const items=new Map(workItems.map(item=>[item.id,item]));
   await service.open(projectId,{onlyIfClosed:true});
   const current=()=>service.current(projectId);
   let record=records.find(record=>record.operationId===operationId);
   if(record){
    if(selected!==undefined&&!isDeepStrictEqual(record.members.map(({memberId,digest})=>({memberId,digest})),selection(selected,workItems)))
     throw invalid('本次确认已绑定原勾选范围，请沿原回执核对。');
   }else{
    const scope=selection(selected,workItems);
    if(records.some(record=>receiptView(current(),record).pending))throw invalid('请先核对上次批次采用回执。');
    record={operationId,createdAt:new Date().toISOString(),members:scope.map(value=>{
     const item=items.get(value.memberId);
     return {...value,pageId:item.pageId,name:item.pageName??item.name,operationId:randomUUID(),status:'pending'};
    })};
    records.push(record);await persist(file,records);
   }
   for(const entry of record.members){
    if(!outstanding.has(entry.status)||current().canvasAssemblyOperations?.some(operation=>operation.operationId===entry.operationId))continue;
    const item=items.get(entry.memberId);
    try{
     const run=item?.runs[0]&&await production.sync({requestId:item.runs[0].requestId});
     const result=item&&describe(current(),item,run);
     if(result?.member.status!=='ready')throw invalid(result?.member.issues.map(issue=>issue.message).join(' ')||'界面布局已变化，请重新预览。');
     await assembly.applyLayout({...result.input,operationId:entry.operationId},entry.digest);
    }catch(error){
     entry.status=error.status>=400&&error.status<500?'failed':'needs-verification';
     entry.reason=entry.status==='failed'?error.message:error.status===500?`${error.message} 可继续核对本次回执。`:
      '保存结果待核对，请使用本次回执继续核对。';
     await persist(file,records);
    }
   }
   return {receipt:receiptView(current(),record),project:structuredClone(current())};
  });
 }
 return {state,preview,apply};
}
