import {readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';

const action=process.argv[2];assert(['status-before','claim','execution-claim','status-after'].includes(action));
const evidence=new URL('../evidence/',import.meta.url),output=new URL(`07-alpha-single-delegation-${action}.json`,evidence);
try{await access(output);throw Error('原步骤已有回执，仅核对原事务');}catch(error){if(error.code!=='ENOENT')throw error;}
const gate=JSON.parse(await readFile(new URL('07-alpha-single-software-gate.json',evidence),'utf8'));assert.equal(gate.ready,true);assert.equal(gate.specFindings,0);assert.equal(gate.standardsFindings,0);
const projectId='dc7daf79-1057-486a-8633-ed49b722933c',targetThreadId='01a1b40e-a7d4-7b20-9b74-a8a631366c26',executorId='/root/runtime_teal_single_image';
const call=await localApi(),current=await call(`/api/projects/${projectId}`);assert.equal(current.status,200);
const tasks=current.body.componentGeneration.tasks.filter(t=>t.continuationKind==='alpha-single');assert.equal(tasks.length,1);
const task=tasks[0],requestId=task.requestId;assert.equal(task.maxCalls,1);assert.equal(task.predecessor.taskId,'f3d3e0ec-0705-4ab4-ab3e-60b8961efc5c');assert.equal(task.predecessor.lineageCallLimit,7);
const session=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/editing-session.json','utf8'));assert.equal(session.operationId,'upc-real-editing-01');assert.equal(typeof session.sessionToken,'string');
const role='editing',origin='http://127.0.0.1:4325',base=`/api/projects/${projectId}/current-session`,headers={Authorization:'Bearer '+session.sessionToken};
const query=new URLSearchParams({operationId:session.operationId,role,requestId});
const statusResponse=await fetch(origin+base+'/request-status?'+query,{headers,redirect:'error'}),status=await statusResponse.json();assert.equal(statusResponse.status,200);assert.equal(status.requestId,requestId);assert.deepEqual(Object.keys(status).sort(),['sessionId','requestId','claimed','claimable','status'].sort());
const record={observedAt:new Date().toISOString(),action,projectId,requestId,taskId:task.id,imageCoordinationId:task.imageCoordinationId,executorId,statusHttp:statusResponse.status,status,newImageCalls:0};
if(action==='status-before'){assert.equal(status.claimable,true);assert.equal(status.claimed,false);}
else if(action==='claim'){
 assert.equal(status.claimable,true,'当前只读状态未允许领取');assert.equal(status.claimed,false);
 await writeFile(new URL('07-alpha-single-delegation-claim-intent.json',evidence),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
 const response=await fetch(origin+base+'/claim',{method:'POST',redirect:'error',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({operationId:session.operationId,role,requestId})});
 const result=await response.json();record.httpStatus=response.status;record.claimGranted=result.claimGranted;
 if(result.claimGranted===true){const raw=await readFile(result.handoff.path);assert.equal(createHash('sha256').update(raw).digest('hex'),result.handoff.sha256);record.handoff=result.handoff;}
 await writeFile(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record,null,2));assert.equal(response.status,200);assert.equal(result.claimGranted,true);process.exit(0);
}else if(action==='execution-claim'){
 assert.equal(status.claimed,true);assert.equal(status.claimable,false);assert(!task.initialized&&!task.inFlight&&!task.attempt);
 const claimed=JSON.parse(await readFile(new URL('07-alpha-single-delegation-claim.json',evidence),'utf8'));assert.equal(claimed.requestId,requestId);assert.equal(claimed.claimGranted,true);
 const raw=await readFile(claimed.handoff.path);assert.equal(createHash('sha256').update(raw).digest('hex'),claimed.handoff.sha256);
 const text=raw.toString('utf8'),envelope=JSON.parse(text.startsWith('LAYERSCENE_REQUEST_JSON\n')?text.slice('LAYERSCENE_REQUEST_JSON\n'.length):text);
 assert.equal(envelope.requestId,requestId);assert.equal(envelope.targetThreadId,targetThreadId);assert.equal(envelope.context.id,task.id);
 const callback=new URL(envelope.callback.url);assert.equal(callback.origin,origin);assert(callback.pathname.startsWith('/api/component-codex/'));
 const delegation={tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:executorId},evidence:'本主聊天真实以fork_turns="none"调用collaboration.spawn_agent创建runtime_teal_single_image；同次原始工具返回为{"task_name":"/root/runtime_teal_single_image"}。初始消息仅授权只读准备，已报告ready；本次取得原请求直接executionGranted前未执行图片操作。'};
 const image=current.body.componentImageCoordination.images.find(i=>i.id===task.imageCoordinationId);assert(!image.owner,'已有owner，保留原身份核对');
 await writeFile(new URL('07-alpha-single-delegation-execution-intent.json',evidence),JSON.stringify({...record,delegation},null,2)+'\n',{flag:'wx'});
 const response=await fetch(callback,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+envelope.callback.token},body:JSON.stringify({requestId,targetThreadId,status:'running',result:{operation:'execution-claim',taskId:task.id,coordinatorThreadId:targetThreadId,executorId,forkTurns:'none',delegation}})});
 const result=await response.json(),fresh=await call(`/api/projects/${projectId}/image-coordination/${task.imageCoordinationId}`);assert.equal(fresh.status,200);
 Object.assign(record,{httpStatus:response.status,executionGranted:result.application?.executionGranted,application:{status:result.application?.status,requestStatus:result.application?.requestStatus,message:result.application?.message},handoff:claimed.handoff,delegation,runId:fresh.body.owner?.runId,ownerState:fresh.body.owner?.state,taskPackage:fresh.body.taskPackage,workflowVersion:task.workflow.version});
 assert(!JSON.stringify(record).includes(envelope.callback.token));
 await writeFile(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({httpStatus:response.status,executionGranted:record.executionGranted,taskId:task.id,requestId,executorId,runId:record.runId,handoff:record.handoff,newImageCalls:0},null,2));assert.equal(response.status,200);assert.equal(record.executionGranted,true);process.exit(0);
}else{assert.equal(status.claimed,true);assert.equal(status.claimable,false);}
await writeFile(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record,null,2));
