import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateSync} from 'node:zlib';
import {componentPng,pngCoverage,samplePng} from '../../src/editor/png.js';
import {validateCanvasAnalysis} from '../../src/editor/canvas-recognition.js';
import {componentPlacements,sourceTextStyle} from '../../src/editor/restoration-details.js';
import {restorationTextLayer} from '../../src/editor/batch-workbench-layout.js';
import {artworkMetrics,fitArtwork} from '../../src/editor/restoration-fit.js';
import {preserveRestorationEdits} from '../../src/editor/restoration-edits.js';

test('重新装配只保留改过的字段，新观察的底层位置和标题样式生效，手动新增层仍在组内',async()=>{
 const image=(id,key)=>({id,type:'image',componentId:key,versionId:key,restorationMember:{key},x:12,y:22});
 const title={id:'title',type:'text',content:'标题',restorationText:{referenceBBox:[20,20,80,60]},style:{fontSize:23,color:'#ffffff'}};
 const base={width:200,height:100,layers:[image('a','frame'),title],groups:[]};
 const edited={...base,layers:[{...base.layers[0],x:30,groupId:'g'},{id:'note',type:'text',content:'手写',groupId:'g'},
  {...title,style:{...title.style,color:'#ffffcc'}}],groups:[{id:'g',name:'组'}]};
 const next={layout:{width:200,height:100,instances:[image('d','background'),{...image('b','frame'),x:15,y:26},
  {...title,id:'new-title',style:{fontSize:28,color:'#00ff00',gradient:{angle:180,startColor:'#ffeecc',endColor:'#cc8822'}}}]},
  assets:['background','frame'].map(key=>({componentId:key,versionId:key,bytes:Buffer.of(1)}))};
 await preserveRestorationEdits(next,base,{layout:edited,assets:[]},()=>assert.fail('原素材仍可用'));
 const {instances}=next.layout;
 assert.deepEqual(instances.map(l=>l.id),['d','b','note','new-title']);
 assert.deepEqual([instances[1].x,instances[1].y],[30,26]);
 assert.deepEqual(instances[3].style,{fontSize:28,color:'#ffffcc'});
 assert.deepEqual(next.layout.groups,edited.groups);
});

test('共用位置重排时删除和换图跟随原框，文字框移动后沿用手调内容，位置无法核对时提示复核',async()=>{
 const image=(x,instance)=>({id:'old'+instance,name:'圆底',type:'image',componentId:'base',versionId:'original',
  restorationMember:{key:'base',instance},canvasPlacement:{referenceBBox:[x,5,x+10,15]}});
 const title={id:'text',type:'text',content:'等级',restorationText:{referenceBBox:[15,30,45,50]},style:{}};
 const base={width:200,height:100,layers:[image(10,0),image(30,1),image(50,2),title],groups:[]};
 const saved={layout:{...base,layers:[base.layers[0],{...base.layers[2],versionId:'manual'},{...title,content:'级别'}]},
  assets:[{componentId:'base',versionId:'manual',sha256:'manual-png'}]};
 const regenerate=positions=>preserveRestorationEdits({
  layout:{width:200,height:100,instances:[...positions.map((x,i)=>({...image(x,i),id:'new'+i})),
   {...title,id:'new-text',restorationText:{referenceBBox:[16,30,46,50]}}]},
  assets:[{componentId:'base',versionId:'original',bytes:Buffer.of(1)}]
 },base,saved,async hash=>Buffer.from(hash));
 const result=await regenerate([70,50,10,30]);
 assert.deepEqual(result.layout.instances.map(a=>a.versionId??a.content),['original','manual','original','级别']);
 assert.deepEqual(result.layout.instances[1].canvasPlacement.referenceBBox,[50,5,60,15]);
 await assert.rejects(regenerate([10,32,52]),/圆底.*核对/);
});

test('合并手动新增层后仍须能在分层编辑器内保存',async()=>{
 const canvas={width:100,height:100,groups:[]};
 const layout={...canvas,instances:Array.from({length:2000},(_,i)=>({id:String(i),type:'text'}))};
 await assert.rejects(preserveRestorationEdits({layout,assets:[]},{...canvas,layers:[]},
  {layout:{...canvas,layers:[{id:'extra',type:'text'}]},assets:[]}),/2000 层/);
});

