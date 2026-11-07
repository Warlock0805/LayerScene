import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isAbsolute,normalize} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';

const copy=v=>structuredClone(v),sha=v=>createHash('sha256').update(v).digest('hex');
const canonical=v=>JSON.stringify(v&&typeof v==='object'?(Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(canonical(v[k]))]))):v);
const fail=message=>{throw new ProjectError(message,409);};
const pathEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&normalize(a)===normalize(b);
const rows=bytes=>bytes.toString('utf8').split(/\r?\n/).filter(l=>/^\|\s*C\d+\s*\|/.test(l)).map(l=>l.split('|').slice(1,-1).map(v=>v.trim()));
const images=p=>p.componentImageCoordination?.images??[];
const imageFor=(p,m)=>images(p).find(i=>i.pageId===m.pageId&&i.source.id===m.referenceId&&i.source.sha256===m.sourceSha256&&i.listDigest===m.listDigest&&!i.members.some(v=>p.componentGeneration?.tasks.find(t=>t.requestId===v.requestId)?.instance));
const batches=p=>p.componentBatchScheduling?.batches??[];

// 父级仅引用逐图事实；不保存第二份调用账本或单件审核结论。
export function batchMemberReason(p,b,m){
 const previous=b.members.filter(v=>v.series===m.series&&v.order<m.order);
 for(const prior of previous)if(!imageFor(p,prior)?.receipt?.workflowEnded)return `同系列前图 ${prior.key} 尚未结束，等待原保存、审核或确定缺件`;
 for(const d of [...m.dependsOn,...m.reuses.map(r=>({key:r.sourceKey,componentIds:[r.componentId]}))]){
  const source=b.members.find(v=>v.key===d.key),image=imageFor(p,source);
  if(!d.componentIds?.length){if(!image?.receipt?.allQualified)return `依赖图 ${d.key} 尚未全部合格`;}
  else for(const id of d.componentIds){const member=image?.receipt?.members.find(v=>v.componentId===id);if(!member?.qualified)return `依赖 ${d.key}/${id} 尚无原合格交付`;}
 }
 return null;
}
export function componentBatchReason(service,task){
 if(task.instance)return null;
 const p=service.current(task.projectId);
 for(const b of batches(p)){const m=b.members.find(m=>m.pageId===task.pageId&&m.referenceId===task.source.id&&m.sourceSha256===task.source.sha256&&m.listDigest===task.listDigest);if(m){const reason=batchMemberReason(p,b,m);if(reason)return reason;}}
 for(const r of (p.batchComponentProduction?.batches??[]).flatMap(b=>b.reviews).filter(r=>r.confirmedAt)){const member=r.members.find(m=>m.assemblyBatchId===task.assemblyScope?.batchId);if(member){const reason=reviewMemberReason(p,r,member);if(reason)return reason;}}
 return null;
}
export function reviewMemberReason(p,r,member){
 if(!member.scheduling||!member.frozen)return null;
 const members=r.members.map(m=>({key:m.source.itemId,pageId:m.source.pageId,referenceId:m.source.referenceId,sourceSha256:m.source.sha256,listDigest:m.frozen?.listDigest,...m.scheduling,reuses:[]}));
 return batchMemberReason(p,{members},members.find(m=>m.key===member.source.itemId));
}
export function componentBatchBinding(service,task){
 if(task.instance)return null;
 const p=service.current(task.projectId);
 for(const b of batches(p)){const m=b.members.find(m=>m.pageId===task.pageId&&m.referenceId===task.source.id&&m.sourceSha256===task.source.sha256&&m.listDigest===task.listDigest);if(m)return {...copy(b.confirmation),listingPath:m.listingPath,revision:m.revision};}
 return null;
}
export async function validateComponentBatchDependencies(service,task){
 if(task.instance)return;
 const p=service.current(task.projectId),reason=componentBatchReason(service,task);if(reason)fail(reason);
 for(const b of batches(p)){
  const m=b.members.find(m=>m.pageId===task.pageId&&m.referenceId===task.source.id&&m.listDigest===task.listDigest);if(!m)continue;
  for(const reuse of m.reuses){const source=b.members.find(v=>v.key===reuse.sourceKey),original=imageFor(p,source)?.receipt?.members.find(v=>v.componentId===reuse.componentId),version=p.versions.find(v=>v.id===original?.versionId);if(!original?.qualified||!version||version.sha256!==original.sha256||sha(await readFile(original.path))!==original.sha256)fail(`复用 ${reuse.sourceKey}/${reuse.componentId} 的原合格素材待核对，停止实际依赖`);}
 }
}

