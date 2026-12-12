import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'layerscene-project-style-'))),projects=join(root,'projects');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:projects}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input)=>{
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(input)});
  const body=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,body};
 };
 const ok=async(path,input)=>{const {status,body}=await call(path,input);assert.equal(status,200,JSON.stringify(body));return body;};
 const source=solidPng(40,26),sourcePath=join(root,'Loading.png');
 const other=solidPng(42,28),otherPath=join(root,'官职.png');
 await Promise.all([writeFile(sourcePath,source),writeFile(otherPath,other)]);
 const intake='/api/canvas/single-image';
 const makeProject=()=>ok(intake,{operationId:randomUUID(),filePath:sourcePath,createProject:true});
 const {projectId,pageId}=await makeProject();
 const {pageId:otherPageId}=await ok(intake,{operationId:randomUUID(),projectId,filePath:otherPath,businessState:'可领取'});
 const route=`/api/projects/${projectId}/style-sample`;
 return {root,projects,origin,ok,call,route,source,sourcePath,other,otherPath,projectId,pageId,otherPageId,makeProject};
}

async function savedSkillSample(f,{name='原样图',direction='青铜边框与暖白纸面',candidateWidth=45}={}){
 const root=join(f.root,name);
 await mkdir(root);
 const candidateDir=join(root,'candidate'),promptDir=join(root,'提示词'),outputDir=join(root,'ai生成');
 await Promise.all([mkdir(candidateDir),mkdir(promptDir),mkdir(outputDir)]);
 const stem='Loading',manifestPath=join(root,'ui-style-job.json');
 const artifact=async(path,bytes)=>{await writeFile(path,bytes);return {path,sha256:sha256(bytes)};};
 const source={path:f.sourcePath,sha256:sha256(f.source)},reference=await artifact(join(root,'参考.png'),solidPng(10,8));
 const promptText=`保留原图功能和布局，使用${direction}。`;
 const prompt=await artifact(join(promptDir,`${stem}.md`),promptText);
 const decisions={style:direction,delivery:'image',target:'keep',layout:'in_place',language:'original'};
 const method='full_screen_generate',spec='7'.repeat(64),contract='3'.repeat(64);
 const calls=[];
 for(const [sequence,status] of [[1,'needs_repair'],[2,'accepted']]){
  const id=randomUUID().replaceAll('-',''),dir=join(candidateDir,'calls',id);
  await mkdir(dir,{recursive:true});
  const result=await artifact(join(dir,'raw.png'),solidPng(candidateWidth+sequence,30));
  const plan={route:'first_redraw',method,tool:'image_gen',edit_object:source.path,scope:`重绘 Loading 第 ${sequence} 版`};
  const call={id,item_id:stem,version:'v1',sequence,method,plan,prompt_text:promptText,created_at:new Date().toISOString(),
   inputs:{source,prompt,style_ref:reference,decisions,contract_sha256:contract,dependencies:{}}};
  const snapshot=await artifact(join(dir,'inputs.json'),JSON.stringify({...call,status:'submitted'}));
  calls.push({...call,result,snapshot,status,review:sequence===1?{outcome:'no_improvement',note:'按钮字重需要调整'}:{outcome:'passed'}});
 }
 const accepted=calls[1],bytes=await readFile(accepted.result.path);
 const output=await artifact(join(outputDir,`${stem}.png`),bytes);
 const components=await artifact(join(outputDir,`${stem}.components.json`),JSON.stringify({schema_version:1,item_id:stem,image_sha256:output.sha256,
  source_sha256:source.sha256,spec_sha256:spec,coordinate_space:'source',canvas_size:[40,26],components:[{id:'C01',name:'返回',role:'button'}]}));
 const report={verification_schema_version:7,ok:true,input:accepted.result.path,input_sha256:output.sha256,method,
  machine_checks:{status:'passed'},visual_review:{status:'passed'},review_inputs:{source,prompt,manifest:{path:manifestPath,stem},spec_sha256:spec,contract_sha256:contract}};
 accepted.verification=await artifact(join(candidateDir,'原审查.json'),JSON.stringify(report));
 const verification=await artifact(join(candidateDir,'晋级审查.json'),JSON.stringify({...report,input:output.path,components_sha256:components.sha256,
  promoted_from:{input:accepted.result.path,verification_report:accepted.verification.path,verification_sha256:accepted.verification.sha256}}));
 const item={stem,source,prompt,requirement_version:'v1',status:'accepted',active_call:accepted.id,versions:{v1:{limit:2}},output,components,verification};
 await writeFile(manifestPath,JSON.stringify({schema_version:5,source_dir:f.root,output_dir:outputDir,candidate_dir:candidateDir,prompt_dir:promptDir,
  style_ref:reference,budget:{page_limit:2,batch_limit:2},decisions,items:[item],calls}));
 return {manifestPath,stem,bytes,output,failedCallId:calls[0].id};
}

