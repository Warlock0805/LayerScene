import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {realpath,mkdtemp,rm,mkdir,writeFile,readFile,access,readdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {writeProgramDeliveryManifest} from '../../src/editor/batch-workbench-program-delivery.js';
import {deliveryLayout} from '../../src/editor/program-guide.js';
import {encodeRgbaPng} from '../../src/editor/png.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'delivery-ui-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const writtenPages=[];
 for(const [i,name] of ['猜拳','猜拳1','猜拳4'].entries()){
  const itemId='p'+i,directory='pages/00'+(i+1)+'-'+name,asset='assets/rps_paper.png';
  const page={name,itemId,directory,versionId:'l'+i,confirmationId:'c'+i,status:'confirmed',issues:[],
   adaptation:{path:directory+'/adaptation.json'},layout:{path:directory+'/layout.json'}};
  const bytes=encodeRgbaPng(2,2,Buffer.alloc(16,i===2?210:255));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const image={type:'image',name:'布按钮',versionId:'v'+i,componentId:'paper',id:'button',asset,x:10,y:0,width:2,height:2,z:1,visible:true,interactable:true};
  const description={designSize:{width:100,height:100},source:{versionId:'s'+i,sha256:'src'+i},issues:[],pending:[],groups:[],
   layers:[image],assets:[{path:asset,sha256,versionId:image.versionId,componentId:'paper',width:2,height:2}]};
  await mkdir(join(root,directory,'assets'),{recursive:true});
  await writeFile(join(root,directory,asset),bytes);
  writtenPages.push({page,description,files:[{path:directory+'/'+asset,sha256,bytes:bytes.length}]});
 }
 const deliver=async(shares=[])=>{
  for(const written of writtenPages){
   written.description=deliveryLayout(written.description);
   const assignments=written.description.layers.map(({id,name,type})=>({instanceId:id,name,type}));
   written.adaptation={assignments,viewports:['design','tall','wide'].map(id=>({id,layers:assignments.map(({instanceId})=>({instanceId}))}))};
  }
  return writeProgramDeliveryManifest(root,{writtenPages,shares,projectId:'project',deliveryId:'delivery',mode:'all',excluded:[]});
 };
 return {root,deliver,writtenPages,read:async path=>JSON.parse(await readFile(join(root,path),'utf8'))};
}
test('双包交付只在组件、尺寸和原像素摘要一致时共享，保留同名异图',async t=>{
 const {root,deliver,read}=await fixture(t),m=await deliver();
 const a=await read(m.pages[0].layout.path),b=await read(m.pages[1].layout.path),c=await read(m.pages[2].layout.path);
 assert.equal(a.layers[0].asset,'../../shared/rps_paper.png');
 assert.equal(a.layers[0].asset,b.layers[0].asset);
 assert.equal(c.layers[0].asset,'assets/rps_paper.png');
 assert.equal(m.files.filter(f=>f.path.endsWith('.png')).length,2);
 await access(join(root,'shared/rps_paper.png'));
 await assert.rejects(access(join(root,m.pages[0].directory,'assets/rps_paper.png')));
 assert.ok(!(await readdir(join(root,m.pages[0].directory))).includes('assets'));
 assert.equal(a.layers[0].name,'布按钮');
 assert.equal(a.layers[0].fileName,'rps_paper.png');
 const adapted=await read(m.pages[0].adaptation.path);
 for(const row of [adapted.assignments[0],...adapted.viewports.map(v=>v.layers[0])]){
  assert.equal(row.instanceId,a.layers[0].id);
  assert.equal(row.fileName,'rps_paper.png');
  assert.equal(row.asset,'../../shared/rps_paper.png');
 }
});

test('交付以直接底图生成差异，临时参考回退完整布局，弹窗只启用前景',async t=>{
 const {deliver,read,writtenPages}=await fixture(t);
 const state=i=>({itemId:'p'+i,adoptionId:'s'+i,sha256:'src'+i});
 const layout=writtenPages[2].description;
 layout.layers.push({type:'text',name:'战力',content:'123',role:'value',id:'power',z:2,style:{}},
  {...layout.layers[0],name:'全屏遮罩',id:'mask',x:0,z:3,width:100,height:100,interactable:null},
  {...layout.layers[0],name:'领取按钮',id:'claim',z:4});
 const m=await deliver([{interfaceId:'guess',id:'job',identity:{name:'猜拳'},states:[state(0),{...state(1),parentId:'p0'},
  {...state(2),parentId:'p1',basis:'temporary'}]}]);
 const [family]=(await read(m.stateFamilies.path)).families;
 assert.equal(family.states[2].delta,null);
 assert.equal(family.states[1].delta.shared.length,1);
 const actions=await read('interactions.json');
 assert.equal(actions.pages[2].controls.find(a=>a.instanceId==='button').enabled,false);
 assert.deepEqual(actions.pages[2].popup.foreground,['claim']);
 const popup=await read(actions.pages[2].popup.layout);
 assert.deepEqual(popup.layers.map(l=>l.id),['mask','claim']);
 assert.ok(popup.layers.every(l=>l.fileName==='rps_paper.png'&&l.asset==='assets/rps_paper.png'));
 assert.equal(popup.controls.find(c=>c.instanceId==='claim').fileName,'rps_paper.png');
 const a=await read(m.pages[2].adaptation.path);
 assert.equal(a.assignments.find(x=>x.instanceId==='power').asset,undefined);
 assert.equal(a.assignments.find(x=>x.instanceId==='claim').fileName,'rps_paper.png');
 assert.equal(popup.productionBase,null);
 assert.equal((await read('data-bindings.json')).bindings[0].source,'underlying-page');
 assert.equal((await read('resource-index.json')).resources.filter(r=>r.shared).length,1);
 assert.ok(m.files.some(f=>f.path==='交付核验.html'));
});

test('已有 art 交付默认归入 UI/AI输出，保留旧目录并拒绝重定向',async t=>{
 const {artOutput,deliveryTarget}=await import('../../src/editor/delivery-target.js');
 const {root}=await fixture(t),art=join(root,'art'),service={editError:msg=>new Error(msg)};
 await mkdir(art);
 const output=join(await realpath(art),'UI','AI输出');
 assert.equal(artOutput(join(await realpath(art),'旧输出','叠境工程交付-abc')),output);
 assert.equal((await deliveryTarget(service,output,'id')).directory,output);
 await mkdir(output);await writeFile(join(output,'manifest.json'),'{"deliveryId":"old"}');
 assert.equal((await deliveryTarget(service,output,'id')).directory,join(output,'叠境工程交付-id'));
 assert.equal((await deliveryTarget(service,output,'old')).directory,output);
});

test('命名表跨范围保留同名组件，规格冲突进入尺寸目录',async()=>{
 const {deliveryNames}=await import('../../src/editor/delivery-resources.js');
 const [a,b]=['first','second'].map(componentId=>({componentId,englishName:'Common Icon',width:80,height:80}));
 const names=deliveryNames([a,b]),again=deliveryNames(names.entries()),paths=new Set();
 assert.notEqual(names.name(a),names.name(b));
 assert.equal(again.name(b),names.name(b));
 assert.equal(again.path(b,paths),'assets/'+names.name(b)+'.png');
 assert.equal(again.path(b,paths),'assets/80x80/'+names.name(b)+'.png');
});

