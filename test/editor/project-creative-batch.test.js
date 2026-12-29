import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,realpath,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest} from '../../src/editor/reference-planning.js';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {prepareImageVersionAdoption,prepareAdoptionRestoration} from '../../test-support/image-version-restoration-fixture.js';

async function fixture(t,externalStyle=false,executor='fixture-thread'){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-style-batch-'))),service=new ProjectService(join(root,'projects'));
 const {origin,server}=await startTestServer(()=>createEditorServer({service,root:service.root}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function ok(path,body,status=200){
  if(path.endsWith('/creative/control')){
   body={executor,editor:['pause','resume','review','retry','amend','rework'].includes(body.action),...body};
   if(body.editor)path=path.replace('/creative/control','/creative/editor-control');
  }
  const r=await fetch(new URL(path,origin),{method:body?'POST':'GET',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
  assert.equal(r.status,status,path+' '+result?.error);return result;
 }
 const f=await prepareImageVersionAdoption({ok,origin,directory:root});
 const rules={palette:'金色',shape:'圆形',material:'铜',effects:'外发光'};
 const {style}=await service.globalStyles.create(service.current(f.projectId),{operationId:randomUUID(),name:'战役',rules},async()=>({
  source:{projectId:externalStyle?randomUUID():f.projectId,pageId:f.pageId},sources:[{name:'示例',bytes:solidPng(80,60,55)}],validate(){}}));
 const path=f.projectPath+'/creative',bind=async(s,pageId)=>ok(path+'/style',{pageId,revision:(await ok(f.projectPath)).revision,
  styleId:s?.id??null,expectedDigest:s?.digest});
 return {...f,root,origin,ok,style,bind,path,service};
}

test('工程使用明确版本，新建页默认继承，页面可覆盖并恢复跟随，库更新后由用户决定同步',async t=>{
 const f=await fixture(t),{ok,bind,style,path,projectPath}=f;
 await bind(style);
 const {pages}=await ok(projectPath+'/pages',{operationId:randomUUID(),name:'英雄',width:128,height:96});
 const pageId=pages.at(-1).id;
 const changed=(await ok('/api/global-styles/update',{styleId:style.id,expectedDigest:style.digest,name:'新版本',rules:style.rules,references:style.references.map(({id})=>({id}))})).style;
 const current=await ok(projectPath+'/open',{});
 assert.equal(current.projectStyles.default.number,1);
 const save=()=>ok(projectPath+'/visual-input',{pageId,width:128,height:96,functions:'英雄面板'});
 assert.equal((await save()).visualDrafts.input.savedStyle.number,1);
 await bind(changed,pageId);
 assert.equal((await save()).visualDrafts.input.savedStyle.number,2);
 await bind(null,pageId);
 assert.equal((await save()).visualDrafts.input.savedStyle.number,1);
 await bind(changed);
 assert.equal((await save()).visualDrafts.input.savedStyle.number,2);
 await ok(path+'/style',{revision:1,styleId:null},409);
 await bind(null);
 assert.equal((await ok(projectPath)).projectStyles.default,null);
});

test('采用的分层稿按设计尺寸保存为风格或追加参考，保留来源与主参考',async t=>{
 const f=await fixture(t),{ok,path,style,pageId}=f;
 const {node}=await prepareAdoptionRestoration(ok,f,f.root);
 await ok(f.route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const input={operationId:randomUUID(),pageId,versionId:node.versionId,name:'签到终稿',png:solidPng(80,60,42).toString('base64')};
 await ok(path+'/layered-style',{...input,png:solidPng(40,30).toString('base64')},409);
 const saved=(await ok(path+'/layered-style',input)).style;
 assert.equal(saved.source.interfaceVersionId,node.versionId);
 assert.equal(saved.references[0].width,80);
 assert.equal((await ok(path+'/layered-style',input)).style.id,saved.id);
 const next=(await ok(path+'/layered-style',{...input,styleId:style.id,expectedDigest:style.digest})).style;
 assert.equal(next.number,2);assert.equal(next.references[1].source.pageId,pageId);
 assert.equal(next.previewReferenceId,style.previewReferenceId);
});

test('批量处理从工程确定范围和基准，冻结任务幂等，插件可读，风格更新不改变冻结参考',async t=>{
 const f=await fixture(t),{ok,bind,style,path,projectPath}=f;
 await bind(style);
 const next=await ok(projectPath+'/pages',{name:'第二页',width:80,height:60,operationId:randomUUID()});
 const second=next.pages.at(-1).id;
 await ok(projectPath+'/references',{pageId:second,name:'第二页.png',role:'structure',canvasAction:'replace',png:solidPng(80,60,60).toString('base64')});
 const plan=await ok(path+'/scope');
 assert.equal(plan.pages.length,2);assert.equal(plan.pages[0].baseline,true);
 assert.equal(plan.pages[1].source.width,80);
 const action={stage:'restyle',operationId:randomUUID(),scopeDigest:plan.scopeDigest,pageIds:[second],limit:1};
 await ok(path+'/freeze',{...action,pageIds:[f.pageId]},409);
 const pack=await ok(path+'/freeze',action);
 assert.equal((await ok(path+'/freeze',action)).batchId,pack.batchId);
 assert.equal(pack.budget,1);assert.equal(pack.used,0);assert.equal(pack.items.length,1);
 assert.ok(pack.prompt.includes(pack.batchId)&&pack.prompt.includes('布局')&&pack.prompt.includes('layerscene_canvas_context'));
 const context=await ok('/api/canvas/context?projectId='+f.projectId);
 assert.equal(context.creativeBatches[0].batchId,pack.batchId);
 if(process.platform==='win32'){
  const command=context.creativeBatches[0].command;
  assert.ok(pack.prompt.includes(command));
  const {spawnSync}=await import('node:child_process');
  const shell=join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  // 用无效批次标识在任何网络请求前确认已进入随包命令行程序。
  const result=spawnSync(shell,['-NoProfile','-Command','[Console]::OutputEncoding=[Text.Encoding]::UTF8; '+command.replace(pack.batchId,'invalid')],{
   env:{...process.env,Path:'',PATH:''},windowsHide:true,encoding:'utf8'});
  assert.match(result.stderr,/编辑器复制的完整任务命令/);
 }
 await bind(null);
 const frozen=await ok(path+'/task?batchId='+pack.batchId);
 assert.equal(frozen.items[0].style.number,1);
 assert.equal(frozen.items[0].style.references[0].sha256,style.references[0].sha256);
 assert.equal(frozen.prompt,pack.prompt);
 assert.equal((await ok(path+'/scope')).batches.length,1);
});

test('批次交接拒绝重复领取与超范围，暂停、失败重试沿用绑定，换风格准备不发起调用',async t=>{
 const f=await fixture(t),{path,ok,pageId}=f;
 await f.bind(f.style);
 const plan=await ok(path+'/scope');
 const pack=await ok(path+'/freeze',{operationId:randomUUID(),stage:'restyle',scopeDigest:plan.scopeDigest,pageIds:[pageId],explicitIds:[pageId]});
 const act=(action,extra={},status=200)=>ok(path+'/control',{batchId:pack.batchId,hash:pack.hash,action,pageId,...extra},status);
 await act('take',{hash:'错误'},409);
 await act('pause');await act('take',{},409);
 await act('resume');await act('take',{pageId:randomUUID()},409);
 const work=await act('take');
 assert.equal(work.phase,'restyle');assert.equal(work.style.name,'战役');assert.ok(work.sourcePath);
 await act('take',{},409);
 await act('fail',{reason:'参考暂不可用',ticket:work.ticket});
 const retry=await act('retry');
 assert.equal(retry.items[0].state,'waiting');
 const again=await act('take');
 await act('prepare',{ticket:again.ticket},409);
 const ready=await act('prepare',{ticket:again.ticket,confirmed:true,theme});
 assert.equal(ready.budget.remaining,1);assert.equal(ready.budget.used,0);
 assert.equal((await act('prepare',{ticket:again.ticket,confirmed:true,theme})).requestId,ready.requestId);
 assert.equal((await ok(path+'/task?batchId='+pack.batchId)).used,0);
});

async function takePage(f,stage){
 const {ok,path,pageId}=f,plan=await ok(path+'/scope');
 const pack=await ok(path+'/freeze',{operationId:randomUUID(),stage,scopeDigest:plan.scopeDigest,pageIds:[pageId],explicitIds:[pageId]});
 const act=(action,extra={},status=200)=>ok(path+'/control',{batchId:pack.batchId,hash:pack.hash,action,pageId,...extra},status);
 const {ticket}=await act('take');
 return {plan,pack,run:(action='prepare',extra={},status)=>act(action,{ticket,...extra},status),read:()=>ok(path+'/task?batchId='+pack.batchId)};
}
async function designBatch(t,stage='restyle',width=1280,height=720,source=[575,1021],executor){
 const f=await fixture(t,false,executor);
 await f.bind(f.style);
 const next=await f.ok(f.projectPath+'/pages',{name:'英雄',width,height,operationId:randomUUID()});
 const pageId=next.pages.at(-1).id;
 await f.ok(f.projectPath+'/references',{pageId,name:'英雄.png',role:'structure',canvasAction:'replace',
  png:solidPng(...source,60).toString('base64')});
 const work=await takePage({...f,pageId},stage);
 const ready=await work.run('prepare',{confirmed:true,theme});
 return {...f,pageId,work,ready};
}

test('批量换风格按设计画幅将竖图改为横屏重新布局，冻结高清比例并交接同一提示词',async t=>{
 const {work,ready}=await designBatch(t);
 assert.deepEqual(ready.designSize,{width:1280,height:720});
 assert.equal(ready.decisions.layout,'reflow');
 assert.equal(ready.decisions.target,'landscape');
 assert.match(ready.prompt.text,/1280×720.*16:9.*横屏/);
 assert.match(ready.prompt.text,/重新布局/);
 assert.match(ready.prompt.text,/功能.*文字.*数字/);
 assert.match(work.pack.prompt,/设计画幅/);
 assert.doesNotMatch(work.pack.prompt,/保留[^。]*横竖方向/);
 const plan=JSON.parse(await readFile(ready.planPath));
 assert.equal(plan.prompt,ready.prompt.text);
 assert.deepEqual(plan.designSize,ready.designSize);
 assert.equal((await work.read()).used,0);
});

test('完整流程在授权前拒绝错误画幅或被改写的计划，暂停与单页入口均不能绕过，保留预算',async t=>{
 const {work,ready,ok,root}=await designBatch(t,'full');
 const {requestId,planPath}=ready,plan=JSON.parse(await readFile(planPath));
 const begin={confirmed:true,planPath};
 await work.run('pause');
 await work.run('begin',begin,409);
 await ok('/api/canvas/restyle/begin',{...begin,requestId},409);
 await work.run('resume');
 for(const change of [{designSize:{width:720,height:1280}},{layout:'in_place'},{prompt:'以原图为准，生成竖屏'}]){
  const wrong=join(root,'错误计划.json');
  await writeFile(wrong,JSON.stringify({...plan,...change}));
  assert.match((await work.run('begin',{confirmed:true,planPath:wrong},409)).error,/画幅/);
 }
 assert.equal(JSON.parse(await readFile(ready.manifestPath)).calls.length,0);
 assert.equal((await work.read()).used,0);
 const {dispatch}=await work.run('begin',begin);
 assert.equal(dispatch.maySubmit,true);
 assert.equal(dispatch.prompt,plan.prompt);
 assert.equal((await work.run('begin',begin)).dispatch.maySubmit,false);
});

async function returnFrame(f,width,height){
 const {work,ready}=f;
 const {dispatch}=await work.run('begin',{confirmed:true,planPath:ready.planPath});
 const raw=join(f.root,'合成回执.png');
 await writeFile(raw,solidPng(width,height,72));
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 await promisify(execFile)(ready.python,['-B',ready.resources['scripts/ui_style_job.py'],'return-result',
  ready.manifestPath,'--call-id',dispatch.callId,'--result',raw],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 return (await work.run('sync')).pages[0];
}

test('回接实测 PNG 画幅，竖图、横屏错误比例和低分辨率均保留原件与消耗并阻止继续',async t=>{
 for(const [width,height] of [[941,1672],[1600,1200],[640,360]]){
  const f=await designBatch(t,'full');
  const row=await returnFrame(f,width,height);
  assert.equal(row.state,'failed');
  assert.match(row.reason,/画幅.*1280×720/);
  assert.ok(row.reason.includes(width+'×'+height));
  assert.equal(row.phase,'restyle');
  assert.equal((await f.work.read()).used,1);
  const result=await f.ok('/api/canvas/restyle/sync',{requestId:f.ready.requestId});
  assert.equal(result.status,'needs_repair');
  assert.equal(result.candidates[0].skillStatus,'needs_repair');
  assert.equal(result.files.formal,null);
  const job=JSON.parse(await readFile(f.ready.manifestPath));
  assert.equal(job.calls.length,1);
  assert.deepEqual(await readFile(job.calls[0].result.path),solidPng(width,height,72));
 }
});

test('1672×941 高清横图通过画幅核验后仍须审核，其他方向和相同比例分别交接',async t=>{
 const f=await designBatch(t);
 const row=await returnFrame(f,1672,941);
 assert.equal(row.state,'running');
 assert.match(row.reason,/画幅通过.*审核/);
 for(const [width,height,target,layout] of [[720,1280,'portrait','reflow'],[1280,720,'landscape','reflow'],[1024,1024,'square','reflow']]){
  const {ready}=await designBatch(t,'restyle',width,height,[1672,941]);
  assert.equal(ready.decisions.target,target);
  assert.equal(ready.decisions.layout,layout);
 }
});

test('旧批次已领取的零调用清单仅在恢复并明确准备后改用设计画幅，保留旧清单和原批次',async t=>{
 const f=await fixture(t);
 await f.bind(f.style);
 const work=await takePage(f,'restyle'),{batchId}=work.pack;
 const root=join(f.service.directory(f.projectId),'.creative-batches'),base=join(root,batchId,f.pageId);
 const promptDir=join(base,'prompts'),manifestPath=join(base,'ui-style-job.json');
 await mkdir(promptDir,{recursive:true});
 const {createHash}=await import('node:crypto');
 async function artifact(path,bytes){
  await writeFile(path,bytes);return {path,sha256:createHash('sha256').update(bytes).digest('hex')};
 }
 const source=await artifact(join(base,'screen.png'),f.sourceBytes),style=await artifact(join(base,'style.png'),solidPng(80,60,55));
 const prompt=await artifact(join(promptDir,'screen.md'),'沿用原画幅');
 const manifest=JSON.stringify({schema_version:5,decisions:{delivery:'image',target:'keep',layout:'in_place'},
  calls:[],style_ref:style,items:[{stem:'screen',status:'prompt_ready',source,prompt,requirement_version:'v1'}],
  budget:{page_limit:1,batch_limit:1},output_dir:join(base,'output'),candidate_dir:join(base,'candidates'),prompt_dir:promptDir});
 await writeFile(manifestPath,manifest);
 const old=await f.ok('/api/canvas/restyle/start',{manifestPath,stem:'screen',sourcePath:source.path,
  styleReferencePath:style.path,instructions:'沿用原画幅',projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id});
 const statePath=join(root,batchId+'.json'),state=JSON.parse(await readFile(statePath));
 state.progress[f.pageId].requestId=old.requestId;
 await writeFile(statePath,JSON.stringify(state));
 await work.run('pause');
 await work.run('prepare',{confirmed:true,theme},409);
 await work.run('resume');
 const ready=await work.run('prepare',{confirmed:true,theme});
 assert.notEqual(ready.requestId,old.requestId);
 assert.equal((await work.run('prepare',{confirmed:true,theme})).requestId,ready.requestId);
 assert.equal((await work.read()).items[0].previousRequestId,old.requestId);
 assert.equal((await work.read()).used,0);
 assert.equal(await readFile(manifestPath,'utf8'),manifest);
 assert.equal((await f.ok('/api/canvas/restyle/sync',{requestId:old.requestId})).status,'cancelled');
});

test('识别直接复用原图和内置批次，恢复时返回同一工作流、分析目标和领取凭据',async t=>{
 const f=await fixture(t),work=await takePage(f,'observe');
 const prepared=await work.run();
 assert.equal(prepared.analysisTarget.pageId,f.pageId);
 assert.ok(prepared.workflowRoot&&prepared.publish);
 assert.match(work.pack.prompt,/禁止.*个人 Skill/);
 const status=await work.run('status'),taken=await work.run('recover');
 assert.deepEqual(status.workflowSources.observe,taken.workflowSource);
 assert.equal(status.workflowSources.produce.fingerprint,work.pack.workflows.production.fingerprint);
 assert.deepEqual(taken.workflowSource,prepared.workflowSource);
 assert.equal(prepared.workflowSource.root,prepared.workflowRoot);
 assert.equal(prepared.workflowSource.fingerprint,prepared.analysisTarget.workflowFingerprint);
 assert.deepEqual(prepared.workflowSource.stage,prepared.workflow.stage);
 assert.equal(prepared.incremental.skill.version,'component-reuse-v5');
 assert.match(prepared.incremental.skill.text,/纯置灰.*instanceDetails.*presentation.grayscale/);
 assert.deepEqual((await work.run()).analysisTarget,prepared.analysisTarget);
 assert.equal((await work.run('sync')).pages[0].state,'running');
});
test('旧分层缺失清单指针时可从同级清单补证，后续修订不改变原证据',async t=>{
 const {rename}=await import('node:fs/promises');
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const dir=join(f.service.directory(f.projectId),'image-version-canvas');
 const file=join(dir,f.pageId,node.id,node.versionId,'layout.json');
 const snapshot=JSON.parse(await readFile(file));
 const list=snapshot.restoration.list;
 delete snapshot.restoration;
 await writeFile(file,JSON.stringify(snapshot));
 await rename(join(dir,'evidence',list.sha256+'.md'),join(f.root,'离线清单证据.md'));
 const route=f.route+'/nodes/'+node.id+'/versions/'+node.versionId;
 const original=await readFile(join(f.root,'签到(组件列表).md'));
 const adopted=await f.ok(route+'/adopt',{});
 assert.equal(adopted.attachedRestoration?.list?.id,list.id);
 assert.equal(adopted.attachedRestoration.list.sha256,list.sha256);
 await writeFile(join(f.root,'签到(组件列表).md'),'新修订待核验');
 assert.deepEqual(await f.ok(route+'/component-list'),original);
});


test('分层稿人工更改文字用途后保留原始识别依据，程序绑定和重新打开使用新用途',async t=>{
 const {deliveryBinding}=await import('../../src/editor/delivery-integration.js');
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const route=n=>f.route+'/nodes/'+n.id+'/versions/'+n.versionId;
 const read=async n=>(await f.ok(route(n)+'/layers')).layout.layers;
 const layers=await read(node),label=layers.find(l=>l.type==='text');
 assert.equal(label.restorationText.classification,'fixed');
 Object.assign(label,{role:'value',content:'01:20'});
 const {node:child}=await f.ok(route(node)+'/branch',{operationId:randomUUID(),layers});
 const saved=await read(child),number=saved.find(l=>l.id===label.id);
 assert.equal(deliveryBinding(number).source,'runtime');
 assert.equal(deliveryBinding(number).kind,'value');
 assert.equal(deliveryBinding((await read(node)).find(l=>l.id===label.id)).source,'copy');
 number.role='ordinary';
 const {node:copy}=await f.ok(route(child)+'/branch',{operationId:randomUUID(),layers:saved});
 assert.equal(deliveryBinding((await read(copy)).find(l=>l.id===label.id)).source,'copy');
});

test('已通过分层补齐早期缺失证据，整批重复确认与切回历史采用均保留确切清单',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 const {ok,pageId,projectId,service}=f,route=n=>f.route+'/nodes/'+n.id+'/versions/'+n.versionId;
 const file=join(service.directory(projectId),'image-version-canvas',pageId,node.id,node.versionId,'layout.json');
 const snapshot=JSON.parse(await readFile(file)),list=snapshot.restoration.list;
 const currentList=service.current(projectId).canvasComponentLists.find(l=>l.id===list.id);
 assert.equal(list.observationVersion,currentList.observationVersion??0);
 assert.deepEqual(list.observations,currentList.observations);
 await ok(route(node)+'/adopt',{});
 assert.equal(service.pageFor(service.current(projectId),pageId).imageVersionCanvas.adoptions.find(a=>a.versionId===node.versionId).componentSource.observationVersion,list.observationVersion);
 const restore=await takePage(f,'restore');
 await restore.run();
 const {batchId,hash}=restore.pack;
 const review=(action,extra={})=>ok(f.path+'/layer-quality',{batchId,hash,action,revision:service.current(projectId).revision,...extra});
 const target={pageId,nodeId:node.id,versionId:node.versionId,expectedAdopted:node.versionId};
 await review('review',{...target,decision:'pass'});
 const graph=()=>service.pageFor(service.current(projectId),pageId).imageVersionCanvas;
 const chosen=()=>graph().adoptions.find(a=>a.versionId===node.versionId);
 const strip=async()=>{
  const legacy=structuredClone(graph());
  const a=legacy.adoptions.find(a=>a.versionId===node.versionId);
  delete a.attachedRestoration;
  delete a.componentSource.listId;
  delete a.componentSource.listVersion;
  delete a.componentSource.listSha256;
  await service.save(projectId,{qualityGraphs:[{pageId,graph:legacy}]},service.current(projectId).revision);
 };
 delete snapshot.restoration;
 await writeFile(file,JSON.stringify(snapshot));
 await strip();
 const at=chosen().adoptedAt,history=structuredClone(graph().adoptionHistory);
 await review('adoptPassed',{pages:[target]});
 assert.equal(chosen().attachedRestoration?.list?.id,list.id);
 assert.equal(chosen().componentSource.listSha256,list.sha256);
 assert.equal(chosen().adoptedAt,at);
 assert.deepEqual(graph().adoptionHistory,history);
 assert.equal((await review('adoptPassed',{pages:[target]})).count,0);
 const {layout}=await ok(route(node)+'/layers');
 const {node:second}=await ok(route(node)+'/branch',{operationId:randomUUID(),layers:layout.layers});
 await ok(route(second)+'/adopt',{});
 await strip();
 await ok(route(node)+'/adopt',{});
 assert.equal(chosen().attachedRestoration?.list?.id,list.id);
 assert.equal(chosen().adoptedAt,at);
 const current=service.current(projectId),source=current.canvasComponentLists.find(x=>x.id===list.id);
 await service.save(projectId,{canvasComponentLists:[...current.canvasComponentLists,{...source,id:randomUUID(),version:source.version+1}]},current.revision);
 await service.open(projectId);
 assert.equal(chosen().attachedRestoration?.list?.id,list.id);
 assert.equal((await review('list')).rows[0].versionId,node.versionId);
 const {layout:editing}=await ok(route(node)+'/layers');
 editing.layers.find(l=>l.type==='text').content='手调后';
 const {node:edited}=await ok(route(node)+'/save',{operationId:randomUUID(),layers:editing.layers});
 await service.open(projectId);
 const manual=(await review('list')).rows[0];
 assert.equal(manual.versionId,edited.versionId,manual.skip);
 assert.equal(manual.adopted,node.versionId);
 assert.equal(manual.decision,null);
 assert.equal(manual.protectedPage,true);
 await ok(f.path+'/layer-quality',{batchId,hash,action:'adoptPassed',revision:service.current(projectId).revision,pages:[target]},409);
 assert.equal(graph().adoptedLayered.versionId,node.versionId);
});

test('已有审核件可批量生成独立分层稿及三画幅检查，复用已采用版本和确认',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 await f.ok(f.route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const restore=await takePage(f,'restore');
 await restore.run();
 assert.equal((await restore.read()).items[0].state,'completed');
 const adapt=await takePage(f,'adapt');
 await adapt.run();
 const page=(await adapt.read()).items[0];
 assert.equal(page.state,'completed');assert.equal(page.viewports.length,3);
 assert.equal((await f.ok(f.route)).adoptedLayered.versionId,node.versionId);
});

const assemblyOwner='0a3ca963-9c24-429e-8d10-60b0bc18f5c2';
async function assemblyFixture(t,gray=false,palette=false){
 const f=await designBatch(t,'observe',80,60,[80,60],assemblyOwner),{work,ready,ok,path,pageId}=f;
 const {adoptionFixtureList}=await import('../../test-support/image-version-restoration-fixture.js');
 const listPath=ready.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 const rows=adoptionFixtureList+(palette?'| C02 | 绿色底板 | 包含绿色连续边框，排除数字 | 透明PNG | sign-in-green |\n':gray?'| C02 | 宝石 | 包含蓝宝石，排除边框 | 单图 | gem |\n':'');
 const panel={componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
  evidence:'合成底板',status:'observed',observationMethod:'actual-image-review'};
 const colors={group:'签到',evidence:'相同底板，只换颜色',difference:'color',target:'#389ae8'};
 const observations=palette?[{...panel,instanceDetails:[{placementId:'a'}],palette:colors},
  {...panel,componentId:'C02',referenceBBox:[42,3,72,25],instanceDetails:[{placementId:'b'}],palette:{...colors,target:'#269e58'}}]:
  gray?[{...panel,repeatBoxes:[[42,3,72,25]],instanceDetails:[{z:1},{z:2,presentation:{grayscale:1}}]},
  {...panel,componentId:'C02',includes:'蓝宝石',excludes:'边框',referenceBBox:[4,34,14,44],
   instanceDetails:[{presentation:{grayscale:1}}],question:'仅见灰态，需要原色依据'}]:[panel];
 await writeFile(listPath,rows);
 await work.run('publish',{observation:{listPath,listSha256:digest(rows),planDigest:ready.incremental.digest,observations}});
 const origin={batchId:work.pack.batchId,hash:work.pack.hash};
 const preview=()=>ok(path+'/assembly-plan',origin);
 const freeze=(plan,extra={},status)=>ok(path+'/freeze',{operationId:plan.operationId,stage:'assemble',pageIds:plan.pageIds,
  scopeDigest:plan.scopeDigest,assembleFrom:origin,planHash:plan.planHash,batchLimit:plan.budget,authorizeGeneration:true,...extra},status);
 const control=job=>(action,extra={},status)=>ok(path+'/control',{batchId:job.batchId,hash:job.hash,action,pageId,...extra},status);
 return {...f,preview,freeze,control,origin,listPath};
}

test('一键制作并还原在确认前排除清单原件已变化的页面',async t=>{
 const f=await assemblyFixture(t),plan=await f.preview();
 await writeFile(f.listPath,'修订后清单');
 const changed=await f.preview();
 assert.equal(changed.budget,0);
 assert.match(changed.skips[0].reason,/清单/);
 await f.freeze(plan,{},409);
});

test('一键制作并还原核对识别清单，授权仅绑定本批范围及预算，重复准备复用任务包',async t=>{
 const {preview,freeze,control,work,pageId,ok}=await assemblyFixture(t);
 const plan=await preview();
 assert.equal(plan.budget,6);assert.deepEqual(plan.pageIds,[pageId]);
 await freeze(plan,{authorizeGeneration:false},409);
 await freeze(plan,{batchLimit:7},409);
 await freeze(plan,{planHash:'stale'},409);
 const job=await freeze(plan);
 assert.equal((await freeze(plan)).batchId,job.batchId);
 assert.equal(job.budget,6);assert.equal(job.generationApproval.usable,true);
 assert.match(job.prompt,/自动返修/);
 assert.match(job.prompt,/集中审核/);
 assert.equal((await preview()).existing,job.batchId);
 const act=control(job);
 const ticket=await act('next');
 assert.equal(ticket.phase,'produce');
 assert.equal(ticket.generationApproval.id,job.generationApproval.id);
 assert.equal((await act('status',{executor:'other-thread'})).generationApproval.usable,false);
 await act('pause');
 await act('prepare',{ticket:ticket.ticket},409);
 await act('resume');
 const pack=await act('prepare',{ticket:ticket.ticket});
 assert.ok(pack.packagePath);
 assert.equal((await act('prepare',{ticket:ticket.ticket})).packageSha256,pack.packageSha256);
 const assign={action:'assign',actor:randomUUID(),taskId:pack.taskId,packageSha256:pack.packageSha256};
 await act('pause');
 await act('next',{},409);
 await ok('/api/canvas/component-production/execute',assign,409);
 await act('resume');
 await ok('/api/canvas/component-production/execute',assign,409);
 assign.actor=assemblyOwner;
 assert.equal((await ok('/api/canvas/component-production/execute',assign)).operation,'spawn_agent');
 await act('pause');
 await act('handover',{editor:true,confirmed:true,expectedOwner:assemblyOwner});
 const nextOwner=randomUUID();
 await act('claim',{executor:nextOwner,confirmed:true});
 await act('resume');
 await ok('/api/canvas/component-production/execute',assign,409);
 await ok('/api/canvas/component-production/execute',{...assign,actor:randomUUID(),action:'take'},409);
 await ok('/api/canvas/component-production/execute',{...assign,actor:nextOwner});
 assert.equal((await work.read()).budget,0);
});

test('一键制作并还原按原授权同步合成回执，自动检查三画幅，集中审核绑定确切版次',async t=>{
 const f=await assemblyFixture(t),{ok,path,pageId,projectId}=f;
 const job=await f.freeze(await f.preview()),act=f.control(job);
 const {ticket}=await act('next');
 const packet=await act('prepare',{ticket});
 const read=async()=>(await ok(path+'/task?batchId='+job.batchId)).items[0];
 const {syntheticComponent}=await import('../../test-support/creative-assembly-fixture.js');
 await syntheticComponent(ok,packet,{owner:assemblyOwner});
 const synced=await act('sync',{ticket});
 assert.equal(synced.pages[0].phase,'restore');assert.equal(synced.remaining,5);
 for(const phase of ['restore','adapt']){
  const n=await act('next');
  assert.equal(n.phase,phase);
  await act('prepare',{ticket:n.ticket});
 }
 const done=await read();
 assert.equal(done.state,'completed');assert.equal(done.viewports.length,3);
 assert.equal(job.workflows.assembly.version,'component-assembly-v5');
 assert.equal(done.layerQuality.profile,'layer-quality-v4');
 const quality=await ok(path+'/layer-quality',{batchId:job.batchId,hash:job.hash});
 assert.equal(quality.rows[0].versionId,done.layered);
 assert.equal(quality.calls,0);
 const reviewPath=(action,revision,extra={},status=200)=>ok(path+'/layer-quality',{action,revision,batchId:job.batchId,hash:job.hash,...extra},status);
 const list=await reviewPath('list');
 assert.equal(list.rows[0].versionId,done.layered);
 assert.equal(list.revision,quality.revision);
 assert.deepEqual(list.repairs,[]);
 await reviewPath('auto',quality.revision,{pageIds:[randomUUID()]},409);
 await reviewPath('review',quality.revision,{pageId,nodeId:done.layeredNodeId,versionId:done.layered,decision:'repair',defects:['invalid'],note:'缺陷'},409);
 assert.equal((await reviewPath('auto',quality.revision,{pageIds:[pageId]})).calls,0);
 await reviewPath('auto',quality.revision-1,{},409);
 const corrected=await reviewPath('auto',quality.revision);
 assert.equal(corrected.calls,0);
 assert.equal((await reviewPath('auto',corrected.revision)).count,0);
 await ok(path+'/layer-quality',{batchId:job.batchId,hash:job.hash,action:'apply',revision:quality.revision,planHash:'stale',pageIds:[pageId]},409);
 assert.equal((await act('status')).remaining,5);
 await act('next',{},409);
 const review={batchId:job.batchId,hash:job.hash,pageId,action:'layerReview',decision:'pass',nodeId:done.layeredNodeId,versionId:done.layered};
 await ok(path+'/control',review,409);
 await ok(path+'/editor-control',{...review,versionId:randomUUID()},409);
 await ok(path+'/editor-control',{...review,decision:'repair',note:'核对标题位置'});
 await ok(path+'/editor-control',review);
 await ok(path+'/editor-control',review);
 assert.equal((await read()).layerReview.decision,'pass');
 assert.equal((await read()).displayState,'approved');
 assert.equal((await act('status')).pages[0].layerReview.versionId,done.layered);
 assert.equal((await read()).layerReviews.length,2);
 const graph=f.projectPath+'/pages/'+pageId+'/image-version-canvas';
 const before=await ok(graph);
 assert.equal(before.adoptedLayered,null);
 const choice={nodeId:done.layeredNodeId,versionId:done.layered,pageId,decision:'pass',adopt:true};
 const current=await reviewPath('list');
 await reviewPath('review',current.revision,{...choice,expectedAdopted:randomUUID()},409);
 assert.equal((await ok(graph)).adoptedLayered,null);
 const bulk={pages:[{pageId,nodeId:choice.nodeId,versionId:choice.versionId,expectedAdopted:null}]};
 // 另一批次可复核同一保存版。采用前重读更新的意见，不依赖图版修订号是否变化。
 const dir=join(f.service.directory(projectId),'.creative-batches');
 const other=JSON.parse(await readFile(join(dir,job.batchId+'.json'),'utf8'));
 other.scope.batchId=randomUUID();other.scope.createdAt='2025-01-01T00:00:00Z';other.hash=digest(other.scope);
 const time=new Date(Date.now()+1).toISOString();
 const newer={versionId:choice.versionId,decision:'repair',at:time,note:'核对文字'};
 Object.assign(other.progress[pageId],{layerReview:newer,layerReviews:[newer]});
 await writeFile(join(dir,other.scope.batchId+'.json'),JSON.stringify(other));
 assert.equal((await reviewPath('list')).rows[0].decision.decision,'repair');
 assert.equal((await read()).layerReview.decision,'repair');
 const statusReview=(await act('status')).pages[0];
 assert.equal(statusReview.displayState,'repair');
 assert.deepEqual(statusReview.layerReview,newer);
 assert.equal(statusReview.batchLayerReview.decision,'pass');
 await reviewPath('adoptPassed',current.revision,bulk,409);
 assert.equal((await ok(graph)).adoptedLayered,null);
 await ok(path+'/editor-control',review);
 assert.equal((await reviewPath('list')).rows[0].decision.decision,'pass');
 await reviewPath('adoptPassed',current.revision,{pages:[{...bulk.pages[0],versionId:randomUUID()}]},409);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const ui=await openEditorPage({origin:f.url.href,previewPng:({layout})=>solidPng(layout.width,layout.height,17).toString('base64')});
 t.after(()=>ui.dispose());
 const el=id=>ui.$('#creative-'+id);
 await ui.click('#creative-batch-open');
 await ui.waitFor(()=>el('history').value===job.batchId,'已审核的还原批次');
 await ui.click('#creative-central');
 assert.equal(el('quality-bulk').hidden,false);
 const applying=el('quality-bulk').onclick();
 await ui.waitFor(()=>el('quality-approve-bulk'),'核对整批影响');
 el('quality-approve-bulk').onclick();
 await ui.waitFor(()=>el('quality-approve-bulk')?.textContent==='确认本批三画幅'||!el('quality-bulk').disabled,'三画幅预览');
 assert.equal(el('quality-approve-bulk')?.textContent,'确认本批三画幅',el('quality-status').textContent);
 el('quality-approve-bulk').onclick();
 await applying;
 assert.match(el('quality-status').textContent,/新确认 1 页/);
 await el('quality-bulk').onclick();
 assert.match(el('quality-status').textContent,/沿用确认 1 页/);
 const accepted=await reviewPath('list');
 assert.equal((await reviewPath('adoptPassed',accepted.revision,bulk)).count,0);
 assert.equal((await ok(graph)).adoptedLayered.versionId,done.layered);
 await ok(path+'/editor-control',{...review,adopt:true});
 const after=await ok(graph);
 assert.equal(after.adoptedLayered.versionId,done.layered);
 assert.deepEqual(after.adoptedWhole,before.adoptedWhole);
 const layerPath=(nodeId,versionId)=>graph+'/nodes/'+nodeId+'/versions/'+versionId;
 const original=layerPath(done.layeredNodeId,done.layered);
 const {layout}=await ok(original+'/layers');
 const {node:branch}=await ok(original+'/branch',{operationId:randomUUID(),layers:layout.layers});
 const child=layerPath(branch.id,branch.versionId);
 await ok(child+'/adopt',{expectedAdoptedVersionId:done.layered});
 const fork=(await reviewPath('list')).rows[0];
 assert.equal(fork.versionId,branch.versionId,fork.skip);
 assert.equal(fork.protectedPage,true);
 assert.equal(fork.decision,null);
 assert.ok(branch.parent.layoutSha256);
 const file=join(f.service.directory(projectId),'image-version-canvas',pageId,done.layeredNodeId,done.layered,'layout.json');
 const bytes=await readFile(file);
 await writeFile(file,Buffer.concat([bytes,Buffer.from(' ')]));
 assert.match((await reviewPath('list')).rows[0].skip,/父版|摘要/);
 await writeFile(file,bytes);
 assert.equal((await reviewPath('list')).rows[0].versionId,branch.versionId);
 const saved=f.service.current(projectId);
 const historicalGraph=structuredClone(f.service.pageFor(saved,pageId).imageVersionCanvas);
 const oldLink=historicalGraph.nodes.find(n=>n.id===branch.id).parent;
 delete oldLink.layoutSha256;
 delete oldLink.sha256;
 await f.service.save(projectId,{qualityGraphs:[{pageId,graph:historicalGraph}]},saved.revision);
 const historic=(await reviewPath('list')).rows[0];
 assert.equal(historic.versionId,branch.versionId,historic.skip);
 // 原任务绑定 v4。没有候选变化时也要保存主动复检所用的 v5 依据。
 const legacy=JSON.parse(await readFile(join(dir,job.batchId+'.json'),'utf8'));
 const version='component-assembly-v4',text=await readFile(new URL('../../resources/creative-workflow/'+version+'/SKILL.md',import.meta.url),'utf8');
 Object.assign(legacy.scope.workflows.assembly,{version,text,sha256:digest(text)});
 const batchId=legacy.scope.batchId=randomUUID(),hash=legacy.hash=digest(legacy.scope);
 const historyFile=join(dir,batchId+'.json');
 await writeFile(historyFile,JSON.stringify(legacy));
 const inspect=(action,extra={})=>ok(path+'/layer-quality',{action,batchId,hash,revision:f.service.current(projectId).revision,...extra});
 const fresh=await inspect('auto',{inspection:'latest',pageIds:[pageId]});
 assert.equal(fresh.count,0);
 assert.equal(fresh.rows[0].inspectionVersion,'component-assembly-v5');
 const reopened=(await inspect('list')).rows[0];
 assert.equal(reopened.inspectionVersion,'component-assembly-v5');
 assert.equal(reopened.productionVersion,version);
 assert.deepEqual(reopened.issues,fresh.rows[0].issues);
 await inspect('review',{pageId,nodeId:branch.id,versionId:branch.versionId,decision:'hold'});
 const reviewLog=f.service.pageFor(f.service.current(projectId),pageId).imageVersionCanvas.qualityReviews.at(-1);
 assert.equal(reviewLog.inspectionVersion,'component-assembly-v5');
 assert.equal(reviewLog.productionVersion,version);
 const frozen=JSON.parse(await readFile(historyFile,'utf8'));
 assert.deepEqual(frozen.scope,legacy.scope);
 assert.deepEqual(frozen.progress[pageId].layerQuality,legacy.progress[pageId].layerQuality);
});

test('集中审核逐级追溯分层另存版，拒绝错连、循环和不匹配的整图',async()=>{
 const {layerAncestry,reviewLayerNode,layerDecision}=await import('../../src/editor/creative-layer-quality.js');
 const source={nodeId:'image',versionId:'image',sha256:'source'};
 const draft={kind:'layered',layeredSnapshot:true,id:'a',versionId:'first',parent:source};
 const parent={nodeId:'a',versionId:'first',sha256:'preview'};
 const adapted={...draft,id:'b',versionId:'second',parent};
 const corrected={...adapted,id:'c',versionId:'third',qualityOrigin:{batchId:'job',edgeOnly:true,profile:'layer-quality-v2',nodeId:'b',versionId:'second',result:'third'}};
 const chosen=reviewLayerNode([draft,adapted,corrected],parent,{nodeId:'b',versionId:'second'},'job');
 assert.equal(chosen,corrected);
 const {reviewLayerSelection}=await import('../../src/editor/creative-layer-quality.js');
 const picture=id=>({id,versionId:id,kind:'original',preview:{sha256:'source'}});
 const old={...draft,id:'old',versionId:'older',parent:{nodeId:'old-image',versionId:'old-image',sha256:'source'}};
 const graph={nodes:[picture('image'),picture('old-image'),old,draft],adoptedLayered:{nodeId:'old',versionId:'older'}};
 const pinned={layeredNodeId:'a',layered:'first'};
 assert.equal(reviewLayerSelection(graph,'image',pinned,'job').node,draft);
 assert.equal(reviewLayerSelection(graph,'image',{},'job').node,undefined);
 assert.equal(reviewLayerSelection(graph,'image',{...pinned,layered:'wrong'},'job').node,undefined);
 const recent={...draft,versionId:'manual',componentLayoutHistory:['first']};
 const edited={nodes:[picture('image'),recent]};
 assert.equal(reviewLayerSelection(edited,'image',pinned,'job').node,recent);
 assert.equal(reviewLayerSelection({...edited,adoptedLayered:parent},'image',pinned,'job').node,recent);
 assert.equal(reviewLayerSelection(edited,'image',{...pinned,layered:'unknown'},'job').node,undefined);
 const step={layerReview:{versionId:'first',decision:'pass'}};
 assert.equal(layerDecision([],step,chosen.versionId),null);
 assert.equal(layerDecision([{versionId:'third',decision:'repair'}],step,chosen.versionId).decision,'repair');
 assert.equal(step.layerReview.decision,'pass');
 const find=rows=>layerAncestry(rows,adapted,'image','source');
 assert.deepEqual(find([draft,adapted]),[parent]);
 assert.equal(find([adapted]),null);
 assert.equal(find([{...draft,versionId:'changed'}]),null);
 assert.equal(find([{...draft,parent:{...source,nodeId:'other'}}]),null);
 assert.equal(find([{...draft,parent:{...source,sha256:'changed'}}]),null);
 assert.equal(find([adapted,{...draft,parent:{nodeId:'b',versionId:'second',sha256:'cycle'}}]),null);
});

test('一键制作并还原全部已有合格原件时零预算，不要求生图权限并沿用识别对话',async t=>{
 const f=await assemblyFixture(t),row=(await f.work.read()).items[0];
 const {qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 await qualifyRestorationComponent({ok:f.ok,projectId:f.projectId,pageId:f.pageId,directory:f.root,
  sourceVersionId:row.source.versionId,componentRevision:row.list.id});
 const plan=await f.preview();
 assert.equal(plan.budget,0);
 const job=await f.freeze(plan,{authorizeGeneration:false});
 assert.equal(job.generationApproval,undefined);
 assert.match(job.prompt,/生图 0 次/);
 assert.equal(job.execution.owner,assemblyOwner);
 const act=f.control(job);
 await act('next',{executor:'other-thread'},409);
 for(const phase of ['produce','restore','adapt']){
  const n=await act('next');
  assert.equal(n.phase,phase);
  assert.equal((await act('prepare',{ticket:n.ticket})).remaining,0);
 }
 assert.equal((await act('status')).pages[0].state,'completed');
});

test('一键制作并还原额度耗尽只可接续零调用流程',async t=>{
 const f=await assemblyFixture(t),job=await f.freeze(await f.preview());
 const file=join(f.service.directory(f.projectId),'.creative-batches',job.batchId+'.json');
 const record=JSON.parse(await readFile(file));
 Object.assign(record.progress[f.pageId],{phase:'restore',used:job.budget});
 await writeFile(file,JSON.stringify(record));
 const saved=await f.ok(f.path+'/task?batchId='+job.batchId);
 assert.equal(saved.remaining,0);
 assert.equal(saved.generationApproval.usable,false);
 assert.match(saved.prompt,/仅接续零调用/);
 const claim=await f.control(job)('next');
 assert.equal(claim.phase,'restore');
 assert.equal(claim.generationApproval.usable,false);
});

test('一键制作并还原按内置规则在授权内返修，原调用结果不明时保留凭据暂停',async t=>{
 const f=await assemblyFixture(t);
 const job=await f.freeze(await f.preview()),act=f.control(job);
 const n=await act('next'),{ticket}=n,pack=await act('prepare',{ticket});
 const {syntheticComponent}=await import('../../test-support/creative-assembly-fixture.js');
 const retry=await syntheticComponent(f.ok,pack,{owner:assemblyOwner,reject:true,afterReject:async()=>{
  const checkpoint=await act('sync',{ticket});
  assert.equal(checkpoint.pages[0].state,'running');
  assert.equal(checkpoint.paused,false);
  assert.equal((await act('prepare',{ticket})).taskId,pack.taskId);
 }});
 assert.equal(retry.prepared.phase,'solid');
 const pending=await act('sync',{ticket});
 assert.equal(pending.paused,true);
 assert.equal(pending.generationApproval.usable,false);
 assert.equal(pending.pages[0].displayState,'unknown');
 await act('resume',{},409);
 await act('prepare',{ticket},409);
 assert.match(n.assemblySkill.text,/审核驳回/);
 assert.equal(digest(n.assemblySkill.text),n.assemblySkill.sha256);
});

test('一键制作并还原显示清单和预算，取消保持识别批次，勾选后才可复制并重开',async t=>{
 const f=await assemblyFixture(t);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const ui=await openEditorPage({origin:f.url.href}),el=id=>ui.$('#creative-'+id);
 await ui.waitFor(()=>!el('batch-open')?.hidden,'批量处理');
 await ui.click('#creative-batch-open');
 await ui.waitFor(()=>el('current').textContent.includes('批量识别组件'),'识别批次');
 assert.equal(el('assemble')?.hidden,false);
 await ui.click('#creative-assemble');
 await ui.waitFor(()=>el('assembly-plan').open,'制作和还原计划');
 assert.match(el('assembly-summary').textContent,/6 次/);
 assert.equal(el('assembly-confirm').disabled,true);
 await ui.click('#creative-assembly-close');
 assert.equal((await f.ok(f.path+'/scope')).batches.length,1);
 await ui.click('#creative-assemble');
 await ui.waitFor(()=>el('assembly-plan').open,'重新核对计划');
 const grant=el('assembly-grant');grant.checked=true;grant.onchange();
 await ui.click('#creative-assembly-confirm');
 await ui.waitFor(()=>el('prompt').value.includes('授权编号'),'带已保存授权的提示词');
 const prompt=el('prompt').value;
 assert.match(prompt,/三种画幅/);
 await ui.click('#creative-close');await ui.click('#creative-batch-open');
 await ui.waitFor(()=>el('current').textContent.includes('一键制作并还原'),'可接续');
 assert.match(el('stats').querySelector('strong').textContent,/已授权/);
 assert.equal((await f.ok(f.path+'/scope')).batches.length,2);
});

test('制作确认使用冻结风格和组件预算，复读原图片任务包',async t=>{
 const f=await fixture(t);await f.bind(f.style);
 const w=await takePage(f,'produce');
 await f.bind(null);
 const pack=await w.run('prepare',{confirmed:true});
 assert.ok(pack.packagePath);assert.equal(pack.style.name,'战役');
 assert.equal((await w.run('prepare',{confirmed:true})).packageSha256,pack.packageSha256);
 assert.equal((await w.read()).used,0);
});

test('顶部打开批量处理，冻结后可手动复制，重新打开可接续',async t=>{
 const f=await fixture(t);await f.bind(f.style);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 await page.waitFor(()=>page.$('#project-style-current')?.textContent.includes('战役'),'顶部工程风格');
 await page.click('#creative-batch-open');
 await page.waitFor(()=>page.$('#creative-check-'+f.pageId),'范围清单');
 assert.match(page.$('#creative-pages').querySelector('p').textContent,/按设计比例高清生成/);
 assert.equal(page.$('#creative-check-'+f.pageId).checked,false);
 const check=page.$('#creative-check-'+f.pageId);check.checked=true;check.onchange();
 await page.click('#creative-copy');
 await page.waitFor(()=>page.$('#creative-prompt').value?.includes(f.projectId),'复制内容');
 const text=page.$('#creative-prompt').value;
 const {batchId,hash}=(await f.ok(f.path+'/scope')).batches[0];
 await f.ok(f.path+'/control',{batchId,hash,action:'take',pageId:f.pageId});
 await page.click('#creative-pause');
 await page.waitFor(()=>page.$('#creative-current').textContent.includes('已暂停'),'暂停');
 assert.match(page.$('#creative-stats').textContent,/已领取/);
 assert.doesNotMatch(page.$('#creative-totals').textContent,/正在处理/);
 await page.click('#creative-close');
 assert.equal(page.$('#creative-batch').open,false);
 await page.click('#creative-batch-open');
 await page.waitFor(()=>page.$('#creative-prompt').value?.includes('原制作对话 fixture-thread'),'按原对话接续');
 const reopened=page.$('#creative-prompt').value;
 assert.doesNotMatch(reopened,/claim --confirmed/);
 const frozen=prompt=>prompt.split('\n').filter(line=>!line.includes('开发、测试、提交只查看'));
 assert.deepEqual(frozen(reopened),frozen(text));
});

test('分层稿成为单页导出依据，组件与文字来自准确保存版',async t=>{
 const f=await fixture(t),{node}=await prepareAdoptionRestoration(f.ok,f,f.root);
 await f.ok(f.route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const snapshot=await f.service.preparePageExport(f.projectId,{pageId:f.pageId,revision:f.service.current(f.projectId).revision});
 assert.equal(snapshot.layout.adoptedVersionId,node.versionId);
 assert.ok(snapshot.layout.layers.some(l=>l.content==='每日签到'));
 assert.ok(snapshot.assets[0].png);
});
test('已有批次占用同一页时禁止创建重叠批次，暂停后的同步不会启动识别',async t=>{
 const f=await fixture(t),w=await takePage(f,'observe');
 const plan=await f.ok(f.path+'/scope');
 assert.ok(plan.pages[0].active);
 await f.ok(f.path+'/freeze',{operationId:randomUUID(),pageIds:[f.pageId],explicitIds:[f.pageId],scopeDigest:plan.scopeDigest,stage:'observe'},409);
 await w.run('pause');await w.run('sync');
 assert.equal((await w.read()).items[0].state,'running');
});

test('同批相同图像及组件证据沿用已审核件，不再领取制作额度',async t=>{
 const f=await fixture(t),{ok,path,projectId}=f;
 const filePath=join(f.root,'连续签到.png'),listPath=join(f.root,'连续签到(组件列表).md');
 const {writeFile}=await import('node:fs/promises');
 const {adoptionFixtureList,qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 await writeFile(filePath,f.sourceBytes);await writeFile(listPath,adoptionFixtureList);
 const {pageId}=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,projectId,businessState:'已领取'});
 const observation='/api/canvas/component-observation';
 const {target}=await ok(observation+'/prepare',{projectId,pageId});
 const list=f.service.current(projectId).canvasComponentLists[0];
 await ok(observation+'/publish',{target,listPath,listSha256:list.listSha256,observations:[{componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
   evidence:'核对底板在所选图版上的位置',status:'observed',observationMethod:'actual-image-review'}],ordinaryTexts:[]});
 const differentPath=join(f.root,'独立来源.png'),differentList=join(f.root,'独立来源(组件列表).md');
 await writeFile(differentPath,solidPng(81,60,20));await writeFile(differentList,adoptionFixtureList);
 const {pageId:other}=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:differentPath,projectId});
 const independent=await ok(observation+'/prepare',{projectId,pageId:other});
 await ok(observation+'/publish',{target:independent.target,listPath:differentList,listSha256:list.listSha256,observations:[{
  componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',evidence:'独立来源，局部像素相同',
  status:'observed',observationMethod:'actual-image-review'}]});
 const plan=await ok(path+'/scope'),pack=await ok(path+'/freeze',{stage:'produce',operationId:randomUUID(),scopeDigest:plan.scopeDigest,pageIds:[f.pageId,pageId,other]});
 await qualifyRestorationComponent({ok,...f.target,directory:f.root});
 const act=(action,extra={})=>ok(path+'/control',{batchId:pack.batchId,hash:pack.hash,action,pageId,...extra});
 const {ticket}=await act('take');
 const result=await act('prepare',{ticket,confirmed:true});
 assert.equal(result.pages?.[1].state,'completed');
 const progress=await ok(path+'/task?batchId='+pack.batchId);
 assert.equal(progress.items[1].reused[0].pageId,f.pageId);
 assert.equal(progress.used,0);
 assert.equal((await ok(path+'/scope')).pages[1].complete,true);
 const taken=await act('take',{pageId:other});
 const handoff=await act('prepare',{pageId:other,ticket:taken.ticket,confirmed:true});
 assert.ok(handoff.taskId,'同名同局部像素、整图来源不同，仍独立制作');
 assert.equal((await ok(path+'/task?batchId='+pack.batchId)).used,0);
 assert.equal(progress.items[1].reused[0].source.sourceSha256,f.source.preview.sha256);
});

for(const wrongFrame of [false,true])test(wrongFrame?'工作流已晋级的错误画幅不进入识别或正式候选':'连续流程按原工作流接回合成候选，逐段交接同一新图版，保留采用状态',async t=>{
 const {writeFile}=await import('node:fs/promises'),{execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const {adoptionFixtureList,qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 const f=await fixture(t);await f.bind(f.style);
 const w=await takePage(f,'full'),ready=await w.run('prepare',{confirmed:true,theme});
 const {resources,manifestPath,stem,planPath}=ready;
 const invoke=(file,...args)=>promisify(execFile)(process.env.LAYERSCENE_PYTHON||'python',['-B',resources['scripts/'+file+'.py'],...args],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const skill=(...args)=>invoke('ui_style_job',...args);
 // 仅登记隔离临时账本，回执使用本地纯色 PNG。
 const {dispatch}=await w.run('begin',{confirmed:true,planPath});
 assert.ok(dispatch.maySubmit);
 assert.equal((await w.run('begin',{confirmed:true,planPath})).dispatch.maySubmit,false);
 const raw=join(f.root,'受控回执.png');await writeFile(raw,wrongFrame?solidPng(720,960,72):solidPng(960,720,72));
 await skill('return-result',manifestPath,'--call-id',dispatch.callId,'--result',raw);
 const job=JSON.parse(await readFile(manifestPath)),candidate=job.calls[0].result,page=job.items[0];
 const reportPath=join(job.candidate_dir,'review.json'),componentPath=join(job.candidate_dir,'components.json');
 const checks=['function_text_values','state_and_layering','composition_and_style','style_reference_fidelity','source_style_residue',
  'component_redesign_completeness','seams_and_color_fringe','safety'];
 const roles=['background','subjects','icons','text','frames','buttons','effects'];
 await invoke('verify_ui_output','--input',candidate.path,'--role','candidate','--candidate-dir',job.candidate_dir,'--method',job.calls[0].method,
  '--manifest',manifestPath,'--manifest-stem',stem,'--style-ref',job.style_ref.path,'--report',reportPath,
  '--review-note','合成回执，仅验证任务关联。','--style-risk','受控测试样本。','--style-anchor','受控色块表面',
  ...checks.flatMap(check=>['--visual-check',check]),...roles.flatMap(role=>['--redesign-evidence-'+role,'测试样本不含实际游戏组件。']));
 const report=JSON.parse(await readFile(reportPath));
 await writeFile(componentPath,JSON.stringify({schema_version:1,item_id:stem,image_sha256:candidate.sha256,source_sha256:page.source.sha256,
  spec_sha256:report.review_inputs.spec_sha256,coordinate_space:'source',canvas_size:page.source_size,
  components:[{id:'C01',name:'测试色块',role:'button'}],review_note:'合成回执'}));
 await skill('review',manifestPath,'--call-id',dispatch.callId,'--verification',reportPath);
 await skill('sync-components',manifestPath,'--stem',stem,'--file',componentPath);
 await skill('mark',manifestPath,'--stem',stem,'--status','accepted','--promote-from',candidate.path,'--verification',reportPath);
 if(wrongFrame){
  const row=(await w.run('sync')).pages[0];
  assert.equal(row.state,'failed');
  assert.equal(row.phase,'restyle');
  const sync=await f.ok('/api/canvas/restyle/sync',{requestId:ready.requestId});
  assert.equal(sync.files.formal,null);
  assert.equal(sync.candidates[0].skillStatus,'needs_repair');
  assert.equal((await w.read()).items[0].resultVersionId,undefined);
  return;
 }
 const gated=(await w.run('sync')).pages[0];
 assert.equal(gated.phase,'restyle');assert.equal(gated.displayState,'review');
 const review={candidateId:gated.candidateId,decision:'pass',note:'核实合成图，无原题材元素，布局及状态正常'};
 await w.run('review',review,409);
 await w.run('review',{...review,verified:true});
 assert.equal((await w.run('sync')).pages[0].phase,'observe');
 const act=(action,extra={})=>f.ok(f.path+'/control',{batchId:w.pack.batchId,hash:w.pack.hash,action,pageId:f.pageId,...extra});
 const take=async phase=>{const work=await act('take');assert.equal(work.phase,phase);return (action,extra)=>act(action,{ticket:work.ticket,...extra});};
 const observe=await take('observe'),member=await observe('prepare');
 const listPath=member.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 await writeFile(listPath,adoptionFixtureList);
 const observation={listPath,listSha256:f.service.current(f.projectId).canvasComponentLists[0].listSha256,
  observations:[{componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
   evidence:'核对合成色块的位置',status:'observed',observationMethod:'actual-image-review'}]};
 assert.equal((await observe('publish',{observation})).pages[0].phase,'produce');
 const produce=await take('produce');
 const current=(await w.read()).items[0];
 assert.equal(current.sourceVersionId,member.source.id);
 await qualifyRestorationComponent({ok:f.ok,...f.target,directory:f.root,sourceVersionId:member.source.id,componentRevision:current.list.id});
 assert.equal((await produce('prepare',{confirmed:true})).pages[0].phase,'restore');
 const restore=await take('restore');
 assert.equal((await restore('prepare')).pages[0].phase,'adapt');
 const adapt=await take('adapt');
 assert.equal((await adapt('prepare')).pages[0].state,'completed');
 assert.equal((await w.read()).items[0].viewports.length,3);
 assert.equal((await f.ok(f.route)).adoptedLayered,null);
});

test('工程制作规则持久化，换风格默认修改布局，中文词表、提取配色和内置设计规则随版本冻结',async t=>{
 const f=await fixture(t);
 await f.bind(f.style);
 const plan=await f.ok(f.path+'/scope');
 assert.equal(plan.rules.layout,'reflow');
 assert.equal(plan.rules.language,'zh-CN');
 const p=await f.ok(f.path+'/rules',{revision:plan.revision,rules:{...plan.rules,glossary:'VIP=贵宾',art:'成年武将，重甲写实'}});
 assert.ok(p.projectStyles.profile.palette.length);
 const w=await takePage(f,'restyle');
 const result=await w.run('prepare',{confirmed:true,theme});
 assert.equal(result.decisions.layout,'reflow');
 assert.equal(result.decisions.language,'zh-CN');
 assert.match(result.prompt.text,/VIP=贵宾/);
 assert.match(result.prompt.text,/成年武将/);
 assert.match(await readFile(result.designSkill.path,'utf8'),/修改布局/);
 assert.equal((await w.read()).rules.art,'成年武将，重甲写实');
 await f.ok(f.path+'/rules',{revision:p.revision,rules:{...plan.rules,layout:'in_place'}});
 assert.equal((await w.read()).rules.layout,'reflow');
 assert.equal((await f.ok(f.projectPath+'/open',{})).projectStyles.production.layout,'in_place');
});

test('相似状态必须核对分类，直接冻结、移除依赖及单独选中后页均不能静默整屏重画',async t=>{
 const f=await family(t),[a,b]=f.pageIds;
 assert.equal(f.scope.suggestions[b]?.baseId,a);
 const freeze=(ids,more={},status=409)=>f.ok(f.path+'/freeze',{operationId:randomUUID(),stage:'restyle',scopeDigest:f.scope.scopeDigest,
  pageIds:ids,explicitIds:ids,...more},status);
 assert.match((await freeze([a,b])).error,/同族/);
 await freeze([b]);
 await freeze([a,b],{independent:{[b]:' '}});
 const task=await freeze([a,b],{links:{[b]:{baseId:a,kind:'same_family_variant',delta:'签到奖励改成已领取'}}},200);
 const act=f.action(task);
 await act('amend',{expectedVersion:1,links:{}},409);
 assert.equal((await act('next')).pageId,a);
 await act('take',{pageId:b},409);
});

const theme={role:'保留对手职责，改为原创重甲战士',scene:'边城石台与城墙',props:'赤铜护腕和战旗',retire:['羽扇','轮车']};
test('首次重绘要求题材替换说明，源角色标志不能再进入正向提示',async t=>{
 const f=await fixture(t);await f.bind(f.style);
 const w=await takePage(f,'restyle');
 await w.run('prepare',{confirmed:true},409);
 await w.run('prepare',{confirmed:true,theme,designNote:'军师手持羽扇坐轮车'},409);
 const ready=await w.run('prepare',{confirmed:true,theme,designNote:'左侧为对手，保留各下注金额'});
 assert.match(ready.prompt.text,/原创重甲战士/);
 assert.match(ready.prompt.text,/赤铜护腕/);
 assert.doesNotMatch(ready.prompt.text,/保留身份与功能/);
 assert.equal(ready.designSkill.version,'project-restyle-v9');
 assert.equal((await w.read()).used,0);
});

test('同族返工仅释放已确认的暂停分支，保留清单和预算，原凭据不能再领取',async t=>{
 const f=await family(t),[a,b]=f.pageIds;
 const links={[b]:{kind:'same_family_variant',baseId:a,delta:'仅修改已领取状态'}};
 const task=await f.freeze(links),act=f.action(task),w=await act('next');
 const ready=await act('prepare',{confirmed:true,pageId:a,ticket:w.ticket,theme});
 const manifest=await readFile(ready.manifestPath);
 const input={pageId:a,expectedVersion:1,pageIds:[a,b],confirmed:true,note:'重做题材和同族布局'};
 await act('rework',input,409);
 await act('pause');
 await act('rework',{...input,pageIds:[a]},409);
 const old=await act('rework',input);
 assert.equal(old.paused,true);assert.equal(old.used,0);
 assert.ok(old.items.every(p=>p.rework&&p.displayState==='repair'));
 assert.deepEqual(await readFile(ready.manifestPath),manifest);
 await act('resume');await act('next',{},409);
 await act('begin',{pageId:a,ticket:w.ticket,confirmed:true,planPath:ready.planPath},409);
 const next=await f.ok(f.path+'/scope');
 assert.ok(next.pages.filter(p=>[a,b].includes(p.pageId)).every(p=>!p.active));
 const redo=await f.ok(f.path+'/freeze',{operationId:randomUUID(),stage:'restyle',scopeDigest:next.scopeDigest,pageIds:[a,b],explicitIds:[a,b],links});
 assert.notEqual(redo.batchId,old.batchId);
 assert.equal((await f.action(redo)('next')).pageId,a);
});

test('相同结构的连续状态优先衔接上一个状态，审核通过前不跳过中间底图',async t=>{
 const f=await family(t,3),[a,b,c]=f.pageIds;
 assert.equal(f.scope.suggestions[b].baseId,a);
 assert.equal(f.scope.suggestions[c].baseId,b);
 const task=await f.freeze(f.scope.suggestions);
 assert.equal(task.items[2].link.baseId,b);
 assert.equal(task.items[2].displayState,'waiting_base');
});

test('结果遮罩透出的控件决定底图，其他业务的暗色浮层不会被编入同族',async t=>{
 const {suggestions}=await import('../../src/editor/creative-comparison.js');
 const f=await family(t,4),[a,b,c,d]=f.pageIds;
 const cache=new Map();
 const pages=f.pageIds.map((id,index)=>{
  const p=f.scope.pages.find(i=>i.pageId===id);
  const pixels=Buffer.alloc(48*48*4,255);
  for(let i=0;i<pixels.length;i+=4){
   let value=80+i/4%8*24;
   if(index===1&&i<pixels.length/3)value=255-value;
   if(index>=2)value=i<pixels.length/10?value:Math.round(value*0.15);
   if(index===3&&i<pixels.length/12)value=215;
   pixels.fill(value,i,i+3);
  }
  cache.set(p.source.sha256,pixels);
  return {...p,name:['对战','对战1','对战2','道具奖励'][index]};
 });
 const result=await suggestions(f.service,await f.service.readCanvasProject(f.projectId),pages,cache);
 assert.equal(result[b].baseId,a);
 assert.equal(result[c].baseId,a);
 assert.equal(result[c].masked,true);
 assert.equal(result[d],undefined);
 const different=[{...pages[0],name:'主场景完整底图'},{...pages[3],name:'开奖'}];
 const dim=Buffer.from(cache.get(pages[0].source.sha256));
 for(let i=0;i<dim.length;i+=4){
  const x=(i/4)%48,y=Math.floor(i/192);
  const value=x>10&&x<38&&y>10&&y<38?220:Math.round(dim[i]*.35);
  dim.fill(value,i,i+3);
 }
 cache.set(pages[3].source.sha256,dim);
 const cross=await suggestions(f.service,await f.service.readCanvasProject(f.projectId),different,cache);
 assert.equal(cross[d].baseId,a);
 assert.equal(cross[d].kind,'modal_panel');
 assert.equal(cross[d].score,100);
 assert.equal(cross[a],undefined);
});

test('批次执行权按对话互斥，用户暂停保留来源，移交后旧票不能发起',async t=>{
 const f=await family(t),pack=await f.freeze(),act=f.action(pack);
 const a=await act('next',{executor:'conversation-a'});
 await act('next',{executor:'conversation-b'},409);
 const other=await act('status',{executor:'conversation-b'});
 assert.equal(other.readOnly,true);
 assert.equal(other.pages[0].recover,undefined);
 await act('pause',{editor:false,executor:'conversation-a'},409);
 const pause=await act('pause',{editor:true,note:'核对原图'});
 assert.equal(pause.pauseInfo.source,'编辑器用户');
 assert.equal(pause.pauseInfo.reason,'核对原图');
 await act('resume',{executor:'conversation-a',editor:false},409);
 await act('retry',{executor:'conversation-a',editor:false},409);
 await act('handover',{editor:true,confirmed:true,expectedOwner:'conversation-a'});
 await act('resume',{editor:true});
 await act('next',{executor:'conversation-a'},409);
 const info=await act('claim',{executor:'conversation-b',confirmed:true});
 assert.equal(info.execution.owner,'conversation-b');
 await act('prepare',{executor:'conversation-a',pageId:a.pageId,ticket:a.ticket,confirmed:true,theme},409);
 await act('recover',{executor:'conversation-b',pageId:a.pageId,ticket:a.ticket},409);
 assert.ok(info.pages[0].recover&&!info.pages[0].recover.includes(a.ticket));
});
test('题材按工程版本冻结，自动建议基于实际风格，旧批次独立展示差异',async t=>{
 const f=await family(t);
 const pack=await f.freeze(f.scope.suggestions);
 const r=f.scope.rules;
 assert.match(r.direction.world,/战役/);
 assert.equal(r.firstReview,'batch');
 const p=await f.ok(f.path+'/rules',{revision:f.scope.revision,rules:{...r,firstReview:'auto',direction:{...r.direction,world:'原创沙城',forbidden:'羽扇、轮车',exceptions:'轮车'}}});
 assert.equal(p.projectStyles.directionHistory.at(-1).version,1);
 const plan=await f.ok(f.path+'/scope');
 assert.equal(plan.rules.direction.world,'原创沙城');
 assert.equal(plan.rules.firstReview,'auto');
 const old=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert.notEqual(old.rules.direction.world,'原创沙城');
 assert.equal(old.differences.skill.original.version,'project-restyle-v9');
 assert.equal(old.differences.requirement,1);
 assert.ok(old.differences.changed.includes('题材替换'));
});
test('独立返工基于原图重新建树，双向关联，取消后原任务保留预算与暂停',async t=>{
 const f=await family(t,3),[a,b,c]=f.pageIds;
 const pack=await f.freeze({[b]:f.scope.suggestions[b],[c]:{...f.scope.suggestions[c],baseId:a}});
 const act=f.action(pack);
 await act('pause');
 const preview=await f.ok(f.path+'/revision?batchId='+pack.batchId+'&pageId='+b);
 assert.equal(preview.links[c].baseId,b);
 assert.equal(preview.originalLinks[c].baseId,a);
 const body={batchId:pack.batchId,hash:pack.hash,operationId:randomUUID(),pageId:b,mode:'latest',range:'family',confirmed:true,
  reasons:['底图错误','题材残留'],note:'修正',links:preview.links,digest:preview.digest};
 const create=(data,status=200)=>f.ok(f.path+'/revision',{...body,...data},status);
 await create({range:'single'},409);
 await create({links:{...body.links,[a]:{...body.links[b],baseId:c}}},409);
 const child=await create();
 assert.equal(child.revisionOf.batchId,pack.batchId);
 assert.equal(child.budget,3);
 assert.equal(child.used,0);
 assert.match(child.prompt,/题材残留/);
 assert.equal((await create()).hash,child.hash);
 await create({operationId:randomUUID()},409);
 const parent=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert.equal(parent.children[0].batchId,child.batchId);
 assert.equal(parent.items[1].displayState,'transferred');
 const active=(await f.ok(f.path+'/scope')).pages.find(p=>p.pageId===b);
 assert.equal(active.activeBatch,child.batchId);
 assert(active.active);
 const plugin=await f.ok('/api/canvas/context?projectId='+f.projectId);
 assert.equal(plugin.creativeBatches.find(i=>i.batchId===child.batchId).parentId,pack.batchId);
 const ch=f.action(child);
 await ch('cancelRevision',{editor:true,confirmed:true});
 await ch('cancelRevision',{editor:true,confirmed:true});
 await ch('next',{},409);
 const result=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert(result.paused);assert.equal(result.remaining,3);assert.equal(result.items[1].displayState,'waiting_base');
 assert.equal((await f.ok(f.path+'/scope')).pages.find(p=>p.pageId===b).activeBatch,pack.batchId);
});
test('仅重做状态页复用原底图，独立预算与审核，原批次恢复跳过已验收页',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const pack=await f.freeze(f.scope.suggestions,200,'manual'),act=f.action(pack);
 async function make(run,pageId,base){
  const work=await run('next');
  assert.equal(work.pageId,pageId);
  const call=(action,data,status)=>run(action,{pageId,ticket:work.ticket,...data},status);
  const ready=await call('prepare',{confirmed:true,theme,designNote:'保留签到状态',...(base?{regions:[[2,2,50,35]],delta:'显示签到奖励',preserve:'资源栏与底座'}:{})});
  const {dispatch,reviewForm}=await call('begin',{confirmed:true,planPath:ready.planPath});
  if(base)assert.equal(dispatch.images.edit_object.sha256,base.sha256);
  const file=join(f.root,'回执.png');await writeFile(file,solidPng(960,720,base?85:72));
  await call('receipt',{callId:dispatch.callId,resultPath:file});
  const evidence=Object.fromEntries(Object.keys(reviewForm.evidence).map(k=>[k,'合成测试，无此类项目']));
  if(base){
   assert.deepEqual(reviewForm.revisionEvidence,{'文字内容样式':''});
   await call('assess',{decision:'pass',checks:reviewForm.checks,note:'合成纯色',evidence},400);
  }
  await call('assess',{decision:'pass',revisionEvidence:{'文字内容样式':'合成样本无文字'},checks:reviewForm.checks,note:'合成纯色',evidence,risk:'合成',anchor:'色板',themeReview:'题材核对',continuity:'保持底座',components:[{id:'C01',name:'合成底图',role:'button'}]});
 }
 await make(act,a);
 const root=(await act('pause')).items[0].candidateId;
 await act('review',{pageId:a,decision:'repair',defect:'style',candidateId:root,note:'检查题材'});
 const {plan}=quickApi(f);
 assert((await plan({intent:'latest'})).targets.some(x=>x.pageId===a&&x.category==='返工'));
 await act('review',{pageId:a,decision:'pass',verified:true,candidateId:root,note:'核对样本'});
 assert((await plan({intent:'latest'})).skipped.some(x=>x.pageId===a));
 const before=await f.ok(f.path+'/task?batchId='+pack.batchId);
 const preview=await f.ok(f.path+'/revision?batchId='+pack.batchId+'&pageId='+b+'&mode=original');
 const child=await f.ok(f.path+'/revision',{batchId:pack.batchId,hash:pack.hash,operationId:randomUUID(),pageId:b,mode:'original',range:'single',confirmed:true,reasons:['文字内容样式'],note:'',links:preview.links,digest:preview.digest});
 assert.equal(child.budget,1);
 await make(f.action(child),b,before.items[0].candidate);
 const finished=(await f.ok(f.path+'/scope')).pages.find(p=>p.pageId===b);
 assert(!finished.active,'完成返工后不能再被旧任务占用');
 assert(finished.history.some(x=>x.id===pack.batchId&&x.status==='replaced'));
 const recheck=await f.ok(f.path+'/revision?batchId='+child.batchId+'&pageId='+b);
 assert.equal(recheck.links[b].baseId,a);
 const following=await f.ok(f.path+'/revision?batchId='+pack.batchId+'&pageId='+c);
 assert.equal(following.pages.find(p=>p.pageId===b).eligible,true);
 const next=await f.ok(f.path+'/revision',{batchId:pack.batchId,hash:pack.hash,operationId:randomUUID(),pageId:c,mode:'latest',range:'single',confirmed:true,reasons:['布局'],note:'',links:following.links,digest:following.digest});
 assert.equal(next.anchors[b].resultVersionId,following.pages.find(p=>p.pageId===b).candidate.id);
 await f.action(child)('cancelRevision',{confirmed:true,editor:true});
 const resumed=await act('resume');
 assert.equal(resumed.items[1].displayState,'replaced');
 assert.match(resumed.prompt,/冻结生图总上限 3 次，已用 1 次，剩余 2 次/);
 assert.equal(resumed.used,1);assert.equal(resumed.children.find(i=>i.batchId===child.batchId).used,1);
 await act('next',{},409);
});
test('历史任务一级入口能打开最新规则返工，查看依赖与预算，返回仍保持暂停',async t=>{
 const f=await family(t,3),parent=await f.freeze(f.scope.suggestions);
 await f.action(parent)('pause');
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 await page.waitFor(()=>page.$('#project-style-current')?.textContent.includes('战役'),'顶部工程风格');
 await page.click('#creative-batch-open');
 await page.waitFor(()=>page.$('#creative-current')?.textContent.includes('已暂停'),'任务');
 await page.click('#creative-batch-redo');
 assert.equal(page.$('#creative-redo').hidden,false);
 await page.click('#creative-redo');
 await page.waitFor(()=>page.$('#creative-revision-size')?.textContent.includes('3 页'),'返工范围');
 assert.equal(page.$('#creative-version').value,'latest');
 await page.click('#creative-revision-close');
 assert.equal(page.$('#creative-revision').open,false);
 assert.equal((await f.ok(f.path+'/task?batchId='+parent.batchId)).paused,true);
});
test('旧对话只能回接已发原件，接管后旧凭据和只读会话不能启动制作',async t=>{
 const {work,ready,root}=await designBatch(t);
 const {dispatch}=await work.run('begin',{confirmed:true,planPath:ready.planPath});
 await work.run('pause');
 await work.run('handover',{confirmed:true,editor:true,expectedOwner:'fixture-thread'});
 await work.run('claim',{executor:'thread-two',confirmed:true});
 const resultPath=join(root,'原件.png');await writeFile(resultPath,solidPng(1672,941,70));
 await work.run('begin',{confirmed:true,planPath:ready.planPath},409);
 await work.run('receipt',{resultPath,callId:dispatch.callId,executor:'outsider'},409);
 const receipt=await work.run('receipt',{resultPath,callId:dispatch.callId});
 assert.equal(receipt.readOnly,true);assert.equal(receipt.pages[0].recover,undefined);
 const current=await work.read();assert.equal(current.used,1);assert(current.paused);
 assert.equal(current.items[0].candidate.width,1672);
});
test('纠正指定根底图及错连后仅冻结相连范围，变更须有核对依据',async t=>{
 const f=await family(t,3),[a,b,c]=f.pageIds;
 const p=await f.freeze(f.scope.suggestions);
 await f.action(p)('pause');
 const plan=await f.ok(f.path+'/revision?batchId='+p.batchId+'&pageId='+b);
 const body={operationId:randomUUID(),batchId:p.batchId,hash:p.hash,pageId:b,range:'family',pageIds:[a,b],mode:'latest',confirmed:true,
  digest:plan.digest,reasons:['底图错误'],note:'',links:{[a]:{baseId:b,kind:'same_family_variant',delta:'同一页未领取'}}};
 await f.ok(f.path+'/revision',body,409);
 const child=await f.ok(f.path+'/revision',{...body,corrections:{[b]:'已领取状态才是全量底图',[c]:'已核对为其他不相关页面'}});
 assert.deepEqual(child.items.map(i=>i.pageId),[a,b]);
 assert.equal(child.links[a].baseId,b);
 assert.equal((await f.action(child)('next')).pageId,b);
});
function quickApi(f){
 const run=(body,status)=>f.ok(f.path+'/quick',body,status);
 return {plan:run,confirm:(plan,extra={},status)=>run({...plan.request,confirmed:true,operationId:randomUUID(),digest:plan.digest,...extra},status)};
}
test('一句话建议同族范围，预览只读，确认暂停原任务并独立冻结，重复确认只读原结果',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const origin=await f.freeze(f.scope.suggestions),{plan,confirm}=quickApi(f);
 const note='人物还是诸葛亮，没有改成传奇风格，而且几个猜拳界面的共用区域不一致。';
 const only=await plan({intent:'redo',pageId:b,note:'只修本页文字'});
 assert.equal(only.range,'single');assert(!only.canConfirm);
 const show=await plan({intent:'redo',pageId:b,note});
 assert.equal(show.batchId,origin.batchId);assert.equal(show.range,'family');
 assert.deepEqual(show.targets.map(x=>x.pageId),[a,b,c]);
 assert(show.reasons.includes('题材残留')&&show.reasons.includes('共用区域不一致'));
 assert(show.pause&&show.canConfirm);assert.equal(show.budget,3);
 assert(!(await f.action(origin)('status')).paused);
 const operationId=randomUUID();
 await confirm(show,{operationId,note:'不同要求'},409);
 const revision=await confirm(show,{operationId});
 assert.equal(revision.revisionOf.batchId,origin.batchId);
 assert(revision.prompt.includes(note)&&revision.prompt.includes(revision.hash)&&revision.prompt.includes(origin.batchId));
 assert.equal((await confirm(show,{operationId})).batchId,revision.batchId);
 const prior=await f.action(origin)('status');
 assert(prior.paused);assert.equal(prior.used??0,0);assert.equal(prior.children.length,1);
 const duplicate=await plan({intent:'redo',pageId:b,note});
 assert.equal(duplicate.budget,0);assert.equal((await confirm(duplicate)).batchId,revision.batchId);
 const reopened=await plan({intent:'continue',pageId:b});
 assert.equal(reopened.batchId,revision.batchId);assert.equal(reopened.budget,0);
 assert.equal(reopened.rootId,origin.batchId);
 const latest=await plan({intent:'latest'});
 assert.equal(latest.batchId,origin.batchId);assert.equal(latest.targets.length,0);
 assert.equal((await confirm(reopened)).hash,revision.hash);
});
test('继续制作预览检测状态变化，自动接续原暂停任务，复用预算并保护执行权',async t=>{
 const f=await family(t),b=await f.freeze(f.scope.suggestions),act=f.action(b),{plan,confirm}=quickApi(f);
 const pre=await plan({intent:'continue'});
 await act('pause');await confirm(pre,{},409);
 const resume=await plan({intent:'continue'});
 assert.equal(resume.budget,0);assert.equal(resume.remaining,b.budget);assert(resume.resume&&resume.canConfirm);
 const operationId=randomUUID(),active=await confirm(resume,{operationId});
 assert(!active.paused);assert.equal(active.batchId,b.batchId);
 assert.equal((await confirm(resume,{operationId})).hash,b.hash);
 await act('next');
 const conflict=await plan({intent:'latest'});
 assert(!conflict.canConfirm);assert.match(conflict.blockers.join(''),/执行对话/);
 await confirm(conflict,{},409);
 assert(!(await act('status')).paused);
});
async function frozenV4(f,pack){
 const path=join(f.service.directory(f.projectId),'.creative-batches',pack.batchId+'.json');
 const old=JSON.parse(await readFile(path));
 old.scope.workflows.design={version:'project-restyle-v4',sha256:'c48b7441bc8bd8f34c392aa188071cea5e7c3392cba6f4f6df76f6e32ea2de66'};
 old.hash=digest(old.scope);
 await writeFile(path,JSON.stringify(old));
 return {...pack,hash:old.hash};
}
async function frozenV6(f,budget){
 const pack=await f.freeze(f.scope.suggestions,200,true);
 const path=join(f.service.directory(f.projectId),'.creative-batches',pack.batchId+'.json');
 const old=JSON.parse(await readFile(path));
 if(budget)old.scope.budget=budget;
 const version='change-ui-style-2026-12-16';
 const {files}=JSON.parse(await readFile('src/editor/bundled-workflows.json'))[version];
 old.scope.workflows={design:{version:'project-restyle-v6',sha256:'d470435cc6e350694ea74756f956b0096f8981b6c975b8bc979cda63fbbfedb7'},
  restyle:{name:'change-ui-style',version,files,fingerprint:'55ceaa4d9e11fca38b6db0fd15879ae841051854c928701e93fc5145f20c7656'}};
 old.hash=digest(old.scope);
 await writeFile(path,JSON.stringify(old));
 return {...pack,hash:old.hash};
}
test('跨工作流原地升级遇已准备的旧请求时保留原对话和冻结绑定',async t=>{
 const f=await family(t,1,true),p=await frozenV6(f,4),act=f.action(p),{plan,confirm}=quickApi(f);
 const request={intent:'latest',batchId:p.batchId};
 const preview=await plan(request);
 assert.equal(preview.upgrade,true);assert.equal(preview.canConfirm,true);
 const {pageId,ticket}=await act('next');
 const prepared=await act('prepare',{pageId,ticket,confirmed:true,theme});
 await act('pause');
 const blocked=await plan(request);
 assert.equal(blocked.canConfirm,false);
 assert.match(blocked.blockers.join('、'),/已准备的原请求/);
 await confirm(preview,{},409);await confirm(blocked,{},409);
 const old=await f.ok(f.path+'/task?batchId='+p.batchId);
 assert.equal(old.workflows.restyle.version,'change-ui-style-2026-12-16');
 assert.equal(old.items[0].requestId,prepared.requestId);
 assert.equal(prepared.workflowSource.version,old.workflows.restyle.version);
 assert.equal(old.execution.owner,'fixture-thread');assert.equal(old.remaining,4);assert(old.paused);
});
test('跨工作流原地升级只返修人工退回的弹窗，沿用对话、预算和历史上限',async t=>{
 const f=await family(t,1,true),p=await frozenV6(f),act=f.action(p),{plan,confirm}=quickApi(f);
 const {pageId,ticket}=await act('next');
 const old=await act('prepare',{pageId,ticket,confirmed:true,theme,popup:true});
 const call=await act('begin',{pageId,ticket,confirmed:true,planPath:old.planPath});
 const resultPath=join(f.root,'原弹窗.png');await writeFile(resultPath,solidPng(960,720,52));
 await act('receipt',{pageId,ticket,callId:call.dispatch.callId,resultPath});
 const form=call.reviewForm;
 const proof={decision:'pass',note:'主体正确',checks:form.checks,evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试'])),
  risk:'合成',anchor:'色板',themeReview:'题材核对',components:[{id:'C01',name:'合成底图',role:'button'}]};
 const initial=await act('assess',{pageId,ticket,...proof});
 const candidateId=initial.pages[0].candidateId,note='底图盖住卡牌，调整卡牌文字';
 await act('review',{pageId,candidateId,decision:'repair',defect:'other',note});
 const input={intent:'latest',batchId:p.batchId};
 const preview=await plan(input);
 assert.equal(preview.reuse,true);
 assert.equal(preview.canConfirm,true,JSON.stringify(preview.blockers));
 assert.equal(preview.remaining,4);assert.equal(preview.prepay.maximum,4);
 assert.equal(preview.budget,0);assert.equal(preview.automaticPopup,true);
 assert.deepEqual(preview.targets.map(x=>x.pageId),[pageId]);
 assert.equal((await act('status')).skill.version,'project-restyle-v6');
 const grant=await plan({...input,authorizeGeneration:true}),operationId=randomUUID();
 const task=await confirm(grant,{operationId});
 assert.equal(task.batchId,p.batchId);assert.equal(task.hash,p.hash);assert.equal(task.execution.owner,'fixture-thread');
 assert.equal(task.generationApproval.maximum,4);assert.equal(task.remaining,4);
 assert.equal((await confirm(grant,{operationId})).ruleVersion,task.ruleVersion);
 const reopen=await f.ok(f.path+'/task?batchId='+p.batchId);
 assert.deepEqual(reopen.differences.changed,[]);assert.equal(reopen.workflows.restyle.version,'change-ui-style-2026-12-21-p1');
 assert.equal((await act('status')).workflow,p.workflows.restyle.fingerprint);
 const next=await act('next');assert.equal(next.repair.candidateId,candidateId);assert.equal(next.repair.reason,note);
 const ready=await act('prepare',{pageId,ticket:next.ticket,confirmed:true,theme,popupLayers});
 assert.notEqual(ready.requestId,old.requestId);assert.match(ready.resources['SKILL.md'],/2026-12-21-p1/);
 assert.equal(ready.pageBudget.limit,5);assert.equal(ready.pageBudget.used,1);
 const rerun=(action,extra={})=>act(action,{pageId,ticket:next.ticket,...extra});
 const {dispatch,reviewForm}=await rerun('begin',{confirmed:true,planPath:ready.planPath});
 const result=join(f.root,'返修弹窗.png');await writeFile(result,solidPng(960,720,62));
 await rerun('receipt',{callId:dispatch.callId,resultPath:result});
 const failed=await rerun('assess',{...proof,checks:reviewForm.checks,popupChecks:{...popupChecks,occlusion:false},
  evidence:Object.fromEntries(Object.keys(reviewForm.evidence).map(k=>[k,k==='occlusion'?'遮罩盖住标题':'合成证据']))});
 assert.equal(failed.next.pageId,pageId);
 const retry=await act('next');
 assert.equal(retry.repair.reviewNote,note);
 assert.match(retry.repair.reason,/遮罩盖住标题/);
 assert.equal(retry.used,2);
 const prepared=await act('prepare',{pageId,ticket:retry.ticket,theme,confirmed:true});
 assert.match(prepared.resources['SKILL.md'],/2026-12-21-p1/);
 const audit=await act('begin',{pageId,ticket:retry.ticket,confirmed:true,planPath:prepared.planPath});
 assert.ok(Object.hasOwn(audit.reviewForm.revisionEvidence,'集中审核意见'));
 assert.equal((await act('status')).generationApproval.id,operationId);
});
test('整批原地升级保留摘要、对话和余额，重复确认与重开沿用同一修订',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions));
 const act=f.action(p),{plan,confirm}=quickApi(f);
 const claimed=await act('next');await act('pause');
 const preview=await plan({intent:'latest'});
 assert(preview.reuse&&preview.canConfirm);assert.equal(preview.budget,0);
 assert.equal(preview.skill,'project-restyle-v9');
 assert.equal((await act('status')).skill.version,'project-restyle-v4');
 const operationId=randomUUID(),rev=await confirm(preview,{operationId});
 assert.equal(rev.batchId,p.batchId);assert.equal(rev.hash,p.hash);
 assert.equal(rev.execution.owner,'fixture-thread');assert.equal(rev.remaining,2);
 assert.equal(rev.ruleVersion,2);assert.equal((await confirm(preview,{operationId})).ruleVersion,2);
 await confirm(preview,{},409);
 const reopened=await f.ok(f.path+'/task?batchId='+p.batchId);
 assert.deepEqual(reopened.differences.changed,[]);assert.equal(reopened.children.length,0);
 const repeat=await plan({intent:'latest'});
 assert.equal((await confirm(repeat)).ruleVersion,2);
 assert.equal((await act('status')).skill.version,'project-restyle-v9');
 await act('next',{executor:'another-thread'},409);
 const next=await act('next');assert.notEqual(next.ticket,claimed.ticket);
 assert.equal(next.designSkill.version,'project-restyle-v9');
});
test('原地升级先同步微偏画幅，直接领取不能跳过校正，不消耗第二次调用',async t=>{
 const f=await family(t,2,true);
 const p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p),{plan,confirm}=quickApi(f);
 const {pageId,ticket}=await act('next');
 const ready=await act('prepare',{pageId,ticket,confirmed:true,theme});
 const issue=await act('begin',{pageId,ticket,confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'微偏原件.png');
 await writeFile(resultPath,solidPng(959,720,72));
 await act('receipt',{pageId,ticket,callId:issue.dispatch.callId,resultPath});
 const preview=await plan({intent:'latest'});
 assert.equal(preview.continuity.frames,1);
 assert.equal(preview.targets.find(x=>x.pageId===pageId).category,'待审核');
 const result=await confirm(preview);
 assert.equal(result.remaining,1);
 const status=await act('status');
 assert.match(status.next.command,/ sync /);
 await act('next',{},409);
 assert.equal(status.pages[0].candidateId,result.items[0].candidateId);
 const syncTicket=status.next.command.split(' ').at(-1);
 const after=await act('sync',{pageId,ticket:syncTicket});
 assert.equal(after.remaining,1);
 assert.equal(after.pages[0].correction.width,960);
 assert.equal(after.pages[0].correction.original.width,959);
 assert.equal(after.pages[0].state,'running');
});
test('整批入口显示原地升级预算和原对话，关闭预览保留暂停，确认后提示生效版本',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p);
 await act('next');await act('pause');
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 const el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');await click('latest');
 await page.waitFor(()=>!el('confirm-quick').disabled);
 assert.match(el('brief').querySelector('h3').textContent,/原地升级/);
 assert.match(el('brief').querySelector('h3').textContent,/剩余 2 次/);
 assert.match(el('confirm-quick').textContent,/原对话/);
 await click('quick-close');assert((await act('status')).paused);
 await click('batch-continue');await click('latest');await page.waitFor(()=>!el('confirm-quick').disabled);
 await click('confirm-quick');
 await page.waitFor(()=>el('quick-prompt').value?.includes('原制作对话'));
 assert.match(el('quick-prompt').value,/project-restyle-v9/);
 assert.match(el('quick-prompt').value,/剩余 2 次/);
 await click('quick-close');await click('close');
});
test('原地返修仅为审核退回页另存请求，旧调用计入总额，耗尽后显式追加且不可重复',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions));
 const act=f.action(p),{plan,confirm}=quickApi(f);
 const w=await act('next'),pageId=w.pageId;
 const run=(action,extra={},status)=>act(action,{pageId,ticket:w.ticket,...extra},status);
 const old=await run('prepare',{confirmed:true,theme}),call=await run('begin',{confirmed:true,planPath:old.planPath});
 const resultPath=join(f.root,'原图回执.png');await writeFile(resultPath,solidPng(960,720,52));
 await run('receipt',{callId:call.dispatch.callId,resultPath});
 const failed=await run('assess',{decision:'repair',defect:'text',note:'数字错误，需按原图重新制作'});
 await act('pause');
 const preview=await plan({intent:'latest'});
 assert.equal(preview.budget,0);assert.equal(preview.remaining,1);
 const migrated=await confirm(preview);
 assert.equal(migrated.items[0].candidateId,failed.pages[0].candidateId);
 const group=await plan({intent:'latest',batchId:p.batchId,collect:true});
 const upgraded=await confirm(group);
 assert.equal(upgraded.remaining,1);assert.equal(upgraded.used,1);
 const repeated=await plan({intent:'latest'});
 assert.equal(repeated.targets.find(x=>x.pageId===pageId)?.category,'返工');
 assert.equal((await confirm(repeated)).ruleVersion,upgraded.ruleVersion);
 assert.equal(upgraded.items[0].repair.candidateId,failed.pages[0].candidateId);
 const retry=await act('next');assert.equal(retry.pageId,pageId);
 assert.match(retry.repair.reason,/数字错误/);
 const again=(action,extra={},status)=>act(action,{pageId,ticket:retry.ticket,...extra},status);
 const ready=await again('prepare',{confirmed:true,theme});
 assert.notEqual(ready.requestId,old.requestId);
 const sent=await again('begin',{confirmed:true,planPath:ready.planPath});
 assert.equal((await act('status')).remaining,0);
 await act('next',{},409);
 assert.equal((await plan({intent:'latest'})).canConfirm,false);
 await again('receipt',{callId:sent.dispatch.callId,resultPath});
 const form=sent.reviewForm;
 await again('assess',{decision:'pass',note:'合成复验',checks:form.checks,evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试，无此类项目'])),
  revisionEvidence:{'文字内容样式':'合成数字已核实'},risk:'合成',anchor:'色板',themeReview:'题材核对',components:[{id:'C01',name:'合成底图',role:'button'}]});
 const result=(await act('status')).pages[0];
 await act('review',{pageId,candidateId:result.candidateId,decision:'pass',verified:true,note:'人工核对合成底图'});
 const empty=await plan({intent:'latest'});
 assert.equal(empty.extraNeeded,1);assert(!empty.canConfirm);
 await confirm(empty,{extra:1},409);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 const el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');await click('latest');
 await page.waitFor(()=>el('brief').querySelector('button')?.textContent==='核对追加预算');
 assert(el('confirm-quick').disabled);
 await el('brief').querySelector('button').onclick();
 await page.waitFor(()=>!el('confirm-quick').disabled);
 assert.match(el('confirm-quick').textContent,/追加 1 次/);
 await click('quick-close');await click('close');
 assert.equal((await act('status')).remaining,0);
 const add=await plan({intent:'latest',extra:1});
 const operationId=randomUUID(),extended=await confirm(add,{operationId});
 assert.equal(extended.budget,3);assert.equal(extended.remaining,1);assert.equal(extended.used,2);
 assert.equal((await confirm(add,{operationId})).remaining,1);
 assert.notEqual((await act('next')).pageId,pageId);
});
test('整批最新规则区分待制作和返工，新增预算只覆盖选中页，过期计划无法确认',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const p=await f.freeze(f.scope.suggestions),act=f.action(p),{plan,confirm}=quickApi(f);
 const work=await act('next');
 await act('fail',{pageId:a,ticket:work.ticket,reason:'未按设计尺寸排版',defect:'layout'});
 await act('pause');
 const preview=await plan({intent:'latest'});
 assert.equal(preview.targets.find(x=>x.pageId===a).category,'返工');
 assert.equal(preview.targets.find(x=>x.pageId===b).category,'未完成');
 assert.equal(preview.budget,3);assert.equal(preview.pause,false);
 const rev=await confirm(preview);
 assert.equal(rev.budget,3);assert.equal(rev.revisionOf.batchId,p.batchId);
 assert.equal(rev.links[c].baseId,b);assert((await act('status')).paused);
 await confirm(preview,{},409);
});
test('调用结果未知时三个快捷入口均不改变暂停和预算',async t=>{
 const f=await designBatch(t),{work,ready}=f;
 await work.run('begin',{confirmed:true,planPath:ready.planPath});
 await work.run('fail',{reason:'等待原图',unknown:true});
 const {plan,confirm}=quickApi(f);
 for(const intent of ['continue','redo','latest']){
  const view=await plan({intent,pageId:f.pageId,note:'题材不符'});
  assert(!view.canConfirm);assert.match(view.blockers.join(''),/回执/);
  await confirm(view,{},409);
 }
 const result=await work.read();assert(result.paused);assert.equal(result.used,1);assert.equal(result.children.length,0);
});
test('编辑器当前页一句话重新制作，摘要确认后可手动复制，新任务可从继续制作找回',async t=>{
 const f=await family(t,3,true),original=await f.freeze(f.scope.suggestions);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 const el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('page-redo')&&!el('page-redo').hidden,'当前页重新制作');
 await click('page-redo');
 const note=el('problem');note.value='全系列角色和共用按钮不一致';note.oninput();await page.advanceTimers(400);
 await page.waitFor(()=>el('brief').querySelector('h3')?.textContent.includes('3 页')&&!el('confirm-quick').disabled,'自动建议');
 assert(!(await f.action(original)('status')).paused);
 await click('confirm-quick');
 await page.waitFor(()=>el('quick-prompt').value?.includes(original.batchId),'手动交接');
 const task=await f.action(original)('status');
 assert(task.paused);assert.equal(task.children.length,1);
 assert(el('quick-prompt').value.includes(task.children[0].batchId));
 await click('quick-close');await click('continue');
 await page.waitFor(()=>el('brief').querySelector('h3')?.textContent.includes('原任务')&&!el('confirm-quick').disabled,'接续');
 await click('quick-close');await click('batch-open');
 await page.waitFor(()=>el('batch').open&&!el('batch-continue').hidden,'批量继续制作');
});
test('设计尺寸已变时接续阻断，原任务保持暂停，最新规则使用新尺寸',async t=>{
 const f=await family(t,1,true),batch=await f.freeze({});
 await f.action(batch)('pause');
 await f.ok(f.projectPath+'/resize-page',{pageId:f.pageId,expectedRevision:f.scope.revision,width:160,height:120});
 const {plan,confirm}=quickApi(f),original=await plan({intent:'continue'});
 assert(!original.canConfirm);assert.match(original.checks[0].reason,/尺寸/);
 await confirm(original,{},409);
 assert((await f.action(batch)('status')).paused);
 const next=await plan({intent:'latest'});assert.equal(next.size,'160×120');
});
test('继续制作默认保留原制作对话，移交必须重新预览，重复确认不改变凭据',async t=>{
 const f=await family(t,2,true),pack=await f.freeze(f.scope.suggestions),act=f.action(pack);
 const first=await act('next');await act('pause');
 const {plan,confirm}=quickApi(f),resume=await plan({intent:'continue'});
 assert.equal(resume.transfer,false);assert.equal(resume.canTransfer,true);
 assert.equal(resume.owner,'fixture-thread');assert(resume.canConfirm);
 await confirm(resume,{transfer:true},409);
 assert((await act('status')).paused);
 const operationId=randomUUID(),state=await confirm(resume,{operationId});
 assert.equal(state.execution.owner,'fixture-thread');assert(!state.execution.pending&&!state.paused);
 assert.equal(state.remaining,pack.budget);assert.match(state.prompt,/原制作对话/);assert.doesNotMatch(state.prompt,/claim --confirmed/);
 await act('claim',{executor:'another-chat',confirmed:true},409);
 await act('next',{executor:'another-chat'},409);
 const take=await act('next');
 assert.equal(take.pageId,first.pageId);
 await confirm(resume,{operationId});
 assert((await act('status')).pages[0].recover.includes(take.ticket));
});