test('工程从原批次审核正式图和失败候选，重开后继续所采用图版的组件分析',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f);
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.sourcePath}]});
 const batchPath=`/api/batch-workbench/${batch.id}`,base=`/api/projects/${f.projectId}`;
 await f.ok(batchPath+'/restyle/bind',{mode:'reuse',manifestPath:saved.manifestPath});
 const attachment=await f.ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await f.ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,
  selections:[{itemId:batch.items[0].id,pageId:f.pageId}]});
 const route=base+'/screen-review',scope={kind:'page',pageId:f.pageId};
 const {pages:[page]}=await f.ok(`${route}?batchId=${batch.id}`);
 assert.equal(page.stage,'visual-review');
 assert.equal(page.source.sha256,sha256(f.source));
 assert.deepEqual(page.candidates.map(candidate=>candidate.status),['needs_repair','formal']);
 const [failed,formal]=page.candidates;
 assert.equal(failed.callId,saved.failedCallId);
 assert.equal(failed.reason,'按钮字重需要调整');
 assert.equal(formal.sha256,saved.output.sha256);
 const operationId=randomUUID(),note='保留弹窗遮挡，标题加粗';
 await f.ok(route,{action:'repair',operationId,batchId:batch.id,pageId:f.pageId,candidateId:failed.id,note});
 const input={action:'preview',batchId:batch.id,scope,choices:[{pageId:f.pageId,candidateId:formal.id}]};
 const preview=await f.ok(route,input);
 assert.equal(preview.pageCount,1);
 assert.equal(preview.newImageCalls,0);
 assert.equal(preview.references.length,1);
 const commit={...input,action:'adopt',operationId:randomUUID(),digest:preview.digest};
 const adopted=await f.ok(route,commit);
 assert.deepEqual(await f.ok(route,commit),adopted);
 assert.deepEqual(adopted.pages.map(page=>page.pageId),[f.pageId]);
 await f.ok(base+'/open',{});
 const {pages:[reopened]}=await f.ok(`${route}?batchId=${batch.id}`);
 assert.equal(reopened.selection.sha256,saved.output.sha256);
 assert.equal(reopened.candidates.find(candidate=>candidate.id===failed.id).repair.note,note);
 assert.equal(reopened.candidates.find(candidate=>candidate.id===failed.id).repair.callId,saved.failedCallId);
 assert.match(reopened.workbenchHref,/#batch-restyle-/);
 const context=await f.ok('/api/canvas/context?'+new URLSearchParams({projectId:f.projectId,pageId:f.pageId,screenReview:'1'}));
 assert.equal(context.screenReview.page.selection.id,reopened.selection.id);
 assert.equal(context.screenReview.receipts.find(receipt=>receipt.id===operationId).pages[0].note,note);
 const next=await f.ok('/api/canvas/component-observation/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:reopened.selection.id});
 assert.equal(next.target.sourceSha256,saved.output.sha256);
 assert.deepEqual((await f.ok(batchPath+'/chat-execution')).requests,[]);
});

test('原工程重新采用同一批次登记图版后保留已确认清单，同字节的另一登记不能继承',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f),base=`/api/projects/${f.projectId}`;
 const location={projectId:f.projectId,pageId:f.pageId},skillResults='/api/canvas/skill-results';
 const archive=await f.ok(skillResults,{...location,directory:f.root});
 const {candidateId}=await f.ok(skillResults+'/link',{...location,registrationId:archive.registrationId,entryId:archive.entries[0].id});
 await f.ok('/api/canvas/restyle/adopt',{...location,candidateId,expectedSelectionId:null});
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.sourcePath}]});
 const itemId=batch.items[0].id,resume=`/api/batch-workbench/${batch.id}/resume`;
 const {entries:[original]}=await f.ok(resume,{action:'register',kind:'visual',itemId,filePath:saved.output.path,
  evidence:{kind:'project',recordPath:join(f.projects,f.projectId,'project.json'),pageId:f.pageId,candidateId}});
 assert.equal(original.status,'adopted',original.reason);
 const listPath=join(dirname(saved.output.path),'Loading(组件列表).md');
 await writeFile(listPath,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 返回底板 | 只含返回底板 | 透明PNG | back-panel |\n');
 const {entries:[,list]}=await f.ok(resume,{action:'register',kind:'list',itemId,basisId:original.id,filePath:listPath});
 await f.ok(resume,{action:'confirm',entryId:list.id,sha256:list.artifact.sha256,sourceSha256:original.artifact.sha256,
  componentIds:['C01'],evidence:'用户核对并确认原清单'});
 const attachment=await f.ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await f.ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,selections:[{itemId,pageId:f.pageId}]});
 const route=base+'/screen-review';
 async function adoptEntry(entryId){
  const {pages:[page]}=await f.ok(`${route}?batchId=${batch.id}`);
  const candidate=page.candidates.find(row=>row.entryId===entryId);
  assert.equal(candidate.status,'formal',candidate.reason);
  const input={batchId:batch.id,scope:{kind:'page',pageId:f.pageId},choices:[{pageId:f.pageId,candidateId:candidate.id}]};
  const preview=await f.ok(route,{...input,action:'preview'});
  assert.equal(preview.newImageCalls,0);
  const adopted=await f.ok(route,{...input,action:'adopt',digest:preview.digest,operationId:randomUUID()});
  assert.equal(adopted.pages[0].entryId,entryId);
  assert.equal(adopted.pages[0].sha256,original.artifact.sha256);
 }
 await adoptEntry(original.id);
 await f.ok(base+'/open',{});
 const {entries:reopened,items:[reopenedItem]}=await f.ok(resume);
 const confirmed=reopened.find(entry=>entry.id===original.id);
 assert.equal(confirmed.status,'adopted',confirmed.reason);
 assert.equal(confirmed.provenance.referenceId,original.provenance.referenceId);
 assert.equal(confirmed.provenance.confirmedAt,original.provenance.confirmedAt);
 assert.deepEqual(reopenedItem.stage,{kind:'component-list',basisId:original.id,listId:list.id});

 const alternatePath=join(f.root,'另一个登记.png');
 await writeFile(alternatePath,saved.bytes);
 const {entries}=await f.ok(resume,{action:'register',kind:'visual',itemId,filePath:alternatePath});
 const alternate=entries.find(entry=>entry.artifact.path===alternatePath);
 await f.ok(resume,{action:'confirm',entryId:alternate.id,sha256:alternate.artifact.sha256,sourceSha256:original.original.sha256,
  evidence:'用户另行确认相同字节的独立登记'});
 await adoptEntry(alternate.id);
 const {entries:changed}=await f.ok(resume);
 assert.equal(changed.find(entry=>entry.id===original.id).status,'pending');
 assert.equal(changed.find(entry=>entry.id===list.id).status,'pending');
});

