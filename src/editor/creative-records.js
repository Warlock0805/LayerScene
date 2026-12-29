import {readdir,readFile,lstat,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {digest} from './reference-planning.js';
import {validId} from './canvas-sources.js';
import {checkHistory} from './creative-schedule.js';

// 制作、审核与交付共用同一冻结范围校验，避免无效记录被当成没有审核意见。
export function creativeRecords(service){
 const directory=id=>join(service.directory(id),'.creative-batches');
 async function location(id,batchId,create=false){
  if(!validId(batchId))throw service.editError('批次标识不正确。',400);
  const dir=directory(id);
  if(create)await mkdir(dir,{recursive:true});
  if((await lstat(dir)).isSymbolicLink())throw service.editError('批次目录不可使用链接。',409);
  return join(dir,batchId+'.json');
 }
 async function load(id,batchId){
  const file=await location(id,batchId);
  if((await lstat(file)).isSymbolicLink())throw service.editError('任务文件不可使用链接。',409);
  const record=JSON.parse(await readFile(file,'utf8'));
  if(record.scope?.projectId!==id||record.scope.batchId!==batchId||digest(record.scope)!==record.hash)
   throw service.editError('冻结范围校验失败，请核对原批次。',409);
  checkHistory(service,record);
  return record;
 }
 async function all(id){
  const dir=directory(id);
  const info=await lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!info)return [];
  if(info.isSymbolicLink())throw service.editError('批次目录不可使用链接。',409);
  const records=[];
  for(const name of await readdir(dir)){
   if(name.endsWith('.json')&&validId(name.slice(0,-5)))records.push(await load(id,name.slice(0,-5)));
  }
  return records.sort((a,b)=>String(a.scope.createdAt).localeCompare(String(b.scope.createdAt))||a.scope.batchId.localeCompare(b.scope.batchId));
 }
 return {directory,location,load,all};
}
