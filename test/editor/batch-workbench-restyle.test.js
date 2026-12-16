import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-batch-restyle-')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'content-type':'application/json','x-layerscene-token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 }
 async function ok(path,body){const {status,value}=await call(path,body);assert.equal(status,200,JSON.stringify(value));return value;}
 async function artifact(path,bytes){await writeFile(path,bytes);return {path,sha256:hash(bytes)};}
 const sourceDir=join(root,'sources');
 await mkdir(sourceDir);
 const sample=await artifact(join(sourceDir,'sample.png'),solidPng(20,16));
 const base=await artifact(join(sourceDir,'office.png'),solidPng(24,16));
 const popup=await artifact(join(sourceDir,'claim.png'),solidPng(25,16));
 const loading=await artifact(join(sourceDir,'loading.png'),solidPng(26,16));
 const inputs=[sample,base,popup,loading];
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:inputs.map(({path},index)=>({
  filePath:path,...(index===1?{businessState:'可领取'}:index===2?{businessState:'已领取'}:{})}))});
 const prefix=`/api/batch-workbench/${batch.id}`,style=prefix+'/style',restyle=prefix+'/restyle';
 const [sampleItem,baseItem,popupItem,loadingItem]=batch.items;
 const explorationId=randomUUID(),operationId=randomUUID(),decisionId=randomUUID();
 const promptPath=(await artifact(join(root,'sample.md'),'暖纸面与铜制按钮')).path;
 const result=await artifact(join(root,'sample-result.png'),solidPng(32,22));
 await ok(style+'/propose',{operationId:explorationId,selection:'manual',itemId:sampleItem.id,sourceId:sampleItem.sources[0].id,instructions:'暖纸面与铜制按钮',limit:1});
 await ok(style+'/approve',{explorationId});
 await ok(style+'/begin',{explorationId,operationId,promptPath,scope:'整图换风格'});
 await ok(style+'/return',{explorationId,operationId,resultPath:result.path});
 await ok(style+'/review',{operationId:decisionId,candidateId:operationId,remainingItemIds:[baseItem.id,popupItem.id,loadingItem.id],limit:4});
 const {reference}=await ok(style+'/lock',{decisionId});
 const candidateDir=join(root,'candidate'),promptDir=join(root,'提示词'),outputDir=join(root,'ai生成');
 await Promise.all([candidateDir,promptDir,outputDir].map(path=>mkdir(path)));
 const page=(stem,source)=>({stem,source,requirement_version:'v1',status:'prompt_ready',versions:{v1:{limit:3}}});
 const job={schema_version:5,source_dir:sourceDir,candidate_dir:candidateDir,prompt_dir:promptDir,output_dir:outputDir,
  style_ref:{path:reference.pinnedPath,sha256:reference.image.sha256},
  decisions:{delivery:'image',target:'keep',layout:'in_place',language:'original',style:'沿锁定样图'},
  items:[page('office',base),{...page('claim',popup),base_stem:'office'},page('loading',loading)],
  calls:[],budget:{batch_limit:4,page_limit:3}};
 const manifestPath=join(root,'ui-style-job.json');
 await artifact(manifestPath,JSON.stringify(job));
 return {root,origin,batch,prefix,restyle,call,ok,reference,result,manifestPath,job,artifact,baseItem,popupItem,loadingItem};
}

