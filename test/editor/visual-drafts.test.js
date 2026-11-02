import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { createEditorServer } from '../../src/editor/server.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
const input={width:512,height:512,functions:'奖励展示；一个完整背景、一块带圆孔木牌；普通文字奖励展示、领取、100',visualRequirements:'暖色、木质、休闲游戏'};
const permission={scope:'当前奖励展示页面的一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回后停止；失败或未知停止核对',actor:'user',purpose:'validation',authorizationEvidence:'受控测试用户授权；非真实生图证据'};
async function fixture(t,options={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-visual-')),envelopes=[];
 const server=createEditorServer({root,codex:{timeoutMs:options.timeoutMs??120000,transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const project=(await call('/api/projects',{name:'文字视觉稿',width:512,height:512})).value,base=`/api/projects/${project.id}`;
 return {root,origin,token,html,call,project,base,envelopes};
}
test('文字入口列出缺项，保存目标尺寸及功能外观；授权范围预算停止条件独立保存重开',async t=>{
 const f=await fixture(t);
 const missing=await f.call(f.base+'/visual-input',{width:512,height:512});assert.equal(missing.status,400);assert.match(missing.value.error,/功能内容.*视觉要求/);
 let p=(await f.call(f.base+'/visual-input',input)).value;assert.equal(p.visualDrafts.input.functions,input.functions);assert.equal(p.visualDrafts.approvals.length,0);
 const invalid=await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest,stopCondition:''});assert.equal(invalid.status,400);
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 assert.equal(p.visualDrafts.approvals[0].maxCalls,1);assert.equal(p.visualDrafts.approvals[0].actor,'user');assert.equal(p.referencePlanning,undefined);
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.input.width,512);assert.equal(p.visualDrafts.approvals[0].scope,permission.scope);
});
async function authorized(f,extra={}) {
 let p=(await f.call(f.base+'/visual-input',input)).value;
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest,authorizationSource:'prior-chat-approval',...extra})).value;
 return {projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id};
}
async function submit(f,context,id='visual-1',text='生成当前已确认范围的整体视觉稿') {
 const binding=(await f.call('/api/visual-codex/binding')).value;
 const payload={requestId:id,targetThreadId:binding.targetThreadId,text,context};
 const result=await f.call('/api/visual-codex/requests',payload,{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));
 return {result,envelope:f.envelopes.at(-1),binding,payload};
}
async function callback(f,e,status,result,extra={}) {
 return f.call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控外部生图结果，仅测试保存协议',source:{host:'controlled',interface:'test image boundary',responseId:e.requestId}}:{}),...extra},{Authorization:`Bearer ${e.callback.token}`});
}
const claim=(f,e)=>callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
test('排队不是实际调用；并发重复请求及dispatch握手只授予一次，原参数冻结且预算计入实际调用',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context);
 assert.equal(r.result.status,202);assert.equal(f.envelopes.length,1);
 const e=r.envelope,c=e.context;
 assert.equal(c.kind,'visual-draft');assert.equal(c.parameters.transparent_background,false);assert.match(c.parameters.prompt,/512 × 512/);
 assert.deepEqual(Object.keys(c.parameters).sort(),['prompt','transparent_background']);assert.equal(c.toolContract.responseSchema,'unknown');
 let p=(await f.call(f.base)).value;assert.equal(p.visualDrafts.attempts[0].dispatchedAt,undefined);
 assert.equal(p.visualDrafts.approvals[0].authorizationSource,'prior-chat-approval');
 const duplicate=await f.call('/api/visual-codex/requests',r.payload,{'X-LayerScene-Session':r.binding.sessionToken});assert.equal(duplicate.status,200);assert.equal(f.envelopes.length,1);
 const [a,b]=await Promise.all([claim(f,e),claim(f,e)]);assert.equal([a,b].filter(v=>v.value.application.dispatchGranted).length,1);
 p=(await f.call(f.base)).value;assert.ok(p.visualDrafts.attempts[0].dispatchedAt);assert.deepEqual(p.visualDrafts.attempts[0].actualParameters,c.parameters);
 const exhausted=await submit(f,context,'over-budget');assert.equal(exhausted.result.status,400);assert.match(exhausted.result.value.error,/预算|待核实/);assert.equal(f.envelopes.length,1);
 assert.equal(JSON.stringify(p).includes(e.callback.token),false);
});
async function returned(f,e,{rawPath=e.context.storage.rawResultPath,attemptId=e.context.attemptId}={}) {
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 // 该外部夹具故意采用非历史schema，完整原JSON空白也须保留。
 const raw=Buffer.from(JSON.stringify({novel:{outputs:[{image:`data:image/png;base64,${png.toString('base64')}`}],metadata:{message:'受控外部夹具，仅验证本地结果归属'}}},null,3)+'\n');
 await writeFile(rawPath,raw,{flag:'wx'});
 const result={projectId:e.context.projectId,pageId:e.context.pageId,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId,rawResultPath:rawPath,rawResultSha256:hash(raw),png:{pointer:'/novel/outputs/0/image',encoding:'data-url',sha256:hash(png)}};
 return {result,png,raw};
}
test('真实返回协议按明确指针接收未知schema，原JSON及PNG保持原字节，候选保存重开且确认后衔接07',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context),e=r.envelope;await claim(f,e);
 const saved=await returned(f,e),done=await callback(f,e,'completed',saved.result);assert.equal(done.value.application.status,'applied');
 let p=(await f.call(f.base+'/open',{})).value,s=p.visualDrafts,c=s.candidates[0];
 assert.equal(s.attempts[0].status,'completed');assert.equal(c.status,'pending-user-review');assert.equal(s.selection,null);assert.equal(p.referencePlanning,undefined);
 assert.deepEqual(await readFile(c.rawResultPath),saved.raw);assert.deepEqual(await readFile(c.path),saved.png);assert.notEqual(c.width,512);
 const response=await fetch(f.origin+f.base+'/visual-images/'+c.id,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),saved.png);
 p=(await f.call(f.base+'/select-visual',{candidateId:c.id,inputDigest:s.input.digest,actor:'user',confirmationEvidence:'受控测试的明确选择'})).value;
 assert.equal(p.visualDrafts.selection.candidateId,c.id);assert.equal(p.pages[0].width,512);assert.equal(p.pages[0].instances.length,0);
 const ref=p.referencePlanning.references[0];assert.equal(ref.source.kind,'visual-draft');assert.equal(ref.source.candidateId,c.id);assert.equal(ref.sha256,c.sha256);
 const binding=(await f.call('/api/planning-codex/binding')).value;
 const analyzed=await f.call('/api/planning-codex/requests',{requestId:'from-visual',targetThreadId:binding.targetThreadId,text:'以已确认视觉稿为依据生成清单，普通文字独立',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'X-LayerScene-Session':binding.sessionToken});assert.equal(analyzed.status,202);
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.selection.candidateId,c.id);assert.equal(p.referencePlanning.approvals.length,0);assert.equal(p.visualDrafts.approvals[0].maxCalls,1);
 const replay=await callback(f,e,'completed',saved.result);assert.equal(replay.status,200);assert.equal((await f.call(f.base)).value.visualDrafts.candidates.length,1);
});
test('错误归属和摘要不接收；未知实际调用不自动重发，核对后的迟到原返回仍可保存',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context),e=r.envelope;await claim(f,e);
 const saved=await returned(f,e);
 assert.equal((await callback(f,e,'completed',{...saved.result,attemptId:'other-attempt'})).status,409);
 assert.equal((await callback(f,e,'completed',{...saved.result,rawResultPath:join(f.root,'unowned.json')})).status,409);
 assert.equal((await callback(f,e,'completed',{...saved.result,rawResultSha256:'wrong'})).status,409);
 assert.equal((await f.call(f.base)).value.visualDrafts.candidates.length,0);
 const unknown=await callback(f,e,'unknown',undefined,{error:'外部工具返回待核实，保全原调用'});assert.equal(unknown.status,200);assert.equal(unknown.value.status,'unknown');
 let p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.attempts[0].status,'unknown');
 const blocked=await submit(f,context,'no-retry');assert.equal(blocked.result.status,400);assert.equal(f.envelopes.length,1);
 const late=await callback(f,e,'completed',saved.result);assert.equal(late.value.application.status,'applied');
 p=(await f.call(f.base)).value;assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.candidates.length,1);
});
test('可以明确修订已有候选；新候选保留原版本，输入变化使旧授权停止且迟到结果只保留为候选',async t=>{
 const f=await fixture(t),context=await authorized(f,{maxCalls:2}),r=await submit(f,context),e=r.envelope;await claim(f,e);const first=await returned(f,e);await callback(f,e,'completed',first.result);
 let p=(await f.call(f.base)).value,c=p.visualDrafts.candidates[0];
 const revised=await submit(f,{...context,parentCandidateId:c.id,revisionMessage:'保留内容，木牌边框加厚',revisionScope:'within-approved-scope'},'revision');assert.equal(revised.result.status,202);
 const next=revised.envelope;assert.deepEqual(next.context.parameters.referenced_image_paths,[c.path]);assert.match(next.context.parameters.prompt,/木牌边框加厚/);await claim(f,next);
 p=(await f.call(f.base+'/visual-input',{...input,visualRequirements:'冷色金属'})).value;
 const second=await returned(f,next),late=await callback(f,next,'completed',second.result);assert.equal(late.value.application.status,'conflict');
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.candidates.length,2);assert.equal(p.visualDrafts.input.visualRequirements,'冷色金属');
 assert.equal((await f.call(f.base+'/select-visual',{candidateId:c.id,inputDigest:p.visualDrafts.input.digest,actor:'user',confirmationEvidence:'错误旧候选'})).status,409);
 assert.equal((await submit(f,{...context,inputDigest:p.visualDrafts.input.digest},'stale-authority')).result.status,400);
 const undoText=await f.call(f.base+'/text',{content:'独立普通文字'});assert.equal(undoText.status,200);assert.equal((await f.call(f.base+'/undo',{})).value.visualDrafts.candidates.length,2);
});
test('文字创作面板可填写、确认和明确提交，失败保留输入；查看选择候选后可进入清单并返回画布',async t=>{
 const f=await fixture(t);assert.match(f.html,/id="visual-button"/);
 const {openVisualPanel}=await import('../../test-support/visual-page.js');const page=await openVisualPanel(f),n=id=>page.elements.get(id);
 await page.click('visual-save-input');assert.match(n('visual-status').textContent,/功能内容.*视觉要求/);
 n('visual-functions').value=input.functions;n('visual-requirements').value=input.visualRequirements;await page.click('visual-save-input');
 n('visual-scope').value=permission.scope;n('visual-evidence').value=permission.authorizationEvidence;await page.click('visual-approve');
 await Promise.all([page.click('visual-submit'),page.click('visual-submit')]);assert.equal(f.envelopes.length,1);
 const e=f.envelopes[0];await claim(f,e);const saved=await returned(f,e);await callback(f,e,'completed',saved.result);await page.click('visual-recover');
 const candidate=page.project.visualDrafts.candidates[0];assert.ok(n('visual-candidates').children.length);n('visual-choice').value=candidate.id;
 await page.click('visual-select');assert.equal(page.project.visualDrafts.selection.candidateId,candidate.id);
 await page.click('visual-to-plan');assert.equal(page.planning.referenceId,page.project.visualDrafts.selection.referenceId);
 n('visual-revision').value='木牌边框更厚';await page.click('visual-revise');assert.match(n('visual-status').textContent,/预算/);assert.equal(n('visual-revision').value,'木牌边框更厚');assert.equal(f.envelopes.length,1);
 await page.click('visual-back');assert.equal(page.back,true);assert.equal(page.root.hidden,true);
});
test('服务重启后保留冻结输入、已领取调用及原结果；恢复只读取，不重新派发旧或新请求',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context);await claim(f,r.envelope);
 const restored=createEditorServer({root:f.root,codex:{transport:{async submit(){throw new Error('不得触发');}}}});restored.listen(0,'127.0.0.1');await once(restored,'listening');
 t.after(async()=>{restored.closeAllConnections();await new Promise(r=>restored.close(r));});
 const origin=`http://127.0.0.1:${restored.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const res=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:res.status,value:await res.json()};};
 const p=(await call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.attempts[0].status,'dispatched');assert.equal(p.visualDrafts.requests[0].requestId,r.envelope.requestId);
 const binding=(await call('/api/visual-codex/binding')).value;
 for(const requestId of ['visual-1','after-restart']){const result=await call('/api/visual-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'生成当前已确认范围的整体视觉稿',context},{'X-LayerScene-Session':binding.sessionToken});assert.ok([400,409].includes(result.status));}
 assert.equal(f.envelopes.length,1);
});
test('两窗口同时采用同一视觉稿只建立一个视觉依据，后续自动分析复用同一业务身份',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context);await claim(f,r.envelope);const saved=await returned(f,r.envelope);await callback(f,r.envelope,'completed',saved.result);
 const p=(await f.call(f.base)).value,c=p.visualDrafts.candidates[0],selection={candidateId:c.id,inputDigest:p.visualDrafts.input.digest,actor:'user',confirmationEvidence:'实际查看后明确采用'};
 const [a,b]=await Promise.all([f.call(f.base+'/select-visual',selection),f.call(f.base+'/select-visual',selection)]);assert.equal(a.status,200);assert.equal(b.status,200);
 const adopted=(await f.call(f.base)).value;assert.equal(adopted.referencePlanning.references.length,1);
 const referenceId=adopted.visualDrafts.selection.referenceId,input={pageId:p.pages[0].id,referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId},instructions:'实际看图分析'};
 await Promise.all([f.call(f.base+'/continuous-analysis',input),f.call(f.base+'/continuous-analysis',input)]);assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,1);
});
