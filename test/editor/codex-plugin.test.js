import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createServer,request as httpRequest} from 'node:http';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import vm from 'node:vm';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function fixture(t,{canvas=false,routing=false,allowSubmit=true,role='component-production',receipt={receipt:'受控宿主已接收'},projectFileIO}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-')),envelopes=[],threadId='00000000-0000-0000-0000-000000000092';
 const service=new ProjectService(root,{projectFileIO});
 const running=await startTestServer(()=>createEditorServer({root,service,codex:{routing,threadId,timeoutMs:80,transport:{async submit(envelope){envelopes.push(envelope);return receipt;}}}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});return r.headers.get('content-type')?.startsWith('image/')?Buffer.from(await r.arrayBuffer()):r.json();};
 let p=await call('/api/projects',{name:'入口能力验收',width:128,height:128});p=await call(`/api/projects/${p.id}/text`,{content:'原始文字'});
 const scope={origin:running.origin,projectId:p.id,pageId:p.pages[0].id,instanceId:p.pages[0].instances[0].id,targetThreadId:threadId,role,allowSubmit},scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify(canvas?{mode:'canvas',origin:running.origin}:scope));
 return {...running,root,p,scope,call,envelopes,service,...plugin(t,scopePath,{canvas})};
}


async function screenAdoptionFixture(t,options){
 const f=await fixture(t,{canvas:true,...options});
 const sourcePath=join(f.root,'目标界面.png'),visualPath=join(f.root,'已审核整图.png');
 const bytes=Buffer.from(solidPng(19,12,[41,52,63,255]),'base64'),sha256=createHash('sha256').update(bytes).digest('hex');
 await Promise.all([writeFile(sourcePath,solidPng(16,10,[10,20,30,255]),'base64'),writeFile(visualPath,bytes)]);
 const projectId=f.p.id,base='/api/projects/'+projectId,route=base+'/screen-review';
 const {pageId}=await f.call('/api/canvas/single-image',{projectId,operationId:randomUUID(),filePath:sourcePath});
 const batch=await f.call('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:sourcePath}]});
 const item=batch.items[0],batchPath='/api/batch-workbench/'+batch.id;
 const {entries:[entry]}=await f.call(batchPath+'/resume',{action:'register',kind:'visual',itemId:item.id,filePath:visualPath});
 await f.call(batchPath+'/resume',{action:'confirm',entryId:entry.id,sha256,sourceSha256:item.version.sha256,evidence:'已与原图对照并确认'});
 const attachment=await f.call(base+'/batch-attachments/preview',{batchId:batch.id});
 await f.call(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,selections:[{itemId:item.id,pageId}]});
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas',{projectId,pageId});
 const {structuredContent:{screenReview:{page}}}=await f.tool('layerscene_canvas_context',{canvasUrl,screenReview:true});
 const candidate=page.candidates.find(row=>row.sha256===sha256);
 assert.ok(candidate.pendingReview);
 return {...f,projectId,pageId,route,canvasUrl,candidate,sha256,visualPath};
}

test('聊天采用已核对整图，画布和其他聊天读到同一份原回执',async t=>{
 const f=await screenAdoptionFixture(t);
 const {projectId,pageId,route,canvasUrl,candidate,sha256}=f;
 const operationId=randomUUID(),input={canvasUrl,operationId,candidateId:candidate.id,sha256};
 const called=await f.tool('layerscene_adopt_screen',input);
 assert.equal(called.isError,undefined,called.content[0].text);
 const {status,receipt}=called.structuredContent;
 assert.equal(status,'adopted');
 assert.equal(receipt.id,operationId);
 assert.deepEqual(receipt.pages.map(row=>[row.pageId,row.id,row.sha256]),[[pageId,candidate.id,sha256]]);
 assert.equal(receipt.newImageCalls,0);
 const state=await f.call(route);
 assert.equal(state.pages.find(row=>row.pageId===pageId).selection.candidateId,candidate.id);
 assert.equal(state.pages.find(row=>row.pageId===f.p.pages[0].id).selection,null);
 assert.deepEqual(state.receipts,[receipt]);
 assert.deepEqual((await f.tool('layerscene_adopt_screen',input)).structuredContent.receipt,receipt);
 const second=plugin(t,join(f.root,'scope.json'),{canvas:true});
 const {structuredContent:{url:otherCanvasUrl}}=await second.tool('layerscene_open_canvas',{projectId,pageId});
 assert.deepEqual((await second.tool('layerscene_adopt_screen',{...input,canvasUrl:otherCanvasUrl,operationId:randomUUID()})).structuredContent.receipt,receipt);
 assert.deepEqual((await f.call(route)).receipts,[receipt]);
 assert.equal(f.envelopes.length,0);
});

test('版本历史采用所选候选后保留审核入口和选中项，聊天重复确认复用原回执',async t=>{
 const f=await screenAdoptionFixture(t);
 const {canvasUrl,route,candidate,sha256}=f;
 const editor=await openEditorPage({origin:canvasUrl});t.after(()=>editor.dispose());
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-history');
 await editor.click('#canvas-version-pick-'+candidate.id);
 await editor.click('#canvas-version-review-history');
 await editor.click('#project-screen-review-preview');
 await editor.click('#project-screen-review-apply');
 assert.match(editor.$('#project-screen-review-status').textContent,/已采用 1 页/);
 await editor.click('#project-screen-review-close');
 assert.equal(editor.$('#canvas-version-history').getAttribute('aria-pressed'),'true');
 assert.equal(editor.$('#canvas-version-pick-'+candidate.id).getAttribute('aria-current'),'true');
 assert.equal(editor.document.activeElement.id,'canvas-version-review-history');
 const {receipts}=await f.call(route);
 assert.equal(receipts.length,1);
 const result=await f.tool('layerscene_adopt_screen',{canvasUrl,operationId:randomUUID(),candidateId:candidate.id,sha256});
 assert.deepEqual(result.structuredContent.receipt,receipts[0]);
 assert.deepEqual((await f.call(route)).receipts,receipts);
 await editor.click('#canvas-version-adopted');
 assert.equal(editor.$('#canvas-version-review-history').hidden,false);
 await editor.click('#canvas-version-review-history');
 assert.ok(editor.$('#project-screen-review-cards').querySelectorAll('code').some(node=>node.textContent===receipts[0].id));
 await editor.click('#project-screen-review-close');
 await editor.click('#canvas-version-list-close');
 assert.equal(editor.document.activeElement.id,'canvas-version-more');
});

test('图版、整图审核与聊天依次采用时，交付审核指向同一确切版本',async t=>{
 const f=await screenAdoptionFixture(t);
 const {projectId,pageId,route,canvasUrl,candidate,sha256}=f;
 const pagePath='/api/projects/'+projectId+'/pages/'+pageId;
 const graphPath=pagePath+'/image-version-canvas',delivery='/api/projects/'+projectId+'/delivery';
 const graph=await f.call(graphPath),original=graph.nodes.find(node=>node.id===graph.currentOriginalId);
 const adoptOriginal=()=>f.call(graphPath+'/nodes/'+original.id+'/versions/'+original.versionId+'/adopt',{});
 async function expectAdoption(nodeId,versionId){
  const [canvas,plan]=await Promise.all([f.call(graphPath),f.call(delivery)]);
  assert.deepEqual(canvas.adoption,{nodeId,versionId});
  const page=plan.pages.find(page=>page.itemId===pageId);
  assert.equal(page.versionId,versionId);
  assert.equal(page.status,'unavailable');
 }

 await adoptOriginal();
 await expectAdoption(original.id,original.versionId);
 const scope={kind:'page',pageId},choices=[{pageId,candidateId:candidate.id}];
 const preview=await f.call(route,{action:'preview',scope,choices});
 const reviewed=await f.call(route,{action:'adopt',scope,choices,digest:preview.digest,operationId:randomUUID()});
 assert.equal(reviewed.pages[0].id,candidate.id);
 await expectAdoption(candidate.id,candidate.id);

 await adoptOriginal();
 await expectAdoption(original.id,original.versionId);
 const called=await f.tool('layerscene_adopt_screen',{canvasUrl,operationId:randomUUID(),candidateId:candidate.id,sha256});
 assert.equal(called.isError,undefined,called.content[0].text);
 assert.equal(called.structuredContent.status,'adopted');
 await expectAdoption(candidate.id,candidate.id);
 assert.deepEqual((await f.call(route)).receipts[0],reviewed);
});


test('图版采用正式另稿后，整图审核与聊天读取同次确认回执',async t=>{
 const f=await screenAdoptionFixture(t);
 const {projectId,pageId,route,canvasUrl,candidate}=f;
 const scope={kind:'page',pageId},choices=[{pageId,candidateId:candidate.id}];
 const preview=await f.call(route,{action:'preview',scope,choices});
 const old=await f.call(route,{action:'adopt',scope,choices,digest:preview.digest,operationId:randomUUID()});

 const nextId=randomUUID(),file='visual-drafts/'+nextId+'/original.png',png=solidPng(19,12,103);
 const sha256=createHash('sha256').update(png).digest('hex');
 await mkdir(dirname(join(f.service.directory(projectId),file)),{recursive:true});
 await writeFile(join(f.service.directory(projectId),file),png);
 const {visualDrafts}=f.service.current(projectId);
 const verified={id:nextId,pageId,file,sha256,width:19,height:12,skillStatus:'accepted'};
 await f.service.save(projectId,{canvasRestyle:{visualDrafts:{...visualDrafts,candidates:[...visualDrafts.candidates,verified]}}});
 const graphPath='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas';
 const adoptionPath=graphPath+'/nodes/'+nextId+'/versions/'+nextId+'/adopt';
 const adopted=await f.call(adoptionPath,{});
 assert.equal(adopted.versionId,nextId);
 const {pages,receipts}=await f.call(route);
 const reviewed=pages.find(page=>page.pageId===pageId);
 assert.equal(reviewed.selection?.candidateId,nextId);
 assert.equal(reviewed.candidates.find(candidate=>candidate.id===nextId).pendingReview,false);
 assert.deepEqual(receipts[0],old);
 const shared=receipts.at(-1);
 assert.equal(shared.pages[0].sha256,sha256);
 const called=await f.tool('layerscene_adopt_screen',{canvasUrl,operationId:randomUUID(),candidateId:nextId,sha256});
 assert.deepEqual(called.structuredContent.receipt,shared);
 assert.deepEqual(await f.call(adoptionPath,{}),adopted);
 assert.deepEqual((await f.call(route)).receipts,[old,shared]);
});


test('原页可继续画布同一采用请求，另一页在聊天结果返回后保留当前视图',async t=>{
 let waitForCommit;
 const f=await screenAdoptionFixture(t,{projectFileIO:{async writeFile(file,text){
  if(waitForCommit&&JSON.parse(text).visualDrafts?.screenReviews?.some(receipt=>receipt.action==='adopt')){
   const gate=waitForCommit;
   waitForCommit=null;
   gate.arrive();
   await gate.release;
  }
  return writeFile(file,text);
 }}});
 const {projectId,pageId,route,canvasUrl,candidate,sha256}=f,otherPageId=f.p.pages[0].id;
 const reviewing=await openEditorPage({origin:canvasUrl}),browsing=await openEditorPage({origin:canvasUrl});
 t.after(()=>{reviewing.dispose();browsing.dispose();});
 await reviewing.click('#canvas-current-action');
 await reviewing.click('#canvas-current-action');
 await reviewing.click('#project-screen-review-copy-'+candidate.id);
 const copied=reviewing.$('#project-screen-review-copy-field-'+candidate.id).value;
 assert.ok(copied.includes(canvasUrl));
 assert.ok(copied.includes(candidate.id)&&copied.includes(sha256));
 await reviewing.click('#project-screen-review-preview');
 assert.ok(reviewing.$('#project-screen-review-apply'));

 const arrival=Promise.withResolvers(),release=Promise.withResolvers();
 waitForCommit={arrive:arrival.resolve,release:release.promise};
 const adoption=f.tool('layerscene_adopt_screen',{canvasUrl,operationId:randomUUID(),candidateId:candidate.id,sha256});
 try{
  await Promise.race([arrival.promise,adoption]);
  assert.equal(waitForCommit,null);
  const otherPageButton=browsing.$('#page-list').children.find(button=>button.dataset.pageId===otherPageId);
  await otherPageButton.onclick();
  assert.equal(browsing.location.searchParams.get('pageId'),otherPageId);
 }finally{release.resolve();}
 const adopted=await adoption;
 assert.equal(adopted.isError,undefined,adopted.content[0].text);
 const {receipt,screenReviewUrl}=adopted.structuredContent;
 await reviewing.click('#project-screen-review-apply');
 assert.match(reviewing.$('#project-screen-review-status').textContent,/已采用 1 页/);
 assert.deepEqual((await f.call(route)).receipts,[receipt]);
 await browsing.advanceTimers(1500);
 assert.equal(browsing.location.searchParams.get('pageId'),otherPageId);
 assert.ok(browsing.currentPageLabel().startsWith(f.p.pages[0].name+' · '));
 await browsing.$('#page-list').children.find(button=>button.dataset.pageId===pageId).onclick();
 await browsing.idle();
 assert.match(browsing.$('#canvas-version').textContent,/已采用整图/);

 const reopened=await openEditorPage({origin:screenReviewUrl});
 t.after(()=>reopened.dispose());
 assert.equal(reopened.location.searchParams.get('projectId'),projectId);
 assert.equal(reopened.location.searchParams.get('pageId'),pageId);
 await reopened.waitFor(()=>reopened.$('#project-screen-review-cards').querySelectorAll('code').some(node=>node.textContent===receipt.id),'原页显示同一采用回执编号');
});

test('聊天要求第 2 版或证据与原界面不符时保留待核对状态',async t=>{
 const f=await screenAdoptionFixture(t);
 const {projectId,pageId,route,canvasUrl,candidate,sha256,visualPath}=f;
 const request=async(args)=>{
  const result=await f.tool('layerscene_adopt_screen',{canvasUrl,operationId:randomUUID(),...args});
  assert.equal(result.isError,undefined,result.content[0].text);
  return result.structuredContent;
 };
 const numberOnly=await request({versionNumber:2});
 assert.equal(numberOnly.status,'pending-confirmation');
 assert.match(numberOnly.reason,/第 2 版/);
 assert.equal(new URL(numberOnly.screenReviewUrl).searchParams.get('pageId'),pageId);
 assert.equal((await request({candidateId:candidate.id,versionNumber:2})).status,'pending-confirmation');
 assert.equal((await request({candidateId:candidate.id,sha256:'0'.repeat(64)})).status,'pending-confirmation');
 const otherCanvasUrl=(await f.tool('layerscene_open_canvas',{projectId,pageId:f.p.pages[0].id})).structuredContent.url;
 assert.equal((await request({canvasUrl:otherCanvasUrl,sha256})).status,'pending-confirmation');
 assert.deepEqual((await f.call(route)).receipts,[]);
 const operationId=randomUUID();
 const adopted=await request({operationId,sourceFilePath:visualPath});
 assert.equal(adopted.receipt.pages[0].id,candidate.id);
 assert.deepEqual((await request({operationId,sourceFilePath:visualPath})).receipt,adopted.receipt);
 assert.deepEqual((await f.call(route)).receipts,[adopted.receipt]);
});

function plugin(t,scopePath,{canvas=false,timeoutMs=5000,script=resolve('plugins/layerscene/server.mjs'),env=process.env}={}){
 const args=scopePath?[canvas?'--canvas-config':'--scope',scopePath]:[];
 const child=spawn(process.execPath,[script,...args],{env,stdio:['pipe','pipe','pipe'],windowsHide:true}),pending=new Map();let id=0,stderr='';
 child.stderr.on('data',b=>stderr+=b);const lines=createInterface({input:child.stdout});lines.on('line',line=>{const value=JSON.parse(line);pending.get(value.id)?.(value);pending.delete(value.id);});child.on('close',code=>{for(const done of pending.values())done({error:{message:`适配进程退出 ${code}: ${stderr}`}});pending.clear();});
 t.after(()=>{lines.close();child.kill();});
 const rpc=(method,params={})=>new Promise((done,reject)=>{const current=++id;const timeout=setTimeout(()=>reject(new Error(`等待 ${method} 超时: ${stderr}`)),timeoutMs);pending.set(current,value=>{clearTimeout(timeout);done(value);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:current,method,params})+'\n');});
 const tool=async(name,args={},_meta)=>{const value=await rpc('tools/call',{name,arguments:args,_meta});assert.equal(value.error,undefined,JSON.stringify(value.error));return value.result;};
 const close=async()=>{
  if(child.exitCode!==null||child.signalCode!==null)return;
  const finished=once(child,'close');
  child.kill();
  await finished;
 };
 return {rpc,tool,close};
}

test('插件缓存切换后，在运行的 MCP 进程仍可返回启动时的工作台面板',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-panel-cache-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const cached=join(root,'layerscene'),config=join(root,'canvas.json');
 await cp(resolve('plugins/layerscene'),cached,{recursive:true});
 await writeFile(config,JSON.stringify({mode:'canvas',origin:'http://127.0.0.1:4325/'}));
 const connection=plugin(t,config,{canvas:true,script:join(cached,'server.mjs')});
 const {result:{tools}}=await connection.rpc('tools/list');
 const workbench=tools.find(tool=>tool.name==='layerscene_batch_workbench');
 const panelFile=join(cached,'batch-workbench-panel.html');
 await rename(panelFile,join(root,'previous-workbench-panel.html'));
 const resource=await connection.rpc('resources/read',{uri:workbench._meta.ui.resourceUri});
 assert.equal(resource.error,undefined,JSON.stringify(resource.error));
 assert.match(resource.result.contents[0].text,/复用已审核组件/);
 assert.deepEqual(resource.result.contents[0]._meta.ui.csp.frameDomains,['http://127.0.0.1:4325']);
 await connection.close();
});

test('MCP 可在已保存批次登记单项既有成果并直达指定待核对版本',async t=>{
 const f=await fixture(t,{canvas:true});
 const source=join(f.root,'原图.png'),visual=join(f.root,'待核对效果图.png');
 await Promise.all([writeFile(source,solidPng(7,6,[10,20,30,255]),'base64'),writeFile(visual,solidPng(7,6,[11,21,31,255]),'base64')]);
 const created=await f.tool('layerscene_batch_workbench',{operationId:randomUUID(),files:[{filePath:source}]});
 const {id:batchId,items:[{id:itemId}]}=created.structuredContent.batch;
 const input={action:'register',kind:'visual',itemId,filePath:visual};
 const outcome=await f.tool('layerscene_batch_resume',{batchId,input});
 assert.equal(outcome.isError,undefined,outcome.content[0].text);
 const {url,workflow}=outcome.structuredContent;
 const address=new URL(url),[entry]=workflow.entries;
 assert.equal(entry.status,'pending');
 assert.equal(address.pathname,'/batch-workbench');
 assert.equal(address.searchParams.get('batchId'),batchId);
 assert.equal(address.searchParams.get('resumeEntryId'),entry.id);
 assert.deepEqual((await f.tool('layerscene_batch_resume',{batchId})).structuredContent.workflow,workflow);
 assert.equal(f.envelopes.length,0);
});

test('样图 MCP 读取原批次，取得同一次无参考探索的唯一调用许可',async t=>{
 const f=await fixture(t,{canvas:true});
 const source=join(f.root,'原图.png'),promptPath=join(f.root,'样图提示词.md');
 await Promise.all([writeFile(source,solidPng(7,6,[10,20,30,255]),'base64'),writeFile(promptPath,'保留文案和交互，使用深色铜边。')]);
 const opened=await f.tool('layerscene_batch_workbench',{operationId:randomUUID(),files:[{filePath:source}]});
 const {id:batchId}=opened.structuredContent.batch;
 const request=async input=>f.tool('layerscene_batch_style',{batchId,...input});
 const initial=await request({action:'read'});
 assert.equal(initial.isError,undefined,initial.content[0].text);
 assert.equal(new URL(initial.structuredContent.url).searchParams.get('batchId'),batchId);
 const {recommendation}=initial.structuredContent,explorationId=randomUUID(),operationId=randomUUID();
 const route=`/api/batch-workbench/${batchId}/style`;
 await f.call(`${route}/propose`,{operationId:explorationId,selection:'recommended',itemId:recommendation.itemId,sourceId:recommendation.sourceId,
  instructions:'深色铜边',limit:1});
 const call={action:'begin',explorationId,operationId,promptPath,scope:'只重绘所选样图'};
 assert.equal((await request(call)).isError,true);
 await f.call(`${route}/approve`,{explorationId});
 const first=await request(call),duplicate=await request(call);
 assert.equal(first.isError,undefined,first.content[0].text);
 assert.deepEqual(first.structuredContent.dispatch,{callId:operationId,maySubmit:true});
 assert.deepEqual(duplicate.structuredContent.dispatch,{callId:operationId,maySubmit:false});
 assert.equal(duplicate.structuredContent.current.approval.source.sha256,opened.structuredContent.batch.items[0].version.sha256);
 assert.equal(duplicate.structuredContent.current.calls.length,1);
 assert.equal(f.envelopes.length,0);
});

