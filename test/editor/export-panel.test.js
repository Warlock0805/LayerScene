import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage } from '../../test-support/editor-page.js';

test('顶部导出面板显示当前页面、范围及质量，返回保留选择、视图与未提交文字',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-export-panel-')),service=new ProjectService(root);
 let p=await service.create({name:'导出面板',width:720,height:1280});p=await service.addText(p.id,{content:'领取奖励'});await service.save(p.id);
 const {server}=await startTestServer(()=>createEditorServer({root,service,codex:{transport:{async submit(){return {};}}}}));
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const page=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:p.id}),{$}=page;
 await page.click('.instance');const node=$('.instance');$('#text-form').elements.content.value='尚未应用的文字';$('#text-form').oninput({target:$('#text-form').elements.content});$('#viewport').scrollTop=77;
 await page.click('#export-button');
 assert.equal($('#editor').hidden,false);assert.equal($('#page-export').hidden,false);
 assert.match($('#export-scope').textContent,/页面 1.*720.*1280/);assert.match($('#export-quality').textContent,/待审核/);
 assert.equal($('.instance'),node);assert.equal($('#text-form').elements.content.value,'尚未应用的文字');
 await page.click('#export-back');assert.equal($('#workflow-panel').hidden,true);assert.match(node.className,/selected/);assert.equal($('#viewport').scrollTop,77);assert.equal(page.document.activeElement,$('#export-button'));
});
