import {installedCanvasPlugin} from '../../test-support/installed-canvas-plugin.js';
import {readZip} from '../../test-support/read-zip.js';
import {fixtureSpecs} from '../../test-support/component-handoff-fixture.js';
import {samplePng,pngSize} from '../../src/editor/png.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readdir,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {createEditorServer} from '../../src/editor/server.js';
import {browserTestOptions,delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {controlledSubscription} from '../../test-support/subscription.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {legacyReceipt,qualifyRestorationComponent} from '../../test-support/image-version-restoration-fixture.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const observation='/api/canvas/component-observation';
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n'+
 '| --- | --- | --- | --- | --- |\n'+
 '| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
const panel={componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
 evidence:'核对底板在所选图版上的位置',status:'observed',observationMethod:'actual-image-review'};

const recognizedPanel={id:'C01',englishName:'sign-in-panel',name:'签到新底板',description:'包含蓝色底板，排除白字',outputType:'透明PNG',
 referenceBBox:[6,5,35,28],includes:'蓝色底板',excludes:'白字',evidence:'新图可见蓝色圆角边框',artworkTexts:[{content:'签到',referenceBBox:[8,8,22,18]}]};
function analysisProvider(result){
 return controlledSubscription({responses:async(input,options)=>{
  const output=JSON.stringify(result(JSON.parse(options.body)));
  const response={id:'resp_observed',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:output}]}],usage:{total_tokens:20}};
  return new Response('event: response.completed\ndata: '+JSON.stringify({type:'response.completed',response})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 }});
}
async function enableAnalysis(f,remote){
 await f.ok('/api/subscription/authorize',{addAccount:true});
 assert.equal((await remote.callback()).status,200);
 await f.ok('/api/subscription/check',{});
 const {analysisOptions:{accountId,models}}=await f.ok('/api/subscription');
 return {analysisAccountId:accountId,model:models[0].id};
}
async function readAnalysis(f,target){
 const state=await f.ok(observation+'/state?'+new URLSearchParams(target));
 return state.sources.find(s=>s.id===target.sourceVersionId);
}
async function resultFor(f,target){
 const deadline=Date.now()+60000;
 while(Date.now()<deadline){
  const {recognition}=await readAnalysis(f,target);
  if(recognition&&!['queued','running'].includes(recognition.status))return recognition;
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 assert.fail('未收到识别结果');
}

async function fixture(t,remote,componentOptions,observedPanel=panel,initial={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-image-version-restoration-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentOptions,
  workflowDevelopment:initial.workflowDevelopment,
  ...(remote?{subscriptionOptions:{...remote.options,privateDirectory:join(root,'private')}}:{}),
  componentProductionSkillDirectory:fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url))}));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const response=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});
  const value=response.headers.get('content-type')?.includes('application/json')?await response.json():Buffer.from(await response.arrayBuffer());
  return {status:response.status,value};
 }
 async function ok(path,body,expected=200){
  const {status,value}=await call(path,body);
  assert.equal(status,expected,JSON.stringify(value));
  return value;
 }
 const filePath=join(root,'签到.png'),listPath=join(root,'签到(组件列表).md'),sourceBytes=solidPng(80,60,20);
 await Promise.all([writeFile(filePath,sourceBytes),writeFile(listPath,initial.list??list)]);
 const {projectId,pageId}=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,createProject:true});
 const projectPath='/api/projects/'+projectId,route=projectPath+'/pages/'+pageId+'/image-version-canvas';
 const {nodes:[source]}=await ok(route);
 const prepared=await ok(observation+'/prepare',{projectId,pageId,sourceVersionId:source.id});
 const {revisionId}=await ok(observation+'/publish',{target:prepared.target,listPath,listSha256:sha(initial.list??list),observations:initial.observations??[observedPanel],ordinaryTexts:[
  {content:'每日签到',classification:'fixed',purpose:'标题',referenceBBox:[4,34,36,46],evidence:'核对标题位置',z:2,
   style:{fontFamily:'sans-serif',fontSize:12,color:'#a45124',textAlign:'center',fontWeight:700}}]});
 const url=new URL(origin);url.search=new URLSearchParams({projectId,pageId,view:'versions'});
 return {root,origin,call,ok,filePath,listPath,sourceBytes,source,projectId,pageId,revisionId,projectPath,route,url};
}

async function attachVisual(f){
 const visualBytes=solidPng(84,64,89),filePath=join(f.root,'已审阅视觉稿.png');
 await writeFile(filePath,visualBytes);
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.filePath}]});
 const [item]=batch.items,resume='/api/batch-workbench/'+batch.id+'/resume';
 const {entries:[entry]}=await f.ok(resume,{action:'register',kind:'visual',itemId:item.id,filePath});
 await f.ok(resume,{action:'confirm',entryId:entry.id,sha256:sha(visualBytes),sourceSha256:item.version.sha256,evidence:'已对照源图并确认'});
 const attachments=f.projectPath+'/batch-attachments';
 const {previewDigest}=await f.ok(attachments+'/preview',{batchId:batch.id});
 await f.ok(attachments+'/apply',{batchId:batch.id,previewDigest,selections:[{itemId:item.id,pageId:f.pageId}]});
 return {visualBytes,filePath,batchId:batch.id,nodeId:entry.id};
}

test('已删图版退出组件来源选择，旧定位仍可只读查看清单和制作记录',async t=>{
 const f=await fixture(t),production='/api/canvas/component-production';
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const started=await f.ok(production+'/state?'+new URLSearchParams(target));
 assert.equal(started.runs[0].members[0].status,'qualified');
 const prepared=await f.ok(production+'/prepare',target);
 await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'当前替换原图.png',role:'structure',
  canvasAction:'replace',png:solidPng(80,60,40).toString('base64')});
 const route=f.route+'/delete-node',node={nodeId:f.source.id,versionId:f.source.versionId};
 const {revision,reason}=await f.ok(route+'?'+new URLSearchParams(node));
 assert.equal(reason,null);
 await f.ok(route,{...node,revision});
 const scope={projectId:f.projectId,pageId:f.pageId},state=observation+'/state?';
 const active=await f.ok(state+new URLSearchParams(scope));
 assert.ok(!active.sources.some(item=>item.id===f.source.id));
 const historical=await f.ok(state+new URLSearchParams(target));
 assert.ok(!historical.sources.some(item=>item.id===f.source.id));
 assert.equal(historical.historicalSource?.lists[0]?.id,f.revisionId);
 assert.deepEqual(await f.ok(observation+'/download?'+new URLSearchParams(target)),Buffer.from(list));
 assert.deepEqual(await f.ok(observation+'/image?'+new URLSearchParams(target)),f.sourceBytes);
 assert.deepEqual(await f.ok(production+'/state?'+new URLSearchParams(target)),started);
 const reviewed=await f.ok('/api/canvas/component-restoration/state?'+new URLSearchParams(target));
 assert.equal(reviewed.members[0]?.id,'C01');
 assert.equal(reviewed.restoration,null);
 for(const path of [observation+'/prepare',production+'/prepare']){
  assert.match((await f.ok(path,target,409)).error,/已删除.*恢复/);
 }
 assert.match((await f.ok(production+'/start',{target:prepared.target,outputDirectory:f.root},409)).error,/已删除.*恢复/);
 const url=new URL(f.url);url.searchParams.set('componentSource',f.source.id);url.searchParams.set('componentRevision',f.revisionId);
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#canvas-observation-status').textContent.includes('已删除'));
 assert.ok(!page.$('#canvas-observation-source').children.some(option=>option.value===f.source.id));
 assert.equal(page.$('#canvas-observation-analyze').hidden,true);
 assert.equal(page.$('#canvas-observation-reuse').hidden,true);
 assert.equal(page.$('#canvas-restoration-generate').hidden,true);
 assert.ok(page.$('#canvas-observation-row-C01'));
 assert.deepEqual(await f.ok(page.$('#canvas-observation-download').href),Buffer.from(list));
 await page.waitFor(()=>!page.$('#canvas-production-refresh').disabled,'先读取原制作记录');
 const {contractPath}=started.runs[0],offline=contractPath+'.offline';
 // Windows 上后台读取可能短暂占用测试副本，移开成功后再模拟原件离线。
 async function moveFixture(from,to){
  for(let retry=0;;retry++){
   try{return await rename(from,to);}
   catch(error){
    if(process.platform!=='win32'||error.code!=='EBUSY'||retry>=5)throw error;
    await delay(20*2**retry);
   }
  }
 }
 await moveFixture(contractPath,offline);
 try{
  await page.click('#canvas-production-refresh');
  const statePath=production+'/state?'+new URLSearchParams(target);
  assert.deepEqual(await f.ok(statePath),started);
  const gate=page.delayNextResponse({path:statePath,method:'GET'}),poll=page.advanceTimers(1600);
  try{
   await gate.arrived;
   const refreshing=page.$('#canvas-production-refresh').onclick();
   const choice=page.$('#canvas-observation-source');
   choice.value=active.defaultSourceId;
   choice.onchange();
   gate.release();
   await Promise.all([poll,refreshing]);
   assert.deepEqual(await f.ok(statePath),started);
  }finally{gate.release();}
 }finally{await moveFixture(offline,contractPath);}
 await f.ok(f.projectPath+'/undo',{});
 assert.ok((await f.ok(state+new URLSearchParams(scope))).sources.some(item=>item.id===f.source.id));
 assert.equal((await f.ok(production+'/prepare',target)).target.revisionId,f.revisionId);
});

test('组件观察打开旧清单时，即使先更新再删除图版也保留原定位',async t=>{
 const f=await fixture(t);
 await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'新的当前原图.png',role:'structure',
  canvasAction:'replace',png:solidPng(80,60,40).toString('base64')});
 const url=new URL(f.url);
 url.searchParams.set('componentSource',f.source.id);
 url.searchParams.set('componentRevision',f.revisionId);
 url.searchParams.set('componentId','C01');
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#canvas-observation-row-C01'));

 const {target}=await f.ok(observation+'/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id});
 const backupPath=f.listPath.replace(/\.md$/,'.rev-1.md'),revised=list.replace('连续边框','连续边框与边缘纹理');
 await writeFile(backupPath,list);
 await writeFile(f.listPath,revised);
 await f.ok(observation+'/publish',{target,listPath:f.listPath,listSha256:sha(revised),backupPath,observations:[panel]});
 const route=f.route+'/delete-node',node={nodeId:f.source.id,versionId:f.source.versionId};
 const {revision}=await f.ok(route+'?'+new URLSearchParams(node));
 await f.ok(route,{...node,revision});

 await page.poll();
 await page.waitFor(()=>page.$('#canvas-observation-status').textContent.includes('已删除'));
 assert.equal(page.location.searchParams.get('componentRevision'),f.revisionId);
 assert.equal(page.location.searchParams.get('componentId'),'C01');
 assert.deepEqual(await f.ok(page.$('#canvas-observation-download').href),Buffer.from(list));
});

test('从历史整图节点打开对应组件观察与清单，关闭后焦点回到原图版',async t=>{
 const f=await fixture(t);
 await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'新原图.png',role:'structure',
  canvasAction:'append',png:solidPng(96,72,50).toString('base64')});
 assert.notEqual((await f.ok(f.route)).currentOriginalId,f.source.id);
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 assert.equal(page.location.searchParams.get('componentSource'),f.source.id);
 assert.equal(page.location.searchParams.get('componentRevision'),f.revisionId);
 assert.equal(page.$('#canvas-observation-source').disabled,true);
 const observation=page.$('#canvas-component-review');
 assert.equal(observation.tagName,'DIALOG');
 assert.equal(observation.open,true);
 assert.equal(observation.hidden,false);
 assert.equal(observation.getAttribute('aria-labelledby'),'canvas-observation-title');
 assert.equal(page.$('#canvas-observation-close').getAttribute('aria-label'),'关闭组件观察');
 assert.ok(page.$('.canvas-observation-source-panel').contains(page.$('#canvas-observation-box-C01')));
 assert.ok(page.$('.canvas-observation-list-panel').contains(page.$('#canvas-observation-row-C01')));
 assert.equal(page.$('#canvas-observation-box-C01').style.left,'5%');
 assert.deepEqual(await f.ok(page.$('#canvas-observation-image').getAttribute('src')),f.sourceBytes);
 assert.deepEqual(await f.ok(page.$('#canvas-observation-download').href),Buffer.from(list));
 await page.click('#canvas-observation-close');
 assert.equal(observation.hidden,true);
 assert.equal(observation.open,false);
 assert.equal(page.$('#image-version-node-'+f.source.id).getAttribute('aria-pressed'),'true');
 assert.equal(page.document.activeElement.id,'image-version-component-observation');
 await page.click('#image-version-component-observation');
 let canceled=false;
 observation.oncancel({preventDefault(){canceled=true;}});
 assert.equal(canceled,true);
 assert.equal(observation.open,false);
 assert.equal(page.location.searchParams.has('componentNode'),false);
 assert.equal(page.document.activeElement.id,'image-version-component-observation');

 const readPath='/api/canvas/component-restoration/state?'+new URLSearchParams({
  projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId,
  nodeId:f.source.id,imageVersionId:f.source.versionId
 });
 const delayed=page.delayNextResponse({path:readPath,method:'GET'});
 await page.$('#image-version-component-observation').onclick();
 await delayed.arrived;
 try{
  observation.oncancel({preventDefault(){}});
  await page.$('#image-version-component-observation').onclick();
  await page.waitFor(()=>observation.open&&page.$('#canvas-observation-status').textContent.includes('当前清单'),
   '原制作记录仍在读取时可以重新打开组件观察');
 }finally{delayed.release();}
});

test('备份恢复后从源节点查看原清单与已回接 PNG，归档修订只供核对',async t=>{
 const f=await fixture(t),restoration='/api/canvas/component-restoration';
 const scope={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const requestId=randomUUID(),asset=solidPng(30,22,65),sha256=sha(asset);
 const receipts=join(f.root,'projects',f.projectId,'reviewed-components',f.pageId,f.source.id,f.revisionId);
 await mkdir(receipts,{recursive:true});
 await writeFile(join(receipts,sha256+'.png'),asset);
 await writeFile(join(receipts,requestId+'.json'),JSON.stringify({requestId,batchId:randomUUID(),itemId:randomUUID(),
  listEntryId:randomUUID(),approvalId:randomUUID(),claimedAt:'2026-12-10T08:00:00Z',sourceSha256:sha(f.sourceBytes),listSha256:sha(list),
  assets:[{componentId:'C01',artifactId:sha('原审核记录'),sha256}]}));
 const real=(await f.ok(restoration+'/state?'+new URLSearchParams(scope))).members[0];
 assert.equal(real.adopted.requestId,requestId);
 const archive=await f.ok(f.projectPath+'/backup',{});
 const {project:copy}=await f.ok('/api/project-import',{archive},201);
 await Promise.all([rename(f.listPath,f.listPath+'.offline'),rename(f.filePath,f.filePath+'.offline'),
  rename(receipts,receipts+'.offline')]);
 const address=new URL(f.url);address.searchParams.set('projectId',copy.id);address.searchParams.set('nodeId',f.source.id);
 const page=await openEditorPage({origin:address.href});t.after(()=>page.dispose());
 await page.click('#image-version-component-observation');
 assert.deepEqual(await f.ok(page.$('#canvas-observation-download').href),Buffer.from(list));
 const png=page.$('#canvas-observation-row-C01').querySelector('.canvas-reviewed-png');
 assert.deepEqual(await f.ok(png.getAttribute('src')),asset);
 const copiedScope={...scope,projectId:copy.id};
 const restored=(await f.ok(restoration+'/state?'+new URLSearchParams(copiedScope))).members[0];
 assert.equal(restored.adopted.requestId,requestId);
 assert.equal(restored.adopted.archived,true);
 assert.equal((await f.call('/api/canvas/component-production/prepare',copiedScope)).status,409);
});

test('节点删除已编组图片后自动保存，撤销和重做保留组件关联与普通文字',async t=>{
 const f=await fixture(t),restoration='/api/canvas/component-restoration';
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const artifact=await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const {restoration:{versionId}}=await f.ok(restoration+'/state?'+new URLSearchParams(target));
 const {revision}=await f.ok(f.projectPath);
 const {nodeId}=await f.ok(restoration+'/generate-node',{...target,nodeId:f.source.id,imageVersionId:f.source.versionId,versionId,revision});
 const read=async()=>f.ok((await f.ok(f.route)).nodes.find(node=>node.id===nodeId).preview.layoutUrl);
 const {layout:{layers:[image,text]}}=await read();
 const group={id:randomUUID(),name:'签到组',visible:true,locked:false};
 const layers=[{...image,rotation:23,visible:false,groupId:group.id},{...text,groupId:group.id}];
 await f.ok(f.route+'/nodes/'+nodeId+'/versions/'+versionId+'/save',{operationId:randomUUID(),layers,groups:[group]});
 const before=await read();
 assert.equal(before.layout.layers[0].restorationMember.id,'C01');
 assert.equal(before.restoration.generated.assets[0].sha256,artifact.sha256);
 const originalPng=await f.ok(before.assets[0].url);
 const editor=await openEditorPage({origin:f.url.href,previewPng:f.sourceBytes.toString('base64')});
 t.after(()=>editor.dispose());
 const {$}=editor;
 await editor.click('#image-version-node-'+nodeId);
 await editor.click('#image-version-open-layered-node');
 const row='#node-layer-select-'+image.id;
 await editor.click(row);
 await editor.click('#node-layer-remove');
 const autosave=async()=>{
  await editor.advanceTimers(2400);
  await editor.waitFor(()=>!$('#node-layer-save').disabled);
  assert.equal($('#node-layer-status').textContent,'图层已保存。');
  return read();
 };
 const removed=await autosave();
 assert.deepEqual(removed.layout.layers.map(layer=>layer.id),[text.id]);
 assert.equal($('#node-layer-undo').disabled,false);
 await editor.click('#node-layer-undo');
 assert.equal($('#node-layer-rotation').value,'23');
 await editor.click('#node-layer-redo');
 assert.equal($(row),null);
 const key=key=>$('#node-layer-editor').onkeydown({key,ctrlKey:true,preventDefault(){},stopPropagation(){}});
 key('z');
 const restored=await autosave();
 assert.deepEqual(restored.layout.layers,before.layout.layers);
 assert.deepEqual(restored.layout.groups,before.layout.groups);
 assert.deepEqual(restored.assets,before.assets);
 assert.deepEqual(restored.restoration,before.restoration);
 assert.deepEqual(await f.ok(restored.assets[0].url),originalPng);
 key('y');
 assert.equal($(row),null);
 key('z');
 await editor.click('#node-layer-return');
 assert.equal($('#image-version-node-'+nodeId).getAttribute('aria-pressed'),'true');
 await editor.click('#image-version-open-layered-node');
 await editor.click(row);
 assert.equal($('#node-layer-rotation').value,'23');
 assert.equal($('#node-layer-visible').checked,false);
});

test('图版从组件观察生成还原稿，编辑底板位置和普通文字后重开同一保存版',browserTestOptions,async t=>{
 const f=await fixture(t);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const profile=await mkdtemp(join(tmpdir(),'ls-restoration-browser-'));
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 if(!edge)return;
 const field=id=>'document.getElementById('+JSON.stringify(id)+')';
 async function click(id){
  const element=field(id);
  await edge.wait(element+'?.getClientRects().length && !'+element+'.disabled',400);
  await edge.evaluate(element+'.click()');
 }
 async function change(id,value){
  const element=field(id);
  await edge.wait(element+'?.getClientRects().length');
  await edge.evaluate(`(()=>{const el=${element};el.focus();el.select()})()`);
  await edge.call('Input.insertText',{text:value});
 }
 async function observe(){
  await edge.call('Page.navigate',{url:f.url.href});
  await click('image-version-node-'+f.source.id);
  await click('image-version-component-observation');
  await edge.wait(field('canvas-observation-row-C01')+'?.innerText.includes("合格")');
 }
 await edge.call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await observe();
 await click('restoration-preview');
 await edge.wait(field('restoration-dialog')+'.open && '+field('restoration-image')+'.naturalWidth===80',400);
 await click('restoration-compare');
 assert.equal(await edge.evaluate(field('restoration-compare')+'.textContent'),'返回还原效果');
 await click('restoration-back');
 assert.ok(!(await f.ok(f.route)).nodes.some(node=>node.kind==='layered'));
 await click('restoration-preview');
 await click('restoration-confirm');
 await edge.wait(field('canvas-component-review')+'.hidden',400);
 const graph=await f.ok(f.route),child=graph.nodes.find(node=>node.kind==='layered');
 assert.equal(graph.adoptedNodeId,null);
 assert.deepEqual(child.parent,{nodeId:f.source.id,versionId:f.source.versionId,sha256:sha(f.sourceBytes)});
 const {layout:{layers:[image,text]}}=await f.ok(child.preview.layoutUrl);
 await click('image-version-open-layered-node');
 await click('node-layer-select-'+image.id);
 await change('node-layer-x','11');
 await click('node-layer-select-'+text.id);
 await change('node-layer-text','签到奖励');
 await click('node-layer-save');
 await edge.wait(field('node-layer-status')+'.textContent.includes("已保存")',400);
 await click('node-layer-return');
 await edge.wait('!'+field('node-layer-editor')+'.open');
 await observe();
 const previous=field('canvas-restoration-versions')+'.querySelector("button")';
 await edge.wait(previous+'?.getClientRects().length');
 await edge.evaluate(previous+'.click()');
 await edge.wait(field('image-version-node-'+child.id)+'?.getAttribute("aria-pressed")==="true"');
 await click('image-version-open-layered-node');
 await click('node-layer-select-'+image.id);
 assert.equal(await edge.evaluate(field('node-layer-x')+'.value'),'11');
 await click('node-layer-select-'+text.id);
 assert.equal(await edge.evaluate(field('node-layer-text')+'.value'),'签到奖励');
 const after=await f.ok(f.route);
 assert.equal(after.adoptedNodeId,null);
 assert.deepEqual(after.nodes.filter(node=>node.kind==='layered').map(node=>node.id),[child.id]);
 assert.notEqual(after.nodes.find(node=>node.id===child.id).versionId,child.versionId);
});

test('自动补全重叠层序可撤销重做，预览与正式稿一致且不改写已有文字层序',async t=>{
 const f=await fixture(t),base='/api/canvas/component-restoration';
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const node={...target,nodeId:f.source.id,imageVersionId:f.source.versionId};
 const state=async()=>(await f.ok(base+'/state?'+new URLSearchParams(node))).restoration;
 const original=await state();
 const edit={...target,sourceSha256:sha(f.sourceBytes),listSha256:sha(list),observationVersion:0};
 await f.ok(observation+'/save-position',{...edit,componentId:'C01',referenceBBox:[2,30,44,51],evidence:'手动调整的底板',z:null});
 const pending=await state();
 assert.equal(pending.blockingCount,1);
 assert.deepEqual(pending.orderChanges,[{componentId:'C01',from:null,to:1}]);
 await f.ok(base+'/preview',{...node,versionId:original.versionId},409);
 await f.ok(observation+'/change-order',{...edit,changes:pending.orderChanges},409);
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 await page.waitFor(()=>!page.$('#restoration-analyze').disabled);
 assert.equal(page.$('#canvas-restoration-generate').hidden,false);
 assert.ok(page.$('#canvas-restoration-generate').disabled);
 await page.click('#restoration-analyze');
 const plan=await state();
 assert.equal(plan.status,'ready');
 await page.click('#canvas-observation-undo');
 assert.deepEqual((await state()).orderChanges,pending.orderChanges);
 await page.click('#canvas-observation-redo');
 assert.equal((await state()).versionId,plan.versionId);
 const before=await f.ok(f.projectPath);
 const record=before.canvasComponentLists.find(item=>item.id===f.revisionId);
 assert.equal(record.ordinaryTexts[0].z,2);
 assert.deepEqual(record.observations[0].referenceBBox,[2,30,44,51]);
 const input={...node,versionId:plan.versionId};
 const preview=await f.ok(base+'/preview',input);
 assert.deepEqual(await f.ok(f.projectPath),before);
 assert.equal(preview.assets.length,1);
 assert.deepEqual(preview.layout.layers.map(l=>l.type),['image','text']);
 const saved=await f.ok(base+'/generate-node',{...input,revision:before.revision});
 const child=(await f.ok(f.route)).nodes.find(n=>n.id===saved.nodeId);
 const result=await f.ok(child.preview.layoutUrl);
 const geometry=layout=>layout.layers.map(({id,name,x,y,width,height,rotation})=>({id,name,x,y,width,height,rotation}));
 assert.deepEqual(geometry(result.layout),geometry(preview.layout));
});

test('明确生成分层还原后得到独立可编辑后继，原清单和采用布局可继续核对',async t=>{
 const f=await fixture(t),restoration='/api/canvas/component-restoration';
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const artifact=await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const state=await f.ok(restoration+'/state?'+new URLSearchParams(target));
 assert.equal(state.restoration.status,'ready',JSON.stringify(state.restoration.issues));
 const saved=await f.ok(f.projectPath);
 const before=await f.ok(restoration+'/generate',{...target,versionId:state.restoration.versionId,revision:saved.revision});
 const {batchId}=await attachVisual(f);
 const reviewPath=f.projectPath+'/screen-review';
 const {pages}=await f.ok(reviewPath+'?batchId='+batchId);
 const candidate=pages.find(row=>row.pageId===f.pageId).candidates[0];
 const selection={batchId,scope:{kind:'page',pageId:f.pageId},choices:[{pageId:f.pageId,candidateId:candidate.id}]};
 const {digest}=await f.ok(reviewPath,{...selection,action:'preview'});
 const adoption=await f.ok(reviewPath,{...selection,action:'adopt',operationId:randomUUID(),digest});
 const oldGraph=await f.ok(f.route);
 assert.equal(oldGraph.adoptedNodeId,adoption.pages[0].id);
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 const png=page.$('#canvas-observation-row-C01').querySelector('.canvas-reviewed-png');
 assert.deepEqual(await f.ok(png.getAttribute('src')),await f.ok(artifact.imageUrl));
 assert.equal(page.$('#canvas-restoration-generate').hidden,false);
 await page.click('#canvas-restoration-generate');
 assert.equal(page.$('#canvas-component-review').hidden,true);
 const priorIds=new Set(oldGraph.nodes.map(node=>node.id));
 const graph=await f.ok(f.route),child=graph.nodes.find(node=>!priorIds.has(node.id)&&node.parent?.nodeId===f.source.id&&node.kind==='layered');
 assert.ok(child);
 assert.equal(graph.nodes.length,oldGraph.nodes.length+1);
 assert.equal(graph.adoptedNodeId,oldGraph.adoptedNodeId);
 assert.equal(graph.adoptedVersionId,oldGraph.adoptedVersionId);
 assert.deepEqual(child.parent,{nodeId:f.source.id,versionId:f.source.versionId,sha256:sha(f.sourceBytes)});
 assert.equal(page.$('#image-version-node-'+child.id).getAttribute('aria-pressed'),'true');
 const {layout,assets,restoration:proof}=await f.ok(child.preview.layoutUrl);
 assert.deepEqual(layout.layers.map(layer=>[layer.type,layer.name,layer.content,layer.x]),[
  ['image','签到底板',undefined,4],['text','每日签到','每日签到',4]
 ]);
 assert.equal(proof.list.sha256,sha(list));
 assert.equal(proof.generated.assets[0].sha256,artifact.sha256);
 assert.deepEqual(assets.map(asset=>[asset.width,asset.height]),[[30,22]]);
 const request={...target,nodeId:f.source.id,imageVersionId:f.source.versionId,versionId:state.restoration.versionId,revision:saved.revision};
 const replay=await f.ok(restoration+'/generate-node',request);
 assert.equal(replay.nodeId,child.id);
 await page.click('#image-version-open-layered-node');
 assert.equal(page.$('#node-layer-text').value,'每日签到');
 const field=page.$('#node-layer-text');
 field.value='签到奖励';field.oninput();
 await page.click('#node-layer-save');
 await page.click('#node-layer-return');
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 const prior=page.$('#canvas-restoration-versions').querySelector('button');
 assert.equal(prior.textContent,'打开此还原稿');
 await prior.onclick();
 const after=await f.ok(f.route),edited=after.nodes.find(node=>node.id===child.id);
 assert.equal(after.nodes.length,graph.nodes.length);
 assert.equal(page.$('#image-version-node-'+child.id).getAttribute('aria-pressed'),'true');
 assert.notEqual(edited.versionId,child.versionId);
 assert.equal((await f.ok(edited.preview.layoutUrl)).layout.layers.at(-1).content,'签到奖励');
 assert.deepEqual((await f.ok(f.projectPath)).pages[0].canvasLayoutVersions,before.project.pages[0].canvasLayoutVersions);
 assert.deepEqual((await f.ok(reviewPath)).receipts.filter(item=>item.action==='adopt'),[adoption]);
 const archive=await f.ok(f.projectPath+'/backup',{});
 for(const [hash,ext,bytes] of [[proof.source.sha256,'png',f.sourceBytes],[proof.list.sha256,'md',Buffer.from(list)]]){
  const savedFile=archive.files.find(file=>file.path==='image-version-canvas/evidence/'+hash+'.'+ext);
  assert.ok(savedFile,savedFile?.path??hash);
  assert.deepEqual(Buffer.from(savedFile.base64,'base64'),bytes);
 }
 const {project:copy}=await f.ok('/api/project-import',{archive},201);
 const copyGraph=await f.ok(f.route.replace(f.projectId,copy.id));
 const copyNode=copyGraph.nodes.find(item=>item.id===child.id);
 assert.equal((await f.ok(copyNode.preview.layoutUrl)).layout.layers.at(-1).content,'签到奖励');
});


test('旧工程停放的本地还原稿可在图版画布预览、编辑和继续改图，并随备份恢复',async t=>{
 const f=await fixture(t),restoration='/api/canvas/component-restoration';
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const state=await f.ok(restoration+'/state?'+new URLSearchParams(target));
 const {revision}=await f.ok(f.projectPath);
 const {project:generated}=await f.ok(restoration+'/generate',{...target,versionId:state.restoration.versionId,revision});
 const current=(await f.ok(f.route)).nodes.find(node=>node.kind==='layered');
 const {project:parked}=await f.ok(restoration+'/select',{...target,versionId:'manual',revision:generated.revision});
 const graph=await f.ok(f.route),node=graph.nodes.find(item=>item.kind==='layered');
 assert.ok(node,'停放的旧还原稿显示为图版');
 assert.equal(node.id,current.id);
 assert.equal(node.versionId,current.versionId);
 assert.deepEqual(node.parent,{nodeId:f.source.id,versionId:f.source.versionId,sha256:sha(f.sourceBytes)});
 assert.equal(graph.adoptedNodeId,null);

 const {layout,assets}=await f.ok(node.preview.layoutUrl);
 assert.equal(layout.layers.at(-1).content,'每日签到');
 const [asset]=assets,[existing]=generated.pages[0].instances;
 assert.equal(asset.versionId,existing.versionId);
 assert.deepEqual(await f.ok(asset.url),await f.ok(f.projectPath+'/assets/'+existing.versionId));
 const preview=solidPng(layout.width,layout.height,101);
 const page=await openEditorPage({origin:f.url.href,previewPng:preview.toString('base64')});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+node.id);
 await page.click('#image-version-open-layered-node');
 assert.equal(page.$('#node-layer-text').value,'每日签到');
 await page.click('#node-layer-return');
 await page.click('#image-version-edit-whole');
 assert.deepEqual(await f.ok(page.$('#image-version-edit-source').src),preview);
 await page.click('#image-version-edit-cancel');

 const archive=await f.ok(f.projectPath+'/backup',{});
 const {project:copy}=await f.ok('/api/project-import',{archive},201);
 const copied=(await f.ok(f.route.replace(f.projectId,copy.id))).nodes.find(item=>item.id===node.id);
 assert.equal(copied.versionId,node.versionId);
 assert.equal((await f.ok(copied.preview.layoutUrl)).layout.layers.at(-1).content,'每日签到');
 assert.deepEqual((await f.ok(f.projectPath)).pages[0].canvasLayoutVersions,parked.pages[0].canvasLayoutVersions);
});


