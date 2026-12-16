import {execFile,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,sep} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {composePngRows} from '../../src/editor/png-region-rows.js';

const runFile=promisify(execFile);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function imageEditClient(t,{isolatedPlugin=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-version-edit-'));
 if(isolatedPlugin){
  const home=process.env.CODEX_HOME;
  process.env.CODEX_HOME=root;
  t.after(()=>{if(home===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=home;});
 }
 const service=new ProjectService(root);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));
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
 return {root,origin,call,ok,service};
}
async function fixture(t,options){
 const {root,origin,call,ok,service}=await imageEditClient(t,options);
 const project=await ok('/api/projects',{name:'奖励弹窗',width:30,height:20,...options?.designSize});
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
 return {root,origin,call,ok,service,graph,base,route:base+'/image-edits',target,png,reference,request};
}

async function installPlugin(f){
 const {version}=JSON.parse(await readFile('plugins/layerscene/plugin.json','utf8'));
 const directory=join(f.root,'plugins','cache','layerscene-local','layerscene',version);
 const include=['plugin.json','mcp.json','.codex-plugin/plugin.json','.mcp.json','skills/open-canvas/SKILL.md',
  'entry.html','confirm-continue.html','batch-workbench-panel.html','server.mjs','canvas-open.mjs',
  'editor-launch.mjs','canvas-screen-review.mjs','canvas-sources.mjs','canvas-skill-results.mjs',
  'canvas-batch-images.mjs','canvas-restyle.mjs','canvas-batch-restyle.mjs','canvas-component-batches.mjs',
  'component-observation.mjs','component-production.mjs','component-production-summary.mjs',
  'batch-workbench.mjs','batch-workbench-panel.mjs','batch-workbench-component-assets.mjs',
  'batch-workbench-resume.mjs','batch-workbench-restyle.mjs','batch-workbench-style.mjs',
  'confirmation-fixture.mjs','project-delivery.mjs','image-version-edits.mjs'];
 for(const file of include)await cp(join('plugins/layerscene',file),join(directory,file));
 await writeFile(join(directory,'canvas.json'),JSON.stringify({mode:'canvas',origin:f.origin}));
 return directory;
}

test('隔离安装的叠境插件从工具清单核对图版改图与观察参数，无法确认的宿主保留待核对',async t=>{
 const f=await fixture(t,{isolatedPlugin:true});
 const status=()=>f.ok('/api/canvas/plugin-compatibility');
 assert.equal((await status()).imageEdit.status,'unknown');
 await installPlugin(f);
 const installed=await status();
 assert.equal(installed.imageEdit.status,'ready',installed.imageEdit.message);
 assert.equal(installed.observation.status,'ready',installed.observation.message);
 const settings=await f.ok('/api/image-runtime');
 assert.equal(settings.workflows?.find(item=>item.name==='open-canvas')?.ready,true);
 for(const id of ['imageEdit','observation']){
  const capability=settings.capabilities.find(item=>item.id===id);
  assert.equal(capability.status,'ready');
  assert.ok(capability.label.includes(installed.version));
 }
 assert.deepEqual((await f.graph()).requests,[]);
});

test('较高版本安装缺改图工具或观察参数时，提交前显示受影响的操作与恢复方式',async t=>{
 const f=await fixture(t,{isolatedPlugin:true}),dir=await installPlugin(f);
 const server=join(dir,'server.mjs');
 await writeFile(join(dir,'plugin.json'),JSON.stringify({name:'layerscene',version:'9.9.9'}));
 const simulate=async code=>writeFile(server,`
  import {createInterface} from 'node:readline';
  import {imageVersionEditTool} from './image-version-edits.mjs';
  import {componentObservationTool} from './component-observation.mjs';
  const tools=[imageVersionEditTool,componentObservationTool];
  ${code}
  for await(const line of createInterface({input:process.stdin})){
   const {id,method}=JSON.parse(line);
   if(!id)continue;
   const result=method==='initialize'?{serverInfo:{name:'layerscene',version:'9.9.9'}}:{tools};
   console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
  }`);
 const status=()=>f.ok('/api/canvas/plugin-compatibility');
 await simulate("tools.splice(tools.findIndex(tool=>tool.name==='layerscene_image_version_edit'),1);");
 const missing=await status();
 assert.equal(missing.version,'9.9.9');
 assert.equal(missing.imageEdit.status,'blocked');
 assert.equal(missing.observation.status,'ready');
 const address=new URL(f.origin);
 address.search=new URLSearchParams(f.target);
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#image-version-edit-whole'));
 await editor.click('#image-version-edit-whole');
 const notice=()=>editor.$('#image-version-edit-plugin')?.textContent;
 assert.match(notice(),/layerscene_image_version_edit/);
 assert.match(notice(),/更新.*重查/);
 await editor.click('#image-version-edit-cancel');
 await simulate(`const fields=tools.find(tool=>tool.name==='layerscene_component_observation').inputSchema.properties;
  delete fields.observations.items.properties.repeatBoxes;
  delete fields.observations.items.properties.fillBounds;
  delete fields.ordinaryTexts.items.properties.style.anyOf[0].properties.shadow;
  delete fields.ordinaryTexts.items.properties.style.anyOf[0].properties.stroke;`);
 const partial=await status();
 assert.equal(partial.imageEdit.status,'ready');
 assert.equal(partial.observation.status,'blocked');
 for(const field of ['repeatBoxes','fillBounds','stroke','shadow'])assert.ok(partial.observation.message.includes(field));
 await editor.click('#image-version-edit-region');
 assert.match(notice(),/已核对/);
 assert.equal(editor.$('#image-version-edit-submit').disabled,false);
 await editor.click('#image-version-edit-cancel');
 await editor.click('#image-version-component-observation');
 await editor.click('#canvas-observation-start-analysis');
 assert.match(editor.$('#canvas-observation-analysis-plugin')?.textContent,/repeatBoxes.*fillBounds.*stroke.*shadow/);
 await editor.click('#canvas-observation-analysis-cancel');
 await editor.click('#canvas-observation-close');
 assert.equal(editor.document.activeElement.id,'image-version-component-observation');
 await simulate(`const [edit,observe]=tools;
  edit.inputSchema.properties.status.enum=['failed'];
  delete observe.inputSchema.properties.ordinaryTexts.items.properties.style.anyOf[0].properties.shadow.anyOf[0].properties.blur;`);
 const incomplete=await status();
 assert.match(incomplete.imageEdit.message,/completed/);
 assert.match(incomplete.observation.message,/shadow.blur/);
 assert.deepEqual((await f.graph()).requests,[]);
});

