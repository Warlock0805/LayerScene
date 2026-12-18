import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {fillVisualReview} from '../../test-support/visual-review.js';

const hash=value=>createHash('sha256').update(value).digest('hex');

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-screenshot-restyle-')),service=new ProjectService(root),envelopes=[];
 const project=await service.create({name:'截图换风格验收',width:160,height:96});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:50});});
 const page=await openEditorPage({origin,projectId:project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 page.$('#page-source-file').files=[{name:'原奖励截图.png',size:png.length,png:png.toString('base64')}];await page.$('#page-source-file').onchange();await page.idle();
 await page.click('#visual-button');
 return {root,service,project,origin,page,envelopes,png};
}

async function submit(f){
 const {$}=f.page;
 $('#visual-layout-control').value='preserve';$('#visual-layout-control').onchange();
 $('#visual-requirements').value='将当前奖励截图改为青蓝纸质，保留全部功能内容、原位置、文字与数值';$('#visual-requirements').oninput();
 $('#visual-preserve-overlay').value='保留原图全部蒙层与模态前后关系';$('#visual-preserve-overlay').oninput();
 await f.page.click('#visual-save-input');
 assert.match($('#visual-input-review').textContent,/原奖励截图.*160.*96.*风格：修改.*布局：保留/);
 $('#visual-stop').value='取得一份返回即停；失败或未知停止核对';$('#visual-stop').oninput();
 await f.page.click('#visual-approve');await f.page.click('#visual-submit');
 assert.equal(f.envelopes.length,1);
 return f.envelopes[0];
}

async function callback(f,e,status,result,error){
 const response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,error,...(status==='completed'?{response:'确定性图片夹具返回，仅验证公开保存链',source:{host:'controlled',interface:'test image boundary',responseId:e.requestId}}:{})})});
 const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;
}

async function complete(f,e,{claimed=false}={}){
 if(!claimed)await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const raw=Buffer.from(JSON.stringify({image:f.png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw,{flag:'wx'});
 return callback(f,e,'completed',{projectId:f.project.id,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'base64',sha256:hash(f.png)}});
}

test('固定截图换风格从画布审阅保留项到比较采用，明确分析使用同一选稿且保存原图与人工编辑',async t=>{
 const f=await fixture(t),{page,service,project,png}=f,{$}=page;
 assert.equal($('#visual-source-mode').value,'screenshot');assert.equal($('#visual-layout-control').value,'change');
 assert.equal($('#visual-text-control').value,'preserve');
 assert.equal($('#visual-advanced').open??false,false);
 await page.click('#visual-back');await page.click('#add-text');
 const text=$('#text-form');text.elements.content.value='人工保留标题';await text.onsubmit({preventDefault(){},target:text});await page.idle();
 const manual=structuredClone(service.current(project.id).pages[0].instances);await page.click('#visual-button');
 const e=await submit(f),original=e.context.structureReference;
 assert.equal(original.sha256,hash(png));assert.equal(e.context.input.creationControls.style,'change');assert.equal(e.context.input.creationControls.layout,'preserve');
 assert.match(e.context.input.preservation.rules.text,/保留.*普通文字/);
 assert.match(e.context.parameters.prompt,/保留原功能文案和可读的数字展示/);
 assert.match(e.context.parameters.prompt,/布局控制：保留/);assert.match(e.context.input.preservation.rules.overlay,/全部蒙层/);
 assert.match(e.context.parameters.prompt,/蒙层：保留原图全部蒙层与模态前后关系/);
 assert.equal(e.context.approval.maxCalls,1);
 await complete(f,e);await page.poll();
 const candidate=service.current(project.id).visualDrafts.candidates[0];
 $('#visual-choice').value=candidate.id;await $('#visual-choice').onchange();
 assert.equal(f.envelopes.length,1);assert.equal(service.current(project.id).continuousCreation?.analyses.length??0,0);
 await page.click('#visual-select');assert.match($('#visual-status').textContent,/审核|保留/);assert.equal(service.current(project.id).visualDrafts.selection,null);
 await fillVisualReview(page);await page.click('#visual-select');
 const chosen=service.current(project.id).visualDrafts.selection;
 assert.equal(chosen.candidateId,candidate.id);assert.equal(f.envelopes.length,1);assert.deepEqual(service.current(project.id).pages[0].instances,manual);
 assert.deepEqual(await readFile(original.path),png);assert.equal(service.current(project.id).referencePlanning.approvals.length,0);
 await page.click('#visual-back');await page.click('#save-button');
 const cold=new ProjectService(f.root),saved=await cold.open(project.id);
 assert.equal(saved.visualDrafts.selection.candidateId,candidate.id);assert.equal(saved.visualDrafts.approvals[0].maxCalls,1);assert.deepEqual(saved.pages[0].instances,manual);
 await page.click('#reference-button');assert.equal(f.envelopes.length,1);await page.click('#continuous-adopt');
 assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].context.kind,'reference-analysis');assert.equal(f.envelopes[1].context.visualBasis.referenceId,chosen.referenceId);
 assert.equal(service.current(project.id).componentGeneration?.tasks?.length??0,0);
});

