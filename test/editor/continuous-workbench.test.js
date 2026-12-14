import { fillVisualReview } from '../../test-support/visual-review.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';
import {assertBindingRoundTrip,assertBoundWorkflowFailure,bindWorkflowChat,blockedWorkflowCapabilities} from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {createComponentGeneration} from '../../src/editor/component-generation.js';

async function fixture(t,{multiplePages=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-continuous-ui-')),service=new ProjectService(root);let project=await service.create({name:'奖励界面',width:720,height:1280});
 if(multiplePages)project=await service.createPage(project.id,{operationId:randomUUID(),name:'奖励详情',width:512,height:512});
 const requests=[],envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){envelopes.push(envelope);return {};}}}}));
 server.on('request',req=>requests.push({method:req.method,path:req.url}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,value,headers={})=>{const r=await fetch(origin+path,{method:value===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:value===undefined?undefined:JSON.stringify(value)});return {status:r.status,value:await r.json()};};
 return {service,project,origin,requests,envelopes,call,page:await openEditorPage({origin,projectId:project.id})};
}

test('缺少当前图片时结束读取并说明选图前置条件，打开和轮询保持零派发',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());
 await f.page.click('#reference-button');
 assert.match($('#analysis-source-summary').textContent,/尚未绑定图片.*主工作区/);
 assert.doesNotMatch($('#planning-status').textContent,/尚未绑定图片|主工作区选择原图/,'缺图原因只由当前来源提示承担');
 assert.doesNotMatch($('#continuous-progress').textContent,/尚未绑定图片|主工作区选择原图/);
 assert.doesNotMatch($('#continuous-progress').textContent,/正在读取/);
 assert.equal($('#continuous-adopt').disabled,true);
 await f.page.poll();await f.page.key('Escape');await f.page.click('#reference-button');
 assert.equal($('#continuous-adopt').disabled,true);
 assert.equal(f.envelopes.length,0);
 assert.equal(f.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/continuous-analysis')).length,0);
});

test('首次打开无批次制作时装配动作在异步读取前即禁用，读取后保持零提交',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());
 const gate=f.page.delayNextProjectRead(),opening=f.page.click('#generation-button');await gate.arrived;
 try{for(const id of ['assembly-pause','assembly-apply','assembly-pass','assembly-revise'])assert.equal($('#'+id).disabled,true,id+'在批次未确认时禁用');}
 finally{gate.release();await opening;}
 assert.match($('#assembly-summary').textContent,/尚未建立装配批次/);
 assert.match($('#planning-status').textContent,/尚无清单.*组件分析/);assert.equal($('#continuous-progress').textContent,'','制作宿主只保留一处前置原因');
 for(const id of ['assembly-pause','assembly-apply','assembly-pass','assembly-revise'])assert.equal($('#'+id).disabled,true);
 assert.equal(f.envelopes.length,0);assert.equal(f.requests.filter(r=>r.method==='POST'&&/advance-assembly|apply-assembly|review-assembly/.test(r.path)).length,0);
});

test('清单卡片和五列表共用新增合并保存，双向修订及重开保持相同结果',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());await analyzeFixture(f);
 assert.equal($('#planning-result-step').querySelectorAll('h3').filter(n=>n.textContent==='普通文字 · 独立可编辑层').length,1,'普通文字仅保留一处编辑分区标题');
 assert.equal($('#plan-add-row'),null);assert.equal($('#plan-save'),null);
 assert.equal($('#planning-analyze'),null);assert.equal($('#component-recheck'),null);
 const table=$('#component-plan-table'),row=table.querySelector('tbody').children[0];
 row.querySelectorAll('input')[1].value='表格修订底板';row.querySelectorAll('input')[1].oninput();
 assert.equal($('#component-name-C01').value,'表格修订底板');
 $('#continuous-plan-details').open=true;
 await f.page.click('#component-add');$('#component-name-C03').value='新增装饰';$('#component-name-C03').oninput();
 assert.equal(table.querySelector('tbody').children[2].querySelectorAll('input')[1].value,'新增装饰');
 await f.page.click('#component-merge-selected');await f.page.click('#continuous-save');
 const saved=(await f.call(`/api/projects/${f.project.id}/open`,{})).value.referencePlanning.draft;
 assert.equal(saved.rows.length,1);assert.match(saved.rows[0].name,/表格修订底板.*新增装饰/);
 assert.equal(saved.ordinaryTexts[0].content,'领取');
 await f.page.key('Escape');await f.page.click('#reference-button');await f.page.poll();
 assert.equal($('#component-name-C01').value,saved.rows[0].name);
 assert.equal($('#component-plan-table').querySelector('tbody').children[0].querySelectorAll('input')[1].value,saved.rows[0].name);
 assert.equal(f.envelopes.length,1);
});

test('分析清单只显示制作下一步，唯一制作入口恢复原范围且查看不批准或派发',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());await analyzeFixture(f);
 assert.equal(!!$('#reference-planning').querySelector('#continuous-create'),false);
 assert.equal(!!$('#reference-planning').querySelector('#plan-approve'),false);
 assert.match($('#analysis-next-step').textContent,/组件制作/);
 await f.page.key('Escape');await f.page.click('#generation-button');
 assert.equal(f.page.document.activeElement?.id,'generation-back');
 assert.equal($('#continuous-production-review').hidden,false);
 assert.equal($('#planning-production-step').hidden,false);
 assert.match($('#continuous-scope').textContent,/奖励底板/);
 assert.equal(f.service.current(f.project.id).referencePlanning.approvals.length,0);
 assert.equal(f.envelopes.length,1);
 await f.page.key('Escape');await f.page.click('#generation-button');await f.page.poll();
 assert.equal(f.service.current(f.project.id).referencePlanning.approvals.length,0);
 assert.equal(f.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/continuous-create')).length,0);
 await f.page.click('#continuous-create');
 assert.equal(f.service.current(f.project.id).referencePlanning.approvals.length,1);
 assert.equal(f.service.current(f.project.id).sceneAssembly.batches.length,1);
});

test('组件制作以同一成员预算操作执行，审核与装配区只承接记录和布局',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());await analyzeFixture(f);
 await f.page.key('Escape');$('#project-more').open=true;await f.page.click('#generation-button');
 for(const id of ['plan-approve','plan-route','generation-submit','generation-budget','generation-instructions','assembly-create','assembly-scope','assembly-advance'])assert.equal(!!$('#'+id),false,`${id}不再提供第二套制作表单`);
 assert.match($('#continuous-scope').textContent,/奖励底板/);
 $('#continuous-member-budget-C01').value='2';$('#continuous-member-budget-C01').oninput();
 $('#continuous-stop').value='本件合格即停止，最多两次';$('#continuous-stop').oninput();
 assert.equal($('#continuous-budget').value,'2');
 await f.page.click('#continuous-create');
 assert.match($('#planning-status').textContent,/范围与新增预算已保存/);
 const p=(await f.call(`/api/projects/${f.project.id}/open`,{})).value;
 assert.equal(p.referencePlanning.approvals.length,1);assert.equal(p.referencePlanning.approvals[0].maxCalls,2);
 assert.equal(p.referencePlanning.approvals[0].stopCondition,'本件合格即停止，最多两次');
 assert.deepEqual(p.referencePlanning.approvals[0].componentIds,['C01']);
 assert.equal(p.sceneAssembly.batches.length,1);
 await f.page.key('Escape');assert.equal($('#project-more').open,false);assert.equal(f.page.document.activeElement?.id,'project-more-toggle');
 $('#project-more').open=true;await f.page.click('#generation-button');await f.page.poll();
 assert.equal((await f.call(`/api/projects/${f.project.id}`)).value.referencePlanning.approvals.length,1);
});

