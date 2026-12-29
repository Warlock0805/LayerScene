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

test('外部观察仅接受实测进度，内部扇形与裁边补偿不能越过底槽校验',()=>{
 for(const direction of ['clockwise','left-to-right'])for(const field of [{fullFrame:{x:200,y:200,width:100,height:100}},{sector:true}]){
  const progress={...fill.progress,direction,...field};
  if(direction==='clockwise')progress.visibleBBox=null;
  let message;
  assert.equal(analyze({...fill,progress},issue=>{message=issue;}),null);
  assert.match(message,/亮段|满条|扇形|进度/);
 }
});

test('画布识别恢复沿用排队时的进度提示，新请求支持环形，未知约定阻断',async()=>{
 const {recognitionScope,prepareCanvasAnalysis}=await import('../../src/editor/canvas-recognition.js');
 const {createWorkflowRuntime}=await import('../../src/editor/component-runtime.js');
 const {componentAnalysisBinding}=await import('../../src/editor/component-analysis-rules.js');
 const {canvasProgressFormat}=await import('../../src/editor/progress-fill.js');
 const service={workflowRuntime:createWorkflowRuntime(),editError:m=>Error(m)};
 const {workflow}=await componentAnalysisBinding(service.workflowRuntime);
 const source={id:'image',width:100,height:100,sha256:'a'.repeat(64)},project={id:'project'},canvas=recognitionScope(source,null,project);
 const observations={prepare:()=>({source}),image:()=>({mime:'image/png',bytes:Buffer.from('sample')})};
 const prepare=version=>prepareCanvasAnalysis(service,observations,project,'page',canvas,true,workflow,version);
 const legacy=await prepare('linear-v1');
 assert.match(legacy.prompt,/bottom-to-top 之一/);
 assert.doesNotMatch(legacy.prompt,/counterclockwise 之一/);
 assert.match((await prepare(canvasProgressFormat)).prompt,/counterclockwise 之一/);
 await assert.rejects(prepare('future-v99'),/进度/);
 const check=(bar,format)=>validateCanvasAnalysis({components:[track,bar,marker],ordinaryTexts:[]},canvas,undefined,[],format);
 assert.ok(check(fill,'linear-v1'));
 const caption={content:'奖励',classification:'fixed',referenceBBox:[3,30,30,60]};
 for(const slot of ['instance','text']){
  const verify=(presentation,format)=>validateCanvasAnalysis({
   components:[slot==='instance'?{...track,instanceDetails:[{presentation}]}:track],
   ordinaryTexts:[slot==='text'?{...caption,presentation}:caption]
  },canvas,undefined,[],format);
  assert.ok(verify({grayscale:.4},'linear-v1'));
  assert.ok(verify({state:'disabled'},canvasProgressFormat));
  assert.equal(verify({state:'disabled'},'linear-v1'),null);
 }
 assert.equal(check(fill,'future-v99'),null);
 const progress={direction:'clockwise',value:.4,visibleBBox:null};
 for(const bar of [{...fill,progress},{...fill,progress:undefined,instanceDetails:[{progress}]}]){
  assert.ok(check(bar,canvasProgressFormat));
  assert.equal(check(bar,'linear-v1'),null);
 }
});

test('历史画幅切换统一换算满框和裁切，环形进度原图依据及锚点保持不变',async()=>{
 const {layersOnCanvas}=await import('../../src/editor/canvas-assembly.js');
 const {applyProgress}=await import('../../src/editor/progress-fill.js');
 const layer={type:'image',x:10,y:10,width:40,height:40,clip:{x:4,y:1,width:32,height:38},trimFrame:{x:0,y:0,width:1,height:1}};
 applyProgress(layer,{progress:{direction:'clockwise',value:.25,visibleBBox:null}});
 const baseline=structuredClone(layer);
 const [projected]=layersOnCanvas({width:220,height:200},{width:100,height:100},[layer]);
 assert.deepEqual(projected.progress.fullFrame,{x:0,y:0,width:80,height:80});
 assert.deepEqual(projected.clip,{x:8,y:2,width:64,height:76});
 assert.deepEqual(projected.trimFrame,layer.trimFrame);
 assert.equal(projected.progress.visibleBBox,null);
 assert.deepEqual(layer,baseline);
});

test('保留文字手调时同步保留独立数值和普通文字的人工用途',async()=>{
 const {preserveRestorationEdits}=await import('../../src/editor/restoration-edits.js');
 const {deliveryBinding}=await import('../../src/editor/delivery-integration.js');
 const {textRoleChange}=await import('../../src/editor/text-binding.js');
 const frame={width:100,height:100,groups:[]};
 const label={id:'label',type:'text',content:'01:20',name:'倒计时',role:'value',style:{fontSize:16},x:0,y:0,width:80,height:40,
  restorationText:{classification:'variable',referenceBBox:[0,0,80,40]}};
 const edited={...label,...textRoleChange(label,'ordinary'),role:'ordinary'};
 const fresh={layout:{...frame,instances:[structuredClone(label)]},assets:[]};
 const saved={layout:{...frame,layers:[edited]},assets:[]};
 await preserveRestorationEdits(fresh,{...frame,layers:[label]},saved);
 assert.equal(deliveryBinding(fresh.layout.instances[0]).source,'copy');
 assert.equal(deliveryBinding(label).source,'runtime');
});
