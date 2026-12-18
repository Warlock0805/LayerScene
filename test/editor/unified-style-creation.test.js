import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formalStyleFixture } from '../../test-support/formal-style-fixture.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { deflateSync } from 'node:zlib';
import { ProjectService } from '../../src/editor/project-service.js';

function previewPng(){const chunk=(name,bytes)=>{const b=Buffer.concat([Buffer.from(name),bytes]),out=Buffer.alloc(bytes.length+12);let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}out.writeUInt32BE(bytes.length);b.copy(out,4);out.writeUInt32BE((c^0xffffffff)>>>0,out.length-4);return out;};const h=Buffer.alloc(13);h.writeUInt32BE(500);h.writeUInt32BE(250,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.alloc((500*4+1)*250))),chunk('IEND',Buffer.alloc(0))]).toString('base64');}

async function fixture(t) {
 const f=await formalStyleFixture(t);f.formal=(await f.service.finalizeStyle(f.id,f.input)).version;
 const envelopes=[];const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 let running=true;const stop=async()=>{if(!running)return;running=false;server.closeAllConnections();await new Promise(r=>server.close(r));};t.after(stop);
 const page=await openEditorPage({origin,projectId:f.id,previewPng:previewPng()});t.after(()=>page.dispose());return {...f,page,origin,envelopes,stop};
}

async function http(origin){
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 return async(path,body,headers={},status=200)=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)}),value=await response.json();assert.equal(response.status,status,JSON.stringify(value.error??response.status));return value;};
}

async function coldReopen(t,f,pageId){
 f.page.dispose();await f.stop();const service=new ProjectService(f.root,{styleAdapter:f.adapter,reuseAdapter:f.adapter});await service.open(f.id);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){f.envelopes.push(e);return {};}}}}));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const page=await openEditorPage({origin,projectId:f.id});t.after(()=>page.dispose());await [...page.$('#page-list').children].find(n=>n.dataset.pageId===pageId).onclick();await page.idle();return {page,call:await http(origin),origin};
}

