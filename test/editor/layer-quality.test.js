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

test('冻结工作流决定装配与复审依据，单独请求最新复审不修改原任务',async()=>{
 const {qualityRules,assemblyVersion}=await import('../../src/editor/creative-assembly.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const text='冻结版本',binding={version:'component-assembly-v3',text,sha256:digest(text)},before=structuredClone(binding);
 assert.equal(qualityRules(binding).trimClipped,false);
 assert.equal(qualityRules(binding).inspectionVersion,binding.version);
 const upgraded=qualityRules(binding,'latest');
 assert.equal(upgraded.inspectionVersion,assemblyVersion);
 assert.equal(upgraded.productionVersion,binding.version);
 assert.equal(upgraded.trimClipped,true);
 assert.deepEqual(binding,before);
 assert.equal(qualityRules({...binding,text:'被修改'}),undefined);
 assert.equal(qualityRules({...binding,version:'unknown'}),undefined);
 assert.equal(qualityRules(binding,'unlisted'),undefined);
 assert.equal(qualityRules(undefined).inspectionVersion,assemblyVersion);
});


test('冻结装配裁边方式逐版匹配，首版同样校验正文，缺少绑定不能按新版制作',async()=>{
 const {assemblyTrimMode,assemblyVersion}=await import('../../src/editor/creative-assembly.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 for(const [version,mode] of [['component-assembly-v1','initial'],['component-assembly-v2','initial'],['component-assembly-v3','projection'],['component-assembly-v4','projection'],[assemblyVersion,'connected']]){
  const binding={version,text:version,sha256:digest(version)};
  assert.equal(assemblyTrimMode(binding),mode);
  assert.equal(assemblyTrimMode({...binding,text:'失配'}),undefined);
 }
 assert.equal(assemblyTrimMode(undefined),undefined);
});

test('复审精确绑定同源清单，保留早期观察，歧义或摘要漂移时停止该页修正',async()=>{
 const {reviewList}=await import('../../src/editor/image-version-layered.js');
 const original={id:'l1',version:1,listSha256:'first'},next={id:'l2',version:2,listSha256:'later'};
 const list={id:original.id,version:1,sha256:original.listSha256};
 assert.equal(reviewList([original,next],list),original);
 assert.equal(reviewList([original,next]),undefined);
 assert.equal(reviewList([{...original,listSha256:'changed'}],list),undefined);
 assert.equal(reviewList([{...original,version:3}],list),undefined);
 assert.equal(reviewList([original,next],list,{listId:next.id}),undefined);
 assert.equal(reviewList([original,next],null,{listId:next.id}),next);
 const changed={...original,observationVersion:2,observations:[{componentId:'C01',referenceBBox:[10,20,30,40]}]};
 const saved={...list,observationVersion:1,observations:[{componentId:'C01',referenceBBox:[11,21,31,41]}]};
 assert.equal(reviewList([changed],list),undefined);
 assert.equal(reviewList([changed],{...list,observationVersion:1}),undefined);
 assert.equal(reviewList([changed],null,{listId:list.id,observationVersion:1}),undefined);
 assert.equal(reviewList([changed],saved,{listId:list.id,observationVersion:2}),undefined);
 const restored=reviewList([changed],saved);
 assert.equal(restored.observationVersion,1);
 assert.deepEqual(restored.observations,saved.observations);
 assert.equal(restored.listSha256,list.sha256);
});

test('相同保存版取实际时间较新的审核结论，修正记录不得覆盖人工意见',async()=>{
 const {layerDecision}=await import('../../src/editor/creative-layer-quality.js');
 const review=(decision,second)=>({versionId:'same',decision,at:'2026-01-01T00:00:0'+second+'Z'});
 const pass=review('pass',2),repair=review('repair',3);
 assert.equal(layerDecision([pass],{layerReview:repair},'same'),repair);
 assert.equal(layerDecision([repair,pass],{layerReview:pass},'same'),repair);
 assert.equal(layerDecision([review('corrected',4)],{layerReview:repair},'same'),repair);
 assert.equal(layerDecision([repair],{layerReview:review('pass',4)},'same').decision,'pass');
 assert.equal(layerDecision([pass],{layerReview:review('hold',2)},'same').decision,'hold');
 assert.equal(layerDecision([],{layerReviews:[repair],layerReview:{...pass,versionId:'other'}},'same'),repair);
});

test('冻结版复核沿用原遮罩判定，明确的最新检查才写入层序问题',async()=>{
 const {qualityRules}=await import('../../src/editor/creative-assembly.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const text='冻结版本',binding={version:'component-assembly-v3',text,sha256:digest(text)};
 const f=fixture([box('全屏遮罩',380,0,400,240)]);
 const hasMask=r=>r.issues.some(i=>i.kind==='mask');
 assert.equal(hasMask(await auditLayers({...f,...qualityRules(binding)})),false);
 assert.equal(hasMask(await auditLayers({...f,...qualityRules(binding,'latest')})),true);
});

test('两个批次共用同一修正候选时都能精确重开和审核，原件与冻结版本独立保留',async t=>{
 const {createLayerQuality}=await import('../../src/editor/creative-layer-quality.js');
 const {digest}=await import('../../src/editor/reference-planning.js');
 const {mkdtemp,rm,readFile}=await import('node:fs/promises'), {join}=await import('node:path'),{tmpdir}=await import('node:os');
 const root=await mkdtemp(join(tmpdir(),'ls-layer-check-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const version='component-assembly-v4',text=await readFile(new URL('../../resources/creative-workflow/'+version+'/SKILL.md',import.meta.url),'utf8');
 const binding={version,text,sha256:digest(text)};
 const s={width:1280,height:720},hash='a'.repeat(64),source={nodeId:'W',versionId:'W',sha256:hash};
 const whole={id:'W',versionId:'W',kind:'candidate',preview:{...s,sha256:hash}};
 const layer={id:'L',versionId:'V',kind:'layered',layeredSnapshot:true,parent:source,preview:s};
 const page={id:'p',name:'测试',...s,instances:[],imageVersionCanvas:{nodes:[whole,layer]}};
 const project={id:'i',revision:1,pages:[page],versions:[]};
 const record={scope:{stage:'assemble',assembly:{},workflows:{assembly:binding},items:[{pageId:'p',name:'测试',source,corrections:[]}]},
  progress:{p:{layeredNodeId:'L',layered:'V',state:'completed',layerQuality:{profile:'layer-quality-v3',productionVersion:version,inspectionVersion:version,issues:[]}}}};
 const records=new Map(['A','B','C'].map(batchId=>[batchId,structuredClone({...record,hash:digest(batchId),scope:{...record.scope,batchId}})]));
 const service={directory:()=>root,candidateOperation:(id,fn)=>fn(),open:()=>{},current:()=>project,pageFor:()=>page,
  save:(id,{qualityGraphs:[{graph}]})=>{page.imageVersionCanvas=graph;project.revision++}};
 const pixel=Buffer.alloc(100*100*4);
 for(let y=30;y<90;y++)for(let x=8;x<70;x++)pixel[(y*100+x)*4+3]=255;
 const png=encodeRgbaPng(100,100,pixel),sha256=digest(png),assets=new Map([[sha256,png]]);
 const img={id:'im',versionId:'m',componentId:'c',type:'image',name:'普通组件',z:1,x:0,y:0,width:100,height:100,effectiveVisible:true};
 const snap={layout:{...s,layers:[img],groups:[]},assets:[{versionId:'m',componentId:'c',width:100,height:100,sha256}]};
 const versions=new Map([['V',snap]]);
 const {layerQuality,afterRestore}=createLayerQuality({service,load:(id,batchId)=>structuredClone(records.get(batchId)),save:r=>records.set(r.scope.batchId,structuredClone(r)),
  bad:m=>{throw Error(m)},layeredImageVersions:{qualitySnapshot:r=>versions.get(r.versionId),asset:(id,h)=>assets.get(h),
   saveQualitySnapshot:(r,snapshot,generated)=>{versions.set(r.versionId,snapshot);for(const [k,v] of generated)assets.set(k,v)}}});
 const run=(batchId,action,extra)=>layerQuality('i',{batchId,hash:digest(batchId),action,revision:project.revision,...extra});
 const live={pageId:'p',sourceVersionId:'W',sourceSha256:hash,id:'list',version:1,listSha256:hash,observationVersion:2,rows:[],observations:[]};
 project.canvasComponentLists=[live];
 snap.restoration={source,list:{id:live.id,version:1,sha256:live.listSha256}};
 records.get('A').scope.items[0].list={id:live.id,sha256:live.listSha256,observationVersion:2};
 assert.equal((await run('A','list')).rows[0].versionId,'V');
 live.observationVersion++;
 assert.match((await run('A','list')).rows[0].skip,/清单/);
 delete project.canvasComponentLists;
 delete snap.restoration;
 delete records.get('A').scope.items[0].list;
 const a=await run('A','auto',{inspection:'latest'});
 const frozen=structuredClone(records.get('B'));
 const clean=structuredClone(versions.get(a.rows[0].candidate.versionId));
 const reuse=versions.get(a.rows[0].candidate.versionId);
 reuse.layout.layers[0].width+=10;
 const blocked=await run('B','auto',{inspection:'latest'});
 assert.match(blocked.rows[0].skip,/不一致/);
 versions.set(a.rows[0].candidate.versionId,clean);
 assert.deepEqual(records.get('B'),frozen);
 assert.equal((await run('B','list')).rows[0].versionId,'V');
 const b=await run('B','auto',{inspection:'latest'});
 assert.equal(a.count,1);
 assert.equal(b.count,0);
 const candidate=b.rows[0].candidate;
 assert.deepEqual(candidate,a.rows[0].candidate);
 assert.equal((await run('B','list')).rows[0].versionId,candidate.versionId);
 await run('B','review',{decision:'hold',...candidate,pageId:'p',note:'核对'});
 assert.equal((await run('A','list')).rows[0].versionId,candidate.versionId);
 assert.equal(versions.size,2);
 assert.equal(records.get('B').progress.p.layered,'V');
 assert.equal(records.get('A').scope.batchId,'A');
 const c=records.get('C'),step=c.progress.p;
 const {assemblyGuide}=await import('../../src/editor/creative-layer-quality.js');
 c.scope.workflows.assembly=await assemblyGuide();
 await afterRestore('i',c,c.scope.items[0],step);
 assert.equal(step.layered,candidate.versionId);
 assert.deepEqual(step.qualityBase,{nodeId:'L',versionId:'V'});
 assert.equal(versions.size,2);
 // 手调另存仍可追溯旧报告，当前版本只显示自己的检查结果。
 const graph=page.imageVersionCanvas,edited=graph.nodes.find(n=>n.id===candidate.nodeId);
 graph.adoptedLayered=candidate;
 graph.adoptions=[{...candidate,kind:'layered'}];
 const snapshot=structuredClone(versions.get(candidate.versionId));
 assert.ok(snapshot.quality.changes.length);
 snapshot.layout.layers[0].x+=17;
 edited.componentLayoutHistory=[candidate.versionId];
 edited.versionId='手调版';
 versions.set(edited.versionId,snapshot);
 const updated=(await run('A','list')).rows[0];
 assert.equal(updated.versionId,edited.versionId);
 assert.equal(updated.adopted,candidate.versionId);
 assert.deepEqual(updated.applied,[]);
 assert.equal(updated.inspectionVersion,undefined);
 assert.equal(updated.decision,null);
});
