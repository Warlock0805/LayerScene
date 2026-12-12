import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

async function comparisonFixture(t,{hosted=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-comparison-'));
 const external=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,openComparisonBrowser:async url=>{external.push(url);}}));
 const tabs=[];
 t.after(async()=>{
  for(const tab of tabs)tab.dispose();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const projectId=randomUUID(),pageId=randomUUID(),directory=join(root,projectId);
 const sourceId=randomUUID(),sourceFile='references/'+sourceId+'.png',sourcePng=solidPng(30,20);
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const candidates=[
  {name:'第一条分支',png:solidPng(30,20,71)},
  {name:'第二条分支',png:solidPng(30,20,123)},
  {name:'较宽稿',png:solidPng(45,20,181)},
  {name:'缺图稿',png:solidPng(30,20,187),missing:true},
 ].map(candidate=>({...candidate,id:randomUUID()}));
 const record=candidate=>{
  const {id,name,png}=candidate;
  return {id,pageId,file:'visual-drafts/'+id+'/original.png',revisionMessage:name,
   sha256:hash(png),width:png.readUInt32BE(16),height:20,skill:{sourceVersionId:sourceId,sourceSha256:hash(sourcePng)}};
 };
 const project={schemaVersion:1,id:projectId,name:'对比工程',revision:1,versions:[],components:[],
  pages:[{id:pageId,name:'对比界面',width:30,height:20,groups:[],instances:[]}],
  referencePlanning:{references:[{id:sourceId,name:'起始图.png',file:sourceFile,role:'structure',width:30,height:20,
   sha256:hash(sourcePng),source:{kind:'page-source',pageId}}],requests:[],versions:[],approvals:[]},
  visualDrafts:{candidates:candidates.map(record),attempts:[],requests:[],approvals:[]}};
 async function put(file,bytes){
  const path=join(directory,file);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,bytes);
 }
 await put(sourceFile,sourcePng);
 for(const candidate of candidates.filter(item=>!item.missing))await put(record(candidate).file,candidate.png);
 await put('project.json',JSON.stringify(project));
 const defaultAddress=new URL('/?'+new URLSearchParams({projectId,pageId,view:'versions'}),origin);
 async function open(address=defaultAddress,{previewPng}={}){
  const tab=await openEditorPage({origin:address.href,previewPng:previewPng?.toString('base64')});
  tabs.push(tab);
  if(!tab.$('#project-onboarding').hidden)await tab.click('#project-onboarding-later');
  return tab;
 }
 const address=new URL(defaultAddress);
 if(hosted)address.searchParams.set('canvas',randomUUID());
 const tab=await open(address);
 const card=candidate=>'#image-version-node-'+candidate.id;
 const [left,right,wide,missing]=candidates;
 await tab.waitFor(()=>tab.$(card(left)),'同界面分支可见');
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const read=async path=>{
  const response=await fetch(new URL(path,origin),{headers:{'x-layerscene-token':token}});
  assert.ok(response.ok,await response.clone().text());
  return Buffer.from(await response.arrayBuffer());
 };
 async function call(path,body){
  const response=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,value:await response.json()};
 }
 async function ok(path,body){
  const {status,value}=await call(path,body);
  assert.equal(status,200,value.error);
  return value;
 }
 return {tab,left,right,wide,missing,card,open,record,put,read,external,ok,call,projectId,pageId};
}

test('从非原图节点开启对比选图，按 Esc 恢复发起节点与操作焦点',async t=>{
 const {tab,left,card}=await comparisonFixture(t);
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 assert.equal(tab.$('#image-version-compare-choose').hidden,false);
 assert.match(tab.$('#image-version-compare-instruction').textContent,/选择/);
 await tab.key('Escape');
 assert.equal(tab.$('#image-version-compare-choose').hidden,true);
 assert.equal(tab.$(card(left)).getAttribute('aria-pressed'),'true');
 assert.equal(tab.document.activeElement?.id,'image-version-compare-start');
});

