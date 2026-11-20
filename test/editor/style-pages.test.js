import {fixtureProductionReview} from '../../test-support/production-review.js';
import { comparisonReview } from '../../test-support/visual-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import { formalStyleFixture } from '../../test-support/formal-style-fixture.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createVisualDrafts } from '../../src/editor/visual-drafts.js';
import { createStylePages } from '../../src/editor/style-pages.js';

async function fixture(t){const f=await formalStyleFixture(t);f.formal=(await f.service.finalizeStyle(f.id,f.input)).version;f.planning=createReferencePlanning(f.service);f.visual=createVisualDrafts(f.service,f.planning);f.pages=createStylePages(f.service,{planning:f.planning,visual:f.visual});return f;}
const requirements={operationId:'new-reward',name:'领取成功',width:500,height:250,content:'保留完整背景，普通文字：领取成功、继续、100',instructions:'沿用青绿暖金与圆角木纹造型'};
test('明确尺寸内容和正式版本后建立独立目标，冻结真实风格与合格版本，重开和重传保持原页',async t=>{
 const f=await fixture(t),before=structuredClone(f.service.current(f.id).pages[0]),formal=JSON.parse(JSON.stringify(f.formal));
 await assert.rejects(f.pages.start(f.id,{...requirements,styleVersionId:'missing',sourcePageId:f.pageId}),/正式/);
 await assert.rejects(f.pages.start(f.id,{...requirements,content:'',styleVersionId:f.formal.id,sourcePageId:f.pageId}),/内容/);
 const result=await f.pages.start(f.id,{...requirements,styleVersionId:f.formal.id,sourcePageId:f.pageId});
 assert.equal(result.project.pages.length,2);assert.deepEqual(result.project.pages[0],before);assert.notEqual(result.creation.pageId,f.pageId);assert.equal(result.creation.styleVersionId,f.formal.id);assert.deepEqual(result.creation.style.rules,formal.rules);assert.equal(result.creation.style.components[0].version.id,f.binding.versionId);
 const again=await f.pages.start(f.id,{...requirements,styleVersionId:f.formal.id,sourcePageId:f.pageId});assert.equal(again.creation.id,result.creation.id);assert.equal(again.project.pages.length,2);
 await f.service.save(f.id);await f.service.open(f.id);assert.deepEqual(f.service.current(f.id).styleLibrary.versions[0],formal);assert.equal(f.pages.inspect(f.id,result.creation.id).creation.pageId,result.creation.pageId);
});

async function started(t){const f=await fixture(t);f.c=(await f.pages.start(f.id,{...requirements,styleVersionId:f.formal.id,sourcePageId:f.pageId})).creation;return f;}
function reuseResult(f,context){return {projectId:f.id,pageId:f.c.pageId,inputDigest:context.inputDigest,styleVersionId:f.formal.id,creationId:f.c.id,rows:[{id:'C01',name:'背景',description:'完整背景，不包含领取成功、继续和100文字',outputType:'单图',englishName:'background'}],ordinaryTexts:[{content:'领取成功',classification:'fixed',owner:'独立文字层'},{content:'继续',classification:'fixed',owner:'独立文字层'},{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[],mappings:[{componentId:'C01',usage:'reuse',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,assessment:'造型圆角，功能背景，无固定文字，青绿暖金，木纹材质，普通状态适用'}],layout:{evidence:'对照实际原图与目标需求确定布局；待用户查看合成预览',images:[{componentId:'C01',sourceBBox:[0,0,500,250],placement:{x:0,y:0,width:500,height:250},z:0,evidence:'完整背景显示于目标页'}],texts:[{textIndex:0,placement:{x:30,y:30,width:200,height:30},style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,evidence:'标题独立于背景'},{textIndex:1,placement:{x:100,y:170,width:120,height:30},style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:2,evidence:'操作文案独立'},{textIndex:2,placement:{x:120,y:90,width:100,height:30},style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:3,evidence:'数值独立'}]}};}
async function analyzed(f){let dispatched;await f.pages.analyze(f.id,{creationId:f.c.id},async input=>{dispatched=input;return {requestId:input.requestId,status:'queued'};});const prepared=await f.pages.hooks.prepareRequest(dispatched);const record={...dispatched,...prepared};const result=await f.pages.hooks.completeRequest(record,{result:reuseResult(f,record.context)});assert.equal(result.status,'applied');return record;}
test('同风格规划的文字效果进入完整预览并按原样装配为可编辑文字',async t=>{
 const f=await started(t),original=structuredClone(f.service.current(f.id).styleLibrary.versions[0]);let envelope;
 await f.pages.analyze(f.id,{creationId:f.c.id},async input=>(envelope=input,{}));const record={...envelope,...await f.pages.hooks.prepareRequest(envelope)},r=reuseResult(f,record.context);
 const style={...r.layout.texts[0].style,fontWeight:900,gradient:{startColor:'#fff6c6',endColor:'#ffd15b',angle:180},stroke:{width:6,color:'#6b2c0b'},shadow:{offsetX:2,offsetY:3,blur:0,color:'#482008'}};r.layout.texts[0].style=style;
 assert.equal((await f.pages.hooks.completeRequest(record,{result:r})).status,'applied');const preview=await f.pages.preview(f.id,{creationId:f.c.id});assert.deepEqual(preview.layout.layers.find(l=>l.type==='text').style,style);
 await f.pages.storePreview(f.id,{creationId:f.c.id,planDigest:preview.planDigest,snapshotDigest:preview.snapshotDigest,png:previewPng().toString('base64')});const c=f.pages.inspect(f.id,f.c.id).creation;
 await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation});await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:c.plan.digest,actor:'user',evidence:'受控文字效果规划确认'});await f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:0});const result=await f.pages.assemble(f.id,{creationId:f.c.id});
 assert.deepEqual(result.project.pages[1].instances.find(l=>l.type==='text').style,style);assert.deepEqual(result.project.styleLibrary.versions[0],original);
});
test('同聊天分析冻结真实参考、内容及具体风格；未知和重开只沿用原请求，迟到错范围保留候选',async t=>{
 const f=await started(t);let calls=0,envelope;await f.pages.analyze(f.id,{creationId:f.c.id},async input=>{calls++;envelope=input;return {requestId:input.requestId,status:'unknown'};});
 const record={...envelope,...await f.pages.hooks.prepareRequest(envelope)};assert.equal(record.context.styleVersionId,f.formal.id);assert.equal(record.context.style.components[0].version.id,f.binding.versionId);assert.equal(record.context.references[0].role,'style');assert.ok(record.context.references[0].path);assert.equal(record.context.requirements.content,requirements.content);
 await f.pages.analyze(f.id,{creationId:f.c.id},()=>{calls++;throw Error('重发');});await f.service.open(f.id);await f.pages.analyze(f.id,{creationId:f.c.id},()=>{calls++;throw Error('重发');});assert.equal(calls,1);
 const bad=await f.pages.hooks.completeRequest(record,{result:{...reuseResult(f,record.context),styleVersionId:'latest'}});assert.equal(bad.status,'rejected');assert.equal(f.pages.inspect(f.id,f.c.id).creation.plan,undefined);
 const good=await f.pages.hooks.completeRequest(record,{result:reuseResult(f,record.context)});assert.equal(good.status,'applied');const c=f.pages.inspect(f.id,f.c.id).creation;assert.equal(c.plan.mappings[0].versionId,f.binding.versionId);assert.equal(f.service.current(f.id).pages[1].instances.length,0);
});

