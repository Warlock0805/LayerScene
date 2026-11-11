import { comparisonReview } from '../../test-support/visual-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

function png(){const chunk=(name,bytes)=>{const b=Buffer.concat([Buffer.from(name),bytes]),out=Buffer.alloc(bytes.length+12);let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}out.writeUInt32BE(bytes.length);b.copy(out,4);out.writeUInt32BE((c^0xffffffff)>>>0,out.length-4);return out;};const h=Buffer.alloc(13);h.writeUInt32BE(500);h.writeUInt32BE(250,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.alloc((500*4+1)*250))),chunk('IEND',Buffer.alloc(0))]).toString('base64');}
const visible=n=>{for(;n;n=n.parentElement)if(n.hidden)return false;return true;};
async function fixture(t,mode='new-page',generated=false){
 const f=await formalStyleFixture(t),formal=(await f.service.finalizeStyle(f.id,f.input)).version,envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],base=`/api/projects/${f.id}`;
 const call=async(path,body,headers={},status=200)=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)}),value=await response.json();assert.equal(response.status,status,JSON.stringify(value.error??{status:response.status}));return value;};
 let structure;if(mode==='restyle'){const p=await call(base+'/references',{name:'结构原图.png',role:'structure',png:f.png.toString('base64'),pageId:f.pageId});structure=p.referencePlanning.references.at(-1);}
 const start=await call(base+'/'+(mode==='restyle'?'restyle':'style')+'-page-start',{operationId:'shared-'+mode,sourcePageId:f.pageId,name:mode==='restyle'?'换风格目标':'正式风格目标',width:500,height:250,styleVersionId:formal.id,instructions:'沿用正式配色、造型与材质；普通文字独立',...(structure?{structureReferenceId:structure.id,restyleContent:{functions:['完整背景及领取功能'],ordinaryTexts:['100'],artworkTexts:[]}}:{content:'完整背景及领取功能，普通文字100'})});
 const c=start.creation;if(generated)await generatedVisual({id:f.id,c,base,call,envelopes});await call(base+'/style-page-analysis',{creationId:c.id});const envelope=envelopes.at(-1),ctx=envelope.context;
 const result={projectId:f.id,pageId:c.pageId,creationId:c.id,styleVersionId:formal.id,inputDigest:ctx.inputDigest,rows:[{id:'C01',name:'背景',description:'完整背景，排除100普通文字',outputType:'单图',englishName:'background'},{id:'C02',name:'领取底板',description:'领取操作底板，排除100普通文字',outputType:'单图',englishName:'claim-panel'}],ordinaryTexts:[{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[],mappings:['C01','C02'].map(componentId=>({componentId,...(generated?{usage:'new'}:{usage:'reuse',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId}),assessment:'造型圆角；功能背景；固定内容无文字；颜色青绿暖金；材质木纹；状态普通；适用依据受控实际对照'})),layout:{evidence:'受控规划布局',images:[{componentId:'C01',sourceBBox:[0,0,500,250],placement:{x:0,y:0,width:500,height:250},z:0,evidence:'完整背景'},{componentId:'C02',sourceBBox:[100,100,400,230],placement:{x:100,y:100,width:300,height:130},z:1,evidence:'领取底板'}],texts:[{textIndex:0,placement:{x:150,y:140,width:100,height:30},style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:2,evidence:'独立数值'}]}};
 const response=await fetch(envelope.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${envelope.callback.token}`},body:JSON.stringify({requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'受控完整正式风格规划',source:{host:'controlled',interface:'test',responseId:envelope.requestId},result})});assert.equal(response.status,200);assert.equal((await response.json()).application.status,'applied');
 const storage=new Map(),page=await openEditorPage({origin,projectId:f.id,previewPng:png(),storage});t.after(()=>page.dispose());await [...page.$('#page-list').children].find(n=>n.dataset.pageId===c.pageId).onclick();await page.idle();await page.click('#reference-button');
 return {...f,formal,c,page,origin,server,call,base,envelopes,storage,result};
}

test('正式制作刷新后相同文字换了布局位置时，焦点回到当前范围审阅',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.id,nativeFocus:true});
 t.after(()=>page.dispose());
 await [...page.$('#page-list').children].find(n=>n.dataset.pageId===f.c.pageId).onclick();
 await page.idle();await page.click('#generation-button');
 const field=page.$('#continuous-text-dependency-0');
 field.focus();
 const creation=f.service.current(f.id).stylePages.creations.find(item=>item.id===f.c.id);
 const {digest,targetVersion,analysisInputDigest,requestId,listVersion=1,status,...value}=creation.plan;
 value.layout.texts[0].placement.x+=30;
 const revisedDigest=createHash('sha256').update(JSON.stringify(value)).digest('hex');
 assert.notEqual(revisedDigest,digest);
 creation.plan={...value,digest:revisedDigest,targetVersion,analysisInputDigest,requestId,listVersion:listVersion+1,status};
 await f.service.save(f.id);
 await page.poll();
 assert.notEqual(page.$('#continuous-text-dependency-0'),field);
 assert.equal(page.document.activeElement?.id,'continuous-coverage');
});

test('正式风格目标使用完整清单编辑器新增、修订、合并和普通文字，保存重开读取同一实际清单',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;
 for(const id of ['component-add','component-merge-selected','continuous-save','component-plan-table'])assert.ok(visible($('#'+id)),id+'在完整清单中可达');
 await page.click('#style-page-render-preview');await page.poll();assert.ok($('#component-source-map').querySelector('img'));
 $('#component-name-C01').value='修订背景';$('#component-name-C01').oninput();
 await page.click('#component-add');$('#component-name-C03').value='领取装饰';$('#component-name-C03').oninput();$('#component-description-C03').value='附属领取装饰，排除100普通文字';$('#component-description-C03').oninput();$('#component-outputType-C03').value='单图';$('#component-outputType-C03').oninput();
 $('#component-card-C01').querySelector('input').checked=false;await $('#component-card-C01').querySelector('input').onchange();await page.click('#component-merge-selected');
 $('#component-box-C01').value='10, 10, 490, 240';$('#component-box-C01').oninput();$('#component-includes-C01').value='修订背景实际主体';$('#component-includes-C01').oninput();$('#component-excludes-C01').value='100普通文字与领取底板';$('#component-excludes-C01').oninput();await page.click('#component-confirm-boundary-C01');$('#plan-ordinaryTexts-0-classification').value='fixed';$('#plan-ordinaryTexts-0-classification').oninput();await page.click('#continuous-save');assert.match($('#planning-status').textContent,/已保存/);
 const p=await f.call(f.base),actual=p.stylePages.creations.find(c=>c.id===f.c.id).plan;assert.deepEqual(actual.rows.map(r=>r.name),['修订背景','领取底板与领取装饰']);assert.equal(actual.ordinaryTexts[0].classification,'fixed');assert.deepEqual(actual.layout.images[0].sourceBBox,[10,10,490,240]);assert.equal(actual.observations[0].status,'observed');assert.equal(f.envelopes.length,1);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.id,storage:f.storage});t.after(()=>reopened.dispose());await reopened.click('#reference-button');assert.equal(reopened.$('#component-name-C01').value,'修订背景');assert.equal(reopened.$('#plan-ordinaryTexts-0-classification').value,'fixed');assert.equal(f.envelopes.length,1);
});

async function confirm(f){const {$}=f.page,prefix=f.c.mode==='restyle'?'restyle-page':'style-page';
 await f.page.click('#'+prefix+'-render-preview');await f.page.poll();
 if(f.c.mode==='restyle'){$('#restyle-input-functions-1-target').value='C01';$('#restyle-input-functions-1-evidence').value='背景与领取功能对应实际组件';$('#restyle-input-ordinaryTexts-1-target').value='0';$('#restyle-input-ordinaryTexts-1-evidence').value='原图100对应独立普通文字';$('#restyle-input-evidence').value='逐项核对原图功能和100文字';await f.page.click('#restyle-input-confirm-content');}
 $('#'+prefix+'-content-check').checked=true;$('#'+prefix+'-style-check').checked=true;$('#'+prefix+'-content-evidence').value='完整背景和领取功能及100独立文字已逐项核对';$('#'+prefix+'-style-evidence').value='已对照正式版青绿暖金木纹圆角造型';$('#'+prefix+'-evidence').value='用户明确确认当前完整预览和实际清单';await f.page.click('#'+prefix+'-confirm-visual');await f.page.click('#'+prefix+'-confirm-plan');const c=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id);assert.equal(c.planReview?.planDigest,c.plan.digest,$('#'+prefix+'-status').textContent);return c;
}

test('上传换风格完整清单保存失败保护原确认，修订后重新明确复用并按所选实际成员制作',async t=>{
 const f=await fixture(t,'restyle'),{page}=f,{$}=page,old=await confirm(f),approvals=structuredClone((await f.call(f.base)).referencePlanning.approvals);
 await page.click('#continuous-save');assert.equal((await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan.digest,old.plan.digest,'保存相同清单保持有效确认');$('#component-name-C01').value='换风格修订背景';$('#component-name-C01').oninput();const save=f.service.save.bind(f.service);f.service.save=async()=>{throw Error('受控保存失败');};await page.click('#continuous-save');f.service.save=save;assert.match($('#planning-status').textContent,/工程操作失败.*当前输入保留/);let c=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id);assert.equal(c.plan.digest,old.plan.digest);assert.deepEqual(c.planReview,old.planReview);assert.deepEqual(c.restyleReview,old.restyleReview);assert.equal($('#component-name-C01').value,'换风格修订背景');
 await page.click('#continuous-save');c=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id);assert.notEqual(c.plan.digest,old.plan.digest);for(const key of ['planReview','visualReview','restyleReview'])assert.equal(c[key],undefined);assert.equal(c.plan.mappings[0].usage,'unresolved');assert.deepEqual((await f.call(f.base)).referencePlanning.approvals,approvals);
 await page.click('#generation-button');assert.ok(visible($('#continuous-production-review')));assert.ok(visible($('#production-member-C01')));$('#continuous-reuse-version-C01').value=f.binding.versionId;$('#continuous-reuse-version-C01').oninput();$('#continuous-reuse-assessment-C01').value='造型：圆角；功能：背景；固定内容：无文字；颜色：青绿暖金；材质：木纹；状态：普通；适用依据：逐项对照修订内容与正式原图';await page.click('#continuous-reuse-save-C01');assert.match($('#planning-status').textContent,/0次新增调用/);
 await page.click('#reference-button');c=await confirm(f);assert.equal(c.plan.rows[0].name,'换风格修订背景');await page.click('#generation-button');$('#production-member-C02').checked=false;await $('#production-member-C02').onchange();await page.click('#continuous-create');const actual=await f.call(f.base),batch=actual.sceneAssembly.batches.find(b=>b.id===actual.stylePages.creations.find(c=>c.id===f.c.id).batchId);assert.deepEqual(batch?.members.map(m=>m.componentId),['C01'],$('#planning-status').textContent);assert.equal(batch.members[0].kind,'qualified-version');assert.equal(f.envelopes.length,1);assert.equal(actual.referencePlanning.versions.find(d=>d.digest===batch.listDigest).rows[0].name,'换风格修订背景');assert.deepEqual(actual.referencePlanning.approvals,approvals);
});


test('正式风格新增成员可沿已保存实际清单补充核验，旧确认和迟到结果受冻结摘要保护',async t=>{
 const f=await fixture(t),{page}=f,{$}=page;await page.click('#component-add');$('#component-name-C03').value='新增角饰';$('#component-name-C03').oninput();$('#component-description-C03').value='独立角饰，不含普通文字';$('#component-description-C03').oninput();$('#component-outputType-C03').value='单图';$('#component-outputType-C03').oninput();await page.click('#continuous-save');const saved=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan;
 assert.equal(saved.rows.length,3,$('#planning-status').textContent);$('#analysis-intent').value='recheck';$('#analysis-intent').onchange();await page.click('#continuous-adopt');assert.equal(f.envelopes.length,2,$('#planning-status').textContent);const e=f.envelopes.at(-1);assert.equal(e.context.previousDraft.digest,saved.digest);assert.equal(e.context.previousDraft.rows[2].name,'新增角饰');assert.equal((await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan.digest,saved.digest);
 const replacement={...f.result,inputDigest:e.context.inputDigest,rows:saved.rows,mappings:[...f.result.mappings,{componentId:'C03',usage:'new',assessment:'造型：角饰；功能：装饰；固定内容：无文字；颜色：青绿；材质：木纹；状态：普通；适用依据：当前实际新增独立成员'}],layout:{...f.result.layout,images:[...f.result.layout.images,{componentId:'C03',sourceBBox:[0,0,50,50],placement:{x:0,y:0,width:50,height:50},z:3,evidence:'源图左上角独立装饰'}]}};assert.equal((await planningCallback(e,replacement)).application.status,'applied');await page.poll();assert.equal($('#component-name-C03').value,'新增角饰');assert.equal((await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan.layout.images.length,3);
 $('#analysis-intent').value='recheck';$('#analysis-intent').onchange();await page.click('#continuous-adopt');const late=f.envelopes.at(-1);$('#component-name-C03').value='用户再次修订角饰';$('#component-name-C03').oninput();await page.click('#continuous-save');const latest=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan;const conflict=await planningCallback(late,{...replacement,inputDigest:late.context.inputDigest});assert.equal(conflict.application.status,'conflict');assert.equal((await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan.digest,latest.digest);
});

const hash=b=>createHash('sha256').update(b).digest('hex');
async function generatedVisual(f){
 let p=(await f.call(f.base+'/style-page-explore',{creationId:f.c.id,actor:'user',evidence:'受控一次视觉返回测试',scope:'当前正式风格目标整体视觉',maxCalls:1,stopCondition:'返回一份即停止'})).project;
 const approval=p.visualDrafts.approvals.at(-1),b=await f.call('/api/visual-codex/binding');await f.call('/api/visual-codex/requests',{requestId:randomUUID(),targetThreadId:b.targetThreadId,text:'受控整体视觉返回边界',context:{projectId:f.id,pageId:f.c.pageId,inputDigest:approval.inputDigest,approvalId:approval.id}},{'X-LayerScene-Session':b.sessionToken},202);
 const e=f.envelopes.at(-1),c=e.context,callback=(status,result)=>f.call('/api/visual-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控视觉返回',source:{host:'controlled',interface:'test',responseId:e.requestId}}:{})},{Authorization:'Bearer '+e.callback.token});
 await callback('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});const image=Buffer.from(png(),'base64'),raw=Buffer.from(JSON.stringify({png:image.toString('base64')}));await writeFile(c.storage.rawResultPath,raw,{flag:'wx'});assert.equal((await callback('completed',{projectId:f.id,pageId:f.c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(image)}})).application.status,'applied');
 p=await f.call(f.base);const candidate=p.visualDrafts.candidates.at(-1);await f.call(f.base+'/select-visual',{pageId:f.c.pageId,candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'受控实际返回原图确认'});await f.call(f.base+'/style-page-use-visual',{creationId:f.c.id});
}

test('正式风格新增成员使用共享逐件预算和停止设置，实际批准与所选成员一致',async t=>{
 const f=await fixture(t,'new-page',true),{page}=f,{$}=page;await confirm(f);await page.click('#generation-button');for(const id of ['continuous-member-budget-C01','continuous-member-budget-C02','continuous-stop'])assert.ok(visible($('#'+id)),id);$('#continuous-member-budget-C01').value='2';$('#continuous-member-budget-C01').oninput();$('#continuous-member-budget-C02').value='3';$('#continuous-member-budget-C02').oninput();$('#continuous-stop').value='当前两件合格即停，失败或未知核对原任务';$('#continuous-stop').oninput();const before=(await f.call(f.base)).referencePlanning.approvals.length,save=f.service.save.bind(f.service);f.service.save=async()=>{throw Error('受控制作保存失败');};await page.click('#continuous-create');f.service.save=save;assert.equal((await f.call(f.base)).referencePlanning.approvals.length,before,'制作保存失败不保留新批准');assert.equal($('#continuous-member-budget-C01').value,'2');await page.click('#continuous-create');const p=await f.call(f.base),c=p.stylePages.creations.find(c=>c.id===f.c.id),batch=p.sceneAssembly.batches.find(b=>b.id===c.batchId);assert.deepEqual(batch?.members.map(m=>[m.componentId,m.maxCalls]),[['C01',2],['C02',3]],$('#planning-status').textContent);assert.deepEqual(p.referencePlanning.approvals.at(-1).memberBudgets,[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:3}]);assert.equal(p.referencePlanning.approvals.at(-1).stopCondition,'当前两件合格即停，失败或未知核对原任务');await f.call(f.base+'/continuous-create',{pageId:f.c.pageId,listDigest:c.plan.digest,componentIds:['C01','C02'],maxCalls:5,memberBudgets:[{componentId:'C01',maxCalls:1},{componentId:'C02',maxCalls:4}],route:'transparent-first-v3',stopCondition:'当前两件合格即停，失败或未知核对原任务',actor:'user',purpose:'production'},{},409);assert.deepEqual((await f.call(f.base)).referencePlanning.approvals,p.referencePlanning.approvals);await exportControlledProject(t,f);
});

test('已确认本地制作回滚保留失败原记录，用户再次明确开始才按原逐件预算形成新草稿',async t=>{
 const f=await fixture(t,'new-page',true),{page}=f,{$}=page;await confirm(f);await page.click('#generation-button');
 for(const [id,value]of [['continuous-member-budget-C01','2'],['continuous-member-budget-C02','3'],['continuous-stop','两件各按原额度，合格即停止']]){$('#'+id).value=value;$('#'+id).oninput();}
 const before=structuredClone(f.service.current(f.id)),count=f.envelopes.length,save=f.service.save.bind(f.service);f.service.save=async()=>{throw Error('受控本地事务保存失败');};try{await page.click('#continuous-create');}finally{f.service.save=save;}
 const failed=(await f.call(f.base+'/pending-drafts')).drafts[0],original=await f.call(f.base+'/pending-drafts/'+failed.id);assert.equal(failed.stage,'rejected');assert.equal(original.draft.requestRefs.length,0);assert.ok(failed.intent);assert.deepEqual(f.service.current(f.id).referencePlanning.approvals,before.referencePlanning.approvals);assert.equal(f.envelopes.length,count);assert.equal($('#component-generation').hidden,false);assert.match($('#planning-status').textContent,/本地准备失败.*尚未派发/);
 await page.click('#continuous-create');const p=await f.call(f.base),creation=p.stylePages.creations.find(c=>c.id===f.c.id),batch=p.sceneAssembly.batches.find(b=>b.id===creation.batchId);assert.deepEqual(batch.members.map(m=>[m.componentId,m.maxCalls]),[['C01',2],['C02',3]]);assert.equal(p.referencePlanning.approvals.at(-1).stopCondition,'两件各按原额度，合格即停止');
 const records=(await f.call(f.base+'/pending-drafts')).drafts,retry=records.find(d=>d.id!==failed.id);assert.equal(records.length,2);assert.equal(retry.stage,'submitted');assert.deepEqual(retry.operation,failed.operation);assert.notEqual(retry.requestId,failed.requestId);const remembered=await f.call(f.base+'/pending-drafts/'+failed.id);assert.equal(remembered.draft.stage,'rejected');assert.deepEqual(remembered.draft.intent,failed.intent);assert.equal(remembered.request.status,'rejected');const sent=f.envelopes.length;
 assert.equal((await f.call(f.base+'/pending-drafts/'+failed.id+'/submit',{confirmed:true})).reused,true);assert.equal(f.envelopes.length,sent);
});

async function saveProductionRecoveryDraft(f,id,input,reviewOptions){
 const state=await f.call(f.base+'/continuous-state/'+f.c.pageId);
 const expectedScope={members:state.scope.members.filter(member=>input.componentIds.includes(member.componentId)),
  blockedComponentIds:state.scope.blockedComponentIds.filter(id=>input.componentIds.includes(id)),
  newComponentIds:state.scope.newComponentIds.filter(id=>input.componentIds.includes(id))};
 const frozenInput={...input,expectedPageDigest:state.pageDigest,expectedScope,productionReview:fixtureProductionReview(state.draft,reviewOptions)};
 await f.call(f.base+'/pending-drafts',{id,role:'editing',operation:{path:f.base+'/continuous-create',input:frozenInput}});
 return frozenInput;
}

test('恢复浮层本地回滚后回到原制作表单，旧开始入口失效且再次明确开始形成新草稿',async t=>{
 const f=await fixture(t,'new-page',true),confirmed=await confirm(f);
 const input={pageId:f.c.pageId,listDigest:confirmed.plan.digest,componentIds:['C02'],maxCalls:3,memberBudgets:[{componentId:'C02',maxCalls:3}],route:'transparent-first-v3',stopCondition:'原领取底板合格即停止',actor:'user',purpose:'production'},base=f.base+'/pending-drafts';
 const frozenInput=await saveProductionRecoveryDraft(f,'restored-local-rejection',input,{coverage:'partial',componentId:'C02'});
 const page=await openEditorPage({origin:f.origin,projectId:f.id,previewPng:png(),nativeFocus:true}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#conversation-button');await page.click('#pending-draft-continue-restored-local-rejection');await page.click('#pending-draft-review-restored-local-rejection');
 const start=$('#pending-draft-start-restored-local-rejection'),count=f.envelopes.length,save=f.service.save.bind(f.service);
 let saveAttempted=false;
 f.service.save=async()=>{saveAttempted=true;throw Error('受控恢复浮层本地保存失败');};
 try{await page.click('#pending-draft-start-restored-local-rejection');}finally{f.service.save=save;}
 const failed=(await f.call(base+'/restored-local-rejection')).draft;
 assert.equal(failed.stage,'rejected');
 assert.deepEqual(failed.operation.input,frozenInput);
 assert.equal(saveAttempted,true);
 assert.ok(visible($('#notice')));
 assert.match($('#notice').textContent,/本地准备失败.*尚未派发.*工程操作失败/);
 assert.equal($('#pending-draft-restored').hidden,true);
 assert.equal($('#pending-draft-start-restored-local-rejection'),null);
 assert.ok(visible($('#component-generation')));
 assert.equal($('#production-member-C01').checked,false);
 assert.equal($('#production-member-C02').checked,true);
 assert.equal($('#continuous-member-budget-C02').value,'3');
 assert.equal($('#continuous-budget').value,'3');
 assert.equal($('#continuous-stop').value,frozenInput.stopCondition);
 assert.equal($('#continuous-coverage').value,'partial');
 assert.equal($('#continuous-text-dependency-0').value,'C02');
 assert.equal($('#continuous-preserve-layout').value,frozenInput.productionReview.preservation.layout);
 assert.equal(page.document.activeElement,$('#continuous-create'));
 assert.match($('#pending-drafts-status').textContent,/本地准备失败.*尚未派发/);
 assert.doesNotMatch($('#notice').textContent,/原操作已提交/);
 assert.equal(f.envelopes.length,count);
 await start.onclick();await page.idle();
 assert.doesNotMatch($('#notice').textContent,/原操作已提交/);
 assert.equal(f.envelopes.length,count);
 await page.click('#continuous-create');
 const records=(await f.call(base)).drafts,retry=records.find(d=>d.id!==failed.id),p=await f.call(f.base),batch=p.sceneAssembly.batches.find(b=>b.id===p.stylePages.creations.find(c=>c.id===f.c.id).batchId);
 assert.equal(records.length,2);
 assert.equal(retry.stage,'submitted');
 assert.deepEqual(retry.operation.input,frozenInput);
 assert.deepEqual(batch.members.map(m=>[m.componentId,m.maxCalls]),[['C02',3]]);
 assert.deepEqual((await f.call(base+'/'+failed.id)).draft.intent,failed.intent);
 await page.click('#experience-button');
 assert.ok(visible($('#production-experience')));
 await page.click('#experience-back');
 assert.ok(visible($('#component-generation')));
 assert.doesNotMatch($('#planning-status').textContent,/原制作草稿.*已变化/);
 assert.match($('#continuous-scope').textContent,/C02.*沿用原批准/);
});

test('恢复浮层遇到已持久拒绝的原记录只核对未派发结果，重开也不显示提交成功',async t=>{
 const f=await fixture(t,'new-page',true),{page}=f,{$}=page;await confirm(f);const input={pageId:f.c.pageId,listDigest:f.service.current(f.id).stylePages.creations.find(c=>c.id===f.c.id).plan.digest,componentIds:['C01','C02'],maxCalls:4,route:'transparent-first-v3',stopCondition:'原两件合格即停止',actor:'user',purpose:'production'},base=f.base+'/pending-drafts',id='reopened-local-rejection';
 await saveProductionRecoveryDraft(f,id,input);
 await page.click('#conversation-button');await page.click('#pending-draft-continue-'+id);await page.click('#pending-draft-review-'+id);
 assert.equal($('#continuous-coverage').value,'full');
 assert.equal($('#continuous-member-budget-C01').value,'3');
 assert.equal($('#continuous-member-budget-C02').value,'1');
 const checked=await f.call(base+'/'+id),count=f.envelopes.length,save=f.service.save.bind(f.service);
 let rejected,saveAttempted=false;
 f.service.save=async()=>{saveAttempted=true;throw Error('另一标签的受控本地回滚');};
 try{rejected=await f.call(base+'/'+id+'/submit',{confirmed:true,revision:checked.draft.revision});}finally{f.service.save=save;}
 assert.equal(saveAttempted,true);
 assert.equal(rejected.draft.stage,'rejected');
 const response=page.delayNextResponse({path:base+'/'+id+'/submit'}),starting=page.click('#pending-draft-start-'+id);
 await response.arrived;
 try{$('#continuous-stop').focus();}finally{response.release();}
 await starting;
 assert.ok(visible($('#notice')));
 assert.match($('#notice').textContent,/本地准备失败.*尚未派发.*工程操作失败/);
 assert.equal($('#pending-draft-restored').hidden,true);
 assert.ok(visible($('#component-generation')));
 assert.equal(page.document.activeElement,$('#continuous-stop'));
 assert.doesNotMatch($('#notice').textContent,/原操作已提交/);
 assert.match($('#pending-drafts-status').textContent,/本地准备失败.*尚未派发/);
 assert.equal(f.envelopes.length,count);
 const reopened=await openEditorPage({origin:f.origin,projectId:f.id,previewPng:png(),storage:f.storage});t.after(()=>reopened.dispose());await reopened.click('#conversation-button');await reopened.click('#pending-draft-check-'+id);assert.equal(reopened.$('#pending-draft-restored').hidden,true);assert.equal(reopened.$('#pending-draft-continue-'+id),null);assert.match(reopened.$('#pending-drafts-status').textContent,/本地准备失败.*业务尚未派发/);assert.doesNotMatch(reopened.$('#notice').textContent,/原操作已提交/);const persisted=await f.call(base+'/'+id);assert.equal(persisted.draft.stage,'rejected');assert.equal(persisted.request.status,'rejected');assert.equal((await f.call(base+'/'+id+'/submit',{confirmed:true})).reused,true);assert.equal(f.envelopes.length,count);
});

test('恢复制作草稿时当前清单已修订，当前表单要求重新审阅且旧入口不能开始',async t=>{
 const f=await fixture(t,'new-page',true),{page}=f,{$}=page,confirmed=await confirm(f),id='old-list-production';
 const input={pageId:f.c.pageId,listDigest:confirmed.plan.digest,componentIds:['C02'],maxCalls:3,memberBudgets:[{componentId:'C02',maxCalls:3}],route:'transparent-first-v3',stopCondition:'仅原清单领取底板合格即停止',actor:'user',purpose:'production'};
 const frozen=await saveProductionRecoveryDraft(f,id,input,{coverage:'partial',componentId:'C02'});
 const draftPath=f.base+'/pending-drafts/'+id,{draft:original}=await f.call(draftPath);
 const historicalId='pre-upgrade-formal-production',historicalPath=f.base+'/pending-drafts/'+historicalId;
 const {listDigest,expectedPageDigest,expectedScope,...historicalInput}=frozen;
 await f.call(f.base+'/pending-drafts',{id:historicalId,role:'editing',operation:{path:f.base+'/continuous-create',input:historicalInput}});
 const historicalFile=join(f.service.directory(f.id),'.pending-drafts',historicalId+'.json');
 const oldRecord=JSON.parse(await readFile(historicalFile,'utf8'));
 delete oldRecord.sourceBasis.formalProductionListDigest;
 await writeFile(historicalFile,JSON.stringify(oldRecord));
 const {draft:historical}=await f.call(historicalPath);
 assert.equal(historical.operation.input.listDigest,undefined);
 assert.equal(historical.sourceBasis.formalProductionListDigest,undefined);
 $('#component-name-C02').value='新清单领取底板';$('#component-name-C02').oninput();
 await page.click('#continuous-save');
 const updated=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan;
 assert.notEqual(updated.digest,input.listDigest);
 const count=f.envelopes.length;
 for(const confirm of [false,true]){
  const reviewed=await f.call(draftPath+'/review',{confirmed:confirm});
  assert.equal(reviewed.canStart,false);
  assert.match(reviewed.changes.join(' '),/原制作草稿.*已变化.*重新审阅/);
  assert.deepEqual({...reviewed.draft,requestRefs:[]},original);
  const old=await f.call(historicalPath+'/review',{confirmed:confirm});
  assert.equal(old.canStart,false);
  assert.match(old.changes.join(' '),/旧制作草稿.*清单依据.*重新审阅/);
  assert.deepEqual({...old.draft,requestRefs:[]},historical);
 }
 assert.deepEqual((await f.call(historicalPath)).draft,historical);
 await page.click('#conversation-button');
 await page.click('#pending-draft-continue-'+id);
 await page.click('#pending-draft-review-'+id);
 assert.ok(visible($('#component-generation')));
 assert.match($('#planning-status').textContent,/原制作草稿.*已变化.*重新审阅/);
 assert.equal($('#pending-draft-restored').hidden,true);
 assert.equal($('#pending-draft-start-'+id),null);
 assert.notEqual($('#continuous-stop').value,input.stopCondition);
 const {draft}=await f.call(draftPath);
 assert.deepEqual(draft,original);
 assert.deepEqual(draft.operation.input,frozen);
 assert.equal(draft.requestId,undefined);
 assert.equal(f.envelopes.length,count);
});

test('制作恢复浮层打开后另一标签修订清单，开始前保护原草稿和提交资格',async t=>{
 const f=await fixture(t,'new-page',true),confirmed=await confirm(f),id='late-list-production';
 const input={pageId:f.c.pageId,listDigest:confirmed.plan.digest,componentIds:['C02'],maxCalls:3,memberBudgets:[{componentId:'C02',maxCalls:3}],route:'transparent-first-v3',stopCondition:'仅原领取底板合格即停止',actor:'user',purpose:'production'};
 const frozen=await saveProductionRecoveryDraft(f,id,input,{coverage:'partial',componentId:'C02'}),draftPath=f.base+'/pending-drafts/'+id;
 const legacyId='late-list-legacy-production',legacyPath=f.base+'/pending-drafts/'+legacyId;
 const {listDigest:ignoredDigest,...legacyInput}=frozen;
 await f.call(f.base+'/pending-drafts',{id:legacyId,role:'editing',operation:{path:f.base+'/continuous-create',input:legacyInput}});
 const {draft:legacyReviewed}=await f.call(legacyPath+'/review',{confirmed:true});
 const page=await openEditorPage({origin:f.origin,projectId:f.id,previewPng:png(),nativeFocus:true}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#conversation-button');
 await page.click('#pending-draft-continue-'+id);
 await page.click('#pending-draft-review-'+id);
 assert.equal($('#pending-draft-restored').hidden,false);
 const {draft:reviewed}=await f.call(draftPath),count=f.envelopes.length;
 f.page.$('#component-name-C01').value='另一标签已修订背景';
 f.page.$('#component-name-C01').oninput();
 await f.page.click('#continuous-save');
 const updated=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id).plan;
 assert.notEqual(updated.digest,input.listDigest);
 const response=page.delayNextResponse({path:draftPath+'/submit'}),starting=page.click('#pending-draft-start-'+id);
 await response.arrived;
 try{$('#pending-draft-return').focus();}finally{response.release();}
 await starting;
 const {draft,request}=await f.call(draftPath);
 assert.equal(reviewed.stage,'ready');
 assert.deepEqual(draft,reviewed);
 assert.equal(draft.intent,undefined);
 assert.equal(request,null);
 assert.deepEqual(draft.operation.input,frozen);
 assert.equal(f.envelopes.length,count);
 assert.match($('#notice').textContent,/原制作草稿.*已变化.*重新审阅/);
 assert.equal($('#pending-draft-restored').hidden,true);
 assert.equal($('#pending-draft-start-'+id),null);
 assert.equal(page.document.activeElement,$('#continuous-create'));
 const legacyStart=await f.call(legacyPath+'/submit',{confirmed:true,revision:legacyReviewed.revision},{},409);
 assert.match(legacyStart.error,/制作清单已变化.*重新审阅/);
 const legacy=await f.call(legacyPath);
 assert.equal(legacy.draft.stage,'ready');
 assert.deepEqual(legacy.draft.operation.input,legacyInput);
 assert.equal(legacy.draft.requestId,undefined);
 assert.equal(legacy.draft.intent,undefined);
 assert.equal(f.envelopes.length,count);
 const prepare=await f.call(draftPath+'/prepare-start',{confirmed:true,revision:reviewed.revision},{},409);
 assert.match(prepare.error,/原制作草稿.*已变化.*重新审阅/);
 assert.deepEqual((await f.call(draftPath)).draft,reviewed);
 assert.equal(f.envelopes.length,count);
 await confirm(f);
 await page.poll();
 $('#production-member-C01').checked=false;$('#production-member-C01').onchange();
 await page.click('#continuous-create');
 const {drafts}=await f.call(f.base+'/pending-drafts'),newDraft=drafts.find(d=>d.id!==id&&d.id!==legacyId);
 assert.equal(newDraft?.stage,'submitted',$('#planning-status').textContent);
 assert.equal(newDraft.operation.input.listDigest,updated.digest);
 assert.deepEqual(newDraft.operation.input.componentIds,['C02']);
 assert.deepEqual((await f.call(draftPath)).draft,reviewed);
});

test('旧格式制作草稿登记后切换清单，正式制作仍按登记的原清单核对',async t=>{
 const f=await fixture(t,'new-page',true),confirmed=await confirm(f),id='legacy-frozen-dispatch';
 const state=await f.call(f.base+'/continuous-state/'+f.c.pageId);
 const input={pageId:f.c.pageId,componentIds:['C02'],maxCalls:2,memberBudgets:[{componentId:'C02',maxCalls:2}],route:'transparent-first-v3',stopCondition:'原领取底板合格即停止',actor:'user',purpose:'production',productionReview:fixtureProductionReview(state.draft,{coverage:'partial',componentId:'C02'})};
 const path=f.base+'/pending-drafts/'+id,operation={path:f.base+'/continuous-create',input};
 await f.call(f.base+'/pending-drafts',{id,role:'editing',operation});
 const page=await openEditorPage({origin:f.origin,projectId:f.id,previewPng:png(),nativeFocus:true}),{$}=page;
 t.after(()=>page.dispose());
 await page.click('#conversation-button');
 await page.click('#pending-draft-continue-'+id);
 await page.click('#pending-draft-review-'+id);
 const {draft:reviewed}=await f.call(path);
 assert.equal(reviewed.sourceBasis.formalProductionListDigest,confirmed.plan.digest);
 assert.equal($('#pending-draft-restored').hidden,false);
 let reachDispatch,releaseDispatch;
 const reached=new Promise(resolve=>{reachDispatch=resolve;}),released=new Promise(resolve=>{releaseDispatch=resolve;});
 const handler=f.server.listeners('request')[0];
 f.server.off('request',handler);
 f.server.on('request',(req,res)=>{
  if(req.method==='POST'&&req.url===operation.path){reachDispatch();return released.then(()=>handler(req,res));}
  return handler(req,res);
 });
 const count=f.envelopes.length,response=page.delayNextResponse({path:path+'/submit'}),starting=page.click('#pending-draft-start-'+id);
 let budgetBefore,editing,releaseEdit,originalCandidateOperation;
 try{
  await Promise.race([reached,starting.then(()=>assert.fail('等待正式制作请求时提交已返回'))]);
  budgetBefore=$('#continuous-member-budget-C02');
  budgetBefore.focus();
  let markEditHeld,markProductionQueued;
  const editHeld=new Promise(resolve=>{markEditHeld=resolve;}),editRelease=new Promise(resolve=>{releaseEdit=resolve;});
  const productionQueued=new Promise(resolve=>{markProductionQueued=resolve;});
  originalCandidateOperation=f.service.candidateOperation;
  let first=true;
  f.service.candidateOperation=function(projectId,action){
   if(first){
    first=false;
    return originalCandidateOperation.call(this,projectId,async()=>{markEditHeld();await editRelease;return action();});
   }
   const queued=originalCandidateOperation.call(this,projectId,action);
   markProductionQueued();
   return queued;
  };
  f.page.$('#component-name-C01').value='登记后修订背景';
  f.page.$('#component-name-C01').oninput();
  editing=f.page.click('#continuous-save');
  await Promise.race([editHeld,editing.then(()=>assert.fail('等待清单保存持锁时编辑已返回'))]);
  releaseDispatch();
  await Promise.race([productionQueued,starting.then(()=>assert.fail('等待制作排队时提交已返回'))]);
 }finally{
  if(originalCandidateOperation)f.service.candidateOperation=originalCandidateOperation;
  releaseDispatch();releaseEdit?.();
 }
 await editing;
 let budgetAfterPoll,focusAfterPoll;
 try{
  await response.arrived;
  await page.advanceTimers(1500);
  budgetAfterPoll=$('#continuous-member-budget-C02');
  focusAfterPoll=page.document.activeElement;
 }finally{response.release();}
 await starting;
 const {draft:rejected}=await f.call(path);
 assert.equal(rejected.stage,'rejected');
 assert.match(rejected.message,/正式风格清单已修订.*重新审阅/);
 assert.match(rejected.draftChanges?.join(' ')??'',/正式风格清单已修订.*重新审阅/);
 assert.deepEqual(rejected.operation,operation);
 assert.deepEqual(rejected.sourceBasis,reviewed.sourceBasis);
 assert.ok(rejected.intent);
 const current=(await f.call(f.base)).stylePages.creations.find(c=>c.id===f.c.id);
 assert.equal(current.batchId,undefined);
 assert.equal(f.envelopes.length,count);
 assert.match($('#notice').textContent,/尚未派发.*正式风格清单已修订/);
 assert.equal(budgetBefore.isConnected,false);
 assert.notEqual(budgetAfterPoll,budgetBefore);
 assert.equal(focusAfterPoll,budgetAfterPoll);
 assert.equal(page.document.activeElement,$('#continuous-member-budget-C02'));
 assert.equal($('#pending-draft-restored').hidden,true);
 const updated=await confirm(f);
 assert.notEqual(updated.plan.digest,confirmed.plan.digest);
 await page.poll();
 $('#production-member-C01').checked=false;$('#production-member-C01').onchange();
 await page.click('#continuous-create');
 const {drafts}=await f.call(f.base+'/pending-drafts'),next=drafts.find(d=>d.id!==id);
 assert.equal(next?.stage,'submitted',$('#planning-status').textContent);
 assert.equal(next.operation.input.listDigest,updated.plan.digest);
 assert.deepEqual((await f.call(path)).draft.intent,rejected.intent);
});

async function planningCallback(e,result){const response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控实际清单回写',source:{host:'controlled',interface:'authenticated HTTP callback',responseId:e.requestId},result})});assert.equal(response.status,200);return response.json();}

test('制作轮询遇到同编号的组件已修订，焦点回到当前范围审阅',async t=>{
 const f=await fixture(t,'new-page',true);await confirm(f);
 const page=await openEditorPage({origin:f.origin,projectId:f.id,previewPng:png(),nativeFocus:true}),{$}=page;
 t.after(()=>page.dispose());
 await [...$('#page-list').children].find(node=>node.dataset.pageId===f.c.pageId).onclick();
 await page.click('#generation-button');
 const original=$('#production-member-C02');
 original.focus();
 f.page.$('#component-name-C02').value='重新修订的领取底板';
 f.page.$('#component-name-C02').oninput();
 await f.page.click('#continuous-save');
 await page.poll();
 assert.equal(original.isConnected,false);
 assert.equal(page.document.activeElement?.id,'continuous-coverage');
});

test('制作已登记且排队时删除冻结目标页，原请求明确未派发',async t=>{
 const f=await fixture(t,'new-page',true),confirmed=await confirm(f),id='deleted-while-production-queued';
 const input={pageId:f.c.pageId,listDigest:confirmed.plan.digest,componentIds:['C02'],maxCalls:2,memberBudgets:[{componentId:'C02',maxCalls:2}],route:'transparent-first-v3',stopCondition:'原领取底板合格即停止',actor:'user',purpose:'production'};
 const frozen=await saveProductionRecoveryDraft(f,id,input,{coverage:'partial',componentId:'C02'}),draftPath=f.base+'/pending-drafts/'+id,productionPath=f.base+'/continuous-create';
 const {draft:reviewed}=await f.call(draftPath+'/review',{confirmed:true});
 let reachedDispatch,releaseDispatch,reachedDeletion,releaseDeletion,reachedQueue;
 const dispatchArrived=new Promise(resolve=>{reachedDispatch=resolve;}),dispatchGate=new Promise(resolve=>{releaseDispatch=resolve;});
 const deletionHeld=new Promise(resolve=>{reachedDeletion=resolve;}),deletionGate=new Promise(resolve=>{releaseDeletion=resolve;});
 const queued=new Promise(resolve=>{reachedQueue=resolve;});
 const handler=f.server.listeners('request')[0];
 f.server.off('request',handler);
 f.server.on('request',(req,res)=>{
  if(req.method==='POST'&&req.url===productionPath){reachedDispatch();return dispatchGate.then(()=>handler(req,res));}
  return handler(req,res);
 });
 const before=await f.call(f.base),count=f.envelopes.length,starting=f.call(draftPath+'/submit',{confirmed:true,revision:reviewed.revision});
 const candidateOperation=f.service.candidateOperation;
 let deletion;
 try{
  await Promise.race([dispatchArrived,starting.then(()=>assert.fail('制作请求尚未排队就返回'))]);
  let first=true;
  f.service.candidateOperation=function(projectId,action){
   if(first){
    first=false;
    return candidateOperation.call(this,projectId,async()=>{reachedDeletion();await deletionGate;return action();});
   }
   const result=candidateOperation.call(this,projectId,action);
   reachedQueue();return result;
  };
  deletion=f.call(f.base+'/delete-page',{operationId:'delete-before-production',pageId:f.c.pageId,revision:before.revision});
  await Promise.race([deletionHeld,deletion.then(()=>assert.fail('删除页面尚未持锁就返回'))]);
  releaseDispatch();
  await Promise.race([queued,starting.then(()=>assert.fail('制作请求尚未进入工程锁就返回'))]);
 }finally{
  f.service.candidateOperation=candidateOperation;
  releaseDispatch();releaseDeletion();
 }
 const removed=await deletion;
 assert.ok(removed.deletedPages.some(record=>record.page.id===f.c.pageId));
 const result=await starting;
 assert.equal(result.draft.stage,'rejected');
 assert.equal(result.notDispatched,true);
 assert.match(result.draft.draftChanges?.join(' ')??'',/目标页面已删除.*重新审阅/);
 assert.deepEqual(result.draft.operation.input,frozen);
 assert.deepEqual(result.draft.sourceBasis,reviewed.sourceBasis);
 const again=await f.call(draftPath+'/submit',{confirmed:true,revision:reviewed.revision});
 assert.equal(again.reused,true);
 assert.deepEqual(again.draft.intent,result.draft.intent);
 assert.deepEqual(again.draft.requestRefs,[]);
 const current=await f.call(f.base);
 assert.deepEqual(current.referencePlanning.approvals,before.referencePlanning.approvals);
 assert.deepEqual(current.sceneAssembly.batches,before.sceneAssembly.batches);
 assert.equal(f.envelopes.length,count);
});

async function exportControlledProject(t,f){
 const refs=await f.call(f.base+'/references',{name:'换风格原图.png',role:'structure',png:f.png.toString('base64'),pageId:f.pageId}),structure=refs.referencePlanning.references.at(-1),start=await f.call(f.base+'/restyle-page-start',{operationId:'backup-restyle',sourcePageId:f.pageId,name:'上传换风格完整清单',width:500,height:250,styleVersionId:f.formal.id,instructions:'保持上传图功能组织并沿用正式配色造型材质',structureReferenceId:structure.id,restyleContent:{functions:['完整背景及领取功能'],ordinaryTexts:['100'],artworkTexts:[]}}),c=start.creation;
 await f.call(f.base+'/style-page-analysis',{creationId:c.id});const e=f.envelopes.at(-1),result={...structuredClone(f.result),pageId:c.pageId,creationId:c.id,inputDigest:e.context.inputDigest,mappings:['C01','C02'].map(componentId=>({componentId,usage:'reuse',sourceComponentId:f.binding.componentId,versionId:f.binding.versionId,assessment:'造型：圆角；功能：背景和领取底板；固定内容：无文字；颜色：青绿暖金；材质：木纹；状态：普通；适用依据：逐项实际核对'}))};assert.equal((await planningCallback(e,result)).application.status,'applied');
 const page=await openEditorPage({origin:f.origin,projectId:f.id,previewPng:png()});t.after(()=>page.dispose());await [...page.$('#page-list').children].find(n=>n.dataset.pageId===c.pageId).onclick();await page.idle();await page.click('#reference-button');const target={...f,c,page};await confirm(target);page.$('#component-name-C01').value='上传换风格修订背景';page.$('#component-name-C01').oninput();await page.click('#continuous-save');await page.click('#generation-button');page.$('#continuous-reuse-version-C01').value=f.binding.versionId;page.$('#continuous-reuse-version-C01').oninput();page.$('#continuous-reuse-assessment-C01').value='造型：圆角；功能：修订背景；固定内容：无；颜色：青绿暖金；材质：木纹；状态：普通；适用依据：明确核对当前原图和正式版本';await page.click('#continuous-reuse-save-C01');await page.click('#reference-button');await confirm(target);await page.click('#generation-button');await page.click('#continuous-create');
 const p=await f.call(f.base);assert.equal(p.stylePages.creations.length,2);assert.ok(p.stylePages.creations.every(c=>c.plan.rows.length===2&&c.batchId));const archive=await f.call(f.base+'/backup',{});assert.ok(archive.files.length>0);assert.equal(JSON.parse(Buffer.from(archive.files.find(f=>f.path==='project.json').base64,'base64')).stylePages.creations.length,2);const restored=await f.call('/api/project-import',{archive},{},201);assert.notEqual(restored.project.id,f.id);assert.equal(restored.project.stylePages.creations.length,2);assert.equal(restored.project.stylePages.creations.find(v=>v.mode==='restyle').plan.rows[0].name,'上传换风格修订背景');await writeFile(join(f.root,'controlled-style-editing-backup.json'),JSON.stringify(archive,null,2)+'\n');
}