test('批次工作台的原生面板把同一确认交给当前聊天并核对实际候选回执',async t=>{
 const f=await fixture(t,{canvas:true});
 const filePath=join(f.root,'首页.png'),secondPath=join(f.root,'余图.png'),promptPath=join(f.root,'样图.md'),resultPath=join(f.root,'候选.png');
 await Promise.all([writeFile(filePath,solidPng(7,6),'base64'),writeFile(secondPath,solidPng(9,9),'base64'),writeFile(promptPath,'保留界面内容，使用暖纸和铜边。'),
  writeFile(resultPath,solidPng(8,7,[45,60,30,255]),'base64')]);
 const toolName='layerscene_batch_workbench';
 const {result:{tools}}=await f.rpc('tools/list');
 const entry=tools.find(tool=>tool.name===toolName);
 assert.deepEqual(entry._meta['openai/ui'].entrypoints,[{type:'thread'}]);
 const {result:{contents:[pane]}}=await f.rpc('resources/read',{uri:entry._meta.ui.resourceUri});
 assert.deepEqual(pane._meta.ui.csp.frameDomains,[f.origin]);
 const {structuredContent:opened}=await f.tool(toolName,{operationId:randomUUID(),files:[{filePath},{filePath:secondPath}]});
 const {id:batchId,items:[item,second]}=opened.batch,explorationId=randomUUID();
 const base=`/api/batch-workbench/${batchId}`;
 await f.call(`${base}/style/propose`,{operationId:explorationId,selection:'manual',itemId:item.id,sourceId:item.sources[0].id,
  instructions:'暖纸和铜边',limit:1});
 await f.call(`${base}/style/approve`,{explorationId});
 const sent=[],frameMessages=[],errors=[];
 const child={postMessage:(message,origin)=>frameMessages.push({message,origin})};
 const frame={contentWindow:child},status={},fallback={},container={},reuse={};
 const elements=new Map([['workbench',frame],['panel-status',status],['standalone',fallback],['panel-message',container],['reuse',reuse]]);
 let listen;
 const receive=(data,source=parent,origin='https://codex.test')=>listen({data,source,origin});
 const parent={postMessage(message){
  if(!message.id)return;
  (async()=>{
   let result={};
   if(message.method==='ui/initialize')result={hostCapabilities:{message:{text:{}}}};
   if(message.method==='tools/call')result=await f.tool(message.params.name,message.params.arguments);
   if(message.method==='ui/message')sent.push(message.params);
   receive({jsonrpc:'2.0',id:message.id,result});
  })().catch(error=>errors.push(error));
 }};
 t.after(()=>receive({jsonrpc:'2.0',id:99,method:'ui/resource-teardown'}));
 vm.runInNewContext(pane.text.match(/<script>([\s\S]*)<\/script>/)[1],{URL,setTimeout,clearTimeout,
  document:{getElementById:id=>elements.get(id)},window:{parent,addEventListener:(_event,fn)=>{listen=fn;}}});
 receive({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:{structuredContent:opened}});
 assert.equal(frame.src,opened.url);
 const waitFor=async predicate=>{
  for(let attempt=0;attempt<200;attempt++){
   if(errors.length)throw errors[0];
   if(predicate())return;
   await delay(15);
  }
  assert.fail('未收到工作台面板状态');
 };
 receive({type:'layerscene/workbench-ready'},child,f.origin);
 await waitFor(()=>frameMessages.length===1);
 assert.equal(frameMessages[0].origin,f.origin);
 const request={type:'layerscene/workbench-confirm',batchId,approvalId:explorationId,kind:'sample'};
 receive(request,child,'https://foreign.test');
 assert.equal(sent.length,0);
 receive(request,child,f.origin);
 receive(request,child,f.origin);
 await waitFor(()=>status.textContent.includes('宿主已接受请求'));
 assert.equal(sent.length,1);
 assert.deepEqual(JSON.parse(JSON.stringify(sent[0]._meta)),{'openai/message':{target:'active',send:true}});
 const given=sent[0].content[0].text.match(/参数 (\{.+?\})。/)[1],receipt=JSON.parse(given);
 const again=await f.tool('layerscene_claim_batch_execution',{batchId,approvalId:explorationId,kind:'sample'});
 assert.equal(again.structuredContent.dispatch,undefined);
 assert.equal((await f.tool('layerscene_return_batch_execution',{...receipt,authorization:'0'.repeat(64)})).isError,true);
 const started=await f.tool('layerscene_return_batch_execution',receipt);
 assert.equal(started.structuredContent.requests[0].status,'running');
 assert.equal((await f.tool('layerscene_return_batch_execution',{...receipt,stage:'completed'})).isError,true);
 const operationId=randomUUID();
 const work=await f.tool('layerscene_batch_style',{action:'begin',batchId,explorationId,operationId,promptPath,scope:'仅制作首页样图'});
 assert.equal(work.structuredContent.dispatch.maySubmit,true);
 await f.tool('layerscene_batch_style',{action:'return',batchId,explorationId,operationId,resultPath});
 const completed=await f.tool('layerscene_return_batch_execution',{...receipt,stage:'completed'});
 assert.equal(completed.structuredContent.requests[0].status,'completed');
 const {current}=await f.call(`${base}/style`);
 assert.equal(current.execution.requestId,receipt.requestId);
 const decisionId=randomUUID();
 await f.call(`${base}/style/review`,{operationId:decisionId,candidateId:current.candidates[0].id,remainingItemIds:[second.id],limit:1});
 await f.call(`${base}/style/lock`,{decisionId});
 receive({type:'layerscene/workbench-confirm',batchId,approvalId:decisionId,kind:'visuals'},child,f.origin);
 await waitFor(()=>sent.length===2&&status.textContent.includes('宿主已接受请求'));
 const requests=(await f.call(`${base}/chat-execution`)).requests;
 assert.equal(requests[1].kind,'visuals');
 assert.equal(requests[1].scope.items[0].sha256,second.version.sha256);
 assert.equal(requests[1].scope.reference.sha256,current.candidates[0].image.sha256);
 assert.equal(f.envelopes.length,0);
});

const nativeReuseArchive=process.env.LAYERSCENE_TEST_COMPONENT_ARCHIVE;
async function projectReuseFixture(t){
 const f=await fixture(t,{canvas:true});
 const filePath=join(nativeReuseArchive,'settings-confirm.png');
 const opened=(await f.tool('layerscene_batch_workbench',{operationId:randomUUID(),files:[{filePath}],workingDirectory:f.root})).structuredContent;
 const {id:batchId,items:[{id:itemId}]}=opened.batch;
 const registration=await f.tool('layerscene_batch_resume',{batchId,input:{action:'register',kind:'list',itemId,
  filePath:join(nativeReuseArchive,'settings-confirm(组件列表).md'),evidence:{materialsRoot:nativeReuseArchive,
   outputDirectory:join(nativeReuseArchive,'settings-confirm切图'),confirmationPath:join(nativeReuseArchive,'batch-confirmation.json')}}});
 assert.equal(registration.isError,undefined,JSON.stringify(registration.content));
 const [{id:listEntryId}]=registration.structuredContent.workflow.entries;
 const {structuredContent:{url}}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const imported=await f.tool('layerscene_single_image',{action:'import',canvasUrl:url,filePath,operationId:randomUUID()});
 assert.equal(imported.isError,undefined,JSON.stringify(imported.content));
 const {projectId,pageId,url:canvasUrl}=imported.structuredContent;
 const {defaultSourceId:sourceVersionId}=await f.call(`/api/canvas/component-observation/state?projectId=${projectId}&pageId=${pageId}`);
 assert.ok(sourceVersionId);
 const route=`/api/batch-workbench/${batchId}/project-canvas-reuse`;
 const target={projectId,pageId,sourceVersionId,listEntryId,componentIds:['C01']};
 const registered=await f.call(route,target);
 assert.equal(registered.target?.pageId,pageId,JSON.stringify(registered));
 return {f,opened,canvasUrl,url,route,registered,batchId,itemId,target};
}

test('从工程画布打开已登记的审核 PNG 复用范围',{skip:!nativeReuseArchive},async t=>{
 const {f,canvasUrl,url,batchId,itemId,target:{projectId,pageId,sourceVersionId,listEntryId}}=await projectReuseFixture(t);
 const entry=await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl,batchId});
 assert.equal(entry.isError,undefined,JSON.stringify(entry.content));
 const {projectReuse}=entry.structuredContent;
 assert.equal(projectReuse.target.projectId,projectId);
 assert.equal(projectReuse.target.pageId,pageId);
 assert.equal(projectReuse.target.sourceVersionId,sourceVersionId);
 assert.equal(projectReuse.target.itemId,itemId);
 assert.equal(projectReuse.target.listEntryId,listEntryId);
 assert.equal(projectReuse.target.projectName,f.p.name);
 assert.equal(projectReuse.assets[0].name,'保存按钮底板');
 assert.equal(projectReuse.assets[0].sha256,'8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77');
 assert.equal(projectReuse.callLimit,0);
 assert.equal((await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl:url.replace(f.p.id,randomUUID()),batchId})).isError,true);
 assert.equal((await f.call(`/api/batch-workbench/${batchId}/chat-execution`)).requests.length,0);
});

test('工程画布重复确认和迟到回执沿同一原请求复用 PNG',{skip:!nativeReuseArchive},async t=>{
 const {f,canvasUrl,batchId,target:{projectId,pageId,listEntryId,sourceVersionId}}=await projectReuseFixture(t);
 const open=async(client=f)=>client.tool('layerscene_open_project_canvas_reuse',{batchId,canvasUrl});
 const scope={batchId,projectId,pageId};
 const confirm=()=>f.tool('layerscene_confirm_project_canvas_reuse',scope);
 const confirmations=await Promise.all([confirm(),confirm()]);
 assert.ok(confirmations.every(result=>!result.isError),JSON.stringify(confirmations.map(result=>result.content)));
 const results=confirmations.map(result=>result.structuredContent);
 const [issued]=results.filter(value=>value.dispatch);
 assert.equal(results.filter(value=>value.dispatch).length,1);
 const {requestId,authorization}=issued.dispatch;
 assert.equal(results[0].receipt.requestId,requestId);
 assert.equal(results[1].receipt.requestId,requestId);
 const credentials={requestId,authorization};
 const claim={action:'claim',batchId,listEntryId,approvalId:issued.receipt.approvalId};
 const reply=(stage)=>f.tool('layerscene_return_batch_execution',{batchId,...credentials,stage});
 const host=(stage)=>f.tool('layerscene_note_batch_execution',{batchId,...credentials,stage});
 assert.equal((await f.tool('layerscene_batch_component_assets',claim)).isError,true);
 assert.equal((await host('unknown')).structuredContent.requests[0].status,'unknown');
 assert.equal((await open()).structuredContent.projectReuse.receipt.status,'unknown');
 assert.equal((await confirm()).structuredContent.dispatch,undefined);
 assert.equal((await reply('started')).structuredContent.requests[0].status,'running');
 assert.equal((await f.tool('layerscene_batch_component_assets',{...claim,requestId,authorization:'0'.repeat(64)})).isError,true);
 assert.equal((await reply('completed')).isError,true);
 const adopted=await f.tool('layerscene_batch_component_assets',{...claim,...credentials});
 assert.equal(adopted.isError,undefined,JSON.stringify(adopted.content));
 assert.equal(adopted.structuredContent.mayStart,true);
 assert.equal(adopted.structuredContent.reused[0].sha256,'8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77');
 const {artifactId}=adopted.structuredContent.reused[0];
 assert.deepEqual(await f.call(`/api/batch-workbench/${batchId}/production/${listEntryId}/image/${artifactId}`),
  await readFile(join(nativeReuseArchive,'settings-confirm切图','settings-save-button.png')));
 assert.equal((await f.tool('layerscene_batch_component_assets',{...claim,...credentials})).structuredContent.mayStart,false);
 assert.equal((await reply('completed')).structuredContent.requests[0].status,'completed');
 assert.equal((await host('accepted')).structuredContent.requests[0].status,'completed');
 const secondConfig=join(f.root,'second-chat.json');
 await writeFile(secondConfig,JSON.stringify({mode:'canvas',origin:f.origin}));
 const second=plugin(t,secondConfig,{canvas:true});
 const otherCanvas=(await second.tool('layerscene_open_canvas',{projectId,pageId})).structuredContent.url;
 const other=await second.tool('layerscene_open_project_canvas_reuse',{batchId,canvasUrl:otherCanvas});
 assert.deepEqual(other.structuredContent.projectReuse.receipt,(await open()).structuredContent.projectReuse.receipt);
 assert.equal(other.structuredContent.projectReuse.receipt.requestId,requestId);
 assert.equal(other.structuredContent.projectReuse.receipt.status,'completed');
 assert.equal(other.structuredContent.projectReuse.target.sourceVersionId,sourceVersionId);
 assert.equal(other.structuredContent.projectReuse.callLimit,0);
 assert.equal(f.envelopes.length,0);
});

test('工程画布在批次忙时显示该批次的原请求，结束后可确认原范围',{skip:!nativeReuseArchive},async t=>{
 const {f,opened,canvasUrl,batchId,target:{projectId,pageId}}=await projectReuseFixture(t);
 const [item]=opened.batch.items,approvalId=randomUUID(),base=`/api/batch-workbench/${batchId}`;
 await f.call(base+'/style/propose',{operationId:approvalId,selection:'manual',itemId:item.id,sourceId:item.sources[0].id,
  instructions:'验证等待原请求',limit:1});
 await f.call(base+'/style/approve',{explorationId:approvalId});
 const {structuredContent:{dispatch:{requestId,authorization}}}=await f.tool('layerscene_claim_batch_execution',
  {batchId,approvalId,kind:'sample'});
 const busy=await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl,batchId});
 assert.deepEqual(busy.structuredContent.projectReuse.busy,{requestId,status:'sending'});
 const blocked=await f.tool('layerscene_confirm_project_canvas_reuse',{batchId,projectId,pageId});
 assert.equal(blocked.structuredContent.busy.requestId,requestId);
 assert.equal(blocked.structuredContent.dispatch,undefined);
 assert.equal((await f.call(base+'/chat-execution')).requests.length,1);
 await f.tool('layerscene_note_batch_execution',{batchId,requestId,authorization,stage:'rejected'});
 const ready=await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl,batchId});
 assert.equal(ready.structuredContent.projectReuse.busy,undefined);
 assert.equal(ready.structuredContent.projectReuse.receipt,undefined);
});

function nativeWorkbench(resource){
 const sent=[],errors=[];
 class Node{
  constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.isConnected=true;}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){for(const child of this.children)child.isConnected=false;this.children=items;}
  find(match){return match(this)?this:this.children.map(child=>child.find(match)).find(Boolean);}
 }
 const wait=async predicate=>{
  for(let attempt=0;attempt<400;attempt++){
   if(errors.length)throw errors[0];
   const result=predicate();if(result)return result;
   await delay(15);
  }
  assert.fail('等待原生面板显示复用或回执超时');
 };
 function openPanel(client,opened,{sendResult={}}={}){
  const nodes=Object.fromEntries(['workbench','panel-status','standalone','panel-message','reuse'].map(id=>[id,new Node('div')]));
  let listener,fallbackTimer;
  const receive=(data)=>listener({data,source:parent,origin:'https://codex.test'});
  const parent={postMessage(message){
   if(!message.id)return;
   (async()=>{
    let result={};
    if(message.method==='ui/initialize')result={hostCapabilities:{message:{text:{}}}};
    if(message.method==='tools/call')result=await client.tool(message.params.name,message.params.arguments);
    if(message.method==='ui/message'){sent.push(message.params);result=sendResult;}
    receive({jsonrpc:'2.0',id:message.id,result});
   })().catch(error=>errors.push(error));
  }};
  vm.runInNewContext(resource.text.match(/<script>([\s\S]*)<\/script>/)[1],{
   URL,clearTimeout,setTimeout(fn,ms){if(ms===4000){fallbackTimer=fn;return 0;}return setTimeout(fn,ms);},
   window:{parent,addEventListener(_event,fn){listener=fn;}},
   document:{getElementById:id=>nodes[id],createElement:tag=>new Node(tag)}
  });
  receive({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:{structuredContent:opened}});
  return {nodes,showFallback:()=>fallbackTimer()};
 }
 return {openPanel,sent,wait};
}

test('工程画布原生面板显示冻结范围，连续确认并刷新原回执',{skip:!nativeReuseArchive},async t=>{
 const {f,canvasUrl,batchId,target:{projectId,pageId,listEntryId}}=await projectReuseFixture(t);
 const {result:{tools}}=await f.rpc('tools/list');
 const {resourceUri}=tools.find(tool=>tool.name==='layerscene_open_project_canvas_reuse')._meta.ui;
 assert.equal(resourceUri,'ui://layerscene/project-canvas-reuse-v1.html');
 assert.equal(tools.find(tool=>tool.name==='layerscene_note_project_canvas_reuse')._meta.ui.resourceUri,resourceUri);
 const {result:{contents:[resource]}}=await f.rpc('resources/read',{uri:resourceUri});
 const opened=(await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl,batchId})).structuredContent;
 const ui=nativeWorkbench(resource);
 const {nodes}=ui.openPanel(f,opened,{sendResult:null}),panel=nodes.reuse;
 const button=await ui.wait(()=>panel.find(node=>node.tag==='button'&&node.textContent==='确认并继续'&&!node.disabled));
 assert.equal(nodes.workbench.hidden,true);
 assert.ok(panel.find(node=>node.textContent.includes(opened.projectReuse.target.projectName)));
 assert.ok(panel.find(node=>node.textContent.includes(opened.projectReuse.target.pageName)));
 assert.ok(panel.find(node=>node.textContent.includes('C01 保存按钮底板')));
 assert.ok(panel.find(node=>node.textContent.includes('下一步')&&node.textContent.includes('新增生图 0 次')));
 await Promise.all([button.onclick(),button.onclick()]);
 assert.equal(ui.sent.length,1);
 const prompt=ui.sent[0].content[0].text;
 const credentials=JSON.parse(prompt.match(/参数 (\{.+?\})。/)[1]);
 await ui.wait(()=>panel.find(node=>node.textContent===`请核对原发送结果 · ${credentials.requestId}`));
 const claim=JSON.parse(prompt.match(/layerscene_batch_component_assets，参数 (\{.+?\})。/)[1]);
 assert.equal(claim.listEntryId,listEntryId);
 await f.tool('layerscene_return_batch_execution',credentials);
 await f.tool('layerscene_batch_component_assets',claim);
 await f.tool('layerscene_return_batch_execution',{...credentials,stage:'completed'});
 const refresh=panel.find(node=>node.tag==='button'&&node.textContent==='刷新回执');
 await refresh.onclick();
 await ui.wait(()=>panel.find(node=>node.textContent===`原聊天已回接阶段结果 · ${credentials.requestId}`));
 assert.equal((await f.tool('layerscene_open_project_canvas_reuse',{batchId,canvasUrl:canvasUrl.replace(pageId,projectId)})).isError,true);
 const reopened=(await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl,batchId})).structuredContent;
 const second=ui.openPanel(f,reopened);
 await ui.wait(()=>second.nodes.reuse.find(node=>node.textContent===`原聊天已回接阶段结果 · ${credentials.requestId}`));
 assert.equal(ui.sent.length,1);
});

test('工程原页面可查找已登记范围，切页后迟到回执仍归原页面',{skip:!nativeReuseArchive},async t=>{
 const {f,canvasUrl,batchId,target:{projectId,pageId,listEntryId}}=await projectReuseFixture(t);
 const changed=await f.call(`/api/projects/${projectId}/pages`,{operationId:'other-page',name:'另一界面',width:128,height:128});
 const {id:otherPageId}=changed.pages.at(-1);
 const editor=await openEditorPage({origin:canvasUrl});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#editor').hidden===false,'工程画布');
 const button=editor.$('#project-canvas-reuse-button');
 assert.equal(button?.hidden,false);
 await editor.click('#project-canvas-reuse-button');
 assert.match(editor.$('#project-canvas-reuse-results').children[0].textContent,/待确认/);
 const opened=await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl});
 assert.equal(opened.structuredContent.projectReuse.target.batchId,batchId);
 const {structuredContent:{dispatch:{requestId,authorization},receipt:{approvalId}}}=await f.tool('layerscene_confirm_project_canvas_reuse',
  {batchId,projectId,pageId});
 const credentials={batchId,requestId,authorization};
 const started=await f.tool('layerscene_return_batch_execution',{...credentials,stage:'started'});
 assert.equal(started.structuredContent.requests[0].status,'running');
 const other=editor.$('#page-list').children.find(node=>node.dataset.pageId===otherPageId);
 await other.onclick();
 assert.equal(editor.$('#project-canvas-reuse').hidden,true);
 await editor.click('#project-canvas-reuse-button');
 assert.match(editor.$('#project-canvas-reuse-results').textContent,/当前界面暂无已登记的复用范围/);
 assert.equal((await f.tool('layerscene_open_project_canvas_reuse',{canvasUrl:editor.location.href,batchId})).isError,true);
 assert.notEqual(editor.location.searchParams.get('pageId'),pageId);
 const claim=await f.tool('layerscene_batch_component_assets',{action:'claim',...credentials,listEntryId,approvalId});
 assert.equal(claim.structuredContent.mayStart,true);
 const completed=await f.tool('layerscene_return_batch_execution',{...credentials,stage:'completed'});
 assert.equal(completed.structuredContent.requests[0].status,'completed');
 const original=editor.$('#page-list').children.find(node=>node.dataset.pageId===pageId);
 await original.onclick();
 await editor.click('#project-canvas-reuse-button');
 const result=editor.$('#project-canvas-reuse-results').children[0].textContent;
 assert.ok(result.includes('已复用'));
 assert.ok(result.includes(requestId));
});

