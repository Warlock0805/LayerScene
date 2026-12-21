import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
import {ProjectService} from '../../src/editor/project-service.js';
import {deriveColorVariants} from '../../src/editor/color-variants.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {pngSize,samplePng,encodeRgbaPng} from '../../src/editor/png.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const width=24,height=16;
const targets=['#D44952','#37A565','#9753C6'];
function pixel(x,y){
 if(!x||!y)return [20,40,160,0];
 if(y>=14||x>=22)return [15,60,200,125];
 if(x<3||x>=20||y<3||y>=12)return [231,180,46,255];
 if(x===8&&y===5)return [250,250,250,255];
 if(x>=11&&x<=13&&y>=5&&y<=7)return [55,212,176,255];
 return y<=4?[96,166,250,255]:y>=10?[18,51,122,255]:[44,109,214,255];
}
function fixturePng(at=pixel){
 const chunk=(name,data)=>{
  const bytes=Buffer.alloc(data.length+12);
  bytes.writeUInt32BE(data.length);bytes.write(name,4);data.copy(bytes,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);return bytes;
 };
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 const rows=[];
 for(let y=0;y<height;y++){rows.push(0);for(let x=0;x<width;x++)rows.push(...at(x,y));}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}

async function setup(t,prepare=()=>{}){
 const root=await mkdtemp(join(tmpdir(),'ls-color-')),service=new ProjectService(root),calls=[];
 const {id}=await service.create({name:'金边按钮',width:480,height:320});
 await service.importPng(id,{name:'领奖按钮',bytes:fixturePng()});
 const project=service.current(id),pageId=project.pages[0].id,base=project.versions[0],{componentId}=base;
 base.canvasDelivery={pageId,revisionId:randomUUID(),requestId:randomUUID(),artifactId:randomUUID(),sha256:base.sha256,
  row:{id:'C01',name:'领奖按钮',englishName:'RewardButton',description:'蓝底金边，宝石装饰',outputType:'透明PNG'}};
 await prepare({project,base,service,id,pageId,componentId});
 await service.save(id);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{transport:{async submit(e){calls.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:150});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const api=origin+'/api/projects/'+id;
 const post=async(action,body)=>{
  const response=await fetch(api+'/'+action,{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(body)});
  const value=await response.json();assert.equal(response.status,200,JSON.stringify(value.error??value.message));return value;
 };
 const derive=items=>post('color-variants',{pageId,expectedRevision:service.current(id).revision,items:items.map(item=>({componentId,difference:'color',...item}))});
 const asset=async versionId=>Buffer.from(await(await fetch(api+'/assets/'+versionId,{headers:{'x-layerscene-token':token}})).arrayBuffer());
 return {root,origin,service,id,pageId,base,componentId,calls,derive,post,asset};
}

test('从组件库的合格正常版直接派生三色，母版原件、金边、宝石、高光、阴影及全部 Alpha 保持',async t=>{
 const {derive,base,asset,calls}=await setup(t);
 const {results,project}=await derive(targets.map(target=>({target})));
 assert.equal(results.length,3);assert.equal(project.versions.length,4);
 for(const [index,{versionId}] of results.entries()){
  const version=project.versions.find(v=>v.id===versionId);
  assert.equal(version.origin,'recolor');assert.equal(version.reviewStatus,'pending');
  assert.equal(version.parentVersionId,base.id);assert.equal(version.generation,undefined);
  const bytes=await asset(versionId);
  assert.deepEqual(pngSize(bytes),{width,height});
  const rgba=samplePng(bytes,width,height),read=(x,y)=>[...rgba.subarray((y*width+x)*4,(y*width+x)*4+4)];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const source=pixel(x,y),actual=read(x,y);
   assert.equal(actual[3],source[3]);
   if(x<3||x>=20||y<3||y>=12||x===8&&y===5||x>=11&&x<=13&&y>=5&&y<=7)assert.deepEqual(actual,source);
   // 中间色每个像素精确匹配 sRGB 目标，故 ΔE00 中位数为 0。
   else if(y>=5&&y<=9)assert.deepEqual(actual,[...Buffer.from(targets[index].slice(1),'hex'),255]);
  }
  const light=y=>read(6,y).slice(0,3).reduce((sum,n)=>sum+n,0);
  assert.ok(light(4)>light(6)&&light(6)>light(10));
 }
 assert.deepEqual(await asset(base.id),fixturePng());
 assert.equal(project.componentGeneration?.tasks.length??0,0);assert.deepEqual(calls,[]);
});

