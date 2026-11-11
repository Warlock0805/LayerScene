import {fixtureProductionReview} from '../../test-support/production-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {writeFile,rename,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';

async function fixture(t,{mixed=false,routing=false}={}){
 let cleanup;const f=await formalStyleFixture({after(fn){cleanup=fn;}}),sent=[];
 const added=await f.service.createPage(f.id,{operationId:'reuse-target',name:'重新设计目标',width:500,height:250});
 f.target=added.pages.at(-1).id;f.planning=createReferencePlanning(f.service);
 const {context}=await f.planning.hooks.prepareRequest({text:'重新分析',context:{projectId:f.id,pageId:f.target,referenceIds:[f.reference.id],visualBasis:{mode:'uploaded',referenceId:f.reference.id}}});
 await f.planning.hooks.completeRequest({context},{result:{projectId:f.id,pageId:f.target,inputDigest:context.inputDigest,rows:[{id:'C01',name:'新的页面背景',description:'同一完整背景，排除普通文字领取',outputType:'单图',englishName:'new-background'},...(mixed?[{id:'C02',name:'新图标',description:'新增独立图标，不包含领取',outputType:'透明PNG',englishName:'new-icon'}]:[])],observations:mixed?[{componentId:'C02',sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,referenceBBox:[0,0,40,40],includes:'图标',excludes:'领取',evidence:'受控实际看图观察',observationMethod:'actual-image-review',status:'observed'}]:[],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const live=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,componentOptions:{adapter:f.adapter},codex:{routing,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {reasonCode:'busy'};}}}}));
 t.after(async()=>{live.server.closeAllConnections();await new Promise(r=>live.server.close(r));await Promise.all([...f.service.assemblyAdvances?.values()??[]]);await Promise.all(f.service.saving.values());await cleanup();});
 const token=(await(await fetch(live.origin)).text()).match(/name="editor-token" content="([^"]+)/)[1];
 f.base=`/api/projects/${f.id}`;f.origin=live.origin;f.sent=sent;
 f.call=async(path,input,headers={})=>{const r=await fetch(live.origin+path,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 f.draft=f.planning.state(f.id).draft;return f;
}
const assessment='造型沿用原完整背景；功能为背景；固定内容无文字；颜色青绿暖金；材质木纹；状态普通。';
test('制作唯一界面零调用复用原版并装配普通文字，冷重开保留审核且新清单独立审阅',async t=>{
 const f=await fixture(t),before=(await f.call(f.base)).value;let page=await openEditorPage({origin:f.origin,projectId:f.id});t.after(()=>page.dispose());
 const target=()=>page.$('#page-list').children.find(n=>n.textContent.includes('重新设计目标'));
 await target().onclick();await page.click('#generation-button');
 assert.equal(page.$('#generation-history').children.length,0,'当前目标制作记录与其他页面分开');
 page.$('#continuous-reuse-version-C01').value=f.binding.versionId;page.$('#continuous-reuse-version-C01').oninput();
 await page.click('#continuous-reuse-save-C01');assert.match(page.$('#planning-status').textContent,/0次新增调用/);
 assert.equal(page.$('#continuous-budget').value,'0');page.$('#continuous-coverage').value='full';page.$('#continuous-coverage').onchange();page.$('#continuous-text-dependency-0').value='C01';page.$('#continuous-text-dependency-0').onchange();await page.click('#continuous-create');
 const p=(await f.call(f.base)).value,b=p.sceneAssembly.batches.find(b=>b.pageId===f.target);assert.equal(b.members[0].versionId,f.binding.versionId);
 const plan=await f.call(`${f.base}/assembly-plan`,{batchId:b.id,sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,evidence:'受控对照原版主体和普通文字',images:[{componentId:'C01',versionId:f.binding.versionId,referenceBBox:[0,0,f.reference.width,f.reference.height],placement:{x:20,y:30,width:400,height:180},z:0,restoreMissing:true,evidence:'原合格背景显示框'}],texts:[{textRef:b.texts[0].textRef,placement:{x:80,y:100,width:140,height:30},z:1,createNew:true,style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},evidence:'领取独立可编辑'}]});assert.equal(plan.status,200);
 await page.poll();await page.click('#assembly-apply');page.$('#assembly-review-evidence').value='实际对照原版背景、普通文字与全屏比例，当前布局合格';await page.click('#assembly-pass');assert.match(page.$('#assembly-summary').textContent,/整屏布局合格/);
 await page.click('#generation-back');await page.click('#save-button');page.dispose();page=await openEditorPage({origin:f.origin,projectId:f.id});await target().onclick();await page.click('#generation-button');
 assert.match(page.$('#assembly-summary').textContent,/整屏布局合格/);
 const reopened=(await f.call(f.base+'/open',{})).value;assert.deepEqual(reopened.referencePlanning.approvals,before.referencePlanning.approvals);assert.deepEqual(reopened.componentGeneration,before.componentGeneration);
 assert.equal(reopened.pages.find(p=>p.id===f.target).instances.find(n=>n.type==='text').content,'领取');assert.equal(f.sent.length,0);
 const revised=await f.call(f.base+'/plan',{...f.draft,baseDigest:f.draft.digest,rows:f.draft.rows.map(r=>({...r,description:'新版背景边界，排除领取'}))});assert.equal(revised.status,200);
 await page.poll();assert.match(page.$('#assembly-summary').textContent,/尚未建立装配批次/);assert.equal(page.$('#assembly-pass').disabled,true);assert.equal(f.sent.length,0);
});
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
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0});
 assert.equal(made.status,200,JSON.stringify(made.value));
 assert.equal(made.value.batch.members[0].kind,'qualified-version');
 assert.equal(made.value.batch.members[0].assessment,assessment);
 const again=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0});
 assert.equal(again.value.batch.id,made.value.batch.id);
 const after=(await f.call(f.base)).value;
 assert.deepEqual(after.referencePlanning.approvals,before.referencePlanning.approvals);
 assert.deepEqual(after.componentGeneration,before.componentGeneration);assert.equal(f.sent.length,0);
});

