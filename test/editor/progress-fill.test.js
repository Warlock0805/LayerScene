import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateCanvasAnalysis} from '../../src/editor/canvas-recognition.js';

const base={outputType:'透明PNG',artworkTexts:[],includes:'主体',excludes:'邻接物',evidence:'沿金边内缘测量'};
const track={...base,id:'C01',name:'血槽',description:'金边空槽',englishName:'track',referenceBBox:[3,5,98,20]};
const fill={...base,id:'C02',name:'血量',description:'蓝色亮条',englishName:'health',referenceBBox:[5,7,95,17],
 fill:{track:'track',ends:'左圆右平',texture:'蓝色高光',basis:'右端内沿可见，沿上边高光补齐'},
 progress:{visibleBBox:[5,7,41,17],value:.4,direction:'left-to-right'},overlays:['indicator']};
const marker={...base,id:'C03',name:'指针',englishName:'indicator',description:'独立移动指针',referenceBBox:[38,5,44,20]};
const analyze=(bar,report)=>validateCanvasAnalysis({components:[track,bar,marker],ordinaryTexts:[]},{width:100,height:100},report);

test('满条与独立标记分离，清单和制作要求依据实测内沿、两端及纹理，亮段仅记录实例状态',()=>{
 const {components}=analyze(fill);
 const bar=components[1];
 assert.deepEqual(bar.fill,fill.fill);
 assert.deepEqual(bar.referenceBBox,[5,7,95,17]);
 assert.deepEqual(bar.progress,fill.progress);
 assert.deepEqual(bar.overlays,['indicator']);
 for(const spec of [bar.description,bar.includes]){
  assert.match(spec,/100% 满条/);
  assert.match(spec,/90 × 10/);
  assert.match(spec,/左圆右平/);
  assert.match(spec,/蓝色高光/);
  assert.match(spec,/右端内沿可见/);
 }
 assert.match(bar.excludes,/底槽.*外框.*文字.*标记/);
 assert.equal(components[0].description,'金边空槽');
 assert.equal(components[2].description,'独立移动指针');
});

test('聊天清单区分动态数字与满条百分比、尺寸，仍拒绝包含独立数字的底板',()=>{
 for(const content of ['1','0']){
  const ordinaryTexts=[{content,classification:'variable',referenceBBox:[6,7,12,17],z:4}];
  const bar={...fill,description:'包含 100% 满条，排除普通文字和数字',includes:'100% 满条，90 × 10',excludes:'普通文字和数字'};
  const submit=(changes={},report)=>validateCanvasAnalysis({components:[
   {...track,description:'包含底槽，排除普通文字',excludes:'数字'},{...bar,...changes},marker],ordinaryTexts},
   {width:100,height:100,submittedList:true},report);
  let reason;
  const valid=submit({},message=>{reason=message;});
  assert.equal(valid?.ordinaryTexts[0].content,content,reason);
  for(const changes of [{description:'包含 100% 满条和数字'+content+'，排除普通文字'},
   {includes:bar.includes+' 和数字 '+content},{excludes:'1 × 10 像素外框'}]){
   assert.equal(submit(changes,message=>{reason=message;}),null);
   assert.match(reason,/C02.*独立文字/);
  }
 }
});

test('聊天清单不能只按名称或旧亮段把未测量的填充标为满条',()=>{
 for(const extra of [{},{fillBounds:[5,7,95,17]}]){
  const bar={...base,id:'C02',name:'进度填充',description:'包含 100% 满条，排除底槽',englishName:'level-fill',referenceBBox:[5,7,41,17],...extra};
  let message;
  assert.equal(validateCanvasAnalysis({components:[track,bar],ordinaryTexts:[]},{width:100,height:100,submittedList:true},v=>{message=v;}),null);
  assert.match(message,/C02.*待核对/);
  assert.match(analyze(bar).components[1].question,/底槽内沿/);
 }
});

test('经验填充的实测内沿、方向和可见段相符，缺少补全依据时保留问题供复核',()=>{
 const experience={...fill,name:'经验填充'};
 const hidden=analyze({...experience,fill:{track:'track'},progress:{value:0,visibleBBox:null,direction:'right-to-left'},
  question:'右端被遮挡，空槽没有纹理依据'});
 assert.equal(hidden.components[1].question,'右端被遮挡，空槽没有纹理依据');
 assert.doesNotMatch(hidden.components[1].description,/undefined/);
 for(const bad of [{fill:{...fill.fill,track:'health'}},{fill:{...fill.fill,track:'absent'}},
  {fillBounds:fill.referenceBBox},{referenceBBox:[5,7,41,17]},{referenceBBox:[5,7,99,17]},
  {progress:{...fill.progress,direction:'right-to-left'}},{progress:{...fill.progress,value:0}},
  {progress:{...fill.progress,visibleBBox:[1,7,41,17]}},{progress:{...fill.progress,value:1.2}},
  {artworkTexts:[{content:'比例',referenceBBox:[5,7,30,15]}]}]){
  let error;
  assert.equal(analyze({...experience,...bad},message=>{error=message;}),null);
  assert.match(error,/C02/);
 }
});