async function installedEdits(t,f){
 const dir=await installPlugin(f);
 const {args}=JSON.parse(await readFile(join(dir,'mcp.json'),'utf8')).mcpServers.layerscene;
 const proc=spawn(process.execPath,args.map(arg=>arg.replace('${PLUGIN_ROOT}',dir)),{windowsHide:true,timeout:20000});
 const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
 t.after(()=>proc.kill());
 let id=0;
 async function rpc(method,params={}){
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
  const value=JSON.parse((await lines.next()).value);
  assert.equal(value.id,id);
  assert.equal(value.error,undefined);
  return value.result;
 }
 await rpc('initialize');
 proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
 const {tools}=await rpc('tools/list');
 assert.ok(tools.some(tool=>tool.name==='layerscene_image_version_edit'));
 return async(requestId,args)=>{
  const canvas=new URL(f.origin);
  canvas.search=new URLSearchParams({...f.target,canvas:randomUUID(),view:'versions',imageEdit:requestId});
  const result=await rpc('tools/call',{name:'layerscene_image_version_edit',arguments:{canvasUrl:canvas.href,requestId,...args}});
  if(result.isError)throw Error(result.content[0].text);
  return result.structuredContent;
 };
}

test('已安装插件沿原额度按设计画幅接收整图，切换工程后重复回写只生成一个后继',{timeout:20000},async t=>{
 const designSize={width:40,height:20};
 const f=await fixture(t,{isolatedPlugin:true,designSize}),call=await installedEdits(t,f);
 const {requestId}=f.request,attemptId=randomUUID();
 await assert.rejects(call(requestId,{action:'begin',attemptId}),/没有该图版/);
 const request=await f.ok(f.route,{...f.request,designSize});
 const read=await call(requestId,{action:'read'});
 assert.deepEqual(read.source,request.source);
 assert.deepEqual(read.designSize,designSize);
 assert.deepEqual(await readFile(read.input.path),f.png);
 assert.deepEqual(await readFile(read.reference.path),f.reference);
 assert.equal(read.callLimit,2);
 const wrong=new URL(read.originalTaskUrl);
 wrong.searchParams.set('nodeId',randomUUID());
 await assert.rejects(call(requestId,{action:'begin',attemptId,canvasUrl:wrong.href}),/不符/);
 assert.equal((await call(requestId,{action:'read'})).remainingCalls,2);
 assert.equal((await call(requestId,{action:'begin',attemptId})).dispatchGranted,true);
 assert.equal((await call(requestId,{action:'begin',attemptId})).dispatchGranted,false);
 const resultPath=join(f.root,'未按设计画幅.png');
 await writeFile(resultPath,f.png);
 const failed=await call(requestId,{action:'sync',attemptId,status:'completed',resultPath});
 assert.equal(failed.status,'failed');
 assert.match(failed.reason,/设计画幅/);
 assert.deepEqual(await f.ok(failed.attempts[0].result.raw.url),f.png);
 const second=randomUUID();
 assert.equal((await call(requestId,{action:'begin',attemptId:second})).dispatchGranted,true);
 const other=await f.ok('/api/projects',{name:'另一工程',width:20,height:20});
 const image=solidPng(80,40,212),path=join(f.root,'正确画幅.png');
 await writeFile(path,image);
 const receipt={action:'sync',attemptId:second,status:'completed',resultPath:path};
 const success=await call(requestId,receipt);
 assert.equal(success.status,'completed');
 assert.deepEqual((await call(requestId,receipt)).attempts,success.attempts);
 assert.equal(success.attempts.length,2);
 const branch=(await f.graph()).nodes.filter(node=>node.parent?.nodeId===f.target.nodeId);
 assert.equal(branch.length,1);
 assert.deepEqual(await f.ok(branch[0].preview.url),image);
 assert.deepEqual((await f.ok('/api/projects/'+other.id+'/pages/'+other.pages[0].id+'/image-version-canvas')).nodes,[]);
 const back=await openEditorPage({origin:success.originalTaskUrl});
 t.after(()=>back.dispose());
 await back.waitFor(()=>back.$('#image-version-edit-task-'+requestId)?.open);
 assert.equal(back.$('#image-version-node-'+f.target.nodeId).getAttribute('aria-pressed'),'true');
});

