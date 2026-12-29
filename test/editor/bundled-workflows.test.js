import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, cp, symlink, writeFile, readFile, readdir, rename } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createWorkflowRuntime } from '../../src/editor/component-runtime.js';

import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

test('随附版本提供画布组件、换风格、插件的规则和实际执行入口',async()=>{
 const runtime=createWorkflowRuntime();
 const component=await runtime.requireBundledWorkflow('black-white-pair-ui-assets');
 assert.equal(component.version,'black-white-pair-ui-assets-2026-12-21-p1');
 const p0=await runtime.requireWorkflowVersion('black-white-pair-ui-assets-2026-12-21');
 assert.equal(p0.fingerprint,'a1349a97ad03ec12016bec0a745612102855124ba254209514fcb6de049dad2a');
 const history=await runtime.requireWorkflowVersion('black-white-pair-ui-assets-2026-12-16-optimized');
 assert.equal(history.fingerprint,'9e301f7217430cae45fb7bd0d6fabca92900859409aeb4506b1ef8eb04c3b0ba');
 assert.ok(component.files['references/component-identification.md']);
 const style=await runtime.requireBundledWorkflow('change-ui-style');
 assert.ok(style.files['scripts/ui_style_job.py']);
 assert.ok(style.files['scripts/verify_ui_output.py']);
 assert.ok(style.files['references/workflow-state.md']);
 const canvas=await runtime.requireBundledWorkflow('open-canvas');
 for(const [item,fingerprint] of [[style,'55ceaa4d9e11fca38b6db0fd15879ae841051854c928701e93fc5145f20c7656'],
  [canvas,'e8feabb245e09b2e00a0f4f0d542047ef656fadf8a60cb3f69b1ea9414e77f17']]){
  assert.equal(item.version,item===canvas?'open-canvas-2026-12-25':item.name+'-2026-12-21-p1');
  const old=await runtime.requireBundledWorkflow(item.name,{version:item.name+'-2026-12-16',fingerprint});
  assert.notEqual(item.root,old.root);
 }
 const previous=await runtime.requireBundledWorkflow('open-canvas',{version:'open-canvas-2026-12-21-p1',
  fingerprint:'abccc0bcd59b03ff57a6e201f2bdd0a23dc9ca57761fb5df869ffb5b9668e7c5'});
 assert.notEqual(previous.root,canvas.root);
 const archived=await runtime.requireBundledWorkflow('open-canvas',{version:'open-canvas-2026-12-24',
  fingerprint:'dff008c6c7332c4054974433ac9de2d92b7f783a3cc08750adbc0d0c4d515eaa'});
 assert.notEqual(archived.root,canvas.root);
 assert.ok(canvas.files['SKILL.md']);
 for(const item of [component,style,canvas]){
  assert.match(item.fingerprint,/^[0-9a-f]{64}$/);
  assert.equal(item.skillFile,join(item.root,'SKILL.md'));
  assert.deepEqual(await runtime.requireBundledWorkflow(item.name,{...item,root:tmpdir()}),item);
 }
});

async function installation(t){
 const home=await mkdtemp(join(tmpdir(),'ls-install-'));
 t.after(()=>rm(home,{recursive:true,force:true}));
 const root=join(home,'叠境 安装');
 await Promise.all(['package.json','src/editor/installation.js','src/editor/component-runtime.js','src/editor/bundled-workflows.json',
  'resources/component-workflow','resources/style-workflow','plugins/layerscene/skills/open-canvas']
  .map(p=>cp(p,join(root,p),{recursive:true})));
 const load=async path=>(await import(pathToFileURL(join(path,'src/editor/component-runtime.js')))).createWorkflowRuntime;
 return {home,root,load,runtime:(await load(root))()};
}

test('任务绑定目录拒绝以相同内容的个人规则目录替换随附引用',async t=>{
 const {home,runtime}=await installation(t);
 const source=await runtime.requireBundledWorkflow('black-white-pair-ui-assets');
 const refs=join(source.root,'references'),personal=join(home,'skills',source.name,'references');
 await mkdir(join(home,'skills',source.name),{recursive:true});
 await rename(refs,personal);
 await symlink(personal,refs,process.platform==='win32'?'junction':'dir');
 await assert.rejects(runtime.requireBundledWorkflow(source.name,source),/链接|独立目录/);
});

