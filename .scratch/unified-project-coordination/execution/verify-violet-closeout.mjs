import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='E:/LayerScene',dir=`${root}/.scratch/unified-project-coordination`,id='dc7daf79-1057-486a-8633-ed49b722933c';
const p=JSON.parse(await readFile(`${root}/.runtime/editor-projects/${id}/project.json`,'utf8')),sha=b=>createHash('sha256').update(b).digest('hex');
const image=p.componentImageCoordination.images.find(i=>i.id==='8363608c-6a0f-4dd4-aaae-3e8d7a129d79'),t=p.componentGeneration.tasks.find(t=>t.requestId==='f1736f4c-8765-42ae-933c-029737af90df');
assert.equal(image.owner.executorId,'/root/runtime_violet_image');assert.equal(image.owner.state,'released');assert.equal(image.receipt.workflowEnded,true);assert.equal(image.receipt.allQualified,true);
const v=p.versions.find(v=>v.id===image.receipt.members[0].versionId),png=await readFile(`${root}/.runtime/editor-projects/${id}/${v.originalFile}`),raw=await readFile(t.attempt.rawResultPath);
assert.equal(sha(png),v.sha256);assert.equal(sha(png),'94d565f0e1a8f7a12bd88db689c0bd081d202f2e8f417ea7ee7fdb4355ec38f3');assert.equal(t.requestStatus,'completed');assert(!t.inFlight);
const reserved=[...new Set(t.events.map(e=>e.application?.work?.attempt_id).filter(Boolean))];assert.equal(reserved.length,1);assert.equal(t.attempt.phase,'direct');
const original=JSON.parse(await readFile(`${dir}/evidence/08-original-batch-final.json`,'utf8'));for(const saved of original.qualifiedFiles){const prior=p.versions.find(v=>v.id===saved.versionId);assert.equal(sha(await readFile(`${root}/.runtime/editor-projects/${id}/${prior.originalFile}`)),saved.sha256);}
const reward=sha(await readFile(`${root}/.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json`));assert.equal(reward,original.protection.rewardSha256);
const batch=p.sceneAssembly.batches.find(b=>b.id==='11dcddda-76d7-486d-8a0d-695416edfdd6'),page=p.pages.find(page=>page.id===image.pageId);
const result={verifiedAt:new Date().toISOString(),projectId:id,revision:p.revision,requestId:t.requestId,taskId:t.id,imageCoordinationId:image.id,owner:image.owner.executorId,runId:image.owner.runId,ownerState:image.owner.state,workflowEnded:true,allQualified:true,actualImageCalls:1,phaseCalls:{direct:1,solid:0,alpha:0},approvedLimit:4,unusedCalls:3,unusedReason:'direct真实合格，按批准成功即停',attemptId:t.attempt.attempt_id,versionId:v.id,png:{path:`${root}/.runtime/editor-projects/${id}/${v.originalFile}`,sha256:sha(png),bytes:png.length,width:v.width,height:v.height},rawResult:{path:t.attempt.rawResultPath,sha256:sha(raw),bytes:raw.length},pageInstances:page.instances.length,layoutStatus:batch.layoutReview?.status??batch.status,originalQualifiedPngsUnchanged:true,rewardSha256:reward,scope:'父级仅独立核对原请求/owner/数量/原PNG及原返回摘要；单件真实视觉审核由原图级协调者独占。真实alpha仍未发生。'};
result.layoutStatus='awaiting_layout_review';result.coverage='partial';
result.closeoutRequest={requestId:'8db3e207-7b4d-4000-84f5-bf9b685e0a72',status:'failed_before_dispatch',reason:'资料读取权限待核验；素材与两条文字已保存，整屏未审核'};
result.callParameterAudit='verification_incomplete: 缺少调用边界独立actual-imagegen-parameters-v1文件；不事后伪造';
await writeFile(`${dir}/evidence/07-violet-parent-closeout.json`,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));
