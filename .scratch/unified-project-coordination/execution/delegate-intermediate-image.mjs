import {readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const destination=new URL('../evidence/07-intermediate-image-execution-grant.json',import.meta.url);
try{await access(destination);throw Error('已存在本请求领取结果；只核对原事务，不重新领取');}catch(e){if(e.code!=='ENOENT')throw e;}
const projectId='dc7daf79-1057-486a-8633-ed49b722933c',threadId='01a1b40e-a7d4-7b20-9b74-a8a631366c26',executorId='/root/runtime_teal_intermediate_image';
const call=await localApi(),current=await call(`/api/projects/${projectId}`);assert.equal(current.status,200);
const p=current.body,approvals=p.componentGeneration.intermediateApprovals;
assert.equal(approvals.length,1);const approval=approvals[0],task=p.componentGeneration.tasks.find(t=>t.approval.id===approval.id);
assert(task&&task.continuationKind==='alpha-intermediate'&&task.maxCalls===2&&!task.inFlight&&!task.initialized);
assert.equal(task.requestId,approval.requestId);assert.equal(task.predecessor.taskId,'ec08e808-5132-412f-a99a-0f32eaebd481');assert.equal(task.predecessor.lineageCallLimit,6);
assert(!p.componentImageCoordination.images.find(i=>i.id===task.imageCoordinationId).owner);
const requestId=task.requestId,taskId=task.id;
// 对应本主聊天真实spawn_agent返回；只转录同一次原结构，不扩造工具字段。
const delegation={tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:executorId},evidence:'主协调者真实以fork_turns="none"调用collaboration.spawn_agent创建runtime_teal_intermediate_image；该同次完整返回仅task_name:/root/runtime_teal_intermediate_image。初始消息限定本图新增批准、只读准备及等待原请求许可，不复用旧图片级协调者。'};
const session=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/editing-session.json','utf8'));
const claim=await call(`/api/projects/${projectId}/current-session/claim`,{...session,requestId});
assert.equal(claim.status,200);assert.equal(claim.body.claimGranted,true);assert(claim.body.handoff?.path);
const raw=await readFile(claim.body.handoff.path);assert.equal(createHash('sha256').update(raw).digest('hex'),claim.body.handoff.sha256);
const message=raw.toString('utf8'),envelope=JSON.parse(message.startsWith('LAYERSCENE_REQUEST_JSON\n')?message.slice('LAYERSCENE_REQUEST_JSON\n'.length):message);
assert.equal(envelope.requestId,requestId);assert.equal(envelope.targetThreadId,threadId);assert.equal(envelope.context.id,taskId);
const callback=new URL(envelope.callback.url);assert.equal(callback.origin,'http://127.0.0.1:4325');assert(callback.pathname.startsWith('/api/component-codex/'));
const response=await fetch(callback,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+envelope.callback.token},body:JSON.stringify({requestId,targetThreadId:threadId,status:'running',result:{operation:'execution-claim',taskId,coordinatorThreadId:threadId,executorId,forkTurns:'none',delegation}})});
const body=await response.json(),imageResponse=await call(`/api/projects/${projectId}/image-coordination/${task.imageCoordinationId}`),image=imageResponse.body;
const record={observedAt:new Date().toISOString(),projectId,approvalId:approval.id,requestId,taskId,imageCoordinationId:task.imageCoordinationId,executorId,handoff:{path:claim.body.handoff.path,sha256:claim.body.handoff.sha256},claimGranted:claim.body.claimGranted,delegation,httpStatus:response.status,application:{executionGranted:body.application?.executionGranted,status:body.application?.status,requestStatus:body.application?.requestStatus,message:body.application?.message},error:body.error,imageStatus:imageResponse.status,runId:image.owner?.runId,ownerState:image.owner?.state,taskPackage:image.taskPackage,workflowVersion:task.workflow.version,newImageCalls:0};
await writeFile(destination,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record,null,2));assert.equal(response.status,200);assert.equal(body.application?.executionGranted,true);