test('未绑定时组件制作保留审阅范围与逐件预算，可打开项目与聊天再回到同一步',async t=>{
 const f=await fixture(t);t.after(()=>f.page.dispose());await analyzeFixture(f);
 const sent=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({service:f.service,
  bindingOptions:{openClient:async()=>({status:'opened'})},
  codex:{routing:true,...blockedWorkflowCapabilities,transport:{async submit(envelope){sent.push(envelope);return {};}}}}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const page=await openEditorPage({origin,projectId:f.project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#generation-button');
 const budget=$('#continuous-member-budget-C01'),stop=$('#continuous-stop'),start=$('#continuous-create');
 budget.value='2';budget.oninput();
 stop.value='本件合格即停，最多两次';stop.oninput();
 assert.equal(start.disabled,false);
 await page.click('#continuous-create');
 await assertBindingRoundTrip(page,'#component-generation',['#continuous-member-budget-C01','#continuous-stop','#continuous-create'],{focus:'#continuous-create'});
 assert.equal(sent.length,0);
 await bindWorkflowChat(f.service,f.project.id,'editing');
 await assertBoundWorkflowFailure(page,'#component-generation','#continuous-create');
 assert.equal($('#continuous-member-budget-C01'),budget);assert.equal(budget.value,'2');
 assert.equal($('#continuous-stop'),stop);assert.equal(stop.value,'本件合格即停，最多两次');
 const project=f.service.current(f.project.id);
 assert.equal(project.referencePlanning.approvals.length,0);
 assert.equal(project.sceneAssembly?.batches?.length??0,0);
 assert.equal(sent.length,0);
});

test('首次分析等待状态与原请求一致，查看与重开不显示尚未开始或发出新请求',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await f.call(`/api/projects/${f.project.id}/references`,{pageId:f.project.pages[0].id,name:'奖励原图.png',role:'structure',png:png.toString('base64')});
 await f.page.click('#reference-button');await f.page.click('#continuous-adopt');
 assert.doesNotMatch($('#continuous-progress').textContent,/尚未开始|正在读取/);
 assert.match($('#continuous-progress').textContent,/排队|分析/);
 await f.page.key('Escape');await f.page.click('#reference-button');await f.page.poll();
 assert.doesNotMatch($('#continuous-progress').textContent,/尚未开始|正在读取/);
 assert.equal(f.envelopes.length,1);
});

test('修改清单名称和普通文字后标注卡片与文字摘要立即使用同一修订',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());await analyzeFixture(f);
 $('#component-name-C01').value='修订后的奖励底板';$('#component-name-C01').oninput();
 assert.match($('#component-card-C01').querySelector('label').textContent,/修订后的奖励底板/);
 assert.match($('#source-region-C01').textContent,/修订后的奖励底板/);
 $('#plan-ordinaryTexts-0-content').value='立即领取';$('#plan-ordinaryTexts-0-content').oninput();
 assert.match($('#continuous-texts').children[0].textContent,/立即领取/);
 await f.page.poll();assert.match($('#continuous-texts').children[0].textContent,/立即领取/);
 assert.equal(f.envelopes.length,1);
});

test('清单保存和切换制作保留明确勾选范围，制作批准只包含该成员',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());await analyzeFixture(f);
 const choice=$('#component-card-C02').querySelector('input');choice.checked=false;choice.onchange();
 $('#plan-ordinaryTexts-0-classification').value='variable';$('#plan-ordinaryTexts-0-classification').oninput();
 await f.page.click('#continuous-save');assert.match($('#planning-status').textContent,/修订已保存/);await f.page.key('Escape');await f.page.click('#generation-button');
 assert.equal($('#production-member-C01').checked,true);assert.equal($('#production-member-C02').checked,false);
 await f.page.click('#continuous-create');assert.match($('#planning-status').textContent,/范围与新增预算已保存/);
 assert.deepEqual(f.service.current(f.project.id).referencePlanning.approvals.at(-1).componentIds,['C01']);
});

test('功能工具在所属主入口内可达，参考材料、创作与设计保留实际承接界面',async t=>{
 const {page}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#assets-button');assert.equal($('#assets-management').hidden,false);
 assert.ok($('#assets-reference-upload'));assert.equal(!!$('#reference-upload'),false);
 await page.key('Escape');await page.click('#visual-button');assert.equal($('#creation-tools').hidden,false);
 $('#visual-creation-mode').value='style-restyle';await $('#visual-creation-mode').onchange();assert.equal($('#visual-drafts').hidden,false);assert.equal($('#editor').hidden,false);assert.equal($('#visual-formal-fields').hidden,false);
 await page.click('#visual-back');await page.click('#visual-button');
 $('#visual-creation-mode').value='style-new-page';await $('#visual-creation-mode').onchange();assert.equal($('#visual-drafts').hidden,false);
 await page.click('#visual-back');await page.click('#visual-button');
 $('#visual-creation-mode').value='scene-redesign';await $('#visual-creation-mode').onchange();assert.equal($('#scene-redesign').hidden,false);
 await page.key('Escape');await page.click('#visual-button');$('#visual-creation-mode').value='scene-appearance';await $('#visual-creation-mode').onchange();
 assert.equal($('#scene-visuals').hidden,false);assert.equal($('#editor').hidden,false);
});

test('文件读取期间切页保留原文件且不向新页面提交旧输入',async t=>{
 const f=await fixture(t,{multiplePages:true}),{$}=f.page,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await f.page.click('#assets-button');const gate=f.page.delayNextFileRead();
 $('#assets-reference-upload').files=[{name:'源图.png',size:png.length,png:png.toString('base64')}];
 const uploading=$('#assets-reference-upload').onchange();await gate.arrived;
 await $('#page-list').children[1].onclick();await f.page.click('#reference-button');$('#planning-instruction').value='新页输入';$('#planning-instruction').oninput();
 gate.release();await uploading;await f.page.idle();
 assert.equal(f.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/references')).length,0);
 assert.equal($('#planning-instruction').value,'新页输入');
 assert.equal(f.service.current(f.project.id).referencePlanning?.references.length??0,0);
});

test('分析提交后的迟到回复归原页面，切页后不显示旧清单或触发新页制作',{timeout:30000},async t=>{
 const f=await fixture(t,{multiplePages:true}),{$}=f.page,base=`/api/projects/${f.project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await f.call(base+'/references',{pageId:f.project.pages[0].id,name:'源图.png',role:'structure',png:png.toString('base64')});await f.page.click('#reference-button');
 const saveGate=f.page.delayNextResponse({path:base+'/pending-drafts'}),analyzing=f.page.click('#continuous-adopt');await saveGate.arrived;
 let gate;try{const saved=(await f.call(base+'/pending-drafts')).value.drafts;const draft=saved.find(d=>d.operation.path===base+'/continuous-analysis');assert.ok(draft,'分析草稿已通过真实HTTP保存');gate=f.page.delayNextResponse({path:base+'/pending-drafts/'+draft.id+'/submit'});}finally{saveGate.release();}
 await gate.arrived;
 await $('#page-list').children[1].onclick();await f.page.click('#reference-button');$('#planning-instruction').value='详情页需求';$('#planning-instruction').oninput();
 gate.release();await analyzing;await f.page.idle();
 assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].context.pageId,f.project.pages[0].id);
 assert.equal($('#planning-instruction').value,'详情页需求');
 assert.equal($('#continuous-cards').children.length,0);
 assert.equal(f.requests.filter(r=>r.path.endsWith('/continuous-create')).length,0);
});

test('明确开始原图分析，重开和轮询只复用原请求且没有组件生图授权',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await f.call(base+'/references',{pageId:f.project.pages[0].id,name:'奖励.png',role:'structure',png:png.toString('base64')});
 await f.page.click('#reference-button');
 await f.page.click('#continuous-adopt');
 assert.equal(f.envelopes.length,1);
 assert.equal(f.service.current(f.project.id).referencePlanning.approvals.length,0);
 await f.page.key('Escape');await f.page.click('#reference-button');await f.page.poll();await f.page.click('#continuous-adopt');
 assert.equal(f.envelopes.length,1);
 assert.equal(f.requests.filter(r=>r.path.endsWith('/continuous-create')).length,0);
});

async function analyzeFixture(f,{allObserved=false}={}){
 const base=`/api/projects/${f.project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(base+'/references',{pageId:f.project.pages[0].id,name:'奖励.png',role:'structure',png:png.toString('base64')})).value;
 await f.page.click('#reference-button');await f.page.click('#continuous-adopt');
 const e=f.envelopes.at(-1),source=e.context.references[0];
 const result={projectId:f.project.id,pageId:f.project.pages[0].id,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'包含底板与边框，排除普通文字“领取”',outputType:'透明PNG',englishName:'reward-board'},{id:'C02',name:'关闭图标',description:'独立关闭图标',outputType:'透明PNG',englishName:'close-icon'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[],observations:[{componentId:'C01',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[10,10,140,80],includes:'底板、边框',excludes:'领取',status:'observed',observationMethod:'actual-image-review',evidence:'实际检查源图，边框完整可见'}]};
 if(allObserved)result.observations.push({...result.observations[0],componentId:'C02',referenceBBox:[140,0,160,20],includes:'关闭图标',excludes:'普通文字'});
 const response=await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'真实模块协议的受控观察结果',source:{host:'controlled',interface:'test external queue',responseId:e.requestId},result},{Authorization:`Bearer ${e.callback.token}`});
 assert.equal(response.value.application.status,'applied');await f.page.poll();return result;
}

