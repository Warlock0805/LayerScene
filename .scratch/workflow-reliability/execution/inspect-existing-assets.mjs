import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
const response=await fetch(origin+'/api/projects/'+projectId,{headers:{'X-LayerScene-Token':token}});
if(!response.ok)throw Error('工程读取失败：'+response.status);
const p=await response.json(),versions=[];
for(const versionId of ['ecc29e7a-d658-4925-99b6-98f7ab12c7b8','ee73bb7d-361a-4816-b179-b950204f8807']){
 const v=p.versions.find(v=>v.id===versionId);if(!v)throw Error('缺少原合格版本');
 const bytes=await readFile('E:/LayerScene/.runtime/editor-projects/'+projectId+'/assets/'+versionId+'.png');
 const sha256=createHash('sha256').update(bytes).digest('hex');if(sha256!==v.sha256)throw Error('恢复素材摘要不符');
 versions.push({id:v.id,componentId:v.componentId,sha256,width:v.width,height:v.height,sourceTaskId:v.generation?.taskId});
}
const record={at:new Date().toISOString(),projectId,revision:p.revision,pages:p.pages.map(v=>({id:v.id,name:v.name,width:v.width,height:v.height,instances:v.instances.length})),versions,bindings:{planning:p.conversationBindings?.planning?.current?.threadId??null,editing:p.conversationBindings?.editing?.current?.threadId??null},imageCallsInThisCheck:0,scope:'只读工程与原素材字节核对；不代表职责提交或整屏验收通过'};
await writeFile('E:/LayerScene/.scratch/workflow-reliability/execution/zero-asset-inspection.json',JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify(record,null,2));
