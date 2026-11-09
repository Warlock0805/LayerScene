import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { ProjectError } from './project-service.js';
import {replaceRequestSnapshot} from './request-snapshot.js';
const hash=value=>createHash('sha256').update(value).digest('hex');
// 分析回写凭据与公开工程分开保存；重启只恢复原请求，不重新投递。
export function createPlanningRequestStore(service) {
 const directory=join(service.root,'.planning-requests'),path=id=>join(directory,`${hash(id)}.json`);
 async function read(id){try{const v=JSON.parse(await readFile(path(id),'utf8'));if(v.record?.requestId!==id||v.namespace!=='reference-analysis'||!v.record.context?.projectId)throw new Error('binding');return v;}catch(e){if(e.code==='ENOENT')return null;throw new ProjectError('原分析认证记录损坏，请核对原请求',409);}}
 async function save(record,token){const old=await read(record.requestId);if(old&&(old.record.context.projectId!==record.context.projectId||old.record.targetThreadId!==record.targetThreadId))throw new ProjectError('原分析认证绑定冲突',409);
  const tokenDigest=token?hash(token):old?.tokenDigest;if(!tokenDigest)throw new ProjectError('原分析缺少回写认证记录',409);
  await mkdir(directory,{recursive:true});const temp=join(directory,`${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify({namespace:'reference-analysis',record,tokenDigest}));await replaceRequestSnapshot(service,temp,path(record.requestId));}
 async function restore(id){const v=await read(id);if(!v)return null;const projectId=v.record.context.projectId;if(!service.projects.has(projectId))await service.open(projectId);return {record:v.record,tokenDigest:v.tokenDigest};}
 return {save,restore};
}
