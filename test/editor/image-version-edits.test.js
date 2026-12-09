import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const runFile=promisify(execFile);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-image-version-edit-'));
 const {server,origin}=await startTestServer(()=>createEditorServer({root}));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const value=response.headers.get('content-type')?.startsWith('image/')?
   Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 };
 const ok=async(path,body)=>{
  const {status,value}=await call(path,body);
  assert.ok(status>=200&&status<300,JSON.stringify(value));
  return value;
 };
 const project=await ok('/api/projects',{name:'奖励弹窗',width:30,height:20});
 const projectId=project.id,pageId=project.pages[0].id;
 const png=solidPng(30,20),reference=solidPng(12,18,60);
 await ok('/api/projects/'+projectId+'/references',{
  pageId,name:'奖励原图.png',role:'structure',png:png.toString('base64'),canvasAction:'append',
 });

 const base='/api/projects/'+projectId+'/pages/'+pageId;
 const graph=()=>ok(base+'/image-version-canvas');
 const [{id:nodeId}]=(await graph()).nodes;
 const target={projectId,pageId,nodeId,versionId:nodeId};
 const request={...target,sha256:sha256(png),requestId:randomUUID(),instructions:'更换奖励宝箱的配色',
  callLimit:2,reference:{name:'配色.png',png:reference.toString('base64')}};
 return {root,origin,call,ok,graph,base,route:base+'/image-edits',target,png,reference,request};
}

test('从已核对图版预览冻结实际 PNG、修改要求、参考图和调用额度',async t=>{
 const f=await fixture(t);
 const preview=await f.ok(f.route+'/preview?'+new URLSearchParams(f.target));
 assert.equal(preview.sha256,sha256(f.png));
 assert.deepEqual(await f.ok(preview.url),f.png);
 assert.equal((await f.call(f.route,{...f.request,sha256:'f'.repeat(64)})).status,409);
 const original=await f.ok(f.route,f.request);
 assert.match(original.status,/queued/);
 assert.deepEqual(original.source,{...f.target,sha256:sha256(f.png)});
 assert.equal(original.instructions,'更换奖励宝箱的配色');
 assert.equal(original.callLimit,2);
 assert.deepEqual(await readFile(original.input.path),f.png);
 assert.deepEqual(await readFile(original.reference.path),f.reference);
 assert.equal((await f.ok(f.route,f.request)).requestId,original.requestId);
 assert.equal((await f.call(f.route,{...f.request,instructions:'另一个要求'})).status,409);
});




test('原请求执行失败后接续，迟到和并发回写保留准确分支与原始底图',async t=>{
 const f=await fixture(t),original=await f.ok(f.route,f.request);
 const originalRoute=f.route+'/'+original.requestId;
 const firstAttempt={attemptId:randomUUID()},secondAttempt={attemptId:randomUUID()};
 const failed={...firstAttempt,status:'failed',reason:'宝箱细节模糊'};
 assert.equal((await f.ok(originalRoute+'/begin',firstAttempt)).status,'running');
 assert.equal((await f.ok(originalRoute+'/sync',failed)).status,'failed');
 assert.equal((await f.ok(originalRoute)).reason,'宝箱细节模糊');
 assert.equal((await f.ok(originalRoute+'/begin',secondAttempt)).status,'running');

 const other=await f.ok('/api/projects/'+f.target.projectId+'/pages',{
  name:'另一个界面',width:16,height:16,operationId:randomUUID(),
 });
 const raw=solidPng(30,20,112),review=solidPng(30,20,211);
 const resultPath=join(f.root,'返回.png'),reviewPath=join(f.root,'审核.png');
 await Promise.all([writeFile(resultPath,raw),writeFile(reviewPath,review)]);
 const duplicate={...secondAttempt,status:'completed',resultPath,reviewPath};
 const [late,again]=await Promise.all([f.ok(originalRoute+'/sync',duplicate),f.ok(originalRoute+'/sync',duplicate)]);
 const branchId=late.attempts.at(-1).result.nodeId;
 assert.equal(again.attempts.at(-1).result.nodeId,branchId);
 assert.equal(late.attempts[0].reason,'宝箱细节模糊');
 assert.equal(late.attempts.at(-1).result.raw.sha256,sha256(raw));
 assert.equal(late.attempts.at(-1).result.review.sha256,sha256(review));
 const branch=(await f.graph()).nodes.find(node=>node.id===branchId);
 assert.deepEqual(branch.parent,{nodeId:f.target.nodeId,versionId:f.target.versionId,sha256:sha256(f.png)});
 assert.deepEqual(await f.ok(branch.preview.url),review);
 assert.deepEqual(await f.ok(original.input.url),f.png);
 assert.equal((await f.graph()).nodes.filter(node=>node.id===branchId).length,1);
 assert.deepEqual((await f.ok('/api/projects/'+f.target.projectId+'/pages/'+other.pages.at(-1).id+'/image-version-canvas')).nodes,[]);

 const childTarget={...f.target,nodeId:branch.id,versionId:branch.versionId};
 const reviewPreview=await f.ok(f.route+'/preview?'+new URLSearchParams(childTarget));
 assert.deepEqual(await f.ok(reviewPreview.url),review);
 const next={...f.request,...childTarget,sha256:sha256(review),reference:null};
 const [one,two]=await Promise.all([f.ok(f.route,{...next,requestId:randomUUID()}),f.ok(f.route,{...next,requestId:randomUUID()})]);
 const complete=async request=>{
  const attempt={attemptId:randomUUID()},route=f.route+'/'+request.requestId;
  await f.ok(route+'/begin',attempt);
  return f.ok(route+'/sync',{...attempt,status:'completed',resultPath});
 };
 const firstChild=await complete(one),secondChild=await complete(two);
 assert.notEqual(firstChild.attempts[0].result.nodeId,secondChild.attempts[0].result.nodeId);
 assert.equal((await f.graph()).nodes.filter(node=>node.parent?.nodeId===branchId).length,2);
 assert.deepEqual(await f.ok(firstChild.input.url),review);
});


