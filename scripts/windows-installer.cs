using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public sealed class Installer {
    const string Market = "layerscene-local", Plugin = "layerscene@layerscene-local";
    internal const string CliVersion = "0.180.0";
    const string CliUrl = "https://registry.npmjs.org/@openai/codex/-/codex-"+CliVersion+"-win32-x64.tgz";
    const int ArchiveSize = 173135347;
    const string ArchiveHash = "d2lvL89PG2IqUOoF66EeGOUP9swhXcXDrjcEUqf0oEwa6jUWbGGpi6pnZWugr4UsqsHNcPgMlA5JnHINRH6g0Q==";
    const string CliHash = "1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2";
    public Func<bool> ConfirmDownload { private get; set; }
    string cli, temporaryCli, step="准备安装";
    readonly string target, cache, userDir;
    readonly Action<string> progress;
    public string LogPath { get; private set; }
    readonly JavaScriptSerializer json = new JavaScriptSerializer();

    void Log(string text) {
        if(LogPath==null)return;
        try { File.AppendAllText(LogPath,DateTime.Now.ToString("HH:mm:ss")+" "+text+Environment.NewLine,Encoding.UTF8); }
        catch(IOException) { LogPath=null; }
        catch(UnauthorizedAccessException) { LogPath=null; }
    }
    void OpenLog() {
        foreach(var dir in new[]{Path.GetTempPath(),Path.Combine(userDir,"logs")}) {
            try {
                Directory.CreateDirectory(dir);
                string path=Path.Combine(dir,"LayerScene-install-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,8)+".log");
                using(File.Create(path)) {}
                LogPath=path;
                Log("LayerScene "+Build.Version+" "+Build.Commit);
                return;
            } catch(IOException) {} catch(UnauthorizedAccessException) {}
        }
    }
    void Status(string text) {
        step=(text.StartsWith("正在")?text.Substring(2):text).TrimEnd('…');
        Log(step);
        progress(text);
    }
    static string Run(string file, string args) {
        var info = new ProcessStartInfo(file, args) {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
            RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8, WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
        };
        using (var p = Process.Start(info)) {
            var output = p.StandardOutput.ReadToEndAsync();
            var error = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(60000)) {
                try { p.Kill(); } catch (InvalidOperationException) {}
                throw new Exception("等待 Codex 响应超时。请检查插件管理页，确认状态后重试。");
            }
            if (p.ExitCode != 0) {
                string detail=error.Result;
                string reason=detail.IndexOf("access is denied",StringComparison.OrdinalIgnoreCase)>=0 ||
                    detail.Contains("拒绝访问") || detail.Contains("os error 5")
                    ? "请检查当前用户对 Codex 配置和插件目录的读写权限。"
                    : "请核对 Codex 版本、本地插件策略和插件管理页。";
                throw new InvalidOperationException("Codex 命令退出码 "+p.ExitCode+"。"+reason);
            }
            return output.Result.Trim();
        }
    }

    public static string FindCodex() {
        string exe = @"app\resources\codex.exe";
        try {
            var shell = Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
            var path = Run(shell,@"-NoProfile -NonInteractive -Command ""[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation""");
            if (Path.IsPathRooted(path) && File.Exists(Path.Combine(path,exe))) return Path.Combine(path,exe);
        } catch (Exception) { /* 也支持单独安装的 Codex CLI。 */ }
        return UserCommands().FirstOrDefault();
    }
    static IEnumerable<string> UserCommands() {
        foreach (var entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
            string dir = entry.Trim().Trim('"');
            if (dir.Length < 3 || dir[1] != ':' || dir[2] != '\\') continue;
            var path = Path.Combine(dir,"codex.exe");
            if (File.Exists(path)) yield return path;
        }
    }
    // 各入口只用只读查询探测。开始写入后固定使用同一命令，避免重复登记或覆盖已有状态。
    bool SelectCommand() {
        var paths=new[]{cli}.Concat(UserCommands()).Where(p=>p!=null).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        for(int i=0;i<paths.Length;i++) {
            cli=paths[i];
            Log("探测本机命令 "+(i+1));
            try { return Registered(); }
            catch(Win32Exception e) {
                if(!new[]{2,3,5,193,216}.Contains(e.NativeErrorCode))throw;
                Log("本机命令无法启动 Win32="+e.NativeErrorCode);
            }
        }
        Status("本机 Codex 命令无法启动，等待确认下载…");
        if(ConfirmDownload==null || !ConfirmDownload())throw new OperationCanceledException("已取消下载");
        Status("正在准备下载备用 Codex CLI…");
        var tar=Path.Combine(Environment.SystemDirectory,"tar.exe");
        if(!File.Exists(tar))throw new Exception("缺少 Windows 自带的 tar.exe。请更新 Windows 或修复本机 Codex 命令后重试。");
        var dir=Path.Combine(userDir,"installer");
        Directory.CreateDirectory(dir);
        CheckFolder(dir);
        string notice=Path.Combine(dir,"Codex-"+CliVersion+"-NOTICE.txt");
        if(!File.Exists(notice)){
            using(var text=Assembly.GetExecutingAssembly().GetManifestResourceStream("notices.txt"))
            using(var f=new FileStream(notice,FileMode.CreateNew,FileAccess.Write)) text.CopyTo(f);
        }
        temporaryCli=Path.Combine(dir,Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temporaryCli);
        CheckFolder(temporaryCli);
        cli=Path.Combine(temporaryCli,"codex.exe");
        using(var archive=new FileStream(Path.Combine(temporaryCli,"cli.tgz"),FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read)) {
            Download(archive);
            Status("正在校验备用 Codex CLI 下载包…");
            archive.Position=0;
            using(var hash=SHA512.Create())
                if(Convert.ToBase64String(hash.ComputeHash(archive))!=ArchiveHash)
                    throw new InvalidDataException("下载包校验失败，已停止。请检查网络后重试。");
            Status("正在解压备用 Codex CLI…");
            var info=new ProcessStartInfo(tar,"-xf cli.tgz --strip-components 4 package/vendor/x86_64-pc-windows-msvc/bin/codex.exe") {
                WorkingDirectory=temporaryCli,UseShellExecute=false,CreateNoWindow=true
            };
            using(var process=Process.Start(info)) {
                if(!process.WaitForExit(120000)) {
                    try { process.Kill(); process.WaitForExit(5000); } catch(InvalidOperationException) {}
                    throw new Exception("解压超时，请检查磁盘空间后重试。");
                }
                if(process.ExitCode!=0)throw new Exception("解压失败，请检查磁盘空间及系统 tar.exe。");
            }
        }
        using(var input=File.OpenRead(cli))
            if(Hash(input)!=CliHash)throw new InvalidDataException("备用命令校验失败，已停止。请联系维护者。");
        Log("备用命令 SHA-256 核对通过");
        Status("正在使用备用命令核对本地插件…");
        return Registered();
    }
    void Download(Stream output) {
        Status("正在从 registry.npmjs.org 下载备用 Codex CLI（约 165 MiB）…");
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var request=(HttpWebRequest)WebRequest.Create(CliUrl);
        request.AllowAutoRedirect=false;
        request.Timeout=request.ReadWriteTimeout=60000;
        try {
            using(var response=(HttpWebResponse)request.GetResponse()) {
                if(response.StatusCode!=HttpStatusCode.OK ||
                   (response.ContentLength>=0 && response.ContentLength!=ArchiveSize))
                    throw new InvalidDataException("服务器返回的下载包不符合预期，请检查网络后重试。");
                using(var input=response.GetResponseStream())CopyArchive(input,output);
            }
        } catch(WebException e) {
            throw new Exception("无法下载备用命令（"+e.Status+"）。请检查网络或修复本机 Codex 命令后重试。",e);
        }
    }
    void CopyArchive(Stream input,Stream output) {
        var buffer=new byte[81920];
        int total=0,count,last=-1;
        while((count=input.Read(buffer,0,buffer.Length))>0) {
            total+=count;
            if(total>ArchiveSize)throw new InvalidDataException("下载包大小超出预期，已停止。");
            output.Write(buffer,0,count);
            int percent=(int)(100L*total/ArchiveSize);
            if(percent!=last) {
                progress("正在下载备用 Codex CLI（约 165 MiB）… "+percent+"%");
                last=percent;
            }
        }
        if(total!=ArchiveSize)throw new InvalidDataException("下载未完成，请检查网络后重试。");
    }
    void CleanupCommand() {
        if(temporaryCli==null)return;
        try {
            File.Delete(Path.Combine(temporaryCli,"cli.tgz"));
            File.Delete(Path.Combine(temporaryCli,"codex.exe"));
            Directory.Delete(temporaryCli);
        } catch(IOException) { Log("临时命令文件仍被占用"); }
          catch(UnauthorizedAccessException) { Log("临时命令文件清理权限不足"); }
        temporaryCli=null;
        cli=null;
    }

    public Installer(string local, Action<string> progress) {
        this.progress = progress ?? delegate {};
        cli = FindCodex();
        string home = Environment.GetEnvironmentVariable("CODEX_HOME");
        if (String.IsNullOrWhiteSpace(home))
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");
        if (!Path.IsPathRooted(home) || !Path.IsPathRooted(local)) throw new Exception("请核对用户目录和 CODEX_HOME。");
        userDir=Path.Combine(local,"LayerScene");
        target = Path.Combine(userDir,"markets",Build.Version+"-"+Build.Commit);
        cache = Path.Combine(home,"plugins","cache",Market,"layerscene");
        if (target.Contains("#")) throw new Exception("本机安装路径包含 #，Codex 无法登记此路径。");
    }

    Dictionary<string,object> Cli(string args) {
        Log("plugin "+(args.StartsWith("marketplace add ")?"marketplace add":args));
        string output;
        try { output=Run(cli, "plugin " + args + " --json"); }
        catch(InvalidOperationException e) { Log(e.Message); throw; }
        try { return json.Deserialize<Dictionary<string,object>>(output); }
        catch (ArgumentException) { throw new Exception("无法读取插件状态。请更新支持本地市场的 Codex 桌面版。"); }
    }
    static string Field(Dictionary<string,object> data, string key) {
        object value;
        return data.TryGetValue(key,out value) ? value as string : null;
    }
    static bool Same(string left,string right) {
        return !String.IsNullOrEmpty(left) && String.Equals(Path.GetFullPath(left).TrimEnd('\\'),
            Path.GetFullPath(right).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);
    }
    bool Registered() {
        var rows = ((System.Collections.IEnumerable)Cli("marketplace list")["marketplaces"]).Cast<Dictionary<string,object>>()
            .Where(m => Field(m,"name")==Market).ToArray();
        if (rows.Length == 0) return false;
        if (rows.Length != 1 || !Same(Field(rows[0],"root"),target))
            throw new Exception("已有其他来源的叠境。为保留原安装，请在原版「更多 → 关于叠境」检查更新，或联系维护者核对来源。");
        return true;
    }
    bool Installed() {
        var rows = ((System.Collections.IEnumerable)Cli("list --marketplace "+Market)["installed"]).Cast<Dictionary<string,object>>().ToArray();
        if (rows.Length == 0) return false;
        if (rows.Length != 1 || Field(rows[0],"pluginId")!=Plugin || Field(rows[0],"version")!=Build.Version ||
            !Object.Equals(rows[0]["installed"],true) ||
            !Same(Field((Dictionary<string,object>)rows[0]["source"],"path"),Path.Combine(target,"layerscene")))
            throw new Exception("现有插件与本次安装不一致。请在 Codex 中核对叠境的来源和版本。");
        if (!Object.Equals(rows[0]["enabled"],true))
            throw new Exception("叠境已安装但处于停用状态。请在 Codex 插件管理中启用叠境，再打开新聊天。");
        return true;
    }
    static string Hash(Stream input) {
        using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
    }
    static void CheckFolder(string dir) {
        if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint)!=0)
            throw new Exception("插件目录包含链接，请先核对目录。\n"+dir);
    }
    static int CountFiles(string dir) {
        CheckFolder(dir);
        return Directory.GetFiles(dir).Length + Directory.GetDirectories(dir).Sum(d => CountFiles(d));
    }
    static string Destination(string root,string name) {
        var result = Path.GetFullPath(Path.Combine(root,name.Replace('/','\\')));
        if (!result.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase) || name.Contains(":"))
            throw new Exception("安装文件路径异常。请重新获取安装包。");
        return result;
    }
    static void Verify(ZipArchive archive,string dir,string prefix) {
        var files = archive.Entries.Where(e=>e.FullName.StartsWith(prefix,StringComparison.Ordinal)).ToArray();
        if (CountFiles(dir)!=files.Length) throw new Exception("目录中的文件数量与安装包不同，已保留现场。\n"+dir);
        foreach (var file in files) {
            string path = Destination(dir,file.FullName.Substring(prefix.Length));
            CheckFolder(path);
            using (var disk=File.OpenRead(path))
            using (var expected=file.Open())
                if (disk.Length!=file.Length || Hash(disk)!=Hash(expected))
                    throw new Exception("文件校验未通过，已保留原文件。\n"+path);
        }
    }
    void Prepare(ZipArchive archive) {
        if (!Directory.Exists(target)) {
            var parent=Path.GetDirectoryName(target);
            Directory.CreateDirectory(parent);
            CheckFolder(parent);
            var stage=Path.Combine(parent,".setup-"+Guid.NewGuid().ToString("N").Substring(0,12));
            Directory.CreateDirectory(stage);
            try {
                foreach (var file in archive.Entries) {
                    var path=Destination(stage,file.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using (var input=file.Open())
                    using (var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write)) input.CopyTo(output);
                }
                Verify(archive,stage,"");
                Directory.Move(stage,target);
            } finally {
                if (Directory.Exists(stage)) Directory.Delete(stage,true);
            }
        } else Verify(archive,target,"");
    }
    public bool Install() {
        OpenLog();
        try {
            bool result=LockedInstall();
            Log("核对完成");
            return result;
        } catch(OperationCanceledException) {
            Log("已取消下载");
            throw;
        } catch(Exception e) {
            var win=e as Win32Exception;
            Log("失败 "+step+" "+e.GetType().Name+" HRESULT="+e.HResult.ToString("X8")+
                (win==null?"":" Win32="+win.NativeErrorCode));
            string reason=e.Message;
            if(win!=null) reason="Windows 错误 "+win.NativeErrorCode+"。"+win.Message+" 请核对本机应用执行策略。";
            else if(e is UnauthorizedAccessException) reason="当前用户无法访问所需目录。"+e.Message;
            throw new Exception(step+"失败。\n"+reason,e);
        } finally { CleanupCommand(); }
    }
    bool LockedInstall() {
        using (var mutex=new Mutex(false,@"Local\LayerScene.Codex.Install")) {
            try {
                if (!mutex.WaitOne(0)) throw new Exception("另一个叠境安装程序正在运行，请等待它完成。");
            } catch (AbandonedMutexException) {}
            try { return InstallCore(); } finally { mutex.ReleaseMutex(); }
        }
    }
    bool InstallCore() {
        Status("正在核对 Codex 的本地插件与来源…");
        bool registered=SelectCommand(), installed=registered && Installed();
        string current=Path.Combine(cache,Build.Version);
        if (Directory.Exists(cache) && Directory.GetFileSystemEntries(cache).Any(p=>!installed || !Same(p,current)))
            throw new Exception("发现已有叠境插件文件。请在 Codex 插件管理中核对原安装，或联系维护者。");
        Status("正在校验随附的编辑器、工作流与运行环境…");
        using (var data=new MemoryStream()) {
            using (var packed=Assembly.GetExecutingAssembly().GetManifestResourceStream("market.gz"))
            using (var gzip=new GZipStream(packed,CompressionMode.Decompress)) gzip.CopyTo(data);
            data.Position=0;
            if (Hash(data)!=Build.Digest) throw new Exception("安装包校验失败。请重新获取完整的安装文件。");
            data.Position=0;
            using (var archive=new ZipArchive(data,ZipArchiveMode.Read)) {
                Status("正在准备叠境 "+Build.Version+" 的本地文件…");
                Prepare(archive);
                if (!registered) {
                    Status("正在登记本地插件市场…");
                    if (!Registered()) Cli("marketplace add \""+target+"\"");
                }
                if (!Registered()) throw new Exception("Codex 尚未登记叠境来源。请重试。");
                if (!installed && !Installed()) {
                    Status("正在为当前用户安装叠境插件…");
                    Cli("add "+Plugin);
                }
                Status("正在核对安装版本、启用状态和插件文件…");
                if (!Registered() || !Installed()) throw new Exception("Codex 尚未确认安装成功，请检查插件管理页后重试。");
                Verify(archive,current,"layerscene/");
            }
        }
        return !installed;
    }
}

