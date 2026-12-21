import {createHash,randomUUID} from 'node:crypto';
import {startTestServer} from '../../test-support/test-server.js';
import {readZip} from '../../test-support/read-zip.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, writeFile, mkdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { ProjectService } from '../../src/editor/project-service.js';
import {designComponentPng,samplePng} from '../../src/editor/png.js';
import { createEditorServer } from '../../src/editor/server.js';
import {browserTestOptions,openIsolatedEdge,delay} from '../../test-support/isolated-edge.js';

function coloredPng(r,g,b,a=255,{width=4,height=4,transparentCorner=true,indexed=false,hiddenColor=[r,g,b]}={}){
 const crc=bytes=>{let c=0xffffffff;for(const v of bytes){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=indexed?3:6;
 const channels=indexed?1:4,stride=width*channels+1,pixels=Buffer.alloc(stride*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*stride+1+x*channels,transparent=transparentCorner&&x===0&&y===0;
  if(indexed)pixels[i]=transparent?0:1;
  else{
   pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;pixels[i+3]=transparent?0:a;
  }
 }
 const palette=indexed?[chunk('PLTE',Buffer.from([...hiddenColor,r,g,b])),chunk('tRNS',Buffer.from([0,a]))]:[];
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),...palette,chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

test('设计尺寸贴图按透明度缩放，居中铺满只取中间像素',()=>{
 const source=coloredPng(0,96,200,255,{width:4,height:1,indexed:true,hiddenColor:[255,0,0]});
 const pixels=(width,cover=false)=>[...samplePng(designComponentPng(source,width,1,cover),width,1)];
 assert.deepEqual(pixels(2),[0,96,200,128,0,96,200,255]);
 assert.deepEqual(pixels(2,true),[0,96,200,255,0,96,200,255]);
 assert.deepEqual(pixels(8).slice(0,12),[0,0,0,0,0,96,200,64,0,96,200,191]);
 assert.deepEqual(designComponentPng(source,4,1),source);
 assert.throws(()=>designComponentPng(source,8193,1),/8192/);
});

test('组件库一次下载单件、多件和未装配版本，缺件可原地重试，其他页面与未选文字留在工程',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-selection-')),data=join(root,'projects'),service=new ProjectService(data);
 const downloads=join(root,'downloads');await mkdir(downloads);
 let edge;
 t.after(async()=>{await edge?.close();await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 const {id,pages:[page]}=await service.create({name:'组件导出',width:160,height:96});
 const blue=coloredPng(0,0,255),green=coloredPng(0,128,0);
 const [a]=(await service.importPng(id,{name:'签到底板',bytes:blue})).pages[0].instances;
 await service.transform(id,a.id,{x:7,y:9,width:31,height:16});
 const [,b]=(await service.importPng(id,{name:'未放置',bytes:green})).pages[0].instances;
 await service.layers(id,{pageId:page.id,action:'delete',ids:[b.id]});
 await service.addText(id,{name:'未选文字',content:'保密内容'});
 await service.importPng(id,{name:'未选组件',bytes:coloredPng(255,0,0)});
 await service.save(id);
 const other=(await service.createPage(id,{name:'无关页面',operationId:randomUUID(),width:70,height:70})).pages[1];
 await service.placeImportedVersion(id,{pageId:other.id,componentId:a.componentId,versionId:a.versionId,operationId:randomUUID()});
 const {origin,server}=await startTestServer(()=>createEditorServer({root:data,service}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 edge=await openIsolatedEdge(t,root);if(!edge)return;
 await edge.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 await edge.call('Page.navigate',{url:origin+'/?'+new URLSearchParams({projectId:id,pageId:page.id})});
 const el=id=>'document.getElementById('+JSON.stringify(id)+')';
 const click=async id=>{await edge.wait(el(id)+'?.getClientRects().length && !'+el(id)+'.disabled');await edge.evaluate(el(id)+'.click()');};
 await click('project-more-toggle');await click('assets-button');
 await edge.wait(el('library-version-'+a.versionId)+'?.getClientRects().length');
 assert.equal(await edge.evaluate(el('library-export')+'?.disabled'),true);
 const previous=new Set();
 async function download(ids){
  await click('library-export');
  let file;
  for(let n=0;!file&&n<100;n++){
   await delay(40);file=(await readdir(downloads)).find(name=>name.endsWith('.zip')&&!previous.has(name));
  }
  assert.ok(file,await edge.evaluate(el('library-export-status')+'.textContent'));previous.add(file);
  const files=readZip(await readFile(join(downloads,file)));
  const layout=JSON.parse(files.get('layout.json')),manifest=JSON.parse(files.get('manifest.json'));
  assert.equal(files.size,ids.length+3);
  assert.deepEqual(layout.layers.map(l=>l.versionId),ids);
  assert.equal(layout.pageId,page.id);
  assert.equal(layout.layers[0].x,7);
  assert.equal(layout.layers[0].width,31);
  assert.deepEqual(files.get(layout.layers[0].asset),designComponentPng(blue,31,16));
  assert.equal(manifest.guide,'程序实现说明.md');
  for(const entry of manifest.files){
   const bytes=files.get(entry.path);assert.equal(entry.bytes,bytes.length);
   assert.equal(entry.sha256,createHash('sha256').update(bytes).digest('hex'));
  }
  const all=[...files.values()].join('');
  assert.doesNotMatch(all,/未选组件|保密内容|无关页面/);
  assert.ok(!all.includes(other.id));
  if(ids.length===2){
   assert.deepEqual(files.get(layout.layers[1].asset),green);
   assert.equal(layout.layers[1].x,null);
   assert.match(files.get(manifest.guide).toString(),/位置待核对/);
  }
 }
 await click('library-select-'+a.versionId);
 await download([a.versionId]);
 await click('library-select-'+b.versionId);
 const path=join(service.directory(id),'assets',b.versionId+'.png');
 await writeFile(path,blue);
 await click('library-export');
 await edge.wait(el('library-export-status')+".textContent.includes('摘要')");
 assert.equal((await readdir(downloads)).length,1);
 await writeFile(path,green);
 await download([a.versionId,b.versionId]);
 await click('assets-back');
});

test('真实浏览器下载单个图片和文字图层，滚轮跟随指针，快捷键保留输入框的编辑历史',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-layer-tools-browser-')),service=new ProjectService(join(root,'projects'));
 const downloads=join(root,'downloads');await mkdir(downloads);
 let b;
 t.after(async()=>{await b?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 let p=await service.create({name:'单图层工具验收',width:1280,height:720});
 p=await service.importPng(p.id,{name:'蓝色底层',bytes:coloredPng(0,0,255)});
 await service.transform(p.id,p.pages[0].instances[0].id,{x:0,y:0,width:1280,height:720});
 p=await service.importPng(p.id,{name:'单层红图',bytes:coloredPng(255,0,0)});
 const layer=p.pages[0].instances.at(-1);
 await service.transform(p.id,layer.id,{x:80,y:60,width:40,height:20,rotation:90});
 p=await service.addText(p.id,{name:'单层文字',content:'TEST',style:{fontSize:20,color:'#00ff00'}});
 const textLayer=p.pages[0].instances.at(-1);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),service}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 b=await openIsolatedEdge(t,root);if(!b)return;
 await b.call('Emulation.setDeviceMetricsOverride',{width:1500,height:950,deviceScaleFactor:1,mobile:false});
 await b.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 await b.call('Page.navigate',{url:origin});
 await b.wait(`!!document.querySelector('#create-form')`);
 await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload()`);
 const node=id=>`.instance[data-id="${id}"]`;
 const select=async id=>{
  await b.evaluate(`document.querySelector(${JSON.stringify(node(id))}).click()`);
  await b.wait(`document.querySelector('#export-layer').getClientRects().length>0`);
 };
 await b.wait(`!document.querySelector('#editor').hidden`);
 await b.wait(`document.querySelector('#project-onboarding').hidden`);
 assert.equal(await b.evaluate(`document.querySelector('#export-layer').hidden`),true);
 await b.evaluate(`document.querySelector('#canvas-edit-toggle').click()`);
 await b.wait(`document.querySelector('#canvas-layer-tools').getClientRects().length>0`);
 const download=async(name)=>{
  await b.evaluate(`document.querySelector('#export-layer').click()`);
  await b.wait(`/已开始下载此图层/.test(document.querySelector('#notice').textContent)`);
  for(let n=0;n<100;n++){
   try{return await readFile(join(downloads,name));}catch(error){if(error.code!=='ENOENT')throw error;await delay(30);}
  }
  throw new Error('浏览器未产生文件：'+name);
 };
 const pixels=async png=>b.evaluate(`(async()=>{
  const img=new Image();img.src='data:image/png;base64,${png.toString('base64')}';await img.decode();
  const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
  const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data];const data=ctx.getImageData(0,0,c.width,c.height).data;let green=0;
  for(let i=0;i<data.length;i+=4)if(data[i+1]>100&&data[i+3]>100)green++;
  return {size:[c.width,c.height],left:pixel(0,0),right:pixel(c.width-1,0),center:pixel(c.width>>1,c.height>>1),green};
 })()`);
 await select(layer.id);
 const image=await pixels(await download('单层红图.png'));
 assert.deepEqual(image.size,[40,20]);
 assert.deepEqual(image.center,[255,0,0,255]);
 assert.deepEqual(image.left,[0,0,0,0]);
 await b.evaluate("document.querySelector('#export-layer-mode').value='original'");
 assert.deepEqual(await download('单层红图-原始.png'),coloredPng(255,0,0));
 await b.evaluate("document.querySelector('#export-layer-mode').value='appearance'");
 const appearance=await pixels(await download('单层红图-效果.png'));
 assert.deepEqual(appearance.size,[20,40]);
 assert.deepEqual(appearance.right,[0,0,0,0]);
 await b.evaluate(`window.layerAssetFetch=window.fetch;window.fetch=(url,...args)=>String(url).endsWith('/assets/${layer.versionId}')?Promise.resolve(new Response('',{status:404})):window.layerAssetFetch(url,...args);document.querySelector('#export-layer').click()`);
 await b.wait(`/导出图层失败/.test(document.querySelector('#notice').textContent)&&!document.querySelector('#export-layer').disabled`);
 await b.evaluate(`window.fetch=window.layerAssetFetch`);
 await select(textLayer.id);
 const text=await pixels(await download('单层文字.png'));
 assert.deepEqual(text.size,[textLayer.width,textLayer.height]);assert.ok(text.green>40);assert.deepEqual(text.right,[0,0,0,0]);

 const point=await b.evaluate(`(()=>{const r=document.querySelector('#viewport').getBoundingClientRect();return {x:Math.round(r.x+r.width*.55),y:Math.round(r.y+r.height*.55)};})()`);
 const aroundPointer=()=>b.evaluate(`(()=>{const stage=document.querySelector('#stage'),a=stage.getBoundingClientRect(),scale=a.width/stage.offsetWidth;return {scale,x:(${point.x}-a.left)/scale,y:(${point.y}-a.top)/scale};})()`);
 const wheel=deltaY=>b.call('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaY,deltaX:0});
 const initial=await aroundPointer();await wheel(-300);await b.wait(`parseInt(document.querySelector('#zoom-label').textContent)>${Math.round(initial.scale*100)}`);
 await b.evaluate(`document.querySelector('#viewport').scrollTo(110,80)`);
 const before=await aroundPointer();await wheel(-100);
 await b.wait(`parseInt(document.querySelector('#zoom-label').textContent)>${Math.round(before.scale*100)}`);
 const after=await aroundPointer();assert.ok(Math.abs(before.x-after.x)<2&&Math.abs(before.y-after.y)<2,JSON.stringify({before,after}));
 await wheel(100);
 await b.wait(`parseInt(document.querySelector('#zoom-label').textContent)===${Math.round(before.scale*100)}`);

 const key=async(key,modifiers)=>{
  const code='Key'+key.toUpperCase(),windowsVirtualKeyCode=key.toUpperCase().charCodeAt(0);
  await b.call('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode,modifiers});
  await b.call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode,modifiers});
 };
 const textSelector=JSON.stringify(node(textLayer.id));
 await b.evaluate(`document.querySelector(${JSON.stringify(node(layer.id))}).focus()`);
 await key('z',2);await b.wait(`!document.querySelector(${textSelector})`);
 await key('y',2);await b.wait(`!!document.querySelector(${textSelector})`);
 await b.evaluate(`document.querySelector(${JSON.stringify(node(layer.id))}).focus()`);
 await key('z',2);await b.wait(`!document.querySelector(${textSelector})`);
 await key('Z',10);await b.wait(`!!document.querySelector(${textSelector})`);
 await select(textLayer.id);
 const revision=service.current(p.id).revision;
 await b.evaluate(`const field=document.querySelector('#text-form textarea[name="content"]');field.focus();field.setSelectionRange(field.value.length,field.value.length)`);
 assert.equal(await b.evaluate(`document.activeElement===document.querySelector('#text-form textarea[name="content"]')`),true);
 await b.call('Input.insertText',{text:'X'});
 await b.wait(`document.querySelector('#text-form textarea[name="content"]').value==='TESTX'`);
 await key('z',2);
 await b.wait(`document.querySelector('#text-form textarea[name="content"]').value==='TEST'`);
 assert.equal(service.current(p.id).revision,revision);
});

test('近似比例的生成图铺满整数画布，导出设计尺寸并保留原始 PNG，比例差较大时居中适配',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-visual-cover-browser-')),envelopes=[];let browser;
 t.after(async()=>{await browser?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 const call=async(path,body,extra={})=>{
  const res=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await res.json();assert.ok(res.ok,JSON.stringify({path,status:res.status,value}));return value;
 };
 const png=coloredPng(64,128,192,255,{width:1672,height:941,transparentCorner:false});
 const raw=Buffer.from(JSON.stringify({png:png.toString('base64')}));
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const binding=await call('/api/visual-codex/binding');
 const place=async(width,height)=>{
  let p=await call('/api/projects',{name:`缩放验收 ${width} × ${height}`,width,height});
  const base='/api/projects/'+p.id,pageId=p.pages[0].id,requestId=`cover-${width}-${height}`;
  p=await call(base+'/visual-input',{pageId,width,height,functions:'领取奖励',visualRequirements:'摆放一张确定性测试图'});
  const inputDigest=p.visualDrafts.input.digest;
  p=await call(base+'/approve-visual',{inputDigest,scope:'单张界面',maxCalls:1,stopCondition:'一份受控返回即停',actor:'user',purpose:'validation',authorizationEvidence:'本地缩放验收',canvasLayer:true});
  await call('/api/visual-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控缩放验收',context:{projectId:p.id,pageId,inputDigest,approvalId:p.visualDrafts.approvals[0].id}},{'X-LayerScene-Session':binding.sessionToken});
  for(let n=0;n<100&&!envelopes.some(e=>e.requestId===requestId);n++)await delay(20);
  const e=envelopes.find(e=>e.requestId===requestId);assert.ok(e,'应收到一次受控派发');
  const c=e.context,callback=(status,result)=>call('/api/visual-codex/callback/'+requestId,{requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控 PNG',source:{host:'controlled',interface:'known-png',responseId:requestId}}:{})},{Authorization:'Bearer '+e.callback.token});
  await callback('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest,parameters:c.parameters});
  await writeFile(c.storage.rawResultPath,raw);
  const received=await callback('completed',{projectId:p.id,pageId,inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(png)}});
  assert.equal(received.application.status,'applied');
  assert.deepEqual(await readFile(c.storage.candidatePngPath),png);
  const reopened=await call(base+'/open',{}),[layer]=reopened.pages[0].instances;
  assert.equal(layer.id,received.application.placement.instanceId);
  return {id:p.id,layer};
 };
 const near=await place(1280,720),far=await place(1440,720);
 assert.deepEqual([near.layer.x,near.layer.y,near.layer.width,near.layer.height,near.layer.imageFit],[0,0,1280,720,'cover']);
 const containedWidth=1672*(720/941);
 assert.deepEqual([far.layer.x,far.layer.y,far.layer.width,far.layer.height,far.layer.imageFit],[(1440-containedWidth)/2,0,containedWidth,720,undefined]);
 assert.equal(envelopes.length,2);

 browser=await openIsolatedEdge(t,root);if(!browser)return;
 await browser.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root});
 await browser.call('Page.navigate',{url:origin});
 await browser.wait(`!!document.querySelector('#create-form')`);
 await browser.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(near.id)});location.reload()`);
 await browser.wait(`!!document.querySelector('.instance[data-id="${near.layer.id}"] img')`);
 const image=await browser.evaluate(`(async()=>{const img=document.querySelector('.instance[data-id="${near.layer.id}"] img');await img.decode();const style=getComputedStyle(img);return [img.naturalWidth,img.naturalHeight,img.parentElement.style.width,img.parentElement.style.height,style.objectFit,style.objectPosition];})()`);
 assert.deepEqual(image,[1672,941,'1280px','720px','cover','50% 50%']);
 await browser.wait(`document.querySelector('#project-onboarding').hidden`);
 const generatedRow=`document.querySelector('.layer-row[data-id="${near.layer.id}"]')`;
 assert.equal(await browser.evaluate(`${generatedRow}.textContent`),'生成版本 1');
 await browser.evaluate(`${generatedRow}.click();document.querySelector('#export-layer').click()`);
 await browser.wait(`/已开始下载此图层/.test(document.querySelector('#notice').textContent)`);
 const layerExport=join(root,'生成版本 1.png');
 for(let n=0;n<100;n++){
  try{await readFile(layerExport);break;}catch(error){if(error.code!=='ENOENT')throw error;await delay(30);}
 }
 assert.equal((await readFile(layerExport)).readUInt32BE(16),1280);
 await browser.evaluate(`document.querySelector('#export-button').click()`);
 await browser.wait(`document.querySelector('#export-generate')?.disabled===false`);
 await browser.evaluate(`document.querySelector('#export-generate').click()`);
 await browser.wait(`/导出已完成/.test(document.querySelector('#export-status').textContent)`);
 const exported=await browser.evaluate(`(async()=>{
  const img=document.querySelector('#export-files img');await img.decode();
  const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
  const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
  const corners=[[0,0],[1279,0],[0,719],[1279,719]].map(([x,y])=>[...ctx.getImageData(x,y,1,1).data]);
  return {size:[canvas.width,canvas.height],corners,links:[...document.querySelectorAll('#export-files a')].map(a=>a.href)};
 })()`);
 assert.deepEqual(exported.size,[1280,720]);
 assert.deepEqual(exported.corners,Array.from({length:4},()=>[64,128,192,255]));
 const asset=exported.links.find(url=>url.endsWith('/'+near.layer.versionId+'.png'));assert.ok(asset);
 const file=Buffer.from(await(await fetch(asset,{headers})).arrayBuffer());
 assert.deepEqual([file.readUInt32BE(16),file.readUInt32BE(20)],[1280,720]);
 const stored=await fetch(origin+'/api/projects/'+near.id+'/assets/'+near.layer.versionId,{headers});
 assert.deepEqual(Buffer.from(await stored.arrayBuffer()),png);
});

test('矩形视觉稿真实组合保留外围像素，采用、分析、风格与画布导出共享组合字节且原返回保持',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-visual-region-browser-')),envelopes=[];let b;
 t.after(async()=>{await b?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 const call=async(path,body,extra={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},body:body===undefined?undefined:JSON.stringify(body)});const value=await r.json();assert.ok(r.ok,JSON.stringify({path,status:r.status,value}));return value;};
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),source=coloredPng(0,0,128),rawCandidate=coloredPng(255,0,0);
 let p=await call('/api/projects',{name:'矩形保留视觉稿',width:4,height:4});const base='/api/projects/'+p.id;
 p=await call(base+'/references',{pageId:p.pages[0].id,name:'带外围压暗的原图.png',role:'structure',png:source.toString('base64')});const ref=p.referencePlanning.references[0];
 p=await call(base+'/visual-input',{pageId:p.pages[0].id,width:4,height:4,functions:'保留原蒙层与文案数值，仅修改中心美术',visualRequirements:'中心改红',structureReferenceId:ref.id,creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'region',description:'仅中心四个像素改红，外围原样保留',region:{x:1,y:1,width:2,height:2}}});
 p=await call(base+'/approve-visual',{inputDigest:p.visualDrafts.input.digest,scope:'仅中心矩形',maxCalls:1,stopCondition:'一份返回即停',actor:'user',purpose:'validation',authorizationEvidence:'确定性素材协议验收'});
 const binding=await call('/api/visual-codex/binding');await call('/api/visual-codex/requests',{requestId:'region-browser',targetThreadId:binding.targetThreadId,text:'受控原始候选',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals[0].id}},{'X-LayerScene-Session':binding.sessionToken});
 for(let n=0;n<50&&!envelopes.length;n++)await delay(20);const e=envelopes[0],c=e.context;
 const callback=(status,result)=>call('/api/visual-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控整图故意改坏外围',source:{host:'controlled',interface:'known-png',responseId:e.requestId}}:{})},{Authorization:'Bearer '+e.callback.token});
 await callback('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});const raw=Buffer.from(JSON.stringify({png:rawCandidate.toString('base64')}));await writeFile(c.storage.rawResultPath,raw);await callback('completed',{projectId:p.id,pageId:p.pages[0].id,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(rawCandidate)}});
 p=await call(base);const pending=p.visualDrafts.candidates[0],snapshot=await call(base+'/prepare-visual-composition',{candidateId:pending.id});await call(base+'/text',{content:'组合等待期间的新编辑'});
 const stale=await fetch(origin+base+'/finish-visual-composition',{method:'POST',headers,body:JSON.stringify({candidateId:pending.id,inputDigest:pending.inputDigest,snapshotDigest:snapshot.snapshotDigest,png:source.toString('base64')})});assert.equal(stale.status,409);assert.match((await stale.json()).error,/快照|画布版本/);await call(base+'/undo',{});
 b=await openIsolatedEdge(t,root);if(!b)return;await b.call('Page.navigate',{url:origin});const wait=async exp=>{for(let n=0;n<150;n++){if(await b.evaluate(exp))return;await delay(30);}throw new Error('等待失败：'+exp);};
 await wait(`!!document.querySelector('#create-form')`);await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload()`);await wait(`document.querySelector('#visual-button')?.disabled===false`);await wait(`document.querySelector('#project-onboarding').hidden`);
 await b.evaluate(`document.querySelector('#visual-button').click()`);await wait(`document.querySelector('#visual-compose')&&!document.querySelector('#visual-compose').hidden`);await b.evaluate(`document.querySelector('#visual-compose').click()`);await wait(`/实际组合已保存/.test(document.querySelector('#visual-status').textContent)`);
 const pixels=await b.evaluate(`(async()=>{const image=document.querySelector('#visual-candidates img');await image.decode();const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return [...ctx.getImageData(0,0,4,4).data];})()`);
 for(let y=0;y<4;y++)for(let x=0;x<4;x++){const actual=pixels.slice((y*4+x)*4,(y*4+x+1)*4);assert.deepEqual(actual,x>=1&&x<3&&y>=1&&y<3?[255,0,0,255]:x===0&&y===0?[0,0,0,0]:[0,0,128,255]);}
 await b.evaluate(`for(const key of ['layout','text','values','overlay','artwork','changeArea']){document.querySelector('#visual-review-'+key).value='pass';document.querySelector('#visual-review-evidence-'+key).value='独立对照实际组合图与原图，本项符合冻结范围';}document.querySelector('#visual-record-review').click()`);await wait(`/实际保留审核已保存/.test(document.querySelector('#visual-status').textContent)`);await b.evaluate(`document.querySelector('#visual-select').click()`);await wait(`/所选视觉稿已确认/.test(document.querySelector('#visual-status').textContent)`);
 p=await call(base);const candidate=p.visualDrafts.candidates[0],selected=p.referencePlanning.references.find(r=>r.id===p.visualDrafts.selection.referenceId);assert.equal(selected.sha256,candidate.effective.sha256);assert.equal(candidate.sha256,hash(rawCandidate));assert.equal(candidate.rawResultSha256,hash(raw));assert.deepEqual(await readFile(c.storage.candidatePngPath),rawCandidate);assert.deepEqual(await readFile(c.storage.rawResultPath),raw);assert.notEqual(candidate.effective.sha256,candidate.sha256);
 const effective=Buffer.from(await(await fetch(origin+base+'/visual-images/'+candidate.id,{headers})).arrayBuffer()),original=Buffer.from(await(await fetch(origin+base+'/visual-original-images/'+candidate.id,{headers})).arrayBuffer());assert.equal(hash(effective),selected.sha256);assert.deepEqual(original,rawCandidate);
 const style=await call(base+'/save-style',{operationId:'region-style',pageId:p.pages[0].id,candidateId:candidate.id,name:'限区组合风格',rules:{palette:'蓝红',shape:'方形',material:'纯色'}});assert.equal(style.style.references[0].sha256,selected.sha256);
 await call(base+'/continuous-analysis',{pageId:p.pages[0].id,referenceIds:[selected.id],visualBasis:{mode:'uploaded',referenceId:selected.id},instructions:'按实际采用组合图分析'});for(let n=0;n<50&&envelopes.length<2;n++)await delay(20);assert.equal(envelopes[1].context.references[0].sha256,selected.sha256);
 p=(await call(base+'/place-page-source',{pageId:p.pages[0].id,referenceId:selected.id,sourceSha256:selected.sha256})).project;assert.equal(p.versions.at(-1).sha256,selected.sha256);assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.approvals[0].maxCalls,1);
 await call(base+'/save',{});await b.evaluate('location.reload()');await wait(`document.querySelector('#export-button')?.disabled===false`);await b.evaluate(`document.querySelector('#export-button').click()`);await wait(`document.querySelector('#export-generate')?.disabled===false`);await b.evaluate(`document.querySelector('#export-generate').click()`);await wait(`/导出已完成/.test(document.querySelector('#export-status').textContent)`);
 const exported=await b.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);return {pixels:[...ctx.getImageData(0,0,4,4).data],links:[...document.querySelectorAll('#export-files a')].map(a=>a.href)};})()`);assert.deepEqual(exported.pixels,pixels);const assetUrl=exported.links.find(url=>url.endsWith(p.versions.at(-1).id+'.png'));assert.ok(assetUrl);assert.deepEqual(Buffer.from(await(await fetch(assetUrl,{headers})).arrayBuffer()),effective);
 p=await call(base+'/visual-input',{pageId:p.pages[0].id,width:4,height:4,functions:'仅修改中心美术，保留外围内容',creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'description',description:'只调整中心红色饱和度',sourceCandidateId:candidate.id}});
 await b.evaluate(`document.querySelector('#export-back').click();document.querySelector('#visual-button').click()`);await wait(`document.querySelector('#visual-detail-review')?.textContent.includes('${candidate.effective.sha256}')`);
 const sourceSummary=await b.evaluate(`document.querySelector('#visual-detail-review').textContent`);assert.ok(sourceSummary.includes(candidate.id));assert.equal(sourceSummary.includes(candidate.sha256),false,'源图摘要应对应已组合的实际图片，而非原始返回');
 assert.equal(p.visualDrafts.input.detailTarget.source.sha256,candidate.effective.sha256);assert.equal(p.visualDrafts.attempts.length,1);
});