test('界面删除复核图版整图与局部重绘的原请求，拒绝单删、批删和重做后仍能回写',async t=>{
 for(const [kind,options] of [['整图改图',{}],['局部重绘',{mode:'region',region:{x:2,y:3,width:9,height:12}}]]){
  const f=await fixture(t),{projectId,pageId,nodeId}=f.target,base='/api/projects/'+projectId;
  await f.ok(base+'/pages',{name:'另一页',width:20,height:20,operationId:randomUUID()});
  const p=await f.ok(base+'/pages',{name:'保留页',width:20,height:20,operationId:randomUUID()});
  await f.ok(base+'/delete-page',{pageId,revision:p.revision,operationId:randomUUID()});
  await f.ok(base+'/undo',{});
  const {requestId}=await f.ok(f.route,{...f.request,...options});
  const task=f.route+'/'+requestId,attemptId=randomUUID();
  await f.ok(task+'/begin',{attemptId});
  const revision=(await f.ok(base+'/open',{onlyIfClosed:true})).revision;
  for(const [action,body] of [['redo',{}],['delete-page',{pageId,revision,operationId:randomUUID()}]]){
   const response=await f.call(base+'/'+action,body);
   assert.equal(response.status,409,action);
   assert.match(response.value.error,new RegExp(kind+'.*'+requestId));
  }
  const preview=await f.ok(base+'/preview-resource-batch',{kind:'page',mode:'delete',resourceIds:[pageId,p.pages[1].id],revision});
  assert.match(preview.blockers.join(''),new RegExp(kind+'.*'+requestId));
  assert.equal((await f.ok(task)).status,'running');
  const resultPath=join(f.root,'回写.png');
  await writeFile(resultPath,solidPng(30,20,153));
  const receipt=await f.ok(task+'/sync',{attemptId,status:'completed',resultPath});
  const child=(await f.graph()).nodes.find(node=>node.id===receipt.attempts.at(-1).result.nodeId);
  assert.equal(child.parent.nodeId,nodeId);
  assert.deepEqual((await f.ok(base+'/redo',{})).pages.map(page=>page.id),p.pages.slice(1).map(page=>page.id));
 }
});

test('从删除提示打开被冻结的改图原请求，关闭删除窗口后界面仍可编辑',async t=>{
 const f=await fixture(t),{projectId,pageId}=f.target,base='/api/projects/'+projectId;
 await f.ok(base+'/pages',{name:'保留页',width:20,height:20,operationId:randomUUID()});
 const {requestId}=await f.ok(f.route,f.request);
 const page=await openEditorPage({origin:f.origin+'/?'+new URLSearchParams({projectId,pageId})});
 t.after(()=>page.dispose());
 await page.click('#batch-delete-pages');
 const check=page.$('#batch-delete-item-'+pageId);
 check.checked=true;check.onchange();
 await page.click('#batch-delete-preview');
 assert.equal(page.$('#batch-delete-apply').disabled,true);
 const link=page.$('#batch-delete-impact').querySelector('a');
 assert.ok(link?.href,'可从保护原因打开原任务');
 const target=await openEditorPage({origin:link.href});
 t.after(()=>target.dispose());
 const task=await target.waitFor(()=>target.$('#image-version-edit-task-'+requestId)?.open&&target.$('#image-version-edit-task-'+requestId));
 await target.click('#image-version-edit-read-'+requestId);
 const original=task.querySelector('a');
 assert.deepEqual(await f.ok(original.href),f.png);
 await page.click('#batch-delete-cancel');
 assert.equal(page.$('#batch-delete-dialog').hidden,true);
 assert.equal((await f.ok(base)).pages.length,2);
});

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
  assert.equal(editor.document.activeElement.id,'image-version-edit-whole');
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


test('切换工程期间任务中心隔离原工程记录，返回可恢复原进度',async t=>{
 const f=await fixture(t),{projectId}=f.target,{requestId}=f.request;
 await f.ok(f.route,f.request);
 const other=await f.ok('/api/projects',{name:'独立商店',width:30,height:20});
 const editor=await openEditorPage({origin:f.origin,projectId});
 t.after(()=>editor.dispose());
 const original=()=>editor.$('#task-recovery-open-'+requestId);
 const switchTo=async name=>{
  await editor.returnToProjects();
  const row=await editor.waitFor(()=>editor.$('#projects').children.find(row=>row.children[0].textContent===name),name);
  await row.querySelector('button').onclick();
  await editor.idle();
 };
 await editor.click('#task-recovery-button');
 assert.ok(original());
 await switchTo(other.name);
 const delayed=editor.delayNextResponse({path:'/api/projects/'+other.id+'/task-recovery',method:'GET'});
 const opening=editor.click('#task-recovery-button');
 await delayed.arrived;
 try{assert.equal(!!original(),false);}finally{delayed.release();await opening;}
 assert.equal(!!original(),false);
 await switchTo('奖励弹窗');
 await editor.click('#task-recovery-button');
 assert.ok(original());
 assert.match(editor.$('#task-recovery-list').querySelectorAll('p').map(row=>row.textContent).join(' '),/已登记/);
});

