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
 const {origin}=opened;
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const result=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(body)});
  if(!result.ok)assert.fail(JSON.stringify({path,status:result.status,response:await result.text()}));
  return result;
 }
 const ok=async(path,body)=>(await call(path,body)).json();
 const {width,height}=sample,scale=width/640;
 const project=await ok('/api/projects',{name:sample.name,width,height});
 const projectId=project.id,pageId=project.pages[0].id,base='/api/projects/'+projectId;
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
 return {root,origin,projectId,pageId,referenceId,nodeId,titleId,node,route,path,snapshot,ok,
  openBrowser:async()=>{browser=await openIsolatedEdge(t,root);return browser;}};
}

function observePage(){
 const measurements={requests:[],frames:[],thumbnailLoads:{}};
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

function monitorFrames(){
 const data=window.imageVersionPerformance;
 data.frames=[];
 data.recordFrames=true;
 let last=performance.now();
 function frame(now){
  if(!data.recordFrames)return;
  data.frames.push(now-last);
  last=now;
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
}

async function measureSave(text){
 const input=document.querySelector('#node-layer-text'),status=document.querySelector('#node-layer-status');
 const save=document.querySelector('#node-layer-save');
 if(input.disabled||save.disabled)throw new Error('分层编辑尚不可保存');
 input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));
 const startedAt=performance.now();
 const milliseconds=await new Promise((resolve,reject)=>{
  const watcher=new MutationObserver(()=>{
   if(status.textContent==='图层已保存。'){
    disconnect();
    resolve(performance.now()-startedAt);
   }else if(status.textContent.startsWith('保存失败')){
    disconnect();
    reject(new Error(status.textContent));
   }
  });
  const timeout=setTimeout(()=>{disconnect();reject(new Error('分层保存反馈超时'));},25000);
  function disconnect(){clearTimeout(timeout);watcher.disconnect();}
  watcher.observe(status,{subtree:true,childList:true,characterData:true});
  save.click();
 });
 return {text,startedAt,feedbackMs:milliseconds};
}

async function imageReady(selector,expectedPath){
 const startedAt=performance.now();
 return new Promise((resolve,reject)=>{
  function ready(now){
   const image=document.querySelector(selector);
   if(image?.complete&&image.naturalWidth&&(!expectedPath||new URL(image.src).pathname===expectedPath)){
    const loadedAt=expectedPath&&window.imageVersionPerformance.thumbnailLoads[expectedPath];
    resolve({readyAt:loadedAt??now,width:image.naturalWidth,height:image.naturalHeight});
   }else if(now-startedAt>45000){
    reject(new Error('等待预览解码超时 '+selector+' '+(image?.src??'')));
   }else requestAnimationFrame(ready);
  }
  requestAnimationFrame(ready);
 });
}

function samplePixels(selector){
 const image=document.querySelector(selector),canvas=document.createElement('canvas');
 canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
 const context=canvas.getContext('2d',{willReadFrequently:true});
 context.drawImage(image,0,0);
 const xs=x=>Math.floor(x*canvas.width/640),ys=y=>Math.floor(y*canvas.height/360);
 const point=(x,y)=>Array.from(context.getImageData(xs(x),ys(y),1,1).data);
 const evidence={
  marker:point(40,40),rotated:point(260,46),rotationOutside:point(213,92),hidden:point(470,122),
  transparent:point(44,158),translucent:point(64,158),opaque:point(105,158),
 };
 const region=context.getImageData(xs(375),ys(24),xs(245),ys(74)),columns=Array(region.width).fill(false);
 for(let x=0;x<region.width;x++)for(let y=0;y<region.height;y++){
  const offset=(y*region.width+x)*4;
  if(region.data[offset]<68&&region.data[offset+1]>152&&region.data[offset+2]<68&&region.data[offset+3]>128)columns[x]=true;
 }
 let glyphs=0;
 for(let index=0;index<columns.length;index++)if(columns[index]&&!columns[index-1])glyphs++;
 return {size:[canvas.width,canvas.height],glyphs,...evidence};
}

