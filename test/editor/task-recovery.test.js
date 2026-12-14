import {fixtureProductionReview} from '../../test-support/production-review.js';
import { comparisonReview, controlledCanvasReview } from '../../test-support/visual-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,rmdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {startTestServer} from '../../test-support/test-server.js';
import {createHash} from 'node:crypto';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createPendingDrafts} from '../../src/editor/pending-drafts.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
const content=n=>[n.textContent,...n.children.map(content)].join(' ');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-task-recovery-')),envelopes=[];let server,origin,token;
 const close=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 async function start(){({server,origin}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}})));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const project=(await call('/api/projects',{name:'中断恢复',width:512,height:512})).value,base=`/api/projects/${project.id}`;
 async function visual(){let p=(await call(base+'/visual-input',{width:512,height:512,functions:'奖励底板及领取按钮',visualRequirements:'暖色木质'})).value;p=(await call(base+'/approve-visual',{inputDigest:p.visualDrafts.input.digest,scope:'一份整体视觉稿',maxCalls:1,stopCondition:'取得返回停止；未知核对原调用',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控外部图片返回'})).value;const binding=(await call('/api/visual-codex/binding')).value;const payload={requestId:'recovery-visual',targetThreadId:binding.targetThreadId,text:'生成已确认整体视觉稿',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals[0].id}};assert.equal((await call('/api/visual-codex/requests',payload,{'x-layerscene-session':binding.sessionToken})).status,202);await new Promise(r=>setImmediate(r));await call('/api/visual-codex/requests/'+payload.requestId,undefined,{'x-layerscene-session':binding.sessionToken});return {envelope:envelopes.at(-1),payload};}
 const callback=(e,status,result,extra={})=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控原图片返回',source:{host:'controlled',interface:'test',responseId:e.requestId}}:{}),...extra},{authorization:`Bearer ${e.callback.token}`});
 return {call,base,envelopes,visual,callback,directory:join(root,project.id),async seed(patch){const p=(await call(base)).value;Object.assign(p,patch);await writeFile(join(root,project.id,'project.json'),JSON.stringify(p));return call(base+'/open',{});},get origin(){return origin;},source:async path=>{const r=await fetch(origin+path);return {status:r.status,text:await r.text()};},restart:async()=>{await close();await start();await call(base+'/open',{});}};
}

test('单图生图在上传并填写需求后一次点击，把同一返回保存为画布图层',async t=>{
 const f=await fixture(t),p=(await f.call(f.base)).value,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});
 t.after(()=>page.dispose());
 const upload=page.$('#page-source-file');upload.files=[{name:'奖励页.png',size:png.length,png:png.toString('base64')}];
 await upload.onchange();await page.idle();
 const before=(await f.call(f.base)).value;
 await page.click('#visual-button');
 assert.equal(page.$('#visual-steps').hidden,true);
 assert.equal(page.$('#visual-generate-one').hidden,false);
 assert.equal(page.$('#visual-save-input').hidden,true);
 page.$('#visual-requirements').value='暖色木质，保留原图布局';
 await page.click('#visual-generate-one');
 assert.equal(page.$('#visual-steps').hidden,true);
 assert.equal(page.$('#visual-execution-step').querySelector('h2').textContent,'生图结果');
 assert.equal(page.$('#visual-version-tools').hidden,true);
 assert.equal(page.$('#visual-submit').hidden,true);
 assert.match(page.$('#visual-original-status').textContent,/生图请求已提交，正在排队。关键项核对通过后会自动放入画布/);
 assert.equal(page.$('#visual-result-hint').hidden,true);
 assert.equal(f.envelopes.length,1,page.$('#visual-status')?.textContent);
 const [e]=f.envelopes,c=e.context;
 assert.equal(c.approval.canvasLayer,true);
 assert.equal(c.approval.maxCalls,5);
 assert.ok(c.input.structureReferenceId);
 assert.equal((await f.callback(e,'running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters})).status,200);
 const raw=JSON.stringify({image:png.toString('base64')});
 await writeFile(c.storage.rawResultPath,raw);
 const result={projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'base64',sha256:hash(png)},canvasReview:controlledCanvasReview(c,hash(png))};
 const asset=join(f.directory,'assets',c.interfaceVersionId+'.png');
 await mkdir(asset,{recursive:true});
 const first=await f.callback(e,'completed',result);
 assert.equal(first.status,500,JSON.stringify(first.value));
 await page.poll();
 assert.equal(page.$('#visual-original-save').hidden,false);
 await rmdir(asset);
 await page.click('#visual-original-save');
 assert.match(page.$('#visual-original-status').textContent,/已作为新图层放入画布/);
 await page.click('#visual-edit-requirements');
 assert.equal(page.$('#visual-requirements').value,'暖色木质，保留原图布局');
 await page.click('#visual-view-progress');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 await page.click('#visual-compare-versions');
 assert.equal(page.$('#visual-steps').hidden,false);
 assert.equal(page.$('#visual-version-tools').hidden,false);
 await page.click('#visual-return-quick');
 assert.equal(page.$('#visual-steps').hidden,true);
 assert.equal((await f.callback(e,'completed',result)).status,200);
 await page.poll();
 await page.click('#visual-back');
 assert.ok(page.$('#stage').children.some(layer=>layer.children.some(image=>image.src===f.base+'/assets/'+c.interfaceVersionId)));
 const assetResponse=await fetch(f.origin+f.base+'/assets/'+c.interfaceVersionId,{headers:{'x-layerscene-token':(await(await fetch(f.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]}});
 assert.deepEqual(Buffer.from(await assetResponse.arrayBuffer()),png);
 await f.restart();
 const after=(await f.call(f.base)).value;
 assert.equal(after.visualDrafts.candidates.length,1);
 const placed=after.visualDrafts.candidates[0].canvasPlacement;
 assert.equal(placed.pageId,c.pageId);
 assert.equal(after.pages[0].instances.length,before.pages[0].instances.length+1);
 assert.deepEqual(after.pages[0].instances.slice(0,-1),before.pages[0].instances);
 assert.equal(after.pages[0].instances.at(-1).versionId,placed.versionId);
 assert.deepEqual(after.references,before.references);
 assert.equal((await f.call(f.base+'/task-recovery')).value.tasks.find(t=>t.requestId===e.requestId).state,'completed');
 assert.equal(f.envelopes.length,1);
});

test('界面任务摘要关联原草稿和视觉请求，重开保持同一批次并从摘要返回原任务',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),p=(await f.call(f.base)).value;
 const saved=await f.call(f.base+'/pending-drafts',{id:'original-visual-draft',operation:{path:'/api/visual-codex/requests',input:{requestId:e.requestId,text:'奖励页整体视觉稿',context:{projectId:p.id,pageId:e.context.pageId,approvalId:e.context.approvalId}}}});assert.equal(saved.status,200);
 const before=(await f.call(f.base+'/task-recovery')).value,summary=before.summaries.find(s=>s.requestIds.includes(e.requestId));
 assert.equal(summary.pageName,p.pages[0].name);assert.equal(summary.drafts[0].id,'original-visual-draft');assert.equal(summary.nextAction.requestId,e.requestId);assert.equal(summary.nextAction.kind,'check_original_request');assert.equal(summary.budget.remainingCalls,1);
 await f.restart();const after=(await f.call(f.base+'/task-recovery')).value.summaries.find(s=>s.requestIds.includes(e.requestId));assert.equal(after.batchId,summary.batchId);assert.equal(after.nextAction.requestId,e.requestId);assert.equal(f.envelopes.length,1);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-summaries')),/当前界面.*原批次/);
 await page.click('#task-summary-next-'+summary.id);assert.equal(page.$('#visual-drafts').hidden,false);await page.click('#visual-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(f.envelopes.length,1);
});

test('空白当前界面明确显示本页无任务，其他界面摘要分区保留原任务入口',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),created=await f.call(f.base+'/pages',{operationId:'empty-summary-page',name:'空白奖励页',width:512,height:512}),p=created.value,other=p.pages.find(v=>v.id!==e.context.pageId);
 assert.equal(created.status,200);const storage=new Map([[`layerscene-page-${p.id}`,other.id]]),{openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id,storage});t.after(()=>page.dispose());
 await page.click('#task-recovery-button');
 const scope=page.$('#task-recovery-scope');
 assert.equal(scope.value,'project');
 assert.match(content(page.$('#task-recovery-other-summaries')),/其他界面：页面 1/);
 scope.value='page';await scope.onchange();
 assert.match(content(page.$('#task-recovery-current-summaries')),/空白奖励页.*本页暂无任务/);
 assert.doesNotMatch(content(page.$('#task-recovery-current-summaries')),/页面 1/);
 scope.value='project';await scope.onchange();
 const summary=(await f.call(f.base+'/task-recovery')).value.summaries.find(s=>s.requestIds.includes(e.requestId));page.$('#task-recovery-other-summaries').open=true;await page.click('#task-summary-next-'+summary.id);assert.equal(page.$('#visual-drafts').hidden,false);await page.click('#visual-back');await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-current-summaries')),/当前界面：页面 1/);assert.equal(f.envelopes.length,1);
});

test('原视觉稿候选与已保存成果的下一安全动作使用可理解文案',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual();await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image:`data:image/png;base64,${png.toString('base64')}`});await writeFile(e.context.storage.rawResultPath,raw);
 assert.equal((await f.callback(e,'completed',{projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}})).status,200);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:e.context.projectId});t.after(()=>page.dispose());await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-current-summaries')),/下一安全动作：查看原候选并比较采用/);assert.doesNotMatch(content(page.$('#task-recovery-summaries')),/view_candidate/);
 const p=(await f.call(f.base)).value;assert.equal((await f.call(f.base+'/review-visual',comparisonReview(p.visualDrafts.candidates[0]))).status,200);assert.equal((await f.call(f.base+'/select-visual',{candidateId:p.visualDrafts.candidates[0].id,inputDigest:e.context.inputDigest,actor:'user',confirmationEvidence:'受控测试明确采用原候选'})).status,200);await page.click('#task-recovery-refresh');assert.match(content(page.$('#task-recovery-current-summaries')),/下一安全动作：查看已保存的原成果/);assert.doesNotMatch(content(page.$('#task-recovery-summaries')),/view_result/);assert.equal(f.envelopes.length,1);
});