test('节点任务与工程任务沿同一改图原请求核对进度和消耗，返回保留选择',async t=>{
 const f=await fixture(t),{projectId,nodeId}=f.target,{requestId}=f.request;
 await f.ok(f.route,f.request);
 const attempt={attemptId:randomUUID()},route=f.route+'/'+requestId;
 await f.ok(route+'/begin',attempt);
 await f.ok(route+'/sync',{...attempt,status:'failed',reason:'回执尺寸不符'});
 await f.ok('/api/projects/'+projectId+'/references',{
  pageId:f.target.pageId,name:'另一原图.png',role:'structure',png:f.reference.toString('base64'),canvasAction:'append',
 });
 const otherId=(await f.graph()).nodes.find(n=>n.id!==nodeId).id;
 const other=await f.ok(f.route,{...f.request,nodeId:otherId,versionId:otherId,sha256:sha256(f.reference),requestId:randomUUID()});
 const editor=await openEditorPage({origin:f.origin+'/?'+new URLSearchParams({...f.target,view:'versions'})});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#image-version-edit-whole'),'打开首张原图');
 await editor.click('#canvas-version-more');
 await editor.waitFor(()=>!editor.$('#canvas-task-status').hidden,'仅有改图请求也可从本界面接续');
 assert.match(editor.$('#canvas-task-message').textContent,/已登记/);
 await editor.click('#canvas-task-open');
 assert.equal(editor.$('#task-recovery-scope').value,'page');
 assert.ok(editor.$('#task-recovery-open-'+requestId));
 await editor.click('#task-recovery-back');
 assert.equal(editor.document.activeElement.id,'canvas-version-more');
 await editor.click('#task-recovery-button');
 const records=()=>editor.$('#task-recovery-list').querySelectorAll('p').map(p=>p.textContent).join(' ');
 assert.match(records(),new RegExp(requestId));
 assert.match(records(),new RegExp(other.requestId));
 await editor.click('#task-recovery-back');
 await editor.click('#image-version-tasks');
 assert.equal(editor.$('#task-recovery-scope').value,'node');
 assert.match(records(),/回执尺寸不符/);
 assert.match(records(),/已用 1 次.*剩余 1 次/);
 assert.ok(!records().includes(other.requestId));
 const link=new URL(editor.$('#task-recovery-open-'+requestId).href);
 assert.equal(link.searchParams.get('imageEdit'),requestId);
 assert.equal(link.searchParams.get('nodeId'),nodeId);
 await editor.click('#task-recovery-back');
 assert.equal(editor.document.activeElement.id,'image-version-tasks');
 assert.equal(editor.location.searchParams.get('nodeId'),nodeId);
});

test('旁支任务返回时保留选中的原图与已展开的制作记录，只有直接输入产生连线',async t=>{
 const f=await fixture(t),{projectId,pageId,nodeId}=f.target;
 const {referenceId:second}=await f.ok('/api/projects/'+projectId+'/references',{
  pageId,name:'第二版.png',role:'structure',png:f.reference.toString('base64'),canvasAction:'replace',
 });
 const route=f.route+'/'+f.request.requestId,attemptId=randomUUID();
 await f.ok(f.route,f.request);
 await f.ok(route+'/begin',{attemptId});
 const other=await f.ok(f.route,{...f.request,nodeId:second,versionId:second,sha256:sha256(f.reference),
  reference:null,instructions:'第二版的独立要求',requestId:randomUUID()});
 const address=new URL(f.origin);
 address.search=new URLSearchParams({projectId,pageId,nodeId:second,view:'versions'});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 const $=editor.$,record='#image-version-edit-task-'+other.requestId,read='#image-version-edit-read-'+other.requestId;
 await editor.waitFor(()=>$(record));
 const view=$('#image-version-viewport');
 const pan=(x,y)=>({pointerId:1,button:0,target:view,clientX:x,clientY:y,preventDefault(){}});
 view.onpointerdown(pan(140,200));view.onpointermove(pan(170,248));view.onpointerup(pan(170,248));
 const transform=$('#image-version-nodes').style.transform;
 $(record).open=true;
 await editor.click(read);
 const resultPath=join(f.root,'第一版改图.png');
 await writeFile(resultPath,solidPng(30,20,135));
 const {attempts}=await f.ok(route+'/sync',{attemptId,status:'completed',resultPath});
 const result=attempts[0].result.nodeId;
 await editor.advanceTimers(2600);
 await editor.waitFor(()=>$('#image-version-node-'+result),'第一版显示迟到结果');
 assert.equal($('#image-version-node-'+second).getAttribute('aria-pressed'),'true');
 assert.equal($(record).open,true);
 assert.equal(editor.document.activeElement,$(read));
 assert.equal($('#image-version-nodes').style.transform,transform);
 assert.ok($(record).querySelector('a'),'展开的原请求仍可查看冻结底图');
 assert.deepEqual($('#image-version-nodes').querySelectorAll('.image-version-edge').map(edge=>[edge.dataset.parentId,edge.dataset.childId]),[[nodeId,result]]);
 assert.ok(parseFloat($('#image-version-node-'+result).style.left)>parseFloat($('#image-version-node-'+nodeId).style.left));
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
 await reopened.click('#image-version-tasks');
 assert.equal(reopened.$('#task-recovery-scope').value,'node');
 assert.ok(reopened.$('#task-recovery-open-'+requestId));
 await reopened.click('#task-recovery-back');
 assert.equal(reopened.document.activeElement.id,'image-version-tasks');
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
  const basis=editor.$('#image-version-edit-basis')?.textContent??'';
  const node=(await f.graph()).nodes.find(node=>node.id===id);
  for(const value of [projectId,pageId,id,node.versionId,sha256(expected),node.name])
   assert.ok(basis.includes(value),'登记前显示实际改图依据 '+value);
  if(mode==='region'){
   const map=editor.$('#image-version-edit-region-map');
   image.getBoundingClientRect=()=>({left:0,top:0,width:30,height:20});
   const point=(clientX,clientY)=>({clientX,clientY,button:0,pointerId:1,preventDefault(){}});
   map.onpointerdown(point(2,3));map.onpointermove(point(11,15));map.onpointerup(point(11,15));
  }
  const field=editor.$(mode==='region'?'#image-version-edit-region-instructions-1':'#image-version-edit-instructions');
  field.value=instructions;field.oninput?.();
  await editor.click('#image-version-edit-submit');
  const {requestId}=(await f.graph()).requests.find(task=>mode==='region'?
   task.regions?.[0]?.instructions===instructions:task.instructions===instructions);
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
 assert.deepEqual(local.request.regions,[{number:1,x:2,y:3,width:9,height:12,instructions:'调整边框内的装饰'}]);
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
  editor.$('#image-version-edit-submit').onclick();
  assert.match(editor.$('#image-version-edit-status').textContent,/框选/);
  const event=([clientX,clientY])=>({clientX,clientY,button:0,pointerId:1,preventDefault(){}});
  map.onpointerdown(event(points[0]));
  map.onpointermove(event(points[1]));
  map.onpointerup(event(points[1]));
  const field=editor.$('#image-version-edit-region-instructions-1');
  field.value=instructions;field.oninput();
  const scope=editor.$('#image-version-edit-scope').textContent;
  const coordinates=editor.$('#image-version-edit-region-coordinates-1').textContent;
  await editor.click('#image-version-edit-submit');
  const task=(await f.graph()).requests.find(task=>task.regions?.[0]?.instructions===instructions);
  assert.equal(task.callLimit,1);
  return {scope,coordinates,task};
 };
 const first=await choose({left:80,top:24,width:150,height:100,points:[[130,64],[95,39]],instructions:'第一处改蓝'});
 assert.equal(first.scope,'已框选 1 处 · 底图 30 × 20 像素');
 assert.equal(first.coordinates,'x=3，y=3，宽=7，高=5 像素');
 assert.deepEqual(first.task.regions,[{number:1,x:3,y:3,width:7,height:5,instructions:'第一处改蓝'}]);
 const second=await choose({left:20,top:30,width:60,height:40,points:[[52,42],[90,76]],instructions:'第二处改绿'});
 assert.deepEqual(second.task.regions,[{number:1,x:16,y:6,width:14,height:14,instructions:'第二处改绿'}]);

 const attemptId=randomUUID(),route=f.route+'/'+second.task.requestId;
 await f.ok(route+'/begin',{attemptId});
 await f.ok(route+'/sync',{attemptId,status:'failed',reason:'第二处未通过审核'});
 await editor.click('#image-version-detail-close');
 await editor.poll();
 await editor.click('#image-version-node-'+f.target.nodeId);
 const row=editor.$('#image-version-edit-task-'+second.task.requestId);
 assert.match(row.querySelector('summary').textContent,/制作失败 · 1 处局部重绘/);
 await editor.click('#image-version-edit-read-'+second.task.requestId);
 assert.ok(row.querySelectorAll('p').some(p=>p.textContent.includes('第二处未通过审核')));
 assert.ok(row.querySelectorAll('p').some(p=>p.textContent.includes('x=16，y=6，宽=14，高=14')));
});

