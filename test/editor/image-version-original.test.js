import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-image-version-original-'));
 let active;
 const close=async()=>{
  if(!active)return;
  const {server}=active;
  active=null;
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 };
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 async function start(){
  await close();
  active=await startTestServer(()=>createEditorServer({root}));
  const {origin}=active,html=await(await fetch(origin)).text();
  const token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const request=async(path,body)=>{
   const response=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',
    headers:{'x-layerscene-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
   assert.ok(response.ok,await response.clone().text());
   return response;
  };
  const json=async(path,body)=>(await request(path,body)).json();
  return {
   graph:async(projectId,pageId)=>json('/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas'),
   image:async path=>Buffer.from(await(await request(path)).arrayBuffer()),
   json,
   open:async(projectId,pageId)=>{
    const params=new URLSearchParams({projectId,pageId,view:'versions'});
    const page=await openEditorPage({origin:origin+'?'+params,projectId});
    t.after(()=>page.dispose());
    return page;
   },
  };
 }
 const seed=async(project,files)=>{
  const directory=join(root,project.id);
  await mkdir(directory,{recursive:true});
  for(const [file,bytes] of files){
   const path=join(directory,file);
   await mkdir(dirname(path),{recursive:true});
   await writeFile(path,bytes);
  }
  await writeFile(join(directory,'project.json'),JSON.stringify(project));
 };
 return {seed,start};
}

async function replaceOriginal(page,png,{first=false}={}){
 assert.equal(page.$('#canvas-page-list').hidden,false);
 assert.equal(page.$('#page-source-choose').textContent,first?'设置原图':'添加原图版本');
 const picker=page.$('#page-source-file');
 let opened=false;
 picker.click=()=>{opened=true;};
 await page.click('#page-source-choose');
 assert.equal(opened,true);
 picker.files=[{name:'新原图.png',size:png.length,png:png.toString('base64')}];
 await picker.onchange();
 await page.waitFor(()=>page.$('#notice').textContent.includes(first?'已设置当前原图':'已添加原图版本'),'保存新原图');
}

async function undoRedoSource(page,connection,projectId,pageId,oldId,newId){
 const history=page.$('#history-actions');
 assert.equal(history.hidden,false);
 const [undo,redo]=history.querySelectorAll('button');
 await undo.onclick();
 await page.idle();
 const undone=await connection.graph(projectId,pageId);
 assert.equal(undone.currentOriginalId,oldId);
 assert.equal(undone.nodes.find(node=>node.id===newId)?.status,'历史原图');
 await redo.onclick();
 await page.idle();
 const redone=await connection.graph(projectId,pageId);
 assert.equal(redone.currentOriginalId,newId);
 assert.equal(redone.nodes.find(node=>node.id===newId)?.status,'当前原图');
 return undone;
}

