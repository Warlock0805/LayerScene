import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { ProjectError } from './project-service.js';
import {replaceRequestSnapshot} from './request-snapshot.js';
const hash=v=>createHash('sha256').update(v).digest('hex');
export const archivedReviewRequestId=candidateId=>'archived-review-'+candidateId;

// 为原先仅驻内存的桥保存原请求和认证摘要，重启不重新投递。
export function routedRequestStore(service,namespace){
 const directory=join(service.root,'.routed-requests',namespace),file=id=>join(directory,`${hash(id)}.json`);
 const retainsPriorTokens=namespace!=='archived-visual-review';
 async function read(id){try{const v=JSON.parse(await readFile(file(id),'utf8'));if(v.namespace!==namespace||v.record?.requestId!==id||!v.record.context?.projectId)throw new Error('identity');return v;}catch(e){if(e.code==='ENOENT')return null;throw new ProjectError('原请求认证记录损坏，请核对原聊天',409);}}
 async function saveRequest(record,token){
  const prior=await read(record.requestId);
  if(prior&&(prior.record.targetThreadId!==record.targetThreadId||prior.record.context.projectId!==record.context.projectId))throw new ProjectError('原请求认证身份不匹配',409);
  const tokenDigest=token?hash(token):prior?.tokenDigest;
  if(!tokenDigest)throw new ProjectError('缺少原请求认证凭据',409);
  const tokenDigests=retainsPriorTokens?[...new Set([...(prior?.tokenDigests??[]),prior?.tokenDigest].filter(v=>v&&v!==tokenDigest))]:[];
  await mkdir(directory,{recursive:true});const temp=join(directory,`${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify({namespace,record,tokenDigest,tokenDigests}),{mode:0o600});
  await replaceRequestSnapshot(service,temp,file(record.requestId));
 }
 async function restoreRequest(id){
  const v=await read(id);
  if(!v)return null;
  const {record}=v;
  if(!service.projects.has(record.context.projectId))await service.open(record.context.projectId);
  if(namespace==='archived-visual-review'&&record.pendingReturn&&record.status==='failed')
   Object.assign(record,{status:'unknown',reasonCode:'return-save-failed',error:'原返回保存未完成，请恢复保存同一返回。'});
  return {record,tokenDigest:v.tokenDigest,tokenDigests:retainsPriorTokens?v.tokenDigests:undefined};
 }
 async function snapshotRequest(id){const v=await read(id);return v?structuredClone(v.record):null;}
 return {saveRequest,restoreRequest,snapshotRequest};
}