test('图版局部重绘按两处圈选生成独立后继，浏览器显示保留全部外围像素',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-image-version-region-browser-'));
 const {server,origin}=await startTestServer(()=>createEditorServer({root}));
 let b;
 t.after(async()=>{
  await b?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(!response.ok)assert.fail(await response.text());
  return response.headers.get('content-type')?.startsWith('image/')?
   Buffer.from(await response.arrayBuffer()):response.json();
 };
 const width=720,height=450,source=coloredPng(0,0,128,255,{width,height,indexed:true});
 const project=await call('/api/projects',{name:'图版局部重绘像素验收',width,height});
 const projectId=project.id,pageId=project.pages[0].id;
 await call('/api/projects/'+projectId+'/references',{pageId,name:'局部重绘底图.png',role:'structure',png:source.toString('base64'),canvasAction:'append'});
 const base='/api/projects/'+projectId+'/pages/'+pageId,route=base+'/image-edits',graph=()=>call(base+'/image-version-canvas');
 const [original]=(await graph()).nodes;
 const address=new URL(origin);
 address.search=new URLSearchParams({projectId,pageId,nodeId:original.id,view:'versions'});
 b=await openIsolatedEdge(t,root);if(!b)return;
 await b.call('Emulation.setDeviceMetricsOverride',{width:1440,height:950,deviceScaleFactor:1,mobile:false});
 await b.call('Page.navigate',{url:address.href});
 const click=async id=>{
  const selector=JSON.stringify('#'+id);
  await b.wait('!!document.querySelector('+selector+')');
  await b.evaluate('document.querySelector('+selector+').click()');
 };
 await b.wait('!!document.querySelector("#image-version-edit-region")');
 await b.evaluate('if(!document.querySelector("#project-onboarding").hidden)document.querySelector("#project-onboarding-later").click()');
 const cases=[
  {region:{x:90,y:50,width:110,height:75},pixel:[252,0,0,255],paint:[252,0,0,255],instructions:'左上换红色',reverse:true},
  {region:{x:440,y:300,width:165,height:90},pixel:[0,128,64,255],paint:[0,255,0,128],instructions:'右下叠半透明绿色',reverse:false},
 ];
 const nodes=[];
 for(const {region,pixel,paint,instructions,reverse} of cases){
  await b.wait('document.querySelector("#image-version-edit-region").getClientRects().length > 0');
  await click('image-version-edit-region');
  await b.wait('document.querySelector("#image-version-edit-region-map")&&document.querySelector("#image-version-edit-source").naturalWidth===720');
  const bounds=await b.evaluate('(()=>{const img=document.querySelector("#image-version-edit-source");img.scrollIntoView({block:"center"});return img.getBoundingClientRect().toJSON();})()');
  assert.ok(bounds.width>0&&bounds.width<width&&bounds.height<height,'实际框选预览缩放至原图以下');
  const coordinates=[[region.x,region.y],[region.x+region.width,region.y+region.height]];
  if(reverse)coordinates.reverse();
  const [start,end]=coordinates.map(([x,y])=>({x:bounds.left+x*bounds.width/width,y:bounds.top+y*bounds.height/height}));
  await b.call('Input.dispatchMouseEvent',{type:'mouseMoved',...start});
  await b.call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...start});
  await b.call('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,...end});
  await b.call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...end});
  await b.evaluate('(()=>{const field=document.querySelector("#image-version-edit-region-instructions-1");field.value='+JSON.stringify(instructions)+';field.dispatchEvent(new Event("input"));})()');
  await click('image-version-edit-submit');
  await b.wait('!document.querySelector("#image-version-edit-form")');
  const request=(await graph()).requests.find(task=>task.regions?.[0]?.instructions===instructions);
  assert.deepEqual(request.regions,[{number:1,...region,instructions}]);
  const taskRoute=route+'/'+request.requestId,attemptId=randomUUID();
  await call(taskRoute+'/begin',{attemptId});
  const raw=coloredPng(...paint,{width,height,transparentCorner:false}),resultPath=join(root,attemptId+'.png');
  await writeFile(resultPath,raw);
  const result=(await call(taskRoute+'/sync',{attemptId,status:'completed',resultPath})).attempts[0].result;
  assert.deepEqual(await call(result.raw.url),raw);
  const node=(await graph()).nodes.find(item=>item.id===result.nodeId);
  assert.deepEqual(node.parent,{nodeId:original.id,versionId:original.versionId,sha256:original.preview.sha256});
  nodes.push(node);
  const nodeButton='image-version-node-'+node.id;
  await b.wait('!!document.getElementById('+JSON.stringify(nodeButton)+')');
  await click(nodeButton);
  const comparison=await b.evaluate('(async(region,pixel,originalUrl)=>{'+
   'const output=document.querySelector(".image-version-large"),base=new Image();base.src=originalUrl;'+
   'await Promise.all([output.decode(),base.decode()]);'+
   'const canvas=document.createElement("canvas");canvas.width=base.naturalWidth;canvas.height=base.naturalHeight;'+
   'const {width,height}=canvas,ctx=canvas.getContext("2d",{willReadFrequently:true});'+
   'ctx.drawImage(base,0,0);const before=ctx.getImageData(0,0,width,height).data;'+
   'ctx.clearRect(0,0,width,height);ctx.drawImage(output,0,0);const after=ctx.getImageData(0,0,width,height).data;'+
   'let insideDifferences=0,outsideDifferences=0;'+
   'for(let y=0;y<height;y++)for(let x=0;x<width;x++){const offset=(y*width+x)*4;'+
   'const inside=x>=region.x&&x<region.x+region.width&&y>=region.y&&y<region.y+region.height;'+
   'if([0,1,2,3].some(c=>after[offset+c] !== (inside?pixel[c]:before[offset+c]))){'+
   'if(inside)insideDifferences++;else outsideDifferences++;}}'+
   'return {width:output.naturalWidth,height:output.naturalHeight,insideDifferences,outsideDifferences};'+
   '})(...'+JSON.stringify([region,pixel,original.preview.url])+')');
  assert.deepEqual(comparison,{width,height,insideDifferences:0,outsideDifferences:0});
  await click('image-version-node-'+original.id);
 }
 assert.notEqual(nodes[0].id,nodes[1].id);
 assert.notEqual(nodes[0].preview.sha256,nodes[1].preview.sha256);
});