async function analysisTarget(f,mode){
 const {page}=f,{$}=page;
 if(mode==='style-restyle'){$('#page-source-file').files=[{name:'分析结构.png',size:f.png.length,png:f.png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();}
 await page.click('#visual-button');$('#visual-creation-mode').value=mode;await $('#visual-creation-mode').onchange();$('#visual-page-name').value='补充要求目标';$('#visual-functions').value='完整背景及领取功能';$('#visual-ordinary-content').value='100';$('#visual-requirements').value='沿用青绿木纹';$('#visual-formal-style').value=f.formal.id;await page.click('#visual-save-input');await page.click('#reference-button');
}

for(const mode of ['style-new-page','style-restyle'])test(`${mode}当前界面批量分析沿正式规划且保留独立要求`,async t=>{
 const f=await fixture(t);try{await analysisTarget(f,mode);const call=await http(f.origin),base=`/api/projects/${f.id}`,c=(await call(base)).stylePages.creations.at(-1);
 const result=await call(base+'/batch-components/analyze',{batchId:'current-pages',mode:'original',itemIds:[c.pageId],instructions:'按当前正式目标拆分，普通文字独立'});
 assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].context.kind,'style-page-analysis');assert.equal(f.envelopes[0].context.creationId,c.id);assert.match(f.envelopes[0].text,/按当前正式目标拆分/);assert.equal(result.batch.analyses.at(-1).members[0].requestId,f.envelopes[0].requestId);}finally{f.page.dispose();await f.stop();await Promise.all(f.service.saving.values());}
});
for(const mode of ['style-new-page','style-restyle'])test(`${mode}首次明确分析实际消费并冻结可选拆分要求`,async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await analysisTarget(f,mode);
 const instructions='把领取底板与左上角木纹装饰分别列为组件，100仍为独立普通文字';
 $('#planning-instruction').value='  '+instructions+'  ';$('#planning-instruction').oninput();
 assert.equal(f.envelopes.length,0);await page.click('#continuous-adopt');assert.equal(f.envelopes.length,1,$('#planning-status').textContent);
 const e=f.envelopes[0];
 if(mode==='style-restyle'){
  assert.match(e.text,/按目标设计尺寸修改布局/);
  assert.doesNotMatch(e.text,/仅将外观转换/);
 }
 assert.ok(e.text.includes(instructions),'外部规划实际提示词消费用户明确提交的拆分要求');assert.equal(e.context.instructions,instructions);
 const call=await http(f.origin),base=`/api/projects/${f.id}`,p=await call(base),c=p.stylePages.creations[0];
 assert.equal(c.analyses[0].instructions,instructions);assert.equal(c.analyses[0].inputDigest,e.context.inputDigest);assert.equal(p.referencePlanning.requests.at(-1).context.instructions,instructions);
 assert.equal(e.context.requirements.instructions,'沿用青绿木纹\n风格控制：采用正式风格并结合本次要求；布局控制：按本次布局要求调整');assert.equal(e.context.styleVersionId,f.formal.id);assert.equal(e.context.pageId,c.pageId);
 assert.match($('#planning-status').textContent,/已排队/);
 $('#planning-instruction').value='后来编辑的草稿要求';$('#planning-instruction').oninput();await page.click('#continuous-adopt');assert.equal(f.envelopes.length,1);assert.equal((await call(base)).referencePlanning.requests.at(-1).context.instructions,instructions);
 const cold=await coldReopen(t,f,c.pageId);await cold.page.click('#reference-button');assert.equal(f.envelopes.length,1,'全新服务与空浏览器缓存仅查看不派发');
 cold.page.$('#planning-instruction').value='重开后不同草稿';cold.page.$('#planning-instruction').oninput();await cold.page.click('#continuous-adopt');
 const restored=await cold.call(base),request=restored.referencePlanning.requests.find(r=>r.requestId===e.requestId);assert.equal(f.envelopes.length,1);assert.equal(restored.stylePages.creations[0].analyses.length,1);assert.equal(request.context.instructions,instructions);assert.equal(request.context.inputDigest,e.context.inputDigest);assert.equal(request.text,e.text);assert.deepEqual(restored.pages[0],p.pages[0]);assert.deepEqual(restored.styleLibrary,p.styleLibrary);
 await cold.page.click('#reference-back');await cold.page.click('#add-text');
 const callback=await cold.call(new URL(e.callback.url).pathname,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控迟到规划返回',source:{host:'controlled',interface:'authenticated HTTP callback',responseId:e.requestId},result:{projectId:f.id,pageId:c.pageId,creationId:c.id,styleVersionId:f.formal.id,inputDigest:e.context.inputDigest}},{Authorization:'Bearer '+e.callback.token});
 assert.equal(callback.application.status,'conflict');await cold.page.click('#reference-button');assert.match(cold.page.$('#planning-status').textContent,/目标页面|已有编辑/);
 const changed=await cold.call(base);assert.equal(changed.stylePages.creations[0].plan,undefined);assert.equal(changed.pages.find(p=>p.id===c.pageId).instances.at(-1).content,'文字');assert.equal(changed.referencePlanning.requests.find(r=>r.requestId===e.requestId).context.instructions,instructions);assert.equal(f.envelopes.length,1);
});

test('正式目标首次分析校验可选要求，旧工程缺字段与空白提交均使用常规规则',async t=>{
 const f=await fixture(t);await analysisTarget(f,'style-new-page');const call=await http(f.origin),base=`/api/projects/${f.id}`,c=(await call(base)).stylePages.creations[0];
 for(const instructions of [42,{},'字'.repeat(12001)]){const rejected=await call(base+'/style-page-analysis',{creationId:c.id,instructions},{},409);assert.match(rejected.error,/补充分析要求.*12000/);assert.equal(f.envelopes.length,0);assert.equal((await call(base)).stylePages.creations[0].analyses.length,0);}
 f.page.$('#planning-instruction').value=' \n\t ';f.page.$('#planning-instruction').oninput();await f.page.click('#continuous-adopt');assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].context.instructions,'');assert.match(f.envelopes[0].text,/图片描述明确排除普通文字/);assert.ok(!f.envelopes[0].text.includes('补充分析要求：'));
 await f.page.click('#visual-button');f.page.$('#visual-creation-mode').value='style-new-page';await f.page.$('#visual-creation-mode').onchange();f.page.$('#visual-page-name').value='旧工程缺字段目标';f.page.$('#visual-functions').value='完整背景';f.page.$('#visual-requirements').value='青绿木纹';f.page.$('#visual-formal-style').value=f.formal.id;await f.page.click('#visual-save-input');
 const other=(await call(base)).stylePages.creations.at(-1);await call(base+'/style-page-analysis',{creationId:other.id});assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].context.instructions,'');
 const reused=await call(base+'/style-page-analysis',{creationId:c.id,instructions:{later:'不能替换冻结输入'}});assert.equal(reused.request.requestId,f.envelopes[0].requestId);assert.equal(f.envelopes.length,2);
});

