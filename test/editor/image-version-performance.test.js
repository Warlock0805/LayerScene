import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {availableParallelism,cpus,tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {deflateSync} from 'node:zlib';
import {createEditorServer} from '../../src/editor/server.js';
import {delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';

const mode=process.env.LAYERSCENE_IMAGE_VERSION_PERF;
const cases=[
 {name:'常规多层',width:1280,height:720,extraImages:5,assetSize:128,branches:4},
 {name:'4K 多层',width:3840,height:2160,extraImages:21,assetSize:512,branches:24},
];

function samplesPng(width,height,fill){
 function chunk(type,data){
  const body=Buffer.concat([Buffer.from(type),data]),result=Buffer.alloc(data.length+12);
  let crc=0xffffffff;
  for(const byte of body){
   crc^=byte;
   for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  result.writeUInt32BE(data.length);
  body.copy(result,4);
  result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);
  return result;
 }
 const header=Buffer.alloc(13),stride=4*width+1,rows=Buffer.alloc(height*stride);
 header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const color=fill(x,y);
  if(color===null)continue;
  const offset=y*stride+1+4*x;
  rows[offset]=color[0];rows[offset+1]=color[1];rows[offset+2]=color[2];rows[offset+3]=color[3];
 }
 return Buffer.concat([
  Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0)),
 ]).toString('base64');
}