test('指定保护区优先，重开和恢复保留配方、蒙版与原件，同一配方只创建一个版本',async t=>{
 const {root,id,base,service,derive,post,asset}=await setup(t);
 const protect=[{x:5,y:5,width:2,height:2}],item={target:targets[0],protect};
 const first=await derive([item,item]);
 assert.equal(first.results[0].versionId,first.results[1].versionId);
 const {versionId}=first.results[0];
 const reopened=await service.open(id);
 const {recipe}=reopened.versions.find(v=>v.id===versionId);
 assert.equal(recipe.baseVersionId,base.id);assert.equal(recipe.baseSha256,sha(fixturePng()));
 assert.equal(recipe.algorithmVersion,'recolor-v1');assert.equal(recipe.colorSpace,'OKLCH');
 assert.equal(recipe.gamut,'sRGB');assert.equal(recipe.regions[0].target,item.target);
 assert.deepEqual(recipe.protect,protect);assert.match(recipe.recipeDigest,/^[0-9a-f]{64}$/);
 const file=join(service.directory(id),recipe.maskFile);
 const mask=await readFile(file),pixels=samplePng(await asset(versionId),width,height),weights=samplePng(mask,width,height);
 assert.equal(sha(mask),recipe.maskSha256);assert.deepEqual(pngSize(mask),{width,height});
 let area=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4;
  if(x>=5&&x<=6&&y>=5&&y<=6)assert.deepEqual([...weights.subarray(i,i+2)],[0,255]);
  if(!weights[i])assert.deepEqual([...pixels.subarray(i,i+4)],pixel(x,y));else area++;
 }
 assert.equal(area,139);
 const replay=await derive([item]);assert.equal(replay.results[0].versionId,versionId);
 assert.equal(replay.project.revision,reopened.revision);assert.equal(replay.project.versions.length,2);
 assert.deepEqual(samplePng(await asset(versionId),width,height),pixels);
 const archive=await post('backup',{}),copy=new ProjectService(join(root,'restored'));
 const {project}=await copy.importProject({archive});
 assert.deepEqual(project.versions[1].recipe,recipe);
 assert.deepEqual(await readFile(join(copy.directory(project.id),recipe.maskFile)),mask);
 assert.deepEqual(await copy.asset(project.id,base.id),fixturePng());
 assert.ok(reopened.requiredFeatures.includes('recolor-v1'));
 const backup=JSON.parse(await readFile(join(service.directory(id),reopened.colorVariantBackup),'utf8'));
 assert.equal(JSON.parse(Buffer.from(backup.files.find(f=>f.path==='project.json').base64,'base64')).versions.length,1);
});

test('同款按适用手修标准、已采用合格版、其他合格版依次选源，同级按稳定标识排序',async t=>{
 for(const priority of ['standard','adopted','qualified']){
  const wanted='80000000-0000-4000-8000-000000000001';
  const {derive}=await setup(t,async({project,base,service,id,componentId,pageId})=>{
   const standard={projectId:id,componentId,styleVersionId:'harbour',purpose:'RewardButton'};
   project.projectStyles={default:{id:'harbour'},overrides:{}};
   project.instanceEditing={candidates:[],operations:[],requests:[]};
   const add=async(key,kind,changes={})=>{
    const versionId=key+'0000000-0000-4000-8000-000000000001';
    const manual=kind==='standard';
    const metadata=manual?{canvasDelivery:undefined,origin:'manual-revision',protected:true,reviewStatus:'pending',
     parentVersionId:base.id,artRevision:{componentDefinition:base.canvasDelivery.row},preferredVersion:standard}:{};
    const next={...base,...metadata,id:versionId,originalFile:'assets/'+versionId+'.png',...changes};
    if(kind==='adopted')project.instanceEditing.candidates.push({versionId,status:'adopted',pageId,adoptedAt:new Date().toISOString()});
    project.versions.push(next);
    await writeFile(join(service.directory(id),next.originalFile),fixturePng());
   };
   await add(1,'standard',{preferredVersion:{...standard,projectId:randomUUID()}});
   await add(2,'standard',{preferredVersion:{...standard,purpose:'Close'}});
   await add(3,'standard',{preferredVersion:{...standard,styleVersionId:'forest'}});
   await add(4,'standard',{preferredVersion:{...standard,color:'#267BC3'}});
   await add(5,'adopted',{presentation:{grayscale:1}});
   await add(6,'adopted',{styleVersionId:'forest'});
   await add(7,'qualified',{reviewStatus:'pending'});
   if(priority!=='qualified')await add(0,'qualified');
   await add(9,priority);
   await add(8,priority);
   if(priority==='standard')await add('a','adopted');
   delete base.canvasDelivery;
  });
  const {results,project}=await derive([{target:targets[0]}]);
  assert.equal(project.versions.find(v=>v.id===results[0].versionId)?.parentVersionId,wanted,priority);
 }
});

test('结构、材质、遮挡、色域、灰态和分区异常单独待核对，其他组继续且预算未变',async t=>{
 const {derive,calls,componentId,base}=await setup(t,async({project,base,service,id})=>{
  for(const key of ['gray','uncertain','unverified']){
   const versionId=randomUUID(),originalFile='assets/'+versionId+'.png';
   const bytes=fixturePng((x,y)=>key==='gray'?[145,145,145,255]:x<12?[0,0,190,255]:[0,195,0,255]);
   project.components.push({id:key,name:key});
   project.versions.push({...base,id:versionId,componentId:key,originalFile,sha256:sha(bytes),
    canvasDelivery:key==='unverified'?undefined:{...base.canvasDelivery,sha256:sha(bytes)}});
   await writeFile(join(service.directory(id),originalFile),bytes);
  }
 });
 const issues=[{difference:'structure'},{difference:'material'},{occluded:true},{target:'color(display-p3 1 0 0)'},
  {componentId:'gray'},{componentId:'uncertain'},{componentId:'unverified'},{purpose:'Close'},{sourceColor:'#00AA00'}];
 const {results,project,groups}=await derive([...issues.map(issue=>({target:targets[0],...issue})),
  {target:targets[1]},{componentId:'uncertain',target:targets[2],sourceColor:'#0000BE'},{target:targets[2]}]);
 for(const [index,reason] of [/结构/,/材质/,/遮挡/,/色域/,/正常/,/分区/,/合格/,/用途/,/分区/].entries()){
  assert.equal(results[index].status,'review');assert.match(results[index].reason,reason);
  assert.equal(results[index].versionId,undefined);
 }
 assert.equal(project.versions.length,7);assert.deepEqual(calls,[]);
 assert.equal(groups.length,2);
 const group=groups.find(g=>g.componentId===componentId);
 assert.equal(group.baseVersionId,base.id);assert.deepEqual(group.versionIds,[results[9].versionId,results[11].versionId]);
 assert.equal(group.imageCallLimit,0);
});