test('跨站画布不可嵌入时，原生面板仍可零额度确认、只派发一次并重读回执',{skip:!nativeReuseArchive},async t=>{
 const {f,opened,batchId,target:{listEntryId}}=await projectReuseFixture(t);
 const blocked=await fetch(opened.url,{headers:{'sec-fetch-site':'cross-site','sec-fetch-dest':'iframe'}});
 assert.equal(blocked.status,403);
 const {result:{contents:[resource]}}=await f.rpc('resources/read',{uri:'ui://layerscene/batch-workbench-v1.html'});
 const {openPanel,wait,sent}=nativeWorkbench(resource);
 const read=await f.tool('layerscene_read_native_batch_reuse',{batchId});
 const [{assets:[{name,...asset}]}]=read.structuredContent.pages;
 assert.equal(name,'保存按钮底板');
 const changed=await f.tool('layerscene_prepare_native_batch_reuse',{batchId,listEntryId,assets:[{...asset,sha256:'0'.repeat(64)}]});
 assert.equal(changed.isError,true);
 const panel=openPanel(f,opened);
 await delay(0);
 panel.showFallback();
 const button=await wait(()=>panel.nodes.reuse.find(node=>node.tag==='button'&&node.textContent==='确认并继续'));
 assert.equal(button.disabled,false);
 assert.equal(panel.nodes.workbench.hidden,true);
 assert.ok(panel.nodes.reuse.find(node=>node.textContent.includes('新增生图 0 次')));
 await Promise.all([button.onclick(),button.onclick()]);
 assert.equal(sent.length,1);
 assert.deepEqual(JSON.parse(JSON.stringify(sent[0]._meta)),{'openai/message':{target:'active',send:true}});
 const receipt=JSON.parse(sent[0].content[0].text.match(/参数 (\{.+?\})。/)[1]);
 await f.tool('layerscene_return_batch_execution',receipt);
 const route=`/api/batch-workbench/${batchId}`;
 const [request]=(await f.call(route+'/chat-execution')).requests;
 assert.equal(request.scope.callLimit,0);
 const reused=await f.tool('layerscene_batch_component_assets',{action:'claim',batchId,listEntryId,approvalId:request.approvalId});
 assert.equal(reused.structuredContent.reused[0].sha256,asset.sha256);
 const completed=await f.tool('layerscene_return_batch_execution',{...receipt,stage:'completed'});
 assert.equal(completed.structuredContent.requests.length,1);
 const reopened=openPanel(f,opened);
 await delay(0);
 reopened.showFallback();
 await wait(()=>reopened.nodes.reuse.find(node=>node.textContent===`原聊天已回接阶段结果 · ${receipt.requestId}`));
 assert.equal(sent.length,1);
 assert.equal(f.envelopes.length,0);
});

test('MCP 入口读取限定工程与同一文字目标，并准确报告宿主身份尚未核验',async t=>{
 const f=await fixture(t);const init=await f.rpc('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'controlled-test',version:'1'}});assert.equal(init.result.serverInfo.name,'layerscene');
 assert.match(init.result.instructions,/主对话.*子代理.*禁止.*个人 Skill/);
 const result=await f.tool('layerscene_read_target');assert.equal(result.structuredContent.projectId,f.p.id);assert.equal(result.structuredContent.target.content,'原始文字');assert.equal(result.structuredContent.hostIdentity,'unverified');assert.equal(result.structuredContent.role,'component-production');assert.equal(f.envelopes.length,0);
 assert.deepEqual(result.structuredContent.page,{id:f.p.pages[0].id,width:128,height:128});
 const tools=await f.rpc('tools/list');assert.deepEqual(tools.result.tools[0]._meta['openai/ui'].entrypoints,[{type:'thread'},{type:'global'}]);
 const resource=await f.rpc('resources/read',{uri:'ui://layerscene/canvas-v1.html'});assert.equal(resource.result.contents[0].mimeType,'text/html;profile=mcp-app');assert.match(resource.result.contents[0].text,/tools\/call/);
});

test('单工程范围只发布并调用范围内工具',async t=>{
 for(const options of [{},{allowSubmit:false},{role:'interface-design'}]){
  const f=await fixture(t,options);
  const {result:{tools}}=await f.rpc('tools/list');
  const names=tools.map(tool=>tool.name);
  const allowed=['layerscene_read_target','layerscene_request_state'];
  if(options.allowSubmit!==false&&!options.role)allowed.push('layerscene_submit_text_edit');
  assert.deepEqual(names.sort(),allowed.sort());
  const opened=await f.tool('layerscene_open_canvas');
  assert.equal(opened.isError,true);
  assert.match(opened.content[0].text,/范围/);
  assert.equal((await f.tool('layerscene_single_image')).isError,true);
 }
});

test('画布打开工具为同一编辑器提供独立的完整画布地址',async t=>{
 const f=await fixture(t,{canvas:true});
 const tools=await f.rpc('tools/list');
 assert.ok(tools.result.tools.some(tool=>tool.name==='layerscene_open_canvas'));
 for(const name of ['layerscene_check_update','layerscene_prepare_update','layerscene_apply_update','layerscene_update_status']){
  assert.equal(tools.result.tools.find(tool=>tool.name===name).inputSchema.additionalProperties,false);
  assert.equal((await f.tool(name,{url:'https://example.invalid/'})).isError,true);
 }
 assert.equal((await f.tool('layerscene_apply_update',{candidateId:'candidate-abcdef',sha256:'a'.repeat(64),operationId:'request',confirmed:false})).isError,true);
 assert.equal(tools.result.tools.some(tool=>tool.name==='layerscene_read_target'),false);
 assert.equal(tools.result.tools.some(tool=>tool.name==='layerscene_open_confirm_continue'),false);
 assert.deepEqual((await f.rpc('resources/list')).result.resources.map(resource=>resource.uri),[
  'ui://layerscene/batch-workbench-v1.html','ui://layerscene/project-canvas-reuse-v1.html'
 ]);
 const production=tools.result.tools.find(tool=>tool.name==='layerscene_component_production');
 const batch=tools.result.tools.find(tool=>tool.name==='layerscene_batch_component_production');
 const targetSchema=production.inputSchema.properties.target;
 assert.equal(targetSchema.properties.authorityListPath.type,'string');
 assert.equal(targetSchema.required.includes('authorityListPath'),false);
 assert.deepEqual(batch.inputSchema.properties.items.items.properties.target,targetSchema);
 assert.equal((await f.tool('layerscene_read_target')).isError,true);
 for(const entry of ['.mcp.json','mcp.json']){
  const base=new URL('../../plugins/layerscene/',import.meta.url);
  const {args}=JSON.parse(await readFile(new URL(entry,base),'utf8')).mcpServers.layerscene;
  assert.deepEqual(args,['${PLUGIN_ROOT}/server.mjs','--canvas-config','${PLUGIN_ROOT}/canvas.json']);
  assert.deepEqual(JSON.parse(await readFile(new URL('canvas.json',base),'utf8')),{mode:'canvas',origin:'http://127.0.0.1:4325/'});
 }
 const blank=await f.tool('layerscene_open_canvas');
 const selected=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 for(const result of [blank,selected])assert.equal(result.isError,undefined,JSON.stringify(result));
 const chooser=new URL(blank.structuredContent.url),target=new URL(selected.structuredContent.url);
 assert.equal(chooser.origin,f.origin);
 assert.equal(chooser.pathname,'/');
 assert.ok(chooser.searchParams.get('canvas'));
 assert.equal(chooser.searchParams.has('projectId'),false);
 assert.notEqual(target.searchParams.get('canvas'),chooser.searchParams.get('canvas'));
 assert.equal(target.searchParams.get('projectId'),f.p.id);
 assert.equal(target.searchParams.get('pageId'),f.p.pages[0].id);
 const embedded=await fetch(target,{headers:{'sec-fetch-site':'cross-site','sec-fetch-dest':'iframe'}});
 assert.equal(embedded.status,403);
 assert.equal((await f.tool('layerscene_open_canvas',{pageId:f.p.pages[0].id})).isError,true);
 assert.equal((await f.tool('layerscene_open_canvas',{threadId:'another-thread'})).isError,true);
 assert.equal(f.envelopes.length,0);
});

test('正式画布入口按名称打开指定工程界面并拒绝其他工程的界面标识',async t=>{
 const f=await fixture(t,{canvas:true});
 const other=await f.call('/api/projects',{name:'另一个工程',width:128,height:128});
 const named=await f.tool('layerscene_open_canvas',{projectName:f.p.name,pageName:f.p.pages[0].name});
 assert.equal(named.isError,undefined,JSON.stringify(named));
 const address=new URL(named.structuredContent.url);
 assert.equal(address.searchParams.get('projectId'),f.p.id);
 assert.equal(address.searchParams.get('pageId'),f.p.pages[0].id);
 const mismatched=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:other.pages[0].id});
 assert.equal(mismatched.isError,true);
 assert.match(mismatched.content[0].text,/界面不属于指定工程/);
 const duplicate=await f.call('/api/projects',{name:f.p.name,width:128,height:128});
 assert.notEqual(duplicate.id,f.p.id);
 const ambiguous=await f.tool('layerscene_open_canvas',{projectName:f.p.name});
 assert.equal(ambiguous.isError,true);
 assert.match(ambiguous.content[0].text,/多个同名工程/);
});

test('正式画布入口仅凭当前聊天提供的画布位置复用或恢复界面',async t=>{
 const left=await fixture(t,{canvas:true});
 const right=plugin(t,join(left.root,'scope.json'),{canvas:true});
 const secondProject=await left.call('/api/projects',{name:'另一聊天的工程',width:128,height:128});
 const detail=(await left.call(`/api/projects/${left.p.id}/pages`,{operationId:'detail',name:'第二个界面',width:128,height:128})).pages.at(-1);
 const storage=new Map([['layerscene-last-project',secondProject.id]]);
 const open=async url=>{
  const editor=await openEditorPage({origin:url,storage});
  t.after(()=>editor.dispose());
  return editor;
 };
 const launch=async (peer,args={})=>{
  const result=await peer.tool('layerscene_open_canvas',args);
  assert.equal(result.isError,undefined,JSON.stringify(result));
  return result.structuredContent.url;
 };
 const original=await launch(left,{projectId:left.p.id,pageId:left.p.pages[0].id});
 const editor=await open(original);
 await editor.$('#page-list').children.find(item=>item.dataset.pageId===detail.id).onclick();
 assert.equal(new URL(editor.location.href).searchParams.get('pageId'),detail.id);
 const rightUrl=await launch(right,{projectId:secondProject.id,pageId:secondProject.pages[0].id});
 assert.equal((await open(rightUrl)).$('#project-title').textContent,secondProject.name);
 assert.equal(await launch(left,{currentCanvasUrl:editor.location.href,recentCanvasUrl:rightUrl}),editor.location.href);
 editor.dispose();
 const restoredAddress=await launch(left,{recentCanvasUrl:original});
 const unresolved=await left.tool('layerscene_canvas_context',{canvasUrl:restoredAddress});
 assert.equal(unresolved.isError,true);
 assert.match(unresolved.content[0].text,/等待画布恢复/);
 const recoveredWithoutBrowserStorage=await openEditorPage({origin:restoredAddress});
 t.after(()=>recoveredWithoutBrowserStorage.dispose());
 assert.equal(recoveredWithoutBrowserStorage.location.searchParams.get('pageId'),left.p.pages[0].id);
 const reopened=await open(await launch(left,{recentCanvasUrl:original}));
 assert.equal(reopened.$('#project-title').textContent,left.p.name);
 assert.equal(reopened.location.searchParams.get('pageId'),detail.id);
 assert.equal((await open(await launch(right,{recentCanvasUrl:rightUrl}))).$('#project-title').textContent,secondProject.name);
 assert.equal((await open(await launch(right))).$('#editor').hidden,true);
 assert.equal((await open(await launch(right,{recentCanvasUrl:'http://example.test/?canvas='+randomUUID()}))).$('#editor').hidden,true);
 const explicit=await launch(left,{projectId:secondProject.id,currentCanvasUrl:reopened.location.href});
 assert.equal(new URL(explicit).searchParams.get('projectId'),secondProject.id);
 await reopened.returnToProjects();
 assert.equal((await open(await launch(left,{recentCanvasUrl:original}))).$('#editor').hidden,true);
});

test('叠境批次工作台从单张本机图片开始，另一聊天和重开的服务可读取原批次',async t=>{
 const f=await fixture(t,{canvas:true});
 const pluginConfig=join(f.root,'scope.json');
 const other=plugin(t,pluginConfig,{canvas:true});
 const open=async(peer,args={})=>{
  const response=await peer.tool('layerscene_batch_workbench',args);
  assert.equal(response.isError,undefined,JSON.stringify(response));
  return response.structuredContent;
 };
 const entry=await open(f);
 const entryUrl=new URL(entry.url),html=await(await fetch(entryUrl)).text();
 assert.equal(entryUrl.pathname,'/batch-workbench');
 assert.match(html,/界面创作批次/);
 assert.match(html,/打开已有工程/);
 const source=join(f.root,'单图.png'),bytes=solidPng(2,2);
 await writeFile(source,bytes);
 const input={operationId:randomUUID(),files:[{filePath:source}]};
 const created=await open(f,input);
 assert.equal(created.batch.status,'saved');
 assert.equal(created.batch.items.length,1);
 assert.equal(created.batch.items[0].sources[0].path,source);
 assert.equal(created.batch.items[0].version.sha256,createHash('sha256').update(bytes).digest('hex'));
 assert.equal(created.batch.workingDirectory,await realpath(f.root));
 assert.equal((await open(f,input)).batch.id,created.batch.id);
 const recovered=await open(other,{batchId:created.batch.id});
 assert.equal(recovered.url,created.url);
 assert.deepEqual(recovered.batch,created.batch);
 assert.deepEqual((await f.call('/api/batch-workbench')).batches.map(batch=>batch.id),[created.batch.id]);
 assert.deepEqual((await f.call('/api/projects')).map(project=>project.id),[f.p.id]);
 assert.equal(f.envelopes.length,0);
 const reopened=await startTestServer(()=>createEditorServer({root:f.root,codex:{routing:false,threadId:f.scope.targetThreadId}}));
 t.after(async()=>{reopened.server.closeAllConnections();await new Promise(resolve=>reopened.server.close(resolve));});
 await writeFile(join(f.root,'reopened.json'),JSON.stringify({mode:'canvas',origin:reopened.origin}));
 const afterRestart=await open(plugin(t,join(f.root,'reopened.json'),{canvas:true}),{batchId:created.batch.id});
 assert.deepEqual(afterRestart.batch,created.batch);
});

test('多张本机素材保留同字节来源、同名异图和已指定的业务状态',async t=>{
 const f=await fixture(t,{canvas:true});
 const left=join(f.root,'左'),right=join(f.root,'右');
 await Promise.all([mkdir(left),mkdir(right)]);
 const sameA=join(left,'官职.png'),sameB=join(right,'官职副本.png'),different=join(right,'官职.png');
 const identical=solidPng(2,2),another=solidPng(3,2);
 await Promise.all([writeFile(sameA,identical),writeFile(sameB,identical),writeFile(different,another)]);
 const response=await f.tool('layerscene_batch_workbench',{operationId:randomUUID(),files:[
  {filePath:sameA,businessState:'未领取'},{filePath:sameB,businessState:'未领取'},
  {filePath:sameA,businessState:'已领取'},{filePath:different,businessState:'未领取'}
 ]});
 assert.equal(response.isError,undefined,JSON.stringify(response));
 const {batch}=response.structuredContent;
 assert.deepEqual(batch.items.map(item=>[item.name,item.businessState,item.sources.map(source=>source.path)]),[
  ['官职.png','未领取',[sameA,sameB]],['官职.png','已领取',[sameA]],['官职.png','未领取',[different]]
 ]);
 assert.equal(new Set(batch.items.map(item=>item.id)).size,3);
 assert.equal(batch.items[0].version.sha256,batch.items[1].version.sha256);
 assert.notEqual(batch.items[0].version.sha256,batch.items[2].version.sha256);
});

test('聊天附件保存到用户确认的素材位置并能核对原路径、保存路径和原字节',async t=>{
 const f=await fixture(t,{canvas:true});
 const source=join(f.root,'宿主原件.bin'),materialsDirectory=join(f.root,'素材');
 const bytes=solidPng(2,2);
 await Promise.all([writeFile(source,bytes),mkdir(materialsDirectory)]);
 const input={operationId:randomUUID(),attachments:[{filePath:source,fileName:'附件.png',businessState:'领取前'}]};
 const missingChoice=await f.tool('layerscene_batch_workbench',input);
 assert.equal(missingChoice.isError,true);
 assert.match(missingChoice.content[0].text,/确认.*素材目录/);
 assert.deepEqual(await readdir(materialsDirectory),[]);
 const saved=await f.tool('layerscene_batch_workbench',{...input,materialsDirectory});
 assert.equal(saved.isError,undefined,JSON.stringify(saved));
 const {batch}=saved.structuredContent,stored=join(await realpath(materialsDirectory),'附件.png');
 const item=batch.items[0];
 assert.equal(item.businessState,'领取前');
 assert.equal(item.sources[0].kind,'attachment');
 assert.equal(item.sources[0].originalPath,source);
 assert.equal(item.sources[0].path,stored);
 assert.deepEqual(await readFile(stored),bytes);
 assert.equal(item.version.sha256,createHash('sha256').update(bytes).digest('hex'));
 assert.equal((await f.tool('layerscene_batch_workbench',{...input,materialsDirectory})).structuredContent.batch.id,batch.id);
 assert.deepEqual((await readdir(materialsDirectory)).sort(),['.layerscene-batches','附件.png']);
});

test('目录工作位置可另选，新增成员需明确纳入，并保留变更或缺失素材的登记版本',async t=>{
 const f=await fixture(t,{canvas:true});
 const directory=join(f.root,'原素材'),output=join(f.root,'可写记录目录');
 await Promise.all([mkdir(directory),mkdir(output)]);
 // 固定制造原位置无法保存记录的故障，不依赖运行账户的访问权限。
 const changed=join(directory,'修改.png'),missing=join(directory,'缺失.png'),added=join(directory,'新增.png');
 const original=solidPng(2,2),replacement=solidPng(3,2);
 await Promise.all([writeFile(changed,original),writeFile(missing,replacement),writeFile(join(directory,'.layerscene-batches'),'原有文件')]);
 const open={operationId:randomUUID(),directory};
 const unavailable=await f.tool('layerscene_batch_workbench',open);
 assert.equal(unavailable.isError,true);
 assert.match(unavailable.content[0].text,/请选择可写工作目录/);
 const created=await f.tool('layerscene_batch_workbench',{...open,workingDirectory:output});
 assert.equal(created.isError,undefined,JSON.stringify(created));
 const {batch}=created.structuredContent,endpoint=`/api/batch-workbench/${batch.id}`;
 assert.equal(batch.scope.directory,directory);
 assert.equal(batch.workingDirectory,await realpath(output));
 const changedItem=batch.items.find(item=>item.name==='修改.png');
 assert.equal(batch.items.length,2);
 await Promise.all([writeFile(changed,replacement),rm(missing),writeFile(added,original)]);
 const read=await f.call(endpoint);
 const nowChanged=read.items.find(item=>item.name==='修改.png'),nowMissing=read.items.find(item=>item.name==='缺失.png');
 assert.equal(nowChanged.id,changedItem.id);
 assert.equal(nowChanged.version.sha256,changedItem.version.sha256);
 assert.equal(nowChanged.sources[0].availability,'changed');
 assert.equal(nowChanged.sources[0].currentSha256,nowMissing.version.sha256);
 assert.equal(nowMissing.sources[0].availability,'missing');
 assert.equal(nowMissing.sources[0].path,missing);
 assert.deepEqual(read.pending.map(item=>item.relativePath),['新增.png']);
 assert.equal(read.items.length,2);
 const stale=await f.call(`${endpoint}/include`,{files:[{relativePath:'新增.png',sha256:'0'.repeat(64)}]});
 assert.match(stale.error,/版本已变化/);
 const updated=await f.call(`${endpoint}/include`,{files:[{relativePath:'新增.png',sha256:read.pending[0].sha256,businessState:'领取后'}]});
 assert.deepEqual(updated.pending,[]);
 assert.equal(updated.items.find(item=>item.name==='新增.png').businessState,'领取后');
 assert.equal((await f.call(endpoint)).items.length,3);
});

