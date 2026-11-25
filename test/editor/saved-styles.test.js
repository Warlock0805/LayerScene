import { comparisonReview } from '../../test-support/visual-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, rename, mkdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../../test-support/test-server.js';
import { createHash } from 'node:crypto';
import { createEditorServer } from '../../src/editor/server.js';
import { defaultVisualStyleName } from '../../src/editor/page-state.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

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
 const {server}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const project=(await call('/api/projects',{name:'风格复用',width:512,height:512})).value,base=`/api/projects/${project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 return {root,origin,token,call,project,base,png,envelopes};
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
test('空工程的风格管理说明保存前置条件和跨工程空列表，可返回画布且不创建任务',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#style-button');assert.equal(page.$('#saved-style-save').disabled,true);assert.match(page.$('#saved-style-source').textContent,/保存为风格/);
 await page.click('#style-tab-cross-project');await page.click('#saved-style-browse');assert.match(page.$('#saved-style-external-notice').textContent,/其他工程尚未保存/);assert.equal(page.$('#saved-style-import').disabled,true);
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
 const saved=(await f.call(f.base)).value,style=saved.savedStyles.styles[0];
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
 const path=join(f.root,p.id,'project.json');await rename(path,path+'.saved');await mkdir(path);
 await page.click('#saved-style-save');assert.match(page.$('#saved-style-notice').textContent,/保存失败.*保留/);assert.equal(page.$('#saved-style-name').value,'可恢复木质');
 assert.equal((await f.call(f.base)).value.savedStyles,undefined);
 await rmdir(path);await rename(path+'.saved',path);await page.click('#saved-style-save');
 assert.match(page.$('#saved-style-notice').textContent,/风格已保存/);assert.equal((await f.call(f.base)).value.savedStyles.styles.length,1);
 await page.click('#saved-style-save');assert.equal((await f.call(f.base)).value.savedStyles.styles.length,1);assert.equal(f.envelopes.length,1);
});
test('查看另一视觉候选后保存风格仍使用明确选定的视觉稿，切换页面保留各自风格草稿',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id,original=p.visualDrafts.selection.candidateId;
 const e=await submit(f,pageId,{...input,functions:'商店与价格'});await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const raw=Buffer.from(JSON.stringify({png:f.png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw);const c=e.context;
 await callback(f,e,'completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(f.png)}});
 const next=(await f.call(f.base)).value.visualDrafts.candidates.at(-1),page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());
 await page.click('#visual-button');page.$('#visual-choice').value=next.id;await page.$('#visual-choice').onchange();await page.click('#style-button');
 assert.match(page.$('#saved-style-source').textContent,/当前已选.*版本 1/);assert.ok(page.$('#saved-style-source-preview').querySelector('img').src.endsWith('/visual-images/'+original));
 page.$('#saved-style-name').value='第一版风格';for(const [key,value] of Object.entries(rules))page.$('#saved-style-'+key).value=value;
 await page.click('#saved-style-save');const saved=(await f.call(f.base)).value;assert.equal(saved.savedStyles.styles[0].source.candidateId,original);assert.equal(saved.visualDrafts.selection.candidateId,original);
 page.$('#saved-style-name').value='当前页面未保存规则';page.$('#saved-style-name').oninput();await page.click('#new-page-button');const form=page.$('#page-create-form');form.elements.name.value='独立商店';await form.onsubmit({preventDefault(){},target:form});await page.idle();
 await page.click('#style-button');assert.equal(page.$('#saved-style-name').value,'');assert.equal(page.$('#saved-style-save').disabled,true);assert.match(page.$('#saved-style-source').textContent,/保存为风格/);
 await page.click('#style-back');const first=Array.from(page.$('#page-list').children).find(n=>n.textContent.startsWith(p.pages[0].name+' · '));assert.ok(first);await first.onclick();await page.idle();
 await page.click('#style-button');assert.equal(page.$('#saved-style-name').value,'当前页面未保存规则');assert.equal(f.envelopes.length,2);
});
test('跨工程浏览保持来源编辑，主动采用独立图片与来源版本，来源移动后仍可用于新请求及备份恢复',async t=>{
 const f=await fixture(t),source=await selected(f),candidate=source.visualDrafts.candidates[0];
 const saved=(await f.call(f.base+'/save-style',{operationId:'cross-source',pageId:source.pages[0].id,candidateId:candidate.id,name:'木质奖励',rules})).value.style;
 const target=(await f.call('/api/projects',{name:'目标商店',width:800,height:600})).value,base=`/api/projects/${target.id}`;
 // 来源工程有未保存编辑；浏览和采用只读取已保存风格。
 assert.equal((await f.call(f.base+'/text',{name:'未保存文字',content:'草稿',role:'ordinary'})).status,200);
 const before=(await f.call(f.base)).value,disk=await readFile(join(f.root,source.id,'project.json'));assert.equal(before.editorDirty,true);
 const catalog=await f.call(base+'/saved-style-sources');assert.equal(catalog.status,200,JSON.stringify(catalog.value));
 const entry=catalog.value.styles.find(s=>s.id===saved.id);assert.equal(entry.sourceProject.id,source.id);assert.equal(entry.available,true);
 const preview=await fetch(f.origin+base+'/saved-style-source-image/'+saved.id+'?sourceProjectId='+source.id+'&referenceId='+saved.previewReferenceId,{headers:{'X-LayerScene-Token':f.token}});assert.equal(preview.status,200);assert.deepEqual(Buffer.from(await preview.arrayBuffer()),f.png);
 assert.equal((await f.call(base)).value.savedStyles,undefined);
 const body={operationId:'cross-import',sourceProjectId:source.id,styleId:saved.id,styleDigest:saved.digest};
 const imported=await f.call(base+'/import-saved-style',body);assert.equal(imported.status,200,JSON.stringify(imported.value));const style=imported.value.style;
 assert.notEqual(style.id,saved.id);assert.deepEqual(style.rules,rules);assert.equal(style.importedFrom.projectId,source.id);assert.equal(style.importedFrom.styleId,saved.id);assert.equal(style.importedFrom.styleDigest,saved.digest);assert.equal(style.source.candidateId,candidate.id);
 assert.deepEqual((await f.call(f.base)).value,before);assert.deepEqual(await readFile(join(f.root,source.id,'project.json')),disk);
 assert.equal((await f.call(base+'/import-saved-style',body)).value.style.id,style.id);
 await rename(join(f.root,source.id),join(f.root,'moved-source'));
 const own=await fetch(f.origin+base+'/saved-style-image/'+style.id+'?referenceId='+style.previewReferenceId,{headers:{'X-LayerScene-Token':f.token}});assert.equal(own.status,200);assert.deepEqual(Buffer.from(await own.arrayBuffer()),f.png);
 const archive=(await f.call(base+'/backup',{})).value;
 const restored=await f.call('/api/project-import',{archive,name:'恢复商店'});assert.equal(restored.status,201,JSON.stringify(restored.value));
 const recovered=restored.value.project,restoredBase=`/api/projects/${recovered.id}`;assert.deepEqual(recovered.savedStyles.styles[0].importedFrom,style.importedFrom);
 const e=await submit({...f,base:restoredBase},recovered.pages[0].id,{width:800,height:600,functions:'商品、价格、购买',visualRequirements:'木质商店',savedStyleId:style.id});
 assert.match(e.context.parameters.prompt,/功能与内容：商品、价格、购买/);
 assert.match(e.context.parameters.prompt,/整体风格参考，决定整张图的外观/);
 for(const path of e.context.parameters.referenced_image_paths){assert.ok(path.startsWith(join(f.root,recovered.id)));assert.deepEqual(await readFile(path),f.png);}
 assert.equal(e.context.savedStyle.importedFrom.styleDigest,saved.digest);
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
test('风格管理跨工程只读预览和明确导入，创作草稿保留，来源失效时保留当前风格',async t=>{
 const f=await fixture(t),source=await selected(f),saved=(await f.call(f.base+'/save-style',{operationId:'panel-source',pageId:source.pages[0].id,candidateId:source.visualDrafts.candidates[0].id,name:'木质奖励',rules})).value.style;
 const project=(await f.call('/api/projects',{name:'商店工程',width:800,height:600})).value,base=`/api/projects/${project.id}`,storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:project.id,storage});t.after(()=>page.dispose());
 await page.click('#visual-button');page.$('#visual-functions').value='商品、购买';page.$('#visual-functions').oninput();page.$('#visual-layout-requirements').value='商品列表在左';page.$('#visual-layout-requirements').oninput();page.$('#visual-style-control').value='preserve';page.$('#visual-style-control').onchange();
 const before=(await f.call(f.base)).value,disk=await readFile(join(f.root,source.id,'project.json'));
 await page.click('#style-button');await page.click('#style-tab-cross-project');await page.click('#saved-style-browse');assert.equal((await f.call(base)).value.savedStyles,undefined);
 const picker=page.$('#saved-style-source-select');picker.value=source.id+':'+saved.id;await picker.onchange();
 assert.match(page.$('#saved-style-source-summary').textContent,/暖金与木棕/);assert.equal(page.$('#saved-style-source-images').children.length,1);assert.equal((await f.call(base)).value.savedStyles,undefined);
 await page.click('#saved-style-import');assert.match(page.$('#saved-style-external-notice').textContent,/已导入/);
 const imported=(await f.call(base)).value,chosen=imported.savedStyles.styles[0];assert.equal(page.$('#saved-style-select').value,chosen.id);assert.equal(chosen.importedFrom.projectId,source.id);assert.equal(chosen.references[0].file.startsWith('references/saved-styles/'),true);
 assert.equal(imported.visualDrafts?.input,undefined);assert.deepEqual((await f.call(f.base)).value,before);assert.deepEqual(await readFile(join(f.root,source.id,'project.json')),disk);
 const other=(await f.call(f.base+'/save-style',{operationId:'panel-second-source',pageId:source.pages[0].id,candidateId:source.visualDrafts.candidates[0].id,name:'木质亮色',rules})).value.style;
 await page.click('#saved-style-browse');picker.value=source.id+':'+other.id;await picker.onchange();assert.equal(page.$('#saved-style-select').value,chosen.id);
 await rm(join(f.root,source.id,other.references[0].file));await page.click('#saved-style-import');assert.match(page.$('#saved-style-external-notice').textContent,/保留/);assert.equal(page.$('#saved-style-select').value,chosen.id);
 await page.click('#style-tab-library');await page.click('#saved-style-use');assert.equal(page.$('#visual-drafts').hidden,false);assert.equal(page.$('#visual-functions').value,'商品、购买');assert.equal(page.$('#visual-layout-requirements').value,'商品列表在左');
 assert.equal(page.$('#visual-saved-style').value,chosen.id);assert.equal(page.$('#visual-save-style'),null);assert.equal(page.$('#visual-browse-styles'),null);assert.equal(page.$('#visual-import-style'),null);assert.equal((await f.call(base)).value.visualDrafts?.input,undefined);await page.click('#visual-save-input');assert.match(page.$('#visual-status').textContent,/已保存/,page.$('#visual-status').textContent);assert.equal((await f.call(base)).value.visualDrafts.input.savedStyleId,chosen.id);
 await page.click('#visual-back');assert.equal(page.$('#workflow-panel').hidden,true);assert.equal(f.envelopes.length,1);
});
test('跨工程来源变更和目标保存失败保护原已选风格，恢复目录后可重试采用',async t=>{
 const f=await fixture(t),source=await selected(f),pageId=source.pages[0].id,candidateId=source.visualDrafts.candidates[0].id;
 const one=(await f.call(f.base+'/save-style',{operationId:'failure-one',pageId,candidateId,name:'原风格',rules})).value.style;
 const two=(await f.call(f.base+'/save-style',{operationId:'failure-two',pageId,candidateId,name:'新风格',rules})).value.style;
 const target=(await f.call('/api/projects',{name:'保留选择',width:512,height:512})).value,base=`/api/projects/${target.id}`;
 const original=(await f.call(base+'/import-saved-style',{operationId:'use-original',sourceProjectId:source.id,styleId:one.id,styleDigest:one.digest})).value.style;
 await f.call(base+'/visual-input',{...input,pageId:target.pages[0].id,savedStyleId:original.id});
 const before=(await f.call(base)).value,body={operationId:'retry-import',sourceProjectId:source.id,styleId:two.id,styleDigest:two.digest};
 const stale=await f.call(base+'/import-saved-style',{...body,styleDigest:'outdated'});assert.equal(stale.status,409);assert.match(stale.value.error,/版本已变化/);assert.deepEqual((await f.call(base)).value,before);
 const path=join(f.root,target.id,'project.json');await rename(path,path+'.saved');await mkdir(path);
 const failed=await f.call(base+'/import-saved-style',body);assert.equal(failed.status,500);assert.match(failed.value.error,/保存失败/);
 const retained=(await f.call(base)).value;assert.equal(retained.visualDrafts.input.savedStyleId,original.id);assert.deepEqual(retained.savedStyles,before.savedStyles);assert.equal(retained.revision,before.revision);
 await rmdir(path);await rename(path+'.saved',path);
 const retry=await f.call(base+'/import-saved-style',body);assert.equal(retry.status,200);assert.equal(retry.value.project.savedStyles.styles.length,2);assert.equal(retry.value.project.visualDrafts.input.savedStyleId,original.id);
 const opened=(await f.call(base+'/open',{})).value;assert.equal(opened.savedStyles.styles.length,2);assert.equal(opened.visualDrafts.input.savedStyleId,original.id);
});
test('保存只接受已选界面和风格参考；风格图片损坏时阻止派发并保留预算，正式定稿仍需审核',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id,candidateId=p.visualDrafts.selection.candidateId,body={operationId:'guarded-style',pageId,candidateId,name:'木质奖励',rules};
 let result=await f.call(f.base+'/save-style',{...body,candidateId:'another'});assert.equal(result.status,409);
 const structure=p.referencePlanning.references[0];result=await f.call(f.base+'/save-style',{...body,referenceIds:[structure.id]});assert.equal(result.status,409);assert.match(result.value.error,/布局参考/);
 result=await f.call(f.base+'/save-style',body);assert.equal(result.status,200);const style=result.value.style;
 const replay=await f.call(f.base+'/save-style',body);assert.equal(replay.value.style.id,style.id);assert.equal(replay.value.project.savedStyles.styles.length,1);
 const formal=await f.call(f.base+'/style-versions?pageId='+pageId);assert.equal(formal.value.candidate.status,'candidate');assert.equal(formal.value.versions.length,0);
 let next=(await f.call(f.base+'/pages',{operationId:'guarded-next',name:'商店',width:512,height:512})).value;
 const e=await submit(f,next.pages.at(-1).id,{...input,savedStyleId:style.id});await writeFile(e.context.styleReferences[0].path,Buffer.from('broken'));
 result=await callback(f,e,'running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});assert.equal(result.status,409);
 next=(await f.call(f.base+'/open',{})).value;assert.equal(next.visualDrafts.attempts.at(-1).dispatchedAt,undefined);
 const listing=await f.call(f.base+'/saved-styles');assert.equal(listing.value.styles[0].available,false);assert.ok(listing.value.styles[0].warnings.length);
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
