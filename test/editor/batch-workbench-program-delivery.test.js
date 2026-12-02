import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const load=async (root,path)=>JSON.parse(await readFile(join(root,path),'utf8'));
const selection=({itemId,versionId,reviewDigest,confirmationId})=>({itemId,versionId,reviewDigest,confirmationId});

async function fixture(t,materials=[{name:'官职',original:solidPng(1672,941),businessState:'可领取'}]){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-program-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 const token=(await(await fetch(origin+'/batch-workbench')).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function api(route,input){
  const response=await fetch(origin+route,{method:input===undefined?'GET':'POST',
   headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
   body:input===undefined?undefined:JSON.stringify(input)});
  const value=response.headers.get('content-type').startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 }
 async function ok(route,input){
  const {status,value}=await api(route,input);
  assert.ok(status>=200&&status<300,JSON.stringify({route,status,value}));
  return value;
 }
 const files=[];
 for(const {name,original,businessState} of materials){
  const filePath=join(root,name+'.png');
  await writeFile(filePath,original);
  files.push({filePath,businessState});
 }
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files,workingDirectory:root});
 const prefix='/api/batch-workbench/'+batch.id,layout=prefix+'/layout',delivery=prefix+'/program-delivery';
 const destination=join(root,'delivery');
 await mkdir(destination);
 async function attach(index,layers){
  const {name}=materials[index],itemId=batch.items[index].id;
  let project=await ok('/api/projects',{name,width:1280,height:720});
  const projectRoute='/api/projects/'+project.id,pageId=project.pages[0].id;
  for(const {name,png,content,role,style,...changes} of layers){
   project=png?await ok(projectRoute+'/import',{pageId,name,png:Buffer.from(png).toString('base64')}):
    await ok(projectRoute+'/text',{pageId,name,content,role});
   const {id:instanceId}=project.pages[0].instances.at(-1);
   project=await ok(projectRoute+'/transform',{pageId,instanceId,changes});
   if(style)project=await ok(projectRoute+'/text/'+instanceId,{pageId,style});
  }
  await ok(projectRoute+'/save',{expectedRevision:project.revision});
  const saved=await ok(layout+'/project-pages',{projectId:project.id});
  const attached=await ok(layout+'/attach',{itemId,sourcePageId:pageId,sourceProjectId:project.id,sha256:saved.sha256});
  return attached.pages.find(page=>page.itemId===itemId);
 }
 async function stage(page,previewBytes=view=>solidPng(view.width,view.height)){
  const {itemId,currentVersionId:versionId}=page;
  const review=await ok(`${layout}/${itemId}/versions/${versionId}/adaptation`);
  const previews=[];
  for(const viewport of review.viewports)previews.push(await ok(layout+'/adaptation/preview',{
   itemId,versionId,reviewDigest:review.reviewDigest,viewportId:viewport.id,png:Buffer.from(await previewBytes(viewport)).toString('base64')}));
  return {itemId,versionId,reviewDigest:review.reviewDigest,previews};
 }
 return {root,origin,batch,prefix,layout,delivery,destination,api,ok,attach,stage};
}