test('单页和整批共用最新锁定参考、冻结范围及唯一原清单',async t=>{
 const f=await fixture(t),bind={referenceId:f.reference.id,manifestPath:f.manifestPath};
 const other=join(f.root,'other-ui-style-job.json');
 await f.artifact(other,JSON.stringify({...f.job,style_ref:f.result}));
 assert.equal((await f.call(f.restyle+'/bind',{...bind,manifestPath:other})).status,409);
 await f.artifact(other,JSON.stringify({...f.job,calls:[{id:'1'.repeat(32)}]}));
 assert.equal((await f.call(f.restyle+'/bind',{...bind,manifestPath:other})).status,409);
 const result=await f.ok(f.restyle+'/bind',bind);
 assert.equal(result.production.reference.pinnedPath,f.reference.pinnedPath);
 assert.equal(result.production.manifestPath,f.manifestPath);
 assert.equal(result.production.limit,4);
 assert.equal(result.production.used,0);
 await f.artifact(other,JSON.stringify(f.job));
 assert.equal((await f.call(f.restyle+'/bind',{...bind,manifestPath:other})).status,409);
 const selected=await f.ok(f.restyle+'/select',{referenceId:f.reference.id,operationId:randomUUID(),itemIds:[f.loadingItem.id],finishAtVisuals:true});
 assert.deepEqual(selected.production.selection.itemIds,[f.loadingItem.id]);
 const claim=await f.ok(f.prefix+'/chat-execution/claim',{kind:'visuals',approvalId:f.reference.id});
 assert.deepEqual(claim.requests[0].scope.items.map(item=>item.itemId),[f.loadingItem.id]);
 assert.deepEqual(claim.requests[0].scope.workflow,f.reference.workflow);
 const receiptBody={requestId:claim.dispatch.requestId,authorization:claim.dispatch.authorization};
 await f.ok(f.prefix+'/chat-execution/receipt',{...receiptBody,stage:'started'});
 await f.ok(f.prefix+'/chat-execution/receipt',{...receiptBody,stage:'failed',reason:'已确认未派发'});
 const all=await f.ok(f.restyle+'/select',{referenceId:f.reference.id,operationId:randomUUID(),finishAtVisuals:false});
 assert.deepEqual(all.production.selection.itemIds,[f.baseItem.id,f.popupItem.id,f.loadingItem.id]);
 const reread=await f.ok(f.restyle);
 assert.equal(reread.production.manifestPath,f.manifestPath);
 assert.equal(reread.production.selection.finishAtVisuals,false);
 const config=join(f.root,'canvas.json'),plugin=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
 await f.artifact(config,JSON.stringify({mode:'canvas',origin:f.origin}));
 const {stdout}=await run(process.execPath,[plugin,'--canvas-config',config,'--call',JSON.stringify({name:'layerscene_batch_visuals',
  arguments:{action:'read',batchId:f.batch.id}})],{windowsHide:true});
 const receipt=JSON.parse(stdout);
 assert.equal(receipt.reference.image.sha256,f.reference.image.sha256);
 assert.equal(receipt.production.manifestPath,f.manifestPath);
 const {workflow,resources}=await f.ok('/api/canvas/restyle/workflow',{});
 assert.deepEqual(receipt.workflow,workflow);
 assert.deepEqual(receipt.resources,resources);
 assert.deepEqual(receipt.production.workflow,workflow);
 assert.deepEqual(f.reference.workflow,workflow);
 for(const name of ['SKILL.md','references/screen-checkpoints.md','scripts/ui_style_job.py'])
  assert.equal(hash(await readFile(receipt.resources[name])),workflow.files[name]);
});


const run=promisify(execFile);
async function prepareSkill(f,{sampleBase=false}={}){
 const {resources}=await f.ok(f.restyle);
 const script=resources['scripts/ui_style_job.py'];
 const execute=async(path,...args)=>(await run(process.env.LAYERSCENE_PYTHON||'python',['-B',path,...args],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}})).stdout;
 const command=(...args)=>execute(script,...args);
 const verify=(...args)=>execute(resources['scripts/verify_ui_output.py'],...args);
 const sourceDir=join(f.root,'制作源图'),manifestPath=join(f.root,'真实原清单.json');
 await mkdir(sourceDir);
 if(sampleBase)await copyFile(f.reference.source.path,join(sourceDir,'sample.png'));
 for(const item of f.job.items){
  await copyFile(item.source.path,join(sourceDir,`${item.stem}.png`));
  await f.artifact(join(f.job.prompt_dir,`${item.stem}.md`),'沿锁定的样图重绘，并保留原内容和必要状态。');
 }
 await command('init','--source-dir',sourceDir,'--manifest',manifestPath,'--style-ref',f.reference.pinnedPath,
  '--prompt-dir',f.job.prompt_dir,'--output-dir',f.job.output_dir,'--candidate-dir',f.job.candidate_dir,
  '--batch-limit','4','--budget-note','本轮范围内最多 4 次','--decision','delivery=image','--decision','target=keep',
  '--decision','layout=in_place','--decision','language=original','--decision','style=沿锁定样图');
 await command('configure',manifestPath,'--stem','claim','--kind','modal_panel','--family','office','--base-stem',sampleBase?'sample':'office',
  '--semantic-changed-region','2,2,14,10','--text','领取','--state','已领取','--note','保留底图，仅编辑前景弹窗');
 await command('configure',manifestPath,'--stem','loading','--kind','loading');
 const paint=(base,path)=>execute('-c','from PIL import Image;import sys;i=Image.open(sys.argv[1]);i.putpixel((5,5),(12,30,100,255));i.save(sys.argv[2])',base,path);
 return {manifestPath,command,sourceDir,verify,paint};
}

