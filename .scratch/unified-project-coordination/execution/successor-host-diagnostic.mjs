import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const action=process.argv[2];assert(['prepare','claim','inspect'].includes(action));
const workflowScope=process.argv[3]==='workflow';assert(process.argv[3]===undefined||workflowScope);
const call=await localApi(),id='dc7daf79-1057-486a-8633-ed49b722933c',base=`/api/projects/${id}`,evidence=new URL('../evidence/',import.meta.url);
let r,record={observedAt:new Date().toISOString(),action,projectId:id,newImageCalls:0};
if(action==='prepare'){
 let context={kind:'component-generation',pageId:'e5854a74-ee3e-4d91-9400-8e43d22e2cd6'};
 if(workflowScope){const p=(await call(base)).body,t=p.componentGeneration.tasks.find(t=>t.approval.id==='5fc203e7-0f10-4cf4-853e-5b22dc322083');assert(t&&!t.request&&!t.inFlight&&t.preparation.state==='preparing');context={...context,workflow:t.workflow,source:t.source,references:t.references};}
 r=await call(base+'/conversations/diagnostics',{role:'editing',confirmed:true,operationId:workflowScope?'upc-successor-workflow-files-20261108':'upc-successor-files-20261108',context});
 record.operation=r.body.operation;
}else{
 const prepared=JSON.parse(await readFile(new URL(`07-successor-host-${workflowScope?'workflow-':''}prepare.json`,evidence),'utf8'));
 const operationId=prepared.operation.operationId;
 if(action==='claim'){
  const session=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/editing-session.json','utf8'));
  r=await call(base+'/current-session/claim',{...session,requestId:operationId});
  record={...record,requestId:operationId,claimGranted:r.body.claimGranted,handoff:r.body.handoff,instructions:r.body.instructions};
 }else{r=await call(base+'/conversations/diagnostics/'+operationId);record.operation=r.body.operation;}
}
record.status=r.status;if(r.status!==200)record.error=r.body.error;
await writeFile(new URL(`07-successor-host-${workflowScope?'workflow-':''}${action}.json`,evidence),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(record,null,2));assert.equal(r.status,200);
