import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function chooseResource(ui,kind,mode,resourceId){
 const entries={page:{delete:'batch-delete-pages',restore:'batch-restore-pages',purge:'batch-purge-pages'},version:{delete:'batch-delete-components',restore:'batch-restore-components',purge:'batch-purge-components'},reference:{delete:'batch-delete-references',restore:'batch-restore-references',purge:'batch-purge-references'}};
 await ui.click('#'+entries[kind][mode]);const checkbox=ui.$('#batch-delete-item-'+resourceId);assert.ok(checkbox,'统一选择器包含目标条目');checkbox.checked=true;checkbox.onchange();await ui.idle();
}

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-resource-delete-')),service=new ProjectService(root);
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){assert.fail('已删除参考图应在派发前拒绝');}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input)=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(input===undefined?{}:{body:JSON.stringify(input)})});return {status:r.status,value:await r.json()};};
 const p=(await call('/api/projects',{name:'可恢复工程',width:512,height:512})).value;
 return {root,service,origin,call,p};
}

test('工程删除从列表隐藏、阻止打开，恢复保留全部数据和原图；陈旧确认及在途任务拒绝',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.p.id}`;
 await f.call(base+'/text',{content:'保留文字'});await f.call(base+'/save',{});
 const before=structuredClone(f.service.current(f.p.id));
 assert.equal((await f.call(base+'/delete-project',{revision:before.revision-1,operationId:'stale'})).status,409);
 const deleted=await f.call(base+'/delete-project',{revision:before.revision,operationId:'delete-one'});assert.equal(deleted.status,200);
 assert.equal((await f.call('/api/projects')).value.some(p=>p.id===f.p.id),false);
 assert.equal((await f.call(base+'/open',{})).status,409);
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.find(p=>p.id===f.p.id).deleted,true);
 assert.equal((await f.call(base+'/restore-project',{operationId:'restore-one'})).status,200);
 assert.deepEqual((await f.call(base+'/open',{})).value.pages,before.pages);
 f.service.current(f.p.id).instanceEditing={requests:[{status:'unknown',context:{pageId:before.pages[0].id}}]};
 assert.equal((await f.call(base+'/delete-project',{revision:before.revision,operationId:'active'})).status,409);
});

test('工程删除保存期间的撤销得到明确反馈，恢复工程保留已保存编辑',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.p.id}`,edited=(await f.call(base+'/text',{content:'待保存的文字'})).value;
 let release,arrive;
 const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),write=f.service.projectFileIO.writeFile;
 f.service.projectFileIO.writeFile=async(...args)=>{arrive();await gate;return write(...args);};
 const deleting=f.call(base+'/delete-project',{revision:edited.revision,operationId:'delete-while-undo'});
 await Promise.race([arrived,deleting.then(result=>assert.fail(JSON.stringify(result)))]);
 const undoing=f.service.undo(f.p.id).then(()=>null,error=>error);
 release();
 const [deleted,error]=await Promise.all([deleting,undoing]);
 assert.equal(deleted.status,200);
 assert.equal(error?.status,409);
 assert.match(error.message,/工程已删除/);
 assert.equal((await f.call(base+'/restore-project',{operationId:'restore-after-undo'})).status,200);
 assert.deepEqual((await f.call(base+'/open',{})).value.pages,edited.pages);
});

