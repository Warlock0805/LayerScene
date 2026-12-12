import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {mkdtemp,rm,readFile,writeFile,mkdir,symlink} from 'node:fs/promises';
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

test('工程列表可批量移入已删除工程，再明确选择永久删除，未选工程和备份保留',async t=>{
 const f=await fixture(t);
 const second=await f.service.create({name:'第二个待删除工程',width:320,height:240});
 const untouched=await f.service.create({name:'保留工程',width:320,height:240});
 const backup=await f.service.backupProject(f.p.id);
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const backupPath=await retainLocalBackup(f.root,backup),original=await readFile(backupPath);
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 const check=async id=>{const input=page.$('#batch-project-delete-item-'+id);assert.ok(input);input.checked=true;input.onchange();};
 const state=async()=>new Map((await f.call('/api/projects?includeDeleted=1')).value.map(item=>[item.id,item]));

 await page.click('#batch-delete-projects');
 await check(f.p.id);await check(second.id);
 assert.match(page.$('#batch-project-delete-count').textContent,/2 项/);
 await page.click('#batch-project-delete-cancel');
 assert.equal(Boolean((await state()).get(f.p.id).deleted),false);

 await page.click('#batch-delete-projects');
 await check(f.p.id);await check(second.id);
 await page.click('#batch-project-delete-apply');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 2 项，未完成 0 项/);
 const removed=await state();
 assert.equal(removed.get(f.p.id).deleted,true);assert.equal(removed.get(second.id).deleted,true);
 assert.equal(Boolean(removed.get(untouched.id).deleted),false);
 await page.click('#batch-project-delete-cancel');
 await page.click('#restore-project-'+second.id);
 assert.equal(Boolean((await state()).get(second.id).deleted),false);
 await page.click('#batch-delete-projects');await check(second.id);await page.click('#batch-project-delete-apply');
 await page.click('#batch-project-delete-cancel');

 await page.click('#batch-purge-projects');
 assert.equal(page.$('#batch-project-delete-item-'+untouched.id),null);
 assert.equal(page.$('#batch-project-delete-backups').checked,false);
 await check(f.p.id);await check(second.id);
 await page.click('#batch-project-delete-apply');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 2 项，未完成 0 项/);
 const final=await state();
 assert.equal(final.has(f.p.id),false);assert.equal(final.has(second.id),false);
 assert.equal(final.has(untouched.id),true);
 assert.deepEqual(await readFile(backupPath),original);
 await assert.rejects(readFile(join(f.root,f.p.id,'project.json')),{code:'ENOENT'});
 await assert.rejects(readFile(join(f.root,second.id,'project.json')),{code:'ENOENT'});
});

test('批量删除保留逐项结果，响应丢失只重试原操作，修订过期项留待重新选择',async t=>{
 const f=await fixture(t);
 const second=await f.service.create({name:'成功工程',width:320,height:240});
 const stale=await f.service.create({name:'后来编辑的工程',width:320,height:240});
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#batch-delete-projects');
 await page.click('#batch-project-select-all');
 await f.service.addText(stale.id,{content:'确认前的新编辑'});
 const gate=page.delayNextResponse({path:'/api/projects/'+f.p.id+'/delete-project'});
 const processing=page.click('#batch-project-delete-apply');
 await gate.arrived;gate.disconnect();await processing;
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 1 项，未完成 2 项/);
 assert.match(page.$('#batch-project-delete-items').querySelectorAll('span').map(node=>node.textContent).join(' '),/重新核对/);
 assert.equal(page.$('#batch-project-delete-item-'+stale.id).disabled,true);
 await page.click('#batch-project-delete-apply');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 2 项，未完成 1 项/);
 assert.equal(page.$('#batch-project-delete-apply').hidden,true);
 const rows=(await f.call('/api/projects?includeDeleted=1')).value;
 assert.equal(rows.find(item=>item.id===f.p.id).deleted,true);
 assert.equal(rows.find(item=>item.id===second.id).deleted,true);
 assert.equal(Boolean(rows.find(item=>item.id===stale.id).deleted),false);
});

