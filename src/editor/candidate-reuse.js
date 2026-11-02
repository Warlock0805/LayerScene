import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from './project-service.js';
import { assertTaskExecution } from './portable-project.js';

const copy=value=>structuredClone(value),hash=value=>createHash('sha256').update(value).digest('hex');
const reject=message=>{throw new ProjectError(message,409);};
const text=value=>typeof value==='string'&&value.trim()&&value.length<=12000;
const checks=['subject_style','internal_geometry','colors_material','details_orientation','completeness_exclusions'];

// 这里只登记已有候选的授权和来源；视觉结论及交付合格性由原skill校验。
export function createCandidateReuse(service,{state,taskOf,rootOf,invoke,exclusive,complete}){
 const save=async id=>{service.current(id).revision++;await service.save(id);};
 const revisionOf=(id,rid)=>{for(const task of state(id).tasks){const revision=task?.reuseRevisions?.find(r=>r.id===rid);if(revision){assertTaskExecution(service,id,task.id);return {task,revision};}}reject('复核修订不存在');};
 const binding=async path=>({path,sha256:hash(await readFile(path))});
 async function install(path,bytes){try{await writeFile(path,bytes,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;if(!Buffer.from(await readFile(path)).equals(Buffer.from(bytes)))reject('已冻结复核材料发生变化，禁止覆盖');}return binding(path);}
 async function candidate(task,input){
  if(!task.initialized||task.inFlight||['unknown','queued','running'].includes(task.requestStatus)||!task.attempt||input.taskId!==task.id||input.attemptId!==task.attempt.attempt_id)reject('只允许已结束且归属明确的本任务候选复核，未知或在途调用须先核对');
  if(task.row.outputType!=='单图'&&task.row.outputType!=='透明PNG')reject('普通文字不属于图片复核范围');
  const accepted=task.events.findLast(e=>!e.lateReturn&&e.input.operation==='accept-return'&&e.input.arguments.attempt_id===input.attemptId&&!e.application.authority.error);
  if(!accepted||accepted.input.arguments.expected_image_sha256!==input.candidateSha256)reject('候选摘要或原接收归属不符');
  const raw=await binding(task.attempt.rawResultPath);
  if(raw.sha256!==accepted.rawResultSha256||resolve(task.attempt.rawResultPath)!==resolve(accepted.input.arguments.result_json_path))reject('原返回摘要或路径发生变化');
  const original=await invoke(task,'reuse-candidate',randomUUID(),{phase:task.attempt.phase,sha256:input.candidateSha256});
  const recorded=accepted.application.authority.result;
  if(resolve(original.path)!==resolve(recorded.candidate_path)||original.sha256!==input.candidateSha256)reject('候选路径或归属与原接收记录不同');
  const source=await binding(original.path);if(source.sha256!==input.candidateSha256)reject('原候选摘要发生变化');
  return {source,raw};
 }
 async function proposeReuse(id,input){return exclusive('all-generation',async()=>{
  if(Object.keys(input).some(key=>!['requestId','taskId','attemptId','candidateSha256','specification'].includes(key)))reject('不接受调用者指定候选路径或其他字段，来源由原接收记录绑定');
  let task=taskOf(id,input.requestId);assertTaskExecution(service,id,task.id);const origin=await candidate(task,input);
  const specification=input.specification;
  if(!specification||!['directObservation','approximation','completion','acceptance'].every(key=>text(specification[key]))||Object.keys(specification).length!==4)reject('请明确直接观察、近似、补全约定和单件验收依据');
  const data={requestId:input.requestId,taskId:input.taskId,attemptId:input.attemptId,candidateSha256:input.candidateSha256,specification:copy(specification)};
  task=taskOf(id,input.requestId);const prior=task.reuseRevisions?.find(r=>isDeepStrictEqual(r.input,data));if(prior)return copy(prior);
  if(task.binding||task.candidateId)reject('本任务已有入库交付，请使用现有版本入口');
  const revision={id:randomUUID(),input:data,...origin,newCalls:0,method:'raw_reuse',outputType:task.row.outputType,ordinaryTexts:copy(task.ordinaryTexts),createdAt:new Date().toISOString(),status:'awaiting_authorization'};
  revision.artifactPath=join(rootOf(task),'supplemental',revision.id,task.row.englishName+'.png');
  revision.digest=hash(JSON.stringify(revision));(task.reuseRevisions??=[]).push(revision);await save(id);return copy(revision);
 });}
 async function approveReuse(id,input){return exclusive('all-generation',async()=>{
  let {task,revision}=revisionOf(id,input.revisionId);
  if(revision.digest!==input.digest)reject('本件修订已变化，请重新审阅');
  if(input.actor!=='user'||!text(input.evidence))reject('需要实际用户对本件新范围及零调用复用的明确授权依据');
  if(revision.authorization){if(revision.authorization.evidence!==input.evidence.trim())reject('已冻结授权依据，不能覆盖');return copy(revision);}
  await candidate(task,revision.input);({task,revision}=revisionOf(id,input.revisionId));
  revision.authorization={actor:'user',evidence:input.evidence.trim(),revisionId:revision.id,digest:revision.digest,taskId:task.id,attemptId:revision.input.attemptId,candidateSha256:revision.input.candidateSha256,newCalls:0,method:'raw_reuse',artifactPath:revision.artifactPath,at:new Date().toISOString()};
  revision.status='awaiting_review';await save(id);return copy(revision);
 });}
 async function reviewReuse(id,input){return exclusive('all-generation',async()=>{
  let {task,revision}=revisionOf(id,input.revisionId);
  if(input.taskId!==task.id||input.attemptId!==revision.input.attemptId||input.candidateSha256!==revision.input.candidateSha256)reject('复核任务、attempt或候选摘要不符');
  if(!revision.authorization)reject('尚无实际用户的新范围授权');
  const review=input.review,keys=[...checks,...(task.row.outputType==='透明PNG'?['light_background','dark_background','holes_edges']:[])];
  if(review?.observed!==true||!text(review.reviewer)||!review.checks||Object.keys(review.checks).length!==keys.length||!keys.every(key=>text(review.checks[key]?.observed)&&review.checks[key]?.status==='pass'))reject('需要实际单件观察且所有内容及适用透明检查通过，未审不能入库');
  if(revision.review&&!isDeepStrictEqual(revision.review,review))reject('本件已冻结实际复核，不得覆盖');
  await candidate(task,revision.input);({task,revision}=revisionOf(id,input.revisionId));
  if(!revision.review){revision.review=copy(review);revision.reviewedAt=new Date().toISOString();await save(id);}
  const dir=join(rootOf(task),'supplemental',revision.id);await mkdir(dir,{recursive:true});
  const authorization=await install(join(dir,'authorization.json'),JSON.stringify(revision.authorization));
  const specification=await install(join(dir,'specification.json'),JSON.stringify({revisionId:revision.id,...revision.input,method:'raw_reuse',outputType:revision.outputType,ordinaryTexts:revision.ordinaryTexts,artifactPath:revision.artifactPath}));
  const evidence=await install(join(dir,'review.json'),JSON.stringify({revisionId:revision.id,...revision.input,review:revision.review,reviewedAt:revision.reviewedAt}));
  const bytes=await readFile(revision.source.path);if(hash(bytes)!==revision.input.candidateSha256)reject('原候选摘要发生变化');
  const artifact=await install(revision.artifactPath,bytes);
  const event={policy:'standalone-components-v1',component_id:'C01',artifact_sha256:artifact.sha256,source_sha256:task.source.sha256,identity_sha256:task.identitySha256??null,reviewer:review.reviewer,verdict:'pass',checks:copy(review.checks),evidence:[evidence],delivery:{method:'raw_reuse',artifact,authorization,specification,sources:[revision.source,revision.raw,{path:task.source.path,sha256:task.source.sha256}]}};
  const authority=await invoke(task,'raw-reuse',randomUUID(),{event});
  if(!authority.qualification?.all_qualified)reject('原skill补充交付尚未合格');
  ({task,revision}=revisionOf(id,input.revisionId));revision.authority=authority;revision.status='qualified';
  (task.supplementalDeliveries??=[]);if(!task.supplementalDeliveries.some(d=>d.revisionId===revision.id))task.supplementalDeliveries.push({revisionId:revision.id,taskId:task.id,attemptId:revision.input.attemptId,candidateSha256:revision.input.candidateSha256,newCalls:0,method:'raw_reuse',artifact,authorization,specification,evidence});
  await save(id);
  const result=await complete({requestId:task.requestId,context:{projectId:id}},{result:{taskId:task.id},supplementalRevisionId:revision.id,source:{host:'layerscene-local',interface:'authenticated-zero-call-review',responseId:revision.id}});
  ({task,revision}=revisionOf(id,input.revisionId));revision.status=result.status;revision.binding=copy(result.binding??null);revision.candidateId=result.candidateId??null;await save(id);
  return {...result,project:copy(service.current(id)),revision:copy(revision),newCalls:0};
 });}
 return {proposeReuse,approveReuse,reviewReuse};
}
