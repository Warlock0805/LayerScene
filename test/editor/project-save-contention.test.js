import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { ProjectService } from '../../src/editor/project-service.js';

// 外部文件占用边界：真实 Windows 读句柄允许读取但暂不允许原子替换。
async function holdProject(path) {
 const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  '$handle=[System.IO.File]::Open($env:LAYERSCENE_HELD_FILE,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::ReadWrite); try { [Console]::WriteLine("locked"); [Console]::ReadLine() | Out-Null } finally { $handle.Dispose() }'],
  {windowsHide:true,env:{...process.env,LAYERSCENE_HELD_FILE:path},stdio:['pipe','pipe','pipe']});
 const exited=once(child,'exit');
 const [output]=await once(child.stdout,'data');assert.match(output.toString(),/locked/);
 let released;
 return {release(){return released??= (async()=>{child.stdin.end('\n');await exited;})();}};
}

test('Windows短暂读占用期间保存仍原子保留旧工程，释放后重开取得全部新编辑', {skip:process.platform!=='win32',timeout:15000}, async()=>{
 const root=await mkdtemp(join(tmpdir(),'ls-save-lock-'));let lock;
 try{
  const service=new ProjectService(root),p=await service.create({name:'原子保存',width:160,height:96}),path=join(service.directory(p.id),'project.json');
  const original=await readFile(path);await service.addText(p.id,{content:'已编辑文案'});
  lock=await holdProject(path);
  const release=new Promise((resolve,reject)=>setTimeout(async()=>{try{assert.deepEqual(await readFile(path),original);await lock.release();resolve();}catch(error){reject(error);}},120));
  const outcomes=await Promise.allSettled([service.save(p.id),release]);lock=null;
  for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason;
  const reopened=await new ProjectService(root).open(p.id);
  assert.equal(reopened.pages[0].instances[0].content,'已编辑文案');
  assert.notDeepEqual(await readFile(path),original);
 }finally{if(lock)await lock.release();await rm(root,{recursive:true,force:true});}
});

test('Windows持续读占用达到保存上限后明确失败，原文件与编辑保留且释放后可以重试', {skip:process.platform!=='win32',timeout:15000}, async()=>{
 const root=await mkdtemp(join(tmpdir(),'ls-save-held-'));let lock;
 try{
  const service=new ProjectService(root),p=await service.create({name:'保存恢复',width:160,height:96}),path=join(service.directory(p.id),'project.json');
  const original=await readFile(path);await service.addText(p.id,{content:'仍可继续编辑'});
  lock=await holdProject(path);
  await assert.rejects(service.save(p.id),/保存失败：EPERM.*当前编辑仍保留/);
  assert.deepEqual(await readFile(path),original);
  assert.equal(service.current(p.id).pages[0].instances[0].content,'仍可继续编辑');
  await lock.release();lock=null;await service.save(p.id);
  assert.equal((await new ProjectService(root).open(p.id)).pages[0].instances[0].content,'仍可继续编辑');
 }finally{if(lock)await lock.release();await rm(root,{recursive:true,force:true});}
});
