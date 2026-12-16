import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateSync} from 'node:zlib';
import {componentPng,pngCoverage,samplePng} from '../../src/editor/png.js';
import {validateCanvasAnalysis} from '../../src/editor/canvas-recognition.js';
import {componentPlacements,sourceTextStyle} from '../../src/editor/restoration-details.js';
import {restorationTextLayer} from '../../src/editor/batch-workbench-layout.js';

function fixture(){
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

test('历史进度填充由内槽确定满宽，角标只复用源图实际出现的位置',()=>{
 const source={width:200,height:80},rgba=Buffer.alloc(200*80*4,25);
 for(const x of [10,110])for(let i=0;i<20;i++)for(let j=0;j<20;j++)
  rgba.set(i>6&&i<13?[240,240,240,255]:[220,0,0,255],4*((10+j)*200+x+i));
 const selected=[['红点',[10,10,30,30]],['进度槽',[5,40,195,60]],['进度填充',[8,42,58,58]]]
  .map(([name,referenceBBox],i)=>({row:{id:String(i),name,englishName:'part'},referenceBBox}));
 const placements=componentPlacements(selected,source,rgba);
 assert.equal(placements.get('0').boxes.length,1);
 assert.equal(placements.get('0').boxes[0][0],110);
 assert.deepEqual(placements.get('2').full,[8,42,192,58]);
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