test('快捷面板默认原制作对话，移交可撤选且重开重置，复制失败保留原对话提示词',async t=>{
 const f=await family(t,2,true),pack=await f.freeze(f.scope.suggestions),act=f.action(pack);
 await act('next');await act('pause');
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 const el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');
 await page.waitFor(()=>!el('confirm-quick').disabled);
 const choice=el('transfer-chat');
 assert(choice&&!choice.checked&&!el('chat-choice').hidden);
 assert.match(el('confirm-quick').textContent,/原对话/);
 const choose=async value=>{choice.checked=value;await choice.onchange();await page.waitFor(()=>!el('confirm-quick').disabled);};
 await choose(true);assert.match(el('confirm-quick').textContent,/确认移交/);
 await choose(false);assert.match(el('confirm-quick').textContent,/原对话/);
 await choose(true);await click('quick-close');assert((await act('status')).paused);
 await click('batch-continue');await page.waitFor(()=>!el('confirm-quick').disabled);
 assert(!choice.checked);
 await click('confirm-quick');await page.waitFor(()=>el('quick-prompt').value.includes('原制作对话'));
 assert(!el('quick-prompt').hidden);assert.doesNotMatch(el('quick-prompt').value,/claim --confirmed/);
 assert.equal((await act('status')).execution.owner,'fixture-thread');
 await click('quick-close');await click('close');
});