test('已采用视觉稿重新审核为失败或待核对后任务中心保留待处理状态与同一原候选',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual();await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image:`data:image/png;base64,${png.toString('base64')}`});await writeFile(e.context.storage.rawResultPath,raw);assert.equal((await f.callback(e,'completed',{projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}})).status,200);
 const candidate=(await f.call(f.base)).value.visualDrafts.candidates[0];assert.equal((await f.call(f.base+'/review-visual',comparisonReview(candidate))).status,200);assert.equal((await f.call(f.base+'/select-visual',{candidateId:candidate.id,inputDigest:e.context.inputDigest,actor:'user',confirmationEvidence:'受控独立逐项审核通过后采用'})).status,200);
 const before=(await f.call(f.base)).value,budget=(await f.call(f.base+'/task-recovery')).value.tasks[0].budget;assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'completed');const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:e.context.projectId});t.after(()=>page.dispose());
 for(const [status,state,words] of [['failed','revision_required',/保留要求未通过.*待修订/],['uncertain','awaiting_review',/保留要求待实际审核/]]){
  const review=comparisonReview(candidate);review.items.overlay={status,evidence:status==='failed'?'独立复核：压暗效果不满足原要求':'独立复核：压暗效果仍待实际核对'};assert.equal((await f.call(f.base+'/review-visual',review)).status,200);
  const value=(await f.call(f.base+'/task-recovery')).value,task=value.tasks.find(v=>v.requestId===e.requestId);assert.equal(task.state,state);assert.equal(task.nextAction,'view_candidate');assert.deepEqual(task.budget,budget);
  await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-current-summaries')),words);const summary=value.summaries.find(s=>s.requestIds.includes(e.requestId));await page.click('#task-summary-next-'+summary.id);assert.equal(page.$('#visual-drafts').hidden,false);assert.equal(page.$('#visual-choice').value,candidate.id);await page.click('#visual-back');
  const current=(await f.call(f.base)).value;assert.deepEqual(current.visualDrafts.selection,before.visualDrafts.selection);assert.deepEqual(current.visualDrafts.pageSelections,before.visualDrafts.pageSelections);assert.deepEqual(await readFile(candidate.path),png);assert.equal(f.envelopes.length,1);
 }
});

test('正式备份恢复的摘要保留历史账本数值并明确副本不能续用原额度',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),originalSummary=(await f.call(f.base+'/task-recovery')).value.summaries[0],archive=(await f.call(f.base+'/backup',{})).value,original=(await f.call(f.base)).value;
 const restored=await f.call('/api/project-import',{archive});assert.equal(restored.status,201);const copy=restored.value.project,base='/api/projects/'+copy.id,value=(await f.call(base+'/task-recovery')).value,summary=value.summaries.find(s=>s.requestIds.includes(e.requestId)),task=value.tasks.find(t=>t.requestId===e.requestId);
 assert.equal(task.historical,true);assert.equal(task.budgetTransferable,false);assert.equal(summary.historical,true);assert.equal(summary.budgetTransferable,false);assert.deepEqual(summary.budget,originalSummary.budget);assert.equal(task.actions.continueOriginal,false);assert.equal(summary.nextAction.kind,'view_historical_record');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:copy.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-current-summaries')),/历史任务.*不能在本副本续用/);assert.match(content(page.$('#task-recovery-current-summaries')),/历史余额 1 次/);assert.doesNotMatch(content(page.$('#task-recovery-list')),/剩余 1 次/);assert.equal(page.$('#task-recovery-continue-'+e.requestId),null);
 const denied=await f.call(base+'/continue-generation',{requestId:e.requestId,targetThreadId:e.targetThreadId,evidence:'受控历史额度不可继承检查'});assert.equal(denied.status,409);assert.equal(f.envelopes.length,1);assert.deepEqual((await f.call(f.base)).value,original);
});

test('草稿关联遵循原请求阶段，同名的其他职责请求保留各自批次',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),p=(await f.call(f.base)).value;
 await f.call(f.base+'/pending-drafts',{id:'visual-only-draft',operation:{path:'/api/visual-codex/requests',input:{requestId:e.requestId,context:{projectId:p.id,pageId:e.context.pageId}}}});
 await f.seed({componentGeneration:{tasks:[{id:'same-named-component',requestId:e.requestId,pageId:e.context.pageId,maxCalls:2,approval:{id:'component-only-approval'},status:'queued',requestStatus:'queued',events:[],request:{requestId:e.requestId,status:'queued',context:{projectId:p.id,pageId:e.context.pageId}}}]}});
 const summaries=(await f.call(f.base+'/task-recovery')).value.summaries;assert.equal(summaries.find(s=>s.tasks.some(t=>t.stage==='visual')).drafts.length,1);assert.equal(summaries.find(s=>s.tasks.some(t=>t.stage==='component')).drafts.length,0);assert.equal(f.envelopes.length,1);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),ui=await openEditorPage({origin:f.origin,projectId:p.id});
 t.after(()=>ui.dispose());
 await ui.click('#task-recovery-button');
 const scope=ui.$('#task-recovery-scope'),batch=ui.$('#task-recovery-batch');
 scope.value='batch';await scope.onchange();
 batch.value=summaries.find(summary=>summary.tasks.some(task=>task.stage==='visual')).batchId;
 await batch.onchange();
 const rendered=content(ui.$('#task-recovery-current-records'));
 assert.match(rendered,/整体视觉稿/);
 assert.doesNotMatch(rendered,/组件制作/);
});

test('尚未派发的原草稿从界面摘要进入既有审阅入口，保留输入且不开始业务',async t=>{
 const f=await fixture(t),p=(await f.call(f.base)).value,draftId='summary-preparation-draft';
 assert.equal((await f.call(f.base+'/pending-drafts',{id:draftId,role:'editing',operation:{path:f.base+'/continuous-analysis',input:{pageId:p.pages[0].id,text:'分析奖励底板并保留文字'}}})).status,200);
 const summary=(await f.call(f.base+'/task-recovery')).value.summaries[0];assert.equal(summary.nextAction.kind,'review_draft');assert.equal(summary.nextAction.draftId,draftId);assert.equal(summary.budget.remainingCalls,null);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');await page.click('#task-summary-next-'+summary.id);
 assert.equal(page.$('#conversation-workbench').hidden,false);assert.match(content(page.$('#pending-drafts-items')),/分析奖励底板并保留文字/);assert.ok(page.$('#pending-draft-review-'+draftId));assert.equal(f.envelopes.length,0);await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('原草稿诊断受阻与损坏请求索引在摘要明确保留，读取不误报无任务或重新派发',async t=>{
 const f=await fixture(t),p=(await f.call(f.base)).value,draftId='blocked-summary-draft';
 await f.call(f.base+'/pending-drafts',{id:draftId,role:'editing',operation:{path:f.base+'/continuous-analysis',input:{pageId:p.pages[0].id,text:'保留原观察要求'}}});
 const path=join(f.directory,'.pending-drafts',draftId+'.json'),draft=JSON.parse(await readFile(path,'utf8'));draft.stage='preparing';draft.preparation={status:'blocked',message:'原宿主诊断无法读取源图，业务尚未开始',operation:{operation:{kind:'host-diagnostic',state:'failed',operationId:'original-diagnostic'}}};await writeFile(path,JSON.stringify(draft));
 const {mkdir}=await import('node:fs/promises'),refs=join(f.directory,'.pending-drafts',draftId+'.requests');await mkdir(refs);await writeFile(join(refs,'original.json'),'{broken');
 const listed=(await f.call(f.base+'/pending-drafts')).value;assert.equal(listed.drafts[0].requestRefs,null);assert.match(listed.drafts[0].requestRefsError,/原请求索引待核对/);
 await writeFile(join(refs,'original.json'),'null');const malformed=(await f.call(f.base+'/pending-drafts')).value;assert.equal(malformed.drafts[0].requestRefs,null);assert.match(malformed.drafts[0].requestRefsError,/原请求索引待核对/);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-summaries')),/准备受阻.*原宿主诊断无法读取源图/);assert.match(content(page.$('#task-recovery-summaries')),/原请求索引待核对/);assert.equal(f.envelopes.length,0);
 const original=JSON.parse(await readFile(path,'utf8'));assert.equal(original.stage,'preparing');assert.equal(original.preparation.status,'blocked');assert.equal(original.requestId,undefined);
});
test('服务重启后沿原视觉稿请求接收同一返回，保留冻结参数和一次额度且重复提交不再派发',async t=>{
 const f=await fixture(t),{envelope:e,payload}=await f.visual();
 assert.equal((await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters})).status,200);
 const running=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(running.state,'running');assert.equal(running.usedCalls,1);
 await f.restart();
 assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'unknown');
 const binding=(await f.call('/api/visual-codex/binding')).value;
 const original=await f.call(`/api/visual-codex/requests/${e.requestId}`,undefined,{'x-layerscene-session':binding.sessionToken});assert.equal(original.status,200);assert.deepEqual(original.value.context.parameters,e.context.parameters);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image:`data:image/png;base64,${png.toString('base64')}`});await writeFile(e.context.storage.rawResultPath,raw);
 const result={projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}};
 const received=await f.callback(e,'completed',result);assert.equal(received.status,200,JSON.stringify(received.value));assert.equal((await f.callback(e,'completed',result)).status,200);
 assert.equal((await f.call('/api/visual-codex/requests',payload,{'x-layerscene-session':binding.sessionToken})).status,200);
 const p=(await f.call(f.base)).value;assert.equal(p.visualDrafts.candidates.length,1);assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.attempts.filter(a=>a.dispatchedAt).length,1);assert.equal(f.envelopes.length,1);assert.equal(JSON.stringify(p).includes(e.callback.token),false);
 const candidate=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(candidate.state,'awaiting_review');assert.equal(candidate.nextAction,'view_candidate');
 await f.call(f.base+'/select-visual',{candidateId:p.visualDrafts.candidates[0].id,review:comparisonReview(p.visualDrafts.candidates[0]),inputDigest:e.context.inputDigest,actor:'user',confirmationEvidence:'受控测试明确选用原视觉稿'});assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'completed');assert.equal(f.envelopes.length,1);
});

