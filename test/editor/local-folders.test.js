import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-folders-')),opened=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,openDirectory:async path=>{if(opened.fail)throw new Error('system unavailable');opened.push(path);}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const post=(path,body,headers={})=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:JSON.stringify(body)});
 return {root,origin,opened,post};
}
test('固定目录打开要求认证与正确来源，拒绝任意路径及无效目标，报告系统失败',async t=>{
 const f=await fixture(t),url='/api/local-folders/open';
 assert.equal((await f.post(url,{kind:'projects'},{'X-LayerScene-Token':''})).status,403);
 assert.equal((await f.post(url,{kind:'projects'},{Origin:'https://example.com'})).status,403);
 assert.equal((await f.post(url,{kind:'other'})).status,400);
 assert.equal((await f.post(url,{kind:'projects',path:'C:/Windows'})).status,400);
 assert.equal(f.opened.length,0);
 assert.equal((await f.post(url,{kind:'projects'})).status,200);
 assert.equal((await f.post(url,{kind:'backups'})).status,200);
 assert.deepEqual(f.opened,[resolve(f.root),resolve(f.root,'.backups')]);
 f.opened.fail=true;const failed=await f.post(url,{kind:'backups'});assert.equal(failed.status,500);assert.match((await failed.json()).error,/无法打开文件夹/);
});
test('首页两按钮打开正确目录且失败可重试；完整备份保留与下载完全相同的档案',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin});
 t.after(()=>page.dispose());
 assert.ok(page.$('#open-projects-folder'));assert.ok(page.$('#open-backups-folder'));
 await page.click('#open-projects-folder');assert.equal(f.opened.at(-1),resolve(f.root));
 assert.match(page.$('#notice').textContent,/已打开工程文件夹/);
 f.opened.fail=true;await page.click('#open-backups-folder');assert.match(page.$('#notice').textContent,/无法打开文件夹/);
 f.opened.fail=false;await page.click('#open-backups-folder');assert.equal(f.opened.at(-1),resolve(f.root,'.backups'));
 const project=await(await f.post('/api/projects',{name:'原工程',width:512,height:512})).json();
 const r=await f.post('/api/projects/'+project.id+'/backup',{});assert.equal(r.status,200);const archive=await r.json();
 const path=join(f.root,'.backups','LayerScene-'+archive.id+'.layerscene.json');
 assert.deepEqual(JSON.parse(await readFile(path,'utf8')),archive);
 const restored=await f.post('/api/project-import',{archive});assert.equal(restored.status,201);
 assert.equal((await readdir(join(f.root,'.backups'))).filter(n=>n.endsWith('.tmp')).length,0);
});


test('备份目录不可写时准确反馈，原工程与已有文件保持',async t=>{
 const f=await fixture(t),project=await(await f.post('/api/projects',{name:'原工程',width:512,height:512})).json();
 const before=await readFile(join(f.root,project.id,'project.json'));
 await writeFile(join(f.root,'.backups'),'existing-file');
 const result=await f.post('/api/projects/'+project.id+'/backup',{});assert.equal(result.status,500);assert.match((await result.json()).error,/备份文件保存失败/);
 assert.deepEqual(await readFile(join(f.root,project.id,'project.json')),before);
 assert.equal(await readFile(join(f.root,'.backups'),'utf8'),'existing-file');
});


test('Windows目录打开须取得可见目标窗口回执，启动成功本身不算打开',async()=>{
 const {openSystemDirectory}=await import('../../src/editor/local-folders.js');let invocation;
 const path=resolve('folder with spaces');let runs=0;
 await assert.rejects(openSystemDirectory(path,{platform:'win32',launch:async()=>{},run:async()=>({stdout:JSON.stringify({opened:false,path})})}));
 await assert.rejects(openSystemDirectory(path,{platform:'win32',launch:async()=>{},run:async()=>({stdout:JSON.stringify({opened:true,path:resolve('other-folder')})})}));
 await openSystemDirectory(path,{platform:'win32',launch:async()=>{},run:async(...args)=>{runs++;invocation=args;return {stdout:JSON.stringify({opened:true,path})};}});
 assert.equal(runs,2);
 assert.equal(invocation[0],'powershell.exe');assert.equal(invocation[2].env.LAYERSCENE_OPEN_FOLDER,path);assert.equal(invocation[2].windowsHide,true);assert.match(invocation[1].at(-1),/IsWindowVisible/);
});