test('先核对未知原调用，复核具体缺陷后使用原额度返修，保留审美待决',async t=>{
 const f=await fixture(t),skill=await prepareSkill(f),referenceId=f.reference.id;
 const bound=await f.ok(f.restyle+'/bind',{referenceId,manifestPath:skill.manifestPath});
 const selectionId=bound.production.selection.id;
 const begin=(item,stem,extras={})=>({referenceId,selectionId,itemId:item.id,operationId:randomUUID(),plan:{
  route:'first_redraw',method:'full_screen_generate',edit_object:join(skill.sourceDir,`${stem}.png`),
  tool:'image_gen',scope:'仅重绘当页全部可见视觉',base_compatibility:'原图及锁定样图已核对',
 },...extras});
 assert.equal((await f.call(f.restyle+'/begin',begin(f.popupItem,'claim'))).status,409);
 const loadingRequest=begin(f.loadingItem,'loading');
 const first=await f.ok(f.restyle+'/begin',loadingRequest),callId=first.dispatch.callId;
 assert.equal(first.dispatch.maySubmit,true);
 assert.equal((await f.ok(f.restyle+'/begin',loadingRequest)).dispatch.maySubmit,false);
 assert.equal((await f.call(f.restyle+'/begin',begin(f.baseItem,'office'))).status,409);
 const recovered=await f.ok(f.restyle+'/recover',{runId:referenceId,callId});
 assert.equal(recovered.recovery.call.id,callId);
 assert.equal(recovered.recovery.status,'submitted');
 assert.equal(recovered.production.used,1);
 const blocked=await f.call(f.prefix+'/chat-execution/claim',{kind:'visuals',approvalId:referenceId});
 assert.equal(blocked.status,409);
 assert.match(blocked.value.error,/核对原调用/);
 assert.deepEqual((await f.ok(f.prefix+'/chat-execution')).requests,[]);
 const ui=await openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}#batch-restyle-${f.loadingItem.id}`,
  modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>ui.dispose());
 const pendingPage=await ui.waitFor(()=>ui.$('#batch-restyle-'+f.loadingItem.id));
 assert.ok(pendingPage.querySelectorAll('p').some(row=>row.textContent.includes(callId)));
 assert.ok(pendingPage.querySelectorAll('button').some(button=>button.textContent==='核对原调用'));
 assert.ok(ui.$('#batch-restyle').querySelectorAll('p').some(row=>row.textContent.includes(f.reference.workflow.version)));
 const firstPng=await f.artifact(join(f.root,'首次原返回.png'),solidPng(31,18));
 await f.ok(f.restyle+'/recover',{runId:referenceId,callId,resultPath:firstPng.path});
 await skill.command('review',skill.manifestPath,'--call-id',callId,'--defect','loading-label','--outcome','no_improvement','--note','将加载文字写成了载入。');
 const repair={...begin(f.loadingItem,'loading'),plan:{...loadingRequest.plan,route:'semantic_repair',method:'full_canvas_edit',
  scope:'仅将载入修为加载，保持其余区域',edit_object:join(f.job.candidate_dir,'calls',callId,'raw.png')}};
 assert.equal((await f.call(f.restyle+'/begin',repair)).status,409);
 await f.ok(f.restyle+'/issue',{runId:referenceId,callId,kind:'taste',note:'标题字重交由用户选择。'});
 assert.equal((await f.call(f.restyle+'/begin',repair)).status,409);
 await f.ok(f.restyle+'/issue',{runId:referenceId,callId,kind:'specific',defect:'loading-label',note:'对照候选，加载文字错成载入。'});
 await skill.command('configure',skill.manifestPath,'--stem','loading','--semantic-changed-region','2,2,16,8','--text','加载');
 const next=await f.ok(f.restyle+'/begin',repair);
 assert.equal(next.production.used,2);
 assert.notEqual(next.dispatch.callId,callId);
 assert.deepEqual(await readFile(join(f.job.candidate_dir,'calls',callId,'raw.png')),await readFile(firstPng.path));
 assert.equal((await f.call(f.restyle+'/begin',begin(f.baseItem,'office',{inFlightCallIds:[next.dispatch.callId]}))).status,409);
 const coordinatorLease=next.dispatch.coordinatorLease;
 const live=await f.ok(f.restyle+'/begin',begin(f.baseItem,'office',{coordinatorLease,inFlightCallIds:[next.dispatch.callId]}));
 assert.equal(live.production.used,3);
 assert.equal((await f.call(f.restyle+'/begin',begin(f.popupItem,'claim',{coordinatorLease,inFlightCallIds:[next.dispatch.callId,live.dispatch.callId]}))).status,409);
});