test('批量永久删除勾选备份后，仅清理所选工程的关联备份',async t=>{
 const f=await fixture(t),other=await f.service.create({name:'第二个清理目标',width:320,height:240}),
  kept=await f.service.create({name:'保留备份的工程',width:320,height:240});
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const projects=[f.p,other,kept];
 const backups=await Promise.all(projects.map(async project=>retainLocalBackup(f.root,await f.service.backupProject(project.id))));
 const retained=await readFile(backups[2]);
 for(const project of projects){
  assert.equal((await f.call('/api/projects/'+project.id+'/delete-project',{revision:project.revision,operationId:'archive-for-cleanup'})).status,200);
 }
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#batch-purge-projects');
 for(const project of projects.slice(0,2)){
  const choice=page.$('#batch-project-delete-item-'+project.id);choice.checked=true;choice.onchange();
 }
 const backupChoice=page.$('#batch-project-delete-backups');
 backupChoice.checked=true;backupChoice.onchange();
 const apply=page.$('#batch-project-delete-apply');
 assert.equal(apply.textContent,'核对备份范围');
 await page.click('#batch-project-delete-apply');
 assert.equal(apply.textContent,'确认批量永久删除');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/请确认以上范围/);
 for(const file of backups)assert.ok(await readFile(file));
 for(const project of projects)assert.ok(await readFile(join(f.root,project.id,'project.json')));
 await page.click('#batch-project-delete-apply');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 2 项/);
 for(const path of backups.slice(0,2))await assert.rejects(readFile(path),{code:'ENOENT'});
 assert.deepEqual(await readFile(backups[2]),retained);
 assert.ok((await f.call('/api/projects?includeDeleted=1')).value.some(project=>project.id===kept.id&&project.deleted));
});

test('批量永久删除保留确认后加入备份文件夹的同工程备份',async t=>{
 const f=await fixture(t),other=await f.service.create({name:'第二个永久删除目标',width:320,height:240});
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const projects=[f.p,other],originals=new Map(),later=new Map();
 for(const project of projects){
  originals.set(project.id,await retainLocalBackup(f.root,await f.service.backupProject(project.id)));
  later.set(project.id,await f.service.backupProject(project.id));
  assert.equal((await f.call('/api/projects/'+project.id+'/delete-project',{revision:project.revision,operationId:'archive-before-preview'})).status,200);
 }
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 page.$('#deleted-projects').open=true;
 await page.click('#batch-purge-projects');
 await page.click('#batch-project-select-all');
 const checkbox=page.$('#batch-project-delete-backups');
 checkbox.checked=true;checkbox.onchange();
 const apply='#batch-project-delete-apply';
 await page.click(apply);
 assert.equal(page.$(apply).textContent,'确认批量永久删除');
 const purge=f.service.purgeProject.bind(f.service);
 let added,addedId,bytes;
 f.service.purgeProject=async(id,input)=>{
  const result=await purge(id,input);
  if(!added){
   addedId=projects.find(project=>project.id!==id).id;
   added=await retainLocalBackup(f.root,later.get(addedId));
   bytes=await readFile(added);
  }
  return result;
 };
 await page.click(apply);
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 2 项，未完成 0 项/);
 for(const path of originals.values())await assert.rejects(readFile(path),{code:'ENOENT'});
 assert.deepEqual(await readFile(added),bytes);
 const receipt=JSON.parse(await readFile(join(f.root,'.purged-projects',addedId+'.json'),'utf8'));
 assert.equal(receipt.backups.files.length,1);
});

