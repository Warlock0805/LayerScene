import {randomUUID} from 'node:crypto';
import { pageDraft, belongsToCurrentVersion, basisVersionId } from './page-state.js';
import { assertExistingAssetsScope, matchesExistingAssetsLayout } from './existing-assets-scope.js';
import {assertRequestExecution} from './portable-project.js';
import {planAssembly,applyAssembly,reviewAssembly} from './scene-assembly.js';
import {isDeepStrictEqual} from 'node:util';
import {join} from 'node:path';
import {productionPreservationState} from './production-scope.js';
import {assertBatchAuthorization} from './batch-authorization.js';

const copy=value=>structuredClone(value);
const samePage=(a,b)=>a.pageId===b.pageId&&a.interfaceVersionId===b.interfaceVersionId&&a.listDigest===b.listDigest;
const ownerBatch=(project,batch)=>batch.confirmation?.expectedBinding?batch:project.sceneAssembly?.batches.find(b=>samePage(b,batch)&&b.closeout&&!b.confirmation?.expectedBinding)??batch;
const progressKey=assembly=>JSON.stringify({page:assembly.pageDigest,members:assembly.members.map(m=>[m.componentId,m.production,m.requestStatus,m.status,m.versionId,m.instanceId]),texts:assembly.texts.map(t=>[t.textRef,t.instanceId,t.status]),layout:assembly.layout.status});

function existingAssetsReviewReady(project,batch,assembly){
 const requests=batch.closeout?.requests,original=requests?.[0];
 const page=project.pages.find(page=>page.id===batch.pageId);
 return !!(batch.enabled&&batch.confirmation?.existingAssets&&requests?.length===1&&original.batchId===batch.id&&original.status==='completed'&&
  original.result?.plan&&original.applicationStatus==='awaiting_layout_review'&&batch.appliedPlanDigest&&!batch.review&&
  assembly.status==='awaiting_layout_review'&&assembly.layout.status==='pending'&&
  page&&!page.groups?.length&&page.instances.every(layer=>!layer.groupId&&!layer.clip&&layer.visible!==false)&&matchesExistingAssetsLayout(page,batch,assembly));
}

// 进度只投影原成员、文字绑定与整屏审核；请求结束不建立第二份完成结论。
export function pageCloseoutState(project,batch,assembly){
 const owner=ownerBatch(project,batch),record=owner.closeout,request=record?.requests.at(-1),gaps=[];
 for(const m of assembly.members)if(m.production!=='qualified')gaps.push({kind:'component',componentId:m.componentId,message:m.error??`${m.name} 尚无合格素材`});else if(m.status!=='placed')gaps.push({kind:'placement',componentId:m.componentId,message:`${m.name} 待明确装配`});
 for(const t of assembly.texts)if(t.status!=='placed')gaps.push({kind:'text',textRef:t.textRef,message:`普通文字“${t.content}”待独立关联`});
 if(assembly.layout.status!=='pass')gaps.push({kind:'review',message:assembly.layout.status==='revise'?'整屏审核需要调整':'整屏待实际对照审核'});
 const status=assembly.status==='complete'?'complete':batch.enabled===false?'paused':['queued','running','unknown','failed','closed'].includes(request?.status)?request.status==='closed'?'paused':request.status:assembly.layout.status==='revise'?'needs_adjustment':request?'needs_input':'not_started';
 return {owner:'component-coordinator',ownerId:record?.id??null,batchId:owner.id,requestId:request?.requestId??null,status,nextAction:status==='complete'?'return_to_canvas':status==='unknown'||status==='failed'?'verify_original_request':assembly.status==='awaiting_layout_review'?'review_page':status==='needs_input'||status==='needs_adjustment'?'resolve_gaps':'continue_page_closeout',gaps,...(existingAssetsReviewReady(project,batch,assembly)?{reviewReady:true}:{}),...(request?.error?{error:request.error}:{}),...(request?.message?{message:request.message}:{})};
}

