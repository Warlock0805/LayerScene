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

test('手工、锁定、旋转、全屏遮罩和覆盖适配均保留',async()=>{
 for(const attr of [{locked:true},{manual:true},{rotation:45},{name:'全屏遮罩'},{imageFit:'cover'}]){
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
test('交付裁切框和满条随透明边补偿，实际亮段末端与满条像素位置不变',async()=>{
 for(const progress of [undefined,{direction:'left-to-right',value:.5},{direction:'counterclockwise',value:.5}]){
  const f=fixture();Object.assign(f.layer,{clip:{x:0,y:0,width:50,height:90},progress});
  const r=await auditLayers(f),l=r.snapshot.layout.layers[0];
  assert.ok(l.height<90);assert.equal(l.x+l.clip.x+l.clip.width,63.25);
  assert.equal(l.progress?.value,progress?.value);
  assert.equal(l.clip.height,l.height);
  if(progress)assert.equal(l.progress.fullFrame.width,100);
 }
});

test('装饰出血取设计画面交集，保留原摆放、手工裁切和交互区域',async()=>{
 const f=fixture('底部双龙浮雕横栏');
 Object.assign(f.layer,{x:-20,width:440,y:195,height:55});
 f.asset.qualityRule='existing';
 const q=await auditLayers(f);
 assert.deepEqual(q.snapshot.layout.layers[0].clip,{x:20,y:0,width:400,height:45});
 assert.equal(q.snapshot.layout.layers[0].x,-20);
 f.layer.interactable=true;
 assert.equal((await auditLayers(f)).snapshot.layout.layers[0].clip,undefined);
});

test('环形进度沿原满幅中心逆时针显示，裁边后不变为矩形',async()=>{
 const {applyProgress}=await import('../../src/editor/progress-fill.js');
 const f=fixture('环形能量');
 applyProgress(f.layer,{progress:{direction:'counterclockwise',value:.5,visibleBBox:null}});
 assert.equal(f.layer.clip,undefined);
 const q=await auditLayers(f),l=q.snapshot.layout.layers[0],frame=l.progress.fullFrame;
 assert.equal(l.x+frame.x+frame.width/2,63.25);
 assert.equal(l.y+frame.y+frame.height/2,70.75);
 assert.equal(q.probes[0].samples[1].sweep,-180);
 assert.equal(q.changes[0].verified,true);
});

test('旧裁边版本补裁时保留相连弱光，按旋转后中心补偿，复验不重复派生',async()=>{
 for(const rotation of [90,180,270]){
  const f=fixture('公告底板',true);
  f.asset.qualityRule='edge-trim';
  f.asset.edgeCrop={left:4,top:8,sourceWidth:212,sourceHeight:136};
  f.layer.rotation=rotation;
  const q=await auditLayers(f),a=q.snapshot.assets[0],l=q.snapshot.layout.layers[0];
  const point=(l,x,y)=>{
   const rad=l.rotation*Math.PI/180,dx=x-l.width/2,dy=y-l.height/2;
   return [l.x+l.width/2+dx*Math.cos(rad)-dy*Math.sin(rad),l.y+l.height/2+dx*Math.sin(rad)+dy*Math.cos(rad)];
  };
  const origin=point(f.layer,50,13.5);
  const after=point(l,50-(a.edgeCrop.left-4)*.5,13.5-(a.edgeCrop.top-8)*.75);
  assert.ok(origin.every((v,i)=>Math.abs(after[i]-v)<1e-6));
  assert.ok(a.edgeCrop.top<=26&&a.edgeCrop.refined);
  assert.equal((await auditLayers({...f,snapshot:q.snapshot})).changes.length,0);
 }
});

test('历史高清底板的低透明量化噪点可补裁，保留二档透明过渡、四像素余量和光效原件',async()=>{
 const w=600,h=200,pixels=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4)pixels[(y*w+x)*4+3]=1;
 for(let y=40;y<150;y++)for(let x=12;x<578;x++)pixels[(y*w+x)*4+3]=255;
 for(let y=0;y<40;y+=3)for(let x=100;x<118;x++)pixels[(y*w+x)*4+3]=1;
 pixels[(30*w+30)*4+3]=2;
 const png=encodeRgbaPng(w,h,pixels);
 for(const name of ['高亮奖励行','底板光效']){
  const f=fixture(name);
  Object.assign(f.asset,{width:w,height:h,sha256:createHash('sha256').update(png).digest('hex')});
  const q=await auditLayers({...f,bytes:()=>png}),asset=q.snapshot.assets[0];
  assert.equal(asset.edgeCrop.top,name==='高亮奖励行'?26:0);
 }
 for(let y=3;y<40;y++)pixels[(y*w+280)*4+3]=1;
 const connected=encodeRgbaPng(w,h,pixels);
 const q=await auditLayers({...fixture(),bytes:()=>connected});
 assert.ok((q.snapshot.assets[0].edgeCrop?.top??0)<=3);
});

test('连续弱光、斜向尾迹和独立阴影与高清噪点并存时保留内容，候选与首轮装配一致',async()=>{
 const w=600,h=250,pixels=Buffer.alloc(w*h*4);
 const put=(x,y,a)=>pixels.set([80,120,255,a],(y*w+x)*4);
 for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4)put(x,y,1);
 for(let y=120;y<180;y++)for(let x=70;x<535;x++)put(x,y,255);
 for(let y=105;y<120;y++)for(let x=100;x<500;x++)put(x,y,1);
 for(let y=0;y<110;y++)put(200+y,y+10,1);
 for(let y=210;y<217;y++)for(let x=190;x<450;x++)put(x,y,1);
 const png=encodeRgbaPng(w,h,pixels),f=fixture();
 for(const name of ['图标底板','高亮奖励行']){
  f.layer.name=name;
  const q=await auditLayers({...f,protectedPage:true,edgeOnly:true,bytes:()=>png});
  const a=q.snapshot.assets[0];
  const assembled=componentPng(png,null,{name});
  for(const result of [a,assembled]){
   const {left=0,top=0}=result.edgeCrop??{};
   assert.ok(top<=10&&top+result.height>=217);
   assert.ok(left<=70&&left+result.width>=535);
   assert.ok(result.height<h,'独立散点不应阻止裁边');
  }
  assert.equal(q.changes[0].verified,true);
 }
});

test('已采用页仅在派生稿内处理确定的装饰出血，保留锁定及手工层',async()=>{
 for(const guard of [{},{manual:true},{locked:true},{interactable:true}]){
  const f=fixture('底板');Object.assign(f.layer,{x:-20,y:200,width:440,height:50},guard);
  f.asset.qualityRule='existing';
  const q=await auditLayers({...f,protectedPage:true,edgeOnly:true});
  assert.equal(f.layer.clip,undefined);
  if(!Object.keys(guard).length){
   assert.deepEqual(q.snapshot.layout.layers[0].clip,{x:20,y:0,width:400,height:40});
   assert.equal(q.changes[0].verified,true);
  }else assert.equal(q.changes.length,0);
 }
});

test('环形裁切与独立裁切框取交集，保留满格和空格语义',async()=>{
 const {applyProgress,fillPrompt}=await import('../../src/editor/progress-fill.js');
 const {layerClip}=await import('../../public/editor/export-panel.js');
 assert.match(fillPrompt,/counterclockwise/);
 for(const direction of ['clockwise','counterclockwise']){
  const clip={x:20,y:20,width:60,height:60},l={width:100,height:100,clip};
  for(const value of [0,.25,.5,26/35,1]){
   applyProgress(l,{progress:{direction,value,visibleBBox:null}});
   assert.deepEqual(l.clip,clip);
   const shape=layerClip(l);
   if(value===0)assert.equal(shape,'inset(100%)');
   else if(value===1)assert.equal(shape,'inset(20px 20px 20px 20px)');
   else{
    assert.match(shape,/^polygon\(/);
    const coords=[...shape.matchAll(/(-?[\d.]+)px/g)].map(r=>Number(r[1]));
    assert.ok(coords.length>=6&&coords.every(v=>v>=19.999&&v<=80.001));
    if(value===.5)assert.ok(coords.filter((v,i)=>i%2===0).every(v=>direction==='clockwise'?v>=49.999:v<=50.001));
   }
  }
 }
});

test('裁边保留独立有色细线和短阴影，即使外侧散点足以构成量化噪声',()=>{
 const w=600,h=200,pixels=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y+=5)for(let x=0;x<w;x+=5)pixels[(y*w+x)*4+3]=1;
 for(let y=60;y<150;y++)for(let x=12;x<578;x++)pixels[(y*w+x)*4+3]=255;
 for(let x=153;x<165;x++)pixels.set([20,100,220,1],(23*w+x)*4);
 const result=componentPng(encodeRgbaPng(w,h,pixels),null,{name:'卡片底板'});
 assert.ok((result.edgeCrop?.top??0)<=23);
});

test('历史环形满幅按明确的方向和占比生成候选，已确认的人工稿只给出核对依据',async()=>{
 const {layerClip}=await import('../../public/editor/export-panel.js');
 const f=fixture('完整环形宝箱能量');
 f.layer.progress={value:26/35,direction:'counterclockwise',visibleBBox:null};
 f.layer.componentDefinition={name:f.layer.name,description:'100% 满条'};
 const q=await auditLayers(f),l=q.snapshot.layout.layers[0];
 assert.equal(l.progress.sector,true);
 assert.ok(q.changes.some(c=>c.kind==='sector'&&c.verified));
 assert.ok(layerClip(l).startsWith('polygon('));
 assert.equal(f.layer.progress.sector,undefined);
 const prior=await auditLayers({...f,protectedPage:true});
 assert.deepEqual(prior.snapshot.layout.layers[0].progress,f.layer.progress);
 assert.ok(prior.issues.some(i=>i.reason.includes('环形')));
 const old=await auditLayers({...f,trimClipped:false});
 assert.equal(old.snapshot.layout.layers[0].progress.sector,undefined);
});

test('环形单层设计导出保留完整母版，当前效果按扇形和裁切共同限制',async t=>{
 const {downloadLayerPng}=await import('../../public/editor/export-panel.js');
 const {applyProgress}=await import('../../src/editor/progress-fill.js');
 const previous={document:globalThis.document,Image:globalThis.Image,setTimeout:globalThis.setTimeout};
 t.after(()=>{for(const [key,value] of Object.entries(previous))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
 const captured=[];
 globalThis.Image=class{async decode(){captured.push(decodeURIComponent(this.src));}};
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}}),toBlob(fn){fn(new Blob());},click(){}})};
 globalThis.setTimeout=fn=>fn();
 const f=fixture(),assets=[{...f.asset,png:f.png.toString('base64')}];
 f.layer.clip={x:10,y:0,width:30,height:80};
 f.layer.rotation=0;
 for(const value of [0,.25]){
  applyProgress(f.layer,{progress:{value,direction:'clockwise',visibleBBox:null}});
  await downloadLayerPng(f.layer,assets,'能量环','design');
  assert.doesNotMatch(captured.at(-1),/clip-path/);
  await downloadLayerPng(f.layer,assets,'能量环','appearance');
  assert.match(captured.at(-1),/clip-path/);
 }
});

