import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {prepareImageVersionAdoption,prepareAdoptionRestoration} from '../../test-support/image-version-restoration-fixture.js';

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-style-batch-'))),service=new ProjectService(join(root,'projects'));
 const {origin,server}=await startTestServer(()=>createEditorServer({service,root:service.root}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function ok(path,body,status=200){
  const r=await fetch(new URL(path,origin),{method:body?'POST':'GET',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
  assert.equal(r.status,status,path+' '+result?.error);return result;
 }
 const f=await prepareImageVersionAdoption({ok,origin,directory:root});
 const rules={palette:'金色',shape:'圆形',material:'铜',effects:'外发光'};
 const {style}=await service.globalStyles.create(service.current(f.projectId),{operationId:randomUUID(),name:'战役',rules},async()=>({
  source:{projectId:f.projectId,pageId:f.pageId},sources:[{name:'示例',bytes:solidPng(80,60,55)}],validate(){}}));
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
 const ready=await act('prepare',{ticket:again.ticket,confirmed:true});
 assert.equal(ready.budget.remaining,1);assert.equal(ready.budget.used,0);
 assert.equal((await act('prepare',{ticket:again.ticket,confirmed:true})).requestId,ready.requestId);
 assert.equal((await ok(path+'/task?batchId='+pack.batchId)).used,0);
});

async function takePage(f,stage){
 const {ok,path,pageId}=f,plan=await ok(path+'/scope');
 const pack=await ok(path+'/freeze',{operationId:randomUUID(),stage,scopeDigest:plan.scopeDigest,pageIds:[pageId],explicitIds:[pageId]});
 const act=(action,extra={},status=200)=>ok(path+'/control',{batchId:pack.batchId,hash:pack.hash,action,pageId,...extra},status);
 const {ticket}=await act('take');
 return {plan,pack,run:(action='prepare',extra={},status)=>act(action,{ticket,...extra},status),read:()=>ok(path+'/task?batchId='+pack.batchId)};
}
test('识别直接复用原图和内置批次，恢复时返回同一工作流、分析目标和领取凭据',async t=>{
 const f=await fixture(t),work=await takePage(f,'observe');
 const prepared=await work.run();
 assert.equal(prepared.analysisTarget.pageId,f.pageId);
 assert.ok(prepared.workflowRoot&&prepared.publish);
 assert.deepEqual((await work.run()).analysisTarget,prepared.analysisTarget);
 assert.equal((await work.run('sync')).pages[0].state,'running');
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
 assert.equal(page.$('#creative-check-'+f.pageId).checked,false);
 const check=page.$('#creative-check-'+f.pageId);check.checked=true;check.onchange();
 await page.click('#creative-copy');
 await page.waitFor(()=>page.$('#creative-prompt').value?.includes(f.projectId),'复制内容');
 const text=page.$('#creative-prompt').value;
 await page.click('#creative-close');
 assert.equal(page.$('#creative-batch').open,false);
 await page.click('#creative-batch-open');
 await page.waitFor(()=>page.$('#creative-prompt').value===text,'接续');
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
 const plan=await ok(path+'/scope'),pack=await ok(path+'/freeze',{stage:'produce',operationId:randomUUID(),scopeDigest:plan.scopeDigest,pageIds:[f.pageId,pageId]});
 await qualifyRestorationComponent({ok,...f.target,directory:f.root});
 const act=(action,extra={})=>ok(path+'/control',{batchId:pack.batchId,hash:pack.hash,action,pageId,...extra});
 const {ticket}=await act('take');
 const result=await act('prepare',{ticket,confirmed:true});
 assert.equal(result.pages?.[1].state,'completed');
 const progress=await ok(path+'/task?batchId='+pack.batchId);
 assert.equal(progress.items[1].reused[0].pageId,f.pageId);
 assert.equal(progress.used,0);
 assert.equal((await ok(path+'/scope')).pages[1].complete,true);
});

test('连续流程按原工作流接回合成候选，逐段交接同一新图版，保留采用状态',async t=>{
 const {writeFile}=await import('node:fs/promises'),{execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const {adoptionFixtureList,qualifyRestorationComponent}=await import('../../test-support/image-version-restoration-fixture.js');
 const f=await fixture(t);await f.bind(f.style);
 const w=await takePage(f,'full'),ready=await w.run('prepare',{confirmed:true});
 const {resources,manifestPath,stem}=ready,planPath=join(f.root,'受控计划.json');
 const invoke=(file,...args)=>promisify(execFile)(process.env.LAYERSCENE_PYTHON||'python',['-B',resources['scripts/'+file+'.py'],...args],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const skill=(...args)=>invoke('ui_style_job',...args);
 await writeFile(planPath,JSON.stringify({route:'first_redraw',method:'full_screen_generate',tool:'image_gen',
  scope:'受控合成回执',base_compatibility:'测试色块',edit_object:ready.source.path}));
 // 仅登记隔离临时账本，回执使用本地纯色 PNG。
 const {dispatch}=await w.run('begin',{confirmed:true,planPath});
 assert.ok(dispatch.maySubmit);
 assert.equal((await w.run('begin',{confirmed:true,planPath})).dispatch.maySubmit,false);
 const raw=join(f.root,'受控回执.png');await writeFile(raw,solidPng(80,60,72));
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
 await act('retry');
 assert.ok(!(await act('status')).pages[1].take);
 await act('take',{pageId:second.pageId},409);
 await act('resume');
 assert.ok((await act('status')).pages[1].take);
});
