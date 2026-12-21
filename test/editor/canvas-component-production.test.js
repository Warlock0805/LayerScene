import {test} from 'node:test';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {fixtureSpecs} from '../../test-support/component-handoff-fixture.js';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {pngCoverage,samplePng,encodeRgbaPng} from '../../src/editor/png.js';

const run=promisify(execFile);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
const observation={componentId:'C01',referenceBBox:[4,3,34,25],includes:'连续边框',excludes:'数字',
 evidence:'受控夹具的原图区域',status:'observed',observationMethod:'actual-image-review'};
const workspaceSkill=fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-12-16/',import.meta.url));
const skill=process.env.LAYERSCENE_TEST_CANVAS_COMPONENT_SKILL??workspaceSkill;
test('连续五次异常暂停，超时回执、过期租约与已冻结任务按原调用恢复',async()=>{
 const script=fileURLToPath(new URL('../../test-support/component-infrastructure.py',import.meta.url));
 await run(process.env.LAYERSCENE_PYTHON??'python',['-X','utf8','-B',script],{windowsHide:true});
});

const qualifiedActions=['reserve','interrupt-save','accept','approve'];

async function fixture(t,{observations=[observation],listing=list,businessState,relocatable=false}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-production-')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentProductionSkillDirectory:process.env.LAYERSCENE_TEST_CANVAS_COMPONENT_SKILL}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},
   body:body===undefined?undefined:JSON.stringify(body)});
  const value=response.headers.get('content-type')?.includes('application/json')?await response.json():Buffer.from(await response.arrayBuffer());
  return {status:response.status,value};
 }
 async function ok(path,body){
  const result=await call(path,body);assert.equal(result.status,200,JSON.stringify(result.value));return result.value;
 }
 const materials=relocatable?join(root,'素材'):root,operationId=randomUUID(),intake='/api/canvas/image-batches';
 await mkdir(materials,{recursive:true});
 const filePath=join(materials,'签到.png'),listPath=join(materials,'签到(组件列表).md'),bytes=solidPng(80,60);
 await writeFile(filePath,bytes);await writeFile(listPath,listing);
 let projectId,pageId;
 if(relocatable){
  await ok(intake+'/prepare',{operationId,createProject:true,directory:materials});
  const imported=await ok(intake+'/'+operationId+'/start',{});
  projectId=imported.projectId;
  pageId=imported.items[0].pageId;
 }else ({projectId,pageId}=await ok('/api/canvas/single-image',{operationId,filePath,createProject:true,businessState}));
 const prepared=await ok('/api/canvas/component-observation/prepare',{projectId,pageId});
 const {revisionId}=await ok('/api/canvas/component-observation/publish',{target:prepared.target,listPath,listSha256:sha(listing),observations});
 const canvas=new URL(origin);
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId,pageId,componentSource:prepared.target.sourceVersionId,componentRevision:revisionId,componentId:'C01'}))
  canvas.searchParams.set(key,value);
 const scope=join(root,'scope.json'),serverScript=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
 await writeFile(scope,JSON.stringify({origin,mode:'canvas'}));
 const plugin=async args=>JSON.parse((await run(process.execPath,[serverScript,'--canvas-config',scope,'--call',
  JSON.stringify({name:'layerscene_component_production',arguments:args})],{windowsHide:true})).stdout);
 const outputDirectory=join(root,'签到切图'),script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 const workflow=(action,output=outputDirectory,runList=listPath,sourcePath=filePath,approval)=>run(process.env.LAYERSCENE_PYTHON??'python',
  ['-B',script,skill,action,dirname(sourcePath),sourcePath,runList,output,...(approval?[JSON.stringify(approval)]:[])],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 async function start(output=outputDirectory){
  const {target}=await plugin({action:'prepare',canvasUrl:canvas.href});
  await workflow('initialize',output,target.listPath);
  return plugin({action:'start',target,outputDirectory:output,canvasUrl:canvas.href});
 }
 return {root,origin,call,ok,canvas,plugin,projectId,pageId,revisionId,filePath,listPath,bytes,workflow,start,outputDirectory,
  materials,intake:intake+'/'+operationId};
}

test('目录移动后新制作冻结在新位置，旧在途调用沿原文件与契约恢复',async t=>{
 const f=await fixture(t,{relocatable:true}),prepared=await f.plugin({action:'prepare',canvasUrl:f.canvas.href});
 await f.workflow('initialize',f.outputDirectory,prepared.target.listPath);
 const original=await f.plugin({action:'start',target:prepared.target,outputDirectory:f.outputDirectory,canvasUrl:f.canvas.href});
 await f.workflow('reserve',f.outputDirectory,prepared.target.listPath);
 const moved=join(f.root,'搬移后');
 await rename(f.materials,moved);
 const preview=await f.ok(f.intake+'/relocate-preview',{projectId:f.projectId,directory:moved});
 await f.ok(f.intake+'/relocate',{projectId:f.projectId,relocationId:preview.id});
 const fresh=await f.plugin({action:'prepare',canvasUrl:f.canvas.href});
 assert.equal(fresh.target.filePath,join(moved,'签到.png'));
 assert.notEqual(fresh.target.listPath,prepared.target.listPath);
 assert.equal(sha(await readFile(fresh.target.listPath)),prepared.target.listSha256);
 const paused=await f.plugin({action:'sync',requestId:original.requestId});
 assert.ok(paused.authorityError);
 assert.deepEqual(paused.target,prepared.target);
 await cp(moved,f.materials,{recursive:true});
 for(const action of qualifiedActions.slice(1))await f.workflow(action,f.outputDirectory,prepared.target.listPath);
 const resumed=await f.plugin({action:'sync',requestId:original.requestId});
 assert.equal(resumed.authorityError,null);
 assert.deepEqual(resumed.target,prepared.target);
 assert.equal(resumed.members[0].status,'qualified');
 assert.equal(resumed.summary.reserved_calls,1);
});