test('缺件、内容篡改和伪造清单仅阻止该版本，恢复文件后可继续核对原请求',async t=>{
 const {root,runtime}=await installation(t);
 const name='change-ui-style',style=await runtime.requireBundledWorkflow(name);
 const script=join(style.root,'scripts/ui_style_job.py');
 const original=await readFile(script);
 await rename(script,join(root,'original'));
 await assert.rejects(runtime.requireBundledWorkflow(name,style),/ui_style_job.py.*缺失.*恢复/);
 await writeFile(script,'changed');
 await assert.rejects(runtime.requireBundledWorkflow(name,style),/ui_style_job.py.*摘要/);
 const manifest=join(root,'src/editor/bundled-workflows.json'),saved=await readFile(manifest);
 const fake=JSON.parse(saved);
 fake[name].folder='.';
 fake[name].files={};
 fake[name].fingerprint='44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a';
 await writeFile(manifest,JSON.stringify(fake));
 await assert.rejects(runtime.requireBundledWorkflow(name),/清单|指纹/);
 assert.ok(await runtime.requireBundledWorkflow('open-canvas'));
 await writeFile(manifest,saved);await writeFile(script,original);
 assert.deepEqual(await runtime.requireBundledWorkflow(name,style),style);
 await assert.rejects(runtime.requireBundledWorkflow(name,{...style,version:'旧版本'}),/旧版本.*恢复/);
 const component=await runtime.requireBundledWorkflow('black-white-pair-ui-assets');
 await rename(component.skillFile,component.skillFile+'.old');
 await assert.rejects(runtime.requireBundledWorkflow(component.name),/SKILL.md.*恢复/);
});

test('依赖检查分别报告受损规则、解释器、插件工具及未经核实的宿主能力',async t=>{
 const {root,load,runtime}=await installation(t);
 const style=await runtime.requireBundledWorkflow('change-ui-style');
 const script=join(style.root,'scripts/ui_style_job.py');
 await rename(script,join(root,'job-backup'));
 const inspectCanvasPlugin=async()=>({version:'0.1.1',imageEdit:{status:'blocked',message:'缺少图版改图工具'},observation:{status:'ready',message:'工具已核实'}});
 const options={inspectCanvasPlugin,python:'missing',runProcess:async()=>{throw new Error('无法运行 Python');}};
 const trial=(await load(root))(options);
 const status=await trial.settingsStatus();
 const rule=name=>status.workflows.find(item=>item.name===name);
 assert.equal(rule('black-white-pair-ui-assets').ready,true);
 assert.equal(rule('open-canvas').ready,true);
 assert.match(rule('change-ui-style').message,/换风格.*ui_style_job.py.*恢复/);
 assert.equal(status.checks.find(x=>x.id==='python').ready,false);
 const ability=id=>status.capabilities.find(x=>x.id===id);
 assert.equal(ability('observation').status,'ready');
 assert.match(ability('imageEdit').message,/缺少图版改图工具/);
 for(const id of ['analysis','imageGeneration','delegation'])assert.equal(ability(id).status,'unknown');
 await rename(join(root,'job-backup'),script);
 assert.ok((await trial.settingsStatus()).workflows.every(item=>item.ready));
});

async function serve(t,home,runtime){
 const server=createEditorServer({root:join(home,'工程'),componentOptions:{runtime}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const origin='http://127.0.0.1:'+server.address().port;
 const token=/name="editor-token" content="([^"]+)"/.exec(await (await fetch(origin)).text())[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.ok(response.ok,path+" "+response.status);
  return response.json();
 };
 return {origin,call};
}

test('个人 Skill 为空、冲突和安装迁移，工程重开后引用相同规则，损坏时保留原图与导入请求',async t=>{
 const {root,home,load}=await installation(t);
 const previous=process.env.CODEX_HOME;
 t.after(()=>{if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous;});
 const start=async(path,user)=>{
  process.env.CODEX_HOME=join(home,user);
  const skills=join(process.env.CODEX_HOME,'skills');
  await mkdir(skills,{recursive:true});
  if(user==='冲突')for(const name of ['open-canvas','change-ui-style','black-white-pair-ui-assets']){
   await mkdir(join(skills,name));
   await writeFile(join(skills,name,'SKILL.md'),'旧版');
  }
  const runtime=(await load(path))({python:'missing',runProcess:async()=>{throw new Error('没有解释器');}});
  return serve(t,home,runtime);
 };
 const first=await start(root,'空目录');
 const project=await first.call('/api/projects',{name:'迁移验证',width:128,height:128});
 const base='/api/projects/'+project.id;
 const png=await readFile('test/fixtures/panel.png');
 const {batch}=await first.call(base+'/image-import-batches',{operationId:'offline-original',sourceKind:'files',entries:[{id:'png',name:'panel.png',relativePath:'panel.png',size:png.length}]});
 await first.call(base+'/image-import-items',{batchId:batch.id,itemId:'png',base64:png.toString('base64')});
 await first.call(base+'/save',{});
 const before=await first.call('/api/image-runtime');
 assert.deepEqual(await readdir(join(home,'空目录','skills')),[]);
 const moved=join(home,'新位置');await rename(root,moved);
 const second=await start(moved,'冲突');
 await second.call(base+'/open',{});
 const after=await second.call('/api/image-runtime?projectId='+project.id);
 assert.deepEqual(after.workflows,before.workflows);
 assert.ok(after.workflows.every(w=>w.ready));
 assert.equal(after.capabilities.find(c=>c.id==='analysis').status,'blocked');
 const broken=join(moved,'resources/style-workflow/change-ui-style-2026-12-21-p1/references/workflow-state.md');
 await writeFile(broken,'已改变');
 const status=await second.call('/api/image-runtime');
 assert.match(status.workflows.find(w=>!w.ready).message,/workflow-state.md.*摘要/);
 await second.call(base+'/save',{});
 const third=await serve(t,home,(await load(moved))({python:'missing'}));
 await third.call(base+'/open',{});
 const reopened=await third.call(base);
 assert.equal(reopened.imageImport.batches[0].id,batch.id);
 assert.equal(reopened.imageImport.batches[0].items[0].status,'imported');
 assert.equal(reopened.pages.length,2);
 assert.equal(reopened.componentGeneration?.tasks?.length??0,0);
 for(const name of ['open-canvas','change-ui-style','black-white-pair-ui-assets']){
  const dir=join(home,'冲突/skills',name);
  assert.deepEqual(await readdir(dir),['SKILL.md']);
  assert.equal(await readFile(join(dir,'SKILL.md'),'utf8'),'旧版');
 }
});

