import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base='.scratch/open-tasks-20261110/',sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const checks=[];
for(const [path,expected]of [
 ['.runtime/editor-projects/4097515c-3aca-4862-b3d5-45cd7a7c2ddf/project.json','63ae2f3f287d6ec3254bbf0ae781d619e439085d42b8aba39da143a877a785c5'],
 ['.runtime/editor-projects/82304035-e1f4-4d1d-9503-f25d275c85c3/project.json','f18f976330cbcdc92744b6d72a2c3bcc5038548a42befbe5ee41d9e256ac8712'],
 ['.scratch/workflow-reliability/current-session-plan.md','6a7b8e039e706cfda94c7689b1c38c88af097809fdb8ca452858b85cf44fd853'],
 ['.scratch/workflow-reliability/execution/reward-current-state.json','db296a51e6a143133b93e8c677bd7dafcff9d96d6fb69d9a00cfd6eaf7957d2b']
]){const actual=sha(await readFile(path));checks.push({path,sha256:actual,unchanged:actual===expected});}
const fixture=JSON.parse(await readFile(base+'p12-fixture-prepared.json','utf8')),project=JSON.parse(await readFile(fixture.dataRoot+'/'+fixture.projectId+'/project.json','utf8'));
const target=project.pages.find(page=>page.id===fixture.pageId)?.instances.find(instance=>instance.id===fixture.instanceId);
const originalConfig=JSON.parse((await readFile(base+'product-restart-09.json','utf8')).replace(/^\uFEFF/,''));
for(const saved of originalConfig.originalConfigFiles){let bytes;try{bytes=await readFile(saved.path);}catch(error){if(error.code!=='ENOENT')throw error;}checks.push({path:saved.path,exists:!!bytes,unchanged:saved.exists?!!bytes&&sha(bytes)===saved.sha256.toLowerCase():!bytes});}
const result={at:new Date().toISOString(),checks,originalFilesUnchanged:checks.every(check=>check.unchanged),p12:{id:project.id,revision:project.revision,targetUnchanged:JSON.stringify(target)===JSON.stringify(fixture.targetSnapshot),currentCodexProjectId:project.conversationBindings.codexProject?.projectId,projectChangeConfirmed:false,diagnosticDeliveries:0,textCandidateRequests:0,imageCalls:0},qualification:'原返回身份被拒绝后的磁盘保护核对；不替代最终冷重开或项目更换验收'};
if(!result.originalFilesUnchanged||!result.p12.targetUnchanged)throw Error('原工程或目标变化，停止后续动作');
await writeFile(base+'p12-protection-audit.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
