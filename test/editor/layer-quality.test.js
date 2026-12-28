import test from 'node:test';
import assert from 'node:assert/strict';
import {auditLayers,inspectReuse,bindVariant} from '../../src/editor/layer-quality.js';
import {encodeRgbaPng,samplePng,pngSize} from '../../src/editor/png.js';

test('清单重复角标逐格检查，漏件和重复项不互相抵消，保留人工缺省',async()=>{
 const badge=box('奖励角标',15,15,12,12);
 const f=fixture([badge,{...badge,id:'重复'}],{list:{observations:[{row:{name:'奖励角标'},componentId:'C01',referenceBBox:[15,15,27,27],repeatBoxes:[[65,15,77,27]]}]}});
 const r=await auditLayers(f);
 assert.equal(r.summary.groups[0].slots.length,2);
 assert.deepEqual(r.summary.groups[0].slots.map(s=>s.instances.length),[2,0]);
 assert.equal(r.issues.filter(i=>i.kind==='instance').length,2);
 assert.deepEqual(r.changes,[]);
});
test('仅有名称相似、不在同一格的光圈进入复核，状态绑定保留',async()=>{
 const f=fixture([box('头像',10,10,50,50),box('头像选中光圈',180,100,50,50,1)]);
 const r=await auditLayers(f);
 assert.ok(r.issues.some(i=>i.kind==='state'));
 assert.deepEqual(r.changes,[]);
});
const box=(name,x,y,width,height,z=0)=>({id:name+z,type:'image',name,x,y,width,height,z,versionId:name,componentId:name});
const caption=(name,x,y,z)=>({...box(name,x,y,35,19,z),type:'text',content:name,style:{fontSize:15}});
function fixture(layers,extras={}){
 const layout={width:400,height:240,layers,groups:[]};
 const assets=layers.filter(l=>l.type==='image').map(({versionId,componentId})=>({versionId,componentId,sha256:versionId}));
 const png=encodeRgbaPng(320,32,Buffer.alloc(320*32*4,255));
 return {snapshot:{layout,assets},source:{width:400,height:240},bytes:async()=>png,...extras};
}
test('空进度也按槽内沿做满条，独立保存方向和数值，原始布局不变',async()=>{
 const bar={...box('经验填充',40,30,170,17),progress:{direction:'right-to-left',value:0},clip:{x:170,y:0,width:0,height:17}};
 const f=fixture([box('经验底槽',10,22,250,30),bar],{list:{observations:[{row:{name:bar.name},referenceBBox:[15,28,255,46],fill:{track:'xp',ends:'圆角',texture:'渐变'}}]}});
 const q=await auditLayers(f),fixed=q.snapshot.layout.layers[1];
 assert.equal(fixed.width,240);assert.equal(fixed.height,18);assert.equal(fixed.clip.width,0);assert.equal(fixed.clip.x,240);
 assert.equal(bar.width,170);assert.equal(q.generated.size,1);
 const raster=pngSize([...q.generated.values()][0]);assert.equal(raster.width,320);assert.equal(raster.height,24);
 assert.deepEqual(q.probes[0].samples.map(x=>x.width),[0,0,120,240]);
 assert.equal((await auditLayers({...f,snapshot:q.snapshot,bytes:async()=>[...q.generated.values()][0]})).changes.length,0);
});
test('带透明留白的满条裁切框按画布绝对位置核对，已对齐时不另存',async()=>{
 const pixels=Buffer.alloc(320*32*4);
 for(let y=6;y<26;y++)pixels.fill(255,(320*y+30)*4,(320*y+290)*4);
 const bar={...box('经验填充',10,22,320,32),progress:{direction:'right-to-left',value:.5},clip:{x:160,y:6,width:130,height:20}};
 const f=fixture([box('经验底槽',10,20,320,40),bar],{bytes:()=>encodeRgbaPng(320,32,pixels),
  list:{observations:[{row:{name:bar.name},referenceBBox:[40,28,300,48],fill:{track:'xp',ends:'圆角',texture:'渐变'}}]}});
 assert.equal((await auditLayers(f)).changes.length,0);
 bar.clip.x=30;
 assert.equal((await auditLayers(f)).changes.length,1);
});
test('仅改匹配圆框的遮罩实例，保留锁、方形格和原图',async()=>{
 const f=fixture([box('头像',20,20,60,60),box('未解锁遮罩',25,25,50,50,1),box('头像金圆框',20,20,60,60,2),box('锁',35,35,20,20,3),box('未解锁遮罩',200,20,50,50,4)]);
 const q=await auditLayers(f),l=q.snapshot.layout.layers;
 assert.equal(q.changes.length,1);assert.notEqual(l[1].versionId,l[4].versionId);
 const pixels=samplePng([...q.generated.values()][0],50,50);
 assert.equal(pixels[3],0);assert.equal(pixels[4*(25*50+25)+3],255);
 assert.deepEqual(l[3],f.snapshot.layout.layers[3]);
});
test('弹窗仅处理冲突底字，保留前景与锁定项',async()=>{
 const f=fixture([{...caption('第2关',20,30,0),groupId:'base',restorationText:{classification:'variable'}},{...caption('第3关',80,30,1),locked:true},box('全屏遮罩',0,0,400,240,2),caption('碎片',20,21,3),caption('碎片',80,21,4)]);
 const q=await auditLayers(f);
 assert.equal(q.changes.length,1);assert.equal(q.snapshot.layout.layers[0].visible,false);
 assert.notEqual(q.snapshot.layout.layers[1].visible,false);
 assert.equal(q.snapshot.layout.layers[3].content,'碎片');
});
test('同一素材跨页异名提示变体，不替换已绑定实例',()=>{
 const rows=['铁甲将头像','女将头像'].map(name=>({name,refs:[{sha256:'same',id:name,name}],issues:[]}));
 inspectReuse(rows);assert.ok(rows.every(r=>r.issues.some(i=>i.kind==='identity')));
});
test('人工布局、已锁定和历史替换件不自动更改',async()=>{
 const f=fixture([box('头像',20,20,60,60),box('未解锁遮罩',25,25,50,50,1),box('头像圆框',20,20,60,60,2)]);
 f.snapshot.assets[1].origin='manual-revision';assert.equal((await auditLayers(f)).changes.length,0);
 delete f.snapshot.assets[1].origin;f.snapshot.automaticLayout={instances:structuredClone(f.snapshot.layout.layers)};f.snapshot.automaticLayout.instances[1].x-=5;
 assert.equal((await auditLayers(f)).changes.length,0);
});


