import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,realpath,rename,rm,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const runFile=promisify(execFile);

async function fixture(t,componentOptions){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-style-'))),materials=join(root,'素材');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentOptions}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 await mkdir(materials);
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});
  const value=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 };
 return {materials,origin,call};
}

async function work(f){
 const manifestPath=join(f.materials,'ui-style-job.json'),stem='首页',candidateDir=join(f.materials,'candidate'),
  outputDir=join(f.materials,'ai生成'),promptDir=join(f.materials,'提示词');
 const artifact=async(path,bytes)=>{await writeFile(path,bytes);return {path,sha256:hash(await readFile(path))};};
 await Promise.all([candidateDir,outputDir,promptDir].map(path=>mkdir(path)));
 const source=await artifact(join(f.materials,`${stem}.png`),solidPng(33,21)),style=await artifact(join(f.materials,'风格.png'),solidPng(16,12));
 const prompt=await artifact(join(promptDir,`${stem}.md`),'# 重绘首页\n参考彩色积木风格。');
 const item={stem,source,prompt,requirement_version:'v1',status:'prompt_ready',active_call:null};
 const manifest={schema_version:5,source_dir:f.materials,candidate_dir:candidateDir,output_dir:outputDir,prompt_dir:promptDir,style_ref:style,
  decisions:{delivery:'image',target:'keep',layout:'in_place',language:'original',style:'彩色积木'},items:[item],calls:[]};
 const save=()=>writeFile(manifestPath,JSON.stringify(manifest));
 await save();
 return {manifestPath,stem,source,style,item,manifest,save,artifact};
}

const begin=(f,w,options={})=>f.call('/api/canvas/restyle/start',{manifestPath:w.manifestPath,stem:w.stem,
 sourcePath:w.source.path,styleReferencePath:w.style.path,instructions:'把这张图改为彩色积木风格',...options});

async function recordCandidate(w,bytes,{status='returned',note}={}){
 const id=randomUUID().replaceAll('-',''),folder=join(w.manifest.candidate_dir,'calls',id);
 await mkdir(folder,{recursive:true});
 const method='full_screen_generate',contract='3'.repeat(64);
 const snapshot={id,item_id:w.stem,version:w.item.requirement_version,method,
  inputs:{source:w.source,prompt:w.item.prompt,style_ref:w.style,decisions:w.manifest.decisions,contract_sha256:contract}};
 const call={...snapshot,status,snapshot:await w.artifact(join(folder,'inputs.json'),JSON.stringify(snapshot)),
  result:await w.artifact(join(folder,'raw.png'),bytes),...(note?{review:{note,outcome:'no_improvement'}}:{})};
 w.manifest.calls.push(call);
 Object.assign(w.item,{active_call:id,status,output:call.result});
 await w.save();
 return call;
}

async function recordFormal(w,call,bytes){
 const output=await w.artifact(join(w.manifest.output_dir,`${w.stem}.png`),bytes),spec='7'.repeat(64);
 const components=await w.artifact(join(w.manifest.output_dir,`${w.stem}.components.json`),JSON.stringify({schema_version:1,
  item_id:w.stem,image_sha256:output.sha256,source_sha256:w.source.sha256,spec_sha256:spec,coordinate_space:'source',canvas_size:[33,21],
  components:[{id:'C01',name:'返回',role:'button',bounds:[0,0,10,10]}],review_note:'已实际对照返回按钮'}));
 const report={verification_schema_version:7,ok:true,input:call.result.path,input_sha256:output.sha256,method:call.method,
  machine_checks:{status:'passed'},visual_review:{status:'passed'},review_inputs:{source:w.source,prompt:w.item.prompt,
   manifest:{path:w.manifestPath,stem:w.stem},spec_sha256:spec,contract_sha256:call.inputs.contract_sha256}};
 call.status='accepted';call.review={outcome:'passed'};
 call.verification=await w.artifact(join(w.manifest.candidate_dir,`${call.id}-verification.json`),JSON.stringify(report));
 const verification=await w.artifact(join(w.manifest.candidate_dir,`${call.id}-formal.json`),JSON.stringify({...report,input:output.path,
  components_sha256:components.sha256,promoted_from:{input:call.result.path,verification_report:call.verification.path,verification_sha256:call.verification.sha256}}));
 Object.assign(w.item,{status:'accepted',output,components,verification});
 await w.save();
 return {output,components};
}

async function singlePlugin(f){
 const scope=join(f.materials,'test-plugin-scope.json');
 await writeFile(scope,JSON.stringify({origin:f.origin,mode:'canvas'}));
 return async args=>{
  const script=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
  const {stdout}=await runFile(process.execPath,[script,'--canvas-config',scope,'--call',JSON.stringify({name:'layerscene_single_restyle',arguments:args})],{windowsHide:true});
  return JSON.parse(stdout);
 };
}