test('右侧工作台保存目录、选择待纳入成员，且能打开原工程和已有图层',async t=>{
 const f=await fixture(t,{canvas:true});
 const directory=join(f.root,'工作台素材');
 await mkdir(directory);
 await writeFile(join(directory,'原图.png'),solidPng(2,2));
 const initial=(await f.tool('layerscene_batch_workbench')).structuredContent.url;
 const page=await openEditorPage({origin:initial,modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>page.dispose());
 page.$('#batch-source-mode').value='directory';
 page.$('#batch-source-mode').onchange();
 page.$('#batch-directory').value=directory;
 await page.$('#batch-create').onsubmit({preventDefault(){}});
 assert.match(page.$('#batch-status').textContent,/已保存/);
 assert.equal(page.$('#batch-name').textContent,'工作台素材');
 assert.ok(page.location.searchParams.get('batchId'));
 const thumbnail=page.$('#batch-members').querySelector('img');
 const token=(await(await fetch(initial)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const image=await fetch(new URL(thumbnail.src,initial),{headers:{'x-layerscene-token':token}});
 assert.equal(image.headers.get('content-type'),'image/png');
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),solidPng(2,2));
 await writeFile(join(directory,'待纳入.png'),solidPng(3,2));
 await page.click('#batch-refresh');
 const added=page.$('#batch-pending-list').querySelector('input');
 assert.equal(added.checked,false);
 added.checked=true;
 added.onchange();
 await page.click('#batch-include');
 assert.match(page.$('#batch-status').textContent,/已更新并保存批次范围/);
 assert.equal(page.$('#batch-members').querySelectorAll('article').length,2);
 const second=await openEditorPage({origin:initial,modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>second.dispose());
 const saved=second.$('#batch-saved-list').querySelector('a');
 assert.equal(new URL(saved.href,initial).href,page.location.href);
 const legacyUrl=new URL(page.$('#batch-open-project').href,initial);
 assert.ok(legacyUrl.searchParams.get('canvas'));
 assert.equal(legacyUrl.pathname,'/');
 const legacy=await openEditorPage({origin:legacyUrl.href});
 t.after(()=>legacy.dispose());
 const link=legacy.$('#projects').querySelector('button');
 await link.onclick();
 await legacy.waitFor(()=>!legacy.$('#editor').hidden,'打开原分层工程');
 assert.equal(legacy.$('#project-title').textContent,f.p.name);
 assert.equal(legacy.$('.layer-row').dataset.id,f.p.pages[0].instances[0].id);
});

async function confirmationPanel(t){
 const root=await mkdtemp(join(tmpdir(),'ls-confirmation-panel-'));
 const config=join(root,'canvas.json');
 await writeFile(config,JSON.stringify({mode:'canvas',confirmationFixtureState:join(root,'batch.sqlite')}));
 const f=plugin(t,config,{canvas:true});
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const {result:{tools}}=await f.rpc('tools/list');
 const entry=tools.find(tool=>tool.name==='layerscene_open_confirm_continue');
 assert.ok(entry,'需发布独立的当前聊天确认入口');
 assert.deepEqual(entry._meta['openai/ui'].entrypoints,[{type:'thread'}]);
 const uri=entry._meta.ui.resourceUri;
 const {result:{resources}}=await f.rpc('resources/list');
 assert.equal(resources.find(resource=>resource.uri===uri).mimeType,'text/html;profile=mcp-app');
 const {result:{contents:[{text}]}}=await f.rpc('resources/read',{uri});
 const script=text.match(/<script>([\s\S]*)<\/script>/)[1];
 const tool=await f.tool(entry.name);
 assert.equal(tool.isError,undefined);

 const elements=new Map([...text.matchAll(/\bid="([^"]+)"([^>]*)>/g)].map(([,id,tail])=>[id,{textContent:'',disabled:/\bdisabled\b/.test(tail)}]));
 const messages=[];
 const parent={postMessage:message=>messages.push(message)};
 let receive;
 const window={parent,addEventListener:(type,handler)=>{if(type==='message')receive=handler;}};
 vm.runInNewContext(script,{
  window,document:{getElementById:id=>elements.get(id)},crypto:{randomUUID:()=> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},
  setTimeout:()=>0,clearTimeout:()=>{},setInterval:()=>0
 });
 const reply=(message,result)=>receive({source:parent,data:{jsonrpc:'2.0',id:message.id,result}});
 const answerTool=async()=>{
  const pending=messages.at(-1);
  assert.equal(pending.method,'tools/call');
  const result=await f.tool(pending.params.name,pending.params.arguments,{'openai/session':'panel-chat'});
  assert.equal(result.isError,undefined,JSON.stringify(result));
  reply(pending,result);
  await new Promise(resolve=>setImmediate(resolve));
  return result.structuredContent;
 };
 const init=async hostCapabilities=>{
  reply(messages[0],{hostCapabilities});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(messages.at(-1).params.name,'layerscene_read_confirmation');
  return answerTool();
 };
 return {confirm:elements.get('confirm'),status:elements.get('status'),scope:elements.get('scope'),messages,reply,answerTool,init};
}

test('当前聊天的确认面板从受支持宿主发送一次零生图任务',async t=>{
 const {confirm,status,scope,messages,reply,answerTool,init}=await confirmationPanel(t);
 assert.equal(confirm.disabled,true);
 assert.equal(messages[0].method,'ui/initialize');
 const batch=await init({message:{text:{}},experimental:{'openai/message':{}}});
 assert.equal(confirm.disabled,false);
 assert.match(scope.textContent,new RegExp(batch.tasks[0].version));
 assert.match(scope.textContent,/本次确认 confirmation-a\.txt/);
 const clicked=confirm.onclick();
 await confirm.onclick();
 assert.equal(messages.at(-1).params.name,'layerscene_claim_confirmation');
 const claim=await answerTool();
 const prompts=messages.filter(message=>message.method==='ui/message');
 assert.equal(prompts.length,1);
 const request=prompts[0];
 assert.equal(request.params.role,'user');
 assert.deepEqual(JSON.parse(JSON.stringify(request.params._meta)),{'openai/message':{target:'active',send:true}});
 assert.match(request.params.content[0].text,new RegExp(claim.dispatch.requestId));
 assert.match(request.params.content[0].text,/生图额度为 0/);
 reply(request,{});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(messages.at(-1).params.name,'layerscene_note_confirmation_send');
 await answerTool();
 await clicked;
 assert.match(status.textContent,/宿主已接受发送请求/);
 assert.equal(confirm.disabled,true);
});

test('当前聊天宿主缺少文本消息能力时，确认面板保留发送按钮禁用状态',async t=>{
 const {confirm,status,messages,init}=await confirmationPanel(t);
 await init({});
 assert.equal(confirm.disabled,true);
 await confirm.onclick();
 assert.equal(messages.some(message=>message.method==='ui/message'),false);
 assert.match(status.textContent,/当前宿主未提供原生文本消息能力/);
});

test('当前聊天宿主拒绝发送时，确认面板显示拒绝并保留这次请求标识',async t=>{
 const {confirm,status,messages,reply,answerTool,init}=await confirmationPanel(t);
 await init({message:{text:{}}});
 const clicked=confirm.onclick();
 const claim=await answerTool();
 reply(messages.at(-1),{isError:true});
 await new Promise(resolve=>setImmediate(resolve));
 await answerTool();
 await clicked;
 assert.match(status.textContent,/宿主拒绝发送/);
 assert.match(status.textContent,new RegExp(claim.dispatch.requestId));
 assert.equal(confirm.textContent,'接续下一项');
});

test('两个插件进程只领取一次已确认的同一批次文件，并从原请求收回可核验的结果',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-confirmation-'));
 const config=join(root,'canvas.json');
 await writeFile(config,JSON.stringify({mode:'canvas',confirmationFixtureState:join(root,'batch.sqlite')}));
 const left=plugin(t,config,{canvas:true}),right=plugin(t,config,{canvas:true});
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const chatA={'openai/session':'Chat-A'},chatB={'openai/session':'Chat-B'};
 const result=async(peer,name,args,meta)=>{
  const response=await peer.tool(name,args,meta);
  assert.equal(response.isError,undefined,JSON.stringify(response));
  return response.structuredContent;
 };
 const [before,other]=await Promise.all([
  result(left,'layerscene_read_confirmation',{},chatA),result(right,'layerscene_read_confirmation',{},chatB)
 ]);
 assert.equal(before.batchId,'confirm-continue-01');
 assert.equal(other.batchVersion,before.batchVersion);
 assert.equal(before.maxImageCalls,0);
 assert.equal(before.tasks[0].file,'confirmation-a.txt');
 assert.match(before.tasks[0].version,/^[a-f0-9]{64}$/);
 const approved={taskId:before.nextTaskId,batchVersion:before.batchVersion};
 const claims=await Promise.all([
  result(left,'layerscene_claim_confirmation',approved,chatA),result(right,'layerscene_claim_confirmation',approved,chatB)
 ]);
 const dispatches=claims.flatMap((claim,index)=>claim.dispatch?[{...claim.dispatch,owner:index}]:[]);
 assert.equal(dispatches.length,1);
 const [{requestId,nonce,prompt,owner}]=dispatches;
 assert.match(prompt,/confirmation-a\.txt/);
 assert.match(prompt,/17[\s\S]*29/);
 assert.match(prompt,new RegExp(before.tasks[0].version));
 const originalChat=owner===0?chatA:chatB;
 const otherChat=owner===0?chatB:chatA;
 const receipt={requestId,nonce,batchVersion:before.batchVersion};
 assert.equal((await result(right,'layerscene_read_confirmation',{},chatB)).tasks[0].state,'waiting');
 assert.equal((await right.tool('layerscene_return_confirmation',{...receipt,stage:'started'},otherChat)).isError,true);
 await result(right,'layerscene_return_confirmation',{...receipt,stage:'started'},originalChat);
 assert.equal((await result(left,'layerscene_read_confirmation',{},chatA)).tasks[0].state,'running');
 assert.equal((await right.tool('layerscene_return_confirmation',{...receipt,stage:'completed',result:492},originalChat)).isError,true);
 await result(right,'layerscene_return_confirmation',{...receipt,stage:'completed',result:493},originalChat);
 const completed=await result(left,'layerscene_read_confirmation',{},chatA);
 assert.equal(completed.tasks[0].state,'completed');
 assert.equal(completed.tasks[0].result,493);
 assert.equal(completed.tasks[0].requestId,requestId);
 assert.equal(completed.tasks[0].identity,'same-session');
 assert.equal(completed.nextTaskId,'b');
 assert.equal(JSON.stringify(completed).includes(nonce),false);
});

test('面板中断和插件重开后只推进下一文件，原聊天迟到回执仍归原请求',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-confirmation-reopen-'));
 const config=join(root,'canvas.json');
 await writeFile(config,JSON.stringify({mode:'canvas',confirmationFixtureState:join(root,'batch.sqlite')}));
 const original=plugin(t,config,{canvas:true});
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const call=async(peer,name,args,meta)=>{
  const response=await peer.tool(name,args,meta);
  assert.equal(response.isError,undefined,JSON.stringify(response));
  return response.structuredContent;
 };
 const initial=await call(original,'layerscene_read_confirmation');
 const {batchVersion}=initial;
 const originalClaim=await call(original,'layerscene_claim_confirmation',{batchVersion,taskId:'a'});
 const {requestId,nonce}=originalClaim.dispatch;
 const proof={batchVersion,requestId,nonce};
 const waiting=originalClaim.state;
 assert.equal(waiting.tasks[0].state,'waiting');
 assert.equal(waiting.nextTaskId,null);
 assert.equal((await call(original,'layerscene_claim_confirmation',{batchVersion,taskId:'b'})).dispatch,undefined);
 await original.close();
 const reopened=plugin(t,config,{canvas:true});
 const inFlight=await call(reopened,'layerscene_read_confirmation');
 assert.equal(inFlight.tasks[0].requestId,requestId);
 assert.equal(inFlight.tasks[0].state,'waiting');
 const unknown=await call(reopened,'layerscene_note_confirmation_send',{...proof,sendState:'unknown'});
 assert.equal(unknown.tasks[0].state,'unknown');
 assert.equal((await call(reopened,'layerscene_claim_confirmation',{batchVersion,taskId:'a'})).dispatch,undefined);
 const next=await call(reopened,'layerscene_claim_confirmation',{batchVersion,taskId:'b'},{'openai/session':'Chat-B'});
 assert.notEqual(next.dispatch.requestId,requestId);
 assert.match(next.dispatch.prompt,/confirmation-b\.txt/);
 assert.equal((await reopened.tool('layerscene_return_confirmation',{...proof,nonce:next.dispatch.nonce,stage:'started'})).isError,true);
 await call(reopened,'layerscene_return_confirmation',{...proof,stage:'started'});
 const completed=await call(reopened,'layerscene_return_confirmation',{...proof,stage:'completed',result:493});
 assert.equal(completed.identity,'nonce-linked');
 assert.equal(completed.completedSession,null);
 const recovered=await call(reopened,'layerscene_read_confirmation');
 assert.equal(recovered.tasks[0].result,493);
 assert.equal(recovered.tasks[0].requestId,requestId);
 assert.equal(recovered.tasks[1].requestId,next.dispatch.requestId);
 assert.equal(recovered.tasks[1].state,'waiting');
 assert.equal(recovered.nextTaskId,null);
 await reopened.close();
});

test('聊天组件观察工具从画布定位冻结源图，登记清单并读取当前所选成员',async t=>{
 const f=await fixture(t,{canvas:true}),root=await realpath(f.root),filePath=join(root,'签到.png'),listPath=join(root,'签到(组件列表).md');
 const bytes=solidPng(120,80),list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 签到面板 | 包含面板边框，排除按钮 | 透明PNG | panel |\n';
 await Promise.all([writeFile(filePath,bytes),writeFile(listPath,list)]);
 let {structuredContent:{url}}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 ({structuredContent:{url}}=await f.tool('layerscene_single_image',{action:'import',canvasUrl:url,filePath,operationId:randomUUID()}));
 const tools=await f.rpc('tools/list');
 assert.ok(tools.result.tools.some(tool=>tool.name==='layerscene_component_observation'));
 const use=async args=>{
  const result=await f.tool('layerscene_component_observation',args);
  assert.equal(result.isError,undefined,JSON.stringify(result));return result.structuredContent;
 };
 const prepared=await use({action:'prepare',canvasUrl:url});
 const observations=[{componentId:'C01',referenceBBox:[7,9,74,65],includes:'面板边框',excludes:'按钮',evidence:'受控测试记录',status:'observed',observationMethod:'actual-image-review'}];
 const listSha256=createHash('sha256').update(list).digest('hex');
 const published=await use({action:'publish',canvasUrl:url,target:prepared.target,listPath,listSha256,observations});
 const selected=new URL(published.url);selected.searchParams.set('componentId','C01');
 const read=await use({action:'prepare',canvasUrl:selected.href});
 assert.equal(read.target.baseRevisionId,published.revisionId);
 assert.equal(read.component.name,'签到面板');
 assert.deepEqual(read.component.observation.referenceBBox,[7,9,74,65]);
 const preview=await use({action:'preview',canvasUrl:selected.href,filePath,listPath,listSha256,sourceSha256:prepared.target.sourceSha256,observations});
 const previewUrl=new URL(preview.url);
 assert.equal(previewUrl.searchParams.get('componentId'),'C01');
 assert.ok(previewUrl.searchParams.get('canvasPreview'));
 assert.equal(f.envelopes.length,0);
});

test('聊天附件批次先展示范围，按原尺寸建页并从刷新后的总览打开复用界面',async t=>{
 const f=await fixture(t,{canvas:true}),materialsDirectory=await realpath(await mkdir(join(f.root,'素材'),{recursive:true}));
 const files=[
  ['开始.png',solidPng(42,21)],['改名.png',solidPng(42,21)],
  ['继续.png',solidPng(22,51)],['坏图.png',Buffer.from('cannot decode as PNG')]
 ];
 const attachments=await Promise.all(files.map(async ([fileName,bytes],index)=>{
  const filePath=join(f.root,`attachment-${index}.png`);
  await writeFile(filePath,bytes);
  return {filePath,fileName};
 }));
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas');
 const operationId=randomUUID(),name='layerscene_batch_images';
 const prepared=await f.tool(name,{action:'prepare',canvasUrl,operationId,createProject:true,attachments,materialsDirectory});
 assert.equal(prepared.isError,undefined,JSON.stringify(prepared));
 assert.deepEqual(prepared.structuredContent.items.map(item=>item.name),files.map(([file])=>file));
 assert.equal((await f.call('/api/projects')).length,1);
 const preview=await openEditorPage({origin:prepared.structuredContent.url});t.after(()=>preview.dispose());
 assert.equal(preview.$('#canvas-batch-overview').hidden,false);
 const choices=[...preview.$('#canvas-batch-items').children].map(row=>row.querySelector('label'));
 assert.deepEqual(choices.map(label=>label?.querySelector('span')?.textContent),files.map(([file])=>file));
 assert.deepEqual(choices.map(label=>label.querySelector('input').value),prepared.structuredContent.items.map(item=>item.id));
 assert.ok(choices.every(label=>label.querySelector('input').checked));
 await preview.click('#canvas-batch-start');
 const result=await f.tool(name,{action:'start',canvasUrl,operationId});
 assert.equal(result.isError,undefined,JSON.stringify(result));
 const {projectId,items,url}=result.structuredContent;
 assert.deepEqual(items.map(item=>item.status),['imported','reused','imported','failed']);
 assert.equal(items[1].pageId,items[0].pageId);
 assert.match(items[3].error,/PNG/);
 assert.equal(projectId,operationId);
 const project=await f.call('/api/projects/'+projectId);
 assert.deepEqual(project.pages.map(page=>[page.width,page.height,page.instances.length]),[[42,21,1],[22,51,1]]);
 assert.equal(project.canvasMaterialsDirectory,materialsDirectory);
 for(const [index,item] of items.entries()){
  if(index===3)continue;
  assert.deepEqual(await readFile(item.filePath),files[index][1]);
 }
 assert.deepEqual(await f.call(`/api/projects/${projectId}/image-import-source/${result.structuredContent.batchId}?itemId=${items[0].id}`),files[0][1]);
 const refreshed=await openEditorPage({origin:preview.location.href});t.after(()=>refreshed.dispose());
 assert.equal(refreshed.$('#canvas-batch-overview').hidden,false);
 assert.equal(refreshed.$('#canvas-batch-items').children[1].querySelector('span').textContent,'复用');
 assert.equal(refreshed.$('#canvas-batch-items').children[3].querySelector('span').textContent,'需处理');
 await refreshed.click('#canvas-batch-page-'+items[1].id);
 assert.equal(refreshed.$('#canvas-batch-overview').hidden,true);
 assert.equal(refreshed.location.searchParams.get('pageId'),items[0].pageId);
 assert.match(refreshed.canvasSize(),/42 × 21/);
 const focused=await f.tool('layerscene_canvas_context',{canvasUrl:url});
 assert.equal(focused.structuredContent.projectId,projectId);
 assert.equal(f.envelopes.length,0);
});

test('文件夹批次分别预览本级与子目录，沿冻结的成员导入并复用现有工程原图',async t=>{
 const f=await fixture(t,{canvas:true}),directory=join(f.root,'文件夹'),nested=join(directory,'灰态'),top=join(directory,'商店.png');
 await mkdir(nested,{recursive:true});
 const original=solidPng(37,18),different=solidPng(37,19),copy=join(nested,'商店副本.png');
 await Promise.all([writeFile(top,original),writeFile(join(nested,'商店.png'),different),writeFile(copy,original),
  writeFile(join(directory,'说明.txt'),'来源清单')]);
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const first=await f.tool('layerscene_single_image',{action:'import',canvasUrl,operationId:randomUUID(),filePath:top});
 assert.equal(first.isError,undefined,JSON.stringify(first));
 const prepare=(operationId,options)=>f.tool('layerscene_batch_images',{action:'prepare',canvasUrl,operationId,directory,...options});
 const oneLevel=await prepare(randomUUID());
 assert.deepEqual(oneLevel.structuredContent.items.map(item=>item.relativePath),['商店.png']);
 const operationId=randomUUID(),full=await prepare(operationId,{recursive:true});
 assert.equal(full.isError,undefined,JSON.stringify(full));
 assert.deepEqual(new Set(full.structuredContent.items.map(item=>item.relativePath)),new Set(['商店.png','灰态/商店.png','灰态/商店副本.png']));
 await writeFile(join(directory,'核对后新增.png'),solidPng(14,20));
 const result=await f.tool('layerscene_batch_images',{action:'start',canvasUrl,operationId});
 assert.equal(result.isError,undefined,JSON.stringify(result));
 const {items,projectId}=result.structuredContent;
 assert.equal(projectId,f.p.id);
 assert.equal(items.length,3);
 assert.deepEqual(items.filter(item=>item.status==='reused').map(item=>item.pageId),[first.structuredContent.pageId,first.structuredContent.pageId]);
 const created=items.find(item=>item.status==='imported');
 assert.equal(created.relativePath,'灰态/商店.png');
 assert.deepEqual(await f.call(`/api/projects/${projectId}/image-import-source/${result.structuredContent.batchId}?itemId=${created.id}`),different);
 const project=await f.call('/api/projects/'+projectId);
 assert.deepEqual(project.pages.map(({width,height})=>[width,height]),[[128,128],[37,18],[37,19]]);
 assert.equal(project.canvasMaterialsDirectory,await realpath(directory));
});

test('已有工程导入目录前冻结指定状态和图版，新增目录图片留在待纳入范围',async t=>{
 const f=await fixture(t,{canvas:true}),directory=join(f.root,'界面目录'),nested=join(directory,'子目录');
 await mkdir(nested,{recursive:true});
 const copy=join(directory,'同页副本.png'),top=join(directory,'商店.png'),changed=join(directory,'变化.png');
 const bytes=solidPng(31,19),replacement=solidPng(31,20),bytesHash=createHash('sha256').update(bytes).digest('hex');
 await Promise.all([copy,top,changed,join(nested,'商店.png')].map(path=>writeFile(path,bytes)));
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const operationId=randomUUID(),name='layerscene_batch_images';
 const args={canvasUrl,operationId};
 const result=await f.tool(name,{...args,action:'prepare',directory,recursive:true,directoryStates:[
  {relativePath:'商店.png',businessState:'可领取'},{relativePath:'同页副本.png',businessState:'可领取'},
  {relativePath:'子目录/商店.png',businessState:'已领取'}
 ]});
 assert.equal(result.isError,undefined,JSON.stringify(result));
 assert.equal(result.structuredContent.items.length,4);
 assert.ok(result.structuredContent.items.every(item=>item.sha256===bytesHash));
 const page=await openEditorPage({origin:result.structuredContent.url});t.after(()=>page.dispose());
 assert.equal(page.$('#canvas-batch-overview').hidden,false);
 assert.match(page.$('#canvas-batch-summary').textContent,/确认.*4/);
 const late=join(directory,'后加.png');
 await Promise.all([writeFile(late,replacement),writeFile(changed,replacement)]);
 await page.click('#canvas-batch-start');
 const started=await f.tool(name,{...args,action:'state'});
 assert.equal(started.isError,undefined,JSON.stringify(started));
 const {items,pending}=started.structuredContent,byPath=new Map(items.map(item=>[item.relativePath,item]));
 assert.equal(byPath.get('商店.png').pageId,byPath.get('同页副本.png').pageId);
 assert.notEqual(byPath.get('商店.png').pageId,byPath.get('子目录/商店.png').pageId);
 assert.equal(byPath.get('变化.png').status,'failed');
 assert.equal(byPath.get('变化.png').sha256,bytesHash);
 assert.equal(byPath.get('变化.png').availability,'changed');
 assert.deepEqual(pending.map(item=>item.relativePath),['后加.png']);
 assert.equal((await f.call('/api/projects/'+f.p.id)).pages.length,3);
 assert.equal(page.$('#canvas-batch-pending').hidden,false);
 const lateRow=[...page.$('#canvas-batch-pending-items').children].find(item=>item.dataset.relativePath==='后加.png');
 const lateChoice=lateRow.querySelector('label');
 assert.equal(lateChoice.children[0].type,'checkbox');
 assert.match(lateChoice.children[1].textContent,/后加\.png/);
 await page.click('#canvas-batch-close');
 await page.click('#canvas-batch-button');
 assert.equal(page.$('#canvas-batch-pending').hidden,false);
 await page.click('#canvas-batch-pending-import-0');
 assert.equal(page.$('#canvas-batch-source-paths').value,await realpath(late));
 page.$('#canvas-batch-source-business-state').value='新成员';
 await page.$('#canvas-batch-source-form').onsubmit({preventDefault(){}});
 assert.match(page.$('#canvas-batch-summary').textContent,/确认.*1/);
 await page.click('#canvas-batch-start');
 assert.match(page.$('#canvas-batch-summary').textContent,/新建 1/);
 assert.equal((await f.call('/api/projects/'+f.p.id)).pages.length,4);
 assert.equal(f.envelopes.length,0);
});

test('工程保存失败的原项独立重试，重复开始和回执保持原批次、界面与来源数量',async t=>{
 let rejectOnce=true;
 const f=await fixture(t,{canvas:true,projectFileIO:{async writeFile(path,content){
  const project=JSON.parse(content);
  if(rejectOnce&&project.pages.some(page=>page.name==='可修复')){
   rejectOnce=false;
   throw Object.assign(new Error('受测工程写入失败'),{code:'ENOSPC'});
  }
  return writeFile(path,content);
 }}});
 const directory=join(f.root,'一组页面'),second=join(directory,'另外一个.png'),blocked=join(directory,'可修复.png');
 await mkdir(directory);
 await Promise.all([writeFile(second,solidPng(23,20)),writeFile(blocked,solidPng(19,45))]);
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas');
 const operationId=randomUUID(),name='layerscene_batch_images';
 const prepared=await f.tool(name,{action:'prepare',canvasUrl,operationId,createProject:true,directory});
 assert.equal(prepared.isError,undefined,JSON.stringify(prepared));
 const start=()=>f.tool(name,{action:'start',canvasUrl,operationId});
 const [first,duplicate]=await Promise.all([start(),start()]);
 assert.equal(first.isError,undefined,JSON.stringify(first));
 assert.deepEqual(duplicate.structuredContent,first.structuredContent);
 const {projectId,batchId,items,url}=first.structuredContent;
 const item=items.find(item=>item.name==='可修复.png');
 assert.equal(item.status,'failed');
 assert.match(item.error,/ENOSPC/);
 assert.equal(items.find(item=>item.name==='另外一个.png').status,'imported');
 const legacy=await f.call('/api/projects/'+projectId+'/image-import-items',{batchId,itemId:item.id,base64:solidPng(4,4).toString('base64')});
 assert.match(legacy.error,/批次总览/);
 const overview=await openEditorPage({origin:url});t.after(()=>overview.dispose());
 await overview.click('#canvas-batch-retry-'+item.id);
 const {structuredContent:retried}=await start();
 assert.deepEqual(retried.items.map(({id,status})=>[id,status]),items.map(({id})=>[id,'imported']));
 assert.equal(retried.batchId,batchId);
 const project=await f.call('/api/projects/'+projectId);
 assert.equal(project.imageImport.batches.length,1);
 assert.equal(project.referencePlanning.references.length,2);
 assert.deepEqual(project.pages.map(({width,height})=>[width,height]).sort(),[[19,45],[23,20]]);
});

test('从磁盘重开全部受阻的空画布批次，改正附件保存位置后仍在原工程原项建页',async t=>{
 const f=await fixture(t,{canvas:true}),filePath=join(f.root,'开场附件.png'),bytes=solidPng(24,39);
 await writeFile(filePath,bytes);
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas');
 const operationId=randomUUID(),name='layerscene_batch_images',materialsDirectory=join(f.root,'不可用');
 const prepared=await f.tool(name,{action:'prepare',canvasUrl,operationId,createProject:true,attachments:[{filePath}],materialsDirectory});
 assert.equal(prepared.isError,undefined,JSON.stringify(prepared));
 const {structuredContent:before}=await f.tool(name,{action:'start',canvasUrl,operationId});
 assert.equal(before.pageId,null);
 assert.equal(before.items[0].status,'failed');
 assert.match(before.items[0].error,/ENOENT/);
 const alternate=join(f.root,'可用目录');
 await mkdir(alternate);
 const reopened=await startTestServer(()=>createEditorServer({root:f.root}));
 t.after(async()=>{reopened.server.closeAllConnections();await new Promise(resolve=>reopened.server.close(resolve));});
 const reloaded=new URL(before.url);
 reloaded.host=new URL(reopened.origin).host;
 const overview=await openEditorPage({origin:reloaded.href});t.after(()=>overview.dispose());
 assert.equal(overview.$('#editor').hidden,true);
 assert.equal(overview.$('#canvas-batch-overview').hidden,false);
 assert.match(overview.$('#canvas-batch-summary').textContent,/需处理 1/);
 const member=before.items[0].id;
 overview.$('#canvas-batch-retry-directory').value=alternate;
 await overview.click('#canvas-batch-retry-'+member);
 assert.equal(overview.$('#editor').hidden,false);
 assert.equal(overview.location.searchParams.get('projectId'),before.projectId);
 assert.match(overview.$('#canvas-batch-summary').textContent,/新建 1/);
 assert.deepEqual(await readFile(join(alternate,'开场附件.png')),bytes);
 await overview.click('#canvas-batch-close');
 assert.equal(overview.location.searchParams.has('canvasBatch'),false);
 assert.match(overview.canvasSize(),/24 × 39/);
});

test('聊天已明确换风格但还未选路径时，画布直接显示该工程的选材入口',async t=>{
 const f=await fixture(t,{canvas:true});
 const result=await f.tool('layerscene_open_canvas',{projectId:f.p.id,materialPurpose:'restyle'});
 assert.equal(result.isError,undefined,JSON.stringify(result));
 const page=await openEditorPage({origin:result.structuredContent.url}),{$}=page;t.after(()=>page.dispose());
 assert.equal($('#batch-import-folder-dialog').open,true);
 assert.equal($('#batch-import-choose-folder').textContent,'选择文件夹');
 const bytes=solidPng(72,54),folder=$('#batch-import-folder');
 folder.files=[{name:'开场.png',size:bytes.length,png:bytes.toString('base64'),webkitRelativePath:'界面/开场.png'}];
 await folder.onchange();
 assert.equal($('#batch-import-only').hidden,true);
 assert.equal($('#batch-import-submit').textContent,'导入并选风格');
 await page.click('#batch-import-back');
 assert.equal(page.location.searchParams.has('materialPurpose'),false);
 assert.equal(f.envelopes.length,0);
});

test('从工程首页选择本机原图，核对范围后建立工程并返回可编辑画布',async t=>{
 const f=await fixture(t,{canvas:true}),filePath=join(f.root,'开场.png'),original=solidPng(72,54);
 await writeFile(filePath,original);
 const {structuredContent:{url}}=await f.tool('layerscene_open_canvas');
 const page=await openEditorPage({origin:url});t.after(()=>page.dispose());
 await page.click('#home-materials');
 assert.equal(page.$('#canvas-batch-source-form').hidden,false);
 page.$('#canvas-batch-source-paths').value=filePath;
 await page.$('#canvas-batch-source-form').onsubmit({preventDefault(){}});
 assert.match(page.$('#canvas-batch-summary').textContent,/确认.*1/);
 assert.equal((await f.call('/api/projects')).length,1);
 await page.click('#canvas-batch-start');
 assert.match(page.$('#canvas-batch-summary').textContent,/新建 1/);
 await page.click('#canvas-batch-close');
 assert.equal(page.$('#editor').hidden,false);
 assert.match(page.canvasSize(),/72 × 54/);
 assert.equal(page.$('#add-text').disabled,false);
 assert.equal((await f.call('/api/projects')).length,2);
 assert.deepEqual(await readFile(filePath),original);
});

test('从空画布以指定单图开始，直接打开按原尺寸建立的唯一可编辑界面',async t=>{
 const f=await fixture(t,{canvas:true}),path=join(f.root,'开场.png'),bytes=solidPng(243,137);
 await writeFile(path,bytes);
 const {structuredContent:blank}=await f.tool('layerscene_open_canvas');
 const args={action:'import',canvasUrl:blank.url,createProject:true,filePath:path,operationId:randomUUID()};
 const result=await f.tool('layerscene_single_image',args);
 assert.equal(result.isError,undefined,JSON.stringify(result));
 const {projectId,pageId,url,status}=result.structuredContent;
 assert.equal(status,'imported');
 const project=await f.call('/api/projects/'+projectId);
 assert.deepEqual(project.pages.map(({id,width,height})=>[id,width,height]),[[pageId,243,137]]);
 assert.equal(project.pages[0].instances.length,1);
 const page=await openEditorPage({origin:url});t.after(()=>page.dispose());
 assert.equal(page.$('#editor').hidden,false);
 assert.match(page.canvasSize(),/243 × 137/);
 assert.equal(page.$('#add-text').disabled,false);
 await f.call('/api/projects/'+projectId+'/open',{});
 const retry=await f.tool('layerscene_single_image',args);
 assert.equal(retry.structuredContent.projectId,projectId);
 assert.equal((await f.call('/api/projects')).length,2);
});

test('现有工程按完整原字节复用改名图，同名异图保留独立界面和原文件',async t=>{
 const f=await fixture(t,{canvas:true}),first=join(f.root,'界面.png'),renamed=join(f.root,'改名.png'),secondDir=join(f.root,'另一个目录');
 const original=solidPng(49,21),different=solidPng(33,17);
 await mkdir(secondDir);
 const second=join(secondDir,'界面.png');
 await Promise.all([writeFile(first,original),writeFile(renamed,original),writeFile(second,different)]);
 const {structuredContent:target}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const upload=async filePath=>{
  const result=await f.tool('layerscene_single_image',{action:'import',canvasUrl:target.url,filePath,operationId:randomUUID()});
  assert.equal(result.isError,undefined,JSON.stringify(result));
  return result.structuredContent;
 };
 const imported=await upload(first),reused=await upload(renamed),independent=await upload(second);
 assert.equal(reused.status,'reused');
 assert.equal(reused.pageId,imported.pageId);
 assert.equal(new URL(reused.url).searchParams.get('pageId'),imported.pageId);
 assert.equal(independent.status,'imported');
 assert.notEqual(independent.pageId,imported.pageId);
 const base='/api/projects/'+f.p.id,project=await f.call(base);
 assert.deepEqual(project.pages.map(({width,height})=>[width,height]),[[128,128],[49,21],[33,17]]);
 for(const [item,path,bytes] of [[imported,first,original],[independent,second,different]]){
  assert.equal(item.source.localPath,path);
  assert.deepEqual(await f.call(`${base}/image-import-source/${item.batchId}?itemId=${item.itemId}`),bytes);
 }
});

test('同一工程按原字节和业务状态复用界面，重开能核对单图和多图的各个来源',async t=>{
 const f=await fixture(t,{canvas:true}),first=join(f.root,'官职.png'),alias=join(f.root,'原图副本.png'),claimed=join(f.root,'领取后.png');
 const bytes=solidPng(49,21);
 await Promise.all([first,alias,claimed].map(path=>writeFile(path,bytes)));
 const {structuredContent:{url:canvasUrl}}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const call=async (name,args)=>{
  const result=await f.tool(name,{canvasUrl,...args});
  assert.equal(result.isError,undefined,JSON.stringify(result));
  return result.structuredContent;
 };
 const imported=await call('layerscene_single_image',{action:'import',operationId:randomUUID(),filePath:first,businessState:'可领取'});
 const operationId=randomUUID(),files=[{filePath:alias,businessState:'可领取'},{filePath:claimed,businessState:'已领取'}];
 const prepared=await call('layerscene_batch_images',{action:'prepare',operationId,files});
 assert.deepEqual(prepared.items.map(item=>[item.sourcePath,item.businessState]),[[alias,'可领取'],[claimed,'已领取']]);
 assert.equal((await f.call('/api/projects/'+f.p.id)).pages.length,2);
 const started=await call('layerscene_batch_images',{action:'start',operationId});
 const [firstItem,secondItem]=started.items;
 assert.equal(firstItem.pageId,imported.pageId);
 assert.equal(firstItem.status,'reused');
 assert.equal(secondItem.status,'imported');
 assert.notEqual(secondItem.pageId,imported.pageId);
 assert.deepEqual((await call('layerscene_batch_images',{action:'start',operationId})).items,started.items);
 const retryId=randomUUID();
 const duplicate=await call('layerscene_single_image',{action:'import',operationId:retryId,filePath:alias,businessState:'可领取'});
 assert.equal((await call('layerscene_single_image',{action:'import',operationId:retryId,filePath:alias,businessState:'可领取'})).pageId,duplicate.pageId);
 assert.equal((await f.call('/api/projects/'+f.p.id)).pages.length,3);
 const {structuredContent:{url}}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:imported.pageId});
 const {structuredContent:{page}}=await f.tool('layerscene_canvas_context',{canvasUrl:url});
 assert.equal(page.businessState,'可领取');
 assert.deepEqual(page.sources.map(source=>source.filePath),[first,alias]);
 assert.deepEqual(await f.call(`/api/projects/${f.p.id}/image-import-source/${imported.batchId}?itemId=${imported.itemId}`),bytes);
 const reopened=await openEditorPage({origin:url});t.after(()=>reopened.dispose());
 assert.match(reopened.$('#canvas-materials-business-state').textContent,/可领取/);
 assert.ok([...reopened.$('#canvas-materials-sources').children].some(item=>/原图副本\.png/.test(item.textContent)));
 assert.equal(f.envelopes.length,0);
});

