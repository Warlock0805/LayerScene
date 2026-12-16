import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const runFile=promisify(execFile);
const script=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));

async function fixture(t,{recursive=true}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-batch-style-'))),materials=join(root,'素材');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,value:response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json()};
 }
 const canvas=new URL(origin);canvas.searchParams.set('canvas',randomUUID());
 const scope=join(root,'test-scope.json');
 await writeFile(scope,JSON.stringify({origin,mode:'canvas'}));
 async function plugin(args,name='layerscene_batch_restyle'){
  const {stdout}=await runFile(process.execPath,[script,'--canvas-config',scope,'--call',JSON.stringify({name,arguments:args})],{windowsHide:true});
  return JSON.parse(stdout);
 }
 const artifact=async(path,bytes)=>{await mkdir(dirname(path),{recursive:true});await writeFile(path,bytes);return {path,sha256:sha256(await readFile(path))};};
 const manifestPath=join(materials,'ui-style-job.json'),sourceDir=join(materials,'原图');
 const manifest={schema_version:5,source_dir:sourceDir,recursive,prompt_dir:join(materials,'提示词'),candidate_dir:join(materials,'candidate'),output_dir:join(materials,'ai生成'),
  style_ref:await artifact(join(materials,'风格.png'),solidPng(12,9)),decisions:{delivery:'image',target:'keep',layout:'in_place',language:'original',style:'墨绿铜边'},
  budget:{page_limit:1,batch_limit:3,authorization:'受控验收额度'},calls:[],items:[]};
 async function member(stem,bytes,{base_stem=null}={}){
  const source=await artifact(join(sourceDir,stem+'.png'),bytes);
  const prompt=await artifact(join(manifest.prompt_dir,stem+'.md'),'保留原界面操作与数值');
  const item={stem,source,prompt,source_size:[bytes.readUInt32BE(16),bytes.readUInt32BE(20)],requirement_version:'v1',status:'prompt_ready',active_call:null,
   kind:base_stem?'modal_panel':'full_screen_base',family:base_stem??stem,base_stem,depends_on:base_stem?[base_stem]:[]};
  manifest.items.push(item);return item;
 }
 const save=()=>writeFile(manifestPath,JSON.stringify(manifest));
 return {artifact,call,canvas,manifest,manifestPath,member,plugin,save,sourceDir};
}

test('聊天整批换风格按原范围列出来源，重复字节只登记一个制作目标并保留依赖',async t=>{
 const f=await fixture(t);
 const base=solidPng(33,21);
 await f.member('设置',base);
 await f.member('同图副本',base);
 const variant=await f.member('设置已开启',solidPng(36,21),{base_stem:'设置'});
 variant.kind='same_family_variant';
 await f.member('状态/确认',solidPng(35,21),{base_stem:'设置'});
 await f.member('活动',solidPng(34,23));
 await f.save();
 const before=await readFile(f.manifestPath);
 const args={action:'start',manifestPath:f.manifestPath,instructions:'整批换成墨绿铜边风格，只交付 PNG',canvasUrl:f.canvas.href};
 const {workflow,resources}=await f.plugin({action:'workflow'},'layerscene_single_restyle');
 await assert.rejects(f.plugin({...args,workflowFingerprint:'0'.repeat(64)}),/工作流已变化/);
 const result=await f.plugin({...args,workflowFingerprint:workflow.fingerprint});
 assert.deepEqual(result.workflow,workflow);
 assert.deepEqual(result.resources,resources);
 const synced=await f.plugin({action:'sync',batchId:result.batchId});
 assert.deepEqual(synced.workflow,workflow);
 assert.deepEqual(synced.workItems.map(item=>[item.requestId,item.kind,item.family]),result.workItems.map(item=>[item.requestId,item.kind,item.family]));
 assert.equal(result.workItems[1].kind,'same_family_variant');
 assert.equal(result.workItems[2].kind,'modal_panel');
 assert.equal(result.delivery,'file');
 assert.equal(result.projectId,null);
 assert.deepEqual(result.scope,{directory:f.sourceDir,recursive:true});
 assert.deepEqual(result.workItems.map(item=>item.stem),['设置','设置已开启','状态/确认','活动']);
 assert.deepEqual(result.items.map(item=>[item.stem,item.workStem,item.waitingFor]),[
  ['设置','设置',[]],['同图副本','设置',[]],['设置已开启','设置已开启',['设置']],['状态/确认','状态/确认',['设置']],['活动','活动',[]],
 ]);
 assert.deepEqual(result.budget,{page_limit:1,batch_limit:3,authorization:'受控验收额度'});
 assert.deepEqual(await readFile(f.manifestPath),before);
 assert.equal((await f.plugin(args)).batchId,result.batchId);
 assert.deepEqual((await f.call('/api/projects')).value,[]);
});

