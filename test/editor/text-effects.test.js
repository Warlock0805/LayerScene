import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { startTestServer } from '../../test-support/test-server.js';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import { createCodexEditing } from '../../src/editor/codex-editing.js';
import { renderTextMarkup } from '../../public/editor/text-renderer.js';

const effects = {fontWeight:900, gradient:{startColor:'#fff0a0',endColor:'#ffb62e',angle:180},stroke:{width:3,color:'#5b2b14'},shadow:{offsetX:0,offsetY:4,blur:1,color:'#41200e'}};

test('文字效果可独立编辑、改字、撤销、保存重开与关闭，底板保持原始字节', async t => {
  const root=await mkdtemp(join(tmpdir(),'ls-text-effects-'));t.after(()=>rm(root,{recursive:true,force:true}));
  let service=new ProjectService(root),p=await service.create({name:'奖励文字',width:720,height:960});
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));p=await service.importPng(p.id,{bytes:png});const version=p.versions[0];
  p=await service.addText(p.id,{content:'领取奖励'});const layer=p.pages[0].instances.at(-1);
  p=await service.updateText(p.id,layer.id,{style:effects});assert.deepEqual(p.pages[0].instances.at(-1).style,{...layer.style,...effects});
  p=await service.updateText(p.id,layer.id,{content:'奖励已领取',style:{fontSize:48}});assert.deepEqual(p.pages[0].instances.at(-1).style.stroke,effects.stroke);assert.deepEqual(p.pages[0].instances.at(-1).style.gradient,effects.gradient);
  p=await service.undo(p.id);assert.equal(p.pages[0].instances.at(-1).content,'领取奖励');assert.deepEqual(p.pages[0].instances.at(-1).style.shadow,effects.shadow);
  p=await service.redo(p.id);await service.save(p.id);service=new ProjectService(root);const reopened=await service.open(p.id);assert.deepEqual(reopened.pages[0].instances.at(-1),p.pages[0].instances.at(-1));
  assert.deepEqual(await service.asset(p.id,version.id),png);
  const off=await service.updateText(p.id,layer.id,{style:{gradient:null,stroke:null,shadow:null,fontWeight:400}});assert.equal(off.pages[0].instances.at(-1).style.gradient,null);assert.equal(off.pages[0].instances.at(-1).style.color,'#ffffff');
});

test('非法效果数值与颜色整体拒绝，调用方不能在更新后绕过编辑修改效果',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ls-text-effects-invalid-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const service=new ProjectService(root);let p=await service.create({name:'校验',width:500,height:500});p=await service.addText(p.id,{content:'保留'});const layer=p.pages[0].instances[0];
  for(const style of [{gradient:{...effects.gradient,angle:361}},{gradient:{...effects.gradient,startColor:'#fff;display:none'}},{gradient:{startColor:'#ffffff'}},{stroke:{width:-1,color:'#123456'}},{stroke:{width:21,color:'#123456'}},{shadow:{...effects.shadow,offsetX:101}},{shadow:{...effects.shadow,offsetY:-101}},{shadow:{...effects.shadow,blur:101}},{shadow:{...effects.shadow,blur:NaN}},{shadow:{...effects.shadow,color:'url(https://example.com)'}},{shadow:{...effects.shadow,extra:1}},{fontWeight:800}]){
    await assert.rejects(service.updateText(p.id,layer.id,{content:'不得写入',style}),/文字/);assert.deepEqual(service.current(p.id).pages[0].instances[0],layer);
  }
  const changes=structuredClone(effects);await service.updateText(p.id,layer.id,{style:changes});changes.stroke.color='#ffffff';assert.equal(service.current(p.id).pages[0].instances[0].style.stroke.color,'#5b2b14');
});

