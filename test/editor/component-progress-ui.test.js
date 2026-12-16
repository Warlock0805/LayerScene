import test from 'node:test';
import assert from 'node:assert/strict';
import {openEditorPage} from '../../test-support/editor-page.js';
import {createComponentProgress,projectedBatchProgress,projectedCanvasProgress} from '../../public/editor/component-production-progress.js';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {createEditorServer} from '../../src/editor/server.js';
import {canvasWorkflowVersion} from '../../src/editor/component-runtime.js';

async function progressFixture(t,base){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-ui-progress-')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 let edge;
 t.after(async()=>{
  await edge?.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:200});
 });
 edge=await openIsolatedEdge(t,root);
 if(!edge)return {};
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function post(path,body){
  const response=await fetch(origin+base+path,{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':token},
   body:JSON.stringify(body)});
  const data=await response.json();
  assert.equal(response.status,200,data.error);
  return data;
 }
 const filePath=join(root,'签到.png'),listPath=join(root,'签到(组件列表).md'),outputDirectory=join(root,'签到切图');
 const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
 await writeFile(filePath,solidPng(80,60));
 await writeFile(listPath,list);
 return {origin,edge,post,root,filePath,listPath,list,outputDirectory};
}

test('工作台自动显示暂跳过和计数，核对统计不重发原调用',browserTestOptions,async t=>{
 const {origin,edge,post,root,filePath,listPath,list}=await progressFixture(t,'/api/batch-workbench');
 if(!edge)return;
 const batch=await post('',{operationId:randomUUID(),files:[{filePath}],workingDirectory:root});
 const item=batch.items[0],resume='/'+batch.id+'/resume';
 const {entries:[entry]}=await post(resume,{action:'register',kind:'list',itemId:item.id,filePath:listPath,
  sha256:createHash('sha256').update(list).digest('hex'),sourceSha256:item.version.sha256,
  observations:[{componentId:'C01',referenceBBox:[4,3,34,25],evidence:'受控夹具的原图区域',status:'observed',observationMethod:'actual-image-review'}]});
 const {entries:[approved]}=await post(resume,{action:'confirm-review',entryId:entry.id,sha256:entry.artifact.sha256,
  sourceSha256:entry.basis.sha256,reviewVersion:entry.review.version,componentIds:['C01'],intent:'production',callLimit:1,
  attemptPolicy:'stop-on-first-failure'});
 const operate=(action,body)=>post('/'+batch.id+'/production/'+action,{listEntryId:entry.id,approvalId:approved.review.approval.id,...body});
 await operate('dispatch');await operate('claim');
 await operate('initialize',{specs:[{componentId:'C01',effectsKind:'none',
  visualSpec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(k=>[k,'受控图像证据 · '+k])),
  fallback:{background:'black',reason:'浅色边框在黑底清晰'}}]});
 const progress='document.querySelector("#batch-component-progress")';
 await edge.call('Page.navigate',{url:origin+'/batch-workbench?batchId='+batch.id+'&resumeEntryId='+entry.id});
 await edge.wait(progress+'?.innerText.includes("已预留 0 / 1")',600);
 const {step}=await operate('advance');
 await operate('defer-infrastructure',{arguments:{component_id:'C01',phase:'direct',attempt_id:step.prepared.attempt_id,
  kind:'service_error',observed_error:'503'}});
 await edge.wait(progress+'?.innerText.includes("暂跳过 1")',700);
 assert.match(await edge.evaluate(progress+'.innerText'),/连续异常 1 \/ 5/);
 await edge.evaluate(progress+'.querySelector("summary").click()');
 await edge.wait(progress+'.innerText.includes("预留 1 次")',450);
 assert.match(await edge.evaluate(progress+'.innerText'),/结果未知 1 次/);
});