test('批量可恢复删除丢失响应时如实显示其他会话已恢复工程',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#batch-delete-projects');
 await page.click('#batch-project-select-all');
 const base='/api/projects/'+f.p.id,gate=page.delayNextResponse({path:base+'/delete-project'});
 const processing=page.click('#batch-project-delete-apply');
 await gate.arrived;
 try{assert.equal((await f.call(base+'/restore-project',{operationId:'restore-from-another-window'})).value.deleted,false);}
 finally{gate.disconnect();}
 await processing;
 await page.click('#batch-project-delete-apply');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 0 项，未完成 1 项/);
 assert.match(page.$('#batch-project-delete-items').querySelectorAll('span').map(node=>node.textContent).join(' '),/已恢复.*重新选择/);
 assert.equal(page.$('#batch-project-delete-apply').hidden,true);
 assert.ok(page.$('#delete-project-'+f.p.id));
});

test('批量永久删除在保存清理计划前失败，重试仍只清理已核对的备份',async t=>{
 const f=await fixture(t),{retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const known=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const later=await f.service.backupProject(f.p.id);
 await f.call('/api/projects/'+f.p.id+'/delete-project',{revision:f.p.revision,operationId:'archive-before-retry'});
 const storage=new Map();
 const page=await openEditorPage({origin:f.origin,storage});t.after(()=>page.dispose());
 page.$('#deleted-projects').open=true;
 await page.click('#batch-purge-projects');
 await page.click('#batch-project-select-all');
 const checkbox=page.$('#batch-project-delete-backups');checkbox.checked=true;checkbox.onchange();
 await page.click('#batch-project-delete-apply');
 const preserve=f.service.preserveProjectStyles.bind(f.service);
 f.service.preserveProjectStyles=async()=>{throw Error('测试：登记清理计划前写入失败');};
 try{await page.click('#batch-project-delete-apply');}
 finally{f.service.preserveProjectStyles=preserve;}
 assert.equal(page.$('#batch-project-delete-apply').textContent,'重试未完成项');
 assert.ok(await readFile(known));
 await assert.rejects(readFile(join(f.root,'.purged-projects',f.p.id+'.json')),{code:'ENOENT'});
 const added=await retainLocalBackup(f.root,later),original=await readFile(added);
 await page.click('#batch-project-delete-cancel');
 const reopened=await openEditorPage({origin:f.origin,storage});t.after(()=>reopened.dispose());
 reopened.$('#deleted-projects').open=true;
 await reopened.click('#batch-purge-projects');
 await reopened.click('#batch-project-select-all');
 await reopened.click('#batch-project-delete-apply');
 assert.match(reopened.$('#batch-project-delete-feedback').textContent,/已完成 1 项，未完成 0 项/);
 await assert.rejects(readFile(known),{code:'ENOENT'});
 assert.deepEqual(await readFile(added),original);
});

test('备份在移出工程目录时被替换，退回工程并保全两个档案',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const old=await readFile(path),replacement=JSON.stringify(await f.service.backupProject(f.p.id));
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archived-before-move'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const rename=fs.promises.rename;let replaced=false,result;
 fs.promises.rename=async(from,to)=>{
  if(from===join(f.root,f.p.id)&&to===join(f.root,'.purged-projects',f.p.id)){
   replaced=true;await writeFile(path,replacement);
  }
  return rename(from,to);
 };
 syncBuiltinESMExports();
 try{result=await f.call(base+'/purge-project',{revision:f.p.revision,confirmed:true,operationId:'purge-before-move',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId});}
 finally{fs.promises.rename=rename;syncBuiltinESMExports();}
 assert.equal(replaced,true);
 assert.equal(result.status,409);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
 assert.equal(await readFile(path,'utf8'),replacement);
 const {readdir}=await import('node:fs/promises'),files=await readdir(join(f.root,'.backups'));
 assert.ok((await Promise.all(files.map(file=>readFile(join(f.root,'.backups',file))))).some(bytes=>bytes.equals(old)));
});

