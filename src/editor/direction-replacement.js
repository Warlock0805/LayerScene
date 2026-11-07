import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {withHostImageAdmission} from './host-image-capacity.js';

const copy=v=>structuredClone(v),fail=message=>{throw new ProjectError(message,409);};
const records=p=>p.directionReplacements?.records??[];
const approvalId=t=>t.approval?.id??t.approvalId;
const scopeKey=a=>a.requestId??`${a.stage}:${a.approvalId}:${a.pageId}:${a.componentId}`;
export function directionReplacementFor(p,t){
 return records(p).find(r=>r.affected.some(a=>a.requestId&&a.requestId===t.requestId||a.stage==='component'&&a.approvalId===approvalId(t)&&a.pageId===t.pageId&&a.componentId===t.componentId||a.stage==='visual'&&a.approvalId===approvalId(t)&&a.pageId===t.pageId));
}
export function assertDirectionDispatch(p,t){if(directionReplacementFor(p,t))fail('原方向已替换，停止该范围的新生成与重试；已发出的返回继续归原版本保存和审核');}
export function createDirectionReplacement(service,{onReplaced=async()=>{}}={}){
 function candidates(p){return [...(p.componentGeneration?.tasks??[]).map(t=>({stage:'component',requestId:t.requestId,taskId:t.id,pageId:t.pageId,interfaceVersionId:t.interfaceVersionId??null,imageCoordinationId:t.imageCoordinationId??null,batchId:t.assemblyScope?.batchId??null,listDigest:t.listDigest,componentId:t.componentId,approvalId:t.approval.id,maxCalls:t.maxCalls,attemptId:t.attempt?.attempt_id??null,inFlight:!!t.inFlight})),...(p.visualDrafts?.attempts??[]).map(a=>({stage:'visual',requestId:a.requestId,taskId:a.id,pageId:a.context?.pageId,interfaceVersionId:a.context?.interfaceVersionId??null,approvalId:a.approvalId,maxCalls:p.visualDrafts.approvals.find(v=>v.id===a.approvalId)?.maxCalls??null,attemptId:a.id,inFlight:!!a.dispatchedAt&&!a.completedAt}))];}
 async function submit(id,input){return withHostImageAdmission(service,async()=>{
  const p=service.current(id);
  if(input.intent!=='replace'||input.confirmed!==true||typeof input.operationId!=='string'||!/^[-\w]{1,100}$/.test(input.operationId)||typeof input.requirements!=='string'||!input.requirements.trim()||input.requirements.length>4000||!Array.isArray(input.targets)||!input.targets.length)fail('请明确提交替换要求、确认及具体原请求或版本范围；草稿与独立备选沿原入口保存');
  const prior=records(p).find(r=>r.operationId===input.operationId);
  if(prior){if(!isDeepStrictEqual(prior.input,input))fail('同一替换操作已有不同范围或要求');await onReplaced(id,prior);return {replacement:copy(prior),dispatchGranted:false,replayed:true};}
  const all=candidates(p),affected=[];
  for(const approval of p.referencePlanning?.approvals??[]){
   if(!approval.productionAuthorized)continue;
   for(const componentId of approval.componentIds){
    if(all.some(a=>a.stage==='component'&&a.approvalId===approval.id&&a.componentId===componentId))continue;
    const image=p.componentImageCoordination?.images.find(i=>i.pageId===approval.pageId&&i.listDigest===approval.digest&&i.members.some(m=>m.componentId===componentId)),member=image?.members.find(m=>m.componentId===componentId),batch=p.sceneAssembly?.batches.find(b=>b.pageId===approval.pageId&&b.members.some(m=>m.approvalId===approval.id&&m.componentId===componentId)),original=batch?.members.find(m=>m.approvalId===approval.id&&m.componentId===componentId);
    all.push({stage:'component',requestId:member?.requestId??original?.requestId??null,taskId:null,pageId:approval.pageId,interfaceVersionId:approval.interfaceVersionId??null,imageCoordinationId:image?.id??null,batchId:batch?.id??null,listDigest:approval.digest,componentId,approvalId:approval.id,maxCalls:approval.memberBudgets?.find(m=>m.componentId===componentId)?.maxCalls??null,attemptId:null,inFlight:false});
   }
  }
  for(const target of input.targets){
   if(!target||!['requestId','imageCoordinationId','pageId'].some(key=>typeof target[key]==='string'&&target[key].trim())||['requestId','imageCoordinationId','pageId','interfaceVersionId'].some(key=>Object.hasOwn(target,key)&&(typeof target[key]!=='string'||!target[key].trim()))||Object.keys(target).some(key=>!['requestId','imageCoordinationId','pageId','interfaceVersionId','componentIds'].includes(key))||target.componentIds&&(!Array.isArray(target.componentIds)||!target.componentIds.length))fail('替换目标须绑定具体原请求、图片任务或页面版本及可选成员');
   const matches=all.filter(a=>(!target.requestId||a.requestId===target.requestId)&&(!target.imageCoordinationId||a.imageCoordinationId===target.imageCoordinationId)&&(!target.pageId||a.pageId===target.pageId)&&(!target.interfaceVersionId||a.interfaceVersionId===target.interfaceVersionId)&&(!target.componentIds||target.componentIds.includes(a.componentId)));
   if(!matches.length||target.componentIds?.some(id=>!matches.some(a=>a.componentId===id)))fail('替换范围未匹配原任务，请明确具体原请求或成员；其他独立范围继续');
   affected.push(...matches);
  }
  // 实际跨图依赖传播；系列先后关系本身不代表素材内容发生变化。
  const graphs=[...(p.componentBatchScheduling?.batches??[]),...(p.batchComponentProduction?.batches??[]).flatMap(b=>b.reviews).filter(r=>r.confirmedAt).map(r=>({members:r.members.filter(m=>m.scheduling&&m.frozen).map(m=>({key:m.source.itemId,pageId:m.source.pageId,listDigest:m.frozen.listDigest,dependsOn:m.scheduling.dependsOn??[],reuses:[]}))}))];
  for(let changed=true;changed;){changed=false;for(const b of graphs)for(const m of b.members){
   const depends=[...m.dependsOn,...m.reuses.map(r=>({key:r.sourceKey,componentIds:[r.componentId]}))];
   if(!depends.some(d=>{const source=b.members.find(v=>v.key===d.key);return source&&affected.some(a=>a.pageId===source.pageId&&a.listDigest===source.listDigest&&(!d.componentIds||d.componentIds.includes(a.componentId)));}))continue;
   for(const a of all.filter(a=>a.pageId===m.pageId&&a.listDigest===m.listDigest))if(!affected.some(v=>scopeKey(v)===scopeKey(a))){affected.push({...a,dependency:true});changed=true;}
  }}
  const unique=[...new Map(affected.map(a=>[scopeKey(a),a])).values()],replacement={id:randomUUID(),schema:'direction-replacement-v1',operationId:input.operationId,input:copy(input),requirements:input.requirements,targets:copy(input.targets),affected:copy(unique),createdAt:new Date().toISOString(),newDirection:{status:'requires_scope_and_budget_review',budgetGranted:false}};
  p.directionReplacements??={records:[]};p.directionReplacements.records.push(replacement);p.revision++;
  try{await service.save(id);}catch(error){p.directionReplacements.records=p.directionReplacements.records.filter(r=>r!==replacement);throw error;}
  await onReplaced(id,replacement);
  return {replacement:copy(replacement),project:copy(p),dispatchGranted:false};
 });}
 return {submit,list:id=>({replacements:copy(records(service.current(id))),dispatchGranted:false})};
}