import { deflateSync } from 'node:zlib';
function previewPng(width=500,height=250){const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};const chunk=(name,bytes)=>{const b=Buffer.concat([Buffer.from(name),bytes]),out=Buffer.alloc(bytes.length+12);out.writeUInt32BE(bytes.length);b.copy(out,4);out.writeUInt32BE(crc(b),out.length-4);return out;};const h=Buffer.alloc(13);h.writeUInt32BE(width);h.writeUInt32BE(height,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.alloc((width*4+1)*height))),chunk('IEND',Buffer.alloc(0))]);}
async function previewed(f){await analyzed(f);const snapshot=await f.pages.preview(f.id,{creationId:f.c.id});await f.pages.storePreview(f.id,{creationId:f.c.id,planDigest:snapshot.planDigest,snapshotDigest:snapshot.snapshotDigest,png:previewPng().toString('base64')});return snapshot;}
const confirmation={actor:'user',contentMatches:true,styleMatches:true,contentEvidence:'受控测试实际核对三项普通文字及完整背景',styleEvidence:'受控测试实际核对造型、青绿暖金及木纹材质',evidence:'受控测试明确确认，非生产视觉证据'};
test('全复用经完整合成预览分别确认视觉与清单，零新增授权装配图片和独立文字并保存重开',async t=>{
 const f=await started(t),original=JSON.parse(JSON.stringify(f.service.current(f.id).pages[0])),formal=JSON.parse(JSON.stringify(f.formal)),tasks=f.service.current(f.id).componentGeneration.tasks.length;
 const snapshot=await previewed(f);assert.equal(snapshot.layout.width,500);assert.equal(snapshot.layout.layers.length,4);assert.equal(snapshot.assets[0].versionId,f.binding.versionId);assert.equal(snapshot.assets[0].png,f.png.toString('base64'));assert.equal(f.pages.inspect(f.id,f.c.id).creation.visualReview,undefined);
 await assert.rejects(f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:0}),/确认/);
 const c=f.pages.inspect(f.id,f.c.id).creation;assert.equal(c.preview.kind,'browser-composite');assert.equal(c.preview.status,'pending-user-review');
 await assert.rejects(f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation,styleMatches:false}),/风格/);
 await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation});
 await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:c.plan.digest,actor:'user',evidence:confirmation.evidence});
 await assert.rejects(f.pages.create(f.id,{creationId:f.c.id,maxCalls:0}),/覆盖.*保留要求审阅/);
 const made=await f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:0});assert.equal(made.batch.members[0].kind,'qualified-version');assert.equal(made.batch.confirmation.productionReview.coverage,'full');assert.equal('approvalId' in made.batch.members[0],false);assert.equal(f.service.current(f.id).referencePlanning.approvals.length,1);assert.equal(f.service.current(f.id).componentGeneration.tasks.length,tasks);
 const originalReview=fixtureProductionReview(c.plan),replay=await f.pages.create(f.id,{creationId:f.c.id,maxCalls:0,productionReview:originalReview});assert.equal(replay.batch.id,made.batch.id);await assert.rejects(f.pages.create(f.id,{creationId:f.c.id,maxCalls:0,productionReview:{...originalReview,coverage:'partial'}}),/保留要求.*变化/);
 const assembled=await f.pages.assemble(f.id,{creationId:f.c.id});const page=assembled.project.pages.find(p=>p.id===f.c.pageId);assert.equal(page.instances.length,4);assert.deepEqual(page.instances.filter(n=>n.type==='text').map(n=>n.content),['领取成功','继续','100']);assert.equal(assembled.state.status,'awaiting_layout_review');assert.equal(page.instances[0].versionId,f.binding.versionId);assert.deepEqual(page.instances.filter(n=>n.type==='text').map(n=>[n.x,n.y]),[[30,30],[100,170],[120,90]]);
 await f.pages.review(f.id,{creationId:f.c.id,pageDigest:assembled.state.pageDigest,...confirmation,status:'pass'});assert.equal(f.pages.inspect(f.id,f.c.id).creation.status,'complete');
 await f.service.save(f.id);await f.service.open(f.id);assert.deepEqual(f.service.current(f.id).pages[0],original);assert.deepEqual(f.service.current(f.id).styleLibrary.versions[0],formal);assert.equal(f.service.current(f.id).pages[1].instances.length,4);assert.deepEqual(await f.service.asset(f.id,f.binding.versionId),f.png);
});

test('正式路由下同风格全复用草稿无需编辑聊天，原合格版本零预算完成本地装配',async t=>{
 const f=await started(t);await previewed(f);const c=f.pages.inspect(f.id,f.c.id).creation;
 await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation});await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:c.plan.digest,actor:'user',evidence:confirmation.evidence});
 const sent=[],before=structuredClone(f.service.current(f.id)),{server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:true,transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],post=async(path,body)=>{const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});return {status:r.status,...await r.json()};},base=`/api/projects/${f.id}/pending-drafts`;
 let originalBatch;
 for(const [index,path,input]of [[1,'style-page-create',{creationId:f.c.id,productionReview:fixtureProductionReview(c.plan),maxCalls:0}],[2,'continuous-create',{pageId:f.c.pageId,productionReview:fixtureProductionReview(c.plan),componentIds:['C01'],maxCalls:0}]]){
  const id='style-local-'+index;await post(base,{id,role:'editing',operation:{path:`/api/projects/${f.id}/${path}`,input}});const checked=await post(base+'/'+id+'/review',{confirmed:true}),submitted=await post(base+'/'+id+'/submit',{confirmed:true,revision:checked.draft.revision});assert.equal(submitted.status,200,JSON.stringify(submitted));assert.equal(submitted.error,undefined);assert.equal(submitted.draft.stage,'submitted');assert.equal(submitted.result.batch.members[0].versionId,f.binding.versionId);
  assert.deepEqual(submitted.draft.submissionReceipt?.batchIds,[submitted.result.batch.id]);
  if(path==='continuous-create'){
   originalBatch=submitted.result.batch.id;
   assert.equal(submitted.draft.operation.input.listDigest,undefined);
  }
 }
 await f.service.open(f.id);
 for(const id of ['style-local-1','style-local-2']){
  const reopened=await(await fetch(origin+base+'/'+id,{headers:{'X-LayerScene-Token':token}})).json();
  assert.equal(reopened.request.status,'submitted');
  assert.deepEqual(reopened.request.submissionReceipt.batchIds,[originalBatch]);
 }
 const replayed=await post(base+'/style-local-2/submit',{confirmed:true});
 assert.equal(replayed.reused,true);
 assert.deepEqual(replayed.request.submissionReceipt.batchIds,[originalBatch]);
 const assembled=await f.pages.assemble(f.id,{creationId:f.c.id});assert.equal(assembled.project.pages.find(p=>p.id===f.c.pageId).instances.length,4);assert.deepEqual(f.service.current(f.id).referencePlanning.approvals,before.referencePlanning.approvals);assert.deepEqual(f.service.current(f.id).componentGeneration,before.componentGeneration);assert.equal(sent.length,0);
});