async function qualify(f,skill,item,stem,plan,selectionId,bytes,originalDispatch){
 const referenceId=f.reference.id;
 const dispatch=originalDispatch??(await f.ok(f.restyle+'/begin',{referenceId,selectionId,itemId:item.id,operationId:randomUUID(),plan})).dispatch;
 const callId=dispatch.callId,{path:resultPath}=await f.artifact(join(f.root,`${callId}-original-return.png`),bytes);
 await f.ok(f.restyle+'/recover',{runId:referenceId,callId,resultPath});
 const job=JSON.parse(await readFile(skill.manifestPath,'utf8')),page=job.items.find(row=>row.stem===stem);
 const call=job.calls.find(row=>row.id===callId),candidate=call.result,reportPath=join(f.job.candidate_dir,`${callId}-review.json`);
 // Synthetic returned PNGs exercise the real report, component sync and promotion interfaces.
 const checks=['function_text_values','state_and_layering','composition_and_style','style_reference_fidelity','source_style_residue',
  'component_redesign_completeness','seams_and_color_fringe','safety'];
 const roles=['background','subjects','icons','text','frames','buttons','effects'];
 const dependent=call.method==='full_canvas_edit';
 if(dependent)checks.push('base_visual_continuity','foreground_base_style_cohesion');
 await skill.verify('--input',candidate.path,'--role','candidate','--candidate-dir',f.job.candidate_dir,'--method',call.method,
  '--manifest',skill.manifestPath,'--manifest-stem',stem,'--style-ref',f.reference.pinnedPath,'--report',reportPath,
  '--review-note','受控色块样本，仅验证工作记录关联。','--style-risk','受控测试样本。','--style-anchor','受控色块表面',
  ...checks.flatMap(check=>['--visual-check',check]),...roles.flatMap(role=>[`--redesign-evidence-${role}`,'受控样本不含实际游戏组件。']),
  ...(dependent?['--base',plan.edit_object,'--region','2,2,14,10']:[]));
 const report=JSON.parse(await readFile(reportPath,'utf8'));
 const {path:componentPath}=await f.artifact(join(f.job.candidate_dir,`${callId}-components.json`),JSON.stringify({schema_version:1,item_id:stem,
  image_sha256:candidate.sha256,source_sha256:page.source.sha256,spec_sha256:report.review_inputs.spec_sha256,coordinate_space:'source',
  canvas_size:page.source_size,components:[{id:'C01',name:'测试色块',role:'button'}],review_note:'受控测试样本'}));
 await skill.command('review',skill.manifestPath,'--call-id',callId,'--verification',reportPath);
 await skill.command('sync-components',skill.manifestPath,'--stem',stem,'--file',componentPath);
 await skill.command('mark',skill.manifestPath,'--stem',stem,'--status','accepted','--promote-from',candidate.path,'--verification',reportPath);
 const {output,components}=JSON.parse(await readFile(skill.manifestPath,'utf8')).items.find(row=>row.stem===stem);
 return {itemId:item.id,callId,sha256:output.sha256,expectedAdoptionId:null,output,components};
}