test('直线进度裁边后的四档采样根据原始满幅计算，重新检查与保存前及实际亮段一致',async()=>{
 const {applyProgress}=await import('../../src/editor/progress-fill.js');
 for(const direction of ['left-to-right','right-to-left','top-to-bottom','bottom-to-top']){
  const vertical=direction.includes('top'),w=vertical?20:100,h=vertical?100:20;
  const pixels=Buffer.alloc(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=vertical?y:x;
   if(i>=20&&i<80)pixels[(y*w+x)*4+3]=255;
  }
  const f=fixture('经验填充'),png=encodeRgbaPng(w,h,pixels);
  Object.assign(f.layer,{width:w,height:h});
  Object.assign(f.asset,{width:w,height:h,sha256:createHash('sha256').update(png).digest('hex')});
  applyProgress(f.layer,{progress:{direction,value:.25}});
  const first=await auditLayers({...f,bytes:()=>png});
  const reopened=await auditLayers({snapshot:first.snapshot,trimEdges:true,bytes:a=>first.generated.get(a.sha256)});
  for(const q of [first,reopened]){
   const l=q.snapshot.layout.layers[0],samples=q.probes[0].samples;
   assert.deepEqual(samples.map(v=>vertical?v.height:v.width),[0,5,30,60]);
   assert.deepEqual(samples[1],l.clip);
   assert.equal(l.progress.fullFrame[vertical?'y':'x'],-20);
  }
  const edited=structuredClone(first.snapshot);
  edited.layout.layers[0].clip[vertical?'height':'width']=30;
  const reviewed=await auditLayers({snapshot:edited,trimEdges:true,bytes:a=>first.generated.get(a.sha256)});
  assert.ok(reviewed.issues.some(i=>i.kind==='fill'));
  assert.deepEqual(reviewed.snapshot.layout.layers[0].clip,edited.layout.layers[0].clip);
 }
});