async function pick(f,extra={}){const s=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;return f.call(`${f.base}/continuous-reuse`,{pageId:f.target,listDigest:f.draft.digest,pageDigest:s.pageDigest,componentId:'C01',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,sha256:f.reference.sha256,assessment,...extra});}

test('从正常制作表单冻结合格复用依据，同清单改选复用依据后保留草稿提交资格',async t=>{
 const f=await fixture(t);
 assert.equal((await pick(f)).status,200);
 const page=await openEditorPage({origin:f.origin,projectId:f.id});
 t.after(()=>page.dispose());
 await page.$('#page-list').children[1].onclick();
 await page.click('#generation-button');
 const base=f.base+'/pending-drafts',response=page.delayNextResponse({path:base}),starting=page.click('#continuous-create');
 await response.arrived;
 let saved;
 try{
  [saved]=(await f.call(base)).value.drafts;
  const next='造型沿用完整背景；功能为弹窗背景；固定内容无文字；颜色青绿暖金；材质木纹；状态普通；适用依据：重新明确核对具体原图。';
  assert.equal((await pick(f,{assessment:next})).status,200);
 }finally{response.release();await starting;}
 const frozen=saved.operation.input.expectedScope;
 assert.equal(frozen?.members[0].versionId,f.binding.versionId);
 assert.equal(frozen.members[0].sha256,f.reference.sha256);
 assert.equal(frozen.members[0].assessment,assessment);
 const {draft,request}=(await f.call(base+'/'+saved.id)).value;
 assert.equal(draft.requestId,undefined);
 assert.equal(draft.intent,undefined);
 assert.equal(request,null);
 assert.equal(f.sent.length,0);
 assert.equal(f.service.current(f.id).sceneAssembly.batches.some(batch=>batch.pageId===f.target),false);
});