test('旧正式制作草稿缺少回执时只按原清单依据核对，清单修订后不关联同成员的新批次',async t=>{
 const f=await started(t);await previewed(f);
 const original=f.pages.inspect(f.id,f.c.id).creation;
 await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:original.preview.sha256,...confirmation});
 await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:original.plan.digest,actor:'user',evidence:confirmation.evidence});
 const sent=[],{server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:true,transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const api=async(path,input)=>{
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:input===undefined?undefined:JSON.stringify(input)});
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;
 };
 const projectPath=`/api/projects/${f.id}`,base=projectPath+'/pending-drafts',records=[];
 for(const [id,freeze]of [['old-formal-unproven',false],['old-formal-proven',true]]){
  const input={creationId:f.c.id,componentIds:['C01'],maxCalls:0,productionReview:fixtureProductionReview(original.plan),...(freeze?{listDigest:original.plan.digest}:{})};
  await api(base,{id,role:'editing',operation:{path:projectPath+'/style-page-create',input}});
  const {draft:reviewed}=await api(base+'/'+id+'/review',{confirmed:true});
  const submitted=await api(base+'/'+id+'/submit',{confirmed:true,revision:reviewed.revision});
  assert.equal(submitted.draft.stage,'submitted');
  const recordPath=join(f.service.directory(f.id),'.pending-drafts',id+'.json'),record=JSON.parse(await readFile(recordPath,'utf8'));
  delete record.submissionReceipt;
  await writeFile(recordPath,JSON.stringify(record));
  records.push({id,record,recordPath,batchId:submitted.result.batch.id});
 }
 const oldState=f.pages.listState(f.id,f.c.pageId);
 await api(projectPath+'/plan',{...oldState.draft,pageId:f.c.pageId,baseDigest:oldState.draft.digest,rows:oldState.draft.rows.map(row=>({...row,description:row.description+'，按当前背景边界修订'})),observations:[]});
 const revised=f.pages.listState(f.id,f.c.pageId);
 await api(projectPath+'/continuous-reuse',{pageId:f.c.pageId,listDigest:revised.draft.digest,pageDigest:revised.pageDigest,componentId:'C01',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,sha256:f.reference.sha256,assessment:'造型：圆角；功能：完整背景；固定内容：无文字；颜色：青绿暖金；材质：木纹；状态：普通；适用依据：已重新核对当前正式风格预览'});
 const snapshot=await f.pages.preview(f.id,{creationId:f.c.id});
 await f.pages.storePreview(f.id,{creationId:f.c.id,planDigest:snapshot.planDigest,snapshotDigest:snapshot.snapshotDigest,png:previewPng().toString('base64')});
 const current=f.pages.inspect(f.id,f.c.id).creation;
 await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:current.preview.sha256,...confirmation});
 await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:current.plan.digest,actor:'user',evidence:confirmation.evidence});
 const later=await api(projectPath+'/style-page-create',{creationId:f.c.id,componentIds:['C01'],maxCalls:0,productionReview:fixtureProductionReview(current.plan)});
 assert.notEqual(later.batch.id,records[0].batchId);
 assert.deepEqual(later.batch.members.map(member=>member.componentId),['C01']);
 await f.service.open(f.id);
 const [unproven,proven]=records;
 const unresolved=await api(base+'/'+unproven.id);
 assert.equal(unresolved.request.status,'unknown');
 assert.equal(unresolved.request.submissionReceipt,undefined);
 assert.deepEqual(unresolved.draft,{...unproven.record,requestRefs:[]});
 const recovered=await api(base+'/'+proven.id);
 assert.equal(recovered.request.status,'submitted');
 assert.deepEqual(recovered.request.submissionReceipt.batchIds,[proven.batchId]);
 assert.deepEqual(recovered.draft.intent,proven.record.intent);
 assert.deepEqual((await api(base+'/'+proven.id+'/submit',{confirmed:true})).request.submissionReceipt.batchIds,[proven.batchId]);
 const project=f.service.current(f.id),creation=project.stylePages.creations.find(item=>item.id===f.c.id);
 const archived=creation.planRevisions.find(item=>item.plan.digest===original.plan.digest);
 assert.equal(archived.batchId,proven.batchId);
 const originalBatch=project.sceneAssembly.batches.find(batch=>batch.id===proven.batchId);
 originalBatch.operationId=originalBatch.input.operationId='style-page-'+creation.id;
 await f.service.save(f.id);await f.service.open(f.id);
 await writeFile(proven.recordPath,JSON.stringify(proven.record));
 const oldKey=await api(base+'/'+proven.id);
 assert.equal(oldKey.request.status,'submitted');
 assert.deepEqual(oldKey.request.submissionReceipt.batchIds,[proven.batchId]);

 const reopenedProject=f.service.current(f.id),repeated=reopenedProject.stylePages.creations.find(item=>item.id===f.c.id);
 repeated.planRevisions.push({plan:repeated.plan,visualReview:repeated.visualReview,planReview:repeated.planReview,batchId:repeated.batchId});
 Object.assign(repeated,{plan:original.plan,preview:original.preview,visualReview:archived.visualReview});
 delete repeated.planReview;delete repeated.batchId;
 await api(projectPath+'/style-page-confirm-plan',{creationId:f.c.id,planDigest:original.plan.digest,actor:'user',evidence:confirmation.evidence});
 const repeatedReview=f.pages.inspect(f.id,f.c.id).creation.planReview;
 assert.equal(repeatedReview.planDigest,original.plan.digest);
 assert.notEqual(repeatedReview.listDigest,archived.planReview.listDigest);
 const repeatedList=f.service.current(f.id).referencePlanning.versions.find(list=>list.digest===repeatedReview.listDigest);
 assert.ok(repeatedList.createdAt>proven.record.updatedAt);
 await writeFile(proven.recordPath,JSON.stringify(proven.record));
 const recoveredOriginal=await api(base+'/'+proven.id);
 assert.equal(recoveredOriginal.request.status,'submitted');
 assert.deepEqual(recoveredOriginal.request.submissionReceipt.batchIds,[proven.batchId]);
 repeatedList.createdAt=proven.record.updatedAt;
 await f.service.save(f.id);await f.service.open(f.id);
 await writeFile(proven.recordPath,JSON.stringify(proven.record));
 const sameTimeReview=await api(base+'/'+proven.id);
 assert.equal(sameTimeReview.request.status,'submitted');
 assert.deepEqual(sameTimeReview.request.submissionReceipt.batchIds,[proven.batchId]);
 assert.equal(sent.length,0);
});