test('工程筛出待确认页并只采用实际勾选的两个正式图版',async t=>{
 const f=await fixture(t),thirdPath=join(f.root,'独立设置.png');
 await writeFile(thirdPath,solidPng(54,32));
 const {pageId:thirdPageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),projectId:f.projectId,filePath:thirdPath});
 const originals=[{filePath:f.sourcePath},{filePath:f.otherPath,businessState:'可领取'},{filePath:thirdPath}];
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:originals});
 const batchPath=`/api/batch-workbench/${batch.id}`,base=`/api/projects/${f.projectId}`,route=base+'/screen-review';
 await f.ok(base+'/text',{pageId:f.pageId,name:'手工排版',content:'保持已有文字图层'});
 for(const [index,item] of batch.items.entries()){
  const filePath=join(f.root,`已确认 ${index}.png`),bytes=solidPng(80+index,40);
  await writeFile(filePath,bytes);
  const {entries}=await f.ok(batchPath+'/resume',{action:'register',kind:'visual',itemId:item.id,filePath});
  const entry=entries.find(row=>row.itemId===item.id);
  await f.ok(batchPath+'/resume',{action:'confirm',entryId:entry.id,sha256:sha256(bytes),sourceSha256:item.version.sha256,evidence:'对照原图后明确采用'});
 }
 const attachment=await f.ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await f.ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,
  selections:attachment.rows.map(({itemId,suggestedPageId})=>({itemId,pageId:suggestedPageId}))});
 const open=()=>openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${f.projectId}&pageId=${f.pageId}`,projectId:f.projectId});
 const editor=await open();
 t.after(()=>editor.dispose());
 assert.equal((await fetch(f.origin+'/project-screen-review.js')).status,200);
 await editor.waitFor(()=>editor.$('#page-list').children.length===3&&
  editor.$('#page-list').children.every(row=>row.textContent.includes('整图待确认')),'工程页面审核状态');
 const select=id=>{
  const checkbox=editor.$('#canvas-review-select-'+id);
  checkbox.checked=true;checkbox.onchange();
 };
 assert.equal(editor.$('#project-screen-review-selected').hidden,true);
 select(f.pageId);
 assert.equal(editor.$('#project-screen-review-selected').hidden,true);
 select(f.otherPageId);
 assert.equal(editor.$('#project-screen-review-selected').hidden,false);
 await editor.click('#project-screen-review-selected');
 assert.equal(editor.$('#project-screen-review-check-'+thirdPageId),null);
 await editor.click('#project-screen-review-preview');
 assert.equal(editor.$('#project-screen-review-confirmation').querySelector('h3').textContent,'核对 2 页');
 assert.match(editor.$('#project-screen-review-confirmation').querySelector('p').textContent,/新增生图 0 次/);
 await editor.click('#project-screen-review-apply');
 assert.match(editor.$('#project-screen-review-status').textContent,/已采用 2 页/);
 await editor.click('#project-screen-review-close');
 const filter=editor.$('#project-screen-review-filter');
 filter.checked=true;filter.onchange();
 assert.deepEqual(editor.$('#page-list').children.filter(row=>!row.hidden).map(row=>row.dataset.pageId),[thirdPageId]);
 editor.$('#page-sort').value='name';
 editor.$('#page-sort').onchange();
 assert.deepEqual(editor.$('#page-list').children.filter(row=>!row.hidden).map(row=>row.dataset.pageId),[thirdPageId]);
 const original=await f.ok(route);
 assert.deepEqual(original.pages.filter(page=>page.selection).map(page=>page.pageId).sort(),[f.pageId,f.otherPageId].sort());
 const reopened=await open();
 t.after(()=>reopened.dispose());
 const stage=(view,id)=>view.$('#page-list').children.find(row=>row.dataset.pageId===id).textContent;
 assert.match(stage(reopened,f.pageId),/整图已采用/);
 assert.ok((await f.ok(base)).pages.find(page=>page.id===f.pageId).instances.some(layer=>layer.content==='保持已有文字图层'));
 await reopened.click('#project-screen-review-page');
 await reopened.click('#project-screen-review-analysis-'+f.pageId);
 assert.equal(reopened.$('#project-screen-review').open,false);
 const adopted=original.pages.find(page=>page.pageId===f.pageId).selection;
 assert.equal(reopened.location.searchParams.get('componentSource'),adopted.id);

 const originalPage=(await f.ok(base)).pages.find(page=>page.id===f.otherPageId);
 const otherAdopted=original.pages.find(page=>page.pageId===f.otherPageId).selection;
 const otherView=await openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${f.projectId}&pageId=${f.otherPageId}`,projectId:f.projectId});
 t.after(()=>otherView.dispose());
 const adoptedPreview=otherView.$('#page-adopted-preview');
 assert.ok(adoptedPreview,'只有原图的已采用界面应在画布直接显示采用版');
 assert.match(otherView.$('#page-source-summary').textContent,/已采用整图预览/);
 assert.equal(sha256(await f.ok(adoptedPreview.src)),otherAdopted.sha256);
 assert.equal(otherView.$('#page-adopted-preview-toggle'),null);
 await otherView.click('#canvas-version-more');
 await otherView.click('#canvas-version-adopted');
 const adoptedVersion=await otherView.waitFor(()=>otherView.$('#canvas-version-image').querySelector('img'));
 assert.equal(sha256(await f.ok(adoptedVersion.src)),otherAdopted.sha256);
 await otherView.click('#canvas-version-list-close');
 await otherView.click('#canvas-edit-toggle');
 assert.equal(otherView.$('#canvas-layer-tools').hidden,false);
 assert.equal(otherView.$('#page-adopted-preview'),null);
 assert.deepEqual((await f.ok(base)).pages.find(page=>page.id===f.otherPageId),originalPage);
 const observation='/api/canvas/component-observation';
 const {filePath,target}=await f.ok(observation+'/prepare',{projectId:f.projectId,pageId:f.pageId,sourceVersionId:adopted.id});
 const listPath=join(dirname(filePath),basename(filePath,'.png')+'(组件列表).md');
 const markdown='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 加载底板 | 独立底板 | 透明PNG | loading-panel |\n';
 await writeFile(listPath,markdown);
 await f.ok(observation+'/publish',{target,listPath,listSha256:sha256(markdown)});
 const withList=await open();
 t.after(()=>withList.dispose());
 assert.match(stage(withList,f.pageId),/清单待确认/);
 assert.match(stage(withList,f.otherPageId),/整图已采用/);
});