test('回接的历史整图节点用原审核图片打开组件观察',async t=>{
 const f=await fixture(t),visual=await attachVisual(f);
 const {nodes}=await f.ok(f.route),node=nodes.find(item=>item.id===visual.nodeId);
 assert.ok(node);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:node.id};
 const {target:prepared}=await f.ok(observation+'/prepare',target);
 const listPath=join(f.root,'已审阅视觉稿(组件列表).md');
 await writeFile(listPath,list);
 const {revisionId}=await f.ok(observation+'/publish',{target:prepared,listPath,listSha256:sha(list),observations:[panel]});
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+node.id);
 await page.click('#image-version-component-observation');
 assert.equal(page.location.searchParams.get('componentRevision'),revisionId);
 assert.deepEqual(await f.ok(page.$('#canvas-observation-image').getAttribute('src')),visual.visualBytes);
 assert.deepEqual(await f.ok(page.$('#canvas-observation-download').href),Buffer.from(list));
});

test('旧备份未收录清单时可核对原字节，原路径离线或副本损坏会报告具体清单',async t=>{
 const f=await fixture(t),archive=await f.ok(f.projectPath+'/backup',{});
 const path=archive.files.find(file=>file.path.startsWith('reviewed-components/')&&file.path.includes('/list-')).path;
 const {digest,...body}=archive;
 const legacy={...body,files:archive.files.filter(file=>file.path!==path)};
 legacy.digest=sha(JSON.stringify(legacy));
 const {project:copy,recovery}=await f.ok('/api/project-import',{archive:legacy},201);
 const scope={projectId:copy.id,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const entry=new URL(f.url);entry.searchParams.set('projectId',copy.id);entry.searchParams.set('nodeId',f.source.id);
 const editor=await openEditorPage({origin:entry.href});t.after(()=>editor.dispose());
 await editor.click('#image-version-component-observation');
 const download=editor.$('#canvas-observation-download').href;
 assert.deepEqual(await f.ok(download),Buffer.from(list));
 assert.ok(!recovery.issues.some(issue=>issue.path===path));
 assert.equal((await f.call('/api/canvas/component-production/prepare',scope)).status,409);
 const backup=await f.ok('/api/projects/'+copy.id+'/backup',{});
 assert.ok(backup.files.some(file=>file.path===path&&file.sha256===sha(list)));
 const {project:withList}=await f.ok('/api/project-import',{archive:backup},201);
 const copiedFile=join(f.root,'projects',withList.id,path);
 await writeFile(copiedFile,'损坏的副本');
 const copiedDownload=download.replace(copy.id,withList.id);
 assert.equal((await f.call(copiedDownload)).status,409);
 await rm(copiedFile);
 assert.equal((await f.call(copiedDownload)).status,409);
 await rename(f.listPath,f.listPath+'.offline');
 const {issues}=await f.ok('/api/projects/'+copy.id+'/recovery-status');
 assert.ok(issues.some(issue=>issue.path===path&&issue.versionId===f.source.id&&issue.message));
});


test('旧批次仅回接已确认清单时完整备份可离线下载，原清单暂缺时保留登记信息',async t=>{
 const f=await fixture(t),batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.filePath}]});
 const [item]=batch.items,resume='/api/batch-workbench/'+batch.id+'/resume',original=list.replace('签到底板','工作台清单底板');
 await writeFile(f.listPath,original);
 const {entries:[entry]}=await f.ok(resume,{action:'register',kind:'list',itemId:item.id,filePath:f.listPath});
 await f.ok(resume,{action:'confirm',entryId:entry.id,sha256:sha(original),sourceSha256:item.version.sha256,
  evidence:'明确确认工作台五列清单',componentIds:['C01']});
 const attachments=f.projectPath+'/batch-attachments';
 const {previewDigest}=await f.ok(attachments+'/preview',{batchId:batch.id});
 const {attachments:[registered]}=await f.ok(attachments+'/apply',{batchId:batch.id,previewDigest,selections:[{itemId:item.id,pageId:f.pageId}]});
 assert.equal(registered.list.status,'confirmed');
 assert.deepEqual(registered.restorations,[]);
 await f.ok(f.projectPath+'/save',{});
 const path='image-version-canvas/evidence/'+sha(original)+'.md';
 const archive=await f.ok(f.projectPath+'/backup',{});
 assert.ok(archive.files.some(file=>file.path===path&&Buffer.from(file.base64,'base64').equals(Buffer.from(original))));
 const {project:copy}=await f.ok('/api/project-import',{archive},201);
 await rename(f.listPath,f.listPath+'.offline');
 const batchDirectory=join(f.root,'projects','.batch-workbench');
 await rename(batchDirectory,batchDirectory+'.offline');
 const url=new URL(f.origin);url.search=new URLSearchParams({projectId:copy.id,pageId:f.pageId});
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 await editor.click('#project-batch-results-open');
 const link=[...editor.$('#project-batch-attachment-rows').querySelectorAll('a')].find(link=>link.textContent==='查看组件清单');
 assert.deepEqual(await f.ok(link.href),Buffer.from(original));
 const missing=await f.ok(f.projectPath+'/backup',{});
 assert.ok(missing.omitted.some(item=>item.path===registered.list.url&&item.versionId===entry.id&&item.reason));
 const {recovery}=await f.ok('/api/project-import',{archive:missing},201);
 assert.ok(recovery.issues.some(issue=>issue.path===registered.list.url&&issue.versionId===entry.id));
});


test('重备份只清除已经按原登记摘要找回的清单缺项',async t=>{
 const f=await fixture(t),source=await attachVisual(f);
 await rename(f.listPath,f.listPath+'.offline');
 await rename(source.filePath,source.filePath+'.offline');
 const archive=await f.ok(f.projectPath+'/backup',{});
 const originalList=archive.omitted.find(item=>item.path.startsWith('reviewed-components/'));
 const originalVisual=archive.omitted.find(item=>item.path.endsWith('/image'));
 assert.equal(originalList.versionId,f.source.id);
 assert.equal(originalVisual.versionId,source.nodeId);
 const {project:copy}=await f.ok('/api/project-import',{archive},201),copyBase='/api/projects/'+copy.id;
 await rename(f.listPath+'.offline',f.listPath);
 const newArchive=await f.ok(copyBase+'/backup',{});
 assert.ok(newArchive.files.some(file=>file.path===originalList.path&&file.sha256===sha(list)));
 assert.ok(!newArchive.omitted.some(item=>item.path===originalList.path));
 assert.ok(newArchive.omitted.some(item=>item.path===originalVisual.path));
 const {recovery}=await f.ok('/api/project-import',{archive:newArchive},201);
 assert.ok(!recovery.issues.some(issue=>issue.path===originalList.path));
 assert.ok(recovery.issues.some(issue=>issue.path===originalVisual.path));
 await rename(source.filePath+'.offline',source.filePath);
 const recovered=await f.ok(copyBase+'/backup',{});
 assert.ok(recovered.files.some(file=>file.sha256===sha(source.visualBytes)&&file.path.startsWith('image-version-canvas/evidence/')));
 assert.ok(!recovered.omitted.some(item=>item.path===originalVisual.path));
 assert.ok(!(await f.ok(copyBase+'/recovery-status')).issues.some(issue=>issue.path===originalVisual.path));
});

test('跨图版继承已审核素材、手动替换与文字布局，独立修订可回退且不带授权',async t=>{
 const f=await fixture(t),restoration='/api/canvas/component-restoration',inherit='/api/canvas/component-inheritance';
 const {projectId,pageId}=f,original={projectId,pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const artifact=await qualifyRestorationComponent({ok:f.ok,...original,directory:f.root});
 const generate=async(target,layoutMode='update')=>{
  const {restoration:plan}=await f.ok(restoration+'/state?'+new URLSearchParams({...target,layoutMode}));
  assert.ok(plan.versionId,JSON.stringify(plan.issues));
  const {revision}=await f.ok(f.projectPath);
  const {nodeId}=await f.ok(restoration+'/generate-node',{...target,layoutMode,nodeId:target.sourceVersionId,imageVersionId:target.sourceVersionId,versionId:plan.versionId,revision});
  return (await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 };
 const layer=await generate(original);
 const {layout:{layers:[image,text]}}=await f.ok(layer.preview.layoutUrl);
 const local=solidPng(55,39,160),id=randomUUID(),groupId=randomUUID();
 await f.ok(f.route+'/nodes/'+layer.id+'/versions/'+layer.versionId+'/save',{operationId:randomUUID(),
  images:[{id,componentId:image.componentId,png:local.toString('base64')}],
  groups:[{id:groupId,name:'手动组',visible:true,locked:false}],
  layers:[{...image,versionId:id,x:9,rotation:17,locked:true,visible:false,groupId},{...text,content:'人工标题',groupId}]});
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'新图.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId},data={...target,fromId:f.source.id,fromRevision:f.revisionId};
 const {sources,layouts}=await f.ok(inherit+'/choices',target);
 assert.equal(sources[0].id,f.source.id);
 const without=await f.ok(inherit+'/preview',data);
 assert.equal(without.items[0].asset.sha256,artifact.sha256);
 assert.ok(layouts.some(l=>l.nodeId===layer.id&&!l.current&&l.versionId===layer.versionId));
 const historical=await f.ok(inherit+'/preview',{...data,layoutId:layer.versionId});
 assert.equal(historical.items[0].asset.sha256,artifact.sha256);
 data.layoutId=layouts.find(l=>l.nodeId===layer.id&&l.current).versionId;
 const plan=await f.ok(inherit+'/preview',data);
 const [item]=plan.items;
 assert.equal(item.kind,'same');assert.equal(item.action,'reuse');
 assert.equal(item.asset.kind,'manual');assert.equal(item.asset.sha256,sha(local));
 const apply={...data,digest:plan.digest,decisions:[{uid:item.uid,action:'reuse'}]};
 await f.ok(inherit+'/apply',{...apply,digest:'invalid'},409);
 const {revisionId}=await f.ok(inherit+'/apply',apply);
 const next=await f.ok(observation+'/prepare',target);
 assert.equal(next.list.id,revisionId);assert.deepEqual(next.list.approvals,[]);
 assert.deepEqual(next.list.observations[0].referenceBBox,panel.referenceBBox);
 assert.equal(next.list.observations[0].sourceReferenceId,referenceId);
 assert.equal(next.list.inheritance.items[0].uid,item.uid);
 const drafted=await generate({...target,componentRevision:revisionId});
 const result=await f.ok(drafted.preview.layoutUrl);
 const [a,b]=result.layout.layers;
 assert.deepEqual([a.x,a.rotation,a.locked,a.visible,b.content],[9,17,true,false,'人工标题']);
 assert.deepEqual(await f.ok(result.assets[0].url),local);
 assert.equal(result.layout.groups[0].name,'手动组');
 const rebuilt=await generate({...target,componentRevision:revisionId},'rebuild');
 assert.notEqual(rebuilt.id,drafted.id);
 const reset=await f.ok(rebuilt.preview.layoutUrl);
 assert.deepEqual(reset.layout.layers.map(l=>l.x),[4,4]);
 const again=await f.ok(inherit+'/preview',data);
 const second=await f.ok(inherit+'/apply',{...apply,digest:again.digest,decisions:[{uid:item.uid,action:'generate'}]});
 assert.notEqual(second.revisionId,revisionId);
 const current=(await f.ok(observation+'/prepare',target)).list;
 const undo=await f.ok(observation+'/change-members',{...target,sourceSha256:next.source.sha256,componentRevision:current.id,
  listSha256:current.listSha256,observationVersion:current.observationVersion,operation:'restore',restoreRevisionId:revisionId});
 const restored=(await f.ok(observation+'/prepare',target)).list;
 assert.equal(restored.id,undo.revisionId);assert.equal(restored.inheritance.items[0].action,'reuse');
 assert.deepEqual((await f.ok(observation+'/prepare',original)).list.observations[0].referenceBBox,panel.referenceBBox);
 assert.equal((await f.ok('/api/canvas/component-production/state?'+new URLSearchParams({...target,componentRevision:undo.revisionId}))).runs.length,0);
 const remove=f.route+'/delete-node',node={nodeId:f.source.id,versionId:f.source.versionId};
 const child={nodeId:layer.id,versionId:data.layoutId};
 const childDeletion=await f.ok(remove+'?'+new URLSearchParams(child));
 assert.equal(childDeletion.reason,null);
 await f.ok(remove,{...child,revision:childDeletion.revision});
 const deletion=await f.ok(remove+'?'+new URLSearchParams(node));
 assert.equal(deletion.reason,null);
 await f.ok(remove,{...node,revision:deletion.revision});
 const detached=await generate({...target,componentRevision:undo.revisionId});
 const independent=await f.ok(detached.preview.layoutUrl);
 assert.deepEqual(await f.ok(independent.assets[0].url),local);
 assert.equal(independent.layout.layers[0].x,9);
});

async function inheritedAnalysis(t,reply){
 const requests=[];
 const remote=analysisProvider(body=>{
  const details=JSON.parse(body.input[1].content[0].text);
  requests.push(details);
  return {components:reply(details.targets,requests.length),ordinaryTexts:[]};
 });
 const f=await fixture(t,remote),selection=await enableAnalysis(f,remote);
 const {projectId,pageId}=f,png=solidPng(80,60,90).toString('base64');
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'增量.png',role:'structure',canvasAction:'replace',png});
 const target={projectId,pageId,sourceVersionId:referenceId},source={...target,sourceVersionId:f.source.id};
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,options:{auto:false}};
 const path='/api/canvas/component-inheritance/';
 const preview=await f.ok(path+'preview',data);
 await f.ok(path+'apply',{...data,digest:preview.digest,decisions:preview.items.map(({uid})=>({uid,action:'generate'}))});
 const read=()=>readAnalysis(f,target);
 const scope=list=>({...target,sourceSha256:sha(Buffer.from(png,'base64')),componentRevision:list.id,
  listSha256:list.listSha256,observationVersion:list.observationVersion});
 const submit=(canvas,status=202)=>f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},status);
 const edit=(list,operation,fields={},status)=>f.ok(observation+'/change-members',{...scope(list),operation,...fields},status);
 return {f,target,source,requests,read,scope,submit,edit};
}

test('增量识别仅提交选中的新增项，保留人工调整、独立文字、未选变化项与原图清单',async t=>{
 const appearance={structure:'双层描边',color:'蓝色',material:'金属',direction:'向右',effects:'排除背后光晕',bounds:'实体外沿'};
 const {f,source,target,read,edit,submit,scope,requests}=await inheritedAnalysis(t,([row])=>
  [{...recognizedPanel,id:row.id,englishName:row.englishName,appearance,
   instanceDetails:[{owner:'sign-in-panel',ownerInstance:0,z:6}]}]);
 const original=await readAnalysis(f,source);
 await edit((await read()).lists.at(-1),'add');
 const box=[1,3,41,24];
 await f.ok(observation+'/save-position',{...scope((await read()).lists.at(-1)),componentId:'C01',referenceBBox:box,evidence:'人工核对底板',z:5});
 const {recognitionScope:canvas,lists}=await read(),before=lists.at(-1);
 const [first,second]=canvas.changes;
 for(const changes of [[],[first,first],[{...second,id:'C03'}]])await submit({...canvas,changes},409);
 await submit({...canvas,changes:[second]});
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 assert.deepEqual(requests.map(r=>r.targets.map(row=>row.id)),[['C02']]);
 assert.deepEqual(requests[0].references,[{id:'C01',englishName:'sign-in-panel',referenceBBox:box,z:5}]);
 assert.equal(requests[0].canvas.sourceVersionId,target.sourceVersionId);
 assert.equal(requests[0].workflow.fingerprint,task.workflow.fingerprint);
 assert.equal((await read()).lists.at(-1).id,before.id);
 await edit(before,'recognize',{taskId:task.id});
 const after=await read(),next=after.lists.at(-1);
 assert.deepEqual(after.recognitionScope.changes,[first]);
 assert.equal(next.version,before.version+1);
 assert.deepEqual(next.rows[0],before.rows[0]);
 const prior=next.observations.find(o=>o.componentId==='C01');
 assert.deepEqual([prior.referenceBBox,prior.z,prior.evidence],[box,5,'人工核对底板']);
 assert.deepEqual(next.inheritance.items[0],before.inheritance.items[0]);
 assert.deepEqual(next.ordinaryTexts,before.ordinaryTexts);
 assert.equal(next.rows[1].name,recognizedPanel.name);
 const updated=next.observations.find(o=>o.componentId==='C02');
 assert.deepEqual(updated.appearance,appearance);
 assert.deepEqual(updated.instanceDetails,[{owner:'sign-in-panel',ownerInstance:0,z:6}]);
 assert.deepEqual(updated.referenceBBox,recognizedPanel.referenceBBox);
 assert.deepEqual(next.approvals,[]);
 assert.deepEqual((await readAnalysis(f,source)).lists,original.lists);
});

test('增量识别面板可调整范围并取消，重开核对后仅预选已核实的制作项',async t=>{
 const {f,target,edit,read,requests}=await inheritedAnalysis(t,([row])=>[{...recognizedPanel,id:row.id,englishName:row.englishName}]);
 await edit((await read()).lists.at(-1),'add');
 const prior=(await read()).lists.at(-1);
 const url=new URL(f.url);
 url.searchParams.set('componentSource',target.sourceVersionId);
 const open=async()=>{
  const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
  const obs=key=>page.$('#canvas-observation-'+key);
  await page.waitFor(()=>obs('member-C02'));
  return {obs,click:key=>page.click('#canvas-observation-'+key)};
 };
 const first=await open();
 await first.click('recognize');
 const choose=(id,checked)=>{
  const input=first.obs('analysis-member-'+id);
  assert.ok(input,'应提供 '+id+' 的分析勾选框');
  input.checked=checked;input.onchange();
 };
 choose('C01',false);choose('C02',false);
 assert.equal(first.obs('analysis-submit').disabled,true);
 choose('C02',true);
 assert.equal(first.obs('analysis-submit').disabled,false);
 assert.match(first.obs('analysis-info').textContent,/仅更新 C02/);
 await first.click('analysis-cancel');
 assert.equal(requests.length,0);
 await first.click('recognize');
 choose('C01',false);
 await first.click('analysis-submit');
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 assert.deepEqual(requests[0].targets.map(r=>r.id),['C02']);
 const second=await open();
 await second.click('recognize');
 assert.match(second.obs('analysis-info').textContent,/仅更新 C02/);
 await second.click('analysis-cancel');
 assert.equal((await read()).lists.at(-1).id,prior.id);
 await second.click('recognize');
 await second.click('analysis-submit');
 assert.equal(second.obs('analysis').open,false,second.obs('analysis-notice').textContent);
 assert.equal(second.obs('member-C01').checked,false);
 assert.equal(second.obs('member-C02').checked,true);
 assert.equal(second.obs('changes').disabled,true);
 assert.equal(second.obs('recognize').hidden,false);
 assert.deepEqual((await read()).lists.at(-1).approvals,[]);
});

test('增量识别核对一致时保留当前修订，拒绝空范围和覆盖并发修改',async t=>{
 const {f,target,read,edit,submit,scope,requests}=await inheritedAnalysis(t,([row])=>[{
  ...row,evidence:'核对底板在所选图版上的位置',artworkTexts:[]
 }]);
 const before=await read(),list=before.lists.at(-1);
 await submit(before.recognitionScope);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 await f.ok(observation+'/save-position',{...scope(list),componentId:'C01',referenceBBox:[5,3,34,25],evidence:panel.evidence});
 await edit(list,'recognize',{taskId:task.id},409);
 const revised=await read(),manual=revised.lists.at(-1);
 assert.equal(manual.id,list.id);
 assert.deepEqual(manual.observations[0].referenceBBox,[5,3,34,25]);
 await submit(revised.recognitionScope);
 const current=await resultFor(f,target);
 assert.equal(current.status,'completed',current.message);
 await edit(manual,'recognize',{taskId:current.id});
 const saved=await read(),latest=saved.lists.at(-1);
 assert.equal(latest.id,manual.id);
 assert.equal(saved.lists.length,before.lists.length);
 assert.deepEqual(latest.observations,manual.observations);
 assert.deepEqual(latest.approvals,[]);
 assert.deepEqual(saved.recognitionScope.changes,[]);
 await submit(saved.recognitionScope,409);
 assert.equal(requests.length,2);
});