test('原工程确认正式稿的单页返修，原工作台仅在新限额内编辑原候选',async t=>{
 const f=await fixture(t),skill=await prepareSkill(f),referenceId=f.reference.id;
 await skill.command('configure',skill.manifestPath,'--stem','loading','--semantic-changed-region','2,2,14,10');
 const bound=await f.ok(f.restyle+'/bind',{referenceId,manifestPath:skill.manifestPath});
 const originalPlan={route:'first_redraw',method:'full_screen_generate',tool:'image_gen',
  scope:'整屏可见内容',base_compatibility:'已核对页面和样图'};
 const accepted=await qualify(f,skill,f.loadingItem,'loading',{...originalPlan,edit_object:join(skill.sourceDir,'loading.png')},
  bound.selection.id,solidPng(36,24));
 const other=await qualify(f,skill,f.baseItem,'office',{...originalPlan,edit_object:join(skill.sourceDir,'office.png')},
  bound.selection.id,solidPng(37,24));
 const {output,components,...choice}=accepted;
 const archive=await f.ok(f.restyle+'/adopt',{runId:referenceId,operationId:randomUUID(),choices:[choice]});
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),createProject:true,
  filePath:f.job.items.find(item=>item.stem==='loading').source.path});
 const project='/api/projects/'+projectId,route=project+'/screen-review',batchId=f.batch.id;
 const attachment=await f.ok(project+'/batch-attachments/preview',{batchId});
 const selections=attachment.rows.map(({itemId})=>({itemId,pageId:itemId===f.loadingItem.id?pageId:null}));
 await f.ok(project+'/batch-attachments/apply',{batchId,previewDigest:attachment.previewDigest,selections});
 const {pages:[page]}=await f.ok(route+'?batchId='+batchId);
 const candidate=page.candidates.find(candidate=>candidate.callId===accepted.callId),candidateId=candidate.id;
 const scope={kind:'page',pageId},choices=[{pageId,candidateId}];
 const adopted=await f.ok(route,{action:'preview',batchId,scope,choices});
 await f.ok(route,{action:'adopt',batchId,scope,choices,digest:adopted.digest,operationId:randomUUID()});
 const note='核对进度框后，仅调整进度框边缘。';
 await f.ok(route,{action:'repair',batchId,pageId,candidateId,note,operationId:randomUUID()});
 const request={batchId,pageId,candidateId,callLimit:1};
 const preview=await f.ok(route,{...request,action:'repair-preview'});
 assert.deepEqual([preview.pageCount,preview.newImageCalls,preview.candidate.sha256],[1,1,accepted.sha256]);
 const previewCommit={...request,action:'repair-schedule',digest:preview.digest};
 assert.equal((await f.call(route,{...previewCommit,callLimit:2,operationId:randomUUID()})).status,409);
 const address=new URL(f.origin);
 address.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId,screenReview:'1'});
 const ui=await openEditorPage({origin:address.href});t.after(()=>ui.dispose());
 await ui.click('#project-screen-review-preview-repair-'+candidateId);
 assert.match(ui.$('#project-screen-review-confirmation').children.map(node=>node.textContent).join(' '),/核对 1 页返修.*新增生图上限 1 次/,
  JSON.stringify({open:ui.$('#project-screen-review').open,status:ui.$('#project-screen-review-status').textContent}));
 await ui.click('#project-screen-review-confirm-repair');
 const screen=await f.ok(route+'?batchId='+batchId);
 const receipt=screen.receipts.find(receipt=>receipt.action==='repair-schedule');
 assert.ok(receipt,ui.$('#project-screen-review-status').textContent);
 const link=ui.$('#project-screen-review-confirmation').querySelector('a');
 assert.equal(new URL(link.href).searchParams.get('pageId'),pageId);
 const input={...previewCommit,operationId:receipt.id};
 assert.deepEqual(await f.ok(route,input),receipt);
 assert.deepEqual(receipt.pages.map(({itemId})=>itemId),[f.loadingItem.id]);
 assert.match(receipt.workbenchHref,/#batch-restyle-/);
 const ready=await f.ok(f.restyle);
 assert.deepEqual(ready.selection.itemIds,[f.loadingItem.id]);
 assert.notEqual(ready.production.rows.find(row=>row.source.itemId===f.loadingItem.id).version,'v1');
 assert.equal(ready.production.rows.find(row=>row.source.itemId===f.baseItem.id).activeCall,other.callId);
 assert.equal(ready.production.used,2);
 assert.deepEqual(await f.ok(f.prefix+'/resume/'+archive.adoption.entries[0].id+'/image'),solidPng(36,24));
 const switchInput={referenceId,operationId:randomUUID(),itemIds:[f.baseItem.id],finishAtVisuals:false};
 const resumeInput={referenceId,operationId:receipt.id,itemIds:[f.loadingItem.id],finishAtVisuals:false,projectId};
 await f.ok(f.restyle+'/select',switchInput);
 const resumed=await f.ok(f.restyle+'/select',resumeInput);
 assert.equal(resumed.selection.id,receipt.id);
 assert.equal(resumed.production.used,2);
 assert.deepEqual((await f.ok(f.prefix+'/chat-execution')).requests,[]);
 await f.ok(f.restyle+'/select',{...switchInput,operationId:randomUUID()});
 const workbenchUI=await openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${batchId}#batch-restyle-${f.loadingItem.id}`,
  modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>workbenchUI.dispose());
 const resume=await workbenchUI.waitFor(()=>workbenchUI.$('#batch-restyle-'+f.loadingItem.id)?.querySelectorAll('button')
  .find(button=>button.textContent==='恢复已确认返修'));
 await resume.onclick();
 assert.equal((await f.ok(f.restyle)).selection.id,receipt.id);
 const chat=f.prefix+'/chat-execution',claimed=await f.ok(chat+'/claim',{kind:'visuals',approvalId:referenceId});
 assert.deepEqual(claimed.requests[0].scope.items.map(({itemId})=>itemId),[f.loadingItem.id]);
 assert.equal(claimed.requests[0].scope.limit,1);
 assert.ok(claimed.dispatch.prompt.includes(note));
 const {requestId,authorization}=claimed.dispatch;
 await f.ok(chat+'/receipt',{requestId,authorization,stage:'started'});
 assert.equal((await f.call(f.restyle+'/select',{...switchInput,operationId:randomUUID()})).status,409);
 assert.equal((await f.ok(f.restyle)).selection.id,receipt.id);
 const ref=ready.production.rows.find(row=>row.source.itemId===f.loadingItem.id).candidates.find(row=>row.callId===accepted.callId);
 const before={referenceId,selectionId:receipt.id,itemId:f.loadingItem.id,operationId:randomUUID(),plan:{...originalPlan,
  route:'semantic_repair',method:'full_canvas_edit',scope:note,edit_object:ref.image.path}};
 assert.equal((await f.call(f.restyle+'/begin',{...before,itemId:f.baseItem.id})).status,409);
 const dispatch=await f.ok(f.restyle+'/begin',before);
 assert.equal(dispatch.dispatch.maySubmit,true);
 assert.equal(dispatch.dispatch.images.edit_object.sha256,accepted.sha256);
 const replacementPath=join(f.root,'返修图.png');
 await skill.paint(ref.image.path,replacementPath);
 const updated=await qualify(f,skill,f.loadingItem,'loading',before.plan,receipt.id,await readFile(replacementPath),dispatch.dispatch);
 await f.ok(chat+'/receipt',{requestId,authorization,stage:'completed'});
 assert.equal((await f.call(f.restyle+'/begin',{...before,operationId:randomUUID()})).status,409);
 const {pages:[repaired]}=await f.ok(route+'?batchId='+batchId);
 assert.equal(repaired.selection.sha256,accepted.sha256);
 const selected=repaired.candidates.find(candidate=>candidate.callId===updated.callId);
 const adoptInput={batchId,scope,choices:[{pageId,candidateId:selected.id}]};
 const next=await f.ok(route,{action:'preview',...adoptInput});
 await f.ok(route,{action:'adopt',...adoptInput,digest:next.digest,operationId:randomUUID()});
 assert.equal((await f.ok(route+'?batchId='+batchId)).pages[0].selection.sha256,updated.sha256);
 assert.equal((await f.ok(f.restyle)).production.rows.find(row=>row.source.itemId===f.baseItem.id).activeCall,other.callId);
});