test('清理隔离档案时出现同路径新备份，只删除已核对的原字节',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const replacement=JSON.stringify(await f.service.backupProject(f.p.id));
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archived-before-unlink'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const unlink=fs.promises.unlink;let replaced=false,result;
 fs.promises.unlink=async file=>{
  if(!replaced&&(file===path||file.includes('.backups-staging'))){
   replaced=true;await writeFile(path,replacement);
  }
  return unlink(file);
 };
 syncBuiltinESMExports();
 try{result=await f.call(base+'/purge-project',{revision:f.p.revision,confirmed:true,operationId:'purge-before-unlink',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId});}
 finally{fs.promises.unlink=unlink;syncBuiltinESMExports();}
 assert.equal(replaced,true);
 assert.equal(result.status,200);
 assert.equal(await readFile(path,'utf8'),replacement);
});

test('清理提交回执写入时出现新备份，原工程和新旧档案均保留',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const replacement=JSON.stringify(await f.service.backupProject(f.p.id));
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-before-journal'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const open=fs.promises.open;let replaced=false,result;
 fs.promises.open=async(file,...args)=>{
  const handle=await open(file,...args);
  if(typeof file==='string'&&file.endsWith('.tmp')&&file.includes('.purged-projects')){
   const write=handle.writeFile.bind(handle);
   handle.writeFile=async bytes=>{
    await write(bytes);
    const record=JSON.parse(bytes);
    if(!replaced&&record.id===f.p.id&&record.backupCommitted){
     replaced=true;await writeFile(path,replacement);
    }
   };
  }
  return handle;
 };
 syncBuiltinESMExports();
 try{result=await f.call(base+'/purge-project',{revision:f.p.revision,confirmed:true,operationId:'purge-before-publish',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId});}
 finally{fs.promises.open=open;syncBuiltinESMExports();}
 assert.equal(replaced,true);
 assert.equal(result.status,409);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
 assert.equal(await readFile(path,'utf8'),replacement);
});

test('首份备份隔离前备份目录已移走，清理回退后工程仍能恢复',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,registry=join(f.root,'.purged-projects');
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const backup=await readFile(path);
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-before-backups-moved'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const rename=fs.promises.rename,original=join(f.root,'.backups'),moved=join(f.root,'moved-backups');
 let displaced=false,result;
 fs.promises.rename=async(from,to)=>{
  if(!displaced&&to===join(registry,f.p.id+'.json')){
   displaced=true;await rename(original,moved);
  }
  return rename(from,to);
 };
 syncBuiltinESMExports();
 try{result=await f.call(base+'/purge-project',{revision:f.p.revision,confirmed:true,operationId:'purge-after-backups-moved',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId});}
 finally{fs.promises.rename=rename;syncBuiltinESMExports();}
 assert.equal(displaced,true);
 assert.equal(result.status,409);
 assert.deepEqual(await readFile(join(moved,review.files[0].file)),backup);
 assert.equal((await f.call(base+'/restore-project',{operationId:'restore-after-backups-moved'})).status,200);
});

test('备份目录在两次路径核对之间改为联接时，外部档案不进入隔离区',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,registry=join(f.root,'.purged-projects');
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id)),bytes=await readFile(path);
 const directory=join(f.root,'.backups'),outside=join(f.root,'outside-backup'),held=join(f.root,'original-backups');
 await mkdir(outside);
 const probe=join(f.root,'junction-probe');
 try{await symlink(outside,probe,'junction');}
 catch(error){if(['EPERM','ENOTSUP'].includes(error.code)){t.skip('当前测试账户不支持目录联接');return;}throw error;}
 await rm(probe);
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-before-junction'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const external=join(outside,review.files[0].file);await writeFile(external,bytes);
 const {realpath,rename}=fs.promises;
 let redirected=false,result;
 fs.promises.realpath=async(path,...args)=>{
  const actual=await realpath(path,...args);
  if(path===directory&&!redirected&&await readFile(join(registry,f.p.id+'.json')).then(()=>true,()=>false)){
   redirected=true;await rename(directory,held);await symlink(outside,directory,'junction');
  }
  return actual;
 };
 syncBuiltinESMExports();
 try{result=await f.call(base+'/purge-project',{revision:f.p.revision,confirmed:true,operationId:'purge-after-junction',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId});}
 finally{fs.promises.realpath=realpath;syncBuiltinESMExports();}
 assert.equal(redirected,true);
 assert.equal(result.status,409);
 assert.deepEqual(await readFile(external),bytes);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
});