test('工程准备换风格时冻结实际选页与样图版本，原工作台按该范围领取',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f),thirdPath=join(f.root,'设置.png');
 await writeFile(thirdPath,solidPng(30,51));
 const {pageId:thirdPageId}=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),projectId:f.projectId,filePath:thirdPath});
 const batch=await f.ok(f.route,{pageIds:[f.pageId,f.otherPageId,thirdPageId]});
 const batchPath=`/api/batch-workbench/${batch.id}`,style=batchPath+'/style',route=`/api/projects/${f.projectId}/screen-review`;
 const sampleItemId=batch.projectStyleSample.pages.find(page=>page.pageId===f.pageId).itemId;
 const scopeItemId=batch.projectStyleSample.pages.find(page=>page.pageId===f.otherPageId).itemId;
 const sample=batch.items.find(item=>item.id===sampleItemId);
 const {current}=await f.ok(style+'/reuse',{operationId:randomUUID(),itemId:sampleItemId,sourceId:sample.sources[0].id,
  manifestPath:saved.manifestPath,stem:saved.stem});
 const referenceId=randomUUID();
 await f.ok(style+'/review',{operationId:referenceId,candidateId:current.candidates.find(row=>row.status==='qualified').id,
  remainingItemIds:batch.items.filter(item=>item.id!==sampleItemId).map(item=>item.id),limit:2});
 await f.ok(style+'/lock',{decisionId:referenceId});
 const input={action:'schedule-preview',batchId:batch.id,scope:{kind:'selected',pageIds:[f.otherPageId]}};
 const reviewed=await f.ok(route,input);
 assert.equal(reviewed.pageCount,1);
 assert.equal(reviewed.reference.sha256,saved.output.sha256);
 assert.equal(reviewed.newImageCalls,2);
 const operationId=randomUUID(),commit={...input,action:'schedule',operationId,digest:reviewed.digest};
 assert.equal((await f.call(route,{...commit,scope:{kind:'batch'}})).status,409);
 const receipt=await f.ok(route,commit);
 assert.deepEqual(receipt.pages.map(page=>page.pageId),[f.otherPageId]);
 assert.deepEqual(await f.ok(route,commit),receipt);
 const {selection}=await f.ok(batchPath+'/restyle');
 assert.deepEqual(selection.itemIds,[scopeItemId]);
 const {requests}=await f.ok(batchPath+'/chat-execution/claim',{kind:'visuals',approvalId:referenceId});
 assert.deepEqual(requests[0].scope.items.map(item=>item.itemId),[scopeItemId]);
 assert.equal(requests[0].scope.selectionId,operationId);
 assert.equal((await f.ok(batchPath+'/chat-execution/claim',{kind:'visuals',approvalId:referenceId})).requests.length,1);
});

test('工程样图从已有原清单以零调用接回两版并采用通过审核的确切版本',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f),{pageId,otherPageId}=f;
 const scope=await f.ok(f.route,{pageIds:[pageId,otherPageId]});
 assert.deepEqual(scope.projectStyleSample.pages.map(page=>page.pageId).sort(),[pageId,otherPageId].sort());
 const itemId=scope.projectStyleSample.pages.find(page=>page.pageId===pageId).itemId;
 const sourceId=scope.items.find(item=>item.id===itemId).sources[0].id;
 const style=`/api/batch-workbench/${scope.id}/style`;
 const {current}=await f.ok(style+'/reuse',{operationId:randomUUID(),itemId,sourceId,manifestPath:saved.manifestPath,stem:saved.stem});
 assert.equal(current.approval.limit,0);
 assert.equal(current.used,0);
 assert.deepEqual(current.candidates.map(row=>row.status),['needs_repair','qualified']);
 assert.equal(current.calls[0].reason,'按钮字重需要调整');
 assert.deepEqual(await f.ok(`/api/batch-workbench/${scope.id}/sources/${sourceId}/image`),f.source);
 const [rejected,accepted]=current.candidates;
 const decision={operationId:randomUUID(),candidateId:accepted.id,remainingItemIds:[],limit:0};
 assert.equal((await f.call(style+'/review',{...decision,candidateId:rejected.id})).status,409);
 await f.ok(style+'/review',decision);
 await f.ok(style+'/lock',{decisionId:decision.operationId});

 const reopened=await f.ok(`${f.route}?pageId=${pageId}`);
 assert.deepEqual(reopened.scopes.map(row=>row.id),[scope.id]);
 const {reference}=await f.ok(style);
 assert.equal(reference.candidateId,accepted.id);
 assert.equal(reference.image.sha256,saved.output.sha256);
 assert.deepEqual(reference.remaining.items,[]);
 assert.equal(reference.remaining.limit,0);

 const remainingItemId=scope.projectStyleSample.pages.find(page=>page.pageId===otherPageId).itemId;
 const zeroReuse={operationId:randomUUID(),candidateId:accepted.id,remainingItemIds:[remainingItemId],limit:0};
 await f.ok(style+'/review',zeroReuse);
 const reused=await f.ok(style+'/lock',{decisionId:zeroReuse.operationId});
 assert.deepEqual(reused.reference.remaining.items.map(row=>row.itemId),[remainingItemId]);
 assert.equal(reused.reference.remaining.limit,0);
 const batch=`/api/batch-workbench/${scope.id}`;
 assert.equal((await f.call(batch+'/chat-execution/claim',{kind:'visuals',approvalId:zeroReuse.operationId})).status,409);
 assert.deepEqual((await f.ok(batch+'/chat-execution')).requests,[]);
 const binding=await f.call(batch+'/restyle/bind',{mode:'current',manifestPath:saved.manifestPath,referenceId:zeroReuse.operationId});
 assert.equal(binding.status,409);
 assert.match(binding.body.error,/采用已有审核成果/);
 await writeFile(saved.output.path,solidPng(11,12));
 assert.deepEqual(await f.ok(`${style}/references/${zeroReuse.operationId}/image`),saved.bytes);

 const independent=await f.makeProject();
 const fresh=await f.ok(`/api/projects/${independent.projectId}/style-sample?pageId=${independent.pageId}`);
 assert.deepEqual(fresh.scopes,[]);
 assert.equal((await f.ok(style)).reference.id,zeroReuse.operationId);
});