test('同一局部重绘保留多个选区编号，两个删除入口共享撤销历史并冻结对应要求',async t=>{
 const f=await fixture(t),address=new URL(f.origin);
 address.search=new URLSearchParams({...f.target,view:'versions'});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 const $=editor.$;
 await editor.click('#image-version-edit-region');
 const image=$('#image-version-edit-source'),map=$('#image-version-edit-region-map');
 image.getBoundingClientRect=()=>({left:20,top:30,width:60,height:40});
 const pointer=(x,y)=>({clientX:20+x*2,clientY:30+y*2,button:0,pointerId:1,preventDefault(){}});
 const draw=(x,y,right,bottom)=>{
  map.onpointerdown(pointer(x,y));map.onpointermove(pointer(right,bottom));map.onpointerup(pointer(right,bottom));
 };
 const setText=(number,value)=>{
  const field=$('#image-version-edit-region-instructions-'+number);
  field.value=value;field.oninput();
 };
 const visible=number=>!!$('#image-version-edit-region-'+number)&&!!$('#image-version-edit-region-row-'+number);
 const undo='#image-version-edit-region-undo',redo='#image-version-edit-region-redo';
 map.onpointerdown(pointer(2,3));
 map.onlostpointercapture({...pointer(8,8),buttons:1});
 map.onpointerup(pointer(10,10));
 draw(6,5,14,12);draw(19,13,26,17);
 setText(1,'调整边框');setText(2,'替换蓝色装饰');
 await editor.click('#image-version-edit-submit');
 assert.match($('#image-version-edit-status').textContent,/选区 3/);
 assert.equal((await f.graph()).requests.length,0);
 setText(3,'加高按钮');
 await editor.click('#image-version-edit-region-box-remove-2');
 assert.equal(visible(2),false);
 await editor.click('#image-version-edit-region-row-remove-1');
 assert.equal(visible(1),false);
 await editor.click(undo);
 assert.equal(visible(1),true);
 await editor.click(undo);
 assert.equal($('#image-version-edit-region-instructions-2').value,'替换蓝色装饰');
 await editor.click(redo);
 assert.equal(visible(2),false);
 assert.equal(visible(1),true);
 await editor.click(undo);
 assert.equal($('#image-version-edit-region-instructions-2').value,'替换蓝色装饰');
 draw(28,0,30,2);
 assert.ok(visible(4));
 assert.equal($(redo).disabled,true);
 await editor.click('#image-version-edit-region-row-remove-4');
 await editor.click('#image-version-edit-submit');

 const expected=[
  {number:1,x:2,y:3,width:8,height:7,instructions:'调整边框'},
  {number:2,x:6,y:5,width:8,height:7,instructions:'替换蓝色装饰'},
  {number:3,x:19,y:13,width:7,height:4,instructions:'加高按钮'}
 ];
 const {requests:[task]}=await f.graph();
 const route=f.route+'/'+task.requestId,record=await f.ok(route);
 assert.deepEqual(task.regions,expected);
 assert.deepEqual(record.regions,expected);
 const replay={...f.request,requestId:task.requestId,mode:'region',reference:null,callLimit:1,regions:expected.toReversed()};
 assert.deepEqual((await f.ok(f.route,replay)).regions,expected);
 assert.equal((await f.call(f.route,{...replay,regions:[{...expected[0],instructions:'不同内容'},...expected.slice(1)]})).status,409);
 const invalid={...replay,requestId:randomUUID()};
 for(const regions of [[],[{...expected[0],x:29}],[{...expected[0],instructions:' '}],[expected[0],expected[0]]])
  assert.equal((await f.call(f.route,{...invalid,regions})).status,400);

 const attemptId=randomUUID(),resultPath=join(f.root,'多区域返回.png'),returned=solidPng(30,20,137);
 await writeFile(resultPath,returned);
 await f.ok(route+'/begin',{attemptId});
 const {attempts}=await f.ok(route+'/sync',{attemptId,status:'completed',resultPath});
 const candidate=(await f.graph()).nodes.find(node=>node.id===attempts[0].result.nodeId);
 assert.deepEqual(candidate.imageVersionEdit.regions,expected);
 const composite=await f.ok(candidate.preview.url);
 const pixels=pngRows(composite),edited=pngRows(returned),base=pngRows(f.png);
 for(let y=0;y<20;y++)for(let x=0;x<30;x++){
  const offset=y*121+1+x*4;
  const inside=expected.some(area=>x>=area.x&&x<area.x+area.width&&y>=area.y&&y<area.y+area.height);
  assert.deepEqual(pixels.subarray(offset,offset+4),(inside?edited:base).subarray(offset,offset+4),x+','+y);
 }
 const archive=await f.ok('/api/projects/'+f.target.projectId+'/backup',{});
 const {project:copy}=await f.ok('/api/project-import',{archive});
 const recovered=await f.ok(route.replace(f.target.projectId,copy.id));
 assert.deepEqual(recovered.regions,expected);
 assert.equal(recovered.archived,true);
});

