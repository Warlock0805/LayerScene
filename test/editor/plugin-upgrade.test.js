import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdir,mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {checkPlugin,inspectSource,inspectPackage,verifyChat} from '../../scripts/check-plugin.mjs';

const edit='layerscene_image_version_edit';
const claim='layerscene_claim_batch_execution';
const replace=async (dir,file,before,after)=>{
 const path=join(dir,file),text=await readFile(path,'utf8');
 assert.ok(text.includes(before),file);
 await writeFile(path,text.replace(before,after));
};

async function fixture(t){
 await mkdir('.runtime',{recursive:true});
 const home=await mkdtemp(resolve('.runtime','layerscene-upgrade-'));
 t.after(()=>rm(home,{recursive:true,force:true}));
 const {version}=JSON.parse(await readFile('plugins/layerscene/plugin.json','utf8'));
 const releaseRoot=join(home,'releases'),market=join(releaseRoot,version,'plugins'),published=join(market,'layerscene');
 await cp('plugins',market,{recursive:true});
 const cache=join(home,'plugins','cache','layerscene-local','layerscene');
 const installed=join(cache,version);
 await cp(published,installed,{recursive:true});
 const calls=[],messages=[],state={market};
 const options={home,releaseRoot,backupRoot:join(home,'backups'),log:line=>messages.push(line),run:async args=>{
  calls.push(args);
  if(args[0]==='marketplace'){
   if(args[1]==='list')return {marketplaces:state.market?[{name:'layerscene-local',root:state.market}]:[]};
   if(args[1]==='remove'){
    assert.equal(args[2],'layerscene-local');
    assert.ok(state.market);
    state.market=null;
   }else{
    assert.equal(args[1],'add');
    assert.equal(state.market,null);
    state.market=args[2];
   }
   return {marketplaceName:'layerscene-local',installedRoot:state.market};
  }
  assert.deepEqual(args,['add','layerscene@layerscene-local']);
  const dir=join(state.market,'layerscene');
  const target=JSON.parse(await readFile(join(dir,'plugin.json'),'utf8')).version;
  for(const entry of await readdir(cache))await rename(join(cache,entry),join(home,'removed-'+entry));
  await cp(dir,join(cache,target),{recursive:true});
  return {version:target};
 }};
 return {home,version,market,state,published,installed,cache,calls,messages,options};
}

test('正式 MCP 工具逐项匹配聊天指引和面板调用，聊天检查排除面板专用工具',async()=>{
 const source=await inspectSource();
 assert.ok(source.chat.has(edit));
 assert.ok(source.panel.has(claim));
 const names=[...source.chat].reverse().map(name=>'mcp__layerscene__'+name);
 verifyChat(source,names);
 assert.throws(()=>verifyChat(source,names.filter(n=>!n.endsWith(edit))),/缺少 layerscene_image_version_edit.*重启 Codex/);
 assert.throws(()=>verifyChat(source,[...names,claim]),/多出 layerscene_claim_batch_execution/);
 assert.throws(()=>verifyChat(source,[...names,names[0]]),/重复/);
});

test('即使仓库和发布包一起漏注册，调用方也能发现缺项及可见范围错误',async t=>{
 const {published}=await fixture(t);
 const pair='[imageVersionEditTool,useImageVersionEdit],';
 await replace(published,'server.mjs',pair,'');
 await assert.rejects(inspectSource(published),/SKILL.md.*缺少 layerscene_image_version_edit/);
 await replace(published,'server.mjs','[batchRestyleTool,useBatchRestyle]',pair+pair+'[batchRestyleTool,useBatchRestyle]');
 await assert.rejects(inspectSource(published),/重复注册 layerscene_image_version_edit/);
});

