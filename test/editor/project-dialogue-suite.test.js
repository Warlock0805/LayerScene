import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {requestDialogueAnalysis} from '../../src/editor/dialogue-responses.js';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

function suiteResponse(text,id,contentType=null) {
 const event='event: response.completed\r\ndata: '+JSON.stringify({type:'response.completed',response:{
  id,status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]
 }})+'\r\n\r\n';
 return new Response(Buffer.from(event),{headers:contentType===null?{}:{'content-type':contentType}});
}

function assertRewardDependency(plan,versionId) {
 const versionKey='version:'+versionId;
 assert.equal(plan.dependencies.length,1);
 const [{resourceDigests,...dependency}]=plan.dependencies;
 assert.deepEqual(dependency,{resourceKey:'new:reward-icon',requires:[versionKey],reason:'先确认底板的视觉间距'});
 assert.deepEqual(Object.keys(resourceDigests),['new:reward-icon',versionKey]);
 for(const value of Object.values(resourceDigests))assert.match(value,/^[a-f0-9]{64}$/);
}

async function fixture(t, respond, {allowProduction=false,contentType='text/event-stream'}={}) {
 const formal=await formalStyleFixture(t);
 const {version:style}=await formal.service.finalizeStyle(formal.id,formal.input);
 const privateDirectory=await mkdtemp(join(tmpdir(),'layerscene-suite-subscription-'));
 t.after(()=>rm(privateDirectory,{recursive:true,force:true,maxRetries:5,retryDelay:25}));
 const requests=[],requestIds=[],prompts=[],production=[];
 const remote=controlledSubscription({async responses(_,options){
  const body=JSON.parse(options.body),input=JSON.parse(body.input.at(-1).content);
  requests.push(input);
  prompts.push(body.input.find(message=>message.role==='developer')?.content);
  requestIds.push(options.headers['X-Client-Request-Id']);
  const text=JSON.stringify(await respond(input));
  return suiteResponse(text,'suite-response-'+requests.length,contentType);
 }});
 const base='/api/projects/'+formal.id;
 async function start(service) {
  const {origin,server}=await startTestServer(()=>createEditorServer({service,
   codex:{...(allowProduction?{routing:false,threadId:'00000000-0000-0000-0000-000000000001'}:{}),transport:{async submit(event){production.push(event);if(!allowProduction)throw new Error('规划不得派发桌面制作');return {};}}},
   subscriptionOptions:{...remote.options,privateDirectory}
  }));
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const html=await (await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  async function request(path,body) {
   return fetch(origin+path,{method:body===undefined?'GET':'POST',
    headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)});
  }
  async function api(path,body) {
   const response=await request(path,body);
   assert.ok(response.ok,await response.clone().text());
   return response.json();
  }
  return {origin,api,request};
 }
 const server=await start(formal.service);
 await server.api('/api/subscription/authorize',{addAccount:true});
 assert.equal((await remote.callback()).status,200);
 await server.api('/api/subscription/check',{});
 return {...formal,...server,base,style,requests,requestIds,prompts,production,
  async reopen(){const restarted=await start(new ProjectService(formal.root,{styleAdapter:formal.adapter,reuseAdapter:formal.adapter}));
   await restarted.api(base+'/open',{});
   return restarted;
  }
 };
}

async function openSuite(t, f) {
 const editor=await openEditorPage({origin:f.origin,projectId:f.id});
 t.after(()=>editor.dispose());
 if(!editor.$('#project-onboarding').hidden)await editor.click('#project-onboarding-later');
 await editor.click('#style-button');
 await editor.click('#style-next-suite');
 return editor;
}

async function setInput(editor,selector,value) {
 const input=editor.$(selector);
 input.value=value;
 await input.oninput?.();
}

async function waitForTask(f, count=1) {
 for(let i=0;i<250;i++){
  const state=await f.api(f.base+'/project-dialogue');
  const task=state.tasks[count-1];
  if(task&&['completed','failed','blocked','limited','save-failed','unknown'].includes(task.status))return {task,...state};
  await delay(30);
 }
 assert.fail('原分析未达到可核对的状态');
}