test('金色牌匾按上下字面取色，保留可编辑字体、单行宽度和显式样式',()=>{
 const source={width:160,height:48},rgba=Buffer.alloc(160*48*4);
 for(let i=0;i<160*48;i++)rgba.set(i%3?[52,15,1,255]:i<160*24?[255,239,193,255]:[228,155,35,255],4*i);
 const text={purpose:'界面标题',content:'秘境试炼',referenceBBox:[0,0,160,48],style:{appearance:'金色粗体、深褐描边与投影'}};
 const render=t=>restorationTextLayer('title',sourceTextStyle(t,source,rgba),0,{scale:.75,offsetX:0,offsetY:0});
 const {style,width}=render(text);
 assert.equal(style.fontFamily,'KaiTi');
 assert.deepEqual(style.gradient,{angle:180,startColor:'#ffefc1',endColor:'#e49b23'});
 assert.ok(style.fontSize*4<=width&&style.stroke.width<style.fontSize*.15);
 const fixed=render({...text,style:{...text.style,fontFamily:'serif',color:'#abcdef',stroke:null}}).style;
 assert.equal(fixed.fontFamily,'serif');assert.equal(fixed.gradient,undefined);assert.equal(fixed.stroke,undefined);
 assert.equal(render({...text,purpose:'等级'}).style.gradient,undefined);
});

test('历史入口按圆底居中并留出边缘，显式实例和原图观察框保持原值',()=>{
 const source={width:400,height:300},selected=[
  {row:{id:'base',name:'侧栏圆底',description:'shared'}},
  {row:{id:'item',name:'道具入口',description:'图标与文字，不包含侧栏圆底'}}];
 const ordered=selected.map(({row},i)=>({layer:{name:row.name,restorationMember:{id:row.id},versionId:row.id,
  x:10,y:10,width:i?92:80,height:i?104:80,canvasPlacement:{referenceBBox:[10,10,90,90]}}}));
 const assets=new Map([['item',artworkMetrics(selected[1].row,{width:80,height:100})]]);
 const explicit=structuredClone(ordered);
 fitArtwork(explicit,[{...selected[0],repeatBoxes:[]},selected[1]],source,source,assets);
 assert.deepEqual(explicit,ordered);
 fitArtwork(ordered,selected,source,source,assets);
 const [base,item]=ordered.map(o=>o.layer);
 assert.equal(item.x+item.width/2,base.x+base.width/2);
 assert.ok(item.width<base.width&&item.y>base.y&&item.y+item.height>base.y+base.height);
 assert.deepEqual(item.canvasPlacement.referenceBBox,[10,10,90,90]);
});

test('选中亮环跟随放大的圆底，独立透明拖尾保留，底栏可见范围贴住画布',()=>{
 const source={width:400,height:300};
 const rows=[{id:'base',name:'底部导航通用圆底'},
  {id:'icon',name:'探索导航',description:'探索文字和图标，不包含底部导航通用圆底'},
  {id:'glow',name:'选中光圈'},{id:'bar',name:'底部导航栏'}];
 const selected=rows.map(row=>({row}));
 const ordered=rows.map(({id},i)=>({layer:{restorationMember:{id},versionId:id,
  x:[155,153,100,0][i],y:[190,185,175,240][i],width:[90,94,200,399][i],height:[86,110,125,60][i],
  canvasPlacement:{referenceBBox:[0,240,400,300]}}}));
 const glow=fixture((x,y)=>Math.abs(Math.hypot(x-89.5,y-39.5)-32)<3?255:0);
 const bar=fixture((x,y)=>x>=5&&x<175&&y>=4&&y<94?255:0);
 const assets=new Map(rows.map(row=>[row.id,artworkMetrics(row,{width:180,height:100,bytes:row.id==='glow'?glow:bar})]));
 fitArtwork(ordered,selected,source,source,assets);
 const [base,icon,ring,strip]=ordered.map(o=>o.layer);
 assert.equal(base.width,90);assert.equal(base.height,90);
 assert.equal(base.x+base.width/2,icon.x+icon.width/2);
 assert.ok(Math.abs(ring.x+ring.width*.5-(base.x+45))<1);
 assert.ok(Math.abs(ring.y+ring.height*.4-(base.y+45))<1);
 assert.ok(Math.abs(ring.height*.69-base.height)<9);
 assert.ok(strip.x<0&&strip.x+strip.width>400&&strip.y+strip.height>300);
 const pixels=samplePng(bar,strip.width,strip.height);
 for(const x of [0,200,399])assert.equal(pixels[4*((299-strip.y)*strip.width+x-strip.x)+3],255);
});

