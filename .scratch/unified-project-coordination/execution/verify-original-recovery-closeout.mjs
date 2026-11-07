import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const projectId='dc7daf79-1057-486a-8633-ed49b722933c',root=`.runtime/editor-projects/${projectId}`,evidence='.scratch/unified-project-coordination/evidence';
const json=async path=>JSON.parse(await readFile(path,'utf8')),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const p=await json(`${root}/project.json`),batch=p.componentBatchScheduling.batches.find(b=>b.id==='232b0755-3ad2-484f-b7ec-8031fef4cd63');
const originalImages=batch.members.map(member=>p.componentImageCoordination.images.find(image=>image.pageId===member.pageId&&image.listDigest===member.listDigest));
assert(originalImages.every(image=>image?.owner.state==='released'&&image.receipt.workflowEnded));
const members=originalImages.flatMap(image=>image.receipt.members),qualified=members.filter(m=>m.qualified),missing=members.filter(m=>!m.qualified);
assert.equal(members.length,4);assert.equal(qualified.length,3);assert.equal(missing.length,1);
const files=[];
for(const member of qualified){const actual=sha(await readFile(member.path));assert.equal(actual,member.sha256);files.push({requestId:member.requestId,versionId:member.versionId,sha256:actual});}
const amber=originalImages.find(image=>image.owner.executorId==='/root/runtime_amber_image');
assert.equal(amber.owner.runId,'64fdf845-a5ec-44a1-8b28-759dd261de37');
assert.equal(amber.receipt.members[0].attemptId,'e58ae37ccde24cda94bd840a78119e7d');
assert.equal(amber.receipt.members[0].sha256,'d491d95c5db32b14fb41ee77599871028a1b744929fe3914bbcb66cb1feb2738');
assert.equal(sha(await readFile(amber.receipt.members[0].rawResultPath)),'e0d9cba61771398a90c1d2a2751f7ba8285d821b24025e60af86a64cd6a45c26');
const continuation=p.taskContinuation.requests['component:6a29e251-1989-43e4-8290-dcb8353a7bc3'];
assert.equal(continuation.operationId,'7de61a87-e9d0-4c2f-9cf4-6c4fa9f3e204');assert(continuation.ownerContinuationGrantedAt);
const previous=await json(`${evidence}/09-before-final-reopen.json`);
for(const original of previous.facts.canvas.filter(page=>page.name!=='amber')){
 const page=p.pages.find(page=>page.id===original.id);assert.equal(sha(JSON.stringify(page.instances)),original.instancesSha256);
}
const rewardSha256=sha(await readFile('.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json'));
assert.equal(rewardSha256,'ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c');
const intervals=originalImages.map(image=>({imageId:image.id,owner:image.owner.executorId,startedAt:image.owner.startedAt??null,endedAt:image.owner.releasedAt}));
const events=intervals.filter(interval=>interval.startedAt).flatMap(interval=>[{at:Date.parse(interval.startedAt),change:1},{at:Date.parse(interval.endedAt),change:-1}]).sort((a,b)=>a.at-b.at||a.change-b.change);
assert(events.every(event=>Number.isFinite(event.at)));
let active=0,maximum=0;for(const event of events){active+=event.change;maximum=Math.max(maximum,active);}assert.equal(maximum,2);assert.equal(active,0);
const teal=intervals.find(i=>i.owner==='/root/runtime_teal_image'),teal2=intervals.find(i=>i.owner==='/root/runtime_teal2_image');assert(Date.parse(teal.endedAt)<Date.parse(teal2.startedAt));
const amberTiming=await json(`${evidence}/amber-runtime/native-tool-timing.json`),teal2Timing=await json(`${evidence}/teal2-runtime/native-tool-timing.json`);
assert(amberTiming.completedAtMs<teal2Timing.started_at_ms);
const record={observedAt:new Date().toISOString(),projectId,revision:p.revision,batchId:batch.id,confirmation:batch.confirmation,summary:{workflowEnded:true,allQualified:false,qualifiedCount:3,total:4,missing:missing.map(m=>({componentId:m.componentId,requestId:m.requestId,status:m.status})),originalSampleActualImageCalls:4,originalSampleCallLimit:7,unconsumedCalls:3,unconsumedReason:'amber direct合格即停；不挪用额度'},originalOwners:intervals,concurrency:{maximumImageWorkflows:maximum,sameSeriesOrdered:true,actualImageToolCallsOverlap:false,toolGapMs:teal2Timing.started_at_ms-amberTiming.completedAtMs,scope:'原图片级工作区间真实重叠；原生图片工具没有同时等待，不将工作区间冒称后端生图并发'},recovery:{operationId:continuation.operationId,ownerContinuationGrantedAt:continuation.ownerContinuationGrantedAt,owner:amber.owner.executorId,runId:amber.owner.runId,ownerReleasedAt:amber.owner.releasedAt,attemptId:amber.receipt.members[0].attemptId,scope:'真实宿主重开、用户一次继续、原owner官方恢复、原候选审核与原请求完成；通用发送曾明确拒绝，经原协作通道接续，审批范围校正另有原生授权证据',newImageCalls:0},qualifiedFiles:files,protection:{rewardSha256,oldUnaffectedPagesUnchanged:true,teal2OriginalDirectionCanvasInstances:0},browserEvidence:['05-browser-resumed-final-task-center.ax.txt','05-browser-resumed-final-task-center.jpg','05-browser-resumed-final-history.ax.txt','05-browser-resumed-final-canvas.jpg'],layoutScope:'图片合格与整屏布局审核分开；本原批次仍有teal/C01缺件及原方向替换，未宣称整套全部合格'};
await writeFile(`${evidence}/08-original-batch-final.json`,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record,null,2));
