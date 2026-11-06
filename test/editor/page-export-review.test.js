import {fixtureProductionReview} from '../../test-support/production-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';
import { createComponentGeneration } from '../../src/editor/component-generation.js';
import { startTestServer } from '../../test-support/test-server.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-export-review-')),service=new ProjectService(root),p=await service.create({name:'整屏审核交付',width:160,height:96}),pageId=p.pages[0].id;
 t.after(()=>rm(root,{recursive:true,force:true}));
 const planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),uploaded=await planning.upload(p.id,{name:'原图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控外部分析',context:{projectId:p.id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 const analyzed=await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'按钮',description:'完整按钮底板，排除奖励、领取普通文案',outputType:'透明PNG',englishName:'button'},{id:'C02',name:'框架',description:'完整框架，排除奖励、领取普通文案',outputType:'透明PNG',englishName:'frame'}],ordinaryTexts:[{content:'奖励',classification:'fixed',owner:'独立文字层'},{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});assert.equal(analyzed.status,'applied',JSON.stringify(analyzed));
 const d=planning.state(p.id).draft,delivery=async()=>({path:ref.path,sha256:ref.sha256,info:{controlled:true},summary:{qualification:{all_qualified:true}}});service.reuseAdapter=delivery;
 const {server,origin}=await startTestServer(()=>createEditorServer({service}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],base=`${origin}/api/projects/${p.id}`;
 const post=async(action,input)=>{const response=await fetch(`${base}/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 await post('approve-plan',{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:2,stopCondition:'每件各一次，合格停止',actor:'user',purpose:'production'});
 const approval=planning.state(p.id).approvals[0],generation=createComponentGeneration(service,{adapter:delivery}),bindings=[];
 for(const componentId of ['C01','C02']){const request={requestId:`review-${componentId}`,text:'受控外部单件交付',context:{projectId:p.id,pageId,approvalId:approval.id,componentId,maxCalls:1}},record={...request,...await generation.hooks.prepareRequest(request)},result=await generation.hooks.completeRequest(record,{result:{taskId:record.context.id}});bindings.push(result.binding);}
 const members=['C01','C02'].map(componentId=>({componentId,approvalId:approval.id,maxCalls:1}));
 const batch=async(name,indices)=>post('assembly-batches',{operationId:name,pageId,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d,{coverage:indices.length===members.length?'full':'partial'})},members:indices.map(i=>members[i])});
 const image=i=>({componentId:members[i].componentId,instanceId:bindings[i].instanceId,versionId:bindings[i].versionId,referenceBBox:[0,0,160,96],placement:{x:i*20,y:i*10,width:100,height:60},z:i,placeExisting:false,evidence:'受控交付主体显示框，保留当前人工布局'});
 const apply=async(b,images,texts,name)=>{const plan=await post('assembly-plan',{batchId:b.id,sourceReferenceId:ref.id,sourceSha256:ref.sha256,evidence:'受控完整布局关联',images,texts});return post('apply-assembly',{batchId:b.id,planDigest:plan.digest,operationId:name});};
 const first=await batch('first-button',[0]),texts=first.texts.map((text,i)=>({textRef:text.textRef,placement:{x:20,y:10+i*30,width:80,height:24},style:{fontSize:20},z:3,createNew:true,evidence:'受控独立文字布局'})),placed=await apply(first,[image(0)],texts,'first-apply'),textIds=placed.state.texts.map(v=>v.instanceId);
 const second=await batch('second-frame',[1]);await apply(second,[image(1)],[],'second-apply');
 const full=await batch('full-page',[0,1]),applied=await apply(full,[image(0),image(1)],texts.map((m,i)=>({...m,instanceId:textIds[i]})),'full-apply');
 const review=(b=full)=>post('review-assembly',{batchId:b.id,pageDigest:service.assemblyState(p.id,b.id).pageDigest,status:'pass',reviewer:'受控整屏观察',evidence:'受控核对当前全部图片具体版本、文字与整屏布局'});
 const prepare=()=>post('prepare-export',{pageId,revision:service.current(p.id).revision});
 return {service,p,pageId,png,post,first,second,full,bindings,textIds,applied,review,prepare};
}

test('当前完整页面审核一次后导出合格，保留历史子批记录并交付同一质量清单',async t=>{
 const f=await fixture(t);await f.review();
 const snapshot=await f.prepare();
 assert.equal(snapshot.quality.status,'qualified');assert.deepEqual(snapshot.quality.currentBatchIds,[f.full.id]);
 assert.equal(snapshot.quality.assembly.find(b=>b.batchId===f.first.id).layout.status,'pending');assert.equal(snapshot.quality.assembly.find(b=>b.batchId===f.second.id).status,'awaiting_layout_review');assert.equal(snapshot.quality.assembly.find(b=>b.batchId===f.second.id).preservation.coverage,'partial');
 const result=await f.post('finish-export',{exportId:snapshot.id,png:f.png.toString('base64'),fonts:f.textIds.map(instanceId=>({instanceId,fontFamily:'sans-serif',available:true}))});
 assert.equal(result.quality.status,'qualified');
 const manifest=JSON.parse((await f.service.exportFile(f.p.id,result.id,'manifest.json')).bytes);assert.equal(manifest.quality.status,'qualified');assert.deepEqual(manifest.quality.currentBatchIds,[f.full.id]);
});

test('当前页面部分成员保持待完整审核，导出核对全部图片范围',async t=>{
 const f=await fixture(t);await assert.rejects(f.review(f.first),/完整界面保留要求尚未满足/);
 const snapshot=await f.prepare();assert.notEqual(snapshot.quality.status,'qualified');
 assert.equal(snapshot.quality.assembly.find(b=>b.batchId===f.first.id).status,'awaiting_layout_review');
 assert.equal(snapshot.layout.layers.filter(l=>l.type==='image').every(l=>l.quality==='qualified'),true);
});

test('整屏审核后人工变化撤审，额外文字、额外图片和缺图仍准确降级',async t=>{
 const f=await fixture(t);await f.review();assert.equal((await f.prepare()).quality.status,'qualified');
 await t.test('人工移动立即撤销原整屏合格投影，重新审核当前页面可继续交付',async()=>{
  await f.post('transform',{pageId:f.pageId,instanceId:f.bindings[0].instanceId,changes:{x:17}});
  const edited=await f.prepare();assert.notEqual(edited.quality.status,'qualified');assert.equal(edited.quality.assembly.find(b=>b.batchId===f.full.id).layout.status,'pending');
  await f.review();assert.equal((await f.prepare()).quality.status,'qualified');
 });
 await t.test('额外普通文字必须明确列入装配方案，其他文字的合格关联不能代替',async()=>{
  const project=await f.post('text',{pageId:f.pageId,content:'额外说明'}),extra=project.pages[0].instances.find(n=>n.content==='额外说明');await f.review();
  const snapshot=await f.prepare();assert.notEqual(snapshot.quality.status,'qualified');assert.equal(snapshot.quality.assembly.find(b=>b.batchId===f.full.id).layout.status,'pass');
  await f.post('layers',{pageId:f.pageId,action:'delete',ids:[extra.id]});await f.review();assert.equal((await f.prepare()).quality.status,'qualified');
 });
 await t.test('同一合格版本的额外实例也必须明确列入当前完整方案',async()=>{
  const project=await f.post('place-version',{pageId:f.pageId,operationId:'extra-qualified-instance',componentId:f.bindings[0].componentId,versionId:f.bindings[0].versionId}),extra=project.pages[0].instances.find(n=>!f.applied.project.pages[0].instances.some(old=>old.id===n.id));await f.review();
  const snapshot=await f.prepare();assert.notEqual(snapshot.quality.status,'qualified');assert.equal(snapshot.quality.unreviewed.length,0);
  await f.post('layers',{pageId:f.pageId,action:'delete',ids:[extra.id]});await f.review();assert.equal((await f.prepare()).quality.status,'qualified');
 });
 await t.test('额外未审核图片保持独立待审核状态',async()=>{
  const project=await f.post('import',{pageId:f.pageId,name:'人工图片',png:f.png.toString('base64')}),extra=project.pages[0].instances.find(n=>n.name==='人工图片');await f.review();
  const snapshot=await f.prepare();assert.notEqual(snapshot.quality.status,'qualified');assert.equal(snapshot.quality.unreviewed.some(i=>i.instanceId===extra.id),true);
  await f.post('layers',{pageId:f.pageId,action:'delete',ids:[extra.id]});await f.review();assert.equal((await f.prepare()).quality.status,'qualified');
 });
 await t.test('原PNG缺失保留缺图与质量问题，历史完整审核不能覆盖',async()=>{
  const path=join(f.service.directory(f.p.id),'assets',`${f.bindings[0].versionId}.png`);await rename(path,path+'.unavailable');
  const snapshot=await f.prepare();assert.equal(snapshot.quality.status,'partial');assert.equal(snapshot.layout.layers.find(l=>l.id===f.bindings[0].instanceId).assetStatus,'missing-or-invalid');assert.equal(snapshot.quality.issues.some(i=>i.kind==='asset'&&i.versionId===f.bindings[0].versionId),true);
 });
});
