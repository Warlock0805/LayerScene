import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile,realpath,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deflateSync,crc32} from 'node:zlib';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function png(width,height,depth,color,pixels,extra=[]){
 const chunk=(type,data)=>{
  const payload=Buffer.concat([Buffer.from(type),data]),result=Buffer.alloc(data.length+12);
  result.writeUInt32BE(data.length);
  payload.copy(result,4);
  result.writeUInt32BE(crc32(payload),result.length-4);
  return result;
 };
 const header=Buffer.alloc(13);
 header.writeUInt32BE(width);
 header.writeUInt32BE(height,4);
 header[8]=depth;
 header[9]=color;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
  ...extra.map(([type,data])=>chunk(type,Buffer.from(data))),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
function rgbaPng(width,height,area){
 const stride=1+width*4,pixels=Buffer.alloc(stride*height);
 const [left,top,right,bottom]=area;
 for(let y=top;y<bottom;y++)for(let x=left;x<right;x++)
  pixels.set([180,60,20,128],y*stride+1+x*4);
 return png(width,height,8,6,pixels);
}

async function fixture(t,{original=rgbaPng(12,8,[1,2,11,7])}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-art-revision-'))),projects=join(root,'projects');
 const service=new ProjectService(projects);
 let server,origin,token;
 async function start(){
  ({server,origin}=await startTestServer(()=>createEditorServer({root:projects})));
  token=(await(await fetch(origin+'/batch-workbench')).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 }
 async function stop(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 await start();
 t.after(async()=>{await stop();await rm(root,{recursive:true,force:true,maxRetries:5});});
 async function call(path,input){
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},
   body:input===undefined?undefined:JSON.stringify(input)});
  return {status:response.status,value:response.headers.get('content-type')?.startsWith('image/')?
   Buffer.from(await response.arrayBuffer()):await response.json()};
 }
 async function ok(path,input){
  const result=await call(path,input);
  assert.equal(result.status,200,JSON.stringify(result.value));
  return result.value;
 }
 const replacement=rgbaPng(16,8,[3,1,14,6]);
 const paths=['设置确认.png','关闭设置.png','美术改件.png'].map(name=>join(root,name));
 await Promise.all(paths.map((path,index)=>writeFile(path,index===2?replacement:index===1?rgbaPng(16,8,[2,1,14,6]):original)));
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:root,
  files:paths.slice(0,2).map(filePath=>({filePath}))});
 const project=await service.create({name:'共享组件的原工程',width:320,height:180}),originalPage=project.pages[0].id;
 const sourceRoute='/api/projects/'+project.id;
 await ok(sourceRoute+'/open',{});
 const imported=await ok(sourceRoute+'/import',{pageId:originalPage,name:'保存按钮.png',png:original.toString('base64')});
 const image=imported.pages[0].instances[0];
 const secondSource=await ok(sourceRoute+'/pages',{operationId:randomUUID(),name:'关闭设置',width:320,height:180}).then(value=>value.pages.at(-1).id);
 await ok(sourceRoute+'/place-imported-version',{operationId:randomUUID(),componentId:image.componentId,versionId:image.versionId,pageId:originalPage});
 await ok(sourceRoute+'/place-imported-version',{operationId:randomUUID(),componentId:image.componentId,versionId:image.versionId,pageId:secondSource});
 let edited=await ok(sourceRoute+'/transform',{instanceId:image.id,pageId:originalPage,changes:{x:25,y:41,width:87,height:29,rotation:12}});
 for(const [role,content] of [['ordinary','保存设置'],['value','7']]){
  edited=await ok(sourceRoute+'/text',{pageId:originalPage,name:content,content,role});
  const text=edited.pages[0].instances.at(-1);
  edited=await ok(sourceRoute+'/transform',{instanceId:text.id,pageId:originalPage,changes:{x:33,y:48}});
 }
 await ok(sourceRoute+'/save',{expectedRevision:edited.revision});
 const layout='/api/batch-workbench/'+batch.id+'/layout',art=layout+'/art-revisions';
 const proof=await ok(layout+'/project-pages',{projectId:project.id});
 for(const [index,sourcePageId] of [originalPage,secondSource].entries())
  await ok(layout+'/attach',{itemId:batch.items[index].id,sourcePageId,sourceProjectId:project.id,sha256:proof.sha256});
 const {pages}=await ok(layout);
 await ok(layout+'/confirm',{selected:pages.map(({itemId,currentVersionId:versionId})=>({itemId,versionId}))});
 const snapshot=(page,versionId=page.currentVersionId)=>ok(layout+'/'+page.itemId+'/versions/'+versionId);
 const originalProjectPath=join(projects,project.id,'project.json');
 return {root,batch,layout,art,original,replacement,revisionPath:paths[2],image,pages,snapshot,ok,call,originalProjectPath,get origin(){return origin;},
  async restart(){await stop();await start();}};
}

