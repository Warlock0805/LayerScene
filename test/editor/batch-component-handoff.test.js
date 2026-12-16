import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const run=promisify(execFile),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const plugin=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));

test('工作台交接唯一图片执行者，按原编号核对暂跳过、额度与消耗',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-batch-image-agent-')));
 const installed=createWorkflowRuntime();
 let active=await installed.requireBundledWorkflow('black-white-pair-ui-assets');
 const runtime={...installed,requireBundledWorkflow:(name,expected)=>installed.requireBundledWorkflow(name,expected??active)};
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentOptions:{runtime}}));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const cfg=join(root,'scope.json');
 await writeFile(cfg,JSON.stringify({origin,mode:'canvas'}));
 async function post(path,body){
  const response=await fetch(origin+'/api/'+path,{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':token},
   body:JSON.stringify(body)});
  const value=await response.json();
  if(!response.ok)throw new Error(value.error??String(response.status));
  return value;
 }
 const filePath=join(root,'签到.png'),listPath=join(root,'签到(组件列表).md');
 const listing='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n'+
  '| C01 | 返回箭头 | 包含返回箭头，排除相邻数字 | 透明PNG | back-arrow |\n'+
  '| C02 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n'+
  '| C03 | 确认图标 | 包含浅色底板，排除相邻文字 | 透明PNG | confirm-panel |\n';
 await writeFile(filePath,solidPng(80,60));await writeFile(listPath,listing);
 const batch=await post('batch-workbench',{operationId:randomUUID(),files:[{filePath}],workingDirectory:root}),item=batch.items[0];
 const base='batch-workbench/'+batch.id;
 const observations=['C01','C02','C03'].map((componentId,i)=>({componentId,referenceBBox:[i*20,4,i*20+18,25],
  evidence:'受控夹具的原图区域',status:'observed',observationMethod:'actual-image-review'}));
 const [entry]=(await post(base+'/resume',{action:'register',kind:'list',itemId:item.id,filePath:listPath,observations,
  sha256:sha(listing),sourceSha256:item.version.sha256})).entries;
 const componentIds=['C02','C03'];
 const [confirmed]=(await post(base+'/resume',{action:'confirm-review',entryId:entry.id,sha256:entry.artifact.sha256,
  sourceSha256:entry.basis.sha256,reviewVersion:entry.review.version,componentIds,intent:'production',callLimit:2,
  attemptPolicy:'stop-on-first-failure'})).entries;
 const ref={approvalId:confirmed.review.approval.id,listEntryId:entry.id};
 await post(base+'/production/dispatch',ref);
 const original=active;
 active=await installed.requireWorkflowVersion(original.name+'-2026-12-16');
 async function invoke(action){
  const params={name:'layerscene_batch_component_assets',arguments:{action,batchId:batch.id,...ref,compact:true}};
  return JSON.parse((await run(process.execPath,[plugin,'--canvas-config',cfg,'--call',JSON.stringify(params)],{windowsHide:true})).stdout);
 }
 const packet=await invoke('handoff'),bytes=await readFile(packet.packagePath);
 assert.equal(packet.packageSha256,sha(bytes));
 const task=JSON.parse(bytes);
 assert.equal(task.scope.id,ref.approvalId);
 assert.equal(task.scope.callLimit,2);
 assert.deepEqual(task.scope.componentIds,componentIds);
 assert.deepEqual(await invoke('handoff'),packet);
 const receipt=await readFile(task.receiptPath);
 assert.equal(sha(receipt),task.receiptSha256);
 assert.equal(JSON.parse(receipt).confirmation_id,ref.approvalId);
 const specs=componentIds.map(componentId=>({componentId,effectsKind:'none',
  visualSpec:{subject:'夹具用实心矩形图标',geometry:'连续四边闭合的矩形边缘',appearance:'浅色不透明主体',
   details:'夹具原始区域内无独立图形',exclusions:'无相邻文字或装饰',completion:'保留可见矩形区域',effects:'无阴影或外发光'},
  fallback:{background:'black',reason:'受控夹具浅色边缘在黑底清晰'}}));
 // UUID 模拟父对话与图片执行者的身份，仅验证本地服务边界。
 const parent=randomUUID(),worker=randomUUID();
 const execute=(action,params={},actor=worker)=>post('canvas/component-production/execute',{
  action,params,actor,taskId:packet.taskId,packageSha256:packet.packageSha256});
 const assigned=await execute('assign',{},parent);
 assert.equal(assigned.fork_turns,'none');
 assert.equal(assigned.operation,'spawn_agent');
 await assert.rejects(execute('take',{},parent),/独立线程/);
 const claim=await execute('take');
 assert.deepEqual(claim.scope,componentIds);
 assert.equal(claim.nextAction,'observe');
 await assert.rejects(execute('take',{},randomUUID()),/租约/);
 await assert.rejects(post(base+'/production/initialize',{...ref,specs}),/协调者/);
 const {visual_inputs:views}=await execute('observe',{componentIds:['C02']});
 assert.deepEqual(Object.keys(views).sort(),['C02','style']);
 assert.deepEqual(views.C02.bbox,observations[1].referenceBBox);
 assert.equal(views.C02.require_view,true);
 assert.equal(sha(await readFile(views.C02.path)),views.C02.sha256);
 const revisited=await execute('observe',{componentIds:['C02'],style:false,seen_sha256:[views.C02.sha256]});
 assert.equal(revisited.visual_inputs.C02.require_view,false);
 assert.equal(revisited.visual_inputs.style,undefined);
 assert.equal((await execute('initialize',{specs})).initialized,true);
 const step=await execute('advance');
 assert.equal(step.boundary,'generate');
 assert.equal(step.componentId,'C02');
 assert.equal(step.prepared.component_id,'C01');
 assert.equal(step.prepared.frozen_input.tool_options.transparent_background,true);
 const attempt={component_id:step.componentId,phase:'direct',attempt_id:step.prepared.attempt_id};
 const deferred=await execute('defer-infrastructure',{...attempt,kind:'service_error',observed_error:'503'});
 assert.equal(deferred.consecutive_infrastructure_failures,1);
 const progress=await invoke('progress');
 assert.equal(progress.workflow.fingerprint,original.fingerprint);
 assert.equal(progress.reserved,1);
 assert.equal(progress.remaining,1);
 assert.equal(progress.current.componentId,'C03');
 assert.deepEqual(progress.skipped,['C02']);
 assert.equal(progress.consecutive,1);
 assert.equal(progress.receipts,0);
 const usage=await invoke('usage');
 assert.equal(usage.reserved,1);
 assert.equal(usage.actual,null);
 assert.equal(usage.unknown,1);
 assert.equal(usage.qualified,0);
 assert.deepEqual(await invoke('progress'),progress);
 await assert.rejects(execute('observe',{componentIds:['C01']}),/范围/);
 assert.deepEqual(await execute('release'),{released:true});
});