test('从图版详情提交整图后可切页，冷重开仍可核对原任务及迟到结果',async t=>{
 const f=await fixture(t);
 const other=await f.ok('/api/projects/'+f.target.projectId+'/pages',{
  name:'另一界面',width:16,height:16,operationId:randomUUID(),
 });
 const otherId=other.pages.at(-1).id;
 const address=new URL(f.origin);
 const storage=new Map();
 address.search=new URLSearchParams({...f.target,view:'versions'});
 const open=async url=>{
  const editor=await openEditorPage({origin:url.href,storage});
  t.after(()=>editor.dispose());
  return editor;
 };
 const editor=await open(address);
 await editor.waitFor(()=>editor.$('#image-version-edit-whole'),'图版的整图改图入口');
 await editor.click('#image-version-edit-whole');
 assert.deepEqual(await f.ok(editor.$('#image-version-edit-source').src),f.png);
 editor.$('#image-version-edit-instructions').value=f.request.instructions;
 editor.$('#image-version-edit-limit').value='2';
 await editor.click('#image-version-edit-submit');
 const [{requestId}]=(await f.graph()).requests;
 const taskId='#image-version-edit-task-'+requestId;
 await editor.waitFor(()=>editor.$(taskId),'来源节点可查原任务');
 assert.match(editor.$(taskId).querySelector('summary').textContent,/等待 Codex/);
 await editor.click('#image-version-edit-continue-'+requestId);
 assert.ok(editor.$(taskId).querySelectorAll('textarea').some(field=>field.value.includes(requestId)));
 const chooseOther=editor.$('#page-list').children.find(row=>row.dataset.pageId===otherId);
 await chooseOther.onclick();
 await editor.waitFor(()=>editor.location.searchParams.get('pageId')===otherId,'仍可切至另一界面');

 const attempt={attemptId:randomUUID()},route=f.route+'/'+requestId;
 await f.ok(route+'/begin',attempt);
 const resultPath=join(f.root,'整图改图.png');
 await writeFile(resultPath,solidPng(30,20,135));
 const {attempts}=await f.ok(route+'/sync',{...attempt,status:'completed',resultPath});
 assert.equal(editor.location.searchParams.get('pageId'),otherId);
 const reopened=await open(address),childId=attempts[0].result.nodeId;
 await reopened.waitFor(()=>reopened.$('#image-version-node-'+childId),'回到原界面显示迟到后继');
 assert.match(reopened.$(taskId).querySelector('summary').textContent,/已返回/);
 await reopened.click('#image-version-node-'+childId);
 assert.match(reopened.$('#image-version-edit-origin').textContent,/更换奖励宝箱的配色/);
});


test('Codex 工具沿画布原请求读取同一图版并产生可核对的原执行回执',async t=>{
 const f=await fixture(t),request=await f.ok(f.route,f.request);
 const canvas=new URL(f.origin),config=join(f.root,'codex-canvas.json');
 canvas.search=new URLSearchParams({canvas:randomUUID(),...f.target,view:'versions'});
 await writeFile(config,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const plugin=async args=>{
  const script=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
  const {stdout}=await runFile(process.execPath,[script,'--canvas-config',config,'--call',
   JSON.stringify({name:'layerscene_image_version_edit',arguments:{canvasUrl:canvas.href,requestId:request.requestId,...args}})],{windowsHide:true});
  return JSON.parse(stdout);
 };
 const read=await plugin({action:'read'});
 assert.deepEqual(read.source,request.source);
 assert.equal(read.instructions,f.request.instructions);
 assert.deepEqual(await readFile(read.reference.path),f.reference);
 const attemptId=randomUUID();
 const started=await plugin({action:'begin',attemptId});
 assert.equal(started.status,'running');
 assert.equal(started.dispatchGranted,true);
 assert.equal((await plugin({action:'begin',attemptId})).dispatchGranted,false);
 const result=solidPng(30,20,195),resultPath=join(f.root,'输出.png');
 await writeFile(resultPath,result);
 const synced=await plugin({action:'sync',attemptId,status:'completed',resultPath});
 assert.equal(synced.status,'completed');
 assert.deepEqual(await f.ok(synced.attempts[0].result.raw.url),result);
 assert.equal(new URL(synced.originalTaskUrl).searchParams.get('imageEdit'),request.requestId);
});
