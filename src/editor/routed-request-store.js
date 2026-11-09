import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { ProjectError } from './project-service.js';
const hash=v=>createHash('sha256').update(v).digest('hex');

// 为原先仅驻内存的桥保存原请求和认证摘要，重启不重新投递。
export function routedRequestStore(service,namespace){
 const directory=join(service.root,'.routed-requests',namespace),file=id=>join(directory,`${hash(id)}.json`);
 async function read(id){try{const v=JSON.parse(await readFile(file(id),'utf8'));if(v.namespace!==namespace||v.record?.requestId!==id||!v.record.context?.projectId)throw new Error('identity');return v;}catch(e){if(e.code==='ENOENT')return null;throw new ProjectError('原请求认证记录损坏，请核对原聊天',409);}}
 async function saveRequest(record,token){
  const prior=await read(record.requestId);
  if(prior&&(prior.record.targetThreadId!==record.targetThreadId||prior.record.context.projectId!==record.context.projectId))throw new ProjectError('原请求认证身份不匹配',409);
  const tokenDigest=token?hash(token):prior?.tokenDigest;
  if(!tokenDigest)throw new ProjectError('缺少原请求认证凭据',409);
  const tokenDigests=[...new Set([...(prior?.tokenDigests??[]),prior?.tokenDigest].filter(v=>v&&v!==tokenDigest))];
  await mkdir(directory,{recursive:true});const temp=join(directory,`${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify({namespace,record,tokenDigest,tokenDigests}),{mode:0o600});
  const destination=file(record.requestId),waits=[20,40,80,160,200];
  for(let attempt=0;;attempt++)try{await (service.requestFileIO?.rename??rename)(temp,destination);break;}
  catch(error){
   if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;
   const target=await stat(destination).catch(()=>null);if(!target?.isFile()||!(target.mode&0o200))throw error;
   // 重试同一完整快照的原子替换，始终保留原认证文件，不重新派发业务。
   await delay(waits[attempt]);
  }
 }
 async function restoreRequest(id){const v=await read(id);if(!v)return null;if(!service.projects.has(v.record.context.projectId))await service.open(v.record.context.projectId);return {record:v.record,tokenDigest:v.tokenDigest,tokenDigests:v.tokenDigests};}
 async function snapshotRequest(id){const v=await read(id);return v?structuredClone(v.record):null;}
 return {saveRequest,restoreRequest,snapshotRequest};
}
