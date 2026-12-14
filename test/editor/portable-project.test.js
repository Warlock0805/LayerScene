import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, rename, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { ProjectService } from '../../src/editor/project-service.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { createVisualDrafts } from '../../src/editor/visual-drafts.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createEditorServer } from '../../src/editor/server.js';
import { startTestServer } from '../../test-support/test-server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { formalStyleFixture } from '../../test-support/formal-style-fixture.js';
import { createStylePages } from '../../src/editor/style-pages.js';

const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t,{cleanup=true,width=512,height=512}={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-portable-'));if(cleanup)t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(join(root,'source')),p=await service.create({name:'多页面可编辑工程',width,height});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await service.importPng(p.id,{name:'木牌',bytes:png});await service.addText(p.id,{content:'领取',role:'ordinary'});
 await service.createPage(p.id,{operationId:'second',name:'详情',width:720,height:1280});
 await service.addText(p.id,{pageId:service.current(p.id).pages[1].id,content:'100',role:'value'});await service.save(p.id);
 return {root,service,p,png};
}

test('完整备份排除本机长消息文件及其中回写凭据', async t => {
 const {service,p}=await fixture(t);
 const directory=join(service.directory(p.id),'exports','.component-requests','queue-messages');
 await mkdir(directory,{recursive:true});
 await writeFile(join(directory,'request.txt'),'本机完整协议 callback.token=local-only-secret');
 const archive=await service.backupProject(p.id);
 assert.equal(JSON.stringify(archive).includes('local-only-secret'),false);
 assert.equal(archive.files.some(file=>file.path.includes('.component-requests')),false);
});

test('完整备份保留工作流档案并排除本机互斥锁及其mutation标记，导入不携带执行锁',async t=>{
 const {root,service,p}=await fixture(t),directory=join(service.directory(p.id),'generation','controlled-workflow','workflow');await mkdir(directory,{recursive:true});
 for(const [name,value]of [['.workflow.lock','原执行锁'],['.workflow.lock.mutation','0'],['.workflow-operation.lock','原操作锁'],['.workflow-operation.lock.mutation','0'],['history.json','{"status":"saved"}']])await writeFile(join(directory,name),value);
 const archive=await service.backupProject(p.id);
 assert.equal(archive.files.some(f=>f.path.endsWith('.lock')||f.path.endsWith('.lock.mutation')),false);
 assert.equal(archive.omitted.filter(f=>f.path.startsWith('generation/')).length,4);assert.ok(archive.files.some(f=>f.path.endsWith('/history.json')));
 const copy=new ProjectService(join(root,'copy')),{project}=await copy.importProject({archive}),next=await copy.backupProject(project.id);
 assert.equal(next.files.some(f=>f.path.endsWith('.lock')||f.path.endsWith('.lock.mutation')),false);assert.ok(next.files.some(f=>f.path.endsWith('/history.json')));
 assert.equal(await readFile(join(directory,'.workflow.lock.mutation'),'utf8'),'0');
});

test('完整备份迁入另一目录后原目录不可用，页面文字原图与独立编辑保存重开保持',async t=>{
 const {root,service,p,png}=await fixture(t),before=structuredClone(service.current(p.id));
 const archive=await service.backupProject(p.id);
 const migrated=new ProjectService(join(root,'destination'));
 const result=await migrated.importProject({archive});
 assert.notEqual(result.project.id,p.id);assert.deepEqual(result.project.pages,before.pages);
 assert.deepEqual(result.project.versions,before.versions);assert.deepEqual(await migrated.asset(result.project.id,before.versions[0].id),png);
 await rename(join(root,'source'),join(root,'source-unavailable'));
 const text=before.pages[0].instances.find(n=>n.type==='text');
 await migrated.updateText(result.project.id,text.id,{content:'继续'});await migrated.save(result.project.id);
 const reopened=await new ProjectService(join(root,'destination')).open(result.project.id);
 assert.equal(reopened.pages[0].instances.find(n=>n.id===text.id).content,'继续');
 assert.equal(JSON.parse(await readFile(join(root,'source-unavailable',p.id,'project.json'),'utf8')).pages[0].instances.find(n=>n.id===text.id).content,'领取');
});

test('迁移副本脱离原目录后沿用冻结视觉依据继续核对和应用装配',async t=>{
 const f=await formalStyleFixture(t),archive=await f.service.backupProject(f.id),copy=new ProjectService(join(f.root,'copy'));
 const {project}=await copy.importProject({archive}),batch=copy.current(project.id).sceneAssembly.batches[0],source=structuredClone(batch.source);
 await rename(f.service.directory(f.id),f.service.directory(f.id)+'-unavailable');
 const plan=await copy.planAssembly(project.id,{...batch.plans.at(-1),evidence:'迁移后重新核对冻结视觉依据',images:batch.plans.at(-1).images.map(image=>({...image,placeExisting:true,placement:{...image.placement,x:12}}))});
 const applied=await copy.applyAssembly(project.id,{batchId:batch.id,planDigest:plan.digest,operationId:'migrated-layout'});
 assert.equal(applied.project.pages[0].instances.find(n=>n.id===f.binding.instanceId).x,12);
 assert.equal(applied.state.members[0].status,'placed');
 assert.deepEqual(copy.current(project.id).sceneAssembly.batches[0].source,source,'路径映射不改写冻结历史');
 const reopened=await new ProjectService(join(f.root,'copy')).open(project.id);
 assert.equal(reopened.pages[0].instances.find(n=>n.id===f.binding.instanceId).x,12);
 assert.deepEqual(await readFile(join(copy.directory(project.id),f.reference.file)),f.png);
});

test('迁移装配的本地视觉依据缺失或损坏时保护页面，原目录可用也不替代副本依赖',async t=>{
 const f=await formalStyleFixture(t),archive=await f.service.backupProject(f.id),copy=new ProjectService(join(f.root,'copy'));
 const {project}=await copy.importProject({archive}),batch=copy.current(project.id).sceneAssembly.batches[0];
 const plan=await copy.planAssembly(project.id,{...batch.plans.at(-1),evidence:'副本布局需使用本地冻结原图'}),before=structuredClone(copy.current(project.id).pages);
 const path=join(copy.directory(project.id),f.reference.file),apply=()=>copy.applyAssembly(project.id,{batchId:batch.id,planDigest:plan.digest,operationId:'copy-damaged-source'});
 await writeFile(path,'corrupt-reference');await assert.rejects(apply(),/素材摘要不符/);
 assert.deepEqual(copy.current(project.id).pages,before);
 await rm(path);await assert.rejects(apply(),/素材文件待恢复/);
 assert.deepEqual(copy.current(project.id).pages,before);
 assert.deepEqual(await readFile(f.reference.path),f.png,'原工程完整但不作为副本缺件回退');
 await writeFile(path,f.png);await apply();
 assert.deepEqual(copy.current(project.id).sceneAssembly.batches[0].source,batch.source);
});