test('制作审阅区分部分范围与完整界面，展示遗漏成员及文字底板依赖并冻结可修订保留要求',async t=>{
 const f=await fixture(t),{$}=f.page;t.after(()=>f.page.dispose());await analyzeFixture(f);
 await f.page.key('Escape');await f.page.click('#generation-button');
 assert.match($('#continuous-coverage-summary').textContent,/部分成员.*关闭图标.*领取.*底板.*待核对/);
 $('#continuous-preserve-overlay').value='保留原弹窗外压暗';$('#continuous-preserve-overlay').oninput();
 $('#continuous-change-area').value='仅奖励底板范围';$('#continuous-change-area').oninput();
 await f.page.click('#continuous-create');
 const batch=f.service.current(f.project.id).sceneAssembly.batches[0];
 assert.equal(batch.confirmation.productionReview.coverage,'partial');
 assert.deepEqual(batch.confirmation.productionReview.omittedComponentIds,['C02']);
 assert.equal(batch.confirmation.productionReview.preservation.overlay,'保留原弹窗外压暗');
 assert.equal(batch.confirmation.productionReview.preservation.changeArea,'仅奖励底板范围');
 assert.equal(f.service.current(f.project.id).referencePlanning.approvals[0].maxCalls,1);
 const response=await f.call(`/api/projects/${f.project.id}/continuous-create`,{pageId:batch.pageId,listDigest:batch.listDigest,componentIds:['C01'],maxCalls:0,productionReview:{...batch.confirmation.productionReview,coverage:'full'}});
 assert.equal(response.status,409);assert.match(response.value.error,/范围.*变化|重新审阅|修订范围/);
});