test('选中美术层经真实画布聊天采用后，范围外导出像素、独立文字数值和压暗蒙层精确保留',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-preservation-browser-')),service=new ProjectService(join(root,'projects')),envelopes=[];let b;
 t.after(async()=>{await b?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 const call=async(path,body,extra={})=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.ok(response.ok,JSON.stringify({path,status:response.status,value}));return value;};
 let p=await call('/api/projects',{name:'局部改造保留',width:160,height:96});const base='/api/projects/'+p.id;
 const add=async(name,png,placement)=>{p=await call(base+'/import',{name,png:png.toString('base64')});const n=p.pages[0].instances.at(-1);p=await call(base+'/transform',{instanceId:n.id,changes:placement});return p.pages[0].instances.find(v=>v.id===n.id);};
 const background=await add('原蓝色背景',coloredPng(0,0,255),{x:0,y:0,width:160,height:96});
 const overlay=await add('弹窗外压暗蒙层',coloredPng(0,0,0,128),{x:0,y:0,width:160,height:96});
 const artwork=await add('局部红色美术',coloredPng(255,0,0),{x:20,y:36,width:20,height:20});
 p=await call(base+'/text',{name:'固定文案与数值',content:'领取100',role:'value',style:{fontFamily:'sans-serif',fontSize:14,color:'#00ff00'}});const text=p.pages[0].instances.at(-1);p=await call(base+'/transform',{instanceId:text.id,changes:{x:80,y:10,width:78,height:24}});const original=structuredClone(p.pages[0].instances);
 await call(base+'/save',{});b=await openIsolatedEdge(t,root);if(!b)return;await b.call('Page.navigate',{url:origin});
 const wait=async expression=>{for(let n=0;n<150;n++){if(await b.evaluate(expression))return;await delay(30);}throw new Error('浏览器等待失败：'+expression);};
 await wait(`!!document.querySelector('#create-form')`);await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload()`);
 await b.wait(`document.querySelector('#editor')?.hidden===false && document.querySelector('#project-onboarding').hidden`);
 const exported=async()=>{await b.evaluate(`document.querySelector('#export-button').click()`);await wait(`document.querySelector('#export-generate')?.disabled===false`);await b.evaluate(`document.querySelector('#export-generate').click()`);await wait(`/导出已完成/.test(document.querySelector('#export-status').textContent)`);const pixels=await b.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const c=document.createElement('canvas');c.width=160;c.height=96;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(0,0,160,96).data];})()`);await b.evaluate(`document.querySelector('#export-back').click()`);return pixels;};
 const before=await exported();
 await b.evaluate(`document.querySelector('.instance[data-id="${artwork.id}"]').click();document.querySelector('#codex-instruction').value='仅将选中美术层移至 x=40；变化区域 x=20..60,y=36..56；保留其他图层、领取100和压暗蒙层';document.querySelector('#codex-submit').click()`);
 for(let n=0;n<150&&!envelopes.length;n++)await delay(30);assert.equal(envelopes.length,1);const e=envelopes[0];assert.equal(e.context.instanceId,artwork.id);
 const response=await call('/api/codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'确定性布局候选，零图片调用',source:{host:'controlled',interface:'pixel-preservation-test',responseId:e.requestId},result:{projectId:p.id,pageId:p.pages[0].id,instanceId:artwork.id,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'transform',changes:{x:40}}]}},{Authorization:'Bearer '+e.callback.token});
 const candidateId=response.application.candidateId;await wait(`!!document.querySelector('#adopt-${candidateId}')`);await b.evaluate(`document.querySelector('#adopt-${candidateId}').click()`);await wait(`/已采用/.test(document.querySelector('#codex-status').textContent)`);
 const after=await exported();let outsideDifferences=0,insideDifferences=0;
 for(let y=0;y<96;y++)for(let x=0;x<160;x++){const i=(y*160+x)*4,changed=before.slice(i,i+4).some((v,n)=>v!==after[i+n]);if(changed){if(x>=20&&x<60&&y>=36&&y<56)insideDifferences++;else outsideDifferences++;}}
 assert.equal(outsideDifferences,0);assert.ok(insideDifferences>400,'明确变化区的实际画布像素发生变化');assert.deepEqual(after.slice((80*160+150)*4,(80*160+150)*4+4),[0,0,127,255],'外围蓝底仍被独立黑蒙层压暗');
 p=await call(base+'/open',{});for(const id of [background.id,overlay.id,text.id])assert.deepEqual(p.pages[0].instances.find(n=>n.id===id),original.find(n=>n.id===id));assert.equal(p.pages[0].instances.find(n=>n.id===text.id).content,'领取100');assert.equal(p.visualDrafts?.attempts?.length??0,0);assert.equal(envelopes.length,1);
});