test('原工程生成的两种业务状态正式交付时沿用已登记的共享关系',async t=>{
 const f=await fixture(t,{businessState:'可领取'}),projectPath='/api/projects/'+f.projectId;
 const other=join(f.root,'领取后.png');
 await writeFile(other,solidPng(80,60,20));
 const {pageId:otherId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:other,projectId:f.projectId,businessState:'已领取'});
 const pageIds=[f.pageId,otherId];
 const batch=await f.ok(projectPath+'/style-sample',{pageIds});
 const batchPath='/api/batch-workbench/'+batch.id,screenPath=projectPath+'/screen-review';
 const ordered=pageIds.map(pageId=>batch.projectStyleSample.pages.find(page=>page.pageId===pageId));
 const finalFiles=[];
 for(const [index,member] of ordered.entries()){
  const directory=join(f.root,'状态-'+index),file=join(directory,'定稿.png');
  await mkdir(directory);
  await writeFile(file,solidPng(90,64,30+index));
  const {entries}=await f.ok(batchPath+'/resume',{action:'register',kind:'visual',itemId:member.itemId,filePath:file});
  const entry=entries.at(-1);
  await f.ok(batchPath+'/resume',{action:'confirm',entryId:entry.id,sha256:entry.artifact.sha256,
   sourceSha256:entry.original.sha256,evidence:'已核对界面的正式状态'});
  finalFiles.push(file);
 }
 const {shares:[share]}=await f.ok(batchPath+'/restyle/share',{operationId:randomUUID(),name:'签到',
  itemIds:ordered.map(page=>page.itemId),parts:['签到底板']});
 const {pages}=await f.ok(screenPath+'?batchId='+batch.id);
 const scope={kind:'batch'},choices=pages.map(({pageId,candidates})=>({pageId,candidateId:candidates[0].id}));
 const reviewInput={scope,choices,batchId:batch.id};
 const review=await f.ok(screenPath,{...reviewInput,action:'preview'});
 await f.ok(screenPath,{...reviewInput,action:'adopt',operationId:randomUUID(),digest:review.digest});
 const selected=[];
 async function restore(pageId,finalFile,outputDirectory){
  const listPath=join(dirname(finalFile),'定稿(组件列表).md');
  await writeFile(listPath,list);
  const prepared=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId});
  const {revisionId}=await f.ok('/api/canvas/component-observation/publish',{target:prepared.target,listPath,listSha256:sha(list),observations:[observation]});
  const canvas=new URL(f.canvas);
  const {sourceVersionId}=prepared.target;
  canvas.searchParams.set('pageId',pageId);
  canvas.searchParams.set('componentSource',sourceVersionId);
  canvas.searchParams.set('componentRevision',revisionId);
  const production=await f.plugin({action:'prepare',canvasUrl:canvas.href});
  await f.workflow('initialize',outputDirectory,production.target.listPath,finalFile);
  const {requestId}=await f.plugin({action:'start',target:production.target,outputDirectory,canvasUrl:canvas.href});
  for(const action of qualifiedActions)await f.workflow(action,outputDirectory,production.target.listPath,finalFile);
  const finished=await f.plugin({action:'sync',requestId});
  assert.equal(finished.members[0].status,'qualified',JSON.stringify(finished.members[0]));
  const target={projectId:f.projectId,pageId,sourceVersionId,componentRevision:revisionId};
  const rest='/api/canvas/component-restoration';
  const {restoration}=await f.ok(rest+'/state?'+new URLSearchParams(target));
  assert.equal(restoration.status,'ready',JSON.stringify(restoration.issues));
  const project=await f.ok(projectPath);
  const generated=await f.ok(rest+'/generate',{...target,versionId:restoration.versionId,revision:project.revision});
  assert.equal(generated.version.originalLayout,undefined);
  const path=projectPath+'/pages/'+pageId+'/restoration';
  const {currentVersionId:versionId}=await f.ok(path);
  const {reviewDigest,viewports}=await f.ok(path+'/versions/'+versionId+'/adaptation');
  const previews=[];
  for(const view of viewports)previews.push(await f.ok(path+'/adaptation/preview',{versionId,reviewDigest,viewportId:view.id,
   png:solidPng(view.width,view.height).toString('base64')}));
  const {id:confirmationId}=await f.ok(path+'/adaptation/confirm',{versionId,reviewDigest,previews});
  return {itemId:pageId,versionId,reviewDigest,confirmationId,fonts:[]};
 }
 for(const [index,pageId] of pageIds.entries())selected.push(await restore(pageId,finalFiles[index],join(f.root,'切图-'+index)));
 const delivery=projectPath+'/delivery',directory=join(f.root,'交付');
 await mkdir(directory);
 const {planDigest}=await f.ok(delivery);
 const output=await f.ok(delivery,{directory,mode:'all',planDigest,selected});
 const families=JSON.parse(await readFile(join(output.program.directory,'state-families.json'),'utf8')).families;
 assert.equal(families.length,1);
 assert.equal(families[0].confirmationId,share.id);
 assert.equal(families[0].baseItemId,f.pageId);
 assert.deepEqual(families[0].states.map(({itemId,businessState,status,issues})=>[itemId,businessState,status,issues]),
  [[f.pageId,'可领取','confirmed',[]],[otherId,'已领取','confirmed',[]]]);
 assert.deepEqual(families[0].states[1].delta.shared.length,1);
 const partial=await f.ok(delivery,{directory,mode:'partial',planDigest,selected:selected.slice(0,1)});
 const subset=JSON.parse(await readFile(join(partial.program.directory,'state-families.json'),'utf8')).families[0];
 assert.equal(subset.states[1].status,'excluded');
 assert.equal(subset.states[1].layout,null);

 await t.test('采用不同整图后旧确认只留在历史，新还原可以重新正式交付',async()=>{
  const pageId=f.pageId,route=projectPath+'/pages/'+pageId+'/restoration';
  const revisedDirectory=join(f.root,'改稿'),finalFile=join(revisedDirectory,'定稿.png');
  await mkdir(revisedDirectory);
  await writeFile(finalFile,solidPng(96,64,71));
  const {entries}=await f.ok(batchPath+'/resume',{action:'register',kind:'visual',itemId:ordered[0].itemId,filePath:finalFile});
  const entry=entries.find(entry=>entry.artifact.path===finalFile);
  await f.ok(batchPath+'/resume',{action:'confirm',entryId:entry.id,sha256:entry.artifact.sha256,
   sourceSha256:entry.original.sha256,evidence:'已核对新正式稿'});
  const {pages}=await f.ok(screenPath+'?batchId='+batch.id);
  const replacement=pages.find(page=>page.pageId===pageId).candidates.find(candidate=>candidate.entryId===entry.id);
  const input={batchId:batch.id,scope:{kind:'page',pageId},choices:[{pageId,candidateId:replacement.id}]};
  const preview=await f.ok(screenPath,{...input,action:'preview'});
  await f.ok(screenPath,{...input,action:'adopt',operationId:randomUUID(),digest:preview.digest});
  const state=await f.ok(route),stale=await f.ok(delivery);
  assert.equal(state.adaptation.confirmationId,null);
  assert.match(stale.pages[0].issues.join(' '),/定稿图版已变化/);
  assert.equal(stale.pages[0].status,'preview');
  assert.equal(stale.pages[1].status,'confirmed');
  assert.equal((await f.call(delivery,{directory,mode:'all',planDigest:stale.planDigest,selected})).status,409);
  const old=selected[0],history=await f.ok(route+'/versions/'+old.versionId+'/adaptation?confirmationId='+old.confirmationId);
  assert.equal(history.id,old.confirmationId);
  assert.equal(JSON.parse(await readFile(join(output.program.directory,'manifest.json'),'utf8')).pages[0].confirmationId,old.confirmationId);
  selected[0]=await restore(pageId,finalFile,join(revisedDirectory,'切图'));
  assert.notEqual(selected[0].confirmationId,old.confirmationId);
  const recovered=await f.ok(delivery);
  assert.deepEqual(recovered.pages.map(page=>page.status),['confirmed','confirmed']);
  const renewed=await f.ok(delivery,{directory,mode:'all',planDigest:recovered.planDigest,selected});
  assert.notEqual(renewed.directory,output.directory);
 });

 await t.test('只改五列清单时同图旧确认停留在历史，另一页保持正式',async()=>{
  const pageId=otherId,route=projectPath+'/pages/'+pageId+'/restoration',observationRoute='/api/canvas/component-observation';
  const prepared=await f.ok(observationRoute+'/prepare',{projectId:f.projectId,pageId});
  const revised=list.replace('连续边框','连续边框与角标'),backupPath=join(dirname(finalFiles[1]),'定稿(组件列表).rev-1.md');
  await writeFile(backupPath,list);
  await writeFile(prepared.authorityListPath,revised);
  await f.ok(observationRoute+'/publish',{target:prepared.target,listPath:prepared.authorityListPath,listSha256:sha(revised),backupPath});
  const state=await f.ok(route),stale=await f.ok(delivery);
  assert.equal(state.adaptation.confirmationId,null);
  assert.match(stale.pages[1].issues.join(' '),/组件清单已变化/);
  assert.equal(stale.pages[0].status,'confirmed');
  const old=selected[1],history=await f.ok(route+'/versions/'+old.versionId+'/adaptation?confirmationId='+old.confirmationId);
  assert.equal(history.id,old.confirmationId);
  assert.equal((await f.call(delivery,{directory,mode:'all',planDigest:stale.planDigest,selected})).status,409);
 });
});

test('制作聊天定位冻结选定图版、清单修订和组件，不生成项目组件版本',async t=>{
 const f=await fixture(t);
 const result=await f.plugin({action:'prepare',canvasUrl:f.canvas.href});
 assert.deepEqual(result.target,{projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.canvas.searchParams.get('componentSource'),
  sourceSha256:sha(f.bytes),filePath:f.filePath,revisionId:f.revisionId,authorityListPath:f.listPath,listPath:result.target.listPath,listSha256:sha(list),
  listVersion:1,componentIds:['C01']});
 assert.equal(dirname(result.target.listPath),join(dirname(f.listPath),'.layerscene-component-lists'));
 assert.equal(await readFile(result.target.listPath,'utf8'),list);
 const repeated=await f.plugin({action:'prepare',canvasUrl:f.canvas.href});
 assert.equal(repeated.target.listPath,result.target.listPath);
 assert.deepEqual(result.members.map(member=>[member.id,member.englishName,member.observation.referenceBBox]),[['C01','sign-in-panel',[4,3,34,25]]]);
 assert.deepEqual((await f.ok('/api/projects/'+f.projectId)).versions.length,1);
});