test('可读附件按确认位置保存原字节，其他聊天可核对素材目录和原保存位置',async t=>{
 const f=await fixture(t,{canvas:true}),attachment=join(f.root,'附件.png'),directory=join(f.root,'素材'),nextDirectory=join(f.root,'后续素材');
 const bytes=solidPng(40,31),occupied=solidPng(12,13);
 await Promise.all([mkdir(directory),mkdir(nextDirectory),writeFile(attachment,bytes)]);
 await writeFile(join(directory,'附件.png'),occupied);
 const {structuredContent:target}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const options={action:'import',sourceKind:'attachment',canvasUrl:target.url,filePath:attachment,operationId:randomUUID()};
 const unresolved=await f.tool('layerscene_single_image',options);
 assert.equal(unresolved.isError,true);
 assert.match(unresolved.content[0].text,/素材目录/);
 assert.equal((await f.call('/api/projects/'+f.p.id)).pages.length,1);
 const result=await f.tool('layerscene_single_image',{...options,materialsDirectory:directory});
 assert.equal(result.isError,undefined,JSON.stringify(result));
 const imported=result.structuredContent;
 assert.notEqual(imported.filePath,join(await realpath(directory),'附件.png'));
 assert.equal(imported.source.localPath,imported.filePath);
 assert.deepEqual(await readFile(imported.filePath),bytes);
 assert.deepEqual(await readFile(join(directory,'附件.png')),occupied);
 const followup=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:imported.pageId});
 const context=await f.tool('layerscene_canvas_context',{canvasUrl:followup.structuredContent.url});
 assert.equal(context.structuredContent.materialsDirectory,await realpath(directory));
 assert.equal(context.structuredContent.page.sourcePath,imported.filePath);
 const page=await openEditorPage({origin:followup.structuredContent.url});t.after(()=>page.dispose());
 assert.equal(page.$('#canvas-materials').hidden,false);
 assert.equal(page.$('#canvas-materials-directory').value,await realpath(directory));
 assert.equal(page.$('#canvas-materials-source').textContent,imported.filePath);
 page.$('#canvas-materials-directory').value=nextDirectory;
 await page.click('#canvas-materials-save');
 assert.match(page.$('#canvas-materials-feedback').textContent,/已保存/);
 const after=await f.tool('layerscene_canvas_context',{canvasUrl:followup.structuredContent.url});
 assert.equal(after.structuredContent.materialsDirectory,await realpath(nextDirectory));
 assert.equal(after.structuredContent.page.sourcePath,imported.filePath);
 assert.deepEqual(await readFile(imported.filePath),bytes);
});

test('只查看 PNG 或组件清单时可预览文件并返回原画布，工程页数保持原状',async t=>{
 const f=await fixture(t,{canvas:true}),image=join(f.root,'交付.png'),list=join(f.root,'组件清单.md'),bytes=solidPng(51,25);
 await Promise.all([writeFile(image,bytes),writeFile(list,'# 组件清单\n- 确认按钮')]);
 const {structuredContent:target}=await f.tool('layerscene_open_canvas',{projectId:f.p.id,pageId:f.p.pages[0].id});
 const preview=async filePath=>{
  const result=await f.tool('layerscene_single_image',{action:'preview',canvasUrl:target.url,filePath});
  assert.equal(result.isError,undefined,JSON.stringify(result));
  const page=await openEditorPage({origin:result.structuredContent.url});t.after(()=>page.dispose());
  assert.equal(page.$('#canvas-file-preview').hidden,false);
  assert.equal(result.structuredContent.filePath,filePath);
  return page;
 };
 const picture=await preview(image);
 assert.equal(picture.$('#canvas-file-preview-image').hidden,false);
 const assetUrl=new URL(picture.$('#canvas-file-preview-image').src,picture.location);
 assert.deepEqual(await f.call(assetUrl.pathname),bytes);
 await picture.click('#canvas-file-preview-close');
 assert.equal(picture.$('#canvas-file-preview').hidden,true);
 assert.equal(picture.$('#editor').hidden,false);
 assert.equal(picture.location.searchParams.get('pageId'),f.p.pages[0].id);
 assert.equal(picture.location.searchParams.has('canvasPreview'),false);
 const markdown=await preview(list);
 assert.equal(markdown.$('#canvas-file-preview-text').textContent,'# 组件清单\n- 确认按钮');
 assert.equal((await f.call('/api/projects/'+f.p.id)).pages.length,1);
 assert.equal((await f.call('/api/projects')).length,1);
});

test('仅保存附件供聊天使用时，沿可读原件与确认目录交付文件而不新建工程',async t=>{
 const f=await fixture(t,{canvas:true}),path=join(f.root,'宿主文件.data'),directory=join(f.root,'已确认素材目录'),bytes=solidPng(41,21);
 await Promise.all([writeFile(path,bytes),mkdir(directory)]);
 const args={action:'save-attachment',sourceKind:'attachment',filePath:path,fileName:'聊天原件.png',materialsDirectory:directory};
 const result=await f.tool('layerscene_single_image',args);
 assert.equal(result.isError,undefined,JSON.stringify(result));
 assert.equal(result.structuredContent.status,'saved');
 assert.equal(result.structuredContent.filePath,join(await realpath(directory),'聊天原件.png'));
 assert.deepEqual(await readFile(result.structuredContent.filePath),bytes);
 assert.equal((await f.call('/api/projects')).length,1);
});

test('导入目标、原图或保存遇阻时保留工程，修复后可重试同一导入',async t=>{
 const operationId=randomUUID();let failWrite=false;
 const f=await fixture(t,{canvas:true,projectFileIO:{async writeFile(path,content){
  await writeFile(path,content);
  if(failWrite&&dirname(path)===join(f.root,operationId))throw Object.assign(new Error('模拟保存失败'),{code:'EIO'});
 }}});
 const path=join(f.root,'起步.png'),bytes=solidPng(43,29);
 const {structuredContent:blank}=await f.tool('layerscene_open_canvas');
 const args={action:'import',canvasUrl:blank.url,filePath:path,operationId};
 const ambiguous=await f.tool('layerscene_single_image',args);
 assert.equal(ambiguous.isError,true);
 assert.match(ambiguous.content[0].text,/核对.*工程/);
 const importImage=()=>f.tool('layerscene_single_image',{...args,createProject:true});
 const missing=await importImage();assert.equal(missing.isError,true);assert.match(missing.content[0].text,/无法读取原文件/);
 await writeFile(path,'坏图片');
 const invalid=await importImage();assert.equal(invalid.isError,true);assert.match(invalid.content[0].text,/可解码的 PNG/);
 assert.equal((await f.call('/api/projects')).length,1);
 await writeFile(path,bytes);failWrite=true;
 const failed=await importImage();assert.equal(failed.isError,true);assert.match(failed.content[0].text,/保存失败/);
 assert.equal((await f.call('/api/projects')).length,1);
 assert.deepEqual(await readFile(path),bytes);
 const directory=join(f.root,operationId);
 assert.deepEqual(await readdir(join(directory,'references')),[]);
 assert.deepEqual(await readdir(join(directory,'assets')),[]);
 assert.deepEqual((await readdir(directory)).sort(),['assets','references']);
 failWrite=false;
 const recovered=await importImage();
 assert.equal(recovered.isError,undefined,JSON.stringify(recovered));
 assert.equal(recovered.structuredContent.projectId,operationId);
 const result=await f.call('/api/projects/'+operationId);
 assert.deepEqual(result.pages.map(({width,height})=>[width,height]),[[43,29]]);
});

