import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {buildAdaptationReview} from '../../src/editor/adaptation-layout.js';
import {adaptedLayoutSnapshot} from '../../public/editor/batch-workbench-adaptation.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('战役三画幅的标题、数值、加号和角标跟随各自底板，侧栏贴边，底部导航整排居中',()=>{
 const designSize={width:1280,height:720};
 const layers=[];
 function add(name,x,y,width,height,fields={}){
  layers.push({id:name,name,x,y,width,height,rotation:0,type:'image',effectiveVisible:true,z:layers.length,...fields});
 }
 add('天空',0,0,1280,720);
 add('浮岛',280,67,720,464);
 add('标题底板',505,6,269,75);
 add('试炼',567,23,145,38,{type:'text',style:{fontSize:35}});
 add('资源底板',348,12,123,27);
 add('资源加号',444,12,27,28);
 add('数量',378,15,57,21,{type:'text',style:{fontSize:18}});
 add('等级进度槽',20,73,230,21);
 add('等级进度填充',25,77,220,12,{clip:{x:0,y:0,width:80,height:12}});
 add('侧栏通用圆底',1162,102,63,63);
 add('招将入口',1169,109,49,69);
 add('提醒角标',1209,97,24,24);
 add('底部导航栏',-4,620,1288,108,{canvasPlacement:{referenceBBox:[0,814,1672,941]}});
 add('底部导航通用圆底',419,601,80,80);
 add('英雄导航',430,608,58,90);
 add('提醒角标 · 2',482,601,24,24);
 add('底部导航选中外发光',536,580,211,133);
 const layout={...designSize,layers,groups:[]};
 const version={layout,designSize,source:{width:1672,height:941}};
 const review=buildAdaptationReview({},{},version);
 for(const view of review.viewports){
  const dx=view.width-1280,dy=view.height-720;
  assert.deepEqual(view.issues,[]);
  const output=adaptedLayoutSnapshot({layout},view).layout.layers;
  for(const [index,layer] of layers.entries()){
   const actual=output[index];
   if(layer.name==='天空')continue;
   if(layer.name==='底部导航栏'){
    assert.ok(actual.x<=0&&actual.x+actual.width>=view.width);
    assert.equal(actual.y,620+dy);assert.equal(actual.height,108);
    continue;
   }
   const sidebar=['侧栏通用圆底','招将入口','提醒角标'].includes(layer.name);
   const footer=['底部导航通用圆底','英雄导航','提醒角标 · 2','底部导航选中外发光'].includes(layer.name);
   const shiftX=sidebar?dx:footer||['浮岛','标题底板','试炼'].includes(layer.name)?dx/2:0;
   const shiftY=sidebar||layer.name==='浮岛'?dy/2:footer?dy:0;
   assert.deepEqual([actual.x,actual.y,actual.width,actual.height],[layer.x+shiftX,layer.y+shiftY,layer.width,layer.height],layer.name);
  }
 }
 const manual=buildAdaptationReview({},{adaptationRules:{assignments:{'试炼':'body','底部导航栏':'body'}}},version);
 assert.equal(manual.viewports[1].layers.find(a=>a.instanceId==='试炼').y,63);
 assert.ok(manual.viewports[0].issues.some(a=>a.name==='底部导航栏'&&a.kind==='viewport-clip'));
});

