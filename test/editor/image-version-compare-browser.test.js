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
 const result=await browser.evaluate(`(()=>{
  const element=${byId(id)};
  const box=node=>{
   if(!node)return null;
   const {left,top,right,bottom}=node.getBoundingClientRect();
   return {left,top,right,bottom};
  };
  const viewport=box(document.getElementById('image-version-viewport'));
  const target=box(element);
  const windowBounds={left:0,top:0,right:innerWidth,bottom:innerHeight};
  const clip=element?.matches('.image-version-node')?viewport:windowBounds;
  const clipBox=target&&clip&&{
   left:Math.max(target.left,clip.left,0),top:Math.max(target.top,clip.top,0),
   right:Math.min(target.right,clip.right,innerWidth),bottom:Math.min(target.bottom,clip.bottom,innerHeight)
  };
  if(!element?.disabled&&clipBox&&clipBox.right>clipBox.left&&clipBox.bottom>clipBox.top){
   for(const row of [0.5,0.2,0.8]){
    for(const column of [0.5,0.2,0.8]){
     const x=clipBox.left+(clipBox.right-clipBox.left)*column,y=clipBox.top+(clipBox.bottom-clipBox.top)*row;
     if(element.contains(document.elementFromPoint(x,y)))return {point:{x,y}};
    }
   }
  }
  const describe=node=>node?.id||node?.tagName;
  const centerHits=target?document.elementsFromPoint((target.left+target.right)/2,(target.top+target.bottom)/2)
   .slice(0,5).map(describe):[];
  const prompt=document.getElementById('image-version-compare-choose');
  return {target,viewport,clipBox,windowBounds,centerHits,disabled:element?.disabled,
   prompt:prompt?.hidden?null:box(prompt),active:describe(document.activeElement),
   modal:[...document.querySelectorAll('dialog:modal')].map(describe),
   transform:document.getElementById('image-version-nodes')?.style.transform};
 })()`);
 assert.ok(result.point,'控件应有可点击区域 '+id+' '+JSON.stringify(result));
 const {x,y}=result.point;
 await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
 await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
}

