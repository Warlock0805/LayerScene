import {localApi} from './local-api.mjs';
import {writeFile} from 'node:fs/promises';
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c';
const pages={teal2:'00f4f685-3a12-457e-b9fc-beb1718f4ebd',amber:'cd233285-7435-4581-b73d-64d79486a7b9'};
const states={};
for(const [key,page]of Object.entries(pages)){
 const r=await call(`/api/projects/${projectId}/continuous-state/${page}`);if(r.status!==200)throw Error(`${key}: ${r.status}`);
 const s=r.body;states[key]={pageId:s.pageId,pageDigest:s.pageDigest,source:s.source,draft:s.draft,scope:s.scope,batch:s.batch,cards:s.cards};
}
const capacity=await call(`/api/projects/${projectId}/image-coordination/capacity`);
const record={observedAt:new Date().toISOString(),projectId,states,capacity};
await writeFile(new URL('../evidence/08-remaining-production-preflight.json',import.meta.url),JSON.stringify(record,null,2),{flag:'wx'});
const summary=Object.fromEntries(Object.entries(states).map(([k,s])=>[k,{pageId:s.pageId,listDigest:s.draft?.digest,rows:s.draft?.rows,texts:s.draft?.ordinaryTexts,scope:s.scope,batchId:s.batch?.id}]));
console.log(JSON.stringify(summary,null,2));
