import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {ProjectError} from './project-service.js';

const statuses=new Set(['available','deleted','archived','moved','unreachable','unknown']);
const messages={available:'真实聊天、宿主及项目归属已核验。',deleted:'宿主明确确认聊天已删除。',archived:'宿主明确确认聊天已归档。',moved:'宿主明确确认聊天已移出工程对应项目。',unreachable:'宿主明确报告聊天暂时不可达，可稍后重新核对。',unknown:'聊天当前可用性待核对，已保存绑定不代表当前可用。',unbound:'尚未保存此角色聊天绑定。'};

// 适配器属于服务信任边界；浏览器不能提交元数据作为可用性证据。
export function createConversationAvailability({service,verifyAvailability,checkCapabilities,connectionGeneration=randomUUID(),directory=join(service.root,'.conversation-availability'),now=()=>Date.now(),ttlMs=60000}){
 const generation=()=>typeof connectionGeneration==='function'?connectionGeneration():connectionGeneration;
 const session=randomUUID();let serial=Promise.resolve();
 const lock=fn=>{const p=serial.catch(()=>{}).then(fn);serial=p;return p;};
 const file=(id,bindingId)=>join(directory,createHash('sha256').update(JSON.stringify([id,bindingId])).digest('hex')+'.json');
 const locate=(id,input)=>{const s=service.conversationState(id,input);if(!['planning','editing'].includes(input.role))throw new ProjectError('聊天角色无效',400);const slot=input.role==='planning'?s.planning:s.editing;if(!slot)throw new ProjectError('未找到持续界面身份',404);return {state:s,binding:slot.current,interfaceId:null};};
 async function read(id,binding){if(!binding)return null;try{return JSON.parse(await readFile(file(id,binding.id),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw new ProjectError('聊天可用性记录无法读取，请重新核对',409);}}
 async function save(id,binding,value){await mkdir(directory,{recursive:true});const destination=file(id,binding.id),temporary=destination+'.'+randomUUID()+'.tmp';await writeFile(temporary,JSON.stringify(value),{mode:0o600});await rename(temporary,destination);}
 async function view(binding,r){
  const activeGeneration=await generation();
  if(!binding)return {status:'unbound',bindingId:null,checkedAt:null,message:messages.unbound};
  const fresh=r&&r.session===session&&r.connectionGeneration===activeGeneration&&now()-r.checkedMs<ttlMs;
  const status=fresh?r.status:'unknown';
  return {status,bindingId:binding.id,checkedAt:r?.checkedAt??null,lastKnownStatus:r?.status??null,connectionGeneration:activeGeneration,needsVerification:!fresh||status!=='available',message:fresh?r.message:messages.unknown,...(fresh&&r.activity?{activity:r.activity}:{})};
 }
 async function inspect(id,input){const {binding}=locate(id,input),availability=await view(binding,await read(id,binding));return {ready:availability.status==='available',availability};}
 async function probe(id,input,binding){
  const {interfaceId,state}=locate(id,input);
  let result;
  const context={workspaceId:id,role:input.role,interfaceId,binding:structuredClone(binding),connectionGeneration:await generation()};
  try{
   if(verifyAvailability)result=await verifyAvailability(context);
   else if(checkCapabilities){const capability=(await checkCapabilities({...context,requirements:['identity']}))?.identity;if(capability?.status==='verified'&&capability.metadata)result={...capability.metadata,status:capability.metadata.availability??'available'};}
  }catch{}
  let status='unknown';
  if(result?.host===binding.host&&result.threadId===binding.threadId&&result.connectionGeneration===context.connectionGeneration&&Number.isFinite(Date.parse(result.checkedAt))&&Math.abs(now()-Date.parse(result.checkedAt))<=ttlMs&&statuses.has(result.status)){
   status=result.status;
   if(status==='available'&&result.projectId!==state.codexProject?.projectId)status=typeof result.projectId==='string'?'moved':'unknown';
   if(status==='moved'&&(typeof result.projectId!=='string'||result.projectId===binding.projectId))status='unknown';
   if(status==='available'&&binding.host!==state.codexProject?.host)status='unknown';
  }
  const record={bindingId:binding.id,host:binding.host,threadId:binding.threadId,expectedProjectId:binding.projectId,observedProjectId:result?.projectId??null,status,message:typeof result?.message==='string'&&result.status===status?result.message:messages[status],...(status==='available'&&['busy','idle','interrupted','unknown'].includes(result?.activity?.state)?{activity:structuredClone(result.activity)}:{}),checkedAt:new Date(now()).toISOString(),checkedMs:now(),connectionGeneration:context.connectionGeneration,session};
  return record;
 }
 async function verifyBinding(id,input,binding){const record=await probe(id,input,binding);if(record.connectionGeneration!==await generation())return {ready:false,availability:{status:'unknown',checkedAt:record.checkedAt,message:messages.unknown}};return {ready:record.status==='available',availability:{status:record.status,checkedAt:record.checkedAt,message:record.message}};}
 async function check(id,input){return lock(async()=>{
  const {binding}=locate(id,input);if(!binding)return inspect(id,input);
  const record=await probe(id,input,binding);
  // 晚到核验属于原绑定，不能覆盖并发接续的新绑定。
  await save(id,binding,record);return inspect(id,input);
 });}
 async function decorate(id,state){
  const attach=async(slot)=>{if(slot)slot.availability=await view(slot.current,await read(id,slot.current));};
  await attach(state.planning);await attach(state.editing);
  return state;
 }
 return {inspect,check,decorate,verifyBinding,getConnectionGeneration:generation};
}