test('缓存中的画布入口复用运行中的编辑器并按上次显式数据位置冷启动',async t=>{
 const temp=await mkdtemp(join(tmpdir(),'ls-plugin-canvas-cold-'));
 const privateBase=join(temp,'local'),coldPid=join(temp,'cold-pid'),root=join(temp,'existing-projects');
 const privateDirectory=process.platform==='darwin'?join(privateBase,'Library','Application Support','LayerScene'):join(privateBase,'LayerScene');
 const entry=fileURLToPath(new URL('../../src/editor/start.js',import.meta.url));
 let original;
 t.after(async()=>{
  if(original?.exitCode===null&&original.signalCode===null){
   const exited=once(original,'exit');original.kill();await exited;
  }
  const pid=Number(await readFile(coldPid,'utf8').catch(()=>0));
  if(pid>0)try{process.kill(pid);}catch(error){if(error.code!=='ESRCH')throw error;}
  await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:100});
 });
 await mkdir(root);
 const service=new ProjectService(root);
 const project=await service.create({name:'原位置中的工程',width:160,height:120});
 await service.addText(project.id,{content:'原位置中的已保存文字'});
 await service.save(project.id);

 const reservation=await startTestServer(()=>createServer());
 await new Promise(resolve=>reservation.server.close(resolve));
 const {origin}=reservation,port=new URL(origin).port;
 const env={...process.env,LOCALAPPDATA:privateBase,XDG_DATA_HOME:privateBase,HOME:privateBase,LAYERSCENE_EDITOR_PORT:port,LAYERSCENE_EDITOR_ROOT:root};
 original=spawn(process.execPath,[entry],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let output='';
 for(const stream of [original.stdout,original.stderr])stream.on('data',chunk=>output+=chunk);
 for(let attempt=0;attempt<100&&!output.includes('LayerScene 编辑器');attempt++)await delay(30);
 assert.match(output,/LayerScene 编辑器/);

 const copiedPlugin=join(temp,'cached-plugin'),scopePath=join(temp,'scope.json'),hook=join(temp,'cold-observer.mjs');
 await cp(new URL('../../plugins/layerscene/',import.meta.url),copiedPlugin,{recursive:true});
 await writeFile(scopePath,JSON.stringify({origin,mode:'canvas'}));
 const code=`import {writeFileSync} from 'node:fs';import {resolve} from 'node:path';if(process.argv[1]&&resolve(process.argv[1])===${JSON.stringify(entry)})writeFileSync(${JSON.stringify(coldPid)},String(process.pid));`;
 await writeFile(hook,code);
 const client=plugin(t,scopePath,{canvas:true,script:join(copiedPlugin,'server.mjs'),timeoutMs:16000,env:{...env,LAYERSCENE_EDITOR_ROOT:'',NODE_OPTIONS:`--import=${pathToFileURL(hook).href}`}});
 const warm=await client.tool('layerscene_open_canvas');
 assert.equal(warm.isError,undefined,JSON.stringify(warm));
 await assert.rejects(readFile(coldPid),{code:'ENOENT'});
 const originalExit=once(original,'exit');original.kill();await originalExit;

 const occupied=createServer((_request,response)=>{response.writeHead(503);response.end();});
 await new Promise((resolve,reject)=>{occupied.once('error',reject);occupied.listen(Number(port),'127.0.0.1',resolve);});
 try{
  const rejected=await client.tool('layerscene_open_canvas');
  assert.equal(rejected.isError,true);
  assert.match(rejected.content[0].text,/未提供叠境画布入口（HTTP 503）/);
  await assert.rejects(readFile(coldPid),{code:'ENOENT'});
 }finally{await new Promise(resolve=>occupied.close(resolve));}

 const cold=await client.tool('layerscene_open_canvas',{projectId:project.id,pageId:project.pages[0].id});
 assert.equal(cold.isError,undefined,JSON.stringify(cold));
 assert.ok(Number(await readFile(coldPid,'utf8'))>0);
 const page=await fetch(cold.structuredContent.url);
 const token=(await page.text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const reopened=await fetch(origin+'/api/projects/'+project.id+'/open',{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:'{"onlyIfClosed":true}'});
 assert.equal(reopened.ok,true,await reopened.clone().text());
 const saved=await reopened.json();
 assert.equal(saved.pages[0].instances[0].content,'原位置中的已保存文字');
 assert.equal((await fetch(origin+'/api/data-location',{headers:{'x-layerscene-token':token}}).then(response=>response.json())).currentDirectory,root);
 assert.equal((await readFile(join(privateDirectory,`editor-launch-${port}.json`),'utf8').then(JSON.parse)).dataRoot,root);
});

test('文字面板只在明确许可的组件制作范围开放提交',async t=>{
 const writable=await fixture(t),readonly=await fixture(t,{allowSubmit:false}),design=await fixture(t,{role:'interface-design'});
 assert.equal((await writable.tool('layerscene_read_target')).structuredContent.textSubmissionAllowed,true);
 for(const f of [readonly,design]){
  assert.equal((await f.tool('layerscene_read_target')).structuredContent.textSubmissionAllowed,false);
  const blocked=await f.tool('layerscene_submit_text_edit',{requestId:'scope-readonly',text:'改成接入成功'});
  assert.equal(blocked.isError,true);assert.equal(f.envelopes.length,0);
 }
});

test('已有素材入口只展示指定页面、同一主聊天的双职责及两件冻结版本和三条普通文字',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-existing-assets-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const projectId='scoped-project',pageId='reward-page',targetThreadId='main-thread',listDigest='d'.repeat(64);
 const bindings={planning:'planning-binding',editing:'editing-binding'};
 const member=(componentId,sha256)=>({componentId,sourceComponentId:'source-'+componentId,versionId:'version-'+componentId,sha256:sha256.repeat(64),assessment:'用户核对原版造型、用途、内容、色彩、材质及状态'});
 const members=[member('C01','1'),member('C02','2')],texts=['领取奖励','金币 +100','确认'];
 const textRoles=['ordinary','value','ordinary'];
 const reference={id:'reward-reference',sha256:'a'.repeat(64)};
 const placement=(x,y,width,height)=>({x,y,width,height,rotation:0});
 const layout={width:640,height:480,
  retained:[{instanceId:'base',versionId:'version-base',sha256:'3'.repeat(64),placement:placement(0,0,640,480),z:0},{instanceId:'overlay',versionId:'version-overlay',sha256:'4'.repeat(64),placement:placement(0,0,640,480),z:1}],
  images:[{componentId:'C01',placement:placement(120,80,400,300),z:2},{componentId:'C02',placement:placement(220,276,200,56),z:3}],
  texts:texts.map((content,textIndex)=>({textIndex,role:textRoles[textIndex],placement:placement(160,110+80*textIndex,320,40),z:4+textIndex,style:{fontFamily:'Microsoft YaHei',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2}}))};
 const productionReview={coverage:'full',preservedLayerIds:['base','overlay'],preservation:{layout:'保留原布局',text:'独立普通文字',values:'保持数值',overlay:'保留独立蒙层',artwork:'只复用两件 PNG',changeArea:'仅在弹窗内装配'},textDependencies:texts.map((content,textIndex)=>({textIndex,content,kind:'component',componentId:textIndex===2?'C02':'C01'}))};
 const scope={mode:'existing-assets',projectId,pageId,targetThreadId,allowSubmit:true,allowProjectBackup:true,workflow:{operationId:'reward-reuse-01',bindings,listDigest,reference,members,layout,designInstructions:'核对奖励弹窗的原布局、层次和可读性。',productionReview}};
 const page={id:pageId,name:'奖励确认弹窗',width:640,height:480,instances:layout.retained.map(({instanceId,versionId,placement},i)=>({id:instanceId,versionId,name:i===0?'独立底图':'独立蒙层',type:'image',...placement}))};
 const draft={digest:listDigest,basis:{pageId,visualBasis:{referenceId:reference.id}},rows:[{id:'C01',name:'弹窗底板'},{id:'C02',name:'按钮底板'}],ordinaryTexts:texts.map((content,i)=>({content,classification:i===1?'variable':'fixed'}))};
 const codexProject={host:'local',projectId:'codex-project'};
 const conversation={codexProject,...Object.fromEntries(Object.entries(bindings).map(([role,id])=>[role,{current:{id,role,host:codexProject.host,projectId:codexProject.projectId,threadId:targetThreadId}}]))};
 const project={id:projectId,name:'奖励页验收',revision:11,pages:[page,{id:'other-page',name:'范围外页面'}],versions:[...members.map(m=>({id:m.versionId,sha256:m.sha256,componentId:m.sourceComponentId})),...layout.retained.map(m=>({id:m.versionId,sha256:m.sha256}))],referencePlanning:{versions:[draft],references:[reference]},sceneAssembly:{batches:[]}};
 const base='/api/projects/'+projectId,requests=[],draftId='reward-reuse-01-design';
 let savedDesign,dispatches=0,dropResponse=false,assembly,assemblyStarts=0,interruptStart=true,productionRequestStatus='queued',saved=0,reopened=0,manifest,exportScope,selectedDraft=draft;
 const exportId='00000000-0000-0000-0000-000000000053';
 const frozenScope={operationId:scope.workflow.operationId,listDigest,reference,members:members.map(({assessment,...m})=>m),layout,texts:draft.ordinaryTexts};
 const expectedBinding={targetThreadId,...bindings};
 const originalDesign={requestId:'suite-original',status:'queued',targetThreadId,context:{projectId,pageId,phase:'design-advice',maxCalls:0,productionAuthorized:false,existingAssets:frozenScope,expectedBinding},conversation:{role:'planning',bindingGeneration:bindings.planning}};
 const running=await startTestServer(()=>createServer(async(req,res)=>{
  requests.push([req.method,req.url]);
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<meta name="editor-token" content="controlled-token">');}
  res.setHeader('content-type','application/json');
  if(req.url===base)return res.end(JSON.stringify(project));
  if(req.url===base+'/existing-assets-draft/'+pageId)return res.end(JSON.stringify({revision:project.revision,draft:selectedDraft}));
  if(req.url===base+'/conversations?pageId='+pageId)return res.end(JSON.stringify(conversation));
  const post=async()=>{let json='';for await(const chunk of req)json+=chunk;return JSON.parse(json);};
  const pending=base+'/pending-drafts';
  if(req.method==='GET'&&req.url===pending+'/'+draftId&&savedDesign)return res.end(JSON.stringify({draft:savedDesign,request:savedDesign.requestId?{requests:[originalDesign]}:null}));
  if(req.method==='POST'&&req.url===pending){
   const input=await post();
   savedDesign={...input,projectId,stage:'waiting',revision:1};
   return res.end(JSON.stringify({draft:savedDesign}));
  }
  if(req.method==='POST'&&req.url===pending+'/'+draftId+'/review'){
   assert.deepEqual(await post(),{confirmed:true});
   savedDesign={...savedDesign,stage:'ready',revision:2};
   return res.end(JSON.stringify({draft:savedDesign,canStart:true}));
  }
  if(req.method==='POST'&&req.url===pending+'/'+draftId+'/submit'){
   assert.deepEqual(await post(),{confirmed:true,revision:2});
   dispatches++;
   savedDesign={...savedDesign,stage:'submitted',requestId:'submission-intent',requestRefs:[{namespace:'suite',requestId:originalDesign.requestId}]};
   if(dropResponse)return res.destroy();
   return res.end(JSON.stringify({draft:savedDesign,result:{request:originalDesign}}));
  }
  if(req.method==='POST'&&req.url===base+'/assembly-batches'){
   const input=await post();
   assert.equal(input.pageId,pageId);assert.equal(input.listDigest,listDigest);
   assert.deepEqual(input.confirmation,{productionReview,expectedBinding,maxNewCalls:0,frozenLayout:layout,existingAssets:frozenScope});
   assert.deepEqual(input.members,members.map(({sha256,...item})=>({kind:'qualified-version',...item})));
   const batch={id:'original-batch',operationId:input.operationId,pageId,listDigest,source:reference,input,members:input.members.map((m,i)=>({...m,source:{sha256:members[i].sha256}})),confirmation:input.confirmation};
   project.sceneAssembly.batches.push(batch);
   assembly={batchId:batch.id,pageId,status:'partial',members:batch.members.map(m=>({...m,production:'qualified',status:'pending_placement'})),texts:texts.map(content=>({content,status:'pending'})),layout:{status:'pending'},closeout:{batchId:batch.id,requestId:null,status:'not_started'}};
   return res.end(JSON.stringify(batch));
  }
  if(req.method==='POST'&&req.url===base+'/advance-assembly'){
   assert.deepEqual(await post(),{batchId:assembly.batchId,onlyIfUnstarted:true});
   assemblyStarts++;
   project.sceneAssembly.batches[0].enabled=true;
   if(interruptStart){interruptStart=false;return res.destroy();}
   project.sceneAssembly.batches[0].closeout={requests:[{requestId:'original-closeout',status:'queued',batchId:assembly.batchId,targetThreadId}]};
   assembly.closeout={...assembly.closeout,requestId:'original-closeout',status:'queued'};
   return res.end(JSON.stringify(assembly));
  }
  if(req.method==='GET'&&req.url===base+'/assembly-state/original-batch'&&assembly)return res.end(JSON.stringify(assembly));
  if(req.url==='/api/component-codex/binding')return res.end(JSON.stringify({sessionToken:'controlled-component-session'}));
  if(req.url==='/api/component-codex/requests/original-closeout'){
   assert.equal(req.headers['x-layerscene-session'],'controlled-component-session');
   return res.end(JSON.stringify({requestId:'original-closeout',status:productionRequestStatus,targetThreadId,context:{kind:'page-closeout',projectId,pageId,batchId:assembly.batchId},conversation:{role:'editing',bindingGeneration:bindings.editing}}));
  }
  if(req.method==='POST'&&req.url===base+'/save'){assert.deepEqual(await post(),{expectedRevision:project.revision});saved++;return res.end(JSON.stringify(project));}
  if(req.method==='POST'&&req.url===base+'/open'){reopened++;return res.end(JSON.stringify(project));}
  if(req.method==='POST'&&req.url===base+'/prepare-export'){
   const input=await post();
   exportScope=input.existingAssets;
   assert.equal(exportScope.operationId,scope.workflow.operationId);assert.equal(exportScope.batchId,'original-batch');
   assert.equal(input.pageId,pageId);assert.equal(input.revision,project.revision);
   const layers=page.instances.map((l,z)=>({...l,z,effectiveVisible:true}));
   const assets=[...layout.retained,...members].map(m=>({versionId:m.versionId,sha256:m.sha256,png:'AAAA'}));
   return res.end(JSON.stringify({id:exportId,projectId,pageId,revision:project.revision,listDigest,existingAssets:exportScope,layout:{width:640,height:480,layers,pageDigest:createHash('sha256').update(JSON.stringify(page)).digest('hex')},assets,quality:{status:'unreviewed',issues:[]}}));
  }
  if(req.method==='POST'&&req.url===base+'/finish-export'){
   const input=await post();
   assert.equal(input.exportId,exportId);assert.equal(input.includeProjectBackup,true);assert.equal(input.png,'AAAA');
   const files=['preview.png','layout.json','project.layerscene.json','manifest.json','components.md',...project.versions.map(v=>'assets/'+v.id+'.png')];
   manifest={exportId,projectId,pageId,listDigest,revision:project.revision,quality:{status:'unreviewed',issues:[]},projectBackup:{archiveId:'archive-frozen'},files:files.filter(p=>p!=='manifest.json').map(path=>({path}))};
   return res.end(JSON.stringify({id:exportId,pageId,revision:project.revision,files,quality:manifest.quality,directory:'受控交付目录'}));
  }
  if(req.method==='GET'&&(req.url.startsWith(base+'/existing-assets-exports?')||req.url.startsWith(base+'/existing-assets-exports/'+exportId+'?'))){
   if(!exportScope)return res.end(JSON.stringify({status:'not_started'}));
   if(!manifest)return res.end(JSON.stringify({status:'prepared',id:exportId,pageId,revision:project.revision}));
   return res.end(JSON.stringify({status:'finished',id:exportId,pageId,revision:project.revision,listDigest,pageDigest:'b'.repeat(64),existingAssets:exportScope,quality:manifest.quality.status,directory:'受控交付目录',files:[...manifest.files.map(f=>f.path),'manifest.json']}));
  }
  res.statusCode=404;res.end('{}');
 }));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify({...scope,origin:running.origin}));const f=plugin(t,scopePath);
 const list=await f.rpc('tools/list');
 assert.equal(list.result.tools[0].name,'layerscene_read_workflow');
 assert.equal(list.result.tools.some(tool=>tool.name==='layerscene_open_canvas'),false);
 for(const name of ['layerscene_check_update','layerscene_prepare_update','layerscene_apply_update','layerscene_update_status']){
  assert.ok(!list.result.tools.some(tool=>tool.name===name));
  assert.equal((await f.tool(name)).isError,true);
 }
 assert.equal((await f.tool('layerscene_open_canvas')).isError,true);
 const readonlyScopePath=join(root,'readonly-scope.json');
 await writeFile(readonlyScopePath,JSON.stringify({...scope,origin:running.origin,allowSubmit:false,allowProjectBackup:false}));
 const readonly=plugin(t,readonlyScopePath),readonlyTools=await readonly.rpc('tools/list');
 assert.deepEqual(readonlyTools.result.tools.map(tool=>tool.name),['layerscene_read_workflow','layerscene_open_workflow']);
 assert.equal((await readonly.tool('layerscene_start_assembly',{confirmed:true})).isError,true);
 assert.equal((await readonly.tool('layerscene_prepare_delivery')).isError,true);
 const result=await f.tool('layerscene_read_workflow');
 assert.equal(result.isError,undefined,JSON.stringify(result));
 assert.equal(result.structuredContent.page.name,page.name);
 assert.equal(result.structuredContent.hostIdentity,'unverified');
 assert.equal(result.structuredContent.workflowSubmissionAllowed,true);
 assert.deepEqual(result.structuredContent.bindings,bindings);
 assert.deepEqual(result.structuredContent.members.map(m=>[m.componentId,m.versionId,m.sha256]),members.map(m=>[m.componentId,m.versionId,m.sha256]));
 assert.deepEqual(result.structuredContent.texts.map(t=>t.content),texts);
 assert.deepEqual(result.structuredContent.layout,layout);
 assert.equal(result.structuredContent.maxCalls,0);
 assert.doesNotMatch(JSON.stringify(result),/范围外页面|controlled-token/);
 assert.ok(requests.every(([method])=>method==='GET'));
 const crossScope=await f.tool('layerscene_read_workflow',{pageId:'other-page'});
 assert.equal(crossScope.isError,true);
 selectedDraft={...draft,digest:'e'.repeat(64)};
 assert.equal((await f.tool('layerscene_start_design',{confirmed:true})).isError,true);
 assert.equal(savedDesign,undefined,'历史清单仍存在时也不登记过期冻结草稿');
 selectedDraft=draft;
 conversation.editing.current.threadId='other-thread';
 const changed=await f.tool('layerscene_read_workflow');
 assert.equal(changed.structuredContent.workflowSubmissionAllowed,false);
 assert.doesNotMatch(JSON.stringify(changed),/other-thread/);
 assert.equal((await f.tool('layerscene_start_design',{confirmed:true})).isError,true);
 assert.equal(dispatches,0);
 conversation.editing.current.threadId=targetThreadId;
 assert.equal((await f.tool('layerscene_start_design',{})).isError,true);
 assert.equal((await f.tool('layerscene_start_design',{confirmed:true,maxCalls:1})).isError,true);
 dropResponse=true;
 assert.equal((await f.tool('layerscene_start_design',{confirmed:true})).isError,true);
 assert.equal(dispatches,1);
 assert.equal(savedDesign.role,'planning');
 assert.deepEqual(savedDesign.operation,{path:base+'/suite-request',input:{phase:'design-advice',pageId,instructions:scope.workflow.designInstructions,expectedBinding,existingAssets:frozenScope}});
 const read=await f.tool('layerscene_read_workflow');
 assert.deepEqual(read.structuredContent.design,{draftId,status:'queued',requestId:originalDesign.requestId});
 const repeated=await f.tool('layerscene_start_design',{confirmed:true});
 assert.deepEqual(repeated.structuredContent.design,read.structuredContent.design);
 assert.equal(dispatches,1,'查询及重复启动均保留原派发');
 assert.equal((await f.tool('layerscene_start_assembly',{confirmed:true})).isError,true);
 assert.equal(assemblyStarts,0);
 originalDesign.status='completed';originalDesign.application={status:'applied',advice:'冻结设计建议',outside:{secret:'无关内容'}};
 const completed=await f.tool('layerscene_read_workflow');
 assert.equal(completed.structuredContent.design.advice,'冻结设计建议');
 assert.doesNotMatch(JSON.stringify(completed),/无关内容/);
 const interrupted=await f.tool('layerscene_start_assembly',{confirmed:true});
 assert.equal(interrupted.isError,true);
 const unstarted=await f.tool('layerscene_read_workflow');
 assert.equal(unstarted.structuredContent.production.status,'ready_to_start');
 const assembling=await f.tool('layerscene_start_assembly',{confirmed:true});
 assert.equal(assembling.isError,undefined,JSON.stringify(assembling));
 assert.equal(assembling.structuredContent.production.closeout.requestId,'original-closeout');
 assert.equal(assembling.structuredContent.production.closeout.status,'queued');
 assert.equal(assembling.structuredContent.production.members.length,2);
 assert.equal((await f.tool('layerscene_start_assembly',{confirmed:true})).structuredContent.production.batchId,'original-batch');
 assert.equal(assemblyStarts,2);
 assert.equal(project.sceneAssembly.batches.length,1);
 assert.equal((await f.tool('layerscene_prepare_delivery')).isError,true,'原任务等待时不能导出完整交付');
 productionRequestStatus='completed';assembly.status='complete';assembly.layout.status='pass';assembly.closeout.status='complete';
 for(const [i,item] of layout.images.entries()){
  const id='assembled-'+item.componentId;
  page.instances.push({id,type:'image',versionId:members[i].versionId,...item.placement});
  Object.assign(assembly.members[i],{status:'placed',instanceId:id});
 }
 for(const [i,item] of layout.texts.entries()){
  const id='assembled-text-'+i;
  page.instances.push({id,type:'text',content:texts[i],role:item.role,style:item.style,...item.placement});
  Object.assign(assembly.texts[i],{status:'placed',instanceId:id});
 }
 const amount=page.instances.find(l=>l.content==='金币 +100');
 amount.role='ordinary';
 assert.equal((await f.tool('layerscene_read_workflow')).structuredContent.layoutVerified,false);
 assert.equal((await f.tool('layerscene_prepare_delivery')).isError,true);
 amount.role='value';
 amount.clip={x:0,y:0,width:10,height:10};
 assert.equal((await f.tool('layerscene_prepare_delivery')).isError,true);
 delete amount.clip;
 const save=await f.tool('layerscene_save_workflow',{confirmed:true});
 assert.equal(save.isError,undefined,JSON.stringify(save));
 assert.equal(save.structuredContent.layoutVerified,true);
 assert.equal(saved,1);assert.equal(reopened,0);
 const prepared=await f.tool('layerscene_prepare_delivery');
 assert.equal(prepared.isError,undefined,JSON.stringify(prepared));
 assert.equal(prepared.structuredContent.exportId,exportId);
 assert.doesNotMatch(JSON.stringify(prepared),/AAAA/);
 const forbidden=await f.tool('layerscene_delivery_asset',{exportId,versionId:'outside-scope',offset:0});assert.equal(forbidden.isError,true);
 const asset=await f.tool('layerscene_delivery_asset',{exportId,versionId:members[0].versionId,offset:0});
 assert.equal(asset.structuredContent.part,'AAAA');
 assert.doesNotMatch(JSON.stringify(asset.content),/AAAA/);
 assert.equal((await f.tool('layerscene_delivery_preview',{exportId,offset:0,part:'AAAA'})).isError,undefined);
 const fonts=page.instances.filter(l=>l.type==='text').map(l=>({instanceId:l.id,fontFamily:l.style.fontFamily,available:true}));
 const delivery=await f.tool('layerscene_finish_delivery',{exportId,fonts,confirmed:true});
 assert.equal(delivery.isError,undefined,JSON.stringify(delivery));
 assert.equal(delivery.structuredContent.files.some(f=>f.name==='project.layerscene.json'),true);
 const recovered=await f.tool('layerscene_delivery_state',{exportId});
 assert.equal(recovered.structuredContent.exportId,exportId);
 assert.equal(recovered.structuredContent.files.length,delivery.structuredContent.files.length);
});

