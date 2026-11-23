import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../../test-support/test-server.js';
import { createHash } from 'node:crypto';
import { createEditorServer } from '../../src/editor/server.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'layerscene-scoped-')),sent=[];
 const {server}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,extra={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...extra},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 let project=(await call('/api/projects',{name:'多参考奖励弹窗',width:1280,height:720})).value;const base=`/api/projects/${project.id}`,png=(await readFile(new URL('../fixtures/panel.png',import.meta.url))).toString('base64'),refs=[];
 for(const [name,role] of [['布局.png','structure'],['风格.png','style'],['按钮.png','style']]){project=(await call(base+'/references',{name,role,png})).value;refs.push(project.referencePlanning.references.at(-1));}
 return {root,origin,token,call,base,project,refs,sent};
}
const input={width:1280,height:720,functions:'奖励弹窗：标题、奖励图标、面板和领取按钮',visualRequirements:'休闲游戏木质风格',creationControls:{style:'change',layout:'change',layoutRequirements:''}};
const permission={scope:'当前奖励弹窗',maxCalls:1,stopCondition:'取得一份返回即停',actor:'user',purpose:'validation',authorizationEvidence:'受控测试，不授权真实图片'};
async function submit(f,p){
 p=(await f.call(f.base+'/approve-visual',{...permission,inputDigest:p.visualDrafts.input.digest})).value;
 const binding=(await f.call('/api/visual-codex/binding')).value;
 const result=await f.call('/api/visual-codex/requests',{requestId:crypto.randomUUID(),targetThreadId:binding.targetThreadId,text:'生成奖励弹窗',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id}},{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));if(result.status===202)await f.call('/api/visual-codex/requests/'+result.value.requestId,undefined,{'X-LayerScene-Session':binding.sessionToken});return result;
}
test('多图的用途与局部范围通过公开入口冻结到实际图片请求，重开保留原始关联',async t=>{
 const f=await fixture(t),referenceBindings=[{referenceId:f.refs[0].id,purpose:'layout',scope:'整个界面',notes:'标题在上，奖励居中'},{referenceId:f.refs[1].id,purpose:'style',scope:'整个界面',notes:'暖色木质'},{referenceId:f.refs[2].id,purpose:'component',scope:'底部领取按钮',notes:'只借用金色圆角边框'}];
 const result=await f.call(f.base+'/visual-input',{...input,referenceBindings});assert.equal(result.status,200,JSON.stringify(result.value));
 assert.equal(result.value.visualDrafts.input.referenceBindings.length,3);
 assert.equal((await submit(f,result.value)).status,202);const e=f.sent[0];
 assert.deepEqual(e.context.parameters.referenced_image_paths,[f.refs[1].path,f.refs[0].path,f.refs[2].path]);
 assert.match(e.context.parameters.prompt,/第 2 张是结构参考.*整个界面/);assert.match(e.context.parameters.prompt,/第 3 张是局部组件参考.*底部领取按钮.*只借用金色圆角边框/);
 assert.equal(e.context.input.referenceBindings[2].reference.sha256,f.refs[2].sha256);
 const reopened=(await f.call(f.base+'/open',{})).value;assert.deepEqual(reopened.visualDrafts.input.referenceBindings,e.context.input.referenceBindings);
});
test('布局和风格参考可独立作为保留依据，未处理同范围冲突或原图损坏时不改写已保存输入',async t=>{
 const f=await fixture(t),referenceBindings=[{referenceId:f.refs[0].id,purpose:'layout',scope:'整个界面'},{referenceId:f.refs[1].id,purpose:'style',scope:'整个界面'}];
 const saved=await f.call(f.base+'/visual-input',{...input,visualRequirements:'',creationControls:{style:'preserve',layout:'change',layoutRequirements:'按钮移到右下'},referenceBindings});assert.equal(saved.status,200,JSON.stringify(saved.value));
 const digest=saved.value.visualDrafts.input.digest;
 const invalid=await f.call(f.base+'/visual-input',{...input,referenceBindings:[{referenceId:f.refs[1].id,purpose:'constructor',scope:'整个界面'}]});assert.equal(invalid.status,400);
 const conflict=[...referenceBindings,{referenceId:f.refs[2].id,purpose:'style',scope:'整个界面'}];
 const blocked=await f.call(f.base+'/visual-input',{...input,referenceBindings:conflict});assert.equal(blocked.status,400);assert.match(blocked.value.error,/参考冲突.*主要参考/);
 assert.equal((await f.call(f.base)).value.visualDrafts.input.digest,digest);assert.equal(f.sent.length,0);
 const chosen=await f.call(f.base+'/visual-input',{...input,referenceBindings:conflict,referenceResolutions:[{purpose:'style',scope:'整个界面',referenceId:f.refs[2].id}]});assert.equal(chosen.status,200);assert.equal(chosen.value.visualDrafts.input.referenceResolutions[0].referenceId,f.refs[2].id);
 const chosenDigest=chosen.value.visualDrafts.input.digest;
 await writeFile(f.refs[2].path,'broken reference');
 const damaged=await f.call(f.base+'/visual-input',{...input,referenceBindings:conflict,referenceResolutions:[{purpose:'style',scope:'整个界面',referenceId:f.refs[2].id}]});assert.equal(damaged.status,409);assert.match(damaged.value.error,/摘要/);
 assert.equal((await f.call(f.base+'/open',{})).value.visualDrafts.input.digest,chosenDigest);assert.equal(f.sent.length,0);
});
test('创作面板可配置多参考、处理必要优先选择并在返回后恢复草稿',async t=>{
 const f=await fixture(t),{openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel(f),n=id=>page.elements.get(id);
 n('visual-functions').value=input.functions;n('visual-requirements').value=input.visualRequirements;
 await page.click('visual-reference-add');
 assert.ok(n('visual-reference-image-1'));
 await page.click('visual-reference-image-1');await page.click('visual-reference-image-1-option-'+f.refs[1].id);
 n('visual-reference-purpose-1').value='style';n('visual-reference-purpose-1').onchange();
 n('visual-reference-scope-1').value='整个界面';n('visual-reference-scope-1').oninput();
 await page.click('visual-reference-add');await page.click('visual-reference-image-2');await page.click('visual-reference-image-2-option-'+f.refs[2].id);
 n('visual-reference-purpose-2').value='style';n('visual-reference-purpose-2').onchange();
 assert.ok(n('visual-reference-conflict-0'));await page.click('visual-save-input');assert.match(n('visual-status').textContent,/参考冲突/);
 await page.click('visual-reference-conflict-0');await page.click('visual-reference-conflict-0-option-'+f.refs[2].id);
 await page.click('visual-save-input');assert.equal(page.project.visualDrafts.input.referenceResolutions[0].referenceId,f.refs[2].id);
 await page.click('visual-back');const reopened=await openVisualPanel({...f,project:page.project,storage:page.storage});
 assert.equal(reopened.elements.get('visual-reference-image-2').value,f.refs[2].id);
 assert.equal(reopened.elements.get('visual-reference-conflict-0').value,f.refs[2].id);
});

test('参考输入写盘失败保留上次已保存范围，恢复目录后仍须明确保存新要求',async t=>{
 const f=await fixture(t),saved=(await f.call(f.base+'/visual-input',input)).value,directory=join(f.root,saved.id),file=join(directory,'project.json');
 await rename(file,file+'.saved');await mkdir(file);
 const failed=await f.call(f.base+'/visual-input',{...input,referenceBindings:[{referenceId:f.refs[2].id,purpose:'component',scope:'领取按钮',notes:'金色边框'}]});assert.equal(failed.status,500);assert.match(failed.value.error,/保存失败/);
 assert.equal((await f.call(f.base)).value.visualDrafts.input.digest,saved.visualDrafts.input.digest);
 await rm(file,{recursive:true});await rename(file+'.saved',file);
 assert.equal((await f.call(f.base+'/open',{})).value.visualDrafts.input.digest,saved.visualDrafts.input.digest);assert.equal(f.sent.length,0);
});

test('旧候选恢复当次参考及优先关系，后续修改和切换不改写冻结请求或新增调用',async t=>{
 const f=await fixture(t),referenceBindings=f.refs.slice(1).map(r=>({referenceId:r.id,purpose:'style',scope:'整个界面',notes:r.name})),referenceResolutions=[{purpose:'style',scope:'整个界面',referenceId:f.refs[1].id}];
 let p=(await f.call(f.base+'/visual-input',{...input,referenceBindings,referenceResolutions})).value;await submit(f,p);const e=f.sent[0],frozen=structuredClone(e.context),hash=b=>createHash('sha256').update(b).digest('hex');
 const callback=(status,result)=>f.call('/api/visual-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控结果',source:{host:'controlled',interface:'test',responseId:e.requestId}}:{})},{Authorization:`Bearer ${e.callback.token}`});
 assert.equal((await callback('running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters})).value.application.dispatchGranted,true);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=Buffer.from(JSON.stringify({image:png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw);
 const done=await callback('completed',{projectId:p.id,pageId:p.pages[0].id,inputDigest:e.context.inputDigest,requestDigest:e.context.requestDigest,attemptId:e.context.attemptId,rawResultPath:e.context.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/image',encoding:'base64',sha256:hash(png)}});assert.equal(done.status,200);
 p=(await f.call(f.base+'/visual-input',{...input,referenceBindings:[{referenceId:f.refs[0].id,purpose:'layout',scope:'整个界面',notes:'新布局要求'}]})).value;
 const {openVisualPanel}=await import('../../test-support/visual-page.js'),page=await openVisualPanel({...f,project:p});await page.click('visual-restore-input');
 assert.equal(page.elements.get('visual-reference-image-1').value,f.refs[1].id);assert.equal(page.elements.get('visual-reference-conflict-0').value,f.refs[1].id);
 p=(await f.call(f.base+'/open',{})).value;assert.deepEqual(p.visualDrafts.input.referenceBindings,frozen.input.referenceBindings);assert.deepEqual(p.visualDrafts.input.referenceResolutions,referenceResolutions);assert.deepEqual(p.visualDrafts.attempts[0].context,frozen);assert.equal(f.sent.length,1);
});
test('已指定整体风格图片时无需重复填写其外观文字要求',async t=>{
 const f=await fixture(t),saved=await f.call(f.base+'/visual-input',{...input,visualRequirements:'',referenceBindings:[{referenceId:f.refs[1].id,purpose:'style',scope:'整个界面'}]});
 assert.equal(saved.status,200,JSON.stringify(saved.value));assert.equal((await submit(f,saved.value)).status,202);assert.match(f.sent[0].context.parameters.prompt,/第 1 张是整体风格参考，决定整张图的外观/);
});

test('局部圈选与组件参考独立冻结，实际请求保留原图边界和参考用途',async t=>{
 const f=await fixture(t),region={x:20,y:30,width:70,height:40},referenceBindings=[{referenceId:f.refs[2].id,purpose:'component',scope:'底部领取按钮',notes:'只借用金色圆角边框'}];
 const saved=await f.call(f.base+'/visual-input',{...input,creationControls:{style:'preserve',layout:'preserve'},structureReferenceId:f.refs[0].id,detailTarget:{kind:'region',description:'只加厚底部领取按钮边框',region},referenceBindings});
 assert.equal(saved.status,200,JSON.stringify(saved.value));
 assert.equal((await submit(f,saved.value)).status,202);const context=f.sent[0].context;
 assert.deepEqual(context.input.detailTarget.region,region);assert.equal(context.input.detailTarget.source.id,f.refs[0].id);
 assert.deepEqual(context.input.detailTarget.preserveOutside,{content:true,layout:true,style:true});
 assert.equal(context.input.referenceBindings[0].referenceId,f.refs[2].id);assert.equal(context.referenceBindings[0].scope,'底部领取按钮');
 assert.deepEqual(context.parameters.referenced_image_paths,[f.refs[0].path,f.refs[2].path]);
 assert.match(context.parameters.prompt,/图片圈选区域.*x=20.*y=30.*width=70.*height=40/);assert.match(context.parameters.prompt,/局部组件.*底部领取按钮.*金色圆角边框/);
 const reopened=(await f.call(f.base+'/open',{})).value;assert.deepEqual(reopened.visualDrafts.input.detailTarget,context.input.detailTarget);assert.deepEqual(reopened.visualDrafts.input.referenceBindings,context.input.referenceBindings);
});