test('按修订记录核对直接底图，拒绝摘要失配',async t=>{
 const {creativeFamilies}=await import('../../src/editor/delivery-families.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const {root}=await fixture(t),dir=join(root,'.creative-batches');await mkdir(dir);
 const batchId='9efedfc7-9395-41cd-b075-a655580d11f4';
 const pages=['a','b','c'].map(itemId=>({itemId,name:itemId,source:{versionId:itemId,sha256:itemId}}));
 const project={id:'x',pages:[],visualDrafts:{candidates:[{id:'c',pageId:'c',sha256:'c'}]}};
 const scope={projectId:'x',batchId,items:[],links:{c:{baseId:'a'}}},hash=digest(scope);
 const change={parent:hash,version:2,links:{c:{baseId:'b'}}};
 const r={scope,hash,progress:{c:{candidateId:'c',base:{versionId:'b',sha256:'b'}}},amendments:[{...change,digest:digest(change)}]};
 const run=()=>creativeFamilies({directory:()=>root,editError:msg=>Error(msg)},project,pages);
 const save=()=>writeFile(join(dir,batchId+'.json'),JSON.stringify(r));await save();
 assert.equal((await run())[0].states[1].parentId,'b');
 r.amendments[0].links.c.baseId='a';await save();await assert.rejects(run,/修订/);
});

test('跨范围再交付保持长文件名、保留设备名和多重冲突的唯一命名',async()=>{
 const {deliveryNames}=await import('../../src/editor/delivery-resources.js');
 const entries=['a'.repeat(60),'a'.repeat(60),'a'.repeat(64),'9'.repeat(64),'COM1','com1'].map((englishName,i)=>({englishName,componentId:'key'+i}));
 const first=deliveryNames(entries),second=deliveryNames(first.entries());
 assert.deepEqual(second.entries(),first.entries());
 assert.equal(new Set(first.entries().map(a=>a.englishName)).size,entries.length);
 for(const {englishName} of first.entries())assert.match(englishName,/^[a-z][a-z0-9_]{0,63}$/);
});

const state=i=>({itemId:'p'+i,adoptionId:'s'+i,sha256:'src'+i});
const family=(...states)=>[{interfaceId:'guess',id:'job',identity:{name:'猜拳'},states}];

test('同族局部编号不同而成员和实例确切相同时，保留分组并只替换发生变化的控件',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 for(const [i,{description:d}] of writtenPages.slice(0,2).entries()){
  const [layer]=d.layers;
  d.groups=[{id:'group'+i,name:'押注'}];
  d.layers=[0,1].map(n=>({...layer,id:i+'-'+n,groupId:d.groups[0].id,placementId:'local'+i+n,
   restorationMember:{id:'C0'+i,key:'bet',instance:n},x:20*n,z:n,presentation:{state:i&&n?'selected':'normal'}}));
 }
 await deliver(family(state(0),{...state(1),parentId:'p0',relation:'same_family_variant'}));
 const {delta}=(await read('state-families.json')).families[0].states[1];
 assert.deepEqual(delta.shared,[{baseLayerId:'0-0',layerId:'1-0'}]);
 assert.deepEqual(delta.replaced,[{baseLayerId:'0-1',layerId:'1-1'}]);
 assert.deepEqual([delta.removed,delta.added],[[],[]]);
});
test('同族图层复用旧 ID 并互换实例时按真实身份匹配，冲突项不标为共享',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 for(const [i,{description:d}] of writtenPages.slice(0,2).entries()){
  const [layer]=d.layers;
  d.layers=(i?['buy','sell','next']:['sell','buy','return']).map((key,n)=>({...layer,id:'layer-'+n,placementId:key,restorationMember:{key},z:n}));
 }
 await deliver(family(state(0),{...state(1),parentId:'p0',relation:'same_family_variant'}));
 const {delta}=(await read('state-families.json')).families[0].states[1];
 assert.deepEqual(delta.shared,[{baseLayerId:'layer-0',layerId:'layer-1'},{baseLayerId:'layer-1',layerId:'layer-0'}]);
 assert.deepEqual([delta.removed,delta.added],[['layer-2'],['layer-2']]);
 assert.deepEqual(delta.verify,['layer-2']);
 assert.match((await read('integration.json')).pages[1].issues.join(' '),/同族实例身份待核对/);
});
test('同一成员的重复框顺序调整时沿用确切实例标识，避免把位置序号当成实例',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 for(const [i,{description:d}] of writtenPages.slice(0,2).entries()){
  const [layer]=d.layers;
  d.layers=(i?['right','left']:['left','right']).map((key,n)=>({...layer,id:i+'-'+n,placementId:key,name:layer.name+(n?' · 2':''),
    restorationMember:{key:'box',instance:n,placementId:key},x:key==='right'?60:0,z:n}));
 }
 await deliver(family(state(0),{...state(1),parentId:'p0',relation:'same_family_variant'}));
 const {delta}=(await read('state-families.json')).families[0].states[1];
 assert.deepEqual(delta.shared,[{baseLayerId:'0-0',layerId:'1-1'},{baseLayerId:'0-1',layerId:'1-0'}]);
 assert.deepEqual(delta.replaced,[]);
});

test('选件包保留同一控件的已知状态、触发、动作和恢复，只引用本次所选图层',async t=>{
 const {writtenPages}=await fixture(t);
 const {programGuide}=await import('../../src/editor/program-guide.js');
 const layout=writtenPages[0].description,button=layout.layers[0];
 Object.assign(button,{controlId:'shop',interactable:null});
 const icon={...button,id:'icon',name:'图标',interactable:true,presentation:{state:'selected'},condition:'等级足够',actionHint:'进入商店',restoreWhen:'关闭商店'};
 const full=deliveryLayout({...layout,layers:[button,icon]});
 const selected=deliveryLayout(layout,full.controls);
 assert.deepEqual(selected.controls,[{...full.controls[0],layerIds:['button']}]);
 assert.ok(selected.requiredFeatures.includes('control-state-v1'));
 const guide=programGuide(selected);
 for(const expected of ['交互 可点击','selected','等级足够','进入商店','关闭商店'])assert.ok(guide.includes(expected),expected);
 assert.doesNotMatch(guide,/图标|icon/);
 const {selectionPackage}=await import('../../src/editor/page-export.js');
 const {readZip}=await import('../../test-support/read-zip.js');
 const output=selectionPackage({id:'project',name:'商城',revision:1,versions:[]},
  {width:100,height:100,name:'购买',id:'shop',instances:[button]},[{versionId:button.versionId,bytes:encodeRgbaPng(2,2,Buffer.alloc(16,255))}],
  {fullLayout:full});
 const zip=readZip(output);
 assert.deepEqual(JSON.parse(zip.get('layout.json')).controls,selected.controls);
 assert.match(zip.get('程序实现说明.md').toString(),/等级足够.*进入商店.*关闭商店/);
 assert.equal([...zip.keys()].filter(k=>k.endsWith('.png')).length,1);
});
test('同像素不同组件建立替换关系，旧底图下游不因遍历顺序误用差异',async t=>{
 const {deliver,read,writtenPages}=await fixture(t);
 const variant=writtenPages[1].description;
 variant.assets[0].componentId=variant.layers[0].componentId='another';
 const m=await deliver(family(state(0),{...state(1),parentId:'p0'}));
 const delta=(await read(m.stateFamilies.path)).families[0].states[1].delta;
 assert.equal(delta.shared.length,0);
 assert.deepEqual(delta.replaced,[{baseLayerId:'button',layerId:'button'}]);
 const next=await fixture(t);
 await next.deliver(family(state(0),{...state(2),parentId:'p1'}, {...state(1),parentId:'p0',basis:'temporary'}));
 const {states}=(await next.read(m.stateFamilies.path)).families[0];
 assert.equal(states[1].delta,null);
 assert.ok(states[1].issues.length);
});

test('具名弹窗只导出前景组，部分遮罩、显式无遮罩和缺少分层证据分别核对',async t=>{
 for(const mode of ['partial','none','unknown']){
  const {deliver,read,writtenPages}=await fixture(t);
  const layout=writtenPages[2].description,base=layout.layers[0];
  layout.groups=[{id:'bg',name:'底图组件'},{id:'fg',name:'弹窗前景'}];
  base.groupId='bg';
  if(mode==='partial')layout.layers.push({...base,id:'m',name:'灰色背景',restorationMember:{key:'__popup_mask__'},groupId:undefined,z:2});
  if(mode!=='unknown')layout.layers.push({...base,id:'front',name:'关闭按钮',groupId:'fg',z:3,interactable:true});
  await deliver(family(state(0),{...state(2),parentId:'p0',relation:'modal_panel',maskMode:mode==='none'?'none':'custom'}));
  const view=(await read('interactions.json')).pages[2];
  assert.equal(view.kind,'popup');
  assert.equal(view.controls[0].enabled,false);
  if(mode==='unknown'){
   assert.ok(view.popup.issues.length);
   assert.ok(!view.popup.layout);
   continue;
  }
  const popup=await read(view.popup.layout);
  assert.deepEqual(popup.groups.map(g=>g.id),['fg']);
  assert.equal(popup.blockPointer,true);
  assert.deepEqual(popup.layers.map(l=>l.id),mode==='none'?['front']:['m','front']);
  assert.equal(popup.controls[0].transition.targetPageId,'p0');
  assert.equal(view.popup.issues.length>0,mode==='partial');
 }
});

test('变量文字优先采用明确分类，点击区给出目标、状态和待接入依据',async t=>{
 const {deliver,read,writtenPages}=await fixture(t);
 const layout=writtenPages[0].description;
 layout.layers.push({id:'t',type:'text',name:'当期',role:'ordinary',content:'半月',restorationText:{classification:'variable'},z:2},
  {id:'fixed',type:'text',name:'等级',role:'value',content:'等级',restorationText:{classification:'fixed'},z:3});
 Object.assign(layout.layers[0],{actionHint:'进入猜拳1',condition:'可用',presentation:{state:'selected'}});
 await deliver();
 const {texts,bindings}=await read('data-bindings.json');
 assert.ok(bindings.some(b=>b.instanceId==='t'&&b.source==='runtime'));
 assert.ok(texts.some(b=>b.instanceId==='fixed'&&b.source==='copy'));
 const [{controls}]=(await read('interactions.json')).pages;
 assert.equal(controls[0].transition.targetPageId,'p1');
 assert.equal(controls[0].transition.status,'verify');
 assert.equal(controls[0].state,'selected');
 assert.equal(controls[0].condition,'可用');
});