test('增量识别拒绝漏项和越界，疑问项经单独处理后才允许制作',async t=>{
 const {f,target,read,edit,scope,submit}=await inheritedAnalysis(t,(targets,n)=>{
  const uncertain={...recognizedPanel,question:'外圈是否属于底板？'};
  const added={...recognizedPanel,id:'C02',englishName:targets[1]?.englishName??'custom-2',name:'签到角标'};
  return n===1?[uncertain]:[uncertain,added];
 });
 await edit((await read()).lists.at(-1),'add');
 const {recognitionScope:canvas,lists}=await read();
 const prior=lists.at(-1);
 for(const [changes,error] of [[canvas.changes,/C02.*缺少/],[[canvas.changes[0]],/C02.*超出/]]){
  await submit({...canvas,changes});
  const failed=await resultFor(f,target);
  assert.equal(failed.status,'failed');
  assert.match(failed.message,error);
  assert.equal((await read()).lists.at(-1).id,prior.id);
 }
 await submit(canvas);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 await edit(prior,'recognize',{taskId:task.id});
 const next=(await read()).lists.at(-1);
 const confirm=(list,componentIds,status)=>f.ok(observation+'/confirm',{...scope(list),intent:'production',componentIds,
  attemptPolicy:'stop-on-first-failure',callLimit:componentIds.length},status);
 await confirm(next,['C01'],409);
 const url=new URL(f.url);
 url.searchParams.set('componentSource',target.sourceVersionId);
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const obs=key=>page.$('#canvas-observation-'+key);
 await page.waitFor(()=>obs('member-C02'));
 assert.equal(obs('member-C01').checked,false);
 assert.equal(obs('member-C02').checked,true);
 await page.click('#canvas-observation-changes');
 assert.match(obs('scope').textContent,/C02 签到角标.*上限 1 次.*最多新增生图 1 次/);
 assert.match(obs('scope').textContent,/待确认.*C01 签到新底板/);
 assert.deepEqual((await read()).lists.at(-1).approvals,[]);
 await edit(next,'resolve',{componentId:'C01',action:'generate'});
 const resolved=(await read()).lists.at(-1);
 await confirm(resolved,['C01','C02']);
 const [approval]=(await read()).lists.at(-1).approvals;
 assert.deepEqual(approval.componentCallLimits,{C01:1,C02:1});
 assert.equal(approval.callLimit,2);
});

test('增量识别与再次继承均沿用手动删除记录，保留历史清单',async t=>{
 const {f,target,read,edit,submit,requests}=await inheritedAnalysis(t,([row])=>
  [{...recognizedPanel,id:row.id,englishName:row.englishName,name:'签到角标'}]);
 const original=(await read()).lists.at(-1);
 await edit(original,'add');
 await edit((await read()).lists.at(-1),'remove',{componentId:'C01'});
 const {recognitionScope:canvas,lists}=await read();
 await submit(canvas);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 assert.ok(requests[0].canvas.excluded.some(row=>row.englishName==='sign-in-panel'));
 await edit(lists.at(-1),'recognize',{taskId:task.id});
 const saved=await read();
 assert.equal(saved.lists.at(-1).rows.length,1);
 assert.equal(saved.lists.at(-1).rows[0].name,'签到角标');
 assert.deepEqual(saved.lists[0].rows,original.rows);
 const preview=data=>f.ok('/api/canvas/component-inheritance/preview',{...target,fromId:f.source.id,
  fromRevision:f.revisionId,options:{auto:false},...data});
 const again=await preview();
 assert.ok(!again.items.some(row=>row.key==='sign-in-panel'));
 await f.ok('/api/canvas/component-inheritance/apply',{...target,fromId:f.source.id,fromRevision:f.revisionId,
  options:{auto:false},digest:again.digest,decisions:[]},409);
 assert.equal((await read()).lists.at(-1).id,saved.lists.at(-1).id);
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'第三张.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const inherited=await preview({sourceVersionId:referenceId,fromId:target.sourceVersionId,fromRevision:saved.lists.at(-1).id,options:{auto:false,manual:false}});
 assert.ok(!inherited.items.some(row=>row.key==='sign-in-panel'));
});

test('跨图版继承缺素材时保护待确认项，可恢复失败的写入并按新范围确认制作',async t=>{
 const remote=analysisProvider(()=>({components:[recognizedPanel],ordinaryTexts:[]}));
 const f=await fixture(t,remote),inherit='/api/canvas/component-inheritance';
 const selection=await enableAnalysis(f,remote);
 const {projectId,pageId}=f;
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'目标.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId};
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,options:{auto:false}};
 const preview=await f.ok(inherit+'/preview',data);
 const [{uid,action,asset}]=preview.items;
 assert.equal(action,'review');assert.equal(asset,undefined);
 const apply={...data,digest:preview.digest,decisions:[{uid,action}]};
 await f.ok(inherit+'/apply',{...apply,decisions:[{uid,action:'reuse'}]},400);
 await f.ok(inherit+'/apply',apply);
 const read=()=>f.ok(observation+'/prepare',target);
 const scope=({list,source})=>({...target,componentRevision:list.id,sourceSha256:source.sha256,listSha256:list.listSha256,observationVersion:list.observationVersion});
 const before=await read(),limits={intent:'production',callLimit:1,componentIds:['C01'],attemptPolicy:'stop-on-first-failure'};
 await f.ok(observation+'/confirm',{...scope(before),...limits},409);
 const retry=await f.ok(inherit+'/preview',data);
 const request={...apply,digest:retry.digest};
 const backup=before.list.filePath.replace(/\.md$/,'.rev-1.md');
 await writeFile(backup,'保留现有文件',{flag:'wx'});
 await f.ok(inherit+'/apply',request,409);
 await rename(backup,backup+'.saved');
 await f.ok(inherit+'/apply',request);
 const pending=await read();
 assert.equal(pending.list.version,2);
 await f.ok(observation+'/change-members',{...scope(pending),operation:'resolve',componentId:'C01',action:'generate'});
 const unrecognized=await read();
 await f.ok(observation+'/confirm',{...scope(unrecognized),...limits},409);
 const {recognitionScope:canvas}=await readAnalysis(f,target);
 await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas:{...canvas,changes:null}},409);
 await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
 const analysis=await resultFor(f,target);
 assert.equal(analysis.status,'completed',analysis.message);
 await f.ok(observation+'/change-members',{...scope(unrecognized),operation:'recognize',taskId:randomUUID()},409);
 await f.ok(observation+'/confirm',{...scope(unrecognized),...limits},409);
 await f.ok(observation+'/change-members',{...scope(unrecognized),operation:'recognize',taskId:analysis.id});
 const ready=await read();
 assert.equal(ready.list.rows[0].name,recognizedPanel.name);
 assert.deepEqual(ready.list.observations[0].referenceBBox,recognizedPanel.referenceBBox);
 assert.equal(ready.list.artworkTexts[0].content,'签到');
 assert.equal(ready.list.inheritance.items[0].uid,uid);
 assert.equal(ready.list.inheritance.items[0].action,'generate');
 const prepare='/api/canvas/component-production/prepare';
 await f.ok(prepare,scope(ready),409);
 await f.ok(observation+'/confirm',{...scope(ready),...limits});
 const [approval]=(await read()).list.approvals;
 const approved=await f.ok(prepare,{...scope(ready),componentApproval:approval.id});
 assert.equal(approved.approval.callLimit,1);
 assert.deepEqual(approved.target.componentIds,['C01']);
 const production='/api/canvas/component-production/';
 const {taskId,packageSha256}=await f.ok(production+'handoff',{...scope(ready),componentApproval:approval.id});
 const execute=(actor,action)=>f.ok(production+'execute',{actor,action,taskId,packageSha256});
 assert.equal((await execute(randomUUID(),'assign')).fork_turns,'none');
 const worker=randomUUID(),taken=await execute(worker,'take');
 assert.equal(taken.workflow.fingerprint,approval.workflow.fingerprint);
 assert.deepEqual(taken.scope,['C01']);
 assert.equal(taken.callLimit,1);
 await execute(worker,'release');
 // 模拟本地账本已记录的失败，确认不会沿用耗尽的额度或重复授权。
 const root=join(f.root,'projects','.canvas-component-production'),requestId=sha('failed');
 await mkdir(root,{recursive:true});
 await writeFile(join(root,projectId+'_'+pageId+'_'+requestId+'.json'),JSON.stringify({requestId,target:approved.target,
  registeredAt:new Date().toISOString(),summary:{failed:['C01']},members:[{componentId:'C01',stageComponentId:'C01',status:'needs-attention'}]}));
 await f.ok(observation+'/confirm',{...scope(ready),...limits});
 await f.ok(observation+'/confirm',{...scope(ready),...limits});
 const approvals=(await read()).list.approvals;
 assert.equal(approvals.length,2);
 assert.notEqual(approvals[1].id,approval.id);
 assert.deepEqual(approvals[1].retryOf,[requestId]);
 await f.ok(observation+'/change-members',{...scope(ready),operation:'add'});
 const added=await read();
 assert.equal(added.list.inheritance.items.at(-1).action,'generate');
 assert.equal(added.list.inheritance.items.at(-1).kind,'added');
 assert.deepEqual(added.list.approvals,[]);
 await f.ok(observation+'/change-members',{...scope(added),operation:'remove',componentId:'C01'});
 const remaining=await read();
 assert.equal(remaining.list.rows[0].id,'C01');
 assert.equal(remaining.list.inheritance.items[0].uid,added.list.inheritance.items.at(-1).uid);
 assert.notEqual(remaining.list.inheritance.items[0].uid,uid);
});

test('清单增删后自动带入同一图版已审核的 PNG，只对连续且定义相同的组件复用',async t=>{
 const f=await fixture(t),{projectId,pageId}=f;
 const original={projectId,pageId,sourceVersionId:f.source.id};
 const asset=await qualifyRestorationComponent({ok:f.ok,...original,componentRevision:f.revisionId,directory:f.root});
 async function edit(operation,componentId){
  const {list,source}=await f.ok(observation+'/prepare',original);
  return f.ok(observation+'/change-members',{...original,componentRevision:list.id,sourceSha256:source.sha256,
   listSha256:list.listSha256,observationVersion:list.observationVersion,operation,componentId});
 }
 const {revisionId}=await edit('add');
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'目标.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId},payload={...target,fromId:f.source.id,fromRevision:revisionId};
 const base='/api/canvas/component-inheritance/';
 const plan=await f.ok(base+'preview',payload);
 assert.equal(plan.items[0].action,'reuse');
 assert.equal(plan.items[0].asset.sha256,asset.sha256);
 assert.equal(plan.items[0].asset.revisionId,f.revisionId);
 assert.equal(plan.items[1].asset,undefined);
 await f.ok(base+'apply',{...payload,digest:plan.digest,decisions:plan.items.map(({uid,action})=>({uid,action}))});
 const saved=(await f.ok(observation+'/prepare',target)).list;
 assert.equal(saved.inheritance.items[0].asset.sha256,asset.sha256);
 assert.equal(saved.rows.length,2);
 const removed=await edit('remove','C01');
 const after=await f.ok(base+'preview',{...payload,fromRevision:removed.revisionId});
 assert.equal(after.items[0].id,'C01');
 assert.equal(after.items[0].asset,undefined);
});

test('继承引导区分未变化与缺少 PNG，回到组件观察后单独确认制作范围',async t=>{
 const remote=analysisProvider(()=>({components:[recognizedPanel],ordinaryTexts:[]}));
 const f=await fixture(t,remote);
 await enableAnalysis(f,remote);
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'新版.png',role:'structure',
  canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 const get=key=>page.$('#inherit-'+key),obs=key=>page.$('#canvas-observation-'+key);
 await page.click('#image-version-node-'+referenceId);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-inherit');
 assert.equal(get('settings').open,false);
 assert.equal(get('new').getAttribute('aria-pressed'),'true');
 assert.match(get('summary').textContent,/0 项变化，1 项未变化/);
 assert.equal(get('warning').hidden,false);
 assert.match(get('apply').textContent,/继承 1 个组件.*不消耗/);
 await page.click('#inherit-find');
 assert.match(get('results').children[0].textContent,/未找到匹配/);
 get('filter').value='missing';get('filter').onchange();
 await page.click('#inherit-remake');
 assert.equal(get('later').textContent,'1 项');
 await page.click('#inherit-apply');
 assert.equal(obs('incremental').hidden,false);
 assert.equal(obs('member-C01').checked,false);
 assert.equal(obs('changes').disabled,true);
 await page.click('#canvas-observation-changes');
 assert.equal(obs('making').hidden,true);
 await page.click('#canvas-observation-recognize');
 assert.match(obs('analysis-info').textContent,/仅更新 C01/);
 assert.equal(obs('analysis-submit').disabled,false,obs('analysis-notice').textContent);
 await page.click('#canvas-observation-analysis-submit');
 assert.equal(obs('analysis').open,false,obs('analysis-notice').textContent);
 const result=await resultFor(f,{projectId:f.projectId,pageId:f.pageId,sourceVersionId:referenceId});
 assert.equal(result.status,'completed',result.message);
 await page.poll();
 assert.equal(obs('changes').disabled,true);
 assert.match(obs('recognize').textContent,/核对识别结果/);
 await page.click('#canvas-observation-recognize');
 assert.equal(obs('analysis-preview').children[0].children.length,2);
 await page.click('#canvas-observation-analysis-submit');
 assert.equal(obs('changes').disabled,false,obs('analysis-notice').textContent);
 await page.click('#canvas-observation-changes');
 assert.equal(obs('intent').value,'production');
 assert.equal(obs('limit').value,'1');
 assert.equal(obs('making').hidden,false);
 assert.match(obs('scope').textContent,/选定 1 项/);
 const {list}=await f.ok(observation+'/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:referenceId});
 assert.deepEqual(list.approvals,[]);
 await page.click('#canvas-observation-undo');
 assert.equal(obs('changes').disabled,true);
 await page.click('#canvas-observation-redo');
 assert.equal(obs('changes').disabled,false);
 await page.click('#canvas-observation-undo');
 await page.click('#canvas-observation-undo');
 assert.equal(obs('incremental').hidden,true);
 await page.click('#canvas-observation-redo');
 assert.equal(obs('incremental').hidden,false);
});

test('订阅识别使用选中图版，拒绝越界结果，首次应用后可撤销重做',async t=>{
 const requests=[];
 const remote=analysisProvider(body=>{
  requests.push(body);
  return {components:[requests.length===1?{...recognizedPanel,layer:'签到弹窗',referenceBBox:[0,0,9999,10]}:
    {...recognizedPanel,layer:'签到弹窗',repeatBoxes:[[44,5,73,28]],question:'右侧是否被相邻奖励格遮住？',
     appearance:{structure:'双层描边',color:'蓝色',material:'金属',direction:'向右',effects:'不包含背后光晕',bounds:'实体宽 29，排除两边空白'}}],
   ordinaryTexts:[{content:'时间',layer:'签到弹窗',classification:'variable',referenceBBox:[1,35,25,42],
    style:{color:'#ecad66',stroke:{width:2,color:'#381101'},shadow:{color:'#120301',blur:1,offsetX:0,offsetY:1}}}]};
 });
 const f=await fixture(t,remote);
 await enableAnalysis(f,remote);
 const png=solidPng(85,60,85).toString('base64');
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId:f.pageId,name:'新底板.png',role:'structure',canvasAction:'replace',png});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:referenceId};
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 const obs=key=>page.$('#canvas-observation-'+key),click=key=>page.click('#canvas-observation-'+key);
 await page.click('#image-version-node-'+referenceId);
 await page.click('#image-version-component-observation');
 for(const expected of ['failed','completed']){
  await click('start-analysis');
  obs('analysis-layer').value='签到弹窗';
  obs('analysis-exclude').value='背后主界面、货币栏';
  await click('analysis-submit');
  assert.equal(obs('analysis').open,false,obs('analysis-notice').textContent);
  const task=await resultFor(f,target);
  assert.equal(task.status,expected,task.message);
  const {workflow,canvas}=JSON.parse(requests.at(-1).input[1].content[0].text);
  assert.equal(workflow?.name,'black-white-pair-ui-assets');
  assert.deepEqual(canvas.target,{layer:'签到弹窗',exclude:['背后主界面','货币栏']});
  if(expected==='failed')assert.match(task.message,/C01.*越界/);
  assert.deepEqual(task.workflow,workflow);
  assert.equal(canvas.sourceVersionId,referenceId);
  assert.equal(canvas.sourceSha256,sha(Buffer.from(png,'base64')));
  for(const name of ['component-identification','component-knowledge-base','component-fidelity','production-quality']){
   const filename='references/'+name+'.md';
   const original=await readFile(new URL('../../resources/component-workflow/'+workflow.version+'/'+filename,import.meta.url));
   assert.equal(workflow.files[filename],sha(original));
   assert.ok(requests.at(-1).input[0].content.includes(original.toString().split(/\r?\n\r?\n/)[1]));
  }
  assert.equal(requests.at(-1).input[1].content[1].image_url,'data:image/png;base64,'+png);
  assert.equal((await readAnalysis(f,target)).lists.length,0);
  await page.poll();
 }
 await click('start-analysis');
 assert.equal(obs('analysis-submit').textContent,'应用识别结果');
 await click('analysis-again');
 assert.equal(obs('analysis-submit').textContent,'确认并开始识别');
 await click('analysis-cancel');
 await click('start-analysis');
 await click('analysis-submit');
 assert.equal(obs('analysis').open,false,obs('analysis-notice').textContent);
 const latest=async()=>(await readAnalysis(f,target)).lists.at(-1);
 assert.equal((await latest()).rows[0].name,recognizedPanel.name);
 assert.equal((await latest()).ordinaryTexts[0].classification,'variable');
 assert.equal((await latest()).observations[0].appearance.bounds,'实体宽 29，排除两边空白');
 assert.equal((await latest()).observations[0].question,'右侧是否被相邻奖励格遮住？');
 assert.equal((await latest()).analysisTarget.layer,'签到弹窗');
 assert.deepEqual((await latest()).observations[0].repeatBoxes,[[44,5,73,28]]);
 assert.equal((await latest()).ordinaryTexts[0].style.shadow.color,'#120301');
 await click('undo');
 assert.equal((await latest()).rows.length,0);
 await click('redo');
 assert.equal((await latest()).rows.length,1);
 assert.equal(requests.length,2);
});

test('订阅识别在浏览器中只更新待制作项，保留其余组件和独立文字',browserTestOptions,async t=>{
 let targets;
 const remote=analysisProvider(body=>{
  targets=JSON.parse(body.input[1].content[0].text).targets;
  return {components:[{...recognizedPanel,id:'C02',englishName:targets[0].englishName}],ordinaryTexts:[]};
 });
 const f=await fixture(t,remote);
 await enableAnalysis(f,remote);
 const {projectId,pageId}=f;
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'新增按钮.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId},data={...target,fromId:f.source.id,fromRevision:f.revisionId};
 const path='/api/canvas/component-inheritance';
 const preview=await f.ok(path+'/preview',data);
 await f.ok(path+'/apply',{...data,digest:preview.digest,decisions:preview.items.map(({uid})=>({uid,action:'missing'}))});
 const {source,list}=await f.ok(observation+'/prepare',target);
 await f.ok(observation+'/change-members',{...target,sourceSha256:source.sha256,componentRevision:list.id,
  listSha256:list.listSha256,observationVersion:list.observationVersion,operation:'add'});
 const profile=await mkdtemp(join(tmpdir(),'ls-recognition-browser-'));
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 if(!edge)return;
 const field=key=>'document.getElementById("canvas-observation-'+key+'")';
 async function click(el){
  await edge.wait(el+'?.getClientRects().length && !'+el+'.disabled',400);
  await edge.evaluate(el+'.click()');
 }
 await edge.call('Page.navigate',{url:f.url.href});
 await click('document.getElementById("image-version-node-'+referenceId+'")');
 await click('document.getElementById("image-version-component-observation")');
 await click(field('recognize'));
 assert.equal(await edge.evaluate(field('all-pending')+'.disabled'),true);
 assert.equal(await edge.evaluate(field('changes')+'.disabled'),true);
 await click(field('analysis-submit'));
 await edge.wait(field('recognize')+'.textContent.includes("核对识别结果")',400);
 await click(field('recognize'));
 assert.match(await edge.evaluate(field('analysis-preview')+'.innerText'),/签到新底板/);
 assert.equal(await edge.evaluate(field('changes')+'.disabled'),true);
 await click(field('analysis-submit'));
 await click(field('changes'));
 assert.equal(await edge.evaluate(field('member-C01')+'.checked'),false);
 assert.equal(await edge.evaluate(field('member-C02')+'.checked'),true);
 assert.match(await edge.evaluate(field('resize-summary')+'.textContent'),/继承时.*当前/);
 assert.equal(await edge.evaluate(field('select-count')+'.textContent'),'已选 1 / 2');
 await click(field('all-pending'));
 assert.equal(await edge.evaluate(field('limit')+'.value'),'2');
 assert.equal(await edge.evaluate(field('member-C01')+'.checked'),true);
 await click(field('select-none'));
 assert.equal(await edge.evaluate(field('confirm')+'.disabled'),true);
 assert.equal(await edge.evaluate(field('select-count')+'.textContent'),'已选 0 / 2');
 await click(field('select-all'));
 await click(field('prepare-selected'));
 assert.equal(await edge.evaluate(field('select-count')+'.textContent'),'已选 2 / 2');
 assert.equal(await edge.evaluate(field('confirm')+'.disabled'),false);
 assert.equal((await readAnalysis(f,target)).lists.at(-1).approvals.length,0);
 await click(field('confirm'));
 await edge.wait(field('approvals')+'.children.length===1',400);
 const [approval]=(await readAnalysis(f,target)).lists.at(-1).approvals;
 assert.deepEqual(approval.componentIds,['C01','C02']);
 assert.equal(approval.callLimit,2);
 assert.deepEqual(targets.map(row=>row.id),['C02']);
 const updated=(await f.ok(observation+'/prepare',target)).list;
 assert.deepEqual(updated.ordinaryTexts,list.ordinaryTexts);
 assert.deepEqual(updated.rows[0],list.rows[0]);
 assert.deepEqual(updated.observations.find(r=>r.componentId==='C01').referenceBBox,panel.referenceBBox);
 assert.deepEqual(updated.observations.find(r=>r.componentId==='C02').referenceBBox,recognizedPanel.referenceBBox);
});

test('规则变动后新请求读取更新原文，旧请求仍按原工作流校验和保存清单',async t=>{
 const installed=createWorkflowRuntime();
 const first=await installed.requireBundledWorkflow('black-white-pair-ui-assets');
 const root=await mkdtemp(join(tmpdir(),'layerscene-analysis-'));
 t.after(()=>rm(root,{force:true,recursive:true}));
 await cp(first.root,root,{recursive:true});
 const path='references/component-identification.md',marker='额外检查按钮边缘刻线';
 const bytes=await readFile(join(root,path),'utf8')+'\n'+marker;
 await writeFile(join(root,path),bytes);
 const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
 manifest.version+='-sample';
 manifest.files[path]=sha(bytes);
 await writeFile(join(root,'manifest.json'),JSON.stringify(manifest));
 const fingerprint=sha(JSON.stringify(Object.fromEntries(Object.entries(manifest.files).sort(([a],[b])=>a<b?-1:1))));
 const second={version:manifest.version,root,fingerprint};
 const runtime=createWorkflowRuntime({releases:[first,second]});
 let selected=first;
 const resolve=runtime.requireBundledWorkflow;
 runtime.requireBundledWorkflow=(name,expected)=>resolve(name,expected??selected);
 const requests=[];
 const remote=analysisProvider(body=>{requests.push(body);return {components:[recognizedPanel],ordinaryTexts:[]};});
 const f=await fixture(t,remote,{runtime});
 const selection=await enableAnalysis(f,remote);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const submit=async()=>{
  const {recognitionScope:canvas}=await readAnalysis(f,target);
  await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
  const analysis=await resultFor(f,target);
  assert.equal(analysis.status,'completed',analysis.message);
  return analysis;
 };
 const old=await submit();
 selected=second;
 const {source,list}=await f.ok(observation+'/prepare',target);
 await f.ok(observation+'/change-members',{...target,operation:'recognize',taskId:old.id,componentRevision:list.id,
  sourceSha256:source.sha256,listSha256:list.listSha256,observationVersion:list.observationVersion});
 const current=await submit();
 assert.equal(requests[0].input[0].content.includes(marker),false);
 assert.match(requests[0].input[0].content,/counterclockwise 之一/);
 assert.match(requests[1].input[0].content,/counterclockwise 之一/);
 assert.ok(requests[1].input[0].content.includes(marker));
 assert.equal(current.workflow.fingerprint,fingerprint);
 const saved=(await f.ok(observation+'/prepare',target)).list;
 assert.equal(saved.workflow?.fingerprint,first.fingerprint);
 assert.equal(saved.analysisTaskId,old.id);
 assert.deepEqual(saved.approvals,[]);
});

test('明确排除与手动删除优先，过期识别结果不能覆盖人工调整',async t=>{
 const requests=[];
 const remote=analysisProvider(request=>{
  requests.push(JSON.parse(request.input[1].content[0].text));
  return {components:[requests.length===1?recognizedPanel:{...recognizedPanel,name:'资源栏',englishName:'currency'}],ordinaryTexts:[]};
 });
 const f=await fixture(t,remote);
 const selection=await enableAnalysis(f,remote);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 async function edit(data,status=200){
  const {source,list}=await f.ok(observation+'/prepare',target);
  const route=data.operation?'change-members':'save-position';
  return f.ok(observation+'/'+route,{...target,componentRevision:list.id,sourceSha256:source.sha256,
   listSha256:list.listSha256,observationVersion:list.observationVersion,...data},status);
 }
 await edit({operation:'add'});
 await edit({operation:'remove',componentId:'C01'});
 const submit=async()=>{
  const {recognitionScope:canvas}=await readAnalysis(f,target);
  await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
  return resultFor(f,target);
 };
 const rejected=await submit();
 assert.equal(rejected.status,'failed');
 assert.match(rejected.message,/C01.*排除/);
 assert.ok(requests[0].canvas.excluded.some(row=>row.englishName==='sign-in-panel'));
 const accepted=await submit();
 assert.equal(accepted.status,'completed',accepted.message);
 await edit({componentId:'C01',referenceBBox:[2,3,40,20],evidence:'用户核对实边'});
 await edit({operation:'recognize',taskId:accepted.id},409);
 const {list}=await f.ok(observation+'/prepare',target);
 assert.deepEqual(list.annotations[0].referenceBBox,[2,3,40,20]);
 assert.equal(list.version,3);
 assert.deepEqual(list.approvals,[]);
});