test('参考图可删除恢复，原PNG与历史引用及正在使用的任务保留',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const p=(await f.call(base+'/references',{name:'原图.png',role:'structure',png:png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 const change=(deleted,revision,operationId)=>f.call(base+'/reference-presence',{referenceId:ref.id,deleted,revision,operationId});
 assert.equal((await change(true,p.revision,'delete-ref')).status,200);
 assert.ok(f.service.current(p.id).referencePlanning.references[0].deletedAt);
 assert.deepEqual(await readFile(join(f.service.directory(p.id),ref.file)),png);
 const archivedImage=await fetch(f.origin+base+'/references/'+ref.id,{headers:{'X-LayerScene-Token':(await(await fetch(f.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]}});assert.equal(archivedImage.status,200);assert.deepEqual(Buffer.from(await archivedImage.arrayBuffer()),png);
 assert.equal((await change(false,f.service.current(p.id).revision,'restore-ref')).status,200);
 assert.equal(f.service.current(p.id).referencePlanning.references[0].deletedAt,undefined);
 const current=f.service.current(p.id);current.referencePlanning.requests.push({status:'running',context:{references:[ref]}});
 assert.equal((await change(true,current.revision,'pending-ref')).status,200);assert.equal(current.referencePlanning.requests.at(-1).status,'running');
});

test('工程列表与统一素材管理提供删除、取消及恢复操作',async t=>{
 const f=await fixture(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),base=`/api/projects/${f.p.id}`;
 const p=(await f.call(base+'/references',{name:'原图.png',role:'structure',png:png.toString('base64')})).value,ref=p.referencePlanning.references[0];
 const page=await openEditorPage({origin:f.origin,projectId:p.id});
 await page.click('#assets-button');assert.ok(page.$('#batch-delete-references'));
 await chooseResource(page,'reference','delete',ref.id);await page.click('#batch-delete-cancel');assert.equal(f.service.current(p.id).referencePlanning.references[0].deletedAt,undefined);await chooseResource(page,'reference','delete',ref.id);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');assert.ok(f.service.current(p.id).referencePlanning.references[0].deletedAt);
 await chooseResource(page,'reference','restore',ref.id);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');assert.equal(f.service.current(p.id).referencePlanning.references[0].deletedAt,undefined);
 await page.click('#assets-back');await page.click('#home-button');
 assert.ok(page.$('#delete-project-'+p.id));await page.click('#delete-project-'+p.id);await page.click('#project-delete-cancel');assert.equal((await f.call('/api/projects')).value.length,1);
 await page.click('#delete-project-'+p.id);await page.click('#project-delete-apply');assert.equal((await f.call('/api/projects')).value.length,0);
 await page.click('#restore-project-'+p.id);assert.equal((await f.call('/api/projects')).value.length,1);
});

test('冷重开保持删除状态，旧完成分析不阻止整理，已删除参考不能进入新分析',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const p=(await f.call(base+'/references',{name:'完成分析.png',role:'structure',png:png.toString('base64')})).value,ref=p.referencePlanning.references[0],state=f.service.current(p.id);
 state.referencePlanning.requests.push({requestId:'finished',status:'completed',context:{references:[ref]}});
 state.continuousCreation={analyses:[{requestId:'finished',status:'submitting',references:[ref]}]};
 const input={referenceId:ref.id,deleted:true,revision:p.revision,operationId:'archive-completed-ref'};
 assert.equal((await f.call(base+'/reference-presence',input)).status,200);
 const revision=f.service.current(p.id).revision;
 assert.equal((await f.call(base+'/reference-presence',input)).value.revision,revision);
 const cold=new ProjectService(f.root),reopened=await cold.open(p.id);assert.ok(reopened.referencePlanning.references[0].deletedAt);
 const denied=await f.call(base+'/continuous-analysis',{pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id},instructions:'重新分析'});
 assert.equal(denied.status,400);assert.match(denied.value.error,/删除/);
 assert.equal((await f.call(base+'/delete-project',{operationId:'archive-project',revision})).status,200);
 const another=new ProjectService(f.root);assert.equal((await another.list()).length,0);await assert.rejects(another.open(p.id),/已删除/);
 await another.changeProjectPresence(p.id,{operationId:'restore-after-restart'},false);
 assert.deepEqual((await another.open(p.id)).pages,reopened.pages);
});


test('删除工程保留具体聊天占用，其他工程不能接管，恢复后绑定不变',async t=>{
 const f=await fixture(t),id=f.p.id,binding={host:'local',projectId:'codex-game',threadId:'original-planning',title:'项目规划'};
 await f.service.selectCodexProject(id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 await f.service.bindConversation(id,{role:'planning',operationId:'original-binding',actor:'user',evidence:'确认工程归属',binding});
 const original=structuredClone(f.service.conversationState(id).planning);
 await f.service.changeProjectPresence(id,{revision:f.service.current(id).revision,operationId:'archive-bound'},true);
 const cold=new ProjectService(f.root),other=await cold.create({name:'另一工程',width:512,height:512});
 await cold.selectCodexProject(other.id,{host:'local',projectId:'codex-game',name:'游戏UI',actor:'user'});
 await assert.rejects(cold.bindConversation(other.id,{role:'planning',operationId:'take-original',actor:'user',evidence:'核对测试',binding}),/其他工程/);
 await cold.changeProjectPresence(id,{operationId:'restore-bound'},false);await cold.open(id);
 assert.deepEqual(cold.conversationState(id).planning,original);
});


test('删除弹窗保留具体阻塞任务，已完成组件的旧queued镜像不阻止删除',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 f.service.current(f.p.id).componentGeneration={tasks:[{id:'done-component',requestId:'done-request',requestStatus:'queued',status:'delivered',row:{name:'木牌'},binding:{versionId:'version'}}]};
 assert.equal((await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'done-mirror'})).status,200);
 await f.call(base+'/restore-project',{operationId:'restore-done'});
 f.service.current(f.p.id).instanceEditing={requests:[{requestId:'unfinished-text',status:'unknown',context:{pageId:f.p.pages[0].id},text:'修改标题'}]};
 const rejected=await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'unfinished'});
 assert.equal(rejected.status,409);assert.match(rejected.value.error,/文字|对象|修改/);assert.match(rejected.value.error,/结果|未知|确认/);
 const page=await openEditorPage({origin:f.origin});await page.click('#delete-project-'+f.p.id);
 assert.equal(page.$('#project-delete-confirm').getAttribute('role'),'dialog');
 assert.equal(page.$('#project-delete-confirm').getAttribute('aria-modal'),'true');
 await page.click('#project-delete-apply');assert.equal(page.$('#project-delete-error').hidden,false);assert.equal(page.$('#project-delete-tasks').hidden,false);
 await page.click('#project-delete-tasks');assert.equal(page.$('#project-delete-confirm').hidden,true);assert.equal(page.$('#editor').hidden,false);
});