test('新增与待明确不能用缺件合成预览确认，探索预算独立且实际参数带正式参考原图',async t=>{
 const f=await started(t);let envelope;await f.pages.analyze(f.id,{creationId:f.c.id},async v=>(envelope=v,{status:'queued'}));const record={...envelope,...await f.pages.hooks.prepareRequest(envelope)},r=reuseResult(f,record.context);r.mappings=[{componentId:'C01',usage:'new',assessment:'原背景功能与新内容不适用，按正式配色造型材质制作新背景'}];
 assert.equal((await f.pages.hooks.completeRequest(record,{result:r})).status,'applied');await assert.rejects(f.pages.preview(f.id,{creationId:f.c.id}),/新增/);await assert.rejects(f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:0}),/确认/);
 await assert.rejects(f.pages.explore(f.id,{creationId:f.c.id,maxCalls:0}),/探索/);
 const e=await f.pages.explore(f.id,{creationId:f.c.id,actor:'user',evidence:'受控测试独立视觉范围',scope:'新页整体视觉稿探索',maxCalls:1,stopCondition:'一份后停止，失败或未知核对原请求'});
 const v=f.visual.state(f.id),approval=v.approvals.at(-1),prepared=await f.visual.hooks.prepareRequest({requestId:'new-visual',text:'探索新页',context:{projectId:f.id,pageId:f.c.pageId,inputDigest:approval.inputDigest,approvalId:approval.id}});
 assert.equal(approval.maxCalls,1);assert.equal(f.planning.state(f.id).approvals.length,1);assert.equal(prepared.context.styleVersionId,f.formal.id);assert.ok(prepared.context.parameters.referenced_image_paths.includes(f.reference.path));assert.match(prepared.context.parameters.prompt,/青绿与暖金/);assert.equal(e.creation.visualApprovalId,approval.id);
});
test('内容或风格不符保留全部合格成果，可返回修订；人工编辑和撤销不由重复装配反做',async t=>{
 const f=await started(t);await previewed(f);let c=f.pages.inspect(f.id,f.c.id).creation;await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation});await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:c.plan.digest,actor:'user',evidence:'确认受控清单'});await f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:0});const result=await f.pages.assemble(f.id,{creationId:f.c.id});
 await assert.rejects(f.pages.review(f.id,{creationId:f.c.id,pageDigest:result.state.pageDigest,...confirmation,styleMatches:false,status:'pass'}),/风格/);
 const page=f.service.current(f.id).pages[1],title=page.instances.find(n=>n.content==='领取成功');await f.service.updateText(f.id,title.id,{content:'遗漏内容'},page.id);await assert.rejects(f.pages.review(f.id,{creationId:f.c.id,pageDigest:f.service.assemblyState(f.id,c.batchId??result.creation.batchId).pageDigest,...confirmation,status:'pass'}),/普通文字/);
 await f.service.undo(f.id);await f.service.transform(f.id,page.instances[0].id,{x:13},page.id);await f.pages.assemble(f.id,{creationId:f.c.id});assert.equal(f.service.current(f.id).pages[1].instances[0].x,13);await f.service.undo(f.id);await f.service.undo(f.id);await f.pages.assemble(f.id,{creationId:f.c.id});assert.equal(f.service.current(f.id).pages[1].instances.length,0);assert.equal(f.pages.inspect(f.id,f.c.id).creation.batchId,result.creation.batchId);
});