test('单击选中选区，拖动只移动按下时已选中的框并更新对应要求上的坐标',async t=>{
 const f=await fixture(t),address=new URL(f.origin);
 address.search=new URLSearchParams({...f.target,view:'versions'});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 const $=editor.$;
 await editor.click('#image-version-edit-region');
 const image=$('#image-version-edit-source'),map=$('#image-version-edit-region-map');
 image.getBoundingClientRect=()=>({left:10,top:20,width:150,height:100});
 const pointer=(x,y)=>({clientX:10+x*5,clientY:20+y*5,button:0,pointerId:1,preventDefault(){}});
 const drag=(x,y,right,bottom)=>{
  map.onpointerdown(pointer(x,y));map.onpointermove(pointer(right,bottom));map.onpointerup(pointer(right,bottom));
 };
 const click=(x,y)=>{map.onpointerdown(pointer(x,y));map.onpointerup(pointer(x,y));};
 const coordinates=id=>$('#image-version-edit-region-coordinates-'+id).textContent;
 const overlay=id=>$('#image-version-edit-region-'+id);
 const field=id=>$('#image-version-edit-region-instructions-'+id);
 drag(2,3,10,10);
 drag(12,2,20,8);
 for(const id of [1,2]){field(id).value='要求 '+id;field(id).oninput();}
 assert.deepEqual(overlay(1).dataset.selected,'false');
 assert.equal(coordinates(1),'x=2，y=3，宽=8，高=7 像素');
 assert.equal(coordinates(2),'x=12，y=2，宽=8，高=6 像素');
 assert.equal(field(1).parentElement.children[0].children[0],$('#image-version-edit-region-coordinates-1'));
 click(4,5);
 assert.equal(overlay(1).dataset.selected,'true');
 assert.equal(coordinates(1),'x=2，y=3，宽=8，高=7 像素');
 drag(4,5,7,10);
 assert.equal(coordinates(1),'x=5，y=8，宽=8，高=7 像素');
 assert.equal(coordinates(2),'x=12，y=2，宽=8，高=6 像素');
 assert.equal(field(1).value,'要求 1');

 drag(15,4,21,11);
 assert.equal(overlay(1).dataset.selected,'true');
 assert.equal(overlay(2).dataset.selected,'false');
 assert.equal(coordinates(2),'x=12，y=2，宽=8，高=6 像素');
 assert.equal(coordinates(3),'x=15，y=4，宽=6，高=7 像素');
 await editor.click('#image-version-edit-region-row-remove-3');
 click(17,4);
 assert.equal(overlay(2).dataset.selected,'true');
 map.onpointerdown(pointer(17,4));
 map.onpointermove(pointer(20,5));
 assert.equal(coordinates(2),'x=15，y=3，宽=8，高=6 像素');
 map.onpointercancel(pointer(20,5));
 assert.equal(coordinates(2),'x=12，y=2，宽=8，高=6 像素');
 drag(17,4,35,27);
 assert.equal(coordinates(2),'x=22，y=14，宽=8，高=6 像素');
 await editor.click('#image-version-edit-submit');
 const {requests:[task]}=await f.graph();
 assert.deepEqual(task.regions,[
  {number:1,x:5,y:8,width:8,height:7,instructions:'要求 1'},
  {number:2,x:22,y:14,width:8,height:6,instructions:'要求 2'}
 ]);
});