async function wheelZoom(browser,side){
 const point=await browser.evaluate(`(()=>{
  const viewport=${byId(compareId(side+'-viewport'))};
  const bounds=viewport.getBoundingClientRect();
  const x=bounds.left+bounds.width/2,y=bounds.top+bounds.height/2;
  return {x,y,hits:viewport.contains(document.elementFromPoint(x,y))};
 })()`);
 assert.ok(point.hits,'对比图版应可通过滚轮缩放 '+side);
 const {x,y}=point;
 await browser.call('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:-120});
}

async function escape(browser){
 const key={code:'Escape',key:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27};
 await browser.call('Input.dispatchKeyEvent',{type:'rawKeyDown',...key});
 await browser.call('Input.dispatchKeyEvent',{type:'keyUp',...key});
}

async function drag(browser,x,y){
 const mouse=event=>browser.call('Input.dispatchMouseEvent',{button:'left',buttons:1,...event});
 await mouse({type:'mousePressed',x,y,clickCount:1});
 await mouse({type:'mouseMoved',x:x+40,y:y+20});
 await mouse({type:'mouseReleased',x:x+40,y:y+20,buttons:0,clickCount:1});
}

async function checkSinglePreview(browser,button){
 await press(browser,button);
 const image=byId(compareId('single-image'));
 await browser.wait(`${image}?.naturalWidth===160&&${image}.naturalHeight===90`);
 const bounds=`${image}.getBoundingClientRect().toJSON()`;
 const fitted=await browser.evaluate(bounds);
 assert.equal(await browser.evaluate(`(()=>{
  const frame=${byId(compareId('dialog'))}.getBoundingClientRect();
  return frame.width===innerWidth&&frame.height===innerHeight&&getComputedStyle(${image}).objectFit==='contain';
 })()`),true);
 await wheelZoom(browser,'single');
 await browser.wait(`${bounds}.width>${fitted.width}`);
 const enlarged=await browser.evaluate(bounds);
 await drag(browser,fitted.x+fitted.width/2,fitted.y+fitted.height/2);
 const dragged=await browser.evaluate(bounds);
 assert.ok(Math.abs(dragged.x-enlarged.x-40)<1&&Math.abs(dragged.y-enlarged.y-20)<1);
 await press(browser,compareId('fit'));
 assert.deepEqual(await browser.evaluate(bounds),fitted);
 await press(browser,compareId('close'));
 assert.equal(await browser.evaluate('document.activeElement.id'),button);
 await press(browser,button);
 await escape(browser);
 assert.equal(await browser.evaluate('document.activeElement.id'),button);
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

async function comparisonPixels(browser,background){
 const presentation=await browser.evaluate(`(()=>{
  const dialog=document.getElementById('${compareId('dialog')}');
  const frame=dialog.getBoundingClientRect();
  return {
   fullscreen:document.fullscreenElement!==null,
   backdrop:getComputedStyle(dialog,'::backdrop').backgroundColor,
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
    return [[x+3,y+3],[x+width-4,y+3],[x+3,y+height-4],[x+width-4,y+height-4],
     [x+width/2,y-3],[x+width/2,y+height/2]];
   })
  };
 })()`);
 assert.ok(presentation.fillsViewport,'对比弹窗应撑满当前视口');
 assert.equal(presentation.fullscreen,false,'打开对比时浏览器应留在网页视口内');
 const {data}=await browser.call('Page.captureScreenshot',{format:'png'});
 return browser.evaluate(`(async()=>{
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('2d');
  const points=${JSON.stringify(presentation.points)};
  async function screenshotPixels(data){
   const bitmap=new Image();
   bitmap.src='data:image/png;base64,'+data;
   await bitmap.decode();
   canvas.width=bitmap.naturalWidth;
   canvas.height=bitmap.naturalHeight;
   context.drawImage(bitmap,0,0);
   return points.map(samples=>samples.map(([x,y])=>
    Array.from(context.getImageData(Math.floor(x),Math.floor(y),1,1).data)));
  }
  const before=await screenshotPixels(${JSON.stringify(background)});
  const after=await screenshotPixels(${JSON.stringify(data)});
  canvas.width=canvas.height=1;
  context.fillStyle=${JSON.stringify(presentation.backdrop)};
  context.fillRect(0,0,1,1);
  return {before,after,backdrop:Array.from(context.getImageData(0,0,1,1).data)};
 })()`);
}

function assertBackdropPixel(background,pixel,backdrop){
 const alpha=backdrop[3]/255;
 const expected=background.slice(0,3).map((channel,index)=>Math.round(channel*(1-alpha)+backdrop[index]*alpha));
 assert.ok(pixel.slice(0,3).every((channel,index)=>Math.abs(channel-expected[index])<=2),
  '截图应透出遮罩后的画布像素。期望 '+expected+'，实际 '+pixel.slice(0,3));
}

test('隔离 Edge 跨多次节点自动保存按序撤销和重做，新编辑从撤销位置继续',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-layer-history-'));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 let browser;
 t.after(async()=>{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 browser=await openIsolatedEdge(t,root);
 if(!browser)return;
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function request(path,input){
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});
  const value=await response.json();
  assert.ok(response.ok,path+' '+value.error);
  return value;
 }
 const {id:projectId,pages:[{id:pageId}]}=await request('/api/projects',{name:'节点撤销',width:160,height:90});
 const base='/api/projects/'+projectId,graph=base+'/pages/'+pageId+'/image-version-canvas';
 await request(base+'/onboarding',{deferred:true});
 const {referenceId}=await request(base+'/references',{pageId,name:'底图.png',png:solidPng(160,90).toString('base64'),canvasAction:'append',role:'structure'});
 const path=graph+'/nodes/'+referenceId+'/versions/'+referenceId;
 const {layout}=await request(path+'/layers');
 const title={id:randomUUID(),type:'text',name:'标题',content:'已保存',x:3,y:5,width:105,height:22,rotation:12};
 const {node}=await request(path+'/branch',{operationId:randomUUID(),layers:[...layout.layers,title]});
 const address=new URL(origin);
 address.search=new URLSearchParams({projectId,pageId,nodeId:node.id,view:'versions'});
 await browser.call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await browser.call('Page.navigate',{url:address.href});
 const row='node-layer-select-'+title.id;
 const open=async()=>{
  await browser.wait(byId('image-version-node-'+node.id)+'?.getAttribute("aria-pressed")==="true"&&'+byId('image-version-open-layered-node')+'?.getClientRects().length');
  await browser.evaluate(byId('image-version-open-layered-node')+'.click()');
  await browser.wait(byId(row)+'?.getClientRects().length');
  await press(browser,row);
 };
 const button=id=>press(browser,'node-layer-'+id);
 const edit=async value=>{
  await press(browser,'node-layer-text');
  await browser.evaluate(byId('node-layer-text')+'.select()');
  await browser.call('Input.insertText',{text:value});
 };
 const keyboard=async key=>{
  for(const type of ['keyDown','keyUp'])await browser.call('Input.dispatchKeyEvent',{type,modifiers:2,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});
 };
 const saved=async()=>{
  await browser.wait(byId('node-layer-status')+'.textContent==="图层已保存。"&&!'+byId('node-layer-save')+'.disabled',400);
  const current=(await request(graph)).nodes.find(item=>item.id===node.id);
  return (await request(current.preview.layoutUrl)).layout.layers;
 };
 const content=()=>browser.evaluate(byId('node-layer-text')+'.value');
 await open();
 await edit('第一次');
 assert.equal((await saved()).at(-1).content,'第一次');
 await button('remove');
 assert.equal((await saved()).length,1);
 await keyboard('z');
 assert.equal(await browser.evaluate('!!'+byId(row)),true,await browser.evaluate('document.activeElement.id+" "+document.querySelector("#node-layer-status").textContent'));
 assert.equal(await content(),'第一次');
 await button('undo');
 assert.equal(await content(),'已保存');
 await button('redo');
 assert.equal(await content(),'第一次');
 await keyboard('y');
 assert.equal(await browser.evaluate('!!'+byId(row)),false);
 await keyboard('z');
 await edit('新编辑');
 assert.equal(await browser.evaluate(byId('node-layer-redo')+'.disabled'),true);
 await keyboard('y');
 assert.equal((await saved()).at(-1).content,'新编辑');
 await button('return');
 await browser.wait(byId('image-version-node-'+node.id)+'.getAttribute("aria-pressed")==="true"');
 await open();
 assert.equal(await content(),'新编辑');
 assert.equal(await browser.evaluate(byId('node-layer-rotation')+'.value'),'12');
});

test('隔离 Edge 在网页内半透明对比两张分层保存版并独立接续同组图片',browserTestOptions,async t=>{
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
 async function layeredBranch(name,color,canvasAction,{transparentCenter=false}={}){
  let png=solidPng(160,90,color).toString('base64');
  if(transparentCenter)png=await main.evaluate(`(async()=>{
   const image=new Image();
   image.src='data:image/png;base64,'+${JSON.stringify(png)};
   await image.decode();
   const canvas=document.createElement('canvas');
   canvas.width=160;
   canvas.height=90;
   const context=canvas.getContext('2d');
   context.drawImage(image,0,0);
   context.clearRect(68,33,24,24);
   return canvas.toDataURL('image/png').split(',')[1];
  })()`);
  const {referenceId}=await request(projectPath+'/references',{pageId,name,png,canvasAction,role:'structure'});
  const version=graphPath+'/nodes/'+referenceId+'/versions/'+referenceId;
  const {layout}=await request(version+'/layers');
  const {node}=await request(version+'/branch',{operationId:randomUUID(),layers:layout.layers});
  return node;
 }
 const left=await layeredBranch('左侧底图.png',71,'append',{transparentCenter:true});
 const right=await layeredBranch('右侧底图.png',123,'replace');
 const card=node=>'image-version-node-'+node.id;

 const address=new URL(origin);
 address.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId,view:'versions'});
 await main.call('Page.navigate',{url:address.href});
 await main.wait(`${byId(card(left))}?.getClientRects().length&&${byId(card(right))}?.getClientRects().length`);
 await press(main,'image-version-fit');
 await press(main,card(left));
 const canvasTransform=()=>main.evaluate('document.getElementById("image-version-nodes").style.transform');
 const initialPosition=await canvasTransform();
 await main.wait(`${byId(compareId('start'))}?.getClientRects().length`);
 await press(main,compareId('start'));
 await main.wait(`!${byId(compareId('choose'))}.hidden`);
 await checkSinglePreview(main,'image-version-node-preview-'+right.id);
 assert.equal(await canvasTransform(),initialPosition);
 assert.equal(await main.evaluate(`${byId(compareId('choose'))}.hidden`),false);
 const corner=await main.evaluate(`${byId('image-version-viewport')}.getBoundingClientRect().toJSON()`);
 await drag(main,corner.left+5,corner.top+5);
 const panned=await canvasTransform();
 assert.notEqual(panned,initialPosition);
 await press(main,'image-version-zoom-out');
 assert.notEqual(await canvasTransform(),panned);
 assert.notEqual(await canvasTransform(),initialPosition);
 await main.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
 const {data:background}=await main.call('Page.captureScreenshot',{format:'png'});
 await press(main,card(right));

 const firstPair=await waitForPair(main);
 assert.deepEqual(firstPair.map(entry=>entry.version),['图版 '+left.versionId,'图版 '+right.versionId]);
 assert.ok(firstPair.every(entry=>entry.length>0));
 assert.notEqual(firstPair[0].sha256,firstPair[1].sha256);
 const {before,after,backdrop}=await comparisonPixels(main,background);
 assert.ok(backdrop[3]>0&&backdrop[3]<255,'遮罩应为半透明');
 for(const [index,gray] of [71,123].entries()){
  const fill=[gray,gray,gray,255];
  assert.deepEqual(after[index].slice(0,4),Array(4).fill(fill),'四角像素均应清晰完整显示');
  assertBackdropPixel(before[index][4],after[index][4],backdrop);
 }
 assertBackdropPixel(before[0][5],after[0][5],backdrop);
 assert.deepEqual(after[1][5],[123,123,123,255],'不透明图片继续按原像素绘制');

 const header=await main.evaluate(`(()=>{
  const toolbar=${byId(compareId('toolbar'))};
  const headings=[...document.querySelectorAll('.image-version-compare-heading')];
  const close=${byId(compareId('close'))};
  return {
   backgrounds:[toolbar,...headings].map(element=>getComputedStyle(element).backgroundColor),
   zoomButtons:headings.flatMap(heading=>[...heading.querySelectorAll('button')]).length,
   close:[close.textContent,close.getAttribute('aria-label')]
  };
 })()`);
 assert.deepEqual(header.backgrounds,Array(3).fill('rgba(0, 0, 0, 0)'));
 assert.equal(header.zoomButtons,0);
 assert.deepEqual(header.close,['×','关闭对比']);

 const linked=()=>main.evaluate(`${byId(compareId('linked'))}.getAttribute('aria-pressed')`);
 const scaleExpression=`${JSON.stringify(sides)}.map(side=>
  new DOMMatrix(getComputedStyle(document.getElementById('image-version-compare-'+side+'-image')).transform).a)`;
 const scales=()=>main.evaluate(scaleExpression);
 assert.equal(await linked(),'true');
 await wheelZoom(main,'left');
 await main.wait(`(${scaleExpression})[0]>1`);
 const [zoomedLeft,zoomedRight]=await scales();
 assert.equal(zoomedLeft,zoomedRight);
 await press(main,compareId('linked'));
 assert.equal(await linked(),'false');
 await wheelZoom(main,'right');
 await main.wait(`(${scaleExpression})[1]>${zoomedRight}`);
 assert.equal((await scales())[0],zoomedLeft);
 await press(main,compareId('fit'));
 assert.deepEqual(await scales(),[1,1]);

 await main.wait(`!${byId(compareId('browser'))}.hidden`);
 await main.call('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
 assert.equal(await main.evaluate(`(()=>{
  const close=${byId(compareId('close'))}.getBoundingClientRect();
  return close.top<20&&innerWidth-close.right<20&&close.right<=innerWidth;
 })()`),true,'窄侧栏展开独立网页入口后关闭按钮仍在右上角');
 const link=await main.evaluate(`${byId(compareId('browser'))}.href`);
 await press(main,compareId('browser'));
 await main.wait(`document.getElementById('${compareId('dialog')}').open`);
 const until=Date.now()+3000;
 while(!launches.length&&Date.now()<until)await delay(25);
 assert.deepEqual(launches,[link]);
 const independent=await launch('independent');
 if(!independent)return;
 const editAddress=new URL(origin);
 editAddress.search=new URLSearchParams({projectId,pageId,view:'layers',nodeId:left.id});
 await independent.call('Page.navigate',{url:editAddress.href});
 await independent.wait(`${byId('node-layer-editor')}?.open&&!${byId('node-layer-add-text')}.disabled`);
 await press(independent,'node-layer-add-text');
 await press(independent,'node-layer-save');
 await independent.wait(`${byId('node-layer-status')}.textContent.includes('已保存')&&!${byId('node-layer-save')}.disabled`);
 const latest=(await request(graphPath)).nodes.find(node=>node.id===left.id);
 assert.notEqual(latest.versionId,left.versionId);
 assert.deepEqual(await waitForPair(main),firstPair,'另一窗口普通保存后对比中的版次和图片保持不变');
 await independent.call('Page.navigate',{url:link});
 assert.deepEqual(await waitForPair(independent),firstPair);
 assert.equal(await independent.evaluate(`document.fullscreenElement===null&&
  ${byId(compareId('dialog'))}.getBoundingClientRect().height===innerHeight`),true);
 await press(independent,compareId('close'));
 await independent.wait(`!${byId(compareId('dialog'))}.open`);
 await independent.wait(`document.activeElement===${byId(compareId('start'))}`);

 await escape(main);
 await main.wait(`!${byId(compareId('dialog'))}.open&&document.fullscreenElement===null`);
 assert.equal(await main.evaluate(`${byId(card(left))}.getAttribute('aria-pressed')`),'true');
 assert.equal(await canvasTransform(),initialPosition);
 await main.wait(`document.activeElement===${byId(compareId('start'))}`);
 await press(main,compareId('start'));
 await press(main,compareId('cancel'));
 await main.wait(`document.activeElement===${byId(compareId('start'))}`);
 assert.equal(await canvasTransform(),initialPosition);
});