test('代表界面可接回两种历史风格、采用较早的确切版本并重开',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f);
 const newer=await savedSkillSample(f,{name:'另一套样图',direction:'暖日木雕',candidateWidth:60});
 const open=()=>openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${f.projectId}&pageId=${f.pageId}`,projectId:f.projectId});
 const editor=await open();
 t.after(()=>editor.dispose());
 assert.ok(editor.$('#project-style-sample-open'),'当前界面提供样图入口');
 assert.equal((await fetch(`${f.origin}/project-style-sample.js`)).status,200);
 await editor.click('#style-button');
 await editor.click('#project-style-sample-open');
 assert.equal(editor.$('#project-style-sample').open,true);
 for(const input of editor.$('#project-style-sample-pages').querySelectorAll('input'))input.checked=true;
 await editor.click('#project-style-sample-create');
 for(const manifest of [saved,newer]){
  editor.$('#batch-style-reuse-manifest').value=manifest.manifestPath;
  editor.$('#batch-style-reuse-stem').value=manifest.stem;
  await editor.click('#batch-style-reuse');
 }
 const images=editor.$('#batch-style-candidates').querySelectorAll('img');
 assert.equal(images.length,8);
 assert.match(images[0].src,/sources\/.*\/image$/);
 assert.match(images[1].src,/style\/images\//);
 const status=editor.$('#batch-style-candidates').querySelectorAll('h4').map(row=>row.textContent).join(' ');
 assert.match(status,/原 skill 已验收.*需返修/);
 assert.ok(editor.$('#batch-style-candidates').querySelectorAll('p').some(row=>row.textContent==='按钮字重需要调整'));
 const adopt=editor.$('#batch-style-pick');
 const previous=adopt.querySelectorAll('option').find(row=>row.textContent.includes(saved.output.sha256.slice(0,12)));
 assert.ok(previous);
 adopt.value=previous.value;adopt.onchange();
 const [remaining]=editor.$('#batch-style-remaining').querySelectorAll('input');
 remaining.checked=true;remaining.onchange();
 await editor.click('#batch-style-review');
 assert.match(editor.$('#batch-style-decision').querySelector('p').textContent,/1 个余图界面 · 新增生图 0 次/);
 await editor.click('#batch-style-lock');
 await editor.click('#project-style-sample-close');
 assert.equal(editor.$('#project-style-sample').open,false);
 assert.equal(editor.location.searchParams.get('pageId'),f.pageId);

 const reopened=await open();
 t.after(()=>reopened.dispose());
 await reopened.click('#style-button');
 await reopened.click('#project-style-sample-open');
 assert.match(reopened.$('#batch-style-reference').querySelector('p').textContent,/已锁定/);
 assert.ok(reopened.$('#batch-style-reference').querySelectorAll('code').some(node=>node.textContent===saved.output.sha256));
});

test('在画布确认文字方向后可给确切候选留下返修意见并重开接续',async t=>{
 const f=await fixture(t);
 const open=()=>openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${f.projectId}&pageId=${f.pageId}`,projectId:f.projectId});
 const editor=await open();
 t.after(()=>editor.dispose());
 await editor.click('#style-button');
 await editor.click('#project-style-sample-open');
 await editor.click('#project-style-sample-create');
 editor.$('#batch-style-instructions').value='青灰石面和清晰白字';
 editor.$('#batch-style-limit').value='2';
 await editor.click('#batch-style-propose');
 await editor.click('#batch-style-approve');
 const {scopes:[scope]}=await f.ok(`${f.route}?pageId=${f.pageId}`);
 const batch=`/api/batch-workbench/${scope.id}`,style=batch+'/style';
 const {current}=await f.ok(style),explorationId=current.id;
 assert.equal(current.approval.instructions,'青灰石面和清晰白字');
 assert.equal(current.approval.reference,null);
 const promptPath=join(f.root,'Loading 原提示词.md'),resultPath=join(f.root,'Loading 原候选.png');
 const result=solidPng(52,35),operationId=randomUUID();
 await Promise.all([writeFile(promptPath,'保留界面功能，使用青灰石面。'),writeFile(resultPath,result)]);
 await f.ok(style+'/begin',{explorationId,operationId,promptPath,scope:'重绘所选 Loading 页'});
 await f.ok(style+'/return',{explorationId,operationId,resultPath});
 await editor.click('#project-style-sample-refresh');
 const candidates=editor.$('#batch-style-candidates');
 candidates.querySelector('textarea').value='保留石面，只加粗标题文字';
 const saveNote=candidates.querySelectorAll('button').find(button=>button.textContent==='确认调整意见');
 await saveNote.onclick();
 await editor.click('#project-style-sample-close');

 const reopened=await open();
 t.after(()=>reopened.dispose());
 await reopened.click('#style-button');
 await reopened.click('#project-style-sample-open');
 assert.ok(reopened.$('#batch-style-candidates').querySelectorAll('p').some(row=>row.textContent==='调整意见 · 保留石面，只加粗标题文字'));
 const revisionPath=join(f.root,'Loading 返修提示词.md');
 await writeFile(revisionPath,'保留石面，只加粗标题文字。');
 const resumed=await f.ok(style+'/begin',{explorationId,operationId:randomUUID(),promptPath:revisionPath,scope:'只调整标题字重'});
 assert.equal(resumed.current.calls.at(-1).plan.inputs.editObject.sha256,sha256(result));
 assert.equal(resumed.current.calls.at(-1).plan.inputs.revision.note,'保留石面，只加粗标题文字');
});
test('待审图先在原页查看，进入审核后只提交所见图版并留在采用版',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f);
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.sourcePath}]});
 const batchPath='/api/batch-workbench/'+batch.id,base='/api/projects/'+f.projectId,route=base+'/screen-review';
 await f.ok(batchPath+'/restyle/bind',{mode:'reuse',manifestPath:saved.manifestPath});
 const attachment=await f.ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await f.ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,
  selections:[{itemId:batch.items[0].id,pageId:f.pageId}]});
 const page=(await f.ok(route)).pages.find(row=>row.pageId===f.pageId);
 const candidate=page.candidates.find(row=>row.sha256===saved.output.sha256);
 const storage=new Map();
 const editor=await openEditorPage({origin:f.origin+'/?projectId='+f.projectId+'&pageId='+f.pageId+'&canvas='+randomUUID(),storage});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#canvas-current-action').textContent==='查看待审核图版','原页候选审核入口');
 assert.equal(editor.$('#canvas-version').textContent,'整图待确认');
 await editor.click('#canvas-current-action');
 assert.equal(Boolean(editor.$('#project-screen-review').open),false);
 assert.match(editor.$('#canvas-version').textContent,/候选/);
 assert.equal(sha256(await f.ok(editor.$('#canvas-version-preview').src)),saved.output.sha256);
 assert.equal(editor.$('#canvas-current-action').textContent,'审核这版');
 await editor.click('#canvas-current-action');
 assert.equal(editor.$('#project-screen-review').open,true);
 assert.equal(editor.$('#project-screen-review-pick-'+candidate.id).checked,true);
 assert.equal(editor.$('#project-screen-review-note-'+page.candidates[0].id),null);
 await editor.click('#project-screen-review-preview');
 await editor.click('#project-screen-review-apply');
 await editor.click('#project-screen-review-close');
 assert.match(editor.$('#canvas-version').textContent,/已采用整图/);
 assert.equal(sha256(await f.ok(editor.$('#page-adopted-preview').src)),saved.output.sha256);
 const reviewed=await f.ok(route);
 assert.equal(reviewed.pages.find(row=>row.pageId===f.pageId).selection.id,candidate.id);
 assert.equal(reviewed.receipts.filter(row=>row.action==='adopt').length,1);
 assert.equal(editor.$('#canvas-current-action').hidden,true);
 assert.match(editor.$('#canvas-stage').textContent,/分层还原稿待生成/);
 await editor.click('#canvas-version-more');
 assert.equal(editor.$('#canvas-version-review-history').hidden,false);
 await editor.click('#canvas-version-review-history');
 const history=editor.$('#project-screen-review-cards').querySelectorAll('summary').find(node=>node.textContent==='审核历史');
 assert.ok(history.parentElement.querySelectorAll('p').some(node=>node.textContent.includes(saved.output.sha256.slice(0,12))));
 await editor.click('#project-screen-review-close');

 const {selection,candidates}=reviewed.pages.find(row=>row.pageId===f.pageId);
 const historical=candidates.find(row=>row.status==='needs_repair');
 const canvasPath=base+'/pages/'+f.pageId+'/image-version-canvas';
 assert.ok(!(await f.ok(canvasPath)).nodes.some(node=>node.versionId===historical.id));
 await editor.click('#canvas-version-history');
 await editor.click('#canvas-version-pick-'+historical.id);
 assert.equal(editor.$('#canvas-version-list').open,true);
 assert.equal(sha256(await f.ok(editor.$('#canvas-version-image').querySelector('img').src)),historical.sha256);
 assert.equal(editor.$('#canvas-version-locate-node').hidden,true);
 const record=editor.$('#canvas-version-record');
 assert.match(record.querySelector('summary').textContent,/未关联画布节点/);
 const evidence=record.querySelector('p').textContent;
 for(const value of [historical.id,historical.sha256,historical.callId,historical.batchId])assert.ok(value&&evidence.includes(value));
 await editor.click('#canvas-version-list-close');
 await editor.click('#image-version-canvas-open');
 const {adoptedNodeId}=await f.ok(canvasPath);
 await editor.waitFor(()=>editor.$('#image-version-node-'+adoptedNodeId));
 await editor.click('#image-version-node-'+adoptedNodeId);
 await editor.click('#image-version-component-observation');
 assert.equal(editor.$('#canvas-component-review').hidden,false);
 assert.match(editor.$('#canvas-version').textContent,/已采用整图/);
 assert.equal(editor.location.searchParams.get('pageId'),f.pageId);
 assert.equal(editor.location.searchParams.get('componentSource'),selection.id);
 assert.equal(sha256(await f.ok(editor.$('#canvas-observation-image').getAttribute('src'))),saved.output.sha256);
 const option=editor.$('#canvas-observation-source').querySelectorAll('option').find(item=>item.value===selection.id);
 assert.match(option.textContent,/已采用整图/);
 assert.match(editor.$('#canvas-observation-status').textContent,/清单待登记/);
 assert.equal(editor.document.activeElement.id,'canvas-observation-close');
 await editor.click('#canvas-observation-start-analysis');
 await editor.click('#canvas-observation-analyze');
 const command=editor.$('#canvas-observation-copy-status').querySelector('input').value;
 assert.match(command,/识别此图版的组件/);
 assert.equal(new URL(command.split(' ').at(-1)).searchParams.get('componentSource'),selection.id);
 await editor.click('#canvas-observation-close');
 assert.equal(editor.$('#canvas-component-review').hidden,true);
 assert.equal(editor.document.activeElement.id,'image-version-component-observation');
 assert.equal(editor.$('#image-version-node-'+adoptedNodeId).getAttribute('aria-pressed'),'true');
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-history');
 await editor.click('#canvas-version-pick-'+historical.id);
 await editor.click('#canvas-version-list-close');
 const reopened=await openEditorPage({origin:command.split(' ').at(-1),storage});
 t.after(()=>reopened.dispose());
 assert.equal(reopened.$('#canvas-component-review').hidden,false);
 assert.match(reopened.$('#canvas-version').textContent,/已采用整图/);
 assert.equal(sha256(await f.ok(reopened.$('#canvas-observation-image').getAttribute('src'))),saved.output.sha256);
});

