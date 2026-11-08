import {readFile,writeFile,access} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
import {createWorkflowRuntime} from '../../../src/editor/component-runtime.js';
const action=process.argv[2];assert(['prepare','claim','inspect'].includes(action));
const destination=new URL(`../evidence/07-intermediate-host-${action}.json`,import.meta.url);
try{await access(destination);throw Error('已有该诊断操作证据，先核对原请求');}catch(e){if(e.code!=='ENOENT')throw e;}
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',base=`/api/projects/${projectId}`;
let r,record={observedAt:new Date().toISOString(),action,projectId,newImageCalls:0};
if(action==='prepare'){
 const p=(await call(base)).body,t=p.componentGeneration.tasks.find(t=>t.id==='ec08e808-5132-412f-a99a-0f32eaebd481');
 assert(t&&!t.inFlight);const workflow=await createWorkflowRuntime().requireWorkflowVersion('black-white-pair-ui-assets-2026-11-08-alpha-intermediate');
 r=await call(base+'/conversations/diagnostics',{role:'editing',confirmed:true,operationId:'upc-intermediate-files-20261108',context:{kind:'component-generation',pageId:t.pageId,workflow,source:t.source,references:t.references}});
 record.operation=r.body.operation;
}else{
 const prepared=JSON.parse(await readFile(new URL('../evidence/07-intermediate-host-prepare.json',import.meta.url),'utf8')),operationId=prepared.operation.operationId;
 if(action==='claim'){
  const session=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/editing-session.json','utf8'));
  r=await call(base+'/current-session/claim',{...session,requestId:operationId});
  record={...record,requestId:operationId,claimGranted:r.body.claimGranted,handoff:r.body.handoff,instructions:r.body.instructions};
 }else{r=await call(base+'/conversations/diagnostics/'+operationId);record.operation=r.body.operation;}
}
record.status=r.status;if(r.status!==200)record.error=r.body.error;
await writeFile(destination,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record,null,2));assert.equal(r.status,200);
