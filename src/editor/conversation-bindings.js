import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const copy=value=>structuredClone(value);
const bindingLocks=new WeakMap();
// 工程之间的聊天排他校验与发布共用一把锁，候选落盘期间不提前占用真实绑定。
export async function conversationBindingOperation(service,fn){const prior=bindingLocks.get(service)??Promise.resolve(),operation=prior.catch(()=>{}).then(fn);bindingLocks.set(service,operation);try{return await operation;}finally{if(bindingLocks.get(service)===operation)bindingLocks.delete(service);}}
const slot=()=>({current:null,history:[],creations:[]});
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=1000;

// 身份映射独立于页面内容，历史页面快照、请求摘要和批准均保持原样。
export function ensureConversationBindings(project) {
 const state=project.conversationBindings??={schemaVersion:1,codexProject:null,planning:slot(),interfaces:[],sources:[]};
 const pages=[...project.pages,...(project.deletedPages??[]).map(record=>record.page)];
 const groups=new Map();
 const add=id=>{if(typeof id==='string'&&!groups.has(id))groups.set(id,new Set([id]));};
 const link=(a,b)=>{add(a);add(b);if(!groups.has(a)||!groups.has(b))return;const merged=new Set([...groups.get(a),...groups.get(b)]);for(const id of merged)groups.set(id,merged);};
 for(const page of pages)add(page.id);
 // 只接受已记录的重新设计/原内容恢复来源，不用名称或图片摘要归并。
 for(const version of project.sceneRedesign?.versions??[]){
  add(version.sourcePage?.id);
  if(version.pageId)link(version.sourcePage?.id,version.pageId);
  for(const record of version.restores??[])link(version.sourcePage?.id,record.pageId);
 }
 for(const group of new Set(groups.values())){
  const existing=state.interfaces.filter(item=>item.pageIds.some(id=>group.has(id)));
  if(existing.length>1)throw new Error('持续界面身份与已记录的版本来源冲突，请恢复工程身份记录');
  const item=existing[0]??{id:randomUUID(),pageIds:[],editing:slot()};
  if(!existing.length)state.interfaces.push(item);
  for(const pageId of group)if(!item.pageIds.includes(pageId))item.pageIds.push(pageId);
 }
 return state;
}

export function copyConversationSources(project,archiveId) {
 const state=ensureConversationBindings(project);
 project.conversationBindings={schemaVersion:1,codexProject:null,planning:slot(),interfaces:state.interfaces.map(item=>({id:randomUUID(),pageIds:copy(item.pageIds),editing:slot()})),sources:[...copy(state.sources),{projectId:project.id,archiveId,codexProject:copy(state.codexProject),planning:copy(state.planning),interfaces:copy(state.interfaces)}]};
}

export function conversationState(service,id,input={}) {
 const state=ensureConversationBindings(service.current(id));
 const item=input.interfaceId?state.interfaces.find(item=>item.id===input.interfaceId):input.pageId?state.interfaces.find(item=>item.pageIds.includes(input.pageId)):null;
 if((input.pageId||input.interfaceId)&&!item)throw service.editError('未找到持续界面身份',404);
 return copy({...state,interfaceId:item?.id??null,editing:item?.editing??null});
}

export function selectCodexProject(service,id,input) {
 return service.candidateOperation(id,async()=>{
  if(input.actor!=='user'||![input.host,input.projectId,input.name].every(text))throw service.editError('请明确选择已有Codex项目');
  const project=service.current(id),state=ensureConversationBindings(project);
  const selected={host:input.host,projectId:input.projectId,name:input.name};
  if(state.codexProject&&(state.codexProject.host!==selected.host||state.codexProject.projectId!==selected.projectId))throw service.editError('工程已选择Codex项目，请恢复该项目连接',409);
  state.codexProject=selected;
  project.revision++;await service.save(id);
  return conversationState(service,id);
 });
}

function targetSlot(service,id,input,candidate) {
 const state=candidate??ensureConversationBindings(service.current(id));
 if(!state.codexProject)throw service.editError('请先选择工程的Codex项目',409);
 if(!['planning','editing'].includes(input.role))throw service.editError('聊天角色无效');
 const item=input.role==='editing'?state.interfaces.find(item=>input.interfaceId?item.id===input.interfaceId:item.pageIds.includes(input.pageId)):null;
 if(input.role==='editing'&&!item)throw service.editError('未找到持续界面身份',404);
 return {state,interfaceId:item?.id??null,target:item?.editing??state.planning};
}

export function beginConversationCreation(service,id,input) {
 return service.candidateOperation(id,async()=>{
  const {state,target,interfaceId}=targetSlot(service,id,input);
  if(!text(input.operationId))throw service.editError('聊天创建需要稳定操作标识');
  const continuation=input.previousBindingId!==undefined;
  const original=target.creations.find(record=>record.operationId===input.operationId);
  if(original?.previousBindingId!==input.previousBindingId&&original)throw service.editError('聊天操作标识已有其他接续目标',409);
  if(original?.status==='bound'){await service.save(id);return {shouldCreate:false,binding:copy(original.binding),creation:copy(original)};}
  if(continuation&&(!target.current||target.current.id!==input.previousBindingId))throw service.editError('请核对原聊天后明确建立接续',409);
  if(target.current&&!continuation){await service.save(id);return {shouldCreate:false,binding:copy(target.current),creation:null};}
  const prior=target.creations.find(record=>record.operationId===input.operationId)||target.creations.find(record=>['creating','unknown'].includes(record.status));
  if(prior){await service.save(id);return {shouldCreate:false,creation:copy(prior),binding:null};}
  const creation={id:randomUUID(),operationId:input.operationId,role:input.role,interfaceId,codexProject:copy(state.codexProject),status:'creating',createdAt:new Date().toISOString(),...(continuation?{previousBindingId:input.previousBindingId}:{})};
  target.creations.push(creation);service.current(id).revision++;await service.save(id);
  return {shouldCreate:true,creation:copy(creation),binding:null};
 });
}