test('画布「更多」进入组件库，查看整组颜色变体、错误提示与原图，放入当前页并重开',browserTestOptions,async t=>{
 const {root,id,pageId,origin,componentId,base,calls,service}=await setup(t);
 const browser=await openIsolatedEdge(t,root);if(!browser)return;
 try{
  const {evaluate,wait,call}=browser;
  const click=async id=>{
   const selector='document.getElementById('+JSON.stringify(id)+')';
   await wait(selector+'?.getClientRects().length');
   await evaluate(selector+'.scrollIntoView({block:"center"})');
   await evaluate(selector+'.click()');
  };
  await call('Emulation.setDeviceMetricsOverride',{width:1366,height:820,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:origin+'?projectId='+id+'&pageId='+pageId});
  await wait('!document.getElementById("image-version-canvas").hidden && !document.getElementById("assets-button").disabled');
  await click('project-more-toggle');await click('assets-button');
  const key='color-variants-'+componentId;
  await wait('!document.getElementById("assets-management").hidden');
  assert.ok(await evaluate('!!document.getElementById("'+key+'")'),'需要颜色变体入口');
  await click(key+'-toggle');
  const run=async value=>{
   await evaluate('document.getElementById("'+key+'-targets").value='+JSON.stringify(value));
   await click(key+'-create');
  };
  await run('#FFFFFFF');
  await wait('document.getElementById("'+key+'-status").textContent.includes("色域")');
  await run(targets.join(' '));
  await wait('document.querySelectorAll("#'+key+' img").length===4 && [...document.querySelectorAll("#'+key+' img")].every(img=>img.naturalWidth===24 && img.getClientRects().length)');
  assert.match(await evaluate('document.getElementById("'+key+'-status").textContent'),/3.*0 次/);
  const [{id:variant}]=service.current(id).versions.filter(v=>v.recipe?.regions[0].target===targets[1]);
  await click('place-imported-version-'+variant);
  await wait('document.getElementById("assets-status").textContent.includes("配色")');
  await click('assets-back');
  const saved=await service.open(id);
  assert.deepEqual(saved.pages[0].instances.map(i=>i.versionId),[base.id,variant]);
  assert.deepEqual(calls,[]);
 }finally{await browser.close();}
});

test('不跨工程风格版本派生，原始风格为空也不得在套用其他风格后误用',async t=>{
 const {derive}=await setup(t,({project,base})=>{
  project.projectStyles={default:{id:'island',digest:'island-v2'},overrides:{}};
  base.styleVersionId=null;
 });
 const {results,project}=await derive([{target:targets[0]}]);
 assert.match(results[0].reason,/风格/);assert.equal(project.versions.length,1);
});

test('灰图与未核实候选让位给彩色正常版，极端明度目标明确提示偏差',async t=>{
 const {derive}=await setup(t,async({project,base,service,id})=>{
  const gray=fixturePng(()=>[100,100,100,255]);
  await writeFile(join(service.directory(id),base.originalFile),gray);
  base.sha256=base.canvasDelivery.sha256=sha(gray);
  for(const key of ['1','2']){
   const versionId=key+'0000000-0000-4000-8000-000000000001';
   const originalFile='assets/'+versionId+'.png',sha256=sha(fixturePng());
   project.versions.push({...base,id:versionId,sha256,originalFile,canvasDelivery:{...base.canvasDelivery,sha256},
    ...(key==='1'?{origin:'candidate'}:{})});
   await writeFile(join(service.directory(id),originalFile),fixturePng());
  }
 });
 const {results,project}=await derive([{target:targets[1]},{target:'#FFFFFF'},{target:'#000000'}]);
 assert.equal(project.versions.find(v=>v.id===results[0].versionId)?.parentVersionId,'20000000-0000-4000-8000-000000000001');
 for(const item of results.slice(1))assert.match(item.reason,/明度|色域/);
});

test('分区依据须为可辨识的原色，重复派生时已损坏的配方不可复用',async t=>{
 const {derive,id,service}=await setup(t);
 const {results}=await derive([{target:targets[0],sourceColor:'#000000'},{target:targets[0]}]);
 assert.match(results[0].reason,/原色/);
 const version=service.current(id).versions.find(v=>v.id===results[1].versionId);
 version.recipe.regions[0].target='#5F6240';
 await service.save(id);
 const retry=await derive([{target:targets[0]},{target:targets[1]}]);
 assert.match(retry.results[0].reason,/配方/);
 assert.equal(retry.results[1].status,'ready');
});

test('导回时独立设为标准，当前工程的后续配色和离线副本使用相同受保护版本',async t=>{
 const {service,id,base,componentId,derive,pageId,root}=await setup(t);
 const page=service.current(id).pages[0],layer=page.instances[0];
 await service.placeImportedVersion(id,{pageId,componentId,versionId:base.id,operationId:randomUUID()});
 const input={pageId,instanceId:layer.id,action:'apply-revision',parentVersionId:base.id,parentSha256:base.sha256,
  fileName:'手修版.png',png:fixturePng((x,y)=>x===6&&y===6?[41,103,225,255]:pixel(x,y)).toString('base64')};
 const apply=preferred=>service.layers(id,{...input,preferred,expectedRevision:service.current(id).revision,operationId:randomUUID()});
 const saved=await apply(true),version=saved.versions.at(-1);
 const standard={projectId:id,componentId,styleVersionId:null,purpose:'RewardButton'};
 assert.deepEqual(version.preferredVersion,standard);
 assert.equal(saved.pages[0].instances[1].versionId,base.id);
 assert.equal((await service.open(id)).versions.at(-1).protected,true);
 const [group]=(await derive([{target:targets[0]}])).groups;
 assert.equal(group.baseVersionId,version.id);
 const copy=new ProjectService(join(root,'copy')),archive=await service.backupProject(id);
 const {project}=await copy.importProject({archive});
 assert.deepEqual(project.versions.find(v=>v.id===version.id).preferredVersion,{...standard,projectId:project.id});
 assert.deepEqual(project.pages[0].instances.map(l=>l.versionId),[version.id,base.id]);
});