test('快捷接续重试后恢复等待范围，明确移交后旧执行者不能接管',async t=>{
 const f=await family(t,2,true),pack=await f.freeze(f.scope.suggestions),act=f.action(pack);
 const first=await act('next');
 await act('fail',{pageId:first.pageId,ticket:first.ticket,reason:'受控中断'});await act('retry');await act('pause');
 const {plan,confirm}=quickApi(f),resume=await plan({intent:'continue'});
 assert(!resume.transfer);await confirm(resume,{transfer:true},409);
 const handoff=await plan({intent:'continue',transfer:true});
 assert(handoff.transfer);await confirm(handoff,{transfer:false},409);
 const state=await confirm(handoff);
 assert.match(state.prompt,/claim --confirmed/);
 assert(!state.paused);assert.equal(state.retryOnly,undefined);assert(state.execution.pending);
 await act('claim',{confirmed:true},409);
 await act('claim',{confirmed:true,executor:'new-thread'});
 assert.equal((await act('next',{executor:'new-thread'})).pageId,first.pageId);
});
test('旧任务没有执行者记录但已领取，确认移交才可接续并更换凭据',async t=>{
 const f=await family(t,2,true),pack=await f.freeze(f.scope.suggestions),act=f.action(pack);
 const work=await act('next');
 await act('pause');
 const path=join(f.service.directory(f.projectId),'.creative-batches',pack.batchId+'.json');
 const old=JSON.parse(await readFile(path));delete old.execution;await writeFile(path,JSON.stringify(old));
 const {plan,confirm}=quickApi(f),resume=await plan({intent:'continue'});
 assert(!resume.transfer&&resume.canTransfer&&!resume.canConfirm);await confirm(resume,{},409);
 const state=await confirm(await plan({intent:'continue',transfer:true}));
 assert(state.execution.pending);assert(!state.paused);
 await act('claim',{confirmed:true,executor:'new-thread'});
 assert.notEqual(JSON.parse(await readFile(path)).progress[work.pageId].ticket,work.ticket);
});
test('整批补充要求按行关联同族与单页，未命中时不确认，原预算内修订可重开且审核逐项留证',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const batch=await f.freeze(f.scope.suggestions),act=f.action(batch),{plan,confirm}=quickApi(f);
 const intent='latest',note='签到系列的人物还是诸葛亮，共用区域不一致。\n签到2：按钮文字不对';
 const unknown=await plan({intent,note:'其他系列的布局不对'});
 assert(!unknown.canConfirm);await confirm(unknown,{},409);
 for(const invalid of ['签到22：文字问题','除了签到系列，其他页改成红色','签到1、未命名页：改按钮']){
  assert(!(await plan({intent,note:invalid})).canConfirm,invalid);
 }
 const several=await plan({intent,note:'签到1、签到2：按钮错位\n整批：保持原文'});
 assert.deepEqual(several.supplements.map(g=>g.pageIds),[[b,c],[a,b,c]]);
 const preview=await plan({intent,note});
 assert(preview.canConfirm);assert.equal(preview.budget,0);
 assert.deepEqual(preview.supplements.map(i=>i.pageIds),[[a,b,c],[c]]);
 assert(preview.supplements[0].reasons.includes('题材残留'));
 assert.equal((await act('status')).ruleVersion,1);
 const result=await confirm(preview);
 assert.equal(result.batchId,batch.batchId);assert.equal(result.hash,batch.hash);assert.equal(result.ruleVersion,2);
 assert(result.prompt.includes('签到系列'));assert.equal(result.remaining,3);
 await confirm(preview,{},409);
 const repeated=await plan({intent,note});
 assert.equal((await confirm(repeated)).ruleVersion,2);
 const status=await act('status');assert.equal(status.pages[0].supplements.length,1);assert.equal(status.pages[2].supplements.length,2);
 const first=await act('next');assert.equal(first.supplements.length,1);
 const base={pageId:a,ticket:first.ticket,confirmed:true,theme,designNote:'保留签到状态'};
 await act('prepare',base,400);
 const ready=await act('prepare',{...base,supplementPlan:'原创重甲武将，按钮底座与资源栏保持统一'});
 const {dispatch,reviewForm}=await act('begin',{...base,planPath:ready.planPath});
 assert(dispatch.prompt.includes('原创重甲武将'));assert(!dispatch.prompt.includes('诸葛亮'));
 assert.deepEqual(Object.keys(reviewForm.revisionEvidence).sort(),['共用区域不一致','题材残留'].sort());
 const file=join(f.root,'回执.png');await writeFile(file,solidPng(960,720,85));
 await act('receipt',{...base,callId:dispatch.callId,resultPath:file});
 const review={...base,decision:'pass',note:'隔离测试',checks:reviewForm.checks,evidence:Object.fromEntries(Object.keys(reviewForm.evidence).map(k=>[k,'合成测试，无此类项目'])),risk:'合成',anchor:'色板',themeReview:'题材核对',continuity:'保持底座',components:[{id:'C01',name:'合成底图',role:'button'}]};
 await act('assess',review,400);
 await act('assess',{...review,revisionEvidence:{'共用区域不一致':'合成底板','题材残留':'合成测试无角色'}});
});
test('整批要求可随新批次冻结，重开自动定位整批子任务，补充制作不影响其余页',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const batch=await f.freeze(f.scope.suggestions),act=f.action(batch),{plan,confirm}=quickApi(f);
 const work=await act('next');await act('fail',{pageId:a,ticket:work.ticket,reason:'尺寸错误',defect:'frame'});await act('pause');
 const intent='latest',note='签到1：按钮偏移';
 const first=await plan({intent,note});
 assert.deepEqual(first.supplements[0].pageIds,[b]);
 const child=await confirm(first);assert.equal(child.budget,3);
 assert.equal(child.revisionOf.batchId,batch.batchId);
 const update=await plan({intent,note:'签到2：标题字体不对'});
 assert.equal(update.batchId,child.batchId);assert.equal(update.budget,0);
 const updated=await confirm(update);assert.equal(updated.ruleVersion,2);
 const status=await f.action(child)('status');
 assert.deepEqual(status.pages.map(p=>p.supplements?.length??0),[0,1,1]);
 assert.equal(status.remaining,3);assert.equal(status.children.length,0);
 assert((await act('status')).paused);
});
test('全部按最新规则继续可选填补充制作要求，显示关联页，重新打开查看已保存的本页要求',async t=>{
 const f=await family(t,3,true);await f.freeze(f.scope.suggestions);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href});
 const el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden,'批量处理');
 await click('batch-open');await click('batch-continue');await click('latest');
 assert(!el('question').hidden);
 const note=el('problem');note.value='签到2：按钮和文字位置偏移';note.oninput();await page.advanceTimers(400);
 await page.waitFor(()=>el('matches').querySelector('p')?.textContent.includes('签到2')&&!el('confirm-quick').disabled,'单页匹配');
 assert(!el('matches').querySelector('p').textContent.includes('签到1'));
 await click('confirm-quick');
 await page.waitFor(()=>el('quick-prompt').value?.includes('按钮和文字位置偏移'),'复制补充要求');
 await click('quick-close');
 await page.waitFor(()=>el('saved-requirements').querySelector('p')?.textContent.includes('按钮和文字位置偏移'),'查看已保存要求');
 await click('close');
});
test('提前追加按待制页累计上限扣除余额，预览不入账，确认绑定原批次与追加金额',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions));
 const act=f.action(p),{plan,confirm}=quickApi(f);
 const request={intent:'latest',batchId:p.batchId};
 const preview=await plan(request);
 assert.equal(preview.budget,0);assert.equal(preview.remaining,2);
 assert.equal(preview.prepay.pageLimit,5);assert.equal(preview.prepay.maximum,10);assert.equal(preview.prepay.full,8);
 for(const extra of [-1,0.5,9,'8'])assert.equal((await plan({...request,extra})).canConfirm,false);
 const full=await plan({...request,extra:8,budgetOnly:true});
 assert(full.canConfirm);assert.equal((await act('status')).budget,2);
 await confirm(full,{extra:3},409);
 const operationId=randomUUID(),next=await confirm(full,{operationId});
 assert.equal(next.hash,p.hash);assert.equal(next.remaining,10);
 assert(!next.generationApproval);assert.doesNotMatch(next.prompt,/已在编辑器明确授权/);
 assert.equal(next.prompt,'');
 assert(!(await act('status')).next);
 await act('next',{},409);
 assert.equal((await confirm(full,{operationId})).budget,10);
 assert.equal((await plan(request)).prepay.full,0);
 await confirm(full,{},409);
});
test('合并待返修保留临时底图，首轮后接续原退回页并累计历史调用',async t=>{
 const f=await family(t,2,true),[a,b]=f.pageIds;
 const p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p),{plan,confirm}=quickApi(f);
 const first=await act('next');
 const send=async(work,level)=>{
  const run=(action,extra)=>act(action,{pageId:work.pageId,ticket:work.ticket,...extra});
  const ready=await run('prepare',{confirmed:true,theme,delta:'改变状态',preserve:'继承背景',regions:[[1,2,38,35]]});
  const {dispatch}=await run('begin',{confirmed:true,planPath:ready.planPath});
  const resultPath=join(f.root,level+'.png');await writeFile(resultPath,solidPng(960,720,level));
  await run('receipt',{callId:dispatch.callId,resultPath});
  return run('assess',{decision:'repair',defect:'text',note:'资源栏整块缺失',findings:wholeIssue});
 };
 const failed=await send(first,75);
 await act('pause');
 const request={intent:'latest',batchId:p.batchId};
 const base=await plan(request);
 assert.equal(base.prepay.repairCount,1);assert.equal(base.targets.length,1);
 const combined=await plan({...request,includeRepairs:true,fullBudget:true});
 assert.equal(combined.request.extra,8);assert(combined.requiresChoice);
 const joined=await plan({...request,includeRepairs:true,extra:8,authorizeGeneration:true});
 assert(joined.canConfirm);assert.equal(joined.prepay.maximum,9);assert.equal(joined.targets.length,2);
 await confirm(joined,{includeRepairs:false},409);
 const upgraded=await confirm(joined);
 assert.equal(upgraded.remaining,9);assert.equal(upgraded.used,1);
 assert.match(upgraded.prompt,/合并返修.*1 页/);
 const status=await act('status');
 assert.equal(status.pages[0].queuedRepair.candidateId,failed.pages[0].candidateId);
 assert.equal(status.next.pageId,b);
 const restored=await plan(request);
 assert.equal(restored.prepay.full,0);assert.equal(restored.targets.length,2);
 assert.equal((await confirm(restored)).ruleVersion,upgraded.ruleVersion);
 await act('pause');await act('next',{},409);await act('resume');
 const child=await act('next');assert(child.base.temporary);
 await send(child,76);
 const retry=await act('next');
 assert.equal(retry.pageId,a);assert.equal(retry.used,1);assert.equal(retry.limit,5);
 assert.equal(retry.repair.candidateId,failed.pages[0].candidateId);
 assert.match(retry.repair.reason,/资源栏整块缺失/);
 await send(retry,77);
 const result=await act('status');
 assert.equal(result.pages[0].used,2);assert.equal(result.remaining,7);
 assert.equal(result.generationApproval.id,upgraded.generationApproval.id);
 assert.equal(result.generationApproval.usable,true);
 assert.equal(result.pages[0].queuedRepair,undefined);
 assert.equal(result.next.pageId,b);
 const again=await plan({...request,includeRepairs:true});
 assert.equal(again.prepay.maximum,4,'同类缺陷没有进展的历史页暂缓，不反复消耗');
});
test('整批预览选择完整自动制作可撤回，关闭窗口保留原额度',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions));
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');await click('latest');
 await page.waitFor(()=>!el('confirm-quick').disabled&&el('brief').querySelector('h3'));
 assert(el('prepay'));
 assert.equal(el('prepay').value,'0');
 el('prepay').value='8';await el('prepay').onchange();
 assert.match(el('confirm-quick').textContent,/追加 8 次/);
 const amount=el('budget-options').querySelector('input');
 amount.value='3';amount.oninput();
 assert(el('confirm-quick').disabled,'修改自定次数后不得确认上次选定的金额');
 await el('budget-options').querySelector('button').onclick();
 assert.match(el('confirm-quick').textContent,/追加 3 次/);
 assert.equal(el('confirm-quick').disabled,false);
 assert([...el('brief').querySelectorAll('strong')].some(n=>n.textContent.includes('确认后可用 5 次')));
 el('prepay').value='0';await el('prepay').onchange();
 assert.doesNotMatch(el('confirm-quick').textContent,/追加/);
 await click('quick-close');await click('close');
 assert.equal((await f.action(p)('status')).remaining,2);
});
test('完整自动制作在原批次单独确认授权，预览、改额和移交均不能扩展授权',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions));
 const act=f.action(p),{plan,confirm}=quickApi(f);
 await act('next');await act('pause');
 const input={intent:'latest',batchId:p.batchId,extra:8};
 const plain=await plan(input);
 const auth={...input,authorizeGeneration:true};
 await confirm(plain,{authorizeGeneration:true},409);
 assert(!(await plan({...auth,extra:2})).canConfirm);
 assert(!(await plan({...auth,transfer:true})).canConfirm);
 const ready=await plan(auth);
 assert(ready.canConfirm&&ready.request.authorizeGeneration);
 assert(!(await act('status')).generationApproval);
 await confirm(ready,{authorizeGeneration:false},409);
 const operationId=randomUUID(),approved=await confirm(ready,{operationId});
 assert.equal(approved.remaining,10);
 assert.match(approved.prompt,/已在编辑器明确授权真实生图和自动返修/);
 assert.match(approved.prompt,/无需逐页询问/);
 assert.match(approved.prompt,/无需在聊天重复确认/);
 assert.doesNotMatch(approved.prompt,/原审批双重约束|复制不授权/);
 assert.match(approved.prompt,/不自动替换/);
 const status=await act('status');
 assert.equal(status.generationApproval.id,operationId);
 assert.deepEqual(status.generationApproval.pageIds,f.pageIds);
 assert.equal(status.generationApproval.owner,'fixture-thread');
 assert.equal(status.generationApproval.budget,10);
 assert.equal(status.generationApproval.usable,true);
 assert.equal((await act('status',{executor:'other-thread'})).generationApproval.usable,false);
 assert.equal((await confirm(ready,{operationId})).ruleVersion,approved.ruleVersion);
 await act('pause');assert.equal((await act('status')).generationApproval.usable,false);
 await act('resume');assert.equal((await act('status')).generationApproval.usable,true);
 await act('pause');
 const handoff=await plan({intent:'continue',transfer:true});
 const moved=await confirm(handoff);
 assert.doesNotMatch(moved.prompt,/已在编辑器明确授权/);
 await act('claim',{executor:'another-thread',confirmed:true});
 assert(!(await act('status',{executor:'another-thread'})).generationApproval);
});
test('完整自动制作的授权默认关闭，改动预算清除选择，明确确认后复制完整的授权提示',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p);
 await act('next');await act('pause');
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');await click('latest');
 await page.waitFor(()=>!!el('prepay'));
 const choose=async n=>{el('prepay').value=String(n);await el('prepay').onchange();};
 const allow=async()=>{const check=el('authorize-generation');assert(check&&!check.checked);check.checked=true;await check.onchange();};
 await choose(8);assert(el('confirm-quick').disabled);
 await allow();await choose(8);
 assert(el('authorize-generation').checked);
 el('authorize-generation').checked=false;
 await click('confirm-quick');
 assert.equal((await act('status')).budget,2);
 assert.match(el('quick-feedback').textContent,/授权/);
 await allow();
 assert.match(el('confirm-quick').textContent,/授权生图/);
 assert(!(await act('status')).generationApproval);
 await choose(0);assert(!el('authorize-generation'));
 await choose(8);await allow();
 await click('confirm-quick');await page.waitFor(()=>el('quick-prompt').value.includes('已在编辑器明确授权'));
 const granted=await act('status');
 assert(granted.generationApproval.usable);
 assert(el('quick-prompt').value.includes(granted.generationApproval.id));
 assert.match(el('quick-feedback').textContent,/已授权/);
 await click('confirm-quick');
 assert.equal((await act('status')).ruleVersion,granted.ruleVersion);
 await act('pause');await click('confirm-quick');
 assert.equal(el('quick-prompt').value,'');
 assert.match(el('quick-feedback').textContent,/暂停/);
 await click('recopy');
 assert.equal(el('prompt').value,'');
 await click('quick-close');await click('close');
});
test('完整预算明确选择仅保存或授权，旧页面遗漏授权时拒绝写入，已保存的预算可以原地补授权',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p);
 const {plan,confirm}=quickApi(f),args={intent:'latest',batchId:p.batchId,extra:8};
 await act('next');await act('pause');
 const missing=await plan(args);
 assert(!(await plan({...args,transfer:true})).canConfirm);
 await confirm(missing,{},409);
 assert.equal((await act('status')).budget,2);
 const only=await plan({...args,budgetOnly:true});
 assert(only.canConfirm&&only.request.budgetOnly);
 assert(!(await plan({...args,budgetOnly:true,authorizeGeneration:true})).canConfirm);
 const saved=await confirm(only);
 assert.equal(saved.remaining,10);
 assert.equal(saved.approvalState,'pending');
 assert(saved.paused);assert.equal(saved.prompt,'');
 assert(!(await plan({intent:'continue',batchId:p.batchId})).canConfirm);
 assert(!saved.generationApproval);
 const again=await plan({batchId:p.batchId,intent:'latest',authorizeGeneration:true});
 assert.equal(again.budget,0);assert(again.canConfirm);
 const joined=await confirm(again);
 assert.equal(joined.approvalState,'authorized');
 const disk=await f.ok(f.path+'/task?batchId='+p.batchId);
 assert.deepEqual(disk.generationApproval,joined.generationApproval);
 assert.equal(disk.remaining,10);assert.equal(disk.hash,p.hash);
 assert.deepEqual(disk.generationApproval.pageIds,f.pageIds);
 assert(disk.prompt.includes(joined.generationApproval.id));
});
test('保存授权后回包前暂停时拦截首次复制，恢复后仅回读原授权',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p);
 await act('next');await act('pause');
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');await click('latest');
 await page.waitFor(()=>!!el('prepay'));
 const choose=async n=>{el('prepay').value=String(n);await el('prepay').onchange();};
 const allow=async()=>{const check=el('authorize-generation');assert(check&&!check.checked);check.checked=true;await check.onchange();};
 await choose(8);await allow();
 const gate=page.delayNextResponse({path:f.path+'/quick'});
 const clickInFlight=click('confirm-quick');
 await gate.arrived;
 try{
  const granted=await act('status');
  assert(granted.generationApproval.usable);
  await act('pause');
 }finally{gate.release();}
 await clickInFlight;
 assert.match(el('quick-feedback').textContent,/暂停/);
 assert.equal(el('quick-prompt').value,'');
 const saved=await act('status');
 await act('resume');await click('confirm-quick');
 assert(el('quick-prompt').value.includes(saved.generationApproval.id));
 assert.equal((await act('status')).ruleVersion,saved.ruleVersion);
 await click('quick-close');await click('close');
});
test('仅保存预算保留暂停，重开批次可以原额补授权再复制',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p);
 await act('next');await act('pause');
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');await click('batch-continue');await click('latest');
 await page.waitFor(()=>!!el('prepay'));
 const choose=async n=>{el('prepay').value=String(n);await el('prepay').onchange();};
 const allow=async()=>{const check=el('authorize-generation');assert(check&&!check.checked);check.checked=true;await check.onchange();};
 await choose(8);
 const save=el('budget-only');save.checked=true;await save.onchange();
 assert.match(el('confirm-quick').textContent,/仅保存预算/);
 await click('confirm-quick');
 assert.match(el('quick-feedback').textContent,/预算已保存.*未授权/);
 assert(!el('quick-prompt').value);
 assert((await act('status')).paused);
 await click('quick-close');await click('close');await click('batch-open');
 await page.waitFor(()=>el('ownership').querySelector('button')?.textContent==='补充生图授权');
 await el('ownership').querySelector('button').onclick();
 await page.waitFor(()=>!!el('authorize-generation'));
 assert(!el('prepay'));assert(el('confirm-quick').disabled);
 await allow();await click('confirm-quick');
 const after=await act('status');
 assert.equal(after.remaining,10);
 assert(after.generationApproval.usable);
 assert(el('quick-prompt').value.includes(after.generationApproval.id));
 await click('quick-close');await click('close');
});
test('旧版完整预算缺少授权字段且没有合并返修时仍拦截无授权交接',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions));
 const {plan,confirm}=quickApi(f);
 await confirm(await plan({intent:'latest',batchId:p.batchId,extra:8,budgetOnly:true}));
 const file=join(f.service.directory(f.projectId),'.creative-batches',p.batchId+'.json');
 const record=JSON.parse(await readFile(file)),entry=record.amendments.at(-1);
 delete entry.upgrade.budgetOnly;delete entry.upgrade.fullBudget;
 delete entry.digest;entry.digest=digest(entry);
 await writeFile(file,JSON.stringify(record));
 const saved=await f.ok(f.path+'/task?batchId='+p.batchId);
 assert.equal(saved.approvalState,'pending');
 assert.equal(saved.prompt,'');
 const choice=await plan({intent:'latest',batchId:p.batchId});
 assert(choice.requiresChoice&&choice.budget===0);
});
const popupLayers={maskMode:'dark',background:'原场景与资源栏',mask:'全屏半透明暗罩',foreground:'独立面板和操作按钮'};
test('弹窗自动检查 · 工具只对明确压暗且底图纹理一致的漏罩判错，不把局部遮罩与背景差异当缺陷',async()=>{
 const {inspectMask}=await import('../../src/editor/creative-popup.js');
 const {encodeRgbaPng}=await import('../../src/editor/png.js');
 const image=(level,center)=>{
  const pixels=Buffer.alloc(48*48*4,255);
  for(let i=0;i<48*48;i++){
   const x=i%48,y=Math.floor(i/48);
   const value=center&&x>9&&x<38&&y>9&&y<38?255:Math.round((100+i%6*28)*level);
   pixels.fill(value,i*4,i*4+3);
  }
  return encodeRgbaPng(48,48,pixels);
 };
 const base=image(1,false),unmasked=image(1,true);
 assert.equal(inspectMask(base,unmasked,'dark').missing,true);
 assert.equal(inspectMask(base,image(.5,true),'dark').missing,false);
 for(const mode of ['custom','none'])assert.equal(inspectMask(base,unmasked,mode).missing,false);
 assert.equal(inspectMask(solidPng(48,48,60),unmasked,'dark').matched,false);
});
const popupChecks={maskCoverage:true,occlusion:true,foregroundIntegrity:true};
test('弹窗自动检查 · 层级错误自动转返修，沿用底图要求与页内预算，复验通过后停止',async t=>{
 const f=await family(t,1,true),pack=await f.freeze({},200,true),act=f.action(pack),[pageId]=f.pageIds;
 const file=join(f.root,'示例弹窗.png');
 async function issue(iteration){
  const next=await act('next');
  const run=(action,extra={},status)=>act(action,{pageId,ticket:next.ticket,...extra},status);
  const ready=await run('prepare',{confirmed:true,theme,...(!iteration?{popup:true,popupLayers}:{})});
  const {dispatch,reviewForm:form}=await run('begin',{confirmed:true,planPath:ready.planPath});
  await writeFile(file,solidPng(960,720,73+iteration));
  const result=await run('receipt',{callId:dispatch.callId,resultPath:file});
  const proof={decision:'pass',note:'合成回执',checks:form.checks,popupChecks,
   evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成证据'])),
   risk:'合成',anchor:'底板',themeReview:'合成题材',components:[{id:'C01',name:'底板',role:'button'}]};
  return {run,proof,next,ready,result};
 }
 const a=await issue(0);
 await a.run('assess',{...a.proof,popupChecks:undefined},400);
 const fail=await a.run('assess',{...a.proof,popupChecks:{...popupChecks,occlusion:false},
  evidence:{...a.proof.evidence,occlusion:'背景资源栏压住卡牌'}});
 assert.equal(fail.pages[0].state,'failed');
 assert.equal(fail.remaining,4);
 assert.equal(fail.next.pageId,pageId);
 const b=await issue(1);
 assert.match(b.ready.prompt.text,/背景资源栏压住卡牌/);
 assert.equal(b.next.repair.candidateId,fail.pages[0].candidateId);
 assert.equal(b.next.repair.category,'弹窗层级');
 const pass=await b.run('assess',{...b.proof,revisionEvidence:{弹窗层级:'底图已在卡牌下方'}});
 assert.equal(pass.pages[0].state,'completed');
 assert.equal(pass.remaining,3);
 assert(!pass.next);
});
test('人工返修新一轮 · 余额只够两次时沿用原余额，自动返修在整批上限停止',async t=>{
 const f=await family(t,3,true),pack=await f.freeze(),act=f.action(pack),{plan,confirm}=quickApi(f);
 const [pageId]=f.pageIds,file=join(f.root,'有限余额.png');
 const issue=async i=>{
  const next=await act(i===1?'take':'next',i===1?{pageId}:{});assert.equal(next.pageId,pageId);
  const {ticket}=next,run=(action,extra)=>act(action,{pageId,ticket,...extra});
  const ready=await run('prepare',{confirmed:true,theme,popup:true,popupLayers});
  const {dispatch}=await run('begin',{confirmed:true,planPath:ready.planPath});
  await writeFile(file,solidPng(960,720,40+i));
  await run('receipt',{callId:dispatch.callId,resultPath:file});
  return run('assess',{decision:'repair',note:'核实层级',popupChecks:{...popupChecks,occlusion:false},
   evidence:{maskCoverage:'遮罩正确',occlusion:'第'+i+'个目标被遮挡',foregroundIntegrity:'按钮完整'}});
 };
 const initial=await issue(1);
 await act('review',{pageId,candidateId:initial.pages[0].candidateId,decision:'repair',note:'调整层级'});
 const request={intent:'latest',collect:true,batchId:pack.batchId,authorizeGeneration:true};
 const preview=await plan(request);
 assert.equal(preview.prepay.maximum,2);
 assert.equal(preview.budget,0);assert(preview.canConfirm);
 const task=await confirm(preview);
 assert.equal(task.generationApproval.maximum,2);
 assert.equal(task.remaining,2);
 for(let i=2;i<=3;i++){
  const result=await issue(i);assert.equal(result.remaining,3-i);
 }
 await act('next',{},409);
});
test('人工返修新一轮 · 用尽五次后与普通页共用原预算，重开与连续重试不重置',async t=>{
 const f=await family(t,4,true),pack=await f.freeze({},200,true),act=f.action(pack),{plan,confirm}=quickApi(f);
 const read=()=>f.ok(f.path+'/task?batchId='+pack.batchId);
 const file=join(f.root,'合成返修.png'),[normal,,,spent]=f.pageIds;
 async function receipt(pageId,i,pass=false){
  const next=await act('next');
  assert.equal(next.pageId,pageId);
  const run=(action,extra)=>act(action,{pageId,ticket:next.ticket,...extra});
  const ready=await run('prepare',{confirmed:true,theme,popup:true,popupLayers});
  const {dispatch,reviewForm:form}=await run('begin',{confirmed:true,planPath:ready.planPath});
  await writeFile(file,solidPng(960,720,60+i));
  await run('receipt',{callId:dispatch.callId,resultPath:file});
  const evidence=Object.fromEntries(Object.keys(form.evidence).map(k=>[k,k==='occlusion'?'核对第'+i+'个按钮遮挡':'合成证据']));
  return run('assess',pass?{decision:'pass',checks:form.checks,note:'合成',risk:'合成',anchor:'色板',themeReview:'合成',popupChecks,evidence,
   revisionEvidence:Object.fromEntries(Object.keys(form.revisionEvidence).map(k=>[k,'已按意见修正'])),components:[{id:'C01',name:'底板',role:'button'}]}:
   {decision:'repair',note:'合成',popupChecks:{...popupChecks,occlusion:false},evidence});
 }
 for(const [i,pageId] of f.pageIds.slice(0,3).entries())await receipt(pageId,i+20,true);
 for(let i=1;i<=5;i++)await receipt(spent,i);
 const original=await read(),request={intent:'latest',batchId:pack.batchId,collect:true};
 assert.equal(original.remaining,12);
 assert.equal((await plan(request)).targets.length,0);
 const review=pageId=>act('review',{pageId,candidateId:original.items.find(x=>x.pageId===pageId).candidate.id,decision:'repair',note:'调整卡牌层级'});
 await review(normal);await review(spent);
 const preview=await plan(request);
 assert.deepEqual(preview.targets.map(x=>x.pageId),[normal,spent]);
 assert.deepEqual(preview.prepay.rounds,[{pageId:spent,previousUsed:5,limit:5}]);
 assert.equal(preview.prepay.maximum,9);assert.equal(preview.budget,0);
 assert.equal((await read()).items.at(-1).limit,5);
 await confirm(preview,{},409);
 const approved=await plan({...request,authorizeGeneration:true}),operationId=randomUUID();
 const task=await confirm(approved,{operationId});
 assert.equal(task.batchId,pack.batchId);assert.equal(task.remaining,12);assert.equal(task.budget,20);
 assert.deepEqual(task.generationApproval.rounds,preview.prepay.rounds);
 assert.match(task.prompt,/新一轮.*5 次/);
 assert.equal((await confirm(approved,{operationId})).ruleVersion,task.ruleVersion);
 await confirm(approved,{},409);
 const reopened=await read();
 assert.equal(reopened.items[0].limit,5);assert.equal(reopened.items.at(-1).limit,10);
 assert.equal(reopened.items.at(-1).previousUsed,5);
 await receipt(normal,31,true);
 for(let i=6;i<=10;i++){
  const result=await receipt(spent,i);
  assert.equal(result.pages.at(-1).used,i);
  assert.equal(result.pages.at(-1).limit,10);
  assert.equal(result.remaining,16-i);
  assert.equal(!!result.next,i<10);
 }
 await act('next',{},409);
 assert.equal((await plan(request)).targets.length,0);
 assert.equal((await read()).remaining,6);
});
test('弹窗自动检查 · 连续出现不同层级问题最多用完本页五次，重开后保留历史',async t=>{
 const f=await family(t,1,true),pack=await f.freeze({},200,true),act=f.action(pack),[pageId]=f.pageIds;
 const file=join(f.root,'连续返修.png');
 for(let i=1;i<=5;i++){
  const {ticket}=await act('next'),run=(action,extra)=>act(action,{pageId,ticket,...extra});
  const ready=await run('prepare',{confirmed:true,theme,popup:true,popupLayers});
  const {dispatch}=await run('begin',{confirmed:true,planPath:ready.planPath});
  await writeFile(file,solidPng(960,720,75+i));
  await run('receipt',{callId:dispatch.callId,resultPath:file});
  const checks={...popupChecks,occlusion:false};
  const result=await run('assess',{decision:'repair',note:'合成测试',popupChecks:checks,
   evidence:{maskCoverage:'核对覆盖范围',occlusion:'第'+i+'个奖励框被角色遮挡',foregroundIntegrity:'核对按钮完整性'}});
  assert.equal(result.remaining,5-i);
  assert.equal(!!result.next,i<5);
 }
 await act('next',{},409);
 const saved=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert.equal(saved.used,5);
 assert.equal(saved.remaining,0);
 assert.equal(saved.items[0].previousUsed,4);
 assert.equal(saved.items[0].displayState,'repair');
});
test('弹窗自动检查 · 同位置同一问题连续未改善时停在本页，保留剩余次数',async t=>{
 const f=await family(t,1,true),pack=await f.freeze({},200,true),act=f.action(pack);
 for(let i=0;i<2;i++){
  const {pageId,ticket}=await act('next'),run=(action,extra)=>act(action,{pageId,ticket,...extra});
  const ready=await run('prepare',{confirmed:true,theme,popup:true,popupLayers});
  const {dispatch}=await run('begin',{confirmed:true,planPath:ready.planPath});
  const resultPath=join(f.root,'未改善.png');await writeFile(resultPath,solidPng(960,720,54+i));
  await run('receipt',{callId:dispatch.callId,resultPath});
  const status=await run('assess',{decision:'repair',popupChecks:{...popupChecks,occlusion:false},
   evidence:{...popupProof,occlusion:'右上角资源栏挡住关闭按钮'}});
  assert.equal(!!status.next,i===0);
  assert.equal(status.remaining,4-i);
 }
 await act('next',{},409);
});
test('弹窗自动检查 · 严重风格错误合并遮挡证据并保留停批保护',async t=>{
 const f=await family(t,2,true),pack=await f.freeze({},200,true),act=f.action(pack);
 const {pageId,ticket}=await act('next'),run=(action,extra)=>act(action,{pageId,ticket,...extra});
 const ready=await run('prepare',{confirmed:true,theme,popup:true,popupLayers});
 const {dispatch}=await run('begin',{confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'混合问题.png');await writeFile(resultPath,solidPng(960,720,57));
 await run('receipt',{callId:dispatch.callId,resultPath});
 const status=await run('assess',{decision:'repair',defect:'style',severe:true,note:'严重风格偏差',
  popupChecks:{...popupChecks,occlusion:false},evidence:{...popupProof,occlusion:'角色挡住关闭按钮'}});
 assert(status.paused);
 assert(!status.next);
 const [row]=(await f.ok(f.path+'/task?batchId='+pack.batchId)).items;
 assert.equal(row.assessment.defect,'style');
 assert.match(row.assessment.note,/严重风格偏差/);
 assert.match(row.assessment.note,/角色挡住关闭按钮/);
});
test('弹窗自动检查 · v8 冻结任务仍使用原审核表',async t=>{
 const f=await family(t,1,true),pack=await f.freeze({},200,true);
 const path=join(f.service.directory(f.projectId),'.creative-batches',pack.batchId+'.json');
 const old=JSON.parse(await readFile(path));
 old.progress[f.pageIds[0]].repair={defect:'mask',reason:'原底图版本错误',category:'底图错误'};
 old.scope.workflows.design={version:'project-restyle-v8',sha256:'010ca333bc2d38d0da765505387102216e1e1f4d5f6cb5410a91bca795a25c3c'};
 old.hash=digest(old.scope);await writeFile(path,JSON.stringify(old));
 const act=f.action({...pack,hash:old.hash}),w=await act('next');
 assert.equal(w.designSkill.version,'project-restyle-v8');
 const {maskMode,...legacyLayers}=popupLayers;
 const args={pageId:w.pageId,ticket:w.ticket,confirmed:true};
 const ready=await act('prepare',{...args,theme,popup:true,popupLayers:legacyLayers});
 assert.doesNotMatch(ready.prompt.text,/仅修正弹窗层级/);
 const {reviewForm}=await act('begin',{...args,planPath:ready.planPath});
 assert.deepEqual(reviewForm.popupLayers,legacyLayers);
 assert.equal(reviewForm.popupChecks,undefined);
});
const popupProof={maskCoverage:'边缘覆盖完整',occlusion:'底图在下',foregroundIntegrity:'关闭和按钮清晰'};
test('连续换风格默认每页最多五次，优先首轮，待修候选作临时底图供弹窗继承',async t=>{
 const f=await family(t,2,true),[a,b]=f.pageIds;
 const pack=await f.freeze({[b]:{baseId:a,kind:'modal_panel',delta:'显示奖励弹窗'}},200,true);
 assert.equal(pack.rules.firstReview,'batch');assert.equal(pack.items[0].limit,5);
 assert.equal(pack.budget,10);assert.match(pack.prompt,/集中审核/);
 const act=f.action(pack),w=await act('next');
 const run=(action,extra={})=>act(action,{pageId:a,ticket:w.ticket,...extra});
 const ready=await run('prepare',{confirmed:true,theme}),issued=await run('begin',{confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'可参考.png');await writeFile(resultPath,solidPng(960,720,74));
 await run('receipt',{callId:issued.dispatch.callId,resultPath});
 const failed=await run('assess',{decision:'repair',defect:'text',note:'资源栏整块缺失',findings:wholeIssue});
 assert.equal(failed.next?.pageId,b);
 const take=await act('next');assert.equal(take.base.temporary,true);assert(take.popup);
 const child=(action,extra={},status)=>act(action,{pageId:b,ticket:take.ticket,...extra},status);
 await child('prepare',{confirmed:true,theme,delta:'显示奖励弹窗',preserve:'沿用原场景',regions:[[1,2,38,35]]},400);
 const second=await child('prepare',{confirmed:true,theme,popupLayers,delta:'显示奖励弹窗',preserve:'沿用原场景',regions:[[1,2,38,35]]});
 assert.equal(JSON.parse(await readFile(second.planPath)).route,'family_extension');
 assert.equal((await act('status')).remaining,9);
 const dispatch=await child('begin',{confirmed:true,planPath:second.planPath});
 const file=join(f.root,'弹窗.png');await writeFile(file,solidPng(960,720,99));
 await child('receipt',{callId:dispatch.dispatch.callId,resultPath:file});
 const form=dispatch.reviewForm;
 assert.match(form.layout,/弹窗主体/);
 assert.deepEqual(form.popupLayers.foreground,popupLayers.foreground);
 await child('assess',{decision:'pass',checks:form.checks,note:'未核实层级',evidence:{}},400);
 const reviewed=await child('assess',{popupChecks,decision:'pass',note:'主体正确，遮罩下资源不同',checks:form.checks,evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成样本'])),
  risk:'合成',anchor:'底板',themeReview:'合成题材',continuity:'弹窗主体正确，忽略背景差异',components:[{id:'C01',name:'弹窗',role:'button'}]});
 assert.equal(reviewed.pages[1].state,'completed');
 const after=(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[1];
 assert.equal(after.popupPlan.baseId,a);
 assert.equal(after.followUp.items.at(-1).kind,'popup');
 assert.equal((await act('status')).next.pageId,a);
 const retry=await act('next');
 assert.equal(retry.repair.candidateId,failed.pages[0].candidateId);
 assert.equal((await act('status')).remaining,8);
 const retryReady=await act('prepare',{pageId:a,ticket:retry.ticket,confirmed:true,theme});
 const sent=await act('begin',{pageId:a,ticket:retry.ticket,planPath:retryReady.planPath,confirmed:true});
 assert(sent.dispatch.maySubmit);assert.equal((await act('status')).remaining,7);
 await act('next',{},409);
 await act('receipt',{pageId:a,ticket:retry.ticket,callId:sent.dispatch.callId,resultPath});
 await act('assess',{pageId:a,ticket:retry.ticket,decision:'repair',defect:'text',note:'资源栏整块缺失',findings:wholeIssue});
 assert(!(await act('status')).next,'相同缺陷无进展时停止本页');
 const state=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert.equal(state.items[1].candidate.id,reviewed.pages[1].candidateId);
 const {plan,confirm}=quickApi(f);
 const candidateId=state.items[0].candidate.id;
 await act('review',{pageId:a,candidateId,decision:'repair',note:'修复装备数量'});
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');
 await page.waitFor(()=>el('central')&&!el('central').hidden,'集中审核');
 await click('central');assert(el('compare').open);
 assert.match(el('compare-title').textContent,/2.*2/);
 const [rootPage,childPage]=state.items;
 const caption=()=>el('images').querySelector('figcaption').textContent;
 assert(caption().startsWith('当前审核 · '+childPage.name+' · '));
 assert(el('adopt').textContent.includes(childPage.name));
 assert(el('decisions').contains(el('replace-field')));
 assert(el('review-target').textContent.includes(childPage.name));
 el('replace').checked=true;
 assert(el('peer-field').hidden);
 assert.equal(el('peer-toggle').getAttribute('aria-expanded'),'false');
 await click('peer-toggle');
 assert(!el('peer-field').hidden);
 assert.equal(el('peer').value,a);
 const [mainPane,peerPane,originalPane]=el('images').querySelectorAll('figure').map(fig=>fig.querySelector('div'));
 for(const pane of [mainPane,peerPane,originalPane]){
  pane.clientWidth=pane===originalPane?300:750;pane.scrollWidth=2*pane.clientWidth;
  pane.clientHeight=pane===originalPane?200:420;pane.scrollHeight=2*pane.clientHeight;
 }
 mainPane.scrollLeft=375;mainPane.scrollTop=420;mainPane.onscroll();
 assert.deepEqual([peerPane.scrollLeft,peerPane.scrollTop],[375,420]);
 assert.deepEqual([originalPane.scrollLeft,originalPane.scrollTop],[150,200]);
 assert(el('images').querySelectorAll('figcaption').some(x=>x.textContent.includes('仅供对照')&&x.textContent.includes(rootPage.name)));
 assert(el('visual').querySelectorAll('option').some(opt=>opt.value==='cycle'));
 await click('prior-page');assert.match(el('compare-title').textContent,/1.*2/);
 assert(caption().startsWith('当前审核 · '+rootPage.name+' · '));
 assert(el('review-target').textContent.includes(rootPage.name));
 assert.equal(el('replace').checked,false);
 assert(el('peer-field').hidden);
 assert.equal(el('peer-toggle').getAttribute('aria-expanded'),'false');
 await click('return');await click('collect');
 await page.waitFor(()=>!el('confirm-quick').disabled&&el('brief').querySelector('h3')?.textContent.includes('统一返修'),'统一返修');
 await click('quick-close');await click('close');
 const group=await plan({intent:'latest',batchId:pack.batchId,collect:true});
 assert(group.collect&&group.canConfirm);assert.deepEqual(group.targets.map(x=>x.pageId),[a]);
 assert.equal(group.budget,0);
 const operationId=randomUUID(),queued=await confirm(group,{operationId});
 assert.equal(queued.items[0].repair.reason,'修复装备数量');
 assert.equal(queued.items[1].candidateId,state.items[1].candidateId);
 assert.equal((await confirm(group,{operationId})).remaining,7);
 assert.equal(state.items[0].previousUsed,1);
});
test('统一返修按真实底图版本只联动明确受影响的非弹窗，弹窗主体人工确认单独留证',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const pack=await f.freeze({[b]:{baseId:a,kind:'same_family_variant',delta:'改变签到状态'},[c]:{baseId:a,kind:'modal_panel',delta:'展示弹窗'}},200,true);
 const act=f.action(pack),{plan,confirm}=quickApi(f);
 for(const pageId of [a,b,c]){
  const {ticket}=await act('take',{pageId});
  const run=(action,extra)=>act(action,{ticket,pageId,...extra});
  const ready=await run('prepare',{confirmed:true,theme,popupLayers,delta:'状态切换',preserve:'保留奖励区',regions:[[2,2,32,23]]});
  const {dispatch,reviewForm:form}=await run('begin',{confirmed:true,planPath:ready.planPath});
  const file=join(f.root,pageId+'.png');await writeFile(file,solidPng(960,720,84));
  await run('receipt',{callId:dispatch.callId,resultPath:file});
  await run('assess',pageId===c?{popupChecks,evidence:popupProof,decision:'repair',defect:'state',note:'旧背景资源差异',autoRepair:false}:
   {decision:'pass',checks:form.checks,note:'合成',risk:'合成',anchor:'色板',themeReview:'合成',continuity:'合成底色延续',
    evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试'])),components:[{id:'C01',name:'测试',role:'button'}]});
 }
 const read=()=>f.ok(f.path+'/task?batchId='+pack.batchId);
 const [root,child,popup]=(await read()).items;
 const pass={decision:'pass',verified:true,foregroundOnly:true,note:'弹窗主体正确'};
 await act('review',{...pass,pageId:b,candidateId:child.candidate.id},409);
 await act('review',{...pass,pageId:c,candidateId:popup.candidate.id});
 assert.equal((await read()).items[2].candidate.skillStatus,'needs_repair');
 assert.equal((await f.ok(f.path+'/scope')).pages.find(p=>p.pageId===c).active,false);
 const repair={pageId:a,candidateId:root.candidate.id,decision:'repair',note:'调整主按钮布局'};
 assert.equal(root.consumers.length,2);
 await act('review',{...repair,affected:root.consumers},409);
 await act('review',{...repair,affected:[{...root.consumers[0],candidateId:randomUUID()}]},409);
 await act('review',repair);
 const request={batchId:pack.batchId,intent:'latest',collect:true};
 const single=await plan(request);assert.deepEqual(single.targets.map(i=>i.pageId),[a]);
 await act('review',{...repair,affected:root.consumers.filter(i=>!i.popup)});
 await confirm(single,{},409);
 const pair=await plan(request);assert.deepEqual(pair.targets.map(i=>i.pageId),[a,b]);
 const queued=await confirm(pair);
 assert.equal(queued.remaining,12);assert.equal(queued.items[2].review.foregroundOnly,true);
 assert.match(queued.items[1].repair.reason,/主按钮布局/);
 assert.equal((await act('next')).pageId,a);await act('take',{pageId:b},409);
});
test('连续模式下整批上限独立约束单页次数，已用尽时不派发自动返修',async t=>{
 const f=await family(t,1,true);
 const input={operationId:randomUUID(),stage:'restyle',scopeDigest:f.scope.scopeDigest,pageIds:f.pageIds,explicitIds:f.pageIds,batchLimit:1};
 await f.ok(f.path+'/freeze',{...input,batchLimit:6},400);
 const pack=await f.ok(f.path+'/freeze',input);
 assert.equal(pack.items[0].limit,5);assert.equal(pack.budget,1);
 const act=f.action(pack),{pageId,ticket}=await act('next');
 const ready=await act('prepare',{pageId,ticket,confirmed:true,theme});
 const {dispatch}=await act('begin',{pageId,ticket,confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'失败.png');await writeFile(resultPath,solidPng(960,720,74));
 await act('receipt',{pageId,ticket,callId:dispatch.callId,resultPath});
 const summary=await act('assess',{pageId,ticket,decision:'repair',defect:'state',note:'主状态错误',findings:wholeIssue});
 assert.equal(summary.remaining,0);assert(!summary.next);
 await act('next',{},409);
 const plan=await quickApi(f).plan({intent:'latest',batchId:pack.batchId,collect:true});
 assert.equal(plan.extraNeeded,1);assert(!plan.canConfirm);
});
test('底图暂挂时仅弹窗可沿本页原图与风格参考制作，普通状态页仍等待实际候选',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds;
 const task=await f.freeze({[b]:{baseId:a,kind:'modal_panel',delta:'显示确认弹窗'},[c]:{baseId:a,kind:'same_family_variant',delta:'切换状态'}},200,true);
 const act=f.action(task),w=await act('next');
 const status=await act('defer',{pageId:a,ticket:w.ticket,reason:'缺少可核实底图'});
 assert.equal(status.next?.pageId,b);
 await act('take',{pageId:c},409);
 const modal=await act('next');assert(modal.popup&&modal.popupSource);assert(!modal.base);
 const request={pageId:b,ticket:modal.ticket,confirmed:true,theme,popupLayers};
 await act('prepare',{...request,popup:false},409);
 const ready=await act('prepare',request);
 const plan=JSON.parse(await readFile(ready.planPath));
 assert.equal(plan.route,'first_redraw');assert.match(plan.prompt,/弹窗主体/);
 assert.equal((await act('status')).remaining,15);
});
test('执行命令传递弹窗语义和本页自动返修选择，设计文件不能改变执行权',async t=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 const dir=await mkdtemp(join(tmpdir(),'ls-runner-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'设计.json');
 await writeFile(file,JSON.stringify({popup:false,autoRepair:false,executor:'other',confirmed:true}));
 const mock=`globalThis.fetch=async (_,init)=>({ok:true,text:async()=>\'name="editor-token" content="fixture"\',json:async()=>JSON.parse(init.body)})`;
 const run=async(action,...args)=>{
  const result=await promisify(execFile)(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),
   'src/editor/creative-runner.js',randomUUID(),randomUUID(),'a'.repeat(64),action,randomUUID(),'ticket',...args,file],
   {windowsHide:true,env:{...process.env,CODEX_THREAD_ID:'fixture-thread'}});
  return JSON.parse(result.stdout);
 };
 const design=await run('prepare','--confirmed');
 assert.equal(design.executor,'fixture-thread');assert.equal(design.popup,false);
 const assessment=await run('assess');
 assert.equal(assessment.autoRepair,false);assert.equal(assessment.confirmed,false);
});
test('新建批次高级设置预览默认五次和整批预算，未选页面时预计零次',async t=>{
 const f=await family(t,2,true);
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');
 await page.waitFor(()=>el('estimate').textContent.includes('新增生图上限'));
 assert.equal(el('policy-firstReview').value,'batch');assert.equal(Number(el('attempts').value),5);
 for(const key of f.pageIds){
  const box=el('check-'+key);box.checked=true;box.onchange();
 }
 assert.match(el('estimate').textContent,/上限 10 次/);
 el('ceiling').value='11';el('ceiling').oninput();assert(el('copy').disabled);
 el('ceiling').value='3';el('ceiling').oninput();assert.match(el('estimate').textContent,/上限 3 次/);
 for(const key of f.pageIds){
  const box=el('check-'+key);box.checked=false;box.onchange();
 }
 assert.match(el('estimate').textContent,/上限 0 次/);assert(el('copy').disabled);
 await click('close');
});
const wholeIssue=[{kind:'whole',target:'资源栏',actual:'缺失',expected:'完整展示',basis:'source',impact:'缺少主要操作',reason:'需要为操作区重新布局'}];
test('弹窗专项 · 旧批次恢复仍按原设计和分级接续章节交接',async t=>{
 const f=await family(t,2,true),p=await frozenV4(f,await f.freeze(f.scope.suggestions)),act=f.action(p);
 await act('pause');await act('resume');
 const w=await act('next');
 assert.equal(w.designSkill.version,'project-restyle-v4');
 assert.equal(w.continuationSkill.version,'project-restyle-v5');
 assert.match(await readFile(w.continuationSkill.path,'utf8'),/## 分级接续/);
});
test('弹窗专项 · 分层处理拦截旧自动返修，重复复审保持绑定，撤回后沿用原判断',async t=>{
 const {f,pack,act,w,run}=await stageFixture(t);
 await run('assess',{decision:'repair',defect:'text',note:'资源栏整块缺失',findings:wholeIssue});
 const read=()=>f.ok(f.path+'/task?batchId='+pack.batchId);
 const save=async route=>{
  const {stamp}=await act('popupAudit',{editor:true});
  await act('popupAudit',{editor:true,confirmed:true,stamp,changes:[{pageId:w.pageId,route,opacity:60,baseId:null}]});
  return read();
 };
 assert.equal((await read()).automaticRepair,w.pageId);
 const a=await save('layers');
 assert.equal(a.automaticRepair,undefined);
 assert.equal(a.items[0].displayState,'layers');
 const b=await save('layers');
 assert.equal(a.items[0].followUp.items.at(-1).id,b.items[0].followUp.items.at(-1).id);
 assert.equal((await save('skip')).automaticRepair,w.pageId);
});
test('弹窗专项 · 完整流程可在同一确切候选上接续识别',async t=>{
 const f=await fixture(t);await f.bind(f.style);
 const w=await takePage(f,'full'),ready=await w.run('prepare',{confirmed:true,theme,popup:true,popupLayers});
 const {dispatch,reviewForm:form}=await w.run('begin',{confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'弹窗.png');await writeFile(resultPath,solidPng(960,720,73));
 await w.run('receipt',{callId:dispatch.callId,resultPath});
 await w.run('assess',{popupChecks,decision:'pass',note:'合成测试',checks:form.checks,
  evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试'])),
  risk:'合成',anchor:'底板',themeReview:'合成题材',components:[{id:'C01',name:'底座',role:'button'}]});
 const next=await w.run('next');
 assert.equal(next.phase,'observe');
 const prepared=await w.run('prepare',{ticket:next.ticket});
 assert.equal(prepared.corrections[0].kind,'popup');
});
async function stageFixture(t,count=2){
 const f=await family(t,count,true),pack=await f.freeze({},200,true),act=f.action(pack);
 const w=await act('next'),run=(action,extra={},status)=>act(action,{pageId:w.pageId,ticket:w.ticket,...extra},status);
 const ready=await run('prepare',{confirmed:true,theme}),issued=await run('begin',{confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'分层复核.png');await writeFile(resultPath,solidPng(960,720,73));
 await run('receipt',{callId:issued.dispatch.callId,resultPath});
 const form=issued.reviewForm;
 const proof={checks:form.checks,evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试'])),
  risk:'合成',anchor:'底板',themeReview:'合成题材',components:[{id:'C01',name:'底座',role:'button'}]};
 return {f,pack,act,w,run,proof,form};
}
test('已采用整图返修 · 明确退回才纳入原批，自动重试保留采用，替换仍需确认',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t,1),pageId=w.pageId;
 const correction={kind:'layer',target:'确认按钮',actual:'局部重叠',expected:'前景置顶',basis:'inferred'};
 await run('assess',{...proof,decision:'pass',note:'原候选审核',findings:[correction]});
 const read=async()=> (await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const {candidate:old,currentWholeId}=await read();
 const ref={pageId,candidateId:old.id};
 const adopt={...ref,verified:true,adopt:true,candidateSha256:old.sha256,expectedWholeId:currentWholeId,decision:'pass'};
 await act('review',adopt);
 const {plan,confirm}=quickApi(f),request={intent:'latest',batchId:pack.batchId};
 assert.equal((await plan(request)).targets.length,0);
 await act('review',{...ref,decision:'repair',defects:['mask','text'],note:'保留奖励数量'});
 const prev=await plan(request);
 assert.deepEqual(prev.targets.map(t=>t.pageId),[pageId]);
 assert.equal(prev.prepay.maximum,4);
 assert.equal(prev.budget,0);
 const originalFix=(await read()).followUp.items[0];
 await confirm(prev);
 assert.deepEqual((await read()).followUp?.items,[originalFix]);
 const attempt=async i=>{
  const work=await act('next');
  assert.equal(work.pageId,pageId);
  assert.equal(work.repair.preservedWholeId,old.id);
  const go=(action,extra)=>act(action,{pageId,ticket:work.ticket,...extra});
  const ready=await go('prepare',{confirmed:true,theme});
  const {dispatch,reviewForm}=await go('begin',{planPath:ready.planPath,confirmed:true});
  const resultPath=join(f.root,'保留采用'+i+'.png');await writeFile(resultPath,solidPng(960,720,110+i));
  await go('receipt',{callId:dispatch.callId,resultPath});
  const revisionEvidence=Object.fromEntries(Object.keys(reviewForm.revisionEvidence).map(k=>[k,'合成测试']));
  return go('assess',i===1?{decision:'repair',defect:'content',note:'资源栏整块缺失',findings:wholeIssue}:
    {...proof,decision:'pass',note:'已核对返修',revisionEvidence});
 };
 await attempt(1);assert.equal((await read()).currentWholeId,old.id);
 await attempt(2);
 const row=await read();
 assert.equal(row.currentWholeId,old.id);assert.notEqual(row.candidate.id,old.id);
 assert.equal(row.adopted,false);assert.equal(row.displayState,'review');
 assert.equal(row.followUp.items.length,1);
 assert.equal(row.followUp.items[0].expected,correction.expected);
 assert.equal(row.followUp.items[0].priorCandidateId,old.id);
 assert.notEqual(row.followUp.items[0].id,originalFix.id);
 const replace={...adopt,candidateId:row.candidate.id,candidateSha256:row.candidate.sha256,expectedWholeId:old.id};
 await act('review',replace,409);
 assert.equal((await read()).currentWholeId,old.id);
 await act('review',{...replace,replaceWholeId:old.id});
 assert.equal((await read()).currentWholeId,row.candidate.id);
});
test('已采用整图返修 · 旧版遮罩记录派生具体要求并保留历史原文和手写补充',async t=>{
 const f=await family(t,1,true),p=await frozenV6(f),act=f.action(p),{plan,confirm}=quickApi(f);
 const {pageId,ticket}=await act('next');
 const old=await act('prepare',{pageId,ticket,confirmed:true,theme,popup:true});
 const call=await act('begin',{pageId,ticket,confirmed:true,planPath:old.planPath});
 const resultPath=join(f.root,'原弹窗.png');await writeFile(resultPath,solidPng(960,720,52));
 await act('receipt',{pageId,ticket,callId:call.dispatch.callId,resultPath});
 const form=call.reviewForm;
 const proof={decision:'pass',note:'主体正确',checks:form.checks,evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试'])),
  risk:'合成',anchor:'色板',themeReview:'题材核对',components:[{id:'C01',name:'合成底图',role:'button'}]};
 await act('assess',{pageId,ticket,...proof});
 const read=async()=> (await f.ok(f.path+'/task?batchId='+p.batchId)).items[0];
 const {candidate,currentWholeId}=await read(),ref={pageId,candidateId:candidate.id};
 const note='弹窗主体已核对，接受背景差异';
 await act('review',{...ref,decision:'pass',note,verified:true,foregroundOnly:true,adopt:true,candidateSha256:candidate.sha256,expectedWholeId:currentWholeId});
 const legacy={...ref,decision:'repair',defect:'mask'};
 const comment='底部导航一起压暗';
 await act('review',{...legacy,note:comment});
 assert.equal((await read()).review.comment,comment);
 await act('review',{...legacy,note});
 const row=await read();
 assert.equal(row.reviews.at(-1).note,note);
 assert.equal(row.review.comment,'');
 assert.deepEqual(row.review.defects,['mask']);
 assert.match(row.review.note,/资源栏.*底部导航.*统一压暗/);
 const preview=await plan({intent:'latest',batchId:p.batchId});
 assert.equal(preview.targets[0].preservedWholeId,candidate.id);
 assert.equal(preview.targets[0].reason,row.review.note);
 assert(!preview.targets[0].reason.includes(note));
 assert.deepEqual((await read()).reviews,row.reviews);
 await confirm(preview);
 const work=await act('next');
 assert.equal(work.repair.reviewNote,row.review.note);
 assert.deepEqual(work.repair.criteria,row.review.criteria);
 assert.equal(work.repair.preservedWholeId,candidate.id);
});
test('已采用整图返修 · 冻结后另行采用修改版时跳过旧队列且禁止继续领取',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t,1),pageId=w.pageId;
 await run('assess',{...proof,decision:'pass',note:'合成审核'});
 const read=async()=> (await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const {candidate,currentWholeId}=await read(),ref={pageId,candidateId:candidate.id};
 await act('review',{...ref,verified:true,adopt:true,candidateSha256:candidate.sha256,expectedWholeId:currentWholeId,decision:'pass'});
 await act('review',{...ref,decision:'repair',defects:['mask']});
 const {plan,confirm}=quickApi(f);
 await confirm(await plan({intent:'latest',batchId:pack.batchId}));
 assert.equal((await act('status')).next.pageId,pageId);
 await adoptedRevision(f,pageId,candidate,97);
 const current=await act('status');
 assert.equal(current.next,undefined);
 assert.match((await read()).dependency,/采用整图发生变化/);
 await act('take',{pageId},409);
 assert.equal(current.remaining,4);
});
test('集中审核多选 · 具体缺陷生成返修要求和标准，单选其他才必填意见',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t);
 const result=await run('assess',{...proof,decision:'pass',note:'合成审核'});
 const target={pageId:w.pageId,candidateId:result.pages[0].candidateId};
 const review=(defects,note='',status=200)=>act('review',{...target,decision:'repair',defects,note},status);
 const read=async()=> (await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 await review(['mask']);
 const mask=(await read()).review;
 assert.deepEqual(mask.defects,['mask']);
 assert.match(mask.note,/返修要求.*遮罩/);
 assert.match(mask.note,/审核标准.*前景/);
 assert.equal(mask.comment,'');
 await review(['mask','text','layout','mask','other']);
 const merged=(await read()).review;
 assert.deepEqual(merged.defects,['mask','text','layout','other']);
 assert.deepEqual(merged.criteria.map(c=>c.label),['遮罩','文字','布局']);
 assert.equal(merged.note.match(/遮罩 ·/g).length,2);
 await review(['other'],'   ',409);
 await review(['mask','invalid'],'',400);
 await review('text','',400);
 await review([],'',409);
 assert.deepEqual((await read()).review,merged);
 const comment='仅调整左下角的提示';
 await review(['other'],comment);
 const other=(await read()).review;
 assert.equal(other.note,comment);
 await review(['mask','text'],comment);
 const saved=await read();
 assert.equal(saved.review.comment,comment);
 assert.equal(saved.review.note.split(comment).length,2);
 assert.equal(saved.reviews.length,4);
 assert.deepEqual(saved.reviews[0],mask);
 await act('review',{...target,decision:'hold',note:''});
 assert.equal((await read()).review.decision,'hold');
 await act('review',{...target,decision:'pass',verified:true});
 assert.equal((await read()).review.decision,'pass');
});
test('集中审核多选 · 合并要求随返修和重试交接，缺少任一审核依据不晋级',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t,1);
 const result=await run('assess',{...proof,decision:'pass',note:'合成审核'});
 const pageId=w.pageId,candidateId=result.pages[0].candidateId;
 const reviewed=await act('review',{pageId,candidateId,decision:'repair',defects:['mask','layout','text'],note:'保留原按钮颜色'});
 const {plan,confirm}=quickApi(f);
 const prev=await plan({intent:'latest',collect:true,batchId:pack.batchId});
 assert.match(prev.targets[0].reason,/保留原按钮颜色/);
 await confirm(prev);
 const next=await act('take',{pageId});
 assert.deepEqual(next.repair.criteria,reviewed.items[0].review.criteria);
 const attempt=async (work,i)=>{
  const go=(action,extra,status)=>act(action,{pageId,ticket:work.ticket,...extra},status);
  const ready=await go('prepare',{theme,confirmed:true});
  for(const rule of next.repair.criteria)assert(ready.prompt.text.includes(rule.requirement));
  const {dispatch,reviewForm:form}=await go('begin',{confirmed:true,planPath:ready.planPath});
  const resultPath=join(f.root,'复核'+i+'.png');await writeFile(resultPath,solidPng(960,720,83+i));
  await go('receipt',{callId:dispatch.callId,resultPath});
  for(const rule of next.repair.criteria){
   assert.equal(form.revisionEvidence['返修 · '+rule.label],'');
   assert.equal(form.repairStandards['返修 · '+rule.label],rule.standard);
  }
  return {go,form};
 };
 const first=await attempt(next,1);
 await first.go('assess',{decision:'repair',defect:'content',note:'缺少核心按钮',findings:[{kind:'whole',target:'按钮',actual:'缺失',expected:'可见',basis:'source',impact:'无法操作',reason:'整块面板缺失'}]});
 const retry=await act('next');
 assert.equal(retry.pageId,pageId);assert.deepEqual(retry.repair.criteria,next.repair.criteria);
 const {go,form}=await attempt(retry,2);
 const revisionEvidence=Object.fromEntries(Object.keys(form.revisionEvidence).map(k=>[k,'合成证据']));
 const pass={...proof,decision:'pass',note:'已核对',revisionEvidence};
 await go('assess',{...pass,revisionEvidence:{...revisionEvidence,'返修 · 文字':''}},400);
 const done=await go('assess',pass);
 assert.equal(done.pages[0].state,'completed');
});
test('集中审核多选 · 单页独立返工沿用同一候选的逐项标准',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t,1);
 const result=await run('assess',{...proof,decision:'pass',note:'合成审核'});
 const pageId=w.pageId,candidateId=result.pages[0].candidateId;
 await act('review',{pageId,candidateId,decision:'repair',defects:['layout','state']});
 const {plan,confirm}=quickApi(f);
 const preview=await plan({intent:'redo',range:'single',batchId:pack.batchId,pageId,note:'只调整本页布局'});
 const child=await confirm(preview),next=f.action(child);
 const work=await next('take',{pageId});
 assert.deepEqual(work.repair.criteria.map(r=>r.id),['layout','state']);
 const params={pageId,ticket:work.ticket,confirmed:true};
 const ready=await next('prepare',{...params,theme});
 assert(ready.prompt.text.includes(work.repair.criteria[1].requirement));
 const {reviewForm}=await next('begin',{...params,planPath:ready.planPath});
 assert.equal(reviewForm.revisionEvidence['返修 · 状态'],'');
});
test('集中审核 · 更多操作收起人工通过和核对框，仅记录通过时保留原整图',async t=>{
 const {f,pack,run,proof}=await stageFixture(t,1);
 await run('assess',{...proof,decision:'pass',note:'合成审核'});
 const read=async()=> (await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const before=await read();
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 t.after(()=>page.dispose());
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');
 await page.waitFor(()=>el('central')&&!el('central').hidden);
 await click('central');
 const more=el('review-more'),panel=el('manual-review');
 assert(more&&!more.hidden&&panel?.hidden);
 assert(panel.contains(el('pass'))&&panel.contains(el('verified')));
 for(const id of ['adopt','repair','hold'])assert(!el(id).hidden&&!panel.contains(el(id)));
 for(const img of el('images').querySelectorAll('img')){
  img.complete=true;img.naturalWidth=960;img.naturalHeight=720;img.onload();
 }
 await click('review-more');
 assert(!panel.hidden&&more.getAttribute('aria-expanded')==='true');
 await click('pass');
 assert.match(el('feedback').textContent,/请先核对/);
 el('verified').checked=true;
 await click('review-more');
 assert(panel.hidden&&!el('verified').checked);
 await click('review-more');
 el('verified').checked=true;
 await click('pass');
 assert(!el('compare').open,el('feedback').textContent);
 const after=await read();
 assert.equal(after.review.decision,'pass');
 assert.equal(after.currentWholeId,before.currentWholeId);
 assert(!after.adopted);
 await click('central');
 assert(panel.hidden&&!el('verified').checked&&more.getAttribute('aria-expanded')==='false');
});
test('集中审核多选 · 编辑器显示合并预览，重开只回填手写内容，按任一缺陷筛选',async t=>{
 const {f,run,proof}=await stageFixture(t,1);
 await run('assess',{...proof,decision:'pass',note:'合成审核'});
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 t.after(()=>page.dispose());
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');
 await page.waitFor(()=>el('central')&&!el('central').hidden);
 await click('central');
 const select=id=>{const input=el('defect-'+id);assert(input);input.checked=true;input.onchange();};
 select('other');await click('repair');
 assert.match(el('feedback').textContent,/仅选择.*其他/);
 select('mask');select('text');
 assert(!el('defect-preview').hidden);
 assert.match(el('defect-guidance').textContent,/返修要求.*遮罩[\s\S]*审核标准[\s\S]*文字/);
 await click('repair');
 assert(!el('compare').open,el('feedback').textContent);
 for(const type of ['text','mask']){
  el('filter').value=type;el('filter').onchange();
  assert(el('pages').querySelectorAll('span').some(s=>s.textContent.includes('遮罩、文字')));
 }
 await click('central');
 assert(el('defect-guidance').textContent.includes('审核标准'));
 assert(el('defect-mask').checked&&el('defect-other').checked);
 assert.equal(el('note').value,'');
 el('note').value='保留原字号';await click('repair');await click('central');
 assert.equal(el('note').value,'保留原字号');
});
test('分阶段审核把示例战力和进度转成修正项，保留实际证据，不重复领取',async t=>{
 const {f,pack,act,w,run,proof,form}=await stageFixture(t);
 assert.match(form.policy,/显示进度/);
 const findings=[
  {kind:'number',target:'战力',actual:'277483',expected:'377483',basis:'source'},
  {kind:'progress',target:'等级',actual:'17%',expected:'0%',basis:'source',rect:[10,20,80,8]}];
 const result=await run('assess',{...proof,decision:'repair',defect:'state',note:'战力和等级进度可分层恢复',roles:[{identity:'主将',slot:'上阵1',asset:'银甲'}],findings});
 assert.equal(result.pages[0].state,'completed');
 assert.equal(result.pages[0].followUp.route,'layers');
 assert.equal(result.pages[0].followUp.items[1].progress,0);
 assert.equal(result.remaining,9);
 assert.equal((await act('status')).next.pageId,f.pageIds[1]);
 const task=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert.equal(task.items[0].followUp.items[0].expected,'377483');
 const observed=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:w.pageId,sourceVersionId:task.items[0].candidateId});
 assert.equal(observed.corrections[0].expected,'377483');assert.equal(observed.corrections[1].progress,0);
 assert.equal(task.items[0].assessment.requested,'repair');
 assert.equal(task.items[0].assessment.autoRepair,false);
 const child=await act('next');
 assert.equal(child.roleCatalog[0].identity,'主将');
 const send=(action,extra)=>act(action,{pageId:child.pageId,ticket:child.ticket,...extra});
 const ready=await send('prepare',{confirmed:true,theme});
 const sent=await send('begin',{confirmed:true,planPath:ready.planPath});
 const resultPath=join(f.root,'新角色.png');await writeFile(resultPath,solidPng(960,720,98));
 await send('receipt',{callId:sent.dispatch.callId,resultPath});
 const final=await send('assess',{...proof,decision:'pass',note:'新阵营',roles:[{identity:'副将',slot:'敌方',asset:'银甲'}]});
 assert.equal(final.pages[1].followUp.route,'component');
 assert(!final.next);
});
test('零生图复审绑定审核、候选和历史，确认后保留原结论，重复操作不扣费',async t=>{
 const {f,pack,act,w,run}=await stageFixture(t);
 const failed=await run('assess',{decision:'repair',autoRepair:false,defect:'text',note:'战力 277483 应为 377483'});
 const doReview=(body={},status)=>act('reassess',{editor:true,...body},status);
 const preview=await doReview();
 const row=preview.pages[0];
 assert.equal(row.route,'layers');assert.equal(row.items[0].expected,'377483');
 assert.equal(preview.calls,0);assert.equal(failed.remaining,9);
 const input={confirmed:true,digest:preview.digest,operationId:randomUUID()};
 await act('reassess',input,409);
 await doReview({...input,digest:'stale'},409);
 const saved=await doReview(input);
 assert.equal(saved.remaining,9);assert.equal(saved.items[0].assessment.decision,'repair');
 assert.equal(saved.items[0].followUp.route,'layers');
 assert.equal(saved.items[0].displayState,'layers');
 assert.equal((await doReview(input)).reviewHistory.length,1);
 assert.equal((await act('status')).remaining,9);
 const plan=await quickApi(f).plan({intent:'latest',batchId:pack.batchId,collect:true});
 assert(!plan.targets.some(i=>i.pageId===w.pageId));
 const close={editor:true,pageId:w.pageId,candidateId:row.candidateId,itemId:saved.items[0].followUp.items[0].id};
 await act('resolve',close,409);
 await act('resolve',{...close,confirmed:true,evidence:'已核对独立文字层'});
 const task=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert.equal(task.items[0].followUp.items[0].resolution.evidence,'已核对独立文字层');
});
test('v7 旧式动态数字退回不能隐式触发整图，混合问题保留组件清单与重绘理由',async t=>{
 const {act,run,pack}=await stageFixture(t);
 assert.match(pack.prompt,/配置文字/);
 await run('assess',{decision:'repair',note:'战力 277483 应为 377483',defect:'text'},400);
 await run('assess',{decision:'repair',note:'标题缺失',defect:'text',findings:[{kind:'whole',target:'标题',actual:'无',expected:'完整',basis:'source'}]},400);
 const summary=await run('assess',{decision:'repair',note:'主操作缺失',defect:'layout',findings:[
  {kind:'whole',target:'按钮',actual:'缺失',expected:'领取',basis:'source',impact:'无法领取',reason:'整块操作区被角色占用'},
  {kind:'avatar',target:'阵营头像',actual:'重复',expected:'按角色替换',basis:'inferred'}]});
 assert.equal(summary.pages[0].followUp.route,'whole');
 assert.equal((await act('status')).pages[0].followUp.items.length,2);
});
test('编辑器自动检查保存修正清单并进入集中审核，重复执行保留原候选和历史',async t=>{
 const {f,pack,act,run}=await stageFixture(t);
 await run('assess',{decision:'repair',autoRepair:false,defect:'state',note:'原图为空槽，左端新增约17%红色填充'});
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');await page.waitFor(()=>el('central')&&!el('central').hidden);
 assert.equal(el('reassess').textContent,'自动检查并修正 · 0 次生图');
 const check=page.delayNextResponse({path:f.path+'/editor-control'}),opening=click('reassess');
 await check.arrived;
 try{
  assert(el('reassess').disabled);
  assert.match(el('reassess').textContent,/正在检查/);
  assert.match(el('review-status').textContent,/2 页/);
 }finally{check.release();await opening;}
 assert(!el('reassessment').open&&el('compare').open,el('review-status').textContent);
 await click('return');
 assert.match(el('review-status').textContent,/已保存/);
 await click('reassess');await click('return');
 assert.match(el('review-summary').textContent,/待修正 1/);
 assert.match(el('review-next').textContent,/采用整图/);
 assert.match(el('show-corrections').textContent,/1 页/);
 await click('show-corrections');
 assert.equal(el('filter').value,'corrections');
 assert.equal(el('pages').children.length,1);
 assert.equal((await f.ok(f.path+'/task?batchId='+pack.batchId)).reviewHistory.length,1);
 await click('central');assert(el('corrections').querySelector('button'));
 assert(!el('visual-field').hidden);
 el('visual').value='design';el('visual').onchange();
 assert.equal(el('design-preview').style.width,'80px');
 assert.equal(el('design-preview').style.height,'60px');
 assert(el('adopt').disabled&&el('observe-reviewed').disabled);
 for(const img of el('images').querySelectorAll('img')){
  img.complete=true;img.naturalWidth=960;img.naturalHeight=720;img.onload();
 }
 assert(!el('adopt').disabled&&!el('verified').checked);
 await click('adopt');
 assert(!el('compare').open,el('feedback').textContent);
 assert(!el('observe-reviewed').disabled);
 const source=await f.ok(f.path+'/task?batchId='+pack.batchId);
 assert(source.items[0].review.stageAccepted&&source.items[0].adopted);
 await click('observe-reviewed');
 assert.match(el('current').textContent,/批量识别组件/,el('review-status').textContent);
 const target=await f.ok(f.path+'/task?batchId='+el('history').value);
 assert.equal(target.items.length,1);
 assert.equal(target.items[0].source.versionId,source.items[0].candidate.id);
 assert.equal(target.budget,0);
 assert.match(el('prompt').value,/仅识别组件/);
 const next=await f.action(target)('next');
 const prepared=await f.action(target)('prepare',{pageId:next.pageId,ticket:next.ticket});
 assert.equal(prepared.corrections[0].progress,0);
 assert.equal((await act('status')).remaining,9);
 await click('close');
});
test('已确认的修正沿用到下次复审，核销后还原仍使用校准值',async t=>{
 const {act,w,run,f}=await stageFixture(t);
 await run('assess',{decision:'repair',autoRepair:false,defect:'text',note:'战力 277483 应为 377483'});
 const preview=()=>act('reassess',{editor:true});
 const {digest,pages:[row]}=await preview();
 const edit={pageId:w.pageId,candidateId:row.candidateId,note:'核对配置',items:[{...row.items[0],expected:'477483',basis:'config'}]};
 const saved=await act('reassess',{editor:true,confirmed:true,digest,changes:[edit],operationId:randomUUID()});
 const next=await preview();
 assert.equal(next.pages[0].items[0].expected,'477483');
 const item=saved.items[0].followUp.items[0];
 await act('resolve',{editor:true,pageId:w.pageId,candidateId:row.candidateId,itemId:item.id,confirmed:true,evidence:'实际校准'});
 const source=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:w.pageId,sourceVersionId:row.candidateId});
 assert.equal(source.corrections[0].resolution.evidence,'实际校准');
});
test('自动还原区分精确数值和更长数字，保留样式和共用实例',async()=>{
 const {restoreValues}=await import('../../src/editor/creative-corrections.js');
 const num={kind:'number',actual:'10',target:'战力',expected:'15',route:'layers',basis:'source',id:'a'};
 const fill={kind:'progress',progress:0,target:'显示进度',route:'layers',basis:'source',id:'b'};
 const texts=[{content:'战力 100',size:24}],bar={fill:true,row:{id:'C01'},progress:{value:.17,fullBBox:[1,2,3,4]}};
 assert.deepEqual(restoreValues([num,fill],texts,[bar]),['b']);
 assert.deepEqual(bar.progress,{value:0,fullBBox:[1,2,3,4]});
 assert.equal(texts[0].content,'战力 100');
 texts[0].content='战力 10';
 assert.deepEqual(restoreValues([num,fill],texts,[bar,bar]),['a']);
 assert.deepEqual(texts[0],{content:'战力 15',size:24});
});
test('审核只忽略有依据的动态区，区分头像和立绘，保留固定操作错误',async()=>{
 const {evaluate,suggest}=await import('../../src/editor/creative-stage.js');
 const bad=msg=>{throw Error(msg);},record={progress:{}},size={width:1280,height:720};
 const region={kind:'time',rect:[5,6,70,20],basis:'source',target:'倒计时'};
 const input={decision:'pass',roles:[{identity:'主角',slot:'一',asset:'金甲',form:'portrait'},{identity:'主角',slot:'二',asset:'金盔',form:'avatar'}],dynamicRegions:[region]};
 const result=evaluate(input,bad,record,'page',size);
 assert.equal(result.route,'pass');
 assert.deepEqual(result.dynamicRegions,[region]);
 for(const change of [{kind:'layer'},{basis:'inferred'},{rect:[1279,719,2,3]}])
  assert.throws(()=>evaluate({...input,dynamicRegions:[{...region,...change}]},bad,record,'page',size),/动态区/);
 assert.deepEqual(suggest('空槽填充多余，主操作按钮缺失'),[]);
 assert.equal(suggest('倒计时 10:30 应为 12:30')[0].expected,'12:30');
 assert.equal(suggest('品质标签文字笔画错误')[0].kind,'quality');
});
test('只有人工核实复审后可确认旧整图，保留原工作流、修正项和额度',async t=>{
 const {w,act,run}=await stageFixture(t);
 await run('assess',{decision:'repair',autoRepair:false,defect:'text',note:'战力 277483 应为 377483'});
 const preview=await act('reassess',{editor:true});
 const body={pageId:w.pageId,candidateId:preview.pages[0].candidateId,editor:true,verified:true,decision:'pass',note:'版面和业务状态已检查'};
 await act('review',body,409);
 await act('reassess',{editor:true,confirmed:true,digest:preview.digest,operationId:randomUUID()});
 await act('review',{...body,verified:false},409);
 const approved=await act('review',body);
 assert.equal(approved.items[0].displayState,'approved');
 assert.equal(approved.items[0].assessment.decision,'repair');
 assert.equal(approved.items[0].followUp.route,'layers');
 assert.equal(approved.remaining,9);
});
test('已删除的历史候选不能返回对照和修正清单',async()=>{
 const {exactCandidate}=await import('../../src/editor/creative-stage.js');
 const project={pages:[{id:'a'}],visualSourceTrash:['trash'],visualDrafts:{candidates:[{pageId:'a',id:'trash',skill:{callId:'1',requestId:'2'}}]}};
 assert.equal(exactCandidate(project,'a',{candidateId:'trash',callId:'1',requestId:'2'}),undefined);
});
test('同一主体重绘问题换了分类仍停止自动派发，跨页配置不复用示例数字',async()=>{
 const {evaluate,configurationHints}=await import('../../src/editor/creative-stage.js');
 const whole={kind:'whole',target:'主操作区',actual:'缺少按钮',expected:'领取',basis:'source',impact:'无法领取',reason:'主体覆盖整个区域'};
 const prior={candidateId:'old',followUp:{items:[whole]}};
 const config={kind:'config',target:'道具',expected:'宝箱',actual:'宝相',basis:'config'};
 const r={progress:{p:{candidateId:'new'},q:{candidateId:'other',followUp:{items:[config,{...config,kind:'number'}]}}},archivedSteps:{2:{p:prior}}};
 const stage=evaluate({decision:'repair',defect:'layout',findings:[whole]},msg=>{throw Error(msg);},r,'p');
 assert.equal(stage.noImprovement,true);
 assert.deepEqual(configurationHints(r,'p').map(x=>[x.actual,x.expected,x.pageId]),[['宝相','宝箱','q']]);
});
test('旧审核缺少整图重绘依据时先集中复核，复审不会自动排入返修',async t=>{
 const {run,act}=await stageFixture(t);
 await run('assess',{decision:'repair',autoRepair:false,defect:'other',note:'需要再看一下主体'});
 const preview=await act('reassess',{editor:true});
 assert.equal(preview.pages[0].route,'check');
 const saved=await act('reassess',{editor:true,confirmed:true,digest:preview.digest,operationId:randomUUID()});
 assert.equal(saved.items[0].displayState,'check');
 assert.equal(saved.automaticRepair,undefined);
});
test('历史审核意见按实际百分数和数值上限识别，不把其他比例都当兵力',async()=>{
 const {suggest}=await import('../../src/editor/creative-stage.js');
 assert.equal(suggest('经验条填充偏长，应为 6/20')[0].expected,'6/20');
 assert.equal(suggest('经验条填充偏长，应为 6/20')[0].target,'显示进度');
 assert.equal(suggest('经验条填充有误，应为 180%')[0].basis,'inferred');
});
test('复审请求中断时就地提示并恢复按钮，保存响应丢失后重试沿用同一份复审',async t=>{
 const {f,pack,run}=await stageFixture(t);
 await run('assess',{decision:'repair',autoRepair:false,defect:'text',note:'战力 277483 应为 377483'});
 const {openEditorPage}=await import('../../test-support/editor-page.js');
 const page=await openEditorPage({origin:f.url.href}),el=id=>page.$('#creative-'+id),click=id=>page.click('#creative-'+id);
 await page.waitFor(()=>el('batch-open')&&!el('batch-open').hidden);
 await click('batch-open');
 const lose=async id=>{
  const gate=page.delayNextResponse({path:f.path+'/editor-control'}),pending=click(id);
  await gate.arrived;gate.disconnect();await pending;
  assert(!el(id).disabled);assert.equal(el(id).getAttribute('aria-busy'),'false');
 };
 await lose('reassess');
 assert.match(el('review-status').textContent,/检查连接.*重试/);
 await click('reassess');await click('return');await click('edit-corrections');await lose('save-review');
 assert(el('reassessment').open&&!el('review-close').disabled);
 assert.match(el('review-alert').textContent,/保存结果.*重试/);
 await click('save-review');assert(!el('reassessment').open);
 assert.equal((await f.ok(f.path+'/task?batchId='+pack.batchId)).reviewHistory.length,1);
 await click('close');
});
test('弹窗专项 · 反向层序的图文按归属分组，全屏遮罩独立且三画幅铺满',async()=>{
 const {popupComposition}=await import('../../src/editor/restoration-popup.js');
 const {buildAdaptationReview}=await import('../../src/editor/adaptation-layout.js');
 const {samplePng}=await import('../../src/editor/png.js');
 const design={width:1280,height:720},pageId=randomUUID(),versionId=randomUUID();
 const a=(name,type='image')=>({id:randomUUID(),x:5,y:8,name,type,width:30,height:30,effectiveVisible:true,rotation:0,
   ...(type==='image'?{restorationMember:{id:name,key:name}}:{content:name})});
 const ordered=[{layer:a('C02')},{layer:a('领取','text'),textIndex:1},{layer:a('C01')},{layer:a('金币','text'),textIndex:0}];
 const plan={foreground:['C02'],foregroundTexts:[1],opacity:60};
 const {instances,groups,mask}=popupComposition(ordered,plan,design,pageId,versionId);
 assert.deepEqual(instances.map(l=>l.name),['C01','金币','全屏遮罩','C02','领取']);
 assert.deepEqual(groups.map(g=>g.name),['底图组件','弹窗前景']);
 assert.deepEqual(instances.map(l=>l.groupId),[groups[0].id,groups[0].id,undefined,groups[1].id,groups[1].id]);
 assert.deepEqual([...samplePng(mask.bytes,1,1)],[0,0,0,153]);
 const layout={...design,groups,layers:instances.map((layer,z)=>({...layer,z}))};
 const {viewports}=buildAdaptationReview({},{},{layout,designSize:design,source:design,fingerprint:versionId});
 assert.equal(viewports.length,3);
 for(const v of viewports){
  const {x,y,width,height}=v.layers[2];
  assert.deepEqual([x,y,width,height],[0,0,v.width,v.height]);
  assert.equal(v.layers[3].region,'modal');
 }
 const next=popupComposition(ordered,{...plan,opacity:0},design,pageId,randomUUID());
 assert.equal(next.instances.length,4);
 assert.deepEqual(next.groups,groups);
});

