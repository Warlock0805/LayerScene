import { assertVisualFinishPrompt, comparisonReview, fillVisualReview } from '../../test-support/visual-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { startTestServer } from '../../test-support/test-server.js';
import { createHash, randomUUID } from 'node:crypto';
import { createEditorServer } from '../../src/editor/server.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { createQueueTransport } from '../../src/bridge/queue-transport.js';
import { matchesVisualSourcePage } from '../../src/editor/visual-preservation.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
const input={width:512,height:512,functions:'奖励展示；一个完整背景、一块带圆孔木牌；普通文字奖励展示、领取、100',visualRequirements:'暖色、木质、休闲游戏'};
const permission={scope:'当前奖励展示页面的一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回后停止；失败或未知停止核对',actor:'user',purpose:'validation',authorizationEvidence:'受控测试用户授权；非真实生图证据'};
async function fixture(t,options={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-visual-')),envelopes=[],service=new ProjectService(root,{projectFileIO:options.projectFileIO});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,componentOptions:options.componentOptions,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:options.timeoutMs??120000,transport:options.transport??{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}},...options.codex}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100});});
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={},signal)=>{const r=await fetch(origin+path,{signal,method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const project=(await call('/api/projects',{name:'文字视觉稿',width:512,height:512})).value,base=`/api/projects/${project.id}`;
 return {root,origin,token,html,call,project,base,envelopes,service};
}
test('文字入口列出缺项，保存目标尺寸及功能外观；授权范围预算停止条件独立保存重开',async t=>{
 const f=await fixture(t);
 const missing=await f.call(f.base+'/visual-input',{width:512,height:512});assert.equal(missing.status,400);assert.match(missing.value.error,/功能内容.*视觉要求/);
 let p=(await f.call(f.base+'/visual-input',input)).value;assert.equal(p.visualDrafts.input.functions,input.functions);assert.equal(p.visualDrafts.approvals.length,0);
 const invalid=await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest,stopCondition:''});assert.equal(invalid.status,400);
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 assert.equal(p.visualDrafts.approvals[0].maxCalls,1);assert.equal(p.visualDrafts.approvals[0].actor,'user');assert.deepEqual(p.referencePlanning??{references:[],requests:[],versions:[],approvals:[],draft:null},{references:[],requests:[],versions:[],approvals:[],draft:null});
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

test('独立副本的历史视觉稿许可不占宿主容量，原返回完成后实际位置释放',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context,'portable-visual-capacity');
 assert.equal((await claim(f,r.envelope)).value.application.dispatchGranted,true);
 const archive=(await f.call(f.base+'/backup',{})).value,imported=await f.call('/api/project-import',{archive});assert.equal(imported.status,201);
 let capacity=(await f.call(f.base+'/image-coordination/capacity')).value;
 assert.equal(capacity.occupied.length,1);assert.equal(capacity.occupied[0].projectId,f.project.id);
 const copyBase=`/api/projects/${imported.value.project.id}`,copyFixture={...f,base:copyBase,project:imported.value.project};
 const page=(await f.call(copyBase+'/pages',{operationId:'copy-independent-page',name:'独立新方向页面',width:512,height:512})).value.pages.at(-1);
 let copyInput=(await f.call(copyBase+'/visual-input',{...input,pageId:page.id})).value;
 copyInput=(await f.call(copyBase+'/approve-visual',{...permission,inputDigest:copyInput.visualDrafts.input.digest,authorizationSource:'prior-chat-approval'})).value;
 const independent=await submit(copyFixture,{projectId:imported.value.project.id,pageId:page.id,inputDigest:copyInput.visualDrafts.input.digest,approvalId:copyInput.visualDrafts.approvals.at(-1).id},'copy-new-visual-capacity');
 assert.equal(independent.result.status,202,JSON.stringify(independent.result.value));
 assert.equal((await claim(copyFixture,independent.envelope)).value.application.dispatchGranted,true);
 capacity=(await f.call(f.base+'/image-coordination/capacity')).value;assert.equal(capacity.occupied.length,2,'副本独立新批准的实际调用继续占用容量');
 await callback(f,r.envelope,'completed',(await returned(f,r.envelope)).result);
 capacity=(await f.call(f.base+'/image-coordination/capacity')).value;assert.equal(capacity.occupied.length,1);assert.equal(capacity.occupied[0].projectId,imported.value.project.id);
 const copy=(await f.call(copyBase)).value;
 assert.equal(copy.visualDrafts.attempts[0].id,r.envelope.context.attemptId);assert.ok(copy.visualDrafts.attempts[0].dispatchedAt);
});

test('新整体视觉稿冻结六项保留要求，实际审核失败或待核对阻止采用与保存风格，生成回写不能自报通过',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context,'preservation-review');await claim(f,r.envelope);
 const returnedImage=await returned(f,r.envelope);await callback(f,r.envelope,'completed',{...returnedImage.result,preservationReview:{status:'pass'}});
 let p=(await f.call(f.base)).value,c=p.visualDrafts.candidates[0];
 assert.deepEqual(Object.keys(p.visualDrafts.input.preservation.rules),['layout','text','values','overlay','artwork','changeArea']);
 assert.equal((await f.call(f.base+'/select-visual',{candidateId:c.id,inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'笼统确认'})).status,409);
 const review=status=>({candidateId:c.id,inputDigest:c.inputDigest,candidateSha256:c.sha256,actor:'user',reviewer:'独立实际查看者',observationMethod:'actual-image-comparison',items:Object.fromEntries(['layout','text','values','overlay','artwork','changeArea'].map(k=>[k,{status:k==='overlay'?status:'pass',evidence:'实际对照源图及当前候选的'+k}]))});
 let result=await f.call(f.base+'/review-visual',review('failed'));assert.equal(result.status,200);assert.equal(result.value.visualDrafts.candidates[0].preservationReview.status,'failed');
 const select=()=>f.call(f.base+'/select-visual',{candidateId:c.id,inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'采用当前实际审核结果'});
 assert.equal((await select()).status,409);await f.call(f.base+'/review-visual',review('uncertain'));assert.equal((await select()).status,409);
 await f.call(f.base+'/review-visual',review('pass'));assert.equal((await select()).status,200);
 p=(await f.call(f.base)).value;assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.approvals[0].maxCalls,1);assert.equal(f.envelopes.length,1);
 const savedStyle=await f.call(f.base+'/save-style',{operationId:'pass-before-recheck',pageId:p.pages[0].id,candidateId:c.id,name:'已审核视觉方向',rules:{palette:'蓝色',shape:'方形',material:'纸张'}});assert.equal(savedStyle.status,200);
 await f.call(f.base+'/review-visual',review('failed'));
 const style=await f.call(f.base+'/save-style',{operationId:'reject-failed-style',pageId:p.pages[0].id,candidateId:c.id,name:'待修订视觉方向',rules:{palette:'蓝色',shape:'方形',material:'纸张'}});assert.equal(style.status,409);assert.match(style.value.error,/保留要求未通过/);
 const {style:originalStyle}=savedStyle.value;
 const styles=await f.call(f.base+'/saved-styles');assert.equal(styles.status,200);
 const publishedStyle=styles.value.styles.find(item=>item.id===originalStyle.id);
 assert.equal(publishedStyle?.available,true);
 assert.equal(publishedStyle.digest,originalStyle.digest);
 const reference=await fetch(f.origin+'/api/global-styles/'+originalStyle.id+'/image?referenceId='+originalStyle.previewReferenceId,
  {headers:{'X-LayerScene-Token':f.token}});
 assert.equal(reference.status,200);
 assert.deepEqual(Buffer.from(await reference.arrayBuffer()),returnedImage.png);
 const other=await f.call('/api/projects',{name:'沿用已保存风格的新工程',width:512,height:512});
 assert.equal(other.status,201);
 const use=await f.call('/api/projects/'+other.value.id+'/visual-input',{...input,savedStyleId:originalStyle.id});
 assert.equal(use.status,200,JSON.stringify(use.value));
 assert.equal(use.value.visualDrafts.input.savedStyle.libraryDigest,originalStyle.digest);
 const chosen=p.referencePlanning.references.find(r=>r.id===p.visualDrafts.selection.referenceId),placed=await f.call(f.base+'/place-page-source',{pageId:p.pages[0].id,referenceId:chosen.id,sourceSha256:chosen.sha256});assert.equal(placed.status,409);assert.match(placed.value.error,/保留要求未通过/);
 const fake=await f.call(f.base+'/review-visual',{...review('pass'),actor:'agent-validation'});assert.equal(fake.status,409);
});

async function removeCanvasCandidate(f,pageId,candidateId){
 const route=f.base+'/pages/'+pageId+'/image-version-canvas',result=await f.call(route);
 const node=result.value.nodes.find(item=>item.id===candidateId);
 assert.ok(node);
 const target={nodeId:node.id,versionId:node.versionId},path=route+'/delete-node';
 const check=await f.call(path+'?'+new URLSearchParams(target));
 assert.equal(check.status,200,JSON.stringify(check.value));
 assert.equal(check.value.reason,null);
 const removed=await f.call(path,{...target,revision:check.value.revision});
 assert.equal(removed.status,200,JSON.stringify(removed.value));
 assert.ok(!(await f.call(route)).value.nodes.some(item=>item.id===candidateId));
}

test('删除整图候选后，旧结果隐藏该稿并拒绝新审核和保存风格，撤销后恢复入口',async t=>{
 const f=await fixture(t),context=await authorized(f),{envelope}=await submit(f,context,'deleted-visual-candidate');
 await claim(f,envelope);await callback(f,envelope,'completed',(await returned(f,envelope)).result);
 const {pageId}=context,{value:project}=await f.call(f.base),[candidate]=project.visualDrafts.candidates;
 const review=comparisonReview(candidate),save={pageId,candidateId:candidate.id,fromResult:true,operationId:randomUUID(),
  name:'已审核的独立风格',rules:{palette:'青色',shape:'圆角',material:'纸质'}};
 assert.equal((await f.call(f.base+'/review-visual',review)).status,200);
 const published=await f.call(f.base+'/save-style',save);
 assert.equal(published.status,200,JSON.stringify(published.value));
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 async function openResults(){
  const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
  t.after(()=>page.dispose());
  await page.click('#visual-button');
  return page.$('#visual-choice').children.map(option=>option.value);
 }
 assert.ok((await openResults()).includes(candidate.id));
 await removeCanvasCandidate(f,pageId,candidate.id);
 await t.test('旧结果列表过滤已删除节点',async()=>{
  assert.ok(!(await openResults()).includes(candidate.id));
 });
 await t.test('删除后拒绝新风格，但原保存请求仍可核对',async()=>{
  const replay=await f.call(f.base+'/save-style',save);
  assert.equal(replay.status,200);
  assert.equal(replay.value.style.id,published.value.style.id);
  const blocked=await f.call(f.base+'/save-style',{...save,operationId:randomUUID(),name:'删除后的新风格'});
  assert.equal(blocked.status,409,blocked.value.error);
  assert.match(blocked.value.error,/删除.*恢复/);
 });
 await t.test('旧审核请求不能写入已删除节点',async()=>{
  const blocked=await f.call(f.base+'/review-visual',review);
  assert.equal(blocked.status,409,blocked.value.error);
  assert.match(blocked.value.error,/删除.*恢复/);
 });
 await t.test('旧候选恢复输入命令不能覆盖当前需求',async()=>{
  const current=(await f.call(f.base)).value.visualDrafts;
  const blocked=await f.call(f.base+'/restore-visual-input',{pageId,candidateId:candidate.id});
  assert.equal(blocked.status,409,blocked.value.error);
  assert.match(blocked.value.error,/删除.*恢复/);
  assert.deepEqual((await f.call(f.base)).value.visualDrafts,current);
 });
 const undo=await f.call(f.base+'/undo',{});
 assert.equal(undo.status,200,JSON.stringify(undo.value));
 assert.ok((await openResults()).includes(candidate.id));
 assert.equal((await f.call(f.base+'/review-visual',review)).status,200);
 assert.equal((await f.call(f.base+'/save-style',{...save,operationId:randomUUID(),name:'恢复后的风格'})).status,200);
});

async function createIndependentCanvasCandidate(f,pageId,sourceId,png){
 const route=f.base+'/pages/'+pageId+'/image-edits',target={nodeId:sourceId,versionId:sourceId};
 const {value:preview}=await f.call(route+'/preview?'+new URLSearchParams(target));
 const attemptId=randomUUID(),requestId=randomUUID(),resultPath=join(f.root,'独立图版.png');
 await writeFile(resultPath,png);
 assert.equal((await f.call(route,{...target,requestId,sha256:preview.sha256,instructions:'原图的另一个独立分支',callLimit:1})).status,200);
 assert.equal((await f.call(route+'/'+requestId+'/begin',{attemptId})).status,200);
 const independent=await f.call(route+'/'+requestId+'/sync',{attemptId,status:'completed',resultPath});
 assert.equal(independent.status,200,JSON.stringify(independent.value));
 return independent.value.attempts[0].result.nodeId;
}