test('仅配色修订只供该色复用，连续导回仍绑定原用途，其他色从正常母版派生',async t=>{
 const {service,id,base,componentId,derive,pageId}=await setup(t);
 const {results:[{versionId}]}=await derive([{target:targets[0]}]);
 const placed=await service.placeImportedVersion(id,{pageId,componentId,versionId,operationId:randomUUID()});
 const layer=placed.pages[0].instances.at(-1);
 const apply=async (parentVersionId,preferred,n)=>{
  const p=service.current(id);
  return (await service.layers(id,{action:'apply-revision',instanceId:layer.id,pageId,fileName:'红色.png',preferred,
   expectedRevision:p.revision,parentVersionId,parentSha256:p.versions.find(v=>v.id===parentVersionId).sha256,
   png:fixturePng((x,y)=>x===6&&y===6?[175,n,12,255]:pixel(x,y)).toString('base64'),operationId:randomUUID()})).versions.at(-1);
 };
 const initial=await apply(versionId,undefined,40);
 assert.equal(initial.preferredVersion,undefined);
 const fixed=await apply(initial.id,true,41);
 assert.deepEqual(fixed.preferredVersion,{projectId:id,componentId,styleVersionId:null,purpose:'RewardButton',color:targets[0]});
 const {project,results}=await derive([{target:targets[0].toLowerCase()},{target:targets[1]},
  {target:targets[0],purpose:'Close'},{target:targets[0],styleVersionId:'other'},{target:targets[0],projectId:randomUUID()}]);
 assert.equal(results[0].versionId,fixed.id);
 assert.equal(results[0].reused,true);
 assert.equal(project.versions.find(v=>v.id===results[1].versionId).parentVersionId,base.id);
 assert.deepEqual(results.slice(2).map(r=>r.status),['review','review','review']);
 const items=[targets[0],targets[2]].map(target=>({target,componentId,purpose:'RewardButton',difference:'color',sourceColor:'#2C6DD6'}));
 const batch=await deriveColorVariants(service,id,{pageId,items},{version:{...base,styleVersionId:null},bytes:fixturePng()});
 assert.equal(batch.results[0].versionId,fixed.id);
 assert.equal(batch.results[0].preferred,true);
 assert.equal(batch.project.versions.find(v=>v.id===batch.results[1].versionId).parentVersionId,base.id);
 assert.equal((await service.open(id)).versions.length,project.versions.length+1);
});

const brushItem=(base,editVersionId)=>({
 componentId:base.componentId,difference:'color',baseVersionId:base.id,editVersionId,
 regions:[{sourceColor:'#2C6DD6',target:'#D44952'},{sourceColor:'#37D4B0',target:'#9753C6'}],
 strokes:[
  {mode:'protect',radius:1,softness:0,region:0,points:[[5,6]]},
  {mode:'paint',radius:1,softness:0,region:1,points:[[5,6]]},
  {mode:'erase',radius:2,softness:1,region:0,points:[[8,8]]}
 ]
});
test('多色区只读预览和保存均按母版重算，保护优先、软边与差异像素一致',async t=>{
 const {derive,post,pageId,base,service,id,asset,calls}=await setup(t);
 const first=await derive([{target:targets[1]}]),item=brushItem(base,first.results[0].versionId);
 const preview=await post('color-variants',{action:'preview',pageId,item,expectedRevision:first.project.revision});
 assert.equal(preview.status,'ready',preview.reason);
 assert.equal(service.current(id).revision,first.project.revision);
 const read=(bytes,x,y)=>[...samplePng(bytes,width,height).subarray((y*width+x)*4,(y*width+x+1)*4)];
 const image=Buffer.from(preview.png,'base64'),mask=Buffer.from(preview.mask,'base64'),diff=Buffer.from(preview.diff,'base64');
 assert.deepEqual(read(image,5,6),pixel(5,6));
 assert.deepEqual(read(mask,5,6),[0,255,0,255]);
 assert.deepEqual(read(diff,5,6),[0,0,0,0]);
 assert.equal(read(diff,7,6)[3],255);
 assert.deepEqual(read(image,7,6),[212,73,82,255]);
 assert.deepEqual(read(image,12,6),[151,83,198,255]);
 assert.deepEqual(read(image,8,8),pixel(8,8));
 assert.deepEqual(read(image,9,8),[128,91,148,255]);
 assert.deepEqual(read(mask,9,8),[127,0,1,255]);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)assert.equal(read(image,x,y)[3],pixel(x,y)[3]);
 const {results}=await derive([item]),saved=await service.open(id);
 assert.deepEqual(await asset(results[0].versionId),image);
 const {recipe}=saved.versions.find(v=>v.id===results[0].versionId);
 assert.equal(recipe.baseVersionId,base.id);assert.deepEqual(recipe.strokes,item.strokes);
 assert.deepEqual(await readFile(join(service.directory(id),recipe.maskFile)),mask);
 const second=await derive([{...item,editVersionId:results[0].versionId}]);
 assert.equal(second.results[0].versionId,results[0].versionId);
 assert.deepEqual(calls,[]);
});

