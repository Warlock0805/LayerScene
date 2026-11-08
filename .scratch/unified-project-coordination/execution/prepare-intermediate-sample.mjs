import {readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const action=process.argv[2];assert(['proposal','approve','start'].includes(action));
const root=new URL('../',import.meta.url),evidence=new URL('evidence/',root);
const destination=new URL(`07-intermediate-${action}.json`,evidence);
try{await access(destination);throw Error('已有原操作证据，请先核对同一原请求');}catch(e){if(e.code!=='ENOENT')throw e;}
const hash=b=>createHash('sha256').update(b).digest('hex');
const human=JSON.parse(await readFile(new URL('samples/alpha-intermediate/approval.json',root),'utf8'));
assert.equal(hash(await readFile(human.proposal.path)),human.proposal.sha256);
assert.equal(human.additionalCallLimit,2);assert.equal(human.historicalCalls,4);assert.equal(human.lineageCallLimit,6);
assert.deepEqual(human.phaseCallLimits,{direct:0,solid:0,alpha:2});
const gate=JSON.parse(await readFile(new URL('07-intermediate-software-gate.json',evidence),'utf8'));
assert.equal(gate.ready,true);assert.equal(gate.specFindings,0);assert.equal(gate.standardsFindings,0);
assert.equal(gate.newImageCalls,0);assert.equal(gate.workflowFingerprint,'bf5cea194aff54cdd81131eb0aaa01e678dd85066f367ab6648526c234217b54');
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',base=`/api/projects/${projectId}/alpha-intermediate`;
let response,record={observedAt:new Date().toISOString(),projectId,action,predecessorTaskId:human.predecessorTaskId,humanApprovalFile:'samples/alpha-intermediate/approval.json',approvedProposalSha256:human.proposal.sha256,newImageCalls:0};
if(action==='proposal'){
 const list=await call(base);assert.equal(list.status,200);assert.equal(list.body.approvals.length,0);assert.equal(list.body.proposals.length,0);
 response=await call(base+'/proposal',{predecessorTaskId:human.predecessorTaskId});
 if(response.status===200){const q=response.body;assert.equal(q.componentId,'C01');assert.equal(q.maxCalls,2);assert.deepEqual(q.phaseCallLimits,human.phaseCallLimits);assert.equal(q.lineageCallLimit,6);assert.equal(q.snapshot.authority.intermediate.candidate_sha256,human.qualifiedSolidSha256);assert.equal(q.snapshot.authority.intermediate.attempt_id,human.qualifiedSolidAttemptId);record={...record,proposalId:q.id,digest:q.digest,pageId:q.pageId,componentId:q.componentId,sourceSha256:q.sourceSha256,listDigest:q.listDigest,maxCalls:q.maxCalls,phaseCallLimits:q.phaseCallLimits,historicalBudgets:q.historicalBudgets,originalBudget:q.originalBudget,lineageCallLimit:q.lineageCallLimit,solidSha256:human.qualifiedSolidSha256,stopCondition:q.stopCondition};}
}else if(action==='approve'){
 const q=JSON.parse(await readFile(new URL('07-intermediate-proposal.json',evidence),'utf8'));assert.equal(q.status,200);
 const approvalEvidence=`实际用户于${human.approvedAt}批准冻结proposal.md版本1，SHA-256 ${human.proposal.sha256}；原生消息第${human.source.line}行，SHA-256 ${human.source.rawLineSha256}。批准原文：${human.actualUserMessage}。本次独立批准仅用于teal/C01合格solid ${human.qualifiedSolidSha256}的透明续作；direct0/solid0/alpha最多2，历史4不改、累计最多6；合格即停，真实内容失败才第二次，每次全新隔离；未知、保存失败、漂移、暂停或方向替换停止新增，原记录与其他额度独立。`;
 response=await call(base+'/approve',{proposalId:q.proposalId,digest:q.digest,actor:'user',evidence:approvalEvidence});
 if(response.status===200){const a=response.body;assert.equal(a.maxCalls,2);assert.equal(a.continuationKind,'alpha-intermediate');assert.equal(a.predecessorTaskId,human.predecessorTaskId);record={...record,proposalId:a.proposalId,approvalId:a.id,requestId:a.requestId,maxCalls:a.maxCalls,memberBudgets:a.memberBudgets,stopCondition:a.stopCondition,evidenceSha256:hash(approvalEvidence),nativeApprovedAt:human.approvedAt};}
}else{
 const a=JSON.parse(await readFile(new URL('07-intermediate-approve.json',evidence),'utf8'));assert.equal(a.status,200);
 response=await call(base+'/start',{approvalId:a.approvalId});
 if(response.status===200){const r=response.body.request,p=response.body.project,t=p.componentGeneration.tasks.find(t=>t.approval.id===a.approvalId);assert.equal(r.requestId,a.requestId);assert.equal(r.targetThreadId,human.threadId);assert.equal(t.workflow.version,'black-white-pair-ui-assets-2026-11-08-alpha-intermediate');record={...record,approvalId:a.approvalId,requestId:r.requestId,targetThreadId:r.targetThreadId,requestStatus:r.status,taskId:t.id,imageCoordinationId:t.imageCoordinationId,workflowVersion:t.workflow.version,dispatchGranted:false};}
}
record.status=response.status;if(response.status!==200)record.error=response.body.error??response.body.message;
await writeFile(destination,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record,null,2));assert.equal(response.status,200);
