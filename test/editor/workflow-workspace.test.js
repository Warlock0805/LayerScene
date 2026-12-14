import {assertVisualFinishPrompt,controlledCanvasReview,fillVisualReview} from '../../test-support/visual-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {digest} from '../../src/editor/reference-planning.js';
import {canvasRestyleReview,canvasRestyleReviewResult} from '../../src/editor/visual-preservation.js';
import {canvasReviewIssueRows} from '../../src/editor/page-state.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t,storage){
 const root=await mkdtemp(join(tmpdir(),'ls-workflow-workspace-')),service=new ProjectService(root);
 const generatedImagesRoot=join(root,'generated_images');
 const project=await service.create({name:'创作工作区',width:720,height:1280});
 const envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,generatedImagesRoot,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){envelopes.push(envelope);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const page=await openEditorPage({origin,projectId:project.id,storage});
 return {page,project,service,origin,envelopes,generatedImagesRoot,server};
}

test('单张设计只在确认提交时核对 Codex 连接',async t=>{
 const {page,server,envelopes}=await fixture(t);t.after(()=>page.dispose());
 const checks=[];
 server.on('request',request=>{if(request.url==='/api/visual-codex/binding')checks.push(request.url);});
 await page.click('#visual-button');
 page.$('#visual-requirements').value='蓝色签到页面，展示领取按钮';
 await page.poll();
 assert.deepEqual(checks,[]);
 await page.click('#visual-generate-one');
 assert.ok(checks.length>0);
 assert.equal(envelopes.length,1);
});

test('单张文字设计先核对画幅、要求和停止条件，取消后可重开，重复确认只派发一次',async t=>{
 const {page,envelopes,project,origin}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');
 for(const [id,value] of Object.entries({functions:'签到和领取',requirements:'蓝色纸质',width:'640',height:'360','quick-budget':'2'})){
  const node=$('#visual-'+id);node.value=value;node.oninput();
 }
 const review=$('#visual-quick-review'),before=review?.textContent;
 assert.ok(review&&!review.hidden);
 assert.match(review.textContent,/创作工作区.*页面 1.*640 × 360/);
 assert.match(review.textContent,/文字描述/);
 assert.match(review.textContent,/签到和领取/);
 assert.match(review.textContent,/蓝色纸质/);
 assert.match(review.textContent,/最多 2 次.*审核通过.*停止/);
 await page.click('#visual-cancel-design');
 assert.equal($('#workflow-panel').hidden,true);
 assert.equal(envelopes.length,0);
 await page.click('#visual-button');
 assert.equal($('#visual-requirements').value,'蓝色纸质');
 assert.equal($('#visual-quick-review').textContent,before);
 await Promise.all([page.click('#visual-generate-one'),page.click('#visual-generate-one')]);
 assert.equal(envelopes.length,1,$('#visual-status').textContent);
 const {context}=envelopes[0];
 assert.equal(context.pageId,project.pages[0].id);
 assert.equal(context.input.width,640);assert.equal(context.input.height,360);
 assert.equal(context.approval.maxCalls,2);
 await completeVisual(origin,envelopes[0]);await page.poll();
 assert.equal($('#visual-revise-image').hidden,false);
});

test('单张原图设计切换整体视觉重生成和重新设计后，回到换风格保留原输入与风格参考',async t=>{
 const {page,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 async function upload(id,name){
  const file=$(id);file.files=[{name,size:png.length,png:png.toString('base64')}];await file.onchange();await page.idle();
 }
 await upload('#page-source-file','奖励原图.png');await page.click('#visual-button');
 await upload('#visual-reference-upload','蓝色风格.png');
 $('#visual-requirements').value='青蓝色，保留领取按钮';$('#visual-requirements').oninput();
 const mode=$('#visual-creation-mode');
 assert.match($('#visual-quick-review').textContent,/奖励原图.png.*换风格/);
 assert.match($('#visual-quick-review').textContent,/风格参考：蓝色风格.png/);
 for(const [value,layout] of [['scene-appearance','preserve'],['scene-redesign','change'],['visual-draft','preserve']]){
  mode.value=value;await mode.onchange();await page.idle();
  assert.equal($('#visual-layout-control').value,layout);
  assert.equal($('#visual-requirements').value,'青蓝色，保留领取按钮');
 }
 assert.equal($('#visual-source-mode').value,'screenshot');
 assert.match($('#visual-quick-review').textContent,/风格参考：蓝色风格.png/);
 await page.click('#visual-generate-one');
 assert.equal(envelopes.length,1,$('#visual-status').textContent);
 assert.equal(envelopes[0].context.input.creationControls.layout,'preserve');
 assert.equal(envelopes[0].context.structureReference.name,'奖励原图.png');
 assert.match(envelopes[0].context.parameters.prompt,/青蓝色，保留领取按钮/);
 assert.equal(envelopes[0].context.referenceBindings[0].reference.name,'蓝色风格.png');
});

async function changeSource(page,value){page.$('#visual-source-mode').value=value;await page.$('#visual-source-mode').onchange();await page.idle();}

test('自然语言创作只填写一处要求即可审阅目标范围预算，文字锁定与修改进入实际请求',async t=>{
 const {page,project,service,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');
 assert.equal($('#visual-advanced').open??false,false);
 $('#visual-requirements').value='设计暖色木质奖励页，包含奖励展示、领取按钮和100金币';$('#visual-requirements').oninput();
 $('#visual-advanced').open=true;
 assert.equal($('#visual-save-input').hidden,true);
 assert.equal($('#visual-enter-stepped').hidden,false);
 await page.click('#visual-enter-stepped');
 assert.equal($('#visual-save-input').hidden,false);
 assert.equal(service.current(project.id).visualDrafts?.input??null,null);
 await page.click('#visual-save-input');
 assert.equal($('#visual-steps').hidden,false);
 assert.equal($('#visual-generate-one').hidden,true);
 assert.equal($('#visual-approval-step').hidden,false);
 assert.equal(service.current(project.id).visualDrafts.input.functions,'设计暖色木质奖励页，包含奖励展示、领取按钮和100金币');
 assert.match($('#visual-input-review').textContent,/页面 1.*720.*1280/);
 await page.click('#visual-step-input');$('#visual-text-control').value='change';$('#visual-text-control').onchange();
 await page.click('#reference-button');await page.click('#visual-button');
 assert.equal($('#visual-text-control').value,'change');assert.equal($('#visual-requirements').value,'设计暖色木质奖励页，包含奖励展示、领取按钮和100金币');
 await page.click('#visual-save-input');await page.click('#visual-approve');await page.click('#visual-submit');
 assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.input.creationControls.text,'change');
 assert.match(envelopes[0].context.parameters.prompt,/文字控制：按明确要求修改/);
 assert.equal(envelopes[0].context.parameters.referenced_image_paths,undefined);
 assertVisualFinishPrompt(envelopes[0].context.parameters.prompt);
});

test('没有参考图的一键生图结束后可按原需求再提交，每个请求各追加一份默认成品感规则',async t=>{
 const {page,envelopes,origin}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');
 $('#visual-requirements').value='暖色木质签到界面，展示奖励与领取按钮';
 $('#visual-requirements').oninput();
 await page.click('#visual-generate-one');
 assert.equal(envelopes.length,1);
 const {approval,parameters}=envelopes[0].context;
 assert.equal(approval.canvasLayer,true);
 assert.equal(parameters.referenced_image_paths,undefined);
 assert.match(parameters.prompt,/暖色木质签到界面/);
 assertVisualFinishPrompt(parameters.prompt);
 await completeVisual(origin,envelopes[0]);await page.poll();
 await page.click('#visual-edit-requirements');
 await page.click('#visual-generate-one');
 assert.equal(envelopes.length,2);
 assert.notEqual(envelopes[1].requestId,envelopes[0].requestId);
 assert.notEqual(envelopes[1].context.approvalId,envelopes[0].context.approvalId);
 assert.equal(envelopes[1].context.parameters.prompt,parameters.prompt);
 assert.equal(envelopes[1].context.approval.maxCalls,5);
});

test('截图保留风格布局时同一自然语言输入可明确修改文案，冻结原图与修改要求',async t=>{
 const {page,project,service,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));$('#page-source-file').files=[{name:'奖励页.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 await page.click('#visual-button');$('#visual-style-control').value='preserve';$('#visual-style-control').onchange();
 assert.equal($('#visual-requirements').parentElement.hidden,false);
 const oldDefault='保留当前原图的全部功能内容、普通文案与数值';
 assert.equal($('#visual-functions').value,'沿用当前原图的页面功能和元素');
 assert.equal($('#visual-functions').parentElement.hidden,true);
 $('#visual-functions').value=oldDefault;
 $('#visual-text-control').value='change';$('#visual-text-control').onchange();await page.click('#visual-save-input');
 assert.notEqual($('#visual-functions').value,oldDefault);
 assert.match($('#visual-status').textContent,/文字修改要求/);assert.equal(envelopes.length,0);
 $('#visual-requirements').value='将领取按钮文案改为立即领取，100金币改为200金币';$('#visual-requirements').oninput();
 await page.click('#visual-save-input');await page.click('#visual-approve');
 const state=service.current(project.id).visualDrafts,{digest:currentDigest,...saved}=state.input;
 assert.equal(saved.functions,'沿用当前原图的页面功能和元素');
 // 模拟升级前已经保存并批准的截图输入。
 const legacyBody={...saved,functions:oldDefault},legacy={...legacyBody,digest:digest(legacyBody)};
 const approval=state.approvals.find(a=>a.inputDigest===currentDigest);
 Object.assign(approval,{input:structuredClone(legacy),inputDigest:legacy.digest});
 state.input=legacy;state.pageInputs[legacy.pageId]=structuredClone(legacy);
 await service.save(project.id);
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');
 assert.equal(reopened.$('#visual-functions').value,'沿用当前原图的页面功能和元素');
 assert.equal(reopened.$('#visual-functions').parentElement.hidden,true);
 await reopened.click('#visual-step-execution');await reopened.click('#visual-submit');
 assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.structureReference.name,'奖励页.png');
 const {prompt}=envelopes[0].context.parameters;
 assert.match(prompt,/将领取按钮文案改为立即领取，100金币改为200金币/);
 assert.match(prompt,/按明确要求修改普通文字与数值，其余功能文案和数字展示保留/);
 assert.ok(!prompt.includes(oldDefault));
 assert.equal(envelopes[0].context.inputDigest,legacy.digest);
 assert.equal(envelopes[0].context.approvalId,approval.id);
 assert.equal(envelopes[0].context.input.functions,oldDefault);
 assert.equal(envelopes[0].context.input.creationControls.layout,'preserve');
});

async function completeVisual(origin,envelope,{items={},omitReview=false,generatedImagesRoot}={}){
 const post=async(status,result)=>{const response=await fetch(origin+`/api/visual-codex/callback/${envelope.requestId}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${envelope.callback.token}`},body:JSON.stringify({requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status,response:'受控外部返回',source:{host:'controlled',interface:'test image boundary',responseId:envelope.requestId},result})});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 await post('running',{operation:'claim-dispatch',attemptId:envelope.context.attemptId,inputDigest:envelope.context.inputDigest,parameters:envelope.context.parameters});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),sha256=hash(png);
 const context=envelope.context,rawResultPath=context.storage.rawResultPath;
 let original={output:png.toString('base64')},source={pointer:'/output',encoding:'base64',sha256},generatedReturn;
 if(generatedImagesRoot){
  assert.equal(context.storage.returnProtocol,'native-png-return-v1');
  const native=join(generatedImagesRoot,'00000000-0000-0000-0000-000000000041'),file=join(native,`exec-${context.attemptId}.png`);
  await mkdir(native,{recursive:true});await writeFile(file,png,{flag:'wx'});
  original={image_url:'data:image/png;base64,'+png.toString('base64'),output_hint:`Generated images are saved to ${native} as ${file} by default.`,providerDetail:'保留其他返回字段'};
  source={pointer:'/image_url',encoding:'data-url',sha256};
  generatedReturn={template:JSON.stringify({...original,image_url:null})};
  await assert.rejects(readFile(rawResultPath),{code:'ENOENT'});
 }else await writeFile(rawResultPath,JSON.stringify(original),{flag:'wx'});
 const result=await post('completed',{projectId:context.projectId,pageId:context.pageId,inputDigest:context.inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,rawResultPath,rawResultSha256:hash(JSON.stringify(original)),png:source,...(generatedReturn?{generatedReturn}:{}),...(context.canvasReview&&!omitReview?{canvasReview:controlledCanvasReview(context,sha256,items)}:{})});
 if(generatedReturn){
  assert.equal(await readFile(rawResultPath,'utf8'),JSON.stringify(original));
  assert.deepEqual(await readFile(context.storage.candidatePngPath),png);
 }
 return result;
}

