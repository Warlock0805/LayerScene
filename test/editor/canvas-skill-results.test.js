import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {createEditorServer} from '../../src/editor/server.js';
import {componentProductionListPath} from '../../src/editor/canvas-component-observation.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

const run=promisify(execFile);
const sum=content=>createHash('sha256').update(content).digest('hex');
const png=solidPng(80,60);
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
const componentSkill=fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const pluginScript=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-skill-results-'))),materials=join(root,'指定素材');
 await mkdir(materials);
 t.after(()=>rm(root,{recursive:true,force:true}));
 async function start(componentProductionSkillDirectory=componentSkill,releases){
  const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentProductionSkillDirectory,componentOptions:{runtimeOptions:{releases}}}));
  let closed=false;
  const close=async()=>{if(!closed){closed=true;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
  t.after(close);
  const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body)=>{
   const res=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'x-layerscene-token':token,'content-type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)});
   return {status:res.status,value:res.headers.get('content-type')?.startsWith('application/json')?await res.json():Buffer.from(await res.arrayBuffer())};
  };
  const ok=async(path,body)=>{
   const result=await call(path,body);assert.equal(result.status,200,JSON.stringify(result.value));return result.value;
  };
  const scope=join(root,'scope.json');
  await writeFile(scope,JSON.stringify({origin,mode:'canvas'}));
  const plugin=async args=>JSON.parse((await run(process.execPath,[pluginScript,'--canvas-config',scope,'--call',
   JSON.stringify({name:'layerscene_open_skill_results',arguments:args})],{windowsHide:true})).stdout);
  return {origin,call,ok,plugin,close};
 }
 return {root,materials,start,...await start()};
}

async function looseComponent(root){
 const sourcePath=join(root,'签到.png'),listPath=join(root,'签到(组件列表).md'),output=join(root,'签到切图');
 await mkdir(join(output,'temp'),{recursive:true});
 await writeFile(sourcePath,png);await writeFile(listPath,list);
 await writeFile(join(output,'sign-in-panel.png'),solidPng(34,29));
 await writeFile(join(output,'temp','sign-in-panel.png'),solidPng(36,29));
 return {sourcePath,listPath,output};
}

test('聊天打开指定历史目录，分开显示待核对成品和候选，服务重开后仍可查看',async t=>{
 const f=await fixture(t),{sourcePath,listPath,output}=await looseComponent(f.materials);
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:sourcePath,createProject:true});
 await writeFile(join(f.root,'unrelated.png'),png);
 const canvas=new URL(f.origin);canvas.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId});
 const result=await f.plugin({directory:f.materials,canvasUrl:canvas.href});
 assert.equal(result.projectId,projectId);
 assert.equal(result.entries.length,1);
 const [entry]=result.entries;
 assert.equal(entry.source.path,sourcePath);
 assert.equal(entry.list.path,listPath);
 assert.deepEqual(entry.members.map(({id,englishName,status})=>({id,englishName,status})),[{id:'C01',englishName:'sign-in-panel',status:'needs-review'}]);
 const [formal,candidate]=entry.members[0].files;
 assert.deepEqual([formal.path,candidate.path],[join(output,'sign-in-panel.png'),join(output,'temp','sign-in-panel.png')]);
 assert.deepEqual([formal.status,candidate.status],['needs-review','candidate']);
 assert.equal(entry.members[0].adoptable,false);
 assert.deepEqual(await f.ok(formal.url),solidPng(34,29));
 const page=await openEditorPage({origin:result.url});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#canvas-skill-results-items').querySelector('summary')?.textContent.includes('待核对'),'历史结果与原文件');
 await page.$('#canvas-skill-results-items').querySelectorAll('button').find(button=>button.textContent==='查看组件清单').onclick();
 await page.waitFor(()=>page.$('#canvas-file-preview-text').textContent===list,'原五列清单字节');
 assert.equal(page.$('#canvas-file-preview-close').getAttribute('aria-label'),'关闭文件预览');
 await page.click('#canvas-file-preview-close');
 assert.equal(page.$('#canvas-skill-results').hidden,false);
 await page.click('#canvas-skill-results-close');
 assert.equal(page.$('#canvas-skill-results').hidden,true);
 await f.close();
 const reopened=await f.start();
 const saved=await reopened.ok('/api/canvas/skill-results?'+new URLSearchParams({projectId,registrationId:result.registrationId}));
 assert.deepEqual(saved.entries,result.entries);
 assert.equal(sum(await readFile(listPath)),sum(list));
});