test('已删除工程永久删除需要归档、当前修订及明确确认，保留其他工程和备份',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,other=await f.service.create({name:'其他工程',width:512,height:512});
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'active-purge',confirmed:true})).status,409);
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-to-purge'});
 await mkdir(join(f.root,'.backups'));await writeFile(join(f.root,'.backups','keep.json'),'independent-backup');
 const before=await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'unconfirmed'});assert.equal(before.status,400);
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision+1,operationId:'stale-purge',confirmed:true})).status,409);
 const page=await openEditorPage({origin:f.origin});assert.equal(page.$('#purge-project-'+f.p.id).className,'danger');
 await page.click('#purge-project-'+f.p.id);assert.match(page.$('#project-delete-summary').textContent,/无法恢复/);await page.click('#project-delete-cancel');
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.some(p=>p.id===f.p.id),true);
 await page.click('#purge-project-'+f.p.id);await page.click('#project-delete-apply');
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.some(p=>p.id===f.p.id),false);
 await assert.rejects(readFile(join(f.root,f.p.id,'project.json')),e=>e.code==='ENOENT');
 assert.equal((await f.call('/api/projects')).value.some(p=>p.id===other.id),true);
 assert.equal((await f.call(base+'/restore-project',{operationId:'cannot-restore'})).status,404);
 assert.equal(await readFile(join(f.root,'.backups','keep.json'),'utf8'),'independent-backup');
});