test('外部 PNG 先对照共享实例及变化，再将所选实例保存成可确认的新版',async t=>{
 const f=await fixture(t),[page,other]=f.pages,before=await f.snapshot(page),otherBefore=await f.snapshot(other);
 const originalProject=await readFile(f.originalProjectPath);
 const candidate=await f.ok(f.art,{itemId:page.itemId,versionId:page.currentVersionId,instanceId:f.image.id,filePath:f.revisionPath});
 assert.equal(candidate.source.sha256,sha(f.replacement));
 assert.equal(candidate.source.path,f.revisionPath);
 assert.deepEqual(await f.ok(candidate.imageUrl),f.replacement);
 assert.deepEqual(candidate.references.map(({itemId,instanceId})=>[itemId,instanceId]),[
  ...before.layout.layers.filter(layer=>layer.type==='image').map(layer=>[page.itemId,layer.id]),
  ...otherBefore.layout.layers.map(layer=>[other.itemId,layer.id])
 ]);
 const choice=candidate.references[0],comparison=candidate.comparisons[0];
 assert.equal(choice.versionId,f.image.versionId);
 assert.deepEqual(await f.ok(comparison.imageUrl),f.original);
 assert.deepEqual(comparison.warnings.map(({kind})=>kind),['aspect-ratio','alpha-bounds']);
 assert.deepEqual(comparison.before.alphaBounds,[1,2,11,7]);
 assert.deepEqual(comparison.after.alphaBounds,[3,1,14,6]);
 assert.match(comparison.warnings[0].message,/12 × 8.*16 × 8/);
 assert.match(comparison.warnings[1].message,/1, 2.*11, 7.*3, 1.*14, 6/);
 assert.equal((await f.ok(f.layout)).pages[0].currentVersionId,page.currentVersionId);
 await writeFile(f.revisionPath,f.original);
 const selected=[{itemId:choice.itemId,instanceId:choice.instanceId}],adopt=f.art+'/'+candidate.id+'/adopt';
 const changed=await f.ok(adopt,{selected});
 assert.deepEqual(await f.ok(adopt,{selected}),changed);
 const saved=changed.pages[0];
 assert.equal(saved.confirmedVersionId,page.currentVersionId);
 assert.notEqual(saved.currentVersionId,page.currentVersionId);
 assert.equal(changed.pages[1].currentVersionId,other.currentVersionId);
 const after=await f.snapshot(saved),current=after.layout.layers[0];
 const withoutAsset=({versionId,version,...layer})=>layer;
 assert.deepEqual(withoutAsset(current),withoutAsset(before.layout.layers[0]));
 assert.deepEqual(after.layout.layers.slice(1),before.layout.layers.slice(1));
 assert.deepEqual(after.layout.groups,before.layout.groups);
 assert.equal(current.version.artRevision.replacesVersionId,f.image.versionId);
 assert.deepEqual(current.version.artRevision.source,candidate.source);
 assert.deepEqual(await f.ok(after.assets.find(asset=>asset.versionId===current.versionId).url),f.replacement);
 assert.deepEqual(await f.ok(after.assets.find(asset=>asset.versionId===f.image.versionId).url),f.original);
 assert.deepEqual(await f.snapshot(other),otherBefore);
 assert.deepEqual(await f.snapshot(page),before);
 const confirmed=await f.ok(f.layout+'/confirm',{selected:[{itemId:page.itemId,versionId:saved.currentVersionId}]});
 assert.equal(confirmed.pages[0].confirmedVersionId,saved.currentVersionId);
 await f.restart();
 assert.deepEqual(await f.snapshot(saved),after);
 assert.deepEqual(await readFile(f.originalProjectPath),originalProject);
 const projectRoute='/api/projects/'+saved.projectId;
 await f.ok(projectRoute+'/open',{});
 const [ordinary,value]=after.layout.layers.filter(layer=>layer.type==='text');
 await f.ok(projectRoute+'/text/'+ordinary.id,{pageId:saved.pageId,content:'保存全部设置'});
 const edited=await f.ok(projectRoute+'/text/'+value.id,{pageId:saved.pageId,content:'13',style:{fontSize:28}});
 const live=await f.ok(f.layout+'/save',{itemId:saved.itemId,projectId:saved.projectId,pageId:saved.pageId,revision:edited.revision});
 const editedSnapshot=await f.snapshot(live.pages[0]);
 assert.deepEqual(editedSnapshot.layout.layers.filter(layer=>layer.type==='text').map(layer=>[layer.role,layer.content]),
  [['ordinary','保存全部设置'],['value','13']]);
 assert.equal(editedSnapshot.layout.layers[0].versionId,current.versionId);
 assert.equal(live.pages[0].confirmedVersionId,saved.currentVersionId);
});