async function originalContract(t){
 const f=await fixture(t),sourcePath=join(f.materials,'签到.png'),listPath=join(f.materials,'签到(组件列表).md'),outputDirectory=join(f.materials,'签到切图');
 await writeFile(sourcePath,png);await writeFile(listPath,list);
 const script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 await run(process.env.LAYERSCENE_PYTHON??'python',['-B',script,componentSkill,'initialize',f.materials,sourcePath,listPath,outputDirectory],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:sourcePath,createProject:true});
 return {f,projectId,pageId,sourcePath,listPath,outputDirectory};
}

test('历史契约首次关联前缺失原工作流，多次登记仍保留核对依据并等待原版恢复',async t=>{
 const {f,projectId,pageId}=await originalContract(t);
 const register=server=>server.ok('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const {registrationId,entries:[entry]}=await register(f);
 assert.ok(entry.canLink&&entry.contractSha256&&entry.verificationWorkflow);
 const link={projectId,pageId,registrationId,entryId:entry.id};
 await f.close();
 const active=await createWorkflowRuntime().requireBundledWorkflow('black-white-pair-ui-assets');
 assert.notEqual(active.fingerprint,entry.verificationWorkflow.fingerprint);
 const missing=await f.start(active.root,[active]);
 for(let i=0;i<2;i++){
  const {entries:[blocked]}=await register(missing);
  assert.equal(blocked.canLink,false);
  assert.equal(blocked.contractSha256,entry.contractSha256);
  assert.deepEqual(blocked.verificationWorkflow,entry.verificationWorkflow);
 }
 assert.equal((await missing.call('/api/canvas/skill-results/link',link)).status,409);
 await missing.close();
 const restored=await f.start(active.root);
 const {sourceVersionId,revisionId}=await restored.ok('/api/canvas/skill-results/link',link);
 const scope=new URLSearchParams({projectId,pageId,sourceVersionId,componentRevision:revisionId});
 const {runs:[record]}=await restored.ok('/api/canvas/component-production/state?'+scope);
 assert.deepEqual(record.workflow,entry.verificationWorkflow);
});

test('历史契约在画布及批量重开时保留首次复核版本，切换或缺少当前规则不影响读取',async t=>{
 const {f,projectId,pageId,sourcePath,listPath,outputDirectory}=await originalContract(t);
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.materials,files:[{filePath:sourcePath}]});
 const path='/api/batch-workbench/'+batch.id;
 const inspect=async server=>{
  const archive=await server.ok('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
  const {requestId,sourceVersionId,revisionId}=await server.ok('/api/canvas/skill-results/link',{projectId,pageId,registrationId:archive.registrationId,entryId:archive.entries[0].id});
  const scope=new URLSearchParams({projectId,pageId,sourceVersionId,componentRevision:revisionId});
  const {runs:[record]}=await server.ok('/api/canvas/component-production/state?'+scope);
  const {entries:[entry]}=await server.ok(path+'/resume',{action:'register',kind:'list',itemId:batch.items[0].id,filePath:listPath,evidence:{outputDirectory}});
  const {pages:[page]}=await server.ok(path+'/production');
  assert.equal(page.issues.length,0,JSON.stringify(page.issues));
  return {requestId,workflow:record.workflow.fingerprint,archive:entry.provenance?.verificationWorkflow?.fingerprint};
 };
 const original=await inspect(f);
 await f.close();
 for(const directory of ['black-white-pair-ui-assets-2026-12-16-optimized','unavailable']){
  const reopened=await f.start(join(f.root,directory));
  assert.deepEqual(await inspect(reopened),original);
  await reopened.close();
 }
 assert.equal(original.archive,original.workflow);
});