test('制作文字重排后焦点跟随唯一的原文字，旧范围或当前范围有同文时回到范围审阅',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.project.id}`,pageId=f.project.pages[0].id;
 t.after(()=>f.page.dispose());
 await analyzeFixture(f);
 const a={content:'领取',classification:'fixed',owner:'独立文字层'},b={...a,content:'取消'},c={...a,content:'详情'};
 async function revise(ordinaryTexts){
  const {value:state}=await f.call(base+'/continuous-state/'+pageId);
  const rows=state.draft.rows.map(row=>({...row,description:row.description.includes('取消')?row.description:row.description+'，排除普通文字“取消”和“详情”'}));
  const saved=await f.call(base+'/plan',{...state.draft,baseDigest:state.draft.digest,rows,ordinaryTexts,observations:[]});
  assert.equal(saved.status,200,JSON.stringify(saved.value.error));
 }
 await revise([a,b,c]);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id,nativeFocus:true}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#generation-button');
 $('#continuous-text-dependency-1').focus();
 await revise([b,c]);await page.poll();
 assert.equal(page.document.activeElement?.id,'continuous-text-dependency-0');
 assert.match($('#continuous-text-dependency-0').parentElement.textContent,/取消/);
 await revise([b,b]);await page.poll();
 assert.equal(page.document.activeElement?.id,'continuous-coverage');
 $('#continuous-text-dependency-0').focus();
 await revise([b]);await page.poll();
 assert.equal(page.document.activeElement?.id,'continuous-coverage');
});

test('恢复部分制作保留选中的待观察成员，只按冻结额度制作就绪成员',async t=>{
 const f=await fixture(t);t.after(()=>f.page.dispose());await analyzeFixture(f);
 const pageId=f.project.pages[0].id,base=`/api/projects/${f.project.id}`,id='partial-production-restore';
 const {value:state}=await f.call(base+'/continuous-state/'+pageId);
 const {members,blockedComponentIds,newComponentIds}=state.scope;
 assert.deepEqual(blockedComponentIds,['C02']);
 const input={pageId,listDigest:state.draft.digest,expectedPageDigest:state.pageDigest,
  expectedScope:{members,blockedComponentIds,newComponentIds},componentIds:['C01','C02'],
  maxCalls:2,memberBudgets:[{componentId:'C01',maxCalls:2}],stopCondition:'已观察的奖励底板合格即停止',
  productionReview:fixtureProductionReview(state.draft,{coverage:'partial'}),route:'transparent-first-v3',actor:'user',purpose:'production'};
 const saved=await f.call(base+'/pending-drafts',{id,role:'editing',operation:{path:base+'/continuous-create',input}});
 assert.equal(saved.status,200);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#conversation-button');
 await page.click('#pending-draft-continue-'+id);
 await page.click('#pending-draft-review-'+id);
 assert.equal($('#pending-draft-restored').hidden,false);
 assert.equal($('#production-member-C01').checked,true);
 assert.equal($('#production-member-C02').checked,true);
 assert.equal($('#continuous-member-budget-C01').value,'2');
 assert.equal($('#continuous-member-budget-C02'),null);
 assert.equal($('#continuous-stop').value,input.stopCondition);
 await page.click('#pending-draft-start-'+id);
 const {value:result}=await f.call(base+'/pending-drafts/'+id);
 assert.equal(result.draft.stage,'submitted');
 assert.deepEqual(result.draft.operation.input,input);
 const {value:project}=await f.call(base);
 assert.deepEqual(project.sceneAssembly.batches[0].members.map(member=>[member.componentId,member.maxCalls]),[['C01',2]]);
 assert.deepEqual(project.sceneAssembly.batches[0].confirmation.productionReview.omittedComponentIds,['C02']);
 assert.deepEqual(result.draft.submissionReceipt?.batchIds,[project.sceneAssembly.batches[0].id]);
 assert.equal(result.request.status,'submitted');
 const replayId=id+'-replay',replayPath=base+'/pending-drafts/'+replayId,count=f.envelopes.length;
 assert.equal((await f.call(base+'/pending-drafts',{id:replayId,role:'editing',operation:{path:base+'/continuous-create',input}})).status,200);
 await page.click('#conversation-button');
 await page.click('#pending-draft-continue-'+replayId);
 await page.click('#pending-draft-review-'+replayId);
 assert.equal($('#pending-draft-restored').hidden,false);
 assert.match($('#continuous-scope').textContent,/原范围已分配上限 2 次/);
 await page.click('#pending-draft-start-'+replayId);
 const {value:replayed}=await f.call(replayPath);
 assert.equal(replayed.draft.stage,'submitted');
 assert.deepEqual(replayed.draft.operation.input,input);
 const {value:again}=await f.call(replayPath+'/submit',{confirmed:true,revision:replayed.draft.revision});
 assert.equal(again.reused,true);
 assert.deepEqual((await f.call(base)).value.sceneAssembly.batches.map(batch=>batch.id),[project.sceneAssembly.batches[0].id]);
 assert.equal(f.envelopes.length,count);
});

for(const window of ['排队时','保存时'])test(`完整范围须核对文字底板；继续原批次${window}保留层变化仍保持暂停`,async t=>{
 const f=await fixture(t),base=`/api/projects/${f.project.id}`;t.after(()=>f.page.dispose());
 await f.call(base+'/text',{name:'原数值',content:'100',role:'value'});await f.page.dispose();f.page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 const {$}=f.page;await analyzeFixture(f,{allObserved:true});await f.page.key('Escape');await f.page.click('#generation-button');
 $('#continuous-coverage').value='full';$('#continuous-coverage').onchange();assert.equal($('#continuous-create').disabled,true);
 $('#continuous-text-dependency-0').value='C01';$('#continuous-text-dependency-0').onchange();assert.equal($('#continuous-create').disabled,false);
 await f.page.key('Escape');await f.page.click('#generation-button');assert.equal($('#continuous-coverage').value,'full');assert.equal($('#continuous-text-dependency-0').value,'C01');
 await f.page.click('#continuous-create');let state=(await f.call(base+'/continuous-state/'+f.project.pages[0].id)).value;
 assert.equal(state.batch.confirmation.productionReview.coverage,'full');assert.deepEqual(state.batch.confirmation.productionReview.unresolved,[]);assert.equal(state.productionReview.status,'pending-visual-review');
 const prior=state.batch.confirmation.productionReview.preservedLayers[0].instance;
 const batchPath=base+'/advance-assembly',batchId=state.batch.id;
 assert.equal((await f.call(batchPath,{batchId,enabled:false})).status,200);
 const originalRequest=f.envelopes.find(envelope=>envelope.requestId===state.batch.members[0].requestId);
 const callback=await f.call(new URL(originalRequest.callback.url).pathname,{requestId:originalRequest.requestId,targetThreadId:originalRequest.targetThreadId,status:'failed',error:'受控原制作请求结束'},{Authorization:`Bearer ${originalRequest.callback.token}`});
 assert.equal(callback.status,200);
 assert.equal((await f.call(base+'/assembly-state/'+batchId)).value.members[0].requestStatus,'failed');
 const beforeAdvance=f.envelopes.length,gate=Promise.withResolvers(),entered=Promise.withResolvers();
 const advances=f.service.assemblyAdvances,set=advances.set,save=f.service.save;
 if(window==='排队时'){
  advances.set(f.project.id,gate.promise);
  advances.set=function(id,value){const result=set.call(this,id,value);if(id===f.project.id)entered.resolve();return result;};
 }else{
  f.service.save=async function(...args){
   const active=this.current(f.project.id).sceneAssembly.batches.find(batch=>batch.id===batchId);
   if(active.enabled){entered.resolve();await gate.promise;}
   return save.apply(this,args);
  };
 }
 const pending=f.call(batchPath,{batchId,enabled:true});
 try{await entered.promise;await f.call(base+'/text/'+prior.id,{content:'101'});}
 finally{advances.set=set;f.service.save=save;gate.resolve();}
 const late=await pending;
 assert.equal(late.status,409);
 assert.match(late.value.draftChanges?.join(' ')??'',/保留图层已变化.*重新审阅/);
 assert.equal((await f.call(base+'/continuous-state/'+state.pageId)).value.batch.enabled,false);
 const stored=JSON.parse(await readFile(join(f.service.directory(f.project.id),'project.json'),'utf8'));
 assert.equal(stored.sceneAssembly.batches.find(batch=>batch.id===batchId).enabled,false);
 await f.page.poll();
 state=(await f.call(base+'/continuous-state/'+f.project.pages[0].id)).value;assert.equal(state.productionReview.status,'failed');
 assert.match($('#continuous-preservation-status').textContent,/保留检查未通过.*原数值/);
 assert.equal(f.service.current(f.project.id).referencePlanning.approvals.length,1);assert.equal(f.service.current(f.project.id).referencePlanning.approvals[0].maxCalls,2);
 const continued=await f.call(base+'/continuous-create',{pageId:f.project.pages[0].id,listDigest:state.draft.digest,componentIds:['C01','C02'],maxCalls:0});
 assert.equal(continued.status,409);
 assert.match(continued.value.draftChanges?.join(' ')??'',/保留图层已变化.*重新审阅/);
 const advanced=await f.call(batchPath,{batchId,enabled:true});
 assert.equal(advanced.status,409);
 assert.match(advanced.value.draftChanges?.join(' ')??'',/保留图层已变化.*重新审阅/);
 const unchanged=(await f.call(base+'/assembly-state/'+batchId)).value;
 assert.equal(unchanged.batchId,batchId);
 assert.equal((await f.call(base+'/continuous-state/'+state.pageId)).value.batch.enabled,false);
 assert.equal(f.envelopes.length,beforeAdvance);
 assert.equal((await f.call(batchPath,{batchId,enabled:false})).status,200);
 const added=await f.call(base+'/text',{content:'后续审阅要求保留的说明'});
 const missing=added.value.pages[0].instances.at(-1).id;
 assert.notEqual(missing,prior.id);
 assert.equal((await f.call(base+'/layers',{action:'delete',ids:[missing]})).status,200);
 const replay=await f.call(base+'/continuous-create',{pageId:f.project.pages[0].id,listDigest:state.draft.digest,componentIds:['C01','C02'],maxCalls:0,productionReview:fixtureProductionReview(state.draft,{preservedLayerIds:[missing]})});
 assert.equal(replay.status,409);
 assert.match(replay.value.draftChanges?.join(' ')??'',/保留图层已变化.*重新审阅/);
});

test('分析与制作切换保留清单、要求及预算草稿，打开和轮询不发起制作',async t=>{
 const f=await fixture(t),{$}=f.page;
 await f.page.click('#reference-button');
 assert.equal($('#planning-source-step').hidden,false);assert.equal($('#planning-result-step').hidden,true);
 await analyzeFixture(f);
 $('#component-name-C01').value='保留的底板名称草稿';$('#component-name-C01').oninput();
 await f.page.click('#planning-step-source');$('#planning-instruction').value='保留的参考要求草稿';$('#planning-instruction').oninput();
 await f.page.key('Escape');await f.page.click('#generation-button');
 assert.equal($('#planning-production-step').hidden,false);
 $('#continuous-stop').value='检查合格素材后停止';$('#continuous-stop').oninput();$('#continuous-budget').value='7';$('#continuous-budget').oninput();
 await f.page.key('Escape');await f.page.click('#reference-button');await f.page.poll();
 assert.equal($('#planning-instruction').value,'保留的参考要求草稿');assert.equal($('#component-name-C01').value,'保留的底板名称草稿');
 await f.page.key('Escape');await f.page.click('#generation-button');
 assert.equal($('#continuous-budget').value,'7');assert.equal($('#continuous-stop').value,'检查合格素材后停止');
 assert.equal(f.requests.filter(r=>r.path.endsWith('/continuous-create')).length,0);assert.equal(f.envelopes.length,1);
});

async function legacyAnalysis(f){
 const base=`/api/projects/${f.project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(base+'/references',{pageId:f.project.pages[0].id,name:'既有原图.png',role:'structure',png:png.toString('base64')})).value,ref=uploaded.referencePlanning.references[0],binding=(await f.call('/api/planning-codex/binding')).value;
 const instructions='既有工程的完整长要求：实际观察完整底板及周围边界，保留材质与结构，各项普通文字独立。';
 await f.call('/api/planning-codex/requests',{requestId:'legacy-analysis',targetThreadId:binding.targetThreadId,text:instructions,context:{projectId:f.project.id,pageId:f.project.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));
 const e=f.envelopes[0],result={projectId:f.project.id,pageId:f.project.pages[0].id,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'既有底板',description:'完整底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],observations:[{componentId:'C01',sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,80,48],includes:'完整底板',excludes:'周围装饰',evidence:'实际原图观察',observationMethod:'actual-image-review',status:'observed'}]};
 await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控既有分析',source:{host:'controlled',interface:'test',responseId:e.requestId},result},{Authorization:`Bearer ${e.callback.token}`});return {base,ref,instructions,result};
}

test('空表单采用既有长要求零新投递，明确修改后只分析一次且旧范围不能发起新制作',async t=>{
 const f=await fixture(t),legacy=await legacyAnalysis(f),{$}=f.page;await f.page.click('#reference-button');assert.equal($('#planning-instruction').value,'');await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,1);assert.equal($('#continuous-create').disabled,false);
 $('#planning-instruction').value='明确新要求：把外边框从底板中独立出来';$('#planning-instruction').oninput();await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].text,'明确新要求：把外边框从底板中独立出来');
 assert.equal($('#continuous-create').disabled,true);assert.match($('#continuous-progress').textContent,/旧范围.*新分析/);
 await $('#continuous-create').onclick();assert.equal(f.requests.filter(r=>r.path.endsWith('/continuous-create')).length,0);
 await f.page.key('Escape');await f.page.click('#reference-button');await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.equal($('#continuous-create').disabled,true);
 const e=f.envelopes[1];await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控新要求分析',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{...legacy.result,inputDigest:e.context.inputDigest,rows:[{...legacy.result.rows[0],name:'新要求底板'}],observations:[]}},{Authorization:`Bearer ${e.callback.token}`});await f.page.poll();assert.equal($('#continuous-create').disabled,false);assert.match($('#continuous-cards').children[0].querySelector('label').textContent,/新要求底板/);
 $('#planning-instruction').value=legacy.instructions;$('#planning-instruction').oninput();await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.match($('#continuous-cards').children[0].querySelector('label').textContent,/既有底板/);assert.equal($('#continuous-create').disabled,false);
 const name=$('#continuous-cards').children[0].querySelectorAll('input')[1];name.value='旧范围未保存名称';name.oninput();
 $('#planning-instruction').value='明确新要求：把外边框从底板中独立出来';$('#planning-instruction').oninput();await f.page.click('#continuous-adopt');assert.match($('#continuous-cards').children[0].querySelector('label').textContent,/新要求底板/);
 $('#planning-instruction').value=legacy.instructions;$('#planning-instruction').oninput();await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.equal($('#continuous-cards').children[0].querySelectorAll('input')[1].value,'旧范围未保存名称');
 const restoredName=$('#continuous-cards').children[0].querySelectorAll('input')[1];restoredName.value='既有底板';restoredName.oninput();await f.page.key('Escape');await f.page.click('#generation-button');await f.page.click('#continuous-create');assert.equal(f.service.current(f.project.id).referencePlanning.approvals.length,1);assert.equal(f.service.current(f.project.id).sceneAssembly.batches.length,1);
 await f.page.key('Escape');await f.page.click('#reference-button');await f.page.click('#continuous-save');assert.equal(f.service.current(f.project.id).referencePlanning.versions.length,3);assert.equal(f.service.current(f.project.id).referencePlanning.draft.basis.instructions,legacy.instructions);assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,2);
});