test('源工程原skill实际本地合格事务可只读归档，迁移后脱离旧根复用且原文件时间字节不变',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-portable-authority-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(join(root,'source')),p=await service.create({name:'原skill归档',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{name:'source.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板，排除普通文字',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=planning.state(p.id).draft;await planning.approve(p.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'受控本地事务一次内停止',actor:'user',purpose:'production'});
 const gen=createComponentGeneration(service),input={requestId:'controlled-one',text:'受控本地事务，不调用图片工具',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:planning.state(p.id).approvals[0].id,componentId:'C01',maxCalls:1}},record={...input,...await gen.hooks.prepareRequest(input),status:'queued'};await gen.hooks.onRecordChange(record);
 let n=0;const op=(operation,args={})=>gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`test-${++n}`,operation,arguments:args}});
 const reference=await op('reference',{box:[0,0,png.readUInt32BE(16),png.readUInt32BE(20)]}),keys=['subject','geometry','appearance','details','exclusions','completion','effects'];
 const initialized=await op('initialize',{identity:{...reference.authority,observation:{status:'observed',location:'受控夹具全图',reference_sha256:reference.authority.reference_sha256},visual_spec:Object.fromEntries(keys.map(k=>[k,k==='exclusions'?'排除普通文案与周围其他图形':'受控夹具已指定的结构外观边界事实'])),effects_kind:'none'},fallback:{background:'black',reason:'受控夹具浅色边缘黑底对比'}});
 const work=(await op('advance',{ready:{executor:'controlled-local-only',storage_verified:true}})).work,raw={image_url:`data:image/png;base64,${png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));
 await op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(JSON.stringify(raw)),expected_image_sha256:hash(png),forwarded:true});
 await op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控夹具外部观察，不代表真实生图',candidate_sha256:hash(png),identity_sha256:initialized.authority.identity_sha256,checks:Object.fromEntries(keys.map(k=>[k,{status:'pass',observed:'受控夹具每项明确预期满足'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(k=>[k,{status:'pass',observed:'受控夹具原尺寸透明边界预期'}]))},output:{mode:'透明PNG',status:'pass',details:'本地协议受控夹具不代表真实模型质量'}}});
 const done=await gen.hooks.completeRequest(record,{result:{taskId:record.context.id}}),version=done.project.versions[0];
 const runtimePath=join(record.context.taskDirectory,'workflow','layerscene-runtime.json'),runtime=await readFile(runtimePath);await writeFile(runtimePath,'{}');
 const blocked=await service.backupProject(p.id);assert.match(blocked.qualifications[0].error??'',/运行库|版本/);await writeFile(runtimePath,runtime);
 const captured=[];async function collect(dir){for(const item of await readdir(dir,{withFileTypes:true})){const path=join(dir,item.name);if(item.isDirectory())await collect(path);else captured.push({path,bytes:await readFile(path),mtime:(await stat(path)).mtimeMs});}}await collect(service.directory(p.id));
 const archive=await service.backupProject(p.id);assert.equal(archive.qualifications.length,1);assert.equal(archive.qualifications[0].error,undefined);
 assert.ok(archive.files.some(f=>f.path.includes('/evidence/transport/')));
 await t.test('旧有效备份的单字节mutation标记只进入惰性历史，副本再备份迁移仍按原合格档案复用',async()=>{
  const markers=captured.filter(f=>/\.workflow(?:-operation)?\.lock\.mutation$/.test(f.path));assert.deepEqual(new Set(markers.map(f=>f.path.split(/[\\/]/).at(-1))),new Set(['.workflow.lock.mutation','.workflow-operation.lock.mutation']));
  const legacy=structuredClone(archive),legacyPaths=markers.map(f=>f.path.slice(service.directory(p.id).length+1).replaceAll('\\','/'));
  for(const [i,file]of markers.entries()){assert.deepEqual(file.bytes,Buffer.from('0'));legacy.files.push({path:legacyPaths[i],sha256:hash(file.bytes),size:file.bytes.length,base64:file.bytes.toString('base64'),aliases:[file.path]});}
  legacy.qualifications[0].dependencies.push(...legacyPaths);reseal(legacy);
  const reader=new ProjectService(join(root,'legacy-copy')),{project:legacyProject}=await reader.importProject({archive:legacy}),legacyId=legacyProject.id;
  assert.equal((await reader.readQualifiedDelivery(legacyId,version)).summary.qualification.all_qualified,true);assert.deepEqual(await reader.asset(legacyId,version.id),png);
  for(const path of legacyPaths)await assert.rejects(stat(join(reader.directory(legacyId),path)),{code:'ENOENT'});
  const gen=createComponentGeneration(reader);await assert.rejects(gen.hooks.prepareRequest({requestId:'legacy-copy-stolen',context:{projectId:legacyId,approvalId:record.context.approval.id,componentId:'C01'}}),/历史批准|原工程/);
  const localMarker=join(reader.directory(legacyId),'.portable','history',legacy.id,legacyPaths[0]);assert.deepEqual(await readFile(localMarker),Buffer.from('0'));
  await writeFile(localMarker,'corrupted');const damaged=await reader.backupProject(legacyId);assert.match(damaged.qualifications[0].error,/摘要|依赖/);await writeFile(localMarker,'0');
  const next=await reader.backupProject(legacyId);assert.equal(next.qualifications[0].error,undefined);assert.equal(next.files.some(f=>f.path.endsWith('.lock.mutation')),false);assert.equal(next.qualifications[0].dependencies.some(path=>path.endsWith('.lock.mutation')),false);
  const last=new ProjectService(join(root,'legacy-next')),{project:lastProject}=await last.importProject({archive:next});assert.equal((await last.readQualifiedDelivery(lastProject.id,version)).summary.qualification.all_qualified,true);assert.deepEqual(await last.asset(lastProject.id,version.id),png);
  for(const path of legacyPaths)for(const bytes of [Buffer.from('1'),Buffer.from('00'),Buffer.from('{"callbackToken":"secret"}')]){const invalid=structuredClone(legacy),file=invalid.files.find(f=>f.path===path);Object.assign(file,{sha256:hash(bytes),size:bytes.length,base64:bytes.toString('base64')});await assert.rejects(reader.importProject({archive:reseal(invalid)}),/mutation|标记|锁/);}
 });
 for(const file of captured){assert.deepEqual(await readFile(file.path),file.bytes);assert.equal((await stat(file.path)).mtimeMs,file.mtime);}
 const migrated=new ProjectService(join(root,'destination')),{project}=await migrated.importProject({archive});await rename(join(root,'source'),join(root,'source-unavailable'));
 const placed=await migrated.placeVersion(project.id,{pageId:project.pages[0].id,componentId:version.componentId,versionId:version.id,operationId:'archived-official'});
 assert.equal(placed.pages[0].instances.length,2);assert.deepEqual(await migrated.asset(project.id,version.id),png);
 const resumedPlanning=createReferencePlanning(migrated),fresh=await resumedPlanning.hooks.prepareRequest({text:'独立副本新分析',context:{projectId:project.id,pageId:project.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 assert.equal(fresh.context.references[0].path,join(migrated.directory(project.id),ref.file));
 const originalApprovals=structuredClone(migrated.current(project.id).referencePlanning.approvals);
 await resumedPlanning.approve(project.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'受控独立副本新范围单独批准',actor:'user',purpose:'production'});
 assert.deepEqual(migrated.current(project.id).referencePlanning.approvals.slice(0,-1),originalApprovals);
 const freshApproval=migrated.current(project.id).referencePlanning.approvals.at(-1);assert.equal(freshApproval.references[0].path,join(migrated.directory(project.id),ref.file));
 const freshGeneration=createComponentGeneration(migrated),prepared=await freshGeneration.hooks.prepareRequest({requestId:'fresh-copy-only',text:'受控副本新预算准备，不派发',context:{projectId:project.id,pageId:project.pages[0].id,approvalId:freshApproval.id,componentId:'C01',maxCalls:1}});assert.equal(prepared.context.projectId,project.id);assert.equal(prepared.context.source.path,join(migrated.directory(project.id),ref.file));
 const copyAgain=await migrated.backupProject(project.id),third=new ProjectService(join(root,'third')),{project:thirdProject}=await third.importProject({archive:copyAgain});
 assert.equal(thirdProject.pages[0].instances.length,2);assert.equal(copyAgain.qualifications[0].error,undefined);
});

function reseal(archive) {delete archive.digest;archive.digest=hash(JSON.stringify(archive));return archive;}

test('备份拒绝路径逃逸、大小写重复、损坏与认证文件；导入写失败保护原数据',async t=>{
 const {root,service,p}=await fixture(t),source=await readFile(join(service.directory(p.id),'project.json'));
 await mkdir(join(service.directory(p.id),'.component-requests'));await writeFile(join(service.directory(p.id),'.component-requests','secret.json'),'live-bearer-secret');
 const archive=await service.backupProject(p.id);assert.equal(JSON.stringify(archive).includes('live-bearer-secret'),false);
 const destination=new ProjectService(join(root,'destination'));
 for(const path of ['../outside.json','/absolute.json','C:/outside.json','a\\b.json','assets/CON.png','assets/trailing.','generation/.workflow.lock','.component-requests/token.json']){
  const bad=structuredClone(archive);bad.files[0].path=path;reseal(bad);await assert.rejects(destination.importProject({archive:bad}),/路径|文件/);
 }
 const duplicate=structuredClone(archive);duplicate.files.push({...duplicate.files[0],path:duplicate.files[0].path.toUpperCase()});await assert.rejects(destination.importProject({archive:reseal(duplicate)}),/冲突/);
 const upperGeneration=structuredClone(archive),history=Buffer.from('{}');upperGeneration.files.push({path:'GENERATION/history/receipt.json',sha256:hash(history),size:history.length,base64:history.toString('base64'),aliases:[join(root,'source-history.json')]});const recovered=await destination.importProject({archive:reseal(upperGeneration)}),rebackup=await destination.backupProject(recovered.project.id);assert.ok(rebackup.files.some(f=>f.path.includes('/GENERATION/history/receipt.json')));assert.equal(rebackup.files.some(f=>f.path==='GENERATION/history/receipt.json'),false);
 const corrupt=structuredClone(archive);corrupt.files[0].sha256='0'.repeat(64);await assert.rejects(destination.importProject({archive:reseal(corrupt)}),/损坏/);
 const secret=structuredClone(archive);const bytes=Buffer.from(JSON.stringify({tokenDigest:'secret'}));secret.files.push({path:'references/auth.json',sha256:hash(bytes),size:bytes.length,base64:bytes.toString('base64'),aliases:[join(root,'source-auth.json')]});
 await assert.rejects(destination.importProject({archive:reseal(secret)}),/认证|凭据/);
 const activePath=structuredClone(archive),projectFile=activePath.files.find(f=>f.path==='project.json'),unsafe=JSON.parse(Buffer.from(projectFile.base64,'base64'));unsafe.referencePlanning={references:[{id:randomUUID(),file:'../outside.png',path:join(root,'outside.png'),sha256:hash(Buffer.from('private'))}]};const badProject=Buffer.from(JSON.stringify(unsafe));Object.assign(projectFile,{base64:badProject.toString('base64'),sha256:hash(badProject),size:badProject.length});await assert.rejects(destination.importProject({archive:reseal(activePath)}),/路径|引用/);
 await writeFile(join(root,'blocked-root'),'existing-user-file');await assert.rejects(new ProjectService(join(root,'blocked-root')).importProject({archive}));
 assert.equal(await readFile(join(root,'blocked-root'),'utf8'),'existing-user-file');assert.deepEqual(await readFile(join(service.directory(p.id),'project.json')),source);
 assert.equal((await destination.list()).length,1);
});

test('缺失与损坏依赖定位到具体素材和记录，恢复失败返回入口，其他页面仍可编辑',async t=>{
 const {root,service,p}=await fixture(t),live=service.current(p.id),taskId=randomUUID(),taskRoot=join(service.directory(p.id),'generation',taskId);
 await mkdir(taskRoot,{recursive:true});await writeFile(join(taskRoot,'history.json'),'original-review');
 const archive=await service.backupProject(p.id),copy=new ProjectService(join(root,'destination')),{project}=await copy.importProject({archive});
 const index=JSON.parse(await readFile(join(copy.directory(project.id),'.portable','index.json'),'utf8')),history=index.files.find(f=>f.path.endsWith(`/generation/${taskId}/history.json`));
 await rm(join(copy.directory(project.id),live.versions[0].originalFile));await writeFile(join(copy.directory(project.id),history.path),'corrupt-review');
 const reopened=await copy.open(project.id),status=await copy.recoveryStatus(project.id);
 assert.match(reopened.warnings.join(' '),/素材缺失/);assert.ok(status.issues.some(i=>i.versionId===live.versions[0].id));assert.ok(status.issues.some(i=>i.path===history.path));
 const text=live.pages[1].instances[0];await copy.updateText(project.id,text.id,{content:'200'},live.pages[1].id);await copy.save(project.id);
 assert.equal(copy.current(project.id).pages[1].instances[0].content,'200');
 const bad=structuredClone(archive);bad.files.find(f=>f.path==='project.json').base64=Buffer.from('{}').toString('base64');await assert.rejects(copy.importProject({archive:bad}),/摘要|损坏/);
 assert.equal((await copy.list()).length,1);assert.equal((await service.list()).length,1);
});

test('无工程从顶部唯一备份入口导入独立副本，失败保留文件并可返回工程列表',async t=>{
 const {service,p}=await fixture(t),archive=await service.backupProject(p.id),original=structuredClone(service.current(p.id)),envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin});t.after(()=>page.dispose());
 assert.equal(page.$('#backup-button').disabled,false);
 assert.equal(page.$('#home').querySelector('#project-archive-file'),null);
 page.$('#project-more').open=true;
 await page.click('#backup-button');assert.equal(page.$('#portable-project').hidden,false);assert.equal(page.$('#portable-home').hidden,false);
 page.$('#project-more').open=true;
 await page.click('#backup-button');assert.equal(page.$('#portable-home').hidden,false);assert.equal(page.$('#portable-home').querySelector('#portable-project')?.id,'portable-project');
 assert.match(page.$('#portable-status').textContent,/打开工程.*备份|导入.*副本/);assert.equal(page.$('#portable-create').disabled,true);
 const input=page.$('#project-archive-file');assert.equal(page.$('#portable-project').querySelector('#project-archive-file'),input);
 input.files=[{text:async()=>'{broken'}];input.value='损坏.layerscene.json';await input.onchange();await page.idle();
 assert.match(page.$('#notice').textContent,/备份|JSON/);assert.equal(input.value,'损坏.layerscene.json');assert.equal(page.$('#portable-project').hidden,false);
 await page.click('#portable-back');assert.equal(page.$('#home').hidden,false);assert.equal(page.$('#portable-home').hidden,true);assert.equal(page.document.activeElement?.id,'project-more-toggle');
 page.$('#project-more').open=true;
 await page.click('#backup-button');input.files=[{text:async()=>JSON.stringify(archive)}];await input.onchange();await page.idle();
 assert.equal(page.$('#editor').hidden,false);assert.equal(page.$('#portable-home').hidden,true);assert.match(page.$('#project-title').textContent,/恢复副本/);
 assert.deepEqual(service.current(p.id),original);assert.equal((await service.list()).length,2);assert.equal(envelopes.length,0);
});

test('真实编辑器脚本从备份入口下载完整包，统一面板导入副本，失败输入保留可返回',async t=>{
 const {service,p}=await fixture(t),{server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:p.id});assert.ok(page.$('#backup-button'));
 await page.click('#backup-button');assert.equal(page.$('#portable-project').hidden,false);
 await page.click('#portable-create');assert.match(page.$('#portable-status').textContent,/备份已保存到本机备份文件夹/);assert.equal(page.$('#portable-download').hidden,false);
 await page.click('#portable-back');assert.equal(page.$('#portable-project').hidden,true);assert.equal(page.$('#editor').hidden,false);
 await page.returnToProjects();await page.click('#backup-button');const input=page.$('#project-archive-file');
 input.files=[{text:async()=>'{broken'}];await input.onchange();await page.idle();assert.match(page.$('#notice').textContent,/备份|JSON/);assert.equal(page.$('#portable-home').hidden,false);
 const archive=await service.backupProject(p.id);input.files=[{text:async()=>JSON.stringify(archive)}];await input.onchange();await page.idle();
 assert.equal(page.$('#editor').hidden,false);assert.match(page.$('#project-title').textContent,/恢复副本/);assert.match(page.$('#notice').textContent,/恢复/);
 await page.click('#add-text');await page.click('#save-button');assert.equal(page.$('#save-state').textContent,'已保存');
 await page.returnToProjects();assert.equal(page.$('#projects').children.length,2);
});

test('返回工程列表尚未完成时导入入口明确等待，原文件可在就绪后继续且只建立一个副本',async t=>{
 const {service,p}=await fixture(t),archive=await service.backupProject(p.id),{server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:p.id});t.after(()=>page.dispose());
 const gate=page.delayNextResponse({path:'/api/projects?includeDeleted=1',method:'GET'}),returning=page.returnToProjects();await gate.arrived;
 await page.click('#backup-button');
 const input=page.$('#project-archive-file'),file={size:JSON.stringify(archive).length,text:async()=>JSON.stringify(archive)};
 try{assert.equal(input.disabled,true);assert.match(page.$('#notice').textContent,/读取工程列表/);input.files=[file];input.value='原备份.layerscene.json';await input.onchange({target:input});assert.match(page.$('#notice').textContent,/等待.*重新选择|稍后.*重新选择/);assert.equal(input.value,'');}finally{gate.release();await returning;}
 assert.equal(input.disabled,false);input.files=[file];await input.onchange({target:input});await page.idle();assert.match(page.$('#notice').textContent,/恢复为独立副本/);assert.equal(page.$('#editor').hidden,false);await page.returnToProjects();assert.equal(page.$('#projects').children.length,2);
});

test('副本通过顶部保存撤销重做并冷重开，页面导出保留原始PNG与独立文字布局',async t=>{
 const {service,p,png}=await fixture(t,{width:160,height:96}),archive=await service.backupProject(p.id),original=structuredClone(service.current(p.id));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,previewPng:png.toString('base64')});t.after(()=>page.dispose());
 const history=()=>page.$('#history-actions').querySelectorAll('button');assert.ok(history().every(b=>b.disabled));
 for(const id of ['save-button','export-button','conversation-button'])assert.equal(page.$('#'+id).disabled,true);
 await page.click('#backup-button');const input=page.$('#project-archive-file');input.files=[{text:async()=>JSON.stringify(archive)}];await input.onchange();await page.idle();
 const copy=(await service.list()).find(v=>v.id!==p.id),before=(await service.open(copy.id)).pages[0].instances.length;
 await page.click('#canvas-edit-toggle');assert.ok(page.$('#project-layer-editor').open);
 assert.ok(history().every(b=>!b.disabled));await page.click('#add-text');assert.equal(service.current(copy.id).pages[0].instances.length,before+1);
 await page.click('#project-layer-undo');assert.match(page.$('#notice').textContent,/已撤销/);assert.equal(service.current(copy.id).pages[0].instances.length,before);
 await page.click('#project-layer-redo');assert.match(page.$('#notice').textContent,/已重做/);assert.equal(service.current(copy.id).pages[0].instances.length,before+1);
 await page.click('#save-button');assert.equal(page.$('#save-state').textContent,'已保存');
 await page.click('#canvas-edit-return');assert.equal(page.$('#image-version-canvas').hidden,false);
 await page.returnToProjects();assert.ok(history().every(b=>b.disabled));
 const cold=await openEditorPage({origin,projectId:copy.id,previewPng:png.toString('base64')});t.after(()=>cold.dispose());
 await cold.click('#export-button');await cold.click('#export-generate');assert.match(cold.$('#export-status').textContent,/导出已完成/);
 const links=cold.$('#export-files').querySelectorAll('a'),layoutLink=links.find(n=>n.download==='layout.json'),pngLink=links.find(n=>n.download===original.versions[0].id+'.png');
 const html=await(await fetch(origin)).text(),headers={'X-LayerScene-Token':html.match(/name="editor-token" content="([^"]+)"/)[1]};
 assert.ok(layoutLink);const layoutResponse=await fetch(origin+layoutLink.href,{headers});assert.equal(layoutResponse.status,200);const layout=await layoutResponse.json();
 assert.deepEqual(layout.layers.filter(l=>l.type==='text').map(l=>l.content),['领取','文字']);
 const componentLink=pngLink??links.find(n=>n.download.endsWith('.png')&&n.download!=='preview.png');assert.ok(componentLink);const componentResponse=await fetch(origin+componentLink.href,{headers});assert.equal(componentResponse.status,200);assert.deepEqual(Buffer.from(await componentResponse.arrayBuffer()),png);
 await cold.click('#export-back');assert.equal(cold.$('#workflow-panel').hidden,true);assert.equal(cold.$('#editor').hidden,false);
 assert.deepEqual(service.current(p.id),original);assert.equal(service.current(copy.id).pages[0].instances.length,before+1);
});

test('完整备份完成及保存失败恢复操作焦点，主动移焦和返回后的迟到结果保持当前界面',async t=>{
 const {service,p}=await fixture(t),sent=[],{server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin,projectId:p.id,nativeFocus:true}),{$}=page;t.after(()=>page.dispose());
 const openBackup=()=>{$('#project-more').open=true;return page.click('#backup-button');};
 await openBackup();await page.click('#portable-create');assert.match($('#portable-status').textContent,/备份已保存/);assert.equal($('#portable-download').hidden,false);assert.equal(page.document.activeElement?.id,'portable-create');
 let gate=page.delayNextResponse({path:`/api/projects/${p.id}/backup`}),running=page.click('#portable-create');await gate.arrived;
 $('#portable-back').focus();gate.release();await running;assert.equal(page.document.activeElement?.id,'portable-back');
 gate=page.delayNextResponse({path:`/api/projects/${p.id}/backup`});running=page.click('#portable-create');await gate.arrived;await page.click('#portable-back');gate.release();await running;
 assert.equal(page.document.activeElement?.id,'project-more-toggle');assert.equal($('#workflow-panel').hidden,true);
 await openBackup();const file=join(service.directory(p.id),'project.json'),saved=file+'.focus-test-saved';await rename(file,saved);await mkdir(file);
 try{await page.click('#portable-create');assert.match($('#portable-status').textContent,/备份失败/);assert.equal(page.document.activeElement?.id,'portable-create');assert.equal($('#portable-create').disabled,false);}
 finally{await rm(file,{recursive:true});await rename(saved,file);}
 assert.equal(sent.length,0);
});

test('HTTP完整备份与导入要求本机写入认证；原副本分别打开，损坏包能回到工程入口',async t=>{
 const {root,service,p}=await fixture(t),envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部队列',async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 assert.equal((await fetch(origin+`/api/projects/${p.id}/backup`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 const exported=await fetch(origin+`/api/projects/${p.id}/backup`,{method:'POST',headers,body:'{}'});assert.equal(exported.status,200);const archive=await exported.json();
 const restored=await fetch(origin+'/api/project-import',{method:'POST',headers,body:JSON.stringify({archive})});assert.equal(restored.status,201);const {project}=await restored.json();
 assert.notEqual(project.id,p.id);assert.deepEqual(project.pages,service.current(p.id).pages);
 const status=await fetch(origin+`/api/projects/${project.id}/recovery-status`,{headers});assert.equal(status.status,200);assert.equal((await status.json()).dispatchGranted,false);
 const bad=structuredClone(archive);bad.files[0].base64='';
 assert.equal((await fetch(origin+'/api/project-import',{method:'POST',headers,body:JSON.stringify({archive:bad})})).status,400);
 const list=await(await fetch(origin+'/api/projects',{headers})).json();assert.deepEqual(new Set(list.map(p=>p.id)),new Set([p.id,project.id]));assert.equal(envelopes.length,0);
});

test('独立副本任务恢复按原冻结页面显示视觉稿和分析归属，保留历史状态并保持独立聊天绑定',async t=>{
 const {root,service,p}=await fixture(t),live=service.current(p.id),pageId=p.pages[0].id;
 const visual={requestId:'portable-visual',status:'unknown',context:{projectId:p.id,pageId,inputDigest:'frozen-visual-input',interfaceVersionId:'frozen-visual-version'},targetThreadId:'original-visual-thread'},analysis={requestId:'portable-analysis',status:'completed',context:{projectId:p.id,pageId,inputDigest:'frozen-analysis-input',interfaceVersionId:'frozen-visual-version'},targetThreadId:'original-analysis-thread'};
 live.visualDrafts={requests:[visual],attempts:[{id:'portable-attempt',requestId:visual.requestId,context:visual.context}],approvals:[],candidates:[]};live.referencePlanning={requests:[analysis],references:[],approvals:[],versions:[]};await service.save(p.id);
 const archive=await service.backupProject(p.id),{project}=await service.importProject({archive}),before=structuredClone(service.current(project.id)),envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:service.root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'X-LayerScene-Token':token};
 const value=await(await fetch(`${origin}/api/projects/${project.id}/task-recovery`,{headers})).json();
 for(const task of value.tasks){assert.equal(task.pageId,pageId);assert.equal(task.interfaceVersionId,'frozen-visual-version');assert.equal(task.targetThreadId,task.stage==='visual'?visual.targetThreadId:analysis.targetThreadId);}
 const denied=await fetch(`${origin}/api/projects/${project.id}/recover-task-return`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({stage:'visual',requestId:visual.requestId})});assert.equal(denied.status,409);assert.match((await denied.json()).error,/历史请求|原工程/);
 const editor=await openEditorPage({origin,projectId:project.id});try{await editor.click('#task-recovery-button');const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(editor.$('#task-recovery-list')),new RegExp('整体视觉稿 · '+p.pages[0].name));assert.match(text(editor.$('#task-recovery-list')),new RegExp('组件分析 · '+p.pages[0].name));await editor.click('#task-recovery-back');assert.equal(editor.$('#workflow-panel').hidden,true);}finally{editor.dispose();}
 assert.deepEqual(service.current(project.id).conversationBindings,before.conversationBindings);assert.deepEqual(service.current(project.id).visualDrafts,before.visualDrafts);assert.deepEqual(service.current(project.id).referencePlanning,before.referencePlanning);assert.deepEqual(envelopes,[]);
});

test('未知任务归档保持事实与原许可，核对重复点击不执行原skill、不接收旧回写或借用历史批准',async t=>{
 const {root,service,p}=await fixture(t),live=service.current(p.id),taskId=randomUUID(),approvalId=randomUUID(),requestId=randomUUID();
 live.componentGeneration={tasks:[{id:taskId,projectId:p.id,requestId,status:'permission_consumed',requestStatus:'unknown',inFlight:true,maxCalls:2,approval:{id:approvalId},attempt:{attempt_id:'one-attempt'},events:[{operationId:'once',application:{dispatchGranted:true,work:{attempt_id:'one-attempt'}}}]}]};
 live.referencePlanning={approvals:[{id:approvalId}],references:[]};live.visualDrafts={approvals:[{id:'old-visual'}],attempts:[],requests:[],candidates:[]};
 const taskPath=join(service.directory(p.id),'generation',taskId,'workflow');await mkdir(taskPath,{recursive:true});await writeFile(join(taskPath,'.workflow.lock'),'live-original-lock');
 const sourceBytes=Buffer.from(JSON.stringify(live));await service.save(p.id);const archive=await service.backupProject(p.id);
 assert.equal(archive.files.some(f=>f.path.endsWith('.workflow.lock')),false);
 const migrated=new ProjectService(join(root,'destination')),result=await migrated.importProject({archive}),id=result.project.id;
 const original=structuredClone(live.componentGeneration.tasks[0]);assert.deepEqual(result.project.componentGeneration.tasks[0],original);
 let operations=0;const gen=createComponentGeneration(migrated,{adapter:async()=>{operations++;throw new Error('历史副本禁止原事务');}});
 for(let i=0;i<2;i++) {
  const read=await gen.recoverAll(id);assert.equal(read.tasks[0].canContinue,false);assert.equal(read.tasks[0].dispatchGranted,false);assert.equal(read.tasks[0].task.requestStatus,'unknown');
  await assert.rejects(gen.coordinationRecord(id,{requestId,evidence:'受控已核对'}),/原工程|迁移/);
 }
 await assert.rejects(gen.hooks.prepareRequest({requestId:'stolen',context:{projectId:id,approvalId}}),/历史批准|原工程/);
 const record={requestId,context:{projectId:id,id:taskId}};
 await assert.rejects(gen.hooks.progressRequest(record,{result:{taskId,operationId:'new',operation:'advance'}}),/原工程|迁移/);
 await assert.rejects(gen.hooks.completeRequest(record,{result:{taskId}}),/原工程|迁移/);
 await assert.rejects(gen.hooks.onRecordChange({...record,status:'completed'}),/原工程|迁移/);
 const visual=createVisualDrafts(migrated,createReferencePlanning(migrated));
 await assert.rejects(visual.hooks.prepareRequest({requestId:'visual-copy',context:{projectId:id,approvalId:'old-visual'}}),/历史批准|原工程/);
 assert.equal(operations,0);assert.deepEqual(migrated.current(id).componentGeneration.tasks[0],original);
 assert.equal(await readFile(join(taskPath,'.workflow.lock'),'utf8'),'live-original-lock');
 assert.equal(await readFile(join(service.directory(p.id),'project.json'),'utf8'),JSON.stringify(JSON.parse(sourceBytes),null,2));
});

test('恢复后历史规划的派发前记录不借用原请求重投，原工程和复制历史保留',async t=>{
 const {root,service,p}=await fixture(t),scope={digest:'frozen-scope',sourceMode:'game-description'},key=hash(JSON.stringify({phase:'pages',scopeDigest:scope.digest,instructions:'',requestRevision:null})),request={key,requestId:'old-suite-planning',text:'原规划',status:'preparing',context:{projectId:p.id}};
 service.current(p.id).suitePlanning={scope,scopes:[scope],requests:[request],versions:[],draft:null,operations:[]};
 const archive=await service.backupProject(p.id),migrated=new ProjectService(join(root,'destination')),{project}=await migrated.importProject({archive});let sent=0;
 await assert.rejects(migrated.suiteRequest(project.id,{phase:'pages',scopeDigest:scope.digest},async()=>{sent++;return {};}),/原请求|原工程|历史请求/);
 assert.equal(sent,0);assert.deepEqual(migrated.current(project.id).suitePlanning.requests,[request]);assert.deepEqual(service.current(p.id).suitePlanning.requests,[request]);
});

test('HTTP统一门禁拦截stylePages旧分析请求，新副本明确的新分析仍可投递',async t=>{
 const {root,service,p,png}=await fixture(t,{cleanup:false}),planning=createReferencePlanning(service),uploaded=await planning.upload(p.id,{name:'structure.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 service.current(p.id).stylePages={creations:[{id:randomUUID(),analyses:[{requestId:'old-style-page-analysis',status:'reserved'}]}]};
 const archive=await service.backupProject(p.id),migrated=new ProjectService(join(root,'destination')),{project}=await migrated.importProject({archive}),envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root:migrated.root,service:migrated,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控队列',async submit(e){envelopes.push(e);return {};}}}}));t.after(async()=>{await new Promise(r=>{server.closeAllConnections();server.close(r);});await rm(root,{recursive:true,force:true});});
 const binding=await(await fetch(origin+'/api/planning-codex/binding')).json(),headers={'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken};
 const body={requestId:'old-style-page-analysis',targetThreadId:binding.targetThreadId,text:'分析现有结构',context:{projectId:project.id,pageId:project.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}};
 const denied=await fetch(origin+'/api/planning-codex/requests',{method:'POST',headers,body:JSON.stringify(body)}),deniedBody=await denied.json();assert.equal(denied.status,409,JSON.stringify(deniedBody));assert.match(deniedBody.error,/历史请求|原工程/);assert.equal(envelopes.length,0);
 const fresh=await fetch(origin+'/api/planning-codex/requests',{method:'POST',headers,body:JSON.stringify({...body,requestId:'new-copy-analysis'})});await fresh.json();assert.equal(fresh.status,202);assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.projectId,project.id);
 const settled=await(await fetch(origin+'/api/planning-codex/requests/new-copy-analysis',{headers})).json();assert.equal(settled.status,'queued');
 const page=await openEditorPage({origin,projectId:project.id});t.after(()=>page.dispose());
 assert.match(page.$('#page-list').children.find(button=>button.dataset.pageId===project.pages[0].id).textContent,/排队中/);
});

test('正式风格与历史版本按原字节档案恢复，复用与版本恢复不运行原事务',async t=>{
 const {root,service,p,png}=await fixture(t),live=service.current(p.id),version=live.versions[0],taskId=randomUUID(),approvalId=randomUUID(),requestId=randomUUID();
 const generation={taskId,requestId,approvalId,componentId:'C01',contractSha256:'a'.repeat(64)};
 version.sha256=hash(png);version.generation=generation;
 const oldVersion={...structuredClone(version),id:randomUUID(),originalFile:''};oldVersion.originalFile=`assets/${oldVersion.id}.png`;live.versions.push(oldVersion);
 await writeFile(join(service.directory(p.id),oldVersion.originalFile),png);
 const refPath=join(service.directory(p.id),'references','style.png');await mkdir(join(service.directory(p.id),'references'));await writeFile(refPath,png);
 const reference={id:randomUUID(),name:'风格依据',path:refPath,file:'references/style.png',sha256:hash(png)};
 const task={id:taskId,projectId:p.id,requestId,componentId:'C01',contractSha256:generation.contractSha256,approval:{id:approvalId},references:[reference],status:'delivered',requestStatus:'completed',events:[]};
 live.componentGeneration={tasks:[task]};
 const evidence=join(service.directory(p.id),'generation',taskId,'workflow');await mkdir(evidence,{recursive:true});
 const frozen=Buffer.from(JSON.stringify({contract_sha256:generation.contractSha256,output:evidence}));await writeFile(join(evidence,'two-stage-contract.json'),frozen);
 const formal={id:randomUUID(),name:'暖色风格',rules:{palette:'暖色',shape:'圆角',material:'木质'},page:structuredClone(live.pages[0]),references:[reference],components:[{version:structuredClone(version),component:{name:'木牌'},instanceId:live.pages[0].instances[0].id}],confirmation:{actor:'user',evidence:'受控实际确认'}};
 formal.digest=hash(JSON.stringify(formal));live.styleLibrary={versions:[formal],operations:[],pageBindings:{[live.pages[0].id]:formal.id},selectedVersionId:formal.id};
 service.reuseAdapter=async()=>({path:join(service.directory(p.id),version.originalFile),sha256:version.sha256,summary:{qualification:{all_qualified:true}}});
 await service.save(p.id);const archive=await service.backupProject(p.id);
 const migrated=new ProjectService(join(root,'destination'),{styleAdapter:()=>{throw new Error('副本不得运行原事务');},reuseAdapter:()=>{throw new Error('副本不得运行原事务');}}),result=await migrated.importProject({archive}),id=result.project.id;
 await rename(join(root,'source'),join(root,'source-unavailable'));
 const styles=await migrated.styleVersions(id);
 assert.equal(styles.versions[0].available,true);assert.deepEqual(result.project.styleLibrary,live.styleLibrary);
 assert.deepEqual(await migrated.styleReference(id,{versionId:formal.id,referenceId:reference.id}),png);
 const second=live.pages[1];await migrated.placeVersion(id,{pageId:second.id,componentId:version.componentId,versionId:version.id,operationId:'archive-reuse'});
 const first=live.pages[0].instances[0];await migrated.restoreVersion(id,{pageId:live.pages[0].id,instanceId:first.id,versionId:oldVersion.id,targetVersion:migrated.targetVersion(id,first),operationId:'history-version'});
 assert.equal(migrated.current(id).pages[0].instances[0].versionId,oldVersion.id);
 await migrated.selectStyleVersion(id,{versionId:formal.id});await migrated.save(id);
 const nextArchive=await migrated.backupProject(id);assert.deepEqual(Buffer.from(nextArchive.files.find(f=>f.path.endsWith(`/generation/${taskId}/workflow/two-stage-contract.json`)).base64,'base64'),frozen);
 assert.equal((await new ProjectService(join(root,'destination')).open(id)).pages[1].instances.at(-1).versionId,version.id);
});

test('备份期间新增的原返回与未提交编辑分别保留，快照拒绝混合两次本地状态',async t=>{
 const {service,p,png}=await fixture(t),v=service.current(p.id).versions[0],taskId=randomUUID();v.sha256=hash(png);v.generation={taskId};service.current(p.id).componentGeneration={tasks:[{id:taskId,approval:{id:randomUUID()}}]};
 const dir=join(service.directory(p.id),'generation',taskId);await mkdir(dir,{recursive:true});await writeFile(join(dir,'initial.json'),'{}');
 service.reuseAdapter=async()=>{await writeFile(join(dir,'late-original-return.json'),'same-return-no-resend');return {path:join(service.directory(p.id),v.originalFile),sha256:v.sha256,summary:{qualification:{all_qualified:true}}};};
 await assert.rejects(service.backupProject(p.id),/变化|返回/);
 assert.equal(await readFile(join(dir,'late-original-return.json'),'utf8'),'same-return-no-resend');
 service.reuseAdapter=async()=>{await service.addText(p.id,{content:'备份期间的新编辑'});return {path:join(service.directory(p.id),v.originalFile),sha256:v.sha256,summary:{qualification:{all_qualified:true}}};};
 await assert.rejects(service.backupProject(p.id),/变化/);assert.equal(service.current(p.id).pages[0].instances.at(-1).content,'备份期间的新编辑');
});

test('原目录不可访问时认证HTTP新16与17/18分析冻结副本可读同摘要原图，历史合同与正式快照保持',async t=>{
 const f=await formalStyleFixture({after(){}}),formal=(await f.service.finalizeStyle(f.id,f.input)).version,planning=createReferencePlanning(f.service);
 const uploaded=await planning.upload(f.id,{name:'转换结构.png',role:'structure',png:f.png.toString('base64')}),structure=uploaded.referencePlanning.references.at(-1);
 const oldPages=createStylePages(f.service,{planning,visual:createVisualDrafts(f.service,planning)}),pending=(await oldPages.start(f.id,{operationId:'pending-page',sourcePageId:f.pageId,styleVersionId:formal.id,name:'已保存待分析页面',width:500,height:250,content:'原页面范围',instructions:'沿用正式风格'})).creation;
 const archive=await f.service.backupProject(f.id),migrated=new ProjectService(join(f.root,'copies')),{project}=await migrated.importProject({archive}),id=project.id,envelopes=[];
 const originalStyle=structuredClone(project.styleLibrary),originalTasks=structuredClone(project.componentGeneration),originalApprovals=structuredClone(project.referencePlanning.approvals);
 await rename(f.service.directory(f.id),f.service.directory(f.id)+'-unavailable');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:migrated.root,service:migrated,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:60000,transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(async()=>{await new Promise(r=>{server.closeAllConnections();server.close(r);});await rm(f.root,{recursive:true,force:true});});
 const binding=await(await fetch(origin+'/api/planning-codex/binding')).json(),html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken,'X-LayerScene-Token':token};
 async function post(action,body){const response=await fetch(`${origin}/api/projects/${id}/${action}`,{method:'POST',headers,body:JSON.stringify(body)}),result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;}
 async function local(artifact){assert.ok(artifact.path.startsWith(migrated.directory(id)+'\\'),artifact.path);assert.equal(hash(await readFile(artifact.path)),artifact.sha256);}
 const scoped=await post('suite-scope',{operationId:'copy-suite',sourceMode:'game-description',description:'受控游戏说明，只提出页面草案',pages:[],styleVersionId:formal.id});
 await post('suite-request',{phase:'pages',scopeDigest:scoped.scope.digest});
 const suite=envelopes.find(e=>e.context.kind==='suite-plan');assert.ok(suite);for(const ref of suite.context.style.references)await local(ref);for(const item of suite.context.style.components)await local(item.version);
 const prior=await post('style-page-analysis',{creationId:pending.id}),priorEnvelope=envelopes.find(e=>e.context.creationId===pending.id);assert.ok(priorEnvelope);
 for(const ref of priorEnvelope.context.references)await local(ref);for(const candidate of priorEnvelope.context.reuseCandidates)await local(candidate);
 assert.deepEqual(priorEnvelope.context.style,JSON.parse(JSON.stringify(pending.style)));assert.deepEqual(migrated.current(id).stylePages.creations.find(c=>c.id===pending.id).reuseCandidates,JSON.parse(JSON.stringify(pending.reuseCandidates)));
 assert.equal((await(await fetch(`${origin}/api/planning-codex/requests/${prior.request.requestId}`,{headers})).json()).status,'queued');
 const common={sourcePageId:project.pages[0].id,styleVersionId:formal.id,name:'副本新页面',width:500,height:250,instructions:'沿用正式配色材质，单独分析范围'};
 for(const mode of ['style','restyle']){
  const input={...common,operationId:`copy-${mode}`,name:`副本${mode}`,content:'受控页面功能与内容'};
  if(mode==='restyle')Object.assign(input,{structureReferenceId:structure.id,restyleContent:{functions:['领取奖励'],ordinaryTexts:[],artworkTexts:[]}});
  const started=await post(`${mode}-page-start`,input),creation=structuredClone(started.creation);
  const result=await post(`${mode}-page-analysis`,{creationId:creation.id}),analysis=envelopes.find(e=>e.context.creationId===creation.id);assert.ok(analysis);
  assert.deepEqual(analysis.context.style,creation.style);assert.equal(analysis.context.creationDigest,creation.digest);assert.ok(analysis.context.reuseCandidates.length);
  for(const ref of analysis.context.references)await local(ref);for(const candidate of analysis.context.reuseCandidates)await local(candidate);
  const again=await post(`${mode}-page-analysis`,{creationId:creation.id});assert.equal(again.request.requestId,result.request.requestId);assert.equal(envelopes.filter(e=>e.context.creationId===creation.id).length,1);
  const record=await(await fetch(`${origin}/api/planning-codex/requests/${result.request.requestId}`,{headers})).json();assert.equal(record.status,'queued');
  await post(`${mode}-page-explore`,{creationId:creation.id,actor:'user',evidence:'受控测试只准备独立请求，不调用图片工具',scope:'副本新页面整体探索',maxCalls:1,stopCondition:'本测试只冻结参数，不执行图片调用'});
  const visual=createVisualDrafts(migrated,createReferencePlanning(migrated)),approval=visual.state(id).approvals.at(-1),prepared=await visual.hooks.prepareRequest({requestId:`copy-visual-${mode}`,text:'受控新请求准备',context:{projectId:id,pageId:creation.pageId,inputDigest:approval.inputDigest,approvalId:approval.id}});
  for(const ref of [...prepared.context.styleReferences,...(prepared.context.structureReference?[prepared.context.structureReference]:[])]){await local(ref);assert.ok(prepared.context.parameters.referenced_image_paths.includes(ref.path));}
  const visualRecord={requestId:`copy-visual-${mode}`,...prepared},claim=await visual.hooks.progressRequest(visualRecord,{result:{operation:'claim-dispatch',attemptId:prepared.context.attemptId,inputDigest:approval.inputDigest,parameters:prepared.context.parameters}});assert.equal(claim.dispatchGranted,true);
  await visual.hooks.onRecordChange({...visualRecord,status:'failed',error:'受控外部边界停止，未调用图片工具'});
 }
 assert.deepEqual(migrated.current(id).styleLibrary,originalStyle);assert.deepEqual(migrated.current(id).componentGeneration,originalTasks);assert.deepEqual(migrated.current(id).referencePlanning.approvals,originalApprovals);
 for(const e of envelopes){const response=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'failed',error:'受控边界验证结束，无真实聊天或图片调用'})});const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));}
 const next=await migrated.backupProject(id);for(const file of archive.files.filter(f=>f.path.startsWith('generation/'))){const preserved=next.files.find(f=>f.aliases.includes(file.aliases[0]));assert.ok(preserved,file.path);assert.equal(preserved.base64,file.base64);}
 assert.equal(envelopes.length,4);
});
