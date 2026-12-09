import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createEditorServer} from '../../src/editor/server.js';
import {openDataLocation} from '../../src/editor/data-location.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t,{runProcess=async()=>{throw Object.assign(new Error('解释器不存在'),{code:'ENOENT'});},useDataLocation=false,...options}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-runtime-settings-'));
 const dataLocation=useDataLocation?await openDataLocation({env:{LOCALAPPDATA:join(root,'user')},platform:'win32',userHome:root,installationRoot:join(root,'program')}):undefined;
 const runtimeOptions={python:'missing-python',runtimeDirectory:join(root,'runtime'),configFile:join(root,'private','image-runtime.json'),runProcess:runProcess??undefined,...options};
 const servers=[];async function start(){const server=createEditorServer({root:dataLocation?.root??join(root,'projects'),dataLocation,componentOptions:{runtimeOptions}});servers.push(server);await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];return {origin,async call(path,body){const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,value:await response.json()};}};}
 t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(root,{recursive:true,force:true});});
 return {root,runtimeOptions,dataLocation,start,...await start()};
}

test('首次使用从设置入口看到Python安装引导，选择兼容解释器后重启保留且可返回工程画布',async t=>{
 let mutations=0;
 const f=await fixture(t,{runProcess:async(command,args)=>{if(args.includes('venv')||args.includes('pip'))mutations++;if(command==='missing-python')throw new Error('解释器不存在');return JSON.stringify({python:[3,12,8],executable:command,pillow:'10.3.0',capabilities:true,jpeg:true,webp:true});}});
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 assert.ok(page.$('#runtime-settings-button'),'首次使用无需打开工程即可准备图片依赖');
 await page.click('#runtime-settings-button');
 assert.match(page.$('#runtime-settings-status').textContent,/Python/);
 assert.equal(page.$('#runtime-python-download').href,'https://www.python.org/downloads/');
 assert.match(page.$('#runtime-python-guide').textContent,/3\.12.*安装.*重新检查/);
 page.$('#runtime-python-path').value=join(f.root,'个人 Python','python.exe');
 await page.click('#runtime-python-select');assert.match(page.$('#runtime-settings-status').textContent,/已就绪/);
 assert.equal(mutations,0);
 const restarted=await f.start();const status=await restarted.call('/api/image-runtime');assert.equal(status.value.ready,true);assert.equal(status.value.dependencies.python.executable,join(f.root,'个人 Python','python.exe'));
 await page.click('#runtime-settings-back');assert.equal(page.$('#runtime-settings').hidden,true);assert.equal(page.$('#home').hidden,false);
 const {value:project}=await f.call('/api/projects',{name:'本地工作',width:128,height:128});const work=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>work.dispose());await work.click('#runtime-settings-button');await work.click('#runtime-settings-back');assert.equal(work.$('#editor').hidden,false);assert.equal(work.$('#project-title').textContent,'本地工作');
});