test('只分析奖励弹窗保留底层和独立文字，调整清单后仍可核对观察依据',async t=>{
 const appearance={structure:'圆角框',color:'蓝',material:'金属',direction:'正视',effects:'仅内发光',bounds:'沿内沿确认实体宽高，排除下侧投影'};
 const tile={...recognizedPanel,name:'奖励格',englishName:'reward-slot',description:'包含奖励格，排除锁与数量',
  layer:'奖励弹窗',appearance,overlays:['lock'],artworkTexts:[]};
 const lock={...tile,id:'C02',englishName:'lock',name:'小锁',description:'包含锁体，排除奖励格',includes:'锁体',excludes:'奖励格',overlays:[]};
 const remote=analysisProvider(()=>({components:[tile,lock],ordinaryTexts:[]}));
 const f=await fixture(t,remote),selection=await enableAnalysis(f,remote);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const {recognitionScope,lists:[base]}=await readAnalysis(f,target);
 const canvas={...recognitionScope,target:{layer:'奖励弹窗',exclude:['签到底板']}};
 await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 const scope=list=>({...target,componentRevision:list.id,sourceSha256:canvas.sourceSha256,listSha256:list.listSha256,observationVersion:list.observationVersion});
 await f.ok(observation+'/change-members',{...scope(base),operation:'recognize',taskId:task.id});
 const saved=(await f.ok(observation+'/prepare',target)).list;
 assert.deepEqual(saved.rows.map(row=>row.englishName),['sign-in-panel','reward-slot','lock']);
 assert.deepEqual(saved.ordinaryTexts,base.ordinaryTexts);
 assert.deepEqual(saved.observations[0].referenceBBox,panel.referenceBBox);
 assert.deepEqual(saved.observations[1].overlays,['lock']);
 await f.ok(observation+'/revise-boundaries',{...scope(saved),componentId:'C02',includes:'蓝色格底',excludes:'数量、锁'});
 const edited=(await f.ok(observation+'/prepare',target)).list;
 assert.deepEqual(edited.observations.find(item=>item.componentId==='C02').appearance,appearance);
 assert.equal(edited.rows[0].name,'签到底板');
});

async function chatObservation(t,f){
 const {tools,rpc}=await installedCanvasPlugin(t,f),name='layerscene_component_observation';
 const canvas=new URL(f.url);canvas.searchParams.set('canvas',randomUUID());
 const call=async args=>{
  const result=await rpc('tools/call',{name,arguments:args});
  if(result.isError)throw Error(result.content[0].text);
  return result.structuredContent;
 };
 return {call,canvasUrl:canvas.href,schema:tools.find(tool=>tool.name===name).inputSchema.properties};
}

test('同一图版的订阅、聊天、批量和增量识别采用启用的规则，切回后保留原批次',async t=>{
 const requests=[],remote=analysisProvider(body=>{
  requests.push(body.input);
  return {components:[recognizedPanel],ordinaryTexts:[]};
 });
 const name='black-white-pair-ui-assets',rule='检查签到面板右侧的三段刻线。';
 const home=await realpath(await mkdtemp(join(tmpdir(),'ls-analysis-switch-')));
 t.after(()=>rm(home,{recursive:true,force:true}));
 const skillsDirectory=join(home,'skills'),root=join(skillsDirectory,name);
 await cp('resources/component-workflow/'+name+'-2026-12-16-optimized',root,{recursive:true});
 const path='references/component-identification.md',file=join(root,path);
 const expected=await readFile(file,'utf8')+'\n'+rule;
 await writeFile(file,expected);
 const f=await fixture(t,remote,undefined,panel,{workflowDevelopment:{skillsDirectory,directory:join(home,'managed')}});
 const selection=await enableAnalysis(f,remote);
 const {projectId,pageId}=f,png=solidPng(80,60,90).toString('base64');
 const {referenceId:sourceVersionId}=await f.ok(f.projectPath+'/references',{pageId,name:'签到改版.png',role:'structure',canvasAction:'replace',png});
 const target={projectId,pageId,sourceVersionId};
 const {development}=await f.ok('/api/image-runtime');
 const command=(action,params)=>f.ok('/api/image-runtime/workflows',{name,action,...params});
 const {id,fingerprint}=await command('sync',{sourceFingerprint:development.find(item=>item.name===name).sourceFingerprint});
 const validation=await command('validate',{id});
 assert.equal(validation.status,'passed',validation.message);
 const {rpc}=await installedCanvasPlugin(t,f),canvas=new URL(f.url);
 canvas.searchParams.set('canvas',randomUUID());
 const plugin=async(name,fields)=>{
  const result=await rpc('tools/call',{name,arguments:{canvasUrl:canvas.href,...fields}});
  assert.ok(!result.isError,result.content[0].text);
  return result.structuredContent;
 };
 const chat=()=>plugin('layerscene_component_observation',{action:'prepare',sourceVersionId});
 const previous=await chat();
 await command('activate',{id,fingerprint});
 const current=await chat(),batchId=randomUUID(),batchTool='layerscene_batch_component_production';
 const batch=await plugin(batchTool,{action:'prepare',batchId,selections:[{pageId,sourceVersionId}]});
 assert.equal(batch.workItems.length,1);
 const frozen=batch.workItems[0].analysisTarget;
 assert.notEqual(previous.workflow.fingerprint,fingerprint);
 for(const [prepared,scope] of [[current,current.target],[batch,frozen]]){
  assert.equal(scope.sourceVersionId,sourceVersionId);
  assert.equal(scope.sourceSha256,sha(Buffer.from(png,'base64')));
  assert.equal(scope.workflowFingerprint,fingerprint);
  assert.ok(prepared.workflow.stage.includes(path));
  assert.equal(prepared.workflow.files[path],sha(expected));
  assert.equal(await readFile(join(prepared.workflowRoot,path),'utf8'),expected);
 }
 const submit=async()=>{
  const {recognitionScope:canvas}=await readAnalysis(f,target);
  await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
  const task=await resultFor(f,target);
  assert.equal(task.status,'completed',task.message);
  const input=requests.at(-1),details=JSON.parse(input[1].content[0].text);
  assert.equal(input[1].content[1].image_url,'data:image/png;base64,'+png);
  assert.ok(input[0].content.includes(rule));
  assert.deepEqual(details.workflow,batch.workflow);
  assert.deepEqual(details.workflow,current.workflow);
  return details;
 };
 assert.deepEqual((await submit()).canvas,current.canvas);
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,options:{auto:false}};
 const inherit='/api/canvas/component-inheritance/';
 const {digest,items}=await f.ok(inherit+'preview',data);
 await f.ok(inherit+'apply',{...data,digest,decisions:items.map(({uid})=>({uid,action:'generate'}))});
 const incremental=await submit();
 assert.deepEqual(incremental.targets.map(row=>row.englishName),['sign-in-panel']);
 assert.equal(requests.length,2);
 await command('rollback',previous.workflow);
 assert.deepEqual((await chat()).workflow,previous.workflow);
 const reopened=await plugin(batchTool,{action:'state',batchId});
 assert.deepEqual(reopened.workflow,batch.workflow);
 assert.deepEqual(reopened.workItems[0].analysisTarget,frozen);
 assert.equal(reopened.approval,null);
});

test('安装插件聊天与订阅识别共享图版、阶段原文与冻结清单',async t=>{
 let sent;
 const remote=analysisProvider(input=>{
  sent=input;
  return {components:[recognizedPanel],ordinaryTexts:[]};
 });
 const f=await fixture(t,remote),{call,canvasUrl}=await chatObservation(t,f);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const prepared=await call({action:'prepare',canvasUrl});
 assert.equal(prepared.target.baseRevisionId,f.revisionId);
 assert.equal(prepared.target.sourceSha256,sha(f.sourceBytes));
 assert.ok(prepared.target.requestId);
 const selection=await enableAnalysis(f,remote);
 await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),
  canvas:(await readAnalysis(f,target)).recognitionScope},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 const {workflow,canvas}=JSON.parse(sent.input[1].content[0].text);
 assert.deepEqual(prepared.workflow,workflow);
 const rules=await readFile(join(prepared.workflowRoot,'references/component-identification.md'),'utf8');
 for(const text of ['presentation.grayscale','instanceDetails','interactable','银色','石雕','原色依据','重新打开聊天']){
  assert.ok(rules.includes(text),text);
  assert.ok(sent.input[0].content.includes(text),text);
 }
 assert.doesNotMatch(sent.input[0].content,/外观或交互状态不同的素材分别列项/);
 assert.deepEqual(prepared.canvas,canvas);
 assert.equal(prepared.target.workflowFingerprint,workflow.fingerprint);
 assert.equal(prepared.target.workflowVersion,workflow.version);
 assert.equal(sent.input[1].content[1].image_url,'data:image/png;base64,'+(await readFile(prepared.filePath)).toString('base64'));
 for(const file of workflow.stage){
  const bytes=await readFile(join(prepared.workflowRoot,file));
  assert.equal(sha(bytes),workflow.files[file]);
  assert.ok(sent.input[0].content.includes(bytes.toString().split(/\r?\n\r?\n/)[1]));
 }
});

test('安装插件聊天回接保留拆分、实例、图层、文字和旧修订',async t=>{
 const f=await fixture(t),{call,canvasUrl,schema}=await chatObservation(t,f);
 const prepared=await call({action:'prepare',canvasUrl});
 const fields=schema.observations.items.properties;
 for(const key of ['componentId','referenceBBox','repeatBoxes','includes','excludes','evidence','appearance',
  'question','overlays','z','fillBounds','instanceDetails','progress','fill'])assert.ok(fields[key],key);
 for(const key of ['structure','color','material','direction','effects','bounds'])assert.ok(fields.appearance.properties[key],key);
 assert.ok(fields.instanceDetails.items.properties.progress.properties.visibleBBox);
 for(const collection of [fields,schema.seriesObservations.items.properties,schema.ordinaryTexts.items.properties]){
  const states=collection===schema.ordinaryTexts.items.properties?collection:collection.instanceDetails.items.properties;
  assert.equal(states.presentation?.properties.grayscale.maximum,1);
  for(const key of ['placementId','controlId','interactable','condition','actionHint','restoreWhen'])assert.ok(states[key],key);
 }
 assert.ok(schema.ordinaryTexts.items.properties.style.anyOf[0].properties.shadow);
 const appearance={structure:'双层边框',color:'蓝色',material:'金属',direction:'正面',effects:'边框光晕',bounds:'排除外部阴影'};
 const ordinaryTexts=[{content:'1/7',referenceBBox:[15,38,39,53],classification:'variable',purpose:'签到次数',
  evidence:'底板下方',z:4,style:{color:'#a45124',fontSize:12,fontFamily:'sans-serif',fontWeight:700,textAlign:'center',
   stroke:{width:1,color:'#aa7711'},shadow:{offsetX:1,offsetY:2,color:'#223344',blur:1}}}];
 const observations=[{...panel,appearance,question:'右侧亮边是否遮挡？',repeatBoxes:[[45,3,75,25]],overlays:['badge']},
  {...panel,componentId:'C02',referenceBBox:[22,6,30,14],includes:'圆形角标',excludes:'底板',z:1}];
 const revised=list+'| C02 | 奖励角标 | 包含圆形角标，排除底板 | 透明PNG | badge |\n';
 const backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,list);
 await writeFile(f.listPath,revised);
 const publish={action:'publish',target:prepared.target,listPath:f.listPath,listSha256:sha(revised),
  backupPath,observations,ordinaryTexts,artworkTexts:[{content:'签',componentId:'C01',referenceBBox:[9,8,19,18]}]};
 const other=await f.ok('/api/projects',{name:'其他工程',width:80,height:60},201);
 const otherUrl=new URL(canvasUrl);otherUrl.search=new URLSearchParams({canvas:randomUUID(),projectId:other.id,pageId:other.pages[0].id});
 await assert.rejects(call({...publish,canvasUrl:otherUrl.href}),/冻结/);
 const target=prepared.target;
 const historical={...target,requestId:sha(JSON.stringify([target.projectId,target.pageId,target.sourceVersionId,target.sourceSha256,
  target.filePath,target.baseRevisionId,target.baseListSha256,target.baseObservationVersion,target.componentId,target.workflowVersion,
  target.workflowFingerprint,target.analysisTarget?.layer,target.analysisTarget?.exclude]))};
 const disabled=ordinaryTexts.map(text=>({...text,presentation:{state:'disabled'}}));
 await assert.rejects(call({...publish,target:historical,ordinaryTexts:disabled}),/原识别请求.*灰度/);
 assert.notEqual(historical.requestId,target.requestId);
 const receipt=await call(publish);
 assert.equal(receipt.projectId,f.projectId);
 assert.equal(receipt.pageId,f.pageId);
 assert.equal(receipt.requestId,prepared.target.requestId);
 assert.deepEqual(await call(publish),receipt);
 const selection=new URL(canvasUrl);selection.searchParams.set('canvas',randomUUID());
 const {list:current}=await call({action:'prepare',canvasUrl:selection.href});
 assert.equal(current.id,receipt.revisionId);
 assert.deepEqual(current.workflow,prepared.workflow);
 assert.equal(current.chatRequestId,prepared.target.requestId);
 assert.deepEqual(current.approvals,[]);
 assert.deepEqual(current.ordinaryTexts,ordinaryTexts);
 assert.deepEqual(current.artworkTexts,publish.artworkTexts);
 for(const [i,item] of observations.entries())
  for(const [key,value] of Object.entries(item))assert.deepEqual(current.observations[i][key],value,key);
 const saved=await readAnalysis(f,prepared.target);
 assert.equal(saved.lists.length,2);
 assert.deepEqual(await readFile(saved.lists[0].filePath,'utf8'),list);
 assert.deepEqual(await readFile(current.filePath,'utf8'),revised);
});

test('安装插件聊天拒绝缺少原目标、越界、归属冲突和重复修改的回接',async t=>{
 const f=await fixture(t),{call,canvasUrl}=await chatObservation(t,f);
 const {target,list:before}=await call({action:'prepare',canvasUrl});
 const submit={action:'publish',target,listPath:f.listPath,listSha256:sha(list),observations:[panel],
  artworkTexts:[],ordinaryTexts:before.ordinaryTexts};
 for(const [key,value] of [['requestId',undefined],['workflowFingerprint','f'.repeat(64)],['baseObservationVersion',undefined]])
  await assert.rejects(call({...submit,target:{...target,[key]:value}}),/原请求|冻结/);
 await assert.rejects(call({...submit,listSha256:'a'.repeat(64)}),/摘要/);
 for(const [bad,error] of [[{referenceBBox:[1,2,900,20]},/C01.*越界/],[{evidence:undefined},/C01.*依据/],
  [{excludes:panel.includes},/C01.*冲突/],[{overlays:['sign-in-panel']},/C01.*覆盖物/],
  [{observationMethod:undefined},/C01.*observationMethod/],[{status:'pending'},/C01.*status/]])
  await assert.rejects(call({...submit,observations:[{...panel,...bad}]}),error);
 await assert.rejects(call({...submit,observations:[]}),/C01.*缺少/);
 await assert.rejects(call({...submit,ordinaryTexts:[{...before.ordinaryTexts[0],layer:'底层'}],
  target:{...target,analysisTarget:{layer:'遮罩',exclude:[]}}}),/原请求|冻结/);
 const receipt=await call({...submit,observations:[{...panel,z:2}]});
 assert.equal(receipt.requestId,target.requestId);
 assert.deepEqual(await call({...submit,observations:[{...panel,z:2}]}),receipt);
 await assert.rejects(call({...submit,observations:[{...panel,z:4}]}),/观察/);
 const updated=await call({action:'prepare',canvasUrl});
 assert.equal(updated.list.observations[0].z,2);
 assert.equal(updated.list.chatRequestId,target.requestId);
 assert.deepEqual(updated.list.workflow,updated.workflow);
 const position={projectId:f.projectId,pageId:f.pageId,sourceVersionId:target.sourceVersionId,sourceSha256:target.sourceSha256,
  componentRevision:f.revisionId,listSha256:sha(list),observationVersion:updated.list.observationVersion,
  componentId:'C01',referenceBBox:[2,3,40,20],evidence:'用户核对实边'};
 await f.ok(observation+'/save-position',position);
 const backupPath=join(f.root,'签到(组件列表).rev-1.md'),revised=list.replace('连续边框','银边');
 await writeFile(backupPath,list);await writeFile(f.listPath,revised);
 await assert.rejects(call({...submit,target:updated.target,listSha256:sha(revised),backupPath}),/观察/);
 const saved=await readAnalysis(f,target);
 assert.equal(saved.lists.length,1);
 assert.deepEqual(saved.lists[0].observations[0].referenceBBox,position.referenceBBox);
 assert.deepEqual(saved.lists[0].approvals,[]);
});

test('安装插件聊天只识别复制指令指定的目标层，保留背后底板和人工文字',async t=>{
 const f=await fixture(t),{call}=await chatObservation(t,f);
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-start-analysis');
 page.$('#canvas-observation-analysis-layer').value='奖励弹窗';
 page.$('#canvas-observation-analysis-exclude').value='签到底板、货币栏';
 await page.click('#canvas-observation-analyze');
 const command=page.$('#canvas-observation-copy-status').querySelector('input').value;
 const analysisTarget={layer:'奖励弹窗',exclude:['签到底板','货币栏']};
 assert.ok(command.includes(JSON.stringify(analysisTarget)),command);
 const url=new URL(command.split(' ').at(-1));url.searchParams.set('canvas',randomUUID());
 const prepared=await call({action:'prepare',canvasUrl:url.href,analysisTarget});
 assert.deepEqual(prepared.canvas.target,analysisTarget);
 const revised=list+'| C02 | 奖励角标 | 包含圆形角标，排除底板 | 透明PNG | badge |\n';
 const backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,list);await writeFile(f.listPath,revised);
 const badge={...panel,componentId:'C02',layer:'奖励弹窗',referenceBBox:[23,2,29,8],z:2};
 const publish={action:'publish',target:prepared.target,listPath:f.listPath,listSha256:sha(revised),
  backupPath,observations:[badge],ordinaryTexts:[],artworkTexts:[]};
 await assert.rejects(call({...publish,observations:[{...panel,layer:'奖励弹窗'},badge]}),/C01.*排除/);
 await assert.rejects(call({...publish,observations:[{...badge,layer:'底层'}]}),/C02.*目标层/);
 await call(publish);
 const latest=(await readAnalysis(f,prepared.target)).lists.at(-1);
 assert.deepEqual(latest.analysisTarget,analysisTarget);
 assert.deepEqual(latest.ordinaryTexts,prepared.list.ordinaryTexts);
 assert.deepEqual(latest.observations.map(o=>o.referenceBBox),[panel.referenceBBox,badge.referenceBBox]);
 assert.deepEqual(latest.approvals,[]);
});

for(const channel of ['聊天','订阅'])test(channel+'局部识别补齐同位置文字描边并保留原颜色',async t=>{
 const layer='签到',stroke={color:'#f0aa55',width:2};
 const ordinaryTexts=[{content:'每日签到',layer,classification:'fixed',referenceBBox:[4,34,36,46],style:{stroke}}];
 const remote=analysisProvider(()=>({components:[{...recognizedPanel,layer}],ordinaryTexts}));
 const f=await fixture(t,remote),{call,canvasUrl}=await chatObservation(t,f);
 const {target,canvas}=await call({action:'prepare',canvasUrl,analysisTarget:{layer,exclude:[]}});
 if(channel==='聊天'){
  await call({action:'publish',target,listPath:f.listPath,listSha256:sha(list),observations:[{...panel,layer}],ordinaryTexts});
 }else{
  const destination={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
  await f.ok(observation+'/recognize',{...destination,...await enableAnalysis(f,remote),operationId:randomUUID(),canvas},202);
  const task=await resultFor(f,destination);
  assert.equal(task.status,'completed',task.message);
  await f.ok(observation+'/change-members',{...destination,operation:'recognize',taskId:task.id,componentRevision:f.revisionId,
   listSha256:sha(list),sourceSha256:target.sourceSha256,observationVersion:0});
 }
 const latest=(await readAnalysis(f,target)).lists.at(-1);
 assert.equal(latest.ordinaryTexts.length,1);
 assert.deepEqual(latest.ordinaryTexts[0].style.stroke,stroke);
 assert.equal(latest.ordinaryTexts[0].style.color,'#a45124');
});

test('聊天增量回接核对原文字归属，冲突时要求同步修订五列清单和观察',async t=>{
 const f=await fixture(t),{call,canvasUrl}=await chatObservation(t,f);
 const analysisTarget={layer:'弹窗',exclude:[]};
 const {target}=await call({action:'prepare',canvasUrl,analysisTarget});
 const backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,list);
 const overlay={...panel,layer:'弹窗',referenceBBox:[1,31,42,53],includes:'底板和每日签到文字',excludes:'外框'};
 const publish=async(description,item)=>{
  const revised=list.replace('包含连续边框，排除数字',description);
  await writeFile(f.listPath,revised);
  return call({action:'publish',target,listPath:f.listPath,listSha256:sha(revised),backupPath,observations:[item],ordinaryTexts:[],artworkTexts:[]});
 };
 for(const description of ['包含底板和每日签到文字，排除外框','包含底板，排除普通文字']){
  await assert.rejects(publish(description,overlay),/C01.*每日签到/);
 }
 const corrected={...overlay,includes:'底板',excludes:'普通文字每日签到和外框'};
 await assert.rejects(publish('包含底板，排除外框',corrected),/C01.*每日签到/);
 const receipt=await publish('包含底板，排除普通文字每日签到和外框',corrected);
 const latest=(await readAnalysis(f,target)).lists.at(-1);
 assert.equal(latest.id,receipt.revisionId);
 assert.equal(latest.observations[0].excludes,corrected.excludes);
 assert.equal(latest.ordinaryTexts[0].content,'每日签到');
});

test('安装插件聊天与订阅核对满条的亮段边界和每处实例归属',async t=>{
 const fill={track:'sign-in-panel',ends:'两端圆弧',texture:'蓝色高光',basis:'内沿起止点完整可辨'};
 const progress={value:.5,direction:'left-to-right',visibleBBox:[6,8,18,12]};
 const observations=[{...panel,repeatBoxes:[[44,3,74,25]],instanceDetails:[{z:0},{z:1}]},
  {...panel,componentId:'C02',referenceBBox:[6,8,30,12],includes:'100% 满条',excludes:'文字和底槽',z:2,
   progress,fill,repeatBoxes:[[46,8,70,12]],instanceDetails:[{owner:'sign-in-panel',ownerInstance:0,z:2},
    {owner:'sign-in-panel',ownerInstance:1,z:3,progress:{value:0,direction:'left-to-right',visibleBBox:null}}]}];
 const remote=analysisProvider(()=>({components:[
  {...observations[0],id:'C01',englishName:'sign-in-panel',outputType:'透明PNG',name:'签到底板',description:'包含连续边框，排除数字',artworkTexts:[]},
  {...observations[1],id:'C02',englishName:'level-fill',outputType:'透明PNG',name:'经验填充',description:'按 100% 满条制作，排除底槽和文字',artworkTexts:[],
   progress:{...progress,value:1}}],ordinaryTexts:[]}));
 const f=await fixture(t,remote),{call,canvasUrl}=await chatObservation(t,f);
 const prepared=await call({action:'prepare',canvasUrl});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 await f.ok(observation+'/recognize',{...target,...await enableAnalysis(f,remote),operationId:randomUUID(),canvas:prepared.canvas},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'failed');
 assert.match(task.message,/C02.*亮段/);
 const revised=list+'| C02 | 经验填充 | 按 100% 满条制作，排除底槽和文字 | 透明PNG | level-fill |\n';
 const backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,list);await writeFile(f.listPath,revised);
 const publish={action:'publish',target:prepared.target,listPath:f.listPath,listSha256:sha(revised),
  backupPath,observations,ordinaryTexts:[],artworkTexts:[]};
 await assert.rejects(call({...publish,observations:[observations[0],{...observations[1],progress:{...progress,value:1}}]}),/C02.*亮段/);
 await call(publish);
 const latest=(await readAnalysis(f,target)).lists.at(-1);
 assert.deepEqual(latest.observations[1].fill,fill);
 assert.deepEqual(latest.observations[1].progress,progress);
 assert.deepEqual(latest.observations[1].instanceDetails,observations[1].instanceDetails);
 assert.deepEqual(latest.approvals,[]);
});

test('安装插件聊天沿用已有观察也保留本次请求和规则依据',async t=>{
 const f=await fixture(t),{call,canvasUrl}=await chatObservation(t,f);
 const {target,workflow}=await call({action:'prepare',canvasUrl});
 const submit={action:'publish',target,listPath:f.listPath,listSha256:sha(list),observations:[panel]};
 const receipt=await call(submit);
 const latest=(await readAnalysis(f,target)).lists.at(-1);
 assert.equal(latest.id,f.revisionId);
 assert.equal(latest.chatRequestId,receipt.requestId);
 assert.deepEqual(latest.workflow,workflow);
 assert.deepEqual(await call(submit),receipt);
 assert.deepEqual((await readAnalysis(f,target)).lists.at(-1),latest);
});

