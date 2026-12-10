import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {qualifyRestorationComponent} from '../../test-support/image-version-restoration-fixture.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const observation='/api/canvas/component-observation';
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n'+
 '| --- | --- | --- | --- | --- |\n'+
 '| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
const panel={componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
 evidence:'核对底板在所选图版上的位置',status:'observed',observationMethod:'actual-image-review'};

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-image-version-restoration-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),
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
 await Promise.all([writeFile(filePath,sourceBytes),writeFile(listPath,list)]);
 const {projectId,pageId}=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,createProject:true});
 const projectPath='/api/projects/'+projectId,route=projectPath+'/pages/'+pageId+'/image-version-canvas';
 const {nodes:[source]}=await ok(route);
 const prepared=await ok(observation+'/prepare',{projectId,pageId,sourceVersionId:source.id});
 const {revisionId}=await ok(observation+'/publish',{target:prepared.target,listPath,listSha256:sha(list),observations:[panel],ordinaryTexts:[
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
 assert.equal(page.$('#canvas-component-review').hidden,false);
 assert.equal(page.$('#canvas-observation-box-C01').style.left,'5%');
 assert.deepEqual(await f.ok(page.$('#canvas-observation-image').getAttribute('src')),f.sourceBytes);
 assert.deepEqual(await f.ok(page.$('#canvas-observation-download').href),Buffer.from(list));
 await page.click('#canvas-observation-close');
 assert.equal(page.$('#canvas-component-review').hidden,true);
 assert.equal(page.$('#image-version-node-'+f.source.id).getAttribute('aria-pressed'),'true');
 assert.equal(page.document.activeElement.id,'image-version-component-observation');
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