test('游戏说明在工程对话提出页面草案，返回整套规划确认并保存重开',async t=>{
 const f=await fixture(t,()=>({pages:[
  {name:'签到奖励',width:360,height:640,description:'显示当日奖励和领取按钮'},
  {name:'补签记录',width:360,height:640,description:'显示本月补签记录'}
 ]}));
 const editor=await openSuite(t,f);
 await setInput(editor,'#suite-mode','game-description');
 await setInput(editor,'#suite-description','海岛签到活动包含奖励领取和补签历史。');
 await editor.click('#suite-save-scope');
 await editor.click('#suite-dialogue-pages');
 assert.equal(editor.$('#project-dialogue').hidden,false);
 assert.match(editor.$('#project-dialogue-context').textContent,/页面草案/);
 await editor.click('#project-dialogue-submit');
 const {task,revisions}=await waitForTask(f);
 assert.equal(task.kind,'ui-suite-planning');
 assert.equal(task.status,'completed',task.message);
 assert.equal(revisions[0].result.phase,'pages');
 assert.equal(f.requests[0].suite.scope.description,'海岛签到活动包含奖励领取和补签历史。');
 await editor.click('#project-dialogue-back');
 assert.equal(editor.$('#suite-plan').hidden,false);
 assert.match(editor.$('#suite-pages').value,/签到奖励.*领取按钮/);
 const path=f.base+'/suite-state';
 assert.equal((await f.api(path)).scope.confirmation,null);
 await editor.click('#suite-confirm-scope');
 await editor.click('#suite-back');
 assert.equal(editor.$('#suite-plan').hidden,true);
 const restarted=await f.reopen();
 const saved=await restarted.api(path);
 assert.equal(saved.scope.confirmation.confirmed,true);
 assert.deepEqual(saved.scope.pages.map(page=>page.name),['签到奖励','补签记录']);
 assert.equal(saved.draft,null);
 assert.equal(f.requests.length,1);
 assert.equal(f.production.length,0);
});

const assessment={
 shape:'基准的连续背景造型',function:'奖励面板底板',fixedContent:'无固定文字',
 color:'青绿与暖金',material:'木纹',state:'常态',evidence:'按正式版记录中的具体原规格核对'
};

function componentPlan({suite}) {
 const [reward,history]=suite.scope.pages,{row,version}=suite.style.components[0];
 const reuse={componentId:'C01',kind:'reuse',sourceComponentId:version.componentId,versionId:version.id,assessment};
 const icon={id:'C02',name:'奖励图标',description:'独立奖品标记，透明边缘',outputType:'透明PNG',englishName:'reward-icon'};
 const page=(pageId,extra=[])=>({pageId,rows:[row,...extra],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]});
 return {pages:[page(reward.id,[icon]),page(history.id)],mapping:[
  {pageId:reward.id,...reuse},{pageId:history.id,...reuse},
  {pageId:reward.id,componentId:'C02',kind:'new',sharedKey:'reward-icon',reason:'正式风格尚无奖品标记'}
 ],stateSuggestions:[{pageId:reward.id,componentId:'C02',state:'已领取',reason:'可进一步核对是否需独立角标'}],
 dependencies:[{resourceKey:'new:reward-icon',requires:['version:'+version.id],reason:'先确认底板的视觉间距'}]};
}

function s06ComponentPlan(input) {
 const plan=componentPlan(input);
 const [reward,history]=plan.pages;
 for(const [page,title,placeholder] of [
  [reward,'签到奖励','〈奖励展示文案〉'],[history,'补签记录','〈补签日期〉']
 ]){
  page.rows[0]={...page.rows[0],description:page.rows[0].description+`。排除“${title}”和“${placeholder}”。`};
  page.ordinaryTexts=[{content:title,owner:'独立文字层',classification:'fixed'},
   {content:placeholder,owner:'独立文字层',classification:'variable'}];
 }
 reward.ambiguities=[{componentIds:['C02'],question:'奖励图标采用哪种物品轮廓？'}];
 return plan;
}