test('重复角标按指定的实例锚定，手动分区与批次锚点优先，偏移底栏仍报越界',()=>{
 const designSize={width:1280,height:720};
 const layers=[
  {name:'资源底板',x:10,restorationMember:{key:'resource'}},
  {name:'资源底板 · 2',x:880,restorationMember:{key:'resource',instance:1}},
  {name:'标志',x:830,restorationMember:{owner:'resource',ownerInstance:1}},
  {name:'底部导航栏',x:-40,y:620,width:1288,height:108,canvasPlacement:{referenceBBox:[0,814,1672,941]}},
  {name:'英雄导航',x:430,y:608}
 ].map((layer,z)=>({id:layer.name,z,y:12,width:48,height:40,type:'image',effectiveVisible:true,...layer}));
 const version={designSize,source:{width:1672,height:941},layout:{...designSize,layers,groups:[]}};
 const review=buildAdaptationReview({},{},version);
 const wide=review.viewports[2];
 assert.equal(wide.layers[2].x,1110);
 assert.ok(wide.issues.some(issue=>issue.name==='底部导航栏'&&issue.kind==='viewport-clip'));
 const batch={adaptationRules:{rules:{bottom:{anchorX:'end'}}}};
 const page={adaptationRules:{assignments:{'标志':'body'},rules:{bottom:{safeArea:false}}}};
 const customized=buildAdaptationReview(batch,page,version).viewports[2];
 assert.equal(customized.layers[2].x,970);
 assert.equal(customized.layers[4].x,710);
});

async function fixture(t,{source=solidPng(1672,941),name='官职'}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-batch-adaptation-')));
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
 const filePath=join(root,name+'.png');
 await writeFile(filePath,source);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath}],workingDirectory:root});
 const [item]=batch.items;
 const layout=`/api/batch-workbench/${batch.id}/layout`;
 async function attach({width=1280,height=720,layers}){
  let project=await ok('/api/projects',{name,width,height});
  const route=`/api/projects/${project.id}`,pageId=project.pages[0].id;
  const ids={};
  for(const {name,png,content,role,style,...placement} of layers){
   project=png?await ok(route+'/import',{name,png:Buffer.from(png).toString('base64')}):
    await ok(route+'/text',{pageId,name,content,role});
   const id=project.pages[0].instances.at(-1).id;
   ids[name]=id;
   await ok(route+'/transform',{pageId,instanceId:id,changes:placement});
   if(style)await ok(route+'/text/'+id,{pageId,style});
  }
  await ok(route+'/save',{});
  const saved=await ok(layout+'/project-pages',{projectId:project.id});
  const attached=await ok(layout+'/attach',{itemId:item.id,sourcePageId:pageId,sourceProjectId:project.id,sha256:saved.sha256});
  const [page]=attached.pages;
  return {page,ids,route:`${layout}/${item.id}/versions/${page.currentVersionId}/adaptation`};
 }
 return {origin,batch,item,layout,api,ok,attach,async openBrowser(){return browser=await openIsolatedEdge(t,root);}};
}

test('实际分层快照以设计画幅生成同方向的三画幅，返回、主体及文字各有锚定',async t=>{
 const f=await fixture(t);
 const {ids,route}=await f.attach({layers:[
  {name:'页面背景',png:solidPng(6,3),x:0,y:0,width:1280,height:720},
  {name:'官职主体面板',png:solidPng(6,3),x:270,y:215,width:700,height:300},
  {name:'返回',png:solidPng(6,6),x:25,y:15,width:57,height:51},
  {name:'重要文字',content:'官职 100',role:'value',style:{fontFamily:'sans-serif',fontSize:26},x:520,y:290,width:200,height:40}
 ]});
 const review=await f.ok(route);
 assert.deepEqual(review.designSize,{width:1280,height:720});
 assert.deepEqual([review.source.width,review.source.height],[1672,941]);
 assert.ok(Math.abs(review.conversion.scale-0.765143)<0.00001);
 assert.deepEqual(review.viewports.map(({width,height})=>[width,height]),[[1280,720],[1280,800],[1560,720]]);
 const position=(viewport,name)=>{
  const {region,x,y,width,height}=viewport.layers.find(layer=>layer.instanceId===ids[name]);
  return [region,x,y,width,height];
 };
 assert.deepEqual(position(review.viewports[0],'返回'),['top',25,15,57,51]);
 assert.deepEqual(position(review.viewports[1],'返回'),['top',25,15,57,51]);
 assert.deepEqual(position(review.viewports[2],'返回'),['top',25,15,57,51]);
 assert.deepEqual(position(review.viewports[1],'官职主体面板'),['body',270,255,700,300]);
 assert.deepEqual(position(review.viewports[2],'重要文字'),['body',660,290,200,40]);
 assert.deepEqual(review.viewports.flatMap(viewport=>viewport.issues),[]);
});

