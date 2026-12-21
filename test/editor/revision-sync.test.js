import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLayeredImageVersions,writeLayeredImageVersionSnapshot} from '../../src/editor/image-version-layered.js';
import {describePageLayout} from '../../src/editor/page-export.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

async function setup(t){
 const root=await mkdtemp(join(tmpdir(),'ls-sync-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root);
 const {id}=await service.create({name:'手修范围',width:120,height:80});
 const {pages:[first],versions:[original]}=await service.importPng(id,{name:'按钮',bytes:solidPng(16,16)});
 const {pages:[,second]}=await service.createPage(id,{name:'奖励',width:150,height:120,operationId:randomUUID()});
 for(const page of [first,second,second]){
  await service.placeImportedVersion(id,{pageId:page.id,versionId:original.id,componentId:original.componentId,operationId:randomUUID()});
 }
 const project=service.current(id),[target,locked]=project.pages[1].instances;
 Object.assign(target,{x:43,y:21,width:13,rotation:39});
 locked.locked=true;
 for(const origin of ['recolor','manual-revision']){
  const version={...original,id:randomUUID(),origin,parentVersionId:original.id};
  version.originalFile='assets/'+version.id+'.png';
  await writeFile(join(service.directory(id),version.originalFile),solidPng(16,16));
  project.versions.push(version);
  project.pages[1].instances.push({...target,id:randomUUID(),versionId:version.id});
 }
 await service.save(id);
 const before=structuredClone(project);
 const input={operationId:randomUUID(),pageId:first.id,instanceId:first.instances[0].id,parentVersionId:original.id,
  parentSha256:original.sha256,fileName:'修订.png',png:solidPng(32,16,55).toString('base64'),expectedRevision:project.revision};
 const preview=await service.layers(id,{...input,action:'inspect-revision'});
 return {id,service,input,preview,before,first,second};
}

test('预览固定本页和跨页实例、图版、来源及目标版本，分别列出锁定、派生色和独立修订',async t=>{
 const {preview,before,input}=await setup(t);
 const {rows,count}=preview.sync;
 assert.equal(count,3);
 assert.deepEqual(rows.map(r=>r.instanceId),before.pages.flatMap(p=>p.instances.map(l=>l.id)));
 assert.deepEqual(rows.map(r=>r.reason),[null,null,null,'已锁定','不同配色','独立手修']);
 assert.equal(rows[2].pageName,'奖励');
 assert.equal(rows[2].boardName,'工程分层');
 assert.equal(rows[2].from,input.parentVersionId);
 assert.ok(rows[2].to&&rows[2].to!==rows[2].from);
 assert.equal(rows[0].current,true);
});

function select({input,preview},indexes){
 return {...input,action:'apply-revision',sync:{token:preview.sync.token,keys:indexes.map(i=>preview.sync.rows[i].key)}};
}

for(const [scope,indexes] of [['本页',[0,1]],['指定界面与实例',[0,2]],['全工程',[0,1,2]]]){
 test(scope+'只保存勾选的引用、保持各实例布局，只提示所选页复验和采用',async t=>{
  const context=await setup(t),{service,id,preview,before,first,second}=context;
  const submitted=select(context,indexes);
  const saved=await service.layers(id,submitted);
  const expected=structuredClone(before.pages);
  for(const index of indexes){
   const layer=expected.flatMap(p=>p.instances)[index];
   delete layer.reuse;
   layer.versionId=preview.sync.rows[index].to;
  }
  assert.deepEqual(saved.pages,expected);
  assert.deepEqual(saved.revisionSync.at(-1).pageIds,indexes.includes(2)?[first.id,second.id]:[first.id]);
  assert.equal(saved.versions.length,before.versions.length+1);
  assert.deepEqual((await service.open(id)).pages,expected);
 });
}

test('预览后页面变化或选中排除项时整次拒绝，保留并发编辑和旧绑定',async t=>{
 const context=await setup(t),{service,id,before,second}=context;
 await assert.rejects(service.layers(id,select(context,[0,3])),{status:409});
 await service.renamePage(id,{pageId:second.id,name:'并发修改'});
 await assert.rejects(service.layers(id,select(context,[0,2])),{status:409});
 const saved=await service.open(id);
 assert.equal(saved.pages[1].name,'并发修改');
 assert.deepEqual(saved.pages.map(p=>p.instances),before.pages.map(p=>p.instances));
 assert.equal(saved.versions.length,before.versions.length);
});

test('保存中断重开后可重传，重复请求复用同一操作，换范围须重新预览',async t=>{
 const context=await setup(t),{service,id,before}=context;
 const submitted=select(context,[0,1,2]),io=service.projectFileIO;
 service.projectFileIO={async writeFile(){throw new Error('中断');}};
 await assert.rejects(service.layers(id,submitted),/中断/);
 service.projectFileIO=io;
 assert.deepEqual(service.current(id),before);
 assert.deepEqual((await service.open(id)).pages,before.pages);
 const saved=await service.layers(id,submitted);
 await service.open(id);
 const repeated=await service.layers(id,submitted);
 assert.equal(repeated.revision,saved.revision);
 assert.deepEqual(repeated.versions,saved.versions);
 assert.equal(repeated.revisionSync.length,1);
 await assert.rejects(service.layers(id,select(context,[0,2])),{status:409});
});

test('跨页同步撤销失败仍保留全部绑定与历史，整次撤销、重做可在关闭重开后继续',async t=>{
 const context=await setup(t),{service,id,before}=context;
 const submitted=select(context,[0,1,2]);
 const saved=await service.layers(id,submitted),io=service.projectFileIO;
 service.projectFileIO={async writeFile(){throw new Error('撤销中断');}};
 await assert.rejects(service.undo(id),/撤销中断/);
 service.projectFileIO=io;
 assert.deepEqual(service.current(id).pages,saved.pages);
 assert.deepEqual((await service.undo(id)).pages,before.pages);
 assert.deepEqual((await service.open(id)).pages,before.pages);
 assert.deepEqual((await service.redo(id)).pages,saved.pages);
 assert.deepEqual((await service.open(id)).pages,saved.pages);
 const undone=await service.undo(id);
 assert.deepEqual(undone.pages,before.pages);
 assert.deepEqual((await service.layers(id,submitted)).pages,before.pages);
 assert.ok(undone.targetVersions[before.pages[0].instances[0].id]>saved.targetVersions[before.pages[0].instances[0].id]);
});

test('仅本页同步、撤销、重做及重开不改变其他页面、原件及已导出目录文件摘要',async t=>{
 const context=await setup(t),{service,id,before,input}=context;
 const snapshot=await service.preparePageExport(id,{pageId:input.pageId,revision:before.revision});
 const exported=await service.finishPageExport(id,{exportId:snapshot.id,png:solidPng(120,80).toString('base64'),fonts:[],includeOriginals:true});
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const read=async()=>Promise.all(exported.files.map(async path=>[path,sha((await service.exportFile(id,exported.id,path)).bytes)]));
 const prior=await read();
 assert.ok(prior.some(([file])=>file==='manifest.json'));
 await service.layers(id,select(context,[0,1]));
 await service.undo(id);
 await service.redo(id);
 const reopened=await service.open(id);
 assert.equal(sha(JSON.stringify(reopened.pages[1])),sha(JSON.stringify(before.pages[1])));
 assert.equal(sha(await service.asset(id,input.parentVersionId)),input.parentSha256);
 assert.deepEqual(await read(),prior);
});

test('工程层与节点同次同步时复核图版快照，外部改写则整次拒绝，重选后可同步并撤销',async t=>{
 const context=await setup(t),{service,id,input}=context;
 const project=service.current(id),page=project.pages[1],instance=page.instances[0];
 const node={id:randomUUID(),versionId:randomUUID(),kind:'layered',name:'奖励分支',layeredSnapshot:true,preview:{width:150,height:120}};
 page.imageVersionCanvas={nodes:[node]};
 const ref={projectId:id,pageId:page.id,nodeId:node.id,versionId:node.versionId};
 const layout=describePageLayout(project,{...page,instances:[instance]});
 await writeLayeredImageVersionSnapshot(service,ref,{layout,assets:[{versionId:instance.versionId,componentId:instance.componentId,bytes:solidPng(16,16)}]});
 const layered=createLayeredImageVersions(service,{});
 service.revisionBoards=layered.revisionBoards;
 await service.save(id);
 const inspect=async()=>{
  const {sync}=await service.layers(id,{...input,action:'inspect-revision'});
  const keys=sync.rows.filter(row=>row.current||row.nodeId===node.id).map(row=>row.key);
  assert.equal(keys.length,2);
  return {...input,action:'apply-revision',sync:{token:sync.token,keys}};
 };
 const submitted=await inspect();
 const file=join(service.directory(id),'image-version-canvas',page.id,node.id,node.versionId,'layout.json');
 const external=JSON.parse(await readFile(file));
 external.layout.layers[0].x=77;
 await writeFile(file,JSON.stringify(external));
 await assert.rejects(service.layers(id,submitted),{status:409});
 assert.equal((await service.open(id)).pages[0].instances[0].versionId,input.parentVersionId);
 const saved=await service.layers(id,await inspect());
 const next=await layered.layers({...ref,versionId:saved.pages[1].imageVersionCanvas.nodes[0].versionId});
 assert.equal(next.layout.layers[0].x,77);
 assert.equal(next.layout.layers[0].versionId,saved.pages[0].instances[0].versionId);
 assert.equal((await service.undo(id)).pages[1].imageVersionCanvas.nodes[0].versionId,node.versionId);
});

for(const step of ['预览后','替换前','撤销时'])test(step+'磁盘被其他窗口修改，保留磁盘内容和当前全部绑定',async t=>{
 const context=await setup(t),{service,id}=context;
 const submitted=select(context,[0,2]);
 if(step==='撤销时')await service.layers(id,submitted);
 const file=join(service.directory(id),'project.json');
 const before=structuredClone(service.current(id));
 const concurrent=JSON.stringify({...before,name:'其他窗口的版本'});
 if(step==='预览后')await writeFile(file,concurrent);
 else service.projectFileIO={async writeFile(...args){await writeFile(...args);await writeFile(file,concurrent);}};
 await assert.rejects(step==='撤销时'?service.undo(id):service.layers(id,submitted),{status:409});
 assert.equal(await readFile(file,'utf8'),concurrent);
 assert.deepEqual(service.current(id),before);
});

test('同步设定的后续制作标准可整次撤销并在重开后重做',async t=>{
 const context=await setup(t),{service,id}=context;
 const saved=await service.layers(id,{...select(context,[0,2]),preferred:true});
 const version=saved.versions.at(-1);
 assert.equal(version.preferredVersion.projectId,id);
 await service.undo(id);
 const read=async()=>(await service.open(id)).versions.find(v=>v.id===version.id).preferredVersion;
 assert.equal(await read(),undefined);
 await service.redo(id);
 assert.deepEqual(await read(),version.preferredVersion);
});