test('冻结 v4 的复检与初次装配保持同一像素边界，明确使用最新标准才按连通轮廓处理',async()=>{
 const {qualityRules,assemblyTrimMode}=await import('../../src/editor/creative-assembly.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const {readFile}=await import('node:fs/promises');
 const version='component-assembly-v4';
 const text=await readFile(new URL('../../resources/creative-workflow/'+version+'/SKILL.md',import.meta.url),'utf8');
 const binding={version,text,sha256:digest(text)},pixels=Buffer.alloc(200*120*4);
 for(let y=40;y<80;y++)for(let x=0;x<200;x++)pixels[(y*200+x)*4+3]=255;
 pixels[(34*200+10)*4+3]=1;
 const original=encodeRgbaPng(200,120,pixels),f=fixture('底板');
 const {bytes,sha256,width,height}=componentPng(original,null,{name:'底板'},assemblyTrimMode(binding));
 assert.equal(height,46);
 Object.assign(f.layer,{width,height});
 Object.assign(f.asset,{sha256,width,height});
 const frozen=await auditLayers({...f,bytes:()=>bytes,...qualityRules(binding)});
 assert.deepEqual(frozen.changes,[]);
 assert.equal(frozen.snapshot.assets[0].height,46);
 const updated=await auditLayers({...f,bytes:()=>bytes,...qualityRules(binding,'latest')});
 assert.ok(updated.snapshot.assets[0].height<46);
 assert.equal(f.asset.height,46);
});

test('已保存的投影裁边候选升级连通处理一次，冻结复检不变且坐标累计到高清原件',async()=>{
 const {assemblyProfile}=await import('../../src/editor/creative-assembly.js');
 const f=fixture('底板'),pixels=Buffer.alloc(200*120*4);
 for(let y=40;y<75;y++)for(let x=15;x<172;x++)pixels[(y*200+x)*4+3]=255;
 for(const x of [47,137])pixels[(5*200+x)*4+3]=2;
 const bytes=encodeRgbaPng(200,120,pixels);
 f.asset.sha256=createHash('sha256').update(bytes).digest('hex');
 const old=assemblyProfile('component-assembly-v4');
 const first=await auditLayers({...f,...old,bytes:()=>bytes});
 const prior=first.snapshot.assets[0];
 assert.equal(prior.height,70);
 // 兼容首批使用 refined 布尔值的保存稿。
 prior.edgeCrop={left:prior.edgeCrop.left,top:5,sourceWidth:200,sourceHeight:120,refined:true};
 const read={snapshot:first.snapshot,bytes:a=>first.generated.get(a.sha256),trimEdges:true};
 assert.equal((await auditLayers({...read,...old})).changes.length,0);
 const upgraded=await auditLayers(read);
 const direct=await auditLayers({...f,bytes:()=>bytes});
 const a=upgraded.snapshot.assets[0],l=upgraded.snapshot.layout.layers[0];
 assert.equal(a.height,38);
 assert.equal(a.edgeCrop.top,37);
 assert.equal(a.sha256,direct.snapshot.assets[0].sha256);
 for(const k of ['x','y','width','height'])assert.ok(Math.abs(l[k]-direct.snapshot.layout.layers[0][k])<1e-6);
 assert.equal((await auditLayers({snapshot:upgraded.snapshot,trimEdges:true,bytes:()=>assert.fail('重复读取已完成的候选')})).changes.length,0);
});

test('还原版次区分旧投影与连通裁边，同一算法及观察可稳定接续',async t=>{
 const {createProjectComponentRestoration}=await import('../../src/editor/project-component-restoration.js');
 const {mkdtemp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const root=await mkdtemp(join(tmpdir(),'ls-trim-plan-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const id=x=>'00000000-0000-0000-0000-'+String(x).padStart(12,'0');
 const target={projectId:id(1),pageId:id(2),sourceVersionId:id(3),componentRevision:id(4)};
 const row={id:'C01',name:'底板',englishName:'panel',description:'底板'};
 const page={id:target.pageId,width:1280,height:720,instances:[]};
 const source={id:target.sourceVersionId,width:1280,height:720,sha256:'a'.repeat(64)};
 const list={id:target.componentRevision,pageId:target.pageId,sourceVersionId:source.id,sourceSha256:source.sha256,listSha256:'b'.repeat(64),
  rows:[row],observations:[{componentId:'C01',referenceBBox:[0,0,200,120],z:0}],ordinaryTexts:[]};
 const project={id:target.projectId,pages:[page],versions:[],canvasComponentLists:[list],revision:0};
 const service={directory:()=>root,editError:message=>Error(message),readCanvasProject:()=>project,pageFor:()=>page};
 const observations={inspect:()=>({list,source,listStatus:'current',listFileStatus:'verified'})};
 const sha256=fixture().asset.sha256;
 const production={state:()=>({runs:[{requestId:id(5),members:[{componentId:row.id,status:'qualified',artifacts:[{id:id(6),kind:'qualified',sha256}]}]}]})};
 const creator=createProjectComponentRestoration(service,observations,{sourcePages:()=>[]},{},{production});
 const version=async mode=>(await creator.state(target,null,mode)).restoration.versionId;
 const initial=await version('initial'),old=await version('projection'),current=await version('connected');
 assert.ok(old&&current);
 assert.notEqual(initial,old);
 assert.equal(initial,await version('initial'));
 assert.notEqual(old,current);
 assert.equal(await version(),current);
 list.observations[0].includes='顶部独立投影';
 assert.notEqual(await version(),current);
 assert.equal(await version('projection'),old);
 assert.equal(await version('initial'),initial);
 assert.equal(list.observations[0].includes,'顶部独立投影');
 list.observations[0].referenceBBox=[2,1,202,121];
 assert.notEqual(await version('projection'),old);
 assert.notEqual(await version('initial'),initial);
});

test('不对称裁边保留三画幅锚点、控件触摸范围与关联文字位置',async()=>{
 const {buildAdaptationReview}=await import('../../src/editor/adaptation-layout.js');
 const {integrationFiles}=await import('../../src/editor/delivery-integration.js');
 const f=fixture('资源按钮'),designSize={width:1280,height:720};
 const pixels=Buffer.alloc(200*50*4);
 for(let y=0;y<50;y++)for(let x=80;x<200;x++)pixels[(y*200+x)*4+3]=255;
 const png=encodeRgbaPng(200,50,pixels);
 Object.assign(f.asset,{height:50,sha256:createHash('sha256').update(png).digest('hex')});
 Object.assign(f.layer,{x:320,y:6,z:1,width:200,height:50,interactable:true,effectiveVisible:true});
 Object.assign(f.snapshot.layout,{...designSize,groups:[]});
 f.snapshot.layout.layers.push({id:'label',type:'text',name:'数量',z:2,content:'777',x:335,y:15,width:43,height:21,effectiveVisible:true});
 const review=layout=>buildAdaptationReview({},{},{designSize,source:designSize,layout});
 const q=await auditLayers({...f,protectedPage:true,edgeOnly:true,bytes:()=>png}),l=q.snapshot.layout.layers[0];
 assert.equal(l.width,120);
 const before=review(f.snapshot.layout),after=review(q.snapshot.layout);
 for(const [i,v] of after.viewports.entries()){
  assert.equal(v.layers[0].x,before.viewports[i].layers[0].x+80);
  assert.equal(v.layers[1].x,before.viewports[i].layers[1].x);
  assert.equal(v.layers[0].y,before.viewports[i].layers[0].y);
 }
 const page={name:'测试',directory:'pages/a',itemId:'a',versionId:'1',issues:[],layout:{path:'a.json'},adaptation:{path:'b'}};
 const asset={...q.snapshot.assets[0],path:'assets/a.png'};
 const description={...q.snapshot.layout,designSize,assets:[asset],layers:[{...l,asset:asset.path}]};
 const result=integrationFiles([{page,description}],[],[{path:'pages/a/'+asset.path,sha256:asset.sha256}],'delivery');
 const control=JSON.parse(result.get('interactions.json')).pages[0].controls[0];
 assert.deepEqual(control.bounds,{x:320,y:6,width:200,height:50,rotation:0});
});


test('弱阴影被声明在包含项或描述中时保留独立斜线和短横线',()=>{
 const w=600,h=300,pixels=Buffer.alloc(w*h*4);
 for(let x=1;x<240;x+=7)pixels[(w+x)*4+3]=1;
 for(let y=90;y<140;y++)for(let x=200;x<400;x++)pixels[(y*w+x)*4+3]=255;
 for(let i=0;i<110;i++)pixels[((158+i)*w+225+i)*4+3]=1;
 for(let x=100;x<120;x++)pixels[(46*w+x)*4+3]=1;
 const image=encodeRgbaPng(w,h,pixels);
 for(const row of [{includes:'独立斜线投影'},{description:'底板外缘含有薄阴影'}]){
  const png=componentPng(image,null,{name:'健康公告底板',...row});
  const {left=0,top=0}=png.edgeCrop??{};
  const data=samplePng(png.bytes,png.width,png.height);
  for(const [x,y] of [[100,46],[119,46],[225,158],[334,267]])
   assert.equal(data[((y-top)*png.width+x-left)*4+3],1);
 }
});


test('同名图层和清单使用同一裁边规则，缺少清单时仍按该层声明保护阴影',async()=>{
 const w=600,h=240,pixels=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y+=5)for(let x=1;x<w;x+=5)pixels[(y*w+x)*4+3]=1;
 pixels[3]=pixels[pixels.length-1]=1;
 for(let x=100;x<111;x++)pixels[x*4+3]=1;
 for(let y=80;y<155;y++)for(let x=40;x<544;x++)pixels[(y*w+x)*4+3]=255;
 const png=encodeRgbaPng(w,h,pixels),f=fixture('高亮奖励行');
 Object.assign(f.asset,{width:w,height:h,sha256:createHash('sha256').update(png).digest('hex')});
 const row={id:'c1',name:f.layer.name,englishName:'office-on'};
 const assembled=componentPng(png,f.asset.sha256,row);
 const saved=await auditLayers({...f,list:{rows:[row]},bytes:()=>png});
 assert.equal(saved.snapshot.assets[0].edgeCrop?.top,76);
 assert.equal(saved.snapshot.assets[0].sha256,assembled.sha256);
 f.layer.componentDefinition={...row,includes:'柔和独立投影'};
 const protectedImage=await auditLayers({...f,bytes:()=>png});
 assert.equal(protectedImage.snapshot.assets[0].sha256,f.asset.sha256);
 delete f.layer.componentDefinition;
 f.layer.restorationMember={id:row.id};
 const observation={componentId:row.id,includes:'顶部独立投影'};
 for(const list of [{rows:[row],observations:[observation]},
  {rows:[],seriesReview:[{...observation,kind:'shared',definition:row,source:{sourceSha256:'origin'}}]}]){
  const saved=await auditLayers({...f,list,bytes:()=>png});
  assert.equal(saved.snapshot.assets[0].sha256,f.asset.sha256);
 }
});

test('双侧断续量化短栅格可裁去，独立细线、单组断纹与高一档的过渡仍保留',async()=>{
 const w=600,h=300;
 for(const vertical of [true,false])for(const [gaps,alpha] of [[2,1],[1,1],[0,1],[2,2]]){
  const pixels=Buffer.alloc(w*h*4);
  const put=(x,y,a)=>{pixels[(y*w+x)*4+3]=a};
  for(let x=2;x<240;x+=7)put(x,1,1);
  for(let y=90;y<155;y++)for(let x=240;x<400;x++)put(x,y,255);
  for(let i=0;i<14;i++){
   const line=(offset,a)=>vertical?put(304+offset,30+i,a):put(301+i,30+offset,a);
   line(0,alpha);
   for(let k=1;k<=gaps;k++){
    if(i<8)line(-2*k,1);
    if(i>=6)line(2*k,1);
   }
  }
  const png=encodeRgbaPng(w,h,pixels),row={name:'金角公告底板'};
  const f=fixture(row.name);
  Object.assign(f.asset,{width:w,height:h,sha256:createHash('sha256').update(png).digest('hex')});
  const review=await auditLayers({...f,protectedPage:true,edgeOnly:true,bytes:()=>png});
  for(const a of [componentPng(png,null,row),review.snapshot.assets[0]]){
   if(gaps===2&&alpha===1)assert.equal(a.edgeCrop.top,86);
   else assert.ok(a.edgeCrop.top<=30);
  }
  assert.equal(review.changes[0].verified,true);
 }
});

test('大量低阶量化散点中保护独立的长斜线和细线',()=>{
 const w=600,h=300,pixels=Buffer.alloc(w*h*4);
 for(let x=1;x<240;x+=7)pixels[(w+x)*4+3]=1;
 for(let y=90;y<140;y++)for(let x=200;x<400;x++)pixels[(y*w+x)*4+3]=255;
 for(let i=0;i<110;i++)pixels[((158+i)*w+225+i)*4+3]=1;
 for(let x=100;x<120;x++)pixels[(46*w+x)*4+3]=1;
 const image=encodeRgbaPng(w,h,pixels),png=componentPng(image,null,{name:'面板'});
 assert.ok(png.edgeCrop.top>1&&png.edgeCrop.top<=46);
 assert.ok(png.edgeCrop.top+png.height>267);
});


test('独立还原和全流程按批次冻结的规则装配，无标记旧任务保留投影结果',async()=>{
 const {batchTrimMode}=await import('../../src/editor/creative-assembly.js');
 const {assemblyGuide}=await import('../../src/editor/creative-layer-quality.js');
 const {trimMode}=await import('../../src/editor/png-alpha-bounds.js');
 const binding=await assemblyGuide();
 for(const stage of ['restore','full']){
  assert.equal(batchTrimMode({stage,workflows:{}}),trimMode.projection);
  assert.equal(batchTrimMode({stage,workflows:{assembly:binding}}),trimMode.connected);
  assert.equal(batchTrimMode({stage,workflows:{assembly:{...binding,text:binding.text+'changed'}}}),undefined);
 }
 assert.equal(batchTrimMode({stage:'assemble',assembly:{},workflows:{}}),undefined);
});

test('固定数字不进入动态项，明确变量与未分类数字保留',async()=>{
 const labels=['fixed','variable',undefined].map((classification,i)=>({id:'txt'+i,name:'配置',type:'text',content:'10',
  x:i*62,y:0,width:60,height:20,restorationText:{classification},style:{fontSize:12}}));
 const result=await auditLayers({snapshot:{layout:{layers:labels,width:400,height:240},assets:[]}});
 assert.equal(result.summary.configuration,2);
});