test('有原审核的历史组件进入原界面组件观察，篡改后失去资格',async t=>{
 const f=await fixture(t),sourcePath=join(f.materials,'签到.png'),listPath=join(f.materials,'原审批','C03(组件列表).md'),output=join(f.materials,'签到切图');
 await mkdir(join(f.materials,'原审批'));
 await writeFile(sourcePath,png);await writeFile(listPath,list);
 const script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 for(const action of ['initialize','reserve','interrupt-save','accept','approve'])
  await run(process.env.LAYERSCENE_PYTHON??'python',['-B',script,componentSkill,action,f.materials,sourcePath,listPath,output],
   {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:sourcePath,createProject:true});
 const archive=await f.ok('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const [entry]=archive.entries;
 assert.equal(entry.members[0].status,'qualified',JSON.stringify(entry));
 const original=await readFile(join(output,'two-stage-contract.json'));
 const input={projectId,registrationId:archive.registrationId,entryId:entry.id};
 const linked=await f.ok('/api/canvas/skill-results/link',input);
 assert.equal(linked.pageId,pageId);
 const {sourceVersionId,revisionId,requestId}=linked;
 assert.equal((await f.ok('/api/canvas/skill-results/link',input)).requestId,requestId);
 const scope=new URLSearchParams({projectId,pageId,sourceVersionId,componentRevision:revisionId});
 const {runs:[record]}=await f.ok('/api/canvas/component-production/state?'+scope);
 assert.equal(record.requestId,requestId);
 assert.equal(record.members[0].status,'qualified');
 const art=record.members[0].artifacts.find(item=>item.kind==='qualified');
 assert.deepEqual(await f.ok(art.imageUrl),await readFile(join(output,'sign-in-panel.png')));
 const view=new URL(f.origin);view.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId,componentSource:sourceVersionId,componentRevision:revisionId});
 const page=await openEditorPage({origin:view.href});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('.canvas-production-status')?.textContent==='合格','原组件观察卡片里的合格历史 PNG');
 await writeFile(art.path,solidPng(34,29));
 assert.equal((await f.call(art.imageUrl)).status,409);
 const changed=await f.ok('/api/canvas/component-production/sync',{requestId});
 assert.ok(changed.authorityError);
 const state=await f.ok('/api/canvas/skill-results?'+new URLSearchParams({projectId,registrationId:archive.registrationId}));
 assert.equal(state.entries[0].members[0].adoptable,false);
 assert.deepEqual(await readFile(join(output,'two-stage-contract.json')),original);
});

test('同名组件依各自图片与清单显示，移走已登记来源时可定位缺失项',async t=>{
 const f=await fixture(t),first=join(f.materials,'一组'),second=join(f.materials,'二组');
 const a=await looseComponent(first),b=await looseComponent(second);
 await writeFile(b.sourcePath,solidPng(81,62));
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:a.sourcePath,createProject:true});
 const archive=await f.ok('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 assert.equal(archive.entries.length,2);
 assert.notEqual(archive.entries[0].source.sha256,archive.entries[1].source.sha256);
 assert.equal(archive.entries[0].members[0].englishName,archive.entries[1].members[0].englishName);
 assert.notEqual(archive.entries[0].members[0].files[0].url,archive.entries[1].members[0].files[0].url);
 await rm(b.listPath);
 const state=await f.ok('/api/canvas/skill-results?'+new URLSearchParams({projectId,registrationId:archive.registrationId}));
 const missing=state.entries.find(item=>item.list?.path===b.listPath);
 assert.equal(missing.list.status,'needs-review');
 assert.equal(missing.list.available,false);
 assert.equal(missing.members[0].adoptable,false);
 assert.ok(state.entries.some(item=>item.source?.path===a.sourcePath&&item.source.available));
});