test('同图版重新还原保留删除、单实例换图、手动排序和分组，预览与保存重开一致',async t=>{
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[40,29,78,59]],instanceDetails:[{z:1},{z:3}]});
 const base='/api/canvas/component-restoration',target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const node={...target,nodeId:f.source.id,imageVersionId:f.source.versionId};
 const plan=async()=>(await f.ok(base+'/state?'+new URLSearchParams(node))).restoration;
 const generate=async versionId=>{
  const {revision}=await f.ok(f.projectPath);
  const {nodeId}=await f.ok(base+'/generate-node',{...node,versionId,revision});
  return (await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 };
 const first=await generate((await plan()).versionId);
 const {layout:{layers}}=await f.ok(first.preview.layoutUrl);
 const [,text,second]=layers,replacement=solidPng(36,30,195),id=randomUUID(),groupId=randomUUID();
 const edited=[{...second,versionId:id,x:31,rotation:12,groupId},{...text,content:'手动标题',groupId}];
 const groups=[{id:groupId,name:'手动组',visible:false,locked:true}];
 await f.ok(first.preview.layoutUrl.replace(/\/layers$/,'/save'),{operationId:randomUUID(),layers:edited,groups,
  images:[{id,componentId:second.componentId,png:replacement.toString('base64')}]});
 const next=await plan();
 assert.equal(next.status,'ready');
 assert.notEqual(next.versionId,first.versionId);
 const preview=await f.ok(base+'/preview',{...node,versionId:next.versionId});
 const verify=layout=>{
  assert.deepEqual(layout.layers.map(l=>l.type),['image','text']);
  const [image,title]=layout.layers;
  assert.deepEqual([image.restorationMember.instance,image.x,image.rotation,image.effectiveLocked,image.effectiveVisible],[1,31,12,true,false]);
  assert.equal(title.content,'手动标题');assert.equal(layout.groups[0].name,'手动组');
 };
 verify(preview.layout);
 assert.deepEqual(preview.assets.map(a=>a.png),[replacement.toString('base64')]);
 const regenerated=await generate(next.versionId);
 const actual=await f.ok(regenerated.preview.layoutUrl);
 verify(actual.layout);
 assert.deepEqual(await f.ok(actual.assets[0].url),replacement);
 assert.equal((await plan()).versionId,next.versionId);
 assert.equal((await plan()).status,'generated');
 assert.equal((await f.ok(first.preview.layoutUrl)).layout.layers.length,3);
 const unlocked=actual.layout.layers.map(layer=>({...layer,locked:false}));
 unlocked[0].y=18;
 await f.ok(regenerated.preview.layoutUrl.replace(/\/layers$/,'/save'),{operationId:randomUUID(),layers:unlocked,
  groups:[{...groups[0],locked:false}]});
 const again=await plan();
 assert.equal(again.status,'ready');
 const secondPass=await f.ok(base+'/preview',{...node,versionId:again.versionId});
 assert.deepEqual(secondPass.layout.layers.map(l=>[l.x,l.y,l.content]),[[31,18,undefined],[text.x,text.y,'手动标题']]);
 assert.deepEqual(secondPass.assets.map(a=>a.png),[replacement.toString('base64')]);
 const legacy=(await f.ok(base+'/state?'+new URLSearchParams(target))).restoration;
 assert.equal(legacy.versionId,again.versionId);
 const {project}=await f.ok(base+'/generate',{...target,versionId:legacy.versionId,revision:(await f.ok(f.projectPath)).revision});
 const page=project.pages.find(p=>p.id===f.pageId);
 assert.deepEqual(page.instances.map(l=>l.name),secondPass.layout.layers.map(l=>l.name));
 const savedAsset=project.versions.find(v=>v.id===page.instances[0].versionId);
 assert.equal(savedAsset.sha256,sha(replacement));
 assert.equal(page.groups[0].name,'手动组');
 const originalNode=(await f.ok(f.route)).nodes.find(n=>n.id===first.id);
 const lastEdit=await f.ok(originalNode.preview.layoutUrl.replace(/\/layers$/,'/save'),{
  operationId:randomUUID(),layers:unlocked.map((layer,index)=>({...layer,id:edited[index].id,x:index?layer.x:28})),
  groups:[{...groups[0],locked:false}]});
 assert.equal((await plan()).retainedVersionId,lastEdit.node.versionId);
});

test('单页共用实例预览和重开保留各自层序，移动一个实例不影响旧稿',async t=>{
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[40,29,78,59]],instanceDetails:[{z:1},{z:3}]});
 const base='/api/canvas/component-restoration';
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const artifact=await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const node={...target,nodeId:f.source.id,imageVersionId:f.source.versionId};
 const {restoration}=await f.ok(base+'/state?'+new URLSearchParams(node));
 const input={...node,versionId:restoration.versionId};
 const preview=await f.ok(base+'/preview',input);
 const geometry=layout=>layout.layers.map(l=>[l.type,l.x,l.width,l.effectiveVisible]);
 assert.deepEqual(geometry(preview.layout),[['image',4,30,true],['text',4,32,true],['image',40,38,true]]);
 assert.equal(preview.assets.length,1);
 const {revision}=await f.ok(f.projectPath);
 const {nodeId}=await f.ok(base+'/generate-node',{...input,revision});
 const current=async()=>(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 const child=await current(),old=await f.ok(child.preview.layoutUrl);
 assert.deepEqual(geometry(old.layout),geometry(preview.layout));
 const {layers}=old.layout;
 assert.equal(layers[0].versionId,layers[2].versionId);
 assert.notEqual(layers[0].id,layers[2].id);
 const replacement=solidPng(36,30,195),id=randomUUID();
 layers[2].x=35;
 layers[2].versionId=id;
 const {projectId,pageId}=f;
 await f.ok(f.route+'/nodes/'+nodeId+'/versions/'+child.versionId+'/save',{operationId:randomUUID(),layers,
  images:[{id,componentId:layers[2].componentId,png:replacement.toString('base64')}]});
 const edited=await current(),latest=await f.ok(edited.preview.layoutUrl);
 assert.deepEqual(latest.layout.layers.map(l=>l.x),[4,4,35]);
 assert.deepEqual(geometry((await f.ok(child.preview.layoutUrl)).layout),geometry(preview.layout));
 assert.equal(sha(await f.ok(artifact.imageUrl)),artifact.sha256);
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'新图.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const destination={projectId,pageId,sourceVersionId:referenceId};
 const inherit='/api/canvas/component-inheritance',data={...destination,fromId:f.source.id,fromRevision:f.revisionId,layoutId:edited.versionId};
 const plan=await f.ok(inherit+'/preview',data);
 const {revisionId}=await f.ok(inherit+'/apply',{...data,digest:plan.digest,decisions:[{uid:plan.items[0].uid,action:'reuse'}]});
 const inherited={...destination,componentRevision:revisionId};
 const {restoration:next}=await f.ok(base+'/state?'+new URLSearchParams(inherited));
 const after=await f.ok(base+'/preview',{...inherited,versionId:next.versionId});
 assert.deepEqual(after.layout.layers.map(l=>l.x),[4,4,35]);
 const [first,,extra]=after.layout.layers;
 assert.notEqual(first.versionId,extra.versionId);
 assert.equal(extra.restorationMember.instance,1);
 assert.equal(after.assets.find(a=>a.versionId===extra.versionId).png,replacement.toString('base64'));
});

test('沿用布局时保留整组删除的组件，按重建模式仍可从观察恢复全部位置',async t=>{
 const {f,scope}=await oldBars(t,undefined,{track:{repeatBoxes:[[2,24,78,38],[2,44,78,58]]}});
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:solidPng(42,20,22)},true);
 const {restoration}=await planFor(f,scope);
 const {nodeId}=await f.ok(restorationApi+'generate-node',{...scope,nodeId:f.source.id,imageVersionId:f.source.versionId,
  versionId:restoration.versionId,revision:(await f.ok(f.projectPath)).revision});
 const current=async()=>(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 const original=await current(),{layout:{layers}}=await f.ok(original.preview.layoutUrl);
 const isTrack=layer=>layer.restorationMember?.key==='level-track';
 assert.equal(layers.filter(isTrack).length,3);
 await f.ok(f.route+'/nodes/'+nodeId+'/versions/'+original.versionId+'/save',{operationId:randomUUID(),layers:layers.filter(l=>!isTrack(l))});
 const {projectId,pageId}=f;
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'更新.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId},path='/api/canvas/component-inheritance/';
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,layoutId:(await current()).versionId,options:{auto:false}};
 const plan=await f.ok(path+'preview',data);
 const {revisionId}=await f.ok(path+'apply',{...data,digest:plan.digest,decisions:plan.items.map(({uid})=>({uid,action:'reuse'}))});
 for(const layoutMode of [undefined,'rebuild']){
  const revised={...target,componentRevision:revisionId,...(layoutMode?{layoutMode}:{})};
  const {restoration}=await planFor(f,revised);
  assert.ok(restoration.versionId,JSON.stringify(restoration.issues));
  const result=await f.ok(restorationApi+'preview',{...revised,versionId:restoration.versionId});
  assert.equal(result.layout.layers.filter(isTrack).length,layoutMode?3:0);
  assert.equal(result.layout.layers.filter(l=>l.restorationMember?.key==='level-fill').length,1);
  if(!layoutMode){
   const {nodeId}=await f.ok(restorationApi+'generate-node',{...revised,nodeId:referenceId,imageVersionId:referenceId,
    versionId:restoration.versionId,revision:(await f.ok(f.projectPath)).revision});
   const saved=(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
   assert.equal((await f.ok(saved.preview.layoutUrl)).layout.layers.filter(isTrack).length,0);
  }
 }
});

test('沿用布局时已有底槽和新增填充按新实例数量、内沿与方向装配',async t=>{
 const remote=analysisProvider(body=>{
  const {targets}=JSON.parse(body.input[1].content[0].text);
  const components=targets.map(({id,englishName},i)=>({...recognizedPanel,id,englishName,artworkTexts:[],z:i,
   ...(i?{name:'经验填充',referenceBBox:[5,6,75,16],repeatBoxes:[[5,26,75,36],[5,46,75,56]],
    fill:{...barFix.fill,track:targets[0].englishName},
    instanceDetails:[barFix.progress,{value:0,visibleBBox:null,direction:'left-to-right'},
     {value:.3,visibleBBox:[54,46,75,56],direction:'right-to-left'}].map((progress,ownerInstance)=>({progress,owner:targets[0].englishName,ownerInstance,z:3}))
   }:{name:'经验槽',referenceBBox:[2,4,78,18],repeatBoxes:[[2,24,78,38],[2,44,78,58]]})}));
  return {components,ordinaryTexts:[]};
 });
 const f=await fixture(t,remote,undefined,{...panel,referenceBBox:[2,4,78,18],repeatBoxes:[[2,20,78,34]]});
 const {projectId,pageId}=f,original={projectId,pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const png=solidPng(152,28,33);
 await legacyReceipt(f,{...original,listSha256:sha(list),sourceSha256:sha(f.sourceBytes)},{C01:png},true);
 const {restoration}=await planFor(f,original);
 const {nodeId}=await f.ok(restorationApi+'generate-node',{...original,nodeId:f.source.id,imageVersionId:f.source.versionId,
  versionId:restoration.versionId,revision:(await f.ok(f.projectPath)).revision});
 const layout=(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'新图.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId},path='/api/canvas/component-inheritance/';
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,layoutId:layout.versionId,options:{auto:false}};
 const plan=await f.ok(path+'preview',data);
 await f.ok(path+'apply',{...data,digest:plan.digest,decisions:[{uid:plan.items[0].uid,action:'generate'}]});
 const scope=async()=>{
  const {source,list}=await f.ok(observation+'/prepare',target);
  return {...target,componentRevision:list.id,listSha256:list.listSha256,sourceSha256:source.sha256,observationVersion:list.observationVersion};
 };
 await f.ok(observation+'/change-members',{...await scope(),operation:'add'});
 const {recognitionScope:canvas}=await readAnalysis(f,target);
 await f.ok(observation+'/recognize',{...target,...await enableAnalysis(f,remote),operationId:randomUUID(),canvas},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 await f.ok(observation+'/change-members',{...await scope(),operation:'recognize',taskId:task.id});
 const revised=await scope();
 await legacyReceipt(f,revised,{C01:png,C02:solidPng(140,20,87)},true);
 const next=(await planFor(f,revised)).restoration;
 const result=await f.ok(restorationApi+'preview',{...revised,versionId:next.versionId});
 const images=id=>result.layout.layers.filter(l=>l.restorationMember?.id===id);
 assert.deepEqual(images('C01').map(l=>l.y),[4,24,44]);
 assert.deepEqual(images('C02').map(l=>[l.y,l.restorationMember.ownerInstance,l.clip.x,l.clip.width]),[[6,0,0,21],[26,1,0,0],[46,2,49,21]]);
 assert.equal(new Set(images('C02').map(l=>l.versionId)).size,1);
});

test('组件观察展示共用实例的全部原图框、设计尺寸和层序，只列一项制作成员',async t=>{
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[40,29,78,59]],instanceDetails:[{z:1},{z:3}]});
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 const get=key=>page.$('#canvas-observation-'+key);
 assert.equal(get('boxes').children.length,2);
 assert.equal(get('rows').children.length,1);
 const label=[...get('row-C01').children].find(item=>item.textContent.includes('实例 2'));
 assert.match(label.textContent,/设计 · X 40.*38 × 30.*原图 · X 40.*层序 3/);
 await get('boxes').children[1].onclick();
 assert.equal(get('select-C01').getAttribute('aria-pressed'),'true');
});

async function progressFixture(t,patch={},track={}){
 const rows=[{...recognizedPanel,artworkTexts:[],englishName:'level-track',name:'经验槽',z:0,referenceBBox:[2,4,78,18],...track},
  {...recognizedPanel,id:'C02',englishName:'level-fill',name:'经验填充',description:'包含红色高光，排除金框',includes:'红色高光',excludes:'金框',
   artworkTexts:[],referenceBBox:[5,6,75,16],z:1,fill:{track:'level-track',ends:'两端圆弧',texture:'渐变红色',basis:'金边内沿起止点完整可辨'},
   progress:{value:.3,direction:'right-to-left',visibleBBox:[54,6,75,16]},...patch}];
 const remote=analysisProvider(()=>({components:rows,ordinaryTexts:[]}));
 const f=await fixture(t,remote),selection=await enableAnalysis(f,remote);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const {recognitionScope:canvas,lists:[base]}=await readAnalysis(f,target);
 await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 const scope=list=>({...target,componentRevision:list.id,sourceSha256:canvas.sourceSha256,listSha256:list.listSha256,observationVersion:list.observationVersion});
 await f.ok(observation+'/change-members',{...scope(base),operation:'recognize',taskId:task.id});
 const read=async()=>(await f.ok(observation+'/prepare',target)).list;
 const saved=await read();
 return {f,saved,read,scope:scope(saved),bar:rows[1]};
}

test('经验填充只观察到亮段时保留疑问，仅阻止该项制作',async t=>{
 const {f,saved,scope}=await progressFixture(t,{referenceBBox:[5,6,26,16],fill:undefined,progress:undefined,question:'右端内沿无法判断'});
 assert.doesNotMatch(saved.rows[1].description,/按 100% 满条制作/);
 assert.equal(saved.observations[1].question,'右端内沿无法判断');
 const confirm=(id,status)=>f.ok(observation+'/confirm',{...scope,intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure',componentIds:[id]},status);
 assert.match((await confirm('C02',409)).error,/C02.*待核对.*右端内沿/);
 await confirm('C01',200);
});

test('经验满条冻结完整观察及显示进度，缺少依据只阻止对应填充制作',async t=>{
 const limits={intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'};
 const {f,saved,read,scope,bar}=await progressFixture(t);
 assert.deepEqual(saved.observations[1].progress,bar.progress);
 await f.ok(observation+'/confirm',{...scope,...limits,componentIds:['C02']});
 const approval=(await read()).approvals.at(-1);
 assert.deepEqual(approval.members[0].observation.fill,bar.fill);
 assert.deepEqual(approval.members[0].observation.referenceBBox,bar.referenceBBox);
 assert.match(approval.members[0].row.description,/100% 满条/);
 const route='/api/canvas/component-production/';
 const {taskId,packageSha256}=await f.ok(route+'handoff',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,
  componentRevision:saved.id,componentApproval:approval.id});
 const actor=randomUUID();
 const execute=(action,params)=>f.ok(route+'execute',{taskId,packageSha256,actor:action==='assign'?randomUUID():actor,action,params});
 await execute('assign');
 const {outputDirectory}=await execute('take');
 await execute('initialize',fixtureSpecs(['C02']));
 const contract=JSON.parse(await readFile(join(outputDirectory,'two-stage-contract.json')));
 const {bbox,visual_spec}=contract.component_identities.C01;
 assert.deepEqual(bbox,[5,6,75,16]);
 assert.match(visual_spec.geometry,/70 × 10.*两端圆弧/);
 assert.match(visual_spec.appearance,/渐变红色/);
 assert.match(visual_spec.completion,/100% 满条.*金边内沿/);
 assert.match(visual_spec.exclusions,/外框.*文字.*标记/);
 assert.deepEqual(await readFile(f.filePath),f.sourceBytes);
 const uncertain=await progressFixture(t,{fill:{track:'level-track'},question:'端点被遮挡，需要核对'});
 const confirm=(id,status)=>uncertain.f.ok(observation+'/confirm',{...uncertain.scope,...limits,componentIds:[id]},status);
 assert.match((await confirm('C02',409)).error,/C02.*待核对/);
 await confirm('C01',200);
});

test('满条还原预览、保存重开和设计尺寸导出使用完整主体，实际进度独立裁切',async t=>{
 const instanceDetails=[
  {owner:'level-track',ownerInstance:0,progress:{value:.3,direction:'right-to-left',visibleBBox:[54,6,75,16]}},
  {owner:'level-track',ownerInstance:1,progress:{value:1,direction:'left-to-right',visibleBBox:[5,26,75,36]}},
  {owner:'level-track',ownerInstance:2,progress:{value:0,direction:'left-to-right',visibleBBox:null}}];
 const {f,scope,read}=await progressFixture(t,{progress:undefined,repeatBoxes:[[5,26,75,36],[5,46,75,56]],instanceDetails},
  {repeatBoxes:[[2,24,78,38],[2,44,78,58]]});
 await f.ok(observation+'/confirm',{...scope,intent:'production',componentIds:['C01','C02'],callLimit:2,attemptPolicy:'stop-on-first-failure'});
 const {members}=(await read()).approvals.at(-1);
 assert.equal(members.length,2);
 assert.deepEqual(members[1].observation.instanceDetails,instanceDetails);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:scope.componentRevision};
 const receipts=join(f.root,'projects',f.projectId,'reviewed-components',f.pageId,f.source.id,scope.componentRevision);
 await mkdir(receipts,{recursive:true});
 const requestId=randomUUID(),assets=[],png=solidPng(210,30,100);
 for(const [componentId,bytes] of [['C01',solidPng(152,28,35)],['C02',png]]){
  const sha256=sha(bytes);
  await writeFile(join(receipts,sha256+'.png'),bytes);
  assets.push({componentId,artifactId:sha(componentId),sha256});
 }
 await writeFile(join(receipts,requestId+'.json'),JSON.stringify({requestId,batchId:randomUUID(),itemId:randomUUID(),
  listEntryId:randomUUID(),approvalId:randomUUID(),claimedAt:'2026-12-10T08:00:00Z',sourceSha256:scope.sourceSha256,listSha256:scope.listSha256,assets}));
 const base='/api/canvas/component-restoration';
 const {restoration}=await f.ok(base+'/state?'+new URLSearchParams(target));
 assert.equal(restoration.status,'ready',JSON.stringify(restoration.issues));
 const input={...target,versionId:restoration.versionId};
 const preview=await f.ok(base+'/preview',input);
 const check=layers=>{
  const fills=layers.filter(l=>l.restorationMember?.id==='C02');
  assert.equal(fills.length,3);
  assert.equal(new Set(fills.map(l=>l.versionId)).size,1);
  assert.deepEqual(fills.map(l=>[l.y,l.clip.x,l.clip.width,l.progress.value]),[[6,49,21,.3],[26,0,70,1],[46,0,0,0]]);
  const layer=fills[0];
  assert.deepEqual(layer.progress,instanceDetails[0].progress);
  assert.deepEqual([layer.x,layer.y,layer.width,layer.height],[5,6,70,10]);
  assert.deepEqual(layer.clip,{x:49,y:0,width:21,height:10});
  return layer;
 };
 check(preview.layout.layers);
 await f.ok(base+'/generate',{...input,revision:(await f.ok(f.projectPath)).revision});
 const project=await f.ok(f.projectPath);
 check(project.pages[0].instances);
 const snapshot=await f.ok(f.projectPath+'/prepare-export',{pageId:f.pageId,revision:project.revision});
 const result=await f.ok(f.projectPath+'/finish-export',{exportId:snapshot.id,png:f.sourceBytes.toString('base64'),fonts:[],includeOriginals:true});
 const file=path=>f.ok(f.projectPath+'/exports/'+result.id+'/'+path);
 const layout=await file('layout.json');
 const layer=check(layout.layers);
 const design=await file(layer.asset);
 assert.deepEqual(pngSize(design),{width:70,height:10});
 const pixels=samplePng(design,70,10);
 assert.equal(pixels[3],255);
 assert.equal(pixels.at(-1),255);
 assert.equal(sha(await file(layout.assets.find(a=>a.path===layer.asset).original.path)),sha(png));
});

const barsApi='/api/canvas/component-observation/review-bars';
const barFix={id:'C02',trackId:'C01',referenceBBox:[5,6,75,16],progress:{value:.3,direction:'left-to-right',visibleBBox:[5,6,26,16]},
 fill:{track:'level-track',ends:'两端圆弧',texture:'渐变红色',basis:'金边内沿起止点完整可辨'}};
async function oldBars(t,remote,{track={},description='包含红色高光，排除金框',...extra}={}){
 const f=await fixture(t,remote,undefined,undefined,{
  list:list.replace('签到底板','经验槽').replace('sign-in-panel','level-track')+'| C02 | 经验填充 | '+description+' | 透明PNG | level-fill |\n',
  observations:[{...panel,referenceBBox:[2,4,78,18],...track},{...panel,componentId:'C02',includes:'红色高光',excludes:'金框',referenceBBox:[5,6,26,16],z:1,...extra}]});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const read=async()=>(await f.ok(observation+'/prepare',target)).list;
 const saved=await read(),scope={...target,componentRevision:saved.id,listSha256:saved.listSha256,observationVersion:0,sourceSha256:sha(f.sourceBytes)};
 return {f,scope,read,saved,target};
}
test('旧条复核只读列出填充与独立底槽，按原修订和观察版本核对',async t=>{
 const {f,scope,read,saved}=await oldBars(t);
 const preview=await f.ok(barsApi,scope);
 assert.deepEqual(preview.items.map(i=>[i.id,i.trackId,i.visibleBBox]),[['C02','C01',[5,6,26,16]]]);
 assert.equal(preview.items[0].status,'review');
 assert.deepEqual(await read(),saved);
 await f.ok(barsApi,{...scope,observationVersion:1},409);
 const full=await progressFixture(t);
 const check=await full.f.ok(barsApi,full.scope);
 assert.equal(check.items[0].status,'full');
});

test('旧条复核保存实测内沿只改变勾选项，重开保留未改观察、原文件与原授权边界',async t=>{
 const {f,scope,read,saved}=await oldBars(t);
 const {digest}=await f.ok(barsApi,scope);
 const save=changes=>f.ok(barsApi,{...scope,digest,changes},409);
 await save([]);
 await save([{...barFix,id:'C01'}]);
 await save([{...barFix,referenceBBox:[1,6,75,16]}]);
 assert.deepEqual(await read(),saved);
 const {revisionId}=await f.ok(barsApi,{...scope,digest,changes:[barFix]});
 const updated=await read();
 assert.equal(updated.version,2);
 assert.equal(updated.id,revisionId);
 assert.deepEqual(updated.rows[0],saved.rows[0]);
 assert.deepEqual(updated.ordinaryTexts,saved.ordinaryTexts);
 assert.deepEqual(updated.observations[1].referenceBBox,barFix.referenceBBox);
 assert.deepEqual(updated.observations[1].progress,barFix.progress);
 assert.match(updated.rows[1].description,/100% 满条/);
 assert.deepEqual(updated.approvals,[]);
 assert.deepEqual(updated.inheritance.items.map(i=>i.action),['missing','generate']);
 assert.deepEqual((await f.ok(observation+'/prepare',scope)).list.rows,saved.rows);
 await save([barFix]);
 const next={...scope,componentRevision:revisionId,listSha256:updated.listSha256};
 const review=await f.ok(barsApi,next);
 await f.ok(barsApi,{...next,digest:review.digest,changes:[barFix]},409);
 assert.equal((await read()).version,2);
});

test('旧条复核分析限定普通清单的勾选项，拒绝越界回传和整表应用',async t=>{
 const bar={...recognizedPanel,...barFix,englishName:'level-fill',name:'经验填充',artworkTexts:[],
  repeatBoxes:[[5,26,75,36]],instanceDetails:[{},{progress:{visibleBBox:null,direction:'left-to-right',value:0}}]};
 let components=[bar,recognizedPanel];
 const remote=analysisProvider(()=>({components,ordinaryTexts:[]}));
 const {f,target,read,saved,scope}=await oldBars(t,remote,{track:{repeatBoxes:[[2,24,78,38]]},repeatBoxes:[[5,26,21,36]]});
 const selection=await enableAnalysis(f,remote);
 const {recognitionScope:base}=await readAnalysis(f,target);
 const canvas={...base,changes:[{id:'C02',englishName:'level-fill'}],barReview:['C02']};
 const analyze=async()=>{
  await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
  return resultFor(f,target);
 };
 const bad=await analyze();
 assert.notEqual(bad.status,'completed');
 components=[bar];
 const task=await analyze();
 assert.equal(task.status,'completed',task.message);
 assert.deepEqual(task.barReview,['C02']);
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-bars');
 assert.equal(page.$('#bar-full-C02-2').value,'5,26,75,36');
 assert.equal(page.$('#bar-visible-C02-2').value,'0');
 await f.ok(observation+'/change-members',{...scope,operation:'recognize',taskId:task.id},409);
 assert.deepEqual(await read(),saved);
});

test('旧条复核从组件观察进入、取消、手填并保存，制作确认仅带入勾选填充',async t=>{
 const {f,read,saved}=await oldBars(t);
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 const el=id=>page.$('#'+id);
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 assert.equal(el('canvas-observation-bars')?.hidden,false);
 await page.click('#canvas-observation-bars');
 await page.click('#bar-cancel');
 assert.deepEqual(await read(),saved);
 await page.click('#canvas-observation-bars');
 const select=el('bar-C02');
 select.checked=true;select.onchange();
 el('bar-full-C02').value='5,6,75,16';
 for(const key of ['ends','texture','basis'])el('bar-'+key+'-C02').value=barFix.fill[key];
 el('bar-direction-C02').value='left-to-right';
 el('bar-full-C02').oninput();
 assert.match(el('bar-result-C02').textContent,/30%/);
 await page.click('#bar-save');
 assert.equal(el('bar-dialog').open,false,el('bar-status').textContent);
 assert.equal(el('canvas-observation-member-C01').checked,false);
 assert.equal(el('canvas-observation-member-C02').checked,true);
 await page.click('#canvas-observation-changes');
 assert.equal(el('canvas-observation-limit').value,'1');
 const revision=el('canvas-observation-revision');
 revision.value=saved.id;await revision.onchange();
 assert.match(el('canvas-observation-bars').textContent,/返回当前修订/);
 await page.click('#canvas-observation-bars');
 assert.equal(el('canvas-observation-bars').textContent,'复核旧进度条');
 assert.deepEqual((await read()).approvals,[]);
});

test('旧条复核同一素材逐处核对内沿，保留空值和反向显示进度',async t=>{
 const {f,read,saved}=await oldBars(t,undefined,{track:{repeatBoxes:[[2,24,78,38]]},repeatBoxes:[[54,26,75,36]]});
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-bars');
 const el=id=>page.$('#bar-'+id);
 assert.equal(el('C02').disabled,false);
 el('C02').checked=true;el('C02').onchange();
 for(const key of ['ends','texture','basis'])el(key+'-C02').value=barFix.fill[key];
 el('full-C02').value='5,6,75,16';
 el('direction-C02').value='left-to-right';
 el('visible-C02').value='0';
 el('full-C02-2').value='5,26,75,36';
 await page.click('#bar-save');
 assert.deepEqual(await read(),saved);
 el('direction-C02-2').value='right-to-left';
 el('direction-C02-2').oninput();
 assert.match(el('result-C02').textContent,/0%/);
 assert.match(el('result-C02-2').textContent,/30%/);
 await page.click('#bar-save');
 assert.equal(el('dialog').open,false,el('status').textContent);
 const bar=(await read()).observations.find(o=>o.componentId==='C02');
 assert.deepEqual(bar.repeatBoxes,[[5,26,75,36]]);
 assert.deepEqual(bar.instanceDetails.map(i=>i.progress),[
  {direction:'left-to-right',value:0,visibleBBox:null},{direction:'right-to-left',value:.3,visibleBBox:[54,26,75,36]}]);
});

test('旧条复核遇到缺底槽、无填充、保存失败及并发调整时保留原修订',async t=>{
 const {f,scope,saved,read}=await oldBars(t);
 const {digest}=await f.ok(barsApi,scope);
 const request={...scope,digest,changes:[barFix]};
 const backup=saved.filePath.replace(/\.md$/,'.rev-1.md');
 await writeFile(backup,'保留用户文件',{flag:'wx'});
 await f.ok(barsApi,request,409);
 assert.equal((await read()).id,saved.id);
 await rename(backup,backup+'.saved');
 await f.ok(barsApi,request);
 const now=await read();
 const next={...scope,componentRevision:now.id,listSha256:now.listSha256};
 await f.ok(observation+'/save-position',{...next,componentId:'C01',referenceBBox:[1,4,78,18],evidence:'调整底槽位置'});
 await f.ok(barsApi,next,409);
 const other=await oldBars(t);
 await other.f.ok(observation+'/save-position',{...other.scope,componentId:'C01',clearPosition:true});
 const missing={...other.scope,observationVersion:1};
 assert.match((await other.f.ok(barsApi,missing)).items[0].reason,/缺少匹配底槽/);
 const plain=await fixture(t);
 const page=await openEditorPage({origin:plain.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+plain.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-bars');
 assert.match(page.$('#bar-status').textContent,/没有待复核/);
 await page.click('#bar-cancel');
 assert.equal(page.$('#bar-dialog').open,false);
 assert.deepEqual((await plain.ok(barsApi,{projectId:plain.projectId,pageId:plain.pageId,sourceVersionId:plain.source.id,
  sourceSha256:sha(plain.sourceBytes),listSha256:sha(list),componentRevision:plain.revisionId,observationVersion:0})).items,[]);
});

test('旧条复核继承清单仅分析勾选填充，保留待核对的底槽身份和原观察',async t=>{
 const remote=analysisProvider(()=>({components:[{...recognizedPanel,...barFix,englishName:'level-fill',name:'经验填充',artworkTexts:[]}],ordinaryTexts:[]}));
 const {f}=await oldBars(t,remote),inherit='/api/canvas/component-inheritance';
 const selection=await enableAnalysis(f,remote),{projectId,pageId}=f;
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'目标.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId};
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,options:{auto:false}};
 const preview=await f.ok(inherit+'/preview',data);
 await f.ok(inherit+'/apply',{...data,digest:preview.digest,decisions:preview.items.map(({uid})=>({uid,action:'review'}))});
 const {recognitionScope:base,lists:[before]}=await readAnalysis(f,target);
 const canvas={...base,changes:[{id:'C02',englishName:'level-fill'}],barReview:['C02']};
 await f.ok(observation+'/recognize',{...target,...selection,operationId:randomUUID(),canvas},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 const {changes,...identity}=base;
 const scope={...target,...identity},review=await f.ok(barsApi,scope);
 await f.ok(barsApi,{...scope,digest:review.digest,changes:[barFix]});
 const {list:updated}=await f.ok(observation+'/prepare',target);
 assert.deepEqual(updated.inheritance.items[0],before.inheritance.items[0]);
 assert.deepEqual(updated.observations[0].referenceBBox,before.observations[0].referenceBBox);
 assert.deepEqual(updated.inheritance.barReview.keys,['level-fill']);
});

test('旧条重制单独展示成员、复用与待核对数量，取消后保留修订且不批准制作',async t=>{
 const {f,scope,read}=await oldBars(t);
 const {digest}=await f.ok(barsApi,scope);
 await f.ok(barsApi,{...scope,digest,changes:[barFix]});
 const saved=await read(),page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-changes');
 const text=page.$('#canvas-observation-scope').textContent;
 assert.match(text,/C02 经验填充.*上限 1 次.*最多新增生图 1 次/);
 assert.match(text,/复用 0 项.*待核对 0 项.*缺素材 1 项/);
 await page.click('#canvas-observation-cancel-production');
 assert.equal(page.$('#canvas-observation-intent').value,'list-only');
 assert.deepEqual(await read(),saved);
});

const restorationApi='/api/canvas/component-restoration/';
const planFor=(f,scope)=>f.ok(restorationApi+'state?'+new URLSearchParams(scope));

test('旧亮段按原观察框预览、保存和导出，保留高清素材',async t=>{
 const {f,scope}=await oldBars(t),short=solidPng(42,20,22);
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:short});
 const {restoration}=await planFor(f,scope),input={...scope,versionId:restoration.versionId};
 const check=layers=>{
  const bar=layers.find(l=>l.restorationMember?.id==='C02');
  assert.deepEqual([bar.x,bar.y,bar.width,bar.height],[5,6,21,10]);
  assert.equal(bar.clip,undefined);
  assert.equal(bar.progress,undefined);
  return bar;
 };
 check((await f.ok(restorationApi+'preview',input)).layout.layers);
 await f.ok(restorationApi+'generate',{...input,revision:(await f.ok(f.projectPath)).revision});
 const project=await f.ok(f.projectPath);
 check(project.pages[0].instances);
 const prepared=await f.ok(f.projectPath+'/prepare-export',{pageId:f.pageId,revision:project.revision});
 const fonts=[{instanceId:prepared.layout.layers.find(l=>l.type==='text').id,fontFamily:'sans-serif',available:true}];
 const result=await f.ok(f.projectPath+'/finish-export',{exportId:prepared.id,png:f.sourceBytes.toString('base64'),fonts,includeOriginals:true});
 const file=path=>f.ok(f.projectPath+'/exports/'+result.id+'/'+path);
 const layout=await file('layout.json'),bar=check(layout.layers),design=await file(bar.asset);
 assert.deepEqual(pngSize(design),{width:21,height:10});
 assert.equal(samplePng(design,21,10).at(-1),255);
 assert.equal(sha(await file(layout.assets.find(a=>a.path===bar.asset).original.path)),sha(short));
});

test('旧亮段另有内沿记录时，仍须核对原素材制作范围',async t=>{
 const {f,scope}=await oldBars(t,undefined,{fillBounds:[5,6,75,16]});
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:solidPng(42,20,22)});
 assert.deepEqual((await f.ok(barsApi,scope)).items[0].referenceBBox,[5,6,75,16]);
 const {restoration}=await planFor(f,scope);
 const {layout}=await f.ok(restorationApi+'preview',{...scope,versionId:restoration.versionId});
 const bar=layout.layers.find(l=>l.restorationMember?.id==='C02');
 assert.deepEqual([bar.x,bar.y,bar.width,bar.height],[5,6,21,10]);
 assert.equal(bar.clip,undefined);
});