function fixture(alpha){
 const chunk=(type,data)=>{
  const result=Buffer.alloc(data.length+12);
  result.writeUInt32BE(data.length);result.write(type,4);data.copy(result,8);
  result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4);
  return result;
 };
 const width=180,height=100,stride=width*4+1,pixels=Buffer.alloc(stride*height);
 for(let y=40;y<60;y++)for(let x=10;x<170;x++)pixels.set([210,110,33,y===40?58:255],y*stride+x*4+1);
 pixels.set([50,90,80,1],3*stride+41);
 pixels.set([100,40,12,3],96*stride+41);
 pixels.set([210,110,33,2],39*stride+41);
 if(alpha)for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels[y*stride+x*4+4]=alpha(x,y);
 const header=Buffer.alloc(13);
 header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

test('装配只忽略远处微弱噪点，保留紧邻半透明边缘、原始字节和光晕范围',()=>{
 const original=fixture(),copy=Buffer.from(original),row={name:'按钮底板'};
 const asset=componentPng(original,null,row);
 assert.deepEqual(pngCoverage(original,row).alphaBounds,[10,37,170,63]);
 assert.equal(asset.height,26);
 const rgba=samplePng(asset.bytes,160,26);
 assert.equal(rgba[160*2*4+3],2);
 assert.equal(rgba[160*3*4+3],58);
 assert.deepEqual(pngCoverage(original,{name:'按钮外发光'}).alphaBounds,[10,3,170,97]);
 assert.deepEqual(original,copy);
});

test('识别保存满条范围、共用位置和文字效果，拒绝越界、重复与非法效果',()=>{
 const base={name:'通用底座',description:'包含底座，排除图标',includes:'底座',excludes:'图标',evidence:'底部可见',artworkTexts:[],outputType:'透明PNG'};
 const source={width:300,height:200};
 const items=[{...base,id:'C01',englishName:'base',referenceBBox:[0,0,20,20],repeatBoxes:[[30,0,50,20]]},
  {...base,name:'进度填充',englishName:'level-fill',id:'C02',referenceBBox:[10,35,40,45],fillBounds:[10,35,150,45]}];
 const style={color:'#ffcc88',stroke:{color:'#311200',width:3},shadow:{offsetX:1,offsetY:3,color:'#100800',blur:4}};
 const ordinaryTexts=[{content:'等级',classification:'variable',referenceBBox:[10,50,60,70],style}];
 const result=validateCanvasAnalysis({components:items,ordinaryTexts},source);
 assert.deepEqual(result.components[0].repeatBoxes,items[0].repeatBoxes);
 assert.match(result.components[1].description,/100% 满条/);
 const layer=restorationTextLayer('test',result.ordinaryTexts[0],0,{scale:.5,offsetX:0,offsetY:0});
 assert.deepEqual(layer.style.stroke,{color:'#311200',width:1.5});
 assert.equal(layer.style.shadow.offsetY,1.5);
 assert.equal(layer.style.color,style.color);
 for(const extra of [{repeatBoxes:[[0,0,20,20]]},{repeatBoxes:[[30,5,310,20]]},{fillBounds:[2,2,12,15]}])
  assert.equal(validateCanvasAnalysis({components:[{...items[0],...extra}],ordinaryTexts},source),null);
 style.shadow.blur=-1;
 assert.equal(validateCanvasAnalysis({components:items,ordinaryTexts},source),null);
});

test('历史进度填充保留原亮段，角标只复用源图实际出现的位置',()=>{
 const source={width:200,height:80},rgba=Buffer.alloc(200*80*4,25);
 for(const x of [10,110])for(let i=0;i<20;i++)for(let j=0;j<20;j++)
  rgba.set(i>6&&i<13?[240,240,240,255]:[220,0,0,255],4*((10+j)*200+x+i));
 const selected=[['红点',[10,10,30,30]],['进度槽',[5,40,195,60]],['进度填充',[8,42,58,58]]]
  .map(([name,referenceBBox],i)=>({row:{id:String(i),name,englishName:'part'},referenceBBox}));
 const placements=componentPlacements(selected,source,rgba);
 assert.equal(placements.get('0').boxes.length,1);
 assert.equal(placements.get('0').boxes[0][0],110);
 assert.equal(placements.get('2').full,undefined);
 const manual={content:'文本',referenceBBox:[10,10,30,30],style:{color:'#112233',stroke:null,shadow:null}};
 const inferred=sourceTextStyle(manual,source,rgba);
 assert.equal(inferred.style.color,'#112233');
 assert.equal(inferred.style.stroke,null);
 assert.equal(inferred.style.shadow,null);
});