test('两个准备请求共享一次安装，页面展示下载进度且失败可重试，解释器选择失败保留已有设置',async t=>{
 let installed=false,attempts=0,arrive,release;const started=new Promise(r=>arrive=r),gate=new Promise(r=>release=r);t.after(()=>release());
 let f;f=await fixture(t,{python:join(tmpdir(),'compatible-python.exe'),runProcess:async(command,args)=>{
  if(args.includes('venv')){attempts++;await mkdir(join(f.root,'runtime',process.platform==='win32'?'Scripts':'bin'),{recursive:true});await writeFile(join(f.root,'runtime',process.platform==='win32'?'Scripts/python.exe':'bin/python'),'受控解释器边界');return '';}
  if(args.includes('pip')){assert.ok(args.includes('--require-virtualenv'));assert.ok(args.includes('Pillow==10.3.0'));if(attempts===1){arrive();await gate;throw new Error('network connection timeout');}installed=true;return '';}
  if(command.includes('invalid'))return JSON.stringify({python:[3,9,0],executable:command,pillow:null,capabilities:false});
  const managed=command.includes('runtime');return JSON.stringify({python:[3,12,8],executable:command,pillow:installed&&managed?'10.3.0':null,capabilities:installed&&managed,jpeg:installed&&managed,webp:installed&&managed});
 }});
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());await page.click('#runtime-settings-button');
 const pending=page.click('#runtime-settings-prepare');await started;const second=f.call('/api/image-runtime/prepare',{});second.catch(()=>{});await new Promise(r=>setTimeout(r,30));
 const changing=await f.call('/api/image-runtime/python',{executable:join(f.root,'other-python.exe')});assert.equal(changing.status,409);
 const status=await f.call('/api/image-runtime');assert.equal(status.value.operation.phase,'downloading');await page.advanceTimers(400);assert.match(page.$('#runtime-settings-status').textContent,/下载.*Pillow/);
 release();await pending;assert.equal((await second).value.ready,false);assert.match(page.$('#runtime-settings-status').textContent,/网络下载失败.*重试/);assert.equal(attempts,1);
 await page.click('#runtime-settings-prepare');assert.match(page.$('#runtime-settings-status').textContent,/已就绪/);assert.equal(attempts,2);
 const saved=await f.call('/api/image-runtime/python',{executable:join(f.root,'python.exe')});assert.equal(saved.status,200);const file=await readFile(f.runtimeOptions.configFile,'utf8');
 const bad=await f.call('/api/image-runtime/python',{executable:join(f.root,'invalid.exe')});assert.equal(bad.status,422);assert.match(bad.value.error,/版本不兼容/);assert.equal(await readFile(f.runtimeOptions.configFile,'utf8'),file);
 await page.click('#runtime-settings-back');assert.equal(page.$('#home').hidden,false);
});

test('批量导入和组件面板进入同一依赖设置，返回后保留原面板和待导入选择',async t=>{
 const f=await fixture(t),{value:project}=await f.call('/api/projects',{name:'图片环境入口',width:128,height:128});
 const page=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>page.dispose());
 await page.click('#project-restyle-button');const input=page.$('#batch-import-files');input.files=[{name:'待导入.jpg',size:100}];input.onchange();
 page.$('#batch-import-settings').open=true;
 await page.click('#batch-import-decoder');assert.equal(page.$('#runtime-settings').hidden,false);assert.match(page.$('#runtime-settings-checks').children.map(n=>n.textContent).join(' '),/JPEG.*透明合成.*随附组件规则/);
 await page.click('#runtime-settings-back');assert.equal(page.$('#batch-image-import').hidden,false);assert.match(page.$('#batch-import-selection').textContent,/已选择 1 \/ 1/);
 await page.click('#batch-import-back');await page.click('#generation-button');
 await page.click('#generation-prepare-dependencies');assert.equal(page.$('#runtime-settings').hidden,false);await page.click('#runtime-settings-back');assert.equal(page.$('#component-generation').hidden,false);
 await page.click('#generation-back');assert.equal(page.$('#editor').hidden,false);const saved=await f.call(`/api/projects/${project.id}/save`,{});assert.equal(saved.status,200);
});