test('画布冻结的制作确认随原成员和额度传给制作聊天',async t=>{
 const f=await fixture(t),sourceVersionId=f.canvas.searchParams.get('componentSource');
 const {list,source}=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId});
 await f.ok('/api/canvas/component-observation/confirm',{projectId:f.projectId,pageId:f.pageId,sourceVersionId,
  sourceSha256:source.sha256,componentRevision:list.id,listSha256:list.listSha256,observationVersion:list.observationVersion,
  componentIds:['C01'],intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'});
 const prepared=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId});
 const [approval]=prepared.list.approvals;
 f.canvas.searchParams.set('componentApproval',approval.id);
 const ready=await f.plugin({action:'prepare',canvasUrl:f.canvas.href});
 assert.equal(ready.target.approvalId,approval.id);
 assert.deepEqual(ready.target.componentIds,['C01']);
 assert.equal(ready.approval.callLimit,1);
 assert.deepEqual(ready.approval.stopConditions,['scope-complete','call-limit','five-consecutive-infrastructure-failures','first-failure']);
 await f.workflow('initialize',f.outputDirectory,ready.target.listPath);
 const mismatch=await f.call('/api/canvas/component-production/start',{target:ready.target,outputDirectory:f.outputDirectory});
 assert.equal(mismatch.status,409);
 assert.match(mismatch.value.error,/冻结的制作确认/);
 const outputDirectory=join(f.root,'冻结制作切图');
 await f.workflow('initialize-approved',outputDirectory,ready.target.listPath,f.filePath,approval);
 const started=await f.plugin({action:'start',target:ready.target,outputDirectory,canvasUrl:f.canvas.href});
 assert.equal(started.summary.infrastructure_failure_limit,5);
 assert.equal(started.summary.reserved_calls,0);
 assert.equal(started.summary.next.component_id,'C01');
});

test('原 skill 在同级权威清单修订后仍沿原图片、确认和清单修订续跑',async t=>{
 const f=await fixture(t),started=await f.start(),{requestId}=started;
 const input=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:f.pageId});
 const backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,list);
 const revised=list.replace('排除数字','排除数字与水印');
 await writeFile(f.listPath,revised);
 const next=await f.ok('/api/canvas/component-observation/publish',{target:input.target,listPath:f.listPath,
  listSha256:sha(revised),backupPath});
 await f.workflow('reserve');
 const resumed=await f.plugin({action:'sync',requestId});
 assert.equal(resumed.authorityError,null);
 assert.equal(resumed.requestId,requestId);
 assert.equal(resumed.target.revisionId,f.revisionId);
 assert.equal(resumed.summary.reserved_calls,1);
 assert.deepEqual(resumed.confirmation,started.confirmation);
 assert.equal(resumed.target.filePath,f.filePath);
 assert.notEqual(next.revisionId,resumed.target.revisionId);
 assert.equal(await readFile(f.listPath,'utf8'),revised);
 assert.equal(await readFile(backupPath,'utf8'),list);
 for(const action of ['interrupt-save','accept','approve'])await f.workflow(action);
 const archive=await f.ok('/api/canvas/skill-results',{projectId:f.projectId,pageId:f.pageId,directory:f.root});
 const entry=archive.entries.find(entry=>entry.directory===f.outputDirectory);
 assert.equal(entry.canLink,true,JSON.stringify(entry));
 assert.equal(entry.originalList.path,started.target.listPath);
 assert.equal(entry.members[0].status,'qualified');
 const linked=await f.ok('/api/canvas/skill-results/link',{projectId:f.projectId,pageId:f.pageId,
  registrationId:archive.registrationId,entryId:entry.id});
 const run=await f.ok('/api/canvas/component-production/sync',{requestId:linked.requestId});
 const artifact=run.members[0].artifacts.find(item=>item.kind==='qualified');
 assert.equal(run.authorityError,null);
 const project=await f.ok('/api/projects/'+f.projectId);
 const assembled=await f.ok('/api/canvas/assembly/apply',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:linked.sourceVersionId,
  revisionId:linked.revisionId,revision:project.revision,operationId:randomUUID(),position:{x:7,y:8},selected:[{requestId:run.requestId,artifactId:artifact.id}]});
 const versionId=assembled.project.pages[0].instances.at(-1).versionId;
 const delivered=await f.ok('/api/projects/'+f.projectId+'/assets/'+versionId);
 assert.deepEqual(pngCoverage(delivered),{width:30,height:22,alphaBounds:[0,0,30,22]});
 assert.equal(assembled.project.versions.find(version=>version.id===versionId).canvasDelivery.sha256,sha(await readFile(artifact.path)));
});

test('旧确认路径被修订后，回接保留原契约并仅报告同一修订的可信备份',async t=>{
 const f=await fixture(t);
 await f.workflow('initialize');
 await f.workflow('reserve');
 const archive=await f.ok('/api/canvas/skill-results',{projectId:f.projectId,pageId:f.pageId,directory:f.root});
 const entry=archive.entries.find(entry=>entry.directory===f.outputDirectory);
 assert.equal(entry.canLink,true,JSON.stringify(entry));
 const linked=await f.ok('/api/canvas/skill-results/link',{projectId:f.projectId,pageId:f.pageId,
  registrationId:archive.registrationId,entryId:entry.id});
 const sync=()=>f.ok('/api/canvas/component-production/sync',{requestId:linked.requestId});
 const prior=await sync();
 assert.equal(prior.authorityError,null);
 const contractPath=join(f.outputDirectory,'two-stage-contract.json'),contract=await readFile(contractPath);
 const input=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:f.pageId});
 const backupPath=join(f.root,'签到(组件列表).rev-1.md'),revised=list.replace('排除数字','排除数字与水印');
 await writeFile(backupPath,list);await writeFile(f.listPath,revised);
 await f.ok('/api/canvas/component-observation/publish',{target:input.target,listPath:f.listPath,listSha256:sha(revised),backupPath});
 const blocked=await sync();
 assert.match(blocked.authorityError,/已核对同一修订的原字节备份/);
 assert.ok(blocked.authorityError.includes(backupPath));
 assert.equal(blocked.requestId,prior.requestId);
 assert.deepEqual(blocked.confirmation,prior.confirmation);
 assert.deepEqual(blocked.summary,prior.summary);
 assert.deepEqual(await readFile(contractPath),contract);
 assert.equal(await readFile(f.listPath,'utf8'),revised);
 await writeFile(backupPath,'无法匹配的副本');
 const unverified=await sync();
 assert.doesNotMatch(unverified.authorityError,/已核对同一修订的原字节备份/);
});

test('组件制作期间删除界面须按当前原请求复核，回接合格 PNG 后解除保护',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.projectId,{pageId}=f;
 const {revision}=await f.ok(base+'/pages',{name:'保留页',width:80,height:60,operationId:randomUUID()});
 const range={kind:'page',mode:'delete',resourceIds:[pageId],revision};
 const {digest}=await f.ok(base+'/preview-resource-batch',range);
 const {requestId}=await f.start(),sync=()=>f.plugin({action:'sync',requestId});
 const stale=await f.call(base+'/delete-resource-batch',{...range,operationId:randomUUID(),confirmed:true,previewDigest:digest});
 assert.equal(stale.status,409);
 assert.match(stale.value.error,new RegExp('组件制作.*'+requestId));
 await f.workflow('reserve');
 await sync();
 const input={pageId,revision,operationId:randomUUID()};
 const blocked=await f.call(base+'/delete-page',input);
 assert.equal(blocked.status,409);
 assert.match(blocked.value.error,new RegExp('结果待核对.*'+requestId));
 for(const action of ['interrupt-save','accept'])await f.workflow(action);
 await sync();
 const review=await f.ok(base+'/preview-resource-batch',range);
 assert.match(review.blockers.join(''),new RegExp('审核.*'+requestId));
 await f.workflow('approve');
 assert.equal((await sync()).members[0].status,'qualified');
 assert.equal((await f.ok(base+'/delete-page',input)).deletedPages[0].page.id,pageId);
});