test('选图期间可先放大查看另一分支，Esc 逐层退出并还原各自视口与焦点',async t=>{
 const {tab,left,right,card}=await comparisonFixture(t);
 const position=()=>tab.$('#image-version-nodes').style.transform;
 await tab.click(card(right));
 const initial=position();
 await tab.click('#image-version-compare-start');
 await tab.click('#image-version-zoom-in');
 const choosing=position();
 assert.notEqual(choosing,initial);
 const preview='#image-version-node-preview-'+left.id;
 await tab.click(preview);
 await tab.waitFor(()=>tab.$('#image-version-compare-single-image')?.src,'另一分支的单图已打开');
 await tab.key('Escape');
 assert.equal(tab.$('#image-version-compare-dialog').open,false);
 assert.equal(tab.$('#image-version-compare-choose').hidden,false);
 assert.equal(tab.document.activeElement,tab.$(preview));
 assert.equal(position(),choosing);
 await tab.key('Escape');
 assert.equal(tab.$('#image-version-compare-choose').hidden,true);
 assert.equal(tab.$(card(right)).getAttribute('aria-pressed'),'true');
 assert.equal(tab.document.activeElement?.id,'image-version-compare-start');
 assert.equal(position(),initial);
});

test('选图期间打开风格窗口，第一次 Esc 只关闭风格并保留原选图',async t=>{
 const {tab,left,card}=await comparisonFixture(t);
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 await tab.click('#style-button');
 assert.equal(tab.$('#style-management').open,true);
 await tab.key('Escape');
 assert.equal(tab.$('#style-management').open,false);
 assert.equal(tab.$('#image-version-compare-choose').hidden,false);
 await tab.key('Escape');
 assert.equal(tab.document.activeElement?.id,'image-version-compare-start');
});

test('切换界面即结束原界面的选图，另一界面仅有一张原图时无法跨页对比',async t=>{
 const {open,left,card,projectId,ok}=await comparisonFixture(t);
 const base='/api/projects/'+projectId;
 const other=(await ok(base+'/pages',{operationId:randomUUID(),name:'另一界面',width:30,height:20})).pages.at(-1);
 const {referenceId}=await ok(base+'/references',{pageId:other.id,name:'另一张原图.png',role:'structure',
  png:solidPng(30,20,58).toString('base64'),canvasAction:'append'});
 const tab=await open();
 await tab.waitFor(()=>tab.$(card(left)));
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 await tab.$('#page-list').children.find(row=>row.dataset.pageId===other.id).onclick();
 const single=card({id:referenceId});
 await tab.waitFor(()=>tab.$(single));
 assert.equal(tab.$('#image-version-compare-choose').hidden,true);
 await tab.click(single);
 assert.ok(!tab.$('#image-version-compare-dialog').open);
 assert.equal(tab.$('#image-version-compare-start'),null);
 assert.equal(tab.$(single).getAttribute('aria-pressed'),'true');
});

test('并排查看分支，独立浏览器接续同一组冻结图片并保留左右顺序',async t=>{
 const {tab,left,right,card,open,record,put,read,external}=await comparisonFixture(t,{hosted:true});
 const position=()=>tab.$('#image-version-nodes').style.transform;
 await tab.click('#image-version-zoom-in');
 const initialPosition=position();
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 await tab.click('#image-version-zoom-out');
 assert.notEqual(position(),initialPosition);
 await tab.click(card(right));
 const ready=page=>page.waitFor(()=>page.$('#image-version-compare-left-image')?.src&&
  page.$('#image-version-compare-right-image')?.src,'左右图版读取完成');
 await ready(tab);
 assert.equal(tab.$('#image-version-compare-left-title').textContent,'左侧 · '+left.name);
 assert.equal(tab.$('#image-version-compare-right-title').textContent,'右侧 · '+right.name);
 assert.match(tab.$('#image-version-compare-left-version').textContent,new RegExp(left.id));
 assert.match(tab.$('#image-version-compare-right-version').textContent,new RegExp(right.id));
 const changed=solidPng(30,20,203);
 await put(record(left).file,changed);
 await tab.click('#image-version-compare-browser');
 assert.deepEqual(external,[tab.$('#image-version-compare-browser').href]);
 const independent=await open(new URL(external[0]));
 await ready(independent);
 assert.deepEqual(await read(independent.$('#image-version-compare-left-image').src),left.png);
 assert.deepEqual(await read(independent.$('#image-version-compare-right-image').src),right.png);
 await tab.key('Escape');
 assert.equal(tab.$(card(left)).getAttribute('aria-pressed'),'true');
 assert.equal(position(),initialPosition);
 assert.equal(tab.document.activeElement?.id,'image-version-compare-start');
});