test('缺少响应媒体类型时，整套规划在同一工程完成两阶段、保留原操作并保存重开',async t=>{
 const proposedPages=[
  {name:'签到奖励',width:480,height:800,description:'领取当日奖励'},
  {name:'补签记录',width:480,height:800,description:'回看本月补签'}
 ];
 const f=await fixture(t,input=>input.suite.phase==='pages'?{pages:proposedPages}:s06ComponentPlan(input),{contentType:null});
 const editor=await openSuite(t,f),path=f.base+'/project-dialogue',scopePath=f.base+'/suite-state';
 await setInput(editor,'#suite-mode','game-description');
 await setInput(editor,'#suite-description','海岛签到活动包含奖励领取和补签历史。');
 await editor.click('#suite-save-scope');
 const initialScope=(await f.api(scopePath)).scope;
 await editor.click('#suite-dialogue-pages');
 await editor.click('#project-dialogue-submit');
 const pages=(await waitForTask(f)).task;
 assert.equal(pages.status,'completed',pages.message);
 assert.equal(pages.suite.scope.digest,initialScope.digest);
 assert.deepEqual(JSON.parse(pages.response.rawText).pages,proposedPages);
 await editor.click('#project-dialogue-back');
 assert.equal(editor.$('#suite-plan').hidden,false);
 const proposedScope=(await f.api(scopePath)).scope;
 assert.equal(proposedScope.confirmation,null);
 assert.equal(editor.$('#suite-dialogue-components').disabled,true);
 await editor.click('#suite-confirm-scope');
 await editor.click('#suite-dialogue-components');
 await editor.click('#project-dialogue-submit');
 const components=(await waitForTask(f,2)).task;
 assert.equal(components.status,'completed',components.message);
 assert.equal(components.suite.scope.digest,proposedScope.digest);
 assert.equal(components.suite.scope.confirmation.confirmed,true);
 const {row,version}=f.requests[1].suite.style.components[0];
 assert.equal(version.id,f.binding.versionId);
 assert.match(components.response.rawText,/正式风格尚无奖品标记/);
 await editor.click('#project-dialogue-back');
 assert.match(editor.$('#suite-status').textContent,/已规划 2 页/);
 await editor.click('#suite-back');
 await f.api(f.base+'/save',{});
 const reopened=await f.reopen(),saved=await reopened.api(path),{plan,files}=await reopened.api(f.base+'/suite-export');
 assert.equal(saved.tasks.length,2);
 assert.equal(saved.revisions.length,2);
 assert.deepEqual(plan.pages.map(page=>page.name),['签到奖励','补签记录']);
 const [reward,history]=plan.pages;
 assert.equal(row.description,'完整页面背景');
 assert.deepEqual(plan.pages.map(page=>page.rows[0].description),[
  '完整页面背景。排除“签到奖励”和“〈奖励展示文案〉”。','完整页面背景。排除“补签记录”和“〈补签日期〉”。'
 ]);
 assert.deepEqual(plan.pages.map(page=>page.ordinaryTexts.map(item=>item.content)),[
  ['签到奖励','〈奖励展示文案〉'],['补签记录','〈补签日期〉']
 ]);
 assert.deepEqual(reward.ambiguities,[{componentIds:['C02'],question:'奖励图标采用哪种物品轮廓？'}]);
 assert.deepEqual(history.ambiguities,[]);
 assert.deepEqual(plan.issues,[]);
 assert.equal(plan.status,'partial');
 const source={componentId:version.componentId,versionId:version.id,sha256:version.sha256,width:version.width,height:version.height,row};
 assert.deepEqual(plan.mapping.filter(item=>item.kind==='reuse').map(item=>item.source),[source,source]);
 const reused=plan.sharedResources.filter(item=>item.source);
 assert.equal(reused.length,1);
 assert.equal(reused[0].key,'version:'+version.id);
 assert.deepEqual(reused[0].source,source);
 assert.deepEqual(reused[0].uses,[{pageId:reward.pageId,componentId:'C01'},{pageId:history.pageId,componentId:'C01'}]);
 assert.match(files['pages/01-components.md'],/排除“签到奖励”和“〈奖励展示文案〉”/);
 assert.match(files['pages/02-components.md'],/排除“补签记录”和“〈补签日期〉”/);
 assertRewardDependency(plan,f.binding.versionId);
 assert.equal(plan.maxCalls,0);
 assert.equal(plan.productionAuthorized,false);
 for(const [index,task] of [pages,components].entries()){
  const restored=saved.tasks[index];
  assert.equal(restored.id,task.id);
  assert.equal(restored.validation.status,'valid');
  assert.deepEqual(restored.response,task.response);
  assert.equal(restored.response.id,'suite-response-'+(index+1));
  assert.deepEqual(restored.response.diagnostic,{reason:'missing-media-type',httpStatus:200,mediaType:'missing'});
  assert.deepEqual(f.requests[index].suite,task.suite);
  const replay=await reopened.api(path,{...task.input,kind:task.kind,operationId:task.id});
  assert.equal(replay.task.id,task.id);
  assert.equal(replay.task.status,'completed');
 }
 assert.deepEqual(f.requestIds,[f.id+'-'+pages.id,f.id+'-'+components.id]);
 assert.equal(saved.production.length,0);
 assert.equal(f.production.length,0);

 await t.test('逐页请求要求每条普通文字在图片描述中逐字排除，复用保留原规格及绑定',()=>{
  const prompt=f.prompts[1];
  assert.match(prompt,/每条 ordinaryTexts[^。]*本页[^。]*description[^。]*逐字[^。]*content[^。]*排除[^。]*不包含[^。]*去除/);
  assert.match(prompt,/复用[^。]*保留[^。]*原[^。]*视觉[^。]*sourceComponentId[^。]*versionId/);
  assert.match(prompt,/原五列规格[^。]*冻结[^。]*逐页[^。]*追加[^。]*排除/);
  assert.match(prompt,/占位[^。]*编造[^。]*产品值/);
 });
 await t.test('逐页请求要求歧义引用非空本页图片成员，额外状态只作待确认建议',()=>{
  const prompt=f.prompts[1];
  assert.match(prompt,/componentIds[^。]*非空[^。]*本页[^。]*rows[^。]*图片组件 ID/);
  assert.match(prompt,/没有[^。]*相关图片组件[^。]*省略[^。]*歧义/);
  assert.match(prompt,/普通文字[^。]*classification[^。]*uncertain[^。]*对应[^。]*本页歧义/);
  assert.match(prompt,/stateSuggestions[^。]*仅待确认[^。]*included[^。]*false/);
 });

 // 工程入口不允许构建这些请求，沿保存的真实任务核对 Responses 边界的兼容条件。
 const stored=saved.tasks[1],authorization={model:'test-model',accessToken:'controlled-access'};
 const variants=[
  ['范围未确认',({task})=>{task.suite.scope.confirmation=null;}],
  ['范围摘要不一致',({task})=>{task.input.suite.scopeDigest='0'.repeat(64);}],
  ['详情与冻结任务不一致',request=>{request.options.details.suite={...request.task.suite,maxCalls:1};}],
  ['携带图片',({options})=>{options.images=['data:image/png;base64,'+f.png.toString('base64')];}],
  ['阶段不受支持',({task})=>{task.suite.phase=task.input.suite.phase='other';}]
 ];
 for(const [name,change] of variants)await t.test(name,async()=>{
  const task=structuredClone(stored),options={details:{suite:task.suite}};
  change({task,options});
  const response=await requestDialogueAnalysis(async()=>suiteResponse(stored.response.rawText,'suite-unaccepted'),authorization,task,options);
  assert.equal(response.status,'unknown');
  assert.equal(response.id,null);
  assert.equal(response.rawText,'');
  assert.deepEqual(response.diagnostic,{reason:'unexpected-media-type',httpStatus:200,mediaType:'missing'});
 });
});