test('永久删除受阻保持待清除入口，可在原范围重试且同一操作幂等',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-failure'});
 await mkdir(join(f.root,'.purged-projects'));const obstacle=join(f.root,'.purged-projects',f.p.id);await writeFile(obstacle,'test-only-obstacle');
 const input={revision:f.p.revision,operationId:'purge-failure',confirmed:true};
 assert.equal((await f.call(base+'/purge-project',input)).status,409);assert.equal(await readFile(obstacle,'utf8'),'test-only-obstacle');
 await writeFile(join(f.root,'.purged-projects',f.p.id+'.json'),JSON.stringify({id:f.p.id,name:f.p.name,revision:f.p.revision,input,state:'removing'}));
 assert.equal((await f.call(base+'/purge-project',input)).status,500);
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.find(p=>p.id===f.p.id).purgePending,true);
 await rm(obstacle);assert.equal((await f.call(base+'/purge-project',input)).status,200);
 assert.deepEqual((await f.call(base+'/purge-project',input)).value,{id:f.p.id,purged:true});
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.some(p=>p.id===f.p.id),false);
});


test('工程文件位置与名称分别显示，勾选只清理档案身份属于本工程的备份',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,{retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const other=await f.service.create({name:f.p.name,width:512,height:512});
 const owned=await f.service.backupProject(f.p.id),foreign=await f.service.backupProject(other.id);
 const ownedPath=await retainLocalBackup(f.root,owned),foreignPath=await retainLocalBackup(f.root,foreign);
 const renamed=join(f.root,'.backups','renamed-backup.json');await (await import('node:fs/promises')).rename(ownedPath,renamed);
 await writeFile(join(f.root,'.backups','unidentified.json'),'{invalid');
 const listed=(await f.call('/api/projects')).value.find(p=>p.id===f.p.id);assert.equal(listed.projectFile,f.p.id+'/project.json');
 const page=await openEditorPage({origin:f.origin});assert.ok(page.$('#projects').querySelectorAll('.project-file').some(n=>n.textContent.includes(f.p.id+'/project.json')));
 await page.click('#delete-project-'+f.p.id);assert.equal(page.$('#project-delete-backups-label').hidden,true);await page.click('#project-delete-apply');
 await page.click('#purge-project-'+f.p.id);assert.equal(page.$('#project-delete-backups').checked,false);assert.equal(page.$('#project-delete-backups-label').hidden,false);
 page.$('#project-delete-backups').checked=true;await page.click('#project-delete-cancel');assert.deepEqual(JSON.parse(await readFile(renamed,'utf8')),owned);
 await page.click('#purge-project-'+f.p.id);assert.equal(page.$('#project-delete-backups').checked,false);page.$('#project-delete-backups').checked=true;await page.click('#project-delete-apply');
 await assert.rejects(readFile(renamed),e=>e.code==='ENOENT');assert.deepEqual(JSON.parse(await readFile(foreignPath,'utf8')),foreign);assert.equal(await readFile(join(f.root,'.backups','unidentified.json'),'utf8'),'{invalid');
 assert.match(page.$('#notice').textContent,/已清理 1 份关联备份/);assert.match(page.$('#notice').textContent,/无法确认归属/);
 const receipt=JSON.parse(await readFile(join(f.root,'.purged-projects',f.p.id+'.json'),'utf8'));
 assert.equal((await f.call(base+'/purge-project',receipt.input)).value.backupsDeleted,1);
});

test('未勾选保留可识别的真实备份，损坏的本工程备份阻止勾选清理',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,{retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const archive=await f.service.backupProject(f.p.id),path=await retainLocalBackup(f.root,archive),bytes=await readFile(path);
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-owned'});
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'invalid-flag',confirmed:true,deleteBackups:'true'})).status,400);
 const broken={...archive,digest:'not-original'};await writeFile(path,JSON.stringify(broken));
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'broken-owned',confirmed:true,deleteBackups:true})).status,409);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
 await writeFile(path,bytes);
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'keep-owned',confirmed:true,deleteBackups:false})).status,200);
 assert.deepEqual(await readFile(path),bytes);
});

