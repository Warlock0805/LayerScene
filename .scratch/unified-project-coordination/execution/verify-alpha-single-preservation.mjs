import {readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {localApi} from './local-api.mjs';
import {createWorkflowRuntime} from '../../../src/editor/component-runtime.js';

const phase=process.argv[2];assert(['before','after','final'].includes(phase));
const root=new URL('../',import.meta.url),evidence=new URL('evidence/',root);
const destination=new URL(`07-alpha-single-${phase}-preservation.json`,evidence);
try{await access(destination);throw Error('已有阶段证据，先核对原记录');}catch(e){if(e.code!=='ENOENT')throw e;}
const sha=b=>createHash('sha256').update(b).digest('hex'),objectSha=x=>sha(JSON.stringify(x));
const baseline=JSON.parse(await readFile(new URL('02-terminal-wake-final-preservation.json',evidence),'utf8')).preserved;
const approval=JSON.parse(await readFile(new URL('samples/alpha-interior-preservation/approval.json',root),'utf8'));
assert.equal(approval.status,'approved');assert.equal(approval.maxCalls,1);assert.equal(approval.historicalCalls,6);assert.equal(approval.lineageCallLimit,7);
assert.equal(sha(await readFile(new URL('samples/alpha-interior-preservation/proposal.md',root))),approval.proposalSha256);
const materials=[];for(const entry of baseline.materials){assert.equal(sha(await readFile(entry.path)),entry.sha256,'历史调用材料变化');materials.push(entry);}
const rewardSha256=sha(await readFile('E:/LayerScene/.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json'));assert.equal(rewardSha256,baseline.rewardSha256);
for(const file of baseline.originalChanges)assert.equal(sha(await readFile(file.path)),file.sha256,'原有修改发生变化');
const runtime=createWorkflowRuntime(),frozen=[];for(const version of ['black-white-pair-ui-assets-2026-10-27','black-white-pair-ui-assets-2026-11-07-successor','black-white-pair-ui-assets-2026-11-08-alpha-intermediate']){const w=await runtime.requireWorkflowVersion(version);frozen.push({version:w.version,fingerprint:w.fingerprint});}
const call=await localApi(),response=await call(`/api/projects/${baseline.projectId}`);assert.equal(response.status,200);
const {editorDirty,...project}=response.body;assert.equal(editorDirty,false);const disk=await readFile(`E:/LayerScene/.runtime/editor-projects/${baseline.projectId}/project.json`);assert(isDeepStrictEqual(project,JSON.parse(disk)),'工程内存与磁盘尚未一致，先沿公开入口保存');
const tasks=baseline.tasks.map(entry=>{const task=project.componentGeneration.tasks.find(t=>t.id===entry.taskId);const image=project.componentImageCoordination.images.find(i=>i.id===task?.imageCoordinationId);assert.equal(task?.requestStatus,'failed');assert.equal(task?.inFlight,false);assert.equal(image?.owner.state,'released');assert.equal(image?.receipt.workflowEnded,true);const result={taskId:entry.taskId,requestId:task.requestId,taskSha256:objectSha(task),imageSha256:objectSha(image)};assert.deepEqual(result,entry,'历史执行记录变化');return result;});
const objects=JSON.parse(await readFile(new URL('07-intermediate-existing-page-objects.json',evidence),'utf8'));
for(const page of objects.pages)for(const item of page.instances)assert.equal(objectSha(project.pages.find(p=>p.id===page.id)?.instances.find(i=>i.id===item.id)),item.sha256,'既有对象内容或布局变化');
for(const version of objects.versions)assert.equal(objectSha(project.versions.find(v=>v.id===version.id)),version.metadataSha256,'既有版本元数据变化');
const record={capturedAt:new Date().toISOString(),phase,projectId:project.id,revision:project.revision,editorDirty,diskSha256:sha(disk),projectSha256:objectSha(project),proposalSha256:approval.proposalSha256,historicalCalls:6,newCallLimit:1,lineageCallLimit:7,tasks,materials,frozen,rewardSha256,originalChanges:baseline.originalChanges,existingObjectsPreserved:objects.pages.reduce((n,p)=>n+p.instances.length,0),existingVersionMetadataPreserved:objects.versions.length,scope:'正式服务只读保护检查；历史任务/图级记录、原调用材料/发布资源、既有对象/版本、奖励及原修改保留；不分配许可或改写工程'};
if(phase==='before')assert.equal(record.diskSha256,baseline.diskSha256,'批准前原工程磁盘变化');
else{const before=JSON.parse(await readFile(new URL('07-alpha-single-before-preservation.json',evidence),'utf8'));for(const key of ['tasks','materials','frozen','rewardSha256','originalChanges','existingObjectsPreserved','existingVersionMetadataPreserved'])assert.deepEqual(record[key],before[key],key);}
await writeFile(destination,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({phase,projectId:project.id,revision:project.revision,historicalTasks:tasks.length,materialFiles:materials.length,frozenVersions:frozen.length,existingObjectsPreserved:record.existingObjectsPreserved,rewardUnchanged:true,newImageCalls:0}));