test('只有原分层快照时用同一渲染规则重建对照，缺失或更换原件不能伪造对照',async t=>{
 const {readLayeredComparison}=await import('../../src/editor/delivery-comparison.js');
 const {root}=await fixture(t);
 const {randomUUID}=await import('node:crypto');
 const ref={projectId:randomUUID(),pageId:randomUUID(),nodeId:randomUUID(),versionId:randomUUID()};
 const dir=join(root,'image-version-canvas'),folder=join(dir,ref.pageId,ref.nodeId,ref.versionId),files=join(dir,'assets');
 const service={directory:()=>root,editError:message=>new Error(message)};
 await mkdir(folder,{recursive:true});await mkdir(files);
 assert.equal(await readLayeredComparison(service,ref),null);
 const image=encodeRgbaPng(2,2,Buffer.alloc(16,255)),sha256=createHash('sha256').update(image).digest('hex');
 const layout={projectId:ref.projectId,pageId:ref.pageId,width:2,height:2,layers:[
  {type:'image',effectiveVisible:true,componentId:'c',versionId:'v',x:0,y:0,width:2,height:2,clip:{x:0,y:1,width:2,height:1}},
  {type:'text',effectiveVisible:true,x:0,y:0,width:2,height:2,content:'<原稿>',style:{fontFamily:'KaiTi',fontSize:1,color:'#fff'}}]};
 const assets=[{componentId:'c',versionId:'v',sha256,width:2,height:2}];
 await writeFile(join(folder,'layout.json'),JSON.stringify({layout,assets}));
 await writeFile(join(files,sha256+'.png'),image);
 const before=await readLayeredComparison(service,ref);
 assert.equal(before.path,'before.svg');
 const xml=before.bytes.toString();
 assert.ok(xml.includes(image.toString('base64')));
 assert.match(xml,/&lt;原稿&gt;/);
 assert.match(xml,/clip-path:inset\(1px/);
 await writeFile(join(files,sha256+'.png'),encodeRgbaPng(2,2,Buffer.alloc(16,0)));
 await assert.rejects(readLayeredComparison(service,ref),/摘要/);
 await writeFile(join(folder,'preview.png'),image);
 assert.equal((await readLayeredComparison(service,ref)).path,'before.png');
});

test('选中 art、UI 或已建空输出目录时直接写入双包，确认后目录被占用则保留现有内容',async t=>{
 const {deliveryTarget,publishDelivery}=await import('../../src/editor/delivery-target.js');
 const {root}=await fixture(t),service={editError:message=>new Error(message)};
 const art=join(await realpath(root),'art'),output=join(art,'UI','AI输出');
 await mkdir(output,{recursive:true});
 for(const path of [art,join(art,'UI'),output]){
  const target=await deliveryTarget(service,path,'new');
  assert.equal(target.directory,output);
  assert.deepEqual(target.existingNames,[]);
 }
 const target=await deliveryTarget(service,output,'new'),stage=join(target.parent,'stage');
 await mkdir(stage);
 for(const name of ['美术交付','程序交付'])await mkdir(join(stage,name));
 await writeFile(join(stage,'manifest.json'),'{"deliveryId":"new"}');
 await writeFile(join(output,'保留.txt'),'保留原文件');
 await assert.rejects(publishDelivery(service,stage,target),/目录/);
 assert.equal(await readFile(join(output,'保留.txt'),'utf8'),'保留原文件');
 await rm(join(output,'保留.txt'));
 await publishDelivery(service,stage,target);
 for(const name of ['美术交付','程序交付','manifest.json'])await access(join(output,name));
 assert.equal((await deliveryTarget(service,output,'new')).directory,output);
});

test('AI输出中只有无关资料时双包仍直接写入并保留已有资料，有同名包时另存',async t=>{
 const {deliveryTarget,publishDelivery}=await import('../../src/editor/delivery-target.js');
 const {root}=await fixture(t),service={editError:message=>new Error(message)};
 const art=join(await realpath(root),'art'),output=join(art,'UI','AI输出'),stage=join(art,'临时交付');
 await mkdir(output,{recursive:true});
 await writeFile(join(output,'保留.txt'),'已有资料');
 for(const name of ['美术交付','程序交付'])await mkdir(join(stage,name),{recursive:true});
 await writeFile(join(stage,'manifest.json'),'{"deliveryId":"new"}');
 const target=await deliveryTarget(service,art,'new');
 assert.equal(target.directory,output);
 await publishDelivery(service,stage,target);
 assert.equal(await readFile(join(output,'保留.txt'),'utf8'),'已有资料');
 for(const name of ['美术交付','程序交付','manifest.json'])await access(join(output,name));
 assert.equal((await deliveryTarget(service,art,'other')).directory,join(output,'叠境工程交付-other'));
});

test('弹窗分层复用记录能独立定位弹窗版本和直接底页版本，候选不改变生产依赖',async()=>{
 const {integrationFiles}=await import('../../src/editor/delivery-integration.js');
 const parts=['a','b','c'].map((id,z)=>({id,type:'image',name:id,x:z,y:0,width:1,height:1,z,asset:'asset.png',versionId:'image',componentId:'id'}));
 const pages=['base','popup'].map((itemId,i)=>({
  page:{itemId,name:itemId,directory:'pages/'+itemId,versionId:'saved-'+itemId,status:'confirmed',layout:{path:'layout.json'},adaptation:{path:'adaptation.json'},issues:[]},
  description:{designSize:{width:10,height:10},groups:[],layers:i?[...parts,
   {...parts[0],id:'mask',width:10,height:10,z:3,name:'全屏遮罩'},{...parts[0],id:'top',z:4}]:parts,
   assets:[{versionId:'image',componentId:'id',path:'asset.png',sha256:'x',width:1,height:1}]}
 }));
 const result=integrationFiles(pages,[],pages.map(p=>({path:p.page.directory+'/asset.png',sha256:'x',bytes:1})),'d');
 const {layerReuse,pages:views}=JSON.parse(result.get('interactions.json'));
 assert.equal(layerReuse.length,1);
 assert.equal(layerReuse[0].versionId,'saved-popup');
 assert.equal(layerReuse[0].baseVersionId,'saved-base');
 assert.equal(layerReuse[0].itemId,'base');
 assert.equal(views[1].popup.layerReference.versionId,'saved-base');
 assert.equal(views[1].popup.basePageId,null);
});

test('小型头像遮罩不改变普通页面交互，已登记暗层缺失或隐藏时只允许核对',async t=>{
 for(const mode of ['local','missing','hidden']){
  const {deliver,writtenPages,read}=await fixture(t),d=writtenPages[1].description;
  const base=d.layers[0];
  if(mode!=='missing')d.layers.push({...base,name:'头像遮罩',id:'m',width:40,height:20,z:3,visible:mode==='local'});
  if(mode!=='local'){
   d.groups=[{id:'front',name:'弹窗前景'}];
   d.layers.push({...base,name:'确认按钮',z:4,id:'confirm',groupId:'front'});
  }
  await deliver(mode==='local'?[]:family(state(0),{...state(1),parentId:'p0',relation:'modal_panel',maskMode:'dark'}));
  const v=(await read('interactions.json')).pages[1];
  if(mode==='local'){
   assert.equal(v.kind,'page');
   assert.equal(v.controls[0].enabled,true);
   assert.ok(!v.popup);
  }else{
   assert.equal(v.kind,'popup');
   assert.equal(v.popup.mode,'verify');
   assert.ok(v.popup.issues.some(i=>i.includes('遮罩')));
  }
 }
});

test('遮罩下的手调前景和底图控件都禁止穿透，分组和层级冲突保留供复核',async t=>{
 const {deliver,read,writtenPages}=await fixture(t);
 const layout=writtenPages[2].description,base=layout.layers[0];
 layout.groups=[{id:'fg',name:'弹窗前景'}];
 layout.layers.push({...base,name:'出拳按钮',id:'punch',groupId:'fg',z:3},
  {...base,name:'暗色背景',id:'mask',x:0,width:100,height:100,z:4,restorationMember:{key:'__popup_mask__'}},
  {...base,name:'关闭按钮',id:'close',groupId:'fg',z:5});
 await deliver();
 const view=(await read('interactions.json')).pages[2],popup=await read(view.popup.layout);
 assert.ok(view.popup.issues.some(s=>s.includes('层序冲突')));
 for(const list of [view.controls,popup.controls]){
  const control=list.find(c=>c.instanceId==='punch');
  assert.equal(control.enabled,false);
  assert.equal(control.transition.blockedUntil,'popup-closed');
  assert.equal(list.find(c=>c.instanceId==='close').enabled,true);
 }
 assert.ok(popup.layers.some(l=>l.id==='punch'&&l.groupId==='fg'));
});

test('未标用途的数值需接入运行数据，手工标明固定的文字保持静态',async t=>{
 const {deliver,read,writtenPages}=await fixture(t);
 writtenPages[1].description.layers.push({id:'n',name:'当前',content:'56',type:'text',z:2},
  {id:'t',name:'等级',content:'56',type:'text',role:'value',restorationText:{classification:'fixed'},z:3},
  {id:'cash',name:'金币数量',content:'1250',type:'text',role:'ordinary',z:4},
  {id:'fixed',name:'金币数量',content:'1250',type:'text',role:'ordinary',manualTextRole:true,z:5},
  {id:'timer',name:'剩余时间',content:'01:20',type:'text',role:'ordinary',z:6});
 await deliver();
 const {texts,bindings}=await read('data-bindings.json');
 assert.equal(bindings.find(r=>r.instanceId==='n').source,'runtime');
 assert.equal(texts.find(r=>r.instanceId==='t').declared,false);
 const amount=bindings.find(r=>r.instanceId==='cash');
 assert.equal(amount?.source,'runtime');
 assert.equal(amount.usage,'currency');
 assert.equal(amount.example,'1250');
 assert.equal(amount.declared,false);
 assert.equal(texts.find(r=>r.instanceId==='fixed').source,'copy');
 assert.equal(bindings.find(r=>r.instanceId==='timer')?.source,'runtime');
});


test('同一来源保留整图底图及组件继承依据，两个现行底图冲突时交付完整布局',async t=>{
 const {creativeFamilies}=await import('../../src/editor/delivery-families.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const {randomUUID}=await import('node:crypto');
 const {root,deliver,read,writtenPages}=await fixture(t),dir=join(root,'.creative-batches');await mkdir(dir);
 const pages=writtenPages.map(({page,description})=>({...page,source:description.source}));
 const project={id:'x',pages:[],visualDrafts:{candidates:[{id:'s2',pageId:'p2',sha256:'src2'}]}};
 const save=async(details,progress)=>{
  const batchId=randomUUID(),scope={projectId:'x',batchId,items:[],...details};
  await writeFile(join(dir,batchId+'.json'),JSON.stringify({scope,hash:digest(scope),progress}));
 };
 await save({createdAt:'2026-11-01',links:{p2:{baseId:'p0',kind:'same_family_variant',delta:'标题'}}},
  {p2:{candidateId:'s2',base:{versionId:'s0',sha256:'src0'}}});
 await save({createdAt:'2026-11-02',items:pages.map(({itemId:pageId,source})=>({pageId,source,
  componentBase:pageId==='p2'?{pageId:'p1',kind:'same_family_variant',delta:'道具'}:undefined}))},{p2:{state:'completed',list:{id:'received'}}});
 const shares=await creativeFamilies({directory:()=>root},project,pages);
 await deliver(shares);
 const child=(await read('state-families.json')).families.flatMap(f=>f.states).find(s=>s.itemId==='p2');
 assert.equal(child.basis,'conflict');
 assert.equal(child.delta,null);
 assert.deepEqual(child.evidence.map(e=>[e.parentId,e.reference.versionId,e.deltaHint]),[['p0','s0','标题'],['p1','s1','道具']]);
});

test('旧换风格关系单独标注弹窗且实际布局没有弹窗证据时，保留同族提示与整页交互',async t=>{
 const {deliver,read,writtenPages}=await fixture(t);
 const hint={origin:'restyle',parentId:'p0',relation:'modal_panel',basis:'current'};
 await deliver(family(state(0),{...state(2),...hint,evidence:[hint]}));
 const view=(await read('interactions.json')).pages[2];
 assert.equal(view.popup,undefined);
 assert.equal(view.controls[0].enabled,true);
 assert.equal(view.state.relation,'modal_panel');
 assert.equal(view.state.review,'verify-popup');
});

test('完整制作按换风格后的实际整图版次建立组件继承，父子两端均校验摘要',async t=>{
 const {creativeFamilies}=await import('../../src/editor/delivery-families.js');
 const {writtenPages}=await fixture(t);
 const pages=writtenPages.slice(0,2).map(({page,description},i)=>({...page,source:description.source,componentSource:{listId:'list'+i}}));
 const scope={stage:'full',batchId:'r',items:pages.map(({itemId:pageId},i)=>({pageId,source:{versionId:'old'+i,sha256:'old'+i},
  componentBase:i?{pageId:'p0',kind:'same_family_variant'}:undefined}))};
 const progress=Object.fromEntries(pages.map(({itemId:id,source},i)=>[id,
  {sourceVersionId:source.versionId,sourceSha256:source.sha256,state:'completed',list:{id:'list'+i}}]));
 const read=async()=>(await creativeFamilies(null,{pages:[]},pages,[{scope,progress}])).flatMap(f=>f.states).find(x=>x.itemId==='p1');
 assert.equal((await read())?.basis,'current');
 for(const [i,page] of pages.entries()){
  const item=progress[page.itemId].list;
  item.observationVersion=i+1;
  assert.equal((await read()).basis,'historical');
  assert.equal((await read()).inactive,true);
  page.componentSource.observationVersion=i+1;
  assert.equal((await read()).basis,'current');
  item.observationVersion++;
  assert.equal((await read()).basis,'historical');
  item.observationVersion--;
 }
 progress.p0.sourceSha256='changed';
 assert.equal((await read()).basis,'historical');
 progress.p1.sourceSha256='mismatch';
 assert.equal(await read(),undefined);
});

test('同一底图的弹窗与普通状态证据冲突时保留证据、核查遮罩并阻止底页点击',async t=>{
 const {creativeFamilies}=await import('../../src/editor/delivery-families.js');
 const {deliver,read,writtenPages}=await fixture(t);
 const pages=writtenPages.map(({page,description})=>({...page,source:description.source}));
 const project={id:'x',pages:[],visualDrafts:{candidates:[{id:'s2',pageId:'p2',sha256:'src2'}]}};
 const restyle={scope:{batchId:'r',items:[],links:{p2:{baseId:'p0',kind:'same_family_variant'}}},
  progress:{p2:{candidateId:'s2',base:{versionId:'s0',sha256:'src0'}}}};
 const component={scope:{batchId:'c',items:pages.map(({itemId:pageId,source})=>({pageId,source,
  componentBase:pageId==='p2'?{pageId:'p0',kind:'modal_panel'}:undefined}))},progress:{p2:{state:'completed',list:{id:'received'}}}};
 let shares;
 for(const records of [[restyle,component],[component,restyle]]){
  shares=await creativeFamilies(null,project,pages,records);
  const edge=shares.flatMap(f=>f.states).find(s=>s.itemId==='p2');
  assert.equal(edge.basis,'conflict');
  assert.equal(edge.evidence.length,2);
  assert.equal(edge.relation,'modal_panel');
 }
 await deliver(shares);
 const view=(await read('interactions.json')).pages.find(p=>p.pageId==='p2');
 assert.equal(view.popup.mode,'verify');
 assert.equal(view.popup.basePageId,null);
 assert.ok(view.controls.length&&view.controls.every(c=>c.enabled===false));
});

test('交付计划核对原保存版及所有审核入口，保留另存后的旧版对照，拒绝计划外替换',async t=>{
 const {createProjectDelivery}=await import('../../src/editor/project-delivery.js');
 const {readLayeredComparison}=await import('../../src/editor/delivery-comparison.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const {randomUUID}=await import('node:crypto');
 const {root}=await fixture(t),id=randomUUID(),pageId=randomUUID(),nodeId=randomUUID(),versionId=randomUUID();
 const ref={projectId:id,pageId,nodeId:randomUUID(),versionId:randomUUID()};
 const graph={adoptions:[{nodeId,versionId,kind:'layered'}],qualityReviews:[{versionId,decision:'pass',at:'2026-12-01'}],
  nodes:[{id:nodeId,versionId,qualityOrigin:{nodeId:ref.nodeId,versionId:ref.versionId,result:versionId}},
   {id:ref.nodeId,versionId:randomUUID(),componentLayoutHistory:[ref.versionId]}]};
 const page={id:pageId,name:'核对',instances:[],imageVersionCanvas:graph};
 const batchId=randomUUID(),scope={projectId:id,batchId,items:[{pageId}]};
 const dir=join(root,'.creative-batches');await mkdir(dir);
 const reviews=[{versionId,at:'2026-12-02',decision:'repair'}];
 const save=()=>writeFile(join(dir,batchId+'.json'),JSON.stringify({scope,hash:digest(scope),
  progress:{[pageId]:{layerReviews:reviews,layerReview:reviews.at(-1)}}}));
 await save();
 const service={readCanvasProject:()=>({id,pages:[page]}),pageFor:()=>page,directory:()=>root,editError:m=>new Error(m)};
 const restorations={state:()=>({currentVersionId:versionId,adaptation:{confirmationId:'ok'},dependencies:[]}),
  reviewForDelivery:()=>({version:{assets:[],missing:[],source:{versionId:'s',sha256:'a',mime:'image/png'}},
   sourceBytes:()=>true,listBytes:()=>true,review:{viewports:[]}})};
 const delivery=createProjectDelivery(service,restorations,{},{workbench:{async *registeredBatches(){}}});
 const folder=join(root,'image-version-canvas',pageId,ref.nodeId,ref.versionId);
 const readPlan=async()=>delivery.review(id);
 await mkdir(folder,{recursive:true});
 const put=width=>writeFile(join(folder,'layout.json'),JSON.stringify({layout:{width,height:2,layers:[]},assets:[]}));
 await put(2);
 const plan=await readPlan(),entry=plan.pages[0];
 assert.equal(entry.visualReview.decision,'repair');
 assert.equal(entry.status,'preview');
 // 有适配确认的返修稿和暂缓稿都要保留正式交付检查，不能作为缺清单的联调包接续。
 for(const decision of ['repair','hold']){
  if(decision==='hold'){reviews.push({versionId,at:'2026-12-02T18:00:00Z',decision});await save();}
  const current=await readPlan();
  assert.equal(current.pages[0].visualReview.decision,decision);
  const input={mode:'partial',planDigest:current.planDigest,selected:[{itemId:pageId,versionId,confirmationId:'ok'}]};
  const selected=await delivery.scope(id,input);
  assert.equal(selected.deliveryId,(await delivery.scope(id,{...input,includeProject:true})).deliveryId);
  assert.notEqual(selected.deliveryId,(await delivery.scope(id,{...input,includeProject:false})).deliveryId);
 }
 assert.equal(entry.priorLayer.versionId,ref.versionId);
 const before=()=>readLayeredComparison(service,{...ref,...entry.priorLayer});
 assert.equal((await before()).path,'before.svg');
 const beforeResize=(await readPlan()).planDigest;
 await put(3);
 assert.notEqual((await readPlan()).planDigest,beforeResize);
 await assert.rejects(before,/摘要|变化/);
 reviews.push({versionId,at:'2026-12-03',decision:'pass'});await save();
 const putPreview=v=>writeFile(join(folder,'preview.png'),encodeRgbaPng(2,2,Buffer.alloc(16,v)));
 await putPreview(255);
 const ready=await delivery.page(id,pageId);
 assert.equal(ready.status,'confirmed');
 await putPreview(155);
 await assert.rejects(readLayeredComparison(service,{...ref,...ready.priorLayer}),/摘要|变化/);
 page.deletedImageVersionNodes=[ref.nodeId];
 assert.equal((await delivery.page(id,pageId)).priorLayer,undefined);
});


test('弹窗实际触摸状态在程序说明和清单一致，保留单独条件和恢复声明、倒计时与禁用态',async t=>{
 const {read,writtenPages,deliver,root}=await fixture(t);
 const layout=writtenPages[2].description,button=layout.layers[0];
 layout.groups=[{id:'front',name:'弹窗前景'}];
 Object.assign(button,{name:'出拳按钮',groupId:'front'});
 const {interactable,...base}=button;
 layout.layers.push({...base,name:'面纱',groupId:undefined,restorationMember:{key:'__popup_mask__'},x:0,y:0,width:80,height:80,z:2,id:'m'},
  {...base,name:'商店',id:'shop',condition:'需要等级 10',restoreWhen:'购买完成',z:3},
  {...base,id:'pay',name:'购买按钮',interactable:true,presentation:{state:'disabled'},z:4},
  {id:'time',name:'剩余',type:'text',content:'01:20',role:'ordinary',restorationText:{classification:'uncertain'},purpose:'倒计时',z:5,groupId:'front'});
 await deliver(family(state(0),{...state(2),parentId:'p0',relation:'modal_panel',maskMode:'custom'}));
 const controls=(await read('interactions.json')).pages[2].controls;
 assert.equal(controls.find(c=>c.instanceId==='button').enabled,false);
 assert.equal(controls.find(c=>c.instanceId==='shop').restoreWhen,'购买完成');
 assert.equal(controls.find(c=>c.instanceId==='shop').condition,'需要等级 10');
 assert.equal(controls.find(c=>c.instanceId==='pay').enabled,false);
 const guide=await readFile(join(root,'还原说明.md'),'utf8');
 assert.match(guide,/出拳按钮[^#]+遮罩下不可点击/);
 const {programGuide}=await import('../../src/editor/program-guide.js');
 assert.match(programGuide(layout),/出拳按钮[^#]+遮罩下不可点击/);
 assert.match(guide,/购买按钮[^#]+不可点击/);
 assert.ok((await read('data-bindings.json')).bindings.some(b=>b.instanceId==='time'&&b.usage==='countdown'&&b.source==='runtime'));
});

test('交付仅在出现扩展进度或控件状态时声明所需能力，旧版本不会把扇形写回满圈',async()=>{
 const {supportsProject,legacyFeatures}=await import('../../src/editor/project-features.js');
 const {applyProgress}=await import('../../src/editor/progress-fill.js');
 const layer={id:'layer',width:60,height:60};
 assert.equal(deliveryLayout({layers:[layer]}).requiredFeatures,undefined);
 applyProgress(layer,{progress:{value:.25,direction:'clockwise',visibleBBox:null}});
 for(const item of [layer,{id:'selected',presentation:{state:'selected'}}]){
  const {requiredFeatures}=deliveryLayout({layers:[item]});
  assert.equal(supportsProject({requiredFeatures},legacyFeatures),false);
  assert.equal(supportsProject({requiredFeatures}),true);
 }
 assert.throws(()=>deliveryLayout({layers:[{presentation:{state:'not-a-state'}}]}),/状态/);
});

test('同族关系须有执行依据，批外父页采用整图摘要优先于清单摘要，失效范围不能漏读',async t=>{
 const {creativeFamilies}=await import('../../src/editor/delivery-families.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const {randomUUID}=await import('node:crypto');
 const {root,writtenPages}=await fixture(t),dir=join(root,'.creative-batches');
 await mkdir(dir);
 const pages=writtenPages.map(({page,description})=>({...page,source:description.source}));
 const project={id:'x',pages:[]},service={directory:()=>root,editError:msg=>Error(msg)};
 const scope={batchId:randomUUID(),projectId:'x',stage:'observe',items:[{pageId:'p2',source:pages[2].source,
  componentBase:{pageId:'p1',inBatch:false,versionId:'s1',kind:'modal_panel'}}],componentSources:[
   {pageId:'p1',sourceVersionId:'s1',sourceSha256:'src1',sha256:'list'}]};
 const r={scope,hash:digest(scope),cancelled:true,progress:{p2:{state:'waiting',phase:'observe',used:0}}};
 async function run(){
  await writeFile(join(dir,scope.batchId+'.json'),JSON.stringify(r));
  return creativeFamilies(service,project,pages);
 }
 assert.deepEqual(await run(),[]);
 r.cancelled=false;
 assert.deepEqual(await run(),[]);
 r.progress.p2={state:'completed',list:{id:'receipt'}};
 const state=(await run())[0].states[1];
 assert.equal(state.basis,'current');
 assert.deepEqual(state.reference,{versionId:'s1',sha256:'src1'});
 scope.items[0].componentBase.pageId='p0';
 await assert.rejects(run,/冻结范围/);
});

test('首次保存新的图层几何语义前保留原工程快照，重开后能力与旧版隔离',async t=>{
 const {ProjectService}=await import('../../src/editor/project-service.js');
 const {layerFrameFeature,supportsProject,legacyFeatures}=await import('../../src/editor/project-features.js');
 const {root}=await fixture(t),service=new ProjectService(root);
 const project=await service.create({name:'几何兼容',width:1280,height:720}),id=project.id,pageId=project.pages[0].id;
 const dir=service.directory(id),prior=await readFile(join(dir,'project.json'));
 const version=await service.save(id,{qualityGraphs:[{pageId,graph:{nodes:[{requiredFeatures:[layerFrameFeature]}]}}]},project.revision);
 assert.equal(supportsProject(version,legacyFeatures),false);
 assert.deepEqual(await readFile(join(dir,version.layerFeatureBackups[0].file)),prior);
 const reopened=await new ProjectService(root).open(id);
 assert.ok(reopened.requiredFeatures.includes(layerFrameFeature));
 assert.deepEqual(reopened.layerFeatureBackups,version.layerFeatureBackups);
});

test('同一保存版的图版意见与批次摘要去重时保留缺陷和备注，自动修正不清除人工返修',async()=>{
 const {layerReviewHistory,layerDecision}=await import('../../src/editor/layer-review.js');
 const at='2026-10-10T12:00:00Z',brief={versionId:'v',at,decision:'repair',note:'复核弹窗层级'};
 const full={...brief,comment:'遮罩',defects:['mask'],issues:[{id:'a'}]};
 const page={id:'p',imageVersionCanvas:{qualityReviews:[full,{versionId:'v',at:'2026-10-11T12:00:00Z',decision:'corrected'}]}};
 const record={scope:{items:[{pageId:'p'}]},progress:{p:{layerReview:brief,layerReviews:[brief]}}};
 const history=layerReviewHistory(page,[record]);
 assert.equal(history.length,2);
 assert.deepEqual(layerDecision(history,record.progress.p,'v'),full);
});


test('同一控件的禁用状态贯穿底板、可点击文字和程序说明，冲突状态须核对',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 const layout=writtenPages[0].description;
 Object.assign(layout.layers[0],{controlId:'pay',presentation:{state:'disabled'}});
 const text={id:'label',name:'购买',type:'text',controlId:'pay',content:'购买',x:10,y:0,width:2,height:2,
  presentation:{grayscale:.2},visible:true,z:2};
 layout.layers.push(text);
 await deliver();
 const controls=(await read('interactions.json')).pages[0].controls;
 assert.deepEqual(controls.map(c=>[c.enabled,c.state]),[[false,'disabled'],[false,'disabled']]);
 const {programGuide}=await import('../../src/editor/program-guide.js');
 assert.equal(programGuide(writtenPages[0].description).match(/交互 不可点击/g)?.length,2);
 text.presentation.state='selected';
 assert.throws(()=>deliveryLayout(layout),/控件.*矛盾/);
});

test('仅原始锚点与点击范围变化时也交付同族差异，Markdown 可定位含特殊字符的目录',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 writtenPages[1].description.layers[0].trimFrame={x:-1,y:-1,width:3,height:3};
 const m=await deliver(family(state(0),{...state(1),parentId:'p0'}));
 const delta=(await read(m.stateFamilies.path)).families[0].states[1].delta;
 assert.equal(delta.shared.length,0);
 assert.equal(delta.replaced[0].baseLayerId,'button');
 const {programGuide}=await import('../../src/editor/program-guide.js');
 const directory='pages/001-猜拳 #1 (状态) 25%';
 const guide=programGuide(writtenPages[0].description,{...writtenPages[0].page,directory,
  layout:{path:directory+'/layout.json'},adaptation:{path:directory+'/adaptation.json'}});
 const links=[...guide.matchAll(/\]\(([^()\s#]+)\)/g)].map(m=>decodeURIComponent(m[1]));
 assert.deepEqual(links,[directory+'/layout.json',directory+'/adaptation.json']);
 for(const path of links)assert.ok(guide.includes(path),'程序说明中保留可复制的相对路径');
});

test('同图不同清单的历史弹窗依赖保留依据，不得给当前稿生成差异或拦截交互',async t=>{
 const {creativeFamilies}=await import('../../src/editor/delivery-families.js');
 const {writtenPages,deliver,read}=await fixture(t);
 const pages=writtenPages.map(({page,description})=>({...page,source:description.source,componentSource:{listId:'new',listSha256:'new-digest'}}));
 const entry=(i,base)=>({pageId:'p'+i,source:pages[i].source,componentBase:base});
 const record={scope:{batchId:'batch',items:[entry(0),entry(1,{pageId:'p0',kind:'modal_panel'})]},
  progress:{p1:{state:'completed',list:{id:'old',listSha256:'old-digest'}}}};
 const shares=await creativeFamilies(null,{id:'project',pages},pages,[record]);
 const edge=shares[0].states.find(x=>x.itemId==='p1');
 assert.equal(edge.basis,'historical');
 assert.ok(edge.evidence.length);
 const m=await deliver(shares);
 const child=(await read(m.stateFamilies.path)).families[0].states.find(s=>s.itemId==='p1');
 assert.equal(child.delta,null);
 assert.equal((await read('interactions.json')).pages[1].popup,undefined);
});


test('跨页不同图层编号的同族六个重复实例按位置身份核对，单个状态变化只替换一项',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 for(const [i,{description}] of writtenPages.slice(0,2).entries()){
  const [base]=description.layers;
  description.layers=Array.from({length:6},(_,n)=>({...base,id:i+'-'+n,x:10*n,z:n,
   restorationMember:{key:'bet',...(n?{instance:n}:{})},visible:!i||n!==3}));
 }
 await deliver(family(state(0),{...state(1),parentId:'p0',relation:'same_family_variant'}));
 const {delta}= (await read('state-families.json')).families[0].states[1];
 assert.equal(delta.shared.length,5);
 assert.deepEqual(delta.replaced,[{baseLayerId:'0-3',layerId:'1-3'}]);
 assert.deepEqual(delta.hidden,['1-3']);
 assert.deepEqual([delta.removed,delta.added],[[],[]]);
});

test('清单更改灰度保留交互和状态，撤销精确还原，主动解绑只作用于目标实例',async()=>{
 const {changePresentation}=await import('../../src/editor/instance-presentation.js');
 const {inversePresentation}=await import('../../public/editor/instance-presentation.js');
 const original={placementId:'tag',controlId:'tab',presentation:{state:'selected'},interactable:false,
  condition:'选中',actionHint:'切换到副页',restoreWhen:'离开时恢复'};
 const input={rows:[{id:'C01',name:'页签'}],ordinaryTexts:[],observations:[{componentId:'C01',referenceBBox:[0,0,10,10],instanceDetails:[original]}]};
 const change={componentId:'C01',instance:0,presentation:{grayscale:1}};
 const inverse=inversePresentation(input,[change]);
 const apply=(a,b)=>changePresentation(a,JSON.parse(JSON.stringify(b)),message=>Error(message));
 const next=apply(input,[change]),detail=a=>a.observations[0].instanceDetails[0];
 assert.deepEqual(detail(next),{...original,presentation:{state:'selected',grayscale:1}});
 assert.deepEqual(detail(apply(next,inverse)),original);
 const unlinked=detail(apply(input,[{...change,replaceState:true,interactable:null}]));
 assert.equal(unlinked.controlId,undefined);
 assert.equal(unlinked.actionHint,undefined);
});

test('普通文字增量合并互补的灰度与业务状态，冲突值仍须核对',async()=>{
 const {mergeObservedTexts}=await import('../../src/editor/canvas-recognition.js');
 const row={content:'页签',referenceBBox:[0,0,10,10]};
 const merge=(a,b)=>mergeObservedTexts({editError:Error},[{...row,presentation:a}],[{...row,presentation:b}])[0].presentation;
 assert.deepEqual(merge({state:'selected'},{grayscale:1}),{state:'selected',grayscale:1});
 assert.deepEqual(merge({grayscale:1},{state:'disabled'}),{state:'disabled',grayscale:1});
 assert.throws(()=>merge({grayscale:1},{grayscale:0}),/冲突/);
 assert.throws(()=>merge({state:'normal'},{state:'disabled'}),/冲突/);
});

test('选中页签禁止重复点击，外观和点击行为分别交付',async t=>{
 const {writtenPages,deliver,read}=await fixture(t);
 const layout=writtenPages[0].description;
 Object.assign(layout.layers[0],{name:'选中页签',controlId:'tab',interactable:false,presentation:{state:'selected'}});
 await deliver();
 const tab=(await read('interactions.json')).pages[0].controls.find(c=>c.controlId==='tab');
 assert.equal(tab.state,'selected');
 assert.equal(tab.enabled,false);
});

test('原实例增量识别分别保留业务状态和灰度，非法值不能被已有数据掩盖',async()=>{
 const {reconcilePlacements,stateIssue}=await import('../../src/editor/instance-presentation.js');
 const rows=[{id:'C01',englishName:'buy'}],observation=presentation=>({componentId:'C01',referenceBBox:[0,0,10,10],
  instanceDetails:[{placementId:'buy',presentation}]});
 const previous={rows,observations:[observation({state:'disabled',grayscale:1})]};
 const merge=change=>reconcilePlacements([observation(change)],rows,previous)[0].instanceDetails[0];
 assert.deepEqual(merge({grayscale:0}).presentation,{state:'disabled',grayscale:0});
 assert.deepEqual(merge({state:'normal'}).presentation,{state:'normal',grayscale:1});
 for(const value of [null,[],{},false,{state:'invalid'}])assert.ok(stateIssue(merge(value)));
});

test('仅更新清单灰度时保留原禁用状态，拒绝无效表现',async()=>{
 const {changePresentation}=await import('../../src/editor/instance-presentation.js');
 const original={observations:[{componentId:'C01',instanceDetails:[{placementId:'locked',presentation:{state:'disabled',grayscale:1}}]}]};
 const update=presentation=>changePresentation(original,[{componentId:'C01',instance:0,presentation}],message=>new Error(message));
 assert.deepEqual(update({grayscale:0}).observations[0].instanceDetails[0].presentation,{state:'disabled',grayscale:0});
 assert.equal(original.observations[0].instanceDetails[0].presentation.grayscale,1);
 for(const value of [null,[],{},false,{state:'invalid'},{grayscale:2}])assert.throws(()=>update(value),/灰度|状态/);
});

test('首次写入环形清单观察时声明能力，覆盖主项、重复实例和已确认同族',async()=>{
 const {addedLayerFeatures,layerFrameFeature}=await import('../../src/editor/project-features.js');
 const ring={progress:{direction:'counterclockwise',value:.75,startAngle:45,visibleBBox:null}};
 for(const list of [{observations:[ring]},{observations:[{instanceDetails:[ring]}]},{seriesReview:[ring]},{seriesReview:[{instanceDetails:[ring]}]}]){
  assert.deepEqual(addedLayerFeatures({pages:[],canvasComponentLists:[list]}),[layerFrameFeature]);
 }
 assert.deepEqual(addedLayerFeatures({pages:[],canvasComponentLists:[{observations:[{progress:{direction:'left-to-right'}}]}]}),[]);
});


test('程序还原说明覆盖原始锚框、关联控件、画幅补偿及扇形实测范围',async t=>{
 const {root,deliver}=await fixture(t),m=await deliver();
 const guide=await readFile(join(root,m.guide),'utf8');
 for(const term of ['trimFrame','anchorInstanceId','offsets','fitWidth','fullFrame','sector','startAngle'])assert.ok(guide.includes(term),term);
});

test('同一红色按钮只导出一份最大设计贴图，图层分别保留位置、大小和进度裁切',async()=>{
 const {programTextureSizes}=await import('../../src/editor/delivery-resources.js');
 const {exportDesignComponents}=await import('../../src/editor/page-export.js');
 const {pngSize}=await import('../../src/editor/png.js');
 const bytes=encodeRgbaPng(200,80,Buffer.alloc(200*80*4,255)),path='assets/btn_red.png';
 const a={versionId:'v',componentId:'red',width:200,height:80,path,sha256:createHash('sha256').update(bytes).digest('hex')};
 const first={id:'big',versionId:'v',type:'image',x:6,y:4,width:160.86,height:73.31};
 const second={...first,id:'small',x:25,y:14,width:158.54,height:66.72,clip:{x:0,y:0,width:41,height:27}};
 const sizes=programTextureSizes([{assets:[a],layout:{layers:[first,second]}}]);
 const render=layers=>{
  const files=new Map([[path,bytes]]);
  const result=exportDesignComponents(layers,[a],files,false,sizes);
  assert.deepEqual(result.layers.map(({asset,...l})=>l),layers);
  assert.deepEqual(result.layers.map(l=>l.asset),layers.map(()=>path));
  assert.deepEqual(pngSize(files.get(path)),{width:161,height:73});
  assert.equal(files.size,1);
  assert.equal(result.assets.length,1);
  return result.assets[0].sha256;
 };
 assert.equal(render([second,first]),render([second]));
});

test('跨页最大设计规格只合并相同原件，同名异图、不同组件和不同填满裁切保留各自内容',async()=>{
 const {programTextureSizes}=await import('../../src/editor/delivery-resources.js');
 const {exportDesignComponents}=await import('../../src/editor/page-export.js');
 const path='assets/btn_red.png',bytes=encodeRgbaPng(60,60,Buffer.alloc(60*60*4,123));
 const page=(width,height,asset={},imageFit)=>({assets:[{path,versionId:'v',componentId:'red',sha256:'a'.repeat(64),...asset}],
  layout:{layers:[{id:'i',versionId:'v',type:'image',width,height,imageFit}]}});
 const pages=[page(22,24),page(15,32),page(53,53,{sha256:'b'.repeat(64)}),page(51,54,{componentId:'other'}),page(30,15,{},'cover'),page(19,45,{},'cover')];
 const sizes=programTextureSizes(pages);
 const dims=pages.map(p=>{
  const {assets:[a]}=exportDesignComponents(p.layout.layers,p.assets,new Map([[path,bytes]]),false,sizes);
  return [a.width,a.height];
 });
 assert.deepEqual(dims,[[22,32],[22,32],[53,53],[51,54],[30,15],[19,45]]);
});

test('同规格共享后只保留实际使用的目录和更新后的 JSON 摘要',async t=>{
 const {root,writtenPages,deliver}=await fixture(t);
 for(const w of writtenPages.slice(0,2)){
  const sub='assets/2x2',folder=join(root,w.page.directory);
  await mkdir(join(folder,sub));
  const path=sub+'/rps_paper.png',prev=w.description.assets[0].path;
  await rename(join(folder,prev),join(folder,path));
  w.description.assets[0].path=w.description.layers[0].asset=path;
  w.files[0].path=w.page.directory+'/'+path;
 }
 const m=await deliver();
 for(const page of m.pages.slice(0,2)){
  assert.ok(!(await readdir(join(root,page.directory))).includes('assets'));
  for(const item of [page.layout,page.adaptation]){
   const bytes=await readFile(join(root,item.path));
   assert.equal(item.sha256,createHash('sha256').update(bytes).digest('hex'));
   assert.deepEqual(m.files.filter(f=>f.path===item.path),[item]);
  }
 }
});


test('单页同一原件的两个版本共用一份贴图，各实例仍按原版本追溯',async t=>{
 const {root,writtenPages,deliver,read}=await fixture(t),w=writtenPages[2],d=w.description;
 const copy={...d.assets[0],path:'assets/2x2/rps_paper.png',versionId:'v3'};
 d.assets.push(copy);
 d.layers.push({...d.layers[0],id:'other',versionId:copy.versionId,asset:copy.path,width:1,height:1});
 const path=w.page.directory+'/'+copy.path;
 await mkdir(join(root,w.page.directory,'assets/2x2'));
 await writeFile(join(root,path),await readFile(join(root,w.files[0].path)));
 w.files.push({...w.files[0],path});
 const m=await deliver(),layout=await read(m.pages[2].layout.path);
 assert.deepEqual(layout.layers.map(l=>l.versionId),['v2','v3']);
 assert.deepEqual(layout.layers.map(l=>l.asset),['assets/rps_paper.png','assets/rps_paper.png']);
 assert.deepEqual(await readdir(join(root,w.page.directory,'assets')),['rps_paper.png']);
 const entry=(await read('resource-index.json')).resources.find(x=>!x.shared);
 assert.deepEqual(entry.instances.map(i=>i.versionId),['v2','v3']);
 assert.equal(m.files.some(f=>f.path===path),false);
});

test('登记遮罩上方再叠全屏蒙层时标记层序待核，局部头像遮罩保持独立',async()=>{
 const {deliveryPageData}=await import('../../src/editor/delivery-integration.js');
 const box={x:0,y:0,width:100,height:100,type:'image'};
 const layers=[{...box,id:'back',name:'底页',z:0},
  {...box,id:'mask',name:'背景',z:1,restorationMember:{key:'__popup_mask__'}},
  {...box,id:'claim',name:'领取按钮',interactable:true,z:2,width:8,height:8},
  {...box,id:'veil',name:'全屏蒙层',z:3},
  {...box,id:'top',name:'领取说明',type:'text',z:4}];
 const view=()=>deliveryPageData({description:{...box,layers},page:{itemId:'p',popupEvidence:{maskMode:'custom'}}}).view;
 assert.equal(view().popup.mode,'verify');
 assert.ok(view().popup.issues.some(i=>i.includes('多层遮罩')));
 assert.equal(view().controls.find(x=>x.instanceId==='claim').enabled,false);
 Object.assign(layers[3],{name:'头像蒙层',width:15,height:15});
 assert.equal(view().popup.mode,'live-underlay');
 assert.equal(view().controls.find(x=>x.instanceId==='claim').enabled,true);
});

test('同名默认贴图移到共享目录后，仅本页使用的另一张图回到本页 assets 根目录',async t=>{
 const {root,writtenPages,deliver,read}=await fixture(t),w=writtenPages[0],d=w.description;
 const path='assets/3x3/rps_paper.png',bytes=encodeRgbaPng(3,3,Buffer.alloc(36,150));
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const copy={...d.assets[0],path,versionId:'different',sha256,width:3,height:3};
 d.assets.push(copy);
 d.layers.push({...d.layers[0],id:'second',versionId:copy.versionId,asset:path,width:3,height:3});
 const directory=join(root,w.page.directory);
 await mkdir(join(directory,'assets/3x3'));
 await writeFile(join(directory,path),bytes);
 w.files.push({path:w.page.directory+'/'+path,sha256,bytes:bytes.length});
 const m=await deliver(),layout=await read(m.pages[0].layout.path);
 assert.deepEqual(layout.layers.map(l=>l.asset),['../../shared/rps_paper.png','assets/rps_paper.png']);
 assert.deepEqual(await readdir(join(directory,'assets')),['rps_paper.png']);
 assert.deepEqual(await readFile(join(directory,'assets/rps_paper.png')),bytes);
 assert.equal(m.files.find(f=>f.path===w.page.directory+'/assets/rps_paper.png').sha256,sha256);
 assert.equal((await read(w.page.adaptation.path)).assignments[1].asset,'assets/rps_paper.png');
});

test('旧稿的倒计时保留单位、标签和全角分隔符，人工固定文案优先',async()=>{
 const {deliveryBinding}=await import('../../src/editor/delivery-integration.js');
 for(const content of ['剩余01:20','剩余 2 分 10 秒','10秒','00：45','1:00:01','１０秒']){
  const layer={name:'剩余时间',purpose:'倒计时',content,role:'ordinary',type:'text'};
  assert.equal(deliveryBinding(layer).source,'runtime',content);
  assert.equal(deliveryBinding(layer).usage,'countdown');
  assert.equal(deliveryBinding({...layer,manualTextRole:true}).source,'copy');
  assert.equal(deliveryBinding({...layer,restorationText:{classification:'fixed'}}).source,'copy');
 }
});

test('程序包根清单直接从包根加载，页内弹窗和三幅适配使用所在页面的相对路径',async t=>{
 const {deliver,writtenPages,read,root}=await fixture(t);
 for(const w of writtenPages)w.description.layers[0].name='奖励图标';
 const m=await deliver();
 const {bindings}=await read('data-bindings.json'),{pages}=await read('interactions.json');
 for(const [i,page] of m.pages.entries()){
  const binding=bindings.find(b=>b.pageId===page.itemId),control=pages[i].controls[0];
  const expected=i===2?page.directory+'/assets/rps_paper.png':'shared/rps_paper.png';
  for(const file of [binding.asset,binding.example,control.asset]){
   assert.equal(file,expected);
   await access(join(root,file));
  }
  assert.equal((await read(page.adaptation.path)).assignments[0].asset,i===2?'assets/rps_paper.png':'../../shared/rps_paper.png');
 }
});

test('同一个界面的所有状态共用界面目录，跨界面复用才写入 shared',async t=>{
 const {root,writtenPages,read,deliver}=await fixture(t);
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=writtenPages.map(w=>w.page),folders=interfaceFolders(pages,[]);
 assert.deepEqual(pages.map(p=>folders.get(p.itemId)),['猜拳','猜拳','猜拳']);
 for(const w of writtenPages){
  const dst='pages/猜拳/'+w.page.directory.slice(6);
  await mkdir(join(root,'pages/猜拳'),{recursive:true});
  await rename(join(root,w.page.directory),join(root,dst));
  w.files[0].path=dst+'/'+w.description.assets[0].path;
  w.page.directory=dst;
 }
 const m=await deliver(),layouts=await Promise.all(m.pages.map(p=>read(p.layout.path)));
 assert.deepEqual(layouts.map(l=>l.layers[0].asset),['../assets/rps_paper.png','../assets/rps_paper.png','../assets/2x2/rps_paper.png']);
 const index=await read('resource-index.json');
 assert.equal(index.resources.length,2);
 for(const r of index.resources){
  assert.equal(r.shared,false);
  assert.ok(r.path.startsWith('pages/猜拳/assets/'));
  await access(join(root,r.path));
 }
 for(const page of m.pages)assert.ok(!(await readdir(join(root,page.directory))).includes('assets'));
 await assert.rejects(access(join(root,'shared')));
});

test('组名区分数字前缀、借用底图和同一界面的业务状态，官职已领取排在前面仍归官职',async()=>{
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=['9-官职-已领取','9-官职','12-庆典馈赠','12-猜拳','12-猜拳1','12-猜拳4','14-获得英雄3','15-获得道具','14-获得英雄','23-战斗','24-战斗胜利'].map((name,i)=>({name,itemId:String(i)}));
 const shares=[{states:[{itemId:'7'},{itemId:'6',parentId:'7',relation:'floating_reward_overlay'}]},
 {states:[{itemId:'9'},{itemId:'10',parentId:'9',relation:'floating_reward_overlay'}]}];
 const results=interfaceFolders(pages,shares);
 assert.deepEqual(pages.map(p=>results.get(p.itemId)),['官职','官职',undefined,'猜拳','猜拳','猜拳','获得英雄',undefined,'获得英雄',undefined,undefined]);
});


test('跨界面共用贴图记录实际界面与使用状态，同一状态下重复实例不重复计页',async t=>{
 const {root,writtenPages,deliver,read}=await fixture(t);
 const w=writtenPages[0];
 w.description.layers.push({...w.description.layers[0],id:'second',x:32});
 for(const [i,page] of writtenPages.entries()){
  const parent=i?'官职':'猜拳',name=['猜拳','官职','官职-已领取'][i],dir='pages/'+parent+'/00'+i+'-'+name;
  await mkdir(join(root,'pages',parent),{recursive:true});
  await rename(join(root,page.page.directory),join(root,dir));
  page.page.directory=dir;page.page.name=name;
  page.files[0].path=dir+'/'+page.description.assets[0].path;
 }
 const m=await deliver(),{resources}=await read('resource-index.json');
 const shared=resources.find(r=>r.shared);
 assert.equal(shared.path,'shared/rps_paper.png');
 assert.deepEqual(shared.usage,[{directory:'pages/猜拳',pages:['猜拳']},{directory:'pages/官职',pages:['官职']}]);
 assert.equal(resources.find(r=>!r.shared).path,'pages/官职/assets/rps_paper.png');
 assert.equal((await read(m.pages[0].layout.path)).layers[0].asset,'../../../shared/rps_paper.png');
 const report=await readFile(join(root,'交付核验.html'),'utf8');
 assert.match(report,/跨界面共用 · 2 个界面/);
 assert.match(report,/本界面使用 · 官职-已领取/);
});

test('高清原件在每个界面内按原件摘要复用，版本改变、跨界面与不符原件分开处理',async t=>{
 const {interfaceOriginals,deliveryNames}=await import('../../src/editor/delivery-resources.js');
 const {root}=await fixture(t);
 for(const kind of ['assets','originals']){
  const repo=interfaceOriginals(root,deliveryNames(),kind);
  const bytes=Buffer.from('original'),other=Buffer.from('different');
  const data=bytes=>({componentId:'c',englishName:'btn',width:2,height:2,sha256:createHash('sha256').update(bytes).digest('hex')});
  const path=await repo.store('官职',data(bytes),bytes);
  assert.equal(path,'../'+kind+'/btn.png');
  assert.equal(await repo.store('官职',{...data(bytes),versionId:'b'},bytes),path);
  assert.equal(await repo.store('猜拳',data(bytes),bytes),path);
  assert.notEqual(await repo.store('官职',data(other),other),path);
  await assert.rejects(repo.store('官职',data(other),bytes),/摘要/);
  assert.equal(repo.files.length,3);
  for(const info of repo.files)assert.equal(createHash('sha256').update(await readFile(join(root,info.path))).digest('hex'),info.sha256);
 }
});

test('无界面根页时保留不同业务目录，有同族依据才合并公共前缀',async()=>{
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=['ui_login','ui_settings','活动-春节','活动-国庆','19-英雄详情-装备','19-英雄详情-属性1','19-英雄详情-战力提升','猜拳1','猜拳2'].map((name,i)=>({name,itemId:String(i)}));
 const shares=[{states:[{itemId:'5',parentId:'4',relation:'same_family_variant',basis:'current'}]}];
 const folders=interfaceFolders(pages,shares);
 assert.deepEqual(pages.map(p=>folders.get(p.itemId)),[undefined,undefined,undefined,undefined,'英雄详情','英雄详情','英雄详情','猜拳','猜拳']);
});

test('界面组名适用于 Windows，路径符和同名组都不能串用目录',async()=>{
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=['2-CON','2-CON1','8-官职','8-官职1','9-官职','9-官职2','11-../../图','11-../../图2'].map((name,i)=>({name,itemId:String(i)}));
 const folders=interfaceFolders(pages,[]);
 assert.equal(folders.get('0'),'_CON');
 assert.notEqual(folders.get('2'),folders.get('4'));
 assert.ok(folders.get('6')&&!folders.get('6').includes('/'));
});

test('独立页和同名状态组有不同的物理目录，Windows 大小写冲突也不串用',async()=>{
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=['官职','1-001-官职','1-001-官职1','Shop','3-004-shop','3-004-shop1'].map((name,i)=>({name,itemId:String(i)}));
 const folders=interfaceFolders(pages,[]);
 assert.equal(folders.get('1'),'001-官职_2');
 assert.equal(folders.get('2'),folders.get('1'));
 assert.equal(folders.get('4'),'004-shop_2');
});

test('同族依赖沿多级状态回到根，登录的数字状态不会把其他界面并入通用前缀',async()=>{
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=['12-猜拳','12-猜拳下注','12-猜拳下注确认','ui_login','ui_login1','ui_settings','12-活动-春节','12-活动-春节1','12-活动-国庆'].map((name,i)=>({name,itemId:String(i)}));
 const states=[1,2,4,7].map(i=>({itemId:String(i),parentId:String(i-1),relation:'same_family_variant',basis:'current'}));
 for(const links of [states,[...states].reverse()]){
  const folders=interfaceFolders(pages,[{states:links}]);
  assert.deepEqual(pages.map(p=>folders.get(p.itemId)),['猜拳','猜拳','猜拳','ui_login','ui_login',undefined,'活动-春节','活动-春节',undefined]);
 }
});

test('多段名称只采纳两个状态的最长完整共同名称，隔离同业务下的其他界面',async()=>{
 const {interfaceFolders}=await import('../../src/editor/delivery-resources.js');
 const pages=['ui_login_ready','ui_login_error','ui_login','ui_settings','12-活动-春节-已领取','12-活动-春节-未领取','12-活动-国庆'].map((name,i)=>({name,itemId:String(i)}));
 const states=[1,5].map(i=>({itemId:String(i),parentId:String(i-1),relation:'same_family_variant',basis:'current'}));
 const folders=interfaceFolders(pages,[{states}]);
 assert.deepEqual(pages.map(p=>folders.get(p.itemId)),['ui_login','ui_login','ui_login',undefined,'活动-春节','活动-春节',undefined]);
});
