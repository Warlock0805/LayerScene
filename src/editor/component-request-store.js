import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { ProjectError } from './project-service.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const namespace = '/api/component-codex';

// 回写认证仅存在服务端协调记录；工程与公开请求只保存公开投影。
export function createComponentRequestStore(service) {
 const directory=join(service.root,'.component-requests');
 const path=id=>join(directory,`${digest(id)}.json`);
 async function read(id){
  try {
   const value=JSON.parse(await readFile(path(id),'utf8'));
   if(value.namespace!==namespace||value.record?.requestId!==id||value.taskId!==value.record.context?.id||value.projectId!==value.record.context?.projectId||value.threadId!==value.record.targetThreadId)throw new Error('binding');
   return value;
  } catch(error){if(error.code==='ENOENT')return null;throw new ProjectError('原请求认证记录损坏，请核对受影响任务',409);}
 }
 async function save(record,token){
  const prior=await read(record.requestId);
  if(prior&&(prior.projectId!==record.context.projectId||prior.taskId!==record.context.id||prior.threadId!==record.targetThreadId))throw new ProjectError('原请求认证绑定冲突',409);
  const tokenDigest=token?digest(token):prior?.tokenDigest;
  const tokenDigests=[...new Set([...(prior?.tokenDigests??[]),prior?.tokenDigest].filter(value=>value&&value!==tokenDigest))];
  const value={namespace,projectId:record.context.projectId,taskId:record.context.id,threadId:record.targetThreadId,record,tokenDigest,tokenDigests};
  if(!value.tokenDigest)throw new ProjectError('缺少原请求回写认证证据',409);
  await mkdir(directory,{recursive:true});const temp=join(directory,`${randomUUID()}.tmp`);
  await writeFile(temp,JSON.stringify(value));await rename(temp,path(record.requestId));
 }
 async function restore(id){
  const value=await read(id);if(!value)return null;
  if(!service.projects.has(value.projectId))await service.open(value.projectId);
  const task=service.current(value.projectId).componentGeneration?.tasks.find(t=>t?.id===value.taskId&&t.requestId===id);
  if(!task)throw new ProjectError('原请求与工程任务不匹配',409);
  return {record:value.record,tokenDigest:value.tokenDigest,tokenDigests:value.tokenDigests??[]};
 }
 // 仅枚举本服务工程根下的工程记录，未打开不等于没有在途调用。
 async function tasks(){
  await mkdir(service.root,{recursive:true});const result=[];
  for(const entry of await readdir(service.root,{withFileTypes:true})){
   if(!entry.isDirectory()||!/^[-0-9a-f]{36}$/.test(entry.name)||service.projects.has(entry.name))continue;
   let project;
   try{project=JSON.parse(await readFile(join(service.root,entry.name,'project.json'),'utf8'));}
   catch{throw new ProjectError(`工程 ${entry.name} 的调用状态待核对，暂不新增派发`,409);}
   result.push(...(project.componentGeneration?.tasks??[]));
  }
  return [...result,...[...service.projects.values()].flatMap(p=>p.componentGeneration?.tasks??[])];
 }
 return {save,restore,read,tasks};
}