test('对照后有未保存布局或版本变化时保留编辑，重新核对后可跨页采用',async t=>{
 const f=await fixture(t),[first,second]=f.pages;
 const inspect=()=>f.ok(f.art,{itemId:first.itemId,versionId:first.currentVersionId,instanceId:f.image.id,filePath:f.revisionPath});
 const compared=await inspect();
 const selection=candidate=>candidate.references.filter((reference,index)=>index===0||reference.itemId===second.itemId)
  .map(({itemId,instanceId})=>({itemId,instanceId}));
 const adopt=candidate=>f.art+'/'+candidate.id+'/adopt';
 const other=selection(compared)[1],projectRoute='/api/projects/'+second.projectId;
 await f.ok(projectRoute+'/open',{});
 const edited=await f.ok(projectRoute+'/transform',{instanceId:other.instanceId,pageId:second.pageId,changes:{x:118,y:57}});
 const conflict=await f.call(adopt(compared),{selected:selection(compared)});
 assert.equal(conflict.status,409);
 assert.match(conflict.value.error,/已有改动/);
 assert.deepEqual((await f.ok(f.layout)).pages.map(page=>page.currentVersionId),f.pages.map(page=>page.currentVersionId));
 const saved=await f.ok(f.layout+'/save',{itemId:second.itemId,projectId:second.projectId,pageId:second.pageId,revision:edited.revision});
 assert.equal((await f.call(adopt(compared),{selected:selection(compared)})).status,409);
 await f.ok(projectRoute+'/library',{action:'rename',componentId:f.image.componentId,displayName:'保存按钮 · 共用'});
 const current=await inspect(),changed=await f.ok(adopt(current),{selected:selection(current)});
 assert.notEqual(changed.pages[0].currentVersionId,first.currentVersionId);
 assert.notEqual(changed.pages[1].currentVersionId,saved.pages[1].currentVersionId);
 const secondImage=(await f.snapshot(changed.pages[1])).layout.layers[0];
 assert.deepEqual([secondImage.x,secondImage.y,secondImage.version.artRevision.source.sha256],[118,57,sha(f.replacement)]);
});

test('外部 PNG 核对调色板透明度并拒绝完全透明的改件',async t=>{
 const f=await fixture(t),[page]=f.pages;
 const selection={itemId:page.itemId,versionId:page.currentVersionId,instanceId:f.image.id,fileName:'调色板.png'};
 const indexed=png(8,3,1,3,Buffer.from([0,0,0,0x3c,0,0]),[['PLTE',[0,0,0,220,60,30]],['tRNS',[0,160]]]);
 const candidate=await f.ok(f.art,{...selection,png:indexed.toString('base64')});
 assert.deepEqual(candidate.source.alphaBounds,[2,1,6,2]);
 const empty=rgbaPng(8,3,[0,0,0,0]);
 const invalid=await f.call(f.art,{...selection,png:empty.toString('base64')});
 assert.equal(invalid.status,400);
 assert.match(invalid.value.error,/完全透明/);
 assert.equal((await f.ok(f.layout)).pages[0].currentVersionId,page.currentVersionId);
});


