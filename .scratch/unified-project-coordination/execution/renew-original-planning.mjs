import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const [action,revision]=process.argv.slice(2);
assert(['begin','complete'].includes(action)&&/^\d+$/.test(revision??''));
const projectId='dc7daf79-1057-486a-8633-ed49b722933c',operationId='upc-real-planning-01',threadId='01a1b40e-a7d4-7b20-9b74-a8a631366c26';
const call=await localApi();
const r=await call(`/api/projects/${projectId}/current-session/renew-${action}`,{confirmed:true,operationId,...(action==='complete'?{threadId}:{})});
assert.equal(r.status,200);
const o=r.body.operation;
assert.equal(o.operationId,operationId);
assert.equal(o.role,'planning');
assert.equal(o.binding.id,'de894f41-b020-475b-bd71-8a71dbcdaf3b');
assert.equal(o.session.sessionId,'42febbad-8a9e-4ca0-b712-546cec95a6fb');
if(action==='complete'){assert.equal(o.state,'ready');assert.equal(o.expired,false);}
const record={observedAt:new Date().toISOString(),status:r.status,operationId,projectId,role:o.role,state:o.state,expired:o.expired,expiresAt:o.expiresAt,bindingId:o.binding.id,sessionId:o.session.sessionId,threadId:o.binding.threadId,...(action==='begin'?{challenge:o.challenge,instructions:r.body.instructions}:{}),scope:'同一工程主聊天的原planning绑定和session原生续期；原请求、批准及预算保持，图片调用0。'};
await writeFile(new URL(`../evidence/02-planning-renew${revision}-${action}.json`,import.meta.url),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(record,null,2));