async function fixture(t,sample){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-image-version-performance-')));
 let browser,server;
 t.after(async()=>{
  if(browser){await browser.close();await delay(300);}
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 const opened=await startTestServer(()=>createEditorServer({root:join(root,'projects'),codex:{
  routing:false,threadId:'00000000-0000-0000-0000-000000000001',
  transport:{async submit(){throw new Error('性能夹具只使用本机素材。');}},
 }}));
 server=opened.server;
 const saveDurations=[];
 server.on('request',(req,res)=>{
  if(req.method!=='POST'||!req.url.endsWith('/save'))return;
  const start=performance.now();
  res.once('finish',()=>saveDurations.push(rounded(performance.now()-start)));
 });
 const {origin}=opened;
 const token=(await(await fetch(origin,{signal:AbortSignal.timeout(8000)})).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const result=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
  if(!result.ok)assert.fail(JSON.stringify({path,status:result.status,response:await result.text()}));
  return result;
 }
 const ok=async(path,body)=>(await call(path,body)).json();
 const {width,height}=sample,scale=width/640;
 const project=await ok('/api/projects',{name:sample.name,width,height});
 const projectId=project.id,pageId=project.pages[0].id,base='/api/projects/'+projectId;
 for(let i=1;i<sample.pages;i++)await ok(base+'/pages',{operationId:randomUUID(),name:'界面 '+i,width,height});
 const route=base+'/pages/'+pageId+'/image-version-canvas';
 const sourceUpload=(name,png,canvasAction)=>ok(base+'/references',{pageId,name,role:'structure',png,canvasAction});
 const dark=[25,35,50,255],red=[224,48,32,255],blue=[16,112,240,255],magenta=[255,0,255,255];
 await sourceUpload('历史对照.png',samplesPng(320,180,()=>dark),'append');
 const {currentOriginalId:referenceId}=await ok(route);
 const path=(nodeId,versionId=nodeId)=>route+'/nodes/'+nodeId+'/versions/'+versionId;
 const basePng=samplesPng(width,height,(x,y)=>x>=20*scale&&x<120*scale&&y>=20*scale&&y<112*scale?red:null);
 await sourceUpload('分层性能底图.png',basePng,'replace');
 const {currentOriginalId:nodeId}=await ok(route);
 assert.notEqual(referenceId,nodeId);
 const oldRoute=path(referenceId),old=(await ok(oldRoute+'/layers')).layout.layers;
 for(let i=0;i<sample.branches;i++){
  await ok(oldRoute+'/branch',{operationId:randomUUID(),layers:old});
 }
 const start=(await ok(path(nodeId)+'/layers')).layout.layers;
 const imageInputs=[],imageLayers=[];
 function image(name,png,{x,y,width,height,rotation=0,visible=true}){
  const id=randomUUID();
  imageInputs.push({id,png});
  imageLayers.push({id,type:'image',componentId:id,versionId:id,name,x:x*scale,y:y*scale,width:width*scale,
   height:height*scale,rotation,visible});
 }
 image('顺时针旋转的蓝条',samplesPng(64,64,()=>blue),{x:200,y:72,width:120,height:40,rotation:90});
 const translucent=[245,140,10,128],opaque=[245,140,10,255];
 image('透明和半透明边缘',samplesPng(64,64,(x,y)=>{
  if(x<8||x>=56||y<8||y>=56)return null;
  return x<21?translucent:opaque;
 }),{x:40,y:130,width:96,height:60});
 image('隐藏的洋红色图层',samplesPng(64,64,()=>magenta),{x:430,y:102,width:110,height:54,visible:false});
 for(let i=0;i<sample.extraImages;i++){
  const color=[64+i*3,55+i*2,112-i,215],accent=[179-i,145-i,58+i,255];
  image('独立纹理 '+(i+1),samplesPng(sample.assetSize,sample.assetSize,(x,y)=>{
   if(x<4||y<4)return null;
   return ((x>>5)+(y>>5)+i)%2?color:accent;
  }),{x:12+(i%7)*88,y:207+Math.floor(i/7)*47,width:76,height:44,rotation:i%4?0:12});
 }
 const titleId=randomUUID(),text={id:titleId,type:'text',name:'独立绿色标题',content:'I',x:375*scale,y:24*scale,
  width:245*scale,height:74*scale,rotation:0,style:{color:'#00ff00',fontSize:48*scale}};
 const {node}=await ok(path(nodeId)+'/save',{operationId:randomUUID(),images:imageInputs,layers:[...start,...imageLayers,text]});
 const snapshot=await ok(path(nodeId,node.versionId)+'/layers'),graph=await ok(route);
 assert.equal(graph.currentOriginalId,nodeId);
 assert.equal(graph.nodes.length,sample.branches+2);
 assert.deepEqual([snapshot.layout.width,snapshot.layout.height],[width,height]);
 assert.equal(snapshot.layout.layers.filter(layer=>layer.type==='image'&&layer.effectiveVisible).length,sample.extraImages+3);
 assert.equal(new Set(snapshot.assets.map(asset=>asset.sha256)).size,sample.extraImages+4);
 assert.equal(snapshot.layout.layers.at(-1).content,'I');
 return {root,origin,projectId,pageId,referenceId,nodeId,titleId,node,route,path,snapshot,ok,saveDurations,
  openBrowser:async()=>{browser=await openIsolatedEdge(t,root);return browser;}};
}

function observePage(){
 if(window.imageVersionPerformance)return;
 performance.setResourceTimingBufferSize(2048);
 const measurements={requests:[],frames:[],thumbnailLoads:{},saveResult:null,installedAt:performance.now()};
 window.imageVersionPerformance=measurements;
 document.addEventListener('load',event=>{
  const image=event.target;
  if(image instanceof HTMLImageElement&&image.closest('.image-version-node')){
   const path=new URL(image.currentSrc||image.src).pathname;
   if(path.endsWith('/thumbnail'))measurements.thumbnailLoads[path]??=performance.now();
  }
 },true);
 const originalFetch=window.fetch.bind(window);
 window.fetch=(input,options)=>{
  const url=new URL(input instanceof Request?input.url:input,location.href);
  if(!url.pathname.includes('/image-version-canvas'))return originalFetch(input,options);
  const request={path:url.pathname,method:options?.method??'GET',startedAt:performance.now()};
  measurements.requests.push(request);
  return originalFetch(input,options).then(response=>{
   request.status=response.status;
   request.headersAt=performance.now();
   return response;
  });
 };
}

function readBrowserMeasurements(){
 const measurements=window.imageVersionPerformance;
 if(!measurements)throw new Error('当前文档的图版性能探针尚未初始化');
 const archived=performance.getEntriesByType('resource').filter(entry=>entry.initiatorType==='fetch'&&
  entry.startTime<measurements.installedAt&&entry.name.startsWith(location.origin+'/api/')).flatMap(entry=>{
  const path=new URL(entry.name).pathname;
  if(!path.includes('/image-version-canvas'))return [];
  // 早于探针的缩略图合成请求来自 fetch，卡片的缩略图 GET 由 img 加载。
  const method=path.endsWith('/thumbnail')?'POST':'GET';
  return [{path,method,status:entry.responseStatus||undefined,startedAt:entry.startTime,headersAt:entry.responseStart}];
 });
 return {...measurements,requests:[...archived,...measurements.requests]};
}

function monitorFrames(){
 const data=window.imageVersionPerformance;
 data.frames=[];
 data.reloads=0;
 data.coveredDetails=0;
 document.addEventListener('load',event=>{
  if(document.querySelector('#node-layer-editor')?.open&&event.target.matches?.('#image-version-detail .image-version-large'))data.coveredDetails++;
 },true);
 document.querySelector('#node-layer-design').addEventListener('load',event=>{
  if(event.target instanceof HTMLImageElement)data.reloads++;
 },true);
 data.recordFrames=true;
 let last=performance.now();
 function frame(){
  if(!data.recordFrames)return;
  const now=performance.now();
  data.frames.push(now-last);
  last=now;
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
}

function clickSaveAndRecordFeedback(){
 const data=window.imageVersionPerformance,status=document.querySelector('#node-layer-status');
 const save=document.querySelector('#node-layer-save');
 if(save.disabled)throw new Error('分层编辑尚不可保存');
 const startedAt=performance.now();
 data.saveResult=null;
 const watcher=new MutationObserver(()=>{
  const message=status.textContent;
  if(message==='图层已保存。'||message.startsWith('保存失败')){
   watcher.disconnect();
   clearTimeout(timeout);
   data.saveResult={startedAt,feedbackMs:performance.now()-startedAt,message};
  }
 });
 const timeout=setTimeout(()=>watcher.disconnect(),12000);
 watcher.observe(status,{subtree:true,childList:true,characterData:true});
 save.click();
}

function currentImage(selector,expectedPath){
 const image=document.querySelector(selector);
 if(!image?.complete||!image.naturalWidth||image.hidden)return null;
 if(expectedPath&&new URL(image.currentSrc||image.src).pathname!==expectedPath)return null;
 const loadedAt=expectedPath?window.imageVersionPerformance?.thumbnailLoads[expectedPath]:null;
 return {readyAt:loadedAt??performance.now(),clock:loadedAt===undefined||loadedAt===null?'DOM 就绪轮询':'图片加载事件',
  width:image.naturalWidth,height:image.naturalHeight};
}

function browserState(){
 const status=id=>document.getElementById(id)?.textContent;
 const box=id=>{
  const node=document.getElementById(id);
  if(!node)return null;
  const {x,y,width,height}=node.getBoundingClientRect();
  return {x,y,width,height,open:node.open,hidden:node.hidden};
 };
 const picture=image=>({
  path:image.currentSrc?.startsWith('blob:')?'blob':image.currentSrc?new URL(image.currentSrc).pathname.slice(-76):null,
  complete:image.complete,width:image.naturalWidth,hidden:image.hidden,
 });
 const requestSummary=(window.imageVersionPerformance?.requests??[]).slice(-10).map(request=>({
  method:request.method,endpoint:request.path.split('/').at(-1),status:request.status,
 }));
 return {document:document.readyState,visibility:document.visibilityState,viewport:[innerWidth,innerHeight],
  cards:document.querySelectorAll('.image-version-node').length,
  graph:box('image-version-canvas'),editor:box('node-layer-editor'),compare:box('image-version-compare-dialog'),
  saveStatus:status('node-layer-status'),compareStatus:[status('image-version-compare-left-status'),status('image-version-compare-right-status')],
  pictures:[...document.querySelectorAll('#image-version-compare-images img,.image-version-node[aria-pressed="true"] img')].map(picture),
  requests:requestSummary};
}

function samplePixels(selector){
 const image=document.querySelector(selector),canvas=document.createElement('canvas');
 const xs=x=>Math.floor(x*image.naturalWidth/640),ys=y=>Math.floor(y*image.naturalHeight/360);
 const context=canvas.getContext('2d',{willReadFrequently:true});
 function read(x,y,width,height){
  canvas.width=width;
  canvas.height=height;
  context.drawImage(image,x,y,width,height,0,0,width,height);
  return context.getImageData(0,0,width,height);
 }
 const point=(x,y)=>Array.from(read(xs(x),ys(y),1,1).data);
 const evidence={
  marker:point(40,40),rotated:point(260,46),rotationOutside:point(213,92),hidden:point(470,122),
  transparent:point(44,158),translucent:point(64,158),opaque:point(105,158),
 };
 const region=read(xs(375),ys(24),xs(245),ys(74)),columns=Array(region.width).fill(false);
 for(let x=0;x<region.width;x++)for(let y=0;y<region.height;y++){
  const offset=(y*region.width+x)*4;
  if(region.data[offset]<68&&region.data[offset+1]>152&&region.data[offset+2]<68&&region.data[offset+3]>128)columns[x]=true;
 }
 let glyphs=0;
 for(let index=0;index<columns.length;index++)if(columns[index]&&!columns[index-1])glyphs++;
 return {size:[image.naturalWidth,image.naturalHeight],glyphs,...evidence};
}

function assertPixels(evidence,width,height,glyphs=4){
 assert.deepEqual(evidence.size,[width,height]);
 assert.deepEqual(evidence.marker,[224,48,32,255]);
 assert.deepEqual(evidence.rotated,[16,112,240,255]);
 for(const sample of ['rotationOutside','hidden','transparent']){
  assert.deepEqual(evidence[sample],[0,0,0,0],sample);
 }
 assert.deepEqual(evidence.opaque,[245,140,10,255]);
 const alpha=evidence.translucent;
 assert.ok(alpha[0]>235&&alpha[1]>130&&alpha[2]<20&&alpha[3]>=120&&alpha[3]<=136,JSON.stringify(alpha));
 assert.equal(evidence.glyphs,glyphs,'最终普通文字字形应同时出现在缩略和全屏预览');
}

function setupGestureProbe(){
 const viewport=document.querySelector('#image-version-viewport'),surface=document.querySelector('#image-version-nodes');
 const bounds=viewport.getBoundingClientRect();
 const points=[.12,.23,.37,.51,.68,.82].flatMap(y=>[.12,.24,.39,.55,.74,.86].map(x=>({
  x:Math.round(bounds.left+bounds.width*x),y:Math.round(bounds.top+bounds.height*y),
 })));
 const point=points.find(({x,y})=>{
  const target=document.elementFromPoint(x,y);
  return target===viewport||target===surface;
 });
 if(!point)throw new Error('图版画布缺少可拖动的空白位置');
 const data=window.imageVersionPerformance;
 data.gestures={};
 function measure(type,name){
  viewport.addEventListener(type,()=>{
   const before=surface.style.transform,startedAt=performance.now();
   const record=data.gestures[name]={nextFrameMs:null};
   requestAnimationFrame(()=>{
    record.nextFrameMs=performance.now()-startedAt;
   });
   setTimeout(()=>{
    record.eventToStyleMs=performance.now()-startedAt;
    record.changed=surface.style.transform!==before;
   },0);
  },{once:true,capture:true});
 }
 measure('pointermove','pan');
 measure('wheel','zoom');
 return point;
}

function bounded(label,run,limit=6000){
 let timer;
 const expiry=new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(new Error(label+' 等待超过 '+limit+' ms')),limit);
 });
 return Promise.race([Promise.resolve().then(run),expiry]).finally(()=>clearTimeout(timer));
}