test('弹窗专项 · 前景与文字逐项绑定，遮罩不可擅改，缺项或错误底图拒绝',async()=>{
 const {incrementalReceipt,componentScope}=await import('../../src/editor/creative-component-plan.js');
 const bad=m=>{throw Error(m)},popup={route:'layers',opacity:58,base:{pageId:'a',versionId:'correct',sha256:'same'}};
 const fix={kind:'popup',id:'fix',expected:'前景',popup};
 const review={id:'fix',status:'bound',expected:'前景',evidence:'原图核实遮罩，底图场景位于遮罩下',foreground:['C02'],foregroundTexts:[0],opacity:58};
 const bind=extra=>incrementalReceipt({catalog:[],corrections:[fix],output:{digest:'p'}},{planDigest:'p',correctionReview:[{...review,...extra}]},bad)
  .bind({rows:[],observations:[{componentId:'C01'},{componentId:'C02'}],ordinaryTexts:[{content:'领取'}]});
 assert.throws(()=>bind({opacity:11}),/遮罩/);
 assert.throws(()=>bind({foreground:['C09']}),/前景/);
 assert.throws(()=>bind({foregroundTexts:[1]}),/前景/);
 assert.equal(bind({}).fixes[0].popup.opacity,58);
 const item={pageId:'b',corrections:[fix]},parent={pageId:'a',source:{versionId:'old',sha256:'same'}};
 componentScope([item,parent],[item,parent],[],bad,'observe');
 assert.match(item.componentIssue,/底图/);
 const independent={pageId:'b',corrections:[fix]};
 parent.source.versionId='correct';
 componentScope([independent,parent],[independent,parent],undefined,bad,'observe');
 assert.equal(independent.componentBase.pageId,'a');
});

