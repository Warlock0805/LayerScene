import {currentImageAdoption} from './page-state.js';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {readSource,imageLimit,validId} from './canvas-sources.js';
import {sourceVersions} from './canvas-component-observation.js';
import {restyleId,saveScreenReview} from './canvas-restyle.js';
import {visualPageState,visualVersionNumber,isVisualCandidateRemoved} from './page-state.js';
import {imageVersionCanvas} from './image-version-canvas.js';

const hash=value=>createHash('sha256').update(value).digest('hex');
const observationUrl=(projectId,pageId,sourceVersionId)=>'/api/canvas/component-observation/image?'+new URLSearchParams({projectId,pageId,sourceVersionId});
const workbenchHref=(batchId,itemId,entryId)=>'/batch-workbench?'+new URLSearchParams({batchId,...(entryId?{resumeEntryId:entryId}:{})})+
 (entryId?'#batch-resume':itemId?'#batch-restyle-'+itemId:'#batch-restyle');

export function createProjectScreenReview(service,workbench,restyle,resume,style,canvasRestyle,screenDecisions){
 const error=(message,status=409)=>service.editError(message,status);

 function describeProjectPage(project,page){
  const {sources,defaultSourceId,originalSourceId}=sourceVersions(project,page.id),visual=visualPageState(project,page.id);
  const original=sources.find(source=>source.id===originalSourceId),selected=sources.find(source=>source.id===defaultSourceId&&source.kind==='selected-visual');
  const describe=({id,sha256})=>({id,sha256,imageUrl:observationUrl(project.id,page.id,id)});
  const source=original?describe(original):null;
  const adopted=currentImageAdoption(page,false);
  const exact=adopted?.kind==='candidate'&&sources.find(s=>s.id===adopted.componentSource?.versionId&&s.sha256===adopted.componentSource.sha256&&
   visual.candidates.some(c=>c.id===s.id)&&!isVisualCandidateRemoved(project,page,s.id));
  const selection=exact?{...describe(exact),candidateId:exact.id,confirmedAt:adopted.adoptedAt}:selected&&visual.selection&&(!adopted||adopted.kind==='candidate')&&
    ![selected.id,visual.selection.candidateId].some(id=>isVisualCandidateRemoved(project,page,id))?
   {...describe(selected),candidateId:visual.selection.candidateId,confirmedAt:visual.selection.confirmedAt}:null;
  const candidates=visual.candidates.filter(candidate=>!candidate.screenReview&&!isVisualCandidateRemoved(project,page,candidate.id)&&
    sources.some(source=>source.id===candidate.id))
   .map(candidate=>({...describe(sources.find(source=>source.id===candidate.id)),local:true,callId:candidate.skill?.callId??null,
    versionNumber:visualVersionNumber(visual.candidates,candidate.id),createdAt:candidate.createdAt??null,
    sourceVersionId:candidate.skill?.sourceVersionId??null,sourceSha256:candidate.skill?.sourceSha256??null,
    requestId:candidate.skill?.requestId??candidate.requestId??null,recordPath:candidate.skill?.manifestPath??null,
    stem:candidate.skill?.stem??null,sourceFilePath:candidate.sourceFilePath??null,
    reason:candidate.reason??candidate.canvasReview?.reason??null,
    status:candidate.skillStatus==='accepted'||candidate.id===selection?.candidateId?'formal':
     candidate.skillStatus==='needs_repair'||candidate.canvasReview?.status==='failed'?'needs_repair':'candidate'}));
  const requests=project.visualDrafts?.canvasRestyleRequests?.filter(request=>request.pageId===page.id)??[];
  return {pageId:page.id,name:page.name,businessState:page.businessState??null,source,selection,candidates,requests};
 }

 function projectMembership(project,record){
  if(record.projectStyleSample?.projectId===project.id)return record.projectStyleSample.pages;
  return (project.canvasBatchAttachments??[]).filter(page=>page.batchId===record.id);
 }

 async function batches(project,id){
  if(id!==null){
   if(!validId(id))throw error('请选择原工作台批次。',400);
   const record=await workbench.read(id),mapping=projectMembership(project,record);
   if(!mapping.length)throw error('该批次尚未接回此工程，请先核对原页对应关系。');
   return [{record,mapping}];
  }
  const result=[];
  for await(const {record} of workbench.registeredBatches()){
   if(!record)continue;
   const mapping=projectMembership(project,record);
   if(mapping.length)result.push({record,mapping});
  }
  return result;
 }

 async function state(project,batchId=null){
  const pagesById=new Map(project.pages.map(page=>[page.id,page]));
  const removed=(pageId,id)=>isVisualCandidateRemoved(project,pagesById.get(pageId),id);
  const byPage=new Map(project.pages.map(page=>[page.id,describeProjectPage(project,page)]));
  const scopes=[];
  for(const {record,mapping} of await batches(project,batchId)){
   const [results,resumed]=await Promise.all([restyle.inspect(record),resume.inspect(record)]);
   const {reference,production,execution}=results;
   const scope={batchId:record.id,name:record.name,pageIds:[],projectOwned:record.projectStyleSample?.projectId===project.id,reference:reference?{
    id:reference.id,sha256:reference.image.sha256,name:reference.source.name,remainingLimit:reference.remaining.limit,
    pageIds:reference.remaining.items.flatMap(item=>mapping.filter(page=>page.itemId===item.itemId).map(page=>page.pageId))
   }:null,selection:results.selection,execution,used:production?.used??0,limit:production?.contract?.budget.batch_limit??reference?.remaining.limit??0,
   workbenchHref:workbenchHref(record.id,null)};
   scopes.push(scope);
   for(const target of mapping){
    const page=byPage.get(target.pageId),item=record.items.find(item=>item.id===target.itemId);
    if(!page||!item)continue;
    scope.pageIds.push(page.pageId);
    page.workbenchHref=workbenchHref(record.id,item.id);
    const sources=sourceVersions(project,page.pageId).sources;
    const selectedOrigin=project.visualDrafts?.candidates.find(candidate=>candidate.id===page.selection?.id)?.screenReview;
    const retained=selectedOrigin?.batchId===record.id&&resumed.entries.find(entry=>entry.itemId===item.id&&entry.repairPending&&
     (selectedOrigin.entryId===entry.id||selectedOrigin.runId&&selectedOrigin.runId===entry.adoption?.runId&&
      selectedOrigin.callId===entry.adoption?.callId));
    if(retained){
     page.selection.needsRebuild=true;
     (page.issues??=[]).push(retained.reason);
    }
    const source=sources.find(source=>source.kind==='original'&&source.id===target.sourceVersionId)??sources.find(source=>source.kind==='original'&&source.sha256===target.sourceSha256);
    if(!source||source.sha256!==target.sourceSha256||source.sha256!==item.version.sha256||page.businessState&&page.businessState!==item.businessState){
     (page.issues??=[]).push('原批次的原图或业务状态与此界面不一致，请核对已有对应关系。');
     continue;
    }
    for(const exploration of record.sampleStyle?.explorations??[]){
     if(exploration.approval?.source.itemId!==item.id||exploration.approval.source.sha256!==source.sha256)continue;
     for(const candidate of exploration.candidates){
      const id=restyleId([project.id,page.pageId,record.id,candidate.id,candidate.image.sha256]);
      if(removed(page.pageId,id))continue;
      const call=exploration.calls.find(call=>call.id===candidate.callId);
      const confirmed=record.sampleStyle.references?.find(reference=>reference.candidateId===candidate.id);
      const request=record.chatExecution?.find(value=>value.kind==='sample'&&value.approvalId===exploration.id);
      page.candidates.push({id,batchId:record.id,itemId:item.id,sampleCandidateId:candidate.id,referenceId:confirmed?.id,
       sourceVersionId:source.id,sourceSha256:source.sha256,sha256:candidate.image.sha256,createdAt:candidate.createdAt??call?.createdAt??null,
       status:confirmed||candidate.status==='qualified'?'formal':candidate.status==='needs_repair'?'needs_repair':'candidate',
       callId:candidate.callId,requestId:request?.requestId??null,reason:call?.reason??candidate.issue??null,
       recordPath:exploration.original?.manifestPath??null,stem:exploration.original?.stem??null,sourceFilePath:candidate.image.path,
       referenceSha256:call?.styleReference?.sha256??null,imageUrl:'/api/batch-workbench/'+record.id+'/style/images/'+candidate.id});
     }
    }
    const rows=[...results.history,...(production?[production]:[])];
    for(const run of rows){
     const row=run.rows.find(row=>row.source.itemId===item.id);
     if(!row)continue;
     const origin={batchId:record.id,itemId:item.id,runId:run.id,recordPath:run.manifestPath,stem:row.stem,sourceVersionId:source.id,sourceSha256:source.sha256};
     const executions=(record.chatExecution??[]).filter(request=>request.kind==='visuals'&&request.approvalId===run.reference?.id&&
      request.scope?.items?.some(member=>member.itemId===item.id));
     (page.runs??=[]).push({...origin,active:run.id===production?.id,status:row.status,ready:row.ready,
      reason:run.error??row.reason??null,executions:executions.map(({requestId,status,reason})=>({requestId,status,reason})),
      calls:(row.calls??[]).filter(call=>call.reason&&!(row.candidates??[]).some(candidate=>candidate.callId===call.id))
       .map(({id,status,reason})=>({id,status,reason})),
      waitingFor:(row.waitingFor??[]).map(base=>({...base,pageId:mapping.find(page=>page.itemId===base.itemId)?.pageId??null}))});
     for(const candidate of row.candidates??[]){
      const id=restyleId([project.id,page.pageId,record.id,run.id,candidate.callId,candidate.sha256]);
      if(removed(page.pageId,id))continue;
      page.candidates.push({id,...origin,callId:candidate.callId,sha256:candidate.sha256,createdAt:candidate.createdAt??null,
       imageUrl:candidate.imageUrl,sourceFilePath:candidate.image.path,reason:candidate.issue?.note??candidate.reason??candidate.warning??null,
       status:candidate.canAdopt?'formal':candidate.status==='needs_repair'?'needs_repair':'candidate',referenceSha256:run.originalStyle?.sha256??null,
       active:run.id===production?.id,batchAdoptionId:row.adopted?.id??null,batchAdopted:row.adopted?.adoption?.callId===candidate.callId,
       dependencies:candidate.dependencies?.map(base=>({...base,pageId:mapping.find(page=>page.itemId===base.itemId)?.pageId??null,
        batchVerified:run.rows.some(row=>row.source.itemId===base.itemId&&row.adopted?.artifact.sha256===base.sha256)}))??[]});
     }
    }
    for(const entry of resumed.entries.filter(entry=>entry.kind==='visual'&&entry.itemId===item.id)){
     if(entry.adoption&&page.candidates.some(candidate=>candidate.runId===entry.adoption.runId&&candidate.callId===entry.adoption.callId))continue;
     const id=restyleId([project.id,page.pageId,record.id,entry.id,entry.artifact.sha256]);
     if(removed(page.pageId,id))continue;
     page.candidates.push({id,batchId:record.id,itemId:item.id,entryId:entry.id,sourceVersionId:source.id,sourceSha256:source.sha256,
      createdAt:entry.adoption?.createdAt??entry.createdAt??entry.confirmation?.confirmedAt??null,sha256:entry.artifact.sha256,status:entry.status==='adopted'&&!entry.repairPending&&entry.artifact.mime==='image/png'?'formal':'candidate',
      reason:entry.reason??(entry.artifact.mime!=='image/png'?'组件分析使用正式 PNG，请核对原保存版本。':null),
      sourceFilePath:entry.artifact.path,recordPath:entry.evidence?.recordPath??null,stem:entry.evidence?.stem??null,
      referenceSha256:entry.adoption?.styleReference?.sha256??null,
      dependencies:entry.adoption?.dependencies?.map(base=>({...base,pageId:mapping.find(page=>page.itemId===base.itemId)?.pageId??null,
       batchVerified:resumed.entries.some(entry=>entry.id===base.adoptionId&&entry.current&&entry.status==='adopted'&&entry.artifact.sha256===base.sha256)}))??[],
      originalConfirmation:entry.confirmation??null,imageUrl:'/api/batch-workbench/'+record.id+'/resume/'+entry.id+'/image'});
    }
   }
  }
  const decisions=!batchId&&screenDecisions?await screenDecisions(project):new Map();
  const receipts=project.visualDrafts?.screenReviews??[];
  const pages=[...byPage.values()].filter(page=>!batchId||scopes[0].pageIds.includes(page.pageId));
  for(const page of pages){
   page.issues??=[];
   page.runs??=[];
   const savedVersions=visualPageState(project,page.pageId).candidates;
   const present=new Set(page.candidates.map(candidate=>candidate.id));
   for(const candidate of savedVersions){
    if(!candidate.screenReview||present.has(candidate.id)||removed(page.pageId,candidate.id)||
       batchId&&candidate.screenReview.batchId!==batchId)continue;
    page.candidates.push({id:candidate.id,sha256:candidate.sha256,createdAt:candidate.createdAt??null,
     imageUrl:observationUrl(project.id,page.pageId,candidate.id),status:'candidate',batchId:candidate.screenReview.batchId});
   }
   for(const candidate of page.candidates){
    const decision=decisions.get(candidate.id);
    if(decision){
     candidate.status=decision.decision==='repair'?'needs_repair':'formal';
     candidate.reason=decision.note;
     candidate.batchDecision=decision.decision;
    }
    candidate.repair=receipts.findLast(receipt=>receipt.action==='repair'&&receipt.pages.some(row=>row.pageId===page.pageId&&row.id===candidate.id))?.pages[0]??null;
    if(candidate.repair)candidate.repairSchedule=receipts.findLast(receipt=>receipt.action==='repair-schedule'&&
     receipt.request.pageId===page.pageId&&receipt.request.candidateId===candidate.id)??null;
   }
   const selectionRepair=page.candidates.some(candidate=>candidate.id===page.selection?.candidateId&&(candidate.repair||candidate.batchDecision==='repair'));
   if(page.selection)page.selection.needsRepair=selectionRepair;
   const repair=page.candidates.some(candidate=>(candidate.status==='needs_repair'||candidate.repair)&&candidate.id!==page.selection?.candidateId);
   const adopted=new Set(receipts.filter(receipt=>receipt.action==='adopt').flatMap(receipt=>
    receipt.pages.filter(row=>row.pageId===page.pageId).map(row=>row.id)));
   const selectedCandidate=page.candidates.find(candidate=>candidate.id===page.selection?.candidateId);
   for(const candidate of page.candidates){
    const olderLocalVersion=candidate.local&&selectedCandidate?.local&&candidate.versionNumber<selectedCandidate.versionNumber;
    candidate.pendingReview=candidate.status==='formal'&&!candidate.repair&&candidate.id!==page.selection?.candidateId&&
     candidate.sha256!==page.selection?.sha256&&!adopted.has(candidate.id)&&!olderLocalVersion&&(!page.selection||candidate.active!==false);
   }
   if(page.selection&&selectedCandidate)page.selection.versionNumber=selectedCandidate.versionNumber;
   const formal=page.candidates.some(candidate=>candidate.pendingReview);
   const selectedOrigin=project.visualDrafts?.candidates.find(candidate=>candidate.id===page.selection?.id)?.screenReview;
   const waiting=page.runs.filter(row=>row.active&&(!page.selection||
    row.batchId===selectedOrigin?.batchId&&row.itemId===selectedOrigin?.itemId)).flatMap(row=>row.waitingFor);
   const latest=page.candidates.filter(c=>c.local).at(-1);
   const currentRepair=latest?.batchDecision==='repair'&&(!selectedCandidate||latest.versionNumber>=selectedCandidate.versionNumber);
   page.stage=currentRepair?'needs-repair':waiting.length?'awaiting-base':formal?'visual-review':selectionRepair||repair&&!page.selection?'needs-repair':
    page.selection?.needsRebuild?'visual-production':page.selection?'component-analysis':
    page.issues.length||page.runs.some(row=>row.status==='blocked')||page.requests.at(-1)?.status==='blocked'?'blocked':
    page.candidates.length?'visual-review':page.runs.length||page.requests.length?'visual-production':page.source?'original':null;
   page.needsReview=['visual-review','needs-repair','blocked','awaiting-base'].includes(page.stage);
  }
  return {pages,scopes,receipts};
 }

 function selection(current,{scope,batchId,choices=[]}){
  const batch=current.scopes.find(record=>record.batchId===batchId);
  if(!scope||!['page','selected','batch'].includes(scope.kind)||scope.kind==='batch'&&!batch||
   scope.kind==='page'&&!validId(scope.pageId)||scope.kind==='selected'&&!Array.isArray(scope.pageIds))
   throw error('请选择当前页、实际勾选页或一批已明确登记的界面。',400);
  const pageIds=scope.kind==='batch'?batch.pageIds:scope.kind==='selected'?scope.pageIds:[scope.pageId];
  if(!pageIds.length||new Set(pageIds).size!==pageIds.length||pageIds.some(id=>!validId(id)||!current.pages.some(page=>page.pageId===id)))
   throw error('原范围已变化，请重新勾选工程界面。');
  if(!Array.isArray(choices)||new Set(choices.map(choice=>choice?.pageId)).size!==choices.length||
   choices.some(choice=>!pageIds.includes(choice?.pageId)||!validId(choice.candidateId)))
   throw error('请在选定范围内为每页核对一个具体图版。',400);
  return {batch,pageIds,choices};
 }

 function plan(current,input){
  const {batch,pageIds,choices}=selection(current,input);
  const pages=pageIds.map(pageId=>{
   const page=current.pages.find(row=>row.pageId===pageId),picked=choices.find(choice=>choice.pageId===pageId);
   const candidate=page.candidates.find(candidate=>candidate.id===picked?.candidateId&&(!input.batchId||candidate.batchId===input.batchId||candidate.local));
   const reason=!picked?'请选择要审核的正式图版。':!candidate?'该页没有所选图版，请刷新核对。':
    candidate.status!=='formal'?'等待原候选通过审核并正式晋级。':candidate.repair?'该图版已提出返修，请核对后续版本。':null;
   return {pageId,name:page.name,source:candidate?.sourceVersionId?{id:candidate.sourceVersionId,sha256:candidate.sourceSha256}:page.source,
    selection:page.selection,candidate,reason};
  });
  let changed;
  do{
   changed=false;
   for(const page of pages.filter(page=>!page.reason)){
    const blocking=page.candidate.dependencies?.find(base=>{
     const adopting=pages.find(row=>row.pageId===base.pageId&&!row.reason);
     if(adopting)return adopting.candidate.sha256!==base.sha256;
     const selected=current.pages.find(row=>row.pageId===base.pageId)?.selection;
     return selected?selected.sha256!==base.sha256||selected.needsRepair:!base.batchVerified;
    });
    if(blocking){page.reason='等待采用正式底图 '+blocking.stem;changed=true;}
   }
  }while(changed);
  const reference=batch?.reference??null;
  const references=[...new Map(pages.flatMap(({candidate})=>{
   if(!candidate?.referenceSha256||candidate.referenceSha256===reference?.sha256)return [];
   const locked=current.scopes.find(scope=>scope.batchId===candidate.batchId)?.reference;
   return [[candidate.referenceSha256,{sha256:candidate.referenceSha256,
    name:locked?.sha256===candidate.referenceSha256?locked.name:'原清单风格参考'}]];
  })).values()];
  const review={pageCount:pages.length,reference,newImageCalls:0,next:'采用正式图，继续组件分析',
   references,
   pages:pages.map(({pageId,name,source,selection,candidate,reason})=>({pageId,name,source,
    expectedSelectionId:selection?.id??null,candidate:candidate??null,reason}))};
  const frozen=review.pages.map(({candidate,...page})=>({...page,candidate:candidate&&{
   id:candidate.id,sha256:candidate.sha256,sourceVersionId:candidate.sourceVersionId,referenceSha256:candidate.referenceSha256,
   dependencies:candidate.dependencies?.map(({stem,itemId,pageId,sha256})=>({stem,itemId,pageId,sha256})),status:candidate.status,repair:candidate.repair}}));
  return {...review,digest:hash(JSON.stringify({...review,pages:frozen}))};
 }

 function schedulePlan(current,input){
  const {batch,pageIds}=selection(current,input),reference=batch?.reference;
  if(!batch?.projectOwned||!reference)throw error('请先在此工程的风格样图里确认参考版本与余图额度。');
  const newImageCalls=Math.max(0,batch.limit-batch.used);
  const pages=pageIds.map(pageId=>{
   const page=current.pages.find(row=>row.pageId===pageId),run=page.runs.find(row=>row.batchId===batch.batchId&&row.active);
   const reason=!reference.pageIds.includes(pageId)?'此页未纳入当前样图授权。':
    !newImageCalls?'可采用已有正式稿，当前剩余生图额度为零。':
    run?.waitingFor.length?'等待底图 '+run.waitingFor.map(base=>base.stem).join('、'):
    run?.status==='accepted'?'已有正式稿，等待审核采用。':run?.reason??null;
   return {pageId,name:page.name,itemId:run?.itemId??null,reason,eligible:reference.pageIds.includes(pageId)&&!!newImageCalls&&run?.status!=='accepted'};
  });
  const next=batch.execution&&['sending','accepted','running','unknown'].includes(batch.execution.status)?
   '核对原请求 '+batch.execution.requestId:pages.some(page=>page.itemId)?'沿原清单处理就绪页':'确认原范围后在工作台绑定原清单';
  const review={reference,pageCount:pages.length,newImageCalls,next,pages};
  return {...review,digest:hash(JSON.stringify(review))};
 }

 async function repairPlan(project,current,request,operationId){
  const {pageId,candidateId,batchId,callLimit}=request;
  const page=current.pages.find(page=>page.pageId===pageId);
  const candidate=page?.candidates.find(candidate=>candidate.id===candidateId&&candidate.batchId===batchId);
  if(!candidate?.repair||!candidate.runId||!candidate.callId)throw error('请先为此页原候选保存具体返修意见。');
  const {itemId,runId,callId,sha256}=candidate;
  const approval={projectId:project.id,itemId,runId,callId,sha256,callLimit,note:candidate.repair.note};
  const plan=await restyle.previewRepair(batchId,operationId?{...approval,operationId}:approval);
  const membership=projectMembership(project,await workbench.read(batchId));
  const dependents=(plan.dependents??[]).map(row=>({...row,pageId:membership.find(item=>item.itemId===row.itemId)?.pageId??null}));
  const review={pageCount:1,newImageCalls:callLimit,reference:plan.reference,
   next:'从原候选定向返修',candidate:{id:candidateId,sha256,callId},note:approval.note,
   pages:[{pageId,itemId,name:page.name}],dependents,impact:plan.impact??null};
  return {review:{...review,digest:hash(JSON.stringify([review,plan]))},plan,approval};
 }

 async function update(projectId,input){
  if(!input||!['preview','adopt','repair','repair-preview','repair-schedule','schedule-preview','schedule'].includes(input.action))throw error('请选择整图审核操作。',400);
  if(input.action==='preview')return plan(await state(await service.readCanvasProject(projectId),input.batchId),input);
  if(input.action==='schedule-preview')return schedulePlan(await state(await service.readCanvasProject(projectId),input.batchId),input);
  if(input.action==='repair-preview'){
   const project=await service.readCanvasProject(projectId);
   return (await repairPlan(project,await state(project,input.batchId),input)).review;
  }
  const {action,operationId}=input;
  if(!validId(operationId))throw error('请提供本次整图确认记录。',400);
  return service.protectHistoryDuring(projectId,async()=>{
   if(!service.projects.has(projectId))await service.open(projectId,{onlyIfClosed:true});
   const project=service.current(projectId);
   const request=action==='repair'?{pageId:input.pageId,candidateId:input.candidateId,batchId:input.batchId??null,note:typeof input.note==='string'?input.note.trim():null}:
    action==='repair-schedule'?{pageId:input.pageId,candidateId:input.candidateId,batchId:input.batchId,callLimit:input.callLimit,digest:input.digest}:
    {digest:input.digest,scope:input.scope,batchId:input.batchId??null,choices:input.choices};
   const prior=project.visualDrafts?.screenReviews?.find(receipt=>receipt.id===operationId);
   if(prior){
    if(prior.action!==action||!isDeepStrictEqual(prior.request,request))throw error('本次确认编号已对应另一操作。');
    return prior;
   }
   const current=await state(project,request.batchId),receipt={id:operationId,action,request,confirmedAt:new Date().toISOString(),newImageCalls:0,pages:[]};
   if(action==='repair-schedule'){
    const {review,plan,approval}=await repairPlan(project,current,request,operationId);
    if(request.digest!==review.digest)throw error('原返修范围或本次额度已变化，请重新核对。');
    await restyle.repair(request.batchId,{...approval,operationId},plan);
    return saveScreenReview(service,project,{...receipt,pages:review.pages,reference:review.reference,newImageCalls:review.newImageCalls,
     dependents:review.dependents,impact:review.impact,workbenchHref:workbenchHref(request.batchId,approval.itemId)},[]);
   }
   if(action==='schedule'){
    const review=schedulePlan(current,input);
    if(review.digest!==input.digest)throw error('原范围、依赖或剩余额度已变化，请重新核对。');
    const pages=review.pages.filter(page=>page.eligible);
    if(!pages.length||!pages.some(page=>!page.reason))throw error('这个范围尚无可开始的独立页面。');
    const record=await workbench.read(request.batchId),members=projectMembership(project,record);
    const itemIds=pages.map(page=>members.find(row=>row.pageId===page.pageId).itemId);
    await restyle.select(request.batchId,{referenceId:review.reference.id,operationId,itemIds,projectId});
    return saveScreenReview(service,project,{...receipt,pages,reference:review.reference,newImageCalls:review.newImageCalls,
     workbenchHref:workbenchHref(request.batchId,itemIds[0])},[]);
   }
   if(action==='repair'){
    const {pageId,candidateId,note}=request;
    const candidate=current.pages.find(page=>page.pageId===pageId)?.candidates.find(candidate=>candidate.id===candidateId);
    if(!candidate||!note||note.length>4000)throw error('请核对实际候选并填写具体返修意见。',400);
    const {id,sha256,batchId,itemId,runId,callId,requestId,sourceFilePath,recordPath,stem}=candidate;
    receipt.pages=[{pageId,id,sha256,batchId,itemId,runId,callId,requestId,sourceFilePath,recordPath,stem,note}];
    return saveScreenReview(service,project,receipt,[]);
   }
   const review=plan(current,input);
   if(request.scope?.kind==='page'&&review.pages.length===1){
    const [{pageId,candidate}]=review.pages;
    const selection=current.pages.find(page=>page.pageId===pageId)?.selection;
    if(candidate&&selection?.candidateId===candidate.id&&selection.sha256===candidate.sha256){
     const recorded=current.receipts.findLast(receipt=>receipt.action==='adopt'&&receipt.confirmedAt===selection.confirmedAt&&
      isDeepStrictEqual(receipt.request,request)&&receipt.pages.some(page=>page.pageId===pageId&&page.id===candidate.id&&page.sha256===candidate.sha256));
     if(recorded)return recorded;
    }
   }
   if(review.digest!==input.digest)throw error('图版、原范围或采用状态已变化，请重新预览核对。');
   const ready=review.pages.filter(page=>!page.reason);
   if(!ready.length)throw error('当前范围尚无可以采用的正式图。');
   const results=[];
   for(const {pageId,candidate} of ready){
    const {id,sha256,sourceFilePath,sourceVersionId,sourceSha256,batchId,itemId,runId,callId,entryId,sampleCandidateId,referenceId,local}=candidate;
    if(sourceVersionId){
     const source=sourceVersions(project,pageId).sources.find(row=>row.id===sourceVersionId&&row.sha256===sourceSha256);
     const bytes=source&&await readSource(service,join(service.directory(projectId),source.file),imageLimit);
     if(!bytes||hash(bytes)!==sourceSha256)throw error('工程原图摘要已变化，请刷新核对。');
    }
    if(local)await canvasRestyle.verifyAdoptedFile(visualPageState(project,pageId).candidates.find(row=>row.id===id),project);
    const origin={batchId,itemId,runId,callId,entryId,sampleCandidateId,referenceId,sourceVersionId,sourceSha256,recordPath:candidate.recordPath,stem:candidate.stem,referenceSha256:candidate.referenceSha256};
    let artifact;
    if(entryId)artifact=await resume.artifact(batchId,entryId,'visual');
    else if(referenceId)artifact=await style.referenceImage(batchId,referenceId);
    else if(sampleCandidateId)artifact=await style.reviewedImage(batchId,sampleCandidateId);
    else if(!local)artifact=await restyle.image(batchId,runId,callId,{requireFormal:true});
    results.push({pageId,id,sha256,sourceFilePath,bytes:artifact?.bytes,origin,local});
    receipt.pages.push({pageId,id,sha256,...origin});
   }
   const ownBatches=new Set(current.scopes.filter(scope=>scope.projectOwned).map(scope=>scope.batchId));
   const groups=new Map();
   for(const {candidate} of ready){
    if(!candidate.active||candidate.batchAdopted||!ownBatches.has(candidate.batchId))continue;
    const key=candidate.batchId+'/'+candidate.runId,group=groups.get(key)??[];
    group.push({itemId:candidate.itemId,callId:candidate.callId,sha256:candidate.sha256,expectedAdoptionId:candidate.batchAdoptionId});
    groups.set(key,group);
   }
   for(const [key,choices] of groups){
    const [batchId,runId]=key.split('/');
    await restyle.adopt(batchId,{runId,operationId:restyleId([projectId,operationId,key]),choices});
   }
   return saveScreenReview(service,project,receipt,results);
  });
 }

 async function adoptImageVersion({projectId,pageId,nodeId,versionId,expectedWholeId}){
  if(![projectId,pageId,nodeId,versionId].every(validId))return null;
  const project=await service.readCanvasProject(projectId),page=service.pageFor(project,pageId);
  const graph=imageVersionCanvas(project,pageId);
  const node=graph.nodes.find(node=>node.id===nodeId&&node.versionId===versionId);
  if(node?.kind!=='candidate'||!node.preview.sha256)return null;
  const current=await state(project),reviewed=current.pages.find(row=>row.pageId===pageId);
  const candidate=reviewed.candidates.find(row=>row.id===nodeId&&row.sha256===node.preview.sha256);
  if(candidate?.status!=='formal')return null;
  const adopted=currentImageAdoption(page,false);
  if(expectedWholeId!==undefined&&(adopted?.versionId??null)!==expectedWholeId)throw error('已采用整图发生变化，请刷新审核。');
  if(adopted?.nodeId===nodeId&&adopted.versionId===versionId&&reviewed.selection?.candidateId===nodeId&&
   current.receipts.some(receipt=>receipt.action==='adopt'&&receipt.pages.some(row=>row.pageId===pageId&&row.id===nodeId&&row.sha256===candidate.sha256)))
   return adopted;
  const selection={scope:{kind:'page',pageId},choices:[{pageId,candidateId:nodeId}]};
  const preview=plan(current,selection);
  await update(projectId,{...selection,action:'adopt',digest:preview.digest,operationId:randomUUID()});
  const saved=service.pageFor(await service.readCanvasProject(projectId),pageId);
  return saved.imageVersionCanvas?.adoptions?.find(item=>item.nodeId===nodeId&&item.versionId===versionId)??null;
 }

 return {
  read:async (projectId,batchId)=>state(await service.readCanvasProject(projectId),batchId),
  adoptImageVersion,
  async latestAdoption(projectId){
   const project=await service.readCanvasProject(projectId);
   return {receiptId:project.visualDrafts?.screenReviews?.findLast(receipt=>receipt.action==='adopt')?.id??null};
  },
  update
 };
}
