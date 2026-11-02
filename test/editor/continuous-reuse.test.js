import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

async function fixture(t,{mixed=false}={}){
 let cleanup;const f=await formalStyleFixture({after(fn){cleanup=fn;}}),sent=[];
 const added=await f.service.createPage(f.id,{operationId:'reuse-target',name:'重新设计目标',width:500,height:250});
 f.target=added.pages.at(-1).id;f.planning=createReferencePlanning(f.service);
 const {context}=await f.planning.hooks.prepareRequest({text:'重新分析',context:{projectId:f.id,pageId:f.target,referenceIds:[f.reference.id],visualBasis:{mode:'uploaded',referenceId:f.reference.id}}});
 await f.planning.hooks.completeRequest({context},{result:{projectId:f.id,pageId:f.target,inputDigest:context.inputDigest,rows:[{id:'C01',name:'新的页面背景',description:'同一完整背景，排除普通文字领取',outputType:'单图',englishName:'new-background'},...(mixed?[{id:'C02',name:'新图标',description:'新增独立图标，不包含领取',outputType:'透明PNG',englishName:'new-icon'}]:[])],observations:mixed?[{componentId:'C02',sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,referenceBBox:[0,0,40,40],includes:'图标',excludes:'领取',evidence:'受控实际看图观察',observationMethod:'actual-image-review',status:'observed'}]:[],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const live=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,componentOptions:{adapter:f.adapter},codex:{transport:{async submit(e){sent.push(e);return {reasonCode:'busy'};}}}}));
 t.after(async()=>{live.server.closeAllConnections();await new Promise(r=>live.server.close(r));await Promise.all([...f.service.assemblyAdvances?.values()??[]]);await Promise.all(f.service.saving.values());await cleanup();});
 const token=(await(await fetch(live.origin)).text()).match(/name="editor-token" content="([^"]+)/)[1];
 f.base=`/api/projects/${f.id}`;f.origin=live.origin;f.sent=sent;
 f.call=async(path,input,headers={})=>{const r=await fetch(live.origin+path,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 f.draft=f.planning.state(f.id).draft;return f;
}
const assessment='造型沿用原完整背景；功能为背景；固定内容无文字；颜色青绿暖金；材质木纹；状态普通。';
test('跨页明确选择具体合格版本后可零调用建立原装配批次，选择重开保留，原批准与任务不变',async t=>{
 const f=await fixture(t),before=(await f.call(f.base)).value;
 let state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;
 assert.equal(state.scope.maxNewCalls,0); // 缺实际观察的新增项单独等待。
 assert.ok(state.draft,JSON.stringify(state));assert.equal(state.reuseCandidates[0].versionId,f.binding.versionId);
 const picked=await f.call(`${f.base}/continuous-reuse`,{pageId:f.target,listDigest:f.draft.digest,pageDigest:state.pageDigest,componentId:'C01',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,sha256:f.reference.sha256,assessment});
 assert.equal(picked.status,200,JSON.stringify(picked.value));
 await f.call(`${f.base}/open`,{});
 state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;
 assert.equal(state.cards[0].reuse.versionId,f.binding.versionId);
 assert.equal(state.scope.members[0].kind,'qualified-version');
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01'],maxCalls:0});
 assert.equal(made.status,200,JSON.stringify(made.value));
 assert.equal(made.value.batch.members[0].kind,'qualified-version');
 assert.equal(made.value.batch.members[0].assessment,assessment);
 const again=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01'],maxCalls:0});
 assert.equal(again.value.batch.id,made.value.batch.id);
 const after=(await f.call(f.base)).value;
 assert.deepEqual(after.referencePlanning.approvals,before.referencePlanning.approvals);
 assert.deepEqual(after.componentGeneration,before.componentGeneration);assert.equal(f.sent.length,0);
});

async function pick(f,extra={}){const s=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;return f.call(`${f.base}/continuous-reuse`,{pageId:f.target,listDigest:f.draft.digest,pageDigest:s.pageDigest,componentId:'C01',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,sha256:f.reference.sha256,assessment,...extra});}
test('混合范围只批准和派发新增件，复用成员沿用具体原字节和零调用',async t=>{
 const f=await fixture(t,{mixed:true});assert.equal((await pick(f)).status,200);
 const state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;assert.deepEqual(state.scope.newComponentIds,['C02']);assert.equal(state.scope.maxNewCalls,1);
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01','C02'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'新增图标一次，合格即停'});
 assert.equal(made.status,200,JSON.stringify(made.value));
 assert.equal(made.value.batch.members[0].kind,'qualified-version');assert.equal(made.value.batch.members[0].approvalId,undefined);
 const p=(await f.call(f.base)).value;assert.deepEqual(p.referencePlanning.approvals.at(-1).componentIds,['C02']);assert.equal(p.referencePlanning.approvals.at(-1).maxCalls,1);
 await new Promise(r=>setImmediate(r));assert.equal(f.sent.length,1);assert.equal(f.sent[0].context.componentId,'C02');const binding=(await f.call('/api/component-codex/binding')).value;await f.call(`/api/component-codex/requests/${f.sent[0].requestId}`,undefined,{'X-LayerScene-Session':binding.sessionToken});
});

test('零调用复用经原装配与历史成为独立图片及文字，迟到方案保护人工编辑并能撤销恢复',async t=>{
 const f=await fixture(t);await pick(f);
 const original=(await f.call(f.base)).value.pages[0],made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01'],maxCalls:0}),batch=made.value.batch;
 const plan={batchId:batch.id,sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,evidence:'受控源图和交付主体分别观察',autoApply:true,images:[{componentId:'C01',versionId:f.binding.versionId,referenceBBox:[0,0,f.reference.width,f.reference.height],placement:{x:20,y:30,width:400,height:180},z:0,restoreMissing:true,evidence:'受控交付主体显示范围'}],texts:[{textRef:batch.texts[0].textRef,placement:{x:80,y:100,width:140,height:30},z:1,createNew:true,style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},evidence:'独立领取文字范围'}]};
 const applied=await f.call(`${f.base}/assembly-plan`,plan);assert.equal(applied.status,200);
 let p=(await f.call(f.base)).value,target=p.pages.find(v=>v.id===f.target);assert.equal(target.instances.length,2);assert.deepEqual(target.instances.map(n=>n.type),['image','text']);assert.equal(target.instances[0].versionId,f.binding.versionId);assert.equal(target.instances[1].content,'领取');assert.deepEqual(p.pages[0],original);
 const late=await f.call(`${f.base}/assembly-plan`,{...plan,autoApply:false,images:[{...plan.images[0],instanceId:target.instances[0].id,placeExisting:true}]});assert.equal(late.status,200);
 await f.call(`${f.base}/transform`,{pageId:f.target,instanceId:target.instances[0].id,changes:{x:99}});
 const conflict=await f.call(`${f.base}/apply-assembly`,{batchId:batch.id,planDigest:late.value.digest,operationId:'late-apply'});assert.equal(conflict.status,409);
 assert.equal((await f.call(f.base)).value.pages.find(v=>v.id===f.target).instances[0].x,99);
 await f.call(`${f.base}/undo`,{});await f.call(`${f.base}/undo`,{});
 assert.equal((await f.call(f.base)).value.pages.find(v=>v.id===f.target).instances.length,0);
 await f.call(`${f.base}/redo`,{});await f.call(`${f.base}/open`,{});
 assert.equal((await f.call(f.base)).value.pages.find(v=>v.id===f.target).instances[0].x,20);assert.equal(f.sent.length,0);
});

