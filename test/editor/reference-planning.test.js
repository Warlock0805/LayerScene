import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createEditorServer } from '../../src/editor/server.js';
async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'layerscene-planning-')), envelopes=[];
  const server=createEditorServer({root,codex:{transport:{name:'受控外部分析队列',async submit(envelope){envelopes.push(envelope);return {};}}}});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
  const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  async function call(path,body,headers={}) { const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()}; }
  const project=(await call('/api/projects',{name:'参考规划',width:512,height:512})).value,base=`/api/projects/${project.id}`;
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
  return {root,origin,call,project,base,png,envelopes};
}
test('上传独立结构与风格PNG，原字节和角色保存重开；损坏图片不改变已编辑规划',async t=>{
  const f=await fixture(t);
  const first=await f.call(`${f.base}/references`,{name:'结构.png',role:'structure',png:f.png.toString('base64')});
  assert.equal(first.status,200);
  const second=await f.call(`${f.base}/references`,{name:'风格.png',role:'style',png:f.png.toString('base64')});
  assert.deepEqual(second.value.referencePlanning.references.map(r=>r.role),['structure','style']);
  const bad=await f.call(`${f.base}/references`,{name:'损坏.png',role:'structure',png:'broken'});assert.equal(bad.status,400);
  const reopened=(await f.call(`${f.base}/open`,{})).value;
  assert.equal(reopened.referencePlanning.references.length,2);
  const image=await fetch(f.origin+`${f.base}/references/${first.value.referencePlanning.references[0].id}`,{headers:{'X-LayerScene-Token':(await(await fetch(f.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]}});
  assert.deepEqual(Buffer.from(await image.arrayBuffer()),f.png);
  assert.equal(reopened.pages[0].instances.length,0);
});
export { fixture };
const row={id:'C01',name:'按钮底板',description:'圆角木质底板；包含连续外框，不包含普通文字“领取”和动态数量“100”',outputType:'透明PNG',englishName:'claim-button'};
const analysis={rows:[row],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[{componentId:'C01',basis:'同图连续边框左右对称，补全被文案遮挡的中段'}],ambiguities:[]};
async function uploaded(f) {
  for(const role of ['structure','style'])await f.call(`${f.base}/references`,{name:`${role}.png`,role,png:f.png.toString('base64')});
  const p=(await f.call(f.base)).value;
  return {projectId:p.id,pageId:p.pages[0].id,referenceIds:p.referencePlanning.references.map(r=>r.id),visualBasis:{mode:'uploaded',referenceId:p.referencePlanning.references[0].id},instructions:'识别当前目标层，仅规划清单'};
}
async function request(f,id='analyze-1') {
  const context=await uploaded(f),binding=(await f.call('/api/planning-codex/binding')).value;
  const result=await f.call('/api/planning-codex/requests',{requestId:id,targetThreadId:binding.targetThreadId,text:context.instructions,context},{'X-LayerScene-Session':binding.sessionToken});
  await new Promise(r=>setImmediate(r));
  return {result,context,envelope:f.envelopes.at(-1),binding};
}
async function complete(f,envelope,result=analysis) {
  return f.call(`/api/planning-codex/callback/${envelope.requestId}`,{requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'受控外部分析结果，用于本地协议测试',source:{host:'controlled',interface:'test external queue',responseId:envelope.requestId},result:{projectId:envelope.context.projectId,pageId:envelope.context.pageId,inputDigest:envelope.context.inputDigest,...result}},{Authorization:`Bearer ${envelope.callback.token}`});
}
test('分析明确冻结两类参考路径、摘要及请求；认证结果形成可修订五列草稿并保存历史',async t=>{
  const f=await fixture(t),r=await request(f);assert.equal(r.result.status,202);
  assert.deepEqual(r.envelope.context.references.map(ref=>ref.role),['structure','style']);
  assert.deepEqual(await readFile(r.envelope.context.references[0].path),f.png);
  const done=await complete(f,r.envelope);assert.equal(done.value.application.status,'applied');
  const p=(await f.call(`${f.base}/open`,{})).value,plan=p.referencePlanning;
  assert.equal(plan.draft.rows[0].englishName,'claim-button');assert.equal(plan.approvals.length,0);
  assert.equal(plan.requests[0].status,'completed');assert.equal(plan.versions.length,1);
  const markdown=await readFile(join(f.root,p.id,plan.draft.listFile),'utf8');
  assert.match(markdown,/\| 组件编号 \| 组件名称 \| 组件描述 \| 输出类型 \| 组件英文名 \|/);
  assert.equal(markdown.trim().split('\n').length,3);
  const updated=await f.call(`${f.base}/plan`,{...plan.draft,rows:[{...row,name:'领取底板'}],baseDigest:plan.draft.digest});
  assert.equal(updated.status,200);assert.equal(updated.value.referencePlanning.versions.length,2);
  assert.equal(updated.value.referencePlanning.approvals.length,0);
});
test('确认仅绑定当前清单、明确范围路线预算停止条件和实际操作者；修订保持旧批准而当前需再确认',async t=>{
  const f=await fixture(t),r=await request(f);await complete(f,r.envelope);
  let p=(await f.call(f.base)).value,draft=p.referencePlanning.draft;
  const approval={digest:draft.digest,componentIds:['C01'],route:'list-only',maxCalls:0,stopCondition:'完成清单即停止',actor:'agent-validation',purpose:'validation'};
  const approved=await f.call(`${f.base}/approve-plan`,approval);assert.equal(approved.status,200);
  assert.equal(approved.value.referencePlanning.approvals[0].digest,draft.digest);
  assert.equal(approved.value.referencePlanning.approvals[0].actor,'agent-validation');
  assert.equal(approved.value.referencePlanning.approvals[0].productionAuthorized,false);
  const changed=await f.call(`${f.base}/plan`,{...draft,rows:[{...row,name:'新底板'}],baseDigest:draft.digest});
  assert.equal(changed.status,200);assert.equal(changed.value.referencePlanning.approvals.length,1);
  assert.notEqual(changed.value.referencePlanning.draft.digest,draft.digest);
  assert.equal((await f.call(`${f.base}/approve-plan`,approval)).status,409);
  draft=changed.value.referencePlanning.draft;
  assert.equal((await f.call(`${f.base}/approve-plan`,{...approval,digest:draft.digest,route:'transparent-first-v3',maxCalls:0})).status,400);
  assert.equal((await f.call(`${f.base}/approve-plan`,{...approval,digest:draft.digest,stopCondition:''})).status,400);
  p=(await f.call(`${f.base}/open`,{})).value;assert.equal(p.referencePlanning.versions.length,2);assert.equal(p.referencePlanning.approvals.length,1);
});
test('关键歧义仅阻塞对应组件；待探索视觉稿只允许确认清单规划，不授权生产',async t=>{
  const f=await fixture(t),r=await request(f);
  const second={...row,id:'C02',name:'未知图标',englishName:'uncertain-icon',description:'可见深色轮廓，关键内部结构不清楚；不包含文字'};
  await complete(f,r.envelope,{...analysis,rows:[row,second],ambiguities:[{componentIds:['C02'],question:'图标内部符号无法确认'}]});
  const draft=(await f.call(f.base)).value.referencePlanning.draft,common={digest:draft.digest,route:'transparent-first-v3',maxCalls:1,stopCondition:'一份结果后停止',actor:'agent-validation',purpose:'validation'};
  assert.equal((await f.call(`${f.base}/approve-plan`,{...common,componentIds:['C01']})).status,200);
  assert.equal((await f.call(`${f.base}/approve-plan`,{...common,componentIds:['C02']})).status,400);
  const invalid=await f.call(`${f.base}/plan`,{...draft,baseDigest:draft.digest,rows:[{...row,description:'保留文字领取与100'}]});assert.equal(invalid.status,400);
  assert.equal((await f.call(f.base)).value.referencePlanning.draft.digest,draft.digest);
});
test('待探索视觉方向保留草稿，清单确认预算为0；生产路线在视觉稿确认前被拒绝',async t=>{
  const f=await fixture(t),context=await uploaded(f),binding=(await f.call('/api/planning-codex/binding')).value;
  context.visualBasis={mode:'explore'};
  await f.call('/api/planning-codex/requests',{requestId:'explore',targetThreadId:binding.targetThreadId,text:'组合结构与风格，先规划；视觉稿尚待探索',context},{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));
  const response=await complete(f,f.envelopes[0],{...analysis,visualNotes:'风格参考只表明配色，组合效果须后续视觉稿确认'});assert.equal(response.value.application.status,'applied');
  const draft=(await f.call(f.base)).value.referencePlanning.draft,approval={digest:draft.digest,componentIds:['C01'],route:'list-only',maxCalls:0,stopCondition:'清单后停止',actor:'agent-validation',purpose:'validation'};
  assert.equal((await f.call(`${f.base}/approve-plan`,approval)).status,200);
  assert.equal((await f.call(`${f.base}/approve-plan`,{...approval,route:'transparent-first-v3',maxCalls:1})).status,400);
});
test('失败分析、错误摘要与迟到冲突保留当前修订，旧结果只作候选；保存重开仍有请求与参考角色',async t=>{
  const f=await fixture(t),first=await request(f);await complete(f,first.envelope);
  const binding=first.binding;
  const p=(await f.call(f.base)).value,old=p.referencePlanning.draft;
  const submit=async id=>{await f.call('/api/planning-codex/requests',{requestId:id,targetThreadId:binding.targetThreadId,text:'继续核对清单',context:first.context},{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));return f.envelopes.at(-1);};
  const late=await submit('late');
  await f.call(`${f.base}/plan`,{...old,rows:[{...row,name:'用户手动修订'}],baseDigest:old.digest});
  const candidate=await complete(f,late);assert.equal(candidate.value.application.status,'conflict');
  const invalid=await submit('invalid');const rejected=await complete(f,invalid,{...analysis,inputDigest:'wrong'});assert.equal(rejected.value.application.status,'rejected');
  const failed=await submit('failed');await f.call(`/api/planning-codex/callback/${failed.requestId}`,{requestId:failed.requestId,targetThreadId:binding.targetThreadId,status:'failed',error:'受控外部分析失败'},{Authorization:`Bearer ${failed.callback.token}`});
  const reopened=(await f.call(`${f.base}/open`,{})).value.referencePlanning;
  assert.equal(reopened.draft.rows[0].name,'用户手动修订');assert.equal(reopened.requests.at(-1).status,'failed');assert.equal(reopened.references[1].role,'style');
  const layers=await f.call(`${f.base}/text`,{content:'测试撤销'});assert.equal(layers.status,200);const undo=(await f.call(`${f.base}/undo`,{})).value;assert.equal(undo.referencePlanning.draft.rows[0].name,'用户手动修订');
  assert.equal(f.envelopes.length,4);
});

test('面板入口上传可见、明确分析防重复、修订与0预算确认有效且可返回；损坏上传保留输入',async t=>{
  const f=await fixture(t),html=await(await fetch(f.origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  assert.match(html,/id="reference-button"/);
  const {openPlanningPanel}=await import('../../test-support/reference-page.js');
  const page=await openPlanningPanel({...f,token});
  await page.upload({name:'结构.png',png:f.png.toString('base64'),size:f.png.length},'structure');
  await page.upload({name:'风格.png',png:f.png.toString('base64'),size:f.png.length},'style');
  page.elements.get('planning-instruction').value='当前完整页面，普通文字分离，先只规划';
  await page.upload({name:'坏图.png',png:'bad',size:3},'structure');
  assert.match(page.elements.get('planning-status').textContent,/完整、可解码/);
  assert.equal(page.elements.get('planning-instruction').value,'当前完整页面，普通文字分离，先只规划');
  await Promise.all([page.click('planning-analyze'),page.click('planning-analyze')]);assert.equal(f.envelopes.length,1);
  await complete(f,f.envelopes[0]);await page.click('planning-recover');
  const table=page.elements.get('component-plan-table'),name=table.children[1].children[0].children[1].children[0];name.value='面板实际修订底板';
  await page.click('plan-approve');assert.match(page.elements.get('planning-status').textContent,/先保存/);
  await page.click('plan-save');assert.equal(page.project.referencePlanning.draft.rows[0].name,'面板实际修订底板');
  page.elements.get('plan-actor').value='agent-validation';page.elements.get('plan-actor').onchange();
  await page.click('plan-approve');assert.equal(page.project.referencePlanning.approvals.length,1);
  assert.equal(page.project.referencePlanning.approvals[0].maxCalls,0);assert.equal(page.project.referencePlanning.approvals[0].productionAuthorized,false);
  await page.click('reference-back');assert.equal(page.back,true);assert.equal(page.root.hidden,true);
});
test('并发网络重传同一分析请求只派发一次，回写凭据不会持久化',async t=>{
 const f=await fixture(t),context=await uploaded(f),binding=(await f.call('/api/planning-codex/binding')).value;
 const payload={requestId:'concurrent',targetThreadId:binding.targetThreadId,text:'只规划',context},headers={'X-LayerScene-Session':binding.sessionToken};
 const [a,b]=await Promise.all([f.call('/api/planning-codex/requests',payload,headers),f.call('/api/planning-codex/requests',payload,headers)]);assert.ok([200,202].includes(a.status));assert.ok([200,202].includes(b.status));
 await new Promise(r=>setTimeout(r,20));assert.equal(f.envelopes.length,1);
 const p=(await f.call(`${f.base}/open`,{})).value;assert.equal(p.referencePlanning.requests.length,1);
 assert.equal(JSON.stringify(p).includes(f.envelopes[0].callback.token),false);
});