test('组件观察自动接收原账本合格 PNG，消耗按需展示，关闭重开沿用一次预留',browserTestOptions,async t=>{
 const {origin,edge,post,root,filePath,listPath,list,outputDirectory}=await progressFixture(t,'/api/canvas/');
 if(!edge)return;
 const {projectId,pageId}=await post('single-image',{filePath,createProject:true,operationId:randomUUID()});
 const prepared=await post('component-observation/prepare',{projectId,pageId});
 const {revisionId}=await post('component-observation/publish',{target:prepared.target,listPath,
  listSha256:createHash('sha256').update(list).digest('hex'),
  observations:[{componentId:'C01',referenceBBox:[4,3,34,25],includes:'连续边框',excludes:'数字',
   evidence:'受控夹具的原图区域',status:'observed',observationMethod:'actual-image-review'}]});
 const sourceVersionId=prepared.target.sourceVersionId;
 const url=new URL(origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId,componentSource:sourceVersionId,componentRevision:revisionId,componentId:'C01'});
 await edge.call('Page.navigate',{url:url.href});
 await edge.wait('document.querySelector("#canvas-observation-member-C01")?.checked',600);
 await edge.evaluate(`(async()=>{
  const select=document.querySelector('#canvas-observation-intent');
  select.value='production';await select.onchange();
  document.querySelector('#canvas-observation-confirm').click();
 })()`);
 await edge.wait('document.querySelector("#canvas-observation-approvals button")',600);
 const command=await edge.evaluate(`(async()=>{
  let text='';
  Object.defineProperty(navigator,'clipboard',{value:{writeText:value=>{text=value;}}});
  await document.querySelector('#canvas-observation-approvals button').onclick();
  return text;
 })()`);
 assert.match(command,/我授权委派图片级子代理.*handoff.*每次 alpha/);
 const componentApproval=new URL(command.match(/https?:\/\/\S+/)[0]).searchParams.get('componentApproval');
 const {target,approval}=await post('component-production/prepare',{projectId,pageId,sourceVersionId,componentRevision:revisionId,componentApproval});
 assert.equal(componentApproval,approval.id);
 const script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 const skill=fileURLToPath(new URL('../../resources/component-workflow/'+canvasWorkflowVersion+'/',import.meta.url));
 const run=action=>promisify(execFile)(process.env.LAYERSCENE_PYTHON??'python',
  ['-B','-X','utf8',script,skill,action,root,filePath,target.listPath,outputDirectory,JSON.stringify(approval)],{windowsHide:true});
 await run('initialize-approved');
 await post('component-production/start',{target,outputDirectory});
 const progress='document.querySelector("#canvas-component-progress")',png=progress+'.querySelector(".component-progress-latest img")';
 await edge.wait(progress+'?.innerText.includes("已预留 0 / 1")',600);
 for(const action of ['reserve','interrupt-save','accept','approve'])await run(action);
 await edge.wait(png+'?.naturalWidth > 0',900);
 assert.match(await edge.evaluate(progress+'.innerText'),/合格 1 \/ 1.*待制作 0/);
 await edge.evaluate(progress+'.querySelector("summary").click()');
 await edge.wait(progress+'.innerText.includes("可证实调用 未知")',450);
 assert.match(await edge.evaluate(progress+'.innerText'),/已收回执 1 次/);
 await edge.evaluate('document.querySelector("#canvas-observation-close").click()');
 await edge.wait('!document.querySelector("#canvas-observation-close").getClientRects().length');
 await edge.call('Page.navigate',{url:url.href});
 await edge.wait(progress+'?.innerText.includes("已预留 1 / 1")',600);
 await edge.wait(png+'?.naturalWidth > 0',600);
});

test('批次只计当前授权的预留与合格 PNG，跳过项独立保留',()=>{
 const state=projectedBatchProgress({listEntryId:'list',request:{approvalId:'current'},
  approval:{componentIds:['C12','C17','C25']},originalCalls:{reserved:3,limit:4,skippedComponentIds:['C17'],
   nextComponentId:'C25',nextPhase:'alpha'},members:[
   {id:'C12',name:'确认',artifacts:[{kind:'qualified',requestId:'current'}],decisions:[]},
   {id:'C17',name:'装备',artifacts:[{kind:'qualified',requestId:'old'}],decisions:[],status:'failed'},
   {id:'C25',name:'消息',artifacts:[],decisions:[]},
   {id:'C30',name:'范围外',artifacts:[],decisions:[],status:'failed'}]});
 assert.equal(state.total,3);
 assert.equal(state.qualified,1);
 assert.equal(state.failed,0);
 assert.equal(state.skipped,1);
 assert.equal(state.current,'C25 消息');
});

test('同源多个制作任务独立展示，延迟统计不能覆盖新任务，未知用量不按额度推算',async t=>{
 const page=await openEditorPage({origin:'data:text/html,<meta name="editor-token" content="local-test"><div id="progress"></div>',modules:[]});
 const old=globalThis.document;
 globalThis.document=page.document;
 t.after(()=>{page.dispose();if(old)globalThis.document=old;else delete globalThis.document;});
 const root=page.$('#progress');
 const calls=[];
 let unblock;
 const delayed=new Promise(resolve=>{unblock=resolve;});
 const results={reserved:1,actual:null,actualLowerBound:0,receipts:1,unknown:0,qualified:1,
  coverage:'unknown',tokens:{input:null,output:null,total:null},reason:'未取得完整计量'};
 const render=createComponentProgress(root,async id=>{
  calls.push(id);
  return id==='attempt-1'?delayed:results;
 });
 const progress=id=>projectedCanvasProgress({requestId:id,target:{listVersion:3},
  members:[{componentId:'C22',stageComponentId:'C01',status:'qualified',row:{name:'装备'}}],
  summary:{reserved_calls:1,call_limit:2,call_evidence:{recorded_return_receipts:1}},
  latestQualified:{componentId:'C22',name:'装备',imageUrl:'/api/'+id}});
 const tasks=['attempt-1','attempt-2'].map(progress);
 render(tasks);
 const image=root.querySelector('img');
 render(tasks);
 assert.equal(root.querySelector('img'),image);
 assert.equal(image.src,'/api/attempt-1');
 assert.deepEqual(calls,[]);
 const detail=root.querySelector('details');
 detail.open=true;
 const pending=detail.ontoggle();
 const choice=root.querySelector('select');
 choice.value='attempt-2';choice.onchange();
 const contents=node=>[node.textContent,...node.children.map(contents)].join(' ');
 await page.waitFor(()=>contents(detail).includes('未取得完整计量'));
 unblock({...results,reason:'上个任务'});
 await pending;
 assert.equal(root.querySelector('img').src,'/api/attempt-2');
 assert.match(contents(detail),/可证实调用 未知/);
 assert.doesNotMatch(contents(detail),/上个任务/);
 assert.deepEqual(calls,['attempt-1','attempt-2']);
 render([]);
 assert.equal(root.hidden,true);
});