test('删除无关图版后仍能审核同页候选，真实源图层变化仍需重新核对',async t=>{
 const f=await fixture(t),pageId=f.project.pages[0].id;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const original=await f.call(f.base+'/references',{pageId,name:'审核原图.png',role:'structure',canvasAction:'replace',png:png.toString('base64')});
 assert.equal(original.status,200,JSON.stringify(original.value));
 const reference=(await f.call(f.base)).value.referencePlanning.references[0];
 const unrelatedId=await createIndependentCanvasCandidate(f,pageId,reference.id,png);
 const prepared=await f.call(f.base+'/visual-input',{...input,pageId,structureReferenceId:reference.id});
 assert.equal(prepared.status,200,JSON.stringify(prepared.value));
 const {digest:inputDigest}=prepared.value.visualDrafts.input;
 const approval=await f.call(f.base+'/approve-visual',{...permission,inputDigest,authorizationSource:'prior-chat-approval'});
 assert.equal(approval.status,200,JSON.stringify(approval.value));
 const {id:approvalId}=approval.value.visualDrafts.approvals.at(-1);
 const {envelope}=await submit(f,{projectId:f.project.id,pageId,inputDigest,approvalId},'unrelated-visual-deletion');
 await claim(f,envelope);await callback(f,envelope,'completed',(await returned(f,envelope)).result);
 const {value:before}=await f.call(f.base);
 const candidate=before.visualDrafts.candidates.find(item=>item.attemptId===envelope.context.attemptId);
 const review=comparisonReview(candidate);
 assert.equal((await f.call(f.base+'/review-visual',review)).status,200);
 await removeCanvasCandidate(f,pageId,unrelatedId);
 const reviewed=await f.call(f.base+'/review-visual',review);
 assert.equal(reviewed.status,200,reviewed.value.error);
 const frozen=reviewed.value.visualDrafts.attempts.find(item=>item.id===candidate.attemptId);
 assert.deepEqual(frozen.context.input.preservation,envelope.context.input.preservation);
 assert.equal((await f.call(f.base+'/text',{pageId,content:'真实页面编辑'})).status,200);
 const changed=await f.call(f.base+'/review-visual',review);
 assert.equal(changed.status,409,JSON.stringify(changed.value));
 assert.match(changed.value.error,/源图层|页面版本/);
});

test('已冻结的旧全页摘要可跨节点删除和恢复核对，页面内容与历史摘要仍需一致',()=>{
 const page={id:randomUUID(),width:512,height:512,instances:[]};
 const snapshot={...page,deletedImageVersionNodes:[randomUUID()]};
 const frozen={digest:hash(JSON.stringify(snapshot)),snapshot};
 assert.ok(matchesVisualSourcePage(page,frozen));
 assert.ok(matchesVisualSourcePage({...page,deletedImageVersionNodes:[randomUUID()]},frozen));
 assert.ok(!matchesVisualSourcePage({...page,width:640},frozen));
 assert.ok(!matchesVisualSourcePage(page,{...frozen,snapshot:{...snapshot,deletedImageVersionNodes:[]}}));
});

test('删除独立审核稿后旧入口隐藏实际合成图，画布原返回仍可查看',async t=>{
 const f=await fixture(t),pageId=f.project.pages[0].id,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const reference=(await f.call(f.base+'/references',{name:'审核分支原图.png',role:'structure',png:png.toString('base64')})).value.referencePlanning.references[0];
 const prepared=await f.call(f.base+'/visual-input',{...input,structureReferenceId:reference.id,
  creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'region',description:'只调整边框',region:{x:20,y:30,width:70,height:40}}});
 assert.equal(prepared.status,200,prepared.value.error);
 const {digest:inputDigest}=prepared.value.visualDrafts.input;
 const approval=await f.call(f.base+'/approve-visual',{...permission,inputDigest});
 assert.equal(approval.status,200,approval.value.error);
 const first=await submit(f,{projectId:f.project.id,pageId,inputDigest,approvalId:approval.value.visualDrafts.approvals.at(-1).id},'composition-node-delete');
 await claim(f,first.envelope);await callback(f,first.envelope,'completed',(await returned(f,first.envelope)).result);
 const candidateId=first.envelope.context.attemptId,{value:snapshot}=await f.call(f.base+'/prepare-visual-composition',{candidateId});
 const composedBytes=pngWithDistinctDigest(png);
 const composed=await f.call(f.base+'/finish-visual-composition',{candidateId,inputDigest,snapshotDigest:snapshot.snapshotDigest,png:composedBytes.toString('base64')});
 assert.equal(composed.status,200,composed.value.error);
 const candidate=composed.value.visualDrafts.candidates.find(item=>item.id===candidateId),review=comparisonReview(candidate);
 async function approveCandidate(value){
  assert.equal((await f.call(f.base+'/review-visual',comparisonReview(value))).status,200);
  const result=await f.call(f.base+'/select-visual',{pageId,candidateId:value.id,inputDigest:value.inputDigest,actor:'user',confirmationEvidence:'明确确认实际审核图'});
  assert.equal(result.status,200,result.value.error);
  return result.value.visualDrafts.selection;
 }
 const {referenceId}=await approveCandidate(candidate);
 const next=await submit(f,await authorized(f),'composition-node-delete-next');
 await claim(f,next.envelope);await callback(f,next.envelope,'completed',(await returned(f,next.envelope)).result);
 const second=(await f.call(f.base)).value.visualDrafts.candidates.find(item=>item.attemptId===next.envelope.context.attemptId);
 await approveCandidate(second);
 const graph=f.base+'/pages/'+pageId+'/image-version-canvas';
 assert.equal((await f.call(graph)).value.nodes.find(node=>node.id===referenceId).preview.sha256,hash(composedBytes));
 await removeCanvasCandidate(f,pageId,referenceId);
 assert.equal((await f.call(graph)).value.nodes.find(node=>node.id===candidateId).preview.sha256,hash(png));
 const {openEditorPage}=await import('../../test-support/editor-page.js'),ui=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>ui.dispose());
 await ui.click('#visual-button');
 assert.ok(!ui.$('#visual-choice').children.some(option=>option.value===candidateId));
 assert.ok(ui.$('#visual-choice').children.some(option=>option.value===second.id));
 assert.equal((await f.call(f.base+'/review-visual',review)).status,409);
 const save={pageId,candidateId,fromResult:true,operationId:randomUUID(),name:'合成审核稿风格',
  rules:{palette:'青色',shape:'圆角',material:'纸质'}};
 assert.equal((await f.call(f.base+'/save-style',save)).status,409);
 assert.equal((await f.call(f.base+'/undo',{})).status,200);
 assert.equal((await f.call(f.base+'/review-visual',review)).status,200);
 const saved=await f.call(f.base+'/save-style',save);
 assert.equal(saved.status,200,saved.value.error);
 assert.equal(saved.value.style.source.sourceSha256,hash(composedBytes));
});

test('核对视觉稿素材期间撤销其他界面的编辑后，审核和采用须重新确认',async t=>{
 for(const action of ['review-visual','select-visual'])await t.test(action,async t=>{
  const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
  assert.equal((await f.call(f.base+'/import',{name:'保留图层',png:png.toString('base64')})).status,200);
  const pages=(await f.call(f.base+'/pages',{operationId:'other-edit-page',name:'另一个界面',width:512,height:512})).value.pages;
  const otherPage=pages[1].id;
  const context=await authorized(f),request=await submit(f,context,'review-during-undo');
  await claim(f,request.envelope);await callback(f,request.envelope,'completed',(await returned(f,request.envelope)).result);
  const before=(await f.call(f.base)).value,candidate=before.visualDrafts.candidates[0],review=comparisonReview(candidate);
  assert.equal((await f.call(f.base+'/text',{pageId:otherPage,content:'待撤销文字'})).status,200);
  let release,arrive;
  const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),asset=f.service.asset.bind(f.service);
  f.service.asset=async(...args)=>{const bytes=await asset(...args);arrive();await gate;return bytes;};
  const selection={candidateId:candidate.id,inputDigest:context.inputDigest,actor:'user',confirmationEvidence:'实际查看后明确采用',review};
  const saving=f.call(f.base+'/'+action,action==='review-visual'?review:selection);
  await Promise.race([arrived,saving.then(result=>assert.fail(JSON.stringify(result)))]);
  let undone,conflict;
  try{undone=await f.call(f.base+'/undo',{},{},AbortSignal.timeout(5000));}
  finally{release();conflict=await saving;}
  assert.equal(undone.status,200);
  assert.deepEqual(undone.value.pages,before.pages);
  assert.equal(conflict.status,409,JSON.stringify(conflict.value));
  assert.match(conflict.value.error,/工程或候选版本已变化/);
  const current=(await f.call(f.base)).value;
  assert.equal(current.revision,undone.value.revision);
  assert.deepEqual(current.visualDrafts,before.visualDrafts);
  assert.deepEqual(current.referencePlanning,before.referencePlanning);
  assert.equal((await f.call(f.base+'/'+action,action==='review-visual'?review:selection)).status,200);
  const reopened=(await f.call(f.base+'/open',{})).value;
  assert.deepEqual(reopened.pages,before.pages);
  assert.equal(reopened.visualDrafts.candidates[0].preservationReview.status,'pass');
  if(action==='select-visual')assert.equal(reopened.visualDrafts.selection.candidateId,candidate.id);
 });
});

test('准确矩形与源层版本冻结，数值改变后拒绝旧调用且修改保留要求使旧批准失效',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));let p=(await f.call(f.base+'/references',{name:'矩形原图.png',role:'structure',png:png.toString('base64')})).value;
 p=(await f.call(f.base+'/text',{content:'100',role:'value'})).value;
 const reference=p.referencePlanning.references[0],value={...input,pageId:p.pages[0].id,structureReferenceId:reference.id,creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'region',description:'仅修改中心区域',region:{x:20,y:30,width:70,height:40}}};
 p=(await f.call(f.base+'/visual-input',value)).value;const frozen=p.visualDrafts.input;
 assert.equal(frozen.preservation.layers[0].instance.content,'100');assert.deepEqual(frozen.preservation.region,{x:20,y:30,width:70,height:40});
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:frozen.digest})).value;const r=await submit(f,{projectId:p.id,pageId:p.pages[0].id,inputDigest:frozen.digest,approvalId:p.visualDrafts.approvals[0].id},'rectangle-stale');
 await f.call(f.base+'/text/'+p.pages[0].instances[0].id,{content:'101'});const denied=await claim(f,r.envelope);assert.equal(denied.status,409);assert.match(denied.value.error,/源图层|页面版本/);
 const current=(await f.call(f.base)).value;assert.equal(current.visualDrafts.attempts[0].dispatchedAt,undefined);assert.equal(current.pages[0].instances[0].content,'101');
 const revised=await f.call(f.base+'/visual-input',{...value,preservation:{rules:{...frozen.preservation.rules,overlay:'保留原压暗蒙层，缺失应判失败'}}});assert.equal(revised.status,200);assert.notEqual(revised.value.visualDrafts.input.digest,frozen.digest);
 const oldApproval=await f.call(f.base+'/approve-visual',{...permission,inputDigest:frozen.digest});assert.equal(oldApproval.status,409);assert.equal(revised.value.visualDrafts.approvals.length,1);assert.equal(f.envelopes.length,1);
});

test('圈选细节冻结原图像素区域及外围保留要求，候选保留父版本并可恢复原目标',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=(await f.call(f.base+'/references',{name:'奖励原图.png',role:'structure',png:png.toString('base64')})).value;
 const reference=p.referencePlanning.references[0],detail={kind:'region',description:'按钮边框加厚，保留领取文字',region:{x:20,y:30,width:70,height:40}};
 const saved=await f.call(f.base+'/visual-input',{...input,structureReferenceId:reference.id,creationControls:{style:'preserve',layout:'preserve'},detailTarget:detail});assert.equal(saved.status,200);p=saved.value;
 assert.equal(p.visualDrafts.input.detailTarget.source.id,reference.id);assert.deepEqual(p.visualDrafts.input.detailTarget.region,detail.region);assert.deepEqual(p.visualDrafts.input.detailTarget.preserveOutside,{content:true,layout:true,style:true});
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),panel=await openVisualPanel({...f,project:p}),summary=panel.elements.get('visual-detail-review').textContent;
 assert.ok(summary.includes(reference.name));assert.ok(summary.includes(reference.id));assert.ok(summary.includes(reference.sha256));
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const r=await submit(f,{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id},'region-detail');assert.equal(r.result.status,202);
 const e=r.envelope;assert.match(e.context.parameters.prompt,/按钮边框加厚/);assert.match(e.context.parameters.prompt,/区域外.*内容.*布局.*风格/);assert.match(e.context.parameters.prompt,/20.*30.*70.*40/);assert.equal(e.context.input.detailTarget.source.sha256,reference.sha256);
 assertVisualFinishPrompt(e.context.parameters.prompt);
 assert.match(e.context.parameters.prompt,/成品感规则应用于指定的细节或圈选区域/);
 await claim(f,e);const result=await returned(f,e);await callback(f,e,'completed',result.result);
 p=(await f.call(f.base+'/open',{})).value;const candidate=p.visualDrafts.candidates[0];assert.equal(candidate.parentVersionId,reference.id);
 await f.call(f.base+'/visual-input',input);p=(await f.call(f.base+'/restore-visual-input',{candidateId:candidate.id,pageId:p.pages[0].id})).value;assert.deepEqual(p.visualDrafts.input.detailTarget.region,detail.region);assert.equal(f.envelopes.length,1);
 const invalid=await f.call(f.base+'/visual-input',{...input,structureReferenceId:reference.id,detailTarget:{...detail,region:{x:150,y:30,width:70,height:40}}});assert.equal(invalid.status,400);assert.match(invalid.value.error,/区域.*原图/);
});

