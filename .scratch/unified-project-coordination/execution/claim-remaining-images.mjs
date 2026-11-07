import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {localApi} from './local-api.mjs';
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c';
const privateDirectory='C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance';
const session=JSON.parse(await readFile(join(privateDirectory,'editing-session.json'),'utf8'));
const requests={teal2:'aa3e9bbb-c92b-4930-96b5-4719ca306b62',amber:'6a29e251-1989-43e4-8290-dcb8353a7bc3'},records=[];
for(const [key,requestId]of Object.entries(requests)){
 const r=await call(`/api/projects/${projectId}/current-session/claim`,{...session,requestId});
 records.push({key,status:r.status,body:r.body});
 await writeFile(new URL(`../evidence/08-native-claim-${key}-${randomUUID()}.json`,import.meta.url),JSON.stringify({observedAt:new Date().toISOString(),note:'teal2首次已领取，读取信封的标记解析失败；本次仅取回同一原信封，不重建请求或派发图片。',key,status:r.status,body:r.body},null,2),{flag:'wx'});
 if(r.status!==200||!r.body.handoff||(r.body.claimGranted!==true&&key!=='teal2'))throw Error(`${key}原请求交付不可用：${r.status}`);
 const raw=await readFile(r.body.handoff.path,'utf8');
 const envelope=JSON.parse(raw.startsWith('LAYERSCENE_REQUEST_JSON\n')?raw.slice('LAYERSCENE_REQUEST_JSON\n'.length):raw);
 if(envelope.requestId!==requestId)throw Error('原信封身份不符');
 await writeFile(join(privateDirectory,`${key}-image-envelope.json`),JSON.stringify(envelope,null,2),{flag:'wx',mode:0o600});
 console.log(JSON.stringify({key,requestId,handoff:r.body.handoff,contextId:envelope.context?.id,contextKeys:Object.keys(envelope.context??{}),callbackSaved:true}));
}