test('文字续作保留布局时核对实际采用版，失败后仍保留原采用决定',async t=>{
 const f=await fixture(t),{page,service,project}=f,{$}=page;
 const first=await submit(f);
 await complete(f,first);await page.poll();
 await fillVisualReview(page);await page.click('#visual-select');
 const selected=structuredClone(service.current(project.id).visualDrafts.selection);
 assert.ok(selected?.candidateId);
 await page.click('#visual-step-input');
 $('#visual-source-mode').value='text';await $('#visual-source-mode').onchange();await page.idle();
 await page.click('#visual-return-quick');
 $('#visual-functions').value='保留领取按钮和签到奖励';$('#visual-functions').oninput();
 $('#visual-requirements').value='使用绿色木纹';$('#visual-requirements').oninput();
 $('#visual-layout-control').value='preserve';$('#visual-layout-control').onchange();
 assert.match($('#visual-quick-review').textContent,/已采用.*版本 1/);
 await page.click('#visual-generate-one');
 assert.equal(f.envelopes.length,2,$('#visual-status').textContent);
 const next=f.envelopes[1];
 assert.equal(next.context.input.sourceCandidateId,selected.candidateId);
 await callback(f,next,'failed',undefined,'外部制作未成功');await page.poll();
 assert.match($('#visual-original-status').textContent,/外部制作未成功/);
 await page.click('#visual-edit-requirements');
 assert.equal($('#visual-requirements').value,'使用绿色木纹');
 assert.deepEqual((await new ProjectService(f.root).open(project.id)).visualDrafts.selection,selected);
});

test('截图换风格未知时返回保留原请求和输入，重提不重复派发且失败保留原截图',async t=>{
 const f=await fixture(t),{page,service,project,png}=f,{$}=page,e=await submit(f),before=structuredClone(e.context);
 await callback(f,e,'unknown',undefined,'原截图请求等待核对');await page.poll();
 assert.match($('#visual-original-status').textContent,/暂时无法确认原请求的执行结果/);
 await page.click('#visual-back');await page.click('#visual-button');assert.match($('#visual-requirements').value,/青蓝纸质/);
 assert.equal($('#visual-submit').disabled,true);await page.click('#visual-submit');assert.equal(f.envelopes.length,1);assert.match($('#visual-original-status').textContent,/原请求|核实/);
 let saved=await new ProjectService(f.root).open(project.id);assert.equal(saved.visualDrafts.attempts.length,1);assert.equal(saved.visualDrafts.requests[0].requestId,e.requestId);assert.deepEqual(saved.visualDrafts.attempts[0].context,before);
 await callback(f,e,'failed',undefined,'原工具明确失败，停止');await page.poll();
 assert.match($('#visual-original-status').textContent,/原工具明确失败/);
 const details=$('#visual-original-details');
 assert.equal(details.hidden,false);
 details.open=true;assert.equal(details.querySelector('p').textContent,e.requestId);
 await page.click('#visual-step-input');
 assert.match($('#visual-requirements').value,/青蓝纸质/);
 await page.click('#visual-back');assert.equal($('#editor').hidden,false);
 saved=await new ProjectService(f.root).open(project.id);assert.equal(saved.visualDrafts.candidates.length,0);assert.equal(saved.visualDrafts.requests[0].requestId,e.requestId);assert.deepEqual(await readFile(before.structureReference.path),png);assert.equal(f.envelopes.length,1);
});

test('截图已领取请求的迟到原返回保存为原版本候选，保护较新输入和人工编辑且不追加预算',async t=>{
 const f=await fixture(t),{page,service,project,png}=f,{$}=page,e=await submit(f);
 await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 await callback(f,e,'unknown',undefined,'等待同一原返回');await page.poll();
 await page.click('#visual-step-input');$('#visual-requirements').value='后续草稿改为暖金纸质，仍保留布局和文字';$('#visual-requirements').oninput();await page.click('#visual-save-input');
 const newDigest=service.current(project.id).visualDrafts.input.digest;
 await page.click('#visual-back');await page.click('#add-text');const text=$('#text-form');text.elements.content.value='等待期间的人工编辑';await text.onsubmit({preventDefault(){},target:text});await page.idle();
 const manual=structuredClone(service.current(project.id).pages[0].instances);
 const returned=await complete(f,e,{claimed:true});assert.equal(returned.application.status,'conflict');await page.poll();
 await page.click('#visual-button');const candidate=service.current(project.id).visualDrafts.candidates[0];$('#visual-choice').value=candidate.id;await $('#visual-choice').onchange();await page.click('#visual-select');
 assert.match($('#visual-status').textContent,/当前输入|范围|原图层|页面版本/);
 const saved=await new ProjectService(f.root).open(project.id);
 assert.equal(saved.visualDrafts.input.digest,newDigest);assert.equal(saved.visualDrafts.selection,null);assert.equal(saved.visualDrafts.attempts.length,1);assert.equal(saved.visualDrafts.approvals.length,1);assert.equal(saved.visualDrafts.approvals[0].maxCalls,1);
 assert.equal(candidate.requestId,e.requestId);assert.equal(candidate.inputDigest,e.context.inputDigest);assert.deepEqual(saved.pages[0].instances,manual);assert.deepEqual(await readFile(e.context.structureReference.path),png);assert.equal(f.envelopes.length,1);
});