function pngWithDistinctDigest(png){
 // 只在 IEND 前插入合法 tEXt 块，保留原像素与尺寸。
 const textChunk=Buffer.from('0000001174455874436f6d6d656e7400616c7465726e617465bb7a5800','hex');
 return Buffer.concat([png.subarray(0,-12),textChunk,png.subarray(-12)]);
}

test('组合快照建立后删除无关节点，撤销其他界面编辑后仍可按原快照重试',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const reference=(await f.call(f.base+'/references',{name:'组合原图.png',role:'structure',png:png.toString('base64')})).value.referencePlanning.references[0];
 const unrelatedId=await createIndependentCanvasCandidate(f,f.project.pages[0].id,reference.id,png);
 const saved=(await f.call(f.base+'/visual-input',{...input,structureReferenceId:reference.id,creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'region',description:'只调整边框',region:{x:20,y:30,width:70,height:40}}})).value;
 const inputDigest=saved.visualDrafts.input.digest;
 const approved=(await f.call(f.base+'/approve-visual',{...permission,inputDigest})).value;
 const context={projectId:f.project.id,pageId:saved.pages[0].id,inputDigest,approvalId:approved.visualDrafts.approvals[0].id};
 const request=await submit(f,context,'composition-during-undo');
 await claim(f,request.envelope);await callback(f,request.envelope,'completed',(await returned(f,request.envelope)).result);
 const candidate=(await f.call(f.base)).value.visualDrafts.candidates.find(item=>item.attemptId===request.envelope.context.attemptId),candidateId=candidate.id;
 const otherPage=(await f.call(f.base+'/pages',{operationId:'another-page',name:'另一个界面',width:512,height:512})).value.pages[1].id;
 const prepared=await f.call(f.base+'/prepare-visual-composition',{candidateId});
 assert.equal(prepared.status,200,JSON.stringify(prepared.value));
 await removeCanvasCandidate(f,context.pageId,unrelatedId);
 await f.call(f.base+'/text',{pageId:otherPage,content:'待撤销文字'});
 const finish=bytes=>f.call(f.base+'/finish-visual-composition',{candidateId,inputDigest,snapshotDigest:prepared.value.snapshotDigest,png:bytes.toString('base64')});
 let release,arrive,undo,conflict;
 const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),originalWrite=fs.writeFile;
 fs.writeFile=async(path,...args)=>{
  await originalWrite(path,...args);
  if(basename(path).startsWith('composite-')){arrive();await gate;}
 };
 syncBuiltinESMExports();
 try{
  const composing=finish(png);
  try{
   await Promise.race([arrived,composing.then(result=>assert.fail(JSON.stringify(result)))]);
   undo=await f.call(f.base+'/undo',{},{},AbortSignal.timeout(5000));
  }finally{release();conflict=await composing;}
 }finally{fs.writeFile=originalWrite;syncBuiltinESMExports();}
 assert.equal(undo.status,200);
 assert.deepEqual(undo.value.pages[1].instances,[]);
 assert.equal(conflict.status,409,JSON.stringify(conflict.value));
 assert.equal((await f.call(f.base)).value.visualDrafts.candidates.find(item=>item.id===candidateId).effective,undefined);
 assert.deepEqual((await fs.readdir(dirname(candidate.path))).filter(name=>name.startsWith('composite-')),[]);
 const alternate=pngWithDistinctDigest(png);
 const retried=await finish(alternate);
 assert.equal(retried.status,200,JSON.stringify(retried.value));
 const effective=retried.value.visualDrafts.candidates.find(item=>item.id===candidateId).effective;
 assert.equal(effective.sha256,hash(alternate));
 assert.deepEqual(await readFile(effective.path),alternate);
 assert.equal((await finish(alternate)).status,200);
 assert.equal((await finish(png)).status,409);
 assert.deepEqual(await readFile(effective.path),alternate);
 assert.equal((await f.call(f.base+'/open',{})).value.visualDrafts.candidates.find(item=>item.id===candidateId).effective.sha256,hash(alternate));
});

test('文字细节以本页候选为源版本，等待期间新目标得到保护且历史原输入完整恢复',async t=>{
 const f=await fixture(t),context=await authorized(f),first=await submit(f,context,'detail-basis');await claim(f,first.envelope);await callback(f,first.envelope,'completed',(await returned(f,first.envelope)).result);
 let p=(await f.call(f.base)).value;const original=p.visualDrafts.candidates[0];
 const local={...input,creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'description',description:'只把领取按钮改成蓝色，文字保持',sourceCandidateId:original.id}};
 p=(await f.call(f.base+'/visual-input',local)).value;assert.equal(p.visualDrafts.input.sourceCandidateId,original.id);assert.equal(p.visualDrafts.input.detailTarget.source.id,original.id);
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),panel=await openVisualPanel({...f,project:p});
 const summary=panel.elements.get('visual-detail-review').textContent;
 assert.match(summary,/原图来源：视觉稿版本 1/);assert.ok(summary.includes(original.id));assert.ok(summary.includes(original.sha256),'提交前可审阅具体源图片摘要');
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const second=await submit(f,{...context,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id},'detail-description');assert.equal(second.result.status,202);const e=second.envelope;
 assertVisualFinishPrompt(e.context.parameters.prompt);
 assert.match(e.context.parameters.prompt,/仅对明确描述的目标作出修改/);
 assert.deepEqual(e.context.parameters.referenced_image_paths,[original.path]);assert.equal(e.context.parentVersionId,original.id);await claim(f,e);
 const newTarget=await f.call(f.base+'/visual-input',{...local,detailTarget:{...local.detailTarget,description:'只改标题大小'}});assert.equal(newTarget.status,200);
 const late=await callback(f,e,'completed',(await returned(f,e)).result);assert.equal(late.value.application.status,'conflict');
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.input.detailTarget.description,'只改标题大小');assert.equal(p.visualDrafts.selection,null);assert.equal(p.visualDrafts.candidates.length,2);assert.equal(p.visualDrafts.candidates[1].detailTarget.description,local.detailTarget.description);
 const restore=await f.call(f.base+'/restore-visual-input',{candidateId:p.visualDrafts.candidates[1].id,pageId:p.pages[0].id});assert.equal(restore.status,200);assert.equal(restore.value.visualDrafts.input.detailTarget.source.id,original.id);assert.equal(f.envelopes.length,2);
});