test('原账本的未知、保存恢复、待审和合格 PNG 按一次调用回接右侧原清单',async t=>{
 const f=await fixture(t),started=await f.start(),{requestId}=started;
 assert.equal(started.confirmation.confirmation_id,'fixture-approval');
 assert.equal(started.members[0].status,'pending');
 assert.equal((await f.plugin({action:'start',target:started.target,outputDirectory:f.outputDirectory})).requestId,requestId);
 const page=await openEditorPage({origin:started.originalPageUrl});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('.canvas-production-status')?.textContent==='待生成','冻结原清单中的待生成卡片');
 const sync=(extra={})=>f.plugin({action:'sync',requestId,...extra});
 await f.workflow('reserve');
 const unknown=await sync();
 assert.equal(unknown.members[0].status,'needs-attention');
 assert.match(unknown.members[0].reason,/结果待核对/);
 assert.equal(unknown.summary.call_evidence.unknown_dispatch_calls,1);
 assert.equal(unknown.members[0].artifacts.length,0);
 await f.workflow('interrupt-save');
 const interrupted=await sync();
 assert.match(interrupted.members[0].reason,/同一份原返回/);
 const attempt=interrupted.members[0].stages[0].attemptId;
 await f.workflow('accept');
 await page.click('#canvas-production-refresh');
 await page.waitFor(()=>page.$('.canvas-production-status')?.textContent==='制作中','来自原账本的待审卡片');
 const candidate=await sync();
 assert.equal(candidate.members[0].artifacts[0].kind,'candidate');
 assert.equal(candidate.members[0].artifacts[0].attemptId,attempt);
 const bytes=await readFile(join(f.root,'fixture-return.png'));
 assert.deepEqual(await f.ok(candidate.members[0].artifacts[0].imageUrl),bytes);
 await f.workflow('accept');
 await f.workflow('approve');
 const other=await f.call('/api/projects',{name:'无关工程',width:80,height:60});
 assert.equal(other.status,201);
 const otherCanvas=new URL(f.canvas);
 otherCanvas.searchParams.set('projectId',other.value.id);
 otherCanvas.searchParams.set('pageId',other.value.pages[0].id);
 const qualified=await sync({canvasUrl:otherCanvas.href}),member=qualified.members[0];
 assert.equal(new URL(qualified.originalPageUrl).searchParams.get('pageId'),f.pageId);
 assert.equal(member.status,'qualified');
 assert.equal(member.artifacts[0].kind,'qualified');
 assert.equal(member.artifacts[0].attemptId,attempt);
 assert.equal(member.artifacts[0].path,join(f.outputDirectory,'sign-in-panel.png'));
 assert.deepEqual(await f.ok(member.artifacts[0].imageUrl),bytes);
 assert.equal(qualified.summary.reserved_calls,1);
 assert.equal(qualified.summary.actual_calls,null);
 assert.deepEqual(await sync(),await sync());
 await page.click('#canvas-production-refresh');
 await page.waitFor(()=>page.$('.canvas-production-status')?.textContent==='合格','原审核和交付映射为合格卡片');
 assert.ok(page.document.querySelectorAll('summary').some(node=>node.textContent==='合格 PNG'));
 assert.equal((await f.ok('/api/projects/'+f.projectId)).versions.length,1);
 await writeFile(member.artifacts[0].path,solidPng());
 assert.equal((await f.call(member.artifacts[0].imageUrl)).status,409);
 const changed=await sync();
 assert.match(changed.authorityError,/原组件制作记录待核对/);
 assert.equal(changed.members[0].artifacts[0].sha256,sha(bytes));
});

test('原 skill 的失败候选保留观察原因和 PNG',async t=>{
 const f=await fixture(t),{requestId}=await f.start();
 for(const action of ['reserve','interrupt-save','accept','reject'])await f.workflow(action);
 const {members:[member]}=await f.plugin({action:'sync',requestId});
 assert.equal(member.status,'needs-attention');
 assert.match(member.reason,/候选边框断开/);
 assert.equal(member.artifacts.length,1);
 assert.equal(member.artifacts[0].kind,'rejected');
 assert.match(member.artifacts[0].reason,/底部连续边框断开/);
 assert.deepEqual(await f.ok(member.artifacts[0].imageUrl),await readFile(join(f.root,'fixture-return.png')));
 const page=await openEditorPage({origin:f.canvas.href});t.after(()=>page.dispose());
 const card=page.$('#canvas-observation-row-C01');
 assert.equal(card.querySelector('.canvas-production-status').textContent,'需处理');
 const record=card.querySelector('.canvas-production-members').querySelector('details');
 const copy=record.querySelector('button');
 assert.equal(copy?.textContent,'复制原请求标识');
 await copy.onclick();
 const selected=record.querySelector('input').value;
 assert.equal(selected,requestId);
 const result=await f.plugin({action:'sync',requestId:selected,canvasUrl:f.canvas.href});
 const location=new URL(result.originalPageUrl);
 assert.equal(location.searchParams.get('componentRevision'),f.revisionId);
 assert.equal(location.searchParams.get('componentId'),'C01');
 assert.equal(result.members[0].artifacts[0].id,member.artifacts[0].id);
 const scope={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.canvas.searchParams.get('componentSource'),revisionId:f.revisionId};
 const before=await f.ok('/api/projects/'+f.projectId),position={x:10,y:10};
 const attempt=await f.call('/api/canvas/assembly/apply',{...scope,revision:before.revision,position,operationId:randomUUID(),
  selected:[{requestId,artifactId:member.artifacts[0].id}]});
 assert.equal(attempt.status,409);
 assert.match(attempt.value.error,/尚未通过原审核并交付/);
 assert.deepEqual(await f.ok('/api/projects/'+f.projectId),before);
});

test('合格组件按有效像素裁边并以整数宽高装配，原审核 PNG 可追溯',async t=>{
 const f=await fixture(t),{requestId}=await f.start(),base='/api/projects/'+f.projectId;
 for(const action of qualifiedActions)await f.workflow(action);
 const {members:[member]}=await f.plugin({action:'sync',requestId});
 const artifact=member.artifacts.find(item=>item.kind==='qualified'),bytes=await readFile(artifact.path);
 const scope={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.canvas.searchParams.get('componentSource'),revisionId:f.revisionId};
 const before=await f.ok(base);
 const initial=await f.ok(base+'/resize-page',{pageId:f.pageId,width:83,height:77,expectedRevision:before.revision});
 const input={...scope,revision:initial.revision,selected:[{requestId,artifactId:artifact.id}]};
 const preview=await f.ok('/api/canvas/assembly/preview',input);
 assert.deepEqual(preview.entries.map(({name,x,y,width,height})=>({name,x,y,width,height})),[{name:'签到底板',x:4.15,y:10.49,width:31,height:23}]);
 const tight=await f.ok(preview.entries[0].imageUrl);
 assert.deepEqual(pngCoverage(tight),{width:30,height:22,alphaBounds:[0,0,30,22]});
 assert.deepEqual(await f.ok(artifact.imageUrl),bytes);
 assert.deepEqual(preview.pending,[]);
 assert.deepEqual((await f.ok(base)).pages[0].instances,initial.pages[0].instances);
 const apply={...input,previewDigest:preview.digest,operationId:randomUUID()};
 const placed=await f.ok('/api/canvas/assembly/apply',apply);
 const layer=placed.project.pages[0].instances.at(-1);
 assert.deepEqual(placed.instanceIds,[layer.id]);
 assert.deepEqual((await f.ok('/api/canvas/assembly/apply',apply)).instanceIds,[layer.id]);
 const version=placed.project.versions.find(value=>value.id===layer.versionId);
 assert.equal(version.canvasDelivery.sourceVersionId,scope.sourceVersionId);
 assert.equal(version.canvasDelivery.attemptId,artifact.attemptId);
 assert.equal(version.canvasDelivery.sha256,sha(bytes));
 assert.equal(version.sha256,sha(tight));
 assert.deepEqual([layer.width,layer.height],[31,23]);
 await rm(f.outputDirectory,{recursive:true});
 const reopened=await f.ok(base+'/open',{});
 assert.deepEqual(await f.ok(base+'/assets/'+layer.versionId),tight);
 const snapshot=await f.ok(base+'/prepare-export',{pageId:f.pageId,revision:reopened.revision});
 assert.equal(snapshot.layout.layers.at(-1).asset,'assets/sign-in-panel.png');
 assert.equal(snapshot.layout.layers.at(-1).quality,'qualified');
 const exported=await f.ok(base+'/finish-export',{exportId:snapshot.id,png:solidPng(83,77).toString('base64'),fonts:[],includeOriginals:true});
 const design=pngCoverage(await f.ok(base+'/exports/'+exported.id+'/assets/sign-in-panel.png'));
 assert.deepEqual([design.width,design.height],[31,23]);
 assert.deepEqual(await f.ok(base+'/exports/'+exported.id+'/originals/sign-in-panel.png'),tight);
 assert.equal((await f.ok(base+'/exports/'+exported.id+'/layout.json')).layers.at(-1).versionId,layer.versionId);
});