test('单页插件在空目录和个人同名规则冲突时都可核对随附的准备、审核及清单入口',async t=>{
 const f=await fixture(t),plugin=await singlePlugin(f),prior=process.env.CODEX_HOME;
 t.after(()=>{if(prior===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=prior;});
 process.env.CODEX_HOME=join(f.materials,'home');
 const empty=await plugin({action:'workflow'});
 const conflict=join(process.env.CODEX_HOME,'skills','change-ui-style');
 await mkdir(join(conflict,'scripts'),{recursive:true});
 await writeFile(join(conflict,'SKILL.md'),'同名的个人规则');
 await writeFile(join(conflict,'scripts','ui_style_job.py'),'raise RuntimeError("conflict")');
 const {workflow,resources}=await plugin({action:'workflow'});
 assert.deepEqual(workflow,empty.workflow);
 assert.equal(workflow.name,'change-ui-style');
 assert.match(workflow.fingerprint,/^[a-f0-9]{64}$/);
 for(const name of ['SKILL.md','references/prompt-templates.md','references/workflow-state.md','references/output-contract.md','scripts/ui_style_job.py','scripts/verify_ui_output.py']){
  assert.equal(hash(await readFile(resources[name])),workflow.files[name]);
  assert.equal(resources[name].includes(conflict),false);
 }
 assert.deepEqual((await f.call('/api/projects')).value,[]);
});

for(const retry of [false,true])test(retry?'单页参考核实失败后明确返修只使用一次剩余额度':'单页参考沿原脚本核对预算和提示词，重复确认和未知调用只保留一次登记',async t=>{
 const f=await fixture(t),w=await work(f),plugin=await singlePlugin(f);
 const {workflow,resources}=await plugin({action:'workflow'});
 const script=resources['scripts/ui_style_job.py'];
 const command=(...args)=>runFile(process.env.LAYERSCENE_PYTHON||'python',['-B',script,...args],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const manifestPath=join(f.materials,'原清单.json'),sourceDir=join(f.materials,'源图');
 await mkdir(sourceDir);
 const sourcePath=join(sourceDir,'首页.png');
 await writeFile(sourcePath,await readFile(w.source.path));
 await command('init','--source-dir',sourceDir,'--manifest',manifestPath,'--style-ref',w.style.path,
  '--prompt-dir',w.manifest.prompt_dir,'--output-dir',w.manifest.output_dir,'--candidate-dir',w.manifest.candidate_dir,
  '--page-limit','2','--batch-limit',retry?'2':'1','--budget-note',retry?'本页最多两次':'只做一页一次','--decision','delivery=image','--decision','target=keep',
  '--decision','layout=in_place','--decision','language=original','--decision','style=彩色积木');
 await command('configure',manifestPath,'--stem','首页','--kind','loading');
 const start=await plugin({action:'start',manifestPath,stem:w.stem,sourcePath,styleReferencePath:w.style.path,
  instructions:'本次仅首页按参考图重绘',workflowFingerprint:workflow.fingerprint});
 assert.deepEqual(start.workflow,workflow);
 assert.equal(start.budget.remaining,retry?2:1);
 assert.equal(start.prompt.text,await readFile(w.item.prompt.path,'utf8'));
 assert.equal(start.outputPath,join(w.manifest.output_dir,'首页.png'));
 const {requestId}=start;
 const planPath=join(f.materials,'计划.json');
 await writeFile(planPath,JSON.stringify({route:'first_redraw',method:'full_screen_generate',edit_object:sourcePath,
  tool:'image_gen',scope:'仅当前页面',base_compatibility:'按确认的参考图重绘'}));
 const action={action:'begin',requestId,planPath,confirmed:true};
 assert.equal((await f.call('/api/canvas/restyle/begin',{requestId,planPath})).status,400);
 await writeFile(w.item.prompt.path,'改变要求');
 assert.equal((await f.call('/api/canvas/restyle/begin',{requestId,planPath,confirmed:true})).status,409);
 await writeFile(w.item.prompt.path,start.prompt.text);
 assert.deepEqual(JSON.parse(await readFile(manifestPath)).calls,[]);
 const before=await readFile(manifestPath);
 const first=await plugin(action),again=await plugin(action);
 assert.equal(first.dispatch.maySubmit,true);
 assert.equal(again.dispatch.maySubmit,false);
 const synced=await plugin({action:'sync',requestId});
 assert.deepEqual(synced.workflow,workflow);
 assert.equal(synced.budget.remaining,retry?1:0);
 assert.equal(synced.calls.length,1);
 assert.match(synced.reason,/核对/);
 const submitted=await readFile(manifestPath);
 await writeFile(manifestPath,before);
 const stale=await f.call('/api/canvas/restyle/begin',{requestId,confirmed:true,planPath});
 assert.equal(stale.status,409);
 assert.deepEqual(await readFile(manifestPath),before);
 await writeFile(manifestPath,submitted);
 if(retry){
  const repair={...action,operationId:randomUUID(),retryOf:first.dispatch.callId};
  assert.equal((await plugin(repair)).dispatch.maySubmit,false);
  await command('recover',manifestPath,'--call-id',first.dispatch.callId,'--resolution','failed','--note','确认调用失败，没有返回产物');
  assert.equal((await plugin(action)).dispatch.maySubmit,false);
  const second=await plugin(repair);
  assert.equal(second.dispatch.maySubmit,true);
  assert.notEqual(second.dispatch.callId,first.dispatch.callId);
  assert.equal((await plugin(repair)).dispatch.maySubmit,false);
  const {budget,calls}=await plugin({action:'sync',requestId});
  assert.equal(budget.remaining,0);
  assert.equal(calls.length,2);
  return;
 }
 const raw=join(f.materials,'返回.png');
 await writeFile(raw,solidPng(33,21,32));
 await command('return-result',manifestPath,'--call-id',first.dispatch.callId,'--result',raw);
 assert.equal((await plugin({action:'sync',requestId})).status,'returned');
 assert.equal(JSON.parse(await readFile(manifestPath)).calls.length,1);
});

test('单页试做冻结一张源图，只允许一次确认，切页后按请求回接样图和试做依据',async t=>{
 const f=await fixture(t),w=await work(f),plugin=await singlePlugin(f);
 const {workflow}=await plugin({action:'workflow'});
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const canvas=new URL(f.origin);
 canvas.search=new URLSearchParams({projectId,pageId,canvas:randomUUID()});
 const start={action:'start',canvasUrl:canvas.href,delivery:'page',stem:w.stem,sourcePath:w.source.path,
  instructions:'仅这页探索积木风格',promptPath:w.item.prompt.path,workflowFingerprint:workflow.fingerprint,operationId:randomUUID()};
 const request=await plugin(start),{requestId}=request;
 assert.deepEqual(request.workflow,workflow);
 assert.equal(request.budget.remaining,1);
 assert.equal(request.styleReference,null);
 assert.equal((await plugin(start)).requestId,requestId);
 const begin={action:'begin',requestId,confirmed:true};
 const first=await plugin(begin);
 assert.equal(first.dispatch.maySubmit,true);
 assert.equal((await plugin(begin)).dispatch.maySubmit,false);
 const {value:other}=await f.call('/api/projects/'+projectId+'/pages',{operationId:randomUUID(),name:'另一个界面',width:80,height:40});
 canvas.searchParams.set('pageId',other.pages.at(-1).id);
 const sync=()=>plugin({action:'sync',requestId,canvasUrl:canvas.href});
 assert.match((await sync()).reason,/核对/);
 const resultPath=join(f.materials,'candidate','样图.png');
 await writeFile(resultPath,solidPng(33,21,79));
 const receipt={action:'return',requestId,callId:first.dispatch.callId,resultPath};
 await plugin(receipt);
 await plugin(receipt);
 const result=await sync();
 assert.equal(new URL(result.originalPageUrl).searchParams.get('pageId'),pageId);
 assert.equal(result.budget.remaining,0);
 assert.equal(result.candidates.length,1);
 const [candidate]=result.candidates;
 assert.equal(candidate.skillStatus,'returned');
 assert.equal(candidate.pageId,pageId);
 assert.equal((await f.call('/api/canvas/restyle/adopt',{projectId,pageId,candidateId:candidate.id,expectedSelectionId:null})).status,409);
 const url=new URL(result.originalPageUrl);
 url.searchParams.set('nodeId',candidate.id);
 url.searchParams.set('view','versions');
 const view=await openEditorPage({origin:url.href});t.after(()=>view.dispose());
 await view.click('#image-version-read-legacy-request');
 const details=view.$('#image-version-legacy-request').children.map(node=>node.textContent).join(' ');
 assert.ok(details.includes(workflow.version),details);
 assert.match(details,/剩余 0/);
 assert.match(details,/仅这页探索积木风格/);
 assert.match(details,/参考彩色积木风格/);
});

test('单页试做取消保留零消耗，已在途调用不能取消后重发，失败回执不改变工程采用',async t=>{
 const f=await fixture(t),w=await work(f),plugin=await singlePlugin(f);
 const start=()=>plugin({action:'start',stem:w.stem,sourcePath:w.source.path,instructions:'仅试做首页',
  promptPath:w.item.prompt.path,operationId:randomUUID()});
 const {requestId}=await start();
 const cancelled=await plugin({action:'cancel',requestId});
 assert.equal(cancelled.status,'cancelled');
 assert.equal(cancelled.budget.used,0);
 assert.equal((await f.call('/api/canvas/restyle/begin',{requestId,confirmed:true})).status,409);
 const trial=await start();
 const started=await plugin({action:'begin',requestId:trial.requestId,confirmed:true});
 assert.equal((await f.call('/api/canvas/restyle/cancel',{requestId:trial.requestId})).status,409);
 const failed=await plugin({action:'return',requestId:trial.requestId,callId:started.dispatch.callId,failure:'工具明确返回失败'});
 assert.equal(failed.status,'failed');
 assert.equal(failed.budget.remaining,0);
 assert.equal(failed.reason,'工具明确返回失败');
 assert.deepEqual((await f.call('/api/projects')).value,[]);
 const reference=(await begin(f,w)).value;
 assert.equal((await plugin({action:'cancel',requestId:reference.requestId})).status,'cancelled');
 assert.equal((await plugin({action:'sync',requestId:reference.requestId})).budget.used,0);
 assert.equal((await f.call('/api/canvas/restyle/begin',{requestId:reference.requestId,confirmed:true})).status,409);
});

test('单页参考重新核对时不采用被换过的提示词和新额度',async t=>{
 const f=await fixture(t),w=await work(f);
 w.manifest.budget={page_limit:1,batch_limit:1};
 await w.save();
 const {value:request}=await begin(f,w);
 const sync=()=>f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 w.manifest.budget.page_limit=3;
 w.manifest.budget.batch_limit=3;
 const bytes=solidPng(33,21,77);
 w.item.prompt=await w.artifact(w.item.prompt.path,'与原请求不同的提示词');
 await recordFormal(w,await recordCandidate(w,bytes),bytes);
 const result=await sync();
 assert.equal(result.status,409);
 assert.match(result.value.error,/提示词/);
});

test('文件交付登记原图片、风格依据和原 skill，并保持当前工程界面',async t=>{
 const f=await fixture(t),w=await work(f);
 const before=(await f.call('/api/projects')).value;
 const body={manifestPath:w.manifestPath,stem:w.stem,sourcePath:w.source.path,styleReferencePath:w.style.path,instructions:'把这张图改为彩色积木风格，只交付 PNG'};
 const started=await f.call('/api/canvas/restyle/start',body);
 assert.equal(started.status,200,JSON.stringify(started.value));
 assert.equal(started.value.delivery,'file');
 assert.equal(started.value.projectId,null);
 assert.equal(started.value.source.sha256,w.source.sha256);
 assert.equal(started.value.styleReference.sha256,w.style.sha256);
 assert.equal(started.value.status,'prompt_ready');
 assert.equal((await f.call('/api/canvas/restyle/start',body)).value.requestId,started.value.requestId);
 assert.equal((await f.call('/api/canvas/restyle/start',{...body,instructions:'覆盖本次任务'})).status,409);
 assert.deepEqual((await f.call('/api/projects')).value,before);
});

test('已有制作成果按相同源图的业务状态选择对应图版，接回后等待明确采用',async t=>{
 const f=await fixture(t),w=await work(f),bytes=solidPng(36,21,[57,70,81,255]);
 await recordFormal(w,await recordCandidate(w,bytes),bytes);
 const create=async options=>(await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),...options})).value;
 const {projectId,pageId}=await create({createProject:true,businessState:'可领取'});
 const other=await create({projectId,businessState:'已领取'});
 assert.ok(other.pageId&&other.pageId!==pageId);
 const {value:archive}=await f.call('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId,canvasSkillResults:archive.registrationId});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const items=page.$('#canvas-skill-results-items');
 const action=()=>items.querySelectorAll('button').find(button=>button.textContent.includes('换风格候选'));
 await page.waitFor(action);
 const choice=items.querySelector('select');
 assert.ok(choice,'同一源图有两个状态时逐项选择对应界面和图版');
 assert.equal(action().disabled,true);
 const target=choice.children.find(option=>option.textContent.includes('已领取'));
 assert.ok(target&&choice.children.some(option=>option.textContent.includes('可领取')));
 const get=async()=>(await f.call('/api/projects/'+projectId)).value;
 assert.equal((await get()).visualDrafts?.candidates?.length??0,0);
 choice.value=target.value;choice.onchange();
 assert.equal(action().disabled,false);
 await create({projectId,businessState:'待解锁'});
 await action().onclick();
 assert.match(page.$('#canvas-skill-results-status').textContent,/变化.*核对/);
 assert.equal((await get()).visualDrafts?.candidates?.length??0,0);
 await page.click('#canvas-skill-results-refresh');
 const refreshed=items.querySelector('select');
 assert.ok(refreshed.children.some(option=>option.textContent.includes('待解锁')));
 refreshed.value=refreshed.children.find(option=>option.textContent.includes('已领取')).value;
 refreshed.onchange();
 await action().onclick();
 const project=await get();
 assert.deepEqual(project.visualDrafts.candidates.map(item=>item.pageId),[other.pageId]);
 const candidate=project.visualDrafts.candidates[0];
 assert.equal(candidate.status,'candidate');
 assert.equal(project.visualDrafts.pageSelections?.[other.pageId]??null,null);
 assert.equal(page.$('#project-more').open,true);
 assert.equal(page.$('#canvas-restyle').open,true);
 await page.click('#canvas-restyle-select-'+candidate.id);
 assert.equal((await get()).visualDrafts.pageSelections[other.pageId].candidateId,candidate.id);
 assert.equal(page.$('#canvas-skill-results').hidden,true);
 assert.equal(page.$('#page-list').children.find(row=>row.getAttribute('aria-current')==='true').dataset.pageId,other.pageId);
});