test('真实浏览器从顶部导出，原快照可重试且保留透明、图片变换、层次与普通文字',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-export-browser-')),service=new ProjectService(join(root,'projects'));
 // 浏览器关闭后才删除测试目录。
 let browserPage;
 t.after(async()=>{await browserPage?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 let p=await service.create({name:'真实导出绘制',width:160,height:96});
 const red=coloredPng(255,0,0),blue=coloredPng(0,0,255);
 p=await service.importPng(p.id,{name:'红色原图',bytes:red});const first=p.pages[0].instances[0];await service.transform(p.id,first.id,{x:10,y:10,width:40,height:40});
 p=await service.importPng(p.id,{name:'旋转蓝图',bytes:blue});const second=p.pages[0].instances[1];await service.transform(p.id,second.id,{x:30,y:30,width:40,height:20,rotation:90});
 p=await service.addText(p.id,{name:'独立文字',content:'iiii'});const text=p.pages[0].instances[2];await service.transform(p.id,text.id,{x:80,y:10,width:70,height:40});await service.updateText(p.id,text.id,{style:{fontFamily:'monospace',fontSize:20,color:'#00ff00'}});
 p=await service.importPng(p.id,{name:'隐藏图片',bytes:blue});const hidden=p.pages[0].instances[3];await service.transform(p.id,hidden.id,{width:160,height:96});await service.layers(p.id,{action:'visibility',ids:[hidden.id],visible:false});await service.save(p.id);
 const {server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){return {};}}}}));t.after(()=>new Promise(r=>server.close(r)));
 const origin=`http://127.0.0.1:${server.address().port}`;browserPage=await openIsolatedEdge(t,root);if(!browserPage)return;
 await browserPage.call('Emulation.setDeviceMetricsOverride',{width:1500,height:900,deviceScaleFactor:1,mobile:false});
 await browserPage.call('Page.navigate',{url:origin});
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`!!document.querySelector('#create-form')`))break;await delay(30);}
 await browserPage.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload();`);
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`document.querySelector('#export-button')?.disabled===false`))break;await delay(30);}
 assert.equal(await browserPage.evaluate(`document.querySelector('#project-onboarding').hidden`),true);
 await browserPage.evaluate(`if(document.querySelector('#canvas-page-list').hidden)document.querySelector('#canvas-page-list-toggle').click();document.querySelector('#canvas-edit-toggle').click();`);
 await browserPage.wait(`document.querySelector('#viewport .instance')?.getClientRects().length>0`);
 await browserPage.evaluate(`(() => {
  const request=window.fetch.bind(window);
  window.fetch=async (path,options)=>{
   const reply=await request(path,options);
   if(String(path).endsWith('/prepare-export'))window.exportSnapshot=(await reply.clone().json()).id;
   if(String(path).endsWith('/finish-export')&&!reply.ok){
    const body=await reply.text();
    await new Promise(resolve=>{window.releaseExportFailure=resolve;});
    return new Response(body,{status:reply.status,headers:reply.headers});
   }
   return reply;
  };
 })()`);
 await browserPage.evaluate(`document.querySelector('.instance').click();document.querySelector('#export-button').click();`);
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`document.querySelector('#export-generate')?.disabled===false`))break;await delay(30);}
 assert.match(await browserPage.evaluate(`document.querySelector('#export-scope').textContent`),/页面 1/);
 const exportId=await browserPage.evaluate('window.exportSnapshot');
 assert.match(exportId,/^[0-9a-f-]{36}$/);
 const destination=join(service.directory(p.id),'exports',exportId),occupied=join(destination,'occupied.txt');
 assert.equal(await browserPage.evaluate("document.querySelector('#export-originals').checked"),false);
 await browserPage.evaluate("document.querySelector('#export-originals').click()");
 assert.equal(await browserPage.evaluate("document.querySelector('#export-project-backup').checked"),false);
 await browserPage.evaluate("document.querySelector('#export-project-backup').click()");
 await mkdir(destination,{recursive:true});
 await writeFile(occupied,'受控目录占用');
 await browserPage.evaluate(`document.querySelector('#export-generate').click()`);
 await browserPage.wait(`typeof window.releaseExportFailure==='function'`);
 await browserPage.evaluate(`document.querySelector('#export-back').click()`);
 await browserPage.evaluate(`(async()=>{window.releaseExportFailure();await new Promise(resolve=>requestAnimationFrame(resolve));})()`);
 assert.equal(await readFile(occupied,'utf8'),'受控目录占用');
 await rm(occupied);
 await rmdir(destination);
 await browserPage.evaluate(`document.querySelector('#export-button').click()`);
 await browserPage.wait(`document.querySelector('#export-generate').textContent.includes('重试本次导出')`);
 await browserPage.evaluate(`document.querySelector('#export-generate').click()`);
 let status;for(let n=0;n<200;n++){status=await browserPage.evaluate(`document.querySelector('#export-status').textContent`);if(/导出已完成|导出失败/.test(status))break;await delay(30);}
 assert.match(status,/导出已完成/);
 assert.equal(await browserPage.evaluate('window.exportSnapshot'),exportId);
 const pixels=await browserPage.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const c=document.createElement('canvas');c.width=160;c.height=96;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const pixel=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data);let green=0,minX=1000,maxX=-1;const data=ctx.getImageData(80,10,70,40).data;for(let i=0;i<data.length;i+=4)if(data[i+1]>150&&data[i]<30&&data[i+2]<30&&data[i+3]>150){green++;const x=(i/4)%70;minX=Math.min(minX,x);maxX=Math.max(maxX,x);}return {empty:pixel(0,0),red:pixel(25,25),blueOverRed:pixel(45,35),rotated:pixel(50,25),outside:pixel(65,45),green,greenWidth:maxX-minX+1,links:Array.from(document.querySelectorAll('#export-files a'),a=>a.href)};})()`);
 assert.deepEqual(pixels.empty,[0,0,0,0]);assert.deepEqual(pixels.red,[255,0,0,255]);assert.deepEqual(pixels.blueOverRed,[0,0,255,255]);assert.deepEqual(pixels.rotated,[0,0,255,255]);assert.deepEqual(pixels.outside,[0,0,0,0]);assert.ok(pixels.green>25,'普通文字应在独立文字框中实际绘制为绿色');assert.ok(pixels.greenWidth>=35&&pixels.greenWidth<=48,'20px等宽字体的iiii应按四个约12px字格排列');
 // 独立预期来自真实编辑器 DOM 的浏览器截图，不从导出布局重算字形。
 await browserPage.evaluate(`document.querySelector('#export-back').click();document.querySelector('#fit-button').click();`);
 await browserPage.wait(`document.querySelector('#stage')?.getBoundingClientRect().width===160`);
 const clip=await browserPage.evaluate(`(()=>{const r=document.querySelector('#stage').getBoundingClientRect();return {x:r.x+80,y:r.y+10,width:70,height:40,scale:1};})()`);
 const screenshot=await browserPage.call('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:true});
 const liveText=await browserPage.evaluate(`(async()=>{const img=new Image();img.src='data:image/png;base64,${screenshot.data}';await img.decode();const c=document.createElement('canvas');c.width=70;c.height=40;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const data=ctx.getImageData(0,0,70,40).data;let minX=1000,maxX=-1,green=0;for(let i=0;i<data.length;i+=4)if(data[i+1]>150&&data[i]<30&&data[i+2]<30){green++;const x=(i/4)%70;minX=Math.min(minX,x);maxX=Math.max(maxX,x);}return {width:maxX-minX+1,green,imageWidth:img.width,imageHeight:img.height,dpr:devicePixelRatio,stageTransform:getComputedStyle(document.querySelector('#stage')).transform};})()`);
 assert.ok(Math.abs(liveText.width-pixels.greenWidth)<=1,`交付字体字形范围应与真实画布一致：${JSON.stringify({liveText,exportedWidth:pixels.greenWidth})}`);
 const headers={'X-LayerScene-Token':(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]};
 const original=await fetch(pixels.links.find(h=>h.endsWith('/originals/'+first.versionId+'.png')),{headers});assert.deepEqual(Buffer.from(await original.arrayBuffer()),red);
 const layout=await (await fetch(pixels.links.find(h=>h.endsWith('/layout.json')),{headers})).json();
 for(const layer of layout.layers.filter(item=>item.type==='image')){
  const data=Buffer.from(await (await fetch(pixels.links.find(h=>h.endsWith('/'+layer.asset)),{headers})).arrayBuffer());
  assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],[layer.width,layer.height]);
 }
 const archiveLink=pixels.links.find(h=>h.endsWith('/project.layerscene.json'));assert.ok(archiveLink,'真实导出入口提供同快照工程备份');
 const archive=await(await fetch(archiveLink,{headers})).json(),saved=JSON.parse(Buffer.from(archive.files.find(f=>f.path==='project.json').base64,'base64'));
 assert.deepEqual(saved.pages[0].instances.map(n=>[n.type,n.x,n.y,n.width,n.height,n.rotation]),[['image',10,10,40,40,0],['image',30,30,40,20,90],['text',80,10,70,40,0],['image',0,0,160,96,0]]);
 assert.equal(saved.pages[0].instances[2].content,'iiii');assert.equal(saved.pages[0].instances[3].visible,false);
 assert.deepEqual(Buffer.from(archive.files.find(f=>f.path===`assets/${first.versionId}.png`).base64,'base64'),red);
 assert.equal(await browserPage.evaluate(`document.querySelector('#workflow-panel').hidden && document.querySelector('.instance').classList.contains('selected')`),true);
});