test('配方异常指出色区，显式重建缺失或失配蒙版后重试，保留旧图和同组结果',async t=>{
 const {derive,post,pageId,base,service,id,asset,calls}=await setup(t);
 const first=await derive([{target:targets[1]},{target:targets[2]}]);
 const item=brushItem(base,first.results[0].versionId);
 const saved=await derive([item]),version=saved.project.versions.at(-1);
 const old=await asset(version.id),path=join(service.directory(id),version.recipe.maskFile);
 const retry={...item,editVersionId:version.id};
 const preview=()=>post('color-variants',{action:'preview',pageId,item:retry,expectedRevision:saved.project.revision});
 await rm(path);
 assert.match((await preview()).reason,/色区 1、2.*蒙版.*缺失/);
 assert.equal((await derive([retry])).results[0].status,'review');
 const narrow=encodeRgbaPng(12,height,Buffer.alloc(12*height*4));
 await writeFile(path,narrow);
 assert.match((await preview()).reason,/色区 1、2.*尺寸/);
 retry.rebuildMask=true;
 retry.regions[1].target='#FFFFFF';
 assert.match((await preview()).reason,/色区 2.*色域/);
 retry.regions[1].target=targets[2];
 assert.equal((await preview()).status,'ready');
 const result=await derive([retry,{target:targets[2]}]);
 assert.equal(result.results[0].status,'ready',result.results[0].reason);
 assert.notEqual(result.results[0].versionId,version.id);
 assert.equal(result.results[1].versionId,first.results[1].versionId);
 assert.deepEqual(await asset(version.id),old);
 assert.deepEqual(await readFile(path),narrow);
 assert.deepEqual(await asset(result.results[0].versionId),old);
 assert.deepEqual(calls,[]);
});

test('变体历史独立换来源、拆组、恢复，重开与备份保留已绑定版本并可再算',async t=>{
 const alternate=randomUUID();
 const {root,id,base,derive,post,pageId,componentId,service,asset}=await setup(t,async({project,base,id,service})=>{
  const originalFile='assets/'+alternate+'.png',bytes=fixturePng((x,y)=>x===4&&y===5?[20,40,180,255]:pixel(x,y));
  await writeFile(join(service.directory(id),originalFile),bytes);
  project.versions.push({...base,id:alternate,originalFile,sha256:sha(bytes),canvasDelivery:{...base.canvasDelivery,sha256:sha(bytes)}});
 });
 const {results}=await derive([{target:targets[1],baseVersionId:base.id},{target:targets[2]}]);
 const versionId=results[0].versionId,old=await asset(versionId);
 await post('place-imported-version',{pageId,componentId,versionId,operationId:randomUUID()});
 const item={...brushItem(base,versionId),baseVersionId:alternate};
 const next=await derive([item]),current=next.results[0].versionId;
 assert.deepEqual(next.project.colorVariantTracks?.[versionId],{versionIds:[versionId,current],currentVersionId:current,detached:false});
 assert.equal(next.project.versions.at(-1).parentVersionId,alternate);
 const change=action=>post('color-variants',{pageId,action,componentId,trackId:versionId,versionId:action==='restore'?versionId:current,expectedRevision:service.current(id).revision});
 await change('detach');
 assert.equal((await service.open(id)).colorVariantTracks[versionId].detached,true);
 await change('restore');
 const reopened=await service.open(id);
 assert.deepEqual(reopened.colorVariantTracks,{[versionId]:{versionIds:[versionId,current],currentVersionId:versionId,detached:true}});
 assert.equal(reopened.pages[0].instances.at(-1).versionId,versionId);
 assert.deepEqual(await asset(versionId),old);
 assert.ok(reopened.requiredFeatures.includes('recolor-v2'));
 const archive=await post('backup',{}),copy=new ProjectService(join(root,'copy'));
 const {project}=await copy.importProject({archive});
 assert.deepEqual(project.colorVariantTracks,reopened.colorVariantTracks);
 const recipe=project.versions.at(-1).recipe;
 const {recolorPng}=await import('../../src/editor/recolor.js');
 const replay=recolorPng(await copy.asset(project.id,recipe.baseVersionId),recipe);
 assert.deepEqual(replay.png,await copy.asset(project.id,current));
 assert.deepEqual(replay.mask,await readFile(join(copy.directory(project.id),recipe.maskFile)));
});

