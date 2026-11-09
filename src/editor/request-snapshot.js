import {rename,stat} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

export async function replaceRequestSnapshot(service,temporary,destination){
 const waits=[20,40,80,160,200];
 for(let attempt=0;;attempt++)try{await (service.requestFileIO?.rename??rename)(temporary,destination);return;}
 catch(error){
  if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;
  const target=await stat(destination).catch(()=>null);if(!target?.isFile()||!(target.mode&0o200))throw error;
  // 只重试同一完整快照的原子替换，保留原认证文件和业务请求。
  await delay(waits[attempt]);
 }
}