test('正式路由未绑定时零预算草稿复用具体合格素材可本地建立装配，不新增聊天或任务',async t=>{
 const f=await fixture(t,{routing:true});await pick(f);const before=structuredClone(f.service.current(f.id)),input={pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0};
 const base=f.base+'/pending-drafts';assert.equal((await f.call(base,{id:'local-qualified',role:'editing',operation:{path:f.base+'/continuous-create',input}})).status,200);
 const checked=await f.call(base+'/local-qualified/review',{confirmed:true}),submitted=await f.call(base+'/local-qualified/submit',{confirmed:true,revision:checked.value.draft.revision});
 assert.equal(submitted.status,200);assert.equal(submitted.value.error,undefined,JSON.stringify(submitted.value));assert.equal(submitted.value.draft.stage,'submitted');assert.equal(submitted.value.result.batch.members[0].versionId,f.binding.versionId);assert.equal(submitted.value.result.batch.members[0].kind,'qualified-version');
 const after=f.service.current(f.id);assert.deepEqual(after.referencePlanning.approvals,before.referencePlanning.approvals);assert.deepEqual(after.componentGeneration,before.componentGeneration);assert.equal(f.sent.length,0);assert.equal(after.conversationBindings.planning.current,null);assert.deepEqual(submitted.value.draft.operation.input,input);
});

