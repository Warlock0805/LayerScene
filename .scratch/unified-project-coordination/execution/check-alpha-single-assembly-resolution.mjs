import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {componentDelivery} from '../../../src/editor/version-reuse.js';

const bytes=await readFile('E:/LayerScene/.runtime/editor-projects/dc7daf79-1057-486a-8633-ed49b722933c/project.json'),project=JSON.parse(bytes),before=JSON.stringify(project);
const root=project.componentGeneration.tasks.find(task=>task.id==='4d52ddce-87ab-401a-84f9-fb175b0e11a0'),delivery=componentDelivery(project,root);
assert(delivery,'真实原工程未解析到唯一已验证合格补缺');assert.equal(delivery.task.id,'84cafd94-a417-4dd6-bddc-f22ecf5aa755');assert.equal(delivery.version.id,'3b29625d-ff19-489e-aa08-e5656a7cab48');assert.equal(delivery.lineage.length,4);assert.equal(JSON.stringify(project),before);
const result={checkedAt:new Date().toISOString(),projectId:project.id,revision:project.revision,diskSha256:createHash('sha256').update(bytes).digest('hex'),rootTaskId:root.id,rootHistoricalStatus:root.status,rootHistoricalRequestStatus:root.requestStatus,qualifiedTaskId:delivery.task.id,qualifiedVersionId:delivery.version.id,supplementationId:delivery.supplementation.id,lineageTaskIds:delivery.lineage.map(task=>task.id),projectUnchanged:true,scope:'更新产品前，以新生产解析器只读核对原专项保存快照；不修改工程、不调用服务、不领取或生成图片'};
await writeFile(new URL('../evidence/07-alpha-single-assembly-resolution-preflight.json',import.meta.url),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({revision:project.revision,rootHistoricalStatus:root.status,qualifiedVersionId:delivery.version.id,lineage:delivery.lineage.length,projectUnchanged:true}));