export function createPageCloseout(service,{assertExpectedBinding}={}){
 const fail=message=>{throw service.editError(message,409);};
 const batchOf=(id,batchId)=>{const b=service.current(id).sceneAssembly?.batches.find(b=>b.id===batchId);if(!b)fail('页级收尾批次不存在');return b;};
 const assertCurrent=(id,b)=>{const p=service.current(id),d=p.referencePlanning?.versions.find(d=>d.digest===b.listDigest);assertBatchAuthorization(service,p,b);if(!b.enabled)fail('本批已暂停，页级收尾保留原结果');if(!d||pageDraft(p,b.pageId)?.digest!==b.listDigest||!belongsToCurrentVersion(p,b.pageId,{...d.basis,interfaceVersionId:b.interfaceVersionId??basisVersionId(p,d.basis)}))fail('页级收尾的界面版本或清单已变化，请核对原范围');
  if(b.confirmation?.existingAssets)assertExistingAssetsScope(service,p,service.pageFor(p,b.pageId),b.confirmation.existingAssets,{start:!b.appliedPlanDigest});
 };
 function checkFrozenPlan(b,plan){
  const frozen=b.confirmation?.frozenLayout;
  if(!frozen)return;
  const positionMatches=(actual,expected)=>actual?.z===expected.z&&['x','y','width','height','rotation'].every(key=>(key==='rotation'?actual.placement?.[key]??0:actual.placement?.[key])===expected.placement[key]);
  const imageMatches=expected=>{
   const actual=plan.images?.find(v=>v.componentId===expected.componentId),member=b.members.find(v=>v.componentId===expected.componentId);
   return positionMatches(actual,expected)&&actual.versionId===member?.versionId&&(actual.instanceId?actual.instanceId===b.imageBindings?.[expected.componentId]:actual.restoreMissing===true);
  };
  const textMatches=expected=>{
   const textRef=b.texts[expected.textIndex]?.textRef,actual=plan.texts?.find(v=>v.textRef===textRef);
   return positionMatches(actual,expected)&&isDeepStrictEqual(actual.style,expected.style)&&(actual.instanceId?actual.instanceId===b.textBindings?.[textRef]:actual.createNew===true);
  };
  if(plan.images?.length!==frozen.images.length||plan.texts?.length!==frozen.texts.length||!frozen.images.every(imageMatches)||!frozen.texts.every(textMatches))fail('装配返回与原布局、具体素材或三条独立文字不符，保留当前画布');
 }
 const hooks={
  async prepareRequest(input){return service.candidateOperation(input.context.projectId,async()=>{
   const c=input.context,id=c.projectId,b=batchOf(id,c.batchId),p=service.current(id),owner=ownerBatch(p,b),r=owner.closeout?.requests.find(r=>r.requestId===input.requestId);
   assertRequestExecution(service,id,input.requestId);assertCurrent(id,b);
   if(!r||c.closeoutId!==owner.closeout.id)fail('页级收尾须沿用协调者登记的原请求');
   const page=service.pageFor(p,b.pageId),assembly=service.assemblyState(id,b.id);
   if(b.confirmation?.existingAssets&&r===owner.closeout.requests[1]&&
    (r.signature!==progressKey(assembly)||!matchesExistingAssetsLayout(page,b,assembly)))fail('原装配画布已变化，请核对冻结范围后继续整屏审核');
   const assets=assembly.members.filter(m=>m.production==='qualified').map(m=>{const version=p.versions.find(v=>v.id===m.versionId);return {componentId:m.componentId,versionId:version.id,path:join(service.directory(id),'assets',`${version.id}.png`),file:`assets/${version.id}.png`,sha256:version.sha256,width:version.width,height:version.height};});
   return {context:{kind:'page-closeout',projectId:id,pageId:b.pageId,batchId:b.id,closeoutId:owner.closeout.id,owner:'component-coordinator',interfaceId:b.interfaceId,interfaceVersionId:b.interfaceVersionId,listDigest:b.listDigest,imageRead:true,source:copy(b.source),assets,texts:copy(b.texts),members:copy(assembly.members),productionReview:copy(b.confirmation?.productionReview??null),...(b.confirmation?.frozenLayout?{frozenLayout:copy(b.confirmation.frozenLayout)}:{}),preservation:productionPreservationState(service,id,b),page:copy(page),pageDigest:assembly.pageDigest,targets:page.instances.map(instance=>({instance:copy(instance),targetVersion:service.targetVersion(id,instance)})),assembly:copy(assembly),protocol:'docs/scene-assembly.md'}};
  });},
  async onRecordChange(record){
   const id=record.context.projectId,b=batchOf(id,record.context.batchId),owner=ownerBatch(service.current(id),b),r=owner.closeout?.requests.find(r=>r.requestId===record.requestId);
   assertRequestExecution(service,id,record.requestId);if(!r)fail('页级收尾原请求不存在');
   Object.assign(r,{status:record.status,error:record.error??null,targetThreadId:record.targetThreadId});await service.save(id);
  },
  async completeRequest(record,event){return service.candidateOperation(record.context.projectId,async()=>{
   const c=record.context,id=c.projectId,b=batchOf(id,c.batchId),owner=ownerBatch(service.current(id),b),r=owner.closeout?.requests.find(r=>r.requestId===record.requestId),input=event.result?.pageCloseout;
   assertRequestExecution(service,id,record.requestId);assertCurrent(id,b);
   if(!r||c.closeoutId!==owner.closeout.id||r.targetThreadId!==record.targetThreadId)fail('页级收尾回写不属于原协调者与请求');
   if(r.result){if(!isDeepStrictEqual(r.result,input))fail('原页级请求已有不同观察结果');return {status:r.applicationStatus,replayed:true,state:service.assemblyState(id,b.id)};}
   if(input?.observationMethod!=='actual-image-review'||input.sourceReferenceId!==b.source.id||input.sourceSha256!==b.source.sha256||typeof input.evidence!=='string'||!input.evidence.trim())fail('页级收尾须记录冻结原图与当前画布的实际观察');
   const current=service.assemblyState(id,b.id);
   if(input.pageDigest!==c.pageDigest||current.pageDigest!==c.pageDigest)fail('页级观察后画布已变化，请重新观察；当前人工编辑保留');
   if(input.plan&&input.review)fail('请先应用观察支持的布局，再实际对照装配后的整屏审核');
   if(input.plan){
    checkFrozenPlan(b,input.plan);
    // 原请求中的目标版本是迟到回写边界，不能用回写时的画布重新冻结来覆盖人工修改。
    for(const item of [...input.plan.images??[],...input.plan.texts??[]])if(item.instanceId){const target=c.targets.find(t=>t.instance.id===item.instanceId),now=service.pageFor(service.current(id),b.pageId).instances.find(n=>n.id===item.instanceId);if(!target||!isDeepStrictEqual(now,target.instance)||service.targetVersion(id,now)!==target.targetVersion)fail('关联对象已有人工编辑，请重新实际观察');}
    const plan=await planAssembly(service,id,{batchId:b.id,sourceReferenceId:b.source.id,sourceSha256:b.source.sha256,evidence:input.evidence,images:input.plan.images,texts:input.plan.texts});
    assertCurrent(id,b);
    await applyAssembly(service,id,{batchId:b.id,planDigest:plan.digest,operationId:`closeout-${record.requestId}`,requireEnabled:true});
   }else if(input.review){
    if(input.review.status==='pass'&&b.confirmation?.existingAssets&&!matchesExistingAssetsLayout(service.pageFor(service.current(id),b.pageId),b,current))fail('当前画布与已有素材的冻结层级、文字语义或位置不符');
    await reviewAssembly(service,id,{batchId:b.id,pageDigest:c.pageDigest,status:input.review.status,reviewer:input.review.reviewer,evidence:input.evidence});
   }else if(!Array.isArray(input.gaps)||!input.gaps.length||input.gaps.some(g=>typeof g!=='string'||!g.trim()))fail('请提交可应用的实际布局、整屏审核或明确待处理缺口');
   r.result=copy(input);r.message=input.gaps?.join('；')??null;r.applicationStatus=input.review?.status==='revise'?'needs_adjustment':service.assemblyState(id,b.id).status;await service.save(id);
   return {status:r.applicationStatus,state:service.assemblyState(id,b.id),project:copy(service.current(id))};
  });}
 };
 async function advance(id,batchId,submit,{automatic=false,onlyIfUnstarted=false,onlyIfReviewUnstarted=false}={}){
  service.pageCloseoutAdvances??=new Map();const prior=service.pageCloseoutAdvances.get(id)??Promise.resolve();
  const operation=prior.catch(()=>{}).then(async()=>{
   const b=batchOf(id,batchId),p=service.current(id),assembly=service.assemblyState(id,b.id);
   if(!b.enabled||assembly.status==='complete'||onlyIfUnstarted&&b.closeout?.requests?.length)return assembly;
   if((onlyIfReviewUnstarted||b.confirmation?.existingAssets&&b.closeout?.requests?.length)&&!assembly.closeout.reviewReady)return assembly;
   assertCurrent(id,b);
   const expectedBinding=b.confirmation?.expectedBinding;
   if(expectedBinding!==undefined)assertExpectedBinding?.(id,b.pageId,expectedBinding);
   // 零调用本地复用可独立采用既有方案；尚无职责绑定时不因收尾创建聊天或请求。
   if(b.members.every(m=>m.kind==='qualified-version')&&!service.conversationState(id).editing.current)return assembly;
   if(assembly.members.some(m=>m.production!=='qualified'&&!m.dispatchError&&!['budget_exhausted','ended_with_missing','blocked_undispatched'].includes(m.production)&&!['failed','unknown'].includes(m.requestStatus)))return assembly;
   const owner=ownerBatch(p,b);owner.closeout??={id:randomUUID(),owner:'component-coordinator',requests:[]};
   const last=owner.closeout.requests.at(-1),signature=progressKey(assembly);
   if(last&&(last.status!=='completed'||automatic&&(last.signature===signature||assembly.layout.status==='revise')))return service.assemblyState(id,b.id);
   assertCurrent(id,b);
   const r={requestId:randomUUID(),status:'queued',batchId:b.id,signature};owner.closeout.requests.push(r);await service.save(id);
   try{await submit({requestId:r.requestId,expectedBinding,text:'由组件制作协调者负责本页全部普通文字与装配收尾。实际查看冻结源图、合格素材与当前画布，逐条核对清单文字和已有实例，保护人工编辑；用原装配协议登记实际观察和明确关联。装配后另行实际对照整屏；缺件、未知和需要调整须准确保留。此请求不授权图片调用。'+(b.confirmation?.frozenLayout?' 沿 context.frozenLayout 的位置、字号、样式和层级回写；首次布局明确列出两件具体原版与三条独立文字，保留底图和蒙层。':''),context:{kind:'page-closeout',projectId:id,pageId:b.pageId,batchId:b.id,closeoutId:owner.closeout.id,imageRead:true}});}
   catch(error){r.status='failed';r.error=error.message;await service.save(id);}
   return service.assemblyState(id,b.id);
  });
  service.pageCloseoutAdvances.set(id,operation);try{return await operation;}finally{if(service.pageCloseoutAdvances.get(id)===operation)service.pageCloseoutAdvances.delete(id);}
 }
 return {advance,hooks};
}