test('旧视觉请求待核实时，从同一具体源版本建立独立局部修改并单独批准',async t=>{
 let signalWriting,allowFailure;
 const writing=new Promise(resolve=>{signalWriting=resolve;}),finishWrite=new Promise(resolve=>{allowFailure=resolve;});
 const f=await fixture(t,{projectFileIO:{async writeFile(path,data){
  if(JSON.parse(data).pageOperations?.some(record=>record.operationId==='fork-write-failure')){
   signalWriting();
   await finishWrite;
   throw new Error('受控独立页保存失败');
  }
  return writeFile(path,data);
 }}}),context=await authorized(f),first=await submit(f,context,'detail-fork-source');
 await claim(f,first.envelope);
 const originalImage=await returned(f,first.envelope);
 await callback(f,first.envelope,'completed',originalImage.result);
 let p=(await f.call(f.base)).value;
 const source=p.visualDrafts.candidates[0],region={x:20,y:30,width:70,height:40};
 const manualEdit=await f.call(f.base+'/text',{pageId:context.pageId,content:'100',role:'value'});
 assert.equal(manualEdit.status,200);
 const detail={...input,pageId:context.pageId,creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'region',description:'仅加厚框选按钮边框',sourceCandidateId:source.id,region}};
 p=(await f.call(f.base+'/visual-input',detail)).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js');
 const body={operationId:'detail-fork',pageId:context.pageId,inputDigest:p.visualDrafts.input.digest};
 const beforePending=await openVisualPanel({...f,project:p});
 await beforePending.click('visual-step-approval');
 assert.equal(beforePending.elements.get('visual-fork-detail').hidden,true);
 assert.equal((await f.call(f.base+'/fork-visual-detail',body)).status,409);
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const originalContext={...context,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id};
 const pending=await submit(f,originalContext,'detail-fork-original');
 assert.equal(pending.result.status,202);
 const blocked=await submit(f,originalContext,'detail-fork-same-page');
 assert.match(blocked.result.value.error,/原视觉稿请求仍待核实/);
 const otherPage=(await f.call(f.base+'/pages',{operationId:'unrelated-detail-page',name:'其他页面',width:512,height:512})).value.pages.at(-1);
 assert.equal((await f.call(f.base+'/visual-input',{...detail,pageId:otherPage.id})).status,409);
 const failedSave=f.call(f.base+'/fork-visual-detail',{...body,operationId:'fork-write-failure'});
 await Promise.race([writing,failedSave.then(result=>{throw new Error('独立页保存测试未达到写入：'+result.status);})]);
 let duringSave;
 try{
  assert.equal((await f.call(f.base)).value.pages.length,2);
  duringSave=await f.call(f.base+'/text',{pageId:otherPage.id,content:'并发保留的文字',role:'value'});
 }finally{allowFailure();}
 assert.equal(duringSave.status,200);
 assert.equal((await failedSave).status,500);
 const failedProject=(await f.call(f.base)).value;
 assert.equal(failedProject.pages.length,2);
 assert.equal(failedProject.pages.find(page=>page.id===otherPage.id).instances[0].content,'并发保留的文字');
 const undoAfterFailedSave=await f.call(f.base+'/undo',{});
 assert.equal(undoAfterFailedSave.status,200);
 assert.deepEqual(undoAfterFailedSave.value.pages.map(page=>page.id),[context.pageId,otherPage.id],'撤销并发文字时，保存失败的独立页不会复现');
 const before=(await f.call(f.base)).value;
 await writeFile(source.path,Buffer.concat([originalImage.png,Buffer.from('异动')]));
 const damaged=await f.call(f.base+'/fork-visual-detail',body);
 assert.equal(damaged.status,409);assert.match(damaged.value.error,/PNG 摘要不符/);
 await writeFile(source.path,originalImage.png);
 assert.equal((await f.call(f.base)).value.pages.length,before.pages.length);
 const originalPanel=await openVisualPanel({...f,project:before,uuid:()=>body.operationId,dropResponse:path=>path.endsWith('/fork-visual-detail')});
 await originalPanel.click('visual-step-approval');
 const action=originalPanel.elements.get('visual-fork-detail');
 assert.ok(action&&!action.hidden&&!action.disabled,'原请求仍待核实时可从已保存的具体原图继续独立局部修改');
 const [,simultaneous]=await Promise.all([originalPanel.click('visual-fork-detail'),f.call(f.base+'/fork-visual-detail',body)]);
 assert.equal(originalPanel.pageId,context.pageId);
 assert.match(originalPanel.elements.get('visual-status').textContent,/未收到已保存的结果/);
 const afterLostResponse=(await f.call(f.base)).value;
 assert.equal(afterLostResponse.pages.length,before.pages.length+1);
 assert.equal((await f.call(f.base+'/fork-visual-detail',{...body,operationId:'fresh-client-after-lost-reply'})).value.pageId,simultaneous.value.pageId);
 const panel=await openVisualPanel({...f,project:afterLostResponse,uuid:()=>'different-operation-after-reload'});
 await panel.click('visual-step-approval');
 assert.equal(panel.elements.get('visual-fork-detail').textContent,'继续此原图的独立局部修改');
 await panel.click('visual-fork-detail');
 const branched=panel.project,pageId=panel.pageId;
 assert.notEqual(pageId,context.pageId);
 assert.equal(simultaneous.value.pageId,pageId);assert.equal(branched.pages.length,before.pages.length+1);
 assert.match(panel.elements.get('visual-detail-review').textContent,new RegExp(source.interfaceVersionId));
 assert.equal(panel.elements.get('visual-detail-source').value,'candidate:'+source.id);
 assert.equal(panel.elements.get('visual-submit').disabled,true);
 assert.equal(panel.elements.get('visual-back').textContent,'返回原画布');
 await panel.click('visual-back');assert.equal(panel.pageId,context.pageId);
 const saved=branched.visualDrafts.pageInputs[pageId];
 assert.deepEqual(saved.detailTarget,before.visualDrafts.input.detailTarget);
 assert.equal(saved.preservation.source.sha256,source.sha256);
 assert.equal(saved.preservation.sourcePage.id,pageId);
 assert.equal(saved.pageId,pageId);
 assert.deepEqual(branched.visualDrafts.input,before.visualDrafts.input);
 for(const key of ['attempts','requests','candidates','approvals','selection'])assert.deepEqual(branched.visualDrafts[key],before.visualDrafts[key]);
 assert.equal(f.envelopes.length,2);
 const undone=await f.call(f.base+'/undo',{});
 assert.equal(undone.status,200,JSON.stringify(undone.value));
 assert.deepEqual(undone.value.pages,before.pages,'撤销独立页创建不撤销较早的页面或人工编辑');
 assert.equal((await f.call(f.base+'/fork-visual-detail',body)).status,409);
 const redone=await f.call(f.base+'/redo',{});
 assert.equal(redone.status,200,JSON.stringify(redone.value));
 assert.deepEqual(redone.value.pages,branched.pages);
 assert.equal((await f.call(f.base+'/fork-visual-detail',body)).value.pageId,pageId);
 assert.equal((await f.call(f.base+'/fork-visual-detail',{...body,operationId:'stale-detail-fork',inputDigest:'stale'})).status,409);
 const unauthorized=await submit(f,{...originalContext,pageId,inputDigest:saved.digest},'detail-fork-with-old-approval');
 assert.match(unauthorized.result.value.error,/先确认有效的用户视觉稿范围与预算/);
 p=(await f.call(f.base)).value;
 assert.deepEqual(p.visualDrafts.pageInputs[pageId].detailTarget.source,saved.detailTarget.source);
 p=(await f.call(f.base+'/approve-visual',{...permission,pageId,inputDigest:saved.digest})).value;
 const next=await submit(f,{projectId:p.id,pageId,inputDigest:saved.digest,approvalId:p.visualDrafts.approvals.at(-1).id},'detail-fork-independent');
 assert.equal(next.result.status,202,JSON.stringify(next.result.value));
 const e=next.envelope;
 const pendingUndo=await f.call(f.base+'/undo',{});
 assert.equal(pendingUndo.status,409);assert.match(pendingUndo.value.error,/待核对.*任务/);
 const pendingDelete=await f.call(f.base+'/delete-page',{operationId:'delete-pending-detail-branch',pageId,revision:p.revision});
 assert.equal(pendingDelete.status,409);assert.match(pendingDelete.value.error,/待核对.*任务/);
 assert.equal(e.context.parentVersionId,source.interfaceVersionId);
 assert.equal(e.context.interfaceId,pending.envelope.context.interfaceId);
 assert.equal(e.targetThreadId,pending.envelope.targetThreadId);
 assert.deepEqual(e.context.parameters.referenced_image_paths,[source.path]);
 await writeFile(source.path,Buffer.concat([originalImage.png,Buffer.from('领取前异动')]));
 const rejected=await claim(f,e);
 assert.equal(rejected.status,409);assert.match(rejected.value.error,/保留源图摘要已变化/);
 await writeFile(source.path,originalImage.png);
 assert.equal((await claim(f,e)).value.application.dispatchGranted,true);
 assert.equal((await claim(f,e)).value.application.dispatchGranted,false);
 assert.equal((await f.call(f.base+'/text',{pageId:context.pageId,content:'101',role:'value'})).status,200);
 await callback(f,e,'completed',(await returned(f,e)).result);
 p=(await f.call(f.base+'/open',{})).value;
 assert.deepEqual(p.visualDrafts.attempts.find(a=>a.id===pending.envelope.context.attemptId),before.visualDrafts.attempts.at(-1));
 assert.deepEqual(p.visualDrafts.candidates[0],source);
 const child=p.visualDrafts.candidates.at(-1);
 assert.equal(child.parentVersionId,source.interfaceVersionId);
 const comparison=await f.call(f.base+'/prepare-visual-composition',{candidateId:child.id});
 assert.equal(comparison.status,200);assert.deepEqual(comparison.value.region,region);
 assert.equal(comparison.value.sourceSha256,source.sha256);
 assert.deepEqual(Buffer.from(comparison.value.assets[0].png,'base64'),originalImage.png);
 const composed=await f.call(f.base+'/finish-visual-composition',{candidateId:child.id,inputDigest:child.inputDigest,snapshotDigest:comparison.value.snapshotDigest,png:originalImage.png.toString('base64')});
 assert.equal(composed.status,200,JSON.stringify(composed.value));
 const adopted=await f.call(f.base+'/select-visual',{pageId,candidateId:child.id,inputDigest:child.inputDigest,actor:'user',confirmationEvidence:'对照后明确采用确定性夹具',review:comparisonReview(composed.value.visualDrafts.candidates.at(-1))});
 assert.equal(adopted.status,200,JSON.stringify(adopted.value));p=adopted.value;
 assert.equal(p.visualDrafts.pageSelections[pageId].candidateId,child.id);
 assert.deepEqual(p.pages.find(page=>page.id===context.pageId).instances.map(n=>n.content),['100','101']);
 assert.deepEqual(p.visualDrafts.candidates[0],source);
 assert.deepEqual(await readFile(source.path),originalImage.png);
 assert.equal(f.envelopes.length,3);
 const {server:restored,origin}=await startTestServer(()=>createEditorServer({root:f.root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){f.envelopes.push(e);}}}}));
 t.after(async()=>{restored.closeAllConnections();await new Promise(r=>restored.close(r));});
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const response=await fetch(origin+f.base+'/open',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:'{}'});
 assert.equal(response.status,200);
 const reopened=await response.json(),reopenedPanel=await openVisualPanel({origin,token,project:reopened,initialPageId:pageId});
 assert.equal(reopenedPanel.elements.get('visual-detail-source').value,'candidate:'+source.id);
 assert.match(reopenedPanel.elements.get('visual-detail-review').textContent,new RegExp(source.sha256));
 assert.equal(reopenedPanel.elements.get('visual-back').textContent,'返回原画布');
 await reopenedPanel.click('visual-back');
 assert.equal(reopenedPanel.pageId,context.pageId);
 assert.deepEqual(reopened.visualDrafts.attempts,p.visualDrafts.attempts);
 assert.equal(f.envelopes.length,3);
});

test('撤销独立页后，待核对原草稿和视觉请求仍保护曾另建局部修改的原页面',async t=>{
 const f=await fixture(t),created=await f.call(f.base+'/pages',{operationId:'create-undo-source-page',name:'原视觉界面',width:512,height:512});
 assert.equal(created.status,200);
 const sourcePage=created.value.pages.at(-1),pageId=sourcePage.id;
 async function saveAndApprove(value){
  const saved=await f.call(f.base+'/visual-input',{...value,pageId});
  assert.equal(saved.status,200,JSON.stringify(saved.value));
  const inputDigest=saved.value.visualDrafts.input.digest,approved=await f.call(f.base+'/approve-visual',{...permission,pageId,inputDigest});
  assert.equal(approved.status,200,JSON.stringify(approved.value));
  return {projectId:f.project.id,pageId,inputDigest,approvalId:approved.value.visualDrafts.approvals.at(-1).id};
 }
 const first=await submit(f,await saveAndApprove(input),'visual-undo-source-version');
 assert.equal(first.result.status,202);
 assert.equal((await claim(f,first.envelope)).value.application.dispatchGranted,true);
 const originalImage=await returned(f,first.envelope);
 await callback(f,first.envelope,'completed',originalImage.result);
 const source=(await f.call(f.base)).value.visualDrafts.candidates[0];
 const context=await saveAndApprove({...input,detailTarget:{kind:'description',sourceCandidateId:source.id,description:'仅调整按钮外框'}});
 const pendingBase=f.base+'/pending-drafts',draftId='original-detail-to-protect',draftPath=pendingBase+'/'+draftId;
 const operation={path:'/api/visual-codex/requests',input:{requestId:'original-detail-unknown',targetThreadId:first.envelope.targetThreadId,text:'已明确原局部修改',context}};
 assert.equal((await f.call(pendingBase,{id:draftId,operation})).status,200);
 const review=await f.call(draftPath+'/review',{confirmed:true});
 assert.equal(review.value.canStart,true);
 const sent=await f.call(draftPath+'/submit',{confirmed:true,revision:review.value.draft.revision});
 assert.equal(sent.value.draft.requestId,operation.input.requestId,JSON.stringify(sent.value));
 const original=f.envelopes.find(e=>e.requestId===operation.input.requestId);
 assert.ok(original);
 assert.equal((await callback(f,original,'unknown',undefined,{error:'受控宿主结果待核对'})).status,200);
 const record=await f.call(draftPath);
 assert.equal(record.value.request.requests[0].status,'unknown');
 assert.equal(record.value.draft.intent.requestId,original.requestId);
 const body={operationId:'branch-for-undo-source',pageId,inputDigest:context.inputDigest};
 const fork=await f.call(f.base+'/fork-visual-detail',body);
 assert.equal(fork.status,200,JSON.stringify(fork.value));
 const firstUndo=await f.call(f.base+'/undo',{});
 assert.equal(firstUndo.status,200);
 assert.equal(firstUndo.value.pages.some(page=>page.id===fork.value.pageId),false);
 assert.deepEqual(firstUndo.value.pages.find(page=>page.id===pageId),sourcePage);
 const sourceUndo=await f.call(f.base+'/undo',{});
 assert.equal(sourceUndo.status,409,sourceUndo.value.error);
 assert.match(sourceUndo.value.error,/待核对.*任务/);
 const current=await f.call(f.base);
 assert.deepEqual(current.value.pages,firstUndo.value.pages);
 assert.deepEqual(current.value.visualDrafts.attempts,firstUndo.value.visualDrafts.attempts);
 assert.deepEqual((await f.call(draftPath)).value,record.value);
 assert.equal(f.envelopes.length,2);
 const redone=await f.call(f.base+'/redo',{});
 assert.equal(redone.status,200);
 const branchPageId=fork.value.pageId,branchInput=redone.value.visualDrafts.pageInputs[branchPageId];
 const branchApproved=await f.call(f.base+'/approve-visual',{...permission,pageId:branchPageId,inputDigest:branchInput.digest});
 assert.equal(branchApproved.status,200);
 const branch=await submit(f,{projectId:f.project.id,pageId:branchPageId,inputDigest:branchInput.digest,approvalId:branchApproved.value.visualDrafts.approvals.at(-1).id},'completed-independent-detail');
 assert.equal(branch.result.status,202);
 assert.equal((await claim(f,branch.envelope)).value.application.dispatchGranted,true);
 await callback(f,branch.envelope,'completed',(await returned(f,branch.envelope)).result);
 const child=(await f.call(f.base)).value.visualDrafts.candidates.at(-1);
 const selected=await f.call(f.base+'/select-visual',{pageId:branchPageId,candidateId:child.id,inputDigest:branchInput.digest,actor:'user',confirmationEvidence:'明确选用受控候选',review:comparisonReview(child)});
 assert.equal(selected.status,200,selected.value.error);
 const completedUndo=await f.call(f.base+'/undo',{});
 assert.equal(completedUndo.status,409,completedUndo.value.error);
 assert.match(completedUndo.value.error,/页面删除/);
 assert.equal((await f.call(f.base)).value.visualDrafts.pageSelections[branchPageId].candidateId,child.id);
 assert.equal((await callback(f,original,'failed',undefined,{error:'受控原请求已结束'})).status,200);
 const deletion=await f.call(f.base+'/delete-page',{operationId:'delete-settled-original-detail',pageId,revision:selected.value.revision});
 assert.equal(deletion.status,200,deletion.value.error);
 assert.equal((await f.call(f.base+'/undo',{})).status,200);
 const later=await submit(f,context,'another-pending-detail-before-redo');
 assert.equal(later.result.status,202);
 const redoDeletion=await f.call(f.base+'/redo',{});
 assert.equal(redoDeletion.status,409,redoDeletion.value.error);
 assert.match(redoDeletion.value.error,/待核对.*任务/);
 const newScope=await f.call(f.base+'/visual-input',{...input,pageId,detailTarget:{kind:'description',sourceCandidateId:source.id,description:'仅调整标题边框'}});
 assert.equal(newScope.status,200);
 const distinct=await f.call(f.base+'/fork-visual-detail',{...body,operationId:'branch-for-distinct-input',inputDigest:newScope.value.visualDrafts.input.digest});
 assert.equal(distinct.status,200,distinct.value.error);
 assert.notEqual(distinct.value.pageId,branchPageId);
 const trash=await f.call(f.base+'/delete-page',{operationId:'trash-selected-independent-detail',pageId:branchPageId,revision:distinct.value.project.revision});
 assert.equal(trash.status,200,trash.value.error);
 assert.equal(trash.value.deletedPages.some(record=>record.page.id===branchPageId),true);
 const restored=await f.call(f.base+'/restore-page',{operationId:'restore-selected-independent-detail',pageId:branchPageId,revision:trash.value.revision});
 assert.equal(restored.status,200,restored.value.error);
 assert.equal(restored.value.visualDrafts.pageSelections[branchPageId].candidateId,child.id);
});