import { startTestServer } from '../../test-support/test-server.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, bindWorkflowChat, blockedWorkflowCapabilities } from '../../test-support/workflow-preflight.js';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
async function openStyleAnalysis(page,f){const button=Array.from(page.$('#page-list').children).find(n=>n.dataset.pageId===f.c.pageId);await button.onclick();await page.idle();await page.click('#reference-button');}
test('正式风格组件分析未绑定时保留目标页与冻结设置',async t=>{
 const f=await started(t),sent=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({service:f.service,
  bindingOptions:{openClient:async()=>({status:'opened'})},
  codex:{routing:true,...blockedWorkflowCapabilities,transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const page=await openEditorPage({origin,projectId:f.id});t.after(()=>page.dispose());
 await openStyleAnalysis(page,f);
 const before=f.pages.inspect(f.id,f.c.id).creation;
 assert.equal(page.$('#continuous-adopt').disabled,false);
 await page.click('#continuous-adopt');
 await assertBindingRoundTrip(page,'#reference-planning',['#continuous-adopt','#style-page-progress'],{focus:'#continuous-adopt'});
 assert.equal(sent.length,0);
 await bindWorkflowChat(f.service,f.id,'editing');
 await assertBoundWorkflowFailure(page,'#reference-planning','#continuous-adopt');
 const after=f.pages.inspect(f.id,f.c.id).creation;
 assert.equal(after.pageId,before.pageId);assert.equal(after.styleVersionId,before.styleVersionId);
 assert.deepEqual(after.analyses,before.analyses);assert.equal(sent.length,0);
});
test('实际工作台从定稿页到同风格入口，明确缺项，创建新页并通过原认证队列分析，可返回原选择',async t=>{
 const f=await fixture(t),queued=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(v){queued.push(v);return {messageId:'controlled-style-page'};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.id}),{$}=page;await page.click('.instance');const selected=$('#selected-name').textContent;
 await page.click('#visual-button');$('#visual-creation-mode').value='style-new-page';await $('#visual-creation-mode').onchange();assert.equal($('#visual-drafts').hidden,false);assert.equal($('#editor').hidden,false);assert.match($('#visual-mode-summary').textContent,/独立新页面/);
 await page.click('#visual-save-input');assert.match($('#visual-status').textContent,/内容|名称/);assert.equal(f.service.current(f.id).pages.length,1);
 $('#visual-page-name').value='奖励详情';$('#visual-width').value='500';$('#visual-height').value='250';$('#visual-functions').value=requirements.content;$('#visual-requirements').value=requirements.instructions;
 await page.click('#visual-save-input');assert.equal(f.service.current(f.id).pages.length,2);await page.click('#reference-button');assert.equal($('#reference-planning').hidden,false);
 await page.click('#continuous-adopt');assert.equal(queued.length,1);assert.equal(queued[0].context.kind,'style-page-analysis');await page.click('#continuous-adopt');assert.equal(queued.length,1);
 await page.click('#style-page-source');assert.equal($('#workflow-panel').hidden,true);assert.equal($('#selected-name').textContent,selected);
});

import { createHash } from 'node:crypto';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function generatedVisual(f){await f.pages.explore(f.id,{creationId:f.c.id,actor:'user',evidence:'受控测试独立视觉范围',scope:'新页整体探索',maxCalls:1,stopCondition:'一份即停'});const approval=f.visual.state(f.id).approvals.at(-1),record={requestId:'controlled-visual',...await f.visual.hooks.prepareRequest({requestId:'controlled-visual',text:'受控外部返回边界',context:{projectId:f.id,pageId:f.c.pageId,inputDigest:approval.inputDigest,approvalId:approval.id}})};const ctx=record.context;await f.visual.hooks.progressRequest(record,{result:{operation:'claim-dispatch',attemptId:ctx.attemptId,inputDigest:ctx.inputDigest,parameters:ctx.parameters}});const raw=Buffer.from(JSON.stringify({image_url:'data:image/png;base64,'+f.png.toString('base64')}));await writeFile(ctx.storage.rawResultPath,raw);await f.visual.hooks.completeRequest(record,{result:{projectId:f.id,pageId:f.c.pageId,inputDigest:ctx.inputDigest,requestDigest:ctx.requestDigest,attemptId:ctx.attemptId,rawResultPath:ctx.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image_url',encoding:'data-url',sha256:hash(f.png)}}});const candidate=f.visual.state(f.id).candidates.at(-1);await f.visual.select(f.id,{candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:ctx.inputDigest,actor:'user',confirmationEvidence:'受控外部边界视觉选择，非生产实际生成'});await f.pages.useGeneratedVisual(f.id,{creationId:f.c.id});return f.pages.inspect(f.id,f.c.id).creation;}
test('真实模块新增制作沿原批准与原交付门禁入库，源图坐标与交付显示框分别绑定',async t=>{
 const f=await started(t);await generatedVisual(f);let envelope;await f.pages.analyze(f.id,{creationId:f.c.id},async v=>(envelope=v,{status:'queued'}));const record={...envelope,...await f.pages.hooks.prepareRequest(envelope)},r=reuseResult(f,record.context);r.mappings=[{componentId:'C01',usage:'new',assessment:'按正式风格制作新的完整背景，排除全部独立普通文字'}];r.layout.images[0].sourceBBox=[0,0,f.reference.width,f.reference.height];assert.equal((await f.pages.hooks.completeRequest(record,{result:r})).status,'applied');let c=f.pages.inspect(f.id,f.c.id).creation;
 await f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation});await f.pages.confirmPlan(f.id,{creationId:f.c.id,planDigest:c.plan.digest,actor:'user',evidence:'受控清单确认'});
 await assert.rejects(f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:1}),/新增组件/);const before=f.planning.state(f.id).approvals.length;await assert.rejects(f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:5,actor:'user',purpose:'production',route:'transparent-first-v3',stopCondition:'停止'}),/超过/);assert.equal(f.planning.state(f.id).approvals.length,before);
 const made=await f.pages.create(f.id,{creationId:f.c.id,productionReview:fixtureProductionReview(f.pages.inspect(f.id,f.c.id).creation.plan),maxCalls:1,actor:'user',purpose:'production',route:'transparent-first-v3',stopCondition:'仅新增一件，成功即停；失败未知停止'}),member=made.batch.members[0];assert.equal(member.maxCalls,1);assert.notEqual(member.approvalId,f.service.current(f.id).referencePlanning.approvals[0].id);
 const partial=await f.pages.assemble(f.id,{creationId:f.c.id});assert.equal(partial.state.status,'partial');assert.equal(partial.project.pages[1].instances.filter(n=>n.type==='text').length,3);
 const gen=createComponentGeneration(f.service,{adapter:f.adapter}),request={requestId:member.requestId,text:'制作已批准新增背景',context:{projectId:f.id,pageId:f.c.pageId,approvalId:member.approvalId,componentId:'C01',maxCalls:1,batchId:made.batch.id}},production={...request,...await gen.hooks.prepareRequest(request)};assert.equal(production.context.assemblyScope.batchId,made.batch.id);await gen.hooks.completeRequest(production,{result:{taskId:production.context.id}});
 const assembled=await f.pages.assemble(f.id,{creationId:f.c.id}),image=assembled.project.pages[1].instances.find(n=>n.type==='image');assert.equal(assembled.state.status,'awaiting_layout_review');assert.deepEqual([image.x,image.y,image.width,image.height],[0,0,500,250]);assert.notEqual(image.versionId,f.binding.versionId);const stored=f.service.current(f.id).sceneAssembly.batches.find(b=>b.id===made.batch.id).plans.at(-1);assert.deepEqual(stored.images[0].referenceBBox,[0,0,160,96]);assert.equal(stored.images[0].placement.width,500);assert.equal(f.service.current(f.id).pages[0].instances[0].versionId,f.binding.versionId);
});