async function returned(f,item,bytes,{status='returned',note}={}){
 const id=randomUUID().replaceAll('-',''),folder=join(f.manifest.candidate_dir,'calls',id);
 const method=item.base_stem?'full_canvas_edit':'full_screen_generate';
 const inputs={source:item.source,prompt:item.prompt,style_ref:f.manifest.style_ref,contract_sha256:'3'.repeat(64)};
 if(item.base_stem){
  const base=f.manifest.items.find(other=>other.stem===item.base_stem);
  inputs.dependencies={[item.base_stem]:base.output};
 }
 const snapshot={id,item_id:item.stem,version:item.requirement_version,method,inputs};
 const call={...snapshot,status,snapshot:await f.artifact(join(folder,'inputs.json'),JSON.stringify(snapshot)),
  result:await f.artifact(join(folder,'raw.png'),bytes),...(note?{review:{note,outcome:'no_improvement'}}:{})};
 f.manifest.calls.push(call);
 Object.assign(item,{active_call:id,status});
 await f.save();
 return call;
}

async function formal(f,item,call,bytes){
 const spec='7'.repeat(64),output=await f.artifact(join(f.manifest.output_dir,item.stem+'.png'),bytes);
 const components=await f.artifact(join(f.manifest.output_dir,item.stem+'.components.json'),JSON.stringify({schema_version:1,item_id:item.stem,
  image_sha256:output.sha256,source_sha256:item.source.sha256,spec_sha256:spec,coordinate_space:'source',canvas_size:item.source_size,
  components:[{id:'C01',name:'确定',role:'button',bounds:[0,0,10,10]}],review_note:'受控夹具已绑定组件。'}));
 const report={verification_schema_version:7,ok:true,input:call.result.path,input_sha256:output.sha256,method:call.method,
  machine_checks:{status:'passed'},visual_review:{status:'passed'},review_inputs:{source:item.source,prompt:item.prompt,
   manifest:{path:f.manifestPath,stem:item.stem},spec_sha256:spec,contract_sha256:call.inputs.contract_sha256}};
 call.status='accepted';call.review={outcome:'passed'};
 call.verification=await f.artifact(join(f.manifest.candidate_dir,call.id+'-review.json'),JSON.stringify(report));
 const verification=await f.artifact(join(f.manifest.candidate_dir,call.id+'-formal.json'),JSON.stringify({...report,input:output.path,
  components_sha256:components.sha256,promoted_from:{input:call.result.path,verification_report:call.verification.path,verification_sha256:call.verification.sha256}}));
 Object.assign(item,{status:'accepted',output,components,verification});
 await f.save();
 return output;
}

