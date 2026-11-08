import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const action=process.argv[2];assert(['proposal','approve','start'].includes(action));
const attempt=process.argv[3];assert(attempt===undefined||action==='start'&&/^[2-9]\d*$/.test(attempt));
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',base=`/api/projects/${projectId}/fallback-successor`;
const root=new URL('../',import.meta.url),evidence=new URL('evidence/',root),hash=b=>createHash('sha256').update(b).digest('hex'),sha=v=>hash(JSON.stringify(v));
const human=JSON.parse(await readFile(new URL('samples/alpha-successor/approval.json',root),'utf8'));
assert.equal(hash(await readFile(human.proposal.path)),human.proposal.sha256);
assert.equal(human.component,'teal/C01');assert.equal(human.additionalCallLimit,3);
assert.deepEqual(human.phaseCallLimits,{direct:0,solid:1,alpha:2});
const predecessorTaskId='4d52ddce-87ab-401a-84f9-fb175b0e11a0';
const save=async(name,value)=>writeFile(new URL(name,evidence),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
let response,record={observedAt:new Date().toISOString(),action,projectId,predecessorTaskId,humanApprovalFile:'samples/alpha-successor/approval.json',proposalVersion:1,approvedProposalSha256:human.proposal.sha256,newImageCalls:0};
if(action==='proposal'){
 const list=await call(base);assert.equal(list.status,200);assert.equal(list.body.approvals.length,0);assert.equal(list.body.proposals.length,0);
 const p=(await call(`/api/projects/${projectId}`)).body,old=p.componentGeneration.tasks.find(t=>t.id===predecessorTaskId),image=p.componentImageCoordination.images.find(i=>i.id===old.imageCoordinationId);
 assert(!old.inFlight);assert.equal(image.owner.state,'released');assert.equal(image.receipt.workflowEnded,true);
 const baseline={observedAt:record.observedAt,projectId,predecessorTaskId,taskSha256:sha(old),imageId:image.id,imageSha256:sha(image),originalApprovalSha256:sha(old.approval),versions:p.versions.map(v=>({id:v.id,sha256:v.sha256})),rewardSha256:hash(await readFile('E:/LayerScene/.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json'))};
 await save('07-successor-predecessor-baseline.json',baseline);
 response=await call(base+'/proposal',{predecessorTaskId});
 if(response.status===200){const q=response.body;assert.equal(q.predecessorTaskId,predecessorTaskId);assert.equal(q.componentId,'C01');assert.equal(q.sourceSha256,'d5b925e03b979b677c88555e1b570c9c6f8390af1c294b65a01a2c578e12554d');assert.equal(q.listDigest,'faedd11b6d58a982e4dce7b061d833ae88cdb3336ae4ea281b7f34b139bebc1c');assert.equal(q.maxCalls,3);assert.deepEqual(q.phaseCallLimits,human.phaseCallLimits);assert.equal(q.lineageCallLimit,4);record={...record,proposalId:q.id,digest:q.digest,pageId:q.pageId,componentId:q.componentId,sourceSha256:q.sourceSha256,listDigest:q.listDigest,maxCalls:q.maxCalls,phaseCallLimits:q.phaseCallLimits,originalBudget:q.originalBudget,lineageCallLimit:q.lineageCallLimit,stopCondition:q.stopCondition};}
}else if(action==='approve'){
 const q=JSON.parse(await readFile(new URL('07-successor-proposal.json',evidence),'utf8'));assert.equal(q.status,200);
 const approvalEvidence=`实际用户已于${human.approvedAt}批准专项proposal.md版本1（SHA-256 ${human.proposal.sha256}）。原生记录第${human.source.line}行SHA-256 ${human.source.rawLineSha256}。批准原文：${human.actualUserMessage}。本次只把同一teal/C01原源图/清单/身份/质量口径映射到软件独立批准：direct0，solid1，alpha2，新增最多3、谱系最多4；不重跑direct，不移用其他额度，原契约账本只读，合格即停、未知/保存失败不重生，每alpha全新隔离。`;
 response=await call(base+'/approve',{proposalId:q.proposalId,digest:q.digest,actor:'user',evidence:approvalEvidence});
 if(response.status===200){const a=response.body;assert.equal(a.maxCalls,3);assert.equal(a.predecessorTaskId,predecessorTaskId);record={...record,proposalId:a.proposalId,approvalId:a.id,requestId:a.requestId,maxCalls:a.maxCalls,memberBudgets:a.memberBudgets,stopCondition:a.stopCondition,evidenceSha256:hash(approvalEvidence),nativeApprovedAt:human.approvedAt};}
}else{
 const a=JSON.parse(await readFile(new URL('07-successor-approve.json',evidence),'utf8'));assert.equal(a.status,200);
 response=await call(base+'/start',{approvalId:a.approvalId});
 if(response.status===200){const r=response.body.request,p=response.body.project,t=p.componentGeneration.tasks.find(t=>t.approval.id===a.approvalId);assert.equal(r.requestId,a.requestId);assert.equal(r.targetThreadId,human.threadId);record={...record,approvalId:a.approvalId,requestId:r.requestId,targetThreadId:r.targetThreadId,requestStatus:r.status,taskId:t.id,imageCoordinationId:t.imageCoordinationId,workflowVersion:t.workflow.version,dispatchGranted:false};}
}
record.status=response.status;if(response.status!==200)record.error=response.body.error??response.body.message;
await save(`07-successor-${action}${attempt?'-'+attempt:''}.json`,record);console.log(JSON.stringify(record,null,2));assert.equal(response.status,200);