function assertPixels(evidence,width,height){
 assert.deepEqual(evidence.size,[width,height]);
 assert.deepEqual(evidence.marker,[224,48,32,255]);
 assert.deepEqual(evidence.rotated,[16,112,240,255]);
 for(const sample of ['rotationOutside','hidden','transparent']){
  assert.deepEqual(evidence[sample],[0,0,0,0],sample);
 }
 assert.deepEqual(evidence.opaque,[245,140,10,255]);
 const alpha=evidence.translucent;
 assert.ok(alpha[0]>235&&alpha[1]>130&&alpha[2]<20&&alpha[3]>=120&&alpha[3]<=136,JSON.stringify(alpha));
 assert.equal(evidence.glyphs,4,'最终四个独立普通文字字形应同时出现在缩略和全屏预览');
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
   requestAnimationFrame(now=>{
    data.gestures[name]={ms:now-startedAt,changed:surface.style.transform!==before};
   });
  },{once:true,capture:true});
 }
 measure('pointermove','pan');
 measure('wheel','zoom');
 return point;
}

const within=(browser,fn,...args)=>browser.evaluate('('+fn.toString()+')('+args.map(value=>JSON.stringify(value)).join(',')+')');
const click=(browser,selector,userGesture=false)=>browser.call('Runtime.evaluate',{
 expression:'document.querySelector('+JSON.stringify(selector)+').click()',userGesture,
}).then(result=>{if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);});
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
  const f=await fixture(t,sample),browser=await f.openBrowser();
  if(!browser)return;
  const version=await browser.call('Browser.getVersion');
  const width=1440,height=920,main=card(f.nodeId),thumbnail=main+' img';
  await browser.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observePage.toString()+')()'});
  await browser.call('Page.navigate',{url:addressFor(f)});
  await browser.wait(visible(main));
  await click(browser,'#image-version-locate-original');
  const initialThumbnail=f.path(f.nodeId,f.node.versionId)+'/thumbnail';
  const cold=await within(browser,imageReady,thumbnail,initialThumbnail);
  const coldRequests=await browser.evaluate('window.imageVersionPerformance.requests');
  const coldPath=coldRequests.find(item=>item.path===initialThumbnail&&item.method==='POST');
  assert.ok(coldPath?.status===200,'冷缩略图应经过真实合成并写入缓存');

  await click(browser,'#image-version-edit-layers');
  await browser.wait('document.querySelector("#node-layer-editor").open&&!document.querySelector("#node-layer-save").disabled');
  assert.equal(await browser.evaluate('document.querySelector("#node-layer-text").value'),'I');
  await within(browser,monitorFrames);
  const saves=[];
  for(const text of ['II','III','IIII']){
   saves.push(await within(browser,measureSave,text));
   await browser.wait('!document.querySelector("#node-layer-save").disabled');
  }
  await click(browser,'#node-layer-return');
  await browser.wait('!document.querySelector("#node-layer-editor").open');

  const last=saves.at(-1),{nodes}=await f.ok(f.route);
  const latest=nodes.find(node=>node.id===f.nodeId),latestRoute=f.path(f.nodeId,latest.versionId);
  assert.notEqual(latest.versionId,f.node.versionId);
  assert.equal(nodes.length,sample.branches+2);
  const after=await f.ok(latestRoute+'/layers');
  assert.equal(after.layout.layers.at(-1).content,'IIII');
  const pendingAtGesture=await browser.evaluate(
   '!document.querySelector('+JSON.stringify(thumbnail)+')?.complete||document.querySelector('+JSON.stringify(thumbnail)+')?.naturalWidth===0',
  );
  const point=await within(browser,setupGestureProbe);
  await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
  await browser.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+36,y:point.y+28,button:'left',buttons:1});
  await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+36,y:point.y+28,button:'left',buttons:0,clickCount:1});
  await browser.call('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY:-116});
  await browser.wait('imageVersionPerformance.gestures.pan&&imageVersionPerformance.gestures.zoom');
  const gestures=await browser.evaluate('imageVersionPerformance.gestures');
  assert.equal(gestures.pan.changed,true,'拖移应在下一帧改变图版视口');
  assert.equal(gestures.zoom.changed,true,'滚轮应在下一帧改变图版视口');

  const sourcePath=latestRoute+'/thumbnail';
  const painted=await within(browser,imageReady,thumbnail,sourcePath);
  const browserData=await browser.evaluate('imageVersionPerformance.recordFrames=false;imageVersionPerformance');
  const thumbEvidence=await within(browser,samplePixels,thumbnail);
  assertPixels(thumbEvidence,320,180);

  await click(browser,main);
  await browser.wait(visible('#image-version-compare-start'));
  await click(browser,'#image-version-compare-start',true);
  await click(browser,card(f.referenceId),true);
  await browser.wait('document.querySelector("#image-version-compare-dialog")?.open===true');
  await within(browser,imageReady,'#image-version-compare-left-image');
  await within(browser,imageReady,'#image-version-compare-right-image');
  assert.equal(await browser.evaluate('document.querySelector("#image-version-compare-left-version").textContent'),'图版 '+latest.versionId);
  const fullEvidence=await within(browser,samplePixels,'#image-version-compare-left-image');
  assertPixels(fullEvidence,sample.width,sample.height);
  const fullscreen=await browser.evaluate('document.fullscreenElement?"浏览器全屏":"对比对话框"');
  await click(browser,'#image-version-compare-close');
  await browser.wait('!document.querySelector("#image-version-compare-dialog").open');
  assert.equal(await browser.evaluate('document.querySelector('+JSON.stringify(main)+').getAttribute("aria-pressed")'),'true');

  await browser.call('Page.navigate',{url:addressFor(f)});
  await browser.wait(visible(main));
  await click(browser,'#image-version-locate-original');
  const cache=await within(browser,imageReady,thumbnail,sourcePath);
  const cacheRead=await browser.evaluate('imageVersionPerformance.requests');
  assert.equal(cacheRead.some(item=>item.path===sourcePath&&item.method==='POST'),false,'重开应读取已存缩略图');
  assert.equal(cacheRead.some(item=>item.path===latestRoute+'/layers'),false,'读取已存缩略图无需打开布局');
  const visibleAssets=new Set(f.snapshot.assets.map(asset=>asset.url));
  const assetReads=requests=>new Set(requests.filter(item=>visibleAssets.has(item.path)).map(item=>item.path)).size;
  const coldLayout=coldRequests.find(item=>item.path===f.path(f.nodeId,f.node.versionId)+'/layers');
  const savesSent=browserData.requests.filter(item=>item.method==='POST'&&item.path.endsWith('/save')&&item.status===200);
  assert.equal(savesSent.length,saves.length,'三次按顺序点击应分别保存并返回成功反馈');
  const writes=browserData.requests.filter(item=>item.startedAt>=saves[0].startedAt&&item.method==='POST'&&
   item.path.startsWith(f.route+'/nodes/'+f.nodeId+'/')&&item.path.endsWith('/thumbnail'));
  const report={
   sample:sample.name,editor:[width,height],layout:[sample.width,sample.height],nodes:nodes.length,
   layers:after.layout.layers.length,distinctAssets:visibleAssets.size,browser:version.product,
   cpu:cpus()[0]?.model,availableParallelism:availableParallelism(),
   saved:saves.map((save,index)=>({feedbackMs:rounded(save.feedbackMs),...(index?{afterPreviousSaveMs:rounded(save.startedAt-saves[index-1].startedAt)}:{})})),
   latestThumbnailAfterSaveMs:rounded(painted.readyAt-last.startedAt),
   cachedThumbnailAfterNavigationMs:rounded(cache.readyAt),
   coldThumbnailAfterLayoutRequestMs:coldLayout?rounded(cold.readyAt-coldLayout.startedAt):null,
   initialAssetReads:assetReads(coldRequests),cachedAssetReads:assetReads(cacheRead),
   postSaveThumbnailWrites:writes.map(item=>({status:item.status,latest:item.path===sourcePath})),
   gestures:{panNextFrameMs:rounded(gestures.pan.ms),zoomNextFrameMs:rounded(gestures.zoom.ms),previewPendingAtGesture:pendingAtGesture},
   frameGaps:{maximumMs:rounded(Math.max(0,...browserData.frames)),over50Ms:browserData.frames.filter(ms=>ms>50).length},
   fullscreen,thumbnailPixels:thumbEvidence,fullscreenPixels:fullEvidence,
  };
  t.diagnostic(JSON.stringify(report));
 });
}
