import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const exe=process.env.LAYERSCENE_TEST_SETUP;
test('Windows 安装器在隔离用户目录安装并启用插件，重复安装、来源冲突和文件变动保护原内容',
 {skip:process.platform!=='win32'||!exe},async t=>{
  const root=await mkdtemp(join(tmpdir(),'叠境 安装-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const result=execFileSync(shell,['-NoProfile','-NonInteractive','-File',
   resolve('test-support/windows-installer.ps1'),resolve(exe),root],
   {encoding:'utf8',windowsHide:true,timeout:240000});
  assert.match(result,/PASS \d+\.\d+\.\d+/);
 });