test('同画幅联动、异画幅独立，手动切换并适合窗口',async t=>{
 const {tab,left,right,wide,card}=await comparisonFixture(t);
 async function compare(peer){
  await tab.click(card(left));
  await tab.click('#image-version-compare-start');
  await tab.click(card(peer));
  await tab.waitFor(()=>tab.$('#image-version-compare-right-image')?.src,'对比图版已读取');
 }
 const linked=()=>tab.$('#image-version-compare-linked').getAttribute('aria-pressed');
 const transforms=()=>['left','right'].map(side=>tab.$('#image-version-compare-'+side+'-image').style.transform);
 await compare(right);
 assert.equal(linked(),'true');
 tab.$('#image-version-compare-left-viewport').onkeydown({key:'+',preventDefault(){}});
 assert.deepEqual(transforms(),['translate(0%, 0%) scale(1.25)','translate(0%, 0%) scale(1.25)']);
 const view=tab.$('#image-version-compare-left-viewport');
 view.onpointerdown({pointerId:1,button:0,clientX:110,clientY:170});
 view.onpointermove({pointerId:1,clientX:200,clientY:170});
 view.onlostpointercapture();
 assert.deepEqual(transforms(),['translate(10%, 0%) scale(1.25)','translate(10%, 0%) scale(1.25)']);
 await tab.click('#image-version-compare-close');
 await compare(wide);
 assert.equal(linked(),'false');
 tab.$('#image-version-compare-left-viewport').onkeydown({key:'+',preventDefault(){}});
 assert.notEqual(...transforms());
 await tab.click('#image-version-compare-linked');
 assert.deepEqual(transforms(),['translate(0%, 0%) scale(1.25)','translate(0%, 0%) scale(1.25)']);
 await tab.click('#image-version-compare-fit');
 assert.deepEqual(transforms(),['translate(0%, 0%) scale(1)','translate(0%, 0%) scale(1)']);
});

test('右侧缺图时保留可读的一侧并能退出后重新选图',async t=>{
 const {tab,left,right,missing,card}=await comparisonFixture(t);
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 await tab.click(card(missing));
 await tab.waitFor(()=>tab.$('#image-version-compare-right-status').textContent.includes('无法读取'),'右侧缺图提示已出现');
 assert.match(tab.$('#image-version-compare-right-status').textContent,/右侧图片无法读取/);
 assert.ok(tab.$('#image-version-compare-left-image').src);
 await tab.click('#image-version-compare-reselect');
 assert.equal(tab.$(card(left)).getAttribute('aria-pressed'),'true');
 await tab.click('#image-version-compare-start');
 await tab.click(card(right));
 await tab.waitFor(()=>tab.$('#image-version-compare-right-image')?.src,'替代节点图片已读到');
 assert.equal(tab.$('#image-version-compare-right-status').hidden,true);
});

test('同一图版不能自比，选图期间另一窗口移除发起节点后可退回画布重新选择',async t=>{
 const {tab,open,left,right,card}=await comparisonFixture(t);
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 await tab.click(card(left));
 assert.ok(!tab.$('#image-version-compare-dialog').open);
 assert.match(tab.$('#image-version-compare-instruction').textContent,/另一张/);
 const other=await open();
 await other.waitFor(()=>other.$(card(left)));
 await other.click(card(left));
 await other.waitFor(()=>other.$('#image-version-delete')?.disabled===false);
 await other.click('#image-version-delete');
 await other.waitFor(()=>!other.$(card(left)));
 await tab.click(card(right));
 await tab.waitFor(()=>tab.$('#image-version-compare-result').textContent.includes('重新选图'));
 await tab.click('#image-version-compare-reselect');
 assert.equal(tab.document.activeElement?.id,'image-version-viewport');
 assert.ok(!tab.$(card(left)));
 await tab.click(card(right));
 await tab.click('#image-version-compare-start');
 assert.equal(tab.$('#image-version-compare-choose').hidden,false);
});