test('默认最多五次，独立审核阻断后自动沿用同一批准修订，审核通过后停止并入画布',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'原图.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();await page.click('#visual-button');
 assert.equal($('#visual-quick-budget').value,'5');
 $('#visual-requirements').value='保留布局，将按钮改为暖木材质';
 await page.click('#visual-generate-one');assert.equal(envelopes.length,1,$('#visual-status').textContent);
 const first=envelopes[0],initial=first.context.approval;
 assert.equal(initial.maxCalls,5);
 await completeVisual(origin,first,{items:{requirements:{status:'failed',evidence:'领取入口缺失',revisionInstruction:'恢复右下角领取入口'}}});
 for(let n=0;n<150&&envelopes.length<2;n++)await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(envelopes.length,2);
 const saved=service.current(project.id).visualDrafts.candidates[0],next=envelopes[1];
 assert.equal(next.context.approvalId,initial.id);
 assert.equal(next.context.parameters.referenced_image_paths[0],saved.path);
 assert.match(next.context.parameters.prompt,/恢复右下角领取入口/);
 assert.equal(service.current(project.id).pages[0].instances.length,0);
 const finished=await completeVisual(origin,next);assert.equal(finished.application.status,'applied');
 await page.poll();assert.equal(envelopes.length,2);
 assert.equal(service.current(project.id).pages[0].instances.length,1);
 assert.match($('#visual-original-status').textContent,/已用 2.*5|第 2.*放入/);
 await page.click('#visual-revise-image');assert.equal($('#visual-revision-budget').value,'5');
});

test('首次生图与修订共用次数，切换入口后按最后选择的五次提交',async t=>{
 const storage=new Map(),{page,project,origin,envelopes}=await fixture(t,storage),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-requirements').value='暖木奖励界面';
 await page.click('#visual-generate-one');await completeVisual(origin,envelopes[0]);await page.poll();
 await page.click('#visual-revise-image');
 $('#visual-revision-budget').value='3';$('#visual-revision-budget').oninput();
 await page.click('#visual-revision-back');await page.click('#visual-edit-requirements');
 const valueFromRevision=$('#visual-quick-budget').value;
 $('#visual-quick-budget').value='5';$('#visual-quick-budget').oninput();
 await page.click('#visual-view-progress');await page.click('#visual-revise-image');
 $('#visual-revision-requirements').value='领取按钮用暗铜材质';
 await page.click('#visual-submit-revision');
 assert.equal(envelopes.at(-1).context.approval.maxCalls,5,'曾在修订入口选过三次，也应按最近选择的五次提交');
 assert.equal(valueFromRevision,'3','在修订入口调整时首次生图入口也使用最新次数');
 await page.poll();assert.match($('#visual-original-status').textContent,/已用 0 \/ 5 次/);
 const reopened=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');
 assert.equal(reopened.$('#visual-quick-budget').value,'5');assert.equal(reopened.$('#visual-revision-budget').value,'5');
});

test('旧版两入口存有不同次数时，保留首次入口值并统一显示',async t=>{
 const {page,project,origin}=await fixture(t);t.after(()=>page.dispose());
 const storage=new Map([[`layerscene-visual-input-${project.id}-${project.pages[0].id}`,JSON.stringify({quickMaxCalls:'7',revisionMaxCalls:'3'})]]);
 const reopened=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');
 assert.equal(reopened.$('#visual-quick-budget').value,'7');assert.equal(reopened.$('#visual-revision-budget').value,'7');
});

test('修订次数包含首张，耗尽后保留候选与原画布，多次核对也不重派',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const pageState=()=>service.current(project.id).pages[0];
 await page.click('#visual-button');$('#visual-requirements').value='暖木奖励界面';
 await page.click('#visual-generate-one');await completeVisual(origin,envelopes[0]);await page.poll();
 const originalLayer=pageState().instances[0];
 await page.click('#visual-revise-image');$('#visual-revision-requirements').value='将右下角领取按钮改为暗铜';
 $('#visual-revision-budget').value='2';await page.click('#visual-submit-revision');
 const first=envelopes[1];assert.equal(first.context.approval.maxCalls,2);
 const finding={requirements:{status:'failed',evidence:'右下角领取按钮仍为亮金',revisionInstruction:'把领取按钮换为暗铜'},
  'material-consistency':{status:'advice',evidence:'背景木纹稍密',revisionInstruction:'减少背景木纹'}};
 await completeVisual(origin,first,{items:finding});
 for(let n=0;n<150&&envelopes.length<3;n++)await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(envelopes.length,3);
 const second=envelopes[2];assert.equal(second.context.approvalId,first.context.approvalId);
 assert.match(second.context.parameters.prompt,/把领取按钮换为暗铜/);
 assert.doesNotMatch(second.context.parameters.prompt,/减少背景木纹/);
 await completeVisual(origin,second,{items:finding});await page.poll();await page.poll();
 assert.equal(envelopes.length,3);assert.deepEqual(pageState().instances,[originalLayer]);
 assert.match($('#visual-original-status').textContent,/已用 2 \/ 2.*用完.*最后一张已保留/);
});

test('有具体阻断但仍有关键项待核实时，保留首张并停止自动修订',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-requirements').value='横版木质奖励界面';
 await page.click('#visual-generate-one');
 await completeVisual(origin,envelopes[0],{items:{requirements:{status:'failed',evidence:'领取入口缺失'},layout:{status:'uncertain',evidence:'主操作区位置尚无法核对'}}});
 await page.poll();await page.poll();
 assert.equal(envelopes.length,1);assert.equal(service.current(project.id).pages[0].instances.length,0);
 assert.match($('#visual-original-status').textContent,/已用 1 \/ 5.*关键审核项待核实/);
});