test('区块规则定位返回裁切与安全区问题，页面可覆盖批次规则并重新预览',async t=>{
 const f=await fixture(t);
 const {ids,page,route}=await f.attach({layers:[
  {name:'返回',png:solidPng(6,6),x:25,y:15,width:57,height:51},
  {name:'官阶数值',content:'100',role:'value',x:520,y:290,width:80,height:45}
 ]});
 const rules=f.layout+'/adaptation/rules';
 const save=(review,scope,patch)=>f.ok(rules,{itemId:page.itemId,versionId:page.currentVersionId,
  configurationDigest:review.configurationDigest,scope,patch});
 const draft=await f.ok(route);
 const clipped=await save(draft,'batch',{rules:{top:{scale:'cover',anchorX:'center',anchorY:'center',safeArea:false}},
  safeAreas:{'typical-1':{left:56,top:26,right:0,bottom:0}}});
 const returnId=ids['返回'];
 assert.deepEqual(clipped.viewports.slice(1).map(viewport=>viewport.issues.map(({kind,region,instanceId})=>[kind,region,instanceId])),
  [[['viewport-clip','top',returnId]],[['viewport-clip','top',returnId]]]);
 const inset=await save(clipped,'page',{rules:{top:{scale:'fixed',anchorX:'start',anchorY:'start'}}});
 assert.ok(inset.viewports[1].issues.some(issue=>issue.kind==='safe-area'&&issue.instanceId===returnId));
 const resolved=await save(inset,'page',{rules:{top:{safeArea:true}}});
 assert.deepEqual(resolved.viewports.flatMap(viewport=>viewport.issues),[]);
 assert.deepEqual(resolved.viewports[1].layers.find(layer=>layer.instanceId===returnId).bounds,{x:81,y:41,width:57,height:51});
 assert.equal(resolved.configuration.batch.rules.top.scale,'cover');
 assert.equal((await f.ok(route)).reviewDigest,resolved.reviewDigest);
 assert.equal((await f.api(rules,{itemId:page.itemId,versionId:page.currentVersionId,configurationDigest:clipped.configurationDigest,
  scope:'page',patch:{rules:{top:{safeArea:false}}}})).status,409);
 assert.equal((await f.api(rules,{itemId:page.itemId,versionId:page.currentVersionId,configurationDigest:resolved.configurationDigest,
  scope:'page',patch:{sizes:{'typical-1':{width:720,height:1560}}}})).status,400);
});

