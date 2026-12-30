import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,realpath,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const exe=process.env.LAYERSCENE_TEST_SETUP;
const live=process.env.LAYERSCENE_TEST_CLI_DOWNLOAD==='1';
for(const denied of [false,true])test(denied?'Windows 拒绝启动本机命令时可取消下载，拒绝残缺包'+(live?'，再次确认后下载并安装':''):
 'Windows 安装器在隔离用户目录安装并启用插件，重复安装、来源冲突和文件变动保护原内容',
 {skip:process.platform!=='win32'||!exe},async t=>{
  assert.ok((await stat(exe)).size<=55*1024*1024,'安装器超过 55 MiB');
  const root=await realpath(await mkdtemp(join(tmpdir(),'叠境 安装-')));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const result=execFileSync(shell,['-NoProfile','-NonInteractive','-File',
   resolve('test-support/windows-installer.ps1'),resolve(exe),root,...(denied?['-Denied']:[])],
   {encoding:'utf8',windowsHide:true,timeout:600000});
  assert.match(result,denied&&!live?/PASS cancel/:/PASS \d+\.\d+\.\d+/);
 });
