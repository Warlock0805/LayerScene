import {fixtureProductionReview} from '../../test-support/production-review.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir, rename, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {pngSize} from '../../src/editor/png.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createContinuousCreation } from '../../src/editor/continuous-creation.js';
import { formalStyleFixture } from '../../test-support/formal-style-fixture.js';
import { advanceAssemblyBatch } from '../../src/editor/scene-assembly.js';
import { retireUnstartedBatch, unstartedBatchRetirementState } from '../../src/editor/unstarted-batch-retirement.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-export-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'交付工程',width:160,height:96});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await service.importPng(p.id,{name:'胜利',bytes:png,artworkText:'胜利'});
 await service.addText(p.id,{name:'价格',content:'120'});
 return {service,p,png};
}

test('同一素材的多种设计尺寸分别导出，高清原件可选且冻结版本保持原样',async t=>{
 const {service,p,png}=await fixture(t);
 const page=service.current(p.id).pages[0],[image,text]=page.instances;
 const {versionId,componentId}=image;
 await service.transform(p.id,image.id,{x:4,y:5,width:40,height:24,rotation:90});
 for(const [operationId,width] of [['place-a',80],['place-b',40]]){
  await service.placeImportedVersion(p.id,{pageId:page.id,versionId,componentId,operationId});
  await service.transform(p.id,service.current(p.id).pages[0].instances.at(-1).id,{x:1,y:2,width,height:24});
 }
 for(const includeOriginals of [false,true]){
  const snapshot=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
  const input={exportId:snapshot.id,png:png.toString('base64'),fonts:[{instanceId:text.id,fontFamily:'sans-serif',available:true}],
   ...(includeOriginals?{includeOriginals}:{})};
  const result=await service.finishPageExport(p.id,input);
  const file=async path=>(await service.exportFile(p.id,result.id,path)).bytes;
  const {layers}=JSON.parse(await file('layout.json')),manifest=JSON.parse(await file('manifest.json'));
  assert.equal(layers[0].rotation,90);
  assert.deepEqual(layers.filter(l=>l.type==='image').map(l=>l.width),[40,80,40]);
  assert.equal(layers[0].asset,layers[3].asset);
  assert.notEqual(layers[0].asset,layers[2].asset);
  assert.equal(manifest.assets.length,2);
  assert.equal(manifest.guide,'程序实现说明.md');
  const guide=(await file(manifest.guide)).toString();
  assert.match(guide,/全部使用正常贴图/);
  assert.match(guide,/交互.*待核对/);
  for(const value of [page.id,versionId,text.id,'120',layers[0].asset,layers[2].asset,layers[3].id])assert.ok(guide.includes(value),value);
  assert.deepEqual(manifest.files.map(f=>f.path),result.files.filter(p=>p!=='manifest.json'));
  for(const entry of manifest.files){
   const bytes=await file(entry.path);
   assert.equal(entry.bytes,bytes.length);
   assert.equal(entry.sha256,createHash('sha256').update(bytes).digest('hex'));
  }
  for(const layer of layers.filter(l=>l.type==='image')){
   const bytes=await file(layer.asset);
   assert.deepEqual(pngSize(bytes),{width:layer.width,height:layer.height});
   const meta=manifest.assets.find(asset=>asset.path===layer.asset);
   assert.equal(meta.sha256,createHash('sha256').update(bytes).digest('hex'));
   assert.deepEqual([meta.width,meta.height],[layer.width,layer.height]);
  }
  const originals=result.files.filter(path=>path.startsWith('originals/'));
  assert.equal(originals.length,includeOriginals?1:0);
  if(includeOriginals)assert.deepEqual(await file(originals[0]),png);
  assert.deepEqual(await service.asset(p.id,versionId),png);
  await assert.rejects(service.finishPageExport(p.id,{...input,includeOriginals:!includeOriginals}),/选项/);
 }
});