test('截图创作切换到具体视觉稿圈选时，保存与审阅只使用该版本',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=(await f.call(f.base+'/references',{name:'先前绑定的截图.png',role:'structure',png:png.toString('base64')})).value;
 const ref=p.referencePlanning.references[0],context=await authorized(f),first=await submit(f,context,'candidate-before-detail');
 await claim(f,first.envelope);await callback(f,first.envelope,'completed',(await returned(f,first.envelope)).result);
 p=(await f.call(f.base+'/visual-input',{...input,structureReferenceId:ref.id})).value;
 const candidate=p.visualDrafts.candidates[0],{openVisualPanel}=await import('../../test-support/visual-page.js');
 const page=await openVisualPanel({...f,project:p}),n=id=>page.elements.get(id);
 assert.equal(n('visual-source-mode').value,'screenshot');
 n('visual-detail-mode').value='region';n('visual-detail-mode').onchange();
 await page.click('visual-detail-source');await page.click('visual-detail-source-option-candidate:'+candidate.id);
 assert.equal(n('visual-source').hidden,true);
 n('visual-detail-description').value='只调整矩形内的按钮底板，保留文字与边框';
 const map=n('visual-detail-map');n('visual-detail-image').getBoundingClientRect=()=>({left:0,top:0,width:160,height:96});
 map.onpointerdown({clientX:20,clientY:30,pointerId:1,button:0,preventDefault(){}});
 map.onpointerup({clientX:90,clientY:70,pointerId:1,preventDefault(){}});
 await page.click('visual-save-input');
 const saved=page.project.visualDrafts.input;
 assert.equal(saved.structureReference,undefined);
 assert.equal(saved.structureReferenceId,undefined);
 assert.deepEqual(saved.detailTarget.region,{x:20,y:30,width:70,height:40});
 assert.equal(saved.detailTarget.source.id,candidate.id);
 assert.match(n('visual-input-review').textContent,/来源：视觉稿版本 1/);
 assert.ok(n('visual-detail-review').textContent.includes(candidate.sha256));
 await page.click('visual-approve');
 assert.deepEqual(page.project.visualDrafts.approvals.at(-1).input,saved);
 const reopened=await openVisualPanel({...f,project:page.project,storage:page.storage});
 assert.equal(reopened.elements.get('visual-detail-source').value,'candidate:'+candidate.id);
 assert.equal(reopened.elements.get('visual-submit').disabled,false);
 await reopened.click('visual-submit');
 assert.equal(f.envelopes.length,2);
 const e=f.envelopes.at(-1),execution=await claim(f,e);
 assert.equal(execution.value.application.dispatchGranted,true);
 assert.deepEqual(execution.value.application.parameters.referenced_image_paths,[candidate.path]);
});

async function verifyRestoredDetailSubmission(t,{withParent=false,independent=false}={}){
 const f=await fixture(t,{codex:{routing:true,
  verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',checkedAt:new Date().toISOString(),connectionGeneration}),
  checkCapabilities:async({requirements})=>Object.fromEntries(requirements.map(name=>[name,{status:'verified'}])),
  verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))})
 }});
 async function bind(project,threadId){
  const projectId=`controlled-${project.id}`;
  await f.service.selectCodexProject(project.id,{actor:'user',host:'local',projectId,name:'受控测试工程'});
  await f.service.bindConversation(project.id,{actor:'user',role:'planning',pageId:project.pages[0].id,operationId:'controlled-visual-binding',evidence:'受控宿主身份',binding:{host:'local',projectId,threadId,title:'界面设计'}});
 }
 async function waitForEnvelope(requestId){
  let envelope;
  for(let n=0;n<100&&!envelope;n++){
   envelope=f.envelopes.find(item=>item.requestId===requestId);
   if(!envelope)await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.ok(envelope,JSON.stringify((await f.call(`/api/visual-codex/requests/${requestId}`)).value));
  return envelope;
 }
 async function claimImage(envelope){
  const execution={executorId:`executor-${envelope.requestId}`,coordinatorThreadId:envelope.targetThreadId,evidence:'受控执行边界'};
  assert.equal((await callback(f,envelope,'running',{...execution,operation:'execution-claim',capacity:2})).value.application.executionGranted,true);
  assert.equal((await callback(f,envelope,'running',{...execution,operation:'execution-start'})).value.application.status,'execution-started');
  assert.equal((await claim(f,envelope)).value.application.dispatchGranted,true);
 }
 await bind(f.project,'00000000-0000-0000-0000-000000000171');
 const originalContext=await authorized(f,{maxCalls:2});
 for(const requestId of ['other-original-for-restored-detail','selected-original-for-restored-detail']){
  const submitted=await submit(f,originalContext,requestId);
  assert.equal(submitted.result.status,202,JSON.stringify(submitted.result.value));
  const envelope=await waitForEnvelope(requestId);await claimImage(envelope);
  const returnedImage=await returned(f,envelope);
  const completed=await callback(f,envelope,'completed',returnedImage.result,{source:{host:'local',interface:'test image boundary',responseId:requestId}});
  assert.equal(completed.value.application?.status,'applied',JSON.stringify(completed.value));
 }
 const original=(await f.call(f.base)).value,[other,source]=original.visualDrafts.candidates;
 assert.equal(source.pageId,other.pageId);
 assert.equal(source.sha256,other.sha256);
 assert.notEqual(source.id,other.id);
 assert.notEqual(source.file,other.file);
 const backup=await f.call(f.base+'/backup',{});assert.equal(backup.status,200);
 const imported=await f.call('/api/project-import',{archive:backup.value});assert.equal(imported.status,201);
 const copy=imported.value.project,base=`/api/projects/${copy.id}`,pageId=copy.pages[0].id;
 await bind(copy,'00000000-0000-0000-0000-000000000172');
 const saved=await f.call(base+'/visual-input',{...input,pageId,detailTarget:{kind:'region',sourceCandidateId:source.id,description:'只调整圈选内的按钮底板',region:{x:20,y:30,width:70,height:40},source:{id:other.id,path:other.path,file:other.file,sha256:other.sha256}}});
 assert.equal(saved.status,200,JSON.stringify(saved.value));
 const detailSource=saved.value.visualDrafts.input.detailTarget.source;
 assert.equal(detailSource.id,source.id);
 assert.equal(detailSource.file,source.file);
 const inputDigest=saved.value.visualDrafts.input.digest,approved=await f.call(base+'/approve-visual',{...permission,pageId,inputDigest});
 assert.equal(approved.status,200,JSON.stringify(approved.value));
 let context={projectId:copy.id,pageId,inputDigest,approvalId:approved.value.visualDrafts.approvals.at(-1).id,
  ...(withParent?{parentCandidateId:source.id,revisionMessage:'加厚圈选内的按钮底板',revisionScope:'within-approved-scope'}:{})};
 let pending;
 if(independent){
  const old=await submit(f,context,'pending-original-detail');
  assert.equal(old.result.status,202,JSON.stringify(old.result.value));
  pending=await waitForEnvelope('pending-original-detail');
  // 工程中出现排队回执后，再从原请求接口等待该次回执保存。
  let queued;
  for(const deadline=Date.now()+5000;Date.now()<deadline;){
   const project=(await f.call(base)).value;
   queued=project.visualDrafts.requests.find(record=>record.requestId===pending.requestId);
   if(queued?.status==='queued')break;
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(queued?.status,'queued');
  const persisted=await f.call('/api/visual-codex/requests/'+pending.requestId,undefined,{'X-LayerScene-Session':old.binding.sessionToken});
  assert.equal(persisted.status,200,JSON.stringify(persisted.value));
  assert.equal(persisted.value.status,'queued');
  assert.equal(persisted.value.revision,queued.revision);
  assert.equal(persisted.value.persistenceError,undefined);
  const fork=await f.call(base+'/fork-visual-detail',{operationId:'fork-restored-detail',pageId,inputDigest});
  assert.equal(fork.status,200,JSON.stringify(fork.value));
  const newPageId=fork.value.pageId,newInput=fork.value.project.visualDrafts.pageInputs[newPageId];
  assert.deepEqual(newInput.detailTarget.source,detailSource);
  const separateApproval=await f.call(base+'/approve-visual',{...permission,pageId:newPageId,inputDigest:newInput.digest});
  assert.equal(separateApproval.status,200,JSON.stringify(separateApproval.value));
  context={projectId:copy.id,pageId:newPageId,inputDigest:newInput.digest,approvalId:separateApproval.value.visualDrafts.approvals.at(-1).id};
 }
 const expectedPath=join(f.root,copy.id,source.file),expectedFiles=[{path:expectedPath,sha256:source.sha256}];
 const projectFiles=manifest=>manifest.files.filter(file=>file.source==='project').map(({path,sha256})=>({path,sha256}));
 const preflightInput={...context,role:'planning',kind:'visual-draft'};
 if(independent){
  const bytes=await readFile(expectedPath);
  await writeFile(expectedPath,Buffer.concat([bytes,Buffer.from('预检前源图异动')]));
  const stale=await f.call(base+'/conversations/preflight',preflightInput);
  assert.equal(stale.value.ready,false);
  const issue=stale.value.checks.find(c=>c.id==='artifacts').files[0];
  assert.equal(issue.path,expectedPath);
  assert.match(issue.message,/摘要.*不符/);
  await writeFile(expectedPath,bytes);
 }
 const preflight=await f.call(base+'/conversations/preflight',preflightInput);
 assert.equal(preflight.value.ready,true,JSON.stringify(preflight.value));
 assert.deepEqual(projectFiles(preflight.value.artifacts),expectedFiles);
 if(!independent){
  const wrongParent=await submit(f,{...context,parentCandidateId:other.id,revisionMessage:'加厚圈选内的按钮底板',revisionScope:'within-approved-scope'},'wrong-parent-same-digest');
  assert.equal(wrongParent.result.status,409);
  assert.match(wrongParent.result.value.error,/与已保存的细节原图不同/);
 }
 const revised=await submit(f,context,'restored-detail');
 assert.equal(revised.result.status,202,JSON.stringify(revised.result.value));
 const revision=await waitForEnvelope('restored-detail');
 assert.equal(revision.conversation.workspaceId,copy.id);
 assert.deepEqual(projectFiles(revision.context.artifactManifest),expectedFiles);
 assert.deepEqual(revision.context.parameters.referenced_image_paths,[expectedPath]);
 if(independent){
  assert.notEqual(revision.context.pageId,pending.context.pageId);
  assert.equal(revision.targetThreadId,pending.targetThreadId);
  assert.equal(revision.context.parentVersionId,source.interfaceVersionId);
 }
 assert.equal(hash(await readFile(expectedPath)),source.sha256);
 await claimImage(revision);
 const reopened=(await f.call(base+'/open',{})).value;
 assert.deepEqual(reopened.visualDrafts.attempts.slice(0,2),original.visualDrafts.attempts);
}

test('恢复副本从具体视觉稿圈选后，公开预检和正式提交均使用副本内的已选原图',t=>verifyRestoredDetailSubmission(t));
test('恢复副本显式指定相同父视觉稿修订，正式提交仍只引用一张已选原图',t=>verifyRestoredDetailSubmission(t,{withParent:true}));
test('独立局部修改的正式预检和同一主聊天派发都使用准确的副本原视觉版本',t=>verifyRestoredDetailSubmission(t,{independent:true}));

test('旧双源输入保留原批准，须保存圈选并重新审阅才可提交',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=(await f.call(f.base+'/references',{name:'旧截图.png',role:'structure',png:png.toString('base64')})).value;
 const ref=p.referencePlanning.references[0],context=await authorized(f,{maxCalls:2}),first=await submit(f,context,'earlier-candidate');
 await claim(f,first.envelope);await callback(f,first.envelope,'completed',(await returned(f,first.envelope)).result);
 const source=await submit(f,context,'candidate-for-legacy-detail');
 assert.equal(source.result.status,202,source.result.value.error);
 await claim(f,source.envelope);await callback(f,source.envelope,'completed',(await returned(f,source.envelope)).result);
 const candidate=(await f.call(f.base)).value.visualDrafts.candidates[1];
 p=(await f.call(f.base+'/visual-input',{...input,detailTarget:{kind:'region',sourceCandidateId:candidate.id,description:'只修改中心底板',region:{x:20,y:30,width:70,height:40}}})).value;
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const second=await submit(f,{...context,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id},'historical-batch-detail-result');
 assert.equal(second.result.status,202,second.result.value.error);
 await claim(f,second.envelope);await callback(f,second.envelope,'completed',(await returned(f,second.envelope)).result);
 p=(await f.call(f.base)).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js');
 const verifyBatchSelection=async(project,result)=>{
  const selected=[];let returnedToBatch=false;
  const resultPanel=await openVisualPanel({...f,project,openOptions:{results:true,candidateId:result.id,range:{kind:'batch',approvalId:result.approvalId,batchId:'batch-detail-result'},onCandidateDraft:value=>selected.push(value.candidateId),onReturn:()=>{returnedToBatch=true;}}});
  const node=id=>resultPanel.elements.get(id),sourceOption=node('visual-detail-source-option-candidate:'+candidate.id);
  assert.equal(node('visual-detail-source').value,sourceOption.value);
  assert.equal(sourceOption.textContent,'视觉稿版本 2');
  assert.match(node('visual-detail-execution').textContent,/原图来源：视觉稿版本 2 · /);
  assert.deepEqual(node('visual-choice').children.map(option=>option.textContent),['请选择视觉稿版本','版本 3']);
  assert.deepEqual(node('visual-revision-source-list').querySelectorAll('button').map(option=>option.textContent),['版本 3']);
  assert.equal(node('visual-candidates').children[0].children[0].alt,'视觉稿版本 3');
  assert.equal(node('visual-select').disabled,false,node('visual-execution-availability').textContent);
  await resultPanel.click('visual-select');
  assert.deepEqual(selected,[result.id]);
  assert.equal(returnedToBatch,true);
 };
 const detailResult=p.visualDrafts.candidates.find(c=>c.approvalId===p.visualDrafts.approvals.at(-1).id);
 await verifyBatchSelection(p,detailResult);
 const {digest:_,...current}=p.visualDrafts.input,oldInput={...current,structureReferenceId:ref.id,structureReference:ref};
 oldInput.digest=hash(JSON.stringify(oldInput));
 const oldApproval={...p.visualDrafts.approvals.at(-1),inputDigest:oldInput.digest,input:oldInput};
 detailResult.inputDigest=oldInput.digest;
 p.visualDrafts.input=p.visualDrafts.pageInputs[context.pageId]=oldInput;
 p.visualDrafts.approvals[p.visualDrafts.approvals.length-1]=oldApproval;
 await writeFile(join(f.root,p.id,'project.json'),JSON.stringify(p));
 p=(await f.call(f.base+'/open',{})).value;
 const panel=await openVisualPanel({...f,project:p}),n=id=>panel.elements.get(id);
 assert.match(n('visual-execution-availability').textContent,/同时冻结了视觉稿版本与旧截图.*页面需求.*重新审阅/);
 assert.equal(n('visual-submit').disabled,true);
 await verifyBatchSelection(p,detailResult);
 const blocked=await submit(f,{...context,inputDigest:oldInput.digest,approvalId:oldApproval.id},'blocked-legacy-detail');
 assert.equal(blocked.result.status,409);
 assert.match(blocked.result.value.error,/页面需求.*重新审阅/);
 const review=await f.call(f.base+'/approve-visual',{...permission,inputDigest:oldInput.digest});
 assert.equal(review.status,409);
 assert.equal(f.envelopes.length,3);
 await panel.click('visual-step-input');await panel.click('visual-save-input');
 const corrected=panel.project.visualDrafts.input;
 assert.notEqual(corrected.digest,oldInput.digest);
 assert.deepEqual(corrected.detailTarget,oldInput.detailTarget);
 assert.equal(corrected.structureReference,undefined);
 assert.deepEqual(panel.project.visualDrafts.approvals.at(-1),oldApproval);
 assert.equal(n('visual-submit').disabled,true);
 await panel.click('visual-approve');
 assert.notEqual(panel.project.visualDrafts.approvals.at(-1).id,oldApproval.id);
 assert.equal(n('visual-submit').disabled,false);
 assert.equal(panel.project.visualDrafts.attempts.length,3);
 assert.equal(f.envelopes.length,3);
});