test('添加原图版本可从图版画布撤销和重做，冷重开后旧原图和分支仍对应实际输入',async t=>{
 const {seed,start}=await fixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),layerId=randomUUID(),componentId=randomUUID(),oldId=randomUUID();
 const candidateId=randomUUID(),branchId=randomUUID(),unverifiedId=randomUUID();
 const oldPng=solidPng(30,20),candidatePng=solidPng(30,20,72),newPng=solidPng(36,24);
 const oldFile='assets/'+oldId+'.png';
 const candidate=(id,skill)=>({id,pageId,file:'visual-drafts/'+id+'/original.png',
  sha256:digest(candidatePng),width:30,height:20,skill});
 const first=candidate(candidateId,{sourceVersionId:oldId,sourceSha256:digest(oldPng)});
 const branch=candidate(branchId,{sourceVersionId:candidateId,sourceSha256:digest(candidatePng)});
 const unverified=candidate(unverifiedId,{sourceVersionId:oldId,sourceSha256:'f'.repeat(64)});
 await seed({
  schemaVersion:1,id:projectId,name:'旧工程',revision:1,
  components:[{id:componentId,name:'旧原图'}],
  versions:[{id:oldId,componentId,mime:'image/png',width:30,height:20,sha256:digest(oldPng),originalFile:oldFile}],
  pages:[{id:pageId,name:'奖励界面',width:30,height:20,groups:[],instances:[
   {id:layerId,type:'image',name:'旧原图.png',componentId,versionId:oldId,width:30,height:20,x:0,y:0,rotation:0},
  ]}],
  visualDrafts:{candidates:[first,branch,unverified],attempts:[],approvals:[],requests:[]},
 },[[oldFile,oldPng],...[first,branch,unverified].map(item=>[item.file,candidatePng])]);
 const firstConnection=await start(),page=await firstConnection.open(projectId,pageId);
 const graphBefore=await firstConnection.graph(projectId,pageId);
 assert.equal(graphBefore.currentOriginalId,oldId);
 assert.equal(graphBefore.nodes.find(node=>node.id===candidateId).parent.nodeId,oldId);
 await replaceOriginal(page,newPng);
 const {currentOriginalId:newId}=await firstConnection.graph(projectId,pageId);
 const undone=await undoRedoSource(page,firstConnection,projectId,pageId,oldId,newId);
 assert.equal(undone.nodes.find(node=>node.id===candidateId).parent.nodeId,oldId);
 await page.click('#save-button');
 await page.idle();
 page.dispose();

 const reopened=await start(),coldPage=await reopened.open(projectId,pageId);
 const graph=await reopened.graph(projectId,pageId);
 assert.notEqual(graph.currentOriginalId,oldId);
 const old=graph.nodes.find(node=>node.id===oldId),current=graph.nodes.find(node=>node.id===graph.currentOriginalId);
 assert.deepEqual([old?.status,current?.status],['历史原图','当前原图']);
 assert.equal(current.parent,null);
 assert.equal(old.parent,null);
 assert.deepEqual(graph.nodes.find(node=>node.id===candidateId).parent,{nodeId:oldId,versionId:oldId,sha256:digest(oldPng)});
 assert.equal(graph.nodes.find(node=>node.id===branchId).parent.nodeId,candidateId);
 assert.equal(graph.nodes.find(node=>node.id===unverifiedId).parent,null);
 assert.equal(graph.adoptedNodeId,null);
 for(const [node,png] of [[old,oldPng],[current,newPng]]){
  await coldPage.click('#image-version-node-'+node.id);
  assert.equal(coldPage.$('#image-version-detail').hidden,false);
  assert.deepEqual(await reopened.image(coldPage.$('#image-version-detail').querySelector('img').src),png);
 }
});

test('重开工程可从第二张原图详情切回上一张，再删除和撤销删除',async t=>{
 const {start}=await fixture(t),connection=await start();
 const {id:projectId,pages:[{id:pageId}]}=await connection.json('/api/projects',{name:'多原图',width:32,height:24});
 const page=await connection.open(projectId,pageId);
 await replaceOriginal(page,solidPng(32,24,30),{first:true});
 const {currentOriginalId:first}=await connection.graph(projectId,pageId);
 await replaceOriginal(page,solidPng(32,24,90));
 const {currentOriginalId:second}=await connection.graph(projectId,pageId);
 page.dispose();
 const cold=await start(),editor=await cold.open(projectId,pageId);
 const card='#image-version-node-'+second;
 await editor.click(card);
 await editor.waitFor(()=>editor.$('#image-version-delete-reason')?.textContent.includes('当前原图'));
 assert.ok(editor.$('#image-version-restore-original'),editor.$('#image-version-delete-reason').textContent);
 await editor.click('#image-version-restore-original');
 await editor.waitFor(()=>editor.$('#image-version-delete')?.disabled===false);
 assert.equal((await cold.graph(projectId,pageId)).currentOriginalId,first);
 await editor.click('#image-version-delete');
 await editor.waitFor(()=>!editor.$(card));
 const [undo,redo]=editor.$('#history-actions').querySelectorAll('button');
 await undo.onclick();
 await editor.waitFor(()=>editor.$(card));
 assert.equal((await cold.graph(projectId,pageId)).currentOriginalId,first);
 await undo.onclick();
 await editor.idle();
 assert.equal((await cold.graph(projectId,pageId)).currentOriginalId,second);
 await redo.onclick();
 await editor.idle();
 await redo.onclick();
 await editor.waitFor(()=>!editor.$(card));
 await editor.click('#save-button');
 await editor.idle();
 editor.dispose();
 const saved=await (await start()).graph(projectId,pageId);
 assert.equal(saved.currentOriginalId,first);
 assert.ok(!saved.nodes.some(node=>node.id===second));
});