test('多版待审从采用版先选确切图版，重开仍可按该图版返修',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.projectId,route=base+'/screen-review';
 async function addVersion(n){
  const bytes=solidPng(70+n,32),filePath=join(f.root,'已审核'+n+'.png');
  await writeFile(filePath,bytes);
  const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.sourcePath}]});
  const item=batch.items[0],batchPath='/api/batch-workbench/'+batch.id;
  const {entries:[entry]}=await f.ok(batchPath+'/resume',{action:'register',kind:'visual',itemId:item.id,filePath});
  await f.ok(batchPath+'/resume',{action:'confirm',entryId:entry.id,sha256:sha256(bytes),sourceSha256:item.version.sha256,evidence:'对照原图确认此稿'});
  const attachment=await f.ok(base+'/batch-attachments/preview',{batchId:batch.id});
  await f.ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,selections:[{itemId:item.id,pageId:f.pageId}]});
  return (await f.ok(route)).pages.find(page=>page.pageId===f.pageId).candidates.find(candidate=>candidate.sha256===sha256(bytes));
 }
 const adopted=await addVersion(1),input={scope:{kind:'page',pageId:f.pageId},choices:[{pageId:f.pageId,candidateId:adopted.id}]};
 const {digest}=await f.ok(route,{...input,action:'preview'});
 await f.ok(route,{...input,action:'adopt',digest,operationId:randomUUID()});
 const second=await addVersion(2),third=await addVersion(3),storage=new Map();
 const origin=f.origin+'/?projectId='+f.projectId+'&pageId='+f.pageId+'&canvas='+randomUUID();
 const editor=await openEditorPage({origin,storage});
 t.after(()=>editor.dispose());
 assert.equal(sha256(await f.ok(editor.$('#page-adopted-preview').src)),adopted.sha256);
 await editor.waitFor(()=>editor.$('#canvas-current-action').textContent==='查看待审核图版','多版审核入口');
 await editor.click('#canvas-current-action');
 assert.equal(editor.$('#canvas-version-list').open,true);
 assert.equal(editor.$('#canvas-version-list-title').textContent,'选择待审核图版');
 assert.deepEqual(editor.$('#canvas-version-list-items').querySelectorAll('button').map(button=>button.id).sort(),
  [second,third].map(candidate=>'canvas-version-pick-'+candidate.id).sort());
 assert.doesNotMatch(editor.$('#canvas-version-pick-'+second.id).textContent,/时间未登记/);
 await editor.click('#canvas-version-pick-'+second.id);
 assert.equal(editor.$('#canvas-version-review-history').textContent,'审核候选图');
 assert.equal(editor.$('#canvas-version-locate-node').hidden,true);
 assert.equal(sha256(await f.ok(editor.$('#canvas-version-image').querySelector('img').src)),second.sha256);
 await editor.click('#canvas-version-list-close');
 const reopened=await openEditorPage({origin,storage});
 t.after(()=>reopened.dispose());
 assert.equal(sha256(await f.ok(reopened.$('#page-adopted-preview').src)),adopted.sha256);
 await reopened.click('#canvas-version-more');
 await reopened.click('#canvas-version-history');
 await reopened.click('#canvas-version-pick-'+second.id);
 await reopened.click('#canvas-version-review-history');
 await reopened.click('#project-screen-review-repair-'+second.id);
 assert.match(reopened.$('#project-screen-review-status').textContent,/请填写/);
 assert.equal(reopened.$('#project-screen-review').open,true);
 const note='头部标题保持原来字号';
 reopened.$('#project-screen-review-note-'+second.id).value=note;
 await reopened.click('#project-screen-review-repair-'+second.id);
 const state=await f.ok(route),page=state.pages.find(page=>page.pageId===f.pageId);
 assert.equal(page.selection.id,adopted.id);
 assert.equal(page.candidates.find(candidate=>candidate.id===second.id).repair.note,note);
 assert.equal(page.candidates.find(candidate=>candidate.id===third.id).repair,null);
 assert.match(reopened.$('#project-screen-review-status').textContent,/返修意见已保存/);
 assert.equal(reopened.$('#project-screen-review-close').getAttribute('aria-label'),'关闭整图审核');
 await reopened.click('#project-screen-review-close');
 assert.equal(reopened.$('#canvas-version-list').open,true);
 assert.equal(reopened.document.activeElement.id,'canvas-version-review-history');
 assert.equal(reopened.$('#canvas-version-pick-'+second.id).getAttribute('aria-current'),'true');
 await reopened.click('#canvas-version-original');
 await reopened.waitFor(()=>!reopened.$('#canvas-version-locate-node').hidden);
 await reopened.click('#canvas-version-locate-node');
 assert.equal(sha256(await f.ok(reopened.$('#image-version-detail').querySelector('img').src)),sha256(f.source));
 await reopened.click('#canvas-version-more');
 await reopened.click('#canvas-version-adopted');
 await reopened.waitFor(()=>!reopened.$('#canvas-version-locate-node').hidden);
 await reopened.click('#canvas-version-locate-node');
 assert.equal(sha256(await f.ok(reopened.$('#image-version-detail').querySelector('img').src)),adopted.sha256);
});