test('组件库画笔按原图取色并实时预览，跨缩放修正、取消、重建、拆组及恢复历史',browserTestOptions,async t=>{
 const {root,id,pageId,origin,componentId,service,derive,calls,asset}=await setup(t);
 const first=await derive([{target:targets[1]}]),version=first.project.versions.at(-1);
 const browser=await openIsolatedEdge(t,root);if(!browser)return;
 try{
  const {evaluate,wait,call}=browser,node=id=>'document.getElementById('+JSON.stringify(id)+')';
  const click=async id=>{
   await wait(node(id)+'?.getClientRects().length && !'+node(id)+'.disabled');
   await evaluate(node(id)+'.scrollIntoView({block:"center"})');
   await evaluate(node(id)+'.click()');
  };
  const change=async (key,value)=>evaluate('(()=>{const el='+node('color-'+key)+';el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}));})()');
  const ready=()=>wait(node('color-save')+'?.disabled===false');
  const position=(x,y)=>evaluate('(()=>{const c='+node('color-original')+';c.scrollIntoView({block:"center",inline:"center"});const b=c.getBoundingClientRect();return {x:b.left+b.width*'+(x+.5)+'/24,y:b.top+b.height*'+(y+.5)+'/16};})()');
  const point=async (x,y)=>{
   const pos=await position(x,y);
   for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
  };
  const read=(key,x,y)=>evaluate('[...'+node('color-'+key)+'.getContext("2d").getImageData('+x+','+y+',1,1).data]');
  await call('Emulation.setDeviceMetricsOverride',{width:1366,height:820,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:origin+'?projectId='+id+'&pageId='+pageId});
  await wait('!document.getElementById("image-version-canvas").hidden && !document.getElementById("assets-button").disabled');
  await click('project-more-toggle');await click('assets-button');await click('color-variants-'+componentId+'-toggle');
  const edit='color-edit-'+version.id;
  assert.equal(await evaluate('!!'+node(edit)),true,'需要修正入口');
  await click(edit);await ready();
  await change('target','#FFFFFF');await wait(node('color-feedback')+'.textContent.includes("色域")');
  await change('target','#D44952');await ready();
  assert.deepEqual(await read('result',6,6),[212,73,82,255]);
  await change('tool','protect');await change('radius','1');
  const start=await position(4,6),end=await position(10,6);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...start,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',...end,button:'left',buttons:1});
  await wait(node('color-result')+'.getContext("2d").getImageData(7,6,1,1).data[0]===44');
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',...end,button:'left',clickCount:1});
  await ready();await click('color-undo');await ready();
  assert.deepEqual(await read('result',7,6),[212,73,82,255]);
  await click('color-cancel');
  assert.equal(service.current(id).revision,first.project.revision);
  await rm(join(service.directory(id),version.recipe.maskFile));
  await click(edit);await wait(node('color-feedback')+'.textContent.includes("缺失")');
  await click('color-rebuild');await ready();
  await change('tool','protect');await change('radius','1');await change('zoom','4');
  await point(5,6);await ready();
  assert.deepEqual(await read('result',5,6),pixel(5,6));
  assert.equal((await read('diff',5,6))[3],0);
  await change('zoom','8');await change('tool','paint');await point(5,6);await ready();
  assert.deepEqual(await read('result',5,6),pixel(5,6));
  await click('color-add');await point(12,6);
  assert.equal(await evaluate(node('color-source')+'.value'),'#37D4B0');
  await change('target','#9753C6');await ready();
  assert.deepEqual(await read('result',12,6),[151,83,198,255]);
  await change('region','0');await change('tool','erase');await change('radius','2');
  await point(8,8);await ready();
  assert.deepEqual(await read('result',9,8),pixel(9,8));
  await change('softness','100');await ready();
  assert.deepEqual(await read('result',9,8),[49,137,158,255]);
  await click('color-save');await wait('!'+node('color-save'));
  const current=service.current(id).versions.at(-1);
  assert.deepEqual(current.recipe.strokes.map(s=>s.points[0]),[[5,6],[5,6],[8,8]]);
  const offset=(6*width+5)*4;
  assert.deepEqual([...samplePng(await asset(current.id),width,height).subarray(offset,offset+4)],pixel(5,6));
  await click('color-detach-'+version.id);await wait(node('color-attach-'+version.id)+'?.getClientRects().length');
  await click('color-restore-'+version.id);await wait(node('color-restore-'+current.id)+'?.getClientRects().length');
  assert.equal((await service.open(id)).colorVariantTracks[version.id].currentVersionId,version.id);
  assert.deepEqual(calls,[]);
 }finally{await browser.close();}
});

test('目标中间色可达但亮部超出 sRGB 时指出具体压缩色区，可改目标色重试',async t=>{
 const {post,base,pageId,service,id}=await setup(t);
 const item=brushItem(base);item.regions[0].target='#FF0000';
 const preview=()=>post('color-variants',{action:'preview',pageId,item,expectedRevision:service.current(id).revision});
 const first=await preview();
 assert.equal(first.status,'ready');
 assert.match(first.warnings?.[0],/色区 1.*色域.*压缩/);
 item.regions[0].target='#777777';
 assert.deepEqual((await preview()).warnings,[]);
});

function revisedPng(){
 return fixturePng((x,y)=>x===5&&y===6?[95,157,245,255]:pixel(x,y)).toString('base64');
}

async function revisionSetup(t){
 const context=await setup(t),{id,base,derive,service,pageId,componentId}=context;
 const {results}=await derive([{target:targets[1]},{target:targets[2]}]);
 const [green,purple]=results.map(r=>r.versionId);
 for(const versionId of [green,green,green])
  await service.placeImportedVersion(id,{versionId,componentId,pageId,operationId:randomUUID()});
 const page=service.current(id).pages[0];
 await service.layers(id,{pageId,instanceId:page.instances.at(-1).id,parentVersionId:green,parentSha256:sha(await service.asset(id,green)),
  operationId:randomUUID(),expectedRevision:service.current(id).revision,fileName:'独立手修.png',png:fixturePng(()=>[55,170,100,255]).toString('base64'),action:'apply-revision'});
 const before=await service.open(id);
 const input={pageId,instanceId:page.instances[0].id,parentVersionId:base.id,parentSha256:base.sha256,
  operationId:randomUUID(),fileName:'修订.png',png:revisedPng(),expectedRevision:before.revision};
 const inspect=async(change={})=>(await service.layers(id,{...input,...change,action:'inspect-revision'})).sync;
 const submit=(plan,select=row=>row.current||row.instanceId===before.pages[0].instances[1].id)=>service.layers(id,
  {...input,action:'apply-revision',sync:{token:plan.token,keys:plan.rows.filter(select).map(row=>row.key)}});
 return {...context,before,green,purple,input,inspect,submit};
}

test('修订母版只重算勾选的配色及实例，保留独立手修、未选配色及所有原件',async t=>{
 const {service,id,green,purple,before,inspect,submit,calls}=await revisionSetup(t);
 const plan=await inspect(),[base,next,other,manual]=plan.rows;
 assert.equal(next.reason,null);
 assert.equal(next.from,green);
 assert.equal(next.to,other.to);
 assert.notEqual(next.to,base.to);
 assert.equal(manual.reason,'独立手修');
 assert.ok(plan.rows.some(row=>row.from===purple&&!row.reason));
 const saved=await submit(plan);
 assert.deepEqual(saved.pages[0].instances.map(layer=>layer.versionId),[base.to,next.to,green,manual.from]);
 assert.equal(saved.versions.length,before.versions.length+2);
 const revised=saved.versions.find(v=>v.id===next.to);
 assert.equal(revised.origin,'recolor');
 assert.equal(revised.reviewStatus,'pending');
 assert.equal(revised.parentVersionId,base.to);
 assert.equal(revised.recipe.baseVersionId,base.to);
 assert.equal(revised.recipe.baseSha256,sha(Buffer.from(revisedPng(),'base64')));
 assert.equal(revised.recipe.regions[0].target,targets[1]);
 const at=(6*width+5)*4,rgba=samplePng(await service.asset(id,next.to),width,height);
 assert.ok(rgba[at+1]>165&&rgba[at+1]>rgba[at+2]);
 for(const version of before.versions)assert.equal(sha(await service.asset(id,version.id)),version.sha256);
 assert.deepEqual(calls,[]);
});