test('采用新来源等待分析期间明确保留旧范围，未知时重开只核对原请求且服务拒绝旧清单制作',async t=>{
 const f=await fixture(t),legacy=await legacyAnalysis(f),{$}=f.page,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await f.page.click('#reference-button');await f.page.click('#continuous-adopt');
 const uploaded=(await f.call(legacy.base+'/references',{pageId:f.project.pages[0].id,name:'新来源.png',role:'structure',png:png.toString('base64')})).value,ref=uploaded.referencePlanning.references.at(-1);await f.page.poll();await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.equal($('#continuous-create').disabled,true);assert.match($('#continuous-progress').textContent,/旧范围.*新分析/);
 const state=(await f.call(legacy.base+'/continuous-state/'+f.project.pages[0].id)).value;assert.equal(state.source.id,legacy.ref.id);assert.equal(state.analysis.isCurrentDraft,false);
 const blocked=await f.call(legacy.base+'/continuous-create',{pageId:f.project.pages[0].id,listDigest:state.draft.digest,componentIds:['C01'],maxCalls:1,actor:'user',purpose:'production',stopCondition:'合格停止'});assert.equal(blocked.status,409);
 const e=f.envelopes[1];await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'新来源分析等待核对'},{Authorization:`Bearer ${e.callback.token}`});await f.page.poll();await f.page.key('Escape');await f.page.click('#reference-button');await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.equal($('#continuous-create').disabled,true);assert.match($('#continuous-create').textContent,/等待新分析.*保留已有成果/);assert.equal($('#continuous-save').disabled,true);
});

test('同一开始分析动作修改要求后与当前范围一致，等待保护旧成果且完成后可修订新清单',async t=>{
 const f=await fixture(t),previous=await analyzeFixture(f),{$}=f.page;
 $('#planning-instruction').value='高级明确新要求：按单独关闭图标重新检查底板范围';$('#planning-instruction').oninput();await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);
 assert.equal($('#continuous-create').disabled,true);assert.match($('#continuous-progress').textContent,/旧范围.*新分析/);
 const e=f.envelopes[1],result={...previous,inputDigest:e.context.inputDigest,rows:[{...previous.rows[0],name:'高级新范围底板'},previous.rows[1]],observations:[]};
 const completed=await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控高级新分析',source:{host:'controlled',interface:'test',responseId:e.requestId},result},{Authorization:`Bearer ${e.callback.token}`});assert.equal(completed.value.application.status,'applied');await f.page.poll();
 assert.match($('#continuous-cards').children[0].querySelector('label').textContent,/高级新范围底板/);assert.equal($('#continuous-create').disabled,false);
 const name=$('#continuous-cards').children[0].querySelectorAll('input')[1];name.value='高级新范围修订底板';name.oninput();await f.page.click('#continuous-save');const p=(await f.call(`/api/projects/${f.project.id}`)).value;assert.equal(p.referencePlanning.versions.length,3);assert.equal(p.referencePlanning.draft.rows[0].name,'高级新范围修订底板');assert.equal(p.referencePlanning.draft.basis.instructions,e.text);
});