test('复用选择拒绝缺依据、错摘要、过期页面和清单；原图变化后冻结批次重传仍拒绝且保留原任务',async t=>{
 const f=await fixture(t);
 assert.equal((await pick(f,{assessment:''})).status,400);
 assert.equal((await pick(f,{sha256:'0'.repeat(64)})).status,409);
 assert.equal((await pick(f,{pageDigest:'stale'})).status,409);
 assert.equal((await pick(f,{listDigest:'stale'})).status,409);
 assert.equal((await pick(f)).status,200);
 await f.service.addText(f.id,{pageId:f.target,content:'人工文字'});
 const rejected=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01'],maxCalls:0});
 assert.equal(rejected.status,409);assert.match(rejected.value.error,/页面已变化/);
 assert.equal((await pick(f)).status,200);
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01'],maxCalls:0});assert.equal(made.status,200);
 const version=(await f.call(f.base)).value.versions.find(v=>v.id===f.binding.versionId);
 await writeFile(join(f.service.directory(f.id),version.originalFile),Buffer.from('changed asset'));
 const stale=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,componentIds:['C01'],maxCalls:0});
 assert.equal(stale.status,409);assert.match(stale.value.error,/摘要/);
 assert.equal(f.sent.length,0);assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,1);
});

test('实际卡片显式选择合格原图并填写六项依据，返回和重开保留，主操作显示零新增调用',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.id}),{$}=page;
 await $('#page-list').children[1].onclick();await page.click('#reference-button');
 const choice=$('#continuous-reuse-version-C01');assert.ok(choice);
 assert.equal(choice.value,''); // 不按同名或历史任务自动选择。
 choice.value=f.binding.versionId;choice.oninput();
 assert.equal($('#continuous-reuse-preview-C01').src,`${f.base}/assets/${f.binding.versionId}`);
 const evidence=$('#continuous-reuse-assessment-C01');evidence.value=assessment;evidence.oninput();
 await page.poll();assert.equal($('#continuous-reuse-assessment-C01').value,assessment);
 await page.click('#continuous-reuse-save-C01');
 assert.match($('#continuous-create').textContent,/装配已有素材.*0次新增调用/);
 await page.key('Escape');await page.click('#reference-button');
 assert.equal($('#continuous-reuse-version-C01').value,f.binding.versionId);
 assert.equal($('#continuous-reuse-assessment-C01').value,assessment);
 await page.click('#continuous-create');
 assert.match($('#planning-status').textContent,/待.*布局/);
 assert.equal(f.sent.length,0);
 assert.equal((await f.call(f.base)).value.referencePlanning.approvals.length,1);
});