test('安装前阻止清单版本、发布源参数或面板可见范围不同步',async t=>{
 const {published,version,calls,options}=await fixture(t);
 const upgrade=()=>checkPlugin({...options,upgrade:true});
 await replace(published,'.codex-plugin/plugin.json',version,'9.9.9');
 await assert.rejects(upgrade(),/发布源.*\.codex-plugin.*9.9.9/);
 await replace(published,'.codex-plugin/plugin.json','9.9.9',version);
 await replace(published,'image-version-edits.mjs',"'read','begin','sync'","'read','begin'");
 await assert.rejects(upgrade(),/发布源.*layerscene_image_version_edit 参数/);
 await replace(published,'image-version-edits.mjs',"'read','begin'","'read','begin','sync'");
 await replace(published,'batch-workbench-panel.mjs',"visibility:['app']","visibility:['model']");
 await assert.rejects(upgrade(),/发布源.*layerscene_claim_batch_execution 可见范围/);
 assert.ok(calls.every(([op])=>op==='marketplace'));
});

test('未传聊天清单时保留待核对，同版本安装漏注册要求提升版本',async t=>{
 const {installed,options,messages,calls}=await fixture(t);
 await checkPlugin(options);
 assert.match(messages.at(-1),/聊天待核对/);
 await replace(installed,'server.mjs','[imageVersionEditTool,useImageVersionEdit],','');
 await assert.rejects(checkPlugin(options),/本机安装.*缺少 layerscene_image_version_edit.*更新本机/);
 await assert.rejects(checkPlugin({...options,upgrade:true}),/同版本.*提升版本/);
 assert.ok(calls.every(([op])=>op==='marketplace'));
});

async function oldInstall(f){
 const old=join(f.cache,'0.0.1');
 await rename(f.installed,old);
 for(const file of ['plugin.json','.codex-plugin/plugin.json','server.mjs'])
  await replace(old,file,f.version,'0.0.1');
 await replace(old,'server.mjs','[imageVersionEditTool,useImageVersionEdit],','');
 return old;
}

test('隔离升级备份原安装并复查实际缓存，重复运行跳过已匹配版本',async t=>{
 const f=await fixture(t),old=await oldInstall(f);
 const run=async args=>{
  if(args[0]==='add')await rename(old,join(f.home,'previous'));
  return f.options.run(args);
 };
 const upgrade=()=>checkPlugin({...f.options,run,upgrade:true});
 await assert.rejects(checkPlugin(f.options),/0.0.1.*缺少 layerscene_image_version_edit/);
 await upgrade();
 const backup=f.messages.find(line=>line.startsWith('已备份当前安装 ')).slice('已备份当前安装 '.length);
 assert.equal((await inspectPackage(backup)).version,'0.0.1');
 assert.ok((await inspectPackage(f.installed)).chat.has(edit));
 await upgrade();
 assert.equal(f.calls.filter(([op])=>op==='add').length,1);
});

test('CLI 报告安装成功但缓存仍是旧版时验收失败',async t=>{
 const f=await fixture(t);
 await oldInstall(f);
 const run=args=>args[0]==='add'?{version:f.version}:f.options.run(args);
 await assert.rejects(checkPlugin({...f.options,run,upgrade:true}),/本机安装.*0.0.1/);
});

async function previousRelease(t){
 const f=await fixture(t);
 const old=await oldInstall(f);
 const previous=join(f.home,'原发布 源');
 await rename(f.market,previous);
 await cp(old,join(previous,'layerscene'),{recursive:true});
 f.state.market=previous;
 return {...f,old,previous};
}

test('从旧来源一次完成准备、备份、切换、安装和复查，再次执行不修改来源',async t=>{
 const f=await previousRelease(t);
 const upgrade=()=>checkPlugin({...f.options,upgrade:true});
 await assert.rejects(checkPlugin(f.options),/发布源/);
 assert.deepEqual(f.calls,[['marketplace','list']]);
 await upgrade();
 assert.equal(f.state.market,f.market);
 assert.deepEqual(f.calls.filter(args=>args[1]!=='list'),[
  ['marketplace','remove','layerscene-local'],['marketplace','add',f.market],['add','layerscene@layerscene-local']
 ]);
 assert.equal((await inspectPackage(f.published)).version,f.version);
 assert.equal((await inspectPackage(f.installed)).version,f.version);
 assert.equal((await inspectPackage(join(f.previous,'layerscene'))).version,'0.0.1');
 f.calls.length=0;
 await upgrade();
 assert.ok(f.calls.every(args=>args[1]==='list'));
});