test('弹窗专项 · 零生图预览只读、确认绑定确切候选并保留人工返修，重放幂等',async t=>{
 const {f,pack,w,act,run,proof}=await stageFixture(t);
 await run('assess',{...proof,decision:'pass',note:'合成图已核对'});
 const read=()=>f.ok(f.path+'/task?batchId='+pack.batchId);
 const {candidate}=(await read()).items[0];
 await act('review',{pageId:w.pageId,candidateId:candidate.id,decision:'repair',note:'卡牌层级不对，底图遮挡'});
 const before=await read();
 const preview=await act('popupAudit',{editor:true});
 assert.equal(preview.calls,0);
 assert.equal(preview.pages[0].candidateId,candidate.id);
 assert.equal(preview.pages[0].route,'layers');
 assert.equal(preview.pages[0].reviewNote,'卡牌层级不对，底图遮挡');
 assert.equal(preview.pages[0].note,'');
 assert.deepEqual((await read()).items[0].review,before.items[0].review);
 const save={editor:true,confirmed:true,stamp:preview.stamp,changes:[{pageId:w.pageId,route:'layers',opacity:64,baseId:null}]};
 await act('popupAudit',{...save,stamp:'old'},409);
 await act('popupAudit',{...save,changes:[{...save.changes[0],baseId:w.pageId}]},409);
 await act('popupAudit',save);await act('popupAudit',save);
 const result=await read();
 assert.equal(result.popupReviews.length,1);
 assert.equal(result.remaining,before.remaining);
 assert.deepEqual(result.items[0].review,before.items[0].review);
 assert.equal(result.items[0].followUp.items.at(-1).popup.opacity,64);
 assert.match(result.items[0].followUp.items.at(-1).expected,/卡牌层级不对，底图遮挡/);
 assert.equal(result.items[0].displayState,'repair');
});