function checkedBinding(service,state,value) {
 if(!value||![value.host,value.projectId,value.threadId,value.title].every(text)||value.host!==state.codexProject.host||value.projectId!==state.codexProject.projectId)throw service.editError('聊天与工程的Codex项目归属不符',409);
 return {host:value.host,projectId:value.projectId,threadId:value.threadId,title:value.title};
}

async function assertExclusiveBinding(service,id,role,interfaceId,value) {
 for(const project of await service.list({includeDeleted:true})){
  if(project.purgePending)continue;
  const state=(service.projects.get(project.id)??JSON.parse(await readFile(join(service.directory(project.id),'project.json'),'utf8'))).conversationBindings;
  if(!state)continue;
  const slots=[{role:'planning',interfaceId:null,...state.planning},...state.interfaces.map(item=>({role:'editing',interfaceId:item.id,...item.editing}))];
  for(const target of slots)for(const bound of [target.current,...target.history].filter(Boolean)){
   if(bound.host!==value.host||bound.threadId!==value.threadId)continue;
   if(project.id!==id)throw service.editError('该聊天已归属其他工程',409);
   if(target.role!==role||target.interfaceId!==interfaceId)throw service.editError('该聊天已归属其他界面或角色',409);
  }
 }
}

export function bindConversation(service,id,input,{beforePublish}={}) {
 return conversationBindingOperation(service,()=>service.candidateOperation(id,async()=>{
  const {state,target,interfaceId}=targetSlot(service,id,input,copy(ensureConversationBindings(service.current(id))));
  if(input.actor!=='user'||!text(input.evidence)||!text(input.operationId))throw service.editError('关联或接续聊天需要用户明确选择、确认依据和稳定操作标识');
  const prior=(target.associations??=[]).find(record=>record.operationId===input.operationId);
  if(prior){if(!isDeepStrictEqual(prior.input,input))throw service.editError('聊天操作标识已有其他内容',409);await service.save(id);return conversationState(service,id,{interfaceId});}
  const value=checkedBinding(service,state,input.binding);
  if(target.creations.some(record=>['creating','unknown'].includes(record.status)))throw service.editError('原聊天创建待核对，请先核对原创建结果',409);
  const current=target.current;
  if(current&&(input.previousBindingId!==current.id))throw service.editError('请明确确认当前聊天后建立接续',409);
  await assertExclusiveBinding(service,id,input.role,interfaceId,value);
  if(current)target.history.push(copy(current));
  target.current={id:randomUUID(),...value,role:input.role,interfaceId,boundAt:new Date().toISOString(),...(current?{previousBindingId:current.id}:{})};
  target.associations.push({operationId:input.operationId,input:copy(input),bindingId:target.current.id});
  await service.save(id,{conversationBindings:state,validate:beforePublish});
  return conversationState(service,id,{interfaceId});
 }));
}

export function finishConversationCreation(service,id,input,{beforePublish}={}) {
 return conversationBindingOperation(service,()=>service.candidateOperation(id,async()=>{
  const {state,target,interfaceId}=targetSlot(service,id,input,copy(ensureConversationBindings(service.current(id)))),creation=target.creations.find(record=>record.id===input.creationId);
  if(!creation)throw service.editError('未找到原聊天创建登记',404);
  if(!['bound','unknown','failed'].includes(input.status))throw service.editError('聊天创建结果无效');
  if(creation.status==='bound'){
   if(input.status!=='bound'||input.binding?.threadId!==creation.binding?.threadId||input.binding?.host!==creation.binding?.host||input.binding?.projectId!==creation.binding?.projectId)throw service.editError('聊天创建已经核对，不能改写原结果',409);
  }else if(input.status==='bound'){
   const value=checkedBinding(service,state,input.binding);
   if(creation.previousBindingId){
    if(target.current?.id!==creation.previousBindingId||target.current.threadId===value.threadId)throw service.editError('原接续目标已变化，请核对原创建',409);
   }else if(target.current&&target.current.threadId!==value.threadId)throw service.editError('已有聊天绑定，请明确建立接续',409);
   await assertExclusiveBinding(service,id,input.role,interfaceId,value);
   const binding={id:randomUUID(),...copy(value),role:input.role,interfaceId,boundAt:new Date().toISOString(),creationId:creation.id,...(creation.previousBindingId?{previousBindingId:creation.previousBindingId}:{})};
   if(creation.previousBindingId)target.history.push(copy(target.current));
   target.current=binding;creation.binding=copy(binding);creation.status='bound';creation.finishedAt=new Date().toISOString();
  }else{creation.status=input.status;creation.message=typeof input.message==='string'?input.message.slice(0,2000):'';}
  await service.save(id,{conversationBindings:state,validate:beforePublish});
  return conversationState(service,id,{interfaceId});
 }));
}