function browserProbe(browser){
 const call=(method,params)=>bounded('CDP '+method,()=>browser.call(method,params));
 const evaluate=(expression,label='读取页面状态')=>bounded('CDP Runtime.evaluate / '+label,()=>browser.evaluate(expression));
 const within=(fn,...args)=>evaluate('('+fn.toString()+')('+args.map(value=>JSON.stringify(value)).join(',')+')',fn.name);
 async function poll(label,probe,limit=10000){
  const deadline=Date.now()+limit;
  do{
   const result=await probe();
   if(result)return result;
   await delay(40);
  }while(Date.now()<deadline);
  throw new Error(label+' 等待超过 '+limit+' ms');
 }
 const wait=(label,expression,limit)=>poll(label,()=>evaluate(expression,label),limit);
 const image=(selector,path)=>poll('图像已解码 '+selector,()=>within(currentImage,selector,path??null),18000);
 return {call,evaluate,within,poll,wait,image};
}

function hitPoint(selector){
 const element=document.querySelector(selector);
 if(!element||element.disabled)return null;
 const bounds=element.getBoundingClientRect();
 const viewport=element.matches('.image-version-node')?
  document.getElementById('image-version-viewport').getBoundingClientRect():{left:0,top:0,right:innerWidth,bottom:innerHeight};
 const left=Math.max(bounds.left,viewport.left,0),top=Math.max(bounds.top,viewport.top,0),
  right=Math.min(bounds.right,viewport.right,innerWidth),bottom=Math.min(bounds.bottom,viewport.bottom,innerHeight);
 if(left>=right||top>=bottom)return null;
 for(const row of [.5,.2,.8])for(const column of [.5,.2,.8]){
  const x=left+(right-left)*column,y=top+(bottom-top)*row;
  if(element.contains(document.elementFromPoint(x,y)))return {x,y};
 }
 return null;
}