test('备份目录在移动调用前改为联接时，外部档案保持原路径且回退可重试',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id)),bytes=await readFile(path);
 const directory=join(f.root,'.backups'),outside=join(f.root,'unrelated-backups'),held=join(f.root,'held-backups');
 await mkdir(outside);
 const probe=join(f.root,'junction-probe');
 try{await symlink(outside,probe,'junction');}
 catch(error){if(['EPERM','ENOTSUP'].includes(error.code)){t.skip('当前测试账户不支持目录联接');return;}throw error;}
 await rm(probe);
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-before-moving-backup'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const external=join(outside,review.files[0].file);await writeFile(external,bytes);
 const input={revision:f.p.revision,confirmed:true,operationId:'purge-while-backup-directory-moves',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId};
 const rename=fs.promises.rename;let redirected=false,result;
 fs.promises.rename=async(from,to)=>{
  if(!redirected&&to.includes('.layerscene-backup-capture-')&&from.endsWith(review.files[0].file)){
   redirected=true;await rename(directory,held);await symlink(outside,directory,'junction');
  }
  return rename(from,to);
 };
 syncBuiltinESMExports();
 try{result=await f.call(base+'/purge-project',input);}
 finally{fs.promises.rename=rename;syncBuiltinESMExports();}
 assert.equal(redirected,true);
 assert.equal(result.status,500);
 assert.equal((await f.call(base+'/purge-project',input)).status,500);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
 assert.deepEqual(await readFile(external),bytes);
 await rm(directory);await rename(held,directory);
 assert.equal((await f.call(base+'/purge-project',input)).status,409);
 assert.deepEqual(await readFile(path),bytes);
 assert.equal((await f.call(base+'/restore-project',{operationId:'restore-after-directory-moves'})).status,200);
});

test('单项接续发现备份变化并回退后，列表重新提供恢复和重新核对',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 const {retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const replacement=JSON.stringify(await f.service.backupProject(f.p.id));
 await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-before-single-resume'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision:f.p.revision});
 const rename=fs.promises.rename;
 fs.promises.rename=async(from,to)=>{
  if(from===join(f.root,f.p.id)&&to===join(f.root,'.purged-projects',f.p.id))
   throw Object.assign(Error('test write obstruction'),{code:'EACCES'});
  return rename(from,to);
 };
 syncBuiltinESMExports();
 try{assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,confirmed:true,operationId:'purge-before-single-resume',
  deleteBackups:true,backupFiles:review.files,archiveId:review.archiveId})).status,500);}
 finally{fs.promises.rename=rename;syncBuiltinESMExports();}
 await writeFile(path,replacement);
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 assert.equal(page.$('#restore-project-'+f.p.id).disabled,true);
 await page.click('#purge-project-'+f.p.id);
 await page.click('#project-delete-apply');
 assert.equal(page.$('#project-delete-confirm').hidden,true);
 assert.equal(page.$('#restore-project-'+f.p.id).disabled,false);
 assert.match(page.$('#notice').textContent,/关联备份发生变化/);
 assert.equal(await readFile(path,'utf8'),replacement);
});

test('恢复后再次归档使上一轮的永久删除确认失效',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,revision=f.p.revision;
 await f.call(base+'/delete-project',{revision,operationId:'old-archive'});
 const {value:review}=await f.call(base+'/preview-project-purge',{revision});
 await f.call(base+'/restore-project',{operationId:'restore-between-archive-rounds'});
 await f.call(base+'/delete-project',{revision,operationId:'new-archive'});
 const result=await f.call(base+'/purge-project',{revision,confirmed:true,operationId:'purge-old-archive',archiveId:review.archiveId});
 assert.equal(result.status,409);
 assert.equal((await f.call(base+'/purge-project',{revision,confirmed:true,operationId:'legacy-archive-without-identity'})).status,409);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
 const {value:current}=await f.call(base+'/preview-project-purge',{revision});
 assert.equal((await f.call(base+'/purge-project',{revision,confirmed:true,operationId:'purge-current-archive',archiveId:current.archiveId})).status,200);
});