test('加载页背景、弹窗和关闭按钮独立，保留主体比例依据和遮挡疑问，拒绝越界归属',()=>{
 const appearance={structure:'金属细框',color:'深蓝内面',material:'哑光',direction:'正视',effects:'右侧发光属于关闭按钮',
  bounds:'依据左侧同形边框，不含外投影与透明留白，右上被遮住'};
 const part={description:'包含底板，排除文字',includes:'底板',excludes:'文字',evidence:'左侧实边',artworkTexts:[],outputType:'透明PNG'};
 const components=[
  {...part,id:'C01',name:'加载场景',outputType:'单图',englishName:'loading',referenceBBox:[0,0,300,200]},
  {...part,id:'C02',name:'弹窗',englishName:'panel',referenceBBox:[40,50,210,170],overlays:['close'],appearance,question:'右上角被遮挡，是否保留金属细框？'},
  {...part,id:'C03',name:'关闭',englishName:'close',referenceBBox:[190,40,220,70]}];
 const source={width:300,height:200};
 const read=rows=>validateCanvasAnalysis({components:rows,ordinaryTexts:[]},source);
 assert.deepEqual(read(components).components[1].appearance,appearance);
 assert.equal(read(components).components[1].question,components[1].question);
 assert.deepEqual(read(components).components[1].overlays,['close']);
 assert.equal(read(components.slice(0,2)),null);
 for(const patch of [{overlays:['panel']},{overlays:['close','close']},{appearance:{...appearance,bounds:''}},
  {artworkTexts:[{content:'签到',referenceBBox:[1,1,10,20]}]},{includes:'文字'}])
  assert.equal(read([components[0],{...components[1],...patch},components[2]]),null);
});

test('资源栏与列表分开拆出加号和角标，拒绝相互作为覆盖物',()=>{
 const parts=[['资源栏底板','resource-bar',['plus']],['资源加号','plus',[]],
  ['列表底板','list',['badge']],['提醒角标','badge',[]]];
 const components=parts.map(([name,englishName,overlays],i)=>({
  id:'C0'+(i+1),name,englishName,overlays,description:'包含'+name+'，排除相邻文字',
  includes:name,excludes:'文字',artworkTexts:[],evidence:'完整外沿',outputType:'透明PNG',referenceBBox:[0,i*20,20,i*20+18]}));
 const read=()=>validateCanvasAnalysis({components,ordinaryTexts:[]},{width:80,height:80});
 assert.deepEqual(read().components[2].overlays,['badge']);
 components[1].overlays=['resource-bar'];
 assert.equal(read(),null);
});

test('识别将底板内的动态值排除出图片，保留艺术字并定位越界的文字或效果',()=>{
 const source={width:120,height:60};
 const panel={name:'限时礼包底板',id:'C01',englishName:'gift',referenceBBox:[0,0,120,60],z:1,
  description:'包含底板，排除邻居',includes:'礼包底板',excludes:'关闭按钮',evidence:'四角完整',
  artworkTexts:[{content:'限时',referenceBBox:[10,0,50,10]}],outputType:'透明PNG'};
 const ordinaryTexts=['¥12','Lv.8','01:59','85%','×20'].map((content,i)=>({content,classification:'variable',
  purpose:['价格','等级','倒计时','进度','数量'][i],referenceBBox:[20*i,15,20*i+20,40],z:3}));
 let message;
 const read=()=>validateCanvasAnalysis({components:[panel],ordinaryTexts},source,issue=>{message=issue;});
 const result=read().components[0];
 assert.deepEqual(result.artworkTexts,panel.artworkTexts);
 for(const {content} of ordinaryTexts){
  assert.ok(result.description.includes(content));
  assert.ok(result.excludes.includes(content));
 }
 ordinaryTexts[2].style={shadow:{blur:-3,color:'#000000',offsetX:1,offsetY:1}};
 assert.equal(read(),null);
 assert.match(message,/第 3 项.*阴影/);
 delete ordinaryTexts[2].style;
 ordinaryTexts[4].referenceBBox[2]=121;
 assert.equal(read(),null);
 assert.match(message,/第 5 项.*原图/);
});