async function confirmedTwoPages(editor) {
 await setInput(editor,'#suite-pages','签到奖励 | 360×640\n补签记录 | 360×640');
 await editor.click('#suite-save-scope');
 assert.equal(editor.$('#suite-dialogue-components').disabled,true);
 await editor.click('#suite-confirm-scope');
}

test('逐页规划保留缺少逐字排除或歧义只有空关联的无效原响应',async t=>{
 const f=await fixture(t,input=>{
  const plan=s06ComponentPlan(input),[reward,history]=plan.pages;
  reward.rows[0].description=input.suite.style.components[0].row.description+'。排除“确认”。';
  history.ambiguities=[{componentIds:[],question:'补签日期按哪种样式显示？'}];
  return plan;
 });
 const editor=await openSuite(t,f);
 await confirmedTwoPages(editor);
 await editor.click('#suite-dialogue-components');
 await editor.click('#project-dialogue-submit');
 const {task,revisions}=await waitForTask(f);
 assert.equal(task.status,'failed');
 assert.equal(task.validation.status,'invalid');
 assert.equal(task.response.status,'completed');
 const [reward,history]=JSON.parse(task.response.rawText).pages;
 assert.equal(reward.rows[0].description,'完整页面背景。排除“确认”。');
 assert.deepEqual(history.ambiguities[0].componentIds,[]);
 assert.equal(revisions.length,0);
 assert.equal((await f.api(f.base+'/suite-state')).draft,null);
 assert.equal(f.requests.length,1);
 assert.equal(f.production.length,0);
});