test('不同会话续作后原确认仍可查询同一完成结果',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,revision=f.p.revision;
 await f.call(base+'/delete-project',{revision,operationId:'archive-before-handoff'});
 const first={revision,confirmed:true,operationId:'purge-before-handoff'};
 const rename=fs.promises.rename;
 fs.promises.rename=async(from,to)=>{
  if(from===join(f.root,f.p.id)&&to===join(f.root,'.purged-projects',f.p.id))
   throw Object.assign(Error('test write obstruction'),{code:'EACCES'});
  return rename(from,to);
 };
 syncBuiltinESMExports();
 try{assert.equal((await f.call(base+'/purge-project',first)).status,500);}
 finally{fs.promises.rename=rename;syncBuiltinESMExports();}
 const next={...first,operationId:'purge-from-second-window'};
 const completed=await f.call(base+'/purge-project',next);
 assert.equal(completed.status,200);
 assert.deepEqual(await f.call(base+'/purge-project',first),completed);
 assert.deepEqual(await f.call(base+'/purge-project',next),completed);
});

test('批量永久删除确认前关联备份同路径换成新档案时，保留工程及新档案',async t=>{
 const f=await fixture(t),{retainLocalBackup}=await import('../../src/editor/local-folders.js');
 const path=await retainLocalBackup(f.root,await f.service.backupProject(f.p.id));
 const newer=JSON.stringify(await f.service.backupProject(f.p.id));
 await f.call('/api/projects/'+f.p.id+'/delete-project',{revision:f.p.revision,operationId:'archive-before-backup-replacement'});
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 page.$('#deleted-projects').open=true;
 await page.click('#batch-purge-projects');
 await page.click('#batch-project-select-all');
 const checkbox=page.$('#batch-project-delete-backups');checkbox.checked=true;checkbox.onchange();
 await page.click('#batch-project-delete-apply');
 assert.equal(page.$('#batch-project-delete-apply').textContent,'确认批量永久删除');
 await writeFile(path,newer);
 await page.click('#batch-project-delete-apply');
 assert.match(page.$('#batch-project-delete-feedback').textContent,/已完成 0 项，未完成 1 项/);
 assert.match(page.$('#batch-project-delete-items').querySelectorAll('span').map(node=>node.textContent).join(' '),/关联备份发生变化/);
 assert.equal(await readFile(path,'utf8'),newer);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value[0].deleted,true);
});

test('批量永久删除提示在途任务影响，取消保留工程并返回入口焦点',async t=>{
 const f=await fixture(t);
 await f.call('/api/projects/'+f.p.id+'/delete-project',{revision:f.p.revision,operationId:'archive-before-cancel'});
 const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 const trash=page.$('#deleted-projects'),trigger=page.$('#batch-purge-projects');
 assert.equal(trash.hidden,false);
 trash.open=true;
 await page.click('#batch-purge-projects');
 const dialog=page.$('#batch-project-delete-dialog');
 assert.equal(dialog.open,true);
 assert.equal(page.document.activeElement,page.$('#batch-project-delete-cancel'));
 assert.match(page.$('#batch-project-delete-summary').textContent,/已发出的任务.*不会取消.*不能回写/);
 await page.click('#batch-project-select-all');
 let prevented=false;
 dialog.oncancel({preventDefault(){prevented=true;}});
 assert.equal(prevented,true);
 assert.equal(dialog.open,false);
 assert.equal(page.document.activeElement,trigger);
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value[0].deleted,true);
 assert.ok(await readFile(join(f.root,f.p.id,'project.json')));
});

