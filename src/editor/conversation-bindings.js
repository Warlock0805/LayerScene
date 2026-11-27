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
 const state=project.conversationBindings??={schemaVersion:2,codexProject:null,planning:slot(),editing:slot(),interfaces:[],sources:[]};
 state.editing??=slot();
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
  const item=existing[0]??{id:randomUUID(),pageIds:[]};
  if(!existing.length)state.interfaces.push(item);
  for(const pageId of group)if(!item.pageIds.includes(pageId))item.pageIds.push(pageId);
 }
 return state;
}

export function copyConversationSources(project,archiveId) {
 const state=ensureConversationBindings(project);
 const source={
  projectId:project.id,archiveId,codexProject:copy(state.codexProject),planning:copy(state.planning),
  editing:copy(state.editing),interfaces:copy(state.interfaces),
  ...(state.projectHistory?.length?{projectHistory:copy(state.projectHistory)}:{})
 };
 project.conversationBindings={schemaVersion:2,codexProject:null,planning:slot(),editing:slot(),
  interfaces:state.interfaces.map(item=>({id:randomUUID(),pageIds:copy(item.pageIds)})),sources:[...copy(state.sources),source]};
}

export function conversationState(service,id,input={}) {
 const state=ensureConversationBindings(service.current(id));
 const item=input.interfaceId?state.interfaces.find(item=>item.id===input.interfaceId):input.pageId?state.interfaces.find(item=>item.pageIds.includes(input.pageId)):null;
 if((input.pageId||input.interfaceId)&&!item)throw service.editError('未找到持续界面身份',404);
 return copy({...state,interfaceId:item?.id??null,editing:state.editing});
}

export function archiveConversationProject(state,{connectionOrderId,changedAt}){
 (state.projectHistory??=[]).push({
  generation:state.generation??0,codexProject:copy(state.codexProject),planning:copy(state.planning),
  editing:copy(state.editing),interfaces:copy(state.interfaces),...(connectionOrderId?{connectionOrderId}:{}),changedAt
 });
 for(const slot of [state.planning,state.editing]){
  if(slot.current)slot.history.push(copy(slot.current));
  slot.current=null;
  slot.creations=[];
  delete slot.associations;
 }
}

export function selectCodexProject(service,id,input) {
 return service.candidateOperation(id,async()=>{
  if(input.actor!=='user'||![input.host,input.projectId,input.name].every(text))throw service.editError('请明确选择已有Codex项目');
  const state=copy(ensureConversationBindings(service.current(id)));
  const selected={host:input.host,projectId:input.projectId,name:input.name};
  const previous=state.codexProject;
  if(previous&&(previous.host!==selected.host||previous.projectId!==selected.projectId)){
   if(input.expectedProjectId!==previous.projectId)throw service.editError('工程所选项目已变化，请刷新后重新选择',409);
   const removed=input.removedProject?.host===previous.host&&input.removedProject?.projectId===previous.projectId;
   const hasBoundChat=[state.planning,state.editing].some(slot=>slot.current||
    slot.history?.some(binding=>binding.host===previous.host&&binding.projectId===previous.projectId));
   if(hasBoundChat&&!removed)throw service.editError('工程已有聊天绑定，请核对影响后更换项目',409);
   if(removed)archiveConversationProject(state,{changedAt:new Date().toISOString()});
   state.generation=(state.generation??0)+1;
   state.projectSelectionGeneration=(state.projectSelectionGeneration??0)+1;
  }
  state.codexProject=selected;
  await service.save(id,{conversationBindings:state});
  return conversationState(service,id);
 });
}

function targetSlot(service,id,input,candidate) {
 const state=candidate??ensureConversationBindings(service.current(id));
 if(!state.codexProject)throw service.editError('请先选择工程的Codex项目',409);
 if(!['planning','editing'].includes(input.role))throw service.editError('聊天角色无效');
 return {state,interfaceId:null,target:input.role==='editing'?state.editing:state.planning};
}