test('更多显示随附版本、受影响操作与修复路径，返回后仍在原工程，重新检查不派发任务',async t=>{
 const {home,root,load,runtime}=await installation(t);
 const style=await runtime.requireBundledWorkflow('change-ui-style');
 const missing=join(style.root,'scripts/verify_ui_output.py');
 await rename(missing,join(root,'verify-backup'));
 const offline=(await load(root))({python:'missing',runProcess:async()=>{throw new Error('无法运行 Python');}});
 const {origin,call}=await serve(t,home,offline);
 const project=await call('/api/projects',{name:'离线副本',width:128,height:128});
 const page=await openEditorPage({origin,projectId:project.id});
 t.after(()=>page.dispose());
 if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 page.$('#project-more').open=true;
 assert.match(await (await fetch(origin)).text(),/>随附工作流与图片依赖<\/button>/);
 await page.click('#runtime-settings-button');
 const rows=()=>page.$('#runtime-settings-checks').children.map(n=>n.textContent).join(' ');
 assert.match(rows(),/换风格.*verify_ui_output.py.*恢复/);
 assert.match(rows(),/独立委派.*待核对/);
 assert.match(rows(),/Python.*受影响/);
 assert.match(rows(),/black-white-pair-ui-assets.*ef6dd213/);
 await page.click('#runtime-settings-back');
 assert.equal(page.$('#project-title').textContent,project.name);
 await rename(join(root,'verify-backup'),missing);
 await page.click('#runtime-settings-button');
 await page.click('#runtime-settings-check');
 assert.match(rows(),/换风格与历史复核.*完整/);
 assert.doesNotMatch(rows(),/verify_ui_output.py/);
 await page.click('#runtime-settings-back');
 const saved=await call('/api/projects/'+project.id);
 assert.equal(saved.componentGeneration?.tasks?.length??0,0);
});

test('分发范围只含入口、引用规则和执行校验脚本，随附文档与换风格自检依赖均可定位',async()=>{
 const runtime=createWorkflowRuntime();
 for(const name of ['black-white-pair-ui-assets','change-ui-style','open-canvas']){
  const {root,files}=await runtime.requireBundledWorkflow(name);
  const paths=Object.keys(files).sort();
  for(const path of paths){
   assert.match(path,/^(SKILL\.md|references\/[\w-]+\.md|scripts\/[\w-]+\.py)$/);
   if(!path.endsWith('.md'))continue;
   const text=await readFile(join(root,path),'utf8');
   for(const [ref] of text.matchAll(/(?:references\/[\w-]+\.md|scripts\/[\w-]+\.py)/g))
    assert.ok(files[ref],path+' 引用缺失 '+ref);
  }
  if(name==='change-ui-style'){
   const shipped=await readdir(root,{recursive:true,withFileTypes:true});
   const actual=shipped.filter(e=>e.isFile()).map(e=>relative(root,join(e.parentPath,e.name)).replaceAll('\\','/')).sort();
   assert.deepEqual(actual,paths);
   for(const entry of ['ui_workflow','workflow_self_test'])assert.ok(files['scripts/'+entry+'.py'],entry);
  }
 }
});

test('只损坏随附规则时不重装图片环境，不加载未登记的换风格脚本',async t=>{
 const {root,load,runtime}=await installation(t);
 const style=await runtime.requireBundledWorkflow('change-ui-style');
 await writeFile(join(style.root,'scripts/unlisted.py'),'print(0)');
 await assert.rejects(runtime.requireBundledWorkflow('change-ui-style'),/unlisted.py.*未登记/);
 const trial=(await load(root))({skillRoot:join(root,'missing'),runProcess:async(command,args)=>{
  if(args.includes('pip')||args.includes('venv'))throw new Error('错误地尝试安装');
  return JSON.stringify({python:[3,12,0],executable:command,pillow:'10.3.0',capabilities:true,jpeg:true,webp:true});
 }});
 const result=await trial.prepareSettings();
 assert.doesNotMatch(result.operation.message,/错误地尝试安装/);
 assert.match(result.operation.message,/规则/);
});