test('认证HTTP回写与重启恢复沿用原身份，错凭据和迟到旧目标均不能写入新页',async t=>{
 const f=await started(t),queued=[];let running;const start=async()=>{const testServer=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(v){queued.push(v);return {messageId:'original'};}}}}));running=testServer;const html=await(await fetch(testServer.origin)).text(),token=html.match(/name="editor-token" content="([^\"]+)"/)[1];return {origin:testServer.origin,async post(path,body){const res=await fetch(testServer.origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});return {status:res.status,body:await res.json()};}};};const stop=()=>new Promise(r=>{running.server.closeAllConnections();running.server.close(r);});t.after(async()=>{if(running)await stop();});
 let http=await start();const path=`/api/projects/${f.id}/style-page-analysis`;assert.equal((await http.post(path,{creationId:f.c.id})).status,200);await new Promise(r=>setTimeout(r,40));assert.equal(queued.length,1);const envelope=queued[0];await stop();running=null;await f.service.open(f.id);http=await start();assert.equal((await http.post(path,{creationId:f.c.id})).status,200);assert.equal(queued.length,1);
 const callbackPath=new URL(envelope.callback.url).pathname,body={requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'受控HTTP规划',source:{host:'test',interface:'codex queue + authenticated HTTP callback',responseId:'controlled'},result:reuseResult(f,envelope.context)};
 const callback=async(token,value)=>{const res=await fetch(http.origin+callbackPath,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(value)});return {status:res.status,body:await res.json()};};assert.equal((await callback('wrong',body)).status,403);assert.equal(f.pages.inspect(f.id,f.c.id).creation.plan,undefined);
 const result=await callback(envelope.callback.token,body);assert.equal(result.status,200);assert.equal(result.body.application.status,'applied');assert.equal(f.pages.inspect(f.id,f.c.id).creation.plan.mappings[0].versionId,f.binding.versionId);assert.equal(queued.length,1);
 // 另一个请求在目标已有编辑后返回：保留候选，不覆盖页面。
 const other=(await f.pages.start(f.id,{...requirements,operationId:'late-http',sourcePageId:f.pageId,styleVersionId:f.formal.id})).creation;f.c=other;await http.post(path,{creationId:other.id});await new Promise(r=>setTimeout(r,40));const late=queued[1];await f.service.addText(f.id,{pageId:other.pageId,content:'用户新编辑'});const lateResult={...body,requestId:late.requestId,result:reuseResult(f,late.context)};const res=await fetch(http.origin+new URL(late.callback.url).pathname,{method:'POST',headers:{Authorization:'Bearer '+late.callback.token,'Content-Type':'application/json'},body:JSON.stringify(lateResult)});const value=await res.json();assert.equal(value.application.status,'conflict');assert.equal(f.pages.inspect(f.id,other.id).creation.plan,undefined);assert.equal(f.service.current(f.id).pages.find(p=>p.id===other.pageId).instances[0].content,'用户新编辑');
});
test('关闭重开与迟到读取保留统一创作新草稿，原页与新页分别可返回',async t=>{
 const f=await started(t);await previewed(f);const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const page=await openEditorPage({origin,projectId:f.id}),{$}=page;
 await page.click('#visual-button');$('#visual-page-name').value='本页未提交名称';$('#visual-functions').value='未提交内容';await page.click('#visual-back');await page.click('#visual-button');assert.equal($('#visual-page-name').value,'本页未提交名称');assert.equal($('#visual-functions').value,'未提交内容');
 await openStyleAnalysis(page,f);const delayed=page.delayNextProjectRead(),pending=page.click('#style-page-refresh');await delayed.arrived;await page.click('#reference-back');await page.click('#visual-button');$('#visual-functions').value='重新打开后的新输入';delayed.release();await pending;assert.equal($('#visual-functions').value,'重新打开后的新输入');assert.equal($('#visual-drafts').hidden,false);
 await openStyleAnalysis(page,f);await page.click('#style-page-source');assert.match($('#page-size').textContent,/页面 1/);await openStyleAnalysis(page,f);await page.click('#style-page-target');assert.match($('#page-size').textContent,/领取成功/);
});

test('真实前端完整操作：合成预览待审核→独立确认→0调用装配→可编辑新页→返回原选择',async t=>{
 const f=await started(t);await analyzed(f);const queued=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(v){queued.push(v);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const page=await openEditorPage({origin,projectId:f.id,previewPng:previewPng().toString('base64')}),{$}=page;await page.click('.instance');const selected=$('#selected-name').textContent;
 await openStyleAnalysis(page,f);await page.click('#style-page-render-preview');assert.match($('#style-page-status').textContent,/尚待/);assert.equal(f.pages.inspect(f.id,f.c.id).creation.visualReview,undefined);
 $('#style-page-content-check').checked=true;$('#style-page-style-check').checked=true;$('#style-page-content-evidence').value=confirmation.contentEvidence;$('#style-page-style-evidence').value=confirmation.styleEvidence;$('#style-page-evidence').value=confirmation.evidence;
 await page.click('#style-page-confirm-visual');await page.click('#style-page-confirm-plan');await page.click('#generation-button');$('#continuous-coverage').value='full';$('#continuous-coverage').onchange();for(let i=0;i<3;i++){$('#continuous-text-dependency-'+i).value='C01';$('#continuous-text-dependency-'+i).onchange();}await page.click('#continuous-create');await page.click('#style-page-assemble');assert.match($('#page-size').textContent,/领取成功/);assert.equal($('#stage').querySelectorAll('.instance').length,4);assert.match($('#style-page-status').textContent,/可在画布微调/);$('#style-page-content-check').checked=$('#style-page-style-check').checked=true;$('#style-page-content-evidence').value=confirmation.contentEvidence;$('#style-page-style-evidence').value=confirmation.styleEvidence;$('#style-page-evidence').value=confirmation.evidence;await page.click('#style-page-review');assert.match($('#style-page-status').textContent,/已完成实际确认/);assert.equal(queued.length,0);
 await page.click('#style-page-source');assert.match($('#page-size').textContent,/页面 1/);assert.equal($('#selected-name').textContent,selected);await page.click('#save-button');await f.service.open(f.id);assert.equal(f.service.current(f.id).pages[1].instances.length,4);
});
test('上传转换共享内核默认要求内容门禁，注入门禁后仍复用同一具体版本及预览流程',async t=>{
 const f=await fixture(t),r=await f.planning.upload(f.id,{name:'上传结构.png',role:'structure',png:f.png.toString('base64')}),structure=r.referencePlanning.references.at(-1);f.c=(await f.pages.start(f.id,{...requirements,operationId:'restyle',sourcePageId:f.pageId,styleVersionId:f.formal.id,mode:'restyle',structureReferenceId:structure.id,restyleContent:{ordinaryTexts:['领取成功','继续','100']}})).creation;const record=await analyzed(f);assert.equal(record.context.references.find(r=>r.id===structure.id).role,'structure');const snapshot=await f.pages.preview(f.id,{creationId:f.c.id});await f.pages.storePreview(f.id,{creationId:f.c.id,planDigest:snapshot.planDigest,snapshotDigest:snapshot.snapshotDigest,png:previewPng().toString('base64')});const c=f.pages.inspect(f.id,f.c.id).creation;await assert.rejects(f.pages.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation}),/上传转换/);
 const guarded=createStylePages(f.service,{planning:f.planning,visual:f.visual,guardCreation(c){if(c.input.restyleContent.ordinaryTexts.length!==3)throw Error('内容不符');}});await guarded.confirmVisual(f.id,{creationId:f.c.id,previewSha256:c.preview.sha256,...confirmation});assert.equal(guarded.inspect(f.id,f.c.id).creation.visualReview.source,'browser-composite');
});