async function nodeExportFixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-node-export-')),data=join(root,'projects'),service=new ProjectService(data);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:data,service})),windows=[];
 t.after(async()=>{
  for(const browser of windows)await browser.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const request=async(path,body)=>{
  const res=await fetch(origin+path,{method:body?'POST':'GET',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.ok(res.ok,path+' '+res.status);
  return res.json();
 };
 const {id:projectId,pages:[{id:pageId}]}=await request('/api/projects',{name:'分层导出',width:320,height:180});
 const base='/api/projects/'+projectId,route=base+'/pages/'+pageId+'/image-version-canvas';
 await request(base+'/text',{content:'工程文字'});
 const png=coloredPng(26,80,160,255,{width:320,height:180}).toString('base64');
 await request(base+'/references',{pageId,name:'蓝色原图.png',role:'structure',canvasAction:'append',png});
 await request(base+'/save',{});
 const {nodes:[source]}=await request(route);
 async function openWindow({legacyRoutes=false}={}){
  const browser=await openIsolatedEdge(t,join(root,'window-'+windows.length));if(!browser)return;
  windows.push(browser);
  if(legacyRoutes){
   await browser.call('Network.enable');
   await browser.call('Network.setBlockedURLs',{urls:['*/layer-image-picker.js*']});
  }
  await browser.call('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await browser.call('Page.navigate',{url:origin+'?'+new URLSearchParams({projectId,pageId,nodeId:source.id,view:'versions'})});
  await browser.wait('!!document.querySelector("#image-version-open-layered-node")');
  const click=async selector=>{
   await browser.wait(`document.querySelector('${selector}')?.getClientRects().length&&!document.querySelector('${selector}').disabled`);
   await browser.evaluate(`document.querySelector('${selector}').click()`);
  };
  const edit=async content=>{
   await click('#image-version-open-layered-node');
   await click('#node-layer-add-text');
   await browser.evaluate(`(()=>{const field=document.querySelector('#node-layer-text');field.value=${JSON.stringify(content)};field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  };
  return {...browser,click,edit};
 }
 const readNode=async()=>{
  const node=(await request(route)).nodes.find(item=>item.id===source.id);
  return (await request(node.preview.layoutUrl)).layout;
 };
 return {root,openWindow,readNode,source,request,route,pageId,reopen:()=>new ProjectService(data).open(projectId)};
}

for(const mode of ['手动','自动'])test(`节点分层保存后立即单页导出（${mode}），实际布局采用同修订的工程分层`,browserTestOptions,async t=>{
 const {openWindow,readNode,pageId,reopen}=await nodeExportFixture(t),w=await openWindow();if(!w)return;
 await w.edit('节点文字');
 if(mode==='手动')await w.click('#node-layer-save');
 await w.wait('document.querySelector("#node-layer-status").textContent.includes("已保存")');
 await w.click('#node-layer-return');
 await w.click('#export-button');
 await w.wait('!document.querySelector("#export-status").textContent.includes("正在核对")');
 assert.equal(await w.evaluate('document.querySelector("#export-generate").disabled'),false,await w.evaluate('document.querySelector("#export-status").textContent'));
 await w.click('#export-generate');
 await w.wait('document.querySelector("#export-status").textContent.includes("导出已完成")');
 const layout=await w.evaluate('fetch(document.querySelector(\'#export-files a[href$="layout.json"]\').href).then(response=>response.json())');
 const saved=await reopen();
 assert.equal(layout.pageId,pageId);
 assert.equal(layout.revision,saved.revision);
 assert.match(await w.evaluate('document.querySelector("#export-scope").textContent'),new RegExp('工程分层.*修订 '+saved.revision));
 assert.deepEqual(layout.layers.filter(layer=>layer.type==='text').map(layer=>layer.content),['工程文字']);
 assert.equal((await readNode()).layers.at(-1).content,'节点文字');
 await w.click('#export-back');
 await w.wait('document.querySelector("#image-version-open-layered-node")?.getClientRects().length');
});

for(const when of ['节点保存前','打开前','生成前'])test(`单页导出核对另一窗口在${when}保存的工程修改，再次确认后导出`,browserTestOptions,async t=>{
 const {openWindow,readNode,reopen}=await nodeExportFixture(t),w=await openWindow();if(!w)return;
 async function saveNode(){
  await w.edit('节点单独保留');
  await w.click('#node-layer-save');
  await w.wait('document.querySelector("#node-layer-status").textContent.includes("已保存")');
  await w.click('#node-layer-return');
 }
 if(when!=='节点保存前')await saveNode();
 const other=await openWindow();
 // 保留首窗已读的工程修订，直到导出发现外部保存。只暂缓一次后台检查。
 await w.evaluate(`(()=>{
  const send=window.fetch;
  window.fetch=async(...args)=>{
   const response=await send(...args);
   if(String(args[0]).endsWith('/canvas-updates')){
    window.fetch=send;
    await new Promise(resolve=>window.releaseCanvasUpdate=resolve);
   }
   return response;
  };
 })()`);
 await w.wait('!!window.releaseCanvasUpdate');
 const previous=await reopen();
 if(when==='生成前'){
  await w.click('#export-button');
  await w.wait('!document.querySelector("#export-generate").disabled');
 }
 await other.click('#canvas-edit-toggle');
 await other.click('#stage .instance');
 await other.evaluate(`(()=>{
  const field=document.querySelector('#text-form textarea');
  field.value='另窗工程文字';field.dispatchEvent(new Event('input',{bubbles:true}));field.form.requestSubmit();
 })()`);
 await other.wait('document.querySelector("#stage").textContent.includes("另窗工程文字")');
 await other.click('#save-button');
 await other.wait('document.querySelector("#save-state").textContent==="已保存"');
 if(when==='节点保存前')await saveNode();
 const latest=await reopen();
 await w.click(when==='生成前'?'#export-generate':'#export-button');
 await w.wait('!document.querySelector("#export-generate").disabled&&!document.querySelector("#export-status").textContent.includes("正在")');
 assert.match(await w.evaluate('document.querySelector("#export-status").textContent'),/变化|更新|冲突/);
 assert.equal(await w.evaluate('document.querySelector("#export-generate").textContent'),'重新核对页面');
 assert.ok(latest.revision>previous.revision);
 assert.match(await w.evaluate('document.querySelector("#export-scope").textContent'),new RegExp('修订 '+previous.revision+' ·'));
 await w.evaluate('window.releaseCanvasUpdate()');
 await w.click('#export-generate');
 await w.wait(`document.querySelector("#export-scope").textContent.includes("修订 ${latest.revision}")&&!document.querySelector("#export-generate").disabled`);
 assert.equal(await w.evaluate('document.querySelector("#export-files a")===null'),true);
 await w.click('#export-generate');
 await w.wait('document.querySelector("#export-status").textContent.includes("导出已完成")');
 const layout=await w.evaluate('fetch(document.querySelector(\'#export-files a[href$="layout.json"]\').href).then(response=>response.json())');
 assert.equal(layout.revision,latest.revision);
 assert.equal(layout.layers.find(layer=>layer.type==='text').content,'另窗工程文字');
 assert.equal((await readNode()).layers.at(-1).content,'节点单独保留');
});

test('旧缩略图迟到后，卡片、详情、对比和改图显示同一个最新保存版',browserTestOptions,async t=>{
 const {openWindow,request,route,source}=await nodeExportFixture(t),w=await openWindow();if(!w)return;
 const card='#image-version-node-'+source.id;
 await w.edit('分支');
 await w.click('#node-layer-branch');
 await w.wait('document.querySelectorAll(".image-version-node").length===2');
 const peer=(await request(route)).nodes.find(node=>node.id!==source.id);
 assert.equal(peer.parent.versionId,source.versionId);
 await w.wait(`document.querySelector("#image-version-node-${peer.id}").getAttribute("aria-pressed")==="true"`);
 await w.click(card);
 const position=()=>w.evaluate(`(()=>{const card=document.querySelector("${card}");return [card.style.left,card.style.top];})()`);
 const before=await position();
 await w.evaluate(`(()=>{
  const send=window.fetch;
  window.fetch=async(url,options)=>{
   const result=await send(url,options);
   if(options?.method==='POST'&&String(url).includes('/nodes/${source.id}/')&&String(url).endsWith('/thumbnail')&&!window.releaseOld){
    if(!result.ok)throw new Error('首版缩略图生成失败');
    await new Promise(resolve=>window.releaseOld=resolve);
    window.lateReturned=true;
   }
   return result;
  };
 })()`);
 const image=async selector=>{
  await w.wait(`!!document.querySelector('${selector}')?.naturalWidth`);
  return w.evaluate(`(()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
   canvas.getContext('2d').drawImage(document.querySelector('${selector}'),0,0);return canvas.toDataURL();})()`);
 };
 await w.edit('第一版');
 await w.click('#node-layer-save');
 await w.wait('!!window.releaseOld');
 await w.click('#node-layer-return');
 assert.match(await w.evaluate(`document.querySelector('${card}').innerText`),/预览更新中/);
 const old=await image('.image-version-large');
 await w.edit('第二版');
 await w.click('#node-layer-save');
 await w.wait('document.querySelector("#node-layer-status").textContent.includes("已保存")');
 await w.click('#node-layer-return');
 const latest=(await request(route)).nodes.find(node=>node.id===source.id);
 await w.wait(`document.querySelector('${card} img').src.includes('${latest.versionId}')`);
 const current=await image(card+' img');
 assert.ok(current!==old);
 await w.evaluate('window.releaseOld()');
 await w.wait('window.lateReturned');
 assert.deepEqual(await position(),before);
 assert.ok(await image(card+' img')===current);
 assert.ok(await image('.image-version-large')===current);
 await w.click('#image-version-compare-start');
 await w.click('#image-version-node-'+peer.id);
 assert.ok(await image('#image-version-compare-left-image')===current);
 assert.equal(await w.evaluate('document.querySelector("#image-version-compare-left-version").textContent'),'图版 '+latest.versionId);
 await w.click('#image-version-compare-close');
 await w.click('#image-version-edit-whole');
 assert.ok(await image('#image-version-edit-source')===current);
 assert.ok(await w.evaluate('document.querySelector("#image-version-edit-source").src.includes("'+latest.versionId+'")'));
});

async function layerGestureFixture(t,node){
 const fixture=await nodeExportFixture(t),w=await fixture.openWindow();if(!w)return;
 if(node){
  await w.edit('下层');
  await w.click('#node-layer-add-text');
 }else{
  await w.click('#canvas-edit-toggle');
  const n=await w.evaluate('document.querySelectorAll("#stage .instance").length');
  await w.click('#add-text');
  await w.wait(`document.querySelectorAll("#stage .instance").length===${n+1}`);
  await w.click('#add-text');
  await w.wait(`document.querySelectorAll("#stage .instance").length===${n+2}`);
 }
 const prefix=node?'#node-layer-':'#project-layer-';
 const stage=node?'#node-layer-design':'#stage',rows=node?'#node-layer-list button':'#layer-list button';
 const layers=node?'#node-layer-design button':'#stage .instance';
 const selected=()=>w.evaluate(`[...document.querySelectorAll('${rows}')].flatMap((row,i)=>row.getAttribute("aria-pressed")==="true"?[i]:[])`);
 const positions=()=>w.evaluate(`[...document.querySelectorAll('${layers}')].slice(-2).map(item=>[parseFloat(item.style.left),parseFloat(item.style.top)])`);
 const start=node?[[40,23],[40,23]]:[[24,24],[24,24]];
 assert.deepEqual(await positions(),start);
 const chooseA=async()=>{
  const row=rows+':nth-child(2)';
  await w.evaluate(`document.querySelector('${row}').scrollIntoView({block:"nearest"})`);
  await (await pointer(await point(row))).release();
  assert.deepEqual(await selected(),[1]);
 };
 const point=(selector=layers+':last-child')=>w.evaluate(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.left+8),y:Math.round(r.top+8)}})()`);
 const pointer=async (origin,modifiers=0,count=1)=>{
  const send=(type,x=0,y=0)=>w.call('Input.dispatchMouseEvent',{type,x:origin.x+x,y:origin.y+y,button:'left',
   buttons:type==='mouseReleased'?0:1,clickCount:count,modifiers});
  await send('mousePressed');
  return {move:(x,y)=>send('mouseMoved',x,y),release:(x,y)=>send('mouseReleased',x,y)};
 };
 const drag=async (x,y=0,modifiers=0)=>{
  const p=await pointer(await point(),modifiers);await p.move(x,y);await p.release(x,y);
 };
 return {...fixture,w,prefix,stage,rows,layers,selected,positions,start,chooseA,point,pointer,drag};
}

for(const node of [false,true])test(`${node?'节点':'工程'}分层按下保留选择，微抖单击与拖动在 3 像素处分界`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,chooseA,selected,positions,start,point,pointer,drag,prefix}=f;
 await chooseA();
 const micromove=await pointer(await point());
 assert.deepEqual(await selected(),[1]);
 await micromove.move(2,0);await micromove.release(2,0);
 assert.deepEqual(await selected(),[0]);
 assert.deepEqual(await positions(),start);
 await chooseA();
 const back=await pointer(await point());
 await back.move(3,0);await back.move(0,0);await back.release();
 assert.deepEqual(await selected(),[1]);
 assert.deepEqual(await positions(),start);
 await w.click(prefix+'clear');
 await drag(12);
 assert.deepEqual(await selected(),[]);
 assert.deepEqual(await positions(),start);
 await chooseA();
 await drag(3);
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("位置已更新")');
 assert.deepEqual(await selected(),[1]);
 assert.deepEqual(await positions(),node?[[43,23],[40,23]]:[[27,24],[24,24]]);
 await drag(0);
 assert.deepEqual(await selected(),[0]);
 await drag(0,95);
 if(!node)await w.wait('!document.querySelector("#page-source-file").disabled');
 await chooseA();
 await drag(4,0);
 if(!node)await w.wait('!document.querySelector("#page-source-file").disabled');
 assert.deepEqual(await positions(),node?[[47,23],[40,118]]:[[31,24],[24,119]]);
 assert.deepEqual(await selected(),[1]);
 await drag(0);
 assert.deepEqual(await selected(),[0]);
});

for(const node of [false,true])test(`${node?'节点':'工程'}分层多选和组去重同移，锁定成员阻止整次移动`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,chooseA,selected,positions,start,drag,prefix,rows}=f;
 const waitChange=async message=>{
  if(!node)await w.wait(`document.querySelector('#notice').textContent.includes('${message}')`);
 };
 await chooseA();
 await drag(0,0,8);
 assert.deepEqual(await selected(),[0,1]);
 await drag(9,5);
 const moved=node?[[49,28],[49,28]]:[[33,29],[33,29]];
 assert.deepEqual(await positions(),moved);
 await waitChange('位置已更新');
 assert.deepEqual(await selected(),[0,1]);
 await w.click(prefix+'undo');
 await waitChange('已撤销');
 assert.deepEqual(await positions(),start);
 await w.click(prefix+'redo');
 await waitChange('已重做');
 assert.deepEqual(await positions(),moved);
 await w.click(prefix+'group');
 await w.wait(`document.querySelector('${rows}').textContent.startsWith("组")`);
 await drag(7);
 await waitChange('位置已更新');
 assert.deepEqual(await positions(),node?[[56,28],[56,28]]:[[40,29],[40,29]]);
 if(node){
  await w.evaluate(`(()=>{
   const input=document.querySelector('#node-layer-x');input.value='49';input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
 }else{
  await w.click(prefix+'undo');await waitChange('已撤销');
 }
 assert.deepEqual(await positions(),moved);
 await drag(0,0,1);
 assert.deepEqual(await selected(),[1]);
 await w.click(rows);
 await drag(0,0,8);
 assert.deepEqual(await selected(),[0,1]);
 await drag(-9,-5);
 await waitChange('位置已更新');
 assert.deepEqual(await positions(),start);
 await drag(0,0,1);
 await w.click(prefix+'lock-selection');
 await w.wait(`document.querySelector('${rows}:nth-child(2)').textContent.includes("锁定")`);
 await w.click(rows);
 await drag(8);
 assert.deepEqual(await positions(),start);
 assert.match(await w.evaluate(`document.querySelector('${node?'#node-layer-status':'#notice'}').innerText`),/已锁定/);
});

for(const node of [false,true])test(`${node?'节点':'工程'}分层取消及丢失捕获还原预览和属性草稿`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,chooseA,selected,positions,start,point,pointer,layers,drag}=f;
 await chooseA();
 const content=node?'#node-layer-text':'#text-form [name=content]';
 const x=node?'#node-layer-x':'#properties-form [name=x]';
 const name=node?'#node-layer-name':'#text-form [name=name]';
 const edit=(selector,value)=>w.evaluate(`(()=>{
  const input=document.querySelector('${selector}');input.value='${value}';input.dispatchEvent(new Event('input',{bubbles:true}));
 })()`);
 const values=()=>w.evaluate(`['${content}','${x}','${name}'].map(s=>document.querySelector(s).value)`);
 await edit(content,'文字草稿');
 await edit(name,node?'':'名称草稿');
 await edit(x,node?'':'75');
 const draft=['文字草稿',node?'':'75',node?'':'名称草稿'];
 for(const reason of ['Escape','lostpointercapture','pointercancel','blur']){
  const p=await pointer(await point());
  await p.move(18,0);
  assert.deepEqual(await positions(),node?[[58,23],[40,23]]:[[42,24],[24,24]]);
  if(reason==='Escape'){
   for(const type of ['keyDown','keyUp'])await w.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  }else if(reason==='blur')await w.evaluate('window.dispatchEvent(new Event("blur"))');
  else{
   const capture=node?'#node-layer-viewport':layers+':last-child';
   assert.ok(await w.evaluate(`document.querySelector('${capture}').hasPointerCapture(1)`));
   await w.evaluate(`document.querySelector('${capture}').${reason==='pointercancel'?'dispatchEvent(new PointerEvent("pointercancel",{pointerId:1}))':'releasePointerCapture(1)'}`);
  }
  await p.move(20,0);await p.release(20,0);
  assert.deepEqual(await positions(),start,reason);
  assert.deepEqual(await selected(),[1],reason);
  assert.deepEqual(await values(),draft,reason);
 }
 await drag(8);
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("位置已更新")');
 assert.deepEqual(await values(),draft);
});

for(const node of [false,true])test(`${node?'节点':'工程'}分层缩放后按设计坐标移动并保存重开`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,chooseA,selected,positions,start,point,pointer,drag,prefix,reopen,readNode}=f;
 const zoom=node?'#node-layer-zoom':'#zoom-label';
 const saved=()=>w.wait(node?'document.querySelector("#node-layer-status").textContent.includes("已保存")&&!document.querySelector("#node-layer-save").disabled':'document.querySelector("#save-state").textContent==="已保存"');
 await w.click(node?'#node-layer-save':'#save-button');
 await saved();
 await chooseA();
 const evidence=process.env.LAYERSCENE_GESTURE_EVIDENCE;
 async function screenshot(label){
  if(!evidence)return;
  await mkdir(evidence,{recursive:true});
  const {data}=await w.call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(evidence,(node?'node':'project')+'-'+label+'.png'),Buffer.from(data,'base64'));
 }
 const [a,b]=start;
 for(const [scale,expected] of [[50,48],[100,72],[200,84]]){
  await w.click(node?'#node-layer-fit':'#fit-button');
  if(scale!==100){
   const direction=scale===50?1:-1;
   for(const delta of [200,110.62837])await w.call('Input.dispatchMouseEvent',{type:'mouseWheel',...await point(),deltaX:0,deltaY:delta*direction});
  }
  await w.wait(`document.querySelector('${zoom}').textContent==='${scale}%'`);
  if(scale===50){
   await screenshot('before');
   const back=await pointer(await point());
   await back.move(3);await back.move(0);await back.release();
  }
  await drag(24);
  if(!node)await w.wait(`!document.querySelector('#page-source-file').disabled&&document.querySelector('#notice').textContent.includes("位置已更新")&&Number(document.querySelector('#properties-form [name=x]').value)===${a[0]+expected}`);
  assert.deepEqual(await selected(),[1]);
  assert.deepEqual(await positions(),[[a[0]+expected,a[1]],b]);
  if(scale===200)await screenshot('after');
 }
 await w.click(prefix+'undo');
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("已撤销")');
 assert.deepEqual(await positions(),[[a[0]+72,a[1]],b]);
 await w.click(prefix+'redo');
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("已重做")');
 if(!node)await w.click('#save-button');
 await saved();
 await w.click(node?'#node-layer-return':'#canvas-edit-return');
 const layers=node?(await readNode()).layers:(await reopen()).pages[0].instances;
 assert.deepEqual(layers.slice(-2).map(l=>[l.x,l.y]),[[a[0]+84,a[1]],b]);
});