test('合成预览、分区规则与同一还原版本联合确认，返修后旧确认可以回读',async t=>{
 const f=await fixture(t);
 const {page,route}=await f.attach({layers:[
  {name:'返回',png:solidPng(6,6),x:25,y:15,width:57,height:51},
  {name:'官阶数值',content:'100',role:'value',x:520,y:290,width:80,height:45}
 ]});
 const {itemId,currentVersionId:versionId}=page;
 const save=(review,patch)=>f.ok(f.layout+'/adaptation/rules',{itemId,versionId,
  scope:'page',configurationDigest:review.configurationDigest,patch});
 const confirmation=f.layout+'/adaptation/confirm';
 const payload=(review,previews=[])=>({selected:[{itemId,versionId,reviewDigest:review.reviewDigest,previews}]});
 const prepare=(review,viewport,png)=>f.api(f.layout+'/adaptation/preview',{itemId,versionId,reviewDigest:review.reviewDigest,
  viewportId:viewport.id,png:png.toString('base64')});
 const draft=await f.ok(route);
 const blocked=await save(draft,{safeAreas:{design:{left:0,top:0,right:0,bottom:0},
  'typical-1':{left:1100,top:0,right:0,bottom:0}},rules:{top:{safeArea:false}}});
 assert.equal((await f.api(confirmation,payload(blocked))).status,409);
 assert.equal((await f.ok(f.layout)).pages[0].confirmedVersionId,undefined);
 const fixed=await save(blocked,{safeAreas:{'typical-1':{left:48,top:16,right:0,bottom:0}},rules:{top:{safeArea:true}}});
 assert.equal((await f.api(confirmation,payload(draft))).status,409);
 assert.equal((await prepare(fixed,fixed.viewports[0],solidPng(12,6))).status,400);
 assert.equal((await f.api(confirmation,payload(fixed))).status,400);
 const previews=[];
 for(const viewport of fixed.viewports){
  const {status,value}=await prepare(fixed,viewport,solidPng(viewport.width,viewport.height));
  assert.equal(status,200,JSON.stringify(value));
  previews.push(value);
 }
 const confirmed=await f.ok(confirmation,payload(fixed,previews));
 const verified=confirmed.pages[0];
 assert.equal(verified.confirmedVersionId,versionId);
 const {confirmationId}=verified.adaptation;
 assert.ok(confirmationId);
 assert.equal((await f.ok(confirmation,payload(fixed,previews))).pages[0].adaptation.confirmationId,confirmationId);
 const archiveRoute=route+'?confirmationId='+confirmationId;
 const archived=await f.ok(archiveRoute);
 assert.equal(archived.reviewDigest,fixed.reviewDigest);
 assert.deepEqual(archived.viewports,fixed.viewports);
 assert.equal(archived.previews.length,3);
 for(const image of archived.previews)assert.equal(sha(await f.ok(image.url)),image.sha256);
 await save(fixed,{safeAreas:{'typical-1':{left:84,top:16,right:0,bottom:0}}});
 const updated=(await f.ok(f.layout)).pages[0];
 assert.equal(updated.adaptation.status,'needs-review');
 assert.equal(updated.adaptation.confirmationId,null);
 assert.deepEqual(await f.ok(archiveRoute),archived);
});

