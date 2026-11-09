import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {assertTaskExecution,assertApprovalExecution} from './portable-project.js';
import {assertDirectionDispatch} from './direction-replacement.js';
import {belongsToCurrentVersion,pageDraft} from './page-state.js';

const copy=v=>structuredClone(v),sha=v=>createHash('sha256').update(v).digest('hex');
const fail=message=>{throw new ProjectError(message,409);};
export const successorWorkflowVersion='black-white-pair-ui-assets-2026-11-07-successor';
const limits={direct:0,solid:1,alpha:2};

// 后继保存独立的批准和执行谱系；前驱的账本、回执与执行身份始终只读。
export function createFallbackSuccessor(service,{state,rootOf,runtime,adapter,exclusive,consecutiveTimeouts}){
 const proposals=id=>state(id).successorProposals??=[];
 const approvals=id=>state(id).successorApprovals??=[];
 const taskOf=(id,taskId)=>{const task=state(id).tasks.find(t=>t.id===taskId);if(!task)fail('前驱组件任务不存在');return task;};
 const sameScope=(a,b)=>a.pageId===b.pageId&&a.interfaceVersionId===b.interfaceVersionId&&a.listDigest===b.listDigest&&a.componentId===b.componentId&&a.source.sha256===b.source.sha256;
 async function materialFiles(task){
  const files={};
  async function visit(path){for(const entry of await readdir(path,{withFileTypes:true})){if(entry.isSymbolicLink())fail('前驱材料包含链接，先核对原文件');const file=join(path,entry.name);if(entry.isDirectory())await visit(file);else if(entry.isFile())files[file]=sha(await readFile(file));}}
  for(const name of ['workflow','returns','evidence']){try{await visit(join(rootOf(task),name));}catch(e){if(e.code!=='ENOENT')throw e;}}
  for(const ref of task.references)files[ref.path]=sha(await readFile(ref.path));files[task.listing]=sha(await readFile(task.listing));
  return files;
 }
 function checkFacts(id,task,{approvalId}={}){
  const p=service.current(id);assertTaskExecution(service,id,task.id);assertDirectionDispatch(p,task);
  const originalApproval=[...(p.referencePlanning?.approvals??[]),...(state(id).revisionApprovals??[])].find(a=>a.id===task.approval?.id);
  if(!isDeepStrictEqual(originalApproval,task.approval))fail('前驱原批准已变化，先核对原范围与额度');
  if(task.predecessor||task.row.outputType!=='透明PNG'||task.attempt?.phase!=='direct'||!task.initialized||!task.identity||!task.contractSha256)fail('后继仅适用于原冻结透明组件的已审direct失败');
  if(task.inFlight||task.requestStatus==='unknown'||task.request?.status==='unknown'||task.request?.pendingReturn||task.request?.persistenceError||task.paused||task.returnBlock&&!task.returnBlock.resolvedAt||task.lateReturns?.some(r=>r.status==='pending_reconcile'))fail('前驱有未知、在途、暂停或保存待核对项，保留同一原事务');
  if(task.status!=='budget_exhausted'||task.requestStatus!=='failed')fail('前驱尚未按原批准额度结束，先完成原审核与停止核对');
  if(task.operations?.some(o=>!task.events.some(e=>e.operationId===o.operationId)))fail('前驱有未核对的原操作，禁止创建后继');
  if(task.binding||task.candidateId||task.deliveredVersionId||task.supplementalDeliveries?.length||state(id).tasks.some(t=>t.id!==task.id&&sameScope(t,task)&&(t.binding||t.candidateId||t.deliveredVersionId||t.supplementalDeliveries?.length)))fail('同一缺件已有合格补充，先引用原合格版本');
  for(const a of [...approvals(id),...(state(id).intermediateApprovals??[]),...(state(id).singleApprovals??[]),...(state(id).solidSingleApprovals??[])]){
   if(a.id===approvalId)continue;
   const parent=state(id).tasks.find(t=>t.id===a.predecessorTaskId);
   if(parent&&sameScope(parent,task))fail('同根缺件已有独立批准或执行期，请核对原事务及累计范围');
  }
  const image=p.componentImageCoordination?.images.find(i=>i.id===task.imageCoordinationId);
  if(!image?.receipt?.workflowEnded||image.owner?.state!=='released'||!image.receipt.missing.includes(task.componentId))fail('前驱图片级执行期尚未收尾或缺件归属待核对');
  const execution=task.request?.execution,member=image.members.find(m=>m.taskId===task.id&&m.requestId===task.requestId&&m.componentId===task.componentId);
  if(!member||task.request?.context?.id!==task.id||!execution?.startedAt||execution.executorId!==image.owner.executorId||execution.runId!==image.owner.runId||execution.imageCoordinationId!==image.id||execution.coordinatorThreadId!==image.owner.coordinatorThreadId)fail('前驱原请求与图片级owner、run归属不符');
  const batch=p.sceneAssembly?.batches.find(b=>b.id===task.assemblyScope?.batchId);
  if(batch?.enabled===false)fail('原批次已暂停，停止新增后继调用');
  if(!belongsToCurrentVersion(p,task.pageId,task)||pageDraft(p,task.pageId)?.digest!==task.listDigest)fail('原界面版本或权威清单已变化，请核对原范围');
  if(consecutiveTimeouts()>=2)fail('连续基础设施超时已熔断，先核对原调用');
  return image;
 }
 async function inspect(id,task,{approvalId,expected}={}){
  const image=checkFacts(id,task,{approvalId});await runtime.requireWorkflowVersion(successorWorkflowVersion);await runtime.requireReady(task.workflow,{requireBinding:true});
  for(const ref of task.references)if(sha(await readFile(ref.path))!==ref.sha256)fail('前驱源图或参考摘要已变化');
  if(sha(await readFile(task.listing))!==task.listingSha256)fail('前驱权威清单摘要已变化');
  const authority=await adapter({operation:'predecessor-inspect',operation_id:'predecessor-'+randomUUID(),arguments:{component_id:'C01',...(expected?{expected:expected.authority.predecessor}:{})},output:join(rootOf(task),'workflow'),evidence:join(service.directory(id),'generation','successor-checks'),task:task.id,owner:`layerscene-${task.id}`,workflow:task.workflow});
  if(!authority.eligible||authority.dispatchGranted||authority.status?.circuit_open||authority.status?.paused)fail('原冻结工作流未确认前驱满足后继资格');
  const rejected=task.events.findLast(e=>e.input?.operation==='reject-reviewed'&&e.input.arguments?.attempt_id===task.attempt.attempt_id&&!e.application?.authority?.error);
  const accepted=task.events.find(e=>e.input?.operation==='accept-return'&&e.input.arguments?.attempt_id===task.attempt.attempt_id&&e.rawResultSha256&&!e.lateReturn);
  if(!rejected||!accepted||rejected.input.arguments.phase!=='direct'||rejected.input.arguments.candidate_sha256!==accepted.input.arguments.expected_image_sha256||authority.predecessor.attempt_id!==task.attempt.attempt_id||authority.predecessor.candidate_sha256!==accepted.input.arguments.expected_image_sha256||authority.predecessor.contract_sha256!==task.contractSha256||authority.predecessor.identity_sha256!==task.identitySha256||!isDeepStrictEqual(authority.identity,task.identity))fail('前驱真实审核、原返回或冻结身份与原账本不符');
  if(sha(await readFile(accepted.input.arguments.result_json_path))!==accepted.rawResultSha256||authority.predecessor.call_limit!==task.maxCalls||authority.confirmation_id!==task.approval.id)fail('前驱完整原返回或原批准额度与冻结证据不符');
  const snapshot={task:copy(task),image:copy(image),authority:copy(authority),files:await materialFiles(task)};
  if(expected&&!isDeepStrictEqual(snapshot,expected))fail('前驱材料或停止状态已变化，请重新审阅独立后继范围');
  checkFacts(id,task,{approvalId});return snapshot;
 }
 const propose=(id,input)=>exclusive('all-generation',async()=>{
  const task=taskOf(id,input.predecessorTaskId),snapshot=await inspect(id,task);
  const proposal={id:randomUUID(),predecessorTaskId:task.id,projectId:id,pageId:task.pageId,componentId:task.componentId,row:copy(task.row),listDigest:task.listDigest,sourceSha256:task.source.sha256,identitySha256:task.identitySha256,qualityProfile:'standalone-components-v1',maxCalls:3,phaseCallLimits:copy(limits),originalBudget:{used:snapshot.authority.predecessor.reserved_calls,maxCalls:task.maxCalls},lineageCallLimit:task.maxCalls+3,stopCondition:'solid质量失败即停；合格透明提前交付；仅合格中间图进入alpha；alpha合格即停且每次全新隔离；未知、保存失败、暂停、方向替换及熔断停止新增调用',snapshot,createdAt:new Date().toISOString()};
  proposal.digest=sha(JSON.stringify(proposal));proposals(id).push(proposal);
  try{await service.save(id);}catch(error){state(id).successorProposals=proposals(id).filter(p=>p!==proposal);throw error;}return copy(proposal);
 });
 const approve=(id,input)=>exclusive('all-generation',async()=>{
  const proposal=proposals(id).find(p=>p.id===input.proposalId);
  if(!proposal||proposal.digest!==input.digest)fail('后继方案已变化，请重新审阅');
  if(input.actor!=='user'||typeof input.evidence!=='string'||!input.evidence.trim()||input.evidence.length>12000)fail('需要实际用户对独立新增范围和3次额度的明确批准依据');
  const prior=approvals(id).find(a=>a.proposalId===proposal.id);if(prior){if(prior.evidence!==input.evidence)fail('同一批准已有不同确认依据');return copy(prior);}
  await inspect(id,taskOf(id,proposal.predecessorTaskId),{expected:proposal.snapshot});
  const a={id:randomUUID(),schema:'component-fallback-successor-approval-v1',proposalId:proposal.id,proposalDigest:proposal.digest,digest:proposal.listDigest,version:proposal.snapshot.task.listVersion,pageId:proposal.pageId,componentIds:[proposal.componentId],actor:'user',purpose:'production',productionAuthorized:true,route:'transparent-first-v3',maxCalls:3,memberBudgets:[{componentId:proposal.componentId,maxCalls:3,phaseCallLimits:copy(limits)}],predecessorTaskId:proposal.predecessorTaskId,requestId:randomUUID(),stopCondition:proposal.stopCondition,references:copy(proposal.snapshot.task.references),evidence:input.evidence,createdAt:new Date().toISOString()};
  approvals(id).push(a);try{await service.save(id);}catch(error){state(id).successorApprovals=approvals(id).filter(value=>value!==a);throw error;}return copy(a);
 });
 async function validate(id,approvalId){
  const approval=approvals(id).find(a=>a.id===approvalId),proposal=proposals(id).find(p=>p.id===approval?.proposalId);
  if(!approval||!proposal)fail('独立后继批准不存在');
  assertApprovalExecution(service,id,approval.id);
  if(approval.schema!=='component-fallback-successor-approval-v1'||approval.proposalDigest!==proposal.digest||approval.predecessorTaskId!==proposal.predecessorTaskId||approval.maxCalls!==3||approval.actor!=='user'||approval.purpose!=='production'||approval.productionAuthorized!==true||approval.route!=='transparent-first-v3'||approval.stopCondition!==proposal.stopCondition||!isDeepStrictEqual(approval.componentIds,[proposal.componentId])||!isDeepStrictEqual(approval.memberBudgets,[{componentId:proposal.componentId,maxCalls:3,phaseCallLimits:limits}])||!isDeepStrictEqual(approval.references,proposal.snapshot.task.references))fail('独立后继批准或新增预算已变化，保留原记录并重新核对');
  const snapshot=await inspect(id,taskOf(id,approval.predecessorTaskId),{approvalId,expected:proposal.snapshot});return {approval,proposal,snapshot};
 }
 async function prepare(input){
  const id=input.context.projectId,{approval,proposal,snapshot}=await validate(id,input.context.approvalId),old=snapshot.task,c=input.context;
  if(input.requestId!==approval.requestId||c.predecessorTaskId!==old.id||c.pageId!==old.pageId||c.componentId!==old.componentId||c.maxCalls!==3||input.text!==proposal.stopCondition)fail('后继请求须消费同一独立批准和冻结范围');
  const existing=state(id).tasks.find(t=>t.approval.id===approval.id);
  if(existing){
   const image=service.current(id).componentImageCoordination?.images.find(i=>i.id===existing.imageCoordinationId);
   if(existing.preparation?.state!=='preparing'||!isDeepStrictEqual(existing.preparation.input,input)||existing.requestId!==approval.requestId||existing.predecessor?.taskId!==old.id||!isDeepStrictEqual(existing.approval,approval)||existing.request||existing.requestStatus||existing.initialized||existing.attempt||existing.inFlight||existing.events.length||existing.operations.length||existing.executors.length||image?.owner||image?.receipt)fail('该独立批准已经消费，请恢复同一后继请求并核对原执行');
   return {context:copy(existing)};
  }
  const workflow=await runtime.requireWorkflowVersion(successorWorkflowVersion);
  const predecessor={taskId:old.id,requestId:old.requestId,imageCoordinationId:old.imageCoordinationId,owner:copy(snapshot.image.owner),approvalId:old.approval.id,authority:copy(snapshot.authority.predecessor),originalBudget:copy(proposal.originalBudget),lineageCallLimit:proposal.lineageCallLimit};
  const basis=Object.fromEntries(['kind','projectId','pageId','interfaceId','interfaceVersionId','analysisRequestId','componentId','row','ordinaryTexts','source','references','listing','listingSha256','listVersion','listDigest','series','instance','targetEpoch','targetVersion','detailTarget'].filter(key=>Object.hasOwn(old,key)).map(key=>[key,copy(old[key])]));
  const task={...basis,id:randomUUID(),requestId:input.requestId,instructions:input.text,approval:copy(approval),maxCalls:3,stopCondition:approval.stopCondition,approvedRows:[copy(old.row)],predecessor,workflow,status:'queued',events:[],operations:[],executors:[],taskDirectory:null,protocol:'docs/component-generation.md',skill:'black-white-pair-ui-assets',tool:'image_gen.imagegen',toolSchema:['prompt','referenced_image_paths','num_last_images_to_include','transparent_background']};
  task.preparation={state:'preparing',input:copy(input)};
  task.taskDirectory=rootOf(task);state(id).tasks.push(task);await service.save(id);return {context:copy(task)};
 }
 const requestInput=(id,approvalId)=>{const a=approvals(id).find(a=>a.id===approvalId),p=proposals(id).find(p=>p.id===a?.proposalId);if(!a||!p)fail('独立后继批准不存在');return {requestId:a.requestId,text:p.stopCondition,context:{projectId:id,pageId:a.pageId,approvalId:a.id,componentId:a.componentIds[0],maxCalls:3,predecessorTaskId:a.predecessorTaskId}};};
 const resumePrepared=(record,input)=>{
  if(!input.context?.predecessorTaskId)return false;
  const task=state(input.context.projectId).tasks.find(t=>t.id===record.context?.id&&t.requestId===record.requestId);
  return task?.preparation?.state==='preparing'&&isDeepStrictEqual(task.preparation.input,input)&&!task.request&&!task.requestStatus&&record.status==='submitting'&&!record.execution?.reservedAt&&!record.execution?.startedAt&&!record.pendingReturn&&!record.responseWait;
 };
 return {propose,approve,validate,prepare,resumePrepared,requestInput,list:id=>({proposals:copy(proposals(id)),approvals:copy(approvals(id)),dispatchGranted:false})};
}