test('细节入口在缩放原图上框选后保存准确目标，切换返回保留圈选且失败保留修改意见',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));let p=(await f.call(f.base+'/references',{name:'原图.png',role:'structure',png:png.toString('base64')})).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js');const page=await openVisualPanel({...f,project:p}),n=id=>page.elements.get(id);
 n('visual-detail-mode').value='region';n('visual-detail-mode').onchange();n('visual-detail-description').value='只加厚按钮边框';n('visual-detail-description').oninput();
 const image=n('visual-detail-image'),map=n('visual-detail-map');image.getBoundingClientRect=()=>({left:100,top:50,width:320,height:192});
 map.onpointerdown({clientX:140,clientY:110,pointerId:1,button:0,preventDefault(){}});map.onpointermove({clientX:280,clientY:190,pointerId:1,preventDefault(){}});map.onpointerup({clientX:280,clientY:190,pointerId:1,preventDefault(){}});
 n('visual-functions').value=input.functions;await page.click('visual-save-input');assert.match(n('visual-status').textContent,/已保存/);
 assert.deepEqual(page.project.visualDrafts.input.detailTarget.region,{x:20,y:30,width:70,height:40});assert.equal(page.project.visualDrafts.input.creationControls.style,'preserve');
 await page.click('visual-back');const reopened=await openVisualPanel({...f,project:page.project,storage:page.storage});const get=id=>reopened.elements.get(id);assert.equal(get('visual-detail-description').value,'只加厚按钮边框');assert.match(get('visual-detail-summary').textContent,/20.*30.*70.*40/);
 get('visual-detail-description').value='';await reopened.click('visual-save-input');assert.match(get('visual-status').textContent,/细节目标与修改意见/);assert.equal(reopened.project.visualDrafts.input.detailTarget.description,'只加厚按钮边框');assert.equal(f.envelopes.length,0);
});

test('细节面板可返回选择图层并提交修改，独立候选明确采用后仅更新指定对象',async t=>{
 const f=await fixture(t);let p=(await f.call(f.base+'/text',{content:'领取',name:'按钮文案'})).value;p=(await f.call(f.base+'/text',{content:'奖励100',name:'奖励数值'})).value;
 const target=p.pages[0].instances[0],other=p.pages[0].instances[1],{openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:p.id}),{$}=page;
 await page.click('#visual-button');assert.equal($('#visual-drafts').hidden,false);await page.click('#visual-detail-layer');assert.equal($('#workflow-panel').hidden,true);assert.match($('#notice').textContent,/选择对象/);
 await page.click(`.instance[data-id="${target.id}"]`);$('#codex-instruction').value='只将按钮文案改成立即领取';await $('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 const e=f.envelopes[0];assert.equal(e.context.detailTarget.instanceId,target.id);assert.equal(e.context.detailTarget.instanceScope,'selected-instance');
 const done=await f.call('/api/codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控文字候选',source:{host:'controlled',interface:'test queue',responseId:e.requestId},result:{projectId:p.id,pageId:p.pages[0].id,instanceId:target.id,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即领取'}}]}},{Authorization:'Bearer '+e.callback.token});assert.equal(done.status,200);
 await page.poll();const candidate=done.value.application.candidateId;await page.click('#preview-'+candidate);assert.equal((await f.call(f.base)).value.pages[0].instances[0].content,'领取');await page.click('#candidate-current');await page.click('#adopt-'+candidate);
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.pages[0].instances[0].content,'立即领取');assert.deepEqual(p.pages[0].instances[1],other);assert.match($('#codex-status').textContent,/已采用/);
});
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
 assert.equal(s.attempts[0].status,'completed');assert.equal(c.status,'pending-user-review');assert.equal(s.selection,null);assert.deepEqual(p.referencePlanning??{references:[],requests:[],versions:[],approvals:[],draft:null},{references:[],requests:[],versions:[],approvals:[],draft:null});
 assert.deepEqual(await readFile(c.rawResultPath),saved.raw);assert.deepEqual(await readFile(c.path),saved.png);assert.notEqual(c.width,512);
 const response=await fetch(f.origin+f.base+'/visual-images/'+c.id,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),saved.png);
 p=(await f.call(f.base+'/select-visual',{candidateId:c.id,review:comparisonReview(c),inputDigest:s.input.digest,actor:'user',confirmationEvidence:'受控测试的明确选择'})).value;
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
 assertVisualFinishPrompt(next.context.parameters.prompt);
 p=(await f.call(f.base+'/visual-input',{...input,visualRequirements:'冷色金属'})).value;
 const second=await returned(f,next),late=await callback(f,next,'completed',second.result);assert.equal(late.value.application.status,'conflict');
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.candidates.length,2);assert.equal(p.visualDrafts.input.visualRequirements,'冷色金属');
 assert.equal((await f.call(f.base+'/select-visual',{candidateId:c.id,review:comparisonReview(c),inputDigest:p.visualDrafts.input.digest,actor:'user',confirmationEvidence:'错误旧候选'})).status,409);
 assert.equal((await submit(f,{...context,inputDigest:p.visualDrafts.input.digest},'stale-authority')).result.status,400);
 const undoText=await f.call(f.base+'/text',{content:'独立普通文字'});assert.equal(undoText.status,200);assert.equal((await f.call(f.base+'/undo',{})).value.visualDrafts.candidates.length,2);
});
test('文字创作面板可填写、确认和明确提交，失败保留输入；查看选择候选后保持创作并返回画布',async t=>{
 const f=await fixture(t);assert.match(f.html,/id="visual-button"/);
 const {openVisualPanel}=await import('../../test-support/visual-page.js');const page=await openVisualPanel(f),n=id=>page.elements.get(id);
 await page.click('visual-save-input');assert.match(n('visual-status').textContent,/功能内容.*视觉要求/);
 n('visual-functions').value=input.functions;n('visual-requirements').value=input.visualRequirements;await page.click('visual-save-input');
 n('visual-scope').value=permission.scope;await page.click('visual-approve');
 await Promise.all([page.click('visual-submit'),page.click('visual-submit')]);assert.equal(f.envelopes.length,1);
 const e=f.envelopes[0];await claim(f,e);const saved=await returned(f,e);await callback(f,e,'completed',saved.result);await page.poll();
 const candidate=page.project.visualDrafts.candidates[0];assert.ok(n('visual-candidates').children.length);n('visual-choice').value=candidate.id;
 assert.match(n('visual-review-finish').textContent,/实际显示尺寸.*图标辨识度、光效层级和材质一致性.*具体位置和原因.*指定目标或圈选区域/);
 await fillVisualReview(page);await page.click('visual-select');assert.equal(page.project.visualDrafts.selection.candidateId,candidate.id);
 assert.equal(page.planning,null);assert.equal(page.elements.has('visual-to-plan'),false);
 n('visual-revision').value='木牌边框更厚';await page.click('visual-revise');assert.match(n('visual-status').textContent,/预算/);assert.equal(n('visual-revision').value,'木牌边框更厚');assert.equal(f.envelopes.length,1);
 await page.click('visual-back');assert.equal(page.back,true);assert.equal(page.root.hidden,true);
});
test('服务重启后保留冻结输入、已领取调用及原结果；恢复只读取，不重新派发旧或新请求',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context);await claim(f,r.envelope);
 const {server:restored,origin}=await startTestServer(()=>createEditorServer({root:f.root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){throw new Error('不得触发');}}}}));
 t.after(async()=>{restored.closeAllConnections();await new Promise(r=>restored.close(r));});
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const res=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:res.status,value:await res.json()};};
 const p=(await call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.attempts[0].status,'dispatched');assert.equal(p.visualDrafts.requests[0].requestId,r.envelope.requestId);
 const binding=(await call('/api/visual-codex/binding')).value;
 for(const requestId of ['visual-1','after-restart']){const result=await call('/api/visual-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'生成当前已确认范围的整体视觉稿',context},{'X-LayerScene-Session':binding.sessionToken});if(requestId==='visual-1'){assert.equal(result.status,200);assert.equal(result.value.context.attemptId,r.envelope.context.attemptId);}else assert.ok([400,409].includes(result.status));}
 assert.equal(f.envelopes.length,1);
});
test('两窗口同时采用同一视觉稿只建立一个视觉依据，明确分析复用同一业务身份',async t=>{
 const f=await fixture(t),context=await authorized(f),r=await submit(f,context);await claim(f,r.envelope);const saved=await returned(f,r.envelope);await callback(f,r.envelope,'completed',saved.result);
 const p=(await f.call(f.base)).value,c=p.visualDrafts.candidates[0],selection={candidateId:c.id,review:comparisonReview(c),inputDigest:p.visualDrafts.input.digest,actor:'user',confirmationEvidence:'实际查看后明确采用'};
 const [a,b]=await Promise.all([f.call(f.base+'/select-visual',selection),f.call(f.base+'/select-visual',selection)]);assert.equal(a.status,200);assert.equal(b.status,200);
 const adopted=(await f.call(f.base)).value;assert.equal(adopted.referencePlanning.references.length,1);
 const referenceId=adopted.visualDrafts.selection.referenceId,input={pageId:p.pages[0].id,referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId},instructions:'实际看图分析'};
 await Promise.all([f.call(f.base+'/continuous-analysis',input),f.call(f.base+'/continuous-analysis',input)]);assert.equal(f.envelopes.filter(e=>e.context.kind==='reference-analysis').length,1);
});