test('选择完整兼容的个人环境优先复用，旧工具环境存在时也不修改个人解释器',async t=>{
 let installs=0;const f=await fixture(t,{runProcess:async(command,args)=>{if(args.includes('venv')||args.includes('pip'))installs++;return JSON.stringify({python:[3,13,0],executable:command,pillow:'12.0.0',capabilities:true,jpeg:true,webp:true});}});
 const managed=join(f.runtimeOptions.runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');await mkdir(join(managed,'..'),{recursive:true});await writeFile(managed,'原工具解释器');
 const personal=join(f.root,'个人环境','python.exe'),selected=await f.call('/api/image-runtime/python',{executable:personal});assert.equal(selected.status,200);assert.equal(selected.value.dependencies.python.executable,personal);
 assert.equal((await f.call('/api/image-runtime/prepare',{})).value.ready,true);assert.equal(installs,0);assert.equal(await readFile(managed,'utf8'),'原工具解释器');
});

for(const damaged of ['无法启动','版本过旧'])test(`旧工具解释器${damaged}时选择裸Python后可重试准备，失败保留配置且不修改个人环境`,async t=>{
 let f,managed,installed=false,attempts=0;
 f=await fixture(t,{runProcess:async(command,args)=>{
  if(args.includes('venv')){assert.equal(command,personal);assert.equal(args.at(-1),f.runtimeOptions.runtimeDirectory);attempts++;return '';}
  if(args.includes('pip')){assert.equal(command,managed);if(attempts===1)throw new Error('network download failed');installed=true;await writeFile(managed,'已准备的工具解释器');return '';}
  if(command===managed&&!installed){if(damaged==='无法启动')throw new Error('损坏的工具解释器无法启动');return JSON.stringify({python:[3,9,0],executable:command,pillow:null,capabilities:false,jpeg:false,webp:false});}
  const ready=command===managed&&installed;return JSON.stringify({python:[3,12,8],executable:command,pillow:ready?'10.3.0':null,capabilities:ready,jpeg:ready,webp:ready});
 }});
 managed=join(f.runtimeOptions.runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');await mkdir(join(managed,'..'),{recursive:true});await writeFile(managed,'原工具解释器');
 const personal=join(f.root,'个人 Python','python.exe');await mkdir(join(personal,'..'),{recursive:true});await writeFile(personal,'个人解释器原字节');
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());await page.click('#runtime-settings-button');page.$('#runtime-python-path').value=personal;await page.click('#runtime-python-select');
 const configured=await readFile(f.runtimeOptions.configFile,'utf8');assert.equal(JSON.parse(configured).python,personal);
 await page.click('#runtime-settings-prepare');assert.equal(attempts,1);assert.match(page.$('#runtime-settings-status').textContent,/网络下载失败.*重试/);assert.equal(await readFile(f.runtimeOptions.configFile,'utf8'),configured);
 await page.click('#runtime-settings-prepare');assert.equal(attempts,2);assert.match(page.$('#runtime-settings-status').textContent,/已就绪/);
 const restarted=await f.start(),status=await restarted.call('/api/image-runtime');assert.equal(status.value.ready,true);assert.equal(status.value.selectedPython,personal);assert.equal(status.value.dependencies.python.executable,managed);
 assert.equal(await readFile(personal,'utf8'),'个人解释器原字节');assert.equal(await readFile(f.runtimeOptions.configFile,'utf8'),configured);
 await page.click('#runtime-settings-back');assert.equal(page.$('#home').hidden,false);
});

test('运行目录权限不足和解码能力缺失分别反馈，规则缺失不阻止图片依赖检查',async t=>{
 const f=await fixture(t,{runProcess:async(command,args)=>{if(args.includes('venv'))throw new Error('EACCES 目录只读');return JSON.stringify({python:[3,12,0],executable:command,pillow:null,capabilities:false,jpeg:false,webp:false});}});
 const prepared=await f.call('/api/image-runtime/prepare',{});assert.equal(prepared.value.ready,false);assert.match(prepared.value.operation.message,/目录权限不足.*重试/);
 const withoutRules=await fixture(t,{skillRoot:join(f.root,'missing-workflow'),runProcess:async command=>JSON.stringify({python:[3,12,0],executable:command,pillow:'10.3.0',capabilities:true,jpeg:false,webp:false})});
 const status=await withoutRules.call('/api/image-runtime');assert.equal(status.value.checks.find(c=>c.id==='python').ready,true);assert.equal(status.value.checks.find(c=>c.id==='workflow').ready,false);assert.equal(status.value.checks.find(c=>c.id==='decoder').ready,false);assert.match(status.value.decoder.error,/JPEG\/WebP/);
});

test('安装引导完成后准备会重新检测解释器，旧的缺失结果不会阻止继续',async t=>{
 let available=false,installs=0;const f=await fixture(t,{runProcess:async(command,args)=>{if(args.includes('venv')||args.includes('pip'))installs++;if(!available)throw new Error('Python未安装');return JSON.stringify({python:[3,12,8],executable:command,pillow:'10.3.0',capabilities:true,jpeg:true,webp:true});}});
 assert.equal((await f.call('/api/image-runtime')).value.ready,false);available=true;
 const prepared=await f.call('/api/image-runtime/prepare',{});assert.equal(prepared.value.ready,true);assert.equal(prepared.value.operation.phase,'ready');assert.equal(installs,0);
});

test('解释器验证进行中拒绝其他标签更换和准备，保存失败保留当前选择与持久配置',async t=>{
 let arrive,release,slow=false;const started=new Promise(r=>arrive=r),gate=new Promise(r=>release=r);t.after(()=>release());
 const f=await fixture(t,{runProcess:async(command,args)=>{assert.ok(!args.includes('venv')&&!args.includes('pip'));if(slow&&command.endsWith('next-python.exe')){slow=false;arrive();await gate;}return JSON.stringify({python:[3,12,8],executable:command,pillow:'10.3.0',capabilities:true,jpeg:true,webp:true});}});
 const original=join(f.root,'original-python.exe');await f.call('/api/image-runtime/python',{executable:original});const originalFile=await readFile(f.runtimeOptions.configFile,'utf8');slow=true;
 const selecting=f.call('/api/image-runtime/python',{executable:join(f.root,'next-python.exe')});selecting.catch(()=>{});await started;
 const other=await f.call('/api/image-runtime/python',{executable:join(f.root,'other-python.exe')});assert.equal(other.status,409);assert.match(other.value.error,/解释器.*验证|设置.*进行/);
 const prepare=await f.call('/api/image-runtime/prepare',{});assert.equal(prepare.status,409);assert.equal(await readFile(f.runtimeOptions.configFile,'utf8'),originalFile);
 release();assert.equal((await selecting).status,200);const nextConfig=await readFile(f.runtimeOptions.configFile,'utf8');assert.equal(JSON.parse(nextConfig).python,join(f.root,'next-python.exe'));
 const privateDirectory=join(f.root,'private'),retainedDirectory=join(f.root,'private-retained');await rename(privateDirectory,retainedDirectory);await writeFile(privateDirectory,'受控不可写目录边界');
 const failed=await f.call('/api/image-runtime/python',{executable:join(f.root,'last-python.exe')});assert.equal(failed.status,503);assert.match(failed.value.error,/未保存.*配置目录不可写/);assert.equal((await f.call('/api/image-runtime')).value.selectedPython,join(f.root,'next-python.exe'));
 await rm(privateDirectory);await rename(retainedDirectory,privateDirectory);assert.equal(await readFile(f.runtimeOptions.configFile,'utf8'),nextConfig);const restarted=await f.start();assert.equal((await restarted.call('/api/image-runtime')).value.selectedPython,join(f.root,'next-python.exe'));
});

test('自动发现时填写已核实的解释器完整路径，检查和轮询保留用户待保存输入',async t=>{
 const actual=join(tmpdir(),'真实 Python','python.exe'),f=await fixture(t,{runProcess:async()=>JSON.stringify({python:[3,12,8],executable:actual,pillow:'10.3.0',capabilities:true,jpeg:true,webp:true})});
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());await page.click('#runtime-settings-button');assert.equal(page.$('#runtime-python-path').value,actual);
 page.$('#runtime-python-path').value=join(f.root,'待保存解释器.exe');await page.click('#runtime-settings-check');assert.equal(page.$('#runtime-python-path').value,join(f.root,'待保存解释器.exe'));
});