test('选定左侧后普通保存替换其版次，画布提示重新选择已显示的图版',async t=>{
 const {left,right,card,open,ok,projectId,pageId}=await comparisonFixture(t);
 const versionPath=versionId=>'/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+left.id+'/versions/'+versionId;
 const {layout}=await ok(versionPath(left.id)+'/layers');
 const text={id:randomUUID(),type:'text',name:'标题',content:'选图前版次',x:2,y:3,width:20,height:9,rotation:0};
 const {node:old}=await ok(versionPath(left.id)+'/save',{operationId:randomUUID(),layers:[...layout.layers,text]});
 const page=await open(undefined,{previewPng:solidPng(30,20,37)});
 await page.waitFor(()=>page.$(card(left)),'初次保存的分层图版可见');
 await page.click(card(left));
 await page.click('#image-version-compare-start');

 const {node:latest}=await ok(versionPath(old.versionId)+'/save',{operationId:randomUUID(),
  layers:[...layout.layers,{...text,content:'并发保存的新版'}]});
 await page.click(card(right));
 const outcome=await page.waitFor(()=>page.$('#image-version-compare-result').textContent||
  page.$('#image-version-compare-left-version')?.textContent,'对比已确认版次或要求重新选择');
 assert.match(outcome,/左侧.*重新选图/);
 await page.click('#image-version-compare-reselect');
 assert.equal(page.$(card(left)).getAttribute('aria-pressed'),'true');

 assert.equal(page.document.activeElement?.id,'image-version-compare-start');
 await page.click('#image-version-compare-start');
 await page.click(card(right));
 await page.waitFor(()=>page.$('#image-version-compare-left-image')?.src,'最新版次对比已打开');
 assert.equal(page.$('#image-version-compare-left-version').textContent,'图版 '+latest.versionId);
});


test('对比开始后普通保存分层节点，当前组保留旧版并能重新发起最新版',async t=>{
 const {left,right,card,open,read,ok,call,projectId,pageId}=await comparisonFixture(t);
 const pagePath='/api/projects/'+projectId+'/pages/'+pageId;
 const versionPath=(nodeId,versionId)=>pagePath+'/image-version-canvas/nodes/'+nodeId+'/versions/'+versionId;
 const source=versionPath(left.id,left.id);
 const {layout}=await ok(source+'/layers');
 const text={id:randomUUID(),type:'text',name:'标题',content:'已冻结',x:2,y:3,width:20,height:9,rotation:0};
 const oldLayers=[...layout.layers,text];
 const {node:old}=await ok(source+'/save',{operationId:randomUUID(),layers:oldLayers});
 const oldPath=versionPath(old.id,old.versionId);
 const initialPng=solidPng(30,20,37),latestPng=solidPng(30,20,201);
 async function choose(page,wait){
  await page.waitFor(()=>page.$(card(left)),'分层节点已出现');
  await page.click(card(left));
  await page.click('#image-version-compare-start');
  await page.click(card(right));
  if(wait)await wait();
 }
 const original=await open(undefined,{previewPng:initialPng});
 const gate=original.delayNextResponse({path:pagePath+'/image-version-comparisons'});
 let captured=false;
 void gate.arrived.then(()=>{captured=true;});
 await choose(original,()=>original.waitFor(()=>captured,'对比固定版次已返回'));
 let latest;
 try{
  ({node:latest}=await ok(oldPath+'/save',{operationId:randomUUID(),layers:[...layout.layers,{...text,content:'新保存版'}]}));
  assert.equal((await call(oldPath+'/layers')).status,404);
 }finally{gate.release();}
 async function imageInfo(page){
  const image=await page.waitFor(()=>page.$('#image-version-compare-left-image')?.src,'分层图版图片已冻结');
  return {version:page.$('#image-version-compare-left-version').textContent,bytes:await read(image)};
 }
 assert.deepEqual(await imageInfo(original),{version:'图版 '+old.versionId,bytes:initialPng});
 const fresh=await open(undefined,{previewPng:latestPng});
 await choose(fresh);
 assert.deepEqual(await imageInfo(fresh),{version:'图版 '+latest.versionId,bytes:latestPng});
});

test('独立网页在视口内对比，并按 Esc 恢复画布',async t=>{
 const {tab,left,right,card}=await comparisonFixture(t);
 let fullscreenRequests=0;
 tab.document.documentElement={async requestFullscreen(){fullscreenRequests++;}};
 tab.document.fullscreenEnabled=true;
 await tab.click(card(left));
 await tab.click('#image-version-compare-start');
 await tab.click(card(right));
 await tab.waitFor(()=>tab.$('#image-version-compare-right-image')?.src,'网页内对比中的右侧图已读取');
 assert.equal(tab.$('#image-version-compare-dialog').open,true);
 assert.equal(fullscreenRequests,0);
 await tab.key('Escape');
 assert.equal(tab.$('#image-version-compare-dialog').open,false);
 assert.equal(tab.document.activeElement?.id,'image-version-compare-start');
});
