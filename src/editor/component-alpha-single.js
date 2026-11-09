import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {assertTaskExecution,assertApprovalExecution} from './portable-project.js';
import {assertDirectionDispatch} from './direction-replacement.js';
import {belongsToCurrentVersion,pageDraft} from './page-state.js';
import {snapshotComponentHistoryMaterials} from './component-history-materials.js';

const copy=v=>structuredClone(v),sha=v=>createHash('sha256').update(v).digest('hex');
const fail=message=>{throw new ProjectError(message,409);};
export const singleWorkflowVersion='black-white-pair-ui-assets-2026-11-09-alpha-single';
const limits={direct:0,solid:0,alpha:1};

// 透明续作保存独立的批准和执行谱系；前次的账本、回执与执行身份始终只读。
export function createAlphaSingle(service,{state,rootOf,runtime,adapter,exclusive,consecutiveTimeouts},{rootSolid=false}={}){
 const kind=rootSolid?'alpha-solid-single':'alpha-single',collection=rootSolid?'solidSingle':'single',workflowVersion=rootSolid?'black-white-pair-ui-assets-2026-11-09-solid-alpha-single':singleWorkflowVersion;
 const historicalCalls=rootSolid?2:6,lineageLimit=historicalCalls+1,approvalSchema=`component-${kind}-approval-v1`;
 const proposals=id=>state(id)[collection+'Proposals']??=[];
 const approvals=id=>state(id)[collection+'Approvals']??=[];
 const assertProposal=proposal=>{if(rootSolid){const {digest,...body}=proposal;if(sha(JSON.stringify(body))!==digest)fail('原两次制作的续作方案材料或预算已变化，请重新审阅');}};
 const taskOf=(id,taskId)=>{const task=state(id).tasks.find(t=>t.id===taskId);if(!task)fail('前次组件任务不存在');return task;};
 const sameScope=(a,b)=>a.pageId===b.pageId&&a.interfaceVersionId===b.interfaceVersionId&&a.listDigest===b.listDigest&&a.componentId===b.componentId&&a.source.sha256===b.source.sha256;
 const materialFiles=task=>snapshotComponentHistoryMaterials(task,{taskDirectory:rootOf(task),projectDirectory:service.directory(task.projectId)});
 function assertFinished(id,task){
  const p=service.current(id);assertTaskExecution(service,id,task.id);assertDirectionDispatch(p,task);
  const originalApproval=[...(p.referencePlanning?.approvals??[]),...(state(id).revisionApprovals??[]),...(state(id).successorApprovals??[]),...(state(id).intermediateApprovals??[]),...approvals(id)].find(a=>a.id===task.approval?.id);
  if(!isDeepStrictEqual(originalApproval,task.approval))fail('历史原批准已变化，先核对原范围与额度');
  if(!task.initialized||!task.identity||!task.contractSha256||task.inFlight||task.requestStatus==='unknown'||task.request?.status==='unknown'||task.request?.pendingReturn||task.request?.persistenceError||task.paused||task.returnBlock&&!task.returnBlock.resolvedAt||task.lateReturns?.some(r=>r.status==='pending_reconcile'))fail('历史执行有未知、在途、暂停或保存待核对项，保留同一原事务');
  if(!['budget_exhausted','ended_with_missing'].includes(task.status)||task.requestStatus!=='failed'||task.request?.status!=='failed')fail('历史执行尚未按原批准结束');
  if(task.operations?.some(o=>!task.events.some(e=>e.operationId===o.operationId)))fail('历史执行有未核对的原操作');
  const image=p.componentImageCoordination?.images.find(i=>i.id===task.imageCoordinationId);
  if(!image?.receipt?.workflowEnded||image.owner?.state!=='released'||!image.receipt.missing.includes(task.componentId))fail('历史图片级执行期尚未收尾或缺件归属待核对');
  const execution=task.request?.execution,member=image.members.find(m=>m.taskId===task.id&&m.requestId===task.requestId&&m.componentId===task.componentId);
  if(!member||task.request?.context?.id!==task.id||!execution?.startedAt||execution.executorId!==image.owner.executorId||execution.runId!==image.owner.runId||execution.imageCoordinationId!==image.id||execution.coordinatorThreadId!==image.owner.coordinatorThreadId)fail('历史原请求与图片级owner、run归属不符');
  if(!belongsToCurrentVersion(p,task.pageId,task)||pageDraft(p,task.pageId)?.digest!==task.listDigest)fail('原界面版本或权威清单已变化');
  return image;
 }
 function checkFacts(id,task,{approvalId}={}){
  const p=service.current(id),image=assertFinished(id,task),middle=rootSolid?task:taskOf(id,task.predecessor?.taskId),old=rootSolid?task:taskOf(id,middle.predecessor?.taskId);
  if(rootSolid&&(task.predecessor||task.continuationKind||task.maxCalls!==2||task.row.outputType!=='透明PNG'||task.attempt?.phase!=='solid'))fail('须为原direct1加solid1的两次已结束制作');
  if(!rootSolid&&(task.continuationKind!=='alpha-intermediate'||task.approval.schema!=='component-alpha-intermediate-approval-v1'||task.maxCalls!==2||task.predecessor?.lineageCallLimit!==6||task.attempt?.phase!=='alpha'||middle.continuationKind||middle.approval.schema!=='component-fallback-successor-approval-v1'||middle.maxCalls!==3||middle.predecessor?.lineageCallLimit!==4||old.predecessor||old.maxCalls!==1||old.attempt?.phase!=='direct'||[old,middle,task].some(t=>t.row.outputType!=='透明PNG'||!sameScope(t,task))))fail('单次透明续作须核对原direct1、首后继3及上期透明2的完整三代历史');
  for(const [child,parent] of rootSolid?[]:[[task,middle],[middle,old]])if(child.predecessor.requestId!==parent.requestId||child.predecessor.approvalId!==parent.approval.id||child.predecessor.imageCoordinationId!==parent.imageCoordinationId)fail('三代历史谱系归属不符');
  assertFinished(id,middle);assertFinished(id,old);
  if(state(id).tasks.some(t=>sameScope(t,task)&&(t.binding||t.candidateId||t.deliveredVersionId||t.supplementalDeliveries?.length)))fail('同一缺件已有合格补充，先引用原合格版本');
  const historical=new Set([old.approval.id,middle.approval.id,task.approval.id,approvalId]);
  for(const a of [...(state(id).successorApprovals??[]),...(state(id).intermediateApprovals??[]),...(state(id).singleApprovals??[]),...(state(id).solidSingleApprovals??[])]){
   if(historical.has(a.id))continue;
   const parent=state(id).tasks.find(t=>t.id===a.predecessorTaskId);
   if(parent&&sameScope(parent,task))fail('同根缺件已有其他独立批准或执行期，请核对原事务及累计范围');
  }
  for(const t of [old,middle,task])if(p.sceneAssembly?.batches.find(b=>b.id===t.assemblyScope?.batchId)?.enabled===false)fail('原批次已暂停，停止新增单次透明调用');
  if(consecutiveTimeouts()>=2)fail('连续基础设施超时已熔断，先核对原调用');
  return {image,middle,old};
 }
 async function inspect(id,task,{approvalId,expected}={}){
  const {image,middle,old}=checkFacts(id,task,{approvalId});await runtime.requireWorkflowVersion(workflowVersion);
  for(const t of rootSolid?[task]:[old,middle,task]){
   await runtime.requireReady(t.workflow,{requireBinding:true});
   for(const ref of t.references)if(sha(await readFile(ref.path))!==ref.sha256)fail('历史源图或参考摘要已变化');
   if(sha(await readFile(t.listing))!==t.listingSha256)fail('历史权威清单摘要已变化');
   for(const event of t.events.filter(e=>e.rawResultSha256))if(sha(await readFile(event.input.arguments.result_json_path))!==event.rawResultSha256)fail('历史完整原返回摘要已变化');
  }
  const authority=await adapter({operation:kind+'-inspect',operation_id:'single-'+randomUUID(),arguments:{component_id:'C01',...(expected?{expected:expected.authority.intermediate}:{})},output:join(rootOf(task),'workflow'),evidence:join(service.directory(id),'generation','single-checks'),task:task.id,owner:`layerscene-${task.id}`,workflow:task.workflow});
  if(!authority.eligible||authority.dispatchGranted||authority.status?.circuit_open||authority.status?.paused||!isDeepStrictEqual(authority.identity,task.identity)||authority.confirmation_id!==task.approval.id)fail(rootSolid?'原冻结工作流未确认两次历史与唯一solid':'原冻结工作流未确认三代历史与唯一solid');
  const solid=middle.events.find(e=>e.input?.operation==='commit-reviewed'&&e.input.arguments?.phase==='solid'&&!e.application?.authority?.error),accepted=middle.events.find(e=>e.input?.operation==='accept-return'&&e.input.arguments?.attempt_id===solid?.input.arguments.attempt_id&&e.rawResultSha256&&!e.lateReturn),a=authority.intermediate;
  if(rootSolid){if(!solid||!accepted||a.attempt_id!==solid.input.arguments.attempt_id||a.candidate_sha256!==accepted.input.arguments.expected_image_sha256||a.contract_sha256!==task.contractSha256||a.identity_sha256!==task.identitySha256||a.call_limit!==2||a.reserved_calls!==2||a.historical_calls!==2)fail('原两次预算、solid审核与完整返回不符');}
  else if(!solid||!accepted||a.attempt_id!==solid.input.arguments.attempt_id||a.candidate_sha256!==accepted.input.arguments.expected_image_sha256||a.contract_sha256!==task.contractSha256||a.identity_sha256!==task.identitySha256||a.call_limit!==2||a.reserved_calls!==2||a.historical_calls!==6||a.solid_authority.contract_sha256!==middle.contractSha256||a.solid_authority.reserved_calls!==3||a.predecessor.contract_sha256!==old.contractSha256||a.predecessor.reserved_calls!==1)fail('三代历史预算、原审核、完整返回或唯一solid归属不符');
  if(rootSolid){
   if(a.historical_attempts?.length!==2||a.historical_attempts[0].phase!=='direct'||a.historical_attempts[1].phase!=='solid')fail('原两次调用的权威历史不完整');
   for(const h of a.historical_attempts){
    const returns=task.events.filter(e=>e.input?.operation==='accept-return'&&e.input.arguments?.phase===h.phase&&e.input.arguments.attempt_id===h.attempt_id&&e.rawResultSha256&&!e.lateReturn&&!e.application?.authority?.error);
    if(!returns.length||returns.some(e=>e.input.arguments.expected_image_sha256!==h.candidate_sha256||e.input.arguments.expected_result_fingerprint!==h.result_fingerprint||e.input.arguments.forwarded!==true))fail('原完整返回与两次权威调用历史不一致');
    if(h.phase==='direct'){
     const rejected=task.events.findLast(e=>e.input?.operation==='reject-reviewed'&&e.input.arguments?.phase==='direct'&&e.input.arguments.attempt_id===h.attempt_id&&!e.application?.authority?.error)?.input.arguments;
     if(!rejected||rejected.candidate_sha256!==h.candidate_sha256||rejected.reason?.trim()!==h.failure_reason||!isDeepStrictEqual(rejected.review,h.rejection_review))fail('原direct失败审核与权威历史不一致');
    }
   }
  }
  const snapshot={task:copy(task),image:copy(image),authority:copy(authority),files:await materialFiles(task),...(!rootSolid?{ancestor:{task:copy(middle),image:copy(assertFinished(id,middle)),files:await materialFiles(middle)},root:{task:copy(old),image:copy(assertFinished(id,old)),files:await materialFiles(old)}}:{})};
  if(expected&&!isDeepStrictEqual(snapshot,expected))fail(rootSolid?'原两次历史材料或停止状态已变化，请重新审阅单次透明续作':'三代历史材料或停止状态已变化，请重新审阅单次透明续作');
  checkFacts(id,task,{approvalId});return snapshot;
 }
 const propose=(id,input)=>exclusive('all-generation',async()=>{
  const task=taskOf(id,input.predecessorTaskId),snapshot=await inspect(id,task);
  const proposal={id:randomUUID(),predecessorTaskId:task.id,projectId:id,pageId:task.pageId,componentId:task.componentId,row:copy(task.row),listDigest:task.listDigest,sourceSha256:task.source.sha256,identitySha256:task.identitySha256,qualityProfile:'standalone-components-v1',maxCalls:1,phaseCallLimits:copy(limits),originalBudget:{used:historicalCalls,maxCalls:historicalCalls},historicalBudgets:rootSolid?[{used:2,maxCalls:2,taskId:task.id}]:[{used:1,maxCalls:1,taskId:snapshot.root.task.id},{used:3,maxCalls:3,taskId:snapshot.ancestor.task.id},{used:2,maxCalls:2,taskId:task.id}],solid:{taskId:rootSolid?task.id:snapshot.ancestor.task.id,attemptId:snapshot.authority.intermediate.attempt_id,candidateSha256:snapshot.authority.intermediate.candidate_sha256},lineageCallLimit:lineageLimit,stopCondition:'仅复用已审合格solid原图进行alpha；主体完整实心内面、边框与高光保持；仅一次全新隔离alpha，无重试；质量失败即结束；合格即停；未知、保存失败、归属不明、材料漂移、暂停、方向替换、熔断或额度耗尽停止新增调用；核对同次原返回，不重生、不换工具、不算法修补原PNG',snapshot,createdAt:new Date().toISOString()};
  proposal.digest=sha(JSON.stringify(proposal));proposals(id).push(proposal);
  try{await service.save(id);}catch(error){state(id)[collection+'Proposals']=proposals(id).filter(p=>p!==proposal);throw error;}return copy(proposal);
 });
 const approve=(id,input)=>exclusive('all-generation',async()=>{
  const proposal=proposals(id).find(p=>p.id===input.proposalId);
  if(!proposal||proposal.digest!==input.digest)fail('透明续作方案已变化，请重新审阅');
  assertProposal(proposal);
  if(input.actor!=='user'||typeof input.evidence!=='string'||!input.evidence.trim()||input.evidence.length>12000)fail('需要实际用户对独立新增范围和1次额度的明确批准依据');
  const prior=approvals(id).find(a=>a.proposalId===proposal.id);if(prior){if(prior.evidence!==input.evidence)fail('同一批准已有不同确认依据');return copy(prior);}
  await inspect(id,taskOf(id,proposal.predecessorTaskId),{expected:proposal.snapshot});
  const a={id:randomUUID(),schema:approvalSchema,proposalId:proposal.id,proposalDigest:proposal.digest,digest:proposal.listDigest,version:proposal.snapshot.task.listVersion,pageId:proposal.pageId,componentIds:[proposal.componentId],actor:'user',purpose:'production',productionAuthorized:true,route:'transparent-first-v3',maxCalls:1,memberBudgets:[{componentId:proposal.componentId,maxCalls:1,phaseCallLimits:copy(limits)}],predecessorTaskId:proposal.predecessorTaskId,continuationKind:kind,requestId:randomUUID(),stopCondition:proposal.stopCondition,references:copy(proposal.snapshot.task.references),evidence:input.evidence,createdAt:new Date().toISOString()};
  approvals(id).push(a);try{await service.save(id);}catch(error){state(id)[collection+'Approvals']=approvals(id).filter(value=>value!==a);throw error;}return copy(a);
 });
 async function validate(id,approvalId){
  const approval=approvals(id).find(a=>a.id===approvalId),proposal=proposals(id).find(p=>p.id===approval?.proposalId);
  if(!approval||!proposal)fail('独立透明续作批准不存在');
  assertProposal(proposal);
  assertApprovalExecution(service,id,approval.id);
  if(approval.schema!==approvalSchema||approval.continuationKind!==kind||proposal.lineageCallLimit!==lineageLimit||proposal.originalBudget.used!==historicalCalls||proposal.originalBudget.maxCalls!==historicalCalls||approval.proposalDigest!==proposal.digest||approval.predecessorTaskId!==proposal.predecessorTaskId||approval.maxCalls!==1||approval.actor!=='user'||approval.purpose!=='production'||approval.productionAuthorized!==true||approval.route!=='transparent-first-v3'||approval.stopCondition!==proposal.stopCondition||!isDeepStrictEqual(approval.componentIds,[proposal.componentId])||!isDeepStrictEqual(approval.memberBudgets,[{componentId:proposal.componentId,maxCalls:1,phaseCallLimits:limits}])||!isDeepStrictEqual(approval.references,proposal.snapshot.task.references))fail('独立透明续作批准或新增预算已变化，保留原记录并重新核对');
  const snapshot=await inspect(id,taskOf(id,approval.predecessorTaskId),{approvalId,expected:proposal.snapshot});return {approval,proposal,snapshot};
 }
 async function prepare(input){
  const id=input.context.projectId,{approval,proposal,snapshot}=await validate(id,input.context.approvalId),old=snapshot.task,c=input.context;
  if(c.continuationKind!==kind||input.requestId!==approval.requestId||c.predecessorTaskId!==old.id||c.pageId!==old.pageId||c.componentId!==old.componentId||c.maxCalls!==1||input.text!==proposal.stopCondition)fail('透明续作请求须消费同一独立批准和冻结范围');
  const existing=state(id).tasks.find(t=>t.approval.id===approval.id);
  if(existing){
   const image=service.current(id).componentImageCoordination?.images.find(i=>i.id===existing.imageCoordinationId);
   if(existing.preparation?.state!=='preparing'||!isDeepStrictEqual(existing.preparation.input,input)||existing.requestId!==approval.requestId||existing.predecessor?.taskId!==old.id||!isDeepStrictEqual(existing.approval,approval)||existing.request||existing.requestStatus||existing.initialized||existing.attempt||existing.inFlight||existing.events.length||existing.operations.length||existing.executors.length||image?.owner||image?.receipt)fail('该独立批准已经消费，请恢复同一透明续作请求并核对原执行');
   return {context:copy(existing)};
  }
  const workflow=await runtime.requireWorkflowVersion(workflowVersion);
  const predecessor={taskId:old.id,requestId:old.requestId,imageCoordinationId:old.imageCoordinationId,owner:copy(snapshot.image.owner),approvalId:old.approval.id,authority:copy(snapshot.authority.intermediate),rootTaskId:rootSolid?old.id:snapshot.root.task.id,lineageTaskIds:rootSolid?[old.id]:[snapshot.root.task.id,snapshot.ancestor.task.id,old.id],historicalBudgets:copy(proposal.historicalBudgets),originalBudget:copy(proposal.originalBudget),lineageCallLimit:proposal.lineageCallLimit};
  const basis=Object.fromEntries(['kind','projectId','pageId','interfaceId','interfaceVersionId','analysisRequestId','componentId','row','ordinaryTexts','source','references','listing','listingSha256','listVersion','listDigest','series','instance','targetEpoch','targetVersion','detailTarget'].filter(key=>Object.hasOwn(old,key)).map(key=>[key,copy(old[key])]));
  const task={...basis,continuationKind:kind,id:randomUUID(),requestId:input.requestId,instructions:input.text,approval:copy(approval),maxCalls:1,stopCondition:approval.stopCondition,approvedRows:[copy(old.row)],predecessor,workflow,status:'queued',events:[],operations:[],executors:[],taskDirectory:null,protocol:'docs/component-generation.md',skill:'black-white-pair-ui-assets',tool:'image_gen.imagegen',toolSchema:['prompt','referenced_image_paths','num_last_images_to_include','transparent_background']};
  task.preparation={state:'preparing',input:copy(input)};
  task.taskDirectory=rootOf(task);state(id).tasks.push(task);await service.save(id);return {context:copy(task)};
 }
 const requestInput=(id,approvalId)=>{const a=approvals(id).find(a=>a.id===approvalId),p=proposals(id).find(p=>p.id===a?.proposalId);if(!a||!p)fail('独立透明续作批准不存在');return {requestId:a.requestId,text:p.stopCondition,context:{projectId:id,pageId:a.pageId,approvalId:a.id,componentId:a.componentIds[0],maxCalls:1,predecessorTaskId:a.predecessorTaskId,continuationKind:kind}};};
 const resumePrepared=(record,input)=>{
  if(input.context?.continuationKind!==kind)return false;
  const task=state(input.context.projectId).tasks.find(t=>t.id===record.context?.id&&t.requestId===record.requestId);
  return task?.preparation?.state==='preparing'&&isDeepStrictEqual(task.preparation.input,input)&&!task.request&&!task.requestStatus&&record.status==='submitting'&&!record.execution?.reservedAt&&!record.execution?.startedAt&&!record.pendingReturn&&!record.responseWait;
 };
 return {propose,approve,validate,prepare,resumePrepared,requestInput,list:id=>({proposals:copy(proposals(id)),approvals:copy(approvals(id)),dispatchGranted:false})};
}
