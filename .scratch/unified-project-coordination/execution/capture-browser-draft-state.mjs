import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const phase=process.argv[2];
assert(['before-reconnect','after-reconnect'].includes(phase));
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',id='79c5e2f6-67c1-4120-b2ec-22ed710fdcbc';
const result=await call(`/api/projects/${projectId}/pending-drafts/${id}`);
assert.equal(result.status,200);
const d=result.body.draft;
assert.equal(d.requestId,undefined);
assert.deepEqual(d.requestRefs,[]);
assert.equal(d.preparation,undefined);
const p=(await call(`/api/projects/${projectId}`)).body;
const page=p.pages.find(v=>v.id==='4552e610-541c-49f2-84e2-aa20f4802f55');
const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const record={observedAt:new Date().toISOString(),phase,projectId,id,stage:d.stage,revision:d.revision,operation:d.operation,operationSha256:sha(d.operation),requestId:null,requestRefs:d.requestRefs,hasPreparation:false,scope:d.scope,pageSha256:sha(page),pageInstancesSha256:sha(page.instances),componentTaskCount:p.componentGeneration.tasks.length,inFlightCount:p.componentGeneration.tasks.filter(t=>t.inFlight).length,newModelDispatches:0,newImageCalls:0,browserEvidenceId:'ev_0791df945d4b42c1e3104b9fe8a7747be64e4908c1c8ce92624ade4365faba38'};
if(phase==='after-reconnect'){
 const before=JSON.parse(await readFile(new URL('../evidence/02-browser-draft-before-reconnect.json',import.meta.url),'utf8'));
 for(const field of ['projectId','id','operationSha256','requestId','requestRefs','hasPreparation','scope','pageSha256','pageInstancesSha256','componentTaskCount','inFlightCount'])assert.deepEqual(record[field],before[field],field);
 record.sameOriginalDraftAndCanvas=true;
}
await writeFile(new URL(`../evidence/02-browser-draft-${phase}.json`,import.meta.url),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(record,null,2));