test('重新采用历史分析后，导出当前采用清单的组件、普通文字与缺件范围',async t=>{
 const {service,p,png}=await fixture(t),planning=createReferencePlanning(service),creation=createContinuousCreation(service,planning),page=service.current(p.id).pages[0];
 const uploaded=await planning.upload(p.id,{name:'scope.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const scope={pageId:page.id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}};
 async function analyze(instructions,name){
  let record;
  await creation.analyze(p.id,{...scope,instructions},async input=>{record={...input,...await planning.hooks.prepareRequest(input),status:'queued'};await planning.hooks.onRecordChange(record);return record;});
  const applied=await planning.hooks.completeRequest(record,{result:{projectId:p.id,pageId:page.id,inputDigest:record.context.inputDigest,rows:[{id:'C01',name,description:`${name}底板，排除${name}文案`,outputType:'透明PNG',englishName:name.toLowerCase()}],ordinaryTexts:[{content:`${name}文案`,classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
  assert.equal(applied.status,'applied',applied.message);record.status='completed';await planning.hooks.onRecordChange(record);
  return planning.state(p.id).draft;
 }
 const selected=await analyze('分析范围A','A'),latest=await analyze('分析范围B','B');
 await creation.analyze(p.id,{...scope,instructions:'分析范围A'},()=>assert.fail('重新采用原分析不应创建请求'));
 assert.equal(creation.inspect(p.id,page.id).draft.digest,selected.digest);
 const snapshot=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
 assert.equal(snapshot.listDigest,selected.digest);
 assert.notEqual(snapshot.listDigest,latest.digest);
 assert.deepEqual(snapshot.layout.ordinaryTexts.map(t=>t.content),['A文案']);
 assert.deepEqual(snapshot.quality.issues.filter(i=>i.kind==='component').map(i=>i.componentId),['C01']);
 assert.equal(snapshot.quality.issues.find(i=>i.kind==='component').message,'清单成员待交付：A');
 const result=await service.finishPageExport(p.id,{exportId:snapshot.id,png:png.toString('base64'),fonts:[{instanceId:page.instances[1].id,fontFamily:'sans-serif',available:true}]});
 const markdown=(await service.exportFile(p.id,result.id,'components.md')).bytes.toString('utf8');
 assert.equal(markdown,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | A | A底板，排除A文案 | 透明PNG | a |\n');
 await t.test('生成预览期间改选分析会拒绝旧清单交付并保留当前选择',async()=>{
  const frozen=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
  await creation.analyze(p.id,{...scope,instructions:'分析范围B'},()=>assert.fail('应采用已有分析'));
  assert.equal(service.current(p.id).revision,frozen.revision,'分析选择本身不改变页面修订');
  await assert.rejects(service.finishPageExport(p.id,{exportId:frozen.id,png:png.toString('base64'),fonts:[{instanceId:page.instances[1].id,fontFamily:'sans-serif',available:true}]}),/工程已变化/);
  assert.equal(creation.inspect(p.id,page.id).draft.digest,latest.digest);
  await creation.analyze(p.id,{...scope,instructions:'分析范围A'},()=>assert.fail('应采用已有分析'));
 });
 await t.test('另一页没有分析选择时导出该页最新清单，当前采用范围仍属于原页',async()=>{
  await service.createPage(p.id,{operationId:'export-another-page',name:'另一页',width:160,height:96});
  const otherPage=service.current(p.id).pages[1];let otherLatest;
  for(const name of ['旧详情','新详情']){
   const {context}=await planning.hooks.prepareRequest({text:name,context:{projectId:p.id,pageId:otherPage.id,referenceIds:[ref.id],visualBasis:scope.visualBasis}});
   const result=await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:otherPage.id,inputDigest:context.inputDigest,rows:[{id:'C01',name,description:'完整详情底板',outputType:'透明PNG',englishName:'details'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
   assert.equal(result.status,'applied',result.message);otherLatest=planning.state(p.id).draft;
  }
  const other=await service.preparePageExport(p.id,{pageId:otherPage.id,revision:service.current(p.id).revision});
  assert.equal(other.listDigest,otherLatest.digest);assert.deepEqual(other.layout.ordinaryTexts,[]);
  assert.equal(other.quality.issues.find(i=>i.kind==='component').message,'清单成员待交付：新详情');
  const original=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
  assert.equal(original.listDigest,selected.digest);assert.deepEqual(original.layout.ordinaryTexts.map(t=>t.content),['A文案']);
 });
 await t.test('新分析尚未成稿时允许导出最近旧成果，继续阻止按新范围制作',async()=>{
  await creation.analyze(p.id,{...scope,instructions:'分析范围C'},async input=>{const record={...input,...await planning.hooks.prepareRequest(input),status:'queued'};await planning.hooks.onRecordChange(record);return record;});
  assert.equal(creation.inspect(p.id,page.id).analysis.isCurrentDraft,false);
  const old=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
  assert.equal(old.listDigest,latest.digest);assert.deepEqual(old.layout.ordinaryTexts.map(t=>t.content),['B文案']);
  await assert.rejects(creation.create(p.id,{pageId:page.id,listDigest:latest.digest,componentIds:['C01']}),/新分析尚未形成适用清单/);
  assert.equal(planning.state(p.id).approvals.length,0);
 });
});

test('永久停止的历史批次保留详情，当前完整装配与原底图未审状态分别导出',async t=>{
 const f=await formalStyleFixture(t),{service,id,pageId,png,batch}=f,planning=createReferencePlanning(service),draft=planning.state(id).draft;
 await planning.approve(id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'核对未开始范围后永久停止',actor:'user',purpose:'production'});
 const approval=planning.state(id).approvals.at(-1),old=await service.createAssemblyBatch(id,{operationId:'unstarted-export-history',pageId,listDigest:draft.digest,confirmation:{productionReview:fixtureProductionReview(draft)},members:[{componentId:'C01',approvalId:approval.id,maxCalls:1}]});
 await advanceAssemblyBatch(service,id,{batchId:old.id,enabled:false},()=>assert.fail('导出与停止不应派发制作'));
 for(const name of ['原底图','原蒙层'])await service.importPng(id,{pageId,name,bytes:png});
 const state=service.assemblyState(id,batch.id);await service.reviewAssembly(id,{batchId:batch.id,pageDigest:state.pageDigest,status:'pass',reviewer:'受控独立整屏观察',evidence:'原底图与蒙层保留，当前明确成员完整装配'});assert.equal(service.assemblyState(id,batch.id).status,'complete');
 const prepare=()=>service.preparePageExport(id,{pageId,revision:service.current(id).revision}),paused=await prepare();assert.equal(paused.quality.status,'partial');assert.equal(paused.quality.issues.some(i=>i.kind==='assembly'&&i.batchId===old.id),true,'暂停未停止的原批次继续报告缺件');
 await retireUnstartedBatch(service,id,{...unstartedBatchRetirementState(service,id,old.id),operationId:'retire-export-history',evidence:'已核对本独立批准无执行、调用和交付，永久停止原批次'});
 const before=structuredClone(service.current(id)),snapshot=await prepare();assert.equal(snapshot.quality.status,'unreviewed','已停止历史不构成当前缺件，原底图仍待审核');assert.equal(snapshot.quality.issues.some(i=>i.kind==='assembly'&&i.batchId===old.id),false);assert.deepEqual(snapshot.quality.currentBatchIds,[batch.id]);assert.equal(snapshot.quality.assembly.find(b=>b.batchId===old.id).status,'partial','历史缺件事实继续保留');assert.deepEqual(snapshot.quality.unreviewed.map(i=>i.instanceId),before.pages[0].instances.filter(n=>['原底图','原蒙层'].includes(n.name)).map(n=>n.id));assert.deepEqual(service.current(id),before);
 const reopened=new ProjectService(service.root,{reuseAdapter:f.adapter});await reopened.open(id);const cold=await reopened.preparePageExport(id,{pageId,revision:reopened.current(id).revision});assert.equal(cold.quality.status,'unreviewed');assert.deepEqual(cold.quality.currentBatchIds,[batch.id]);assert.equal(cold.quality.assembly.find(b=>b.batchId===old.id).status,'partial');assert.deepEqual(cold.quality.unreviewed,snapshot.quality.unreviewed);assert.deepEqual(cold.assets.map(a=>a.sha256),snapshot.assets.map(a=>a.sha256));assert.deepEqual(reopened.current(id).executionStops,before.executionStops);
});

test('当前页导出冻结原图与完整布局，交付设计尺寸并保留艺术字、文字与版本归属',async t=>{
 const {service,p,png}=await fixture(t),current=service.current(p.id),page=current.pages[0],image=page.instances[0];
 await service.transform(p.id,image.id,{x:12,y:18,width:80,height:48,rotation:15});
 await service.layers(p.id,{action:'group',ids:page.instances.map(n=>n.id)});
 const prepared=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
 assert.equal(prepared.layout.coordinates.origin,'top-left');assert.equal(prepared.layout.coordinates.unit,'px');
 assert.equal(prepared.layout.layers[0].versionId,image.versionId);assert.equal(prepared.layout.layers[0].artworkText,'胜利');
 assert.deepEqual(prepared.layout.layers.map(n=>[n.z,n.x,n.y]),[[0,12,18],[1,24,24]]);
 assert.equal(prepared.layout.layers[1].content,'120');assert.equal(prepared.layout.layers[1].style.fontFamily,'sans-serif');
 assert.equal(prepared.layout.groups.length,1);assert.equal(prepared.quality.status,'unreviewed');
 const result=await service.finishPageExport(p.id,{exportId:prepared.id,png:png.toString('base64'),fonts:[{instanceId:page.instances[1].id,fontFamily:'sans-serif',available:true}]});
 const design=await service.exportFile(p.id,result.id,`assets/${image.versionId}.png`);
 assert.deepEqual(pngSize(design.bytes),{width:80,height:48});
 assert.deepEqual(await service.asset(p.id,image.versionId),png);
 const layout=JSON.parse((await service.exportFile(p.id,result.id,'layout.json')).bytes);
 assert.equal(layout.pageDigest,prepared.layout.pageDigest);
 const manifest=JSON.parse((await service.exportFile(p.id,result.id,'manifest.json')).bytes);
 assert.equal(manifest.files.find(f=>f.path===`assets/${image.versionId}.png`).sha256,createHash('sha256').update(design.bytes).digest('hex'));
 assert.equal(service.current(p.id).revision,prepared.revision);
});

test('导出核对组件当前合格来源，审核依赖缺失时准确降级并保留可用原PNG',async t=>{
 const f=await formalStyleFixture(t),input={pageId:f.pageId,revision:f.service.current(f.id).revision};
 const before=await f.service.preparePageExport(f.id,input);
 assert.equal(before.quality.status,'qualified');assert.equal(before.layout.layers[0].quality,'qualified');
 await rename(f.reference.path,f.reference.path+'.unavailable');
 const after=await f.service.preparePageExport(f.id,input);
 assert.equal(after.quality.status,'partial');assert.equal(after.layout.layers[0].quality,'unreviewed');
 const issue=after.quality.issues.find(i=>i.instanceId===f.binding.instanceId&&i.versionId===f.binding.versionId);
 assert.match(issue.message,/合格来源不可用.*原审核证据或交付原图缺失/);
 assert.equal(after.layout.layers[0].assetStatus,'available');
 assert.deepEqual(Buffer.from(after.assets[0].png,'base64'),f.png);
});

test('装配背景经公开入口调整保存重开后，导出保留单图类型、具体版本与独立文字',async t=>{
 const f=await formalStyleFixture(t),{server,origin}=await startTestServer(()=>createEditorServer({service:f.service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],base=`${origin}/api/projects/${f.id}`;
 const post=async(action,input)=>{const response=await fetch(`${base}/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 await post('transform',{pageId:f.pageId,instanceId:f.binding.instanceId,changes:{x:37,y:19,width:420,height:210}});
 const added=await post('text',{pageId:f.pageId,content:'可编辑的独立文案'}),text=added.pages[0].instances.find(n=>n.type==='text');
 await post(`text/${text.id}`,{pageId:f.pageId,content:'最终文案',style:{fontSize:28,stroke:{width:2,color:'#112233'}}});
 await post('save',{});const reopened=await post('open',{});
 const snapshot=await post('prepare-export',{pageId:f.pageId,revision:reopened.revision}),image=snapshot.layout.layers.find(n=>n.id===f.binding.instanceId),ordinary=snapshot.layout.layers.find(n=>n.id===text.id);
 assert.equal(image.outputType,'单图');assert.equal(snapshot.assets[0].outputType,'单图');
 assert.deepEqual([image.x,image.y,image.width,image.height],[37,19,420,210]);assert.equal(image.versionId,f.binding.versionId);
 assert.equal(ordinary.content,'最终文案');assert.equal(ordinary.style.fontSize,28);assert.deepEqual(ordinary.style.stroke,{width:2,color:'#112233'});
 assert.deepEqual(Buffer.from(snapshot.assets[0].png,'base64'),f.png);assert.equal(snapshot.quality.assembly[0].qualified,1);assert.equal(snapshot.quality.assembly[0].layout.status,'pending');
});

test('迁移副本导出通过本地合格档案核对质量，档案依赖损坏时保留原PNG并定位问题',async t=>{
 const f=await formalStyleFixture(t),archive=await f.service.backupProject(f.id),copy=new ProjectService(join(f.root,'copy'));
 const {project}=await copy.importProject({archive});
 await rename(f.service.directory(f.id),f.service.directory(f.id)+'-unavailable');
 const input={pageId:f.pageId,revision:copy.current(project.id).revision},before=await copy.preparePageExport(project.id,input);
 assert.equal(before.quality.status,'qualified');assert.equal(before.layout.layers[0].quality,'qualified');
 assert.deepEqual(Buffer.from(before.assets[0].png,'base64'),f.png);
 await writeFile(join(copy.directory(project.id),f.reference.file),'corrupt-archived-reference');
 const damaged=await copy.preparePageExport(project.id,input);
 assert.equal(damaged.quality.status,'partial');assert.equal(damaged.layout.layers[0].quality,'unreviewed');
 assert.match(damaged.quality.issues.find(i=>i.kind==='qualification').message,/历史依赖摘要不符/);
 assert.deepEqual(Buffer.from(damaged.assets[0].png,'base64'),f.png);
});

test('五列权威清单随当前页交付，艺术字来自已批准归属，未关联普通文字准确报告',async t=>{
 const {service,p,png}=await fixture(t),planning=createReferencePlanning(service),page=service.current(p.id).pages[0];
 const uploaded=await planning.upload(p.id,{name:'visual.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'确定文字归属',context:{projectId:p.id,pageId:page.id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:page.id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'胜利艺术字',description:'胜利；排除120数值',outputType:'透明PNG',englishName:'victory'}],ordinaryTexts:[{content:'120',classification:'variable',owner:'独立文字层'}],artworkTexts:[{content:'胜利',componentId:'C01'}],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;await planning.approve(p.id,{digest:d.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格停止',actor:'user',purpose:'production'});
 const a=planning.state(p.id).approvals[0],delivery=async()=>({path:ref.path,sha256:ref.sha256,info:{controlled:true},summary:{qualification:{all_qualified:true}}}),generation=createComponentGeneration(service,{adapter:delivery});
 service.reuseAdapter=delivery;
 const record={requestId:'export-approved-artwork',text:'按清单交付',...await generation.hooks.prepareRequest({requestId:'export-approved-artwork',text:'按清单交付',context:{projectId:p.id,pageId:page.id,approvalId:a.id,componentId:'C01',maxCalls:1}})};
 const delivered=await generation.hooks.completeRequest(record,{result:{taskId:record.context.id},source:{host:'controlled',interface:'test',responseId:'approved-artwork'}});
 const snapshot=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
 assert.equal(snapshot.layout.layers.find(l=>l.id===delivered.binding.instanceId).artworkText,'胜利');
 assert.equal(snapshot.layout.layers.find(l=>l.id===delivered.binding.instanceId).outputType,'透明PNG');
 assert.equal(snapshot.quality.issues.some(i=>i.kind==='text-association'),true,'同文案人工文字不能冒充明确关联');
 const result=await service.finishPageExport(p.id,{exportId:snapshot.id,png:png.toString('base64'),fonts:[{instanceId:page.instances[1].id,fontFamily:'sans-serif',available:true}]});
 const markdown=(await service.exportFile(p.id,result.id,'components.md')).bytes.toString('utf8');
 const manifest=JSON.parse((await service.exportFile(p.id,result.id,'manifest.json')).bytes);
 assert.equal(manifest.assets.find(a=>a.versionId===delivered.binding.versionId).outputType,'透明PNG');
 assert.equal(markdown,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 胜利艺术字 | 胜利；排除120数值 | 透明PNG | victory |\n');
 await t.test('当前清单布局合格后，历史未完成批次只留详情，不成为当前缺件',async()=>{
  const old=await service.createAssemblyBatch(p.id,{operationId:'export-history',pageId:page.id,listDigest:d.digest,members:[{componentId:'C01',approvalId:a.id,maxCalls:1}]});
  await planning.revise(p.id,{...d,baseDigest:d.digest,visualNotes:'当前清单修订'});const currentList=planning.state(p.id).draft;
  const batch=await service.createAssemblyBatch(p.id,{operationId:'export-current',pageId:page.id,listDigest:currentList.digest,confirmation:{productionReview:fixtureProductionReview(currentList)},members:[{componentId:'C01',approvalId:a.id,maxCalls:1}]});
  const placement={x:0,y:0,width:160,height:96,rotation:0};
  const layout=await service.planAssembly(p.id,{batchId:batch.id,sourceReferenceId:ref.id,sourceSha256:ref.sha256,evidence:'受控当前清单布局依据',images:[{componentId:'C01',instanceId:delivered.binding.instanceId,versionId:delivered.binding.versionId,referenceBBox:[0,0,160,96],placement,z:0,evidence:'受控明确图片关联'}],texts:[{textRef:batch.texts[0].textRef,instanceId:page.instances[1].id,placement,style:page.instances[1].style,z:1,evidence:'受控明确独立数值关联'}]});
  const applied=await service.applyAssembly(p.id,{batchId:batch.id,planDigest:layout.digest,operationId:'export-current-layout'});
  await service.reviewAssembly(p.id,{batchId:batch.id,pageDigest:applied.state.pageDigest,status:'pass',reviewer:'controlled',evidence:'受控布局对照结果'});
  const current=await service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
  assert.equal(service.assemblyState(p.id,old.id).status,'partial');assert.equal(service.assemblyState(p.id,batch.id).status,'complete');
  assert.equal(current.quality.status,'unreviewed','人工导入组件待审核，历史批次不将当前页错误标成缺件');
  assert.equal(current.quality.issues.some(i=>i.kind==='assembly'&&i.batchId===old.id),false);
 });
});

test('损坏素材、缺失字体与缺件保留准确状态，失败保护已有交付并可重新导出',async t=>{
 const {service,p,png}=await fixture(t),page=service.current(p.id).pages[0],image=page.instances[0],text=page.instances[1];
 const prepare=()=>service.preparePageExport(p.id,{pageId:page.id,revision:service.current(p.id).revision});
 const first=await prepare(),one=await service.finishPageExport(p.id,{exportId:first.id,png:png.toString('base64'),fonts:[{instanceId:text.id,fontFamily:'sans-serif',available:true}]});
 await writeFile(join(service.directory(p.id),'assets',`${image.versionId}.png`),Buffer.from('damaged'));
 const damaged=await prepare();assert.equal(damaged.quality.status,'partial');assert.equal(damaged.assets.length,0);assert.match(damaged.quality.issues[0].message,/胜利.*素材无效/);
 const two=await service.finishPageExport(p.id,{exportId:damaged.id,png:png.toString('base64'),fonts:[{instanceId:text.id,fontFamily:'sans-serif',available:false}]});
 assert.equal(two.quality.status,'partial');assert.equal(two.files.some(f=>f.startsWith('assets/')),false);assert.equal(two.quality.issues.some(i=>i.kind==='font'&&i.instanceId===text.id),true);
 assert.deepEqual((await service.exportFile(p.id,one.id,`assets/${image.versionId}.png`)).bytes,png);
 await assert.rejects(service.exportFile(p.id,one.id,'../../project.json'),/标识无效/);
 assert.equal(service.current(p.id).pages[0].instances.length,2);
 await writeFile(join(service.directory(p.id),'assets',`${image.versionId}.png`),png);
 const third=await prepare(),root=join(service.directory(p.id),'exports'),destination=join(root,third.id);
 const finish={exportId:third.id,png:png.toString('base64'),fonts:[{instanceId:text.id,fontFamily:'sans-serif',available:true}]};
 await mkdir(destination);
 const occupied=join(destination,'existing.txt');
 await writeFile(occupied,'受控发布冲突');
 await assert.rejects(service.finishPageExport(p.id,finish),/导出失败/);
 assert.equal(await readFile(occupied,'utf8'),'受控发布冲突');
 await rm(occupied);
 await rmdir(destination);
 assert.equal((await service.finishPageExport(p.id,finish)).id,third.id);
 assert.deepEqual((await service.exportFile(p.id,third.id,'preview.png')).bytes,png);
 assert.equal((await readdir(root)).some(name=>name.startsWith('.pending-'+third.id)),false);
 assert.deepEqual((await service.exportFile(p.id,one.id,'preview.png')).bytes,png);
});

test('新快照导出成功后重开面板不会恢复先前的迟到失败',async t=>{
 const {service,p,png}=await fixture(t),attempts=[];
 const finish=service.finishPageExport.bind(service);
 service.finishPageExport=(id,input)=>{
  attempts.push(input.exportId);
  if(attempts.length===1)throw service.editError('受控写入失败',500);
  return finish(id,input);
 };
 const {server,origin}=await startTestServer(()=>createEditorServer({service,codex:{
  routing:false,threadId:'00000000-0000-0000-0000-000000000001',
  transport:{async submit(){assert.fail('导出不派发聊天请求');}}
 }}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const page=await openEditorPage({origin,projectId:p.id,previewPng:png.toString('base64')});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#export-button');
 const gate=page.delayNextResponse({path:'/api/projects/'+p.id+'/finish-export'});
 const first=page.click('#export-generate');
 await gate.arrived;
 try{
  await page.click('#export-back');
  await page.click('#export-button');
 }finally{gate.release();}
 await first;
 await page.click('#export-generate');
 assert.match(page.$('#export-status').textContent,/导出已完成/);
 assert.equal(attempts.length,2);
 assert.notEqual(attempts[0],attempts[1]);
 await page.click('#export-back');
 await page.click('#export-button');
 assert.match(page.$('#export-generate').textContent,/导出设计尺寸组件/);
});

test('HTTP导出入口校验凭据，迟到预览不覆盖新编辑，交付文件只能读取固定清单',async t=>{
 const {service,p,png}=await fixture(t);const {server}=await startTestServer(()=>createEditorServer({service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){return {};}}}}));
 t.after(()=>new Promise(r=>server.close(r)));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const post=(path,body,authorized=true)=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...(authorized?{'X-LayerScene-Token':token}:{})},body:JSON.stringify(body)});
 const base=`/api/projects/${p.id}`,input={pageId:p.pages[0].id,revision:service.current(p.id).revision};
 assert.equal((await post(base+'/prepare-export',input,false)).status,403);
 const response=await post(base+'/prepare-export',input);assert.equal(response.status,200);const snapshot=await response.json();
 await service.updateText(p.id,p.pages[0].instances[1]?.id??service.current(p.id).pages[0].instances[1].id,{content:'新编辑'});
 const finished=await post(base+'/finish-export',{exportId:snapshot.id,png:png.toString('base64'),fonts:[]});
 assert.equal(finished.status,409);assert.match((await finished.json()).error,/工程已变化/);
 assert.equal(service.current(p.id).pages[0].instances[1].content,'新编辑');
});

test('采用分层稿优先按冻结清单的英文名导出，重复尺寸共用，无法核实的图层保留版本标识',async()=>{
 const {capturePageExport}=await import('../../src/editor/page-export.js');
 const page={id:'page',instances:[],imageVersionCanvas:{adoptions:[{kind:'layered',nodeId:'node',versionId:'saved'}]}};
 const project={id:'project',pages:[page],versions:[],components:[]};
 const rows=[{id:'C01',englishName:'mountain-sky'},{id:'C02',englishName:'item-icon'}];
 const layers=['one','one','two','three'].map((versionId,i)=>({type:'image',versionId,
  restorationMember:i<3?{id:'C01',key:'mountain-sky'}:{id:'C02',key:'unverified'}}));
 const frozen={layout:{layers},assets:layers.map(l=>({versionId:l.versionId})),restoration:{list:{rows}}};
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const api={layeredImageVersions:{layers:async()=>frozen,asset:async()=>png}};
 const {snapshot}=await capturePageExport(api,project.id,project,page);
 assert.deepEqual(snapshot.layout.layers.map(l=>l.asset),['assets/mountain-sky.png','assets/mountain-sky.png','assets/mountain-sky-2.png','assets/three.png']);
});
