import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pngSize } from '../../src/editor/png.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, bindWorkflowChat, blockedWorkflowCapabilities } from '../../test-support/workflow-preflight.js';
import { openEditorPage as openEditorPageWithGuide, openImageImportBatch } from '../../test-support/editor-page.js';
import { comparisonReview, controlledCanvasReview } from '../../test-support/visual-review.js';
import { fixtureProductionReview } from '../../test-support/production-review.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

import { labeledPng } from '../../test-support/labeled-png.js';

const sha=v=>createHash('sha256').update(v).digest('hex');
async function fixture(t,{differentSources=false,sameNames=false,naturalNames=false,componentExecution=false}={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-batch-components-')),sent=[];
 let delivery,service,routing=false;const adapter=async r=>{assert.equal(r.operation,'delivery');return delivery;};
 const create=()=>createEditorServer({root,service:service=new ProjectService(root,{reuseAdapter:adapter}),componentOptions:{adapter},bindingOptions:{openClient:async()=>({status:'opened'})},codex:{routing,...(routing?blockedWorkflowCapabilities:{}),componentExecution,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}});
 let live=await startTestServer(create),token;
 const connect=async()=>{token=(await(await fetch(live.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];};await connect();
 const stop=async()=>{live.server.closeAllConnections();await new Promise(r=>live.server.close(r));await new Promise(r=>setImmediate(r));await Promise.all([...service.assemblyAdvances?.values()??[]]);await Promise.all(service.saving.values());};
 t.after(async()=>{await stop();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});
 const call=async(path,body,headers={})=>{const r=await fetch(live.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});
  if(r.ok&&r.headers.get('content-type')==='image/png')return Buffer.from(await r.arrayBuffer());
  const v=await r.json();if(!r.ok)throw Object.assign(new Error(v.error),{status:r.status});return v;};
 const p=await call('/api/projects',{name:'批量组件',width:160,height:90}),base=`/api/projects/${p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const second=differentSources?await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url)):labeledPng(png,'b');
 const {batch}=await call(base+'/image-import-batches',{operationId:'originals',sourceKind:sameNames?'folder':'files',entries:['a','b'].map(id=>({id,name:naturalNames?(id==='a'?'10.png':'2.png'):sameNames?'奖励面板.png':id+(id==='b'&&differentSources?'.jpg':'.png'),relativePath:naturalNames?(id==='a'?'10.png':'2.png'):sameNames?(id==='a'?'暖木':'冰晶')+'/奖励面板.png':id+(id==='b'&&differentSources?'.jpg':'.png'),size:(id==='b'?second:png).length}))});
 for(const item of batch.items){const v=await call(base+'/image-import-items',{batchId:batch.id,itemId:item.id,base64:(item.id==='b'?second:png).toString('base64')});assert.equal(v.item.status,'imported',v.item.error);if(item.id==='a'){const ref=v.project.referencePlanning.references[0];delivery={path:ref.path,sha256:ref.sha256,info:{controlled:true},summary:{qualification:{all_qualified:true}}};}}
 return {root,p,base,png,sent,call,batchId:batch.id,get origin(){return live.origin;},get service(){return service;},async restart(options={}){await stop();routing=options.routing??routing;live=await startTestServer(create);await connect();await call(base+'/open',{});}};
}
async function editor(f,options={}){const page=await openEditorPage({origin:f.origin,projectId:f.p.id,...options}),until=Date.now()+5000;while(page.$('#project-title').textContent!==f.p.name&&Date.now()<until)await page.idle();assert.equal(page.$('#project-title').textContent,f.p.name);return page;}
const plan={rows:[{id:'C01',name:'底板',description:'完整底板，排除领取',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]};

test('新批量制作缺少覆盖与保留审阅时暂停该图，不能批准或派发制作',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a']});await analyzed(f,f.sent[0]);
 await f.call(f.base+'/batch-components/settings',{batchId:f.batchId,settings:{totalMaxCalls:1,stopCondition:'合格即停'}});
 const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId,itemIds:['a']})).review;
 const approved=(await f.call(f.base+'/batch-components/approve',{batchId:f.batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true})).review;
 assert.match(approved.members[0].error,/覆盖.*保留.*审阅/);
 await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});
 const p=await f.call(f.base);assert.equal(p.sceneAssembly?.batches.length??0,0);assert.equal(p.referencePlanning.approvals.length,0);assert.equal(f.sent.length,1);
});

test('新连续制作必须审阅制作覆盖与保留项，不能通过另一入口建立未审阅新批次',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a']});await analyzed(f,f.sent[0]);
 const pageId=f.sent[0].context.pageId,s=await f.call(f.base+'/continuous-state/'+pageId);
 await assert.rejects(f.call(f.base+'/continuous-create',{pageId,listDigest:s.draft.digest,componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'合格即停'}),/覆盖.*保留.*审阅/);
 assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});

test('批量逐图审阅冻结完整覆盖、文字依赖及保留要求，重开设置与制作确认沿用同一摘要',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a']});await analyzed(f,f.sent[0]);
 const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId,'production');page.$('#batch-component-item-b').checked=false;
 await page.click('#batch-component-production-a');page.$('#continuous-coverage').value='full';page.$('#continuous-coverage').onchange();page.$('#continuous-text-dependency-0').value='C01';page.$('#continuous-text-dependency-0').onchange();page.$('#continuous-preserve-overlay').value='保留原弹窗外压暗';page.$('#continuous-preserve-overlay').oninput();
 await page.click('#continuous-create');
 let settings=(await f.call(f.base+'/batch-components')).batches[0];assert.equal(settings.overrides.a.productionReview.coverage,'full');
 const cold=await editor(f);await batchScope(cold,f.batchId,'production');await cold.click('#batch-component-production-a');assert.equal(cold.$('#continuous-coverage').value,'full');assert.equal(cold.$('#continuous-text-dependency-0').value,'C01');assert.equal(cold.$('#continuous-preserve-overlay').value,'保留原弹窗外压暗');cold.dispose();
 await page.click('#batch-component-production-a');assert.equal(page.$('#continuous-coverage').value,'full');assert.equal(page.$('#continuous-preserve-overlay').value,'保留原弹窗外压暗');await page.click('#generation-back');
 await page.click('#batch-component-review');assert.match(page.$('#batch-component-frozen').querySelectorAll('p').map(n=>n.textContent).join(' '),/完整界面.*保留原弹窗外压暗/);
 const r=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);assert.equal(r.members[0].input.productionReview.textDependencies[0].componentId,'C01');
 await page.click('#batch-component-approve');const p=await f.call(f.base),batch=p.sceneAssembly.batches[0];assert.equal(batch.confirmation.productionReview.coverage,'full');assert.equal(batch.confirmation.productionReview.preservation.overlay,'保留原弹窗外压暗');assert.equal(p.referencePlanning.approvals.length,1);assert.equal(f.sent.length,1);
});
test('批量组件处理从紧凑界面选择器全选清空并确认范围，取消及切换功能保留各自选择',async t=>{
 const f=await fixture(t),storage=new Map(),page=await editor(f,{storage});t.after(()=>page.dispose());const imported=(await f.call(f.base)).imageImport.batches[0].items,wanted=imported[0].pageId;
 await page.click('#reference-button');page.$('#analysis-scope').value='batch';await page.$('#analysis-scope').onchange();assert.ok(page.$('#batch-component-choose-pages'),'批量处理提供快速选择界面入口');
 await page.click('#batch-component-choose-pages');assert.equal(page.$('#batch-component-page-picker').hidden,false);await page.click('#batch-component-picker-clear');const box=page.$('#batch-component-picker-item-'+wanted);box.checked=true;box.onchange();page.$('#batch-component-picker-sort').value='name';page.$('#batch-component-picker-sort').onchange();assert.equal(page.$('#batch-component-picker-item-'+wanted).checked,true);assert.match(page.$('#batch-component-picker-count').textContent,/1 \/ 3/);await page.click('#batch-component-picker-apply');assert.equal(page.$('#batch-component-page-picker').hidden,true);assert.deepEqual(page.$('#batch-component-items').querySelectorAll('input').filter(n=>n.checked).map(n=>n.dataset.itemId),[wanted]);
 await page.click('#batch-component-choose-pages');await page.click('#batch-component-picker-all');await page.click('#batch-component-picker-cancel');assert.deepEqual(page.$('#batch-component-items').querySelectorAll('input').filter(n=>n.checked).map(n=>n.dataset.itemId),[wanted]);
 await page.click('#generation-button');page.$('#production-scope').value='batch';await page.$('#production-scope').onchange();await page.click('#batch-component-choose-pages');await page.click('#batch-component-picker-all');await page.click('#batch-component-picker-apply');assert.equal(page.$('#batch-component-items').querySelectorAll('input').filter(n=>n.checked).length,3);await page.click('#reference-button');assert.deepEqual(page.$('#batch-component-items').querySelectorAll('input').filter(n=>n.checked).map(n=>n.dataset.itemId),[wanted]);
 await page.click('#batch-component-choose-pages');await page.click('#batch-component-picker-clear');await page.click('#batch-component-picker-apply');assert.equal(page.$('#batch-component-analyze').disabled,true);assert.equal(f.sent.length,0);page.dispose();const cold=await editor(f,{storage});t.after(()=>cold.dispose());await cold.click('#reference-button');assert.equal(cold.$('#batch-component-items').querySelectorAll('input').some(n=>n.checked),false);assert.equal(f.sent.length,0);
});
test('快速界面选择同步删页与新增页，取消和Escape恢复焦点且不改变原范围',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());await page.click('#reference-button');page.$('#analysis-scope').value='batch';await page.$('#analysis-scope').onchange();await page.click('#batch-component-choose-pages');const p=await f.call(f.base),removed=p.imageImport.batches[0].items[1].pageId;await f.call(f.base+'/delete-page',{operationId:'picker-delete',pageId:removed,revision:p.revision});const added=(await f.call(f.base+'/pages',{operationId:'picker-add',name:'0-新增',width:160,height:96})).pages.at(-1);await page.advanceTimers(1500);assert.equal(page.$('#batch-component-picker-item-'+removed),null);assert.equal(page.$('#batch-component-picker-item-'+added.id).checked,false);assert.match(page.$('#batch-component-picker-count').textContent,/2 \/ 3/);await page.click('#batch-component-picker-apply');assert.equal(page.$('#batch-component-item-'+added.id).checked,false);assert.equal(page.document.activeElement.id,'batch-component-choose-pages');
 await page.click('#batch-component-choose-pages');await page.click('#batch-component-picker-clear');page.$('#batch-component-page-picker').onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});assert.equal(page.$('#batch-component-page-picker').hidden,true);assert.equal(page.$('#batch-component-production').hidden,false);assert.notEqual(page.$('#editor').inert,true);assert.equal(page.$('#batch-component-items').querySelectorAll('input').filter(n=>n.checked).length,2);assert.equal(page.document.activeElement.id,'batch-component-choose-pages');assert.equal(f.sent.length,0);
});
test('组件处理范围按当前页面选择，删除的导入页排除且新建页可以跨导入范围分析制作',async t=>{
 const f=await fixture(t),before=await f.call(f.base),old=before.imageImport.batches[0].items,removed=old[1].pageId;
 let p=await f.call(f.base+'/pages',{operationId:'new-page',name:'3-新建界面',width:160,height:96});const added=p.pages.at(-1);
 p=await f.call(f.base+'/references',{pageId:added.id,name:'新建原图.png',role:'structure',png:f.png.toString('base64')});
 await f.call(f.base+'/delete-page',{operationId:'remove-imported',pageId:removed,revision:p.revision});
 const storage=new Map([[`layerscene-component-scope-${f.p.id}-analysis`,f.batchId]]),page=await editor(f,{storage});t.after(()=>page.dispose());await page.click('#reference-button');
 assert.deepEqual(page.$('#analysis-scope').children.map(n=>n.textContent),['当前界面','批量处理']);assert.equal(page.$('#analysis-scope').value,'batch','旧文件夹偏好迁移为当前页面批量范围');
 const wanted=[old[0].pageId,added.id],boxes=page.$('#batch-component-items').querySelectorAll('input');assert.deepEqual(new Set(boxes.map(n=>n.dataset.itemId)),new Set((await f.call(f.base)).pages.map(p=>p.id)));assert.equal(boxes.some(n=>n.dataset.itemId===removed),false);
 for(const n of boxes)n.checked=wanted.includes(n.dataset.itemId);await page.click('#batch-component-analyze');assert.equal(f.sent.length,2);assert.deepEqual(new Set(f.sent.map(e=>e.context.pageId)),new Set(wanted));for(const e of [...f.sent])await analyzed(f,e);await saveReviewedSettings(f,{batchId:'current-pages',settings:{stopCondition:'合格即停'}});
 await page.click('#generation-button');assert.deepEqual(page.$('#production-scope').children.map(n=>n.textContent),['当前界面','批量处理']);page.$('#production-scope').value='batch';await page.$('#production-scope').onchange();
 for(const n of page.$('#batch-component-items').querySelectorAll('input'))n.checked=wanted.includes(n.dataset.itemId);await page.click('#batch-component-review');
 const batch=(await f.call(f.base+'/batch-components')).batches.find(b=>b.batchId==='current-pages'),review=batch.reviews.at(-1);assert.deepEqual(new Set(review.members.map(m=>m.source.pageId)),new Set(wanted));assert.equal(review.totalMaxCalls,4);assert.equal(f.sent.length,2);assert.equal(review.confirmedAt,undefined);
 assert.equal((await f.call(f.base)).imageImport.batches[0].items.length,2,'原导入记录保留历史成员');
 await page.click('#batch-component-approve');await page.click('#batch-component-advance');const production=f.sent.filter(e=>e.context.kind==='component-generation');assert.equal(production.length,2);assert.deepEqual(new Set(production.map(e=>e.context.pageId)),new Set(wanted));assert.equal((await f.call(f.base)).referencePlanning.approvals.length,2);
});
test('无导入记录的已有单张清单可直接批量制作，删页刷新保留勾选并阻止执行旧范围',async t=>{
 const f=await fixture(t),p=await f.call('/api/projects',{name:'当前界面范围',width:160,height:96}),g={...f,p,base:`/api/projects/${p.id}`};
 const first=p.pages[0];await g.call(g.base+'/references',{pageId:first.id,name:'当前原图.png',role:'structure',png:f.png.toString('base64')});
 let next=await g.call(g.base+'/pages',{operationId:'second',name:'2-第二页',width:160,height:96});const second=next.pages.at(-1);next=await g.call(g.base+'/references',{pageId:second.id,name:'第二页原图.png',role:'structure',png:f.png.toString('base64')});
 for(const target of [first,second]){const ref=next.referencePlanning.references.find(r=>r.source.pageId===target.id);await g.call(g.base+'/continuous-analysis',{pageId:target.id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}});await analyzed(g,f.sent.at(-1));}
 const storage=new Map(),page=await editor(g,{storage});t.after(()=>page.dispose());await page.click('#generation-button');page.$('#production-scope').value='batch';await page.$('#production-scope').onchange();await page.click('#batch-component-review');
 const original=(await g.call(g.base+'/batch-components')).workspace.reviews.at(-1);assert.equal(original.members.length,2);assert.equal(original.totalMaxCalls,4);assert.equal(f.sent.length,2);
 next=await g.call(g.base);await g.call(g.base+'/delete-page',{operationId:'delete-second',pageId:second.id,revision:next.revision});await page.advanceTimers(1500);
 assert.equal(page.$('#batch-component-item-'+second.id),null);assert.equal(page.$('#batch-component-item-'+first.id).checked,true);assert.equal(page.$('#batch-component-approve').disabled,true);
 await assert.rejects(g.call(g.base+'/batch-components/approve',{batchId:'current-pages',reviewId:original.id,reviewDigest:original.digest,confirmed:true}),/已删除界面/);
 await assert.rejects(g.call(g.base+'/batch-components/analyze',{batchId:'current-pages',mode:'original',itemIds:[second.id]}),/已不存在/);
 page.$('#batch-component-sort').value='name';page.$('#batch-component-sort').onchange();const added=(await g.call(g.base+'/pages',{operationId:'later-page',name:'0-新增界面',width:160,height:96})).pages.at(-1);await page.advanceTimers(1500);assert.equal(page.$('#batch-component-item-'+added.id).checked,false,'新增页面可选但不自动扩大已勾选范围');assert.equal(page.$('#batch-component-items').children[0].dataset.name,'0-新增界面');assert.equal(page.$('#batch-component-item-'+first.id).checked,true);
 assert.equal((await g.call(g.base+'/batch-components')).workspace.reviews.at(-1).digest,original.digest);page.dispose();await f.restart();Object.defineProperty(g,'origin',{get:()=>f.origin});const cold=await editor(g,{storage});t.after(()=>cold.dispose());await cold.click('#generation-button');assert.equal(cold.$('#production-scope').value,'batch');assert.equal(cold.$('#batch-component-item-'+second.id),null);assert.equal(f.sent.length,2);
});
test('批次成员源步骤只保存完整分析覆盖，所选范围从批次唯一提交，普通单张仍明确分析',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-review-a');await page.click('#planning-step-source');page.$('#planning-instruction').value='本图保留完整边框，普通文字独立';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');
 assert.equal(f.sent.length,2,'批次成员的源步骤保存设置，不提交另一个单张分析');assert.equal(page.$('#batch-component-production').hidden,false);assert.equal((await f.call(f.base+'/batch-components')).batches[0].analysisSettings.overrides.a.instructions,'本图保留完整边框，普通文字独立');
 await page.click('#batch-component-step-analysis');page.$('#batch-component-item-b').checked=false;await page.click('#batch-component-analyze');assert.equal(f.sent.length,3);assert.match(f.sent.at(-1).text,/本图保留完整边框/);const itemA=(await f.call(f.base)).imageImport.batches[0].items.find(i=>i.id==='a');assert.equal(f.sent.at(-1).context.pageId,itemA.pageId);await analyzed(f,f.sent.at(-1));
 await page.click('#batch-component-back');await page.click('#reference-button');page.$('#analysis-scope').value='single';await page.$('#analysis-scope').onchange();await page.click('#planning-step-source');page.$('#planning-instruction').value='单张独立分析新要求';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');assert.equal(f.sent.length,4);assert.match(f.sent.at(-1).text,/单张独立分析新要求/);
});
test('批次统一设置和逐图来源覆盖使用完整分析表单，设置不派发且明确开始保留实际来源',async t=>{
 const f=await fixture(t),visuals=await selectVisuals(f),page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);assert.ok(page.$('#batch-component-edit-shared'),'统一规则打开完整分析表单');await page.click('#batch-component-edit-shared');assert.equal(page.$('#reference-planning').hidden,false);page.$('#planning-instruction').value='统一保留完整造型，普通文字独立';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');assert.equal(f.sent.length,2);assert.equal(page.$('#batch-component-production').hidden,false);
 await page.click('#batch-component-edit-b');page.$('#analysis-batch-source').value='selected';page.$('#analysis-batch-source').onchange();page.$('#planning-instruction').value='本图使用选用视觉结果';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');assert.equal(f.sent.length,2);await page.click('#batch-component-analyze');const requests=f.sent.filter(e=>e.context.kind==='reference-analysis');assert.equal(requests.length,2);assert.match(requests.find(e=>e.context.pageId===visuals[0].source.pageId).text,/统一保留完整造型/);assert.equal(requests.find(e=>e.context.pageId===visuals[0].source.pageId).context.visualBasis.referenceId,visuals[0].source.referenceId);assert.equal(requests.find(e=>e.context.pageId===visuals[1].source.pageId).context.visualBasis.referenceId,visuals[1].selection.referenceId);
});
test('批次补充核验保存原清单修订与标注规则，唯一开始创建可追溯修订且重复开始复用原请求',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-review-a');page.$('#component-name-C01').value='本图已修订底板';page.$('#component-name-C01').oninput();page.$('#plan-ordinaryTexts-0-content').value='立即领取';page.$('#plan-ordinaryTexts-0-content').oninput();page.$('#component-description-C01').value='完整底板，排除立即领取';page.$('#component-description-C01').oninput();await page.click('#continuous-save');assert.match(page.$('#planning-status').textContent,/清单修订已保存/);const saved=await f.call(f.base+'/continuous-state/'+(await f.call(f.base)).imageImport.batches[0].items[0].pageId);
 await page.click('#planning-step-source');page.$('#analysis-intent').value='recheck';page.$('#analysis-intent').onchange();await page.click('#continuous-adopt');assert.equal(page.$('#batch-component-production').hidden,false,page.$('#planning-status').textContent);assert.equal(f.sent.length,2);await page.click('#batch-component-step-analysis');page.$('#batch-component-item-b').checked=false;await page.click('#batch-component-analyze');assert.equal(f.sent.length,3,JSON.stringify((await f.call(f.base+'/batch-components')).batches[0].analyses.at(-1).members.map(m=>({error:m.error,intent:m.intent,expectedListDigest:m.expectedListDigest,analysisRevision:m.analysisRevision}))));assert.match(f.sent.at(-1).text,/对照 context.previousDraft.*已保存.*标注/);assert.equal(f.sent.at(-1).context.previousDraft.digest,saved.draft.digest);assert.equal(f.sent.at(-1).context.previousDraft.rows[0].name,'本图已修订底板');assert.equal(f.sent.at(-1).context.previousDraft.ordinaryTexts[0].content,'立即领取');assert.deepEqual(f.sent.at(-1).context.previousDraft.annotations??[],saved.draft.annotations??[]);await page.click('#batch-component-step-analysis');await page.click('#batch-component-analyze');assert.equal(f.sent.length,3,'再次开始核对同一修订请求');assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});
test('完整批次分析草稿跨图隔离，迟到保存不抢当前图，保存受阻保留输入和原覆盖',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-edit-a');page.$('#planning-instruction').value='图A未保存草稿';page.$('#planning-instruction').oninput();await page.click('#reference-back');await page.click('#batch-component-edit-b');assert.equal(page.$('#planning-instruction').value,'');page.$('#planning-instruction').value='图B已保存覆盖';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');await page.click('#batch-component-edit-a');assert.equal(page.$('#planning-instruction').value,'图A未保存草稿');
 const gate=page.delayNextResponse({path:f.base+'/batch-components/analysis-settings'}),saving=page.click('#continuous-adopt');await gate.arrived;await page.key('Escape');await batchScope(page,f.batchId);await page.click('#batch-component-edit-b');page.$('#planning-instruction').value='图B当前编辑';page.$('#planning-instruction').oninput();gate.release();await saving;assert.equal(page.$('#reference-planning').hidden,false);assert.equal(page.$('#planning-instruction').value,'图B当前编辑');
 const file=join(f.root,f.p.id,'project.json'),backup=file+'.saved';await rename(file,backup);await mkdir(file);try{await page.click('#continuous-adopt');assert.equal(page.$('#reference-planning').hidden,false);assert.equal(page.$('#planning-instruction').value,'图B当前编辑');assert.equal((await f.call(f.base+'/batch-components')).batches[0].analysisSettings.overrides.b.instructions,'图B已保存覆盖');}finally{await rm(file,{recursive:true});await rename(backup,file);}
 await page.click('#continuous-adopt');const state=(await f.call(f.base+'/batch-components')).batches[0];assert.equal(state.analysisSettings.overrides.a.instructions,'图A未保存草稿');assert.equal(state.analysisSettings.overrides.b.instructions,'图B当前编辑');assert.equal(state.analyses.length,0);assert.equal(f.sent.length,0);
});
test('统一补充核验逐图冻结适用清单，无清单图项暂停且其他独立图继续',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a']});await analyzed(f,f.sent[0]);const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-step-analysis');await page.click('#batch-component-edit-shared');await page.click('#planning-step-source');page.$('#analysis-intent').value='recheck';page.$('#analysis-intent').onchange();await page.click('#continuous-adopt');assert.equal(f.sent.length,1);page.$('#batch-component-item-b').checked=true;await page.click('#batch-component-analyze');assert.equal(f.sent.length,2);const latest=(await f.call(f.base+'/batch-components')).batches[0].analyses.at(-1);assert.equal(latest.members.length,2);assert.ok(latest.members.find(m=>m.source.itemId==='a').analysisKey);assert.match(latest.members.find(m=>m.source.itemId==='b').error,/已保存清单/);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});
test('分析总览逐图展示生效来源方式与要求摘要，明确统一和覆盖且保持零派发',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-edit-shared');page.$('#planning-instruction').value='统一保留功能，普通文字独立';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');await page.click('#batch-component-edit-b');page.$('#analysis-batch-source').value='selected';page.$('#analysis-batch-source').onchange();page.$('#planning-instruction').value='本图核对装饰边界';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');
 assert.ok(page.$('#batch-component-effective-a'),'每图有只读生效设置摘要');assert.match(page.$('#batch-component-effective-a').textContent,/沿用统一设置.*导入原图.*分析当前图片.*统一保留功能，普通文字独立/);assert.match(page.$('#batch-component-effective-b').textContent,/本图覆盖.*明确选用.*分析当前图片.*本图核对装饰边界/);assert.equal(f.sent.length,0);assert.equal((await f.call(f.base+'/batch-components')).batches[0].analyses.length,0);
});
test('全新模块与服务冷重开恢复已保存选用结果分析设置，逐图原图覆盖独立且明确开始来源正确',async t=>{
 const f=await fixture(t),visuals=await selectVisuals(f);
 const [a,b]=visuals.map(m=>m.source.pageId);
 const updated=await f.call(f.base+'/references',{pageId:b,name:'图B新原图.png',role:'structure',png:labeledPng(f.png,'new-b').toString('base64')});
 const newSource=updated.referencePlanning.references.at(-1);
 assert.equal(newSource.source.pageId,b);assert.notEqual(newSource.id,visuals[1].selection.referenceId);
 const page=await editor(f);t.after(()=>page.dispose());await chooseImportedPages(f,page);
 const item=page.$('#batch-component-item-'+b);item.checked=false;item.onchange();
 await page.click('#batch-component-edit-shared');
 page.$('#analysis-batch-source').value='selected';page.$('#analysis-batch-source').onchange();
 page.$('#planning-instruction').value='统一验收规则：普通文字独立归属，保留全部功能内容';page.$('#planning-instruction').oninput();
 await page.click('#continuous-adopt');
 await page.click('#batch-component-edit-'+b);
 page.$('#analysis-batch-source').value='original';page.$('#analysis-batch-source').onchange();
 page.$('#planning-instruction').value='图B按新原图核对边界';page.$('#planning-instruction').oninput();
 await page.click('#continuous-adopt');
 const before=updated.imageImport.batches[0].items.map(i=>i.source.sha256);
 assert.equal(f.sent.length,2);page.dispose();await f.restart();
 const cold=await editor(f);t.after(()=>cold.dispose());
 cold.$('#project-more').open=true;await batchScope(cold,'batch');
 assert.equal(cold.$('#batch-component-item-'+a).checked,true);
 assert.equal(cold.$('#batch-component-item-'+b).checked,false,'未提交时取消的图项在冷重开后保持排除');
 assert.match(cold.$('#batch-component-source-summary').textContent,/明确选用的视觉结果/);
 assert.match(cold.$('#batch-component-effective-'+a).textContent,/沿用统一设置.*明确选用.*统一验收规则/);
 assert.match(cold.$('#batch-component-effective-'+b).textContent,/本图覆盖.*当前界面图片.*图B按新原图/);
 await cold.click('#batch-component-edit-shared');
 assert.equal(cold.$('#analysis-batch-source').value,'selected');
 assert.equal(cold.$('#analysis-batch-preview').src,f.base+'/references/'+visuals[0].selection.referenceId);
 assert.equal(cold.$('#analysis-intent').value,'current');
 assert.equal(cold.$('#planning-instruction').value,'统一验收规则：普通文字独立归属，保留全部功能内容');
 await cold.click('#reference-back');await cold.click('#batch-component-edit-'+b);
 assert.equal(cold.$('#analysis-batch-source').value,'original');
 assert.equal(cold.$('#analysis-batch-preview').src,f.base+'/references/'+newSource.id);
 assert.equal(cold.$('#planning-instruction').value,'图B按新原图核对边界');
 await cold.click('#reference-back');assert.equal(f.sent.length,2);
 await cold.click('#batch-component-analyze');
 const requests=f.sent.filter(e=>e.context.kind==='reference-analysis');assert.equal(requests.length,1);
 assert.equal(requests[0].context.pageId,a);assert.equal(requests[0].context.visualBasis.referenceId,visuals[0].selection.referenceId);
 assert.equal(requests.some(e=>e.context.pageId===b),false);
 assert.deepEqual((await f.call(f.base)).imageImport.batches[0].items.map(i=>i.source.sha256),before);
});
test('补充核验统一规则冷重开保留方式要求和修订身份，逐图原图覆盖及原请求保持独立',async t=>{
 const f=await fixture(t),visuals=await selectVisuals(f);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'selected',itemIds:['a','b']});for(const e of f.sent.filter(e=>e.context.kind==='reference-analysis'))await analyzed(f,e);const originalRequests=f.sent.map(e=>e.requestId),page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-step-analysis');await page.click('#batch-component-edit-shared');await page.click('#planning-step-source');page.$('#analysis-intent').value='recheck';page.$('#analysis-intent').onchange();page.$('#planning-instruction').value='统一核验完整边界与独立文字';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');await page.click('#batch-component-edit-b');await page.click('#planning-step-source');page.$('#analysis-batch-source').value='original';page.$('#analysis-batch-source').onchange();page.$('#analysis-intent').value='current';page.$('#analysis-intent').onchange();page.$('#planning-instruction').value='图B按原图常规分析';page.$('#planning-instruction').oninput();await page.click('#continuous-adopt');const revision=(await f.call(f.base+'/batch-components')).batches[0].analysisSettings.analysisRevision;assert.ok(revision);page.dispose();await f.restart();
 const cold=await editor(f);t.after(()=>cold.dispose());await batchScope(cold,f.batchId);await cold.click('#batch-component-step-analysis');assert.match(cold.$('#batch-component-effective-a').textContent,/沿用统一设置.*明确选用.*补充核验.*统一核验完整边界/);assert.match(cold.$('#batch-component-effective-b').textContent,/本图覆盖.*导入原图.*分析当前图片.*图B按原图常规分析/);await cold.click('#batch-component-edit-shared');await cold.click('#planning-step-source');assert.equal(cold.$('#analysis-batch-source').value,'selected');assert.equal(cold.$('#analysis-intent').value,'recheck');assert.equal(cold.$('#planning-instruction').value,'统一核验完整边界与独立文字');await cold.click('#reference-back');assert.deepEqual(f.sent.map(e=>e.requestId),originalRequests);assert.equal((await f.call(f.base+'/batch-components')).batches[0].analysisSettings.analysisRevision,revision);await cold.click('#batch-component-analyze');const requests=f.sent.slice(originalRequests.length);assert.equal(requests.length,2);assert.equal(requests.find(e=>e.context.pageId===visuals[0].source.pageId).context.visualBasis.referenceId,visuals[0].selection.referenceId);assert.match(requests.find(e=>e.context.pageId===visuals[0].source.pageId).text,/对照 context.previousDraft/);assert.equal(requests.find(e=>e.context.pageId===visuals[1].source.pageId).context.visualBasis.referenceId,visuals[1].source.referenceId);assert.match(requests.find(e=>e.context.pageId===visuals[1].source.pageId).text,/图B按原图常规分析/);await cold.click('#batch-component-step-analysis');await cold.click('#batch-component-analyze');assert.equal(f.sent.length,originalRequests.length+2);
});
test('未提交范围与排序按功能在新模块恢复，较新服务冻结成员优先于旧本地草稿',async t=>{
 const f=await fixture(t,{naturalNames:true}),storage=new Map(),page=await editor(f,{storage});t.after(()=>page.dispose());await batchScope(page,f.batchId);page.$('#batch-component-item-b').checked=false;page.$('#batch-component-item-b').onchange();page.$('#batch-component-sort').value='name';page.$('#batch-component-sort').onchange();await batchScope(page,f.batchId,'production');page.$('#batch-component-item-a').checked=false;page.$('#batch-component-item-a').onchange();page.$('#batch-component-sort').value='created';page.$('#batch-component-sort').onchange();page.dispose();
 const cold=await editor(f,{storage});t.after(()=>cold.dispose());await batchScope(cold,f.batchId);assert.equal(cold.$('#batch-component-item-a').checked,true);assert.equal(cold.$('#batch-component-item-b').checked,false);assert.equal(cold.$('#batch-component-sort').value,'name');await batchScope(cold,f.batchId,'production');assert.equal(cold.$('#batch-component-item-a').checked,false);assert.equal(cold.$('#batch-component-item-b').checked,true);assert.equal(cold.$('#batch-component-sort').value,'created');assert.equal(f.sent.length,0);cold.dispose();
 await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['b']});await analyzed(f,f.sent[0]);await saveReviewedSettings(f,{batchId:f.batchId,settings:{maxCallsPerComponent:1,stopCondition:'合格即停'}});const review=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId,itemIds:['b']})).review;const fresh=await editor(f,{storage});t.after(()=>fresh.dispose());await batchScope(fresh,f.batchId);assert.equal(fresh.$('#batch-component-item-a').checked,false);assert.equal(fresh.$('#batch-component-item-b').checked,true);await batchScope(fresh,f.batchId,'production');assert.equal(fresh.$('#batch-component-item-a').checked,false);assert.equal(fresh.$('#batch-component-item-b').checked,true);assert.equal((await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1).digest,review.digest);assert.equal(f.sent.length,1);
});
async function batchScope(page,batchId,feature='analysis',mode='original'){
 await page.click(feature==='analysis'?'#reference-button':'#generation-button');
 const select=page.$('#'+feature+'-scope');assert.ok(select,'唯一功能入口提供处理范围');select.value=batchId;await select.onchange();await page.idle();
 if(feature==='analysis'&&mode==='selected'){await page.click('#batch-component-step-analysis');await page.click('#batch-component-edit-shared');page.$('#analysis-batch-source').value=mode;page.$('#analysis-batch-source').onchange();await page.click('#continuous-adopt');}
}
async function saveReviewedSettings(f,input){
 const state=await f.call(f.base+'/batch-components'),b=input.batchId==='current-pages'?state.workspace:state.batches.find(b=>b.batchId===input.batchId),analysis=b?.currentAnalysis??b?.analyses.find(a=>a.id===b.selectedAnalysisId)??b?.analyses.at(-1),overrides={...b?.overrides,...input.overrides};
 for(const m of analysis?.members??[]){const d=m.state?.draft;if(d){const current=overrides[m.source.itemId]??{};overrides[m.source.itemId]={...current,productionReview:current.productionReview??fixtureProductionReview(d)};}}
 return f.call(f.base+'/batch-components/settings',{...input,overrides});
}
async function analyzed(f,e,changes={}) {
 const ref=e.context.references.find(r=>r.id===e.context.visualBasis.referenceId);
 return f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控实际观察',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{projectId:f.p.id,pageId:e.context.pageId,inputDigest:e.context.inputDigest,...plan,observations:[{componentId:'C01',sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,Math.min(80,ref.width),Math.min(48,ref.height)],includes:'底板',excludes:'领取',evidence:'受控观察边界',observationMethod:'actual-image-review',status:'observed'}],...changes}},{authorization:`Bearer ${e.callback.token}`});
}

test('整批总额按实际新增路线推荐并完整分配，同名组件以图项区分且超限明确反馈',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});
 for(const [i,e]of [...f.sent].entries())await analyzed(f,e,i?{rows:[{...plan.rows[0],outputType:'单图'}]}:{});
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:7,stopCondition:'合格即停；未知核对原请求'}});
 const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId})).review;
 assert.equal(r.recommendedMaxCalls,3);assert.equal(r.minimumMaxCalls,2);assert.equal(r.maximumMaxCalls,10);assert.equal(r.totalMaxCalls,7);
 assert.deepEqual(r.members.map(m=>m.input.memberBudgets),[[{componentId:'C01',maxCalls:4}],[{componentId:'C01',maxCalls:3}]]);
 assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:1,stopCondition:'合格即停'}});
 await assert.rejects(f.call(f.base+'/batch-components/review',{batchId:f.batchId}),/总额.*2.*10/);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:11,stopCondition:'合格即停'}});
 await assert.rejects(f.call(f.base+'/batch-components/review',{batchId:f.batchId}),/总额.*2.*10/);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:7,allocations:[{itemId:'a',componentId:'C01',maxCalls:2},{itemId:'b',componentId:'C01',maxCalls:5}],stopCondition:'合格即停'}});
 await assert.rejects(f.call(f.base+'/batch-components/review',{batchId:f.batchId}),/各路线1至6或1至4次上限/);
});

test('用户逐件分配完整冻结，重复确认和重开沿用原额度，新总览扣除已有批准',async t=>{
 const f=await fixture(t,{differentSources:true});await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 const settings={totalMaxCalls:5,allocations:[{itemId:'a',componentId:'C01',maxCalls:1},{itemId:'b',componentId:'C01',maxCalls:4}],stopCondition:'各件合格即停；未知保留原许可'};
 await saveReviewedSettings(f,{batchId:f.batchId,settings});
 const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId})).review;
 assert.deepEqual(r.members.map(m=>m.input.maxCalls),[1,4]);
 const confirmation={batchId:f.batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true};await f.call(f.base+'/batch-components/approve',confirmation);await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});
 const made=f.sent.filter(e=>e.context.kind==='component-generation');assert.deepEqual(made.map(e=>e.context.maxCalls),[1,4]);
 await f.call(`/api/component-codex/callback/${made[0].requestId}`,{requestId:made[0].requestId,targetThreadId:made[0].targetThreadId,status:'unknown',error:'受控结果未知'},{authorization:`Bearer ${made[0].callback.token}`});
 await f.restart();await f.call(f.base+'/batch-components/approve',confirmation);await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:0,stopCondition:'沿用原批准'}});
 const next=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId})).review;
 assert.equal(next.totalMaxCalls,0);assert.equal(next.recommendedMaxCalls,0);assert.equal(next.originalAllocatedMaxCalls,5);assert.deepEqual(next.members.map(m=>m.productionMembers[0].maxCalls),[1,4]);assert.equal(next.members[0].productionMembers[0].remainingCalls,1);
 const repeated=(await f.call(f.base+'/batch-components/approve',{batchId:f.batchId,reviewId:next.id,reviewDigest:next.digest,confirmed:true})).review;assert.ok(repeated.members.every(m=>m.assemblyBatchId),'零新增总览继续引用已有批准和原装配');
 const p=await f.call(f.base);assert.equal(p.referencePlanning.approvals.length,2);assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,2);assert.equal(p.componentGeneration.tasks[0].maxCalls,1);
});

test('编辑器推荐整批总额，可改总额和展开逐件分配，一次确认后冻结且返回保留',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId,'production');
 assert.equal(page.$('#batch-component-shared-budget').value,'4');assert.match(page.$('#batch-component-budget-guidance').textContent,/推荐.*4.*2.*12/);
 page.$('#batch-component-shared-budget').value='1';await page.$('#batch-component-shared-budget').oninput();await page.click('#batch-component-review');assert.match(page.$('#batch-component-status').textContent,/总额.*2.*12/);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
 page.$('#batch-component-shared-budget').value='5';await page.$('#batch-component-shared-budget').oninput();await page.click('#batch-component-review');
 assert.match(page.$('#batch-component-summary').textContent,/新增调用上限：5/);assert.ok(page.$('#batch-component-allocations'));
 const firstAllocation=page.$('#batch-component-allocation-a-C01');firstAllocation.value='1';await firstAllocation.oninput();firstAllocation.focus();await page.advanceTimers(1500);assert.ok(page.$('#batch-component-allocation-a-C01')===firstAllocation,'轮询保留逐件输入');assert.ok(page.document.activeElement===firstAllocation,'轮询保留当前焦点');assert.equal(page.$('#batch-component-approve').disabled,true);
 page.$('#batch-component-allocation-b-C01').value='4';await page.$('#batch-component-allocation-b-C01').oninput();await page.click('#batch-component-apply-allocations');
 const r=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);assert.deepEqual(r.members.map(m=>m.input.maxCalls),[1,4]);assert.equal(r.totalMaxCalls,5);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
 await page.click('#batch-component-approve');assert.equal(page.$('#batch-component-allocation-a-C01').disabled,true);assert.equal(page.$('#batch-component-apply-allocations').disabled,true);
 await page.click('#batch-component-back');await batchScope(page,f.batchId,'production');assert.match(page.$('#batch-component-summary').textContent,/已确认.*新增调用上限：5/);assert.equal(page.$('#batch-component-allocation-b-C01').disabled,true);
});

test('确认前修改总额须重新核对，失配或超路线逐件分配不产生批准',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 const save=settings=>saveReviewedSettings(f,{batchId:f.batchId,settings:{stopCondition:'合格即停',...settings}}),review=()=>f.call(f.base+'/batch-components/review',{batchId:f.batchId});
 await save({totalMaxCalls:4});const old=(await review()).review;await save({totalMaxCalls:3});
 await assert.rejects(f.call(f.base+'/batch-components/approve',{batchId:f.batchId,reviewId:old.id,reviewDigest:old.digest,confirmed:true}),/设置已变化.*重新/);
 assert.equal((await f.call(f.base+'/batch-components')).batches[0].reviews[0].confirmedAt,undefined);
 await save({totalMaxCalls:3,allocations:[{itemId:'a',componentId:'C01',maxCalls:1},{itemId:'a',componentId:'C01',maxCalls:2}]});await assert.rejects(review(),/逐件分配须唯一覆盖/);
 await save({totalMaxCalls:4,allocations:[{itemId:'a',componentId:'C01',maxCalls:1},{itemId:'b',componentId:'C01',maxCalls:2}]});await assert.rejects(review(),/合计等于新增总额/);
 assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});

async function chooseImportedPages(f,page){
 const more=page.$('#project-more');more.open=true;
 const entry=more.querySelector('#reference-button');assert.ok(entry&&!entry.hidden&&!entry.disabled);
 await page.click('#reference-button');
 const scope=page.$('#analysis-scope');
 assert.equal(page.$('#analysis-tools').hidden,false);
 assert.deepEqual(scope.children.map(option=>option.value),['single','batch']);
 scope.value='batch';await scope.onchange();await page.idle();
 assert.equal(page.$('#batch-component-production').hidden,false);
 assert.equal(page.$('#generation-button').getAttribute('aria-current'),'false');assert.equal(page.$('#visual-button').getAttribute('aria-current'),'false');
 assert.equal(entry.getAttribute('aria-current'),'true','当前工具为组件分析');assert.equal(entry.getAttribute('aria-expanded'),'true');assert.equal(page.$('#generation-button').getAttribute('aria-expanded'),'false','当前未打开组件制作面板');
 assert.equal(page.$('#analysis-tools').hidden,false);assert.equal(page.$('#production-tools').hidden,true);assert.equal(page.$('#workspace-chat').textContent,'组件制作聊天');
 const imported=(await f.call(f.base)).imageImport.batches.find(b=>b.id===f.batchId).items;
 const selected=new Set(imported.map(item=>item.pageId));
 await page.click('#batch-component-choose-pages');await page.click('#batch-component-picker-clear');
 for(const id of selected){const box=page.$('#batch-component-picker-item-'+id);box.checked=true;box.onchange();}
 await page.click('#batch-component-picker-apply');
 return {selected,more,entry};
}

test('从更多打开组件分析并勾选导入界面，进入范围不派发且返回后焦点回到更多',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());
 await openImageImportBatch(page,f.batchId);assert.equal(page.$('#batch-import-analyze-'+f.batchId),null,'导入总览只提供导入结果');
 await page.click('#batch-import-back');
 const {selected,more,entry}=await chooseImportedPages(f,page);
 assert.equal(f.sent.length,0);
 await page.click('#batch-component-analyze');assert.equal(f.sent.length,2);
 assert.deepEqual(new Set(f.sent.map(e=>e.context.pageId)),selected);
 const returned=()=>page.$('#batch-component-results').children.filter(card=>card.querySelectorAll('p').some(line=>line.textContent.includes('独立可编辑文字：领取')));
 await analyzed(f,f.sent[0]);await page.click('#batch-component-refresh');
 assert.equal(returned().length,1,'首张完成后即可查看其清单，另一张等待回执');
 await analyzed(f,f.sent[1]);await page.click('#batch-component-refresh');
 assert.equal(returned().length,2,'刷新后两张均显示独立文字');
 const s=await f.call(f.base+'/batch-components');assert.equal(s.workspace.analyses[0].members.length,2);
 assert.deepEqual(s.workspace.analyses[0].members.map(m=>m.status),['completed','completed']);
 const p=await f.call(f.base);assert.equal(p.referencePlanning.approvals.length,0);assert.equal(p.componentGeneration?.tasks?.length??0,0);
 await page.click('#batch-component-back');assert.equal(page.$('#workflow-panel').hidden,true);
 assert.equal(more.open,false);assert.equal(page.document.activeElement,page.$('#project-more-toggle'));
 assert.equal(page.$('#generation-button').getAttribute('aria-current'),'false');assert.equal(entry.getAttribute('aria-current'),'false');assert.equal(entry.getAttribute('aria-expanded'),'false');
 assert.equal(f.sent.length,2);
});
test('制作批次按真实清单显示前置条件，无清单禁用总览，混合就绪项仍可独立审阅',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId,'production');
 assert.equal(page.$('#batch-component-review').disabled,true);assert.equal(page.$('#batch-component-shared-budget').disabled,true);assert.equal(page.$('#batch-component-shared-stop').disabled,true);
 const feedback=page.$('#batch-component-prerequisites');assert.match(feedback.textContent,/组件分析.*处理范围.*同一批次/);assert.match(feedback.textContent,/a.png.*2 张/);assert.doesNotMatch(page.$('#batch-component-status').textContent,/请选择本次分析/);assert.equal(f.sent.length,0);assert.equal((await f.call(f.base+'/batch-components')).batches.length,0);
 await page.advanceTimers(1500);assert.equal(page.$('#batch-component-review').disabled,true);assert.match(feedback.textContent,/尚无.*清单/);
 await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});const itemB=(await f.call(f.base)).imageImport.batches[0].items.find(i=>i.id==='b');await analyzed(f,f.sent.find(e=>e.context.pageId===itemB.pageId));
 await page.click('#batch-component-refresh');assert.equal(page.$('#batch-component-review').disabled,false);assert.equal(page.$('#batch-component-shared-budget').disabled,false);assert.match(feedback.textContent,/1 张清单就绪.*1 张/);
 page.$('#batch-component-item-b').checked=false;page.$('#batch-component-item-b').onchange();assert.equal(page.$('#batch-component-review').disabled,true);page.$('#batch-component-item-b').checked=true;page.$('#batch-component-item-b').onchange();assert.equal(page.$('#batch-component-review').disabled,false);
 await page.click('#batch-component-review');const review=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);assert.equal(review.members.length,2);assert.equal(review.members.filter(m=>m.input).length,1);assert.equal(review.totalMaxCalls,2);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);assert.equal(f.sent.length,2);
});
test('批次范围异步打开完成后聚焦可见返回，分析制作轮询均保留当前控件焦点',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());
 for(const [feature,navigation]of [['analysis','reference'],['production','generation']]){
  page.$('#project-more').open=true;
  await page.click('#'+navigation+'-button');const select=page.$('#'+feature+'-scope');select.value=f.batchId;select.focus();const gate=page.delayNextResponse({path:f.base+'/batch-components',method:'GET'}),opening=select.onchange();await gate.arrived;
  page.document.body.focus();gate.release();await opening;await page.idle();assert.equal(page.document.activeElement?.id,'batch-component-back');for(let n=page.document.activeElement;n;n=n.parentElement)assert.equal(n.hidden,false,'焦点须位于可见返回动作');
  page.$('#batch-component-sort').focus();await page.advanceTimers(1500);assert.equal(page.document.activeElement?.id,'batch-component-sort','轮询保留用户当前焦点');
  await page.key('Escape');assert.equal(page.document.activeElement?.id,'project-more-toggle');
  assert.equal(page.$('#project-more').open,false);
 }
 assert.equal(f.sent.length,0);assert.equal((await f.call(f.base+'/batch-components')).batches.length,0);
});

test('两图分析尚未返回和未知时总览持续可见，自动刷新不重派，单图清单到达后独立继续',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());
 await batchScope(page,f.batchId);await page.click('#batch-component-analyze');
 assert.equal(page.$('#batch-component-components-stage').hidden,false,'提交后进入各图清单与状态，不因清单尚未返回而中断');
 assert.equal(page.$('#batch-component-results').children.length,2);assert.doesNotMatch(page.$('#batch-component-status').textContent,/Cannot read/);
 assert.equal(f.sent.length,2);const requests=f.sent.map(e=>e.requestId);
 for(const e of f.sent)await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'受控分析结果待核对'},{authorization:`Bearer ${e.callback.token}`});
 await page.advanceTimers(1500);
 assert.equal(page.$('#batch-component-results').children.length,2);
 assert.equal(page.$('#batch-component-results').querySelectorAll('p').filter(n=>n.textContent.includes('结果未知，先核对原请求')).length,2);
 assert.doesNotMatch(page.$('#batch-component-status').textContent,/Cannot read/);
 await analyzed(f,f.sent[1]);await page.advanceTimers(1500);
 assert.match(page.$('#batch-component-results').children[1].querySelectorAll('p').map(n=>n.textContent).join(' '),/C01 底板/,'第二张清单返回后出现本图成员');assert.doesNotMatch(page.$('#batch-component-results').children[0].querySelectorAll('p').map(n=>n.textContent).join(' '),/C01 底板/,'第一张仍待核对');
 await page.click('#batch-component-back');await batchScope(page,f.batchId);
 assert.equal(page.$('#batch-component-results').children.length,2);assert.deepEqual(f.sent.map(e=>e.requestId),requests);
 assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});

test('同名目录图片在来源选择和分析卡片显示真实相对路径，文件名及独立归属保持',async t=>{
 const f=await fixture(t,{sameNames:true}),page=await editor(f);t.after(()=>page.dispose());
 await batchScope(page,f.batchId);
 const paths=()=>page.$('#batch-component-items').querySelectorAll('p').map(n=>n.textContent);
 assert.ok(paths().includes('来源：暖木/奖励面板.png'));assert.ok(paths().includes('来源：冰晶/奖励面板.png'));
 await page.click('#batch-component-analyze');for(const e of f.sent)await analyzed(f,e);await page.click('#batch-component-refresh');
 const cards=page.$('#batch-component-results').children;assert.equal(cards.length,2);
 assert.equal(cards[0].querySelector('h3').textContent,'奖励面板.png');assert.equal(cards[1].querySelector('h3').textContent,'奖励面板.png');
 assert.ok(cards[0].querySelectorAll('p').some(n=>n.textContent==='来源：暖木/奖励面板.png'));assert.ok(cards[1].querySelectorAll('p').some(n=>n.textContent==='来源：冰晶/奖励面板.png'));
});

test('从在途文件夹批次切到四图视觉批次时显示新来源与选用模式，保留两条原分析且不自动提交',async t=>{
 const f=await fixture(t,{sameNames:true}),files=['主界面','奖励','商城','设置'].map((name,i)=>({id:'main'+i,name:name+'.png',relativePath:'主批次/'+name+'.png',bytes:labeledPng(f.png,'main'+i)}));
 const entries=files.map(({bytes,...entry})=>({...entry,size:bytes.length}));
 const {batch}=await f.call(f.base+'/image-import-batches',{operationId:'main-batch',sourceKind:'folder',entries});
 for(const item of files)await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:item.id,base64:item.bytes.toString('base64')});
 const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-analyze');assert.equal(f.sent.length,2);
 await page.click('#batch-component-back');await batchScope(page,batch.id,'analysis','selected');
 assert.match(page.$('#batch-component-source-summary').textContent,/明确选用的视觉结果/);assert.equal(page.$('#batch-component-items').querySelectorAll('input').length,4);
 assert.deepEqual(page.$('#batch-component-items').querySelectorAll('p').map(n=>n.textContent).filter(text=>text.startsWith('来源：')),['来源：主批次/主界面.png','来源：主批次/奖励.png','来源：主批次/商城.png','来源：主批次/设置.png']);
 assert.equal(page.$('#batch-component-results').children.length,0);assert.doesNotMatch(page.$('#batch-component-status').textContent,/各图已独立分析|Cannot read/);assert.equal(f.sent.length,2);
});

test('分析完成后的待确认总览显示当前完成状态，待观察和待澄清组件使用中文说明',async t=>{
 const f=await fixture(t),page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-analyze');
 await analyzed(f,f.sent[0],{observations:[]});await analyzed(f,f.sent[1],{observations:[],ambiguities:[{componentIds:['C01'],question:'请明确底板是否包含外侧装饰'}]});await page.click('#batch-component-refresh');
 await batchScope(page,f.batchId,'production');await page.click('#batch-component-review');
 const rows=page.$('#batch-component-frozen').querySelectorAll('p').map(n=>n.textContent);
 assert.equal(rows.filter(text=>/清单版本 .*已完成/.test(text)).length,2,'两条原分析已完成，待确认总览按当前原请求显示');assert.ok(rows.every(text=>!text.includes('原请求已保存，等待聊天')));
 await page.click('#batch-component-step-components');
 const labels=page.$('#batch-component-results').querySelectorAll('p').map(n=>n.textContent).join(' ');
 assert.match(labels,/待实际观察组件边界/);assert.match(labels,/组件内容待澄清/);assert.doesNotMatch(labels,/awaiting_observation|awaiting_clarification/);
 const p=await f.call(f.base);assert.equal(p.referencePlanning.approvals.length,0);assert.equal(f.sent.length,2);
});

function pngWithNote(png){
 const data=Buffer.from('fixture\0known identical pixels'),body=Buffer.concat([Buffer.from('tEXt'),data]),chunk=Buffer.alloc(data.length+12);let crc=0xffffffff;
 for(const byte of body){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 chunk.writeUInt32BE(data.length);body.copy(chunk,4);chunk.writeUInt32BE((crc^0xffffffff)>>>0,chunk.length-4);return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]);
}
async function selectVisuals(f,selectedIds=['a','b'],{region=false}={}){
 const {call,base,batchId,png}=f;
 await call(base+'/batch-visual/settings',{batchId,settings:{visualRequirements:'暖木',creationControls:{style:region?'preserve':'change',layout:'preserve'},...(region?{detailTarget:{kind:'region',description:'仅左上像素区域，外围精确保留',region:{x:0,y:0,width:1,height:1}}}:{}),scope:'每图一份',maxCalls:1,stopCondition:'一份即停'}});
 const r=(await call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:'受控外部图片返回，逐图一份'});await call(base+'/batch-visual/advance',{batchId,reviewId:r.id});
 for(const e of f.sent.filter(e=>e.context.kind==='visual-draft')){
  const cb=(status,result)=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,response:'受控返回',source:{host:'controlled',interface:'test',responseId:e.requestId}},{authorization:`Bearer ${e.callback.token}`});
  const c=e.context;await cb('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
  const generated=region?pngWithNote(png):png,raw=Buffer.from(JSON.stringify({image:generated.toString('base64')}));await writeFile(c.storage.rawResultPath,raw);
  await cb('completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(generated)},canvasReview:controlledCanvasReview(c,sha(generated))});
 }
 const members=(await call(base+'/batch-visual')).batches[0].reviews[0].members;
 assert.ok(members.every(m=>m.candidates.length===1));
 for(const m of members){let candidate=m.candidates[0];if(region){const snapshot=await call(base+'/prepare-visual-composition',{candidateId:candidate.id}),p=await call(base+'/finish-visual-composition',{candidateId:candidate.id,inputDigest:candidate.inputDigest,snapshotDigest:snapshot.snapshotDigest,png:png.toString('base64')});candidate=p.visualDrafts.candidates.find(c=>c.id===candidate.id);}await call(base+'/review-visual',comparisonReview(candidate));}
 await call(base+'/batch-visual/select',{batchId,reviewId:r.id,selections:members.filter(m=>selectedIds.includes(m.itemId)).map(m=>({itemId:m.itemId,candidateId:m.candidates[0].id})),confirmed:true,confirmationEvidence:'受控明确选用'});
 return (await call(base+'/batch-visual')).batches[0].reviews[0].members;
}

test('导入批次从矩形组合后的采用图片继续分析，冻结实际采用摘要并保留原始候选',async t=>{
 const f=await fixture(t),members=await selectVisuals(f,['a'],{region:true}),selected=members.find(m=>m.itemId==='a'),candidate=selected.candidates[0];assert.notEqual(candidate.effective.sha256,candidate.sha256);
 const result=await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'selected',itemIds:['a']}),member=result.batch.analyses.at(-1).members[0];assert.equal(member.error,null);assert.equal(member.source.sha256,candidate.effective.sha256);assert.equal(member.source.referenceId,selected.selection.referenceId);
 const e=f.sent.filter(e=>e.context.kind==='reference-analysis').at(-1);assert.ok(e);assert.equal(e.context.references[0].sha256,candidate.effective.sha256);await analyzed(f,e);const s=await f.call(f.base+'/continuous-state/'+selected.source.pageId);assert.equal(s.analysis.isCurrentDraft,true);assert.equal(s.source.sha256,candidate.effective.sha256);
 const saved=(await f.call(f.base)).visualDrafts.candidates.find(c=>c.id===candidate.id);assert.equal(saved.sha256,candidate.sha256);assert.equal(saved.rawResultSha256,candidate.rawResultSha256);
});
test('批量选用结果分析隔离未选用项，切页后重复回执只保留原页的同一份清单',async t=>{
 const f=await fixture(t),visuals=await selectVisuals(f,['b']);
 const target=visuals.find(m=>m.itemId==='b'),other=visuals.find(m=>m.itemId==='a');
 const page=await editor(f);t.after(()=>page.dispose());
 await chooseImportedPages(f,page);
 await page.click('#batch-component-edit-shared');
 const source=page.$('#analysis-batch-source');source.value='selected';source.onchange();
 await page.click('#continuous-adopt');
 const requests=()=>f.sent.filter(e=>e.context.kind==='reference-analysis');
 assert.equal(requests().length,0);
 await page.click('#batch-component-analyze');
 assert.match(page.$('#batch-component-results').querySelectorAll('p').map(n=>n.textContent).join(' '),/尚无明确选用的视觉结果/);
 await page.click('#batch-component-step-analysis');await page.click('#batch-component-analyze');
 assert.equal(requests().length,1);
 const [request]=requests();
 assert.equal(request.context.pageId,target.source.pageId);
 assert.equal(request.context.visualBasis.referenceId,target.selection.referenceId);
 await page.click('#batch-component-back');
 const switchPage=async id=>{await page.$('#page-list').children.find(n=>n.dataset.pageId===id).onclick();await page.idle();};
 await switchPage(other.source.pageId);
 const current=()=>page.$('#page-list').children.find(n=>n.getAttribute('aria-current')==='true').dataset.pageId;
 await analyzed(f,request);await analyzed(f,request);await page.poll();
 assert.equal(current(),other.source.pageId);
 const batch=(await f.call(f.base+'/batch-components')).workspace;
 assert.equal(batch.analyses.length,1);
 const members=batch.analyses[0].members;assert.equal(members.length,2);
 assert.equal(members.find(m=>m.source.pageId===other.source.pageId).status,'blocked');
 const result=members.find(m=>m.source.pageId===target.source.pageId);
 assert.equal(result.requestId,request.requestId);assert.equal(result.status,'completed');
 assert.equal(result.state.draft.basis.visualBasis.referenceId,target.selection.referenceId);
 assert.equal((await f.call(f.base)).referencePlanning.versions.length,1);
 await switchPage(target.source.pageId);
 page.$('#project-more').open=true;await page.click('#reference-button');
 await page.click('#batch-component-review-'+target.source.pageId);
 assert.equal(page.$('#component-source-map').querySelector('img').src,f.base+'/references/'+target.selection.referenceId);
 assert.equal(page.$('#component-name-C01').value,'底板');
 assert.equal(requests().length,1);
});
test('批量逐图清单复用标注文字修订与保存，原图分析在已选视觉稿后仍使用实际分析来源',async t=>{
 const f=await fixture(t);await selectVisuals(f);const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-analyze');for(const e of f.sent.filter(e=>e.context.kind==='reference-analysis'))await analyzed(f,e);await page.click('#batch-component-refresh');
 const original=(await f.call(f.base)).imageImport.batches[0].items[0];await page.click('#batch-component-review-a');assert.match(page.$('#analysis-source-summary').textContent,/本图分析设置 · a/);assert.equal(page.$('#component-source-map').querySelector('img').src,f.base+'/references/'+original.referenceId);
 page.$('#component-name-C01').value='本图底板修订';await page.$('#component-name-C01').oninput();page.$('#plan-ordinaryTexts-0-content').value='立即领取';await page.$('#plan-ordinaryTexts-0-content').oninput();assert.match(page.$('#source-region-C01').textContent,/本图底板修订/);await page.click('#continuous-save');
 await page.click('#reference-back');await page.click('#batch-component-review-a');assert.equal(page.$('#component-name-C01').value,'本图底板修订');assert.equal(page.$('#plan-ordinaryTexts-0-content').value,'立即领取');assert.equal(f.sent.filter(e=>e.context.kind==='reference-analysis').length,2);
 await page.click('#reference-back');await page.click('#batch-component-review-b');assert.equal(page.$('#component-name-C01').value,'底板');assert.equal(page.$('#plan-ordinaryTexts-0-content').value,'领取');
});
test('明确批量原图分析沿导入来源，之后更换当前原图仍立即生效',async t=>{
 const f=await fixture(t),item=(await f.call(f.base)).imageImport.batches[0].items[0];await f.call(f.base+'/references',{pageId:item.pageId,name:'先前上传.png',role:'structure',png:f.png.toString('base64')});const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-analyze');for(const e of f.sent)await analyzed(f,e);await page.click('#batch-component-refresh');await page.click('#batch-component-review-a');assert.match(page.$('#analysis-source-summary').textContent,/本图分析设置 · a/);
 page.$('#page-source-file').files=[{name:'当前上传.png',size:f.png.length,png:f.png.toString('base64')}];await page.$('#page-source-file').onchange();await page.idle();await page.poll();assert.equal(page.$('#analysis-batch-preview').src,f.base+'/references/'+item.referenceId);assert.notEqual(page.$('#page-source-preview').src,page.$('#analysis-batch-preview').src);assert.equal(f.sent.length,2);
});
test('原图与已选用结果分析分别绑定实际来源，切换分析不改视觉选用或已有画布',async t=>{
 const f=await fixture(t),visuals=await selectVisuals(f),{base,batchId,call}=f;
 const target=visuals[0].source.pageId;
 await call(base+'/text',{pageId:target,name:'已有文字',content:'保留',x:17,y:29});
 const before=(await call(base)).pages.find(p=>p.id===target);
 await call(base+'/batch-components/analyze',{batchId,mode:'original',itemIds:['a']});
 let e=f.sent.filter(e=>e.context.kind==='reference-analysis').at(-1);assert.ok(e);assert.equal(e.context.visualBasis.referenceId,visuals[0].source.referenceId);await analyzed(f,e);
 let s=await call(base+'/continuous-state/'+target);assert.equal(s.draft.basis.visualBasis.referenceId,visuals[0].source.referenceId);assert.equal(s.analysis.isCurrentDraft,true);
 let p=await call(base);assert.equal(p.visualDrafts.pageSelections[target].candidateId,visuals[0].selection.candidateId);assert.deepEqual(p.pages.find(p=>p.id===target),before);
 await call(base+'/batch-components/analyze',{batchId,mode:'selected',itemIds:['a']});
 e=f.sent.filter(e=>e.context.kind==='reference-analysis').at(-1);assert.equal(e.context.visualBasis.referenceId,visuals[0].selection.referenceId);await analyzed(f,e);
 s=await call(base+'/continuous-state/'+target);assert.equal(s.draft.basis.visualBasis.referenceId,visuals[0].selection.referenceId);
 await call(base+'/batch-components/analyze',{batchId,mode:'original',itemIds:['a']});
 s=await call(base+'/continuous-state/'+target);assert.equal(s.draft.basis.visualBasis.referenceId,visuals[0].source.referenceId);
 assert.equal(f.sent.filter(e=>e.context.kind==='reference-analysis').length,2,'往返分析复用原请求与清单');
 assert.deepEqual((await call(base)).pages.find(p=>p.id===target),before);
 const batch=(await call(base+'/batch-components')).batches[0];assert.equal(batch.analyses.find(a=>a.id===batch.selectedAnalysisId).mode,'original');
 await saveReviewedSettings(f,{batchId,settings:{maxCallsPerComponent:1,stopCondition:'一件一次，合格即停'}});
 const r=(await call(base+'/batch-components/review',{batchId,itemIds:['a']})).review;
 await call(base+'/batch-components/approve',{batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true});await call(base+'/batch-components/advance',{batchId,reviewId:r.id});
 const production=f.sent.find(e=>e.context.kind==='component-generation');assert.equal(production.context.source.id,visuals[0].source.referenceId);assert.equal(production.context.interfaceVersionId,visuals[0].source.referenceId);
 const task=(await call(base)).componentGeneration.tasks.find(t=>t.requestId===production.requestId);assert.deepEqual(task.productionExperience.target.styleKeys,[task.source.sha256]);
});

test('总览冻结逐件额度并一次确认独立制作，单页修订仅暂停该页，重开重传保留原批准与请求',async t=>{
 const f=await fixture(t),{call,base,batchId}=f;
 await call(base+'/batch-components/analyze',{batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 await saveReviewedSettings(f,{batchId,settings:{maxCallsPerComponent:1,stopCondition:'每件合格即停；失败未知核对原请求'},overrides:{b:{memberBudgets:[{componentId:'C01',maxCalls:2}]}}});
 const r=(await call(base+'/batch-components/review',{batchId})).review;
 assert.equal(r.totalMaxCalls,3);assert.deepEqual(r.members.map(m=>m.input.maxCalls),[1,2]);
 assert.equal((await call(base)).referencePlanning.approvals.length,0);
 const bState=r.members[1].source.pageId,s=await call(base+'/continuous-state/'+bState);
 await call(base+'/plan',{...s.draft,baseDigest:s.draft.digest,observations:[],rows:[{...s.draft.rows[0],name:'修订底板'}]});
 const approved=(await call(base+'/batch-components/approve',{batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true})).review;
 assert.ok(approved.members[0].assemblyBatchId);assert.match(approved.members[1].error,/变化|修订范围/);
 await call(base+'/batch-components/advance',{batchId,reviewId:r.id});
 const made=f.sent.filter(e=>e.context.kind==='component-generation');assert.equal(made.length,1);assert.equal(made[0].context.maxCalls,1);
 await f.restart();
 await call(base+'/batch-components/approve',{batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true});
 await call(base+'/batch-components/advance',{batchId,reviewId:r.id});
 assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,1);
 const p=await call(base);assert.equal(p.referencePlanning.approvals.length,1);assert.ok(p.batchComponentProduction.batches[0].reviews[0].authorizationEvidence);
});

test('编辑器逐图审阅及逐件预算总览后一次确认，后台进度和清单修订均能返回批次',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{stopCondition:'合格即停'}});
 const page=await editor(f);t.after(()=>page.dispose());const {$}=page;
 await batchScope(page,f.batchId);
 await batchScope(page,f.batchId,'production');await page.click('#batch-component-production-b');$('#continuous-member-budget-C01').value='2';await $('#continuous-member-budget-C01').oninput();await page.click('#continuous-create');
 await page.click('#batch-component-review');assert.match($('#batch-component-summary').textContent,/新增调用上限：4/);
 assert.equal(f.sent.length,2);
 await page.click('#batch-component-approve');await page.click('#batch-component-advance');
 assert.equal((await f.call(f.base)).referencePlanning.approvals.length,2);
 await batchScope(page,f.batchId);await page.click('#batch-component-review-a');assert.equal($('#reference-planning').hidden,false);assert.equal($('#reference-back').textContent,'返回批量总览');
 await page.click('#reference-back');assert.equal($('#batch-component-production').hidden,false);assert.match($('#batch-component-summary').textContent,/已确认/);
 await page.click('#batch-component-back');await batchScope(page,f.batchId,'production');assert.match($('#batch-component-summary').textContent,/已确认/);
});

test('批量组件制作未绑定时保留所选图项的已确认总览与预算',async t=>{
 const f=await fixture(t);
 await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});
 for(const envelope of [...f.sent])await analyzed(f,envelope);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{stopCondition:'合格即停'}});
 await f.restart({routing:true});
 const page=await editor(f),{$}=page;t.after(()=>page.dispose());
 await batchScope(page,f.batchId,'production');
 assert.equal($('#batch-component-item-a').checked,true);
 assert.equal($('#batch-component-item-b').checked,true);
 await page.click('#batch-component-review');await page.click('#batch-component-approve');
 assert.equal($('#batch-component-advance').disabled,false);
 const before=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);
 const count=f.sent.length;
 await page.click('#batch-component-advance');
 await assertBindingRoundTrip(page,'#batch-component-production',['#batch-component-step-production','#batch-component-advance'],{focus:'#batch-component-advance'});
 assert.equal(f.sent.length,count);
 await bindWorkflowChat(f.service,f.p.id,'editing');
 await assertBoundWorkflowFailure(page,'#batch-component-production','#batch-component-advance');
 assert.equal($('#batch-component-step-production').getAttribute('aria-current'),'true');
 const after=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);
 assert.equal(after.digest,before.digest);assert.equal(after.totalMaxCalls,before.totalMaxCalls);
 assert.deepEqual(after.members.map(member=>member.source.itemId),['a','b']);
 assert.equal(f.sent.length,count);
});

async function ready(f,itemIds=['a','b']){
 await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds});
 for(const e of f.sent.filter(e=>e.context.kind==='reference-analysis'))await analyzed(f,e);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{maxCallsPerComponent:1,stopCondition:'每件一次，合格即停；未知核对原请求'}});
 const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId})).review;
 await f.call(f.base+'/batch-components/approve',{batchId:f.batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true});
 await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});return r;
}
test('批量制作逐图使用完整单项成员预算界面，保存设置不批准，分析与制作按唯一导航分开',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{stopCondition:'合格即停'}});
 const page=await editor(f);t.after(()=>page.dispose());
 page.$('#project-more').open=true;await batchScope(page,f.batchId,'production');
 assert.equal(page.$('#generation-button').getAttribute('aria-current'),'true');assert.equal(page.$('#reference-button').getAttribute('aria-current'),'false');
 assert.equal(page.$('#batch-component-analysis-stage').hidden,true,'制作不复制分析提交');
 await page.click('#batch-component-production-b');assert.equal(page.$('#component-generation').hidden,false);
 assert.ok(page.$('#production-member-C01'));assert.ok(page.$('#continuous-member-budget-C01'));assert.match(page.$('#continuous-create').textContent,/保存本图制作设置/);
 page.$('#continuous-member-budget-C01').value='2';await page.$('#continuous-member-budget-C01').oninput();
 assert.equal(page.$('#codex-panel').parentElement.id,'component-generation');
 await page.click('#experience-button');await page.click('#experience-back');
 assert.equal(page.$('#component-generation').hidden,false);assert.equal(page.$('#continuous-member-budget-C01').value,'2');
 assert.equal(page.$('#generation-back').textContent,'返回批量总览');assert.match(page.$('#continuous-create').textContent,/保存本图制作设置/);
 await page.click('#continuous-create');assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);assert.equal(f.sent.length,2);
 assert.equal(page.$('#batch-component-production').hidden,false);await page.click('#batch-component-review');assert.match(page.$('#batch-component-summary').textContent,/新增调用上限：4/);
 await page.click('#batch-component-approve');await page.click('#batch-component-advance');assert.equal((await f.call(f.base)).referencePlanning.approvals.length,2);
 await page.click('#batch-component-back');assert.equal(page.document.activeElement?.id,'project-more-toggle');
 assert.equal(page.$('#project-more').open,false);
});
test('逐图制作未保存草稿在返回批次后继续，保存迟到不切回已离开的图项',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);const page=await editor(f);t.after(()=>page.dispose());
 await batchScope(page,f.batchId,'production');await page.click('#batch-component-production-b');page.$('#continuous-member-budget-C01').value='2';await page.$('#continuous-member-budget-C01').oninput();await page.click('#generation-back');await page.click('#batch-component-production-b');assert.equal(page.$('#continuous-member-budget-C01').value,'2');
 const gate=page.delayNextResponse({path:f.base+'/batch-components/settings'}),saving=page.click('#continuous-create');await gate.arrived;await page.key('Escape');await page.click('#reference-button');gate.release();await saving;
 assert.equal(page.$('#reference-planning').hidden,false);assert.equal(page.$('#batch-component-production').hidden,true);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});
test('逐图制作读取迟到不把上一图的批次设置写进当前图草稿',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);await saveReviewedSettings(f,{batchId:f.batchId,settings:{maxCallsPerComponent:1,stopCondition:'合格即停'},overrides:{b:{memberBudgets:[{componentId:'C01',maxCalls:2}]}}});const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId,'production');
 const b=(await f.call(f.base)).imageImport.batches[0].items[1],gate=page.delayNextResponse({path:f.base+'/continuous-state/'+b.pageId,method:'GET'}),opening=page.click('#batch-component-production-b');await gate.arrived;await page.click('#generation-back');await page.click('#batch-component-production-a');page.$('#continuous-member-budget-C01').value='3';await page.$('#continuous-member-budget-C01').oninput();gate.release();await opening;assert.equal(page.$('#continuous-member-budget-C01').value,'3');assert.equal(f.sent.length,2);
});
test('批量制作排序保持冻结成员，冷重开恢复已审阅范围预算且不批准或派发',async t=>{
 const f=await fixture(t,{naturalNames:true});await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);const storage=new Map(),page=await editor(f,{storage});t.after(()=>page.dispose());
 await batchScope(page,f.batchId,'production');page.$('#batch-component-item-a').checked=false;page.$('#batch-component-sort').value='name';await page.$('#batch-component-sort').onchange();assert.deepEqual(page.$('#batch-component-items').querySelectorAll('input').map(n=>n.dataset.itemId),['b','a']);assert.equal(page.$('#batch-component-item-a').checked,false);
 await page.click('#batch-component-review');const r=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);assert.deepEqual(r.members.map(m=>m.source.itemId),['b']);assert.equal(r.totalMaxCalls,2);page.dispose();
 const cold=await editor(f,{storage});t.after(()=>cold.dispose());await batchScope(cold,f.batchId,'production');assert.equal(cold.$('#batch-component-production').hidden,false);assert.equal(cold.$('#batch-component-item-a').checked,false);assert.equal(cold.$('#batch-component-item-b').checked,true);assert.equal(cold.$('#batch-component-sort').value,'name');assert.equal((await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1).digest,r.digest);assert.equal(f.sent.length,2);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,0);
});
async function finished(f,e){
 const a=e.context.assemblyScope,s=a.source;
 return f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控合格交付与实际布局',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{taskId:e.context.id,assemblyObservation:{observationMethod:'actual-image-review',sourceReferenceId:s.id,sourceSha256:s.sha256,evidence:'受控源图与独立交付主体分别观察',image:{referenceBBox:[0,0,Math.min(80,s.width),Math.min(48,s.height)],placement:{x:10,y:20,width:100,height:60},z:0,evidence:'受控交付主体显示框'},texts:a.texts.map(text=>({textRef:text.textRef,placement:{x:20,y:35,width:50,height:20},style:{fontFamily:'sans-serif',fontSize:16,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,evidence:'受控独立普通文字框',createNew:true}))}}},{authorization:`Bearer ${e.callback.token}`});
}
test('已终态原批次零新增接续经准备提交后显示原结果，重开与重复开始保持唯一提交意图',async t=>{
 const f=await fixture(t),review=await ready(f,['a']),original=f.sent.find(e=>e.context.kind==='component-generation');await finished(f,original);
 const p=await f.call(f.base),pageId=original.context.pageId,draft=p.referencePlanning.versions.find(d=>d.digest===original.context.listDigest),batchId=original.context.assemblyScope.batchId;
 await f.call(f.base+'/advance-assembly',{batchId});
 const path=f.base+'/pending-drafts',input={pageId,listDigest:draft.digest,componentIds:['C01'],maxCalls:0},submittedBefore=f.sent.filter(e=>e.context.kind==='component-generation').length;
 await f.call(path,{id:'terminal-zero-continue',role:'editing',operation:{path:f.base+'/continuous-create',input}});const checked=await f.call(path+'/terminal-zero-continue/review',{confirmed:true});
 const first=await f.call(path+'/terminal-zero-continue/prepare-start',{confirmed:true,revision:checked.draft.revision});assert.equal(first.draft.stage,'submitted');
 const savedPath=join(f.root,f.p.id,'.pending-drafts','terminal-zero-continue.json'),saved=JSON.parse(await readFile(savedPath,'utf8'));delete saved.submissionReceipt;await writeFile(savedPath,JSON.stringify(saved));await rm(join(f.root,f.p.id,'.pending-drafts','terminal-zero-continue.requests'),{recursive:true,force:true});
 const inspected=await f.call(path+'/terminal-zero-continue');assert.equal(inspected.request.status,'submitted',JSON.stringify(inspected.request));assert.ok(inspected.request.requests.some(r=>r.requestId===original.requestId&&r.status==='completed'));
 const intent=inspected.draft.intent;assert.equal((await f.call(path+'/terminal-zero-continue/submit',{confirmed:true})).reused,true);await f.restart();const reopened=await f.call(path+'/terminal-zero-continue');assert.equal(reopened.request.status,'submitted');assert.deepEqual(reopened.draft.intent,intent);
 assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,submittedBefore);assert.equal((await f.call(f.base)).sceneAssembly.batches.filter(b=>b.id===batchId).length,1);
});
test('原批次失败与合格成员零新增接续保留各自终态，只有未知意图时不补造结果或重投',async t=>{
 const f=await fixture(t,{differentSources:true}),review=await ready(f),made=f.sent.filter(e=>e.context.kind==='component-generation'),a=made[0],b=made[1];
 await f.call(`/api/component-codex/callback/${a.requestId}`,{requestId:a.requestId,targetThreadId:a.targetThreadId,status:'failed',error:'受控原件明确失败，保留缺件'},{authorization:`Bearer ${a.callback.token}`});await finished(f,b);
 const path=f.base+'/pending-drafts',operation={path:f.base+'/batch-components/advance',input:{batchId:f.batchId,reviewId:review.id}},count=f.sent.filter(e=>e.context.kind==='component-generation').length;
 await f.call(path,{id:'mixed-zero',role:'editing',operation});const checked=await f.call(path+'/mixed-zero/review',{confirmed:true});await f.call(path+'/mixed-zero/prepare-start',{confirmed:true,revision:checked.draft.revision});
 const result=await f.call(path+'/mixed-zero');assert.equal(result.request.status,'submitted');assert.equal(result.request.requests.find(r=>r.requestId===a.requestId).status,'failed');assert.equal(result.request.requests.find(r=>r.requestId===b.requestId).status,'completed');assert.equal(result.draft.requestRefs.length,2);
 await f.call(path,{id:'unknown-old-batch',role:'editing',operation});await writeFile(join(f.root,f.p.id,'.pending-drafts','unknown-old-batch.intent'),JSON.stringify({requestId:'original-unknown-zero-intent',registeredAt:'2026-11-07T00:00:00.000Z'}));
 const unknown=await f.call(path+'/unknown-old-batch');assert.equal(unknown.draft.stage,'unknown');assert.equal(unknown.request.status,'unknown');assert.deepEqual(unknown.draft.requestRefs,[]);assert.equal((await f.call(path+'/unknown-old-batch/submit',{confirmed:true})).reused,true);assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,count);
});
test('全复用本地零新增提交在HTTP与浏览器显示原素材结果，没有聊天请求也可保存重开',async t=>{
 const f=await fixture(t);await ready(f,['a']);await finished(f,f.sent.find(e=>e.context.kind==='component-generation'));
 await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['b']});await analyzed(f,f.sent.filter(e=>e.context.kind==='reference-analysis').at(-1));
 const p=await f.call(f.base),target=p.imageImport.batches[0].items[1],s=await f.call(f.base+'/continuous-state/'+target.pageId),candidate=s.cards[0].reuseCandidates[0];
 await f.call(f.base+'/continuous-reuse',{pageId:target.pageId,listDigest:s.draft.digest,pageDigest:s.pageDigest,componentId:'C01',sourceComponentId:candidate.sourceComponentId,versionId:candidate.versionId,sha256:candidate.sha256,assessment:'形状完整底板；功能一致；固定内容无；颜色暖木；材质木纹；状态普通'});
 const path=f.base+'/pending-drafts',input={pageId:target.pageId,listDigest:s.draft.digest,componentIds:['C01'],maxCalls:0,productionReview:fixtureProductionReview(s.draft)},count=f.sent.filter(e=>e.context.kind==='component-generation').length;
 await f.call(path,{id:'all-local-reuse',role:'editing',operation:{path:f.base+'/continuous-create',input}});const checked=await f.call(path+'/all-local-reuse/review',{confirmed:true});await f.call(path+'/all-local-reuse/prepare-start',{confirmed:true,revision:checked.draft.revision});
 const result=await f.call(path+'/all-local-reuse');assert.equal(result.request.status,'submitted');assert.deepEqual(result.draft.requestRefs,[]);assert.equal(result.draft.submissionReceipt.kind,'local-component-reuse');assert.match(result.request.message,/合格素材已复用/);
 const originalSummaries=(await f.call(f.base+'/task-recovery')).summaries.filter(s=>s.drafts.some(d=>d.id==='all-local-reuse'));assert.equal(originalSummaries.length,1);assert.equal(originalSummaries[0].batchId,result.draft.submissionReceipt.batchIds[0],'本地复用原草稿归回原批次摘要');assert.ok(originalSummaries[0].assembly);
 const recordPath=join(f.root,f.p.id,'.pending-drafts','all-local-reuse.json'),record=await readFile(recordPath,'utf8');for(const patch of [{stage:'unknown'},{submissionReceipt:{...result.draft.submissionReceipt,operationSha256:'0'.repeat(64)}}]){await writeFile(recordPath,JSON.stringify({...JSON.parse(record),...patch}));const unlinked=(await f.call(f.base+'/task-recovery')).summaries.find(s=>s.drafts.some(d=>d.id==='all-local-reuse'));assert.equal(unlinked.batchId,'all-local-reuse','未知意图或不匹配回执不归入原批次');}await writeFile(recordPath,record);
 const page=await editor(f);t.after(()=>page.dispose());await page.click('#conversation-button');await page.click('#pending-draft-check-all-local-reuse');assert.match(page.$('#pending-drafts-status').textContent,/合格素材已复用/);assert.doesNotMatch(page.$('#pending-drafts-items').querySelectorAll('p').map(p=>p.textContent).join(' '),/原业务请求待核对/);
 await f.restart();assert.equal((await f.call(path+'/all-local-reuse')).request.status,'submitted');assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,count);
});
test('JPG原字节与工作副本分别绑定；独立图项在未知后继续，冷重开及迟到合格交付保留旧版本归属',async t=>{
 const f=await fixture(t,{differentSources:true}),r=await ready(f),made=f.sent.filter(e=>e.context.kind==='component-generation');assert.equal(made.length,2,JSON.stringify(r.members.map(m=>({status:m.status,error:m.error,input:m.input}))));
 let p=await f.call(f.base),jpg=p.imageImport.batches[0].items[1];assert.notEqual(jpg.source.sha256,jpg.working.sha256);assert.equal(r.members[1].source.sha256,jpg.working.sha256);assert.equal(r.members[1].source.rawSha256,jpg.source.sha256);
 const a=made.find(e=>e.context.pageId===r.members[0].source.pageId),b=made.find(e=>e.context.pageId===r.members[1].source.pageId);
 await f.call(`/api/component-codex/callback/${a.requestId}`,{requestId:a.requestId,targetThreadId:a.targetThreadId,status:'unknown',error:'受控结果未知，核对原请求'},{authorization:`Bearer ${a.callback.token}`});
 await f.restart();await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,2);
 let current=(await f.call(f.base+'/batch-components')).batches[0].reviews[0];assert.equal(current.members[0].assembly.members[0].requestStatus,'unknown');assert.notEqual(current.members[1].assembly.members[0].requestStatus,'unknown');
 const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId);assert.match(page.$('#batch-component-frozen').querySelectorAll('p').map(n=>n.textContent).join(' '),/结果未知，先核对原请求/);
 const old=await f.call(f.base+'/continuous-state/'+a.context.pageId);
 await f.call(f.base+'/plan',{...old.draft,baseDigest:old.draft.digest,observations:[],rows:[{...old.draft.rows[0],name:'当前新底板'}]});
 await finished(f,a);await finished(f,b);
 p=await f.call(f.base);assert.equal(p.pages.find(v=>v.id===a.context.pageId).instances.length,0,'迟到旧清单素材保存，当前画布保留');assert.equal(p.pages.find(v=>v.id===b.context.pageId).instances.length,2,'独立图项沿原请求交付并装配');assert.equal(p.versions.length,2);
 await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,2);
});

test('单图明确失败保留原请求与额度，其他独立图完成制作及装配，失败项重复推进不再派发',async t=>{
 const f=await fixture(t,{differentSources:true}),r=await ready(f),made=f.sent.filter(e=>e.context.kind==='component-generation'),a=made[0],b=made[1];assert.equal(made.length,2);
 await f.call(`/api/component-codex/callback/${a.requestId}`,{requestId:a.requestId,targetThreadId:a.targetThreadId,status:'failed',error:'受控明确失败'},{authorization:`Bearer ${a.callback.token}`});await finished(f,b);
 await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});
 const p=await f.call(f.base);assert.equal(p.pages.find(v=>v.id===a.context.pageId).instances.length,0);assert.equal(p.pages.find(v=>v.id===b.context.pageId).instances.length,2);assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,2);assert.equal(p.referencePlanning.approvals.length,2);
});

test('总览保留已完成与具体合格版本复用，零新增调用沿原装配交付独立PNG和文字布局并可返回',async t=>{
 const f=await fixture(t),r=await ready(f,['a']);await finished(f,f.sent.find(e=>e.context.kind==='component-generation'));
 await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of f.sent.filter(e=>e.context.kind==='reference-analysis'))await analyzed(f,e);
 let p=await f.call(f.base),item=p.imageImport.batches[0].items[1],s=await f.call(f.base+'/continuous-state/'+item.pageId),candidate=s.cards[0].reuseCandidates[0];assert.ok(candidate);
 await f.call(f.base+'/continuous-reuse',{pageId:item.pageId,listDigest:s.draft.digest,pageDigest:s.pageDigest,componentId:'C01',sourceComponentId:candidate.sourceComponentId,versionId:candidate.versionId,sha256:candidate.sha256,assessment:'造型完整底板；功能按钮底板；固定内容无；颜色暖木；材质木纹；状态普通'});
 await saveReviewedSettings(f,{batchId:f.batchId,settings:(await f.call(f.base+'/batch-components')).batches[0].settings});
 const review=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId})).review;assert.equal(review.totalMaxCalls,0);assert.deepEqual(review.members.map(m=>m.productionMembers[0].kind),['completed','reuse']);
 const approved=(await f.call(f.base+'/batch-components/approve',{batchId:f.batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true})).review;assert.ok(approved.members.every(m=>m.assemblyBatchId),JSON.stringify(approved.members.map(m=>m.error)));
 await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:review.id});
 const batch=(await f.call(f.base)).sceneAssembly.batches.find(b=>b.id===approved.members[1].assemblyBatchId);
 await f.call(f.base+'/assembly-plan',{batchId:batch.id,sourceReferenceId:batch.source.id,sourceSha256:batch.source.sha256,evidence:'受控源图及原版交付观察',autoApply:true,images:[{componentId:'C01',versionId:candidate.versionId,referenceBBox:[0,0,80,48],placement:{x:10,y:20,width:100,height:60},z:0,restoreMissing:true,evidence:'受控原版主体显示范围'}],texts:[{textRef:batch.texts[0].textRef,placement:{x:20,y:35,width:50,height:20},style:{fontFamily:'sans-serif',fontSize:16,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,evidence:'受控独立文字',createNew:true}]});
 assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,1);p=await f.call(f.base);assert.equal(p.referencePlanning.approvals.length,1);assert.deepEqual(p.pages.find(v=>v.id===item.pageId).instances.map(n=>n.type),['image','text']);
 const page=await editor(f,{previewPng:f.png.toString('base64')});t.after(()=>page.dispose());await batchScope(page,f.batchId);await page.click('#batch-component-back');const pageButton=page.$('#page-list').children.find(n=>n.dataset.pageId===item.pageId);await pageButton.onclick();await page.idle();await page.click('#export-button');assert.equal(page.$('#page-export').hidden,false);await page.click('#export-generate');
 const links=page.$('#export-files').querySelectorAll('a'),layoutLink=links.find(link=>link.href.endsWith('/layout.json'));
 assert.ok(layoutLink,page.$('#export-status').textContent);
 const {layers}=await f.call(layoutLink.href);
 assert.deepEqual(layers.map(layer=>layer.type),['image','text']);
 const [image,text]=layers;
 assert.equal(image.versionId,candidate.versionId);
 assert.deepEqual([image.x,image.y,image.width,image.height],[10,20,100,60]);
 assert.equal(text.content,'领取');
 const pngLink=links.find(link=>link.href===new URL(image.asset,f.origin+layoutLink.href).pathname);
 assert.ok(pngLink);
 assert.deepEqual(pngSize(await f.call(pngLink.href)),{width:100,height:60});
 await page.click('#export-back');assert.equal(page.$('#workflow-panel').hidden,true);
 const archive=await f.call(f.base+'/backup',{}),restored=await f.call('/api/project-import',{archive}),id=(restored.project??restored).id;
 const copied=(await f.call(`/api/projects/${id}/batch-components`)).batches[0];assert.equal(copied.reviews.at(-1).totalMaxCalls,0);assert.equal(copied.reviews.at(-1).members[1].source.referenceId,item.referenceId);
});

test('完整原批次确认接续已保存清单，冻结系列与跨图复用且确认前没有生成执行者',async t=>{
 const f=await fixture(t,{differentSources:true});await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 const p=await f.call(f.base),members=[];
 for(const [i,e]of f.sent.entries()){
  const s=await f.call(f.base+'/continuous-state/'+e.context.pageId),listingPath=join(f.root,`authority-${i}.md`),bytes='| ID | 名称 | 描述 | 输出 | 英文 |\n'+s.draft.rows.map(r=>`| ${r.id} | ${r.name} | ${r.description} | ${r.outputType} | ${r.englishName} |`).join('\n')+'\n';await writeFile(listingPath,bytes);
  members.push({key:i?'teal2':'teal',pageId:e.context.pageId,referenceId:s.source.id,sourceSha256:s.source.sha256,listDigest:s.draft.digest,listingPath,revision:1,series:'teal',order:i,reuses:i?[{sourceKey:'teal',componentId:'C01',usage:'复用前图底板，不再生成相同素材'}]:[]});
 }
 const canonical=v=>JSON.stringify(v&&typeof v==='object'?Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(canonical(v[k]))])):v),entries=await Promise.all(members.map(async m=>({component_list_path:m.listingPath,component_list_sha256:sha(await readFile(m.listingPath)),revision:m.revision}))),unsigned={version:2,actor:'user',batch_size:2,entries,batch_scope_sha256:sha(canonical(entries)),confirmation_id:'batch-series-controlled',output_policy:'transparent-first-v3',evidence_ref:'受控用户完整批准'};
 const receipt={...unsigned,receipt_sha256:sha(canonical(unsigned))},path=join(f.root,'full-receipt.json');await writeFile(path,JSON.stringify(receipt));const input={confirmation:{path,sha256:sha(JSON.stringify(receipt))},members};
 await f.call(f.base+'/text',{pageId:members[0].pageId,content:'可撤销独立文字'});
 const created=await f.call(f.base+'/image-coordination/batch',input);assert.equal(created.batch.members.length,2);assert.equal(created.batch.confirmation.path,path);assert.equal(created.batch.total,2);assert.equal(created.batch.members[1].state,'waiting_dependency');assert.equal(created.dispatchGranted,false);
 await f.call(f.base+'/undo',{});assert.equal((await f.call(f.base+'/image-coordination/batches')).batches[0]?.id,created.batch.id,'画布撤销保留已确认系列及执行权记录');
 const repeated=await f.call(f.base+'/image-coordination/batch',input);assert.equal(repeated.batch.id,created.batch.id);assert.equal((await f.call(f.base+'/image-coordination/batches')).batches.length,1);
 const after=await f.call(f.base);assert.equal(after.componentGeneration?.tasks.length??0,0);assert.equal(after.referencePlanning.approvals.length,0);assert.equal(f.sent.length,2);
 await assert.rejects(f.call(f.base+'/image-coordination/batch',{...input,members:members.slice(0,1)}),/完整.*全部|完整.*范围/);
 assert.deepEqual(after.referencePlanning,p.referencePlanning);
});

test('总览一次确认系列顺序，同系列后图领取受阻而原批准和独立排队保持',async t=>{
 const f=await fixture(t,{differentSources:true,componentExecution:true});await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:2,stopCondition:'每件1次；合格即停',imageSchedule:[{itemId:'a',series:'teal',order:0},{itemId:'b',series:'teal',order:1}]}});
 const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId})).review;assert.deepEqual(r.members.map(m=>[m.scheduling.series,m.scheduling.order]),[['teal',0],['teal',1]]);
 await f.call(f.base+'/batch-components/approve',{batchId:f.batchId,reviewId:r.id,reviewDigest:r.digest,confirmed:true});await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});
 const made=f.sent.filter(e=>e.context.kind==='component-generation');assert.equal(made.length,1,'同系列后图尚未创建图片制作请求');
 const state=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);assert.equal(state.members[1].scheduling.state,'waiting_dependency');assert.equal(state.workflowEnded,false);assert.equal(state.allQualified,false);
 const e=made[0],claim=await f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',result:{operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'controlled-first-image',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'controlled-first-image'},evidence:'受控真实委派外部边界'}}},{authorization:'Bearer '+e.callback.token});assert.equal(claim.application.executionGranted,true);
 await f.restart();await f.call(f.base+'/batch-components/advance',{batchId:f.batchId,reviewId:r.id});assert.equal(f.sent.filter(e=>e.context.kind==='component-generation').length,1);assert.equal((await f.call(f.base)).referencePlanning.approvals.length,2);
});



test('编辑器在总览前审阅逐图系列和顺序，确认后冻结并保持返回入口',async t=>{
 const f=await fixture(t,{differentSources:true});await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:2,stopCondition:'各件1次；合格即停'}});
 const page=await editor(f);t.after(()=>page.dispose());await batchScope(page,f.batchId,'production');
 const a=page.$('#batch-component-series-a'),b=page.$('#batch-component-series-b');assert.ok(a);assert.ok(b);a.value=b.value='teal';a.oninput();b.oninput();page.$('#batch-component-series-order-b').value='1';page.$('#batch-component-series-order-b').oninput();
 await page.click('#batch-component-review');const r=(await f.call(f.base+'/batch-components')).batches[0].reviews.at(-1);assert.deepEqual(r.members.map(m=>[m.scheduling.series,m.scheduling.order]),[['teal',0],['teal',1]]);
 assert.match(page.$('#batch-component-frozen').querySelectorAll('p').map(n=>n.textContent).join(' '),/系列.*teal/);await page.click('#batch-component-approve');assert.equal(page.$('#batch-component-series-a').disabled,true);await page.click('#batch-component-back');assert.equal(page.$('#workflow-panel').hidden,true);
});


test('逐件原阶段上限随批次分配冻结，更新总额不丢失独立阶段预算',async t=>{
 const f=await fixture(t);await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a']});await analyzed(f,f.sent[0]);
 const phaseCallLimits={direct:1,solid:1,alpha:2};await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:4,allocations:[{itemId:'a',componentId:'C01',maxCalls:4,phaseCallLimits}],stopCondition:'按原阶段上限，合格即停'}});
 const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId,itemIds:['a']})).review;assert.deepEqual(r.members[0].input.memberBudgets,[{componentId:'C01',maxCalls:4,phaseCallLimits}]);
});

test('未批准的本图总览只显示自身状态，不借用独立图片owner的执行进度',async t=>{
 const f=await fixture(t,{differentSources:true,componentExecution:true});await f.call(f.base+'/batch-components/analyze',{batchId:f.batchId,mode:'original',itemIds:['a','b']});for(const e of [...f.sent])await analyzed(f,e);
 const s=await f.call(f.base+'/continuous-state/'+f.sent[0].context.pageId),p=await f.call(f.base+'/approve-plan',{pageId:s.pageId,digest:s.draft.digest,componentIds:['C01'],memberBudgets:[{componentId:'C01',maxCalls:1}],route:'transparent-first-v3',maxCalls:1,stopCondition:'原单图一次合格即停',actor:'user',purpose:'production'}),binding=await f.call('/api/component-codex/binding'),requestId='standalone-own-image';
 await f.call('/api/component-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控独立原图制作',context:{projectId:f.p.id,pageId:s.pageId,approvalId:p.referencePlanning.approvals.at(-1).id,componentId:'C01',maxCalls:1}},{'x-layerscene-session':binding.sessionToken});const e=f.sent.find(v=>v.requestId===requestId),callback=result=>f.call(`/api/component-codex/callback/${requestId}`,{requestId,targetThreadId:e.targetThreadId,status:'running',result},{authorization:'Bearer '+e.callback.token});
 await callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'independent-image-owner',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'independent-image-owner'},evidence:'受控独立图片owner真实委派边界'}});await callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'independent-image-owner',imageCoordinationId:e.context.imageCoordinationId,evidence:'受控独立图片owner实际开始'});
 await saveReviewedSettings(f,{batchId:f.batchId,settings:{totalMaxCalls:1,stopCondition:'本图一次合格即停'}});const r=(await f.call(f.base+'/batch-components/review',{batchId:f.batchId,itemIds:['b']})).review;assert.equal(r.members[0].assemblyBatchId,undefined);assert.equal(r.members[0].scheduling.state,'queued');assert.equal(r.members[0].scheduling.receipt,null);assert.equal(r.workflowEnded,false);
});
