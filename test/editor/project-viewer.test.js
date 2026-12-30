import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {Readable} from 'node:stream';
import {projectViewer,viewerName} from '../../scripts/viewer/build.mjs';
import {sharedWriter,importSharedProject} from '../../src/editor/shared-project.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {adoptionFixtureList} from '../../test-support/image-version-restoration-fixture.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';

const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-view-')),folder=join(root,'工程');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:150}));
 const service=new ProjectService(join(root,'projects')),writer=await sharedWriter(service,folder,'演示');
 const original=solidPng(360,240,64),list=Buffer.from(adoptionFixtureList),png=solidPng(25,22,121);
 const groupId=randomUUID(),image={id:randomUUID(),componentId:randomUUID(),versionId:randomUUID(),groupId,
  type:'image',name:'签到底板',x:24.2,y:18,width:310.4,height:195,rotation:0,visible:true,locked:true,
  presentation:{grayscale:0.5},clip:{x:2,y:0,width:286,height:195},restorationMember:{id:'C01',key:'sign-in-panel'}};
 const text={id:randomUUID(),name:'签到标题',type:'text',role:'ordinary',content:'每日签到 123',groupId,
  x:40,y:84,width:280,height:52,rotation:-7,visible:true,locked:false,
  style:{fontFamily:'sans-serif',fontSize:30,fontWeight:700,color:'#ffffff',textAlign:'center',lineHeight:1.3,
   stroke:{color:'#451a18',width:3},shadow:{offsetX:1,offsetY:4,blur:3,color:'#210000'},
   gradient:{startColor:'#fff3bc',endColor:'#ffaf4f',angle:180}}};
 const asset={versionId:image.versionId,componentId:image.componentId,sha256:sha(png),width:25,height:22,
  qualityRule:'edge-trim',edgeCrop:{left:2,top:4,sourceWidth:28,sourceHeight:30}};
 const version={layout:{width:360,height:240,layers:[image,text],groups:[{id:groupId,name:'签到卡片'}]},
  source:{sha256:sha(original),mime:'image/png'},list:{sha256:sha(list),observations:[],ordinaryTexts:[],artworkTexts:[]},assets:[asset]};
 const input={version,original,list,assetBytes:async()=>png};
 try{
  await writer.page({name:'签到',wholeVersionId:randomUUID()},input);
  await writer.page({name:'奖励'},{...input,version:{...version,assets:[{...asset,qualityRule:undefined,edgeCrop:undefined}],
   layout:{...version.layout,layers:[{...image,visible:false},{...text,content:'<img src=x>奖励'}]}}});
  await writer.finish({});
 }finally{await writer.close();}
 const file=join(folder,'演示.layerscene'),html=join(root,viewerName);
 await writeFile(html,await projectViewer());
 const bytes=await readFile(file);
 const {project}=await importSharedProject(service,Readable.from([bytes]));
 return {project,root,folder,file,html,image,text,bytes,asset};
}