test('确认页面列表后按正式素材版本规划逐页复用和新增依赖，保存后独立导出',async t=>{
 const f=await fixture(t,componentPlan),editor=await openSuite(t,f);
 await confirmedTwoPages(editor);
 await editor.click('#suite-dialogue-components');
 assert.match(editor.$('#project-dialogue-context').textContent,/签到奖励.*补签记录/);
 await editor.click('#project-dialogue-submit');
 const {task,revisions}=await waitForTask(f);
 assert.equal(task.status,'completed',task.message);
 assert.equal(task.suite.scope.confirmation.confirmed,true);
 assert.equal(revisions[0].result.phase,'components');
 const premature=await f.request(f.base+'/project-dialogue/production',{operationId:'suite-as-canvas-handoff',
  revisionId:revisions[0].id,pageId:f.pageId,kind:'components',source:'result-button'});
 assert.equal(premature.status,409);
 assert.match(await premature.text(),/实际界面/);
 await editor.click('#project-dialogue-back');
 assert.equal(editor.$('#suite-plan').hidden,false);
 assert.match(editor.$('#suite-status').textContent,/已规划 2 页/);
 assert.match(editor.$('#suite-dependencies').children[0].textContent,/奖励图标.*底板/);
 assert.match(editor.$('#suite-state-suggestions').children[0].textContent,/已领取.*待确认/);
 const restarted=await f.reopen(),{plan,files}=await restarted.api(f.base+'/suite-export');
 assert.deepEqual(plan.pages.map(page=>page.name),['签到奖励','补签记录']);
 assert.equal(plan.sharedResources.find(item=>item.source).uses.length,2);
 assert.equal(plan.mapping[0].source.versionId,f.binding.versionId);
 assert.equal(plan.mapping[0].source.row.englishName,'background');
 assertRewardDependency(plan,f.binding.versionId);
 assert.equal(plan.stateSuggestions[0].included,false);
 assert.match(files['pages/01-components.md'],/奖励图标/);
 assert.equal(plan.maxCalls,0);
 assert.equal(plan.productionAuthorized,false);
 assert.equal(f.requests.length,1);
 assert.equal(f.production.length,0);
});