test('按同版同槽继承内沿，目标页 74.4% 独立裁切，同图异槽隔离',async()=>{
 const {indexTracks}=await import('../../src/editor/layer-quality.js');
 const bar={...box('等级填充',40,30,170,17),progress:{direction:'left-to-right',value:0}};
 const f=fixture([box('等级底槽',10,22,250,30),bar],{list:{observations:[{row:{name:bar.name},referenceBBox:[15,28,255,46],fill:{track:'xp',ends:'圆角',texture:'渐变'}}]}});
 const tracks=indexTracks([f]);
 const child=fixture([box('等级底槽',10,22,250,30),{...bar,progress:{...bar.progress,value:.744}}],{tracks});
 const q=await auditLayers(child);
 assert.equal(q.snapshot.layout.layers[1].clip.width,240*.744);
 assert.equal(q.probes[0].basis,'同版同槽');
 child.snapshot.layout.layers[0].width=275;
 assert.equal((await auditLayers(child)).changes.length,0);
});
test('同组格子只有采用整图确实存在同一字形才补齐，保留条件空格和人工删除',async()=>{
 const layers=[];
 for(let i=0;i<4;i++){
  layers.push(box('装备框 · '+(i+1),i*86,40,80,80,i),box('头盔',i*86+5,45,70,70,5+i));
  if(i<2)layers.push({...caption('1阶',i*86+42,42,12+i),style:{color:'#ffde51',fontSize:15}});
 }
 const pixels=Buffer.alloc(400*240*4);
 for(let i=0;i<3;i++)for(let y=45;y<57;y++)for(const x of [50,51,64,65,69])pixels.set([255,222,81,255],4*(y*400+x+i*86));
 const f=fixture(layers,{readSource:()=>encodeRgbaPng(400,240,pixels)});
 const result=await auditLayers(f);
 assert.equal(result.changes.length,1);assert.equal(result.snapshot.layout.layers.at(-1).x,214);
 assert.equal(result.snapshot.layout.layers.at(-1).content,'1阶');
 f.snapshot.automaticLayout={layers:[...layers,caption('1阶',214,42,14)]};
 assert.deepEqual((await auditLayers(f)).changes,[]);
});
test('遮罩下数字与动态配置值不因文字交叠自动隐藏或申请美术返修',async()=>{
 const f=fixture([{...caption('50000',20,30,0),groupId:'bg'},box('全屏遮罩',0,0,400,240,2),caption('领奖',20,21,3)],
  {corrections:[{id:'money',kind:'number',expected:'50000'}]});
 const r=await auditLayers(f);
 assert.deepEqual(r.changes,[]);assert.deepEqual(r.issues,[]);
 assert.equal(r.summary.config[0].matches.length,1);
});
test('历史确认与待复核实例分别处理，身份不同不按名称派生替代头像',async()=>{
 const a=box('将领头像',20,20,60,60),b={...box('未解锁 · 将领头像',140,20,60,60,2),versionId:a.versionId};
 const f=fixture([a,b],{list:{observations:[{row:{name:a.name},componentId:'C01',referenceBBox:[20,20,80,80]}]}});
 const r=await auditLayers(f);assert.ok(r.issues.some(x=>x.kind==='identity'&&x.id===b.id));assert.deepEqual(r.changes,[]);
});

test('同页变体替换只对目标实例生效，来源版本和摘要必须与预览一致',async()=>{
 const a=box('甲头像',20,20,60,60),b={...box('未解锁 · 甲头像',140,20,60,60,2),versionId:a.versionId,componentId:a.componentId};
 const c=box('乙头像',220,20,60,60,3);
 const f=fixture([a,b,c],{list:{observations:[{row:{name:a.name},componentId:'C01',referenceBBox:[20,20,80,80]}]}});
 const r=await auditLayers(f),issue=r.issues.find(x=>x.kind==='identity'&&x.id===b.id);
 const choice=issue.choices[0];
 assert.equal(bindVariant(r.snapshot,issue,{...choice,sha256:'过期'}),undefined);
 assert.ok(bindVariant(r.snapshot,issue,choice));
 const [first,second]=r.snapshot.layout.layers;
 assert.deepEqual(first,a);assert.equal(second.versionId,c.versionId);assert.equal(second.x,b.x);
});
test('自动修正仅使用已核实的唯一值，保留用户新值与推断意见',async()=>{
 const corrections=[{id:'power',kind:'number',target:'战力',actual:'277483',expected:'377483',route:'layers',basis:'source'}];
 const f=fixture([caption('战力：277483',10,10,0),caption('战力：1234',60,10,1)],{corrections});
 const r=await auditLayers(f);
 assert.equal(r.snapshot.layout.layers[0].content,'战力：377483');assert.equal(r.snapshot.layout.layers[1].content,'战力：1234');
 corrections[0].basis='inferred';
 assert.deepEqual((await auditLayers(f)).changes,[]);
});