test('撤销目标页面后保留原需求和合格素材，读取准确标记缺页而非完成',async t=>{
 const f=await started(t);await f.service.undo(f.id);const state=f.pages.inspect(f.id,f.c.id);assert.equal(state.creation.status,'target_missing');assert.equal(state.creation.assembly.status,'target_missing');assert.equal(state.project.pages.length,1);assert.equal(state.creation.styleVersionId,f.formal.id);await f.service.redo(f.id);assert.equal(f.pages.inspect(f.id,f.c.id).creation.pageId,f.c.pageId);
});

test('同风格规划异步提交自动续读原queued/running/unknown及迟到完成，主反馈为中文且仅投递一次',async t=>{
 const f=await started(t),envelopes=[];let release;const queueGate=new Promise(r=>release=r);const requests=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){envelopes.push(envelope);await queueGate;return {messageId:'delayed-original'};}}}}));server.on('request',req=>requests.push({method:req.method,path:req.url}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.id}),{$}=page;await openStyleAnalysis(page,f);await page.click('#continuous-adopt');assert.equal(f.pages.inspect(f.id,f.c.id).creation.analyses[0].status,'submitting');assert.match($('#style-page-progress').textContent,/正在提交原请求/);
 release();
 // 页面使用虚拟时间，外部投递回执的持久化仍使用真实异步 I/O；先核对公开工程状态。
 const deadline=Date.now()+5000,token=$('meta[name="editor-token"]').content;let status;
 do{const response=await fetch(`${origin}/api/projects/${f.id}`,{headers:{'X-LayerScene-Token':token}});assert.equal(response.status,200);const project=await response.json();status=project.referencePlanning.requests.find(r=>r.requestId===envelopes[0]?.requestId)?.status;if(status==='queued')break;await new Promise(r=>setTimeout(r,10));}while(Date.now()<deadline);
 assert.equal(status,'queued','外部投递完成后原分析已保存为排队状态');
 await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/分析已排队/);assert.doesNotMatch($('#style-page-progress').textContent,/submitting|queued|running/);assert.equal(envelopes.length,1);
 const envelope=envelopes[0];const callback=async event=>{const res=await fetch(envelope.callback.url,{method:'POST',headers:{Authorization:'Bearer '+envelope.callback.token,'Content-Type':'application/json'},body:JSON.stringify({requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,...event})});assert.equal(res.status,200);return res.json();};
 await callback({status:'running'});await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/正在实际规划/);
 await callback({status:'unknown',error:'受控外部响应待核对'});await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/结果待核实/);
 await callback({status:'completed',response:'受控原规划返回',source:{host:'test',interface:'codex queue + authenticated HTTP callback',responseId:'late-original'},result:reuseResult(f,envelope.context)});await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/实际规划已返回/);assert.ok($('#component-card-C01'));assert.equal($('#component-name-C01').value,'背景');assert.equal(envelopes.length,1);assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/style-page-analysis')).length,1);
});

test('状态续读关闭与切页停止，重开自动接原请求，迟到读取不覆盖输入或新增投递',async t=>{
 const f=await started(t),envelopes=[],requests=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {messageId:'original-only'};}}}}));server.on('request',req=>requests.push({method:req.method,path:req.url}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const page=await openEditorPage({origin,projectId:f.id}),{$}=page;await openStyleAnalysis(page,f);$('#style-page-evidence').value='未提交的独立输入';await page.click('#continuous-adopt');
 const reads=()=>requests.filter(r=>r.method==='GET'&&r.path===`/api/projects/${f.id}`).length;await page.click('#reference-back');const closedReads=reads();await page.advanceTimers(60000);assert.equal(reads(),closedReads);assert.equal(envelopes.length,1);
 await openStyleAnalysis(page,f);assert.equal($('#style-page-evidence').value,'未提交的独立输入');await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/分析已排队/);
 await Array.from($('#page-list').children).find(n=>n.dataset.pageId===f.pageId).onclick();await page.idle();const switchedReads=reads();await page.advanceTimers(60000);assert.equal(reads(),switchedReads);assert.equal($('#style-pages').hidden,true);await openStyleAnalysis(page,f);assert.equal($('#style-page-evidence').value,'未提交的独立输入');
 const delayed=page.delayNextProjectRead(),pending=page.advanceTimers(1500);await delayed.arrived;await page.click('#reference-back');await openStyleAnalysis(page,f);$('#style-page-evidence').value='重新打开后的当前输入';delayed.release();await pending;assert.equal($('#style-page-evidence').value,'重新打开后的当前输入');await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/分析已排队/);assert.equal(envelopes.length,1);assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/style-page-analysis')).length,1);
});
test('状态只读遇临时HTTP失败后继续核对，原请求和当前输入保持且不重新submit',async t=>{
 const f=await started(t),envelopes=[];let failNext=false;const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));const handler=server.listeners('request')[0];server.removeListener('request',handler);server.on('request',(req,res)=>{if(failNext&&req.method==='GET'&&req.url===`/api/projects/${f.id}`){failNext=false;res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'受控网络暂不可用'}));return;}handler(req,res);});t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:f.id}),{$}=page;await openStyleAnalysis(page,f);await page.click('#continuous-adopt');$('#style-page-evidence').value='当前未提交输入';failNext=true;await page.advanceTimers(1500);assert.match($('#planning-status').textContent,/读取工程失败/);assert.equal($('#style-page-evidence').value,'当前未提交输入');await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/分析已排队/);assert.equal(envelopes.length,1);assert.equal(f.pages.inspect(f.id,f.c.id).creation.analyses.length,1);
});

