import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,cp,mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';

const result={
 rows:[
  {id:'C01',name:'主按钮底板',description:'蓝色按钮底板，不包含确认',outputType:'透明PNG',englishName:'confirm-button'},
  {id:'C02',name:'艺术标题',description:'带金色轮廓的签到艺术标题',outputType:'透明PNG',englishName:'check-in-title'}
 ],
 ordinaryTexts:[{content:'确认',classification:'fixed',owner:'独立文字层'}],
 artworkTexts:[{content:'签到',componentId:'C02'}],
 completions:[],
 ambiguities:[{question:'标题阴影是否属于标题图层？',componentIds:['C02']}],
 annotations:[{componentId:'C01',referenceBBox:[218,230,423,287],includes:'按钮底板',excludes:'确认文字'}]
};
const sourceSha256='bf1d5342905ab1187149db787325419ec40f649343cb52f444429fce504746da';
const missingMediaDiagnostic={reason:'missing-media-type',httpStatus:200,mediaType:'missing'};

function event(type, properties) {
 return 'event: '+type+'\r\ndata: '+JSON.stringify({type,...properties})+'\r\n\r\n';
}
function completed(output = JSON.stringify(result), headers={'content-type':'text/event-stream'}) {
 const body=event('response.created',{response:{id:'resp_components',status:'in_progress'}})
  +event('response.output_text.delta',{output_index:0,content_index:0,delta:output})
  +event('response.completed',{response:{id:'resp_components',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:output}]}],usage:{input_tokens:12,output_tokens:17,total_tokens:29}}});
 const bytes=new TextEncoder().encode(body);
 return new Response(new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=13)controller.enqueue(bytes.slice(i,i+13));controller.close();}}),{headers});
}