test('界面设计识别只保存了草稿的原请求，恢复当前页的提交入口',async t=>{
 const f=await fixture(t);
 let p=(await f.call(f.base+'/visual-input',{width:512,height:512,functions:'奖励底板及领取按钮',visualRequirements:'暖色木质'})).value;
 const projectId=p.id,pageId=p.pages[0].id,inputDigest=p.visualDrafts.input.digest,requestId='visual-saved-not-sent',draftId='visual-saved-draft';
 p=(await f.call(f.base+'/approve-visual',{inputDigest,scope:'一份整体视觉稿',maxCalls:1,stopCondition:'取得返回停止；未知核对原调用',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控草稿审批'})).value;
 const drafts=f.base+'/pending-drafts',input={requestId,text:'生成整体视觉稿',context:{projectId,pageId,inputDigest,approvalId:p.visualDrafts.approvals[0].id}};
 assert.equal((await f.call(drafts,{id:draftId,operation:{path:'/api/visual-codex/requests',input}})).status,200);
 assert.equal((await f.call(drafts+'/'+draftId+'/review',{confirmed:true})).value.draft.stage,'ready');
 const key=`layerscene-visual-input-${projectId}-${pageId}-original-request`,storage=new Map([[key,requestId]]);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId,storage});
 t.after(()=>page.dispose());
 await page.click('#visual-button');
 assert.match(page.$('#visual-original-status').textContent,/尚未发送.*点击上方/);
 assert.equal(page.$('#visual-submit').disabled,false);
 assert.equal(page.$('#visual-original-check').hidden,true);
 assert.equal(storage.has(key),false);
 assert.equal(f.envelopes.length,0);
 const current=(await f.call(drafts+'/'+draftId)).value.draft;
 assert.equal(current.stage,'ready');assert.equal(current.requestId,undefined);
 assert.equal(current.operation.input.requestId,requestId);
});

test('界面设计可从无登记编号返回已保存草稿，只提交原草稿编号一次',async t=>{
 const f=await fixture(t);
 let p=(await f.call(f.base+'/visual-input',{width:512,height:512,functions:'奖励底板与领取按钮',visualRequirements:'暖色木质'})).value;
 const projectId=p.id,pageId=p.pages[0].id,inputDigest=p.visualDrafts.input.digest;
 const requestId='actual-approved-draft-request',draftId='actual-approved-draft',orphan='browser-unrecorded-request';
 p=(await f.call(f.base+'/approve-visual',{inputDigest,scope:'一份整体视觉稿',maxCalls:1,stopCondition:'取得返回停止；未知核对原调用',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控草稿审批'})).value;
 const {targetThreadId}=(await f.call('/api/visual-codex/binding')).value;
 const drafts=f.base+'/pending-drafts',input={requestId,targetThreadId,text:'生成已确认范围的一份整体视觉稿',context:{projectId,pageId,inputDigest,approvalId:p.visualDrafts.approvals[0].id}};
 assert.equal((await f.call(drafts,{id:draftId,inlinePreflight:true,operation:{path:'/api/visual-codex/requests',input}})).status,200);
 assert.equal((await f.call(drafts+'/'+draftId+'/review',{confirmed:true})).value.draft.stage,'ready');
 const key=`layerscene-visual-input-${projectId}-${pageId}`,storage=new Map([[key+'-original-request',orphan]]);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 let page=await openEditorPage({origin:f.origin,projectId,storage});t.after(()=>page.dispose());
 await page.click('#visual-button');
 assert.equal(page.$('#visual-submit').disabled,true);
 assert.equal(page.$('#visual-original-resume').hidden,false);
 await page.click('#visual-original-resume');
 assert.equal(page.$('#visual-original-resume').hidden,true);
 assert.equal(page.$('#visual-submit').disabled,false);
 assert.match(page.$('#visual-original-status').textContent,/已切回尚未发送的草稿/);
 assert.deepEqual(JSON.parse(storage.get(key+'-unverified-requests')),[orphan]);
 assert.equal(f.envelopes.length,0);
 page.dispose();page=await openEditorPage({origin:f.origin,projectId,storage});await page.click('#visual-button');
 assert.equal(page.$('#visual-submit').disabled,false);
 await page.click('#visual-submit');
 await page.waitFor(()=>f.envelopes.length,'正式点击才派发原草稿');
 assert.deepEqual(f.envelopes.map(e=>e.requestId),[requestId]);
 const values=(await f.call(drafts)).value.drafts;
 assert.deepEqual(values.map(d=>[d.id,d.requestId]),[[draftId,requestId]]);
 const lookup=await f.call(f.base+'/visual-request-status?'+new URLSearchParams({pageId,requestId:orphan}));
 assert.equal(lookup.value.original.state,'unknown');assert.equal(lookup.value.original.readyDraft,undefined);
});

test('界面设计重开时直接核对只有草稿登记的原请求，不再显示可以提交',async t=>{
 const f=await fixture(t);
 let p=(await f.call(f.base+'/visual-input',{width:512,height:512,functions:'奖励底板及领取按钮',visualRequirements:'暖色木质'})).value;
 const {id,pageId}= {id:p.id,pageId:p.pages[0].id},inputDigest=p.visualDrafts.input.digest;
 p=(await f.call(f.base+'/approve-visual',{inputDigest,scope:'一份整体视觉稿',maxCalls:1,stopCondition:'取得返回停止；未知核对原调用',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控原请求登记'})).value;
 const requestId='visual-without-execution-record',draftId='visual-draft-original-intent',approvalId=p.visualDrafts.approvals[0].id;
 const service=new ProjectService(dirname(f.directory));await service.open(id);
 const drafts=createPendingDrafts({service,dispatch:async()=>{throw Error('登记之后未取得投递结果');}});
 await drafts.save(id,{id:draftId,operation:{path:'/api/visual-codex/requests',
  input:{requestId,text:'生成整体视觉稿',context:{projectId:id,pageId,inputDigest,approvalId}}}});
 const {draft}=await drafts.review(id,draftId,{confirmed:true});
 assert.equal((await drafts.submit(id,draftId,{confirmed:true,revision:draft.revision})).draft.stage,'unknown');
 const binding=(await f.call('/api/visual-codex/binding')).value;
 assert.equal((await f.call('/api/visual-codex/requests/'+requestId,undefined,{'x-layerscene-session':binding.sessionToken})).status,404);
 await f.restart();
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:id});
 t.after(()=>page.dispose());
 await page.click('#visual-button');
 assert.equal(page.$('#visual-execution-step').hidden,false);
 assert.equal(page.$('#visual-submit').disabled,true);
 assert.equal(page.$('#visual-original-check').hidden,false);
 assert.match(page.$('#visual-original-status').textContent,/暂时无法确认原请求/);
 assert.doesNotMatch(page.$('#visual-execution-availability').textContent,/可以提交/);
 const statusPath=f.base+'/visual-request-status?'+new URLSearchParams({pageId,requestId});
 const pendingCheck=page.delayNextResponse({path:statusPath,method:'GET'}),click=page.click('#visual-original-check');
 await pendingCheck.arrived;
 const during={disabled:page.$('#visual-original-check').disabled,feedback:page.$('#visual-original-check-feedback')?.textContent};
 pendingCheck.release();await click;
 assert.deepEqual(during,{disabled:true,feedback:'正在核对原请求…'});
 assert.equal(page.$('#visual-original-check').disabled,false);
 assert.match(page.$('#visual-original-check-feedback').textContent,/已核对.*结果仍待确认/);
 assert.match(content(page.$('#visual-original-details')),new RegExp(requestId));
 assert.equal(page.$('#visual-submit').disabled,true);
 const interrupted=page.delayNextResponse({path:statusPath,method:'GET'}),interruptedClick=page.click('#visual-original-check');
 await interrupted.arrived;interrupted.disconnect();await interruptedClick;
 assert.match(page.$('#visual-original-check-feedback').textContent,/本次核对未完成/);
 assert.equal(page.$('#visual-original-check').disabled,false);
 await page.click('#visual-original-check');
 assert.match(page.$('#visual-original-check-feedback').textContent,/已核对.*结果仍待确认/);
 assert.equal(page.$('#visual-drafts').hidden,false);
 assert.equal(page.$('#conversation-workbench').hidden,true);
 assert.equal(page.$('#task-recovery').hidden,true);
 assert.equal(page.$('#visual-functions').value,'奖励底板及领取按钮');
 assert.equal(f.envelopes.length,0);
 assert.deepEqual((await f.call(f.base+'/pending-drafts')).value.drafts.map(d=>d.requestId),[requestId]);
 const check=await f.call(f.base+'/visual-request-status?pageId='+pageId);
 assert.equal(check.value.original.requestId,requestId);
});

test('视觉稿返回保存受阻时重开可辨认原返回，恢复保存不再生成且重复恢复只有一个候选',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual();await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const {mkdir, rmdir}=await import('node:fs/promises');await mkdir(e.context.storage.candidatePngPath);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image:`data:image/png;base64,${png.toString('base64')}`});await writeFile(e.context.storage.rawResultPath,raw);
 const result={projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}};
 const failed=await f.callback(e,'completed',result);assert.equal(failed.status,500);
 await f.restart();
 const recovery=await f.call(f.base+'/task-recovery');assert.equal(recovery.status,200);const task=recovery.value.tasks.find(r=>r.requestId===e.requestId);assert.equal(task.state,'save_failed');assert.equal(task.remainingCalls,0);assert.equal(task.nextAction,'restore_return');assert.equal(task.targetThreadId,e.targetThreadId);
 await rmdir(e.context.storage.candidatePngPath);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:e.context.projectId});t.after(()=>page.dispose());
 await page.click('#visual-button');assert.equal(page.$('#visual-submit').disabled,true);
 assert.equal(page.$('#visual-original-save').hidden,false);
 await page.click('#visual-original-check');
 assert.match(page.$('#visual-original-check-feedback').textContent,/已核对.*可以恢复保存/);
 await page.click('#visual-original-save');assert.match(page.$('#visual-original-status').textContent,/原视觉稿已保存/);
 assert.equal(page.$('#visual-original-save').hidden,true);assert.equal(page.$('#task-recovery').hidden,true);
 assert.equal((await f.call(f.base+'/recover-task-return',{stage:'visual',requestId:e.requestId})).status,200);
 const p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.candidates.length,1);assert.equal(p.visualDrafts.attempts.length,1);assert.equal(f.envelopes.length,1);assert.equal(p.visualDrafts.input.digest,e.context.inputDigest);assert.equal(JSON.stringify(p).includes(e.callback.token),false);
});