test('采用新版后原工程保留较早的正式图作为历史，后来返回的新稿仍可审核',async t=>{
 const f=await fixture(t),location={projectId:f.projectId,pageId:f.pageId},archives='/api/canvas/skill-results';
 const review='/api/projects/'+f.projectId+'/screen-review';
 async function register(name,candidateWidth){
  const {manifestPath}=await savedSkillSample(f,{name,candidateWidth});
  const archive=await f.ok(archives,{...location,directory:f.root});
  const entry=archive.entries.find(item=>item.record?.path===manifestPath);
  assert.ok(entry?.canLink,JSON.stringify(entry));
  const {candidateId}=await f.ok(archives+'/link',{...location,registrationId:archive.registrationId,entryId:entry.id});
  return candidateId;
 }
 const historicalId=await register('此前正式图',49),adoptedId=await register('当前采用图',57);
 await f.ok('/api/canvas/restyle/adopt',{...location,candidateId:adoptedId,expectedSelectionId:null});
 const readPage=async()=>(await f.ok(review)).pages.find(page=>page.pageId===f.pageId);
 const before=await readPage();
 assert.equal(before.candidates.find(item=>item.id===historicalId).pendingReview,false);
 assert.equal(before.stage,'component-analysis');
 const pendingId=await register('后来返回的正式图',65);
 const edits='/api/projects/'+f.projectId+'/pages/'+f.pageId+'/image-edits',requestId=randomUUID(),attemptId=randomUUID();
 const source={nodeId:historicalId,versionId:historicalId};
 const preview=await f.ok(edits+'/preview?'+new URLSearchParams(source));
 await f.ok(edits,{...source,requestId,sha256:preview.sha256,instructions:'沿较早版本调整配色',callLimit:1});
 await f.ok(edits+'/'+requestId+'/begin',{attemptId});
 const resultPath=join(f.root,'新版配色.png');
 await writeFile(resultPath,solidPng(preview.width,preview.height,128));
 const {attempts}=await f.ok(edits+'/'+requestId+'/sync',{attemptId,status:'completed',resultPath});
 const editId=attempts[0].result.nodeId;
 const after=await readPage();
 assert.deepEqual(after.candidates.filter(candidate=>candidate.pendingReview).map(candidate=>candidate.id),[pendingId]);
 const editor=await openEditorPage({origin:f.origin+'/?'+new URLSearchParams({...location,canvas:randomUUID()})});
 t.after(()=>editor.dispose());
 assert.equal(editor.$('#canvas-current-action').textContent,'查看待审核图版');
 await editor.click('#canvas-version-more');
 await editor.click('#canvas-version-history');
 await editor.click('#canvas-version-pick-'+editId);
 const evidence=editor.$('#canvas-version-record').querySelector('p').textContent;
 assert.ok(evidence.includes(requestId)&&evidence.includes(historicalId));
 assert.ok(editor.$('#canvas-version-pick-'+pendingId));
 await editor.click('#canvas-version-pick-'+historicalId);
 await editor.waitFor(()=>!editor.$('#canvas-version-locate-node').hidden);
 await editor.click('#canvas-version-locate-node');
 assert.equal(editor.$('#image-version-node-'+historicalId).getAttribute('aria-pressed'),'true');
 assert.equal((await readPage()).selection.id,adoptedId);
 assert.match(editor.$('#canvas-version').textContent,/已采用整图 · 第 2 版/);
});

