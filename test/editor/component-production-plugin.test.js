import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {startTestServer} from '../../test-support/test-server.js';
import {componentProductionTool,useComponentProduction} from '../../plugins/layerscene/component-production.mjs';
import {batchWorkbenchComponentAssetsTool,useBatchWorkbenchComponentAssets} from '../../plugins/layerscene/batch-workbench-component-assets.mjs';
import {readFile} from 'node:fs/promises';
import {batchComponentProductionTool,useBatchComponentProduction} from '../../plugins/layerscene/canvas-component-batches.mjs';

test('主聊天、图片级与历史复审只沿绑定位置读取，插件不按同名技能派发',async()=>{
 const entry=await readFile(new URL('../../plugins/layerscene/skills/open-canvas/SKILL.md',import.meta.url),'utf8');
 assert.ok(entry.includes('workflowSource')&&entry.includes('禁止')&&entry.includes('个人 Skill'));
 for(const tool of [componentProductionTool,batchWorkbenchComponentAssetsTool,batchComponentProductionTool]){
  assert.match(tool.description,/workflowSource/);
  assert.doesNotMatch(tool.description,/black-white-pair-ui-assets/);
 }
 assert.doesNotMatch(entry,/先读 .black-white-pair-ui-assets/);
});
const identifiers={batchId:randomUUID(),listEntryId:randomUUID(),approvalId:randomUUID()};
const binding={taskId:'1'.repeat(64),packageSha256:'2'.repeat(64)};
const requestId='3'.repeat(64);
const target={projectId:randomUUID(),pageId:randomUUID(),sourceVersionId:randomUUID(),revisionId:randomUUID(),
 approvalId:identifiers.approvalId,componentIds:['C04','C12']};
const scope={id:target.approvalId,componentIds:target.componentIds,callLimit:2,
 stopConditions:['scope-complete','call-limit','five-consecutive-infrastructure-failures'],
 members:target.componentIds.map(id=>({row:{id},observation:{referenceBBox:[10,20,40,30]}}))};

async function canvas(t){
 const {server,origin}=await startTestServer(()=>createServer((_,res)=>{
  res.setHeader('x-layerscene-canvas','1');res.end();
 }));
 t.after(()=>server.close());
 const canvasUrl=origin+'/?'+new URLSearchParams({canvas:randomUUID(),projectId:target.projectId,pageId:target.pageId,
  componentSource:target.sourceVersionId,componentRevision:target.revisionId,componentApproval:target.approvalId});
 return {origin:new URL(origin),canvasUrl};
}

test('画布与批量插件声明委派入口，任务包和进度均使用原绑定',async t=>{
 for(const tool of [componentProductionTool,batchWorkbenchComponentAssetsTool]){
  const {properties}=tool.inputSchema;
  for(const action of ['handoff','progress','usage'])assert.ok(properties.action.enum.includes(action));
  assert.equal(properties.compact.type,'boolean');
  assert.match(tool.description,/授权委派/);
 }
 const {origin,canvasUrl}=await canvas(t);
 const packet={...binding,packagePath:'任务包.json'};
 const received=[];
 const api=async(path,body)=>{received.push({path,body});return packet;};
 assert.deepEqual(await useComponentProduction(origin,{action:'handoff',canvasUrl,compact:true},api),packet);
 const base='/api/canvas/component-production';
 assert.deepEqual(received.pop(),{path:base+'/handoff',body:{projectId:target.projectId,pageId:target.pageId,
  sourceVersionId:target.sourceVersionId,componentRevision:target.revisionId,componentApproval:target.approvalId,componentId:null}});
 for(const [action,input] of [['progress',{taskId:binding.taskId}],['progress',{requestId}],['usage',{requestId}]]){
  assert.deepEqual(await useComponentProduction(origin,{action,...input},api),packet);
  assert.deepEqual(received.pop(),{path:base+'/'+action+'?'+new URLSearchParams(input),body:undefined});
 }
 await assert.rejects(useComponentProduction(origin,{action:'progress',taskId:binding.taskId,requestId},api));
 await assert.rejects(useComponentProduction(origin,{action:'start',taskId:binding.taskId},api));
 const {batchId,...ids}=identifiers,work='/api/batch-workbench/'+batchId+'/production';
 assert.deepEqual(await useBatchWorkbenchComponentAssets(origin,{...identifiers,action:'handoff',compact:true},api),packet);
 assert.deepEqual(received.pop(),{path:work+'/handoff',body:ids});
 for(const action of ['progress','usage']){
  await useBatchWorkbenchComponentAssets(origin,{...identifiers,action},api);
  assert.deepEqual(received.pop(),{path:work+'/'+action+'?'+new URLSearchParams(ids),body:undefined});
 }
 await assert.rejects(useBatchWorkbenchComponentAssets(origin,{...identifiers,action:'advance',taskId:binding.taskId},api));
 assert.equal(received.length,0);
});

