import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {browserTestOptions,delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const sides=['left','right'];
const compareId=part=>'image-version-compare-'+part;
const byId=id=>'document.getElementById('+JSON.stringify(id)+')';

async function press(browser,id){
 const point=await browser.evaluate(`(()=>{
  const element=${byId(id)},rect=element.getBoundingClientRect();
  const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  return {x,y,visible:rect.width>0&&rect.height>0&&element.contains(document.elementFromPoint(x,y))};
 })()`);
 assert.ok(point.visible,'控件中央应可点击：'+id);
 const {x,y}=point;
 await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
 await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
}

async function waitForPair(browser){
 await browser.wait(`document.getElementById('${compareId('dialog')}')?.matches(':modal')&&
  ${JSON.stringify(sides)}.every(side=>{
   const image=document.getElementById('image-version-compare-'+side+'-image');
   return image?.complete&&image.naturalWidth===160&&image.naturalHeight===90&&!image.hidden;
  })`);
 return browser.evaluate(`(async()=>Promise.all(${JSON.stringify(sides)}.map(async side=>{
  const image=document.getElementById('image-version-compare-'+side+'-image');
  await image.decode();
  const response=await fetch(image.currentSrc);
  if(!response.ok)throw new Error(side+' 图片读取失败');
  const bytes=await response.arrayBuffer();
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return {
   version:document.getElementById('image-version-compare-'+side+'-version').textContent,
   length:bytes.byteLength,
   sha256:Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('')
  };
 })))()`);
}

async function renderedCorners(browser){
 const presentation=await browser.evaluate(`(()=>{
  const dialog=document.getElementById('${compareId('dialog')}');
  const frame=dialog.getBoundingClientRect();
  return {
   fullscreen:document.fullscreenElement===document.documentElement?'原生全屏':
    document.fullscreenElement?'意外全屏元素':'铺满视口',
   fillsViewport:Math.abs(frame.left)<1&&Math.abs(frame.top)<1&&
    Math.abs(frame.width-innerWidth)<1&&Math.abs(frame.height-innerHeight)<1,
   points:${JSON.stringify(sides)}.map(side=>{
    const image=document.getElementById('image-version-compare-'+side+'-image');
    const style=getComputedStyle(image),bounds=image.getBoundingClientRect();
    const padding=['Left','Right','Top','Bottom'].map(edge=>parseFloat(style['padding'+edge]));
    const [left,right,top,bottom]=padding;
    const scale=Math.min((bounds.width-left-right)/160,(bounds.height-top-bottom)/90);
    const width=160*scale,height=90*scale;
    const x=bounds.x+left+(bounds.width-left-right-width)/2;
    const y=bounds.y+top+(bounds.height-top-bottom-height)/2;
    return [[x+3,y+3],[x+width-4,y+3],[x+3,y+height-4],[x+width-4,y+height-4],[x+width/2,y-3]];
   })
  };
 })()`);
 assert.ok(presentation.fillsViewport,'对比弹窗应撑满当前视口');
 assert.notEqual(presentation.fullscreen,'意外全屏元素');
 const {data}=await browser.call('Page.captureScreenshot',{format:'png'});
 const pixels=await browser.evaluate(`(async()=>{
  const bitmap=new Image();
  bitmap.src='data:image/png;base64,'+${JSON.stringify(data)};
  await bitmap.decode();
  const canvas=document.createElement('canvas');
  canvas.width=bitmap.naturalWidth;
  canvas.height=bitmap.naturalHeight;
  const context=canvas.getContext('2d');
  context.drawImage(bitmap,0,0);
  return ${JSON.stringify(presentation.points)}.map(points=>points.map(([x,y])=>
   Array.from(context.getImageData(Math.floor(x),Math.floor(y),1,1).data)));
 })()`);
 return {mode:presentation.fullscreen,pixels};
}

test('隔离 Edge 全屏比较两张分层保存版并在独立资料目录接续同组图片',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-comparison-edge-'));
 const launches=[],browsers=[];
 let server;
 t.after(async()=>{
  for(const browser of browsers)await browser.close();
  if(server){
   server.closeAllConnections();
   await new Promise(resolve=>server.close(resolve));
  }
  await delay(300);
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 const launch=async name=>{
  const directory=join(root,name);
  await mkdir(directory);
  const browser=await openIsolatedEdge(t,directory);
  if(!browser)return null;
  browsers.push(browser);
  await browser.call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,screenWidth:1280,screenHeight:900,
   deviceScaleFactor:1,mobile:false});
  return browser;
 };
 const main=await launch('main');
 if(!main)return;
 const editor=await startTestServer(()=>createEditorServer({
  root:join(root,'projects'),openComparisonBrowser:async url=>{launches.push(url);}
 }));
 server=editor.server;
 const {origin}=editor;
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function request(path,input){
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});
  const data=await response.json();
  assert.ok(response.ok,path+' '+data.error);
  return data;
 }
 const project=await request('/api/projects',{name:'隔离对比',width:160,height:90});
 const {id:projectId,pages:[page]}=project;
 const projectPath='/api/projects/'+projectId,pageId=page.id;
 const graphPath=projectPath+'/pages/'+pageId+'/image-version-canvas';
 await request(projectPath+'/onboarding',{deferred:true});
 async function layeredBranch(name,color,canvasAction){
  const png=solidPng(160,90,color).toString('base64');
  const {referenceId}=await request(projectPath+'/references',{pageId,name,png,canvasAction,role:'structure'});
  const version=graphPath+'/nodes/'+referenceId+'/versions/'+referenceId;
  const {layout}=await request(version+'/layers');
  const {node}=await request(version+'/branch',{operationId:randomUUID(),layers:layout.layers});
  return node;
 }
 const left=await layeredBranch('左侧底图.png',71,'append');
 const right=await layeredBranch('右侧底图.png',123,'replace');
 const card=node=>'image-version-node-'+node.id;

 const address=new URL(origin);
 address.search=new URLSearchParams({projectId,pageId,view:'versions'});
 await main.call('Page.navigate',{url:address.href});
 await main.wait(`${byId(card(left))}?.getClientRects().length&&${byId(card(right))}?.getClientRects().length`);
 await press(main,card(left));
 const canvasTransform=()=>main.evaluate('document.getElementById("image-version-nodes").style.transform');
 const initialPosition=await canvasTransform();
 await press(main,compareId('start'));
 await main.wait(`!${byId(compareId('choose'))}.hidden`);
 await press(main,'image-version-zoom-in');
 assert.notEqual(await canvasTransform(),initialPosition);
 await press(main,card(right));

 const firstPair=await waitForPair(main);
 assert.deepEqual(firstPair.map(entry=>entry.version),['图版 '+left.versionId,'图版 '+right.versionId]);
 assert.ok(firstPair.every(entry=>entry.length>0));
 assert.notEqual(firstPair[0].sha256,firstPair[1].sha256);
 const {mode,pixels}=await renderedCorners(main);
 t.diagnostic('首个独立网页的对比呈现：'+mode);
 for(const [index,gray] of [71,123].entries()){
  const fill=[gray,gray,gray,255];
  assert.deepEqual(pixels[index].slice(0,4),Array(4).fill(fill),'四角像素均应在首屏显示');
  assert.notDeepEqual(pixels[index][4],fill,'适合窗口时应保留画幅外的空间');
 }

 const linked=()=>main.evaluate(`${byId(compareId('linked'))}.getAttribute('aria-pressed')`);
 const scales=()=>main.evaluate(`${JSON.stringify(sides)}.map(side=>
  new DOMMatrix(getComputedStyle(document.getElementById('image-version-compare-'+side+'-image')).transform).a)`);
 assert.equal(await linked(),'true');
 await press(main,compareId('left-zoom-in'));
 assert.deepEqual(await scales(),[1.25,1.25]);
 await press(main,compareId('linked'));
 assert.equal(await linked(),'false');
 await press(main,compareId('right-zoom-in'));
 assert.deepEqual(await scales(),[1.25,1.5625]);
 await press(main,compareId('fit'));
 assert.deepEqual(await scales(),[1,1]);

 await main.wait(`!${byId(compareId('browser'))}.hidden`);
 const link=await main.evaluate(`${byId(compareId('browser'))}.href`);
 await press(main,compareId('browser'));
 await main.wait(`document.getElementById('${compareId('dialog')}').open`);
 const until=Date.now()+3000;
 while(!launches.length&&Date.now()<until)await delay(25);
 assert.deepEqual(launches,[link]);
 const independent=await launch('independent');
 if(!independent)return;
 await independent.call('Page.navigate',{url:link});
 assert.deepEqual(await waitForPair(independent),firstPair);
 assert.equal(await independent.evaluate(`document.fullscreenElement===null&&
  ${byId(compareId('dialog'))}.getBoundingClientRect().height===innerHeight`),true);

 const escape={code:'Escape',key:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27};
 await main.call('Input.dispatchKeyEvent',{type:'rawKeyDown',...escape});
 await main.call('Input.dispatchKeyEvent',{type:'keyUp',...escape});
 await main.wait(`!${byId(compareId('dialog'))}.open&&document.fullscreenElement===null`);
 assert.equal(await main.evaluate(`${byId(card(left))}.getAttribute('aria-pressed')`),'true');
 assert.equal(await canvasTransform(),initialPosition);
 assert.equal(await main.evaluate('document.activeElement.id'),compareId('start'));
});