test('工作台核对正式图与同名组件，并沿同一采用稿进入组件分析',async t=>{
 const f=await fixture(t),skill=await prepareSkill(f),referenceId=f.reference.id;
 await skill.command('configure',skill.manifestPath,'--stem','office','--semantic-changed-region','2,2,14,10');
 const bound=await f.ok(f.restyle+'/bind',{referenceId,manifestPath:skill.manifestPath});
 const chat=f.prefix+'/chat-execution',authorization={kind:'visuals',approvalId:referenceId};
 const first=(await f.ok(chat+'/claim',authorization)).dispatch;
 const reply=({requestId,authorization},stage)=>f.ok(chat+'/receipt',{requestId,authorization,stage});
 await reply(first,'started');
 const plan={route:'first_redraw',method:'full_screen_generate',edit_object:join(skill.sourceDir,'office.png'),
  tool:'image_gen',scope:'整屏可见内容',base_compatibility:'已核对页面和样图'};
 const bytes=solidPng(36,24),selectionId=bound.production.selection.id;
 const base=await qualify(f,skill,f.baseItem,'office',plan,selectionId,bytes);
 assert.equal((await reply(first,'completed')).requests[0].status,'completed');
 const {production}=await f.ok(f.restyle),page=production.rows.find(row=>row.source.itemId===f.baseItem.id);
 assert.ok(page.candidates[0].files,page.candidates[0].warning);
 assert.equal(page.candidates[0].files.formal.path,base.output.path);
 assert.equal(page.candidates[0].files.components.path,base.components.path);
 assert.deepEqual(await f.ok(page.candidates[0].imageUrl),bytes);
 const claim={referenceId,selectionId,itemId:f.popupItem.id,operationId:randomUUID(),plan:{...plan,
  route:'family_extension',method:'full_canvas_edit',edit_object:base.output.path,scope:'只修改已领取弹窗区域'}};
 const waiting=await f.call(f.restyle+'/begin',claim);
 assert.equal(waiting.status,409);
 assert.match(waiting.value.error,/正式晋级和采用/);
 const pick=({itemId,callId,sha256,expectedAdoptionId})=>({itemId,callId,sha256,expectedAdoptionId});
 const adopt={runId:referenceId,operationId:randomUUID(),choices:[pick(base)]};
 const result=await f.ok(f.restyle+'/adopt',adopt);
 assert.equal(result.nextAfterAdoptionId,adopt.operationId);
 const afterAdoptionId=adopt.operationId;
 const next=await f.ok(chat+'/claim',{...authorization,afterAdoptionId});
 const continuation=next.dispatch;
 assert.deepEqual(next.requests[1].scope.items.map(item=>item.itemId),[f.popupItem.id]);
 assert.equal((await f.ok(chat+'/claim',{...authorization,afterAdoptionId})).dispatch,undefined);
 await reply(continuation,'started');
 assert.equal((await f.call(chat+'/receipt',{requestId:continuation.requestId,authorization:continuation.authorization,stage:'completed'})).status,409);
 const entry=result.adoption.entries[0];
 assert.equal(entry.artifact.sha256,base.sha256);
 assert.equal(entry.provenance.components.sha256,base.components.sha256);
 assert.equal(entry.adoption.callId,base.callId);
 const resumed=await f.ok(f.prefix+'/resume');
 assert.deepEqual(resumed.items.find(item=>item.id===f.baseItem.id).stage,{kind:'component-analysis',basisId:entry.id});
 assert.deepEqual(await f.ok(f.prefix+'/resume/'+entry.id+'/image'),bytes);
 const listPath=entry.artifact.path.replace(/\.png$/,'(组件列表).md');
 await f.artifact(listPath,['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',
  '| C01 | 领取按钮 | 包含按钮底板，排除文字。 | 透明PNG | claim-button |'].join('\n'));
 const listed=await f.ok(f.prefix+'/resume',{action:'register',itemId:f.baseItem.id,kind:'list',basisId:entry.id,filePath:listPath});
 const listId=listed.entries.find(row=>row.kind==='list').id;
 assert.equal((await f.ok(f.restyle+'/adopt',adopt)).adoption.entries[0].id,entry.id);
 const dispatch=(await f.ok(f.restyle+'/begin',claim)).dispatch;
 assert.equal(dispatch.maySubmit,true);
 const variantFile=join(f.root,'controlled-variant.png');
 await skill.paint(base.output.path,variantFile);
 const variant=await qualify(f,skill,f.popupItem,'claim',claim.plan,selectionId,await readFile(variantFile),dispatch);
 assert.equal((await reply(continuation,'completed')).requests[1].status,'completed');
 const variantAdoption=(await f.ok(f.restyle+'/adopt',{runId:referenceId,operationId:randomUUID(),choices:[pick(variant)]})).adoption.entries[0];
 assert.deepEqual(variantAdoption.adoption.dependencies.map(dependency=>dependency.adoptionId),[entry.id]);
 const shared=await f.ok(f.restyle+'/share',{operationId:randomUUID(),name:'官职',itemIds:[f.baseItem.id,f.popupItem.id],parts:['相同的底图']});
 assert.deepEqual(shared.shares[0].states.map(state=>state.businessState),['可领取','已领取']);
 assert.deepEqual(shared.shares[0].states.map(state=>state.adoptionId),[entry.id,variantAdoption.id]);
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),createProject:true,
  filePath:f.job.items[0].source.path,businessState:f.baseItem.businessState});
 const {pageId:variantPageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),projectId,
  filePath:f.job.items[1].source.path,businessState:f.popupItem.businessState});
 const batchId=f.batch.id,project='/api/projects/'+projectId,screen=project+'/screen-review';
 const attachment=await f.ok(project+'/batch-attachments/preview',{batchId});
 await f.ok(project+'/batch-attachments/apply',{batchId,previewDigest:attachment.previewDigest,
  selections:attachment.rows.map(({itemId})=>({itemId,pageId:itemId===f.baseItem.id?pageId:itemId===f.popupItem.id?variantPageId:null}))});
 const {pages}=await f.ok(screen+'?batchId='+batchId);
 const candidateId=pages.find(page=>page.pageId===pageId).candidates.find(candidate=>candidate.callId===base.callId).id;
 const note='仅修整底图外框，弹窗继续核对同一底图。';
 await f.ok(screen,{action:'repair',batchId,pageId,candidateId,note,operationId:randomUUID()});
 const input={batchId,pageId,candidateId,callLimit:1};
 const preview=await f.ok(screen,{...input,action:'repair-preview'});
 assert.deepEqual(preview.dependents.map(({itemId,pageId})=>[itemId,pageId]),[[f.popupItem.id,variantPageId]]);
 assert.deepEqual(preview.impact.lists.map(list=>list.id),[listId]);
 assert.deepEqual(preview.impact.shares.map(share=>share.id),[shared.shares[0].id]);
 assert.equal((await f.ok(f.restyle)).production.rows.find(row=>row.stem==='claim').status,'accepted');
 assert.equal((await f.call(screen,{...input,action:'repair-schedule',digest:'0'.repeat(64),operationId:randomUUID()})).status,409);
 const projectUI=await openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${projectId}&pageId=${pageId}&screenReview=1`});
 t.after(()=>projectUI.dispose());
 await projectUI.click('#project-screen-review-preview-repair-'+candidateId);
 const confirmation=projectUI.$('#project-screen-review-confirmation');
 assert.ok(confirmation.querySelectorAll('h4').some(node=>node.textContent.includes('依赖界面')));
 assert.ok(confirmation.querySelectorAll('li').some(node=>node.textContent.includes('已领取')));
 assert.ok(confirmation.querySelectorAll('p').some(node=>/组件清单.*共享关系/.test(node.textContent)));
 await projectUI.click('#project-screen-review-confirm-repair');
 const receipt=(await f.ok(screen+'?batchId='+batchId)).receipts.find(row=>row.action==='repair-schedule');
 assert.ok(receipt,projectUI.$('#project-screen-review-status').textContent);
 const reopened=await f.ok(f.restyle);
 assert.equal(reopened.production.used,2);
 assert.deepEqual(reopened.selection.itemIds,[f.baseItem.id]);
 assert.deepEqual(reopened.production.rows.find(row=>row.stem==='claim').waitingFor.map(row=>row.itemId),[f.baseItem.id]);
 assert.equal(reopened.production.rows.find(row=>row.stem==='loading').ready,'generate');
 const held=await f.ok(f.prefix+'/resume');
 assert.equal(held.items.find(row=>row.id===f.popupItem.id).stage.kind,'visual-review');
 assert.equal(held.entries.find(row=>row.id===variantAdoption.id).current,false);
 assert.equal(held.entries.find(row=>row.id===listId).current,false);
 assert.deepEqual(await f.ok(f.prefix+'/resume/'+entry.id+'/image'),bytes);
 assert.equal(hash(await f.ok(f.prefix+'/resume/'+variantAdoption.id+'/image')),variant.sha256);
 const independent=await f.ok(f.restyle+'/select',{referenceId,operationId:randomUUID(),itemIds:[f.loadingItem.id]});
 const loading=await qualify(f,skill,f.loadingItem,'loading',{...plan,edit_object:join(skill.sourceDir,'loading.png')},
  independent.selection.id,solidPng(39,24));
 const loadingEntry=(await f.ok(f.restyle+'/adopt',{runId:referenceId,operationId:randomUUID(),choices:[pick(loading)]})).adoption.entries[0];
 const resumedRepair=await f.ok(f.restyle+'/select',{referenceId,operationId:receipt.id,itemIds:[f.baseItem.id],projectId});
 assert.equal(resumedRepair.production.used,3);
 const oldImage=reopened.production.rows.find(row=>row.stem==='office').candidates.find(row=>row.callId===base.callId).image;
 const replacementFile=join(f.root,'corrected-base.png');
 await skill.paint(oldImage.path,replacementFile);
 const replacement=await qualify(f,skill,f.baseItem,'office',{...plan,route:'semantic_repair',method:'full_canvas_edit',
  edit_object:oldImage.path,scope:note},receipt.id,await readFile(replacementFile));
 const change={...pick(replacement),expectedAdoptionId:entry.id};
 const result2=await f.ok(f.restyle+'/adopt',{runId:referenceId,operationId:randomUUID(),choices:[change]});
 const impact=result2.adoption.impacts[0];
 assert.deepEqual(impact.pages.map(page=>page.id),[variantAdoption.id]);
 assert.deepEqual(impact.lists.map(list=>list.id),[listId]);
 assert.equal(impact.shares[0].id,shared.shares[0].id);
 const retained=await f.ok(f.prefix+'/resume');
 assert.equal(retained.items.find(item=>item.id===f.loadingItem.id).stage.basisId,loadingEntry.id);
 assert.equal(retained.entries.find(visual=>visual.id===entry.id).status,'adopted');
 assert.deepEqual(await f.ok(f.prefix+'/resume/'+entry.id+'/image'),bytes);
 const scoped=await f.ok(f.restyle+'/select',{referenceId,operationId:randomUUID(),itemIds:[f.baseItem.id],finishAtVisuals:true});
 assert.equal(scoped.stage,'visuals-complete');
 const pageUI=await openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}#batch-restyle-${f.baseItem.id}-${replacement.callId}`,
  modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>pageUI.dispose());
 const candidate=await pageUI.waitFor(()=>pageUI.$(`#batch-restyle-${f.baseItem.id}-${replacement.callId}`));
 assert.deepEqual(candidate.querySelectorAll('img').map(img=>img.alt),['原图','候选','采用版']);
 assert.equal(pageUI.$(`#batch-restyle-${f.baseItem.id}`).open,true);
});

