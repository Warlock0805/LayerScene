import { join } from 'node:path';
import { scopedReferencePrompt } from './scoped-references.js';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const copy=value=>structuredClone(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// 页面范围只组织原局部修订；图片许可、审核和合格交付仍由原组件协调器决定。
export function createSceneVisuals(service,generation,{visual}={}){
 const locks=new Map();
 const exclusive=(id,fn)=>{const previous=locks.get(id)??Promise.resolve(),operation=previous.catch(()=>{}).then(fn);locks.set(id,operation);return operation.finally(()=>{if(locks.get(id)===operation)locks.delete(id);});};
 const fail=message=>{throw service.editError(message,409);};
 const state=id=>service.current(id).sceneVisuals??={proposals:[]};
 const get=(id,proposalId)=>{const p=state(id).proposals.find(v=>v.id===proposalId);if(!p)fail('整体外观范围不存在');return p;};
 const frozen=(id,pageId)=>{const p=service.current(id),page=service.pageFor(p,pageId);return {pageSnapshot:copy(page),pageTargets:Object.fromEntries(page.instances.map(n=>[n.id,service.targetVersion(id,n)]))};};
 function unchanged(id,proposal){if(!isDeepStrictEqual(frozen(id,proposal.pageId),{pageSnapshot:proposal.pageSnapshot,pageTargets:proposal.pageTargets}))fail('当前页面内容、布局或版本已变化，请重新审阅整体外观范围');}
 async function propose(id,input){return exclusive(id,async()=>{
  if(typeof input.operationId!=='string'||!/^[-\w]{1,100}$/.test(input.operationId))fail('整体外观需要稳定操作标识');
  const prior=state(id).proposals.find(v=>v.operationId===input.operationId);if(prior){if(!isDeepStrictEqual(prior.input,input))fail('操作标识已有其他整体外观范围');await service.save(id);return copy(prior);}
  if(!input.pageId)fail('请明确当前页面');
  if(!Array.isArray(input.members)||!input.members.length||new Set(input.members.map(m=>m.instanceId)).size!==input.members.length)fail('请选择本页面要更新的独立图片实例');
  const snapshot=frozen(id,input.pageId),page=snapshot.pageSnapshot;
  for(const m of input.members)if(!page.instances.some(n=>n.id===m.instanceId&&n.type==='image'))fail('整体外观范围只能包含当前页面图片实例');
  let creationSettings,supplementalReferences=[],requirements=input.requirements;
  if(input.creationSettings){
   const settings=input.creationSettings;if(!visual||settings.mode!=='scene-appearance'||settings.source?.kind!=='layered-page'||settings.range?.kind!=='single'||settings.range.pageIds?.length!==1||settings.range.pageIds[0]!==page.id||settings.input?.pageId!==page.id)fail('整体外观设置必须属于当前界面');
   if(settings.input.creationControls?.layout!=='preserve'||settings.input.detailTarget)fail('整体外观保留全部布局；局部目标请在组件制作中修订选中对象');
   if(settings.approval?.maxCalls!==input.members.reduce((sum,m)=>sum+m.maxCalls,0))fail('统一调用上限须等于实际所选图片的逐件新增额度总和');
   const checked=await visual.saveInput(id,{...settings.input,functions:page.instances.map(n=>n.type==='text'?n.content:n.name).join('\n'),visualRequirements:input.requirements},{validateOnly:true,layeredSource:true});
   unchanged(id,{pageId:page.id,...snapshot});creationSettings=copy(settings);supplementalReferences=[...(checked.referenceBindings??[]).map(b=>b.reference),...(checked.savedStyle?.references??[]).map(r=>({...r,path:join(service.directory(id),r.file),role:'style'}))];
   requirements=[input.requirements,`本次范围：${settings.approval.scope}`,'保留普通文字内容、样式、全部布局及未选图片实例；仅更新本次实际选择的图片实例。',checked.savedStyle?`已选风格：${checked.savedStyle.name}；${JSON.stringify(checked.savedStyle.rules)}\n风格参考：${checked.savedStyle.references.map(r=>`${join(service.directory(id),r.file)}；SHA-256 ${r.sha256}`).join('、')}`:'',...scopedReferencePrompt(checked.referenceBindings,checked.referenceResolutions)].filter(Boolean).join('\n');
  }
  const members=[];
  for(const m of input.members){
   const revision=await generation.proposeRevision(id,{pageId:input.pageId,instanceId:m.instanceId,requirements,maxCalls:m.maxCalls,stopCondition:input.stopCondition},{supplementalReferences});
   unchanged(id,{pageId:input.pageId,...snapshot});
   members.push({instanceId:m.instanceId,name:revision.targetSnapshot.name,maxCalls:m.maxCalls,requestId:randomUUID(),revision});
  }
  const proposal={...(creationSettings?{creationSettings}:{}),id:randomUUID(),operationId:input.operationId,input:copy(input),projectId:id,pageId:page.id,pageName:page.name,...snapshot,requirements:members[0].revision.requirements,stopCondition:members[0].revision.stopCondition,route:'transparent-first-v3',maxCalls:members.reduce((n,m)=>n+m.maxCalls,0),members,createdAt:new Date().toISOString()};
  proposal.digest=hash(proposal);state(id).proposals.push(proposal);service.current(id).revision++;await service.save(id);return copy(proposal);
 });}
 async function approve(id,input){return exclusive(id,async()=>{
  let p=get(id,input.proposalId);
  if(p.digest!==input.digest)fail('整体外观范围已变化，请重新审阅');
  if(input.actor!=='user'||typeof input.evidence!=='string'||!input.evidence.trim())fail('需要实际用户明确确认本次新增范围、路线与预算');
  if(p.approval)return copy(p.approval);
  unchanged(id,p);
  for(const member of p.members){
   const a=await generation.approveRevision(id,{proposalId:member.revision.id,digest:member.revision.digest,actor:'user',evidence:input.evidence.trim()});
   p=get(id,input.proposalId);unchanged(id,p);p.members.find(m=>m.instanceId===member.instanceId).approvalId=a.id;
  }
  p.approval={id:randomUUID(),proposalId:p.id,digest:p.digest,actor:'user',evidence:input.evidence.trim(),route:p.route,maxCalls:p.maxCalls,members:p.members.map(m=>({instanceId:m.instanceId,approvalId:m.approvalId,maxCalls:m.maxCalls})),createdAt:new Date().toISOString()};
  service.current(id).revision++;await service.save(id);return copy(p.approval);
 });}
 function inspect(id,proposalId){
  const p=get(id,proposalId),project=service.current(id),page=project.pages.find(page=>page.id===p.pageId);
  const members=p.members.map(m=>{
   const task=project.componentGeneration?.tasks.find(t=>t.requestId===m.requestId),candidate=project.instanceEditing?.candidates.find(c=>c.requestId===m.requestId&&c.kind==='component-generation'),version=project.versions.find(v=>v.id===candidate?.versionId&&v.generation?.taskId===task?.id),instance=page?.instances.find(n=>n.id===m.instanceId);
   const conflict=!!candidate&&(!instance||!candidate.adoptedAt&&service.targetVersion(id,instance)!==candidate.targetVersion);
   const applied=!!candidate?.adoptedAt&&instance?.versionId===version?.id;
   const status=version?(conflict?'conflict':applied?'adopted':'candidate'):m.dispatchError?'failed':!task&&m.submittedAt?'unknown':task?.inFlight?'unknown':task?.requestStatus==='unknown'?'unknown':task?.requestStatus==='failed'?'failed':task?.status??'not_dispatched';
   return {instanceId:m.instanceId,name:m.name,maxCalls:m.maxCalls,requestId:m.requestId,taskId:task?.id,status,qualified:!!version,candidateId:candidate?.id,versionId:version?.id,conflict,message:m.dispatchError??task?.error??candidate?.message,actualCalls:(task?.events??[]).filter(e=>e.application?.work).length};
  });
  return {proposalId:p.id,pageId:p.pageId,pageName:p.pageName,approved:!!p.approval,enabled:!!p.enabled,maxCalls:p.maxCalls,actualCalls:members.reduce((n,m)=>n+m.actualCalls,0),members,total:members.length,qualified:members.filter(m=>m.qualified).length,status:members.every(m=>m.status==='adopted')?'complete':members.every(m=>m.qualified)?'awaiting_adoption':'partial'};
 }
 async function advance(id,input,submit,{reportConversationWait=false}={}){return exclusive(id,async()=>{
  let p=get(id,input.proposalId);if(!p.approval)fail('请先明确确认新增整体外观范围、路线与预算');
  if(!input.automatic)p.enabled=input.enabled!==false;
  await service.save(id);p=get(id,input.proposalId);if(!p.enabled)return inspect(id,p.id);
  for(const memberId of p.members.map(m=>m.instanceId)){
   p=get(id,input.proposalId);const member=p.members.find(m=>m.instanceId===memberId);
   const task=service.current(id).componentGeneration?.tasks.find(t=>t.requestId===member.requestId);
   if(task){
    if(task.inFlight)return inspect(id,p.id);
    if(task.candidateId||task.binding||['failed','unknown','completed'].includes(task.requestStatus)||['budget_exhausted','ended_with_missing','blocked_undispatched','candidate','conflict'].includes(task.status))continue;
    return inspect(id,p.id);
   }
   // 在外部提交之前保存意图。中断或未知结果沿原标识核对，不再提交同一请求。
   if(member.submittedAt){if(member.dispatchError)continue;return inspect(id,p.id);}
   member.submittedAt=new Date().toISOString();await service.save(id);
   try{await submit({requestId:member.requestId,text:member.revision.requirements,context:{projectId:id,pageId:p.pageId,instanceId:member.instanceId,componentId:member.revision.row.id,approvalId:member.approvalId,maxCalls:member.maxCalls,sceneVisualsId:p.id}});}
   catch(error){
    if(error.notDispatched&&error.conversationWait){delete member.submittedAt;await service.save(id);throw error;}
    p=get(id,input.proposalId);p.members.find(m=>m.requestId===member.requestId).dispatchError=error.message;await service.save(id);
    if(reportConversationWait&&error.conversationWait)throw error;
    continue;
   }
   await service.save(id);return inspect(id,p.id);
  }
  return inspect(id,p.id);
 });}
 return {propose,approve,inspect,advance};
}
