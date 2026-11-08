import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const phase=process.argv[2];assert(['before-terminal','after-terminal'].includes(phase));
const root=new URL('../',import.meta.url),evidence=new URL('evidence/',root),sha=x=>createHash('sha256').update(x).digest('hex'),jsonsha=x=>sha(JSON.stringify(x));
const baseline=JSON.parse(await readFile(new URL('07-successor-predecessor-baseline.json',evidence),'utf8'));
const receiptPath=new URL('successor-runtime/teal-31f05e17/runtime-audit-receipt.json',evidence);
const receiptBytes=await readFile(receiptPath),receipt=JSON.parse(receiptBytes);
const fileChecks=[];
for(const a of receipt.attempts){
 for(const [path,expected] of [[a.actualParametersPath,a.actualParametersFileSha256],[a.rawResultPath,a.rawResultFileSha256],[a.originalPngPath,a.imageSha256],[a.candidatePngPath,a.imageSha256],[a.reviewPath,a.reviewFileSha256],...(a.alphaReceiptPath?[[a.alphaReceiptPath,a.alphaReceiptSha256]]:[])]){
  const actual=sha(await readFile(path));assert.equal(actual,expected);fileChecks.push({path,sha256:actual});
 }
}
const call=await localApi(),p=(await call(`/api/projects/${baseline.projectId}`)).body;
const old=p.componentGeneration.tasks.find(t=>t.id===baseline.predecessorTaskId),oldImage=p.componentImageCoordination.images.find(i=>i.id===baseline.imageId);
assert.equal(jsonsha(old),baseline.taskSha256);assert.equal(jsonsha(oldImage),baseline.imageSha256);assert.equal(jsonsha(old.approval),baseline.originalApprovalSha256);
const versions=[];
for(const v of baseline.versions){assert.equal(p.versions.find(x=>x.id===v.id)?.sha256,v.sha256);const actual=sha(await readFile(`E:/LayerScene/.runtime/editor-projects/${baseline.projectId}/assets/${v.id}.png`));assert.equal(actual,v.sha256);versions.push({...v,bytesVerified:true});}
const rewardSha256=sha(await readFile('E:/LayerScene/.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json'));assert.equal(rewardSha256,baseline.rewardSha256);
const task=p.componentGeneration.tasks.find(t=>t.id===receipt.taskId),image=p.componentImageCoordination.images.find(i=>i.id===receipt.imageCoordinationId);
assert.equal(task.requestId,receipt.requestId);assert.equal(image.owner.runId,receipt.runId);assert.equal(task.maxCalls,3);assert.equal(receipt.actualCalls,3);assert.equal(receipt.attempts.filter(a=>a.stage==='alpha').length,2);
const output={capturedAt:new Date().toISOString(),phase,projectId:p.id,receiptSha256:sha(receiptBytes),fileChecks,predecessor:{taskSha256:jsonsha(old),imageSha256:jsonsha(oldImage),approvalSha256:jsonsha(old.approval),unchanged:true},originalQualifiedVersions:versions,rewardSha256,successor:{taskId:task.id,requestId:task.requestId,imageId:image.id,requestStatus:task.requestStatus,status:task.status,inFlight:!!task.inFlight,ownerState:image.owner.state,runId:image.owner.runId,workflowEnded:!!image.receipt?.workflowEnded,actualCalls:receipt.actualCalls,maxCalls:task.maxCalls,qualifiedTransparentCount:receipt.qualifiedTransparentCount,missing:receipt.missing},scope:'父级只读核对原材料、归属、预算及原返回字节；单件视觉审核由原图片级协调者负责，本检查未重新审核或调用图片。'};
if(phase==='after-terminal'){assert.equal(output.successor.ownerState,'released');assert.equal(output.successor.workflowEnded,true);assert.equal(output.successor.inFlight,false);}
await writeFile(new URL(`07-successor-${phase}-preservation.json`,evidence),JSON.stringify(output,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({phase,verifiedFiles:fileChecks.length,successor:output.successor,predecessorUnchanged:true,originalQualifiedVersions:versions.length,rewardUnchanged:true}));
