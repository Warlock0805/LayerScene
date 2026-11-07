import {isDeepStrictEqual} from 'node:util';
import {digest} from './reference-planning.js';
import {basisVersionId} from './page-state.js';

const copy=value=>structuredClone(value);
function conversation(project){
 const binding=project.conversationBindings?.editing?.current;
 return binding?{role:'editing',bindingId:binding.id,threadId:binding.threadId,host:binding.host,codexProjectId:binding.projectId}:null;
}

// 业务确认随原装配批次保存，图片调用及实际审批仍使用各自原权威。
export function freezeBatchAuthorization(service,project,page,draft,scope,input){
 const members=scope.members.map(member=>{
  const approval=project.referencePlanning.approvals.find(a=>a.id===member.approvalId);
  return {componentId:member.componentId,row:copy(draft.rows.find(r=>r.id===member.componentId)),kind:member.kind??'production',maxCalls:member.maxCalls??0,...(approval?{approvalId:approval.id,stopCondition:approval.stopCondition}:{}),...(member.kind==='qualified-version'?{sourceComponentId:member.sourceComponentId,versionId:member.versionId}:{})};
 });
 return {projectId:project.id,pageId:page.id,interfaceId:project.conversationBindings?.interfaces.find(i=>i.pageIds.includes(page.id))?.id??null,interfaceVersionId:basisVersionId(project,draft.basis),pageDigest:digest(page),listDigest:draft.digest,conversation:conversation(project),members,texts:copy(draft.ordinaryTexts),route:input.route??'transparent-first-v3',maxCalls:members.reduce((n,m)=>n+m.maxCalls,0),additionalMaxCalls:input.maxCalls??0,stopCondition:input.stopCondition??'沿用逐件原批准停止条件；合格成果装配并保存，未知先核对',operations:['qualified-assets','component-versions','image-placement','editable-text','assembly','save'],platformApproval:'independent'};
}

export function assertBatchAuthorization(service,project,batch){
 const frozen=batch?.confirmation?.authorization;if(!frozen)return;
 if(frozen.projectId!==project.id||frozen.pageId!==batch.pageId||frozen.listDigest!==batch.listDigest||!isDeepStrictEqual(frozen.conversation,conversation(project)))throw service.editError('批次工程或组件制作职责归属已变化，请审阅新增影响；原批准、调用与返回保留',409);
}

// 原请求的认证交付沿冻结范围入库；当前聊天的切换只限制后续执行和自动应用。
export function assertBatchResultAuthorization(service,project,batch,authorization){
 const frozen=batch?.confirmation?.authorization;if(!frozen)return true;
 if(frozen.projectId!==project.id||frozen.pageId!==batch.pageId||frozen.listDigest!==batch.listDigest||!isDeepStrictEqual(frozen,authorization))throw service.editError('原交付与冻结批次范围不符，请核对原请求及批准',409);
 return isDeepStrictEqual(frozen.conversation,conversation(project));
}