test('工程数据位置暂不可用时仍可独立进入本机依赖设置并返回',async t=>{
 const f=await fixture(t,{useDataLocation:true});await rm(f.dataLocation.root,{recursive:true,force:true});assert.equal((await f.call('/api/projects')).status,503);
 assert.equal((await f.call('/api/image-runtime')).status,200);
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());await page.click('#runtime-settings-button');assert.match(page.$('#runtime-settings-checks').children.map(n=>n.textContent).join(' '),/基础 Python/);await page.click('#runtime-settings-back');assert.equal(page.$('#home').hidden,false);
});

test('运行依赖弹窗隔离背景并恢复原inert状态，初始焦点与双向Tab和Escape只作用于弹窗',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,nativeFocus:true});t.after(()=>page.dispose());
 const header=page.$('header'),home=page.$('#home'),retained=page.$('#portable-home');header.inert=home.inert=false;retained.inert=true;
 await page.click('#runtime-settings-button');assert.equal(header.inert,true);assert.equal(home.inert,true);assert.equal(retained.inert,true);assert.equal(page.document.activeElement.id,'runtime-settings-back');
 const press=(key,shiftKey=false)=>{let prevented=false;page.$('#runtime-settings').onkeydown({key,shiftKey,preventDefault(){prevented=true;},stopPropagation(){}});return prevented;};
 assert.equal(press('Tab',true),true);assert.equal(page.document.activeElement.id,'runtime-settings-prepare');assert.equal(press('Tab'),true);assert.equal(page.document.activeElement.id,'runtime-settings-back');
 assert.equal(press('Tab'),true);assert.equal(page.document.activeElement.id,'runtime-python-download');press('Escape');
 assert.equal(page.$('#runtime-settings').hidden,true);assert.equal(header.inert,false);assert.equal(home.inert,false);assert.equal(retained.inert,true);assert.equal(page.document.activeElement.id,'runtime-settings-button');
});