test('正式路由新增素材草稿仍要求编辑聊天和真实能力，零预算不能绕过外部门禁',async t=>{
 const f=await fixture(t,{routing:true,mixed:true});await pick(f);const base=f.base+'/pending-drafts',input={pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01','C02'],maxCalls:0};
 await f.call(base,{id:'external-required',role:'editing',operation:{path:f.base+'/continuous-create',input}});const checked=await f.call(base+'/external-required/review',{confirmed:true}),submitted=await f.call(base+'/external-required/submit',{confirmed:true,revision:checked.value.draft.revision});
 assert.equal(submitted.status,409);assert.equal((await f.call(base+'/external-required')).value.draft.requestId,undefined);assert.equal(f.sent.length,0);assert.equal(f.service.current(f.id).sceneAssembly?.batches?.some(b=>b.pageId===f.target)??false,false);
});

test('零调用草稿的合格版本原图失效时提交前拒绝，本地判定不采信客户端成员',async t=>{
 const f=await fixture(t,{routing:true});await pick(f);const base=f.base+'/pending-drafts',input={pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0,members:[{kind:'qualified-version'}]};
 await f.call(base,{id:'invalid-qualified',role:'editing',operation:{path:f.base+'/continuous-create',input}});const checked=await f.call(base+'/invalid-qualified/review',{confirmed:true});await writeFile(join(f.service.directory(f.id),'assets',f.binding.versionId+'.png'),'失效原图');
 const submitted=await f.call(base+'/invalid-qualified/submit',{confirmed:true,revision:checked.value.draft.revision});assert.equal(submitted.status,409);assert.match(submitted.value.error,/原图摘要不符/);assert.equal((await f.call(base+'/invalid-qualified')).value.draft.requestId,undefined);assert.equal(f.sent.length,0);
});
test('零调用复用的当前完整装配在导航显示画布可编辑，过期页面及清单布局不能推进当前阶段',async t=>{
 const f=await fixture(t);assert.equal((await pick(f)).status,200);
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0}),b=made.value.batch;
 const plan=await f.call(`${f.base}/assembly-plan`,{batchId:b.id,sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,evidence:'受控完整复用及独立文字布局',autoApply:true,images:[{componentId:'C01',versionId:f.binding.versionId,referenceBBox:[0,0,f.reference.width,f.reference.height],placement:{x:20,y:30,width:400,height:180},z:0,restoreMissing:true,evidence:'原合格背景主体'}],texts:[{textRef:b.texts[0].textRef,placement:{x:80,y:100,width:140,height:30},z:1,createNew:true,style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},evidence:'独立文字显示框'}]});assert.equal(plan.status,200);
 const review=async()=>{const state=(await f.call(`${f.base}/assembly-state/${b.id}`)).value;assert.equal((await f.call(`${f.base}/review-assembly`,{batchId:b.id,pageDigest:state.pageDigest,status:'pass',reviewer:'受控全屏布局观察',evidence:'独立原版背景与文字当前完整布局'})).status,200);};
 assert.equal((await f.call(f.base)).value.referencePlanning.approvals.some(a=>a.pageId===f.target),false,'零调用复用没有创建生产批准');
 let page=await openEditorPage({origin:f.origin,projectId:f.id});t.after(()=>page.dispose());const label=()=>page.$('#page-list').children[1].textContent;
 await page.waitFor(()=>/待整屏审核/.test(label()),'当前零调用批次待整屏审核的导航阶段');assert.doesNotMatch(label(),/清单待确认/);
 const current=(await f.call(`${f.base}/assembly-state/${b.id}`)).value;assert.equal((await f.call(`${f.base}/review-assembly`,{batchId:b.id,pageDigest:current.pageDigest,status:'revise',reviewer:'受控全屏布局观察',evidence:'当前完整装配中的数值位置需要调整'})).status,200);await f.call(`${f.base}/save`,{});
 const reopen=async()=>{page.dispose();page=await openEditorPage({origin:f.origin,projectId:f.id});};await reopen();await page.waitFor(()=>/布局需调整/.test(label()),'保存重开保留当前零调用批次的调整结论');assert.doesNotMatch(label(),/清单待确认/);
 await review();await reopen();await page.waitFor(()=>/画布可编辑/.test(label()),'当前已确认复用装配的导航阶段');assert.match(label(),/画布可编辑/);
 const target=(await f.call(f.base)).value.pages.find(p=>p.id===f.target);await f.call(`${f.base}/transform`,{pageId:f.target,instanceId:target.instances[0].id,changes:{x:99}});await f.call(`${f.base}/save`,{});await reopen();assert.match(label(),/清单待确认/,'页面摘要变化后保留待确认阶段');
 await review();await reopen();await page.waitFor(()=>/画布可编辑/.test(label()),'当前页面重新审核后的导航阶段');
 const revised=await f.call(`${f.base}/plan`,{...f.draft,baseDigest:f.draft.digest,rows:f.draft.rows.map(r=>({...r,description:'新版背景边界，排除领取'}))});assert.equal(revised.status,200);await reopen();assert.match(label(),/清单待确认/,'新清单不能借用历史装配审核');
 page.dispose();page=await openEditorPage({origin:f.origin,projectId:f.id});assert.match(label(),/清单待确认/);assert.equal(f.sent.length,0);
});
test('一次确认按用户审阅的逐件额度冻结，重传幂等且改变停止条件不能冒用原确认',async t=>{
 const f=await fixture(t,{mixed:true});await pick(f);
 const d=f.draft,{row,rowDigest,...observation}=d.observations[0],updated=await f.call(`${f.base}/plan`,{...d,baseDigest:d.digest,rows:[...d.rows,{id:'C03',name:'独立背景',description:'完整背景排除领取',outputType:'单图',englishName:'second-background'}],observations:[...d.observations,{...observation,componentId:'C03'}]});
 assert.equal(updated.status,200,JSON.stringify(updated.value));f.draft=updated.value.referencePlanning.draft;await pick(f);
 const input={pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01','C02','C03'],maxCalls:4,memberBudgets:[{componentId:'C02',maxCalls:3},{componentId:'C03',maxCalls:1}],route:'transparent-first-v3',actor:'user',purpose:'production',stopCondition:'透明件最多三次，背景一次；合格即停，未知先核对'};
 const made=await f.call(`${f.base}/continuous-create`,input);assert.equal(made.status,200,JSON.stringify(made.value));
 assert.deepEqual(made.value.batch.members.filter(m=>m.kind!=='qualified-version').map(m=>m.maxCalls),[3,1]);
 const receipt=made.value.project.referencePlanning.approvals.at(-1);assert.deepEqual(receipt.memberBudgets,input.memberBudgets);assert.equal(receipt.source,'local-editor-explicit-confirmation');
 const replay=await f.call(`${f.base}/continuous-create`,input);assert.equal(replay.value.batch.id,made.value.batch.id);assert.equal(replay.value.project.referencePlanning.approvals.length,made.value.project.referencePlanning.approvals.length);
 const changed=await f.call(`${f.base}/continuous-create`,{...input,stopCondition:'允许更多尝试'});assert.equal(changed.status,409);assert.match(changed.value.error,/契约|确认/);
});
test('清单观察修订后须重新确认制作，旧批准记录保留且不授予新修订派发权',async t=>{
 const f=await fixture(t,{mixed:true});const d=f.draft;
 await f.call(`${f.base}/approve-plan`,{digest:d.digest,componentIds:['C02'],route:'transparent-first-v3',maxCalls:3,stopCondition:'原修订三次内合格停止',actor:'user',purpose:'production'});
 const updated=await f.call(`${f.base}/plan`,{...d,baseDigest:d.digest,observations:d.observations.map(o=>({...o,referenceBBox:[0,0,80,40],includes:'图标与完整光效'}))});assert.equal(updated.status,200,JSON.stringify(updated.value));
 const state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;assert.deepEqual(state.scope.newComponentIds,['C02']);
 const denied=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:state.draft.digest,productionReview:fixtureProductionReview(state.draft,{coverage:'partial',componentId:'C02'}),componentIds:['C02'],maxCalls:0});assert.equal(denied.status,400);
 const p=(await f.call(f.base)).value;assert.equal(p.referencePlanning.approvals.length,2);assert.equal(f.sent.length,0);
});
test('复用候选按目标输出规格提供适配预览，真实选择自动形成依据并阻止不适配输出',async t=>{
 const f=await fixture(t,{mixed:true}),state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;
 assert.equal(state.cards[0].reuseCandidates[0].versionId,f.binding.versionId);assert.deepEqual(state.cards[1].reuseCandidates,[]);
 const picked=await pick(f,{assessment:undefined});assert.equal(picked.status,200,JSON.stringify(picked.value));assert.match(picked.value.state.cards[0].reuse.assessment,/用户.*选择/);
 const mismatch=await pick(f,{componentId:'C02'});assert.equal(mismatch.status,409);assert.match(mismatch.value.error,/输出|适配/);
 assert.equal((await f.call(f.base)).value.continuousCreation.reuseSelections.length,1);assert.equal(f.sent.length,0);
});
test('背景与按钮即使输出类型相同也不作为适配候选或允许直接复用',async t=>{
 const f=await fixture(t),d=f.draft,updated=await f.call(`${f.base}/plan`,{...d,baseDigest:d.digest,rows:[{...d.rows[0],name:'领取按钮',englishName:'reward-button'}]});assert.equal(updated.status,200,JSON.stringify(updated.value));f.draft=updated.value.referencePlanning.draft;
 const state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;assert.deepEqual(state.cards[0].reuseCandidates,[]);const rejected=await pick(f);assert.equal(rejected.status,409);assert.match(rejected.value.error,/组件类型/);
});
test('制作审阅页逐件调额度并核对总数，用户只确认成员路线额度和停止条件',async t=>{
 const f=await fixture(t,{mixed:true}),page=await openEditorPage({origin:f.origin,projectId:f.id}),{$}=page;
 await $('#page-list').children[1].onclick();await page.click('#generation-button');
 $('#continuous-reuse-version-C01').value=f.binding.versionId;$('#continuous-reuse-version-C01').oninput();await page.click('#continuous-reuse-save-C01');
 const cap=$('#continuous-member-budget-C02');assert.ok(cap);assert.equal(cap.value,'1');cap.value='3';cap.oninput();
 assert.equal($('#continuous-budget').value,'3');assert.match($('#continuous-scope').textContent,/C02.*3次/);assert.match($('#continuous-scope').textContent,/首次.*1.*次/);
 await page.key('Escape');await page.click('#generation-button');assert.equal($('#continuous-member-budget-C02').value,'3');
 await page.click('#continuous-create');const p=(await f.call(f.base)).value;assert.deepEqual(p.referencePlanning.approvals.at(-1).memberBudgets,[{componentId:'C02',maxCalls:3}]);
});
test('制作确认保存失败不派发，修复存储后重试只保存一次具体确认与成员请求',async t=>{
 const f=await fixture(t,{mixed:true}),file=join(f.service.directory(f.id),'project.json'),backup=join(f.service.directory(f.id),'project-backup.json');
 await rename(file,backup);await mkdir(file);
 const input={pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft,{coverage:'partial',componentId:'C02'}),componentIds:['C02'],maxCalls:3,memberBudgets:[{componentId:'C02',maxCalls:3}],actor:'user',purpose:'production',stopCondition:'三次内合格停止，未知先核对'};
 const failed=await f.call(`${f.base}/continuous-create`,input);assert.equal(failed.status,500);assert.match(failed.value.error,/保存失败/);assert.equal(f.sent.length,0);
 await rm(file,{recursive:true});await rename(backup,file);
 const retry=await f.call(`${f.base}/continuous-create`,input);assert.equal(retry.status,200,JSON.stringify(retry.value));assert.equal(retry.value.project.referencePlanning.approvals.length,2);assert.equal(retry.value.batch.members[0].maxCalls,3);
 await new Promise(r=>setImmediate(r));const binding=(await f.call('/api/component-codex/binding')).value;await f.call(`/api/component-codex/requests/${f.sent[0].requestId}`,undefined,{'X-LayerScene-Session':binding.sessionToken});
});
test('补充清单成员保留已有合格单件，当前新增范围只计未完成成员',async t=>{
 const f=await fixture(t),p=(await f.call(f.base)).value,d=p.referencePlanning.versions.find(v=>v.basis.pageId===f.pageId),row={id:'C02',name:'独立图标',description:'新的完整图标',outputType:'透明PNG',englishName:'extra-icon'};
 const updated=await f.call(`${f.base}/plan`,{...d,baseDigest:d.digest,rows:[...d.rows,row],observations:[{componentId:'C02',sourceReferenceId:f.reference.id,sourceSha256:f.reference.sha256,referenceBBox:[0,0,40,40],includes:'图标',excludes:'其他画面',evidence:'受控源图观察',observationMethod:'actual-image-review',status:'observed'}]});assert.equal(updated.status,200,JSON.stringify(updated.value));
 const state=(await f.call(`${f.base}/continuous-state/${f.pageId}`)).value;assert.equal(state.cards[0].status,'qualified');assert.equal(state.cards[0].versionId,f.binding.versionId);assert.deepEqual(state.scope.newComponentIds,['C02']);assert.equal(state.scope.members[0].remainingCalls,0);
});
test('逐件额度必须与总额和成员一致，确认后其他公开执行入口也不能重新分配',async t=>{
 const f=await fixture(t,{mixed:true}),d=f.draft,input={digest:d.digest,componentIds:['C02'],route:'transparent-first-v3',maxCalls:3,memberBudgets:[{componentId:'C02',maxCalls:1}],actor:'user',purpose:'production',stopCondition:'三次内合格停止'};
 const denied=await f.call(`${f.base}/approve-plan`,input);assert.equal(denied.status,400);assert.match(denied.value.error,/逐件/);
 const approved=await f.call(`${f.base}/approve-plan`,{...input,memberBudgets:[{componentId:'C02',maxCalls:3}]});assert.equal(approved.status,200);
 const wrong=await f.call(`${f.base}/assembly-batches`,{operationId:'reallocate-member',pageId:f.target,listDigest:d.digest,members:[{componentId:'C02',approvalId:approved.value.referencePlanning.approvals.at(-1).id,maxCalls:1}]});assert.equal(wrong.status,409);assert.match(wrong.value.error,/逐件/);assert.equal(f.sent.length,0);
});
test('混合范围只批准和派发新增件，复用成员沿用具体原字节和零调用',async t=>{
 const f=await fixture(t,{mixed:true});assert.equal((await pick(f)).status,200);
 const state=(await f.call(`${f.base}/continuous-state/${f.target}`)).value;assert.deepEqual(state.scope.newComponentIds,['C02']);assert.equal(state.scope.maxNewCalls,1);
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01','C02'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'新增图标一次，合格即停'});
 assert.equal(made.status,200,JSON.stringify(made.value));
 assert.equal(made.value.batch.members[0].kind,'qualified-version');assert.equal(made.value.batch.members[0].approvalId,undefined);
 const p=(await f.call(f.base)).value;assert.deepEqual(p.referencePlanning.approvals.at(-1).componentIds,['C02']);assert.equal(p.referencePlanning.approvals.at(-1).maxCalls,1);
 await new Promise(r=>setImmediate(r));assert.equal(f.sent.length,1);assert.equal(f.sent[0].context.componentId,'C02');const binding=(await f.call('/api/component-codex/binding')).value;await f.call(`/api/component-codex/requests/${f.sent[0].requestId}`,undefined,{'X-LayerScene-Session':binding.sessionToken});
});

