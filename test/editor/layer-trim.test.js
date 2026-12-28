import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {auditLayers,bindVariant} from '../../src/editor/layer-quality.js';
import {encodeRgbaPng,samplePng,pngSize,componentPng} from '../../src/editor/png.js';
import {exportDesignComponents} from '../../src/editor/page-export.js';

function fixture(name='公告金角底板',effect=false){
 const w=200,h=120,pixels=Buffer.alloc(w*h*4);
 const pixel=(x,y,a)=>pixels.set([200,110,33,a],(y*w+x)*4);
 for(let y=40;y<75;y++)for(let x=15;x<172;x++)pixel(x,y,255);
 pixel(85,39,15);pixel(85,38,2);pixel(90,5,1);pixel(40,118,3);
 if(effect)for(let y=18;y<40;y++)pixel(100,y,2);
 const png=encodeRgbaPng(w,h,pixels);
 const layer={id:'image1',name,type:'image',x:13.25,y:25.75,width:100,height:90,versionId:'v1',componentId:'c1',z:0};
 const asset={versionId:'v1',componentId:'c1',width:w,height:h,sha256:createHash('sha256').update(png).digest('hex')};
 const snapshot={layout:{layers:[layer],width:400,height:240},assets:[asset]};
 return {layer,asset,snapshot,png,pixels,bytes:()=>png,trimEdges:true};
}
test('历史已采用页只派生裁边候选，逐像素保留色值、位置和非等比缩放，重复检查无变化',async()=>{
 const f=fixture(),initial=structuredClone(f.snapshot);
 const q=await auditLayers({...f,protectedPage:true,edgeOnly:true});
 assert.deepEqual(q.changes.map(c=>c.kind),['trim']);
 const [layer]=q.snapshot.layout.layers,[a]=q.snapshot.assets,b=q.generated.get(a.sha256);
 assert.equal(a.derivedFrom,'v1');assert.deepEqual(f.snapshot,initial);
 const {left,top}=a.edgeCrop;
 assert.equal(left,15);assert.ok(top>=35&&top<=38);
 assert.equal(layer.x,13.25+left*.5);assert.equal(layer.y,25.75+top*.75);
 assert.equal(layer.width,a.width*.5);assert.equal(layer.height,a.height*.75);
 const actual=samplePng(b,a.width,a.height);
 for(let y=0;y<a.height;y++){
  const start=((y+top)*200+left)*4;
  assert.ok(actual.subarray(y*a.width*4,(y+1)*a.width*4).equals(f.pixels.subarray(start,start+a.width*4)));
 }
 assert.ok(q.changes[0].verified);
 const again=await auditLayers({...f,snapshot:q.snapshot,bytes:()=>b});
 assert.deepEqual(again.changes,[]);
 const files=new Map([['assets/test.png',b]]);
 const out=exportDesignComponents([layer],[{...a,path:'assets/test.png'}],files,true);
 assert.equal(out.layers[0].x,layer.x);assert.equal(out.layers[0].y,layer.y);
 assert.equal(out.layers[0].width,layer.width);assert.equal(out.layers[0].height,layer.height);
 assert.deepEqual(pngSize(files.get('assets/test.png')),{width:Math.round(layer.width),height:Math.round(layer.height)});
 assert.ok(files.get('originals/test.png').equals(b));
});
test('光效、投影、粒子及极弱连通尾迹不会被噪点处理截断',async()=>{
 for(const name of ['火焰光效','按钮投影','粒子特效','半透明阴影','魔法光圈','横向光带','角色残影','弧形斩击光']){
  const f=fixture(name),q=await auditLayers(f);
  const a=q.snapshot.assets[0];
  assert.equal(a.edgeCrop.top,5);assert.equal(a.height,114);
  assert.equal(componentPng(f.png,null,{name}).height,114);
 }
 const f=fixture('底板',true),q=await auditLayers(f);
 assert.ok(q.snapshot.assets[0].edgeCrop.top<=18);
});
test('分离的弱阴影保留，只有远端散点被清除，旧任务按冻结算法装配',()=>{
 const f=fixture('底板',true);
 for(let y=96;y<104;y++)for(let x=40;x<90;x++)f.pixels[(y*200+x)*4+3]=3;
 const original=encodeRgbaPng(200,120,f.pixels);
 const current=componentPng(original,null,{name:'底板'});
 assert.ok(current.edgeCrop.top<=18);
 assert.ok(current.edgeCrop.top+current.height>=104);
 assert.ok(current.edgeCrop.top+current.height<118);
 const legacy=componentPng(original,null,{name:'底板'},true);
 assert.equal(legacy.height,42);
 assert.equal(legacy.edgeCrop,undefined);
});