test('正式风格在完整创作表单明确建立独立页面，切换与重开不自动规划或制作',async t=>{
 const f=await fixture(t),{page,envelopes}=f,{$}=page,before=structuredClone(f.service.current(f.id).pages[0]);
 await page.click('#visual-button');assert.ok($('#visual-creation-mode'),'统一创作模式可见');
 assert.equal($('#style-page-button'),null);assert.equal($('#restyle-button'),null);
 $('#visual-functions').value='完整背景；普通文字：领取成功、继续、100';
 $('#visual-requirements').value='沿用青绿暖金与木纹';
 $('#visual-creation-mode').value='style-new-page';await $('#visual-creation-mode').onchange();
 $('#visual-formal-style').value=f.formal.id;$('#visual-page-name').value='独立奖励页';
 await page.click('#visual-reference-add');await page.click('#visual-reference-image-1');await page.click('#visual-reference-image-1-option-'+f.reference.id);$('#visual-reference-scope-1').value='底部按钮外观';$('#visual-reference-scope-1').oninput();
 assert.equal(f.service.current(f.id).pages.length,1);assert.equal(envelopes.length,0);
 assert.match($('#visual-save-input').textContent,/建立独立新页面/);
 await page.click('#visual-save-input');
 const p=f.service.current(f.id),c=p.stylePages.creations[0];
 assert.equal(p.pages.length,2);assert.notEqual(c.pageId,f.pageId);assert.equal(c.styleVersionId,f.formal.id);
 const identity=pageId=>p.conversationBindings.interfaces.find(i=>i.pageIds.includes(pageId));assert.notEqual(identity(c.pageId).id,identity(f.pageId).id);
 assert.deepEqual(p.pages[0],before);assert.equal(envelopes.length,0);
 await page.click('#reference-button');assert.ok($('#continuous-adopt'));assert.equal($('#style-page-start'),null);
 await page.click('#continuous-adopt');assert.equal(envelopes.length,1);
 assert.equal(envelopes[0].context.kind,'style-page-analysis');
 assert.equal(envelopes[0].context.referenceBindings[0].referenceId,f.reference.id);assert.equal(envelopes[0].context.referenceBindings[0].scope,'底部按钮外观');
 await page.click('#visual-button');await page.click('#reference-button');assert.equal(envelopes.length,1);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.id});t.after(()=>reopened.dispose());
 await reopened.click('#reference-button');assert.equal(envelopes.length,1);assert.equal(f.service.current(f.id).pages.length,2);
});

test('统一风格创建保存受阻保留草稿，恢复后重试只建立同一独立目标',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await page.click('#visual-button');$('#visual-creation-mode').value='style-new-page';await $('#visual-creation-mode').onchange();$('#visual-page-name').value='可恢复独立页';$('#visual-functions').value='完整背景与领取';$('#visual-requirements').value='青绿木纹';$('#visual-formal-style').value=f.formal.id;
 const save=f.service.save;f.service.save=async()=>{throw new Error('受控新页保存失败');};try{await page.click('#visual-save-input');}finally{f.service.save=save;}
 assert.match($('#visual-status').textContent,/失败.*保留/);assert.equal($('#visual-page-name').value,'可恢复独立页');assert.equal(f.envelopes.length,0);
 await page.click('#visual-save-input');assert.equal(f.service.current(f.id).pages.length,2);assert.equal(f.service.current(f.id).stylePages.creations.length,1);assert.equal(f.envelopes.length,0);
});

