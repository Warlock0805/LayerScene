import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const keys=['layout','text','values','overlay','artwork','changeArea'];
export function productionDraftChange(service,message){
 // 冻结依据的校验发生在制作写入之前，其他已完成的工程改动不会影响此请求的派发判定。
 return Object.assign(service.editError(message,409),{draftChanges:[message],notDispatched:true});
}
export function styleProductionBatchKey(creationId,listDigest,ids){
 const digest=createHash('sha256').update(JSON.stringify({listDigest,ids})).digest('hex');
 return 'style-page-'+creationId+'-'+digest.slice(0,32);
}
export function assertProductionPreservedLayers(service,page,...reviews){
 for(const review of reviews){
  const ids=review?.preservedLayerIds;
  if(Array.isArray(ids)&&ids.some(id=>typeof id==='string'&&!page.instances.some(layer=>layer.id===id)))throw productionDraftChange(service,'保留图层已变化，请重新审阅原画布');
 }
}
export function assertPriorProductionPreservation(service,id,batch){
 if(batch&&productionPreservationState(service,id,batch).status==='failed')throw productionDraftChange(service,'保留图层已变化，请重新审阅原画布');
}
export function matchesProductionContract(batch,input){
 const original=batch.confirmation&&Object.fromEntries(['route','maxCalls','stopCondition','memberBudgets'].map(key=>[key,batch.confirmation[key]]));
 return !original||!(input.stopCondition!==undefined&&input.stopCondition!==original.stopCondition||
  input.route!==undefined&&input.route!==original.route||
  input.maxCalls!==0&&!isDeepStrictEqual(original,{route:input.route??'transparent-first-v3',maxCalls:input.maxCalls,stopCondition:input.stopCondition,memberBudgets:input.memberBudgets??null}));
}
export function matchesProductionReplayScope(batch,scope){
 if(scope===undefined)return true;
 return Array.isArray(scope?.members)&&scope.members.length===batch.members.length&&scope.members.every(member=>{
  const original=batch.members.find(item=>item.componentId===member?.componentId);
  if(!original)return false;
  if(member.kind!=='qualified-version')return original.kind!=='qualified-version';
  const sha256=member.sha256??member.source?.sha256;
  return original.kind==='qualified-version'&&original.sourceComponentId===member.sourceComponentId&&original.versionId===member.versionId&&original.assessment===member.assessment&&
   (sha256===undefined||original.source?.sha256===sha256);
 });
}
// 范围只描述已批准成员，不从文字依赖推导或增加制作与额度。
export function freezeProductionReview(service,project,page,draft,scope,value){
 if(value===undefined)return null;
 const fail=message=>{throw service.editError(message,409);};
 if(!['full','partial'].includes(value.coverage)||!keys.every(k=>typeof value.preservation?.[k]==='string'&&value.preservation[k].trim()&&value.preservation[k].length<=4000))fail('请分别审阅布局、普通文字、数值、蒙层、美术及变化区域');
 const componentIds=scope.members.map(m=>m.componentId),omittedComponentIds=draft.rows.filter(r=>!componentIds.includes(r.id)).map(r=>r.id);
 const dependencies=value.textDependencies;
 if(!Array.isArray(dependencies)||dependencies.length!==draft.ordinaryTexts.length||dependencies.some((d,i)=>d.textIndex!==i||d.content!==draft.ordinaryTexts[i].content||!['unknown','none','component'].includes(d.kind)||d.kind==='component'&&!draft.rows.some(r=>r.id===d.componentId)))fail('普通文字与底板依赖已变化，请重新审阅');
 const unresolved=dependencies.filter(d=>d.kind==='unknown'||d.kind==='component'&&!componentIds.includes(d.componentId)).map(d=>`文字“${d.content}”的底板${d.kind==='unknown'?'待核对':` ${d.componentId} 未制作`}`);
 if(value.coverage==='full'&&(omittedComponentIds.length||unresolved.length))fail('完整界面范围仍有未制作成员或文字底板待核对，请修订范围或选择部分成员；不会自动增加制作');
 if(!Array.isArray(value.preservedLayerIds)||new Set(value.preservedLayerIds).size!==value.preservedLayerIds.length||value.preservedLayerIds.some(id=>!page.instances.some(n=>n.id===id)))fail('保留图层已变化，请重新审阅原画布');
 return {coverage:value.coverage,componentIds,omittedComponentIds,reusedComponentIds:scope.members.filter(m=>m.kind==='qualified-version').map(m=>m.componentId),textDependencies:structuredClone(dependencies),unresolved,preservation:Object.fromEntries(keys.map(k=>[k,value.preservation[k].trim()])),preservedLayerIds:[...value.preservedLayerIds],preservedLayers:page.instances.filter(n=>value.preservedLayerIds.includes(n.id)).map(instance=>({instance:structuredClone(instance),targetVersion:service.targetVersion(project.id,instance)}))};
}

// 图层不变是结构保留证据；最终像素与模型外观仍由独立整屏审核判定。
export function productionPreservationState(service,id,batch){
 const review=batch?.confirmation?.productionReview;
 if(!review)return {status:'unreviewed',coverage:'unreviewed',issues:['本批尚无结构化制作范围审阅']};
 const page=service.pageFor(service.current(id),batch.pageId);
 const changed=(review.preservedLayers??[]).filter(({instance,targetVersion})=>{const now=page.instances.find(n=>n.id===instance.id);return !now||!isDeepStrictEqual(now,instance)||service.targetVersion(id,now)!==targetVersion;}).map(({instance})=>`保留图层“${instance.name}”已变化`);
 return {status:changed.length?'failed':'pending-visual-review',coverage:review.coverage,issues:[...changed,...review.unresolved,...(review.coverage==='partial'?['本批为部分成员，不能作为完整界面合格']:[])],preservedLayerIds:review.preservedLayerIds};
}