async function press(browser,selector){
 const point=await browser.within(hitPoint,selector);
 assert.ok(point,'控件应有可点击区域 '+selector);
 await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
 await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',buttons:0,clickCount:1});
}

function setText(text){
 const input=document.querySelector('#node-layer-text');
 if(input.disabled)throw new Error('分层文字输入不可操作');
 input.value=text;
 input.dispatchEvent(new Event('input',{bubbles:true}));
}

function stageTrace(sample){
 let current;
 return {
  get current(){return current;},
  async step(label,run,limit){
   current=label;
   const startedAt=performance.now();
   process.stderr.write('[图版性能] '+sample+' 开始 '+label+'\n');
   const result=await bounded(label,run,limit);
   process.stderr.write('[图版性能] '+sample+' 完成 '+label+' '+rounded(performance.now()-startedAt)+' ms\n');
   return result;
  },
 };
}
const card=nodeId=>'#image-version-node-'+nodeId;
const visible=selector=>'Boolean(document.querySelector('+JSON.stringify(selector)+')?.getClientRects().length)';
const rounded=value=>Math.round(10*value)/10;

function addressFor(fixture){
 const address=new URL(fixture.origin);
 address.search=new URLSearchParams({projectId:fixture.projectId,pageId:fixture.pageId,view:'versions',canvas:randomUUID()});
 return address.href;
}