test('排队中的自动修订遇到更换原图时停止，保留已用的一次和原候选',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-requirements').value='暖木奖励界面';
 await page.click('#visual-generate-one');
 await completeVisual(origin,envelopes[0],{items:{requirements:{status:'failed',evidence:'领取入口缺失'}}});
 for(let n=0;n<150&&envelopes.length<2;n++)await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(envelopes.length,2);
 const next=envelopes[1],c=next.context;
 await page.click('#visual-back');await page.click('#page-source-choose');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'更换原图.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();
 const response=await fetch(next.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${next.callback.token}`},
  body:JSON.stringify({requestId:next.requestId,targetThreadId:next.targetThreadId,status:'running',result:{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters}})});
 const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));
 assert.equal(value.status,'failed');assert.equal(value.application.dispatchGranted,false);
 const state=service.current(project.id);assert.equal(state.visualDrafts.attempts.filter(attempt=>attempt.dispatchedAt).length,1);
 assert.equal(state.visualDrafts.candidates.length,1);assert.equal(state.pages[0].instances[0].name,'更换原图.png');
 await page.click('#visual-button');await page.poll();
 assert.match($('#visual-original-status').textContent,/已用 1 \/ 5.*原图、需求或主聊天已变化/);
});

test('保留图标和文字的要求不会增加重绘验收，文案替换仍通过可见内容核对',()=>{
 const {checks}=canvasRestyleReview({visualRequirements:'整体改为暗铜风格，保留原图标；文字改为新手福利。'},[]);
 assert.deepEqual(checks.filter(check=>check.blocking).map(check=>check.id),['layout','requirements']);
 assert.match(checks.find(check=>check.id==='requirements').requirement,/文案.*点击行为.*交互验证/);
});

test('普通展示数字与区域红点可以调整，明确指定的内容仍按本次要求审核',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'提醒与资源.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();await page.click('#visual-button');
 $('#visual-requirements').value='在同一功能布局下改用暗铜材质';
 await page.click('#visual-generate-one');assert.equal(envelopes.length,1,$('#visual-status').textContent);
 const first=envelopes[0],initialCheck=first.context.canvasReview.checks.find(item=>item.id==='requirements').requirement;
 assert.match(first.context.parameters.prompt,/普通展示数值.*可读的数字.*允许.*不同/);
 assert.match(first.context.parameters.prompt,/提醒.*对应功能区域.*位置、数量和样式/);
 assert.match(initialCheck,/数字缺失或变成乱码、文字.*提醒缺失或归错功能区域/);
 assert.match(initialCheck,/同一状态内允许填充比例变化/);
 const passed=await completeVisual(origin,first,{items:{requirements:{status:'pass',evidence:'金币从122改为128，仍为可读数字；进度约53%，状态易辨；底栏提醒由图标右上感叹号改为同区域内红点。'}}});
 assert.equal(passed.application.status,'applied');await page.poll();
 await page.click('#visual-revise-image');$('#visual-revision-budget').value='1';
 $('#visual-revision-requirements').value='将金币明确改为99，在布阵按钮上方保留一个红色感叹号，蓝条明确显示为25%';
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,2,$('#visual-status').textContent);
 const revised=envelopes[1],revisionCheck=revised.context.canvasReview.checks.find(item=>item.id==='requirements').requirement;
 assert.match(revised.context.parameters.prompt,/金币明确改为99.*布阵按钮上方保留一个红色感叹号.*蓝条明确显示为25%/);
 assert.match(revisionCheck,/明确指定的数值、比例或提醒.*按要求/);
 const failure=await completeVisual(origin,revised,{items:{requirements:{status:'failed',evidence:'金币为99，布阵按钮上方有红色感叹号；蓝条约35%，不符合指定的25%。'}}});
 assert.equal(failure.application.status,'review-failed');
 assert.equal(service.current(project.id).pages[0].instances.length,1);
});

test('重绘审核以实际改动和功能身份为准，把可读的小字微差作为建议',()=>{
 const review=canvasRestyleReview({visualRequirements:'重绘所有图标、关卡地块、士兵。所有文字调整为指定风格。'},[]);
 const check=id=>review.checks.find(item=>item.id===id).requirement;
 assert.equal(review.protocol,'canvas-restyle-review-v3');
 assert.match(check('icons'),/底板.*材质.*实质.*功能符号/);
 assert.match(check('lettering'),/可读.*小字.*优化建议/);
 assert.match(check('requirements'),/功能身份.*状态.*文案/);
 assert.match(check('characters'),/保留.*身份/);
 const context={inputDigest:'input',canvasReview:review};
 const evaluate=items=>canvasRestyleReviewResult(context,'candidate','executor',controlledCanvasReview(context,'candidate',items));
 const lettering={status:'advice',evidence:'主要文字风格已调整，可读进度数字仍可优化字形。'};
 assert.equal(evaluate({lettering}).status,'pass');
 assert.equal(evaluate({lettering,requirements:{status:'failed',evidence:'蓝盔持盾小兵被画成带轮器械。'}}).status,'failed');
 context.autoRepairOf='previous-reviewed-request';
 assert.equal(evaluate({requirements:{status:'advice',evidence:'领取入口尚须核对。'}}).status,'uncertain');
 assert.equal(evaluate({'material-consistency':{status:'advice',evidence:'铜边光泽可再收一些。'}}).status,'pass');
 delete context.autoRepairOf;
 context.canvasReview={...review,protocol:'canvas-restyle-review-v2'};
 assert.equal(evaluate({lettering}).status,'uncertain');
});

test('审核展示折叠历史重复项并保留独有阻断和待核实项',()=>{
 const blocker={id:'requirements',status:'failed',blocking:true,issueKey:'title',evidence:'标题仍用旧文案。'};
 const duplicate={id:'prior-issues',status:'failed',blocking:true,issueKey:'title',evidence:'原问题复核确认标题沿用旧文案。'};
 const optional={id:'material-consistency',status:'failed',blocking:false,evidence:'铜边高光偏亮。'};
 const pending={id:'revision-scope',status:'advice',blocking:true,evidence:'还需核对圈选外围。'};
 const rows=items=>canvasReviewIssueRows({reviewerId:'受控审核者',items},true);
 assert.deepEqual(rows([duplicate,blocker,optional,pending]).map(({id,outcome})=>[id,outcome]),[
  ['requirements','blocking'],['revision-scope','pending'],['material-consistency','advice'],
 ]);
 assert.deepEqual(rows([blocker,{...duplicate,duplicateIssueKeys:['title','flag-count']},optional]).map(row=>row.id),
  ['requirements','prior-issues','material-consistency'],'复核仍有独有阻断原因时保留');
 assert.deepEqual(rows([optional,{...optional,id:'lighting-hierarchy',evidence:' 铜边高光偏亮 '}]).map(row=>row.id),
  ['material-consistency'],'旧回执无问题编号时合并相同的观察');
});

test('修订按要求预览和发送原图、风格或结构参考，移除与手动选择优先',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const fixtureFile=name=>({name,size:png.length,png:png.toString('base64')});
 const upload=async (selector,name)=>{const node=$(selector);node.files=[fixtureFile(name)];await node.onchange();await page.idle();};
 await upload('#page-source-file','功能原图.png');
 await page.click('#visual-button');
 await upload('#visual-reference-upload','历史风格.png');
 $('#visual-reference-scope-1').value='图标';$('#visual-reference-scope-1').oninput();
 await upload('#visual-reference-upload','历史结构.png');
 $('#visual-reference-purpose-2').value='layout';$('#visual-reference-purpose-2').onchange();
 await upload('#visual-reference-upload','标题风格.png');
 $('#visual-reference-scope-3').value='标题';$('#visual-reference-scope-3').oninput();
 $('#visual-requirements').value='创作战役界面，保留全部入口';$('#visual-requirements').oninput();
 await page.click('#visual-generate-one');
 assert.equal(envelopes.length,1);
 const first=envelopes[0].context,style=first.referenceBindings.find(row=>row.purpose==='style').reference;
 const layout=first.referenceBindings.find(row=>row.purpose==='layout').reference;
 await completeVisual(origin,envelopes[0]);await page.poll();
 const base=service.current(project.id).visualDrafts.candidates[0];
 await page.click('#visual-revise-image');
 const setRequirements=value=>{const input=$('#visual-revision-requirements');input.value=value;input.oninput();};
 setRequirements('只降低按钮亮边，保留布局和风格。');
 assert.equal($('#visual-revision-auto-style'),null);
 assert.equal($('#visual-revision-auto-layout'),null);
 setRequirements('按上次风格参考改善外观。');
 assert.equal($('#visual-revision-replace-auto-style').value,'');
 assert.equal($('#visual-submit-revision').disabled,true);
 assert.equal(envelopes.length,1);
 setRequirements('按原图恢复战场单位数量与身份，按上次风格参考重绘图标，保留布局。');
 assert.match($('#visual-revision-attachment-summary').textContent,/功能与状态参考：功能原图.*风格参考：历史风格/);
 assert.equal($('#visual-revision-auto-layout'),null);
 setRequirements('按原图恢复战场单位数量与身份，按上次风格参考重绘图标，按结构参考调整布局。');
 assert.match($('#visual-revision-attachment-summary').textContent,/结构参考：历史结构/);
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,2);
 const revision=envelopes[1].context;
 assert.deepEqual(revision.parameters.referenced_image_paths,[base.path,first.structureReference.path,style.path,layout.path]);
 assert.match(revision.parameters.prompt,/第 2 张是功能与状态参考.*身份/);
 assert.match(revision.parameters.prompt,/第 3 张是整体风格参考/);
 assert.match(revision.parameters.prompt,/第 4 张是结构参考.*仅为本次要求调整的目标/);
 await completeVisual(origin,envelopes[1]);await page.poll();
 const newBase=service.current(project.id).visualDrafts.candidates.at(-1);
 await page.click('#visual-revise-image');
 setRequirements('按原图恢复战场单位，按之前的风格参考修改，并按结构参考调整布局。');
 assert.ok($('#visual-revision-auto-content'));assert.ok($('#visual-revision-auto-style'));assert.ok($('#visual-revision-auto-layout'));
 await page.click('#visual-revision-remove-auto-content');
 await upload('#visual-revision-reference-upload','手动新风格.png');
 assert.equal($('#visual-revision-auto-style'),null);
 assert.match($('#visual-revision-attachment-summary').textContent,/手动新风格/);
 await page.click('#visual-revision-replace-auto-layout');
 await page.click('#visual-revision-replace-auto-layout-option-'+first.structureReference.id);
 setRequirements('按原图恢复战场单位，调整左侧入口的样式。');
 assert.match($('#visual-revision-attachment-summary').textContent,/结构参考：功能原图/);
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,3,$('#visual-status').textContent);
 const final=envelopes[2].context,manual=final.referenceBindings.find(row=>row.purpose==='style').reference;
 assert.equal(manual.name,'手动新风格.png');
 assert.deepEqual(final.parameters.referenced_image_paths,[newBase.path,manual.path,first.structureReference.path]);
 assert.deepEqual(final.canvasReview.images.map(image=>image.purpose),['revision-source','style','layout']);
 assert.ok(!final.parameters.referenced_image_paths.includes(layout.path));
});

test('修订已生成图片只发送选中版本和本次要求，可按用途添加本次参考',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');
 $('#visual-requirements').value='首次生成使用厚金边和密集花纹';$('#visual-requirements').oninput();
 await page.click('#visual-generate-one');assert.equal(envelopes.length,1);
 await completeVisual(origin,envelopes[0]);await page.poll();
 const base=service.current(project.id).visualDrafts.candidates[0];
 assert.equal($('#visual-revise-image').hidden,false);
 await page.click('#visual-revise-image');
 assert.equal($('#visual-input-step').hidden,true);
 assert.equal($('#visual-revision-step').hidden,false);
 assert.match($('#visual-revision-preview').src,new RegExp(base.id));
 assert.equal($('#visual-revision-requirements').value,'');
 $('#visual-revision-requirements').value='按原图恢复文案';$('#visual-revision-requirements').oninput();
 assert.equal($('#visual-revision-replace-auto-content').value,'');
 assert.equal($('#visual-submit-revision').disabled,true);
 $('#visual-revision-requirements').value='只把领取按钮边框改薄';$('#visual-revision-requirements').oninput();
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,2);
 const {context}=envelopes[1];
 assert.equal(context.input.revisionOf,base.id);
 assert.equal(context.parentVersionId,base.id);
 assert.deepEqual(context.parameters.referenced_image_paths,[base.path]);
 assert.match(context.parameters.prompt,/本次修改要求：只把领取按钮边框改薄/);
 assert.doesNotMatch(context.parameters.prompt,/密集花纹|布局控制|换题材/);
 assertVisualFinishPrompt(context.parameters.prompt);
 assert.ok(context.canvasReview.checks.some(check=>check.id==='requirements'&&check.blocking));
 await completeVisual(origin,envelopes[1]);await page.poll();
 const revised=service.current(project.id).visualDrafts.candidates.at(-1);
 await page.click('#visual-revise-image');
 assert.match($('#visual-revision-preview').src,new RegExp(revised.id));
 assert.equal($('#visual-revision-requirements').value,'');
 const png=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 const upload=$('#visual-revision-reference-upload');
 upload.files=[{name:'本次按钮参考.png',size:png.length,png:png.toString('base64')}];await upload.onchange();await page.idle();
 $('#visual-revision-reference-purpose-1').value='component';$('#visual-revision-reference-purpose-1').onchange();
 $('#visual-revision-reference-scope-1').value='领取按钮';$('#visual-revision-reference-scope-1').oninput();
 $('#visual-revision-requirements').value='仅替换按钮底板材质';$('#visual-revision-requirements').oninput();
 $('#visual-revision-region-mode').value='region';$('#visual-revision-region-mode').onchange();
 const map=$('#visual-revision-region-map');
 $('#visual-revision-region-image').getBoundingClientRect=()=>({left:0,top:0,width:revised.width,height:revised.height});
 map.onpointerdown({clientX:4,clientY:6,pointerId:1,button:0,preventDefault(){}});
 map.onpointerup({clientX:18,clientY:22,pointerId:1,preventDefault(){}});
 await page.click('#visual-revision-back');await page.click('#visual-revise-image');
 assert.equal($('#visual-revision-requirements').value,'仅替换按钮底板材质');
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,3,$('#visual-status').textContent);
 const scoped=envelopes[2].context,reference=scoped.referenceBindings[0].reference;
 assert.deepEqual(scoped.parameters.referenced_image_paths,[revised.path,reference.path]);
 assert.deepEqual(scoped.input.revisionRegion,{x:4,y:6,width:14,height:16});
 assert.match(scoped.parameters.prompt,/第 2 张是局部组件参考.*适用范围：领取按钮/);
 assert.match(scoped.parameters.prompt,/圈选范围.*x=4，y=6，宽=14，高=16/);
 assertVisualFinishPrompt(scoped.parameters.prompt);
 assert.ok(scoped.canvasReview.checks.some(check=>check.id==='revision-references'&&check.blocking));
 assert.deepEqual(await readFile(reference.path),png);
 const rejection=await completeVisual(origin,envelopes[2],{items:{
  'revision-scope':{status:'failed',evidence:'圈选范围以外的领取说明被删去。'},
 }});
 assert.equal(rejection.application.status,'review-failed');
 assert.equal(service.current(project.id).pages[0].instances.length,2,'越界修订留作候选，原有图层保留');
 await service.open(project.id);
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');
 assert.equal(reopened.$('#visual-edit-requirements').textContent,'重新生成');
 await reopened.click('#visual-edit-requirements');
 assert.equal(reopened.$('#visual-requirements').value,'首次生成使用厚金边和密集花纹');
 assert.equal(reopened.$('#visual-reference-purpose-1'),null,'本次修订参考不混入完整创作表单');
 assert.equal(envelopes.length,3);
});

test('双参考换题材允许调整布局，风格偏离或旧题材残留均阻止自动入画布',async t=>{
 const {page,service,project,origin,envelopes,generatedImagesRoot}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const original=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const style=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 const file=(name,png)=>({name,size:png.length,png:png.toString('base64')});
 $('#page-source-file').files=[file('三国原图.png',original)];
 await $('#page-source-file').onchange();await page.idle();await page.click('#visual-button');
 const upload=$('#visual-reference-upload');upload.files=[file('结构参考.png',original)];await upload.onchange();await page.idle();
 $('#visual-reference-purpose-1').value='layout';$('#visual-reference-purpose-1').onchange();
 const layoutNotes='排除结构图的亮金粗框、龙饰和光轨。';
 $('#visual-reference-notes-1').value=layoutNotes;$('#visual-reference-notes-1').oninput();
 upload.files=[file('传奇风格.png',style)];await upload.onchange();await page.idle();
 const styleNotes='标题、主按钮、两侧图标和底栏按第2张的暗金细框、黑红底板和字体重绘。';
 $('#visual-reference-notes-2').value=styleNotes;$('#visual-reference-notes-2').oninput();
 $('#visual-style-control').value='change';$('#visual-style-control').onchange();
 $('#visual-layout-control').value='change';$('#visual-layout-control').onchange();
 $('#visual-text-control').value='change';$('#visual-text-control').onchange();
 const requirement='修改兔年大吉为“新手福利”，所有图标、士兵、文字、背景都进行修改为符合“传奇”题材。';
 $('#visual-requirements').value=requirement;
 $('#visual-quick-budget').value='1';
 $('#visual-requirements').oninput();await page.click('#visual-generate-one');
 assert.equal(envelopes.length,1,$('#visual-status').textContent);
 const {context}=envelopes[0],{prompt,referenced_image_paths:paths}=context.parameters;
 const [originalRole,styleRole,layoutRole,userPrompt]=prompt.split('\n');
 assert.match(originalRole,/^第 1 张是原图.*保留资源图标的含义.*数字展示.*区域提醒.*选中与锁定状态/);
 assert.match(styleRole,/^第 2 张是整体风格参考.*标题、主按钮、两侧图标和底栏.*按本图.*边框.*底板.*字形.*重绘/);
 assert.ok(styleRole.includes(styleNotes));
 assert.match(layoutRole,/^第 3 张是结构参考，只参考各大区域的相对位置，区域内可以重新布局。.*边框.*雕饰.*光轨.*排除/);
 assert.ok(layoutRole.includes(layoutNotes));
 assert.equal(userPrompt,'本次需求：'+requirement);
 assert.equal(prompt.split(requirement).length-1,1);
 assert.match(prompt,/换题材[^\n]*标题[^\n]*角色[^\n]*图标[^\n]*关卡地块[^\n]*背景/);
 assert.doesNotMatch(prompt,/SHA-256|授权探索范围|原图的页面功能和元素|保留未明确指定修改的原美术|重绘项目|逐项审核|锁定.*外框/);
 assert.deepEqual(paths,[context.structureReference.path,...['style','layout'].map(purpose=>context.referenceBindings.find(binding=>binding.purpose===purpose).reference.path)]);
 for(const [index,contents] of [original,style,original].entries())assert.deepEqual(await readFile(paths[index]),contents);
 assert.deepEqual(context.canvasReview.images.map(image=>image.path),paths);
 const parameterBytes=await readFile(join(context.storage.directory,'tool-parameters.json'));
 assert.deepEqual(JSON.parse(parameterBytes.toString('utf8')),context.parameters);
 assert.equal(createHash('sha256').update(parameterBytes).digest('hex'),context.storage.parametersSha256);
 assertVisualFinishPrompt(prompt);
 const layoutCheck=context.canvasReview.checks.find(check=>check.id==='layout');
 assert.match(layoutCheck.requirement,/大区域的相对位置.*区域内可以重新布局/);
 assert.doesNotMatch(layoutCheck.requirement,/控件.*相对尺寸|外框/);
 assert.equal(context.canvasReview.checks.find(check=>check.id==='style').blocking,true);
 assert.match(context.canvasReview.checks.find(check=>check.id==='requirements').requirement,/题材.*标题.*角色.*关卡地块.*背景/);
 const current=()=>service.current(project.id);
 const rejectAttempt=async(items,assertReview)=>{
  const result=await completeVisual(origin,envelopes.at(-1),{generatedImagesRoot,items});
  assert.equal(result.application.status,'review-failed');await page.poll();
  const base=current().visualDrafts.candidates.at(-1);
  assert.equal(current().pages[0].instances.length,0);
  assert.match($('#visual-canvas-review').textContent+$('#visual-canvas-review').querySelector('h3').textContent,/未通过/);
  assertReview?.($('#visual-canvas-review').querySelectorAll('li').map(item=>item.textContent),base.canvasReview);
  await page.click('#visual-revise-image');
  assert.match($('#visual-revision-preview').src,new RegExp(base.id));
  assert.equal($('#visual-revision-requirements').value,'');
  if(envelopes.length===2){
   const styleId=context.referenceBindings.find(binding=>binding.purpose==='style').referenceId;
   await page.click('#visual-revision-reference-add');
   assert.equal($('#visual-revision-reference-image-1').value,'','添加参考用途后由用户明确选择图片');
   await page.click('#visual-revision-reference-image-1');
   await page.click('#visual-revision-reference-image-1-option-'+styleId);
  }
  const hasStyle=envelopes.length===2;
  $('#visual-revision-requirements').value='修正审核指出的问题，保留其余内容。';$('#visual-revision-requirements').oninput();
  $('#visual-revision-budget').value='1';
  await page.click('#visual-submit-revision');
  const next=envelopes.at(-1).context;
  assert.equal(next.creationSourceCandidate.id,base.id);
  assert.equal(next.parentVersionId,base.id);
  assert.deepEqual(next.parameters.referenced_image_paths,hasStyle?[base.path,paths[1]]:[base.path]);
  assert.deepEqual(next.canvasReview.images.map(image=>image.purpose),hasStyle?['revision-source','style']:['revision-source']);
  if(hasStyle)assert.match(next.parameters.prompt,/整体风格参考，为本次明确修改目标在适用范围内提供外观依据/);
  assert.ok(next.canvasReview.checks.some(check=>check.id==='prior-issues'&&check.blocking));
  assert.equal(next.canvasReview.images[0].sha256,base.sha256);
  assert.match(next.parameters.prompt,/^第 1 张是本次实际修改底图（所选生成版本）/);
 };
 await rejectAttempt({style:{status:'failed',evidence:'整体仍沿用结构图的明亮红金楼阁和光轨。'},
  layout:{status:'failed',evidence:'主操作区挪到了资源区上方。'}});
 assert.equal(envelopes.length,2);
 assert.doesNotMatch(envelopes[1].context.parameters.prompt,/结构参考|外框对齐底图|新手福利|光轨。作为/);
 await rejectAttempt({
  requirements:{status:'failed',evidence:'关卡标题仍是赤壁之战。',issueKey:'campaign-title'},
  'revision-scope':{status:'failed',evidence:'底栏抽卡正卡上的募字被替换。',issueKey:'bottom-card'},
  'prior-issues':{status:'failed',evidence:'复核重复记录了关卡标题和抽卡卡面。',duplicateIssueKeys:['campaign-title','bottom-card']},
  'lighting-hierarchy':{status:'failed',evidence:'福利入口的高光还可略收。',issueKey:'bonus-light'},
 },(rows,review)=>{
  assert.equal(rows.filter(row=>row.startsWith('阻止入画布')).length,2);
  assert.equal(rows.filter(row=>row.startsWith('优化建议')).length,1);
  assert.ok(rows.some(row=>row.startsWith('阻止入画布')&&row.includes('赤壁之战')));
  assert.ok(rows.some(row=>row.startsWith('优化建议')&&row.includes('福利入口')));
  assert.ok(!rows.some(row=>row.includes('复核重复记录')));
  assert.deepEqual(review.items.find(item=>item.id==='prior-issues').duplicateIssueKeys,['campaign-title','bottom-card']);
 });
 assert.equal(envelopes.length,3);
 const passed=await completeVisual(origin,envelopes[2],{generatedImagesRoot,items:{
  layout:{status:'pass',evidence:'顶部与中央区域关系符合参考，中央区内部重新布局，功能可见且控件无重叠。'},
  'lighting-hierarchy':{status:'advice',evidence:'次要入口高光还可降低。'},
 }});
 assert.equal(passed.application.status,'applied');await page.poll();
 assert.equal(current().pages[0].instances.length,1);
 assert.equal(current().visualDrafts.candidates.at(-1).canvasReview.status,'pass');
});

test('换风格生图仅在关键项不通过时阻止入画布，返修指令简洁且只进入提示词一次',async t=>{
 const {page,service,project,origin,envelopes,generatedImagesRoot}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'布局底图.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();await page.click('#visual-button');
 $('#visual-reference-upload').files=[{name:'风格参考.png',size:png.length,png:png.toString('base64')}];
 await $('#visual-reference-upload').onchange();await page.idle();
 $('#visual-layout-control').value='preserve';$('#visual-layout-control').onchange();
 $('#visual-requirements').value='保留布局，按参考图重绘所有图标、关卡地块、士兵和字形，兔年大吉改为新手福利。';$('#visual-requirements').oninput();
 $('#visual-quick-budget').value='1';
 await page.click('#visual-generate-one');assert.equal(envelopes.length,1);
 const first=envelopes[0],context=first.context;
 assert.match(context.parameters.prompt,/关键功能控件.*外框位置和宽高/);
 assert.match(context.parameters.prompt,/本次需求：保留布局，按参考图重绘所有图标、关卡地块、士兵和字形/);
 assert.deepEqual(context.canvasReview.checks.map(check=>check.id),['layout','style','icons','terrain','characters','lettering','requirements','display-details','icon-readability','lighting-hierarchy','material-consistency']);
 assert.deepEqual(context.canvasReview.checks.filter(check=>check.blocking).map(check=>check.id),['layout','style','icons','terrain','characters','lettering','requirements']);
 assert.deepEqual(context.canvasReview.images.map(image=>image.path),context.parameters.referenced_image_paths);
 assertVisualFinishPrompt(context.parameters.prompt);
 const evidence='第2关和第4关仍是原图的银灰六边形，青色连线和盾牌轮廓没有变化。';
 const revisionInstruction='重绘第2关和第4关的银灰徽章，用旧铜底板，保持原外框。';
 const failed=await completeVisual(origin,first,{items:{
  terrain:{status:'failed',evidence,revisionInstruction,issueKey:'stage-badges'},
  'material-consistency':{status:'failed',evidence:'第2和第4关的徽章仍沿用原材质。',revisionInstruction:'统一第2和第4关徽章的暗铜材质。',issueKey:'stage-badges'},
 }});
 assert.equal(failed.application.status,'review-failed');await page.poll();
 const current=()=>service.current(project.id);
 assert.equal(current().pages[0].instances.length,0);
 assert.equal(current().visualDrafts.candidates[0].canvasReview.status,'failed');
 assert.equal($('#visual-canvas-review').hidden,false);
 assert.ok($('#visual-canvas-review').querySelectorAll('li').some(item=>item.textContent.includes(evidence)));
 assert.equal($('#visual-canvas-review').querySelectorAll('li').filter(item=>item.textContent.includes('徽章')||item.textContent.includes(evidence)).length,1);
 await page.click('#visual-revise-image');
 assert.equal($('#visual-revision-requirements').value,'');
 await page.click('#visual-adopt-review');
 assert.ok($('#visual-revision-requirements').value.includes(revisionInstruction));
 assert.ok(!$('#visual-revision-requirements').value.includes(evidence));
 assert.ok(!$('#visual-revision-requirements').value.includes('统一第2和第4关徽章的暗铜材质。'));
 assert.equal(envelopes.length,1);
 const edited='只把第2关和第4关徽章改成哑光暗铜，保持原外框。';
 $('#visual-revision-requirements').value=edited;$('#visual-revision-requirements').oninput();
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,2);
 const repairPrompt=envelopes[1].context.parameters.prompt;
 assert.equal(repairPrompt.split(edited).length-1,1);
 assert.ok(!repairPrompt.includes(revisionInstruction));
 assert.ok(!repairPrompt.includes(evidence));
 const unconfirmed=await completeVisual(origin,envelopes[1],{omitReview:true});
 assert.equal(unconfirmed.application.status,'review-unconfirmed');await page.poll();
 assert.equal(current().pages[0].instances.length,0);assert.equal(current().visualDrafts.candidates.length,2);
 assert.equal($('#visual-canvas-review').hidden,false);
 assert.equal($('#visual-canvas-review').querySelectorAll('li').length,0,'缺少审核回执时只显示等待状态，不显示占位检查项');
 assert.match($('#visual-original-status').textContent,/等待独立审核.*回传/);
 await page.click('#visual-revise-image');
 $('#visual-revision-requirements').value=edited;$('#visual-revision-requirements').oninput();
 await page.click('#visual-submit-revision');assert.equal(envelopes.length,3);
 assert.ok(envelopes[2].context.canvasReview.checks.find(check=>check.id==='prior-issues').requirement.includes(evidence));
 for(const {context} of envelopes)assertVisualFinishPrompt(context.parameters.prompt);
 const advice='开始游戏周围的金光略强，可以压低装饰亮度。';
 const smallText='标题与主文字已重绘，顶部可读的 3 和 4 仅有笔画微差。';
 const passed=await completeVisual(origin,envelopes[2],{generatedImagesRoot,items:{
  'icon-readability':{status:'advice',evidence:smallText,revisionInstruction:'对齐顶部小号进度数字的笔画。',issueKey:'progress-font'},
  'lighting-hierarchy':{status:'failed',evidence:advice},
 }});await page.poll();
 assert.equal(passed.application.status,'applied');
 assert.equal(current().pages[0].instances.length,1);
 assert.equal(current().visualDrafts.candidates[2].canvasReview.status,'pass');
 assert.equal($('#visual-canvas-review').querySelector('h3').textContent,'关键项通过，有优化建议');
 assert.ok($('#visual-canvas-review').querySelectorAll('li').some(item=>item.textContent.includes('优化建议')&&item.textContent.includes(advice)));
 assert.ok($('#visual-canvas-review').querySelectorAll('li').some(item=>item.textContent.includes('优化建议')&&item.textContent.includes(smallText)));
 await page.click('#visual-revise-image');await page.click('#visual-adopt-review');
 assert.ok($('#visual-revision-requirements').value.includes('对齐顶部小号进度数字的笔画。'));
});

test('生图放入画布后继续创作默认使用生成版本，也可切回导入原图',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'首次导入.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();
 await page.click('#visual-button');
 $('#visual-requirements').value='重画当前界面为木质风格';$('#visual-requirements').oninput();
 await page.click('#visual-generate-one');
 assert.equal(envelopes.length,1);
 const original=envelopes[0].context.structureReference;
 await completeVisual(origin,envelopes[0]);await page.poll();
 const first=service.current(project.id).visualDrafts.candidates[0];
 assert.ok(first.canvasPlacement);
 await page.click('#visual-edit-requirements');
 assert.match($('#visual-source-summary').textContent,/首次导入.png/);
 const chooseImage=async value=>{await page.click('#visual-image-source');await page.click('#visual-image-option-'+value);};
 await chooseImage('original');
 assert.match($('#visual-source-summary').textContent,/首次导入.png/);
 await chooseImage('auto');
 $('#visual-requirements').value='在生成版本上修订木质边框';$('#visual-requirements').oninput();
 await page.click('#visual-generate-one');assert.equal(envelopes.length,2);
 const next=envelopes[1].context;
 assert.equal(next.input.sourceCandidate.id,first.id);assert.equal(next.creationSourceCandidate.sha256,first.sha256);
 assert.equal(next.parentVersionId,first.interfaceVersionId);
 assert.equal(next.structureReference,undefined);
 assert.deepEqual(next.parameters.referenced_image_paths,[first.path]);
 await service.transform(project.id,first.canvasPlacement.instanceId,{x:2},next.pageId);
 await completeVisual(origin,envelopes[1]);await page.poll();
 const saved=service.current(project.id),second=saved.visualDrafts.candidates[1];
 assert.equal(saved.pages[0].instances.find(layer=>layer.id===first.canvasPlacement.instanceId).x,2);
 const layerRow=candidate=>`.layer-row[data-id="${candidate.canvasPlacement.instanceId}"]`;
 assert.equal($(layerRow(first)).textContent,'生成版本 1');
 assert.equal($(layerRow(second)).textContent,'生成版本 2');
 await page.click('#visual-edit-requirements');
 await chooseImage('auto');assert.match($('#visual-source-summary').textContent,/本次使用：生成版本 2/);
 await chooseImage(first.id);assert.match($('#visual-source-summary').textContent,/本次使用：生成版本 1/);
 await chooseImage('original');
 await page.click('#visual-generate-one');assert.equal(envelopes.length,3);
 assert.equal(envelopes[2].context.structureReference.id,original.id);
 assert.deepEqual(envelopes[2].context.parameters.referenced_image_paths,[original.path]);
 assert.equal(service.current(project.id).referencePlanning.references.length,1);
 await service.open(project.id);
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 assert.equal(reopened.$(layerRow(first)).textContent,'生成版本 1');
 await reopened.click(layerRow(second));
 assert.equal(reopened.$('#selected-name').textContent,'生成版本 2');
});

test('选用整屏视觉稿只保存选择，查看、切换与重开不分析，明确开始后才提交一次分析',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-functions').value='奖励图标与领取按钮';$('#visual-requirements').value='暖色木质';
 await page.click('#visual-save-input');await page.click('#visual-approve');await page.click('#visual-submit');
 assert.equal(envelopes.length,1);await completeVisual(origin,envelopes[0]);await page.poll();
 const candidate=service.current(project.id).visualDrafts.candidates[0];$('#visual-choice').value=candidate.id;await $('#visual-choice').onchange();
 await fillVisualReview(page);await page.click('#visual-select');
 assert.equal($('#visual-drafts').hidden,false);assert.equal($('#reference-planning').hidden,true);
 assert.match($('#visual-status').textContent,/已.*保存/);assert.equal(envelopes.length,1);
 assert.equal(service.current(project.id).visualDrafts.selection.candidateId,candidate.id);
 assert.equal(service.current(project.id).continuousCreation?.analyses.length??0,0);
 assert.equal($('#visual-to-plan'),null);assert.equal($('#visual-save-style'),null);assert.equal($('#visual-recover'),null);
 await page.click('#reference-button');assert.equal(envelopes.length,1);await page.click('#visual-button');assert.equal(envelopes.length,1);
 await page.click('#visual-back');await page.click('#save-button');
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');assert.equal(reopened.$('#visual-choice').value,candidate.id);assert.equal(envelopes.length,1);
 await reopened.click('#reference-button');assert.equal(envelopes.length,1);await reopened.click('#continuous-adopt');
 assert.equal(envelopes.length,2);assert.equal(envelopes[1].context.kind,'reference-analysis');
 assert.equal(envelopes[1].context.visualBasis.referenceId,service.current(project.id).visualDrafts.selection.referenceId);
});

test('单项创作在同一来源控件切换文字与当前图片，保留独立风格布局、尺寸和页面草稿',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));$('#page-source-file').files=[{name:'当前奖励页.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 await page.click('#visual-button');assert.equal($('#visual-source-mode').value,'screenshot');
 assert.equal($('#visual-source-upload'),null);assert.equal($('#start-text'),null);assert.equal($('#start-screenshot'),null);
 assert.match($('#visual-source-summary').textContent,/当前奖励页/);
 $('#visual-functions').value='保留奖励、领取和100';$('#visual-functions').oninput();$('#visual-style-control').value='preserve';await $('#visual-style-control').onchange();
 assert.equal($('#visual-functions').parentElement.hidden,false);
 $('#visual-layout-control').value='change';await $('#visual-layout-control').onchange();$('#visual-layout-requirements').value='奖励图标移到左侧';$('#visual-layout-requirements').oninput();
 await page.click('#visual-save-input');let input=service.current(project.id).visualDrafts.input;
 assert.equal(input.structureReferenceId,service.current(project.id).referencePlanning.references[0].id);assert.equal(input.width,720);assert.equal(input.height,1280);
 assert.deepEqual(input.creationControls,{style:'preserve',layout:'change',layoutRequirements:'奖励图标移到左侧'});
 assert.match($('#visual-input-review').textContent,/当前奖励页.*720.*1280.*风格：保留.*布局：调整/);
 await page.click('#visual-step-input');$('#visual-source-mode').value='text';await $('#visual-source-mode').onchange();await page.idle();
 assert.equal($('#visual-functions').parentElement.hidden,false);
 assert.equal($('#visual-functions').value,'保留奖励、领取和100');assert.equal($('#visual-style-control').value,'preserve');assert.equal($('#visual-layout-requirements').value,'奖励图标移到左侧');
 $('#visual-style-control').value='change';await $('#visual-style-control').onchange();$('#visual-requirements').value='暖色木质';$('#visual-requirements').oninput();await page.click('#visual-save-input');
 input=service.current(project.id).visualDrafts.input;assert.equal(input.structureReferenceId,undefined);assert.equal(input.creationControls.layout,'change');
 await page.click('#reference-button');await page.click('#visual-button');assert.equal($('#visual-source-mode').value,'text');assert.equal($('#visual-functions').value,'保留奖励、领取和100');
 await page.click('#visual-back');await page.click('#save-button');const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');assert.equal(reopened.$('#visual-source-mode').value,'text');assert.equal(reopened.$('#visual-width').value,'720');assert.equal(reopened.$('#visual-layout-requirements').value,'奖励图标移到左侧');
 assert.equal(service.current(project.id).referencePlanning.references.length,1);assert.equal(envelopes.length,0);
});

test('恢复视觉稿输入期间保留新的细节目标，原候选及原预算保持且不新增调用',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-functions').value='奖励与领取';$('#visual-requirements').value='暖色木质';await page.click('#visual-save-input');await page.click('#visual-approve');await page.click('#visual-submit');
 await completeVisual(origin,envelopes[0]);await page.poll();
 const candidate=service.current(project.id).visualDrafts.candidates[0],delayed=page.delayNextResponse({path:`/api/projects/${project.id}/restore-visual-input`}),restoring=page.click('#visual-restore-input');await delayed.arrived;
 $('#visual-detail-mode').value='description';$('#visual-detail-mode').onchange();$('#visual-detail-description').value='恢复等待期间新填写的领取按钮边框修改';$('#visual-detail-description').oninput();
 delayed.release();await restoring;await page.idle();
 assert.equal($('#visual-detail-mode').value,'description');assert.equal($('#visual-detail-description').value,'恢复等待期间新填写的领取按钮边框修改');
 assert.equal(service.current(project.id).visualDrafts.candidates[0].id,candidate.id);assert.equal(service.current(project.id).visualDrafts.approvals.length,1);assert.equal(envelopes.length,1);
 await page.click('#reference-button');await page.click('#visual-button');assert.equal($('#visual-detail-description').value,'恢复等待期间新填写的领取按钮边框修改');
});

test('视觉预算确认保存受阻时保留待审阅输入，恢复存储后明确确认才允许提交',async t=>{
 const {page,service,project,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-functions').value='奖励与领取';$('#visual-requirements').value='暖色木质';await page.click('#visual-save-input');
 const save=service.save;service.save=async()=>{throw new Error('受控预算确认保存失败');};
 try{await page.click('#visual-approve');}finally{service.save=save;}
 assert.match($('#visual-status').textContent,/失败/);assert.equal($('#visual-approval-step').hidden,false);assert.equal($('#visual-functions').value,'奖励与领取');
 assert.equal(service.current(project.id).visualDrafts.approvals.length,0);assert.equal(envelopes.length,0);
 await page.click('#visual-submit');assert.equal(envelopes.length,0);await page.click('#visual-approve');await page.click('#visual-submit');
 assert.equal(service.current(project.id).visualDrafts.approvals.length,1);assert.equal(envelopes.length,1);
});

test('界面设计上传参考图后直接选中，保留已有用途和输入，保存后可重开',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');$('#visual-advanced').open=true;
 $('#visual-requirements').value='暖色木质奖励图';$('#visual-requirements').oninput();
 await page.click('#visual-reference-add');
 const card=$('#visual-reference-image-1').parentElement.parentElement;
 assert.equal(card.querySelector('img').hidden,true);
 $('#visual-reference-purpose-1').value='layout';$('#visual-reference-purpose-1').onchange();
 $('#visual-reference-scope-1').value='底部按钮区';$('#visual-reference-scope-1').oninput();
 $('#visual-reference-notes-1').value='只参考按钮间距';$('#visual-reference-notes-1').oninput();
 const upload=$('#visual-reference-upload'),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 upload.files=[{name:'错误格式.jpg',size:png.length,png:png.toString('base64')}];await upload.onchange();
 assert.match($('#visual-reference-upload-status').textContent,/完整 PNG/);
 assert.equal(service.current(project.id).referencePlanning?.references.length??0,0);
 upload.files=[{name:'按钮参考.png',size:png.length,png:png.toString('base64')}];await upload.onchange();await page.idle();
 let refs=service.current(project.id).referencePlanning.references;
 assert.equal(refs.length,1);assert.equal(refs[0].role,'structure');assert.equal(refs[0].source,undefined);
 assert.equal($('#visual-reference-image-1').value,refs[0].id);
 assert.equal($('#visual-reference-purpose-1').value,'layout');assert.equal($('#visual-reference-scope-1').value,'底部按钮区');
 assert.equal($('#visual-reference-notes-1').value,'只参考按钮间距');
 assert.match($('#visual-reference-upload-status').textContent,/已保存并选中/);
 assert.equal($('#visual-requirements').value,'暖色木质奖励图');
 await upload.onchange();await page.idle();
 refs=service.current(project.id).referencePlanning.references;
 assert.equal(refs.length,2);assert.equal($('#visual-reference-image-1').value,refs[0].id);assert.equal($('#visual-reference-image-2').value,refs[1].id);
 await page.click('#visual-save-input');
 assert.deepEqual(service.current(project.id).visualDrafts.input.referenceBindings.map(binding=>binding.referenceId),refs.map(ref=>ref.id));
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');
 assert.equal(reopened.$('#visual-reference-image-2').value,refs[1].id);assert.equal(envelopes.length,0);
});

test('素材管理保存的同页参考进入创作统一设置，原任务只读定位后返回保持预算且不再派发',async t=>{
 const {page,service,project,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));$('#page-source-file').files=[{name:'原界面.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 await page.click('#assets-button');
 for(const name of ['整体木质.png','暖金按钮.png']){$('#assets-reference-upload').files=[{name,size:png.length,png:png.toString('base64')}];await $('#assets-reference-upload').onchange();await page.idle();}
 const refs=service.current(project.id).referencePlanning.references,styleRefs=refs.slice(1);
 for(const [index,ref]of styleRefs.entries()){await page.click('#assets-reference-add');await page.click('#assets-reference-image-'+(index+1));await page.click('#assets-reference-image-'+(index+1)+'-option-'+ref.id);}
 await page.click('#assets-reference-conflict-0');await page.click('#assets-reference-conflict-0-option-'+styleRefs[1].id);await page.click('#assets-reference-save');
 await page.click('#visual-button');assert.ok($('#visual-reference-upload'));assert.equal($('#visual-source-upload'),null);assert.equal($('#visual-save-style'),null);assert.equal($('#visual-recover'),null);
 assert.equal($('#visual-reference-image-1').value,styleRefs[0].id);assert.equal($('#visual-reference-conflict-0').value,styleRefs[1].id);
 $('#visual-functions').value='奖励图标、领取与100';$('#visual-requirements').value='';await page.click('#visual-save-input');
 const input=service.current(project.id).visualDrafts.input;assert.equal(input.structureReferenceId,refs[0].id);assert.equal(input.referenceBindings.length,2);assert.equal(input.referenceResolutions[0].referenceId,styleRefs[1].id);
 await page.click('#visual-approve');const approval=structuredClone(service.current(project.id).visualDrafts.approvals.at(-1));await page.click('#visual-submit');assert.equal(envelopes.length,1);
 assert.equal(envelopes[0].context.input.referenceResolutions[0].referenceId,styleRefs[1].id);assert.equal(envelopes[0].context.structureReference.id,refs[0].id);
 await page.click('#task-recovery-button');await page.click('#task-recovery-open-'+envelopes[0].requestId);
 assert.equal($('#visual-select').disabled,true);assert.equal($('#visual-submit').disabled,true);assert.match($('#visual-status').textContent,new RegExp(envelopes[0].requestId));assert.equal($('#visual-recover'),null);assert.equal(envelopes.length,1);
 await page.click('#visual-back');await page.click('#visual-button');assert.equal($('#visual-reference-conflict-0').value,styleRefs[1].id);
 assert.deepEqual(service.current(project.id).visualDrafts.approvals.at(-1),approval);assert.equal(service.current(project.id).visualDrafts.attempts.length,1);assert.equal(envelopes.length,1);
});

test('两个主工作区共享当前画布，风格素材任务与聊天持续可达且浏览不提交业务请求',async t=>{
 const {page,service,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const primarySelection=()=>['#visual-button','#generation-button'].map(id=>$(id).getAttribute('aria-current'));
 assert.deepEqual(primarySelection(),['false','false']);
 const labels=['界面设计','组件制作'];
 assert.deepEqual(Array.from($('#workflow-navigation').querySelectorAll('button'),n=>n.getAttribute('aria-label')),labels);
 const more=$('#project-more');
 assert.equal(more.querySelector('#workflow-navigation')?.id,'workflow-navigation');
 assert.equal(more.querySelector('#project-restyle-button')?.id,'project-restyle-button');
 const headerActions=$('#project-actions').children;
 assert.equal(headerActions[headerActions.indexOf($('#style-button'))+1],$('#task-recovery-button'));
 for(const [region,selectors] of [
  ['.page-list-controls',['#page-sort','#project-screen-review-filter']],
  ['.page-list-scroll',['#page-list','#deleted-pages']],
  ['.page-list-footer',['#new-page-button','#batch-delete-pages','#rename-page-button','#page-create-form']],
  ['.canvas-page-actions',['#page-source-choose','#page-resize-button','#canvas-edit-toggle','#export-button']],
 ])for(const selector of selectors)assert.equal($(region).querySelector(selector)?.id,$(selector).id,selector);
 assert.equal($('#home-start-text'),null);assert.equal($('#new-start-analysis'),null);
 more.open=true;await page.returnToProjects();const form=$('#create-form');form.elements.name.value='统一工作台工程';
 await form.onsubmit({preventDefault(){},target:form});await page.idle();await page.click('#batch-import-back');
 assert.equal($('#editor').hidden,false);assert.equal($('#workflow-panel').hidden,true);
 await page.click('#new-page-button');const create=$('#page-create-form');create.elements.name.value='奖励页';
 await create.onsubmit({preventDefault(){},target:create});await page.idle();
 const id=(await service.list()).find(p=>p.name==='统一工作台工程').id,before=await readFile(join(service.directory(id),'project.json'),'utf8'),stateBefore=structuredClone(service.current(id));
 for(const entry of ['visual-button','reference-button','generation-button','style-button','assets-button','task-recovery-button']){
  const fromMore=!!more.querySelector('#'+entry);
  if(fromMore)more.open=true;
  await page.click('#'+entry);assert.equal($('#workflow-panel').hidden,entry==='style-button',entry);
  assert.equal(Boolean($('#style-management').open),entry==='style-button');
  assert.equal($('#'+entry).getAttribute('aria-expanded'),'true');
  assert.deepEqual(primarySelection(),[String(entry==='visual-button'),String(entry==='generation-button')]);
  assert.match($('#workspace-context').textContent,/统一工作台工程.*奖励页/);
  if(entry==='style-button'){
   await page.click('#style-tab-library');
   await page.waitFor(()=>!$('#saved-style-manage').disabled);
   const reading=page.delayNextResponse({path:'/api/global-styles',method:'GET'});
   const openLibrary=page.click('#saved-style-manage');
   await reading.arrived;
   assert.equal($('#global-style-library').hidden,false);
   assert.equal($('#global-style-library').parentElement,$('#style-management'));
   await page.key('Escape');
   assert.equal($('#global-style-library').hidden,true);
   assert.equal($('#style-management').open,true);
   assert.equal(page.document.activeElement.id,'saved-style-manage');
   reading.release();
   await openLibrary;
   assert.equal($('#global-style-library').hidden,true);
  }
  await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);
  assert.equal(Boolean($('#style-management').open),false);
  assert.equal(page.document.activeElement?.id,fromMore?'project-more-toggle':entry);
  assert.deepEqual(primarySelection(),['false','false']);
 }
 assert.equal(await readFile(join(service.directory(id),'project.json'),'utf8'),before);assert.equal(envelopes.length,0);
 const readModel=p=>p.continuousCreation===undefined?{...p,continuousCreation:{analyses:[]}}:p;assert.deepEqual(readModel(service.current(id)),readModel(stateBefore));assert.deepEqual(service.current(id).componentGeneration?.tasks??[],[]);assert.deepEqual(service.current(id).continuousCreation?.analyses??[],[]);
});

test('从工程列表切换再返回保留每页选择、画布视图和创作草稿，保存重开仍归原工程',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const editLayers=async ui=>{
  assert.equal(ui.$('#image-version-canvas').hidden,false);
  await ui.click('#canvas-edit-toggle');
  assert.equal(ui.$('#project-layer-editor').open,true);
 };
 await editLayers(page);
 await page.click('#add-text');await page.click('#zoom-in');$('#viewport').scrollTop=124;$('#viewport').scrollLeft=31;
 const scale=$('#stage').style.transform,content=$('#text-form').elements.content;
 content.value='原工程未提交文案';$('#text-form').oninput({target:content});
 $('#project-more').open=true;await page.click('#visual-button');$('#visual-functions').value='原工程创作草稿';$('#visual-functions').oninput();
 await page.click('#save-button');await page.returnToProjects();
 const form=$('#create-form');form.elements.name.value='独立工程';await form.onsubmit({preventDefault(){},target:form});await page.idle();if(!$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 $('#project-more').open=true;await page.click('#visual-button');assert.notEqual($('#visual-functions').value,'原工程创作草稿');
 $('#visual-functions').value='独立工程草稿';$('#visual-functions').oninput();await page.returnToProjects();
 const row=Array.from($('#projects').children).find(row=>row.children[0].textContent===project.name);
 await row.querySelector('button').onclick();await page.idle();
 await editLayers(page);
 assert.equal($('#stage').style.transform,scale);assert.equal($('#viewport').scrollTop,124);assert.equal($('#viewport').scrollLeft,31);
 assert.match($('.instance').className,/selected/);assert.equal($('#text-form').elements.content.value,'原工程未提交文案');
 $('#project-more').open=true;await page.click('#visual-button');assert.equal($('#visual-functions').value,'原工程创作草稿');
 await page.click('#visual-back');await page.click('#save-button');
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 assert.equal(reopened.$('#workflow-panel').hidden,true);
 assert.equal(reopened.$('#visual-button').getAttribute('aria-current'),'false');
 assert.equal(reopened.$('#generation-button').getAttribute('aria-current'),'false');
 await editLayers(reopened);
 assert.equal(reopened.$('.text-fill').textContent,'文字');assert.equal(envelopes.length,0);
 assert.equal((await service.open(project.id)).pages[0].instances.length,1);
});

test('图层选择与清空即时更新工作台目标，保留当前工程页面原图且不派发请求',async t=>{
 const {page,project,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'选择上下文原图.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 await page.click('#add-text');await page.click('#add-text');await page.click('#stage');await page.click('#visual-button');
 const context=()=>$('#workspace-context').textContent;
 assert.match(context(),/已选 0 个对象/);
 const [first,second]=$('#layer-list').querySelectorAll('.layer-row');
 await page.click(`.layer-row[data-id="${first.dataset.id}"]`);
 assert.equal(first.getAttribute('aria-pressed'),'true');assert.match(context(),/已选 1 个对象/);
 await page.click(`.layer-row[data-id="${second.dataset.id}"]`,{shiftKey:true});
 assert.equal(second.getAttribute('aria-pressed'),'true');assert.match(context(),/已选 2 个对象/);
 await page.click('#stage');assert.match(context(),/已选 0 个对象/);
 assert.match(context(),/创作工作区.*页面 1.*选择上下文原图/);
 assert.equal($('#project-title').textContent,project.name);assert.equal($('#visual-drafts').hidden,false);assert.equal(envelopes.length,0);
});

test('工作台导航模块由真实服务提供，主导航键盘移动焦点保持当前业务状态',async t=>{
 const {page,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const script=await fetch(origin+'/workspace-navigation.js');assert.equal(script.status,200);assert.match(script.headers.get('content-type'),/javascript/);
 await page.click('#visual-button');$('#visual-functions').value='键盘导航保留草稿';$('#visual-functions').oninput();
 $('#visual-button').focus();$('#workflow-navigation').onkeydown({key:'ArrowDown',preventDefault(){}});
 assert.equal(page.document.activeElement,$('#generation-button'));assert.equal($('#visual-drafts').hidden,false);
 $('#workflow-navigation').onkeydown({key:'End',preventDefault(){}});assert.equal(page.document.activeElement,$('#generation-button'));
 $('#workflow-navigation').onkeydown({key:'Home',preventDefault(){}});assert.equal(page.document.activeElement?.id,'visual-button');
 assert.equal($('#visual-functions').value,'键盘导航保留草稿');assert.equal(envelopes.length,0);
});

test('已有原图页面选择文字来源后，切换功能及重开仍恢复相同来源与输入',async t=>{
 const {page,project,origin,envelopes}=await fixture(t),{$}=page,storage=new Map();t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'已有原图.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 const browser=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>browser.dispose());
 await browser.click('#visual-button');await changeSource(browser,'text');
 browser.$('#visual-functions').value='由文字描述另一视觉方向';browser.$('#visual-functions').oninput();
 await browser.click('#reference-button');await browser.click('#visual-button');
 assert.equal(browser.$('#visual-source-mode').value,'text');assert.equal(browser.$('#visual-functions').value,'由文字描述另一视觉方向');
 await browser.key('Escape');const reopened=await openEditorPage({origin,projectId:project.id,storage});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');assert.equal(reopened.$('#visual-source-mode').value,'text');assert.equal(envelopes.length,0);
});

test('同一创作入口承接文字及原图模式，缺少原图时保留设置与选图指引',async t=>{
 const {page,service,project}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const openTool=id=>{$('#project-more').open=true;return page.click(id);};
 await openTool('#visual-button');
 $('#visual-functions').value='奖励展示与领取按钮';$('#visual-functions').oninput();
 $('#visual-requirements').value='暖色木质';$('#visual-requirements').oninput();
 await page.click('#visual-save-input');
 assert.equal(service.current(project.id).visualDrafts.input.functions,'奖励展示与领取按钮');
 await openTool('#reference-button');assert.equal($('#reference-planning').hidden,false);
 assert.equal($('#page-source-tools').hidden,false);assert.match($('#workspace-context').textContent,/尚未选择原图/);
 await openTool('#visual-button');assert.equal($('#visual-functions').value,'奖励展示与领取按钮');
 await openTool('#visual-button');await changeSource(page,'screenshot');assert.equal($('#visual-drafts').hidden,false);assert.equal($('#visual-source').hidden,false);
 assert.match($('#notice').textContent,/主工作区选择图片/);
 await page.key('Escape');assert.equal($('#workflow-panel').hidden,true);assert.equal(page.document.activeElement?.id,'project-more-toggle');
});

test('空白工程从截图上传后按原图和明确需求提交视觉稿，实际请求携带可核对的原图',async t=>{
 const {page,service,project,envelopes,origin}=await fixture(t),{$}=page;
 await page.click('#visual-button');await changeSource(page,'screenshot');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'奖励截图.png',size:png.length,png:png.toString('base64')}];
 await $('#page-source-file').onchange();await page.idle();
 assert.equal($('#visual-source').hidden,false);assert.ok($('#page-source-preview'));
 $('#visual-requirements').value='保留功能内容，改为暖色木质';
 await page.click('#visual-save-input');await page.click('#visual-approve');await page.click('#visual-submit');
 assert.equal(envelopes.length,1);
 const e=envelopes[0],ref=service.current(project.id).referencePlanning.references[0];
 const binding=await(await fetch(origin+'/api/visual-codex/binding')).json(),editorToken=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],until=Date.now()+15000;let projected;
 do{
  const queued=await fetch(origin+`/api/visual-codex/requests/${e.requestId}`,{headers:{'X-LayerScene-Session':binding.sessionToken}});assert.equal(queued.status,200);const request=await queued.json();assert.equal(request.persistenceError,undefined);assert.equal(request.requestId,e.requestId);assert.equal(request.targetThreadId,e.targetThreadId);assert.ok(['submitting','queued'].includes(request.status));
  const current=await fetch(origin+`/api/projects/${project.id}`,{headers:{'X-LayerScene-Token':editorToken}});assert.equal(current.status,200);projected=(await current.json()).visualDrafts.requests.find(r=>r.requestId===e.requestId);assert.ok(projected);assert.ok(['submitting','queued'].includes(projected.status));
 }while(projected.status!=='queued'&&Date.now()<until);
 assert.equal(projected.status,'queued');await page.poll();
 assert.match($('#page-list').children[0].textContent,/排队中/);
 assert.equal(e.context.structureReference.sha256,ref.sha256);
 assert.deepEqual(e.context.parameters.referenced_image_paths,[ref.path]);
 assert.match(e.context.parameters.prompt,/第 1 张是原图，用于保留功能与状态。.*对应的数字展示，保持区域提醒/);
 const response=await fetch(origin+`/api/visual-codex/callback/${e.requestId}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',source:{host:'controlled',interface:'test queue',responseId:e.requestId},result:{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters}})});
 assert.equal(response.status,200);const value=await response.json();assert.equal(value.application.dispatchGranted,true);
});