for(const node of [false,true])test(`${node?'节点':'工程'}分层多选移动发生冲突时核对新版后再应用`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,readNode,reopen,openWindow,chooseA,drag,positions,start}=f;
 const save=async browser=>{
  await browser.click(node?'#node-layer-save':'#save-button');
  await browser.wait(node?'document.querySelector("#node-layer-status").textContent.includes("已保存")&&!document.querySelector("#node-layer-save").disabled':'document.querySelector("#save-state").textContent==="已保存"');
 };
 await save(w);
 const peer=await openWindow();
 await peer.click(node?'#image-version-open-layered-node':'#canvas-edit-toggle');
 await peer.click(node?'#node-layer-list button':'#layer-list button');
 await chooseA();
 await drag(0,0,8);
 if(node)await drag(4);
 const distance=node?6:10;
 const pointer=await f.pointer(await f.point());
 await pointer.move(distance,0);
 await peer.evaluate(`(()=>{
  const input=document.querySelector('${node?'#node-layer-x':'#properties-form [name=x]'}');
  input.value='66';input.dispatchEvent(new Event('input',{bubbles:true}));
 })()`);
 if(!node){
  await peer.click('#properties-form button');
  await peer.wait('document.querySelector("#save-state").textContent.includes("未保存")');
 }
 await save(peer);
 await pointer.release(distance,0);
 if(node)await w.click('#node-layer-save');
 else{
  await w.wait('document.querySelector("#project-conflict").open');
  await w.click('#project-conflict-review');
 }
 const action=node?'#node-layer-reapply-move':'#project-layer-reapply-move';
 await w.wait(`document.querySelector('${action}')?.getClientRects().length`);
 const read=async()=>(node?(await readNode()).layers:(await reopen()).pages[0].instances).slice(-2).map(l=>[l.x,l.y]);
 const latest=[start[0],[66,start[1][1]]];
 assert.deepEqual(await read(),latest);
 assert.deepEqual(await positions(),latest);
 await w.click(action);
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("位置已更新")');
 await save(w);
 assert.deepEqual(await read(),node?[[50,23],[76,23]]:[[34,24],[76,24]]);
});