test('恢复历史视觉稿的冻结输入和修订目标后可明确采用，查看与恢复均不追加图片调用',async t=>{
 const f=await fixture(t),context=await authorized(f,{maxCalls:3}),first=await submit(f,context);
 await claim(f,first.envelope);await callback(f,first.envelope,'completed',(await returned(f,first.envelope)).result);
 let p=(await f.call(f.base)).value;const parent=p.visualDrafts.candidates[0];
 const revision=await submit(f,{...context,parentCandidateId:parent.id,revisionMessage:'木牌边框加厚',revisionScope:'within-approved-scope'},'restore-revision');
 await claim(f,revision.envelope);await callback(f,revision.envelope,'completed',(await returned(f,revision.envelope)).result);
 p=(await f.call(f.base)).value;const candidate=p.visualDrafts.candidates[1],interfaceId=p.conversationBindings.interfaces[0].id;
 await f.call(f.base+'/visual-input',{...input,functions:'新的功能内容',visualRequirements:'冷色金属'});
 const restored=await f.call(f.base+'/restore-visual-input',{candidateId:candidate.id,pageId:p.pages[0].id});
 assert.equal(restored.status,200);
 assert.deepEqual(restored.value.visualDrafts.input,revision.envelope.context.input);
 assert.deepEqual(restored.value.visualDrafts.restoredRevision,{pageId:p.pages[0].id,candidateId:candidate.id,parentCandidateId:parent.id,revisionMessage:'木牌边框加厚',revisionScope:'within-approved-scope'});
 assert.equal(restored.value.visualDrafts.selection,null);
 const adopted=await f.call(f.base+'/select-visual',{candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:context.inputDigest,actor:'user',confirmationEvidence:'比较后采用恢复的版本'});
 assert.equal(adopted.status,200);assert.equal(adopted.value.visualDrafts.selection.candidateId,candidate.id);
 await f.call(f.base+'/text',{content:'随后添加的文字'});await f.call(f.base+'/undo',{});
 const reopened=(await f.call(f.base+'/open',{})).value;
 assert.equal(reopened.conversationBindings.interfaces[0].id,interfaceId);
 assert.deepEqual(reopened.visualDrafts.input,revision.envelope.context.input);
 assert.equal(reopened.visualDrafts.candidates.length,2);assert.equal(f.envelopes.length,2);
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel({...f,project:reopened});
 await page.click('visual-restore-input');
 assert.equal(page.elements.get('visual-revision-source').value,parent.id);
 assert.equal(page.elements.get('visual-revision').value,'木牌边框加厚');
 await page.click('visual-revise');assert.equal(f.envelopes.at(-1).context.parentCandidateId,parent.id);
});

test('审阅旧候选显示其冻结保留要求，当前输入的新要求不替换该候选审核依据',async t=>{
 const f=await fixture(t),context=await authorized(f),request=await submit(f,context);await claim(f,request.envelope);await callback(f,request.envelope,'completed',(await returned(f,request.envelope)).result);
 const original=(await f.call(f.base)).value.visualDrafts.input.preservation.rules.overlay,project=(await f.call(f.base+'/visual-input',{...input,preservation:{rules:{overlay:'新的整图输入仅保留右侧蒙层'}}})).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel({...f,project}),summary=page.elements.get('visual-review-preservation-summary');assert.match(summary.textContent,new RegExp(original));assert.match(page.elements.get('visual-preservation-summary').textContent,/新的整图输入仅保留右侧蒙层/);assert.doesNotMatch(summary.textContent,/新的整图输入仅保留右侧蒙层/);assert.equal(page.elements.get('visual-preserve-overlay').value,'新的整图输入仅保留右侧蒙层');
 await fillVisualReview(page);assert.equal(page.project.visualDrafts.candidates[0].preservationReview.inputDigest,context.inputDigest);assert.equal(page.project.visualDrafts.input.preservation.rules.overlay,'新的整图输入仅保留右侧蒙层');
});

test('视觉稿面板恢复所选历史版本时同步需求表单，轮询继续保留后续未保存编辑',async t=>{
 const f=await fixture(t),context=await authorized(f),request=await submit(f,context);
 await claim(f,request.envelope);await callback(f,request.envelope,'completed',(await returned(f,request.envelope)).result);
 const project=(await f.call(f.base+'/visual-input',{...input,visualRequirements:'另一个方向'})).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel({...f,project});
 const restoring=page.click('visual-restore-input');page.elements.get('visual-functions').value='恢复等待期间的新输入';await restoring;
 assert.equal(page.elements.get('visual-requirements').value,input.visualRequirements);
 assert.equal(page.elements.get('visual-functions').value,'恢复等待期间的新输入');
 assert.equal(page.project.visualDrafts.selection,null);
 page.elements.get('visual-functions').value='恢复后的未保存修改';
 await page.poll();
 assert.equal(page.elements.get('visual-functions').value,'恢复后的未保存修改');
 assert.equal(f.envelopes.length,1);
});

test('采用新视觉稿后旧分析原回写归档到原版本，重复回写与撤销不覆盖当前清单和用户编辑',async t=>{
 const f=await fixture(t),context=await authorized(f,{maxCalls:2}),a=await submit(f,context);
 await claim(f,a.envelope);await callback(f,a.envelope,'completed',(await returned(f,a.envelope)).result);
 const b=await submit(f,context,'version-b');await claim(f,b.envelope);await callback(f,b.envelope,'completed',(await returned(f,b.envelope)).result);
 let p=(await f.call(f.base)).value;const [first,second]=p.visualDrafts.candidates;
 const select=async candidate=>f.call(f.base+'/select-visual',{candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:context.inputDigest,actor:'user',confirmationEvidence:'查看并比较后采用'});
 p=(await select(first)).value;const ref=p.visualDrafts.selection.referenceId,binding=(await f.call('/api/planning-codex/binding')).value;
 const queued=await f.call('/api/planning-codex/requests',{requestId:'version-a-analysis',targetThreadId:binding.targetThreadId,text:'分析旧视觉稿',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref],visualBasis:{mode:'uploaded',referenceId:ref}}},{'X-LayerScene-Session':binding.sessionToken});assert.equal(queued.status,202);
 await new Promise(r=>setImmediate(r));const old=f.envelopes.at(-1);
 await select(second);await f.call(f.base+'/text',{content:'等待期间的新编辑'});
 const done=()=>f.call(`/api/planning-codex/callback/${old.requestId}`,{requestId:old.requestId,targetThreadId:old.targetThreadId,status:'completed',response:'受控外部分析',source:{host:'controlled',interface:'test',responseId:old.requestId},result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:old.context.inputDigest,rows:[{id:'C01',name:'旧版本木牌',description:'完整木牌底板',outputType:'透明PNG',englishName:'old-panel'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}},{Authorization:`Bearer ${old.callback.token}`});
 assert.equal((await done()).value.application.status,'archived');await done();
 p=(await f.call(f.base)).value;
 assert.equal(p.visualDrafts.selection.candidateId,second.id);assert.equal(p.pages[0].instances[0].content,'等待期间的新编辑');
 assert.equal(p.referencePlanning.draft,null);assert.equal(p.referencePlanning.versions.length,1);
 const draft=p.referencePlanning.versions[0];assert.equal(draft.basis.interfaceVersionId,first.id);assert.equal(draft.basis.interfaceId,p.conversationBindings.interfaces[0].id);assert.equal(draft.basis.requestId,old.requestId);
 const state=(await f.call(f.base+'/continuous-state/'+p.pages[0].id)).value;assert.equal(state.draft,null);
 await f.call(f.base+'/undo',{});p=(await f.call(f.base+'/open',{})).value;assert.equal(p.referencePlanning.versions.length,1);assert.equal(p.visualDrafts.selection.candidateId,second.id);
 const again=await select(first);assert.equal(again.status,200,JSON.stringify(again.value));const restored=(await f.call(f.base+'/continuous-state/'+p.pages[0].id)).value;assert.equal(restored.draft.digest,draft.digest);
});

test('切换视觉版本后原组件交付保存为素材，原装配计划不能写入新版本画布',async t=>{
 let delivery;const f=await fixture(t,{componentOptions:{adapter:async request=>{assert.equal(request.operation,'delivery');return delivery;}}}),context=await authorized(f,{maxCalls:2});
 for(const id of ['first-visual','second-visual']){const r=await submit(f,context,id);await claim(f,r.envelope);await callback(f,r.envelope,'completed',(await returned(f,r.envelope)).result);}
 let p=(await f.call(f.base)).value;const [first,second]=p.visualDrafts.candidates;
 const select=c=>f.call(f.base+'/select-visual',{candidateId:c.id,review:comparisonReview(c),inputDigest:context.inputDigest,actor:'user',confirmationEvidence:'明确采用比较结果'});
 p=(await select(first)).value;const ref=p.referencePlanning.references[0];delivery={path:ref.path,sha256:ref.sha256,info:{controlled:true}};
 const planningBinding=(await f.call('/api/planning-codex/binding')).value;
 await f.call('/api/planning-codex/requests',{requestId:'component-list',targetThreadId:planningBinding.targetThreadId,text:'分析并保留普通文字',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'X-LayerScene-Session':planningBinding.sessionToken});await new Promise(r=>setImmediate(r));const analysis=f.envelopes.at(-1);
 await f.call(`/api/planning-codex/callback/${analysis.requestId}`,{requestId:analysis.requestId,targetThreadId:analysis.targetThreadId,status:'completed',response:'受控分析',source:{host:'controlled',interface:'test',responseId:analysis.requestId},result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:analysis.context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板，排除领取',outputType:'透明PNG',englishName:'panel'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}},{Authorization:`Bearer ${analysis.callback.token}`});
 p=(await f.call(f.base)).value;const draft=p.referencePlanning.draft;
 p=(await f.call(f.base+'/approve-plan',{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'一次合格交付即停止',actor:'user',purpose:'production'})).value;const approval=p.referencePlanning.approvals.at(-1);
 const batch=(await f.call(f.base+'/assembly-batches',{operationId:'old-batch',pageId:p.pages[0].id,listDigest:draft.digest,members:[{componentId:'C01',approvalId:approval.id,maxCalls:1}]})).value;
 const plan=(await f.call(f.base+'/assembly-plan',{batchId:batch.id,sourceReferenceId:ref.id,sourceSha256:ref.sha256,evidence:'受控旧版本观察',images:[],texts:batch.texts.map(text=>({textRef:text.textRef,placement:{x:10,y:10,width:100,height:30},style:{fontSize:24},z:0,evidence:'受控原图文字框'}))})).value;
 const binding=(await f.call('/api/component-codex/binding')).value;
 const submitted=await f.call('/api/component-codex/requests',{requestId:'old-component',targetThreadId:binding.targetThreadId,text:'制作原版本底板',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:approval.id,componentId:'C01',maxCalls:1}},{'X-LayerScene-Session':binding.sessionToken});assert.equal(submitted.status,202);await new Promise(r=>setImmediate(r));const old=f.envelopes.at(-1);
 await select(second);await f.call(f.base+'/text',{content:'当前版本用户文字'});
 const done=await f.call(`/api/component-codex/callback/${old.requestId}`,{requestId:old.requestId,targetThreadId:old.targetThreadId,status:'completed',response:'受控合格交付',source:{host:'controlled',interface:'test',responseId:old.requestId},result:{taskId:old.context.id}},{Authorization:`Bearer ${old.callback.token}`});
 assert.equal(done.status,200);assert.equal(done.value.application.status,'delivered');
 const assembled=await f.call(f.base+'/apply-assembly',{batchId:batch.id,planDigest:plan.digest,operationId:'old-apply'});assert.equal(assembled.status,409);
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.pages[0].instances.length,1);assert.equal(p.pages[0].instances[0].content,'当前版本用户文字');assert.equal(p.versions.length,1);
 assert.equal(p.versions[0].generation.interfaceVersionId,first.id);assert.equal(old.context.interfaceVersionId,first.id);assert.equal(batch.interfaceVersionId,first.id);
});

test('旧工程候选根据原冻结请求恢复输入，已有摘要、父版本和原始返回保持原记录',async t=>{
 const f=await fixture(t),context=await authorized(f),request=await submit(f,context);await claim(f,request.envelope);
 await callback(f,request.envelope,'completed',(await returned(f,request.envelope)).result);
 const p=(await f.call(f.base+'/visual-input',{...input,visualRequirements:'之后保存的其他方向'})).value,candidate=p.visualDrafts.candidates[0],original=structuredClone(p.visualDrafts.attempts[0].context);
 for(const record of [candidate,p.visualDrafts.attempts[0].context,...p.visualDrafts.requests.map(r=>r.context)])for(const key of ['interfaceId','interfaceVersionId','parentVersionId'])delete record[key];
 delete candidate.pageId;
 await writeFile(join(f.root,p.id,'project.json'),JSON.stringify(p));await f.call(f.base+'/open',{});
 const restored=await f.call(f.base+'/restore-visual-input',{candidateId:candidate.id,pageId:p.pages[0].id});assert.equal(restored.status,200);
 assert.deepEqual(restored.value.visualDrafts.input,original.input);assert.equal(restored.value.visualDrafts.attempts[0].context.requestDigest,original.requestDigest);assert.equal(restored.value.visualDrafts.candidates[0].rawResultSha256,candidate.rawResultSha256);
 assert.equal(restored.value.visualDrafts.attempts[0].context.interfaceVersionId,undefined);assert.equal(f.envelopes.length,1);
});

