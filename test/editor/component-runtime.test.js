import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkflowRuntime } from '../../src/editor/component-runtime.js';

async function controlledRuntime(t,{decoder=true,components=true,failInstall=false}={}) {
 const runtimeDirectory=await mkdtemp(join(tmpdir(),'ls-runtime-preparation-'));
 t.after(()=>rm(runtimeDirectory,{recursive:true,force:true}));
 const executable=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
 let installed=false,busy=false,venvs=0,installs=0,release,arrive;
 const gate=new Promise(r=>release=r),started=new Promise(r=>arrive=r);
 t.after(release);
 const runtime=createWorkflowRuntime({python:'controlled-system-python',runtimeDirectory,runProcess:async(command,args)=>{
  if(args.includes('venv')) {
   venvs++;
   if(busy)throw new Error('运行目录正被另一次准备修改');
   busy=true;arrive();await gate;
   await mkdir(join(runtimeDirectory,process.platform==='win32'?'Scripts':'bin'),{recursive:true});
   await writeFile(executable,'controlled-process-boundary');return '';
  }
  if(args.includes('pip')) {
   installs++;assert.equal(command,executable);assert.ok(args.includes('--require-virtualenv'));
   busy=false;
   if(failInstall){failInstall=false;throw new Error('受控安装失败');}
   installed=true;return '';
  }
  if(busy)throw new Error('准备完成前不能检查或使用运行目录');
  const ready=installed&&command===executable;
  return JSON.stringify({python:[3,11,3],executable:command,pillow:ready?'10.3.0':null,capabilities:ready&&components,jpeg:ready&&decoder,webp:ready&&decoder});
 }});
 return {runtime,started,release,counts:()=>({venvs,installs}),executable};
}

test('图片解码与组件依赖同时准备时共享安装，期间的检查与解释器使用等待安装结束',async t=>{
 const f=await controlledRuntime(t),first=f.runtime.prepareImageDecoder();
 await f.started;
 const pending=[first,f.runtime.prepare(),f.runtime.prepareImageDecoder(),f.runtime.imageDecoderStatus(),f.runtime.check(),f.runtime.imagePython()];
 await new Promise(setImmediate);f.release();
 const results=await Promise.all(pending);
 assert.deepEqual(results.slice(0,5).map(result=>result.ready),[true,true,true,true,true]);
 assert.equal(results[5],f.executable);
 assert.deepEqual(f.counts(),{venvs:1,installs:1});
});

test('两个准备入口从缺失依赖同时开始时，安装完成后分别返回就绪',async t=>{
 const f=await controlledRuntime(t),pending=Promise.all([f.runtime.prepareImageDecoder(),f.runtime.prepare()]);
 await f.started;await new Promise(setImmediate);f.release();
 assert.deepEqual((await pending).map(result=>result.ready),[true,true]);
 assert.deepEqual(f.counts(),{venvs:1,installs:1});
});

for(const first of ['prepare','prepareImageDecoder'])test(`${first} 安装失败后释放准备状态，两个入口均可在后续重试成功`,async t=>{
 const f=await controlledRuntime(t,{failInstall:true}),pending=f.runtime[first]();
 await f.started;
 const other=f.runtime[first==='prepare'?'prepareImageDecoder':'prepare']();
 await new Promise(setImmediate);f.release();
 for(const failed of await Promise.all([pending,other])) {
  assert.equal(failed.ready,false);
  assert.match(failed.error??failed.issues[0].message,/受控安装失败/);
 }
 assert.deepEqual(f.counts(),{venvs:1,installs:1});
 const retry=await Promise.all([f.runtime.prepare(),f.runtime.prepareImageDecoder()]);
 assert.deepEqual(retry.map(result=>result.ready),[true,true]);
 assert.deepEqual(f.counts(),{venvs:2,installs:2});
});

for(const [decoder,components] of [[false,true],[true,false]])test(`共享安装后独立核对解码能力=${decoder}和组件能力=${components}`,async t=>{
 const f=await controlledRuntime(t,{decoder,components}),pending=Promise.all([f.runtime.prepareImageDecoder(),f.runtime.prepare()]);
 await f.started;f.release();
 const [image,component]=await pending;
 assert.deepEqual([image.ready,component.ready],[decoder,components]);
 if(!decoder)assert.match(image.error,/JPEG\/WebP/);
 if(!components)assert.match(component.issues[0].message,/PNG、裁区和透明合成/);
 assert.deepEqual(f.counts(),{venvs:1,installs:1});
});