test('已有合格成果显示零新增调用并直接返回画布，原路线约束及完整技术观察保留在详情',async t=>{
 const f=await fixture(t),legacy=await legacyAnalysis(f),p=(await f.call(legacy.base)).value,d=p.referencePlanning.draft;
 const notes='visualBasis=uploaded；SHA=controlled-source；path=E:/fixture/source.png；实际完整视觉说明';
 await f.call(legacy.base+'/plan',{...d,baseDigest:d.digest,visualNotes:notes});const draft=(await f.call(legacy.base)).value.referencePlanning.draft;
 await f.call(legacy.base+'/approve-plan',{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'本件仅direct一次，禁止solid/alpha回退',actor:'user',purpose:'production'});
 const approval=(await f.call(legacy.base)).value.referencePlanning.approvals[0],generation=createComponentGeneration(f.service,{adapter:async()=>({path:legacy.ref.path,sha256:legacy.ref.sha256,info:{controlled:true}})}),input={requestId:'qualified-panel',text:'受控合格原交付',context:{projectId:f.project.id,pageId:f.project.pages[0].id,approvalId:approval.id,componentId:'C01',maxCalls:1}},record={...input,...await generation.hooks.prepareRequest(input)};
 await generation.hooks.completeRequest(record,{result:{taskId:record.context.id}});await f.page.click('#reference-button');const {$}=f.page;
 assert.match($('#continuous-progress').textContent,/1 \/ 1.*合格/);assert.equal($('#continuous-budget').value,'0');assert.match($('#continuous-create').textContent,/查看已有成果.*0次新增调用/);
 assert.match($('#continuous-scope').textContent,/原范围已分配上限 1 次.*本次新增上限 0 次/);
 assert.doesNotMatch($('#continuous-route').textContent,/→|solid|alpha/);assert.match($('#continuous-route-details').querySelector('p').textContent,/禁止solid\/alpha回退/);
 const visual=$('#continuous-visual-details');assert.equal(visual.tagName,'DETAILS');assert.notEqual(visual.open,true);assert.equal(visual.querySelector('p').textContent,notes);
 const card=$('#continuous-cards').children[0];assert.doesNotMatch(card.querySelector('.observation-caption').textContent,/\[|80, 48/);assert.match(card.querySelector('.observation-boundary').textContent,/包含.*完整底板.*排除.*周围装饰/);
 const evidence=card.querySelector('.observation-details');assert.equal(evidence.tagName,'DETAILS');assert.notEqual(evidence.open,true);const originalEvidence=evidence.querySelectorAll('p').map(n=>n.textContent).join('；');assert.match(originalEvidence,/0, 0, 80, 48/);assert.match(originalEvidence,/实际原图观察/);
 await f.page.key('Escape');await f.page.click('#generation-button');const before=f.requests.filter(r=>r.method==='POST').length;await f.page.click('#continuous-create');assert.equal($('#workflow-panel').hidden,true);assert.equal($('#editor').hidden,false);assert.equal(f.requests.filter(r=>r.method==='POST').length,before);assert.equal(f.envelopes.length,1);
});

test('历史内部默认文案缓存迁移为省略，手动输入同一文案仍作为明确新要求保存与分析',async t=>{
 const f=await fixture(t);await legacyAnalysis(f);const {$}=f.page,internalDefault='依据已确认的整体视觉稿，实际查看图片后生成逐页面五列组件清单；普通文字与数值归入独立文字层，底板排除对应文案。';
 await f.page.click('#reference-button');$('#planning-instruction').value=internalDefault;await f.page.key('Escape');await f.page.click('#reference-button');assert.equal($('#planning-instruction').value,'');await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,1);
 $('#planning-instruction').value=internalDefault;$('#planning-instruction').oninput();await f.page.key('Escape');await f.page.click('#reference-button');assert.equal($('#planning-instruction').value,internalDefault);await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].text,internalDefault);await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,2);
});

test('实际观察卡片显示源图范围与内容边界，缺观察仅标记该件并保留五列权威详情',async t=>{
 const f=await fixture(t);await analyzeFixture(f);const {$}=f.page;
 assert.equal($('#continuous-cards').children.length,2);
 const first=$('#continuous-cards').children[0],second=$('#continuous-cards').children[1];
 assert.match(first.querySelector('.observation-caption').textContent,/源图观察区域/);
 assert.match(first.querySelector('.observation-details').querySelector('p').textContent,/10, 10, 140, 80/);
 assert.match(first.querySelector('.observation-boundary').textContent,/包含.*底板.*排除.*领取/);
 assert.equal(first.querySelector('img').alt,'奖励底板 · 源图观察区域');
 assert.match(second.querySelector('.observation-caption').textContent,/观察边界待补充/);
 assert.equal(second.querySelector('img'),null);
 assert.equal($('#continuous-texts').children[0].textContent,'领取 · 固定文案 · 独立可编辑文字层');
 assert.equal($('#component-plan-table').querySelector('thead').querySelectorAll('th').length,5);
 assert.equal($('#continuous-plan-details').tagName,'DETAILS');
});

test('统一制作操作仅确认新增范围预算，重复进入复用原批准、批次和请求',async t=>{
 const f=await fixture(t);await analyzeFixture(f);const {$}=f.page;await f.page.key('Escape');await f.page.click('#generation-button');
 assert.match($('#continuous-create').textContent,/生成可编辑图层 · 2件图片 · 最多1次新增调用/);
 assert.equal(Number($('#continuous-budget').value),1);
 assert.match($('#continuous-scope').textContent,/C01.*新增.*C02.*观察/);
 await f.page.click('#continuous-create');
 const first=f.service.current(f.project.id),approvalIds=first.referencePlanning.approvals.map(a=>a.id),batches=first.sceneAssembly.batches.map(b=>b.id),taskIds=(first.componentGeneration?.tasks??[]).map(task=>task.requestId);
 assert.equal(approvalIds.length,1);
 assert.deepEqual(first.referencePlanning.approvals[0].componentIds,['C01']);
 assert.equal(first.referencePlanning.approvals[0].maxCalls,1);
 assert.equal(Number($('#continuous-budget').value),0);
 await f.page.key('Escape');await f.page.click('#generation-button');await f.page.click('#continuous-create');
 const after=f.service.current(f.project.id);
 assert.deepEqual(after.referencePlanning.approvals.map(a=>a.id),approvalIds);
 assert.deepEqual(after.sceneAssembly.batches.map(b=>b.id),batches);
 assert.deepEqual((after.componentGeneration?.tasks??[]).map(task=>task.requestId),taskIds);
});

test('卡片与五列清单共享修订，保存后导出对应权威版本且旧观察不会错绑新边界',async t=>{
 const f=await fixture(t);await analyzeFixture(f);const {$}=f.page;
 const name=$('#continuous-cards').children[0].querySelectorAll('input')[1];name.value='领取奖励底板';name.oninput();
 const firstRow=$('#component-plan-table').querySelector('tbody').children[0];assert.equal(firstRow.querySelectorAll('input')[1].value,'领取奖励底板');
 await f.page.poll();assert.equal($('#continuous-cards').children[0].querySelectorAll('input')[1].value,'领取奖励底板');
 await f.page.click('#continuous-save');
 const state=(await f.call(`/api/projects/${f.project.id}/continuous-state/${f.project.pages[0].id}`)).value;
 assert.equal(state.draft.version,2);assert.equal(state.draft.rows[0].name,'领取奖励底板');assert.equal(state.cards[0].observation,null);
 const exported=decodeURIComponent($('#continuous-plan-export').href.split(',').slice(1).join(','));
 assert.match(exported,/\| 组件编号 \| 组件名称 \| 组件描述 \| 输出类型 \| 组件英文名 \|/);
 assert.match(exported,/领取奖励底板/);assert.equal(exported.trim().split('\n').length,4);
});