test('递归文件交付在总览打开原候选和正式 PNG，失败只影响原成员',async t=>{
 const f=await fixture(t);
 const base=await f.member('首页',solidPng(40,31));
 const modal=await f.member('活动/详情',solidPng(50,41),{base_stem:'首页'});
 const failed=await f.member('活动/失败',solidPng(35,22));
 await f.save();
 const start=await f.plugin({action:'start',manifestPath:f.manifestPath,instructions:'只交付文件',canvasUrl:f.canvas.href});
 const view=await openEditorPage({origin:start.url});t.after(()=>view.dispose());
 const rows=()=>[...view.$('#canvas-restyle-batch-items').children];
 await view.waitFor(()=>rows().length===3);
 assert.ok(view.$('#canvas-restyle-batch-scope').textContent.includes(start.workflow.version),view.$('#canvas-restyle-batch-scope').textContent);
 assert.ok(view.$('#canvas-restyle-batch-scope').textContent.includes(f.manifest.style_ref.path));
 assert.ok(rows()[1].querySelectorAll('p').some(node=>/弹窗.*底图.*首页/.test(node.textContent)));
 assert.match(rows()[1].querySelector('p').textContent,/等待底图.*首页/);
 const baseBytes=solidPng(44,31),modalBytes=solidPng(52,41),badBytes=solidPng(39,22);
 const baseReturned=await returned(f,base,baseBytes);
 await returned(f,failed,badBytes,{status:'needs_repair',note:'缺少结束状态'});
 await view.click('#canvas-restyle-batch-refresh');
 assert.ok(rows()[0].querySelector('button'));
 assert.match(rows()[2].textContent||rows()[2].querySelector('p').textContent,/缺少结束状态/);
 await view.click('#canvas-restyle-batch-preview-0-0');
 assert.deepEqual((await f.call(view.$('#canvas-file-preview-image').src)).value,baseBytes);
 assert.equal(view.$('#canvas-restyle-batch').hidden,true);
 await view.click('#canvas-file-preview-close');
 assert.equal(view.$('#canvas-restyle-batch').hidden,false);
 await formal(f,base,baseReturned,baseBytes);
 await view.click('#canvas-restyle-batch-refresh');
 assert.match(rows()[0].querySelector('p').textContent,/正式视觉稿/);
 assert.doesNotMatch(rows()[1].querySelector('p').textContent,/等待底图/);
 const output=await formal(f,modal,await returned(f,modal,modalBytes),modalBytes);
 await view.click('#canvas-restyle-batch-refresh');
 await view.click('#canvas-restyle-batch-preview-1-0');
 assert.equal(view.$('#canvas-file-preview-path').textContent,output.path);
 assert.deepEqual((await f.call(view.$('#canvas-file-preview-image').src)).value,modalBytes);
 await view.click('#canvas-file-preview-close');
 await view.click('#canvas-restyle-batch-close');
 assert.equal(view.$('#home').hidden,false);
 assert.deepEqual((await f.call('/api/projects')).value,[]);
 assert.deepEqual(await readFile(output.path),modalBytes);
 assert.match(modal.components.path,/活动[\\/]详情\.components\.json$/);
 base.status='needs_repair';
 await f.save();
 const stale=(await f.call('/api/canvas/restyle/batches/sync',{batchId:start.batchId})).value.items[1];
 assert.equal(stale.status,'needs_review');
 assert.match(stale.reason,/底图|依赖/);
 assert.equal(stale.files.formal,null);
 assert.deepEqual((await f.call(stale.candidates[0].imageUrl)).value,modalBytes);
});

