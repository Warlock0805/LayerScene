import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {requestDialogueAnalysis} from '../../src/editor/dialogue-responses.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';

const plan = {
 layout:['标题居中，领取按钮与说明间留出安全距离。'],
 style:{palette:'青绿主色，暖金突出奖励。',shape:'圆角边框。',material:'木纹底板。',effects:'弱投影。'},
 productionRequirements:['按钮与文案分别制作，文字保持可编辑。'],
 questions:[]
};

function completed(result=plan, headers={'content-type':'text/event-stream'}) {
 const response={id:'resp_layout',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]};
 const body=new TextEncoder().encode('event: response.completed\r\ndata: '+JSON.stringify({type:'response.completed',response})+'\r\n\r\n');
 return new Response(body,{headers});
}

test('缺少媒体类型时，布局规划只有冻结的结构与风格图片范围才能确认事件流',async t=>{
 const structure={kind:'reference',id:'structure-reference',sha256:'a'.repeat(64)};
 const structureImage={...structure,imageIndex:1,role:'structure'};
 const styleImage={imageIndex:1,role:'style',kind:'reference',id:'style-reference',sha256:'b'.repeat(64)};
 const cases=[
  ['只有风格图片',structure,[styleImage]],
  ['结构原图类型不符',structure,[{...structureImage,kind:'asset'}]],
  ['结构原图标识不符',structure,[{...structureImage,id:'other-reference'}]],
  ['结构原图摘要不符',structure,[{...structureImage,sha256:'b'.repeat(64)}]],
  ['图层结构夹带结构图片',{kind:'page',id:'page'},[structureImage]],
  ['结构原图后夹带其他用途图片',structure,[structureImage,{...styleImage,imageIndex:2,role:'structure'}]]
 ];
 for(const [label,structure,manifest] of cases){
  await t.test(label,async()=>{
   const response=await requestDialogueAnalysis(()=>completed(plan,{}),{model:'test-model',accessToken:'test-token'},
    {kind:'layout-style-planning',id:'invalid-frozen-layout',context:{projectId:'project'},input:{text:'规划当前界面'},planning:{structure,images:manifest}},
    {images:manifest.map(()=>'data:image/png;base64,AA==')});
   assert.equal(response.status,'unknown');
   assert.deepEqual(response.diagnostic,{reason:'unexpected-media-type',httpStatus:200,mediaType:'missing'});
  });
 }
});

async function planningFixture(t, source, respond=()=>completed()) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-layout-dialogue-'));
 const sent=[],servers=new Set();
 let productionCalls=0;
 const subscription=controlledSubscription({responses:(_,request)=>{
  const body=JSON.parse(request.body);
  sent.push(body);
  return respond(body);
 }});
 async function start() {
  const {origin,server}=await startTestServer(()=>createEditorServer({
   service:new ProjectService(source?.root??join(root,'projects')),
   codex:{transport:{async submit(){productionCalls++;throw new Error('布局规划不得派发制作');}}},
   subscriptionOptions:{...subscription.options,privateDirectory:join(root,'private')}
  }));
  servers.add(server);
  const token=/name="editor-token" content="([^"]+)"/.exec(await (await fetch(origin)).text())[1];
  const request=(path,body)=>fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  async function api(path,body) {
   const response=await request(path,body);
   assert.ok(response.ok,await response.clone().text());
   return response.json();
  }
  return {origin,request,api,async close(){
   server.closeAllConnections();
   await new Promise(resolve=>server.close(resolve));
   servers.delete(server);
  }};
 }
 t.after(async()=>{
  for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:25});
 });
 const first=await start();
 const project=source?await first.api('/api/projects/'+source.id+'/open',{}):await first.api('/api/projects',{name:'活动界面',width:360,height:640});
 await first.api('/api/subscription/authorize',{addAccount:true});
 assert.equal((await subscription.callback()).status,200);
 await first.api('/api/subscription/check',{});
 const path='/api/projects/'+project.id;
 return {...first,start,project,path,dialogue:path+'/project-dialogue',sent,productionCalls:()=>productionCalls};
}

async function openPlanning(t,origin,projectId) {
 const page=await openEditorPage({origin,projectId});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#visual-button');
 assert.equal(page.$('#visual-drafts').hidden,false);
 assert.ok(page.$('#visual-project-dialogue'),'界面设计应提供布局与风格建议入口');
 await page.click('#visual-project-dialogue');
 assert.equal(page.$('#project-dialogue').hidden,false);
 return page;
}

async function waitFor(api,path,predicate) {
 let state;
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  state=await api(path);
  if(predicate(state))return state;
  await delay(20);
 }
 assert.fail('布局与风格分析未进入预期状态 '+JSON.stringify(state?.tasks.map(({status,message,response})=>({status,message,response}))));
}