export function replacementConversationTitle(projectName,role,{current,history=[]}){
 const prefix=projectName+' · '+(role==='editing'?'组件制作聊天':'工程主聊天');
 const used=new Set([current,...history].map(binding=>binding?.title));
 let number=history.length+2;
 while(used.has(`${prefix} · ${number}`))number++;
 return `${prefix} · ${number}`;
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

const currentSessionProtocol='current-session-open-v1';
const sessionFields=['protocol','workspaceId','role','operationId','host','projectId','threadId','digest'];
function checkedCurrentSession(service,id,input,value,proof){
 if(proof===undefined)return null;
 if(!proof||Object.keys(proof).length!==sessionFields.length||sessionFields.some(key=>!text(proof[key]))||proof.protocol!==currentSessionProtocol||proof.workspaceId!==id||proof.role!==input.role||proof.operationId!==input.operationId||proof.host!=='local'||proof.host!==value.host||proof.projectId!==value.projectId||proof.threadId!==value.threadId||!/^[a-f0-9]{64}$/.test(proof.digest))throw service.editError('当前聊天可信接入证明与绑定范围不符',409);
 return copy(proof);
}
function sameSession(bound,candidate,id){
 const proof=bound.currentSession;
 return !!candidate&&!!proof&&Object.keys(proof).length===sessionFields.length&&sessionFields.every(key=>text(proof[key]))&&proof.protocol===currentSessionProtocol&&proof.workspaceId===id&&proof.role===bound.role&&proof.host===bound.host&&proof.projectId===bound.projectId&&proof.threadId===bound.threadId&&/^[a-f0-9]{64}$/.test(proof.digest)&&['host','projectId','threadId'].every(key=>proof[key]===candidate[key]);
}
function containsThread(value,host,threadId){if(!value||typeof value!=='object')return false;if(value.threadId===threadId&&(value.host===host||value.hostId===host))return true;return Object.values(value).some(item=>item&&typeof item==='object'&&containsThread(item,host,threadId));}
async function assertExclusiveBinding(service,id,role,interfaceId,value,currentSession) {
 for(const project of await service.list({includeDeleted:true})){
  if(project.purgePending)continue;
  const state=(service.projects.get(project.id)??JSON.parse(await readFile(join(service.directory(project.id),'project.json'),'utf8'))).conversationBindings;
  if(!state)continue;
  if(project.id===id&&containsThread(state.sources,value.host,value.threadId))throw service.editError('该聊天属于副本历史来源，不能接管原工程聊天',409);
  const slots=[{role:'planning',interfaceId:null,...state.planning},{role:'editing',interfaceId:null,...state.editing}];
  for(const target of slots)for(const bound of [target.current,...target.history].filter(Boolean)){
   if(bound.host!==value.host||bound.threadId!==value.threadId)continue;
   if(project.id!==id)throw service.editError('该聊天已归属其他工程',409);
   // 兼容连接单的同一归属历史沿用当前独立证明，历史记录保持原样。
   const verifiedSession=sameSession(bound,currentSession,id)||bound!==target.current&&bound.currentSession===undefined&&bound.role===target.role&&bound.interfaceId===target.interfaceId&&['host','projectId','threadId'].every(key=>bound[key]===target.current?.[key])&&sameSession(target.current,currentSession,id);
   if(target.interfaceId!==interfaceId||target.role!==role&&!verifiedSession)throw service.editError('该聊天已归属其他界面或角色',409);
  }
 }
}

export function bindConversation(service,id,input,{beforePublish,currentSession,reverifyCurrentSession,initialCodexProject}={}) {
 return conversationBindingOperation(service,()=>service.candidateOperation(id,async()=>{
  const candidate=copy(ensureConversationBindings(service.current(id)));
  if(initialCodexProject){
   if(candidate.codexProject||!currentSession||initialCodexProject.host!=='local'||![initialCodexProject.projectId,initialCodexProject.name].every(text))throw service.editError('首次项目选择需要尚未绑定的工程与原生当前聊天身份',409);
   candidate.codexProject=copy(initialCodexProject);
  }
  const {state,target,interfaceId}=targetSlot(service,id,input,candidate);
  if(input.actor!=='user'||!text(input.evidence)||!text(input.operationId))throw service.editError('关联或接续聊天需要用户明确选择、确认依据和稳定操作标识');
  const prior=(target.associations??=[]).find(record=>record.operationId===input.operationId);
  if(prior){if(!isDeepStrictEqual(prior.input,input))throw service.editError('聊天操作标识已有其他内容',409);await service.save(id);return conversationState(service,id,{interfaceId});}
  const value=checkedBinding(service,state,input.binding);
  const session=checkedCurrentSession(service,id,input,value,currentSession);
  const reverify=async()=>{if(!session)return;if(typeof reverifyCurrentSession!=='function')throw service.editError('当前聊天接入缺少独立原生复核',503);const identity=await reverifyCurrentSession();if(!identity||identity.operationId!==session.operationId||identity.digest!==session.digest||['host','projectId','threadId'].some(key=>identity[key]!==session[key])||initialCodexProject&&identity.projectName!==initialCodexProject.name)throw service.editError('当前聊天原生身份复核与冻结绑定不符',403);};
  if(target.creations.some(record=>['creating','unknown'].includes(record.status)))throw service.editError('原聊天创建待核对，请先核对原创建结果',409);
  const current=target.current;
  if(current&&(input.previousBindingId!==current.id))throw service.editError('请明确确认当前聊天后建立接续',409);
  await reverify();
  await assertExclusiveBinding(service,id,input.role,interfaceId,value,session);
  if(current)target.history.push(copy(current));
  target.current={id:randomUUID(),...value,role:input.role,interfaceId,boundAt:new Date().toISOString(),...(current?{previousBindingId:current.id}:{}),...(session?{currentSession:copy(session)}:{})};
  target.associations.push({operationId:input.operationId,input:copy(input),bindingId:target.current.id});
  await reverify();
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
