import {directionReplacementFor} from './direction-replacement.js';
import { pageDraft, basisVersionId, belongsToCurrentVersion } from './page-state.js';
import { assertExistingAssetsScope } from './existing-assets-scope.js';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { changedLayerIds, assertEditable, validateLayerOrganization } from './layer-operations.js';
import { isDeepStrictEqual } from 'node:util';
import { guardRedesignProduction, guardRedesignLayers } from './scene-redesign.js';
import { checkedQualifiedVersion, checkReuseAssessment, componentDelivery } from './version-reuse.js';
import { guardStylePageMembers } from './style-pages.js';
import { requestArtifact, assertBatchExecution } from './portable-project.js';
import { pageCloseoutState } from './page-closeout.js';
import { assertPriorProductionPreservation, freezeProductionReview, productionPreservationState } from './production-scope.js';
import { assertBatchAuthorization } from './batch-authorization.js';
const copy=value=>structuredClone(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(service,message)=>{throw service.editError(message,409);};
const state=(service,id)=>service.current(id).sceneAssembly??={batches:[],operations:[]};
const batchOf=(service,id,batchId)=>{const b=state(service,id).batches.find(b=>b.id===batchId);if(!b)fail(service,'装配批次不存在');return b;};
const opId=(s,value)=>{if(typeof value!=='string'||!/^[\w-]{1,100}$/.test(value))fail(s,'需要稳定的操作标识');};
const pageHash=page=>hash(page);
const approvedMemberDelivery=(project,member,task)=>task?.approval.id===member.approvalId?componentDelivery(project,task):null;
const textAssociations=(b,page,texts=[])=>b.texts.map(text=>({textRef:text.textRef,instanceId:texts.find(m=>m.textRef===text.textRef)?.instanceId??b.textBindings?.[text.textRef]??page.instances.find(n=>n.assembly?.batchId===b.id&&n.assembly.textRef===text.textRef)?.id}));
function textAssociationConflicts(associations){
 const ids=new Set(),conflicts=new Set();for(const m of associations)if(m.instanceId){if(ids.has(m.instanceId))conflicts.add(m.instanceId);ids.add(m.instanceId);}return conflicts;
}
function assertIndependentTexts(service,associations){
 if(textAssociationConflicts(associations).size)fail(service,'不同普通文字条目必须关联独立文字实例');
}

function appliedLayerRanks(project,page,batch){
 const ranks=new Map();
 for(const prior of project.sceneAssembly.batches){
  if(prior.pageId!==page.id||prior.listDigest!==batch.listDigest||prior.interfaceVersionId!==batch.interfaceVersionId)continue;
  const plan=prior.plans.find(p=>p.digest===prior.appliedPlanDigest);if(!plan)continue;
  for(const item of plan.images){
   const id=prior.imageBindings?.[item.componentId],layer=page.instances.find(n=>n.id===id);
   if(layer?.type==='image'&&layer.versionId===prior.imageVersions?.[item.componentId])ranks.set(id,item.z);
  }
  for(const item of plan.texts){const id=prior.textBindings?.[item.textRef];if(page.instances.some(n=>n.id===id&&n.type==='text'))ranks.set(id,item.z);}
 }
 return ranks;
}

const bounds=(s,p)=>{if(!p||Object.keys(p).some(k=>!['x','y','width','height','rotation'].includes(k))||!['x','y','width','height'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<=100000)||p.width<=0||p.height<=0||(p.rotation!==undefined&&(!Number.isFinite(p.rotation)||Math.abs(p.rotation)>100000)))fail(s,'布局需要有效的位置、显示尺寸与旋转');return {...p,rotation:p.rotation??0};};
export async function createAssemblyBatch(service,id,input,{persist=true}={}){
 const p=service.current(id),s=state(service,id);opId(service,input.operationId);
 const prior=s.batches.find(b=>b.operationId===input.operationId);if(prior){if(!isDeepStrictEqual(prior.input,input))fail(service,'批次操作标识已有其他范围');if(persist)await service.save(id);return copy(prior);}
 const page=service.pageFor(p,input.pageId),planning=p.referencePlanning,d=planning?.versions?.find(v=>v.digest===input.listDigest);
 const frozen=input.confirmation?.existingAssets;
 const assertFrozen=()=>{
  if(!frozen)return;
  if(!input.confirmation.expectedBinding||input.confirmation.maxNewCalls!==0||input.operationId!==frozen.operationId||input.listDigest!==frozen.listDigest||
   !isDeepStrictEqual(input.confirmation.frozenLayout,frozen.layout)||!Array.isArray(input.members)||input.members.length!==2||
   !input.members.every(m=>m.kind==='qualified-version'&&frozen.members?.some(f=>f.componentId===m.componentId&&f.sourceComponentId===m.sourceComponentId&&f.versionId===m.versionId)))fail(service,'已有素材装配须沿用原冻结操作、具体版本与零图片范围');
  assertExistingAssetsScope(service,p,page,frozen,{start:true});
 };
 assertFrozen();
 if(!d||d.basis.pageId!==page.id)fail(service,'批次须绑定已保存的页面清单版本');
 if(!belongsToCurrentVersion(p,page.id,d.basis)||pageDraft(p,page.id)?.digest!==d.digest)fail(service,'界面版本或清单已变化，请核对原版本后创建批次');
 guardRedesignProduction(service,id,page.id,d.digest);
 guardStylePageMembers(service,id,page.id,d.digest,input.members);
 if(!Array.isArray(input.members)||!input.members.length||new Set(input.members.map(m=>m.componentId)).size!==input.members.length)fail(service,'批次组件范围无效');
 const members=await Promise.all(input.members.map(async m=>{
  if(m.kind==='qualified-version'){
   const row=d.rows.find(r=>r.id===m.componentId);if(!row)fail(service,'复用成员须属于目标页清单');
   if(['approvalId','maxCalls','requestId','taskId'].some(k=>k in m))fail(service,'合格版本引用不接受生产批准、调用分配或生成请求');
   checkReuseAssessment(service,m.assessment);
   const {version,task}=await checkedQualifiedVersion(service,id,m.sourceComponentId,m.versionId);
   return {kind:'qualified-version',componentId:row.id,name:row.name,sourceComponentId:version.componentId,versionId:version.id,assessment:m.assessment,source:{taskId:task.id,versionId:version.id,sha256:version.sha256},sourceSpecification:copy(task.row)};
  }
  if(m.kind!==undefined&&m.kind!=='production')fail(service,'装配成员类型无效');
  const row=d.rows.find(r=>r.id===m.componentId),a=planning.approvals.find(a=>a.id===m.approvalId),approvedDraft=planning.versions.find(v=>v.digest===a?.digest);
  if(!row||!a?.productionAuthorized||a.actor!=='user'||a.purpose!=='production'||a.pageId!==page.id||!a.componentIds.includes(row.id)||!isDeepStrictEqual(approvedDraft?.rows.find(r=>r.id===row.id),row)||approvedDraft?.basis.visualBasis.referenceId!==d.basis.visualBasis.referenceId)fail(service,'批次成员须有适用的实际用户批准');
  const tasks=p.componentGeneration?.tasks??[],task=tasks.find(t=>t.approval.id===a.id&&t.componentId===row.id&&t.pageId===page.id&&!t.instance);
  const pending=s.batches.flatMap(b=>b.members).find(v=>v.approvalId===a.id&&v.componentId===row.id);
  if(pending&&pending.maxCalls!==m.maxCalls)fail(service,'成员分配须沿用原批次上限');
  if(!Number.isInteger(m.maxCalls)||m.maxCalls<1||m.maxCalls>a.maxCalls||m.maxCalls>(row.outputType==='单图'?4:6)||task&&task.maxCalls!==m.maxCalls)fail(service,'成员分配须沿用原任务上限且符合批准');
  if(a.memberBudgets&&a.memberBudgets.find(v=>v.componentId===row.id)?.maxCalls!==m.maxCalls)fail(service,'成员分配与用户确认的逐件额度不符');
  return {componentId:row.id,name:row.name,approvalId:a.id,listDigest:a.digest,maxCalls:m.maxCalls,requestId:task?.requestId??pending?.requestId??randomUUID(),taskId:task?.id??null};
 }));
 if(service.current(id)!==p||!p.pages.includes(page)||!planning.versions.includes(d))fail(service,'读取复用原图期间目标工程已变化，请重试');
 assertFrozen();
 for(const a of planning.approvals){
  const allocations=new Map();
  for(const m of [...s.batches.flatMap(b=>b.members),...members].filter(m=>m.approvalId===a.id))allocations.set(m.componentId,m.maxCalls);
  for(const task of p.componentGeneration?.tasks.filter(t=>t.approval.id===a.id)??[])allocations.set(task.componentId,task.maxCalls);
  if([...allocations.values()].reduce((n,calls)=>n+calls,0)>a.maxCalls)fail(service,'批次分配超过原批准剩余额度');
 }
 const source=planning.references.find(r=>r.id===d.basis.visualBasis.referenceId);if(!source)fail(service,'整体视觉依据缺失');
 const productionReview=freezeProductionReview(service,p,page,d,{members},input.confirmation?.productionReview);
 const b={id:randomUUID(),operationId:input.operationId,input:copy(input),productionReviewRequired:true,pageId:page.id,interfaceId:d.basis.interfaceId??p.conversationBindings.interfaces.find(i=>i.pageIds.includes(page.id))?.id,interfaceVersionId:basisVersionId(p,d.basis),analysisRequestId:d.basis.requestId??null,pageWidth:page.width,pageHeight:page.height,listDigest:d.digest,source:copy(source),members,texts:d.ordinaryTexts.map((v,i)=>({...copy(v),textRef:`${d.digest}:T${String(i+1).padStart(3,'0')}`})),plans:[],createdAt:new Date().toISOString()};
 if(input.confirmation)b.confirmation={...copy(input.confirmation),...(productionReview?{productionReview}:{})};
 // 同页同版本的清单文字具有稳定身份；只沿用唯一且仍存在的明确关联。
 const peers=s.batches.filter(prior=>prior.pageId===b.pageId&&prior.listDigest===b.listDigest&&prior.interfaceVersionId===b.interfaceVersionId);
 for(const text of b.texts){const ids=new Set(peers.map(prior=>prior.textBindings?.[text.textRef]).filter(id=>page.instances.some(n=>n.id===id&&n.type==='text')));if(ids.size===1)(b.textBindings??={})[text.textRef]=[...ids][0];}
 s.batches.push(b);p.revision++;if(persist)await service.save(id);return copy(b);
}
export async function planAssembly(service,id,input){
 const p=service.current(id),b=batchOf(service,id,input.batchId),page=service.pageFor(p,b.pageId);
 if(input.sourceReferenceId!==b.source.id||input.sourceSha256!==b.source.sha256||typeof input.evidence!=='string'||!input.evidence.trim())fail(service,'布局必须指向冻结视觉依据并记录观察来源');
 if(!Array.isArray(input.images)||!Array.isArray(input.texts))fail(service,'布局须分别列出图片和普通文字');
 const keys=new Set();
 const images=input.images.map(m=>{
  if(!b.members.some(n=>n.componentId===m.componentId)||keys.has(m.componentId))fail(service,'布局图片归属无效');
  keys.add(m.componentId);
  const placement=bounds(service,m.placement);
  return {...copy(m),placement:{...placement,width:Math.max(1,Math.round(placement.width)),height:Math.max(1,Math.round(placement.height))}};
 });
 const texts=input.texts.map(m=>{const text=b.texts.find(n=>n.textRef===m.textRef);if(!text||keys.has(m.textRef))fail(service,'文字须使用本清单稳定归属');keys.add(m.textRef);service.validateText({content:text.content,role:text.classification==='variable'?'value':'ordinary',style:m.style});return {...copy(m),placement:bounds(service,m.placement)};});
 assertIndependentTexts(service,textAssociations(b,page,texts));
 for(const m of [...images,...texts])if(!Number.isFinite(m.z)||typeof m.evidence!=='string'||!m.evidence.trim())fail(service,'每个布局成员须记录层级和观察依据');
 for(const m of images){
  const box=m.referenceBBox;
  if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[0]<0||box[1]<0||box[2]<=box[0]||box[3]<=box[1]||box[2]>b.source.width||box[3]>b.source.height)fail(service,'图片参考框超出冻结视觉依据');
  const member=b.members.find(v=>v.componentId===m.componentId),task=p.componentGeneration?.tasks.find(t=>t.requestId===member.requestId);
  if(task?.identity?.bbox&&!isDeepStrictEqual(box,task.identity.bbox))fail(service,'图片参考框与原任务冻结身份不符');
  const binding=approvedMemberDelivery(p,member,task)?.task.binding;
  if(!m.instanceId&&binding?.instanceId&&page.instances.some(n=>n.id===binding.instanceId))m.instanceId=binding.instanceId;
 }
 for(const m of [...images,...texts]){
  if(m.instanceId){const n=page.instances.find(n=>n.id===m.instanceId);if(!n)fail(service,'已有对象不存在');m.targetSnapshot=copy(n);m.targetVersion=service.targetVersion(id,n);}
 }
 const plan={...copy(input),images,texts,pageWidth:page.width,pageHeight:page.height};plan.digest=hash(plan);
 const prior=b.plans.find(v=>v.digest===plan.digest);if(prior){await service.save(id);return copy(prior);}
 b.plans.push(plan);p.revision++;await service.save(id);return copy(plan);
}
export function assemblyState(service,id,batchId){
 const p=service.current(id),b=batchOf(service,id,batchId),page=service.pageFor(p,b.pageId),tasks=p.componentGeneration?.tasks??[];
 const members=b.members.map(m=>{
  const t=m.kind==='qualified-version'?null:tasks.find(t=>t.requestId===m.requestId),delivery=approvedMemberDelivery(p,m,t),available=m.kind==='qualified-version'||delivery;
  const version=available?p.versions.find(v=>v.id===(b.imageVersions?.[m.componentId]??(m.kind==='qualified-version'?m.versionId:delivery.version.id))):null;
  const instance=page.instances.find(n=>n.assembly?.batchId===b.id&&n.assembly.componentId===m.componentId)??page.instances.find(n=>n.id===(b.imageBindings?.[m.componentId]??delivery?.task.binding?.instanceId));
  return {...copy(m),taskId:t?.id??m.taskId,production:m.assetError?'asset_missing':version?'qualified':t?.status??'not_dispatched',requestStatus:t?.requestStatus,error:m.assetError??(delivery?.supplementation?null:t?.error)??m.dispatchError??null,execution:copy(t?.request?.execution??null),dispatchError:m.dispatchError,versionId:version?.id,instanceId:instance?.id,...(delivery?.supplementation?{supplementation:copy(delivery.supplementation)}:{}),status:version&&!m.assetError?(instance?.versionId===version.id&&b.imageBindings?.[m.componentId]===instance?.id?'placed':'pending_placement'):'missing'};
 });
 const associations=textAssociations(b,page),textConflicts=textAssociationConflicts(associations);
 const texts=b.texts.map((m,index)=>{const instanceId=associations[index].instanceId,n=page.instances.find(n=>n.id===instanceId);return {...copy(m),instanceId:n?.id,status:textConflicts.has(instanceId)?'conflict':n?.type==='text'?'placed':'pending'};});
 const missing=members.filter(m=>m.production!=='qualified').map(m=>m.componentId),complete=!missing.length&&members.every(m=>m.status==='placed')&&texts.every(m=>m.status==='placed');
 const preservation=productionPreservationState(service,id,b),preservationBlocked=(b.productionReviewRequired||b.confirmation?.productionReview)&&(preservation.status==='failed'||preservation.coverage!=='full'||preservation.issues.length);
 const review=b.review,layout={status:review&&review.pageDigest===pageHash(page)&&review.planDigest===b.appliedPlanDigest&&!textConflicts.size&&!(review.status==='pass'&&(!complete||preservationBlocked))?review.status:'pending',...(review?{review:copy(review)}:{})};
 const result={batchId:b.id,pageId:b.pageId,pageDigest:pageHash(page),members,texts,missing,qualified:members.filter(m=>m.production==='qualified').length,total:members.length,status:complete?(layout.status==='pass'?'complete':'awaiting_layout_review'):'partial',layout,preservation};
 return {...result,closeout:pageCloseoutState(p,b,result)};
}
export async function applyAssembly(service,id,input){
 const p=service.current(id),s=state(service,id),b=batchOf(service,id,input.batchId);opId(service,input.operationId);
 const plan=b.plans.find(v=>v.digest===input.planDigest);if(!plan)fail(service,'布局方案摘要不存在');
 const page=service.pageFor(p,b.pageId),frozen=pageHash(page),assetErrors=new Map();
 const assertVersion=()=>{const current=service.current(id),basis=current.referencePlanning?.versions.find(d=>d.digest===b.listDigest)?.basis;if(!belongsToCurrentVersion(current,b.pageId,{...basis,interfaceVersionId:b.interfaceVersionId??basisVersionId(current,basis)})||pageDraft(current,b.pageId)?.digest!==b.listDigest)fail(service,'界面版本或清单已变化，原装配计划保留；请切换原版本并重新核对布局');};
 assertIndependentTexts(service,textAssociations(b,page,plan.texts));
 const prior=s.operations.find(v=>v.operationId===input.operationId);if(prior){if(!isDeepStrictEqual(prior.input,input))fail(service,'装配操作标识已有其他内容');await service.save(id);return {replayed:true,project:copy(p),state:assemblyState(service,id,b.id)};}
 assertVersion();
 if(page.width!==plan.pageWidth||page.height!==plan.pageHeight)fail(service,'页面尺寸已变化，请重新核对布局');
 // 文件读取期间不持有旧工程引用；提交前重新核对当前页。
 const source=await requestArtifact(service,id,b.source),reference=await readFile(source.path);
 if(createHash('sha256').update(reference).digest('hex')!==b.source.sha256)fail(service,'冻结视觉依据摘要已变化，请重新核对');
 for(const m of plan.images){
  const member=b.members.find(v=>v.componentId===m.componentId),task=p.componentGeneration?.tasks.find(t=>t.requestId===member.requestId);
  if(member.kind==='qualified-version'){
   if(m.versionId!==undefined&&m.versionId!==member.versionId)fail(service,'复用布局必须沿用冻结的具体合格版本');
   try{await checkedQualifiedVersion(service,id,member.sourceComponentId,member.versionId);assetErrors.set(m.componentId,null);}catch(error){assetErrors.set(m.componentId,error.message);}continue;
  }
  const delivery=approvedMemberDelivery(p,member,task);
  if(delivery){try{const version=p.versions.find(v=>v.id===(m.versionId??delivery.version.id));if(delivery.supplementation)await checkedQualifiedVersion(service,id,delivery.version.componentId,version?.id);const bytes=await service.asset(id,version?.id);if(version?.sha256&&createHash('sha256').update(bytes).digest('hex')!==version.sha256)throw service.editError('原素材摘要不符，需恢复合格原图');assetErrors.set(m.componentId,null);}catch(error){assetErrors.set(m.componentId,error.message);}}
 }
 if(service.current(id)!==p||pageHash(service.pageFor(service.current(id),b.pageId))!==frozen)fail(service,'装配期间页面已变化，请重新核对');
 assertVersion();
 if(input.requireEnabled){assertBatchAuthorization(service,p,b);if(!b.enabled)fail(service,'本批已暂停，保留观察方案与原素材，页级装配尚未应用');}
 const knownTextIds=new Set([...plan.texts.map(m=>m.instanceId),...Object.values(b.textBindings??{})].filter(Boolean));
 const unassociatedTexts=page.instances.some(n=>n.type==='text'&&!knownTextIds.has(n.id)&&n.assembly?.batchId!==b.id);
 const next=copy(page),bindings={...(b.textBindings??{})},imageBindings={...(b.imageBindings??{})},imageVersions={...(b.imageVersions??{})},placed=[];
 for(const m of [...plan.images,...plan.texts])if(m.instanceId&&(!isDeepStrictEqual(page.instances.find(n=>n.id===m.instanceId),m.targetSnapshot)||service.targetVersion(id,page.instances.find(n=>n.id===m.instanceId))!==m.targetVersion))fail(service,'关联对象已变化，请重新核对布局');
 for(const m of plan.images){
  const member=b.members.find(v=>v.componentId===m.componentId),reuse=member.kind==='qualified-version',task=reuse?null:p.componentGeneration?.tasks.find(t=>t.requestId===member.requestId),delivery=approvedMemberDelivery(p,member,task),version=p.versions.find(v=>v.id===(reuse?member.versionId:m.versionId??delivery?.version.id));
  if(delivery?.supplementation&&(b.enabled===false||delivery.lineage.some(t=>t.paused||directionReplacementFor(p,t))))fail(service,'原补缺谱系已暂停或方向已替换，保留合格素材与当前画布');
  if(!version||assetErrors.get(m.componentId))continue;
  const original=delivery?.version;
  if(!reuse&&(!original||original.generation?.taskId!==delivery.task.id||(!delivery.supplementation&&original.generation?.approvalId!==member.approvalId)||!version.generation||version.componentId!==original.componentId))fail(service,'图片须绑定本成员组件的具体合格版本');
  const instanceId=m.instanceId??imageBindings[m.componentId]??delivery?.task.binding?.instanceId;
  let n=next.instances.find(n=>n.id===instanceId);
  if(n&&(n.type!=='image'||n.versionId!==version.id))fail(service,'已有图片版本已变化，请明确关联');
  if(!n){
   // 用户撤销后的旧绑定不能被轮询或迟到结果反做；需要明确允许恢复此对象。
   if(!m.restoreMissing)continue;
   n={id:randomUUID(),type:'image',name:member.name,componentId:version.componentId,versionId:version.id,...m.placement,...(reuse?{reuse:{kind:'qualified-version',usage:'reuse',assessment:member.assessment,source:copy(member.source)},assembly:{batchId:b.id,componentId:member.componentId}}:{})};next.instances.push(n);placed.push({id:n.id,z:m.z});
  }else if(m.placeExisting){if(!m.targetSnapshot)fail(service,'新图片已入画布，请登记当前对象的明确关联后应用显示框');assertEditable(page,[n],service.errorClass);Object.assign(n,m.placement);placed.push({id:n.id,z:m.z});}
  imageBindings[m.componentId]=n.id;imageVersions[m.componentId]=version.id;
 }

 for(const m of plan.texts){let n=next.instances.find(n=>n.id===(m.instanceId??bindings[m.textRef]))??next.instances.find(n=>n.assembly?.batchId===b.id&&n.assembly.textRef===m.textRef);
  if(n){if(n.type!=='text')fail(service,'已有文字关联不是文字层');bindings[m.textRef]=n.id;continue;}
  if(m.instanceId)fail(service,'已有文字关联已变化，请重新核对');
  if(unassociatedTexts&&!m.createNew)continue;
  const text=b.texts.find(v=>v.textRef===m.textRef);n={id:randomUUID(),type:'text',name:`普通文字 ${text.textRef.split(':').at(-1)}`,content:text.content,role:text.classification==='variable'?'value':'ordinary',style:{fontFamily:'sans-serif',fontSize:32,color:'#ffffff',textAlign:'left',fontWeight:400,lineHeight:1.2,...m.style},...m.placement,assembly:{batchId:b.id,textRef:m.textRef}};next.instances.push(n);bindings[m.textRef]=n.id;placed.push({id:n.id,z:m.z});
 }
 assertIndependentTexts(service,textAssociations({...b,textBindings:bindings},next));
 // z 是完整页面的秩，缺件不能将其压成当前数组下标；已有对象始终保留相对次序。
 const ranks=appliedLayerRanks(p,page,b),positioned=new Set(placed.map(v=>v.id)),ordered=next.instances.filter(n=>!positioned.has(n.id));
 for(const item of placed.sort((a,c)=>a.z-c.z)){
  let lower=0,upper=ordered.length,index=Math.max(0,Math.min(ordered.length,Math.trunc(item.z)));
  for(const [i,layer] of ordered.entries())if(ranks.has(layer.id)){
   if(ranks.get(layer.id)<=item.z)lower=Math.max(lower,i+1);else upper=Math.min(upper,i);
  }
  // 人工层级调整可能使旧秩相互交错；不重排这些对象来强行恢复旧方案。
  if(lower<=upper)index=Math.max(lower,Math.min(upper,index));
  ordered.splice(index,0,next.instances.find(n=>n.id===item.id));ranks.set(item.id,item.z);
 }
 next.instances=ordered;validateLayerOrganization(next,service.errorClass);
 if(!isDeepStrictEqual(page,next))service.history.record(p);
 for(const [componentId,error] of assetErrors){const member=b.members.find(m=>m.componentId===componentId);if(error)member.assetError=error;else delete member.assetError;}p.pages[p.pages.indexOf(page)]=next;b.textBindings=bindings;b.imageBindings=imageBindings;b.imageVersions=imageVersions;b.appliedPlanDigest=plan.digest;s.operations.push({operationId:input.operationId,input:copy(input)});p.revision++;service.bumpTargets(id,changedLayerIds(page,next));await service.save(id);
 return {project:copy(service.current(id)),state:assemblyState(service,id,b.id)};
}

