import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {createLocalCodexIdentity} from '../../../src/editor/local-codex-identity.js';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3';
const c=JSON.parse(await readFile(new URL('./zero-current-connection.json',import.meta.url),'utf8'));
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function get(path){const r=await fetch(origin+path,{headers:{'X-LayerScene-Token':token}});if(!r.ok)throw Error(r.status);return r.json();}
const p=await get('/api/projects/'+projectId),state=await get('/api/projects/'+projectId+'/manual-binding');
const binding=p.conversationBindings?.planning?.current;
if(!state.bound||state.operation?.id!==c.operationId||binding?.threadId!=='01a1b06c-1215-7082-9442-44e015500196')throw Error('真实绑定尚未吻合');
const order=JSON.parse(await readFile(c.orderPath,'utf8'));
const verifier=createLocalCodexIdentity({codexHome:join(homedir(),'.codex')});
const proof=await verifier.verifyIdentity({proof:{threadId:binding.threadId,projectId:binding.projectId},challenge:{operationId:c.operationId,digest:c.digest,createdAt:order.createdAt,expiresAt:order.expiresAt}});
if(!proof||proof.threadId!==binding.threadId)throw Error('未独立核对到原生收件证据');
const result={at:new Date().toISOString(),projectId,revision:p.revision,bound:state.bound,operationId:c.operationId,state:state.operation.state,binding,identityEvidence:proof.nativeEvidence,deliverySource:'开发代理依据用户直接批准经正式队列发送，不是人类亲手输入',imageCalls:0,scope:'仅首次身份准备，不代表两个 PNG 与文字的批次成果回流已完成'};
await writeFile(new URL('./zero-binding-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