test('任务恢复面板区分排队与未知调用，可核对原任务并返回画布',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual();
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.origin,projectId:e.context.projectId});
 t.after(()=>page.dispose());
 await page.click('#task-recovery-button');
 assert.equal(page.$('#task-recovery-scope').value,'project');
 await page.click('#task-recovery-back');
 await page.click('#canvas-version-more');
 await page.waitFor(()=>!page.$('#canvas-task-status').hidden,'图版的本界面任务入口');
 await page.click('#canvas-task-open');
 assert.equal(page.$('#task-recovery-scope').value,'page');
 const root=page.$('#task-recovery');
 assert.match(content(root),/排队.*尚未开始/);
 assert.match(content(root),/剩余 1 次/);
 await f.callback(e,'unknown',undefined,{error:'受控原调用响应待核对'});
 await page.click('#task-recovery-refresh');
 assert.match(content(root),/结果未知/);
 assert.match(content(root),/核对原调用/);
 assert.equal(f.envelopes.length,1);
 await page.click('#task-recovery-back');
 assert.equal(page.$('#workflow-panel').hidden,true);
 assert.equal(page.document.activeElement,page.$('#canvas-version-more'));
});

test('组件分析的未知请求重启后接收原返回，保存失败恢复沿原清单与聊天且重复不新增版本',async t=>{
 const f=await fixture(t),p=(await f.call(f.base)).value,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(f.base+'/references',{name:'原图.png',role:'structure',png:png.toString('base64')})).value,reference=uploaded.referencePlanning.references[0],binding=(await f.call('/api/planning-codex/binding')).value;
 const submitted=await f.call('/api/planning-codex/requests',{requestId:'recovery-analysis',targetThreadId:binding.targetThreadId,text:'分析组件与独立文字',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}},{'x-layerscene-session':binding.sessionToken});assert.equal(submitted.status,202);await new Promise(r=>setImmediate(r));const e=f.envelopes[0];
 const callback=(status,result,extra={})=>f.call('/api/planning-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:`Bearer ${e.callback.token}`});
 await callback('unknown',undefined,{error:'受控原分析返回待核对'});await f.restart();
 const unknown=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(unknown.state,'unknown');assert.equal(unknown.remainingCalls,0);
 const {mkdir,rmdir}=await import('node:fs/promises'),path=join(reference.path,'..','plan-0001(组件列表).md');await mkdir(path);
 const result={projectId:p.id,pageId:p.pages[0].id,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]};
 const failed=await callback('completed',result,{response:'受控原分析结果',source:{host:'controlled',interface:'test',responseId:e.requestId}});assert.equal(failed.status,500);
 assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'save_failed');await f.restart();await rmdir(path);
 assert.equal((await f.call(f.base+'/recover-task-return',{stage:'analysis',requestId:e.requestId})).status,200);assert.equal((await f.call(f.base+'/recover-task-return',{stage:'analysis',requestId:e.requestId})).status,200);
 const reopened=(await f.call(f.base+'/open',{})).value;assert.equal(reopened.referencePlanning.versions.length,1);assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'completed');assert.equal(reopened.referencePlanning.draft.basis.inputDigest,e.context.inputDigest);assert.equal(f.envelopes.length,1);
 const nextBinding=(await f.call('/api/planning-codex/binding')).value;
 await f.call('/api/planning-codex/requests',{requestId:'analysis-project-save',targetThreadId:nextBinding.targetThreadId,text:'补充分析原图',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}},{'x-layerscene-session':nextBinding.sessionToken});await new Promise(r=>setImmediate(r));const next=f.envelopes.at(-1);
 const {rename}=await import('node:fs/promises'),projectFile=join(reference.path,'..','..','project.json'),backup=projectFile+'.recovery-backup';await rename(projectFile,backup);await mkdir(projectFile);
 const nextResult={...result,inputDigest:next.context.inputDigest};
 const blocked=await f.call('/api/planning-codex/callback/'+next.requestId,{requestId:next.requestId,targetThreadId:next.targetThreadId,status:'completed',result:nextResult,response:'原分析已返回',source:{host:'controlled',interface:'test',responseId:next.requestId}},{authorization:`Bearer ${next.callback.token}`});assert.ok(blocked.status>=500);
 await rmdir(projectFile);await rename(backup,projectFile);
 const retry=await f.call(f.base+'/recover-task-return',{stage:'analysis',requestId:next.requestId});assert.equal(retry.status,200,JSON.stringify(retry.value));
 const final=(await f.call(f.base+'/open',{})).value;assert.equal(final.referencePlanning.versions.length,2);assert.equal(final.referencePlanning.draft.basis.requestId,next.requestId);assert.equal(f.envelopes.length,2);
});

test('编辑器恢复入口可见，打开原任务后返回画布保留工程与排队额度',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),{openEditorPage}=await import('../../test-support/editor-page.js');
 const before=(await f.call(f.base)).value;
 const page=await openEditorPage({origin:f.origin,projectId:e.context.projectId});t.after(()=>page.dispose());const text=n=>[n.textContent,...n.children.map(text)].join(' ');
 assert.equal(page.$('#task-recovery-button').disabled,false);await page.click('#task-recovery-button');assert.equal(page.$('#task-recovery').hidden,false);assert.equal(page.$('#workflow-panel').hidden,false);assert.match(text(page.$('#task-recovery-list')),/排队.*尚未开始/);
 await page.click('#task-recovery-open-'+e.requestId);assert.equal(page.$('#visual-drafts').hidden,false);await page.click('#visual-back');assert.equal(page.$('#workflow-panel').hidden,true);
 await page.click('#task-recovery-button');await page.click('#task-recovery-refresh');assert.match(text(page.$('#task-recovery-list')),/剩余 1 次/);await page.click('#task-recovery-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(f.envelopes.length,1);
 const after=(await f.call(f.base)).value;assert.equal(after.revision,before.revision);assert.deepEqual(after.visualDrafts,before.visualDrafts);assert.deepEqual(after.conversations,before.conversations);
});