test('统一创作保留当前页明确选择的正式版本，切换功能不会改成项目默认版本',async t=>{
 const f=await fixture(t);await f.service.finalizeStyle(f.id,{...f.input,operationId:'second-formal',name:'第二正式方向'});
 const page=await openEditorPage({origin:f.origin,projectId:f.id});t.after(()=>page.dispose());const {$}=page;await page.click('#visual-button');$('#visual-creation-mode').value='style-new-page';await $('#visual-creation-mode').onchange();$('#visual-formal-style').value=f.formal.id;$('#visual-formal-style').onchange();await page.click('#reference-button');await page.click('#visual-button');assert.equal($('#visual-formal-style').value,f.formal.id);
});

test('正式风格独立页的视觉探索复用完整创作与预算控件，选用前不会自动规划',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await page.click('#visual-button');$('#visual-creation-mode').value='style-new-page';await $('#visual-creation-mode').onchange();$('#visual-page-name').value='视觉探索页';$('#visual-functions').value='完整背景与领取';$('#visual-requirements').value='青绿木纹';$('#visual-formal-style').value=f.formal.id;await page.click('#visual-save-input');
 await page.click('#visual-button');assert.equal($('#visual-creation-mode').value,'visual-draft');assert.equal($('#visual-functions').value,'完整背景与领取');
 $('#visual-budget').value='2';await page.click('#visual-save-input');await page.click('#visual-approve');
 const p=f.service.current(f.id),c=p.stylePages.creations[0];assert.ok(c.visualApprovalId);assert.equal(p.visualDrafts.approvals.at(-1).maxCalls,2);assert.equal(f.envelopes.length,0);
 await page.click('#visual-submit');assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].context.styleVersionId,f.formal.id);assert.equal(f.envelopes[0].context.input.functions,'完整背景与领取');
});

test('换风格独立页返回统一创作时继续使用冻结原图，视觉探索保留结构与正式外观两种用途',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;$('#page-source-file').files=[{name:'冻结结构.png',size:f.png.length,png:f.png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();await page.click('#visual-button');$('#visual-creation-mode').value='style-restyle';await $('#visual-creation-mode').onchange();$('#visual-page-name').value='换风格探索页';$('#visual-functions').value='完整奖励与领取';$('#visual-ordinary-content').value='100';$('#visual-requirements').value='青绿木纹';$('#visual-formal-style').value=f.formal.id;await page.click('#visual-save-input');
 const c=f.service.current(f.id).stylePages.creations[0];await page.click('#visual-button');assert.equal($('#visual-source-mode').value,'screenshot');assert.match($('#visual-source-summary').textContent,/冻结结构/);
 await page.click('#visual-save-input');assert.match($('#visual-status').textContent,/已保存/);await page.click('#visual-approve');await page.click('#visual-submit');assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].context.structureReference.id,c.structure.id);assert.ok(f.envelopes[0].context.styleReferences.length);assert.equal(f.service.current(f.id).pages.length,2);
});