function pngRows(png){
 const parts=[];
 for(let offset=8;offset<png.length;){
  const size=png.readUInt32BE(offset);
  if(png.toString('ascii',offset+4,offset+8)==='IDAT')parts.push(png.subarray(offset+8,offset+8+size));
  offset+=size+12;
 }
 return inflateSync(Buffer.concat(parts));
}

test('局部合成对重叠选区内的半透明像素只混合一次',()=>{
 const format={width:4,height:1,depth:8,color:6,channels:4,passes:[[0,0,1,1]]};
 const base={...format,raw:Buffer.from([0,...Array.from({length:4},()=>[0,0,0,255]).flat()])};
 const edit={...format,raw:Buffer.from([0,...Array.from({length:4},()=>[200,0,0,128]).flat()])};
 const regions=[{x:1,y:0,width:2,height:1},{x:0,y:0,width:2,height:1}];
 assert.deepEqual([...composePngRows(base,edit,regions).pixels],
  [0,100,0,0,255,100,0,0,255,100,0,0,255,0,0,0,255]);
});

test('局部重绘审核图无法解码时保留原返回和失败证据，核对原执行后才可沿剩余额度继续',async t=>{
 const f=await fixture(t);
 const regions=[{number:3,x:1,y:1,width:6,height:9,instructions:'宝箱加金边'}];
 const request=await f.ok(f.route,{...f.request,mode:'region',regions});
 const route=f.route+'/'+request.requestId,attemptId=randomUUID();
 const raw=solidPng(30,20,112),resultPath=join(f.root,'返回.png'),reviewPath=join(f.root,'审核.png');
 const broken=raw.subarray(0,50);
 await writeFile(resultPath,raw);
 await writeFile(reviewPath,broken);
 await f.ok(route+'/begin',{attemptId});
 assert.equal((await f.call(route+'/begin',{attemptId:randomUUID()})).status,409);
 const receipt={attemptId,status:'completed',resultPath,reviewPath};
 const failed=await f.ok(route+'/sync',receipt);
 assert.equal(failed.status,'failed');
 assert.match(failed.reason,/审核.*解码/);
 assert.deepEqual((await f.ok(route+'/sync',receipt)).attempts,failed.attempts);
 const record=await f.ok(route);
 assert.deepEqual(record.regions,regions);
 const {result}=record.attempts[0];
 assert.deepEqual(await f.ok(result.raw.url),raw);
 assert.equal(result.review.sha256,sha256(broken));
 assert.equal(result.review.originalPath,reviewPath);
 assert.equal(result.review.url,undefined);
 const address=new URL(f.origin);
 address.search=new URLSearchParams({...f.target,view:'versions',imageEdit:request.requestId});
 const editor=await openEditorPage({origin:address.href});
 t.after(()=>editor.dispose());
 const read='#image-version-edit-read-'+request.requestId;
 await editor.waitFor(()=>editor.$(read),'来源图版的原任务');
 await editor.click(read);
 const row=editor.$('#image-version-edit-task-'+request.requestId);
 assert.ok(row.querySelectorAll('span').some(item=>item.textContent.includes(sha256(broken))));
 assert.deepEqual(row.querySelectorAll('a').map(link=>link.href),[record.input.url,record.reference.url,result.raw.url]);

 assert.equal((await f.graph()).nodes.length,1);
 const next=randomUUID();
 assert.equal((await f.ok(route+'/begin',{attemptId:next})).dispatchGranted,true);
 const retry=await f.ok(route+'/sync',{attemptId:next,status:'completed',resultPath:reviewPath});
 assert.match(retry.reason,/原返回.*解码/);
 assert.equal(retry.attempts[1].result.raw.sha256,sha256(broken));
 assert.equal((await f.call(route+'/begin',{attemptId:randomUUID()})).status,409);
});

test('插件局部回写逐轴容许正负两像素，优先审核图，校正后只改选区并集',async t=>{
 const f=await fixture(t,{isolatedPlugin:true}),plugin=await installedEdits(t,f);
 const regions=[{number:1,x:0,y:0,width:3,height:3,instructions:'左上角'},
  {number:2,x:25,y:15,width:5,height:5,instructions:'右下角'}];
 const base=pngRows(f.png);
 for(const [w,h,reviewW,reviewH,accepted] of [
  [29,20,null,null,true],[31,20,null,null,true],[30,19,null,null,true],[30,21,null,null,true],
  [28,20,null,null,true],[32,20,null,null,true],[30,18,null,null,true],[30,22,null,null,true],
  [29,20,30,20,true],[28,22,null,null,true],[32,18,null,null,true],[30,20,32,18,true],
  [27,20,30,20,false],[30,23,null,null,false],[30,20,33,20,false],[30,20,30,17,false]
 ]){
  const request=await f.ok(f.route,{...f.request,requestId:randomUUID(),mode:'region',regions,callLimit:1});
  const call=args=>plugin(request.requestId,args),attemptId=randomUUID();
  assert.deepEqual((await call({action:'read'})).regions,regions);
  const raw=solidPng(w,h,112),resultPath=join(f.root,'返回.png');
  const reviewPath=reviewW?join(f.root,'审核.png'):undefined;
  await writeFile(resultPath,raw);
  if(reviewPath)await writeFile(reviewPath,solidPng(reviewW,reviewH,222));
  assert.equal((await call({action:'begin',attemptId})).dispatchGranted,true);
  const receipt={action:'sync',attemptId,status:'completed',resultPath,reviewPath};
  const record=await call(receipt);
  assert.equal(record.status,accepted?'completed':'failed',JSON.stringify([w,h,reviewW,reviewH,record.reason]));
  const {result}=record.attempts[0];
  assert.deepEqual(await f.ok(result.raw.url),raw);
  assert.deepEqual((await call(receipt)).attempts,record.attempts);
  if(!accepted){
   assert.match(record.reason,/超过 2 像素/);
   assert.equal(result.nodeId,undefined);
   continue;
  }
  const candidate=(await f.graph()).nodes.find(node=>node.id===result.nodeId);
  const png=await f.ok(candidate.preview.url),pixels=pngRows(png);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[30,20]);
  for(let y=0;y<20;y++)for(let x=0;x<30;x++){
   const offset=y*121+1+x*4,inside=regions.some(r=>x>=r.x&&x<r.x+r.width&&y>=r.y&&y<r.y+r.height);
   const value=reviewPath?222:112;
   assert.deepEqual(pixels.subarray(offset,offset+4),inside?Buffer.from([value,value,value,255]):base.subarray(offset,offset+4),x+','+y);
  }
 }
});

