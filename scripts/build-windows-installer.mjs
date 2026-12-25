import {execFileSync} from 'node:child_process';
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createReadStream,createWriteStream} from 'node:fs';
import {createGzip,gzipSync} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import {inspectMarket,sha} from '../src/editor/plugin-release.js';

if(process.platform!=='win32'||process.arch!=='x64'||process.argv.length!==4)
 throw Error('请在 Windows x64 上提供市场 ZIP 及已有的输出目录');
const input=resolve(process.argv[2]),bytes=await readFile(input);
const {metadata:{productVersion:version,commit}}=inspectMarket(basename(input),bytes);
const name='LayerScene-'+version+'-Setup-x64.exe';
const output=resolve(process.argv[3],name);
const compiler=join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const source=fileURLToPath(new URL('./windows-installer.cs',import.meta.url));
const notices=fileURLToPath(new URL('./codex-cli-notices.txt',import.meta.url));
const archive=resolve(process.env.LAYERSCENE_CODEX_ARCHIVE||
 join(process.env.LAYERSCENE_WINDOWS_INPUTS||'.','codex-0.180.0-win32-x64.tgz'));
const integrity='d2lvL89PG2IqUOoF66EeGOUP9swhXcXDrjcEUqf0oEwa6jUWbGGpi6pnZWugr4UsqsHNcPgMlA5JnHINRH6g0Q==';
const cliSha='1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2';
if(createHash('sha512').update(await readFile(archive)).digest('base64')!==integrity)
 throw Error('官方 Codex CLI 归档摘要不符');
const stage=await mkdtemp(join(tmpdir(),'LayerScene-setup-'));
try{
 execFileSync('tar',['-xf',archive,'--strip-components','4','package/vendor/x86_64-pc-windows-msvc/bin/codex.exe'],
  {cwd:stage,windowsHide:true});
 const cli=join(stage,'codex.exe');
 if(sha(await readFile(cli))!==cliSha)throw Error('Codex CLI 文件校验失败');
 await pipeline(createReadStream(cli),createGzip({level:6}),createWriteStream(join(stage,'cli.gz')));
 await copyFile(notices,join(stage,'notices.txt'));
 await writeFile(join(stage,'market.gz'),gzipSync(bytes,{level:6}));
 await writeFile(join(stage,'build.cs'),`
[assembly:System.Reflection.AssemblyTitle("叠境 · Codex 插件安装")]
[assembly:System.Reflection.AssemblyProduct("LayerScene")]
[assembly:System.Reflection.AssemblyVersion("${version}.0")]
internal static class Build {
 public const string CliDigest="${cliSha}";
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
 execFileSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
  '/win32manifest:app.manifest','/resource:market.gz,market.gz','/resource:cli.gz,cli.gz',
  '/resource:notices.txt,notices.txt','/out:'+name,
  '/reference:System.IO.Compression.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll',
  source,'build.cs'],{cwd:stage,stdio:'inherit',windowsHide:true});
 await copyFile(join(stage,name),output,constants.COPYFILE_EXCL);
 const exe=await readFile(output);
 console.log(JSON.stringify({name,size:exe.length,sha256:sha(exe),commit,marketSha256:sha(bytes)}));
}finally{await rm(stage,{recursive:true,force:true});}