test('从整套方案显式配对规划页和实际界面，冻结源版本和素材，沿原视觉批准交接',async t=>{
 const f=await fixture(t,componentPlan,{allowProduction:true});
 const actual=(await f.api(f.base+'/pages',{operationId:'suite-actual',name:'实际补签界面',width:360,height:640})).pages.at(-1);
 const wrong=(await f.api(f.base+'/pages',{operationId:'suite-size-mismatch',name:'尺寸不同',width:480,height:640})).pages.at(-1);
 const project=await f.api(f.base+'/visual-input',{pageId:actual.id,width:360,height:640,functions:'查看补签记录',visualRequirements:'沿正式风格'});
 const inputDigest=project.visualDrafts.pageInputs[actual.id].digest;
 const approved=await f.api(f.base+'/approve-visual',{pageId:actual.id,inputDigest,scope:'补签整体视觉稿',maxCalls:1,stopCondition:'取得首份原图即停',
  actor:'user',purpose:'production',authorizationEvidence:'受控明确批准'});
 const approval=approved.visualDrafts.approvals.find(item=>item.inputDigest===inputDigest);
 const editor=await openSuite(t,f);
 await confirmedTwoPages(editor);
 await editor.click('#suite-dialogue-components');
 await editor.click('#project-dialogue-submit');
 const {revisions}=await waitForTask(f),revision=revisions[0],planPage=revision.result.pages[1];
 await editor.poll();
 const planned='#project-dialogue-suite-planned-'+revision.id,target='#project-dialogue-suite-target-'+revision.id;
 const make='#project-dialogue-suite-make-visual-'+revision.id,path=f.base+'/project-dialogue';
 assert.equal(editor.$(planned).value,'');
 assert.equal(editor.$(target).value,'');
 await editor.click(make);
 assert.match(editor.$('#project-dialogue-feedback').textContent,/请选择/);
 editor.$(planned).value=planPage.pageId;
 editor.$(target).value=wrong.id;
 await editor.click(make);
 assert.match(editor.$('#project-dialogue-feedback').textContent,/尺寸不一致/);
 assert.equal((await f.api(path)).production.length,0);
 editor.$(planned).value=planPage.pageId;
 editor.$(target).value=actual.id;
 await editor.click(make);
 const {intent}=(await f.api(path)).production[0];
 assert.equal(intent.context.pageId,actual.id);
 assert.equal(intent.suite.revisionId,revision.id);
 assert.equal(intent.suite.page.pageId,planPage.pageId);
 assert.equal(intent.suite.resources[0].source.versionId,f.binding.versionId);
 await editor.click('#project-dialogue-production-configure-'+intent.id);
 assert.equal(editor.$('#visual-back').textContent,'返回工程对话');
 await editor.click('#visual-submit');
 const pending=f.base+'/pending-drafts/'+intent.id;
 const reviewed=await f.api(pending+'/review',{confirmed:true});
 assert.equal(reviewed.canStart,true,JSON.stringify(reviewed.changes));
 assert.equal(reviewed.summary.productionHandoff.suite.page.pageId,planPage.pageId);
 assert.equal(reviewed.summary.productionHandoff.target.pageId,actual.id);
 assert.equal(reviewed.summary.productionHandoff.approvals[0].id,approval.id);
 await f.api(pending+'/submit',{confirmed:true,revision:reviewed.draft.revision});
 assert.equal(f.production.length,1);
 assert.equal(f.production[0].context.pageId,actual.id);
 await f.api(f.base+'/save',{});
 const reopened=await f.reopen();
 const saved=(await reopened.api(path)).production[0];
 assert.deepEqual(saved.intent.suite,intent.suite);
 assert.equal(saved.handoff.approvals[0].id,approval.id);
});