for(const node of [false,true])test(`${node?'节点':'工程'}分层只读期间提示原因，提交完成后可继续拖动`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,chooseA,selected,positions,start,drag}=f;
 await chooseA();
 await w.evaluate(`(()=>{
  const original=window.fetch;
  window.fetch=async (...args)=>{
   if(String(args[0]).endsWith('${node?'/save':'/layers'}')&&args[1]?.method==='POST'){
    window.fetch=original;
    await new Promise(resolve=>window.resumeSave=resolve);
   }
   return original(...args);
  };
 })()`);
 await w.click(node?'#node-layer-save':'#project-layer-up');
 await w.wait('!!window.resumeSave');
 try{
  await drag(12);
  assert.deepEqual(await positions(),start);
  assert.deepEqual(await selected(),[1]);
  assert.match(await w.evaluate(`document.querySelector('${node?'#node-layer-status':'#notice'}').innerText`),/只读/);
 }finally{await w.evaluate('window.resumeSave()');}
 await w.wait(node?'document.querySelector("#node-layer-status").textContent.includes("已保存")&&!document.querySelector("#node-layer-save").disabled':'document.querySelector("#notice").textContent.includes("图层已更新")');
 await chooseA();
 await drag(5);
 assert.deepEqual(await positions(),node?[[45,23],[40,23]]:[[29,24],[24,24]]);
});

for(const node of [false,true])test(`${node?'节点':'工程'}分层空白清选，双击改字与拖回原点互不干扰`,browserTestOptions,async t=>{
 const f=await layerGestureFixture(t,node);if(!f)return;
 const {w,chooseA,selected,positions,start,point,pointer,prefix,rows,stage}=f;
 await w.click(rows+':nth-child(3)');
 await w.click(prefix+'visibility');
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("图层已更新")');
 await chooseA();
 const blank=await point(stage);
 await (await pointer({...blank,x:blank.x+290,y:blank.y+155})).release();
 assert.deepEqual(await selected(),[]);
 await chooseA();
 const second=await pointer(await point(),0,2);
 await second.move(3);await second.move(0);await second.release();
 assert.deepEqual(await positions(),start);
 assert.deepEqual(await selected(),[1]);
 await w.click(prefix+'undo');
 if(!node)await w.wait('document.querySelector("#notice").textContent.includes("已撤销")');
 assert.doesNotMatch(await w.evaluate(`document.querySelector('${rows}:nth-child(3)').innerText`),/隐藏/);
 await (await pointer(await point())).release();
 await (await pointer(await point(),0,2)).release();
 assert.equal(await w.evaluate('document.activeElement.id'),node?'node-layer-text':'inline-text-content');
 await w.call('Input.insertText',{text:'改字'});
 assert.ok(await w.evaluate('document.activeElement.value.includes("改字")'));
});

