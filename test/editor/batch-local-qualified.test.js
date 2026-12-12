import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createContinuousCreation} from '../../src/editor/continuous-creation.js';
import {createBatchComponentProduction} from '../../src/editor/batch-component-production.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fixtureProductionReview} from '../../test-support/production-review.js';

async function fixture(t,{mixed=false}={}){
 const f=await formalStyleFixture(t),planning=createReferencePlanning(f.service),continuous=createContinuousCreation(f.service,planning),batch=createBatchComponentProduction(f.service,continuous,{planning}),ids=[],sent=[];
 for(let index=0;index<2;index++){
  const page=(await f.service.createPage(f.id,{operationId:'local-target-'+index,name:'复用目标'+index,width:500,height:250})).pages.at(-1);ids.push(page.id);
  const {context}=await planning.hooks.prepareRequest({text:'受控原图分析',context:{projectId:f.id,pageId:page.id,referenceIds:[f.reference.id],visualBasis:{mode:'uploaded',referenceId:f.reference.id}}});
  const extra=mixed&&index===1;
  await planning.hooks.completeRequest({context},{result:{projectId:f.id,pageId:page.id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'背景',description:'完整背景排除普通文字',outputType:'单图',englishName:'background'},...(extra?[{id:'C02',name:'独立图标',description:'新增图标排除普通文字',outputType:'透明PNG',englishName:'icon'}]:[])],observations:extra?[{componentId:'C02',sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,referenceBBox:[0,0,40,40],includes:'独立图标',excludes:'普通文字',evidence:'受控实际图像观察',observationMethod:'actual-image-review',status:'observed'}]:[],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
  const state=continuous.inspect(f.id,page.id);await continuous.selectReuse(f.id,{pageId:page.id,listDigest:state.draft.digest,pageDigest:state.pageDigest,componentId:'C01',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,sha256:f.reference.sha256,assessment:'造型背景；功能背景；固定内容无文字；颜色青绿；材质木纹；状态普通'});
 }
 await batch.settings(f.id,{batchId:'current-pages',settings:{maxCallsPerComponent:1,stopCondition:'取得一份合格结果即停止'},overrides:Object.fromEntries(ids.map(pageId=>[pageId,{productionReview:fixtureProductionReview(continuous.inspect(f.id,pageId).draft)}]))});
 const review=(await batch.review(f.id,{batchId:'current-pages',analysisId:'current-pages-live',itemIds:ids})).review;
 const approved=(await batch.approve(f.id,{batchId:'current-pages',reviewId:review.id,reviewDigest:review.digest,confirmed:true})).review;assert.ok(approved.members.every(m=>m.assemblyBatchId),JSON.stringify(approved));
 const running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:true,transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{running.server.closeAllConnections();running.server.close(r);}));
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],base=`/api/projects/${f.id}`,call=async(path,body)=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {httpStatus:r.status,...await r.json()};};
 return {...f,...running,base,call,ids,sent,review:approved};
}

test('正式路由全复用批量从实际制作入口本地执行，原成员预算与批准保持且不准备聊天',async t=>{
 const f=await fixture(t),before=structuredClone(f.service.current(f.id)),page=await openEditorPage({origin:f.origin,projectId:f.id});t.after(()=>page.dispose());
 assert.equal(page.$('#project-onboarding').hidden,true);await page.click('#generation-button');page.$('#production-scope').value='batch';await page.$('#production-scope').onchange();await page.click('#batch-component-advance');
 const drafts=await f.call(f.base+'/pending-drafts');assert.equal(drafts.drafts.length,1);assert.equal(drafts.drafts[0].stage,'submitted');assert.deepEqual(drafts.drafts[0].scope.selectedPageIds,f.ids);assert.equal(page.$('#batch-readiness-overlay')?.hidden??true,true);assert.equal((await f.call(f.base+'/batch-readiness')).batches.length,0);
 const direct=await f.call(f.base+'/batch-components/advance',{batchId:'current-pages',reviewId:f.review.id,readyPageIds:[f.ids[0]]});assert.equal(direct.httpStatus,200,JSON.stringify(direct));assert.equal(f.sent.length,0);assert.deepEqual(f.service.current(f.id).referencePlanning.approvals,before.referencePlanning.approvals);assert.deepEqual(f.service.current(f.id).componentGeneration,before.componentGeneration);
});

test('正式路由混合新增批量仍在登记前要求真实聊天总览，客户端自报零预算不能放行',async t=>{
 const f=await fixture(t,{mixed:true}),input={batchId:'current-pages',reviewId:f.review.id,maxCalls:0,members:[{kind:'qualified-version'}]};
 const direct=await f.call(f.base+'/batch-components/advance',input);assert.equal(direct.httpStatus,409);
 const base=f.base+'/pending-drafts';await f.call(base,{id:'mixed-batch',role:'editing',operation:{path:f.base+'/batch-components/advance',input}});const checked=await f.call(base+'/mixed-batch/review',{confirmed:true}),submitted=await f.call(base+'/mixed-batch/submit',{confirmed:true,revision:checked.draft.revision});assert.equal(submitted.httpStatus,409);assert.equal((await f.call(base+'/mixed-batch')).draft.requestId,undefined);assert.equal(f.sent.length,0);
});

test('批量本地复用拒绝失效原图，核对期间变化不扩大原成员或派发业务',async t=>{
 const f=await fixture(t),input={batchId:'current-pages',reviewId:f.review.id,readyPageIds:[f.ids[0]]},gate=f.blockNextInspection(),checking=f.call(f.base+'/batch-components/advance',input);await gate.arrived;
 await f.service.addText(f.id,{pageId:f.ids[0],content:'核对期间的新编辑'});gate.release();const changed=await checking;assert.equal(changed.httpStatus,409);assert.match(changed.error,/核对本地复用期间/);assert.equal(f.sent.length,0);
 await writeFile(join(f.service.directory(f.id),'assets',f.binding.versionId+'.png'),'失效原图');const invalid=await f.call(f.base+'/batch-components/advance',input);assert.equal(invalid.httpStatus,409);assert.match(invalid.error,/合格原图摘要不符/);assert.equal(f.sent.length,0);assert.deepEqual((await f.call(f.base+'/batch-components')).workspace.reviews.at(-1).members.map(m=>m.source.pageId),f.ids);
});

test('批量制作草稿返回冻结的原总览与两项选择，较新单项总览不替换原范围',async t=>{
 const f=await fixture(t),base=f.base+'/pending-drafts';await f.call(base,{id:'original-overview',role:'editing',operation:{path:f.base+'/batch-components/advance',input:{batchId:'current-pages',reviewId:f.review.id}}});
 const later=await f.call(f.base+'/batch-components/review',{batchId:'current-pages',analysisId:'current-pages-live',itemIds:[f.ids[0]]});assert.equal(later.review.members.length,1);
 const page=await openEditorPage({origin:f.origin,projectId:f.id});t.after(()=>page.dispose());assert.equal(page.$('#project-onboarding').hidden,true);await page.click('#conversation-button');await page.click('#pending-draft-continue-original-overview');await page.click('#pending-draft-review-original-overview');
 assert.equal(page.$('#batch-component-production').hidden,false);assert.match(page.$('#batch-component-summary').textContent,/已确认 · 2 张图/);assert.deepEqual(f.ids.map(id=>page.$('#batch-component-item-'+id).checked),[true,true]);assert.equal(page.$('#pending-draft-restored').hidden,false);assert.equal((await f.call(base+'/original-overview')).draft.requestId,undefined);assert.equal(f.sent.length,0);
});
