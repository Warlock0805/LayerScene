import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';

test('旧编辑器进程须同登录用户、同会话和完整双路径，续办凭证绑定原目录与安装器且只能用一次',
 {skip:process.platform!=='win32'},async t=>{
 const root=await mkdtemp(join(tmpdir(),'叠境 升级核验-'));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 const fixture=join(root,'checks.cs'),exe=join(root,'check.exe');
 await writeFile(fixture,String.raw`
using System;
using System.IO;
using System.Diagnostics;
using System.Security.Principal;
static class Build {
 public const string ReleaseDigest="fixture",Pin="fixture",Manifest="fixture",Helper="fixture",
   Version="0.1.35",Digest="fixture",Commit="12345678",SessionHash="fixture";
 public static readonly string[,] StartupFiles=new string[0,2];
}
class Check {
 static void Require(bool value,string text){if(!value)throw new Exception(text);}
 static void Main(){
  string root=Environment.CurrentDirectory;
  var bin=Path.Combine(root,"node.exe");
  var script=Path.Combine(root,@"app\src\editor\start.js");
  string cmd="\""+bin+"\" \""+script+"\"";
  int session=Process.GetCurrentProcess().SessionId;
  string owner=WindowsIdentity.GetCurrent().User.Value;
  Func<string,string,int,bool> valid=(line,sid,id)=>Installer.SameWindowsSession(sid,id)&&Installer.MatchesEditor(line,bin,script);
  Require(valid(cmd,owner,session),"valid");
  Require(!valid(cmd+" --other",owner,session),"arguments");
  Require(!valid(cmd.Replace("start.js","other.js"),owner,session),"entry");
  Require(!valid(cmd.Replace("node.exe","different.exe"),owner,session),"binary");
  Require(!valid(cmd,"S-1-5-18",session)&&!valid(cmd,owner,session+1),"owner");
  Require(!valid(null,owner,session)&&!valid("\""+bin+"\" app/src/editor/start.js",owner,session),"incomplete");
  Require(Installer.ValidTicket(Guid.NewGuid().ToString("N"))&&!Installer.ValidTicket("../test")&&
      !Installer.ValidTicket(null)&&!Installer.ValidTicket("1234"),"ticket-path");
  string ticket=Path.Combine(root,"resume.pending");
  var proof=Installer.LoginProof("old",root,bin,script,"digest");
  Installer.SaveProof(ticket,proof);
  var bytes=File.ReadAllBytes(ticket);
  Require(!Installer.ConsumeProof(ticket,Installer.LoginProof("old",root,bin,script,"other")),"replaced");
  Require(!Installer.ConsumeProof(ticket,Installer.LoginProof("old",root+"2",bin,script,"digest")),"location");
  Require(File.Exists(ticket),"original");
  File.WriteAllBytes(ticket,new byte[]{1,2,3});
  Require(!Installer.ConsumeProof(ticket,proof),"invalid");
  File.WriteAllBytes(ticket,bytes);
  int consumed=0;
  System.Threading.Tasks.Parallel.For(0,8,i=>{
   if(Installer.ConsumeProof(ticket,proof))System.Threading.Interlocked.Increment(ref consumed);
  });
  Require(consumed==1&&!Installer.ConsumeProof(ticket,proof),"once");
  Console.WriteLine("PASS verified identity and one-time ticket");
 }
}`);
 const run=promisify(execFile),options={cwd:root,windowsHide:true,timeout:25000};
 const csc=join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 await run(csc,['/nologo','/codepage:65001','/main:Check','/out:'+exe,
  '/reference:System.Web.Extensions.dll,System.Security.dll,System.Management.dll,System.IO.Compression.dll,System.Windows.Forms.dll,System.Drawing.dll',
  ...['windows-installer.cs','windows-session.cs','windows-recovery.cs'].map(name=>resolve('scripts',name)),fixture],options);
 assert.match((await run(exe,[],options)).stdout,/PASS verified identity and one-time ticket/);
});
