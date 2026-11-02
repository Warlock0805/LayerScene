import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createContinuousCreation } from '../../src/editor/continuous-creation.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';

const row={id:'C01',name:'底板',description:'完整圆角底板；排除普通文字',outputType:'透明PNG',englishName:'plate'};
const analysis={rows:[row],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]};
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-observations-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),project=await service.create({name:'组件观察',width:320,height:192}),planning=createReferencePlanning(service);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(project.id,{name:'source.png',role:'structure',png:png.toString('base64')}),source=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'逐件实际观察源图',context:{projectId:project.id,pageId:project.pages[0].id,referenceIds:[source.id],visualBasis:{mode:'uploaded',referenceId:source.id}}});
 const complete=result=>planning.hooks.completeRequest({context},{result:{projectId:project.id,pageId:project.pages[0].id,inputDigest:context.inputDigest,...analysis,...result}});
 const observation={componentId:'C01',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[0,0,80,48],includes:'底板与连续边框',excludes:'普通文字及周围装饰',evidence:'受控夹具观察记录：源图左上80×48区域完整底板',observationMethod:'actual-image-review',status:'observed'};
 return {service,project,planning,source,complete,observation};
}

test('实际观察独立保存并绑定当前清单版本，五列清单维持原格式且保存重开可用',async t=>{
 const f=await fixture(t),result=await f.complete({observations:[f.observation]});
 assert.equal(result.status,'applied');
 const reopened=await f.service.open(f.project.id),draft=reopened.referencePlanning.draft;
 assert.deepEqual(Object.keys(draft.rows[0]),['id','name','description','outputType','englishName']);
 assert.equal(draft.observations.length,1);
 assert.deepEqual(draft.observations[0].referenceBBox,[0,0,80,48]);
 assert.equal(draft.observations[0].version,1);
 assert.deepEqual(draft.observations[0].row,row);
 assert.match(draft.observations[0].rowDigest,/^[a-f0-9]{64}$/);
 assert.equal(draft.observations[0].sourceSha256,f.source.sha256);
});

test('越出原图的观察框拒绝整次回写，原清单和观察保持不变',async t=>{
 const f=await fixture(t),result=await f.complete({observations:[{...f.observation,referenceBBox:[0,0,f.source.width+1,48]}]});
 assert.equal(result.status,'rejected');
 assert.match(result.message,/观察框/);
 assert.equal(f.planning.state(f.project.id).draft,null);
});

test('观察旁表拒绝错源、非成员及重复成员，不能用卡片数据改变清单权威范围',async t=>{
 const f=await fixture(t);
 for(const observations of [
  [{...f.observation,sourceReferenceId:'other-source'}],
  [{...f.observation,sourceSha256:'0'.repeat(64)}],
  [{...f.observation,componentId:'C02'}],
  [f.observation,f.observation],
 ]){
  const result=await f.complete({observations});
  assert.equal(result.status,'rejected');
  assert.equal(f.planning.state(f.project.id).draft,null);
 }
});

test('没有明确实际观察证据的分析仍保存清单，观察范围保持待补充',async t=>{
 for(const change of [null,{evidence:''},{observationMethod:'template'},{status:'pending'}]){
  const f=await fixture(t),result=await f.complete(change?{observations:[{...f.observation,...change}]}:{});
  assert.equal(result.status,'applied');
  assert.deepEqual(f.planning.state(f.project.id).draft.observations,[]);
 }
});

test('修订未提供新观察时仅保留未改行的已观察范围，并绑定新清单版本',async t=>{
 const f=await fixture(t),other={...row,id:'C02',name:'关闭图标',englishName:'close-icon'};
 await f.complete({rows:[row,other],observations:[f.observation,{...f.observation,componentId:'C02',referenceBBox:[80,0,120,48]}]});
 const draft=f.planning.state(f.project.id).draft;
 await f.planning.revise(f.project.id,{...analysis,baseDigest:draft.digest,rows:[row,{...other,name:'返回图标'}]});
 const revised=f.planning.state(f.project.id).draft;
 assert.deepEqual(revised.observations.map(value=>[value.componentId,value.version,value.referenceBBox]),[['C01',2,[0,0,80,48]]]);
});