test('已锁定样图只按明确确认原样进入实际底图，余图额度保留',async t=>{
 const f=await fixture(t),skill=await prepareSkill(f,{sampleBase:true}),referenceId=f.reference.id;
 const bound=await f.ok(f.restyle+'/bind',{referenceId,manifestPath:skill.manifestPath});
 const row=bound.production.rows.find(row=>row.sampleBase);
 assert.equal(row.stem,'sample');
 assert.ok(bound.production.rows.find(row=>row.stem==='claim').waitingFor.some(base=>base.stem==='sample'));
 const copied=await f.ok(f.restyle+'/reuseBase',{referenceId,confirmed:true,note:'该变体下层确为同状态界面，沿实际样图完整保留下层。'});
 assert.equal(copied.production.used,0);
 const base=copied.production.rows.find(row=>row.sampleBase);
 const [candidate]=base.candidates;
 assert.equal(candidate.sha256,f.reference.image.sha256);
 assert.deepEqual(await f.ok(candidate.imageUrl),await readFile(f.reference.pinnedPath));
 const job=JSON.parse(await readFile(skill.manifestPath,'utf8')),page=job.items.find(item=>item.stem==='sample');
 const call=job.calls.find(call=>call.id===candidate.callId),report=JSON.parse(await readFile(call.verification.path,'utf8'));
 const components=await f.artifact(join(f.job.candidate_dir,'sample-test.components.json'),JSON.stringify({
  schema_version:1,item_id:'sample',image_sha256:candidate.sha256,source_sha256:page.source.sha256,
  spec_sha256:report.review_inputs.spec_sha256,coordinate_space:'source',canvas_size:page.source_size,
  components:[{id:'C01',name:'测试色块',role:'background'}],review_note:'受控测试样本'
 }));
 await skill.command('sync-components',skill.manifestPath,'--stem','sample','--file',components.path);
 await skill.command('mark',skill.manifestPath,'--stem','sample','--status','accepted','--promote-from',call.result.path,'--verification',call.verification.path);
 const adopted=await f.ok(f.restyle+'/adopt',{runId:referenceId,operationId:randomUUID(),
  choices:[{itemId:row.source.itemId,callId:call.id,sha256:candidate.sha256,expectedAdoptionId:null}]});
 assert.equal(adopted.production.used,0);
 assert.deepEqual(adopted.production.rows.find(row=>row.stem==='claim').waitingFor,[]);
});