for(const sample of cases){
 test(sample.name+'图版性能素材与版次可以从临时工程读取',{
  skip:mode!=='setup'?'设置 LAYERSCENE_IMAGE_VERSION_PERF=setup 只检查 HTTP 布置':false,
 },async t=>{
  const f=await fixture(t,sample);
  const {node}=await f.ok(f.path(f.nodeId,f.node.versionId)+'/save',{
   operationId:randomUUID(),layers:f.snapshot.layout.layers.map(layer=>layer.id===f.titleId?{...layer,content:'IIII'}:layer),
  });
  const after=await f.ok(f.path(f.nodeId,node.versionId)+'/layers');
  assert.equal(after.layout.layers.at(-1).content,'IIII');
  assert.equal((await f.ok(f.route)).nodes.length,sample.branches+2);
  t.diagnostic(JSON.stringify({sample:sample.name,layout:[sample.width,sample.height],layers:after.layout.layers.length,
   assets:after.assets.length,branches:sample.branches}));
 });

 test(sample.name+'图版端到端分层保存、缩略图缓存、拖移缩放与全屏像素',{
  skip:mode!=='browser'?'设置 LAYERSCENE_IMAGE_VERSION_PERF=browser 进行隔离 Edge 验收':false,
  timeout:180000,
 },async t=>{
  const trace=stageTrace(sample.name),step=trace.step;
  let browser;
  try{
   const f=await step('布置本机工程',()=>fixture(t,sample),15000);
   const native=await step('启动独立 Edge',f.openBrowser,16000);
   if(!native)return;
   browser=browserProbe(native);
   const version=await step('读取 Edge 版本',()=>browser.call('Browser.getVersion'));
   const width=1440,height=920,main=card(f.nodeId),thumbnail=main+' img';
   await step('配置窗口及计时监听',async()=>{
    await browser.call('Page.enable');
    await browser.call('Page.bringToFront');
    await browser.call('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:height,deviceScaleFactor:1,mobile:false});
    const probe=await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observePage.toString()+')()'});
    assert.ok(probe.identifier,'Edge 应登记新文档计时探针');
   });
   async function openCanvas(label){
    const url=addressFor(f);
    await step(label,async()=>{
     const result=await browser.call('Page.navigate',{url});
     assert.equal(result.errorText,undefined);
     const address='location.href==='+JSON.stringify(url);
     await browser.wait('目标文档已加载',address+'&&document.readyState!=="loading"');
     await browser.within(observePage);
     await browser.wait('目标地址的图版可见',address+'&&'+visible(main));
     await press(browser,'#image-version-locate-original');
    },18000);
   }
   await openCanvas('打开并定位当前分层图版');
   const initialThumbnail=f.path(f.nodeId,f.node.versionId)+'/thumbnail';
   const cold=await step('冷缩略图完成解码',()=>browser.image(thumbnail,initialThumbnail),20000);
   const {requests:coldRequests}=await browser.within(readBrowserMeasurements);
   const coldPath=coldRequests.find(item=>item.path===initialThumbnail&&item.method==='POST');
   assert.ok(coldPath&&(coldPath.status===undefined||coldPath.status===200),'冷缩略图应经过真实合成');
   const initial=(await f.ok(f.route)).nodes.find(node=>node.id===f.nodeId);
   assert.equal(initial.preview.thumbnailUrl,initialThumbnail,'冷缩略图已落盘供工程重开');

   await step('从节点详情进入分层编辑',async()=>{
    await press(browser,'#image-version-node-'+f.nodeId);
    await browser.image('#image-version-detail .image-version-large');
    await press(browser,'#image-version-open-layered-node');
    await browser.wait('分层编辑按钮可用','document.querySelector("#node-layer-editor").open&&!document.querySelector("#node-layer-save").disabled');
    assert.equal(await browser.evaluate('document.querySelector("#node-layer-text").value'),'I');
    await browser.wait('可见图片已加载','[...document.querySelectorAll("#node-layer-design img")].every(image=>image.complete&&image.naturalWidth)');
    await browser.within(monitorFrames);
   },18000);
   const saves=[];
   f.saveDurations.length=0;
   for(const text of ['II','III','IIII']){
    saves.push(await step('普通保存 '+text,async()=>{
     await browser.within(setText,text);
     await browser.within(clickSaveAndRecordFeedback);
     const feedback=await browser.poll('分层保存反馈',()=>browser.evaluate('imageVersionPerformance.saveResult','读取分层保存反馈'));
     assert.equal(feedback.message,'图层已保存。');
     await browser.wait('保存按钮恢复操作','!document.querySelector("#node-layer-save").disabled');
     return feedback;
    },18000));
   }
   await step('返回图版画布',async()=>{
    await press(browser,'#node-layer-return');
    await browser.wait('分层编辑已关闭','!document.querySelector("#node-layer-editor").open');
   },18000);

   const last=saves.at(-1),{nodes}=await f.ok(f.route);
   const latest=nodes.find(node=>node.id===f.nodeId),latestRoute=f.path(f.nodeId,latest.versionId);
   assert.notEqual(latest.versionId,f.node.versionId);
   assert.equal(nodes.length,sample.branches+2);
   const after=await f.ok(latestRoute+'/layers');
   assert.equal(after.layout.layers.at(-1).content,'IIII');
   const pendingAtGesture=await browser.evaluate(
    '!document.querySelector('+JSON.stringify(thumbnail)+')?.complete||document.querySelector('+JSON.stringify(thumbnail)+')?.naturalWidth===0',
   );
   await step('拖移与缩放图版画布',async()=>{
    const point=await browser.within(setupGestureProbe);
    await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
    await browser.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+36,y:point.y+28,button:'left',buttons:1});
    await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+36,y:point.y+28,button:'left',buttons:0,clickCount:1});
    await browser.call('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY:-116});
    const response=await browser.poll('拖移及缩放反馈',()=>browser.evaluate('(()=>{const {pan,zoom}=imageVersionPerformance.gestures;return Number.isFinite(pan?.eventToStyleMs)&&Number.isFinite(zoom?.eventToStyleMs)?{pan,zoom}:null})()'));
    assert.equal(response.pan.changed,true,'拖移应改变图版视口');
    assert.equal(response.zoom.changed,true,'滚轮应改变图版视口');
   },18000);

   const sourcePath=latestRoute+'/thumbnail';
   const latestPreview=await step('最新版缩略图解码及像素核对',async()=>{
    const detail='#image-version-detail .image-version-large';
    await browser.image(detail);
    const painted=await browser.image(thumbnail,sourcePath);
    await browser.evaluate('imageVersionPerformance.recordFrames=false');
    assertPixels(await browser.within(samplePixels,detail),sample.width,sample.height);
    await press(browser,'#image-version-locate-original');
    const pixels=await browser.within(samplePixels,thumbnail);
    assertPixels(pixels,320,180);
    const measurements=await browser.within(readBrowserMeasurements);
    return {painted,pixels,measurements};
   },24000);
   const {painted,pixels:thumbEvidence,measurements:browserData}=latestPreview;

   await step('从图版详情选择全屏对照',async()=>{
    await press(browser,main);
    await browser.wait('图版详情可发起对比',visible('#image-version-compare-start'));
    await press(browser,'#image-version-compare-start');
    await browser.wait('对比选图提示已出现','!document.querySelector("#image-version-compare-choose").hidden');
    await press(browser,'#image-version-fit');
    await press(browser,card(f.referenceId));
    await browser.wait('全屏对比已打开','document.querySelector("#image-version-compare-dialog")?.open===true');
   },20000);
   const fullEvidence=await step('全屏覆盖与两侧图像解码',async()=>{
    await Promise.all([browser.image('#image-version-compare-left-image'),browser.image('#image-version-compare-right-image')]);
    const frame=await browser.evaluate('(()=>{const r=document.querySelector("#image-version-compare-dialog").getBoundingClientRect();return {width:r.width,height:r.height,innerWidth,innerHeight};})()');
    assert.ok(Math.abs(frame.width-frame.innerWidth)<=2&&Math.abs(frame.height-frame.innerHeight)<=2,JSON.stringify(frame));
    assert.equal(await browser.evaluate('document.querySelector("#image-version-compare-left-version").textContent'),'图版 '+latest.versionId);
    const pixels=await browser.within(samplePixels,'#image-version-compare-left-image');
    assertPixels(pixels,sample.width,sample.height);
    return pixels;
   },25000);
   await step('关闭对比并恢复原节点',async()=>{
    await press(browser,'#image-version-compare-close');
    await browser.wait('已回到图版画布','!document.querySelector("#image-version-compare-dialog").open');
    assert.equal(await browser.evaluate('document.querySelector('+JSON.stringify(main)+').getAttribute("aria-pressed")'),'true');
   },18000);

   await openCanvas('新地址重开同一工程');
   const cache=await step('读取落盘缩略图缓存',()=>browser.image(thumbnail,sourcePath),20000);
   const {requests:cacheRead}=await browser.within(readBrowserMeasurements);
   assert.equal(cacheRead.some(item=>item.path===sourcePath&&item.method==='POST'),false,'重开应读取已存缩略图');
   assert.equal(cacheRead.some(item=>item.path===latestRoute+'/layers'),false,'读取已存缩略图无需打开布局');
   const visibleAssets=new Set(f.snapshot.assets.map(asset=>asset.url));
   const assetReads=requests=>new Set(requests.filter(item=>visibleAssets.has(item.path)).map(item=>item.path)).size;
   const coldLayout=coldRequests.find(item=>item.path===f.path(f.nodeId,f.node.versionId)+'/layers');
   const savesSent=browserData.requests.filter(item=>item.method==='POST'&&item.path.endsWith('/save')&&item.status===200);
   assert.equal(savesSent.length,saves.length,'三次按顺序点击应分别保存并返回成功反馈');
   assert.equal(f.saveDurations.length,saves.length);
   const writes=browserData.requests.filter(item=>item.startedAt>=saves[0].startedAt&&item.method==='POST'&&
    item.path.startsWith(f.route+'/nodes/'+f.nodeId+'/')&&item.path.endsWith('/thumbnail'));
   const latestAssetReads=browserData.requests.filter(item=>item.startedAt>=savesSent.at(-1).headersAt&&visibleAssets.has(item.path));
   const {gestures}=browserData;
   const gestureTiming=record=>({eventToStyleMs:rounded(record.eventToStyleMs),
    nextFrameMs:Number.isFinite(record.nextFrameMs)?rounded(record.nextFrameMs):null});
   const report={
    sample:sample.name,editor:[width,height],layout:[sample.width,sample.height],nodes:nodes.length,
    layers:after.layout.layers.length,distinctAssets:visibleAssets.size,browser:version.product,
    cpu:cpus()[0]?.model,availableParallelism:availableParallelism(),
    saved:saves.map((save,index)=>({serverMs:f.saveDurations[index],responseMs:rounded(savesSent[index].headersAt-save.startedAt),
     feedbackMs:rounded(save.feedbackMs),...(index?{afterPreviousSaveMs:rounded(save.startedAt-saves[index-1].startedAt)}:{})})),
    latestThumbnailAfterSaveMs:rounded(painted.readyAt-last.startedAt),coldThumbnailAfterNavigationMs:rounded(cold.readyAt),
    cachedThumbnailAfterNavigationMs:rounded(cache.readyAt),
    coldThumbnailAfterLayoutRequestMs:coldLayout?rounded(cold.readyAt-coldLayout.startedAt):null,
    thumbnailReadinessClocks:{cold:cold.clock,latest:painted.clock,cached:cache.clock},
    initialAssetReads:assetReads(coldRequests),cachedAssetReads:assetReads(cacheRead),latestAssetReads:latestAssetReads.length,
    postSaveThumbnailWrites:writes.map(item=>({status:item.status,latest:item.path===sourcePath})),
    gestures:{pan:gestureTiming(gestures.pan),zoom:gestureTiming(gestures.zoom),previewPendingAtGesture:pendingAtGesture},
    frameGaps:{maximumMs:rounded(Math.max(0,...browserData.frames)),over50Ms:browserData.frames.filter(ms=>ms>50).length},
    thumbnailPixels:thumbEvidence,fullscreenPixels:fullEvidence,reloads:browserData.reloads,coveredDetails:browserData.coveredDetails,
   };
   t.diagnostic(JSON.stringify(report));
   assert.equal(report.reloads,0,'只改文字并连续保存时，编辑中的其他图片应保持显示');
   assert.equal(report.coveredDetails,0,'分层编辑期间不应反复加载被遮挡的原尺寸详情图');
   assert.equal(report.latestAssetReads,assetReads(latestAssetReads),'同时查看最新缩略图和详情时只需读一次各可见素材');
   assert.ok(report.frameGaps.maximumMs<150,'连续保存后返回画布时长帧应低于 150 ms');
  }catch(error){
   const state=await bounded('收集失败时浏览器状态',()=>browser?.within(browserState),1800).catch(()=>null);
   const detail=JSON.stringify({sample:sample.name,stage:trace.current,message:error.message,state});
   process.stderr.write('[图版性能] 失败 '+detail+'\n');
   throw new Error(detail,{cause:error});
  }

 });
}