test('制作后的状态读取迟到也不覆盖新页的范围、输入和状态提示',{timeout:15000},async t=>{
 const f=await fixture(t,{multiplePages:true});await analyzeFixture(f);const {$}=f.page;await f.page.key('Escape');await f.page.click('#generation-button');
 const gate=f.page.delayNextResponse({path:`/api/projects/${f.project.id}/continuous-state/${f.project.pages[0].id}`,method:'GET'}),creating=f.page.click('#continuous-create');await gate.arrived;
 await $('#page-list').children[1].onclick();await f.page.click('#reference-button');$('#planning-instruction').value='新页面需求';$('#planning-instruction').oninput();const expected=$('#planning-status').textContent;
 gate.release();await creating;await f.page.idle();
 assert.equal($('#planning-status').textContent,expected);
 assert.equal($('#planning-instruction').value,'新页面需求');
 assert.equal($('#continuous-cards').children.length,0);
 assert.equal(f.service.current(f.project.id).sceneAssembly.batches[0].pageId,f.project.pages[0].id);
});

async function visualFixture(f){
 const base=`/api/projects/${f.project.id}`,pageId=f.project.pages[0].id;
 let p=(await f.call(base+'/visual-input',{pageId,width:720,height:1280,functions:'奖励底板，普通文字领取',visualRequirements:'木质暖色'})).value;
 p=(await f.call(base+'/approve-visual',{inputDigest:p.visualDrafts.input.digest,scope:'受控测试当前页面一张视觉稿',maxCalls:1,stopCondition:'得到一份后停止',actor:'user',purpose:'validation',authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:'受控HTTP测试，不调用外部生图'})).value;
 const binding=(await f.call('/api/visual-codex/binding')).value;
 await f.call('/api/visual-codex/requests',{requestId:randomUUID(),targetThreadId:binding.targetThreadId,text:'生成测试视觉稿',context:{projectId:p.id,pageId,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals[0].id}},{'X-LayerScene-Session':binding.sessionToken});
 const e=f.envelopes.at(-1),c=e.context,headers={Authorization:`Bearer ${e.callback.token}`},callback=(status,result)=>f.call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控测试原图',source:{host:'controlled',interface:'test image fixture',responseId:e.requestId}}:{})},headers);
 await callback('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=Buffer.from(JSON.stringify({image:png.toString('base64')})),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 await writeFile(c.storage.rawResultPath,raw,{flag:'wx'});
 const done=await callback('completed',{projectId:f.project.id,pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'base64',sha256:hash(png)}});
 assert.equal(done.value.application.status,'applied');f.page=await openEditorPage({origin:f.origin,projectId:f.project.id});return base;
}

test('视觉稿选用与查看只更新选用状态，唯一开始分析后才提交且保持原预算',async t=>{
 const f=await fixture(t);await visualFixture(f);await f.page.click('#visual-button');
 await f.page.click('#visual-select');await f.page.idle();
 assert.equal(f.page.$('#reference-planning').hidden,true);
 assert.equal(f.page.$('#visual-drafts').hidden,false);
 assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,0);
 await f.page.poll();await f.page.key('Escape');await f.page.click('#visual-button');await fillVisualReview(f.page);await f.page.click('#visual-select');await f.page.idle();
 assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,0);
 await f.page.click('#reference-button');assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,0);await f.page.click('#continuous-adopt');assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,1);
 const state=f.service.current(f.project.id);assert.equal(state.visualDrafts.approvals.length,1);assert.equal(state.visualDrafts.attempts.length,1);assert.equal(state.referencePlanning.approvals.length,0);
});

test('视觉稿采用迟到时保留原页采用记录，不在新页自动分析或写入文字需求',{timeout:5000},async t=>{
 const f=await fixture(t,{multiplePages:true}),base=await visualFixture(f),{$}=f.page;
 await f.page.click('#visual-button');await fillVisualReview(f.page);const gate=f.page.delayNextResponse({path:base+'/select-visual'}),selecting=f.page.click('#visual-select');await gate.arrived;
 await $('#page-list').children[1].onclick();await f.page.click('#visual-button');$('#visual-functions').value='详情页新需求';$('#visual-functions').oninput();
 gate.release();await selecting;await f.page.idle();
 assert.equal($('#visual-functions').value,'详情页新需求');assert.equal($('#visual-drafts').hidden,false);
 assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,0);
 assert.equal(f.service.current(f.project.id).visualDrafts.input.pageId,f.project.pages[0].id);
});


test('源图标注与可修订卡片对应，合并拆开与删除同步保存成员和文字归属',async t=>{
 const f=await fixture(t),{$}=f.page;await analyzeFixture(f);
 assert.ok($('#component-source-map'));
 assert.equal($('#source-region-C01').dataset.componentId,'C01');
 await f.page.click('#source-region-C01');
 assert.equal(f.page.document.activeElement.id,'component-card-C01');
 // 用户修订清单并不会补造实际观察；重新划分后待对照原图。
 await f.page.click('#component-merge-selected');
 assert.equal($('#continuous-cards').children.length,1);
 await f.page.click('#continuous-save');
 let saved=(await f.call(`/api/projects/${f.project.id}`)).value.referencePlanning.draft;
 assert.equal(saved.rows.length,1);assert.equal(saved.ordinaryTexts[0].content,'领取');
 assert.equal(saved.observations.length,0);
 await f.page.click('#component-split-C01');
 assert.equal($('#continuous-cards').children.length,2);
 $('#component-name-C02').value='独立关闭图标';$('#component-name-C02').oninput();
 $('#component-englishName-C02').value='close-part';$('#component-englishName-C02').oninput();
 await f.page.click('#component-remove-C01');
 assert.equal($('#continuous-cards').children.length,1);
 await f.page.click('#continuous-save');
 saved=(await f.call(`/api/projects/${f.project.id}/open`,{})).value.referencePlanning.draft;
 assert.equal(saved.rows[0].id,'C01');assert.equal(saved.rows[0].name,'独立关闭图标');
 assert.equal(saved.ordinaryTexts[0].content,'领取');
 assert.equal(saved.observations.length,0);assert.equal(f.envelopes.length,1);
 assert.equal(f.requests.filter(r=>r.path.endsWith('/continuous-create')).length,0);
 await f.page.click('#component-add');$('#component-name-C02').value='领取按钮底板';$('#component-name-C02').oninput();$('#component-description-C02').value='完整圆角按钮底板，排除领取';$('#component-description-C02').oninput();await f.page.click('#continuous-save');
 saved=(await f.call(`/api/projects/${f.project.id}`)).value.referencePlanning.draft;assert.deepEqual(saved.rows.map(r=>r.name),['独立关闭图标','领取按钮底板']);
 await f.page.key('Escape');await f.page.click('#reference-button');
 assert.equal($('#component-name-C01').value,'独立关闭图标');assert.equal($('#component-name-C02').value,'领取按钮底板');
});