test('右侧合格卡可预览、确认和手动拖放，再从正常入口编辑、保存和导出',async t=>{
 const f=await fixture(t),{requestId}=await f.start(),base='/api/projects/'+f.projectId;
 for(const action of qualifiedActions)await f.workflow(action);
 const {members:[member]}=await f.plugin({action:'sync',requestId});
 const [{id:artifactId}]=member.artifacts;
 const page=await openEditorPage({origin:f.canvas.href,previewPng:f.bytes.toString('base64')});t.after(()=>page.dispose());
 const {$}=page;
 const initial=await f.ok(base),originalId=initial.pages[0].instances[0].id;
 const stageLayer=id=>`.instance[data-id="${id}"]`;
 const layerCommand=label=>page.document.querySelectorAll('.layer-tools')[0].querySelectorAll('button').find(item=>item.textContent===label);
 await page.click(stageLayer(originalId));
 await layerCommand('显示 / 隐藏').onclick();await page.idle();
 assert.equal($(stageLayer(originalId)).hidden,true);
 const check=await page.waitFor(()=>$('#canvas-assembly-select-'+artifactId),'合格卡的初排勾选');
 assert.equal($('#workspace-images').hidden,false);
 assert.equal($('#canvas-component-review').open,true);
 assert.equal($('#viewport').parentElement,$('#canvas-observation-assembly-canvas'));
 check.checked=true;check.onchange();
 await page.click('#canvas-assembly-preview');
 assert.equal($('#canvas-assembly-overlay').children[0].style.left,'4px');
 assert.equal((await f.ok(base)).pages[0].instances.length,1);
 await page.click('#add-text');
 await $('#history-actions').querySelectorAll('button')[0].onclick();await page.idle();
 await page.click('#canvas-assembly-apply');
 assert.match($('#canvas-assembly-status').textContent,/采用失败.*预览后工程已更新/);
 assert.equal((await f.ok(base)).pages[0].instances.length,1);
 await page.click('#canvas-assembly-preview');
 await page.click('#canvas-assembly-apply');
 assert.equal($('#canvas-component-review').open,true);
 const first=(await f.ok(base)).pages[0].instances.at(-1);
 assert.equal(first.x,4);
 assert.equal($('#canvas-assembly-overlay'),null);
 const transfer={effectAllowed:'',types:[],values:new Map(),
  setData(type,value){this.values.set(type,value);this.types.push(type);},getData(type){return this.values.get(type);}};
 $('#canvas-assembly-place-'+artifactId).ondragstart({dataTransfer:transfer});
 const gate=page.delayNextResponse({path:'/api/canvas/assembly/apply'});
 const drop=$('#stage').ondrop({dataTransfer:transfer,clientX:122,clientY:168,preventDefault(){}});
 await gate.arrived;gate.disconnect();await drop;
 assert.match($('#canvas-assembly-status').textContent,/采用失败/);
 assert.equal($('#canvas-assembly-apply').textContent,'重试本次采用');
 await page.click('#canvas-assembly-apply');
 await page.idle();
 const afterDrop=await f.ok(base),dropped=afterDrop.pages[0].instances.at(-1);
 assert.equal(afterDrop.pages[0].instances.length,3);
 assert.notEqual(dropped.id,first.id);
 assert.equal(dropped.versionId,first.versionId);
 assert.deepEqual([dropped.x,dropped.y],[22,18]);
 await page.click('#canvas-observation-close');
 assert.equal($('#canvas-component-review').open,false);
 assert.equal($('#viewport').parentElement,$('#workspace-images'));
 assert.equal($('#canvas-current-action').hidden,true);
 await page.click('#canvas-edit-toggle');
 await page.click(stageLayer(dropped.id));
 assert.equal($('#layer-properties').hidden,false);
 assert.equal($('#layer-material-versions').hidden,false);
 await page.click('#layer-material-versions');
 const bound=$('#version-preview-'+dropped.versionId);
 assert.match(bound.parentElement.querySelector('span').textContent,/当前绑定/);
 assert.equal(page.document.activeElement,bound);
 await page.click('#generation-back');
 assert.equal(page.document.activeElement.id,'layer-material-versions');
 const properties=$('#properties-form');
 properties.elements.name.value='签到底板 · 显示名';
 properties.elements.width.value='25.4';properties.elements.x.value='15';
 properties.onsubmit({target:properties,preventDefault(){}});
 await page.idle();
 await page.click('#add-text');
 const form=$('#text-form');form.elements.content.value='第 3 天';
 await form.onsubmit({target:form,preventDefault(){}});
 await layerCommand('下移').onclick();await page.idle();
 await page.click('#save-button');
 const reopened=await f.ok(base+'/open',{});
 assert.deepEqual(reopened.pages[0].instances.slice(-2).map(({name,x,width,content})=>({name,x,width,content})),[
  {name:'普通文字',x:24,width:240,content:'第 3 天'},
  {name:'签到底板 · 显示名',x:15,width:25,content:undefined}]);
 await page.click('#export-button');
 await page.click('#export-generate');
 assert.match($('#export-status').textContent,/导出已完成/);
 const links=$('#export-files').querySelectorAll('a');
 const layout=await f.ok(links.find(link=>link.download==='layout.json').href);
 assert.equal(layout.pageId,f.pageId);
 assert.equal(layout.layers[0].effectiveVisible,false);
 assert.equal(layout.layers.at(-2).content,'第 3 天');
 assert.equal(layout.layers.at(-1).name,'签到底板 · 显示名');
 const resized=layout.layers.at(-1);
 assert.equal(resized.asset,'assets/sign-in-panel-25x22.png');
 const download=links.find(link=>link.download==='sign-in-panel-25x22.png');
 const design=pngCoverage(await f.ok(download.href));
 assert.deepEqual([design.width,design.height],[resized.width,resized.height]);
 assert.equal(links.filter(link=>link.download==='sign-in-panel.png').length,1);
 await page.click('#export-back');assert.equal($('#page-export').hidden,true);
 await page.click('#assets-button');
 assert.match($('#library-version-'+dropped.versionId).querySelector('.library-usage').textContent,/已采用合格 PNG/);
});