test('从现有整套规划保存人工修订，迟到部分结果保留在原分析历史',async t=>{
 let release, markStarted;
 const pending=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{markStarted=resolve;});
 t.after(release);
 const f=await fixture(t,async input=>{
  const plan=componentPlan(input);
  if(input.sourceRevision){
   markStarted();
   await pending;
   plan.pages[0]={pageId:plan.pages[0].pageId,status:'failed',error:'无法辨认奖励图标'};
   plan.pages[1].rows[0].name='迟到的补签背景';
  }
  return plan;
 });
 const editor=await openSuite(t,f);
 await confirmedTwoPages(editor);
 await editor.click('#suite-dialogue-components');
 await editor.click('#project-dialogue-submit');
 const first=await waitForTask(f);
 assert.equal(first.task.status,'completed',first.task.message);
 await editor.click('#project-dialogue-back');
 await editor.click('#suite-dialogue-components');
 assert.match(editor.$('#project-dialogue-source-revision').textContent,/版本 1/);
 await editor.click('#project-dialogue-submit');
 await started;
 await editor.click('#project-dialogue-back');
 const edit=JSON.parse(editor.$('#suite-revision').value);
 edit.pages[1].rows[0].name='人工核对的补签背景';
 await setInput(editor,'#suite-revision',JSON.stringify(edit));
 await editor.click('#suite-save-revision');
 const revised=(await f.api(f.base+'/suite-state')).draft;
 assert.equal(revised.pages[1].rows[0].name,'人工核对的补签背景');
 assert.equal(revised.dependencies.length,1);
 assert.notEqual(revised.dialogueRevisionId,first.task.id);
 release();
 const finished=await waitForTask(f,2);
 assert.equal(finished.task.status,'completed',finished.task.message);
 assert.match(finished.task.message,/历史版本/);
 assert.equal(finished.task.result.status,'partial');
 assert.equal(finished.task.result.pages[0].rows[1].name,'奖励图标');
 assert.match(finished.task.result.issues[0].message,/无法辨认/);
 const restarted=await f.reopen();
 const saved=await restarted.api(f.base+'/project-dialogue');
 assert.equal(saved.heads[first.task.id],revised.dialogueRevisionId);
 assert.equal(saved.revisions.find(item=>item.id===revised.dialogueRevisionId).parentRevisionId,first.task.id);
 assert.equal(saved.revisions.find(item=>item.id===finished.task.id).parentRevisionId,first.task.id);
 assert.equal((await restarted.api(f.base+'/suite-state')).draft.digest,revised.digest);
 assert.equal(f.requests.length,2);
 assert.equal(f.production.length,0);
});

test('缺少响应媒体类型时保留整套规划的局部成功，拒绝范围外结果并保留原文',async t=>{
 let calls=0;
 const f=await fixture(t,input=>{
  const plan=componentPlan(input);
  if(++calls===1)plan.mapping[1].versionId='错误素材版本';
  else plan.pages.push({...plan.pages[1],pageId:'范围外的商店页'});
  return plan;
 },{contentType:null});
 const editor=await openEditorPage({origin:f.origin,projectId:f.id});
 t.after(()=>editor.dispose());
 if(!editor.$('#project-onboarding').hidden)await editor.click('#project-onboarding-later');
 await editor.click('#project-dialogue-button');
 await editor.click('#project-dialogue-suite');
 assert.equal(editor.$('#suite-plan').hidden,false);
 await confirmedTwoPages(editor);
 await editor.click('#suite-dialogue-components');
 await editor.click('#project-dialogue-submit');
 const first=await waitForTask(f);
 assert.equal(first.task.status,'completed',first.task.message);
 assert.equal(first.task.result.status,'partial');
 assert.equal(first.task.result.pages.length,1);
 assert.match(first.task.result.issues[0].message,/具体合格版本/);
 await editor.click('#project-dialogue-back');
 assert.match(editor.$('#suite-status').textContent,/局部待明确/);
 const partial=(await f.api(f.base+'/suite-state')).draft;
 await editor.click('#suite-dialogue-components');
 await editor.click('#project-dialogue-submit');
 const second=await waitForTask(f,2);
 assert.equal(second.task.status,'failed');
 assert.equal(second.task.validation.status,'invalid');
 assert.equal(second.task.response.id,'suite-response-2');
 assert.match(second.task.response.rawText,/范围外的商店页/);
 await editor.click('#project-dialogue-back');
 await editor.click('#suite-back');
 assert.equal(editor.$('#project-dialogue').hidden,false);
 assert.match(editor.$('#project-dialogue-history').children[1].children[1].textContent,/未完成/);
 const restarted=await f.reopen();
 assert.equal((await restarted.api(f.base+'/suite-state')).draft.digest,partial.digest);
 const saved=(await restarted.api(f.base+'/project-dialogue')).tasks[1];
 assert.equal(saved.status,'failed');
 assert.deepEqual(saved.response,second.task.response);
 assert.equal(f.requests.length,2);
 assert.equal(f.production.length,0);
});
