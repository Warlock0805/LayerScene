import {readFile,writeFile,access} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';

const label=process.argv[2];assert(/^[a-z][a-z0-9-]{0,64}$/.test(label??''));
const target=new URL(`../evidence/07-alpha-single-state-${label}.json`,import.meta.url);
try{await access(target);throw Error('已有本次状态证据，使用原记录核对');}catch(error){if(error.code!=='ENOENT')throw error;}
const human=JSON.parse(await readFile(new URL('../samples/alpha-interior-preservation/approval.json',import.meta.url),'utf8'));
assert.equal(human.status,'approved');assert.equal(human.maxCalls,1);assert.equal(human.lineageCallLimit,7);
const call=await localApi(),base=`/api/projects/${human.projectId}`;
const listed=await call(base+'/alpha-single');assert.equal(listed.status,200);
const current=await call(base);assert.equal(current.status,200);const p=current.body;
const pick=(object,keys)=>Object.fromEntries(keys.filter(key=>object?.[key]!==undefined).map(key=>[key,object[key]]));
const tasks=p.componentGeneration.tasks.filter(task=>task.continuationKind==='alpha-single');
const taskIds=new Set(tasks.map(task=>task.id));
for(const task of tasks){assert.equal(task.maxCalls,1);assert.equal(task.predecessor.lineageCallLimit,7);}
const result={observedAt:new Date().toISOString(),label,projectId:p.id,revision:p.revision,editorDirty:p.editorDirty,
 proposals:listed.body.proposals.map(q=>({...pick(q,['id','predecessorTaskId','pageId','componentId','digest','sourceSha256','listDigest','qualityProfile','maxCalls','phaseCallLimits','originalBudget','historicalBudgets','lineageCallLimit','stopCondition']),solidSha256:q.snapshot?.authority?.intermediate?.candidate_sha256})),
 approvals:listed.body.approvals.map(a=>pick(a,['id','schema','proposalId','proposalDigest','requestId','predecessorTaskId','continuationKind','componentIds','maxCalls','memberBudgets','stopCondition','createdAt'])),
 tasks:tasks.map(task=>({...pick(task,['id','requestId','pageId','componentId','continuationKind','status','requestStatus','inFlight','maxCalls','initialized','paused','binding','deliveredVersionId','candidateId','imageCoordinationId']),workflow:pick(task.workflow,['version','fingerprint']),request:pick(task.request,['status','createdAt','updatedAt']),predecessor:pick(task.predecessor,['taskId','rootTaskId','lineageCallLimit','historicalBudgets']),workPermits:(task.events??[]).filter(event=>event.application?.work).map(event=>pick(event.application.work,['attempt_id','phase','call_index']))})),
 images:p.componentImageCoordination.images.filter(image=>tasks.some(task=>task.imageCoordinationId===image.id)).map(image=>({...pick(image,['id','status']),receipt:pick(image.receipt,['workflowEnded','allQualified','missing','qualified','total','used','remaining']),owner:pick(image.owner,['executorId','runId','state','claimedAt','releasedAt'])})),
 versions:p.versions.filter(version=>taskIds.has(version.generation?.taskId)).map(version=>({...pick(version,['id','componentId','sha256','width','height']),generation:pick(version.generation,['taskId','requestId','approvalId','qualityProfile'])})),
 supplementations:(p.componentGeneration.supplementations??[]).filter(item=>taskIds.has(item.successorTaskId)),
 scope:'只读正式单次范围状态；不领取、不派发、不回写；workPermits是已发放许可，不等于实际图片调用',newImageCallsByThisRead:0};
await writeFile(target,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));