test('弹窗专项 · 单独导出选件只含选中组件，保留完整还原的独立遮罩',async t=>{
 const {adoptionFixtureList,qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 const {readZip}=await import('../../test-support/read-zip.js');
 const {f,pack,w,act,run,proof}=await stageFixture(t);
 const {pageId}=w,{ok,projectId}=f;
 await run('assess',{...proof,decision:'pass',note:'合成图已核对'});
 const {candidate,currentWholeId}=(await ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const note='层级不对，卡牌文字要去掉或改为符合题材的文字';
 await act('review',{pageId,candidateId:candidate.id,decision:'repair',note});
 const {stamp}=await act('popupAudit',{editor:true});
 await act('popupAudit',{editor:true,confirmed:true,stamp,changes:[{pageId,route:'layers',opacity:58,baseId:null,note:'核对边框'}]});
 await act('review',{decision:'pass',verified:true,adopt:true,pageId,candidateId:candidate.id,
  note:'合成测试',candidateSha256:candidate.sha256,expectedWholeId:currentWholeId});
 const job=await ok(f.path+'/freeze',{stage:'observe',operationId:randomUUID(),pageIds:[pageId],
  observeFrom:{batchId:pack.batchId,hash:pack.hash},scopeDigest:(await ok(f.path+'/scope')).scopeDigest});
 const work=f.action(job),{ticket}=await work('next'),ready=await work('prepare',{pageId,ticket});
 const listPath=ready.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 await writeFile(listPath,adoptionFixtureList);
 const [fix]=ready.corrections;
 assert.equal(fix.expected,job.items[0].corrections[0].expected);
 assert.equal(fix.expected.split(note).length,2);
 assert.match(fix.expected,/核对边框/);
 await work('publish',{pageId,ticket,observation:{listPath,listSha256:digest(adoptionFixtureList),planDigest:ready.incremental.digest,
  correctionReview:[{id:fix.id,status:'bound',expected:fix.expected,foreground:['C01'],foregroundTexts:[],opacity:58,evidence:'前景独立'}],
  observations:[{componentId:'C01',referenceBBox:[4,3,34,25],z:0,evidence:'合成定位',includes:'连续边框',excludes:'数字',status:'observed',observationMethod:'actual-image-review'}],decisions:[]}});
 const [row]=(await ok(f.path+'/task?batchId='+job.batchId)).items;
 const target={projectId,pageId,sourceVersionId:candidate.id,componentRevision:row.list.id},api='/api/canvas/component-restoration';
 await qualifyRestorationComponent({ok,...target,directory:f.root});
 const {restoration}=await ok(api+'/state?'+new URLSearchParams(target));
 assert.ok(restoration.applied.includes(fix.id));
 assert.equal(restoration.corrections[0].expected,fix.expected);
 assert.ok(restoration.issues.some(x=>x.reason.includes(note)));
 const zip=readZip(await ok(api+'/export-selection',{...target,componentIds:['C01'],selectionDigest:restoration.selectionDigest}));
 const {layers}=JSON.parse(zip.get('layout.json'));
 assert.equal(layers.length,1);
 assert.notEqual(layers[0].name,'全屏遮罩');
});

test('弹窗专项 · 旧页人工通过后直接识别也带入同一候选返修意见',async t=>{
 const {f,pack,w,act,run,proof}=await stageFixture(t);
 await run('assess',{...proof,decision:'pass',note:'合成测试'});
 const {pageId}=w;
 const {candidate,currentWholeId}=(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const note='弹窗层级不对，卡牌压住按钮';
 await act('review',{pageId,candidateId:candidate.id,decision:'repair',note});
 await act('review',{pageId,candidateId:candidate.id,decision:'pass',note:'采用此版',verified:true,adopt:true,
  candidateSha256:candidate.sha256,expectedWholeId:currentWholeId});
 const job=await f.ok(f.path+'/freeze',{stage:'observe',operationId:randomUUID(),pageIds:[pageId],
  observeFrom:{batchId:pack.batchId,hash:pack.hash},scopeDigest:(await f.ok(f.path+'/scope')).scopeDigest});
 const work=f.action(job),{ticket}=await work('next');
 const ready=await work('prepare',{pageId,ticket});
 assert.ok(ready.corrections.some(x=>x.expected.includes(note)));
 assert.equal(job.budget,0);
});
test('弹窗专项 · 历史底图失效时默认保留绑定，只允许明确重选',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t);
 await run('assess',{...proof,decision:'pass',note:'合成测试'});
 const path=join(f.service.directory(f.projectId),'.creative-batches',pack.batchId+'.json');
 const old=JSON.parse(await readFile(path));
 const {pageId}=w,baseId=randomUUID(),{candidate}=(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const previous={pageId,baseId,candidateId:candidate.id,sha256:candidate.sha256,route:'layers',opacity:60,
  base:{pageId:baseId,versionId:randomUUID(),sha256:digest('历史版本')},warnings:[],note:''};
 old.popupReviews=[{pages:[previous]}];
 await writeFile(path,JSON.stringify(old));
 const {stamp,pages}=await act('popupAudit',{editor:true});
 assert.equal(pages[0].stale,true);
 const save=(change,status)=>act('popupAudit',{editor:true,confirmed:true,stamp,
  changes:[{pageId,route:'layers',opacity:60,baseId:null,...change}]},status);
 await save({},409);
 assert.deepEqual(JSON.parse(await readFile(path)).popupReviews,old.popupReviews);
 await save({reselected:true},200);
 const history=JSON.parse(await readFile(path)).popupReviews;
 assert.deepEqual(history[0].pages[0],previous);
 assert.equal(history[1].pages[0].baseId,null);
});

test('弹窗专项 · 画布跟随集中审核的人工返修和重新通过',async t=>{
 const {f,pack,w,act,run,proof}=await stageFixture(t);
 await run('assess',{...proof,decision:'pass',note:'合成图已核对'});
 const {candidate}=(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const page=async()=>(await f.ok(f.projectPath+'/screen-review')).pages.find(p=>p.pageId===w.pageId);
 const ref={candidateId:candidate.id,pageId:w.pageId,note:'层级不对'};
 await act('review',{...ref,decision:'repair'});
 assert.equal((await page()).stage,'needs-repair');
 await act('review',{...ref,decision:'pass',verified:true});
 assert.equal((await page()).stage,'visual-review');
 const {currentWholeId}=(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 await act('review',{...ref,decision:'pass',verified:true,adopt:true,candidateSha256:candidate.sha256,expectedWholeId:currentWholeId});
 await act('review',{...ref,decision:'repair'});
 const state=await page();
 assert.equal(state.selection.candidateId,candidate.id);
 assert.equal(state.stage,'needs-repair');
});

test('集中审核可直接采用确切整图，单独通过不切图，重复确认只记一次，识别仅冻结通过且采用的候选',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t);
 await run('assess',{...proof,decision:'pass',note:'合成图已核对'});
 const read=()=>f.ok(f.path+'/task?batchId='+pack.batchId);
 const {candidate,currentWholeId}= (await read()).items[0];
 const review={decision:'pass',verified:true,note:'核对通过',candidateId:candidate.id,pageId:w.pageId};
 await act('review',review);
 assert.equal((await read()).items[0].adopted,false);
 const adopt={...review,adopt:true,candidateSha256:candidate.sha256,expectedWholeId:currentWholeId};
 await act('review',{...adopt,candidateSha256:'错误摘要'},409);
 await act('review',{...adopt,expectedWholeId:randomUUID()},409);
 await act('review',{...adopt,editor:false},409);
 const observeFrom={batchId:pack.batchId,hash:pack.hash};
 const freeze=async(extra={},status=200)=>f.ok(f.path+'/freeze',{stage:'observe',operationId:randomUUID(),pageIds:[w.pageId],observeFrom,scopeDigest:(await f.ok(f.path+'/scope')).scopeDigest,...extra},status);
 await freeze({},409);
 await act('review',adopt);await act('review',adopt);
 const screen=(await f.ok(f.projectPath+'/screen-review')).pages.find(p=>p.pageId===w.pageId);
 assert.equal(screen.stage,'component-analysis');
 assert.equal(screen.selection.candidateId,candidate.id);
 const result=await read();
 assert.equal(result.items[0].currentWholeId,candidate.id);
 assert.equal(result.items[0].reviews.length,1);
 assert.equal(result.remaining,9);
 await freeze({pageIds:f.pageIds},409);
 const batch=await freeze();
 assert.equal(batch.budget,0);
 assert.equal(batch.items[0].source.versionId,candidate.id);
 assert.deepEqual(batch.observeFrom,observeFrom);
 assert.match(batch.prompt,/仅识别组件/);assert.doesNotMatch(batch.prompt,/maySubmit|修改布局/);
 await freeze({},409);
 const next=await f.action(batch)('next');
 const ready=await f.action(batch)('prepare',{pageId:next.pageId,ticket:next.ticket});
 assert.equal(ready.source.id,candidate.id);
});

test('已采用同族先识别根页，增量回执继承定位并跨批复用已审核素材',async t=>{
 const f=await family(t,2,true),[a,b]=f.pageIds;
 const pack=await f.freeze({[b]:{baseId:a,kind:'same_family_variant',delta:'改变签到状态'}},200,true);
 const act=f.action(pack);
 for(const pageId of [a,b]){
  const {ticket}=await act('take',{pageId});
  const run=(action,extra)=>act(action,{ticket,pageId,...extra});
  const ready=await run('prepare',{confirmed:true,theme,popupLayers,delta:'状态切换',preserve:'保留奖励区',regions:[[2,2,32,23]]});
  const {dispatch,reviewForm:form}=await run('begin',{confirmed:true,planPath:ready.planPath});
  const file=join(f.root,pageId+'.png');await writeFile(file,solidPng(960,720,84));
  await run('receipt',{callId:dispatch.callId,resultPath:file});
  await run('assess',{decision:'pass',checks:form.checks,note:'合成',risk:'合成',anchor:'色板',themeReview:'合成',continuity:'合成底色延续',
    evidence:Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'合成测试'])),components:[{id:'C01',name:'测试',role:'button'}]});
 }
 for(const row of (await f.ok(f.path+'/task?batchId='+pack.batchId)).items){
  await act('review',{pageId:row.pageId,candidateId:row.candidate.id,candidateSha256:row.candidate.sha256,
   decision:'pass',verified:true,note:'合成核验',adopt:true,expectedWholeId:row.currentWholeId,replaceWholeId:row.currentWholeId});
 }
 const freeze=async(stage,pageIds,extra={})=>f.ok(f.path+'/freeze',{stage,pageIds,operationId:randomUUID(),scopeDigest:(await f.ok(f.path+'/scope')).scopeDigest,...extra});
 const task=await freeze('observe',[b,a],{observeFrom:{batchId:pack.batchId,hash:pack.hash}});
 const work=f.action(task);
 assert.equal((await work('status')).next.pageId,a);
 await work('take',{pageId:b},409);
 const {adoptionFixtureList,qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 const prepare=async pageId=>{
  const {ticket}=await work('take',{pageId});
  const m=await work('prepare',{pageId,ticket});
  const listPath=m.filePath.replace(/\.[^.]+$/,'(组件列表).md');
  await writeFile(listPath,adoptionFixtureList);
  return {m,publish:(values,status)=>work('publish',{pageId,ticket,observation:{listPath,listSha256:f.service.current(f.projectId).canvasComponentLists[0].listSha256,...values}},status)};
 };
 const parent=await prepare(a);
 await parent.publish({observations:[{componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
   evidence:'核对合成色块的位置',status:'observed',observationMethod:'actual-image-review'}]});
 const {m,publish}=await prepare(b);
 assert.equal(m.incremental.base.pageId,a);
 const shared={pageId:a,sourceId:'C01',componentId:'C01',action:'layout',referenceBBox:[40,3,70,25],z:1,evidence:'同形同色同状态，边框位置右移'};
 const receipt={observations:[],planDigest:m.incremental.digest,decisions:[shared]};
 await publish({...receipt,decisions:[]},409);
 await publish({...receipt,planDigest:'stale'},409);
 await publish(receipt);
 const [root,child]=[a,b].map(pageId=>f.service.current(f.projectId).canvasComponentLists.filter(i=>i.pageId===pageId).at(-1));
 assert.deepEqual(child.observations[0].referenceBBox,shared.referenceBBox);
 assert.equal(child.componentPlan.links[0].revisionId,root.id);
 await f.ok('/api/canvas/component-observation/confirm',{projectId:f.projectId,pageId:b,sourceVersionId:m.source.id,
  sourceSha256:m.source.sha256,componentRevision:child.id,listSha256:child.listSha256,observationVersion:0,
  componentIds:['C01'],intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'},409);
 const production=await freeze('produce',[b]),run=f.action(production);
 assert.match(production.prompt,/只对剩余组件/);
 assert.equal(production.budget,0,'仅继承的页面不占新预算');
 const {ticket}=await run('take',{pageId:b});
 await run('prepare',{pageId:b,ticket,confirmed:true},409);
 assert.equal((await run('status')).remaining,production.budget);
 await qualifyRestorationComponent({ok:f.ok,...f.target,directory:f.root,sourceVersionId:parent.m.source.id,componentRevision:root.id});
 const result=await run('prepare',{pageId:b,ticket,confirmed:true});
 assert.equal(result.pages[0].state,'completed');
 assert.equal(result.remaining,production.budget);
 assert.equal(f.service.current(f.projectId).canvasComponentLists.find(i=>i.id===child.id).sharedAssets[0].revisionId,root.id);
 const layered=await freeze('restore',[b]),restore=f.action(layered);
 const next=await restore('take',{pageId:b});
 const done=await restore('prepare',{pageId:b,ticket:next.ticket});
 assert.equal(done.pages[0].state,'completed');
 assert.equal(done.remaining,0);
});

test('七项复审清单绑定文字、前后层、头像和三条独立进度，只修正有定位依据的实例',async()=>{
 const {incrementalReceipt}=await import('../../src/editor/creative-component-plan.js');
 const {restoreValues}=await import('../../src/editor/creative-corrections.js');
 const corrections=[
  {kind:'config',actual:'笔画偏差',expected:'孙邕碎片'},
  {kind:'layer',expected:'前景在后方道具之上'},
  {kind:'progress',progress:0,expected:'0%'},
  {kind:'number',actual:'277483',expected:'377483'},
  {kind:'avatar',expected:'紫金法师'},
  {kind:'progress',progress:9367/9666,expected:'9367/9666'},
  {kind:'progress',progress:247/12258,expected:'247/12258'}
 ].map((x,i)=>({...x,route:i===4?'component':'layers',basis:'inferred',id:String(i)}));
 const texts=[{content:'孙邕碎片'},{content:'277483',size:20},{content:'277483'}];
 const observations=['前景','后方','头像','空','红','蓝'].map((componentId,i)=>({componentId,z:7-i,...(i>=3?{fill:true,progress:{value:.17}}:{})}));
 const result={ordinaryTexts:texts,observations};
 const targets=[{textIndex:0},{componentId:'前景',behindId:'后方'},{componentId:'空'},{textIndex:1},{componentId:'头像'},{componentId:'红'},{componentId:'蓝'}];
 const reviews=corrections.map(({id,expected},i)=>({id,expected,status:'bound',evidence:'合成观察',...targets[i]}));
 const bind=correctionReview=>incrementalReceipt({corrections,catalog:[],output:{digest:'sha'}},{planDigest:'sha',correctionReview},msg=>{throw Error(msg);}).bind(result);
 assert.throws(()=>bind(reviews.slice(1)));
 assert.throws(()=>bind(reviews.map((v,i)=>i===6?{...v,componentId:'红'}:v)));
 const plan=bind(reviews);
 const selected=observations.map(o=>({...o,row:{id:o.componentId},qualified:true}));
 const bound=corrections.map((x,i)=>({...x,binding:plan.fixes[i]}));
 assert.deepEqual(restoreValues(bound,texts,selected),['0','1','2','3','4','5','6']);
 assert.deepEqual(texts,[{content:'孙邕碎片'},{content:'377483',size:20},{content:'277483'}]);
 assert.deepEqual(selected.slice(3).map(x=>x.progress.value),[0,9367/9666,247/12258]);
 assert.deepEqual(restoreValues([{...bound[2],binding:{status:'pending'}}],texts,selected),[]);
});

async function adoptedRevision(f,pageId,parent,shade){
 const project=f.service.current(f.projectId),page=project.pages.find(p=>p.id===pageId);
 const bytes=solidPng(960,720,shade),{digest}=await import('../../src/editor/reference-planning.js');
 const id=randomUUID(),file='visual-drafts/'+id+'/original.png';
 const c={id,pageId,file,width:960,height:720,sha256:digest(bytes),status:'candidate',
  imageVersionEdit:{parent:{nodeId:parent.id,versionId:parent.id,sha256:parent.sha256}}};
 await mkdir(join(f.service.directory(f.projectId),'visual-drafts',id));
 await writeFile(join(f.service.directory(f.projectId),file),bytes);
 project.visualDrafts.candidates.push(c);
 const selection={nodeId:id,versionId:id,kind:'candidate',designSize:{width:page.width,height:page.height},componentSource:{...c,versionId:id}};
 page.imageVersionCanvas={...page.imageVersionCanvas,adoptedWhole:selection,adoptions:[...(page.imageVersionCanvas?.adoptions??[]),selection]};
 return c;
}

test('原候选经连续修改后采用，集中审核和识别读取同一版，历史图和修正证据保留',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t),pageId=w.pageId;
 await run('assess',{...proof,decision:'repair',defect:'state',note:'战力分层修正',
  findings:[{kind:'number',target:'战力',actual:'277483',expected:'377483',basis:'source'}]});
 const read=async()=>(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const prior=await read(),original=prior.candidate;
 const middle=await adoptedRevision(f,pageId,original,84);
 const edited=await adoptedRevision(f,pageId,middle,85);
 const linked=await read();
 assert.equal(linked.candidate.id,edited.id);
 assert.equal(linked.editedFrom.id,original.id);
 assert(linked.adopted);
 assert.deepEqual(linked.review,prior.review);
 const url=f.path+'/comparison?batchId='+pack.batchId+'&pageId='+pageId;
 assert.deepEqual(await f.ok(url+'&type=candidate'),solidPng(960,720,85));
 assert.deepEqual(await f.ok(url+'&type=history&candidateId='+original.id+'&sha256='+original.sha256),solidPng(960,720,73));
 await act('review',{pageId,candidateId:original.id,verified:true,note:'旧页面请求',decision:'pass',adopt:true,
  expectedWholeId:edited.id,replaceWholeId:edited.id,candidateSha256:original.sha256},409);
 const batch=await f.ok(f.path+'/freeze',{stage:'observe',operationId:randomUUID(),pageIds:[pageId],
  observeFrom:{batchId:pack.batchId,hash:pack.hash},scopeDigest:(await f.ok(f.path+'/scope')).scopeDigest});
 assert.equal(batch.budget,0);
 assert.equal(batch.items[0].source.versionId,edited.id);
 const work=f.action(batch),next=await work('next');
 const ready=await work('prepare',{pageId,ticket:next.ticket});
 assert.equal(ready.source.sha256,edited.sha256);
 assert.equal(ready.corrections[0].id,prior.followUp.items[0].id);
 assert.equal(ready.corrections[0].expected,'377483');
 assert.equal(ready.corrections[0].candidateId,edited.id);
 const resolve={batchId:pack.batchId,hash:pack.hash,action:'resolve',pageId,candidateId:edited.id,
  itemId:ready.corrections[0].id,confirmed:true,evidence:'合成校验'};
 await f.ok(f.path+'/editor-control',{...resolve,candidateId:original.id},409);
 await f.ok(f.path+'/editor-control',resolve);
 const check=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId,sourceVersionId:edited.id});
 assert.equal(check.corrections[0].resolution.evidence,'合成校验');
 assert.equal((await act('status')).pages[0].candidateId,original.id);
});

