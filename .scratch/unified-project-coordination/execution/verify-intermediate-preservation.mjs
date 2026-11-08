import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const phase=process.argv[2];assert(['before','after'].includes(phase));
const root=new URL('../',import.meta.url),evidence=new URL('evidence/',root),sha=x=>createHash('sha256').update(x).digest('hex'),jsonsha=x=>sha(JSON.stringify(x));
const approval=JSON.parse(await readFile(new URL('samples/alpha-intermediate/approval.json',root),'utf8'));
assert.equal(sha(await readFile(approval.proposal.path)),approval.proposal.sha256);assert.equal(approval.additionalCallLimit,2);assert.equal(approval.lineageCallLimit,6);
const original=JSON.parse(await readFile(new URL('07-successor-predecessor-baseline.json',evidence),'utf8'));
const audit=JSON.parse(await readFile(new URL('successor-runtime/teal-31f05e17/runtime-audit-receipt.json',evidence),'utf8'));
const files=[];
for(const a of audit.attempts)for(const [path,expected] of [[a.actualParametersPath,a.actualParametersFileSha256],[a.rawResultPath,a.rawResultFileSha256],[a.originalPngPath,a.imageSha256],[a.candidatePngPath,a.imageSha256],[a.reviewPath,a.reviewFileSha256],...(a.alphaReceiptPath?[[a.alphaReceiptPath,a.alphaReceiptSha256]]:[])]){const actual=sha(await readFile(path));assert.equal(actual,expected);files.push({path,sha256:actual});}
const call=await localApi(),response=await call(`/api/projects/${original.projectId}`);assert.equal(response.status,200);const p=response.body;
const tasks=[original.predecessorTaskId,approval.predecessorTaskId].map(id=>{const t=p.componentGeneration.tasks.find(t=>t.id===id),image=p.componentImageCoordination.images.find(i=>i.id===t.imageCoordinationId);assert.equal(t.requestStatus,'failed');assert.equal(image.owner.state,'released');assert.equal(image.receipt.workflowEnded,true);assert(!t.inFlight);return {id:t.id,requestId:t.requestId,imageId:image.id,taskSha256:jsonsha(t),imageSha256:jsonsha(image),approvalSha256:jsonsha(t.approval),status:t.status,requestStatus:t.requestStatus,maxCalls:t.maxCalls};});
assert.equal(tasks[0].taskSha256,original.taskSha256);assert.equal(tasks[0].imageSha256,original.imageSha256);assert.equal(tasks[0].approvalSha256,original.originalApprovalSha256);
const versions=[];for(const v of original.versions){assert.equal(p.versions.find(x=>x.id===v.id)?.sha256,v.sha256);assert.equal(sha(await readFile(`E:/LayerScene/.runtime/editor-projects/${p.id}/assets/${v.id}.png`)),v.sha256);versions.push(v);}
const rewardSha256=sha(await readFile('E:/LayerScene/.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json'));assert.equal(rewardSha256,original.rewardSha256);
const solid=audit.attempts.find(a=>a.stage==='solid');assert.equal(solid.attemptId,approval.qualifiedSolidAttemptId);assert.equal(solid.imageSha256,approval.qualifiedSolidSha256);
const record={capturedAt:new Date().toISOString(),phase,projectId:p.id,revision:p.revision,approvalFile:'samples/alpha-intermediate/approval.json',proposalSha256:approval.proposal.sha256,historicalCalls:4,newCallLimit:2,lineageCallLimit:6,tasks,files,originalQualifiedVersions:versions,qualifiedSolid:{attemptId:solid.attemptId,path:solid.candidatePngPath,sha256:solid.imageSha256,reviewSha256:solid.reviewFileSha256},rewardSha256,pages:p.pages.map(page=>({id:page.id,sha256:jsonsha(page),ordinaryTextsSha256:jsonsha(page.instances.filter(i=>i.type==='text'))})),scope:'只读核对原材料及两代已结束执行，不保存凭据、锁对象或完整工程，不分配图片许可。'};
if(phase==='after'){
 const before=JSON.parse(await readFile(new URL('07-intermediate-before-preservation.json',evidence),'utf8'));for(const key of ['tasks','files','originalQualifiedVersions','qualifiedSolid','rewardSha256'])assert.deepEqual(record[key],before[key],key);
 const objects=JSON.parse(await readFile(new URL('07-intermediate-existing-page-objects.json',evidence),'utf8'));
 for(const page of objects.pages)for(const item of page.instances){const current=p.pages.find(x=>x.id===page.id)?.instances.find(x=>x.id===item.id);assert(current,'既有对象缺失');assert.equal(jsonsha(current),item.sha256,'既有对象内容或布局变化');}
 for(const version of objects.versions)assert.equal(jsonsha(p.versions.find(v=>v.id===version.id)),version.metadataSha256,'既有版本元数据变化');
 record.existingObjectsPreserved=objects.pages.reduce((n,page)=>n+page.instances.length,0);record.existingVersionMetadataPreserved=objects.versions.length;
}
await writeFile(new URL(`07-intermediate-${phase}-preservation.json`,evidence),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({phase,projectId:p.id,revision:p.revision,originalTaskCount:tasks.length,originalFiles:files.length,originalVersions:versions.length,qualifiedSolidSha256:solid.imageSha256,historicalCalls:4,newLimit:2,lineageLimit:6,rewardUnchanged:true}));