test('分析回写完成但清单验证拒绝时恢复卡显示待修订和原原因，重开保留原返回且不重投',async t=>{
 const f=await fixture(t),p=(await f.call(f.base)).value,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(f.base+'/references',{name:'源图.png',role:'structure',png:png.toString('base64')})).value,reference=uploaded.referencePlanning.references[0],binding=(await f.call('/api/planning-codex/binding')).value;
 const request={requestId:'analysis-rejected-recovery',targetThreadId:binding.targetThreadId,text:'分析奖励底板并保留奖励文字为独立文本',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}};
 assert.equal((await f.call('/api/planning-codex/requests',request,{'x-layerscene-session':binding.sessionToken})).status,202);await new Promise(r=>setImmediate(r));const e=f.envelopes[0];
 const result={projectId:p.id,pageId:p.pages[0].id,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'奖励',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]};
 const received=await f.call('/api/planning-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',result,response:'原分析回复',source:{host:'controlled',interface:'test',responseId:e.requestId}},{authorization:`Bearer ${e.callback.token}`});assert.equal(received.status,200);assert.equal(received.value.status,'completed');assert.equal(received.value.application.status,'rejected');
 const summary=(await f.call(f.base+'/task-recovery')).value.tasks[0];assert.equal(summary.state,'revision_required');assert.match(summary.reason,/普通文字“奖励”须在图片描述中明确排除/);assert.equal(summary.result,'原分析返回已保留，清单待修订');assert.equal(summary.nextAction,'revise_analysis');assert.equal(summary.remainingCalls,0);
 await f.restart();const reopened=(await f.call(f.base)).value;assert.deepEqual(reopened.referencePlanning.requests[0].result,result);assert.equal(reopened.referencePlanning.versions.length,0);assert.equal((await f.call(f.base+'/task-recovery')).value.tasks[0].state,'revision_required');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());const text=n=>[n.textContent,...n.children.map(text)].join(' ');
 await page.click('#task-recovery-button');const card=text(page.$('#task-recovery-list'));assert.match(card,/分析结果待修订/);assert.match(card,/普通文字“奖励”须在图片描述中明确排除/);assert.doesNotMatch(card,/原成果已保存|质量未通过/);assert.match(page.$('#task-recovery-open-'+e.requestId).textContent,/原分析.*修订原因/);
 await page.click('#task-recovery-open-'+e.requestId);assert.equal(page.$('#reference-planning').hidden,false);assert.match(text(page.$('#reference-planning')),/普通文字“奖励”须在图片描述中明确排除/);await page.click('#reference-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(f.envelopes.length,1);
});

test('重开历史完成记录区分拒绝、缺失成果及未审组件候选，只有可核对的业务成果才成功',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=(await f.call(f.base+'/import',{name:'已有底板.png',png:png.toString('base64')})).value,version=imported.versions[0],page=imported.pages[0],baseRecord={status:'completed',targetThreadId:e.targetThreadId,context:{projectId:imported.id,pageId:page.id},result:{original:'保留历史返回'}};
 const rejected={...baseRecord,requestId:'legacy-visual-rejected',application:{status:'rejected',message:'返回与原视觉稿输入归属不符'}},unverified={...baseRecord,requestId:'legacy-visual-incomplete',application:{status:'applied'}};
 const rawTask={id:'legacy-component',requestId:'legacy-component-request',pageId:page.id,status:'saved_pending_review',requestStatus:'completed',candidateId:'unreviewed-candidate',row:{name:'底板'},approval:{id:'original-approval'},maxCalls:1,events:[],request:{...baseRecord,requestId:'legacy-component-request'}};
 await f.seed({visualDrafts:{...imported.visualDrafts,requests:[rejected,unverified]},componentGeneration:{tasks:[rawTask]},instanceEditing:{candidates:[{id:rawTask.candidateId,requestId:rawTask.requestId,pageId:page.id,kind:'component-generation',versionId:version.id,status:'candidate'}],requests:[],operations:[]}});
 const tasks=(await f.call(f.base+'/task-recovery')).value.tasks,visual=tasks.find(t=>t.requestId===rejected.requestId),missing=tasks.find(t=>t.requestId===unverified.requestId),component=tasks.find(t=>t.requestId===rawTask.requestId);
 assert.equal(visual.state,'revision_required');assert.equal(visual.reason,'返回与原视觉稿输入归属不符');assert.equal(missing.state,'result_unverified');assert.equal(component.state,'awaiting_review');assert.equal(component.nextAction,'review_candidate');assert.notEqual(component.result,'已保存原成果');
 const reopened=(await f.call(f.base+'/open',{})).value;assert.deepEqual(reopened.visualDrafts.requests[0].result,rejected.result);assert.equal(reopened.instanceEditing.candidates.length,1);assert.equal(reopened.pages[0].instances[0].versionId,version.id);assert.equal(f.envelopes.length,1);
 await f.seed({componentGeneration:{tasks:[{...rawTask,status:'rejected_content',requestStatus:'running',events:[{input:{operation:'reject-reviewed',arguments:{reason:'受控原审核：底板缺少边框'}},application:{authority:{}}}],request:{...rawTask.request,status:'running'}}]}});
 const failed=(await f.call(f.base+'/task-recovery')).value.tasks.find(t=>t.requestId===rawTask.requestId);assert.equal(failed.state,'quality_failed');assert.equal(failed.reason,'受控原审核：底板缺少边框');
});

async function navigationFixture(t,{draftBatch=false}={}){
 const f=await fixture(t),p=(await f.call(f.base)).value,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(f.base+'/references',{name:'导航源图.png',role:'structure',png:png.toString('base64')})).value,ref=uploaded.referencePlanning.references[0],binding=(await f.call('/api/planning-codex/binding')).value;
 await f.call('/api/planning-codex/requests',{requestId:'navigation-analysis',targetThreadId:binding.targetThreadId,text:'分析按钮与背景',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'x-layerscene-session':binding.sessionToken});await new Promise(r=>setImmediate(r));const analysis=f.envelopes.at(-1);
 const result={projectId:p.id,pageId:p.pages[0].id,inputDigest:analysis.context.inputDigest,rows:[{id:'C01',name:'按钮',description:'完整按钮',outputType:'透明PNG',englishName:'button'},{id:'C02',name:'背景',description:'完整背景',outputType:'单图',englishName:'background'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]};
 if(draftBatch)result.observations=result.rows.map((row,i)=>({componentId:row.id,sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[i*40,0,i*40+40,40],includes:row.name,excludes:'普通文字',evidence:'受控独立边界观察',observationMethod:'actual-image-review',status:'observed'}));
 await f.call('/api/planning-codex/callback/'+analysis.requestId,{requestId:analysis.requestId,targetThreadId:analysis.targetThreadId,status:'completed',result,response:'受控导航分析',source:{host:'controlled',interface:'test',responseId:analysis.requestId}},{authorization:`Bearer ${analysis.callback.token}`});
 let project=(await f.call(f.base)).value,draft=project.referencePlanning.draft;project=(await f.call(f.base+'/approve-plan',{digest:draft.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:3},{componentId:'C02',maxCalls:1}],stopCondition:'合格或预算耗尽停止',actor:'user',purpose:'production'})).value;
 const approval=project.referencePlanning.approvals[0],cb=(await f.call('/api/component-codex/binding')).value;
 if(draftBatch){
  const input={pageId:p.pages[0].id,listDigest:draft.digest,productionReview:fixtureProductionReview(draft),componentIds:['C01','C02'],maxCalls:0,stopCondition:'合格或预算耗尽停止',actor:'user',purpose:'production'};
  assert.equal((await f.call(f.base+'/pending-drafts',{id:'original-two-member-batch',role:'editing',operation:{path:f.base+'/continuous-create',input}})).status,200);
  const reviewed=(await f.call(f.base+'/pending-drafts/original-two-member-batch/review',{confirmed:true})).value;
  const started=await f.call(f.base+'/pending-drafts/original-two-member-batch/submit',{confirmed:true,revision:reviewed.draft.revision});assert.equal(started.status,200,JSON.stringify(started.value));assert.ok(started.value.result,JSON.stringify(started.value));
  return {...f,project:p,draft,batch:started.value.result.batch};
 }
 for(const [componentId,maxCalls]of [['C01',3],['C02',1]]){const response=await f.call('/api/component-codex/requests',{requestId:'navigation-'+componentId,targetThreadId:cb.targetThreadId,text:'制作'+componentId,context:{projectId:p.id,pageId:p.pages[0].id,approvalId:approval.id,componentId,maxCalls}},{'x-layerscene-session':cb.sessionToken});assert.equal(response.status,202);}await new Promise(r=>setImmediate(r));
 const target=f.envelopes.find(e=>e.requestId==='navigation-C02');let seq=0;const op=async(operation,args={})=>{const r=await f.call('/api/component-codex/callback/'+target.requestId,{requestId:target.requestId,targetThreadId:target.targetThreadId,status:'running',result:{taskId:target.context.id,operationId:'navigation-op-'+(++seq),operation,arguments:args}},{authorization:`Bearer ${target.callback.token}`});assert.equal(r.status,200,JSON.stringify(r.value));return r.value.application;};
 const reference=(await op('reference',{box:[0,0,160,96]})).authority;await op('initialize',{identity:{...reference,observation:{status:'observed',location:'受控导航完整背景',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(k=>[k,k==='exclusions'?'排除按钮与普通文字':'受控完整背景结构与边界'])),effects_kind:'none'}});await op('advance',{ready:{executor:'navigation-original',storage_verified:true}});
 const batch=await f.call(f.base+'/assembly-batches',{operationId:'navigation-assembly',pageId:p.pages[0].id,listDigest:draft.digest,members:[{componentId:'C01',approvalId:approval.id,maxCalls:3},{componentId:'C02',approvalId:approval.id,maxCalls:1}]});assert.equal(batch.status,200,JSON.stringify(batch.value));
 const otherBatch=await f.call(f.base+'/assembly-batches',{operationId:'navigation-other-assembly',pageId:p.pages[0].id,listDigest:draft.digest,members:[{componentId:'C01',approvalId:approval.id,maxCalls:3}]});assert.equal(otherBatch.status,200);
 return {...f,project:p,draft,target,batch:batch.value};
}

