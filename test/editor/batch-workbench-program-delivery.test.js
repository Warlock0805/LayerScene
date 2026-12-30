import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readdir,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {browserTestOptions,delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';

import {pngSize} from '../../src/editor/png.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const load=async (root,path)=>JSON.parse(await readFile(join(root,path),'utf8'));
const selection=({itemId,versionId,reviewDigest,confirmationId})=>({itemId,versionId,reviewDigest,confirmationId});

async function fixture(t,materials=[{name:'官职',original:solidPng(1672,941),businessState:'可领取'}]){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-program-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 let browser;
 t.after(async()=>{
  if(browser){await browser.close();await delay(150);}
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
 async function attach(index,layers,{group=[],states=[]}={}){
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
  if(group.length){
   const ids=group.map(name=>project.pages[0].instances.find(layer=>layer.name===name).id);
   project=await ok(projectRoute+'/layers',{pageId,ids,action:'group'});
  }
  await ok(projectRoute+'/save',{expectedRevision:project.revision});
  // 外部提供的已保存工程，可带同图各实例的独立状态。
  const filePath=join(root,'projects',project.id,'交付样例.json');
  if(states.length){
   states.forEach((state,index)=>Object.assign(project.pages[0].instances[index],state));
   await writeFile(filePath,JSON.stringify(project));
  }
  const saved=await ok(layout+'/project-pages',states.length?{filePath}:{projectId:project.id});
  const attached=await ok(layout+'/attach',{itemId,sourcePageId:pageId,
   ...(states.length?{filePath}:{sourceProjectId:project.id}),sha256:saved.sha256});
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
 async function adoptVisual(index,bytes){
  const item=batch.items[index],filePath=join(root,`定稿-${index}.png`),resume=prefix+'/resume';
  await writeFile(filePath,bytes);
  const entry=(await ok(resume,{action:'register',kind:'visual',itemId:item.id,filePath})).entries.at(-1);
  const current=await ok(resume,{action:'confirm',entryId:entry.id,sha256:entry.artifact.sha256,
   sourceSha256:entry.original.sha256,evidence:'已对照并采用该状态定稿。'});
  return current.entries.find(value=>value.id===entry.id);
 }
 return {root,origin,batch,prefix,layout,delivery,destination,api,ok,attach,stage,adoptVisual,
  async openBrowser(){return browser=await openIsolatedEdge(t,root);}};
}

test('程序整批交付设计尺寸 PNG、文字、画幅换算和三张确认预览，移到其他目录可独立读取',async t=>{
 const f=await fixture(t),png=solidPng(5,4);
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
 assert.equal(dirname(await realpath(output.directory)),f.destination);
 await rm(output.directory,{recursive:true});
 const manifest=await load(moved,'manifest.json');
 assert.equal(manifest.kind,'layerscene-program-delivery');
 assert.deepEqual(manifest.excluded,[]);
 const [delivered]=manifest.pages;
 const guide=await readFile(join(moved,manifest.guide),'utf8');
 assert.match(guide,/## 组件状态与资源复用/);
 assert.match(guide,/全部使用正常贴图/);
 for(const key of [delivered.versionId,delivered.layout.path,delivered.adaptation.path])assert.ok(guide.includes(key),key);
 assert.equal(delivered.status,'confirmed');
 assert.equal(delivered.name,'官职.png');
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
 const design=await readFile(join(local,image.asset));
 assert.deepEqual(pngSize(design),{width:56,height:50});
 assert.equal(layout.assets[0].sha256,sha(design));
 assert.equal(layout.assets[0].original.sha256,sha(png));
 assert.equal(layout.assets[0].original.path,undefined);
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
 for(const file of manifest.files){
  const bytes=await readFile(join(moved,file.path));
  assert.equal(bytes.length,file.bytes);
  assert.equal(sha(bytes),file.sha256);
 }
});

test('业务条件未知可独立交付，缺少基础 PNG 时报告对应页并保留已交付文件',async t=>{
 const f=await fixture(t),png=solidPng(14,10);
 const page=await f.attach(0,[{name:'背包',png,x:40,y:40,width:14,height:10}],{states:[{presentation:{grayscale:1}}]});
 await f.ok(f.layout+'/adaptation/confirm',{selected:[await f.stage(page)]});
 const {pages}=await f.ok(f.delivery);
 const request={directory:f.destination,mode:'all',selected:pages.map(selection)};
 const first=await f.ok(f.delivery,request);
 assert.match(await readFile(join(first.directory,first.guide),'utf8'),/灰度 1 · 交互 待核对/);
 const original=await readdir(f.destination);
 const path=join(dirname(f.batch.recordPath),'layout-assets',sha(png)+'.png');
 await rename(path,path+'.offline');
 try{
  const response=await f.api(f.delivery,request);
  assert.equal(response.status,409);
  assert.match(response.value.error,/官职.*背包.*缺失/);
  assert.deepEqual(await readdir(f.destination),original);
 }finally{await rename(path+'.offline',path);}
 const retry=await f.ok(f.delivery,request);
 for(const result of [first,retry])for(const file of first.files)
  assert.equal(sha(await readFile(join(result.directory,file.path))),file.sha256);
});

test('同图同名的多个实例按位置标识比较，灰度和交互单独变化都进入替换索引',async t=>{
 const colors=[solidPng(100,90),solidPng(100,91)];
 const f=await fixture(t,colors.map((original,i)=>({name:'签到'+i,original,businessState:i?'已领取':'可领取'})));
 for(const [index,png] of colors.entries())await f.adoptVisual(index,png);
 await f.ok(f.prefix+'/restyle/share',{operationId:randomUUID(),name:'签到',itemIds:f.batch.items.map(i=>i.id),parts:['签到按钮']});
 const proofs=[];
 for(const i of [0,1]){
  const buttons=[20,100,180].map(x=>({name:'签到',png:solidPng(20,20),x,y:10,width:20,height:20}));
  const page=await f.attach(i,buttons,{states:[
   {placementId:'normal'},{placementId:'color',presentation:{grayscale:i}},
   {placementId:'action',controlId:'award',interactable:!i}
  ]});
  proofs.push(await f.stage(page));
 }
 await f.ok(f.layout+'/adaptation/confirm',{selected:proofs});
 const {pages}=await f.ok(f.delivery);
 const result=await f.ok(f.delivery,{directory:f.destination,mode:'all',selected:pages.map(selection)});
 const {families:[{states:[,target]}]}=await load(result.directory,result.stateFamilies.path);
 const {layers,controls}=await load(result.directory,target.layout);
 const placements=pairs=>pairs.map(pair=>layers.find(l=>l.id===pair.layerId).placementId);
 assert.deepEqual(placements(target.delta.shared),['normal']);
 assert.deepEqual(placements(target.delta.replaced),['color','action']);
 assert.equal(controls[0].interactable,false);
});

test('经确认的两种业务状态提供稳定层、替换、增删和各自经审核的界面',async t=>{
 const before=solidPng(1672,941),after=solidPng(1671,941);
 const f=await fixture(t,[{name:'官职',original:before,businessState:'可领取'},
  {name:'已领取',original:after,businessState:'已领取'}]);
 await f.adoptVisual(0,before);
 await f.adoptVisual(1,after);
 const [baseItem,otherItem]=f.batch.items;
 const shared=await f.ok(f.prefix+'/restyle/share',{operationId:randomUUID(),name:'官职',
  itemIds:[baseItem.id,otherItem.id],parts:['共用返回和官阶数值']});
 const back={name:'返回',png:solidPng(12,12),x:25,y:15,width:56,height:50};
 const title={name:'官阶',content:'主簿 100',role:'value',x:530,y:160,width:120,height:50};
 const reward={name:'宝箱',png:solidPng(10,12),x:360,y:310,width:120,height:100};
 const base=await f.attach(0,[back,title,reward,{name:'红点',png:solidPng(7,7),x:475,y:400,width:20,height:20}],{group:['官阶','宝箱']});
 const other=await f.attach(1,[back,title,{...reward,png:solidPng(11,12)},
  {name:'已领标记',png:solidPng(9,8),x:475,y:400,width:20,height:20}],{group:['官阶','宝箱']});
 const baseProof=await f.stage(base),otherProof=await f.stage(other);
 await f.ok(f.layout+'/adaptation/confirm',{selected:[baseProof]});
 const draft=await f.ok(f.delivery);
 const partial=await f.ok(f.delivery,{mode:'partial',directory:f.destination,selected:[
  selection(draft.pages[0]),{...selection(draft.pages[1]),previews:otherProof.previews}
 ]});
 const unapproved=(await load(partial.directory,partial.stateFamilies.path)).families[0];
 assert.equal(unapproved.states[1].status,'preview');
 assert.equal(unapproved.states[1].delta,null);
 await f.ok(f.layout+'/adaptation/confirm',{selected:[otherProof]});
 const review=await f.ok(f.delivery);
 const result=await f.ok(f.delivery,{mode:'all',directory:f.destination,selected:review.pages.map(selection)});
 const family=(await load(result.directory,result.stateFamilies.path)).families[0];
 const [left,right]=family.states;
 assert.equal(family.confirmationId,shared.shares[0].id);
 assert.deepEqual(family.parts,['共用返回和官阶数值']);
 assert.deepEqual([left.businessState,right.businessState],['可领取','已领取']);
 assert.ok(left.confirmationId&&right.confirmationId);
 const leftLayout=await load(result.directory,left.layout),rightLayout=await load(result.directory,right.layout);
 const layer=(layout,id)=>layout.layers.find(layer=>layer.id===id).name;
 assert.equal(leftLayout.groups[0].name,'图层组');
 assert.deepEqual(right.delta.shared.map(({baseLayerId,layerId})=>[layer(leftLayout,baseLayerId),layer(rightLayout,layerId)]),
  [['返回','返回'],['官阶','官阶']]);
 assert.deepEqual(right.delta.replaced.map(({baseLayerId,layerId})=>[layer(leftLayout,baseLayerId),layer(rightLayout,layerId)]),[['宝箱','宝箱']]);
 assert.deepEqual(right.delta.removed.map(id=>layer(leftLayout,id)),['红点']);
 assert.deepEqual(right.delta.added.map(id=>layer(rightLayout,id)),['已领标记']);
 assert.deepEqual(right.delta.order,rightLayout.layers.map(layer=>layer.id));

 const project=await f.ok('/api/projects',{name:'原界面工程',width:1280,height:720}),projectPath='/api/projects/'+project.id;
 const expanded=await f.ok(projectPath+'/pages',{operationId:randomUUID(),name:'另一个界面版本',width:1280,height:720});
 const pageIds=expanded.pages.map(page=>page.id);
 await f.ok(projectPath+'/import',{name:'原始素材 A',pageId:pageIds[0],png:before.toString('base64')});
 await f.ok(projectPath+'/import',{name:'原始素材 B',pageId:pageIds[1],png:after.toString('base64')});
 await f.ok(projectPath+'/save',{});
 const batchId=f.batch.id,attachments=projectPath+'/batch-attachments';
 const preview=await f.ok(attachments+'/preview',{batchId});
 await f.ok(attachments+'/apply',{batchId,previewDigest:preview.previewDigest,
  selections:[{itemId:baseItem.id,pageId:pageIds[0]},{itemId:otherItem.id,pageId:pageIds[1]}]});
 const projectProofs=[];
 for(const [index,page] of [base,other].entries()){
  const pageId=pageIds[index],{itemId,currentVersionId:oldVersionId}=page;
  const {revision}=await f.ok(projectPath+'/open',{});
  const saved=await f.ok(attachments+'/select-layout',{pageId,batchId,itemId,versionId:oldVersionId,revision});
  assert.equal(saved.pages[index].businessState,undefined);
  const route=projectPath+'/pages/'+pageId+'/restoration',{currentVersionId:versionId}=await f.ok(route);
  const review=await f.ok(route+'/versions/'+versionId+'/adaptation'),previews=[];
  for(const view of review.viewports)previews.push(await f.ok(route+'/adaptation/preview',{
   versionId,reviewDigest:review.reviewDigest,viewportId:view.id,png:solidPng(view.width,view.height).toString('base64')}));
  const receipt=await f.ok(route+'/adaptation/confirm',{versionId,reviewDigest:review.reviewDigest,previews});
  const fonts=saved.pages[index].instances.filter(layer=>layer.type==='text').map(({id,style:{fontFamily}})=>({
   instanceId:id,fontFamily,available:true}));
  projectProofs.push({itemId:pageId,versionId,reviewDigest:review.reviewDigest,confirmationId:receipt.id,fonts});
 }
 const plan=await f.ok(projectPath+'/delivery');
 const legacyPartial={directory:f.destination,mode:'partial',planDigest:plan.planDigest,selected:projectProofs};
 assert.ok(plan.pages.every(page=>page.status==='confirmed'&&page.artIssues.length>0));
 assert.equal((await f.api(projectPath+'/delivery',{...legacyPartial,includeProject:true})).status,409);
 assert.equal((await f.api(projectPath+'/delivery',{...legacyPartial,formalOnly:true})).status,409);
 const scope=await f.ok(projectPath+'/delivery/scope',legacyPartial);
 const packageResult=await f.ok(projectPath+'/delivery',legacyPartial);
 assert.equal(packageResult.deliveryId,scope.deliveryId);
 assert.equal(packageResult.formal,false);
 assert.equal(packageResult.shared,undefined);
 assert.equal((await f.ok(projectPath+'/delivery',{...legacyPartial,includeProject:false})).deliveryId,packageResult.deliveryId);
 const delivered=await load(packageResult.program.directory,'manifest.json');
 assert.equal(plan.programGuideVersion,1);
 assert.equal(delivered.programGuideVersion,1);
 const guide=await readFile(join(packageResult.program.directory,delivered.guide),'utf8');
 for(const page of delivered.pages){
  assert.ok(guide.includes(page.layout.path));
  assert.ok(guide.includes(page.versionId));
 }
 const guideFile=join(packageResult.program.directory,delivered.guide);
 await rename(guideFile,guideFile+'.offline');
 try{
  const receipt=await f.ok(projectPath+'/delivery/receipts/'+packageResult.deliveryId);
  assert.equal(receipt.availability,'needs-review');
  assert.match(receipt.issue,/还原说明.md.*缺失/);
 }finally{await rename(guideFile+'.offline',guideFile);}
 const {families:[projectFamily]}=await load(packageResult.program.directory,delivered.stateFamilies.path);
 assert.equal(projectFamily.baseItemId,pageIds[0]);
 assert.deepEqual(projectFamily.states.map(({itemId,businessState})=>[itemId,businessState]),
  [[pageIds[0],'可领取'],[pageIds[1],'已领取']]);
 assert.equal(projectFamily.states[1].delta.shared.length,2);
 assert.equal(projectFamily.states[1].delta.replaced.length,1);
 const copiedLayout=await load(packageResult.program.directory,projectFamily.states[0].layout);
 assert.deepEqual(copiedLayout.layers.map(layer=>layer.name),['返回','官阶','宝箱','红点']);
 const rewardLayer=copiedLayout.layers.find(layer=>layer.name==='宝箱'),marker=copiedLayout.layers.find(layer=>layer.name==='红点');
 assert.ok(marker.x<rewardLayer.x+rewardLayer.width&&marker.y<rewardLayer.y+rewardLayer.height);
 assert.ok(marker.z>rewardLayer.z);
});

test('显式部分交付区分确认、预览与未纳入，适配定稿另存并保留旧包',async t=>{
 const f=await fixture(t,[
  {name:'官职',original:solidPng(1672,941),businessState:'可领取'},
  {name:'已领取',original:solidPng(1671,941),businessState:'已领取'},
  {name:'加载',original:solidPng(10,10)}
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

test('返修改件经联合确认后随新版程序包传递原 PNG 与前驱摘要',async t=>{
 const f=await fixture(t),original=solidPng(12,12),changed=solidPng(14,12);
 const before=await f.attach(0,[{name:'返回',png:original,x:25,y:15,width:56,height:50}]);
 const versionPath=`${f.layout}/${before.itemId}/versions/${before.currentVersionId}`;
 const [layer]=(await f.ok(versionPath)).layout.layers;
 await f.ok(f.layout+'/adaptation/confirm',{selected:[await f.stage(before)]});
 const deliver=async()=>{
  const {pages}=await f.ok(f.delivery);
  return f.ok(f.delivery,{directory:f.destination,mode:'all',selected:pages.map(selection),includeOriginals:true});
 };
 const first=await deliver(),revisionPath=join(f.root,'返回-美术改件.png');
 await writeFile(revisionPath,changed);
 const revisions=f.layout+'/art-revisions';
 const candidate=await f.ok(revisions,{itemId:before.itemId,versionId:before.currentVersionId,instanceId:layer.id,filePath:revisionPath});
 const {pages:[current]}=await f.ok(revisions+'/'+candidate.id+'/adopt',{selected:[{itemId:before.itemId,instanceId:layer.id}]});
 const [draft]=(await f.ok(f.delivery)).pages;
 assert.equal(draft.status,'preview');
 assert.deepEqual(selection(draft.lastConfirmed),selection(first.pages[0]));
 assert.equal((await f.api(f.delivery,{directory:f.destination,mode:'all',selected:[selection(draft)]})).status,409);
 const confirmed=await f.ok(f.delivery,{directory:f.destination,mode:'all',includeOriginals:true,selected:[selection(draft.lastConfirmed)]});
 for(const file of first.files){
  const bytes=await readFile(join(confirmed.directory,file.path));
  assert.equal(sha(bytes),file.sha256);
 }
 await f.ok(f.layout+'/adaptation/confirm',{selected:[await f.stage(current)]});
 assert.equal((await f.api(f.delivery,{directory:f.destination,mode:'all',selected:[selection(draft.lastConfirmed)]})).status,409);
 const second=await deliver(),item=second.pages[0];
 const layout=await load(second.directory,item.layout.path),[asset]=layout.assets;
 assert.deepEqual(await readFile(join(second.directory,item.directory,asset.original.path)),changed);
 assert.deepEqual([asset.provenance.replacesVersionId,asset.provenance.replacesSha256,asset.provenance.source.sha256],
  [layer.versionId,sha(original),sha(changed)]);
 assert.ok(!JSON.stringify(layout).includes(revisionPath));
 const previous=await load(first.directory,first.pages[0].layout.path);
 assert.deepEqual(await readFile(join(first.directory,first.pages[0].directory,previous.assets[0].original.path)),original);
});

test('工作台展示上次确认版，整批按确认版交付，选页可切换为新草稿联调',browserTestOptions,async t=>{
 const f=await fixture(t),b=await f.openBrowser();
 if(!b)return;
 const button={name:'签到',png:solidPng(14,10),x:40,y:40,width:14,height:10};
 const page=await f.attach(0,[button]);
 await f.ok(f.layout+'/adaptation/confirm',{selected:[await f.stage(page)]});
 const draft=await f.attach(0,[{...button,x:180}]);
 await b.call('Page.navigate',{url:f.origin+'/batch-workbench?batchId='+f.batch.id});
 const field=id=>'document.getElementById("batch-program-'+id+'")';
 await b.wait('document.querySelector("#batch-detail")?.hidden===false');
 await b.evaluate(field('delivery')+'.querySelector("summary").click()');
 await b.wait(field('pages')+'.innerText.includes("上次确认版")');
 assert.ok((await b.evaluate(field('pages')+'.innerText')).includes(page.currentVersionId));
 await b.evaluate(field('directory')+'.value='+JSON.stringify(f.destination));
 async function send(){
  await b.wait('!'+field('submit')+'.disabled');
  await b.evaluate(field('submit')+'.click()');
  await b.wait(field('result')+'.querySelector("input")?.value');
  const directory=await b.evaluate(field('result')+'.querySelector("input").value');
  return (await load(directory,'manifest.json')).pages[0];
 }
 assert.equal((await send()).versionId,page.currentVersionId);
 await b.evaluate(`(()=>{const mode=${field('mode')};mode.value="partial";mode.dispatchEvent(new Event("change"));})()`);
 const select=field('pages')+'.querySelector("select")';
 assert.equal(await b.evaluate(select+'?.value'),page.currentVersionId);
 await b.evaluate(`(()=>{const version=${select};version.value="${draft.currentVersionId}";version.dispatchEvent(new Event("change"));
  ${field('pages')}.querySelector("input").click();})()`);
 const sent=await send();
 assert.equal(sent.versionId,draft.currentVersionId);
 assert.equal(sent.status,'preview');
});

const sampleDirectory=process.env.LAYERSCENE_TEST_PROGRAM_SAMPLE;
test('工作台使用官职实图交付正式与预览范围，迁移目录可核对业务状态和三画幅',
 {skip:!sampleDirectory},async t=>{
 const sample=await load(sampleDirectory,'sample.json');
 const sources=await Promise.all(sample.pages.slice(1).map(async page=>({
  name:page.name,original:await readFile(join(sampleDirectory,page.original.copy)),visual:await readFile(join(sampleDirectory,page.art.copy))
 })));
 const f=await fixture(t,sources.map((source,index)=>({...source,businessState:index?'已领取':'可领取'})));
 const browser=await f.openBrowser();
 assert.ok(browser,'本机可运行隔离 Edge');
 const entryIds=[];
 for(const [index,source] of sources.entries())entryIds.push((await f.adoptVisual(index,source.visual)).id);
 await f.ok(f.prefix+'/restyle/share',{operationId:randomUUID(),name:'官职',
  itemIds:f.batch.items.map(item=>item.id),parts:['返回控件','官阶底板与数值','第一行奖励位置']});
 await browser.call('Page.navigate',{url:`${f.origin}/batch-workbench?batchId=${f.batch.id}`});
 await browser.wait("document.querySelector('meta[name=editor-token]')!==null");
 const common=[['返回',[33,20,107,86]],['免费宝箱',[440,353,581,462]],['官阶底板',[754,455,917,474]]];
 const variants=[
  [['免费宝箱提醒',[582,343,621,384]],['视频领取',[1175,386,1377,434]]],
  [['额外宝箱已领取',[1084,354,1264,461]]]
 ];
 const exported=[];
 for(const [index,entryId] of entryIds.entries()){
  const boxes=[...common,...variants[index]];
  const sourceUrl=`${f.prefix}/resume/${entryId}/image`;
  const crops=await browser.evaluate(`(async()=>{
   const image=new Image();image.src=${JSON.stringify(sourceUrl)};await image.decode();
   return ${JSON.stringify(boxes)}.map(([, [x,y,right,bottom]])=>{
    const canvas=document.createElement('canvas');canvas.width=right-x;canvas.height=bottom-y;
    canvas.getContext('2d').drawImage(image,x,y,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
    return canvas.toDataURL().split(',')[1];
   });
  })()`);
  const scale=720/941,offsetX=(1280-1672*scale)/2;
  const layers=boxes.map(([name,[x,y,right,bottom]],i)=>({
   name,png:Buffer.from(crops[i],'base64'),x:offsetX+x*scale,y:y*scale,width:(right-x)*scale,height:(bottom-y)*scale
  }));
  layers.push({name:'官阶数值',role:'value',content:'主簿 100',style:{fontFamily:'sans-serif',fontSize:24,color:'#00ff00'},
   x:580,y:320,width:110,height:26});
  const page=await f.attach(index,layers,{group:['官阶底板','官阶数值']});
  const versionPath=`${f.layout}/${page.itemId}/versions/${page.currentVersionId}`;
  let review=await f.ok(versionPath+'/adaptation');
  review=await f.ok(f.layout+'/adaptation/rules',{itemId:page.itemId,versionId:page.currentVersionId,
   scope:'page',configurationDigest:review.configurationDigest,patch:{safeAreas:{'typical-1':{left:52,top:28,right:0,bottom:0}}}});
  const snapshot=await f.ok(versionPath);
  const assets=layers.filter(layer=>layer.png).map(layer=>({...snapshot.assets.find(asset=>sha(layer.png)===asset.sha256),png:layer.png.toString('base64')}));
  const proofs=await f.stage(page,async viewport=>{
   const png=await browser.evaluate(`(async()=>{
    const {renderPagePreview}=await import('/export-panel.js');
    const {adaptedLayoutSnapshot}=await import('/batch-workbench-adaptation.js');
    return renderPagePreview(adaptedLayoutSnapshot(${JSON.stringify({...snapshot,assets})},${JSON.stringify(viewport)}));
   })()`);
   return Buffer.from(png,'base64');
  });
  exported.push({layers,proofs});
 }
 await f.ok(f.layout+'/adaptation/confirm',{selected:[exported[0].proofs]});
 const click=selector=>browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
 const field=(selector,value)=>browser.evaluate(`(()=>{
  const field=document.querySelector(${JSON.stringify(selector)});
  field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('change',{bubbles:true}));
 })()`);
 await browser.call('Page.navigate',{url:`${f.origin}/batch-workbench?batchId=${f.batch.id}`});
 await browser.wait("document.querySelector('#batch-detail')?.hidden===false");
 await click('#batch-program-delivery summary');
 await browser.wait("document.querySelector('#batch-program-pages')?.textContent.includes('分区适配待确认')");
 assert.equal(await browser.evaluate("document.querySelector('#batch-program-submit').disabled"),true);
 await field('#batch-program-mode','partial');
 for(const {id} of f.batch.items)await click(`input[data-program-select="${id}"]`);
 await field('#batch-program-directory',join(f.root,'没有这个目录'));
 await click('#batch-program-submit');
 const deliveryStatus="document.querySelector('#batch-program-status')";
 const deliveryFailed=`${deliveryStatus}.getAttribute('role')==='alert'`;
 const deliveryPath="document.querySelector('#batch-program-result input')?.value";
 const deliveryReady=`${deliveryPath}.includes('叠境程序交付')`;
 // 两页适配图各有三张 PNG，并行回归时要等待实际写盘结果。
 await browser.wait(deliveryFailed,1000);
 await field('#batch-program-directory',f.destination);
 await click('#batch-program-submit');
 await browser.wait(`${deliveryReady}||${deliveryFailed}`,1000);
 assert.equal(await browser.evaluate(deliveryFailed),false,await browser.evaluate(`${deliveryStatus}.textContent`));
 const firstDir=await browser.evaluate("document.querySelector('#batch-program-result input').value");
 const first=await load(firstDir,'manifest.json');
 assert.deepEqual(first.pages.map(page=>page.status),['confirmed','preview']);
 assert.equal((await load(firstDir,first.stateFamilies.path)).families[0].states[1].delta,null);

 // 部分交付也使用同一画幅合成流程，原确认单可再次核对。
 await f.ok(f.layout+'/adaptation/confirm',{selected:[exported[1].proofs]});
 await field('#batch-program-mode','all');
 await click('#batch-program-refresh');
 await browser.wait("document.querySelector('#batch-program-submit').disabled===false");
 assert.equal(await browser.evaluate("document.querySelector('#batch-program-originals').checked"),false);
 await click('#batch-program-originals');
 await click('#batch-program-submit');
 await browser.wait(`${deliveryStatus}.textContent.includes('程序还原包已生成')||${deliveryFailed}`,1000);
 assert.equal(await browser.evaluate(deliveryFailed),false,await browser.evaluate(`${deliveryStatus}.textContent`));
 const fullDir=await browser.evaluate("document.querySelector('#batch-program-result input').value");
 assert.notEqual(fullDir,firstDir);
 await click('#batch-program-delivery summary');
 assert.equal(await browser.evaluate("document.querySelector('#batch-program-delivery').open"),false);

 const evidenceDirectory=process.env.LAYERSCENE_TEST_PROGRAM_EVIDENCE;
 const relocated=evidenceDirectory?join(evidenceDirectory,'程序正式包'):join(f.root,'隔离消费者','程序正式包');
 await mkdir(dirname(relocated),{recursive:true});
 await cp(fullDir,relocated,{recursive:true,errorOnExist:true,force:false});
 const manifest=await load(relocated,'manifest.json');
 assert.deepEqual(manifest.pages.map(page=>page.status),['confirmed','confirmed']);
 const [family]=(await load(relocated,manifest.stateFamilies.path)).families;
 const inventory=[];
 for(const file of manifest.files)assert.equal(sha(await readFile(join(relocated,file.path))),file.sha256);
 for(const [index,page] of manifest.pages.entries()){
  const local=join(relocated,page.directory),layout=await load(relocated,page.layout.path),adapted=await load(relocated,page.adaptation.path);
  assert.deepEqual(layout.designSize,{width:1280,height:720});
  assert.equal(sha(await readFile(join(local,layout.source.path))),sample.pages[index+1].art.sha256);
  assert.equal(layout.fonts[0].fontFamily,'sans-serif');
  assert.equal(layout.layers.find(layer=>layer.role==='value').content,'主簿 100');
  for(const layer of layout.layers.filter(layer=>layer.type==='image')){
   const bytes=await readFile(join(local,layer.asset));
   assert.deepEqual(pngSize(bytes),{width:layer.width,height:layer.height});
   const asset=layout.assets.find(entry=>entry.path===layer.asset);
   assert.equal(sha(bytes),asset.sha256);
   assert.deepEqual(await readFile(join(local,asset.original.path)),exported[index].layers.find(source=>source.name===layer.name).png);
  }
  const previews=[];
  for(const preview of adapted.previews){
   const bytes=await readFile(join(local,preview.path));
   const proof=exported[index].proofs.previews.find(value=>value.viewportId===preview.viewportId);
   assert.equal(sha(bytes),proof.sha256);
   previews.push([preview.width,preview.height,preview.sha256]);
  }
  assert.deepEqual(previews.map(([width,height])=>[width,height]),[[1280,720],[1280,800],[1560,720]]);
  inventory.push({name:page.name,source:layout.source,assetCount:layout.assets.length,previews,confirmationId:page.confirmationId});
 }
 const state=family.states[1],layouts=await Promise.all(family.states.map(state=>load(relocated,state.layout)));
 const name=(index,id)=>layouts[index].layers.find(layer=>layer.id===id).name;
 assert.ok(state.delta.shared.some(layer=>name(1,layer.layerId)==='官阶数值'));
 assert.ok(state.delta.replaced.some(layer=>name(1,layer.layerId)==='免费宝箱'));
 assert.deepEqual(state.delta.removed.map(id=>name(0,id)),['免费宝箱提醒','视频领取']);
 assert.deepEqual(state.delta.added.map(id=>name(1,id)),['额外宝箱已领取']);
 assert.deepEqual(await load(firstDir,'manifest.json'),first);
 if(evidenceDirectory){
  await cp(firstDir,join(evidenceDirectory,'程序部分包'),{recursive:true,errorOnExist:true,force:false});
  await writeFile(join(evidenceDirectory,'核验.json'),JSON.stringify({inventory,partial:first.pages.map(({name,status,issues})=>({name,status,issues})),
   family:{name:family.name,parts:family.parts,shared:state.delta.shared.map(layer=>name(1,layer.layerId)),
    replaced:state.delta.replaced.map(layer=>name(1,layer.layerId)),removed:state.delta.removed.map(id=>name(0,id)),
    added:state.delta.added.map(id=>name(1,id))}},null,2));
 }
});