test('切图目录的原契约识别内部源图副本，其他同名 PNG 仍可核对',async t=>{
 const f=await fixture(t),sourcePath=join(f.materials,'签到.png'),listPath=join(f.materials,'签到(组件列表).md'),output=join(f.materials,'签到切图');
 await writeFile(sourcePath,png);await writeFile(listPath,list);
 const script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 await run(process.env.LAYERSCENE_PYTHON??'python',['-B',script,componentSkill,'initialize',f.materials,sourcePath,listPath,output],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const record=join(output,'two-stage-contract.json'),heldRecord=join(f.materials,'暂存原契约.json');
 const sourceCopy=join(output,'source-image.png'),other=join(output,'其他切图');
 const unknown=join(other,'source-image.png'),unknownBytes=solidPng(34,29);
 await mkdir(other);await writeFile(unknown,unknownBytes);
 await rename(record,heldRecord);
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:sourcePath,createProject:true});
 const archive=await f.ok('/api/canvas/skill-results',{projectId,pageId,directory:output});
 assert.ok(archive.entries.flatMap(entry=>entry.files).some(file=>file.path===sourceCopy&&file.status==='needs-review'));
 await rename(heldRecord,record);
 const state=await f.ok('/api/canvas/skill-results?'+new URLSearchParams({projectId,registrationId:archive.registrationId}));
 assert.ok(state.entries.some(entry=>entry.record?.path===record));
 const artifacts=state.entries.flatMap(entry=>[...entry.files,...entry.members.flatMap(member=>member.files)]);
 assert.equal(artifacts.some(file=>file.path===sourceCopy),false);
 const listed=artifacts.find(file=>file.path===unknown);
 assert.equal(listed?.status,'needs-review');
 assert.deepEqual(await f.ok(listed.url),unknownBytes);
 assert.deepEqual(await readFile(sourceCopy),png);
});

async function verifyHistoricalListRecovery(t,useRenamedSource){
 const f=await fixture(t),sourcePath=join(f.materials,'签到.png'),output=join(f.materials,'签到切图');
 const listPath=componentProductionListPath(join(f.materials,'签到(组件列表).md'),randomUUID());
 await mkdir(dirname(listPath));
 await writeFile(sourcePath,png);await writeFile(listPath,list);
 const script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 for(const action of ['initialize','reserve'])
  await run(process.env.LAYERSCENE_PYTHON??'python',['-B',script,componentSkill,action,f.materials,sourcePath,listPath,output],
   {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 let importedPath=sourcePath;
 if(useRenamedSource){
  await mkdir(join(f.root,'另一个素材目录'));
  importedPath=join(f.root,'另一个素材目录','异名图版.png');
  await writeFile(importedPath,png);
 }
 const {projectId,pageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:importedPath,createProject:true});
 const registration=await f.ok('/api/canvas/skill-results',{projectId,pageId,directory:f.materials});
 const entry=registration.entries.find(item=>item.canLink&&item.originalList?.path===listPath);
 assert.ok(entry);
 const {sourceVersionId,revisionId:componentRevision}=await f.ok('/api/canvas/skill-results/link',
  {projectId,pageId,registrationId:registration.registrationId,entryId:entry.id});
 const download=id=>'/api/canvas/component-observation/download?'+new URLSearchParams({projectId:id,pageId,sourceVersionId,componentRevision});
 assert.deepEqual(await f.ok(download(projectId)),Buffer.from(list));
 const archive=await f.ok('/api/projects/'+projectId+'/backup',{});
 const packed=archive.files.find(file=>file.path.startsWith('reviewed-components/')&&file.sha256===sum(list));
 assert.ok(packed);
 const {digest,...legacy}=archive;
 legacy.files=legacy.files.filter(file=>file.path!==packed.path);
 legacy.digest=sum(JSON.stringify(legacy));
 const {status,value:{project:copy,recovery}}=await f.call('/api/project-import',{archive:legacy});
 assert.equal(status,201);
 assert.deepEqual(await f.ok(download(copy.id)),Buffer.from(list));
 assert.equal(recovery.issues.some(issue=>issue.path===packed.path),false);
 assert.equal(recovery.dispatchGranted,false);
 const imported=await f.call('/api/project-import',{archive});
 assert.equal(imported.status,201);
 const guarded=imported.value.project.id;
 await rm(join(f.root,'projects',guarded,packed.path));
 assert.equal((await f.call(download(guarded))).status,409);
 if(useRenamedSource){
  await writeFile(sourcePath,solidPng(80,60,64));
  assert.equal((await f.call(download(copy.id))).status,409);
  await writeFile(sourcePath,png);
  assert.deepEqual(await f.ok(download(copy.id)),Buffer.from(list));
 }
 await writeFile(listPath,list+'\n');
 assert.equal((await f.call(download(copy.id))).status,409);
}
test('旧备份可核对原历史登记的冻结清单，包内已归档清单仍须有效',t=>verifyHistoricalListRecovery(t,false));

test('历史清单通过原登记源图名称恢复到已复用异名素材的图版',t=>verifyHistoricalListRecovery(t,true));