test('已有成果可查看换风格原参考、提示词、候选审核和晋级依据，返回复核不改变工程',async t=>{
 const f=await fixture(t),w=await work(f),bytes=solidPng(33,21,88);
 const call=await recordCandidate(w,bytes);
 await recordFormal(w,call,bytes);
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const {value:{registrationId,entries:[entry]}}=await f.call('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const before=(await f.call('/api/projects/'+projectId)).value;
 assert.deepEqual(entry.evidence?.map(file=>file.path),[w.style.path,w.item.prompt.path,call.snapshot.path,call.verification.path,w.item.verification.path]);
 assert.deepEqual((await f.call(entry.evidence[0].url)).value,await readFile(w.style.path));
 const address=new URL(f.origin);
 address.search=new URLSearchParams({projectId,pageId,canvasSkillResults:registrationId});
 const page=await openEditorPage({origin:address.href});t.after(()=>page.dispose());
 const buttons=()=>page.$('#canvas-skill-results-items').querySelectorAll('button').map(node=>node.textContent);
 await page.waitFor(()=>buttons().includes('查看晋级报告'),'历史审核记录');
 for(const label of ['查看风格参考','查看提示词','查看候选图','查看候选审核','查看正式件'])assert.ok(buttons().includes(label));
 await page.$('#canvas-skill-results-items').querySelectorAll('button').find(button=>button.textContent==='查看晋级报告').onclick();
 await page.waitFor(()=>page.$('#canvas-file-preview-text').textContent.includes(call.verification.sha256),'候选审核摘要');
 await page.click('#canvas-file-preview-close');
 await page.click('#canvas-skill-results-refresh');
 await page.click('#canvas-skill-results-close');
 assert.deepEqual((await f.call('/api/projects/'+projectId)).value,before);
});

test('历史正式稿遇随附规则缺失或同名替换时保留文件并暂停采用，恢复后原位复核',async t=>{
 const installation=await mkdtemp(join(tmpdir(),'ls-history-'));
 t.after(()=>rm(installation,{recursive:true,force:true}));
 for(const path of ['package.json','src/editor/installation.js','src/editor/component-runtime.js','src/editor/bundled-workflows.json','resources/style-workflow'])
  await cp(path,join(installation,path),{recursive:true});
 const {createWorkflowRuntime}=await import(pathToFileURL(join(installation,'src/editor/component-runtime.js')));
 const runtime=createWorkflowRuntime(),f=await fixture(t,{runtime}),w=await work(f);
 const {workflow}=await (await singlePlugin(f))({action:'workflow'});
 const bytes=solidPng(33,21,88),call=await recordCandidate(w,bytes);
 await recordFormal(w,call,bytes);
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const {value:{registrationId,entries:[entry]}}=await f.call('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const body={projectId,pageId,registrationId,entryId:entry.id};
 const {value:{candidateId}}=await f.call('/api/canvas/skill-results/link',body);
 const check=async()=> (await f.call('/api/canvas/skill-results?'+new URLSearchParams({projectId,registrationId}))).value.entries[0];
 const adopt=()=>f.call('/api/canvas/restyle/adopt',{projectId,pageId,candidateId,expectedSelectionId:null});
 const original=await readFile(w.manifestPath),before=(await f.call('/api/projects/'+projectId)).value;
 const skill=join(installation,'resources/style-workflow',workflow.version,'SKILL.md');
 await rename(skill,skill+'.original');
 for(const issue of [/SKILL.md.*缺失.*恢复/,/SKILL.md.*摘要.*恢复/]){
  const pending=await check();
  assert.equal(pending.canLink,false);
  assert.match(pending.reason,issue);
  assert.equal(pending.files[0].status,'needs-review');
  assert.deepEqual((await f.call(pending.files[0].url)).value,bytes);
  assert.equal((await f.call('/api/canvas/skill-results/link',body)).status,409);
  assert.equal((await adopt()).status,409);
  await writeFile(skill,'同名规则');
 }
 await rename(skill+'.original',skill);
 assert.equal((await check()).canLink,true);
 assert.deepEqual((await f.call('/api/projects/'+projectId)).value,before);
 assert.equal((await adopt()).status,200);
 assert.deepEqual(await readFile(w.manifestPath),original);
});

test('恢复工程按原换风格请求的版本和指纹复核，不能用同名新版代替旧审核依据',async t=>{
 const f=await fixture(t),w=await work(f),png=solidPng(33,21,88);
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const {value:request}=await begin(f,w,{projectId,pageId});
 await recordFormal(w,await recordCandidate(w,png),png);
 const {value:{candidates:[candidate]}}=await f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 const {value:archive}=await f.call('/api/projects/'+projectId+'/backup',{});
 const file=archive.files.find(item=>item.path==='project.json'),saved=JSON.parse(Buffer.from(file.base64,'base64'));
 const {workflow}=saved.visualDrafts.canvasRestyleRequests[0];
 const register=id=>f.call('/api/canvas/skill-results',{projectId:id,pageId,directory:f.materials});
 const {value:{entries:[original]}}=await register(projectId);
 assert.equal(original.workflow?.fingerprint,request.workflow.fingerprint);
 assert.equal(original.canLink,true);
 workflow.version='change-ui-style-older';
 workflow.fingerprint='1'.repeat(64);
 const bytes=Buffer.from(JSON.stringify(saved));
 Object.assign(file,{base64:bytes.toString('base64'),sha256:hash(bytes),size:bytes.length});
 delete archive.digest;
 archive.digest=hash(JSON.stringify(archive));
 const {value:{project:copy}}=await f.call('/api/project-import',{archive});
 const {value:{entries:[entry]}}=await register(copy.id);
 assert.equal(entry.canLink,false);
 assert.match(entry.reason,/change-ui-style-older.*恢复/);
 assert.deepEqual((await f.call(entry.files[0].url)).value,png);
 assert.equal((await f.call('/api/canvas/restyle/adopt',{projectId:copy.id,pageId,candidateId:candidate.id,expectedSelectionId:null})).status,409);
 const after=(await f.call('/api/projects/'+copy.id)).value;
 assert.deepEqual(after.visualDrafts,copy.visualDrafts);
});

test('换目录后从副本查看历史文件，缺少原位置的审核依据时只读待核对',async t=>{
 const f=await fixture(t),w=await work(f),png=solidPng(33,21,88);
 await recordFormal(w,await recordCandidate(w,png),png);
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const directory=f.materials+'-copy';
 await cp(f.materials,directory,{recursive:true});
 const manifest=await readFile(w.manifestPath);
 await writeFile(w.style.path,solidPng(13,11));
 const {value:{registrationId,entries}}=await f.call('/api/canvas/skill-results',{projectId,pageId,directory});
 const [entry]=entries;
 assert.equal(entry.canLink,false);
 assert.match(entry.reason,/原目录.*恢复|恢复.*原目录/);
 assert.equal(entry.source.path,join(directory,'首页.png'));
 const reference=entry.evidence.find(file=>file.kind==='reference');
 assert.equal(reference.sha256,w.style.sha256);
 assert.ok(entry.files.every(file=>file.available&&file.path.startsWith(directory)));
 assert.equal(entries.length,1);
 assert.deepEqual((await f.call(entry.files[0].url)).value,png);
 assert.equal((await f.call('/api/canvas/skill-results/link',{projectId,pageId,registrationId,entryId:entry.id})).status,409);
 assert.deepEqual(await readFile(join(directory,'ui-style-job.json')),manifest);
});

test('旧风格稿区分同名参考替换、原审核变更和恢复，保持历史登记的审核与采用',async t=>{
 const {f,w,manifest,save,registration,projectId,pageId,linked}=await historicalRestyleFixture(t);
 const check=async()=> (await f.call('/api/canvas/skill-results?'+new URLSearchParams({projectId,registrationId:registration.registrationId}))).value.entries[0];
 const adopt=()=>f.call('/api/canvas/restyle/adopt',{projectId,pageId,candidateId:linked.candidateId,expectedSelectionId:null});
 const original=await check();
 assert.equal(original.workflow.original,false);
 assert.equal(original.evidence.find(file=>file.kind==='promotion').path,manifest.items[0].verification.path);
 const style=await readFile(w.style.path);
 await writeFile(w.style.path,solidPng(16,12,66));
 const changed=await check(),reference=changed.evidence.find(file=>file.kind==='reference');
 assert.equal(changed.canLink,false);
 assert.match(reference.reason,/摘要.*恢复/);
 assert.deepEqual((await f.call(reference.url)).value,await readFile(w.style.path));
 await writeFile(w.style.path,style);
 const item=manifest.items[0],report=item.verification,review=await readFile(report.path);
 item.verification=await w.artifact(report.path,JSON.stringify({...JSON.parse(review),note:'另一份审核'}));
 await save();
 assert.equal((await adopt()).status,409);
 item.verification=await w.artifact(report.path,review);
 await save();
 assert.equal((await check()).canLink,true);
 assert.equal((await adopt()).status,200);
 const {value:archive}=await f.call('/api/projects/'+projectId+'/backup',{});
 const {value:{project}}=await f.call('/api/project-import',{archive});
 assert.equal(project.visualDrafts.pageSelections[pageId].candidateId,linked.candidateId);
 assert.equal(project.visualDrafts.candidates.find(row=>row.id===linked.candidateId).skill.verification.sha256,report.sha256);
});

test('没有原制作版本的旧稿在登记后沿用初次兼容核对版本，重复登记仍保留缺项',async t=>{
 const {f,archive,pageId,register,linked}=await historicalRestyleFixture(t);
 const file=archive.files.find(item=>item.path==='project.json'),saved=JSON.parse(Buffer.from(file.base64,'base64'));
 const {workflow}=saved.canvasSkillResults[0].snapshot.entries[0];
 assert.equal(workflow.original,false);
 workflow.version='change-ui-style-legacy';
 const bytes=Buffer.from(JSON.stringify(saved));
 Object.assign(file,{base64:bytes.toString('base64'),sha256:hash(bytes),size:bytes.length});
 delete archive.digest;
 archive.digest=hash(JSON.stringify(archive));
 const {value:{project:{id}}}=await f.call('/api/project-import',{archive});
 for(let attempt=0;attempt<2;attempt++){
  const {value:{entries:[entry]}}=await register(id);
  assert.equal(entry.canLink,false);
  assert.match(entry.reason,/change-ui-style-legacy.*恢复/);
 }
 assert.equal((await f.call('/api/canvas/restyle/adopt',{projectId:id,pageId,candidateId:linked.candidateId,expectedSelectionId:null})).status,409);
});

test('历史正式视觉稿从原目录进入同一视觉采用入口，并在摘要变化后要求核对',async t=>{
 const f=await fixture(t),w=await work(f),bytes=solidPng(36,21,[57,70,81,255]);
 const call=await recordCandidate(w,bytes),{output,components}=await recordFormal(w,call,bytes);
 const {value:target}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const {status,value:archive}=await f.call('/api/canvas/skill-results',{projectId:target.projectId,pageId:target.pageId,directory:f.materials});
 assert.equal(status,200,JSON.stringify(archive));
 const [entry]=archive.entries;
 assert.deepEqual(entry.files.map(file=>[file.kind,file.status]),[['formal','qualified'],['candidate','candidate']]);
 assert.equal(entry.list.path,components.path);
 const linked=await f.call('/api/canvas/skill-results/link',{projectId:target.projectId,pageId:target.pageId,registrationId:archive.registrationId,entryId:entry.id});
 assert.equal(linked.status,200,JSON.stringify(linked.value));
 assert.equal(linked.value.pageId,target.pageId);
 const parcel={projectId:target.projectId,pageId:target.pageId,candidateId:linked.value.candidateId,expectedSelectionId:null};
 const stored=await f.call(`/api/projects/${target.projectId}`);
 const candidate=stored.value.visualDrafts.candidates.find(item=>item.id===parcel.candidateId);
 assert.equal(candidate.sourceFilePath,output.path);
 assert.equal(candidate.skillStatus,'accepted');
 const candidateRoute='/api/projects/'+target.projectId+'/pages/'+target.pageId+'/image-version-canvas/nodes/'+candidate.id+'/versions/'+candidate.id;
 const {value:trace}=await f.call(candidateRoute+'/legacy-request');
 assert.equal(trace.callId,call.id);
 assert.equal(trace.requestId,candidate.skill.requestId);
 assert.equal(trace.prompt,'# 重绘首页\n参考彩色积木风格。');
 assert.deepEqual((await f.call(candidateRoute+'/legacy-reference')).value,await readFile(w.style.path));
 assert.equal((await f.call('/api/canvas/restyle/adopt',parcel)).status,200);
 await writeFile(output.path,solidPng(36,23));
 const changed=await f.call(`/api/canvas/skill-results?${new URLSearchParams({projectId:target.projectId,registrationId:archive.registrationId})}`);
 assert.equal(changed.value.entries[0].files[0].status,'needs-review');
 assert.equal((await f.call('/api/canvas/restyle/adopt',{...parcel,expectedSelectionId:parcel.candidateId})).status,409);
});

test('聊天换风格默认交付文件，在已有画布预览并返回同一工程界面',async t=>{
 const f=await fixture(t),w=await work(f);
 const {value:project}=await f.call('/api/projects',{name:'保留的工程',width:80,height:40}),pageId=project.pages[0].id;
 const scope=join(f.materials,'test-scope.json'),canvas=new URL(f.origin);
 canvas.searchParams.set('canvas',randomUUID());canvas.searchParams.set('projectId',project.id);canvas.searchParams.set('pageId',pageId);
 await writeFile(scope,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const plugin=async args=>{
  const script=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
  const {stdout}=await runFile(process.execPath,[script,'--canvas-config',scope,'--call',JSON.stringify({name:'layerscene_single_restyle',arguments:args})],{windowsHide:true});
  return JSON.parse(stdout);
 };
 const start=await plugin({action:'start',canvasUrl:canvas.href,manifestPath:w.manifestPath,stem:w.stem,
  sourcePath:w.source.path,styleReferencePath:w.style.path,instructions:'把这张截图改为彩色积木风格'});
 assert.equal(start.delivery,'file');
 assert.equal(start.projectId,null);
 const bytes=solidPng(29,17,[61,35,49,255]);
 await recordFormal(w,await recordCandidate(w,bytes),bytes);
 const result=await plugin({action:'sync',canvasUrl:canvas.href,requestId:start.requestId});
 const view=await openEditorPage({origin:result.url});t.after(()=>view.dispose());
 assert.equal(view.$('#canvas-file-preview').hidden,false);
 await view.click('#canvas-file-preview-close');
 assert.equal(view.location.searchParams.get('pageId'),pageId);
 assert.equal(view.$('#canvas-file-preview').hidden,true);
 assert.equal((await f.call(`/api/projects/${project.id}`)).value.visualDrafts,undefined);
});

test('仅正式晋级且原文件可核对的换风格结果可在画布临时打开',async t=>{
 const f=await fixture(t),w=await work(f),{value:request}=await begin(f,w),sync=()=>f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 const bytes=solidPng(33,21,[55,72,98,255]),call=await recordCandidate(w,bytes);
 const returned=await sync();
 assert.equal(returned.status,200,JSON.stringify(returned.value));
 assert.equal(returned.value.status,'returned');
 assert.equal(returned.value.previewId,undefined);
 const {output,components}=await recordFormal(w,call,bytes);
 const accepted=await sync();
 assert.equal(accepted.status,200,JSON.stringify(accepted.value));
 assert.equal(accepted.value.status,'accepted');
 assert.equal(accepted.value.files.formal.path,output.path);
 assert.equal(accepted.value.files.components.path,components.path);
 const preview=(await f.call(`/api/canvas/preview/${accepted.value.previewId}`)).value;
 assert.equal(preview.filePath,output.path);
 assert.deepEqual((await f.call(preview.imageUrl)).value,bytes);
 assert.deepEqual((await f.call('/api/projects')).value,[]);
 await writeFile(output.path,solidPng(14,15));
 const changed=await sync();
 assert.equal(changed.status,409);
 assert.match(changed.value.error,/摘要|字节/);
});

test('旧整图候选从节点详情查看冻结要求、提示词、参考图与原任务',async t=>{
 const f=await fixture(t),w=await work(f);
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const {value:request}=await begin(f,w,{projectId,pageId});
 const call=await recordCandidate(w,solidPng(33,21,99));
 const {value:{candidates:[candidate]}}=await f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({projectId,pageId,nodeId:candidate.id,view:'versions'});
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 await editor.click('#image-version-read-legacy-request');
 const record=editor.$('#image-version-legacy-request');
 assert.equal(record.hidden,false);
 assert.match(record.children.map(node=>node.textContent).join('\n'),/把这张图改为彩色积木风格/);
 assert.match(record.children.map(node=>node.textContent).join('\n'),/参考彩色积木风格。/);
 assert.match(record.children.map(node=>node.textContent).join('\n'),new RegExp(request.requestId));
 assert.match(record.children.map(node=>node.textContent).join('\n'),new RegExp(call.id));
 const reference=record.querySelector('a');
 assert.deepEqual((await f.call(reference.href)).value,await readFile(w.style.path));
 await editor.click('#image-version-read-legacy-request');
 assert.equal(record.hidden,true);
 assert.equal(editor.$('#image-version-read-legacy-request').textContent,'查看换风格记录');
 assert.equal(editor.$('#image-version-read-legacy-request').getAttribute('aria-expanded'),'false');
 await editor.click('#image-version-read-legacy-request');
 assert.equal(record.hidden,false);
 assert.equal(editor.$('#image-version-read-legacy-request').textContent,'收起换风格记录');
 assert.match(record.children.map(node=>node.textContent).join('\n'),new RegExp(call.id));
 await editor.click('#image-version-open-source-version');
 const source=editor.$('#image-version-source-input');
 const focus=editor.$('#image-version-read-legacy-request');
 focus.focus();
 editor.$('#image-version-detail').scrollTop=36;
 editor.$('#image-version-node-'+candidate.id).onclick({detail:0});
 assert.equal(editor.$('#image-version-legacy-request').hidden,false);
 assert.equal(editor.$('#image-version-source-input'),source);
 assert.equal(source.hidden,false);
 assert.equal(editor.document.activeElement,focus);
 assert.equal(editor.$('#image-version-detail').scrollTop,36);
 editor.$('#image-version-detail-close').focus();
 editor.$('#image-version-node-'+candidate.id).onclick({detail:0});
 assert.equal(editor.document.activeElement,editor.$('#image-version-detail-close'));
 const {value:other}=await f.call('/api/projects/'+projectId+'/pages',{operationId:randomUUID(),name:'其它界面',width:80,height:40});
 assert.equal((await f.call(reference.href.replace(pageId,other.pages.at(-1).id))).status,404);
 assert.equal((await f.call('/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas')).value.adoptedNodeId,null);
});

test('未接回的旧换风格原任务保护源节点，正式稿删除后两处审核入口均不可采用',async t=>{
 const f=await fixture(t),w=await work(f);
 const {value:target}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const {projectId,pageId}=target,base='/api/projects/'+projectId,graph=base+'/pages/'+pageId+'/image-version-canvas';
 const {value:{nodes:[source]}}=await f.call(graph);
 const {status,value:request}=await begin(f,w,{projectId,pageId,sourceVersionId:source.versionId});
 assert.equal(status,200,JSON.stringify(request));
 const replacement=await f.call(base+'/references',{pageId,name:'第二张原图.png',role:'structure',canvasAction:'replace',
  png:solidPng(33,21,[10,20,30,255]).toString('base64')});
 assert.equal(replacement.status,200,JSON.stringify(replacement.value));
 async function deletion(nodeId,versionId=nodeId,remove=false){
  const input={nodeId,versionId},path=graph+'/delete-node';
  const check=await f.call(path+'?'+new URLSearchParams(input));
  assert.equal(check.status,200,JSON.stringify(check.value));
  return remove?f.call(path,{...input,revision:check.value.revision}):check.value;
 }
 assert.match((await deletion(source.id,source.versionId)).reason,/换风格任务/);
 const bytes=solidPng(33,21,[40,50,60,255]),attempt=await recordCandidate(w,bytes);
 await t.test('候选返回待审核时阻止删源图',async()=>{
  assert.match((await deletion(source.id,source.versionId)).reason??'',/换风格.*待核对|待核对.*换风格/);
  assert.equal((await deletion(source.id,source.versionId,true)).status,409);
 });
 await recordFormal(w,attempt,bytes);
 const {reason,revision}=await deletion(source.id,source.versionId);
 assert.match(reason,new RegExp('换风格任务.*'+request.requestId));
 const pageCheck=await f.call(base+'/preview-resource-batch',{mode:'delete',kind:'page',resourceIds:[pageId],revision});
 assert.equal(pageCheck.status,200,JSON.stringify(pageCheck.value));
 assert.match(pageCheck.value.blockers.join(''),new RegExp('换风格任务.*'+request.requestId));
 const sync=await f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 assert.equal(sync.status,200,JSON.stringify(sync.value));
 const [{id:candidateId}]=sync.value.candidates;
 const screen=base+'/screen-review',input={scope:{kind:'page',pageId},choices:[{pageId,candidateId}]};
 const {value:preview}=await f.call(screen,{...input,action:'preview'});
 assert.equal(preview.pages[0].candidate.status,'formal');
 assert.equal((await deletion(candidateId,candidateId,true)).status,200);
 await t.test('删除后的候选从审核列表消失，过期审核及直接采用均被拒绝',async()=>{
  const url=new URL(f.origin);url.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId});
  const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
  await editor.waitFor(()=>editor.$('#canvas-restyle-refresh').onclick);
  assert.equal(editor.$('#canvas-restyle-select-'+candidateId),null);
  const {value:state}=await f.call(screen);
  assert.ok(!state.pages.find(page=>page.pageId===pageId).candidates.some(item=>item.id===candidateId));
  assert.equal((await f.call(screen,{...input,action:'adopt',operationId:randomUUID(),digest:preview.digest})).status,409);
  assert.equal((await f.call('/api/canvas/restyle/adopt',{projectId,pageId,candidateId,expectedSelectionId:null})).status,409);
  assert.equal((await f.call(graph)).value.adoptedNodeId,null);
 });
 assert.equal((await deletion(source.id,source.versionId)).reason,null);
 const removed=await deletion(source.id,source.versionId,true);
 assert.equal(removed.status,200,JSON.stringify(removed.value));
 const replay=await f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 assert.equal(replay.status,200,JSON.stringify(replay.value));
 assert.deepEqual(replay.value.candidates,sync.value.candidates);
 assert.ok(!(await f.call(graph)).value.nodes.some(node=>[source.id,candidateId].includes(node.id)));
 w.item.requirement_version='v2';w.item.status='prompt_ready';w.item.active_call=null;
 await w.save();
 assert.equal((await begin(f,w,{projectId,pageId,sourceVersionId:source.versionId})).status,409);
 assert.equal((await f.call(base+'/undo',{})).status,200);
 assert.equal((await begin(f,w,{projectId,pageId,sourceVersionId:source.versionId})).status,200);
 const redo=await f.call(base+'/redo',{});
 assert.equal(redo.status,409,JSON.stringify(redo.value));
 assert.match(redo.value.error,/换风格任务/);
});

test('原界面可查看失败和正式候选，跨界面迟到与重复回写保留已采用旧稿',async t=>{
 const f=await fixture(t),w=await work(f);
 const {value:imported}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const target={projectId:imported.projectId,pageId:imported.pageId};
 const pageB=await f.call(`/api/projects/${target.projectId}/pages`,{name:'另一个界面',width:80,height:60,operationId:randomUUID()});
 const other=pageB.value.pages.at(-1).id;
 const opening=await begin(f,w,target);
 assert.equal(opening.status,200,JSON.stringify(opening.value));
 const sync=request=>f.call('/api/canvas/restyle/sync',{requestId:request.requestId});
 const {value:first}=opening,oldBytes=solidPng(41,21,[57,70,81,255]);
 const firstCall=await recordCandidate(w,oldBytes);
 await recordFormal(w,firstCall,oldBytes);
 const linked=await sync(first);
 assert.equal(linked.status,200,JSON.stringify(linked.value));
 assert.equal(linked.value.pageId,target.pageId);
 const old=linked.value.candidates[0];
 const canvas=new URL(f.origin);canvas.searchParams.set('canvas',randomUUID());canvas.searchParams.set('projectId',target.projectId);canvas.searchParams.set('pageId',target.pageId);
 const view=await openEditorPage({origin:canvas.href});t.after(()=>view.dispose());
 assert.ok(view.$(`#canvas-restyle-select-${old.id}`));
 await view.click(`#canvas-restyle-preview-${old.id}`);
 assert.equal(view.$('#canvas-file-preview-image').hidden,false);
 assert.deepEqual((await f.call(view.$('#canvas-file-preview-image').src)).value,oldBytes);
 await view.click('#canvas-file-preview-close');
 assert.equal(view.location.searchParams.get('pageId'),target.pageId);
 await view.click(`#canvas-restyle-select-${old.id}`);
 assert.match(view.$('#canvas-restyle-feedback').textContent,/已采用/);
 const base=`/api/projects/${target.projectId}`;
 const adopted=(await f.call(base)).value.visualDrafts.pageSelections[target.pageId];
 assert.equal(adopted.candidateId,old.id);
 assert.deepEqual((await f.call(`${base}/references/${adopted.referenceId}`)).value,oldBytes);
 const analysis='/api/canvas/component-observation';
 const pictures=(await f.call(`${analysis}/state?${new URLSearchParams(target)}`)).value;
 assert.ok(pictures.sources.some(source=>source.kind==='original'&&source.sha256===w.source.sha256));
 const prepared=await f.call(`${analysis}/prepare`,target);
 assert.equal(prepared.status,200,JSON.stringify(prepared.value));
 assert.equal(prepared.value.target.sourceVersionId,old.id);
 assert.equal(prepared.value.target.sourceSha256,hash(oldBytes));
 assert.deepEqual(await readFile(prepared.value.filePath),oldBytes);

 w.item.requirement_version='v2';w.item.status='prompt_ready';w.item.active_call=null;
 await w.save();
 const nextRequest=await begin(f,w,{...target,sourceVersionId:first.sourceVersionId,instructions:'保留原界面，另做新稿'});
 assert.equal(nextRequest.status,200,JSON.stringify(nextRequest.value));
 const badBytes=solidPng(45,24,[14,30,20,255]),nextBytes=solidPng(60,32,[75,16,19,255]);
 await recordCandidate(w,badBytes,{status:'needs_repair',note:'返回控制与原图不符'});
 const failure=await sync(nextRequest.value);
 assert.equal(failure.value.status,'needs_repair');
 assert.equal(failure.value.reason,'返回控制与原图不符');
 assert.equal(failure.value.candidates[0].skillStatus,'needs_repair');
 const rejected=await f.call('/api/canvas/restyle/adopt',{...target,candidateId:failure.value.candidates[0].id,expectedSelectionId:old.id});
 assert.equal(rejected.status,409);

 const nextCall=await recordCandidate(w,nextBytes);
 await rm(join(w.manifest.output_dir,`${w.stem}.png`));
 await rm(join(w.manifest.output_dir,`${w.stem}.components.json`));
 await recordFormal(w,nextCall,nextBytes);
 const atOther=new URL(canvas);atOther.searchParams.set('pageId',other);
 const otherView=await openEditorPage({origin:atOther.href});t.after(()=>otherView.dispose());
 const [late,duplicate]=await Promise.all([sync(nextRequest.value),sync(nextRequest.value)]);
 assert.equal(late.status,200,JSON.stringify(late.value));
 assert.deepEqual(late.value.candidates,duplicate.value.candidates);
 assert.equal(otherView.location.searchParams.get('pageId'),other);
 assert.equal(otherView.$('#canvas-restyle').hidden,true,'其他界面的换风格记录不应在当前空白界面提供入口');
 assert.equal(otherView.$('#project-screen-review-page').hidden,true,'当前界面没有整图或原批次可审核');
 assert.equal(view.$('#canvas-restyle').hidden,false);
 assert.equal(view.$('#project-screen-review-page').hidden,false);
 const after=(await f.call(base)).value;
 assert.equal(after.visualDrafts.pageSelections[target.pageId].candidateId,old.id);
 assert.equal(after.visualDrafts.pageSelections[other],undefined);
 assert.equal(after.visualDrafts.candidates.length,3);
 assert.deepEqual((await f.call(`${base}/visual-original-images/${old.id}`)).value,oldBytes);
 await view.click('#canvas-restyle-refresh');
 const next=late.value.candidates.find(candidate=>candidate.skillStatus==='accepted');
 assert.deepEqual((await f.call(`${base}/visual-original-images/${next.id}`)).value,nextBytes);
 await view.click(`#canvas-restyle-select-${next.id}`);
 assert.match(view.$('#canvas-restyle-feedback').textContent,/已采用/);
 const reopened=await openEditorPage({origin:canvas.href});t.after(()=>reopened.dispose());
 assert.match(reopened.$(`#canvas-restyle-select-${next.id}`).textContent,/已采用/);
 const reviewUrl=new URL(canvas);reviewUrl.searchParams.set('screenReview','1');
 const review=await openEditorPage({origin:reviewUrl.href});t.after(()=>review.dispose());
 await review.waitFor(()=>review.$('#project-screen-review-analysis-'+target.pageId),'历史链接定位原采用界面');
 assert.equal(review.$('#project-screen-review').open,true);
 await review.click('#project-screen-review-close');
 assert.equal(review.location.searchParams.get('pageId'),target.pageId);
 assert.match(review.$(`#canvas-restyle-select-${next.id}`).textContent,/已采用/);
 assert.equal((await f.call('/api/canvas/restyle/adopt',{...target,candidateId:old.id,expectedSelectionId:old.id})).status,409);
});

test('迟到的历史稿需要完整晋级证据才可采用',async t=>{
 const f=await fixture(t),w=await work(f);
 const {value:page}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const target={projectId:page.projectId,pageId:page.pageId},{value:old}=await begin(f,w,target);
 const bytes=solidPng(34,22,[61,49,36,255]);
 await recordFormal(w,await recordCandidate(w,bytes),bytes);
 w.item.requirement_version='v2';w.item.status='prompt_ready';w.item.active_call=null;
 await w.save();
 const late=await f.call('/api/canvas/restyle/sync',{requestId:old.requestId});
 assert.equal(late.status,200,JSON.stringify(late.value));
 assert.equal(late.value.status,'historical');
 const [candidate]=late.value.candidates;
 assert.equal(candidate.skillStatus,'historical');
 const adopt=await f.call('/api/canvas/restyle/adopt',{...target,candidateId:candidate.id,expectedSelectionId:null});
 assert.equal(adopt.status,409);
});

async function historicalRestyleFixture(t,schemaVersion=4,promptText='# 原换风格提示词\n保留签到按钮的原位置，使用青色描边。\n'){
 const f=await fixture(t),w=await work(f);
 const prompt=await w.artifact(w.item.prompt.path,promptText);
 const output=await w.artifact(join(w.manifest.output_dir,w.stem+'.png'),solidPng(33,21,88));
 const verification=await w.artifact(join(w.manifest.candidate_dir,'verified.json'),JSON.stringify({
  verification_schema_version:2,ok:true,input:output.path,input_sha256:output.sha256,method:'full_screen_generate'
 }));
 const manifest={schema_version:schemaVersion,source_dir:w.manifest.source_dir,prompt_dir:w.manifest.prompt_dir,output_dir:w.manifest.output_dir,
  candidate_dir:w.manifest.candidate_dir,style_ref:w.style,decisions:w.manifest.decisions,
  items:[{stem:w.stem,source:w.source,prompt,status:'accepted',output,verification}]};
 const save=()=>writeFile(w.manifestPath,JSON.stringify(manifest));
 await save();

 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',{filePath:w.source.path,operationId:randomUUID(),createProject:true});
 const register=id=>f.call('/api/canvas/skill-results',{projectId:id,pageId,directory:f.materials});
 const link=(id,registration)=>{
  const entry=registration.entries.find(item=>item.title===w.stem&&item.canLink);
  assert.ok(entry,JSON.stringify(registration));
  return f.call('/api/canvas/skill-results/link',{projectId:id,pageId,registrationId:registration.registrationId,entryId:entry.id});
 };
 const {value:registration}=await register(projectId);
 const {value:linked,status}=await link(projectId,registration);
 assert.equal(status,200,JSON.stringify(linked));
 const graph='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas';
 async function requestPath(id,candidateId){
  const route=graph.replace(projectId,id);
  const node=(await f.call(route)).value.nodes.find(item=>item.id===candidateId);
  assert.ok(node,candidateId);
  return route+'/nodes/'+node.id+'/versions/'+node.versionId+'/legacy-request';
 }
 const detail=await requestPath(projectId,linked.candidateId);
 const {value:original}=await f.call(detail);
 const {value:archive}=await f.call('/api/projects/'+projectId+'/backup',{});
 return {f,w,prompt,promptText,manifest,save,projectId,pageId,registration,linked,register,link,requestPath,detail,original,archive};
}

test('旧换风格清单重新接回的整图可从节点保存风格，预填原登记提示词并保存同图',async t=>{
 const setup=await historicalRestyleFixture(t,4,'# 原换风格提示词\n风格名称：青描边\n配色：青色和冷白\n材质：半哑光陶瓷\n');
 if(!setup)return;
 const {f,projectId,pageId,linked,manifest}=setup;
 const address=new URL(f.origin);
 address.search=new URLSearchParams({projectId,pageId,nodeId:linked.candidateId,view:'versions'});
 const editor=await openEditorPage({origin:address.href});t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#image-version-save-style'));
 await editor.click('#image-version-save-style');
 const bytes=await readFile(manifest.items[0].output.path);
 const preview=editor.$('#saved-style-source-preview').querySelector('img').src;
 assert.deepEqual((await f.call(preview)).value,bytes);
 assert.equal(editor.$('#saved-style-name').value,'青描边');
 assert.equal(editor.$('#saved-style-palette').value,'青色和冷白');
 assert.equal(editor.$('#saved-style-material').value,'半哑光陶瓷');
 await editor.click('#saved-style-save');
 const {value:{styles:[style]}}=await f.call('/api/global-styles');
 assert.equal(style.source.nodeId,linked.candidateId);
 assert.deepEqual((await f.call('/api/global-styles/'+style.id+'/image?referenceId='+style.previewReferenceId)).value,bytes);
 await editor.click('#style-back');
 assert.equal(editor.$('#image-version-node-'+linked.candidateId).getAttribute('aria-pressed'),'true');
});

test('正式换风格旧清单从图版详情提供可核对的提示词',async t=>{
 const setup=await historicalRestyleFixture(t);
 if(!setup)return;
 const {f,w,prompt,promptText,manifest,save,projectId,pageId,registration,linked,detail,original,archive}=setup;
 const address=new URL(f.origin);
 address.search=new URLSearchParams({projectId,pageId,nodeId:linked.candidateId,view:'versions'});
 const editor=await openEditorPage({origin:address.href});t.after(()=>editor.dispose());
 await editor.click('#image-version-read-legacy-request');
 assert.match(editor.$('#image-version-legacy-request').children.map(node=>node.textContent).join('\n'),/保留签到按钮的原位置/);
 assert.equal(original.version,'4');
 assert.equal(original.prompt,promptText);
 assert.equal(original.instructions,undefined);
 const {value:normalCopy}=await f.call('/api/project-import',{archive});
 const copiedDetail=detail.replace(projectId,normalCopy.project.id);
 assert.equal((await f.call(copiedDetail)).value.prompt,promptText);

 // Model a backup written before the historical prompt digest was added.
 const file=archive.files.find(item=>item.path==='project.json');
 const saved=JSON.parse(Buffer.from(file.base64,'base64'));
 delete saved.visualDrafts.candidates.find(candidate=>candidate.id===linked.candidateId).skill.legacyEvidence;
 const bytes=Buffer.from(JSON.stringify(saved));
 Object.assign(file,{base64:bytes.toString('base64'),sha256:hash(bytes),size:bytes.length});
 delete archive.digest;
 archive.digest=hash(JSON.stringify(archive));
 const oldCopyImport=await f.call('/api/project-import',{archive});
 assert.equal(oldCopyImport.status,201,JSON.stringify(oldCopyImport.value));
 const oldCopy=oldCopyImport.value.project.id,oldDetail=detail.replace(projectId,oldCopy);
 assert.equal((await f.call(oldDetail)).value.prompt,promptText);

 await writeFile(prompt.path,'已变化的提示词');
 const {value:changed}=await f.call(detail);
 assert.equal(changed.prompt,undefined);
 assert.match(changed.issue,/提示词暂待核对/);
 await writeFile(prompt.path,promptText);
 const otherPrompt=await w.artifact(join(w.manifest.output_dir,w.stem+'.md'),promptText);
 manifest.items[0].prompt=otherPrompt;
 await save();
 const {value:moved}=await f.call(detail);
 assert.equal(moved.prompt,undefined);
 assert.match(moved.issue,/提示词暂待核对/);
 manifest.items[0].prompt=await w.artifact(prompt.path,'# 后续版提示词\n调整按钮位置。\n');
 await save();
 const {value:rewritten}=await f.call(detail);
 assert.equal(rewritten.requestId,original.requestId);
 assert.equal(rewritten.callId,original.callId);
 assert.equal(rewritten.prompt,undefined);
 assert.match(rewritten.issue,/提示词暂待核对/);
 const refreshed=await f.call('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const entry=refreshed.value.entries.find(item=>item.id===registration.entries[0].id);
 assert.equal(entry.canLink,true);
 const relinked=await f.call('/api/canvas/skill-results/link',{projectId,pageId,registrationId:registration.registrationId,entryId:entry.id});
 assert.equal(relinked.status,200,JSON.stringify(relinked.value));
 assert.equal(relinked.value.candidateId,linked.candidateId);
 const {value:reopened}=await f.call(detail);
 assert.equal(reopened.requestId,original.requestId);
 assert.equal(reopened.callId,original.callId);
 assert.equal(reopened.prompt,undefined);
 assert.match(reopened.issue,/提示词暂待核对/);
 assert.match((await f.call(copiedDetail)).value.issue,/提示词暂待核对/);
 const oldRefresh=await f.call('/api/canvas/skill-results',{projectId:oldCopy,pageId,directory:f.materials});
 assert.equal(oldRefresh.status,200);
 const {value:oldRequest}=await f.call(oldDetail);
 assert.equal(oldRequest.requestId,original.requestId);
 assert.equal(oldRequest.callId,original.callId);
 assert.equal(oldRequest.prompt,undefined);
 assert.match(oldRequest.issue,/提示词暂待核对/);
});

test('旧格式正式稿在原工程和恢复副本重新登记时沿用原图版与原调用',async t=>{
 for(const schemaVersion of [1,2,3,4])await t.test(String(schemaVersion),async t=>{
  const setup=await historicalRestyleFixture(t,schemaVersion);
  if(!setup)return;
  const {f,w,prompt,promptText,manifest,save,projectId,linked,register,link,requestPath,original,archive}=setup;
  assert.equal(original.prompt,promptText);
  const copy=await f.call('/api/project-import',{archive});
  assert.equal(copy.status,201,JSON.stringify(copy.value));
  assert.equal((await f.call(await requestPath(copy.value.project.id,linked.candidateId))).value.prompt,promptText);
  manifest.items[0].prompt=await w.artifact(prompt.path,'# 被替换的提示词\n与原出图无关的正文。\n');
  await save();
  const results=[];
  for(const id of [projectId,copy.value.project.id]){
   const registration=await register(id);
   assert.equal(registration.status,200,JSON.stringify(registration.value));
   const linkedAgain=await link(id,registration.value);
   assert.equal(linkedAgain.status,200,JSON.stringify(linkedAgain.value));
   const {value:after}=await f.call(await requestPath(id,linkedAgain.value.candidateId));
   results.push({id:linkedAgain.value.candidateId,requestId:after.requestId,callId:after.callId,prompt:after.prompt,issue:after.issue});
  }
  const frozen={id:linked.candidateId,requestId:original.requestId,callId:original.callId,prompt:undefined,issue:'原调用记录或提示词暂待核对。'};
  assert.deepEqual(results,[frozen,frozen]);
 });
});

test('旧换风格登记摘要相符时按字节核对提示词，重新写入相同清单不影响详情',async t=>{
 const setup=await historicalRestyleFixture(t);
 if(!setup)return;
 const {f,w,promptText,manifest,prompt,save,linked,detail,projectId,register,archive}=setup;
 const file=archive.files.find(item=>item.path==='project.json');
 const saved=JSON.parse(Buffer.from(file.base64,'base64'));
 delete saved.visualDrafts.candidates.find(candidate=>candidate.id===linked.candidateId).skill.legacyEvidence;
 const bytes=Buffer.from(JSON.stringify(saved));
 Object.assign(file,{base64:bytes.toString('base64'),sha256:hash(bytes),size:bytes.length});
 delete archive.digest;
 archive.digest=hash(JSON.stringify(archive));
 const imported=await f.call('/api/project-import',{archive});
 assert.equal(imported.status,201,JSON.stringify(imported.value));
 const copiedDetail=detail.replace(projectId,imported.value.project.id);
 assert.equal((await f.call(copiedDetail)).value.prompt,promptText);
 const originalManifest=await readFile(w.manifestPath);
 await writeFile(w.manifestPath,originalManifest);
 const later=new Date(Date.now()+10000);
 await utimes(w.manifestPath,later,later);
 const {value:rewritten}=await f.call(copiedDetail);
 manifest.items[0].prompt=await w.artifact(prompt.path,'内容已变化的提示词');
 await save();
 const refresh=await register(imported.value.project.id);
 assert.equal(refresh.status,200,JSON.stringify(refresh.value));
 const {value:changed}=await f.call(copiedDetail);
 assert.match(changed.issue,/提示词暂待核对/);
 assert.equal(rewritten.prompt,promptText);
 const record=saved.canvasSkillResults[0].snapshot.entries.find(item=>item.record?.path===w.manifestPath).record;
 delete record.sha256;
 const unprovenBytes=Buffer.from(JSON.stringify(saved));
 Object.assign(file,{base64:unprovenBytes.toString('base64'),sha256:hash(unprovenBytes),size:unprovenBytes.length});
 delete archive.digest;
 archive.digest=hash(JSON.stringify(archive));
 const unproven=await f.call('/api/project-import',{archive});
 assert.equal(unproven.status,201,JSON.stringify(unproven.value));
 const unprovenId=unproven.value.project.id;
 assert.equal((await register(unprovenId)).status,200);
 const {value:unprovenDetail}=await f.call(detail.replace(projectId,unprovenId));
 assert.equal(unprovenDetail.prompt,undefined);
 assert.match(unprovenDetail.issue,/提示词暂待核对/);
 await writeFile(prompt.path,promptText);
 await writeFile(w.manifestPath,originalManifest);
 assert.equal((await f.call(copiedDetail)).value.prompt,promptText);
});

async function assertFrozenSchemaFivePrompt(t,{legacy=false}={}){
 const f=await fixture(t),w=await work(f);
 const formalPng=solidPng(33,21,88);
 const promptText=await readFile(w.item.prompt.path,'utf8');
 const call=await recordCandidate(w,formalPng);
 await recordFormal(w,call,formalPng);
 const {value:{projectId,pageId}}=await f.call('/api/canvas/single-image',
  {filePath:w.source.path,operationId:randomUUID(),createProject:true});
 async function registerAndLink(projectId){
  const {status,value:registration}=await f.call('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
  assert.equal(status,200,JSON.stringify(registration));
  const entry=registration.entries.find(item=>item.title===w.stem&&item.canLink);
  assert.ok(entry,JSON.stringify(registration));
  const {status:linkedStatus,value}=await f.call('/api/canvas/skill-results/link',
   {projectId,pageId,registrationId:registration.registrationId,entryId:entry.id});
  assert.equal(linkedStatus,200,JSON.stringify(value));
  return value.candidateId;
 }
 async function detail(id,candidateId){
  const graph='/api/projects/'+id+'/pages/'+pageId+'/image-version-canvas';
  const node=(await f.call(graph)).value.nodes.find(item=>item.id===candidateId);
  assert.ok(node,candidateId);
  return (await f.call(graph+'/nodes/'+node.id+'/versions/'+node.versionId+'/legacy-request')).value;
 }
 const candidateId=await registerAndLink(projectId),original=await detail(projectId,candidateId);
 assert.equal(original.prompt,promptText);
 const {value:archive}=await f.call('/api/projects/'+projectId+'/backup',{});
 if(legacy){
  const file=archive.files.find(item=>item.path==='project.json');
  const saved=JSON.parse(Buffer.from(file.base64,'base64'));
  const candidate=saved.visualDrafts.candidates.find(item=>item.id===candidateId);
  assert.equal(candidate.skill.callSnapshotSha256,call.snapshot.sha256);
  assert.equal(candidate.skill.verification.sha256,w.item.verification.sha256);
  delete candidate.skill.callSnapshotSha256;
  const projectBytes=Buffer.from(JSON.stringify(saved));
  Object.assign(file,{base64:projectBytes.toString('base64'),sha256:hash(projectBytes),size:projectBytes.length});
  delete archive.digest;
  archive.digest=hash(JSON.stringify(archive));
 }
 const imported=await f.call('/api/project-import',{archive});
 assert.equal(imported.status,201,JSON.stringify(imported.value));
 const copyId=imported.value.project.id;
 assert.equal(await registerAndLink(copyId),candidateId);
 assert.equal((await detail(copyId,candidateId)).prompt,promptText);

 const changedText='# 更新过的调用快照\n与实际制作无关的提示词。';
 w.item.prompt=await w.artifact(w.item.prompt.path,changedText);
 call.inputs.prompt=w.item.prompt;
 const snapshot=JSON.parse(await readFile(call.snapshot.path,'utf8'));
 call.snapshot=await w.artifact(call.snapshot.path,JSON.stringify({...snapshot,inputs:call.inputs,prompt_text:changedText}));
 if(legacy){
  await w.save();
  const conflict=await detail(copyId,candidateId);
  assert.equal(conflict.prompt,undefined);
  assert.match(conflict.issue,/提示词暂待核对/);
 }
 await recordFormal(w,call,formalPng);
 for(const id of [projectId,copyId]){
  assert.equal(await registerAndLink(id),candidateId);
  const changed=await detail(id,candidateId);
  assert.equal(changed.requestId,original.requestId);
  assert.equal(changed.callId,original.callId);
  assert.equal(changed.prompt,undefined);
  assert.match(changed.issue,/提示词暂待核对/);
 }
}

test('第五版正式稿在恢复后沿用原调用摘要，回接不接受替换的快照正文',async t=>{
 await assertFrozenSchemaFivePrompt(t);
});

test('早期第五版正式稿在回接后仍按原晋级凭据核对调用提示词',async t=>{
 await assertFrozenSchemaFivePrompt(t,{legacy:true});
});