test('缺少观察位置的合格卡待手动放置，两个同名版本分别导出裁边 PNG',async t=>{
 const f=await fixture(t,{observations:[]}),base='/api/projects/'+f.projectId;
 const versions=[];
 for(const output of [f.outputDirectory,join(f.root,'签到返修切图')]){
  const {requestId}=await f.start(output);
  for(const action of qualifiedActions)await f.workflow(action,output);
  const {members:[member]}=await f.plugin({action:'sync',requestId});
  const artifact=member.artifacts.find(item=>item.kind==='qualified');
  versions.push({requestId,artifactId:artifact.id,bytes:await readFile(artifact.path)});
 }
 assert.notDeepEqual(versions[0].bytes,versions[1].bytes);
 const scope={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.canvas.searchParams.get('componentSource'),revisionId:f.revisionId};
 const getRevision=async()=>(await f.ok(base)).revision;
 const selected=versions.map(({requestId,artifactId})=>({requestId,artifactId}));
 const input={...scope,revision:await getRevision(),selected};
 const preview=await f.ok('/api/canvas/assembly/preview',input);
 assert.deepEqual(preview.entries,[]);assert.deepEqual(preview.pending.map(item=>item.artifactId),selected.map(item=>item.artifactId));
 assert.equal((await f.call('/api/canvas/assembly/apply',{...input,operationId:randomUUID(),previewDigest:preview.digest})).status,409);
 const first={...input,selected:selected.slice(0,1),position:{x:7,y:10},operationId:randomUUID()};
 const firstResult=await f.ok('/api/canvas/assembly/apply',first);
 const stale=await f.call('/api/canvas/assembly/apply',{...first,selected:selected.slice(1),operationId:randomUUID()});
 assert.equal(stale.status,409);assert.match(stale.value.error,/预览后工程已更新/);
 assert.deepEqual((await f.ok(base)).pages,firstResult.project.pages);
 const {project}=await f.ok('/api/canvas/assembly/apply',{...input,revision:await getRevision(),selected:selected.slice(1),position:{x:11,y:21},operationId:randomUUID()});
 const snapshot=await f.ok(base+'/prepare-export',{pageId:f.pageId,revision:project.revision});
 const layers=snapshot.layout.layers.slice(-2);
 assert.deepEqual(layers.map(({asset,x,y})=>[asset,x,y]),[['assets/sign-in-panel.png',7,10],['assets/sign-in-panel-2.png',11,21]]);
 assert.notEqual(layers[0].versionId,layers[1].versionId);
 assert.equal(layers[0].componentId,layers[1].componentId);
 const assets=snapshot.assets.slice(-2).map(asset=>Buffer.from(asset.png,'base64'));
 assert.notDeepEqual(assets[0],assets[1]);
 for(const [index,bytes] of assets.entries()){
  assert.deepEqual(pngCoverage(bytes),{width:30,height:22,alphaBounds:[0,0,30,22]});
  const version=project.versions.find(record=>record.id===layers[index].versionId);
  assert.equal(version.canvasDelivery.sha256,sha(versions[index].bytes));
  assert.equal(version.sha256,sha(bytes));
 }
 assert.deepEqual(layers.map(({width,height})=>[width,height]),[[30,22],[30,22]]);
 const reordered=await f.ok(base+'/layers',{action:'lower',pageId:f.pageId,ids:[layers[1].id]});
 const next=await f.ok(base+'/prepare-export',{pageId:f.pageId,revision:reordered.revision});
 assert.deepEqual(next.layout.layers.slice(-2).map(layer=>layer.asset),['assets/sign-in-panel-2.png','assets/sign-in-panel.png']);
 const {id}=await f.ok(base+'/finish-export',{exportId:next.id,png:f.bytes.toString('base64'),fonts:[]});
 for(const [index,path] of ['sign-in-panel.png','sign-in-panel-2.png'].entries())
  assert.deepEqual(await f.ok(base+'/exports/'+id+'/assets/'+path),assets[index]);
});

const colors=list+'| C02 | 绿色底板 | 包含绿色连续边框，排除数字 | 透明PNG | sign-in-green |\n';
async function paletteFixture(t,secondGroup=false){
 const palette={group:'签到',difference:'color',target:'#4b81bf',evidence:'底板轮廓、纹理和用途一致，仅底色不同'};
 const extras=secondGroup?'| C03 | 购买面板 | 包含蓝色购买面板，排除文字 | 透明PNG | buy-panel |\n| C04 | 红色面板 | 包含红色购买面板，排除文字 | 透明PNG | buy-red |\n':'';
 const f=await fixture(t,{listing:colors+extras,observations:[
  {...observation,palette,referenceBBox:[4,30,34,52],repeatBoxes:[[4,3,34,25]],
   instanceDetails:[{placementId:'a',occlusion:.4},{placementId:'b',occlusion:0,completeness:1}]},
  {...observation,componentId:'C02',referenceBBox:[40,3,70,25],repeatBoxes:[[40,30,70,52]],
   instanceDetails:[{placementId:'c',completeness:.8},{placementId:'d',presentation:{grayscale:1}}],
   palette:{...palette,target:'#269e58'}},
  ...(secondGroup?['C03','C04'].map((componentId,index)=>({...observation,componentId,referenceBBox:[36,26+index,42,29+index],z:3,
   palette:{...palette,group:'购买',target:index?'#ff4400':'#4b81bf'}})):[])
 ]});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.canvas.searchParams.get('componentSource'),componentRevision:f.revisionId};
 const prepare=()=>f.ok('/api/canvas/component-observation/prepare',target);
 const {list,source}=await prepare();
 const confirm=componentIds=>f.call('/api/canvas/component-observation/confirm',{...target,componentIds,sourceSha256:source.sha256,
  listSha256:list.listSha256,observationVersion:list.observationVersion,intent:'production',callLimit:componentIds.length,attemptPolicy:'stop-on-first-failure'});
 return {...f,target,prepare,confirm};
}

test('画布只批准遮挡少且完整的正常母版，冻结改色依赖与额度，保留原观察顺序',async t=>{
 const f=await paletteFixture(t);
 const preview=await f.ok('/api/canvas/component-production/prepare',f.target);
 const bypass=await f.call('/api/canvas/component-production/start',{target:preview.target,outputDirectory:f.root});
 assert.equal(bypass.status,409);
 assert.match(bypass.value.error,/母版.*确认/);
 const blocked=await f.confirm(['C02']);
 assert.equal(blocked.status,409);
 assert.match(blocked.value.error,/改色/);
 assert.equal((await f.confirm(['C01'])).status,200);
 const {list}=await f.prepare(),[approval]=list.approvals;
 assert.deepEqual(list.observations[0].referenceBBox,[4,30,34,52]);
 assert.deepEqual(approval.members.map(m=>m.observation.referenceBBox),[[4,3,34,25]]);
 assert.deepEqual(approval.componentCallLimits,{C01:1});
 assert.deepEqual(approval.colorPlan.items.map(m=>[m.id,m.action,m.baseId,m.target]),
  [['C01','generate','C01','#4b81bf'],['C02','recolor','C01','#269e58']]);
 assert.equal(approval.colorPlan.workflowFingerprint,approval.workflow.fingerprint);
 assert.equal(approval.colorPlan.styleVersionId,null);
 assert.match(approval.colorPlan.digest,/^[a-f0-9]{64}$/);
 const {runs}=await f.ok('/api/canvas/component-production/state?'+new URLSearchParams(f.target));
 assert.deepEqual(runs,[]);
});

async function dispatchPalette(f,ids=['C01']){
 const result=await f.confirm(ids);
 assert.equal(result.status,200,JSON.stringify(result.value));
 const {list}=await f.prepare(),componentApproval=list.approvals[0].id;
 const api=(action,input)=>f.ok('/api/canvas/component-production/'+action,input);
 const input={...f.target,componentApproval};
 const {taskId,packagePath,packageSha256}=await api('handoff',input);
 const actor=randomUUID();
 const act=(action,params)=>api('execute',{action,taskId,packageSha256,actor:action==='assign'?randomUUID():actor,params});
 await act('assign');
 const claim=await act('take');
 assert.deepEqual(claim.scope,ids);
 const {requestId}=await act('initialize',fixtureSpecs(claim.scope));
 const first=await act('advance');
 assert.equal(first.componentId,'C01');
 const task=JSON.parse(await readFile(packagePath));
 const receipt=async action=>run(process.env.LAYERSCENE_PYTHON??'python',
  ['-B',fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url)),dirname(claim.workflow.skillFile),action,
   f.root,f.filePath,task.frozenListPath,claim.outputDirectory,JSON.stringify({owner:task.owner+'-'+actor,runId:task.runId})],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 return {sync:()=>api('sync',{requestId}),receipt,act,requestId,api,packageSha256,input};
}

test('母版技术通过后自动派生，重复同步沿用原请求、配方和图片消耗',async t=>{
 const f=await paletteFixture(t),{sync,receipt,requestId}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 const first=await sync();
 assert.deepEqual(first.members.map(m=>m.status),['qualified']);
 assert.equal(first.summary.reserved_calls,1);
 assert.equal(first.summary.call_evidence.recorded_return_receipts,1);
 assert.equal(first.variants?.length,1,JSON.stringify(first.variants));
 const [variant]=first.variants;
 assert.equal(variant.status,'ready',variant.reason);
 assert.equal(variant.id,'C02');
 const project=await f.ok('/api/projects/'+f.projectId);
 const base=project.versions.find(v=>v.canvasDelivery?.requestId===requestId);
 const derived=project.versions.find(v=>v.id===variant.versionId);
 assert.equal(derived.origin,'recolor');
 assert.equal(derived.reviewStatus,'pending');
 assert.equal(derived.recipe.baseVersionId,base.id);
 assert.equal(derived.recipe.baseSha256,base.sha256);
 assert.equal(derived.recipe.regions[0].target,'#269E58');
 assert.equal(sha(await f.ok(variant.imageUrl)),derived.sha256);
 const repeat=await sync();
 assert.deepEqual(repeat.variants,first.variants);
 assert.equal(repeat.summary.reserved_calls,1);
 assert.equal((await f.ok('/api/projects/'+f.projectId)).revision,project.revision);
});

