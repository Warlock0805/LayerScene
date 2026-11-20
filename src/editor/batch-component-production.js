import { randomUUID } from 'node:crypto';
import { digest } from './reference-planning.js';
import { visualPageState, analysisRecheckInstructions, pageSourceImage, componentPageItems, COMPONENT_PAGE_SCOPE } from './page-state.js';
import {checkedQualifiedVersion} from './version-reuse.js';
import {freezeProductionReview} from './production-scope.js';
import {visualArtifact} from './visual-preservation.js';
import {reviewMemberReason,createComponentBatchScheduling} from './component-batch-scheduling.js';
const copy=v=>structuredClone(v),now=()=>new Date().toISOString();
const phases=v=>v?.phaseCallLimits?{phaseCallLimits:copy(v.phaseCallLimits)}:{};

export function createBatchComponentProduction(service,continuous,{planning,stylePages}={}) {
 const operations=new Map(),fail=(message,status=409)=>{throw service.editError(message,status);};
 const all=id=>service.current(id).batchComponentProduction?.batches??[];
 const imported=(id,batchId)=>{if(batchId===COMPONENT_PAGE_SCOPE)return {id:batchId,items:componentPageItems(service.current(id))};const b=service.current(id).imageImport?.batches.find(b=>b.id===batchId);if(!b)fail('未找到图片导入批次',404);return b;};
 const formalPage=(id,pageId)=>service.current(id).stylePages?.creations.find(c=>c.pageId===pageId);
 const inspectPage=(id,pageId)=>formalPage(id,pageId)&&stylePages?stylePages.listState(id,pageId):continuous.inspect(id,pageId);
 const batch=(id,batchId)=>{imported(id,batchId);const p=service.current(id);p.batchComponentProduction??={batches:[]};let b=all(id).find(b=>b.batchId===batchId);if(!b){b={batchId,analyses:[],reviews:[]};p.batchComponentProduction.batches.push(b);}return b;};
 const save=async id=>{service.current(id).revision++;await service.save(id);};
 const queued=async(id,fn)=>{const prev=operations.get(id)??Promise.resolve(),pending=prev.catch(()=>{}).then(fn);operations.set(id,pending);try{return await pending;}finally{if(operations.get(id)===pending)operations.delete(id);}};
 const result=(id,b,r)=>({project:copy(service.current(id)),batch:state(id).batches.find(v=>v.batchId===b.batchId),...(r?{review:copy(r)}:{})});
 function sourceFor(id,b,item,mode,visualReviewId) {
  const p=service.current(id);service.pageFor(p,item.pageId);
  if(b.id===COMPONENT_PAGE_SCOPE){
   const creation=formalPage(id,item.pageId);if(creation&&mode==='original'){const ref=creation.visualSource??creation.structure??creation.style.references[0];return {batchId:b.id,itemId:item.id,pageId:item.pageId,mode,referenceId:ref.referenceId??ref.id,sha256:ref.sha256,rawSha256:ref.sha256,interfaceVersionId:ref.referenceId??ref.id};}
   const selection=mode==='selected'?visualPageState(p,item.pageId).selection:null,source=mode==='selected'?p.referencePlanning?.references.find(r=>r.id===selection?.referenceId&&!r.deletedAt):pageSourceImage(p,item.pageId);
   if(!source||mode==='selected'&&!selection)fail(`${item.name} 尚无${mode==='selected'?'明确选用的视觉结果':'可分析的界面图片'}，请先在对应界面准备图片`);
   if(source.kind==='asset')fail('请先为当前界面准备分析参考');
   const ref=p.referencePlanning.references.find(r=>r.id===source.id&&!r.deletedAt);if(!ref)fail('当前界面图片已变化，请重新核对');
   return {batchId:b.id,itemId:item.id,pageId:item.pageId,mode,referenceId:ref.id,sha256:ref.sha256,rawSha256:ref.sha256,interfaceVersionId:selection?.candidateId??ref.id,...(selection?{selection:copy(selection)}:{})};
  }
  const selection=mode==='selected'?p.batchVisualCreation?.batches.find(v=>v.batchId===b.id)?.reviews.filter(v=>!visualReviewId||v.id===visualReviewId).flatMap(v=>v.members).filter(v=>v.itemId===item.id&&v.selection).at(-1)?.selection:null;
  if(mode==='selected'&&!selection)fail(`${item.name} 尚未明确选用转换结果，请先选用或选择直接分析原图`);
  const referenceId=selection?.referenceId??item.referenceId,ref=p.referencePlanning.references.find(r=>r.id===referenceId&&!r.deletedAt);
  if(!ref||mode==='original'&&ref.sha256!==item.working.sha256)fail('分析工作副本已变化，请核对对应图片');
  if(selection){const candidate=p.visualDrafts?.candidates.find(c=>c.id===selection.candidateId&&c.pageId===item.pageId);if(!candidate||candidate.inputDigest!==selection.inputDigest||ref.source?.candidateId!==candidate.id||ref.sha256!==visualArtifact(candidate).sha256)fail('选用结果的候选、实际参考或版本已变化，请重新核对该图');}
  return {batchId:b.id,itemId:item.id,pageId:item.pageId,mode,referenceId,sha256:ref.sha256,rawSha256:item.source.sha256,interfaceVersionId:selection?.candidateId??referenceId,...(selection?{selection:copy(selection)}:{})};
 }
 function inspectMember(id,m) {
  try{const s=inspectPage(id,m.source.pageId),matches=s.source?.id===m.source.referenceId&&s.source?.sha256===m.source.sha256;
   const analysis=(service.current(id).referencePlanning?.requests??[]).find(r=>r.requestId===m.requestId);
   return {...copy(m),status:analysis?.status??m.status??'not_started',error:analysis?.error??m.error??null,state:matches?s:null,scopeCurrent:matches&&s.analysis.isCurrentDraft};
  }catch(e){return {...copy(m),error:e.message,status:'unavailable',state:null,scopeCurrent:false};}
 }
 function reviewView(id,r){const p=service.current(id),members=r.members.map(m=>{const value={...copy(m),current:inspectMember(id,m)},image=m.assemblyBatchId?p.componentImageCoordination?.images.find(i=>i.confirmation.batchId===m.assemblyBatchId):null,reason=reviewMemberReason(p,r,m);if(m.assemblyBatchId)try{value.assembly=service.assemblyState(id,m.assemblyBatchId);}catch(e){value.error=e.message;}value.scheduling={...m.scheduling,state:image?.receipt?'ended':reason?'waiting_dependency':image?.owner?.startedAt?'running':image?.owner?'reserved':'queued',queueReason:reason,receipt:copy(image?.receipt??null)};return value;}),workflowEnded=members.length>0&&members.every(m=>m.scheduling.receipt?.workflowEnded||m.assembly?.members.every(v=>v.production==='qualified')),missing=members.flatMap(m=>(m.assembly?.missing??m.frozen?.componentIds??[]).map(componentId=>({itemId:m.source.itemId,componentId})));return {...copy(r),members,workflowEnded,allQualified:workflowEnded&&!missing.length,missing};}
 function currentPageAnalysis(id){const members=componentPageItems(service.current(id)).map(item=>{try{const s=inspectPage(id,item.pageId),source=s.source;if(!source)return {name:item.name,source:{batchId:COMPONENT_PAGE_SCOPE,itemId:item.id,pageId:item.pageId},state:s,scopeCurrent:false};return inspectMember(id,{name:item.name,source:{batchId:COMPONENT_PAGE_SCOPE,itemId:item.id,pageId:item.pageId,mode:'original',referenceId:source.id,sha256:source.sha256},status:s.analysis.status});}catch(e){return {name:item.name,source:{batchId:COMPONENT_PAGE_SCOPE,itemId:item.id,pageId:item.pageId},error:e.message,scopeCurrent:false};}});return members.some(m=>m.state?.draft)?{id:'current-pages-live',members}:null;}
 function state(id){const values=all(id),workspace=values.find(b=>b.batchId===COMPONENT_PAGE_SCOPE)??{batchId:COMPONENT_PAGE_SCOPE,analyses:[],reviews:[]};return {schedulingBatches:createComponentBatchScheduling(service).list(id),workspace:{...copy(workspace),reviews:workspace.reviews.map(r=>reviewView(id,r)),currentAnalysis:currentPageAnalysis(id)},batches:values.map(b=>({...copy(b),...(b.batchId===COMPONENT_PAGE_SCOPE?{currentAnalysis:currentPageAnalysis(id)}:{}),analyses:b.analyses.map(a=>({...copy(a),members:a.members.map(m=>inspectMember(id,m))})),reviews:b.reviews.map(r=>reviewView(id,r))}))};}
 function checkedAnalysisSettings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['mode','intent','instructions','listDigest'].includes(k))||!['original','selected'].includes(value.mode)||!['current','recheck'].includes(value.intent)||typeof value.instructions!=='string'||value.instructions.length>12000||value.listDigest!==undefined&&typeof value.listDigest!=='string')fail('请填写有效的分析来源、方式和不超过12000字的补充要求');
  return copy(value);
 }
 async function analysisSettings(id,input){return queued(id,async()=>{
  const settings=checkedAnalysisSettings(input.settings),p=service.current(id),previous=copy(p.batchComponentProduction),revision=p.revision;
  try{const b=batch(id,input.batchId);b.analysisSettings??={mode:'original',intent:'current',instructions:'',overrides:{}};
   if(input.itemIds!==undefined){if(!Array.isArray(input.itemIds)||new Set(input.itemIds).size!==input.itemIds.length||input.itemIds.some(itemId=>!imported(id,input.batchId).items.some(i=>i.id===itemId&&i.status==='imported')))fail('分析草稿范围须属于当前批次且不能重复');b.analysisSettings.itemIds=copy(input.itemIds);}
   if(input.itemId){const item=imported(id,input.batchId).items.find(i=>i.id===input.itemId&&i.status==='imported');if(!item)fail('分析覆盖须属于当前批次已导入图项');if(settings.intent==='recheck'){const current=inspectPage(id,item.pageId),source=sourceFor(id,imported(id,input.batchId),item,settings.mode);if(!current.analysis.isCurrentDraft||current.draft?.digest!==settings.listDigest||current.source?.id!==source.referenceId)fail('当前清单或来源已变化，请重新审阅本图补充核验设置');settings.analysisRevision=randomUUID();}(b.analysisSettings.overrides??={})[input.itemId]=settings;}
   else {if(settings.intent==='recheck'){settings.analysisRevision=randomUUID();settings.recheckDigests=Object.fromEntries(imported(id,input.batchId).items.filter(i=>i.status==='imported').map(item=>[item.id,inspectPage(id,item.pageId).draft?.digest??null]));}Object.assign(b.analysisSettings,settings);}
   await save(id);return result(id,b);
  }catch(error){p.batchComponentProduction=previous;if(p.revision===revision+1)p.revision=revision;throw error;}
 });}
 async function analyze(id,input,submit){return queued(id,async()=>{
  if(!['original','selected'].includes(input.mode)||!Array.isArray(input.itemIds)||!input.itemIds.length||new Set(input.itemIds).size!==input.itemIds.length)fail('请选择分析来源与本次图项');
  if(input.instructions!==undefined&&(typeof input.instructions!=='string'||!input.instructions.trim()||input.instructions.length>12000))fail('分析要求须为1至12000字');
  const importedBatch=imported(id,input.batchId);if(input.itemIds.some(itemId=>!importedBatch.items.some(i=>i.id===itemId&&i.status==='imported')))fail('所选界面已不存在，请重新选择当前界面');
  if(input.batchId===COMPONENT_PAGE_SCOPE&&planning)for(const item of importedBatch.items.filter(i=>input.itemIds.includes(i.id))){const source=pageSourceImage(service.current(id),item.pageId);if(source?.kind==='asset')await planning.upload(id,{pageId:item.pageId,name:'当前界面原图.png',role:'structure',versionId:source.id});}
  const b=batch(id,input.batchId),overrides={...b.analysisSettings?.overrides,...input.overrides},sources=input.itemIds.map(itemId=>{const item=importedBatch.items.find(i=>i.id===itemId&&i.status==='imported');if(!item)fail('仅成功导入图片可分析');const effective={...b.analysisSettings,...overrides[itemId]},instructions=overrides[itemId]?.instructions??input.instructions??b.analysisSettings?.instructions,revision=effective.intent==='recheck'?{intent:'recheck',analysisRevision:effective.analysisRevision,expectedListDigest:overrides[itemId]?.listDigest??b.analysisSettings?.recheckDigests?.[itemId]}:{};try{return {name:item.name,...revision,source:sourceFor(id,importedBatch,item,overrides[itemId]?.mode??input.mode,input.visualReviewId),instructions};}catch(error){return {name:item.name,...revision,source:{batchId:importedBatch.id,itemId,pageId:item.pageId,mode:overrides[itemId]?.mode??input.mode},instructions,error:error.message,status:'blocked'};}});
  const key=digest(sources),prior=b.analyses.find(a=>a.key===key),a=prior??{id:randomUUID(),key,mode:input.mode,createdAt:now(),members:sources};
  if(!prior)b.analyses.push(a);b.selectedAnalysisId=a.id;b.analysisSettings={...b.analysisSettings,mode:input.mode,instructions:input.instructions??b.analysisSettings?.instructions??null,overrides:copy(overrides),itemIds:copy(input.itemIds)};await save(id);
  for(const m of a.members){if(!m.source.referenceId)continue;try{
   const source=m.source,p=service.current(id),selection=visualPageState(p,source.pageId).selection,pageSource=p.referencePlanning.references.filter(r=>!r.deletedAt&&r.source?.kind==='page-source'&&r.source.pageId===source.pageId).at(-1);
   const creation=formalPage(id,source.pageId);if(input.batchId===COMPONENT_PAGE_SCOPE&&creation&&stylePages){const v=await stylePages.analyze(id,{creationId:creation.id,instructions:m.instructions??'',...(m.intent==='recheck'?{analysisRevision:m.analysisRevision,basePlanDigest:m.expectedListDigest}:{})},submit);m.requestId=v.request.requestId;m.status=v.request.status;delete m.error;await save(id);continue;}
   let referenceIds=[source.referenceId],visualBasis={mode:'uploaded',referenceId:source.referenceId};
   if(m.intent==='recheck'){const current=continuous.inspect(id,source.pageId);if(!m.analysisKey&&(!m.analysisRevision||!m.expectedListDigest||current.draft?.digest!==m.expectedListDigest||current.source?.id!==source.referenceId||!current.analysis.isCurrentDraft))fail('补充核验需要与所选来源对应的已保存清单；请重新审阅本图分析设置');if(current.draft?.basis){referenceIds=current.draft.basis.references.map(r=>r.id);visualBasis=current.draft.basis.visualBasis;}}
   const v=await continuous.analyze(id,{pageId:source.pageId,referenceIds,visualBasis,...(m.intent==='recheck'?{analysisRevision:m.analysisRevision,instructions:analysisRecheckInstructions(m.instructions??'')}:m.instructions?{instructions:m.instructions}:{}),batchSource:{...copy(source),visualSelectionId:selection?.candidateId??null,pageSourceReferenceId:pageSource?.id??null}},v=>submit(v));
   m.requestId=v.requestId;m.analysisKey=v.key;m.status=v.status;delete m.error;
  }catch(e){
   if(e.conversationWait){if(e.notDispatched&&a.members.some(member=>member.requestId)){e.partialSubmission=true;delete e.notDispatched;}throw e;}
   m.error=e.message;m.status='blocked';
  }await save(id);}
  return result(id,b);
 });}
 function checkedSettings(value,partial=false){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['maxCallsPerComponent','totalMaxCalls','allocations','stopCondition','componentIds','memberBudgets','productionReview','imageSchedule'].includes(k)))fail('批量组件设置无效');
  if(value.imageSchedule!==undefined&&(!Array.isArray(value.imageSchedule)||value.imageSchedule.some(m=>!m||typeof m.itemId!=='string'||typeof m.series!=='string'||!m.series.trim()||!Number.isInteger(m.order)||m.order<0||m.dependsOn!==undefined&&!Array.isArray(m.dependsOn))||new Set(value.imageSchedule.map(m=>m.itemId)).size!==value.imageSchedule.length))fail('请明确各图唯一系列、顺序与依赖');
  if(value.productionReview!==undefined&&(!value.productionReview||typeof value.productionReview!=='object'||Array.isArray(value.productionReview)))fail('本图覆盖与保留要求审阅无效');
  if(value.maxCallsPerComponent!==undefined&&(!Number.isInteger(value.maxCallsPerComponent)||value.maxCallsPerComponent<1||value.maxCallsPerComponent>4))fail('统一逐件上限须为1至4次');
  if(partial&&(value.totalMaxCalls!==undefined||value.allocations!==undefined))fail('整批总额与逐件分配须在批次设置中填写');
  if(value.totalMaxCalls!==undefined&&(!Number.isInteger(value.totalMaxCalls)||value.totalMaxCalls<0||value.totalMaxCalls>1200))fail('整批新增总额须为0至1200的整数');
  if(value.allocations!==undefined&&(!Array.isArray(value.allocations)||value.allocations.some(m=>!m||typeof m.itemId!=='string'||typeof m.componentId!=='string'||!Number.isInteger(m.maxCalls)||m.maxCalls<1||m.maxCalls>6)))fail('整批逐件分配须包含图项、组件和有效调用上限');
  if((!partial||value.stopCondition!==undefined)&&(typeof value.stopCondition!=='string'||!value.stopCondition.trim()||value.stopCondition.length>2000))fail('请填写明确停止条件');
  if(value.componentIds!==undefined&&(!Array.isArray(value.componentIds)||!value.componentIds.length||new Set(value.componentIds).size!==value.componentIds.length))fail('请选择唯一且非空的组件成员');
  if(value.memberBudgets!==undefined&&(!Array.isArray(value.memberBudgets)||value.memberBudgets.some(m=>!m||typeof m.componentId!=='string'||!Number.isInteger(m.maxCalls)||m.maxCalls<1||m.maxCalls>6)))fail('请填写有效的逐件调用上限');
  return copy(value);
 }
 async function settings(id,input){return queued(id,async()=>{
  const b=batch(id,input.batchId),s=checkedSettings(input.settings),overrides=input.overrides??{};
  for(const [itemId,value]of Object.entries(overrides)){if(!imported(id,input.batchId).items.some(i=>i.id===itemId&&i.status==='imported'))fail('覆盖设置须属于当前批次图项');checkedSettings(value,true);}
  b.settings=s;b.overrides=copy(overrides);await save(id);return result(id,b);
 });}
 function snapshot(id,m,componentIds,review,includeProductionReview=true){
  const v=inspectMember(id,m),s=v.state;
  if(!v.scopeCurrent||!s?.draft)fail(v.error??'当前分析尚未形成对应来源清单，请先核对原请求');
  const ids=componentIds??s.draft.rows.map(r=>r.id);
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!s.draft.rows.some(r=>r.id===id)))fail('制作成员须唯一对应当前清单');
  const members=s.scope.members.filter(m=>ids.includes(m.componentId));
  const original=s.batch?.members.length===ids.length&&s.batch.members.every(m=>ids.includes(m.componentId))?s.batch.confirmation:null;
  const productionReview=includeProductionReview?freezeProductionReview(service,service.current(id),service.pageFor(service.current(id),m.source.pageId),s.draft,{members},review??original?.productionReview):null;
  return {listVersion:s.draft.version,listDigest:s.draft.digest,pageDigest:s.pageDigest,source:copy(m.source),componentIds:ids,rows:s.draft.rows.filter(r=>ids.includes(r.id)),ordinaryTexts:s.ordinaryTexts,members:copy(members),blockedComponentIds:s.scope.blockedComponentIds.filter(id=>ids.includes(id)),newComponentIds:s.scope.newComponentIds.filter(id=>ids.includes(id)),...(productionReview?{productionReview}:{}),...(original?{originalConfirmation:copy(original)}:{})};
 }
 async function review(id,input){return queued(id,async()=>{
  const b=batch(id,input.batchId),a=(input.batchId===COMPONENT_PAGE_SCOPE&&input.analysisId==='current-pages-live'?currentPageAnalysis(id):null)??b.analyses.find(a=>a.id===input.analysisId)??b.analyses.find(a=>a.id===b.selectedAnalysisId)??b.analyses.at(-1);
  if(!a||!b.settings)fail('请先完成各图分析并保存制作设置');
  const selected=input.itemIds??a.members.map(m=>m.source.itemId);
  if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||selected.some(itemId=>!a.members.some(m=>m.source.itemId===itemId)))fail('请选择本次分析中的图项');
  const members=[];
  for(const m of a.members.filter(m=>selected.includes(m.source.itemId))){
   const effective={...b.settings,...b.overrides?.[m.source.itemId]},member={...copy(m),effective:copy(effective)};
   try{
    const frozen=snapshot(id,m,effective.componentIds,effective.productionReview),useLegacy=b.settings.totalMaxCalls===undefined&&b.settings.maxCallsPerComponent!==undefined,budgets=frozen.newComponentIds.map(componentId=>({componentId,maxCalls:(useLegacy?effective.memberBudgets?.find(v=>v.componentId===componentId)?.maxCalls??effective.maxCallsPerComponent:undefined)??(frozen.rows.find(r=>r.id===componentId).outputType==='单图'?1:2),...phases(effective.memberBudgets?.find(v=>v.componentId===componentId))}));
    for(const v of budgets)if(!Number.isInteger(v.maxCalls)||v.maxCalls<1||v.maxCalls>(frozen.rows.find(r=>r.id===v.componentId).outputType==='单图'?4:6))fail('逐件额度超出该制作路线允许次数');
    if(useLegacy&&(effective.memberBudgets?.some(v=>!frozen.newComponentIds.includes(v.componentId))||new Set(effective.memberBudgets?.map(v=>v.componentId)).size!==(effective.memberBudgets?.length??0)))fail('逐件额度仅可对应唯一新增成员');
    member.frozen=frozen;member.scopeDigest=digest(frozen);member.input={pageId:m.source.pageId,listDigest:frozen.listDigest,componentIds:frozen.componentIds,...(frozen.productionReview?{productionReview:copy(frozen.productionReview)}:{}),maxCalls:budgets.reduce((n,v)=>n+v.maxCalls,0),memberBudgets:budgets,route:'transparent-first-v3',stopCondition:!budgets.length&&frozen.originalConfirmation?frozen.originalConfirmation.stopCondition:effective.stopCondition,actor:'user',purpose:'production'};
    member.productionMembers=frozen.members.map(v=>({...copy(v),...phases(budgets.find(b=>b.componentId===v.componentId)),kind:v.kind==='qualified-version'?'reuse':v.qualified?'completed':v.approvalId?'existing':'new',route:v.kind==='qualified-version'?'qualified-version':'transparent-first-v3',maxCalls:budgets.find(b=>b.componentId===v.componentId)?.maxCalls??v.maxCalls??0,stopCondition:v.approvalId?service.current(id).referencePlanning.approvals.find(a=>a.id===v.approvalId)?.stopCondition:effective.stopCondition}));
   }catch(e){member.error=e.message;member.status='blocked';}
   members.push(member);
  }
  for(const m of members){const schedule=b.settings.imageSchedule?.find(v=>v.itemId===m.source.itemId);m.scheduling={series:schedule?.series??m.source.itemId,order:schedule?.order??0,dependsOn:copy(schedule?.dependsOn??[])};}
  if(b.settings.imageSchedule?.some(v=>!members.some(m=>m.source.itemId===v.itemId)))fail('系列设置须属于本次实际制作范围');
  for(const m of members){if(members.some(v=>v!==m&&v.scheduling.series===m.scheduling.series&&v.scheduling.order===m.scheduling.order))fail('同系列图片顺序不能重复');for(const d of m.scheduling.dependsOn){const target=members.find(v=>v.source.itemId===d.key);if(!target||target===m||d.componentIds&&(!Array.isArray(d.componentIds)||!d.componentIds.length||d.componentIds.some(id=>!target.frozen?.componentIds.includes(id))))fail('跨图依赖须指向本次清单实际原成员');}}
  const visit=(m,stack=new Set())=>{if(stack.has(m))fail('系列顺序与跨图依赖形成循环');const next=new Set([...stack,m]);for(const v of members.filter(v=>v.scheduling.series===m.scheduling.series&&v.scheduling.order<m.scheduling.order||m.scheduling.dependsOn.some(d=>d.key===v.source.itemId)))visit(v,next);};for(const m of members)visit(m);
  const fresh=members.flatMap(m=>(m.productionMembers??[]).filter(v=>v.kind==='new').map(v=>({member:m,value:v,cap:m.frozen.rows.find(r=>r.id===v.componentId).outputType==='单图'?4:6}))),minimumMaxCalls=fresh.length,maximumMaxCalls=fresh.reduce((n,v)=>n+v.cap,0),recommendedMaxCalls=fresh.reduce((n,v)=>n+(v.cap===6?2:1),0);
  if(b.settings.totalMaxCalls!==undefined||b.settings.maxCallsPerComponent===undefined){
   const total=b.settings.totalMaxCalls??recommendedMaxCalls;
   if(total<minimumMaxCalls||total>maximumMaxCalls)fail(`整批新增总额无法满足实际成员：须为 ${minimumMaxCalls} 至 ${maximumMaxCalls} 次；复用、完成及原批准额度单独保留`);
   const explicit=b.settings.allocations;
   if(explicit&&(explicit.length!==fresh.length||new Set(explicit.map(v=>JSON.stringify([v.itemId,v.componentId]))).size!==fresh.length||explicit.some(v=>!fresh.some(f=>f.member.source.itemId===v.itemId&&f.value.componentId===v.componentId&&v.maxCalls<=f.cap))||explicit.reduce((n,v)=>n+v.maxCalls,0)!==total))fail('整批逐件分配须唯一覆盖实际新增成员、符合各路线1至6或1至4次上限，且合计等于新增总额；范围变化后请重新分配');
   for(const f of fresh){const allocation=explicit?.find(v=>v.itemId===f.member.source.itemId&&v.componentId===f.value.componentId);f.value.maxCalls=allocation?.maxCalls??1;Object.assign(f.value,phases(allocation));}
   let remaining=total-fresh.reduce((n,f)=>n+f.value.maxCalls,0);
   while(remaining>0)for(const f of fresh)if(remaining&&f.value.maxCalls<f.cap){f.value.maxCalls++;remaining--;}
   for(const m of members.filter(m=>m.input)){m.input.memberBudgets=(m.productionMembers??[]).filter(v=>v.kind==='new').map(v=>({componentId:v.componentId,maxCalls:v.maxCalls,...phases(v)}));m.input.maxCalls=m.input.memberBudgets.reduce((n,v)=>n+v.maxCalls,0);}
  }
  const r={id:randomUUID(),analysisId:a.id,productionReviewRequired:true,settingsDigest:digest({settings:b.settings,overrides:b.overrides}),createdAt:now(),members,minimumMaxCalls,maximumMaxCalls,recommendedMaxCalls,totalMaxCalls:members.reduce((n,m)=>n+(m.input?.maxCalls??0),0),originalAllocatedMaxCalls:members.flatMap(m=>m.productionMembers??[]).filter(m=>m.kind==='existing'||m.kind==='completed').reduce((n,m)=>n+m.maxCalls,0)};r.digest=digest(r);b.reviews.push(r);await save(id);return {...result(id,b),review:reviewView(id,r)};
 });}
 const reviewFor=(id,input)=>{const b=batch(id,input.batchId),r=b.reviews.find(v=>v.id===input.reviewId);if(!r)fail('未找到组件制作总览',404);if(input.batchId===COMPONENT_PAGE_SCOPE&&r.members.some(m=>!service.current(id).pages.some(p=>p.id===m.source.pageId)))fail('原总览包含已删除界面，请按当前界面重新审阅制作范围');return {b,r};};
 async function approve(id,input){return queued(id,async()=>{
  const {b,r}=reviewFor(id,input);
  if(input.confirmed!==true||input.reviewDigest!==r.digest)fail('请在总览明确确认各图清单、成员与逐件及总调用上限');
  if(!r.confirmedAt&&r.settingsDigest&&r.settingsDigest!==digest({settings:b.settings,overrides:b.overrides}))fail('制作设置已变化，请重新生成总览并核对实际分配');
  r.confirmedAt??=now();r.authorizationEvidence??='用户在批量组件总览明确点击一次确认，已审阅各图来源版本、清单修订、实际新增、复用与已完成成员、透明优先路线、逐件及合计上限和停止条件';await save(id);
  for(const m of r.members){
   if(m.assemblyBatchId||!m.input||m.confirmationFailed)continue;
   try{
    if(r.productionReviewRequired&&!m.input.productionReview)fail('请先在本图制作设置完成覆盖与保留要求审阅，再重新生成总览');
    if(!m.confirmationStarted&&digest(snapshot(id,m,m.frozen.componentIds,m.input.productionReview,!!r.productionReviewRequired))!==m.scopeDigest)fail('本图来源、清单、页面或复用选择已变化，请重新审阅该图');
    m.confirmationStarted=true;await save(id);
    const created=await (formalPage(id,m.source.pageId)&&stylePages?stylePages.create(id,{...m.input,creationId:formalPage(id,m.source.pageId).id}):continuous.create(id,{...m.input,expectedPageDigest:m.frozen.pageDigest,expectedScope:{members:m.frozen.members,blockedComponentIds:m.frozen.blockedComponentIds,newComponentIds:m.frozen.newComponentIds}}));m.assemblyBatchId=created.batch.id;m.confirmedAt=now();delete m.error;
   }catch(e){m.error=e.message;m.confirmationFailed=true;}
   await save(id);
  }
  return {...result(id,b),review:reviewView(id,r)};
 });}
 async function advance(id,input,advanceOne){return queued(id,async()=>{
  const {b,r}=reviewFor(id,input);if(!r.confirmedAt)fail('请先一次确认本总览');
  let advanced=false;
  for(const m of r.members.filter(m=>m.assemblyBatchId&&(!input.readyPageIds||input.readyPageIds.includes(m.source.pageId)))){
   const reason=reviewMemberReason(service.current(id),r,m);if(reason){m.advanceError=reason;continue;}
   try{await advanceOne(m.assemblyBatchId);advanced=true;delete m.advanceError;}catch(e){
    if(e.conversationWait){if(e.notDispatched&&advanced){e.partialSubmission=true;delete e.notDispatched;}throw e;}
    m.advanceError=e.message;
   }
   await save(id);
  }
  return {...result(id,b),review:reviewView(id,r)};
 });}
 async function localExecution(id,input){
  const r=all(id).find(b=>b.batchId===input.batchId)?.reviews.find(r=>r.id===input.reviewId);if(!r?.confirmedAt)return false;
  const selected=input.readyPageIds??r.members.map(m=>m.source.pageId);
  if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||selected.some(pageId=>!r.members.some(m=>m.source.pageId===pageId)))fail('本地执行范围必须来自原总览成员');
  const project=service.current(id),stamp=()=>digest({pages:service.current(id).pages.filter(p=>selected.includes(p.id)),references:service.current(id).referencePlanning.references,versions:service.current(id).versions}),before=stamp();
  for(const pageId of selected){
   const member=r.members.find(m=>m.source.pageId===pageId),assembly=service.current(id).sceneAssembly?.batches.find(b=>b.id===member.assemblyBatchId),current=inspectMember(id,member);
   if(!assembly||assembly.pageId!==pageId||!current.scopeCurrent||current.state?.draft?.digest!==member.frozen?.listDigest||assembly.listDigest!==member.frozen?.listDigest||!assembly.members.length||assembly.members.length!==member.frozen.componentIds.length||assembly.members.some(m=>m.kind!=='qualified-version'||!member.frozen.componentIds.includes(m.componentId)))return false;
   for(const m of assembly.members)await checkedQualifiedVersion(service,id,m.sourceComponentId,m.versionId);
  }
  if(service.current(id)!==project||stamp()!==before)fail('核对本地复用期间来源或范围已变化，请重新审阅原总览');
  return true;
 }
 return {state,analyze,'analysis-settings':analysisSettings,settings,review,approve,advance,localExecution};
}
