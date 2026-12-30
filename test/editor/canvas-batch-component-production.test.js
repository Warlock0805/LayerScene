import {installedCanvasPlugin} from '../../test-support/installed-canvas-plugin.js';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {sharedWriter,importSharedProject} from '../../src/editor/shared-project.js';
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

async function fixture(t,{additionalPage=false,projectFileIO,series=false}={}){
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
 for(const [name,bytes] of series?[['activity10.png',first],['activity2.png',second],['activity.png',solidPng(82,62)],['other.png',solidPng(83,63)]]:[['01.png',first],['02.png',second],['03.png',first],['04.png','文件已损坏']])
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
  const args=action==='publish'?{name:'layerscene_component_observation',arguments:{action,...fields}}:{name:'layerscene_batch_component_production',arguments:{action,canvasUrl:canvas.href,batchId,...fields}};
  if(series){
   current.plugin??=await installedCanvasPlugin(t,{root,origin:current.origin});
   const result=await current.plugin.rpc('tools/call',args);
   if(result.isError)throw Error(result.content[0].text);
   return result.structuredContent;
  }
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


test('整批初始化前已交付制作依据，首次登记前换版仍沿用原指纹',async t=>{
 const f=await fixture(t),item=(await f.prepare()).workItems[0];
 const listPath=join(f.directory,'01(组件列表).md');
 await writeFile(listPath,list);
 await f.ok('/api/canvas/component-observation/publish',{target:item.analysisTarget,listPath,listSha256:sha(list)});
 const {productionWorkflow,productionRoot,workItems:[ready]}=await f.state();
 assert.equal(productionWorkflow?.version,'black-white-pair-ui-assets-2026-10-27');
 const outputDirectory=join(f.root,'切图');
 await runFile(process.env.LAYERSCENE_PYTHON??'python',['-B',workflow,productionRoot,'initialize',f.root,item.filePath,ready.productionTarget.listPath,outputDirectory],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 await f.restart(fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-12-16-optimized/',import.meta.url)));
 const result=await f.ok(endpoint+'/start',{...f.base,items:[{memberId:item.id,target:ready.productionTarget,outputDirectory}]});
 assert.equal(result.workItems[0].runs[0]?.workflow.fingerprint,productionWorkflow.fingerprint,result.workItems[0].reason);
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

const visual={subject:'领取按钮底板',color:'蓝色',material:'金属',fixedText:'无',decoration:'连续边框',state:'普通'};
const observed={componentId:'C01',referenceBBox:[4,3,34,25],includes:'连续边框',excludes:'数字',
 evidence:'原图可见蓝色边框',status:'observed',observationMethod:'actual-image-review'};
const shared={...visual,englishName:'panel',referenceBBox:[5,3,35,25],repeatBoxes:[[43,4,73,26]],evidence:'两处蓝色边框一致'};
async function publishPage(f,item,content,seriesObservations,observations=[observed]){
 const listPath=join(f.directory,item.name.replace('.png','(组件列表).md'));
 await writeFile(listPath,content);
 return f.plugin('publish',{target:item.analysisTarget,listPath,listSha256:sha(content),observations,seriesObservations});
}
const emptyList=list.slice(0,list.indexOf('| C01'));
const variant=list.replace('小底板','选中底板').replace('panel','panel-selected');
const normal={...visual,englishName:'panel'},selected={...visual,englishName:'panel-selected',state:'选中'};
test('整图批次只认本次已接回的观察，同图另批核对后须重新确认',async t=>{
 const f=await fixture(t),first=(await f.prepare()).workItems[0];
 const prepare=batchId=>f.ok(endpoint+'/prepare',{projectId:f.base.projectId,batchId,chatAnalysis:true,selections:[{pageId:first.pageId}]});
 const publish=async result=>{
  const item=result.workItems[0],listPath=join(f.directory,'01(组件列表).md');
  await writeFile(listPath,list);
  await f.ok('/api/canvas/component-observation/publish',{target:item.analysisTarget,listPath,listSha256:sha(list),observations:[observed]});
 };
 const a=randomUUID(),b=randomUUID();
 await publish(await prepare(a));
 assert.equal((await prepare(a)).seriesValidated,true);
 const next=await prepare(b);
 assert.equal(next.seriesValidated,false);
 assert.equal(next.workItems[0].productionTarget,null);
 await publish(next);
 assert.equal((await prepare(b)).seriesValidated,true);
 assert.equal((await prepare(a)).seriesValidated,false);
});

test('插件系列按基准和数字顺序冻结同一版本，各图直接交回原目标',async t=>{
 const f=await fixture(t,{series:true});
 const {workItems,workflow,workflowRoot,workflowSource,productionSource}=await f.plugin('prepare');
 assert.equal(workflowSource?.root,workflowRoot);
 assert.equal(workflowSource.fingerprint,workflow.fingerprint);
 assert.equal(productionSource?.stage,'production');
 assert.equal(sha(await readFile(productionSource.skillFile)),productionSource.files['SKILL.md']);
 assert.deepEqual(workItems.map(i=>i.name),['activity.png','activity2.png','activity10.png','other.png']);
 assert.deepEqual(workItems.map(i=>i.seriesIndex),[0,1,2,0]);
 for(const {analysisTarget:target,pageId,source} of workItems){
  assert.equal(target.pageId,pageId);
  assert.equal(target.sourceVersionId,source.id);
  assert.equal(target.batchId,f.base.batchId);
  assert.match(target.requestId,/^[a-f0-9]{64}$/);
  assert.equal(target.workflowFingerprint,workflow.fingerprint);
  assert.equal(target.workflowVersion,workflow.version);
 }
 for(const path of workflow.stage)assert.equal(sha(await readFile(join(workflowRoot,path))),workflow.files[path]);
 const target=workItems[0].analysisTarget,listPath=join(f.directory,'activity(组件列表).md');
 await writeFile(listPath,list);
 const {revisionId}=await f.plugin('publish',{target,listPath,listSha256:sha(list),observations:[observed],seriesObservations:[normal]});
 await f.restart();
 const restored=(await f.plugin('prepare')).workItems[0];
 assert.deepEqual(restored.analysisTarget,target);
 assert.equal(restored.list.id,revisionId);
 assert.equal(restored.list.chatRequestId,target.requestId);
});

test('插件系列区分新增、状态变化与跨图共用，空差异保留逐图校验且没有制作目标',async t=>{
 const f=await fixture(t,{series:true});
 const [base,change,empty,other]=(await f.plugin('prepare')).workItems;
 const {revisionId}=await publishPage(f,base,list,[normal]);
 await publishPage(f,change,variant,[selected,shared]);
 await publishPage(f,empty,emptyList,[shared],[]);
 await publishPage(f,other,list);
 await f.restart();
 const result=await f.plugin('state'),[first,second,third,last]=result.workItems;
 assert.equal(result.seriesValidated,true);
 assert.deepEqual(result.workItems.map(i=>[i.list.rows.length,i.componentCount]),[[1,1],[1,1],[0,0],[1,1]]);
 assert.equal(first.list.seriesReview[0].kind,'new');
 assert.equal(second.list.seriesReview[0].kind,'changed');
 assert.equal(second.list.seriesReview[0].source.revisionId,revisionId);
 assert.equal(third.status,'empty');
 assert.equal(third.productionTarget,null);
 assert.equal(third.list.seriesReview[0].kind,'shared');
 assert.equal(third.list.seriesReview[0].source.pageId,base.pageId);
 assert.equal(third.list.seriesReview[0].source.sourceVersionId,base.source.id);
 assert.equal(third.list.seriesReview[0].source.componentId,'C01');
 assert.deepEqual(third.list.seriesReview[0].repeatBoxes,shared.repeatBoxes);
 assert.notEqual(last.seriesId,first.seriesId);
 assert.equal(result.approval,null);
 assert.deepEqual(result.workItems.flatMap(i=>i.runs),[]);
});

test('插件系列拒绝跨页误复用和漏图，疑问随单页返回与重开保留',async t=>{
 const f=await fixture(t,{series:true});
 const [base,change,empty,other]=(await f.plugin('prepare',{compact:true})).items;
 assert.equal(empty.seriesIndex,2);
 await assert.rejects(publishPage(f,change,variant,[selected]),/activity2.png.*activity.png/);
 await assert.rejects(publishPage(f,base,emptyList,[shared],[]),/activity.png.*缺项/);
 await publishPage(f,base,list,[normal]);
 await assert.rejects(publishPage(f,change,variant,[{...normal,englishName:selected.englishName}]),/activity2.png.*C01.*重复/);
 for(const key of ['subject','color','material','fixedText','decoration','state']){
  await assert.rejects(publishPage(f,change,emptyList,[{...shared,[key]:'已改变'}],[]),/activity2.png.*panel.*独立/);
 }
 await assert.rejects(publishPage(f,change,emptyList,[{...shared,referenceBBox:[1,2,90,100]}],[]),/activity2.png.*panel.*越界/);
 await publishPage(f,change,variant,[selected],[{...observed,question:'选中边缘是否发光'}]);
 await publishPage(f,empty,emptyList,[shared],[]);
 const incomplete=await f.state();
 assert.match(incomplete.analysisIssue,/other.png/);
 const attempt=await f.call(endpoint+'/start',{...f.base,items:[{memberId:base.id,target:{},outputDirectory:f.directory}]});
 assert.equal(attempt.status,409);
 assert.match(attempt.value.error,/other.png/);
 await publishPage(f,other,list);
 await f.restart();
 const {url}=await f.plugin('state');
 const page=await openEditorPage({origin:url});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#canvas-component-series-'+empty.id),'显示系列清单与来源');
 const review=id=>page.$('#canvas-component-series-'+id).children.map(child=>child.textContent).join(' ');
 assert.match(review(change.id),/状态变化.*activity.png.*C01.*选中边缘是否发光/);
 assert.match(review(empty.id),/0 行.*0 件.*共用.*activity.png.*C01.*5,3,35,25.*43,4,73,26/);
 await page.click('#canvas-component-batch-page-'+empty.id);
 assert.equal(page.location.searchParams.get('pageId'),empty.pageId);
 await page.click('#canvas-component-batches-button');
 assert.match(review(empty.id),/共用.*activity.png/);
 await page.click('#canvas-component-series-source-'+empty.id+'-0');
 assert.equal(page.location.searchParams.get('pageId'),base.pageId);
 assert.equal(page.location.searchParams.get('componentId'),'C01');
});

test('插件系列按各页指定层排除共用项，核对实际件数并防止过期引用',async t=>{
 const f=await fixture(t,{series:true});
 const old=await f.prepare(),single=old.workItems.find(i=>i.name==='other.png');
 const collection=list+'| C02 | 蓝星 | 五角星 | 透明PNG | star |\n';
 const listPath=join(f.directory,'other(组件列表).md');
 await writeFile(listPath,collection);
 await f.ok('/api/canvas/component-observation/publish',{target:single.analysisTarget,listPath,listSha256:sha(collection)});
 const batchId=randomUUID(),scope={layer:'奖励',exclude:['小底板']};
 const pageId=old.workItems.find(i=>i.name==='activity2.png').pageId;
 const [base,change,empty,other]=(await f.plugin('prepare',{batchId,selections:[{pageId,analysisTarget:scope}]})).workItems;
 await publishPage(f,other,collection,undefined,[observed,{...observed,componentId:'C02',referenceBBox:[42,5,62,25]}]);
 assert.deepEqual(change.analysisTarget.analysisTarget,scope);
 await publishPage(f,base,list,[normal]);
 await assert.rejects(publishPage(f,change,emptyList,[{...shared,layer:'奖励'}],[]),/activity2.png.*panel.*排除/);
 await publishPage(f,change,variant,[selected],[{...observed,layer:'奖励'}]);
 await publishPage(f,empty,emptyList,[shared],[]);
 const result=await f.plugin('state',{batchId});
 assert.equal(result.seriesValidated,true,result.analysisIssue);
 assert.equal(result.workItems.at(-1).list.rows.length,2);
 assert.equal(result.workItems.at(-1).componentCount,2);
 const fresh=(await f.plugin('prepare',{batchId:randomUUID()})).workItems;
 await publishPage(f,fresh[0],list,[{...normal,color:'紫色'}]);
 const stale=await f.plugin('state',{batchId});
 assert.equal(stale.seriesValidated,false);
 assert.match(stale.analysisIssue,/activity.*C01/);
 assert.equal(stale.workItems[2].list.seriesReview[0].color,'蓝色');
});

test('插件系列定位旧清单的不兼容成员，保留旧文件及观察入口',async t=>{
 const f=await fixture(t,{series:true}),batch=await f.prepare();
 const single=batch.workItems.find(i=>i.name==='other.png');
 const legacy=list.replace('小底板','星标合集（2件）').replace('连续边框','包含 2 件独立星标：①蓝星；②黄星。彼此分离，完整可切');
 const listPath=join(f.directory,'other(组件列表).md');
 await writeFile(listPath,legacy);
 await f.ok('/api/canvas/component-observation/publish',{target:single.analysisTarget,listPath,listSha256:sha(legacy)});
 const result=await f.ok(endpoint+'/prepare',{projectId:f.base.projectId,batchId:randomUUID(),chatAnalysis:true,
  selections:[{pageId:single.pageId}]});
 assert.equal(result.seriesValidated,false);
 assert.match(result.analysisIssue,/other.*C01.*合集/);
 assert.equal(result.workItems[0].list.rows[0].name,'星标合集（2件）');
 assert.equal(await readFile(listPath,'utf8'),legacy);
});

test('批量观察纯灰行保留疑问与原框，整图无可派发时不创建制作目标',async t=>{
 const f=await fixture(t),{workItems:[item]}=await f.prepare();
 const listPath=join(f.directory,item.name.slice(0,-4)+'(组件列表).md');
 await writeFile(listPath,list);
 await f.ok('/api/canvas/component-observation/publish',{target:item.analysisTarget,listPath,listSha256:sha(list),
  observations:[{componentId:'C01',referenceBBox:[2,2,30,20],includes:'连续边框',excludes:'数字',
   evidence:'只见灰态',instanceDetails:[{presentation:{grayscale:1}}],status:'observed',observationMethod:'actual-image-review'}]});
 const {workItems:[ready]}=await f.state();
 assert.equal(ready.productionTarget,null);
 assert.equal(ready.status,'ready');
 assert.match(ready.reason,/C01.*正常参考/);
 assert.deepEqual(ready.list.observations[0].referenceBBox,[2,2,30,20]);
 assert.deepEqual(ready.runs,[]);
 assert.deepEqual(ready.list.approvals,[]);
});

test('系列纯置灰页用零行清单还原原版，重开保留本页文字、层序和可点击状态',async t=>{
 const f=await fixture(t,{series:true}),{projectId}=f.base;
 const [base,child,next,other]=(await f.plugin('prepare')).workItems;
 const source=await publishPage(f,base,list,[normal]);
 assert.equal((await f.plugin('state')).workItems[0].reason,null);
 const gray={...shared,state:'程序置灰',z:2,evidence:'蓝色同款底板仅程序置灰，轮廓材质及边框一致',
  instanceDetails:[{placementId:'left',presentation:{grayscale:1},interactable:false,z:3},
   {placementId:'right',presentation:{grayscale:1},interactable:true,z:1}]};
 const listPath=join(f.directory,'activity2(组件列表).md');
 await writeFile(listPath,emptyList);
 const receipt={target:child.analysisTarget,listPath,listSha256:sha(emptyList),observations:[],seriesObservations:[gray],
  ordinaryTexts:[{content:'已领取',classification:'fixed',purpose:'提示',referenceBBox:[5,29,35,41],evidence:'底板下方',z:2}]};
 const copied=await f.plugin('publish',receipt);
 assert.equal((await f.plugin('publish',receipt)).revisionId,copied.revisionId);
 await publishPage(f,next,variant,[selected]);
 await publishPage(f,other,list);
 const {workItems,seriesValidated}=await f.plugin('state');
 assert.equal(seriesValidated,true);
 assert.equal(workItems[1].list.rows.length,0);
 assert.equal(workItems[1].productionTarget,null);
 assert.equal(workItems[1].list.seriesReview[0].source.sourceSha256,base.source.sha256);
 const target=(item,r)=>({projectId,pageId:item.pageId,sourceVersionId:item.source.id,componentRevision:r.revisionId});
 const origin=target(base,source),dest=target(child,copied);
 const api='/api/canvas/component-restoration',state=async scope=>(await f.ok(api+'/state?'+new URLSearchParams(scope))).restoration;
 assert.equal((await state(dest)).status,'missing');
 const {qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 await qualifyRestorationComponent({ok:f.ok,...origin,directory:f.root});
 const save=async scope=>{
  const {versionId,issues}=await state(scope);
  assert.ok(versionId,JSON.stringify(issues));
  const {revision}=await f.ok('/api/projects/'+projectId);
  const {nodeId}=await f.ok(api+'/generate-node',{...scope,nodeId:scope.sourceVersionId,imageVersionId:scope.sourceVersionId,versionId,revision});
  return '/api/projects/'+projectId+'/pages/'+scope.pageId+'/image-version-canvas/nodes/'+nodeId+'/versions/'+versionId+'/layers';
 };
 const first=await save(origin),second=await save(dest);
 await f.restart();
 const before=await f.ok(first),after=await f.ok(second);
 const [right,text,left]=after.layout.layers;
 assert.deepEqual([right.placementId,text.content,left.placementId],['right','已领取','left']);
 assert.deepEqual([right.interactable,left.interactable],[true,false]);
 assert.deepEqual([right.presentation.grayscale,left.presentation.grayscale],[1,1]);
 assert.deepEqual([left.canvasPlacement.referenceBBox,right.canvasPlacement.referenceBBox],[gray.referenceBBox,...gray.repeatBoxes]);
 assert.equal(left.versionId,before.layout.layers[0].versionId);
 assert.equal(right.versionId,left.versionId);
 assert.equal(after.assets[0].sha256,before.assets[0].sha256);
 assert.equal(after.restoration.list.sha256,sha(emptyList));
 assert.equal(after.restoration.generated.assets[0].source.revisionId,source.revisionId);
 const folder=join(f.root,'跨机交付'),service=new ProjectService(join(f.root,'接收端'));
 const writer=await sharedWriter(service,folder,'系列活动');
 try{
  await writer.page({itemId:child.pageId,name:'活动',wholeVersionId:child.source.id},{
   version:{...after,...after.restoration},original:await readFile(child.analysisTarget.filePath),list:Buffer.from(emptyList),
   assetBytes:async a=>Buffer.from(await (await f.request(a.url)).arrayBuffer())});
  await writer.finish({});
 }finally{await writer.close();}
 const bytes=await readFile(join(folder,'系列活动.layerscene'));
 const {project}=await importSharedProject(service,Readable.from([bytes]));
 const [revision]=project.canvasComponentLists,[page]=project.pages;
 assert.deepEqual(revision.rows.map(row=>[row.id,row.englishName]),[['C01','panel']]);
 assert.deepEqual(revision.importedAssets.map(a=>[a.rowId,a.sha256]),[['C01',after.assets[0].sha256]]);
 assert.deepEqual(revision.observations.map(o=>[o.componentId,o.referenceBBox,o.repeatBoxes]),[['C01',gray.referenceBBox,gray.repeatBoxes]]);
 assert.deepEqual(page.instances.filter(l=>l.type==='image').map(l=>[l.restorationMember.id,l.componentDefinition.id,l.presentation.grayscale,l.placementId]),
  [['C01','C01',1,'right'],['C01','C01',1,'left']]);
 assert.ok(!JSON.stringify(project).includes(source.revisionId));
 assert.deepEqual((await f.plugin('state')).workItems[1].runs,[]);
});

test('系列独立锁标能归属共用底板，来源观察变化只暂停共用件',async t=>{
 const f=await fixture(t,{series:true}),{projectId}=f.base;
 const [base,child]=(await f.plugin('prepare')).workItems;
 const {revisionId}=await publishPage(f,base,list,[normal]);
 const plate={...shared,state:'置灰',instanceDetails:[{z:1,presentation:{grayscale:1}},{z:1}]};
 const lock=list.replace('小底板','锁标').replace('连续边框','独立金锁').replace('panel','lock');
 const icon={...normal,englishName:'lock',subject:'金锁',color:'金色'};
 const link={...observed,referenceBBox:[9,7,19,17],z:4,includes:'金锁',excludes:'底板',instanceDetails:[{owner:'panel',ownerInstance:0,z:4}]};
 await assert.rejects(publishPage(f,child,lock,[plate,icon],[{...link,instanceDetails:[{owner:'panel',ownerInstance:2}]}]),/归属/);
 const result=await publishPage(f,child,lock,[plate,icon],[link]);
 const current=(await f.plugin('state')).workItems[1].list;
 assert.equal(current.observations[0].instanceDetails[0].owner,'panel');
 assert.deepEqual(current.rows.map(r=>r.englishName),['lock']);
 await f.ok('/api/canvas/component-observation/save-position',{projectId,pageId:base.pageId,sourceVersionId:base.source.id,
  sourceSha256:base.source.sha256,componentRevision:revisionId,listSha256:sha(list),observationVersion:0,
  componentId:'C01',presentationChanges:[{componentId:'C01',instance:0,interactable:false}]});
 const target={projectId,pageId:child.pageId,sourceVersionId:child.source.id,componentRevision:result.revisionId};
 const {restoration}=await f.ok('/api/canvas/component-restoration/state?'+new URLSearchParams(target));
 assert.match(restoration.issues.find(i=>i.componentId==='S-panel').reason,/已变化/);
 assert.equal(restoration.total,2);
 const {target:production}=await f.ok('/api/canvas/component-production/prepare',target);
 assert.deepEqual(production.componentIds,['C01']);
});

test('系列混合制作冻结蓝色母版，绿色和两处灰态不占调用，重开后按原回执恢复两页',async t=>{
 const f=await fixture(t,{series:true}),{projectId}=f.base;
 const [base,child,next,other]=(await f.plugin('prepare')).workItems;
 const palette={group:'sign',difference:'color',target:'#4b81bf',evidence:'金边相同，仅底板颜色不同'};
 const green={...normal,englishName:'panel-green',color:'绿色'};
 const listing=list+'| C02 | 绿色底板 | 连续边框 | 透明PNG | panel-green |\n';
 const first=await publishPage(f,base,listing,[normal,green],[
  {...observed,palette,repeatBoxes:[[4,30,34,52]],instanceDetails:[{placementId:'A',interactable:true,z:1},
   {placementId:'B',presentation:{grayscale:1},interactable:false,z:2}]},
  {...observed,componentId:'C02',referenceBBox:[40,3,70,25],palette:{...palette,target:'#269e58'},
   instanceDetails:[{placementId:'C',completeness:.8,interactable:true,z:3}]}]);
 const second=await publishPage(f,child,emptyList,[{...green,state:'灰态',referenceBBox:[5,5,35,27],evidence:'同款仅置灰',
  instanceDetails:[{placementId:'D',presentation:{grayscale:1},interactable:true,actionHint:'查看解锁条件'}]}],[]);
 await publishPage(f,next,variant,[selected]);
 await publishPage(f,other,list);
 const state=await f.plugin('state'),target=state.workItems[0].productionTarget;
 assert.equal(state.seriesValidated,true,state.analysisIssue);
 assert.equal(state.workItems[1].productionTarget,null);
 assert.deepEqual(target.componentIds,['C01']);
 assert.equal(await readFile(target.authorityListPath,'utf8'),listing);
 assert.equal(await readFile(target.listPath,'utf8'),list);
 const outputDirectory=join(f.root,'切图');
 const act=action=>runFile(process.env.LAYERSCENE_PYTHON??'python',['-B',workflow,state.productionRoot,action,f.root,base.filePath,target.listPath,outputDirectory],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 await act('initialize');
 const started=await f.plugin('start',{items:[{memberId:base.id,target,outputDirectory}]});
 assert.equal(started.workItems[0].runs.length,1,started.workItems[0].reason);
 await act('reserve');
 await f.restart();
 for(const action of ['interrupt-save','accept','approve'])await act(action);
 const [run]=(await f.plugin('sync')).workItems[0].runs;
 assert.equal(run.summary.reserved_calls,1);
 assert.equal(run.variants[0].status,'ready',run.variants[0].reason);
 assert.equal(run.variants[0].id,'C02');
 const {requestId}=run;
 await f.ok('/api/canvas/component-production/review',{requestId,planDigest:run.colorPlan.digest,baseId:'C01',versionIds:[run.variants[0].versionId],verdict:'adopt'});
 async function save(item,{revisionId}){
  const scope={projectId,pageId:item.pageId,sourceVersionId:item.source.id,componentRevision:revisionId};
  const api='/api/canvas/component-restoration';
  const {restoration:{versionId,issues}}=await f.ok(api+'/state?'+new URLSearchParams(scope));
  assert.ok(versionId,JSON.stringify(issues));
  const {revision}=await f.ok('/api/projects/'+projectId);
  const {nodeId}=await f.ok(api+'/generate-node',{...scope,nodeId:item.source.id,imageVersionId:item.source.id,versionId,revision});
  return (await f.ok('/api/projects/'+projectId+'/pages/'+item.pageId+'/image-version-canvas/nodes/'+nodeId+'/versions/'+versionId+'/layers')).layout.layers;
 }
 const layers=[...await save(base,first),...await save(child,second)];
 assert.deepEqual(layers.map(l=>[l.placementId,l.presentation?.grayscale??0,l.interactable]),[['A',0,true],['B',1,false],['C',0,true],['D',1,true]]);
 assert.equal(layers[0].versionId,layers[1].versionId);
 assert.equal(layers[2].versionId,layers[3].versionId);
 assert.equal(new Set(layers.map(l=>l.versionId)).size,2);
});

import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
test('系列全复用页可改共享件状态，跨文字校验交互并保存重开',browserTestOptions,async t=>{
 const f=await fixture(t,{series:true}),{projectId}=f.base;
 const [base,child]=(await f.plugin('prepare')).workItems;
 await publishPage(f,base,list,[normal]);
 const gray={...shared,instanceDetails:[{placementId:'left',controlId:'button',presentation:{grayscale:1},interactable:false},
   {placementId:'right',interactable:true}]};
 const listPath=join(f.directory,'activity2(组件列表).md');
 await writeFile(listPath,emptyList);
 const {revisionId}=await f.plugin('publish',{target:child.analysisTarget,listPath,listSha256:sha(emptyList),observations:[],seriesObservations:[gray],
  ordinaryTexts:[{content:'已领取',classification:'fixed',purpose:'提示',referenceBBox:[5,29,35,41],evidence:'底板下方',z:2,controlId:'button',interactable:false}]});
 const target={projectId,pageId:child.pageId,sourceVersionId:child.source.id,componentRevision:revisionId};
 const conflict=await f.call('/api/canvas/component-observation/save-position',{...target,sourceSha256:child.source.sha256,
  listSha256:sha(emptyList),observationVersion:0,presentationChanges:[{textIndex:0,controlId:'button',interactable:true}]});
 assert.match(conflict.value.error??'',/交互提示矛盾/);
 const browser=await openIsolatedEdge(t,f.root);if(!browser)return;
 try{
  const {call,evaluate,wait}=browser,url=new URL(f.origin());
  url.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId:child.pageId,componentSource:child.source.id,componentRevision:revisionId});
  await call('Page.navigate',{url:url.href});
  const field=id=>'document.getElementById("'+id+'")';
  const select=field('canvas-observation-select-S-panel');
  await wait(select+'?.getClientRects().length');
  await evaluate(select+'.click()');
  await evaluate(field('presentation-panel')+'.click()');
  await wait(field('presentation-gray-0')+'?.getClientRects().length');
  await evaluate(field('presentation-gray-0')+'.value="0";'+field('presentation-click-0')+'.value="true";'+field('presentation-save-0')+'.click()');
  await wait(field('canvas-observation-edit-status')+'.textContent.includes("已保存实例状态")');
 }finally{await browser.close();}
 await f.restart();
 const {list:reopened}=await f.ok('/api/canvas/component-observation/prepare',target);
 assert.equal(reopened.rows.length,0);
 const [left,right]=reopened.seriesReview[0].instanceDetails;
 assert.equal(left.presentation.grayscale,0);
 assert.equal(left.interactable,true);
 assert.equal(right.interactable,true);
 assert.equal(reopened.ordinaryTexts[0].interactable,true);
 assert.equal(reopened.approvals.length,0);
});