// 在同一个工程上执行相同操作，第二次导航读取上一次保存的落盘缩略图。
for(const sample of [...cases,
 { ...cases[0],name:'大量分支',branches:80 },
 { ...cases[0],name:'多界面',pages:24 },
]){
 test(sample.name+'连续操作的冷开和缓存对照',{
  skip:mode!=='interaction'?'设置 LAYERSCENE_IMAGE_VERSION_PERF=interaction':false,timeout:180000,
 },async t=>{
  const f=await fixture(t,sample),edge=await f.openBrowser();
  if(!edge)return;
  const browser=browserProbe(edge),main=card(f.nodeId),thumbnail=main+' img';
  await browser.call('Page.enable');
  await browser.call('Page.bringToFront');
  await browser.call('Emulation.setDeviceMetricsOverride',{width:1440,height:920,deviceScaleFactor:1,mobile:false});
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observePage.toString()+')()'});
  const reports=[];
  let version=f.node.versionId;
  for(const cached of [false,true]){
   let peak=0;
   const sampleHeap=async()=>{peak=Math.max(peak,(await browser.call('Runtime.getHeapUsage')).usedSize);};
   const timer=setInterval(()=>sampleHeap().catch(()=>{}),75);
   try{
    const url=addressFor(f);
    await browser.call('Page.navigate',{url});
    await browser.wait('目标图版可用','location.href==='+JSON.stringify(url)+'&&'+visible(main));
    await press(browser,'#image-version-locate-original');
    const ready=await browser.evaluate('performance.now()');
    const path=f.path(f.nodeId,version)+'/thumbnail';
    const initial=await browser.image(thumbnail,path);
    const {requests}=await browser.within(readBrowserMeasurements);
    assert.equal(requests.some(item=>item.path===path&&item.method==='POST'),!cached);
    const start=await browser.evaluate('performance.now()');
    await delay(2000);
    const idle=await browser.evaluate("performance.getEntriesByType('resource').filter(e=>e.startTime>="+start+
     "&&e.startTime<"+(start+2000)+"&&new URL(e.name).pathname.startsWith('/api/')).length");
    const point=await browser.within(setupGestureProbe);
    const mouse=(type,position,buttons)=>browser.call('Input.dispatchMouseEvent',{type,...position,button:'left',buttons,clickCount:1});
    const drag=async({x,y},dx,dy)=>{
     await mouse('mousePressed',{x,y},1);
     await mouse('mouseMoved',{x:x+dx,y:y+dy},1);
     await mouse('mouseReleased',{x:x+dx,y:y+dy},0);
    };
    await drag(point,36,28);
    await browser.call('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY:-116});
    await browser.wait('平移和缩放均生效','imageVersionPerformance.gestures.pan?.changed&&imageVersionPerformance.gestures.zoom?.changed');
    const gestures=await browser.evaluate('imageVersionPerformance.gestures');
    await press(browser,'#image-version-locate-original');
    await browser.evaluate(`document.addEventListener('pointerup',()=>{
     imageVersionPerformance.down=performance.now();
    },true);
    document.addEventListener('pointerup',()=>imageVersionPerformance.drop.push(performance.now()-imageVersionPerformance.down));
    imageVersionPerformance.drop=[];true`);
    const before=await browser.evaluate(`document.querySelector('${main}').style.left`);
    for(let i=0;i<6;i++)await drag(await browser.within(hitPoint,main),12,0);
    const after=await browser.evaluate(`document.querySelector('${main}').style.left`);
    assert.notEqual(before,after);
    const drop=await browser.evaluate('imageVersionPerformance.drop');
    assert.equal(drop.length,6);
    const stable=await browser.within(toggleBranch,f.nodeId,f.referenceId,sample.branches);
    await press(browser,main);
    await browser.image('#image-version-detail .image-version-large');
    await browser.wait('详情图片操作区已就绪',visible('#image-version-compare-start'));
    await press(browser,'#image-version-open-layered-node');
    await browser.wait('分层可操作','document.querySelector("#node-layer-editor").open&&!document.querySelector("#node-layer-save").disabled');
    await browser.wait('可见图层的素材已显示','[...document.querySelectorAll("#node-layer-design img")].every(image=>image.naturalWidth)');
    const typing=await browser.within(editTitle,cached?'IIII':'II');
    const reloads=await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(imageVersionPerformance.reloads))))');
    await browser.within(clickSaveAndRecordFeedback);
    const save=await browser.wait('图层保存反馈','imageVersionPerformance.saveResult');
    assert.equal(save.message,'图层已保存。');
    await browser.wait('返回按钮恢复操作','!document.querySelector("#node-layer-return").disabled');
    await press(browser,'#node-layer-return');
    const latest=(await f.ok(f.route)).nodes.find(node=>node.id===f.nodeId);
    assert.notEqual(latest.versionId,version);
    version=latest.versionId;
    const preview=await browser.image(thumbnail,f.path(f.nodeId,version)+'/thumbnail');
    const pixels=await browser.within(samplePixels,thumbnail);
    assertPixels(pixels,320,180,cached?4:2);
    await sampleHeap();
    const median=values=>rounded(values.sort((a,b)=>a-b)[Math.floor(values.length/2)]);
    const report={sample:sample.name,cached,ready:rounded(ready),initial:rounded(initial.readyAt),idle,peak,
     pan:rounded(gestures.pan.eventToStyleMs),zoom:rounded(gestures.zoom.eventToStyleMs),
     drop:median(drop),typing:rounded(typing),reloads,stable,save:rounded(save.feedbackMs),thumb:rounded(preview.readyAt-save.startedAt)};
    reports.push(report);t.diagnostic(JSON.stringify(report));
   }finally{clearInterval(timer);}
  }
  if(sample.branches===80)await followBranch(browser,f,version,sample.branches,t);
  if(sample.pages)await verifyPageReturn(browser,f,version);
  for(const report of reports)assert.equal(report.reloads,0,'连续编辑普通文字时其余图片应保持显示');
  for(const report of reports)assert.ok(report.stable,'折叠、展开旁支时选定图版的键盘焦点、视口和连线应保持');
 });
}