export function createComponentBatchScheduling(service){
 const pending=new Map();
 function view(id,b){
  const p=service.current(id),members=b.members.map(m=>{const image=imageFor(p,m),reason=batchMemberReason(p,b,m),tasks=(image?.members??[]).map(v=>p.componentGeneration?.tasks.find(t=>t.requestId===v.requestId)),unknown=tasks.some(t=>t?.inFlight||t?.requestStatus==='unknown'),blocked=tasks.find(t=>t?.returnBlock&&!t.returnBlock.resolvedAt),review=tasks.some(t=>t?.status==='saved_pending_review'),qualified=image?.receipt?.members.filter(v=>v.qualified).map(v=>v.componentId)??(image?.members??[]).filter(v=>{const t=p.componentGeneration?.tasks.find(t=>t.requestId===v.requestId);return t?.binding||t?.candidateId||t?.deliveredVersionId;}).map(v=>v.componentId),reuses=m.reuses.map(reuse=>{const source=b.members.find(v=>v.key===reuse.sourceKey),original=imageFor(p,source)?.receipt?.members.find(v=>v.componentId===reuse.componentId);return {...copy(reuse),targetPageId:m.pageId,qualified:!!original?.qualified,...(original?.qualified?{versionId:original.versionId,sourceComponentId:p.versions.find(v=>v.id===original.versionId)?.componentId,sha256:original.sha256,path:original.path}:{})};});
   return {...copy(m),reuses,imageCoordinationId:image?.id??null,receipt:copy(image?.receipt??null),state:image?.receipt?'ended':blocked?blocked.returnBlock.code:unknown?'in_flight':review?'waiting_review':image?.owner?.startedAt?'running':reason?'waiting_dependency':image?.owner?'reserved':'queued',queueReason:reason,qualifiedCount:qualified.length,missing:m.componentIds.filter(id=>!qualified.includes(id))};});
  const missing=members.flatMap(m=>m.missing.map(componentId=>({key:m.key,componentId}))),workflowEnded=members.every(m=>m.receipt?.workflowEnded);
  return {...copy(b),members,total:b.members.reduce((n,m)=>n+m.componentIds.length,0),qualifiedCount:members.reduce((n,m)=>n+m.qualifiedCount,0),missing,workflowEnded,allQualified:workflowEnded&&!missing.length,actualCalls:null,dispatchGranted:false};
 }
 async function register(id,input){
  const operation=(pending.get(id)??Promise.resolve()).catch(()=>{}).then(()=>registerOne(id,input));pending.set(id,operation);try{return await operation;}finally{if(pending.get(id)===operation)pending.delete(id);}
 }
 async function registerOne(id,input){
  const p=service.current(id),binding=input.confirmation;
  if(!binding||!isAbsolute(binding.path??'')||!/^[a-f0-9]{64}$/.test(binding.sha256??''))fail('请引用完整原批次确认路径及摘要');
  const bytes=await readFile(binding.path);if(sha(bytes)!==binding.sha256)fail('完整原批次确认摘要不符');
  const receipt=JSON.parse(bytes),{receipt_sha256,...unsigned}=receipt;
  if(receipt.version!==2||receipt.actor!=='user'||receipt.output_policy!=='transparent-first-v3'||typeof receipt.confirmation_id!=='string'||!receipt.confirmation_id.trim()||!Array.isArray(receipt.entries)||!receipt.entries.length||receipt.batch_size!==receipt.entries.length||sha(canonical(receipt.entries))!==receipt.batch_scope_sha256||sha(canonical(unsigned))!==receipt_sha256)fail('完整原批次确认版本、范围或内部指纹不符');
  if(!Array.isArray(input.members)||input.members.length!==receipt.entries.length||new Set(input.members.map(m=>m.key)).size!==input.members.length||new Set(input.members.map(m=>normalize(m.listingPath??''))).size!==input.members.length||new Set(input.members.map(m=>JSON.stringify([m.pageId,m.referenceId,m.listDigest]))).size!==input.members.length)fail('完整批次范围须唯一覆盖原回执全部源图');
  const members=[];
  for(const value of input.members){
   const entry=receipt.entries.find(e=>pathEqual(e.component_list_path,value.listingPath)),ref=p.referencePlanning?.references.find(r=>r.id===value.referenceId&&!r.deletedAt),draft=p.referencePlanning?.versions.find(d=>d.digest===value.listDigest&&d.basis.pageId===value.pageId);
   if(!entry||!ref||ref.sha256!==value.sourceSha256||!p.pages.some(page=>page.id===value.pageId)||!draft||entry.revision!==value.revision||draft.basis.visualBasis.referenceId!==ref.id)fail('本图源图、权威清单或修订与完整批次范围不符');
   const listing=await readFile(entry.component_list_path);if(sha(listing)!==entry.component_list_sha256||sha(await readFile(ref.path))!==ref.sha256)fail('本图源图或权威清单字节已变化');
   if(!isDeepStrictEqual(rows(listing),draft.rows.map(r=>[r.id,r.name,r.description,r.outputType,r.englishName])))fail('本图权威清单成员须完整对应工程原清单');
   if(typeof value.key!=='string'||!value.key.trim()||typeof value.series!=='string'||!value.series.trim()||!Number.isInteger(value.order)||value.order<0)fail('请为每张图明确唯一标识、系列及顺序');
   members.push({...copy(value),listVersion:draft.version,listingPath:entry.component_list_path,listingSha256:entry.component_list_sha256,componentIds:draft.rows.map(r=>r.id),dependsOn:copy(value.dependsOn??[]),reuses:copy(value.reuses??[])});
  }
  for(const m of members){
   if(members.some(v=>v!==m&&v.series===m.series&&v.order===m.order))fail('同系列图片顺序不能重复');
   if(!Array.isArray(m.dependsOn)||!Array.isArray(m.reuses))fail('跨图依赖及复用须为完整清单');
   if(new Set(m.reuses.map(r=>JSON.stringify([r.sourceKey,r.componentId]))).size!==m.reuses.length||m.reuses.some(r=>typeof r.usage!=='string'||!r.usage.trim()))fail('跨图复用须唯一记录原成员与本图实际用途');
   for(const d of [...m.dependsOn,...m.reuses.map(r=>({key:r.sourceKey,componentIds:[r.componentId]}))]){const source=members.find(v=>v.key===d.key);if(!source||source===m||d.componentIds&&(!Array.isArray(d.componentIds)||!d.componentIds.length||d.componentIds.some(id=>!source.componentIds.includes(id))))fail('跨图依赖或复用必须指向本批实际原成员');}
  }
  const visit=(m,stack=new Set())=>{if(stack.has(m.key))fail('系列顺序与跨图依赖形成循环');const next=new Set([...stack,m.key]);for(const key of new Set([...members.filter(v=>v.series===m.series&&v.order<m.order).map(v=>v.key),...m.dependsOn.map(d=>d.key),...m.reuses.map(r=>r.sourceKey)]))visit(members.find(v=>v.key===key),next);};for(const m of members)visit(m);
  const frozen={confirmation:{path:binding.path,sha256:binding.sha256,confirmationId:receipt.confirmation_id,batchScopeSha256:receipt.batch_scope_sha256,receiptSha256:receipt.receipt_sha256},members};
  const prior=batches(p).find(b=>b.confirmation.confirmationId===receipt.confirmation_id);
  if(prior){if(!isDeepStrictEqual({confirmation:prior.confirmation,members:prior.members},frozen))fail('原完整批次已冻结不同系列或范围，不能覆盖');return {batch:view(id,prior),dispatchGranted:false,replayed:true};}
  for(const b of batches(p))if(b.members.some(m=>members.some(v=>v.pageId===m.pageId&&v.listDigest===m.listDigest)))fail('原图片范围已属于其他批次，保留唯一执行权');
  const b={id:randomUUID(),schema:'component-batch-scheduling-v1',projectId:id,...frozen,createdAt:new Date().toISOString()};
  p.componentBatchScheduling??={batches:[]};p.componentBatchScheduling.batches.push(b);
  try{await service.save(id);}catch(error){p.componentBatchScheduling.batches=p.componentBatchScheduling.batches.filter(v=>v!==b);throw error;}
  return {batch:view(id,b),dispatchGranted:false};
 }
 return {register,list:id=>batches(service.current(id)).map(b=>view(id,b))};
}