test('旧亮段与核实后的原满条分别保存，重开可独立读取两种范围',async t=>{
 const {f,scope}=await oldBars(t,undefined,{fillBounds:[5,6,75,16],description:'包含 100% 满条，排除金框'});
 const parts={C01:solidPng(152,28,33),C02:solidPng(140,20,22)};
 const save=async reviewed=>{
  await legacyReceipt(f,scope,parts,reviewed);
  const {items:[item],digest}=await f.ok(barsApi,scope);
  assert.equal(item.status,reviewed?'reuse':'review');
  if(reviewed)assert.match((await f.ok(barsApi,{...scope,digest,changes:[barFix]},409)).error,/已是满条/);
  const {restoration}=await planFor(f,scope);
  const revision=(await f.ok(f.projectPath)).revision;
  const {nodeId}=await f.ok(restorationApi+'generate-node',{...scope,nodeId:f.source.id,imageVersionId:f.source.versionId,
   versionId:restoration.versionId,revision});
  return (await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 };
 const original=await save(false),verified=await save(true);
 assert.notEqual(verified.id,original.id);
 const bar=async node=>(await f.ok(node.preview.layoutUrl)).layout.layers.find(l=>l.restorationMember?.id==='C02');
 assert.equal((await bar(original)).width,21);
 const full=await bar(verified);
 assert.equal(full.width,70);
 assert.deepEqual(full.clip,{x:0,y:0,width:21,height:10});
});

test('旧条重制拒绝按新修订改挂旧短条或没有审核依据的回执',async t=>{
 const {f,scope,read}=await oldBars(t),short=solidPng(42,20,22);
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:short});
 const {digest}=await f.ok(barsApi,scope);
 const {revisionId}=await f.ok(barsApi,{...scope,digest,changes:[barFix]});
 const next={...scope,componentRevision:revisionId,listSha256:(await read()).listSha256};
 for(const C02 of [short,solidPng(140,20,77)]){
  await legacyReceipt(f,next,{C02});
  const {restoration,members}=await planFor(f,next);
  assert.equal(restoration.available,1);
  assert.equal(restoration.versionId,null);
  assert.equal(members[1].status,'invalid');
  assert.match(members[1].reason,/满条/);
  assert.notEqual((await f.ok(barsApi,next)).items[0].status,'reuse');
 }
});

async function remakeFixture(f,read,next){
 const production='/api/canvas/component-production/';
 const confirm=()=>f.ok(observation+'/confirm',{...next,intent:'production',componentIds:['C02'],callLimit:1,attemptPolicy:'stop-on-first-failure'});
 await confirm();await confirm();
 const approvals=(await read()).approvals;
 assert.equal(approvals.length,1);
 const handoff=()=>f.ok(production+'handoff',{...next,componentApproval:approvals[0].id});
 const {taskId,packageSha256}=await handoff(),actor=randomUUID();
 const execute=(action,params)=>f.ok(production+'execute',{taskId,packageSha256,actor:action==='assign'?randomUUID():actor,action,params});
 await execute('assign');
 const claim=await execute('take');
 assert.deepEqual(claim.scope,['C02']);
 const {requestId}=await execute('initialize',fixtureSpecs(claim.scope));
 const {prepared}=await execute('advance');
 const args={component_id:'C02',phase:'direct',attempt_id:prepared.attempt_id};
 async function accept(png){
  const result=JSON.stringify({image_url:'data:image/png;base64,'+png.toString('base64')});
  const result_json_path=join(claim.returns,prepared.attempt_id+'.json');
  await writeFile(result_json_path,result);
  return execute('accept',{...args,result_json_path,forwarded:true,expected_result_fingerprint:sha(result),expected_image_sha256:sha(png)});
 }
 return {first:approvals[0],confirm,execute,taskId,handoff,accept,args,claim,requestId,production};
}

test('旧条重制保留原稿与人工布局，正式采用需独立的满条回执，保存后可按实际进度导出',async t=>{
 const {f,scope,read}=await oldBars(t,undefined,{track:{z:-2,repeatBoxes:[[2,24,78,38],[2,44,78,58]]},z:-1});
 const saveNode=async(target,versionId)=>{
  const {revision}=await f.ok(f.projectPath);
  const {nodeId}=await f.ok(restorationApi+'generate-node',{...target,nodeId:f.source.id,imageVersionId:f.source.versionId,versionId,revision});
  return (await f.ok(f.route)).nodes.find(node=>node.id===nodeId);
 };
 const short=solidPng(42,20,22),manual=solidPng(90,12,80);
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:short});
 const layer=await saveNode(scope,(await planFor(f,scope)).restoration.versionId);
 const {layout:{layers:[track,second,third,fill,text]}}=await f.ok(layer.preview.layoutUrl);
 assert.deepEqual([track,second,third].map(l=>[l.restorationMember.instance??0,l.y]),[[0,4],[1,24],[2,44]]);
 const id=randomUUID();
 await f.ok(f.route+'/nodes/'+layer.id+'/versions/'+layer.versionId+'/save',{operationId:randomUUID(),
  images:[{id,componentId:track.componentId,png:manual.toString('base64')}],
  layers:[{...track,versionId:id,locked:true,x:4},{...text,content:'人工标题',x:8},{...fill,y:9},{...third,versionId:id,y:43}]});
 const old=(await f.ok(f.route)).nodes.find(n=>n.id===layer.id);
 const snapshot=await f.ok(old.preview.layoutUrl);
 const {digest}=await f.ok(barsApi,scope);
 const change={...barFix,referenceBBox:[6,7,74,15],progress:{value:.25,direction:'left-to-right',visibleBBox:[6,7,23,15]}};
 const {revisionId}=await f.ok(barsApi,{...scope,digest,changes:[change]});
 const list=await read(),next={...scope,componentRevision:revisionId,listSha256:list.listSha256};
 assert.equal(list.inheritance.items[0].asset.kind,'manual');
 assert.equal(list.inheritance.items[0].asset.sha256,sha(manual));
 const {claim,requestId,execute,production,taskId,handoff,accept,args}=await remakeFixture(f,read,next);
 const contract=JSON.parse(await readFile(join(claim.outputDirectory,'two-stage-contract.json')));
 const identity=contract.component_identities.C01;
 assert.deepEqual(identity.bbox,change.referenceBBox);
 assert.match(identity.visual_spec.completion,/100% 满条/);
 const sync=()=>f.ok(production+'sync',{requestId});
 assert.equal((await execute('advance')).boundary,'reconcile');
 assert.equal((await sync()).summary.reserved_calls,1);
 assert.equal((await handoff()).taskId,taskId);
 assert.equal((await planFor(f,next)).restoration.versionId,null);
 // 仅供临时工程的可解码合成样本，204 × 24 红色圆角条，顶部一条高光。
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMwAAAAYCAYAAAC2jRLLAAAArklEQVR4nO3boRHCMBSA4SZLMAAj4OtQzIvC4RmhA3QKUO0lgR48Q8vxfeolNc/8V5XUNa67/b29g3/Vj0Mqz9WhjOVwOn5rJ9ic2/kyz2U08+DPAsumaHLXiQXemRpJYoHP5bUXgF8iGAgQDAQIBgIEAwGCgQDBQIBgIEAwECAYCBAMBAgGAgQDAYKBAMFAQG7fLAOv9eOQ8jSsvQxsWfVEubwAamUbeekD8NzEA0fgJUYfBAVaAAAAAElFTkSuQmCC','base64');
 const candidate=await accept(png);
 assert.equal(candidate.state,'saved');
 assert.equal((await sync()).members[0].status==='qualified',false);
 assert.equal((await planFor(f,next)).restoration.versionId,null);
 assert.deepEqual(await f.ok(old.preview.layoutUrl),snapshot);
 const pixels=samplePng(await readFile(candidate.candidate_path),204,24);
 assert.equal(pixels[3],0);
 for(let x=0;x<204;x++)assert.deepEqual([...pixels.subarray((12*204+x)*4,(12*204+x)*4+4)],[194,23,35,255]);
 const canonical=(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v;
 const checks=keys=>Object.fromEntries(keys.map(key=>[key,{status:'pass',observed:'隔离矩形样本红色主体横贯两端，圆角外透明'}]));
 const review_note={schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'隔离合成回执夹具',
  candidate_sha256:sha(png),identity_sha256:sha(JSON.stringify(identity,canonical)),checks:checks(Object.keys(identity.visual_spec)),
  transparency:checks(['light_background','dark_background','holes_edges'])},output:{mode:'透明PNG',status:'pass',details:'仅供离线软件回归'}};
 await execute('commit',{...args,review_note});
 const delivered=await sync();
 assert.equal(delivered.members[0].status,'qualified');
 const {restoration}=await planFor(f,next);
 assert.ok(restoration.versionId,JSON.stringify(restoration.issues));
 const input={...next,versionId:restoration.versionId};
 const check=layers=>{
  const [track,title,bar]=layers;
  // 底槽第二处由用户删除，第三处沿用用户移动后的位置。
  assert.deepEqual(layers.filter(l=>l.restorationMember?.id==='C01').map(l=>[l.restorationMember.instance??0,l.y]),[[0,4],[2,43]]);
  assert.deepEqual([track.locked,track.x,title.content,title.x],[true,4,'人工标题',8]);
  assert.deepEqual([bar.x,bar.y,bar.width,bar.height],[6,10,68,8]);
  assert.deepEqual(bar.progress,change.progress);
  assert.deepEqual(bar.clip,{x:0,y:0,width:17,height:8});
  return bar;
 };
 check((await f.ok(restorationApi+'preview',input)).layout.layers);
 const fresh=await saveNode(next,restoration.versionId);
 assert.notEqual(fresh.id,old.id);
 const reopened=await f.ok(fresh.preview.layoutUrl);
 check(reopened.layout.layers);
 assert.equal(sha(await f.ok(reopened.assets.find(a=>a.versionId===reopened.layout.layers[0].versionId).url)),sha(manual));
 assert.deepEqual(await f.ok(old.preview.layoutUrl),snapshot);
 assert.equal((await f.ok(barsApi,next)).items[0].status,'reuse');
 await f.ok(restorationApi+'generate',{...input,revision:(await f.ok(f.projectPath)).revision});
 const project=await f.ok(f.projectPath);
 check(project.pages[0].instances);
 const preparedExport=await f.ok(f.projectPath+'/prepare-export',{pageId:f.pageId,revision:project.revision});
 const fonts=[{instanceId:preparedExport.layout.layers[1].id,fontFamily:'sans-serif',available:true}];
 const resultExport=await f.ok(f.projectPath+'/finish-export',{exportId:preparedExport.id,png:f.sourceBytes.toString('base64'),fonts,includeOriginals:true});
 const file=path=>f.ok(f.projectPath+'/exports/'+resultExport.id+'/'+path);
 const layout=await file('layout.json'),bar=check(layout.layers);
 const design=await file(bar.asset);
 assert.deepEqual(pngSize(design),{width:68,height:8});
 const rgba=samplePng(design,68,8);
 for(const x of [0,67])assert.equal(rgba[(4*68+x)*4+3],255);
 assert.equal(sha(await file(layout.assets.find(a=>a.path===bar.asset).original.path)),sha(png));
 assert.deepEqual(await f.ok(old.preview.layoutUrl),snapshot);
});

test('旧条重制不沿用旧审批或相同短条摘要，不能据此标记满条可复用',async t=>{
 const {f,scope,read}=await oldBars(t),short=solidPng(42,20,22);
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:short});
 const {digest}=await f.ok(barsApi,scope);
 const {revisionId}=await f.ok(barsApi,{...scope,digest,changes:[barFix]});
 const next={...scope,componentRevision:revisionId,listSha256:(await read()).listSha256};
 await f.ok(observation+'/confirm',{...next,intent:'production',componentIds:['C02'],callLimit:1,attemptPolicy:'stop-on-first-failure'});
 const approved=await read();
 const {target}=await f.ok('/api/canvas/component-production/prepare',{...next,componentApproval:approved.approvals[0].id});
 const folder=join(f.root,'projects','.canvas-component-production');
 await mkdir(folder,{recursive:true});
 for(const [approvalId,png] of [[randomUUID(),solidPng(140,20,66)],[target.approvalId,short]]){
  const requestId=sha(approvalId),path=join(f.root,requestId+'.png');
  await writeFile(path,png);
  const artifacts=[{id:sha(png),kind:'qualified',sha256:sha(png),path}];
  const members=[{componentId:'C02',stageComponentId:'C01',row:approved.rows[1],status:'qualified',artifacts}];
  const record={requestId,target:{...target,approvalId},materialsRoot:f.root,registeredAt:new Date().toISOString(),members};
  await writeFile(join(folder,f.projectId+'_'+f.pageId+'_'+requestId+'.json'),JSON.stringify(record));
  const {restoration}=await planFor(f,next);
  assert.equal(restoration.available,1);
  assert.equal(restoration.versionId,null);
  assert.notEqual((await f.ok(barsApi,next)).items[0].status,'reuse');
 }
});

test('旧条重制保留原分层稿中人工替换的填充，复核不能覆盖或新增审核',async t=>{
 const {f,scope,read}=await oldBars(t),manual=solidPng(40,12,55);
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:solidPng(42,20,22)});
 const {versionId}=(await planFor(f,scope)).restoration;
 const {nodeId}=await f.ok(restorationApi+'generate-node',{...scope,nodeId:f.source.id,imageVersionId:f.source.versionId,
  versionId,revision:(await f.ok(f.projectPath)).revision});
 const node=(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 const {layout:{layers:[track,bar,text]}}=await f.ok(node.preview.layoutUrl);
 const id=randomUUID();
 await f.ok(f.route+'/nodes/'+nodeId+'/versions/'+node.versionId+'/save',{operationId:randomUUID(),
  images:[{id,componentId:bar.componentId,png:manual.toString('base64')}],layers:[track,{...bar,versionId:id},text]});
 const {items:[item],digest}=await f.ok(barsApi,scope);
 assert.equal(item.status,'blocked');
 assert.equal(item.asset.kind,'manual');
 assert.equal(item.asset.sha256,sha(manual));
 await f.ok(barsApi,{...scope,digest,changes:[barFix]},409);
 assert.deepEqual((await read()).approvals,[]);
});

test('旧条重制拒绝旧短条候选后仅追加一次重试确认，原请求保留用量',async t=>{
 const {f,scope,read}=await oldBars(t),short=solidPng(42,20,22);
 await legacyReceipt(f,scope,{C01:solidPng(152,28,33),C02:short});
 const {digest}=await f.ok(barsApi,scope);
 const {revisionId}=await f.ok(barsApi,{...scope,digest,changes:[barFix]});
 const next={...scope,componentRevision:revisionId,listSha256:(await read()).listSha256};
 const {confirm,first,requestId,execute,production,accept,args}=await remakeFixture(f,read,next);
 await accept(short);
 const reason='旧稿亮段缺少满值右端，主体宽高比不符';
 await execute('reject',{...args,candidate_sha256:sha(short),reason,review:{content_status:'fail',details:reason}});
 assert.equal((await execute('advance')).boundary,'first-failure');
 const failed=await execute('finish');
 assert.equal(failed.reserved,1);
 assert.equal(failed.remaining,0);
 assert.equal((await planFor(f,next)).restoration.versionId,null);
 await confirm();await confirm();
 const approvals=(await read()).approvals;
 assert.equal(approvals.length,2);
 assert.deepEqual(approvals[0],first);
 assert.deepEqual(approvals[1].retryOf,[requestId]);
 assert.equal((await f.ok(production+'progress?requestId='+requestId)).reserved,1);
});

