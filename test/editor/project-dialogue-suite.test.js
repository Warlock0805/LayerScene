import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t, respond, {allowProduction=false}={}) {
 const formal=await formalStyleFixture(t);
 const {version:style}=await formal.service.finalizeStyle(formal.id,formal.input);
 const privateDirectory=await mkdtemp(join(tmpdir(),'layerscene-suite-subscription-'));
 t.after(()=>rm(privateDirectory,{recursive:true,force:true,maxRetries:5,retryDelay:25}));
 const requests=[],production=[];
 const remote=controlledSubscription({async responses(_,options){
  const body=JSON.parse(options.body),input=JSON.parse(body.input.at(-1).content);
  requests.push(input);
  const text=JSON.stringify(await respond(input));
  return new Response('data: '+JSON.stringify({type:'response.completed',response:{
   id:'suite-response-'+requests.length,status:'completed',
   output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]
  }})+'\n\n',{headers:{'content-type':'text/event-stream'}});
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
 await server.api('/api/subscription/authorize',{});
 assert.equal((await remote.callback()).status,200);
 await server.api('/api/subscription/check',{});
 return {...formal,...server,base,style,requests,production,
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
  if(task&&['completed','failed','blocked','limited','save-failed'].includes(task.status))return {task,...state};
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

async function confirmedTwoPages(editor) {
 await setInput(editor,'#suite-pages','签到奖励 | 360×640\n补签记录 | 360×640');
 await editor.click('#suite-save-scope');
 assert.equal(editor.$('#suite-dialogue-components').disabled,true);
 await editor.click('#suite-confirm-scope');
}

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
 assert.deepEqual(plan.dependencies,[{resourceKey:'new:reward-icon',requires:['version:'+f.binding.versionId],reason:'先确认底板的视觉间距'}]);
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

test('工程对话可设置整套范围并回看局部成功，范围外返回失败后保留原清单',async t=>{
 let calls=0;
 const f=await fixture(t,input=>{
  const plan=componentPlan(input);
  if(++calls===1)plan.mapping[1].versionId='错误素材版本';
  else plan.pages.push({...plan.pages[1],pageId:'范围外的商店页'});
  return plan;
 });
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
 assert.match(second.task.response.rawText,/范围外的商店页/);
 await editor.click('#project-dialogue-back');
 await editor.click('#suite-back');
 assert.equal(editor.$('#project-dialogue').hidden,false);
 assert.match(editor.$('#project-dialogue-history').children[1].children[1].textContent,/未完成/);
 const restarted=await f.reopen();
 assert.equal((await restarted.api(f.base+'/suite-state')).draft.digest,partial.digest);
 assert.equal((await restarted.api(f.base+'/project-dialogue')).tasks[1].status,'failed');
 assert.equal(f.requests.length,2);
 assert.equal(f.production.length,0);
});