test('绑定原图换风格在唯一分析与制作界面逐项核对内容、复用与布局，原页原风格保持',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 $('#page-source-file').files=[{name:'奖励原图.png',size:f.png.length,png:f.png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();
 const source=f.service.current(f.id).referencePlanning.references.at(-1),before=structuredClone(f.service.current(f.id).pages[0]),style=structuredClone(f.service.current(f.id).styleLibrary.versions[0]);
 await page.click('#visual-button');$('#visual-creation-mode').value='style-restyle';await $('#visual-creation-mode').onchange();
 $('#visual-page-name').value='换风格奖励';$('#visual-functions').value='奖励与领取';$('#visual-ordinary-content').value='领取\n100';$('#visual-requirements').value='青绿暖金木纹';$('#visual-formal-style').value=f.formal.id;
 await page.click('#visual-save-input');let c=f.service.current(f.id).stylePages.creations[0];assert.equal(c.structure.id,source.id);assert.equal(c.mode,'restyle');assert.equal(f.envelopes.length,0);
 await page.click('#reference-button');assert.equal($('#restyle-input-start'),null);await page.click('#continuous-adopt');const envelope=f.envelopes[0],ctx=envelope.context;
 const result={projectId:f.id,pageId:c.pageId,inputDigest:ctx.inputDigest,styleVersionId:f.formal.id,creationId:c.id,rows:[{id:'C01',name:'奖励背景',description:'奖励及领取操作的完整背景，不包含领取、100文字',outputType:'单图',englishName:'background'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[],mappings:[{componentId:'C01',usage:'reuse',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,assessment:'功能背景、圆角造型、青绿暖金、木纹材质、普通状态适用且无文字'}],layout:{evidence:'受控完整布局观察',images:[{componentId:'C01',sourceBBox:[0,0,500,250],placement:{x:0,y:0,width:500,height:250},z:0,evidence:'完整背景'}],texts:[{textIndex:0,placement:{x:20,y:20,width:100,height:30},style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:1,evidence:'独立领取文案'},{textIndex:1,placement:{x:20,y:70,width:100,height:30},style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:2,evidence:'独立数值'}]}};
 const response=await fetch(f.origin+`/api/planning-codex/callback/${envelope.requestId}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${envelope.callback.token}`},body:JSON.stringify({requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'受控规划返回',source:{host:'controlled',interface:'test planning boundary',responseId:envelope.requestId},result})});assert.equal(response.status,200,JSON.stringify(await response.json()));await page.poll();
 c=f.service.current(f.id).stylePages.creations[0];assert.ok(c.plan,JSON.stringify(c.analyses));assert.equal(c.restyleReview,undefined);
 await page.click('#restyle-page-render-preview');$('#restyle-page-content-check').checked=$('#restyle-page-style-check').checked=true;$('#restyle-page-content-evidence').value='受控核对完整内容';$('#restyle-page-style-evidence').value='受控核对风格';$('#restyle-page-evidence').value='受控确认';await page.click('#restyle-page-confirm-visual');assert.equal(f.service.current(f.id).stylePages.creations[0].visualReview,undefined);assert.match($('#restyle-page-status').textContent,/逐项核对/);
 for(const [id,value]of [['functions-1','C01'],['ordinaryTexts-1','0'],['ordinaryTexts-2','1']]){$('#restyle-input-'+id+'-target').value=value;$('#restyle-input-'+id+'-evidence').value='受控原图逐项对应';}
 $('#restyle-input-evidence').value='已对照原图功能和两项普通文字';await page.click('#restyle-input-confirm-content');assert.ok(f.service.current(f.id).stylePages.creations[0].restyleReview);
 await page.click('#restyle-page-render-preview');assert.ok(f.service.current(f.id).stylePages.creations[0].preview);
 $('#restyle-page-content-check').checked=$('#restyle-page-style-check').checked=true;$('#restyle-page-content-evidence').value='受控确认完整内容与独立文字';$('#restyle-page-style-evidence').value='受控确认造型配色与材质';$('#restyle-page-evidence').value='受控确认当前完整预览';await page.click('#restyle-page-confirm-visual');await page.click('#restyle-page-confirm-plan');
 await page.click('#generation-button');assert.equal($('#continuous-production-review').hidden,false);assert.equal($('#restyle-page-content-check').checked,false);assert.equal($('#restyle-page-style-check').checked,false);$('#continuous-coverage').value='full';$('#continuous-coverage').onchange();for(let i=0;i<2;i++){$('#continuous-text-dependency-'+i).value='C01';$('#continuous-text-dependency-'+i).onchange();}await page.click('#continuous-create');await page.click('#restyle-page-assemble');
 $('#restyle-page-content-check').checked=$('#restyle-page-style-check').checked=true;$('#restyle-page-content-evidence').value='受控确认分层内容与独立文字';$('#restyle-page-style-evidence').value='受控确认分层外观';$('#restyle-page-evidence').value='受控完成布局核对';await page.click('#restyle-page-review');
 const p=f.service.current(f.id);c=p.stylePages.creations[0];assert.equal(c.status,'complete');assert.equal(f.envelopes.length,1);assert.deepEqual(p.pages[0],before);assert.deepEqual(p.styleLibrary.versions[0],style);assert.equal(p.pages[1].instances.filter(i=>i.type==='text').length,2);assert.equal(p.sceneAssembly.batches.at(-1).members[0].versionId,f.binding.versionId);
});
