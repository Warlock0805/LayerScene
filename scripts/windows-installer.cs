using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public sealed class Installer {
    const string Market = "layerscene-local", Plugin = "layerscene@layerscene-local";
    readonly string cli, target, cache;
    readonly Action<string> status;
    readonly JavaScriptSerializer json = new JavaScriptSerializer();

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
                var lines = error.Result.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries);
                throw new Exception("Codex 命令未完成。请检查桌面版更新及本地插件权限。\n" +
                    String.Join(" ",lines.Where(x => !x.StartsWith("WARNING:")).Take(2)));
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
        foreach (var entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
            string dir = entry.Trim().Trim('"');
            if (dir.Length < 3 || dir[1] != ':' || dir[2] != '\\') continue;
            var path = Path.Combine(dir,"codex.exe");
            if (File.Exists(path)) return path;
        }
        throw new Exception("没有找到 Codex。请先安装并打开 Codex 桌面版，或将支持本地插件的 codex.exe 加入 PATH，再重试。");
    }

    public Installer(string local, Action<string> progress) {
        status = progress ?? delegate {};
        cli = FindCodex();
        string home = Environment.GetEnvironmentVariable("CODEX_HOME");
        if (String.IsNullOrWhiteSpace(home))
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");
        if (!Path.IsPathRooted(home) || !Path.IsPathRooted(local)) throw new Exception("请核对用户目录和 CODEX_HOME。");
        target = Path.Combine(local,"LayerScene","markets",Build.Version+"-"+Build.Commit);
        cache = Path.Combine(home,"plugins","cache",Market,"layerscene");
        if (target.Contains("#")) throw new Exception("本机安装路径包含 #，Codex 无法登记此路径。");
    }

    Dictionary<string,object> Cli(string args) {
        string output = Run(cli, "plugin " + args + " --json");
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
        using (var mutex=new Mutex(false,@"Local\LayerScene.Codex.Install")) {
            try {
                if (!mutex.WaitOne(0)) throw new Exception("另一个叠境安装程序正在运行，请等待它完成。");
            } catch (AbandonedMutexException) {}
            try { return InstallCore(); } finally { mutex.ReleaseMutex(); }
        }
    }
    bool InstallCore() {
        status("正在核对 Codex 的本地插件与来源…");
        bool registered=Registered(), installed=registered && Installed();
        string current=Path.Combine(cache,Build.Version);
        if (Directory.Exists(cache) && Directory.GetFileSystemEntries(cache).Any(p=>!installed || !Same(p,current)))
            throw new Exception("发现已有叠境插件文件。请在 Codex 插件管理中核对原安装，或联系维护者。");
        status("正在校验随附的编辑器、工作流与运行环境…");
        using (var data=new MemoryStream()) {
            using (var packed=Assembly.GetExecutingAssembly().GetManifestResourceStream("market.gz"))
            using (var gzip=new GZipStream(packed,CompressionMode.Decompress)) gzip.CopyTo(data);
            data.Position=0;
            if (Hash(data)!=Build.Digest) throw new Exception("安装包校验失败。请重新获取完整的安装文件。");
            data.Position=0;
            using (var archive=new ZipArchive(data,ZipArchiveMode.Read)) {
                status("正在准备叠境 "+Build.Version+" 的本地文件…");
                Prepare(archive);
                if (!registered) {
                    status("正在登记本地插件市场…");
                    if (!Registered()) Cli("marketplace add \""+target+"\"");
                }
                if (!Registered()) throw new Exception("Codex 尚未登记叠境来源。请重试。");
                if (!installed && !Installed()) {
                    status("正在为当前用户安装叠境插件…");
                    Cli("add "+Plugin);
                }
                status("正在核对安装版本、启用状态和插件文件…");
                if (!Registered() || !Installed()) throw new Exception("Codex 尚未确认安装成功，请检查插件管理页后重试。");
                Verify(archive,current,"layerscene/");
            }
        }
        return !installed;
    }
}

sealed class Setup : Form {
    readonly Label headline=new Label(), details=new Label(), note=new Label();
    readonly Button action=new Button();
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
        details.Text="为当前用户添加本地插件市场并安装叠境。编辑器、图片处理环境和工作流已随包提供。已有其他来源时会保留原安装。\n\n请先安装 Codex 桌面版。";
        bar.SetBounds(34,238,510,5);
        bar.Visible=false;
        Controls.Add(bar);
        Block(note,32,276,320,64,14,Color.DimGray);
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
        action.Enabled=false;
        action.Text="安装中…";
        headline.Text="正在安装叠境";
        details.Text="正在查找 Codex 桌面版…";
        bar.Style=ProgressBarStyle.Marquee;
        bar.Visible=true;
        try {
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            bool added=await Task.Run(()=>new Installer(local,msg=>Invoke(new Action(()=>details.Text=msg))).Install());
            done=true;
            headline.Text=added?"叠境已安装并启用":"叠境已安装，文件核对通过";
            details.Text="在 Codex 新建聊天，选择 @叠境 并发送「打开画布」。\n\n若列表里还没有叠境，请保存工作后重启 Codex。";
            note.Text="安装文件已保存到本机。\n可删除收到的安装程序。";
            action.Text="完成";
        } catch(Exception ex) {
            headline.Text="安装需要处理";
            details.Text=ex.Message;
            details.AutoEllipsis=true;
            note.Text="核对插件管理页后可再次安装。\n如需帮助，请将提示提供给维护者。";
            action.Text="重试";
        } finally {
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