test('重排重编号失效旧观察，显式携带旧行快照也不能把源框套到改行上',async t=>{
 const f=await fixture(t),other={...row,id:'C02',name:'关闭图标',englishName:'close-icon'};
 await f.complete({rows:[row,other],observations:[f.observation]});
 const draft=f.planning.state(f.project.id).draft,rows=[{...other,id:'C01'},{...row,id:'C02'}];
 await assert.rejects(f.planning.revise(f.project.id,{...analysis,baseDigest:draft.digest,rows,observations:draft.observations}),/观察.*行|行.*观察/);
 assert.equal(f.planning.state(f.project.id).draft.digest,draft.digest);
 await f.planning.revise(f.project.id,{...analysis,baseDigest:draft.digest,rows});
 assert.deepEqual(f.planning.state(f.project.id).draft.observations,[]);
});

test('连续卡片投影当前版本的实际观察，版本、来源或行失配时仅该项待补充',async t=>{
 const f=await fixture(t);await f.complete({observations:[f.observation]});
 const flow=createContinuousCreation(f.service,f.planning),inspect=()=>flow.inspect(f.project.id,f.project.pages[0].id);
 assert.deepEqual(inspect().cards[0].observation.referenceBBox,[0,0,80,48]);
 assert.equal(inspect().cards[0].status,'ready');
 const original=structuredClone(f.planning.state(f.project.id).versions[0].observations[0]);
 for(const changes of [{version:999},{sourceSha256:'0'.repeat(64)},{row:{...row,name:'另一件'}},{rowDigest:'0'.repeat(64)}]){
  f.planning.state(f.project.id).versions[0].observations[0]={...original,...changes};
  assert.equal(inspect().cards[0].observation,null);
  assert.equal(inspect().cards[0].status,'awaiting_observation');
 }
});

async function originalObservedTask(f){
 await f.complete({});const draft=f.planning.state(f.project.id).draft;
 await f.planning.approve(f.project.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'受控冻结身份测试，不派发生图',actor:'user',purpose:'production'});
 const approval=f.planning.state(f.project.id).approvals[0],generation=createComponentGeneration(f.service);
 const input={requestId:'original-observed',text:'受控测试冻结身份',context:{projectId:f.project.id,pageId:f.project.pages[0].id,approvalId:approval.id,componentId:'C01',maxCalls:1}},record={...input,...await generation.hooks.prepareRequest(input)};
 const op=(operation,args)=>generation.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:operation,operation,arguments:args}});
 const ref=(await op('reference',{box:[0,0,80,48]})).authority;
 const identity={...ref,observation:{status:'observed',location:'受控夹具左上底板完整区域；测试不代表真实视觉验收',reference_sha256:ref.reference_sha256},visual_spec:{subject:'受控夹具中完整圆角底板',geometry:'完整的矩形边框与圆角',appearance:'受控确定的颜色和材质',details:'连续边框完整可见',exclusions:'普通文字及周围其他装饰',completion:'当前框内完整主体无需补全',effects:'受控样本无额外光效'},effects_kind:'none'};
 await op('initialize',{identity,fallback:{background:'black',reason:'受控夹具浅色边缘在黑底可辨'}});
 return f.service.current(f.project.id).componentGeneration.tasks[0];
}

test('旧清单没有旁表时复用同页同源同成员的原任务实际观察身份，清单修订后未改行仍适用',async t=>{
 const f=await fixture(t),task=await originalObservedTask(f),flow=createContinuousCreation(f.service,f.planning);
 const inspect=()=>flow.inspect(f.project.id,f.project.pages[0].id);
 assert.deepEqual(inspect().cards[0].observation.referenceBBox,[0,0,80,48]);
 assert.equal(inspect().cards[0].observation.includes,'受控夹具中完整圆角底板');
 assert.equal(inspect().cards[0].observation.excludes,'普通文字及周围其他装饰');
 const draft=f.planning.state(f.project.id).draft;
 await f.planning.revise(f.project.id,{...analysis,baseDigest:draft.digest,rows:[row,{...row,id:'C02',name:'图标',englishName:'icon'}]});
 assert.deepEqual(inspect().cards[0].observation.referenceBBox,[0,0,80,48]);
 assert.equal(inspect().cards[1].observation,null);
 assert.equal(task.initialized,true);
});

test('跨页面或不同分析输入的旧观察不能通过显式补录重绑定为当前观察',async t=>{
 const f=await fixture(t);
 for(const changes of [{pageId:'another-page'},{inputDigest:'another-analysis'}]){
  const result=await f.complete({observations:[{...f.observation,...changes}]});
  assert.equal(result.status,'rejected');
  assert.equal(f.planning.state(f.project.id).draft,null);
 }
});
