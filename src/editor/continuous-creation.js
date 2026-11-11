import { scopedReferenceInput, scopedReferenceIdentity } from './scoped-references.js';
import {freezeBatchAuthorization,assertBatchAuthorization} from './batch-authorization.js';
import { pageDraft, belongsToCurrentVersion, basisVersionId } from './page-state.js';
import { randomUUID } from 'node:crypto';
import { digest } from './reference-planning.js';
import { ProjectError } from './project-service.js';
import { observationFor } from './component-observations.js';
import { isDeepStrictEqual } from 'node:util';
import { createAssemblyBatch, planAssembly } from './scene-assembly.js';
import { qualifiedVersion, checkedQualifiedVersion, checkReuseAssessment, componentDelivery } from './version-reuse.js';
import { assertPriorProductionPreservation, assertProductionPreservedLayers, freezeProductionReview, matchesProductionContract, matchesProductionReplayScope, productionDraftChange, productionPreservationState } from './production-scope.js';
import { allocateProductionBudgets } from '../../public/editor/business-operation.js';
import { executionStopped } from './unstarted-batch-retirement.js';
import {preDispatchRejection} from '../bridge/server.js';
const copy=value=>structuredClone(value);
const componentType=row=>{const text=`${row.name} ${row.englishName}`;return [/background|背景/i,/button|按钮/i,/panel|frame|面板|框架|底板/i,/coin|icon|金币|图标/i].findIndex(pattern=>pattern.test(text));};
const compatible=(source,target)=>source.outputType===target.outputType&&(componentType(source)<0||componentType(target)<0||componentType(source)===componentType(target));
const atLimit=task=>task?.status==='budget_exhausted'||(task?.events??[]).some(e=>{const r=e.application?.authority?.result;return [r,r?.summary].some(v=>v&&(v.next_action==='stop_at_approved_limit'||v.boundary==='budget_exhausted'||v.budget_exhausted===true));});
function remainingCalls(task){if(!task)return null;if(atLimit(task))return 0;const summaries=(task.events??[]).flatMap(e=>{const r=e.application?.authority?.result;return [r,r?.summary];}),reserved=summaries.map(v=>v?.reserved_calls).filter(Number.isInteger);if(reserved.length)return Math.max(0,task.maxCalls-Math.max(...reserved));const last=task.events?.at(-1)?.at;if(Number.isInteger(task.recovery?.remainingCalls)&&(!last||task.recovery.checkedAt>=last))return task.recovery.remainingCalls;return !task.initialized&&!task.inFlight&&!task.operations?.length?task.maxCalls:null;}
export function createContinuousCreation(service,planning) {
 const state=id=>service.current(id).continuousCreation??={analyses:[]};
 function selectedAnalysis(p,pageId){const s=state(p.id),analyses=s.analyses.filter(a=>belongsToCurrentVersion(p,pageId,a));return analyses.find(a=>a.key===s.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId);}
 function analysisInputDigest(p,a){return p.referencePlanning?.requests.find(r=>r.requestId===a?.requestId)?.context?.inputDigest??a?.draftInputDigest;}
 function draftFor(p,pageId){return pageDraft(p,pageId);}
 function analysisFor(p,pageId,d){const a=selectedAnalysis(p,pageId);if(!a)return {status:d?'completed':'not_started',isCurrentDraft:!!d};const request=p.referencePlanning?.requests.find(r=>r.requestId===a.requestId),status=request?.status??(a.status==='reserved'?'unknown':a.status),isCurrentDraft=status==='completed'&&!!d&&d.basis.inputDigest===analysisInputDigest(p,a);return {key:a.key,requestId:a.requestId,status,instructions:a.instructions,isCurrentDraft,message:isCurrentDraft?'当前清单与采用的分析范围一致。':'当前展示旧范围成果；新分析尚未形成适用清单，请核对原分析状态与候选后继续新范围制作。'};}
 function usableApproval(p,d,row,a){const original=p.referencePlanning.versions.find(v=>v.digest===a.digest),source=d.basis.references.find(r=>r.id===d.basis.visualBasis.referenceId),old=original?.basis.references.find(r=>r.id===original.basis.visualBasis.referenceId);return !executionStopped(p,'approval',a.id)&&a.digest===d.digest&&a.productionAuthorized&&a.actor==='user'&&a.purpose==='production'&&a.route==='transparent-first-v3'&&a.pageId===d.basis.pageId&&a.componentIds.includes(row.id)&&isDeepStrictEqual(original?.rows.find(r=>r.id===row.id),row)&&source?.id===old?.id&&source?.sha256===old?.sha256;}
 function reuseFor(p,d,componentId){return state(p.id).reuseSelections?.find(v=>v.pageId===d.basis.pageId&&v.listDigest===d.digest&&v.componentId===componentId);}
 function matchesReuses(p,d,b){return b.members.every(m=>{const r=reuseFor(p,d,m.componentId);return r?m.kind==='qualified-version'&&m.sourceComponentId===r.sourceComponentId&&m.versionId===r.versionId&&m.assessment===r.assessment:m.kind!=='qualified-version'||b.listDigest===d.digest;});}
 function reuseCandidates(p){return p.versions.flatMap(v=>{try{const {version,task}=qualifiedVersion(service,p.id,v.componentId,v.id);return [{sourceComponentId:v.componentId,versionId:v.id,name:p.components.find(c=>c.id===v.componentId).name,sha256:version.sha256,width:version.width,height:version.height,sourcePageId:task.pageId,sourcePageName:p.pages.find(n=>n.id===task.pageId)?.name??'原页面',sourceSpecification:copy(task.row)}];}catch{return [];}});}
 function completedFor(p,d,row){
  if(d.annotations?.some(a=>a.componentId===row.id)||d.ambiguities.some(a=>a.componentIds.includes(row.id)))return null;
  const task=(p.componentGeneration?.tasks??[]).find(t=>{
   const old=p.referencePlanning.versions.find(v=>v.digest===t.listDigest),before=old?.observations?.find(o=>o.componentId===row.id),after=d.observations?.find(o=>o.componentId===row.id);
   const boundary=o=>o?{referenceBBox:o.referenceBBox,includes:o.includes,excludes:o.excludes}:null;
   return t.listDigest!==d.digest&&!t.instance&&t.binding&&t.pageId===d.basis.pageId&&t.componentId===row.id&&t.source.id===d.basis.visualBasis.referenceId&&t.source.sha256===d.basis.references.find(r=>r.id===t.source.id)?.sha256&&isDeepStrictEqual(t.row,row)&&isDeepStrictEqual(old?.ordinaryTexts,d.ordinaryTexts)&&isDeepStrictEqual(boundary(before),boundary(after));
  });
  if(!task)return null;try{const {version}=qualifiedVersion(service,p.id,task.binding.componentId,task.binding.versionId);return {kind:'qualified-version',componentId:row.id,sourceComponentId:version.componentId,versionId:version.id,sha256:version.sha256,assessment:'沿用本页面相同源图、内容边界与制作规格的已合格单件；普通文字保持独立。'};}catch{return null;}
 }
 async function selectReuse(id,input){return service.candidateOperation(id,async()=>{
  const p=service.current(id),page=service.pageFor(p,input.pageId),d=draftFor(p,page.id);
  if(!d||d.digest!==input.listDigest||!d.rows.some(r=>r.id===input.componentId)||!analysisFor(p,page.id,d).isCurrentDraft)throw new ProjectError('当前页面清单已变化，请重新审阅复用范围',409);
  if(d.ambiguities.some(a=>a.componentIds.includes(input.componentId))&&input.versionId!==null)throw new ProjectError(`组件 ${input.componentId} 内容边界待澄清，请先修订清单`,409);
  if(input.pageDigest!==digest(page))throw new ProjectError('目标页面已变化，请重新审阅复用范围',409);
  if(p.sceneAssembly?.batches.some(b=>b.pageId===page.id&&b.listDigest===d.digest&&b.members.some(m=>m.componentId===input.componentId)))throw new ProjectError('本件已进入冻结装配批次，请沿用原批次；修订范围须保存新的清单版本',409);
  let selection;
  if(input.versionId!==null){
   const {version,task}=await checkedQualifiedVersion(service,id,input.sourceComponentId,input.versionId);
   if(!compatible(task.row,d.rows.find(r=>r.id===input.componentId)))throw new ProjectError('合格素材组件类型或输出类型与目标制作规格不适配',409);
   const assessment=input.assessment??`用户明确选择具体合格版本 ${version.id}，用于 ${input.componentId}；输出类型与目标一致，沿用该版本的造型、功能外观、固定内容、颜色、材质和状态；普通文字独立。`;
   checkReuseAssessment(service,assessment);
   if(version.sha256!==input.sha256)throw new ProjectError('所选合格版本摘要已变化，请重新选择具体素材',409);
   selection={kind:'qualified-version',pageId:page.id,listDigest:d.digest,pageDigest:input.pageDigest,componentId:input.componentId,sourceComponentId:version.componentId,versionId:version.id,sha256:version.sha256,assessment};
  }
  if(service.current(id)!==p||digest(service.pageFor(p,page.id))!==input.pageDigest||draftFor(p,page.id)?.digest!==d.digest)throw new ProjectError('核对素材期间页面或清单已变化，请重新审阅',409);
  const s=state(id);s.reuseSelections=(s.reuseSelections??[]).filter(v=>!(v.pageId===page.id&&v.listDigest===d.digest&&v.componentId===input.componentId));if(selection)s.reuseSelections.push(selection);
  p.revision++;await service.save(id);return {project:copy(p),state:inspect(id,page.id)};
 });}
 function scopeFor(p,d,selected=d.rows.map(r=>r.id)){
  const tasks=p.componentGeneration?.tasks??[],batches=p.sceneAssembly?.batches??[],members=[],blockedComponentIds=[],allocated=new Map();
  for(const a of p.referencePlanning.approvals){const values=new Map();for(const m of batches.flatMap(b=>b.members).filter(m=>m.approvalId===a.id))values.set(m.componentId,m.maxCalls);for(const t of tasks.filter(t=>t.approval.id===a.id))values.set(t.componentId,t.maxCalls);allocated.set(a.id,values);}
  for(const row of d.rows.filter(r=>selected.includes(r.id))){
   const reuseBatch=[...batches].reverse().find(b=>b.pageId===d.basis.pageId&&b.listDigest===d.digest&&b.members.some(m=>m.componentId===row.id&&m.kind==='qualified-version'));
   const reuse=reuseBatch?.members.find(m=>m.componentId===row.id&&m.kind==='qualified-version')??reuseFor(p,d,row.id)??completedFor(p,d,row);
   if(reuse){members.push({...copy(reuse),qualified:!reuse.assetError&&p.versions.some(v=>v.id===reuse.versionId&&v.componentId===reuse.sourceComponentId),remainingCalls:0});continue;}
   const approvals=p.referencePlanning.approvals.filter(a=>usableApproval(p,d,row,a));
   const applicableTasks=tasks.filter(t=>!t.instance&&t.pageId===d.basis.pageId&&t.componentId===row.id&&approvals.some(a=>a.id===t.approval.id)),task=applicableTasks.find(t=>t.binding)??applicableTasks[0];
   const pending=batches.flatMap(b=>b.members).find(m=>m.componentId===row.id&&approvals.some(a=>a.id===m.approvalId));
   const blocked=d.ambiguities.some(a=>a.componentIds.includes(row.id))||(!task&&!pending&&!observationFor(p,d,row));
   if(blocked){blockedComponentIds.push(row.id);continue;}
   let approval=approvals.find(a=>a.id===(task?.approval.id??pending?.approvalId));
   if(!approval)approval=approvals.find(a=>{const allocatedCalls=[...allocated.get(a.id).values()].reduce((n,v)=>n+v,0);return allocated.get(a.id).has(row.id)||allocatedCalls<a.maxCalls;});
   const maxCalls=task?.maxCalls??pending?.maxCalls??(approval?allocated.get(approval.id).get(row.id)??approval.memberBudgets?.find(m=>m.componentId===row.id)?.maxCalls??1:undefined);
   if(approval)allocated.get(approval.id).set(row.id,maxCalls);
   members.push({componentId:row.id,...(approval?{approvalId:approval.id,maxCalls}:{}),...(task?{requestId:task.requestId,qualified:!!componentDelivery(p,task),remainingCalls:remainingCalls(task)}:{}),...(pending&&!task?{requestId:pending.requestId}:{})});
  }
  const existingComponentIds=members.filter(m=>m.approvalId||m.kind==='qualified-version').map(m=>m.componentId),newComponentIds=members.filter(m=>!m.approvalId&&m.kind!=='qualified-version').map(m=>m.componentId);
  return {members,existingComponentIds,newComponentIds,blockedComponentIds,maxNewCalls:newComponentIds.length};
 }
 function productionBatch(id,d,ids){
  const p=service.current(id),pageId=d.basis.pageId;
  const stops=(p.executionStops??[]).filter(stop=>stop.pageId===pageId&&stop.listDigest===d.digest).map(stop=>stop.id);
  const operationId=`continuous-${digest({pageId,listDigest:d.digest,componentIds:ids,...(stops.length?{executionStopIds:stops}:{})}).slice(0,64)}`;
  const prior=p.sceneAssembly?.batches.find(b=>b.listDigest===d.digest&&matchesReuses(p,d,b)&&b.operationId===operationId);
  return {operationId,prior};
 }
 function inspect(id,pageId,selected){const p=service.current(id),page=service.pageFor(p,pageId),d=draftFor(p,page.id);
  if(!d)return {pageId:page.id,draft:null,analysis:analysisFor(p,page.id,d),source:null,cards:[],ordinaryTexts:[],batch:null,assembly:null,scope:{members:[],newComponentIds:[],existingComponentIds:[],blockedComponentIds:[],maxNewCalls:0},details:{analyses:copy(state(id).analyses)}};
  const source=p.referencePlanning.references.find(r=>r.id===d.basis.visualBasis.referenceId),scope=scopeFor(p,d,selected);
  const candidates=(p.sceneAssembly?.batches??[]).filter(b=>!executionStopped(p,'batch',b.id)&&b.listDigest===d.digest&&b.pageId===page.id&&matchesReuses(p,d,b)&&b.source.id===source?.id&&b.source.sha256===source?.sha256&&b.members.every(m=>{const original=p.referencePlanning.versions.find(v=>v.digest===b.listDigest);return isDeepStrictEqual(original?.rows.find(r=>r.id===m.componentId),d.rows.find(r=>r.id===m.componentId));}));
  const batch=candidates.find(b=>b.listDigest===d.digest)??candidates.at(-1)??null,assembly=batch?service.assemblyState(id,batch.id):null;
  const cards=d.rows.map(row=>{const observation=observationFor(p,d,row),member=scope.members.find(m=>m.componentId===row.id),m=assembly?.members.find(m=>m.componentId===row.id),task=p.componentGeneration?.tasks.find(t=>t.requestId===(m?.requestId??member?.requestId));
   const delivery=componentDelivery(p,task),instance=page.instances.find(n=>n.id===(m?.instanceId??delivery?.task.binding?.instanceId)),reuse=reuseFor(p,d,row.id),version=p.versions.find(v=>v.id===(instance?.versionId??(member?.kind==='qualified-version'?member.versionId:delivery?.version.id))&&v.componentId===(instance?.componentId??member?.sourceComponentId??delivery?.version.componentId));
   const status=version?'qualified':d.ambiguities.some(a=>a.componentIds.includes(row.id))?'awaiting_clarification':!observation&&!task?'awaiting_observation':atLimit(task)?'budget_exhausted':task?.requestStatus==='unknown'?'unknown':task?.requestStatus==='failed'?'failed':task?.status??'ready';
   return {componentId:row.id,row:copy(row),observation,status,error:delivery?.supplementation?m?.error??null:task?.error??m?.dispatchError??null,requestId:task?.requestId??m?.requestId??null,taskId:task?.id??null,reuseCandidates:reuseCandidates(p).filter(v=>compatible(v.sourceSpecification,row)).map(v=>({...v,compatibility:`输出类型 ${row.outputType} 一致；${componentType(row)<0||componentType(v.sourceSpecification)<0?'组件类型需核对；':''}对照预览核对目标的造型、内容及状态。`})),...(reuse?{reuse:copy(reuse),reuseError:reuse.pageDigest!==digest(page)&&!candidates.some(b=>b.listDigest===d.digest&&b.members.some(m=>m.componentId===row.id&&m.kind==='qualified-version'))?'目标页面已变化，请重新选择具体合格素材':null}:{}),...(version?{versionId:version.id,...(instance?{instanceId:instance.id}:{})}:{})};});
  return {pageId:page.id,pageDigest:digest(page),reuseCandidates:reuseCandidates(p),draft:copy(d),analysis:analysisFor(p,page.id,d),source:copy(source),cards,ordinaryTexts:copy(d.ordinaryTexts),batch:copy(batch),productionReview:productionPreservationState(service,id,batch),assembly,scope,details:{analyses:copy(state(id).analyses),requests:copy(p.referencePlanning.requests.filter(r=>r.context?.pageId===page.id)),tasks:copy((p.componentGeneration?.tasks??[]).filter(t=>t.pageId===page.id))}};
 }
 async function create(id,input){
  // 同页范围作为持久操作身份，重开及网络重传复用原批次与原批准。
  return service.candidateOperation(id,async()=>{
   const p=service.current(id),pageId=input.pageId;
   if(pageId!==undefined&&!p.pages.some(page=>page.id===pageId)&&(
    typeof input.listDigest==='string'&&p.referencePlanning?.versions?.some(list=>list.basis?.pageId===pageId&&list.digest===input.listDigest)||
    p.deletedPages?.some(record=>record.page.id===pageId&&input.expectedPageDigest===digest(record.page))
   ))throw productionDraftChange(service,'目标页面已删除，请重新审阅制作范围');
   const page=service.pageFor(p,pageId),d=draftFor(p,page.id);if(!d||d.digest!==input.listDigest)throw productionDraftChange(service,'当前清单已变化，请重新审阅范围');
   if(!analysisFor(p,page.id,d).isCurrentDraft)throw productionDraftChange(service,'新分析尚未形成适用清单，请先核对原分析；旧范围成果仍可编辑与导出');
   if(!Array.isArray(input.componentIds)||!input.componentIds.length||new Set(input.componentIds).size!==input.componentIds.length||input.componentIds.some(v=>!d.rows.some(r=>r.id===v)))throw new ProjectError('请选择当前清单中的制作范围');
   const ids=d.rows.filter(r=>input.componentIds.includes(r.id)).map(r=>r.id),{operationId,prior}=productionBatch(id,d,ids);
   const scope=scopeFor(p,d,ids),frozenPage=digest(page);
   if(!prior&&input.expectedPageDigest!==undefined&&input.expectedPageDigest!==frozenPage)throw productionDraftChange(service,'目标页面已变化，请重新审阅本图范围');
   if(!prior&&input.expectedScope!==undefined&&!isDeepStrictEqual(input.expectedScope,{members:scope.members,blockedComponentIds:scope.blockedComponentIds,newComponentIds:scope.newComponentIds}))throw productionDraftChange(service,'组件成员、复用版本或执行范围已变化，请重新审阅本图');
   const priorReview=prior?.confirmation?.productionReview;
   if(input.productionReview!==undefined)assertProductionPreservedLayers(service,page,input.productionReview,priorReview);
   assertPriorProductionPreservation(service,id,prior);
   const productionReview=prior?priorReview:freezeProductionReview(service,p,page,d,scope,input.productionReview);
   if(!prior&&!productionReview)throw new ProjectError('新制作批次须先完成覆盖与保留要求审阅',409);
   if(priorReview&&input.productionReview!==undefined){
    const {preservedLayers,...original}=priorReview;
    const {preservedLayers:ignored,...current}=freezeProductionReview(service,p,page,d,scope,input.productionReview);
    if(!isDeepStrictEqual(original,current))throw productionDraftChange(service,'制作范围与保留要求已变化，请重新审阅新范围；原任务保留');
   }
   for(const member of scope.members.filter(m=>m.kind==='qualified-version')){
    const selected=reuseFor(p,d,member.componentId);if(!prior&&selected&&selected.pageDigest!==frozenPage)throw productionDraftChange(service,'目标页面已变化，请重新选择具体合格素材');
    const {version}=await checkedQualifiedVersion(service,id,member.sourceComponentId,member.versionId);if(selected&&version.sha256!==selected.sha256)throw productionDraftChange(service,'所选合格版本摘要已变化，请重新选择');
   }
   if(service.current(id)!==p||digest(service.pageFor(p,page.id))!==frozenPage||draftFor(p,page.id)?.digest!==d.digest)throw productionDraftChange(service,'核对素材期间页面或清单已变化，请重新审阅');
   if(prior){
    assertBatchAuthorization(service,p,prior);
    if(!matchesProductionContract(prior,input)||!matchesProductionReplayScope(prior,input.expectedScope))throw productionDraftChange(service,'制作契约已变化，请修订清单并重新审阅确认；原批准与任务保留');
    await service.save(id);return {batch:copy(prior),project:copy(p),state:service.assemblyState(id,prior.id)};
   }
   if(!scope.members.length)throw new ProjectError('所选组件均待实际观察或澄清，请补充对应项');
   let createdApprovalId;
   try{
   if(scope.newComponentIds.length){
    if(input.actor!=='user'||input.purpose!=='production')throw new ProjectError('新增制作范围须由实际用户确认');
    if(!Number.isInteger(input.maxCalls)||input.maxCalls<scope.newComponentIds.length)throw new ProjectError('新增调用上限须覆盖新增范围首轮调用');
    const cap=scope.newComponentIds.reduce((n,id)=>n+(d.rows.find(r=>r.id===id).outputType==='单图'?4:6),0);if(input.maxCalls>cap)throw new ProjectError('新增调用上限超过所选组件路线的允许次数');
    if(input.route!==undefined&&input.route!=='transparent-first-v3')throw new ProjectError('当前制作路线须为透明优先');
    const fresh=scope.members.filter(m=>!m.approvalId&&m.kind!=='qualified-version');
    if(input.memberBudgets!==undefined&&(!Array.isArray(input.memberBudgets)||input.memberBudgets.length!==fresh.length||new Set(input.memberBudgets.map(m=>m.componentId)).size!==fresh.length||input.memberBudgets.some(m=>!fresh.some(n=>n.componentId===m.componentId)||!Number.isInteger(m.maxCalls)||m.maxCalls<1||m.maxCalls>(d.rows.find(r=>r.id===m.componentId).outputType==='单图'?4:6))||input.memberBudgets.reduce((n,m)=>n+m.maxCalls,0)!==input.maxCalls))throw new ProjectError('逐件调用额度须唯一覆盖新增成员，且合计等于新增调用上限');
    // 原批准不重复计费，只有本次新增成员进入新批准。
    const approved=await planning.approve(id,{digest:d.digest,componentIds:scope.newComponentIds,route:'transparent-first-v3',maxCalls:input.maxCalls,stopCondition:input.stopCondition,actor:input.actor,purpose:input.purpose,...(input.memberBudgets?{memberBudgets:input.memberBudgets}:{})},{persist:false});
    const a=approved.referencePlanning.approvals.at(-1);createdApprovalId=a.id;let remaining=input.maxCalls;
    const budgets=input.memberBudgets??allocateProductionBudgets(d.rows,scope.newComponentIds,input.maxCalls);
    for(const m of fresh){const calls=budgets.find(b=>b.componentId===m.componentId).maxCalls;m.approvalId=a.id;m.maxCalls=calls;remaining-=calls;}if(remaining)throw new ProjectError('新增调用上限超过所选组件路线的允许次数');
   }else if(input.maxCalls!==undefined&&input.maxCalls!==0)throw new ProjectError('当前范围沿用原批准，新增调用上限应为0');
   // 已持有candidateOperation锁，直接调用公共应用的同一实现，避免嵌套锁。
   const batch=await createAssemblyBatch(service,id,{operationId,pageId:page.id,listDigest:d.digest,confirmation:{authorization:freezeBatchAuthorization(service,p,page,d,scope,input),route:input.route??'transparent-first-v3',maxCalls:input.maxCalls,stopCondition:input.stopCondition,memberBudgets:input.memberBudgets??null,...(productionReview?{productionReview}:{})},members:scope.members.map(m=>m.kind==='qualified-version'?{kind:m.kind,componentId:m.componentId,sourceComponentId:m.sourceComponentId,versionId:m.versionId,assessment:m.assessment}:{componentId:m.componentId,approvalId:m.approvalId,maxCalls:m.maxCalls})});
   return {batch,project:copy(service.current(id)),state:service.assemblyState(id,batch.id)};
   }catch(error){p.referencePlanning.approvals=p.referencePlanning.approvals.filter(a=>a.id!==createdApprovalId);if(p.sceneAssembly)p.sceneAssembly.batches=p.sceneAssembly.batches.filter(b=>b.operationId!==operationId);throw error;}
  });
 }
 async function assemble(id,batchId){
  const batch=service.current(id).sceneAssembly?.batches.find(b=>b.id===batchId),plan=batch?.plans.at(-1);
  if(batch?.enabled===false)return service.assemblyState(id,batchId);
  if(!plan?.autoApply||batch.appliedPlanDigest===plan.digest)return batch?service.assemblyState(id,batchId):null;
  // planAssembly 已冻结实际观察、显示框、具体素材及当前对象；由原应用边界再次保护人工编辑。
  try{const result=await service.applyAssembly(id,{batchId,planDigest:plan.digest,operationId:`continuous-apply-${plan.digest}`,requireEnabled:true});delete batch.automaticAssemblyError;return result.state;}
  catch(error){batch.automaticAssemblyError=error.message;await service.save(id);return service.assemblyState(id,batchId);}
 }
 async function observeDelivery(id,taskId,input){
  let batchId;
  const observation=await service.candidateOperation(id,async()=>{
   const p=service.current(id),task=p.componentGeneration?.tasks.find(t=>t.id===taskId),scope=task?.assemblyScope;
   const batch=p.sceneAssembly?.batches.find(b=>b.id===scope?.batchId&&b.pageId===task.pageId&&b.listDigest===scope.listDigest&&b.members.some(m=>m.requestId===task.requestId&&m.componentId===task.componentId));
   if(!batch||!task.binding)return {status:'pending',message:'保留合格交付；当前没有适用的原装配批次'};
   batchId=batch.id;
   const rejected=message=>{batch.automaticAssemblyError=message;return {status:'rejected',message};};
   if(input?.observationMethod!=='actual-image-review'||input.sourceReferenceId!==batch.source.id||input.sourceSha256!==batch.source.sha256||typeof input.evidence!=='string'||!input.evidence.trim()||!input.image||input.image.componentId&&input.image.componentId!==task.componentId||input.texts!==undefined&&!Array.isArray(input.texts))return rejected('装配观察须来自本件实际源图与合格交付，并绑定原批次成员');
   const page=service.pageFor(p,batch.pageId),image={...copy(input.image),componentId:task.componentId,instanceId:task.binding.instanceId,versionId:task.binding.versionId};
   const texts=[],conflicts=[];
   for(const text of input.texts??[]){
    if(!batch.texts.some(t=>t.textRef===text.textRef)||texts.some(t=>t.textRef===text.textRef)){conflicts.push('普通文字须唯一属于冻结当前页清单');continue;}
    if(text.instanceId){const target=scope.textTargets.find(t=>t.instance.id===text.instanceId),current=page.instances.find(n=>n.id===text.instanceId);if(!target||!current||!isDeepStrictEqual(target.instance,current)||service.targetVersion(id,current)!==target.targetVersion){conflicts.push(`文字 ${text.textRef} 的关联对象已变化，保留人工编辑`);continue;}}
    texts.push(copy(text));
   }
   const saved={componentId:task.componentId,requestId:task.requestId,versionId:task.binding.versionId,image,texts,evidence:input.evidence};
   const observations=copy(batch.deliveryObservations??[]),old=observations.find(o=>o.componentId===task.componentId);
   if(old&&!isDeepStrictEqual(old,saved))return rejected('本件已有不同装配观察，请通过原装配面板明确修订');
   if(!old)observations.push(saved);
   const images=[],observedTexts=new Map();
   for(const item of observations){
    const t=p.componentGeneration.tasks.find(t=>t.requestId===item.requestId),current=page.instances.find(n=>n.id===t?.binding?.instanceId);
    if(!current||current.versionId!==item.versionId){conflicts.push(`组件 ${item.componentId} 当前版本或对象已变化，仅保留其成果`);continue;}
    const placed=batch.imageBindings?.[item.componentId]===current.id&&batch.imageVersions?.[item.componentId]===current.versionId;
    const initial=t.assemblyInitialTarget,untouched=initial&&initial.targetVersion===service.targetVersion(id,current)&&isDeepStrictEqual(initial.instance,current);
    if(!placed&&!untouched)conflicts.push(`组件 ${item.componentId} 已有人工编辑，保留当前位置与尺寸`);
    images.push({...copy(item.image),placeExisting:!placed&&!!untouched,restoreMissing:false});
    for(const text of item.texts){if(!observedTexts.has(text.textRef))observedTexts.set(text.textRef,copy(text));else if(!isDeepStrictEqual(observedTexts.get(text.textRef),text))conflicts.push(`文字 ${text.textRef} 已有不同观察，沿用原冻结归属`);}
   }
   try{
    const plan=await planAssembly(service,id,{batchId:batch.id,sourceReferenceId:batch.source.id,sourceSha256:batch.source.sha256,evidence:observations.map(o=>o.evidence).join('；'),images,texts:[...observedTexts.values()],autoApply:true});
    batch.deliveryObservations=observations;batch.deliveryObservationConflicts=conflicts;await service.save(id);
    return {status:conflicts.length?'partial':'observed',conflicts,planDigest:plan.digest};
   }catch(error){return rejected(error.message);}
  });
  if(batchId){if(observation.status!=='rejected')observation.state=await assemble(id,batchId);await service.save(id);}
  return observation;
 }
 async function analyze(id,input,submit){return service.candidateOperation(id,async()=>{
  const p=service.current(id),page=service.pageFor(p,input.pageId),plan=planning.state(id);
  if(input.visualBasis?.mode!=='uploaded'||!Array.isArray(input.referenceIds)||!input.referenceIds.length||new Set(input.referenceIds).size!==input.referenceIds.length)throw new ProjectError('请采用明确的整体视觉依据');
  const usage=await scopedReferenceInput(service,planning,id,input.referenceBindings===undefined?plan.pageReferenceUsages?.[page.id]??{}:input);
  input={...input,...usage,referenceIds:[...new Set([...input.referenceIds,...(usage.referenceBindings??[]).map(b=>b.referenceId)])]};
  const references=input.referenceIds.map(id=>{const r=plan.references.find(r=>r.id===id);if(!r||r.deletedAt)throw new ProjectError('参考图已删除，请先恢复或重新选择');return r;});
  if(!references.some(r=>r.id===input.visualBasis.referenceId))throw new ProjectError('整体视觉依据须在所选参考中');
  for(const ref of references)await planning.image(id,ref.id);
  const referenceIdentity=values=>values.map(r=>({id:r.id,sha256:r.sha256,role:r.role})).sort((a,b)=>a.id.localeCompare(b.id));
  const matches=b=>digest(scopedReferenceIdentity(b))===digest(scopedReferenceIdentity(usage))&&b?.pageId===page.id&&(b.page?.width??b.width)===page.width&&(b.page?.height??b.height)===page.height&&b.visualBasis?.mode==='uploaded'&&b.visualBasis.referenceId===input.visualBasis.referenceId&&Array.isArray(b.references)&&digest(referenceIdentity(b.references))===digest(referenceIdentity(references));
  const s=state(id),recentRecord=[selectedAnalysis(p,page.id),...[...s.analyses].reverse()].find(matches),recentRequest=[...plan.requests].reverse().find(r=>matches(r.context)),draft=[...plan.versions].reverse().find(d=>matches(d.basis));
  // 当前适用成果可直接续接；明确修订分析要求才产生新的业务身份。
  const rawInstructions=input.instructions??recentRecord?.instructions??recentRequest?.context.instructions??draft?.basis.instructions??'实际观察当前页面，识别图片组件与独立普通文字，并记录观察边界';if(typeof rawInstructions!=='string'||!rawInstructions.trim()||rawInstructions.length>12000)throw new ProjectError('分析要求须为1至12000字');
  const instructions=rawInstructions.trim(),visualBasis={mode:'uploaded',referenceId:input.visualBasis.referenceId};
  const identity={...(input.batchSource?{batchSource:copy(input.batchSource)}:{}),protocol:'continuous-analysis-v1',...usage,projectId:id,pageId:page.id,interfaceId:p.conversationBindings.interfaces.find(i=>i.pageIds.includes(page.id))?.id,interfaceVersionId:basisVersionId(p,{visualBasis}),width:page.width,height:page.height,references:references.map(r=>({id:r.id,sha256:r.sha256,role:r.role})).sort((a,b)=>a.id.localeCompare(b.id)),visualBasis,instructions,analysisRevision:input.analysisRevision??null};
  const isClosed=a=>a?.status==='closed'||plan.requests.some(r=>r.requestId===a?.requestId&&r.status==='closed');
  const closed=[...plan.requests].reverse().find(r=>r.status==='closed'&&matches(r.context)&&r.context.instructions.trim()===instructions);
  const key=digest({...identity,...(closed?{afterClosedRequestId:closed.requestId}:{})}),prior=[...s.analyses].reverse().find(a=>a.key===key&&!isClosed(a)),matchingDraft=!input.analysisRevision&&[...plan.versions].reverse().find(d=>matches(d.basis)&&d.basis.instructions.trim()===instructions),existing=!input.analysisRevision&&[...plan.requests].reverse().find(r=>r.status!=='closed'&&matches(r.context)&&r.context.instructions.trim()===instructions);
  const targetRequestId=prior?.requestId??existing?.requestId;
  if(plan.requests.some(r=>r.context?.pageId===page.id&&!['completed','failed','closed'].includes(r.status)&&r.requestId!==targetRequestId)||s.analyses.some(a=>a.pageId===page.id&&['reserved','unknown'].includes(a.status)&&!plan.requests.some(r=>r.requestId===a.requestId)&&a.key!==key))throw new ProjectError('原分析仍待核实；请先核对原分析状态与返回，再明确修改要求或来源，不能重复投递',409);
  const activate=async record=>{if(!p.visualDrafts?.pageSelections?.[page.id]&&p.visualDrafts?.selection?.pageId!==page.id){const versions=plan.pageVersionSelections??={},versionId=basisVersionId(p,record);if(versions[page.id]!==versionId)service.bumpTargets(id,page.instances.map(i=>i.id));versions[page.id]=versionId;}(s.selectedAnalyses??={})[page.id]=record.key;await service.save(id);const currentDraft=draftFor(p,page.id),analysis=analysisFor(p,page.id,currentDraft);return {...copy(record),status:analysis.status,reused:true,draft:analysis.isCurrentDraft?copy(currentDraft):null,analysis};};
  const dispatch=async(record,submission)=>{
   try{const submitted=await submit(submission);record.status=submitted.status;delete record.submissionFailure;delete record.error;}
   catch(error){const rejected=preDispatchRejection(error);record.status=rejected?.requestId===record.requestId?'blocked_before_dispatch':'unknown';record.error=error.message;if(record.status==='blocked_before_dispatch')record.submissionFailure={...rejected,input:copy(submission)};else delete record.submissionFailure;await service.save(id);throw error;}
  };
  if(prior){
   // 仅恢复尚未进入桥请求账本的原派发前登记；桥仍按同一requestId核对去重。
   const failure=prior.submissionFailure,knownRejection=prior.status==='blocked_before_dispatch'&&failure?.protocol==='bridge-pre-dispatch-rejection-v1'&&['resolve-target','prepare-request','verify-prepared-request'].includes(failure.phase)&&Number.isFinite(Date.parse(failure.rejectedAt))&&failure.requestId===prior.requestId&&failure.input?.requestId===prior.requestId&&failure.input.text===prior.instructions&&failure.input.context?.projectId===id&&failure.input.context.pageId===prior.pageId&&failure.inputSha256===digest({text:failure.input.text,context:failure.input.context});
   if((prior.status==='reserved'||knownRejection)&&!plan.requests.some(r=>r.requestId===prior.requestId)){
    const submission=knownRejection?copy(failure.input):{requestId:prior.requestId,text:prior.instructions,context:{projectId:id,pageId:prior.pageId,...scopedReferenceIdentity(prior),referenceIds:copy(input.referenceIds),visualBasis:copy(prior.visualBasis),observationProtocol:'actual-image-review-v1'}};
    prior.status='reserved';delete prior.submissionFailure;await service.save(id);await dispatch(prior,submission);await service.save(id);
   }
   return activate(prior);
  }
  if(matchingDraft){const record={key,...identity,requestId:null,status:'completed',draftInputDigest:matchingDraft.basis.inputDigest};s.analyses.push(record);return activate(record);}
  const record={key,...identity,requestId:existing?.requestId??randomUUID(),status:existing?.status??'reserved'};
  s.analyses.push(record);(s.selectedAnalyses??={})[page.id]=key;await service.save(id);
  if(existing)return activate(record);
  await dispatch(record,{requestId:record.requestId,text:instructions,context:{projectId:id,pageId:page.id,...scopedReferenceIdentity(usage),referenceIds:input.referenceIds,visualBasis:input.visualBasis,observationProtocol:'actual-image-review-v1'}});
  await service.save(id);return {...copy(record),reused:false,draft:null};
 });}
 return {analyze,inspect,productionBatch,create,assemble,observeDelivery,selectReuse};
}