const samplePath=process.env.LAYERSCENE_TEST_ADAPTATION_SAMPLE;
test('官职实图中独立返回素材、主体和文字在三画幅实际合成并按安全区重新确认',{skip:!samplePath},async t=>{
 const source=await readFile(samplePath);
 assert.equal(sha(source),'43c61d4b5d953aa5761312da99d064b72015ec94ae303af04d4b42edfa6af51f');
 const f=await fixture(t,{source});
 const browser=await f.openBrowser();
 assert.ok(browser,'本机可运行隔离 Edge');
 await browser.call('Page.navigate',{url:f.origin+'/batch-workbench'});
 await browser.wait("document.querySelector('meta[name=editor-token]')!==null");
 const boxes=[[33,20,107,86],[440,353,581,462],[754,455,917,474]];
 const sourceUrl=`/api/batch-workbench/${f.batch.id}/sources/${f.item.sources[0].id}/image`;
 const crops=await browser.evaluate(`(async()=>{
  const image=new Image();image.src=${JSON.stringify(sourceUrl)};await image.decode();
  return ${JSON.stringify(boxes)}.map(([x,y,right,bottom])=>{
   const c=document.createElement('canvas');c.width=right-x;c.height=bottom-y;
   c.getContext('2d').drawImage(image,x,y,c.width,c.height,0,0,c.width,c.height);
   return c.toDataURL().split(',')[1];
  });
 })()`);
 const names=['返回','官职主体宝箱','官阶面板'];
 const layers=boxes.map(([x,y,right,bottom],index)=>({
  name:names[index],png:Buffer.from(crops[index],'base64'),
  x:(1280-1672*(720/941))/2+x*(720/941),y:y*(720/941),width:(right-x)*(720/941),height:(bottom-y)*(720/941)
 }));
 layers.push({name:'官阶数值',role:'value',content:'主簿 100',style:{fontFamily:'sans-serif',fontSize:24,color:'#00ff00'},
  x:580,y:320,width:110,height:26});
 const {page,route}=await f.attach({layers});
 await browser.call('Page.navigate',{url:`${f.origin}/batch-workbench?batchId=${f.batch.id}`});
 const click=selector=>browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
 const change=(selector,value)=>browser.evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await browser.wait("!!document.querySelector('#batch-layout-adaptation')");
 await click('#batch-layout-adaptation');
 await browser.wait("document.querySelector('#adaptation-current-image')?.naturalWidth===1280");
 await change('#adaptation-region','top');
 await change('#adaptation-scale','cover');
 await change('#adaptation-anchor-x','center');
 await change('#adaptation-anchor-y','center');
 await click('#adaptation-safe-use');
 await click('#adaptation-save-rule');
 await browser.wait("document.querySelector('[data-adaptation-issue=viewport-clip]')?.disabled===false&&document.querySelector('[data-adaptation-issue=viewport-clip]').textContent.includes('返回')");
 const before=await f.ok(route);
 await click('[data-adaptation-issue=viewport-clip]');
 await browser.wait("!!document.querySelector('.batch-adaptation-highlight')");
 assert.equal(await browser.evaluate("document.querySelector('#adaptation-region').value"),'top');
 assert.ok(await browser.evaluate("document.querySelector('#batch-layout-confirm').disabled"));
 await change('#adaptation-scale','fixed');
 await change('#adaptation-anchor-x','start');
 await change('#adaptation-anchor-y','start');
 await click('#adaptation-safe-use');
 await click('#adaptation-save-rule');
 await browser.wait("!document.querySelector('[data-adaptation-issue]')&&!document.querySelector('#adaptation-save-rule')?.disabled");
 await click('#adaptation-viewport-typical-1');
 await change('#adaptation-safe-left','52');
 await change('#adaptation-safe-top','28');
 await click('#adaptation-save-safe');
 await browser.wait("document.querySelector('#adaptation-safe-left')?.value==='52'&&document.querySelector('#adaptation-current-image')?.naturalHeight===800&&!document.querySelector('#adaptation-save-safe')?.disabled");
 await click('#adaptation-viewport-typical-2');
 await browser.wait("document.querySelector('#adaptation-current-image')?.naturalWidth===1560");
 const checkbox=`#batch-layout-pages input[data-adaptation-select="${page.itemId}"]`;
 await browser.wait(`document.querySelector('${checkbox}')?.disabled===false`);
 await click(checkbox);
 await click('#batch-layout-confirm');
 await browser.wait("document.querySelector('#batch-layout-status').textContent.includes('已确认所选页面的还原与适配')");
 const confirmed=(await f.ok(f.layout)).pages[0];
 const archive=await f.ok(route+'?confirmationId='+confirmed.adaptation.confirmationId);
 const evidence=process.env.LAYERSCENE_TEST_ADAPTATION_EVIDENCE,verification=[];
 if(evidence)await mkdir(evidence,{recursive:true});
 for(const {id,width,height,layers} of archive.viewports){
  const file=archive.previews.find(item=>item.viewportId===id);
  const bytes=await f.ok(file.url);
  assert.equal(sha(bytes),file.sha256);
  const marker=archive.assignments.find(item=>item.name==='官阶数值');
  const back=archive.assignments.find(item=>item.name==='返回');
  const content=archive.assignments.find(item=>item.name==='官职主体宝箱');
  const [text,returnControl,subject]=[marker,back,content].map(item=>layers.find(layer=>layer.instanceId===item.instanceId));
  const pixels=await browser.evaluate(`(async()=>{
   const image=new Image();image.src=${JSON.stringify(file.url)};await image.decode();
   const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
   const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
   const [r,g,b,a]=ctx.getImageData(${Math.floor(returnControl.x+26)},${Math.floor(returnControl.y+18)},1,1).data;
   const text=ctx.getImageData(${Math.floor(text.x)},${Math.floor(text.y)},${Math.floor(text.width)},${Math.floor(text.height)}).data;
   let glyphs=0;for(let i=0;i<text.length;i+=4)if(text[i+1]>220&&text[i]<30&&text[i+2]<30&&text[i+3]>240)glyphs++;
   const chest=ctx.getImageData(${Math.floor(subject.x+subject.width/2)},${Math.floor(subject.y+subject.height/2)},1,1).data[3];
   return {width:image.width,height:image.height,r,g,b,a,glyphs,chest,empty:ctx.getImageData(image.width-1,image.height-1,1,1).data[3]};
  })()`);
  assert.deepEqual([pixels.width,pixels.height],[width,height]);
  assert.ok(pixels.r>150&&pixels.r>pixels.b&&pixels.a===255,JSON.stringify(pixels));
  assert.ok(pixels.glyphs>20&&pixels.chest===255&&pixels.empty===0,JSON.stringify(pixels));
  const name=`官职-${width}x${height}.png`;
  if(evidence)await writeFile(join(evidence,name),bytes);
  verification.push({file:name,viewportId:id,sha256:file.sha256,pixels});
 }
 if(evidence)await writeFile(join(evidence,'实测记录.json'),JSON.stringify({source:archive.source,designSize:archive.designSize,
  conversion:archive.conversion,versionId:archive.versionId,confirmationId:archive.id,reviewDigest:archive.reviewDigest,
  componentEvidence:{kind:'官职实图局部取样',regions:boxes,text:'可编辑主簿 100'},
  before:before.viewports.map(({id,issues})=>({id,issues})),after:archive.viewports,rules:archive.rules,verification},null,2));
});