test('实例状态随同一版彩色贴图还原，独立于锁定，重开和备份导入后可继续保存',async t=>{
 const details=[{placementId:'left',z:1,presentation:{grayscale:0},interactable:false},
  {placementId:'right',z:3,presentation:{grayscale:1},controlId:'award',interactable:true,
   condition:'尚未解锁',actionHint:'查看条件',restoreWhen:'已解锁'}];
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[40,29,78,59]],instanceDetails:details});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await qualifyRestorationComponent({ok:f.ok,...target,directory:f.root});
 const node={...target,nodeId:f.source.id,imageVersionId:f.source.versionId},base='/api/canvas/component-restoration';
 const {restoration:{versionId}}=await f.ok(base+'/state?'+new URLSearchParams(node));
 const {revision}=await f.ok(f.projectPath);
 const {nodeId}=await f.ok(base+'/generate-node',{...node,versionId,revision});
 const getUrl=async route=>(await f.ok(route)).nodes.find(n=>n.id===nodeId).preview.layoutUrl;
 const check=async(url,locked,restored=false)=>{
  const {layout:{layers},assets}=await f.ok(url);
  assert.equal(assets.length,1);
  const [a,text,b]=layers;
  assert.equal(a.versionId,b.versionId);
  assert.equal(text.interactable??null,null);
  assert.equal(text.presentation,undefined);
  assert.equal(b.locked,locked);
  for(const [index,l] of [a,b].entries()){
   const {z,placementId,...state}=details[index];
   assert.equal(l.restorationMember.placementId,placementId);
   for(const [k,v] of Object.entries(state))assert.deepEqual(l[k],v);
  }
  const changed=restored?{...b,presentation:{grayscale:0},interactable:null}:{...b,locked:!locked};
  await f.ok(url.replace(/\/layers$/,'/save'),{operationId:randomUUID(),layers:[a,text,changed],groups:[],images:[]});
 };
 await check(await getUrl(f.route),false);
 await check(await getUrl(f.route),true);
 const archive=await f.ok(f.projectPath+'/backup',{});
 const {project}=await f.ok('/api/project-import',{archive},201);
 const route=f.route.replace(f.projectId,project.id);
 await check(await getUrl(route),false,true);
 const {layout:{layers:[,,changed]}}=await f.ok(await getUrl(route));
 assert.equal(changed.presentation.grayscale,0);
 assert.equal(changed.interactable,null);
});


test('实例状态修改核对当前页作用层，异常可修正，首次写入前保存可恢复工程',async t=>{
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[40,29,78,59]],instanceDetails:[{z:1},{z:3}]});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const read=async()=>(await readAnalysis(f,target)).lists.at(-1);
 const {listSha256,observationVersion}=await read();
 const edit=(presentationChanges,status)=>f.ok(observation+'/save-position',{...target,componentRevision:f.revisionId,
  listSha256,sourceSha256:sha(f.sourceBytes),observationVersion,componentId:'C01',presentationChanges},status);
 const first={componentId:'C01',instance:0,controlId:'claim',presentation:{grayscale:1},interactable:true};
 const second={...first,instance:1,presentation:{grayscale:0},controlId:'claimed',interactable:false};
 const title={textIndex:0,controlId:'claim',presentation:{grayscale:1},interactable:true};
 for(const [change,pattern] of [[{...title,pageId:randomUUID()},/当前页/],[{...title,interactable:false},/交互/],
  [{...title,presentation:{grayscale:1.1}},/灰度/],[{...title,presentation:{grayscale:-0.1}},/灰度/],
  [{...second,instance:2},/核对/],[{...title,interactable:'false'},/交互/]]){
  assert.match((await edit([first,change],400)).error,pattern);
 }
 assert.equal((await read()).observationVersion,observationVersion);
 await edit([first,second,title]);
 const next=await read(),[a,b]=next.observations[0].instanceDetails;
 assert.ok(a.placementId&&b.placementId&&a.placementId!==b.placementId);
 assert.deepEqual([a.z,b.z,a.interactable,b.interactable,next.ordinaryTexts[0].presentation.grayscale],[1,3,true,false,1]);
 const project=await f.ok(f.projectPath);
 assert.ok(project.requiredFeatures.includes('instance-grayscale-v1'));
 const archive=JSON.parse(await readFile(join(f.root,'projects',f.projectId,project.presentationBackup),'utf8'));
 const {project:old}=await f.ok('/api/project-import',{archive},201);
 assert.deepEqual(old.canvasComponentLists.at(-1).observations[0].instanceDetails,[{z:1},{z:3}]);
});


test('实例状态重排按身份和原图框保留进度、归属与层序，无法定位只标记受影响位置',async t=>{
 const a=[4,3,34,25],b=[44,3,74,25],left=[6,8,30,12],right=[46,8,70,12];
 const track={...panel,referenceBBox:a,repeatBoxes:[b],instanceDetails:[
  {z:0,placementId:'A',interactable:null},{z:1,placementId:'B',presentation:{grayscale:1}}]};
 const bar={...panel,componentId:'C02',referenceBBox:left,repeatBoxes:[right],
  fill:{track:'sign-in-panel',ends:'圆弧',texture:'高光',basis:'两处满条内沿完整可辨'},
  instanceDetails:[{z:3,placementId:'C',owner:'sign-in-panel',ownerInstance:0,progress:{value:.5,direction:'left-to-right',visibleBBox:[6,8,18,12]}},
   {z:4,placementId:'D',owner:'sign-in-panel',ownerInstance:1,progress:{value:0,direction:'left-to-right',visibleBBox:null},presentation:{grayscale:1}}]};
 const source=list+'| C02 | 经验填充 | 按 100% 满条制作，排除底槽和文字 | 透明PNG | level-fill |\n';
 const f=await fixture(t,null,undefined,null,{list:source,observations:[track,bar]});
 const scope={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const publish=async observations=>{
  const {target}=await f.ok(observation+'/prepare',scope);
  await f.ok(observation+'/publish',{target,listPath:f.listPath,listSha256:sha(source),observations});
  return (await readAnalysis(f,scope)).lists.at(-1).observations;
 };
 const reversed={...track,referenceBBox:b,repeatBoxes:[a],instanceDetails:undefined};
 const [first,second]=await publish([reversed,{...bar,referenceBBox:right,repeatBoxes:[left],instanceDetails:[{placementId:'D'},{placementId:'C'}]}]);
 assert.deepEqual(first.instanceDetails,[track.instanceDetails[1],track.instanceDetails[0]]);
 assert.deepEqual(second.instanceDetails,[{...bar.instanceDetails[1],ownerInstance:0},{...bar.instanceDetails[0],ownerInstance:1}]);
 const moved=(await publish([{...reversed,referenceBBox:[43,3,74,25]}])).find(o=>o.componentId==='C01');
 assert.equal(moved.instanceDetails[0].presentation,undefined);
 assert.match(moved.instanceDetails[0].presentationReview,/待核对/);
 assert.deepEqual(moved.instanceDetails[1],track.instanceDetails[0]);
});


test('实例状态在观察中选择图标与文字，保留红点和锁标原色，支持撤销、重做和重开',browserTestOptions,async t=>{
 const extra=['图标','红点','锁标'];
 const additional=extra.map((name,i)=>'| C0'+(i+2)+' | '+name+' | 包含独立造型，排除底板 | 透明PNG | overlay-'+i+' |\n').join('');
 const overlays=extra.map((name,i)=>({...panel,componentId:'C0'+(i+2),referenceBBox:[45+i*7,4,50+i*7,9],z:i+3}));
 const f=await fixture(t,null,undefined,null,{list:list+additional,observations:[{...panel,repeatBoxes:[[44,3,74,25]]},...overlays]});
 const profile=await mkdtemp(join(tmpdir(),'ls-placement-'));
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 if(!edge)return;
 const field=id=>'document.getElementById('+JSON.stringify(id)+')';
 async function click(id){
  const el=field(id);
  await edge.wait(el+'?.getClientRects().length && !'+el+'.disabled',160);
  await edge.evaluate(el+'.click()');
 }
 const open=async()=>{
  await edge.call('Page.navigate',{url:f.url.href});
  await click('image-version-node-'+f.source.id);
  await click('image-version-component-observation');
  await click('canvas-observation-select-C01');
  await click('presentation-panel');
 };
 await open();
 await click('presentation-scope-1');
 await click('presentation-1-C02-0');
 await click('presentation-1-text-0');
 await edge.evaluate(`${field('presentation-gray-1')}.value="1";${field('presentation-click-1')}.value="true"`);
 await edge.evaluate(field('presentation-action-1')+'.focus()');
 await edge.call('Input.insertText',{text:'查看解锁条件'});
 await edge.evaluate(field('canvas-observation-left')+'.value="5"');
 await click('canvas-observation-save-position');
 await edge.wait(field('canvas-observation-edit-status')+'.textContent.includes("已保存观察框")');
 assert.equal(await edge.evaluate(field('presentation-action-1')+'.value'),'查看解锁条件');
 await click('presentation-save-1');
 const row=field('canvas-observation-row-C01')+'.textContent';
 await edge.wait(row+'.includes("程序置灰")');
 await click('canvas-observation-undo');
 await edge.wait('!'+row+'.includes("程序置灰")');
 await click('canvas-observation-redo');
 await edge.wait(row+'.includes("程序置灰")');
 await open();
 assert.equal(await edge.evaluate(field('presentation-click-1')+'.value'),'true');
 assert.equal(await edge.evaluate(field('presentation-action-1')+'.value'),'查看解锁条件');
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 const {ordinaryTexts,observations}=(await readAnalysis(f,target)).lists.at(-1);
 const [base,icon,red,lock]=observations.toSorted((a,b)=>a.componentId.localeCompare(b.componentId));
 const group=[base.instanceDetails[1],icon.instanceDetails[0],ordinaryTexts[0]];
 assert.ok(group.every(l=>l.presentation.grayscale===1&&l.interactable===true&&l.controlId===group[0].controlId));
 assert.equal(base.instanceDetails[0].presentation,undefined);
 assert.equal(red.instanceDetails,undefined);
 assert.equal(lock.instanceDetails,undefined);
});


test('观察清单未装配时可单独下载已审核组件和重复框，其他缺件不阻塞，旧修订拒绝下载',browserTestOptions,async t=>{
 const rows=list+'| C02 | 待制作 | 绿色金边，排除数字 | 透明PNG | green-panel |\n';
 const observations=[{...panel,repeatBoxes:[[44,3,74,25]],instanceDetails:[{z:0},{z:1,presentation:{grayscale:1},controlId:'award',interactable:false}]}];
 const f=await fixture(t,null,undefined,panel,{list:rows,observations});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await legacyReceipt(f,{...target,sourceSha256:sha(f.sourceBytes),listSha256:sha(rows)},{C01:solidPng(30,22,78)},true);
 const profile=await mkdtemp(join(tmpdir(),'ls-unplaced-')),downloads=join(profile,'downloads');
 await mkdir(downloads);
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 if(!edge)return;
 await edge.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 await edge.call('Page.navigate',{url:f.url.href});
 const click=async id=>{
  const el='document.getElementById('+JSON.stringify(id)+')';
  await edge.wait(el+'?.getClientRects().length && !'+el+'.disabled');
  await edge.evaluate(el+'.click()');
 };
 await click('image-version-node-'+f.source.id);
 await click('image-version-component-observation');
 await edge.wait("document.querySelector('#restoration-summary').textContent.includes('1 / 2')");
 assert.ok(await edge.evaluate("document.getElementById('restoration-export-open')?.getClientRects().length"));
 await click('restoration-export-open');
 await click('restoration-select-C01');
 await click('restoration-export');
 let archive;
 for(let i=0;!archive&&i<100;i++){
  await new Promise(resolve=>setTimeout(resolve,40));archive=(await readdir(downloads)).find(name=>name.endsWith('.zip'));
 }
 assert.ok(archive,await edge.evaluate("document.querySelector('#restoration-export-status').textContent"));
 const zip=readZip(await readFile(join(downloads,archive))),layout=JSON.parse(zip.get('layout.json'));
 assert.equal(zip.size,4);
 assert.deepEqual(layout.layers.map(l=>[l.x,l.presentation?.grayscale??0]),[[4,0],[44,1]]);
 assert.equal(layout.controls[0].interactable,false);
 assert.equal(layout.layers[0].versionId,layout.layers[1].versionId);
 assert.equal(layout.source.componentRevision,f.revisionId);
 assert.doesNotMatch([...zip.values()].join(''),/每日签到|待制作/);
 assert.equal((await f.ok(f.route)).nodes.length,1);
 const {restoration}=await f.ok('/api/canvas/component-restoration/state?'+new URLSearchParams(target));
 assert.match((await f.ok('/api/canvas/component-restoration/export-selection',{...target,componentIds:['C01'],selectionDigest:'x'},409)).error,/变化/);
 assert.ok(restoration.selectionDigest);
});

test('从单页面板读取程序说明与布局，独立重建两色四实例和交互',browserTestOptions,async t=>{
 const rows=list+'| C02 | 绿色底板 | 绿色金边，排除数字 | 透明PNG | green-panel |\n';
 const observations=['C01','C02'].map((componentId,i)=>({
  ...panel,componentId,referenceBBox:[4,3+i*16,34,16+i*16],repeatBoxes:[[44,3+i*16,74,16+i*16]],
  instanceDetails:[{z:i*2,placementId:'normal-'+i},{z:i*2+1,placementId:'gray-'+i,presentation:{grayscale:1},
    controlId:'control-'+i,interactable:i===1,condition:i?'未解锁':'已领取',restoreWhen:i?'达到等级':'次日',actionHint:i?'查看条件':''}]
 }));
 const f=await fixture(t,null,undefined,panel,{list:rows,observations});
 const profile=await mkdtemp(join(tmpdir(),'ls-export-state-'));
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 if(!edge)return;
 const parts={};
 for(const [id,color] of [['C01','blue'],['C02','green']]){
  parts[id]=Buffer.from(await edge.evaluate(`(()=>{
   const c=document.createElement('canvas'),ctx=c.getContext('2d');c.width=30;c.height=13;ctx.fillStyle='${color}';
   ctx.fillRect(0,0,30,13);return c.toDataURL().split(',')[1];
  })()`),'base64');
 }
 await legacyReceipt(f,{pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId,sourceSha256:sha(f.sourceBytes),listSha256:sha(rows)},parts,true);
 await edge.call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await edge.call('Page.navigate',{url:f.url.href});
 const click=async id=>{
  const el='document.getElementById('+JSON.stringify(id)+')';
  await edge.wait(el+'?.getClientRects().length && !'+el+'.disabled');
  await edge.evaluate(el+'.click()');
 };
 await click('image-version-node-'+f.source.id);
 await click('image-version-component-observation');
 await click('restoration-preview');
 await click('restoration-confirm');
 await edge.wait("document.querySelector('#canvas-component-review').hidden");
 await click('image-version-adopt');
 await edge.wait("document.querySelector('#page-list').textContent.includes('屏幕适配待确认')");
 await click('export-button');
 await click('export-originals');
 await click('export-generate');
 await edge.wait("document.querySelector('#export-status').textContent.includes('导出已完成')");
 const links=await edge.evaluate("Array.from(document.querySelectorAll('#export-files a,#export-advanced a'),a=>[decodeURI(a.href.split('/exports/')[1].split('/').slice(1).join('/')),a.href,a.textContent])");
 const files=new Map();
 for(const [path,url] of links)files.set(path,await f.ok(url));
 const layout=files.get('layout.json'),manifest=files.get('manifest.json'),guide=files.get(manifest.guide).toString();
 assert.deepEqual(layout.requiredFeatures,['instance-grayscale-v1']);
 assert.equal(layout.schemaVersion,2);
 assert.equal(manifest.assets.length,2);
 assert.equal(files.size,manifest.files.length+1);
 assert.match(links.find(([path])=>path===manifest.guide)[2],/程序实现说明/);
 for(const text of ['绿','未解锁','查看条件','达到等级','次日','已领取','可点击','不可点击','每日签到','共用'])assert.ok(guide.includes(text),text);
 const preview=samplePng(files.get('preview.png'),80,60);
 const rebuilt=Buffer.alloc(80*32*4);
 for(const [i,color] of [[0,[0,0,255]],[1,[0,128,0]]]){
  const [normal,gray]=['normal','gray'].map(key=>layout.layers.find(l=>l.placementId===key+'-'+i));
  assert.equal(normal.asset,gray.asset);
  assert.equal(gray.presentation.grayscale,1);
  const control=layout.controls.find(c=>c.id===gray.controlId);
  assert.deepEqual(control.layerIds,[gray.id]);
  assert.equal(control.interactable,i===1);
  const asset=manifest.assets.find(a=>a.path===gray.asset);
  assert.equal(sha(files.get(asset.original.path)),sha(parts['C0'+(i+1)]));
  for(const layer of [normal,gray]){
   const {x,y,width,height}=layer,texture=samplePng(files.get(layer.asset),width,height);
   assert.deepEqual([...texture.slice(0,3)],color);
   for(let row=0;row<height;row++)for(let col=0;col<width;col++){
    const p=(row*width+col)*4,q=((row+y)*80+col+x)*4;
    const value=Math.round(.2126*texture[p]+.7152*texture[p+1]+.0722*texture[p+2]);
    for(let k=0;k<3;k++)rebuilt[q+k]=layer.presentation?.grayscale?value:texture[p+k];
    rebuilt[q+3]=texture[p+3];
   }
  }
 }
 for(let i=0;i<rebuilt.length;i++)assert.ok(Math.abs(rebuilt[i]-preview[i])<=(i%4===3?0:1));
 const evidence=process.env.LAYERSCENE_EXPORT_EVIDENCE;
 if(evidence){
  await mkdir(evidence,{recursive:true});
  const comparison=Buffer.concat([preview.subarray(0,rebuilt.length),rebuilt]);
  const png=await edge.evaluate(`(()=>{
   const canvas=document.createElement('canvas');canvas.width=80;canvas.height=64;
   const bytes=Uint8ClampedArray.from(atob('${comparison.toString('base64')}'),c=>c.charCodeAt(0));
   canvas.getContext('2d').putImageData(new ImageData(bytes,80,64),0,0);
   return canvas.toDataURL().split(',')[1];
  })()`);
  await writeFile(join(evidence,'preview-and-reconstruction.png'),Buffer.from(png,'base64'));
 }
});

test('实例状态在图版预览、分层与屏幕适配共用原图，灰度保持透明度，切回正常完整恢复',browserTestOptions,async t=>{
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[44,3,74,25]],instanceDetails:[
  {placementId:'first',z:0},{placementId:'second',z:1,presentation:{grayscale:1},interactable:true}]});
 const profile=await mkdtemp(join(tmpdir(),'ls-placement-preview-'));
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 if(!edge)return;
 const bytes=Buffer.from(await edge.evaluate(`(()=>{
  const canvas=document.createElement('canvas');canvas.width=30;canvas.height=22;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#3264dc';ctx.fillRect(0,0,30,11);
  ctx.fillStyle='rgba(50,100,220,0.5)';ctx.fillRect(0,11,30,11);
  return canvas.toDataURL().split(',')[1];
 })()`),'base64');
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await legacyReceipt(f,{...target,sourceSha256:sha(f.sourceBytes),listSha256:sha(list)},{C01:bytes},true);
 const field=id=>'document.getElementById('+JSON.stringify(id)+')';
 async function click(id){
  const el=field(id);
  await edge.wait(el+'?.getClientRects().length && !'+el+'.disabled');
  await edge.evaluate(el+'.click()');
 }
 const verify=async(id,gray)=>{
  await edge.wait(field(id)+'?.naturalWidth===80');
  const png=Buffer.from(await edge.evaluate(field(id)+'.src.split(",")[1]'),'base64');
  const pixels=samplePng(png,80,60),original=samplePng(bytes,30,22);
  for(let y=0;y<22;y++)for(let x=0;x<30;x++){
   const p=((y+3)*80+x+4)*4;
   assert.deepEqual(pixels.subarray(p,p+4),original.subarray((y*30+x)*4,(y*30+x)*4+4));
   const [r,g,b,a]=pixels.subarray(p+160,p+164);
   assert.equal(a,y<11?255:128);
   if(gray)assert.ok(Math.max(r,g,b)-Math.min(r,g,b)<=1,id+' '+[r,g,b]);
   else assert.deepEqual(pixels.subarray(p+160,p+164),pixels.subarray(p,p+4));
  }
 };
 await edge.call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await edge.call('Page.navigate',{url:f.url.href});
 await click('image-version-node-'+f.source.id);
 await click('image-version-component-observation');
 await click('restoration-preview');
 await verify('restoration-image',true);
 await click('restoration-confirm');
 await edge.wait(field('canvas-component-review')+'.hidden');
 const child=(await f.ok(f.route)).nodes.find(n=>n.kind==='layered');
 const {assets:[asset],layout:{layers:[a,b]}}=await f.ok(child.preview.layoutUrl);
 assert.equal(sha(await f.ok(asset.url)),sha(bytes));
 await click('image-version-open-layered-node');
 await click('node-layer-select-'+b.id);
 const screenshot=async layer=>{
  const clip=await edge.evaluate(`(()=>{const {x,y,width,height}=document.querySelector('[data-layer-id="${layer.id}"] img').getBoundingClientRect();return {x:x+width*.3,y:y+height*.2,width:2,height:2,scale:1}})()`);
  return samplePng(Buffer.from((await edge.call('Page.captureScreenshot',{clip})).data,'base64'),1,1);
 };
 const rgb=await screenshot(b);
 assert.ok(Math.max(...rgb.slice(0,3))-Math.min(...rgb.slice(0,3))<=1);
 assert.deepEqual([...(await screenshot(a)).slice(0,3)],[50,100,220]);
 await click('node-layer-gray');
 assert.deepEqual([...(await screenshot(b)).slice(0,3)],[50,100,220]);
 await click('node-layer-undo');
 await edge.wait(field('node-layer-gray')+'.checked');
 await click('node-layer-return');
 await click('image-version-adopt');
 await edge.wait(field('page-list')+'.textContent.includes("屏幕适配待确认")');
 await click('canvas-adaptation-recheck');
 await verify('adaptation-current-image',true);
 await click('project-adaptation-close');
 await click('image-version-node-'+f.source.id);
 await click('image-version-component-observation');
 await click('canvas-observation-select-C01');
 await click('presentation-panel');
 await edge.evaluate(field('presentation-gray-1')+'.value="0"');
 await click('presentation-save-1');
 await edge.wait('!'+field('canvas-observation-row-C01')+'.textContent.includes("程序置灰")');
 await click('restoration-preview');
 await verify('restoration-image',false);
 assert.equal(sha(await f.ok(asset.url)),sha(bytes));
});