test('有结果未知任务的工程可删除并恢复，保留原记录；仍拒绝陈旧的删除确认',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.p.id}`;
 await f.call(base+'/text',{content:'保留文字'});await f.call(base+'/save',{});
 const request={requestId:'unfinished-edit',status:'unknown',context:{pageId:f.p.pages[0].id}};
 f.service.current(f.p.id).instanceEditing={requests:[request]};
 const before=structuredClone(f.service.current(f.p.id));
 assert.equal((await f.call(base+'/delete-project',{revision:before.revision-1,operationId:'stale'})).status,409);
 const deleted=await f.call(base+'/delete-project',{revision:before.revision,operationId:'delete-one'});assert.equal(deleted.status,200);
 assert.equal((await f.call('/api/projects')).value.some(p=>p.id===f.p.id),false);
 assert.equal((await f.call(base+'/open',{})).status,409);
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.find(p=>p.id===f.p.id).deleted,true);
 assert.equal((await f.call(base+'/restore-project',{operationId:'restore-one'})).status,200);
 const restored=(await f.call(base+'/open',{})).value;
 assert.deepEqual(restored.pages,before.pages);
 assert.deepEqual(restored.instanceEditing.requests,[request]);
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
 await page.click('#assets-back');await page.returnToProjects();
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


test('已永久停止的原批次保留旧排队记录，删除确认仍直接移入已删除工程',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id;
 const project=f.service.current(f.p.id),requestId='stopped-request';
 project.componentGeneration={tasks:[{id:'stopped-component',requestId,requestStatus:'queued',status:'queued',row:{name:'木牌'}}]};
 project.executionStops=[{kind:'unstarted-batch',members:[{requestId}],approvals:[]}];
 const page=await openEditorPage({origin:f.origin});await page.click('#delete-project-'+f.p.id);
 assert.equal(page.$('#project-delete-confirm').getAttribute('role'),'dialog');
 assert.equal(page.$('#project-delete-confirm').getAttribute('aria-modal'),'true');
 await page.click('#project-delete-apply');assert.equal(page.$('#project-delete-confirm').hidden,true);
 assert.equal((await f.call('/api/projects?includeDeleted=1')).value.find(item=>item.id===f.p.id).deleted,true);
 assert.equal((await f.call(base+'/restore-project',{operationId:'restore-stopped'})).status,200);
 assert.equal((await f.call(base)).value.componentGeneration.tasks[0].requestStatus,'queued');
});

test('已删除工程永久删除需要归档、当前修订及明确确认，保留其他工程和备份',async t=>{
 const f=await fixture(t),base='/api/projects/'+f.p.id,other=await f.service.create({name:'其他工程',width:512,height:512});
 f.service.current(f.p.id).instanceEditing={requests:[{requestId:'running-edit',status:'running'}]};
 assert.equal((await f.call(base+'/purge-project',{revision:f.p.revision,operationId:'active-purge',confirmed:true})).status,409);
 assert.equal((await f.call(base+'/delete-project',{revision:f.p.revision,operationId:'archive-to-purge'})).status,200);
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
 const external=await mkdtemp(join(tmpdir(),'ls-source-and-copy-'));
 t.after(()=>rm(external,{recursive:true,force:true}));
 const filePath=join(external,'外部原图.png'),copy=join(external,'独立备份.json');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await writeFile(filePath,png);
 const imported=await f.call('/api/canvas/single-image',{projectId:f.p.id,filePath,operationId:'00000000-0000-0000-0000-000000000024'});
 assert.equal(imported.status,200,JSON.stringify(imported.value));
 const owned=await f.service.backupProject(f.p.id),foreign=await f.service.backupProject(other.id);
 await writeFile(copy,JSON.stringify(owned));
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
 assert.deepEqual(await readFile(filePath),png);
 assert.equal(await readFile(copy,'utf8'),JSON.stringify(owned));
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