const realSource=process.env.LAYERSCENE_TEST_ART_SOURCE;
test('真实 PNG 从工作台本机选择、对照并保存所勾选的实例', {skip:!realSource}, async t=>{
 const original=await readFile(realSource);
 assert.equal(sha(original),'8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77');
 const f=await fixture(t,{original}),[current,other]=f.pages,before=await f.snapshot(current);
 const browser=await openIsolatedEdge(t,f.root);
 if(!browser)return;
 try{
  const url=f.origin+'/batch-workbench?batchId='+f.batch.id+'&restoreItem='+current.itemId+'#batch-layout';
  await browser.call('Page.navigate',{url});
  await browser.wait("document.querySelector('#batch-layout-image')?.naturalWidth===320");
  const originalPreview=await browser.evaluate("document.querySelector('#batch-layout-image').src");
  const base64=await browser.evaluate(`(async()=>{
   const png=new Image();
   png.src=${JSON.stringify(before.assets[0].url)};
   await png.decode();
   const canvas=document.createElement('canvas');
   canvas.width=png.width+60;canvas.height=png.height+50;
   const context=canvas.getContext('2d');
   context.filter='hue-rotate(35deg)';
   context.drawImage(png,30,25);
   return canvas.toDataURL('image/png').split(',')[1];
  })()`);
  const replacement=Buffer.from(base64,'base64');
  assert.notEqual(sha(replacement),sha(original));
  await writeFile(f.revisionPath,replacement);
  await browser.wait("document.querySelector('#batch-art-revision')");
  await browser.evaluate("document.querySelector('#batch-art-revision summary').click()");
  await browser.evaluate(`document.querySelector('#batch-art-revision-component').value=${JSON.stringify(f.image.id)}`);
  const {root}=await browser.call('DOM.getDocument');
  const {nodeId}=await browser.call('DOM.querySelector',{nodeId:root.nodeId,selector:'#batch-art-revision-file'});
  await browser.call('DOM.setFileInputFiles',{nodeId,files:[f.revisionPath]});
  await browser.evaluate("document.querySelector('#batch-art-revision-inspect').click()");
  await browser.wait("document.querySelectorAll('#batch-art-revision img').length===2&&[...document.querySelectorAll('#batch-art-revision img')].every(image=>image.naturalWidth>0)");
  assert.deepEqual(await browser.evaluate("[...document.querySelectorAll('#batch-art-revision img')].map(img=>img.naturalWidth)"),[2164,2224]);
  assert.match(await browser.evaluate("document.querySelector('#batch-art-revision').innerText"),/关闭设置[\s\S]*[a-f0-9]{8}-/);
  assert.match(await browser.evaluate("document.querySelector('#batch-art-revision').innerText"),/PNG 比例变化[\s\S]*可见像素边界变化/);
  assert.equal(await browser.evaluate("document.querySelector('#batch-art-revision-adopt').disabled"),true);
  await browser.evaluate(`document.querySelector('#batch-art-revision input[data-instance-id="${f.image.id}"]').click()`);
  await browser.evaluate("document.querySelector('#batch-art-revision-adopt').click()");
  await browser.wait("document.querySelector('#batch-layout-status')?.textContent.includes('已保存')&&document.querySelector('#batch-layout-image')?.naturalWidth===320");
  assert.notEqual(await browser.evaluate("document.querySelector('#batch-layout-image').src"),originalPreview);
  const saved=(await f.ok(f.layout)).pages;
  assert.notEqual(saved[0].currentVersionId,current.currentVersionId);
  assert.equal(saved[1].currentVersionId,other.currentVersionId);
  const changed=await f.snapshot(saved[0]),versionId=changed.layout.layers[0].versionId;
  assert.deepEqual(await f.ok(changed.assets.find(asset=>asset.versionId===versionId).url),replacement);
  assert.equal(changed.layout.layers[0].version.artRevision.source.name,'美术改件.png');
  await browser.evaluate(`(()=>{
   const versions=document.querySelector('#batch-layout-version');
   versions.value=${JSON.stringify(current.currentVersionId)};
   versions.dispatchEvent(new Event('change'));
  })()`);
  await browser.wait("document.querySelector('#batch-layout-image')?.naturalWidth===320");
  const oldPreview=await browser.evaluate("document.querySelector('#batch-layout-image').src");
  assert.equal(oldPreview,originalPreview);
  await browser.evaluate(`(()=>{
   const versions=document.querySelector('#batch-layout-version');
   versions.value=${JSON.stringify(saved[0].currentVersionId)};
   versions.dispatchEvent(new Event('change'));
   document.querySelector('#batch-layout-edit').click();
  })()`);
  await browser.wait("document.querySelector('#batch-layout-return')?.hidden===false");
  await browser.evaluate("document.querySelector('#batch-layout-return').click()");
  await browser.wait("location.hash==='#batch-layout'&&document.querySelector('#batch-layout-version')?.value==="+JSON.stringify(saved[0].currentVersionId));
  assert.equal(sha(await readFile(realSource)),sha(original));
 }finally{
  await browser.close();
  await delay(500);
 }
});