test('新来源登记失败后重新登记原目录，旧安装仍可读取',async t=>{
 const f=await previousRelease(t);
 const run=args=>{
  if(args[1]==='add'&&args[2]===f.market)throw new Error('新来源登记失败');
  return f.options.run(args);
 };
 await assert.rejects(checkPlugin({...f.options,run,upgrade:true}),/新来源登记失败/);
 assert.equal(f.state.market,f.previous);
 assert.equal((await inspectPackage(f.old)).version,'0.0.1');
 assert.ok(!f.calls.some(args=>args[0]==='add'));
});

test('本地路径会被 CLI 解析成 Git 引用时保留原登记',async t=>{
 const f=await previousRelease(t);
 await assert.rejects(checkPlugin({...f.options,releaseRoot:join(f.home,'#release'),upgrade:true}),/路径含有 #/);
 assert.equal(f.state.market,f.previous);
 assert.ok(f.calls.every(args=>args[1]==='list'));
});

test('已安装新版但来源仍为旧版时只切换来源',async t=>{
 const f=await fixture(t);
 f.state.market=join(f.home,'旧来源');
 await cp(f.market,f.state.market,{recursive:true});
 for(const file of ['plugin.json','.codex-plugin/plugin.json','server.mjs'])
  await replace(join(f.state.market,'layerscene'),file,f.version,'0.0.1');
 await checkPlugin({...f.options,upgrade:true});
 assert.equal(f.state.market,f.market);
 assert.ok(!f.calls.some(args=>args[0]==='add'));
});

test('同版本发布目录内容冲突时保留文件和原来源',async t=>{
 const f=await previousRelease(t);
 await cp('plugins',f.market,{recursive:true});
 const file=join(f.published,'server.mjs');
 const changed=await readFile(file,'utf8')+'\n// 本机修订\n';
 await writeFile(file,changed);
 await assert.rejects(checkPlugin({...f.options,upgrade:true}),/发布源.*文件内容不一致 server.mjs/);
 assert.equal(await readFile(file,'utf8'),changed);
 assert.equal(f.state.market,f.previous);
 assert.ok(f.calls.every(args=>args[1]==='list'));
});

test('安装后发现工具缺失，恢复旧来源并按备份核对还原结果',async t=>{
 const f=await previousRelease(t);
 const run=async args=>{
  const result=await f.options.run(args);
  if(args[0]==='add'&&f.state.market===f.market)
   await replace(f.installed,'server.mjs','[imageVersionEditTool,useImageVersionEdit],','');
  return result;
 };
 await assert.rejects(checkPlugin({...f.options,run,upgrade:true}),/已核对原来源和安装.*缺少 layerscene_image_version_edit/);
 assert.equal(f.state.market,f.previous);
 assert.equal((await inspectPackage(f.old)).version,'0.0.1');
 assert.deepEqual(await readdir(f.cache),['0.0.1']);
 assert.equal(f.calls.filter(args=>args[0]==='add').length,2);
});

test('安装失败且旧来源与缓存不同，保留本机修订备份并提示恢复路径',async t=>{
 const f=await previousRelease(t);
 await writeFile(join(f.old,'README.md'),'本机修订');
 const run=async args=>{
  const result=await f.options.run(args);
  if(args[0]==='add')throw new Error('安装中断');
  return result;
 };
 await assert.rejects(checkPlugin({...f.options,run,upgrade:true}),/安装中断.*恢复未完成.*README.md.*原来源.*备份/);
 assert.equal(f.state.market,f.previous);
 assert.equal(f.calls.filter(args=>args[0]==='add').length,1);
 const [folder]=await readdir(f.options.backupRoot);
 const snapshot=join(f.options.backupRoot,folder);
 assert.equal(await readFile(join(snapshot,'0.0.1','README.md'),'utf8'),'本机修订');
 assert.equal(JSON.parse(await readFile(join(snapshot,'marketplace.json'),'utf8')).previous,f.previous);
});