sealed class DownloadPrompt : Form {
    public DownloadPrompt() {
        AutoScaleDimensions=new SizeF(96,96);
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(526,245);
        FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=MinimizeBox=ShowInTaskbar=false;
        StartPosition=FormStartPosition.CenterParent;
        BackColor=Color.White;
        Text="叠境 · 下载备用 Codex CLI";
        Font=new Font("Microsoft YaHei UI",15,GraphicsUnit.Pixel);
        var explanation=new Label {Text="本机 Codex 命令无法启动。是否从 registry.npmjs.org 下载 OpenAI Codex CLI "+Installer.CliVersion+"（约 165 MiB）？\n\n安装器将校验文件，仅用于管理本地插件，结束后删除下载包和临时程序。取消将停止本次安装。"};
        explanation.SetBounds(24,22,478,145);
        var cancel=new Button {Text="取消",DialogResult=DialogResult.Cancel};
        cancel.SetBounds(220,178,115,43);
        var confirm=new Button {Text="下载并继续",DialogResult=DialogResult.OK,BackColor=Color.FromArgb(0,108,101),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
        confirm.SetBounds(350,178,150,43);
        Controls.AddRange(new Control[]{explanation,cancel,confirm});
        AcceptButton=CancelButton=cancel;
        ActiveControl=cancel;
    }
}

sealed class Setup : Form {
    readonly Label headline=new Label(), details=new Label(), note=new Label();
    readonly Button action=new Button();
    readonly Button logLink=new Button();
    string logPath;
    readonly ProgressBar bar=new ProgressBar();
    bool busy,done;
    static readonly Color Ink=Color.FromArgb(27,41,58), Teal=Color.FromArgb(0,108,101);
    Label TextBlock(string text,int x,int y,int w,int h,float size,Color color,bool bold=false) {
        var label=new Label {Text=text};
        Block(label,x,y,w,h,size,color,bold);
        return label;
    }
    void Block(Label label,int x,int y,int w,int h,float size,Color color,bool bold=false) {
        label.SetBounds(x,y,w,h);
        label.UseMnemonic=false;
        label.Font=new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);
        label.ForeColor=color;
        Controls.Add(label);
    }
    Setup() {
        AutoScaleDimensions=new SizeF(96,96);
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(580,360);
        FormBorderStyle=FormBorderStyle.FixedSingle;
        BackColor=Color.White;
        MaximizeBox=false;
        StartPosition=FormStartPosition.CenterScreen;
        Text="叠境 · Codex 插件安装";
        TextBlock("LayerScene   /   "+Build.Version+"    ·    Windows x64",32,26,510,26,15,Teal,true);
        Block(headline,30,65,520,46,27,Ink,true);
        headline.Text="将叠境安装到 Codex";
        Block(details,32,127,516,105,16,Ink);
        details.Text="请先安装 Codex 桌面版。叠境将为当前用户登记本地市场并安装插件，无需管理员权限。\n\n本机命令无法启动时，会先询问是否下载备用 Codex CLI。";
        bar.SetBounds(34,238,510,5);
        bar.Visible=false;
        Controls.Add(bar);
        Block(note,32,264,324,47,14,Color.DimGray);
        logLink.SetBounds(32,313,145,32);
        logLink.Font=note.Font;
        logLink.ForeColor=Teal;
        logLink.BackColor=Color.White;
        logLink.FlatStyle=FlatStyle.Flat;
        logLink.FlatAppearance.BorderSize=0;
        logLink.TextAlign=ContentAlignment.MiddleLeft;
        logLink.Text="查看安装日志";
        logLink.Enabled=false;
        Controls.Add(logLink);
        logLink.Click+=(s,e)=>{
            try { Process.Start(Path.Combine(Environment.SystemDirectory,"notepad.exe"),"\""+logPath+"\""); }
            catch(Exception) { MessageBox.Show(this,logPath,"安装日志位置"); }
        };
        note.Text="安装程序未进行 Windows 代码签名。\n请先向维护者核对安装文件的 SHA-256。";
        action.SetBounds(368,275,178,47);
        action.FlatStyle=FlatStyle.Flat;
        action.FlatAppearance.BorderSize=0;
        action.BackColor=Teal;
        action.ForeColor=Color.White;
        action.Font=new Font("Microsoft YaHei UI",16,FontStyle.Bold,GraphicsUnit.Pixel);
        action.Text="安装到 Codex";
        action.Click+=Start;
        Controls.Add(action);
        AcceptButton=action;
        FormClosing+=(s,e)=>{if(busy && e.CloseReason==CloseReason.UserClosing)e.Cancel=true;};
    }
    async void Start(object sender,EventArgs e) {
        if(done){Close();return;}
        if(busy)return;
        busy=true;
        logLink.Enabled=false;
        action.Enabled=false;
        action.Text="安装中…";
        headline.Text="正在安装叠境";
        details.Text="正在查找 Codex 桌面版…";
        bar.Style=ProgressBarStyle.Marquee;
        bar.Visible=true;
        Installer installer=null;
        try {
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            bool added=await Task.Run(()=>{
                installer=new Installer(local,msg=>Invoke(new Action(()=>details.Text=msg)));
                installer.ConfirmDownload=()=> (bool)Invoke(new Func<bool>(()=>{
                    using(var prompt=new DownloadPrompt())return prompt.ShowDialog(this)==DialogResult.OK;
                }));
                return installer.Install();
            });
            done=true;
            headline.Text=added?"叠境已安装并启用":"叠境已安装，文件核对通过";
            details.Text="在 Codex 新建聊天，选择 @叠境 并发送「打开画布」。\n\n若列表里还没有叠境，请保存工作后重启 Codex。";
            note.Text="安装文件已保存到本机。\n可删除收到的安装程序。";
            action.Text="完成";
        } catch(OperationCanceledException) {
            headline.Text="已取消安装";
            details.Text="未下载备用命令。你可以先修复本机 Codex 命令，或重试并允许下载。";
            note.Text="可以关闭此窗口，或重新开始安装。";
            action.Text="重试";
        } catch(Exception ex) {
            headline.Text="安装需要处理";
            details.Text=ex.Message;
            details.AutoEllipsis=true;
            note.Text="核对后可重试。需要帮助时，请将失败步骤和错误码提供给维护者。";
            action.Text="重试";
        } finally {
            logPath=installer==null?null:installer.LogPath;
            logLink.Enabled=logPath!=null;
            bar.Visible=false;
            busy=false;
            action.Enabled=true;
            action.Focus();
        }
    }
    [STAThread] static void Main() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Setup());
    }
}