function shownText(node) {
 return node.hidden?'':[node.textContent,...node.children.map(shownText)].join(' ');
}

test('从界面设计核对结构原图、正式风格与保留内容，保存无媒体类型事件流中的建议后返回并重开',async t=>{
 const source=await formalStyleFixture(t);
 const formal=await source.service.finalizeStyle(source.id,source.input);
 const f=await planningFixture(t,source,()=>completed(plan,{}));
 const structurePng=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 const uploaded=await f.api(f.path+'/references',{pageId:source.pageId,role:'structure',name:'签到结构.png',png:structurePng.toString('base64')});
 const structure=uploaded.referencePlanning.references.at(-1);
 const canvas=uploaded.pages;
 const page=await openPlanning(t,f.origin,source.id);
 assert.match(shownText(page.$('#project-dialogue-layout-controls')),/结构参考.*签到结构\.png.*保留内容/s);
 assert.match(shownText(page.$('#project-dialogue-reference-options')),/风格依据.*海岛风格.*第 1 版/);
 assert.equal(page.$('#project-dialogue-reference-component-'+source.binding.versionId).checked,true);
 page.$('#project-dialogue-layout-preserve').value='保留领取入口和奖励金额';
 page.$('#project-dialogue-input').value='优化竖屏签到的视觉动线。';
 await page.click('#project-dialogue-submit');
 assert.equal(page.$('#project-dialogue-feedback').textContent,'');
 const state=await waitFor(f.api,f.dialogue,s=>['completed','failed','unknown'].includes(s.tasks[0]?.status));
 await page.poll();
 const [task]=state.tasks,[revision]=state.revisions;
 assert.equal(task.status,'completed',JSON.stringify(task.response.diagnostic));
 assert.equal(task.response.id,'resp_layout');
 assert.deepEqual(task.response.diagnostic,{reason:'missing-media-type',httpStatus:200,mediaType:'missing'});
 assert.equal(task.validation.status,'valid');
 assert.equal(task.saveStatus,'saved');
 assert.equal(task.kind,'layout-style-planning');
 assert.deepEqual(revision.result,plan);
 assert.equal(revision.context.interfaceVersionId,structure.id);
 assert.deepEqual(task.planning.preserve,['保留领取入口和奖励金额']);
 assert.equal(task.planning.structure.id,structure.id);
 assert.deepEqual(task.references.map(item=>item.id),[formal.version.id,source.binding.versionId]);
 const sent=f.sent[0].input[1].content;
 const actual=JSON.parse(sent[0].text);
 assert.deepEqual(actual.planning,task.planning);
 assert.deepEqual(actual.references,task.references);
 assert.deepEqual(actual.planning.images.map(image=>[image.imageIndex,image.role,image.sha256]),[[1,'structure',structure.sha256],[2,'style',source.reference.sha256]]);
 assert.deepEqual(sent.slice(1).map(image=>[image.type,image.image_url]),[
  ['input_image','data:image/png;base64,'+structurePng.toString('base64')],['input_image','data:image/png;base64,'+source.png.toString('base64')]]);
 assert.match(shownText(page.$('#project-dialogue-history')),/布局建议.*视觉规范.*制作要求/s);
 await page.click('#project-dialogue-edit-'+revision.id);
 page.$('#project-dialogue-layout-edit-layout').value='将奖励说明放在领取按钮的上方。';
 await page.click('#project-dialogue-save-revision');
 const revised=(await f.api(f.dialogue)).revisions.at(-1);
 assert.equal(revised.parentRevisionId,revision.id);
 assert.deepEqual(revised.result.layout,['将奖励说明放在领取按钮的上方。']);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#visual-drafts').hidden,false);
 assert.equal(page.$('#project-dialogue').hidden,true);
 await page.click('#visual-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.deepEqual((await f.api(f.path)).pages,canvas);
 await f.api(f.path+'/save',{});
 await f.close();
 const reopened=await f.start();
 const reopenedPage=await openPlanning(t,reopened.origin,source.id);
 assert.match(shownText(reopenedPage.$('#project-dialogue-history')),/签到结构\.png.*将奖励说明放在领取按钮的上方/s);
 const saved=await reopened.api(f.dialogue);
 assert.deepEqual(saved.tasks,[task]);
 assert.deepEqual(saved.revisions,[revision,revised]);
 assert.deepEqual(Buffer.from(await (await reopened.request(f.path+'/references/'+structure.id)).arrayBuffer()),structurePng);
 const original=(await reopened.api(f.dialogue,{...task.input,operationId:task.id,kind:task.kind})).task;
 assert.deepEqual(original,task);
 assert.equal(f.sent.length,1);
 assert.equal(f.productionCalls(),0);
});

test('缺失结构原图或风格方向时给出可恢复反馈，所选模型拒绝图片时保留原任务',async t=>{
 const f=await planningFixture(t,null,()=>Response.json({error:{code:'subscription_sharing_unsupported_capability',param:'input'}},{status:400}));
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await f.api(f.path+'/references',{pageId:f.project.pages[0].id,role:'structure',name:'已选结构.png',png:png.toString('base64')});
 const image=uploaded.referencePlanning.references.at(-1);
 const page=await openPlanning(t,f.origin,f.project.id);
 page.$('#project-dialogue-input').value='整理标题和正文的视觉关系。';
 await page.click('#project-dialogue-submit');
 assert.match(page.$('#project-dialogue-feedback').textContent,/请选择风格版本或风格参考图/);
 assert.equal(f.sent.length,0);
 await rm(image.path);
 page.$('#project-dialogue-layout-direction').value='采用蓝白和简洁的无衬线风格。';
 await page.click('#project-dialogue-submit');
 assert.match(page.$('#project-dialogue-feedback').textContent,/结构依据.*已选结构\.png.*缺失/);
 assert.deepEqual((await f.api(f.dialogue)).tasks,[]);
 assert.equal(f.sent.length,0);

 const restored=await f.api(f.path+'/references',{pageId:f.project.pages[0].id,role:'structure',name:'恢复的结构.png',png:png.toString('base64')});
 await page.click('#project-dialogue-back');
 await page.click('#visual-project-dialogue');
 const options=page.$('#project-dialogue-layout-structure-list');
 const restoredId=restored.referencePlanning.references.at(-1).id;
 const restoredOption=options.querySelectorAll('button').find(option=>option.value.includes(restoredId));
 await page.click('#project-dialogue-layout-structure');await page.click('#'+restoredOption.id);
 await page.click('#project-dialogue-submit');
 const state=await waitFor(f.api,f.dialogue,s=>s.tasks[0]?.status==='failed');
 await page.poll();
 assert.equal(state.tasks[0].response.code,'subscription_sharing_unsupported_capability');
 assert.match(shownText(page.$('#project-dialogue-history')),/未接受本轮图片输入/);
 assert.equal(state.revisions.length,0);
 assert.equal(f.sent.length,1);
 assert.equal(f.productionCalls(),0);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#visual-drafts').hidden,false);
 assert.deepEqual((await f.api(f.path)).pages,restored.pages);
});

test('重开后继续原布局规划，用当前图层和冻结风格图保存无媒体类型事件流中的建议',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const f=await planningFixture(t,null,body=>body.input[1].content instanceof Array?completed(plan,{}):pending);
 await f.api(f.path+'/text',{content:'每日签到'});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await f.api(f.path+'/references',{pageId:f.project.pages[0].id,role:'style',name:'签到风格.png',png:png.toString('base64')});
 const {context,layoutPlanningOptions}=await f.api(f.dialogue);
 const target={pageId:context.pageId,expectedPageDigest:context.pageDigest};
 await f.api(f.dialogue,{...target,operationId:'prior-layout-analysis',text:'先整理签到说明。'});
 await waitFor(f.api,f.dialogue,state=>state.tasks[0]?.status==='running');
 const {task:original}=await f.api(f.dialogue,{...target,operationId:'original-layout-analysis',kind:'layout-style-planning',text:'调整签到页面的奖励布局。',
  planning:{structure:layoutPlanningOptions.structure.find(option=>option.kind==='page'),styleImage:layoutPlanningOptions.styleImages[0],preserve:[],styleDirection:''}});
 await f.api(f.path+'/task-control',{stage:'dialogue-analysis',requestId:original.id,action:'pause',operationId:'pause-layout-analysis'});
 release(completed({advice:['在标题下显示签到说明。'],questions:[]}));
 await waitFor(f.api,f.dialogue,state=>state.tasks[0]?.status==='completed');
 await f.api(f.path+'/save',{});
 await f.close();

 const reopened=await f.start();
 const page=await openPlanning(t,reopened.origin,f.project.id);
 const before=await reopened.api(f.dialogue);
 assert.equal(before.tasks[1].status,'paused');
 assert.equal(before.tasks[1].usageStatus,'not-dispatched');
 assert.equal(f.sent.length,1);
 await page.click('#project-dialogue-resume-'+original.id);
 const state=await waitFor(reopened.api,f.dialogue,state=>['completed','failed','unknown'].includes(state.tasks[1]?.status));
 const task=state.tasks[1];
 assert.equal(task.status,'completed');
 assert.equal(task.id,original.id);
 assert.deepEqual(task.planning,original.planning);
 assert.deepEqual(task.response.diagnostic,{reason:'missing-media-type',httpStatus:200,mediaType:'missing'});
 assert.deepEqual(state.revisions.at(-1).result,plan);
 assert.equal(f.sent.length,2);
 assert.deepEqual(task.planning.images.map(image=>[image.imageIndex,image.role]),[[1,'style']]);
 assert.equal(f.sent[1].input[1].content[1].image_url,'data:image/png;base64,'+png.toString('base64'));
 assert.equal(f.productionCalls(),0);
});