function toggleBranch(main,reference,count){
 const card=document.getElementById('image-version-node-'+main),branch=document.getElementById('image-version-branch-'+reference);
 const surface=document.getElementById('image-version-nodes'),view=surface.style.transform;
 const lines=()=>Array.from(surface.querySelectorAll('path'),edge=>edge.getAttribute('d'));
 const before=lines();
 card.focus({preventScroll:true});
 branch.click();
 const collapsed=lines().length===0&&document.activeElement===card;
 document.getElementById(branch.id).click();
 return collapsed&&before.length===count&&JSON.stringify(lines())===JSON.stringify(before)&&
  document.activeElement===card&&card.getAttribute('aria-pressed')==='true'&&surface.style.transform===view;
}

function editTitle(text){
 const input=document.querySelector('#node-layer-text');
 input.focus();
 imageVersionPerformance.reloads=0;
 document.querySelector('#node-layer-design').addEventListener('load',()=>imageVersionPerformance.reloads++,true);
 const start=performance.now();
 for(let i=0;i<20;i++){
  input.value=i===19?text:'标题 '+i;
  input.dispatchEvent(new Event('input',{bubbles:true}));
 }
 if(document.activeElement!==input||input.value!==text)throw new Error('输入焦点或文字发生变化');
 return performance.now()-start;
}