test('零调用复用经原装配与历史成为独立图片及文字，迟到方案保护人工编辑并能撤销恢复',async t=>{
 const f=await fixture(t);await pick(f);
 const original=(await f.call(f.base)).value.pages[0],made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0}),batch=made.value.batch;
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
 const rejected=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0});
 assert.equal(rejected.status,409);assert.match(rejected.value.error,/页面已变化/);
 assert.equal((await pick(f)).status,200);
 const made=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0});assert.equal(made.status,200);
 const version=(await f.call(f.base)).value.versions.find(v=>v.id===f.binding.versionId);
 await writeFile(join(f.service.directory(f.id),version.originalFile),Buffer.from('changed asset'));
 const stale=await f.call(`${f.base}/continuous-create`,{pageId:f.target,listDigest:f.draft.digest,productionReview:fixtureProductionReview(f.draft),componentIds:['C01'],maxCalls:0});
 assert.equal(stale.status,409);assert.match(stale.value.error,/摘要/);
 assert.equal(f.sent.length,0);assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,1);
});

test('实际卡片显式选择合格原图并填写六项依据，返回和重开保留，主操作显示零新增调用',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.id}),{$}=page;
 await $('#page-list').children[1].onclick();await page.click('#generation-button');
 const choice=$('#continuous-reuse-version-C01');assert.ok(choice);
 assert.equal(choice.value,''); // 不按同名或历史任务自动选择。
 choice.value=f.binding.versionId;choice.oninput();
 assert.equal($('#continuous-reuse-preview-C01').src,`${f.base}/assets/${f.binding.versionId}`);
 const evidence=$('#continuous-reuse-assessment-C01');evidence.value=assessment;evidence.oninput();
 await page.poll();assert.equal($('#continuous-reuse-assessment-C01').value,assessment);
 await page.click('#continuous-reuse-save-C01');
 assert.match($('#continuous-create').textContent,/装配已有素材.*0次新增调用/);
 await page.key('Escape');await page.click('#generation-button');
 assert.equal($('#continuous-reuse-version-C01').value,f.binding.versionId);
 assert.equal($('#continuous-reuse-assessment-C01').value,assessment);
 await page.click('#continuous-create');
 assert.match($('#planning-status').textContent,/待.*布局/);
 assert.equal(f.sent.length,0);
 assert.equal((await f.call(f.base)).value.referencePlanning.approvals.length,1);
});