test('多成员原草稿通过只读请求索引关联同一装配批次，重复GET不恢复或派发',async t=>{
 const f=await navigationFixture(t,{draftBatch:true});
 for(let i=0;i<100;i++){const p=(await f.call(f.base)).value;if(p.componentGeneration.tasks.every(t=>t.requestStatus==='queued'))break;await new Promise(r=>setTimeout(r,10));}
 const listed=await f.call(f.base+'/pending-drafts');assert.equal(listed.value.drafts[0].requestRefs.length,1);
 const before=(await f.call(f.base)).value,summary=(await f.call(f.base+'/task-recovery')).value.summaries.find(s=>s.batchId===f.batch.id);assert.equal(summary.requestIds.length,1);assert.equal(summary.progress.images.total,2);assert.equal(summary.budget.maxCalls,4);assert.equal(summary.budget.remainingCalls,null);assert.equal(summary.drafts[0].id,'original-two-member-batch');
 await f.call(f.base+'/task-recovery');const after=(await f.call(f.base)).value;assert.deepEqual(after,before);assert.equal(f.envelopes.length,2);
 await f.restart();const reopened=(await f.call(f.base+'/task-recovery')).value.summaries.find(s=>s.batchId===f.batch.id);assert.equal(reopened.drafts[0].id,'original-two-member-batch');assert.equal(f.envelopes.length,2);
});

test('界面摘要按原装配批次展示图片文字缺口，保留布局需调整并定位原制作页',async t=>{
 const f=await navigationFixture(t),state=(await f.call(f.base+'/assembly-state/'+f.batch.id)).value;
 const result=await f.call(f.base+'/review-assembly',{batchId:f.batch.id,status:'revise',reviewer:'受控布局审核',evidence:'奖励文字缺少底板，需要原批次调整',pageDigest:state.pageDigest});assert.equal(result.status,200,JSON.stringify(result.value));
 const summary=(await f.call(f.base+'/task-recovery')).value.summaries.find(s=>s.batchId===f.batch.id);assert.equal(summary.progress.images.total,2);assert.equal(summary.assembly.layout.status,'revise');assert.deepEqual(summary.gaps,summary.assembly.closeout.gaps);assert.ok(summary.gaps.some(g=>g.kind==='review'&&g.message==='整屏审核需要调整'));assert.ok(summary.gaps.some(g=>g.kind==='component'&&g.componentId==='C02'));
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.target.context.projectId});t.after(()=>page.dispose());await page.click('#task-recovery-button');assert.match(content(page.$('#task-recovery-summaries')),/图片.*2.*布局需调整/);await page.click('#task-summary-next-'+summary.id);assert.equal(page.$('#component-generation').hidden,false);assert.equal(page.$('#assembly-batch').value,f.batch.id);await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(f.envelopes.length,3);
});

test('恢复组件入口按原任务选择背景及原额度并载入已有装配，旧批准任务只读定位且不派发',async t=>{
 const f=await navigationFixture(t),{openEditorPage}=await import('../../test-support/editor-page.js');let page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#generation-button');
 await page.click('#generation-original-'+f.target.context.id+'-check');
 assert.equal(page.$('#task-recovery').hidden,true);
 assert.equal(page.$('#component-generation').hidden,false);
 assert.equal(f.envelopes.length,3);
 await page.click('#task-recovery-button');await page.click('#task-recovery-open-'+f.target.requestId);
 const selected=page.$('#generation-component'),option=selected.children.find(o=>o.value===selected.value);assert.match(option.textContent,/背景/);assert.match(page.$('#generation-status').textContent,/背景/);assert.match(page.$('#generation-status').textContent,/实际剩余额度 0 次/);assert.doesNotMatch(page.$('#generation-status').textContent,/按钮/);assert.equal(page.$('#generation-task-'+f.target.context.id).open,true);assert.equal(page.$('#assembly-batch').value,f.batch.id);assert.match(page.$('#assembly-summary').textContent,/合格 0\/2/);assert.equal(f.envelopes.length,3);
 await page.click('#generation-back');const revised=await f.call(f.base+'/plan',{...f.draft,baseDigest:f.draft.digest,rows:f.draft.rows.map(r=>r.id==='C01'?{...r,description:'新的按钮边框'}:r)});assert.equal(revised.status,200);page.dispose();page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 await page.click('#task-recovery-button');await page.click('#task-recovery-open-'+f.target.requestId);assert.match(page.$('#generation-status').textContent,/背景.*历史.*只读|历史.*只读.*背景/);assert.equal(!!page.$('#generation-submit'),false);assert.equal(page.$('#generation-component').disabled,true);assert.equal(page.$('#generation-task-'+f.target.context.id).open,true);assert.equal(f.envelopes.length,3);
});

test('恢复视觉稿与分析按原请求只读定位历史版本，轮询不跳到同页较新结果或改变当前成果',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual();await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image:`data:image/png;base64,${png.toString('base64')}`});await writeFile(e.context.storage.rawResultPath,raw);await f.callback(e,'completed',{projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'data-url',sha256:hash(png)}});
 const p=(await f.call(f.base)).value,old={...p.visualDrafts.candidates[0],status:'user-confirmed'},newer={...old,id:'newest-version',requestId:'newest-visual',attemptId:'newest-attempt',interfaceVersionId:'newest-version'},newRequest={...p.visualDrafts.requests[0],requestId:newer.requestId,context:{...e.context,attemptId:newer.attemptId,interfaceVersionId:newer.id}};
 const originalAnalysis={requestId:'history-analysis',targetThreadId:e.targetThreadId,status:'completed',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:'old-analysis',interfaceVersionId:old.id},text:'原分析目标',application:{status:'applied',message:'原分析清单已保存'}},latestAnalysis={...originalAnalysis,requestId:'new-analysis',context:{...originalAnalysis.context,inputDigest:'new-analysis',interfaceVersionId:newer.id},text:'较新分析目标'};
 const draft={digest:'old-plan',version:1,basis:{pageId:p.pages[0].id,requestId:originalAnalysis.requestId,inputDigest:'old-analysis',interfaceVersionId:old.id,visualBasis:{mode:'uploaded',referenceId:'original-reference'},references:[]},rows:[{id:'C01',name:'原分析底板',description:'原底板',outputType:'单图',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]},newDraft={...draft,digest:'new-plan',version:2,basis:{...draft.basis,requestId:latestAnalysis.requestId,inputDigest:'new-analysis',interfaceVersionId:newer.id},rows:[{...draft.rows[0],name:'较新分析底板'}]};
 await f.seed({visualDrafts:{...p.visualDrafts,requests:[...p.visualDrafts.requests,newRequest],candidates:[old,newer],selection:{pageId:p.pages[0].id,candidateId:newer.id,inputDigest:e.context.inputDigest,target:{width:512,height:512}},pageSelections:{[p.pages[0].id]:{pageId:p.pages[0].id,candidateId:newer.id,inputDigest:e.context.inputDigest,target:{width:512,height:512}}}},referencePlanning:{references:[],requests:[originalAnalysis,latestAnalysis],versions:[draft,newDraft],approvals:[],draft:newDraft}});
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());const text=n=>[n.textContent,...n.children.map(text)].join(' ');
 await page.click('#task-recovery-button');await page.click('#task-recovery-open-'+e.requestId);assert.equal(page.$('#visual-choice').value,old.id);assert.equal(page.$('#visual-request-'+e.requestId).open,true);assert.equal(page.$('#visual-select').disabled,true);const historical=page.$('#visual-candidates').children.find(c=>!c.hidden);assert.match(text(historical),/当前未采用/);assert.doesNotMatch(text(historical),/已确认/);assert.equal(historical.dataset.candidateId,old.id);assert.match(historical.querySelector('img').src,new RegExp(old.id));assert.match(text(historical),/版本 1/);assert.match(page.$('#visual-status').textContent,new RegExp(e.requestId));assert.match(page.$('#visual-selection').textContent,/已确认视觉稿版本 2/);await page.poll();assert.equal(page.$('#visual-choice').value,old.id);await page.click('#visual-back');
 await page.click('#task-recovery-button');await page.click('#task-recovery-open-'+originalAnalysis.requestId);assert.match(text(page.$('#current-analysis-feedback')),/原分析目标/);assert.doesNotMatch(text(page.$('#current-analysis-feedback')),/较新分析目标/);assert.equal(page.$('#planning-request-'+originalAnalysis.requestId).open,true);assert.equal(page.$('#planning-version-'+draft.digest).open,true);assert.equal(page.$('#planning-source-step').hidden,true);assert.equal(page.$('#planning-result-step').hidden,true);await page.poll();assert.match(text(page.$('#current-analysis-feedback')),/原分析目标/);
 const after=(await f.call(f.base)).value;assert.equal(after.visualDrafts.selection.candidateId,newer.id);assert.equal(after.referencePlanning.draft.digest,newDraft.digest);assert.equal(f.envelopes.length,1);
});