test('整组审核与采用母版和变体，四个实例按配色与灰度分别还原',async t=>{
 const f=await paletteFixture(t),{sync,receipt,requestId,api}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 const {variants:[variant],colorPlan}=await sync();
 const review={requestId,planDigest:colorPlan.digest,baseId:'C01',versionIds:[variant.versionId]};
 const rest='/api/canvas/component-restoration';
 const state=async()=>(await f.ok(rest+'/state?'+new URLSearchParams(f.target))).restoration;
 assert.equal((await f.call('/api/canvas/component-production/review',{...review,verdict:'adopt',versionIds:[]})).status,409);
 await api('review',{...review,verdict:'reject'});
 assert.equal((await state()).status,'missing');
 const page=await openEditorPage({origin:f.canvas.href,previewPng:f.bytes.toString('base64')});
 t.after(()=>page.dispose());
 const adopt=await page.waitFor(()=>page.$('#canvas-palette-adopt-'+requestId+'-C01'),'整组采用按钮');
 const group=page.$('#canvas-palette-'+requestId+'-C01');
 assert.match(group.querySelector('strong').textContent,/签到.*本机改色/);
 assert.equal(group.querySelectorAll('img').length,2);
 await adopt.onclick();
 const run=await sync();
 assert.equal(run.colorReviews.C01.verdict,'adopt');
 const restored=await state();
 assert.equal(restored.status,'ready',JSON.stringify(restored.issues));
 const project=await f.ok('/api/projects/'+f.projectId);
 const {project:result}=await f.ok(rest+'/generate',{...f.target,versionId:restored.versionId,revision:project.revision});
 assert.deepEqual(result.pages[0].instances.map(i=>[i.placementId,i.versionId,i.presentation?.grayscale??0]).sort(),[
  ['a',variant.baseVersionId,0],['b',variant.baseVersionId,0],['c',variant.versionId,0],['d',variant.versionId,1]]);
});

test('母版待回执或审核失败时暂停该组，保留原调用与剩余额度',async t=>{
 const f=await paletteFixture(t),{sync,receipt,act,api,input,packageSha256,requestId}=await dispatchPalette(f);
 const pending=await sync();
 const [variant]=pending.variants;
 assert.equal(variant.status,'paused');
 assert.match(variant.reason,/核对/);
 assert.equal(variant.remaining,0);
 assert.equal(variant.requestId,requestId);
 assert.equal((await act('advance')).boundary,'reconcile');
 assert.equal((await api('handoff',input)).packageSha256,packageSha256);
 await receipt('interrupt-save');await receipt('accept');await receipt('reject');
 const failed=await sync();
 assert.equal(failed.variants[0].status,'paused');
 assert.match(failed.variants[0].reason,/边框|失败/);
 assert.equal(failed.variants[0].remaining,0);
 assert.equal(failed.summary.reserved_calls,1);
 assert.equal(failed.members.length,1);
 assert.equal((await f.ok('/api/projects/'+f.projectId)).versions.filter(v=>v.origin==='recolor').length,0);
 assert.equal((await f.confirm(['C02'])).status,409);
});

test('工程画布实际显示母版预算、原稿与改色图，退回后可重新采用',browserTestOptions,async t=>{
 const f=await paletteFixture(t),{sync,receipt,requestId}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 await sync();
 const browser=await openIsolatedEdge(t,f.root);if(!browser)return;
 try{
  const {call,evaluate,wait}=browser;
  await call('Page.navigate',{url:f.canvas.href});
  const group='document.getElementById("canvas-palette-'+requestId+'-C01")';
  await wait(group+'?.getClientRects().length');
  await wait('[...'+group+'.querySelectorAll("img")].filter(i=>i.naturalWidth&&i.getClientRects().length).length===2');
  const scope='document.getElementById("canvas-observation-scope")';
  await evaluate('const choice=document.getElementById("canvas-observation-intent");choice.value="production";choice.dispatchEvent(new Event("change"))');
  assert.match(await evaluate(scope+'.textContent'),/需生成基础件 1 件.*本机改色 1 件.*C02 依赖 C01/);
  assert.equal(await evaluate('document.getElementById("canvas-observation-member-C02").disabled'),true);
  const button=action=>'document.getElementById("canvas-palette-'+action+'-'+requestId+'-C01")';
  await evaluate(button('reject')+'.click()');
  await wait(group+'.textContent.includes("已退回整组")');
  await wait('document.getElementById("canvas-restoration-generate").disabled');
  await evaluate(button('adopt')+'.click()');
  await wait(group+'.textContent.includes("已采用整组")');
  await wait('!document.getElementById("canvas-restoration-generate").disabled');
 }finally{await browser.close();}
});

test('同款母版按面积与稳定身份定序，结构变化保持独立，文案更新沿用原配色',async t=>{
 const f=await paletteFixture(t),{sync,receipt}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 const {variants}=await sync();
 const prepared=await f.prepare();
 const publish=fields=>f.ok('/api/canvas/component-observation/publish',{target:prepared.target,listPath:f.listPath,listSha256:sha(colors),...fields});
 await publish({ordinaryTexts:[{content:'领取',classification:'variable',purpose:'按钮标签',referenceBBox:[6,7,18,11],evidence:'蓝色底板上的标签'}]});
 const state=await f.ok('/api/canvas/component-restoration/state?'+new URLSearchParams(f.target));
 assert.equal(state.restoration.available,2,JSON.stringify(state.restoration.issues));
 assert.deepEqual((await sync()).variants,variants);
 const next=await f.prepare();
 assert.deepEqual(next.list.observations.map(o=>o.instanceDetails),prepared.list.observations.map(o=>o.instanceDetails));
 const observations=next.list.observations.map(({componentId,referenceBBox,palette})=>({...observation,componentId,referenceBBox,palette}));
 const positions={repeatBoxes:[[4,3,34,25],[40,30,54,45]],instanceDetails:[{placementId:'z',presentation:{grayscale:0}},{placementId:'b'},{placementId:'aa',presentation:{grayscale:0}}]};
 Object.assign(observations[0],positions);
 observations[1].instanceDetails=[{placementId:'c'}];
 observations[1].palette.structureChanged=true;
 await f.ok('/api/canvas/component-observation/publish',{target:next.target,listPath:f.listPath,listSha256:sha(colors),observations});
 const ready=await f.ok('/api/canvas/component-production/prepare',f.target);
 assert.deepEqual(ready.members.map(m=>m.id),['C01','C02']);
 assert.deepEqual(ready.members[0].observation.referenceBBox,[4,3,34,25]);
});

test('同一原请求中第二组母版结果未知，第一组仍可审核采用，核对不重复派发',async t=>{
 const f=await paletteFixture(t,true),{sync,receipt,requestId,api,act}=await dispatchPalette(f,['C01','C03']);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 assert.equal((await act('advance')).componentId,'C03');
 const run=await sync();
 assert.deepEqual(run.variants.map(v=>[v.id,v.status]),[['C02','ready'],['C04','paused']]);
 const input={requestId,planDigest:run.colorPlan.digest,baseId:'C01',versionIds:[run.variants[0].versionId],verdict:'adopt'};
 await api('review',input);
 assert.equal((await act('advance')).boundary,'reconcile');
 const latest=await sync();
 assert.equal(latest.summary.reserved_calls,2);
 assert.equal(latest.colorReviews.C01.verdict,'adopt');
 assert.equal(latest.variants[1].remaining,0);
});

