import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const run=promisify(execFile);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
const observation={componentId:'C01',referenceBBox:[4,3,34,25],includes:'连续边框',excludes:'数字',
 evidence:'受控夹具的原图区域',status:'observed',observationMethod:'actual-image-review'};
const workspaceSkill=fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const skill=process.env.LAYERSCENE_TEST_CANVAS_COMPONENT_SKILL??workspaceSkill;

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-production-')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentProductionSkillDirectory:skill}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},
   body:body===undefined?undefined:JSON.stringify(body)});
  const value=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 }
 async function ok(path,body){
  const result=await call(path,body);assert.equal(result.status,200,JSON.stringify(result.value));return result.value;
 }
 const filePath=join(root,'签到.png'),listPath=join(root,'签到(组件列表).md'),bytes=solidPng(80,60);
 await writeFile(filePath,bytes);await writeFile(listPath,list);
 const {projectId,pageId}=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,createProject:true});
 const prepared=await ok('/api/canvas/component-observation/prepare',{projectId,pageId});
 const {revisionId}=await ok('/api/canvas/component-observation/publish',{target:prepared.target,listPath,listSha256:sha(list),observations:[observation]});
 const canvas=new URL(origin);
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId,pageId,componentSource:prepared.target.sourceVersionId,componentRevision:revisionId,componentId:'C01'}))
  canvas.searchParams.set(key,value);
 const scope=join(root,'scope.json'),serverScript=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
 await writeFile(scope,JSON.stringify({origin,projectId,pageId,instanceId:'fixture-instance',targetThreadId:'fixture-thread',role:'component-production'}));
 const plugin=async args=>JSON.parse((await run(process.execPath,[serverScript,'--scope',scope,'--call',
  JSON.stringify({name:'layerscene_component_production',arguments:args})],{windowsHide:true})).stdout);
 const outputDirectory=join(root,'签到切图'),script=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
 const workflow=action=>run(process.env.LAYERSCENE_PYTHON??'python',['-B',script,skill,action,root,filePath,listPath,outputDirectory],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 async function start(){
  const {target}=await plugin({action:'prepare',canvasUrl:canvas.href});
  await workflow('initialize');
  return plugin({action:'start',target,outputDirectory,canvasUrl:canvas.href});
 }
 return {root,origin,call,ok,canvas,plugin,projectId,pageId,revisionId,filePath,listPath,bytes,workflow,start,outputDirectory};
}

test('制作聊天定位冻结选定图版、清单修订和组件，不生成项目组件版本',async t=>{
 const f=await fixture(t);
 const result=await f.plugin({action:'prepare',canvasUrl:f.canvas.href});
 assert.deepEqual(result.target,{projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.canvas.searchParams.get('componentSource'),
  sourceSha256:sha(f.bytes),filePath:f.filePath,revisionId:f.revisionId,listPath:f.listPath,listSha256:sha(list),
  listVersion:1,componentIds:['C01']});
 assert.deepEqual(result.members.map(member=>[member.id,member.englishName,member.observation.referenceBBox]),[['C01','sign-in-panel',[4,3,34,25]]]);
 assert.deepEqual((await f.ok('/api/projects/'+f.projectId)).versions.length,1);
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
});
