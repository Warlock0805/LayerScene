import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assertEditable } from './layer-operations.js';
const copy=value=>structuredClone(value);
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));return value;}
export const targetVersion=(project,instance)=>`${project.targetVersions?.[instance.id]??0}:${createHash('sha256').update(JSON.stringify(canonical(instance))).digest('hex')}`;
const state=p=>p.instanceEditing??={candidates:[],operations:[],requests:[]};
function target(service,id,pageId,instanceId){const p=service.current(id),page=service.pageFor(p,pageId),instance=page.instances.find(i=>i.id===instanceId);if(!instance)throw service.editError('原请求目标已不存在，请重新选择对象',404);return {p,page,instance};}
async function command(service,id,c,changes=c.changes){return c.type==='updateText'?service.updateText(id,c.instanceId,changes,c.pageId):service.transform(id,c.instanceId,changes,c.pageId);}
export async function stageCandidate(service,id,input){
 const p=service.current(id),s=state(p),old=s.candidates.find(c=>c.requestId===input.requestId);
 if(old){if(Object.keys(input).some(key=>!isDeepStrictEqual(old[key],input[key])))throw service.editError('同一请求已有其他候选',409);await service.save(id);return copy(old);}
 const current=p.pages.find(page=>page.id===input.pageId)?.instances.find(i=>i.id===input.instanceId);
 const conflict=!current||targetVersion(p,current)!==input.targetVersion;
 const message=!current?'原请求目标已不存在，请重新选择对象':conflict?'目标已有新编辑，候选保留；请基于当前对象重新提交。':'候选已保存，请比较后明确采用。';
 let preview=copy(input.targetSnapshot);
 if(input.command){
  const sandbox=new service.constructor(service.root),project=copy(p);sandbox.projects.set(id,project);
  let page=project.pages.find(page=>page.id===input.pageId);if(!page){page={id:input.pageId,instances:[]};project.pages.push(page);}
  page.groups=[];const frozen=copy(input.targetSnapshot);delete frozen.groupId;frozen.locked=false;
  page.instances=page.instances.filter(i=>i.id!==input.instanceId);page.instances.push(frozen);
  const projected=await command(sandbox,id,{...input.command,pageId:input.pageId,instanceId:input.instanceId});preview=projected.pages.find(p=>p.id===input.pageId).instances.find(i=>i.id===input.instanceId);
 }else{const v=p.versions.find(v=>v.id===input.versionId&&v.componentId===preview.componentId);if(!v)throw service.editError('候选素材版本不属于目标组件');preview.versionId=v.id;}

 const candidate={...copy(input),id:randomUUID(),preview,createdAt:new Date().toISOString(),status:conflict?'conflict':'candidate',message:message||(conflict?'目标已有新编辑，候选保留；请基于当前对象重新提交。':'候选已保存，请比较后明确采用。')};s.candidates.push(candidate);p.revision++;await service.save(id);return copy(candidate);
}
export function instanceCandidates(service,id,{pageId,instanceId}){
 const p=service.current(id),instance=p.pages.find(p=>p.id===pageId)?.instances.find(i=>i.id===instanceId);
 return {candidates:copy(state(p).candidates.filter(c=>c.pageId===pageId&&c.instanceId===instanceId).map(c=>({...c,conflict:!instance||targetVersion(p,instance)!==c.targetVersion}))),versions:copy(instance?.type==='image'?p.versions.filter(v=>v.componentId===instance.componentId):[]),requests:copy(state(p).requests.filter(r=>r.context.pageId===pageId&&r.context.instanceId===instanceId)),tasks:copy((p.componentGeneration?.tasks??[]).filter(t=>t.pageId===pageId&&t.instance?.id===instanceId)),targetVersion:instance?targetVersion(p,instance):null};
}
function adoptionTarget(service,id,candidateId){
 const p=service.current(id),c=state(p).candidates.find(c=>c.id===candidateId);
 if(!c)throw service.editError('候选不存在',404);
 if(c.adoptedAt)return {p,c};
 const {page,instance}=target(service,id,c.pageId,c.instanceId);
 if(targetVersion(p,instance)!==c.targetVersion)throw service.editError('目标已有新编辑；候选保留，请重新提交当前对象',409);
 assertEditable(page,[instance],service.errorClass);
 if(!c.command&&!p.versions.some(v=>v.id===c.versionId&&v.componentId===instance.componentId))throw service.editError('候选素材版本不属于目标组件',409);
 return {p,c,page,instance};
}
export async function adoptCandidate(service,id,{candidateId}){
 let current=adoptionTarget(service,id,candidateId);
 if(current.c.adoptedAt){await service.save(id);return copy(service.current(id));}
 if(current.c.command){
  await command(service,id,{...current.c.command,pageId:current.c.pageId,instanceId:current.c.instanceId});
  current={...current,p:service.current(id),c:state(service.current(id)).candidates.find(c=>c.id===candidateId)};
 }else{
  await service.asset(id,current.c.versionId);
  // 原图读取期间 undo/open 可替换整个工程对象，所有前提必须从当前工程重取。
  current=adoptionTarget(service,id,candidateId);
  if(current.c.adoptedAt){await service.save(id);return copy(service.current(id));}
  service.history.record(current.p);current.instance.versionId=current.c.versionId;current.p.revision++;service.bumpTargets(id,[current.instance.id]);
 }
 current.c.adoptedAt=new Date().toISOString();current.c.status='adopted';await service.save(id);return copy(service.current(id));
}
function restorationTarget(service,id,input){
 const p=service.current(id),s=state(p),old=s.operations.find(o=>o.operationId===input.operationId);
 if(old){if(!isDeepStrictEqual(old.input,input))throw service.editError('操作标识已用于其他恢复',409);return {p,s,old};}
 const {page,instance}=target(service,id,input.pageId,input.instanceId),version=p.versions.find(v=>v.id===input.versionId&&v.componentId===instance.componentId);
 if(instance.type!=='image'||!version)throw service.editError('只能恢复当前组件已有版本');
 if(targetVersion(p,instance)!==input.targetVersion)throw service.editError('目标已变化，请重新比较版本',409);
 assertEditable(page,[instance],service.errorClass);return {p,s,page,instance,version};
}
export async function restoreVersion(service,id,input){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(input.operationId??''))throw service.editError('恢复需要唯一操作标识');
 let current=restorationTarget(service,id,input);
 if(current.old){await service.save(id);return copy(service.current(id));}
 await service.asset(id,current.version.id);
 current=restorationTarget(service,id,input);
 if(current.old){await service.save(id);return copy(service.current(id));}
 service.history.record(current.p);current.instance.versionId=current.version.id;current.p.revision++;service.bumpTargets(id,[current.instance.id]);
 current.s.operations.push({operationId:input.operationId,input:copy(input),at:new Date().toISOString()});await service.save(id);return copy(service.current(id));
}