test('修订母版逐区校验原尺寸、结构、配方和蒙版，跳过已拆组配色，保留可用结果',async t=>{
 const {service,id,before,green,purple,inspect,submit,post,pageId,componentId}=await revisionSetup(t);
 const {project}=await post('color-variants',{pageId,componentId,action:'detach',versionId:purple,expectedRevision:before.revision});
 const check=async png=>(await inspect({expectedRevision:project.revision,png})).rows;
 const original=before.versions.find(v=>v.id===green),maskFile=join(service.directory(id),original.recipe.maskFile);
 const small=encodeRgbaPng(2,2,Buffer.from([20,100,230,255,20,100,230,255,20,100,230,255,20,100,230,255]));
 assert.match((await check(small.toString('base64')))[1].reason,/色区 1.*尺寸/);
 const shifted=fixturePng((x,y)=>x===5&&y===6?[213,28,42,255]:pixel(x,y));
 assert.match((await check(shifted.toString('base64')))[1].reason,/色区 1.*结构/);
 const gray=fixturePng(()=>[90,90,90,255]);
 assert.match((await check(gray.toString('base64')))[1].reason,/色区 1.*配色依据/);
 const plan=await inspect({expectedRevision:project.revision});
 assert.match(plan.rows.find(row=>row.from===purple).reason,/拆组/);
 await rm(maskFile);
 const rows=await check(revisedPng());
 assert.match(rows[1].reason,/色区 1.*重连/);
 assert.equal(rows[0].reason,null);
 assert.deepEqual((await service.open(id)).versions,before.versions);
});

test('修订母版复核所有勾选项，断写可重传，撤销和重做一起切换配色历史和引用',async t=>{
 const {service,id,before,green,inspect,submit}=await revisionSetup(t);
 const plan=await inspect(),next=plan.rows[1].to,all=row=>row.current||row.from===green;
 const file=join(service.directory(id),before.versions.find(v=>v.id===green).recipe.maskFile);
 const mask=await readFile(file);
 await writeFile(file,fixturePng());
 await assert.rejects(submit(plan,all),{status:409});
 await writeFile(file,mask);
 const io=service.projectFileIO;
 service.projectFileIO={async writeFile(){throw new Error('断写');}};
 await assert.rejects(submit(plan,all),/断写/);
 service.projectFileIO=io;
 assert.deepEqual(await service.open(id),before);
 const saved=await submit(plan,all);
 assert.equal(saved.versions.length,before.versions.length+2);
 assert.equal(saved.colorVariantTracks?.[green]?.currentVersionId,next);
 assert.deepEqual(saved.pages[0].instances.slice(1,3).map(l=>l.versionId),[next,next]);
 await service.open(id);
 assert.deepEqual((await submit(plan,all)).versions,saved.versions);
 const undo=await service.undo(id);
 assert.equal(undo.colorVariantTracks[green].currentVersionId,green);
 assert.deepEqual(undo.pages,before.pages);
 assert.deepEqual((await service.redo(id)).pages,saved.pages);
 assert.deepEqual((await service.open(id)).colorVariantTracks,saved.colorVariantTracks);
});

test('修订母版同步图版分层中的配色素材并保留原采用版，精确恢复图版和工程实例',async t=>{
 const {service,id,green,base,componentId,pageId,inspect,submit}=await revisionSetup(t);
 const {createLayeredImageVersions,writeLayeredImageVersionSnapshot}=await import('../../src/editor/image-version-layered.js');
 const {describePageLayout}=await import('../../src/editor/page-export.js');
 const layered=createLayeredImageVersions(service,{});
 const project=service.current(id),page=project.pages[0];
 const node={id:randomUUID(),versionId:randomUUID(),kind:'layered',name:'奖励分支',layeredSnapshot:true,preview:{width:480,height:320}};
 const ref={projectId:id,pageId,nodeId:node.id,versionId:node.versionId};
 page.imageVersionCanvas={nodes:[node],adoptions:[{kind:'layered',nodeId:node.id,versionId:node.versionId}]};
 const layout=describePageLayout(project,{...page,instances:page.instances.slice(0,2)});
 const assets=await Promise.all([base.id,green].map(async versionId=>({versionId,componentId,bytes:await service.asset(id,versionId)})));
 await writeLayeredImageVersionSnapshot(service,ref,{layout,assets});
 await service.save(id);
 const plan=await inspect(),selected=row=>!row.reason&&(row.current||row.nodeId===node.id);
 assert.equal(plan.rows.filter(row=>row.reason==='历史定稿').length,2);
 const saved=await submit(plan,selected);
 const canvas=saved.pages[0].imageVersionCanvas;
 assert.equal(canvas.adoptions[0].versionId,ref.versionId);
 const active=await layered.layers({...ref,versionId:canvas.nodes[0].versionId});
 const next=plan.rows[1].to;
 assert.equal(active.layout.layers[1].versionId,next);
 assert.equal(active.assets.find(item=>item.versionId===next)?.sha256,saved.versions.find(v=>v.id===next).sha256);
 assert.equal((await layered.layers(ref)).layout.layers[1].versionId,green);
 assert.equal((await service.undo(id)).pages[0].imageVersionCanvas.nodes[0].versionId,ref.versionId);
});

