import { comparisonReview } from '../../test-support/visual-review.js';
import {deflateSync} from 'node:zlib';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,rename,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {createVisualDrafts} from '../../src/editor/visual-drafts.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const checks=['subject','geometry','appearance','details','exclusions','completion','effects'];

async function fixture(t){
 const root=await mkdtemp(join(process.cwd(),'.scratch','ls-experience-'));let service=new ProjectService(root);
 const project=await service.create({name:'经验公开业务验收',width:512,height:512});let server,origin,token;const submissions=[];
 async function start(){({server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){submissions.push(e);return {};}}}})));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 async function close(){server.closeAllConnections();await new Promise(r=>server.close(r));}
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 const f={root,project,submissions,get service(){return service;},get origin(){return origin;},get token(){return token;},async restart(){await close();service=new ProjectService(root);await service.open(project.id);await start();},async request(action,body){const response=await fetch(`${origin}/api/projects/${project.id}/production-experience${action?'/'+action:''}`,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};}};
 return f;
}

function fixturePng(transparent=false){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const name=Buffer.from(type),body=Buffer.concat([name,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(16);header.writeUInt32BE(16,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(16*(16*4+1));for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=y*65+1+x*4,inside=x>=4&&x<12&&y>=4&&y<12;pixels[i]=pixels[i+1]=pixels[i+2]=inside?255:0;pixels[i+3]=inside||!transparent?255:0;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

// 受控外部图片返回；仍由真实应用服务和随附工作流保存、审核与登记交付。
async function production(f,{requestId='sample',rejectFirst=false,editableText=false,sourcePng,reference,afterPrepared,effectsKind='none'}={}){
 const planning=createReferencePlanning(f.service);let png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=reference?null:await planning.upload(f.project.id,{name:'source.png',role:'structure',png:(sourcePng??png).toString('base64')}),ref=reference??uploaded.referencePlanning.references.at(-1);
 const {context}=await planning.hooks.prepareRequest({text:'受控组件清单',context:{projectId:f.project.id,pageId:f.project.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:f.project.id,pageId:f.project.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板，排除普通文字领取',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:editableText?[{content:'领取',classification:'fixed',owner:'独立文字层'}]:[],artworkTexts:[],completions:[],ambiguities:[]}});
 await planning.approve(f.project.id,{digest:planning.state(f.project.id).draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:rejectFirst?3:1,stopCondition:'合格即停或预算耗尽即停',actor:'user',purpose:'production'});
 const gen=createComponentGeneration(f.service),input={requestId,text:'受控制作奖励底板',context:{projectId:f.project.id,pageId:f.project.pages[0].id,approvalId:planning.state(f.project.id).approvals.at(-1).id,componentId:'C01',maxCalls:rejectFirst?3:1}},record={...input,...await gen.hooks.prepareRequest(input)};let n=0;
 await afterPrepared?.(record.context);
 const op=(operation,args={})=>gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`${requestId}-${++n}`,operation,arguments:args}});
 const localReference=(await op('reference',{box:[0,0,ref.width,ref.height]})).authority;
 const initialized=await op('initialize',{identity:{...localReference,observation:{status:'observed',location:'受控夹具完整底板',reference_sha256:localReference.reference_sha256},visual_spec:Object.fromEntries(checks.map(key=>[key,key==='exclusions'?'排除普通文字领取和周围其他图形':'受控夹具具体结构外观事实'])),effects_kind:effectsKind},fallback:{background:'black',reason:'受控浅色边缘在黑底可辨'}});
 const review=phase=>({schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控外部审核，不代表真实图片质量',candidate_sha256:hash(png),identity_sha256:initialized.authority.identity_sha256,checks:Object.fromEntries(checks.map(key=>[key,{status:'pass',observed:'受控夹具符合具体结构预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(key=>[key,{status:'pass',observed:'受控夹具边缘与深浅底预期'}]))},output:{mode:phase==='solid'?'单图':'透明PNG',status:'pass',details:'受控结果用于本地协议，不代表真实生成质量'}});
 const save=async work=>{const raw={image_url:`data:image/png;base64,${png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(JSON.stringify(raw)),expected_image_sha256:hash(png),forwarded:true});};
 let work=(await op('advance',{ready:{executor:requestId+'-direct',storage_verified:true}})).work;const firstPrompt=work.toolArguments.prompt;await save(work);
 if(rejectFirst){await op('reject-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,candidate_sha256:hash(png),reason:'受控边框缺失',review:{content_status:'fail',details:'受控原候选右侧边框不完整'}});work=(await op('advance',{ready:{executor:requestId+'-solid',storage_verified:true}})).work;png=fixturePng();await save(work);await op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:review(work.phase)});work=(await op('advance',{ready:{executor:requestId+'-alpha',storage_verified:true,fork_turns:'none',fresh:true}})).work;png=fixturePng(true);await save(work);}
 const committed=await op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:review(work.phase)});assert.equal(committed.status,'delivered',JSON.stringify(committed));
 const done=await gen.hooks.completeRequest(record,{result:{taskId:record.context.id}});return {taskId:record.context.id,versionId:done.binding.versionId,firstPrompt};
}

test('正常结果反馈形成待验证候选，来源自动关联任务、产物、审核，重开及重复提交保持同一记录',async t=>{
 const f=await fixture(t),result=await production(f);
 const input={operationId:'normal-feedback',taskId:result.taskId,feedback:'整体边缘清晰，后续仍需检查小尺寸显示',improvement:'对底板边缘同时检查深浅底',boundary:'透明PNG的完整底板',scope:'component'};
 const unauthorized=await fetch(`${f.origin}/api/projects/${f.project.id}/production-experience`);assert.equal(unauthorized.status,403);
 assert.equal((await f.request('feedback',{...input,taskId:'another-project-task'})).status,409);
 const file=join(f.root,f.project.id,'project.json'),held=file+'.held';await rename(file,held);await mkdir(file);
 try{assert.equal((await f.request('feedback',input)).status,500);assert.equal((await f.request('')).body.experiences.length,0);}finally{await rm(file,{recursive:true});await rename(held,file);}
 const created=await f.request('feedback',input);assert.equal(created.status,200);
 const experience=created.body.experience;assert.equal(experience.versions[0].status,'pending');assert.equal(experience.versions[0].source.taskId,result.taskId);assert.equal(experience.versions[0].source.versionId,result.versionId);assert.ok(experience.versions[0].source.reviews.length);assert.equal(experience.versions[0].problem,null);
 await f.restart();assert.equal((await f.request('feedback',input)).body.experience.id,experience.id);
 const listed=await f.request('');assert.equal(listed.status,200);assert.equal(listed.body.experiences.length,1);assert.equal(listed.body.feedback.length,1);
 assert.deepEqual(f.submissions,[]);
 const denied=await f.request('verify',{operationId:'insufficient',experienceId:experience.id,version:1,evidence:'只有首轮合格，没有修正前的问题及后续修正结果'});assert.equal(denied.status,409);assert.match(denied.body.error,/来源问题或复用目标.*实际改法/);
 const supplemented=await f.request('feedback',{operationId:'supplement-source',taskId:result.taskId,experienceId:experience.id,feedback:'补充实际源图的编辑目标，尚无效果判断',problem:'原图包含固定文案，需要分开编辑和复用'});assert.equal(supplemented.status,200);assert.equal(supplemented.body.experience.versions[0].problem,null);assert.equal(supplemented.body.experience.versions[1].status,'pending');
});





test('正常审核修正形成候选，真实来源链和用户结果反馈支持验证，版本保留且单风格不能晋升通用',async t=>{
 const f=await fixture(t),result=await production(f,{rejectFirst:true});
 const listed=await f.request('');assert.equal(listed.body.experiences.length,1);
 const experience=listed.body.experiences[0];assert.equal(experience.versions[0].status,'pending');assert.match(experience.versions[0].problem,/边框缺失/);
 const feedback=await f.request('feedback',{operationId:'resolved-feedback',experienceId:experience.id,taskId:result.taskId,feedback:'受控修正后右侧边框完整，深浅底审核已通过',outcome:'resolved',improvement:'先补全完整边框，再以合格结构生成透明结果',boundary:'当前源风格下的透明奖励底板'});assert.equal(feedback.status,200);
 const verified=await f.request('verify',{operationId:'verify-scope',experienceId:experience.id,version:1,evidence:'受控原候选缺边框，正常回退修正后结果及审核与反馈对应'});assert.equal(verified.status,200);
 assert.deepEqual(verified.body.experience.versions.map(v=>[v.number,v.status]),[[1,'pending'],[2,'verified']]);
 assert.deepEqual(verified.body.experience.versions[1].scope.styleKeys,[experience.versions[0].source.styleKey]);
 const general=await f.request('verify',{operationId:'general-insufficient',experienceId:experience.id,version:2,scope:'general',evidence:'只有同一源风格的本件修正，不能推广所有风格'});assert.equal(general.status,409);assert.match(general.body.error,/风格|通用/);
 await f.restart();const reopened=await f.request('');assert.equal(reopened.body.experiences[0].versions.length,2);assert.deepEqual(f.submissions,[]);
});

async function openExperiencePanel(f){
 const elements=new Map();let current=await f.service.open(f.project.id),back=false;
 function node(tag){const n={tagName:tag.toUpperCase(),children:[],hidden:false,value:'',textContent:'',disabled:false,append(...children){this.children.push(...children);},replaceChildren(...children){this.children=[];this.append(...children);},setAttribute(){}};Object.defineProperty(n,'id',{get(){return n.identifier;},set(value){n.identifier=value;elements.set(value,n);}});return n;}
 const root=node('main'),context=vm.createContext({document:{createElement:node},crypto:{randomUUID:()=>`panel-${elements.size}-${Math.random().toString(16).slice(2)}`}});
 const response=await fetch(f.origin+'/production-experience.js');assert.equal(response.status,200);
 vm.runInContext((await response.text()).replace('export function initProductionExperience','function initProductionExperience')+'\nglobalThis.init=initProductionExperience;',context);
 const api=async(path,body)=>{const r=await fetch(f.origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':f.token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),data=await r.json();if(!r.ok)throw new Error(data.error);return data;};
 const panel=context.init({root,api,getProject:()=>current,getPage:()=>current.pages[0],acceptProject:p=>{current=p;},onBack:()=>{back=true;}});await panel.open();
 return {elements,panel,root,click:id=>elements.get(id).onclick(),get back(){return back;}};
}

test('制作经验面板可查看来源并仅填实际反馈形成候选，失败保留输入，返回后保留草稿',async t=>{
 const f=await fixture(t),result=await production(f),html=await(await fetch(f.origin)).text();assert.match(html,/id="experience-button"/);assert.match(html,/id="production-experience"/);
 const editor=await openEditorPage({origin:f.origin,projectId:f.project.id});await editor.click('#generation-button');await editor.click('#experience-button');assert.equal(editor.$('#production-experience').hidden,false);assert.equal(editor.$('#workflow-panel').hidden,false);await editor.click('#experience-back');assert.equal(editor.$('#component-generation').hidden,false);editor.dispose();
 const panel=await openExperiencePanel(f);await panel.click('experience-submit');assert.match(panel.elements.get('experience-status').textContent,/反馈/);
 panel.elements.get('experience-feedback').value='受控正常结果边缘清晰，首轮合格，仅记录现有结果';await panel.click('experience-submit');assert.match(panel.elements.get('experience-status').textContent,/待验证/);
 const state=(await f.request('')).body;assert.equal(state.experiences.length,1);assert.equal(state.experiences[0].versions[0].source.versionId,result.versionId);
 const id=state.experiences[0].id;assert.ok(panel.elements.get('experience-source-'+id));assert.ok(panel.elements.get('experience-image-'+id));
 const text=(node,details=true)=>node.tagName==='DETAILS'&&!details?'':[node.textContent,...node.children.map(child=>text(child,details))].join(' '),version=state.experiences[0].versions[0];
 const cardText=text(panel.elements.get('experience-list').children[0],false);assert.match(cardText,/奖励底板.*来源问题或复用目标.*透明PNG/);for(const value of [version.source.componentType,version.source.styleKey,version.source.specification.route])assert.equal(cardText.includes(value),false);
 const sourceText=text(panel.elements.get('experience-source-'+id));for(const value of [version.source.componentType,version.source.styleKey,version.source.specification.route])assert.equal(sourceText.includes(value),true);
 const original=panel.elements.get('experience-original-'+id);assert.ok(original);assert.equal((await fetch(f.origin+original.href,{headers:{'X-LayerScene-Token':f.token}})).status,200);
 panel.elements.get('experience-feedback').value='保留下一条结果反馈草稿';await panel.click('experience-back');assert.equal(panel.back,true);await panel.panel.open();assert.equal(panel.elements.get('experience-feedback').value,'保留下一条结果反馈草稿');
 await panel.click('experience-verify-'+id);assert.match(panel.elements.get('experience-status').textContent,/依据|问题|验证/);assert.deepEqual(f.submissions,[]);
});

test('经验控制跨页迟到返回保留当前页面操作与反馈草稿，冷重开恢复各页草稿',async t=>{
 const f=await fixture(t),made=await production(f),id=await resolvedExperience(f,made,[],'late-control');
 await f.service.createPage(f.project.id,{operationId:'experience-secondary-page',name:'经验管理第二页',width:512,height:512});
 const storage=new Map(),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>page.dispose());
 await page.click('#generation-button');await page.click('#experience-button');
 page.$('#experience-feedback').value='第一页实际反馈草稿';page.$('#experience-feedback').oninput();
 const gate=page.delayNextResponse({path:`/api/projects/${f.project.id}/production-experience/control`}),pending=page.click('#experience-toggle-'+id);
 await gate.arrived;
 try{
  const second=page.$('#page-list').children.find(button=>button.dataset.pageId!==f.project.pages[0].id);await second.onclick();await page.idle();
  await page.click('#generation-button');await page.click('#experience-button');
  assert.equal(page.$('#experience-feedback').value,'');
  page.$('#experience-feedback').value='第二页实际反馈草稿';page.$('#experience-feedback').oninput();
  await page.click('#experience-toggle-'+id);assert.equal((await f.request('')).body.experiences.find(e=>e.id===id).enabled,true,'另页可明确操作，不被前页等待锁住');
 }finally{gate.release();await pending;}
 assert.match(page.$('#experience-status').textContent,/已启用/);assert.equal(page.$('#experience-feedback').value,'第二页实际反馈草稿');
 await page.key('Escape');page.dispose();
 const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>reopened.dispose());await reopened.click('#generation-button');await reopened.click('#experience-button');assert.equal(reopened.$('#experience-feedback').value,'第二页实际反馈草稿');
 await reopened.$('#page-list').children.find(button=>button.dataset.pageId===f.project.pages[0].id).onclick();await reopened.idle();await reopened.click('#generation-button');await reopened.click('#experience-button');assert.equal(reopened.$('#experience-feedback').value,'第一页实际反馈草稿');
 assert.deepEqual(f.submissions,[]);
});

test('正常制作通过源图问题、冻结排除要求、合格底板和独立文字证据验证复用经验，不要求失败样本',async t=>{
 const f=await fixture(t),result=await production(f,{editableText:true});await f.service.addText(f.project.id,{content:'领取',name:'按钮文案'});await f.service.save(f.project.id);
 const created=await f.request('feedback',{operationId:'source-problem',taskId:result.taskId,problem:'源截图的领取文案与按钮底板在同一张图片，需独立以便复用和编辑',feedback:'当前透明底板已排除领取文案，画布中有可编辑领取文字',improvement:'制作规格明确排除完整领取文案，并装配独立普通文字层',boundary:'当前暖木风格的透明领取底板',scope:'style'});
 assert.equal(created.status,200);const experience=created.body.experience;assert.equal(experience.versions[0].status,'pending');assert.match(experience.versions[0].problem,/文案与按钮底板/);
 const feedback=await f.request('feedback',{operationId:'normal-resolved',experienceId:experience.id,taskId:result.taskId,feedback:'已查看原图及交付底板，领取文字独立，现可编辑文字并复用底板',outcome:'resolved',improvement:'制作规格明确排除完整领取文案，并保留可编辑普通文字层',boundary:'当前暖木风格的透明领取底板'});assert.equal(feedback.status,200);
 const verified=await f.request('verify',{operationId:'verify-normal',experienceId:experience.id,version:1,evidence:'受控正常制作证据：源图复用目标、冻结排除领取文案、合格底板审核及独立文字层对应'});assert.equal(verified.status,200);
 const latest=verified.body.experience.versions[1];assert.equal(latest.status,'verified');assert.equal(latest.validation.method,'normal-production');assert.equal(latest.validation.sources[0].designFacts.ordinaryTexts[0].content,'领取');assert.equal(latest.validation.sources[0].designFacts.textLayers[0].content,'领取');
 const before=JSON.stringify(verified.body.project.componentGeneration);await f.service.undo(f.project.id);await f.service.save(f.project.id);assert.equal((await f.request('')).body.experiences[0].versions[1].status,'verified');assert.equal(JSON.stringify(f.service.current(f.project.id).componentGeneration),before);assert.deepEqual(f.submissions,[]);
});

async function resolvedExperience(f,first,others,prefix='general'){
 const evidence={feedback:'受控正常制作结果已解决源图的独立复用目标',outcome:'resolved',improvement:'明确组件边界并使用正常制作审核确认完整独立底板',boundary:'同组件类型及透明PNG规格下已取证的风格范围'};
 const created=await f.request('feedback',{...evidence,operationId:prefix+'-source',taskId:first.taskId,problem:'源图组件需要独立制作后复用',scope:'style'});assert.equal(created.status,200);
 const id=created.body.experience.id;
 for(const result of others)assert.equal((await f.request('feedback',{...evidence,operationId:prefix+'-result-'+result.taskId,taskId:result.taskId,experienceId:id})).status,200);
 return id;
}

test('不同匿名截图的像素摘要不证明多个风格，通用晋升拒绝且候选及正常来源保持可查',async t=>{
 const f=await fixture(t),first=await production(f,{requestId:'anonymous-one'}),second=await production(f,{requestId:'anonymous-two',sourcePng:fixturePng(true)});
 const id=await resolvedExperience(f,first,[second]);
 const response=await f.request('verify',{operationId:'anonymous-general',experienceId:id,version:1,scope:'general',evidence:'两张不同PNG只有组件制作结果，没有明确风格身份及风格来源'});
 assert.equal(response.status,409);assert.match(response.body.error,/冻结.*风格|风格身份/);
 const state=(await f.request('')).body;assert.equal(state.experiences[0].versions.length,1);assert.equal(state.experiences[0].versions[0].status,'pending');assert.notEqual(state.feedback[0].source.styleKey,state.feedback[1].source.styleKey);assert.deepEqual(f.submissions,[]);
});

async function selectedVisual(f,{requestId,savedStyleId,png}={}){
 png??=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const planning=createReferencePlanning(f.service),visual=createVisualDrafts(f.service,planning),projectId=f.project.id,pageId=f.project.pages[0].id;
 await visual.saveInput(projectId,{pageId,width:512,height:512,functions:'底板独立复用',visualRequirements:'受控风格身份验证',...(savedStyleId?{savedStyleId}:{})});
 const input=visual.state(projectId).input;
 await visual.approve(projectId,{inputDigest:input.digest,pageId,scope:'本次隔离测试视觉稿',maxCalls:1,stopCondition:'返回即停',actor:'user',purpose:'validation',authorizationEvidence:'受控外部图片返回，不执行真实实验'});
 const prepared=await visual.hooks.prepareRequest({requestId,text:'受控视觉稿',context:{projectId,pageId,inputDigest:input.digest,approvalId:visual.state(projectId).approvals.at(-1).id}}),record={requestId,...prepared},c=prepared.context;
 await visual.hooks.progressRequest(record,{result:{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters}});
 const raw=Buffer.from(JSON.stringify({png:png.toString('base64')}));await writeFile(c.storage.rawResultPath,raw);
 const completed=await visual.hooks.completeRequest(record,{result:{projectId,pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(png)}}});
 await visual.select(projectId,{pageId,candidateId:completed.candidateId,review:comparisonReview(visual.state(projectId).candidates.find(c=>c.id===completed.candidateId)),inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'受控明确采用当前视觉稿'});
 const selection=visual.state(projectId).selection;return {candidateId:completed.candidateId,savedStyle:c.savedStyle,reference:planning.state(projectId).references.find(r=>r.id===selection.referenceId)};
}
const warmRules={palette:'暖金木棕',shape:'圆角厚边框',material:'木纹磨砂'};
async function saveFixtureStyle(f,visual,operationId,rules=warmRules){return (await f.service.saveStyle(f.project.id,{operationId,pageId:f.project.pages[0].id,candidateId:visual.candidateId,name:'界面风格',rules})).style;}

async function migratedStyle(f,style){
 const response=await fetch(f.origin+'/api/global-styles',{headers:{'X-LayerScene-Token':f.token}});
 assert.equal(response.status,200);
 const {styles}=await response.json();
 const published=styles.find(entry=>entry.legacy?.projectId===f.project.id&&entry.legacy.styleId===style.id);
 assert.ok(published);assert.equal(published.legacy.styleDigest,style.digest);
 assert.equal(published.source.sourceSha256,style.source.sourceSha256);
 return published;
}

test('同源保存与跨工程导入的风格身份归一，多个副本不能作为通用经验的不同风格依据',async t=>{
 const f=await fixture(t),origin=await selectedVisual(f,{requestId:'origin-style'}),original=await saveFixtureStyle(f,origin,'save-origin'),duplicate=await saveFixtureStyle(f,origin,'save-duplicate');
 const other=await f.service.create({name:'隔离风格中转',width:512,height:512});
 const mirrored=(await f.service.importSavedStyle(other.id,{operationId:'mirror-origin',sourceProjectId:f.project.id,styleId:original.id,styleDigest:original.digest})).style;
 const imported=(await f.service.importSavedStyle(f.project.id,{operationId:'import-origin',sourceProjectId:other.id,styleId:mirrored.id,styleDigest:mirrored.digest})).style;
 const results=[];for(const [index,style]of [original,duplicate,imported].entries()){const visual=await selectedVisual(f,{requestId:'same-origin-visual-'+index,savedStyleId:style.id});results.push(await production(f,{requestId:'same-origin-component-'+index,reference:visual.reference}));}
 const id=await resolvedExperience(f,results[0],results.slice(1)),before=(await f.request('')).body;
 const response=await f.request('verify',{operationId:'same-origin-general',experienceId:id,version:1,scope:'general',evidence:'只有同一源风格的保存副本与跨工程导入副本'});assert.equal(response.status,409);assert.match(response.body.error,/同源|不同风格|单一风格/);
 const state=(await f.request('')).body;assert.equal(state.experiences[0].versions.length,1);assert.equal(state.experiences[0].versions[0].status,'pending');assert.deepEqual(state.feedback,before.feedback);assert.deepEqual(f.submissions,[]);
});

test('原图摘要与从同图保存的风格摘要不能计作两种风格',async t=>{
 const f=await fixture(t),origin=await selectedVisual(f,{requestId:'anonymous-origin'}),first=await production(f,{requestId:'anonymous-origin-component',reference:origin.reference}),style=await saveFixtureStyle(f,origin,'save-anonymous-origin');
 const selected=await selectedVisual(f,{requestId:'saved-origin',savedStyleId:style.id}),second=await production(f,{requestId:'saved-origin-component',reference:selected.reference});
 const id=await resolvedExperience(f,first,[second]),state=(await f.request('')).body;
 const published=await migratedStyle(f,style),frozen=selected.savedStyle;
 assert.equal(origin.reference.sha256,style.source.sourceSha256);
 assert.equal(state.feedback[0].source.styleKey,origin.reference.sha256);
 assert.equal(state.feedback[0].source.styleId,null);
 assert.deepEqual(frozen.legacy,published.legacy);assert.equal(frozen.libraryDigest,published.digest);
 assert.equal(frozen.source.sourceSha256,origin.reference.sha256);
 assert.equal(state.feedback[1].source.styleId,style.id);
 assert.equal(state.feedback[1].source.styleKey,frozen.digest);
 assert.notEqual(frozen.digest,style.digest);
 const response=await f.request('verify',{operationId:'anonymous-saved-general',experienceId:id,version:1,scope:'general',evidence:'匿名源图与从该源图保存的风格只有一种来源'});assert.equal(response.status,409);assert.match(response.body.error,/冻结.*风格|风格身份/);assert.equal((await f.request('')).body.experiences[0].versions.length,1);
});

for(const [name,inheritLegacy]of [
 ['从旧风格继承的结果与迁移后的全局风格共用来源，不能晋升通用经验',true],
 ['从全局风格继承的结果与旧工程原风格共用来源，不能晋升通用经验',false]
])test(name,async t=>{
 const f=await fixture(t),origin=await selectedVisual(f,{requestId:'legacy-origin'});
 const old=await saveFixtureStyle(f,origin,'save-legacy'),published=await migratedStyle(f,old);
 assert.notEqual(published.id,old.id);
 const inheritedId=inheritLegacy?old.id:published.id,parentId=inheritLegacy?published.id:old.id;
 const derived=await selectedVisual(f,{requestId:'inherited-visual',savedStyleId:inheritedId,png:fixturePng(true)});
 const saved=await fetch(f.origin+'/api/projects/'+f.project.id+'/save-style',{
  method:'POST',headers:{'X-LayerScene-Token':f.token,'Content-Type':'application/json'},
  body:JSON.stringify({operationId:'save-inherited',pageId:f.project.pages[0].id,candidateId:derived.candidateId,
   name:'衍生风格',rules:{palette:'冷蓝银白',shape:'锐角金属框',material:'抛光金属'}})
 });
 assert.equal(saved.status,200);
 const {style}=await saved.json();
 assert.notEqual(style.source.sourceSha256,published.source.sourceSha256);
 assert.notDeepEqual(style.rules,published.rules);
 assert.ok(style.references.some(r=>r.source?.savedStyleId===inheritedId));
 const results=[];
 for(const [index,entry]of [published,style].entries()){
  const visual=await selectedVisual(f,{requestId:'inherited-result-'+index,savedStyleId:index?entry.id:parentId,png:index?fixturePng(true):undefined});
  assert.equal(visual.savedStyle.libraryDigest,entry.digest);
  results.push(await production(f,{requestId:'inherited-component-'+index,reference:visual.reference}));
 }
 const id=await resolvedExperience(f,results[0],results.slice(1)),before=(await f.request('')).body;
 const response=await f.request('verify',{operationId:'inherited-general',experienceId:id,version:1,scope:'general',evidence:'同一风格的继承结果与全局原版具有共同的风格来源'});
 assert.equal(response.status,409);assert.match(response.body.error,/同源/);
 const after=(await f.request('')).body;
 assert.deepEqual(after.feedback,before.feedback);assert.deepEqual(after.experiences,before.experiences);
 assert.equal(after.experiences[0].versions[0].status,'pending');assert.deepEqual(f.submissions,[]);
});

test('多个实际冻结且不同来源与规则的风格可验证通用条件，保存风格身份证据且不按名称判断',async t=>{
 const f=await fixture(t),originOne=await selectedVisual(f,{requestId:'distinct-origin-one'}),styleOne=await saveFixtureStyle(f,originOne,'save-distinct-one');
 const originTwo=await selectedVisual(f,{requestId:'distinct-origin-two',png:fixturePng(true)}),styleTwo=await saveFixtureStyle(f,originTwo,'save-distinct-two',{palette:'冷蓝银白',shape:'锐角金属框',material:'抛光金属'});
 const sameRules=await saveFixtureStyle(f,originTwo,'save-same-rules');
 assert.equal(styleOne.name,styleTwo.name);
 const results=[];for(const [index,style]of [styleOne,styleTwo].entries()){const visual=await selectedVisual(f,{requestId:'distinct-visual-'+index,savedStyleId:style.id,png:index?fixturePng(true):undefined});results.push(await production(f,{requestId:'distinct-component-'+index,reference:visual.reference}));}
 const peerVisual=await selectedVisual(f,{requestId:'same-rules-visual',savedStyleId:sameRules.id,png:fixturePng(true)}),peer=await production(f,{requestId:'same-rules-component',reference:peerVisual.reference}),peerId=await resolvedExperience(f,results[0],[peer],'same-rules');
 const peerVerification=await f.request('verify',{operationId:'same-rules-general',experienceId:peerId,version:1,scope:'general',evidence:'原图像素不同，但完整冻结风格规则相同，不能证明不同风格'});assert.equal(peerVerification.status,409);assert.match(peerVerification.body.error,/相同风格规则/);
 const id=await resolvedExperience(f,results[0],[results[1]]),response=await f.request('verify',{operationId:'distinct-general',experienceId:id,version:1,scope:'general',evidence:'两种已保存风格各自冻结来源图和风格规则，并有对应组件结果与实际审核反馈'});assert.equal(response.status,200,JSON.stringify(response.body));
 const latest=response.body.experience.versions.at(-1);assert.equal(latest.scope.kind,'general');assert.equal(latest.validation.styleEvidence.length,2);assert.deepEqual(latest.validation.styleEvidence.map(s=>s.styleId),[styleOne.id,styleTwo.id]);assert.notEqual(latest.validation.styleEvidence[0].source.sourceSha256,latest.validation.styleEvidence[1].source.sourceSha256);assert.equal(response.body.experience.versions[0].status,'pending');
 await f.restart();assert.equal((await f.request('')).body.experiences.find(e=>e.id===id).versions[1].validation.styleEvidence.length,2);assert.deepEqual(f.submissions,[]);
});

test('新任务准备采用已验证经验并冻结版本，禁用只影响后续准备，待验证版本不能回退',async t=>{
 const f=await fixture(t),result=await production(f,{rejectFirst:true}),experience=(await f.request('')).body.experiences[0];
 assert.deepEqual((await f.request('prepare',{operationId:'prepare-pending',pageId:f.project.pages[0].id,componentId:'C01',effectsKind:'none'})).body.preparation.applications,[]);
 await f.request('feedback',{operationId:'controls-feedback',experienceId:experience.id,taskId:result.taskId,feedback:'修正结果符合正常复用目标',outcome:'resolved',improvement:'先补全完整边框再生成透明结果',boundary:'当前风格同类型同规格底板'});
 assert.equal((await f.request('verify',{operationId:'controls-verify',experienceId:experience.id,version:1,evidence:'原问题、修正输入、通过审核及用户结果反馈对应'})).status,200);
 const input={pageId:f.project.pages[0].id,componentId:'C01',effectsKind:'none'};
 const prepared=await f.request('prepare',{...input,operationId:'prepare-enabled'});assert.equal(prepared.status,200,JSON.stringify(prepared.body));
 assert.equal(prepared.body.preparation.applications.length,1);assert.equal(prepared.body.preparation.applications[0].version,2);
 const frozen=structuredClone(prepared.body.preparation);
 assert.equal((await f.request('control',{operationId:'disable',experienceId:experience.id,version:2,enabled:false})).status,200);
 assert.equal((await f.request('prepare',{...input,operationId:'prepare-disabled'})).body.preparation.applications.length,0);
 assert.equal((await f.request('control',{operationId:'bad-rollback',experienceId:experience.id,version:2,targetVersion:1})).status,409);
 assert.equal((await f.request('control',{operationId:'enable',experienceId:experience.id,version:2,enabled:true})).status,200);
 assert.equal((await f.request('verify',{operationId:'verify-next',experienceId:experience.id,version:2,evidence:'再次核对现有正常修正依据，适用条件保持'})).status,200);
 const rollback=await f.request('control',{operationId:'rollback',experienceId:experience.id,version:3,targetVersion:2});assert.equal(rollback.status,200);assert.equal(rollback.body.experience.activeVersion,2);
 assert.equal((await f.request('prepare',{...input,operationId:'prepare-rollback'})).body.preparation.applications[0].version,2);
 await f.restart();const state=(await f.request('')).body;assert.deepEqual(state.preparations.find(p=>p.id===frozen.id),frozen);assert.equal(state.experiences[0].activeVersion,2);assert.deepEqual(f.submissions,[]);
 const planning=createReferencePlanning(f.service);
 for(const [index,change]of [{englishName:'close-icon'},{description:'完整独立金属尖角边框'},{outputType:'单图'}].entries()){
  const draft=planning.state(f.project.id).draft;await planning.revise(f.project.id,{...draft,baseDigest:draft.digest,rows:draft.rows.map(row=>({...row,...change}))});
  assert.deepEqual((await f.request('prepare',{...input,operationId:'prepare-mismatch-'+index})).body.preparation.applications,[]);
 }
});

test('主动选用同源风格跨工程取得实际来源经验，异风格与不匹配规格不自动采用',async t=>{
 const f=await fixture(t),origin=await selectedVisual(f,{requestId:'application-origin'}),result=await production(f,{requestId:'application-source',reference:origin.reference}),id=await resolvedExperience(f,result,[],'application');
 assert.equal((await f.request('verify',{operationId:'application-verify',experienceId:id,version:1,evidence:'源图复用目标与正常交付审核、用户反馈对应'})).status,200);
 const style=await saveFixtureStyle(f,origin,'application-style');
 const other=await f.service.create({name:'跨工程经验',width:512,height:512});
 const imported=(await f.service.importSavedStyle(other.id,{operationId:'application-import',sourceProjectId:f.project.id,styleId:style.id,styleDigest:style.digest})).style;
 const destination={...f,project:other,get service(){return f.service;},request:async(action,body)=>{const r=await fetch(`${f.origin}/api/projects/${other.id}/production-experience${action?'/'+action:''}`,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':f.token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};}};
 assert.equal((await destination.request('')).body.experiences.length,1);
 const acquired=await destination.request('acquire',{operationId:'refresh-imported-experience',styleId:imported.id});assert.equal(acquired.status,200);
 assert.equal((await f.request('verify',{operationId:'application-source-next',experienceId:id,version:2,evidence:'现有正常结果和审核依据再次核对'})).status,200);
 const refreshed=await destination.request('acquire',{operationId:'refresh-imported-next',styleId:imported.id});assert.equal(refreshed.body.experiences[0].activeVersion,3);
 assert.equal((await destination.request('control',{operationId:'pin-imported-version',experienceId:id,version:3,targetVersion:2})).status,200);
 assert.equal((await f.request('verify',{operationId:'application-source-again',experienceId:id,version:3,evidence:'同样的正常来源、审核与结果边界保持'})).status,200);
 const pinned=await destination.request('acquire',{operationId:'refresh-imported-pinned',styleId:imported.id});assert.equal(pinned.body.experiences[0].activeVersion,2);
 const imageBase=`${f.origin}/api/projects/${other.id}/production-experience/${id}/evidence/${result.taskId}`;
 for(const kind of ['source','result']){const response=await fetch(imageBase+'/'+kind,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/image\/png/);}
 const originalFile=join(f.root,f.project.id,'project.json'),held=originalFile+'.held';await rename(originalFile,held);
 try{assert.equal((await fetch(imageBase+'/result',{headers:{'X-LayerScene-Token':f.token}})).status,200);}finally{await rename(held,originalFile);}
 const visual=await selectedVisual(destination,{requestId:'application-destination',savedStyleId:imported.id});await production(destination,{requestId:'application-destination-component',reference:visual.reference});
 const prepared=await destination.request('prepare',{operationId:'application-destination-prepare',pageId:other.pages[0].id,componentId:'C01',effectsKind:'none'});assert.equal(prepared.status,200);assert.equal(prepared.body.preparation.applications[0].experienceId,id);assert.equal(prepared.body.preparation.applications[0].source.projectId,f.project.id);
 const mismatch=await destination.request('prepare',{operationId:'application-effects-mismatch',pageId:other.pages[0].id,componentId:'C01',effectsKind:'present'});assert.deepEqual(mismatch.body.preparation.applications,[]);
 const alternateOrigin=await selectedVisual(destination,{requestId:'application-other-origin',png:fixturePng(true)}),alternate=await saveFixtureStyle(destination,alternateOrigin,'application-other-style',{palette:'冷蓝银白',shape:'锐角金属框',material:'金属'}),alternateVisual=await selectedVisual(destination,{requestId:'application-other-selected',savedStyleId:alternate.id});await production(destination,{requestId:'application-other-component',reference:alternateVisual.reference});
 const different=await destination.request('prepare',{operationId:'application-other-prepare',pageId:other.pages[0].id,componentId:'C01',effectsKind:'none'});assert.deepEqual(different.body.preparation.applications,[]);assert.deepEqual(f.submissions,[]);
});

test('原工程经验的恢复副本面板从当前工程读取源图和产物，历史来源保持且原目录不可用仍可查看',async t=>{
 const f=await fixture(t),made=await production(f),experienceId=await resolvedExperience(f,made,[],'native-portable'),before=structuredClone(f.service.current(f.project.id).productionExperience),archive=await f.service.backupProject(f.project.id),{project}=await f.service.importProject({archive});
 await rename(f.service.directory(f.project.id),f.service.directory(f.project.id)+'-unavailable');
 const panel=await openExperiencePanel({...f,project}),source=before.experiences[0].versions[0].source;
 for(const [kind,link]of [['source','original'],['result','image']]){const href=panel.elements.get(`experience-${link}-${experienceId}`).href;assert.equal(href,`/api/projects/${project.id}/production-experience/${experienceId}/evidence/${made.taskId}/${kind}`);const response=await fetch(f.origin+href,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200,await response.clone().text());assert.equal(hash(Buffer.from(await response.arrayBuffer())),kind==='source'?source.sourceSha256:source.sha256);}
 assert.deepEqual(f.service.current(project.id).productionExperience,before);assert.deepEqual(f.submissions,[]);
});

test('跨工程经验独立备份迁移后脱离来源工程，冷重开仍可读取原图与产物并保持版本控制及历史来源',async t=>{
 const f=await fixture(t),origin=await selectedVisual(f,{requestId:'portable-experience-visual'}),made=await production(f,{requestId:'portable-experience-component',reference:origin.reference}),experienceId=await resolvedExperience(f,made,[],'portable-experience');
 for(const [version,operationId]of [[1,'portable-verify'],[2,'portable-next']])assert.equal((await f.request('verify',{operationId,experienceId,version,evidence:'正常源图独立复用目标、实际交付审核与反馈对应'})).status,200);
 const style=await saveFixtureStyle(f,origin,'portable-style'),secondary=await f.service.create({name:'只持有风格与经验的工程',width:512,height:512});
 await f.service.importSavedStyle(secondary.id,{operationId:'portable-import-style',sourceProjectId:f.project.id,styleId:style.id,styleDigest:style.digest});
 const base=`/api/projects/${secondary.id}/production-experience`,post=async(path,body)=>{const r=await fetch(f.origin+path,{method:'POST',headers:{'X-LayerScene-Token':f.token,'Content-Type':'application/json'},body:JSON.stringify(body)}),value=await r.json();assert.equal(r.status,200,JSON.stringify(value));return value;};
 await post(base+'/control',{operationId:'portable-pin',experienceId,version:3,targetVersion:2});
 const before=structuredClone(f.service.current(secondary.id).productionExperience),source=before.experiences[0].versions.at(-1).source;
 assert.equal(f.service.current(secondary.id).versions.length,0,'目标工程没有原产物版本可回退读取');
 assert.equal((f.service.current(secondary.id).referencePlanning?.references??[]).some(r=>r.id===source.sourceReferenceId),false,'目标工程没有原源图参考可回退读取');
 const expected={};for(const kind of ['source','result'])expected[kind]=await readFile(join(f.service.directory(secondary.id),source.evidenceImages[kind].file));
 const archive=await post(`/api/projects/${secondary.id}/backup`,{}),migrationRoot=join(f.root,'independent-migration'),migrated=new ProjectService(migrationRoot),imported=await migrated.importProject({archive}),id=imported.project.id;
 assert.notEqual(id,secondary.id);assert.equal(imported.recovery.dispatchGranted,false);
 await rename(f.service.directory(f.project.id),f.service.directory(f.project.id)+'-unavailable');await rename(f.service.directory(secondary.id),f.service.directory(secondary.id)+'-unavailable');
 const reopenedService=new ProjectService(migrationRoot);await reopenedService.open(id);
 const {server,origin:local}=await startTestServer(()=>createEditorServer({root:migrationRoot,service:reopenedService}));
 try{
  const token=(await(await fetch(local)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'X-LayerScene-Token':token};
  for(const kind of ['source','result']){const r=await fetch(`${local}/api/projects/${id}/production-experience/${experienceId}/evidence/${made.taskId}/${kind}`,{headers});assert.equal(r.status,200,await r.clone().text());assert.deepEqual(Buffer.from(await r.arrayBuffer()),expected[kind]);}
  const state=await(await fetch(`${local}/api/projects/${id}/production-experience`,{headers})).json(),experience=state.experiences[0];
  assert.equal(experience.enabled,true);assert.equal(experience.activeVersion,2);assert.equal(experience.versionPinned,true);assert.deepEqual(experience.versions.map(v=>[v.number,v.status]),[[1,'pending'],[2,'verified'],[3,'verified']]);
  assert.equal(experience.importedFrom.projectId,f.project.id);assert.equal(experience.versions.at(-1).source.projectId,f.project.id);
  const expectedState=structuredClone(before);for(const source of [...expectedState.experiences.flatMap(e=>e.versions.flatMap(v=>[v.source,...(v.validation?.sources??[])])),...expectedState.feedback.map(f=>f.source)])source.evidenceImages.projectId=id;
  assert.deepEqual(experience,expectedState.experiences[0]);assert.deepEqual(state.feedback,expectedState.feedback);assert.deepEqual(state.operations,before.operations);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
 assert.deepEqual(f.submissions,[]);
});

test('真实任务初始化采用冻结候选中匹配效果的经验并进入工作流提示词，禁用不改写在途规则',async t=>{
 const f=await fixture(t),origin=await selectedVisual(f,{requestId:'frozen-task-origin'}),source=await production(f,{requestId:'frozen-source',reference:origin.reference}),id=await resolvedExperience(f,source,[],'frozen-task');
 assert.equal((await f.request('verify',{operationId:'frozen-task-verify',experienceId:id,version:1,evidence:'正常来源、交付审核及实际反馈对应'})).status,200);
 let prepared;
 let editor;
 const result=await production(f,{requestId:'frozen-target',reference:origin.reference,afterPrepared:async context=>{
  prepared=context;editor=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>editor.dispose());await editor.click('#generation-button');await editor.click('#experience-button');
  const text=n=>[n.textContent,...n.children.map(text)].join(' '),before=(await f.service.open(f.project.id)).componentGeneration.tasks.find(task=>task.id===context.id);
  assert.match(text(editor.$('#experience-applications')),/已冻结匹配候选 1 条/);assert.match(text(editor.$('#experience-applications')),/版本 2/);
  await editor.click('#experience-toggle-'+id);assert.match(editor.$('#experience-match-'+id).textContent,/已禁用/);
  assert.deepEqual((await f.service.open(f.project.id)).componentGeneration.tasks.find(task=>task.id===context.id),before,'经验控制保持在途原请求、工作流、批准、额度及冻结候选');
 }});
 const task=f.service.current(f.project.id).componentGeneration.tasks.find(t=>t.id===result.taskId);
 assert.equal(prepared.productionExperience.state,'awaiting-specification');assert.equal(task.productionExperience.state,'frozen');assert.equal(task.productionExperience.applications[0].version,2);
 assert.match(result.firstPrompt,/明确组件边界并使用正常制作审核确认完整独立底板/);assert.equal(task.maxCalls,1);
 await editor.key('Escape');await editor.click('#generation-button');await editor.click('#experience-button');
 const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(editor.$('#experience-applications')),/已冻结采用 1 条经验.*版本 2/);assert.match(editor.$('#experience-match-'+id).textContent,/已禁用/);
 const before=structuredClone(task.productionExperience);await f.restart();assert.deepEqual(f.service.current(f.project.id).componentGeneration.tasks.find(t=>t.id===result.taskId).productionExperience,before);
 const next=await production(f,{requestId:'disabled-target',reference:origin.reference});assert.doesNotMatch(next.firstPrompt,/明确组件边界并使用正常制作审核确认完整独立底板/);assert.deepEqual(f.submissions,[]);
 await f.request('control',{operationId:'frozen-enable',experienceId:id,version:2,enabled:true});
 const mismatch=await production(f,{requestId:'effects-mismatch-target',reference:origin.reference,effectsKind:'present'});assert.doesNotMatch(mismatch.firstPrompt,/明确组件边界并使用正常制作审核确认完整独立底板/);
});

test('经验面板提供实际启用状态、验证版本回退及返回制作',async t=>{
 const f=await fixture(t),source=await production(f,{rejectFirst:true}),experience=(await f.request('')).body.experiences[0];
 await f.request('feedback',{operationId:'panel-control-feedback',experienceId:experience.id,taskId:source.taskId,feedback:'审核修正已解决问题',outcome:'resolved',improvement:'补全完整边框再透明化',boundary:'当前风格同规格'});
 await f.request('verify',{operationId:'panel-control-verify',experienceId:experience.id,version:1,evidence:'正常修正与审核来源匹配'});
 await f.request('verify',{operationId:'panel-control-next',experienceId:experience.id,version:2,evidence:'再次核对已有来源及结果'});
 const panel=await openExperiencePanel(f);await panel.click('experience-toggle-'+experience.id);assert.match(panel.elements.get('experience-status').textContent,/禁用/);assert.equal((await f.request('')).body.experiences[0].enabled,false);
 assert.match(panel.elements.get('experience-list').children[0].children.map(node=>node.textContent).join(' '),/已禁用.*后续新任务不采用/);
 await panel.click('experience-toggle-'+experience.id);assert.equal((await f.request('')).body.experiences[0].enabled,true);
 await panel.click(`experience-rollback-${experience.id}-2`);assert.equal((await f.request('')).body.experiences[0].activeVersion,2);assert.match(panel.elements.get('experience-status').textContent,/版本 2/);
 await panel.click('experience-back');assert.equal(panel.back,true);assert.deepEqual(f.submissions,[]);
});

test('组件制作内查看当前清单匹配与原任务采用，启停回退只改变后续任务并可返回原制作上下文',async t=>{
 const f=await fixture(t),made=await production(f,{rejectFirst:true}),experience=(await f.request('')).body.experiences[0],id=experience.id;
 await f.request('feedback',{operationId:'workspace-feedback',experienceId:id,taskId:made.taskId,feedback:'修正底板已独立完整交付',outcome:'resolved',improvement:'先补全完整边框再生成透明结果',boundary:'当前源图同类型同规格底板'});
 await f.request('verify',{operationId:'workspace-verify',experienceId:id,version:1,evidence:'实际修正、正常审核与用户反馈一致'});
 await f.request('verify',{operationId:'workspace-next',experienceId:id,version:2,evidence:'再次核对现有正常结果来源'});
 const before=(await f.service.open(f.project.id));
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 const {$}=page,text=n=>[n?.textContent??'',...(n?.children??[]).map(text)].join(' ');
 $('#project-more').open=true;await page.click('#generation-button');assert.equal($('#production-tools').hidden,false);
 await page.click('#experience-button');
 assert.match(text($('#experience-matching')),/奖励底板.*匹配 1 条.*单件规格确认/);
 assert.match($('#experience-match-'+id).textContent,/匹配.*版本 3/);
 assert.match(text($('#experience-applications')),/已冻结采用 0 条/);
 assert.match(text($('#experience-source-'+id)),/风格依据.*组件.*输出.*路线/);
 assert.match(text($('#experience-list')),/验证依据.*实际修正/);
 assert.equal((await f.request('')).body.preparations.length,0,'查看匹配不创建准备记录或新任务');
 await page.click('#experience-toggle-'+id);assert.match($('#experience-match-'+id).textContent,/已禁用/);
 assert.deepEqual((await f.request('prepare',{operationId:'workspace-disabled',pageId:f.project.pages[0].id,componentId:'C01',effectsKind:'none'})).body.preparation.applications,[]);
 await page.click('#experience-toggle-'+id);await page.click(`#experience-rollback-${id}-2`);
 assert.match($('#experience-match-'+id).textContent,/匹配.*版本 2/);
 const prepared=(await f.request('prepare',{operationId:'workspace-rollback',pageId:f.project.pages[0].id,componentId:'C01',effectsKind:'none'})).body.preparation;
 assert.equal(prepared.applications[0].version,2);
 const after=await f.service.open(f.project.id);
 assert.deepEqual(after.componentGeneration,before.componentGeneration);assert.deepEqual(after.referencePlanning.approvals,before.referencePlanning.approvals);
 await page.click('#experience-back');assert.equal($('#component-generation').hidden,false);assert.equal(page.document.activeElement.id,'generation-back');
 await page.key('Escape');assert.equal(page.$('#project-more').open,false);assert.equal(page.document.activeElement.id,'project-more-toggle');
 await page.click('#task-recovery-button');await page.click('#task-recovery-open-sample');assert.equal($('#generation-component').disabled,true);
 await page.click('#assets-button');assert.equal($('#assets-back').textContent,'返回组件制作');
 $('#reuse-usage-'+made.versionId).value='state-variant';$('#reuse-usage-'+made.versionId).onchange?.();
 $('#reuse-assessment-'+made.versionId).value='复用已核对的按下状态';$('#reuse-assessment-'+made.versionId).oninput();
 await page.click('#style-button');await page.click('#style-back');
 assert.equal($('#component-generation').hidden,false);assert.equal($('#generation-component').disabled,true,'风格与素材返回仍查看同一原任务');
 assert.ok($('#generation-task-'+made.taskId));assert.equal($('#continuous-production-review').hidden,true);
 await page.click('#assets-button');assert.equal($('#reuse-usage-'+made.versionId).value,'state-variant');
 assert.equal($('#reuse-assessment-'+made.versionId).value,'复用已核对的按下状态');
 await page.click('#place-version-'+made.versionId);const placed=f.service.current(f.project.id).pages[0].instances.at(-1);
 assert.equal(placed.versionId,made.versionId);assert.equal(placed.reuse.usage,'state-variant');assert.match(placed.reuse.assessment,/复用已核对的按下状态/);
 assert.deepEqual(f.service.current(f.project.id).componentGeneration,before.componentGeneration);await page.click('#assets-back');
 await page.click('#experience-button');await page.click('#experience-back');
 assert.equal($('#generation-component').disabled,true,'返回保留原任务的只读制作上下文');assert.equal($('#continuous-production-review').hidden,true);assert.ok($('#generation-task-'+made.taskId));
 await f.restart();const reopened=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>reopened.dispose());await reopened.click('#generation-button');await reopened.click('#experience-button');
 assert.match(reopened.$('#experience-match-'+id).textContent,/匹配.*版本 2/);assert.deepEqual(f.submissions,[]);
});