test('同页无关图版、错误父摘要、循环、失效采用证据和退回审核均不代替批次候选',async t=>{
 const {f,pack,act,w,run,proof}=await stageFixture(t),pageId=w.pageId;
 await run('assess',{...proof,decision:'pass',note:'合成通过'});
 const read=async()=>(await f.ok(f.path+'/task?batchId='+pack.batchId)).items[0];
 const original=(await read()).candidate;
 const edited=await adoptedRevision(f,pageId,original,86);
 const {parent}=edited.imageVersionEdit;
 const freeze=async()=>f.ok(f.path+'/freeze',{stage:'observe',operationId:randomUUID(),pageIds:[pageId],
  observeFrom:{batchId:pack.batchId,hash:pack.hash},scopeDigest:(await f.ok(f.path+'/scope')).scopeDigest},409);
 async function rejected(){
  const row=await read();
  assert.equal(row.candidate.id,original.id);
  assert(!row.adopted&&!row.editedFrom);
  await freeze();
 }
 const other=randomUUID();
 edited.imageVersionEdit.parent={...parent,nodeId:other,versionId:other};await rejected();
 edited.imageVersionEdit.parent={...parent,sha256:edited.sha256};await rejected();
 edited.imageVersionEdit.parent={nodeId:edited.id,versionId:edited.id,sha256:edited.sha256};await rejected();
 edited.imageVersionEdit.parent=parent;
 const page=f.service.current(f.projectId).pages.find(p=>p.id===pageId);
 const chosen=page.imageVersionCanvas.adoptions.at(-1);
 chosen.componentSource.sha256=original.sha256;await rejected();
 chosen.componentSource.sha256=edited.sha256;
 assert.equal((await read()).candidate.id,edited.id);
 page.imageVersionCanvas.adoptions.pop();
 await f.ok(f.path+'/comparison?batchId='+pack.batchId+'&pageId='+pageId+'&type=candidate&candidateId='+edited.id,undefined,409);
 await act('review',{pageId,decision:'hold',candidateId:original.id,note:'等用户复核'});
 page.imageVersionCanvas.adoptions.push(chosen);
 await rejected();
});

async function family(t,n=2,externalStyle=false,executor){
 const f=await fixture(t,externalStyle,executor);await f.bind(f.style);
 const pageIds=[f.pageId];
 for(let i=1;i<n;i++){
  const filePath=join(f.root,'签到'+i+'.png');await writeFile(filePath,solidPng(80,60,20+i));
  pageIds.push((await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,projectId:f.projectId})).pageId);
 }
 const scope=await f.ok(f.path+'/scope');
 const freeze=(links={},status=200,defaults=false)=>f.ok(f.path+'/freeze',{operationId:randomUUID(),stage:'restyle',scopeDigest:scope.scopeDigest,...(defaults===true?{}:{limit:1,...(defaults==='manual'?{rules:{firstReview:'manual'}}:{})}),
  pageIds,explicitIds:pageIds,links,independent:Object.fromEntries(pageIds.filter(id=>!links[id]).map(id=>[id,'独立流程的合成测试页']))},status);
 const action=pack=>(action,extra={},status=200)=>f.ok(f.path+'/control',{action,hash:pack.hash,batchId:pack.batchId,...extra},status);
 return {...f,pageIds,scope,freeze,action};
}
test('依赖成环或超出范围拒绝，缺底图时不允许领取，独立页可以继续',async t=>{
 const f=await family(t,3),[a,b,c]=f.pageIds;
 const link=baseId=>({baseId,kind:'same_family_variant',delta:'签到已领取'});
 await f.freeze({[a]:link(b),[b]:link(a)},409);
 await f.freeze({[b]:link(randomUUID())},409);
 const task=await f.freeze({[b]:link(a)}),act=f.action(task);
 assert.equal(task.items[1].displayState,'waiting_base');
 assert.equal((await act('status')).next.pageId,a);
 await act('take',{pageId:b},409);
 const work=await act('next');
 assert.equal(work.pageId,a);
 assert.equal((await act('next')).pageId,c);
 assert.equal((await act('status')).pages[1].take,undefined);
});
test('追加规则保留已用调用与冻结摘要，原接续凭据失效，重复严重缺陷自动暂停',async t=>{
 const f=await family(t,3),[a,b]=f.pageIds;
 const task=await f.freeze(),act=f.action(task);
 const first=await act('next');
 await act('fail',{pageId:a,ticket:first.ticket,reason:'全局布局无法保留底栏',defect:'layout',severe:true});
 const paused=await act('amend',{expectedVersion:1,rules:{...task.rules,art:'写实人物'}});
 assert.equal(paused.hash,task.hash);
 assert.equal(paused.paused,true);
 assert.equal(paused.ruleVersion,2);
 await act('amend',{expectedVersion:1,rules:task.rules},409);
 await act('resume');
 const next=await act('next');
 assert.equal(next.pageId,b);
 assert.equal(next.rules.art,'写实人物');
 const result=await act('fail',{pageId:b,ticket:next.ticket,reason:'全局布局导致主体缺失',defect:'layout',severe:true});
 assert.equal(result.paused,true);
 assert.match(result.stopReason,/重复/);
 await act('next',{},409);
});

test('合成回执与实际审核逐页入账，合格底图在同一清单驱动弹窗，人工返修阻断后续',async t=>{
 const f=await family(t),[a,b]=f.pageIds;
 const task=await f.freeze({[b]:{baseId:a,kind:'modal_panel',delta:'展示领取弹窗，保留签到底图'}},200,'manual'),act=f.action(task);
 const work=await act('next'),job=(action,extra={},status)=>act(action,{pageId:a,ticket:work.ticket,...extra},status);
 const ready=await job('prepare',{confirmed:true,theme,designNote:'保留签到按钮及数字，标题在左'});
 assert.match(ready.prompt.text,/签到按钮及数字/);
 const {dispatch}=await job('begin',{confirmed:true,planPath:ready.planPath});
 const raw=join(f.root,'回执.png');await writeFile(raw,solidPng(960,720,72));
 const receipt=await job('receipt',{callId:dispatch.callId,resultPath:raw});
 assert.equal(receipt.pages[0].state,'running');
 await job('assess',{decision:'pass',note:'不能空审'},400);
 const checks=['function_text_values','state_and_layering','composition_and_style','style_reference_fidelity','source_style_residue',
  'component_redesign_completeness','seams_and_color_fringe','safety'];
 const evidence=Object.fromEntries(['background','subjects','icons','text','frames','buttons','effects'].map(k=>[k,'合成测试，纯色样本无此类元素']));
 const review={decision:'pass',note:'隔离样本通过审核',checks,evidence,risk:'纯色测试',anchor:'纯色底板',components:[{id:'C01',name:'色块',role:'button'}]};
 await job('assess',review,400);
 review.themeReview='合成纯色样本，无旧角色、场景及道具造型';
 assert.equal((await job('assess',review)).pages[0].state,'completed');
 const pending=await f.ok(f.path+'/task?batchId='+task.batchId);
 assert.equal(pending.items[1].displayState,'waiting_confirmation');
 await act('next',{},409);
 await act('review',{editor:false,pageId:a,candidateId:pending.items[0].candidate.id,verified:true,decision:'pass',note:'自动确认'},409);
 await act('review',{pageId:a,candidateId:pending.items[0].candidate.id,verified:true,decision:'pass',note:'首图确认'});
 const take=await act('next');assert.equal(take.pageId,b);
 const child=(action,extra={},status)=>act(action,{pageId:b,ticket:take.ticket,...extra},status);
 assert.deepEqual(take.base.theme,theme);
 const changes={popupLayers,delta:'在中间增加领取奖励的弹窗',preserve:'保持顶部、下部按钮与签到场景',theme};
 await child('prepare',{confirmed:true,...changes,regions:[[0,0,80,60]]},400);
 await child('prepare',{confirmed:true,...changes,theme:{...theme,retire:[]},designNote:'角色手持羽扇',regions:[[2,2,50,35]]},409);
 const popup=await child('prepare',{confirmed:true,...changes,regions:[[2,2,50,35]]});
 assert.doesNotMatch(popup.prompt.text,/按设计画幅重新布局|当前层角色重塑/);
 assert.match(popup.prompt.text,/保持顶部/);
 assert.equal(popup.manifestPath,ready.manifestPath);
 assert.equal(popup.budget.used,0);
 const plan=JSON.parse(await readFile(popup.planPath));
 assert.equal(plan.route,'family_extension');
 assert.equal(plan.edit_object,ready.outputPath);
 const block=await act('review',{pageId:a,decision:'repair',note:'底图需返修',candidateId:(await act('status')).pages[0].candidateId});
 assert.equal(block.items[1].displayState,'waiting_base');
 await child('begin',{confirmed:true,planPath:popup.planPath},409);
 await act('review',{pageId:a,decision:'pass',verified:true,note:'已核对原底图',candidateId:block.items[0].candidateId});
 await act('amend',{expectedVersion:1,rules:{art:'新增中文要求'}});
 await act('review',{pageId:a,decision:'pass',verified:true,note:'原底图仍可用',candidateId:block.items[0].candidateId});
 await act('resume');
 const retry=await act('next');
 take.ticket=retry.ticket;
 const revised=await child('prepare',{confirmed:true,...changes,regions:[[2,2,50,35]]});
 assert.notEqual(revised.requestId,popup.requestId);
 assert.match(revised.prompt.text,/新增中文要求/);
 assert.equal(revised.manifestPath,popup.manifestPath);
 assert.equal(revised.budget.batchUsed,1);
 const issued=await child('begin',{confirmed:true,planPath:revised.planPath});
 assert.equal(issued.dispatch.maySubmit,true);
 await writeFile(raw,solidPng(960,720,85));
 await child('receipt',{callId:issued.dispatch.callId,resultPath:raw});
 const linkedReview={...review,popupChecks,evidence:{...review.evidence,...popupProof},checks:[...checks,'base_visual_continuity','foreground_base_style_cohesion']};
 await child('assess',linkedReview,400);
 const done=await child('assess',{...linkedReview,continuity:'合成底图各边布局一致，色块明暗有差异'});
 assert.equal(done.pages[1].state,'completed');
 const loaded=await f.ok(f.path+'/task?batchId='+task.batchId);
 assert.equal(loaded.items[1].candidate.width,960);
 assert.equal(loaded.items[1].drift.referenceSha256,loaded.items[0].candidate.sha256);
 assert.deepEqual(await f.ok(f.path+'/comparison?batchId='+task.batchId+'&pageId='+b+'&type=base'),await readFile(ready.outputPath));
 const invalid=await act('review',{pageId:a,decision:'repair',candidateId:loaded.items[0].candidate.id,note:'重新设计角色'});
 assert.equal(invalid.items[1].needsReview,true);
 assert.equal(invalid.items[1].displayState,'waiting_base');
 await act('review',{pageId:b,decision:'pass',verified:true,candidateId:loaded.items[1].candidate.id,note:'底图有误不能通过'},409);
});

test('已准备零调用任务追加规则后使用新版本，旧凭据不能发起，未知结果阻止下一页',async t=>{
 const f=await family(t,3),[a,b,c]=f.pageIds;
 assert.equal(f.scope.suggestions[c].baseId,b);
 assert.equal(f.scope.suggestions[b].baseId,a);
 const task=await f.freeze(),act=f.action(task);
 const w=await act('next'),ticket=w.ticket;
 const ready=await act('prepare',{pageId:a,ticket,confirmed:true,theme});
 await act('amend',{expectedVersion:1,rules:{art:'修改角色比例'}});
 await act('resume');
 await act('begin',{pageId:a,ticket,confirmed:true,planPath:ready.planPath},409);
 const again=await act('next');
 const updated=await act('prepare',{pageId:a,ticket:again.ticket,confirmed:true,theme});
 assert.notEqual(updated.requestId,ready.requestId);
 assert.match(updated.prompt.text,/修改角色比例/);
 await act('begin',{pageId:a,ticket:again.ticket,confirmed:true,planPath:updated.planPath});
 const unknown=await act('fail',{pageId:a,ticket:again.ticket,reason:'未收到回执',unknown:true});
 assert.equal(unknown.paused,true);
 assert.equal(unknown.pages[0].state,'running');
 await act('resume',{},409);
 await act('next',{},409);
});

test('严重风格缺陷经合成回执记录，冻结预算不重置，明确选择返修才允许另建批次',async t=>{
 const f=await family(t),[a]=f.pageIds,task=await f.freeze(),act=f.action(task);
 const w=await act('next'),job=(action,extra={},status)=>act(action,{pageId:a,ticket:w.ticket,...extra},status);
 const ready=await job('prepare',{confirmed:true,theme}),issue=await job('begin',{confirmed:true,theme,planPath:ready.planPath});
 assert.match(issue.reviewForm.layout,/新构图/);
 const raw=join(f.root,'原始回执.png');await writeFile(raw,solidPng(960,720,66));
 const receipt={callId:issue.dispatch.callId,resultPath:raw};
 await job('receipt',receipt);await job('receipt',receipt);
 const fail=await job('assess',{decision:'repair',defect:'style',severe:true,note:'保留了原角色造型，需要完整重设计'});
 assert.ok(fail.paused);assert.equal(fail.pages[0].displayState,'repair');
 assert.equal(fail.remaining,1);
 await act('retry',{},409);
 const candidateId=fail.pages[0].candidateId;
 await act('review',{pageId:a,decision:'repair',candidateId,note:'重做人物'});
 const scope=await f.ok(f.path+'/scope');
 assert.equal(scope.pages.find(p=>p.pageId===a).active,false);
 const pack=await f.ok(f.path+'/freeze',{operationId:randomUUID(),stage:'restyle',pageIds:[a],explicitIds:[a],scopeDigest:scope.scopeDigest});
 const next=f.action(pack),newTicket=await next('next');
 const redo=await next('prepare',{pageId:a,ticket:newTicket.ticket,confirmed:true,theme});
 assert.notEqual(redo.requestId,ready.requestId);
 assert.equal((await act('status')).remaining,1);
 const linked=await act('amend',{expectedVersion:1,links:{[f.pageIds[1]]:{baseId:a,kind:'same_family_variant',delta:'变体'}}});
 assert.equal(linked.items[1].displayState,'waiting_base');
 await act('resume');await act('next',{},409);
});
test('三类连续局部问题独立排队，工程保留布局策略对同画幅生效',async t=>{
 const f=await family(t,3),[pageId]=f.pageIds;
 await f.ok(f.path+'/rules',{revision:f.scope.revision,rules:{layout:'in_place'}});
 const scope=await f.ok(f.path+'/scope');
 const task=await f.ok(f.path+'/freeze',{operationId:randomUUID(),stage:'restyle',pageIds:f.pageIds,explicitIds:f.pageIds,independent:Object.fromEntries(f.pageIds.map(id=>[id,'独立审核测试页'])),scopeDigest:scope.scopeDigest});
 const act=f.action(task);
 for(const defect of ['layout','text','state']){
  const w=await act('next');
  if(w.pageId===pageId){
   const ready=await act('prepare',{pageId,ticket:w.ticket,confirmed:true,theme});
   assert.equal(ready.decisions.layout,'in_place');
  }
  await act('fail',{pageId:w.pageId,ticket:w.ticket,reason:'合成验收',defect});
 }
 const status=await act('status');
 assert.equal(status.paused,false);
 assert.equal(status.pages.filter(i=>i.displayState==='repair').length,3);
});