test('恢复原组件的大图片返回保持落盘，定位面板只显示有界身份规格与账本证据',async t=>{
 const f=await navigationFixture(t),p=(await f.call(f.base)).value,task=p.componentGeneration.tasks.find(v=>v.requestId===f.target.requestId),raw=JSON.stringify({image:'data:image/png;base64,'+'A'.repeat(1600000),callback:{token:'controlled-private-callback'},authorization:'Bearer controlled-private-bearer'});
 // 重开已保存的历史外部返回；真实大图片由磁盘记录接续，不扩大回写HTTP限额。
 await f.seed({componentGeneration:{...p.componentGeneration,tasks:p.componentGeneration.tasks.map(v=>v.id===task.id?{...v,response:raw,request:{...v.request,response:raw,application:{status:'applied',project:{...p,externalReturn:raw}},callback:{token:'controlled-private-callback'}}}:v)}});
 await f.call(f.base+'/open',{});const original=(await f.call(f.base)).value.componentGeneration.tasks.find(v=>v.id===task.id);assert.equal(original.request.response,raw);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');await page.waitFor(()=>page.$('#task-recovery-open-'+task.requestId),'原组件恢复入口');await page.click('#task-recovery-open-'+task.requestId);
 const text=n=>[n.textContent,...n.children.map(text)].join(' '),entry=page.$('#generation-task-'+task.id),shown=text(page.$('#component-generation'));assert.equal(entry.open,true);assert.ok(shown.length<50000,`主面板文本应有界，实际 ${shown.length}`);assert.doesNotMatch(shown,/data:image|controlled-private-callback|controlled-private-bearer/);assert.match(text(entry),new RegExp(task.id));assert.match(text(entry),new RegExp(task.contractSha256));assert.match(text(entry),/排除按钮与普通文字/);assert.match(text(entry),/原返回.*磁盘|磁盘.*原返回/);assert.equal(page.$('#assembly-batch').value,f.batch.id);
 await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);const saved=(await f.call(f.base+'/open',{})).value.componentGeneration.tasks.find(v=>v.id===task.id);assert.equal(saved.request.response,raw);assert.equal(saved.request.application.project.externalReturn,raw);assert.equal(f.envelopes.length,3);
});

test('明确替换整体视觉稿后原许可边界停止，草稿与备选不改变原请求',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual();
 const replaced=await f.call(f.base+'/direction-replacements',{operationId:'replace-visual-direction',intent:'replace',confirmed:true,requirements:'整体视觉改为冷色石质',targets:[{requestId:e.requestId}]});
 assert.equal(replaced.status,200,JSON.stringify(replaced.value));
 const claim=await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 assert.equal(claim.status,409,JSON.stringify(claim.value));
 const state=(await f.call(f.base+'/task-recovery')).value.tasks.find(t=>t.requestId===e.requestId);
 assert.equal(state.state,'stopped');assert.equal(state.directionReplacement.id,replaced.value.replacement.id);assert.equal(state.actions.continueOriginal,false);
 await f.restart();assert.equal((await f.call(f.base+'/direction-replacements')).value.replacements[0].id,replaced.value.replacement.id);
});

test('任务中心保存草稿及独立备选，明确替换后显示暂停并保留返回画布的选择',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),{openEditorPage}=await import('../../test-support/editor-page.js'),storage=new Map();
 const page=await openEditorPage({origin:f.origin,projectId:e.context.projectId,storage});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#task-recovery-button');page.$('#direction-requirements').value='冷色石质的新方向';page.$('#direction-intent').value='draft';await page.click('#direction-save');
 assert.equal((await f.call(f.base+'/direction-replacements')).value.replacements.length,0);
 await page.click('#task-recovery-back');await page.click('#task-recovery-button');assert.equal(page.$('#direction-requirements').value,'冷色石质的新方向');assert.equal(page.$('#direction-target').value,e.requestId);
 page.$('#direction-intent').value='alternative';await page.click('#direction-save');assert.match(page.$('#direction-status').textContent,/独立备选已保存.*原方向继续/);assert.equal((await f.call(f.base+'/direction-replacements')).value.replacements.length,0);
 page.$('#direction-intent').value='replace';page.$('#direction-confirm').checked=true;await page.click('#direction-submit');
 const replacements=(await f.call(f.base+'/direction-replacements')).value.replacements;assert.equal(replacements.length,1);assert.equal(replacements[0].requirements,'冷色石质的新方向');assert.match(page.$('#direction-status').textContent,/原方向已替换/);
 await page.click('#task-recovery-back');await page.click('#task-recovery-button');assert.equal(page.$('#direction-requirements').value,'冷色石质的新方向');assert.equal(page.$('#direction-target').value,e.requestId);assert.equal(page.$('#direction-confirm').checked,true);
});

test('新方向经变化范围与新增批准后取得自己的许可，旧批准与剩余额度独立保留',async t=>{
 const f=await fixture(t),{envelope:old}=await f.visual();
 await f.call(f.base+'/direction-replacements',{operationId:'replace-for-new-approval',intent:'replace',confirmed:true,requirements:'冷色石质奖励页',targets:[{requestId:old.requestId}]});
 let p=(await f.call(f.base+'/visual-input',{pageId:old.context.pageId,width:512,height:512,functions:'奖励底板及领取按钮',visualRequirements:'冷色石质'})).value;
 p=(await f.call(f.base+'/approve-visual',{inputDigest:p.visualDrafts.input.digest,scope:'本次新方向一张视觉稿',maxCalls:1,stopCondition:'本次取得返回即停',actor:'user',purpose:'validation',authorizationSource:'prior-chat-approval',authorizationEvidence:'受控测试中独立批准一份新增方向'})).value;
 const approval=p.visualDrafts.approvals.at(-1),binding=(await f.call('/api/visual-codex/binding')).value,requestId='new-direction-visual';
 const submitted=await f.call('/api/visual-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'执行已确认的新方向',context:{projectId:p.id,pageId:old.context.pageId,inputDigest:p.visualDrafts.input.digest,approvalId:approval.id}},{'x-layerscene-session':binding.sessionToken});assert.equal(submitted.status,202,JSON.stringify(submitted.value));await new Promise(r=>setImmediate(r));
 const e=f.envelopes.find(v=>v.requestId===requestId);assert.ok(e);
 const claim=await f.callback(e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});assert.equal(claim.value.application.dispatchGranted,true,JSON.stringify(claim.value));
 const current=(await f.call(f.base)).value;assert.equal(current.visualDrafts.approvals.length,2);assert.equal(current.visualDrafts.approvals[0].id,old.context.approvalId);assert.equal(current.visualDrafts.attempts.find(a=>a.requestId===old.requestId).dispatchedAt,undefined);assert.equal(current.directionReplacements.records[0].newDirection.budgetGranted,false);
});

test('任务记录以原导入批次核对失败项与原文件，并可筛选当前界面或整个工程',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const started=await f.call(f.base+'/image-import-batches',{
  operationId:'original-import',sourceKind:'files',entries:[
   {id:'good',name:'奖励.png',relativePath:'奖励.png',size:png.length},
   {id:'bad',name:'商店.png',relativePath:'商店.png',size:4}
  ]
 });
 assert.equal(started.status,200);
 const {batch}=started.value;
 assert.equal((await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:'good',base64:png.toString('base64')})).status,200);
 assert.equal((await f.call(f.base+'/image-import-items',{batchId:batch.id,itemId:'bad',readError:'商店原文件读取失败'})).status,200);
 const p=(await f.call(f.base)).value,imported=p.imageImport.batches[0].items.find(item=>item.id==='good');
 const {openEditorPage}=await import('../../test-support/editor-page.js'),ui=await openEditorPage({origin:f.origin,projectId:p.id});
 t.after(()=>ui.dispose());
 await ui.click('#task-recovery-button');
 assert.match(content(ui.$('#task-recovery')),/任务记录/);
 assert.equal(ui.$('#task-recovery-scope').value,'project');
 assert.match(content(ui.$('#task-recovery-import-'+batch.id)),/奖励\.png.*商店\.png.*商店原文件读取失败/);
 ui.$('#task-recovery-scope').value='page';
 await ui.$('#task-recovery-scope').onchange();
 assert.equal(!!ui.$('#task-recovery-import-'+batch.id),false);
 ui.$('#task-recovery-scope').value='batch';
 await ui.$('#task-recovery-scope').onchange();
 ui.$('#task-recovery-batch').value=batch.id;
 await ui.$('#task-recovery-batch').onchange();
 await ui.click('#task-recovery-open-import-'+batch.id);
 assert.equal(ui.$('#batch-image-import').hidden,false);
 assert.equal(ui.$('#batch-import-'+batch.id).open,true);
 assert.match(content(ui.$('#batch-import-'+batch.id)),/商店原文件读取失败/);
 await ui.click('#batch-import-page-'+imported.id);
 assert.match(ui.currentPageLabel(),/奖励/);
 assert.equal(f.envelopes.length,0);
});