test('关闭原画布期间采用所见待审图版，重开显示已采用整图',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f);
 const batch=await f.ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[{filePath:f.sourcePath}]});
 const batchPath='/api/batch-workbench/'+batch.id,base='/api/projects/'+f.projectId,route=base+'/screen-review';
 await f.ok(batchPath+'/restyle/bind',{mode:'reuse',manifestPath:saved.manifestPath});
 const attachment=await f.ok(base+'/batch-attachments/preview',{batchId:batch.id});
 await f.ok(base+'/batch-attachments/apply',{batchId:batch.id,previewDigest:attachment.previewDigest,
  selections:[{itemId:batch.items[0].id,pageId:f.pageId}]});
 const storage=new Map(),origin=f.origin+'/?projectId='+f.projectId+'&pageId='+f.pageId+'&canvas='+randomUUID();
 const editor=await openEditorPage({origin,storage});t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#canvas-current-action').textContent==='查看待审核图版','原页候选审核入口');
 await editor.click('#canvas-current-action');
 assert.equal(editor.$('#canvas-current-action').textContent,'审核这版');
 editor.dispose();
 const observed=(await f.ok(route)).pages.find(page=>page.pageId===f.pageId);
 const candidate=observed.candidates.find(row=>row.sha256===saved.output.sha256);
 const selection={scope:{kind:'page',pageId:f.pageId},choices:[{pageId:f.pageId,candidateId:candidate.id}]};
 const preview=await f.ok(route,{...selection,action:'preview'});
 await f.ok(route,{...selection,action:'adopt',operationId:randomUUID(),digest:preview.digest});
 const reopened=await openEditorPage({origin,storage});t.after(()=>reopened.dispose());
 await reopened.waitFor(()=>reopened.$('#canvas-version-preview')||reopened.$('#page-adopted-preview'),'恢复原图版');
 assert.match(reopened.$('#canvas-version').textContent,/^已采用整图/);
 assert.equal(sha256(await f.ok(reopened.$('#page-adopted-preview').src)),saved.output.sha256);
});
