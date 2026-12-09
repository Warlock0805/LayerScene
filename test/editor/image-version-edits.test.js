import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const runFile=promisify(execFile);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function imageEditClient(t){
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
 return {root,origin,call,ok};
}
async function fixture(t){
 const {root,origin,call,ok}=await imageEditClient(t);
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


test('参考图读完前不可提交，重选、移除和读取失败只影响当前改图表单',async t=>{
 const f=await fixture(t),address=new URL(f.origin);
 address.search=new URLSearchParams({...f.target,view:'versions'});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 const form='#image-version-edit-form';
 const field=()=>editor.$('#image-version-edit-reference');
 const submit=()=>editor.$('#image-version-edit-submit');
 const status=()=>editor.$('#image-version-edit-status').textContent;
 const file=(name,png)=>({name,size:png.length,png:png.toString('base64')});
 const select=entry=>{field().files=[entry];return field().onchange();};
 const open=()=>editor.click('#image-version-edit-whole');
 await editor.waitFor(()=>editor.$('#image-version-edit-whole'),'所选图版有改图入口');

 const source=editor.delayNextResponse({path:f.route+'/preview?'+new URLSearchParams(f.target),method:'GET'});
 const opening=editor.$('#image-version-edit-whole').onclick();
 await source.arrived;
 const pending=editor.delayNextFileRead();
 const first=select(file('旧参考.png',f.reference));
 await pending.arrived;
 try{
  source.release();
  await opening;
  assert.equal(submit().disabled,true);
 }finally{
  source.release();
  pending.release();
  await first;
 }

 const stale=editor.delayNextFileRead();
 const displaced=select(file('被换掉的参考.png',f.reference));
 await stale.arrived;
 const last=solidPng(17,13,97);
 try{await select(file('最终参考.png',last));}
 finally{stale.release();await displaced;}
 assert.equal(editor.$('#image-version-edit-reference-preview').alt,'最终参考.png');
 editor.$('#image-version-edit-instructions').value='保留最终选择的参考';
 await editor.click('#image-version-edit-submit');
 const [{requestId}]=(await f.graph()).requests;
 assert.deepEqual(await f.ok((await f.ok(f.route+'/'+requestId)).reference.url),last);

 await open();
 await select({name:'读取失败.png',size:1,arrayBuffer:async()=>{throw Error('无法读取');}});
 assert.equal(submit().disabled,true);
 assert.match(status(),/读取失败/);
 await editor.click('#image-version-edit-remove-reference');
 assert.equal(submit().disabled,false);

 const prior=editor.delayNextFileRead();
 const closed=select(file('原表单参考.png',f.reference));
 await prior.arrived;
 try{
  await editor.click('#image-version-edit-cancel');
  assert.equal(editor.$(form),null);
  await open();
 }finally{prior.release();await closed;}
 assert.equal(editor.$('#image-version-edit-reference-preview').hidden,true);
 editor.$('#image-version-edit-instructions').value='新表单使用原图';
 await editor.click('#image-version-edit-submit');
 const task=(await f.graph()).requests.find(item=>item.instructions==='新表单使用原图');
 assert.equal((await f.ok(f.route+'/'+task.requestId)).reference,null);
});


test('底图像素解码前无法登记改图，解码失败后可重新打开',async t=>{
 const f=await fixture(t),address=new URL(f.origin);
 address.search=new URLSearchParams({...f.target,view:'versions'});
 const editor=await openEditorPage({origin:address.href});t.after(()=>editor.dispose());
 const entry='#image-version-edit-whole',submit='#image-version-edit-submit';
 await editor.waitFor(()=>editor.$(entry),'所选图版有改图入口');
 async function openPending(){
  const response=editor.delayNextResponse({path:f.route+'/preview?'+new URLSearchParams(f.target),method:'GET'});
  const opening=editor.$(entry).onclick();
  await response.arrived;
  const source=editor.$('#image-version-edit-source'),decoded=Promise.withResolvers();
  source.decode=()=>decoded.promise;
  response.release();
  await editor.waitFor(()=>source.src,'底图 URL 已返回');
  return {opening,decoded,source};
 }

 const loading=await openPending();
 try{
  assert.equal(editor.$(submit).disabled,true);
  editor.$('#image-version-edit-instructions').value='确认底图后再改';
  await editor.$(submit).onclick?.();
  assert.deepEqual((await f.graph()).requests,[]);
 }finally{loading.decoded.resolve();await loading.opening;}
 assert.equal(editor.$(submit).disabled,false);
 await editor.click('#image-version-edit-cancel');

 const failed=await openPending();
 failed.decoded.reject(new Error('图片解码失败'));
 await failed.opening;
 assert.equal(editor.$(submit).disabled,true);
 assert.match(editor.$('#image-version-edit-status').textContent,/重新打开改图/);
 await editor.click(entry);
 assert.equal(editor.$(submit).disabled,false);
 assert.deepEqual(await f.ok(editor.$('#image-version-edit-source').src),f.png);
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


test('从默认图版画布连续改图、局部重绘和另存分层，备份副本保留各自的来源和回执',async t=>{
 const f=await fixture(t),{projectId,pageId,nodeId:originalId}=f.target;
 const address=new URL(f.origin);
 address.search=new URLSearchParams({projectId,pageId});
 const layeredPng=solidPng(30,20,98);
 const editor=await openEditorPage({origin:address.href,previewPng:layeredPng.toString('base64')});
 t.after(()=>editor.dispose());
 const card=id=>'#image-version-node-'+id;
 const select=id=>editor.click(card(id));
 const submit=async(id,mode,instructions,expected)=>{
  await editor.waitFor(()=>editor.$(card(id)),'来源节点已显示');
  await select(id);
  await editor.click('#image-version-edit-'+mode);
  const image=editor.$('#image-version-edit-source');
  assert.deepEqual(await f.ok(image.src),expected);
  if(mode==='region'){
   const map=editor.$('#image-version-edit-region-map');
   image.getBoundingClientRect=()=>({left:0,top:0,width:30,height:20});
   const point=(clientX,clientY)=>({clientX,clientY,button:0,pointerId:1,preventDefault(){}});
   map.onpointerdown(point(2,3));map.onpointermove(point(11,15));map.onpointerup(point(11,15));
  }
  editor.$('#image-version-edit-instructions').value=instructions;
  await editor.click('#image-version-edit-submit');
  const {requestId}=(await f.graph()).requests.find(task=>task.instructions===instructions);
  const route=f.route+'/'+requestId,attemptId=randomUUID();
  const request=await f.ok(route);
  assert.deepEqual(await f.ok(request.input.url),expected);
  assert.equal(request.source.nodeId,id);
  return {request,route,attemptId};
 };
 const finish=async({route,attemptId},bytes,name)=>{
  const resultPath=join(f.root,name);
  await writeFile(resultPath,bytes);
  await f.ok(route+'/begin',{attemptId});
  const {attempts}=await f.ok(route+'/sync',{attemptId,status:'completed',resultPath});
  const id=attempts[0].result.nodeId;
  await editor.poll();
  await editor.waitFor(()=>editor.$(card(id)),'图版画布收到同一任务的结果');
  return id;
 };
 const full=await submit(originalId,'whole','更换宝箱色调',f.png);
 const fullPng=solidPng(30,20,64);
 const fullId=await finish(full,fullPng,'整图修改.png');
 const local=await submit(fullId,'region','调整边框内的装饰',fullPng);
 assert.deepEqual(local.request.region,{x:2,y:3,width:9,height:12});
 const localId=await finish(local,solidPng(30,20,172),'局部重绘.png');
 await select(localId);
 await editor.click('#image-version-open-layered-node');
 await editor.waitFor(()=>!editor.$('#node-layer-add-text').disabled,'局部重绘后继可编辑分层');
 await editor.click('#node-layer-add-text');
 const input=editor.$('#node-layer-text');
 input.value='阶段成果';input.oninput();
 await editor.click('#node-layer-branch');
 const branch=(await f.graph()).nodes.find(node=>node.kind==='layered'&&node.parent?.nodeId===localId);
 assert.ok(branch);
 assert.equal(editor.$(card(branch.id)).getAttribute('aria-pressed'),'true');
 const fromLayers=await submit(branch.id,'whole','按阶段分层稿继续改图',layeredPng);
 assert.equal(fromLayers.request.source.versionId,branch.versionId);
 await finish(fromLayers,solidPng(30,20,203),'分层预览的后继.png');
 await f.ok(f.base+'/image-version-canvas/layout',{nodeId:branch.id,position:{x:840,y:160}});

 const archive=await f.ok('/api/projects/'+projectId+'/backup',{});
 const {project}=await f.ok('/api/project-import',{archive});
 assert.notEqual(project.id,projectId);
 const copiedAddress=new URL(f.origin);
 copiedAddress.search=new URLSearchParams({projectId:project.id,pageId});
 const reopened=await openEditorPage({origin:copiedAddress.href});
 t.after(()=>reopened.dispose());
 await reopened.waitFor(()=>reopened.$(card(branch.id)),'备份副本默认打开同一图版及位置');
 const copyRoute='/api/projects/'+project.id+'/pages/'+pageId;
 const graph=await f.ok(copyRoute+'/image-version-canvas');
 assert.deepEqual(graph.layout[branch.id].position,{x:840,y:160});
 for(const [parent,child] of [[originalId,fullId],[fullId,localId],[localId,branch.id]]){
  assert.equal(graph.nodes.find(node=>node.id===child).parent.nodeId,parent);
  assert.ok(reopened.document.querySelectorAll('.image-version-edge').some(edge=>edge.dataset.parentId===parent&&edge.dataset.childId===child));
 }
 const restored=await f.ok(copyRoute+'/image-edits/'+fromLayers.request.requestId);
 assert.equal(restored.archived,true);
 assert.deepEqual(await f.ok(restored.input.url),layeredPng);
 await reopened.click(card(branch.id));
 await reopened.click('#image-version-open-layered-node');
 await reopened.waitFor(()=>reopened.$('#node-layer-text').value==='阶段成果','恢复副本可编辑原分层稿文字');
});

test('Codex 工具沿画布原请求读取同一图版并产生可核对的原执行回执',async t=>{
 const f=await fixture(t),request=await f.ok(f.route,f.request);
 const canvas=new URL(f.origin),config=join(f.root,'codex-canvas.json');
 canvas.search=new URLSearchParams({canvas:randomUUID(),...f.target,view:'versions'});
 await writeFile(config,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const invoke=async (name,args)=>{
  const script=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
  const {stdout}=await runFile(process.execPath,[script,'--canvas-config',config,'--call',
   JSON.stringify({name,arguments:args})],{windowsHide:true});
  return JSON.parse(stdout);
 };
 const plugin=args=>invoke('layerscene_image_version_edit',{canvasUrl:canvas.href,requestId:request.requestId,...args});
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
 const continued=await invoke('layerscene_open_canvas',{currentCanvasUrl:synced.originalTaskUrl});
 assert.equal(continued.url,synced.originalTaskUrl);
 const recovered=await invoke('layerscene_open_canvas',{recentCanvasUrl:synced.originalTaskUrl});
 assert.equal(recovered.url,synced.originalTaskUrl);
 const editor=await openEditorPage({origin:continued.url});
 t.after(()=>editor.dispose());
 const task=await editor.waitFor(()=>editor.$('#image-version-edit-task-'+request.requestId),'来源节点显示指定的原请求');
 assert.equal(task.open,true);
 await editor.click('#image-version-edit-read-'+request.requestId);
 assert.ok(editor.$('#image-version-edit-task-'+request.requestId)
  .querySelectorAll('p').some(p=>p.textContent.includes(request.source.versionId)));
 const explicit=await invoke('layerscene_open_canvas',{
  projectId:f.target.projectId,pageId:f.target.pageId,nodeId:f.target.nodeId,view:'layers',
 });
 const layers=await openEditorPage({origin:explicit.url});
 t.after(()=>layers.dispose());
 await layers.waitFor(()=>layers.$('#node-layer-editor').open&&layers.$('#node-layer-add-text').disabled===false,
  'Codex 直达指定节点的分层编辑');
 assert.match(layers.$('#node-layer-title').textContent,/奖励原图/);
 await assert.rejects(invoke('layerscene_open_canvas',{
  projectId:f.target.projectId,pageId:f.target.pageId,nodeId:randomUUID(),
 }),/在该界面中找不到/);
});

test('局部重绘原请求冻结已确认的原图像素选区',async t=>{
 const f=await fixture(t),region={x:2,y:3,width:9,height:12};
 const input={...f.request,mode:'region',region};
 const invalid=await f.call(f.route,{...input,region:{...region,x:29}});
 assert.equal(invalid.status,400);
 assert.match(invalid.value.error,/原图范围/);
 const request=await f.ok(f.route,input);
 assert.deepEqual(request.region,region);
 assert.equal(request.mode,'region');
 assert.deepEqual(await f.ok(request.input.url),f.png);
 assert.deepEqual((await f.ok(f.route,input)).region,region);
 assert.equal((await f.call(f.route,{...input,region:{...region,x:1}})).status,409);
});

test('两处局部重绘各自连回底图并保存原回执，后继的实际输入是同尺寸合成件',async t=>{
 const f=await fixture(t);
 const raw=solidPng(30,20,112),review=solidPng(30,20,211);
 const resultPath=join(f.root,'局部修改返回.png'),reviewPath=join(f.root,'局部修改审核.png');
 await Promise.all([writeFile(resultPath,raw),writeFile(reviewPath,review)]);
 const regions=[{x:2,y:3,width:9,height:12},{x:16,y:5,width:14,height:7}];
 const outputs=[];
 for(const region of regions){
  const request=await f.ok(f.route,{...f.request,requestId:randomUUID(),mode:'region',region});
  const route=f.route+'/'+request.requestId,attemptId=randomUUID();
  await f.ok(route+'/begin',{attemptId});
  const receipt={attemptId,status:'completed',resultPath,reviewPath};
  const completed=await f.ok(route+'/sync',receipt);
  assert.deepEqual((await f.ok(route+'/sync',receipt)).attempts,completed.attempts);
  assert.equal(completed.status,'completed');
  const result=completed.attempts[0].result,node=(await f.graph()).nodes.find(node=>node.id===result.nodeId);
  assert.deepEqual(node.parent,{nodeId:f.target.nodeId,versionId:f.target.versionId,sha256:sha256(f.png)});
  assert.deepEqual(node.imageVersionEdit.region,region);
  assert.deepEqual([node.preview.width,node.preview.height],[30,20]);
  assert.deepEqual(await f.ok(result.raw.url),raw);
  assert.deepEqual(await f.ok(result.review.url),review);
  const composite=await f.ok(node.preview.url);
  assert.notEqual(sha256(composite),sha256(review));
  assert.notEqual(sha256(composite),sha256(f.png));
  outputs.push({node,composite});
 }
 assert.notEqual(sha256(outputs[0].composite),sha256(outputs[1].composite));
 assert.equal((await f.graph()).nodes.length,3);
 const {node,composite}=outputs[0],target={...f.target,nodeId:node.id,versionId:node.versionId};
 const preview=await f.ok(f.route+'/preview?'+new URLSearchParams(target));
 assert.deepEqual(await f.ok(preview.url),composite);
 const next=await f.ok(f.route,{...f.request,...target,requestId:randomUUID(),sha256:preview.sha256});
 assert.deepEqual(await f.ok(next.input.url),composite);
 assert.deepEqual(await readFile(next.input.path),composite);
 const route=f.route+'/'+next.requestId,attemptId=randomUUID();
 await f.ok(route+'/begin',{attemptId});
 const failed=await f.ok(route+'/sync',{attemptId,status:'failed',reason:'选区细节未达到要求'});
 assert.equal(failed.reason,'选区细节未达到要求');
 assert.equal((await f.graph()).requests.find(task=>task.requestId===next.requestId).source.nodeId,node.id);
 assert.equal((await f.graph()).nodes.length,3);
});

test('图版详情按缩放后的预览圈选，登记范围和额度，失败时回到来源节点查看原任务',async t=>{
 const f=await fixture(t),address=new URL(f.origin);
 address.search=new URLSearchParams({...f.target,view:'versions'});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#image-version-edit-region'),'图版的局部重绘入口');
 const choose=async({left,top,width,height,points,instructions})=>{
  await editor.click('#image-version-edit-region');
  const image=editor.$('#image-version-edit-source'),map=editor.$('#image-version-edit-region-map');
  assert.deepEqual(await f.ok(image.src),f.png);
  image.getBoundingClientRect=()=>({left,top,width,height});
  editor.$('#image-version-edit-instructions').value=instructions;
  editor.$('#image-version-edit-submit').onclick();
  assert.match(editor.$('#image-version-edit-status').textContent,/框选/);
  const event=([clientX,clientY])=>({clientX,clientY,button:0,pointerId:1,preventDefault(){}});
  map.onpointerdown(event(points[0]));
  map.onpointermove(event(points[1]));
  map.onpointerup(event(points[1]));
  const scope=editor.$('#image-version-edit-scope').textContent;
  await editor.click('#image-version-edit-submit');
  const task=(await f.graph()).requests.find(task=>task.instructions===instructions);
  assert.equal(task.callLimit,1);
  return {scope,task};
 };
 const first=await choose({left:80,top:24,width:150,height:100,points:[[130,64],[95,39]],instructions:'第一处改蓝'});
 assert.match(first.scope,/x=3，y=3，宽=7，高=5/);
 assert.deepEqual(first.task.region,{x:3,y:3,width:7,height:5});
 const second=await choose({left:20,top:30,width:60,height:40,points:[[52,42],[90,76]],instructions:'第二处改绿'});
 assert.deepEqual(second.task.region,{x:16,y:6,width:14,height:14});

 const attemptId=randomUUID(),route=f.route+'/'+second.task.requestId;
 await f.ok(route+'/begin',{attemptId});
 await f.ok(route+'/sync',{attemptId,status:'failed',reason:'第二处未通过审核'});
 await editor.click('#image-version-detail-close');
 await editor.poll();
 await editor.click('#image-version-node-'+f.target.nodeId);
 const row=editor.$('#image-version-edit-task-'+second.task.requestId);
 assert.match(row.querySelector('summary').textContent,/制作失败 · 第二处改绿/);
 await editor.click('#image-version-edit-read-'+second.task.requestId);
 assert.ok(row.querySelectorAll('p').some(p=>p.textContent.includes('第二处未通过审核')));
 assert.ok(row.querySelectorAll('p').some(p=>p.textContent.includes('x=16，y=6，宽=14，高=14')));
});

test('局部返回尺寸与底图不同时保存失败原因和原 PNG，沿剩余额度接续原请求',async t=>{
 const f=await fixture(t);
 const request=await f.ok(f.route,{...f.request,mode:'region',region:{x:0,y:0,width:6,height:9}});
 const route=f.route+'/'+request.requestId,attemptId=randomUUID();
 const raw=solidPng(12,18,112),resultPath=join(f.root,'返回异尺寸.png');
 await writeFile(resultPath,raw);
 await f.ok(route+'/begin',{attemptId});
 const receipt={attemptId,status:'completed',resultPath};
 const failed=await f.ok(route+'/sync',receipt);
 assert.equal(failed.status,'failed');
 assert.match(failed.reason,/尺寸不同/);
 assert.deepEqual((await f.ok(route+'/sync',receipt)).attempts,failed.attempts);
 const {result}=(await f.ok(route)).attempts[0];
 assert.deepEqual(await f.ok(result.raw.url),raw);
 assert.equal((await f.graph()).nodes.length,1);
 assert.equal((await f.ok(route+'/begin',{attemptId:randomUUID()})).dispatchGranted,true);
});

test('备份恢复后在副本内核对历史底图和回执，并用新的确认发起制作',async t=>{
 const original=await fixture(t),copy=await imageEditClient(t);
 const originalId=original.target.projectId,{pageId,nodeId,versionId,sha256}=original.request;
 const complete=await original.ok(original.route,original.request);
 const attemptId=randomUUID(),requestRoute=original.route+'/'+complete.requestId;
 await original.ok(requestRoute+'/begin',{attemptId});
 const raw=solidPng(30,20,55),review=solidPng(30,20,175);
 const resultPath=join(original.root,'原返回.png'),reviewPath=join(original.root,'审核稿.png');
 await Promise.all([writeFile(resultPath,raw),writeFile(reviewPath,review)]);
 const returned={attemptId,status:'completed',resultPath,reviewPath};
 const outcome=await original.ok(requestRoute+'/sync',returned);
 const childId=outcome.attempts[0].result.nodeId;
 const waiting=await original.ok(original.route,{...original.request,requestId:randomUUID()});
 const archive=await original.ok('/api/projects/'+originalId+'/backup',{});
 const {project}=await copy.ok('/api/project-import',{archive});
 assert.notEqual(project.id,originalId);
 assert.equal((await copy.call('/api/projects/'+originalId)).status,404);
 const base='/api/projects/'+project.id+'/pages/'+pageId;
 const route=base+'/image-edits';
 const historical=await copy.ok(route+'/'+complete.requestId);
 assert.equal(historical.source.projectId,project.id);
 assert.equal(historical.sourceProjectId,originalId);
 assert.equal(historical.archived,true);
 assert.deepEqual(historical.source,{projectId:project.id,pageId,nodeId,versionId,sha256});
 const {result}=historical.attempts[0];
 for(const [artifact,bytes] of [[historical.input,original.png],[historical.reference,original.reference],[result.raw,raw],[result.review,review]]){
  assert.ok(artifact.url.startsWith(route+'/'),artifact.url);
  assert.deepEqual(await copy.ok(artifact.url),bytes);
 }
 assert.ok(historical.input.path.startsWith(join(copy.root,project.id)+sep));
 const graph=await copy.ok(base+'/image-version-canvas');
 const child=graph.nodes.find(node=>node.id===childId);
 assert.deepEqual(child.parent,{nodeId,versionId,sha256});
 assert.deepEqual(await copy.ok(child.preview.url),review);

 const address=new URL(copy.origin);
 address.search=new URLSearchParams({projectId:project.id,pageId,nodeId:childId,view:'versions'});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 const originalTask=await editor.waitFor(()=>editor.$('#image-version-edit-origin')?.querySelector('a'),'后继有副本内的历史任务链接');
 const linked=new URL(originalTask.href);
 assert.equal(linked.searchParams.get('projectId'),project.id);
 assert.equal(linked.searchParams.get('nodeId'),nodeId);
 assert.equal(linked.searchParams.get('imageEdit'),complete.requestId);
 await editor.click('#image-version-node-'+nodeId);
 const historicTask=await editor.waitFor(()=>editor.$('#image-version-edit-task-'+waiting.requestId),'副本来源节点可查看待接续记录');
 assert.match(historicTask.querySelector('summary').textContent,/历史记录/);
 assert.equal(editor.$('#image-version-edit-continue-'+waiting.requestId),null);
 await editor.click('#image-version-edit-read-'+complete.requestId);
 const links=editor.$('#image-version-edit-task-'+complete.requestId).querySelectorAll('a');
 assert.equal(links.length,4);
 assert.ok(links.every(a=>a.href.startsWith(route+'/')));

 const blocked=await copy.call(route+'/'+waiting.requestId+'/begin',{attemptId:randomUUID()});
 assert.equal(blocked.status,409);
 assert.match(blocked.value.error,/历史请求/);
 const blockedSync=await copy.call(route+'/'+complete.requestId+'/sync',returned);
 assert.equal(blockedSync.status,409);
 assert.match(blockedSync.value.error,/历史请求/);
 assert.equal((await original.ok(original.route+'/'+waiting.requestId)).status,'queued');

 const newRequest=await copy.ok(route,{...original.request,requestId:randomUUID()});
 assert.equal(newRequest.source.projectId,project.id);
 assert.equal((await copy.ok(route+'/'+newRequest.requestId+'/begin',{attemptId:randomUUID()})).dispatchGranted,true);
});