test('单图和整批精简进度保留审批、阶段编号映射、额度及异常，原接口仍完整',async t=>{
 const {origin,canvasUrl}=await canvas(t);
 const prepared={target,members:scope.members,approval:scope};
 const compact=await useComponentProduction(origin,{action:'prepare',canvasUrl,compact:true},async()=>prepared);
 assert.deepEqual(compact,{target,approval:scope});
 const run={target,requestId,contractSha256:'a'.repeat(64),confirmation:{receipt_sha256:'b'.repeat(64)},
  summary:{reserved_calls:1,call_limit:2,next:{component_id:'C02',phase:'direct'},next_action:'prepare_stage',
   blocked:[{component_id:'C01',attempt_id:'original'}],consecutive_infrastructure_failures:1},
  members:[{componentId:'C04',stageComponentId:'C01',status:'needs-attention',stages:[{attemptId:'original'}]},
   {componentId:'C12',stageComponentId:'C02',status:'pending',stages:[]}]};
 assert.deepEqual(await useComponentProduction(origin,{action:'sync',requestId},async()=>run),run);
 const response=await useComponentProduction(origin,{action:'start',target,...binding,outputDirectory:'测试',compact:true},async(path,body)=>{
  assert.deepEqual(body,{target,...binding,outputDirectory:'测试'});return run;
 });
 assert.equal(response.current.componentId,'C12');
 assert.equal(response.summary.remaining_calls,1);
 assert.equal(response.summary.consecutive_infrastructure_failures,1);
 assert.equal(response.attention[0].stage.attemptId,'original');
 assert.equal(response.members,undefined);
 const approval={entries:[{revision:1},{revision:2}]};
 const items=[{id:'a',workItemId:'a',runs:[run],productionTarget:target},{id:'b',workItemId:'a',runs:[]}];
 const batch=await useBatchComponentProduction(origin,{action:'state',batchId:identifiers.batchId,canvasUrl,compact:true},
  async()=>({items,workItems:items.slice(0,1),approval}));
 assert.deepEqual(batch.approval,approval);
 assert.deepEqual(batch.items[0].productionTarget,target);
 assert.equal(batch.items[0].runs[0].attention[0].stage.attemptId,'original');
 assert.equal(batch.items[1].workItemId,'a');
 assert.equal(batch.workItems,undefined);
});

test('工作台制作单次派发，精简时完整保留冻结参数、实际审核资料及原授权',async()=>{
 const request={scope,inputDirectory:'原输入',outputDirectory:'原切图'};
 const call=(args,result,verify)=>useBatchWorkbenchComponentAssets(null,{...identifiers,...args},async(_,body)=>{
  assert(!('compact' in body));verify?.(body);return result;
 });
 const original={request,scope,mayStart:true};
 assert.deepEqual(await call({action:'claim'},original),original);
 const claimed=await call({action:'claim',compact:true},original);
 assert.deepEqual(claimed.scope,scope);
 assert.equal(claimed.request.scope,undefined);
 const prepared={component_id:'C01',attempt_id:'a',frozen_input:{tool_options:{transparent_background:true},reference:'原图'}};
 const work={preflight:{status:'ok'},visual_inputs:[{sha256:'不同用途的审核预览'}]};
 const steps=[['advance',{boundary:'generate',componentId:'C04',prepared}],['accept',{state:'saved',work}],
  ['advance',{boundary:'review',work,summary:{reserved_calls:1,call_limit:2}}]];
 for(const [action,step] of steps){
  const result=await call({action,...binding,compact:true},{request,step},body=>{
   assert.equal(body.taskId,binding.taskId);assert.equal(body.packageSha256,binding.packageSha256);
  });
  assert.deepEqual(result.step.prepared,step.prepared);
  assert.deepEqual(result.step.work,step.work);
  assert.equal(result.request.scope,undefined);
 }
});