async function fixture(t, responses, {subscriptionOptions={},projectFileIO,workflowDevelopment}={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-project-dialogue-'));
 const remote=controlledSubscription({responses,...subscriptionOptions}),servers=new Set();
 let transportCalls=0;
 async function start() {
  const {origin,server}=await startTestServer(()=>createEditorServer({
   workflowDevelopment,service:new ProjectService(join(root,'projects'),{projectFileIO}),codex:{transport:{async submit(){transportCalls++;throw new Error('分析不得唤起桌面聊天');}}},
   subscriptionOptions:{...remote.options,privateDirectory:join(root,'private')}
  }));
  servers.add(server);
  const html=await (await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  async function request(path,body) {
   return fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  }
  async function api(path,body) {
   const response=await request(path,body);
   assert.ok(response.ok,await response.clone().text());
   return response.json();
  }
  async function close() {
   servers.delete(server);
   server.closeAllConnections();
   await new Promise(resolve=>server.close(resolve));
  }
  return {origin,api,request,close};
 }
 t.after(async()=>{
  for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(root,{recursive:true,force:true});
 });
 const first=await start();
 const project=await first.api('/api/projects',{name:'签到样本',width:360,height:640});
 await first.api('/api/subscription/authorize',{addAccount:true});
 const callback=await remote.callback();
 assert.equal(callback.status,200,await callback.text());
 await first.api('/api/subscription/check',{});
 return {start,...first,project,path:'/api/projects/'+project.id+'/project-dialogue',remote,transportCalls:()=>transportCalls};
}

async function openDialogue(t, origin, projectId) {
 const page=await openEditorPage({origin,projectId});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 assert.equal(page.$('#project-dialogue-button')?.disabled,false,'工程可打开工程对话');
 await page.click('#project-dialogue-button');
 assert.equal(page.$('#project-dialogue').hidden,false);
 return page;
}

async function waitForTask(api,path,predicate) {
 let task;
 const deadline=Date.now()+60000;
 while(Date.now()<deadline){
  task=(await api(path)).tasks.at(-1);
  if(task&&predicate(task))return task;
  await delay(100);
 }
 assert.fail('分析任务未进入预期状态：'+JSON.stringify({id:task?.id,status:task?.status,response:task?.response?.status,code:task?.code}));
}


async function sourceFixture(f,name='签到原图.png') {
 const bytes=await readFile(new URL('../fixtures/image-component-analysis.png',import.meta.url));
 const project=await f.api('/api/projects/'+f.project.id+'/references',
  {pageId:f.project.pages[0].id,name,role:'structure',png:bytes.toString('base64')});
 return {bytes,source:project.referencePlanning.references.at(-1)};
}
function imageRequest(context,source,operationId,extra={}) {
 return {pageId:context.pageId,expectedPageDigest:context.pageDigest,expectedInterfaceVersionId:context.interfaceVersionId,
  kind:'image-component-analysis',imageReferenceId:source.id,expectedImageSha256:source.sha256,
  operationId,text:'请核对签到界面里的按钮与文字。',...extra};
}

test('原图分析的无媒体类型事件流保存组件清单，修订重开后只核对原请求',async t=>{
 const sent=[];
 const ownerWithNote='独立文字层：确认按钮文案，不合入 C01';
 const rawResult=JSON.stringify({...result,rows:[{...result.rows[0],description:'蓝色按钮底板，不包含居中的白色“确认”文案'},result.rows[1]],ordinaryTexts:[{
  ...result.ordinaryTexts[0],owner:ownerWithNote
 }],annotations:[{
  ...result.annotations[0],repeatBoxes:[[10,230,215,287]],instanceDetails:[
   {z:0,presentation:{grayscale:0}},{z:2,presentation:{grayscale:1},interactable:false}],includes:['蓝色底板','浅色描边'],excludes:['确认文字','外部阴影']
 }],visualNotes:['金点紧邻标题描边','制作前核对金点是否单独成层']});
 let blockListSave=true;
 const f=await fixture(t,(_,options)=>{sent.push(JSON.parse(options.body));return completed(rawResult,{});},{
  projectFileIO:{async writeFile(path,body){
   if(blockListSave&&JSON.parse(body).referencePlanning?.versions.some(draft=>draft.basis.dialogueRevisionId))
    throw Object.assign(new Error('受控清单保存故障'),{code:'EIO'});
   return writeFile(path,body);
  }}
 });
 const {bytes,source}=await sourceFixture(f);
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#reference-button');
 assert.equal(page.$('#reference-planning').hidden,false);
 assert.ok(page.$('#reference-image-dialogue'),'组件分析提供看图入口');
 await page.click('#reference-image-dialogue');
 assert.equal(page.$('#project-dialogue').hidden,false);
 assert.match(page.$('#project-dialogue-image-source').textContent,/签到原图\.png.*结构.*640.*360/);
 page.$('#project-dialogue-input').value='拆出按钮底板和签到艺术标题，标出文字。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(f.api,f.path,item=>['completed','failed','unknown','blocked','limited'].includes(item.status));
 assert.equal(task.status,'completed',JSON.stringify(task.response.diagnostic));
 assert.equal(task.response.id,'resp_components');
 assert.equal(task.response.rawText,rawResult);
 assert.deepEqual(task.response.diagnostic,missingMediaDiagnostic);
 assert.deepEqual(task.response.usage,{input_tokens:12,output_tokens:17,total_tokens:29});
 assert.equal(task.validation.status,'valid');
 assert.equal(task.saveStatus,'saved');
 await page.poll();
 assert.equal(task.kind,'image-component-analysis');
 assert.equal(task.imageSource.id,source.id);
 assert.equal(task.imageSource.sha256,sourceSha256);
 assert.equal(task.imageSource.interfaceVersionId,source.id);
 assert.deepEqual(task.result.ordinaryTexts,result.ordinaryTexts);
 assert.deepEqual(task.result.artworkTexts,result.artworkTexts);
 assert.deepEqual(task.result.ambiguities,result.ambiguities);
 assert.equal(task.result.annotations[0].sourceReferenceId,source.id);
 assert.deepEqual(task.result.annotations[0].referenceBBox,[218,230,423,287]);
 assert.equal(task.result.annotations[0].includes,'蓝色底板；浅色描边');
 assert.deepEqual(task.result.annotations[0].repeatBoxes,[[10,230,215,287]]);
 assert.deepEqual(task.result.annotations[0].instanceDetails[1],{z:2,presentation:{grayscale:1},interactable:false});
 assert.equal(task.result.annotations[0].excludes,'确认文字；外部阴影');
 assert.equal(task.result.visualNotes,'金点紧邻标题描边；制作前核对金点是否单独成层');
 assert.equal(sent.length,1);
 assert.equal(sent[0].tools,undefined);
 assert.match(sent[0].input[0].content,/owner 必须逐字填写 JSON 字符串“独立文字层”。归属说明写入对应组件的 description/);
 assert.match(sent[0].input[0].content,/includes、excludes、visualNotes.*JSON 字符串.*10000 字符/);
 const parts=sent[0].input[1].content;
 const images=parts.filter(part=>part.type==='input_image');
 assert.equal(images.length,1);
 const [image]=images;
 assert.deepEqual(Buffer.from(image.image_url.split(',')[1],'base64'),bytes);
 const input=JSON.parse(parts.find(part=>part.type==='input_text').text);
 assert.equal(input.workflow?.name,'black-white-pair-ui-assets');
 assert.deepEqual(task.workflow,input.workflow);
 const original=await readFile(new URL('../../resources/component-workflow/'+input.workflow.version+'/references/component-identification.md',import.meta.url),'utf8');
 assert.ok(sent[0].input[0].content.includes(original));
 assert.equal(input.imageSource.sha256,source.sha256);
 assert.equal(input.target.interfaceVersionId,source.id);
 assert.match(input.requirements,/拆出按钮底板/);

 const revision=(await f.api(f.path)).revisions[0];
 const visible=page.$('#project-dialogue-revision-'+revision.id);
 assert.match(visible.children.map(node=>node.textContent).join(' '),/普通文字.*艺术字.*不确定项/);
 await page.click('#project-dialogue-list-'+revision.id);
 assert.equal(page.$('#project-dialogue').hidden,false);
 assert.match(page.$('#project-dialogue-feedback').textContent,/保存失败/);
 assert.deepEqual((await f.api('/api/projects/'+f.project.id)).referencePlanning.versions,[]);
 blockListSave=false;
 await page.click('#project-dialogue-list-'+revision.id);
 assert.equal(page.$('#reference-planning').hidden,false);
 assert.equal(page.$('#planning-result-step').hidden,false);
 const name=page.$('#component-name-C01');
 assert.equal(name.value,'主按钮底板');
 name.value='蓝色确认按钮底板';
 name.oninput();
 await page.click('#continuous-save');
 const path='/api/projects/'+f.project.id;
 const saved=await f.api(path);
 const draft=saved.referencePlanning.versions.at(-1);
 assert.equal(draft.rows[0].name,'蓝色确认按钮底板');
 assert.equal(draft.basis.dialogueRevisionId,revision.id);
 assert.equal(draft.basis.visualBasis.referenceId,source.id);
 assert.equal(draft.annotations[0].sourceSha256,source.sha256);
 assert.deepEqual(draft.annotations,task.result.annotations);
 assert.deepEqual(draft.ordinaryTexts,result.ordinaryTexts);
 assert.equal(draft.visualNotes,task.result.visualNotes);
 assert.deepEqual(saved.referencePlanning.approvals,[]);
 const rejected=await f.request(f.path+'/revise',{operationId:'manual-array-annotation',sourceRevisionId:revision.id,
  result:{...revision.result,annotations:[{...revision.result.annotations[0],includes:['人工标注']}]}});
 assert.equal(rejected.status,400);
 const rejectedOwner=await f.request(f.path+'/revise',{operationId:'manual-owner-with-note',sourceRevisionId:revision.id,
  result:{...revision.result,ordinaryTexts:[{...revision.result.ordinaryTexts[0],owner:ownerWithNote}]}});
 assert.equal(rejectedOwner.status,400);
 assert.equal((await f.api(f.path)).heads[revision.lineageId],revision.id);
 assert.equal((await f.api(path)).referencePlanning.versions.at(-1).digest,draft.digest);
 assert.equal(f.transportCalls(),0);
 await page.click('#reference-back');
 assert.equal(page.$('#reference-planning').hidden,true);
 await f.close();

 const reopened=await f.start();
 const after=await reopened.api(path+'/open',{});
 assert.deepEqual(after.referencePlanning.versions.at(-1),draft);
 assert.equal(after.referencePlanning.references.find(reference=>reference.id===source.id).sha256,sourceSha256);
 assert.deepEqual(Buffer.from(await (await reopened.request(path+'/references/'+source.id)).arrayBuffer()),bytes);
 const reopenedPage=await openDialogue(t,reopened.origin,f.project.id);
 assert.ok(reopenedPage.$('#project-dialogue-list-'+revision.id));
 assert.deepEqual((await reopened.api(f.path)).tasks,[task]);
 const recovered=(await reopened.api(f.path+'/recover',{taskId:task.id})).task;
 assert.equal(recovered.id,task.id);
 assert.equal(recovered.status,'completed');
 assert.deepEqual(recovered.response,task.response);
 assert.equal(sent.length,1);
});

test('原图读取失败、图片能力被拒和无媒体类型流的越界坐标均保全原图',async t=>{
 const sent=[],badResult=JSON.stringify({...result,annotations:[{
  ...result.annotations[0],referenceBBox:[218,230,641,287],includes:['底板'],excludes:['确认文字']
 }]});
 const f=await fixture(t,(_,options)=>{
  sent.push(JSON.parse(options.body));
  if(sent.length===1)return Response.json({error:{code:'subscription_sharing_unsupported_capability',param:'input_image'}},{status:400});
  return completed(badResult,{});
 });
 const {bytes,source}=await sourceFixture(f);
 const state=await f.api(f.path),context=state.context;
 const wrongSource=await f.request(f.path,imageRequest(context,source,'wrong-source',{imageReferenceId:f.project.id}));
 assert.equal(wrongSource.status,409);
 assert.equal((await f.api(f.path)).tasks.length,0);
 await writeFile(source.path,Buffer.from('受控源图读取故障'));
 await f.api(f.path,imageRequest(context,source,'unreadable'));
 const unreadable=await waitForTask(f.api,f.path,task=>task.status==='blocked');
 assert.equal(unreadable.code,'analysis-image-unreadable');
 assert.equal(unreadable.usageStatus,'not-dispatched');
 assert.equal(sent.length,0);
 await writeFile(source.path,bytes);

 await f.api(f.path,imageRequest(context,source,'unsupported'));
 const unsupported=await waitForTask(f.api,f.path,task=>task.status==='failed');
 assert.equal(unsupported.response.code,'subscription_sharing_unsupported_capability');
 assert.match(unsupported.message,/未接受本次图片输入/);
 await f.api(f.path,imageRequest(context,source,'invalid-box'));
 const invalid=await waitForTask(f.api,f.path,task=>task.id!==unsupported.id&&['failed','unknown','completed'].includes(task.status));
 assert.equal(invalid.status,'failed');
 assert.equal(invalid.validation.status,'invalid');
 assert.equal(invalid.response.status,'completed');
 assert.deepEqual(invalid.response.diagnostic,missingMediaDiagnostic);
 assert.equal(invalid.response.rawText,badResult);
 assert.equal(invalid.result,undefined);
 assert.equal(sent.length,2);
 assert.equal(f.transportCalls(),0);

 await f.close();
 const reopened=await f.start(),path='/api/projects/'+f.project.id;
 const project=await reopened.api(path+'/open',{});
 assert.deepEqual(project.referencePlanning.versions,[]);
 assert.deepEqual(project.referencePlanning.approvals,[]);
 assert.equal(project.referencePlanning.references[0].sha256,source.sha256);
 assert.deepEqual(Buffer.from(await (await reopened.request(path+'/references/'+source.id)).arrayBuffer()),bytes);
 assert.deepEqual((await reopened.api(f.path)).tasks.at(-1).response,invalid.response);
 const recovered=(await reopened.api(f.path+'/recover',{taskId:invalid.id})).task;
 assert.equal(recovered.id,invalid.id);
 assert.equal(recovered.status,'failed');
 assert.deepEqual(recovered.response,invalid.response);
 assert.equal(sent.length,2);
 const page=await openDialogue(t,reopened.origin,project.id);
 assert.match(page.$('#project-dialogue-history').children[0].children[2].textContent,/原图读取失败/);
 assert.match(page.$('#project-dialogue-history').children[1].children[2].textContent,/未接受本次图片输入/);
 assert.match(page.$('#project-dialogue-history').children[2].children[2].textContent,/格式未通过校验/);
});

test('原图分析拒绝无效文字归属、缺少排除依据及无效说明',async t=>{
 const longList=['蓝'.repeat(5000),'框'.repeat(5000)];
 const annotation=overrides=>[{...result.annotations[0],...overrides}];
 const ordinaryTexts=owner=>[{...result.ordinaryTexts[0],owner}];
 const cases={
  'owner-exclusion-on-different-component':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，包含确认'},{...result.rows[1],description:'签到艺术标题，不包含确认'}]},
  'owner-exclusion-in-different-clause':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，不包含阴影，包含确认'},result.rows[1]]},
  'owner-exclusion-not-established':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，目前无法排除确认文案'},result.rows[1]]},
  'owner-exclusion-undecided':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，是否排除确认文案待确认'},result.rows[1]]},
  'owner-exclusion-question':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，不包含确认？'},result.rows[1]]},
  'owner-exclusion-contradicted':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，不包含阴影但包含确认'},result.rows[1]]},
  'conflicting-owner-note':{ordinaryTexts:ordinaryTexts('独立文字层：实际已合入 C01，无法分离')},
  'unknown-owner-note':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案')},
  'unknown-owner-component':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C99')},
  'component-owned-text':{ordinaryTexts:ordinaryTexts('图片组件：确认按钮文案')},
  'empty-owner-note':{ordinaryTexts:ordinaryTexts('独立文字层：  ')},
  'long-owner-note':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，'+' '.repeat(200)+'不合入 C01')},
  'missing-owner-exclusion':{ordinaryTexts:ordinaryTexts('独立文字层：确认按钮文案，不合入 C01'),
   rows:[{...result.rows[0],description:'蓝色按钮底板，包含确认'},result.rows[1]]},
  'invalid-notes-type':{visualNotes:{text:'金点紧邻标题'}},
  'invalid-notes-list':{visualNotes:['金点紧邻标题',false]},
  'invalid-includes-list':{annotations:annotation({includes:['按钮底板',42]})},
  'invalid-excludes-list':{annotations:annotation({excludes:['确认文字','  ']})},
  'long-annotation-list':{annotations:annotation({includes:longList})},
  'long-notes-list':{visualNotes:longList}
 };
 let rawResult;
 const f=await fixture(t,()=>completed(rawResult,{}));
 const {source}=await sourceFixture(f);
 const context=(await f.api(f.path)).context;
 let lastTaskId;
 for(const [operationId,overrides] of Object.entries(cases)){
  rawResult=JSON.stringify({...result,...overrides});
  await f.api(f.path,imageRequest(context,source,operationId));
  const task=await waitForTask(f.api,f.path,item=>item.id!==lastTaskId&&['failed','unknown','completed'].includes(item.status));
  assert.equal(task.status,'failed',operationId);
  assert.equal(task.validation.status,'invalid',operationId);
  assert.equal(task.response.rawText,rawResult,operationId);
  assert.equal(task.result,undefined,operationId);
  lastTaskId=task.id;
 }
 assert.deepEqual((await f.api(f.path)).revisions,[]);
});

test('分析期间的人工清单修订保持当前，迟到的图片结果留在原图与原版本历史',async t=>{
 const sent=[];
 let release,notifyDispatch;
 const pending=new Promise(resolve=>{release=resolve;});
 const dispatched=new Promise(resolve=>{notifyDispatch=resolve;});
 t.after(()=>release());
 const f=await fixture(t,async(_,options)=>{
  sent.push(JSON.parse(options.body));
  if(sent.length===1)return completed();
  notifyDispatch();
  await pending;
  return completed(JSON.stringify({...result,rows:result.rows.map(row=>({...row,name:'迟到建议 '+row.name})),
   ordinaryTexts:[{...result.ordinaryTexts[0],owner:'独立文字层: 确认按钮文案，不合入 C01'}]}),{});
 });
 const {source,bytes}=await sourceFixture(f),context=(await f.api(f.path)).context;
 await f.api(f.path,imageRequest(context,source,'original-image'));
 const initial=await waitForTask(f.api,f.path,task=>task.status==='completed');
 assert.equal(initial.result.annotations[0].includes,'按钮底板');
 assert.equal(initial.result.annotations[0].excludes,'确认文字');
 assert.equal(initial.result.visualNotes,'');
 const body={revisionId:initial.revisionId,pageId:context.pageId};
 const [applied,duplicate]=await Promise.all([f.api(f.path+'/component-list',body),f.api(f.path+'/component-list',body)]);
 assert.equal(applied.project.referencePlanning.versions.length,1);
 assert.equal(duplicate.project.referencePlanning.versions.length,1);
 const draft=applied.project.referencePlanning.versions.at(-1);
 const page=await openDialogue(t,f.origin,f.project.id);
 await page.click('#project-dialogue-follow-'+initial.revisionId);
 page.$('#project-dialogue-input').value='请进一步核对艺术字描边。';
 await page.click('#project-dialogue-submit');
 const running=await waitForTask(f.api,f.path,task=>task.status==='running');
 assert.equal(running.sourceRevision.id,initial.revisionId);
 assert.equal(running.imageSource.sha256,source.sha256);
 await dispatched;
 const followInput=JSON.parse(sent[1].input[1].content.find(part=>part.type==='input_text').text);
 assert.equal(followInput.previousList.digest,draft.digest);
 assert.equal(followInput.previousList.rows[0].name,'主按钮底板');

 const path='/api/projects/'+f.project.id;
 const saved=await f.api(path+'/plan',{...draft,pageId:context.pageId,baseDigest:draft.digest,
  rows:draft.rows.map((row,index)=>index?row:{...row,name:'人工确认的按钮底板'})});
 const manual=saved.referencePlanning.versions.at(-1);
 release();
 const late=await waitForTask(f.api,f.path,task=>task.id===running.id&&task.status==='completed');
 assert.deepEqual(late.response.diagnostic,missingMediaDiagnostic);
 assert.match(late.message,/历史版本/);
 const state=await f.api(f.path);
 assert.equal(state.heads[initial.revisionId],initial.revisionId);
 const historical=state.revisions.find(revision=>revision.id===late.revisionId);
 assert.equal(historical.parentRevisionId,initial.revisionId);
 assert.equal(historical.result.rows[0].name,'迟到建议 主按钮底板');
 assert.deepEqual(historical.result.ordinaryTexts,result.ordinaryTexts);
 const stale=await f.request(f.path+'/component-list',{revisionId:late.revisionId,pageId:context.pageId});
 assert.equal(stale.status,409);
 assert.equal((await f.api(path)).referencePlanning.versions.at(-1).digest,manual.digest);
 assert.equal(sent.length,2);
 await f.close();

 const reopened=await f.start(),project=await reopened.api(path+'/open',{});
 assert.equal(project.referencePlanning.versions.at(-1).rows[0].name,'人工确认的按钮底板');
 assert.deepEqual(Buffer.from(await (await reopened.request(path+'/references/'+source.id)).arrayBuffer()),bytes);
 assert.equal((await reopened.api(f.path)).revisions.find(revision=>revision.id===late.revisionId).parentRevisionId,initial.revisionId);
});

test('原图分析可定位缺失与越界的成员，保持原修订',async t=>{
 let output;
 const f=await fixture(t,()=>completed(JSON.stringify(output)));
 const {source}=await sourceFixture(f),{context}=await f.api(f.path);
 for(const [id,annotations] of [['missing',[]],['outside',[{...result.annotations[0],referenceBBox:[0,0,641,200]}]]]){
  output={...result,annotations};
  await f.api(f.path,imageRequest(context,source,id));
  const task=await waitForTask(f.api,f.path,item=>item.id===id&&item.status==='failed');
  assert.match(task.message,/C01/);
 }
 assert.deepEqual((await f.api(f.path)).revisions,[]);
});

test('开发版切换后同一张原图的新分析采用现行规则，回退和重开保留三次分析',async t=>{
 const home=await mkdtemp(join(tmpdir(),'ls-release-analysis-'));
 t.after(()=>rm(home,{recursive:true,force:true}));
 const skillsDirectory=join(home,'skills'),name='black-white-pair-ui-assets';
 const root=join(skillsDirectory,name);
 await cp('resources/component-workflow/'+name+'-2026-12-16-optimized',root,{recursive:true});
 const rule='受控版本标记：按深色轮廓定位操作区。';
 await appendFile(join(root,'references/component-identification.md'),'\n'+rule);
 const sent=[];
 const f=await fixture(t,(_,options)=>{sent.push(JSON.parse(options.body));return completed();},
  {workflowDevelopment:{skillsDirectory,directory:join(home,'candidates')}});
 const {source}=await sourceFixture(f);
 const analyze=async id=>{
  const {context}=await f.api(f.path);
  await f.api(f.path,imageRequest(context,source,id));
  const task=await waitForTask(f.api,f.path,item=>['completed','failed','unknown','blocked'].includes(item.status));
  assert.equal(task.status,'completed',task.response?.diagnostic?.message);
  assert.equal(task.imageSource.sha256,sourceSha256);
  return task;
 };
 const initial=await analyze('before-switch');
 const status=await f.api('/api/image-runtime');
 const {sourceFingerprint}=status.development.find(item=>item.name===name);
 const command=(action,params)=>f.api('/api/image-runtime/workflows',{name,action,...params});
 const {id,fingerprint}=await command('sync',{sourceFingerprint});
 const validated=await command('validate',{id});
 assert.equal(validated.status,'passed',validated.message);
 await command('activate',{id,fingerprint});
 const current=await analyze('active-version');
 assert.equal(current.workflow.fingerprint,fingerprint);
 await command('rollback',initial.workflow);
 const previous=await analyze('after-rollback');
 assert.deepEqual(previous.workflow,initial.workflow);
 assert.deepEqual(sent.map(request=>request.input[0].content.includes(rule)),[false,true,false]);
 for(const request of sent)assert.deepEqual(request.input[1].content.filter(item=>item.type==='input_image'),
  sent[0].input[1].content.filter(item=>item.type==='input_image'));
 await f.close();
 const reopened=await f.start();
 await reopened.api('/api/projects/'+f.project.id+'/open',{});
 const history=await reopened.api(f.path);
 for(const original of [initial,current,previous]){
  const task=history.tasks.find(item=>item.id===original.id);
  assert.deepEqual(task.workflow,original.workflow);
  assert.deepEqual(task.imageSource,original.imageSource);
  assert.deepEqual(task.result,original.result);
 }
 assert.equal(sent.length,3);
});