test('迟到的原任务失败归回发起界面，切页时焦点保留并可从原页核对同一回执',async t=>{
 const f=await fixture(t),{envelope:e}=await f.visual(),target=e.context.pageId;
 const created=await f.call(f.base+'/pages',{operationId:'other-canvas-page',name:'正在查看的商店页',width:512,height:512});
 const {id, pages}=created.value,other=pages.find(page=>page.id!==target);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const ui=await openEditorPage({origin:f.origin,projectId:id});
 t.after(()=>ui.dispose());
 const switchTo=async pageId=>{const entry=ui.$('#page-list').children.find(button=>button.dataset.pageId===pageId);await entry.onclick();await ui.idle();};
 await switchTo(other.id);
 await ui.click('#canvas-page-list-toggle');
 const focused=ui.document.activeElement;
 assert.equal((await f.callback(e,'failed',null,{error:'原图服务已拒绝原请求'})).status,200);
 await ui.poll();
 assert.match(ui.currentPageLabel(),/正在查看的商店页/);
 assert.equal(ui.document.activeElement,focused);
 assert.equal(ui.$('#canvas-task-status').hidden,true);
 await switchTo(target);
 await ui.waitFor(()=>!ui.$('#canvas-task-status').hidden,'原页展示原请求状态');
 assert.match(ui.$('#canvas-task-message').textContent,/原图服务已拒绝原请求/);
 await ui.click('#canvas-version-more');
 await ui.click('#canvas-task-open');
 assert.equal(ui.$('#task-recovery').hidden,false);
 assert.match(content(ui.$('#task-recovery-current-records')),new RegExp(e.requestId));
 await ui.click('#task-recovery-open-'+e.requestId);
 assert.equal(ui.$('#visual-request-'+e.requestId).open,true);
 assert.equal(f.envelopes.length,1);
});

async function occupancyFixture(t){
 const f=await fixture(t),{openEditorPage}=await import('../../test-support/editor-page.js');
 const path=f.base+'/image-coordination/occupancy',requests=[],nativeFetch=globalThis.fetch;
 const stalled={id:'visual-1',requestId:'visual-1',kind:'planning',projectId:'other',projectName:'另一工程',pageName:'签到',startedAt:new Date(Date.now()-36*3600000).toISOString(),state:'unknown',expiresAt:new Date(Date.now()-35*3600000).toISOString(),reason:'回执超时，原主聊天记录缺失',releaseKey:'only-for-visual-1'};
 const current={id:'visual-2',requestId:'visual-2',kind:'planning',projectId:'other',projectName:'另一工程',pageName:'商店',startedAt:new Date().toISOString(),state:'running',reason:'正在生图'};
 const state={limit:2,available:0,occupied:[stalled,current],releases:[]};
 t.mock.method(globalThis,'fetch',async (url,args)=>{
  if(new URL(url).pathname!==path)return nativeFetch(url,args);
  requests.push({method:args.method,body:args.body&&JSON.parse(args.body)});
  if(state.failure){const failure=state.failure;delete state.failure;return failure;}
  return Response.json(args.method==='POST'?{released:true}:state);
 });
 const page=await openEditorPage({origin:f.origin,projectId:f.base.split('/').at(-1)});
 t.after(()=>page.dispose());
 await page.click('#task-recovery-button');
 return {page,requests,state,path,f};
}

test('工程任务按需查看共享生图名额，区分超时任务和正在生图的任务',async t=>{
 const {page,requests}=await occupancyFixture(t);
 assert.equal(requests.length,0);
 assert.ok(page.$('#task-occupancy-toggle'));
 await page.click('#task-occupancy-toggle');
 const panel=page.$('#task-occupancy');
 assert.equal(panel.hidden,false);
 assert.match(content(panel),/可用 0.*共 2/);
 assert.match(content(panel),/另一工程.*签到.*1 天 12 小时.*超时于.*回执超时，原主聊天记录缺失/);
 assert.match(content(panel),/商店.*正在生图/);
 assert.equal(requests.length,1);
 await page.click('#task-occupancy-toggle');
 assert.equal(panel.hidden,true);
 await page.click('#task-recovery-back');
 assert.equal(page.$('#task-recovery').hidden,true);
});


test('共享生图名额逐项核验，取消、漏填、重复点击均不会多发，成功后可见解除记录',async t=>{
 const {page,requests,state,path}=await occupancyFixture(t);
 await page.click('#task-occupancy-toggle');
 const reviews=page.$('#task-occupancy').querySelectorAll('.occupancy-review');
 assert.equal(reviews.length,1);
 const review=reviews[0];
 await review.onclick();
 assert.match(content(page.$('#task-occupancy')),/超出并发上限.*原用量.*迟到结果/);
 await page.click('#task-occupancy-cancel');
 assert.equal(page.$('#task-occupancy-confirm'),null);
 await review.onclick();
 const approve=page.$('#task-occupancy-confirm');
 await approve.onclick();
 assert.equal(requests.length,1);
 const reason='已核对旧任务，原主聊天缺失';
 page.$('#task-occupancy-reason').value=reason;
 await approve.onclick();
 assert.equal(requests.length,1);
 page.$('#task-occupancy-ack').checked=true;
 const gate=page.delayNextResponse({path}),sending=approve.onclick();
 await gate.arrived;
 try{
  await approve.onclick();
  assert.equal(requests.length,2);
  assert.equal(requests[1].method,'POST');
  assert.deepEqual(requests[1].body,{projectId:'other',id:'visual-1',releaseKey:'only-for-visual-1',confirmed:true,reason});
  state.releases.push({...state.occupied.shift(),reason,releasedAt:new Date().toISOString(),durationMs:129600000,result:'已解除并发占用',lateReturn:'尚无迟到回执',evidence:'记录缺失'});
  state.available=1;
 }finally{gate.release();await sending;}
 assert.equal(requests.length,3);
 assert.match(content(page.$('#task-occupancy')),/已解除.*可用 1.*商店.*解除记录.*签到.*原主聊天缺失/);
 assert.equal(page.$('#task-occupancy-confirm'),null);
});


test('共享生图名额可按 Esc 取消核对，重开后显示原请求解除依据和迟到回执',async t=>{
 const {page,state,requests}=await occupancyFixture(t);
 await page.click('#task-occupancy-toggle');
 const panel=page.$('#task-occupancy'),review=panel.querySelector('.occupancy-review');
 assert.match(content(panel),/占用 2 个.*签到.*待核对.*开始于/);
 await review.onclick();
 await page.key('Escape');
 assert.equal(page.$('#task-occupancy-confirm'),null);
 assert.equal(page.document.activeElement,review);
 assert.equal(requests.length,1);
 state.releases.push({...state.occupied.shift(),reason:'人工核对原记录',releasedAt:new Date().toISOString(),durationMs:129600000,
   evidence:'原聊天缺失',result:'已解除并发占用',lateReturn:'迟到回执已接收'});
 state.available=1;
 await page.click('#task-recovery-back');
 await page.click('#task-recovery-button');
 assert.equal(panel.hidden,true);
 await page.click('#task-occupancy-toggle');
 assert.match(content(panel),/解除记录.*签到.*已解除并发占用.*1 天 12 小时.*开始于.*超时于.*解除于.*原聊天缺失.*人工核对原记录.*迟到回执已接收.*visual-1/);
 assert.equal(requests.length,2);
});


test('共享生图名额查证失败可重查，确认时状态变化只核对当前占用',async t=>{
 const {page,requests,state}=await occupancyFixture(t);
 state.failure=Response.json({error:'无法核对原聊天'},{status:503});
 await page.click('#task-occupancy-toggle');
 const panel=page.$('#task-occupancy');
 assert.match(content(panel),/读取名额失败.*无法核对原聊天/);
 assert.equal(panel.querySelector('.occupancy-review'),null);
 await page.click('#task-occupancy-reload');
 await panel.querySelector('.occupancy-review').onclick();
 page.$('#task-occupancy-reason').value='已核对';
 page.$('#task-occupancy-ack').checked=true;
 state.failure=Response.json({error:'原执行已返回'},{status:409});
 state.occupied.shift();state.available=1;
 await page.click('#task-occupancy-confirm');
 assert.match(content(panel),/占用状态已变化.*原执行已返回.*可用 1.*商店/);
 assert.equal(panel.querySelector('.occupancy-review'),null);
 assert.deepEqual(requests.map(r=>r.method),['GET','GET','POST','GET']);
});

test('共享生图名额跨工程切换丢弃原表单和迟到数据',async t=>{
 const {page,path,f,requests}=await occupancyFixture(t);
 const other=(await f.call('/api/projects',{name:'空白商店',width:160,height:90})).value;
 await page.click('#task-occupancy-toggle');
 const panel=page.$('#task-occupancy');
 await panel.querySelector('.occupancy-review').onclick();
 page.$('#task-occupancy-reason').value='已核对';
 page.$('#task-occupancy-ack').checked=true;
 const confirm=page.$('#task-occupancy-confirm');
 const gate=page.delayNextResponse({path,method:'GET'}),load=page.$('#task-occupancy-reload').onclick();
 await gate.arrived;
 try{
  await page.returnToProjects();
  const row=await page.waitFor(()=>page.$('#projects').children.find(row=>row.children[0].textContent===other.name));
  await row.querySelector('button').onclick();
  await page.idle();await page.click('#task-recovery-button');
 }finally{gate.release();await load;}
 await confirm.onclick();
 assert.equal(panel.hidden,true);
 assert.doesNotMatch(content(panel),/签到/);
 assert.deepEqual(requests.map(r=>r.method),['GET','GET']);
});