test('独立生成查看器，工程只交付原文件和清单，裁边参数可往返',async t=>{
 const {folder,project,root,asset,html}=await fixture(t);
 assert.deepEqual((await readdir(folder)).sort(),['manifest.json','演示.layerscene']);
 assert.equal(JSON.parse(await readFile(join(folder,'manifest.json'))).files.length,1);
 const [page]=project.pages,node=page.imageVersionCanvas.adoptedLayered;
 const path=join(root,'projects',project.id,'image-version-canvas',page.id,node.nodeId,node.versionId,'layout.json');
 const {assets:[saved]}=JSON.parse(await readFile(path));
 for(const key of Object.keys(asset))assert.deepEqual(saved[key],asset[key]);
 const source=await readFile(html,'utf8');
 assert.doesNotMatch(source,/演示|签到标题|<script[^>]+src=|<link |fetch\(/);
 const code=source.match(/<script type="module">([\s\S]+)<\/script>/)[1];
 assert.ok(source.includes("'sha256-"+createHash('sha256').update(code).digest('base64')+"'"));
});

test('本地 HTML 与分层编辑器按像素对照，支持查看参数、整图、组显隐、换页与重新拖入',browserTestOptions,async t=>{
 const {project,root,file,html,image,text,bytes}=await fixture(t);
 const browser=await openIsolatedEdge(t,root);
 if(!browser)return;
 const {call,wait,evaluate}=browser;
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 const q=selector=>'document.querySelector('+JSON.stringify(selector)+')';
 async function click(selector){await wait(q(selector)+'?.getClientRects().length');await evaluate(q(selector)+'.click()');}
 const canvas='#node-layer-design';
 async function pixels(){
  await wait(q(canvas)+'?.children.length===2&&'+q(canvas+' img')+'?.naturalWidth===25');
  await evaluate('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
  const rect=await evaluate(q(canvas)+'.getBoundingClientRect().toJSON()');
  const imageTop=await evaluate(q(canvas+' img')+'.getBoundingClientRect().top');
  assert.ok(Math.abs(imageTop-rect.top-image.y)<1,'缩放后的裁边贴图应从图层顶部开始绘制');
  assert.equal(rect.width,360);assert.equal(rect.height,240);
  const clip={x:Math.round(rect.x),y:Math.round(rect.y),width:360,height:240,scale:1};
  return (await call('Page.captureScreenshot',{format:'png',clip})).data;
 }
 try{
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  const [page]=project.pages,{nodeId}=page.imageVersionCanvas.adoptedLayered;
  await call('Page.navigate',{url:origin+'/?'+new URLSearchParams({projectId:project.id,pageId:page.id,view:'versions'})});
  await click('#image-version-node-'+nodeId);await click('#image-version-open-layered-node');
  await wait(q(canvas+' img')+'?.naturalWidth===25');
  await click(canvas);
  const editor=await pixels();
  await click('#node-layer-select-'+text.id);
  assert.equal(await evaluate(q('#node-layer-text')+'.value'),text.content);
  await call('Page.navigate',{url:pathToFileURL(html).href});
  await wait(q('#choose')+'?.onclick');
  if(process.env.LAYERSCENE_VIEWER_EVIDENCE)await writeFile(join(process.env.LAYERSCENE_VIEWER_EVIDENCE,'home.png'),Buffer.from((await call('Page.captureScreenshot')).data,'base64'));
  const doc=await call('DOM.getDocument'),input=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#file'});
  await call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[file]});
  await wait(q('#pages')+'.children.length===2');
  const rendered=await pixels();
  if(process.env.LAYERSCENE_VIEWER_EVIDENCE){
   for(const [name,data] of [['editor',editor],['viewer',rendered]])await writeFile(join(process.env.LAYERSCENE_VIEWER_EVIDENCE,name+'.png'),Buffer.from(data,'base64'));
  }
  assert.equal(sha(rendered),sha(editor),'同尺寸画布应逐像素一致');
  const {x,y}=await evaluate(q(canvas)+' .getBoundingClientRect().toJSON()');
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,x:x+160,y:y+105,button:'left',clickCount:1});
  const read=()=>evaluate('JSON.parse('+q('#properties pre')+'.textContent)');
  const chosen=await read();
  for(const key of Object.keys(text))assert.deepEqual(chosen[key],text[key]);
  await click('#copy');await wait('!document.querySelector("#message").hidden');
  assert.match(await evaluate(q('#message')+'.textContent'),/已复制图层参数|已选中参数/);
  await click('#layers .row:last-child button');
  const selected=await read();
  for(const key of Object.keys(image))assert.deepEqual(selected[key],image[key]);
  await click('.asset');await wait('document.querySelector("dialog[open] img").naturalWidth===25');await click('dialog button');
  if(process.env.LAYERSCENE_VIEWER_EVIDENCE)await writeFile(join(process.env.LAYERSCENE_VIEWER_EVIDENCE,'workspace.png'),Buffer.from((await call('Page.captureScreenshot')).data,'base64'));
  await click('#layers .eye');assert.equal(await evaluate(q(canvas)+'.children.length'),0);
  await click('#reset');await click('#original');
  assert.ok(await evaluate(q(canvas)+'.hidden&&'+q('#whole')+'.naturalWidth===360'));
  await click('#layered');await click('#plus');assert.equal(await evaluate(q('#zoom')+'.textContent'),'125%');
  await click('#fit');await click('#layers .row:last-child button');
  const pointer={x:x+100,y:y+100,button:'left',clickCount:1};
  await call('Input.dispatchMouseEvent',{...pointer,type:'mousePressed'});
  await call('Input.dispatchMouseEvent',{...pointer,x:x+130,type:'mouseMoved',buttons:1});
  await call('Input.dispatchMouseEvent',{...pointer,x:x+130,type:'mouseReleased'});
  assert.equal(await evaluate(q(canvas)+'.getBoundingClientRect().x'),x+30);
  assert.equal((await read()).x,image.x);
  await click('#pages button:last-child');
  assert.equal(await evaluate(q('#original')+'.textContent'),'分层还原依据');
  assert.equal(await evaluate(q(canvas)+'.children.length'),1);
  assert.equal(await evaluate(q(canvas+' .text-fill')+'.textContent'),'<img src=x>奖励');
  const drop=bad=>evaluate('(()=>{const transfer=new DataTransfer(),data=new Uint8Array('+JSON.stringify([...bytes])+');'+
   (bad?'data[0]^=1;':'')+'transfer.items.add(new File([data],"接收.layerscene"));window.dispatchEvent(new DragEvent("drop",{dataTransfer:transfer}));})()');
  await drop(true);await wait(q('#message')+'.classList.contains("error")');
  assert.equal(await evaluate(q(canvas)+'.children.length'),1);
  await drop(false);await wait(q(canvas)+'.children.length===2');
  assert.equal(await evaluate('performance.getEntriesByType("resource").filter(e=>/^https?:/.test(e.name)).length'),0);
  assert.deepEqual(await readFile(file),bytes);
 }finally{
  await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));
 }
});
