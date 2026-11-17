import {assertDirectionDispatch,directionReplacementFor} from './direction-replacement.js';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {assertTaskExecution} from './portable-project.js';
import {componentBatchReason,componentBatchBinding,validateComponentBatchDependencies} from './component-batch-scheduling.js';
import {hostImageCapacity} from './host-image-capacity.js';
import {directHandoffKind} from '../bridge/direct-handoff.js';

const copy=value=>structuredClone(value),sha=value=>createHash('sha256').update(value).digest('hex');
const fail=message=>{throw new ProjectError(message,409);};
const timestamp=()=>new Date().toISOString();
function singleHandoffProof(record){
 const wait=record.responseWait;
 if(directHandoffKind(record)!=='component'||!wait?.directHandoff||!wait.handoffReceived)return null;
 return {requestId:record.requestId,taskId:record.context.id,expiresAt:wait.expiresAt,...copy(wait.handoffReceived)};
}
const canonical=value=>JSON.stringify(value&&typeof value==='object'?(Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))]))):value);

// 图片任务保存职责、原逐件映射和交接；图片调用次数只存在原 skill 事务中。
export function createComponentImageCoordination(service){
 const state=id=>service.current(id).componentImageCoordination??={images:[]};
 const imageOf=(id,imageId)=>{const image=state(id).images.find(i=>i.id===imageId);if(!image)fail('图片级协调任务不存在');return image;};
 const taskOf=(image,member)=>{
  const p=service.current(image.projectId),task=p.componentGeneration?.tasks.find(t=>t.requestId===member.requestId);if(task)return task;
  const scope={projectId:image.projectId,pageId:image.pageId,requestId:member.requestId,componentId:member.componentId,approval:{id:member.approvalId??image.confirmation.approval.id}};
  return directionReplacementFor(p,scope)?{...scope,status:'direction_replaced',inFlight:false,events:[],maxCalls:member.maxCalls}:undefined;
 };
 const pendingReview=task=>task.candidate&&!task.events.some(e=>['commit-reviewed','reject-reviewed'].includes(e.input?.operation)&&e.input.arguments?.attempt_id===task.attempt?.attempt_id&&!e.application?.authority?.error);
 const finished=task=>task&&!task.inFlight&&task.requestStatus!=='unknown'&&(!task.returnBlock||task.returnBlock.resolvedAt)&&!pendingReview(task)&&(directionReplacementFor(service.current(task.projectId),task)&&!['saved_pending_review','delivered'].includes(task.status)||task.binding||task.candidateId||task.deliveredVersionId||['budget_exhausted','ended_with_missing','blocked_undispatched'].includes(task.status)||task.requestStatus==='failed'&&!task.candidate);
 function memberStatus(image,member){const task=taskOf(image,member);return task?.requestStatus==='unknown'?'unknown':task?.returnBlock&&!task.returnBlock.resolvedAt?task.returnBlock.code:task?.inFlight?'in_flight':task?.status??'waiting';}
 function snapshot(id,imageId){
  const image=imageOf(id,imageId),members=image.members.map(m=>{const task=taskOf(image,m);return {...copy(m),status:memberStatus(image,m),...(task?{taskId:task.id,requestStatus:task.requestStatus,attemptId:task.attempt?.attempt_id??null,qualified:!!(task.binding||task.candidateId||task.deliveredVersionId),...(task.returnBlock?{returnBlock:copy(task.returnBlock)}:{}),...(task.binding?{binding:copy(task.binding)}:{})}:{})};});
  return {...copy(image),members,dispatchGranted:false};
 }
 async function publish(image){
  const directory=join(service.directory(image.projectId),'generation','images',image.id);await mkdir(directory,{recursive:true});
  const {taskPackage,...value}=copy(image);
  const bytes=JSON.stringify({...value,protocol:'docs/component-image-coordination.md'},null,2)+'\n',digest=sha(bytes),path=join(directory,`task-${digest}.json`);
  try{await writeFile(path,bytes,{flag:'wx'});}catch(error){if(error.code!=='EEXIST'||!Buffer.from(bytes).equals(await readFile(path)))throw error;}
  image.taskPackage={path,sha256:digest};await service.save(image.projectId);
 }
 async function prepare(context){
  const p=service.current(context.projectId),batch=context.predecessor?null:p.sceneAssembly?.batches.find(b=>b.id===context.assemblyScope?.batchId);
  const key=sha(JSON.stringify([p.id,context.pageId,context.interfaceVersionId,context.source.sha256,context.listDigest,batch?.id??context.approval.id,context.instance?.id??null]));
  let image=state(p.id).images.find(i=>i.key===key);
  if(!image){
   const rows=context.approvedRows,members=batch?batch.members.filter(m=>m.kind!=='qualified-version').map(m=>({...copy(m),internalComponentId:'C01',row:copy(rows.find(r=>r.id===m.componentId)??p.referencePlanning.versions.find(d=>d.digest===m.listDigest)?.rows.find(r=>r.id===m.componentId))})):rows.map(row=>({componentId:row.id,internalComponentId:'C01',row:copy(row),approvalId:context.approval.id,maxCalls:context.approval.memberBudgets?.find(m=>m.componentId===row.id)?.maxCalls??(rows.length===1?context.maxCalls:null),requestId:null,taskId:null}));
   image={id:randomUUID(),key,projectId:p.id,pageId:context.pageId,interfaceVersionId:context.interfaceVersionId,source:copy(context.source),listing:context.listing,listingSha256:context.listingSha256,listRevision:context.listVersion,listDigest:context.listDigest,workflow:copy(context.workflow),...(context.predecessor?{predecessor:copy(context.predecessor)}:{}),confirmation:{approval:copy(context.approval),...(batch?{batchId:batch.id,authorization:copy(batch.confirmation.authorization)}:{})},members,createdAt:new Date().toISOString()};
   state(p.id).images.push(image);
  }
  if(image.source.sha256!==context.source.sha256||image.listingSha256!==context.listingSha256||!isDeepStrictEqual(image.workflow,context.workflow))fail('图片级任务的源图、权威清单或冻结规则已变化');
  const member=image.members.find(m=>m.componentId===context.componentId);
  if(!member||member.requestId&&member.requestId!==context.requestId||member.maxCalls!==null&&member.maxCalls!==context.maxCalls)fail('逐件请求与原图片级清单或预算映射不符');
  Object.assign(member,{requestId:context.requestId,taskId:context.id,maxCalls:context.maxCalls});
  context.imageCoordinationId=image.id;
  const task=p.componentGeneration.tasks.find(t=>t.id===context.id);task.imageCoordinationId=image.id;
  if(context.predecessor)await service.save(p.id);
  await publish(image);
  const binding=componentBatchBinding(service,context);if(binding)await confirmation(p.id,{imageCoordinationId:image.id,confirmation:{path:binding.path,sha256:binding.sha256,listingPath:binding.listingPath,revision:binding.revision}});
  return snapshot(p.id,image.id);
 }
 function ordered(image,task){
  const position=image.members.findIndex(m=>m.requestId===task.requestId);
  if(position<0)fail('原请求不属于当前图片级任务');
  for(const previous of image.members.slice(0,position))if(!finished(taskOf(image,previous)))fail('同图须按权威清单顺序处理，先保存并审核原成员或登记真实终态');
 }
 async function claim(record,result,claimTime=timestamp){
  const image=imageOf(record.context.projectId,record.context.imageCoordinationId);assertTaskExecution(service,image.projectId,record.context.id);ordered(image,record.context);assertDirectionDispatch(service.current(image.projectId),record.context);
  const full=componentBatchBinding(service,record.context);if(full)await confirmation(image.projectId,{imageCoordinationId:image.id,confirmation:{path:full.path,sha256:full.sha256,listingPath:full.listingPath,revision:full.revision}});
  await validate(record);
  const reason=componentBatchReason(service,record.context);if(reason)fail(reason);
  await validateComponentBatchDependencies(service,record.context);
  if(image.members.some(m=>!Number.isInteger(m.maxCalls)||m.maxCalls<1))fail('本图逐件原分配尚未完整，先核对原批准与全部成员，不领取不完整图片任务');
  const handoff=singleHandoffProof(record);
  if(image.owner){
   if(image.owner.executorId!==result.executorId)fail('同一源图已由原图片级协调者持锁，不能更换逐件执行者');
   if(result.delegation&&!isDeepStrictEqual(image.owner.delegation,result.delegation))fail('图片级协调者须沿用原实际委派回执');
   if(handoff&&!isDeepStrictEqual(image.owner.handoff,handoff))fail('原图级预约与本次冻结签收不匹配');
   return {image,first:false};
  }
  if(state(image.projectId).images.some(i=>i.id!==image.id&&i.owner?.executorId===result.executorId))fail('图片级协调者只能负责一张源图');
  image.owner={executorId:result.executorId,coordinatorThreadId:record.targetThreadId,runId:randomUUID(),delegation:copy(result.delegation),
   claimedAt:claimTime(),state:'held',...(handoff?{handoff}:{})};
  await publish(image);return {image,first:true};
 }
 function assertOwner(record,result,{orderedWrite=true}={}){
  const image=imageOf(record.context.projectId,record.context.imageCoordinationId);
  if(!image.owner||image.owner.executorId!==result?.executorId||image.owner.coordinatorThreadId!==result?.coordinatorThreadId||result.imageCoordinationId!==image.id)fail('图级账本只允许原图片级协调者持合法锁写入；父级请查询图片任务');
  if(orderedWrite)ordered(image,record.context);
  return image;
 }
 async function started(record,result,startTime=timestamp){
  assertDirectionDispatch(service.current(record.context.projectId),record.context);
  const image=assertOwner(record,result),reason=componentBatchReason(service,record.context);if(reason)fail(reason);
  await validateComponentBatchDependencies(service,record.context);
  if(!image.owner.startedAt){if(!(await hostImageCapacity(service,{excludeImageId:image.id,excludeTaskId:record.context.id})).available)fail('设计与组件制作共享的两个执行位置已占用，原图片协调者等待实际容量');image.owner.startedAt=startTime();image.owner.startEvidence=result.evidence;await publish(image);}
  return image.owner.startedAt;
 }
 function restoreHandoffExecution(record){
  const proof=singleHandoffProof(record),execution=record.execution??{},context=record.context;
  if(!proof||execution.startedAt||['completed','failed','closed'].includes(record.status))return null;
  const project=service.current(context.projectId),image=project.componentImageCoordination?.images.find(i=>i.id===context.imageCoordinationId);
  const owner=image?.owner,member=image?.members.length===1&&image.members[0];
  if(!owner?.handoff)return null;
  const received=Date.parse(proof.receivedAt),deadline=Date.parse(proof.expiresAt),claimed=Date.parse(owner.claimedAt),started=Date.parse(owner.startedAt);
  if(!isDeepStrictEqual(owner.handoff,proof)||!member||member.requestId!==record.requestId||member.taskId!==context.id||
    member.componentId!==context.componentId||image.projectId!==context.projectId||owner.coordinatorThreadId!==record.targetThreadId||
    !(received<=claimed&&claimed<deadline)||(owner.startedAt&&!(claimed<=started&&started<deadline))||
    (execution.reservedAt&&(execution.reservedAt!==owner.claimedAt||execution.runId!==owner.runId||execution.executorId!==owner.executorId)))
   fail('原单件图级执行证据与签收范围或时限不符，请核对原请求');
  if(execution.reservedAt&&!owner.startedAt)return null;
  const {queueReason,claimWait,...prior}=execution;
  const original={...record,revision:record.revision+1,updatedAt:timestamp(),execution:{...prior,state:owner.startedAt?'running':'reserved',
   requestId:record.requestId,taskId:context.id,executorId:owner.executorId,coordinatorThreadId:owner.coordinatorThreadId,
   imageCoordinationId:image.id,runId:owner.runId,forkTurns:'none',delegation:copy(owner.delegation),evidenceKind:'reported-tool-result',
   reservedAt:owner.claimedAt,...(owner.startedAt?{startedAt:owner.startedAt,startEvidence:owner.startEvidence}:{})}};
  if(!owner.startedAt)return original;
  return {...original,status:'unknown',lastConfirmedStatus:'running',reasonCode:'service-restarted',
   error:'原执行者实际开始记录已保留，重开后的执行结果待核对。',
   responseWait:{...record.responseWait,status:'acknowledged',acknowledgedAt:owner.startedAt,evidence:'authenticated-execution-start'}};
 }
 async function validate(record){
  const image=imageOf(record.context.projectId,record.context.imageCoordinationId);
  if(sha(await readFile(image.source.path))!==image.source.sha256||sha(await readFile(image.listing))!==image.listingSha256)fail('图片级源图或权威清单字节已变化，保留原执行和账本');
  const full=image.confirmation.fullBatch;if(!full)return;
  const bytes=await readFile(full.path);if(sha(bytes)!==full.sha256)fail('原完整批次确认文件已变化，停止受影响派发');
  const receipt=JSON.parse(bytes),entry=receipt.entries.find(e=>e.component_list_path===full.listingPath);
  if(!entry||sha(await readFile(full.listingPath))!==entry.component_list_sha256)fail('原批次本图权威清单已变化，停止受影响派发');
 }
 async function confirmation(id,input){
  const image=imageOf(id,input.imageCoordinationId);assertTaskExecution(service,id,image.members.find(m=>m.taskId)?.taskId);
  const binding=input.confirmation;if(!binding||!isAbsolute(binding.path??'')||!/^[a-f0-9]{64}$/.test(binding.sha256??'')||!isAbsolute(binding.listingPath??''))fail('请提供完整整批确认路径、摘要及本图权威清单路径');
  const bytes=await readFile(binding.path);if(sha(bytes)!==binding.sha256)fail('完整批次确认文件摘要不符');
  const receipt=JSON.parse(bytes),entry=receipt.entries?.find(e=>e.component_list_path===binding.listingPath);
  if(receipt.version!==2||receipt.actor!=='user'||receipt.output_policy!==image.confirmation.approval.route||!entry||entry.revision!==binding.revision||!Number.isInteger(receipt.batch_size)||receipt.batch_size!==receipt.entries.length||sha(canonical(receipt.entries))!==receipt.batch_scope_sha256)fail('完整批次确认与本图成员、修订或制作路线不符');
  const listing=await readFile(binding.listingPath);if(sha(listing)!==entry.component_list_sha256)fail('本图权威清单摘要不符');
  const lines=listing.toString('utf8').split(/\r?\n/).filter(line=>/^\|\s*C\d+\s*\|/.test(line));
  for(const member of image.members){const values=lines.find(line=>line.split('|')[1].trim()===member.componentId)?.split('|').slice(1,-1).map(v=>v.trim());if(!values||!isDeepStrictEqual(values,[member.row.id,member.row.name,member.row.description,member.row.outputType,member.row.englishName]))fail('完整批次确认的本图权威成员与工程原清单不同');}
  const {receipt_sha256,...unsigned}=receipt;if(sha(canonical(unsigned))!==receipt_sha256)fail('整批确认内部指纹不符');
  const frozen={...copy(binding),confirmationId:receipt.confirmation_id,batchScopeSha256:receipt.batch_scope_sha256,receiptSha256:receipt.receipt_sha256};
  if(image.confirmation.fullBatch&&!isDeepStrictEqual(image.confirmation.fullBatch,frozen))fail('本图已有不同完整批次确认，禁止覆盖');
  if(image.owner){if(isDeepStrictEqual(image.confirmation.fullBatch,frozen))return snapshot(id,image.id);fail('图片级执行已领取，不能替换冻结批次确认');}
  image.confirmation.fullBatch=frozen;await publish(image);return snapshot(id,image.id);
 }
 async function changed(record){
  if(!record.context.imageCoordinationId)return;
  const image=imageOf(record.context.projectId,record.context.imageCoordinationId);
  if(image.projectId!==record.context.projectId)return;
  if(!image.receipt&&image.members.every(m=>finished(taskOf(image,m)))){
   const p=service.current(image.projectId),members=[];
   for(const member of image.members){
    const task=taskOf(image,member),versionId=task.binding?.versionId??p.instanceEditing?.candidates?.find(c=>c.id===task.candidateId)?.versionId??task.deliveredVersionId,version=p.versions.find(v=>v.id===versionId),accepted=task.events.findLast(e=>e.rawResultSha256&&!e.lateReturn);
    if(version&&sha(await readFile(join(service.directory(p.id),version.originalFile)))!==version.sha256)fail('图级收尾发现原素材摘要不符，保留原审核并核对原文件');
    members.push({componentId:member.componentId,internalComponentId:'C01',requestId:task.requestId,taskId:task.id,attemptId:task.attempt?.attempt_id??null,status:task.status,qualified:!!version,...(version?{versionId,path:join(service.directory(p.id),version.originalFile),sha256:version.sha256,width:version.width,height:version.height}:{}),...(accepted?{rawResultPath:accepted.input.arguments.result_json_path,rawResultSha256:accepted.rawResultSha256,resultFingerprint:accepted.input.arguments.expected_result_fingerprint}:{}),reservedCalls:new Set(task.events.map(e=>e.application?.work?.attempt_id).filter(Boolean)).size});
   }
   const missing=members.filter(m=>!m.qualified).map(m=>m.componentId);
   image.receipt={schema:'component-image-receipt-v1',id:randomUUID(),imageCoordinationId:image.id,projectId:image.projectId,pageId:image.pageId,interfaceVersionId:image.interfaceVersionId,sourceSha256:image.source.sha256,listDigest:image.listDigest,confirmationId:image.confirmation.fullBatch?.confirmationId??image.confirmation.approval.id,members,qualifiedCount:members.length-missing.length,total:members.length,missing,workflowEnded:true,allQualified:missing.length===0,actualCalls:null,evidenceScope:'original_local_ledgers',createdAt:new Date().toISOString()};
   if(image.owner)image.owner={...image.owner,state:'released',releasedAt:new Date().toISOString()};
  }
  await publish(image);
 }
 return {prepare,claim,started,restoreHandoffExecution,assertOwner,validate,confirmation,changed,get:snapshot,list:id=>state(id).images.map(i=>snapshot(id,i.id))};
}