test('用户边界修订先保存待核验标注，明确对照确认后成为可制作观察，失败保留草稿',async t=>{
 const f=await fixture(t),{$}=f.page;await analyzeFixture(f);
 $('#component-box-C02').value='140, 10, 158, 40';$('#component-box-C02').oninput();
 $('#component-includes-C02').value='独立关闭符号';$('#component-includes-C02').oninput();
 $('#component-excludes-C02').value='周围底板和普通文字';$('#component-excludes-C02').oninput();
 await f.page.click('#continuous-save');
 let p=(await f.call(`/api/projects/${f.project.id}/open`,{})).value;
 assert.deepEqual(p.referencePlanning.draft.annotations[0].referenceBBox,[140,10,158,40]);
 assert.equal(p.referencePlanning.draft.observations.length,1);
 await f.page.key('Escape');await f.page.click('#reference-button');
 assert.equal($('#component-box-C02').value,'140, 10, 158, 40');
 assert.match($('#source-region-C02').className,/pending/);
 await f.page.click('#component-confirm-boundary-C02');await f.page.click('#continuous-save');
 p=(await f.call(`/api/projects/${f.project.id}`)).value;
 const o=p.referencePlanning.draft.observations.find(o=>o.componentId==='C02');
 assert.deepEqual(o.referenceBBox,[140,10,158,40]);assert.match(o.evidence,/用户.*确认/);
 assert.equal((p.referencePlanning.draft.annotations??[]).length,0);
 assert.equal((await f.call(`/api/projects/${f.project.id}/continuous-state/${p.pages[0].id}`)).value.cards[1].status,'ready');
 // 无效坐标在本地仍可修订，保存失败不覆盖已保存版本。
 const digest=p.referencePlanning.draft.digest;
 $('#component-box-C02').value='150, 10, 99999, 40';$('#component-box-C02').oninput();await f.page.click('#continuous-save');
 assert.match($('#planning-status').textContent,/源图|观察框/);
 assert.equal($('#component-box-C02').value,'150, 10, 99999, 40');
 assert.equal((await f.call(`/api/projects/${f.project.id}`)).value.referencePlanning.draft.digest,digest);
 assert.equal(f.envelopes.length,1);assert.equal(p.referencePlanning.approvals.length,0);
});


test('补充分析冻结用户清单修订与标注且不授权生图，分析失败保留清单并允许重新核验',async t=>{
 const f=await fixture(t),{$}=f.page;await analyzeFixture(f);
 $('#component-name-C02').value='需要复核的关闭符号';$('#component-name-C02').oninput();await f.page.click('#continuous-save');
 const base=`/api/projects/${f.project.id}`,saved=(await f.call(base)).value.referencePlanning.draft;
 $('#analysis-intent').value='recheck';$('#analysis-intent').onchange();await f.page.click('#planning-step-source');await f.page.click('#continuous-adopt');
 assert.equal(f.envelopes.length,2);const e=f.envelopes.at(-1);
 assert.equal(e.context.previousDraft.digest,saved.digest);
 assert.equal(e.context.previousDraft.rows[1].name,'需要复核的关闭符号');
 assert.equal(e.context.observationProtocol,'actual-image-review-v1');
 assert.equal((await f.call(base)).value.referencePlanning.approvals.length,0);
 const response=await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'failed',error:'受控观察失败，请重新核验源图'},{Authorization:`Bearer ${e.callback.token}`});
 assert.equal(response.status,200);await f.page.poll();
 assert.equal((await f.call(base+'/open',{})).value.referencePlanning.draft.digest,saved.digest);
 assert.match($('#planning-status').textContent,/失败|核验/);
 $('#analysis-intent').value='recheck';$('#analysis-intent').onchange();await f.page.click('#planning-step-source');await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,3);
 assert.equal(f.envelopes.at(-1).context.previousDraft.digest,saved.digest);
 assert.equal(f.envelopes.filter(e=>e.context.kind!=='reference-analysis').length,0);
});


test('用户可从卡片在源图框选边界，框选仅保存待核验范围',async t=>{
 const f=await fixture(t),{$}=f.page;await analyzeFixture(f);
 await f.page.click('#component-draw-boundary-C02');
 const map=$('#component-source-map'),event=(clientX,clientY)=>({clientX,clientY,pointerId:1,preventDefault(){}});
 map.onpointerdown(event(190,220));map.onpointerup(event(550,500));
 assert.equal($('#component-box-C02').value,'16, 10, 80, 48');
 assert.match($('#source-region-C02').className,/pending/);
 await f.page.click('#continuous-save');
 const p=(await f.call(`/api/projects/${f.project.id}/open`,{})).value;
 assert.deepEqual(p.referencePlanning.draft.annotations[0].referenceBBox,[16,10,80,48]);
 assert.equal(p.referencePlanning.draft.observations.some(o=>o.componentId==='C02'),false);
});


test('普通数值与艺术字分别保存，合并拆开后艺术字只归属一件图片',async t=>{
 const f=await fixture(t),{$}=f.page;await analyzeFixture(f);
 $('#plan-ordinaryTexts-0-content').value='100';$('#plan-ordinaryTexts-0-content').oninput();
 $('#plan-ordinaryTexts-0-classification').value='variable';$('#plan-ordinaryTexts-0-classification').oninput();
 $('#component-description-C01').value='奖励底板与边框，排除普通数值100';$('#component-description-C01').oninput();
 await f.page.click('#plan-add-artworkTexts');
 $('#plan-artworkTexts-0-componentId').value='C02';$('#plan-artworkTexts-0-componentId').oninput();
 $('#plan-artworkTexts-0-content').value='胜利';$('#plan-artworkTexts-0-content').oninput();
 await f.page.click('#component-merge-selected');await f.page.click('#component-split-C01');await f.page.click('#component-remove-C02');await f.page.click('#continuous-save');
 const p=(await f.call(`/api/projects/${f.project.id}/open`,{})).value;
 assert.deepEqual(p.referencePlanning.draft.ordinaryTexts,[{content:'100',classification:'variable',owner:'独立文字层'}]);
 assert.deepEqual(p.referencePlanning.draft.artworkTexts,[{componentId:'C01',content:'胜利'}]);
 assert.match(p.referencePlanning.draft.rows[0].description,/排除普通数值100/);
 assert.equal(p.referencePlanning.approvals.length,0);
});


test('首次分析异步返回后保存组件修订恢复可用，合并拆开编辑可保存并重开',async t=>{
 const f=await fixture(t),{$}=f.page,base=`/api/projects/${f.project.id}`;
 await f.page.click('#reference-button');
 assert.equal($('#continuous-cards').children.length,0);
 assert.equal(f.service.current(f.project.id).referencePlanning?.draft??null,null);
 await analyzeFixture(f);
 assert.equal($('#continuous-cards').children.length,2);
 assert.equal($('#planning-result-step').hidden,false);
 assert.equal($('#continuous-save').disabled,false);
 $('#component-name-C01').value='异步返回后修订的底板';$('#component-name-C01').oninput();
 await f.page.click('#component-merge-selected');
 assert.equal($('#continuous-save').disabled,false);
 await f.page.click('#component-split-C01');
 assert.equal($('#continuous-save').disabled,false);
 $('#component-name-C02').value='拆开的关闭图标';$('#component-name-C02').oninput();
 await f.page.click('#continuous-save');
 const p=(await f.call(base+'/open',{})).value;
 assert.equal(p.referencePlanning.draft.version,2);
 assert.equal(p.referencePlanning.draft.rows[0].name,'异步返回后修订的底板与关闭图标 · 第一件');
 assert.equal(p.referencePlanning.draft.rows[1].name,'拆开的关闭图标');
 assert.match($('#planning-status').textContent,/修订已保存/);
 await f.page.key('Escape');await f.page.click('#reference-button');
 assert.equal($('#continuous-save').disabled,false);
 assert.equal($('#component-name-C02').value,'拆开的关闭图标');
 assert.equal(p.referencePlanning.approvals.length,0);assert.equal(f.envelopes.length,1);
});
