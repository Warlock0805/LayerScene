import {test} from 'node:test';
import {execFile} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,mkdtemp,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const endpoint='/api/canvas/component-batches';
const runFile=promisify(execFile);
const skill=process.env.LAYERSCENE_TEST_CANVAS_COMPONENT_SKILL??
 fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const workflow=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
const pluginServer=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 小底板 | 连续边框 | 透明PNG | panel |\n';

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-component-batch-'))),projects=join(root,'projects');
 let current;
 async function launch(){
  const {server,origin}=await startTestServer(()=>createEditorServer({root:projects,componentProductionSkillDirectory:skill}));
  current={server,origin,token:(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]};
 }
 async function close(){
  if(!current)return;
  const {server}=current;current=null;server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 await launch();
 async function call(path,body){
  const response=await fetch(current.origin+path,{method:body===undefined?'GET':'POST',headers:{'x-layerscene-token':current.token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,value:await response.json()};
 }
 async function ok(path,body){
  const result=await call(path,body);
  assert.equal(result.status,200,JSON.stringify(result.value));return result.value;
 }
 const directory=join(root,'素材');await mkdir(directory);
 const first=solidPng(80,60),second=solidPng(81,61);
 for(const [name,bytes] of [['01.png',first],['02.png',second],['03.png',first],['04.png','文件已损坏']])
  await writeFile(join(directory,name),bytes);
 const importOperationId=randomUUID();
 await ok('/api/canvas/image-batches/prepare',{operationId:importOperationId,createProject:true,directory});
 const imported=await ok('/api/canvas/image-batches/'+importOperationId+'/start',{});
 const batchId=randomUUID(),base={projectId:imported.projectId,batchId};
 async function plugin(action,fields={}){
  const canvas=new URL(current.origin),scope=join(root,'scope.json');
  const {projectId,pageId}=imported;
  for(const [key,value] of Object.entries({canvas:randomUUID(),projectId,pageId,canvasBatch:importOperationId}))canvas.searchParams.set(key,value);
  await writeFile(scope,JSON.stringify({origin:current.origin,projectId,pageId,instanceId:'fixture-instance',targetThreadId:'fixture-thread',role:'component-production'}));
  const args={name:'layerscene_batch_component_production',arguments:{action,canvasUrl:canvas.href,batchId,...fields}};
  return JSON.parse((await runFile(process.execPath,[pluginServer,'--scope',scope,'--call',JSON.stringify(args)],{windowsHide:true})).stdout);
 }
 return {root,directory,imported,base,call,ok,first,second,plugin,async restart(){await close();await launch();},origin:()=>current.origin,
  prepare:()=>ok(endpoint+'/prepare',{...base,importOperationId}),state:()=>ok(endpoint+'/state?'+new URLSearchParams(base))};
}

test('组件批次从已导入的实际成员冻结图版，别名共用一份分析，坏图独立保留，重开能读取各页原清单',async t=>{
 const f=await fixture(t),batch=await f.prepare();
 assert.deepEqual(batch.items.map(({name,workItemId,status})=>[name,workItemId,status]),[
  ['01.png',f.imported.items[0].id,'needs-analysis'],['02.png',f.imported.items[1].id,'needs-analysis'],
  ['03.png',f.imported.items[0].id,'reused'],['04.png',null,'needs-attention']
 ]);
 assert.match(batch.items[3].reason,/图片/);
 assert.deepEqual(batch.workItems.map(item=>item.analysisTarget.sourceSha256),[sha(f.first),sha(f.second)]);
 const item=batch.workItems[0],listPath=join(f.directory,'01(组件列表).md');await writeFile(listPath,list);
 const published=await f.ok('/api/canvas/component-observation/publish',{
  target:item.analysisTarget,listPath,listSha256:sha(list),observations:[{componentId:'C01',referenceBBox:[4,3,34,25],
   includes:'连续边框',excludes:'数字',evidence:'受控源图的矩形区域',status:'observed',observationMethod:'actual-image-review'}]
 });
 const target={...f.base,importOperationId:f.imported.operationId,selections:[{pageId:item.pageId,sourceVersionId:batch.workItems[1].source.id}]};
 assert.equal((await f.call(endpoint+'/prepare',target)).status,409);
 await f.restart();
 const resumed=await f.state();
 assert.deepEqual(resumed.workItems.map(member=>member.status),['ready','needs-analysis']);
 assert.equal(resumed.workItems[0].list.id,published.revisionId);
 assert.equal(resumed.workItems[0].list.observations[0].componentId,'C01');
 assert.equal(resumed.workItems[0].productionTarget.revisionId,published.revisionId);
 assert.equal(resumed.workItems[1].analysisTarget.filePath,join(f.directory,'02.png'));
});


test('各图使用同一份整批确认，目录故障独立恢复，合格 PNG 与未知返回留在原页',async t=>{
 const f=await fixture(t);
 const {workItems}=await f.prepare(),outputs=[];
 for(const [index,item] of workItems.entries()){
  const listPath=join(f.directory,`0${index+1}(组件列表).md`);
  await writeFile(listPath,list);
  await f.ok('/api/canvas/component-observation/publish',{target:item.analysisTarget,listPath,listSha256:sha(list)});
  const fixtureDirectory=join(f.root,'workflow-'+index);await mkdir(fixtureDirectory);
  outputs.push({fixtureDirectory,outputDirectory:join(fixtureDirectory,'切图'),listPath});
 }
 const ready=(await f.state()).workItems;
 function skillAction(index,action,wholeBatch=true){
  const {fixtureDirectory,outputDirectory,listPath}=outputs[index],{filePath}=ready[index].productionTarget;
  return runFile(process.env.LAYERSCENE_PYTHON??'python',['-B',workflow,skill,action,fixtureDirectory,filePath,listPath,outputDirectory,
   ...(wholeBatch?[outputs[1-index].listPath]:[])],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 }
 const items=ready.map((item,index)=>({memberId:item.id,target:item.productionTarget,outputDirectory:outputs[index].outputDirectory}));
 const start=()=>f.ok(endpoint+'/start',{...f.base,items});
 await skillAction(0,'initialize');
 await skillAction(1,'initialize',false);
 const partial=await start();
 assert.equal(partial.approval.batch_size,2);
 assert.equal(partial.workItems[0].runs[0].summary.call_limit,1);
 assert.equal(partial.workItems[1].runs.length,0);
 assert.match(partial.workItems[1].reason,/整批确认/);
 await rename(outputs[1].fixtureDirectory,join(f.root,'wrong-approval'));
 await mkdir(outputs[1].fixtureDirectory);
 await skillAction(1,'initialize');
 const registered=await start();
 assert.deepEqual(registered.workItems.map(item=>item.runs[0].summary.reserved_calls),[0,0]);
 const ids=registered.workItems.map(item=>item.runs[0].requestId);
 assert.equal(new Set(ids).size,2);
 assert.deepEqual((await start()).workItems.map(item=>item.runs[0].requestId),ids);
 for(const action of ['reserve','interrupt-save','accept','approve'])await skillAction(0,action);
 await skillAction(1,'reserve');
 const synced=await f.ok(endpoint+'/sync',f.base);
 assert.deepEqual(synced.workItems.map(item=>item.runs[0].members[0].status),['qualified','needs-attention']);
 assert.equal(synced.workItems[0].runs[0].members[0].artifacts[0].path,join(outputs[0].outputDirectory,'panel.png'));
 assert.match(synced.workItems[1].runs[0].members[0].reason,/结果待核对/);
 const prior=synced.workItems[0].list;
 const revised=list.replace('连续边框','连续边框及上沿高光'),backupPath=join(f.directory,'01(组件列表).rev-1.md');
 await writeFile(backupPath,list);await writeFile(prior.filePath,revised);
 const next=await f.ok('/api/canvas/component-observation/publish',{
  target:synced.workItems[0].analysisTarget,listPath:prior.filePath,listSha256:sha(revised),backupPath
 });
 await f.restart();
 const restored=await f.plugin('state');
 assert.deepEqual(restored.workItems.map(item=>item.runs[0].requestId),ids);
 assert.equal(restored.workItems[0].list.id,next.revisionId);
 assert.equal(restored.workItems[0].runs[0].target.revisionId,prior.id);
 assert.equal(new URL(restored.url).searchParams.get('canvasComponentBatch'),f.base.batchId);
 const page=await openEditorPage({origin:restored.url});t.after(()=>page.dispose());
 const [qualified,pending]=restored.workItems;
 const qualifiedCard='#canvas-component-batch-card-'+qualified.id+'-C01',pendingCard='#canvas-component-batch-card-'+pending.id+'-C01';
 await page.waitFor(()=>page.$(qualifiedCard)?.textContent.includes('合格'),'批次总览显示合格件');
 assert.match(page.$(pendingCard).textContent,/需处理/);
 assert.ok(page.document.querySelectorAll('a').some(link=>link.href===qualified.runs[0].members[0].artifacts[0].imageUrl));
 await page.click(qualifiedCard);
 assert.equal(page.location.searchParams.get('pageId'),qualified.pageId);
 assert.equal(page.location.searchParams.get('componentRevision'),prior.id);
 assert.equal(page.location.searchParams.get('componentId'),'C01');
 assert.equal(page.$('#canvas-component-batches').hidden,true);
 await page.waitFor(()=>page.$('.canvas-production-status')?.textContent==='合格','原修订显示原组件卡片');
 await page.click('#canvas-component-batches-button');
 assert.equal(page.location.searchParams.get('canvasComponentBatch'),f.base.batchId);
 await page.click(pendingCard);
 assert.equal(page.location.searchParams.get('pageId'),pending.pageId);
 await page.waitFor(()=>page.$('.canvas-production-status')?.textContent==='需处理','待核对调用回到另一原页');
});