test('首页创建工程与新建页面仅确定属性，随后从主导航创作当前页面',async t=>{
 const {page,service}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.returnToProjects();const create=$('#create-form');create.elements.name.value='新建工程';
 await create.onsubmit({preventDefault(){},target:create});await page.idle();await page.click('#batch-import-back');
 assert.equal($('#workflow-panel').hidden,true);assert.equal($('#page-source-tools').hidden,false);
 await page.click('#new-page-button');const form=$('#page-create-form');form.elements.name.value='商店界面';
 await form.onsubmit({preventDefault(){},target:form});await page.idle();
 assert.equal($('#workflow-panel').hidden,true);await page.click('#visual-button');
 $('#visual-functions').value='商店购买';$('#visual-requirements').value='暖色';await page.click('#visual-save-input');
 const id=(await service.list()).find(p=>p.name==='新建工程').id,p=service.current(id);
 assert.equal(p.pages.find(page=>page.id===p.visualDrafts?.input?.pageId)?.name,'商店界面');
});

test('分析缺图引导归属当前页面，切到有图页不滞留全局提示且实际失败仍可见',async t=>{
 const {page,project,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#new-page-button');const form=$('#page-create-form');form.elements.name.value='有图页';
 await form.onsubmit({preventDefault(){},target:form});await page.idle();
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 $('#page-source-file').files=[{name:'有图页原图.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 const original=Array.from($('#page-list').children).find(button=>button.dataset.pageId===project.pages[0].id);
 await original.onclick();await page.idle();await page.click('#reference-button');
 assert.match($('#analysis-source-summary').textContent,/当前页面尚未绑定图片.*主工作区选择原图/);
 const ready=Array.from($('#page-list').children).find(button=>button.dataset.pageId!==project.pages[0].id);
 await ready.onclick();await page.idle();await page.click('#reference-button');
 assert.match($('#analysis-source-summary').textContent,/当前图片：有图页原图/);
 assert.match($('#workspace-context').textContent,/有图页.*有图页原图/);
 assert.doesNotMatch($('#notice').textContent,/请在主工作区选择图片，选好后继续组件分析/);
 $('#page-source-file').files=[{name:'无法解码.png',size:3,png:Buffer.from('bad').toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 const failure=$('#notice').textContent;assert.equal($('#notice').className,'error');assert.match(failure,/PNG/);
 await page.click('#reference-button');assert.equal($('#notice').textContent,failure);assert.equal($('#notice').className,'error');assert.equal(envelopes.length,0);
});

test('主工作区选择一次原图，截图修改及默认组件分析沿用同一图片，保存重开保持预览',async t=>{
 const {page,service,project,origin,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const picker=$('#page-source-file'),importButton=$('#workspace-import-image');
 let opened=0;picker.click=()=>{opened++;};
 assert.equal($('#canvas-layer-tools').querySelector('#workspace-import-image')?.id,importButton.id);
 assert.equal($('#canvas-layer-tools').hidden,true);assert.equal($('#workspace-chat').hidden,true);
 await page.click('#canvas-edit-toggle');
 assert.equal($('#canvas-layer-tools').hidden,false);
 await page.click('#workspace-import-image');
 assert.equal(opened,1);assert.equal($('#workflow-panel').hidden,true);
 picker.files=[{name:'当前原图.png',size:png.length,png:png.toString('base64')}];
 await picker.onchange();await page.idle();
 await page.click('#image-size-apply');
 const reference=service.current(project.id).referencePlanning.references[0];
 const original=service.current(project.id).pages[0].instances[0];
 assert.equal(reference.source.pageId,project.pages[0].id);assert.equal(original.sourceImage.referenceId,reference.id);assert.ok($('.instance'));
 $('#project-more').open=true;await page.click('#reference-button');
 assert.match($('#analysis-source-summary').textContent,/当前原图/);assert.notEqual($('#analysis-extra-options').open,true);
 assert.equal($('#planning-instruction').value,'');assert.equal(envelopes.length,0);
 await page.click('#continuous-adopt');
 assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.visualBasis.referenceId,reference.id);
 assert.match(envelopes[0].context.instructions,/识别图片组件与独立普通文字/);
 $('#project-more').open=true;await page.click('#visual-button');await changeSource(page,'screenshot');
 assert.equal($('#visual-source').hidden,false);assert.match($('#visual-source-summary').textContent,new RegExp(reference.name));
 $('#visual-requirements').value='改为暖木风格';await page.click('#visual-save-input');
 assert.equal(service.current(project.id).visualDrafts.pageInputs[project.pages[0].id].structureReferenceId,reference.id);
 assert.equal(service.current(project.id).referencePlanning.references.length,1);assert.equal(envelopes.length,1);
 await page.key('Escape');assert.ok($('.instance'));assert.equal(service.current(project.id).pages[0].instances.length,1);
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 assert.equal(reopened.$('.instance').dataset.id,original.id);assert.equal(reopened.$('#empty-stage'),null);
});

test('已有单张画布图片可直接作为修改原图，读取期间保护当前页，随后切换不串图',async t=>{
 const {page:initial,service,project,origin,envelopes}=await fixture(t);initial.dispose();
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await service.importPng(project.id,{name:'已导入截图',bytes:png,pageId:project.pages[0].id});
 await service.createPage(project.id,{operationId:'another-page',name:'另一页',width:720,height:1280});
 const page=await openEditorPage({origin,projectId:project.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#visual-button');await changeSource(page,'screenshot');
 const current=service.current(project.id),ref=current.referencePlanning.references.at(-1);
 assert.equal(ref.source.versionId,imported.versions.at(-1).id);assert.match($('#visual-source-summary').textContent,new RegExp(ref.name));assert.equal($('#visual-source').hidden,false);
 assert.equal(ref.sha256,createHash('sha256').update(png).digest('hex'));
 const delayed=page.delayNextFileRead();$('#page-source-file').files=[{name:'稍后读取.png',size:png.length,png:png.toString('base64')}];const reading=$('#page-source-file').onchange();await delayed.arrived;
 await $('#page-list').children[1].onclick();assert.equal($('#page-list').children[0].getAttribute('aria-current'),'true');delayed.release();await reading;await page.idle();
 assert.equal(service.current(project.id).referencePlanning.references.length,2);
 await $('#page-list').children[1].onclick();await page.idle();assert.equal($('#page-source-preview'),null);assert.equal(envelopes.length,0);
});

test('主工作区原图保存失败保留选图入口，不发布预览或启动分析',async t=>{
 const {page,service,project,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#reference-button');const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),save=service.save;
 service.save=async()=>{throw new Error('受控原图保存失败');};
 try{$('#page-source-file').files=[{name:'需重试.png',size:png.length,png:png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();}
 finally{service.save=save;}
 assert.match($('#notice').textContent,/保存|目录权限/);assert.equal($('#page-source-preview'),null);assert.equal($('#workflow-panel').hidden,false);
 assert.equal(service.current(project.id).referencePlanning?.references.length??0,0);assert.equal(envelopes.length,0);assert.equal($('#page-source-choose').disabled,false);
});

test('文字创作逐步审阅范围与预算，明确点击形成确认记录；保存失败保留草稿并阻止后续',async t=>{
 const {page,project,service}=await fixture(t),{$}=page;
 await page.click('#visual-button');
 assert.equal($('#visual-input-step').hidden,false);assert.equal($('#visual-approval-step').hidden,true);
 $('#visual-functions').value='领取奖励';$('#visual-requirements').value='';
 await page.click('#visual-save-input');
 assert.match($('#visual-status').textContent,/视觉要求/);
 assert.equal($('#visual-functions').value,'领取奖励');
 assert.equal($('#visual-approval-step').hidden,true);
 assert.equal(service.current(project.id).visualDrafts,undefined);
 $('#visual-requirements').value='暖色木质';await page.click('#visual-save-input');
 assert.equal($('#visual-input-step').hidden,true);assert.equal($('#visual-approval-step').hidden,false);
 assert.equal($('#visual-actor'),null);assert.equal($('#visual-evidence'),null);
 $('#visual-budget').value='2';await page.click('#visual-approve');
 const approval=service.current(project.id).visualDrafts.approvals.at(-1);
 assert.equal(approval.maxCalls,2);assert.equal(approval.actor,'user');
 assert.equal(approval.authorizationSource,'local-editor-explicit-confirmation');
 assert.match(approval.authorizationEvidence,/明确点击/);
 assert.equal($('#visual-execution-step').hidden,false);
 await page.click('#visual-step-input');assert.equal($('#visual-functions').value,'领取奖励');
});

test('切换制作面板后恢复当前步骤、编辑焦点与未提交修改，进度轮询保持原输入节点',async t=>{
 const {page}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 const openTool=id=>{$('#project-more').open=true;return page.click(id);};
 await openTool('#visual-button');$('#visual-advanced').open=true;
 $('#visual-functions').value='领取奖励';$('#visual-requirements').value='木质';
 await page.click('#visual-save-input');
 $('#visual-stop').value='保留的停止条件草稿';$('#visual-stop').oninput();$('#visual-stop').focus();
 await openTool('#reference-button');await openTool('#visual-button');
 assert.equal($('#visual-approval-step').hidden,false);
 assert.equal(page.document.activeElement?.id,'visual-stop');
 assert.equal($('#visual-stop').value,'保留的停止条件草稿');
 const node=$('#visual-stop');await page.poll();assert.equal($('#visual-stop'),node);assert.equal(page.document.activeElement?.id,'visual-stop');
 await page.click('#visual-step-input');assert.equal($('#visual-advanced').open,true);$('#visual-functions').focus();
 await openTool('#reference-button');await openTool('#visual-button');
 assert.equal($('#visual-input-step').hidden,false);assert.equal($('#visual-advanced').open,true);
 assert.equal(page.document.activeElement?.id,'visual-functions');
});

test('创作中查看素材与风格后直接返回原步骤，画布选择和未提交要求保持',async t=>{
 const {page,envelopes}=await fixture(t),{$}=page;t.after(()=>page.dispose());
 await page.click('#add-text');const selected=$('.instance').dataset.id;
 await page.click('#visual-button');$('#visual-functions').value='奖励与领取';$('#visual-requirements').value='木质';
 await page.click('#visual-save-input');$('#visual-stop').value='保留的停止条件';$('#visual-stop').oninput();$('#visual-stop').focus();
 await page.click('#assets-button');assert.equal($('#assets-back').textContent,'返回界面设计');
 await page.click('#style-button');assert.equal($('#style-back').title,'关闭风格管理并返回界面设计');
 await page.click('#style-back');assert.equal($('#visual-drafts').hidden,false);
 assert.equal($('#visual-approval-step').hidden,false);assert.equal($('#visual-stop').value,'保留的停止条件');
 assert.equal(page.document.activeElement.id,'visual-stop');assert.equal($('.instance').dataset.id,selected);assert.match($('.instance').className,/selected/);
 await page.click('#visual-back');await page.click('#assets-button');assert.equal($('#assets-back').textContent,'返回画布');
 await page.click('#assets-back');assert.equal($('#workflow-panel').hidden,true);assert.equal(envelopes.length,0);
 await page.click('#generation-button');await page.click('#experience-button');await page.click('#assets-button');
 assert.equal($('#assets-back').textContent,'返回制作经验');await page.click('#assets-back');
 assert.equal($('#production-experience').hidden,false);await page.click('#experience-back');assert.equal($('#component-generation').hidden,false);
});