export async function reviewAssembly(service,id,input){
 const p=service.current(id),b=batchOf(service,id,input.batchId),current=assemblyState(service,id,b.id);
 if(input.pageDigest!==current.pageDigest)fail(service,'画布已变化，请重新对照审核');
 if(!['pass','revise'].includes(input.status)||typeof input.reviewer!=='string'||!input.reviewer.trim()||typeof input.evidence!=='string'||!input.evidence.trim())fail(service,'布局审核须记录审核者、结论及实际观察依据');
 if(input.status==='pass'&&(current.missing.length||current.members.some(m=>m.status!=='placed')||current.texts.some(m=>m.status!=='placed')))fail(service,'缺件、文字关联冲突或尚未装配的页面不能标为布局合格');
 if(input.status==='pass'&&(b.productionReviewRequired||b.confirmation?.productionReview)&&(current.preservation.status==='failed'||current.preservation.coverage!=='full'||current.preservation.issues.length))fail(service,'完整界面保留要求尚未满足：'+current.preservation.issues.join('；'));
 if(input.status==='pass')guardRedesignLayers(service,id,b);
 b.review={pageDigest:current.pageDigest,planDigest:b.appliedPlanDigest,status:input.status,reviewer:input.reviewer,evidence:input.evidence,at:new Date().toISOString()};p.revision++;await service.save(id);return assemblyState(service,id,b.id);
}