test('同页换件使用裁边后保存的准确版次和摘要',async()=>{
 const f=fixture('甲头像'),a=f.layer;
 Object.assign(a,{x:20,y:20,width:60,height:60});
 const b={...a,id:'b',name:'未解锁 · 甲头像',x:140,z:2};
 const c={...a,id:'c',name:'乙头像',x:220,z:3,versionId:'v2',componentId:'c2'};
 f.snapshot.layout.layers.push(b,c);
 f.snapshot.assets.push({...f.asset,versionId:'v2',componentId:'c2'});
 f.source={width:400,height:240};
 f.list={observations:[{row:{name:a.name},componentId:'C01',referenceBBox:[20,20,80,80]}]};
 const r=await auditLayers(f),issue=r.issues.find(i=>i.kind==='identity'&&i.id==='b');
 const choice=issue.choices.find(i=>i.id==='c');
 assert.notEqual(choice.versionId,c.versionId);
 assert.ok(bindVariant(r.snapshot,issue,choice));
});

test('手工、锁定、旋转、裁切、满条、全屏遮罩和覆盖适配均保留',async()=>{
 for(const attr of [{locked:true},{manual:true},{rotation:45},{clip:{x:0,y:0,width:90,height:90}},
 {progress:{value:0,direction:'left-to-right'}},{name:'全屏遮罩'},{imageFit:'cover'}]){
  const f=fixture();Object.assign(f.layer,attr);
  assert.deepEqual((await auditLayers(f)).changes,[]);
 }
 const f=fixture();f.asset.origin='manual-revision';
 assert.deepEqual((await auditLayers(f)).changes,[]);
 delete f.asset.origin;f.snapshot.automaticLayout=structuredClone(f.snapshot.layout);f.layer.x++;
 assert.deepEqual((await auditLayers(f)).changes,[]);
});
test('同版多实例只派生一次，按各自缩放补偿，锁定实例仍绑定原高清版本',async()=>{
 const f=fixture();
 f.snapshot.layout.layers.push({...f.layer,id:'second',width:200,x:100},{...f.layer,id:'third',locked:true});
 const q=await auditLayers(f);assert.equal(q.generated.size,1);
 const [a,b,c]=q.snapshot.layout.layers;
 assert.equal(b.x,115);assert.equal(a.versionId,b.versionId);assert.equal(c.versionId,'v1');
 assert.equal(q.snapshot.assets.length,2);
});
test('冻结旧工作流保留原装配版本，透明空图记录问题',async()=>{
 const f=fixture();assert.deepEqual((await auditLayers({...f,trimEdges:false})).changes,[]);
 f.bytes=()=>encodeRgbaPng(200,120,Buffer.alloc(200*120*4));
 const r=await auditLayers(f);assert.equal(r.issues[0].kind,'trim');assert.equal(r.changes.length,0);
});

test('裁边候选的编辑与整页导出沿用原图栅格，独立导出和普通素材不偏移',async()=>{
 const {edgeImageStyle}=await import('../../public/editor/export-panel.js');
 const layer={type:'image',versionId:'test',effectiveVisible:true,x:12.25,y:20.3+33*0.452,width:100,height:64*.452,rotation:0};
 const asset={versionId:'test',width:200,height:64,edgeCrop:{sourceWidth:200,sourceHeight:133,left:0,top:33},qualityRule:'edge-trim'};
 const style=edgeImageStyle(layer,asset);
 assert.equal(style.width,'200px');assert.equal(style.height,'64px');
 const [sx,,,sy,dx,dy]=style.transform.slice(7,-1).split(',').map(Number);
 assert.equal(sx,.5);assert.equal(dx,0);assert.equal(sy,60/133);
 assert.ok(Math.abs(dy+Math.round(layer.y)-(20+33*60/133))<1e-8);
 assert.equal(edgeImageStyle(layer,{...asset,qualityRule:undefined}),null);
 assert.equal(edgeImageStyle({...layer,rotation:90},asset),null);
 assert.equal(edgeImageStyle(layer,undefined),null);
});