test('MCP 提交原文字请求，重复操作与未知查询不重发，认证迟到回传可在本地采用并保存重开',async t=>{
 const f=await fixture(t),input={requestId:'plugin-edit-1',text:'把原始文字改为接入成功'};
 const queued=await f.tool('layerscene_submit_text_edit',input);assert.equal(queued.structuredContent.requestId,input.requestId);assert.equal(queued.structuredContent.targetThreadId,f.scope.targetThreadId);
 await f.tool('layerscene_submit_text_edit',input);assert.equal(f.envelopes.length,1);
 const wrong=await f.tool('layerscene_submit_text_edit',{...input,text:'另一项要求'});assert.equal(wrong.isError,true);assert.equal(f.envelopes.length,1);
 await new Promise(r=>setTimeout(r,100));assert.equal((await f.tool('layerscene_request_state',{requestId:input.requestId})).structuredContent.status,'unknown');assert.equal(f.envelopes.length,1);
 const e=f.envelopes[0],response=await fetch(e.callback.url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+e.callback.token},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'已完成文字候选',source:{host:'controlled-host',interface:'controlled callback',responseId:'controlled-response'},result:{projectId:e.context.projectId,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'接入成功'}}]}})});assert.equal(response.status,200);
 const completed=await f.tool('layerscene_request_state',{requestId:input.requestId});assert.equal(completed.structuredContent.status,'completed');assert.equal(completed.structuredContent.application.status,'candidate');assert.equal((await f.call(`/api/projects/${f.p.id}`)).pages[0].instances[0].content,'原始文字');
 assert.equal(completed.structuredContent.currentCandidate.status,'candidate');
 assert.equal(JSON.stringify(completed).includes(e.callback.token),false);
 const requestBefore=(await f.call(`/api/projects/${f.p.id}`)).instanceEditing.requests;
 await f.call(`/api/projects/${f.p.id}/adopt-candidate`,{candidateId:completed.structuredContent.application.candidateId});await f.call(`/api/projects/${f.p.id}/save`,{});const reopened=await f.call(`/api/projects/${f.p.id}/open`,{});assert.equal(reopened.pages[0].instances[0].content,'接入成功');assert.deepEqual(reopened.pages[0].instances[0].style,f.p.pages[0].instances[0].style);assert.equal(f.envelopes.length,1);
 const adopted=await f.tool('layerscene_request_state',{requestId:input.requestId});
 assert.deepEqual(adopted.structuredContent.currentCandidate,{candidateId:completed.structuredContent.application.candidateId,status:'adopted',adoptedAt:reopened.instanceEditing.candidates[0].adoptedAt,revision:reopened.revision});
 for(const key of ['status','response','source','application'])assert.deepEqual(adopted.structuredContent[key],completed.structuredContent[key]);
 assert.deepEqual(reopened.instanceEditing.requests,requestBefore);assert.equal(reopened.instanceEditing.requests.length,1);
 assert.equal(f.envelopes.length,1);
});

test('正式设计请求在原双职责绑定不可用时拒绝派发且不登记业务请求',async t=>{
 const f=await fixture(t);
 const path=`/api/projects/${f.p.id}/suite-request`;
 const result=await f.call(path,{phase:'design-advice',pageId:f.scope.pageId,instructions:'只核对既有布局',expectedBinding:{targetThreadId:f.scope.targetThreadId,planning:'frozen-planning',editing:'frozen-editing'}});
 assert.match(result.error??'',/主聊天.*绑定/);
 assert.equal((await f.call(`/api/projects/${f.p.id}`)).suitePlanning?.requests?.length??0,0);
 assert.deepEqual(f.envelopes,[]);
});

async function existingAssetsPreview(t,root,panel,workflow,delivery,run){
 const browser=await openIsolatedEdge(t,root);
 if(!browser)return;
 try{
  const chunks=[];
  for(const {versionId,length} of delivery.assets){
   let offset=0;
   while(offset<length){
    const part=await run('layerscene_delivery_asset',{exportId:delivery.exportId,versionId,offset});
    chunks.push(part);offset+=part.part.length;
   }
  }
  await browser.evaluate(`{
   const frame=document.createElement('iframe'),delivery=${JSON.stringify(delivery)},chunks=${JSON.stringify(chunks)};
   window.panelNode=id=>frame.contentDocument.getElementById(id);
   window.onmessage=({data:{id,method,params},source})=>{
    if(method==='ui/initialize')source.postMessage({id,result:{}},'*');
    if(method==='ui/notifications/initialized')source.postMessage({method:'ui/notifications/tool-result',params:{structuredContent:${JSON.stringify(workflow)}}},'*');
    if(method==='tools/call'){
     const {name,arguments:args}=params;
     const structuredContent=name==='layerscene_prepare_delivery'?delivery:name==='layerscene_delivery_asset'?
      chunks.find(chunk=>chunk.versionId===args.versionId&&chunk.offset===args.offset):null;
     source.postMessage({id,result:{structuredContent}},'*');
    }
   };
   frame.srcdoc=${JSON.stringify(panel)};document.body.append(frame);
  }`);
  await browser.wait("panelNode('workflow-preview-button')?.disabled===false");
  await browser.evaluate("panelNode('workflow-preview-button').click()");
  await browser.wait("!panelNode('workflow-finish').disabled||panelNode('workflow-delivery').textContent.includes('待核对')");
  assert.match(await browser.evaluate("panelNode('workflow-delivery').textContent"),/预览已就绪/);
  const preview=await browser.evaluate(`(async()=>{
   const img=panelNode('workflow-preview');await img.decode();
   const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
   const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
   // 四层底图只含蓝色图案，三处白色字形应各自落在原文字框内。
   const ink=[110,190,270].map(y=>ctx.getImageData(160,y,320,40).data.some((v,i)=>i%4===0&&v>200));
   return {size:[canvas.width,canvas.height],ink,src:img.src};
  })()`);
  assert.deepEqual(preview.size,[640,480]);
  assert.deepEqual(preview.ink,[true,true,true]);
  return Buffer.from(preview.src.split(',')[1],'base64');
 }finally{await browser.close();}
}