test('Codex文字效果候选、采用、冲突保护和导出布局保留效果，普通文字仍可编辑',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ls-text-effects-candidate-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const service=new ProjectService(root);let p=await service.create({name:'候选',width:500,height:500});p=await service.addText(p.id,{content:'奖励'});const layer=p.pages[0].instances[0],pageId=p.pages[0].id,hooks=createCodexEditing(service);
  const make=async requestId=>{const record={requestId,text:'暖黄渐变深棕描边短阴影',...await hooks.prepareRequest({context:{projectId:p.id,pageId,instanceId:layer.id,inputRevision:service.current(p.id).revision,targetSnapshot:structuredClone(service.current(p.id).pages[0].instances[0])}})};return hooks.completeRequest(record,{result:{...Object.fromEntries(['projectId','pageId','instanceId','inputRevision','targetVersion'].map(k=>[k,record.context[k]])),commands:[{type:'updateText',changes:{style:effects}}]}});};
  const made=await make('effect-candidate');assert.equal(made.status,'candidate');assert.deepEqual(made.candidate.preview.style.stroke,effects.stroke);assert.equal(service.current(p.id).pages[0].instances[0].style.stroke,undefined);
  p=await service.adoptCandidate(p.id,{candidateId:made.candidateId});const expected=p.pages[0].instances[0].style;
  const snapshot=await service.preparePageExport(p.id,{pageId,revision:p.revision});assert.equal(snapshot.assets.length,0);assert.equal(snapshot.layout.layers[0].type,'text');assert.deepEqual(snapshot.layout.layers[0].style,expected);
  const markup=renderTextMarkup(snapshot.layout.layers[0]);assert.match(markup,/linear-gradient\(180deg, #fff0a0, #ffb62e\)/);assert.match(markup,/-webkit-text-stroke:3px #5b2b14/);assert.match(markup,/text-shadow:0px 4px 1px #41200e/);assert.match(markup,/overflow:visible/);assert.ok(markup.indexOf('text-outline')<markup.indexOf('text-fill'));
  const late=await make('late-effect');await service.updateText(p.id,layer.id,{content:'用户新文案'});await assert.rejects(service.adoptCandidate(p.id,{candidateId:late.candidateId}),/已有新编辑/);assert.deepEqual(service.current(p.id).pages[0].instances[0].style,expected);
  const safe=renderTextMarkup({...layer,content:'<img onerror="bad">',style:{...layer.style,fontFamily:'a";color:red;/*\\'}});assert.ok(!safe.includes('<img'));assert.match(safe,/&lt;img/);assert.match(safe,/font-family:&quot;a\\&quot;;color:red;/);
});

test('属性入口可以设置和关闭效果，画布保留前景填色与后景描边阴影且改字保留效果',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ls-text-effects-ui-')),service=new ProjectService(root);
  let p=await service.create({name:'奖励',width:720,height:960});p=await service.addText(p.id,{content:'领取奖励'});await service.save(p.id);
  const {server,origin}=await startTestServer(()=>createEditorServer({root,service}));t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
  const page=await openEditorPage({origin,projectId:p.id}),{$}=page;await page.click('.instance');const form=$('#text-form'),f=form.elements;
  assert.ok(f.gradientEnabled,'文字属性应有渐变开关');
  Object.assign(f.gradientEnabled,{value:'on'});f.gradientStart.value='#fff0a0';f.gradientEnd.value='#ffb62e';f.gradientAngle.value='180';
  f.strokeEnabled.value='on';f.strokeWidth.value='3';f.strokeColor.value='#5b2b14';f.shadowEnabled.value='on';f.shadowX.value='0';f.shadowY.value='4';f.shadowBlur.value='1';f.shadowColor.value='#41200e';f.fontWeight.value='900';
  await form.onsubmit({target:form,preventDefault(){}});await page.idle();
  const style=service.current(p.id).pages[0].instances[0].style;assert.deepEqual(style,{...p.pages[0].instances[0].style,...effects});
  assert.equal($('.text-fill').style.backgroundImage,'linear-gradient(180deg, #fff0a0, #ffb62e)');assert.equal($('.text-fill').style.textShadow,'none');assert.equal($('.text-outline').style.webkitTextStroke,'3px #5b2b14');assert.equal($('.text-outline').style.textShadow,'0px 4px 1px #41200e');assert.equal($('.text-content').style.overflow,'visible');
  $('.instance').ondblclick({stopPropagation(){}});$('#inline-text-content').value='今日奖励';await page.click('#inline-text-apply');assert.deepEqual(service.current(p.id).pages[0].instances[0].style,style);
  f.gradientEnabled.value='off';f.strokeEnabled.value='off';f.shadowEnabled.value='off';await form.onsubmit({target:form,preventDefault(){}});await page.idle();assert.equal($('.text-outline'),null);assert.equal($('.text-fill').style.color,'#ffffff');
});