test('验证失败后恢复被禁用控件的焦点，等待期间主动编辑输入则保留当前焦点和内容',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,nativeFocus:true});t.after(()=>page.dispose());await page.click('#runtime-settings-button');page.$('#runtime-python-path').value='not-a-path';
 const validation=page.delayNextResponse({path:'/api/image-runtime/python'}),validating=page.click('#runtime-python-select');await validation.arrived;assert.equal(page.$('#runtime-python-select').disabled,true);validation.release();await validating;
 assert.equal(page.$('#runtime-python-select').disabled,false);assert.equal(page.document.activeElement.id,'runtime-python-select');assert.equal(page.$('#runtime-python-path').value,'not-a-path');
 await page.click('#runtime-settings-check');assert.equal(page.$('#runtime-settings-check').disabled,false);assert.equal(page.document.activeElement.id,'runtime-settings-check');
 const checking=page.delayNextResponse({path:'/api/image-runtime',method:'GET'}),pending=page.click('#runtime-settings-check');await checking.arrived;page.$('#runtime-python-path').focus();page.$('#runtime-python-path').value='继续编辑的解释器路径';checking.release();await pending;
 assert.equal(page.document.activeElement.id,'runtime-python-path');assert.equal(page.$('#runtime-python-path').value,'继续编辑的解释器路径');await page.click('#runtime-settings-back');assert.equal(page.document.activeElement.id,'runtime-settings-button');
});

test('从缺失环境选择已有真实解释器后恢复JPEG和WebP导入、透明处理并保持原始图片字节',async t=>{
 const f=await fixture(t,{runProcess:null}),{value:project}=await f.call('/api/projects',{name:'原图保护',width:128,height:128}),base=`/api/projects/${project.id}`;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),jpg=await readFile(new URL('../fixtures/import-sample.jpg',import.meta.url)),webp=await readFile(new URL('../fixtures/import-sample.webp',import.meta.url));
 const {value:batch}=await f.call(base+'/image-import-batches',{operationId:'runtime-originals',sourceKind:'files',entries:[['png',png],['jpg',jpg],['webp',webp]].map(([id,bytes])=>({id,name:id+'.'+id,relativePath:id+'.'+id,size:bytes.length}))});
 const upload=(id,bytes)=>f.call(base+'/image-import-items',{batchId:batch.batch.id,itemId:id,base64:bytes.toString('base64')});assert.equal((await upload('png',png)).value.item.status,'imported');assert.equal((await upload('jpg',jpg)).value.item.status,'failed');
 const python=execFileSync('python',['-B','-c','import sys;print(sys.executable)'],{encoding:'utf8',windowsHide:true}).trim();
 const selected=await f.call('/api/image-runtime/python',{executable:python});assert.equal(selected.value.ready,true);assert.equal(selected.value.checks.find(c=>c.id==='transparency').ready,true);
 for(const [id,bytes]of [['jpg',jpg],['webp',webp]])assert.equal((await upload(id,bytes)).value.item.status,'imported');
 const restarted=await f.start();assert.equal((await restarted.call('/api/image-runtime')).value.ready,true);await restarted.call(base+'/open',{});
 const html=await(await fetch(restarted.origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
 for(const [id,bytes]of [['png',png],['jpg',jpg],['webp',webp]]){const raw=await fetch(restarted.origin+base+`/image-import-source/${batch.batch.id}?itemId=${id}`,{headers:{'X-LayerScene-Token':token}});assert.equal(raw.status,200);assert.deepEqual(Buffer.from(await raw.arrayBuffer()),bytes);}
 const opened=await restarted.call(base);assert.equal(opened.value.imageImport.batches.length,1);assert.equal(opened.value.pages.length,4);assert.equal(opened.value.componentGeneration?.tasks?.length??0,0);
});
