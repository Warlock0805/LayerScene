import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

test('顶部导出面板显示当前页面、范围及质量，返回保留选择、视图与未提交文字',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-export-panel-')),service=new ProjectService(root);
 let p=await service.create({name:'导出面板',width:720,height:1280});p=await service.addText(p.id,{content:'领取奖励'});await service.save(p.id);
 const {server}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){return {};}}}}));
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const page=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:p.id}),{$}=page;
 await page.click('.instance');const node=$('.instance');$('#text-form').elements.content.value='尚未应用的文字';$('#text-form').oninput({target:$('#text-form').elements.content});$('#viewport').scrollTop=77;
 await page.click('#export-button');
 assert.equal($('#editor').hidden,false);assert.equal($('#page-export').hidden,false);
 assert.match($('#export-scope').textContent,/页面 1.*720.*1280/);assert.match($('#export-quality').textContent,/待审核/);
 assert.equal($('.instance'),node);assert.equal($('#text-form').elements.content.value,'尚未应用的文字');
 await page.click('#export-back');assert.equal($('#workflow-panel').hidden,true);assert.match(node.className,/selected/);assert.equal($('#viewport').scrollTop,77);assert.equal(page.document.activeElement,$('#export-button'));
});

test('导出完成或失败恢复原操作焦点，主动移焦与已关闭会话不被迟到结果抢回',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-export-focus-')),service=new ProjectService(root);
 const p=await service.create({name:'交付焦点',width:160,height:96});await service.addText(p.id,{content:'领取 100'});await service.save(p.id);
 const sent=[],{server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){sent.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),page=await openEditorPage({origin,projectId:p.id,previewPng:png.toString('base64'),nativeFocus:true}),{$}=page;t.after(()=>page.dispose());
 await page.click('#export-button');await page.click('#export-generate');assert.match($('#export-status').textContent,/导出已完成/);assert.equal(page.document.activeElement?.id,'export-generate');
 await page.click('#export-back');await page.click('#export-button');
 let gate=page.delayNextResponse({path:`/api/projects/${p.id}/finish-export`}),running=page.click('#export-generate');await gate.arrived;
 $('#export-back').focus();gate.release();await running;assert.equal(page.document.activeElement?.id,'export-back','用户移焦保留');
 await page.click('#export-back');await page.click('#export-button');
 gate=page.delayNextResponse({path:`/api/projects/${p.id}/finish-export`});running=page.click('#export-generate');await gate.arrived;await page.click('#export-back');gate.release();await running;
 assert.equal(page.document.activeElement?.id,'export-button');assert.equal($('#workflow-panel').hidden,true);
 await page.click('#export-button');await service.addText(p.id,{content:'另一次已保存编辑'});await service.save(p.id);
 await page.click('#export-generate');assert.match($('#export-status').textContent,/导出失败.*工程已变化/);assert.equal($('#export-generate').textContent,'重新核对页面');assert.equal(page.document.activeElement?.id,'export-generate');assert.equal(sent.length,0);
});