test('正式工程服务将两件已有 PNG 和三条文字经原主聊天职责回流、装配、审核并正式交付',async t=>{
 const f=await formalStyleFixture(t),{id,root,reference}=f,planning=createReferencePlanning(f.service);
 let service=f.service;
 const rows=[{id:'C01',name:'弹窗底板',description:'完整底板，排除普通文字“领取奖励”“金币 +100”与“确认”',outputType:'透明PNG',englishName:'panel'},{id:'C02',name:'按钮底板',description:'完整按钮底板，排除普通文字“确认”',outputType:'透明PNG',englishName:'button'}];
 const texts=['领取奖励','金币 +100','确认'],ordinaryTexts=texts.map((content,i)=>({content,classification:i===1?'variable':'fixed',owner:'独立文字层'}));
 async function makePage(name){
  const result=await service.createPage(id,{operationId:randomUUID(),name,width:640,height:480});
  return result.pages.at(-1).id;
 }
 async function recordAnalysis(pageId,selected,ordinary){
  const {context}=await planning.hooks.prepareRequest({requestId:randomUUID(),text:'查看受控源图',context:{projectId:id,pageId,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}});
  const response=await planning.hooks.completeRequest({context},{result:{projectId:id,pageId,inputDigest:context.inputDigest,rows:selected,ordinaryTexts:ordinary,artworkTexts:[],completions:[],ambiguities:[]}});
  assert.equal(response.status,'applied',JSON.stringify(response));
  return response.project.referencePlanning.versions.at(-1);
 }
 const originalSource=await makePage('既有第二件的来源页'),originalDraft=await recordAnalysis(originalSource,[{...rows[1],id:'C01'}],[]);
 await planning.approve(id,{digest:originalDraft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格即停',actor:'user',purpose:'production'});
 const generation=createComponentGeneration(service,{adapter:f.adapter}),approval=planning.state(id).approvals.at(-1);
 const initial={requestId:'second-original-fixture',text:'受控既有素材',context:{projectId:id,pageId:originalSource,approvalId:approval.id,componentId:'C01',maxCalls:1}};
 const initialRecord={...initial,...await generation.hooks.prepareRequest(initial)};
 const second=await generation.hooks.completeRequest(initialRecord,{result:{taskId:initialRecord.context.id}});
 assert.ok(second.binding?.versionId,JSON.stringify(second));
 const pageId=await makePage('奖励确认弹窗'),draft=await recordAnalysis(pageId,rows,ordinaryTexts);
 const box=(x,y,width,height)=>({x,y,width,height,rotation:0});
 const retained=[];
 for(const [z,name] of ['独立底图','独立蒙层'].entries()){
  const result=await service.importPng(id,{name,bytes:f.png,pageId}),layer=result.pages.find(p=>p.id===pageId).instances.at(-1),version=result.versions.find(v=>v.id===layer.versionId),placement=box(0,0,640,480);
  await service.transform(id,layer.id,placement,pageId);
  retained.push({instanceId:layer.id,versionId:version.id,sha256:version.sha256,placement,z});
 }
 const codexProjectId='controlled-existing-project',targetThreadId=randomUUID();
 await service.selectCodexProject(id,{host:'local',projectId:codexProjectId,name:'受控插件宿主',actor:'user'});
 const bindings={};
 for(const role of ['planning','editing']){
  const operationId='bind-fixture-'+role,binding={host:'local',projectId:codexProjectId,threadId:targetThreadId,title:'同一工程主聊天'};
  const proof={protocol:'current-session-open-v1',workspaceId:id,role,operationId,host:binding.host,projectId:binding.projectId,threadId:binding.threadId,digest:'a'.repeat(64)};
  const state=await service.bindConversation(id,{role,operationId,actor:'user',evidence:'受控原主聊天绑定',binding},{currentSession:proof,reverifyCurrentSession:async()=>proof});
  bindings[role]=state[role].current.id;
 }
 const envelopes=[],hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 async function startEditor(current){
  const running=await startTestServer(()=>createEditorServer({root,service:current,codex:{
  async verifyHostAccess({binding,manifest}){return {status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:await Promise.all(manifest.files.map(async file=>({path:file.path,sha256:hash(await readFile(file.path)),readable:true})))};},
  async verifyAvailability({binding,connectionGeneration}){return {...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()};},
  async checkCapabilities({requirements}){assert.equal(requirements.includes('imageGeneration'),false);return Object.fromEntries(requirements.map(k=>[k,{status:'verified'}]));},
  transport:{async submit(envelope){envelopes.push(envelope);return {receipt:'受控主聊天收件'};}}
 }}));
  t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
  return running;
 }
 let running=await startEditor(service);
 const members=[f.binding,second.binding].map((binding,index)=>({componentId:rows[index].id,sourceComponentId:binding.componentId,versionId:binding.versionId,sha256:reference.sha256,assessment:'原合格版本适用已冻结造型、用途、边界、色彩、材质和状态'}));
 const layout={width:640,height:480,retained,images:[{componentId:'C01',placement:box(120,80,400,300),z:2},{componentId:'C02',placement:box(220,276,200,56),z:3}],texts:texts.map((content,textIndex)=>({textIndex,role:textIndex===1?'value':'ordinary',z:4+textIndex,placement:box(160,110+80*textIndex,320,40),style:{fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2}}))};
 const review=fixtureProductionReview(draft,{preservedLayerIds:retained.map(m=>m.instanceId)});
 review.textDependencies[2].componentId='C02';
 const scope={origin:running.origin,mode:'existing-assets',projectId:id,pageId,targetThreadId,allowSubmit:true,allowProjectBackup:true,workflow:{operationId:'real-service-existing-assets',bindings,listDigest:draft.digest,reference:{id:reference.id,sha256:reference.sha256},members,layout,designInstructions:'只核对受控奖励弹窗文字与图层布局。',productionReview:review}};
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify(scope));let p=plugin(t,scopePath,{timeoutMs:12000});
 const run=async(name,args={})=>{const value=await p.tool(name,args);assert.equal(value.isError,undefined,JSON.stringify(value));return value.structuredContent;};
 async function envelopeAt(index){
  for(let n=0;n<100&&!envelopes[index];n++)await new Promise(r=>setTimeout(r,20));
  assert.ok(envelopes[index],JSON.stringify(await run('layerscene_read_workflow')));
  return envelopes[index];
 }
 async function callback(envelope,result){
  const {requestId,callback}=envelope;
  const response=await fetch(callback.url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+callback.token},body:JSON.stringify({requestId,targetThreadId,status:'completed',response:'实际验证受控回流',source:{host:'local',interface:'受控工程主聊天',responseId:requestId},result})});
  return {status:response.status,value:await response.json()};
 }
 const before=service.current(id).componentGeneration.tasks.length;
 const uri='ui://layerscene/existing-assets-v1.html';
 const resource=await p.rpc('resources/read',{uri});
 const workflowPanel=resource.result.contents[0].text;
 assert.ok(workflowPanel.includes('const workflowMode=true;'));
 assert.ok(workflowPanel.includes('function renderPagePreview('),'当前编辑器的正式整屏渲染器应随插件面板加载');
 const previewCode=workflowPanel.slice(workflowPanel.indexOf('function clipSector('),workflowPanel.indexOf('async function pagePreviewSource('));
 const renderPanelSvg=vm.runInNewContext(previewCode+'\npagePreviewSvg');
 const frame={x:0,y:0,width:64,height:64};
 const {svg}=renderPanelSvg({layout:{...frame,layers:[{...frame,type:'image',versionId:'icon',effectiveVisible:true,
  progress:{sector:true,fullFrame:frame,value:0.25}}]},assets:[{versionId:'icon',png:'AQ=='}]});
 assert.match(svg,/clip-path:polygon\(/);
 assert.doesNotThrow(()=>new vm.Script(workflowPanel.match(/<script>([\s\S]*?)<\/script>/)[1]));
 const renderSources=new Map(await Promise.all(['text-renderer.js','export-panel.js'].map(async file=>[
  '/'+file,await readFile(new URL('../../public/editor/'+file,import.meta.url),'utf8'),
 ])));
 const differentRenderer=await startTestServer(()=>createServer((request,response)=>{
  const source=renderSources.get(request.url);
  if(!source){response.writeHead(404).end();return;}
  response.end(source+(request.url==='/text-renderer.js'?'\n// 用于测试的不同版本\n':''));
 }));
 t.after(async()=>{differentRenderer.server.closeAllConnections();await new Promise(resolve=>differentRenderer.server.close(resolve));});
 const otherScope=join(root,'different-renderer-scope.json');
 await writeFile(otherScope,JSON.stringify({...scope,origin:differentRenderer.origin}));
 const {result:mismatch}=await plugin(t,otherScope).rpc('resources/read',{uri});
 assert.ok(!mismatch.contents[0].text.includes('function renderPagePreview('),'摘要不匹配的渲染器不能加载');
 assert.equal((await run('layerscene_read_workflow')).workflowSubmissionAllowed,true);
 const old=await service.suiteRequest(id,{phase:'design-advice',pageId,instructions:scope.workflow.designInstructions},async request=>{
  const prepared=await service.suitePlanner.hooks.prepareRequest(request);
  const record={requestId:request.requestId,targetThreadId:'prior-local-work',status:'completed',...prepared};
  await service.suitePlanner.hooks.onRecordChange(record);
  return record;
 });
 await run('layerscene_start_design',{confirmed:true});
 const design=await envelopeAt(0);
 assert.notEqual(design.requestId,old.request.requestId);
 assert.equal(design.targetThreadId,targetThreadId);assert.equal(design.conversation.bindingGeneration,bindings.planning);assert.equal(design.context.maxCalls,0);assert.equal(design.context.productionAuthorized,false);
 const advice={projectId:id,pageId,inputDigest:design.context.inputDigest,advice:'保留两件原版、文字和原层级。'};
 const designReturn=await callback(design,advice);assert.equal(designReturn.status,200,JSON.stringify(designReturn));
 assert.equal((await run('layerscene_read_workflow')).design.advice,advice.advice);
 await run('layerscene_start_assembly',{confirmed:true});
 const assemble=await envelopeAt(1);
 assert.equal(assemble.targetThreadId,targetThreadId);assert.equal(assemble.conversation.bindingGeneration,bindings.editing);assert.equal(assemble.context.kind,'page-closeout');assert.deepEqual(assemble.context.frozenLayout,layout);
 assert.equal(assemble.context.members.every(m=>m.kind==='qualified-version'&&m.approvalId===undefined&&m.maxCalls===undefined),true);
 const plan={images:layout.images.map((l,i)=>({...l,versionId:members[i].versionId,referenceBBox:[0,0,reference.width,reference.height],restoreMissing:true,evidence:'既有原素材匹配冻结位置'})),texts:layout.texts.map(({textIndex,role,...l})=>({...l,textRef:assemble.context.texts[textIndex].textRef,createNew:true,evidence:'独立普通文字'}))};
 const observed=e=>({observationMethod:'actual-image-review',sourceReferenceId:reference.id,sourceSha256:reference.sha256,pageDigest:e.context.pageDigest,evidence:'受控实际素材与独立布局对照'});
 const wrong=structuredClone(plan);wrong.images[0].placement.x++;
 const rejected=await callback(assemble,{pageCloseout:{...observed(assemble),plan:wrong}});
 assert.equal(rejected.status,409,JSON.stringify(rejected));
 assert.equal(service.current(id).pages.find(p=>p.id===pageId).instances.length,2);
 // 保留已完成的装配回传，模拟进程在自动登记整屏审核之前退出。
 service.pageCloseoutAdvances.set(id,new Promise(()=>{}));
 const assembled=await callback(assemble,{pageCloseout:{...observed(assemble),plan}});
 assert.equal(assembled.status,200,JSON.stringify(assembled));
 const savedBatch=(JSON.parse(await readFile(join(service.directory(id),'project.json'),'utf8'))).sceneAssembly.batches.find(b=>b.operationId===scope.workflow.operationId);
 assert.deepEqual(savedBatch.closeout.requests.map(r=>[r.requestId,r.status]),[[assemble.requestId,'completed']]);
 service=new ProjectService(root,{styleAdapter:f.adapter,reuseAdapter:f.adapter});
 await service.open(id);
 running=await startEditor(service);
 scope.origin=running.origin;
 await writeFile(scopePath,JSON.stringify(scope));
 p=plugin(t,scopePath,{timeoutMs:12000});
 const coldAssembly=(await run('layerscene_read_workflow')).production;
 assert.equal(coldAssembly.status,'awaiting_layout_review');
 assert.equal(coldAssembly.closeout.requestId,assemble.requestId);
 assert.equal(coldAssembly.reviewReady,true);
 const moved=service.current(id).pages.find(page=>page.id===pageId).instances.find(layer=>layer.type==='text');
 await service.transform(id,moved.id,{x:moved.x+1},pageId);
 assert.equal((await run('layerscene_start_assembly',{confirmed:true})).production.reviewReady,false);
 assert.equal(envelopes.length,2);
 await service.undo(id);
 assert.equal(envelopes.length,2);
 const secondPanel=plugin(t,scopePath);
 await Promise.all([run('layerscene_start_assembly',{confirmed:true}),secondPanel.tool('layerscene_start_assembly',{confirmed:true})]);
 const verify=await envelopeAt(2);
 assert.equal(verify.targetThreadId,targetThreadId);assert.equal(verify.conversation.bindingGeneration,bindings.editing);
 const result=await callback(verify,{pageCloseout:{...observed(verify),review:{status:'pass',reviewer:'受控独立整屏观察'}}});
 assert.equal(result.status,200,JSON.stringify(result));
 const state=await run('layerscene_read_workflow');
 assert.equal(state.layoutVerified,true,JSON.stringify(state));
 assert.equal(state.production.closeout.requestStatus,'completed');
 assert.equal(service.current(id).componentGeneration.tasks.length,before);
 const currentPage=()=>service.current(id).pages.find(p=>p.id===pageId);
 const textLayer=currentPage().instances.find(l=>l.type==='text');
 const previous=await service.transform(id,textLayer.id,{x:textLayer.x+1},pageId);
 await service.undo(id);
 const targetVersion=service.targetVersion(id,currentPage().instances.find(l=>l.id===textLayer.id));
 const saved=await run('layerscene_save_workflow',{confirmed:true});
 assert.equal(saved.savedRevision,saved.revision);
 assert.equal(service.targetVersion(id,currentPage().instances.find(l=>l.id===textLayer.id)),targetVersion);
 const persisted=JSON.parse(await readFile(join(service.directory(id),'project.json'),'utf8'));
 assert.deepEqual(persisted.pages.find(p=>p.id===pageId),currentPage());
 assert.deepEqual((await service.redo(id)).pages.find(p=>p.id===pageId),previous.pages.find(p=>p.id===pageId));
 await service.undo(id);
 const abandoned=await run('layerscene_prepare_delivery');
 for(let i=0;i<16;i++)await service.preparePageExport(id,{pageId,revision:abandoned.revision});
 const staleBackup=await run('layerscene_prepare_delivery');
 assert.notEqual(staleBackup.exportId,abandoned.exportId);
 assert.equal(staleBackup.assets.length,4);
 const resumedPlugin=plugin(t,scopePath);
 const freshPanel=plugin(t,scopePath);
 const [fromFreshPanel,fromOriginalPanel]=await Promise.all([freshPanel.tool('layerscene_prepare_delivery'),run('layerscene_prepare_delivery')]);
 assert.deepEqual(fromFreshPanel.structuredContent,staleBackup);
 assert.deepEqual(fromOriginalPanel,staleBackup);
 const pending=await resumedPlugin.tool('layerscene_delivery_state',{exportId:staleBackup.exportId});
 assert.deepEqual(pending.structuredContent,{exportId:staleBackup.exportId,status:'prepared'});
 assert.deepEqual((await resumedPlugin.tool('layerscene_prepare_delivery')).structuredContent,staleBackup);
 const revisionBeforeReceipt=service.current(id).revision;
 await service.suitePlanner.hooks.onRecordChange({...old.request,response:'其他整套规划的已保存回执'});
 assert.equal(service.current(id).revision,revisionBeforeReceipt);
 assert.deepEqual(await run('layerscene_delivery_state',{exportId:staleBackup.exportId}),{exportId:staleBackup.exportId,status:'expired'});
 const delivery=await run('layerscene_prepare_delivery');
 assert.notEqual(delivery.exportId,staleBackup.exportId);
 assert.equal(delivery.revision,staleBackup.revision);
 assert.deepEqual(delivery.layout.layers.map(layer=>[layer.versionId??layer.content,layer.x,layer.y,layer.width,layer.height]),[
  [retained[0].versionId,0,0,640,480],[retained[1].versionId,0,0,640,480],
  [members[0].versionId,120,80,400,300],[members[1].versionId,220,276,200,56],
  ['领取奖励',160,110,320,40],['金币 +100',160,190,320,40],['确认',160,270,320,40],
 ]);
 const png=process.env.npm_lifecycle_event==='test:browser'?
  await existingAssetsPreview(t,root,workflowPanel,await run('layerscene_read_workflow'),delivery,run):solidPng(640,480);
 if(!png)return;
 await run('layerscene_delivery_preview',{exportId:delivery.exportId,offset:0,part:png.toString('base64')});
 const fonts=delivery.layout.layers.filter(l=>l.type==='text').map(l=>({instanceId:l.id,fontFamily:l.style.fontFamily,available:true}));
 const priorStage=join(service.directory(id),'exports','.pending-'+delivery.exportId);
 await mkdir(priorStage,{recursive:true});
 await writeFile(join(priorStage,'preview.png'),'上次中断的未发布文件');
 const exported=await run('layerscene_finish_delivery',{exportId:delivery.exportId,fonts,confirmed:true});
 assert.equal(exported.files.length,10);
 const deliveredLayout=JSON.parse(await readFile(join(exported.directory,'layout.json'),'utf8'));
 for(const {versionId,sha256} of [...retained,...members]){
  const layer=deliveredLayout.layers.find(item=>item.versionId===versionId);
  const bytes=await readFile(join(exported.directory,layer.asset));
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[layer.width,layer.height]);
  assert.equal(deliveredLayout.assets.find(asset=>asset.path===layer.asset).original.sha256,sha256);
 }
 assert.deepEqual(deliveredLayout.layers.map(layer=>[layer.z,layer.type,layer.versionId??layer.content]),
  delivery.layout.layers.map((layer,z)=>[z,layer.type,layer.versionId??layer.content]));
 await service.suitePlanner.hooks.onRecordChange({...old.request,response:'正式交付完成后的其他规划回执'});
 const cold=plugin(t,scopePath);
 const recovered=await cold.tool('layerscene_delivery_state',{exportId:delivery.exportId});
 assert.deepEqual(recovered.structuredContent,exported);
 const preview=exported.files.find(file=>file.name==='preview.png');
 const endpoint=running.origin+'/api/projects/'+id+'/exports/'+delivery.exportId+'/preview.png';
 assert.equal((await fetch(endpoint)).status,403);
 const opened=await new Promise((resolve,reject)=>{
  const req=httpRequest(preview.url,{headers:{'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1'}},res=>{
   let body='';res.setEncoding('utf8');res.on('data',part=>body+=part);res.on('end',()=>resolve({status:res.statusCode,body,cookie:res.headers['set-cookie']?.[0]}));
  });
  req.on('error',reject);req.end();
 });
 assert.equal(opened.status,200);
 assert.match(opened.body,new RegExp(new URL(endpoint).pathname));
 const cookie=opened.cookie.split(';')[0];
 const guide=exported.files.find(file=>file.name==='程序实现说明.md');
 assert.equal((await fetch(guide.url)).status,200);
 const guideResponse=await fetch(endpoint.replace('preview.png',encodeURIComponent(guide.name)),{headers:{cookie}});
 assert.equal(guideResponse.status,200);
 assert.match(guideResponse.headers.get('content-disposition'),/filename\*=UTF-8''/);
 assert.match(await guideResponse.text(),/金币 \+100/);
 const file=await fetch(endpoint,{headers:{cookie}});
 assert.equal(file.status,200);
 assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
 const unrelated=await service.preparePageExport(id,{pageId,revision:delivery.revision});
 await service.finishPageExport(id,{exportId:unrelated.id,png:png.toString('base64'),fonts,includeProjectBackup:true});
 assert.equal((await cold.tool('layerscene_delivery_state',{exportId:unrelated.id})).isError,true);
 const coldEditor=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:targetThreadId}}));
 t.after(async()=>{coldEditor.server.closeAllConnections();await new Promise(r=>coldEditor.server.close(r));});
 const coldScopePath=join(root,'cold-scope.json');
 await writeFile(coldScopePath,JSON.stringify({...scope,origin:coldEditor.origin}));
 const coldWorkflow=plugin(t,coldScopePath);
 const coldDelivery=await coldWorkflow.tool('layerscene_delivery_state',{exportId:delivery.exportId});
 assert.equal(coldDelivery.structuredContent.directory,exported.directory);
 const originalByOperation=await coldWorkflow.tool('layerscene_prepare_delivery');
 assert.deepEqual(originalByOperation.structuredContent,{delivery:{...exported,localEntry:coldEditor.origin+'/',files:exported.files.map(file=>({...file,url:new URL(new URL(file.url).pathname,coldEditor.origin).href}))}});
 const coldToken=(await(await fetch(coldEditor.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const coldOpen=await fetch(coldEditor.origin+'/api/projects/'+id+'/open',{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':coldToken},body:JSON.stringify({onlyIfClosed:true})});
 assert.equal(coldOpen.status,200);
 const coldProject=await coldOpen.json();
 assert.equal(coldProject.revision,exported.revision);
 assert.deepEqual(coldProject.pages.find(p=>p.id===pageId),persisted.pages.find(p=>p.id===pageId));
 assert.equal(coldProject.pages.find(p=>p.id===pageId).instances.find(l=>l.content==='金币 +100').role,'value');
 const archive=JSON.parse(await readFile(join(exported.directory,'project.layerscene.json'),'utf8'));
 for(const {versionId,sha256} of [...retained,...members]){
  const file=archive.files.find(item=>item.path==='assets/'+versionId+'.png');
  assert.equal(hash(Buffer.from(file.base64,'base64')),sha256);
 }
 const {project:copy}=await service.importProject({archive});
 assert.notEqual(copy.id,id);
 const reward=project=>project.pages.find(page=>page.id===pageId).instances.find(layer=>layer.role==='value');
 assert.equal(reward(copy).content,'金币 +100');
 await service.updateText(copy.id,reward(copy).id,{content:'金币 +200'},pageId);
 await service.save(copy.id);
 const reopenedCopy=await new ProjectService(root).open(copy.id);
 assert.equal(reward(reopenedCopy).content,'金币 +200');
 assert.equal(reward(service.current(id)).content,'金币 +100');
 const guideFile=join(exported.directory,guide.name),originalGuide=await readFile(guideFile);
 await writeFile(guideFile,Buffer.alloc(originalGuide.length,0x41));
 assert.equal((await cold.tool('layerscene_delivery_state',{exportId:delivery.exportId})).isError,true);
 await writeFile(guideFile,originalGuide);
 assert.deepEqual((await cold.tool('layerscene_delivery_state',{exportId:delivery.exportId})).structuredContent,exported);
 assert.equal(envelopes.length,3,'只派发原设计、装配和整屏审核，无图片制作请求');
});

test('公开状态查询在当前工程读取失败、候选缺失或关联不符时保留原终态与限定范围',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-state-boundary-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const scope={projectId:'project-1',pageId:'page-1',instanceId:'text-1',targetThreadId:'thread-1',role:'component-production'},requestId='original-1';
 const original={requestId,status:'completed',targetThreadId:scope.targetThreadId,context:scope,response:'已完成文字候选',source:{host:'controlled-host'},application:{status:'candidate',candidateId:'candidate-1',message:'候选已保存，请比较后明确采用。'}};
 const candidate={id:'candidate-1',requestId,pageId:scope.pageId,instanceId:scope.instanceId,status:'candidate',preview:{content:'仅供本地比较'}};
 const project={id:scope.projectId,revision:9,pages:[{id:scope.pageId,instances:[{id:scope.instanceId,type:'text',content:'仅供本地读取'}]}],instanceEditing:{candidates:[candidate]}};
 let snapshot=project,unavailable=false,record=original;const paths=[];
 const running=await startTestServer(()=>createServer((req,res)=>{
  paths.push({method:req.method,path:req.url});res.setHeader('content-type','application/json');
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<meta name="editor-token" content="controlled-token">');}
  if(req.url==='/api/codex/binding')return res.end(JSON.stringify({sessionToken:'controlled-session'}));
  if(req.url===`/api/codex/requests/${requestId}`)return res.end(JSON.stringify(record));
  if(req.url===`/api/projects/${scope.projectId}`){res.statusCode=unavailable?503:200;return res.end(JSON.stringify(unavailable?{error:'工程暂不可用'}:snapshot));}
  res.statusCode=404;res.end('{}');
 }));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify({...scope,origin:running.origin}));const f=plugin(t,scopePath);
 snapshot={...project,pages:[{id:scope.pageId,instances:[{id:scope.instanceId,type:'text',content:candidate.preview.content}]}]};
 const sameText=await f.tool('layerscene_request_state',{requestId});assert.equal(sameText.structuredContent.currentCandidate.status,'candidate');
 const snapshots=[null,{...project,id:'another-project'},{...project,pages:[]},{...project,pages:[{id:scope.pageId,instances:[]}]},{...project,instanceEditing:{candidates:[]}},...['id','requestId','pageId','instanceId'].map(key=>({...project,instanceEditing:{candidates:[{...candidate,[key]:'other-target',status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z'}]}}))];
 for(snapshot of snapshots){
  unavailable=snapshot===null;const result=await f.tool('layerscene_request_state',{requestId});
  assert.equal(result.isError,undefined);const value=result.structuredContent;
  for(const key of ['status','response','source','application'])assert.deepEqual(value[key],original[key]);
  assert.deepEqual(value.currentCandidate,{candidateId:'candidate-1',status:'unverified'});
  assert.equal(JSON.stringify(value).includes('仅供本地'),false);
 }
 unavailable=false;snapshot={...project,instanceEditing:{candidates:[{...candidate,status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z',conflict:true,unrelated:{secret:'其他目标内容'}}]}};
 const adopted=await f.tool('layerscene_request_state',{requestId});assert.deepEqual(adopted.structuredContent.currentCandidate,{candidateId:'candidate-1',status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z',revision:9});
 assert.equal(JSON.stringify(adopted).includes('其他目标内容'),false);
 snapshot=project;record={...original,status:'failed',error:'原执行失败',application:undefined};
 const failed=await f.tool('layerscene_request_state',{requestId});assert.equal(failed.structuredContent.status,'failed');assert.equal(failed.structuredContent.error,'原执行失败');
 record={...original,context:{...scope,instanceId:'another-text'}};const before=paths.length;
 const denied=await f.tool('layerscene_request_state',{requestId});assert.equal(denied.isError,true);assert.match(denied.content[0].text,/超出限定/);assert.equal(paths.slice(before).some(p=>p.path.startsWith('/api/projects/')),false);
 assert.ok(paths.every(p=>p.method==='GET'));assert.deepEqual([...new Set(paths.map(p=>p.path))].sort(),['/','/api/codex/binding',`/api/codex/requests/${requestId}`,`/api/projects/${scope.projectId}`].sort());
});

test('当前工程响应挂起时在面板截止前降级返回已确认的原执行回执',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-plugin-state-deadline-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const scope={projectId:'project-1',pageId:'page-1',instanceId:'text-1',targetThreadId:'thread-1',role:'component-production'},requestId='original-deadline';
 const original={requestId,status:'completed',targetThreadId:scope.targetThreadId,context:scope,response:'已完成文字候选',source:{host:'controlled-host'},application:{status:'candidate',candidateId:'candidate-1'}};
 let projectReads=0;
 const running=await startTestServer(()=>createServer((req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<meta name="editor-token" content="controlled-token">');}
  if(req.url==='/api/codex/binding')return res.end(JSON.stringify({sessionToken:'controlled-session'}));
  if(req.url===`/api/codex/requests/${requestId}`){setTimeout(()=>res.end(JSON.stringify(original)),2500);return;}
  if(req.url===`/api/projects/${scope.projectId}`){projectReads++;res.writeHead(200);res.flushHeaders();return;}
  res.writeHead(404);res.end('{}');
 }));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));});
 const scopePath=join(root,'scope.json');await writeFile(scopePath,JSON.stringify({...scope,origin:running.origin}));
 // 宿主面板等待 10 秒；测试要求降级回包在 9.5 秒内可用，给消息传递留下余量。
 const f=plugin(t,scopePath,{timeoutMs:9500}),result=await f.tool('layerscene_request_state',{requestId});
 assert.equal(result.isError,undefined);
 for(const key of ['status','response','source','application'])assert.deepEqual(result.structuredContent[key],original[key]);
 assert.deepEqual(result.structuredContent.currentCandidate,{candidateId:'candidate-1',status:'unverified'});
 assert.equal(projectReads,1);
});

test('生产身份未核验时拒绝派发，限定工程仍可读取和本地编辑',async t=>{
 const f=await fixture(t,{routing:true});
 const blocked=await f.tool('layerscene_submit_text_edit',{requestId:'production-proof-missing',text:'改成新文字'});assert.equal(blocked.isError,true);assert.match(blocked.content[0].text,/项目|绑定|聊天/);assert.equal(f.envelopes.length,0);
 const foreign=await f.tool('layerscene_read_target',{projectId:'another-project'});assert.equal(foreign.isError,true);
 const unknown=await f.tool('layerscene_request_state',{requestId:'missing'});assert.equal(unknown.isError,true);assert.equal(f.envelopes.length,0);
 await f.call(`/api/projects/${f.p.id}/text/${f.scope.instanceId}`,{pageId:f.scope.pageId,content:'本地继续编辑'});
 const local=await f.tool('layerscene_read_target');assert.equal(local.structuredContent.target.content,'本地继续编辑');assert.equal(local.structuredContent.hostIdentity,'unverified');
});

test('宿主忙碌时原请求保持排队，重复提交与查询均不增加派发',async t=>{
 const f=await fixture(t,{receipt:{reasonCode:'busy'}}),input={requestId:'plugin-busy-1',text:'改成确认成功'};
 await f.tool('layerscene_submit_text_edit',input);
 const state=await f.tool('layerscene_request_state',{requestId:input.requestId});
 assert.equal(state.structuredContent.lastConfirmedStatus,'queued');assert.equal(state.structuredContent.reasonCode,'busy');
 await f.tool('layerscene_submit_text_edit',input);await f.tool('layerscene_request_state',{requestId:input.requestId});
 assert.equal(f.envelopes.length,1);assert.equal((await f.call(`/api/projects/${f.p.id}`)).pages[0].instances[0].content,'原始文字');
});

test('聊天离线核对状态和配色样本，原样返回嵌套参数并拒绝写入目标',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-probe-')),config=join(root,'canvas.json');
 t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(config,JSON.stringify({mode:'canvas',origin:'http://127.0.0.1:4325/'}));
 const f=plugin(t,config,{canvas:true}),name='layerscene_component_observation';
 const detail={placementId:'A',z:2,controlId:'claim',presentation:{grayscale:.4},interactable:false,
  occlusion:0,completeness:1,condition:'已领取',actionHint:'不可重复领取',restoreWhen:'次日'};
 const palette={group:'claim',difference:'color',target:'#4b81bf',evidence:'同款',
  protect:[{x:0,y:0,width:1,height:1}],structureChanged:false,materialChanged:false};
 const sample={observations:[{componentId:'C01',referenceBBox:[0,0,4,4],includes:'框',excludes:'字',evidence:'样本',
  observationMethod:'actual-image-review',status:'observed',instanceDetails:[detail],palette}],
  seriesObservations:[{englishName:'claim',subject:'领取',material:'金',color:'蓝',fixedText:'无',state:'灰',decoration:'无',
   instanceDetails:[{...detail,placementId:'B',interactable:true}]}],
  ordinaryTexts:[{content:'领取',classification:'fixed',placementId:'T',presentation:{grayscale:1},interactable:null}]};
 const args={action:'probe',...sample};
 assert.deepEqual((await f.tool(name,args)).structuredContent,{observations:[{instanceDetails:[detail],palette}],
  seriesObservations:[{instanceDetails:sample.seriesObservations[0].instanceDetails}],ordinaryTexts:[{placementId:'T',presentation:{grayscale:1},interactable:null}]});
 assert.ok((await f.tool(name,{...args,target:{}})).isError);
 detail.presentation.grayscale='invalid';
 assert.match((await f.tool(name,args)).content[0].text,/grayscale/);
 detail.presentation.grayscale=0;
 palette.target='blue';
 assert.match((await f.tool(name,args)).content[0].text,/palette\.target/);
});
