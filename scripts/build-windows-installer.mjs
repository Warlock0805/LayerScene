import {execFileSync} from 'node:child_process';
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {verifyManifest,verifyMarket,sha} from '../src/editor/plugin-release.js';

if(process.platform!=='win32'||process.arch!=='x64'||![4,5].includes(process.argv.length))
 throw Error('请在 Windows x64 上提供市场 ZIP 及已有的输出目录');
const input=resolve(process.argv[2]),bytes=await readFile(input);
// 历次正式发布独立固定的 Ed25519 SPKI 指纹，构建输入不能改写。
const pin='fe22b635774f39387e2034092067e46ef555cac7fab6ab31e3f737c217b1f909';
const manifest=await readFile(process.argv[4]??join(dirname(input),'LayerScene-release.json'));
const verified=verifyManifest(JSON.parse(manifest),pin);
const {files,release:{productVersion:version,commit}}=verifyMarket({name:basename(input),bytes},verified);
const helper=await readFile(new URL('./windows-upgrade.mjs',import.meta.url));
const name='LayerScene-'+version+'-Setup-x64.exe';
const output=resolve(process.argv[3],name);
const compiler=join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const source=fileURLToPath(new URL('./windows-installer.cs',import.meta.url));
const session=fileURLToPath(new URL('./windows-session.cs',import.meta.url));
const recovery=fileURLToPath(new URL('./windows-recovery.cs',import.meta.url));
const checked=['runtime/node/node.exe','app/package.json','windows-session.mjs','app/src/editor/installation.js','app/src/editor/windows-session.js','app/src/editor/plugin-release.js','app/src/editor/zip.js'];
const startup=checked.map(name=>{
 const file='layerscene/'+name;
 if(!files.has(file))throw Error('登录启动文件缺失 '+file);
 return '{"'+file+'","'+sha(files.get(file))+'"}';
});
const notices=fileURLToPath(new URL('./codex-cli-notices.txt',import.meta.url));
const stage=await mkdtemp(join(tmpdir(),'LayerScene-setup-'));
try{
 await writeFile(join(stage,'signed.json'),manifest);
 await writeFile(join(stage,'upgrade.mjs'),helper);
 await copyFile(notices,join(stage,'notices.txt'));
 await writeFile(join(stage,'market.gz'),gzipSync(bytes,{level:6}));
 await writeFile(join(stage,'build.cs'),`
[assembly:System.Reflection.AssemblyTitle("叠境 · Codex 插件安装")]
[assembly:System.Reflection.AssemblyProduct("LayerScene")]
[assembly:System.Reflection.AssemblyVersion("${version}.0")]
internal static partial class Build {
 public const string ReleaseDigest="${sha(files.get('release.json'))}";
 public static readonly string[,] StartupFiles={${startup.join(',')}};
 public const string Pin="${pin}", Manifest="${sha(manifest)}", Helper="${sha(helper)}";
 public const string Version="${version}", Digest="${sha(bytes)}", Commit="${commit.slice(0,8)}";
}`);
 await writeFile(join(stage,'app.manifest'),`<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
 <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
  <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
 </requestedPrivileges></security></trustInfo>
 <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
  <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware>
 </windowsSettings></application>
</assembly>`);
 const common=['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
  '/win32manifest:app.manifest','/reference:System.Web.Extensions.dll,System.Security.dll'];
 execFileSync(compiler,[...common,'/main:WindowsSession','/reference:System.Windows.Forms.dll','/out:session.exe',session,'build.cs'],{cwd:stage,stdio:'inherit',windowsHide:true});
 const sessionHash=sha(await readFile(join(stage,'session.exe')));
 await writeFile(join(stage,'session-hash.cs'),'internal static partial class Build {public const string SessionHash="'+sessionHash+'";}');
 execFileSync(compiler,[...common,'/main:Setup','/resource:session.exe,session.exe','/resource:market.gz,market.gz',
  '/resource:signed.json,signed.json','/resource:upgrade.mjs,upgrade.mjs','/resource:notices.txt,notices.txt','/out:'+name,
  '/reference:System.IO.Compression.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Management.dll',
  session,'build.cs',source,recovery,'session-hash.cs'],{cwd:stage,stdio:'inherit',windowsHide:true});
 await copyFile(join(stage,name),output,constants.COPYFILE_EXCL);
 const exe=await readFile(output);
 console.log(JSON.stringify({name,size:exe.length,sha256:sha(exe),commit,marketSha256:sha(bytes)}));
}finally{await rm(stage,{recursive:true,force:true});}
