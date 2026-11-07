import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {localApi} from './local-api.mjs';
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',pageId='e5854a74-ee3e-4d91-9400-8e43d22e2cd6',draftId='65ab5f3a-3ad4-4ceb-952b-f6f7e7aacac5';
const result=await call(`/api/projects/${projectId}/pending-drafts/${draftId}`);assert.equal(result.status,200);
const d=result.body.draft;assert.equal(d.stage,'submitted');assert.equal(d.requestId,'b838eaf5-b547-4688-bdb7-28951488de5e');assert.equal(result.body.request.status,'submitted');
assert.deepEqual(d.requestRefs.map(v=>v.requestId).sort(),['e6ed0aec-20e7-4a4b-bac5-82648a431ef9','f13a857c-9a50-49f8-96cf-6407dd303ca6'].sort());
assert.equal(d.operation.input.maxCalls,0);assert.deepEqual(d.submissionReceipt.batchIds,['1edc8fda-d44a-4ff5-a4d1-6b820ee7bf90']);
const project=JSON.parse(await readFile(`.runtime/editor-projects/${projectId}/project.json`,'utf8'));
const tasks=project.componentGeneration.tasks.filter(t=>t.pageId===pageId);assert.equal(tasks.length,2);
const baseline=JSON.parse(await readFile(new URL('../evidence/03-parent-receipt-verification.json',import.meta.url)));
const rawChecks=[];
for(const item of baseline.checked){
 const task=tasks.find(t=>t.requestId===item.requestId);assert.ok(task);assert.equal(task.attempt.attempt_id,item.attemptId);
 const file=await readFile(`.runtime/editor-projects/${projectId}/generation/${item.taskId}/returns/${item.attemptId}.json`);
 const sha=createHash('sha256').update(file).digest('hex');assert.equal(sha,item.rawResultSha256);rawChecks.push({requestId:item.requestId,attemptId:item.attemptId,originalRawSha256:sha});
}
const proof={observedAt:new Date().toISOString(),sourceHead:'16e0c040880f07a6b12e743b28c824de09ae8d27',projectId,pageId,draftId,stage:d.stage,intentRequestId:d.requestId,requestRefs:d.requestRefs,submissionReceipt:d.submissionReceipt,originalMemberCount:tasks.length,newCallsGranted:0,rawChecks,browserEvidence:['03-browser-zero-call-final.jpg','03-browser-original-members-verified.jpg'],browserResult:'原批次显示原两件质量失败/已保存终态、已用2次剩余0，原草稿核对列出两个原成员并返回原画布'};
await writeFile(new URL('../evidence/03-zero-call-browser-verification.json',import.meta.url),JSON.stringify(proof,null,2),{flag:'wx'});
console.log(JSON.stringify({status:'pass',originalMemberCount:tasks.length,newCallsGranted:0,draftId}));