test('恢复截图候选同时恢复原图冻结记录与截图创作表单，沿用同一图片请求',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=(await f.call(f.base+'/references',{name:'原界面.png',role:'structure',png:png.toString('base64')})).value;const ref=p.referencePlanning.references[0];
 p=(await f.call(f.base+'/visual-input',{...input,structureReferenceId:ref.id})).value;
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const request=await submit(f,{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals[0].id});await claim(f,request.envelope);await callback(f,request.envelope,'completed',(await returned(f,request.envelope)).result);
 p=(await f.call(f.base+'/visual-input',{...input,visualRequirements:'之后的文字创作方向'})).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel({...f,project:p});assert.equal(page.elements.get('visual-source').hidden,true);
 await page.click('visual-restore-input');assert.equal(page.elements.get('visual-source').hidden,false);assert.ok(page.elements.get('visual-source-summary').textContent.includes(ref.name));assert.equal(page.project.visualDrafts.input.structureReferenceId,ref.id);
 assert.deepEqual(page.project.visualDrafts.input.structureReference,request.envelope.context.input.structureReference);assert.equal(page.elements.get('visual-requirements').value,input.visualRequirements);assert.equal(f.envelopes.length,1);
});

test('截图仅改布局时从源图保留风格，冻结独立控制并经候选采用和重开恢复',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=(await f.call(f.base+'/references',{name:'布局源图.png',role:'structure',png:png.toString('base64')})).value;const ref=p.referencePlanning.references[0];
 const creationControls={style:'preserve',layout:'change',layoutRequirements:'奖励图标位于面板左侧，领取按钮位于右下角'};
 const saved=await f.call(f.base+'/visual-input',{...input,visualRequirements:'',structureReferenceId:ref.id,creationControls});
 assert.equal(saved.status,200);p=saved.value;assert.deepEqual(p.visualDrafts.input.creationControls,creationControls);
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const request=await submit(f,{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id});assert.equal(request.result.status,202);
 const e=request.envelope,{prompt}=e.context.parameters;
 assert.deepEqual(e.context.input.creationControls,creationControls);
 assert.match(prompt,/^风格控制：保留/m);
 const layoutControl=prompt.split('\n').find(line=>line.startsWith('布局控制：'));
 assert.ok(layoutControl?.includes(creationControls.layoutRequirements));
 assert.doesNotMatch(layoutControl,/^布局控制：保留/);
 assert.doesNotMatch(prompt,/结构参考（保留实际原图的功能、内容、组织与已确认布局）/);
 assert.deepEqual(e.context.parameters.referenced_image_paths,[ref.path]);await claim(f,e);await callback(f,e,'completed',(await returned(f,e)).result);
 p=(await f.call(f.base+'/open',{})).value;const c=p.visualDrafts.candidates[0];assert.equal(c.parentVersionId,null);
 const adopted=await f.call(f.base+'/select-visual',{candidateId:c.id,review:comparisonReview(c),inputDigest:p.visualDrafts.input.digest,actor:'user',confirmationEvidence:'比较布局候选后采用'});assert.equal(adopted.status,200);
 await f.call(f.base+'/visual-input',{...input,structureReferenceId:ref.id,creationControls:{style:'change',layout:'preserve',layoutRequirements:''}});
 p=(await f.call(f.base+'/restore-visual-input',{candidateId:c.id,pageId:p.pages[0].id})).value;assert.deepEqual(p.visualDrafts.input.creationControls,creationControls);assert.equal(p.visualDrafts.input.visualRequirements,'');assert.equal(f.envelopes.length,1);
});

test('文字创作同时控制风格布局，采用后可仅改风格并冻结已采用版本的布局依据',async t=>{
 const f=await fixture(t),creationControls={style:'change',layout:'change',layoutRequirements:'顶部标题，中间奖励图标，底部领取按钮'};
 const noSource=await f.call(f.base+'/visual-input',{...input,creationControls:{style:'preserve',layout:'change',layoutRequirements:'图标移到左侧'}});assert.equal(noSource.status,400);assert.match(noSource.value.error,/依据/);
 let p=(await f.call(f.base+'/visual-input',{...input,creationControls})).value;assert.deepEqual(p.visualDrafts.input.creationControls,creationControls);
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const first=await submit(f,{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id});assert.equal(first.result.status,202);
 assert.match(first.envelope.context.parameters.prompt,/顶部标题，中间奖励图标/);assert.match(first.envelope.context.parameters.prompt,/目标画布比例/);assert.equal(first.envelope.context.parameters.referenced_image_paths,undefined);
 await claim(f,first.envelope);await callback(f,first.envelope,'completed',(await returned(f,first.envelope)).result);p=(await f.call(f.base)).value;const candidate=p.visualDrafts.candidates[0];
 await f.call(f.base+'/select-visual',{candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:p.visualDrafts.input.digest,actor:'user',confirmationEvidence:'采用文字生成结果'});
 const saved=await f.call(f.base+'/visual-input',{...input,visualRequirements:'冷色金属',creationControls:{style:'change',layout:'preserve',layoutRequirements:''}});assert.equal(saved.status,200);p=saved.value;assert.equal(p.visualDrafts.input.sourceCandidateId,candidate.id);
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const next=await submit(f,{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id},'style-only');assert.equal(next.result.status,202);
 assert.equal(next.envelope.context.parentVersionId,candidate.id);assert.match(next.envelope.context.parameters.prompt,/布局控制：保留/);assert.match(next.envelope.context.parameters.prompt,/冷色金属/);assert.deepEqual(next.envelope.context.parameters.referenced_image_paths,[candidate.path]);
 assert.equal((await f.call(f.base+'/visual-input',{...input,creationControls:{style:'preserve',layout:'preserve'}})).status,400);
});

test('创作面板分别选择风格与布局，保存后提交相同控制并保留失败输入',async t=>{
 const f=await fixture(t),{openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel(f),n=id=>page.elements.get(id);
 assert.ok(n('visual-style-control'));assert.ok(n('visual-layout-control'));
 n('visual-functions').value=input.functions;n('visual-requirements').value=input.visualRequirements;n('visual-layout-requirements').value='标题在上，图标居中，按钮在下';
 await page.click('visual-save-input');assert.deepEqual(page.project.visualDrafts.input.creationControls,{style:'change',layout:'change',layoutRequirements:'标题在上，图标居中，按钮在下'});
 await page.click('visual-approve');await page.click('visual-submit');assert.equal(f.envelopes.length,1);assert.match(f.envelopes[0].context.parameters.prompt,/标题在上，图标居中，按钮在下/);
 n('visual-layout-control').value='preserve';await page.click('visual-save-input');assert.match(n('visual-status').textContent,/依据/);assert.equal(n('visual-layout-control').value,'preserve');assert.equal(f.envelopes.length,1);
 await page.click('visual-back');assert.equal(page.back,true);
});

test('风格布局控制变化使原批准失效，缺少依据或无修改目标时明确反馈且不派发',async t=>{
 const f=await fixture(t),context=await authorized(f);
 const changed=await f.call(f.base+'/visual-input',{...input,creationControls:{style:'change',layout:'change',layoutRequirements:'左侧图标，右侧按钮'}});assert.equal(changed.status,200);assert.notEqual(changed.value.visualDrafts.input.digest,context.inputDigest);
 const old=await submit(f,{...context,inputDigest:changed.value.visualDrafts.input.digest},'stale-controls');assert.equal(old.result.status,400);assert.match(old.result.value.error,/确认/);assert.equal(f.envelopes.length,0);
 const noChange=await f.call(f.base+'/visual-input',{...input,creationControls:{style:'preserve',layout:'preserve'}});assert.equal(noChange.status,400);assert.match(noChange.value.error,/细节修改/);
 const invalid=await f.call(f.base+'/visual-input',{...input,creationControls:{style:'auto',layout:'change'}});assert.equal(invalid.status,400);assert.match(invalid.value.error,/选择/);
 const missingSource=await f.call(f.base+'/visual-input',{...input,visualRequirements:undefined,creationControls:{style:'preserve',layout:'change'}});assert.equal(missingSource.status,400);assert.match(missingSource.value.error,/依据/);
 assert.equal(f.envelopes.length,0);
});

test('实际视觉消息说明可审批的回写连接检查，连接受限保留未知请求和零调用且不重派',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'layerscene-visual-callback-')),peer=join(directory,'queue-peer.mjs'),log=join(directory,'queue-log.json');
 t.after(()=>rm(directory,{recursive:true,force:true}));
 await writeFile(peer,String.raw`
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const args=process.argv.slice(2);let message=args[args.indexOf('--message')+1];
const pointer=message.split('\nLAYERSCENE_REQUEST_FILE_JSON\n')[1];
const fixedCode=message.split('\nLAYERSCENE_VISUAL_CAPTURE_CODE\n')[1]?.split('\nLAYERSCENE_REQUEST_FILE_JSON\n')[0];
if(pointer){
 const {path,sha256}=JSON.parse(pointer),bytes=await readFile(path);
 if(createHash('sha256').update(bytes).digest('hex')!==sha256)throw new Error('交接摘要不符');
 message=bytes.toString('utf8');
}
const [instructions,json]=message.split('\nLAYERSCENE_REQUEST_JSON\n'),e=JSON.parse(json);
const probe=await fetch(new URL('/',e.callback.url),{method:'GET'});
const response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'本地回写连接受限，原请求保留；尚未领取调用，请核对连接后继续原请求'})});
await writeFile(args[0],JSON.stringify({instructions,fixedCode,probeStatus:probe.status,callbackStatus:response.status}));
process.stdout.write('controlled-local-callback');
`);
 let original;const queue=createQueueTransport({executable:process.execPath,prefixArgs:[peer,log],messageDirectory:join(directory,'messages')});
 const f=await fixture(t,{transport:{name:queue.name,async submit(e){original=e;return queue.submit(e);}}}),context=await authorized(f),request=await submit(f,context,'local-connection');assert.equal(request.result.status,202);
 let p;for(let i=0;i<200;i++){p=(await f.call(f.base)).value;if(p.visualDrafts.requests[0]?.status==='unknown')break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(p.visualDrafts.requests[0].status,'unknown');assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.attempts[0].dispatchedAt,undefined);
 let delivered;for(let i=0;i<200;i++){try{delivered=JSON.parse(await readFile(log,'utf8'));break;}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;await new Promise(resolve=>setTimeout(resolve,10));}}assert.ok(delivered);assert.equal(delivered.probeStatus,200);assert.equal(delivered.callbackStatus,200);
 assert.match(delivered.instructions,/普通 Node 脚本.*exec_command.*require_escalated/);assert.match(delivered.instructions,/领取前.*GET.*连接检查/);assert.match(delivered.instructions,/一次.*POST/);assert.match(delivered.instructions,/回执未知.*只核对原请求，不重领/);assert.match(delivered.instructions,/不初始化.*Codex.*不修改.*安全/);
 assert.match(delivered.fixedCode,/visual-authorization-runner.mjs/);assert.match(delivered.fixedCode,/generatedReturn/);assert.ok(!delivered.fixedCode.includes(original.callback.token));assert.doesNotMatch(delivered.instructions,/apply_patch/);
 const retry=await submit(f,context,'blocked-new-connection');assert.equal(retry.result.status,400);assert.match(retry.result.value.error,/待核实/);assert.equal((await f.call(f.base)).value.visualDrafts.attempts.length,1);
 // 外部受控执行者未发领取、未调用图片；明确恢复时只向原callback领取同一attempt。
 const continued=await claim(f,original);assert.equal(continued.value.application.dispatchGranted,true);p=(await f.call(f.base)).value;assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.attempts[0].id,original.context.attemptId);assert.ok(p.visualDrafts.attempts[0].dispatchedAt);
});

test('设计与制作共享两个实际宿主位置，创建排队不计并发且原返回后才释放',async t=>{
 const f=await fixture(t),items=[];
 for(let i=0;i<3;i++){
  const p=(await f.call('/api/projects',{name:'共享容量'+i,width:512,height:512})).value,g={...f,project:p,base:`/api/projects/${p.id}`},context=await authorized(g),sent=await submit(g,context,'shared-capacity-'+i);items.push({g,e:sent.envelope});
 }
 assert.equal((await claim(items[0].g,items[0].e)).value.application.dispatchGranted,true);assert.equal((await claim(items[1].g,items[1].e)).value.application.dispatchGranted,true);
 const blocked=await claim(items[2].g,items[2].e);assert.equal(blocked.status,409);assert.match(blocked.value.error,/容量|执行位置/);
 const started=await callback(items[0].g,items[0].e,'running',{operation:'image-started',attemptId:items[0].e.context.attemptId,evidence:'受控工具实际开始事件'});assert.equal(started.status,200);
 const saved=await returned(items[0].g,items[0].e);assert.equal((await callback(items[0].g,items[0].e,'completed',saved.result)).status,200);
 assert.equal((await claim(items[2].g,items[2].e)).value.application.dispatchGranted,true);
});