test('批量导入的原图切回后保留原有底图尺寸、素材版本和分支，过期操作不能覆盖新图',async t=>{
 const {start}=await fixture(t),connection=await start();
 const {id}=await connection.json('/api/projects',{name:'导入原图',width:64,height:32});
 const base='/api/projects/'+id,png=solidPng(30,50,30),name='战役.png';
 const {batch}=await connection.json(base+'/image-import-batches',{sourceKind:'files',operationId:randomUUID(),
  placement:{mode:'custom',width:19,height:27},entries:[{id:'one',name,relativePath:name,size:png.length}]});
 const {item,project}=await connection.json(base+'/image-import-items',{batchId:batch.id,itemId:'one',base64:png.toString('base64')});
 const {pageId,referenceId}=item,route=base+'/pages/'+pageId+'/image-version-canvas';
 const original=project.pages.find(page=>page.id===pageId).instances[0];
 const version=route+'/nodes/'+referenceId+'/versions/'+referenceId;
 const {layout}=await connection.json(version+'/layers');
 const {node}=await connection.json(version+'/branch',{operationId:randomUUID(),layers:layout.layers});
 const {referenceId:second,project:updated}=await connection.json(base+'/references',{pageId,name:'第二张.png',
  role:'structure',canvasAction:'replace',png:solidPng(35,52,90).toString('base64')});
 const input={nodeId:second,originalId:referenceId,revision:updated.revision};
 await assert.rejects(connection.json(route+'/switch-original',{...input,revision:input.revision-1}),/修订冲突/);
 assert.equal((await connection.graph(id,pageId)).currentOriginalId,second);
 const restored=await connection.json(route+'/switch-original',input);
 assert.equal(restored.versions.length,updated.versions.length);
 assert.deepEqual(restored.pages.find(page=>page.id===pageId).instances,[original]);
 const graph=await connection.graph(id,pageId);
 assert.equal(graph.currentOriginalId,referenceId);
 assert.deepEqual(graph.nodes.find(entry=>entry.id===node.id).parent,node.parent);
 assert.deepEqual(await connection.image(graph.nodes.find(entry=>entry.id===referenceId).preview.url),png);
});

test('首次设置原图可撤销为无当前原图，再恢复同一版本',async t=>{
 const {start}=await fixture(t),connection=await start();
 const {id:projectId,pages:[{id:pageId}]}=await connection.json('/api/projects',{name:'首图撤销',width:32,height:24});
 const page=await connection.open(projectId,pageId),png=solidPng(32,24);
 await replaceOriginal(page,png,{first:true});
 const {currentOriginalId:newId,nodes}=await connection.graph(projectId,pageId);
 assert.deepEqual(await connection.image(nodes.find(node=>node.id===newId).preview.url),png);
 await undoRedoSource(page,connection,projectId,pageId,null,newId);
});

test('首次设置的原图已另存分层分支时，撤销仍清除当前原图并保留分支',async t=>{
 const {start}=await fixture(t),connection=await start();
 const {id:projectId,pages:[{id:pageId}]}=await connection.json('/api/projects',{name:'首图分支撤销',width:32,height:24});
 const page=await connection.open(projectId,pageId);
 await replaceOriginal(page,solidPng(32,24),{first:true});
 const {currentOriginalId:originalId}=await connection.graph(projectId,pageId);
 const route='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+originalId+'/versions/'+originalId;
 const {layout}=await connection.json(route+'/layers');
 const {node:branch}=await connection.json(route+'/branch',{operationId:randomUUID(),layers:layout.layers});
 const undone=await undoRedoSource(page,connection,projectId,pageId,null,originalId);
 assert.deepEqual(undone.nodes.find(node=>node.id===branch.id)?.parent,branch.parent);
});