test('旧版尺寸失败用工程内审核图重新同步，校验摘要、保留回执且不增加调用',async t=>{
 const f=await fixture(t);
 const record=await f.ok(f.route,{...f.request,mode:'region',region:{x:0,y:0,width:3,height:3},callLimit:1});
 const route=f.route+'/'+record.requestId,attemptId=randomUUID();
 await f.ok(route+'/begin',{attemptId});
 const task=f.service.current(f.target.projectId).visualDrafts.imageVersionEdits[0],attempt=task.attempts[0];
 const folder=join(dirname(record.input.path),attemptId);
 await mkdir(folder);
 const raw=solidPng(29,20,112),review=solidPng(30,20,222);
 const receipt={status:'completed',reason:'已审核',resultPath:join(f.root,'旧返回.png'),reviewPath:join(f.root,'旧审核.png')};
 const reason='原返回图片与底图尺寸不同，无法按原像素选区合成。';
 Object.assign(task,{status:'failed',reason});
 Object.assign(attempt,{status:'failed',reason,finishedAt:'2026-12-01T00:00:00.000Z',receipt,result:{
  raw:{width:29,height:20,sha256:sha256(raw),originalPath:receipt.resultPath},
  review:{width:30,height:20,sha256:sha256(review),originalPath:receipt.reviewPath}
 }});
 await writeFile(join(folder,'returned.png'),raw);
 await writeFile(join(folder,'reviewed.png'),raw);
 const sync={...receipt,attemptId};
 assert.equal((await f.call(route+'/sync',{...sync,reason:'不同回执'})).status,409);
 assert.equal((await f.call(route+'/sync',sync)).status,409);
 assert.equal((await f.ok(route)).status,'failed');
 assert.equal((await f.graph()).nodes.length,1);
 await writeFile(join(folder,'reviewed.png'),review);
 const recovered=await f.ok(route+'/sync',sync);
 assert.equal(recovered.status,'completed');
 assert.equal(recovered.attempts.length,1);
 assert.deepEqual(recovered.attempts[0].receipt,receipt);
 const {result}=recovered.attempts[0];
 assert.equal(result.recovery.reason,reason);
 assert.equal(result.recovery.finishedAt,attempt.finishedAt);
 assert.deepEqual((await f.ok(route+'/sync',sync)).attempts,recovered.attempts);
 const {nodes}=await f.graph();
 assert.equal(nodes.length,2);
 const png=await f.ok(nodes.find(node=>node.id===result.nodeId).preview.url);
 assert.equal(pngRows(png)[1],222);
 assert.equal((await f.call(route+'/begin',{attemptId:randomUUID()})).status,409);
});

test('局部返回尺寸与底图相差超过两像素时保存失败原因和原 PNG，沿剩余额度接续原请求',async t=>{
 const f=await fixture(t);
 const request=await f.ok(f.route,{...f.request,mode:'region',region:{x:0,y:0,width:6,height:9}});
 const route=f.route+'/'+request.requestId,attemptId=randomUUID();
 const raw=solidPng(12,18,112),resultPath=join(f.root,'返回异尺寸.png'),reviewPath=join(f.root,'审核.png');
 const review=solidPng(30,20,222);
 await writeFile(resultPath,raw);
 await writeFile(reviewPath,review);
 await f.ok(route+'/begin',{attemptId});
 const receipt={attemptId,status:'completed',resultPath,reviewPath};
 const failed=await f.ok(route+'/sync',receipt);
 assert.equal(failed.status,'failed');
 assert.match(failed.reason,/尺寸不同/);
 assert.deepEqual((await f.ok(route+'/sync',receipt)).attempts,failed.attempts);
 const {result}=(await f.ok(route)).attempts[0];
 assert.deepEqual(await f.ok(result.raw.url),raw);
 assert.deepEqual(await f.ok(result.review.url),review);
 assert.equal((await f.graph()).nodes.length,1);
 const next=randomUUID();
 assert.equal((await f.ok(route+'/begin',{attemptId:next})).dispatchGranted,true);
 const retry=await f.ok(route+'/sync',{attemptId:next,status:'completed',resultPath});
 assert.equal(retry.status,'failed');
 assert.match(retry.reason,/尺寸不同/);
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
 await editor.click('#image-version-tasks');
 const archivedLink=await editor.waitFor(()=>editor.$('#task-recovery-open-'+waiting.requestId));
 const archivedText=archivedLink.parentElement.querySelectorAll('p').map(p=>p.textContent).join(' ');
 assert.match(archivedText,/历史记录 · 已登记/);
 assert.doesNotMatch(archivedText,/等待 Codex 接续/);
 await editor.click('#task-recovery-back');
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