async function publishPalettePage(f){
 const {projectId}=f,filePath=join(f.root,'签到二.png'),listPath=join(f.root,'签到二(组件列表).md');
 await writeFile(filePath,solidPng(83,63));
 await writeFile(listPath,colors);
 const {pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),projectId,filePath});
 const api='/api/canvas/component-observation',prepared=await f.ok(api+'/prepare',{projectId,pageId,chatAnalysis:true});
 const palette={group:'签到',difference:'color',target:'#4b81bf',evidence:'相同金边和纹理，仅色相变化'};
 const observations=[{...observation,palette,z:1,repeatBoxes:[[4,30,34,52]],instanceDetails:[{placementId:'A',interactable:true},
  {placementId:'B',controlId:'claimed',condition:'已领取',interactable:false,presentation:{grayscale:1}}]},
  {...observation,z:2,componentId:'C02',referenceBBox:[40,3,70,25],repeatBoxes:[[40,30,70,52]],palette:{...palette,target:'#269e58'},
   instanceDetails:[{placementId:'C'},{placementId:'D',controlId:'locked',actionHint:'查看条件',interactable:true,presentation:{grayscale:1}}]}];
 const input={target:prepared.target,listPath,listSha256:sha(colors),observations};
 const {revisionId}=await f.ok(api+'/publish',input);
 const target={projectId,pageId,sourceVersionId:prepared.target.sourceVersionId,componentRevision:revisionId};
 return {target,observations,api,listPath,pageId,projectId};
}

test('退回配色组后，新页禁止自动采用同一配方，重新采用后可继续',async t=>{
 const f=await paletteFixture(t),{sync,receipt,api,requestId}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 const {variants:[variant],colorPlan}=await sync();
 const review={requestId,planDigest:colorPlan.digest,baseId:'C01',versionIds:[variant.versionId]};
 await api('review',{...review,verdict:'reject'});
 const {target}=await publishPalettePage(f);
 const state=async()=>(await f.ok('/api/canvas/component-restoration/state?'+new URLSearchParams(target))).restoration;
 const blocked=await state();
 assert.equal(blocked.status,'missing');
 assert.match(JSON.stringify(blocked.issues),/退回/);
 await api('review',{...review,verdict:'adopt'});
 assert.equal((await state()).status,'ready');
 assert.equal((await sync()).summary.reserved_calls,1);
});

test('同五列重新识别保护区与目标色时替换旧配方并保持零新增调用',async t=>{
 const f=await paletteFixture(t),{sync,receipt}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 const {variants:[first]}=await sync();
 const {projectId,pageId,target,api,listPath,observations}=await publishPalettePage(f);
 async function update(patch){
  Object.assign(observations[1].palette,patch);
  const prepared=await f.ok(api+'/prepare',{projectId,pageId,chatAnalysis:true});
  await f.ok(api+'/publish',{target:prepared.target,listPath,listSha256:sha(colors),observations});
  const {list}=await f.ok(api+'/prepare',target);
  const item=list.localPalette.items.find(i=>i.id==='C02');
  assert.equal(item.status,'ready',item.reason);
  const project=await f.ok('/api/projects/'+projectId);
  return project.versions.find(v=>v.id===item.versionId);
 }
 const protect=[{x:1,y:1,width:1,height:1}];
 const corrected=await update({protect});
 assert.notEqual(corrected.id,first.versionId);
 assert.deepEqual(corrected.recipe.protect,protect);
 const updated=await update({target:'#bb5566'});
 assert.equal(updated.recipe.regions[0].target,'#BB5566');
 assert.notEqual(updated.id,corrected.id);
 assert.equal((await sync()).summary.reserved_calls,1);
});

test('已有签到母版时新页自动复用并派生，四个实例与两个版本不增加生图',async t=>{
 const f=await paletteFixture(t),{sync,receipt}=await dispatchPalette(f);
 for(const action of qualifiedActions.slice(1))await receipt(action);
 const {variants:[first]}=await sync();
 const {projectId,pageId,target,api}=await publishPalettePage(f);
 const current=await f.ok(api+'/prepare',target);
 assert.deepEqual(current.list.approvals,[]);
 assert.equal((await f.call('/api/canvas/component-production/prepare',target)).status,409);
 const {runs}=await f.ok('/api/canvas/component-production/state?'+new URLSearchParams(target));
 assert.deepEqual(runs,[]);
 const rest='/api/canvas/component-restoration',base='/api/projects/'+projectId;
 const {restoration}=await f.ok(rest+'/state?'+new URLSearchParams(target));
 assert.ok(restoration.versionId,JSON.stringify(restoration.issues));
 const {revision}=await f.ok(base);
 const {project}=await f.ok(rest+'/generate',{...target,versionId:restoration.versionId,revision});
 const layers=project.pages.find(p=>p.id===pageId).instances;
 assert.deepEqual(layers.map(l=>l.versionId),[first.baseVersionId,first.baseVersionId,first.versionId,first.versionId]);
 assert.deepEqual(layers.map(l=>l.presentation?.grayscale??0),[0,1,0,1]);
 assert.equal((await sync()).summary.reserved_calls,1);
 const snapshot=await f.ok(base+'/prepare-export',{pageId,revision:project.revision});
 const {id}=await f.ok(base+'/finish-export',{exportId:snapshot.id,png:solidPng(83,63).toString('base64'),fonts:[],includeOriginals:true});
 const read=path=>f.ok(base+'/exports/'+id+'/'+path);
 const layout=await read('layout.json'),manifest=await read('manifest.json');
 assert.equal(manifest.assets.length,2);
 assert.deepEqual(layout.layers.map(l=>[l.placementId,l.presentation?.grayscale??0]),[['A',0],['B',1],['C',0],['D',1]]);
 assert.equal(layout.controls.find(c=>c.id==='claimed').interactable,false);
 assert.equal(layout.controls.find(c=>c.id==='locked').interactable,true);
 const guide=(await read(manifest.guide)).toString();
 for(const word of ['查看条件','已领取','可点击','不可点击','共用'])assert.ok(guide.includes(word),word+guide);
 for(const asset of manifest.assets)assert.equal(sha(await read(asset.path)),asset.sha256);
 const archive=await f.ok(base+'/backup',{});
 const {ProjectService}=await import('../../src/editor/project-service.js');
 const service=new ProjectService(join(f.root,'copy'));
 const {project:copy}=await service.importProject({archive});
 const color=copy.versions.find(v=>v.id===first.versionId);
 const {deriveColorVariants}=await import('../../src/editor/color-variants.js');
 const {results}=await deriveColorVariants(service,copy.id,{pageId,expectedRevision:copy.revision,items:[{
  componentId:color.componentId,editVersionId:color.id,baseVersionId:first.baseVersionId,difference:'color',sourceColor:'#4b81bf',target:'#bb5566'}]});
 assert.equal(results[0].status,'ready',results[0].reason);
 assert.notEqual(results[0].versionId,color.id);
 assert.deepEqual(copy.pages.find(p=>p.id===pageId).instances.map(l=>l.versionId),layers.map(l=>l.versionId));
 const {width,height}=color,pixels=samplePng(await service.asset(copy.id,color.id),width,height);
 const visible=pixels.findIndex((v,i)=>i%4===3&&v>0);
 assert.ok(visible>0);
 pixels[visible-1]^=127;
 const fixed=await service.layers(copy.id,{action:'apply-revision',instanceId:layers[2].id,pageId,operationId:randomUUID(),
  expectedRevision:service.current(copy.id).revision,parentVersionId:color.id,parentSha256:color.sha256,
  fileName:'绿色手修.png',preferred:true,png:encodeRgbaPng(width,height,pixels).toString('base64')});
 const standard=fixed.versions.at(-1);
 assert.equal(standard.preferredVersion.color,'#269E58');
 assert.deepEqual(fixed.pages.find(p=>p.id===pageId).instances.map(l=>l.versionId),
  [first.baseVersionId,first.baseVersionId,standard.id,color.id]);
 const reused=await deriveColorVariants(service,copy.id,{pageId,expectedRevision:fixed.revision,items:[{
  componentId:color.componentId,baseVersionId:first.baseVersionId,difference:'color',sourceColor:'#4b81bf',target:'#269e58'}]});
 assert.equal(reused.results[0].versionId,standard.id,reused.results[0].reason);
 assert.equal(sha(await service.asset(copy.id,color.id)),color.sha256);
});