test('从方案继续讨论时保留来源，迟到结果和格式异常各自保全',async t=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const invalidPlan={layout:['缺少制作要求和视觉规范']};
 let requests=0;
 const f=await planningFixture(t,null,()=>{
  requests++;
  if(requests===2)return pending;
  if(requests===3)return completed(invalidPlan);
  if(requests===4)return completed(invalidPlan,{});
  return completed(plan,{});
 });
 const current=await f.api(f.path+'/text',{content:'每日签到'});
 const page=await openPlanning(t,f.origin,f.project.id);
 page.$('#project-dialogue-layout-preserve').value='保留每日签到标题';
 page.$('#project-dialogue-layout-direction').value='青绿与暖金，圆角木纹。';
 page.$('#project-dialogue-input').value='调整现有分层界面的间距。';
 await page.click('#project-dialogue-submit');
 assert.equal(page.$('#project-dialogue-feedback').textContent,'');
 const state=await waitFor(f.api,f.dialogue,s=>s.tasks[0]?.status==='completed');
 await page.poll();
 const original=state.revisions[0];
 assert.deepEqual(original.result,plan);
 assert.deepEqual(state.tasks[0].response.diagnostic,{reason:'missing-media-type',httpStatus:200,mediaType:'missing'});
 assert.deepEqual(state.tasks[0].planning.images,[]);
 assert.equal(state.tasks[0].planning.structure.kind,'page');
 assert.equal(typeof f.sent[0].input[1].content,'string');
 await page.click('#project-dialogue-follow-'+original.id);
 page.$('#project-dialogue-input').value='再给出更紧凑的布局。';
 await page.click('#project-dialogue-submit');
 await waitFor(f.api,f.dialogue,s=>s.tasks[1]?.status==='running');
 await page.click('#project-dialogue-edit-'+original.id);
 page.$('#project-dialogue-layout-edit-layout').value='以人工核对后的单列布局为准。';
 await page.click('#project-dialogue-save-revision');
 const manual=(await f.api(f.dialogue)).revisions.at(-1);
 release(completed({...plan,layout:['旧方案下的双列布局。']}));
 const late=await waitFor(f.api,f.dialogue,s=>s.tasks[1]?.status==='completed');
 assert.equal(late.tasks[1].sourceRevision.id,original.id);
 assert.deepEqual(late.tasks[1].planning.preserve,['保留每日签到标题']);
 assert.equal(late.heads[original.lineageId],manual.id);
 assert.deepEqual(late.revisions.at(-1).result.layout,['旧方案下的双列布局。']);
 await page.poll();
 assert.match(shownText(page.$('#project-dialogue-history')),/原分析结果已保存为历史版本/);
 await page.click('#project-dialogue-follow-'+manual.id);
 page.$('#project-dialogue-input').value='核对新版制作要求。';
 await page.click('#project-dialogue-submit');
 const invalid=await waitFor(f.api,f.dialogue,s=>s.tasks[2]?.status==='failed');
 await page.poll();
 assert.equal(invalid.tasks[2].validation.status,'invalid');
 assert.match(shownText(page.$('#project-dialogue-history')),/返回格式未通过校验.*缺少制作要求和视觉规范/s);
 assert.equal(invalid.heads[original.lineageId],manual.id);

 await page.click('#project-dialogue-follow-'+manual.id);
 page.$('#project-dialogue-input').value='检查该方案是否仍需补充制作要求。';
 await page.click('#project-dialogue-submit');
 const preserved=await waitFor(f.api,f.dialogue,s=>['completed','failed','unknown'].includes(s.tasks[3]?.status));
 const failed=preserved.tasks[3];
 assert.equal(failed.status,'failed');
 assert.equal(failed.validation.status,'invalid');
 assert.equal(failed.saveStatus,'saved');
 assert.equal(failed.response.status,'completed');
 assert.equal(failed.response.rawText,JSON.stringify(invalidPlan));
 assert.deepEqual(failed.response.diagnostic,{reason:'missing-media-type',httpStatus:200,mediaType:'missing'});
 assert.equal(failed.sourceRevision.id,manual.id);
 assert.deepEqual(preserved.revisions,invalid.revisions);
 assert.deepEqual(preserved.heads,invalid.heads);
 await page.poll();
 assert.match(shownText(page.$('#project-dialogue-history')),/返回格式未通过校验.*响应缺少媒体类型.*缺少制作要求和视觉规范/s);
 assert.deepEqual((await f.api(f.path)).pages,current.pages);
 assert.equal(f.sent.length,4);
 assert.equal(f.productionCalls(),0);
});
