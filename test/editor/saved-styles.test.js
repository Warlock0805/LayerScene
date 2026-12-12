import { comparisonReview } from '../../test-support/visual-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../../test-support/test-server.js';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { defaultVisualStyleName } from '../../src/editor/page-state.js';
import { openEditorPage as openEditorPageWithGuide, openImageImportBatch } from '../../test-support/editor-page.js';
import { labeledPng } from '../../test-support/labeled-png.js';
import { solidPng } from '../../test-support/alpha-continuation-fixture.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const input={width:512,height:512,functions:'奖励与领取',visualRequirements:'暖色木质'};
const permission={scope:'当前界面一次视觉稿',maxCalls:1,stopCondition:'返回即停止',actor:'user',purpose:'validation',authorizationEvidence:'受控测试边界'};
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'layerscene-saved-style-')),envelopes=[];
 const service=new ProjectService(root);
 const {server}=await startTestServer(()=>createEditorServer({service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const project=(await call('/api/projects',{name:'风格复用',width:512,height:512})).value,base=`/api/projects/${project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 return {root,service,origin,token,call,project,base,png,envelopes};
}
async function submit(f,pageId,requirements=input){
 let p=(await f.call(f.base+'/visual-input',{...requirements,pageId})).value;
 assert.ok(p.visualDrafts,JSON.stringify(p));
 p=(await f.call(f.base+'/approve-visual',{...permission,pageId,inputDigest:p.visualDrafts.input.digest})).value;
 const binding=(await f.call('/api/visual-codex/binding')).value;
 const response=await f.call('/api/visual-codex/requests',{requestId:'request-'+f.envelopes.length,targetThreadId:binding.targetThreadId,text:'生成',context:{projectId:p.id,pageId,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id}},{'X-LayerScene-Session':binding.sessionToken});
 await new Promise(r=>setImmediate(r));assert.equal(response.status,202,JSON.stringify(response.value));await f.call('/api/visual-codex/requests/'+response.value.requestId,undefined,{'X-LayerScene-Session':binding.sessionToken});return f.envelopes.at(-1);
}
async function callback(f,e,status,result){return f.call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控返回',source:{host:'controlled',interface:'image boundary',responseId:e.requestId}}:{})},{Authorization:'Bearer '+e.callback.token});}
async function selected(f){
 const e=await submit(f,f.project.pages[0].id);await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const raw=Buffer.from(JSON.stringify({png:f.png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw);
 const c=e.context;await callback(f,e,'completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(f.png)}});
 const p=(await f.call(f.base)).value,candidate=p.visualDrafts.candidates[0];
 return (await f.call(f.base+'/select-visual',{pageId:c.pageId,candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'受控用户明确选择'})).value;
}
const rules={palette:'暖金与木棕',shape:'圆角厚边框',material:'木材磨砂'};

test('节点保存风格绑定已采用和未采用整图各自的版次、草稿和实图',async t=>{
 const f=await fixture(t),pageId=f.project.pages[0].id,path=f.base+'/pages/'+pageId;
 const graph=path+'/image-version-canvas',edit=path+'/image-edits';
 const call=async(route,body,status=200)=>{
  const result=await f.call(route,body);
  assert.equal(result.status,status,JSON.stringify(result.value));
  return result.value;
 };
 await call(f.base+'/references',{pageId,name:'底图.png',role:'structure',canvasAction:'append',png:solidPng(80,60).toString('base64')});
 const {currentOriginalId:originalId}=await call(graph);
 const target={nodeId:originalId,versionId:originalId};
 const {sha256}=await call(edit+'/preview?'+new URLSearchParams(target));
 const makeCandidate=async(name,palette,color)=>{
  const requestId=randomUUID(),attemptId=randomUUID(),resultPath=join(f.root,name+'.png'),bytes=solidPng(80,60,color);
  await call(edit,{...target,requestId,sha256,instructions:`风格名称：${name}\n配色：${palette}\n造型：细边框`,callLimit:1});
  await writeFile(resultPath,bytes);
  await call(edit+'/'+requestId+'/begin',{attemptId});
  const {attempts}=await call(edit+'/'+requestId+'/sync',{attemptId,status:'completed',resultPath});
  return {id:attempts[0].result.nodeId,bytes,name,palette};
 };
 const a=await makeCandidate('秋木','暖棕',36),b=await makeCandidate('冬霜','冷蓝',107);
 await call(graph+'/nodes/'+a.id+'/versions/'+a.id+'/adopt',{});
 const ui=await openEditorPage({origin:f.origin+'/?'+new URLSearchParams({projectId:f.project.id,pageId,view:'versions'})});
 t.after(()=>ui.dispose());
 const image=async url=>{
  const response=await fetch(new URL(url,f.origin),{headers:{'X-LayerScene-Token':f.token}});
  assert.equal(response.status,200);
  return Buffer.from(await response.arrayBuffer());
 };
 const openNode=async candidate=>{
  await ui.click('#image-version-node-'+candidate.id);
  await ui.waitFor(()=>ui.$('#image-version-save-style'),'节点详情保存风格入口');
  await ui.click('#image-version-save-style');
  assert.equal(ui.$('#style-management').open,true);
  assert.equal(ui.$('#style-tab-save').getAttribute('aria-selected'),'true');
  assert.deepEqual(await image(ui.$('#saved-style-source-preview').querySelector('img').src),candidate.bytes);
 };
 for(const candidate of [a,b]){
  await openNode(candidate);
  assert.equal(ui.$('#saved-style-name').value,candidate.name);
  assert.equal(ui.$('#saved-style-palette').value,candidate.palette);
  assert.equal(ui.$('#saved-style-shape').value,'细边框');
  assert.match(ui.$('#saved-style-material').value,/表面纹理/);
  assert.match(ui.$('#saved-style-effects').value,/光照、投影/);
  const previous=(await call('/api/global-styles')).styles;
  assert.ok(!previous.some(style=>style.source.nodeId===candidate.id));
  const name=ui.$('#saved-style-name');
  name.value=candidate.name+' · 已编辑';name.oninput();
  await ui.click('#saved-style-save');
  const style=(await call('/api/global-styles')).styles.find(style=>style.source.nodeId===candidate.id);
  assert.equal(style.name,name.value);
  assert.equal(style.source.pageId,pageId);
  assert.equal(style.source.versionId,candidate.id);
  assert.equal(style.source.sourceSha256,hash(candidate.bytes));
  assert.deepEqual(await image('/api/global-styles/'+style.id+'/image?referenceId='+style.previewReferenceId),candidate.bytes);
  assert.equal((await call(graph)).adoptedNodeId,a.id);
  await ui.click('#style-back');
  assert.equal(ui.$('#style-management').open,false);
  assert.equal(ui.$('#image-version-node-'+candidate.id).getAttribute('aria-pressed'),'true');
  assert.equal(ui.document.activeElement.id,'image-version-save-style');
 }
 await openNode(a);
 assert.equal(ui.$('#saved-style-name').value,'秋木 · 已编辑');
 await ui.click('#style-back');
 await openNode(b);
 assert.equal(ui.$('#saved-style-name').value,'冬霜 · 已编辑');
 const preview=ui.$('#saved-style-source-preview').querySelector('img').src;
 const pinned=Object.fromEntries(new URL(preview,f.origin).searchParams);
 for(const node of [{...pinned,versionId:a.id},{...pinned,sha256:hash(a.bytes)},{...pinned,previewSha256:hash(a.bytes)}]){
  const mismatch=await call(f.base+'/save-style',{pageId,node,operationId:randomUUID(),name:'版次错配',rules},409);
  assert.match(mismatch.error,/重新打开.*节点/);
  assert.equal(mismatch.errorCode,'IMAGE_VERSION_STYLE_SOURCE_CHANGED');
 }
 assert.match((await call(f.base+'/save-style',{pageId:randomUUID(),node:pinned,operationId:randomUUID(),name:'界面错配',rules},409)).error,/重新打开.*节点/);
 const current=await call(f.base),file=current.visualDrafts.candidates.find(candidate=>candidate.id===b.id).file;
 await writeFile(join(f.root,f.project.id,file),a.bytes);
 assert.equal((await fetch(new URL(preview,f.origin),{headers:{'X-LayerScene-Token':f.token}})).status,409);
 const name=ui.$('#saved-style-name');name.value='图版变化的保存';name.oninput();
 await ui.click('#saved-style-save');
 assert.match(ui.$('#saved-style-notice').textContent,/重新打开.*节点/);
 assert.equal(ui.$('#saved-style-save').disabled,true);
 assert.equal((await call('/api/global-styles')).styles.length,2);
 assert.equal((await call(graph)).adoptedNodeId,a.id);
 await writeFile(join(f.root,f.project.id,file),b.bytes);
 const body={pageId,node:pinned,operationId:randomUUID(),name:'切换后的原保存请求',rules};
 const {style:original}=await call(f.base+'/save-style',body);
 const deletion=graph+'/delete-node',targetToRemove={nodeId:b.id,versionId:b.id};
 const {revision}=await call(deletion+'?'+new URLSearchParams(targetToRemove));
 await call(deletion,{...targetToRemove,revision});
 const {style:replay}=await call(f.base+'/save-style',body);
 assert.equal(replay.id,original.id);
 assert.deepEqual(await image('/api/global-styles/'+replay.id+'/image?referenceId='+replay.previewReferenceId),b.bytes);
 assert.equal((await call('/api/global-styles')).styles.length,3);
 assert.equal((await call(f.base+'/save-style',{...body,operationId:randomUUID()},409)).errorCode,'IMAGE_VERSION_STYLE_SOURCE_CHANGED');
});

test('换风格入口用已保存风格核对所选文件夹，生成总览前后都不自动派发',async t=>{
 const f=await fixture(t),source=await selected(f),candidate=source.visualDrafts.candidates[0];
 const {value:{style}}=await f.call(f.base+'/save-style',{operationId:'folder-style',pageId:source.pages[0].id,candidateId:candidate.id,name:'已保存的木质风格',rules});
 const target=(await f.call('/api/projects',{name:'待换风格的工程',width:512,height:512})).value,base='/api/projects/'+target.id;
 const page=await openEditorPage({origin:f.origin,projectId:target.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#project-restyle-button');
 $('#batch-import-folder').files=[['首页.png',f.png],['设置.png',labeledPng(f.png,'settings')]].map(([name,png])=>({name,size:png.length,png:png.toString('base64'),webkitRelativePath:'界面/'+name}));
 await $('#batch-import-folder').onchange();await page.click('#batch-import-submit');
 assert.equal($('#batch-visual-review').disabled,true);
 await page.click('#batch-visual-restyle-saved-option');
 const dialog=$('#batch-visual-restyle-source-dialog');
 assert.equal(dialog.open,true,'点击用已保存风格后，选择界面仍在弹窗内');
 assert.equal(dialog.getAttribute('aria-labelledby'),'batch-visual-restyle-saved-title');
 const picker=$('#batch-visual-restyle-saved-style'),apply=$('#batch-visual-restyle-saved-apply');
 assert.equal(page.document.activeElement,picker);
 const available=picker.children.find(option=>option.value===style.id);
 assert.match(available.textContent,/第 1 版 · 可用/);
 assert.equal(apply.disabled,true);
 picker.value=style.id;await picker.onchange();
 assert.equal(apply.disabled,false);
 assert.equal($('#batch-visual-review').disabled,true);
 assert.ok($('#batch-visual-restyle-saved-preview').querySelector('img'));
 await page.click('#batch-visual-restyle-saved-back');
 assert.equal(dialog.getAttribute('aria-labelledby'),'batch-visual-restyle-source-title');
 await page.click('#batch-visual-restyle-saved-option');
 assert.equal(picker.value,'');
 picker.value=style.id;await picker.onchange();
 await page.click('#batch-visual-restyle-saved-apply');
 assert.equal(dialog.open,false);
 assert.equal($('#batch-visual-saved-style').value,style.id);
 assert.equal($('#batch-visual-review').disabled,false);
 await page.click('#batch-visual-review');
 const {batchVisualCreation:{batches:[batch]}}=(await f.call(base)).value;
 const [review]=batch.reviews;
 assert.equal(review.phase,'saved-style');assert.equal(review.members.length,2);
 assert.ok(review.members.every(item=>item.input.savedStyleId===style.id&&item.input.savedStyle.number===1));
 assert.equal(review.confirmedAt,undefined);assert.equal(f.envelopes.length,1);
});

test('文字试样使用独立页面，保存的风格可返回原文件夹批次',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#project-restyle-button');
 $('#batch-import-folder').files=[['首页.png',f.png],['设置.png',labeledPng(f.png,'settings')]].map(([name,png])=>({name,size:png.length,png:png.toString('base64'),webkitRelativePath:'界面/'+name}));
 await $('#batch-import-folder').onchange();await page.click('#batch-import-submit');
 await page.click('#batch-visual-restyle-saved-option');
 assert.equal($('#batch-visual-restyle-saved-apply').disabled,true);
 assert.match($('#batch-visual-restyle-saved-empty').textContent,/暂无可用/);
 await page.click('#batch-visual-restyle-saved-back');
 await page.click('#batch-visual-restyle-text-option');
 assert.equal($('#batch-visual-restyle-source-dialog').open,false);
 assert.equal($('#visual-drafts').hidden,false);
 assert.equal($('#visual-source-mode').value,'text');
 assert.equal($('#visual-back').textContent,'返回换风格批次');
 assert.match($('#visual-functions').value,/主次按钮/);
 const project=(await f.call(f.base)).value,batch=project.imageImport.batches[0],sample=project.pages.find(page=>page.name==='风格试样');
 assert.ok(sample);assert.ok(!batch.items.some(item=>item.pageId===sample.id));
 assert.equal(f.envelopes.length,0);
 await page.click('#visual-back');
 assert.equal($('#batch-visual-creation').hidden,false);
 await page.click('#batch-visual-restyle-source');await page.click('#batch-visual-restyle-text-option');
 assert.deepEqual((await f.call(f.base)).value.pages.filter(page=>page.name==='风格试样').map(page=>page.id),[sample.id]);
 assert.equal(f.envelopes.length,0);

 const e=await submit(f,sample.id,{width:sample.width,height:sample.height,functions:'标题、面板与按钮',visualRequirements:'暖色木质风格'});
 await claim(f,e);
 const raw=Buffer.from(JSON.stringify({png:f.png.toString('base64')})),c=e.context;
 await writeFile(c.storage.rawResultPath,raw);
 assert.equal((await callback(f,e,'completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(f.png)}})).status,200);
 const {visualDrafts}= (await f.call(f.base)).value;
 const candidate=visualDrafts.candidates.find(candidate=>candidate.requestId===e.requestId);
 assert.ok(candidate);
 assert.equal((await f.call(f.base+'/select-visual',{pageId:sample.id,candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'受控用户明确选择'})).status,200);
 await page.poll();await page.click('#visual-step-execution');
 assert.equal($('#visual-save-as-style').hidden,false);
 await page.click('#visual-save-as-style');
 $('#saved-style-name').value='暖色木质试样';
 for(const [key,value] of Object.entries(rules))$('#saved-style-'+key).value=value;
 await page.click('#saved-style-save');
 const {styles:[style]}=(await f.call('/api/global-styles')).value;
 assert.equal(style.source.pageId,sample.id);
 assert.equal($('#saved-style-use').textContent,'将所选风格用于这批界面');
 await page.click('#saved-style-use');
 assert.equal($('#batch-visual-creation').hidden,false);
 assert.equal($('#batch-visual-saved-style').value,style.id);
 await page.click('#batch-visual-review');
 const [review]=(await f.call(f.base)).value.batchVisualCreation.batches.find(b=>b.batchId===batch.id).reviews;
 assert.deepEqual(review.plannedItemIds,batch.items.map(item=>item.id));
 assert.ok(review.members.every(member=>member.input.savedStyleId===style.id));
 assert.equal(review.confirmedAt,undefined);assert.equal(f.envelopes.length,1);
});

test('风格名称沿用修订链中的风格依据，优先采用更明确的当前风格',()=>{
 const initial={id:'initial',attemptId:'initial',requestId:'first-request'},next={id:'next',attemptId:'next',requestId:'second-request'};
 const current={id:'current',attemptId:'current'},styleRef=name=>({purpose:'style',reference:{name}});
 const initialContext={referenceBindings:[{purpose:'layout',reference:{name:'结构参考-城堡.png'}},styleRef('风格参考-传奇.png')]};
 const nextContext={input:{revisionOf:initial.id,visualRequirements:'收窄描边'}};
 const currentContext={autoRepairOf:next.requestId,input:{visualRequirements:'调整提示位置'}};
 const state={candidates:[initial,next,current],attempts:[{id:'initial',context:initialContext},{id:'next',context:nextContext},{id:'current',context:currentContext}]};
 assert.equal(defaultVisualStyleName(state,current),'传奇风格');
 currentContext.input.visualRequirements='按「水墨」题材绘制';
 assert.equal(defaultVisualStyleName(state,current),'水墨风格');
 currentContext.input.visualRequirements='风格名称：浅色木刻';
 assert.equal(defaultVisualStyleName(state,current),'浅色木刻');
 currentContext.input.visualRequirements='';
 currentContext.savedStyle={name:'深色像素'};
 assert.equal(defaultVisualStyleName(state,current),'深色像素');
 delete currentContext.savedStyle;
 currentContext.referenceBindings=[styleRef('风格参考-剪纸.png'),styleRef('水墨风格参考.png')];
 assert.equal(defaultVisualStyleName(state,current),'自定义风格');
 assert.equal(defaultVisualStyleName({candidates:[current],attempts:[]},current),'自定义风格');
});

test('提前保存视觉方向在统一创作中用于其他独立页面和绑定原图，均不要求正式组件定稿',async t=>{
 const f=await fixture(t),source=await selected(f),candidate=source.visualDrafts.candidates[0],saved=(await f.call(f.base+'/save-style',{operationId:'early-direction',pageId:source.pages[0].id,candidateId:candidate.id,name:'早期木质方向',rules})).value.style;
 const page=await openEditorPage({origin:f.origin,projectId:source.id}),{$}=page;t.after(()=>page.dispose());
 for(const [name,screenshot]of [['独立商店',false],['原图换外观',true]]){
  await page.click('#new-page-button');const form=$('#page-create-form');form.elements.name.value=name;await form.onsubmit({preventDefault(){},target:form});await page.idle();
  if(screenshot){$('#page-source-file').files=[{name:'原图.png',size:f.png.length,png:f.png.toString('base64')}];await $('#page-source-file').onchange();await page.idle();}
  await page.click('#visual-button');$('#visual-saved-style').value=saved.id;$('#visual-saved-style').onchange();$('#visual-functions').value='商店、购买与价格100';$('#visual-requirements').value='';
  if(screenshot){$('#visual-source-mode').value='screenshot';await $('#visual-source-mode').onchange();$('#visual-layout-control').value='preserve';$('#visual-layout-control').onchange();}
  await page.click('#visual-save-input');await page.click('#visual-approve');await page.click('#visual-submit');
  const envelope=f.envelopes.at(-1);assert.equal(envelope.context.input.savedStyleId,saved.id);assert.equal(!!envelope.context.structureReference,screenshot);assert.equal(envelope.context.styleVersionId,undefined);assert.equal($('#visual-creation-mode').value,'visual-draft');
 }
 const p=(await f.call(f.base)).value;assert.equal(p.pages.length,3);assert.equal(p.styleLibrary,undefined);assert.equal(p.stylePages,undefined);assert.equal(f.envelopes.length,3);assert.equal(p.pages[0].id,source.pages[0].id);
});
test('空工程的风格管理说明保存前置条件并可打开全局空列表，可返回画布且不创建任务',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#style-button');assert.equal(page.$('#saved-style-save').disabled,true);assert.match(page.$('#saved-style-source').textContent,/保存为风格/);
 await page.click('#global-style-button');assert.equal(page.$('#global-style-library').hidden,false);
 assert.equal(page.$('#global-style-select').children[0].textContent,'暂无已保存风格');assert.equal(page.$('#global-style-delete').hidden,true);
 await page.click('#global-style-close');assert.equal(page.$('#global-style-library').hidden,true);
 await page.click('#style-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(f.envelopes.length,0);assert.equal((await f.call(f.base)).value.savedStyles,undefined);
});
test('风格管理提前保存当前选定视觉方向，保留参考和规则，正式定稿门槛独立且重开可查看',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id,selection=structuredClone(p.visualDrafts.selection);
 const uploaded=(await f.call(f.base+'/references',{name:'木纹参考.png',role:'style',png:f.png.toString('base64')})).value;
 const ref=uploaded.referencePlanning.references.at(-1),storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:p.id,storage});t.after(()=>page.dispose());
 await page.click('#style-button');
 assert.match(page.$('#saved-style-source').textContent,/当前已选.*版本 1/);
 page.$('#saved-style-name').value='木质奖励';page.$('#saved-style-palette').value=rules.palette;page.$('#saved-style-shape').value=rules.shape;
 await page.click('#saved-style-save');assert.match(page.$('#saved-style-notice').textContent,/材质/);assert.equal(page.$('#saved-style-name').value,'木质奖励');
 page.$('#saved-style-material').value=rules.material;page.$('#saved-style-ref-'+ref.id).checked=true;
 await page.click('#saved-style-save');assert.match(page.$('#saved-style-notice').textContent,/风格已保存/);
 const saved=(await f.call(f.base)).value,style=(await f.call('/api/global-styles')).value.styles[0];
 assert.deepEqual(style.rules,rules);assert.equal(style.references.length,2);assert.deepEqual(saved.visualDrafts.selection,selection);assert.equal(saved.styleLibrary,undefined);
 assert.equal(page.$('#style-finalize').disabled,true);assert.match(page.$('#saved-style-summary').textContent,/木质奖励.*暖金与木棕.*圆角厚边框.*木材磨砂/);assert.equal(page.$('#saved-style-preview').children.length,2);
 await page.click('#style-back');const reopened=await openEditorPage({origin:f.origin,projectId:p.id,storage});t.after(()=>reopened.dispose());
 await reopened.click('#style-button');assert.equal(reopened.$('#saved-style-select').value,style.id);assert.match(reopened.$('#saved-style-summary').textContent,/木质奖励/);
 assert.equal((await f.call(f.base+'/style-versions?pageId='+pageId)).value.versions.length,0);assert.equal(f.envelopes.length,1);
 assert.equal((await fetch(f.origin+'/saved-style-management.js')).status,200);
});
test('风格管理保存受阻时保留草稿与原工程，恢复后同一操作只保存一个风格',async t=>{
 const f=await fixture(t),p=await selected(f),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());
 await page.click('#style-button');page.$('#saved-style-name').value='可恢复木质';for(const [key,value] of Object.entries(rules))page.$('#saved-style-'+key).value=value;
 const path=join(f.root,'.global-styles','library.json');await mkdir(path,{recursive:true});
 await page.click('#saved-style-save');assert.match(page.$('#saved-style-notice').textContent,/失败.*保留/);assert.equal(page.$('#saved-style-name').value,'可恢复木质');
 assert.equal((await f.call(f.base)).value.savedStyles,undefined);
 await rmdir(path);await page.click('#saved-style-save');
 assert.match(page.$('#saved-style-notice').textContent,/风格已保存/);assert.equal((await f.call('/api/global-styles')).value.styles.length,1);
 await page.click('#saved-style-save');assert.equal((await f.call('/api/global-styles')).value.styles.length,1);assert.equal(f.envelopes.length,1);
});
test('查看另一视觉候选后保存风格仍使用明确选定的视觉稿，切换页面保留各自风格草稿',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id,original=p.visualDrafts.selection.candidateId;
 const e=await submit(f,pageId,{...input,functions:'商店与价格'});await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const raw=Buffer.from(JSON.stringify({png:f.png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw);const c=e.context;
 await callback(f,e,'completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(f.png)}});
 const next=(await f.call(f.base)).value.visualDrafts.candidates.at(-1),storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:p.id,storage});t.after(()=>page.dispose());
 await page.click('#visual-button');page.$('#visual-choice').value=next.id;await page.$('#visual-choice').onchange();await page.click('#style-button');
 assert.match(page.$('#saved-style-source').textContent,/当前已选.*版本 1/);assert.ok(page.$('#saved-style-source-preview').querySelector('img').src.endsWith('/visual-images/'+original));
 page.$('#saved-style-name').value='第一版风格';for(const [key,value] of Object.entries(rules))page.$('#saved-style-'+key).value=value;
 await page.click('#saved-style-save');const saved=(await f.call(f.base)).value;assert.equal((await f.call('/api/global-styles')).value.styles[0].source.candidateId,original);assert.equal(saved.visualDrafts.selection.candidateId,original);
 page.$('#saved-style-name').value='当前页面未保存规则';page.$('#saved-style-name').oninput();await page.click('#new-page-button');const form=page.$('#page-create-form');form.elements.name.value='独立商店';await form.onsubmit({preventDefault(){},target:form});await page.idle();
 await page.click('#style-button');assert.equal(page.$('#saved-style-name').value,'');assert.equal(page.$('#saved-style-save').disabled,true);assert.match(page.$('#saved-style-source').textContent,/保存为风格/);
 await page.click('#style-back');const first=Array.from(page.$('#page-list').children).find(n=>n.textContent.startsWith(p.pages[0].name+' · '));assert.ok(first);await first.onclick();await page.idle();
 await page.click('#style-button');assert.equal(page.$('#saved-style-name').value,'当前页面未保存规则');assert.equal(f.envelopes.length,2);
 await page.click('#style-back');
 const changed=await f.call(f.base+'/select-visual',{pageId,candidateId:next.id,review:comparisonReview(next),inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'受控选择新视觉稿'});
 assert.equal(changed.status,200,JSON.stringify(changed.value));
 const reopened=await openEditorPage({origin:f.origin,projectId:p.id,storage});t.after(()=>reopened.dispose());
 await reopened.click('#style-button');
 assert.match(reopened.$('#saved-style-source').textContent,/当前已选.*版本 2/);
 assert.equal(reopened.$('#saved-style-name').value,'');
 assert.equal(reopened.$('#saved-style-material').value,'');
 assert.equal((await f.call('/api/global-styles')).value.styles.length,1);
});
async function purge(f,base){
 const {value:project}=await f.call(base);
 const deleted=await f.call(base+'/delete-project',{revision:project.revision,operationId:'archive-style-source'});
 assert.equal(deleted.status,200,JSON.stringify(deleted.value));
 const purged=await f.call(base+'/purge-project',{revision:project.revision,operationId:'purge-style-source',confirmed:true});
 assert.equal(purged.status,200,JSON.stringify(purged.value));
 await assert.rejects(readFile(join(f.root,project.id,'project.json')),error=>error.code==='ENOENT');
}
async function globalPreview(f,style,ref=style.previewReferenceId){
 const response=await fetch(f.origin+'/api/global-styles/'+style.id+'/image?referenceId='+ref,{headers:{Cookie:'layerscene_editor='+f.token}});
 assert.equal(response.status,200);
 return Buffer.from(await response.arrayBuffer());
}
const claim=(f,e)=>callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,
 inputDigest:e.context.inputDigest,parameters:e.context.parameters});

async function styleWithTwoImages(f){
 const p=await selected(f),pageId=p.pages[0].id,other=labeledPng(f.png,'other-style-reference');
 const {value:withReference}=await f.call(f.base+'/references',{name:'另一张风格图.png',role:'style',png:other.toString('base64')});
 const {status,value}=await f.call(f.base+'/save-style',{operationId:'many-style-images',pageId,candidateId:p.visualDrafts.selection.candidateId,
  name:'带两张参考图的风格',rules,referenceIds:[withReference.referencePlanning.references.at(-1).id]});
 assert.equal(status,200);assert.equal(value.style.references.length,2);
 return {style:value.style,other};
}

test('单页预览并放入选定的风格参考图，原 PNG 与保存重开及幂等放置均保留',async t=>{
 const f=await fixture(t),{style,other}=await styleWithTwoImages(f),ref=style.references[1];
 const target=(await f.call('/api/projects',{name:'直接放图',width:320,height:200})).value,base='/api/projects/'+target.id;
 const page=await openEditorPage({origin:f.origin,projectId:target.id});t.after(()=>page.dispose());
 await page.click('#visual-button');
 page.$('#visual-saved-style').value=style.id;await page.$('#visual-saved-style').onchange();
 await page.click('#visual-style-image');
 const choice=page.$('#visual-style-image-option-'+ref.id);
 choice.parentElement.onpointerenter();
 assert.ok(page.$('#visual-style-image-preview').querySelector('img').src.includes(ref.id));
 await page.click('#'+choice.id);
 assert.equal(page.$('#visual-generate-one').hidden,true);
 await page.click('#visual-place-style-image');
 const snapshot=(await f.call(base+'/open',{})).value,[layer]=snapshot.pages[0].instances;
 assert.equal(snapshot.visualDrafts?.approvals.length??0,0);
 assert.equal(f.envelopes.length,1,'只有生成测试风格时的受控请求');
 assert.equal(f.service.current(target.id).pages[0].sourceImageReplacement,undefined);
 assert.deepEqual(await f.service.asset(target.id,layer.versionId),other);
 assert.equal((await f.call(base+'/place-style-reference',{pageId:snapshot.pages[0].id,operationId:layer.versionId,styleId:style.id,styleDigest:style.digest,referenceId:ref.id})).value.pages[0].instances.length,1);
 assert.equal((await f.call(base+'/place-style-reference',{pageId:snapshot.pages[0].id,operationId:layer.versionId,styleId:style.id,styleDigest:style.digest,referenceId:style.references[0].id})).status,409);
 assert.equal((await f.call(base+'/place-style-reference',{pageId:snapshot.pages[0].id,operationId:randomUUID(),styleId:style.id,styleDigest:'0'.repeat(64),referenceId:ref.id})).status,409);
 assert.equal((await f.call('/api/global-styles/delete',{confirmed:true,styleId:style.id,expectedDigest:style.digest})).status,200);
 assert.deepEqual(await f.service.asset(target.id,layer.versionId),other);
});

for(const [title,flow] of [
 ['批量一键可逐页预览和放入风格图，其余页面按原流程生图','quick'],
 ['批量分步可逐页预览，保存设置时放入风格图并仅总览其余页面','mixed'],
 ['批量分步全部直接用图时，保存设置只放图','all-direct'],
 ['批量分步选中的风格版本已更新时，显示页面及原因并继续总览其余页面','stale']
])test(title,async t=>{
 const f=await fixture(t),{style,other}=await styleWithTwoImages(f),ref=style.references[1];
 const target=(await f.call('/api/projects',{name:'混合批次',width:320,height:200})).value,base='/api/projects/'+target.id;
 const images=[f.png,labeledPng(f.png,'other-page')];
 const {value:{batch}}=await f.call(base+'/image-import-batches',{operationId:'mix',sourceKind:'files',
  entries:images.map((bytes,i)=>({id:'item-'+i,name:i+'.png',relativePath:i+'.png',size:bytes.length}))});
 for(const [i,bytes] of images.entries())assert.equal((await f.call(base+'/image-import-items',{batchId:batch.id,itemId:'item-'+i,base64:bytes.toString('base64')})).status,200);
 const {pages}=f.service.current(target.id);const [appliedPage,generatePage]=pages.slice(-2);
 const originalCounts=[appliedPage.instances.length,generatePage.instances.length];
 const page=await openEditorPage({origin:f.origin,projectId:target.id});t.after(()=>page.dispose());
 await openImageImportBatch(page,batch.id);await page.click('#batch-import-generate-'+batch.id);
 page.$('#batch-visual-saved-style').value=style.id;await page.$('#batch-visual-saved-style').onchange();
 const stepped=flow!=='quick';
 if(stepped){await page.click('#batch-visual-enter-stepped');await page.click('#batch-visual-edit-item-0');}
 const picker=stepped?'visual-style-image':'batch-visual-style-image-item-0';
 await page.click('#'+picker);
 const choice=page.$('#'+picker+'-option-'+ref.id);
 choice.parentElement.onpointerenter();assert.ok(page.$('#'+picker+'-preview').querySelector('img').src.includes(ref.id));
 await page.click('#'+choice.id);
 if(stepped)await page.click('#visual-settings-apply');
 if(flow==='all-direct'){
  const remaining=page.$('#batch-visual-item-item-1');remaining.checked=false;await remaining.onchange();
  assert.match(page.$('#batch-visual-quick-budget-hint').textContent,/生图次数为 0/);
  assert.equal(page.$('#batch-visual-review').textContent,'保存设置并放入参考图');
 }else assert.match(page.$('#batch-visual-quick-budget-hint').textContent,/合计最多 5 次/);
 if(flow==='stale'){
  const updated=await f.call('/api/global-styles/update',{styleId:style.id,expectedDigest:style.digest,
   name:style.name,rules:{...rules,effects:'柔和反光'},references:style.references.map(({id})=>({id}))});
  assert.equal(updated.status,200,JSON.stringify(updated.value));
 }
 if(stepped){
  await page.click('#batch-visual-review');
  assert.equal(page.$('#batch-visual-place-style-images').hidden,true);
  if(flow!=='all-direct')assert.ok(page.$('#batch-visual-candidate-item-1'));
  assert.equal(page.$('#batch-visual-candidate-item-0'),null);
 }else await page.click('#batch-visual-place-style-images');
 const actual=f.service.current(target.id);
 assert.equal(actual.pages.find(p=>p.id===generatePage.id).instances.length,originalCounts[1]);
 const appliedLayers=actual.pages.find(p=>p.id===appliedPage.id).instances;
 const message=page.$('#batch-visual-status').textContent;
 if(flow==='stale'){
  assert.equal(appliedLayers.length,originalCounts[0]);
  assert.match(message,/0\.png.*风格.*更新.*重试/);
 }else{
  assert.equal(appliedLayers.length,originalCounts[0]+1);
  assert.deepEqual(await f.service.asset(target.id,appliedLayers.at(-1).versionId),other);
  assert.match(message,/已将 1 张风格参考图放入/);
 }
 assert.equal(f.envelopes.length,1,'直接放图没有派发');
 if(flow==='all-direct'){
  assert.equal(page.$('#batch-visual-overview-stage').hidden,true);
  assert.equal(actual.batchVisualCreation?.batches.flatMap(batch=>batch.reviews).length??0,0);
  await page.click('#batch-visual-back');
  assert.equal(page.$('#batch-visual-creation').hidden,true);
  return;
 }
 if(stepped){await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');}
 else await page.click('#batch-visual-generate');
 const generated=await page.waitFor(()=>f.envelopes[1],'剩余界面已按原流程派发');
 assert.equal(generated.context.pageId,generatePage.id);assert.equal(f.envelopes.length,2);
});

test('全局风格在不同工程的单张和批量入口直接选用，永久删除来源后仍能派发',async t=>{
 const f=await fixture(t),source=await selected(f),candidate=source.visualDrafts.candidates[0];
 const saved=await f.call(f.base+'/save-style',{operationId:'global-source',pageId:source.pages[0].id,candidateId:candidate.id,name:'木质奖励',rules});
 assert.equal(saved.status,200,JSON.stringify(saved.value));const style=saved.value.style;
 assert.equal(style.source.projectId,source.id);assert.equal(style.source.projectName,source.name);assert.equal(style.source.pageName,source.pages[0].name);
 assert.equal(style.source.candidateId,candidate.id);assert.deepEqual(await globalPreview(f,style),f.png);
 assert.equal((await f.call(f.base)).value.savedStyles,undefined);
 const target=(await f.call('/api/projects',{name:'目标商店',width:800,height:600})).value,base=`/api/projects/${target.id}`,pageId=target.pages[0].id;
 const page=await openEditorPage({origin:f.origin,projectId:target.id});t.after(()=>page.dispose());
 await purge(f,f.base);
 assert.equal((await f.call('/api/global-styles')).value.styles[0].id,style.id);
 assert.deepEqual(await globalPreview(f,style),f.png);
 await page.click('#visual-button');
 const single=page.$('#visual-saved-style'),styleOption=picker=>Array.from(picker.children).find(option=>option.value===style.id);
 assert.equal(styleOption(single).textContent,'木质奖励');single.value=style.id;await single.onchange();
 const range=page.$('#visual-range');range.value='batch';await range.onchange();
 assert.equal(styleOption(page.$('#batch-visual-saved-style')).textContent,'木质奖励');
 assert.equal((await f.call(base)).value.savedStyles,undefined);
 const e=await submit({...f,base},pageId,{...input,savedStyleId:style.id});
 assert.equal(e.context.savedStyle.libraryDigest,style.digest);
 assert.match(e.context.parameters.prompt,/暖金与木棕/);
 for(const path of e.context.parameters.referenced_image_paths){
  assert.ok(path.startsWith(join(f.root,target.id)));assert.deepEqual(await readFile(path),f.png);
 }
 assert.equal((await claim(f,e)).value.application.dispatchGranted,true);
});

test('组件制作前保存选定视觉稿、风格参考和来源，重开后在另一界面的实际图片请求中使用',async t=>{
 const f=await fixture(t);let p=await selected(f);const pageId=p.pages[0].id,candidate=p.visualDrafts.candidates[0];
 p=(await f.call(f.base+'/references',{name:'材质.png',role:'style',png:f.png.toString('base64')})).value;const ref=p.referencePlanning.references.at(-1);
 const saved=await f.call(f.base+'/save-style',{operationId:'save-wood',pageId,candidateId:candidate.id,name:'木质奖励',rules,referenceIds:[ref.id]});
 assert.equal(saved.status,200,JSON.stringify(saved.value));const style=saved.value.style;
 assert.equal(style.status,'saved');assert.equal(style.name,'木质奖励');assert.deepEqual(style.rules,rules);assert.equal(style.source.interfaceVersionId,candidate.id);assert.equal(style.source.requestId,candidate.requestId);assert.equal(style.references.length,2);assert.equal(style.references[1].source.referenceId,ref.id);
 assert.equal(saved.value.project.styleLibrary,undefined);assert.equal(saved.value.project.versions.length,0);
 await rm(join(f.root,p.id,candidate.file));await rm(join(f.root,p.id,ref.file));
 p=(await f.call(f.base+'/open',{})).value;const listing=await f.call(f.base+'/saved-styles');assert.equal(listing.value.styles[0].available,true);assert.deepEqual(listing.value.styles[0].rules,rules);
 const preview=await fetch(f.origin+f.base+'/saved-style-image/'+style.id+'?referenceId='+style.previewReferenceId,{headers:{'X-LayerScene-Token':f.token}});assert.equal(preview.status,200);assert.deepEqual(Buffer.from(await preview.arrayBuffer()),f.png);
 p=(await f.call(f.base+'/pages',{operationId:'another',name:'商店',width:512,height:512})).value;
 const e=await submit(f,p.pages.at(-1).id,{...input,functions:'商店、价格与购买',savedStyleId:style.id});
 assert.equal(e.context.savedStyle.id,style.id);assert.equal(e.context.savedStyle.name,'木质奖励');assert.equal(e.context.styleReferences.length,2);
 assert.match(e.context.parameters.prompt,/沿用已选风格的配色、造型及材质：.*暖金与木棕/);
 assert.match(e.context.parameters.prompt,/整体风格参考，决定整张图的外观/);
 assert.match(e.context.parameters.prompt,/功能与内容：商店、价格与购买/);
 for(const path of e.context.parameters.referenced_image_paths)assert.deepEqual(await readFile(path),f.png);
 assert.equal((await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters})).value.application.dispatchGranted,true);
});
test('管理全局风格从当前所选条目开始，切换或关闭前处理未保存的文字和参考图',async t=>{
 const f=await fixture(t),{style}=await styleWithTwoImages(f);
 const {value:{style:other}}=await f.call(f.base+'/save-style',{operationId:'another',name:'第二项',rules,
  pageId:f.project.pages[0].id,candidateId:style.source.candidateId});
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=ui;t.after(()=>ui.dispose());
 await ui.click('#style-button');await ui.click('#style-tab-library');
 $('#saved-style-select').value=other.id;$('#saved-style-select').onchange();
 await ui.click('#saved-style-manage');
 const select=$('#global-style-select');
 assert.equal(select.value,other.id);
 $('#global-style-name').value='编辑中的名称';
 select.value=style.id;await select.onchange();
 assert.equal(select.value,other.id);
 assert.equal($('#global-style-unsaved').open,true);
 await ui.key('Escape');
 assert.equal($('#global-style-unsaved').open,false);
 assert.equal($('#global-style-name').value,'编辑中的名称');
 await ui.click('#global-style-save');
 assert.equal($('#global-style-status').textContent,'风格已更新。');
 select.value=style.id;await select.onchange();
 await ui.click('#global-style-cover-1');
 await ui.key('Escape');
 assert.equal($('#global-style-unsaved').open,true);
 await ui.click('#global-style-continue');
 assert.equal($('#global-style-cover-1').textContent,'当前预览图');
 await ui.click('#global-style-close');
 await ui.click('#global-style-discard');
 assert.equal($('#global-style-library').hidden,true);
 assert.equal(ui.document.activeElement.id,'saved-style-manage');
 const {value:{styles}}=await f.call('/api/global-styles');
 assert.equal(styles.find(s=>s.id===style.id).digest,style.digest);
 assert.equal(styles.find(s=>s.id===other.id).name,'编辑中的名称');
 await ui.key('Escape');
 assert.equal(ui.document.activeElement.id,'style-button');
});

test('全局风格版本冲突时保留草稿，核对新规则和新预览后才能重新保存',async t=>{
 const f=await fixture(t),{style}=await styleWithTwoImages(f);
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=ui;t.after(()=>ui.dispose());
 await ui.returnToProjects();await ui.click('#project-more-toggle');await ui.click('#global-style-button');
 $('#global-style-name').value='保留的草稿';
 const {value:{style:updated}}=await f.call('/api/global-styles/update',{styleId:style.id,expectedDigest:style.digest,
  name:style.name,rules:{...rules,shape:'另一窗口的造型'},references:[{id:style.references[1].id}],previewIndex:0});
 await ui.click('#global-style-save');
 assert.match($('#global-style-status').textContent,/重新核对/);
 assert.equal($('#global-style-name').value,'保留的草稿');
 assert.equal($('#global-style-save').disabled,true);
 await ui.click('#global-style-recheck');
 assert.equal($('#global-style-shape').value,'另一窗口的造型');
 assert.equal($('#global-style-name').value,'保留的草稿');
 assert.equal($('#global-style-references').querySelectorAll('img').length,1);
 assert.equal((await f.call('/api/global-styles')).value.styles[0].digest,updated.digest);
 await ui.click('#global-style-save');
 const [saved]=(await f.call('/api/global-styles')).value.styles;
 assert.equal(saved.name,'保留的草稿');
 assert.equal(saved.rules.shape,'另一窗口的造型');
 assert.equal(saved.previewReferenceId,updated.previewReferenceId);
 await ui.click('#global-style-close');
 assert.equal(ui.document.activeElement.id,'global-style-button');
});

test('全局库一次添加两张 14 MB 的 PNG，保存同一版次并能逐张读取原图',async t=>{
 const f=await fixture(t),{style}=await styleWithTwoImages(f);
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=ui;t.after(()=>ui.dispose());
 await ui.click('#style-button');await ui.click('#style-tab-library');await ui.click('#saved-style-manage');
 const upload=$('#global-style-upload');
 const images=[1,2].map(index=>{
  const chunk=Buffer.alloc(14*1024*1024-f.png.length,index);
  chunk.writeUInt32BE(chunk.length-12);chunk.write('raNd',4);
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
  return Buffer.concat([f.png.subarray(0,-12),chunk,f.png.subarray(-12)]);
 });
 upload.files=images.map((image,i)=>({name:'参考'+(i+1)+'.png',size:image.length,png:image.toString('base64')}));
 await upload.onchange();
 await ui.click('#global-style-cover-3');
 await ui.click('#global-style-save');
 assert.match($('#global-style-status').textContent,/风格已更新/);
 const [saved]=(await f.call('/api/global-styles')).value.styles;
 assert.equal(saved.id,style.id);
 assert.equal(saved.number,2);
 assert.equal(saved.references.length,4);
 assert.equal(saved.previewReferenceId,saved.references[3].id);
 for(const [i,image] of images.entries()){
  const ref=saved.references[i+2];
  assert.equal(ref.name,'参考'+(i+1)+'.png');
  assert.equal(hash(await globalPreview(f,saved,ref.id)),hash(image));
 }
});

test('全局库分项上传保留单张 25 MB 限制，重复提交同一临时编号不会产生多张参考图',async t=>{
 const f=await fixture(t),{style}=await styleWithTwoImages(f);
 const target={styleId:style.id,expectedDigest:style.digest},path='/api/global-styles/reference-upload';
 const oversized=await f.call(path,{...target,name:'过大.png',png:Buffer.alloc(25*1024*1024+1).toString('base64')});
 assert.equal(oversized.status,413);
 assert.match(oversized.value.error,/25 MB/);
 const staged=await f.call(path,{...target,name:'新增.png',png:f.png.toString('base64')});
 assert.equal(staged.status,200);
 const ref={uploadId:staged.value.uploadId},update={...target,name:style.name,rules};
 assert.equal((await f.call('/api/global-styles/update',{...update,references:[ref,ref]})).status,400);
 assert.equal((await f.call('/api/global-styles')).value.styles[0].digest,style.digest);
 const {value:{style:changed}}=await f.call('/api/global-styles/update',{...update,references:[ref]});
 assert.equal(changed.number,2);
 assert.equal(changed.references.length,1);
 assert.equal((await f.call('/api/global-styles/update',{...update,expectedDigest:changed.digest,references:[ref]})).status,409);
});

test('全局库分项上传中断时保留选择与原风格，重新保存后只发布一个版本',async t=>{
 const f=await fixture(t),{style,other}=await styleWithTwoImages(f);
 const ui=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=ui;t.after(()=>ui.dispose());
 await ui.click('#style-button');await ui.click('#style-tab-library');await ui.click('#saved-style-manage');
 const upload=$('#global-style-upload');
 upload.files=[f.png,other].map((image,i)=>({name:'新增'+(i+1)+'.png',size:image.length,png:image.toString('base64')}));
 await upload.onchange();
 const path='/api/global-styles/reference-upload',first=ui.delayNextResponse({path});
 const saving=ui.click('#global-style-save');
 await first.arrived;
 const second=ui.delayNextResponse({path});
 first.release();await second.arrived;second.disconnect();await saving;
 assert.match($('#global-style-status').textContent,/新增2.png 上传失败.*已保留选择/);
 assert.equal($('#global-style-references').querySelectorAll('img').length,4);
 assert.equal((await f.call('/api/global-styles')).value.styles[0].digest,style.digest);
 await ui.click('#global-style-save');
 const [saved]=(await f.call('/api/global-styles')).value.styles;
 assert.equal(saved.number,2);
 assert.deepEqual(saved.references.slice(-2).map(item=>item.sha256),[hash(f.png),hash(other)]);
});

test('从顶部预览、编辑和确认删除风格，提交时冻结规则和参考图',async t=>{
 const f=await fixture(t),source=await selected(f);
 const {value:{style}}=await f.call(f.base+'/save-style',{operationId:'edit-source',pageId:source.pages[0].id,
  candidateId:source.visualDrafts.selection.candidateId,name:'原风格',rules});
 const target=async name=>(await f.call('/api/projects',{name,width:512,height:512})).value;
 const first=await target('已提交工程'),second=await target('新任务工程'),third=await target('删除后工程');
 const base=p=>'/api/projects/'+p.id;
 const oldTask=await submit({...f,base:base(first)},first.pages[0].id,{...input,savedStyleId:style.id});
 const page=await openEditorPage({origin:f.origin,projectId:second.id});t.after(()=>page.dispose());
 await page.click('#visual-button');const requirements=page.$('#visual-requirements');
 requirements.value='保留购买入口';requirements.oninput();
 await page.click('#global-style-button');
 assert.equal(page.$('#global-style-select').value,style.id);
 assert.equal(page.$('#global-style-select').children[0].textContent,'原风格');
 assert.equal(page.$('#global-style-source').textContent,`来源 · ${source.name} / ${source.pages[0].name}`);
 assert.match(page.$('#global-style-references').querySelector('img').src,/\/image\?referenceId=/);
 const revisedRules={palette:'深蓝银白',shape:'几何细边',material:'拉丝铝',effects:'边缘柔光'};
 page.$('#global-style-name').value='新风格';for(const [key,value] of Object.entries(revisedRules))page.$('#global-style-'+key).value=value;
 const newPng=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url)),upload=page.$('#global-style-upload');
 upload.files=[{name:'银白参考.png',size:newPng.length,png:newPng.toString('base64')}];await upload.onchange();
 await page.click('#global-style-remove-ref-0');await page.click('#global-style-save');
 assert.match(page.$('#global-style-status').textContent,/已更新/);
 assert.equal(page.$('#global-style-select').children[0].textContent,'新风格');
 const {value:{styles:[updated]}}=await f.call('/api/global-styles');
 assert.equal(updated.id,style.id);assert.equal(updated.number,2);assert.equal(updated.name,'新风格');
 assert.deepEqual(updated.rules,revisedRules);assert.equal(updated.references.length,1);assert.deepEqual(await globalPreview(f,updated),newPng);
 assert.equal(updated.source.projectId,style.source.projectId);
 assert.equal((await f.call('/api/global-styles/update',{styleId:style.id,expectedDigest:style.digest})).status,409);
 await page.click('#global-style-close');assert.equal(requirements.value,'保留购买入口');assert.equal(page.$('#visual-drafts').hidden,false);
 const newTask=await submit({...f,base:base(second)},second.pages[0].id,{...input,savedStyleId:style.id});
 assert.equal(newTask.context.savedStyle.libraryDigest,updated.digest);assert.match(newTask.context.parameters.prompt,/深蓝银白/);
 assert.equal(oldTask.context.savedStyle.libraryDigest,style.digest);assert.match(oldTask.context.parameters.prompt,/暖金与木棕/);
 assert.deepEqual(await readFile(newTask.context.styleReferences[0].path),newPng);
 await page.click('#global-style-button');await page.click('#global-style-delete');
 assert.equal(page.$('#global-style-confirmation').hidden,false);
 assert.match(page.$('#global-style-confirmation').querySelector('p').textContent,/已提交任务继续使用/);
 await page.click('#global-style-keep');assert.equal(page.$('#global-style-confirmation').hidden,true);
 assert.equal((await f.call('/api/global-styles/delete',{styleId:style.id,expectedDigest:updated.digest})).status,409);
 assert.equal((await f.call('/api/global-styles')).value.styles.length,1);
 await page.click('#global-style-delete');await page.click('#global-style-confirm-delete');
 assert.match(page.$('#global-style-status').textContent,/已删除/);
 assert.equal((await f.call('/api/global-styles')).value.styles.length,0);
 assert.equal((await f.call(base(third)+'/visual-input',{...input,pageId:third.pages[0].id,savedStyleId:style.id})).status,404);
 assert.deepEqual(await readFile(oldTask.context.styleReferences[0].path),f.png);
 for(const task of [oldTask,newTask])assert.equal((await claim(f,task)).value.application.dispatchGranted,true);
 assert.equal((await f.call(f.base)).value.visualDrafts.candidates[0].id,source.visualDrafts.candidates[0].id);
});

test('迁移保留两个同名旧风格、原图与来源，重复扫描及永久删除后仍可使用',async t=>{
 const f=await fixture(t),oldSource=await selected(f);
 const duplicate=(await f.call('/api/projects',{name:'另一来源',width:512,height:512})).value,otherBase='/api/projects/'+duplicate.id;
 const second=await selected({...f,project:duplicate,base:otherBase});
 const local=[];
 for(const project of [oldSource,second]){
  const candidate=project.visualDrafts.candidates[0],{style}=await f.service.saveStyle(project.id,{operationId:'legacy-wood',
   pageId:project.pages[0].id,candidateId:candidate.id,name:'同名风格',rules});
  local.push(style);
 }
 const before=await readFile(join(f.root,oldSource.id,'project.json'));
 const first=(await f.call('/api/global-styles')).value;
 assert.equal(first.styles.length,2);assert.deepEqual(first.warnings,[]);
 assert.equal(new Set(first.styles.map(style=>style.id)).size,2);
 for(const [index,project] of [oldSource,second].entries()){
  const style=first.styles.find(style=>style.source.projectId===project.id);
  assert.equal(style.name,'同名风格');assert.equal(style.source.projectName,project.name);
  assert.deepEqual(style.legacy,{projectId:project.id,styleId:local[index].id,styleNumber:local[index].number,styleDigest:local[index].digest});
  assert.equal(style.references[0].sha256,hash(f.png));assert.deepEqual(await globalPreview(f,style),f.png);
 }
 assert.deepEqual(await readFile(join(f.root,oldSource.id,'project.json')),before);
 const page=await openEditorPage({origin:f.origin,projectId:second.id});t.after(()=>page.dispose());
 await page.click('#global-style-button');
 assert.deepEqual(Array.from(page.$('#global-style-select').children,option=>option.textContent).sort(),
  [oldSource,second].map(project=>`同名风格（${project.name} / ${project.pages[0].name}）`).sort());
 await page.click('#global-style-close');
 const cold=new ProjectService(f.root);assert.deepEqual(await cold.globalStyles.list(),first);
 await purge(f,f.base);assert.equal((await f.call('/api/global-styles')).value.styles.length,2);
 const retained=first.styles.find(style=>style.source.projectId===oldSource.id);
 const fresh=(await f.call('/api/projects',{name:'使用旧风格',width:512,height:512})).value;
 const task=await submit({...f,base:'/api/projects/'+fresh.id},fresh.pages[0].id,{...input,savedStyleId:retained.id});
 assert.equal(task.context.savedStyle.legacy.styleDigest,local[0].digest);
 const removed=first.styles.find(style=>style.source.projectId===second.id);
 assert.equal((await f.call('/api/global-styles/delete',{styleId:removed.id,expectedDigest:removed.digest,confirmed:true})).status,200);
 assert.deepEqual((await new ProjectService(f.root).globalStyles.list()).styles.map(style=>style.id),[retained.id]);
});
test('保存只接受已选界面和风格参考；风格图片损坏时阻止派发并保留预算，正式定稿仍需审核',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id,candidateId=p.visualDrafts.selection.candidateId,body={operationId:'guarded-style',pageId,candidateId,name:'木质奖励',rules};
 let result=await f.call(f.base+'/save-style',{...body,candidateId:'another'});assert.equal(result.status,409);
 const structure=p.referencePlanning.references[0];result=await f.call(f.base+'/save-style',{...body,referenceIds:[structure.id]});assert.equal(result.status,409);assert.match(result.value.error,/布局参考/);
 result=await f.call(f.base+'/save-style',body);assert.equal(result.status,200);const style=result.value.style;
 const replay=await f.call(f.base+'/save-style',body);assert.equal(replay.value.style.id,style.id);assert.equal((await f.call('/api/global-styles')).value.styles.length,1);
 const formal=await f.call(f.base+'/style-versions?pageId='+pageId);assert.equal(formal.value.candidate.status,'candidate');assert.equal(formal.value.versions.length,0);
 let next=(await f.call(f.base+'/pages',{operationId:'guarded-next',name:'商店',width:512,height:512})).value;
 const e=await submit(f,next.pages.at(-1).id,{...input,savedStyleId:style.id});await writeFile(e.context.styleReferences[0].path,Buffer.from('broken'));
 result=await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});assert.equal(result.status,409);
 next=(await f.call(f.base+'/open',{})).value;assert.equal(next.visualDrafts.attempts.at(-1).dispatchedAt,undefined);
 const listing=await f.call('/api/global-styles');assert.equal(listing.value.styles[0].available,true);assert.deepEqual(await globalPreview(f,style),f.png);
});

test('保留已保存风格并调整布局无需重复风格文案，冻结风格图与独立布局要求且不能借风格图保留布局',async t=>{
 const f=await fixture(t),selectedProject=await selected(f),source=selectedProject.visualDrafts.candidates[0];
 const saved=await f.call(f.base+'/save-style',{operationId:'controls-style',pageId:selectedProject.pages[0].id,candidateId:source.id,name:'木质奖励',rules});assert.equal(saved.status,200);const style=saved.value.style;
 let p=(await f.call(f.base+'/pages',{operationId:'controls-next',name:'商店布局',width:512,height:512})).value;const pageId=p.pages.at(-1).id;
 const creationControls={style:'preserve',layout:'change',layoutRequirements:'商品在左，购买按钮在右下角'};
 const result=await f.call(f.base+'/visual-input',{...input,visualRequirements:undefined,functions:'商店、价格与购买',pageId,savedStyleId:style.id,creationControls});assert.equal(result.status,200);p=result.value;assert.equal(p.visualDrafts.input.sourceCandidateId,undefined);
 p=(await f.call(f.base+'/approve-visual',{...permission,pageId,inputDigest:p.visualDrafts.input.digest})).value;const binding=(await f.call('/api/visual-codex/binding')).value;
 const sent=await f.call('/api/visual-codex/requests',{requestId:'preserve-saved-style',targetThreadId:binding.targetThreadId,text:'保留已选风格调整布局',context:{projectId:p.id,pageId,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id}},{'X-LayerScene-Session':binding.sessionToken});assert.equal(sent.status,202);await new Promise(r=>setImmediate(r));const e=f.envelopes.at(-1);
 assert.deepEqual(e.context.input.creationControls,creationControls);assert.equal(e.context.savedStyle.name,'木质奖励');
 assert.match(e.context.parameters.prompt,/风格控制：保留/);
 assert.match(e.context.parameters.prompt,/沿用已选风格的配色、造型及材质：.*暖金与木棕/);
 assert.match(e.context.parameters.prompt,/商品在左，购买按钮在右下角/);assert.ok(e.context.parameters.referenced_image_paths.length);assert.equal((await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters})).value.application.dispatchGranted,true);
 const layout=await f.call(f.base+'/visual-input',{...input,pageId,savedStyleId:style.id,creationControls:{style:'change',layout:'preserve'}});assert.equal(layout.status,400);assert.match(layout.value.error,/布局依据/);
 p=(await f.call(f.base+'/open',{})).value;assert.equal(p.visualDrafts.input.savedStyleId,style.id);assert.deepEqual(p.visualDrafts.input.creationControls,creationControls);
});