test('重复系统性偏差整批停止，已领取零请求页恢复后轮转凭据，缺底图只挂起关联分支',async t=>{
 const f=await family(t,4),[a,b,c,d]=f.pageIds;
 const pack=await f.freeze({[b]:{kind:'same_family_variant',baseId:a,delta:'第二天签到'}}),act=f.action(pack);
 const w=await act('next');
 await act('pause');
 const resumed=await act('resume');
 assert.equal(resumed.items[0].state,'waiting');
 const fresh=await act('next');assert.notEqual(w.ticket,fresh.ticket);
 await act('defer',{pageId:a,ticket:w.ticket,reason:'缺少合格底图'},409);
 const held=await act('defer',{pageId:a,ticket:fresh.ticket,reason:'缺少合格底图'});
 assert.equal(held.next.pageId,c);
 assert.equal(held.pages[1].displayState,'waiting_base');
 assert.equal(held.remaining,4);
 await act('recheck',{pageId:a,editor:false},409);
 const reopened=await act('recheck',{pageId:a,editor:true});
 assert.equal(reopened.items[0].state,'waiting');
 assert.equal(reopened.items[0].deferred,undefined);
 const checked=await act('next');
 assert.equal(checked.pageId,a);assert.notEqual(checked.ticket,fresh.ticket);
 await act('defer',{pageId:a,ticket:checked.ticket,reason:'未满足条件'});
 for(const pageId of [c,d]){
  const work=await act('next');assert.equal(work.pageId,pageId);
  await act('fail',{pageId,ticket:work.ticket,reason:'全屏构图错位',defect:'layout',severe:true});
 }
 const status=await act('status');assert.equal(status.paused,true);assert.match(status.stopReason,/重复/);
});

test('同族状态页少一像素时自动衔接校正审核、原调用晋级和后续页继承',async t=>{
 const f=await family(t,3,true),[a,b,c]=f.pageIds,pack=await f.freeze(f.scope.suggestions),act=f.action(pack);
 const file=join(f.root,'状态页.png');
 const variant={confirmed:true,theme,regions:[[2,2,20,20]],delta:'改变领取按钮',preserve:'保持资源栏和背景'};
 const work=async(pageId,width)=>{
  const take=await act('next');assert.equal(take.pageId,pageId);
  const run=(action,extra={},status)=>act(action,{pageId,ticket:take.ticket,...extra},status);
  const ready=await run('prepare',pageId===a?{confirmed:true,theme}:variant);
  const {dispatch,reviewForm}=await run('begin',{confirmed:true,planPath:ready.planPath});
  const raw=solidPng(width,720,72);await writeFile(file,raw);
  const result=await run('receipt',{callId:dispatch.callId,resultPath:file});
  const review={decision:'pass',checks:reviewForm.checks,note:'合成回执',risk:'合成',anchor:'色板',themeReview:'纯色样本',continuity:'合成底色延续',
   evidence:Object.fromEntries(Object.keys(reviewForm.evidence).map(k=>[k,'合成测试'])),components:[{id:'C01',name:'测试',role:'button'}]};
  return {run,review,ready,raw,dispatch,row:result.pages.find(p=>p.pageId===pageId)};
 };
 const parent=await work(a,960);
 const root=(await parent.run('assess',parent.review)).pages[0];
 await act('review',{pageId:a,decision:'pass',verified:true,candidateId:root.candidateId,note:'确认合成首图'});
 const {run,row,raw,ready,dispatch,review}=await work(b,959);
 assert.equal(row.correction.width,960);
 const correctionSha256=row.correction.sha256;
 await run('assess',{...review,correctionSha256:'0'.repeat(64)},409);
 await run('assess',{...review,correctionSha256,continuity:''},400);
 const result=await run('assess',{...review,correctionSha256});
 assert.equal(result.pages[1].state,'completed');assert.equal(result.remaining,1);
 assert.equal(result.pages[1].candidateId,row.candidateId);
 const job=JSON.parse(await readFile(ready.manifestPath)),call=job.calls.find(i=>i.id===dispatch.callId);
 assert.equal(job.calls.length,2);assert.equal(call.status,'accepted');
 assert.deepEqual(await readFile(call.result.path),raw);assert.deepEqual(await readFile(ready.outputPath),raw);
 const report=JSON.parse(await readFile(call.verification.path));
 assert.equal(report.input_sha256,digest(raw));assert.equal(report.frame_correction.sha256,correctionSha256);
 assert.deepEqual(report.frame_correction.original_report.failures,['full-canvas output dimensions must match its accepted base']);
 assert.equal(report.frame_correction.aligned_report.ok,true);
 const repeat=await f.ok('/api/canvas/restyle/sync',{requestId:ready.requestId});
 assert.equal(repeat.candidates.at(-1).sha256,correctionSha256);
 const next=await act('next');assert.equal(next.pageId,c);assert.equal(next.base.sha256,correctionSha256);
 const prepared=await act('prepare',{pageId:c,ticket:next.ticket,...variant});
 assert.equal(digest(await readFile(JSON.parse(await readFile(prepared.planPath)).edit_object)),correctionSha256);
 assert.equal((await act('status')).remaining,1);
});
test('采用局部修订底图后已准备的零调用页核对新版，旧清单保留，原计划不能派发',async t=>{
 const f=await family(t,2,true),[a,b]=f.pageIds,pack=await f.freeze(f.scope.suggestions),act=f.action(pack);
 const parent=await act('next'),run=(action,data)=>act(action,{pageId:a,ticket:parent.ticket,...data});
 const ready=await run('prepare',{confirmed:true,theme});
 const {dispatch,reviewForm}=await run('begin',{confirmed:true,planPath:ready.planPath});
 const file=join(f.root,'合成.png');await writeFile(file,solidPng(960,720,71));
 await run('receipt',{callId:dispatch.callId,resultPath:file});
 const evidence=Object.fromEntries(Object.keys(reviewForm.evidence).map(k=>[k,'纯色样本']));
 const root=(await run('assess',{decision:'pass',checks:reviewForm.checks,note:'合成',evidence,risk:'合成',anchor:'色板',themeReview:'合成',components:[{id:'C01',name:'合成',role:'button'}]})).pages[0];
 await act('review',{pageId:a,decision:'pass',verified:true,candidateId:root.candidateId,note:'首图通过'});
 const child=await act('next'),params={pageId:b,ticket:child.ticket,confirmed:true,theme,regions:[[0,0,20,20]],delta:'增加奖励',preserve:'保留界面'};
 const old=await act('prepare',params),archive=await readFile(old.manifestPath);
 const project=f.service.current(f.projectId),page=project.pages.find(i=>i.id===a);
 const prior=project.visualDrafts.candidates.find(i=>i.id===root.candidateId),id=randomUUID();
 const bytes=solidPng(960,720,83),{digest}=await import('../../src/editor/reference-planning.js');
 const replacement={id,pageId:a,file:'visual-drafts/'+id+'/original.png',width:960,height:720,sha256:digest(bytes),status:'candidate',
  imageVersionEdit:{parent:{nodeId:prior.id,versionId:prior.id,sha256:prior.sha256}}};
 const folder=join(f.service.directory(f.projectId),'visual-drafts',id);
 await mkdir(folder);await writeFile(join(folder,'original.png'),bytes);
 project.visualDrafts.candidates.push(replacement);
 page.imageVersionCanvas={...page.imageVersionCanvas,adoptedWhole:{nodeId:id,versionId:id},adoptions:[{nodeId:id,versionId:id,kind:'candidate',designSize:{width:page.width,height:page.height},componentSource:{...replacement,versionId:id}}]};
 await act('begin',{...params,planPath:old.planPath},409);
 await act('pause');await act('resume');
 const recheck=await act('next');
 assert.equal(recheck.base.versionId,id);
 const updated=await act('prepare',{...params,ticket:recheck.ticket});
 assert.notEqual(updated.requestId,old.requestId);
 assert.deepEqual(await readFile(old.manifestPath),archive);
 const issued=await act('begin',{pageId:b,ticket:recheck.ticket,confirmed:true,planPath:updated.planPath});
 assert.equal(issued.dispatch.images.edit_object.sha256,replacement.sha256);
 assert.equal((await act('status')).remaining,0);
});

test('接续时批次文件被短暂占用只重试写回同一快照，原预算与请求保持不变',{skip:process.platform!=='win32'},async t=>{
 const f=await family(t),pack=await f.freeze(),act=f.action(pack);
 await act('next');await act('pause');
 const rename=f.service.requestFileIO.rename,files=[];
 f.service.requestFileIO.rename=async(source,destination)=>{
  if(destination.endsWith(pack.batchId+'.json')){
   files.push(source);
   if(files.length===1)throw Object.assign(Error('模拟短暂占用'),{code:'EBUSY'});
  }
  await rename(source,destination);
 };
 const resumed=await act('resume');
 assert.equal(files.length,2);
 assert.equal(files[0],files[1]);
 assert.equal(resumed.used,0);
 assert.equal(resumed.remaining,pack.budget);
 assert.equal(resumed.hash,pack.hash);
});

test('暂停前已准备零调用页通过 next 接续同一请求，重复接续只返回原凭据',async t=>{
 const f=await family(t),pack=await f.freeze(),act=f.action(pack);
 const first=await act('next'),pageId=first.pageId;
 const one=await act('prepare',{pageId,ticket:first.ticket,confirmed:true,theme});
 await act('pause');await act('resume');
 const resumed=await act('next');
 assert.equal(resumed.pageId,pageId);
 assert.equal(resumed.requestId,one.requestId);
 const two=await act('prepare',{pageId,ticket:resumed.ticket,confirmed:true});
 assert.equal(two.requestId,one.requestId);
 assert.equal(two.budget.used,0);
 assert.notEqual((await act('next')).pageId,pageId);
});

test('同族校正限制在两像素内，低清原件、反向与更大偏差不尝试放大',async()=>{
 const {correctionSize}=await import('../../src/editor/creative-frame.js');
 const design={width:1280,height:720},base={width:1672,height:941};
 for(const width of [1670,1671,1673,1674])assert.deepEqual(correctionSize(design,{width,height:941},base),base);
 for(const width of [1669,1675])assert.equal(correctionSize(design,{width,height:941},base),undefined);
 for(const [width,height] of [[1279,720],[1280,719],[720,1280],[1672,941],[1672,945]])
  assert.equal(correctionSize(design,{width,height}),undefined);
});

test('微小画幅偏差另存校正版，原回执保持原样，审核后仅晋级校正版',async t=>{
 const f=await designBatch(t);
 const row=await returnFrame(f,1671,941);
 assert.equal(row.state,'running');
 assert.equal(row.correction.original.width,1671);
 assert.equal(row.correction.width,1672);
 const job=JSON.parse(await readFile(f.ready.manifestPath));
 assert.deepEqual(await readFile(job.calls[0].result.path),solidPng(1671,941,72));
 const repeat=(await f.work.run('sync')).pages[0];
 assert.equal(repeat.candidateId,row.candidateId);
 const {reviewForm:form}=repeat;
 const evidence=Object.fromEntries(Object.keys(form.evidence).map(k=>[k,'纯色无其他项目']));
 const payload={decision:'pass',checks:form.checks,note:'合成纯色',evidence,risk:'合成',anchor:'色板',themeReview:'题材核对',components:[{id:'C01',name:'合成底图',role:'button'}]};
 await f.work.run('assess',payload,409);
 const done=await f.work.run('assess',{...payload,correctionSha256:repeat.correction.sha256});
 assert.equal(done.pages[0].state,'completed');
 assert.equal(done.remaining,4);
 assert.equal(done.pages[0].sourceVersionId,row.candidateId);
 assert.deepEqual(await readFile(job.calls[0].result.path),solidPng(1671,941,72));
});

test('仅重试失败项不会连带开放原来等待的页，显式继续后恢复整批',async t=>{
 const f=await fixture(t),{path,ok,pageId}=f;
 await f.bind(f.style);
 const {writeFile}=await import('node:fs/promises');
 const filePath=join(f.root,'首页.png');await writeFile(filePath,solidPng(80,60,31));
 const second=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,projectId:f.projectId});
 const plan=await ok(path+'/scope');
 const pack=await ok(path+'/freeze',{operationId:randomUUID(),stage:'restyle',scopeDigest:plan.scopeDigest,pageIds:[pageId,second.pageId],explicitIds:[pageId]});
 const act=(action,extra={},status=200)=>ok(path+'/control',{batchId:pack.batchId,hash:pack.hash,pageId,action,...extra},status);
 const {ticket}=await act('take');await act('fail',{ticket,reason:'受控中断'});await act('pause');
 const {plan:preview,confirm}=quickApi(f);
 const failed=await preview({intent:'continue',batchId:pack.batchId,range:'failed'});
 assert.deepEqual(failed.targets.map(p=>p.pageId),[pageId]);
 assert((await act('status')).paused);
 await confirm(failed,{range:'auto'},409);
 await confirm(failed);
 assert.ok(!(await act('status')).pages[1].take);
 await act('take',{pageId:second.pageId},409);
 await act('resume');
 assert.ok((await act('status')).pages[1].take);
});

test('一键制作区分彩灰共用与缺正常参考，独立基础件获批，灰态零额度',async t=>{
 const f=await assemblyFixture(t,true);
 const plan=await f.preview();
 assert.equal(plan.budget,6);
 const [page]=plan.details;
 assert.equal(page.instances,3);
 assert.equal(page.gray,2);
 assert.equal(page.fresh,1);
 assert.match(page.review[0],/C02.*正常参考/);
 const job=await f.freeze(plan);
 const command=f.control(job);
 const {ticket}=await command('next');
 const pack=await command('prepare',{ticket});
 const {scope}=JSON.parse(await readFile(pack.packagePath));
 assert.deepEqual(scope.componentIds,['C01']);
 assert.equal(scope.callLimit,6);
 assert.equal((await command('status')).pages[0].used,0);
});

test('工程增量跨页纯置灰一键还原，暂停后零调用且重开绑定同一彩色版本',async t=>{
 const f=await family(t,2,true,assemblyOwner),{ok,path,projectId,pageIds:[a,b]}=f;
 const {node}=await prepareAdoptionRestoration(ok,f,f.root);
 const first=await ok(f.route+'/nodes/'+node.id+'/versions/'+node.versionId+'/layers');
 const source=first.layout.layers.find(l=>l.type==='image');
 const pack=await ok(path+'/freeze',{stage:'observe',pageIds:[b],operationId:randomUUID(),scopeDigest:(await ok(path+'/scope')).scopeDigest});
 const work=f.action(pack),{ticket}=await work('take',{pageId:b}),m=await work('prepare',{pageId:b,ticket});
 const {adoptionFixtureList}=await import('../../test-support/image-version-restoration-fixture.js');
 const listPath=m.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 await writeFile(listPath,adoptionFixtureList);
 const decision={pageId:a,sourceId:'C01',componentId:'C01',action:'layout',referenceBBox:[42,4,72,26],z:1,
  instanceDetails:[{placementId:'reward',presentation:{grayscale:1},interactable:true}],evidence:'同一蓝色底板仅程序置灰，右移'};
 const observation={listPath,listSha256:digest(adoptionFixtureList),observations:[],planDigest:m.incremental.digest,decisions:[decision],
  ordinaryTexts:[{content:'查看条件',classification:'fixed',referenceBBox:[40,29,72,41],purpose:'提示',evidence:'按钮下方',z:2}]};
 await work('publish',{pageId:b,ticket,observation});
 await work('publish',{pageId:b,ticket,observation},409);
 const origin={batchId:pack.batchId,hash:pack.hash};
 const plan=await ok(path+'/assembly-plan',origin);
 assert.deepEqual(plan.pageIds,[b],JSON.stringify(plan.skips));
 assert.equal(plan.details[0].gray,1);
 assert.equal(plan.budget,0);
 const job=await ok(path+'/freeze',{operationId:plan.operationId,stage:'assemble',pageIds:[b],scopeDigest:plan.scopeDigest,
  assembleFrom:origin,planHash:plan.planHash,batchLimit:0,authorizeGeneration:false});
 assert.equal(job.generationApproval,undefined);
 const run=f.action(job);
 for(const phase of ['produce','restore','adapt']){
  if(phase==='restore'){await run('pause');await run('resume');}
  const take=await run('next');
  assert.equal(take.phase,phase);
  const result=await run('prepare',{pageId:b,ticket:take.ticket});
  assert.equal(result.remaining,0);
 }
 const done=await run('status');
 assert.equal(done.pages[0].state,'completed');
 assert.equal(done.pages[0].used,0);
 const reloaded=await ok(f.projectPath+'/open',{});
 const child=reloaded.canvasComponentLists.find(l=>l.pageId===b);
 assert.equal(child.componentPlan.links[0].sourceSha256,f.source.preview.sha256);
 assert.equal(child.sharedAssets.length,1);
 assert.equal(child.sharedAssets[0].source.versionId,source.versionId);
 assert.equal(child.approvals?.length??0,0);
 const route=f.projectPath+'/pages/'+b+'/image-version-canvas';
 const saved=(await ok(route)).nodes.find(n=>n.kind==='layered');
 const restored=await ok(route+'/nodes/'+saved.id+'/versions/'+saved.versionId+'/layers');
 const [layer,text]=restored.layout.layers;
 assert.equal(layer.versionId,source.versionId);
 assert.equal(layer.presentation.grayscale,1);
 assert.equal(layer.interactable,true);
 assert.deepEqual(layer.canvasPlacement.referenceBBox,decision.referenceBBox);
 assert.equal(text.content,'查看条件');
 assert.equal(restored.assets[0].sha256,first.assets[0].sha256);
 assert.equal((await ok(path+'/scope')).pages.find(p=>p.pageId===b).history.filter(r=>r.stage==='produce').length,0);
});

test('增量互相引用时独立同名行仍可领取，修正来源后按最新修订继续',async t=>{
 const f=await family(t,3,true),{ok,path,pageIds:[a,b,c]}=f;
 const {adoptionFixtureList}=await import('../../test-support/image-version-restoration-fixture.js');
 const freeze=async(stage,pageIds)=>ok(path+'/freeze',{operationId:randomUUID(),stage,pageIds,explicitIds:pageIds,
  scopeDigest:(await ok(path+'/scope')).scopeDigest});
 async function identify(pageId,source){
  const action=f.action(await freeze('observe',[pageId])),{ticket}=await action('take',{pageId});
  const m=await action('prepare',{pageId,ticket}),listPath=m.filePath.replace(/\.[^.]+$/,'(组件列表).md');
  await writeFile(listPath,adoptionFixtureList);
  const item={componentId:'C01',referenceBBox:[4,3,34,25],z:0,evidence:'逐页核对相同边框'};
  await action('publish',{pageId,ticket,observation:{listPath,listSha256:digest(adoptionFixtureList),planDigest:m.incremental.digest,
   observations:source?[]:[{...item,includes:'连续边框',excludes:'数字',status:'observed',observationMethod:'actual-image-review'}],
   decisions:source?[{...item,pageId:source,sourceId:'C01',action:'reuse'}]:[]}});
 }
 await identify(b,a);
 await identify(a,b);
 await identify(c);
 const batch=await freeze('produce',[a,b,c]),run=f.action(batch);
 const status=await run('status');
 assert.equal(status.next.pageId,c);
 for(const page of status.pages.filter(p=>p.pageId!==c))assert.match(page.reason,/成环/);
 assert.equal(status.budget,6);
 const independent=await run('take',{pageId:c});
 assert.equal(independent.pageId,c);
 const fail=await run('fail',{pageId:c,ticket:independent.ticket,reason:'仅验证独立领取'});
 assert.equal(fail.remaining,6);
 await identify(a);
 await identify(b,a);
 const checked=await freeze('produce',[b,a]),resumed=await f.action(checked)('status');
 assert.equal(resumed.next.pageId,a);
 assert.equal(resumed.budget,6);
 assert.equal(resumed.pages.every(p=>p.used===0),true);
});

test('增量共用的正常版未通过时独立锁标仍能按本页预算制作',async t=>{
 const f=await family(t,2,true),{ok,path,pageIds:[a,b]}=f;
 const freeze=async stage=>f.action(await ok(path+'/freeze',{operationId:randomUUID(),stage,pageIds:[b],scopeDigest:(await ok(path+'/scope')).scopeDigest}));
 const observe=await freeze('observe'),{ticket}=await observe('take',{pageId:b});
 const m=await observe('prepare',{pageId:b,ticket});
 const {adoptionFixtureList}=await import('../../test-support/image-version-restoration-fixture.js');
 const list=adoptionFixtureList+'| C02 | 独立锁标 | 仅金锁排除底板 | 单图 | lock |\n';
 const listPath=m.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 await writeFile(listPath,list);
 const decision={pageId:a,sourceId:'C01',componentId:'C01',action:'reuse',referenceBBox:[4,3,34,25],z:0,
  instanceDetails:[{presentation:{grayscale:1}}],evidence:'同一底板程序置灰'};
 await observe('publish',{pageId:b,ticket,observation:{listPath,listSha256:digest(list),planDigest:m.incremental.digest,decisions:[decision],
  observations:[{componentId:'C02',referenceBBox:[6,7,17,16],z:2,evidence:'单独锁标',includes:'锁标',excludes:'按钮',
   instanceDetails:[{owner:'sign-in-panel',ownerInstance:0,z:2}],status:'observed',observationMethod:'actual-image-review'}]}});
 const produce=await freeze('produce');
 const next=await produce('take',{pageId:b});
 assert.equal(next.limit,4);
 const packet=await produce('prepare',{pageId:b,ticket:next.ticket,confirmed:true});
 assert.ok(packet.taskId);
 const child=(await ok(f.projectPath)).canvasComponentLists.find(l=>l.pageId===b);
 assert.deepEqual(child.approvals.at(-1).componentIds,['C02']);
 assert.equal((await produce('status')).pages[0].used,0);
});

test('一键制作按配色计划冻结一件生成和一件本机派生，失败或未知仅等待原组回执',async t=>{
 const f=await assemblyFixture(t,false,true);
 const plan=await f.preview();
 assert.equal(plan.budget,6);
 assert.equal(plan.details[0].fresh,1);
 assert.deepEqual(plan.details[0].recolor,[{id:'C02',baseId:'C01',target:'#269e58'}]);
 const job=await f.freeze(plan),act=f.control(job),{ticket}=await act('next');
 const pack=await act('prepare',{ticket});
 const {scope}=JSON.parse(await readFile(pack.packagePath));
 assert.deepEqual(scope.componentIds,['C01']);
 assert.deepEqual(scope.phaseCallLimits,{direct:1,solid:2,alpha:2});
 const {syntheticComponent}=await import('../../test-support/creative-assembly-fixture.js');
 const retry=await syntheticComponent(f.ok,pack,{owner:assemblyOwner,reject:true});
 assert.equal(retry.prepared.phase,'solid');
 const pending=await act('sync',{ticket});
 assert.equal(pending.paused,false);
 assert.equal(pending.generationApproval.usable,false);
 assert.equal(pending.pages[0].state,'running');
 assert.equal(pending.pages[0].used,2);
 assert.match(pending.pages[0].reason,/C01.*C02/);
 assert.equal((await act('sync',{ticket})).remaining,4);
 await act('prepare',{ticket},409);
});

test('一键制作按配色合格回执继续还原与适配，整组只消耗母版额度',async t=>{
 const f=await assemblyFixture(t,false,true);
 const job=await f.freeze(await f.preview()),act=f.control(job),{ticket}=await act('next');
 const pack=await act('prepare',{ticket});
 const {syntheticComponent}=await import('../../test-support/creative-assembly-fixture.js');
 const finish=await syntheticComponent(f.ok,pack,{owner:assemblyOwner});
 assert.equal(finish.qualified,1);
 assert.deepEqual(finish.variants.map(v=>[v.id,v.status]),[['C02','ready']]);
 const synced=await act('sync',{ticket});
 assert.equal(synced.pages[0].phase,'restore');
 for(const phase of ['restore','adapt']){
  const n=await act('next');
  assert.equal(n.phase,phase);
  await act('prepare',{ticket:n.ticket});
 }
 const done=await act('status');
 assert.equal(done.pages[0].state,'completed');
 assert.equal(done.remaining,5);
 assert.equal(done.pages[0].used,1);
 const before=await f.ok(f.projectPath);
 await f.bind(null);
 const repeat=await f.ok('/api/canvas/component-production/sync',{requestId:finish.requestId});
 const after=await f.ok(f.projectPath);
 assert.equal(repeat.summary.reserved_calls,1);
 assert.equal(repeat.variants[0].versionId,finish.variants[0].versionId);
 assert.deepEqual(after.versions,before.versions);
 assert.deepEqual(after.canvasComponentLists,before.canvasComponentLists);
});

test('工程增量签到清单按四实例两配色两灰态只预算一个母版，拒绝过期方案',async t=>{
 const f=await family(t,2,true,assemblyOwner),{ok,path,pageIds:[,pageId]}=f;
 const pack=await ok(path+'/freeze',{stage:'observe',pageIds:[pageId],operationId:randomUUID(),scopeDigest:(await ok(path+'/scope')).scopeDigest});
 const work=f.action(pack),{ticket}=await work('take',{pageId}),m=await work('prepare',{pageId,ticket});
 const {adoptionFixtureList}=await import('../../test-support/image-version-restoration-fixture.js');
 const listing=adoptionFixtureList+'| C02 | 绿色底板 | 连续边框 | 透明PNG | panel-green |\n';
 const listPath=m.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 await writeFile(listPath,listing);
 const palette={group:'sign',difference:'color',target:'#4b81bf',evidence:'金边相同，仅底板颜色不同'};
 const blue={componentId:'C01',referenceBBox:[4,3,34,25],z:1,includes:'连续边框',excludes:'数字',evidence:'底板轮廓',
  status:'observed',observationMethod:'actual-image-review',palette,repeatBoxes:[[4,30,34,52]],
  instanceDetails:[{placementId:'A',interactable:true},{placementId:'B',interactable:false,presentation:{grayscale:1}}]};
 const green={...blue,componentId:'C02',referenceBBox:[40,3,70,25],repeatBoxes:[[40,30,70,52]],palette:{...palette,target:'#269e58'},
  instanceDetails:[{placementId:'C',completeness:.8},{placementId:'D',interactable:true,presentation:{grayscale:1}}]};
 const observation={listPath,listSha256:digest(listing),observations:[blue,green],planDigest:m.incremental.digest,decisions:[]};
 await work('publish',{pageId,ticket,observation:{...observation,planDigest:'0'.repeat(64)}},409);
 await work('publish',{pageId,ticket,observation});
 const origin={batchId:pack.batchId,hash:pack.hash};
 const plan=await ok(path+'/assembly-plan',origin);
 assert.deepEqual(plan.pageIds,[pageId],JSON.stringify(plan.skips));
 const [{instances,gray,recolor,fresh}]=plan.details;
 assert.deepEqual({instances,gray,recolor,fresh},{instances:4,gray:2,recolor:[{id:'C02',baseId:'C01',target:'#269e58'}],fresh:1});
 assert.equal(plan.budget,6);
 assert.equal((await work('status')).pages[0].used,0);
});

test('工程增量引用父页已交付母版，子页只新增绿色配方与灰态，无需新增调用',async t=>{
 const f=await family(t,2,true,assemblyOwner),{ok,path,pageIds:[a,b]}=f;
 const {adoptionFixtureList,qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 const palette={group:'sign',difference:'color',target:'#4b81bf',evidence:'金边和透明轮廓一致'};
 const api='/api/canvas/component-observation',rest='/api/canvas/component-restoration';
 const prepared=await ok(api+'/prepare',f.target);
 const blue={componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',evidence:'底板轮廓',
  status:'observed',observationMethod:'actual-image-review',palette};
 await ok(api+'/publish',{target:prepared.target,listPath:prepared.list.filePath,listSha256:digest(adoptionFixtureList),observations:[blue]});
 await qualifyRestorationComponent({ok,...f.target,directory:f.root});
 const {restoration}=await ok(rest+'/state?'+new URLSearchParams(f.target));
 const {project}=await ok(rest+'/generate',{...f.target,versionId:restoration.versionId,revision:(await ok(f.projectPath)).revision});
 const original=project.pages.find(p=>p.id===a).instances.find(i=>i.restorationMember);
 const pack=await ok(path+'/freeze',{stage:'observe',pageIds:[b],operationId:randomUUID(),scopeDigest:(await ok(path+'/scope')).scopeDigest});
 const work=f.action(pack),{ticket}=await work('take',{pageId:b}),m=await work('prepare',{pageId:b,ticket});
 const listing=adoptionFixtureList+'| C02 | 绿色底板 | 连续边框 | 透明PNG | panel-green |\n';
 const listPath=m.filePath.replace(/\.[^.]+$/,'(组件列表).md');
 await writeFile(listPath,listing);
 const decision={pageId:a,sourceId:'C01',componentId:'C01',action:'layout',referenceBBox:[4,3,34,25],z:1,
  instanceDetails:[{placementId:'A',interactable:true},{placementId:'B',interactable:false,presentation:{grayscale:1}}],
  repeatBoxes:[[4,30,34,52]],evidence:'同款仅程序置灰'};
 const green={...blue,componentId:'C02',referenceBBox:[40,3,70,25],repeatBoxes:[[40,30,70,52]],palette:{...palette,target:'#269e58'},
  instanceDetails:[{placementId:'C',completeness:.8},{placementId:'D',interactable:true,presentation:{grayscale:1}}]};
 await work('publish',{pageId:b,ticket,observation:{listPath,listSha256:digest(listing),observations:[green],
  planDigest:m.incremental.digest,decisions:[decision]}});
 const origin={batchId:pack.batchId,hash:pack.hash},plan=await ok(path+'/assembly-plan',origin);
 assert.deepEqual(plan.pageIds,[b],JSON.stringify(plan.skips));
 assert.equal(plan.budget,0);
 const job=await ok(path+'/freeze',{operationId:plan.operationId,stage:'assemble',pageIds:[b],scopeDigest:plan.scopeDigest,
  assembleFrom:origin,planHash:plan.planHash,batchLimit:0,authorizeGeneration:false});
 const run=f.action(job);
 for(const phase of ['produce','restore','adapt']){
  const take=await run('next');
  assert.equal(take.phase,phase);
  await run('prepare',{pageId:b,ticket:take.ticket});
 }
 const done=await run('status');
 assert.equal(done.pages[0].state,'completed',done.pages[0].reason);
 assert.equal(done.pages[0].used,0);
 const reloaded=await ok(f.projectPath+'/open',{});
 const derived=reloaded.versions.find(v=>v.origin==='recolor');
 assert.equal(derived.recipe.baseVersionId,original.versionId);
 const route=f.projectPath+'/pages/'+b+'/image-version-canvas';
 const node=(await ok(route)).nodes.find(n=>n.kind==='layered');
 const {layout}=await ok(route+'/nodes/'+node.id+'/versions/'+node.versionId+'/layers');
 assert.deepEqual(layout.layers.map(l=>[l.placementId,l.versionId]).sort(),[['A',original.versionId],['B',original.versionId],['C',derived.id],['D',derived.id]]);
});