test('备份清理失败后冻结原范围，变更档案受保护，新出现备份不随重试删除',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,{retainLocalBackup}=await import('../../src/editor/local-folders.js'),{prepareBackupRemoval}=await import('../../src/editor/project-backup-removal.js');
 const archive=await f.service.backupProject(f.p.id),path=await retainLocalBackup(f.root,archive),original=await readFile(path);
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-frozen-backups'});
 const input={revision:f.p.revision,operationId:'purge-frozen-backups',confirmed:true,deleteBackups:true},backups=await prepareBackupRemoval(f.service,f.p.id);
 await mkdir(join(f.root,'.purged-projects'));await writeFile(join(f.root,'.purged-projects',f.p.id+'.json'),JSON.stringify({id:f.p.id,name:f.p.name,revision:f.p.revision,input,state:'removing',backups}));
 await writeFile(path,Buffer.concat([original,Buffer.from(' ')]));
 assert.equal((await f.call(base+'/purge-project',input)).status,500);assert.ok(await readFile(path));
 const waiting=(await f.call('/api/projects?includeDeleted=1')).value.find(p=>p.id===f.p.id);assert.equal(waiting.deleteBackups,true);assert.equal(waiting.purgePending,true);
 assert.equal((await f.call(base+'/purge-project',{...input,deleteBackups:false})).status,409);
 const newPath=join(f.root,'.backups','later-backup.json');await writeFile(newPath,original);await writeFile(path,original);
 assert.equal((await f.call(base+'/purge-project',input)).status,200);
 await assert.rejects(readFile(path),e=>e.code==='ENOENT');assert.deepEqual(await readFile(newPath),original);
});


test('备份目录重解析链接不会纳入清理，工程与链接目标保持',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,outside=join(f.root,'separate-backups');
 await mkdir(outside);await writeFile(join(outside,'keep.json'),'unowned-file');
 try{await (await import('node:fs/promises')).symlink(outside,join(f.root,'.backups'),'junction');}catch(e){if(['EPERM','ENOTSUP'].includes(e.code)){t.skip('当前测试账户不支持目录链接');return;}throw e;}
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-linked-backups'});
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'reject-linked-backups',confirmed:true,deleteBackups:true})).status,409);
 assert.equal(await readFile(join(outside,'keep.json'),'utf8'),'unowned-file');assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
});

test('结果待核对的历史分析不阻止移除参考图，冻结请求与原PNG保留',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const p=(await f.call(base+'/references',{name:'source-image.png',role:'structure',png:png.toString('base64')})).value,ref=p.referencePlanning.references[0],current=f.service.current(p.id);
 const request={requestId:'unknown-old-analysis',status:'unknown',context:{pageId:p.pages[0].id,references:[structuredClone(ref)]},error:'等待聊天响应超时'};
 current.referencePlanning.requests.push(request);
 current.continuousCreation={analyses:[{requestId:request.requestId,status:'submitting',references:[structuredClone(ref)]}]};
 const frozen=structuredClone(request),page=await openEditorPage({origin:f.origin,projectId:p.id});
 await page.click('#assets-button');await chooseResource(page,'reference','delete',ref.id);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');
 assert.ok(f.service.current(p.id).referencePlanning.references[0].deletedAt,'确认后参考图应移到已删除参考图');
 assert.equal(page.$('#assets-references').querySelector('#reference-'+ref.id),null,'活动参考卡片应移除');
 assert.ok(page.$('#reference-'+ref.id),'提供恢复入口');
 assert.deepEqual(current.referencePlanning.requests[0],frozen,'不得改写未知原请求');
 assert.deepEqual(await readFile(join(f.service.directory(p.id),ref.file)),png);
 const denied=await f.call(base+'/continuous-analysis',{pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id},instructions:'分析'});
 assert.equal(denied.status,400);
 const cold=new ProjectService(f.root);assert.ok((await cold.open(p.id)).referencePlanning.references[0].deletedAt);
 await chooseResource(page,'reference','restore',ref.id);await page.click('#batch-delete-preview');await page.click('#batch-delete-apply');assert.equal(current.referencePlanning.references[0].deletedAt,undefined);assert.deepEqual(current.referencePlanning.requests[0],frozen);
});
