import {test} from 'node:test';
import {execFile} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {pngCoverage} from '../../src/editor/png.js';

const endpoint='/api/canvas/component-batches';
const runFile=promisify(execFile);
const skill=process.env.LAYERSCENE_TEST_CANVAS_COMPONENT_SKILL??
 fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const workflow=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
const pluginServer=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 小底板 | 连续边框 | 透明PNG | panel |\n';

async function fixture(t,{additionalPage=false,projectFileIO}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-component-batch-'))),projects=join(root,'projects');
 let current;
 async function launch(componentProductionSkillDirectory=skill){
  const {server,origin}=await startTestServer(()=>createEditorServer({root:projects,componentProductionSkillDirectory,
   service:new ProjectService(projects,{projectFileIO})}));
  current={server,origin,token:(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]};
 }
 async function close(){
  if(!current)return;
  const {server}=current;current=null;server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 await launch();
 function request(path,body){
  return fetch(current.origin+path,{method:body===undefined?'GET':'POST',headers:{'x-layerscene-token':current.token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 }
 async function call(path,body){
  const response=await request(path,body);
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
 if(additionalPage)await writeFile(join(directory,'05.png'),solidPng(82,62));
 const importOperationId=randomUUID();
 await ok('/api/canvas/image-batches/prepare',{operationId:importOperationId,createProject:true,directory});
 const imported=await ok('/api/canvas/image-batches/'+importOperationId+'/start',{});
 const batchId=randomUUID(),base={projectId:imported.projectId,batchId};
 async function plugin(action,fields={}){
  const canvas=new URL(current.origin),scope=join(root,'scope.json');
  const {projectId,pageId}=imported;
  for(const [key,value] of Object.entries({canvas:randomUUID(),projectId,pageId,canvasBatch:importOperationId}))canvas.searchParams.set(key,value);
  await writeFile(scope,JSON.stringify({origin:current.origin,mode:'canvas'}));
  const args={name:'layerscene_batch_component_production',arguments:{action,canvasUrl:canvas.href,batchId,...fields}};
  return JSON.parse((await runFile(process.execPath,[pluginServer,'--canvas-config',scope,'--call',JSON.stringify(args)],{windowsHide:true})).stdout);
 }
 return {root,directory,imported,base,request,call,ok,first,second,plugin,async restart(installation){await close();await launch(installation);},origin:()=>current.origin,
  prepare:()=>ok(endpoint+'/prepare',{...base,importOperationId}),state:()=>ok(endpoint+'/state?'+new URLSearchParams(base))};
}

const layoutEndpoint=endpoint+'/layout';

async function layoutFixture(t,{missingPosition=false,thirdPage=true,thirdPageQualified=false,projectFileIO}={}){
 const f=await fixture(t,{additionalPage:thirdPage,projectFileIO}),{workItems}=await f.prepare(),outputs=[];
 for(const [index,item] of workItems.entries()){
  const listPath=join(f.directory,`${item.name.slice(0,-4)}(组件列表).md`);
  const listing=list.replace('小底板',`小底板 ${index+1}`);
  await writeFile(listPath,listing);
  const observations=missingPosition&&index===1?[]:[{componentId:'C01',referenceBBox:[4+index,3,34+index,25],
   includes:'连续边框',excludes:'数字',evidence:'受控源图的矩形区域',status:'observed',observationMethod:'actual-image-review'}];
  await f.ok('/api/canvas/component-observation/publish',{target:item.analysisTarget,listPath,listSha256:sha(listing),observations});
  const fixtureDirectory=join(f.root,'layout-workflow-'+index);await mkdir(fixtureDirectory);
  outputs.push({fixtureDirectory,outputDirectory:join(fixtureDirectory,index===1?'返修切图':'切图'),filePath:item.analysisTarget.filePath});
 }
 async function skillAction(index,action){
  const {fixtureDirectory,outputDirectory,filePath}=outputs[index],{listPath}=ready[index].productionTarget;
  return runFile(process.env.LAYERSCENE_PYTHON??'python',['-B',workflow,skill,action,fixtureDirectory,filePath,listPath,outputDirectory,
   ...ready.filter((_,other)=>other!==index).map(item=>item.productionTarget.listPath)],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 }
 const ready=(await f.state()).workItems;
 for(const index of outputs.keys())await skillAction(index,'initialize');
 await f.ok(endpoint+'/start',{...f.base,items:ready.map((item,index)=>({memberId:item.id,target:item.productionTarget,outputDirectory:outputs[index].outputDirectory}))});
 for(const index of outputs.keys()){
  const actions=index===2&&!thirdPageQualified?['reserve']:['reserve','interrupt-save','accept','approve'];
  for(const action of actions)await skillAction(index,action);
 }
 await f.ok(endpoint+'/sync',f.base);
 const query=layoutEndpoint+'/state?'+new URLSearchParams(f.base);
 return {...f,outputs,workItems,layoutState:()=>f.ok(query),
  preview:member=>f.ok(layoutEndpoint+'/preview',{...f.base,memberId:member.id}),
  apply:(selected,operationId=randomUUID())=>f.ok(layoutEndpoint+'/apply',{...f.base,operationId,
   ...(selected?{selected:selected.map(({memberId,digest})=>({memberId,digest}))}:{})})};
}

test('批次逐页预览实际合格 PNG，一次采用勾选界面并保存具体素材版本',async t=>{
 const f=await layoutFixture(t),[first,second,waiting]=f.workItems;
 const path='/api/projects/'+f.base.projectId,before=await f.ok(path);
 const overview=await f.layoutState();
 assert.deepEqual(overview.members.map(({status})=>status),['ready','ready','needs-attention']);
 assert.match(overview.members[2].issues[0].message,/结果待核对/);
 const previews=await Promise.all([f.preview(first),f.preview(second)]),previewPngs=[];
 for(const [index,preview] of previews.entries()){
  assert.equal(preview.status,'ready');
  assert.deepEqual(preview.entries.map(({x,y,width,height})=>[x,y,width,height]),[[4+index,3,30,22]]);
  const png=Buffer.from(await (await f.request(preview.entries[0].imageUrl)).arrayBuffer());
  assert.deepEqual(pngCoverage(png),{width:30,height:22,alphaBounds:[0,0,30,22]});
  previewPngs.push(png);
 }
 const {receipt}=await f.apply(previews);
 assert.deepEqual(receipt.members.map(({status})=>status),['adopted','adopted']);
 await f.restart();
 const restored=await f.ok(path+'/open',{});
 assert.deepEqual((await f.layoutState()).members.map(({status})=>status),['adopted','adopted','needs-attention']);
 assert.deepEqual(restored.pages.find(page=>page.id===waiting.pageId),before.pages.find(page=>page.id===waiting.pageId));
 for(const [index,member] of [first,second].entries()){
  const instance=restored.pages.find(page=>page.id===member.pageId).instances.at(-1);
  assert.equal(instance.id,receipt.members[index].instanceIds[0]);
  assert.equal(instance.x,4+index);
  const asset=restored.versions.find(version=>version.id===instance.versionId);
  assert.equal(asset.canvasDelivery.artifactId,previews[index].entries[0].artifactId);
  assert.equal(asset.canvasDelivery.pageId,member.pageId);
  const bytes=await readFile(join(f.outputs[index].outputDirectory,'panel.png'));
  assert.equal(asset.canvasDelivery.sha256,sha(bytes));
  assert.equal(asset.sha256,sha(previewPngs[index]));
  assert.deepEqual(Buffer.from(await (await f.request(path+'/assets/'+asset.id)).arrayBuffer()),previewPngs[index]);
 }
});

test('画布批次总览逐页返回保留勾选，位置待定可回具体组件手动放置',async t=>{
 const f=await layoutFixture(t,{missingPosition:true,thirdPage:false}),[ready,pending]=f.workItems;
 const url=new URL(f.origin());
 for(const [key,value] of Object.entries({canvas:randomUUID(),...f.base,canvasComponentBatch:f.base.batchId}))url.searchParams.set(key,value);
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const preview=id=>'#canvas-batch-layout-preview-'+id;
 const select=id=>'#canvas-batch-layout-select-'+id;
 const back='#canvas-batch-layout-back',apply='#canvas-batch-layout-apply';
 await page.click(preview(ready.id));
 const image=page.$('#canvas-batch-layout-stage').querySelectorAll('img').at(-1);
 assert.match(image.src,/component-production\/image/);
 assert.equal(image.parentElement.style.left,'4px');
 await page.click(back);
 const checked=page.$(select(ready.id));
 checked.checked=true;checked.onchange();
 await page.click(preview(pending.id));
 assert.equal(page.$(select(pending.id)),null);
 await page.click('#canvas-batch-layout-issue-C01');
 assert.equal(page.location.searchParams.get('pageId'),pending.pageId);
 assert.equal(page.location.searchParams.get('componentId'),'C01');
 const {runs:[run]}=(await f.state()).workItems[1],{id:artifactId}=run.members[0].artifacts.find(item=>item.kind==='qualified');
 await page.click('#canvas-assembly-place-'+artifactId);
 await page.click('#canvas-assembly-overlay',{clientX:120,clientY:170});
 await page.waitFor(()=>page.$('#canvas-assembly-status').textContent.includes('已采用'),'手动放置已保存');
 await page.click('#canvas-component-batches-button');
 assert.equal(page.$(select(ready.id)).checked,true);
 assert.match(page.$('#canvas-batch-layout-status-'+pending.id).textContent,/已装配/);
 const response=page.delayNextResponse({path:layoutEndpoint+'/apply'}),adopting=page.click(apply);
 await response.arrived;response.disconnect();await adopting;
 assert.match(page.$('#canvas-component-batch-feedback').textContent,/响应中断/);
 await page.click('#canvas-batch-layout-retry');
 assert.match(page.$('#canvas-batch-layout-receipts').querySelector('li').textContent,/已采用/);
 await page.click('#canvas-batch-layout-page-'+ready.id);
 assert.equal(page.location.searchParams.get('pageId'),ready.pageId);
 assert.equal(page.$('#canvas-component-batches').hidden,true);
 await page.click('#add-text');
 await page.click('#save-button');
 const restored=await f.ok('/api/projects/'+f.base.projectId+'/open',{});
 assert.deepEqual(restored.pages.find(item=>item.id===ready.pageId).instances.map(layer=>layer.type),['image','image','text']);
});

test('批次采用隔离过期与保存待核对成员，重开仅继续原确认且保持已采用实例历史',async t=>{
 let failingPageId;
 const f=await layoutFixture(t,{thirdPageQualified:true,projectFileIO:{
  async writeFile(file,body){
   if(JSON.parse(body).canvasAssemblyOperations?.at(-1)?.input.pageId===failingPageId&&failingPageId)
    throw Object.assign(new Error('受控保存故障'),{code:'EIO'});
   return writeFile(file,body);
  }
 }});
 const [ready,stale,uncertain]=f.workItems,path='/api/projects/'+f.base.projectId;
 const previews=await Promise.all(f.workItems.map(f.preview)),operationId=randomUUID();
 const original=(await f.ok(path)).pages.find(page=>page.id===stale.pageId).instances[0];
 const edited=await f.ok(path+'/transform',{pageId:stale.pageId,instanceId:original.id,changes:{x:9}});
 failingPageId=uncertain.pageId;
 const {receipt}=await f.apply(previews,operationId);
 assert.deepEqual(receipt.members.map(({status})=>status),['adopted','failed','needs-verification']);
 assert.match(receipt.members[1].reason,/重新预览/);
 assert.equal(receipt.pending,true);
 const before=receipt.members[0].instanceIds;
 assert.equal((await f.call(layoutEndpoint+'/apply',{...f.base,operationId,selected:[previews[0]]})).status,409);
 assert.deepEqual((await f.ok(path)).pages.find(page=>page.id===stale.pageId),edited.pages.find(page=>page.id===stale.pageId));
 await f.restart();
 assert.deepEqual((await f.layoutState()).receipts.at(-1).members.map(({status})=>status),['adopted','failed','needs-verification']);
 failingPageId=undefined;
 const resumed=await f.apply(undefined,operationId);
 assert.deepEqual(resumed.receipt.members.map(({status})=>status),['adopted','failed','adopted']);
 assert.deepEqual(resumed.receipt.members[0].instanceIds,before);
 const retried=await f.apply(previews,operationId);
 assert.deepEqual(retried.receipt,resumed.receipt);
 assert.equal(retried.project.pages.find(page=>page.id===ready.pageId).instances.length,2);
 const repaired=await f.apply([await f.preview(stale)]);
 assert.equal(repaired.receipt.members[0].status,'adopted');
 await f.ok(path+'/undo',{});
 const undone=await f.layoutState();
 assert.equal(undone.members.find(member=>member.memberId===stale.id).status,'ready');
 assert.deepEqual(undone.receipts.at(-1).members[0].currentInstanceIds,[]);
});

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
  outputs.push({fixtureDirectory,outputDirectory:join(fixtureDirectory,'切图')});
 }
 const ready=(await f.state()).workItems;
 function skillAction(index,action,wholeBatch=true){
  const {fixtureDirectory,outputDirectory}=outputs[index],{filePath,listPath}=ready[index].productionTarget;
  return runFile(process.env.LAYERSCENE_PYTHON??'python',['-B',workflow,skill,action,fixtureDirectory,filePath,listPath,outputDirectory,
   ...(wholeBatch?[ready[1-index].productionTarget.listPath]:[])],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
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
 await f.restart(fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-12-16-optimized/',import.meta.url)));
 const registered=await start();
 const originalWorkflow=partial.workItems[0].runs[0].workflow;
 assert.equal(registered.workItems[1].runs[0].workflow.fingerprint,originalWorkflow.fingerprint);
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
 const refreshed=await f.ok(endpoint+'/sync',f.base);
 assert.deepEqual(refreshed.workItems.map(item=>item.runs[0].authorityError),[null,null]);
 assert.deepEqual(refreshed.workItems.map(item=>item.runs[0].requestId),ids);
 assert.deepEqual(refreshed.approval,registered.approval);
 assert.equal(await readFile(ready[0].productionTarget.listPath,'utf8'),list);
 assert.equal(await readFile(prior.filePath,'utf8'),revised);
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