async function followBranch(browser,f,version,branches,t){
 const main=card(f.nodeId),adopted=card(f.referenceId);
 await f.ok(f.path(f.referenceId)+'/adopt',{});
 await browser.wait('采用标记',`document.querySelector('${adopted}')?.innerText.includes('已采用')`);
 await browser.call('Emulation.setDeviceMetricsOverride',{width:420,height:900,deviceScaleFactor:1,mobile:false});
 // 窗口尺寸先更新，媒体查询的 change 事件随后收起遮挡工具栏的界面列表。
 await browser.wait('窄窗界面列表已收起','innerWidth===420&&innerHeight===900&&document.querySelector("#canvas-page-list").hidden');
 await press(browser,'#image-version-locate-original');
 await browser.image(main+' img',f.path(f.nodeId,version)+'/thumbnail');
 assertPixels(await browser.within(samplePixels,main+' img'),320,180);
 assert.ok(await browser.within(toggleBranch,f.nodeId,f.referenceId,branches));
 await press(browser,'#image-version-locate-adopted');
 assert.equal(await browser.evaluate(`document.querySelector('${adopted}').getAttribute('aria-pressed')`),'true');
 await press(browser,adopted);
 await browser.wait('采用节点可编辑',visible('#image-version-edit-whole'));
 await browser.evaluate('document.querySelector("#image-version-edit-whole").click()');
 await browser.wait('输入要求',visible('#image-version-edit-instructions'));
 const view=await browser.evaluate(`(()=>{
  const field=document.querySelector('#image-version-edit-instructions');
  field.focus();field.value='保留这个草稿';field.dispatchEvent(new Event('input',{bubbles:true}));
  return document.querySelector('#image-version-nodes').style.transform;
 })()`);
 const edits=f.route.replace('/image-version-canvas','/image-edits'),requestId=randomUUID(),attemptId=randomUUID();
 const source={nodeId:f.referenceId,versionId:f.referenceId};
 const {sha256}=await f.ok(edits+'/preview?'+new URLSearchParams(source));
 const check=async text=>{
  await browser.wait(text,`document.querySelector('#image-version-edit-task-${requestId}')?.textContent.includes('${text}')`);
  assert.deepEqual(await browser.evaluate(`[document.activeElement.id,document.activeElement.value,
   document.querySelector('#image-version-nodes').style.transform,document.querySelector('${adopted}').getAttribute('aria-pressed')]`),
   ['image-version-edit-instructions','保留这个草稿',view,'true']);
 };
 await f.ok(edits,{...source,requestId,sha256,instructions:'另一窗口的任务',callLimit:1});
 await check('等待 Codex 接续');
 await f.ok(edits+'/'+requestId+'/begin',{attemptId});
 await check('制作中');
 await f.ok(edits+'/'+requestId+'/sync',{attemptId,status:'failed',reason:'受控失败'});
 await check('受控失败');
 await browser.call('HeapProfiler.collectGarbage');
 const {usedSize}=await browser.call('Runtime.getHeapUsage');
 t.diagnostic(JSON.stringify({branches,narrowPreviewHeap:usedSize}));
}

async function verifyPageReturn(browser,f,version){
 // 延后上一版缩略图的回执，在同一节点保存下一版并确认已可见后再放行。
 const save=async(content)=>{
  const route=f.path(f.nodeId,version),{layout}=await f.ok(route+'/layers');
  const {node}=await f.ok(route+'/save',{operationId:randomUUID(),
   layers:layout.layers.map(layer=>layer.id===f.titleId?{...layer,content}:layer)});
  version=node.versionId;
 };
 await press(browser,'#image-version-locate-original');
 await browser.evaluate(`(()=>{
  const original=window.fetch;
  window.fetch=async(input,options)=>{
   const response=await original(input,options);
   if(options?.method==='POST'&&new URL(response.url).pathname.endsWith('/thumbnail')&&!window.releaseThumbnail){
    await new Promise(resolve=>{window.releaseThumbnail=resolve;});
    window.deliveredThumbnail=true;
   }
   return response;
  };
 })()`);
 await save('I');
 await browser.wait('上一版缩略图等待返回','!!window.releaseThumbnail');
 await save('IIII');
 const latest=f.path(f.nodeId,version)+'/thumbnail';
 await browser.image(card(f.nodeId)+' img',latest);
 await browser.evaluate('window.releaseThumbnail()');
 await browser.wait('迟到缩略回执已处理','window.deliveredThumbnail');
 await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
 await browser.image(card(f.nodeId)+' img',latest);
 assertPixels(await browser.within(samplePixels,card(f.nodeId)+' img'),320,180);
 const {pages}=await f.ok('/api/projects/'+f.projectId);
 const switchTo=id=>browser.evaluate(`document.querySelector('#page-list [data-page-id="${id}"]').click()`);
 await switchTo(pages.at(-1).id);
 await browser.wait('切换到另一界面',`location.href.includes('${pages.at(-1).id}')&&!document.querySelector('${card(f.nodeId)}')`);
 await switchTo(f.pageId);
 await browser.wait('原图版已恢复',visible(card(f.nodeId)));
 await press(browser,'#image-version-locate-original');
 const thumbnail=card(f.nodeId)+' img';
 await browser.image(thumbnail,f.path(f.nodeId,version)+'/thumbnail');
 assertPixels(await browser.within(samplePixels,thumbnail),320,180);
 await press(browser,card(f.nodeId));
 await browser.image('#image-version-detail .image-version-large');
 assertPixels(await browser.within(samplePixels,'#image-version-detail .image-version-large'),1280,720);
 await press(browser,'#image-version-open-layered-node');
 await browser.wait('恢复已保存文字','document.querySelector("#node-layer-text")?.value==="IIII"');
 await press(browser,'#node-layer-return');
}