test('文字区分未辨认与关闭效果，按设计尺寸标出需复核的效果',()=>{
 const explicit={fontFamily:'serif',fontSize:12,textAlign:'center',fontWeight:700,color:'#fff0bb',stroke:null};
 const text={content:'今日',classification:'uncertain',referenceBBox:[8,12,48,36],style:explicit};
 const render=(style,scale=2)=>restorationTextLayer('page',{...text,style},1,{scale,offsetX:4,offsetY:2});
 const layer=render(explicit);
 assert.deepEqual([layer.x,layer.y,layer.width,layer.height,layer.style.fontSize],[20,26,80,48,24]);
 assert.deepEqual(layer.restorationText.missingStyle,['shadow']);
 assert.deepEqual(render({...explicit,shadow:null}).restorationText.missingStyle,[]);
 const extreme=render({...explicit,stroke:{width:15,color:'#110000'},shadow:null});
 assert.deepEqual(extreme.restorationText.missingStyle,['stroke']);
 assert.match(extreme.restorationText.scaleWarning,/设计画幅.*描边/);
 const source={width:60,height:40},rgba=Buffer.alloc(60*40*4);
 for(let i=0;i<60*40;i++)rgba.set(i%2?[235,219,8,255]:[10,6,2,255],4*i);
 const estimated=sourceTextStyle(text,source,rgba);
 const restored=restorationTextLayer('page',estimated,1,{scale:1,offsetX:0,offsetY:0});
 assert.deepEqual(restored.restorationText.missingStyle,['shadow']);
 assert.equal(restored.style.stroke,undefined);
 assert.equal(restored.style.color,'#fff0bb');
});

test('已核对文字排除范围重复校验时保持稳定，底板遮挡独立文字时定位到双方',()=>{
 const source={width:120,height:60};
 const panel={name:'价格底板',id:'C01',englishName:'price-panel',referenceBBox:[0,0,120,60],z:1,
  description:'包含金边底板，排除邻居',includes:'金边底板',excludes:'左侧按钮',evidence:'完整',artworkTexts:[],outputType:'透明PNG'};
 const ordinaryTexts=[{content:'¥12',classification:'variable',purpose:'价格',referenceBBox:[25,10,80,45],z:3}];
 const value=validateCanvasAnalysis({components:[panel],ordinaryTexts},source);
 const second=validateCanvasAnalysis(value,source);
 assert.deepEqual(second.components,value.components);
 panel.z=4;
 let issue;
 assert.equal(validateCanvasAnalysis({components:[panel],ordinaryTexts},source,message=>{issue=message;}),null);
 assert.match(issue,/C01.*第 1 项.*层序/);
});

test('实例层序与归属随原图框逐项保留，重复、越界和归属冲突指向具体实例',()=>{
 const common={description:'包含主体，排除其他标记',includes:'主体',excludes:'其他标记',evidence:'完整实边',artworkTexts:[],outputType:'透明PNG'};
 const base={...common,name:'圆底',englishName:'base',id:'C01',referenceBBox:[0,0,20,20],repeatBoxes:[[40,0,60,20]],z:1,overlays:['badge']};
 const badge={...common,name:'提醒角标',englishName:'badge',id:'C02',referenceBBox:[15,0,25,10],repeatBoxes:[[55,0,65,10]],
  instanceDetails:[{owner:'base',ownerInstance:0,z:3},{owner:'base',ownerInstance:1,z:4}]};
 const read=(extra,report)=>validateCanvasAnalysis({components:[base,{...badge,...extra}],ordinaryTexts:[]},{width:80,height:20},report);
 assert.deepEqual(read({}).components[1].instanceDetails,badge.instanceDetails);
 for(const [extra,reason] of [[{repeatBoxes:[[15,0,25,10]]},/重复/],[{repeatBoxes:[[55,0,81,10]]},/越界/],
  ...[{owner:'badge'},{owner:'base',ownerInstance:2},{owner:'base',ownerInstance:0},{owner:'base',ownerInstance:1,z:0},{z:1.5}]
   .map(detail=>[{instanceDetails:[badge.instanceDetails[0],detail]},/归属|层序/])]){
  let message;
  assert.equal(read(extra,m=>message=m),null);
  assert.match(message,/C02.*第 2/);
  assert.match(message,reason);
 }
});