// 显式暂停立即生效，也使此前排队的继续请求失效。
const assemblyPauseVersions=new WeakMap();
export async function advanceAssemblyBatch(service,id,input,submit,{reportConversationWait=false}={}){
 const b=batchOf(service,id,input.batchId);if(input.onlyIfUnstarted&&(b.enabled===false||b.closeout?.requests?.length))return assemblyState(service,id,b.id);
 const resume=!input.automatic&&input.enabled!==false,pauseVersion=assemblyPauseVersions.get(b);
 if(input.automatic||resume){assertBatchExecution(service,id,b);assertBatchAuthorization(service,service.current(id),b);}
 else{assemblyPauseVersions.set(b,{});b.enabled=false;}
 service.assemblyAdvances??=new Map();const prior=service.assemblyAdvances.get(id)??Promise.resolve();
 const operation=prior.catch(()=>{}).then(async()=>{
  const p=service.current(id),b=batchOf(service,id,input.batchId);
  if(resume&&assemblyPauseVersions.get(b)!==pauseVersion)return assemblyState(service,id,b.id);
  if(b.enabled||resume){assertBatchExecution(service,id,b);assertBatchAuthorization(service,p,b);}
  const wasPaused=b.enabled===false;
  if(resume){assertPriorProductionPreservation(service,id,b);b.enabled=true;}
  try{
   await service.save(id);
   if(resume&&b.enabled)assertPriorProductionPreservation(service,id,b);
  }catch(error){
   if(resume&&wasPaused&&b.enabled&&assemblyPauseVersions.get(b)===pauseVersion&&service.current(id).sceneAssembly?.batches.find(item=>item.id===b.id)===b){
    b.enabled=false;
    await service.save(id);
   }
   throw error;
  }
  if(!b.enabled)return assemblyState(service,id,b.id);
  for(const member of b.members){
   if(member.kind==='qualified-version')continue;
   const tasks=p.componentGeneration?.tasks??[],task=tasks.find(t=>t.requestId===member.requestId);
   if(task){member.taskId=task.id;
    if(directionReplacementFor(p,task)&&!task.inFlight)continue;
    if(task.binding||['budget_exhausted','ended_with_missing','blocked_undispatched'].includes(task.status)||['failed','unknown'].includes(task.requestStatus)&&!task.inFlight)continue;
    // 复用同一持久任务。聊天/工具仍在处理时，不创建新请求绕过串行边界。
    return assemblyState(service,id,b.id);
   }
   if(member.dispatchError)continue;
   if(tasks.some(t=>t.series===b.source.sha256&&t.inFlight))return assemblyState(service,id,b.id);
   assertPriorProductionPreservation(service,id,b);
   try{await submit({requestId:member.requestId,text:'按已批准清单制作本件；实际观察、冻结契约、生成、审核并在原预算内修正，合格即停止。普通文字保持独立。',context:{projectId:id,pageId:b.pageId,approvalId:member.approvalId,componentId:member.componentId,maxCalls:member.maxCalls,batchId:b.id}});}
   catch(error){
    if(error.notDispatched&&error.conversationWait)throw error;
    member.dispatchError=error.message;await service.save(id);
    if(reportConversationWait&&error.conversationWait)throw error;
    continue;
   }
   await service.save(id);return assemblyState(service,id,b.id);
  }
  await service.save(id);return assemblyState(service,id,b.id);
 });
 service.assemblyAdvances.set(id,operation);try{return await operation;}finally{if(service.assemblyAdvances.get(id)===operation)service.assemblyAdvances.delete(id);}
}