test('窄屏仅平移可安全放入的默认锚点整组，保留设计、锁定、自定义和遮挡提示',()=>{
 const designSize={width:1280,height:720};
 const layers=[
  {id:'plate',name:'资源底板',type:'image',x:390,y:10,width:300,height:45,z:1,restorationMember:{key:'panel'}},
  {id:'label',name:'数量',type:'text',x:420,y:20,width:100,height:20,z:2,restorationMember:{owner:'panel'}}
 ].map(l=>({...l,effectiveVisible:true}));
 const version={designSize,source:designSize,layout:{...designSize,layers,groups:[]}};
 const sizes={'typical-1':{width:420,height:300}},safeAreas={'typical-1':{left:10,right:10,top:0,bottom:0}};
 const preview=(options={})=>buildAdaptationReview({},{adaptationRules:{sizes,safeAreas,...options}},version);
 const result=preview(),small=result.viewports[1];
 assert.deepEqual(small.issues,[]);
 assert.deepEqual(small.layers.map(l=>l.x),[10,40]);
 assert.deepEqual(result.viewports[0].layers.map(l=>l.x),[390,420]);
 assert.deepEqual(layers.map(l=>l.x),[390,420]);
 const custom=preview({assignments:{plate:'top'}});
 assert.ok(custom.viewports[1].issues.some(i=>i.kind==='viewport-clip'));
 assert.ok(preview({rules:{top:{anchorX:'center'}}}).viewports[1].issues.length);
 layers[1].effectiveLocked=true;
 const locked=preview();
 assert.notEqual(result.reviewDigest,locked.reviewDigest);
 assert.ok(locked.viewports[1].issues.length);
 delete layers[1].effectiveLocked;
 layers.push({id:'back',name:'返回',type:'image',x:45,y:20,width:60,height:20,z:3,effectiveVisible:true});
 assert.ok(preview().viewports[1].issues.some(i=>i.kind==='viewport-clip'));
});
