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
 async function open(address=new URL('/?'+new URLSearchParams({projectId,pageId,view:'versions'}),origin)){
  const tab=await openEditorPage({origin:address.href});
  tabs.push(tab);
  if(!tab.$('#project-onboarding').hidden)await tab.click('#project-onboarding-later');
  return tab;
 }
 const address=new URL('/?'+new URLSearchParams({projectId,pageId,view:'versions'}),origin);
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
 return {tab,left,right,wide,missing,card,open,record,put,read,external};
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
 await tab.click('#image-version-compare-left-zoom-in');
 assert.deepEqual(transforms(),['translate(0%, 0%) scale(1.25)','translate(0%, 0%) scale(1.25)']);
 const view=tab.$('#image-version-compare-left-viewport');
 view.onpointerdown({pointerId:1,button:0,clientX:110,clientY:170});
 view.onpointermove({pointerId:1,clientX:200,clientY:170});
 view.onlostpointercapture();
 assert.deepEqual(transforms(),['translate(10%, 0%) scale(1.25)','translate(10%, 0%) scale(1.25)']);
 await tab.click('#image-version-compare-close');
 await compare(wide);
 assert.equal(linked(),'false');
 await tab.click('#image-version-compare-left-zoom-in');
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