test('原导入复用页接收切页后的整批回执，采用的具体版本在总览可核对',async t=>{
 const f=await fixture(t,{recursive:false});
 const base=await f.member('设置',solidPng(40,22));
 await f.member('设置副本',solidPng(40,22));
 const popup=await f.member('确定',solidPng(41,23),{base_stem:'设置'});
 await f.artifact(join(f.sourceDir,'坏图.png'),'无法解码');
 await f.save();
 const previously=await f.call('/api/canvas/single-image',{filePath:base.source.path,operationId:randomUUID(),createProject:true});
 assert.equal(previously.status,200);
 const {projectId,pageId}=previously.value;
 const operationId=randomUUID(),intake='/api/canvas/image-batches';
 const prepare=await f.call(intake+'/prepare',{operationId,projectId,pageId,directory:f.sourceDir});
 assert.equal(prepare.status,200);
 const imported=await f.call(intake+'/'+operationId+'/start',{projectId});
 assert.equal(imported.status,200,JSON.stringify(imported.value));
 const targetPage=imported.value.items.find(row=>row.name==='确定.png').pageId;
 assert.ok(targetPage);assert.notEqual(targetPage,pageId);
 f.canvas.searchParams.set('projectId',projectId);f.canvas.searchParams.set('pageId',pageId);
 const start=await f.plugin({action:'start',manifestPath:f.manifestPath,instructions:'按原导入界面分别提供视觉稿',
  delivery:'page',importOperationId:operationId,canvasUrl:f.canvas.href});
 assert.deepEqual(start.workItems.find(row=>row.stem==='确定').designSize,{width:41,height:23});
 assert.deepEqual(start.items.map(item=>[item.stem,item.pageId,item.association]),[
  ['设置',pageId,'reused'],['设置副本',pageId,'reused'],['确定',targetPage,'imported'],['坏图.png',null,null],
 ]);
 const moved=new URL(f.canvas);moved.searchParams.set('pageId',targetPage);
 const baseBytes=solidPng(44,23),popupBytes=solidPng(48,25);
 await formal(f,base,await returned(f,base,baseBytes),baseBytes);
 const late=await f.plugin({action:'sync',batchId:start.batchId,canvasUrl:moved.href});
 assert.equal(new URL(late.url).searchParams.get('pageId'),targetPage);
 assert.equal(late.items[0].candidates[0].id,late.items[1].candidates[0].id);
 assert.equal(late.items[2].candidates.length,0);
 const candidateId=late.items[0].candidates[0].id;
 await formal(f,popup,await returned(f,popup,popupBytes),popupBytes);
 const view=await openEditorPage({origin:late.url});t.after(()=>view.dispose());
 await view.click('#canvas-restyle-batch-page-0');
 assert.equal(view.location.searchParams.get('pageId'),pageId);
 await view.click('#canvas-restyle-select-'+candidateId);
 assert.match(view.$('#canvas-restyle-feedback').textContent,/已采用/);
 await view.click('#canvas-restyle-batch-link-'+start.batchId);
 assert.ok(view.$('#canvas-restyle-batch-items').children[0].querySelectorAll('p').some(p=>p.textContent.includes('已采用')));
 const project=(await f.call('/api/projects/'+projectId)).value;
 assert.equal(project.visualDrafts.candidates.length,2);
 assert.equal(project.visualDrafts.pageSelections[pageId].candidateId,candidateId);
 assert.equal(project.visualDrafts.pageSelections[targetPage],undefined);
 await view.click('#canvas-restyle-batch-page-2');
 assert.equal(view.location.searchParams.get('pageId'),targetPage);
 const second=project.visualDrafts.candidates.find(row=>row.pageId===targetPage);
 assert.deepEqual((await f.call('/api/projects/'+projectId+'/visual-original-images/'+second.id)).value,popupBytes);
 const componentBatch={projectId,batchId:randomUUID()};
 const prepared=await f.call('/api/canvas/component-batches/prepare',{...componentBatch,importOperationId:operationId});
 assert.equal(prepared.status,200);
 assert.deepEqual(Object.fromEntries(prepared.value.workItems.map(item=>[item.pageId,[item.source.kind,item.analysisTarget.sourceSha256]])),{
  [pageId]:['selected-visual',sha256(baseBytes)],[targetPage]:['original',popup.source.sha256]
 });
 await view.click('#canvas-restyle-select-'+second.id);
 assert.match(view.$('#canvas-restyle-feedback').textContent,/已采用/);
 const resumed=await f.call('/api/canvas/component-batches/state?'+new URLSearchParams(componentBatch));
 assert.deepEqual(resumed.value.workItems.map(item=>item.analysisTarget),prepared.value.workItems.map(item=>item.analysisTarget));
});

test('同一来源的多个依赖 stem 需要原 skill 核对，批次不会保存新调用',async t=>{
 const f=await fixture(t,{recursive:false});
 const base=solidPng(33,21);
 await f.member('底图',base);
 await f.member('底图副本',base,{base_stem:'底图'});
 await f.member('活动',solidPng(34,22));
 await f.save();
 const original=await readFile(f.manifestPath);
 const result=await f.call('/api/canvas/restyle/batches/start',{manifestPath:f.manifestPath,instructions:'按原关系换风格'});
 assert.equal(result.status,409);
 assert.match(result.value.error,/底图.*底图副本.*依赖冲突/);
 assert.deepEqual(await readFile(f.manifestPath),original);
});