for(const saveLayers of [false,true])test('另存分层后更换原图并保留采用与来源：'+(saveLayers?'先普通保存':'直接另存'),async t=>{
 const {seed,start}=await fixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),originalId=randomUUID(),adoptedId=randomUUID();
 const reviewedId=randomUUID(),uncertainId=randomUUID();
 const originalPng=solidPng(30,20),adoptedPng=solidPng(30,20,72),uncertainPng=solidPng(30,20,48);
 const reference=(id,name,png,source)=>({id,name,file:'references/'+id+'.png',role:'structure',
  sha256:digest(png),width:30,height:20,source});
 const original=reference(originalId,'已登记原图.png',originalPng,{kind:'page-source',pageId,createdAt:'2025-01-01T00:00:00.000Z'});
 const reviewed=reference(reviewedId,'已采用整图.png',adoptedPng,{kind:'visual-draft',candidateId:adoptedId});
 const uncertain=reference(uncertainId,'来源待核对.png',uncertainPng);
 const adopted={id:adoptedId,pageId,file:'visual-drafts/'+adoptedId+'/original.png',sha256:digest(adoptedPng),
  width:30,height:20,skill:{sourceVersionId:originalId,sourceSha256:digest(originalPng)}};
 await seed({
  schemaVersion:1,id:projectId,name:'已有采用的工程',revision:1,components:[],versions:[],
  pages:[{id:pageId,name:'已有采用的界面',width:30,height:20,groups:[],instances:[]}],
  referencePlanning:{references:[original,reviewed,uncertain],requests:[],versions:[],approvals:[]},
  visualDrafts:{candidates:[adopted],attempts:[],approvals:[],requests:[],
   pageSelections:{[pageId]:{pageId,candidateId:adoptedId,referenceId:reviewedId,confirmedAt:'2025-01-01T01:00:00.000Z'}}},
 },[[original.file,originalPng],[reviewed.file,adoptedPng],[adopted.file,adoptedPng],[uncertain.file,uncertainPng]]);
 const first=await start(),page=await first.open(projectId,pageId);
 const route='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas';
 const version=node=>route+'/nodes/'+node.id+'/versions/'+node.versionId;
 const initial=(await first.graph(projectId,pageId)).nodes.find(node=>node.id===originalId);
 const {layout}=await first.json(version(initial)+'/layers');
 const text={id:randomUUID(),type:'text',name:'标题',content:'独立分层',x:3,y:5,width:20,height:12,rotation:0};
 const originalVersion=saveLayers?(await first.json(version(initial)+'/save',{
  operationId:randomUUID(),layers:[...layout.layers,{...text,content:'普通保存'}],
 })).node:initial;
 const {node:branch}=await first.json(version(originalVersion)+'/branch',{
  operationId:randomUUID(),layers:[...layout.layers,text],
 });
 const newPng=solidPng(36,24);
 await replaceOriginal(page,newPng);
 const live=await first.graph(projectId,pageId);
 assert.notEqual(live.currentOriginalId,originalId);
 assert.equal(live.nodes.find(node=>node.id===live.currentOriginalId).status,'当前原图');
 page.dispose();

 const reopened=await start(),graph=await reopened.graph(projectId,pageId);
 assert.equal(graph.currentOriginalId,live.currentOriginalId);
 assert.equal(graph.adoptedNodeId,adoptedId);
 assert.equal(graph.adoptedVersionId,adoptedId);
 const current=graph.nodes.find(node=>node.id===graph.currentOriginalId);
 assert.equal(current.parent,null);
 assert.deepEqual(await reopened.image(current.preview.url),newPng);
 assert.deepEqual(await reopened.image(initial.preview.url),originalPng);
 const retained=graph.nodes.find(node=>node.id===graph.adoptedNodeId);
 assert.deepEqual(retained.parent,{nodeId:originalId,versionId:originalId,sha256:digest(originalPng)});
 assert.deepEqual(await reopened.image(retained.preview.url),adoptedPng);
 const old=graph.nodes.find(node=>node.id===originalId);
 assert.equal(old.versionId,originalVersion.versionId);
 assert.equal(old.status,saveLayers?'分层稿':'历史原图');
 assert.deepEqual(graph.nodes.find(node=>node.id===branch.id).parent,branch.parent);
 assert.equal(branch.parent.versionId,originalVersion.versionId);
 const branchLayout=await reopened.json(version(branch)+'/layers');
 assert.equal(branchLayout.layout.layers.at(-1).content,'独立分层');
 assert.deepEqual(await reopened.image(branchLayout.assets[0].url),originalPng);
 assert.ok(!graph.nodes.some(node=>node.id===uncertainId));
 const coldPage=await reopened.open(projectId,pageId);
 await coldPage.waitFor(()=>!coldPage.$('#image-version-locate-original').disabled,'重开后可定位原图');
 await coldPage.click('#image-version-locate-original');
 assert.equal(coldPage.$('#image-version-node-'+current.id).getAttribute('aria-pressed'),'true');
 await coldPage.click('#assets-button');
 const unclassified=coldPage.$('#reference-'+uncertainId);
 assert.match(unclassified.querySelector('p').textContent,/来源待核对\.png/);
 assert.deepEqual(await reopened.image(unclassified.querySelector('img').src),uncertainPng);
});