test('实例状态兼容既有独立灰图，打开不改写，新增点击行为保留手动位置和原始像素',async t=>{
 const f=await fixture(t);
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const scope={...target,sourceSha256:sha(f.sourceBytes),listSha256:sha(list)};
 const silver=solidPng(30,22,128);
 await legacyReceipt(f,scope,{C01:silver},true);
 const node={...target,nodeId:f.source.id,imageVersionId:f.source.versionId};
 const {restoration:{versionId}}=await planFor(f,node);
 const {nodeId}=await f.ok(restorationApi+'generate-node',{...node,versionId,revision:(await f.ok(f.projectPath)).revision});
 const {preview:{layoutUrl}}=(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 const {layout:{layers:[image,text]},assets:[asset]}=await f.ok(layoutUrl);
 assert.equal(image.presentation,undefined);
 assert.equal(image.interactable??null,null);
 assert.equal(sha(await f.ok(asset.url)),sha(silver));
 await f.ok(layoutUrl.replace(/\/layers$/,'/save'),{operationId:randomUUID(),layers:[{...image,x:11,rotation:6},text],groups:[],images:[]});
 const path=join(f.root,'projects',f.projectId,'project.json'),before=await readFile(path);
 await f.ok(f.projectPath+'/open',{});
 assert.deepEqual(await readFile(path),before);
 await f.ok(observation+'/save-position',{...scope,observationVersion:0,componentId:'C01',presentationChanges:[
  {componentId:'C01',instance:0,interactable:false,presentation:{grayscale:0}}]});
 const next=await planFor(f,node);
 const {layout:{layers:[updated]},assets:[result]}=await f.ok(restorationApi+'preview',{...node,versionId:next.restoration.versionId});
 assert.deepEqual([updated.x,updated.rotation,updated.interactable,updated.presentation.grayscale],[11,6,false,0]);
 assert.equal(sha(Buffer.from(result.png,'base64')),sha(silver));
});

for(const channel of ['聊天','订阅'])test(channel+'签到混合计划保留独立文字、锁标和逐实例交互，只批准蓝色母版',async t=>{
 const palette={group:'sign',difference:'color',target:'#4b81bf',evidence:'金边相同，仅底板颜色不同'};
 const positions={referenceBBox:[4,3,34,25],repeatBoxes:[[4,30,34,52]],instanceDetails:[
  {placementId:'A',z:0,interactable:true},{placementId:'B',z:1,presentation:{grayscale:1},interactable:false}]};
 const green={referenceBBox:[40,3,70,25],repeatBoxes:[[40,30,70,52]],instanceDetails:[
  {placementId:'C',z:0,completeness:.8},{placementId:'D',z:1,presentation:{grayscale:1},interactable:true}],
  palette:{...palette,target:'#269e58'},z:1};
 const lock={referenceBBox:[51,7,58,14],instanceDetails:[{owner:'panel-green',ownerInstance:0,z:3}],z:3};
 const ordinaryTexts=[{content:'领取',referenceBBox:[36,53,70,58],classification:'fixed',purpose:'提示',evidence:'下方',z:4}];
 const remote=analysisProvider(()=>({components:[{...recognizedPanel,...positions,palette,z:0,artworkTexts:[]},
  {...recognizedPanel,...green,id:'C02',englishName:'panel-green',name:'绿底板',description:'绿色边框，排除文字',overlays:['lock'],artworkTexts:[]},
  {...recognizedPanel,...lock,id:'C03',englishName:'lock',name:'金锁',description:'锁标，排除文字',artworkTexts:[]}],ordinaryTexts}));
 const f=await fixture(t,remote),{call,canvasUrl}=await chatObservation(t,f);
 const {target,canvas}=await call({action:'prepare',canvasUrl});
 const destination={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
 if(channel==='聊天'){
  const backupPath=join(f.root,'签到(组件列表).rev-1.md');
  const revised=list+'| C02 | 绿底板 | 绿色边框，排除文字 | 透明PNG | panel-green |\n| C03 | 金锁 | 锁标，排除文字 | 透明PNG | lock |\n';
  await writeFile(backupPath,list);await writeFile(f.listPath,revised);
  await call({action:'publish',target,listPath:f.listPath,listSha256:sha(revised),backupPath,
   observations:[{...panel,...positions,palette},{...panel,...green,componentId:'C02',overlays:['lock']},{...panel,...lock,componentId:'C03'}],ordinaryTexts});
 }else{
  await f.ok(observation+'/recognize',{...destination,...await enableAnalysis(f,remote),operationId:randomUUID(),canvas},202);
  const task=await resultFor(f,destination);
  assert.equal(task.status,'completed',task.message);
  await f.ok(observation+'/change-members',{...destination,operation:'recognize',taskId:task.id,componentRevision:f.revisionId,
   listSha256:sha(list),sourceSha256:target.sourceSha256,observationVersion:0});
 }
 const current=(await readAnalysis(f,target)).lists.at(-1);
 assert.deepEqual(current.observations.slice(0,2).map(o=>o.palette.target),['#4b81bf','#269e58']);
 assert.deepEqual(current.observations.map(o=>o.instanceDetails),[positions.instanceDetails,green.instanceDetails,lock.instanceDetails]);
 assert.equal(current.ordinaryTexts[0].content,'领取');
 const scope={...destination,componentRevision:current.id};
 const {members}=await f.ok('/api/canvas/component-production/prepare',scope);
 assert.deepEqual(members.map(m=>m.id),['C01','C03']);
 await f.ok(observation+'/confirm',{...scope,listSha256:current.listSha256,sourceSha256:target.sourceSha256,observationVersion:0,
  componentIds:['C01'],intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'});
 const {list:after}=await f.ok(observation+'/prepare',scope);
 assert.deepEqual(after.approvals[0].colorPlan.items.map(m=>[m.id,m.action,m.gray]),[['C01','generate',1],['C02','recolor',1]]);
});

for(const channel of ['聊天','订阅'])test(channel+'彩灰双实例共用基础件，锁标和文字保持独立',async t=>{
 const positions={repeatBoxes:[[44,3,74,25]],instanceDetails:[
  {z:0,presentation:{grayscale:0},interactable:null},
  {z:1,presentation:{grayscale:1},interactable:true,controlId:'claimed',actionHint:'查看条件'}]};
 const lock={referenceBBox:[51,7,58,14],instanceDetails:[{owner:'sign-in-panel',ownerInstance:1,z:3}]};
 const ordinaryTexts=[{content:'已领取',referenceBBox:[44,32,73,44],classification:'fixed',z:4,
  presentation:{grayscale:0},controlId:'claimed',interactable:true}];
 const remote=analysisProvider(()=>({components:[{...recognizedPanel,...positions,overlays:['lock']},
  {...recognizedPanel,...lock,id:'C02',englishName:'lock',name:'金锁',description:'锁标，排除文字',artworkTexts:[]}],ordinaryTexts}));
 const f=await fixture(t,remote),{call,canvasUrl}=await chatObservation(t,f);
 const {target,canvas}=await call({action:'prepare',canvasUrl});
 if(channel==='聊天'){
  const backupPath=join(f.root,'签到(组件列表).rev-1.md'),revised=list+'| C02 | 金锁 | 锁标，排除文字 | 透明PNG | lock |\n';
  await writeFile(backupPath,list);await writeFile(f.listPath,revised);
  const publish={action:'publish',target,listPath:f.listPath,listSha256:sha(revised),backupPath,
   observations:[{...panel,...positions,overlays:['lock']},{...panel,...lock,componentId:'C02'}],ordinaryTexts};
  const receipt=await call(publish);
  assert.deepEqual(await call(publish),receipt);
 }else{
  const destination={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id};
  await f.ok(observation+'/recognize',{...destination,...await enableAnalysis(f,remote),operationId:randomUUID(),canvas},202);
  const task=await resultFor(f,destination);
  assert.equal(task.status,'completed',task.message);
  await f.ok(observation+'/change-members',{...destination,operation:'recognize',taskId:task.id,componentRevision:f.revisionId,
   listSha256:sha(list),sourceSha256:target.sourceSha256,observationVersion:0});
 }
 const latest=(await readAnalysis(f,target)).lists.at(-1);
 assert.deepEqual(latest.rows.map(row=>row.englishName),['sign-in-panel','lock']);
 assert.deepEqual(latest.observations[0].repeatBoxes,positions.repeatBoxes);
 assert.ok(latest.observations[0].instanceDetails.every(d=>d.placementId));
 assert.deepEqual(latest.observations[0].instanceDetails.map(({placementId,...d})=>d),positions.instanceDetails);
 assert.deepEqual(latest.observations[1].instanceDetails,lock.instanceDetails);
 assert.equal(latest.ordinaryTexts[0].controlId,'claimed');
 assert.equal(latest.ordinaryTexts[0].presentation.grayscale,0);
 assert.deepEqual(latest.approvals,[]);
 assert.equal((await f.ok(f.projectPath)).componentGeneration?.tasks?.length??0,0);
});

test('纯灰独立行仅阻止本件派发，固有银色、石雕和破损造型各自制作',async t=>{
 const rows=list+'| C02 | 领取底板 | 包含连续边框，排除数字 | 透明PNG | claimed |\n'+
  '| C03 | 银色按钮 | 包含银边，排除数字 | 透明PNG | silver |\n'+
  '| C04 | 石雕 | 包含石纹，排除数字 | 单图 | stone |\n'+
  '| C05 | 破损按钮 | 包含缺口，排除文字 | 透明PNG | chipped |\n';
 const observations=[panel,{...panel,componentId:'C02',referenceBBox:[42,3,72,25],instanceDetails:[{presentation:{grayscale:1},interactable:true}]},
  ...['银色金属','石雕纹理','破损缺口'].map((evidence,i)=>({...panel,componentId:'C0'+(3+i),referenceBBox:[i*22,28,i*22+20,53],evidence}))];
 const f=await fixture(t,null,undefined,panel,{list:rows,observations});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 const scope={...target,listSha256:sha(rows),sourceSha256:sha(f.sourceBytes),observationVersion:0};
 const prepare='/api/canvas/component-production/prepare';
 const confirmation={...scope,componentIds:['C02'],intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'};
 for(const [path,input] of [[observation+'/confirm',confirmation],[prepare,{...target,componentIds:['C02']}]]){
  const {status,value}=await f.call(path,input);
  assert.equal(status,409);
  assert.match(value.error,/C02.*置灰.*正常/);
 }
 const {members}=await f.ok(prepare,target);
 assert.deepEqual(members.map(m=>m.id),['C01','C03','C04','C05']);
 const {list:before}=await f.ok(observation+'/prepare',target);
 assert.deepEqual(before.approvals,[]);
 await f.ok(observation+'/confirm',{...confirmation,componentIds:['C03','C04','C05'],callLimit:16,attemptPolicy:'within-approved-retries'});
 const {list:after}=await f.ok(observation+'/prepare',target);
 assert.deepEqual(after.approvals[0].componentCallLimits,{C03:6,C04:4,C05:6});
 assert.equal((await f.ok(f.projectPath)).componentGeneration?.tasks?.length??0,0);
});

test('置灰制作面板按基础件展示预算，待核对件可返回原行修订',async t=>{
 const rows=list+'| C02 | 领取底板 | 包含边框，排除文字 | 单图 | claim |\n';
 const observations=[{...panel,repeatBoxes:[[44,3,75,25]],instanceDetails:[{z:0},{z:1,presentation:{grayscale:1}}]},
  {...panel,componentId:'C02',referenceBBox:[40,30,75,54],instanceDetails:[{presentation:{grayscale:1}}]}];
 const f=await fixture(t,null,undefined,panel,{list:rows,observations});
 const page=await openEditorPage({origin:f.url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+f.source.id);
 await page.click('#image-version-component-observation');
 const get=key=>page.$('#canvas-observation-'+key);
 get('intent').value='production';await get('intent').onchange();
 get('stop').value='within-approved-retries';get('stop').onchange();
 assert.match(get('scope').textContent,/实例 3.*复用 0.*需生成基础件 1.*程序置灰 2.*待核对 1/);
 assert.equal(get('limit').max,'6');
 assert.equal(get('member-C02').disabled,true);
 assert.match(get('scope').textContent,/C02.*正常参考/);
 assert.equal(get('confirm').disabled,false);
 await get('confirm').onclick();
 const {list:result}=await f.ok(observation+'/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id});
 assert.deepEqual(result.approvals[0].componentIds,['C01']);
 get('intent').value='list-only';await get('intent').onchange();
 assert.equal(get('member-C02').disabled,false);
 await page.click('#canvas-observation-select-C02');
 assert.equal(get('select-C02').getAttribute('aria-pressed'),'true');
});

test('首框置灰且重复框有正常依据时只冻结正常参考，原位置与状态保留',async t=>{
 const normal=[42,3,72,25];
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[normal],instanceDetails:[
  {presentation:{grayscale:1},z:1,interactable:false},{presentation:{grayscale:0},z:3}]});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId};
 await f.ok(observation+'/confirm',{...target,listSha256:sha(list),sourceSha256:sha(f.sourceBytes),observationVersion:0,
  componentIds:['C01'],intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure'});
 const {list:after}=await f.ok(observation+'/prepare',target);
 assert.equal(after.approvals[0].members.length,1);
 const source=after.approvals[0].members[0].observation;
 assert.deepEqual(source.referenceBBox,normal);
 assert.equal(source.instanceDetails[0].presentation.grayscale,0);
 assert.deepEqual(after.observations[0].referenceBBox,panel.referenceBBox);
 assert.equal(after.observations[0].instanceDetails[0].interactable,false);
});

test('跨图版沿用分层时绑定旧版彩色组件并按目标观察呈现文字和底板状态',async t=>{
 const f=await fixture(t),{projectId,pageId}=f,inherit='/api/canvas/component-inheritance';
 const scope={projectId,pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId,sourceSha256:sha(f.sourceBytes),listSha256:sha(list)};
 await legacyReceipt(f,scope,{C01:solidPng(30,22,88)},true);
 const {restoration:{versionId}}=await planFor(f,scope);
 const {nodeId}=await f.ok(restorationApi+'generate-node',{...scope,nodeId:f.source.id,imageVersionId:f.source.id,
  revision:(await f.ok(f.projectPath)).revision,versionId});
 const before=await f.ok(f.route+'/nodes/'+nodeId+'/versions/'+versionId+'/layers');
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'置灰.png',role:'structure',canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const input={projectId,pageId,sourceVersionId:referenceId,fromId:f.source.id,fromRevision:f.revisionId,layoutId:versionId};
 const plan=await f.ok(inherit+'/preview',input);
 const {revisionId}=await f.ok(inherit+'/apply',{...input,digest:plan.digest,decisions:[{uid:plan.items[0].uid,action:'reuse'}]});
 const target={projectId,pageId,sourceVersionId:referenceId,componentRevision:revisionId};
 const current=await f.ok(observation+'/prepare',target);
 await f.ok(observation+'/save-position',{...target,sourceSha256:current.source.sha256,listSha256:current.list.listSha256,observationVersion:0,
  presentationChanges:[{componentId:'C01',instance:0,presentation:{grayscale:1},interactable:true},{textIndex:0,presentation:{grayscale:0}}]});
 const {restoration}=await planFor(f,target);
 const {layout:{layers:[image,text]}}=await f.ok(restorationApi+'preview',{...target,versionId:restoration.versionId});
 assert.equal(image.versionId,before.layout.layers[0].versionId);
 assert.equal(image.interactable,true);
 assert.equal(image.presentation.grayscale,1);
 assert.equal(text.presentation.grayscale,0);
 assert.equal(image.canvasPlacement.sourceVersionId,referenceId);
});

async function repairedRestoration(t,recognize=true,preferred=false){
 const remote=analysisProvider(()=>({components:[{...recognizedPanel,name:'签到底板',description:'包含连续边框，排除数字',
  includes:panel.includes,excludes:panel.excludes,referenceBBox:[12,5,42,27],artworkTexts:[]}],ordinaryTexts:[]}));
 const f=await fixture(t,remote),{projectId,pageId,source}=f;
 const target={projectId,pageId,sourceVersionId:source.id};
 const scope=async()=>{
  const {list}=await f.ok(observation+'/prepare',target);
  return {...target,componentRevision:list.id,sourceSha256:sha(f.sourceBytes),listSha256:list.listSha256,observationVersion:list.observationVersion};
 };
 const before=await scope(),raw=solidPng(30,22,42);
 await legacyReceipt(f,before,{C01:raw},recognize);
 const node={nodeId:source.id,imageVersionId:source.versionId};
 const generate=async(input,versionId)=>{
  const {nodeId}=await f.ok(restorationApi+'generate-node',{...input,versionId,revision:(await f.ok(f.projectPath)).revision});
  return (await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 };
 const first=await generate({...before,...node},(await planFor(f,before)).restoration.versionId);
 const {layout:{layers},assets:[parent]}=await f.ok(first.preview.layoutUrl);
 const fixed=solidPng(30,22,115),id=randomUUID(),layer=layers[0];
 const {node:edited}=await f.ok(first.preview.layoutUrl.replace(/\/layers$/,'/save'),{operationId:randomUUID(),
  layers:[{...layer,versionId:id},...layers.slice(1)],images:[{id,componentId:layer.componentId,png:fixed.toString('base64'),
   revision:{instanceId:layer.id,parentVersionId:layer.versionId,parentSha256:parent.sha256,fileName:'手修.png',preferred}}]});
 if(!recognize)return {f,input:{...before,...node},id,fixed,generate,edited,raw};
 const {recognitionScope:canvas}=await readAnalysis(f,target);
 await f.ok(observation+'/recognize',{...target,...await enableAnalysis(f,remote),operationId:randomUUID(),canvas},202);
 const task=await resultFor(f,target);
 assert.equal(task.status,'completed',task.message);
 await f.ok(observation+'/change-members',{...before,operation:'recognize',taskId:task.id});
 return {f,input:{...await scope(),...node},id,fixed,generate,edited,raw};
}

test('重新识别仅移动底板时沿用对应手修原件和保护记录，不要求重复制作',async t=>{
 const {f,input,id,fixed,generate,raw}=await repairedRestoration(t);
 const {restoration}=await planFor(f,input);
 assert.equal(restoration.status,'ready',JSON.stringify(restoration.issues));
 const preview=await f.ok(restorationApi+'preview',{...input,versionId:restoration.versionId});
 assert.equal(preview.layout.layers[0].x,12);
 assert.equal(preview.layout.layers[0].versionId,id);
 assert.equal(preview.assets[0].png,fixed.toString('base64'));
 const saved=await f.ok((await generate(input,restoration.versionId)).preview.layoutUrl);
 assert.equal(saved.assets[0].protected,true);
 assert.equal(saved.revisionHistory[0].sha256,sha(raw));
});

test('迟到的审核图仍归原请求，冲突先保留手修，另存分支独立，明确替换后打开新版',async t=>{
 const {f,input,id,generate,edited,fixed}=await repairedRestoration(t);
 const incoming=solidPng(30,22,201);
 await legacyReceipt(f,input,{C01:incoming},true);
 const {members,restoration}=await planFor(f,input);
 const [receipt]=members[0].history;
 assert.ok(receipt.requestId);
 assert.equal(receipt.sha256,sha(incoming));
 const conflict=restoration.manualConflicts?.[0];
 assert.equal(conflict?.versionId,id);
 assert.equal(conflict?.incomingSha256,receipt.sha256);
 assert.deepEqual(await f.ok(conflict.previousUrl),fixed);
 assert.deepEqual(await f.ok(conflict.incomingUrl),incoming);
 const preview=await f.ok(restorationApi+'preview',{...input,versionId:restoration.versionId});
 assert.equal(preview.layout.layers[0].versionId,id);
 const {branch,replace}=restoration.resolutions;
 assert.notEqual(branch,replace);
 await f.ok(restorationApi+'preview',{...input,versionId:replace},409);
 const fork=await generate({...input,manualDecision:'branch'},branch);
 assert.equal((await f.ok(fork.preview.layoutUrl)).assets[0].sha256,receipt.sha256);
 assert.equal((await planFor(f,input)).restoration.versionId,restoration.versionId);
 const updated=await generate({...input,manualDecision:'replace'},replace);
 assert.equal((await f.ok(updated.preview.layoutUrl)).assets[0].sha256,receipt.sha256);
 assert.equal((await planFor(f,input)).restoration.versionId,replace);
 assert.equal((await f.ok(edited.preview.layoutUrl)).assets[0].versionId,id);
 assert.deepEqual((await planFor(f,input)).members[0].history,[receipt]);
});

test('观察面板对照手修和新图，默认保留手修，可直接另存分支',browserTestOptions,async t=>{
 const {f,input}=await repairedRestoration(t,false);
 const incoming=solidPng(30,22,165);
 await legacyReceipt(f,input,{C01:incoming},true);
 const profile=await mkdtemp(join(tmpdir(),'ls-repair-browser-'));
 const edge=await openIsolatedEdge(t,profile);
 t.after(async()=>{await edge?.close();await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150});});
 if(!edge)return;
 const el=id=>'document.getElementById('+JSON.stringify(id)+')';
 async function click(id){
  await edge.wait(el(id)+'?.getClientRects().length && !'+el(id)+'.disabled');
  await edge.evaluate(el(id)+'.click()');
 }
 await edge.call('Page.navigate',{url:f.url.href});
 await click('image-version-node-'+f.source.id);
 await click('image-version-component-observation');
 await edge.wait(el('canvas-restoration-generate')+'?.getClientRects().length && !'+el('canvas-restoration-generate')+'.disabled');
 const panel=el('canvas-manual-conflicts');
 assert.match(await edge.evaluate(panel+'?.innerText ?? ""'),/签到底板.*手修/s);
 await edge.wait('[...'+panel+'.querySelectorAll("img")].filter(img=>img.naturalWidth===30).length===2');
 await click('canvas-manual-branch');
 await edge.wait(el('canvas-component-review')+'.hidden');
 const fork=(await f.ok(f.route)).nodes.find(n=>n.name.includes('手修对比分支'));
 assert.equal((await f.ok(fork.preview.layoutUrl)).assets[0].sha256,sha(incoming));
});

test('工程稿同款重复位置只保护手修的那一层，按实例匹配，迟到图可显式替换',async t=>{
 const f=await fixture(t,null,undefined,{...panel,repeatBoxes:[[40,29,78,59]],instanceDetails:[{z:1,placementId:'one'},{z:3,placementId:'two'}]});
 const {projectId,pageId}=f;
 const target={projectId,pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId,sourceSha256:sha(f.sourceBytes),listSha256:sha(list)};
 const original=solidPng(30,22,88);
 await legacyReceipt(f,target,{C01:original});
 const {restoration}=await planFor(f,target);
 const {project}=await f.ok(restorationApi+'generate',{...target,versionId:restoration.versionId,revision:(await f.ok(f.projectPath)).revision});
 const layer=project.pages[0].instances.at(-1);
 assert.equal(layer.placementId,'two');
 const fixed=solidPng(30,22,112);
 const manual=await f.ok(f.projectPath+'/layers',{action:'apply-revision',instanceId:layer.id,pageId,operationId:randomUUID(),
  parentVersionId:layer.versionId,parentSha256:sha(original),fileName:'修订.png',png:fixed.toString('base64'),expectedRevision:project.revision});
 const versionId=manual.versions.at(-1).id;
 const fresh=solidPng(30,22,177);
 await legacyReceipt(f,target,{C01:fresh},true);
 const next=(await planFor(f,target)).restoration;
 assert.deepEqual(next.manualConflicts?.map(c=>c.instanceId),[layer.id]);
 const keep=await f.ok(restorationApi+'preview',{...target,versionId:next.versionId});
 const [first,,other]=keep.layout.layers;
 assert.equal(other.versionId,versionId);
 assert.equal(keep.assets.find(a=>a.versionId===first.versionId).png,fresh.toString('base64'));
 const replaced=await f.ok(restorationApi+'generate',{...target,versionId:next.resolutions.replace,
  manualDecision:'replace',revision:manual.revision});
 assert.equal(replaced.project.pages[0].instances.at(-1).versionId,first.versionId);
});

test('新图版制作同用途组件，未指定来源布局也优先引用已选手修标准，原节点不变',async t=>{
 const {f,id,edited,fixed}=await repairedRestoration(t,false,true);
 const {projectId,pageId}=f;
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'新图版.png',role:'structure',
  canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const data={projectId,pageId,sourceVersionId:referenceId,fromId:f.source.id,fromRevision:f.revisionId};
 const api='/api/canvas/component-inheritance/';
 const {items:[item],digest}=await f.ok(api+'preview',data);
 assert.equal(item.asset.versionId,id);
 const {revisionId}=await f.ok(api+'apply',{...data,digest,decisions:[{uid:item.uid,action:'reuse'}]});
 const target={projectId,pageId,sourceVersionId:referenceId,componentRevision:revisionId};
 const {restoration}=await planFor(f,target);
 const saved=await f.ok(restorationApi+'preview',{...target,versionId:restoration.versionId});
 assert.equal(saved.layout.layers[0].versionId,id);
 assert.equal(saved.assets[0].png,fixed.toString('base64'));
 assert.equal((await f.ok(edited.preview.layoutUrl)).assets[0].versionId,id);
});

test('继承手修版后保存图层位置，新到的审核图不能越过保护，替换选择仅改变新稿',async t=>{
 const {f,id,edited,fixed}=await repairedRestoration(t,false);
 const {projectId,pageId}=f;
 const {referenceId}=await f.ok(f.projectPath+'/references',{pageId,name:'活动第二天.png',role:'structure',
  canvasAction:'replace',png:f.sourceBytes.toString('base64')});
 const target={projectId,pageId,sourceVersionId:referenceId};
 const data={...target,fromId:f.source.id,fromRevision:f.revisionId,layoutId:edited.versionId};
 const api='/api/canvas/component-inheritance/';
 const {items:[item],digest}=await f.ok(api+'preview',data);
 const {revisionId}=await f.ok(api+'apply',{...data,digest,decisions:[{uid:item.uid,action:'reuse'}]});
 const {list,source}=await f.ok(observation+'/prepare',target);
 const input={...target,componentRevision:revisionId,nodeId:referenceId,imageVersionId:referenceId};
 const {restoration}=await planFor(f,input);
 const {nodeId}=await f.ok(restorationApi+'generate-node',{...input,versionId:restoration.versionId,revision:(await f.ok(f.projectPath)).revision});
 const node=(await f.ok(f.route)).nodes.find(n=>n.id===nodeId);
 const saved=await f.ok(node.preview.layoutUrl);
 assert.equal(saved.assets[0].protected,true);
 const {layers}=saved.layout;
 await f.ok(node.preview.layoutUrl.replace(/\/layers$/,'/save'),{operationId:randomUUID(),layers:[{...layers[0],x:13},...layers.slice(1)]});
 const incoming=solidPng(30,22,167);
 await legacyReceipt(f,{...input,listSha256:list.listSha256,sourceSha256:source.sha256},{C01:incoming},true);
 const plan=(await planFor(f,input)).restoration;
 const keep=await f.ok(restorationApi+'preview',{...input,versionId:plan.versionId});
 assert.equal(keep.layout.layers[0].versionId,id);
 assert.equal(keep.assets[0].png,fixed.toString('base64'));
 const replace=await f.ok(restorationApi+'preview',{...input,versionId:plan.resolutions.replace,manualDecision:'replace'});
 assert.equal(replace.layout.layers[0].x,13);
 assert.equal(replace.assets[0].png,incoming.toString('base64'));
});

test('批量保护已删除的历史手调稿、手修稿和明确替换稿时，匹配当时实际生成的最终标识',async()=>{
 const {stableId}=await import('../../src/editor/batch-workbench-layout.js');
 const {resolveProtectedRestoration}=await import('../../src/editor/protected-restoration.js');
 const edited={id:'节点',versionId:'手调保存版'};
 const guards=[{layer:{id:'位置',placementId:'槽位',versionId:'红框',restorationMember:{key:'btn'}},
  version:{sha256:'原件',artRevision:{replacesSha256:'之前'}},projectAsset:true}];
 for(const manual of [true,false])for(const choice of ['keep','branch','replace']){
  const plan={project:{id:'工程'},legacyId:'历史',restoration:{versions:[],versionId:'新稿'},guards,
   selected:[{row:{englishName:'btn',id:'C01'},sha256:'迟到原件'}],...(manual?{edited,edits:{}}:{})};
  resolveProtectedRestoration(plan,{manualDecision:choice},[],Error);
  const expected=base=>{
   const kept=manual?stableId('保留分层调整',base,edited.id,edited.versionId):stableId('保留手修',base,[['槽位','红框']]);
   return choice==='keep'?kept:stableId(kept,choice==='branch'?'手修对比分支':'明确替换手修');
  };
  assert.equal(plan.legacyId,expected('历史'));
  assert.equal(plan.restoration.versionId,expected('新稿'));
 }
 const saved={legacyId:'旧',restoration:{versionId:'新',versions:[]},edited,guards:[]};
 resolveProtectedRestoration(saved,{},[],Error);
 assert.equal(saved.legacyId,stableId('保留分层调整','旧',edited.id,edited.versionId));
});

test('双组件撤回首项位置和层序时按清单认稿，观察内容改变时才更新稿件编号',async t=>{
 const second={...panel,componentId:'C02',referenceBBox:[50,5,70,25],includes:'金色角标',z:1};
 const text=list+'| C02 | 奖励角标 | 包含金色角标，排除数字 | 透明PNG | badge |\n';
 const f=await fixture(t,undefined,undefined,undefined,{list:text,observations:[panel,second]});
 const target={projectId:f.projectId,pageId:f.pageId,sourceVersionId:f.source.id,componentRevision:f.revisionId,
  sourceSha256:sha(f.sourceBytes),listSha256:sha(text),observationVersion:0};
 await legacyReceipt(f,target,{C01:solidPng(30,22,29),C02:solidPng(20,20,81)});
 const state=async()=>(await planFor(f,target)).restoration.versionId;
 const prior=await state();assert.ok(prior);
 const change=async(action,values)=>{
  await f.ok(observation+'/'+action,{...target,...values});
  target.observationVersion++;
  return state();
 };
 const move=referenceBBox=>change('save-position',{componentId:'C01',referenceBBox,evidence:panel.evidence,z:0});
 const order=(from,to)=>change('change-order',{changes:[{componentId:'C01',from,to}]});
 const moved=await move([5,3,35,25]);assert.ok(moved);assert.notEqual(moved,prior);
 assert.equal(await move(panel.referenceBBox),prior);
 await order(0,null);
 assert.equal(await order(null,0),prior);
 assert.equal(await move([5,3,35,25]),moved);
});