test('修订母版的多区配方、蒙版和原件可在独立备份副本继续编辑，缺蒙版时提示重连',async t=>{
 const {id,service,pageId,base,componentId,derive,root}=await setup(t);
 const {results:[{versionId}]}=await derive([brushItem(base)]);
 const initial=await service.placeImportedVersion(id,{pageId,versionId,componentId,operationId:randomUUID()});
 const input={pageId,instanceId:initial.pages[0].instances[0].id,parentVersionId:base.id,parentSha256:base.sha256,
  operationId:randomUUID(),fileName:'修订.png',png:revisedPng(),expectedRevision:initial.revision};
 const {sync}=await service.layers(id,{...input,action:'inspect-revision'});
 const saved=await service.layers(id,{...input,action:'apply-revision',sync:{token:sync.token,keys:sync.rows.map(row=>row.key)}});
 const copy=new ProjectService(join(root,'restored'));
 const {project,recovery}=await copy.importProject({archive:await service.backupProject(id)});
 assert.notEqual(project.id,id);
 assert.deepEqual(recovery.issues,[]);
 assert.deepEqual(project.versions,saved.versions);
 for(const v of project.versions){
  assert.equal(sha(await copy.asset(project.id,v.id)),v.sha256);
  if(v.recipe)assert.equal(sha(await readFile(join(copy.directory(project.id),v.recipe.maskFile))),v.recipe.maskSha256);
 }
 const current=project.versions.at(-1);
 assert.deepEqual(current.recipe.strokes,brushItem(base).strokes);
 const {deriveColorVariants}=await import('../../src/editor/color-variants.js');
 const item=brushItem({id:current.parentVersionId,componentId},current.id);
 item.regions[0].target=targets[1];
 const edit=()=>deriveColorVariants(copy,project.id,{pageId,expectedRevision:copy.current(project.id).revision,items:[item]});
 const result=await edit();
 assert.equal(result.results[0].status,'ready',result.results[0].reason);
 assert.equal(result.project.versions.at(-1).parentVersionId,current.parentVersionId);
 await rm(join(copy.directory(project.id),current.recipe.maskFile));
 assert.ok((await copy.recoveryStatus(project.id)).issues.some(issue=>issue.versionId===current.id&&/重连/.test(issue.message)));
 assert.equal((await edit()).results[0].status,'review');
 assert.equal(copy.current(project.id).versions.length,saved.versions.length+1);
});

test('修订母版界面按颜色逐项选择，直接显示手修保护和实际重算数量',browserTestOptions,async t=>{
 const {root,id,origin,pageId,service,before,green,derive}=await revisionSetup(t);
 const browser=await openIsolatedEdge(t,root);if(!browser)return;
 const {evaluate,wait,call}=browser;
 try{
  const click=async selector=>{
   const el='document.querySelector('+JSON.stringify(selector)+')';
   await wait(el+'?.getClientRects().length');
   await evaluate(el+'.scrollIntoView({block:"center"})');
   await evaluate(el+'.click()');
  };
  await call('Emulation.setDeviceMetricsOverride',{width:1366,height:820,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:origin+'?projectId='+id+'&pageId='+pageId});
  await wait('!document.getElementById("image-version-canvas").hidden');
  await click('#canvas-edit-toggle');
  await click('#project-layer-select-'+before.pages[0].instances[0].id);
  await click('#layer-revision');
  await evaluate(`(()=>{
   const file=document.querySelector('#revision-file'),transfer=new DataTransfer();
   transfer.items.add(new File([Uint8Array.from(atob('${revisedPng()}'),x=>x.charCodeAt(0))],'修订.png',{type:'image/png'}));
   file.files=transfer.files;file.dispatchEvent(new Event('change'));
  })()`);
  await wait('!document.querySelector("#revision-apply").disabled');
  const text=await evaluate('document.getElementById("revision-references").textContent');
  assert.match(text,/重算.*#37A565/);
  assert.match(text,/独立手修/);
  assert.equal(await evaluate('document.querySelectorAll("#revision-references input[data-color]:checked").length'),0);
  await click('#revision-preferred');
  await click('#revision-references input[data-color]');
  assert.match(await evaluate('document.querySelector("#revision-count").textContent'),/2 处.*重算 1/);
  await click('#revision-apply');
  await wait('!document.getElementById("revision-dialog")');
  const saved=await service.open(id);
  assert.equal(saved.pages[0].instances[1].versionId,saved.colorVariantTracks[green].currentVersionId);
  assert.notEqual(saved.pages[0].instances[1].versionId,green);
  assert.deepEqual(saved.pages[0].instances.slice(2),before.pages[0].instances.slice(2));
  const baseId=saved.pages[0].instances[0].versionId;
  const reused=await derive([{target:targets[1]}]);
  assert.equal(reused.results[0].versionId,saved.pages[0].instances[1].versionId);
  assert.equal(reused.project.versions.length,saved.versions.length);
  assert.equal(reused.groups[0].baseVersionId,baseId);
 }finally{await browser.close();}
});

test('修订母版保留可回退的配色历史，永久清理前列明原版及派生引用',async t=>{
 const {id,service,purple,inspect,submit}=await revisionSetup(t);
 const plan=await inspect(),row=plan.rows.find(r=>r.from===purple);
 const saved=await submit(plan,r=>r.current||r.from===purple);
 assert.equal(saved.colorVariantTracks[purple].currentVersionId,row.to);
 for(const versionId of [purple,row.to]){
  await service.library(id,{versionId,deleted:true});
  const preview=await service.previewResourcePurge(id,{kind:'version',resourceId:versionId});
  assert.match(preview.blockers.join(' '),/配色历史/);
 }
});