test('已拒收规划可明确修订原creation与page，revisionId幂等、旧终态保留且新输入摘要独立',async t=>{
 const f=await started(t),envelopes=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^\"]+)"/)[1],path=`/api/projects/${f.id}/style-page-analysis`;
 const post=async body=>{const res=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
 const callback=async(e,result)=>{const res=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控原规划结果',source:{host:'test',interface:'codex queue + authenticated HTTP callback',responseId:e.requestId},result})});return {status:res.status,body:await res.json()};};
 await post({creationId:f.c.id});await new Promise(r=>setTimeout(r,30));const original=envelopes[0],bad=reuseResult(f,original.context);bad.mappings[0].assessment={shape:'圆角',function:'背景',fixedContent:'无',color:'青绿暖金',material:'木纹',state:'普通',evidence:'受控实际观察'};
 const rejected=await callback(original,bad);assert.equal(rejected.body.application.status,'rejected');assert.equal(f.pages.inspect(f.id,f.c.id).creation.plan,undefined);
 const input={creationId:f.c.id,revisionId:'assessment-text-revision',baseRequestId:original.requestId};const revised=await post(input);await new Promise(r=>setTimeout(r,30));assert.equal(revised.status,200);assert.equal(envelopes.length,2);const replacement=envelopes[1];assert.notEqual(replacement.requestId,original.requestId);assert.equal(replacement.context.creationId,original.context.creationId);assert.equal(replacement.context.pageId,original.context.pageId);assert.equal(replacement.context.creationDigest,original.context.creationDigest);assert.notEqual(replacement.context.inputDigest,original.context.inputDigest);assert.equal(replacement.context.analysisRevision.previousRequestId,original.requestId);assert.match(replacement.text,/assessment.*string|assessment.*文本/);
 await post(input);await post({creationId:f.c.id});assert.equal(envelopes.length,2);assert.equal(f.pages.inspect(f.id,f.c.id).creation.analyses.length,2);assert.equal((await callback(original,reuseResult(f,original.context))).status,409);
 const accepted=await callback(replacement,reuseResult(f,replacement.context));assert.equal(accepted.body.application.status,'applied');const plan=structuredClone(f.pages.inspect(f.id,f.c.id).creation.plan);await f.service.save(f.id);await f.service.open(f.id);await post(input);assert.equal(envelopes.length,2);assert.deepEqual(f.pages.inspect(f.id,f.c.id).creation.plan,JSON.parse(JSON.stringify(plan)));assert.equal(f.service.current(f.id).referencePlanning.requests.find(r=>r.requestId===original.requestId).application.status,'rejected');
 const denied=await post({creationId:f.c.id,revisionId:'replace-valid-plan'});assert.equal(denied.status,409);assert.deepEqual(f.pages.inspect(f.id,f.c.id).creation.plan,JSON.parse(JSON.stringify(plan)));
});

test('pending与unknown禁止修订；明确failed或conflict可人工修订且迟到结果不写当前目标',async t=>{
 const f=await started(t),envelopes=[],submit=async input=>(envelopes.push(input),{requestId:input.requestId,status:'queued'});await f.pages.analyze(f.id,{creationId:f.c.id},submit);const original={...envelopes[0],...await f.pages.hooks.prepareRequest(envelopes[0])};await f.pages.hooks.onRecordChange({...original,status:'queued'});
 await assert.rejects(f.pages.analyze(f.id,{creationId:f.c.id,revisionId:'pending-revision'},submit),/处理|未知/);await f.pages.hooks.onRecordChange({...original,status:'unknown',error:'原返回未知'});for(const revisionId of ['unknown-revision','unknown-revision'])await assert.rejects(f.pages.analyze(f.id,{creationId:f.c.id,revisionId},submit),/未知/);assert.equal(envelopes.length,1);
 await f.pages.hooks.onRecordChange({...original,status:'failed',error:'受控确定失败，无图片调用'});await f.pages.analyze(f.id,{creationId:f.c.id,revisionId:'confirmed-failure',baseRequestId:original.requestId},submit);const revised={...envelopes[1],...await f.pages.hooks.prepareRequest(envelopes[1])};assert.equal(envelopes.length,2);const late=await f.pages.hooks.completeRequest(original,{result:reuseResult(f,original.context)});assert.equal(late.status,'conflict');assert.equal(f.pages.inspect(f.id,f.c.id).creation.plan,undefined);
 await f.service.addText(f.id,{pageId:f.c.pageId,content:'期间新增的用户编辑'});const conflict=await f.pages.hooks.completeRequest(revised,{result:reuseResult(f,revised.context)});assert.equal(conflict.status,'conflict');await f.pages.hooks.onRecordChange({...revised,status:'completed',application:conflict});assert.match(f.pages.inspect(f.id,f.c.id).creation.analyses[1].applicationMessage,/目标页面|视觉依据/);
 await f.pages.analyze(f.id,{creationId:f.c.id,revisionId:'confirmed-conflict',baseRequestId:revised.requestId},submit);assert.equal(envelopes.length,3);await f.service.save(f.id);await f.service.open(f.id);await f.pages.analyze(f.id,{creationId:f.c.id,revisionId:'confirmed-conflict',baseRequestId:revised.requestId},submit);await f.pages.analyze(f.id,{creationId:f.c.id},submit);assert.equal(envelopes.length,3);assert.equal(f.service.current(f.id).pages.find(p=>p.id===f.c.pageId).instances[0].content,'期间新增的用户编辑');assert.equal(f.pages.inspect(f.id,f.c.id).creation.analyses.length,3);
});
test('真实主流程显示旧终态拒收原因和明确修订入口，同页新回写成功前不声称清单可用',async t=>{
 const f=await started(t),envelopes=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const page=await openEditorPage({origin,projectId:f.id}),{$}=page;await openStyleAnalysis(page,f);await page.click('#continuous-adopt');
 const callback=async(e,result)=>{const res=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控原规划',source:{host:'test',interface:'codex queue + authenticated HTTP callback',responseId:e.requestId},result})});assert.equal(res.status,200);return res.json();};const first=envelopes[0],bad=reuseResult(f,first.context);bad.mappings[0].assessment={shape:'字段字典'};assert.equal((await callback(first,bad)).application.status,'rejected');
 // 兼容原工程仅在消息记录保存application的状态。
 const prior=f.service.current(f.id).stylePages.creations[0].analyses[0];delete prior.applicationStatus;delete prior.applicationMessage;await f.service.save(f.id);await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/规划结果被拒收/);assert.match($('#style-page-progress').textContent,/assessment.*string/);assert.match($('#style-page-progress').textContent,/修订本次规划/);assert.equal($('#style-page-revise-analysis').hidden,false);assert.equal($('#style-page-revise-analysis').textContent,'修订本次规划 · 0次图片调用');await page.advanceTimers(60000);assert.equal(envelopes.length,1);
 await page.click('#style-page-revise-analysis');assert.equal(envelopes.length,2);assert.equal(envelopes[1].context.pageId,first.context.pageId);assert.equal(envelopes[1].context.creationId,first.context.creationId);await page.click('#style-page-revise-analysis');assert.equal(envelopes.length,2);await page.advanceTimers(1500);assert.equal($('#style-page-revise-analysis').hidden,true);assert.match($('#style-page-progress').textContent,/分析已排队|正在提交原请求/);assert.equal(f.pages.inspect(f.id,f.c.id).creation.plan,undefined);
 const replacement=envelopes[1];await callback(replacement,reuseResult(f,replacement.context));await page.advanceTimers(1500);assert.match($('#style-page-progress').textContent,/实际规划已返回/);assert.match($('#style-page-progress').textContent,/1 件复用/);assert.equal($('#style-page-revise-analysis').hidden,true);assert.equal(f.service.current(f.id).pages.length,2);assert.equal(f.pages.inspect(f.id,f.c.id).creation.analyses.length,2);assert.equal(envelopes.length,2);
});