test('程序整批交付冻结原始 PNG、文字、画幅换算和三张确认预览，移到其他目录可独立读取',async t=>{
 const f=await fixture(t),png=solidPng(5,4,[230,34,91,255]);
 const page=await f.attach(0,[
  {name:'返回',png,x:25,y:15,width:56,height:50,rotation:12},
  {name:'官阶数值',role:'value',content:'主簿 100',style:{fontFamily:'sans-serif',fontSize:24},x:580,y:320,width:110,height:26}
 ]);
 const proof=await f.stage(page);
 const {pages:[confirmed]}=await f.ok(f.layout+'/adaptation/confirm',{selected:[proof]});
 const review=await f.ok(f.delivery);
 const output=await f.ok(f.delivery,{directory:f.destination,mode:'all',selected:review.pages.map(selection)});
 const moved=join(f.root,'隔离消费者');
 await cp(output.directory,moved,{recursive:true});
 await rm(output.directory,{recursive:true});
 const manifest=await load(moved,'manifest.json');
 assert.equal(manifest.kind,'layerscene-program-delivery');
 assert.deepEqual(manifest.excluded,[]);
 const [delivered]=manifest.pages;
 assert.equal(delivered.status,'confirmed');
 assert.equal(delivered.confirmationId,confirmed.adaptation.confirmationId);
 const layout=await load(moved,delivered.layout.path);
 const local=join(moved,delivered.directory);
 assert.deepEqual(layout.designSize,{width:1280,height:720});
 assert.deepEqual([layout.source.width,layout.source.height],[1672,941]);
 assert.ok(Math.abs(layout.conversion.scale-0.7651434644)<1e-9);
 assert.ok(Math.abs(layout.conversion.offsetX-0.340063762)<1e-9);
 assert.deepEqual(layout.coordinates,{origin:'top-left',unit:'px',rotation:'clockwise-degrees',rotationOrigin:'object-center',order:'back-to-front'});
 const [image,caption]=layout.layers;
 assert.deepEqual([image.x,image.y,image.width,image.height,image.rotation,image.z],[25,15,56,50,12,0]);
 assert.equal(sha(await readFile(join(local,image.asset))),sha(png));
 assert.equal(layout.assets[0].sha256,sha(png));
 assert.deepEqual([caption.z,caption.content,caption.role,caption.style.fontSize],[1,'主簿 100','value',24]);
 assert.equal(layout.fonts[0].fontFamily,'sans-serif');
 const adaptation=await load(moved,delivered.adaptation.path);
 assert.equal(adaptation.id,confirmed.adaptation.confirmationId);
 assert.equal(adaptation.reviewDigest,proof.reviewDigest);
 assert.deepEqual(adaptation.viewports.map(({width,height})=>[width,height]),[[1280,720],[1280,800],[1560,720]]);
 for(const preview of adaptation.previews){
  assert.equal(sha(await readFile(join(local,preview.path))),proof.previews.find(value=>value.viewportId===preview.viewportId).sha256);
 }
 assert.equal(sha(await readFile(join(local,layout.source.path))),layout.source.sha256);
 for(const file of manifest.files)assert.equal(sha(await readFile(join(moved,file.path))),file.sha256);
});

test('显式部分交付区分确认、预览与未纳入，适配定稿另存并保留旧包',async t=>{
 const f=await fixture(t,[
  {name:'官职',original:solidPng(1672,941),businessState:'可领取'},
  {name:'已领取',original:solidPng(1672,941,[151,4,30,255]),businessState:'已领取'},
  {name:'加载',original:solidPng(10,10,[78,4,30,255])}
 ]);
 const layer={name:'返回',png:solidPng(12,12),x:25,y:15,width:56,height:50};
 const main=await f.attach(0,[layer]),variant=await f.attach(1,[layer]);
 await f.ok(f.layout+'/adaptation/confirm',{selected:[await f.stage(main)]});
 const draft=await f.stage(variant);
 const {pages}=await f.ok(f.delivery);
 assert.deepEqual(pages.map(page=>page.status),['confirmed','preview','unavailable']);
 assert.equal((await f.api(f.delivery,{directory:f.destination,mode:'all',selected:pages.slice(0,2).map(selection)})).status,409);
 const items=[selection(pages[0]),{...selection(pages[1]),previews:draft.previews}];
 assert.equal((await f.api(f.delivery,{directory:f.destination,mode:'partial',selected:[items[0],selection(pages[1])]})).status,400);
 const first=await f.ok(f.delivery,{directory:f.destination,mode:'partial',selected:items});
 assert.deepEqual(first.pages.map(page=>page.status),['confirmed','preview']);
 assert.match(first.pages[1].issues.join(' '),/分区适配待确认/);
 assert.deepEqual(first.excluded.map(page=>page.name),['加载.png']);
 const old=await readFile(join(first.directory,'manifest.json'));
 const preview=await load(first.directory,first.pages[1].adaptation.path);
 assert.equal(preview.confirmedAt,null);
 assert.equal(preview.status,'preview');
 assert.equal(preview.previews.length,3);
 await f.ok(f.layout+'/adaptation/confirm',{selected:[draft]});
 assert.equal((await f.api(f.delivery,{directory:f.destination,mode:'partial',selected:items})).status,409);
 const refreshed=await f.ok(f.delivery);
 const second=await f.ok(f.delivery,{directory:f.destination,mode:'partial',selected:refreshed.pages.slice(0,2).map(selection)});
 assert.notEqual(second.directory,first.directory);
 assert.equal(second.pages[1].status,'confirmed');
 assert.deepEqual(await readFile(join(first.directory,'manifest.json')),old);
 assert.deepEqual(await load(first.directory,first.pages[1].adaptation.path),preview);
});