test('两种分层用中键平移、缩放后拖动并以键盘删除、撤销、重做及保存',browserTestOptions,async t=>{
 const {openWindow,readNode,source,reopen}=await nodeExportFixture(t),w=await openWindow();if(!w)return;
 const key=async(key,code,windowsVirtualKeyCode,modifiers=2)=>{
  for(const type of ['keyDown','keyUp'])await w.call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers});
 };
 const point=selector=>w.evaluate(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:r.left+12,y:r.top+12};})()`);
 async function drag(selector,button,dx,dy){
  const from=await point(selector),to={x:from.x+dx,y:from.y+dy};
  const buttons=button==='middle'?4:1;
  await w.call('Input.dispatchMouseEvent',{type:'mousePressed',...from,buttons,button,clickCount:1});
  await w.call('Input.dispatchMouseEvent',{type:'mouseMoved',...to,buttons,button});
  await w.call('Input.dispatchMouseEvent',{type:'mouseReleased',...to,buttons:0,button});
 }
 for(const node of [false,true]){
  if(node)await w.edit('节点拖动');
  else{
   await w.click('#canvas-edit-toggle');
   await w.click('#add-text');
   await w.wait('document.querySelector("#stage .instance:last-child .text-content")');
  }
  const viewport=node?'#node-layer-viewport':'#viewport',stage=node?'#node-layer-stage':'#stage';
  const layer=node?'#node-layer-design button:last-child':'#stage .instance:last-child';
  const rows=node?'#node-layer-list button':'#layer-list button';
  const count=await w.evaluate(`document.querySelectorAll('${rows}').length`);
  const field=node?'#node-layer-x':'#properties-form input[name=x]';
  const x=()=>w.evaluate(`Number(document.querySelector('${field}').value)`);
  const before=await point(stage);
  await drag(viewport,'middle',37,19);
  const after=await point(stage);
  assert.deepEqual([after.x-before.x,after.y-before.y],[37,19]);
  await w.click(node?'#node-layer-fit':'#fit-button');
  await w.click(node?'#node-layer-zoom-in':'#zoom-in');
  const start=await x();
  await drag(layer,'left',25,10);
  await w.wait(`Number(document.querySelector('${field}').value)===${start+20}`);
  if(!node)await w.wait('document.querySelector("#notice").textContent.includes("位置已更新")');
  await w.click(rows);
  assert.equal(await w.evaluate("document.activeElement.classList.contains('layer-row')"),true);
  const waitCount=n=>w.wait(`document.querySelectorAll('${rows}').length===${n}`);
  await key('Delete','Delete',46,0);
  await waitCount(count-1);
  await key('z','KeyZ',90);
  await waitCount(count);
  await key('y','KeyY',89);
  await waitCount(count-1);
  await key('z','KeyZ',90);
  await waitCount(count);
  await key('s','KeyS',83);
  await w.wait(node?'document.querySelector("#node-layer-status").textContent.includes("已保存")&&!document.querySelector("#node-layer-save").disabled':'document.querySelector("#save-state").textContent==="已保存"');
  await w.click(node?'#node-layer-return':'#canvas-edit-return');
  assert.equal((node?(await readNode()).layers:(await reopen()).pages[0].instances).at(-1).x,start+20);
  await w.wait(`document.querySelector('#image-version-node-${source.id}').getClientRects().length`);
  if(!node)await w.click('#image-version-node-'+source.id);
 }
});

test('沿用旧服务静态路径，两处换图并编辑文字，重开后独立下载并解码图片与普通文字层',browserTestOptions,async t=>{
 const {root,openWindow,readNode,source,request,route,pageId,reopen}=await nodeExportFixture(t);
 const base=route.split('/pages/')[0];
 await request(route+'/nodes/'+source.id+'/versions/'+source.versionId+'/adopt',{});
 const original=(await request(base+'/import',{pageId,name:'艺术字',artworkText:'标题',png:coloredPng(0,0,255).toString('base64')})).pages[0].instances.at(-1);
 const red=(await request(base+'/import',{pageId,name:'红色',png:coloredPng(255,0,0).toString('base64')})).versions.at(-1);
 await request(base+'/save',{});
 const w=await openWindow({legacyRoutes:true});if(!w)return;
 const setField=async(selector,value,event='input')=>w.evaluate(`(()=>{
  const field=document.querySelector('${selector}');field.value=${JSON.stringify(value)};
  field.dispatchEvent(new Event('${event}',{bubbles:true}));
 })()`);
 const download=async(button,folder)=>{
  const directory=join(root,folder);await mkdir(directory);
  await w.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
  await w.click(button);
  for(let i=0;i<100;i++){
   const name=(await readdir(directory)).find(name=>name.endsWith('.png'));
   if(!name){await delay(40);continue;}
   const png=await readFile(join(directory,name));
   return w.evaluate(`(async()=>{
    const img=new Image();img.src='data:image/png;base64,${png.toString('base64')}';await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,c.width,c.height).data;
    let green=0;
    for(let i=0;i<data.length;i+=4)if(data[i]<20&&data[i+1]>190&&data[i+2]<20&&data[i+3]>100)green++;
    return {corner:data[3],center:[...ctx.getImageData(c.width>>1,c.height>>1,1,1).data],green};
   })()`);
  }
  assert.fail('未收到 PNG：'+folder);
 };
 for(const node of [false,true]){
  const prefix=node?'#node-layer-':'#layer-',form=node?'#node-layer-text-form':'#text-form';
  const action=node?'#node-layer-export':'#export-layer',content=node?'NODE':'PAGE';
  const enter=()=>w.click(node?'#image-version-open-layered-node':'#canvas-edit-toggle');
  const leave=async()=>{
   await w.click(node?'#node-layer-return':'#canvas-edit-return');
   await w.click('#image-version-node-'+source.id);
  };
  await enter();
  if(node)await w.click('#node-layer-locked');
  else await w.click('#project-layer-select-'+original.id);
  await w.click(prefix+'replace-image');
  await setField(prefix+'replace-asset',red.componentId,'change');
  await w.click(prefix+'replace-confirm');
  await w.wait(`!document.querySelector('${prefix}replace-dialog').open`);
  await w.click(node?'#node-layer-add-text':'#add-text');
  await w.wait(`document.querySelector('${form}').getClientRects().length`);
  for(const [key,value] of Object.entries({content,fontSize:18,color:'#00ff00'}))
   await setField(form+' [name='+key+']',value);
  if(!node){
   await w.click('#text-form button');
   await w.wait('document.querySelector("#notice").textContent.includes("文字已更新")');
  }
  await w.click(node?'#node-layer-save':'#save-button');
  await w.wait(node?'document.querySelector("#node-layer-status").textContent.includes("已保存")&&!document.querySelector("#node-layer-save").disabled':'document.querySelector("#save-state").textContent==="已保存"');
  await leave();
  const project=await reopen(),layers=node?(await readNode()).layers:project.pages[0].instances;
  const image=node?layers[0]:layers.find(item=>item.id===original.id),text=layers.at(-1);
  assert.equal(image.type,'image');assert.equal(text.type,'text');
  assert.equal(text.content,content);assert.equal(text.style.fontSize,18);assert.equal(text.style.color,'#00ff00');
  await enter();
  const row=node?'#node-layer-select-':'#project-layer-select-';
  await w.click(row+text.id);
  assert.equal(await w.evaluate(`document.querySelector('${form} [name=content]').disabled`),false);
  const textPng=await download(action,content+'-text');
  assert.ok(textPng.green>20);assert.equal(textPng.corner,0);
  await w.click(row+image.id);
  const imagePng=await download(action,content+'-image');
  assert.deepEqual(imagePng.center,[255,0,0,255]);assert.equal(imagePng.corner,0);
  await leave();
  assert.equal((await request(route)).adoptedVersionId,source.versionId);
  assert.deepEqual((await request(base+'/delivery/receipts')).receipts,[]);
 }
});

test('工程和节点分层从高清原件导回手修，预览差异、纠错、等比适配并恢复上版',browserTestOptions,async t=>{
 const {root,openWindow,request,route,pageId,reopen,source,readNode}=await nodeExportFixture(t);
 const base=route.split('/pages/')[0],original=coloredPng(0,0,255);
 const layer=(await request(base+'/import',{pageId,name:'修图',png:original.toString('base64')})).pages[0].instances.at(-1);
 await request(base+'/save',{});
 const w=await openWindow();if(!w)return;
 const el=id=>'document.getElementById('+JSON.stringify(id)+')';
 const choose=bytes=>w.evaluate(`(()=>{
  const file=document.querySelector('#revision-file'),transfer=new DataTransfer();
  transfer.items.add(new File([Uint8Array.from(atob('${bytes.toString('base64')}'),x=>x.charCodeAt(0))],'修图.png',{type:'image/png'}));
  file.files=transfer.files;file.dispatchEvent(new Event('change'));
 })()`);
 for(const node of [false,true]){
  const prefix=node?'node-layer-':'layer-';
  await w.click(node?'#image-version-open-layered-node':'#canvas-edit-toggle');
  if(node){
   assert.equal(await w.evaluate(el(prefix+'revision')+'.disabled'),true);
   await w.click('#node-layer-locked');
   await w.click('#node-layer-save');
  }else{
   await w.click('#project-layer-select-'+layer.id);
   await w.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root});
   await w.evaluate(el('export-layer-mode')+".value='original'");
   await w.click('#export-layer');
   for(let i=0;i<80&&!(await readdir(root)).includes('修图-原始.png');i++)await delay(35);
   assert.deepEqual(await readFile(join(root,'修图-原始.png')),original);
  }
  await w.click('#'+prefix+'revision');
  await w.wait(el('revision-dialog')+'?.open');
  assert.equal(await w.evaluate(el('revision-preferred')+'?.checked'),false);
  if(node)await w.click('#revision-preferred');
  if(!node)assert.match(await w.evaluate(el('revision-layer-source')+'.textContent'),/与最近导出的原件一致/);
  await choose(original.subarray(0,31));
  await w.wait(el('revision-status')+'.textContent.includes("重新选择")&&'+el('revision-apply')+'.disabled');
  if(!node){
   await choose(original);
   await w.wait(el('revision-status')+'.textContent.includes("相同")');
   assert.equal(await w.evaluate(el('revision-apply')+'.disabled'),true);
  }
  await choose(coloredPng(255,0,0,255,{width:8,height:4}));
  await w.wait('!'+el('revision-apply')+'.disabled');
  assert.equal(await w.evaluate(el('revision-mode')+'.value'),'keep');
  assert.match(await w.evaluate(el('revision-status')+'.textContent'),/比例/);
  assert.equal(await w.evaluate(el('revision-difference')+'.getContext("2d").getImageData(32,32,1,1).data[3]'),255);
  await w.evaluate(el('revision-mode')+".value='fit';"+el('revision-mode')+".dispatchEvent(new Event('change'))");
  await w.click('#revision-apply');
  await w.wait('!'+el('revision-dialog'));
  if(node){
   await w.click('#node-layer-save');
   await w.wait(el('node-layer-status')+'.textContent.includes("已保存")');
   const after=(await readNode()).layers[0];
   const standard=(await request(base)).versions.find(v=>v.id===after.versionId);
   assert.equal(standard.preferredVersion.componentId,after.componentId);
   assert.equal(standard.preferredVersion.projectId,(await request(base)).id);
   assert.deepEqual([after.width,after.height],[320,160]);
   for(const action of ['undo','redo']){
    await w.click('#node-layer-'+action);
    await w.click('#node-layer-save');
    await w.wait(el('node-layer-status')+'.textContent.includes("已保存")');
    assert.equal((await readNode()).layers[0].height,action==='undo'?180:160);
   }
   await w.click('#node-layer-parent');
   await w.click('#node-layer-save');
   await w.wait(el('node-layer-status')+'.textContent.includes("已保存")');
   const current=(await request(route)).nodes.find(item=>item.id===source.id);
   const recovered=await request(current.preview.layoutUrl);
   assert.equal(recovered.assets[0].versionId,recovered.revisionHistory[0].parentVersionId);
   await w.click('#node-layer-return');
  }else{
   const project=await reopen(),next=project.pages[0].instances.at(-1);
   assert.deepEqual([next.width,next.height],[4,2]);
   assert.equal(project.versions.at(-1).parentVersionId,layer.versionId);
   assert.equal(project.versions.at(-1).preferredVersion,undefined);
   await w.click('#canvas-edit-return');
   await w.click('#image-version-node-'+source.id);
  }
 }
});

test('工程跨页手修默认只改当前实例，可预览本页、全工程和按界面勾选后保存',browserTestOptions,async t=>{
 const {openWindow,request,route,pageId,reopen}=await nodeExportFixture(t);
 const base=route.split('/pages/')[0];
 const layer=(await request(base+'/import',{pageId,name:'按钮',png:coloredPng(0,0,255).toString('base64')})).pages[0].instances.at(-1);
 const second=(await request(base+'/pages',{name:'奖励',width:320,height:180,operationId:randomUUID()})).pages[1];
 for(const id of [pageId,second.id])
  await request(base+'/place-imported-version',{operationId:randomUUID(),componentId:layer.componentId,versionId:layer.versionId,pageId:id});
 await request(base+'/save',{});
 const w=await openWindow();if(!w)return;
 await w.click('#canvas-edit-toggle');
 await w.click('#project-layer-select-'+layer.id);
 await w.click('#layer-revision');
 await w.evaluate(`(()=>{
  const file=document.querySelector('#revision-file'),transfer=new DataTransfer();
  transfer.items.add(new File([Uint8Array.from(atob('${coloredPng(255,0,0).toString('base64')}'),x=>x.charCodeAt(0))],'修订.png',{type:'image/png'}));
  file.files=transfer.files;file.dispatchEvent(new Event('change'));
 })()`);
 await w.wait('!document.querySelector("#revision-apply").disabled');
 assert.equal(await w.evaluate('document.querySelector("#revision-scope")?.value'),'current');
 const choose=scope=>w.evaluate(`(()=>{
  const select=document.querySelector('#revision-scope');
  select.value='${scope}';select.dispatchEvent(new Event('change'));
  return document.querySelector('#revision-count').textContent;
 })()`);
 assert.match(await choose('page'),/1 页.*2 处/);
 assert.match(await choose('all'),/2 页.*3 处/);
 assert.match(await choose('custom'),/1 页.*1 处/);
 await w.click('#revision-references input[data-page="'+second.id+'"]');
 assert.match(await w.evaluate('document.querySelector("#revision-count").textContent'),/2 页.*2 处/);
 await w.click('#revision-apply');
 await w.wait('!document.getElementById("revision-dialog")');
 const {pages,versions}=await reopen();
 const next=versions.at(-1);
 assert.deepEqual(pages.flatMap(p=>p.instances.filter(l=>l.componentId===layer.componentId).map(l=>l.versionId)),
  [next.id,layer.versionId,next.id]);
});

test('节点跨页手修入口可同步同款分支，留在原选择并整次撤销和重做',browserTestOptions,async t=>{
 const {openWindow,request,route,source}=await nodeExportFixture(t);
 const path=node=>route+'/nodes/'+node.id+'/versions/'+node.versionId;
 const {layout}=await request(path(source)+'/layers');
 const layers=[{...layout.layers[0],locked:false}];
 const {node}=await request(path(source)+'/save',{operationId:randomUUID(),layers});
 const {node:branch}=await request(path(node)+'/branch',{operationId:randomUUID(),layers});
 const w=await openWindow();if(!w)return;
 await w.click('#image-version-open-layered-node');
 await w.click('#node-layer-revision');
 await w.evaluate(`(()=>{
  const file=document.querySelector('#revision-file'),transfer=new DataTransfer();
  transfer.items.add(new File([Uint8Array.from(atob('${coloredPng(255,0,0).toString('base64')}'),x=>x.charCodeAt(0))],'修订.png',{type:'image/png'}));
  file.files=transfer.files;file.dispatchEvent(new Event('change'));
 })()`);
 await w.wait('!document.querySelector("#revision-apply").disabled');
 await w.evaluate(`(()=>{const select=document.querySelector('#revision-scope');
  select.value='all';select.dispatchEvent(new Event('change'));})()`);
 assert.match(await w.evaluate('document.querySelector("#revision-count").textContent'),/1 页.*2 处/);
 await w.click('#revision-apply');
 await w.wait('!document.querySelector("#revision-dialog")');
 const versions=async()=>Promise.all((await request(route)).nodes.filter(n=>[node.id,branch.id].includes(n.id)).map(async n=>
  (await request(path(n)+'/layers')).layout.layers[0].versionId));
 const updated=await versions();
 assert.notEqual(updated[0],layers[0].versionId);
 assert.equal(updated[0],updated[1]);
 assert.match(await w.evaluate('document.querySelector("#node-layer-status").textContent'),/复验.*采用/);
 await w.click('#node-layer-undo');
 await w.wait('!document.querySelector("#node-layer-redo").disabled');
 assert.deepEqual(await versions(),[layers[0].versionId,layers[0].versionId]);
 await w.click('#node-layer-redo');
 await w.wait('!document.querySelector("#node-layer-undo").disabled');
 assert.deepEqual(await versions(),updated);
 await w.click('#node-layer-return');
});
